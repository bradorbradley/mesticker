/** What the owner's window can do. Only main.mjs calls this, after the PIN. */
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ask, pipeFor } from "./link.mjs";
import { onlyStation } from "./settings.mjs";

/** Pages under /booth that aren't for guests. */
const STAFF = new Set(["admin", "album", "games-lab", "get", "guests", "kit", "lab", "mail", "mine", "paid", "printer", "relay", "snap"]);

export class Owner {
  /** { settings, base, dir, station (folder of hardware/station), python (bundled, or null), log } */
  constructor(x) {
    Object.assign(this, x);
    this.site = { v: null, orders: null, at: 0, free: null, sales: null, salesAt: 0, error: null };
  }
  mod(name) {
    return import(pathToFileURL(join(this.station, "box", name)).href);
  }
  oldFile() {
    return join(homedir(), ".mesticker-station", "env");
  }

  // ---- the station on this computer
  env() {
    const key = this.settings.secret("key");
    return key ? { ...this.settings.d.station, ...(this.python ? { PYTHON: this.python } : {}), BOOTH_URL: this.base, MCP_SECRET: key } : null;
  }
  port() {
    return Number(this.settings.d.station.STATION_PORT) || 4747;
  }
  keeper(m, timeout) {
    return ask(pipeFor(this.dir), { ...m, token: this.settings.token() }, timeout);
  }
  async local(path, body, timeout = 5000) {
    let r;
    try {
      r = await fetch(`http://127.0.0.1:${this.port()}/${path}`, { method: body ? "POST" : "GET", headers: { "x-station": this.settings.token(), "content-type": "application/json" }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
    } catch {
      throw new Error("The print station isn't answering yet. Try again in a moment");
    }
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.error) throw Object.assign(new Error(d.error ?? `The station answered ${r.status}`), { status: r.status });
    return d;
  }

  // ---- the site
  async web(path, body, key = this.settings.secret("key")) {
    let r;
    try {
      r = await fetch(this.base + path, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "user-agent": "mesticker-booth-app" }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
    } catch {
      throw new Error("No internet, or the site isn't answering");
    }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error ? String(d.error).slice(0, 200) : `The site answered ${r.status}`), { status: r.status });
    return d;
  }
  /** Is this the station key? Asks for an alert without any text: the site checks the key first, then says what's missing. */
  async checkKey(key) {
    if (!/^[\x21-\x7e]{8,200}$/.test(key)) throw new Error("That doesn't look like a station key");
    try {
      await this.web("/api/booth/queue", { action: "alert" }, key);
    } catch (e) {
      if (e.status === 401) throw new Error("The site doesn't know that key");
      if (e.status === 400 && /title/.test(e.message)) return true;
      if (e.status === 400) throw new Error("The website needs its update first (the print station change isn't live yet)");
      throw e;
    }
    throw new Error("The site gave a strange answer. Try again");
  }
  /** The queue, asked for only while the owner is looking, and "nothing changed" costs the database nothing. */
  async refresh(force = false) {
    const s = this.site;
    if (!this.settings.secret("key") || (!force && Date.now() - s.at < 10_000)) return;
    s.at = Date.now();
    const switched = this.switched;
    try {
      const midnight = new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
      const [q, e] = await Promise.all([this.web(`/api/booth/queue${s.v ? `?since=${encodeURIComponent(s.v)}` : ""}`), this.web("/api/booth/event")]);
      if (switched === this.switched) s.free = e.free === true; // not an answer from before the owner switched it
      if (!q.unchanged) {
        s.v = q.v ?? null;
        s.orders = q.orders;
      }
      const newDay = s.day !== midnight;
      if (newDay || (s.salesFor !== s.v && Date.now() - s.salesAt > 60_000)) {
        s.sales = (await this.web(`/api/booth/queue?sales=${encodeURIComponent(midnight)}`)).sales;
        Object.assign(s, { salesAt: Date.now(), day: midnight, salesFor: s.v });
      }
      s.error = null;
    } catch (err) {
      s.error = err.message;
    }
  }

  async state() {
    const { d } = this.settings;
    const [station, keeper] = await Promise.all([
      this.local("status").catch((e) => ({ off: true, error: e.message, foreign: e.status === 403 })),
      this.keeper({ do: "status" }).catch(() => null),
    ]);
    this.refresh();
    const s = this.site;
    const here = new Set((station.jobs ?? []).map((j) => j.id));
    return {
      ready: d.ready, hasKey: !!this.settings.secret("key"), oldFile: existsSync(this.oldFile()), booth: d.booth, robot: { type: "none", ...lower(d.station) },
      station, keeper: keeper?.state ?? "off",
      site: {
        error: s.error, free: s.free, sales: s.sales,
        orders: s.orders?.map((o) => ({ id: o.id, short: o.id.slice(-6), status: o.status, verified: o.verified, sheets: o.sheets ?? 1, at: o.createdAt, error: o.error, stage: o.stage, card: !!o.checkoutId, here: here.has(o.id) })) ?? null,
      },
    };
  }

  // ---- buttons
  async saveKey(key) {
    await this.checkKey(key);
    this.settings.setSecret("key", key);
    await this.apply();
  }
  /** Take over the key, robot and folder from the script-installed station's settings file. */
  async importOld() {
    const { parseEnv } = await this.mod("config.mjs");
    const env = parseEnv(readFileSync(this.oldFile(), "utf8"));
    if (!env.MCP_SECRET) throw new Error("There's no station key in the old settings file");
    await this.checkKey(env.MCP_SECRET);
    this.settings.setSecret("key", env.MCP_SECRET);
    this.settings.save({ station: { ...onlyStation(env), ...this.settings.d.station } });
    await this.apply();
  }
  async apply() {
    await this.keeper({ do: "settings", env: this.env() });
  }
  async findRobots() {
    const { runSwitchbot } = await this.mod("power.mjs");
    return runSwitchbot({ python: this.python ?? (process.platform === "win32" ? "py" : "python3") }, ["scan"]);
  }
  async saveRobot(r) {
    const next = { ...this.settings.d.station };
    const set = (k, v) => (v === "" || v == null ? delete next[k] : (next[k] = String(v)));
    if (r.type !== undefined) {
      if (!["none", "switchbot"].includes(r.type)) throw new Error("Unknown robot");
      if (r.type === "switchbot" && !/^[0-9A-F]{2}(:[0-9A-F]{2}){5}$/i.test(r.address ?? "")) throw new Error("Pick the robot from the list first");
      set("BUTTON_TYPE", r.type);
      set("BUTTON_ADDRESS", r.address);
    }
    for (const [k, v] of [["BUTTON_OFF_HOLD", r.offHold], ["BUTTON_ON_HOLD", r.onHold]]) {
      if (v === undefined) continue;
      if (!(Number(v) >= 0 && Number(v) <= 10)) throw new Error("Hold for 0 to 10 seconds");
      set(k, Number(v));
    }
    if (r.plug !== undefined) {
      if (r.plug && !/^[\w.-]+(:\d+)?$/.test(r.plug)) throw new Error("The plug's address looks like 192.168.1.50");
      set("PLUG_TYPE", r.plug ? "shelly" : "none");
      set("PLUG_HOST", r.plug);
    }
    this.settings.save({ station: next });
    await this.apply();
  }
  saveBooth(path) {
    const p = String(path).trim().replace(/^https?:\/\/[^/]+/, "").replace(/\/$/, "") || "/booth";
    if (!/^\/booth(\/[a-z0-9-]{1,60})?$/.test(p) || STAFF.has(p.slice(7))) throw new Error("It has to be /booth or a party's page, like /booth/milligan");
    this.settings.save({ booth: p });
  }
  async setFree(free) {
    this.switched = {};
    const d = await this.web("/api/booth/event", { free: free === true });
    this.switched = {};
    this.site.free = d.free === true;
    if (this.site.free !== (free === true)) throw new Error("The switch didn't change. Try again");
  }
  async reprint(id) {
    await this.refresh(true);
    const o = this.site.orders?.find((x) => x.id === id);
    if (!o) throw new Error("That order isn't in the list any more");
    if (!o.verified) throw new Error("That order was never paid, so it can't print. Switching to a free party doesn't change that");
    if (o.status !== "done" && o.status !== "failed") throw new Error("It's still in line");
    await this.web("/api/booth/queue", { action: "requeue", id });
    await this.refresh(true);
  }
  async skip(id) {
    const { here } = await this.local("skip", { id });
    if (!here) await this.web("/api/booth/queue", { action: "cancel", id });
    await this.refresh(true).catch(() => {});
  }
  /** Stop and remove the station that the PowerShell script installed (its orders and settings stay). */
  takeOver() {
    if (process.platform !== "win32") throw new Error("Only on Windows");
    const script = join(this.station, "windows", "uninstall-unattended.ps1");
    return new Promise((res, rej) => {
      execFile(join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-Quiet"], { windowsHide: true, timeout: 60_000 }, (e) => {
        if (e) return rej(new Error("Couldn't stop the old station. Restart the laptop and try again"));
        this.keeper({ do: "retry" }).then(res, rej);
      });
    });
  }
}
const lower = (s) => ({ type: s.BUTTON_TYPE ?? "none", address: s.BUTTON_ADDRESS ?? "", offHold: Number(s.BUTTON_OFF_HOLD ?? 3), onHold: Number(s.BUTTON_ON_HOLD ?? 0), plug: s.PLUG_TYPE === "shelly" ? (s.PLUG_HOST ?? "") : "" });
