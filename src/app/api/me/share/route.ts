import { NextRequest, NextResponse } from "next/server";
import { linkOwner } from "@/lib/studio-guest";
import { getGuest } from "@/lib/guests";
import { cleanName, shareSheet, shareUrl } from "@/lib/sheet-share";
import { studioOn } from "@/lib/studio";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

/**
 * "Send to Diane": POST { k, sheet, name } → { url, text, name, claimed }. The same sheet and name
 * always give the same link, so sending again is safe.
 */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  if (!checkRateLimit(`me-share:${getClientIP(req)}`, 60, 3600_000).allowed) return NextResponse.json({ error: "Too many tries, take a break" }, { status: 429 });
  const b = (await req.json().catch(() => ({}))) as { k?: string; sheet?: number; name?: string };
  const o = await linkOwner(b.k);
  if ("error" in o) return NextResponse.json({ error: o.error }, { status: o.status });
  const name = cleanName(b.name);
  if (!name) return NextResponse.json({ error: "Who's it for? Add their name" }, { status: 400 });
  const guest = o.guestId ? await getGuest(o.guestId).catch(() => null) : null;
  const sender = guest?.name?.trim().split(/\s+/)[0] || null;
  const s = await shareSheet({ sheetId: Number(b.sheet), name, ownerIds: [o.ownerId, `order:${o.orderId}`], senderOwner: o.ownerId, senderOrder: o.orderId, senderName: sender });
  if (!s) return NextResponse.json({ error: "Couldn't find that sheet" }, { status: 404 });
  const url = shareUrl(s.code);
  const text = `${s.name}! ${sender ? `${sender} made` : "I made"} you a sticker sheet 🎉 See it and make more: ${url}`;
  return NextResponse.json({ url, text, name: s.name, claimed: !!s.claimedAt });
}
