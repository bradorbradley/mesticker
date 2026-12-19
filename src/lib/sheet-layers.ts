/**
 * A finished sheet as layers the guest page can animate: its trim (a full-sheet PNG) and each
 * piece (title, decor, stickers, tag) where it sits, in inches on the 3.9×6.7" sheet.
 * Client-safe.
 */

export interface SheetPiece { url: string; x: number; y: number; w: number; h: number; brand?: boolean }
export interface SheetLayers { frame: string; pieces: SheetPiece[] }

/** null when the layout can't be drawn piece by piece (no trim, or pieces without a position). */
export function sheetLayers(frame: string | null | undefined, items: unknown[] | null | undefined): SheetLayers | null {
  if (!frame || !Array.isArray(items) || !items.length) return null;
  const pieces: SheetPiece[] = [];
  for (const raw of items as Record<string, unknown>[]) {
    const { url, x, y, w, h } = raw ?? {};
    if (typeof url !== "string" || [x, y, w, h].some((v) => typeof v !== "number")) return null;
    pieces.push({ url, x: x as number, y: y as number, w: w as number, h: h as number, ...(raw.brand ? { brand: true } : {}) });
  }
  return { frame, pieces };
}
