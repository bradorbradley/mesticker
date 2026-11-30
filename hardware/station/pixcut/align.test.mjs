// node --test hardware/station/pixcut/align.test.mjs   (no printer, no packages needed)
import assert from 'node:assert/strict';
import test from 'node:test';
import { alignPaths, alignedPlt, isAligned, normalizeAlign } from './align.mjs';
import { parsePlt } from './vendor/pixcut-trace/plt.ts';
import { pathToUnits } from './vendor/pixcut-trace/transform.ts';

const W = 1200, H = 2100; // sheet px (300 DPI); the print is this, padded to the 1216x2128 raster at 1:1
const U = 4064 / W; // cut units per sheet px
const back = (p) => ({ x: p.x / U, y: H - 1 - p.y / U }); // cut units -> sheet px

test('at scaleRatio 1 the cut lands on the printed pixels, corners included', () => {
  const box = [{ x: 60, y: 80 }, { x: 1140, y: 80 }, { x: 1140, y: 2020 }, { x: 60, y: 2020 }];
  for (const p of pathToUnits(box, W, H, { scaleRatio: 1 }).map(back)) {
    const near = box.some((b) => Math.abs(b.x - p.x) < 0.5 && Math.abs(b.y - p.y) < 0.5);
    assert.ok(near, `cut point ${JSON.stringify(p)} is off the print`);
  }
});

test('the stock 1.01333 scale pushes edge cuts about a millimetre out (why it is off)', () => {
  const [top] = pathToUnits([{ x: 600, y: 80 }], W, H).map(back); // default scaleRatio
  const mm = (80 - top.y) / (300 / 25.4);
  assert.ok(mm > 0.8 && mm < 1.3, `top cut moved ${mm.toFixed(2)} mm`);
});

test('a cut landing low and to the left is moved up and to the right', () => {
  const [p] = alignPaths([[{ x: 2000, y: 3000 }]], { downMm: 2, rightMm: -0.5 })[0];
  assert.equal(p.x, 2000 + 20); // 0.5 mm * 40 units/mm, to the right
  assert.equal(p.y, 3000 + 80); // up the picture = more units along the feed
  const px = back(p), was = back({ x: 2000, y: 3000 });
  assert.ok(px.y < was.y && px.x > was.x);
});

test('corrections are clamped, rounded and harmless when zero', () => {
  assert.deepEqual(normalizeAlign({ downMm: 9, rightMm: '-1.26' }), { downMm: 5, rightMm: -1.3 });
  assert.deepEqual(normalizeAlign(null), { downMm: 0, rightMm: 0 });
  assert.ok(isAligned({ downMm: 0, rightMm: 0 }) && isAligned(null) && !isAligned({ downMm: 1, rightMm: 0 }));
  const paths = [[{ x: 1, y: 2 }]];
  assert.equal(alignPaths(paths, null), paths);
  const [q] = alignPaths([[{ x: 0, y: 7100 }]], { downMm: 5, rightMm: 5 })[0];
  assert.deepEqual(q, { x: 0, y: 7109 }); // held on the cut canvas
});

test('alignedPlt keeps knife pressure and park, and moves every point', () => {
  const doc = { version: undefined, knifePressure: 42, paths: [[{ x: 100, y: 200 }, { x: 300, y: 200 }]], park: { x: 0, y: 6476 } };
  const out = parsePlt(alignedPlt(doc, { downMm: 1, rightMm: 0 }));
  assert.equal(out.knifePressure, 42);
  assert.deepEqual(out.park, { x: 0, y: 6476 });
  assert.deepEqual(out.paths[0], [{ x: 100, y: 240 }, { x: 300, y: 240 }]);
});
