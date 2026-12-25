import { getDb, dbOn } from "@/lib/db";

/** "Book MeSticker for your event" requests from /events. Neon, or memory in dev. */
export interface EventInquiry {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  eventDate: string | null;
  location: string | null;
  guests: string | null;
  hours: string | null;
  eventType: string | null;
  message: string | null;
  createdAt: string;
  /** what the owner keeps on it in /admin (missing on a fresh request) */
  stage?: string;
  price?: number | null;
  paid?: boolean;
  notes?: string | null;
  /** typed in by the owner, not sent from the site */
  mine?: boolean;
}
export type EventPatch = Partial<Omit<EventInquiry, "id" | "createdAt" | "message">>;

const inMemory = () => !dbOn();
const mem = (): EventInquiry[] => (((globalThis as Record<string, unknown>).__eventInquiries ??= []) as EventInquiry[]);

let ready: Promise<unknown> | null = null;
function ensureTable() {
  ready ??= getDb()`
    CREATE TABLE IF NOT EXISTS event_inquiries (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT,
      event_date TEXT,
      location TEXT,
      guests TEXT,
      hours TEXT,
      event_type TEXT,
      message TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `.then(() => getDb()`ALTER TABLE event_inquiries ADD COLUMN IF NOT EXISTS stage TEXT NOT NULL DEFAULT 'new', ADD COLUMN IF NOT EXISTS price INT,
    ADD COLUMN IF NOT EXISTS paid BOOLEAN NOT NULL DEFAULT FALSE, ADD COLUMN IF NOT EXISTS notes TEXT, ADD COLUMN IF NOT EXISTS mine BOOLEAN NOT NULL DEFAULT FALSE`
  ).catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

export async function saveInquiry(i: Omit<EventInquiry, "createdAt">) {
  if (inMemory()) return void mem().unshift({ ...i, createdAt: new Date().toISOString() });
  await ensureTable();
  await getDb()`
    INSERT INTO event_inquiries (id, name, email, phone, event_date, location, guests, hours, event_type, message)
    VALUES (${i.id}, ${i.name}, ${i.email}, ${i.phone}, ${i.eventDate}, ${i.location}, ${i.guests}, ${i.hours}, ${i.eventType}, ${i.message})
  `;
}

export async function listInquiries(limit = 200): Promise<EventInquiry[]> {
  if (inMemory()) return mem().slice(0, limit);
  await ensureTable();
  const rows = (await getDb()`SELECT * FROM event_inquiries ORDER BY created_at DESC LIMIT ${limit}`) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    email: String(r.email),
    phone: (r.phone as string) ?? null,
    eventDate: (r.event_date as string) ?? null,
    location: (r.location as string) ?? null,
    guests: (r.guests as string) ?? null,
    hours: (r.hours as string) ?? null,
    eventType: (r.event_type as string) ?? null,
    message: (r.message as string) ?? null,
    createdAt: new Date(r.created_at as string).toISOString(),
    stage: String(r.stage),
    price: r.price == null ? null : Number(r.price),
    paid: Boolean(r.paid),
    notes: (r.notes as string) ?? null,
    mine: Boolean(r.mine),
  }));
}

/** The owner's changes, only the fields given. False when it isn't there. */
export async function updateInquiry(id: string, p: EventPatch): Promise<boolean> {
  if (inMemory()) {
    const i = mem().find((x) => x.id === id);
    return !!i && !!Object.assign(i, p);
  }
  await ensureTable();
  const has = (k: keyof EventPatch) => p[k] !== undefined;
  const rows = await getDb()`UPDATE event_inquiries SET
      stage = COALESCE(${p.stage ?? null}, stage), name = COALESCE(${p.name ?? null}, name), email = COALESCE(${p.email ?? null}, email),
      paid = COALESCE(${p.paid ?? null}, paid), mine = COALESCE(${p.mine ?? null}, mine),
      phone = CASE WHEN ${has("phone")} THEN ${p.phone ?? null} ELSE phone END,
      event_date = CASE WHEN ${has("eventDate")} THEN ${p.eventDate ?? null} ELSE event_date END,
      location = CASE WHEN ${has("location")} THEN ${p.location ?? null} ELSE location END,
      guests = CASE WHEN ${has("guests")} THEN ${p.guests ?? null} ELSE guests END,
      hours = CASE WHEN ${has("hours")} THEN ${p.hours ?? null} ELSE hours END,
      event_type = CASE WHEN ${has("eventType")} THEN ${p.eventType ?? null} ELSE event_type END,
      notes = CASE WHEN ${has("notes")} THEN ${p.notes ?? null} ELSE notes END,
      price = CASE WHEN ${has("price")} THEN ${p.price ?? null}::int ELSE price END
    WHERE id = ${id} RETURNING id`;
  return rows.length > 0;
}
