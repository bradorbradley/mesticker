import { NextRequest, NextResponse } from "next/server";
import { guestIdsForEmail } from "@/lib/me-account";
import { ordersOf } from "@/lib/studio";
import { pageOwner } from "@/lib/studio-guest";

/** The orders placed from this page (or this person's other pages) and where each one is. No addresses. POST { k } */
export async function POST(req: NextRequest) {
  const { k } = (await req.json().catch(() => ({}))) as { k?: string };
  const o = await pageOwner(k);
  if ("error" in o) return NextResponse.json({ error: o.error }, { status: o.status });
  const ids = o.email ? await guestIdsForEmail(o.email).catch(() => []) : [];
  const orders = await ordersOf([...new Set([...o.ownerIds, ...ids])], o.orderId);
  return NextResponse.json({
    orders: orders.map((x) => ({
      id: x.queueId, status: x.status, sheets: x.sheets, amount: x.amount,
      lines: x.lines?.length ? x.lines.map((l) => ({ label: l.label, preview: l.preview, qty: l.qty })) : [{ label: "Sticker sheet", preview: x.preview, qty: x.sheets }],
      orderedAt: x.paidAt ?? x.createdAt, printedAt: x.printedAt, shippedAt: x.shippedAt,
    })),
  });
}
