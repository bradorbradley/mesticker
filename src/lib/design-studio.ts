import { dbOn, getDb } from "@/lib/db";

/**
 * The owner's design studio (/studio/<key>): a photo library, projects (one per gift sheet), every
 * sticker ever generated for a project (kept so they can be compared), and the sheet being built.
 * Postgres only; nothing lives only in the browser, so laptop and phone see the same thing.
 */
export const designOn = () => dbOn();

let ready: Promise<unknown> | null = null;
function ensure() {
  if (!ready) {
    const sql = getDb();
    ready = sql`CREATE TABLE IF NOT EXISTS ds_photos (id BIGSERIAL PRIMARY KEY, url TEXT NOT NULL, label TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`
      .then(() => sql`CREATE TABLE IF NOT EXISTS ds_projects (
        id BIGSERIAL PRIMARY KEY, name TEXT NOT NULL, brief TEXT, style TEXT, photo_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        picks JSONB NOT NULL DEFAULT '[]'::jsonb, layout TEXT, sheet_url TEXT, items JSONB, final BOOLEAN NOT NULL DEFAULT FALSE,
        printed INT NOT NULL DEFAULT 0, archived BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
      .then(() => sql`CREATE TABLE IF NOT EXISTS ds_gens (
        id BIGSERIAL PRIMARY KEY, project_id BIGINT NOT NULL, photo_ids JSONB NOT NULL, style TEXT NOT NULL, idea TEXT,
        url TEXT, status TEXT NOT NULL DEFAULT 'pending', error TEXT, starred BOOLEAN NOT NULL DEFAULT FALSE,
        hidden BOOLEAN NOT NULL DEFAULT FALSE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
      .then(() => sql`CREATE INDEX IF NOT EXISTS ds_gens_project ON ds_gens (project_id)`)
      .then(() => sql`ALTER TABLE ds_projects ADD COLUMN IF NOT EXISTS ideas JSONB NOT NULL DEFAULT '[]'::jsonb`)
      .then(() => sql`ALTER TABLE ds_projects ADD COLUMN IF NOT EXISTS frame TEXT`)
      .then(() => sql`ALTER TABLE ds_projects ADD COLUMN IF NOT EXISTS opts JSONB NOT NULL DEFAULT '{}'::jsonb`)
      .then(() => sql`ALTER TABLE ds_projects ADD COLUMN IF NOT EXISTS art JSONB`)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

export interface DsPhoto { id: number; url: string; label: string | null; createdAt: string }
export interface DsProject {
  id: number; name: string; brief: string | null; style: string | null; photoIds: number[]; picks: number[];
  layout: string | null; sheetUrl: string | null; items: unknown[] | null; final: boolean; printed: number; createdAt: string; updatedAt: string;
  /** the idea list being worked on: text, and whether it's ticked for the next Generate */
  ideas: { text: string; on: boolean }[];
  /** a trim printed around the sheet (a full-sheet PNG), for designed sheets */
  frame: string | null;
  /** the party sheet's settings and the "same person" switch (edited on the page) */
  opts: DsOpts;
  /** the party sheet's drawn title + decor (cut-out PNG urls), kept so a re-make doesn't redraw them */
  art: DsArt | null;
}
export interface DsOpts {
  /** the title logo's text; unset = the people's names from the project name, "" = no title */
  title?: string;
  /** a party theme id (see party-themes) */
  theme?: string;
  /** the owner's own two corner decor ideas, "scissors, a football" (unset = the theme's) */
  decor?: string;
  /** several photos picked are the same one person (unset = yes when they share a label) */
  samePerson?: boolean;
}
/** the drawn art and what it was drawn for (title text + theme, decor ideas + theme) */
export interface DsArt { titleKey: string; title: string | null; decorKey: string; decor: (string | null)[] }
export interface DsGen { id: number; projectId: number; photoIds: number[]; style: string; idea: string | null; url: string | null; status: "pending" | "done" | "failed"; error: string | null; starred: boolean; createdAt: string }

const proj = (r: Record<string, unknown>): DsProject => ({
  id: Number(r.id), name: String(r.name), brief: (r.brief as string) ?? null, style: (r.style as string) ?? null,
  photoIds: ((r.photo_ids as number[]) ?? []).map(Number), picks: ((r.picks as number[]) ?? []).map(Number), layout: (r.layout as string) ?? null,
  sheetUrl: (r.sheet_url as string) ?? null, items: (r.items as unknown[]) ?? null, final: !!r.final, printed: Number(r.printed) || 0,
  createdAt: iso(r.created_at)!, updatedAt: iso(r.updated_at)!, ideas: (r.ideas as DsProject["ideas"]) ?? [], frame: (r.frame as string) ?? null,
  opts: (r.opts as DsOpts) ?? {}, art: (r.art as DsArt) ?? null,
});
const gen = (r: Record<string, unknown>): DsGen => ({
  id: Number(r.id), projectId: Number(r.project_id), photoIds: ((r.photo_ids as number[]) ?? []).map(Number), style: String(r.style),
  idea: (r.idea as string) ?? null, url: (r.url as string) ?? null, status: r.status as DsGen["status"], error: (r.error as string) ?? null,
  starred: !!r.starred, createdAt: iso(r.created_at)!,
});

export async function dsState(projectId?: number) {
  await ensure();
  const sql = getDb();
  // a draw that never came back (the function died) shows as failed after 4 minutes
  await sql`UPDATE ds_gens SET status = 'failed', error = 'timed out' WHERE status = 'pending' AND created_at < NOW() - INTERVAL '4 minutes'`;
  const [photos, projects] = await Promise.all([
    sql`SELECT * FROM ds_photos ORDER BY created_at DESC LIMIT 300`,
    sql`SELECT * FROM ds_projects WHERE NOT archived ORDER BY updated_at DESC LIMIT 100`,
  ]);
  const gens = projectId ? await sql`SELECT * FROM ds_gens WHERE project_id = ${projectId} AND NOT hidden ORDER BY created_at DESC LIMIT 400` : [];
  return {
    photos: photos.map((r) => ({ id: Number(r.id), url: String(r.url), label: (r.label as string) ?? null, createdAt: iso(r.created_at)! })) as DsPhoto[],
    projects: projects.map((r) => proj(r as Record<string, unknown>)),
    gens: gens.map((r) => gen(r as Record<string, unknown>)),
  };
}

export async function addPhoto(url: string, label: string | null) {
  await ensure();
  const [r] = await getDb()`INSERT INTO ds_photos (url, label) VALUES (${url}, ${label}) RETURNING id`;
  return Number(r.id);
}
export async function deletePhoto(id: number) {
  await ensure();
  await getDb()`DELETE FROM ds_photos WHERE id = ${id}`;
}
export async function photosById(ids: number[]): Promise<DsPhoto[]> {
  await ensure();
  if (!ids.length) return [];
  const rows = await getDb()`SELECT * FROM ds_photos WHERE id = ANY(${ids})`;
  const byId = new Map<number, DsPhoto>(rows.map((r) => [Number(r.id), { id: Number(r.id), url: String(r.url), label: (r.label as string) ?? null, createdAt: iso(r.created_at)! }]));
  return ids.map((i) => byId.get(i)).filter((p): p is DsPhoto => !!p);
}

export async function createProject(name: string) {
  await ensure();
  const [r] = await getDb()`INSERT INTO ds_projects (name) VALUES (${name}) RETURNING id`;
  return Number(r.id);
}
export async function getProject(id: number): Promise<DsProject | null> {
  await ensure();
  const [r] = await getDb()`SELECT * FROM ds_projects WHERE id = ${id}`;
  return r ? proj(r as Record<string, unknown>) : null;
}
/** Save what's being worked on (any of: name, brief, style, photos, picks, layout, opts); a change to what's on the sheet unfinalizes it. */
export async function updateProject(id: number, p: { name?: string; brief?: string | null; style?: string | null; photoIds?: number[]; picks?: number[]; layout?: string | null; archived?: boolean; ideas?: DsProject["ideas"]; opts?: DsOpts }) {
  await ensure();
  const sql = getDb();
  const cur = await getProject(id);
  if (!cur) return;
  // only a real change to the picks or layout un-finalizes the sheet (the page saves every field together)
  const opts: DsOpts = { ...cur.opts, ...(p.opts ?? {}) };
  const look = (o: DsOpts) => JSON.stringify([o.title ?? null, o.theme ?? null, o.decor ?? null]);
  const sheetChanged =
    (p.picks !== undefined && JSON.stringify(p.picks) !== JSON.stringify(cur.picks)) ||
    (p.layout !== undefined && (p.layout ?? null) !== (cur.layout ?? null)) ||
    look(opts) !== look(cur.opts);
  await sql`UPDATE ds_projects SET
    name = ${p.name ?? cur.name}, brief = ${p.brief !== undefined ? p.brief : cur.brief}, style = ${p.style !== undefined ? p.style : cur.style},
    photo_ids = ${JSON.stringify(p.photoIds ?? cur.photoIds)}::jsonb, picks = ${JSON.stringify(p.picks ?? cur.picks)}::jsonb,
    layout = ${p.layout !== undefined ? p.layout : cur.layout}, archived = ${p.archived ?? false}, ideas = ${JSON.stringify(p.ideas ?? cur.ideas)}::jsonb, opts = ${JSON.stringify(opts)}::jsonb,
    final = ${sheetChanged ? false : cur.final}, sheet_url = ${sheetChanged ? null : cur.sheetUrl}, items = ${sheetChanged ? null : JSON.stringify(cur.items)}::jsonb, frame = ${sheetChanged ? null : cur.frame},
    updated_at = NOW() WHERE id = ${id}`;
}
export async function setProjectSheet(id: number, sheetUrl: string, items: unknown[] | null, final: boolean, frame: string | null = null) {
  await ensure();
  await getDb()`UPDATE ds_projects SET sheet_url = ${sheetUrl}, items = ${items ? JSON.stringify(items) : null}::jsonb, final = ${final}, frame = ${frame}, updated_at = NOW() WHERE id = ${id}`;
}
/** Keep (or with null, forget) the party sheet's drawn title + decor. */
export async function setProjectArt(id: number, art: DsArt | null) {
  await ensure();
  await getDb()`UPDATE ds_projects SET art = ${art ? JSON.stringify(art) : null}::jsonb WHERE id = ${id}`;
}
export async function markPrinted(id: number, copies: number) {
  await ensure();
  await getDb()`UPDATE ds_projects SET printed = printed + ${copies}, updated_at = NOW() WHERE id = ${id}`;
}

export async function startGen(projectId: number, photoIds: number[], style: string, idea: string | null) {
  await ensure();
  const [r] = await getDb()`INSERT INTO ds_gens (project_id, photo_ids, style, idea) VALUES (${projectId}, ${JSON.stringify(photoIds)}::jsonb, ${style}, ${idea}) RETURNING id`;
  await getDb()`UPDATE ds_projects SET updated_at = NOW() WHERE id = ${projectId}`;
  return Number(r.id);
}
export async function finishGen(id: number, url: string) {
  await ensure();
  await getDb()`UPDATE ds_gens SET url = ${url}, status = 'done', error = NULL WHERE id = ${id}`;
}
export async function failGen(id: number, error: string) {
  await ensure();
  await getDb()`UPDATE ds_gens SET status = 'failed', error = ${error.slice(0, 300)} WHERE id = ${id}`;
}
export async function setGen(id: number, p: { starred?: boolean; hidden?: boolean }) {
  await ensure();
  if (p.starred !== undefined) await getDb()`UPDATE ds_gens SET starred = ${p.starred} WHERE id = ${id}`;
  if (p.hidden !== undefined) await getDb()`UPDATE ds_gens SET hidden = ${p.hidden} WHERE id = ${id}`;
}
export async function gensById(ids: number[]): Promise<DsGen[]> {
  await ensure();
  if (!ids.length) return [];
  const rows = await getDb()`SELECT * FROM ds_gens WHERE id = ANY(${ids})`;
  const byId = new Map(rows.map((r) => [Number(r.id), gen(r as Record<string, unknown>)]));
  return ids.map((i) => byId.get(i)).filter((g): g is DsGen => !!g);
}
