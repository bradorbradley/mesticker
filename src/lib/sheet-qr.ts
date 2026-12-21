import { randomInt } from "node:crypto";
import sharp from "sharp";
import QRCode from "qrcode";
import { getDb } from "@/lib/db";
import { meKey } from "@/lib/me-link";
import type { QueueItem } from "@/lib/booth-queue";
import { QR_LABEL_MASK } from "@/lib/sheet-qr-label";

/**
 * The QR on a printed sheet: a small code with "scan for your stickers", printed on the backing
 * beside the @mesticker.fun pill (it's not a sticker: no cut line, it stays on the backing paper).
 * It points at a short link (/q/<CODE>) that redirects to the sheet's page, or to the claim link
 * when the sheet was sent to someone. Owner switch: studio action `qrOnSheets { on }`.
 */

const SITE = "https://mesticker.fun";
/** codes: 7 characters, no look-alikes (QR alphanumeric mode keeps it a small version-2 code) */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const QR_CODE_RE = /^[A-Z2-9]{7}$/;
/** what the QR holds: uppercase so it fits the compact alphanumeric mode (next.config sends /Q/ to /q/) */
export const qrText = (code: string) => `HTTPS://MESTICKER.FUN/Q/${code}`;

// the image: [label][QR] (right of the pill) or [QR][label] (left of it); fixed proportions so the layout knows them
const MOD = 12; // px per module
const QR_PX = (25 + 2) * MOD; // version 2, 1-module margin
const LABEL_H = 260;
const LABEL_W = Math.round((244 / 197) * LABEL_H);
const GAP_PX = 24;
export const QR_ASPECT = (QR_PX + GAP_PX + LABEL_W) / QR_PX;
/** sizes on the sheet, in px at 300 dpi (the QR's side) */
const MAX_SIDE = 165;
const MIN_SIDE = 105;

let ready: Promise<void> | null = null;
function ensure() {
  ready ??= (async () => {
    const sql = getDb();
    await sql`CREATE TABLE IF NOT EXISTS qr_links (code TEXT PRIMARY KEY, url TEXT NOT NULL UNIQUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
    await sql`CREATE TABLE IF NOT EXISTS owner_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
  })().catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

/** The short code for a URL (the same URL always gets the same code). */
export async function shortCode(url: string): Promise<string> {
  await ensure();
  const sql = getDb();
  const [had] = await sql`SELECT code FROM qr_links WHERE url = ${url}`;
  if (had) return String(had.code);
  for (let i = 0; i < 5; i++) {
    const code = Array.from({ length: 7 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    const [r] = await sql`INSERT INTO qr_links (code, url) VALUES (${code}, ${url}) ON CONFLICT DO NOTHING RETURNING code`;
    if (r) return code;
    const [again] = await sql`SELECT code FROM qr_links WHERE url = ${url}`;
    if (again) return String(again.code);
  }
  throw new Error("Couldn't make a short link");
}

export async function qrTarget(code: string): Promise<string | null> {
  if (!QR_CODE_RE.test(code)) return null;
  await ensure();
  const [r] = await getDb()`SELECT url FROM qr_links WHERE code = ${code}`;
  return r ? String(r.url) : null;
}

let onCache: { on: boolean; at: number } | null = null;
/** Is the QR printed on sheets? (default on) */
export async function qrOn(): Promise<boolean> {
  if (onCache && Date.now() - onCache.at < 30_000) return onCache.on;
  await ensure();
  const [r] = await getDb()`SELECT value FROM owner_settings WHERE key = 'qr_on'`;
  const on = r?.value !== "0";
  onCache = { on, at: Date.now() };
  return on;
}
export async function setQrOn(on: boolean) {
  await ensure();
  await getDb()`INSERT INTO owner_settings (key, value) VALUES ('qr_on', ${on ? "1" : "0"}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;
  onCache = { on, at: Date.now() };
}

/** The printed piece: QR + label on white, `side` = which side of the pill it sits on. */
export async function qrPng(code: string, side: "l" | "r"): Promise<Buffer> {
  const qr = await QRCode.toBuffer(qrText(code), { errorCorrectionLevel: "M", version: 2, margin: 1, scale: MOD, type: "png", color: { dark: "#1E1B2E", light: "#FFFFFF" } });
  const mask = await sharp(Buffer.from(QR_LABEL_MASK.split(",")[1], "base64")).resize(LABEL_W, LABEL_H, { fit: "fill" }).toBuffer();
  const ink = await sharp({ create: { width: LABEL_W, height: LABEL_H, channels: 3, background: { r: 0x4a, g: 0x45, b: 0x60 } } }).joinChannel(mask).png().toBuffer();
  const W = QR_PX + GAP_PX + LABEL_W;
  const qrLeft = side === "r" ? W - QR_PX : 0;
  const labelLeft = side === "r" ? 0 : QR_PX + GAP_PX;
  return sharp({ create: { width: W, height: QR_PX, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } })
    .composite([
      { input: await sharp(qr).resize(QR_PX, QR_PX, { kernel: "nearest" }).png().toBuffer(), left: qrLeft, top: 0 },
      { input: ink, left: labelLeft, top: Math.round((QR_PX - LABEL_H) / 2) },
    ])
    .png()
    .toBuffer();
}

type Box = { x: number; y: number; w: number; h: number };
const px = (it: QueueItem): Box => ({ x: (it.x ?? 0) * 300, y: (it.y ?? 0) * 300, w: it.w * 300, h: it.h * 300 });

/**
 * Where the QR fits on one sheet: in the bottom band beside the pill (right side first), below every
 * sticker above it, bottom-aligned with the pill. Null when there's no pill or no room.
 */
export function qrSpot(items: QueueItem[]): { side: "l" | "r"; box: Box } | null {
  const tags = items.filter((it) => it.brand && it.y != null);
  if (!tags.length) return null;
  const tag = px(tags.reduce((a, b) => ((b.y ?? 0) > (a.y ?? 0) ? b : a)));
  const others = items.filter((it) => !it.backing && it.y != null && it.x != null).map(px).filter((b) => b.y < tag.y + tag.h - 1 && !(b.x === tag.x && b.y === tag.y));
  const bottom = tag.y + tag.h - 4;
  const regions: { side: "l" | "r"; x0: number; x1: number }[] = [
    { side: "r", x0: tag.x + tag.w + 12, x1: 1112 },
    { side: "l", x0: 58, x1: tag.x - 12 },
  ];
  let best: { side: "l" | "r"; box: Box } | null = null;
  for (const r of regions) {
    if (r.x1 - r.x0 < MIN_SIDE * QR_ASPECT) continue;
    const above = others.filter((b) => b.x < r.x1 && b.x + b.w > r.x0);
    const top = Math.max(0, ...above.map((b) => b.y + b.h)) + 24;
    const side = Math.floor(Math.min(MAX_SIDE, bottom - top, (r.x1 - r.x0) / QR_ASPECT));
    if (side < MIN_SIDE || (best && side <= best.box.h)) continue;
    const w = Math.round(side * QR_ASPECT);
    best = { side: r.side, box: { x: r.side === "r" ? r.x0 : r.x1 - w, y: bottom - side, w, h: side } };
  }
  return best;
}

/**
 * Add the QR (pointing at `target`) to every sheet of a print job that has room for it.
 * Never fails the print: any problem just leaves the QR off.
 */
export async function withQr(items: QueueItem[], target: string | null): Promise<QueueItem[]> {
  if (!target) return items;
  try {
    if (!(await qrOn())) return items;
    const code = await shortCode(target);
    const sheets = [...new Set(items.map((it) => it.sheet ?? 0))];
    const extra: QueueItem[] = [];
    for (const s of sheets) {
      const spot = qrSpot(items.filter((it) => (it.sheet ?? 0) === s));
      if (!spot) continue;
      const i = (v: number) => Math.round((v / 300) * 1000) / 1000;
      extra.push({ n: 99, url: `${SITE}/api/qr/${code}?side=${spot.side}`, x: i(spot.box.x), y: i(spot.box.y), w: i(spot.box.w), h: i(spot.box.h), backing: true, ...(items.some((it) => it.sheet != null) ? { sheet: s } : {}) });
    }
    return [...items, ...extra];
  } catch (e) {
    console.error("[sheet-qr] left the QR off:", e);
    return items;
  }
}

/** A guest page's link (the target for its sheets' QR). */
export const pageUrl = (orderId: string) => `${SITE}/me/${meKey(orderId)}`;
