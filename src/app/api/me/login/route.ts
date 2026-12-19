import { NextRequest, NextResponse } from "next/server";
import { meKey } from "@/lib/me-link";
import { checkLoginCode, latestOrderForPhone, newLoginCode } from "@/lib/me-account";
import { normalizePhone, sendSms, smsOn } from "@/lib/sms";
import { studioOn } from "@/lib/studio";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

/**
 * Back to "my stickers" with a phone number: POST { phone } texts a code; POST { phone, code } → { url }.
 * The answer to the first step is the same whether or not the number has an account.
 */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  if (!checkRateLimit(`me-login:${getClientIP(req)}`, 12, 3600_000).allowed) return NextResponse.json({ error: "Too many tries, take a break" }, { status: 429 });
  const b = (await req.json().catch(() => ({}))) as { phone?: string; code?: string };
  const phone = normalizePhone(b.phone);
  if (!phone) return NextResponse.json({ error: "That phone number doesn't look right" }, { status: 400 });
  if (!b.code) {
    if (!smsOn()) return NextResponse.json({ error: "Texting isn't switched on yet. Open the link from your text or email instead." }, { status: 503 });
    if (await latestOrderForPhone(phone)) await sendSms(phone, `Your MeSticker code: ${await newLoginCode(phone)}`);
    return NextResponse.json({ sent: true });
  }
  if (!(await checkLoginCode(phone, b.code))) return NextResponse.json({ error: "That code didn't work, try again" }, { status: 400 });
  const orderId = await latestOrderForPhone(phone);
  if (!orderId) return NextResponse.json({ error: "No stickers on that number yet" }, { status: 404 });
  return NextResponse.json({ url: `/me/${meKey(orderId)}` });
}
