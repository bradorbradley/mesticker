import { NextRequest, NextResponse } from "next/server";
import { dbOn, getDb } from "@/lib/db";
import { orderFromKey } from "@/lib/me-link";

/**
 * "Draw me a sheet" exactly once, however often a phone with a bad signal asks. The page sends an id
 * (`req`) with the request and the same id when it has to ask again; the first ask draws, a repeat
 * waits for that drawing (or gets it right away if it's done) instead of starting, and counting, another.
 */
const STALE_S = 150; // longer than the route can run: whoever was drawing is gone
let ready: Promise<unknown> | null = null;
const ensure = () =>
  (ready ??= getDb()`CREATE TABLE IF NOT EXISTS make_requests (id TEXT PRIMARY KEY, status INT, body JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`.catch((e) => {
    ready = null;
    throw e;
  }));

/** Ours to draw? (new, or an earlier try failed, or its server died) */
async function claim(id: string): Promise<boolean> {
  const [r] = await getDb()`
    INSERT INTO make_requests (id) VALUES (${id})
    ON CONFLICT (id) DO UPDATE SET status = NULL, body = NULL, created_at = NOW()
      WHERE make_requests.status <> 200 OR (make_requests.status IS NULL AND make_requests.created_at < NOW() - make_interval(secs => ${STALE_S}))
    RETURNING id`;
  return !!r;
}

/** What the first ask answered, with the sheet as it is by now. Null when that sheet is gone. */
async function answer(body: { sheet?: { id: number } & Record<string, unknown> }): Promise<unknown | null> {
  if (!body?.sheet) return null;
  const [s] = await getDb()`SELECT hero, poses, sheet_url, hidden FROM studio_sheets WHERE id = ${body.sheet.id}`;
  if (!s?.hero || s.hidden) return null;
  return { ...body, sheet: { ...body.sheet, hero: s.hero, poses: s.poses, sheetUrl: s.sheet_url ?? null } };
}

export async function makeOnce(req: NextRequest, draw: (req: NextRequest) => Promise<NextResponse>): Promise<NextResponse> {
  const { k, req: ask } = (await req.clone().json().catch(() => ({}))) as { k?: string; req?: string };
  const orderId = orderFromKey(k);
  if (!orderId || !dbOn() || typeof ask !== "string" || !/^[\w-]{4,64}$/.test(ask)) return draw(req);
  const id = `${orderId}:${ask}`;
  const sql = getDb();
  await ensure();
  if (!(await claim(id))) {
    // someone is drawing it, or it's done
    for (let n = 0; n < 45; n++) {
      const [r] = await sql`SELECT status, body FROM make_requests WHERE id = ${id}`;
      if (r?.status === 200) {
        const now = await answer(r.body);
        if (now) return NextResponse.json(now);
        await sql`UPDATE make_requests SET status = 410 WHERE id = ${id}`; // they deleted it since: draw a new one
        break;
      }
      if (r?.status) return NextResponse.json(r.body ?? {}, { status: r.status });
      await new Promise((res) => setTimeout(res, 2000));
    }
    if (!(await claim(id))) return NextResponse.json({ error: "Still drawing that one. Give it another minute." }, { status: 503 });
  }
  let res: NextResponse;
  try {
    res = await draw(req);
  } catch (e) {
    await sql`UPDATE make_requests SET status = 500, body = ${JSON.stringify({ error: "Couldn't draw that one, try again." })}::jsonb WHERE id = ${id}`.catch(() => {});
    throw e;
  }
  const body = await res.clone().text();
  await sql`UPDATE make_requests SET status = ${res.status}, body = ${body}::jsonb WHERE id = ${id}`.catch((e) => console.error("[make-once]", e));
  return res;
}
