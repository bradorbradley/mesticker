import { randomUUID } from "node:crypto";
import { alertPhone } from "@/lib/admin/push";
import { answersTo, bodyText, isThreadAddress, placeMail, replyDomain, type Mail } from "@/lib/booking-mail-rules";
import { dbOn, getDb } from "@/lib/db";
import { listInquiries, markInquiry, type EventInquiry } from "@/lib/event-inquiries";
import { LEGAL } from "@/lib/legal";

/**
 * The emails under each booking request in /admin (Events).
 * Out: the owner writes in the admin, we send it, and the reply-to is that request's own address at our
 * free Resend receiving domain (EVENTS_REPLY_DOMAIN, like abc123.resend.app). In: Resend calls /api/events/mail.
 */
export interface BookingMail { id: string; inquiryId: string | null; out: boolean; from: string; subject: string; body: string; files: string[]; messageId: string | null; at: string }

const API = "https://api.resend.com";
const headers = () => ({ Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" });
const domain = () => replyDomain(process.env.EVENTS_REPLY_DOMAIN);
const sender = () => [process.env.EVENTS_EMAIL_FROM, process.env.BOOTH_EMAIL_FROM, process.env.GUEST_EMAIL_FROM].find((f) => f && !/@resend\.dev\b/i.test(f)) || "MeSticker <stickers@mesticker.fun>";
/** Can the admin send, and will answers come back? */
export const mailOn = () => !!process.env.RESEND_API_KEY && !!domain();

const mem = (): BookingMail[] => (((globalThis as Record<string, unknown>).__bookingMail ??= []) as BookingMail[]);
let ready: Promise<unknown> | null = null;
const ensure = () => (ready ??= getDb()`CREATE TABLE IF NOT EXISTS event_messages (
    id TEXT PRIMARY KEY, inquiry_id TEXT, outgoing BOOLEAN NOT NULL, sender TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
    files JSONB NOT NULL DEFAULT '[]', message_id TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`.catch((e) => { ready = null; throw e; }));

/** False when we already have it. */
async function save(m: BookingMail): Promise<boolean> {
  if (!dbOn()) return mem().some((x) => x.id === m.id) ? false : !!mem().push(m);
  await ensure();
  return (await getDb()`INSERT INTO event_messages (id, inquiry_id, outgoing, sender, subject, body, files, message_id, created_at)
    VALUES (${m.id}, ${m.inquiryId}, ${m.out}, ${m.from}, ${m.subject}, ${m.body}, ${JSON.stringify(m.files)}::jsonb, ${m.messageId}, ${m.at}) ON CONFLICT (id) DO NOTHING RETURNING id`).length > 0;
}

/** Oldest first, the way a conversation reads. */
export async function listMail(): Promise<BookingMail[]> {
  if (!dbOn()) return [...mem()];
  await ensure();
  const rows = (await getDb()`SELECT * FROM event_messages ORDER BY created_at DESC LIMIT 500`) as Record<string, unknown>[];
  return rows.reverse().map((r) => ({
    id: String(r.id), inquiryId: (r.inquiry_id as string) ?? null, out: !!r.outgoing, from: String(r.sender), subject: String(r.subject), body: String(r.body),
    files: (r.files as string[]) ?? [], messageId: (r.message_id as string) ?? null, at: new Date(r.created_at as string).toISOString(),
  }));
}

/** The owner's email to whoever asked. `req` is made once per email on the page, so a double tap or a retry sends it once. Returns what went wrong, or null. */
export async function sendMail(inquiry: EventInquiry, text: string, req: string): Promise<string | null> {
  if (!mailOn()) return "Sending from here isn't set up yet.";
  const before = (await listMail()).filter((m) => m.inquiryId === inquiry.id);
  const last = [...before].reverse().find((m) => !m.out && m.messageId);
  const subject = last ? (/^re:/i.test(last.subject) ? last.subject : `Re: ${last.subject}`) : "MeSticker at your event";
  const res = await fetch(`${API}/emails`, {
    method: "POST",
    headers: { ...headers(), "Idempotency-Key": `booking-${req}` },
    body: JSON.stringify({
      from: sender(), to: [inquiry.email], reply_to: answersTo(inquiry.id, domain()!), subject, text,
      ...(last && { headers: { "In-Reply-To": last.messageId, References: last.messageId } }),
    }),
  }).catch(() => null);
  if (!res?.ok) {
    console.error("[booking-mail] send failed", res?.status ?? "no connection");
    return "It didn't send. Try again.";
  }
  const { id } = (await res.json().catch(() => ({}))) as { id?: string };
  await save({ id: id ?? randomUUID(), inquiryId: inquiry.id, out: true, from: LEGAL.email, subject, body: text, files: [], messageId: null, at: new Date().toISOString() });
  await markInquiry(inquiry.id, true);
  return null;
}

/**
 * Resend says an email came in. Its call is only a hint, never trusted: the email itself is read from Resend
 * with our own key, so a made-up call finds nothing. Throws when it can't be read now (Resend tries again).
 */
export async function receive(emailId: string): Promise<void> {
  const res = await fetch(`${API}/emails/receiving/${emailId}`, { headers: headers() });
  if (!res.ok) throw new Error(`can't read it (${res.status})`);
  const mail = (await res.json()) as Mail;
  const place = placeMail(mail, await listInquiries(500), domain());
  const files = (mail.attachments ?? []).map((a) => a.filename || "file").slice(0, 20);
  const body = bodyText(mail);
  const fresh = await save({
    id: emailId, inquiryId: place.inquiry?.id ?? null, out: place.out, from: place.from, subject: (mail.subject || "(no subject)").slice(0, 300), body, files,
    messageId: mail.message_id ?? null, at: new Date(mail.created_at ?? Date.now()).toISOString(),
  });
  if (!fresh || place.out) return;
  // back on the "to answer" pile, with a buzz (no names on a lock screen)
  if (place.inquiry) await markInquiry(place.inquiry.id, false);
  await alertPhone({ kind: "booking", title: place.inquiry ? "A booking request wrote back" : "New email for your bookings", body: "Open Events to read it.", about: emailId });
  // sent straight to us: the owner's inbox hasn't seen it, so send a copy. One that came through their own Gmail doesn't need it.
  if (place.inquiry && isThreadAddress(mail, domain())) await copyToOwner(emailId, place.inquiry, mail.subject ?? "", body, files.length > 0);
}

async function copyToOwner(emailId: string, inquiry: EventInquiry, subject: string, body: string, withFiles: boolean) {
  let attachments: { path: string; filename: string }[] = [];
  if (withFiles) {
    const list = (await fetch(`${API}/emails/receiving/${emailId}/attachments`, { headers: headers() }).then((r) => (r.ok ? r.json() : null)).catch(() => null)) as { data?: { download_url?: string; filename?: string }[] } | null;
    attachments = (list?.data ?? []).filter((a) => a.download_url).map((a) => ({ path: a.download_url!, filename: a.filename || "file" }));
  }
  const send = (more: object) => fetch(`${API}/emails`, {
    method: "POST",
    headers: { ...headers(), "Idempotency-Key": `booking-copy-${emailId}${"attachments" in more ? "-files" : ""}` },
    body: JSON.stringify({ from: sender(), to: [process.env.EVENTS_NOTIFY_EMAIL || LEGAL.email], reply_to: inquiry.email, subject: `${inquiry.name}: ${subject}`, text: `${body}\n\n--\nAnswer from your admin, so it stays with the request: https://mesticker.fun/admin?tab=events`, ...more }),
  }).then((r) => r.ok).catch(() => false);
  if (!(attachments.length && (await send({ attachments }))) && !(await send({}))) console.error("[booking-mail] copy to the owner failed");
}
