import { NextRequest, NextResponse } from "next/server";
import { stationAuthorized } from "@/lib/booth-queue";

/** emails shown in full only with the station key; the guest log itself needs no key */
const mask = (e: string | null | undefined, full: boolean) => {
  if (!e) return e ?? null;
  if (full) return e;
  const [u, d] = e.split("@");
  return d ? `${u.slice(0, 2)}•••@${d}` : e;
};
import { guestLog, hasEmail, listGuests } from "@/lib/guests";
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
