import { alertPhone } from "@/lib/admin/push";
import { fixFor } from "@/lib/admin/rules";
import { loadStationReport, queueStats, type QueueStats } from "@/lib/booth-queue";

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
}

const ids = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|cs_(live|test)_[A-Za-z0-9]+/gi;
const clean = (s: string | null | undefined, max = 120) => (s ? s.replace(ids, "…").slice(0, max) : null);
const mins = (s: number) => (s < 90 ? `${s}s` : `${Math.round(s / 60)} min`);

export async function stationHealth(): Promise<StationHealth> {
  const [station, queue] = await Promise.all([loadStationReport().catch(() => null), queueStats()]);
  const problems: string[] = [];
  const heartbeat = station?.secondsAgo ?? null;
  const offline = heartbeat == null || heartbeat > Math.max(HEARTBEAT_STALE_SECONDS, (station?.nextBeat ?? 0) + 60);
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

  const state: FloorState = !station && queue.waiting === 0 && queue.printing === 0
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
    urgent: problems.length > 0 && (queue.waiting > 0 || queue.printing > 0 || queue.failedLastHour > 0),
    problems,
    heartbeatSeconds: heartbeat,
    connected: station ? station.connected : null,
    connection: station?.kind ?? null,
    printer: clean(station?.printer, 80),
    autoPrint: station ? station.auto : null,
    printingNow: station?.current ? `sheet ${station.current.sheet} of ${station.current.sheets}: ${clean(station.current.text, 60)}` : null,
    queue: { ...queue, lastFailure: clean(queue.lastFailure, 100) },
  };
}

/** One runtime-log line: info when all is well, a warning when something needs a person. */
export function logHealth(h: StationHealth, why: string) {
  const line = `[station-health] ${JSON.stringify({ why, state: h.state, urgent: h.urgent, problems: h.problems, hb: h.heartbeatSeconds, printer: h.printer, auto: h.autoPrint, waiting: h.queue.waiting, oldestWait: h.queue.oldestWaitSeconds, printing: h.queue.printing, printingFor: h.queue.printingSeconds, done1h: h.queue.doneLastHour, failed1h: h.queue.failedLastHour, paid1h: h.queue.paidLastHour })}`;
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
    if (h.state === "offline" && (h.queue.waiting > 0 || h.queue.printing > 0)) {
      logHealth(h, why);
      await tellPhone(h);
    }
  } catch (e) {
    console.error("[station-health] check failed:", e instanceof Error ? e.message : e);
  }
}

/**
 * The same bad news on the owner's phone (when they turned alerts on in /admin). A printer that needs a
 * person is worth it any time; a quiet station only while a paid order waits. Our own words only: the
 * station's report can be posted by anyone while the queue is open.
 */
export async function tellPhone(h: StationHealth) {
  const held = h.queue.waiting + h.queue.printing;
  if (h.state === "offline") {
    if (held) await alertPhone({ kind: "offline", title: "The print station is offline", body: `${held} paid order${held > 1 ? "s are" : " is"} waiting. Wake the booth laptop and open the print page.` });
  } else if (h.state === "attention" && h.problems[0]) await alertPhone({ kind: "printer", title: "The printer needs you", body: fixFor(h.problems[0]), about: h.problems[0] });
}
