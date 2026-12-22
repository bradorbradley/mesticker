import { NextRequest, NextResponse } from "next/server";
import { orderFromKey } from "@/lib/me-link";
import { validEmail } from "@/lib/guests";
import { claimShare, cleanName } from "@/lib/sheet-share";
import { sendPageLink } from "@/lib/login-email";
import { studioOn } from "@/lib/studio";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

/**
 * Claim a sheet someone sent you: POST { code, name, email }.
 * → { url } (their page, and this device is logged in to it), or { existing, emailed } when the
 * email already has a page (the sheet is added there and the page link is emailed), or { taken }.
 */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  if (!checkRateLimit(`share-claim:${getClientIP(req)}`, 20, 3600_000).allowed) return NextResponse.json({ error: "Too many tries, take a break" }, { status: 429 });
  const b = (await req.json().catch(() => ({}))) as { code?: string; name?: string; email?: string };
  if (!cleanName(b.name)) return NextResponse.json({ error: "Add your first name" }, { status: 400 });
  if (!validEmail(b.email)) return NextResponse.json({ error: "That email doesn't look right" }, { status: 400 });
  const deviceOrder = orderFromKey(req.cookies.get("ms_me")?.value);
  const r = await claimShare(String(b.code ?? ""), { name: String(b.name), email: String(b.email), deviceOrder });
  if (r.kind === "error") return NextResponse.json({ error: r.error }, { status: 400 });
  if (r.kind === "taken") return NextResponse.json({ taken: true }, { status: 409 });
  if (r.kind === "existing") {
    const emailed = await sendPageLink(r.email, { heading: "A new sticker sheet for you 🎉", intro: "Someone sent you a sticker sheet. It's on your MeSticker page now, ready to change, remix or order." }).catch(() => false);
    return NextResponse.json({ existing: true, emailed });
  }
  const res = NextResponse.json({ url: r.url }); // opens on their new sheet (?tab=create would open the camera)
  res.cookies.set("ms_me", r.key, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  return res;
}
