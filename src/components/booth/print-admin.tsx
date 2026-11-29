"use client";

/**
 * Booth admin: this device holds the printer (USB or Bluetooth) and prints every paid
 * order by itself. It replaces the laptop station: claim from the queue → server builds
 * the sheet + cut path (/api/booth/print-job) → send to the PixCut S1 → mark done.
 *
 * The connection lives in this page, so the booth itself opens on top of it (an iframe)
 * instead of in another tab: a tab in the background gets suspended and stops printing.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import * as usb from "../../../hardware/station/pixcut/webusb.mjs";
import * as ble from "../../../hardware/station/pixcut/ble.mjs";
import * as fast from "../../../hardware/station/pixcut/stream.mjs";
import { PixCut, describeAlerts } from "../../../hardware/station/pixcut/protocol.mjs";
import type { QueueOrder } from "@/lib/booth-queue";
import { LOW_SUPPLY, PRINTS_PER_INK, SHEETS_PER_LOAD } from "@/lib/supplies";
import type { StationHealth } from "@/lib/station-health";

type Status = { state: number; sub: number; alerts: number[]; label: string; subLabel: string };
type JobUpdate = { phase: string; text: string; progress?: number };
type Printer = {
  status(): Promise<Status>;
  printAndCut(jpeg: Uint8Array, plt: Uint8Array, o: { onStatus: (s: JobUpdate) => void }): Promise<{ jobId: number }>;
};
type Kind = "USB" | "Bluetooth" | "Fast Bluetooth";
type Link = { kind: Kind; printer: Printer; close: () => Promise<void> };
type Current = { id: string; sheet: number; sheets: number; text: string; progress: number | null; preview?: string };
type PrintJob = { ok: boolean; issues: string[]; jpeg?: string; plt?: string; preview?: string; error?: string };

const KEY = "mesticker-station-key";
/** "Open booth" opens tonight's event booth; the regular one is under Behind the scenes. */
const BOOTH_PATH = "/booth/christmascarol";
const PAPER_KEY = "mesticker-paper-left";
/** Set once this browser has held the printer: only the station reports station state. */
const STATION_FLAG = "mesticker-is-station";
const TABS_CHANNEL = "mesticker-station-tabs";
/** a tab with the printer says so every 2s; this long without hearing it, that tab is gone */
const OTHER_TAB_GONE_MS = 8000;
const INK_KEY = "mesticker-ink-left";
const readCount = (k: string): number | null => {
  try {
    const v = localStorage.getItem(k);
    const n = v == null || v === "" ? NaN : Number(v);
    return Number.isFinite(n) ? Math.max(0, Math.round(n)) : null;
  } catch {
    return null;
  }
};
const saveCount = (k: string, n: number | null) => {
  try {
    if (n == null) localStorage.removeItem(k);
    else localStorage.setItem(k, String(n));
  } catch {}
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const printedKey = (id: string) => `mesticker-printed:${id}`;
const printedSheets = (id: string): number[] => {
  try {
    return JSON.parse(localStorage.getItem(printedKey(id)) ?? "[]");
  } catch {
    return [];
  }
};
const sheetsOf = (o: QueueOrder) => Math.max(o.guides.length, ...o.items.map((it) => (it.sheet ?? 0) + 1), 1);
const ago = (iso: string | null) => {
  if (!iso) return "";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

export default function PrintAdmin() {
  const [key, setKey] = useState<string | null>(null);
  const [keyDraft, setKeyDraft] = useState("");
  const [can, setCan] = useState({ usb: false, ble: false, fast: false });
  const [link, setLink] = useState<Link | null>(null);
  const [printerLine, setPrinterLine] = useState("Not connected");
  const [connecting, setConnecting] = useState(false);
  const [auto, setAutoState] = useState(true);
  const setAuto = (on: boolean) => {
    setAutoState(on);
    try {
      localStorage.setItem("mesticker-auto-print", on ? "1" : "0");
    } catch {}
  };
  useEffect(() => {
    try {
      if (localStorage.getItem("mesticker-auto-print") === "0") setAutoState(false);
    } catch {}
  }, []);
  const [eventFree, setEventFree] = useState<boolean | null>(null);
  const [savingEvent, setSavingEvent] = useState(false);
  const [current, setCurrent] = useState<Current | null>(null);
  const [orders, setOrders] = useState<QueueOrder[]>([]);
  const [queueError, setQueueError] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [booth, setBooth] = useState<string | null>(null);
  const [beatOk, setBeatOk] = useState<boolean | null>(null);
  // Only the device that holds the printer is the station. Any other device (the owner's phone) shows the
  // station's own last report instead of its own, and never sends a heartbeat that would overwrite it.
  const [isStation, setIsStationState] = useState(false);
  useEffect(() => {
    try {
      setIsStationState(localStorage.getItem(STATION_FLAG) === "1");
    } catch {}
  }, []);
  const setIsStation = useCallback((on: boolean) => {
    try {
      if (on) localStorage.setItem(STATION_FLAG, "1");
      else localStorage.removeItem(STATION_FLAG);
    } catch {}
    setIsStationState(on);
  }, []);
  const [remote, setRemote] = useState<StationHealth | null>(null);
  const [remoteErr, setRemoteErr] = useState(false);
  // Two admin tabs on the station laptop: only the one holding the printer reports. It says so to the other
  // tabs of this browser every few seconds; a tab that hears it stays quiet and shows the station like a phone does.
  const [otherTab, setOtherTab] = useState(false);
  const heardPrinterAt = useRef(0);
  // paper and ink: the printer doesn't report them, so this page counts (set on load/swap, one less per sheet)
  const [paper, setPaperState] = useState<number | null>(null);
  const [ink, setInkState] = useState<number | null>(null);
  useEffect(() => {
    setPaperState(readCount(PAPER_KEY));
    setInkState(readCount(INK_KEY));
  }, []);
  const setPaper = (n: number) => {
    const v = Math.max(0, Math.min(99, Math.round(n)));
    saveCount(PAPER_KEY, v);
    setPaperState(v);
  };
  const setInk = (n: number) => {
    const v = Math.max(0, Math.min(99, Math.round(n)));
    saveCount(INK_KEY, v);
    setInkState(v);
  };
  const usedSheet = useCallback(() => {
    const less = (k: string) => (n: number | null) => {
      const v = n == null ? null : Math.max(0, n - 1);
      saveCount(k, v);
      return v;
    };
    setPaperState(less(PAPER_KEY));
    setInkState(less(INK_KEY));
  }, []);

  // the print loop reads these, so it never works from a stale render
  const live = useRef({ key, link, auto, station: isStation, working: false });
  live.current = { ...live.current, key, link, auto, station: isStation };

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel(TABS_CHANNEL);
    ch.onmessage = (e) => {
      if (e.data === "has-printer" && !live.current.link) {
        heardPrinterAt.current = Date.now();
        setOtherTab(true);
      }
    };
    const t = setInterval(() => {
      if (live.current.link) ch.postMessage("has-printer");
      else if (heardPrinterAt.current && Date.now() - heardPrinterAt.current > OTHER_TAB_GONE_MS) {
        heardPrinterAt.current = 0;
        setOtherTab(false);
      }
    }, 2000);
    return () => {
      clearInterval(t);
      ch.close();
    };
  }, []);
  const lastDevice = useRef<{ kind: Kind; device: unknown } | null>(null);

  const reportRef = useRef<() => Record<string, unknown>>(() => ({}));
  const alertsRef = useRef<string[]>([]);
  const printedCount = useRef(0);
  const say = useCallback((line: string) => setLog((l) => [`${new Date().toLocaleTimeString()}  ${line}`, ...l].slice(0, 100)), []);

  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("key");
    if (fromUrl) {
      localStorage.setItem(KEY, fromUrl);
      window.history.replaceState(null, "", window.location.pathname);
    }
    setKey(fromUrl ?? localStorage.getItem(KEY));
    setCan({ usb: usb.supported(), ble: ble.supported(), fast: fast.supported() });
  }, []);

  // keep the screen on: a sleeping phone drops the printer
  useEffect(() => {
    let lock: { release(): Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<{ release(): Promise<void> }> } };
    const hold = async () => {
      if (document.visibilityState !== "visible" || !nav.wakeLock) return;
      try {
        lock = await nav.wakeLock.request("screen");
      } catch {
        /* low battery mode etc. */
      }
    };
    hold();
    document.addEventListener("visibilitychange", hold);
    return () => {
      document.removeEventListener("visibilitychange", hold);
      lock?.release().catch(() => {});
    };
  }, []);

  const api = useCallback(async (path: string, init?: RequestInit) => {
    const res = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(live.current.key ? { authorization: `Bearer ${live.current.key}` } : {}) } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? `Server said ${res.status}`);
    return data;
  }, []);
  const queue = useCallback((body: Record<string, unknown>) => api("/api/booth/queue", { method: "POST", body: JSON.stringify(body) }), [api]);

  const open = useCallback(async (kind: Kind, device: unknown): Promise<Link> => {
    if (kind === "USB") {
      const { io, close } = await usb.openPrinter(device as never);
      return { kind, printer: new PixCut(io) as unknown as Printer, close };
    }
    if (kind === "Fast Bluetooth") {
      const { printer, close } = await fast.openPrinter();
      return { kind, printer: printer as unknown as Printer, close };
    }
    const { printer, close } = await ble.openPrinter(device as never);
    return { kind, printer: printer as unknown as Printer, close };
  }, []);

  async function connect(kind: Kind) {
    setConnecting(true);
    try {
      await live.current.link?.close().catch(() => {});
      setLink(null);
      const device = kind === "USB" ? ((await usb.findGranted()) ?? (await usb.requestPrinter())) : kind === "Fast Bluetooth" ? null : await ble.requestPrinter();
      const next = await open(kind, device);
      const st = await next.printer.status();
      lastDevice.current = { kind, device };
      setLink(next);
      setIsStation(true);
      setPrinterLine(statusLine(st));
      say(`Printer connected by ${kind}`);
    } catch (e) {
      say(`Couldn't connect by ${kind}: ${msg(e)}`);
    } finally {
      setConnecting(false);
    }
  }

  // On load (and after a refresh): take back the USB printer this browser was already allowed to use,
  // with no click and no pop-up. Only the very first connection on a laptop needs the Connect button.
  const autoTried = useRef(false);
  useEffect(() => {
    if (autoTried.current) return;
    autoTried.current = true;
    (async () => {
      try {
        const device = await usb.findGranted();
        if (!device || live.current.link) return;
        const next = await open("USB", device);
        const st = await next.printer.status();
        lastDevice.current = { kind: "USB", device };
        setLink(next);
        setIsStation(true);
        setPrinterLine(statusLine(st));
        say("Printer reconnected by USB (automatic)");
      } catch (e) {
        say(/claim/i.test(msg(e))
          ? "The printer is busy in another tab or app on this computer. Use that tab, or close it and tap Connect USB here."
          : `Couldn't reconnect by itself: ${msg(e)}. Tap Connect USB.`);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const statusLine = (st: Status) => (st.alerts.length ? `Needs attention: ${describeAlerts(st.alerts)}` : st.state === 20 || st.state === 30 ? "Ready" : `${st.label} · ${st.subLabel}`);

  /** Print every sheet of one claimed order. */
  const runOrder = useCallback(
    async (order: QueueOrder, l: Link) => {
      const total = sheetsOf(order);
      const t0 = Date.now();
      let sent = false; // true once a sheet's data is fully in the printer
      try {
        for (let s = 0; s < total; s++) {
          if (printedSheets(order.id).includes(s)) continue;
          // cancelled while it waited or between sheets: stop here, print nothing more of it
          const { status } = await queue({ action: "check", id: order.id }).catch(() => ({ status: "printing" }));
          if (status !== "printing") {
            say(`Order ${order.id.slice(-6)} was cancelled: not printed`);
            return;
          }
          sent = false;
          setCurrent({ id: order.id, sheet: s + 1, sheets: total, text: "Getting the sheet ready", progress: null });
          const job: PrintJob = await api(`/api/booth/print-job?id=${encodeURIComponent(order.id)}&sheet=${s}${l.kind !== "USB" ? "&light=1" : ""}`);
          if (!job.ok || !job.jpeg || !job.plt) throw new Error(`Sheet ${s + 1} failed its check: ${job.issues.join("; ")}`);
          setCurrent({ id: order.id, sheet: s + 1, sheets: total, text: "Sending to printer", progress: 0, preview: job.preview });
          queue({ action: "progress", id: order.id, stage: "printing", detail: "sending to the printer" }).catch(() => {});
          say(`  ${Math.round((Date.now() - t0) / 1000)}s  sheet ${s + 1} ready, sending`);
          let lastText = "";
          await l.printer.printAndCut(unb64(job.jpeg), unb64(job.plt), {
            onStatus: (u) => {
              if (u.phase === "upload" && (u.progress ?? 0) >= 1) sent = true;
              if (u.phase === "run") sent = true;
              // every change in what the printer is doing: timed in the log, and shown on the guest's screen
              const text = u.phase === "upload" ? "sending to the printer" : u.text.replace(/^job \d+: /, "");
              if (text !== lastText) {
                lastText = text;
                say(`  ${Math.round((Date.now() - t0) / 1000)}s  ${text}`);
                queue({ action: "progress", id: order.id, stage: "printing", detail: text.split(" · ").slice(0, 2).join(" · ") }).catch(() => {});
              }
              setCurrent((c) => c && { ...c, text: u.phase === "upload" ? "Sending to printer" : u.text.replace(/^job \d+: /, ""), progress: u.phase === "upload" ? (u.progress ?? 0) : null });
            },
          });
          localStorage.setItem(printedKey(order.id), JSON.stringify([...printedSheets(order.id), s]));
          printedCount.current += 1;
          usedSheet();
        }
        await queue({ action: "done", id: order.id });
        localStorage.removeItem(printedKey(order.id));
        say(`Order ${order.id.slice(-6)} printed: ${total} sheet${total > 1 ? "s" : ""} in ${Math.round((Date.now() - t0) / 1000)}s`);
      } catch (e) {
        // nothing reached the printer and it's early: back in line. Otherwise stop and show it, so a sheet never prints twice by itself.
        const retry = !sent && order.attempts < 3;
        say(`Order ${order.id.slice(-6)} ${retry ? "will retry" : "FAILED"}: ${msg(e)}`);
        await queue({ action: retry ? "requeue" : "failed", retry: true, id: order.id, error: msg(e).slice(0, 300) }).catch(() => {});
        if (retry) await sleep(4000);
      } finally {
        setCurrent(null);
      }
    },
    [api, queue, say, usedSheet]
  );

  // heartbeat: what this station sees, for the owner (and remote help) to read. On its own timer, not in
  // the print loop, so it keeps going while a sheet prints (several minutes) and a quiet station means a dead one.
  // Each beat is set after the last one's reply, not with setInterval: Chrome slows a repeating timer on a
  // hidden page (lid closed, screen off) to once a minute after 5 minutes, which would read as a dead station.
  // No key needed, like the print loop: a station without one still prints, so it has to report too.
  useEffect(() => {
    let alive = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    const beat = async () => {
      // a device that has never held the printer doesn't speak for the station, and neither does a
      // second tab while another tab of this browser has the printer
      const quietTab = !live.current.link && Date.now() - heardPrinterAt.current < OTHER_TAB_GONE_MS;
      if (live.current.link || (live.current.station && !quietTab)) {
        const ok = await queue({ action: "report", report: reportRef.current() }).then(
          () => true,
          () => false
        );
        if (!alive) return;
        setBeatOk(ok);
      }
      if (alive) t = setTimeout(beat, 5000);
    };
    beat();
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [key, queue]);

  // not the station: read what the station last reported (the same answer /api/booth/health gives a watcher)
  useEffect(() => {
    if (link || (isStation && !otherTab)) {
      setRemote(null);
      return;
    }
    let alive = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const r = await fetch("/api/booth/health", { cache: "no-store" });
        const h = (await r.json()) as StationHealth;
        if (alive && h && typeof h.state === "string") {
          setRemote(h);
          setRemoteErr(false);
        }
      } catch {
        if (alive) setRemoteErr(true);
      }
      if (alive) t = setTimeout(tick, 4000);
    };
    tick();
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [link, isStation, otherTab]);

  // the loop: refresh the list, keep the printer, print what's paid
  useEffect(() => {
    let alive = true;
    (async () => {
      while (alive) {
        try {
          const { orders } = await api("/api/booth/queue");
          if (alive) {
            setOrders(orders);
            setQueueError("");
          }
          const ev = await fetch("/api/booth/event", { cache: "no-store" }).then((r) => r.json());
          if (alive && !savingRef.current) setEventFree(ev.free === true);
        } catch (e) {
          if (alive) setQueueError(msg(e));
        }
        const { link: l, auto: on } = live.current;
        if (!l && lastDevice.current && !live.current.working) {
          // dropped (phone slept, cable bumped): take it back without a tap when the browser allows
          try {
            const { kind, device } = lastDevice.current;
            const dev = kind === "USB" ? ((await usb.findGranted()) ?? device) : device;
            const next = await open(kind, dev);
            await next.printer.status();
            setLink(next);
            say("Printer reconnected");
          } catch {
            setPrinterLine("Printer connection lost. Trying again… (tap Connect if this stays)");
          }
        } else if (l && !live.current.working) {
          live.current.working = true;
          try {
            const st = await l.printer.status();
            setPrinterLine(statusLine(st));
            alertsRef.current = st.alerts.map(String);
            const ready = (st.state === 20 || st.state === 30) && !st.alerts.length;
            if (ready && on) {
              const { order } = await queue({ action: "claim" });
              if (order) await runOrder(order, l);
            }
          } catch (e) {
            if (/lost|disconnect|GATT|no reply|device/i.test(msg(e))) {
              await l.close().catch(() => {});
              setLink(null);
              setPrinterLine("Printer connection lost. Trying again…");
              say(`Printer dropped: ${msg(e)}`);
            } else say(msg(e));
          } finally {
            live.current.working = false;
          }
        }
        await sleep(2500);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const savingRef = useRef(false);
  async function saveEvent(free: boolean) {
    savingRef.current = true;
    setSavingEvent(true);
    setEventFree(free);
    try {
      const r = await api("/api/booth/event", { method: "POST", body: JSON.stringify({ free }) });
      setEventFree(r.free === true);
      say(r.free ? "Free event ON: booths skip payment, everything prints" : "Free event OFF: guests pay again");
    } catch (e) {
      setEventFree(!free);
      say(`Couldn't change the event: ${msg(e)}`);
    } finally {
      savingRef.current = false;
      setSavingEvent(false);
    }
  }

  async function reprint(o: QueueOrder) {
    if (!window.confirm(`Print order ${o.id.slice(-6)} again? Uses ${sheetsOf(o)} sheet(s) of paper.`)) return;
    localStorage.removeItem(printedKey(o.id));
    await queue({ action: "requeue", id: o.id }).catch((e) => say(msg(e)));
  }

  if (key === null && false) {
    return (
      <main className="booth min-h-dvh">
        <div className="mx-auto max-w-md space-y-4 p-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/booth/mascot.webp" alt="" className="die-cut mx-auto h-32 object-contain" />
          <h1 className="font-fun text-center text-3xl font-bold">
            <span className="pop">Print floor</span>
          </h1>
          <p className="text-center text-sm font-semibold text-[var(--ink-2)]">Enter the station key to run the printer from this device.</p>
          <input className="w-full select-text rounded-2xl border-2 border-[#e4dcff] bg-white p-3 text-base" type="password" placeholder="Station key" value={keyDraft} onChange={(e) => setKeyDraft(e.target.value)} />
          <button
            className="btn btn-main w-full"
            disabled={!keyDraft.trim()}
            onClick={() => {
              localStorage.setItem(KEY, keyDraft.trim());
              setKey(keyDraft.trim());
            }}
          >
            Continue
          </button>
        </div>
      </main>
    );
  }

  const waiting = orders.filter((o) => o.status === "queued" && o.id !== current?.id && o.verified);
  reportRef.current = () => ({ connected: !!link, kind: link?.kind ?? null, printer: link ? printerLine : "Not connected", alerts: alertsRef.current, auto, current: current && { id: current.id, sheet: current.sheet, sheets: current.sheets, text: current.text }, waiting: waiting.length, printedThisSession: printedCount.current, paperLeft: paper, inkLeft: ink, log: log.slice(0, 15) });
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  // the one big answer to "is it OK?", colored, with the one thing to tap
  const hero = !link
    ? { emoji: "🔌", tone: "from-red-600 to-pink-600 text-white", title: "Printer not connected", sub: lastDevice.current ? printerLine : "Close StixCut, then tap Connect." }
    : current
      ? { emoji: "🖨️", tone: "from-[#7c5cfc] to-[#d63a83] text-white", title: `Printing sheet ${current.sheet} of ${current.sheets}`, sub: current.text }
      : printerLine !== "Ready"
        ? { emoji: "⚠️", tone: "from-amber-300 to-orange-400 text-[var(--ink)]", title: "Printer needs attention", sub: printerLine }
        : !auto
          ? { emoji: "⏸️", tone: "from-neutral-600 to-neutral-800 text-white", title: "Paused", sub: waiting.length ? `${plural(waiting.length, "paid order")} waiting` : "Nothing prints until you start" }
          : { emoji: "✨", tone: "from-emerald-600 to-teal-600 text-white", title: "Ready to print", sub: waiting.length ? `${waiting.length} waiting, starting…` : "Waiting for the next order" };
  // another device (the owner's phone): the big card is the station's own report, not this device's
  const remoteMode = !link && (!isStation || otherTab);
  const r = remote;
  const who = r?.device ?? "Print station";
  const seen = r?.heartbeatSeconds == null ? null : r.heartbeatSeconds < 90 ? `${r.heartbeatSeconds}s ago` : `${Math.round(r.heartbeatSeconds / 60)} min ago`;
  const remoteHero = !r
    ? { emoji: "📡", tone: "from-neutral-600 to-neutral-800 text-white", title: remoteErr ? "Can't reach the site" : "Checking the station…", sub: remoteErr ? "Check this device's internet" : "One moment" }
    : r.state === "printing"
      ? { emoji: "🖨️", tone: "from-[#7c5cfc] to-[#d63a83] text-white", title: `${who} is printing`, sub: r.printingNow ? `Printing ${r.printingNow}` : "A sheet is printing" }
      : r.state === "ready"
        ? { emoji: "✨", tone: "from-emerald-600 to-teal-600 text-white", title: `${who} is ready`, sub: r.queue.waiting ? `${r.queue.waiting} waiting, starting…` : "Waiting for the next order" }
        : r.state === "paused"
          ? { emoji: "⏸️", tone: "from-neutral-600 to-neutral-800 text-white", title: `${who} is paused`, sub: "Auto-print is off on the station" }
          : r.state === "attention"
            ? { emoji: "⚠️", tone: "from-amber-300 to-orange-400 text-[var(--ink)]", title: `${who} needs attention`, sub: r.problems[0] ?? r.printer ?? "" }
            : r.state === "offline"
              ? { emoji: "🔌", tone: "from-red-600 to-pink-600 text-white", title: `${who} is offline`, sub: seen ? `Last heard from ${seen}` : "It hasn't checked in" }
              : { emoji: "🛰️", tone: "from-neutral-600 to-neutral-800 text-white", title: "No print station yet", sub: "Open this page on the laptop with the printer and connect it" };
  const shown = remoteMode ? remoteHero : hero;
  const stationProblems = remoteMode && r ? r.problems.filter((p) => p !== shown.sub) : [];
  const online = queueError || beatOk === false ? false : beatOk;
  const oldest = waiting.reduce<string | null>((m, o) => (!m || o.createdAt < m ? o.createdAt : m), null);
  const recent = orders.filter((o) => o.status !== "queued").sort((a, b) => (b.doneAt ?? b.claimedAt ?? b.createdAt).localeCompare(a.doneAt ?? a.claimedAt ?? a.createdAt)).slice(0, 12);
  const dot = remoteMode
    ? !r || r.state === "offline" || r.state === "unknown" ? "bg-red-500" : r.state === "printing" ? "bg-violet-500" : r.state === "ready" ? "bg-green-500" : "bg-amber-500"
    : link ? (printerLine === "Ready" ? "bg-green-500" : current ? "bg-violet-500" : "bg-amber-500") : "bg-red-500";
  const heroBtn = "rounded-full bg-white px-6 py-3 font-fun text-lg font-bold text-[var(--ink)] shadow-md active:translate-y-0.5 disabled:opacity-50";
  const ghostBtn = "rounded-full border-2 border-white/70 px-5 py-2.5 font-fun text-base font-semibold disabled:opacity-50";
  const paperNow = remoteMode ? (r?.paperLeft ?? null) : paper;
  const inkNow = remoteMode ? (r?.inkLeft ?? null) : ink;
  const lowPaper = paperNow != null && paperNow <= LOW_SUPPLY;
  const lowInk = inkNow != null && inkNow <= LOW_SUPPLY;
  const stationUp = !!r && r.state !== "offline" && r.state !== "unknown";

  return (
    <main className="booth min-h-dvh">
      <div className="mx-auto max-w-2xl space-y-4 p-4 pb-24">
        <header className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/booth/mascot.webp" alt="" className="die-cut h-12 w-12 shrink-0 object-contain" />
            <div className="min-w-0">
              <h1 className="font-fun text-2xl font-bold leading-none">
                <span className="pop">Print floor</span>
              </h1>
              <p className="truncate text-xs font-semibold text-[var(--ink-2)]">MeSticker booth admin</p>
            </div>
          </div>
          <button className="btn btn-main shrink-0" onClick={() => setBooth(BOOTH_PATH)}>
            🎄 Open booth
          </button>
        </header>

        <section className={`rounded-[28px] bg-gradient-to-br p-5 shadow-lg ${shown.tone}`}>
          <div className="flex items-center gap-4">
            <div className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-white/25 text-4xl">{shown.emoji}</div>
            <div className="min-w-0 flex-1">
              <p className="font-fun text-3xl font-bold leading-tight">{shown.title}</p>
              <p className="text-base font-semibold opacity-90">{shown.sub}</p>
            </div>
          </div>
          {remoteMode && (
            <div className="mt-4 space-y-2">
              {stationProblems.map((p) => (
                <p key={p} className="rounded-2xl bg-white/20 px-3 py-2 text-sm font-bold">
                  {p}
                </p>
              ))}
              <p className="text-xs font-semibold opacity-80">{otherTab ? "Another tab on this computer has the printer. This tab shows it live: close it to keep one." : "This device shows the print station live. It doesn't print itself."}</p>
            </div>
          )}
          {current && (
            <div className="mt-4 flex items-center gap-4 rounded-2xl bg-white/15 p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {current.preview && <img src={current.preview} alt="Sheet being printed, cut lines in pink" className="w-20 rounded-lg border-2 border-white/70 bg-white" />}
              <div className="flex-1 space-y-2">
                <p className="text-sm font-semibold">Order {current.id.slice(-6)}</p>
                {current.progress != null && (
                  <div className="h-3 overflow-hidden rounded-full bg-white/30">
                    <div className="h-full rounded-full bg-white transition-all" style={{ width: `${Math.round(current.progress * 100)}%` }} />
                  </div>
                )}
              </div>
            </div>
          )}
          {link && !auto && !current && (
            <button className={`${heroBtn} mt-4 w-full`} onClick={() => setAuto(true)}>
              ▶ Start printing
            </button>
          )}
          {!link && !remoteMode && (
            <div className="mt-4 flex flex-wrap gap-2">
              {can.usb && (
                <button className={heroBtn} disabled={connecting} onClick={() => connect("USB")}>
                  Connect USB
                </button>
              )}
              {can.ble && (
                <button className={ghostBtn} disabled={connecting} onClick={() => connect("Bluetooth")}>
                  Bluetooth
                </button>
              )}
              {can.fast && (
                <button className={ghostBtn} disabled={connecting} onClick={() => connect("Fast Bluetooth")}>
                  Fast connect (app)
                </button>
              )}
              {!can.ble && !can.usb && !can.fast && <p className="text-sm font-semibold">This browser can&apos;t reach a printer. On iPhone or iPad, open this page in the free Bluefy browser. On Android or a laptop, use Chrome.</p>}
            </div>
          )}
        </section>

        {remoteMode ? (
          <div className="flex flex-wrap gap-2">
            <Chip on={r ? stationUp : null} text={!r ? "Checking…" : stationUp ? `Station online · seen ${seen}` : seen ? `Station offline · last seen ${seen}` : "Station never checked in"} />
            {stationUp && <Chip on={r?.connected === true && r.printer === "Ready"} warn={r?.connected === true && r.printer !== "Ready"} text={r?.connected ? `Printer on ${r.connection ?? "?"}` : "Printer off"} />}
            {stationUp && r?.autoPrint != null && <Chip on={r.autoPrint} warn={!r.autoPrint} text={r.autoPrint ? "Auto-print on" : "Auto-print paused"} />}
            {eventFree != null && <Chip on text={eventFree ? "🎁 Free event" : "💳 Guests pay"} />}
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Chip on={online} text={online === false ? "Station offline: can't reach the site" : online ? "Station online" : "Checking the site…"} />
            <Chip on={!!link && printerLine === "Ready"} warn={!!link && printerLine !== "Ready"} text={link ? `Printer on ${link.kind}` : "Printer off"} />
            <Chip on={auto} warn={!auto} text={auto ? "Auto-print on" : "Auto-print paused"} />
            {eventFree != null && <Chip on text={eventFree ? "🎁 Free event" : "💳 Guests pay"} />}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Tile label="Waiting" value={String(waiting.length)} note={oldest ? `oldest ${ago(oldest)}` : "nobody in line"} />
          {remoteMode ? <Tile label="Printed" value={r ? String(r.queue.doneLastHour) : "?"} note="orders in the last hour" /> : <Tile label="Printed" value={String(printedCount.current)} note="since this page opened" />}
          <SupplyTile
            label="Paper"
            readOnly={remoteMode}
            value={paperNow}
            unit="sheets left"
            tone={paperNow === 0 ? "bad" : lowPaper ? "warn" : undefined}
            resetLabel={`Loaded ${SHEETS_PER_LOAD}`}
            onReset={() => {
              setPaper(SHEETS_PER_LOAD);
              say(`Paper: loaded ${SHEETS_PER_LOAD} sheets`);
            }}
            onSet={setPaper}
            ask="How many sheets are in the printer right now?"
          />
          <SupplyTile
            label="Ink"
            readOnly={remoteMode}
            value={inkNow}
            approx
            unit="prints left"
            tone={inkNow === 0 ? "bad" : lowInk ? "warn" : undefined}
            resetLabel="New ink"
            onReset={() => {
              setInk(PRINTS_PER_INK);
              say(`Ink: new cartridge, about ${PRINTS_PER_INK} prints`);
            }}
            onSet={setInk}
            ask={`About how many prints are left in this cartridge? (a new one is about ${PRINTS_PER_INK})`}
          />
        </div>
        {(lowPaper || lowInk) && (
          <p className="rounded-2xl bg-amber-100 p-3 text-sm font-bold text-amber-900">
            {[lowPaper && (paperNow === 0 ? "Out of paper: load more, then tap Loaded." : `Paper low: ${plural(paperNow ?? 0, "sheet")} left.`), lowInk && (inkNow === 0 ? "Ink may be out: swap it, then tap New ink." : `Ink low: about ${plural(inkNow ?? 0, "print")} left.`)]
              .filter(Boolean)
              .join(" ")}
          </p>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          {remoteMode ? (
            <Toggle on={r?.autoPrint === true} disabled title="Auto-print" sub={`${r?.autoPrint === false ? "Paused" : "On"} on the station. Change it there.`} onChange={() => {}} />
          ) : (
            <Toggle on={auto} title="Auto-print" sub={auto ? "Paid orders print by themselves" : "Paused: orders wait in line"} onChange={setAuto} />
          )}
          <Toggle
            on={!!eventFree}
            disabled={eventFree == null || savingEvent}
            title="Free event"
            sub={eventFree == null ? "Checking…" : eventFree ? "No payment anywhere, everything prints" : "Guests pay on their phone"}
            onChange={(on) => {
              if (on && !window.confirm("Turn on Free event? Every booth and guest phone skips payment, and everything prints.")) return;
              saveEvent(on);
            }}
          />
        </div>

        <section className="card space-y-2 p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-fun text-xl font-bold">Waiting to print ({waiting.length})</h2>
            <button
              className="rounded-full border-2 border-red-300 px-4 py-2 text-sm font-bold text-red-700 disabled:opacity-40"
              disabled={!waiting.length && !current && !(remoteMode && r?.queue.printing)}
              onClick={async () => {
                const n = remoteMode ? waiting.length + (r?.queue.printing ?? 0) : waiting.length + (current ? 1 : 0);
                if (!window.confirm(`Stop printing and cancel ${n} order(s)?${remoteMode ? "" : " Auto-print pauses."} Guests who paid would need a refund in Stripe.`)) return;
                if (!remoteMode) setAuto(false);
                const res = await queue({ action: "cancel_all" }).catch((e) => (say(msg(e)), null));
                if (res) say(`Stopped: ${res.cancelled} order(s) cancelled${remoteMode ? "" : ", auto print paused"}. A sheet already inside the printer finishes.`);
              }}
            >
              ⛔ Stop &amp; cancel all
            </button>
          </div>
          {queueError && <p className="text-sm font-semibold text-red-600">Can&apos;t reach the order list: {queueError}</p>}
          {!waiting.length && <p className="text-sm font-semibold text-[var(--ink-2)]">Nothing waiting. New paid orders show up here.</p>}
          {waiting.map((o, k) => (
            <OrderRow
              key={o.id}
              o={o}
              actions={
                <>
                  {k > 0 && (
                    <button className="rounded-full border-2 border-[#e4dcff] px-3 py-1.5 text-sm font-bold" onClick={() => queue({ action: "bump", id: o.id }).catch((e) => say(msg(e)))}>
                      Print next
                    </button>
                  )}
                  <button className="rounded-full border-2 border-red-200 px-3 py-1.5 text-sm font-bold text-red-700" onClick={() => queue({ action: "cancel", id: o.id }).then(() => say(`Order ${o.id.slice(-6)} cancelled`)).catch((e) => say(msg(e)))}>
                    Cancel
                  </button>
                </>
              }
            />
          ))}
        </section>

        <section className="card space-y-2 p-4">
          <h2 className="font-fun text-xl font-bold">Recent</h2>
          {!recent.length && <p className="text-sm font-semibold text-[var(--ink-2)]">No orders yet.</p>}
          {recent.map((o) => (
            <OrderRow key={o.id} o={o} onReprint={o.status === "printing" && current?.id === o.id ? undefined : () => reprint(o)} />
          ))}
        </section>

        <GuestsPanel api={api} say={say} />

        <details className="card p-4">
          <summary className="cursor-pointer font-fun text-lg font-bold">Behind the scenes</summary>
          <div className="mt-3 space-y-3 text-sm">
            {remoteMode ? (
              <div className="space-y-2">
                <p className="font-semibold text-[var(--ink-2)]">This device is a remote view. To print from it instead, connect the printer here (close it on the station first):</p>
                <div className="flex flex-wrap gap-2">
                  {can.usb && (
                    <button className="btn btn-soft" disabled={connecting} onClick={() => connect("USB")}>
                      Connect USB here
                    </button>
                  )}
                  {can.ble && (
                    <button className="btn btn-soft" disabled={connecting} onClick={() => connect("Bluetooth")}>
                      Connect Bluetooth here
                    </button>
                  )}
                  {!can.usb && !can.ble && <span className="font-semibold text-[var(--ink-2)]">This browser can&apos;t reach a printer.</span>}
                </div>
              </div>
            ) : (
              <p className="font-semibold text-[var(--ink-2)]">
                <span className={`mr-1.5 inline-block h-2.5 w-2.5 rounded-full ${dot}`} />
                This device is the print station. Printer{link ? ` (${link.kind})` : ""}: {link ? printerLine : lastDevice.current ? printerLine : "Not connected"}
              </p>
            )}
            {!link && isStation && !otherTab && (
              <button className="font-bold underline" onClick={() => setIsStation(false)}>
                This device isn&apos;t the print station (show the station instead)
              </button>
            )}
            {link && (
              <div className="flex flex-wrap gap-2">
                {can.usb && link.kind !== "USB" && (
                  <button className="btn btn-soft" disabled={connecting} onClick={() => connect("USB")}>
                    Switch to USB
                  </button>
                )}
                {can.ble && link.kind !== "Bluetooth" && (
                  <button className="btn btn-soft" disabled={connecting} onClick={() => connect("Bluetooth")}>
                    Switch to Bluetooth
                  </button>
                )}
              </div>
            )}
            <p className="text-xs font-semibold text-[var(--ink-2)]">Close StixCut and the Liene app first: only one thing can hold the printer.</p>
            <div className="flex flex-wrap gap-3">
              <button className="font-bold underline" onClick={() => setBooth("/booth")}>
                Open the regular booth
              </button>
              <a className="font-bold underline" href="/booth/printer">
                Printer test page
              </a>
            </div>
            <pre className="max-h-64 select-text overflow-auto whitespace-pre-wrap rounded-xl bg-[var(--lav)] p-3 text-xs">{log.join("\n") || "Nothing yet."}</pre>
          </div>
        </details>
      </div>

      {booth && (
        <div className="fixed inset-0 z-50 bg-white">
          <iframe src={booth} title="MeSticker booth" allow="camera; microphone; fullscreen; clipboard-write" className="h-full w-full border-0" />
          <button onClick={() => setBooth(null)} className="fixed right-2 top-2 z-50 flex items-center gap-2 rounded-full bg-black/70 px-3 py-1.5 text-xs font-semibold text-white" aria-label="Back to admin">
            <span className={`h-2.5 w-2.5 rounded-full ${dot}`} />
            {remoteMode
              ? r?.state === "printing" ? "Station printing" : stationUp ? (waiting.length ? `${waiting.length} waiting` : "Station ready") : "Station offline"
              : current ? `Printing ${current.sheet}/${current.sheets}` : link ? (waiting.length ? `${waiting.length} waiting` : "Printer") : "Printer off"}
          </button>
        </div>
      )}
    </main>
  );
}

function Chip({ on, warn, text }: { on: boolean | null; warn?: boolean; text: string }) {
  const color = on == null ? "bg-neutral-300" : warn ? "bg-amber-400" : on ? "bg-green-500" : "bg-red-500";
  return (
    <span className="chip flex items-center gap-1.5 bg-white shadow-sm">
      <span className={`h-2.5 w-2.5 rounded-full ${color}`} />
      {text}
    </span>
  );
}

function Tile({ label, value, note, tone }: { label: string; value: string; note: string; tone?: "warn" | "bad" }) {
  const ring = tone === "bad" ? "ring-4 ring-red-300" : tone === "warn" ? "ring-4 ring-amber-300" : "";
  return (
    <div className={`card p-3 ${ring}`}>
      <p className="text-xs font-bold uppercase tracking-wide text-[var(--ink-2)]">{label}</p>
      <p className="font-fun text-4xl font-bold leading-tight">{value}</p>
      <p className="text-xs font-semibold text-[var(--ink-2)]">{note}</p>
    </div>
  );
}

/** Paper or ink: the count, one tap to reset after a load or swap, and ± or tap the number to fix it. */
function SupplyTile(p: { label: string; value: number | null; approx?: boolean; unit: string; tone?: "warn" | "bad"; resetLabel: string; onReset: () => void; onSet: (n: number) => void; ask: string; readOnly?: boolean }) {
  const ring = p.tone === "bad" ? "ring-4 ring-red-300" : p.tone === "warn" ? "ring-4 ring-amber-300" : "";
  if (p.readOnly)
    return (
      <div className={`card p-3 ${ring}`}>
        <p className="text-xs font-bold uppercase tracking-wide text-[var(--ink-2)]">{p.label}</p>
        <p className="font-fun text-4xl font-bold leading-tight">{p.value == null ? "?" : `${p.approx ? "~" : ""}${p.value}`}</p>
        <p className="text-xs font-semibold text-[var(--ink-2)]">{p.value == null ? "not set on the station" : `${p.unit}, counted on the station`}</p>
      </div>
    );
  const small = "grid h-8 w-8 place-items-center rounded-full border-2 border-[#e4dcff] text-lg font-bold leading-none disabled:opacity-30";
  return (
    <div className={`card space-y-1 p-3 ${ring}`}>
      <p className="text-xs font-bold uppercase tracking-wide text-[var(--ink-2)]">{p.label}</p>
      <div className="flex items-center gap-2">
        <button
          className="font-fun text-4xl font-bold leading-tight"
          title="Tap to set"
          onClick={() => {
            const answer = window.prompt(p.ask, p.value == null ? "" : String(p.value));
            const n = answer == null || answer.trim() === "" ? NaN : Number(answer);
            if (Number.isFinite(n)) p.onSet(n);
          }}
        >
          {p.value == null ? "?" : `${p.approx ? "~" : ""}${p.value}`}
        </button>
        <div className="ml-auto flex gap-1">
          <button className={small} aria-label={`One less ${p.label.toLowerCase()}`} disabled={!p.value} onClick={() => p.onSet((p.value ?? 0) - 1)}>
            −
          </button>
          <button className={small} aria-label={`One more ${p.label.toLowerCase()}`} onClick={() => p.onSet((p.value ?? 0) + 1)}>
            +
          </button>
        </div>
      </div>
      <p className="text-xs font-semibold text-[var(--ink-2)]">{p.value == null ? "Tap the ? to set" : p.unit}</p>
      <button className="w-full rounded-full bg-[var(--lav)] px-3 py-1.5 text-sm font-bold" onClick={p.onReset}>
        {p.resetLabel}
      </button>
    </div>
  );
}

function Toggle({ on, title, sub, disabled, onChange }: { on: boolean; title: string; sub: string; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)} className="card flex w-full items-center justify-between gap-3 p-4 text-left disabled:opacity-60">
      <span className="min-w-0">
        <span className="block font-fun text-lg font-bold">{title}</span>
        <span className="block text-sm font-semibold text-[var(--ink-2)]">{sub}</span>
      </span>
      <span className={`relative h-8 w-14 shrink-0 rounded-full transition-colors ${on ? "bg-green-500" : "bg-neutral-300"}`}>
        <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? "left-7" : "left-1"}`} />
      </span>
    </button>
  );
}

function OrderRow({ o, onReprint, actions }: { o: QueueOrder; onReprint?: () => void; actions?: React.ReactNode }) {
  const n = sheetsOf(o);
  const tone = o.status === "failed" ? "text-red-600" : o.status === "done" ? "text-green-700" : "text-neutral-700";
  const label = o.status === "queued" ? `${o.verified ? "Paid" : "Ordered"} ${ago(o.createdAt)}` : o.status === "printing" ? "Printing" : o.status === "done" ? `Printed ${ago(o.doneAt)}` : `Failed: ${o.error ?? "unknown"}`;
  return (
    <div className="flex items-center gap-3 rounded-2xl border-2 border-[#efeaff] bg-white p-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {o.guides[0] ? <img src={o.guides[0]} alt="" className="h-16 w-10 rounded object-cover" /> : <div className="h-16 w-10 rounded bg-neutral-100" />}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">
          Order {o.id.slice(-6)} · {n} sheet{n > 1 ? "s" : ""}
          {!o.verified && " · no card payment"}
        </p>
        <p className={`truncate text-sm ${tone}`}>{label}</p>
      </div>
      {actions}
      {onReprint && (
        <button className="rounded-full border-2 border-[#e4dcff] px-3 py-1.5 text-sm font-bold" onClick={onReprint}>
          {o.status === "failed" ? "Try again" : "Reprint"}
        </button>
      )}
    </div>
  );
}

/** Event sign-ups: counts, the spreadsheet, and sticker emails still waiting to go out. */
function GuestsPanel({ api, say }: { api: (path: string, init?: RequestInit) => Promise<Record<string, unknown>>; say: (line: string) => void }) {
  const [stats, setStats] = useState<{ total: number; media: number; marketing: number } | null>(null);
  const [mail, setMail] = useState<{ ready: boolean; pending: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const g = await api("/api/events/guests");
      setStats({ total: Number(g.total), media: Number(g.media), marketing: Number(g.marketing) });
      const d = await api("/api/events/deliver");
      setMail({ ready: d.ready === true, pending: Number(d.pending) });
    } catch {
      /* shown as nothing */
    }
  }, [api]);
  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  async function download() {
    const key = localStorage.getItem(KEY) ?? "";
    const res = await fetch("/api/events/guests?format=csv", { headers: { authorization: `Bearer ${key}` } });
    if (!res.ok) return say("Couldn't download the guest list");
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = `mesticker-guests-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function sendPending() {
    setBusy(true);
    try {
      const r = await api("/api/events/deliver", { method: "POST" });
      say(`Sticker emails: ${r.sent} sent${Number(r.failed) ? `, ${r.failed} failed` : ""}`);
    } catch (e) {
      say(`Sticker emails: ${msg(e)}`);
    } finally {
      setBusy(false);
      load();
    }
  }

  if (!stats) return null;
  return (
    <section className="card space-y-2 p-4 text-sm font-semibold">
      <h2 className="font-fun text-xl font-bold">Event guests</h2>
      <p>
        {stats.total} signed up · {stats.media} OK to feature on social · {stats.marketing} OK to email offers
      </p>
      {mail && (
        <p className={mail.pending && !mail.ready ? "text-amber-700" : "text-neutral-600"}>
          {mail.pending ? `${mail.pending} sticker email${mail.pending > 1 ? "s" : ""} waiting` : "All sticker emails sent"}
          {!mail.ready && " · email isn't set up yet, they'll go out once it is"}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-soft" onClick={download}>
          Download guest list
        </button>
        {mail?.ready && mail.pending > 0 && (
          <button className="btn btn-main" disabled={busy} onClick={sendPending}>
            Send waiting emails
          </button>
        )}
      </div>
    </section>
  );
}
