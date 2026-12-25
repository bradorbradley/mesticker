import type { NextRequest } from "next/server";
import { denied, reply } from "@/lib/admin/auth";
import { listMail, mailOn, sendMail } from "@/lib/booking-mail";
import { listInquiries, markInquiry } from "@/lib/event-inquiries";

export const dynamic = "force-dynamic";

const all = async () => {
  const [requests, mail] = await Promise.all([listInquiries(), listMail()]);
  return { requests, mail, canSend: mailOn() };
};

/** Booking requests from the events page (newest first) and their emails. POST { id, answered } or { id, send: text, req } → the same */
export async function GET(req: NextRequest) {
  const no = await denied(req);
  if (no) return no;
  try {
    return reply(await all());
  } catch (e) {
    console.error("[admin] events failed:", e);
    return reply({ error: "Couldn't load your booking requests." }, 500);
  }
}

export async function POST(req: NextRequest) {
  const no = await denied(req);
  if (no) return no;
  const { id, answered, send, req: once } = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (typeof id !== "string" || !id || id.length > 100) return reply({ error: "Which request?" }, 400);
  try {
    if (send !== undefined) {
      const text = typeof send === "string" ? send.trim().slice(0, 10_000) : "";
      if (!text || typeof once !== "string" || !/^[\w-]{8,64}$/.test(once)) return reply({ error: "Write something first." }, 400);
      const inquiry = (await listInquiries(500)).find((i) => i.id === id);
      if (!inquiry) return reply({ error: "That request isn't there any more." }, 404);
      const why = await sendMail(inquiry, text, once);
      return why ? reply({ error: why }, 502) : reply(await all());
    }
    if (typeof answered !== "boolean") return reply({ error: "Which request?" }, 400);
    if (!(await markInquiry(id, answered))) return reply({ error: "That request isn't there any more." }, 404);
    return reply(await all());
  } catch (e) {
    console.error("[admin] event failed:", e);
    return reply({ error: "That didn't work. Try again." }, 500);
  }
}
