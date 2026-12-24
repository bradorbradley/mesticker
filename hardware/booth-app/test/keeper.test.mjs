import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { ask, pipeFor } from "../src/link.mjs";
import { KEY, pretendSite } from "./site.mjs";

const SRC = join(import.meta.dirname, "..", "src");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) {
    const v = await Promise.resolve().then(fn).catch(() => null);
    if (v) return v;
  }
  throw new Error(`never happened: ${what}`);
};
const freePort = () => new Promise((r) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => r(port)); }); });
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const speeds = { tick: 100, beats: 8, grace: 8, ping: 3, misses: 3, quit: 100, back: [100, 100, 100], other: 200 };
const ends = [];
after(async () => { for (const f of ends) await f(); });

async function rig(extra = {}) {
  const site = await pretendSite();
  const dir = mkdtempSync(join(tmpdir(), "keeper-")), port = await freePort(), token = "t".repeat(40);
  const env = { MCP_SECRET: KEY, BOOTH_URL: site.url, STATION_DIR: dir, STATION_PORT: String(port), BUTTON_TYPE: "switchbot", BUTTON_ADDRESS: "AA:BB:CC:DD:EE:FF" };
  const start = (more = {}) => {
    const p = spawn(process.execPath, [join(SRC, "keeper.mjs"), "keep"], { stdio: ["pipe", "ignore", "inherit"], env: { ...process.env, PRETEND_STAGE_MS: "60" } });
    p.stdin.end(JSON.stringify({ dir, version: "1", token, env, pretend: join(import.meta.dirname, "pretend.mjs"), speeds, ...extra, ...more }));
    ends.push(async () => { await ask(pipeFor(dir), { do: "stop", now: true, token }).catch(() => {}); if (p.exitCode === null) p.kill("SIGKILL"); });
    return p;
  };
  ends.push(async () => site.close());
  const tell = (m) => ask(pipeFor(dir), { token, ...m });
  const status = () => fetch(`http://127.0.0.1:${port}/status`, { headers: { "x-station": token } }).then((r) => r.json());
  return { site, dir, port, token, env, start, tell, status };
}

test("prints, comes back after a crash without printing twice, and there's only ever one", async () => {
  const x = await rig();
  x.start();
  await until("up", x.status);
  x.site.add("order-a");
  await until("a printed", () => x.site.orders.get("order-a").status === "done");
  assert.equal((await x.status()).printed, 1);

  // a second keeper leaves at once
  const second = x.start();
  assert.equal(await new Promise((r) => second.once("exit", r)), 4);

  // the station dies: a new one takes over
  const { station } = await x.tell({ do: "status" });
  process.kill(station, "SIGKILL");
  await until("a new station", async () => { const s = await x.status(); return s.pid !== station && s; });
  x.site.add("order-b");
  await until("b printed", () => x.site.orders.get("order-b").status === "done");
  assert.equal(x.site.orders.get("order-a").attempts, 1);

  // it hangs (stopped): noticed and replaced
  const hung = (await x.tell({ do: "status" })).station;
  process.kill(hung, "SIGSTOP");
  await until("replaced", async () => (await x.tell({ do: "status" })).station !== hung && x.status());
  assert.ok(!alive(hung));
});

test("the wrong token does nothing, on the pipe or the port; no key in any log or command line", async () => {
  const x = await rig();
  const p = x.start();
  await until("up", x.status);
  await assert.rejects(x.tell({ do: "stop", token: "wrong" }), /no/);
  assert.equal((await fetch(`http://127.0.0.1:${x.port}/status`)).status, 403);
  assert.equal((await fetch(`http://127.0.0.1:${x.port}/pause`, { method: "POST", headers: { "x-station": "1" } })).status, 403);
  const { station } = await x.tell({ do: "status" });
  for (const pid of [p.pid, station]) for (const f of ["cmdline", "environ"]) assert.ok(!readFileSync(`/proc/${pid}/${f}`, "utf8").includes(KEY));
  for (const f of readdirSync(x.dir, { recursive: true, withFileTypes: true })) if (f.isFile()) assert.ok(!readFileSync(join(f.parentPath, f.name)).includes(KEY), f.name);
});

test("another station holds the port (the script-installed one): waits, then takes its turn", async () => {
  const x = await rig();
  const other = createServer((s) => s.destroy()).listen(x.port, "127.0.0.1");
  x.start();
  await until("noticed", async () => (await x.tell({ do: "status" })).state === "other");
  await new Promise((r) => other.close(r));
  await until("up", x.status);
});

test("new settings and stopping wait for the sheet in the printer", async () => {
  const x = await rig();
  const p = x.start();
  const old = (await until("up", x.status)).pid;
  x.site.add("order-a");
  await until("printing", async () => (await x.status()).current);
  await x.tell({ do: "settings", env: { ...x.env, PAPER_SHEETS: "12" } });
  await until("a printed", () => x.site.orders.get("order-a").status === "done");
  const s = await until("restarted", async () => { const v = await x.status(); return v.pid !== old && v; });
  assert.equal(s.tray, 12);
  x.site.add("order-b");
  await until("printing", async () => (await x.status()).current);
  await x.tell({ do: "stop" });
  await until("gone", () => p.exitCode !== null);
  assert.equal(x.site.orders.get("order-b").attempts, 1);
  const file = JSON.parse(readFileSync(join(x.dir, "station", "jobs", "order-b", "job.json"), "utf8"));
  assert.equal(file.sheets[0].state, "printed", "the sheet came out before the station stopped");
});

test("the keeper dies: its station finishes and makes room for the next", async () => {
  const x = await rig();
  const p = x.start();
  const old = (await until("up", x.status)).pid;
  p.kill("SIGKILL");
  x.start();
  await until("one new station", async () => { const s = await x.status(); return s.pid !== old && !alive(old); });
});

test("the booth screen: opened again when it stops beating, left alone when closed on purpose", async () => {
  const x = await rig();
  const mark = join(x.dir, "opened");
  writeFileSync(mark, "");
  const opened = () => readFileSync(mark, "utf8").length;
  x.start({ app: { cmd: process.execPath, args: ["-e", `require("fs").appendFileSync(${JSON.stringify(mark)}, "x")`] } });
  await until("up", x.status);
  for (let i = 0; i < 15; i++) await x.tell({ do: "beat" }), await sleep(100);
  assert.equal(opened(), 0);
  await until("opened again", () => opened() === 1);
  await x.tell({ do: "closing" });
  const n = opened();
  await sleep(1500);
  assert.equal(opened(), n);
});
