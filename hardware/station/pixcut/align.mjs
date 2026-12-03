/**
 * Cut alignment: line the PixCut S1's knife up with what it printed.
 *
 * The printer prints, then pulls the sheet back in to cut it, and where the sheet sits for the
 * cut is a little off on every machine (StixCut and the Liene app ship a calibration step for
 * this). We measure it once with the alignment test sheet (calibration.mjs) and move every
 * cut path by the opposite amount before it is sent.
 *
 * `align` is where the cut LANDS relative to the print, as read off the test sheet:
 *   downMm  > 0: the cut lands that many mm lower on the sheet than the print (< 0: higher)
 *   rightMm > 0: the cut lands that many mm further right (< 0: further left)
 *   downBottomMm (optional): the same reading taken at the BOTTOM of the sheet, when the cut
 *     drifts down the sheet (the knife's feed runs a touch longer than the print's). `downMm` is
 *     then the reading at the top, and the correction is graded between the two.
 */
import { encodePlt } from "./vendor/pixcut-trace/plt.ts";
import { UNITS_PER_MM } from "./vendor/pixcut-trace/units.ts";

export const MAX_ALIGN_MM = 5;
export const NO_ALIGN = Object.freeze({ downMm: 0, rightMm: 0 });

// last unit the stock generator ever emits on a 1200x2100 grid (see transform.ts pathToUnits clip)
const MAX_X = 4061;
const MAX_Y = 7109;

const clampMm = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.max(-MAX_ALIGN_MM, Math.min(MAX_ALIGN_MM, n)) * 10) / 10;
};

/** Any input → { downMm, rightMm }, each within ±5 mm, to 0.1 mm. */
export function normalizeAlign(a) {
  const out = { downMm: clampMm(a?.downMm), rightMm: clampMm(a?.rightMm) };
  const bottom = a?.downBottomMm;
  if (bottom != null && Number.isFinite(Number(bottom)) && clampMm(bottom) !== out.downMm) out.downBottomMm = clampMm(bottom);
  return out;
}

export const isAligned = (a) => !a || (clampMm(a.downMm) === 0 && clampMm(a.rightMm) === 0 && !clampMm(a.downBottomMm ?? 0));

/**
 * Move cut paths (in cut units, from generateCutPath's `document.paths`) to undo `align`.
 * Cut units: x runs left→right across the sheet; y runs along the feed, bottom of the
 * picture = 0, so moving the cut up the picture means a bigger y.
 */
export function alignPaths(paths, align) {
  const { downMm, rightMm, downBottomMm = downMm } = normalizeAlign(align);
  const dx = -Math.round(rightMm * UNITS_PER_MM); // landed right → move left
  if (!dx && !downMm && !downBottomMm) return paths;
  // landed low → move up the picture; graded from the top's reading (y = MAX_Y) to the bottom's (y = 0)
  const dy = (y) => Math.round((downBottomMm + (downMm - downBottomMm) * (y / MAX_Y)) * UNITS_PER_MM);
  const cx = (v) => Math.max(0, Math.min(MAX_X, v));
  const cy = (v) => Math.max(0, Math.min(MAX_Y, v));
  return paths.map((path) => path.map((p) => ({ x: cx(p.x + dx), y: cy(p.y + dy(p.y)) })));
}

/** PLT text for `document` (generateCutPath's) with the alignment correction applied. */
export function alignedPlt(document, align) {
  return encodePlt({
    version: document.version,
    knifePressure: document.knifePressure,
    paths: alignPaths(document.paths, align),
    park: document.park ?? null,
  });
}
