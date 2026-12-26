// node --experimental-strip-types --test src/lib/trims.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { TRIMS, trimSvg } from "./trims.ts";

const frame = { outer: [20, 60, 160], inner: [255, 110, 20], light: [230, 235, 250], dot: [255, 255, 255] };
for (const trim of TRIMS)
  test(`${trim}: goes all the way round and stays clear of the stickers`, async () => {
    const { data, info } = await sharp(Buffer.from(trimSvg({ frame, trim }))).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height], [1170, 2010]);
    const a = (x, y) => data[(y * info.width + x) * 4 + 3];
    // stickers start 58 px in: nothing of the trim from 54 px on
    for (let y = 54; y < 1956; y += 3) for (let x = 54; x < 1116; x += 3) assert.equal(a(x, y), 0, `${x},${y}`);
    for (let x = 80; x < 1090; x += 10) assert.ok(a(x, 13) > 200 && a(x, 1996) > 200);
    for (let y = 80; y < 1930; y += 10) assert.ok(a(13, y) > 200 && a(1156, y) > 200);
  });
