import { pageUrl } from "@/lib/page-slug";
import { NextRequest, NextResponse, after } from "next/server";
import { orderFromKey } from "@/lib/me-link";
import { getCreation, validEmail } from "@/lib/guests";
import { checkLoginCode, cleanHandle, joinPhoneAccount, newLoginCode, saveContact, tagOrdersInstagram } from "@/lib/me-account";
import { normalizePhone, sendSms, smsOn } from "@/lib/sms";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";
import { linkOwner } from "@/lib/studio-guest";
import { studioSheets } from "@/lib/studio";
import { sheetsExtras } from "@/lib/me-account";
import { warmTitle } from "@/lib/party-studio";
import { DEFAULT_STYLE_ID, styleById } from "@/lib/sticker-styles";

/** Their name just arrived (usually while the first sheet is drawing): letter it now, so laying out the sheet doesn't wait for it. */
async function warmName(k: unknown, name: string) {
  const first = name.trim().split(/\s+/)[0]?.replace(/[^\p{L}\p{N} '&.!-]/gu, "").slice(0, 24);
  if (!first) return;
  const o = await linkOwner(k);
  const themes = new Set<string>();
  if (!("error" in o)) {
    const open = (await studioSheets(o.ownerId, o.orderId).catch(() => [])).filter((s) => !s.sheetUrl).slice(0, 3);
    const x = await sheetsExtras(open.map((s) => s.id)).catch(() => new Map());
    open.forEach((s) => { const t = x.get(s.id)?.theme; if (t) themes.add(t); });
  }
  // the sheet may not exist yet (the name can beat it): the default look's trim is the likely one
  if (!themes.size) themes.add(styleById(DEFAULT_STYLE_ID)?.theme ?? "classic");
  await Promise.all([...themes].map((t) => warmTitle(first, t).catch(() => {})));
}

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
  if (b.name?.trim()) after(() => warmName(b.k, b.name!).catch(() => {}));
  if (instagram) await tagOrdersInstagram([r.guest.id, `order:${orderId}`], orderId, instagram).catch(() => {});
  let codeSent = false;
  if (r.phoneTaken && phone && smsOn()) codeSent = await sendSms(phone, `Your MeSticker code: ${await newLoginCode(phone)}`);
  else if (phone && !r.phoneTaken && smsOn()) await sendSms(phone, `Your MeSticker stickers are saved! See them, make more and order sheets here: ${await pageUrl(orderId, b.name ?? null)}  Reply STOP to opt out.`);
  return NextResponse.json({ ok: true, name: r.guest.name, phoneTaken: r.phoneTaken, codeSent });
}
