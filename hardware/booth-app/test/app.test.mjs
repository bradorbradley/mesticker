/**
 * The real app in Electron, on a pretend screen, with a pretend site, printer and robot.
 *   npm run test:app        (SHOTS=<folder> also saves pictures)
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { ask, pipeFor } from "../src/link.mjs";
import { KEY, pretendSite } from "./site.mjs";

const require = createRequire(import.meta.url);
const { _electron } = require(process.env.PLAYWRIGHT || "playwright");
const ROOT = join(import.meta.dirname, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 20_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
    const v = await Promise.resolve().then(fn).catch(() => null);
    if (v) return v;
  }
  throw new Error(`never happened: ${what}`);
};
const freePort = () => new Promise((r) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => r(port)); }); });

const dir = mkdtempSync(join(tmpdir(), "booth-")), home = mkdtempSync(join(tmpdir(), "home-"));
let site, port, app, env;
const shot = async (page, name) => {
  if (!process.env.SHOTS) return;
  mkdirSync(process.env.SHOTS, { recursive: true });
  await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) });
};
const launch = () => _electron.launch({ executablePath: require("electron"), args: [ROOT], env, cwd: ROOT });
const page = (part) => until(`window ${part}`, () => app.windows().find((w) => w.url().includes(part)));
const booth = () => page(`${site.url}/booth`);
const owner = () => page("owner.html");
const pin = async (w, digits) => {
  for (const d of digits) await w.getByRole("button", { name: d, exact: true }).click();
  await w.getByRole("button", { name: "OK" }).click();
};
const holdLogo = async (w, ms = 3300) => {
  await w.mouse.move(60, 40);
  await w.mouse.down();
  await sleep(ms);
  await w.mouse.up().catch(() => {});
};
const settings = () => JSON.parse(readFileSync(join(dir, "settings.json"), "utf8"));
const token = () => Buffer.from(settings().token, "base64"); // sealed; only used through the app

before(async () => {
  site = await pretendSite();
  port = await freePort();
  // the old station's settings file, to be taken over
  mkdirSync(join(home, ".mesticker-station"), { recursive: true });
  const { writeFileSync } = await import("node:fs");
  writeFileSync(join(home, ".mesticker-station", "env"), `MCP_SECRET=${KEY}\nSTATION_PORT=${port}\nSTATION_DIR=${home}\nBUTTON_TYPE=switchbot\nBUTTON_ADDRESS=AA:BB:CC:DD:EE:FF\nINCLUDE_UNVERIFIED=1\n`);
  env = {
    ...process.env, HOME: home, ELECTRON_DISABLE_SANDBOX: "1", no_proxy: "127.0.0.1", NO_PROXY: "127.0.0.1",
    BOOTH_APP_DATA: dir, BOOTH_APP_SITE: site.url, BOOTH_APP_FAKE_CAMERA: "1", BOOTH_APP_PRETEND: join(import.meta.dirname, "pretend.mjs"), PRETEND_STAGE_MS: "150",
    BOOTH_APP_SPEEDS: JSON.stringify({ tick: 1000, beats: 8, grace: 20, quit: 300 }),
  };
  app = await launch();
});
after(async () => {
  await app?.close().catch(() => {});
  try {
    execFileSync(require("electron"), [ROOT, "--stop-all"], { env, timeout: 40_000, stdio: "ignore" });
  } catch {}
  site.close();
});

test("first run: PIN, key from the old file, printer, robot, speed test, then the booth", async () => {
  const w = await owner();
  await w.getByText("Pick an owner PIN").waitFor();
  await pin(w, "1234");
  await w.getByText("Same PIN again").waitFor();
  await pin(w, "1234");
  await w.getByText("Too easy to guess").first().waitFor();
  await shot(w, "1-first-pin");
  await pin(w, "4827");
  await pin(w, "4827");
  await w.getByText("Set up this laptop").waitFor();
  await shot(w, "2-setup-start");
  assert.equal(await w.locator("#open").isDisabled(), true);
  await w.locator("#key").fill("wrong-key-000");
  await w.getByRole("button", { name: "Save" }).first().click();
  await w.getByText("doesn't know that key").waitFor();
  await w.getByRole("button", { name: "Use the key already" }).click();
  await w.getByText("Found, and it answers").waitFor();
  assert.ok(!readFileSync(join(dir, "settings.json"), "utf8").includes(KEY));
  await w.getByRole("button", { name: "Test it (off and on" }).click();
  await w.getByText("The printer is back on").first().waitFor({ timeout: 20_000 });
  await w.getByRole("button", { name: "Start the speed test" }).click();
  await shot(w, "3-speed-test-asks");
  await w.getByRole("button", { name: "Tray is out" }).click();
  await w.getByRole("button", { name: "Use 10 ms" }).click({ timeout: 60_000 });
  await w.getByText("Sending speed now: 10 ms").waitFor();
  await shot(w, "4-setup-done");
  await w.getByRole("button", { name: "Print 18 test sheets" }).click();
  assert.equal(await w.locator("#ask-yes").isDisabled(), true, "needs the words");
  await w.locator("#ask-word").fill("PRINT 18");
  assert.equal(await w.locator("#ask-yes").isDisabled(), false);
  await w.getByRole("button", { name: "Cancel" }).click();
  assert.equal(await w.locator(".pay button").first().getAttribute("aria-pressed"), "true", "guests pay unless switched");
  await w.locator("#open").click();
  await booth();
  await until("setup window gone", () => !app.windows().some((x) => x.url().includes("owner.html")));
});

test("guests: the camera works, the microphone doesn't, and there's no way out", async () => {
  const w = await booth();
  assert.match(w.url(), /\/booth\?kiosk=1&app=1$/);
  assert.equal(await w.evaluate(() => window.cam), "ok");
  assert.equal(await w.evaluate(() => window.mic()), "NotAllowedError");
  assert.equal(await w.evaluate(() => typeof window.require + typeof window.booth + typeof window.process), "undefinedundefinedundefined");
  await shot(w, "5-booth-pretend-page");
  for (const id of ["#away", "#admin"]) {
    await w.evaluate((x) => document.querySelector(x).click(), id);
    await sleep(400);
    assert.match(w.url(), /\/booth\?/);
  }
  assert.equal(await w.evaluate(() => window.open("https://example.com")), null);
  await w.evaluate(() => history.pushState({}, "", "/booth/admin"));
  await until("back to the start", () => /\/booth\?/.test(w.url()));
  const kiosk = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((b) => [b.isKiosk(), b.isAlwaysOnTop(), b.webContents.isDevToolsOpened()]));
  assert.deepEqual(kiosk, [[true, true, false]]);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await sleep(300);
  assert.equal(app.windows().length, 1, "Alt+F4 does nothing");
  // the station's own page and port give the guest page nothing
  assert.notEqual(await w.evaluate((p) => fetch(`http://127.0.0.1:${p}/pause`, { method: "POST", headers: { "x-station": "1" } }).then((r) => r.status, () => "blocked"), port), 200);
  // a guest's free switch: the site says no
  assert.equal(await w.evaluate(() => fetch("/api/booth/event", { method: "POST", body: '{"free":true}' }).then((r) => r.status)), 401);
});

test("the owner: hold the logo, PIN with limits, then the controls", async () => {
  const g = await booth();
  await holdLogo(g, 1200);
  await sleep(300);
  assert.equal(app.windows().length, 1, "a short press isn't enough");
  await holdLogo(g);
  let w = await owner();
  await w.getByText("Owner PIN").waitFor();
  assert.deepEqual(await w.evaluate(() => window.booth.call("free", true)), { error: "locked", locked: true });
  assert.deepEqual(await w.evaluate(() => window.booth.call("state")), { error: "locked", locked: true });
  await pin(w, "1111");
  await w.getByText("4 tries left").waitFor();
  await shot(w, "6-pin");
  await pin(w, "4827");
  await w.getByText("Your booth").waitFor();
  site.add("order-paid-aaa111");
  site.add("order-unpaid-bbb222", { verified: false, status: "queued" });
  await until("printed", () => site.orders.get("order-paid-aaa111").status === "done", 30_000);
  await w.locator("tr", { hasText: "aaa111" }).waitFor({ timeout: 30_000 });
  await w.getByRole("button", { name: "Reprint" }).waitFor({ timeout: 30_000 });
  await w.getByText("$122").waitFor();
  await shot(w, "7-admin");
  assert.equal(await w.locator("tr", { hasText: "bbb222" }).getByRole("button").count(), 0, "nothing to press on an unpaid order");
  assert.match((await w.evaluate(() => window.booth.call("reprint", "order-unpaid-bbb222"))).error, /never paid/);

  await w.getByRole("button", { name: "Free party" }).click();
  await shot(w, "8-free-party-asks");
  await w.getByRole("button", { name: "Make it free" }).click();
  await until("free", () => site.free);
  await sleep(500);
  assert.equal(site.orders.get("order-unpaid-bbb222").status, "queued", "the unpaid one stays put");
  await w.getByRole("button", { name: "Guests pay" }).click();
  await until("pay again", () => !site.free);

  await w.getByRole("button", { name: "I reloaded paper" }).click();
  await w.getByRole("button", { name: "Restart printer" }).click();
  await w.getByRole("button", { name: "Restart it" }).click();
  await w.getByText("The printer is back on").waitFor({ timeout: 20_000 });
  await w.getByRole("button", { name: "Test print" }).click();
  await w.getByRole("button", { name: "Cancel" }).click();
  await w.getByRole("button", { name: "Test print" }).click();
  await w.getByRole("button", { name: "Print it" }).click();
  await w.getByText(/Test print: 0 of 1/).waitFor();
  await w.getByRole("button", { name: "Back to the booth" }).click().catch(() => {}); // it closes under the click
  await until("closed", () => app.windows().length === 1);
  await holdLogo(g);
  w = await owner();
  await w.getByText("Owner PIN").waitFor();
  await w.getByRole("button", { name: "Back to the booth" }).click().catch(() => {}); // it closes under the click
});

test("no internet: guests see 'back in a minute', and it returns by itself", async () => {
  const g = await booth();
  site.down = true;
  await g.reload().catch(() => {});
  const off = await page("offline.html");
  await off.getByText("Back in a minute!").waitFor();
  await shot(off, "9-no-internet");
  site.down = false;
  await until("back", async () => (await booth()).evaluate(() => document.title === "booth"));
});

test("the page crashes: it comes back. The whole app dies mid-sheet: printing goes on and the app is opened again", async () => {
  const pid = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getOSProcessId());
  process.kill(pid, "SIGKILL");
  await until("a new page process", () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getOSProcessId()).then((p) => p && p !== pid));

  site.add("order-paid-ccc333");
  await until("printing", () => site.orders.get("order-paid-ccc333").status === "printing");
  const before = site.hits.filter((h) => h.startsWith("GET /booth?")).length;
  app.process().kill("SIGKILL");
  await until("printed without the app", () => site.orders.get("order-paid-ccc333").status === "done", 30_000);
  assert.equal(site.orders.get("order-paid-ccc333").attempts, 1);
  await until("the booth is open again", () => site.hits.filter((h) => h.startsWith("GET /booth?")).length > before, 40_000);
  assert.ok(token().length > 10);
});

test("--stop-all (the installer) ends everything", async () => {
  execFileSync(require("electron"), [ROOT, "--stop-all"], { env, timeout: 40_000, stdio: "ignore" });
  await assert.rejects(ask(pipeFor(dir), { do: "hello" }), (e) => e.code === "ENOENT" || e.code === "ECONNREFUSED");
  await assert.rejects(fetch(`http://127.0.0.1:${port}/status`));
  for (const f of ["app.log", "keeper.log", "settings.json"]) assert.ok(!readFileSync(join(dir, f), "utf8").includes(KEY), f);
});
