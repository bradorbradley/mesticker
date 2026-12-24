import { bringAlong } from "@/lib/me-account";
import { NextRequest, NextResponse } from "next/server";
import { orderFromKey } from "@/lib/me-link";
import { getCreation, setGuestEmail, validEmail } from "@/lib/guests";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

/** A returning guest adds their email (their account) before making new stickers. */
export async function POST(req: NextRequest) {
  if (!checkRateLimit(`me-account:${getClientIP(req)}`, 20, 3600_000).allowed) return NextResponse.json({ error: "Too many tries" }, { status: 429 });
  const { k, email, name, marketing } = (await req.json().catch(() => ({}))) as { k?: string; email?: string; name?: string; marketing?: boolean };
  const orderId = orderFromKey(k);
  if (!orderId || !(await getCreation(orderId))) return NextResponse.json({ error: "This link isn't valid" }, { status: 404 });
  if (!validEmail(email)) return NextResponse.json({ error: "Please enter a valid email" }, { status: 400 });
  const guest = await setGuestEmail(orderId, { email, name: typeof name === "string" ? name : null, marketing: !!marketing });
  if (guest) await bringAlong(orderId, guest.id).catch((e) => console.error("[me/account] bring sheets along", e));
  if (!guest) return NextResponse.json({ error: "Couldn't save that, try again" }, { status: 500 });
  return NextResponse.json({ ok: true, name: guest.name });
}
