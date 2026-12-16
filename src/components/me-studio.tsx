"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Camera, Check, ChevronLeft, ChevronRight, ImagePlus, Loader2, Minus, Plus, ShoppingBag, Sparkles, Truck, X } from "lucide-react";
import CameraCapture from "@/components/camera-capture";
import { addStickerBorder, composePrintSheet, slotPlacement, trimmedAspect } from "@/lib/booth-print";
import { DECK, SHEET_RECIPE, deckLook } from "@/lib/studio-themes";
import { MAX_SHEETS, dollars, perSheet, sheetTotal } from "@/lib/studio-price";
import type { StudioSheet } from "@/lib/studio";
import { cn } from "@/lib/utils";

interface EventPart { orderId: string; event: string; date: string; sheets: string[]; stickers: string[]; hero: string | null }
interface Props {
  k: string;
  name: string | null;
  hasAccount: boolean;
  photoUrl: string | null;
  events: EventPart[];
  sheets: StudioSheet[];
  photos: string[];
  left: number;
  paid: boolean;
}

const PILL = "https://mesticker.fun/brand/handle-pill.png";
const GRAD = "bg-gradient-to-br from-[#7C5CFC] to-[#FF6B9D]";
const CHECKER = "bg-[repeating-conic-gradient(#f4f0fb_0_25%,#fff_0_50%)] bg-[length:16px_16px]";
const BIG = cn("flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-[17px] font-extrabold text-white shadow-[0_10px_24px_rgba(124,92,252,.32)] disabled:opacity-50", GRAD);
const IDEAS = ["🏖️ Beach day", "🦸 Superhero", "🎂 Birthday", "⛷️ Ski trip", "🎃 Halloween", "👑 Royal portrait", "🐶 With my dog", "🎤 Rock star"];
const LADDER = [1, 2, 3, 5, 10];

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `Something went wrong (${r.status})`), j);
  return j as T;
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

const borderCache = new Map<string, Promise<string>>();
const bordered = (src: string) => {
  if (!borderCache.has(src)) borderCache.set(src, addStickerBorder(src));
  return borderCache.get(src)!;
};
const recipeSrcs = (s: StudioSheet) => SHEET_RECIPE.map((r) => (r === "hero" ? s.hero : s.poses[r] ?? null));

/** a card in the deck: a booth sheet, a ready-made style, a sheet they made, or "your idea" */
type Card =
  | { key: string; kind: "party"; title: string; sub: string; hero: string | null; sheetImg: string; orderId: string }
  | { key: string; kind: "sheet"; title: string; sub: string; lookId: string; sheet: StudioSheet | null }
  | { key: string; kind: "idea"; title: string; sub: string };

/**
 * A guest's page: swipe through yourself in ready-made styles (sticker on top, the full sheet
 * below), add any sheets to one bag, check out once. The last card makes a style of their own.
 */
export default function MeStudio({ k, name, hasAccount: initialAccount, photoUrl, events, sheets: initialSheets, photos: savedPhotos, left: initialLeft, paid }: Props) {
  const [account, setAccount] = useState(initialAccount);
  const [left, setLeft] = useState(initialLeft);
  const [error, setError] = useState<string | null>(null);
  const [sheets, setSheets] = useState<StudioSheet[]>(initialSheets);
  const upd = useCallback((id: number, f: (s: StudioSheet) => StudioSheet) => setSheets((all) => all.map((s) => (s.id === id ? f(s) : s))), []);

  // ---- the cards
  const party = useMemo(() => events.filter((e) => e.sheets[0]), [events]);
  const cards: Card[] = useMemo(() => {
    const own = sheets.filter((s) => !s.bonus);
    return [
      ...party.map((e) => ({ key: `p${e.orderId}`, kind: "party" as const, title: "Your party sheet", sub: e.event, hero: e.hero, sheetImg: e.sheets[0], orderId: e.orderId })),
      ...own.map((s) => ({ key: `s${s.id}`, kind: "sheet" as const, title: s.label ? s.label.replace(/^./, (c) => c.toUpperCase()) : "Your style", sub: "Your own idea", lookId: s.look, sheet: s })),
      ...DECK.map((d) => ({ key: `d${d.id}`, kind: "sheet" as const, title: d.name, sub: d.tagline, lookId: d.id, sheet: sheets.find((s) => s.bonus && s.look === d.id) ?? null })),
      { key: "idea", kind: "idea" as const, title: "Your idea", sub: "Dream up your own" },
    ];
  }, [party, sheets]);

  // ---- ready-made styles: their main sticker in each look (drawn ahead; asked for here in case it isn't yet)
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    DECK.filter((d) => !initialSheets.some((s) => s.bonus && s.look === d.id)).forEach(async (d) => {
      for (let i = 0; i < 40; i++) {
        try {
          const r = await post<{ sheet?: StudioSheet; pending?: boolean }>("/api/me/deck", { k, look: d.id });
          if (r.sheet) return setSheets((all) => (all.some((s) => s.id === r.sheet!.id) ? all : [...all, r.sheet!]));
        } catch {
          if (i > 2) return;
        }
        await wait(6000);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- poses: drawn for the card they're on and the next one, so the sheet's ready when they get there
  const [idx, setIdx] = useState(0);
  const requested = useRef(new Set<string>());
  useEffect(() => {
    [cards[idx], cards[idx + 1]].forEach((c) => {
      if (c?.kind !== "sheet" || !c.sheet?.hero) return;
      const s = c.sheet;
      s.poses.forEach((done, i) => {
        const key = `${s.id}:${i}`;
        if (done || requested.current.has(key)) return;
        requested.current.add(key);
        post<{ url: string }>("/api/me/sheet/pose", { k, sheet: s.id, i })
          .catch(() => post<{ url: string }>("/api/me/sheet/pose", { k, sheet: s.id, i }))
          .then((p) => upd(s.id, (x) => ({ ...x, poses: x.poses.map((v, j) => (j === i ? p.url : v)) })))
          .catch(() => requested.current.delete(key));
      });
    });
  }, [idx, cards, k, upd]);

  // ---- sheet pictures, composed on the phone as stickers arrive (saved once complete)
  const [pics, setPics] = useState<Record<number, string>>(() => Object.fromEntries(initialSheets.filter((s) => s.sheetUrl).map((s) => [s.id, s.sheetUrl!])));
  const savedPic = useRef(new Set(initialSheets.filter((s) => s.sheetUrl).map((s) => s.id)));
  const composed = useRef(new Map<number, string>());
  useEffect(() => {
    sheets.forEach(async (s) => {
      if (!s.hero || savedPic.current.has(s.id)) return;
      const sig = recipeSrcs(s).map((u) => (u ? 1 : 0)).join("");
      if (composed.current.get(s.id) === sig) return;
      composed.current.set(s.id, sig);
      const srcs = await Promise.all(recipeSrcs(s).map((u) => (u ? bordered(u).catch(() => null) : null)));
      const pic = await composePrintSheet([...srcs, PILL], "pack13").catch(() => null);
      if (!pic) return;
      setPics((p) => ({ ...p, [s.id]: pic }));
      if (srcs.every(Boolean)) {
        savedPic.current.add(s.id);
        post<{ url: string }>("/api/upload", { image: pic })
          .then((r) => post("/api/me/sheet/image", { k, sheet: s.id, url: r.url }))
          .catch(() => savedPic.current.delete(s.id));
      }
    });
  }, [sheets, k]);

  // ---- swiping (native scroll-snap), with arrows, tabs and a first-visit nudge so nobody misses it
  const deckRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const goTo = (i: number) => {
    const el = deckRef.current?.children[i] as HTMLElement | undefined;
    if (el && deckRef.current) deckRef.current.scrollTo({ left: el.offsetLeft - 20, behavior: "smooth" });
  };
  const onScroll = () => {
    const d = deckRef.current;
    if (!d) return;
    const w = (d.children[0] as HTMLElement | undefined)?.offsetWidth ?? 1;
    const i = Math.round(d.scrollLeft / (w + 12));
    if (i !== idx) setIdx(Math.max(0, Math.min(cards.length - 1, i)));
  };
  useEffect(() => {
    (tabsRef.current?.children[idx] as HTMLElement | undefined)?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [idx]);
  const [swiped, setSwiped] = useState(false);
  useEffect(() => {
    if (idx > 0) setSwiped(true);
  }, [idx]);
  useEffect(() => {
    const d = deckRef.current;
    if (!d) return;
    const t1 = setTimeout(() => d.scrollTo({ left: 90, behavior: "smooth" }), 1100);
    const t2 = setTimeout(() => d.scrollTo({ left: 0, behavior: "smooth" }), 1700);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);

  // ---- the bag: any sheets, one checkout, priced on the total
  const [bag, setBag] = useState<Record<string, number>>({});
  const [bagOpen, setBagOpen] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const count = Object.values(bag).reduce((a, b) => a + b, 0);
  const setQty = (key: string, n: number) =>
    setBag((b) => {
      const total = Object.entries(b).reduce((a, [k2, v]) => a + (k2 === key ? 0 : v), 0);
      const q = Math.max(0, Math.min(n, MAX_SHEETS - total));
      const next = { ...b };
      if (q) next[key] = q;
      else delete next[key];
      return next;
    });
  const nextTier = LADDER.find((n) => n > count && perSheet(n) < perSheet(Math.max(1, count)));
  const cardFor = (key: string) => cards.find((c) => c.key === key);
  const imgOf = (c: Card | undefined) => (!c ? null : c.kind === "party" ? c.sheetImg : c.kind === "sheet" && c.sheet ? pics[c.sheet.id] ?? c.sheet.hero : null);

  const [ordering, setOrdering] = useState(false);
  const checkout = async () => {
    setOrdering(true);
    setError(null);
    try {
      const cart: unknown[] = [];
      for (const [key, qty] of Object.entries(bag)) {
        const c = cardFor(key);
        if (c?.kind === "party") cart.push({ party: c.orderId, qty });
        else if (c?.kind === "sheet" && c.sheet) {
          const s = sheets.find((x) => x.id === c.sheet!.id)!;
          const raw = recipeSrcs(s);
          if (raw.some((u) => !u)) throw new Error(`Your ${c.title} sheet is still being drawn. Give it a few seconds!`);
          // each sticker goes up with its white edge, so the printer cuts around it
          const up = new Map<string, { url: string; src: string }>();
          for (const u of Array.from(new Set(raw as string[]))) {
            const b = await bordered(u);
            up.set(u, { url: (await post<{ url: string }>("/api/upload", { image: b })).url, src: b });
          }
          const slots = [...(raw as string[]).map((u) => up.get(u)!), { url: PILL, src: PILL }];
          const items = await Promise.all(slots.map(async (f, i) => ({ n: i + 1, url: f.url, ...slotPlacement("pack13", i, await trimmedAspect(f.src)), ...(i === slots.length - 1 ? { brand: true } : {}) })));
          cart.push({ sheet: s.id, qty, items });
        }
      }
      const r = await post<{ url: string }>("/api/me/order", { k, cart });
      window.location.href = r.url;
    } catch (e) {
      setError((e as Error).message);
      setOrdering(false);
    }
  };

  // ---- your idea
  const [idea, setIdea] = useState("");
  const [photo, setPhoto] = useState<{ kind: "booth" } | { kind: "saved"; url: string } | { kind: "new"; data: string }>({ kind: "booth" });
  const [camera, setCamera] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [needEmail, setNeedEmail] = useState(false);
  const [form, setForm] = useState({ name: name ?? "", email: "", marketing: true });
  const [savingAcct, setSavingAcct] = useState(false);
  const photoSrc = photo.kind === "booth" ? photoUrl : photo.kind === "saved" ? photo.url : photo.data;

  const create = async (ok = false) => {
    if (!account && !ok) return setNeedEmail(true);
    setBusy(true);
    setError(null);
    try {
      const r = await post<{ sheet: StudioSheet; left: number }>("/api/me/sheet", {
        k,
        idea: idea.trim(),
        photo: photo.kind === "new" ? photo.data : undefined,
        photoUrl: photo.kind === "saved" ? photo.url : undefined,
      });
      setLeft(r.left);
      setIdea("");
      setSheets((all) => [r.sheet, ...all]);
      // their new card sits right after the party sheets; take them to it
      setTimeout(() => goTo(party.length), 150);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const saveAccount = async () => {
    setSavingAcct(true);
    setError(null);
    try {
      await post("/api/me/account", { k, ...form });
      setAccount(true);
      setNeedEmail(false);
      setTimeout(() => create(true), 0);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSavingAcct(false);
    }
  };

  return (
    <main className="fixed inset-0 overflow-hidden bg-[#FBF9FE] text-[#1a1325]">
      <div className="mx-auto flex h-full max-w-md flex-col">
        <header className="flex shrink-0 items-center justify-between px-5 pb-1 pt-3.5">
          <Link href="/" className="bg-gradient-to-br from-[#7C5CFC] to-[#FF6B9D] bg-clip-text font-display text-[21px] font-bold text-transparent">MeSticker</Link>
          <span className="text-[13px] font-bold text-[#7d7591]">{name ? `Hey ${name} 👋` : "Hey there 👋"}</span>
        </header>
        {paid && (
          <div className="mx-5 mb-1 flex shrink-0 items-center gap-2 rounded-2xl bg-emerald-50 px-3 py-2 text-[13px] text-emerald-900 ring-1 ring-emerald-200">
            <Truck size={16} className="shrink-0" /> <b>Order received!</b> We&apos;ll print and mail it.
          </div>
        )}

        {/* every style, at a glance: tap to jump */}
        <div ref={tabsRef} className="flex shrink-0 gap-1.5 overflow-x-auto px-5 py-1.5 [scrollbar-width:none]">
          {cards.map((c, i) => {
            const thumb = c.kind === "party" ? c.hero : c.kind === "sheet" ? c.sheet?.hero : null;
            return (
              <button
                key={c.key}
                onClick={() => goTo(i)}
                className={cn(
                  "flex flex-none items-center gap-1.5 rounded-full py-1 pl-1 pr-3 text-[13px] font-bold transition",
                  i === idx ? "bg-[#1a1325] text-white" : c.kind === "idea" ? "border-[1.5px] border-dashed border-[#c9b9ff] bg-white text-[#7C5CFC]" : "border-[1.5px] border-[#ece6f6] bg-white text-[#5f5774]"
                )}
              >
                <span className={cn("flex h-7 w-7 items-center justify-center overflow-hidden rounded-full", i === idx ? "bg-white/15" : "bg-[#f4f0fb]")}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {thumb ? <img src={thumb} alt="" className="h-full w-full object-cover object-top" /> : c.kind === "idea" ? <Plus size={14} /> : <Loader2 size={12} className="animate-spin text-[#7C5CFC]" />}
                </span>
                {c.kind === "party" ? "Party" : c.kind === "idea" ? "Your idea" : c.title.length > 14 ? c.title.slice(0, 13) + "…" : c.title}
                {bag[c.key] ? <span className="ml-0.5 rounded-full bg-[#7C5CFC] px-1.5 text-[10px] text-white">{bag[c.key]}</span> : null}
              </button>
            );
          })}
        </div>

        {/* the deck */}
        <div className="relative min-h-0 flex-1">
          <div ref={deckRef} onScroll={onScroll} className="flex h-full snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-5 px-5 py-2 [scrollbar-width:none]">
            {cards.map((c, i) => (
              <div key={c.key} className={cn("relative flex h-full w-[calc(100%-56px)] flex-none snap-start flex-col overflow-hidden rounded-[26px] bg-white shadow-[0_2px_4px_rgba(30,10,60,.04),0_14px_34px_rgba(30,10,60,.10)] transition-opacity", i !== idx && "opacity-70")}>
                {c.kind === "idea" ? (
                  <IdeaCard
                    idea={idea}
                    setIdea={setIdea}
                    left={left}
                    photoUrl={photoUrl}
                    savedPhotos={savedPhotos}
                    photo={photo}
                    setPhoto={setPhoto}
                    onUpload={() => fileRef.current?.click()}
                    onCamera={() => setCamera(true)}
                    onCreate={() => create()}
                    busy={busy}
                    error={idx === i ? error : null}
                  />
                ) : (
                  <StyleCard
                    card={c}
                    pic={c.kind === "party" ? c.sheetImg : c.sheet ? pics[c.sheet.id] ?? null : null}
                    qty={bag[c.key] ?? 0}
                    onAdd={(n) => setQty(c.key, n)}
                    onZoom={setZoom}
                    canAdd={count < MAX_SHEETS}
                  />
                )}
              </div>
            ))}
            <div className="w-1 flex-none" />
          </div>
          {idx > 0 && (
            <button aria-label="Previous style" onClick={() => goTo(idx - 1)} className="absolute left-1.5 top-[38%] flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-[#1a1325] shadow-[0_4px_14px_rgba(30,10,60,.18)]">
              <ChevronLeft size={22} />
            </button>
          )}
          {idx < cards.length - 1 && (
            <button aria-label="Next style" onClick={() => goTo(idx + 1)} className={cn("absolute right-1.5 top-[38%] flex h-12 w-12 items-center justify-center rounded-full text-white shadow-[0_6px_18px_rgba(124,92,252,.45)]", GRAD, !swiped && "animate-[nudge_1.4s_ease-in-out_infinite]")}>
              <ChevronRight size={26} strokeWidth={3} />
            </button>
          )}
        </div>

        {/* where am I + what's next */}
        <div className="flex shrink-0 items-center justify-center gap-2 pb-1 pt-0.5 text-[12.5px] font-bold text-[#7d7591]">
          {idx < cards.length - 1 ? (
            <button onClick={() => goTo(idx + 1)} className="flex items-center gap-1 text-[#7C5CFC]">
              Swipe for {cards[idx + 1].kind === "idea" ? "your own idea" : `${cards[idx + 1].title}`} <ChevronRight size={15} />
            </button>
          ) : (
            <span>That&apos;s every style · {idx + 1} of {cards.length}</span>
          )}
          <span className="text-[#c8c1d8]">·</span>
          <span>
            {idx + 1}/{cards.length}
          </span>
        </div>

        {/* bag / pricing */}
        <div className="shrink-0 px-5 pb-4 pt-1">
          {count === 0 ? (
            <div className="rounded-2xl bg-white px-3 py-2.5 ring-1 ring-[#ece6f6]">
              <div className="text-center text-[11px] font-extrabold uppercase tracking-wide text-[#7d7591]">The more sheets, the less each · free shipping</div>
              <div className="mt-1.5 grid grid-cols-4 gap-1.5 text-center">
                {[1, 2, 3, 5].map((n) => (
                  <div key={n} className={cn("rounded-xl py-1", n === 3 ? "bg-[#f1ecfb]" : "")}>
                    <div className="text-[13px] font-extrabold">{n} for {dollars(sheetTotal(n))}</div>
                    <div className="text-[10.5px] font-bold text-[#7d7591]">{dollars(perSheet(n))} each</div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <>
              {nextTier && (
                <div className="mb-1.5 text-center text-[12.5px] font-bold text-[#7C5CFC]">
                  🔥 Add {nextTier - count} more → {nextTier} for {dollars(sheetTotal(nextTier))} ({dollars(perSheet(nextTier))} each)
                </div>
              )}
              <button onClick={() => setBagOpen(true)} className="flex h-[60px] w-full items-center justify-between rounded-2xl bg-[#1a1325] pl-4 pr-2 text-white shadow-[0_12px_30px_rgba(20,10,40,.28)]">
                <span className="flex items-center gap-2 text-left">
                  <ShoppingBag size={20} />
                  <span>
                    <span className="block text-[15px] font-extrabold">
                      {count} sheet{count > 1 ? "s" : ""} · {dollars(sheetTotal(count))}
                    </span>
                    <span className="block text-[11.5px] opacity-70">{dollars(perSheet(count))} each · free shipping</span>
                  </span>
                </span>
                <span className={cn("flex h-11 items-center rounded-xl px-4 text-[15px] font-extrabold", GRAD)}>Checkout →</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* the bag */}
      {bagOpen && (
        <div className="fixed inset-0 z-40 flex items-end bg-black/45" onClick={() => setBagOpen(false)}>
          <div className="mx-auto max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-white px-5 pb-7 pt-2.5" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto mb-3 h-[5px] w-10 rounded-full bg-[#e3ddef]" />
            <div className="flex items-center justify-between">
              <div className="font-display text-[24px] font-bold">Your bag</div>
              <button onClick={() => setBagOpen(false)} aria-label="Close" className="p-1 text-[#7d7591]">
                <X size={20} />
              </button>
            </div>
            <div className="mt-3 grid gap-3">
              {Object.entries(bag).map(([key, q]) => {
                const c = cardFor(key);
                const img = imgOf(c);
                return (
                  <div key={key} className="flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {img ? <img src={img} alt="" className="h-16 w-11 rounded-md border border-[#ece6f6] bg-white object-contain" /> : <div className="h-16 w-11 rounded-md bg-[#f4f0fb]" />}
                    <div className="min-w-0 flex-1 truncate text-[15px] font-extrabold">{c?.kind === "party" ? "Party sheet" : c?.title}</div>
                    <Stepper value={q} onChange={(n) => setQty(key, n)} max={MAX_SHEETS - count + q} small />
                  </div>
                );
              })}
            </div>
            {nextTier && (
              <button onClick={() => { setBagOpen(false); const i = cards.findIndex((c) => c.kind !== "idea" && !bag[c.key]); if (i >= 0) goTo(i); }} className="mt-4 flex w-full items-center gap-2 rounded-2xl bg-gradient-to-br from-[#efe9ff] to-[#ffe9f1] px-3.5 py-3 text-left text-[13.5px]">
                <span className="text-[18px]">💸</span>
                <span className="flex-1">
                  Add <b>{nextTier - count} more</b> and every sheet is <b>{dollars(perSheet(nextTier))}</b>
                </span>
                <b className="text-[#7C5CFC]">Pick one →</b>
              </button>
            )}
            <div className="mt-4 flex items-center justify-between text-[15px]">
              <span className="text-[#7d7591]">
                {count} × {dollars(perSheet(count))} · free US shipping
              </span>
              <b className="text-[18px]">{dollars(sheetTotal(count))}</b>
            </div>
            {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
            <button onClick={checkout} disabled={ordering || !count} className="mt-4 flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#1a1325] text-[18px] font-extrabold text-white disabled:opacity-50">
              {ordering && <Loader2 className="animate-spin" size={18} />} Pay · {dollars(sheetTotal(count))}
            </button>
            <p className="mt-2 text-center text-[12px] text-[#7d7591]">Apple Pay, Google Pay or card. Printed by us and mailed in 3–5 days.</p>
          </div>
        </div>
      )}

      {/* full sheet */}
      {zoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-5" onClick={() => setZoom(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoom} alt="Sticker sheet" className="max-h-full max-w-full rounded-xl bg-white" />
          <button aria-label="Close" className="absolute right-4 top-4 rounded-full bg-white/20 p-2 text-white">
            <X size={22} />
          </button>
        </div>
      )}

      {/* drawing their idea */}
      {busy && (
        <div className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-white/90 px-8 text-center backdrop-blur">
          <div className="rounded-full bg-[conic-gradient(#7C5CFC,#FF6B9D,#ffd36b,#7C5CFC)] p-1.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {photoSrc && <img src={photoSrc} alt="" className="h-36 w-36 animate-pulse rounded-full border-4 border-white object-cover" />}
          </div>
          <div className="font-display text-[26px] font-bold leading-tight">Drawing you…</div>
          <div className="text-[14px] text-[#7d7591]">About 30 seconds. Your new sheet appears as its own card.</div>
        </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          const data = await new Promise<string>((res, rej) => {
            const r = new FileReader();
            r.onload = () => res(String(r.result));
            r.onerror = rej;
            r.readAsDataURL(f);
          }).catch(() => null);
          if (data) setPhoto({ kind: "new", data: await shrink(data) });
        }}
      />
      {camera && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black">
          <button onClick={() => setCamera(false)} aria-label="Close camera" className="absolute right-4 top-4 z-10 rounded-full bg-white/20 p-2 text-white">
            <X size={22} />
          </button>
          <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center p-4">
            <CameraCapture onCapture={async (img) => { setCamera(false); setPhoto({ kind: "new", data: await shrink(img) }); }} />
          </div>
        </div>
      )}

      {needEmail && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={() => setNeedEmail(false)}>
          <div className="mx-auto w-full max-w-md rounded-t-3xl bg-white p-5 pb-7" onClick={(e) => e.stopPropagation()}>
            <div className="font-display text-[22px] font-bold leading-tight">Save your new sheet 🎨</div>
            <p className="mt-1 text-[14px] text-[#7d7591]">Your email keeps everything you make on your account.</p>
            <div className="mt-3 grid gap-2">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="First name" className="rounded-2xl border-2 border-[#ece6f6] px-3.5 py-3 text-base outline-none focus:border-[#7C5CFC]" />
              <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} type="email" placeholder="Email" autoFocus className="rounded-2xl border-2 border-[#ece6f6] px-3.5 py-3 text-base outline-none focus:border-[#7C5CFC]" />
              <label className="flex items-center gap-2 text-[13px] text-[#7d7591]">
                <input type="checkbox" checked={form.marketing} onChange={(e) => setForm({ ...form, marketing: e.target.checked })} /> Send me new styles and offers
              </label>
              {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
              <button onClick={saveAccount} disabled={savingAcct || !form.email.includes("@")} className={BIG}>
                {savingAcct && <Loader2 className="animate-spin" size={18} />} Continue
              </button>
              <p className="text-center text-[11px] text-[#7d7591]">
                By continuing you agree to our <a href="/terms" className="underline">Terms</a> and <a href="/privacy" className="underline">Privacy Policy</a>.
              </p>
            </div>
          </div>
        </div>
      )}
      <style>{`@keyframes nudge{0%,100%{transform:translateX(0)}50%{transform:translateX(5px)}}@keyframes pop{0%{transform:scale(.6);opacity:0}100%{transform:scale(1);opacity:1}}`}</style>
    </main>
  );
}

function Stepper({ value, onChange, max = MAX_SHEETS, small = false }: { value: number; onChange: (n: number) => void; max?: number; small?: boolean }) {
  return (
    <div className={cn("flex items-center rounded-xl border-[1.5px] border-[#ece6f6] bg-white", small ? "h-10" : "h-[52px]")}>
      <button aria-label="Fewer" onClick={() => onChange(value - 1)} className="flex h-full w-10 items-center justify-center text-[#7C5CFC]">
        <Minus size={18} strokeWidth={3} />
      </button>
      <span className="min-w-[22px] text-center text-[16px] font-extrabold">{value}</span>
      <button aria-label="More" onClick={() => onChange(value + 1)} disabled={value >= max} className="flex h-full w-10 items-center justify-center text-[#7C5CFC] disabled:opacity-30">
        <Plus size={18} strokeWidth={3} />
      </button>
    </div>
  );
}

function StyleCard({ card, pic, qty, onAdd, onZoom, canAdd }: { card: Exclude<Card, { kind: "idea" }>; pic: string | null; qty: number; onAdd: (n: number) => void; onZoom: (u: string) => void; canAdd: boolean }) {
  const hero = card.kind === "party" ? card.hero : card.sheet?.hero ?? null;
  const s = card.kind === "sheet" ? card.sheet : null;
  const posesDone = s ? s.poses.filter(Boolean).length : 0;
  const drawing = card.kind === "sheet" && (!s || posesDone < s.poses.length);
  const look = card.kind === "sheet" ? deckLook(card.lookId) : null;
  return (
    <>
      <div className="flex items-start justify-between px-4 pt-3.5">
        <div className="min-w-0">
          <div className="truncate font-display text-[22px] font-bold leading-none">{card.title}</div>
          <div className="mt-1 truncate text-[12px] text-[#7d7591]">{card.sub}</div>
        </div>
        {card.kind === "party" && <span className="rounded-full bg-[#f1ecfb] px-2.5 py-1 text-[11px] font-extrabold text-[#7C5CFC]">🎉 Original</span>}
      </div>
      {/* you, in this style */}
      <div className={cn("relative mx-3.5 mt-2.5 flex min-h-0 flex-[1.15] items-center justify-center rounded-[18px]", CHECKER)}>
        {hero ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={hero} alt="" className="h-full max-h-full w-full animate-[pop_.5s_ease-out] object-contain p-2 drop-shadow-[0_8px_14px_rgba(40,10,60,.18)]" />
        ) : (
          <div className="flex flex-col items-center gap-2 text-center text-[13px] font-extrabold text-[#7C5CFC]">
            <Loader2 className="animate-spin" size={26} />
            Drawing you{look ? ` as ${look.name}` : ""}…
          </div>
        )}
      </div>
      {/* the sheet */}
      <div className="flex min-h-0 flex-1 items-center gap-3 px-4 pt-2.5">
        <button onClick={() => pic && onZoom(pic)} className="flex h-full min-h-0 items-center">
          {pic ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={pic} alt="Sticker sheet" className="h-full max-h-full w-auto rounded-md border border-[#ece6f6] bg-white object-contain shadow-[0_6px_16px_rgba(40,10,80,.12)]" />
          ) : (
            <div className={cn("aspect-[3/5] h-full rounded-md", CHECKER)} />
          )}
        </button>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-extrabold">The full sheet</div>
          <div className="text-[12px] leading-snug text-[#7d7591]">13 kiss-cut stickers · 4 × 6.7 in</div>
          {drawing ? (
            <div className="mt-1.5 flex items-center gap-1.5 text-[12px] font-bold text-[#7C5CFC]">
              <Loader2 size={13} className="animate-spin" /> {hero ? `Adding poses ${posesDone}/7` : "Starting…"}
            </div>
          ) : (
            pic && (
              <button onClick={() => onZoom(pic)} className="mt-1.5 text-[12px] font-bold text-[#7C5CFC]">
                Tap to see it big
              </button>
            )
          )}
        </div>
      </div>
      <div className="px-3.5 pb-3.5 pt-3">
        {qty ? (
          <div className="flex gap-2">
            <div className="flex h-[52px] flex-1 items-center justify-center gap-1.5 rounded-2xl bg-emerald-50 text-[15px] font-extrabold text-emerald-700">
              <Check size={18} strokeWidth={3} /> In your bag
            </div>
            <Stepper value={qty} onChange={onAdd} />
          </div>
        ) : (
          <button onClick={() => onAdd(1)} disabled={!hero || !canAdd} className={cn(BIG, "h-[52px] text-[16px]")}>
            <Plus size={18} strokeWidth={3} /> Add this sheet
          </button>
        )}
      </div>
    </>
  );
}

function IdeaCard(p: {
  idea: string;
  setIdea: (s: string) => void;
  left: number;
  photoUrl: string | null;
  savedPhotos: string[];
  photo: { kind: "booth" } | { kind: "saved"; url: string } | { kind: "new"; data: string };
  setPhoto: (x: { kind: "booth" } | { kind: "saved"; url: string }) => void;
  onUpload: () => void;
  onCamera: () => void;
  onCreate: () => void;
  busy: boolean;
  error: string | null;
}) {
  const tiles = [
    ...(p.photo.kind === "new" ? [{ src: p.photo.data, on: true, pick: null }] : []),
    ...(p.photoUrl ? [{ src: p.photoUrl, on: p.photo.kind === "booth", pick: { kind: "booth" } as const }] : []),
    ...p.savedPhotos.slice(0, 3).map((u) => ({ src: u, on: p.photo.kind === "saved" && p.photo.url === u, pick: { kind: "saved", url: u } as const })),
  ];
  return (
    <div className="flex h-full flex-col overflow-y-auto px-4 pb-3.5 pt-4 [scrollbar-width:none]">
      <div className="font-display text-[24px] font-bold leading-tight">Dream up your own ✨</div>
      <div className="mt-1 text-[13px] text-[#7d7591]">Any theme. We draw a whole sheet of you.</div>
      <textarea
        value={p.idea}
        onChange={(e) => p.setIdea(e.target.value)}
        maxLength={200}
        rows={2}
        placeholder="e.g. ski trip in retro 70s gear"
        className={cn("mt-3 w-full resize-none rounded-2xl border-2 bg-white px-3.5 py-3 text-base outline-none", p.idea.trim() ? "border-[#7C5CFC]" : "border-[#ece6f6]")}
      />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {IDEAS.map((t) => (
          <button key={t} onClick={() => p.setIdea(t.replace(/^\S+\s/, ""))} className="rounded-full bg-[#f1ecfb] px-2.5 py-1.5 text-[12px] font-bold text-[#7C5CFC]">
            {t}
          </button>
        ))}
      </div>
      <div className="mt-3.5 text-[11px] font-extrabold uppercase tracking-wide text-[#7d7591]">Photo</div>
      <div className="mt-1.5 flex gap-2">
        {tiles.map((t) => (
          <button key={t.src.slice(-40)} onClick={() => t.pick && p.setPhoto(t.pick)} className={cn("h-14 w-14 flex-none overflow-hidden rounded-xl", t.on ? "ring-[3px] ring-[#7C5CFC]" : "ring-1 ring-black/10")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={t.src} alt="" className="h-full w-full object-cover" />
          </button>
        ))}
        <button onClick={p.onCamera} className="flex h-14 w-14 flex-none flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#c9b9ff] text-[10px] font-extrabold text-[#7C5CFC]">
          <Camera size={16} /> Selfie
        </button>
        <button onClick={p.onUpload} className="flex h-14 w-14 flex-none flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#c9b9ff] text-[10px] font-extrabold text-[#7C5CFC]">
          <ImagePlus size={16} /> Upload
        </button>
      </div>
      <div className="flex-1" />
      {p.error && <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{p.error}</p>}
      <button onClick={p.onCreate} disabled={!p.idea.trim() || p.busy || p.left === 0} className={cn(BIG, "mt-3")}>
        <Sparkles size={18} /> {p.left === 0 ? "Order a sheet to unlock more" : "Create my sheet"}
      </button>
      <div className="mt-1.5 text-center text-[11.5px] text-[#7d7591]">Free · {p.left} left · about 30 seconds</div>
    </div>
  );
}
