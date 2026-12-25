import { getDb } from "@/lib/db";

/** Where each Instagram chat is up to. We keep no message text, only ids and the state of their sheet. */
let made: Promise<unknown> | null = null;
const ensure = () =>
  (made ??= (async () => {
    const sql = getDb();
    await sql`CREATE TABLE IF NOT EXISTS ig_chats (
      igsid TEXT PRIMARY KEY, order_id TEXT, sheet_id INT, name TEXT, step TEXT, delivered TEXT,
      busy_until TIMESTAMPTZ, human_until TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
    await sql`CREATE INDEX IF NOT EXISTS ig_chats_order ON ig_chats (order_id)`;
    // quiet: why the bot is quiet. problem: the last thing that went wrong (our words or Instagram's, never the customer's)
    await sql`ALTER TABLE ig_chats ADD COLUMN IF NOT EXISTS quiet TEXT, ADD COLUMN IF NOT EXISTS handle TEXT, ADD COLUMN IF NOT EXISTS problem TEXT, ADD COLUMN IF NOT EXISTS problem_at TIMESTAMPTZ`;
    // every message id seen (theirs) or sent (ours): Meta repeats deliveries, and echoes our own messages back
    await sql`CREATE TABLE IF NOT EXISTS ig_messages (mid TEXT PRIMARY KEY, ours BOOLEAN NOT NULL DEFAULT FALSE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
    await sql`CREATE TABLE IF NOT EXISTS ig_draws (id SERIAL PRIMARY KEY, igsid TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
  })().catch((e) => {
    made = null;
    throw e;
  }));
export const ready = ensure;

/** a person typed in the Instagram app · they asked for something the bot can't do · something broke */
export type Quiet = "person" | "asked" | "broke";
export interface Chat { id: string; orderId: string | null; sheetId: number | null; name: string | null; step: string | null; busy: boolean; human: boolean; quiet: Quiet | null }

/** First time we see this message? */
export async function firstTime(mid: string): Promise<boolean> {
  await ensure();
  const sql = getDb();
  const r = await sql`INSERT INTO ig_messages (mid) VALUES (${mid}) ON CONFLICT DO NOTHING RETURNING mid`;
  if (Math.random() < 0.01) await sql`DELETE FROM ig_messages WHERE created_at < NOW() - INTERVAL '7 days'`.catch(() => {});
  return r.length > 0;
}
export async function rememberOurs(mid: string) {
  if (!mid) return;
  await ensure();
  await getDb()`INSERT INTO ig_messages (mid, ours) VALUES (${mid}, TRUE) ON CONFLICT (mid) DO UPDATE SET ours = TRUE`;
}
export async function isOurs(mid: string): Promise<boolean> {
  await ensure();
  return !!(await getDb()`SELECT 1 FROM ig_messages WHERE mid = ${mid} AND ours`).length;
}

const chatFrom = (r: Record<string, unknown>): Chat => ({
  id: String(r.igsid), orderId: (r.order_id as string) ?? null, sheetId: (r.sheet_id as number) ?? null, name: (r.name as string) ?? null,
  step: (r.step as string) ?? null, busy: !!r.busy, human: !!r.human, quiet: (r.quiet as Quiet) ?? null,
});

export async function getChat(id: string): Promise<Chat> {
  await ensure();
  const [r] = await getDb()`INSERT INTO ig_chats (igsid) VALUES (${id}) ON CONFLICT (igsid) DO UPDATE SET updated_at = NOW()
    RETURNING *, busy_until > NOW() AS busy, human_until > NOW() AS human`;
  return chatFrom(r);
}
export async function chatOfOrder(orderId: string): Promise<string | null> {
  await ensure();
  const [r] = await getDb()`SELECT igsid FROM ig_chats WHERE order_id = ${orderId}`;
  return (r?.igsid as string) ?? null;
}
export const setOrder = (id: string, orderId: string) => getDb()`UPDATE ig_chats SET order_id = ${orderId} WHERE igsid = ${id}`;
export const setSheet = (id: string, sheetId: number) => getDb()`UPDATE ig_chats SET sheet_id = ${sheetId} WHERE igsid = ${id}`;
export const setName = (id: string, name: string | null) => getDb()`UPDATE ig_chats SET name = ${name}, step = NULL WHERE igsid = ${id}`;
export const setStep = (id: string, step: string | null) => getDb()`UPDATE ig_chats SET step = ${step} WHERE igsid = ${id}`;

/** One drawing at a time per chat. False when one is already going. */
export async function lock(id: string): Promise<boolean> {
  return !!(await getDb()`UPDATE ig_chats SET busy_until = NOW() + INTERVAL '6 minutes' WHERE igsid = ${id} AND (busy_until IS NULL OR busy_until < NOW()) RETURNING igsid`).length;
}
export const unlock = (id: string) => getDb()`UPDATE ig_chats SET busy_until = NULL WHERE igsid = ${id}`;

/** A person has this chat: the bot stays quiet until then (they tap a button to bring it back). */
export async function setHuman(id: string, hours: number, quiet: Quiet) {
  await ensure();
  await getDb()`INSERT INTO ig_chats (igsid, human_until, quiet) VALUES (${id}, NOW() + make_interval(hours => ${hours}), ${quiet})
    ON CONFLICT (igsid) DO UPDATE SET human_until = NOW() + make_interval(hours => ${hours}), quiet = ${quiet}`;
}
export async function wakeBot(id: string) {
  await ensure();
  await getDb()`UPDATE ig_chats SET human_until = NULL, quiet = NULL WHERE igsid = ${id}`;
}
export const setHandle = (id: string, handle: string) => getDb()`UPDATE ig_chats SET handle = ${handle} WHERE igsid = ${id}`;
/** What the owner sees in /admin. Null = all good again. */
export const setProblem = (id: string, text: string | null) => getDb()`UPDATE ig_chats SET problem = ${text}, problem_at = CASE WHEN ${text}::text IS NULL THEN NULL ELSE NOW() END WHERE igsid = ${id}`;

/** The same picture of the same sheet goes out once, whoever finishes it. */
export async function claimDelivery(id: string, key: string): Promise<boolean> {
  return !!(await getDb()`UPDATE ig_chats SET delivered = ${key} WHERE igsid = ${id} AND delivered IS DISTINCT FROM ${key} RETURNING igsid`).length;
}

/** Drawings cost us money: a few per person a day, and a ceiling for everyone together each hour. */
const PER_DAY = Number(process.env.IG_DAILY_DRAWS) || 6;
const PER_HOUR = Number(process.env.IG_HOURLY_DRAWS) || 60;
export async function spend(id: string): Promise<"ok" | "person" | "everyone"> {
  const sql = getDb();
  const [n] = await sql`SELECT COUNT(*) FILTER (WHERE igsid = ${id})::int AS mine, COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '1 hour')::int AS all_hour
    FROM ig_draws WHERE created_at > NOW() - INTERVAL '24 hours'`;
  if (Number(n.mine) >= PER_DAY) return "person";
  if (Number(n.all_hour) >= PER_HOUR) return "everyone";
  await sql`INSERT INTO ig_draws (igsid) VALUES (${id})`;
  return "ok";
}
/** Nothing was drawn after all (only the name changed): it doesn't count. */
export const unspend = (id: string) => getDb()`DELETE FROM ig_draws WHERE id = (SELECT MAX(id) FROM ig_draws WHERE igsid = ${id})`;
