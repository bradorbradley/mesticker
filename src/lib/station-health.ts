import { loadStationReport, queueStats, type QueueStats } from "@/lib/booth-queue";
import { paidNotQueued } from "@/lib/booth-paid";
import { LOW_SUPPLY } from "@/lib/supplies";

/**
 * One plain answer to "is the print floor OK right now?", built from the station's heartbeat
 * (what /booth/admin on the printer laptop last reported) and the print queue.
 *
 * Used three ways:
 *  - GET /api/booth/health returns it (no order ids, no images, no station log), so a watcher
 *    can check the floor without the station key.
 *  - The station's heartbeat writes it to the runtime log once a minute and whenever the
 *    station's state changes, as one `[station-health]` line (warning level when something is wrong),
 *    so it can be read from the Vercel logs too.
 *  - The booth's order routes log a `[station-health]` warning when a paid order is waiting on a
 *    station that has gone quiet, because a station that's off can't report that itself.
 *
 * It also counts payments whose order never reached the queue (src/lib/booth-paid.ts), which
 * no station can see: those come first, since a guest has paid and nothing will print.
 */

/** No heartbeat for this long: the admin page is closed, the laptop slept or lost Wi-Fi. */
export const HEARTBEAT_STALE_SECONDS = 45;
/** A paid order this old that nothing has started: the station isn't claiming. */
const WAIT_STUCK_SECONDS = 90;
/** One sheet normally takes ~7 minutes claim to cut; past this per sheet it's jammed or the station died mid-print. */
const SHEET_STUCK_SECONDS = 600;

export type FloorState = "printing" | "ready" | "paused" | "attention" | "offline" | "unknown";

export interface StationHealth {
  at: string;
  state: FloorState;
  /** something is wrong and a paid order is waiting, printing or just failed */
  urgent: boolean;
  /** what's wrong, in plain words, most important first */
  problems: string[];
  heartbeatSeconds: number | null;
  connected: boolean | null;
  connection: string | null;
  printer: string | null;
  autoPrint: boolean | null;
  printingNow: string | null;
  queue: QueueStats;
  /** guests who paid more than 2 min ago whose order never reached the print queue */
  paidNotQueued: number;
  /** sheets and prints left by the admin page's count; null when nobody set it */
  paperLeft: number | null;
  inkLeft: number | null;
  /** what kind of device the station is ("Windows laptop", "iPhone"…), from its browser; null before it reports */
  device: string | null;
}

const ids = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|cs_(live|test)_[A-Za-z0-9]+/gi;
const clean = (s: string | null | undefined, max = 120) => (s ? s.replace(ids, "…").slice(0, max) : null);
const deviceOf = (agent: string | null | undefined) =>
  !agent ? null
    : /iPhone/.test(agent) ? "iPhone"
    : /iPad/.test(agent) ? "iPad"
    : /Android/.test(agent) ? "Android phone"
    : /Windows/.test(agent) ? "Windows laptop"
    : /CrOS/.test(agent) ? "Chromebook"
    : /Macintosh|Mac OS X/.test(agent) ? "Mac"
    : "Browser";
const mins = (s: number) => (s < 90 ? `${s}s` : `${Math.round(s / 60)} min`);

export async function stationHealth(): Promise<StationHealth> {
  const [station, queue, missing] = await Promise.all([
    loadStationReport().catch(() => null),
    queueStats(),
    paidNotQueued().catch(() => ({ count: 0, oldestSeconds: null, sheets: 0 })),
  ]);
  const problems: string[] = [];
  if (missing.count)
    problems.push(
      `${missing.count === 1 ? "A guest" : `${missing.count} guests`} paid ${mins(missing.oldestSeconds ?? 0)} ago and the order never reached the print queue (${missing.sheets} sheet${missing.sheets > 1 ? "s" : ""}): check the booth screen, or refund in Stripe`
    );
  const heartbeat = station?.secondsAgo ?? null;
  const offline = heartbeat == null || heartbeat > HEARTBEAT_STALE_SECONDS;
  const busy = queue.printing > 0 && (queue.printingSeconds ?? 0) <= SHEET_STUCK_SECONDS * Math.max(1, queue.printingSheets);

  if (offline) problems.push(heartbeat == null ? "Print station has never checked in" : `Print station quiet for ${mins(heartbeat)} (admin page closed, laptop asleep or offline)`);
  if (queue.printing > 0 && !busy) problems.push(`An order has been printing for ${mins(queue.printingSeconds ?? 0)} (${queue.printingSheets} sheet${queue.printingSheets > 1 ? "s" : ""}): jam, paper out or the station stopped mid-print`);
  if (!offline && station) {
    if (!station.connected) problems.push("Printer not connected to the station");
    else if (!station.current && station.printer && station.printer !== "Ready") problems.push(`Printer needs attention: ${clean(station.printer.replace(/^Needs attention:\s*/i, ""), 80)}`);
    if (!station.auto && queue.waiting > 0) problems.push(`Auto-print is paused with ${queue.waiting} paid order${queue.waiting > 1 ? "s" : ""} waiting`);
  }
  if (queue.waiting > 0 && queue.printing === 0 && (queue.oldestWaitSeconds ?? 0) > WAIT_STUCK_SECONDS && !problems.length)
    problems.push(`${queue.waiting} paid order${queue.waiting > 1 ? "s" : ""} waiting ${mins(queue.oldestWaitSeconds ?? 0)} and nothing printing`);
  if (queue.failedLastHour > 0) problems.push(`${queue.failedLastHour} order${queue.failedLastHour > 1 ? "s" : ""} failed in the last hour${queue.lastFailure ? `: ${clean(queue.lastFailure, 100)}` : ""}`);
  // supplies last: low is worth knowing, but never hides a stuck order
  const paper = station?.paperLeft ?? null;
  const ink = station?.inkLeft ?? null;
  if (station && !offline) {
    if (paper != null && paper <= LOW_SUPPLY) problems.push(paper === 0 ? "Out of paper by the station's count: load more and tap Loaded on the admin page" : `Paper low: ${paper} sheet${paper > 1 ? "s" : ""} left in the printer`);
    if (ink != null && ink <= LOW_SUPPLY) problems.push(ink === 0 ? "Ink may be out by the station's count: swap the cartridge and tap New ink" : `Ink low: about ${ink} print${ink > 1 ? "s" : ""} left`);
  }

  const state: FloorState = !station && queue.waiting === 0 && queue.printing === 0 && !missing.count
    ? "unknown"
    : offline
      ? "offline"
      : queue.printing > 0 || station?.current
        ? busy || station?.current ? "printing" : "attention"
        : !station?.connected || (station.printer && station.printer !== "Ready")
          ? "attention"
          : !station.auto
            ? "paused"
            : "ready";

  return {
    at: new Date().toISOString(),
    state,
    urgent: problems.length > 0 && (missing.count > 0 || queue.waiting > 0 || queue.printing > 0 || queue.failedLastHour > 0),
    problems,
    heartbeatSeconds: heartbeat,
    connected: station ? station.connected : null,
    connection: station?.kind ?? null,
    printer: clean(station?.printer, 80),
    autoPrint: station ? station.auto : null,
    printingNow: station?.current ? `sheet ${station.current.sheet} of ${station.current.sheets}: ${clean(station.current.text, 60)}` : null,
    queue: { ...queue, lastFailure: clean(queue.lastFailure, 100) },
    paidNotQueued: missing.count,
    paperLeft: offline ? null : paper,
    inkLeft: offline ? null : ink,
    device: deviceOf(station?.agent),
  };
}

/** One runtime-log line: info when all is well, a warning when something needs a person. */
export function logHealth(h: StationHealth, why: string) {
  const line = `[station-health] ${JSON.stringify({ why, state: h.state, urgent: h.urgent, problems: h.problems, hb: h.heartbeatSeconds, printer: h.printer, auto: h.autoPrint, waiting: h.queue.waiting, oldestWait: h.queue.oldestWaitSeconds, printing: h.queue.printing, printingFor: h.queue.printingSeconds, done1h: h.queue.doneLastHour, failed1h: h.queue.failedLastHour, paid1h: h.queue.paidLastHour, missing: h.paidNotQueued, paper: h.paperLeft, ink: h.inkLeft })}`;
  if (h.problems.length) console.warn(line);
  else console.log(line);
}

/**
 * From the booth's own routes: if a paid order is waiting while the station is quiet, say so in the
 * log (at most once a minute per server instance), since a station that's off can't report it.
 */
let lastQuietCheck = 0;
export async function warnIfStationQuiet(why: string) {
  const now = Date.now();
  if (now - lastQuietCheck < 60_000) return;
  lastQuietCheck = now;
  try {
    const h = await stationHealth();
    if (h.state === "offline" && (h.queue.waiting > 0 || h.queue.printing > 0)) logHealth(h, why);
  } catch (e) {
    console.error("[station-health] check failed:", e instanceof Error ? e.message : e);
  }
}
