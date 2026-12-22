import { NextRequest, NextResponse } from "next/server";
import { sendPageLink, sendStartLink } from "@/lib/login-email";
import { validEmail } from "@/lib/guests";
import { studioOn } from "@/lib/studio";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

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
  // their page, or (no page yet) a link to start one under this email: the reply is the same either way
  if (!(await sendPageLink(email).catch(() => false))) await sendStartLink(email).catch(() => false);
  return NextResponse.json({ sent: true });
}
