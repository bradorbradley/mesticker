import { getDb } from "@/lib/db";
import { ensureAccountTables } from "@/lib/me-account";

/**
 * "Design with me": a guest designs a sticker sheet by talking with our art director (an agent
 * that plans the sheet, draws a preview, then the sheet, then edits it in place). The whole
 * conversation is saved on their account so they can leave and come back. Postgres only.
 */

/** One sticker idea on the plan; `with` = which extra photos (1-based, 0 is the main photo) are in it. */
export interface Idea { text: string; with: number[] }
export interface Plan {
  /** name on top of the sheet (null = no title) */
  title: string | null;
  /** short style name for the style tile */
  name: string;
  /** mood, setting and props in visual words */
  vibe: string;
  /** one outfit worn in every sticker */
  outfit: string;
  partyTheme: string;
  decor: [string, string];
  hero: Idea;
  /** the 11 other stickers */
  ideas: Idea[];
}
export interface DesignPhoto { url: string; who: string; kind: "main" | "person" | "pet" | "thing" }
export interface DesignState {
  /** [0] is the main photo (the person the sheet is of) */
  photos: DesignPhoto[];
  people: number;
  plan: Plan | null;
  planV: number;
  preview: { url: string; v: number } | null;
  /** the sheet being worked on */
  sheetId: number | null;
  /** saved style made from the plan (reused for the sheet's poses) */
  styleId: number | null;
  turns: number;
  previews: number;
  /** a chat opened from one of their sheets: whatever it makes becomes a new version of that sheet */
  baseSheetId?: number | null;
  /** questions asked before the first drawing (we allow one) */
  asked?: number;
  redraws: number;
}
export interface UiMessage {
  id: string;
  role: "user" | "assistant";
  text?: string;
  /** a picture in the chat: a preview sticker, a redrawn sticker, or a photo they attached */
  image?: string;
  /** a sheet card (drawn live from the page's sheets) */
  sheetId?: number;
  chips?: string[];
  /** a friendly stop: out of free sheets, needs an account, etc. */
  action?: "account" | "limit" | "order";
}
/** OpenAI chat history (kept short), without the system prompt. */
export type LlmMessage = Record<string, unknown>;

export interface DesignChat { id: number; ownerId: string; orderId: string; ui: UiMessage[]; llm: LlmMessage[]; state: DesignState; updatedAt: string }

// budgets apply only with GEN_LIMITS=on (otherwise effectively unlimited)
const LIM = process.env.GEN_LIMITS === "on";
export const MAX_TURNS = LIM ? Number(process.env.DESIGN_MAX_TURNS) || 20 : 999;
export const MAX_REDRAWS = LIM ? Number(process.env.DESIGN_MAX_REDRAWS) || 15 : 999;
export const MAX_PREVIEWS = LIM ? Number(process.env.DESIGN_MAX_PREVIEWS) || 8 : 999;
/** across all their chats in a day (each turn costs a little) */
export const MAX_DAY_TURNS = LIM ? Number(process.env.DESIGN_MAX_DAY_TURNS) || 60 : 9999;

let ready: Promise<unknown> | null = null;
export function ensureDesignTables() {
  if (!ready) {
    const sql = getDb();
    ready = ensureAccountTables()
      .then(() => sql`CREATE TABLE IF NOT EXISTS design_chats (
        id BIGSERIAL PRIMARY KEY, owner_id TEXT NOT NULL, order_id TEXT NOT NULL, ui JSONB NOT NULL DEFAULT '[]'::jsonb,
        llm JSONB NOT NULL DEFAULT '[]'::jsonb, state JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
      .then(() => sql`CREATE INDEX IF NOT EXISTS design_chats_owner ON design_chats (owner_id, updated_at DESC)`)
      // extra people/pets on a sheet: their photos, and which sticker has whom
      .then(() => sql`ALTER TABLE studio_sheets ADD COLUMN IF NOT EXISTS refs JSONB`)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

const fromRow = (r: Record<string, unknown>): DesignChat => ({
  id: Number(r.id), ownerId: String(r.owner_id), orderId: String(r.order_id), ui: (r.ui as UiMessage[]) ?? [], llm: (r.llm as LlmMessage[]) ?? [],
  state: r.state as DesignState, updatedAt: new Date(r.updated_at as string).toISOString(),
});

export const freshState = (mainPhoto: string, people = 1): DesignState => ({
  photos: [{ url: mainPhoto, who: "the main person", kind: "main" }], people, plan: null, planV: 0, preview: null, sheetId: null, styleId: null, turns: 0, previews: 0, redraws: 0,
});

export async function newChat(ownerId: string, orderId: string, state: DesignState, ui: UiMessage[]): Promise<DesignChat> {
  await ensureDesignTables();
  const [r] = await getDb()`INSERT INTO design_chats (owner_id, order_id, ui, state) VALUES (${ownerId}, ${orderId}, ${JSON.stringify(ui)}::jsonb, ${JSON.stringify(state)}::jsonb) RETURNING *`;
  return fromRow(r as Record<string, unknown>);
}
export async function getChat(id: number, ownerIds: string[]): Promise<DesignChat | null> {
  await ensureDesignTables();
  const [r] = await getDb()`SELECT * FROM design_chats WHERE id = ${id} AND owner_id = ANY(${ownerIds})`;
  return r ? fromRow(r as Record<string, unknown>) : null;
}
/** Their chats, newest first (for "pick up where you left off"). */
export async function chatsOf(ownerIds: string[], limit = 10): Promise<DesignChat[]> {
  await ensureDesignTables();
  const rows = await getDb()`SELECT * FROM design_chats WHERE owner_id = ANY(${ownerIds}) ORDER BY updated_at DESC LIMIT ${limit}`;
  return rows.map((r) => fromRow(r as Record<string, unknown>));
}
/** The chat a sheet was designed in, if any. */
export async function chatForSheet(sheetId: number, ownerIds: string[]): Promise<DesignChat | null> {
  await ensureDesignTables();
  const [r] = await getDb()`SELECT * FROM design_chats WHERE owner_id = ANY(${ownerIds}) AND (state->>'sheetId')::bigint = ${sheetId} ORDER BY updated_at DESC LIMIT 1`;
  return r ? fromRow(r as Record<string, unknown>) : null;
}
export async function saveChat(c: Pick<DesignChat, "id" | "ui" | "llm" | "state">) {
  await getDb()`UPDATE design_chats SET ui = ${JSON.stringify(c.ui.slice(-80))}::jsonb, llm = ${JSON.stringify(c.llm.slice(-40))}::jsonb, state = ${JSON.stringify(c.state)}::jsonb, updated_at = NOW() WHERE id = ${c.id}`;
}
/** User turns across their chats in the last day. */
export async function turnsToday(ownerIds: string[]): Promise<number> {
  await ensureDesignTables();
  const [r] = await getDb()`SELECT COALESCE(SUM((state->>'turns')::int), 0)::int AS n FROM design_chats WHERE owner_id = ANY(${ownerIds}) AND updated_at > NOW() - INTERVAL '1 day'`;
  return Number(r?.n ?? 0);
}

/** A sheet's extra photos and who is in each sticker (index 0 = the main sticker). */
export interface SheetRefs { photos: { url: string; who: string }[]; per: number[][] }
export async function setSheetRefs(id: number, refs: SheetRefs | null) {
  await ensureDesignTables();
  await getDb()`UPDATE studio_sheets SET refs = ${refs ? JSON.stringify(refs) : null}::jsonb WHERE id = ${id}`;
}
export async function sheetRefs(id: number): Promise<SheetRefs | null> {
  await ensureDesignTables();
  const [r] = await getDb()`SELECT refs FROM studio_sheets WHERE id = ${id}`;
  return (r?.refs as SheetRefs) ?? null;
}
/** Change one sticker's idea and clear its drawing (and the finished sheet) so it's drawn again. i: 0 = main sticker. */
export async function resetSticker(id: number, i: number, idea: string, withIdx: number[] | null) {
  await ensureDesignTables();
  const sql = getDb();
  if (i === 0) await sql`UPDATE studio_sheets SET hero = hero, sheet_url = NULL, items = NULL WHERE id = ${id}`;
  else await sql`UPDATE studio_sheets SET ideas = jsonb_set(ideas, ${`{${i - 1}}`}::text[], to_jsonb(${idea}::text)), poses = jsonb_set(poses, ${`{${i - 1}}`}::text[], 'null'::jsonb), sheet_url = NULL, items = NULL WHERE id = ${id}`;
  if (withIdx) {
    const refs = (await sheetRefs(id)) ?? { photos: [], per: [] };
    while (refs.per.length < 12) refs.per.push([]);
    refs.per[i] = withIdx;
    await setSheetRefs(id, refs);
  }
}
/** Clear the finished sheet picture so it's laid out again (new title, new sticker). */
export async function unfinishSheet(id: number) {
  await getDb()`UPDATE studio_sheets SET sheet_url = NULL, items = NULL WHERE id = ${id}`;
}
