// node --experimental-strip-types --test tests/r2-path.test.mjs
// A "/" in a storage key must reach R2 as a "/", or the signature is refused (403). fetch is faked.
import { test } from "node:test";
import assert from "node:assert/strict";
Object.assign(process.env, { R2_ACCOUNT_ID: "a".repeat(32), R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s", R2_BUCKET: "b" });
const { r2Get, r2Put } = await import("../src/lib/r2.ts");
const urls = [];
globalThis.fetch = async (u) => (urls.push(new URL(u).pathname), new Response("ok"));
test("keys keep their slash; everything else is still escaped", async () => {
  await r2Put("sys/queue-state.json", Buffer.from("{}"), "application/json");
  await r2Get("sticker-1.png");
  await r2Get("a b.png");
  assert.deepEqual(urls, ["/b/sys/queue-state.json", "/b/sticker-1.png", "/b/a%20b.png"]);
});
