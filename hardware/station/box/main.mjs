#!/usr/bin/env node
/**
 * The unattended print station. No browser, no StixCut. See ../WINDOWS.md.
 *
 *   node hardware/station/box/main.mjs run                    start it (the installer does this for you)
 *   node hardware/station/box/main.mjs status                 what it's doing
 *   node hardware/station/box/main.mjs reload [paper|ribbon] [count]
 *   node hardware/station/box/main.mjs retry | pause | resume
 *   node hardware/station/box/main.mjs scan-button            find the SwitchBot Bot's address
 *   node hardware/station/box/main.mjs test-button            printer off, on, ready (no paper)
 *   node hardware/station/box/main.mjs test-plug              the same through the smart plug (no paper)
 *   node hardware/station/box/main.mjs speed-test             how fast can it take a sheet? No paper (see WINDOWS.md)
 *   node hardware/station/box/main.mjs speed-save 30          use that speed (only what the test vouches for; 120 = normal)
 *   node hardware/station/box/main.mjs stress [18]            print test sheets back to back. USES PAPER, asks first
 *
 * Everything but `run` and `scan-button` talks to the running station.
 */
import { execFile } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { Api } from "./api.mjs";
import { loadConfig } from "./config.mjs";
import { startPanel } from "./panel.mjs";
import { makeButton, makePlug, runSwitchbot } from "./power.mjs";
import { Station } from "./station.mjs";
import { Store } from "./store.mjs";

/** station.log, at most 6 files of 2 MB. */
export function makeLog(dir, max = 2_000_000, keep = 5) {
  const f = join(dir, "station.log");
  let size = existsSync(f) ? statSync(f).size : 0;
  return (line) => {
    const text = `${new Date().toISOString()} ${line}\n`;
    try {
      if (size + text.length > max) {
        rmSync(`${f}.${keep}`, { force: true });
        for (let i = keep - 1; i >= 1; i--) if (existsSync(`${f}.${i}`)) renameSync(`${f}.${i}`, `${f}.${i + 1}`);
        renameSync(f, `${f}.1`);
        size = 0;
      }
      appendFileSync(f, text);
      size += text.length;
    } catch {}
  };
}

async function realUsb() {
  const [{ openPrinter }, { findByIds }, { VID, PID }] = await Promise.all([import("../pixcut/usb.mjs"), import("usb"), import("../pixcut/protocol.mjs")]);
  return {
    present: () => !!findByIds(VID, PID),
    open: async () => {
      try {
        return openPrinter();
      } catch (e) {
        const m = String(e?.message ?? e);
        throw Object.assign(new Error(m), { code: /not found on USB/.test(m) ? "GONE" : /ACCESS|BUSY/.test(m) ? "HELD" : "OPEN" });
      }
    },
  };
}

/** A pop-up on this computer. The owner's phone is told through the site. */
function notify(title, text) {
  const clean = (s) => s.replace(/[^\w .,:;()!?/-]/g, " ").slice(0, 200);
  if (process.platform === "darwin") execFile("osascript", ["-e", `display notification "${clean(text)}" with title "${clean(title)}" sound name "Basso"`], () => {});
  if (process.platform === "win32") execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "[console]::beep(880,400);[console]::beep(660,400)"], { windowsHide: true }, () => {});
}

/** Start it and never return. `with`: the Booth app's token, extra panel actions, and (tests) a pretend printer or site. */
export async function run(cfg, { token = null, actions = {}, usb = null, api = null, makeRobot = makeButton } = {}) {
  mkdirSync(cfg.dir, { recursive: true });
  const write = makeLog(cfg.dir);
  const log = (l) => {
    write(l);
    console.error(l);
  };
  const store = new Store(cfg.dir, { tray: cfg.tray, ribbon: cfg.ribbon });
  // a typo in the settings for a gadget mustn't stop the printing
  const bad = [];
  const gadget = (make, c) => {
    try {
      return make(c);
    } catch (e) {
      bad.push(e.message);
      return null;
    }
  };
  const station = new Station({ cfg, store, api: api ?? new Api(cfg), usb: usb ?? (await realUsb()), button: gadget(makeRobot, cfg.button), plug: gadget(makePlug, cfg.plug), log, notify });
  try {
    await startPanel(station, {
      port: cfg.port,
      token,
      booth: process.env.BOOTH_SCREEN_URL || `${cfg.base}/booth?kiosk=1`,
      actions: {
        // the booth screen's launcher (kiosk.ps1) looks for this file before opening it again
        "exit-booth": () => writeFileSync(join(cfg.dir, "booth-closed"), ""),
        stress: (b) => {
          const count = Number(b.count);
          if (!Number.isInteger(count) || count < 1 || count > 40 || b.confirm !== `PRINT ${count}`) throw new Error("Not confirmed: nothing printed");
          if (station.stress) throw new Error("A test is already running");
          const file = join(cfg.dir, `stress-${new Date().toISOString().replace(/[:.]/g, "-")}.csv`);
          writeFileSync(file, "sheet,started,seconds,tries,power cycles,result,why\n");
          const done = station.stressTest(count, (r) => appendFileSync(file, `${r.sheet},${r.at},${r.seconds},${r.tries},${r.powerCycles},${r.result},"${r.why.replace(/"/g, "'")}"\n`));
          done.catch((e) => station.say(`Paper test: ${e.message}`));
          // it either refuses in the first moments (no test sheet, orders waiting) or runs for an hour
          return Promise.race([done.then(() => ({ file })), new Promise((r) => setTimeout(() => r({ file }), 5000))]);
        },
        quit: async () => {
          await station.stop();
          setTimeout(() => process.exit(0), 200);
        },
        ...actions,
      },
    });
  } catch (e) {
    if (e.code !== "EADDRINUSE") throw e;
    log("Another print station is already running on this computer");
    process.exit(3);
  }
  writeFileSync(join(cfg.dir, "station.pid"), String(process.pid));
  station.say(`Station up. Paper ${store.state.paper}, ribbon ${store.state.ribbon}, button ${cfg.button.type}, plug ${cfg.plug.type}, ${store.open().length} orders on disk`);
  if (store.damaged) station.tell("damaged", "Check the print station", `Its notes were damaged (${store.damaged === "state.json" ? 'press "I reloaded" and count the paper' : "an order can't be read, look at the failed orders"})`);
  if (bad.length) station.tell("gadgets", "Check the station's settings", `${bad.join(". ")}. Printing works, but it can't restart the printer by itself`);
  store.tidy();
  await Promise.all([station.fetchLoop(), station.printLoop()]);
}

async function ask(cfg, path, body, timeout = 600_000) {
  let r;
  try {
    r = await fetch(`http://127.0.0.1:${cfg.port}/${path}`, { method: body ? "POST" : "GET", headers: { "x-station": "1", "content-type": "application/json" }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  } catch {
    throw new Error("The station isn't running on this computer. Start it first (see WINDOWS.md)");
  }
  const d = await r.json();
  if (d.error) throw new Error(d.error);
  return d;
}

async function main([cmd = "status", ...args]) {
  const cfg = loadConfig();
  if (cmd === "run") return run(cfg);
  if (cmd === "scan-button") return console.log(JSON.stringify(await runSwitchbot(cfg.button, ["scan"]), null, 2));
  if (cmd === "status") {
    const s = await ask(cfg, "status");
    console.log(`${s.paused ? "Paused" : s.printer}\nPaper ${s.paper}, ribbon ${s.ribbon}, waiting ${s.waiting}, printed ${s.printed}${s.offline ? ", no internet" : ""}\n\n${s.log.slice(0, 15).join("\n")}`);
    return;
  }
  if (cmd === "reload") {
    const what = ["paper", "ribbon"].includes(args[0]) ? args.shift() : "both";
    await ask(cfg, "reload", { what, ...(args[0] ? { count: Number(args[0]) } : {}) });
    return main(["status"]);
  }
  if (["retry", "pause", "resume"].includes(cmd)) {
    await ask(cfg, cmd, {});
    return console.log("ok");
  }
  if (cmd === "test-button" || cmd === "test-plug") {
    console.log("Switching the printer off and on. This takes a minute or two, and no paper.");
    const r = await ask(cfg, cmd, {});
    for (const s of r.steps) console.log(`${String(s.s).padStart(6)} s  ${s.ok ? "ok " : "NO "} ${s.text}`);
    if (!r.ok) process.exitCode = 1;
    return;
  }
  if (cmd === "speed-test") {
    console.log("Sends a test sheet at 5 speeds, 3 times each, without its last piece, and cancels it. Takes about 3 minutes.\nIt should use no paper, but that's not proven on the real printer yet: take the paper tray out first.");
    const r = await ask(cfg, cmd, {}, 1_200_000);
    for (const x of r.rows) console.log(`${String(x.pace).padStart(4)} ms  ${x.ok ? `ok  ${x.tries.map((t) => t.toFixed(1)).join(", ")} s` : `STOPPED: ${x.problem}`}`);
    return console.log(r.suggest < 120 ? `Safe to use: ${r.suggest} ms. Turn it on with: speed-save ${r.suggest}` : "Stay at the normal 120 ms.");
  }
  if (cmd === "speed-save") {
    const r = await ask(cfg, cmd, { pace: Number(args[0] ?? 120) });
    return console.log(`Sending speed is now ${r.pace} ms`);
  }
  if (cmd === "stress") {
    const count = Number(args[0] ?? 18);
    if (!Number.isInteger(count) || count < 1 || count > 40) throw new Error("How many sheets? 1 to 40");
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question(`This prints ${count} test sheets, about ${Math.round((count * 4) / 6) / 10} hours, and uses ${count} sheets of sticker paper and ribbon.\nType PRINT ${count} to start: `);
    rl.close();
    if (answer.trim() !== `PRINT ${count}`) return console.log("Not started. Nothing printed.");
    const { file } = await ask(cfg, "stress", { count, confirm: answer.trim() });
    return console.log(`Running. Follow it with "status". One line per sheet goes in:\n${file}`);
  }
  throw new Error("Commands: run, status, reload, retry, pause, resume, scan-button, test-button, test-plug, speed-test, speed-save, stress");
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
