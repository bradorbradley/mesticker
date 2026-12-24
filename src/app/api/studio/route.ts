import { pageUrl as friendlyPageUrl } from "@/lib/page-slug";
import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { designAuthorized } from "@/lib/design-studio-auth";
import { addPhoto, createProject, deletePhoto, designOn, dsState, gensById, getProject, markPrinted, setGen, setProjectArt, setProjectSheet, updateProject, type DsArt, type DsOpts, type DsProject } from "@/lib/design-studio";
import { suggestStickerIdeas } from "@/lib/vision";
import { uploadImage } from "@/lib/storage";
import { migrateToR2 } from "@/lib/image-store";
import { borderSticker, loadImageBuffer, renderSheet } from "@/lib/sheet-render";
import { slotPlacement } from "@/lib/booth-print";
import { enqueue, type QueueItem } from "@/lib/booth-queue";
import type { LayoutId } from "@/lib/sheet-layouts";
import { giveToGuest, inviteCaption, makeInvite } from "@/lib/invites";
import { giftForProject, giftStillFree } from "@/lib/gifts";
import { setSheetHidden, sheetById } from "@/lib/studio";
import { sheetExtras } from "@/lib/me-account";
import { conceptFromPhoto } from "@/lib/scene-theme";
import { pageUrl, setQrOn, qrOn, withQr } from "@/lib/sheet-qr";
import { qrTargetForProject, shareUrlForSheet } from "@/lib/sheet-share";
import { findPeople, getSheet, listSheets } from "@/lib/owner-search";
import { getDb } from "@/lib/db";
import { finishPartySheet } from "@/lib/party-studio";
import { artOn, decorArtKey, titleArtKey, composePartySheet, drawPartyArt } from "@/lib/party-sheet";
import { decorIdeas, defaultTitle, partyTheme, PARTY_THEMES } from "@/lib/party-themes";

export const maxDuration = 180;

const PILL = "https://mesticker.fun/brand/handle-pill.png";
const LAYOUTS = ["party", "auto", "kit8", "pack13", "pack12", "big1"] as const;
/** the party sheet is the default: a project with no layout picked gets one */
const isParty = (choice: string | null) => !choice || choice === "party";
const png = (b: Buffer) => uploadImage(`data:image/png;base64,${b.toString("base64")}`);
const jpegPreview = async (sheet: Buffer) => uploadImage(`data:image/jpeg;base64,${(await sharp(sheet).flatten({ background: "#ffffff" }).resize({ width: 1000 }).jpeg({ quality: 88 }).toBuffer()).toString("base64")}`);

/**
 * The party sheet (the default): title logo of the names, two decor stickers, 12 stickers, the tag,
 * the themed trim. The title + decor art is drawn once per title/theme/decor and kept on the project.
 */
async function composeParty(p: DsProject, withItems: boolean) {
  const gens = (await gensById(p.picks)).filter((g) => g.url);
  if (!gens.length) throw new Error("Pick some stickers first");
  const theme = partyTheme(p.opts.theme);
  const title = (p.opts.title ?? defaultTitle(p.name)).trim() || null;
  const titleKey = titleArtKey(title ?? "", theme);
  const decorKey = decorArtKey(decorIdeas(theme, p.opts.decor), theme);
  // the art: reuse what's kept for this title/theme and these decor ideas, draw what's missing
  const kept: DsArt = {
    titleKey, decorKey,
    title: p.art?.titleKey === titleKey ? p.art.title : null,
    decor: p.art?.decorKey === decorKey ? p.art.decor : [null, null],
  };
  const need = { title: !!title && !kept.title, decor: [!kept.decor[0], !kept.decor[1]] as [boolean, boolean] };
  const warnings: string[] = [];
  if (need.title || need.decor.some(Boolean)) {
    if (!artOn()) warnings.push("No image key: the sheet has no title or decor art");
    else {
      const drawn = await drawPartyArt({ title, theme, decorText: p.opts.decor, need });
      const [t, d0, d1] = await Promise.all([drawn.title ? png(drawn.title) : null, drawn.decor[0] ? png(drawn.decor[0]) : null, drawn.decor[1] ? png(drawn.decor[1]) : null]);
      const next: DsArt = { titleKey, decorKey, title: t ?? kept.title, decor: [d0 ?? kept.decor[0], d1 ?? kept.decor[1]] };
      if ((title && !next.title) || next.decor.some((d) => !d)) warnings.push("Some of the title/decor art didn't draw; making the sheet again retries it");
      await setProjectArt(p.id, next);
      Object.assign(kept, next);
    }
  }
  const load = (u: string | null) => (u ? loadImageBuffer(u) : Promise.resolve(null));
  const [stickers, titleArt, decorArt] = await Promise.all([
    Promise.all(gens.map((g) => loadImageBuffer(g.url!))),
    title ? load(kept.title) : Promise.resolve(null),
    Promise.all(kept.decor.map(load)),
  ]);
  const sheet = await composePartySheet({ stickers, theme, art: { title: titleArt, decor: decorArt } });
  const sheetUrl = await jpegPreview(sheet.sheetPng);
  let items: QueueItem[] | null = null;
  let frame: string | null = null;
  if (withItems) {
    // each distinct piece uploaded once (a repeated sticker is the same buffer)
    const urlOf = new Map<Buffer, Promise<string>>();
    const urlFor = (b: Buffer) => urlOf.get(b) ?? (urlOf.set(b, png(b)), urlOf.get(b)!);
    [frame, items] = await Promise.all([png(sheet.framePng), Promise.all(sheet.pieces.map(async (pc, i) => ({ ...sheet.items[i], url: await urlFor(pc.png) })))]);
  }
  await setProjectSheet(p.id, sheetUrl, items, withItems, frame);
  return { sheetUrl, layout: "party", warnings };
}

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
  if (isParty(p.layout)) return composeParty(p, withItems);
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
 *  deleteGuest {guestId, confirm?}: delete a guest, their pages and their image files for good (files someone else's page or
 *    a print uses stay); without confirm: true it only counts. {retryFiles: true}: try files again that storage refused
 *  relayoutSheet {sheetId}: re-lay a guest's party-template sheet with the current layout (art kept)
 *  hideSheet {sheetId, hidden?=true}: hide/show a guest's sheet on their page
 *  giveToGuest {projectId, to (their /me link or order id), label?} → {sheetId, created, url}: the sheet on their page, to order
 *  lookup {people?: query} | {sheets: {person?, query?, event?, limit?}} | {sheet: id}: the MCP owner look-ups (owner-search), for the studio
 *  redrawArt {projectId}: forget the party sheet's title + decor art so the next preview draws it fresh
 */
export async function POST(req: NextRequest) {
  if (!designOn()) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (!designAuthorized(b.k)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const pid = Number(b.projectId) || 0;
  try {
    switch (b.action) {
      case "diagGuest": {
        // owner-only, read-only: everything tied to one guest (or a name/email pattern) since a date
        const sql = getDb();
        const ids = Array.isArray(b.ids) ? (b.ids as unknown[]).map(String).slice(0, 20) : [];
        const orders = Array.isArray(b.orders) ? (b.orders as unknown[]).map(String).slice(0, 20) : [];
        const since = typeof b.since === "string" ? b.since : "2026-12-19T00:00:00Z";
        const pat = typeof b.like === "string" ? `%${b.like}%` : "%__none__%";
        const guests = await sql`SELECT id, email, name, created_at, updated_at FROM event_guests WHERE id = ANY(${ids}) OR email ILIKE ${pat} OR name ILIKE ${pat}`;
        const creations = await sql`SELECT order_id, guest_id, event, photo_url, sticker_url, jsonb_array_length(sheets) AS sheets, created_at FROM guest_creations
          WHERE guest_id = ANY(${ids}) OR order_id = ANY(${orders}) OR (created_at >= ${since} AND event = 'web') ORDER BY created_at`;
        const sheets = await sql`SELECT id, guest_id, order_id, look, label, photo_url, hero IS NOT NULL AS has_hero, sheet_url IS NOT NULL AS has_sheet, hidden, active, group_id, project_id, created_at
          FROM studio_sheets WHERE guest_id = ANY(${ids}) OR order_id = ANY(${orders}) OR created_at >= ${since} ORDER BY created_at`;
        const photos = await sql`SELECT guest_id, url, created_at FROM studio_guest_photos WHERE guest_id = ANY(${ids}) OR created_at >= ${since} ORDER BY created_at`;
        const chats = await sql`SELECT id, owner_id, order_id, jsonb_array_length(ui) AS msgs, created_at, updated_at FROM design_chats WHERE owner_id = ANY(${ids}) OR order_id = ANY(${orders}) OR created_at >= ${since} ORDER BY created_at`.catch(() => []);
        return NextResponse.json({ guests, creations, sheets, photos, chats });
      }
      case "removeGuestPhoto": {
        // owner-only: take a photo off a guest's page (e.g. someone else's selfie taken while logged in as them)
        const gid = String(b.guestId || ""), url = String(b.url || "");
        if (!gid || !url) return NextResponse.json({ error: "guestId and url" }, { status: 400 });
        const r = await getDb()`DELETE FROM studio_guest_photos WHERE guest_id = ${gid} AND url = ${url} RETURNING url`;
        return NextResponse.json({ removed: r.length });
      }
      case "deleteGuest": {
        // delete a guest for good, files included; without confirm: true it only says what would go
        const { deleteGuest, retryFiles } = await import("@/lib/guest-delete");
        const { guestStore } = await import("@/lib/guest-delete-store");
        if (b.retryFiles === true) return NextResponse.json({ files: await retryFiles(guestStore()) });
        if (typeof b.guestId !== "string" || !b.guestId) return NextResponse.json({ error: "guestId" }, { status: 400 });
        const r = await deleteGuest(b.guestId, guestStore(), b.confirm === true);
        return NextResponse.json(r, { status: r.found ? 200 : 404 });
      }
      case "concept": {
        // what a new sheet of this photo would look like (trim, lettering, corners, poses); draws and saves nothing
        const t0 = Date.now();
        const c = await conceptFromPhoto(String(b.photoUrl), ["gpt-4.1-mini", "gpt-4.1", "gpt-4o"].includes(String(b.model)) ? String(b.model) : undefined);
        return NextResponse.json({ ms: Date.now() - t0, concept: c });
      }
      case "lookup": {
        if (typeof b.people === "string") return NextResponse.json({ people: await findPeople(b.people) });
        if (b.sheets && typeof b.sheets === "object") return NextResponse.json({ sheets: await listSheets(b.sheets as Parameters<typeof listSheets>[0]) });
        if (typeof b.sheet === "string") return NextResponse.json({ sheet: await getSheet(b.sheet) });
        return NextResponse.json({ error: "people, sheets or sheet" }, { status: 400 });
      }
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
          ...(b.opts && typeof b.opts === "object" ? { opts: cleanOpts(b.opts as Record<string, unknown>) } : {}),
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
      case "redrawArt":
        await setProjectArt(pid, null);
        return NextResponse.json({ ok: true });
      case "preview":
        return NextResponse.json(await compose(pid, false));
      case "finalize":
        return NextResponse.json(await compose(pid, true));
      case "print": {
        const p = await getProject(pid);
        if (!p?.final || !p.items?.length) return NextResponse.json({ error: "Finalize the sheet first" }, { status: 400 });
        const copies = Math.max(1, Math.min(10, Math.floor(Number(b.copies) || 1)));
        const plain = Array.from({ length: copies }, (_, s) => (p.items as QueueItem[]).map((it) => ({ ...it, sheet: s }))).flat();
        // the QR on the backing: the page it's on (or the claim link if it was sent to someone)
        const items = await withQr(plain, await qrTargetForProject(pid).catch(() => null));
        await enqueue({ id: `studio-${pid}-${Date.now().toString(36)}`, boothId: "studio", productId: Array(copies).fill("pose").join("+"), checkoutId: null, verified: true, kitUrl: "", guideUrl: null, guides: [], items, frame: p.frame });
        await markPrinted(pid, copies);
        return NextResponse.json({ ok: true, copies });
      }
      case "invite":
        // the friend's link for this finished sheet (same link every time; refreshes the sheet, video and free code)
        return NextResponse.json(await makeInvite({ projectId: pid, name: String(b.name ?? ""), from: typeof b.from === "string" ? b.from : null, free: !!b.free, videoUrl: typeof b.videoUrl === "string" ? b.videoUrl : null }));
      case "forgetArt": {
        // drop cached party-sheet art by key (e.g. "decor|classic|a glossy pink star with little sparkles")
        const keys = (Array.isArray(b.keys) ? b.keys : []).map(String).slice(0, 20);
        const { forgetArt } = await import("@/lib/me-account");
        return NextResponse.json({ forgot: await Promise.all(keys.map(async (key) => ({ key, was: await forgetArt(key) }))) });
      }
      case "relayoutSheet": {
        // lay a guest's party-template sheet out again with the current layout (no art is redrawn)
        const url = await finishPartySheet(Number(b.sheetId), undefined, true);
        return NextResponse.json({ ok: !!url, sheetUrl: url });
      }
      case "printSheet": {
        // print a guest page sheet exactly as laid out (its active version, edits included), with its trim
        const sh = await sheetById(Number(b.sheetId));
        const raw = (sh?.items ?? []) as QueueItem[];
        if (!sh || !raw.length) return NextResponse.json({ error: "That sheet has no layout yet" }, { status: 400 });
        const copies = Math.max(1, Math.min(10, Math.floor(Number(b.copies) || 1)));
        const one = raw.map(({ n, url, x, y, w, h, brand }) => ({ n, url, x, y, w, h, ...(brand ? { brand: true } : {}) }));
        const plain = Array.from({ length: copies }, (_, s) => one.map((it) => ({ ...it, sheet: s }))).flat();
        const items = await withQr(plain, (await shareUrlForSheet(sh.id).catch(() => null)) ?? (sh.orderId ? pageUrl(sh.orderId) : null));
        const frame = (await sheetExtras(sh.id).catch(() => null))?.frame ?? null;
        await enqueue({ id: `sheet-${sh.id}-${Date.now().toString(36)}`, boothId: "studio", productId: Array(copies).fill("pose").join("+"), checkoutId: null, verified: true, kitUrl: "", guideUrl: null, guides: [], items, frame });
        if (sh.projectId) await markPrinted(sh.projectId, copies);
        return NextResponse.json({ ok: true, copies, frame: !!frame });
      }
      case "qrOnSheets":
        // the QR printed on sheets' backing: { on: false } turns it off, { on: true } back on; no "on" just reports
        if (typeof b.on === "boolean") await setQrOn(b.on);
        return NextResponse.json({ ok: true, on: await qrOn() });
      case "migrateImages":
        // move images still kept in Postgres to R2, a batch at a time (call again until left is 0)
        return NextResponse.json(await migrateToR2(Number(b.limit) || 25));
      case "hideSheet":
        // hide a guest's sheet from their page (hidden: false shows it again)
        await setSheetHidden(Number(b.sheetId), b.hidden !== false);
        return NextResponse.json({ ok: true });
      case "giveToGuest":
        // put this finished sheet on someone's existing page (their /me link or booth order id)
        return NextResponse.json(await giveToGuest({ projectId: pid, to: String(b.to ?? ""), label: typeof b.label === "string" ? b.label : null }));
      case "inviteInfo": {
        const g = await giftForProject(pid);
        if (!g) return NextResponse.json({ invite: null });
        const url = await friendlyPageUrl(g.orderId, g.name);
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

/** Only the known party-sheet / drawing settings, trimmed. */
function cleanOpts(o: Record<string, unknown>): DsOpts {
  const out: DsOpts = {};
  if (typeof o.title === "string") out.title = o.title.replace(/\s+/g, " ").slice(0, 40);
  if (typeof o.theme === "string" && PARTY_THEMES.some((t) => t.id === o.theme)) out.theme = o.theme;
  if (typeof o.decor === "string") out.decor = o.decor.slice(0, 200);
  if (typeof o.samePerson === "boolean") out.samePerson = o.samePerson;
  return out;
}
