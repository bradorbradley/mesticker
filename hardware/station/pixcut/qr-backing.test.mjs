// node --experimental-strip-types --test hardware/station/pixcut/qr-backing.test.mjs
// The sheet's QR is printed on the backing (no cut line) and still scans at print size.
import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import QRCode from "qrcode";
import jsQR from "jsqr";
import { buildSheet } from "./sheet.mjs";
import { SHEET } from "./protocol.mjs";

const TEXT = "HTTPS://MESTICKER.FUN/Q/ABCDEFG";
const blob = (w, h, hue) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="40" fill="#fff"/><circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) / 3}" fill="hsl(${hue},70%,50%)"/><rect x="${w / 3}" y="${h / 6}" width="${w / 6}" height="${h / 2}" fill="hsl(${hue + 90},70%,30%)"/></svg>`)).png().toBuffer();

async function decode(jpeg, box) {
  // the printer's raster is the sheet padded by SHEET.padX/padY; the printable area starts 0.05"/0.15" in
  const left = SHEET.padX + Math.round((0.05 + box.x) * 300), top = SHEET.padY + Math.round((0.15 + box.y) * 300);
  const { data, info } = await sharp(jpeg).extract({ left: left - 20, top: top - 20, width: Math.round(box.w * 300) + 40, height: Math.round(box.h * 300) + 40 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), info.width, info.height);
}

for (const side of [138, 110]) {
  test(`a ${side}px (${(side / 300).toFixed(2)}") QR on the backing scans and gets no cut line`, async () => {
    const qr = await QRCode.toBuffer(TEXT, { errorCorrectionLevel: "M", version: 2, margin: 1, scale: 12, type: "png", color: { dark: "#1E1B2E", light: "#FFFFFF" } });
    const placements = [];
    for (let i = 0; i < 6; i++) placements.push({ n: i + 1, file: await blob(300, 300, i * 50), x: 0.2 + (i % 3) * 1.2, y: 0.4 + Math.floor(i / 3) * 1.3, w: 1, h: 1 });
    const box = { x: 2.6, y: 6.2, w: side / 300, h: side / 300 };
    placements.push({ n: 99, file: qr, ...box, backing: true });
    const built = await buildSheet({ sheet: 1, design: null, placements }, { needGuide: false });
    assert.equal(built.qc.ok, true, built.qc.issues.join("; "));
    assert.equal(built.qc.stats.cutLines, 6, "the QR must not get a cut line");
    const found = await decode(built.jpeg, box);
    assert.ok(found, "QR didn't decode from the print image");
    assert.equal(found.data, TEXT);
  });
}
