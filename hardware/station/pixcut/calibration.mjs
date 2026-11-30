/**
 * Cut alignment test sheet for the PixCut S1: one sheet that shows where the knife lands
 * relative to the print, in millimetres, so it can be corrected (align.mjs).
 *
 * Five targets (four corners and the middle). Each is a 14 mm square cut, printed with:
 *   - a thin blue outline exactly where the cut should go
 *   - a ruler across the TOP edge: ticks every 0.5 mm, numbered every mm. Peel the square off;
 *     the number where the cut crossed is how many mm LOW the cut lands (minus = high).
 *   - a ruler across the LEFT edge: the number where the cut crossed is how many mm to the
 *     RIGHT the cut lands (minus = left).
 * Red tick = 0 = perfect. If the five targets read the same, one correction fixes the sheet.
 *
 * Built exactly like a sticker sheet (same raster padding, same cut layout and correction),
 * so it tests the real path. No fonts needed: numbers are drawn as strokes.
 */
import sharp from "sharp";
import { encodePlt } from "./vendor/pixcut-trace/plt.ts";
import { pathToUnits } from "./vendor/pixcut-trace/transform.ts";
import { SHEET, MAX_JPEG_BYTES } from "./protocol.mjs";
import { alignPaths, normalizeAlign } from "./align.mjs";
import { CUT, DPI, LIGHT_JPEG_BYTES } from "./sheet.mjs";

const MM = DPI / 25.4; // px per mm
const SIDE_MM = 14; // square cut
const RULE_MM = 4; // ruler reach either side of the edge
/** target centres, inches on the 4×7" sheet */
export const TARGETS = [
  { name: "top left", x: 0.95, y: 1.0 },
  { name: "top right", x: 3.05, y: 1.0 },
  { name: "middle", x: 2.0, y: 3.5 },
  { name: "bottom left", x: 0.95, y: 6.0 },
  { name: "bottom right", x: 3.05, y: 6.0 },
];

// stroke glyphs on a 4×6 grid
const GLYPHS = {
  0: [[[0, 0], [4, 0], [4, 6], [0, 6], [0, 0]]],
  1: [[[1, 1], [2, 0], [2, 6]], [[1, 6], [3, 6]]],
  2: [[[0, 0], [4, 0], [4, 3], [0, 3], [0, 6], [4, 6]]],
  3: [[[0, 0], [4, 0], [4, 6], [0, 6]], [[0, 3], [4, 3]]],
  4: [[[0, 0], [0, 3], [4, 3]], [[4, 0], [4, 6]]],
  "-": [[[0, 3], [2, 3]]],
};
const GLYPH_H = 16; // px tall (~1.4 mm)
const GLYPH_S = GLYPH_H / 6; // px per grid unit
const GLYPH_GAP = 4;
const glyphW = (ch) => (ch === "-" ? 2 : 4) * GLYPH_S; // the minus is narrow so "-3" fits between ticks
const textWidth = (text) => [...String(text)].reduce((w, ch) => w + glyphW(ch) + GLYPH_GAP, 0) - GLYPH_GAP;
const LAST_DIGIT = 2 * GLYPH_S; // half a digit's width

const f = (n) => Math.round(n * 100) / 100;

/** SVG for `text` with its top-left at (x, y). Returns { svg, width }. */
function label(text, x, y, color = "#111") {
  const s = GLYPH_S;
  let pen = x;
  let svg = "";
  for (const ch of String(text)) {
    for (const line of GLYPHS[ch] ?? []) {
      svg += `<polyline points="${line.map(([gx, gy]) => `${f(pen + gx * s)},${f(y + gy * s)}`).join(" ")}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
    }
    pen += glyphW(ch) + GLYPH_GAP;
  }
  return { svg, width: pen - x - GLYPH_GAP };
}

const tickLen = (k) => (k === 0 ? 4.5 : k % 2 === 0 ? 2.6 : 1.4) * MM; // k = half-millimetres
const tickColor = (k) => (k === 0 ? "#e11d48" : "#111");
const tickWidth = (k) => (k === 0 ? 3 : 2);

/** Ruler across a horizontal edge at y = edgeY, centred on x = cx: horizontal ticks stacked down the page. */
function verticalRuler(cx, edgeY) {
  let svg = "";
  const n = RULE_MM * 2;
  for (let k = -n; k <= n; k++) {
    const y = edgeY + (k / 2) * MM;
    const half = tickLen(k) / 2;
    svg += `<line x1="${f(cx - half)}" y1="${f(y)}" x2="${f(cx + half)}" y2="${f(y)}" stroke="${tickColor(k)}" stroke-width="${tickWidth(k)}"/>`;
    if (k % 2 === 0) {
      const mm = k / 2;
      const text = String(mm);
      const odd = Math.abs(mm) % 2 === 1;
      const w = textWidth(text);
      // odd numbers on the left, even on the right, so they never touch
      const lx = odd ? cx - tickLen(2) / 2 - 6 - w : cx + tickLen(2) / 2 + 6;
      svg += label(text, lx, y - GLYPH_H / 2, mm === 0 ? "#e11d48" : "#111").svg;
    }
  }
  return svg;
}

/** Ruler across a vertical edge at x = edgeX, centred on y = cy: vertical ticks along the page. */
function horizontalRuler(edgeX, cy) {
  let svg = "";
  const n = RULE_MM * 2;
  for (let k = -n; k <= n; k++) {
    const x = edgeX + (k / 2) * MM;
    const half = tickLen(k) / 2;
    svg += `<line x1="${f(x)}" y1="${f(cy - half)}" x2="${f(x)}" y2="${f(cy + half)}" stroke="${tickColor(k)}" stroke-width="${tickWidth(k)}"/>`;
    if (k % 2 === 0) {
      const mm = k / 2;
      const text = String(mm);
      const odd = Math.abs(mm) % 2 === 1;
      const w = textWidth(text);
      // odd numbers above, even below; the minus sign hangs left so the digit sits on its tick
      const lx = x - w + LAST_DIGIT;
      const ly = odd ? cy - tickLen(2) / 2 - 6 - GLYPH_H : cy + tickLen(2) / 2 + 6;
      svg += label(text, lx, ly, mm === 0 ? "#e11d48" : "#111").svg;
    }
  }
  return svg;
}

const px = (inches) => inches * DPI;

/** Square of target `t` in sheet px: { x0, y0, x1, y1 }. */
export function squareOf(t) {
  const half = (SIDE_MM * MM) / 2;
  return { x0: px(t.x) - half, y0: px(t.y) - half, x1: px(t.x) + half, y1: px(t.y) + half };
}

/**
 * Build the test sheet. `align` = the correction currently in use, so printing it again after
 * saving shows whether the correction worked (every ruler should then read 0).
 * Returns { jpeg, plt, preview, stats }.
 * @param {{ align?: { downMm?: number, rightMm?: number } | null, light?: boolean }} [opts]
 */
export async function buildCalibrationSheet({ align = null, light = false } = {}) {
  const fix = normalizeAlign(align);
  let marks = "";
  const squares = TARGETS.map(squareOf);
  for (const sq of squares) {
    marks += `<rect x="${f(sq.x0)}" y="${f(sq.y0)}" width="${f(sq.x1 - sq.x0)}" height="${f(sq.y1 - sq.y0)}" fill="#eef4ff" stroke="#2563eb" stroke-width="1.5"/>`;
    marks += verticalRuler((sq.x0 + sq.x1) / 2, sq.y0);
    marks += horizontalRuler(sq.x0, (sq.y0 + sq.y1) / 2);
  }
  // which way is up: an arrow at the top centre
  marks += `<polygon points="${f(SHEET.w / 2)},${f(0.32 * DPI)} ${f(SHEET.w / 2 - 0.1 * DPI)},${f(0.5 * DPI)} ${f(SHEET.w / 2 + 0.1 * DPI)},${f(0.5 * DPI)}" fill="#111"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SHEET.w}" height="${SHEET.h}"><rect width="100%" height="100%" fill="#ffffff"/>${marks}</svg>`;

  // cut: each square, same layout as a sticker cut (1:1, sheet origin), then the correction
  const toUnits = (poly) => pathToUnits(poly, SHEET.w, SHEET.h, { scaleRatio: CUT.scaleRatio });
  const paths = squares.map((sq) => toUnits([
    { x: sq.x0, y: sq.y1 },
    { x: sq.x0, y: sq.y0 },
    { x: sq.x1, y: sq.y0 },
    { x: sq.x1, y: sq.y1 },
    { x: sq.x0, y: sq.y1 },
  ]));
  const plt = encodePlt({ knifePressure: CUT.knifePressure, paths: alignPaths(paths, fix) });

  const flatBuf = await sharp(Buffer.from(svg))
    .flatten({ background: "#ffffff" })
    .extend({ left: SHEET.padX, right: SHEET.padX, top: SHEET.padY, bottom: SHEET.padY, background: "#ffffff" })
    .png()
    .toBuffer();
  const jpeg = await sharp(flatBuf).jpeg({ quality: light ? 84 : 95, chromaSubsampling: "4:4:4" }).toBuffer();
  if (jpeg.length > (light ? LIGHT_JPEG_BYTES : MAX_JPEG_BYTES)) throw new Error(`test sheet image is ${jpeg.length} bytes, too big`);

  const cutSvg = squares.map((sq) => `<rect x="${f(sq.x0)}" y="${f(sq.y0)}" width="${f(sq.x1 - sq.x0)}" height="${f(sq.y1 - sq.y0)}" fill="none" stroke="#ff00aa" stroke-width="3"/>`).join("");
  const preview = await sharp(Buffer.from(svg.replace("</svg>", `${cutSvg}</svg>`))).png().toBuffer();

  return { jpeg, plt: Buffer.from(plt, "latin1"), preview, stats: { targets: TARGETS.length, align: fix, jpegBytes: jpeg.length, pltBytes: plt.length } };
}
