import { timingSafeEqual } from "node:crypto";
import { getDb, dbOn } from "@/lib/db";
import { bundlePrice } from "@/lib/booth-config";
import { bumpQueue, readDoc, writeDoc } from "@/lib/queue-signal";
import { r2On } from "@/lib/r2";

/**
 * Booth print queue. Every paid booth order lands here (enqueued by
 * /api/booth/kit), and the print station on the Mac pulls them from
 * /api/booth/queue with the station key (MCP_SECRET).
 *
 *   queued → printing (claimed by the station) → done | failed
 *
 * While an order is "printing" the station reports a finer `stage`
 * ("preparing" → "printing" once Print & Cut is pressed), which the guest's
 * screen shows as a live progress bar (/api/booth/order-status).
 *
 * A "printing" order that isn't finished within STALE_MINUTES goes back to
 * the front of the line, so a crashed station never loses an order.
 *
 * Neon in production; without DATABASE_URL (local dev) it lives in memory.
 */

export type QueueStatus = "queued" | "printing" | "done" | "failed";
export type QueueStage = "preparing" | "printing";
export const QUEUE_STAGES: QueueStage[] = ["preparing", "printing"];

/** One sticker placement: on which sheet (0-based), slot n, where and how big (inches from the printable area's top-left). */
export interface QueueItem {
  n: number;
  url: string;
  w: number;
  h: number;
  sheet?: number;
  x?: number;
  y?: number;
  /** event logo / handle pill: printed, but not one of the guest's own stickers */
  brand?: boolean;
  /** printed on the backing paper, not a sticker: no cut line (the sheet's QR code) */
  backing?: boolean;
}

export interface QueueOrder {
  id: string;
  boothId: string;
  productId: string;
  checkoutId: string | null;
  /** true when Stripe confirmed payment; false for free mode / cash */
  verified: boolean;
  status: QueueStatus;
  kitUrl: string;
  guideUrl: string | null;
  /** numbered guide per sheet, in sheet order */
  guides: string[];
  items: QueueItem[];
  attempts: number;
  error: string | null;
  createdAt: string;
  claimedAt: string | null;
  doneAt: string | null;
  stage: QueueStage | null;
  stageAt: string | null;
  /** printed trim under the stickers (event sheets) */
  frame?: string | null;
  /** sheets in the order (slim lists, where items are left out) */
  sheets?: number;
}

export const STALE_MINUTES = 15;

/** Station auth: `Authorization: Bearer <MCP_SECRET>` or `?key=<MCP_SECRET>`. */
/**
 * The booth's own controls (print queue, printing, the free-event switch) are open: the owner runs
 * them from whatever device they're holding, no key. BOOTH_ADMIN_OPEN=0 in Vercel closes them again
 * (then the station key is needed, as before).
 */
export function boothOpen(req: Request) {
  return process.env.BOOTH_ADMIN_OPEN !== "0" || stationAuthorized(req);
}

export function stationAuthorized(req: Request) {
  const secret = process.env.MCP_SECRET;
  if (!secret) return false;
  const key = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? new URL(req.url).searchParams.get("key") ?? "";
  const a = Buffer.from(key), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---------------------------------------------------------------- storage

const inMemory = () => !dbOn();

function memory(): Map<string, QueueOrder> {
  const g = globalThis as { __boothQueue?: Map<string, QueueOrder> };
  return (g.__boothQueue ??= new Map());
}

let tableReady: Promise<unknown> | null = null;
function ensureTable() {
  if (!tableReady) {
    const sql = getDb();
    tableReady = sql`
      CREATE TABLE IF NOT EXISTS booth_queue (
        id TEXT PRIMARY KEY,
        booth_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        checkout_id TEXT,
        verified BOOLEAN NOT NULL DEFAULT FALSE,
        status TEXT NOT NULL DEFAULT 'queued',
        kit_url TEXT NOT NULL,
        guide_url TEXT,
        items JSONB NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        claimed_at TIMESTAMPTZ,
        done_at TIMESTAMPTZ
      )
    `
      .then(() => sql`CREATE INDEX IF NOT EXISTS idx_booth_queue_status ON booth_queue(status, created_at)`)
      .then(() => sql`ALTER TABLE booth_queue ADD COLUMN IF NOT EXISTS guides JSONB`)
      .then(() => sql`ALTER TABLE booth_queue ADD COLUMN IF NOT EXISTS stage TEXT`)
      .then(() => sql`ALTER TABLE booth_queue ADD COLUMN IF NOT EXISTS stage_at TIMESTAMPTZ`)
      .then(() => sql`ALTER TABLE booth_queue ADD COLUMN IF NOT EXISTS frame TEXT`)
      .then(() => sql`ALTER TABLE booth_queue ADD COLUMN IF NOT EXISTS detail TEXT`)
      .catch((e) => {
        tableReady = null;
        throw e;
      });
  }
  return tableReady;
}

/** For the owner's admin (src/lib/admin/data.ts), which reads the table with its own slim queries. */
export const queueTable = () => ensureTable();

type Row = Record<string, unknown>;
const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());
function fromRow(r: Row): QueueOrder {
  return {
    id: String(r.id),
    boothId: String(r.booth_id),
    productId: String(r.product_id),
    checkoutId: (r.checkout_id as string) ?? null,
    verified: Boolean(r.verified),
    status: r.status as QueueStatus,
    kitUrl: String(r.kit_url),
    guideUrl: (r.guide_url as string) ?? null,
    guides: ((typeof r.guides === "string" ? JSON.parse(r.guides) : r.guides) as string[] | null) ?? (r.guide_url ? [String(r.guide_url)] : []),
    // a slim list (listOrders) leaves out the sticker placements: they're only needed to print
    items: ((typeof r.items === "string" ? JSON.parse(r.items) : r.items) as QueueItem[] | undefined) ?? [],
    attempts: Number(r.attempts) || 0,
    error: (r.error as string) ?? null,
    createdAt: iso(r.created_at)!,
    claimedAt: iso(r.claimed_at),
    doneAt: iso(r.done_at),
    stage: (r.stage as QueueStage) ?? null,
    stageAt: iso(r.stage_at),
    frame: (r.frame as string) ?? null,
    ...(r.sheet_count != null ? { sheets: Number(r.sheet_count) } : {}),
  };
}

// ---------------------------------------------------------------- operations

/**
 * Add an order. Same id again (the booth re-sends it with every sticker
 * drawn, or once paid) upgrades it to verified (never back) and, while it's
 * still queued, replaces its kit with the newer one.
 */
export async function enqueue(o: Pick<QueueOrder, "id" | "boothId" | "productId" | "checkoutId" | "verified" | "kitUrl" | "guideUrl" | "guides" | "items"> & { frame?: string | null }) {
  if (inMemory()) {
    const m = memory();
    const had = m.get(o.id);
    if (had) {
      had.verified ||= o.verified;
      // a fuller kit (all sheet stickers drawn) replaces the quick one while it's still waiting
      if (had.status === "queued") Object.assign(had, { kitUrl: o.kitUrl, guideUrl: o.guideUrl, guides: o.guides, items: o.items, frame: o.frame ?? had.frame ?? null });
    }
    else m.set(o.id, { ...o, frame: o.frame ?? null, status: "queued", attempts: 0, error: null, createdAt: new Date().toISOString(), claimedAt: null, doneAt: null, stage: null, stageAt: null });
    return;
  }
  await ensureTable();
  await getDb()`
    INSERT INTO booth_queue (id, booth_id, product_id, checkout_id, verified, kit_url, guide_url, guides, items, frame)
    VALUES (${o.id}, ${o.boothId}, ${o.productId}, ${o.checkoutId}, ${o.verified}, ${o.kitUrl}, ${o.guideUrl}, ${JSON.stringify(o.guides)}::jsonb, ${JSON.stringify(o.items)}::jsonb, ${o.frame ?? null})
    ON CONFLICT (id) DO UPDATE SET
      verified = booth_queue.verified OR EXCLUDED.verified,
      -- the booth sends a quick kit as soon as there's a checkout, then the full one once
      -- every sheet sticker is drawn; take the newer one until the station claims it
      kit_url = CASE WHEN booth_queue.status = 'queued' THEN EXCLUDED.kit_url ELSE booth_queue.kit_url END,
      guide_url = CASE WHEN booth_queue.status = 'queued' THEN EXCLUDED.guide_url ELSE booth_queue.guide_url END,
      guides = CASE WHEN booth_queue.status = 'queued' THEN EXCLUDED.guides ELSE booth_queue.guides END,
      items = CASE WHEN booth_queue.status = 'queued' THEN EXCLUDED.items ELSE booth_queue.items END,
      frame = COALESCE(EXCLUDED.frame, booth_queue.frame)
  `;
  await bumpQueue();
}

/** Queued orders with a Stripe checkout that isn't confirmed paid yet (last 2 hours). */
export async function awaitingPayment(): Promise<Pick<QueueOrder, "id" | "checkoutId" | "productId">[]> {
  if (inMemory()) {
    const since = Date.now() - 2 * 3600_000;
    return [...memory().values()].filter((o) => o.status === "queued" && !o.verified && o.checkoutId && Date.parse(o.createdAt) > since);
  }
  await ensureTable();
  const rows = await getDb()`
    SELECT id, checkout_id, product_id FROM booth_queue
    WHERE status = 'queued' AND NOT verified AND checkout_id IS NOT NULL AND created_at > NOW() - INTERVAL '2 hours'
    ORDER BY created_at LIMIT 20
  `;
  return (rows as Row[]).map((r) => ({ id: r.id as string, checkoutId: r.checkout_id as string, productId: r.product_id as string }));
}

export async function markVerified(id: string) {
  if (inMemory()) {
    const o = memory().get(id);
    if (o) o.verified = true;
    return;
  }
  await getDb()`UPDATE booth_queue SET verified = TRUE WHERE id = ${id}`;
  await bumpQueue();
}

/** One order by id. */
export async function getOrder(id: string): Promise<QueueOrder | null> {
  if (inMemory()) return memory().get(id) ?? null;
  await ensureTable();
  const rows = await getDb()`SELECT * FROM booth_queue WHERE id = ${id}`;
  return rows.length ? fromRow(rows[0] as Row) : null;
}

/**
 * Orders, oldest first (no status: newest 50). Slim: everything but the sticker placements and guide
 * images (items, guides), which are most of a row's size and only needed to print (claim/getOrder
 * return them). A list polled every few seconds with them was the database's biggest download.
 */
export async function listOrders(status?: QueueStatus, limit = 50): Promise<QueueOrder[]> {
  if (inMemory()) {
    return [...memory().values()]
      .filter((o) => !status || o.status === status)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(0, limit);
  }
  await ensureTable();
  const rows = status
    ? await getDb()`SELECT id, booth_id, product_id, checkout_id, verified, status, kit_url, COALESCE(guides->>0, guide_url) AS guide_url, attempts, error, created_at, claimed_at, done_at, stage, stage_at, frame, GREATEST(COALESCE(jsonb_array_length(guides), 0), (SELECT COALESCE(MAX((it->>'sheet')::int), 0) + 1 FROM jsonb_array_elements(COALESCE(items, '[]'::jsonb)) it), 1) AS sheet_count FROM booth_queue WHERE status = ${status} ORDER BY created_at LIMIT ${limit}`
    : await getDb()`SELECT id, booth_id, product_id, checkout_id, verified, status, kit_url, COALESCE(guides->>0, guide_url) AS guide_url, attempts, error, created_at, claimed_at, done_at, stage, stage_at, frame, GREATEST(COALESCE(jsonb_array_length(guides), 0), (SELECT COALESCE(MAX((it->>'sheet')::int), 0) + 1 FROM jsonb_array_elements(COALESCE(items, '[]'::jsonb)) it), 1) AS sheet_count FROM booth_queue ORDER BY created_at DESC LIMIT ${limit}`;
  return (rows as Row[]).map(fromRow);
}

/**
 * Hand the station the next order to print (oldest queued, or a stale
 * "printing" one). Unverified orders (free mode / cash) only when asked;
 * an unpaid Stripe checkout never.
 */
export async function claimNext(boothId: string | null, includeUnverified: boolean): Promise<QueueOrder | null> {
  if (inMemory()) {
    const staleBefore = Date.now() - STALE_MINUTES * 60_000;
    const next = [...memory().values()]
      .filter((o) => (!boothId || o.boothId === boothId) && (o.verified || (includeUnverified && !o.checkoutId)))
      .filter((o) => o.status === "queued" || (o.status === "printing" && Date.parse(o.claimedAt ?? "") < staleBefore))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
    if (!next) return null;
    const now = new Date().toISOString();
    Object.assign(next, { status: "printing", claimedAt: now, attempts: next.attempts + 1, stage: "preparing", stageAt: now });
    return { ...next };
  }
  await ensureTable();
  const rows = await getDb()`
    UPDATE booth_queue SET status = 'printing', claimed_at = NOW(), attempts = attempts + 1, stage = 'preparing', stage_at = NOW()
    WHERE id = (
      SELECT id FROM booth_queue
      WHERE (status = 'queued' OR (status = 'printing' AND claimed_at < NOW() - make_interval(mins => ${STALE_MINUTES})))
        AND (${boothId}::text IS NULL OR booth_id = ${boothId})
        AND (verified OR (${includeUnverified} AND checkout_id IS NULL))
      ORDER BY created_at
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING *
  `;
  if (rows.length) await bumpQueue();
  return rows.length ? fromRow(rows[0] as Row) : null;
}

/** Money and sheets since a moment (the owner's "today"). Cents at the booth's own prices, before Stripe's fee. */
export async function salesSince(from: Date): Promise<{ paidOrders: number; paidSheets: number; cents: number; freeOrders: number; freeSheets: number }> {
  let rows: { product_id: string; paid: boolean; n: number }[];
  if (inMemory()) rows = [...memory().values()].filter((o) => o.verified && Date.parse(o.createdAt) >= from.getTime()).map((o) => ({ product_id: o.productId, paid: !!o.checkoutId, n: 1 }));
  else {
    await ensureTable();
    rows = (await getDb()`
      SELECT product_id, checkout_id IS NOT NULL AS paid, COUNT(*)::int AS n FROM booth_queue
      WHERE verified AND created_at >= ${from.toISOString()} GROUP BY 1, 2`) as typeof rows;
  }
  const t = { paidOrders: 0, paidSheets: 0, cents: 0, freeOrders: 0, freeSheets: 0 };
  for (const r of rows) {
    const sheets = Math.max(1, r.product_id.split("+").filter(Boolean).length);
    if (r.paid) {
      t.paidOrders += r.n;
      t.paidSheets += r.n * sheets;
      t.cents += r.n * bundlePrice(sheets);
    } else {
      t.freeOrders += r.n;
      t.freeSheets += r.n * sheets;
    }
  }
  return t;
}

/**
 * Orders that could still print (the idle marker, src/lib/queue-signal.ts): waiting ones from the
 * last day that are paid, free, or a checkout still being paid; and ones being printed right now.
 */
export async function openCount(): Promise<number> {
  if (inMemory()) return [...memory().values()].filter((o) => o.status === "queued" || o.status === "printing").length;
  await ensureTable();
  const [r] = await getDb()`
    SELECT COUNT(*)::int AS n FROM booth_queue
    WHERE (status = 'queued' AND created_at > NOW() - INTERVAL '1 day' AND (verified OR checkout_id IS NULL OR created_at > NOW() - INTERVAL '2 hours'))
       OR (status = 'printing' AND claimed_at > NOW() - INTERVAL '2 hours')`;
  return Number(r?.n ?? 0);
}

/** Station reports back: done, failed (with why), or put it back in line. */
export async function finish(id: string, outcome: "done" | "failed" | "requeue", error?: string): Promise<QueueOrder | null> {
  const status: QueueStatus = outcome === "requeue" ? "queued" : outcome;
  const err = outcome === "failed" ? (error || "failed").slice(0, 500) : null;
  if (inMemory()) {
    const o = memory().get(id);
    if (!o) return null;
    Object.assign(o, { status, error: err, doneAt: outcome === "requeue" ? null : new Date().toISOString(), claimedAt: outcome === "requeue" ? null : o.claimedAt });
    return { ...o };
  }
  await ensureTable();
  const rows = await getDb()`
    UPDATE booth_queue SET
      status = ${status},
      error = ${err},
      done_at = CASE WHEN ${outcome} = 'requeue' THEN NULL ELSE NOW() END,
      claimed_at = CASE WHEN ${outcome} = 'requeue' THEN NULL ELSE claimed_at END
    WHERE id = ${id}
    RETURNING *
  `;
  if (rows.length) await bumpQueue();
  return rows.length ? fromRow(rows[0] as Row) : null;
}

/** Station reports progress on an order it's printing (see QueueStage). */
export async function setStage(id: string, stage: QueueStage, detail: string | null = null): Promise<boolean> {
  if (inMemory()) {
    const o = memory().get(id) as (QueueOrder & { detail?: string | null }) | undefined;
    if (!o || o.status !== "printing") return false;
    // the clock for "printing" starts once; later reports only update what the printer is doing
    if (o.stage !== stage) Object.assign(o, { stage, stageAt: new Date().toISOString() });
    o.detail = detail;
    return true;
  }
  await ensureTable();
  const rows = await getDb()`
    UPDATE booth_queue SET stage_at = CASE WHEN stage IS DISTINCT FROM ${stage} THEN NOW() ELSE stage_at END, stage = ${stage}, detail = ${detail}
    WHERE id = ${id} AND status = 'printing'
    RETURNING id
  `;
  if (rows.length) await bumpQueue();
  return rows.length > 0;
}

/** What the guest's screen needs, nothing more: where their order is and how many are ahead. */
export interface OrderProgress {
  status: QueueStatus;
  stage: QueueStage | null;
  stageAt: string | null;
  verified: boolean;
  /** paid orders still in line before this one */
  ahead: number;
  sheets: number;
  serverTime: string;
  /** when the station took it */
  claimedAt: string | null;
  /** what the printer is doing right now, in its own words (e.g. "printing yellow", "cutting") */
  detail: string | null;
  /** measured: how long one sheet really takes on this printer, claim to cut (recent average) */
  sheetSeconds: number;
  /** estimated seconds until the station starts this order (the ones ahead of it) */
  aheadSeconds: number;
}

const DEFAULT_SHEET_SECONDS = 400;

export async function orderProgress(id: string): Promise<OrderProgress | null> {
  const sheetsOf = (productId: string) => Math.max(1, productId.split("+").filter(Boolean).length);
  const now = Date.now();
  const waitFor = (sheetSeconds: number, ahead: { status: string; productId: string; claimedAt: string | null }[]) =>
    Math.round(
      ahead.reduce((t, x) => {
        const whole = sheetSeconds * sheetsOf(x.productId);
        return t + (x.status === "printing" && x.claimedAt ? Math.max(15, whole - (now - Date.parse(x.claimedAt)) / 1000) : whole);
      }, 0)
    );
  if (inMemory()) {
    const o = memory().get(id) as (QueueOrder & { detail?: string | null }) | undefined;
    if (!o) return null;
    const all = [...memory().values()];
    const aheadList = all.filter((x) => x.verified && (x.status === "queued" || x.status === "printing") && x.createdAt < o.createdAt);
    const times = all
      .filter((x) => x.status === "done" && x.claimedAt && x.doneAt)
      .map((x) => (Date.parse(x.doneAt!) - Date.parse(x.claimedAt!)) / 1000 / sheetsOf(x.productId))
      .filter((t) => t > 60 && t < 1500)
      .slice(-5);
    const sheetSeconds = times.length ? Math.round(times.reduce((a, c) => a + c, 0) / times.length) : DEFAULT_SHEET_SECONDS;
    return {
      status: o.status,
      stage: o.stage,
      stageAt: o.stageAt,
      verified: o.verified,
      ahead: aheadList.length,
      sheets: sheetsOf(o.productId),
      serverTime: new Date().toISOString(),
      claimedAt: o.claimedAt ?? null,
      detail: o.detail ?? null,
      sheetSeconds,
      aheadSeconds: waitFor(sheetSeconds, aheadList),
    };
  }
  await ensureTable();
  const sql = getDb();
  const rows = await sql`SELECT o.status, o.stage, o.stage_at, o.verified, o.product_id, o.claimed_at, o.detail, o.created_at, o.booth_id FROM booth_queue o WHERE o.id = ${id}`;
  if (!rows.length) return null;
  const r = rows[0] as Row;
  const [aheadRows, timeRows] = await Promise.all([
    sql`SELECT status, product_id, claimed_at FROM booth_queue x
        WHERE x.verified AND x.status IN ('queued', 'printing') AND x.created_at < ${r.created_at as string} AND x.booth_id = ${r.booth_id as string}`,
    sql`SELECT EXTRACT(EPOCH FROM (done_at - claimed_at)) AS secs, product_id FROM booth_queue
        WHERE status = 'done' AND claimed_at IS NOT NULL AND done_at IS NOT NULL AND done_at > NOW() - INTERVAL '12 hours'
        ORDER BY done_at DESC LIMIT 5`,
  ]);
  const times = (timeRows as Row[]).map((t) => Number(t.secs) / sheetsOf(String(t.product_id))).filter((t) => t > 60 && t < 1500);
  const sheetSeconds = times.length ? Math.round(times.reduce((a, c) => a + c, 0) / times.length) : DEFAULT_SHEET_SECONDS;
  return {
    status: r.status as QueueStatus,
    stage: (r.stage as QueueStage) ?? null,
    stageAt: iso(r.stage_at),
    verified: Boolean(r.verified),
    ahead: aheadRows.length,
    sheets: sheetsOf(String(r.product_id)),
    serverTime: new Date().toISOString(),
    claimedAt: iso(r.claimed_at),
    detail: (r.detail as string) ?? null,
    sheetSeconds,
    aheadSeconds: waitFor(sheetSeconds, (aheadRows as Row[]).map((x) => ({ status: String(x.status), productId: String(x.product_id), claimedAt: iso(x.claimed_at) }))),
  };
}

/** Print this one next: ahead of everything else waiting. */
export async function bumpOrder(id: string): Promise<boolean> {
  if (inMemory()) {
    const o = memory().get(id);
    if (!o || o.status !== "queued") return false;
    const first = [...memory().values()].filter((x) => x.status === "queued").sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
    o.createdAt = new Date(Date.parse(first?.createdAt ?? o.createdAt) - 1000).toISOString();
    return true;
  }
  await ensureTable();
  const rows = await getDb()`
    UPDATE booth_queue SET created_at = COALESCE((SELECT MIN(created_at) FROM booth_queue WHERE status = 'queued'), NOW()) - INTERVAL '1 second'
    WHERE id = ${id} AND status = 'queued' RETURNING id`;
  if (rows.length) await bumpQueue();
  return rows.length > 0;
}

/**
 * The print station's heartbeat: what the laptop next to the printer last reported (connected?,
 * printer state and alerts, auto print, what it's printing, its recent log). Lets the owner, or
 * anyone helping remotely, see the station without standing at it.
 */
export interface StationReport {
  at: string;
  connected: boolean;
  kind: string | null;
  printer: string;
  alerts: string[];
  auto: boolean;
  current: { id: string; sheet: number; sheets: number; text: string } | null;
  waiting: number;
  printedThisSession: number;
  log: string[];
  agent: string;
  /** seconds until the station's next heartbeat (it beats less often while idle, so the database can sleep) */
  nextBeat?: number;
  /** what the printer says about its ribbon and paper */
  supplies?: string;
  /** the unattended station can't print until someone does this (the booth screen says "back in a minute") */
  pause?: string | null;
}
let stationTable: Promise<unknown> | null = null;
const stationMem = () => {
  const g = globalThis as { __station?: StationReport | null };
  return g;
};
// the heartbeat lives in R2 when it's set up (a write every few seconds must not keep Postgres awake)
const STATION_KEY = "sys/station.json";
export async function saveStationReport(r: StationReport) {
  if (inMemory()) {
    stationMem().__station = r;
    return;
  }
  if (r2On()) return writeDoc(STATION_KEY, r);
  stationTable ??= getDb()`CREATE TABLE IF NOT EXISTS booth_station (id TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`.catch((e) => {
    stationTable = null;
    throw e;
  });
  await stationTable;
  await getDb()`INSERT INTO booth_station (id, data, updated_at) VALUES ('main', ${JSON.stringify(r)}::jsonb, NOW())
    ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`;
}
export async function loadStationReport(): Promise<(StationReport & { secondsAgo: number }) | null> {
  if (inMemory()) {
    const r = stationMem().__station;
    return r ? { ...r, secondsAgo: Math.round((Date.now() - Date.parse(r.at)) / 1000) } : null;
  }
  if (r2On()) {
    const r = await readDoc<StationReport>(STATION_KEY);
    return r ? { ...r, secondsAgo: Math.round((Date.now() - Date.parse(r.at)) / 1000) } : null;
  }
  stationTable ??= getDb()`CREATE TABLE IF NOT EXISTS booth_station (id TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`.catch((e) => {
    stationTable = null;
    throw e;
  });
  await stationTable;
  const rows = await getDb()`SELECT data, EXTRACT(EPOCH FROM (NOW() - updated_at))::int AS ago FROM booth_station WHERE id = 'main'`;
  if (!rows.length) return null;
  const data = typeof rows[0].data === "string" ? JSON.parse(rows[0].data) : rows[0].data;
  return { ...(data as StationReport), secondsAgo: Number(rows[0].ago) };
}

/**
 * Queue counts for the health check (src/lib/station-health.ts): no ids, no images.
 * "Waiting" and "printing" count only orders the station is allowed to print (paid, or a free event).
 */
export interface QueueStats {
  waiting: number;
  oldestWaitSeconds: number | null;
  printing: number;
  /** the longest-running order on the printer, and how many sheets it has */
  printingSeconds: number | null;
  printingSheets: number;
  doneLastHour: number;
  /** failures in the last hour, not counting the owner's own cancels */
  failedLastHour: number;
  lastFailure: string | null;
  /** orders confirmed paid by Stripe in the last hour (to compare with Stripe's own count) */
  paidLastHour: number;
}
const OWNER_CANCEL = "cancelled by the owner";
export async function queueStats(): Promise<QueueStats> {
  const sheetsOf = (productId: string) => Math.max(1, productId.split("+").filter(Boolean).length);
  if (inMemory()) {
    const now = Date.now();
    const all = [...memory().values()];
    const hour = (iso: string | null) => !!iso && now - Date.parse(iso) < 3600_000;
    const waiting = all.filter((o) => o.status === "queued" && o.verified);
    const printing = all.filter((o) => o.status === "printing").sort((a, b) => (a.claimedAt ?? "").localeCompare(b.claimedAt ?? ""));
    const failed = all.filter((o) => o.status === "failed" && hour(o.doneAt) && o.error !== OWNER_CANCEL).sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? ""));
    const oldest = waiting.map((o) => Date.parse(o.createdAt)).sort((a, b) => a - b)[0];
    return {
      waiting: waiting.length,
      oldestWaitSeconds: oldest ? Math.round((now - oldest) / 1000) : null,
      printing: printing.length,
      printingSeconds: printing[0]?.claimedAt ? Math.round((now - Date.parse(printing[0].claimedAt)) / 1000) : null,
      printingSheets: printing[0] ? sheetsOf(printing[0].productId) : 0,
      doneLastHour: all.filter((o) => o.status === "done" && hour(o.doneAt)).length,
      failedLastHour: failed.length,
      lastFailure: failed[0]?.error ?? null,
      paidLastHour: all.filter((o) => o.verified && o.checkoutId && hour(o.createdAt)).length,
    };
  }
  await ensureTable();
  const sql = getDb();
  const [counts, top, fail] = await Promise.all([
    sql`SELECT
          COUNT(*) FILTER (WHERE status = 'queued' AND verified)::int AS waiting,
          EXTRACT(EPOCH FROM NOW() - MIN(created_at) FILTER (WHERE status = 'queued' AND verified))::int AS oldest_wait,
          COUNT(*) FILTER (WHERE status = 'printing')::int AS printing,
          COUNT(*) FILTER (WHERE status = 'done' AND done_at > NOW() - INTERVAL '1 hour')::int AS done_hour,
          COUNT(*) FILTER (WHERE status = 'failed' AND done_at > NOW() - INTERVAL '1 hour' AND error IS DISTINCT FROM ${OWNER_CANCEL})::int AS failed_hour,
          COUNT(*) FILTER (WHERE verified AND checkout_id IS NOT NULL AND created_at > NOW() - INTERVAL '1 hour')::int AS paid_hour
        FROM booth_queue`,
    sql`SELECT EXTRACT(EPOCH FROM NOW() - claimed_at)::int AS secs, product_id FROM booth_queue WHERE status = 'printing' ORDER BY claimed_at LIMIT 1`,
    sql`SELECT error FROM booth_queue
        WHERE status = 'failed' AND done_at > NOW() - INTERVAL '1 hour' AND error IS DISTINCT FROM ${OWNER_CANCEL}
        ORDER BY done_at DESC LIMIT 1`,
  ]);
  const c = (counts[0] ?? {}) as Row;
  const t = top[0] as Row | undefined;
  const num = (v: unknown) => (v == null ? null : Number(v));
  return {
    waiting: Number(c.waiting) || 0,
    oldestWaitSeconds: num(c.oldest_wait),
    printing: Number(c.printing) || 0,
    printingSeconds: t ? num(t.secs) : null,
    printingSheets: t ? sheetsOf(String(t.product_id)) : 0,
    doneLastHour: Number(c.done_hour) || 0,
    failedLastHour: Number(c.failed_hour) || 0,
    lastFailure: (fail[0] as Row | undefined)?.error ? String((fail[0] as Row).error) : null,
    paidLastHour: Number(c.paid_hour) || 0,
  };
}
