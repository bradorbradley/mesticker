"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bell, CalendarDays, ChartNoAxesColumn, House, MessageCircle, Package, Printer, Users, WifiOff } from "lucide-react";
import { useQuietPoll } from "@/lib/use-quiet-poll";
import type { Home as HomeData } from "@/lib/admin/home";
import type { OnlineOrders } from "@/lib/admin/orders";
import type { Person } from "@/lib/admin/people-math";
import { headline, needsDecision, type AdminMail, type AdminOrder, type AdminStation } from "@/lib/admin/rules";
import { cn } from "@/lib/utils";
import Alerts from "./alerts";
import { Big, call, Choice, plural } from "./bits";
import ChatList, { type Chats } from "./chats";
import Events, { type EventsData, type SaveEvent } from "./events";
import Home, { type Days, type Todo } from "./home";
import Now from "./now";
import Numbers from "./numbers";
import Orders from "./orders";
import { MailPanel, OrderPanel, TrayQuestion } from "./panels";
import People, { PersonPanel } from "./people";
import Queue from "./queue";

const TABS = [
  { id: "home", name: "Home", Icon: House },
  { id: "orders", name: "Orders", Icon: Package },
  { id: "events", name: "Events", Icon: CalendarDays },
  { id: "people", name: "People", Icon: Users },
  { id: "chats", name: "Chats", Icon: MessageCircle },
  // on a phone these three are the round buttons at the top, and a button on Home
  { id: "printer", name: "Printer", Icon: Printer },
  { id: "numbers", name: "Numbers", Icon: ChartNoAxesColumn },
  { id: "alerts", name: "Alerts", Icon: Bell },
] as const;
type Tab = (typeof TABS)[number]["id"];
const BOTTOM = TABS.slice(0, 5), TOP = TABS.filter((t) => t.id === "printer" || t.id === "alerts");
/** alerts sent before this page was rebuilt still open the right thing */
const OLD: Record<string, Tab> = { now: "printer", queue: "orders" };
const tabFrom = (url: string): Tab => {
  const t = new URL(url, location.origin).searchParams.get("tab") ?? "home";
  return TABS.find((x) => x.id === (OLD[t] ?? t))?.id ?? "home";
};

// eslint-disable-next-line @next/next/no-img-element
const Wordmark = ({ className }: { className: string }) => <img src="/admin/wordmark.webp" alt="MeSticker" width={420} height={152} className={cn("h-auto", className)} />;

export type Act = (body: { on: "order" | "mail"; id: string; action: string; nothingCameOut?: boolean; confirmed?: boolean }) => Promise<boolean>;
export type Open = { kind: "order" | "mail" | "tray" | "person"; id: string } | null;

const said = (e: unknown, or: string) => (e instanceof Error ? e.message : or);
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** One of the page's lists: read when first needed, and again every so often while its tab is open. */
function useList<T>(url: string, wanted: boolean, every: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!wanted) return;
    try {
      setData(await call<T>(url));
      setError(null);
    } catch (e) {
      setError(said(e, "That didn't load."));
    }
  }, [url, wanted]);
  useQuietPoll(load, every);
  return { data, error, setData, load };
}

/** The owner's admin. The printer's status is asked for every few seconds while someone's looking; orders only when something changed. */
export default function AdminApp({ email, logOut, demo }: { email: string; logOut: () => Promise<void>; demo?: boolean }) {
  const [tab, setTab] = useState<Tab | null>(null);
  const [station, setStation] = useState<{ s: AdminStation | null; at: number } | null>(null);
  const [queue, setQueue] = useState<{ orders: AdminOrder[]; mail: AdminMail[] } | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [prints, setPrints] = useState<"now" | "all">("now");
  const [now, setNow] = useState(() => Date.now());
  const seen = useRef<string | null | undefined>(undefined);

  const loadQueue = useCallback(async () => {
    const q = await call<{ orders: AdminOrder[]; mail: AdminMail[]; v: string | null }>("/api/admin/queue");
    seen.current = q.v;
    setQueue(q);
  }, []);
  const look = useCallback(async () => {
    try {
      const st = await call<{ station: AdminStation | null; v: string | null }>("/api/admin/status");
      setStation({ s: st.station, at: Date.now() });
      if (seen.current === undefined || st.v !== seen.current) await loadQueue();
      setLost(null);
    } catch (e) {
      setLost(said(e, "No connection."));
    }
    setNow(Date.now());
  }, [loadQueue]);
  useQuietPoll(look, 10_000);

  // the other tabs: chats and events once for their badges, then only while they're open
  const chats = useList<Chats>("/api/admin/chats", true, tab === "chats" ? 15_000 : 3600_000);
  const events = useList<EventsData>("/api/admin/events", true, tab === "events" ? 5 * 60_000 : 3600_000);
  const people = useList<{ people: Person[] }>("/api/admin/people", tab === "people" || open?.kind === "person", 10 * 60_000);
  const orders = useList<OnlineOrders>("/api/admin/orders", tab === "orders", 5 * 60_000);

  const [days, setDays] = useState<Days>("7");
  const [home, setHome] = useState<Partial<Record<Days, HomeData>>>({});
  const [homeLost, setHomeLost] = useState<string | null>(null);
  const [homeBusy, setHomeBusy] = useState(false);
  const loadHome = useCallback(async (fresh = false) => {
    if (tab !== "home") return;
    setHomeBusy(true);
    try {
      const h = await call<HomeData>(`/api/admin/home?days=${days}&tz=${encodeURIComponent(zone())}${fresh ? "&fresh=1" : ""}`);
      setHome((x) => ({ ...x, [days]: h }));
      setHomeLost(null);
    } catch (e) {
      setHomeLost(said(e, "That didn't load."));
    }
    setHomeBusy(false);
  }, [tab, days]);
  const pollHome = useCallback(() => loadHome(), [loadHome]);
  useQuietPoll(pollHome, 10 * 60_000);

  useEffect(() => {
    setTab(tabFrom(location.href));
    const t = setInterval(() => !document.hidden && setNow(Date.now()), 5000);
    const back = () => setTab(tabFrom(location.href));
    // a tapped alert while the app is open
    const msg = (e: MessageEvent) => typeof e.data?.open === "string" && setTab(tabFrom(e.data.open));
    window.addEventListener("popstate", back);
    navigator.serviceWorker?.addEventListener("message", msg);
    return () => {
      clearInterval(t);
      window.removeEventListener("popstate", back);
      navigator.serviceWorker?.removeEventListener("message", msg);
    };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const go = (t: Tab) => {
    if (t === tab) return;
    setTab(t);
    history.pushState(null, "", t === "home" ? location.pathname : `${location.pathname}?tab=${t}`);
    window.scrollTo(0, 0);
  };
  const reloadOrders = orders.load;
  const act: Act = useCallback(async (body) => {
    let ok = true;
    try {
      await call("/api/admin/act", body);
      setOpen(null);
    } catch (e) {
      ok = false;
      setToast(said(e, "That didn't work."));
    }
    await Promise.all([loadQueue().catch(() => {}), reloadOrders()]);
    return ok;
  }, [loadQueue, reloadOrders]);
  const setChats = chats.setData;
  const wake = useCallback(async (id: string) => {
    try {
      setChats(await call<Chats>("/api/admin/chats", { id }));
    } catch (e) {
      setToast(said(e, "That didn't work."));
    }
  }, [setChats]);
  const setEvents = events.setData;
  const saveEvent: SaveEvent = useCallback(async (body) => {
    try {
      setEvents(await call<EventsData>("/api/admin/events", body));
      return null;
    } catch (e) {
      return said(e, "That didn't save.");
    }
  }, [setEvents]);
  const saveBalance = async (dollars: number) => {
    try {
      await call("/api/admin/home", { dollars, tz: zone() });
      await loadHome(true);
      return null;
    } catch (e) {
      return said(e, "That didn't save.");
    }
  };

  // the report ages between two looks
  const live = useMemo(() => station && (station.s ? { ...station.s, secondsAgo: station.s.secondsAgo + Math.max(0, Math.round((now - station.at) / 1000)) } : null), [station, now]);
  const head = station && queue ? headline(live, queue.orders, now) : null;
  const failed = queue?.orders.filter(needsDecision) ?? [];
  const toPrint = queue?.mail.filter((m) => m.status === "paid") ?? [], toPack = queue?.mail.filter((m) => m.status === "printing") ?? [];
  const asked = events.data?.events.filter((e) => e.stage === "new") ?? [];
  const stuck = chats.data?.chats.filter((c) => c.state === "needsYou") ?? [];
  const printerTrouble = !!head && (head.tone === "bad" || failed.length > 0);
  const badges: Partial<Record<Tab, number>> = { orders: toPrint.length, events: asked.length, chats: stuck.length, printer: failed.length || (printerTrouble ? 1 : 0) };

  const loaded = !!queue && (!!events.data || !!events.error) && (!!chats.data || !!chats.error);
  const todo: Todo[] | null = !loaded ? null : [
    ...(asked.length ? [{ id: "events", text: `${plural(asked.length, "booking request")} to answer`, more: asked.map((e) => e.name).slice(0, 3).join(", "), go: () => go("events") }] : []),
    ...(stuck.length ? [{ id: "chats", text: `${stuck.length === 1 ? "1 Instagram chat needs" : `${stuck.length} Instagram chats need`} you`, more: stuck.map((c) => (c.handle ? `@${c.handle}` : c.name ?? "Someone")).slice(0, 3).join(", "), go: () => go("chats") }] : []),
    ...(toPrint.length ? [{ id: "print", text: `${plural(toPrint.length, "online order")} to print`, more: toPrint.map((m) => m.name ?? "No name").slice(0, 3).join(", "), go: () => go("orders") }] : []),
    ...(toPack.length ? [{ id: "pack", text: `${plural(toPack.length, "order")} to pack and mail`, more: toPack.map((m) => m.name ?? "No name").slice(0, 3).join(", "), go: () => go("orders") }] : []),
    ...(head && head.tone === "bad" ? [{ id: "printer", text: head.title === "Offline" ? "The printer is offline" : head.text, more: head.title === "Offline" ? head.text : head.todo ?? undefined, go: () => go("printer") }] : []),
    ...(failed.length && head?.tone !== "bad" ? [{ id: "failed", text: `${plural(failed.length, "print")} didn't finish`, go: () => go("printer") }] : []),
    ...(events.error || chats.error ? [{ id: "lost", text: "Part of this list didn't load", more: events.error ?? chats.error ?? undefined, go: () => location.reload() }] : []),
  ];

  const order = open && (open.kind === "order" || open.kind === "tray") ? queue?.orders.find((o) => o.id === open.id) : null;
  const mail = open?.kind === "mail" ? queue?.mail.find((m) => m.id === open.id) ?? orders.data?.orders.find((m) => m.id === open.id) : null;
  const person = open?.kind === "person" ? people.data?.people.find((p) => p.id === open.id) : null;
  const noPerson = open?.kind === "person" && !!people.data && !person;
  useEffect(() => {
    if (!noPerson) return;
    setOpen(null);
    setToast("They don't have a page any more.");
  }, [noPerson]);
  const onPerson = (id: string) => setOpen({ kind: "person", id });

  const count = (id: Tab, className: string) => !!badges[id] && <span className={cn("flex h-5 min-w-5 items-center justify-center rounded-full bg-[color:var(--sunshine)] px-1.5 text-[13px] font-bold text-[color:var(--ink)]", className)}>{badges[id]}</span>;
  const side = TABS.map(({ id, name, Icon }) => (
    <button key={id} onClick={() => go(id)} aria-current={tab === id ? "page" : undefined} className={cn("relative flex h-12 items-center gap-3 rounded-[20px] px-4 text-[16px] font-bold", tab === id ? "bg-[color:var(--pop-pink)] text-[color:var(--paper)]" : "text-[color:var(--ink-soft)] hover:bg-[color:var(--blush)]")}>
      <Icon size={20} strokeWidth={2.2} />{name}{count(id, "ml-auto")}
    </button>
  ));

  return (
    <div className="ms-admin ph-no-capture min-h-dvh lg:flex">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-1 border-r border-[color:var(--hairline)] p-5 lg:flex">
        <Wordmark className="mb-6 ml-2 w-[150px]" />
        <nav className="flex flex-col gap-1">{side}</nav>
      </aside>
      <main className="mx-auto w-full max-w-md px-4 pb-32 pt-[max(14px,env(safe-area-inset-top))] lg:max-w-5xl lg:px-10 lg:pb-12 lg:pt-10">
        <div className="mb-4 flex items-center justify-between lg:hidden">
          <button onClick={() => go("home")} aria-label="Home"><Wordmark className="w-[118px]" /></button>
          <div className="flex gap-2.5">
            {TOP.map(({ id, name, Icon }) => (
              <button key={id} onClick={() => go(id)} aria-label={name} aria-current={tab === id ? "page" : undefined} className={cn("relative flex h-11 w-11 items-center justify-center rounded-full [box-shadow:var(--shadow-pill)]", tab === id ? "bg-[color:var(--pop-pink)] text-[color:var(--paper)]" : "bg-[color:var(--paper)]")}>
                <Icon size={20} strokeWidth={2.2} />{count(id, "absolute -right-1 -top-1")}
              </button>
            ))}
          </div>
        </div>
        {demo && <p className="mb-3 rounded-2xl bg-[color:var(--sky)] px-4 py-3 text-[15px] font-bold leading-snug">This is a tryout with made-up people and numbers. Nothing you tap changes anything real.</p>}
        {lost && <p role="status" className="mb-3 flex items-center gap-2 rounded-2xl bg-[color:var(--sunshine)] px-4 py-3 text-[15px] font-bold "><WifiOff size={18} className="shrink-0" /> {lost}</p>}
        {tab === "home" && <Home data={home[days] ?? null} error={homeLost} busy={homeBusy} days={days} setDays={setDays} again={() => loadHome(true)} todo={todo} now={now} onNumbers={() => go("numbers")} onBalance={saveBalance} />}
        {tab === "orders" && <Orders all={orders.data} live={queue?.mail ?? null} error={orders.error} now={now} onOpen={setOpen} act={act} onPerson={onPerson} />}
        {tab === "events" && <Events data={events.data} error={events.error} now={now} save={saveEvent} />}
        {tab === "people" && <People people={people.data?.people ?? null} error={people.error} now={now} onOpen={onPerson} />}
        {tab === "chats" && <ChatList data={chats.data} error={chats.error} now={now} wake={wake} />}
        {tab === "printer" && (
          <>
            <Big>Printer</Big>
            <Choice label="What to show" className="mb-5" on={prints} pick={setPrints} all={[{ id: "now", name: "Right now" }, { id: "all", name: "All prints" }]} />
            {prints === "now" ? <Now head={head} station={live} queue={queue} now={now} onOpen={setOpen} act={act} goQueue={() => setPrints("all")} /> : <Queue queue={queue} now={now} onOpen={setOpen} />}
          </>
        )}
        {tab === "numbers" && <Numbers />}
        {tab === "alerts" && <Alerts email={email} logOut={logOut} />}
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-30 px-3 pb-[max(14px,env(safe-area-inset-bottom))] lg:hidden">
        <div className="mx-auto flex max-w-[420px] gap-0.5 rounded-[26px] bg-[color:var(--paper)] p-[5px] [box-shadow:var(--shadow-card)]">
          {BOTTOM.map(({ id, name, Icon }) => (
            <button key={id} onClick={() => go(id)} aria-current={tab === id ? "page" : undefined} className={cn("relative flex h-[54px] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-[20px] text-[13px] font-bold leading-none", tab === id ? "bg-[color:var(--pop-pink)] text-[color:var(--paper)]" : "text-[color:var(--ink-soft)]")}>
              <Icon size={20} strokeWidth={2.2} />{name}{count(id, "absolute right-[calc(50%-26px)] top-0.5")}
            </button>
          ))}
        </div>
      </nav>
      {open?.kind === "order" && order && <OrderPanel order={order} now={now} act={act} onClose={() => setOpen(null)} onTray={() => setOpen({ kind: "tray", id: order.id })} />}
      {open?.kind === "tray" && order && <TrayQuestion order={order} act={act} onClose={() => setOpen(null)} />}
      {mail && <MailPanel mail={mail} act={act} onClose={() => setOpen(null)} onPerson={onPerson} />}
      {person && <PersonPanel key={person.id} person={person} now={now} onClose={() => setOpen(null)} />}
      {toast && <p role="alert" popover="manual" ref={(el) => { if (el && !el.matches(":popover-open")) el.showPopover(); }} className="fixed inset-x-4 bottom-28 top-auto m-auto max-w-md rounded-2xl bg-[color:var(--ink)] px-5 py-3.5 text-center text-[15px] font-bold text-[color:var(--paper)] shadow-xl lg:bottom-8">{toast}</p>}
    </div>
  );
}
