// A pretend PixCut S1 that speaks the real USB protocol to the real driver (protocol.mjs), with a power
// button, a cable, and faults on demand; and a pretend site. Milliseconds instead of minutes.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CTRL, DATA, PixCut } from "../../pixcut/protocol.mjs";
import { Station } from "../station.mjs";
import { Store } from "../store.mjs";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const until = async (what, fn, ms = 8000) => {
  const end = Date.now() + ms;
  while (!(await fn())) {
    if (Date.now() > end) throw new Error(`never happened: ${what}`);
    await sleep(5);
  }
};

const STAGES = [3002, 3014, 3016, 3017, 3018, 3019, 3020, 3021, 3028, 3030, 3031, 9000];
const enc = new TextEncoder(), dec = new TextDecoder("latin1");

export class FakePrinter {
  constructor() {
    Object.assign(this, { cable: true, power: true, mute: false, usbPowered: false, alerts: [], job: null, last: null, ghost: null, out: 0, sheets: [], presses: 0, stageMs: 12, faults: {}, held: false, nextJob: 1, uploads: 0, handles: new Set() });
    this.timer = setInterval(() => this.tick(), 4);
  }
  stop() {
    clearInterval(this.timer);
  }
  // ---- hardware
  tick() {
    const j = this.job;
    if (!this.power || !j || j.got < j.need || this.alerts.length || j.hung) return;
    if (Date.now() - j.since < this.stageMs) return;
    const next = STAGES[++j.i];
    j.since = Date.now();
    this.onStage?.(next);
    if (!this.job) return;
    if (this.faults.hangAt === next) {
      if (!this.faults.always) delete this.faults.hangAt;
      j.hung = true;
      return;
    }
    if (this.faults.abortAt === next) {
      delete this.faults.abortAt;
      return this.end(7);
    }
    if (this.faults.alertAt === next) {
      delete this.faults.alertAt;
      this.alerts = [this.faults.alert];
      return;
    }
    if (next === 3031) {
      this.out++;
      this.sheets.push(j.id);
    }
    if (next === 9000) this.end(9);
  }
  end(state) {
    this.last = { id: this.job.id, state };
    // a stubborn hang: the printer says the job is gone but stays "busy · decoding"
    if (this.job.hung && this.faults.sticky) this.ghost = STAGES[this.job.i];
    this.job = null;
  }
  setPower(on) {
    if (this.power === on) return;
    this.power = on;
    Object.assign(this, { job: null, last: null, ghost: null, mute: false });
    this.drop();
  }
  drop() {
    for (const h of this.handles) h.dead = true;
  }
  unplug() {
    this.cable = false;
    this.drop();
  }
  pressButton(hold = 0) {
    this.presses++;
    this.pressLog = [...(this.pressLog ?? []), { hold, wasOn: this.power, idle: this.power && !this.job && !this.ghost && !this.mute }];
    if (this.faults.missPresses > 0) return void this.faults.missPresses--;
    if (this.power && this.faults.buttonIgnoredWhenHung && (this.ghost || this.mute)) return;
    this.setPower(!this.power);
  }
  // ---- USB
  get usb() {
    return {
      present: () => this.cable && (this.power || this.usbPowered),
      open: async () => {
        if (this.held) throw Object.assign(new Error("can't open the PixCut S1 (LIBUSB_ERROR_ACCESS)"), { code: "HELD" });
        if (!this.usb.present()) throw Object.assign(new Error("PixCut S1 not found on USB"), { code: "GONE" });
        const h = { dead: false, ctrl: [], data: [] };
        this.handles.add(h);
        const io = { write: async (ep, b) => this.write(h, ep, b), read: (ep, _n, ms) => this.read(h, ep, ms) };
        const printer = (h.printer = new PixCut(io));
        return { printer, close: async () => void ((h.dead = true), this.handles.delete(h)) };
      },
    };
  }
  async read(h, ep, ms) {
    const q = ep === CTRL.in ? h.ctrl : h.data;
    const end = Date.now() + Math.min(ms, 50);
    while (!q.length) {
      if (h.dead) throw new Error("LIBUSB_ERROR_NO_DEVICE");
      if (Date.now() > end) return new Uint8Array();
      await sleep(1);
    }
    return enc.encode(q.shift());
  }
  write(h, ep, bytes) {
    if (h.dead) throw new Error("LIBUSB_ERROR_NO_DEVICE");
    if (this.mute || !this.power) return;
    if (ep === DATA.out) {
      if (this.faults.dropAtChunk && ++this.uploads === this.faults.dropAtChunk) {
        delete this.faults.dropAtChunk;
        this.drop();
        throw new Error("LIBUSB_ERROR_NO_DEVICE");
      }
      const head = dec.decode(bytes.subarray(0, 40)).split("\n")[0];
      // a printer that can't keep up: refuses the piece, or goes silent
      if (h.printer.chunkDelayMs < (this.faults.tooFast ?? 0)) {
        if (this.faults.tooFastHangs) this.job.hung = true;
        return void h.data.push("ER busy");
      }
      this.paces = [...(this.paces ?? []), h.printer.chunkDelayMs];
      if (this.job) {
        this.job.got += Number(head.match(/EXTLEN=(\d+)/)[1]) - 4;
        this.job.since = Date.now();
      }
      h.data.push("OK");
      return;
    }
    const { id, method, params } = JSON.parse(dec.decode(bytes).slice("cmd json\n".length));
    h.ctrl.push(JSON.stringify({ id, result: this.answer(method, params) }));
  }
  answer(method, p) {
    const sub = this.job ? STAGES[this.job.i] : (this.ghost ?? 2000);
    if (method === "get-prop") return p.map((n) => ({ [n]: { "printer-state": this.job || this.ghost ? 40 : 20, "printer-sub-state": sub, "printer-state-alerts": this.alerts.map((a) => `::${a}`) }[n] ?? null }));
    if (method === "get-job-info") {
      const j = p["job-id"];
      if (this.job?.id === j) return [{ "job-state": 3, "job-sub-state": sub, "cut-contours": sub === 3030 ? 12 : 0, "cutting-progress": 0 }];
      if (this.last?.id === j && !this.faults.forgets) return [{ "job-state": this.last.state, "job-sub-state": this.last.state * 1000 }];
      return [];
    }
    if (method === "get-job-id-list") return this.job ? [this.job.id] : [];
    if (method === "cancel-job") {
      if (this.job?.id === p["job-id"]) this.end(8);
      return "ok";
    }
    if (method === "combo-job") {
      this.job = { id: this.nextJob++, i: 0, got: 0, need: p[0].params["file-size"] + p[1].params["file-size"], since: Date.now() };
      return [{ "job-id": this.job.id }];
    }
    return "ok";
  }
}

export class FakeSite {
  constructor() {
    Object.assign(this, { online: true, orders: new Map(), finishes: [], alerts: [], reports: [], other: null, claims: 0 });
  }
  add(id, sheets = 1) {
    this.orders.set(id, { id, status: "queued", attempts: 0, sheets, items: [], guides: Array(sheets).fill("g"), productId: "pose" });
  }
  up() {
    if (!this.online) throw new Error("fetch failed");
  }
  async claim() {
    this.up();
    this.claims++;
    const o = [...this.orders.values()].find((x) => x.status === "queued" || x.stale);
    if (!o) return null;
    Object.assign(o, { status: "printing", stale: false, attempts: o.attempts + 1 });
    return { ...o };
  }
  async check(id) {
    this.up();
    return this.orders.get(id)?.status ?? null;
  }
  async progress() {
    this.up();
  }
  async finish(id, outcome, error) {
    this.up();
    const o = this.orders.get(id);
    if (outcome === "failed" && o.status !== "printing" && o.status !== "queued") return;
    this.finishes.push({ id, outcome, error });
    o.status = outcome === "requeue" ? "queued" : outcome;
    o.error = error;
  }
  async sheet(id) {
    this.up();
    return { ok: !this.badSheet, issues: this.badSheet ? ["sticker 3 is blank"] : [], sheets: this.orders.get(id).sheets, jpeg: Buffer.alloc(20_000, 7), plt: Buffer.alloc(3000, 65) };
  }
  async testSheet() {
    this.up();
    return { ok: true, issues: [], sheets: 1, jpeg: Buffer.alloc(9000, 7), plt: Buffer.alloc(3000, 65) };
  }
  async report(r) {
    this.up();
    this.reports.push(r);
  }
  async lastReport() {
    this.up();
    return this.other;
  }
  async alert(title, text) {
    this.up();
    this.alerts.push(`${title}: ${text}`);
  }
}

export const T = { poll: 15, jobPoll: 5, claimBusy: 10, claimIdle: 20, goneGrace: 40, idleWait: 80, relinkPause: 10, relink: 200, normalPrint: 500, chunk: 1, off: 80, settle: 15, boot: 120, plugOff: 20, helpAgain: 60_000, retryAfterHelp: 60, downloadGiveUp: 200, report: 30, usbCall: 120 };
export const LIMITS = { upload: 300, 3016: 120, default: 200 };

/** A station with everything fake. `boot()` again = the program was restarted on the same disk. */
export function rig({ button = true, plug = false, tray = 18, cfg = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "station-"));
  const printer = new FakePrinter(), site = new FakeSite();
  const robot = { reach: true, battery: 80, press: async (hold) => (robot.reach ? (printer.pressButton(hold), { ok: true, battery: robot.battery }) : { ok: false, error: "the button presser isn't in Bluetooth range, or its battery is empty" }) };
  // real life: when the power comes back the printer stays off
  const socket = { cycles: 0, status: async () => ({ on: true, watts: 5 }), cycle: async () => (socket.cycles++, printer.setPower(false), { wentOff: true }) };
  const live = [];
  const x = {
    dir, printer, site, robot, socket,
    boot() {
      const store = new Store(dir, { tray });
      const station = new Station({ cfg: { ahead: 2, tray, ribbon: 36, warnAt: 5, cyclesPerHour: 3, button: { offHold: 3, onHold: 0 }, t: T, limits: LIMITS, ...cfg }, store, api: site, usb: printer.usb, button: button ? robot : null, plug: plug ? socket : null });
      station.loops = Promise.all([station.fetchLoop(), station.printLoop()]);
      live.push(station);
      x.station = station;
      return station;
    },
    /** The program dies this instant: nothing it does afterwards counts. */
    kill() {
      const s = x.station;
      s.stopped = true;
      const dead = () => {
        throw new Error("dead");
      };
      s.store.save = s.store.saveState = dead;
      s.api = new Proxy({}, { get: () => async () => dead() });
      s.usb = { present: () => false, open: async () => dead() };
      s.button = null;
      printer.drop();
      s.h = null;
    },
    async end() {
      for (const s of live) s.stopped = true;
      printer.stop();
      await Promise.race([Promise.all(live.map((s) => s.loops)), sleep(1500)]);
    },
  };
  return x;
}
