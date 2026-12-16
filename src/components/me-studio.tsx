"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Camera, Check, ImagePlus, Loader2, Minus, Plus, Sparkles, Truck, Wand2, X } from "lucide-react";
import CameraCapture from "@/components/camera-capture";
import { addStickerBorder, composePrintSheet, slotPlacement, trimmedAspect } from "@/lib/booth-print";
import { PREVIEW_LOOKS, SHEET_RECIPE, STUDIO_LOOKS, lookById } from "@/lib/studio-themes";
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
  previews: { look: string; url: string }[];
  sheets: StudioSheet[];
  photos: string[];
  left: number;
  paid: boolean;
}

const PILL = "https://mesticker.fun/brand/handle-pill.png";
const price = (n: number) => dollars(sheetTotal(n));
const GRAD = "bg-gradient-to-br from-[#7C5CFC] to-[#FF6B9D]";
const CHECKER = "bg-[repeating-conic-gradient(#f3eefc_0_25%,#fff_0_50%)] bg-[length:16px_16px]";
const BIG = cn("flex h-14 w-full items-center justify-center gap-2 rounded-[18px] text-[17px] font-extrabold text-white shadow-[0_10px_24px_rgba(124,92,252,.35)] disabled:opacity-50", GRAD);
const GHOST = "flex h-14 w-full items-center justify-center gap-2 rounded-[18px] border-2 border-[#e4dcff] bg-white text-[17px] font-extrabold text-[#7C5CFC] disabled:opacity-50";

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

/** Bordered copies are slow; make each once. */
const borderCache = new Map<string, Promise<string>>();
const bordered = (src: string) => {
  if (!borderCache.has(src)) borderCache.set(src, addStickerBorder(src));
  return borderCache.get(src)!;
};
const recipeSrcs = (s: StudioSheet) => SHEET_RECIPE.map((r) => (r === "hero" ? s.hero : s.poses[r] ?? null));

type View = "home" | "photo" | "style" | "reveal";
type Pending = { kind: "create" } | { kind: "buy" } | null;
/** which photo a new sheet starts from: the booth one, one saved to their account, or one just added */
type PhotoPick = { kind: "booth" } | { kind: "saved"; url: string } | { kind: "new"; data: string };

/**
 * A returning guest's page, like the booth: pick a photo, pick a style, Generate, a big reveal of
 * the sticker, then the whole sheet builds itself. Home shows every sheet they have, to buy.
 */
export default function MeStudio({ k, name, hasAccount: initialAccount, photoUrl, events, previews: initialPreviews, sheets: initialSheets, photos: savedPhotos, left: initialLeft, paid }: Props) {
  const [view, setView] = useState<View>("home");
  const [account, setAccount] = useState(initialAccount);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState(initialLeft);

  // ---- free previews of them in a few looks (shown on the style tiles)
  const [previews, setPreviews] = useState<Record<string, string>>(() => Object.fromEntries(initialPreviews.map((p) => [p.look, p.url])));
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !photoUrl) return;
    started.current = true;
    PREVIEW_LOOKS.filter((id) => !previews[id]).forEach(async (look) => {
      for (let i = 0; i < 12; i++) {
        try {
          const r = await post<{ url?: string }>("/api/me/preview", { k, look });
          if (r.url) return setPreviews((p) => ({ ...p, [look]: r.url! }));
        } catch {
          return;
        }
        await new Promise((res) => setTimeout(res, 8000));
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- their sheets: party sheets, then the ones they made (newest first)
  const [made, setMade] = useState<StudioSheet[]>(initialSheets);
  const party = useMemo(() => events.filter((e) => e.sheets[0]), [events]);
  const [pick, setPick] = useState<string>(initialSheets[0] && paid ? `s${initialSheets[0].id}` : party[0] ? `p${party[0].orderId}` : initialSheets[0] ? `s${initialSheets[0].id}` : "");
  const pickedParty = party.find((e) => `p${e.orderId}` === pick);
  const pickedMade = made.find((s) => `s${s.id}` === pick);

  // sheet pictures for made sheets, composed on the phone (and saved once complete)
  const [pics, setPics] = useState<Record<number, string>>(() => Object.fromEntries(initialSheets.filter((s) => s.sheetUrl).map((s) => [s.id, s.sheetUrl!])));
  const savedPic = useRef(new Set(initialSheets.filter((s) => s.sheetUrl).map((s) => s.id)));
  useEffect(() => {
    made.forEach(async (s) => {
      if (savedPic.current.has(s.id) && pics[s.id]) return;
      const srcs = await Promise.all(recipeSrcs(s).map((u) => (u ? bordered(u).catch(() => null) : null)));
      const pic = await composePrintSheet([...srcs, PILL], "pack13").catch(() => null);
      if (!pic) return;
      setPics((p) => ({ ...p, [s.id]: pic }));
      if (srcs.every(Boolean) && !savedPic.current.has(s.id)) {
        savedPic.current.add(s.id);
        post<{ url: string }>("/api/upload", { image: pic })
          .then((r) => post("/api/me/sheet/image", { k, sheet: s.id, url: r.url }))
          .catch(() => savedPic.current.delete(s.id));
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [made]);
  const shown = pickedParty ? pickedParty.sheets[0] : pickedMade ? pics[pickedMade.id] ?? null : null;
  const thumbs = [
    ...made.map((s) => ({ id: `s${s.id}`, img: pics[s.id] ?? s.hero, label: s.label ?? lookById(s.look)?.name ?? "New", fresh: true })),
    ...party.map((e) => ({ id: `p${e.orderId}`, img: e.sheets[0], label: "Party sheet", fresh: false })),
  ];

  // ---- account (email unlocks making and ordering)
  const [pending, setPending] = useState<Pending>(null);
  const [form, setForm] = useState({ name: name ?? "", email: "", marketing: true });
  const [savingAcct, setSavingAcct] = useState(false);
  const needAccount = (p: Pending, ok = false) => {
    if (account || ok) return false;
    setPending(p);
    return true;
  };

  // ---- make a new sheet
  const [photo, setPhoto] = useState<PhotoPick>(savedPhotos[0] ? { kind: "saved", url: savedPhotos[0] } : { kind: "booth" });
  const [added, setAdded] = useState<string[]>([]); // photos added this visit (not saved until used)
  const [camera, setCamera] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const addPhoto = (data: string) => {
    setAdded((a) => [data, ...a.filter((x) => x !== data)].slice(0, 4));
    setPhoto({ kind: "new", data });
  };
  const [look, setLook] = useState<string | null>(null);
  const [idea, setIdea] = useState("");
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState<StudioSheet | null>(null);
  const [stage, setStage] = useState<"hero" | "sheet">("hero");
  const chosen = idea.trim() ? null : lookById(look);
  const ready = !!(idea.trim() || chosen);
  const photoSrc = photo.kind === "booth" ? photoUrl : photo.kind === "saved" ? photo.url : photo.data;

  // a sheet's 7 poses, all at once; each lands on the sheet as it arrives
  const drawPoses = (sheet: StudioSheet) =>
    sheet.poses.forEach((done, i) => {
      if (done) return;
      post<{ url: string }>("/api/me/sheet/pose", { k, sheet: sheet.id, i })
        .catch(() => post<{ url: string }>("/api/me/sheet/pose", { k, sheet: sheet.id, i }))
        .then((p) => {
          const upd = (s: StudioSheet) => (s.id === sheet.id ? { ...s, poses: s.poses.map((x, j) => (j === i ? p.url : x)) } : s);
          setMade((m) => m.map(upd));
          setCurrent((c) => (c ? upd(c) : c));
        })
        .catch(() => {});
    });
  // a sheet left half-drawn (they closed the page): finish it
  useEffect(() => {
    if (initialAccount) initialSheets.filter((s) => s.poses.some((p) => !p)).forEach(drawPoses);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const generate = async (ok = false) => {
    if (needAccount({ kind: "create" }, ok)) return;
    setBusy(true);
    setError(null);
    try {
      const r = await post<{ sheet: StudioSheet; left: number }>("/api/me/sheet", {
        k,
        look: chosen?.id,
        idea: idea.trim() || undefined,
        photo: photo.kind === "new" ? photo.data : undefined,
        photoUrl: photo.kind === "saved" ? photo.url : undefined,
      });
      setLeft(r.left);
      setCurrent(r.sheet);
      setMade((m) => [r.sheet, ...m]);
      setPick(`s${r.sheet.id}`);
      setStage("hero");
      setView("reveal");
      setTimeout(() => setStage("sheet"), 2600);
      drawPoses(r.sheet);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // ---- buy the picked sheet
  const [qty, setQty] = useState(1);
  const [ordering, setOrdering] = useState(false);
  const buy = async (ok = false) => {
    if (needAccount({ kind: "buy" }, ok)) return;
    setOrdering(true);
    setError(null);
    try {
      let body: Record<string, unknown>;
      if (pickedParty) body = { k, reprint: pickedParty.orderId, sheets: qty };
      else if (pickedMade) {
        const s = made.find((x) => x.id === pickedMade.id)!;
        const raw = recipeSrcs(s);
        if (raw.some((u) => !u)) throw new Error("Your sheet is still being drawn, one moment!");
        // each sticker goes up with its white edge, so the printer cuts around it
        // all stickers border and upload at once, not one after another
        const up = new Map<string, { url: string; src: string }>(
          await Promise.all(
            Array.from(new Set(raw as string[])).map(async (u) => {
              const b = await bordered(u);
              return [u, { url: (await post<{ url: string }>("/api/upload", { image: b })).url, src: b }] as const;
            }),
          ),
        );
        const slots = [...(raw as string[]).map((u) => up.get(u)!), { url: PILL, src: PILL }];
        const items = await Promise.all(slots.map(async (f, i) => ({ n: i + 1, url: f.url, ...slotPlacement("pack13", i, await trimmedAspect(f.src)), ...(i === slots.length - 1 ? { brand: true } : {}) })));
        const pic = pics[s.id];
        const preview = s.sheetUrl ?? (pic ? (await post<{ url: string }>("/api/upload", { image: pic }).catch(() => null))?.url : undefined);
        body = { k, items, sheets: qty, preview };
      } else throw new Error("Pick a sheet first");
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
      setTimeout(() => (p?.kind === "create" ? generate(true) : p?.kind === "buy" ? buy(true) : null), 0);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSavingAcct(false);
    }
  };

  const startNew = () => {
    setError(null);
    setLook(null);
    setIdea("");
    setView("photo");
  };

  const BuyBox = ({ compact = false }: { compact?: boolean }) => (
    <div className={cn("flex flex-col gap-2.5", compact && "gap-2")}>
      <div className="flex h-12 items-center justify-between rounded-2xl border-2 border-[#eee8ff] bg-white">
        <button aria-label="Fewer" onClick={() => setQty((n) => Math.max(1, n - 1))} disabled={qty <= 1} className="flex h-full w-11 items-center justify-center text-[#7C5CFC] disabled:opacity-30">
          <Minus size={20} strokeWidth={3} />
        </button>
        <span className="whitespace-nowrap text-center text-[15px] font-extrabold leading-none">
          {qty} sheet{qty > 1 ? "s" : ""}
        </span>
        <button aria-label="More" onClick={() => setQty((n) => Math.min(MAX_SHEETS, n + 1))} disabled={qty >= MAX_SHEETS} className="flex h-full w-11 items-center justify-center text-[#7C5CFC] disabled:opacity-30">
          <Plus size={20} strokeWidth={3} />
        </button>
      </div>
      <button onClick={() => buy()} disabled={ordering || !shown} className={BIG}>
        {ordering && <Loader2 className="animate-spin" size={18} />} Buy · {price(qty)}
      </button>
      <div className="text-center text-[12px] text-[#8b84a0]">{qty > 1 ? `${dollars(perSheet(qty))} a sheet · ` : "More sheets, less each · "}free US shipping</div>
    </div>
  );

  const Top = ({ back, title, step }: { back?: View; title: string; step?: string }) => (
    <>
      <header className="flex shrink-0 items-center justify-between px-5 pb-1 pt-4">
        {back ? (
          <button onClick={() => setView(back)} className="flex items-center gap-1 font-extrabold text-[#7C5CFC]">
            <ArrowLeft size={18} /> Back
          </button>
        ) : (
          <Link href="/" className="bg-gradient-to-br from-[#7C5CFC] to-[#FF6B9D] bg-clip-text font-display text-[22px] font-bold text-transparent">MeSticker</Link>
        )}
        <span className="rounded-full border-[1.5px] border-[#eee8ff] bg-white px-3 py-1.5 text-[13px] font-bold">{left} free sheet{left === 1 ? "" : "s"} left</span>
      </header>
      {step && <div className="px-5 pt-1 text-[12px] font-extrabold uppercase tracking-wide text-[#8b84a0]">{step}</div>}
      <h1 className="shrink-0 px-5 font-display text-[28px] font-bold leading-tight">{title}</h1>
    </>
  );

  return (
    <main className="fixed inset-0 overflow-hidden bg-gradient-to-b from-[#f7f2ff] to-[#fff1f6] text-[#1d1530]">
      <div className="mx-auto flex h-full max-w-md flex-col">
        {/* ================= HOME: your sheets, buy, or make a new one ================= */}
        {view === "home" && (
          <>
            <Top title={name ? `${name}'s stickers` : "Your stickers"} />
            {paid && (
              <div className="mx-5 mt-2 flex shrink-0 items-center gap-2 rounded-2xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900 ring-1 ring-emerald-200">
                <Truck size={16} className="shrink-0" /> <b>Order received!</b> We&apos;ll print and mail it.
              </div>
            )}
            <section className="mt-3 flex min-h-0 flex-1 items-center gap-4 px-5">
              <div className="flex h-full min-h-0 w-[54%] items-center justify-center">
                {shown ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={shown} alt="Your sticker sheet" className="max-h-full w-auto max-w-full rounded-xl bg-white object-contain shadow-[0_14px_30px_rgba(60,20,90,.2)]" />
                ) : (
                  <div className={cn("flex aspect-[3/5] max-h-full w-full items-center justify-center rounded-xl", CHECKER)}>{pick ? <Loader2 className="animate-spin text-[#7C5CFC]" /> : null}</div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="mb-3 text-[13px] font-bold text-[#7a7190]">{pickedParty ? pickedParty.event : pickedMade ? (pickedMade.label ?? lookById(pickedMade.look)?.name) : ""}</div>
                <BuyBox />
              </div>
            </section>
            {error && <p className="mx-5 mt-2 shrink-0 rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}

            {thumbs.length > 1 && (
              <>
                <div className="shrink-0 px-5 pb-1.5 pt-3 text-[13px] font-extrabold uppercase tracking-wide text-[#8b84a0]">Your sheets · tap to see</div>
                <div className="flex shrink-0 gap-2.5 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
                  {thumbs.map((t) => (
                    <button key={t.id} onClick={() => setPick(t.id)} className="w-[72px] flex-none text-center">
                      <div className={cn("relative h-[96px] overflow-hidden rounded-xl bg-white", pick === t.id ? "ring-[3px] ring-[#7C5CFC]" : "ring-1 ring-black/10")}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {t.img && <img src={t.img} alt="" className="h-full w-full object-contain" />}
                      </div>
                      <div className="mt-1 truncate text-[11px] font-bold">{t.label}</div>
                    </button>
                  ))}
                </div>
              </>
            )}

            <div className="shrink-0 px-5 pb-5 pt-4">
              <button onClick={() => (left ? startNew() : buy())} disabled={!left && (ordering || !shown)} className={GHOST}>
                <Sparkles size={18} /> {left ? "Make a new sheet in any style" : `Buy this sheet to unlock 5 more styles`}
              </button>
            </div>
          </>
        )}

        {/* ================= STEP 1: PHOTO ================= */}
        {view === "photo" && (
          <>
            <Top back="home" step="Step 1 of 2" title="Pick your photo" />
            <div className="grid shrink-0 grid-cols-2 gap-2.5 px-5 pt-3">
              <button onClick={() => fileRef.current?.click()} className="flex h-14 items-center justify-center gap-2 rounded-[18px] border-2 border-[#d9d0ff] bg-white text-[15px] font-extrabold text-[#7C5CFC]">
                <ImagePlus size={20} /> Upload photo
              </button>
              <button onClick={() => setCamera(true)} className="flex h-14 items-center justify-center gap-2 rounded-[18px] border-2 border-[#d9d0ff] bg-white text-[15px] font-extrabold text-[#7C5CFC]">
                <Camera size={20} /> Take photo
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
            <div className="shrink-0 px-5 pb-2 pt-4 text-[13px] font-extrabold uppercase tracking-wide text-[#8b84a0]">Or use one of yours</div>
            <div className="grid min-h-0 flex-1 auto-rows-[150px] grid-cols-2 gap-2.5 overflow-y-auto px-5 pb-2 [scrollbar-width:none]">
              {[
                ...added.map((d) => ({ p: { kind: "new", data: d } as PhotoPick, src: d, label: "New photo" })),
                ...savedPhotos.map((u) => ({ p: { kind: "saved", url: u } as PhotoPick, src: u, label: "Your photo" })),
                ...(photoUrl ? [{ p: { kind: "booth" } as PhotoPick, src: photoUrl, label: "Party photo" }] : []),
              ].map(({ p, src, label }) => {
                const on = (p.kind === "booth" && photo.kind === "booth") || (p.kind === "saved" && photo.kind === "saved" && photo.url === p.url) || (p.kind === "new" && photo.kind === "new" && photo.data === p.data);
                return (
                  <button key={src.slice(-48)} onClick={() => setPhoto(p)} className={cn("relative overflow-hidden rounded-2xl bg-white", on ? "ring-[3px] ring-[#7C5CFC]" : "ring-1 ring-black/10")}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt="" className="h-full w-full object-cover" />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-b from-transparent to-black/60 px-2 pb-1.5 pt-5 text-left text-[12px] font-extrabold text-white">{label}</div>
                    {on && (
                      <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-[#7C5CFC] text-white">
                        <Check size={14} strokeWidth={3} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="shrink-0 px-5 pb-5 pt-3">
              <button onClick={() => setView("style")} disabled={!photoSrc} className={BIG}>
                Next: pick a style <ArrowRight size={18} />
              </button>
            </div>
          </>
        )}

        {/* ================= STEP 2: STYLE + GENERATE ================= */}
        {view === "style" && (
          <>
            <Top back="photo" step="Step 2 of 2" title="Pick a style" />
            <div className="grid min-h-0 flex-1 auto-rows-[118px] grid-cols-3 gap-2.5 overflow-y-auto px-5 pb-2 pt-3 [scrollbar-width:none]">
              {STUDIO_LOOKS.map((l) => {
                const mine = previews[l.id];
                const on = look === l.id && !idea.trim();
                return (
                  <button key={l.id} onClick={() => { setLook(l.id); setIdea(""); }} className={cn("relative overflow-hidden rounded-2xl bg-white", on ? "ring-[3px] ring-[#7C5CFC]" : "ring-1 ring-black/5", mine && CHECKER)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={mine ?? l.image} alt="" className={cn("h-full w-full", mine ? "object-contain p-1" : "object-cover object-top")} />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-b from-transparent to-black/65 px-1.5 pb-1 pt-4 text-left text-[12px] font-extrabold text-white">{l.name}</div>
                    {on && (
                      <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#7C5CFC] text-white">
                        <Check size={14} strokeWidth={3} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="shrink-0 px-5 pt-2">
              <input
                value={idea}
                onChange={(e) => setIdea(e.target.value)}
                maxLength={240}
                placeholder="✍️ Or type your own: ski trip, superhero…"
                className={cn("w-full rounded-2xl border-2 bg-white px-3.5 py-3 text-base outline-none", idea.trim() ? "border-[#7C5CFC]" : "border-[#eee8ff]")}
              />
            </div>
            {error && <p className="mx-5 mt-2 shrink-0 rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
            <div className="shrink-0 px-5 pb-5 pt-3">
              <button onClick={() => generate()} disabled={!ready || busy || left === 0} className={cn(BIG, "h-16 text-[19px]", ready && "animate-[glow_1.6s_ease-in-out_infinite]")}>
                <Wand2 size={20} /> {left === 0 ? "No free sheets left" : ready ? `Generate · ${chosen ? chosen.name : "my idea"}` : "Pick a style above"}
              </button>
            </div>
          </>
        )}

        {/* ================= REVEAL: the sticker, then the sheet ================= */}
        {view === "reveal" && current && (
          <>
            <Top title={stage === "hero" ? "Ta-da! 🤩" : "Your new sheet ✨"} />
            {stage === "hero" ? (
              <div className="flex min-h-0 flex-1 items-center justify-center px-6 py-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={current.hero!} alt="Your new sticker" className={cn("max-h-full max-w-full animate-[reveal_0.7s_cubic-bezier(.2,1.4,.4,1)_both] rounded-3xl object-contain p-3", CHECKER)} />
              </div>
            ) : (
              <>
                <div className="flex min-h-0 flex-1 items-center gap-4 px-5 pt-3">
                  <div className="flex h-full min-h-0 w-[54%] items-center justify-center">
                    {pics[current.id] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={pics[current.id]} alt="Your sheet" className="max-h-full w-auto max-w-full rounded-xl bg-white object-contain shadow-[0_14px_30px_rgba(60,20,90,.2)]" />
                    ) : (
                      <div className={cn("flex aspect-[3/5] w-full items-center justify-center rounded-xl", CHECKER)}>
                        <Loader2 className="animate-spin text-[#7C5CFC]" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    {current.poses.some((p) => !p) ? (
                      <div className="mb-3 flex items-center gap-2 text-[13px] font-extrabold text-[#7C5CFC]">
                        <Loader2 className="animate-spin" size={16} /> Adding poses… {current.poses.filter(Boolean).length}/{current.poses.length}
                      </div>
                    ) : (
                      <div className="mb-3 text-[13px] font-extrabold text-emerald-700">✓ All done! Saved to your sheets.</div>
                    )}
                    <BuyBox />
                  </div>
                </div>
                {error && <p className="mx-5 mt-2 shrink-0 rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
                <div className="grid shrink-0 grid-cols-2 gap-2.5 px-5 pb-5 pt-4">
                  <button onClick={startNew} disabled={left === 0} className={cn(GHOST, "text-[15px]")}>
                    <Sparkles size={16} /> {left ? `Another style (${left})` : "None left"}
                  </button>
                  <button onClick={() => setView("home")} className={cn(GHOST, "text-[15px]")}>
                    All my sheets
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>

      {/* drawing */}
      {busy && (
        <div className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-white/90 backdrop-blur">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {photoSrc && <img src={photoSrc} alt="" className="h-32 w-32 animate-pulse rounded-full object-cover ring-4 ring-[#7C5CFC]/40" />}
          <div className="flex items-center gap-2 font-display text-[24px] font-bold">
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

      {/* email: unlocks making and ordering, and saves everything to their account */}
      {pending && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={() => setPending(null)}>
          <div className="mx-auto w-full max-w-md rounded-t-3xl bg-white p-5 pb-7" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <div className="font-display text-[22px] font-bold leading-tight">{pending.kind === "create" ? `Save your sheets 🎨` : "Where should we send it? 💌"}</div>
              <button onClick={() => setPending(null)} aria-label="Close" className="p-1 text-[#8b84a0]">
                <X size={20} />
              </button>
            </div>
            <p className="mt-1 text-[14px] text-[#7a7190]">Add your email so we can save everything you make to your account.</p>
            <div className="mt-3 grid gap-2">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="First name" className="rounded-2xl border-2 border-[#eee8ff] px-3.5 py-3 text-base outline-none focus:border-[#7C5CFC]" />
              <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} type="email" placeholder="Email" autoFocus className="rounded-2xl border-2 border-[#eee8ff] px-3.5 py-3 text-base outline-none focus:border-[#7C5CFC]" />
              <label className="flex items-center gap-2 text-[13px] text-[#7a7190]">
                <input type="checkbox" checked={form.marketing} onChange={(e) => setForm({ ...form, marketing: e.target.checked })} /> Send me new styles and offers
              </label>
              {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
              <button onClick={saveAccount} disabled={savingAcct || !form.email.includes("@")} className={BIG}>
                {savingAcct && <Loader2 className="animate-spin" size={18} />} Continue
              </button>
              <p className="text-center text-[11px] text-[#8b84a0]">
                By continuing you agree to our <a href="/terms" className="underline">Terms</a> and <a href="/privacy" className="underline">Privacy Policy</a>.
              </p>
            </div>
          </div>
        </div>
      )}
      <style>{`@keyframes reveal{0%{transform:scale(.3) rotate(-8deg);opacity:0}100%{transform:scale(1) rotate(0);opacity:1}}@keyframes glow{0%,100%{box-shadow:0 10px 24px rgba(124,92,252,.35),0 0 0 0 rgba(255,107,157,.5)}50%{box-shadow:0 10px 24px rgba(124,92,252,.35),0 0 0 10px rgba(255,107,157,0)}}`}</style>
    </main>
  );
}
