import { NextRequest, NextResponse } from "next/server";
import { receive } from "@/lib/booking-mail";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

export const maxDuration = 30;

/** Resend's "email.received" webhook. Only the id is used; the email is read back from Resend (see receive). */
export async function POST(req: NextRequest) {
  if (!process.env.RESEND_API_KEY) return NextResponse.json({ ok: false }, { status: 503 });
  if (!checkRateLimit(`booking-mail:${getClientIP(req)}`, 120, 60 * 60 * 1000).allowed) return NextResponse.json({ ok: false }, { status: 429 });
  const event = (await req.json().catch(() => null)) as { type?: string; data?: { email_id?: string } } | null;
  const id = event?.data?.email_id;
  if (event?.type !== "email.received" || typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ ok: true });
  try {
    await receive(id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[booking-mail] receive failed:", e instanceof Error ? e.message : "unknown");
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
