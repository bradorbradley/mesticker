import { NextRequest, NextResponse } from "next/server";
import { linkOwner } from "@/lib/studio-guest";
import { guestPhotos, studioOn, studioPhoto } from "@/lib/studio";
import { moderatePrompt } from "@/lib/moderation";
import { photoOptions, talkTurn, transcribe } from "@/lib/vision";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

export const maxDuration = 60;

/**
 * Talk-to-make: the guest speaks (or types) what they want and gets back what we'll draw.
 * POST { k, audio?: data URL, text?: string, current?: idea on screen, people?: n } → { said, reply, idea, options }
 * POST { k, suggest: true, photoUrl? } → { options } (opening ideas tailored to the photo)
 */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  if (!checkRateLimit(`me-talk:${getClientIP(req)}`, 80, 3600_000).allowed) return NextResponse.json({ error: "Too many tries, take a break and come back" }, { status: 429 });
  const body = (await req.json().catch(() => ({}))) as { k?: string; audio?: string; text?: string; current?: string; people?: number; suggest?: boolean; photoUrl?: string };
  const o = await linkOwner(body.k);
  if ("error" in o) return NextResponse.json({ error: o.error }, { status: o.status });

  if (body.suggest) {
    // only photos that belong to this link (a fresh upload has no URL yet: use the booth photo)
    const mine = o.guestId ? await guestPhotos(o.guestId) : [];
    const booth = (await studioPhoto(o.orderId).catch(() => null)) ?? o.creation.photoUrl;
    const url = body.photoUrl && (mine.includes(body.photoUrl) || body.photoUrl === booth) ? body.photoUrl : booth;
    return NextResponse.json({ options: url ? await photoOptions(url) : [] });
  }

  let said = typeof body.text === "string" ? body.text.trim().slice(0, 600) : "";
  if (!said && typeof body.audio === "string") {
    const m = body.audio.match(/^data:(audio\/[\w.+-]+)(?:;[^,]*)?;base64,(.+)$/);
    if (!m) return NextResponse.json({ error: "Couldn't hear that, try again" }, { status: 400 });
    const buf = Buffer.from(m[2], "base64");
    if (buf.length > 8_000_000) return NextResponse.json({ error: "That was a long one! Keep it short" }, { status: 400 });
    said = await transcribe(buf, m[1]).catch((e) => {
      console.error("[me/talk] transcribe", e);
      return "";
    });
  }
  if (!said) return NextResponse.json({ error: "Didn't catch that. Tap the mic and try again" }, { status: 400 });
  if (!(await moderatePrompt(said)).allowed) return NextResponse.json({ said, error: "Let's keep it party-friendly. Try different words." }, { status: 400 });
  try {
    const t = await talkTurn(said, typeof body.current === "string" ? body.current.slice(0, 240) : null, Math.max(1, Math.min(8, Number(body.people) || 1)));
    return NextResponse.json({ said, ...t });
  } catch (e) {
    console.error("[me/talk]", e);
    return NextResponse.json({ said, error: "Something hiccuped, say it again?" }, { status: 502 });
  }
}
