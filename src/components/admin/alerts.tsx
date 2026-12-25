"use client";

import { useCallback, useEffect, useState } from "react";
import { BellRing, Share, Smartphone, SquarePlus } from "lucide-react";
import type { AlertKind, AlertSettings } from "@/lib/admin/alert-rules";
import { Button, call, Card, Switch, Title } from "./bits";

interface State { settings: AlertSettings; phones: { endpoint: string; name: string; at: string }[]; publicKey: string | null }

const KINDS: { id: AlertKind; name: string; more: string }[] = [
  { id: "booking", name: "New booking request", more: "Someone wants you at their event" },
  { id: "chat", name: "Instagram needs you", more: "The bot couldn't answer someone" },
  { id: "printer", name: "Printer needs you", more: "Jams, no paper, stuck" },
  { id: "offline", name: "Printer is offline", more: "Only while a paid order waits" },
  { id: "failed", name: "A sheet didn't print", more: "So you can print it again" },
  { id: "supplies", name: "Paper or ribbon is low", more: "Before it runs out" },
  { id: "mail", name: "New mail order", more: "Someone just paid" },
];
const hourName = (h: number) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;

const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);
const deviceName = () => (/iPhone/.test(navigator.userAgent) ? "iPhone" : /iPad/.test(navigator.userAgent) ? "iPad" : /Android/.test(navigator.userAgent) ? "Android phone" : /Mac/.test(navigator.userAgent) ? "Mac" : /Windows/.test(navigator.userAgent) ? "Windows laptop" : "Browser");
/** iPhones only allow alerts for a page that's on the home screen. */
const needsHomeScreen = () => (/iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) && !matchMedia("(display-mode: standalone)").matches && !(navigator as { standalone?: boolean }).standalone;

type Here = "checking" | "home" | "no" | "blocked" | "off" | "on";

export default function Alerts({ email, logOut }: { email: string; logOut: () => Promise<void> }) {
  const [st, setSt] = useState<State | null>(null);
  const [here, setHere] = useState<Here>("checking");
  const [mine, setMine] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const check = useCallback(async (s: State) => {
    if (needsHomeScreen()) return setHere("home");
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window) || !s.publicKey) return setHere("no");
    if (Notification.permission === "denied") return setHere("blocked");
    const sub = await (await navigator.serviceWorker.getRegistration("/admin"))?.pushManager.getSubscription();
    const known = sub && same(sub.options.applicationServerKey, bytes(s.publicKey)) && s.phones.some((p) => p.endpoint === sub.endpoint);
    setMine(known ? sub.endpoint : null);
    setHere(known ? "on" : "off");
  }, []);
  useEffect(() => {
    call<State>("/api/admin/alerts").then((s) => { setSt(s); return check(s); }).catch((e) => setNote({ ok: false, text: e.message }));
  }, [check]);

  const run = async (name: string, f: () => Promise<string | void>) => {
    setBusy(name);
    setNote(null);
    try {
      const said = await f();
      if (said) setNote({ ok: true, text: said });
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : "That didn't work." });
    }
    setBusy(null);
  };
  const turnOn = () => run("on", async () => {
    // asked straight from the tap: phones refuse it later
    if ((await Notification.requestPermission()) !== "granted") return void setHere(Notification.permission === "denied" ? "blocked" : "off");
    const reg = await navigator.serviceWorker.register("/admin/sw.js", { scope: "/admin", updateViaCache: "none" });
    await new Promise<void>((done, fail) => {
      if (reg.active) return done();
      const w = reg.installing ?? reg.waiting;
      w?.addEventListener("statechange", () => (w.state === "activated" ? done() : w.state === "redundant" && fail(new Error("That didn't work. Reload the page and try again."))));
    });
    const key = bytes(st!.publicKey!);
    const old = await reg.pushManager.getSubscription();
    if (old && !same(old.options.applicationServerKey, key)) await old.unsubscribe();
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const s = await call<State>("/api/admin/alerts", { action: "on", subscription: sub.toJSON(), name: deviceName() });
    setSt(s);
    await check(s);
  });
  const turnOff = (endpoint: string) => run("off", async () => {
    const s = await call<State>("/api/admin/alerts", { action: "off", endpoint });
    if (endpoint === mine) await (await (await navigator.serviceWorker.getRegistration("/admin"))?.pushManager.getSubscription())?.unsubscribe();
    setSt(s);
    await check(s);
  });
  const save = (settings: AlertSettings) => {
    const before = st!;
    setSt({ ...before, settings });
    void run("save", async () => {
      try {
        setSt(await call<State>("/api/admin/alerts", { action: "settings", settings }));
      } catch (e) {
        setSt(before);
        throw e;
      }
    });
  };

  if (!st) return note ? <Card className="text-[17px]">{note.text}</Card> : <div className="h-72 animate-pulse rounded-3xl bg-[color:var(--blush)]" aria-label="Loading" />;
  const { settings } = st;
  const q = settings.quiet;
  const setQuiet = (p: Partial<typeof q>) => save({ ...settings, quiet: { ...q, ...p, tz: Intl.DateTimeFormat().resolvedOptions().timeZone } });
  const others = st.phones.filter((p) => p.endpoint !== mine);
  const hours = (label: string, v: number, set: (h: number) => void) => (
    <label className="flex-1 text-[15px] text-[color:var(--ink-soft)]">{label}
      <select value={v} onChange={(e) => set(Number(e.target.value))} className="mt-1 h-12 w-full rounded-[18px] border-2 border-dashed border-[color:var(--cut-line)] bg-[color:var(--paper)] px-3 text-[17px] font-bold text-[color:var(--ink)]">{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourName(h)}</option>)}</select>
    </label>
  );

  return (
    <>
      <h1 className="mb-5 px-1 font-display text-[32px] font-extrabold leading-none">Alerts</h1>
      <div className="grid items-start gap-5 lg:grid-cols-2 lg:gap-8">
        <div className="grid grid-cols-1 gap-5">
          <Card className="p-6">
            {here === "checking" && <div className="h-28 animate-pulse rounded-2xl bg-[color:var(--blush)]" />}
            {here === "home" && (
              <>
                <h2 className="font-display text-[23px] font-extrabold leading-tight">Put this on your home screen first</h2>
                <p className="mt-1.5 text-[16px] leading-snug">iPhones only send alerts from there.</p>
                <ol className="mt-4 grid gap-3 text-[17px] font-bold">
                  <li className="flex items-center gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[color:var(--liner)]"><Share size={21} /></span>Tap Share in Safari</li>
                  <li className="flex items-center gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[color:var(--liner)]"><SquarePlus size={21} /></span>Tap Add to Home Screen</li>
                  <li className="flex items-center gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[color:var(--liner)]"><Smartphone size={21} /></span>Open MeSticker from there and come back to Alerts</li>
                </ol>
              </>
            )}
            {here === "no" && <p className="text-[17px] leading-snug">{st.publicKey ? "This browser can't get alerts. Try your phone." : "Alerts need the site's login secret, and it isn't set here."}</p>}
            {here === "blocked" && <><h2 className="font-display text-[23px] font-extrabold leading-tight">Alerts are blocked</h2><p className="mt-1.5 text-[16px] leading-snug">Allow notifications for MeSticker in your phone&apos;s settings, then open this page again.</p></>}
            {here === "off" && <><h2 className="font-display text-[23px] font-extrabold leading-tight">Get told on this phone</h2><p className="mb-5 mt-1.5 text-[16px] leading-snug">A buzz when the printer or an order needs you.</p><Button className="w-full" busy={busy === "on"} onClick={turnOn}>Turn on alerts</Button></>}
            {here === "on" && <><h2 className="flex items-center gap-2.5 font-display text-[23px] font-extrabold leading-tight"><BellRing size={23} className="text-[color:var(--status-ok)]" /> On for this {/Mac|Windows|Browser/.test(deviceName()) ? "computer" : "phone"}</h2><div className="mt-5 flex gap-2.5"><Button className="flex-1" busy={busy === "test"} onClick={() => run("test", async () => { await call("/api/admin/alerts", { action: "test", endpoint: mine }); return "Sent. It should show up in a few seconds."; })}>Send me a test</Button><Button look="second" busy={busy === "off"} onClick={() => turnOff(mine!)}>Turn off</Button></div></>}
            {note && <p role="status" className={`mt-4 text-[15px] font-bold leading-snug ${note.ok ? "text-[color:var(--status-ok)]" : "text-[color:var(--status-problem)]"}`}>{note.text}</p>}
          </Card>
          {others.length > 0 && (
            <div>
              <Title>Also on</Title>
              <Card className="grid grid-cols-1 gap-3">{others.map((p) => <div key={p.endpoint} className="flex items-center justify-between"><b className="text-[17px]">{p.name}</b><Button look="row" onClick={() => turnOff(p.endpoint)}>Remove</Button></div>)}</Card>
            </div>
          )}
        </div>
        <div className="grid grid-cols-1 gap-5">
          <div>
            <Title>Tell me about</Title>
            <Card className="grid gap-4">
              {KINDS.map((k) => (
                <div key={k.id} className="flex items-center justify-between gap-4">
                  <p className="text-[17px] leading-snug"><b>{k.name}</b><span className="block text-[15px] text-[color:var(--ink-soft)]">{k.more}</span></p>
                  <Switch label={k.name} on={settings.kinds[k.id]} onChange={(v) => save({ ...settings, kinds: { ...settings.kinds, [k.id]: v } })} />
                </div>
              ))}
            </Card>
          </div>
          <Card>
            <div className="flex items-center justify-between gap-4">
              <p className="text-[17px] leading-snug"><b>Quiet hours</b><span className="block text-[15px] text-[color:var(--ink-soft)]">{q.on ? "Emails still come." : "No buzzing at night"}</span></p>
              <Switch label="Quiet hours" on={q.on} onChange={(on) => setQuiet({ on })} />
            </div>
            {q.on && <div className="mt-4 flex gap-3">{hours("From", q.from, (from) => setQuiet({ from }))}{hours("Until", q.to, (to) => setQuiet({ to }))}</div>}
          </Card>
          <form action={logOut} className="flex items-center justify-between gap-3 px-1">
            <span className="min-w-0 truncate text-[15px] text-[color:var(--ink-soft)]">{email}</span>
            <button className="shrink-0 py-2 text-[15px] font-extrabold text-[color:var(--pop-pink)]">Sign out</button>
          </form>
        </div>
      </div>
    </>
  );
}
