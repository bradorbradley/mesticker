import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { designAuthorized } from "@/lib/design-studio-auth";
import { addPhoto, createProject, deletePhoto, designOn, dsState, gensById, getProject, markPrinted, setGen, setProjectSheet, updateProject } from "@/lib/design-studio";
import { suggestStickerIdeas } from "@/lib/vision";
import { uploadImage } from "@/lib/storage";
import { borderSticker, loadImageBuffer, renderSheet } from "@/lib/sheet-render";
import { slotPlacement } from "@/lib/booth-print";
import { enqueue, type QueueItem } from "@/lib/booth-queue";
import type { LayoutId } from "@/lib/sheet-layouts";
import { inviteCaption, makeInvite } from "@/lib/invites";
import { giftForProject, giftStillFree } from "@/lib/gifts";
import { meKey } from "@/lib/me-link";

export const maxDuration = 120;

const PILL = "https://mesticker.fun/brand/handle-pill.png";
const LAYOUTS = ["auto", "kit8", "pack13", "pack12", "big1"] as const;

/** The layout a sheet uses: the one picked, or one that suits how many stickers there are. */
function layoutFor(choice: string | null, n: number): LayoutId {
  if (choice && choice !== "auto" && (LAYOUTS as readonly string[]).includes(choice)) return choice as LayoutId;
  return n <= 1 ? "big1" : n <= 8 ? "kit8" : "pack13";
}
const slotCount = (l: LayoutId) => ({ big1: 1, kit8: 8, pack12: 12, pack13: 13 } as Record<string, number>)[l] ?? 12;

/** Lay out a project's picked stickers: the picture, and (for printing) the bordered stickers placed. */
async function compose(projectId: number, withItems: boolean) {
  const p = await getProject(projectId);
  if (!p) throw new Error("No such project");
  const gens = (await gensById(p.picks)).filter((g) => g.url);
  if (!gens.length) throw new Error("Pick some stickers first");
  const layout = layoutFor(p.layout, gens.length);
  const pill = layout === "pack13";
  const stickerSlots = slotCount(layout) - (pill ? 1 : 0);
  const order = Array.from({ length: stickerSlots }, (_, i) => gens[i % gens.length]);
  const bordered = new Map<number, Buffer>();
  await Promise.all(gens.map(async (g) => bordered.set(g.id, await borderSticker(await loadImageBuffer(g.url!)))));
  const pillBuf = pill ? await loadImageBuffer(PILL) : null;
  const stickers = [...order.map((g) => bordered.get(g.id)!), ...(pillBuf ? [pillBuf] : [])];
  const sheet = await renderSheet(stickers, layout);
  const pic = await sharp(sheet.png).flatten({ background: "#ffffff" }).resize({ width: 1000 }).jpeg({ quality: 88 }).toBuffer();
  const sheetUrl = await uploadImage(`data:image/jpeg;base64,${pic.toString("base64")}`);
  let items: QueueItem[] | null = null;
  if (withItems) {
    const urlOf = new Map<number, string>();
    await Promise.all(gens.map(async (g) => urlOf.set(g.id, await uploadImage(`data:image/png;base64,${bordered.get(g.id)!.toString("base64")}`))));
    items = await Promise.all(
      stickers.map(async (buf, i) => {
        const m = await sharp(buf).metadata();
        const isPill = pill && i === stickers.length - 1;
        return { n: i + 1, url: isPill ? PILL : urlOf.get(order[i].id)!, ...slotPlacement(layout, i, (m.width ?? 1) / (m.height ?? 1)), ...(isPill ? { brand: true } : {}) };
      })
    );
  }
  await setProjectSheet(projectId, sheetUrl, items, withItems);
  return { sheetUrl, layout };
}

/**
 * The owner's design studio. POST { k, action, ... }:
 *  state {projectId?} · photo {image, label?} · deletePhoto {id} · newProject {name} · saveProject {projectId, ...fields}
 *  suggest {brief} · star {id, starred} · hide {id} · preview {projectId} · finalize {projectId} · print {projectId, copies}
 *  invite {projectId, name, from?, free, videoUrl?} → {url, caption, code} · inviteInfo {projectId} → the invite already made, if any
 */
export async function POST(req: NextRequest) {
  if (!designOn()) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (!designAuthorized(b.k)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const pid = Number(b.projectId) || 0;
  try {
    switch (b.action) {
      case "state":
        return NextResponse.json(await dsState(pid || undefined));
      case "photo": {
        if (typeof b.image !== "string" || !b.image.startsWith("data:image/")) return NextResponse.json({ error: "Bad image" }, { status: 400 });
        const buf = await sharp(Buffer.from(b.image.split(",")[1], "base64")).rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
        const url = await uploadImage(`data:image/jpeg;base64,${buf.toString("base64")}`);
        return NextResponse.json({ id: await addPhoto(url, typeof b.label === "string" ? b.label.slice(0, 80) : null), url });
      }
      case "deletePhoto":
        await deletePhoto(Number(b.id));
        return NextResponse.json({ ok: true });
      case "newProject":
        return NextResponse.json({ id: await createProject(String(b.name || "New sheet").slice(0, 80)) });
      case "saveProject":
        await updateProject(pid, {
          ...(typeof b.name === "string" ? { name: b.name.slice(0, 80) } : {}),
          ...(b.brief !== undefined ? { brief: String(b.brief ?? "").slice(0, 2000) } : {}),
          ...(b.style !== undefined ? { style: String(b.style ?? "").slice(0, 300) } : {}),
          ...(Array.isArray(b.photoIds) ? { photoIds: b.photoIds.map(Number).slice(0, 6) } : {}),
          ...(Array.isArray(b.picks) ? { picks: b.picks.map(Number).slice(0, 16) } : {}),
          ...(b.layout !== undefined ? { layout: String(b.layout) } : {}),
          ...(b.archived !== undefined ? { archived: !!b.archived } : {}),
          ...(Array.isArray(b.ideas) ? { ideas: (b.ideas as { text?: unknown; on?: unknown }[]).slice(0, 40).map((i) => ({ text: String(i.text ?? "").slice(0, 300), on: !!i.on })) } : {}),
        });
        return NextResponse.json({ ok: true });
      case "suggest":
        return NextResponse.json({ ideas: await suggestStickerIdeas(String(b.brief ?? ""), Math.min(12, Number(b.n) || 8)) });
      case "star":
        await setGen(Number(b.id), { starred: !!b.starred });
        return NextResponse.json({ ok: true });
      case "hide":
        await setGen(Number(b.id), { hidden: true });
        return NextResponse.json({ ok: true });
      case "designedSheet": {
        // a sheet laid out by hand (trim, title, bonus stickers): its picture, print layout and trim, ready to print
        const okUrl = (u: unknown) => typeof u === "string" && /^https:\/\/mesticker\.fun\/(api\/images|brand|events)\//.test(u);
        const items = Array.isArray(b.items) ? (b.items as Record<string, unknown>[]).slice(0, 24) : [];
        if (!okUrl(b.sheetUrl) || !items.length || !items.every((it) => okUrl(it.url) && [it.x, it.y, it.w, it.h].every((v) => Number.isFinite(Number(v))))) return NextResponse.json({ error: "Bad sheet" }, { status: 400 });
        await setProjectSheet(pid, String(b.sheetUrl), items.map((it, i) => ({ n: i + 1, url: it.url, x: Number(it.x), y: Number(it.y), w: Number(it.w), h: Number(it.h), ...(it.brand ? { brand: true } : {}) })), true, okUrl(b.frame) ? String(b.frame) : null);
        return NextResponse.json({ ok: true });
      }
      case "preview":
        return NextResponse.json(await compose(pid, false));
      case "finalize":
        return NextResponse.json(await compose(pid, true));
      case "print": {
        const p = await getProject(pid);
        if (!p?.final || !p.items?.length) return NextResponse.json({ error: "Finalize the sheet first" }, { status: 400 });
        const copies = Math.max(1, Math.min(10, Math.floor(Number(b.copies) || 1)));
        const items = Array.from({ length: copies }, (_, s) => (p.items as QueueItem[]).map((it) => ({ ...it, sheet: s }))).flat();
        await enqueue({ id: `studio-${pid}-${Date.now().toString(36)}`, boothId: "studio", productId: Array(copies).fill("pose").join("+"), checkoutId: null, verified: true, kitUrl: "", guideUrl: null, guides: [], items, frame: p.frame });
        await markPrinted(pid, copies);
        return NextResponse.json({ ok: true, copies });
      }
      case "invite":
        // the friend's link for this finished sheet (same link every time; refreshes the sheet, video and free code)
        return NextResponse.json(await makeInvite({ projectId: pid, name: String(b.name ?? ""), from: typeof b.from === "string" ? b.from : null, free: !!b.free, videoUrl: typeof b.videoUrl === "string" ? b.videoUrl : null }));
      case "inviteInfo": {
        const g = await giftForProject(pid);
        if (!g) return NextResponse.json({ invite: null });
        const url = `https://mesticker.fun/me/${meKey(g.orderId)}`;
        const free = await giftStillFree(g);
        return NextResponse.json({ invite: { url, name: g.name, from: g.from, videoUrl: g.videoUrl, free, caption: inviteCaption({ name: g.name ?? "", url, free, video: !!g.videoUrl }) } });
      }
      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (e) {
    console.error("[studio]", b.action, e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 500 });
  }
}
