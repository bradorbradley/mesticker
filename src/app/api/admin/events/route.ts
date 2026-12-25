import type { NextRequest } from "next/server";
import { denied, reply } from "@/lib/admin/auth";
import { listInquiries, markInquiry } from "@/lib/event-inquiries";

export const dynamic = "force-dynamic";

/** Booking requests from the events page. GET → { requests }, newest first · POST { id, answered } → the same */
export async function GET(req: NextRequest) {
  const no = await denied(req);
  if (no) return no;
  try {
    return reply({ requests: await listInquiries() });
  } catch (e) {
    console.error("[admin] events failed:", e);
    return reply({ error: "Couldn't load your booking requests." }, 500);
  }
}

export async function POST(req: NextRequest) {
  const no = await denied(req);
  if (no) return no;
  const { id, answered } = (await req.json().catch(() => ({}))) as { id?: unknown; answered?: unknown };
  if (typeof id !== "string" || !id || id.length > 100 || typeof answered !== "boolean") return reply({ error: "Which request?" }, 400);
  try {
    if (!(await markInquiry(id, answered))) return reply({ error: "That request isn't there any more." }, 404);
    return reply({ requests: await listInquiries() });
  } catch (e) {
    console.error("[admin] event failed:", e);
    return reply({ error: "That didn't work. Try again." }, 500);
  }
}
