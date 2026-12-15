"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Camera, Check, Loader2, Minus, Plus, Sparkles, Truck, Wand2, X } from "lucide-react";
import Link from "next/link";
import CameraCapture from "@/components/camera-capture";
import { addStickerBorder, composePrintSheet, slotPlacement, trimmedAspect } from "@/lib/booth-print";
import { PREVIEW_LOOKS, STUDIO_LOOKS, lookById } from "@/lib/studio-themes";
import { cn } from "@/lib/utils";

interface EventPart { orderId: string; event: string; date: string; sheets: string[]; stickers: string[]; hero: string | null }
interface Made { url: string; style: string | null; bonus?: boolean }
interface Props {
  k: string;
  name: string | null;
  hasAccount: boolean;
  photoUrl: string | null;
  events: EventPart[];
  made: Made[];
  limit: number;
  paid: boolean;
}

const PILL = "https://mesticker.fun/brand/handle-pill.png";
const SLOTS = 12; // pack13: 12 stickers + the handle pill
const FIRST = 1499, EXTRA = 999;
const price = (n: number) => `$${((FIRST + Math.max(0, n - 1) * EXTRA) / 100).toFixed(2)}`;
const GRAD = "bg-gradient-to-br from-[#7C5CFC] to-[#FF6B9D]";
const CHECKER = "bg-[repeating-conic-gradient(#f3eefc_0_25%,#fff_0_50%)] bg-[length:16px_16px]";

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `Something went wrong (${r.status})`), j);
  return j as T;
}

function shrink(src: string, max = 1280): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL("image/jpeg", 0.88));
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

type View = "home" | "create" | "result";
type Pending = { kind: "create" } | { kind: "buy" } | null;

/**
 * A returning guest's page, two screens that each fit a phone without scrolling:
 * home (their sheet + buy, previews of themselves in other looks, "create more") and
 * create (photo, a style or theme, or their own idea).
 */
export default function MeStudio({ k, name, hasAccount: initialAccount, photoUrl, events, made: initialMade, limit, paid }: Props) {
  const [view, setView] = useState<View>("home");
  const [account, setAccount] = useState(initialAccount);
  const [made, setMade] = useState<Made[]>(initialMade);
  const [error, setError] = useState<string | null>(null);

  // ---- free previews of them in other looks ("see yourself as…")
  const [previews, setPreviews] = useState<Record<string, string | "loading" | "failed">>(() =>
    Object.fromEntries(initialMade.filter((m) => m.bonus && m.style).map((m) => [m.style!, m.url]))
  );
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !photoUrl) return;
    started.current = true;
    PREVIEW_LOOKS.filter((id) => !previews[id]).forEach(async (look) => {
      setPreviews((p) => ({ ...p, [look]: "loading" }));
      for (let i = 0; i < 12; i++) {
        try {
          const r = await post<{ url?: string; pending?: boolean }>("/api/me/preview", { k, look });
          if (r.url) {
            setPreviews((p) => ({ ...p, [look]: r.url! }));
            setMade((m) => (m.some((x) => x.url === r.url) ? m : [...m, { url: r.url!, style: look, bonus: true }]));
            return;
          }
        } catch {
          break;
        }
        await new Promise((res) => setTimeout(res, 8000));
      }
      setPreviews((p) => ({ ...p, [look]: "failed" }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- the sheets they can buy: each party sheet, plus a new one once they've made stickers
  const party = useMemo(() => events.filter((e) => e.sheets[0]), [events]);
  const fresh = made.filter((m) => !m.bonus);
  const [tab, setTab] = useState<string>(party[0]?.orderId ?? "new");
  const [sheets, setSheets] = useState(1);
  const [ordering, setOrdering] = useState(false);

  // the new sheet: their newest stickers first, then previews, then party stickers, 12 in all
  const eventStickers = useMemo(() => Array.from(new Set(events.flatMap((e) => e.stickers))), [events]);
  const newUrls = useMemo(() => new Set(made.map((m) => m.url)), [made]);
  const picked = useMemo(
    () => Array.from(new Set([...[...fresh].reverse().map((m) => m.url), ...made.filter((m) => m.bonus).map((m) => m.url), ...eventStickers])).slice(0, SLOTS),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [made, eventStickers]
  );
  const [bordered, setBordered] = useState<Record<string, string>>({});
  useEffect(() => {
    made.forEach((m) => {
      if (!bordered[m.url]) addStickerBorder(m.url).then((b) => setBordered((x) => ({ ...x, [m.url]: b }))).catch(() => {});
    });
  }, [made, bordered]);
  const printable = useCallback((u: string) => (newUrls.has(u) ? bordered[u] ?? null : u), [newUrls, bordered]);
  const [newSheet, setNewSheet] = useState<string | null>(null);
  useEffect(() => {
    if (!made.length || !picked.length) return;
    const srcs = picked.map(printable);
    if (srcs.some((s) => !s)) return;
    const filled = Array.from({ length: SLOTS }, (_, i) => srcs[i % srcs.length]!);
    let live = true;
    composePrintSheet([...filled, PILL], "pack13").then((p) => live && setNewSheet(p)).catch(() => {});
    return () => {
      live = false;
    };
  }, [picked, printable, made.length]);
  const tabs = [...party.map((e) => ({ id: e.orderId, label: party.length > 1 ? e.event : "Party sheet" })), ...(made.length ? [{ id: "new", label: fresh.length ? `New sheet · ${fresh.length} new` : "New sheet" }] : [])];
  const current = party.find((e) => e.orderId === tab);
  const shown = current ? current.sheets[0] : newSheet;

  // ---- account (email unlocks creating and ordering)
  const [pending, setPending] = useState<Pending>(null);
  const [form, setForm] = useState({ name: name ?? "", email: "", marketing: true });
  const [savingAcct, setSavingAcct] = useState(false);
  const needAccount = (p: Pending, ok = false) => {
    if (account || ok) return false;
    setPending(p);
    return true;
  };

  // ---- create
  const [look, setLook] = useState<string>("pixar");
  const [idea, setIdea] = useState("");
  const [selfie, setSelfie] = useState<string | null>(null);
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<string | null>(null);
  const left = Math.max(0, limit - fresh.length);

  const create = async (ok = false) => {
    if (needAccount({ kind: "create" }, ok)) return;
    setBusy(true);
    setError(null);
    try {
      const r = await post<{ url: string; style: string }>("/api/me/generate", { k, style: look, idea: idea.trim() || undefined, photo: selfie ? await shrink(selfie) : undefined });
      setMade((m) => [...m, { url: r.url, style: r.style }]);
      setLast(r.url);
      setTab("new");
      setView("result");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const buy = async (ok = false) => {
    if (needAccount({ kind: "buy" }, ok)) return;
    setOrdering(true);
    setError(null);
    try {
      let body: Record<string, unknown>;
      if (current) body = { k, reprint: current.orderId, sheets };
      else {
        const srcs = picked.map(printable) as string[];
        // new stickers go up with their white edge, so the printer cuts around them
        const urls = await Promise.all(picked.map(async (u, i) => (newUrls.has(u) ? (await post<{ url: string }>("/api/upload", { image: srcs[i] })).url : u)));
        const filled = Array.from({ length: SLOTS }, (_, i) => ({ url: urls[i % urls.length], src: srcs[i % srcs.length] }));
        const items = await Promise.all(
          [...filled, { url: PILL, src: PILL }].map(async (f, i) => ({ n: i + 1, url: f.url, ...slotPlacement("pack13", i, await trimmedAspect(f.src)), ...(i === SLOTS ? { brand: true } : {}) }))
        );
        body = { k, items, sheets };
      }
      const r = await post<{ url: string }>("/api/me/order", body);
      window.location.href = r.url;
    } catch (e) {
      setError((e as Error).message);
      setOrdering(false);
    }
  };

  const saveAccount = async () => {
    setSavingAcct(true);
    setError(null);
    try {
      await post("/api/me/account", { k, ...form });
      setAccount(true);
      const p = pending;
      setPending(null);
      // carry on with what they were doing
      setTimeout(() => (p?.kind === "create" ? create(true) : p?.kind === "buy" ? buy(true) : null), 0);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSavingAcct(false);
    }
  };

  const openCreate = (id?: string) => {
    if (id) {
      setLook(id);
      setIdea("");
    }
    setError(null);
    setView("create");
  };

  const avatar = selfie ?? photoUrl;
  const previewTiles = PREVIEW_LOOKS.map((id) => ({ id, look: lookById(id)!, state: previews[id] }));
  const extraMade = [...fresh].reverse();

  return (
    <main className="fixed inset-0 overflow-hidden bg-gradient-to-b from-[#f7f2ff] to-[#fff1f6] text-[#1d1530]">
      <div className="mx-auto flex h-full max-w-md flex-col">
        {/* ================= HOME ================= */}
        {view === "home" && (
          <>
            <header className="flex shrink-0 items-center justify-between px-5 pb-1 pt-4">
              <Link href="/" className="bg-gradient-to-br from-[#7C5CFC] to-[#FF6B9D] bg-clip-text font-display text-[22px] font-bold text-transparent">MeSticker</Link>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {photoUrl && <img src={photoUrl} alt="" className="h-9 w-9 rounded-full border-2 border-white object-cover shadow" />}
            </header>

            {paid && (
              <div className="mx-5 mt-1 flex shrink-0 items-center gap-2 rounded-2xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900 ring-1 ring-emerald-200">
                <Truck size={16} className="shrink-0" /> <b>Order received!</b> We&apos;ll print and mail it.
              </div>
            )}

            {tabs.length > 1 && (
              <div className="mt-2 flex shrink-0 gap-2 px-5">
                {tabs.map((t) => (
                  <button key={t.id} onClick={() => setTab(t.id)} className={cn("rounded-full px-3 py-1.5 text-[13px] font-extrabold", tab === t.id ? "bg-[#1d1530] text-white" : "bg-white text-[#7a7190] ring-1 ring-[#eee8ff]")}>
                    {t.label}
                  </button>
                ))}
              </div>
            )}

            {/* the sheet + buy: takes whatever height is left */}
            <section className="mt-3 flex min-h-0 flex-1 items-center gap-4 px-5">
              <div className="flex h-full min-h-0 w-[56%] items-center justify-center">
                {shown ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={shown} alt="Your sticker sheet" className="max-h-full w-auto max-w-full rounded-xl bg-white object-contain shadow-[0_14px_30px_rgba(60,20,90,.2)]" />
                ) : (
                  <div className={cn("flex aspect-[3/5] max-h-full w-full items-center justify-center rounded-xl", CHECKER)}>
                    <Loader2 className="animate-spin text-[#7C5CFC]" />
                  </div>
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col justify-center gap-2.5">
                <div>
                  <div className="font-display text-[22px] font-bold leading-[1.05]">{current ? (name ? `${name}'s party sheet` : "Your party sheet") : "Your new sheet"}</div>
                  <div className="mt-1 text-[13px] text-[#7a7190]">{current ? current.event : "Your new stickers + party favorites"}</div>
                </div>
                <div className="flex h-12 items-center justify-between rounded-2xl border-2 border-[#eee8ff] bg-white">
                  <button aria-label="Fewer" onClick={() => setSheets((n) => Math.max(1, n - 1))} className="flex h-full w-10 items-center justify-center text-[#7C5CFC] disabled:opacity-30" disabled={sheets <= 1}>
                    <Minus size={20} strokeWidth={3} />
                  </button>
                  <span className="text-center text-[18px] font-extrabold leading-none">
                    {sheets}
                    <span className="block text-[10px] font-bold text-[#8b84a0]">sheet{sheets > 1 ? "s" : ""}</span>
                  </span>
                  <button aria-label="More" onClick={() => setSheets((n) => Math.min(5, n + 1))} className="flex h-full w-10 items-center justify-center text-[#7C5CFC] disabled:opacity-30" disabled={sheets >= 5}>
                    <Plus size={20} strokeWidth={3} />
                  </button>
                </div>
                <button onClick={() => buy()} disabled={ordering || !shown} className={cn("flex h-14 items-center justify-center gap-2 rounded-[18px] text-[16px] font-extrabold text-white shadow-[0_10px_24px_rgba(124,92,252,.35)] disabled:opacity-60", GRAD)}>
                  {ordering ? <Loader2 className="animate-spin" size={18} /> : null} Buy · {price(sheets)}
                </button>
                <div className="text-center text-[12px] text-[#8b84a0]">Printed by us · mailed free in the US</div>
              </div>
            </section>

            {error && view === "home" && <p className="mx-5 mt-2 shrink-0 rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}

            {/* see yourself as… */}
            <div className="shrink-0 px-5 pb-2 pt-4 font-display text-[20px] font-bold">See yourself as… 👀</div>
            <div className="flex shrink-0 gap-3 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
              {extraMade.map((m) => (
                <button key={m.url} onClick={() => setTab("new")} className="w-[112px] flex-none text-left [@media(min-height:780px)]:w-[124px]">
                  <div className={cn("relative h-[136px] [@media(min-height:780px)]:h-[156px] overflow-hidden rounded-[18px] ring-2 ring-[#7C5CFC]", CHECKER)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={m.url} alt="" className="h-full w-full object-contain p-1" />
                    <span className="absolute left-1.5 top-1.5 rounded-full bg-[#7C5CFC] px-1.5 text-[10px] font-extrabold text-white">NEW</span>
                  </div>
                  <div className="mt-1 truncate text-[13px] font-bold">{lookById(m.style)?.name ?? m.style ?? "Yours"}</div>
                </button>
              ))}
              {previewTiles.map(({ id, look: l, state }) => {
                const ready = state && state !== "loading" && state !== "failed";
                return (
                  <button key={id} onClick={() => openCreate(id)} className="w-[112px] flex-none text-left [@media(min-height:780px)]:w-[124px]">
                    <div className={cn("relative h-[136px] [@media(min-height:780px)]:h-[156px] overflow-hidden rounded-[18px]", ready ? CHECKER : "bg-white")}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={ready ? (state as string) : l.image} alt="" className={cn("h-full w-full", ready ? "object-contain p-1" : "object-cover object-top", state === "loading" && "opacity-40 blur-[2px]")} />
                      {state === "loading" && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-[11px] font-extrabold text-[#7C5CFC]">
                          <Loader2 className="animate-spin" size={20} /> Drawing you…
                        </div>
                      )}
                    </div>
                    <div className="mt-1 truncate text-[13px] font-bold">{l.name}</div>
                  </button>
                );
              })}
            </div>

            <div className="shrink-0 px-5 pb-5 pt-4">
              <button onClick={() => openCreate()} className="flex h-14 w-full items-center justify-center gap-2 rounded-[18px] border-2 border-[#e4dcff] bg-white text-[17px] font-extrabold text-[#7C5CFC]">
                <Sparkles size={18} /> Create more stickers
              </button>
            </div>
          </>
        )}

        {/* ================= CREATE ================= */}
        {view === "create" && (
          <>
            <header className="flex shrink-0 items-center justify-between px-5 pb-1 pt-4">
              <button onClick={() => setView("home")} className="flex items-center gap-1 font-extrabold text-[#7C5CFC]">
                <ArrowLeft size={18} /> Back
              </button>
              <span className="rounded-full border-[1.5px] border-[#eee8ff] bg-white px-3 py-1.5 text-[13px] font-bold">{left} free left</span>
            </header>
            <h1 className="shrink-0 px-5 pt-1 font-display text-[28px] font-bold leading-tight">Create more ✨</h1>

            <div className="grid shrink-0 grid-cols-2 gap-2.5 px-5 pt-3">
              <button onClick={() => setSelfie(null)} className={cn("flex items-center gap-2 rounded-[18px] bg-white p-2 text-left text-[13px] font-extrabold", !selfie ? "border-[2.5px] border-[#7C5CFC]" : "border-2 border-[#eee8ff]")}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {photoUrl && <img src={photoUrl} alt="" className="h-11 w-11 rounded-xl object-cover" />}
                <span>
                  Booth photo
                  <br />
                  <span className="text-[#7C5CFC]">{!selfie ? "✓ selected" : "use this"}</span>
                </span>
              </button>
              <button onClick={() => setCamera(true)} className={cn("flex items-center justify-center gap-2 rounded-[18px] bg-white p-2 text-[13px] font-extrabold text-[#7C5CFC]", selfie ? "border-[2.5px] border-[#7C5CFC]" : "border-2 border-dashed border-[#d9d0ff]")}>
                {selfie ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={selfie} alt="" className="h-11 w-11 rounded-xl object-cover" />
                    <span className="text-left text-[#1d1530]">
                      New photo
                      <br />
                      <span className="text-[#7C5CFC]">✓ selected</span>
                    </span>
                  </>
                ) : (
                  <>
                    <Camera size={18} /> Take new photo
                  </>
                )}
              </button>
            </div>

            <div className="shrink-0 px-5 pb-2 pt-3.5 text-[15px] font-extrabold">Choose a style or theme</div>
            <div className="grid min-h-0 flex-1 auto-rows-[118px] grid-cols-3 gap-2.5 overflow-y-auto px-5 pb-1 [scrollbar-width:none]">
              {STUDIO_LOOKS.map((l) => {
                const mine = previews[l.id];
                const img = mine && mine !== "loading" && mine !== "failed" ? mine : null;
                const on = look === l.id && !idea.trim();
                return (
                  <button key={l.id} onClick={() => { setLook(l.id); setIdea(""); }} className={cn("relative overflow-hidden rounded-2xl bg-white", on ? "ring-[3px] ring-[#7C5CFC]" : "ring-1 ring-black/5", img && CHECKER)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={img ?? l.image} alt="" className={cn("h-full w-full", img ? "object-contain p-1" : "object-cover object-top")} />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-b from-transparent to-black/65 px-1.5 pb-1 pt-4 text-left text-[12px] font-extrabold text-white">{l.name}</div>
                    {on && (
                      <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#7C5CFC] text-white">
                        <Check size={12} strokeWidth={3} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="shrink-0 px-5 pt-3">
              <input
                value={idea}
                onChange={(e) => setIdea(e.target.value)}
                maxLength={240}
                placeholder="✍️ Or type your own idea: ski trip, superhero…"
                className={cn("w-full rounded-2xl border-2 bg-white px-3.5 py-3 text-base outline-none", idea.trim() ? "border-[#7C5CFC]" : "border-[#eee8ff]")}
              />
            </div>
            {error && <p className="mx-5 mt-2 shrink-0 rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
            <div className="shrink-0 px-5 pb-5 pt-3">
              <button onClick={() => create()} disabled={busy || left === 0} className={cn("flex h-14 w-full items-center justify-center gap-2 rounded-[18px] text-[17px] font-extrabold text-white shadow-[0_10px_24px_rgba(124,92,252,.35)] disabled:opacity-60", GRAD)}>
                <Wand2 size={18} /> {left ? "Create my sticker" : "All free stickers used"}
              </button>
            </div>
          </>
        )}

        {/* ================= RESULT ================= */}
        {view === "result" && last && (
          <>
            <header className="flex shrink-0 items-center justify-between px-5 pb-1 pt-4">
              <button onClick={() => setView("create")} className="flex items-center gap-1 font-extrabold text-[#7C5CFC]">
                <ArrowLeft size={18} /> Back
              </button>
              <span className="rounded-full border-[1.5px] border-[#eee8ff] bg-white px-3 py-1.5 text-[13px] font-bold">{left} free left</span>
            </header>
            <h1 className="shrink-0 px-5 pt-1 font-display text-[28px] font-bold leading-tight">Look at you! 🤩</h1>
            <div className="flex min-h-0 flex-1 items-center justify-center px-8 py-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={last} alt="Your new sticker" className={cn("max-h-full max-w-full rounded-3xl object-contain p-3 shadow-[0_14px_30px_rgba(60,20,90,.15)]", CHECKER)} />
            </div>
            <div className="shrink-0 space-y-2.5 px-5 pb-5">
              <button onClick={() => { setTab("new"); setView("home"); }} className={cn("flex h-14 w-full items-center justify-center gap-2 rounded-[18px] text-[17px] font-extrabold text-white shadow-[0_10px_24px_rgba(124,92,252,.35)]", GRAD)}>
                Put it on a sheet · Buy
              </button>
              <button onClick={() => setView("create")} disabled={left === 0} className="flex h-14 w-full items-center justify-center gap-2 rounded-[18px] border-2 border-[#e4dcff] bg-white text-[17px] font-extrabold text-[#7C5CFC] disabled:opacity-50">
                <Sparkles size={18} /> {left ? `Make another (${left} left)` : "All free stickers used"}
              </button>
            </div>
          </>
        )}
      </div>

      {/* drawing overlay */}
      {busy && (
        <div className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-white/90 backdrop-blur">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {avatar && <img src={avatar} alt="" className="h-28 w-28 animate-pulse rounded-full object-cover ring-4 ring-[#7C5CFC]/40" />}
          <div className="flex items-center gap-2 font-display text-[22px] font-bold">
            <Loader2 className="animate-spin text-[#7C5CFC]" /> Drawing you…
          </div>
          <div className="text-[14px] text-[#7a7190]">About 30 seconds. Don&apos;t close this page.</div>
        </div>
      )}

      {/* camera */}
      {camera && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black">
          <button onClick={() => setCamera(false)} aria-label="Close camera" className="absolute right-4 top-4 z-10 rounded-full bg-white/20 p-2 text-white">
            <X size={22} />
          </button>
          <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center p-4">
            <CameraCapture onCapture={(img) => { setSelfie(img); setCamera(false); }} />
          </div>
        </div>
      )}

      {/* email sheet: unlocks creating and ordering */}
      {pending && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={() => setPending(null)}>
          <div className="mx-auto w-full max-w-md rounded-t-3xl bg-white p-5 pb-7" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <div className="font-display text-[22px] font-bold leading-tight">{pending.kind === "create" ? `Unlock ${limit} free stickers 🎨` : "Where should we send it? 💌"}</div>
              <button onClick={() => setPending(null)} aria-label="Close" className="p-1 text-[#8b84a0]">
                <X size={20} />
              </button>
            </div>
            <p className="mt-1 text-[14px] text-[#7a7190]">Add your email so we can save your stickers and send your receipt.</p>
            <div className="mt-3 grid gap-2">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="First name" className="rounded-2xl border-2 border-[#eee8ff] px-3.5 py-3 text-base outline-none focus:border-[#7C5CFC]" />
              <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} type="email" placeholder="Email" autoFocus className="rounded-2xl border-2 border-[#eee8ff] px-3.5 py-3 text-base outline-none focus:border-[#7C5CFC]" />
              <label className="flex items-center gap-2 text-[13px] text-[#7a7190]">
                <input type="checkbox" checked={form.marketing} onChange={(e) => setForm({ ...form, marketing: e.target.checked })} /> Send me new styles and offers
              </label>
              {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
              <button onClick={saveAccount} disabled={savingAcct || !form.email.includes("@")} className={cn("flex h-14 items-center justify-center gap-2 rounded-[18px] text-[17px] font-extrabold text-white disabled:opacity-50", GRAD)}>
                {savingAcct && <Loader2 className="animate-spin" size={18} />} Continue
              </button>
              <p className="text-center text-[11px] text-[#8b84a0]">
                By continuing you agree to our <a href="/terms" className="underline">Terms</a> and <a href="/privacy" className="underline">Privacy Policy</a>.
              </p>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
