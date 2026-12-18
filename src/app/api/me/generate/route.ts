import { NextRequest, NextResponse } from "next/server";
import { orderFromKey } from "@/lib/me-link";
import { getCreation, getGuest, hasEmail } from "@/lib/guests";
import { STUDIO_LIMIT, fillGeneration, releaseGeneration, reserveGeneration, studioOn, studioPhoto } from "@/lib/studio";
import { ideaPrompt, lookById, lookPrompt } from "@/lib/studio-themes";
import { drawSticker, studioSource } from "@/lib/studio-draw";
import { moderatePrompt } from "@/lib/moderation";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

export const maxDuration = 120;

/**
 * One new sticker for a returning guest, from their booth photo or a new selfie, in a preset style
 * or their own idea. Each account gets STUDIO_LIMIT of these (failed ones don't count).
 */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  if (!checkRateLimit(`me-gen:${getClientIP(req)}`, 30, 3600_000).allowed) return NextResponse.json({ error: "Too many tries, take a break and come back" }, { status: 429 });
  const { k, style, idea, photo } = (await req.json().catch(() => ({}))) as { k?: string; style?: string; idea?: string; photo?: string };
  const orderId = orderFromKey(k);
  const creation = orderId ? await getCreation(orderId) : null;
  if (!orderId || !creation?.guestId) return NextResponse.json({ error: "This link isn't valid" }, { status: 404 });
  const guest = await getGuest(creation.guestId);
  if (!guest || !hasEmail(guest.email)) return NextResponse.json({ error: "Add your email first", needAccount: true }, { status: 403 });

  // the prompt: the guest's own idea, or one of our styles / themes
  const text = typeof idea === "string" ? idea.trim().slice(0, 240) : "";
  const look = lookById(style);
  let prompt: string;
  let label: string;
  if (text) {
    const mod = await moderatePrompt(text);
    if (!mod.allowed) return NextResponse.json({ error: "Let's keep it party-friendly. Try different words." }, { status: 400 });
    prompt = ideaPrompt(text);
    label = text;
  } else if (look) {
    prompt = lookPrompt(look);
    label = look.id;
  } else return NextResponse.json({ error: "Pick a style or type an idea" }, { status: 400 });

  let source: string | null;
  try {
    source = await studioSource(orderId, (await studioPhoto(orderId).catch(() => null)) ?? creation.photoUrl, photo);
  } catch {
    return NextResponse.json({ error: "Couldn't read that photo, try another" }, { status: 400 });
  }
  if (!source) return NextResponse.json({ error: "Take a selfie to start" }, { status: 400 });

  const slot = await reserveGeneration(guest.id, orderId, label);
  if (slot === null) return NextResponse.json({ error: `You've made all ${STUDIO_LIMIT} new stickers. Order a sheet, or message us for more!`, limit: true }, { status: 429 });
  try {
    const url = await drawSticker(source, prompt);
    await fillGeneration(slot, url);
    return NextResponse.json({ url, style: label });
  } catch (e) {
    await releaseGeneration(slot).catch(() => {});
    const msg = e instanceof Error ? e.message : "";
    console.error("[me/generate]", e);
    return NextResponse.json({ error: /safety|moderat|reject/i.test(msg) ? "That one got blocked. Try a different style or photo." : "Couldn't make that sticker, try again (it didn't count)." }, { status: 502 });
  }
}
