import { meKey } from "@/lib/me-link";
import { latestOrderForEmail } from "@/lib/me-account";
import { LEGAL } from "@/lib/legal";
import { acctToken } from "@/lib/account-link";

const SITE = "https://mesticker.fun";
const FROM = () => process.env.BOOTH_EMAIL_FROM || process.env.GUEST_EMAIL_FROM;

/** Can we send email at all? (Resend key + a from address) */
export const emailOn = () => !!(process.env.RESEND_API_KEY && FROM());

/** Email a link to their newest page. False when there's no page for that email or email isn't set up. */
export async function sendPageLink(email: string, o: { heading?: string; intro?: string } = {}): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key || !FROM()) return false;
  const orderId = await latestOrderForEmail(email);
  if (!orderId) return false;
  const url = `${SITE}/me/${meKey(orderId)}`;
  const html = `<div style="font-family:Helvetica,Arial,sans-serif;max-width:520px;margin:auto;text-align:center;color:#1a1a2e;padding:8px">
  <h1 style="font-size:24px;margin:20px 0 8px">${o.heading ?? "Your stickers are waiting ✨"}</h1>
  <p style="color:#5d5b72;margin:0 0 20px">${o.intro ?? "Tap below to open your MeSticker page: every sheet you've made, ready to order or remix."}</p>
  <p style="margin:22px 0"><a href="${url}" style="background:#C2185B;color:#fff;padding:14px 26px;border-radius:999px;text-decoration:none;font-weight:bold">Open my stickers</a></p>
  <p style="color:#9c99a6;font-size:12px">This link is just for you, so don't share it. Didn't ask for it? Ignore this email.<br/>${LEGAL.business}</p>
</div>`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM(), to: [email.trim()], subject: "Your MeSticker stickers", html }),
  });
  if (!r.ok) console.error("[login-email] Resend", r.status, (await r.text()).slice(0, 200));
  return r.ok;
}

/**
 * Log in by email for an address with no page yet: a "start your stickers" link that logs them in
 * on that phone (the tabs, on Create), so their first photo makes a page with this email.
 */
export async function sendStartLink(email: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key || !FROM()) return false;
  const url = `${SITE}/start/${acctToken(email, 14)}`;
  const html = `<div style="font-family:Helvetica,Arial,sans-serif;max-width:520px;margin:auto;text-align:center;color:#1a1a2e;padding:8px">
  <h1 style="font-size:24px;margin:20px 0 8px">Let's make your stickers ✨</h1>
  <p style="color:#5d5b72;margin:0 0 20px">There are no stickers under this email yet. Tap below, snap a selfie, and watch 12 stickers of you appear. They'll be saved to this email.</p>
  <p style="margin:22px 0"><a href="${url}" style="background:#C2185B;color:#fff;padding:14px 26px;border-radius:999px;text-decoration:none;font-weight:bold">Start my stickers</a></p>
  <p style="color:#9c99a6;font-size:12px">This link is just for you and works for 14 days. Didn't ask for it? Ignore this email.<br/>${LEGAL.business}</p>
</div>`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM(), to: [email.trim()], subject: "Start your MeSticker stickers", html }),
  });
  if (!r.ok) console.error("[login-email] Resend", r.status, (await r.text()).slice(0, 200));
  return r.ok;
}
