import { NextRequest, NextResponse } from "next/server";
import { boothOpen, stationAuthorized } from "@/lib/booth-queue";

/** emails shown in full only with the station key; the guest log itself needs no key */
const mask = (e: string | null | undefined, full: boolean) => {
  if (!e) return e ?? null;
  if (full) return e;
  const [u, d] = e.split("@");
  return d ? `${u.slice(0, 2)}•••@${d}` : e;
};
import { attachGuest, detachGuest, getCreation, guestLog, hasEmail, listGuests } from "@/lib/guests";
import { listOrders } from "@/lib/booth-queue";

/** Event guests for the admin (station key). ?format=csv downloads a spreadsheet. */
export const dynamic = "force-dynamic";

const cell = (v: unknown) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function GET(request: NextRequest) {
  const full = stationAuthorized(request);
  // the full email list (CSV) still needs the key
  if (!full && request.nextUrl.searchParams.get("format") === "csv") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // ?log=1: every creation with its images and print status (the admin's guest log)
  if (request.nextUrl.searchParams.get("log")) {
    const [log, orders] = await Promise.all([guestLog(), listOrders(undefined, 300).catch(() => [])]);
    const status = new Map(orders.map((o) => [o.id, o.status]));
    return NextResponse.json({ log: log.map((c) => ({ ...c, email: mask(c.email, full), print: status.get(c.orderId) ?? null })) });
  }
  const guests = await listGuests();
  if (request.nextUrl.searchParams.get("format") === "csv") {
    const head = ["email", "name", "signed_up", "events", "orders", "media_release", "marketing_ok", "unsubscribed", "gallery_token"];
    const rows = guests.map((g) => [hasEmail(g.email) ? g.email : "", g.name, g.createdAt, g.events.join(" "), g.orders, g.mediaConsent ? "yes" : "no", g.marketingConsent && !g.unsubscribedAt ? "yes" : "no", g.unsubscribedAt ?? "", g.token]);
    const csv = [head, ...rows].map((r) => r.map(cell).join(",")).join("\n");
    return new NextResponse(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="mesticker-guests-${new Date().toISOString().slice(0, 10)}.csv"` } });
  }
  return NextResponse.json({
    total: guests.length,
    media: guests.filter((g) => g.mediaConsent).length,
    marketing: guests.filter((g) => g.marketingConsent && !g.unsubscribedAt).length,
    guests: guests.slice(0, 200).map((g) => ({ email: hasEmail(g.email) ? mask(g.email, full) : "", name: g.name, createdAt: g.createdAt, orders: g.orders, media: g.mediaConsent, marketing: g.marketingConsent && !g.unsubscribedAt })),
  });
}

/**
 * Link a rebuilt order to the guest whose original never reached the queue (admin):
 * POST { orderId, name, event } attaches the order only if it has no guest yet and that
 * guest has no creation at the event, so it can't take over anyone else's stickers.
 */
export async function POST(request: NextRequest) {
  if (!boothOpen(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { orderId, name, event, after, action } = (await request.json().catch(() => ({}))) as { orderId?: string; name?: string; event?: string; after?: string; action?: string };
  // { action: "detach", orderId, name }: drop one of that guest's orders from the album (names must match)
  if (action === "detach" && orderId && name) {
    const log = await guestLog(1000);
    const c = log.find((x) => x.orderId === orderId);
    if (!c || (c.name ?? "").trim().toLowerCase() !== name.trim().toLowerCase()) return NextResponse.json({ error: "No such order for that name" }, { status: 404 });
    return NextResponse.json({ ok: await detachGuest(orderId) });
  }
  if (!orderId || !name || !event) return NextResponse.json({ error: "orderId, name, event" }, { status: 400 });
  const c = await getCreation(orderId);
  if (!c || c.event !== event) return NextResponse.json({ error: "No such order at this event" }, { status: 404 });
  if (c.guestId) return NextResponse.json({ error: "Order already has a guest" }, { status: 409 });
  const matches = (await listGuests()).filter((g) => (g.name ?? "").trim().toLowerCase() === name.trim().toLowerCase() && (g.lastEvent === event || g.events.includes(event)) && g.orders === 0 && (!after || g.createdAt >= after));
  if (matches.length !== 1) return NextResponse.json({ error: `${matches.length} guests match` }, { status: 409 });
  const linked = await attachGuest(orderId, matches[0].id);
  return NextResponse.json({ ok: !!linked, guest: matches[0].name });
}
