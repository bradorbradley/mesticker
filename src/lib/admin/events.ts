import { randomUUID } from "node:crypto";
import { bundlePrice } from "@/lib/booth-config";
import { queueTable } from "@/lib/booth-queue";
import { dbOn, getDb } from "@/lib/db";
import { listInquiries, saveInquiry, updateInquiry, type EventInquiry, type EventPatch } from "@/lib/event-inquiries";
import { PARTY_EVENTS } from "@/lib/party-events";
import { rowsOrNone } from "./data";
import { isDay, STAGES, type Stage } from "./home-math";

/** Bookings (from the site's form, or typed in by the owner) and how the parties went. */
export interface AdminEvent {
  id: string; stage: Stage; name: string; email: string | null; phone: string | null; date: string | null; place: string | null; guests: string | null; hours: string | null;
  type: string | null; message: string | null; notes: string | null; price: number | null; paid: boolean; mine: boolean; at: string;
}
export interface Party { slug: string; name: string; when: string | null; on: string | null; free: boolean; guests: number; stickers: number; sheets: number; failed: number; cents: number }

const from = (i: EventInquiry): AdminEvent => ({
  id: i.id, stage: STAGES.includes(i.stage as Stage) ? (i.stage as Stage) : "new", name: i.name, email: i.email || null, phone: i.phone, date: i.eventDate, place: i.location, guests: i.guests, hours: i.hours,
  type: i.eventType, message: i.message, notes: i.notes ?? null, price: i.price ?? null, paid: !!i.paid, mine: !!i.mine, at: i.createdAt,
});

export async function readEvents(): Promise<{ events: AdminEvent[]; parties: Party[] }> {
  const [list, parties] = await Promise.all([listInquiries(500), readParties()]);
  return { events: list.map(from), parties };
}

/** The parties with their own booth page: guests, sheets and money from what really happened there. */
async function readParties(): Promise<Party[]> {
  const all = Object.values(PARTY_EVENTS);
  if (!dbOn()) return all.map((e) => ({ slug: e.slug, name: e.name, when: e.when ?? null, on: null, free: e.free, guests: 0, stickers: 0, sheets: 0, failed: 0, cents: 0 }));
  await queueTable();
  const sql = getDb();
  const slugs = all.map((e) => e.slug);
  const [made, printed] = await Promise.all([
    rowsOrNone(sql`SELECT event, COUNT(*)::int AS n, COUNT(DISTINCT COALESCE(guest_id, order_id))::int AS guests, mode() WITHIN GROUP (ORDER BY (created_at AT TIME ZONE 'America/New_York')::date)::text AS day
        FROM guest_creations WHERE event = ANY(${slugs}) GROUP BY 1`),
    rowsOrNone(sql`SELECT c.event, q.status, q.verified AND q.checkout_id IS NOT NULL AND q.checkout_id NOT LIKE 'cs_test%' AS paid, array_length(string_to_array(q.product_id, '+'), 1) AS n, COUNT(*)::int AS orders
        FROM booth_queue q JOIN guest_creations c ON c.order_id = q.id WHERE c.event = ANY(${slugs}) GROUP BY 1, 2, 3, 4`),
  ]);
  return all
    .map((e): Party => {
      const m = made.find((r) => r.event === e.slug), q = printed.filter((r) => r.event === e.slug);
      const sum = (rows: typeof q, f: (n: number) => number) => rows.reduce((t, r) => t + f(Number(r.n) || 1) * Number(r.orders), 0);
      return {
        slug: e.slug, name: e.name, when: e.when ?? null, on: m ? String(m.day) : null, free: e.free, guests: Number(m?.guests) || 0, stickers: Number(m?.n) || 0,
        sheets: sum(q.filter((r) => r.status === "done"), (n) => n), failed: q.filter((r) => r.status === "failed").reduce((t, r) => t + Number(r.orders), 0), cents: sum(q.filter((r) => r.paid), bundlePrice),
      };
    })
    .sort((a, b) => (b.on ?? "").localeCompare(a.on ?? ""));
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) || null : v === null ? null : undefined);

/** What the page sent, made safe. Undefined: not sent, leave it. A string: why not. */
export function cleanEvent(x: Record<string, unknown>): EventPatch | string {
  const p: EventPatch = {};
  if (x.stage !== undefined) {
    if (!STAGES.includes(x.stage as Stage)) return "Unknown step.";
    p.stage = x.stage as Stage;
  }
  if (x.name !== undefined) {
    const name = text(x.name, 120);
    if (!name) return "Who is it for?";
    p.name = name;
  }
  if (x.email !== undefined) {
    const email = text(x.email, 200) ?? "";
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "That email doesn't look right.";
    p.email = email;
  }
  if (x.date !== undefined) {
    const d = text(x.date, 40) ?? null;
    if (d && !isDay(d)) return "Pick a date.";
    p.eventDate = d;
  }
  if (x.price !== undefined) {
    if (x.price !== null && !(Number.isInteger(x.price) && (x.price as number) >= 0 && (x.price as number) <= 10_000_000)) return "That price doesn't look right.";
    p.price = x.price as number | null;
  }
  if (x.paid !== undefined) p.paid = x.paid === true;
  const put = (k: "phone" | "location" | "guests" | "hours" | "eventType" | "notes", v: unknown, max: number) => {
    const t = text(v, max);
    if (t !== undefined) p[k] = t;
  };
  put("phone", x.phone, 40);
  put("location", x.place, 200);
  put("guests", x.guests, 40);
  put("hours", x.hours, 40);
  put("eventType", x.type, 60);
  put("notes", x.notes, 4000);
  return p;
}

export async function saveEvent(id: string, x: Record<string, unknown>): Promise<string | null> {
  const p = cleanEvent(x);
  if (typeof p === "string") return p;
  return (await updateInquiry(id, p)) ? null : "That event isn't there any more.";
}

/** A booking that came by phone, DM or in person. */
export async function addEvent(x: Record<string, unknown>): Promise<string | null> {
  const p = cleanEvent({ ...x, name: x.name ?? "" });
  if (typeof p === "string") return p;
  const id = randomUUID();
  await saveInquiry({ id, name: p.name!, email: p.email ?? "", phone: p.phone ?? null, eventDate: p.eventDate ?? null, location: p.location ?? null, guests: p.guests ?? null, hours: p.hours ?? null, eventType: p.eventType ?? null, message: null });
  await updateInquiry(id, { stage: p.stage ?? "talking", price: p.price ?? null, paid: p.paid ?? false, notes: p.notes ?? null, mine: true });
  return null;
}
