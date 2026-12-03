import { getDb, dbOn } from "@/lib/db";
import { NO_ALIGN, normalizeAlign } from "../../hardware/station/pixcut/align.mjs";

/**
 * The PixCut S1's cut alignment, set from /booth/admin after reading the alignment test sheet
 * (hardware/station/pixcut/calibration.mjs). Every print job's cut is moved by it.
 *
 *   downMm  > 0: the cut was landing that many mm LOW on the sheet (< 0: high)
 *   rightMm > 0: the cut was landing that many mm to the RIGHT (< 0: left)
 *
 * One row in Neon; in memory without DATABASE_URL (local dev).
 */
export interface PrinterAlign {
  downMm: number;
  rightMm: number;
  /** the reading at the bottom of the sheet, when the cut drifts down the sheet (downMm is then the top's) */
  downBottomMm?: number;
  updatedAt: string | null;
}

const ZERO: PrinterAlign = { ...NO_ALIGN, updatedAt: null };
const g = globalThis as { __printerAlign?: PrinterAlign };

let ready: Promise<unknown> | null = null;
function ensureTable() {
  ready ??= getDb()`CREATE TABLE IF NOT EXISTS booth_printer (id INT PRIMARY KEY, down_mm REAL NOT NULL DEFAULT 0, right_mm REAL NOT NULL DEFAULT 0, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`.catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

/** Read only: until a correction is first saved there's no table, which means no correction. */
export async function getPrinterAlign(): Promise<PrinterAlign> {
  if (!dbOn()) return g.__printerAlign ?? ZERO;
  let rows: Record<string, unknown>[];
  try {
    rows = await getDb()`SELECT * FROM booth_printer WHERE id = 1`;
  } catch (e) {
    const noTable = (e as { code?: string })?.code === "42P01" || /booth_printer.*does not exist/i.test(String((e as Error)?.message));
    if (noTable) return ZERO;
    throw e;
  }
  if (!rows.length) return ZERO;
  return { ...normalizeAlign({ downMm: rows[0].down_mm, rightMm: rows[0].right_mm, downBottomMm: rows[0].down_bottom_mm }), updatedAt: new Date(rows[0].updated_at as string).toISOString() };
}

export async function setPrinterAlign(input: { downMm: unknown; rightMm: unknown; downBottomMm?: unknown }): Promise<PrinterAlign> {
  const a = normalizeAlign(input) as { downMm: number; rightMm: number; downBottomMm?: number };
  if (!dbOn()) return (g.__printerAlign = { ...a, updatedAt: new Date().toISOString() });
  await ensureTable();
  await getDb()`ALTER TABLE booth_printer ADD COLUMN IF NOT EXISTS down_bottom_mm REAL`;
  await getDb()`INSERT INTO booth_printer (id, down_mm, right_mm, down_bottom_mm, updated_at) VALUES (1, ${a.downMm}, ${a.rightMm}, ${a.downBottomMm ?? null}, NOW()) ON CONFLICT (id) DO UPDATE SET down_mm = EXCLUDED.down_mm, right_mm = EXCLUDED.right_mm, down_bottom_mm = EXCLUDED.down_bottom_mm, updated_at = NOW()`;
  return getPrinterAlign();
}

/** A settings hiccup must never stop a print: on error, cut with no correction (and say so). */
export const printerAlignOrZero = () =>
  getPrinterAlign().then(
    (a) => ({ align: a, warning: null as string | null }),
    (e) => ({ align: ZERO, warning: `couldn't read the cut alignment (${e instanceof Error ? e.message : e}), cut without it` })
  );
