import { getDb } from "@/lib/db";

/**
 * Where each Instagram chat is up to: ids, the state of their sheet, and the last few lines of the chat
 * (`recent`, so the bot can follow the conversation; gone after "start over" or two quiet days).
 */
const OLD_HANDOVER = "They asked something the bot can't answer. Read it in Instagram.";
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
    // stage: the one question this chat is at. inbox: what they just sent, answered together. pending: a change they sent
    // while we were drawing. retry: the drawing that failed, for "Try again". own_clothes: they told us what they wear
    await sql`ALTER TABLE ig_chats ADD COLUMN IF NOT EXISTS stage TEXT, ADD COLUMN IF NOT EXISTS inbox JSONB, ADD COLUMN IF NOT EXISTS inbox_last TEXT, ADD COLUMN IF NOT EXISTS pending TEXT,
      ADD COLUMN IF NOT EXISTS retry JSONB, ADD COLUMN IF NOT EXISTS said TEXT, ADD COLUMN IF NOT EXISTS said_at TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS own_clothes BOOLEAN NOT NULL DEFAULT FALSE`;
    // run: goes up when they start over, so a drawing still going knows it isn't wanted any more. recent: the last lines
    // of the chat. wish: what they want on the sheet, said before it was time to draw it
    await sql`ALTER TABLE ig_chats ADD COLUMN IF NOT EXISTS run INT NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS recent JSONB, ADD COLUMN IF NOT EXISTS wish JSONB`;
    // the bot used to hand over anything it didn't understand, and stay quiet: let it answer those chats again (the owner still sees the note)
    await sql`UPDATE ig_chats SET human_until = NULL, quiet = NULL WHERE quiet = 'asked' AND problem = ${OLD_HANDOVER}`;
    // every message id seen (theirs) or sent (ours): Meta repeats deliveries, and echoes our own messages back
    await sql`CREATE TABLE IF NOT EXISTS ig_messages (mid TEXT PRIMARY KEY, ours BOOLEAN NOT NULL DEFAULT FALSE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
    await sql`CREATE TABLE IF NOT EXISTS ig_draws (id SERIAL PRIMARY KEY, igsid TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
    await sql`ALTER TABLE ig_draws ADD COLUMN IF NOT EXISTS units INT NOT NULL DEFAULT 4`;
  })().catch((e) => {
    made = null;
    throw e;
  }));
export const ready = ensure;

/** a person typed in the Instagram app · they asked for something the bot can't do · something broke */
/** photo: no sticker yet · review: is the first sticker right? · theme: what theme for the sheet? · sheet: the other 11 are being drawn (or broke) · done: they have it */
export type Stage = "photo" | "review" | "theme" | "sheet" | "done";
/** a new photo (its first sticker) · something to change · the rest of the sheet, in a theme (null = we choose) */
export type Ask = { photo: string } | { change: string; of: number; /** they haven't seen the sticker this is about */ unseen?: boolean } | { theme: string | null; of: number; /** they already have the whole sheet: a new one in this theme, first sticker too */ redo?: boolean; /** what else they asked for */ notes?: string };
/** Said before it was time to draw it. */
export interface Wish { theme?: string; notes?: string }
export interface Line { us: boolean; text: string }
export type Item = { text?: string; photo?: string; other?: string };
export type Quiet = "person" | "asked" | "broke";
export interface Chat { id: string; orderId: string | null; sheetId: number | null; name: string | null; step: string | null; busy: boolean; human: boolean; quiet: Quiet | null; /** the owner typed in this chat in the last half hour */ ownerHere: boolean; stage: Stage; retry: Ask | null; ownClothes: boolean; run: number; recent: Line[]; wish: Wish }

/** First time we see this message? */
export async function firstTime(mid: string): Promise<boolean> {
  await ensure();
  const sql = getDb();
  const r = await sql`INSERT INTO ig_messages (mid) VALUES (${mid}) ON CONFLICT DO NOTHING RETURNING mid`;
  if (Math.random() < 0.01) await sql`DELETE FROM ig_messages WHERE created_at < NOW() - INTERVAL '7 days'`.catch(() => {});
  if (Math.random() < 0.05) await sql`UPDATE ig_chats SET recent = NULL WHERE recent IS NOT NULL AND updated_at < NOW() - INTERVAL '2 days'`.catch(() => {});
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
  ownerHere: !!r.owner_here, stage: (r.stage as Stage) ?? (r.sheet_id ? "done" : "photo"), retry: (r.retry as Ask) ?? null, ownClothes: !!r.own_clothes, run: Number(r.run ?? 0), recent: (r.recent as Line[]) ?? [], wish: (r.wish as Wish) ?? {},
});

/** How long the bot leaves a chat to the owner after they typed in it. */
export const PERSON_HOURS = 12;

export async function getChat(id: string): Promise<Chat> {
  await ensure();
  const [r] = await getDb()`INSERT INTO ig_chats (igsid) VALUES (${id}) ON CONFLICT (igsid) DO UPDATE SET updated_at = NOW()
    RETURNING *, busy_until > NOW() AS busy, human_until > NOW() AS human, (quiet = 'person' AND human_until > NOW() + make_interval(mins => ${PERSON_HOURS * 60 - 30})) AS owner_here`;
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
export const setStage = (id: string, stage: Stage) => getDb()`UPDATE ig_chats SET stage = ${stage} WHERE igsid = ${id}`;
/** One step forward, once: a button tapped twice only counts the first time. */
export async function moveStage(id: string, from: Stage, to: Stage): Promise<boolean> {
  return !!(await getDb()`UPDATE ig_chats SET stage = ${to} WHERE igsid = ${id} AND stage = ${from} RETURNING igsid`).length;
}
export const setRetry = (id: string, ask: Ask | null) => getDb()`UPDATE ig_chats SET retry = ${ask ? JSON.stringify(ask) : null}::jsonb WHERE igsid = ${id}`;
export const setOwnClothes = (id: string, on: boolean) => getDb()`UPDATE ig_chats SET own_clothes = ${on} WHERE igsid = ${id}`;

export const setWish = (id: string, wish: Wish) => getDb()`UPDATE ig_chats SET wish = ${JSON.stringify(wish)}::jsonb WHERE igsid = ${id}`;

/** One more line of the chat (the last 16 are kept). */
export const noteLine = (id: string, us: boolean, text: string) =>
  getDb()`UPDATE ig_chats c SET recent = (SELECT jsonb_agg(e ORDER BY i) FROM jsonb_array_elements(COALESCE(c.recent, '[]'::jsonb) || ${JSON.stringify([{ us, text: text.slice(0, 300) }])}::jsonb) WITH ORDINALITY AS t(e, i)
    WHERE i > jsonb_array_length(COALESCE(c.recent, '[]'::jsonb)) + 1 - 16) WHERE igsid = ${id}`;

/** From nothing: no sheet, name, theme or wishes, nothing being drawn, nobody else in the chat. What they ordered stays as it is. */
export const startOver = (id: string) =>
  getDb()`UPDATE ig_chats SET run = run + 1, sheet_id = NULL, name = NULL, step = NULL, stage = 'photo', busy_until = NULL, pending = NULL, retry = NULL, said = NULL,
    delivered = NULL, own_clothes = FALSE, recent = NULL, wish = NULL, human_until = NULL, quiet = NULL WHERE igsid = ${id}`;
export async function runOf(id: string): Promise<number> {
  const [r] = await getDb()`SELECT run FROM ig_chats WHERE igsid = ${id}`;
  return Number(r?.run ?? 0);
}

/** People send three messages where one would do: each waits here a moment, and the last one in takes them all. */
export const putInbox = (id: string, mid: string, item: Item) =>
  getDb()`UPDATE ig_chats SET inbox = COALESCE(inbox, '[]'::jsonb) || ${JSON.stringify([item])}::jsonb, inbox_last = ${mid} WHERE igsid = ${id}`;
export async function takeInbox(id: string, mid: string): Promise<Item[] | null> {
  const [r] = await getDb()`WITH was AS (SELECT igsid, inbox FROM ig_chats WHERE igsid = ${id} AND inbox_last = ${mid} FOR UPDATE)
    UPDATE ig_chats c SET inbox = NULL, inbox_last = NULL FROM was WHERE c.igsid = was.igsid RETURNING was.inbox`;
  return (r?.inbox as Item[]) ?? null;
}
/** False when we said this very thing a moment ago (a button tapped twice, chatter while we draw). */
export async function notJustSaid(id: string, what: string, seconds: number): Promise<boolean> {
  return !!(await getDb()`UPDATE ig_chats SET said = ${what}, said_at = NOW() WHERE igsid = ${id} AND (said IS DISTINCT FROM ${what} OR said_at < NOW() - make_interval(secs => ${seconds})) RETURNING igsid`).length;
}

/** Keep a change they sent while we draw. False when we aren't drawing (any more): do it right away instead. */
export async function holdChange(id: string, text: string): Promise<boolean> {
  return !!(await getDb()`UPDATE ig_chats SET pending = LEFT(CASE WHEN pending IS NULL THEN ${text}::text ELSE pending || '. Also: ' || ${text}::text END, 400) WHERE igsid = ${id} AND busy_until > NOW() RETURNING igsid`).length;
}
export async function changeWaiting(id: string): Promise<boolean> {
  return !!(await getDb()`SELECT 1 FROM ig_chats WHERE igsid = ${id} AND pending IS NOT NULL`).length;
}
/** Take it (once). */
export async function takeChange(id: string): Promise<string | null> {
  const [r] = await getDb()`WITH was AS (SELECT igsid, pending FROM ig_chats WHERE igsid = ${id} FOR UPDATE)
    UPDATE ig_chats c SET pending = NULL FROM was WHERE c.igsid = was.igsid RETURNING was.pending`;
  return (r?.pending as string) ?? null;
}
export const setStep = (id: string, step: string | null) => getDb()`UPDATE ig_chats SET step = ${step} WHERE igsid = ${id}`;

/** One drawing at a time per chat: which run it belongs to, or null when one is already going. */
export async function lock(id: string): Promise<number | null> {
  const [r] = (await getDb()`UPDATE ig_chats SET busy_until = NOW() + INTERVAL '6 minutes' WHERE igsid = ${id} AND (busy_until IS NULL OR busy_until < NOW()) RETURNING run`);
  return r ? Number(r.run) : null;
}
export const unlock = (id: string, run: number) => getDb()`UPDATE ig_chats SET busy_until = NULL WHERE igsid = ${id} AND run = ${run}`;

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
/** Something they asked for that only a person can do: stays on the owner's list until the owner has been there. */
export const ASKED = "They need a person";
/** What the owner sees in /admin. Null = all good again (but an open question for a person stays). */
export const setProblem = (id: string, text: string | null) => getDb()`UPDATE ig_chats SET problem = ${text}, problem_at = CASE WHEN ${text}::text IS NULL THEN NULL ELSE NOW() END WHERE igsid = ${id} AND (${text}::text IS NOT NULL OR problem IS NULL OR problem NOT LIKE ${ASKED + "%"})`;
/** The owner has been there: whatever was open is theirs now. */
export const clearProblem = (id: string) => getDb()`UPDATE ig_chats SET problem = NULL, problem_at = NULL WHERE igsid = ${id}`;

/** The same picture of the same sheet goes out once, whoever finishes it. */
export async function claimDelivery(id: string, key: string): Promise<boolean> {
  return !!(await getDb()`UPDATE ig_chats SET delivered = ${key} WHERE igsid = ${id} AND delivered IS DISTINCT FROM ${key} RETURNING igsid`).length;
}

/** Drawings cost us money: a few sheets per person a day, and a ceiling for everyone together each hour. In units: a sheet is 4, one sticker 1. */
const PER_DAY = Number(process.env.IG_DAILY_DRAWS) || 6;
const PER_HOUR = Number(process.env.IG_HOURLY_DRAWS) || 60;
export async function spend(id: string, units: number): Promise<"ok" | "person" | "everyone"> {
  const sql = getDb();
  const [n] = await sql`SELECT COALESCE(SUM(units) FILTER (WHERE igsid = ${id}), 0)::int AS mine, COALESCE(SUM(units) FILTER (WHERE created_at > NOW() - INTERVAL '1 hour'), 0)::int AS all_hour
    FROM ig_draws WHERE created_at > NOW() - INTERVAL '24 hours'`;
  if (Number(n.mine) >= PER_DAY * 4) return "person";
  if (Number(n.all_hour) >= PER_HOUR * 4) return "everyone";
  await sql`INSERT INTO ig_draws (igsid, units) VALUES (${id}, ${units})`;
  return "ok";
}
/** It was a small change after all: count what was really drawn. */
export const respend = (id: string, units: number) => getDb()`UPDATE ig_draws SET units = ${units} WHERE id = (SELECT MAX(id) FROM ig_draws WHERE igsid = ${id})`;
/** Nothing was drawn after all (only the name changed): it doesn't count. */
export const unspend = (id: string) => getDb()`DELETE FROM ig_draws WHERE id = (SELECT MAX(id) FROM ig_draws WHERE igsid = ${id})`;
