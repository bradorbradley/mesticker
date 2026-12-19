import { NextRequest, NextResponse } from "next/server";
import { meKey } from "@/lib/me-link";
import { latestOrderForEmail } from "@/lib/me-account";
import { validEmail } from "@/lib/guests";
import { studioOn } from "@/lib/studio";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";
import { LEGAL } from "@/lib/legal";

const SITE = "https://mesticker.fun";
const FROM = () => process.env.BOOTH_EMAIL_FROM || process.env.GUEST_EMAIL_FROM;

/**
 * Log in by email: POST { email } emails a link to their page (the link itself is the key).
 * The answer is the same whether or not we know the email, so it can't be used to probe.
 */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  if (!checkRateLimit(`me-email-login:${getClientIP(req)}`, 8, 3600_000).allowed) return NextResponse.json({ error: "Too many tries, take a break" }, { status: 429 });
  const { email } = (await req.json().catch(() => ({}))) as { email?: string };
  if (!validEmail(email)) return NextResponse.json({ error: "That email doesn't look right" }, { status: 400 });
  const key = process.env.RESEND_API_KEY;
  if (!key || !FROM()) return NextResponse.json({ error: "Email isn't set up yet, message us and we'll send your link" }, { status: 503 });
  if (!checkRateLimit(`me-email-login:${email.trim().toLowerCase()}`, 4, 3600_000).allowed) return NextResponse.json({ sent: true });
  const orderId = await latestOrderForEmail(email);
  if (orderId) {
    const url = `${SITE}/me/${meKey(orderId)}`;
    const html = `<div style="font-family:Helvetica,Arial,sans-serif;max-width:520px;margin:auto;text-align:center;color:#1a1a2e;padding:8px">
  <h1 style="font-size:24px;margin:20px 0 8px">Your stickers are waiting ✨</h1>
  <p style="color:#5d5b72;margin:0 0 20px">Tap below to open your MeSticker page: every sheet you've made, ready to order or remix.</p>
  <p style="margin:22px 0"><a href="${url}" style="background:#C2185B;color:#fff;padding:14px 26px;border-radius:999px;text-decoration:none;font-weight:bold">Open my stickers</a></p>
  <p style="color:#9c99a6;font-size:12px">This link is just for you, so don't share it. Didn't ask for it? Ignore this email.<br/>${LEGAL.business}</p>
</div>`;
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM(), to: [email.trim()], subject: "Your MeSticker stickers", html }),
    });
    if (!r.ok) console.error("[email-login] Resend", r.status, (await r.text()).slice(0, 200));
  }
  return NextResponse.json({ sent: true });
}
