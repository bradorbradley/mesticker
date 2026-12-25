import { bumpOrder, finish, getOrder, listOrders, loadStationReport, queueTable, type QueueOrder } from "@/lib/booth-queue";
import { dbOn, getDb } from "@/lib/db";
import { bumpQueue, readQueueState } from "@/lib/queue-signal";
import { getDoc, putDoc } from "./docs";
import { OWNER_CANCEL, refuse, type AdminMail, type AdminOrder, type AdminStation, type OrderAction } from "./rules";

/** What /admin shows. `status` never touches the database; `queue` is one slim read plus names. */

type Row = Record<string, unknown>;
const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());
const str = (v: unknown) => (typeof v === "string" && v ? v : null);
/** never send a picture inside the answer, only its address */
const pic = (v: unknown) => (typeof v === "string" && /^(https?:\/\/|\/)/.test(v) && v.length < 600 ? v : null);
const json = <T,>(v: unknown): T | null => (v == null ? null : ((typeof v === "string" ? JSON.parse(v) : v) as T));

/** A table that hasn't been made yet has nothing in it; any other error is a real one. */
export async function rowsOrNone(q: Promise<unknown>): Promise<Row[]> {
  try {
    return (await q) as Row[];
  } catch (e) {
    if ((e as { code?: string }).code === "42P01") return [];
    throw e;
  }
}

export async function readStation(): Promise<{ station: AdminStation | null; v: string | null }> {
  const [r, q] = await Promise.all([loadStationReport(), readQueueState()]);
  return {
    v: q?.v ?? null,
    station: r && {
      secondsAgo: r.secondsAgo, nextBeat: r.nextBeat ?? 0, connected: r.connected, printer: r.printer, alerts: r.alerts ?? [], auto: r.auto,
      current: r.current, pause: r.pause ?? null, supplies: r.supplies ?? "", log: (r.log ?? []).slice(0, 8),
    },
  };
}

const kindOf = (boothId: string): AdminOrder["kind"] => (boothId === "mail" ? "mail" : boothId === "studio" ? "studio" : "booth");
const payOf = (kind: AdminOrder["kind"], verified: boolean, checkoutId: string | null): AdminOrder["pay"] =>
  kind === "mail" ? "card" : checkoutId ? (verified ? "card" : "unpaid") : "free";
const sheetsOf = (productId: string) => Math.max(1, productId.split("+").filter(Boolean).length);

const fromQueue = (o: QueueOrder & { detail?: string | null }): AdminOrder => {
  const kind = kindOf(o.boothId);
  return {
    id: o.id, kind, status: o.status, name: null, sheets: sheetsOf(o.productId), pay: payOf(kind, o.verified, o.checkoutId), preview: pic(o.guideUrl),
    stage: o.stage, detail: o.detail ?? null, error: o.error, attempts: o.attempts, createdAt: o.createdAt, claimedAt: o.claimedAt, doneAt: o.doneAt,
  };
};

type Skipped = Record<string, number>;

/** Live orders, failures of the last week, and what printed in the last day. */
export async function readQueue(): Promise<{ orders: AdminOrder[]; mail: AdminMail[]; v: string | null }> {
  // the version first: a change while we read then counts as new, and the page looks again
  const v = (await readQueueState())?.v ?? null;
  const skipped = (await getDoc<Skipped>("skipped").catch(() => null)) ?? {};
  const mark = (o: AdminOrder): AdminOrder => (skipped[o.id] && o.status === "failed" && skipped[o.id] >= Date.parse(o.doneAt ?? o.createdAt) ? { ...o, skipped: true } : o);
  if (!dbOn()) return { orders: (await listOrders(undefined, 100)).map((o) => mark(fromQueue(o))), mail: [], v };

  await queueTable();
  const sql = getDb();
  const [q, m] = await Promise.all([
    sql`SELECT id, booth_id, product_id, checkout_id, verified, status, COALESCE(guides->>0, guide_url) AS preview, attempts, LEFT(error, 300) AS error, detail, stage, created_at, claimed_at, done_at
        FROM booth_queue
        WHERE status = 'printing'
           OR (status = 'queued' AND (verified OR checkout_id IS NULL OR created_at > NOW() - INTERVAL '2 hours'))
           OR (status = 'failed' AND done_at > NOW() - INTERVAL '7 days')
           OR (status = 'done' AND done_at > NOW() - INTERVAL '1 day')
        ORDER BY (status IN ('done', 'failed')), CASE WHEN status IN ('done', 'failed') THEN done_at END DESC, created_at
        LIMIT 120`,
    rowsOrNone(sql`SELECT session_id, status, email, ship, sheets, amount, preview, lines, paid_at, printed_at, shipped_at, created_at, guest_id FROM studio_orders
        WHERE status IN ('paid', 'printing') OR (status = 'shipped' AND shipped_at > NOW() - INTERVAL '7 days')
        ORDER BY COALESCE(paid_at, created_at) LIMIT 100`),
  ]);
  const orders = (q as Row[]).map((r): AdminOrder => {
    const kind = kindOf(String(r.booth_id));
    return {
      id: String(r.id), kind, status: r.status as AdminOrder["status"], name: null, sheets: sheetsOf(String(r.product_id)), pay: payOf(kind, Boolean(r.verified), str(r.checkout_id)),
      preview: pic(r.preview), stage: (r.stage as AdminOrder["stage"]) ?? null, detail: str(r.detail), error: str(r.error), attempts: Number(r.attempts) || 0,
      createdAt: iso(r.created_at)!, claimedAt: iso(r.claimed_at), doneAt: iso(r.done_at),
    };
  });
  await nameThem(orders);
  return { orders: orders.map(mark), mail: m.map(mailFrom), v };
}

export function mailFrom(r: Row): AdminMail {
  const ship = json<{ name?: string; address?: Record<string, string | null> }>(r.ship);
  const a = ship?.address ?? {};
  return {
    id: String(r.session_id), status: r.status as AdminMail["status"], name: ship?.name ?? null, email: str(r.email),
    address: [ship?.name, a.line1, a.line2, [a.city, a.state, a.postal_code].filter(Boolean).join(" "), a.country && a.country !== "US" ? a.country : null].filter((x): x is string => !!x),
    sheets: Number(r.sheets) || 1, amount: Number(r.amount) || 0, preview: pic(r.preview), owner: str(r.guest_id),
    lines: (json<{ label?: string; qty?: number; preview?: string }[]>(r.lines) ?? []).map((l) => ({ label: String(l.label ?? "Sheet"), qty: Number(l.qty) || 1, preview: pic(l.preview) })),
    paidAt: iso(r.paid_at) ?? iso(r.created_at)!, printedAt: iso(r.printed_at), shippedAt: iso(r.shipped_at),
  };
}

/** Whose order it is, and a picture when the queue has none. */
async function nameThem(orders: AdminOrder[]) {
  const sql = getDb();
  const of = (k: AdminOrder["kind"]) => orders.filter((o) => o.kind === k);
  // the queue ids: mail "<uuid>-<stamp>[-n]", studio "sheet-<id>-<stamp>" or "studio-<project>-<stamp>"
  const uuid = (id: string) => id.slice(0, 36);
  const part = (id: string, head: string) => new RegExp(`^${head}-(\\d{1,15})-`).exec(id)?.[1] ?? null;
  const ids = (os: AdminOrder[], f: (id: string) => string | null) => [...new Set(os.map((o) => f(o.id)).filter((x): x is string => !!x))];
  const booth = of("booth").map((o) => o.id), mail = ids(of("mail"), uuid), sheets = ids(of("studio"), (i) => part(i, "sheet")), projects = ids(of("studio"), (i) => part(i, "studio"));
  const [b, m, s, p] = await Promise.all([
    booth.length ? rowsOrNone(sql`SELECT c.order_id AS key, g.name, c.sticker_url AS preview FROM guest_creations c LEFT JOIN event_guests g ON g.id = c.guest_id WHERE c.order_id = ANY(${booth})`) : [],
    mail.length ? rowsOrNone(sql`SELECT queue_id AS key, ship->>'name' AS name, preview FROM studio_orders WHERE queue_id = ANY(${mail})`) : [],
    sheets.length ? rowsOrNone(sql`SELECT id::text AS key, label AS name, sheet_url AS preview FROM studio_sheets WHERE id::text = ANY(${sheets})`) : [],
    projects.length ? rowsOrNone(sql`SELECT id::text AS key, name, sheet_url AS preview FROM ds_projects WHERE id::text = ANY(${projects})`) : [],
  ]);
  const put = (rows: Row[], os: AdminOrder[], f: (id: string) => string | null) => {
    const by = new Map(rows.map((r) => [String(r.key), r]));
    for (const o of os) {
      const r = by.get(f(o.id) ?? "");
      if (!r) continue;
      o.name ??= str(r.name);
      o.preview ??= pic(r.preview);
    }
  };
  put(b, of("booth"), (i) => i);
  put(m, of("mail"), uuid);
  put(s, of("studio"), (i) => part(i, "sheet"));
  put(p, of("studio"), (i) => part(i, "studio"));
}

/** Change an order only if it's still what the owner was looking at, so a double tap or a busy printer can't print it twice. */
async function move(id: string, from: AdminOrder["status"][], to: "queued" | "done" | "failed", error: string | null): Promise<boolean> {
  if (!dbOn()) {
    const o = await getOrder(id);
    if (!o || !from.includes(o.status)) return false;
    await finish(id, to === "queued" ? "requeue" : to, error ?? undefined);
    return true;
  }
  const rows = await getDb()`
    UPDATE booth_queue SET status = ${to}, error = ${error},
      done_at = CASE WHEN ${to} = 'queued' THEN NULL WHEN status = 'failed' THEN COALESCE(done_at, NOW()) ELSE NOW() END,
      claimed_at = CASE WHEN ${to} = 'queued' THEN NULL ELSE claimed_at END
    WHERE id = ${id} AND status = ANY(${from}) RETURNING id`;
  if (rows.length) await bumpQueue();
  return rows.length > 0;
}

/** Do it, or say why not. */
export async function actOnOrder(action: OrderAction, id: string, sure: { nothingCameOut?: boolean; confirmed?: boolean }): Promise<string | null> {
  if (dbOn()) await queueTable();
  const cur = await getOrder(id);
  if (!cur) return "That order isn't there any more.";
  const o = fromQueue(cur);
  const no = refuse(action, o, sure);
  if (no) return no;
  const changed = "This order just changed. Have another look.";
  switch (action) {
    case "retry":
      return (await move(id, ["failed"], "queued", null)) ? null : changed;
    case "reprint":
      return (await move(id, ["done"], "queued", null)) ? null : changed;
    case "cameOut":
      return (await move(id, ["failed"], "done", null)) ? null : changed;
    case "cancel":
      return (await move(id, ["queued", "printing"], "failed", OWNER_CANCEL)) ? null : changed;
    case "front":
      return (await bumpOrder(id)) ? null : changed;
    case "skip": {
      const all = (await getDoc<Skipped>("skipped")) ?? {};
      const keep = Object.entries(all).filter(([, at]) => Date.now() - at < 14 * 24 * 3600_000);
      await putDoc("skipped", Object.fromEntries([...keep, [id, Date.now()]]));
      return null;
    }
  }
}
