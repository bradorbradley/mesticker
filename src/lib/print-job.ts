/**
 * Queue order → what the PixCut S1 prints: one JPEG and one PLT cut path per sheet.
 *
 * Same builder and checks as the laptop station (hardware/station/pixcut/sheet.mjs),
 * run on the server so a phone or tablet can print without any local software.
 */
import sharp from "sharp";
import type { QueueOrder } from "@/lib/booth-queue";
import { loadImageBuffer } from "@/lib/sheet-render";
import { buildSheet } from "../../hardware/station/pixcut/sheet.mjs";
import { cleanStickerBuffer } from "../../hardware/station/pixcut/clean.mjs";
import { buildCalibrationSheet } from "../../hardware/station/pixcut/calibration.mjs";
import { printerAlignOrZero } from "@/lib/printer-settings";

export interface PrintJob {
  ok: boolean;
  issues: string[];
  warnings: string[];
  /** base64 */
  jpeg?: string;
  plt?: string;
  /** small JPEG data URL: the sheet with its cut lines in pink */
  preview?: string;
  stats?: Record<string, unknown>;
}

export const sheetCount = (order: QueueOrder) => Math.max(order.guides.length, ...order.items.map((it) => (it.sheet ?? 0) + 1), 1);

/** Build sheet `index` (0-based) of an order. `light` = smaller image for Bluetooth. */
export async function buildPrintJob(order: QueueOrder, index: number, light: boolean): Promise<PrintJob> {
  const items = order.items.filter((it) => (it.sheet ?? 0) === index).sort((a, b) => a.n - b.n);
  if (!items.length) return { ok: false, issues: [`order has no sheet ${index + 1}`], warnings: [] };

  const cleaned = new Map<string, Buffer>();
  await Promise.all(
    [...new Set(items.filter((it) => !it.backing).map((it) => it.url))].map(async (url) => {
      const { png } = await cleanStickerBuffer(await loadImageBuffer(url));
      cleaned.set(url, png);
    })
  );
  // the backing pieces (the QR) are printed as they are; one that won't load is just left off
  const backing = new Map<string, Buffer>();
  await Promise.all([...new Set(items.filter((it) => it.backing).map((it) => it.url))].map(async (url) => {
    const b = await loadImageBuffer(url).catch(() => null);
    if (b) backing.set(url, b);
  }));
  const placements = items
    .filter((it) => !it.backing || backing.has(it.url))
    .map((it) => ({ n: it.n, file: it.backing ? backing.get(it.url) : cleaned.get(it.url), x: it.x ?? null, y: it.y ?? null, w: it.w, h: it.h, ...(it.backing ? { backing: true } : {}) }));
  const design = order.productId.split("+")[index] ?? null;
  const frame = order.frame ? await loadImageBuffer(order.frame).catch(() => null) : null;
  const { align, warning } = await printerAlignOrZero();
  const built = await buildSheet({ sheet: index + 1, design, placements }, { light, needGuide: false, frame, align });
  const { qc } = built;
  const warnings = warning ? [...qc.warnings, warning] : qc.warnings;
  if (!built.jpeg || !built.plt || !built.preview) return { ok: false, issues: qc.issues, warnings };
  const preview = await sharp(built.preview).resize({ width: 480 }).jpeg({ quality: 78 }).toBuffer();
  return {
    ok: qc.ok,
    issues: qc.issues,
    warnings,
    jpeg: built.jpeg.toString("base64"),
    plt: built.plt.toString("base64"),
    preview: `data:image/jpeg;base64,${preview.toString("base64")}`,
    stats: qc.stats,
  };
}

/**
 * The cut alignment test sheet (calibration.mjs), cut with the correction currently saved,
 * so printing it again after saving shows whether the correction worked.
 */
export async function buildCalibrationJob(light: boolean): Promise<PrintJob> {
  const { align, warning } = await printerAlignOrZero();
  const built = await buildCalibrationSheet({ align, light });
  const preview = await sharp(built.preview).resize({ width: 480 }).jpeg({ quality: 78 }).toBuffer();
  return {
    ok: true,
    issues: [],
    warnings: warning ? [warning] : [],
    jpeg: built.jpeg.toString("base64"),
    plt: built.plt.toString("base64"),
    preview: `data:image/jpeg;base64,${preview.toString("base64")}`,
    stats: built.stats,
  };
}
