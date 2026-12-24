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
import { useQuietPoll } from "@/lib/use-quiet-poll";
import * as usb from "../../../hardware/station/pixcut/webusb.mjs";
import * as ble from "../../../hardware/station/pixcut/ble.mjs";
import * as fast from "../../../hardware/station/pixcut/stream.mjs";
import { PixCut, describeAlerts } from "../../../hardware/station/pixcut/protocol.mjs";
import type { QueueOrder } from "@/lib/booth-queue";
import CutAlignment from "@/components/booth/cut-alignment";

type Status = { state: number; sub: number; alerts: number[]; label: string; subLabel: string };
type JobUpdate = { phase: string; text: string; progress?: number };
type Printer = {
  status(): Promise<Status>;
  printAndCut(jpeg: Uint8Array, plt: Uint8Array, o: { onStatus: (s: JobUpdate) => void; signal?: AbortSignal }): Promise<{ jobId: number }>;
  cancel?(jobId: number): Promise<unknown>;
  activeJobs?(): Promise<number[]>;
};
type Kind = "USB" | "Bluetooth" | "Fast Bluetooth";
type Link = { kind: Kind; printer: Printer; close: () => Promise<void> };
type Current = { id: string; sheet: number; sheets: number; text: string; progress: number | null; preview?: string };
type PrintJob = { ok: boolean; issues: string[]; jpeg?: string; plt?: string; preview?: string; error?: string };

const KEY = "mesticker-station-key";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * How often the station checks the queue. Busy (an order in the last 10 minutes, or a tap): every
 * few seconds. Otherwise once a minute. These checks are answered from a small marker in R2 while
 * nothing changes (see src/lib/queue-signal.ts), so an idle station never wakes the database; the
 * full list is fetched only when the marker moves, or every 30 minutes as a safety net.
 */
let lastActivity = Date.now();
const markActive = () => {
  lastActivity = Date.now();
};
function paceMs() {
  const idle = Date.now() - lastActivity;
  if (idle < 10 * 60_000) return 3000;
  return 60_000;
}
/** a sleep that ends early when someone taps the page (so a woken station answers at once) */
const nap = (ms: number) =>
  new Promise<void>((r) => {
    const end = Date.now() + ms;
    const t = setInterval(() => {
      if (Date.now() >= end || Date.now() - lastActivity < 1500) {
        clearInterval(t);
        r();
      }
    }, 1000);
  });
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
const sheetsOf = (o: QueueOrder) => Math.max(o.sheets ?? 0, o.guides.length, ...o.items.map((it) => (it.sheet ?? 0) + 1), 1);
const ago = (iso: string | null) => {
  if (!iso) return "";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

type Remote = { nextBeat?: number; connected: boolean; printer: string; auto: boolean; secondsAgo?: number; current: { id: string; text: string } | null };

export default function PrintAdmin() {
  const [key, setKey] = useState<string | null>(null);
  const [keyDraft, setKeyDraft] = useState("");
  const [can, setCan] = useState({ usb: false, ble: false, fast: false });
  const [link, setLink] = useState<Link | null>(null);
  const lastEventCheck = useRef(0);
  /** the queue version the shown list was fetched at, and when (see the loop) */
  const listV = useRef("");
  const listedAt = useRef(0);
  /** what the printer says about its ribbon and paper, asked once per connection (shown here and in the heartbeat) */
  const [supplies, setSupplies] = useState("");
  /** orders handed over by a booth tab in this browser (no database): printed like queued ones */
  const localOrders = useRef<QueueOrder[]>([]);
  const localChannel = useRef<BroadcastChannel | null>(null);
  const tellBooth = (id: string, progress: Record<string, unknown>) =>
    localChannel.current?.postMessage({ type: "progress", id, progress: { verified: true, ahead: 0, sheets: 1, stageAt: new Date().toISOString(), ...progress } });
  /** on a remote (a phone): what the station by the printer last reported */
  const [remote, setRemote] = useState<Remote | null>(null);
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
  const [booth, setBooth] = useState(false);

  // the print loop reads these, so it never works from a stale render
  const live = useRef({ key, link, auto, working: false });
  live.current = { ...live.current, key, link, auto };
  const lastDevice = useRef<{ kind: Kind; device: unknown } | null>(null);
  /** the sheet being printed can be stopped (Reset printer) */
  const sheetAbort = useRef<AbortController | null>(null);
  /** set while Reset printer runs: the interrupted order goes back in line instead of failing */
  const resetting = useRef(false);
  const [resetText, setResetText] = useState("");
  const [resetBusy, setResetBusy] = useState(false);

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

  /** Cut alignment test sheet: waits for the sheet in progress, then holds the printer like an order does. */
  const printTest = useCallback(
    async (onText: (text: string) => void) => {
      for (let i = 0; live.current.working; i++) {
        if (i === 0) onText("Waiting for the sheet that's printing");
        if (i > 900) throw new Error("The printer stayed busy, try again");
        await sleep(1000);
      }
      const l = live.current.link;
      if (!l) throw new Error("Connect the printer first");
      live.current.working = true;
      try {
        const st = await l.printer.status();
        if (!(st.state === 20 || st.state === 30) || st.alerts.length) throw new Error(`Printer isn't ready: ${st.alerts.length ? describeAlerts(st.alerts) : `${st.label} · ${st.subLabel}`}`);
        onText("Getting the test sheet ready");
        const job: PrintJob = await api(`/api/booth/print-job?calibration=1${l.kind !== "USB" ? "&light=1" : ""}`);
        if (!job.jpeg || !job.plt) throw new Error(job.error ?? "The test sheet didn't build");
        say("Alignment test: sending to the printer");
        await l.printer.printAndCut(unb64(job.jpeg), unb64(job.plt), {
          onStatus: (u) => onText(u.phase === "upload" ? `Sending to the printer ${Math.round((u.progress ?? 0) * 100)}%` : u.text.replace(/^job \d+: /, "")),
        });
        printedCount.current += 1;
        say("Alignment test printed");
      } finally {
        live.current.working = false;
      }
    },
    [api, say]
  );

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
      setPrinterLine(statusLine(st));
      say(`Printer connected by ${kind}`);
    } catch (e) {
      say(`Couldn't connect by ${kind}: ${msg(e)}`);
    } finally {
      setConnecting(false);
    }
  }

  /**
   * Reset printer: the one-tap fix instead of unplugging. Stops the sheet in progress and any job the
   * printer still holds, drops the USB connection, waits, reconnects, rechecks the printer, and puts
   * the interrupted order (and any that failed on a printer error in the last 20 minutes) back in line.
   */
  async function resetPrinter() {
    if (resetting.current) return;
    resetting.current = true;
    setResetBusy(true);
    const step = (t: string) => {
      setResetText(t);
      say(`Reset: ${t}`);
    };
    try {
      step("stopping the current sheet");
      sheetAbort.current?.abort();
      for (let i = 0; live.current.working && i < 40; i++) await sleep(500);
      const l = live.current.link;
      if (l?.printer.activeJobs && l.printer.cancel) {
        step("clearing jobs left in the printer");
        const jobs = await l.printer.activeJobs().catch(() => [] as number[]);
        for (const id of jobs) await l.printer.cancel(id).catch(() => {});
      }
      step("reconnecting");
      await l?.close().catch(() => {});
      setLink(null);
      await sleep(2500);
      const kind = lastDevice.current?.kind ?? "USB";
      const device = kind === "USB" ? ((await usb.findGranted()) ?? lastDevice.current?.device) : lastDevice.current?.device;
      if (!device) throw new Error("no printer found: tap Connect USB");
      let next: Link | null = null;
      for (let i = 0; i < 4 && !next; i++) {
        try {
          next = await open(kind, device);
        } catch (e) {
          if (i === 3) throw e;
          await sleep(2000);
        }
      }
      step("checking the printer");
      const st = await next!.printer.status();
      lastDevice.current = { kind, device };
      setLink(next);
      setPrinterLine(statusLine(st));
      // orders that died on a printer problem tonight go back in line
      const since = Date.now() - 20 * 60_000;
      const again = orders.filter((o) => o.status === "failed" && !/cancel/i.test(o.error ?? "") && Date.parse(o.doneAt ?? o.createdAt) > since);
      for (const o of again) await queue({ action: "requeue", id: o.id }).catch(() => {});
      step(st.alerts.length ? `printer says: ${describeAlerts(st.alerts)} (fix that, then Reset again)` : `done, printer ready${again.length ? `, ${again.length} order${again.length > 1 ? "s" : ""} back in line` : ""}`);
      markActive();
    } catch (e) {
      step(`couldn't finish: ${msg(e)}`);
    } finally {
      resetting.current = false;
      setResetBusy(false);
      setTimeout(() => setResetText(""), 15000);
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
        setPrinterLine(statusLine(st));
        say("Printer reconnected by USB (automatic)");
      } catch (e) {
        say(`Couldn't reconnect by itself: ${msg(e)}. Tap Connect USB.`);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const statusLine = (st: Status) => (st.alerts.length ? `Needs attention: ${describeAlerts(st.alerts)}` : st.state === 20 || st.state === 30 ? "Ready" : `${st.label} · ${st.subLabel}`);

  /** Print every sheet of one claimed order. */
  const runOrder = useCallback(
    async (order: QueueOrder, l: Link, local = false) => {
      const total = sheetsOf(order);
      const t0 = Date.now();
      let sent = false; // true once a sheet's data is fully in the printer
      try {
        for (let s = 0; s < total; s++) {
          if (printedSheets(order.id).includes(s)) continue;
          // cancelled while it waited or between sheets: stop here, print nothing more of it
          const { status } = local ? { status: "printing" } : await queue({ action: "check", id: order.id }).catch(() => ({ status: "printing" }));
          if (status !== "printing") {
            say(`Order ${order.id.slice(-6)} was cancelled: not printed`);
            return;
          }
          sent = false;
          setCurrent({ id: order.id, sheet: s + 1, sheets: total, text: "Getting the sheet ready", progress: null });
          const job: PrintJob = local
            ? await fetch("/api/booth/print-job", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ order, sheet: s, light: l.kind !== "USB" }) }).then((r) => r.json())
            : await api(`/api/booth/print-job?id=${encodeURIComponent(order.id)}&sheet=${s}${l.kind !== "USB" ? "&light=1" : ""}`);
          if (local && (job as unknown as { error?: string }).error) throw new Error((job as unknown as { error: string }).error);
          if (!job.ok || !job.jpeg || !job.plt) throw new Error(`Sheet ${s + 1} failed its check: ${job.issues.join("; ")}`);
          setCurrent({ id: order.id, sheet: s + 1, sheets: total, text: "Sending to printer", progress: 0, preview: job.preview });
          if (local) tellBooth(order.id, { status: "printing", stage: "printing", claimedAt: new Date(t0).toISOString(), detail: "sending to the printer" });
          else queue({ action: "progress", id: order.id, stage: "printing", detail: "sending to the printer" }).catch(() => {});
          say(`  ${Math.round((Date.now() - t0) / 1000)}s  sheet ${s + 1} ready, sending`);
          // each chunk is acknowledged by the printer, so the first try skips most of the vendor's pause
          // between chunks (about 20s less before the printer starts); a retry goes back to the vendor's pace
          (l.printer as unknown as { chunkDelayMs?: number }).chunkDelayMs = 120; // the vendor's pace: nothing experimental on a party night
          let lastText = "";
          sheetAbort.current = new AbortController();
          await l.printer.printAndCut(unb64(job.jpeg), unb64(job.plt), {
            signal: sheetAbort.current.signal,
            onStatus: (u) => {
              if (u.phase === "upload" && (u.progress ?? 0) >= 1) sent = true;
              if (u.phase === "run") sent = true;
              // every change in what the printer is doing: timed in the log, and shown on the guest's screen
              const text = u.phase === "upload" ? "sending to the printer" : u.text.replace(/^job \d+: /, "");
              if (text !== lastText) {
                lastText = text;
                say(`  ${Math.round((Date.now() - t0) / 1000)}s  ${text}`);
                if (local) tellBooth(order.id, { status: "printing", stage: "printing", claimedAt: new Date(t0).toISOString(), detail: text.split(" · ").slice(0, 2).join(" · ") });
                else queue({ action: "progress", id: order.id, stage: "printing", detail: text.split(" · ").slice(0, 2).join(" · ") }).catch(() => {});
              }
              setCurrent((c) => c && { ...c, text: u.phase === "upload" ? "Sending to printer" : u.text.replace(/^job \d+: /, ""), progress: u.phase === "upload" ? (u.progress ?? 0) : null });
            },
          });
          localStorage.setItem(printedKey(order.id), JSON.stringify([...printedSheets(order.id), s]));
          printedCount.current += 1;
        }
        if (local) tellBooth(order.id, { status: "done", stage: "printing" });
        else await queue({ action: "done", id: order.id });
        localStorage.removeItem(printedKey(order.id));
        say(`Order ${order.id.slice(-6)} printed: ${total} sheet${total > 1 ? "s" : ""} in ${Math.round((Date.now() - t0) / 1000)}s`);
      } catch (e) {
        // nothing reached the printer and it's early: back in line. Otherwise stop and show it, so a sheet never prints twice by itself.
        // a reset stopped it: always back in line (the sheet didn't finish)
        const retry = !local && (resetting.current || (!sent && order.attempts < 3));
        if (local) tellBooth(order.id, { status: "failed", stage: null });
        say(`Order ${order.id.slice(-6)} ${retry ? "will retry" : "FAILED"}: ${msg(e)}`);
        if (!local) await queue({ action: retry ? "requeue" : "failed", retry: true, id: order.id, error: msg(e).slice(0, 300) }).catch(() => {});
        if (retry) await sleep(4000);
      } finally {
        setCurrent(null);
      }
    },
    [api, queue, say]
  );

  // heartbeat: what this station sees, for the owner (and remote help) to read. On its own timer, not in
  // the print loop, so it keeps going while a sheet prints (several minutes) and a quiet station means a dead one.
  // Only the device that has held the printer reports: a phone with this page open is a remote, and
  // must not overwrite the laptop's "connected" with its own "not connected".
  useEffect(() => {
    if (link) {
      try {
        localStorage.setItem("mesticker-is-station", "1");
      } catch {}
    }
  }, [link]);
  useEffect(() => {
    const isStation = () => {
      try {
        return localStorage.getItem("mesticker-is-station") === "1";
      } catch {
        return false;
      }
    };
    // the station's report goes out when something in it changed, or every 2 minutes to say it's alive
    let lastSent = "";
    let lastAt = 0;
    const beat = () => {
      if (isStation()) {
        const report = reportRef.current();
        const { nextBeat: _n, ...rest } = report as { nextBeat?: number };
        void _n;
        const sig = JSON.stringify(rest);
        if (sig === lastSent && Date.now() - lastAt < 120_000) return;
        lastSent = sig;
        lastAt = Date.now();
        queue({ action: "report", report }).catch(() => {});
      }
      else
        api("/api/booth/queue?station=1")
          .then((d: { station?: Remote | null }) => setRemote(d.station ?? null))
          .catch(() => {});
    };
    // looked at every 15 s while busy, then once a minute; sent only when it changed or every 2 minutes
    let stop = false;
    (async () => {
      while (!stop) {
        beat();
        await nap(Math.max(15_000, paceMs()));
      }
    })();
    const wake = () => markActive();
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    return () => {
      stop = true;
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
    };
  }, [queue, api]);

  // a booth tab in this browser hands its orders over directly when nothing can be stored
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel("mesticker-local-print");
    localChannel.current = ch;
    const seen = new Set<string>();
    ch.onmessage = (e) => {
      const m = e.data as { type?: string; order?: { id: string; productId: string; frame: string | null; items: QueueOrder["items"] } };
      if (m?.type !== "order" || !m.order?.id) return;
      ch.postMessage({ type: "ack", id: m.order.id });
      if (seen.has(m.order.id)) return;
      seen.add(m.order.id);
      const now = new Date().toISOString();
      localOrders.current.push({ id: m.order.id, boothId: "this-computer", productId: m.order.productId, checkoutId: null, verified: true, status: "printing", kitUrl: "", guideUrl: null, guides: [], items: m.order.items, attempts: 1, error: null, createdAt: now, claimedAt: now, doneAt: null, stage: "preparing", stageAt: now, frame: m.order.frame } as QueueOrder);
      tellBooth(m.order.id, { status: "queued", stage: "preparing" });
      say(`Order ${m.order.id.slice(-6)} handed over by the booth on this computer`);
      markActive();
    };
    return () => {
      ch.close();
      localChannel.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ribbon and paper: ask the printer what it knows, once per connection and never mid-print
  useEffect(() => {
    if (!link) return;
    let alive = true;
    (async () => {
      const names = ["ribbon-remain", "ribbon-remaining", "ribbon-count", "ribbon-level", "ribbon-type", "consumable-remain", "media-remain", "media-count", "paper-remain", "print-count", "total-print-count", "page-count"];
      const found: string[] = [];
      // one conversation with the printer at a time: wait for a quiet moment, hold it, ask, let go
      for (let i = 0; live.current.working && i < 100; i++) await sleep(300);
      if (!alive || live.current.working) return;
      live.current.working = true;
      try {
        for (const n of names) {
          try {
            const v = (await (link.printer as unknown as { getProps(n: string[]): Promise<Record<string, unknown>> }).getProps([n]))[n];
            if (v !== undefined && v !== null && v !== "") found.push(`${n}=${JSON.stringify(v).slice(0, 40)}`);
          } catch {}
        }
      } finally {
        live.current.working = false;
      }
      if (alive) setSupplies(found.join(", ").slice(0, 500) || "printer reports nothing about ribbon or paper");
    })();
    return () => {
      alive = false;
    };
  }, [link]);

  // the loop: refresh the list, keep the printer, print what's paid
  useEffect(() => {
    let alive = true;
    (async () => {
      while (alive) {
        try {
          // the full list only when the queue changed (or every 30 minutes); otherwise the server answers
          // "unchanged" from R2 without touching the database
          const stale = Date.now() - listedAt.current > 30 * 60_000;
          const res = await api(`/api/booth/queue${listV.current && !stale ? `?since=${encodeURIComponent(listV.current)}` : ""}`);
          if (!res.unchanged) {
            const orders = res.orders as QueueOrder[];
            listV.current = typeof res.v === "string" ? res.v : "";
            listedAt.current = Date.now();
            if (alive) setOrders(orders);
            // anything waiting, printing or finished in the last 10 minutes counts as a busy room
            const recent = Date.now() - 10 * 60_000;
            if (orders.some((o) => o.status === "queued" || o.status === "printing" || Date.parse(o.doneAt ?? o.claimedAt ?? o.createdAt) > recent)) markActive();
          }
          if (alive) setQueueError("");
          if (Date.now() - lastEventCheck.current > 60_000) {
            lastEventCheck.current = Date.now();
            const ev = await fetch("/api/booth/event", { cache: "no-store" }).then((r) => r.json());
            if (alive && !savingRef.current) setEventFree(ev.free === true);
          }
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
              const mine = localOrders.current.shift();
              if (mine) await runOrder(mine, l, true);
              else {
                const { order } = await queue({ action: "claim" });
                if (order) await runOrder(order, l);
              }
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
        await nap(paceMs());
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
      const send = () => api("/api/booth/event", { method: "POST", body: JSON.stringify({ free }) });
      const r = await send().catch((e) => {
        // turning it on needs the station key (a guest's phone can open this page too): asked once per device
        if (msg(e) !== "Unauthorized") throw e;
        const typed = window.prompt("Station key (asked once on this device):")?.trim();
        if (!typed) throw new Error("the station key is needed to make it free");
        live.current.key = typed;
        return send().then((d) => {
          localStorage.setItem(KEY, typed);
          setKey(typed);
          return d;
        });
      });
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
      <main className="mx-auto max-w-md space-y-4 p-6 text-neutral-900">
        <h1 className="text-2xl font-extrabold">Booth admin</h1>
        <p className="text-sm text-neutral-600">Enter the station key to run the printer from this device.</p>
        <input className="w-full rounded-xl border border-neutral-300 p-3" type="password" placeholder="Station key" value={keyDraft} onChange={(e) => setKeyDraft(e.target.value)} />
        <button
          className="w-full rounded-xl bg-violet-600 p-3 font-semibold text-white disabled:opacity-40"
          disabled={!keyDraft.trim()}
          onClick={() => {
            localStorage.setItem(KEY, keyDraft.trim());
            setKey(keyDraft.trim());
          }}
        >
          Continue
        </button>
      </main>
    );
  }

  const waiting = orders.filter((o) => o.status === "queued" && o.id !== current?.id && o.verified);
  reportRef.current = () => ({ connected: !!link, kind: link?.kind ?? null, printer: link ? printerLine : "Not connected", alerts: alertsRef.current, auto, current: current && { id: current.id, sheet: current.sheet, sheets: current.sheets, text: current.text }, waiting: waiting.length, printedThisSession: printedCount.current, supplies, log: log.slice(0, 15), nextBeat: 120 });
  // one plain sentence about what's going on, big and colored
  const remoteLive = !link && !!remote?.connected && (remote.secondsAgo ?? 999) < Math.max(40, (remote.nextBeat ?? 0) + 60);
  const banner = remoteLive && remote
    ? remote.current
      ? { tone: "bg-violet-600", text: `Laptop is printing order ${remote.current.id.slice(-6)}`, sub: remote.current.text }
      : remote.printer !== "Ready"
        ? { tone: "bg-amber-500", text: "Printer needs attention", sub: remote.printer }
        : !remote.auto
          ? { tone: "bg-neutral-700", text: "Laptop is paused", sub: "Turn Auto-print on at the laptop." }
          : { tone: "bg-green-600", text: "Laptop station ready", sub: "This device is a remote. Orders print from the laptop by the printer." }
    : !link
    ? { tone: "bg-red-600", text: "Printer not connected", sub: "Tap Connect USB below. Close StixCut first." }
    : current
      ? { tone: "bg-violet-600", text: `Printing order ${current.id.slice(-6)}`, sub: current.text }
      : printerLine !== "Ready"
        ? { tone: "bg-amber-500", text: "Printer needs attention", sub: printerLine }
        : !auto
          ? { tone: "bg-neutral-700", text: "Paused", sub: `${waiting.length} waiting. Turn Auto-print on to start.` }
          : { tone: "bg-green-600", text: "Ready", sub: waiting.length ? `${waiting.length} waiting, starting…` : "Waiting for the next order" };
  const recent = orders.filter((o) => o.status !== "queued").sort((a, b) => (b.doneAt ?? b.claimedAt ?? b.createdAt).localeCompare(a.doneAt ?? a.claimedAt ?? a.createdAt)).slice(0, 12);
  const dot = link ? (printerLine === "Ready" ? "bg-green-500" : current ? "bg-violet-500" : "bg-amber-500") : "bg-red-500";
  const btn = "rounded-xl px-4 py-3 text-base font-semibold disabled:opacity-40";

  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4 pb-24 text-neutral-900">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-extrabold">Booth admin</h1>
        <button className={`${btn} bg-pink-600 text-white`} onClick={() => setBooth(true)}>
          Open booth
        </button>
      </header>

      <section className={`rounded-2xl p-4 text-white ${banner.tone}`}>
        <p className="text-2xl font-extrabold">{banner.text}</p>
        <p className="text-sm opacity-90">{banner.sub}</p>
        {link && !auto && (
          <button className="mt-2 rounded-xl bg-white px-5 py-3 text-base font-extrabold text-neutral-900" onClick={() => setAuto(true)}>
            ▶ Start printing
          </button>
        )}
        {resetText && <p className="mt-1 text-sm font-semibold">{resetText}</p>}
        {!link && !remoteLive && can.usb && (
          <button className="mt-2 rounded-xl bg-white px-5 py-3 text-base font-extrabold text-neutral-900" disabled={connecting} onClick={() => connect("USB")}>
            Connect USB
          </button>
        )}
        <p className="mt-1 text-xs opacity-80">
          {waiting.length} waiting · {printedCount.current} sheet{printedCount.current === 1 ? "" : "s"} printed since this page opened
        </p>
      </section>

      <section className="space-y-3 rounded-2xl border border-neutral-200 p-4">
        <div className="flex items-center gap-2">
          <span className={`h-3 w-3 rounded-full ${dot}`} />
          <p className="font-semibold">Printer{link ? ` (${link.kind})` : ""}</p>
          <p className="text-sm text-neutral-600">{link ? printerLine : lastDevice.current ? printerLine : "Not connected"}</p>
        </div>
        {link && supplies && <p className="text-xs text-neutral-500">Ribbon and paper: {supplies}</p>}
        {!link && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <button className={`${btn} bg-violet-600 text-white`} disabled={connecting || !can.ble} onClick={() => connect("Bluetooth")}>
                Connect Bluetooth
              </button>
              <button className={`${btn} bg-violet-600 text-white`} disabled={connecting || !can.usb} onClick={() => connect("USB")}>
                Connect USB
              </button>
            </div>
            {can.fast && (
              <button className={`${btn} w-full bg-pink-600 text-white`} disabled={connecting} onClick={() => connect("Fast Bluetooth")}>
                Fast connect (app)
              </button>
            )}
            {!can.ble && !can.usb && <p className="text-sm text-neutral-600">This browser can&apos;t reach a printer. On iPhone or iPad, open this page in the free Bluefy browser. On Android or a laptop, use Chrome.</p>}
            <p className="text-xs text-neutral-500">Close StixCut and the Liene app first: only one thing can hold the printer.</p>
          </>
        )}
        <label className="flex items-center justify-between text-sm">
          <span>
            <b>Auto-print paid orders</b>
            <br />
            <span className="text-neutral-600">{auto ? "On: orders print as soon as they are paid" : "Paused: orders wait in line"}</span>
          </span>
          <input type="checkbox" className="h-6 w-6" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
        </label>
        <label className="flex items-center justify-between text-sm">
          <span>
            <b>Free event (prepaid)</b>
            <br />
            <span className="text-neutral-600">
              {eventFree == null ? "Checking…" : eventFree ? "On: no payment on any booth or guest phone. Everything prints." : "Off: guests pay on their phone"}
            </span>
          </span>
          <input type="checkbox" className="h-6 w-6" disabled={eventFree == null || savingEvent} checked={!!eventFree} onChange={(e) => saveEvent(e.target.checked)} />
        </label>
      </section>

      {current && (
        <section className="flex gap-4 rounded-2xl border-2 border-violet-500 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {current.preview && <img src={current.preview} alt="Sheet being printed, cut lines in pink" className="w-28 rounded-lg border border-neutral-200" />}
          <div className="flex-1 space-y-2">
            <p className="font-bold">
              Printing order {current.id.slice(-6)} · sheet {current.sheet} of {current.sheets}
            </p>
            <p className="text-sm text-neutral-700">{current.text}</p>
            {current.progress != null && (
              <div className="h-3 overflow-hidden rounded-full bg-neutral-200">
                <div className="h-full bg-violet-600 transition-all" style={{ width: `${Math.round(current.progress * 100)}%` }} />
              </div>
            )}
          </div>
        </section>
      )}

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-bold">Waiting to print ({waiting.length})</h2>
          <button
            className="rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-40"
            disabled={!waiting.length && !current}
            onClick={async () => {
              setAuto(false);
              const r = await queue({ action: "cancel_all" }).catch((e) => (say(msg(e)), null));
              if (r) say(`Stopped: ${r.cancelled} order(s) cancelled, auto print paused. A sheet already inside the printer finishes.`);
            }}
          >
            ⛔ Stop &amp; cancel all
          </button>
        </div>
        {queueError && <p className="text-sm text-red-600">Can&apos;t reach the order list: {queueError}</p>}
        {!waiting.length && <p className="text-sm text-neutral-500">Nothing waiting.</p>}
        {waiting.map((o, k) => (
          <OrderRow
            key={o.id}
            o={o}
            actions={
              <>
                {k > 0 && (
                  <button className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-semibold" onClick={() => queue({ action: "bump", id: o.id }).catch((e) => say(msg(e)))}>
                    Print next
                  </button>
                )}
                <button className="rounded-lg border border-red-300 px-3 py-2 text-sm font-semibold text-red-700" onClick={() => queue({ action: "cancel", id: o.id }).then(() => say(`Order ${o.id.slice(-6)} cancelled`)).catch((e) => say(msg(e)))}>
                  Cancel
                </button>
              </>
            }
          />
        ))}
      </section>

      <section className="space-y-2">
        <h2 className="font-bold">Recent</h2>
        {!recent.length && <p className="text-sm text-neutral-500">No orders yet.</p>}
        {recent.map((o) => (
          <OrderRow key={o.id} o={o} onReprint={o.status === "printing" && current?.id === o.id ? undefined : () => reprint(o)} />
        ))}
      </section>

      <CutAlignment api={api} say={say} printTest={printTest} canPrint={!!link} />

      <GuestsPanel api={api} say={say} />

      <details>
        <summary className="text-sm font-bold">Log</summary>
        <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded-xl bg-neutral-100 p-3 text-xs">{log.join("\n") || "Nothing yet."}</pre>
        <a className="text-sm underline" href="/booth/printer">
          Printer test page
        </a>
      </details>

      {booth && (
        <div className="fixed inset-0 z-50 bg-white">
          <iframe src="/booth" title="MeSticker booth" allow="camera; microphone; fullscreen; clipboard-write" className="h-full w-full border-0" />
          <button onClick={() => setBooth(false)} className="fixed right-2 top-2 z-50 flex items-center gap-2 rounded-full bg-black/70 px-3 py-1.5 text-xs font-semibold text-white" aria-label="Back to admin">
            <span className={`h-2.5 w-2.5 rounded-full ${dot}`} />
            {current ? `Printing ${current.sheet}/${current.sheets}` : link ? (waiting.length ? `${waiting.length} waiting` : "Printer") : "Printer off"}
          </button>
        </div>
      )}
    </main>
  );
}

function OrderRow({ o, onReprint, actions }: { o: QueueOrder; onReprint?: () => void; actions?: React.ReactNode }) {
  const n = sheetsOf(o);
  const tone = o.status === "failed" ? "text-red-600" : o.status === "done" ? "text-green-700" : "text-neutral-700";
  const label = o.status === "queued" ? `${o.verified ? "Paid" : "Ordered"} ${ago(o.createdAt)}` : o.status === "printing" ? "Printing" : o.status === "done" ? `Printed ${ago(o.doneAt)}` : `Failed: ${o.error ?? "unknown"}`;
  return (
    <div className="flex items-center gap-3 rounded-xl border border-neutral-200 p-2">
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
        <button className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-semibold" onClick={onReprint}>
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
  useQuietPoll(load, 30000);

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
    <section className="space-y-2 rounded-2xl border border-neutral-200 p-4 text-sm">
      <h2 className="font-bold">Event guests</h2>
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
        <button className="rounded-lg border border-neutral-300 px-3 py-2 font-semibold" onClick={download}>
          Download guest list
        </button>
        {mail?.ready && mail.pending > 0 && (
          <button className="rounded-lg bg-violet-600 px-3 py-2 font-semibold text-white disabled:opacity-40" disabled={busy} onClick={sendPending}>
            Send waiting emails
          </button>
        )}
      </div>
    </section>
  );
}
