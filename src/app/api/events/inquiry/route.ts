import { randomUUID, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";
import { listInquiries, saveInquiry } from "@/lib/event-inquiries";
import { LEGAL } from "@/lib/legal";

/**
 * Event booking requests from /events.
 *   POST { name, email, phone?, eventDate?, location?, guests?, hours?, eventType?, message?, website? }
 *        → saved, and emailed to EVENTS_NOTIFY_EMAIL (else the business inbox) when RESEND_API_KEY is set
 *   GET  ?key=<MCP_SECRET> → { inquiries } (newest first), for /events/inquiries (the owner's own list is /admin, Events)
 */

// Resend's shared test sender (onboarding@resend.dev) only delivers to the Resend account's own email and is
// refused (403) for any other inbox, so it's never used here: the same verified sender as our other emails is.
const sender = () =>
  [process.env.EVENTS_EMAIL_FROM, process.env.BOOTH_EMAIL_FROM, process.env.GUEST_EMAIL_FROM].find((f) => f && !/@resend\.dev\b/i.test(f)) || "MeSticker <stickers@mesticker.fun>";
const clip = (v: unknown, n: number) => {
  const s = String(v ?? "").trim().slice(0, n);
  return s || null;
};
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function staff(request: NextRequest) {
  const secret = process.env.MCP_SECRET || "";
  const key = request.nextUrl.searchParams.get("key") ?? "";
  const a = Buffer.from(key), b = Buffer.from(secret);
  return !!secret && a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  const rate = checkRateLimit(`event-inquiry:${getClientIP(request)}`, 8, 60 * 60 * 1000);
  if (!rate.allowed) return NextResponse.json({ error: "Too many requests. Try again in a bit, or email mestickerfun@gmail.com." }, { status: 429 });
  try {
    const body = await request.json();
    if (body.website) return NextResponse.json({ ok: true }); // honeypot: bots fill every field
    const name = clip(body.name, 120);
    const email = clip(body.email, 200);
    if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: "Please add your name and a valid email." }, { status: 400 });
    }
    const inquiry = {
      id: randomUUID(),
      name,
      email,
      phone: clip(body.phone, 40),
      eventDate: clip(body.eventDate, 40),
      location: clip(body.location, 200),
      guests: clip(body.guests, 40),
      hours: clip(body.hours, 40),
      eventType: clip(body.eventType, 60),
      message: clip(body.message, 3000),
    };
    await saveInquiry(inquiry);

    // heads-up email to you (optional; the inquiry is saved either way)
    const key = process.env.RESEND_API_KEY;
    const to = process.env.EVENTS_NOTIFY_EMAIL || LEGAL.email;
    if (key) {
      const rows = [
        ["Name", inquiry.name],
        ["Email", inquiry.email],
        ["Phone", inquiry.phone],
        ["Event date", inquiry.eventDate],
        ["Where", inquiry.location],
        ["Guests", inquiry.guests],
        ["Hours", inquiry.hours],
        ["Type", inquiry.eventType],
        ["Details", inquiry.message],
      ]
        .filter(([, v]) => v)
        .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#5d5b72">${k}</td><td style="padding:4px 0">${escapeHtml(String(v))}</td></tr>`)
        .join("");
      await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: sender(),
          to: [to],
          reply_to: inquiry.email,
          subject: `🎉 Event inquiry: ${inquiry.name}${inquiry.eventDate ? ` · ${inquiry.eventDate}` : ""}`,
          html: `<div style="font-family:Helvetica,Arial,sans-serif;color:#1a1a2e"><h2>New MeSticker event inquiry</h2><table>${rows}</table><p>Reply to this email to answer them. All your requests: <a href="https://mesticker.fun/admin?tab=events">your admin</a></p></div>`,
        }),
      })
        .then(async (r) => {
          // the reason's name only: no one's details in the logs
          if (!r.ok) console.error("[events/inquiry] email failed", r.status, ((await r.json().catch(() => null)) as { name?: string } | null)?.name ?? "");
        })
        .catch((e) => console.error("[events/inquiry] email failed", e instanceof Error ? e.name : "unknown"));
    } else {
      console.warn("[events/inquiry] saved, but no email sent: set RESEND_API_KEY");
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[events/inquiry]", e);
    return NextResponse.json({ error: "Couldn't send that. Please email mestickerfun@gmail.com." }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  if (!staff(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ inquiries: await listInquiries() }, { headers: { "Cache-Control": "no-store" } });
}
