// The parts around the station: settings, disk, panel, plug, button helper. node --test hardware/station/box/test/
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseEnv } from "../config.mjs";
import { makeLog } from "../main.mjs";
import { startPanel } from "../panel.mjs";
import { makeButton, makePlug } from "../power.mjs";
import { Store } from "../store.mjs";

const tmp = () => mkdtempSync(join(tmpdir(), "station-"));
const serve = (fn) => new Promise((res) => {
  const s = createServer(async (q, r) => {
    let t = "";
    for await (const c of q) t += c;
    const out = fn(JSON.parse(t || "{}"), q);
    r.writeHead(out.code ?? 200).end(JSON.stringify(out.body ?? {}));
  }).listen(0, "127.0.0.1", () => res({ port: s.address().port, close: () => s.close() }));
});

test("settings file: Windows line ends, Notepad's mark, quotes, comments", () => {
  assert.deepEqual(parseEnv('\uFEFFMCP_SECRET="a=b"\r\n# note\r\nPLUG_HOST = 10.0.0.2\r\n\r\n'), { MCP_SECRET: "a=b", PLUG_HOST: "10.0.0.2" });
});

test("log rotates and stays small", () => {
  const d = tmp();
  const log = makeLog(d, 200, 2);
  for (let i = 0; i < 60; i++) log(`line ${i}`);
  assert.ok(existsSync(join(d, "station.log.2")) && !existsSync(join(d, "station.log.3")));
  assert.match(readFileSync(join(d, "station.log"), "utf8"), /line 59/);
});

test("a damaged order file becomes a question, not a crash or a reprint", () => {
  const d = tmp();
  mkdirSync(join(d, "jobs", "x1"), { recursive: true });
  writeFileSync(join(d, "jobs", "x1", "job.json"), "{half");
  const s = new Store(d);
  assert.equal(s.open().length, 0);
  assert.equal(s.unreported()[0].outcome, "failed");
  assert.throws(() => s.accept({ id: "../../etc" }), /folder name/);
});

test("panel: only this computer's own page can press the buttons; one station at a time", async () => {
  const calls = [];
  const station = { view: () => ({ paper: 3 }), reloaded: (w, n) => calls.push([w, n]) };
  const probe = createServer().listen(0, "127.0.0.1");
  await new Promise((r) => probe.once("listening", r));
  const { port } = probe.address();
  await new Promise((r) => probe.close(r));
  const server = await startPanel(station, { port, booth: "b" });
  try {
    const u = `http://127.0.0.1:${port}/`;
    assert.match(await (await fetch(u)).text(), /I reloaded paper/);
    assert.equal((await (await fetch(`${u}status`)).json()).paper, 3);
    assert.equal((await fetch(`${u}reload`, { method: "POST", body: "{}" })).status, 403);
    assert.equal((await fetch(`${u}reload`, { method: "POST", headers: { "x-station": "1" }, body: '{"what":"paper","count":7}' })).status, 200);
    assert.deepEqual(calls, [["paper", 7]]);
    await assert.rejects(startPanel(station, { port, booth: "b" }), { code: "EADDRINUSE" });
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test("Shelly plug: switches off with its own timer back on, checks both ways", async () => {
  let on = true;
  const seen = [];
  const s = await serve(({ method, params }) => {
    seen.push([method, params]);
    if (method === "Switch.Set") {
      on = params.on;
      if (params.toggle_after) setTimeout(() => (on = !params.on), params.toggle_after * 1000);
    }
    return { body: { id: 1, result: method === "Switch.GetStatus" ? { output: on, apower: 4.2 } : { was_on: true } } };
  });
  const plug = makePlug({ type: "shelly", host: `127.0.0.1:${s.port}`, id: 0 });
  assert.deepEqual(await plug.status(), { on: true, watts: 4.2 });
  assert.deepEqual(await plug.cycle(30), { wentOff: true });
  assert.ok(on);
  assert.deepEqual(seen.find(([m]) => m === "Switch.Set")[1], { id: 0, on: false, toggle_after: 0.03 });
  s.close();
  assert.equal(makePlug({ type: "none" }), null);
  assert.throws(() => makePlug({ type: "shelly", host: "" }), /PLUG_HOST/);
});

test("button over HTTP (a servo): hold is passed on, trouble is reported", async () => {
  let hold;
  const s = await serve((b) => ((hold = b.hold), { body: { ok: true, battery: 50 } }));
  const b = makeButton({ type: "http", url: `http://127.0.0.1:${s.port}/press` });
  assert.deepEqual(await b.press(3), { ok: true, error: undefined, battery: 50 });
  assert.equal(hold, 3);
  s.close();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await b.press(0)).ok, false);
});

// switchbot.py with a pretend Bluetooth library in place of bleak
const PY = process.platform === "win32" ? "py" : "python3";
const hasPy = spawnSync(PY, ["--version"]).status === 0;
const FAKE_BLEAK = `
import os, json
MODE = os.environ["BOT"]
class Dev: address = "AA"
class BleakScanner:
    @staticmethod
    async def find_device_by_address(a, timeout=0): return None if MODE == "away" else Dev()
class BleakClient:
    def __init__(self, dev, timeout=0): self.hold = 0
    async def __aenter__(self): return self
    async def __aexit__(self, *a): pass
    async def start_notify(self, uuid, cb): self.cb = cb
    async def write_gatt_char(self, uuid, data, response=False):
        print("wrote", data.hex())
        if data.hex() == "5702": return self.cb(0, bytearray([1, 77, 60, 100, 0, 0, 0, 0, 0, 16 if MODE == "switch" else 0, self.hold]))
        if MODE == "deaf" and data.hex() == "570100": raise OSError("lost")
        self.cb(0, bytearray([1]))
`;
test("SwitchBot helper: hold set on the robot, then one press; range and mode problems in words", { skip: !hasPy && "no Python here" }, () => {
  const d = tmp();
  writeFileSync(join(d, "bleak.py"), FAKE_BLEAK);
  const go = (BOT, hold) => {
    const lines = execFileSync(PY, [join(import.meta.dirname, "..", "switchbot.py"), "press", "--address", "AA", "--hold", String(hold)], { env: { ...process.env, PYTHONPATH: d, PYTHONDONTWRITEBYTECODE: "1", BOT }, encoding: "utf8" }).trim().split(/\r?\n/);
    return { wrote: lines.filter((l) => l.startsWith("wrote")).map((l) => l.slice(6)), r: JSON.parse(lines.at(-1)) };
  };
  assert.deepEqual(go("ok", 3), { wrote: ["5702", "570f0803", "570100"], r: { ok: true, sent: true, battery: 77 } });
  assert.deepEqual(go("ok", 0).wrote, ["5702", "570100"]);
  assert.match(go("away", 0).r.error, /range, or its battery/);
  assert.match(go("switch", 0).r.error, /Press mode/);
  assert.equal(go("switch", 0).wrote.length, 1);
  assert.deepEqual([go("deaf", 0).r.ok, go("deaf", 0).r.sent], [false, true]);
});

test("panel with a token: no page, and nothing without the token", async () => {
  const station = { view: () => ({ paper: 3 }), pause: () => {} };
  const probe = await startPanel(station, { port: 0, token: "secret-token" }).then((s) => s);
  const port = probe.address().port;
  probe.close();
  const server = await startPanel(station, { port, token: "secret-token" });
  const get = (path, headers = {}, method = "GET") => fetch(`http://127.0.0.1:${port}${path}`, { method, headers });
  try {
    assert.equal((await get("/")).status, 403);
    assert.equal((await get("/status")).status, 403);
    assert.equal((await get("/pause", { "x-station": "1" }, "POST")).status, 403);
    assert.equal((await get("/", { "x-station": "secret-token" })).status, 404);
    assert.deepEqual(await (await get("/status", { "x-station": "secret-token" })).json(), { paper: 3 });
    assert.equal((await get("/pause", { "x-station": "secret-token" }, "POST")).status, 200);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
