import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Owner } from "../src/owner.mjs";
import { onlyStation, pinProblem, Settings } from "../src/settings.mjs";
import { KEY, pretendSite } from "./site.mjs";

const vault = { seal: (t) => Buffer.from(t).reverse().toString("base64"), open: (t) => Buffer.from(t, "base64").reverse().toString() };
const fresh = (now) => {
  const file = join(mkdtempSync(join(tmpdir(), "app-")), "settings.json");
  return new Settings(file, vault, now);
};

test("PIN: easy ones refused, only a salted hash on disk", () => {
  for (const bad of ["", "123", "123456789", "12a4", "0000", "1234", "8765"]) assert.ok(pinProblem(bad), bad);
  assert.equal(pinProblem("4827"), null);
  const s = fresh();
  s.setPin("4827");
  assert.ok(!readFileSync(s.file, "utf8").includes("4827"));
  assert.equal(s.try("pin", "4827"), true);
});

test("PIN: 5 misses, then a wait that grows, survives a restart, and even the right PIN waits", () => {
  let t = 1e12;
  const s = fresh(() => t);
  s.setPin("4827");
  for (let i = 0; i < 4; i++) assert.throws(() => s.try("pin", "0001"), /left/);
  assert.throws(() => s.try("pin", "0001"), /Wait 30/);
  const again = new Settings(s.file, vault, () => t);
  assert.throws(() => again.try("pin", "4827"), /Wait 30/);
  t += 31_000;
  assert.throws(() => again.try("pin", "0001"), /Wait 60/);
  t += 61_000;
  assert.equal(again.try("pin", "4827"), true);
  assert.throws(() => again.try("pin", "0001"), /4 tries left/);
});

test("forgot the PIN: only the station key opens it, with the same limit", () => {
  const s = fresh();
  s.setPin("4827");
  assert.throws(() => s.try("key", ""), /Wrong/); // no key saved yet: nothing matches
  s.setSecret("key", KEY);
  assert.throws(() => s.try("key", "nope"), /Wrong/);
  assert.equal(s.try("key", KEY), true);
  assert.ok(!readFileSync(s.file, "utf8").includes(KEY));
});

test("a damaged settings file doesn't stop the app, and a key sealed by someone else reads as none", () => {
  const s = fresh();
  s.setSecret("key", KEY);
  writeFileSync(s.file, "{broken");
  assert.equal(new Settings(s.file, vault).damaged, true);
  assert.equal(new Settings(s.file, vault).secret("key"), null);
  s.vault = { open: () => { throw new Error("no"); } };
  assert.equal(s.secret("key"), null);
});

test("old settings: only the station's own names come along", () => {
  assert.deepEqual(onlyStation({ MCP_SECRET: "x", BUTTON_TYPE: "switchbot", INCLUDE_UNVERIFIED: "1", BOOTH_URL: "http://evil", PYTHON: "py" }), { BUTTON_TYPE: "switchbot" });
});

test("owner: key check, free switch, unpaid orders never reprint, light on the site", async () => {
  const site = await pretendSite();
  try {
    const settings = fresh();
    const o = new Owner({ settings, base: site.url, dir: settings.file, station: join(import.meta.dirname, "..", "..", "station"), python: null });
    await assert.rejects(o.checkKey("wrong-key-000"), /doesn't know/);
    assert.equal(await o.checkKey(KEY), true);
    assert.equal(site.alerts, 0, "checking the key alerts nobody");
    settings.setSecret("key", "wrong-key-000");
    await assert.rejects(o.setFree(true), /Unauthorized/);
    settings.setSecret("key", KEY);
    await o.setFree(true);
    assert.equal(site.free, true);
    site.add("unpaid", { verified: false, status: "failed" });
    site.add("paid", { status: "done" });
    await assert.rejects(o.reprint("unpaid"), /never paid/);
    assert.equal(site.orders.get("unpaid").status, "failed");
    await o.reprint("paid");
    assert.equal(site.orders.get("paid").status, "queued");
    const n = site.hits.length;
    for (let i = 0; i < 20; i++) await o.refresh();
    assert.equal(site.hits.length, n, "at most one look every 10 s");
    assert.equal(site.sales, 1);
    for (const bad of ["/booth/admin", "/me/x", "/booth/../x", "/booth/mail"]) assert.throws(() => o.saveBooth(bad), bad);
    o.saveBooth("https://mesticker.fun/booth/milligan");
    assert.equal(settings.d.booth, "/booth/milligan");
    assert.equal(o.env().MCP_SECRET, KEY);
  } finally {
    site.close();
  }
});
