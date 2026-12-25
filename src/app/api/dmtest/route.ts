import { NextRequest, NextResponse } from "next/server";
import { pageOwner } from "@/lib/studio-guest";
import { onEvent, type IgEvent } from "@/lib/ig/bot";
import { captured } from "@/lib/ig/api";
import { getDb } from "@/lib/db";
import { usageTotals } from "@/lib/ai";

export const maxDuration = 300;

/** TEST BRANCH ONLY, preview only: one message into a pretend chat, back come the bot's answers. */
export async function POST(req: NextRequest) {
  if (process.env.VERCEL_ENV === "production") return NextResponse.json({ error: "Not found" }, { status: 404 });
  const b = (await req.json()) as { k: string; chat: string; text?: string; photo?: string; tap?: string; clean?: boolean };
  const o = await pageOwner(b.k);
  if ("error" in o) return NextResponse.json({ error: o.error }, { status: o.status });
  const id = `test-${String(b.chat).replace(/\W/g, "")}`, sql = getDb();
  if (b.clean) {
    for (const t of [sql`DELETE FROM ig_draws WHERE igsid = ${id}`, sql`DELETE FROM ig_chats WHERE igsid = ${id}`]) await t;
    return NextResponse.json({ ok: true });
  }
  const from = captured.length, t0 = Date.now(), before = { ...usageTotals }, mid = `test-${t0}`;
  const ev = { sender: { id }, recipient: { id: "me" }, ...(b.tap ? { postback: { mid, payload: b.tap } } : { message: { mid, ...(b.text ? { text: b.text } : {}), ...(b.photo ? { attachments: [{ type: "image", payload: { url: b.photo } }] } : {}) } }) } as IgEvent;
  await onEvent(ev);
  const [c] = await sql`SELECT sheet_id, stage, name, wish, run, problem FROM ig_chats WHERE igsid = ${id}`;
  const [s] = c?.sheet_id ? await sql`SELECT hero, sheet_url, ideas, outfit, theme, decor, people FROM studio_sheets WHERE id = ${c.sheet_id}` : [null];
  return NextResponse.json({ sent: captured.slice(from).map((x) => ({ s: Math.round((x.at - t0) / 100) / 10, m: x.message })), chat: c, sheet: s, used: Object.fromEntries(Object.entries(usageTotals).map(([k, v]) => [k, typeof v === "number" ? v - (Number((before as Record<string, unknown>)[k]) || 0) : v])) });
}
