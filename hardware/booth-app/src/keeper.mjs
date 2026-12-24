/**
 * Runs in the background, apart from the app's windows. It keeps two things alive:
 * - the print station: started again if it crashes or stops answering. Exactly one: this keeper holds a pipe only
 *   one program can hold, and the station holds a port only one station can hold (also the old, script-installed one).
 * - the booth screen: opened again if it crashed or froze, unless the owner closed it.
 */
import { fork, spawn } from "node:child_process";
import { appendFileSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { ask, pipeFor } from "./link.mjs";
import { same } from "./settings.mjs";

const SPEEDS = { tick: 5000, beats: 6, grace: 14, ping: 6, misses: 4, quit: 3000, back: [1000, 2000, 5000, 15_000, 30_000], other: 15_000 };

export async function keep(start) {
  const { dir, version, app, pretend } = start;
  let { token, env } = start;
  const T = { ...SPEEDS, ...start.speeds };
  const pipe = pipeFor(dir);
  const say = (line) => {
    try {
      const f = join(dir, "keeper.log");
      mkdirSync(dir, { recursive: true });
      const big = (() => { try { return statSync(f).size > 1_000_000; } catch { return false; } })();
      (big ? writeFileSync : appendFileSync)(f, `${new Date().toISOString()} ${line}\n`);
    } catch {}
  };

  let running = 0;
  let child = null, state = "starting", fails = 0, stopping = false, renew = false, timer = null, since = 0;
  const startStation = () => {
    timer = null;
    if (stopping || child) return;
    if (!env?.MCP_SECRET) return void (state = "no key");
    renew = false;
    running = port();
    since = Date.now();
    const c = (child = fork(join(import.meta.dirname, "station-child.mjs"), [], { stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } }));
    state = "starting";
    c.send({ env, token, pretend });
    c.once("exit", (code) => {
      child = null;
      if (stopping) return bye();
      if (code === 0) {
        fails = 0;
        return startStation();
      }
      if (code === 3) {
        if (state !== "other") say("another print station is already running on this computer");
        state = "other";
        timer = setTimeout(startStation, T.other);
        return;
      }
      if (Date.now() - since > 60_000) fails = 0;
      const wait = T.back[Math.min(fails++, T.back.length - 1)];
      state = "crashed";
      say(`the station stopped (${code}), again in ${wait / 1000} s`);
      timer = setTimeout(startStation, wait);
    });
  };
  const port = () => Number(env?.STATION_PORT) || 4747;
  const station = (path, post) => fetch(`http://127.0.0.1:${port()}${path}`, { method: post ? "POST" : "GET", headers: { "x-station": token }, signal: AbortSignal.timeout(4000) });
  /** Ask the station to stop. It refuses while a sheet is in the printer, so ask again until it's gone. */
  const quit = async () => {
    if (!child) return stopping ? bye() : timer ? undefined : startStation();
    if (!(stopping || renew)) return;
    const old = running;
    await fetch(`http://127.0.0.1:${old}/quit`, { method: "POST", headers: { "x-station": token }, signal: AbortSignal.timeout(4000) }).catch(() => {});
    setTimeout(quit, T.quit);
  };

  // ---- the booth screen
  let wanted = true, beats = T.grace, appPid = null, opened = [];
  const openApp = () => {
    if (!app) return;
    opened = opened.filter((t) => Date.now() - t < 10 * 60_000);
    if (opened.length >= 5) {
      say("the booth screen keeps closing: trying again in 5 minutes");
      beats = Math.ceil(300_000 / T.tick);
      opened = [];
      return;
    }
    opened.push(Date.now());
    if (appPid) {
      try {
        process.kill(appPid, "SIGKILL"); // frozen, or already gone
      } catch {}
      appPid = null;
    }
    say("the booth screen stopped: opening it again");
    const clean = { ...process.env };
    delete clean.ELECTRON_RUN_AS_NODE;
    spawn(app.cmd, app.args, { detached: true, stdio: "ignore", env: clean, cwd: app.cwd }).on("error", (e) => say(e.message)).unref();
    beats = T.grace;
  };

  let ticks = 0, silent = 0;
  const clock = setInterval(async () => {
    // counted in our own ticks, so a laptop waking from sleep isn't taken for a frozen screen
    if (wanted && --beats < 0) openApp();
    if (++ticks % T.ping || !child) return;
    const c = child;
    const ok = await station("/status").then((r) => r.ok, () => false);
    if (c !== child) return;
    silent = ok ? 0 : silent + 1;
    if (ok && state !== "up") state = "up";
    if (silent >= T.misses) {
      say("the station stopped answering: starting it again");
      silent = 0;
      c.kill("SIGKILL");
    }
  }, T.tick);

  let left = false;
  const bye = () => {
    if (left) return;
    left = true;
    clearInterval(clock);
    clearTimeout(timer);
    say("stopped");
    server.close();
    if (process.platform !== "win32") rmSync(pipe, { force: true });
    setTimeout(() => process.exit(0), 100);
  };

  const answer = (m) => {
    if (!same(m.token, token)) return { error: "no" };
    if (m.do === "beat") {
      wanted = true;
      beats = T.beats;
      appPid = Number(m.pid) || null;
    } else if (m.do === "closing") {
      wanted = false;
      appPid = null;
    } else if (m.do === "settings") {
      const changed = JSON.stringify(m.env) !== JSON.stringify(env);
      env = m.env;
      if (changed) {
        if (child) {
          renew = true;
          quit();
        } else {
          clearTimeout(timer);
          startStation();
        }
      }
    } else if (m.do === "retry") {
      if (!child) {
        clearTimeout(timer);
        startStation();
      }
    } else if (m.do === "stop") {
      wanted = false;
      stopping = true;
      clearTimeout(timer);
      if (m.now && child) child.kill("SIGKILL"); // its notes are on disk: the next start picks the sheet up
      else quit();
    }
    return { state, version, pid: process.pid, station: child?.pid ?? null, renew, stopping };
  };

  const server = createServer((s) => {
    let text = "";
    s.setTimeout(5000, () => s.destroy());
    s.on("error", () => {});
    s.on("data", (d) => {
      text += d;
      if (text.length > 20_000) return s.destroy();
      if (!text.includes("\n")) return;
      let out;
      try {
        out = answer(JSON.parse(text));
      } catch {
        out = { error: "no" };
      }
      s.end(JSON.stringify(out));
    });
  });
  const listen = () => new Promise((res, rej) => server.once("error", rej).listen(pipe, () => res()));
  try {
    await listen();
  } catch (e) {
    if (e.code !== "EADDRINUSE") throw e;
    const alive = await ask(pipe, { do: "hello" }, 2000).then(() => true, (x) => x.code !== "ECONNREFUSED" && x.code !== "ENOENT");
    if (alive || process.platform === "win32") return "another keeper is running";
    rmSync(pipe, { force: true }); // left behind by a crash (not on Windows, where pipes vanish)
    await listen();
  }
  say(`keeper ${version} started`);
  startStation();
  return { answer };
}

if (process.argv[2] === "keep") {
  process.on("uncaughtException", () => {}); // one bad pipe message or spawn never ends the keeper
  let text = "";
  for await (const d of process.stdin) text += d;
  if ((await keep(JSON.parse(text))) === "another keeper is running") process.exit(4);
}
