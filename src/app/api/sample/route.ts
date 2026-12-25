import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { pageOwner } from "@/lib/studio-guest";
import { boldPrompt, letteringPrompt, planBold, sixPrompt, topPrompt } from "@/lib/bold-sheet";
import { composePartySheet, decorPrompt, drawArt } from "@/lib/party-sheet";
import { drawIllustration } from "@/lib/generation";
import { engine, usageTotals, withEngine, type Engine } from "@/lib/ai";
import { drawSix, drawTop } from "@/lib/group-draw";
import { cutoutWhiteBackground } from "@/lib/cutout";
import { drawSticker, studioSource } from "@/lib/studio-draw";
import { getImage } from "@/lib/image-store";
import { getDb } from "@/lib/db";
import { uploadImage } from "@/lib/storage";
import { countPeople } from "@/lib/vision";

export const maxDuration = 300;

/** From this preview's own storage (its image links aren't public). */
const load = async (url: string) => {
  const hit = await getImage(url.split("/").pop()!);
  if (!hit) throw new Error(`No image ${url}`);
  return hit.data;
};

/** Preview only: draws one sample sheet in the new recipe. Saves nothing to anyone's page. */
export async function POST(req: NextRequest) {
  const e = ((await req.clone().json().catch(() => ({}))) as { engine?: Engine }).engine;
  return e === "google" || e === "openai" ? withEngine(e, () => draw(req)) : draw(req);
}

async function draw(req: NextRequest) {
  if (process.env.VERCEL_ENV === "production") return NextResponse.json({ error: "Not found" }, { status: 404 });
  const b = (await req.json().catch(() => ({}))) as { k?: string; photo?: string; title?: string; wish?: string; backdrop?: "all" | "stars"; planOnly?: boolean; grouped?: boolean; print?: boolean; recent?: boolean; engine?: Engine };
  const o = await pageOwner(b.k);
  if ("error" in o) return NextResponse.json({ error: o.error }, { status: o.status });
  if (b.recent) return NextResponse.json({ ids: (await getDb()`SELECT id, bytes, created_at FROM stored_images WHERE created_at > NOW() - INTERVAL '3 hours' ORDER BY id`).map((x) => [x.id, x.bytes, x.created_at]) });
  const t0 = Date.now(), at: Record<string, number> = {}, lap = (k: string) => (at[k] = Math.round((Date.now() - t0) / 1000));
  try {
    const source = (await studioSource("", String(b.photo)))!;
    const people = await countPeople(source).catch(() => 1);
    const before = { ...usageTotals };
    const plan = await planBold(source, people, b.wish || null, String(b.title ?? "").slice(0, 24));
    lap("plan");
    if (b.planOnly) return NextResponse.json({ engine: engine(), at, people, plan });
    const failed: number[] = [];
    const title = String(b.title ?? "").slice(0, 24);
    const alone = (i: number) => {
      const p = boldPrompt(plan, i, people, b.backdrop === "all" || i < 2);
      return drawSticker(source, p, "preview").catch(() => drawSticker(source, p, "preview")).then(load).catch((e) => (console.warn("[sample]", i, e), failed.push(i + 1), null));
    };
    const redrawn: number[] = [];
    const lettering = () => drawIllustration(letteringPrompt(title, plan), true, "high").then(async (img) => sharp(Buffer.from((await cutoutWhiteBackground(img)).split(",")[1], "base64")).ensureAlpha().trim({ threshold: 10 }).png().toBuffer());
    const corner = (i: number) => drawArt(decorPrompt(plan.theme.decor[i], plan.theme), "1:1").catch(() => null);
    const grouped = async () => {
      const hero = await alone(0);
      lap("hero");
      if (!hero) throw new Error("The first sticker didn't come out");
      const ref = `data:image/png;base64,${(await sharp(hero).resize(768, 768, { fit: "inside" }).png().toBuffer()).toString("base64")}`;
      const rest = await Promise.all([[1, 6], [7, 5]].map(([from, n]) => drawSix([source, ref], sixPrompt(plan, from, n, people), n).catch((e) => (console.warn("[sample] group", from, e), Array<null>(n).fill(null)))));
      return [hero, ...(await Promise.all(rest.flat().map((x, i) => x ?? (redrawn.push(i + 2), alone(i + 1)))))];
    };
    const top = async () => {
      const t = title ? await drawTop(topPrompt(title, plan)).catch((e) => (console.warn("[sample] top", e), [null, null, null])) : [null, null, null];
      return Promise.all([t[0] ?? (title ? (redrawn.push(0), lettering()) : null), t[1] ?? corner(0), t[2] ?? corner(1)]);
    };
    const [drawn, [titlePng, d0, d1]] = await Promise.all([
      (b.grouped ? grouped() : Promise.all(plan.stickers.map((_, i) => alone(i)))).then((x) => (lap("stickers"), x)),
      (b.grouped ? top() : Promise.all([title ? lettering() : null, corner(0), corner(1)])).then((x) => (lap("title"), x)),
    ]);
    const pngs = drawn.filter((u): u is Buffer => !!u);
    const sheet = await composePartySheet({ stickers: pngs, theme: plan.theme, art: { title: titlePng, decor: [d0, d1] }, decorInCorners: true, rows: [2, 3, 3, 4] });
    const png = await sharp(sheet.sheetPng).jpeg({ quality: 90 }).toBuffer();
    const url = await uploadImage(`data:image/jpeg;base64,${png.toString("base64")}`);
    lap("all");
    const up = (b2: Buffer) => uploadImage(`data:image/png;base64,${b2.toString("base64")}`);
    // for checking the real print file and cut path: every placed piece, and the stickers before their border
    const parts = b.print ? { items: await Promise.all(sheet.pieces.map(async (x, i) => ({ ...sheet.items[i], url: await up(x.png) }))), frame: await up(sheet.framePng), raw: await Promise.all(pngs.map(up)) } : {};
    const used = Object.fromEntries(Object.entries(usageTotals).map(([k, v]) => [k, typeof v === "number" ? v - (before[k as "calls"] ?? 0) : v]));
    // Google's list prices per million tokens (Dec 2026): pictures 1.50 in, 7.50 thinking, 30 out; words at the dearer Flash price
    const u = used as typeof usageTotals;
    const dollars = engine() === "google" ? +((((u.textIn + u.imageIn) * 1.5 + u.thoughts * 7.5 + u.out * 30) + u.chatIn * 0.75 + u.chatOut * 3.75) / 1e6).toFixed(3) : null;
    return NextResponse.json({ engine: engine(), dollars, url, at, people, failed, redrawn, used, plan, ...parts });
  } catch (e) {
    console.error("[sample]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "failed", at }, { status: 502 });
  }
}
