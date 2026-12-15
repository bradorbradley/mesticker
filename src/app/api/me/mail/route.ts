import { NextRequest, NextResponse } from "next/server";
import { orderFromKey } from "@/lib/me-link";
import { enqueue } from "@/lib/booth-queue";
import { getMailOrder, setMailStatus, studioOn } from "@/lib/studio";
import { MAIL_ADMIN_ID } from "@/lib/studio-notify";
import type { QueueItem } from "@/lib/booth-queue";

/**
 * The owner's mail queue actions. POST { k, id, action }:
 *  print   — send the paid sheets to the print station (it prints them like a booth order)
 *  shipped — mark it mailed;  undo — back to "paid"
 */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available" }, { status: 503 });
  const { k, id, action } = (await req.json().catch(() => ({}))) as { k?: string; id?: string; action?: string };
  if (orderFromKey(k) !== MAIL_ADMIN_ID) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const o = typeof id === "string" ? await getMailOrder(id) : null;
  if (!o || o.status === "pending") return NextResponse.json({ error: "No paid order with that id" }, { status: 404 });
  if (action === "print") {
    if (!o.items?.length) return NextResponse.json({ error: "This order has no sheet saved, print it from the preview" }, { status: 400 });
    // a fresh queue id each time, so "print again" makes another copy
    await enqueue({
      id: `${o.queueId}-${Date.now().toString(36)}`, boothId: "mail", productId: Array(o.sheets).fill("pose").join("+"), checkoutId: null, verified: true,
      kitUrl: "", guideUrl: null, guides: [], items: o.items as QueueItem[], frame: o.frame,
    });
    await setMailStatus(o.sessionId, "printing");
  } else if (action === "shipped") await setMailStatus(o.sessionId, "shipped");
  else if (action === "undo") await setMailStatus(o.sessionId, "paid");
  else return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  return NextResponse.json({ ok: true });
}
