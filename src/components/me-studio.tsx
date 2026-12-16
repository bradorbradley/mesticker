"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, ImagePlus, ChevronDown, ChevronUp, Loader2, Minus, Plus, Sparkles, Truck, Wand2, X } from "lucide-react";
import Link from "next/link";
import CameraCapture from "@/components/camera-capture";
import { addStickerBorder, composePrintSheet, slotPlacement, trimmedAspect } from "@/lib/booth-print";
import { PREVIEW_LOOKS, STUDIO_LOOKS, lookById } from "@/lib/studio-themes";
import { MAX_SHEETS, dollars, perSheet, sheetTotal } from "@/lib/studio-price";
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
const price = (n: number) => dollars(sheetTotal(n));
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

type Pending = { kind: "create" } | { kind: "buy" } | null;

/**
 * A returning guest's page, two screens that each fit a phone without scrolling:
 * home (their sheet + buy, previews of themselves in other looks, "create more") and
 * create (photo, a style or theme, or their own idea).
 */
export default function MeStudio({ k, name, hasAccount: initialAccount, photoUrl, events, made: initialMade, limit, paid }: Props) {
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
  // photos they've uploaded or taken here (newest first); the chosen one is `selfie`
  const [photos, setPhotos] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const addPhoto = (src: string) => {
    setPhotos((p) => [src, ...p.filter((x) => x !== src)].slice(0, 6));
    setSelfie(src);
  };
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<string | null>(null);
  const [justMade, setJustMade] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);
  const makeRef = useRef<HTMLDivElement>(null);
  // show the pinned Create button only while the "try a new style" part is on screen
  const [makeVisible, setMakeVisible] = useState(false);
  useEffect(() => {
    const el = makeRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setMakeVisible(e.isIntersecting), { rootMargin: "0px 0px -35% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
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
      setJustMade(true);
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
        // a picture of the sheet for the owner's mail queue
        const preview = newSheet ? (await post<{ url: string }>("/api/upload", { image: newSheet }).catch(() => null))?.url : undefined;
        body = { k, items, sheets, preview };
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

  const toTop = () => topRef.current?.scrollIntoView({ behavior: "smooth" });
  const toMake = () => makeRef.current?.scrollIntoView({ behavior: "smooth" });

  const avatar = selfie ?? photoUrl;
  // every sticker made for them so far, newest first (their own + the free previews)
  const mine = [...made].reverse();
  const chosen = idea.trim() ? null : lookById(look);

  return (
    <main className="min-h-dvh bg-gradient-to-b from-[#f7f2ff] to-[#fff1f6] text-[#1d1530]">
      <div ref={topRef} className="mx-auto max-w-md pb-32">
        {/* ================= YOUR SHEET + ORDER (first screen) ================= */}
        <section className="flex flex-col">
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

          <div className="mt-3 flex h-[min(54dvh,480px)] items-center gap-4 px-5">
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
                <button aria-label="More" onClick={() => setSheets((n) => Math.min(MAX_SHEETS, n + 1))} className="flex h-full w-10 items-center justify-center text-[#7C5CFC] disabled:opacity-30" disabled={sheets >= MAX_SHEETS}>
                  <Plus size={20} strokeWidth={3} />
                </button>
              </div>
              <button onClick={() => buy()} disabled={ordering || !shown} className={cn("flex h-14 items-center justify-center gap-2 rounded-[18px] text-[16px] font-extrabold text-white shadow-[0_10px_24px_rgba(124,92,252,.35)] disabled:opacity-60", GRAD)}>
                {ordering ? <Loader2 className="animate-spin" size={18} /> : null} Buy · {price(sheets)}
              </button>
              <div className="text-center text-[12px] leading-snug text-[#8b84a0]">{sheets > 1 ? `${dollars(perSheet(sheets))} a sheet · ` : "More sheets, less each · "}free US shipping</div>
            </div>
          </div>

          {error && !busy && <p className="mx-5 mt-2 shrink-0 rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}

          <div className="shrink-0 px-5 pb-2 pt-4">
            <button onClick={toMake} className="flex h-14 w-full items-center justify-center gap-2 rounded-[18px] border-2 border-[#e4dcff] bg-white text-[17px] font-extrabold text-[#7C5CFC]">
              <Sparkles size={18} /> Try a new style <ChevronDown size={18} />
            </button>
          </div>
        </section>

        {/* ================= YOUR STICKERS SO FAR ================= */}
        {mine.length > 0 && (
          <section className="px-5 pt-2">
            <div className="flex items-baseline justify-between">
              <h2 className="font-display text-[20px] font-bold">Your stickers</h2>
              <span className="text-[12px] font-bold text-[#8b84a0]">all on your new sheet</span>
            </div>
            <div className="-mx-5 mt-2 flex gap-3 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
              {mine.map((m) => (
                <button key={m.url} onClick={() => { setTab("new"); toTop(); }} className="w-[104px] flex-none text-left">
                  <div className={cn("relative h-[120px] overflow-hidden rounded-[18px]", CHECKER, m.url === last && "ring-[3px] ring-[#7C5CFC]")}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={m.url} alt="" className="h-full w-full object-contain p-1" />
                    {m.url === last && <span className="absolute left-1.5 top-1.5 rounded-full bg-[#7C5CFC] px-1.5 text-[10px] font-extrabold text-white">NEW</span>}
                  </div>
                  <div className="mt-1 truncate text-[12px] font-bold">{lookById(m.style)?.name ?? m.style ?? "Yours"}</div>
                </button>
              ))}
              {PREVIEW_LOOKS.filter((id) => previews[id] === "loading").map((id) => (
                <div key={id} className="w-[104px] flex-none">
                  <div className="flex h-[120px] flex-col items-center justify-center gap-1 rounded-[18px] bg-white text-[11px] font-extrabold text-[#7C5CFC]">
                    <Loader2 className="animate-spin" size={20} /> Drawing you…
                  </div>
                  <div className="mt-1 truncate text-[12px] font-bold">{lookById(id)?.name}</div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ================= MAKE A NEW ONE ================= */}
        <section ref={makeRef} className="scroll-mt-4 px-5 pt-6">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-[24px] font-bold">Try a new style ✨</h2>
            <span className="rounded-full border-[1.5px] border-[#eee8ff] bg-white px-3 py-1 text-[12px] font-bold">{left} free left</span>
          </div>

          <div className="mt-3 text-[13px] font-extrabold uppercase tracking-wide text-[#8b84a0]">1 · Photo: the booth one or your own</div>
          <div className="mt-2 grid grid-cols-2 gap-2.5">
            <button onClick={() => fileRef.current?.click()} className="flex h-14 items-center justify-center gap-2 rounded-[18px] border-2 border-[#d9d0ff] bg-white text-[15px] font-extrabold text-[#7C5CFC]">
              <ImagePlus size={20} /> Upload a photo
            </button>
            <button onClick={() => setCamera(true)} className="flex h-14 items-center justify-center gap-2 rounded-[18px] border-2 border-[#d9d0ff] bg-white text-[15px] font-extrabold text-[#7C5CFC]">
              <Camera size={20} /> Take a photo
            </button>
          </div>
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
              if (data) addPhoto(await shrink(data));
            }}
          />
          {/* every photo they can start from: the booth one, plus any they've added; tap to pick */}
          <div className="-mx-5 mt-2.5 flex gap-2.5 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
            {[...(photoUrl ? [{ src: photoUrl, booth: true }] : []), ...photos.map((src) => ({ src, booth: false }))].map(({ src, booth }) => {
              const on = booth ? !selfie : selfie === src;
              return (
                <button key={src.slice(-40)} onClick={() => setSelfie(booth ? null : src)} className="w-[84px] flex-none text-center">
                  <div className={cn("relative h-[84px] overflow-hidden rounded-2xl bg-white", on ? "ring-[3px] ring-[#7C5CFC]" : "ring-1 ring-black/10")}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt="" className="h-full w-full object-cover" />
                    {on && (
                      <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#7C5CFC] text-white">
                        <Check size={12} strokeWidth={3} />
                      </span>
                    )}
                  </div>
                  <div className={cn("mt-1 text-[11px] font-bold", on ? "text-[#7C5CFC]" : "text-[#8b84a0]")}>{booth ? "Booth photo" : "Your photo"}</div>
                </button>
              );
            })}
          </div>

          <div className="mt-4 text-[13px] font-extrabold uppercase tracking-wide text-[#8b84a0]">2 · Style</div>
          <div className="mt-2 grid grid-cols-3 gap-2.5">
            {STUDIO_LOOKS.map((l) => {
              const p = previews[l.id];
              const img = p && p !== "loading" && p !== "failed" ? p : null;
              const on = look === l.id && !idea.trim();
              return (
                <button key={l.id} onClick={() => { setLook(l.id); setIdea(""); }} className={cn("relative h-[118px] overflow-hidden rounded-2xl bg-white", on ? "ring-[3px] ring-[#7C5CFC]" : "ring-1 ring-black/5", img && CHECKER)}>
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
          <input
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            maxLength={240}
            placeholder="✍️ Or type your own: ski trip, superhero…"
            className={cn("mt-3 w-full rounded-2xl border-2 bg-white px-3.5 py-3 text-base outline-none", idea.trim() ? "border-[#7C5CFC]" : "border-[#eee8ff]")}
          />
          <button onClick={toTop} className="mx-auto mt-5 flex items-center gap-1 text-[14px] font-extrabold text-[#7C5CFC]">
            <ChevronUp size={16} /> Back to my sheet
          </button>
        </section>
      </div>

      {/* the one Create button, pinned once they're in the "new style" part */}
      {makeVisible && (
        <div className="fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t from-[#fff1f6] via-[#fff1f6] to-transparent px-5 pb-5 pt-6">
          <div className="mx-auto max-w-md">
            {error && !busy && <p className="mb-2 rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
            <button onClick={() => create()} disabled={busy || left === 0} className={cn("flex h-14 w-full items-center justify-center gap-2 rounded-[18px] text-[17px] font-extrabold text-white shadow-[0_10px_24px_rgba(124,92,252,.35)] disabled:opacity-60", GRAD)}>
              <Wand2 size={18} /> {left ? `Create · ${chosen ? chosen.name : "my idea"}` : "All free stickers used"}
            </button>
          </div>
        </div>
      )}

      {/* just made one */}
      {justMade && (
        <div className="fixed inset-0 z-40 flex items-end bg-black/40" onClick={() => setJustMade(false)}>
          <div className="mx-auto w-full max-w-md rounded-t-3xl bg-white p-5 pb-7" onClick={(e) => e.stopPropagation()}>
            <div className="font-display text-[24px] font-bold">Look at you! 🤩</div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {last && <img src={last} alt="Your new sticker" className={cn("mx-auto mt-3 max-h-[42dvh] rounded-3xl object-contain p-3", CHECKER)} />}
            <p className="mt-2 text-center text-[13px] text-[#7a7190]">It&apos;s on your new sheet.</p>
            <div className="mt-3 grid gap-2.5">
              <button onClick={() => { setJustMade(false); setTab("new"); toTop(); }} className={cn("flex h-14 items-center justify-center rounded-[18px] text-[17px] font-extrabold text-white", GRAD)}>
                See my new sheet · Buy
              </button>
              <button onClick={() => setJustMade(false)} disabled={left === 0} className="flex h-14 items-center justify-center gap-2 rounded-[18px] border-2 border-[#e4dcff] bg-white text-[17px] font-extrabold text-[#7C5CFC] disabled:opacity-50">
                <Sparkles size={18} /> {left ? `Try another style (${left} left)` : "All free stickers used"}
              </button>
            </div>
          </div>
        </div>
      )}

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
            <CameraCapture onCapture={async (img) => { setCamera(false); addPhoto(await shrink(img)); }} />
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
