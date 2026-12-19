"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Camera, Check, ChevronLeft, Gift, ImagePlus, Images, Instagram, Keyboard, LoaderCircle, Mic, Minus, PartyPopper, Play, Plus, ShoppingBag, Sparkles, X } from "lucide-react";
import ImageRevealSlider from "@/components/image-reveal";
import SheetCheckout from "@/components/sheet-checkout";
import { DEFAULT_STYLE_ID, IG_DM, IG_HANDLE, IG_PROFILE, STICKER_STYLES, type CustomStyle } from "@/lib/sticker-styles";
import { MAX_SHEETS, dollars, sheetTotal } from "@/lib/studio-price";
import { cn } from "@/lib/utils";

export interface HomeSheet {
  id: number; look: string; label: string | null; photoUrl: string; hero: string | null; poses: (string | null)[];
  sheetUrl: string | null; title: string | null; theme: string | null; styleId: number | null; createdAt: string;
}
export interface PartySheetCard { orderId: string; url: string; event: string }
interface Props {
  k: string;
  name: string | null;
  hasAccount: boolean;
  email: string | null;
  instagram: string | null;
  linkPhoto: string | null;
  sheets: HomeSheet[];
  party: PartySheetCard[];
  photos: string[];
  styles: CustomStyle[];
  left: number;
  paid: boolean;
  start: boolean;
  gift: { from: string | null; free: boolean; sheetId: number | null; videoUrl: string | null } | null;
}

type Current = { kind: "sheet"; id: number } | { kind: "party"; orderId: string } | null;
type MakeOpts = { style?: string; styleId?: number; idea?: string; photo?: string; photoUrl?: string; label?: string; preview?: string | null };
interface Making { label: string; preview: string | null; phase: "hero" | "poses" | "finishing" | "error"; sheet: HomeSheet | null; error?: string }
type View = "home" | "mine" | "thanks";
interface Pay { clientSecret: string; paymentIntentId: string; amount: number; sheets: number }

/** phone accounts (texted links, log in by code) are built but off until Twilio is set up: email is the account for now */
const PHONE = process.env.NEXT_PUBLIC_PHONE_ACCOUNTS === "1";
const BRAND = ["#C2185B", "#7C5CFC", "#FF9F43", "#45C4FF", "#FECA57", "#2ED573"];
const FREDOKA = "font-['Fredoka',system-ui]";

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `Something went wrong (${r.status})`), j);
  return j as T;
}
function shrink(file: File, max = 1280): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(new Error("Couldn't read that photo"));
    fr.onload = () => {
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * s);
        c.height = Math.round(img.height * s);
        c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/jpeg", 0.88));
      };
      img.onerror = () => reject(new Error("Couldn't read that photo, try a JPG or PNG"));
      img.src = String(fr.result);
    };
    fr.readAsDataURL(file);
  });
}
/** run tasks a few at a time */
async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  const q = [...items];
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => {
    while (q.length) await fn(q.shift()!);
  }));
}
const first = (s: string) => s.trim().split(/\s+/)[0] ?? "";
/** load an image into the browser cache (gives up after 10 s) */
const preload = (url: string) =>
  new Promise<void>((resolve) => {
    const img = new Image();
    const t = setTimeout(resolve, 10_000);
    img.onload = img.onerror = () => { clearTimeout(t); resolve(); };
    img.src = url;
  });

/**
 * The guest page, one flow: while we draw them, a countdown show (with a quick name + email form);
 * then the big reveal (photo → cartoon slider) with their sticker sheet filling in right below;
 * then how many sheets (− 1 +) and pay in place (Apple Pay first); then thanks + Instagram.
 * A top bar is always there: back, and My stickers (every sheet, style and photo they've made).
 */
export default function StickerHome(p: Props) {
  const [sheets, setSheets] = useState<HomeSheet[]>(p.sheets);
  const [styles, setStyles] = useState<CustomStyle[]>(p.styles);
  const [photos, setPhotos] = useState<string[]>(p.photos);
  const [left, setLeft] = useState(p.left);
  const [account, setAccount] = useState(p.hasAccount);
  const [name, setName] = useState(p.name ?? "");
  const finished = sheets.filter((s) => s.sheetUrl);
  const [current, setCurrent] = useState<Current>(() => {
    if (p.gift?.sheetId && p.sheets.some((s) => s.id === p.gift!.sheetId && s.sheetUrl)) return { kind: "sheet", id: p.gift.sheetId };
    const s = p.sheets.find((x) => x.sheetUrl);
    if (s) return { kind: "sheet", id: s.id };
    if (p.party[0]) return { kind: "party", orderId: p.party[0].orderId };
    return null;
  });
  const [view, setViewState] = useState<View>(p.paid ? "thanks" : "home");
  const [qty, setQty] = useState(1);
  // a first visit from the website starts straight on the countdown (no flash of an empty page)
  const [making, setMaking] = useState<Making | null>(() => (p.start && !p.sheets.length && !p.party.length ? { label: "MeSticker", preview: p.linkPhoto, phase: "hero", sheet: null } : null));
  const [fresh, setFresh] = useState<number | null>(null); // the sheet just made: the big reveal plays for it
  const [error, setError] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<null | "describe" | "contact" | "photo" | "zoom" | "video" | "limit">(null);
  const [pay, setPay] = useState<Pay | null>(null);
  const [buying, setBuying] = useState(false);
  const pending = useRef<MakeOpts | null>(null);
  const titleRef = useRef(name);
  titleRef.current = name;
  const sheetRef = useRef<HTMLDivElement>(null);
  const orderRef = useRef<HTMLDivElement>(null);
  const stylesRef = useRef<HTMLDivElement>(null);

  // views live in the browser history, so the phone's back button works too
  const setView = useCallback((v: View) => {
    setViewState(v);
    window.scrollTo({ top: 0 });
    if (v !== "home") window.history.pushState({ v }, "");
  }, []);
  useEffect(() => {
    const onPop = () => setViewState("home");
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const back = () => (window.history.state?.v ? window.history.back() : setViewState("home"));

  const building = making && making.phase !== "hero" && making.sheet ? making.sheet : null;
  const cur = current?.kind === "sheet" ? sheets.find((s) => s.id === current.id) ?? null : null;
  const curParty = current?.kind === "party" ? p.party.find((x) => x.orderId === current.orderId) ?? null : null;
  const shown = building ?? cur; // the sheet on screen: the one being drawn, else the chosen one
  const image = building ? null : cur?.sheetUrl ?? curParty?.url ?? null;
  const activePhoto = shown?.photoUrl ?? p.linkPhoto;
  const freeGift = !!p.gift?.free && cur?.id === p.gift.sheetId;
  const price = Math.max(0, sheetTotal(qty) - (freeGift ? 1000 : 0));
  const madeAny = sheets.some((s) => s.look !== "gift");

  // ---------------------------------------------------------------- drawing a sheet

  const upsert = useCallback((s: HomeSheet) => setSheets((all) => [s, ...all.filter((x) => x.id !== s.id)]), []);

  /** Draw a sheet's missing poses, then lay it out (also resumes one left half-drawn). */
  const fill = useCallback(
    async (s0: HomeSheet) => {
      let s = s0;
      setMaking((m) => ({ label: m?.label ?? s.label ?? "Your sheet", preview: m?.preview ?? null, phase: "poses", sheet: s }));
      const todo = s.poses.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
      const drawOne = async (i: number) => {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const r = await post<{ url: string }>("/api/me/sheet/pose", { k: p.k, sheet: s.id, i });
            s = { ...s, poses: s.poses.map((x, j) => (j === i ? r.url : x)) };
            setMaking((m) => (m ? { ...m, sheet: s } : m));
            return;
          } catch {
            await new Promise((r) => setTimeout(r, 1500));
          }
        }
      };
      await pool(todo, 6, drawOne);
      const still = s.poses.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
      if (still.length) await pool(still, 6, drawOne);
      setMaking((m) => (m ? { ...m, phase: "finishing", sheet: s } : m));
      try {
        const title = first(titleRef.current) || null;
        const r = await post<{ sheetUrl: string | null; title?: string | null }>("/api/me/finish", { k: p.k, sheet: s.id, title });
        if (!r.sheetUrl) throw new Error("A few stickers are still drawing. Give it a minute and open the page again.");
        const done = { ...s, sheetUrl: r.sheetUrl, title: r.title ?? title };
        upsert(done);
        setCurrent({ kind: "sheet", id: done.id });
        setQty(1);
        setMaking(null);
      } catch (e) {
        setMaking((m) => (m ? { ...m, phase: "error", error: (e as Error).message } : m));
      }
    },
    [p.k, upsert]
  );

  const make = useCallback(
    async (o: MakeOpts) => {
      setError(null);
      if (left <= 0) return setOverlay("limit");
      if (madeAny && !account) {
        pending.current = o;
        return setOverlay("contact");
      }
      setOverlay(null);
      setPay(null);
      setViewState("home");
      window.scrollTo({ top: 0 });
      setMaking({ label: o.label ?? "Your sheet", preview: o.preview ?? null, phase: "hero", sheet: null });
      try {
        const r = await post<{ sheet: HomeSheet; left: number; style?: CustomStyle }>("/api/me/make", { k: p.k, ...o, label: undefined, preview: undefined, title: first(titleRef.current) || undefined });
        setLeft(r.left);
        if (r.style) setStyles((all) => [r.style!, ...all.filter((x) => x.id !== r.style!.id)]);
        if (o.photo) setPhotos((all) => [r.sheet.photoUrl, ...all.filter((x) => x !== r.sheet.photoUrl)]);
        // keep the countdown going until the cartoon (and photo) are actually loaded, so the reveal is instant
        await Promise.all([r.sheet.hero, r.sheet.photoUrl].map((u) => (u ? preload(u) : null)));
        upsert(r.sheet);
        setFresh(r.sheet.id);
        await fill(r.sheet);
      } catch (e) {
        const err = e as Error & { needAccount?: boolean; limit?: boolean };
        setMaking(null);
        if (err.needAccount) {
          pending.current = o;
          setAccount(false);
          return setOverlay("contact");
        }
        if (err.limit) return setOverlay("limit");
        setError(err.message);
      }
    },
    [left, madeAny, account, p.k, upsert, fill]
  );

  // first visit from the website (or a link with nothing made yet): draw their first sheet right away
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const half = p.sheets.find((s) => !s.sheetUrl && s.hero && s.theme);
    if (half) fill(half);
    else if (p.start && !p.sheets.length && !p.party.length) make({ style: DEFAULT_STYLE_ID, label: "MeSticker", preview: p.linkPhoto });
  }, [p.sheets, p.party.length, p.start, p.linkPhoto, fill, make]);

  // after the big reveal has played (cartoon loaded, the wipe done), glide down to the sheet filling in
  const revealed = useCallback(() => {
    setTimeout(() => sheetRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 3800);
  }, []);

  /** A style tile: show the sheet if they already have it for this photo, else draw it. */
  const pick = (o: MakeOpts & { look: string }) => {
    const have = sheets.find((s) => s.look === o.look && s.photoUrl === activePhoto && s.sheetUrl);
    if (have) {
      setCurrent({ kind: "sheet", id: have.id });
      setPay(null);
      setQty(1);
      return window.scrollTo({ top: 0, behavior: "smooth" });
    }
    make({ ...o, photoUrl: activePhoto ?? undefined });
  };

  const changeQty = (n: number) => {
    setQty(Math.max(1, Math.min(MAX_SHEETS, n)));
    setPay(null); // the amount changed: Buy again makes a fresh checkout
  };

  const buy = async () => {
    if (!image) return;
    setBuying(true);
    setError(null);
    try {
      const cart = cur ? [{ sheet: cur.id, qty }] : [{ party: curParty!.orderId, qty }];
      const r = await post<Pay & { checkout?: boolean }>("/api/me/pay", { k: p.k, cart });
      if (r.checkout) {
        // a gift's free sheet: Stripe Checkout applies its code
        const c = await post<{ url: string }>("/api/me/order", { k: p.k, cart });
        window.location.href = c.url;
        return;
      }
      setPay(r);
      setTimeout(() => orderRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBuying(false);
    }
  };

  const onContactSaved = (nm: string | null) => {
    setAccount(true);
    if (nm) setName(nm);
    setOverlay(null);
    const next = pending.current;
    pending.current = null;
    if (next) setTimeout(() => make(next), 0);
  };

  // a new title after the sheet is laid out: lay it out again with the name on it
  const retitle = async (nm: string) => {
    const t = first(nm);
    if (!t || !cur?.sheetUrl || cur.title === t || !cur.theme || building) return;
    try {
      const r = await post<{ sheetUrl: string; title: string | null }>("/api/me/finish", { k: p.k, sheet: cur.id, title: t });
      if (r.sheetUrl) upsert({ ...cur, sheetUrl: r.sheetUrl, title: r.title ?? t });
    } catch {}
  };

  // ---------------------------------------------------------------- screens

  if (making && (making.phase === "hero" || !making.sheet)) {
    return (
      <Waiting
        k={p.k}
        making={making}
        account={account}
        name={name}
        setName={setName}
        onSaved={(nm) => {
          setAccount(true);
          if (nm) setName(nm);
        }}
        onBack={() => setMaking(null)}
      />
    );
  }

  const overlays = (
    <AnimatePresence>
      {overlay === "zoom" && image && (
        <Overlay onClose={() => setOverlay(null)} dark>
          <img src={image} alt="Your sticker sheet" className="max-h-[88svh] w-auto rounded-2xl bg-white object-contain" />
        </Overlay>
      )}
      {overlay === "video" && p.gift?.videoUrl && (
        <Overlay onClose={() => setOverlay(null)} dark>
          <video src={p.gift.videoUrl} className="max-h-[86svh] w-full rounded-2xl" autoPlay playsInline controls />
        </Overlay>
      )}
      {overlay === "photo" && (
        <PhotoPicker
          onClose={() => setOverlay(null)}
          onPhoto={(data) => {
            const style = shown && STICKER_STYLES.some((s) => s.id === shown.look) ? shown.look : DEFAULT_STYLE_ID;
            const st = STICKER_STYLES.find((s) => s.id === style)!;
            make({ style, photo: data, label: st.name, preview: data });
          }}
        />
      )}
      {overlay === "describe" && (
        <Describe k={p.k} onClose={() => setOverlay(null)} onMake={(idea) => make({ idea, photoUrl: activePhoto ?? undefined, label: "Your own style", preview: activePhoto })} />
      )}
      {overlay === "contact" && (
        <Panel onClose={() => { pending.current = null; setOverlay(null); }} title="Save your stickers">
          <p className="mb-1 text-[15px] text-[#4A4560]">Add your {PHONE ? "number" : "email"} to keep everything you make and try more styles.</p>
          <ContactForm k={p.k} name={name} setName={setName} onSaved={onContactSaved} cta="Save and keep going" />
        </Panel>
      )}
      {overlay === "limit" && (
        <Panel onClose={() => setOverlay(null)} title="You've used your free sheets">
          <p className="text-[15px] text-[#4A4560]">Order a sheet and you unlock 5 more styles to try. Everything you made is saved under My stickers.</p>
          <button onClick={() => { setOverlay(null); setViewState("home"); setTimeout(() => orderRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 60); }} disabled={!image} className="mt-4 h-12 w-full rounded-2xl bg-[#C2185B] font-bold text-white disabled:opacity-60">
            Order this sheet
          </button>
        </Panel>
      )}
    </AnimatePresence>
  );

  return (
    <div className="min-h-[100svh] bg-[#FFF7EC] text-[#1E1B2E]">
      <TopBar
        view={view}
        onBack={back}
        onMine={() => setView("mine")}
        count={finished.length + p.party.length}
      />

      {view === "mine" && (
        <Mine
          sheets={finished}
          party={p.party}
          photos={Array.from(new Set([...(p.linkPhoto ? [p.linkPhoto] : []), ...photos]))}
          styles={styles}
          left={left}
          account={account}
          onSheet={(c) => { setCurrent(c); setQty(1); setPay(null); setFresh(null); back(); }}
          onStyle={(s) => pick({ look: `style:${s.id}`, styleId: s.id, label: s.name, preview: s.preview })}
          onPhoto={(url) => make({ style: DEFAULT_STYLE_ID, photoUrl: url, label: "MeSticker", preview: url })}
          onNewPhoto={() => setOverlay("photo")}
          onAccount={() => setOverlay("contact")}
        />
      )}

      {view === "thanks" && (
        <Thanks
          k={p.k}
          image={image}
          instagram={p.instagram}
          onMore={() => { back(); setTimeout(() => stylesRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 120); }}
        />
      )}

      {view === "home" && (
        <main className="mx-auto max-w-md px-4 pb-[max(28px,env(safe-area-inset-bottom))]">
          {p.gift?.from && cur?.id === p.gift.sheetId && !building && (
            <p className="mb-2 flex items-center justify-center gap-1.5 text-[13px] font-semibold text-[#6B6580]">
              <Gift size={14} className="text-[#C2185B]" /> Made for you by {p.gift.from}{freeGift ? " · your first sheet is free" : ""}
            </p>
          )}

          {/* the reveal: their photo → their cartoon */}
          {shown?.hero && activePhoto && (
            <RevealCard key={`${shown.id}-${shown.hero}`} photo={activePhoto} hero={shown.hero} big={shown.id === fresh} name={first(name)} onPlayed={revealed} />
          )}

          {/* the sheet: filling in, then the real one */}
          <section ref={sheetRef} className="scroll-mt-[64px] pt-4" aria-label="Your sticker sheet">
            {building ? (
              <SheetBuilding sheet={building} name={first(name)} phase={making!.phase} error={making!.error} onRetry={() => fill(building)} />
            ) : image ? (
              <div className="relative mx-auto w-full max-w-[340px]">
                <button onClick={() => setOverlay("zoom")} className="block w-full" aria-label="See the sheet bigger">
                  <motion.img key={image} src={image} alt="Your sticker sheet" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.5 }} className="aspect-[1170/2010] w-full rounded-[22px] bg-white object-contain shadow-[0_14px_40px_rgba(30,27,46,0.18)]" />
                </button>
                {p.gift?.videoUrl && cur?.id === p.gift.sheetId && (
                  <button onClick={() => setOverlay("video")} className="absolute left-3 top-3 flex items-center gap-1 rounded-full bg-[#1E1B2E]/85 px-3 py-1.5 text-[13px] font-bold text-white">
                    <Play size={13} fill="white" /> Your video
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 py-16 text-center">
                <p className={cn(FREDOKA, "text-2xl font-semibold")}>Let&apos;s make your sheet</p>
                <button onClick={() => setOverlay("photo")} className="h-12 rounded-2xl bg-[#C2185B] px-6 font-bold text-white">Take a selfie</button>
              </div>
            )}
          </section>

          {/* order: how many, then pay right here */}
          {(image || building) && (
            <section ref={orderRef} className="scroll-mt-[64px] pt-5" aria-label="Order">
              <div className="rounded-[26px] bg-white p-4 shadow-[0_8px_28px_rgba(30,27,46,0.08)] ring-1 ring-black/[0.04]">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className={cn(FREDOKA, "text-[20px] font-semibold leading-tight")}>{qty === 1 ? "Your sticker sheet" : `${qty} sticker sheets`}</p>
                    <p className="text-[13px] text-[#6B6580]">Printed by us · mailed free in the US</p>
                  </div>
                  <Stepper value={qty} onChange={changeQty} />
                </div>
                <div className="mt-3 flex items-end justify-between border-t border-[#F1ECF5] pt-3">
                  <div className="text-[13px] font-semibold text-[#2E7D4F]">
                    {qty === 1 ? `2 for ${dollars(sheetTotal(2))} · save $2` : qty === 2 ? `Add 1 more: 3 for ${dollars(sheetTotal(3))}` : `You save ${dollars(qty * 1000 - sheetTotal(qty))}`}
                  </div>
                  <div className={cn(FREDOKA, "text-[30px] font-bold leading-none")}>{freeGift && qty === 1 ? "Free" : dollars(price)}</div>
                </div>
                {!pay && (
                  <button
                    onClick={buy}
                    disabled={buying || !image}
                    className="mt-4 flex h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-[#C2185B] text-[18px] font-bold text-white shadow-[0_8px_20px_rgba(194,24,91,0.35)] transition-transform active:scale-[0.99] disabled:opacity-60 disabled:shadow-none"
                  >
                    {buying ? <LoaderCircle className="animate-spin" size={20} /> : <ShoppingBag size={20} />}
                    {!image ? "Finishing your sheet…" : freeGift && qty === 1 ? "Get it free" : `Order ${qty === 1 ? "my sheet" : `${qty} sheets`}`}
                  </button>
                )}
                {pay && (
                  <div className="mt-4">
                    <SheetCheckout k={p.k} {...pay} email={p.email} onPaid={() => { setPay(null); setView("thanks"); }} />
                  </div>
                )}
                {error && <p className="mt-2 rounded-xl bg-[#FDE8EF] px-3 py-2 text-center text-[13px] font-semibold text-[#A3124B]">{error}</p>}
              </div>
            </section>
          )}

          {/* more styles, below the order so they never get in the way of buying */}
          <section ref={stylesRef} className="pt-7" aria-label="Try another style">
            <div className="flex items-baseline justify-between">
              <h2 className={cn(FREDOKA, "text-[19px] font-semibold")}>Try another style</h2>
              <span className="text-[12px] font-semibold text-[#6B6580]">{left} free {left === 1 ? "sheet" : "sheets"} left</span>
            </div>
            <div className="-mx-4 mt-2.5 flex gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
              <button onClick={() => setOverlay("describe")} disabled={!!making} className="flex w-[76px] shrink-0 flex-col items-center gap-1 disabled:opacity-50">
                <span className="flex h-[76px] w-[76px] items-center justify-center rounded-2xl border-2 border-dashed border-[#C2185B] bg-[#FDE8EF] text-[#C2185B]">
                  <Mic size={28} />
                </span>
                <span className="text-center text-[11px] font-bold leading-tight">Describe your own</span>
              </button>
              {STICKER_STYLES.map((t) => (
                <Tile key={t.id} label={t.name} img={t.tile} active={shown?.look === t.id} disabled={!!making} onClick={() => pick({ look: t.id, style: t.id, label: t.name, preview: t.tile })} />
              ))}
              {styles.map((s) => (
                <Tile key={s.id} label={s.name} img={s.preview} active={shown?.look === `style:${s.id}`} disabled={!!making} onClick={() => pick({ look: `style:${s.id}`, styleId: s.id, label: s.name, preview: s.preview })} />
              ))}
            </div>
            <button onClick={() => setOverlay("photo")} disabled={!!making} className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-2xl border-2 border-[#E2DCEB] bg-white text-[15px] font-bold disabled:opacity-50">
              <Camera size={17} /> New photo
            </button>
          </section>
        </main>
      )}
      {overlays}
      <NameWatcher name={name} onSettled={retitle} />
    </div>
  );
}

// ---------------------------------------------------------------- top bar

function TopBar({ view, onBack, onMine, count }: { view: View; onBack: () => void; onMine: () => void; count: number }) {
  return (
    <header className="sticky top-0 z-30 border-b border-black/[0.04] bg-[#FFF7EC]/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-md items-center justify-between px-4">
        {view === "home" ? (
          <Link href="/" className={cn(FREDOKA, "text-[23px] font-bold tracking-tight text-[#C2185B]")}>mesticker</Link>
        ) : (
          <button onClick={onBack} className="-ml-2 flex h-10 items-center gap-0.5 rounded-full pl-1 pr-3 text-[15px] font-bold" aria-label="Back">
            <ChevronLeft size={24} /> {view === "mine" ? "My sheet" : "Back"}
          </button>
        )}
        {view !== "mine" && (
          <button onClick={onMine} className="flex h-10 items-center gap-1.5 rounded-full bg-white px-3.5 text-[14px] font-bold shadow-sm ring-1 ring-black/5">
            <Images size={17} /> My stickers{count > 1 ? <span className="ml-0.5 rounded-full bg-[#C2185B] px-1.5 text-[11px] leading-[18px] text-white">{count}</span> : null}
          </button>
        )}
      </div>
    </header>
  );
}

// ---------------------------------------------------------------- the countdown while we draw them

const LINES = ["Sketching your smile…", "Finding your best angle…", "Mixing the colors…", "Adding the sparkle…", "Drawing you twelve ways…", "Almost time for the big reveal…"];

function Waiting({ k, making, account, name, setName, onSaved, onBack }: {
  k: string; making: Making; account: boolean; name: string; setName: (s: string) => void; onSaved: (name: string | null) => void; onBack: () => void;
}) {
  const [n, setN] = useState(25);
  const [line, setLine] = useState(0);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    const a = setInterval(() => setN((x) => Math.max(0, x - 1)), 1000);
    const b = setInterval(() => setLine((x) => (x + 1) % LINES.length), 3200);
    return () => { clearInterval(a); clearInterval(b); };
  }, []);
  const failed = making.phase === "error";
  return (
    <main className="relative min-h-[100svh] overflow-hidden bg-gradient-to-b from-[#FFF7EC] via-[#FFF1F6] to-[#F3EDFF] text-[#1E1B2E]">
      <Confetti />
      <header className="relative z-10 mx-auto flex h-14 max-w-md items-center justify-between px-4">
        <span className={cn(FREDOKA, "text-[23px] font-bold text-[#C2185B]")}>mesticker</span>
        <span className="rounded-full bg-white/80 px-3 py-1 text-[12px] font-bold text-[#6B6580]">{making.label}</span>
      </header>
      <div className="relative z-10 mx-auto max-w-md px-4 pb-8">
        <Orbit photo={making.preview} />
        <div className="mt-1 text-center" aria-live="polite">
          {failed ? (
            <p className={cn(FREDOKA, "text-[26px] font-semibold")}>Hmm, that one didn&apos;t work</p>
          ) : (
            <>
              <motion.div key={n} initial={{ scale: 1.25, opacity: 0.4 }} animate={{ scale: 1, opacity: 1 }} className={cn(FREDOKA, "text-[76px] font-bold leading-none text-[#C2185B] tabular-nums")}>
                {n > 0 ? n : "✦"}
              </motion.div>
              <AnimatePresence mode="wait">
                <motion.p key={n > 0 ? line : "x"} className="mt-1 text-[17px] font-bold text-[#4A4560]" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
                  {n > 0 ? LINES[line] : "Any second now…"}
                </motion.p>
              </AnimatePresence>
            </>
          )}
        </div>
        {failed ? (
          <div className="mt-5 rounded-3xl bg-white p-4 text-center shadow-sm">
            <p className="text-[15px] text-[#4A4560]">{making.error ?? "Something hiccuped."}</p>
            <button onClick={onBack} className="mt-3 h-12 w-full rounded-2xl bg-[#C2185B] font-bold text-white">Back</button>
          </div>
        ) : !account && !saved ? (
          <section className="mt-5 rounded-[26px] bg-white/95 p-4 shadow-[0_10px_30px_rgba(30,27,46,0.08)]">
            <h2 className={cn(FREDOKA, "text-[19px] font-semibold")}>While we draw you…</h2>
            <p className="text-[13px] text-[#6B6580]">Your name goes on top of your sheet.</p>
            <ContactForm k={k} name={name} setName={setName} cta="Save my stickers" onSaved={(nm) => { setSaved(true); onSaved(nm); }} />
          </section>
        ) : (
          <p className="mt-5 flex items-center justify-center gap-1.5 text-[15px] font-bold text-[#2E7D4F]">
            <Check size={17} /> Saved{name ? `, ${first(name)}` : ""}! Your stickers are on their way…
          </p>
        )}
      </div>
    </main>
  );
}

/** Their photo in a spinning rainbow ring, with sticker shapes dancing around it. */
function Orbit({ photo }: { photo: string | null }) {
  const shapes = [Star, Heart, Bolt, Sparkle, Smile, Note];
  return (
    <div className="relative mx-auto mt-2 flex aspect-square w-[min(78vw,300px)] items-center justify-center">
      <motion.div className="absolute inset-0" animate={{ rotate: 360 }} transition={{ duration: 16, repeat: Infinity, ease: "linear" }}>
        {shapes.map((S, i) => {
          const ang = (i / shapes.length) * Math.PI * 2;
          return (
            <motion.div
              key={i}
              className="absolute w-[22%]"
              style={{ left: `${(50 + Math.cos(ang) * 42 - 11).toFixed(2)}%`, top: `${(50 + Math.sin(ang) * 42 - 11).toFixed(2)}%` }}
              animate={{ rotate: -360, y: [0, -10, 0], scale: [1, 1.08, 1] }}
              transition={{ rotate: { duration: 16, repeat: Infinity, ease: "linear" }, y: { duration: 0.8 + i * 0.12, repeat: Infinity }, scale: { duration: 1.2 + i * 0.1, repeat: Infinity } }}
            >
              <S color={BRAND[i % BRAND.length]} />
            </motion.div>
          );
        })}
      </motion.div>
      <motion.div className="absolute rounded-full p-[6px]" style={{ width: "62%", aspectRatio: "1", background: "conic-gradient(#C2185B, #FF9F43, #FECA57, #2ED573, #45C4FF, #7C5CFC, #C2185B)" }} animate={{ rotate: 360 }} transition={{ duration: 2.6, repeat: Infinity, ease: "linear" }}>
        <div className="h-full w-full rounded-full bg-white" />
      </motion.div>
      {photo ? (
        <img src={photo} alt="Your photo" className="absolute aspect-square w-[56%] rounded-full object-cover" />
      ) : (
        <Sparkles className="absolute text-[#C2185B]" size={56} />
      )}
      <motion.div className="absolute aspect-square w-[56%] rounded-full bg-gradient-to-tr from-transparent via-white/40 to-transparent" animate={{ rotate: 360 }} transition={{ duration: 3.2, repeat: Infinity, ease: "linear" }} />
    </div>
  );
}

const sticker = "h-auto w-full drop-shadow-[0_4px_6px_rgba(30,27,46,0.25)]";
function Star({ color }: { color: string }) {
  return <svg viewBox="0 0 64 64" className={sticker} aria-hidden="true"><path d="M32 4l8.5 17.3 19 2.8-13.8 13.4 3.3 19L32 47.5 15 56.5l3.3-19L4.5 24.1l19-2.8z" fill={color} stroke="white" strokeWidth="5" strokeLinejoin="round" /></svg>;
}
function Heart({ color }: { color: string }) {
  return <svg viewBox="0 0 64 64" className={sticker} aria-hidden="true"><path d="M32 56S6 40 6 22c0-8 6-14 13.5-14C25 8 29.5 11 32 15.5 34.5 11 39 8 44.5 8 52 8 58 14 58 22c0 18-26 34-26 34z" fill={color} stroke="white" strokeWidth="5" strokeLinejoin="round" /></svg>;
}
function Bolt({ color }: { color: string }) {
  return <svg viewBox="0 0 64 64" className={sticker} aria-hidden="true"><path d="M36 4L10 36h18l-4 24 26-34H32z" fill={color} stroke="white" strokeWidth="5" strokeLinejoin="round" /></svg>;
}
function Sparkle({ color }: { color: string }) {
  return <svg viewBox="0 0 64 64" className={sticker} aria-hidden="true"><path d="M32 4c2.5 14 7 18.5 28 28-21 9.5-25.5 14-28 28-2.5-14-7-18.5-28-28C25 22.5 29.5 18 32 4z" fill={color} stroke="white" strokeWidth="5" strokeLinejoin="round" /></svg>;
}
function Smile({ color }: { color: string }) {
  return <svg viewBox="0 0 64 64" className={sticker} aria-hidden="true"><circle cx="32" cy="32" r="26" fill={color} stroke="white" strokeWidth="5" /><circle cx="23" cy="27" r="3.5" fill="#1E1B2E" /><circle cx="41" cy="27" r="3.5" fill="#1E1B2E" /><path d="M21 37q11 11 22 0" stroke="#1E1B2E" strokeWidth="4" fill="none" strokeLinecap="round" /></svg>;
}
function Note({ color }: { color: string }) {
  return <svg viewBox="0 0 64 64" className={sticker} aria-hidden="true"><path d="M24 46V14l28-6v32" stroke="white" strokeWidth="11" fill="none" strokeLinejoin="round" /><path d="M24 46V14l28-6v32" stroke={color} strokeWidth="6" fill="none" strokeLinejoin="round" /><circle cx="17" cy="47" r="9" fill={color} stroke="white" strokeWidth="4" /><circle cx="45" cy="41" r="9" fill={color} stroke="white" strokeWidth="4" /></svg>;
}

function Confetti() {
  const bits = Array.from({ length: 22 }, (_, i) => i);
  return (
    <div className="pointer-events-none absolute inset-0 z-0" aria-hidden="true">
      {bits.map((i) => (
        <motion.span
          key={i}
          className={cn("absolute block", i % 3 ? "rounded-[2px]" : "rounded-full")}
          style={{ left: `${(i * 41) % 100}%`, top: 0, width: i % 3 ? 7 : 8, height: i % 3 ? 12 : 8, background: BRAND[i % BRAND.length], willChange: "transform" }}
          initial={{ y: "-6vh", rotate: 0 }}
          animate={{ y: "106vh", rotate: i % 2 ? 360 : -360, x: [0, i % 2 ? 14 : -14, 0] }}
          transition={{ duration: 5 + (i % 5), repeat: Infinity, delay: (i % 8) * 0.6, ease: "linear" }}
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- the reveal

function RevealCard({ photo, hero, big, name, onPlayed }: { photo: string; hero: string; big: boolean; name: string; onPlayed: () => void }) {
  const [side, setSide] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSide(Math.min(el.clientWidth, Math.round(window.innerHeight * 0.46)));
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  return (
    <section ref={box} className="relative pt-3" aria-label="Your cartoon">
      {big && (
        <>
          <motion.p initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={cn(FREDOKA, "mb-2 text-center text-[26px] font-bold leading-tight")}>
            {name ? <>Look at you, <span className="text-[#C2185B]">{name}</span>!</> : <>Look at <span className="text-[#C2185B]">you</span>!</>}
          </motion.p>
          {Array.from({ length: 12 }, (_, i) => (
            <motion.span
              key={i}
              className="pointer-events-none absolute left-1/2 top-1/2 z-20 h-3.5 w-3.5 rounded-full"
              style={{ background: BRAND[i % BRAND.length] }}
              initial={{ scale: 0, x: 0, y: 0, opacity: 1 }}
              animate={{ scale: [0, 1.6, 0], x: Math.cos((i * 30 * Math.PI) / 180) * side * 0.62, y: Math.sin((i * 30 * Math.PI) / 180) * side * 0.62, opacity: [1, 1, 0] }}
              transition={{ duration: 1, delay: 0.25 + i * 0.03, ease: "easeOut" }}
            />
          ))}
        </>
      )}
      {side > 0 && (
        <motion.div
          className="mx-auto"
          style={{ width: side }}
          initial={big ? { scale: 0.4, rotate: -10, opacity: 0 } : { opacity: 0 }}
          animate={{ scale: 1, rotate: 0, opacity: 1 }}
          transition={{ type: "spring", stiffness: 170, damping: 15 }}
        >
          <ImageRevealSlider beforeSrc={photo} afterSrc={hero} altBefore="Photo" altAfter="Cartoon" height={side} sweep={big} onLoaded={big ? onPlayed : undefined} noHint={!big} initial={big ? 1 : 55} afterBg="#FFF1F6" className="!rounded-[28px] border-[5px] border-white shadow-[0_14px_40px_rgba(30,27,46,0.18)]" />
        </motion.div>
      )}
      {big && <p className="mt-2 text-center text-[13px] font-semibold text-[#6B6580]">Your sticker sheet is coming together below ↓</p>}
    </section>
  );
}

/** The sheet filling in, laid out like the printed party sheet: trim, their name, 12 stickers popping in. */
function SheetBuilding({ sheet, name, phase, error, onRetry }: { sheet: HomeSheet; name: string; phase: Making["phase"]; error?: string; onRetry: () => void }) {
  const all = [sheet.hero, ...sheet.poses].slice(0, 12);
  const done = all.filter(Boolean).length;
  return (
    <div className="mx-auto w-full max-w-[340px]">
      <div className="relative aspect-[1170/2010] w-full rounded-[22px] bg-[#7C5CFC] p-[3.5%] shadow-[0_14px_40px_rgba(30,27,46,0.18)]">
        <div className="pointer-events-none absolute inset-[1.4%] rounded-[19px] border-[3px] border-dotted border-white/90" />
        <div className="relative flex h-full flex-col rounded-[16px] bg-white px-[4%] pb-[4%] pt-[3%]">
          <div className="flex h-[12%] items-center justify-center">
            <span className={cn(FREDOKA, "bg-gradient-to-b from-[#FF6BB5] to-[#C2185B] bg-clip-text text-[34px] font-bold text-transparent [-webkit-text-stroke:1px_rgba(255,255,255,0.6)]")}>{name || "Your name"}</span>
          </div>
          <div className="grid flex-1 grid-cols-3 grid-rows-4 gap-[2%]">
            {all.map((u, i) => (
              <div key={i} className="relative flex items-center justify-center">
                {u ? (
                  <motion.img src={u} alt="" initial={{ scale: 0, rotate: -14, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }} transition={{ type: "spring", stiffness: 210, damping: 13 }} className="die-cut h-full w-full object-contain drop-shadow-[0_3px_4px_rgba(30,27,46,0.25)]" />
                ) : (
                  <motion.div className="h-[86%] w-[86%] rounded-2xl bg-[#F4F0FA]" animate={{ opacity: [0.5, 1, 0.5] }} transition={{ duration: 1.3, repeat: Infinity, delay: (i % 4) * 0.18 }} />
                )}
              </div>
            ))}
          </div>
          <div className="mx-auto mt-[2%] rounded-full bg-[#1E1B2E] px-3 py-0.5 text-[10px] font-bold text-white">@mesticker.fun</div>
        </div>
      </div>
      <div className="mt-3 text-center" aria-live="polite">
        {phase === "error" ? (
          <div className="rounded-2xl bg-white p-3">
            <p className="text-[14px] text-[#4A4560]">{error}</p>
            <button onClick={onRetry} className="mt-2 h-11 w-full rounded-xl bg-[#C2185B] font-bold text-white">Try again</button>
          </div>
        ) : (
          <>
            <div className="mx-auto h-2 w-48 overflow-hidden rounded-full bg-[#EDE7F5]">
              <motion.div className="h-full rounded-full bg-[#C2185B]" animate={{ width: `${phase === "finishing" ? 100 : Math.round((done / 12) * 92)}%` }} transition={{ duration: 0.6 }} />
            </div>
            <p className="mt-1.5 text-[13px] font-bold text-[#6B6580]">{phase === "finishing" ? "Putting your sheet together…" : `Drawing sticker ${Math.min(12, done + 1)} of 12…`}</p>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- order bits

function Stepper({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center rounded-full bg-[#F4F0FA] p-1" role="group" aria-label="How many sheets">
      <button onClick={() => onChange(value - 1)} disabled={value <= 1} aria-label="One fewer sheet" className="flex h-11 w-11 items-center justify-center rounded-full bg-white shadow-sm disabled:opacity-40">
        <Minus size={18} strokeWidth={2.6} />
      </button>
      <motion.span key={value} initial={{ scale: 1.3 }} animate={{ scale: 1 }} className={cn(FREDOKA, "w-9 text-center text-[22px] font-bold tabular-nums")} aria-live="polite">{value}</motion.span>
      <button onClick={() => onChange(value + 1)} disabled={value >= MAX_SHEETS} aria-label="One more sheet" className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1E1B2E] text-white shadow-sm disabled:opacity-40">
        <Plus size={18} strokeWidth={2.6} />
      </button>
    </div>
  );
}

/** After paying: thanks, then follow us and DM us from their own phone to get their sticker video back. */
function Thanks({ k, image, instagram, onMore }: { k: string; image: string | null; instagram: string | null; onMore: () => void }) {
  const [ig, setIg] = useState(instagram ?? "");
  const [saved, setSaved] = useState(!!instagram);
  const save = async () => {
    if (!ig.trim() || saved) return;
    try {
      await post("/api/me/contact", { k, instagram: ig });
      setSaved(true);
    } catch {}
  };
  return (
    <main className="relative mx-auto max-w-md overflow-hidden px-4 pb-10">
      <Confetti />
      <div className="relative z-10 pt-6 text-center">
        <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 220, damping: 12 }} className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#2E7D4F] text-white">
          <PartyPopper size={30} />
        </motion.div>
        <h1 className={cn(FREDOKA, "mt-3 text-[32px] font-bold leading-tight")}>Order placed!</h1>
        <p className="mt-1 text-[16px] text-[#4A4560]">We&apos;ll print your stickers and mail them to you, free. Usually 3–7 days.</p>
        {image && <motion.img initial={{ rotate: -6, y: 20, opacity: 0 }} animate={{ rotate: -3, y: 0, opacity: 1 }} src={image} alt="Your sheet" className="mx-auto mt-4 w-[46%] rounded-2xl bg-white shadow-[0_12px_30px_rgba(30,27,46,0.18)]" />}
      </div>
      <section className="relative z-10 mt-6 rounded-[26px] bg-white p-4 shadow-[0_8px_28px_rgba(30,27,46,0.08)]">
        <h2 className={cn(FREDOKA, "text-[20px] font-semibold")}>Want your sticker video?</h2>
        <p className="text-[14px] text-[#4A4560]">Follow us and say hi on Instagram. We&apos;ll DM you a little video of your stickers coming to life.</p>
        <a href={IG_PROFILE} target="_blank" rel="noreferrer" className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#1E1B2E] text-[16px] font-bold text-white">
          <Instagram size={18} /> Follow @{IG_HANDLE}
        </a>
        <a href={IG_DM} target="_blank" rel="noreferrer" onClick={() => { save(); }} className="mt-2.5 flex h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-[17px] font-bold text-white shadow-[0_8px_20px_rgba(221,42,123,0.35)]">
          <Instagram size={20} /> Get my sticker video
        </a>
        <p className="mt-1.5 text-center text-[12px] text-[#6B6580]">Opens a DM to @{IG_HANDLE}. Say hi and we&apos;ll send it back.</p>
        {!saved ? (
          <label className="mt-3 block text-[13px] font-bold">
            Your Instagram <span className="font-normal text-[#6B6580]">(so we know it&apos;s you)</span>
            <input className="mt-1 h-11 w-full rounded-xl border-2 border-[#E2DCEB] bg-white px-3 text-[16px] outline-none focus:border-[#C2185B]" autoCapitalize="none" autoCorrect="off" placeholder="@yourhandle" value={ig} onChange={(e) => setIg(e.target.value)} onBlur={save} />
          </label>
        ) : ig ? (
          <p className="mt-3 flex items-center justify-center gap-1.5 text-[14px] font-semibold text-[#2E7D4F]"><Check size={16} /> We&apos;ll look out for @{ig.replace(/^@/, "")}</p>
        ) : null}
      </section>
      <button onClick={onMore} className="relative z-10 mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 border-[#E2DCEB] bg-white text-[15px] font-bold">
        <Sparkles size={17} className="text-[#C2185B]" /> Make another style
      </button>
    </main>
  );
}

function NameWatcher({ name, onSettled }: { name: string; onSettled: (n: string) => void }) {
  const firstRun = useRef(true);
  const fn = useRef(onSettled);
  fn.current = onSettled;
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const t = setTimeout(() => fn.current(name), 1500);
    return () => clearTimeout(t);
  }, [name]);
  return null;
}

function Tile({ label, img, active, disabled, onClick }: { label: string; img: string | null; active: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} disabled={disabled} className="flex w-[76px] shrink-0 flex-col items-center gap-1 disabled:opacity-50" aria-pressed={active}>
      <span className={cn("flex h-[76px] w-[76px] items-center justify-center overflow-hidden rounded-2xl bg-white ring-2", active ? "ring-[3px] ring-[#C2185B]" : "ring-[#E2DCEB]")}>
        {img ? <img src={img} alt="" className="h-full w-full object-cover" /> : <Sparkles className="text-[#C2185B]" size={26} />}
      </span>
      <span className="line-clamp-2 text-center text-[11px] font-bold leading-tight">{label}</span>
    </button>
  );
}

// ---------------------------------------------------------------- contact (name + email; phone once texting is on)

function ContactForm({ k, name, setName, onSaved, cta }: { k: string; name: string; setName: (s: string) => void; onSaved: (name: string | null) => void; cta: string }) {
  const [contact, setContact] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (code !== null) {
        await post("/api/me/contact", { k, phone: contact, code });
        return onSaved(name || null);
      }
      const r = await post<{ name: string | null; phoneTaken?: boolean; codeSent?: boolean }>("/api/me/contact", { k, name, ...(PHONE ? { phone: contact } : { email: contact }) });
      if (r.phoneTaken && r.codeSent) return setCode("");
      onSaved(r.name ?? (name || null));
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const field = "h-12 w-full rounded-xl border-2 border-[#E2DCEB] bg-white px-3 text-[16px] outline-none focus:border-[#C2185B]";
  if (code !== null)
    return (
      <form onSubmit={save} className="mt-3 space-y-2">
        <p className="text-[14px] text-[#4A4560]">That number already has stickers with us. We texted you a code to link them up:</p>
        <input className={field} inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} aria-label="Code" />
        {err && <p className="text-[13px] font-semibold text-[#A3124B]">{err}</p>}
        <button disabled={busy || code.replace(/\D/g, "").length < 6} className="h-12 w-full rounded-2xl bg-[#C2185B] font-bold text-white disabled:opacity-60">Link my stickers</button>
      </form>
    );
  return (
    <form onSubmit={save} className="mt-3 space-y-2.5">
      <label className="block text-[13px] font-bold">
        First name
        <input className={cn(field, "mt-1")} autoComplete="given-name" placeholder="Your name" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="block text-[13px] font-bold">
        {PHONE ? "Phone number" : "Email"} <span className="font-normal text-[#6B6580]">(to save your stickers)</span>
        {PHONE ? (
          <input className={cn(field, "mt-1")} type="tel" inputMode="tel" autoComplete="tel" placeholder="(555) 123-4567" value={contact} onChange={(e) => setContact(e.target.value)} />
        ) : (
          <input className={cn(field, "mt-1")} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" placeholder="you@email.com" value={contact} onChange={(e) => setContact(e.target.value)} />
        )}
      </label>
      {err && <p className="text-[13px] font-semibold text-[#A3124B]">{err}</p>}
      <button disabled={busy || !contact.trim()} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#C2185B] font-bold text-white disabled:opacity-50">
        {busy && <LoaderCircle className="animate-spin" size={18} />} {cta}
      </button>
    </form>
  );
}
// ---------------------------------------------------------------- describe your own (voice first)

function Describe({ k, onClose, onMake }: { k: string; onClose: () => void; onMake: (idea: string) => void }) {
  const [mode, setMode] = useState<"voice" | "type">("voice");
  const [state, setState] = useState<"idle" | "rec" | "think">("idle");
  const [turns, setTurns] = useState(0);
  const [chat, setChat] = useState<{ said: string; reply: string; idea: string } | null>(null);
  const [typed, setTyped] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const downAt = useRef(0);
  const MAX_TURNS = 2;

  const ask = async (payload: { audio?: string; text?: string }) => {
    setState("think");
    setErr(null);
    try {
      const r = await post<{ said: string; reply: string; idea: string }>("/api/me/talk", { k, ...payload, current: chat?.idea, people: 1 });
      setChat({ said: r.said, reply: r.reply, idea: r.idea });
      setTurns((t) => t + 1);
      setTyped("");
      try {
        const u = new SpeechSynthesisUtterance(r.reply);
        u.rate = 1.05;
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
      } catch {}
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setState("idle");
    }
  };
  const start = async () => {
    if (state !== "idle") return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported?.(t)) ?? "";
      const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const parts: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && parts.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(parts, { type: r.mimeType || type || "audio/webm" });
        if (blob.size < 1500) return setState("idle");
        const fr = new FileReader();
        fr.onload = () => ask({ audio: String(fr.result).replace(/^data:([^;,]+)[^,]*,/, "data:$1;base64,") });
        fr.readAsDataURL(blob);
      };
      rec.current = r;
      r.start();
      setState("rec");
      setTimeout(() => r.state === "recording" && r.stop(), 30_000);
    } catch {
      setErr("Couldn't use the mic. Allow it in your browser, or type it instead.");
      setMode("type");
    }
  };
  const stop = () => rec.current?.state === "recording" && rec.current.stop();
  // tap to start and tap to stop, or hold and let go
  const down = () => {
    downAt.current = Date.now();
    if (state === "rec") stop();
    else start();
  };
  const up = () => {
    if (state === "rec" && Date.now() - downAt.current > 700) stop();
  };
  const canTalk = turns < MAX_TURNS;

  return (
    <Panel onClose={onClose} title="Describe your own style" tall>
      {!chat ? (
        <p className="text-[15px] text-[#4A4560]">Say what you want to be. Like &ldquo;a 70s rock star with a motorcycle&rdquo; or &ldquo;an astronaut floating in space&rdquo;. We&apos;ll keep it cute and looking like you.</p>
      ) : (
        <div className="space-y-2">
          <p className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-[#EDE7FF] px-3 py-2 text-[15px]">&ldquo;{chat.said}&rdquo;</p>
          <p className="max-w-[90%] rounded-2xl rounded-bl-md bg-[#F4F2F7] px-3 py-2 text-[15px]">{chat.reply}</p>
          <button onClick={() => onMake(chat.idea)} className="flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[#C2185B] text-[17px] font-bold text-white">
            <Sparkles size={19} /> Make my sheet
          </button>
          {canTalk && <p className="pt-1 text-center text-[13px] font-semibold text-[#6B6580]">Or change something:</p>}
        </div>
      )}
      {canTalk && (
        mode === "voice" ? (
          <div className="mt-4 flex flex-col items-center gap-2">
            <button
              onPointerDown={down}
              onPointerUp={up}
              disabled={state === "think"}
              aria-label={state === "rec" ? "Stop recording" : "Talk"}
              className={cn("flex h-28 w-28 select-none items-center justify-center rounded-full text-white shadow-lg transition-transform", state === "rec" ? "scale-110 animate-pulse bg-[#A3124B]" : "bg-[#C2185B]", state === "think" && "opacity-70")}
            >
              {state === "think" ? <LoaderCircle className="animate-spin" size={40} /> : <Mic size={44} />}
            </button>
            <p className="text-[13px] font-semibold text-[#6B6580]">{state === "rec" ? "Listening… tap when you're done" : state === "think" ? "Thinking…" : "Tap and talk"}</p>
            <button onClick={() => setMode("type")} className="flex items-center gap-1.5 text-[14px] font-bold text-[#C2185B]">
              <Keyboard size={16} /> Type instead
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            <textarea value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={300} rows={3} placeholder="Me as a 70s rock star with a motorcycle" className="w-full rounded-xl border-2 border-[#E2DCEB] p-3 text-[16px] outline-none focus:border-[#C2185B]" />
            <button onClick={() => ask({ text: typed })} disabled={!typed.trim() || state === "think"} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#1E1B2E] font-bold text-white disabled:opacity-60">
              {state === "think" && <LoaderCircle className="animate-spin" size={18} />} Send
            </button>
            <button onClick={() => setMode("voice")} className="mx-auto flex items-center gap-1.5 text-[14px] font-bold text-[#C2185B]">
              <Mic size={16} /> Talk instead
            </button>
          </div>
        )
      )}
      {err && <p className="mt-2 text-center text-[13px] font-semibold text-[#A3124B]">{err}</p>}
    </Panel>
  );
}

// ---------------------------------------------------------------- new photo

function PhotoPicker({ onClose, onPhoto }: { onClose: () => void; onPhoto: (data: string) => void }) {
  const [err, setErr] = useState<string | null>(null);
  const take = async (f: File | undefined) => {
    if (!f) return;
    try {
      onPhoto(await shrink(f));
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Panel onClose={onClose} title="New photo">
      <p className="text-[14px] text-[#4A4560]">A clear photo of your face works best. We&apos;ll make a new sheet from it.</p>
      <label className="mt-3 flex h-[52px] w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-[#C2185B] text-[17px] font-bold text-white">
        <Camera size={19} /> Take a selfie
        <input type="file" accept="image/*" capture="user" className="sr-only" onChange={(e) => take(e.target.files?.[0])} />
      </label>
      <label className="mt-2 flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-[#1E1B2E] bg-white font-bold">
        <ImagePlus size={18} /> Upload a photo
        <input type="file" accept="image/*" className="sr-only" onChange={(e) => take(e.target.files?.[0])} />
      </label>
      {err && <p className="mt-2 text-[13px] font-semibold text-[#A3124B]">{err}</p>}
    </Panel>
  );
}

// ---------------------------------------------------------------- my stickers

function Mine({ sheets, party, photos, styles, left, account, onSheet, onStyle, onPhoto, onNewPhoto, onAccount }: {
  sheets: HomeSheet[]; party: PartySheetCard[]; photos: string[]; styles: CustomStyle[]; left: number; account: boolean;
  onSheet: (c: Current) => void; onStyle: (s: CustomStyle) => void; onPhoto: (url: string) => void; onNewPhoto: () => void; onAccount: () => void;
}) {
  const h2 = "mt-6 text-[12px] font-bold uppercase tracking-wide text-[#6B6580]";
  return (
    <main className="mx-auto max-w-md px-4 pb-12">
      <h1 className={cn(FREDOKA, "pt-3 text-[30px] font-bold")}>My stickers</h1>
      <p className="text-[14px] text-[#6B6580]">Tap a sheet to order it. Tap a style or photo to make a new sheet.</p>
      {!account && (
        <button onClick={onAccount} className="mt-4 w-full rounded-2xl bg-[#1E1B2E] p-3.5 text-left text-white">
          <span className="block font-bold">Save your stickers</span>
          <span className="text-[13px] opacity-80">Add your {PHONE ? "number" : "email"} so you never lose them</span>
        </button>
      )}
      <h2 className={h2}>My sheets</h2>
      <div className="mt-2 grid grid-cols-3 gap-2.5">
        {sheets.map((s) => (
          <button key={s.id} onClick={() => onSheet({ kind: "sheet", id: s.id })} className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-black/5 active:scale-[0.98]">
            <img src={s.sheetUrl!} alt={s.label ?? "Sheet"} className="aspect-[1170/2010] w-full object-cover" />
            <span className="block truncate px-1.5 py-1 text-[11px] font-bold">{s.label ?? "Sheet"}</span>
          </button>
        ))}
        {party.map((x) => (
          <button key={x.orderId} onClick={() => onSheet({ kind: "party", orderId: x.orderId })} className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-black/5 active:scale-[0.98]">
            <img src={x.url} alt={x.event} className="aspect-[1170/2010] w-full object-cover" />
            <span className="block truncate px-1.5 py-1 text-[11px] font-bold">{x.event}</span>
          </button>
        ))}
        {!sheets.length && !party.length && <p className="col-span-3 text-[14px] text-[#6B6580]">Your sheets show up here.</p>}
      </div>
      {styles.length > 0 && (
        <>
          <h2 className={h2}>My styles</h2>
          <div className="mt-2 flex flex-wrap gap-2.5">
            {styles.map((s) => <Tile key={s.id} label={s.name} img={s.preview} active={false} onClick={() => onStyle(s)} />)}
          </div>
        </>
      )}
      <h2 className={h2}>My photos</h2>
      <div className="mt-2 grid grid-cols-4 gap-2">
        {photos.map((u) => (
          <button key={u} onClick={() => onPhoto(u)} className="aspect-square overflow-hidden rounded-xl ring-1 ring-black/5" aria-label="Make a new sheet from this photo">
            <img src={u} alt="" className="h-full w-full object-cover" />
          </button>
        ))}
        <button onClick={onNewPhoto} className="flex aspect-square flex-col items-center justify-center gap-0.5 rounded-xl border-2 border-dashed border-[#C9BFD8] text-[11px] font-bold text-[#6B6580]">
          <Camera size={20} /> New
        </button>
      </div>
      <p className="mt-6 text-center text-[13px] font-semibold text-[#6B6580]">{left} free {left === 1 ? "sheet" : "sheets"} left · every order unlocks 5 more</p>
    </main>
  );
}

// ---------------------------------------------------------------- shells

function Overlay({ children, onClose, dark }: { children: React.ReactNode; onClose: () => void; dark?: boolean }) {
  return (
    <motion.div className={cn("fixed inset-0 z-50 flex items-center justify-center p-4", dark ? "bg-black/85" : "bg-black/40")} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <button aria-label="Close" className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-[#1E1B2E]"><X size={20} /></button>
      <div onClick={(e) => e.stopPropagation()}>{children}</div>
    </motion.div>
  );
}

function Panel({ children, onClose, title, tall }: { children: React.ReactNode; onClose: () => void; title: string; tall?: boolean }) {
  return (
    <motion.div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div
        role="dialog"
        aria-label={title}
        className={cn("max-h-[92svh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-4 text-[#1E1B2E]", tall && "min-h-[70svh]")}
        initial={{ y: 40 }}
        animate={{ y: 0 }}
        exit={{ y: 40 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-['Fredoka',system-ui] text-[22px] font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F4F2F7]"><X size={18} /></button>
        </div>
        {children}
      </motion.div>
    </motion.div>
  );
}
