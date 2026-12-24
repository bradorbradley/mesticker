/**
 * The two gadgets that can restart the printer:
 *
 * - button: something that presses the printer's power button. press(holdSeconds) → { ok, error?, battery? }
 *   "switchbot": a SwitchBot Bot over Bluetooth straight from this computer (switchbot.py, no hub, no cloud).
 *   "http": anything on the local network that presses when it gets POST <BUTTON_URL> {"hold": seconds}
 *   (a servo on an ESP32, say). 2xx = pressed; a JSON body may carry { ok, error, battery }.
 * - plug: a smart plug, optional. "shelly": Shelly Gen2 or newer, over its local RPC.
 *   The PixCut S1 stays off when power returns, so a plug alone isn't enough: the button must follow.
 *
 * Neither decides anything. station.mjs looks at the printer over USB before every press.
 */
import { execFile } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function runSwitchbot(cfg, args, timeout = 60_000) {
  return new Promise((res) => {
    execFile(cfg.python, [join(HERE, "switchbot.py"), ...args], { timeout, windowsHide: true }, (err, out, stderr) => {
      const line = String(out).trim().split(/\r?\n/).pop();
      try {
        return res(JSON.parse(line));
      } catch {}
      if (err?.code === "ENOENT") return res({ ok: false, error: "Python isn't installed (see WINDOWS.md)" });
      res({ ok: false, error: err?.killed ? "the button presser didn't answer in time" : String(stderr).trim().split(/\r?\n/).pop() || "the button helper failed" });
    });
  });
}

export function makeButton(cfg) {
  if (!cfg || cfg.type === "none") return null;
  if (cfg.type === "switchbot") {
    if (!cfg.address) throw new Error("BUTTON_ADDRESS is missing (find it with: scan-button)");
    return { press: (hold) => runSwitchbot(cfg, ["press", "--address", cfg.address, "--hold", String(hold)]) };
  }
  if (cfg.type === "http") {
    if (!/^http:\/\//.test(cfg.url)) throw new Error("BUTTON_URL must be a local http:// address");
    return {
      press: async (hold) => {
        try {
          const r = await fetch(cfg.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hold }), signal: AbortSignal.timeout(15_000 + hold * 1000) });
          const d = await r.json().catch(() => ({}));
          return { ok: r.ok && d.ok !== false, error: r.ok ? d.error : `the button presser answered ${r.status}`, battery: d.battery };
        } catch {
          return { ok: false, error: "the button presser isn't reachable" };
        }
      },
    };
  }
  throw new Error(`BUTTON_TYPE=${cfg.type} isn't known (none, switchbot or http)`);
}

export function makePlug(cfg) {
  if (!cfg || cfg.type === "none") return null;
  if (cfg.type !== "shelly") throw new Error(`PLUG_TYPE=${cfg.type} isn't known (none or shelly)`);
  if (!/^[\w.-]+(:\d+)?$/.test(cfg.host)) throw new Error("PLUG_HOST must be the plug's address, like 192.168.1.50");
  const rpc = async (method, params) => {
    const r = await fetch(`http://${cfg.host}/rpc`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: 1, method, params }), signal: AbortSignal.timeout(8000) });
    if (r.status === 401) throw new Error("the plug has a password set: turn it off in the Shelly app");
    const d = await r.json();
    if (!r.ok || d.error) throw new Error(`the plug refused (${d.error?.message ?? r.status})`);
    return d.result ?? {};
  };
  const status = async () => {
    const s = await rpc("Switch.GetStatus", { id: cfg.id });
    return { on: s.output === true, watts: typeof s.apower === "number" ? s.apower : null };
  };
  return {
    status,
    /** Off, then on again. toggle_after makes the plug itself switch back on, even if this computer dies meanwhile. */
    async cycle(offMs) {
      await rpc("Switch.Set", { id: cfg.id, on: false, toggle_after: offMs / 1000 });
      const wentOff = !(await status().catch(() => ({ on: false }))).on;
      await sleep(offMs + Math.min(1000, offMs));
      for (let i = 0; i < 5; i++) {
        try {
          if ((await status()).on) return { wentOff };
          await rpc("Switch.Set", { id: cfg.id, on: true });
        } catch {}
        await sleep(Math.min(2000, offMs));
      }
      if (!(await status()).on) throw new Error("the plug didn't switch back on");
      return { wentOff };
    },
  };
}
