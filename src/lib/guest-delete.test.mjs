// node --experimental-strip-types --test src/lib/guest-delete.test.mjs   (everything here is fake: no database, no storage)
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";

// "@/lib/x" → src/lib/x.ts, so the app's own modules can be loaded
registerHooks({
  resolve(spec, ctx, next) {
    if (!spec.startsWith("@/")) return next(spec, ctx);
    const url = new URL(`../${spec.slice(2)}.ts`, import.meta.url);
    return next(existsSync(url) ? url.href : spec, ctx);
  },
});
const { deleteGuest, fileKey, filesIn, retryFiles } = await import("./guest-delete.ts");

let n = 0;
const file = (kind = "sticker", ext = "png") => `${kind}-mxabc${n}-${String(++n).padStart(12, "0")}.${ext}`;
const url = (id) => `https://mesticker.fun/api/images/${id}`;

/** Tables of { owner, text } rows, a bucket of files, and storage that can fail. */
function fake(rows, bucket, { broken = new Set() } = {}) {
  const f = { rows, bucket: new Set(bucket), waitingList: new Set(), broken, calls: 0 };
  const mine = (s) => (r) => s.owners.includes(r.owner);
  f.store = {
    scope: async (g) => (f.rows.some((r) => r.table === "event_guests" && r.owner === g) ? { owners: [g], orders: [] } : null),
    rows: async (s) => {
      const out = {};
      for (const r of f.rows.filter(mine(s)).filter((r) => !r.keep)) (out[r.table] ??= []).push(r.text);
      return out;
    },
    usedKeys: async (keys, s) => new Set(keys.filter((k) => f.rows.some((r) => (r.keep || !s || !mine(s)(r)) && r.text.includes(k)))),
    deleteRows: async (s, files) => {
      files.forEach((x) => f.waitingList.add(x));
      f.rows = f.rows.filter((r) => r.keep || !mine(s)(r));
      f.afterRows?.();
    },
    waiting: async () => [...f.waitingList],
    settle: async (done) => done.forEach((x) => f.waitingList.delete(x)),
    removeFiles: async (ids) => {
      f.calls++;
      const failed = new Map();
      for (const id of ids) {
        if (f.broken.has(id)) failed.set(id, "R2 delete failed: 503");
        else f.bucket.delete(id);
      }
      return failed;
    },
  };
  return f;
}
const guest = (owner) => ({ table: "event_guests", owner, text: owner });
const row = (table, owner, ...ids) => ({ table, owner, text: JSON.stringify({ urls: ids.map(url) }) });

test("a guest's originals, stickers and sheets go, and nobody else's", async () => {
  const [photo, sticker, sheet, other] = [file("photo", "jpg"), file(), file("keep", "jpg"), file()];
  const f = fake([guest("a"), guest("b"), row("studio_guest_photos", "a", photo), row("studio_sheets", "a", photo, sticker, sheet), row("studio_sheets", "b", other)], [photo, sticker, sheet, other]);
  const r = await deleteGuest("a", f.store, true);
  assert.deepEqual(r.files, { removed: 3, kept: 0, failed: 0 });
  assert.deepEqual([...f.bucket], [other]);
  assert.deepEqual(f.rows.map((x) => x.owner), ["b", "b"]);
});

test("files a friend's copy or a print still uses stay", async () => {
  const [shared, printed, own] = [file(), file(), file()];
  const f = fake([guest("a"), guest("b"), row("studio_sheets", "a", shared, printed, own), row("studio_sheets", "b", shared), { ...row("booth_queue", "a", printed), keep: true }], [shared, printed, own]);
  const r = await deleteGuest("a", f.store, true);
  assert.deepEqual(r.files, { removed: 1, kept: 2, failed: 0 });
  assert.deepEqual([...f.bucket], [shared, printed]);
  assert.equal(f.waitingList.size, 0);
  // the friend leaves too: now the shared one has no other use
  await deleteGuest("b", f.store, true);
  assert.deepEqual([...f.bucket], [printed]);
});

test("a copy handed out while the rows were being deleted keeps its files", async () => {
  const x = file();
  const f = fake([guest("a"), row("studio_sheets", "a", x)], [x]);
  f.afterRows = () => f.rows.push(row("studio_sheets", "b", x));
  assert.deepEqual((await deleteGuest("a", f.store, true)).files, { removed: 0, kept: 1, failed: 0 });
  assert.ok(f.bucket.has(x));
});

test("without confirm nothing changes, and it counts the same", async () => {
  const [shared, own] = [file(), file()];
  const f = fake([guest("a"), row("studio_sheets", "a", shared, own), row("studio_sheets", "b", shared)], [shared, own]);
  const r = await deleteGuest("a", f.store, false);
  assert.equal(r.done, false);
  assert.deepEqual(r.files, { removed: 1, kept: 1, failed: 0 });
  assert.equal(f.rows.length, 3);
  assert.equal(f.bucket.size, 2);
  assert.equal(f.calls, 0);
});

test("a storage error doesn't stop the rest, and a retry finishes the job", async () => {
  const [ok, bad] = [file(), file()];
  const f = fake([guest("a"), row("studio_sheets", "a", ok, bad)], [ok, bad], { broken: new Set([bad]) });
  assert.deepEqual((await deleteGuest("a", f.store, true)).files, { removed: 1, kept: 0, failed: 1 });
  assert.deepEqual([...f.waitingList], [bad]);
  f.broken.clear();
  assert.deepEqual(await retryFiles(f.store), { removed: 1, kept: 0, failed: 0 });
  assert.equal(f.bucket.size + f.waitingList.size, 0);
});

test("storage down altogether: the rows still go and every file waits", async () => {
  const x = file();
  const f = fake([guest("a"), row("studio_sheets", "a", x)], [x]);
  f.store.removeFiles = async () => { throw new Error("offline"); };
  assert.deepEqual((await deleteGuest("a", f.store, true)).files, { removed: 0, kept: 0, failed: 1 });
  assert.deepEqual([...f.waitingList], [x]);
});

test("an unknown guest touches nothing", async () => {
  const f = fake([guest("a")], []);
  assert.deepEqual(await deleteGuest("zz", f.store, true), { found: false });
  assert.equal(f.rows.length, 1);
});

test("only our own stored files are picked out", () => {
  const id = file("photo", "jpg");
  const t = `(1,"{""a"": ""${url(id)}"", ""b"": ""/api/images/${id}?w=320""}",/styles/chibi.webp,/api/images/odd-name.png,https://x1.public.blob.vercel-storage.com/sticker-1.png)`;
  assert.deepEqual(filesIn(t), { ids: [id], skipped: 2 });
  assert.equal(fileKey("odd-name.png"), null);
});

test("storage: the original and its three small copies are deleted, a missing one is fine, a refusal is reported", async () => {
  for (const k of ["FRESH_DATABASE_URL", "DATABASE_URL"]) delete process.env[k];
  Object.assign(process.env, { R2_ACCOUNT_ID: "a".repeat(32), R2_ACCESS_KEY_ID: "fake", R2_SECRET_ACCESS_KEY: "fake", R2_BUCKET: "test" });
  const { removeStored } = await import("./image-store.ts");
  const { r2Delete } = await import("./r2.ts");
  const [good, bad] = [file(), file()];
  const asked = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (u, o) => {
    asked.push(`${o.method} ${new URL(u).pathname}`);
    return new Response(null, { status: String(u).endsWith(bad) ? 503 : String(u).includes("w480-") ? 404 : 204 });
  };
  try {
    const failed = await removeStored([good, bad]);
    assert.deepEqual([...failed.keys()], [bad]);
    assert.deepEqual(asked.filter((a) => a.includes(good)).sort(), ["", "w320-", "w480-", "w800-"].map((p) => `DELETE /test/${p}${good}`).sort());
    // never a request about the bucket itself
    await assert.rejects(r2Delete(""));
    assert.ok(asked.every((a) => a.length > "DELETE /test/".length));
  } finally {
    globalThis.fetch = real;
  }
});
