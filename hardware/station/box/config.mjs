// Settings for the unattended print station. They live in ~/.mesticker-station/env next to MCP_SECRET
// (never in the repo, never printed). Every one except MCP_SECRET is optional.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const l = line.replace(/^\uFEFF/, "").trim(); // Notepad may add a byte-order mark
    const i = l.indexOf("=");
    if (!l || l.startsWith("#") || i < 1) continue;
    out[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  }
  return out;
}

const S = 1000;
/** Every wait in the program, in ms. Tests shrink them. */
export const TIMES = {
  poll: 5 * S, //            looking at an idle printer
  jobPoll: 2 * S, //         looking at a printing one
  claimBusy: 3 * S, //       asking for the next order while the room is busy
  claimIdle: 10 * S, //      and when it isn't
  goneGrace: 20 * S, //      off USB this long before doing anything about it
  idleWait: 45 * S, //       for the printer to settle after a cancel
  relinkPause: 2.5 * S, //   between dropping USB and opening it again
  relink: 60 * S, //         trying to get USB back in the middle of a sheet
  normalPrint: 330 * S, //   a sheet takes 220-230 s: with no contact, never touch the power before this
  off: 25 * S, //            for the printer to go off after the button
  settle: 6 * S, //          once off, before looking again (it may still be shutting down)
  boot: 75 * S, //           for it to come up after the button
  plugOff: 10 * S,
  helpAgain: 10 * 60 * S, // same problem, same alert: at most this often
  retryAfterHelp: 5 * 60 * S,
  downloadGiveUp: 10 * 60 * S,
  report: 120 * S,
  usbCall: 25 * S,
  chunk: 120, //             between the pieces of a sheet on their way to the printer (the vendor's pace)
};
/** What the speed test tries, slowest first. */
export const PACES = [120, 60, 30, 10, 0];

/** No change in what the printer is doing for this long = hung. By stage (SUB_STATE in protocol.mjs), ms. */
export const STAGE_LIMITS = {
  upload: 60 * S,
  3002: 60 * S, 3014: 90 * S, 3015: 90 * S, 3016: 90 * S, // receiving, rendering, initializing, decoding
  3022: 240 * S, 3023: 240 * S, //                           heating, cooling
  3030: 300 * S, //                                          cutting
  default: 180 * S,
};

export function loadConfig(path = process.env.STATION_CONFIG || join(homedir(), ".mesticker-station", "env")) {
  let env;
  try {
    env = parseEnv(readFileSync(path, "utf8"));
  } catch {
    throw new Error(`No settings file at ${path}. Create it with the line MCP_SECRET=<station key>.`);
  }
  if (!env.MCP_SECRET) throw new Error(`MCP_SECRET is missing from ${path}.`);
  return configFrom(env);
}

/** The same settings from anywhere (the Booth app keeps them itself, with the key encrypted). */
export function configFrom(env) {
  const num = (k, d) => (env[k] !== undefined && env[k] !== "" && Number.isFinite(Number(env[k])) ? Number(env[k]) : d);
  return {
    key: env.MCP_SECRET,
    base: (env.BOOTH_URL || "https://mesticker.fun").replace(/\/$/, ""),
    dir: join(env.STATION_DIR || join(homedir(), "MeSticker Orders"), "station"),
    port: num("STATION_PORT", 4747),
    includeUnverified: env.INCLUDE_UNVERIFIED === "1",
    ahead: num("ORDERS_AHEAD", 2),
    tray: num("PAPER_SHEETS", 18),
    ribbon: num("RIBBON_SHEETS", 36),
    warnAt: num("WARN_AT", 5),
    cyclesPerHour: num("POWER_CYCLES_PER_HOUR", 3),
    button: {
      type: (env.BUTTON_TYPE || "none").toLowerCase(), // none | switchbot | http
      address: env.BUTTON_ADDRESS || "",
      url: env.BUTTON_URL || "",
      python: env.PYTHON || (process.platform === "win32" ? "py" : "python3"),
      offHold: num("BUTTON_OFF_HOLD", 3), // seconds held to switch off; 0 = a quick press
      onHold: num("BUTTON_ON_HOLD", 0),
    },
    plug: {
      type: (env.PLUG_TYPE || "none").toLowerCase(), // none | shelly
      host: env.PLUG_HOST || "",
      id: num("PLUG_SWITCH", 0),
    },
    t: TIMES,
    limits: STAGE_LIMITS,
  };
}
