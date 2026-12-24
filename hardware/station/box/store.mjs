/**
 * The station's own memory, on disk: every claimed order with its finished print files, what happened
 * to each sheet, how much paper is left, and the power cycles of the last hour. Written so that a
 * crash or a pulled plug at any moment leaves either the old or the new version, never half a file.
 *
 *   <dir>/state.json                 supplies, power cycles, alerts not delivered yet
 *   <dir>/jobs/<id>/job.json         one order
 *   <dir>/jobs/<id>/sheet-1.jpg .plt what the printer gets
 *
 * A sheet goes: todo → sending → committed → printed, or → unclear.
 * "committed" is written BEFORE the printer gets the last piece of the image. So after a crash,
 * todo/sending can't have printed (safe to print again) and committed may have (never printed again
 * by itself: we ask the printer, and if it doesn't know, a person).
 */
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";

const ID = /^[\w-][\w.-]{0,150}$/;

export function writeAtomic(path, data) {
  const tmp = `${path}.tmp`;
  const fd = openSync(tmp, "w");
  try {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    for (let off = 0; off < buf.length; ) off += writeSync(fd, buf, off);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  for (let i = 0; ; i++) {
    try {
      return renameSync(tmp, path);
    } catch (e) {
      // Windows: a virus scanner can hold the old file for a moment
      if (i >= 20 || !/EPERM|EACCES|EBUSY/.test(e.code ?? "")) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

const sheetsIn = (order) => Math.max(order.sheets ?? 0, order.guides?.length ?? 0, ...(order.items ?? []).map((it) => (it.sheet ?? 0) + 1), 1);
export const freshSheet = () => ({ state: "todo", tries: 0, file: false });

export class Store {
  constructor(dir, { tray = 18, ribbon = 36, now = Date.now } = {}) {
    this.dir = dir;
    this.jobsDir = join(dir, "jobs");
    this.now = now;
    mkdirSync(this.jobsDir, { recursive: true });
    this.state = { paper: tray, ribbon, cycles: [], alerts: [], lastCommitAt: null, offLooks: null, paused: false, pace: null, speed: null };
    const f = join(dir, "state.json");
    if (existsSync(f)) {
      try {
        Object.assign(this.state, JSON.parse(readFileSync(f, "utf8")));
      } catch {
        this.damaged = "state.json";
      }
    }
    if (!this.state.id) {
      this.state.id = randomBytes(4).toString("hex");
      try {
        this.saveState();
      } catch {} // a full disk: the print loop says so
    }
    this.jobs = new Map();
    for (const id of readdirSync(this.jobsDir)) {
      const p = join(this.jobsDir, id, "job.json");
      if (!existsSync(p)) continue;
      let job;
      try {
        job = JSON.parse(readFileSync(p, "utf8"));
      } catch {
        // unreadable (a failing disk): we can't know what printed, so a person decides
        this.damaged = id;
        job = { id, kind: "order", claimedAt: now(), attempts: 1, order: { productId: "", items: [] }, sheets: [{ ...freshSheet(), state: "unclear" }], outcome: "failed", error: "the station lost its notes on this order", acked: false };
      }
      // a test run is never picked up again after a restart
      if (job.kind === "stress" && !job.outcome) Object.assign(job, { outcome: "done", acked: true });
      for (const s of job.sheets) if (s.state === "sending") s.state = "todo";
      this.jobs.set(job.id, job);
    }
  }

  saveState() {
    writeAtomic(join(this.dir, "state.json"), JSON.stringify(this.state, null, 1));
  }
  save(job) {
    const d = join(this.jobsDir, job.id);
    mkdirSync(d, { recursive: true });
    writeAtomic(join(d, "job.json"), JSON.stringify(job, null, 1));
    this.jobs.set(job.id, job);
  }
  path(job, i, ext) {
    return join(this.jobsDir, job.id, `sheet-${i + 1}.${ext}`);
  }
  saveSheet(job, i, jpeg, plt) {
    mkdirSync(join(this.jobsDir, job.id), { recursive: true });
    writeAtomic(this.path(job, i, "jpg"), jpeg);
    writeAtomic(this.path(job, i, "plt"), plt);
    job.sheets[i].file = true;
    job.sheets[i].at = { ...job.sheets[i].at, downloaded: this.now() };
    this.save(job);
  }
  readSheet(job, i) {
    return { jpeg: readFileSync(this.path(job, i, "jpg")), plt: readFileSync(this.path(job, i, "plt")) };
  }

  /**
   * The server handed us an order. "new": print it. "known": it's ours already (it was offered again
   * because it took over 15 minutes, or our "done" hasn't reached the server yet): change nothing.
   * "again": the server knew it was finished and someone put it back in line on purpose. A finished
   * order prints in full; one that failed prints only the sheets that aren't known to have come out.
   */
  accept(order) {
    if (!ID.test(order.id)) throw new Error("order id isn't usable as a folder name");
    const old = this.jobs.get(order.id);
    if (old && !(old.outcome && old.acked)) return { job: old, how: "known" };
    const n = sheetsIn(order);
    let sheets = Array.from({ length: n }, freshSheet);
    if (old && old.outcome === "failed") {
      const left = old.sheets.map((s) => (s.state === "printed" ? s : freshSheet()));
      if (left.some((s) => s.state !== "printed")) sheets = left;
    }
    const job = { id: order.id, kind: "order", orderedAt: Date.parse(order.createdAt ?? "") || null, claimedAt: this.now(), attempts: order.attempts ?? 1, order: { productId: order.productId ?? "", items: order.items ?? [], frame: order.frame ?? null }, sheets, outcome: null, error: null, acked: false, cycled: false };
    this.save(job);
    return { job, how: old ? "again" : "new" };
  }

  open() {
    return [...this.jobs.values()].filter((j) => !j.outcome).sort((a, b) => a.claimedAt - b.claimedAt);
  }
  unreported() {
    return [...this.jobs.values()].filter((j) => j.outcome && !j.acked);
  }
  /** Sheets of paper the claimed orders still need. */
  owed() {
    return this.open().reduce((n, j) => n + j.sheets.filter((s) => s.state === "todo" || s.state === "sending" || (s.state === "committed" && !s.paper)).length, 0);
  }
  usedSheet() {
    this.state.paper = Math.max(0, this.state.paper - 1);
    this.state.ribbon = Math.max(0, this.state.ribbon - 1);
    this.saveState();
  }
  /** Finished, reported orders older than a month: their files go. */
  tidy(days = 30) {
    const before = this.now() - days * 86400_000;
    for (const j of [...this.jobs.values()]) {
      if (j.outcome && j.acked && j.claimedAt < before) {
        rmSync(join(this.jobsDir, j.id), { recursive: true, force: true });
        this.jobs.delete(j.id);
      }
    }
  }
}
