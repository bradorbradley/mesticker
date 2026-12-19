import { NextRequest, NextResponse } from "next/server";
import { orderFromKey, meKey } from "@/lib/me-link";
import { getCreation, validEmail } from "@/lib/guests";
import { checkLoginCode, cleanHandle, joinPhoneAccount, newLoginCode, saveContact, tagOrdersInstagram } from "@/lib/me-account";
import { normalizePhone, sendSms, smsOn } from "@/lib/sms";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

/**
 * The guest saves their details on their page: name (the sheet's title), phone (their account),
 * and optionally email and Instagram handle. POST { k, name?, phone?, email?, instagram?, sms }
 * → { ok, name, phoneTaken?, codeSent? }. A phone that already has an account gets a texted code:
 * POST { k, phone, code } joins this page to that account.
 */
export async function POST(req: NextRequest) {
  if (!checkRateLimit(`me-contact:${getClientIP(req)}`, 30, 3600_000).allowed) return NextResponse.json({ error: "Too many tries" }, { status: 429 });
  const b = (await req.json().catch(() => ({}))) as { k?: string; name?: string; phone?: string; email?: string; instagram?: string; sms?: boolean; code?: string };
  const orderId = orderFromKey(b.k);
  if (!orderId || !(await getCreation(orderId))) return NextResponse.json({ error: "This link isn't valid" }, { status: 404 });
  const phone = b.phone ? normalizePhone(b.phone) : null;
  if (b.phone && !phone) return NextResponse.json({ error: "That phone number doesn't look right" }, { status: 400 });

  if (b.code) {
    if (!phone || !(await checkLoginCode(phone, b.code))) return NextResponse.json({ error: "That code didn't work, try again" }, { status: 400 });
    await joinPhoneAccount(orderId, phone);
    return NextResponse.json({ ok: true, joined: true });
  }

  const email = b.email?.trim() ? b.email.trim() : null;
  if (email && !validEmail(email)) return NextResponse.json({ error: "That email doesn't look right" }, { status: 400 });
  const instagram = cleanHandle(b.instagram);
  if (b.instagram?.trim() && !instagram) return NextResponse.json({ error: "That Instagram handle doesn't look right" }, { status: 400 });
  if (!phone && !email && !instagram) return NextResponse.json({ error: "Add your phone number to save your stickers" }, { status: 400 });
  const r = await saveContact(orderId, { name: b.name ?? null, phone, email, instagram, sms: !!b.sms });
  if (!r) return NextResponse.json({ error: "Couldn't save that, try again" }, { status: 500 });
  if (instagram) await tagOrdersInstagram([r.guest.id, `order:${orderId}`], orderId, instagram).catch(() => {});
  let codeSent = false;
  if (r.phoneTaken && phone && smsOn()) codeSent = await sendSms(phone, `Your MeSticker code: ${await newLoginCode(phone)}`);
  else if (phone && !r.phoneTaken && smsOn()) await sendSms(phone, `Your MeSticker stickers are saved! See them, make more and order sheets here: https://mesticker.fun/me/${meKey(orderId)}  Reply STOP to opt out.`);
  return NextResponse.json({ ok: true, name: r.guest.name, phoneTaken: r.phoneTaken, codeSent });
}
