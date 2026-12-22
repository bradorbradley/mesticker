/**
 * A tiny "is there anything to print?" marker kept in Cloudflare R2, so an idle print station never
 * wakes the database. Neon's free plan counts the hours the database is awake, and a station that
 * asked Postgres every few seconds kept it awake around the clock.
 *
 * - Every change to the print queue (enqueue, paid, claimed, done/failed/requeue, bump, progress)
 *   calls bumpQueue(): a new version, "open" unknown.
 * - When the station's "claim" finds nothing, it records open = <orders still waiting> under the
 *   version it saw (settleQueue). While open is 0 and that check is recent, a claim answers "nothing"
 *   without touching Postgres. The list (GET ?since=<v>) answers "unchanged" the same way.
 * - SAFETY_MS: even with no bump, the database is asked again after this long (a missed bump can
 *   only delay a print, never lose it).
 *
 * Kept under keys with a "/" so /api/images/<id> (ids are [\w.-] only) can never serve them.
 * No R2 configured: every function is a no-op and the queue works straight from Postgres as before.
 */
import { randomBytes } from "node:crypto";
import { r2Get, r2On, r2Put } from "@/lib/r2";

const KEY = "sys/queue-state.json";
export const SAFETY_MS = 30 * 60_000;

export interface QueueState {
  v: string;
  /** orders that could still print (null: not known since the last change) */
  open: number | null;
  checkedAt: string | null;
}

const newV = () => `${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;

export async function readQueueState(): Promise<QueueState | null> {
  if (!r2On()) return null;
  try {
    const hit = await r2Get(KEY);
    if (!hit) return { v: "0", open: null, checkedAt: null };
    const s = JSON.parse(hit.data.toString("utf8")) as Partial<QueueState>;
    return { v: String(s.v ?? "0"), open: typeof s.open === "number" ? s.open : null, checkedAt: typeof s.checkedAt === "string" ? s.checkedAt : null };
  } catch (e) {
    console.error("[queue-signal] read failed:", e);
    return null;
  }
}

const write = (s: QueueState) => r2Put(KEY, Buffer.from(JSON.stringify(s)), "application/json");

/** Something in the queue changed: anyone idling on the old version looks again. */
export async function bumpQueue() {
  if (!r2On()) return;
  try {
    await write({ v: newV(), open: null, checkedAt: null });
  } catch (e) {
    console.error("[queue-signal] bump failed:", e);
  }
}

/** After a database check under version `seenV`: remember how many orders could still print (skipped if the queue changed meanwhile). */
export async function settleQueue(seenV: string, open: number) {
  if (!r2On()) return;
  try {
    const cur = await readQueueState();
    if (!cur || cur.v !== seenV) return;
    await write({ v: seenV, open, checkedAt: new Date().toISOString() });
  } catch (e) {
    console.error("[queue-signal] settle failed:", e);
  }
}

/** Nothing to print, known recently enough to skip the database. */
export function queueIdle(s: QueueState | null): boolean {
  return !!s && s.open === 0 && !!s.checkedAt && Date.now() - Date.parse(s.checkedAt) < SAFETY_MS;
}

/** Small JSON documents in R2 (station heartbeat, event settings): null when R2 isn't set up or has none. */
export async function readDoc<T>(key: string): Promise<T | null> {
  if (!r2On()) return null;
  const hit = await r2Get(key);
  return hit ? (JSON.parse(hit.data.toString("utf8")) as T) : null;
}
export async function writeDoc(key: string, doc: unknown) {
  await r2Put(key, Buffer.from(JSON.stringify(doc)), "application/json");
}
