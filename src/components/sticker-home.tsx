"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Camera, Check, Gift, Guitar, Heart as HeartIcon, ImagePlus, Instagram, Library as LibraryIcon, LoaderCircle, LogOut, Minus, MoreHorizontal, PartyPopper, PenLine, Play, Plus, ShoppingBag, Smile as SmileIcon, Sparkles, Trash2, Upload, User, X, type LucideIcon } from "lucide-react";
import ImageRevealSlider from "@/components/image-reveal";
import SheetCheckout from "@/components/sheet-checkout";
import { DEFAULT_STYLE_ID, IG_DM, IG_HANDLE, IG_PROFILE, STICKER_STYLES, styleById, type CustomStyle } from "@/lib/sticker-styles";
import { SHEET_H, SHEET_W, DPI } from "@/lib/sheet-layouts";
import { deckLook } from "@/lib/studio-themes";
import type { SheetLayers } from "@/lib/sheet-layers";
import { MAX_SHEETS, dollars, sheetTotal } from "@/lib/studio-price";
import { cn } from "@/lib/utils";

export interface HomeSheet {
  id: number; look: string; label: string | null; photoUrl: string; hero: string | null; poses: (string | null)[];
  sheetUrl: string | null; title: string | null; theme: string | null; styleId: number | null; createdAt: string;
  /** on the standard template (trim, title, 12 stickers, tag); older sheets are moved onto it when the page opens */
  standard: boolean;
  /** the finished sheet piece by piece (trim + placed stickers), so the preview can move a little */
  layers: SheetLayers | null;
}
export interface PartySheetCard { orderId: string; url: string; event: string; photo?: string | null; hero?: string | null }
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
  /** their typed styles (kept for the server; the page only offers the presets and a text box) */
  styles: CustomStyle[];
  left: number;
  paid: boolean;
  start: boolean;
  gift: { from: string | null; free: boolean; sheetId: number | null; videoUrl: string | null } | null;
  /** a booth link: open on the sheet they got at the party */
  landParty?: string | null;
}

type Current = { kind: "sheet"; id: number } | { kind: "party"; orderId: string } | null;
type MakeOpts = { style?: string; idea?: string; photo?: string; photoUrl?: string; label?: string; preview?: string | null };
interface Making { label: string; preview: string | null; phase: "hero" | "poses" | "finishing" | "error"; sheet: HomeSheet | null; error?: string }
type View = "checkout" | "create" | "library" | "thanks";
const TABS: View[] = ["checkout", "create", "library"];
interface Pay { clientSecret: string; paymentIntentId: string; amount: number; sheets: number }
/** /api/me/finish's answer */
interface Finished { sheetUrl: string | null; title?: string | null; theme?: string | null; layers?: SheetLayers | null }

/** phone accounts (texted links, log in by code) are built but off until Twilio is set up: email is the account for now */
const PHONE = process.env.NEXT_PUBLIC_PHONE_ACCOUNTS === "1";
const BRAND = ["#C2185B", "#7C5CFC", "#FF9F43", "#45C4FF", "#FECA57", "#2ED573"];
const FREDOKA = "font-['Fredoka',system-ui]";
/** style tiles without a picture: a colour + icon */
const TILE_ART: Record<string, { bg: string; fg: string; Icon: LucideIcon }> = {
  default: { bg: "linear-gradient(135deg,#FDE8EF,#F7C6D9)", fg: "#C2185B", Icon: Sparkles },
  chibi: { bg: "linear-gradient(135deg,#F1E9FF,#D9C8FF)", fg: "#7C5CFC", Icon: HeartIcon },
  yellow: { bg: "linear-gradient(135deg,#FFF6C7,#FFE066)", fg: "#B7791F", Icon: SmileIcon },
  retro: { bg: "linear-gradient(135deg,#FFE3C7,#FFB067)", fg: "#C05621", Icon: Guitar },
};
/** the style text box's examples */
const OWN_IDEAS = ["80s workout video", "Renaissance painting", "pirate captain", "anime hero", "cowboy at a rodeo"];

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
/** what a sheet is called: its own name, else its style's */
const sheetName = (s: HomeSheet) => s.label ?? styleById(s.look)?.name ?? deckLook(s.look)?.name ?? "Sheet";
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
  const [, setPhotos] = useState<string[]>(p.photos);
  const [left, setLeft] = useState(p.left);
  const [account, setAccount] = useState(p.hasAccount);
  const [name, setName] = useState(p.name ?? "");
  const finished = sheets.filter((s) => s.sheetUrl);
  const [current, setCurrent] = useState<Current>(() => {
    if (p.gift?.sheetId && p.sheets.some((s) => s.id === p.gift!.sheetId && s.sheetUrl)) return { kind: "sheet", id: p.gift.sheetId };
    if (p.landParty && p.party.some((x) => x.orderId === p.landParty)) return { kind: "party", orderId: p.landParty };
    const s = p.sheets.find((x) => x.sheetUrl);
    if (s) return { kind: "sheet", id: s.id };
    if (p.party[0]) return { kind: "party", orderId: p.party[0].orderId };
    return null;
  });
  const [view, setViewRaw] = useState<View>(p.paid ? "thanks" : "checkout");
  const [dir, setDir] = useState(0); // which way the tabs slide
  const viewRef = useRef(view);
  viewRef.current = view;
  const setViewState = useCallback((v: View) => {
    const a = TABS.indexOf(viewRef.current), b = TABS.indexOf(v);
    setDir(a < 0 || b < 0 ? 1 : Math.sign(b - a));
    setViewRaw(v);
  }, []);
  // the photo → cartoon slider plays for a sheet just made, or one opened from the library
  const [, setRevealFor] = useState<number | string | null>(null);
  const [qty, setQty] = useState(1);
  // a first visit from the website starts straight on the countdown (no flash of an empty page)
  const [making, setMaking] = useState<Making | null>(() => (p.start && !p.sheets.length && !p.party.length ? { label: "MeSticker", preview: p.linkPhoto, phase: "hero", sheet: null } : null));
  const [fresh, setFresh] = useState<number | null>(null); // the sheet just made: the big reveal plays for it
  const [error, setError] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<null | "contact" | "photo" | "zoom" | "video" | "limit" | "profile">(null);
  const [pay, setPay] = useState<Pay | null>(null);
  const [buying, setBuying] = useState(false);
  const pending = useRef<MakeOpts | null>(null);
  const lastMake = useRef<MakeOpts | null>(null);
  const titleRef = useRef(name);
  titleRef.current = name;
  const accountRef = useRef(account);
  accountRef.current = account;
  // checkout waits for their name and email (the reveal and the sheet never do)
  const [needInfo, setNeedInfo] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);

  // views live in the browser history, so the phone's back button works too
  const setView = useCallback((v: View) => {
    if (v === viewRef.current) return;
    setError(null);
    setViewState(v);
    window.scrollTo({ top: 0 });
    window.history.pushState({ v }, "");
  }, [setViewState]);
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const v = (e.state as { v?: View } | null)?.v;
      setViewState(v && (TABS.includes(v) || v === "thanks") ? v : "checkout");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [setViewState]);

  const building = making && making.phase !== "hero" && making.sheet ? making.sheet : null;
  const cur = current?.kind === "sheet" ? sheets.find((s) => s.id === current.id) ?? null : null;
  const curParty = current?.kind === "party" ? p.party.find((x) => x.orderId === current.orderId) ?? null : null;
  const shown = building ?? cur; // the sheet on screen: the one being drawn, else the chosen one
  const image = building ? null : cur?.sheetUrl ?? curParty?.url ?? null;
  const activePhoto = shown?.photoUrl ?? p.linkPhoto;
  const freeGift = !!p.gift?.free && cur?.id === p.gift.sheetId;
  const price = Math.max(0, sheetTotal(qty) - (freeGift ? 1000 : 0));
  const madeAny = sheets.some((s) => s.look !== "gift");
  // the tab bar shows once they have something to look at
  const hasStuff = finished.length > 0 || p.party.length > 0 || !!making;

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
        const r = await post<Finished>("/api/me/finish", { k: p.k, sheet: s.id, title });
        if (!r.sheetUrl) throw new Error("A few stickers are still drawing. Give it a minute and open the page again.");
        const done = { ...s, sheetUrl: r.sheetUrl, title: r.title ?? title, standard: true, layers: r.layers ?? null };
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
      setViewState("checkout");
      window.scrollTo({ top: 0 });
      setMaking({ label: o.label ?? "Your sheet", preview: o.preview ?? null, phase: "hero", sheet: null });
      try {
        const r0 = await post<{ sheet: Omit<HomeSheet, "standard" | "layers">; left: number }>("/api/me/make", { k: p.k, ...o, label: undefined, preview: undefined, title: first(titleRef.current) || undefined });
        const r = { ...r0, sheet: { ...r0.sheet, standard: true, layers: null } as HomeSheet };
        setLeft(r.left);
        if (o.photo) setPhotos((all) => [r.sheet.photoUrl, ...all.filter((x) => x !== r.sheet.photoUrl)]);
        // keep the countdown going until the cartoon (and photo) are actually loaded, so the reveal is instant
        await Promise.all([r.sheet.hero, r.sheet.photoUrl].map((u) => (u ? preload(u) : null)));
        upsert(r.sheet);
        setFresh(r.sheet.id);
        await fill(r.sheet);
      } catch (e) {
        const err = e as Error & { needAccount?: boolean; limit?: boolean };
        if (err.needAccount || err.limit) setMaking(null);
        if (err.needAccount) {
          pending.current = o;
          setAccount(false);
          return setOverlay("contact");
        }
        if (err.limit) return setOverlay("limit");
        // never jump back silently: stay on the making screen with what went wrong and a Try again
        lastMake.current = o;
        setMaking((m) => ({ label: m?.label ?? o.label ?? "Your sheet", preview: m?.preview ?? o.preview ?? null, phase: "error", sheet: null, error: err.message || "Something hiccuped. Try again?" }));
      }
    },
    [left, madeAny, account, p.k, upsert, fill, setViewState]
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
  const changeQty = (n: number) => {
    setQty(Math.max(1, Math.min(MAX_SHEETS, n)));
    setPay(null); // the amount changed: Buy again makes a fresh checkout
  };

  const buy = async (skipInfo = false) => {
    if (!image) return;
    if (!skipInfo && (!accountRef.current || !first(titleRef.current))) {
      return setNeedInfo(true);
    }
    setBuying(true);
    setError(null);
    try {
      // their name goes on the sheet before they pay for it
      const t = first(titleRef.current);
      if (cur?.theme && cur.look !== "gift" && t && cur.title !== t) {
        const r = await post<Finished>("/api/me/finish", { k: p.k, sheet: cur.id, title: t });
        if (r.sheetUrl) upsert({ ...cur, sheetUrl: r.sheetUrl, title: r.title ?? t, layers: r.layers ?? cur.layers });
      }
      const cart = cur ? [{ sheet: cur.id, qty }] : [{ party: curParty!.orderId, qty }];
      const r = await post<Pay & { checkout?: boolean }>("/api/me/pay", { k: p.k, cart });
      if (r.checkout) {
        // a gift's free sheet: Stripe Checkout applies its code
        const c = await post<{ url: string }>("/api/me/order", { k: p.k, cart });
        window.location.href = c.url;
        return;
      }
      setPay(r);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBuying(false);
    }
  };

  const onContactSaved = (nm: string | null) => {
    setAccount(true);
    accountRef.current = true;
    if (nm) {
      setName(nm);
      titleRef.current = nm;
    }

    setOverlay(null);
    const next = pending.current;
    pending.current = null;
    if (next) setTimeout(() => make(next), 0);
  };

  // a new title after the sheet is laid out: lay it out again with the name on it
  const retitle = async (nm: string) => {
    const t = first(nm);
    if (!t || !cur?.sheetUrl || cur.title === t || !cur.theme || cur.look === "gift" || building) return;
    try {
      const r = await post<Finished>("/api/me/finish", { k: p.k, sheet: cur.id, title: t });
      if (r.sheetUrl) upsert({ ...cur, sheetUrl: r.sheetUrl, title: r.title ?? t, layers: r.layers ?? cur.layers });
    } catch {}
  };

  // older sheets (and hand-made ones without a trim) move onto the standard template, one at a time
  const upgrading = useRef(false);
  const tried = useRef(new Set<number>());
  useEffect(() => {
    if (upgrading.current) return;
    const todo = sheets.filter((s) => s.sheetUrl && !s.standard && s.poses.every(Boolean) && !tried.current.has(s.id));
    todo.forEach((s) => tried.current.add(s.id));
    if (!todo.length) return;
    upgrading.current = true;
    (async () => {
      for (const s of todo) {
        try {
          const r = await post<Finished>("/api/me/finish", { k: p.k, sheet: s.id, title: first(titleRef.current) || null });
          if (r.sheetUrl) setSheets((all) => all.map((x) => (x.id === s.id ? { ...x, sheetUrl: r.sheetUrl, title: r.title ?? x.title, theme: r.theme ?? x.theme, standard: true, layers: r.layers ?? null } : x)));
        } catch {}
      }
      upgrading.current = false;
    })();
  }, [sheets, p.k]);

  // Library: rename or delete a sheet
  const renameSheet = async (id: number, label: string) => {
    const r = await post<{ label: string }>("/api/me/sheet/edit", { k: p.k, sheet: id, label });
    setSheets((all) => all.map((x) => (x.id === id ? { ...x, label: r.label } : x)));
  };
  const removeSheet = async (id: number) => {
    await post("/api/me/sheet/edit", { k: p.k, sheet: id, remove: true });
    const rest = sheets.filter((x) => x.id !== id);
    setSheets(rest);
    if (current?.kind === "sheet" && current.id === id) {
      const next = rest.find((x) => x.sheetUrl);
      setCurrent(next ? { kind: "sheet", id: next.id } : p.party[0] ? { kind: "party", orderId: p.party[0].orderId } : null);
      setPay(null);
    }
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
          accountRef.current = true;
          if (nm) {
            setName(nm);
            titleRef.current = nm;
          }
        }}
        onRetry={lastMake.current ? () => { const o = lastMake.current!; lastMake.current = null; make(o); } : undefined}
        onBack={() => { setMaking(null); setError(null); if (lastMake.current) { lastMake.current = null; setView("create"); } }}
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
      {overlay === "contact" && (
        <Panel onClose={() => { pending.current = null; setOverlay(null); }} title="Save your stickers">
          <p className="mb-1 text-[15px] text-[#4A4560]">Add your {PHONE ? "number" : "email"} to keep everything you make and try more styles.</p>
          <ContactForm k={p.k} name={name} setName={setName} onSaved={onContactSaved} cta="Save and keep going" />
        </Panel>
      )}
      {overlay === "profile" && (
        <Panel onClose={() => setOverlay(null)} title="Your profile">
          {account ? (
            <div className="space-y-1 text-[15px]">
              <p><span className="text-[#6B6580]">Name</span> <b className="ml-1">{name || "—"}</b></p>
              <p className="truncate"><span className="text-[#6B6580]">{PHONE ? "Phone" : "Email"}</span> <b className="ml-1">{p.email ?? "saved"}</b></p>
              <p className="pt-1 text-[13px] text-[#6B6580]">{left} free {left === 1 ? "sheet" : "sheets"} left · every order unlocks 5 more</p>
            </div>
          ) : (
            <>
              <p className="text-[15px] text-[#4A4560]">Add your {PHONE ? "number" : "email"} so you never lose your stickers.</p>
              <ContactForm k={p.k} name={name} setName={setName} onSaved={(nm) => onContactSaved(nm)} cta="Save my stickers" />
            </>
          )}
          <Link href="/" className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 border-[#E2DCEB] bg-white text-[15px] font-bold">
            <LogOut size={17} /> Log out
          </Link>
        </Panel>
      )}
      {overlay === "limit" && (
        <Panel onClose={() => setOverlay(null)} title="You've used your free sheets">
          <p className="text-[15px] text-[#4A4560]">Order a sheet and you unlock 5 more styles to try. Everything you made is saved under My stickers.</p>
          <button onClick={() => { setOverlay(null); setView("checkout"); }} disabled={!image} className="mt-4 h-12 w-full rounded-2xl bg-[#C2185B] font-bold text-white disabled:opacity-60">
            Order this sheet
          </button>
        </Panel>
      )}
    </AnimatePresence>
  );

  return (
    <div className="min-h-[100svh] overflow-x-hidden bg-[#FFF7EC] text-[#1E1B2E]">
      <TopBar onProfile={() => setOverlay("profile")} />

      <AnimatePresence mode="popLayout" initial={false} custom={dir}>
        <motion.div
          key={view}
          custom={dir}
          variants={SLIDE}
          initial="enter"
          animate="center"
          exit="exit"
          transition={{ type: "spring", stiffness: 320, damping: 34, mass: 0.9 }}
          className="w-full"
        >
          {view === "library" && (
            <Library
              sheets={finished}
              party={p.party}
              left={left}
              account={account}
              onOpen={(c) => {
                setCurrent(c);
                setQty(1);
                setPay(null);
                setFresh(null);
                setRevealFor(c?.kind === "sheet" ? c.id : c?.kind === "party" ? c.orderId : null);
                setView("checkout");
              }}
              onNew={() => setView("create")}
              onAccount={() => setOverlay("contact")}
              onRename={renameSheet}
              onRemove={removeSheet}
            />
          )}

          {view === "create" && (
            <Create
              left={left}
              sheets={sheets}
              busy={!!making}
              onShot={(data, o) => make({ ...o, photo: data, preview: data })}
            />
          )}

          {view === "thanks" && (
            <Thanks
              k={p.k}
              image={image}
              instagram={p.instagram}
              onMore={() => setView("create")}
            />
          )}

          {view === "checkout" && (
        <main className="mx-auto max-w-md px-4 pb-[calc(230px+env(safe-area-inset-bottom))]">
          {p.gift?.from && cur?.id === p.gift.sheetId && !building && (
            <p className="mb-2 flex items-center justify-center gap-1.5 text-[13px] font-semibold text-[#6B6580]">
              <Gift size={14} className="text-[#C2185B]" /> Made for you by {p.gift.from}{freeGift ? " · your first sheet is free" : ""}
            </p>
          )}

          {/* top: their photo ↔ their cartoon (or just the big cartoon when there's no real photo) */}
          {shown?.hero && (activePhoto && activePhoto !== shown.hero ? (
            <RevealCard key={`${shown.id}-${shown.hero}`} photo={activePhoto} hero={shown.hero} big={shown.id === fresh} name={first(name)} onPlayed={revealed} />
          ) : (
            <BigCartoon key={`c${shown.id}`} src={shown.hero} />
          ))}
          {!shown && curParty?.hero && (curParty.photo && curParty.photo !== curParty.hero ? (
            <RevealCard key={curParty.orderId} photo={curParty.photo} hero={curParty.hero} big={false} name={first(name)} onPlayed={revealed} />
          ) : (
            <BigCartoon key={`p${curParty.orderId}`} src={curParty.hero} />
          ))}

          {/* the whole sheet below it */}
          <section ref={sheetRef} className="scroll-mt-[64px] pt-4" aria-label="Your sticker sheet">
            {building ? (
              <SheetBuilding sheet={building} name={first(name)} phase={making!.phase} error={making!.error} onRetry={() => fill(building)} />
            ) : image ? (
              <div className="relative mx-auto w-full max-w-[360px]">
                <button onClick={() => setOverlay("zoom")} className="block w-full" aria-label="See the sheet bigger">
                  <LiveSheet key={image} image={image} layers={cur?.layers ?? null} />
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
                <button onClick={() => setView("create")} className="h-12 rounded-2xl bg-[#C2185B] px-6 font-bold text-white">Take a selfie</button>
              </div>
            )}
          </section>
        </main>
          )}
        </motion.div>
      </AnimatePresence>

      {/* the order bar: always there on Checkout, just above the tabs */}
      {view === "checkout" && (image || building) && (
        <section aria-label="Order" className="fixed inset-x-0 bottom-[calc(76px+max(14px,env(safe-area-inset-bottom)))] z-30 px-4">
          <div className="mx-auto max-w-[360px] rounded-[24px] bg-white p-3 shadow-[0_10px_34px_rgba(30,27,46,0.22)] ring-1 ring-black/[0.05]">
            <div className="flex items-center gap-2.5">
              <Stepper value={qty} onChange={changeQty} />
              <div className="min-w-0 flex-1 leading-tight">
                <div className={cn(FREDOKA, "text-[24px] font-bold")}>{freeGift && qty === 1 ? "Free" : dollars(price)}</div>
                <div className="truncate text-[11px] font-semibold text-[#2E7D4F]">
                  {qty === 1 ? `2 for ${dollars(sheetTotal(2))}` : qty === 2 ? `3 for ${dollars(sheetTotal(3))}` : `You save ${dollars(qty * 1000 - sheetTotal(qty))}`}
                </div>
              </div>
              <button
                onClick={() => buy()}
                disabled={buying || !image}
                className="flex h-[50px] shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-[#C2185B] px-4 text-[16px] font-bold text-white shadow-[0_8px_20px_rgba(194,24,91,0.35)] active:scale-[0.99] disabled:opacity-60 disabled:shadow-none"
              >
                {buying ? <LoaderCircle className="animate-spin" size={18} /> : <ShoppingBag size={18} />}
                {!image ? "Finishing…" : freeGift && qty === 1 ? "Get it free" : "Order"}
              </button>
            </div>
            {error && !needInfo && !pay && <p className="mt-2 rounded-xl bg-[#FDE8EF] px-3 py-1.5 text-center text-[12px] font-semibold text-[#A3124B]">{error}</p>}
          </div>
        </section>
      )}
      <AnimatePresence>
        {(needInfo || pay) && (
          <Panel onClose={() => { setNeedInfo(false); setPay(null); }} title={pay ? (qty === 1 ? "Pay for your sheet" : `Pay for ${qty} sheets`) : "Who's it for?"}>
            {!pay && needInfo && (
              <>
                <p className="text-[14px] text-[#4A4560]">Your name goes on top of the sheet{account ? "." : ", and we'll email your order updates."}</p>
                {account ? (
                  <NameOnly name={name} setName={setName} onDone={(nm) => { titleRef.current = nm; setName(nm); setNeedInfo(false); buy(true); }} />
                ) : (
                  <ContactForm k={p.k} name={name} setName={setName} cta="Continue to payment" onSaved={(nm) => { onContactSaved(nm); setNeedInfo(false); buy(true); }} />
                )}
              </>
            )}
            {pay && <SheetCheckout k={p.k} {...pay} email={p.email} name={name} preview={image} onPaid={() => { setPay(null); setView("thanks"); }} />}
            {error && <p className="mt-2 rounded-xl bg-[#FDE8EF] px-3 py-2 text-center text-[13px] font-semibold text-[#A3124B]">{error}</p>}
          </Panel>
        )}
      </AnimatePresence>
      {hasStuff && <TabBar view={view} onTab={setView} />}
      {overlays}
      <NameWatcher name={name} onSettled={retitle} />
    </div>
  );
}

// ---------------------------------------------------------------- top bar

function TopBar({ onProfile }: { onProfile: () => void }) {
  return (
    <header className="sticky top-0 z-30 border-b border-black/[0.04] bg-[#FFF7EC]/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-md items-center justify-between px-4">
        <Link href="/" className={cn(FREDOKA, "text-[23px] font-bold tracking-tight text-[#C2185B]")}>mesticker</Link>
        <button onClick={onProfile} className="flex h-10 items-center gap-1.5 rounded-full bg-white px-3.5 text-[14px] font-bold shadow-sm ring-1 ring-black/5" aria-label="Your profile">
          <User size={17} /> Profile
        </button>
      </div>
    </header>
  );
}

/** Tabs slide in from the side they're on. */
const SLIDE = {
  enter: (d: number) => ({ x: d === 0 ? 0 : `${d * 100}%`, opacity: d === 0 ? 0 : 1 }),
  center: { x: 0, opacity: 1 },
  exit: (d: number) => ({ x: d === 0 ? 0 : `${-d * 100}%`, opacity: d === 0 ? 0 : 1 }),
};

const TAB_ITEMS: { v: View; label: string; Icon: LucideIcon }[] = [
  { v: "checkout", label: "Checkout", Icon: ShoppingBag },
  { v: "create", label: "Create", Icon: Camera },
  { v: "library", label: "Library", Icon: LibraryIcon },
];

function TabBar({ view, onTab }: { view: View; onTab: (v: View) => void }) {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 px-4 pb-[max(14px,env(safe-area-inset-bottom))]" aria-label="Sections">
      <div className="mx-auto flex max-w-[360px] rounded-full bg-[#1E1B2E]/95 p-1.5 shadow-[0_12px_32px_rgba(30,27,46,0.35)] backdrop-blur-md">
        {TAB_ITEMS.map(({ v, label, Icon }) => {
          const on = view === v;
          return (
            <button key={v} onClick={() => onTab(v)} aria-current={on ? "page" : undefined} className="relative flex h-12 flex-1 items-center justify-center gap-1.5 rounded-full text-[14px] font-bold">
              {on && <motion.span layoutId="tab-pill" className="absolute inset-0 rounded-full bg-white" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
              <span className={cn("relative flex items-center gap-1.5", on ? "text-[#1E1B2E]" : "text-white/75")}>
                <Icon size={18} strokeWidth={2.3} /> {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

// ---------------------------------------------------------------- the countdown while we draw them

const LINES = ["Sketching your smile…", "Finding your best angle…", "Mixing the colors…", "Adding the sparkle…", "Drawing you twelve ways…", "Almost time for the big reveal…"];

function Waiting({ k, making, account, name, setName, onSaved, onBack, onRetry }: {
  k: string; making: Making; account: boolean; name: string; setName: (s: string) => void; onSaved: (name: string | null) => void; onBack: () => void; onRetry?: () => void;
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
            {onRetry && <button onClick={onRetry} className="mt-3 h-12 w-full rounded-2xl bg-[#C2185B] font-bold text-white">Try again</button>}
            <button onClick={onBack} className={cn("mt-2.5 h-12 w-full rounded-2xl font-bold", onRetry ? "border-2 border-[#E2DCEB] bg-white text-[#1E1B2E]" : "bg-[#C2185B] text-white")}>Back</button>
          </div>
        ) : !account && !saved ? (
          <section className="mt-5 rounded-[26px] bg-white/95 p-4 shadow-[0_10px_30px_rgba(30,27,46,0.08)]">
            <h2 className={cn(FREDOKA, "text-[19px] font-semibold")}>Add your name to put it on your sheet</h2>
            <p className="text-[13px] text-[#6B6580]">And your email so we can save your stickers and send your order.</p>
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

/** No real photo to compare with: just their big cartoon. */
function BigCartoon({ src }: { src: string }) {
  return (
    <section className="pt-3" aria-label="Your cartoon">
      <motion.div initial={{ scale: 0.94, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 200, damping: 18 }} className="mx-auto aspect-square w-full max-w-[360px] overflow-hidden rounded-[28px] border-[5px] border-white bg-white shadow-[0_14px_40px_rgba(30,27,46,0.18)]">
        <img src={src} alt="Your cartoon" className="h-full w-full object-contain p-3" />
      </motion.div>
    </section>
  );
}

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
          <ImageRevealSlider beforeSrc={photo} afterSrc={hero} altBefore="Photo" altAfter="Cartoon" height={side} sweep={big} onLoaded={big ? onPlayed : undefined} noHint={!big} initial={big ? 1 : 55} afterBg="#FFFFFF" className="!rounded-[28px] border-[5px] border-white shadow-[0_14px_40px_rgba(30,27,46,0.18)]" />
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

/**
 * The finished sheet with a little life in it: when we have it piece by piece, each sticker bobs
 * and sways gently on the white sheet inside its trim (like the party reveal); otherwise the
 * sheet picture floats softly.
 */
function LiveSheet({ image, layers }: { image: string; layers: SheetLayers | null }) {
  const W = SHEET_W / DPI, H = SHEET_H / DPI;
  const shell = "relative aspect-[1170/2010] w-full overflow-hidden rounded-[22px] bg-white shadow-[0_14px_40px_rgba(30,27,46,0.18)]";
  if (!layers)
    return (
      <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1, y: [0, -4, 0], rotate: [0, 0.4, 0] }} transition={{ opacity: { duration: 0.5 }, scale: { duration: 0.5 }, y: { duration: 3.4, repeat: Infinity, ease: "easeInOut" }, rotate: { duration: 4.2, repeat: Infinity, ease: "easeInOut" } }} className={shell}>
        <img src={image} alt="Your sticker sheet" className="h-full w-full object-contain" />
      </motion.div>
    );
  return (
    <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.5 }} className={shell} role="img" aria-label="Your sticker sheet">
      {layers.pieces.map((it, k) => {
        const still = it.brand;
        return (
          <motion.img
            key={k}
            src={it.url}
            alt=""
            className="absolute object-contain"
            style={{ left: `${(it.x / W) * 100}%`, top: `${(it.y / H) * 100}%`, width: `${(it.w / W) * 100}%`, height: `${(it.h / H) * 100}%` }}
            initial={{ scale: 0.6, opacity: 0 }}
            animate={still ? { scale: 1, opacity: 1 } : { scale: 1, opacity: 1, y: [0, -3, 0], rotate: [k % 2 ? -1.8 : 1.8, k % 2 ? 1.8 : -1.8, k % 2 ? -1.8 : 1.8] }}
            transition={{
              scale: { type: "spring", stiffness: 220, damping: 14, delay: 0.04 * k },
              opacity: { duration: 0.3, delay: 0.04 * k },
              y: { duration: 2.6 + (k % 4) * 0.4, repeat: Infinity, ease: "easeInOut", delay: (k % 5) * 0.3 },
              rotate: { duration: 2.6 + (k % 4) * 0.4, repeat: Infinity, ease: "easeInOut", delay: (k % 5) * 0.3 },
            }}
          />
        );
      })}
      <img src={layers.frame} alt="" className="pointer-events-none absolute inset-0 h-full w-full" />
    </motion.div>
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
    <main className="relative mx-auto max-w-md overflow-hidden px-4 pb-[calc(110px+env(safe-area-inset-bottom))]">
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

function Tile({ label, img, art, active, disabled, onClick }: { label: string; img: string | null; art?: { bg: string; fg: string; Icon: LucideIcon }; active: boolean; disabled?: boolean; onClick: () => void }) {
  const Icon = art?.Icon ?? Sparkles;
  return (
    <button onClick={onClick} disabled={disabled} className="flex w-[76px] shrink-0 flex-col items-center gap-1 disabled:opacity-50" aria-pressed={active}>
      <span className={cn("flex h-[76px] w-[76px] items-center justify-center overflow-hidden rounded-2xl bg-white ring-2", active ? "ring-[3px] ring-[#C2185B]" : "ring-[#E2DCEB]")} style={!img && art ? { background: art.bg } : undefined}>
        {img ? <img src={img} alt="" className="h-full w-full object-contain" /> : <Icon style={{ color: art?.fg ?? "#C2185B" }} size={30} strokeWidth={2.2} />}
      </span>
      <span className="line-clamp-2 text-center text-[11px] font-bold leading-tight">{label}</span>
    </button>
  );
}

/** Just the name (they already saved their email). */
function NameOnly({ name, setName, onDone }: { name: string; setName: (s: string) => void; onDone: (name: string) => void }) {
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) onDone(name.trim()); }} className="mt-3 space-y-2.5">
      <label className="block text-[13px] font-bold">
        First name
        <input className="mt-1 h-12 w-full rounded-xl border-2 border-[#E2DCEB] bg-white px-3 text-[16px] outline-none focus:border-[#C2185B]" autoComplete="given-name" placeholder="Your name" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
      </label>
      <button disabled={!name.trim()} className="h-12 w-full rounded-2xl bg-[#C2185B] font-bold text-white disabled:opacity-50">Continue to payment</button>
    </form>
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
      <button disabled={busy || !contact.trim() || !name.trim()} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#C2185B] font-bold text-white disabled:opacity-50">
        {busy && <LoaderCircle className="animate-spin" size={18} />} {cta}
      </button>
    </form>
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

/** Library: one card per sheet (the big cartoon, the sheet beside it); tap to open it, ⋯ to rename or delete. */
function Library({ sheets, party, left, account, onOpen, onNew, onAccount, onRename, onRemove }: {
  sheets: HomeSheet[]; party: PartySheetCard[]; left: number; account: boolean;
  onOpen: (c: Current) => void; onNew: () => void; onAccount: () => void;
  onRename: (id: number, label: string) => Promise<void>; onRemove: (id: number) => Promise<void>;
}) {
  const [editing, setEditing] = useState<HomeSheet | null>(null);
  const cards = [
    ...sheets.map((s) => ({ key: `s${s.id}`, c: { kind: "sheet" as const, id: s.id }, photo: s.hero || s.sheetUrl!, label: sheetName(s), sheet: s.sheetUrl, own: s })),
    ...party.map((x) => ({ key: `p${x.orderId}`, c: { kind: "party" as const, orderId: x.orderId }, photo: x.hero || x.url, label: x.event, sheet: x.url, own: null })),
  ];
  return (
    <main className="mx-auto max-w-md px-4 pb-[calc(110px+env(safe-area-inset-bottom))]">
      <h1 className={cn(FREDOKA, "pt-3 text-[30px] font-bold")}>Library</h1>
      <p className="text-[14px] text-[#6B6580]">Everything you&apos;ve turned into stickers. Tap one to see it and order the sheet.</p>
      {!account && (
        <button onClick={onAccount} className="mt-4 w-full rounded-2xl bg-[#1E1B2E] p-3.5 text-left text-white">
          <span className="block font-bold">Save your stickers</span>
          <span className="text-[13px] opacity-80">Add your {PHONE ? "number" : "email"} so you never lose them</span>
        </button>
      )}
      <div className="mt-4 grid grid-cols-2 gap-3">
        {cards.map((x, i) => (
          <motion.div
            key={x.key}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: Math.min(i, 10) * 0.03 }}
            className="relative overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5"
          >
            <button onClick={() => onOpen(x.c)} className="block w-full text-left active:scale-[0.98]">
              <img src={x.photo} alt="" className="aspect-[4/5] w-full bg-white object-contain p-2" />
              {x.sheet && <img src={x.sheet} alt="" className="absolute bottom-9 right-2 w-[30%] rotate-3 rounded-md bg-white shadow-md ring-2 ring-white" />}
              <span className={cn("block truncate py-2 pl-2.5 text-[13px] font-bold", x.own ? "pr-9" : "pr-2.5")}>{x.label}</span>
            </button>
            {x.own && (
              <button onClick={() => setEditing(x.own)} aria-label={`Rename or delete ${x.label}`} className="absolute bottom-1 right-1 flex h-8 w-8 items-center justify-center rounded-full text-[#6B6580] active:bg-[#F4F2F7]">
                <MoreHorizontal size={18} />
              </button>
            )}
          </motion.div>
        ))}
        <button onClick={onNew} className="flex aspect-[4/5] flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-[#C9BFD8] text-[14px] font-bold text-[#6B6580]">
          <Camera size={26} /> New photo
        </button>
      </div>
      <p className="mt-6 text-center text-[13px] font-semibold text-[#6B6580]">{left} free {left === 1 ? "sheet" : "sheets"} left · every order unlocks 5 more</p>
      <AnimatePresence>
        {editing && <EditSheet sheet={editing} onClose={() => setEditing(null)} onRename={onRename} onRemove={onRemove} />}
      </AnimatePresence>
    </main>
  );
}

/** Rename a sheet, or delete it (asks once more, right there in the panel). */
function EditSheet({ sheet, onClose, onRename, onRemove }: { sheet: HomeSheet; onClose: () => void; onRename: (id: number, label: string) => Promise<void>; onRemove: (id: number) => Promise<void> }) {
  const [label, setLabel] = useState(sheetName(sheet));
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Panel onClose={onClose} title="Edit sheet">
      <form onSubmit={(e) => { e.preventDefault(); if (label.trim()) run(() => onRename(sheet.id, label.trim())); }} className="space-y-2.5">
        <label className="block text-[13px] font-bold">
          Name
          <input className="mt-1 h-12 w-full rounded-xl border-2 border-[#E2DCEB] bg-white px-3 text-[16px] outline-none focus:border-[#C2185B]" value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} placeholder="Name this sheet" />
        </label>
        <button disabled={busy || !label.trim()} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#C2185B] font-bold text-white disabled:opacity-50">
          <PenLine size={17} /> Save name
        </button>
      </form>
      <button
        onClick={() => (sure ? run(() => onRemove(sheet.id)) : setSure(true))}
        disabled={busy}
        className={cn("mt-2.5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 font-bold disabled:opacity-50", sure ? "border-[#A3124B] bg-[#A3124B] text-white" : "border-[#E2DCEB] bg-white text-[#A3124B]")}
      >
        <Trash2 size={17} /> {sure ? "Tap again to delete it" : "Delete this sheet"}
      </button>
      {err && <p className="mt-2 text-[13px] font-semibold text-[#A3124B]">{err}</p>}
    </Panel>
  );
}

type Pick = { id: string; label: string; img: string | null };
const OWN = "own";

/**
 * Create: the camera looking at them, the styles below (MeSticker, Chibi, Simpsons, 1970s, or type
 * your own); nothing is drawn until they tap the shutter (3-2-1, flash).
 */
function Create({ left, sheets, busy, onShot }: {
  left: number; sheets: HomeSheet[]; busy: boolean;
  onShot: (data: string, o: { style?: string; idea?: string; label: string }) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [camErr, setCamErr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const [flash, setFlash] = useState(false);
  const [idea, setIdea] = useState("");
  const picks: Pick[] = STICKER_STYLES.map((t) => {
    const own = sheets.find((s) => s.look === t.id && s.hero)?.hero ?? null;
    return { id: t.id, label: t.name, img: own ?? `/styles/preview-${t.id}.webp` };
  });
  const [sel, setSel] = useState(picks[0].id);
  const typing = sel === OWN;
  const chosenLabel = typing ? idea.trim() || "Your own style" : picks.find((x) => x.id === sel)?.label ?? picks[0].label;
  const opts = (): { style?: string; idea?: string; label: string } => (typing ? { idea: idea.trim(), label: idea.trim().slice(0, 40) } : { style: sel, label: chosenLabel });
  const needIdea = typing && !idea.trim();

  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;
    const md = navigator.mediaDevices;
    if (!md?.getUserMedia) {
      setCamErr("This browser can't open the camera. Upload a photo instead.");
      return;
    }
    md.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false })
      .then((st) => {
        if (cancelled) return st.getTracks().forEach((t) => t.stop());
        stream = st;
        const v = videoRef.current;
        if (v) {
          v.srcObject = st;
          v.play().catch(() => {});
        }
      })
      .catch((e: DOMException) => setCamErr(e?.name === "NotAllowedError" ? "Camera is blocked. Allow it in your browser, or upload a photo." : "The camera didn't start. Upload a photo instead."));
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const capture = () => {
    const v = videoRef.current;
    if (!v?.videoWidth) return;
    // a 4:5 crop from the middle, mirrored like the preview
    const ar = 4 / 5;
    let w = v.videoWidth, h = v.videoHeight;
    if (w / h > ar) w = Math.round(h * ar);
    else h = Math.round(w / ar);
    const scale = Math.min(1, 1280 / h);
    const c = document.createElement("canvas");
    c.width = Math.round(w * scale);
    c.height = Math.round(h * scale);
    const ctx = c.getContext("2d")!;
    ctx.translate(c.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, 0, 0, c.width, c.height);
    onShot(c.toDataURL("image/jpeg", 0.9), opts());
  };
  const shoot = () => {
    if (count !== null || busy || !ready || needIdea) return;
    let n = 3;
    setCount(n);
    const id = setInterval(() => {
      n -= 1;
      if (n > 0) return setCount(n);
      clearInterval(id);
      setCount(null);
      setFlash(true);
      capture();
      setTimeout(() => setFlash(false), 450);
    }, 1000);
  };
  const upload = async (f: File | undefined) => {
    if (!f) return;
    try {
      onShot(await shrink(f), opts());
    } catch (e) {
      setCamErr((e as Error).message);
    }
  };

  return (
    <main className="mx-auto max-w-md px-4 pb-[calc(110px+env(safe-area-inset-bottom))] pt-2">
      <div className="relative mx-auto aspect-[4/5] max-h-[calc(100svh-360px)] w-auto max-w-full overflow-hidden rounded-[28px] bg-[#1E1B2E] shadow-[0_14px_40px_rgba(30,27,46,0.22)]">
        {!camErr && <video ref={videoRef} playsInline muted autoPlay onLoadedData={() => setReady(true)} className="h-full w-full -scale-x-100 object-cover" />}
        {camErr && (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-white">
            <Camera size={34} className="opacity-70" />
            <p className="text-[15px]">{camErr}</p>
            <button onClick={() => fileRef.current?.click()} disabled={needIdea} className="h-11 rounded-2xl bg-white px-5 font-bold text-[#1E1B2E] disabled:opacity-60">Upload a photo</button>
          </div>
        )}
        {!camErr && !ready && <div className="absolute inset-0 flex items-center justify-center text-white/80"><LoaderCircle className="animate-spin" size={30} /></div>}
        <AnimatePresence>
          {count !== null && (
            <motion.div key={count} initial={{ scale: 1.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }} className={cn(FREDOKA, "absolute inset-0 flex items-center justify-center text-[120px] font-bold text-white [text-shadow:0_6px_30px_rgba(0,0,0,0.45)]")}>
              {count}
            </motion.div>
          )}
        </AnimatePresence>
        {flash && <motion.div initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ duration: 0.45 }} className="absolute inset-0 bg-white" />}
        <span className="absolute left-3 top-3 max-w-[80%] truncate rounded-full bg-black/45 px-3 py-1 text-[12px] font-bold text-white backdrop-blur">{chosenLabel}</span>
      </div>

      <div className="mt-3 flex items-center justify-center gap-6">
        <button onClick={() => fileRef.current?.click()} disabled={busy || needIdea} className="flex h-12 w-12 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-black/5 disabled:opacity-50" aria-label="Upload a photo">
          <Upload size={20} />
        </button>
        <button onClick={shoot} disabled={busy || !ready || count !== null || left <= 0 || needIdea} className="flex h-[74px] w-[74px] items-center justify-center rounded-full bg-white p-1.5 shadow-[0_8px_24px_rgba(194,24,91,0.35)] ring-4 ring-[#C2185B] disabled:opacity-50" aria-label="Take the photo">
          <span className="h-full w-full rounded-full bg-[#C2185B]" />
        </button>
        <span className="h-12 w-12" aria-hidden="true" />
      </div>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />

      <div className="mt-4 flex items-baseline justify-between">
        <h2 className={cn(FREDOKA, "text-[18px] font-semibold")}>Pick a style</h2>
        <span className="text-[12px] font-semibold text-[#6B6580]">{left} free {left === 1 ? "sheet" : "sheets"} left</span>
      </div>
      <div className="-mx-4 mt-2 flex gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {picks.map((x) => (
          <Tile key={x.id} label={x.label} img={x.img} art={TILE_ART[x.id]} active={sel === x.id} onClick={() => setSel(x.id)} />
        ))}
        <button onClick={() => setSel(OWN)} className="flex w-[76px] shrink-0 flex-col items-center gap-1" aria-pressed={typing}>
          <span className={cn("flex h-[76px] w-[76px] items-center justify-center rounded-2xl border-2 border-dashed bg-[#FDE8EF] text-[#C2185B]", typing ? "border-[#C2185B] ring-[3px] ring-[#C2185B]" : "border-[#E7A9C1]")}>
            <PenLine size={28} />
          </span>
          <span className="text-center text-[11px] font-bold leading-tight">Choose your own</span>
        </button>
      </div>
      <AnimatePresence initial={false}>
        {typing && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <label className="mt-3 block text-[13px] font-bold">
              Type the style you want
              <input
                autoFocus
                className="mt-1 h-12 w-full rounded-xl border-2 border-[#E2DCEB] bg-white px-3 text-[16px] outline-none focus:border-[#C2185B]"
                value={idea}
                maxLength={120}
                onChange={(e) => setIdea(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                enterKeyHint="done"
                placeholder={`e.g. ${OWN_IDEAS[0]}`}
              />
            </label>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {OWN_IDEAS.map((t) => (
                <button key={t} onClick={() => setIdea(t)} className="rounded-full bg-white px-3 py-1.5 text-[12px] font-bold text-[#4A4560] ring-1 ring-black/10">{t}</button>
              ))}
            </div>
            <p className="mt-2 text-[12px] text-[#6B6580]">Then snap your photo. We&apos;ll draw a whole sheet of you in that style.</p>
          </motion.div>
        )}
      </AnimatePresence>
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
