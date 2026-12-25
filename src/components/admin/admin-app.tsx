"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bell, CalendarDays, ChartNoAxesColumn, ListOrdered, MessageCircle, Printer, WifiOff } from "lucide-react";
import { useQuietPoll } from "@/lib/use-quiet-poll";
import { headline, needsDecision, type AdminMail, type AdminOrder, type AdminStation } from "@/lib/admin/rules";
import { cn } from "@/lib/utils";
import Alerts from "./alerts";
import { call } from "./bits";
import ChatList, { type Chats } from "./chats";
import Events, { isOpen, type Requests } from "./events";
import Now from "./now";
import Numbers from "./numbers";
import { MailPanel, OrderPanel, TrayQuestion } from "./panels";
import Queue from "./queue";

const TABS = [
  { id: "now", name: "Now", Icon: Printer },
  { id: "queue", name: "Queue", Icon: ListOrdered },
  { id: "events", name: "Events", Icon: CalendarDays },
  { id: "chats", name: "Chats", Icon: MessageCircle },
  { id: "numbers", name: "Numbers", Icon: ChartNoAxesColumn },
  { id: "alerts", name: "Alerts", Icon: Bell },
] as const;
type Tab = (typeof TABS)[number]["id"];
const tabFrom = (url: string): Tab => TABS.find((t) => t.id === new URL(url, location.origin).searchParams.get("tab"))?.id ?? "now";

// eslint-disable-next-line @next/next/no-img-element
const Wordmark = ({ className }: { className: string }) => <img src="/admin/wordmark.webp" alt="MeSticker" width={420} height={152} className={cn("h-auto", className)} />;

export type Act = (body: { on: "order" | "mail"; id: string; action: string; nothingCameOut?: boolean; confirmed?: boolean }) => Promise<boolean>;
export type Open = { kind: "order" | "mail" | "tray"; id: string } | null;

/** The owner's admin. The printer's status is asked for every few seconds while someone's looking; orders only when something changed. */
export default function AdminApp({ email, logOut }: { email: string; logOut: () => Promise<void> }) {
  const [tab, setTab] = useState<Tab>("now");
  const [station, setStation] = useState<{ s: AdminStation | null; at: number } | null>(null);
  const [queue, setQueue] = useState<{ orders: AdminOrder[]; mail: AdminMail[] } | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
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
      setLost(e instanceof Error ? e.message : "No connection.");
    }
    setNow(Date.now());
  }, [loadQueue]);
  useQuietPoll(look, 10_000);

  // Instagram chats: read once for the badge, then only while that tab is open
  const [chats, setChats] = useState<Chats | null>(null);
  const [chatsLost, setChatsLost] = useState<string | null>(null);
  const loadChats = useCallback(async () => {
    try {
      setChats(await call<Chats>("/api/admin/chats"));
      setChatsLost(null);
    } catch (e) {
      setChatsLost(e instanceof Error ? e.message : "Couldn't load your Instagram chats.");
    }
  }, []);
  useQuietPoll(loadChats, tab === "chats" ? 15_000 : 3600_000);
  const wake = useCallback(async (id: string) => {
    try {
      setChats(await call<Chats>("/api/admin/chats", { id }));
    } catch (e) {
      setToast(e instanceof Error ? e.message : "That didn't work.");
    }
  }, []);

  // booking requests: once for the badge, then only while that tab is open
  const [events, setEvents] = useState<Requests | null>(null);
  const [eventsLost, setEventsLost] = useState<string | null>(null);
  const loadEvents = useCallback(async () => {
    try {
      setEvents(await call<Requests>("/api/admin/events"));
      setEventsLost(null);
    } catch (e) {
      setEventsLost(e instanceof Error ? e.message : "Couldn't load your booking requests.");
    }
  }, []);
  useQuietPoll(loadEvents, tab === "events" ? 5 * 60_000 : 3600_000);
  const change = useCallback(async (what: { id: string; answered: boolean } | { id: string; send: string; req: string }) => {
    try {
      setEvents(await call<Requests>("/api/admin/events", what));
      return true;
    } catch (e) {
      setToast(e instanceof Error ? e.message : "That didn't work.");
      return false;
    }
  }, []);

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
    history.pushState(null, "", t === "now" ? "/admin" : `/admin?tab=${t}`);
    window.scrollTo(0, 0);
  };
  const act: Act = useCallback(async (body) => {
    let ok = true;
    try {
      await call("/api/admin/act", body);
      setOpen(null);
    } catch (e) {
      ok = false;
      setToast(e instanceof Error ? e.message : "That didn't work.");
    }
    await loadQueue().catch(() => {});
    return ok;
  }, [loadQueue]);

  // the report ages between two looks
  const live = useMemo(() => station && (station.s ? { ...station.s, secondsAgo: station.s.secondsAgo + Math.max(0, Math.round((now - station.at) / 1000)) } : null), [station, now]);
  const ready = station && queue;
  const head = ready ? headline(live, queue.orders, now) : null;
  const badge = queue ? queue.orders.filter(needsDecision).length + queue.mail.filter((m) => m.status === "paid").length : 0;
  const badges: Partial<Record<Tab, number>> = { queue: badge, chats: chats?.chats.filter((c) => c.state === "needsYou").length ?? 0, events: events?.requests.filter(isOpen).length ?? 0 };
  const order = open && open.kind !== "mail" ? queue?.orders.find((o) => o.id === open.id) : null;
  const mail = open?.kind === "mail" ? queue?.mail.find((m) => m.id === open.id) : null;

  const nav = (side: boolean) =>
    TABS.map(({ id, name, Icon }) => (
      <button key={id} onClick={() => go(id)} aria-current={tab === id ? "page" : undefined} className={cn("relative flex items-center justify-center rounded-[20px] font-bold", side ? "h-12 justify-start gap-3 px-4 text-[16px]" : "h-[52px] min-w-0 flex-1 flex-col gap-1 text-[13px] leading-none", tab === id ? "bg-[color:var(--pop-pink)] text-[color:var(--paper)]" : cn("text-[color:var(--ink-soft)]", side && "hover:bg-[color:var(--blush)]"))}>
        <Icon size={side ? 20 : 19} strokeWidth={2.2} />
        {name}
        {!!badges[id] && <span className={cn("flex h-5 min-w-5 items-center justify-center rounded-full bg-[color:var(--sunshine)] px-1.5 text-[13px] text-[color:var(--ink)]", side ? "ml-auto" : "absolute right-[calc(50%-26px)] top-0.5")}>{badges[id]}</span>}
      </button>
    ));

  return (
    <div className="ms-admin ph-no-capture min-h-dvh lg:flex">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-1 border-r border-[color:var(--hairline)] p-5 lg:flex">
        <Wordmark className="mb-6 ml-2 w-[150px]" />
        <nav className="flex flex-col gap-1">{nav(true)}</nav>
      </aside>
      <main className="mx-auto w-full max-w-md px-4 pb-32 pt-[max(14px,env(safe-area-inset-top))] lg:max-w-5xl lg:px-10 lg:pb-12 lg:pt-10">
        <Wordmark className="mb-4 w-[118px] lg:hidden" />
        {lost && <p role="status" className="mb-3 flex items-center gap-2 rounded-2xl bg-[color:var(--sunshine)] px-4 py-3 text-[15px] font-bold "><WifiOff size={18} className="shrink-0" /> {lost}</p>}
        {tab === "now" && <Now head={head} station={live} queue={queue} now={now} onOpen={setOpen} act={act} goQueue={() => go("queue")} />}
        {tab === "queue" && <Queue queue={queue} now={now} onOpen={setOpen} act={act} />}
        {tab === "events" && <Events data={events} error={eventsLost} now={now} change={change} />}
        {tab === "chats" && <ChatList data={chats} error={chatsLost} now={now} wake={wake} />}
        {tab === "numbers" && <Numbers />}
        {tab === "alerts" && <Alerts email={email} logOut={logOut} />}
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-30 px-4 pb-[max(14px,env(safe-area-inset-bottom))] lg:hidden">
        <div className="mx-auto flex max-w-[400px] gap-1 rounded-[26px] bg-[color:var(--paper)] p-[5px] [box-shadow:var(--shadow-card)]">{nav(false)}</div>
      </nav>
      {open?.kind === "order" && order && <OrderPanel order={order} now={now} act={act} onClose={() => setOpen(null)} onTray={() => setOpen({ kind: "tray", id: order.id })} />}
      {open?.kind === "tray" && order && <TrayQuestion order={order} act={act} onClose={() => setOpen(null)} />}
      {mail && <MailPanel mail={mail} act={act} onClose={() => setOpen(null)} />}
      {toast && <p role="alert" popover="manual" ref={(el) => { if (el && !el.matches(":popover-open")) el.showPopover(); }} className="fixed inset-x-4 bottom-28 top-auto m-auto max-w-md rounded-2xl bg-[color:var(--ink)] px-5 py-3.5 text-center text-[15px] font-bold text-[color:var(--paper)] shadow-xl lg:bottom-8">{toast}</p>}
    </div>
  );
}
