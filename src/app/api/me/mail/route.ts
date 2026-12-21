import { NextRequest, NextResponse } from "next/server";
import { orderFromKey } from "@/lib/me-link";
import { enqueue } from "@/lib/booth-queue";
import { getMailOrder, setMailStatus, studioOn } from "@/lib/studio";
import { MAIL_ADMIN_ID } from "@/lib/studio-notify";
import type { QueueItem } from "@/lib/booth-queue";
import { pageUrl, withQr } from "@/lib/sheet-qr";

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
    // a fresh queue id each time, so "print again" makes another copy; pages with different trims
    // (a mixed bag) go to the printer as separate jobs, each with its own trim
    const all = o.items as (QueueItem & { frame?: string | null })[];
    const perPage = all.some((it) => "frame" in it);
    const groups = new Map<string, (QueueItem & { frame?: string | null })[]>();
    for (const it of all) {
      const key = perPage ? it.frame ?? "" : o.frame ?? "";
      groups.set(key, [...(groups.get(key) ?? []), it]);
    }
    const stamp = Date.now().toString(36);
    let g = 0;
    for (const [frame, items] of groups) {
      const pages = [...new Set(items.map((it) => it.sheet ?? 0))].sort((a, b) => a - b);
      const renum = items.map((x) => {
        const { frame: _drop, ...it } = x; // eslint-disable-line @typescript-eslint/no-unused-vars
        return { ...it, sheet: pages.indexOf(it.sheet ?? 0) };
      });
      await enqueue({
        id: `${o.queueId}-${stamp}${groups.size > 1 ? `-${g++}` : ""}`, boothId: "mail", productId: Array(pages.length).fill("pose").join("+"), checkoutId: null, verified: true,
        // the QR on the backing opens their page
        kitUrl: "", guideUrl: null, guides: [], items: await withQr(renum as QueueItem[], o.orderId ? pageUrl(o.orderId) : null), frame: frame || null,
      });
    }
    await setMailStatus(o.sessionId, "printing");
  } else if (action === "shipped") await setMailStatus(o.sessionId, "shipped");
  else if (action === "undo") await setMailStatus(o.sessionId, "paid");
  else return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  return NextResponse.json({ ok: true });
}
