"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Loader2, Camera, ImageIcon, Sparkles, Truck, Wand2 } from "lucide-react";
import CameraCapture from "@/components/camera-capture";
import { stylePresets } from "@/lib/presets";
import { addStickerBorder, composePrintSheet, slotPlacement, trimmedAspect } from "@/lib/booth-print";
import { cn } from "@/lib/utils";

interface EventPart { orderId: string; event: string; date: string; sheets: string[]; stickers: string[]; hero: string | null }
interface Props {
  k: string;
  name: string | null;
  hasAccount: boolean;
  photoUrl: string | null;
  events: EventPart[];
  made: { url: string; style: string | null }[];
  limit: number;
  paid: boolean;
}

const STYLES = stylePresets.filter((p) => p.id !== "custom" && p.id !== "random");
const IDEAS = ["cozy Christmas sweater with cocoa", "ski trip in retro 70s gear", "superhero landing pose", "tropical beach vacation", "Renaissance oil painting portrait", "astronaut floating in space", "chef in a tall hat", "rock star with a guitar"];
const PILL = "https://mesticker.fun/brand/handle-pill.png";
const SLOTS = 12; // pack13: 12 stickers + the handle pill
const FIRST = 1499, EXTRA = 999;
const price = (n: number) => `$${((FIRST + Math.max(0, n - 1) * EXTRA) / 100).toFixed(2)}`;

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

export default function MeStudio({ k, name, hasAccount: initialAccount, photoUrl, events, made: initialMade, limit, paid }: Props) {
  const [account, setAccount] = useState(initialAccount);
  const [made, setMade] = useState(initialMade);
  const [form, setForm] = useState({ name: name ?? "", email: "", marketing: true });
  const [savingAcct, setSavingAcct] = useState(false);
  const [selfie, setSelfie] = useState<string | null>(null);
  const [useCamera, setUseCamera] = useState(false);
  const [style, setStyle] = useState<string>(STYLES[0]?.id ?? "chibi");
  const [idea, setIdea] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [preview, setPreview] = useState<string | null>(null);
  const [sheets, setSheets] = useState(1);
  const [ordering, setOrdering] = useState<string | null>(null);
  const left = Math.max(0, limit - made.length);

  // every sticker they have: new ones first, then the event ones
  const eventStickers = useMemo(() => Array.from(new Set(events.flatMap((e) => e.stickers))), [events]);
  const newSet = useMemo(() => new Set(made.map((m) => m.url)), [made]);
  const all = useMemo(() => [...made.map((m) => m.url), ...eventStickers], [made, eventStickers]);

  // start the sheet with their newest stickers
  useEffect(() => {
    if (!picked.length && all.length) setPicked(all.slice(0, SLOTS));
  }, [all, picked.length]);

  // bordered versions of new stickers (event ones already have their white edge)
  const [bordered, setBordered] = useState<Record<string, string>>({});
  useEffect(() => {
    made.forEach((m) => {
      if (!bordered[m.url]) addStickerBorder(m.url).then((b) => setBordered((x) => ({ ...x, [m.url]: b }))).catch(() => {});
    });
  }, [made, bordered]);
  const printable = (u: string) => (newSet.has(u) ? bordered[u] ?? null : u);

  // live sheet preview
  useEffect(() => {
    if (!picked.length) return setPreview(null);
    const srcs = picked.map(printable);
    if (srcs.some((s) => !s)) return;
    const filled = Array.from({ length: SLOTS }, (_, i) => srcs[i % srcs.length]!);
    let live = true;
    composePrintSheet([...filled, PILL], "pack13").then((p) => live && setPreview(p)).catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, bordered]);

  const saveAccount = async () => {
    setSavingAcct(true);
    setError(null);
    try {
      await post("/api/me/account", { k, ...form });
      setAccount(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSavingAcct(false);
    }
  };

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await post<{ url: string; style: string }>("/api/me/generate", { k, style, idea: idea.trim() || undefined, photo: selfie ? await shrink(selfie) : undefined });
      setMade((m) => [...m, { url: r.url, style: r.style }]);
      setPicked((p) => [r.url, ...p.filter((u) => u !== r.url)].slice(0, SLOTS));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (u: string) => setPicked((p) => (p.includes(u) ? p.filter((x) => x !== u) : p.length >= SLOTS ? p : [...p, u]));

  const orderCustom = async () => {
    setOrdering("custom");
    setError(null);
    try {
      const srcs = picked.map(printable) as string[];
      // new stickers go up with their white edge, so the printer cuts around them
      const urls = await Promise.all(
        picked.map(async (u, i) => {
          if (!newSet.has(u)) return u;
          const r = await post<{ url: string }>("/api/upload", { image: srcs[i] });
          return r.url;
        })
      );
      const filled = Array.from({ length: SLOTS }, (_, i) => ({ url: urls[i % urls.length], src: srcs[i % srcs.length] }));
      const items = await Promise.all(
        [...filled, { url: PILL, src: PILL }].map(async (f, i) => ({ n: i + 1, url: f.url, ...slotPlacement("pack13", i, await trimmedAspect(f.src)), ...(i === SLOTS ? { brand: true } : {}) }))
      );
      const r = await post<{ url: string }>("/api/me/order", { k, items, sheets });
      window.location.href = r.url;
    } catch (e) {
      setError((e as Error).message);
      setOrdering(null);
    }
  };
  const orderReprint = async (orderId: string) => {
    setOrdering(orderId);
    setError(null);
    try {
      const r = await post<{ url: string }>("/api/me/order", { k, reprint: orderId, sheets });
      window.location.href = r.url;
    } catch (e) {
      setError((e as Error).message);
      setOrdering(null);
    }
  };

  const Qty = () => (
    <div className="flex items-center gap-2 text-sm">
      <span className="text-muted-foreground">Sheets</span>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} onClick={() => setSheets(n)} className={cn("h-9 w-9 rounded-full border font-bold", sheets === n ? "border-primary bg-primary text-primary-foreground" : "bg-white")}>
          {n}
        </button>
      ))}
    </div>
  );

  return (
    <main className="min-h-dvh bg-gradient-to-b from-[#f6f1ff] to-[#fdeef4]">
      <div className="mx-auto max-w-2xl px-4 pb-20 pt-6">
        <Link href="/" className="text-lg font-black tracking-tight text-primary">MeSticker</Link>
        <h1 className="mt-3 text-3xl font-black tracking-tight">{name ? `${name}'s stickers` : "Your stickers"} ✨</h1>
        <p className="mt-1 text-sm text-muted-foreground">Your sheets from the party, plus brand-new stickers in any style. We print them and mail them to you.</p>

        {paid && (
          <div className="mt-4 flex items-start gap-3 rounded-2xl bg-emerald-50 p-4 text-emerald-900 ring-1 ring-emerald-200">
            <Truck className="mt-0.5 shrink-0" size={20} />
            <div>
              <div className="font-bold">Order received! 🎉</div>
              <div className="text-sm">We&apos;ll print your sheets and mail them out. A receipt is on its way to your email.</div>
            </div>
          </div>
        )}

        {/* the party sheets */}
        {events.map((e) => (
          <section key={e.orderId} className="mt-6 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5">
            <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              {e.event} · {new Date(e.date).toLocaleDateString("en-US", { month: "long", day: "numeric" })}
            </div>
            <div className="mt-3 grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {e.sheets[0] ? <img src={e.sheets[0]} alt="Your sticker sheet" className="w-full rounded-xl border bg-white shadow-sm" /> : e.hero && <img src={e.hero} alt="" className="w-full" />}
              <div className="flex flex-col justify-center gap-3">
                <div className="font-bold">Want more of this exact sheet?</div>
                <Qty />
                <button onClick={() => orderReprint(e.orderId)} disabled={!!ordering || !account} className="flex items-center justify-center gap-2 rounded-2xl bg-primary py-3 font-bold text-primary-foreground disabled:opacity-50">
                  {ordering === e.orderId && <Loader2 className="animate-spin" size={16} />} Order {sheets} · {price(sheets)}
                </button>
                <div className="text-xs text-muted-foreground">Printed by us, mailed free in the US.{!account && " Add your email below first."}</div>
              </div>
            </div>
          </section>
        ))}

        {/* account */}
        {!account && (
          <section className="mt-6 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5">
            <h2 className="text-xl font-black">Make new stickers, free 🎨</h2>
            <p className="mt-1 text-sm text-muted-foreground">Add your email to unlock {limit} brand-new stickers in any style, and to order sheets.</p>
            <div className="mt-3 grid gap-2">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="First name" className="rounded-xl border px-3 py-3 text-base" />
              <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} type="email" placeholder="Email" className="rounded-xl border px-3 py-3 text-base" />
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <input type="checkbox" checked={form.marketing} onChange={(e) => setForm({ ...form, marketing: e.target.checked })} /> Send me new styles and offers (unsubscribe anytime)
              </label>
              <button onClick={saveAccount} disabled={savingAcct || !form.email} className="flex items-center justify-center gap-2 rounded-2xl bg-primary py-3 font-bold text-primary-foreground disabled:opacity-50">
                {savingAcct && <Loader2 className="animate-spin" size={16} />} Continue
              </button>
              <p className="text-xs text-muted-foreground">By continuing you agree to our <a href="/terms" className="underline">Terms</a> and <a href="/privacy" className="underline">Privacy Policy</a>.</p>
            </div>
          </section>
        )}

        {/* studio */}
        {account && (
          <section className="mt-6 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5">
            <div className="flex items-baseline justify-between">
              <h2 className="text-xl font-black">Make new stickers</h2>
              <span className="text-sm font-bold text-primary">{left} of {limit} left</span>
            </div>

            <div className="mt-3 text-xs font-bold uppercase tracking-wide text-muted-foreground">1 · Photo</div>
            <div className="mt-2 flex gap-2">
              <button onClick={() => { setSelfie(null); setUseCamera(false); }} className={cn("flex flex-1 items-center gap-2 rounded-2xl border p-2 text-left text-sm font-semibold", !selfie && !useCamera ? "border-primary ring-2 ring-primary/30" : "")}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {photoUrl ? <img src={photoUrl} alt="" className="h-12 w-12 rounded-lg object-cover" /> : <ImageIcon size={20} />}
                {photoUrl && !photoUrl.includes("keep-") ? "Your photo" : "Party photo"}
              </button>
              <button onClick={() => setUseCamera(true)} className={cn("flex flex-1 items-center gap-2 rounded-2xl border p-2 text-left text-sm font-semibold", selfie || useCamera ? "border-primary ring-2 ring-primary/30" : "")}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {selfie ? <img src={selfie} alt="" className="h-12 w-12 rounded-lg object-cover" /> : <Camera size={20} />}
                New selfie
              </button>
            </div>
            {useCamera && !selfie && (
              <div className="mt-3">
                <CameraCapture onCapture={(img) => { setSelfie(img); setUseCamera(false); }} />
              </div>
            )}

            <div className="mt-4 text-xs font-bold uppercase tracking-wide text-muted-foreground">2 · Style</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {STYLES.map((s) => (
                <button key={s.id} onClick={() => { setStyle(s.id); setIdea(""); }} className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold", style === s.id && !idea ? "border-primary bg-primary text-primary-foreground" : "bg-white")}>
                  {s.name}
                </button>
              ))}
            </div>
            <input value={idea} onChange={(e) => setIdea(e.target.value)} maxLength={240} placeholder="…or type your own idea: ski trip, beach day, superhero" className="mt-3 w-full rounded-xl border px-3 py-3 text-base" />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {IDEAS.map((t) => (
                <button key={t} onClick={() => setIdea(t)} className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">+ {t}</button>
              ))}
            </div>

            <button onClick={generate} disabled={busy || left === 0} className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-primary py-4 text-base font-black text-primary-foreground shadow disabled:opacity-50">
              {busy ? <><Loader2 className="animate-spin" size={18} /> Drawing you… about 30s</> : <><Wand2 size={18} /> {left ? "Make my sticker" : "All new stickers used"}</>}
            </button>
          </section>
        )}

        {error && <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        {/* sheet builder */}
        {all.length > 0 && (
          <section className="mt-6 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5">
            <h2 className="text-xl font-black">Build a custom sheet</h2>
            <p className="mt-1 text-sm text-muted-foreground">Tap stickers to add or remove them (up to {SLOTS}). Fewer than {SLOTS} repeat to fill the sheet.</p>
            <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6">
              {all.map((u) => {
                const on = picked.includes(u);
                return (
                  <button key={u} onClick={() => toggle(u)} className={cn("relative aspect-square rounded-xl border bg-[repeating-conic-gradient(#f6f6f6_0_25%,#fff_0_50%)] bg-[length:14px_14px] p-1", on ? "border-primary ring-2 ring-primary/40" : "opacity-60")}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={u} alt="" className="h-full w-full object-contain" />
                    {newSet.has(u) && <span className="absolute left-1 top-1 rounded-full bg-primary px-1.5 text-[9px] font-bold text-white">NEW</span>}
                    {on && <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-white"><Check size={12} /></span>}
                  </button>
                );
              })}
            </div>
            {preview && (
              <div className="mt-4 grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={preview} alt="Your sheet" className="w-full rounded-xl border bg-white shadow-sm" />
                <div className="flex flex-col justify-center gap-3">
                  <div className="flex items-center gap-1.5 font-bold"><Sparkles size={16} className="text-primary" /> Your custom sheet</div>
                  <Qty />
                  <button onClick={orderCustom} disabled={!!ordering || !account || !picked.length} className="flex items-center justify-center gap-2 rounded-2xl bg-primary py-3 font-bold text-primary-foreground disabled:opacity-50">
                    {ordering === "custom" && <Loader2 className="animate-spin" size={16} />} Order {sheets} · {price(sheets)}
                  </button>
                  <div className="text-xs text-muted-foreground">Kiss-cut stickers, printed by us and mailed free in the US.</div>
                </div>
              </div>
            )}
          </section>
        )}
        <p className="mt-10 text-center text-xs text-muted-foreground">Questions or want your photos deleted? Email mestickerfun@gmail.com</p>
      </div>
    </main>
  );
}
