/**
 * What the app remembers on this computer: the owner's PIN (only a slow, salted hash), the station key and
 * the app's own token (sealed by Windows for this user, see `vault`), the robot, and which booth page to show.
 */
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const TRIES = 5; //            wrong PINs before the first wait
const WAIT = 30_000; //        then 30 s, doubling with every further miss
const LONGEST = 15 * 60_000;

/** The robot and plug settings the app may hold; the names of hardware/station/box/config.mjs. */
export const STATION_KEYS = ["BUTTON_TYPE", "BUTTON_ADDRESS", "BUTTON_URL", "BUTTON_OFF_HOLD", "BUTTON_ON_HOLD", "PLUG_TYPE", "PLUG_HOST", "PLUG_SWITCH", "STATION_DIR", "STATION_PORT", "ORDERS_AHEAD", "PAPER_SHEETS", "RIBBON_SHEETS", "WARN_AT", "POWER_CYCLES_PER_HOUR"];
export const onlyStation = (env) => Object.fromEntries(STATION_KEYS.filter((k) => env[k] !== undefined && env[k] !== "").map((k) => [k, String(env[k])]));

export const same = (a, b) => {
  const h = (x) => createHash("sha256").update(String(x ?? "")).digest();
  return timingSafeEqual(h(a), h(b));
};

export function pinProblem(pin) {
  if (!/^\d{4,8}$/.test(pin)) return "Use 4 to 8 digits";
  const steps = new Set([...pin].slice(1).map((d, i) => (Number(d) - Number(pin[i]) + 10) % 10));
  if (steps.size === 1 && [0, 1, 9].includes([...steps][0])) return "Too easy to guess";
  return null;
}

export class Settings {
  /** vault: { seal(text) → text, open(text) → text } */
  constructor(file, vault, now = Date.now) {
    Object.assign(this, { file, vault, now });
    this.d = { booth: "/booth", station: {}, ready: false, misses: 0, until: 0 };
    try {
      Object.assign(this.d, JSON.parse(readFileSync(file, "utf8")));
    } catch (e) {
      if (e.code !== "ENOENT") this.damaged = true;
    }
  }
  save(patch = {}) {
    Object.assign(this.d, patch);
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(`${this.file}.new`, JSON.stringify(this.d, null, 2), { mode: 0o600 });
    renameSync(`${this.file}.new`, this.file);
  }

  secret(name) {
    try {
      return this.d[name] ? this.vault.open(this.d[name]) : null;
    } catch {
      return null; // sealed by another Windows user, or damaged: the owner enters the key again
    }
  }
  setSecret(name, text) {
    this.save({ [name]: this.vault.seal(text) });
  }
  /** Shared by the app and its keeper, nobody else. */
  token() {
    let t = this.secret("token");
    if (!t) this.setSecret("token", (t = randomBytes(32).toString("hex")));
    return t;
  }

  hasPin() {
    return !!this.d.pin;
  }
  setPin(pin) {
    const problem = pinProblem(pin);
    if (problem) throw new Error(problem);
    const salt = randomBytes(16);
    this.save({ pin: { salt: salt.toString("hex"), hash: hash(pin, salt).toString("hex") }, misses: 0, until: 0 });
  }
  /** Seconds to wait before the next try. */
  wait() {
    // a clock set back must not lock the owner out for longer than the longest wait
    return Math.max(0, Math.ceil(Math.min(this.d.until - this.now(), LONGEST) / 1000));
  }
  /** → true, or throws with what to tell the person. `kind`: "pin", or "key" for a forgotten PIN. */
  try(kind, text) {
    const wait = this.wait();
    if (wait) throw new Error(`Too many tries. Wait ${wait} seconds`);
    // counted before checking, so pulling the plug doesn't give a free try
    const misses = this.d.misses + 1;
    this.save({ misses, until: misses >= TRIES ? this.now() + Math.min(LONGEST, WAIT * 2 ** (misses - TRIES)) : 0 });
    const right = kind === "key" ? !!this.secret("key") && same(text, this.secret("key")) : !!this.d.pin && timingSafeEqual(hash(String(text), Buffer.from(this.d.pin.salt, "hex")), Buffer.from(this.d.pin.hash, "hex"));
    if (right) {
      this.save({ misses: 0, until: 0 });
      return true;
    }
    throw new Error(this.wait() ? `Wrong. Wait ${this.wait()} seconds` : `Wrong. ${TRIES - misses} ${TRIES - misses === 1 ? "try" : "tries"} left`);
  }
}
const hash = (pin, salt) => scryptSync(pin, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 2 ** 20 });
