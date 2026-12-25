/** Which booking request an email belongs to, and its words. No imports, so it's tested on its own (booking-mail.test.mjs). */

export interface Mail {
  from?: string; to?: string[]; cc?: string[] | null; bcc?: string[] | null; received_for?: string[] | null; subject?: string; text?: string | null; html?: string | null;
  message_id?: string | null; created_at?: string; attachments?: { filename?: string | null }[] | null;
}

export const replyDomain = (v: string | undefined) => (v && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(v.trim()) ? v.trim().toLowerCase() : null);
export const answersTo = (inquiryId: string, domain: string) => `b-${inquiryId}@${domain}`;

/** "Emma <E@x.com>" → "e@x.com" */
export const address = (s: string | null | undefined) => (/<([^<>\s]+@[^<>\s]+)>/.exec(s ?? "")?.[1] ?? /[^\s<>,;:"]+@[^\s<>,;:"]+/.exec(s ?? "")?.[0] ?? "").toLowerCase();
const everyone = (m: Mail) => [...(m.to ?? []), ...(m.cc ?? []), ...(m.bcc ?? []), ...(m.received_for ?? [])].map(address);

const threadId = (m: Mail, domain: string | null) => {
  if (!domain) return null;
  for (const a of everyone(m)) if (a.startsWith("b-") && a.endsWith(`@${domain}`)) return a.slice(2, -domain.length - 1);
  return null;
};
export const isThreadAddress = (m: Mail, domain: string | null) => threadId(m, domain) !== null;

export function bodyText(m: Mail): string {
  const text = m.text?.trim()
    ? m.text
    : (m.html ?? "")
        .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, "\n").replace(/<[^>]*>/g, "")
        .replace(/&nbsp;/gi, " ").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&amp;/gi, "&");
  return text.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 20_000);
}

/** What they wrote now, and the older emails quoted under it. */
export function splitQuote(body: string): [string, string] {
  const at = body.search(/^(On [^\n]{5,200}(\n[^\n]{0,120})?wrote:|-{2,} ?Original Message|_{10,}\n|From: [^\n]+\n(Sent|Date): )/m);
  return at > 0 ? [body.slice(0, at).trim(), body.slice(at).trim()] : [body, ""];
}

/**
 * In order: sent to that request's own address; written by someone who asked (a Gmail filter passes it on);
 * a copy of what the owner wrote to them; or forwarded by hand, with their address in the text.
 * `inquiries` is newest first, so someone who asked twice gets their latest request.
 */
export function placeMail<I extends { id: string; email: string }>(m: Mail, inquiries: I[], domain: string | null): { inquiry: I | null; out: boolean; from: string } {
  const from = address(m.from);
  const id = threadId(m, domain);
  const direct = id && inquiries.find((i) => i.id === id);
  if (direct) return { inquiry: direct, out: false, from };
  const wrote = inquiries.find((i) => i.email.toLowerCase() === from);
  if (wrote) return { inquiry: wrote, out: false, from };
  const to = everyone(m);
  const got = inquiries.find((i) => to.includes(i.email.toLowerCase()));
  if (got) return { inquiry: got, out: true, from };
  const text = bodyText(m), words = new Set((text.toLowerCase().match(/[^\s<>,;:"()[\]]+@[^\s<>,;:"()[\]]+/g) ?? []).map((w) => w.replace(/[.>]+$/, "")));
  const about = inquiries.find((i) => words.has(i.email.toLowerCase()));
  if (!about) return { inquiry: null, out: false, from };
  // the forwarded email's own "From:" line says who wrote it
  const author = address(/^[>*\s]*From:\*?\s*([^\n]+)/im.exec(text)?.[1]);
  return { inquiry: about, out: !!author && author !== about.email.toLowerCase(), from: author || from };
}
