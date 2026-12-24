"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useDragControls } from "framer-motion";
import { ArrowUp, Camera, Check, Copy, MessageCircle, Send, ChevronLeft, ChevronRight, Gift, Guitar, Heart as HeartIcon, ImagePlus, Instagram, Library as LibraryIcon, LoaderCircle, LogOut, Mic, MoreHorizontal, Pencil, Trash2, Minus, PartyPopper, Play, Plus, ShoppingBag, Smile as SmileIcon, Sparkles, Upload, User, X, Zap, type LucideIcon } from "lucide-react";
import ImageRevealSlider from "@/components/image-reveal";
import GoogleButton from "@/components/google-button";
import SheetCheckout from "@/components/sheet-checkout";
import DesignChat, { type DesignOpen } from "@/components/design-chat";
import { DEFAULT_STYLE_ID, IG_DM, IG_HANDLE, IG_PROFILE, OFFERED_STYLES, STICKER_STYLES, styleById, type CustomStyle } from "@/lib/sticker-styles";
import { MAX_SHEETS, dollars, sheetTotal } from "@/lib/studio-price";
import SmartImage from "@/components/smart-image";
import { small } from "@/lib/small-image";
import { WEAK, isOffline, loadImage, pause, post } from "@/lib/net";
import { isSceneTheme, partyTheme } from "@/lib/party-themes";
import { cn } from "@/lib/utils";

export interface HomeSheet {
  id: number; look: string; label: string | null; photoUrl: string; hero: string | null; poses: (string | null)[];
  sheetUrl: string | null; title: string | null; theme: string | null; styleId: number | null; createdAt: string;
  /** versions: the group they belong to, and whether this one is in use */
  groupId?: number; active?: boolean; feedback?: string | null;
  /** how many times it has been printed */
  printed?: number;
  /** made for them in the design studio (or a version of one): its name on top stays as designed */
  projectId?: number | null;
}
export interface PartySheetCard { orderId: string; url: string; event: string; photo?: string | null; hero?: string | null; printed?: number }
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
  /** a booth link: open on the sheet they got at the party */
  landParty?: string | null;
  /** open on this tab (e.g. "create" when a logged-in visitor taps Try it) */
  tab?: string | null;
  /** the Google account they're signed in with, if any */
  google?: string | null;
  /** sheets they've sent to the people on them ("Send to Diane"): per sheet group */
  shares?: ShareInfo[];
  /** the style picked on the account screen before this page existed (their first sheet uses it) */
  startStyle?: string | null;
  /** their friendly page link, for Profile → Copy my link */
  myLink?: string | null;
}
export interface ShareInfo { groupId: number; name: string; url: string; text: string; claimed: boolean }
/** "Indigo - Wonder Woman" → "Indigo": who a sheet is probably of */
const nameFromLabel = (label: string | null | undefined) => (label ?? "").split(/\s+[-–—·:|]\s+/)[0].replace(/[^\p{L}\p{N} '&.-]/gu, "").trim().slice(0, 30);

/** a name typed for one sheet, as the server letters it (24 characters, no odd symbols) */
const cleanTitle = (t: string | null | undefined) => (t ?? "").replace(/[^\p{L}\p{N} '&.!-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 24).trim();
type Current = { kind: "sheet"; id: number } | { kind: "party"; orderId: string } | null;
type MakeOpts = { style?: string; styleId?: number; idea?: string; photo?: string; photoUrl?: string; label?: string; preview?: string | null; versionOf?: number; feedback?: string;
  /** this drawing's id: asking again with it (dropped connection, reloaded page) never draws or counts twice */
  req?: string };
interface Making { label: string; preview: string | null; phase: "hero" | "poses" | "finishing" | "error"; sheet: HomeSheet | null; error?: string;
  /** the connection dropped: `weak` while we keep trying, `offline` when we gave up (picks up again by itself) */
  weak?: boolean; offline?: boolean }
/** "sheet" = one sheet, opened inside the Library tab */
export type View = "library" | "sheet" | "create" | "shop" | "thanks";
/** left to right: Library (and a sheet opened from it) · Create (make a new one) · Shop (the bag and paying) */
const TABS: View[] = ["library", "sheet", "create", "shop"];
/** what a sheet is called in the phone's history: all its versions share one key */
const keyOfSheet = (x: HomeSheet) => `s${x.groupId ?? x.id}`;
/** one sheet in the bag */
interface BagLine { key: string; sheet?: number; party?: string; qty: number; label: string; preview: string | null }
const bagQty = (b: BagLine[]) => b.reduce((n, l) => n + l.qty, 0);

/** phone accounts (texted links, log in by code) are built but off until Twilio is set up: email is the account for now */
const PHONE = process.env.NEXT_PUBLIC_PHONE_ACCOUNTS === "1";
const BRAND = ["#C2185B", "#7C5CFC", "#FF9F43", "#45C4FF", "#FECA57", "#2ED573"];
const FREDOKA = "font-['Fredoka',system-ui]";
/** style tiles without anyone's face: until they've made a sheet in a style, its tile is a colour + icon */
const TILE_ART: Record<string, { bg: string; fg: string; Icon: LucideIcon }> = {
  default: { bg: "linear-gradient(135deg,#FDE8EF,#F7C6D9)", fg: "#C2185B", Icon: Sparkles },
  chibi: { bg: "linear-gradient(135deg,#F1E9FF,#D9C8FF)", fg: "#7C5CFC", Icon: HeartIcon },
  yellow: { bg: "linear-gradient(135deg,#FFF6C7,#FFE066)", fg: "#B7791F", Icon: SmileIcon },
  retro: { bg: "linear-gradient(135deg,#FFE3C7,#FFB067)", fg: "#C05621", Icon: Guitar },
  comic: { bg: "linear-gradient(135deg,#DCEBFF,#8DB8FF)", fg: "#2B5FD9", Icon: Zap },
};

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
/** what was being drawn, kept on the phone so a reload carries on with it instead of starting over */
const pendingKey = (k: string) => `ms-making-${k}`;
const keepPending = (k: string, o: MakeOpts | null) => {
  try {
    if (o) localStorage.setItem(pendingKey(k), JSON.stringify({ o: { ...o, preview: undefined }, at: Date.now() }));
    else localStorage.removeItem(pendingKey(k));
  } catch {}
};
const readPending = (k: string): MakeOpts | null => {
  try {
    const x = JSON.parse(localStorage.getItem(pendingKey(k)) ?? "null") as { o: MakeOpts; at: number } | null;
    return x && Date.now() - x.at < 15 * 60_000 ? x.o : null;
  } catch {
    return null;
  }
};
/** the first sheet a link draws: always the same id, so a reload can't start a second one */
const FIRST_REQ = "first";
const newReq = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
const first = (s: string) => s.trim().split(/\s+/)[0] ?? "";
/**
 * The guest page, one flow: while we draw them, a countdown show (with a quick name + email form);
 * then the big reveal (photo → cartoon slider) with their sticker sheet filling in right below;
 * then how many sheets (− 1 +) and pay in place (Apple Pay first); then thanks + Instagram.
 * A top bar is always there: back, and My stickers (every sheet, style and photo they've made).
 */
export default function StickerHome(p: Props) {
  const [sheets, setSheets] = useState<HomeSheet[]>(p.sheets);
  // drafts being made right on the page (a typed change → a new version, filling in)
  const [drafts, setDrafts] = useState<Set<number>>(new Set());
  const [focusVersion, setFocusVersion] = useState<number | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [editNote, setEditNote] = useState<string | null>(null);
  const [partyList, setPartyList] = useState<PartySheetCard[]>(p.party);
  const [styles, setStyles] = useState<CustomStyle[]>(p.styles);
  const [, setPhotos] = useState<string[]>(p.photos);
  const [left, setLeft] = useState(p.left);
  const [account, setAccount] = useState(p.hasAccount);
  const [name, setName] = useState(p.name ?? "");
  // the versions in use (Library, bag); older versions live in each sheet's carousel
  const finished = sheets.filter((s) => s.sheetUrl && s.active !== false);
  const [current, setCurrent] = useState<Current>(() => {
    if (p.gift?.sheetId && p.sheets.some((s) => s.id === p.gift!.sheetId && s.sheetUrl)) return { kind: "sheet", id: p.gift.sheetId };
    if (p.landParty && p.party.some((x) => x.orderId === p.landParty)) return { kind: "party", orderId: p.landParty };
    const s = p.sheets.find((x) => x.sheetUrl && x.active !== false);
    if (s) return { kind: "sheet", id: s.id };
    if (p.party[0]) return { kind: "party", orderId: p.party[0].orderId };
    return null;
  });
  // a link opens on the tab it asks for; else on their sheet (inside Library), or Create when there's none yet
  const [view, setViewRaw] = useState<View>(() =>
    p.paid ? "thanks" : p.tab === "library" ? "library" : p.tab === "shop" || p.tab === "checkout" ? "shop" : p.tab === "create" || !current || p.sheets.some((s) => !s.sheetUrl && s.hero && s.theme && s.active !== false) ? "create" : "sheet"
  );
  const [firstView] = useState(view);
  const [dir, setDir] = useState(0); // which way the tabs slide
  const viewRef = useRef(view);
  viewRef.current = view;
  const setViewState = useCallback((v: View) => {
    const a = TABS.indexOf(viewRef.current), b = TABS.indexOf(v);
    setDir(a < 0 || b < 0 ? 1 : Math.sign(b - a));
    setViewRaw(v);
  }, []);
  const [qty, setQty] = useState(1);
  // a first visit from the website starts straight on the countdown (no flash of an empty page)
  const [making, setMaking] = useState<Making | null>(() => (p.start && !p.sheets.length && !p.party.length ? { label: OFFERED_STYLES().find((x) => x.id === p.startStyle)?.name ?? "MeSticker", preview: p.linkPhoto, phase: "hero", sheet: null } : null));
  const [fresh, setFresh] = useState<number | null>(null); // the sheet just made: the big reveal plays for it
  const [error, setError] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<null | "contact" | "photo" | "zoom" | "video" | "limit" | "profile">(null);
  // "Buy now" on a sheet: just that sheet, paid for right here (the bag has its own checkout in Shop)
  const [pay, setPay] = useState<BagLine | null>(null);
  // the bag: several sheets (any mix, any quantities) in one checkout, kept on this phone
  const [bag, setBag] = useState<BagLine[]>([]);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(`ms-bag-${p.k}`);
      if (raw) setBag(JSON.parse(raw) as BagLine[]);
    } catch {}
    // remember this page on this phone (Try it on the home page comes back here)
    fetch("/api/me/remember", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ k: p.k }) }).catch(() => {});
  }, [p.k]);
  useEffect(() => {
    try {
      localStorage.setItem(`ms-bag-${p.k}`, JSON.stringify(bag));
    } catch {}
  }, [bag, p.k]);
  const [design, setDesign] = useState<DesignOpen | null>(null);
  const [buying, setBuying] = useState(false);
  const [added, setAdded] = useState(false);
  const [zoomUrl, setZoomUrl] = useState<string | null>(null);
  // Library: rename / delete
  const [editing, setEditing] = useState<{ kind: "sheet" | "party"; id: string; label: string; mode: "menu" | "rename" | "delete" } | null>(null);
  const [editLabel, setEditLabel] = useState("");
  // "Send to Diane": the panel, and the links already made
  const [sharing, setSharing] = useState<{ sheet: HomeSheet; name: string; made: ShareInfo | null; busy: boolean; copied: boolean } | null>(null);
  const [shares, setShares] = useState<ShareInfo[]>(p.shares ?? []);
  const pendingBuy = useRef<BagLine | null>(null);
  const pending = useRef<MakeOpts | null>(null);
  const lastMake = useRef<MakeOpts | null>(null);
  const titleRef = useRef(name);
  titleRef.current = name;
  // the name typed for the sheet being made (null: not touched, so their own first name goes on it)
  const [sheetName, setSheetNameRaw] = useState<string | null>(null);
  const sheetNameRef = useRef(sheetName);
  const nameTyped = useRef(0); // when they last typed it: laying out waits until they've stopped
  const setSheetName = useCallback((t: string | null) => {
    sheetNameRef.current = t;
    nameTyped.current = t === null ? 0 : Date.now();
    setSheetNameRaw(t);
  }, []);
  const accountRef = useRef(account);
  accountRef.current = account;
  // checkout waits for their name and email (the reveal and the sheet never do)
  const [needInfo, setNeedInfo] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);

  // everything in the Library, in its order: what the arrows and swipes on a sheet go through
  const items: { key: string; c: NonNullable<Current> }[] = [
    ...finished.map((x) => ({ key: keyOfSheet(x), c: { kind: "sheet" as const, id: x.id } })),
    ...partyList.map((x) => ({ key: `p${x.orderId}`, c: { kind: "party" as const, orderId: x.orderId } })),
  ];
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const curSheet = current?.kind === "sheet" ? sheets.find((x) => x.id === current.id) : undefined;
  const curKey = current?.kind === "party" ? `p${current.orderId}` : curSheet ? keyOfSheet(curSheet) : null;
  const curKeyRef = useRef(curKey);
  curKeyRef.current = curKey;
  const libScroll = useRef(0); // where they were in the Library, to come back to the same spot

  // views live in the browser history, so the phone's back button works too. A sheet always sits on
  // top of the Library there: back = sheet → Library → the tab before.
  const push = (state: { v: View; g?: string | null }) => window.history.pushState(state, "");
  const swap = (state: { v: View; g?: string | null }) => window.history.replaceState({ ...window.history.state, g: undefined, ...state }, "");
  const show = useCallback((c: NonNullable<Current>) => {
    setCurrent(c);
    setQty(1);
    setPay(null);
    setFresh(null);
    setFocusVersion(null);
    setEditNote(null);
  }, []);
  const setView = useCallback((v: View) => {
    if (v === viewRef.current) return;
    setError(null);
    if (v === "library" && viewRef.current === "sheet") return window.history.back();
    setViewState(v);
    window.scrollTo({ top: 0 });
    push({ v });
  }, [setViewState]);
  /** Open one of their sheets, inside the Library tab. */
  const openSheet = (c: NonNullable<Current>) => {
    const key = c.kind === "party" ? `p${c.orderId}` : `s${sheets.find((x) => x.id === c.id)?.groupId ?? c.id}`;
    setError(null);
    show(c);
    if (viewRef.current === "library") libScroll.current = window.scrollY;
    else {
      libScroll.current = 0;
      if (viewRef.current !== "sheet") push({ v: "library" });
    }
    if (viewRef.current === "sheet") swap({ v: "sheet", g: key });
    else push({ v: "sheet", g: key });
    setViewState("sheet");
    window.scrollTo({ top: 0 });
  };
  const at = items.findIndex((x) => x.key === curKey);
  /** The next (1) or previous (-1) sheet in the Library. */
  const step = (d: 1 | -1) => {
    const to = items[at + d];
    if (at < 0 || !to) return;
    setError(null);
    show(to.c);
    setDir(d);
    swap({ v: "sheet", g: to.key });
    window.scrollTo({ top: 0 });
  };
  /** A new sheet is done: it's now in the Library, on the very same screen (only the tab changes). */
  const settleInLibrary = useCallback((key: string) => {
    if (viewRef.current !== "create") return;
    libScroll.current = 0;
    swap({ v: "library" });
    push({ v: "sheet", g: key });
    setViewState("sheet");
  }, [setViewState]);
  const historyReady = useRef(false);
  useEffect(() => {
    if (historyReady.current) return;
    // after the router has set up its own history entry
    const t = setTimeout(() => {
      historyReady.current = true;
      if (viewRef.current === "sheet") {
        swap({ v: "library" });
        push({ v: "sheet", g: curKeyRef.current });
      } else swap({ v: viewRef.current });
    }, 0);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const st = e.state as { v?: View; g?: string } | null;
      let v = st?.v && (TABS.includes(st.v) || st.v === "thanks") ? st.v : firstView === "sheet" ? "library" : firstView;
      if (v === "sheet") {
        const it = itemsRef.current.find((x) => x.key === st?.g);
        if (!it) v = "library"; // deleted since
        else if (it.key !== curKeyRef.current) show(it.c);
      }
      const back = v === "library" && viewRef.current === "sheet";
      if (v !== viewRef.current) setViewState(v);
      if (back) [0, 60].forEach((ms) => setTimeout(() => window.scrollTo({ top: libScroll.current }), ms));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [setViewState, show, firstView]);

  // the sheet being drawn shows in Create; Library shows the one they opened
  const building = view === "create" && making && making.phase !== "hero" && making.sheet ? making.sheet : null;
  const cur = current?.kind === "sheet" ? sheets.find((s) => s.id === current.id) ?? null : null;
  const curParty = current?.kind === "party" ? partyList.find((x) => x.orderId === current.orderId) ?? null : null;
  const shown = building ?? cur;
  const groupPrinted = (x: HomeSheet) => x.printed ?? 0;
  const versions = cur ? sheets.filter((x) => (x.groupId ?? x.id) === (cur.groupId ?? cur.id) && (x.sheetUrl || drafts.has(x.id))).sort((a, b) => a.createdAt.localeCompare(b.createdAt)) : []; // the sheet on screen: the one being drawn, else the chosen one
  const image = building ? null : cur?.sheetUrl ?? curParty?.url ?? null;
  const activePhoto = shown?.photoUrl ?? p.linkPhoto;
  const freeGift = !!p.gift?.free && cur?.id === p.gift.sheetId;
  const madeAny = sheets.some((s) => s.look !== "gift");
  // the tab bar shows once they have something to look at
  const hasStuff = finished.length > 0 || p.party.length > 0 || !!making;
  // one screen for a sheet being drawn and a sheet opened: same key, so a finished sheet stays put
  const sheetScreen = (view === "sheet" && !!(cur || curParty)) || !!building;
  const screen = sheetScreen ? `sheet-${building ? keyOfSheet(building) : curKey}` : view;

  // ---------------------------------------------------------------- drawing a sheet

  const upsert = useCallback((s: HomeSheet) => setSheets((all) => (all.some((x) => x.id === s.id) ? all.map((x) => (x.id === s.id ? s : x)) : [s, ...all])), []);

  /** Calls that are safe to repeat: they ride out a bad signal, saying so on the making screen. */
  const steady = useCallback(<T,>(url: string, body: unknown) => post<T>(url, body, { tries: 7, onWeak: (weak) => setMaking((m) => (m && !!m.weak !== weak ? { ...m, weak } : m)) }), []);

  /** Draw a sheet's missing poses, then lay it out (also resumes one left half-drawn). */
  const fill = useCallback(
    async (s0: HomeSheet) => {
      let s = s0;
      setMaking((m) => ({ label: m?.label ?? s.label ?? "Your sheet", preview: m?.preview ?? null, phase: "poses", sheet: s }));
      let lost = false; // gave up on the connection
      const todo = s.poses.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
      const drawOne = async (i: number) => {
        for (let attempt = 0; attempt < 2; attempt++) {
          if (lost) return;
          try {
            const r = await steady<{ url: string }>("/api/me/sheet/pose", { k: p.k, sheet: s.id, i });
            s = { ...s, poses: s.poses.map((x, j) => (j === i ? r.url : x)) };
            setMaking((m) => (m ? { ...m, sheet: s } : m));
            return;
          } catch (e) {
            if (isOffline(e)) lost = true;
            await new Promise((r) => setTimeout(r, 1500));
          }
        }
      };
      await pool(todo, 6, drawOne);
      const still = s.poses.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
      if (still.length && !lost) await pool(still, 6, drawOne);
      try {
        if (lost) throw Object.assign(new Error("Your signal is weak right now. Your stickers are saved, and we'll pick up where we left off."), { offline: true });
        while (Date.now() - nameTyped.current < 2500) await pause(400); // still typing its name
        setMaking((m) => (m ? { ...m, phase: "finishing", sheet: s } : m));
        // a studio-made sheet keeps the name it was designed with; their own sheets get their first name
        // (unless they typed another name for this one)
        const title = s.projectId ? undefined : cleanTitle(sheetNameRef.current) || s.title || first(titleRef.current) || null;
        let r = await steady<{ sheetUrl?: string | null; title?: string | null; missing?: number[] }>("/api/me/finish", { k: p.k, sheet: s.id, title });
        // a sticker or two not in yet: draw those and lay it out again
        for (let n = 0; n < 2 && !r.sheetUrl && r.missing?.length; n++) {
          await pool(r.missing, 6, drawOne);
          r = await steady("/api/me/finish", { k: p.k, sheet: s.id, title });
        }
        if (!r.sheetUrl) throw new Error("A few stickers are still drawing. Give it a minute, then try again.");
        const done = { ...s, sheetUrl: r.sheetUrl, title: r.title ?? title ?? s.title };
        upsert(done);
        setSheetName(null);
        if (viewRef.current === "create") {
          setCurrent({ kind: "sheet", id: done.id });
          setQty(1);
          settleInLibrary(keyOfSheet(done));
        }
        setMaking(null);
      } catch (e) {
        setMaking((m) => (m ? { ...m, phase: "error", error: (e as Error).message, weak: false, offline: isOffline(e) } : m));
      }
    },
    [p.k, upsert, settleInLibrary, steady, setSheetName]
  );

  const make = useCallback(
    async (o0: MakeOpts) => {
      setSheetName(null);
      const o = { ...o0, req: o0.req ?? newReq() };
      setError(null);
      // carrying on with one already asked for: it's already counted
      if (!o0.req && left <= 0) return setOverlay("limit");
      if (!o0.req && madeAny && !account) {
        pending.current = o;
        return setOverlay("contact");
      }
      setOverlay(null);
      setPay(null);
      setViewState("create");
      window.scrollTo({ top: 0 });
      setMaking({ label: o.label ?? "Your sheet", preview: o.preview ?? null, phase: "hero", sheet: null });
      keepPending(p.k, o);
      try {
        const r = await steady<{ sheet: HomeSheet; left: number; style?: CustomStyle }>("/api/me/make", { k: p.k, ...o, label: undefined, preview: undefined, title: first(titleRef.current) || undefined });
        keepPending(p.k, null); // from here the page itself knows the sheet
        setLeft(r.left);
        if (r.style) setStyles((all) => [r.style!, ...all.filter((x) => x.id !== r.style!.id)]);
        if (o.photo) setPhotos((all) => [r.sheet.photoUrl, ...all.filter((x) => x !== r.sheet.photoUrl)]);
        // keep the countdown going until the cartoon (and photo) are actually loaded, so the reveal is instant
        await Promise.race([Promise.all([r.sheet.hero, r.sheet.photoUrl].map((u) => (u ? loadImage(small(u, 800)) : null))), pause(12_000)]);
        if (o.versionOf) {
          // the new version is the one in use now; the others stay in the carousel
          const base = sheets.find((x) => x.id === o.versionOf);
          const gid = base?.groupId ?? o.versionOf;
          setSheets((all) => all.map((x) => ((x.groupId ?? x.id) === gid ? { ...x, active: false } : x)));
          r.sheet = { ...r.sheet, groupId: gid, active: true, feedback: o.feedback ?? null, label: base?.label ?? r.sheet.label };
        }
        upsert(r.sheet);
        setFresh(r.sheet.id);
        await fill(r.sheet);
      } catch (e) {
        const err = e as Error & { needAccount?: boolean; limit?: boolean };
        if (!isOffline(e)) keepPending(p.k, null);
        if (err.needAccount || err.limit) setMaking(null);
        if (err.needAccount) {
          pending.current = o;
          setAccount(false);
          return setOverlay("contact");
        }
        if (err.limit) return setOverlay("limit");
        // never jump back silently: stay on the making screen with what went wrong and a Try again
        lastMake.current = o;
        setMaking((m) => ({ label: m?.label ?? o.label ?? "Your sheet", preview: m?.preview ?? o.preview ?? null, phase: "error", sheet: null, error: isOffline(e) ? "Your signal is weak right now. We'll pick up where we left off as soon as it's back." : err.message || "Something hiccuped. Try again?", weak: false, offline: isOffline(e) }));
      }
    },
    [left, madeAny, account, p.k, upsert, fill, setViewState, sheets, steady, setSheetName]
  );

  // first visit from the website (or a link with nothing made yet): draw their first sheet right away
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // drafts left half-made (they closed the page mid-change): carry on filling them in the carousel
    const open = p.sheets.filter((s) => !s.sheetUrl && s.hero && s.active === false);
    if (open.length) {
      setDrafts(new Set(open.map((s) => s.id)));
      open.forEach((s) => void fillDraftRef.current(s));
    }
    const half = p.sheets.find((s) => !s.sheetUrl && s.hero && s.theme && s.active !== false);
    // a drawing we never heard back about (reloaded, or the signal went): ask for that same one again
    const asked = readPending(p.k);
    if (asked) make({ ...asked, preview: asked.photo ?? asked.photoUrl ?? p.linkPhoto });
    else if (half) fill(half);
    else if (p.start && !p.sheets.length && !p.party.length) {
      const st = OFFERED_STYLES().find((x) => x.id === p.startStyle) ?? styleById(DEFAULT_STYLE_ID);
      make({ style: st?.id ?? DEFAULT_STYLE_ID, label: st?.name ?? "MeSticker", preview: p.linkPhoto, req: FIRST_REQ });
    }
  }, [p.k, p.sheets, p.party.length, p.start, p.startStyle, p.linkPhoto, fill, make]);

  // gave up on a bad signal: try again by ourselves when it's back, or when they return to the page
  const againRef = useRef<(() => void) | null>(null);
  againRef.current = making?.phase === "error" && making.offline
    ? () => {
        if (making.sheet) return void fill(making.sheet);
        const o = lastMake.current;
        lastMake.current = null;
        if (o) make(o);
      }
    : null;
  useEffect(() => {
    const go = () => { if (document.visibilityState === "visible") againRef.current?.(); };
    window.addEventListener("online", go);
    document.addEventListener("visibilitychange", go);
    return () => { window.removeEventListener("online", go); document.removeEventListener("visibilitychange", go); };
  }, []);

  // after the big reveal has played (cartoon loaded, the wipe done), glide down to the sheet filling in
  const revealed = useCallback(() => {
    setTimeout(() => sheetRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 3800);
  }, []);

  /** A style tile: show the sheet if they already have it for this photo, else draw it. */
  const openShare = (sh: HomeSheet) => {
    setError(null);
    setEditing(null);
    setSharing({ sheet: sh, name: nameFromLabel(sh.label) || nameFromLabel(sh.title) || "", made: null, busy: false, copied: false });
  };
  /** make the link (same sheet + name → same link), then the phone's share sheet; copy / text as the fallback */
  const sendShare = async () => {
    if (!sharing || sharing.busy || !sharing.name.trim()) return;
    setSharing({ ...sharing, busy: true });
    setError(null);
    try {
      const r = await post<{ url: string; text: string; name: string; claimed: boolean }>("/api/me/share", { k: p.k, sheet: sharing.sheet.id, name: sharing.name }, { tries: 3 });
      const info: ShareInfo = { groupId: sharing.sheet.groupId ?? sharing.sheet.id, name: r.name, url: r.url, text: r.text, claimed: r.claimed };
      setShares((all) => [...all.filter((x) => !(x.groupId === info.groupId && x.name.toLowerCase() === info.name.toLowerCase())), info]);
      setSharing((cur) => (cur ? { ...cur, busy: false, made: info } : cur));
      if (typeof navigator !== "undefined" && navigator.share) await navigator.share({ title: "Your sticker sheet", text: r.text }).catch(() => {});
    } catch (e) {
      setError((e as Error).message);
      setSharing((cur) => (cur ? { ...cur, busy: false } : cur));
    }
  };
  const copyShare = async (info: ShareInfo) => {
    try {
      await navigator.clipboard.writeText(info.text);
      setSharing((cur) => (cur ? { ...cur, copied: true } : cur));
    } catch {}
  };
  const editSheet = async (action: "rename" | "delete") => {
    if (!editing) return;
    const body = editing.kind === "sheet" ? { sheet: Number(editing.id) } : { party: editing.id };
    try {
      await post("/api/me/sheet-edit", { k: p.k, ...body, action, label: editLabel }, { tries: 3 });
      if (editing.kind === "sheet") {
        const gid = sheets.find((x) => x.id === Number(editing.id))?.groupId ?? Number(editing.id);
        setSheets((all) => (action === "delete" ? all.filter((x) => (x.groupId ?? x.id) !== gid) : all.map((x) => ((x.groupId ?? x.id) === gid ? { ...x, label: editLabel.trim() } : x))));
        setBag((b) => (action === "delete" ? b.filter((l) => !sheets.some((x) => x.id === l.sheet && (x.groupId ?? x.id) === gid)) : b));
        if (action === "delete" && cur && (cur.groupId ?? cur.id) === gid) setCurrent(null);
      } else {
        setPartyList((all) => (action === "delete" ? all.filter((x) => x.orderId !== editing.id) : all.map((x) => (x.orderId === editing.id ? { ...x, event: editLabel.trim() } : x))));
        if (action === "delete") setBag((b) => b.filter((l) => l.party !== editing.id));
        if (action === "delete" && curParty?.orderId === editing.id) setCurrent(null);
      }
      setEditing(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  /** Draw a draft's cleared stickers, then lay it out (it stays a draft until they pick it). */
  const fillDraft = async (d: HomeSheet) => {
    let s = d;
    const todo = s.poses.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
    await pool(todo, 6, async (i) => {
      for (let t = 0; t < 2; t++) {
        try {
          const r = await post<{ url: string }>("/api/me/sheet/pose", { k: p.k, sheet: s.id, i }, { tries: 7 });
          s = { ...s, poses: s.poses.map((x, j) => (j === i ? r.url : x)) };
          upsert(s);
          return;
        } catch {
          await new Promise((res) => setTimeout(res, 1500));
        }
      }
    });
    for (let round = 0; round < 3; round++) {
      try {
        const r = await post<{ sheetUrl: string | null; title?: string | null }>("/api/me/finish", { k: p.k, sheet: s.id }, { tries: 7 });
        if (r.sheetUrl) {
          upsert({ ...s, sheetUrl: r.sheetUrl, title: r.title ?? s.title });
          break;
        }
      } catch {}
      await new Promise((res) => setTimeout(res, 2000));
    }
    setDrafts((ds) => {
      const n = new Set(ds);
      n.delete(s.id);
      return n;
    });
  };

  const fillDraftRef = useRef(fillDraft);
  fillDraftRef.current = fillDraft;

  /** A typed change: a new draft version of this sheet, made right here in the carousel. */
  const submitEdit = async (text: string) => {
    if (!cur) return false;
    setEditBusy(true);
    setEditNote(null);
    setError(null);
    try {
      const r = await post<{ sheet: HomeSheet; reply: string }>("/api/me/edit", { k: p.k, sheet: cur.id, text });
      const d = { ...r.sheet, active: false, groupId: cur.groupId ?? cur.id, feedback: text };
      setDrafts((ds) => new Set(ds).add(d.id));
      upsert(d);
      setFocusVersion(d.id);
      setEditNote(r.reply);
      void fillDraft(d);
      return true;
    } catch (e) {
      setEditNote((e as Error).message);
      return false;
    } finally {
      setEditBusy(false);
    }
  };

  /** versions: use this one / delete this one */
  const versionAction = async (id: number, action: "activate" | "deleteVersion") => {
    try {
      await post("/api/me/sheet-edit", { k: p.k, sheet: id, action });
      const gid = sheets.find((x) => x.id === id)?.groupId ?? id;
      if (action === "activate") {
        setSheets((all) => all.map((x) => ((x.groupId ?? x.id) === gid ? { ...x, active: x.id === id } : x)));
        setCurrent({ kind: "sheet", id });
        setFocusVersion(id);
      } else {
        const rest = sheets.filter((x) => (x.groupId ?? x.id) === gid && x.id !== id && x.sheetUrl);
        const wasActive = sheets.find((x) => x.id === id)?.active !== false;
        const next = wasActive ? rest[rest.length - 1] : null;
        setSheets((all) => all.filter((x) => x.id !== id).map((x) => (next && x.id === next.id ? { ...x, active: true } : x)));
        if (next) setCurrent({ kind: "sheet", id: next.id });
      }
      setFresh(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  /** the sheet on screen as a bag line */
  const bagCount = (l: BagLine | null) => (l ? bag.find((x) => x.key === l.key)?.qty ?? 0 : 0);
  const curLine = (): BagLine | null =>
    cur?.sheetUrl ? { key: `s${cur.id}`, sheet: cur.id, qty, label: cur.label ?? styleById(cur.look)?.name ?? "Sheet", preview: cur.sheetUrl }
    : curParty ? { key: `p${curParty.orderId}`, party: curParty.orderId, qty, label: curParty.event, preview: curParty.url } : null;

  const addToBag = (l: BagLine | null) => {
    if (!l) return;
    setBag((b) => {
      const had = b.find((x) => x.key === l.key);
      return had ? b.map((x) => (x.key === l.key ? { ...x, qty: Math.min(MAX_SHEETS, x.qty + l.qty) } : x)) : [...b, l];
    });
    setQty(1);
    setAdded(true);
    setTimeout(() => setAdded(false), 2600);
  };

  const toCart = (list: BagLine[]) => list.map((l) => (l.sheet ? { sheet: l.sheet, qty: l.qty } : { party: l.party!, qty: l.qty }));
  /** a gift page's free sheet goes through Stripe's own page, which applies its code */
  const giftPays = !!p.gift?.free;
  /** sheets of theirs with no name on top yet */
  const nameless = (list: BagLine[]) => list.flatMap((l) => sheets.filter((x) => x.id === l.sheet && x.theme && !x.projectId && !x.title));

  /** Buy this sheet now. The email and address come with the payment, so nothing is asked before it. */
  const buyNow = async (l: BagLine | null, skipInfo = false) => {
    if (!l) return;
    setError(null);
    const t = first(titleRef.current);
    const todo = nameless([l]);
    if (todo.length && !t && !skipInfo) {
      pendingBuy.current = l;
      return setNeedInfo(true);
    }
    if (!giftPays) setPay(l);
    setBuying(true);
    try {
      // a sheet with no name on it yet gets theirs before they pay for it
      for (const s0 of t ? todo : []) {
        const r = await post<{ sheetUrl: string; title: string | null }>("/api/me/finish", { k: p.k, sheet: s0.id, title: t });
        if (r.sheetUrl) upsert({ ...s0, sheetUrl: r.sheetUrl, title: r.title ?? t });
      }
      if (giftPays) await orderGift([l]);
    } catch (e) {
      setPay(null);
      setError((e as Error).message);
    } finally {
      setBuying(false);
    }
  };
  const orderGift = async (list: BagLine[]) => {
    const c = await post<{ url: string }>("/api/me/order", { k: p.k, cart: toCart(list) });
    window.location.href = c.url;
  };
  const giftBag = async () => {
    setBuying(true);
    setError(null);
    await orderGift(bag).catch((e) => setError((e as Error).message));
    setBuying(false);
  };
  const paidFor = (whole: boolean) => {
    if (whole) setBag([]);
    setPay(null);
    setAccount(true);
    accountRef.current = true;
    setView("thanks");
    window.scrollTo({ top: 0 });
  };
  /** every sheet of theirs, as a bag line of one */
  const lineOf = (c: NonNullable<Current>): BagLine | null => {
    if (c.kind === "party") {
      const x = partyList.find((y) => y.orderId === c.orderId);
      return x ? { key: `p${x.orderId}`, party: x.orderId, qty: 1, label: x.event, preview: x.url } : null;
    }
    const x = sheets.find((y) => y.id === c.id);
    return x?.sheetUrl ? { key: `s${x.id}`, sheet: x.id, qty: 1, label: x.label ?? styleById(x.look)?.name ?? "Sheet", preview: x.sheetUrl } : null;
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
  // (a name typed for that sheet stays)
  const autoTitle = useRef(first(p.name ?? ""));
  const retitle = async (nm: string) => {
    const t = first(nm), was = autoTitle.current;
    autoTitle.current = t;
    if (!t || !cur?.sheetUrl || cur.title === t || (cur.title && cur.title !== was) || !cur.theme || cur.projectId || building) return;
    try {
      const r = await post<{ sheetUrl: string; title: string | null }>("/api/me/finish", { k: p.k, sheet: cur.id, title: t });
      if (r.sheetUrl) upsert({ ...cur, sheetUrl: r.sheetUrl, title: r.title ?? t });
    } catch {}
  };

  // ---------------------------------------------------------------- screens

  // a brand-new visitor sees their reveal once we have their name and email (returning ones straight away)
  const locked = !account && !p.hasAccount && making?.phase !== "error";
  if (making && (making.phase === "hero" || !making.sheet || locked)) {
    return (
      <Waiting
        k={p.k}
        making={making}
        account={account}
        mustSave={locked}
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
        onBack={() => { keepPending(p.k, null); setMaking(null); setError(null); if (lastMake.current) { lastMake.current = null; setView("create"); } }}
      />
    );
  }

  const overlays = (
    <AnimatePresence>
      {overlay === "zoom" && (zoomUrl ?? image) && (
        <Overlay onClose={() => setOverlay(null)} dark>
          <SmartImage src={(zoomUrl ?? image)!} alt="Your sticker sheet" className="aspect-[1170/2010] h-[min(90svh,calc((100vw-24px)*2010/1170))] rounded-2xl bg-white" />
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
              {p.google && <p className="truncate text-[13px] text-[#2E7D4F]">Signed in with Google ({p.google})</p>}
              {left < 900 && <p className="pt-1 text-[13px] text-[#6B6580]">{left} free {left === 1 ? "sheet" : "sheets"} left · every order unlocks 5 more</p>}
            </div>
          ) : (
            <>
              <p className="text-[15px] text-[#4A4560]">Save your stickers so you never lose them.</p>
              <GoogleButton k={p.k} className="mt-3" />
              <div className="my-2 text-center text-[12px] font-semibold text-[#6B6580]">or</div>
              <ContactForm k={p.k} name={name} setName={setName} onSaved={(nm) => onContactSaved(nm)} cta="Save my stickers" />
            </>
          )}
          {p.myLink && <CopyLink url={p.myLink} />}
          <button
            onClick={async () => {
              await fetch("/api/me/remember", { method: "DELETE" }).catch(() => {});
              window.location.href = "/";
            }}
            className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 border-[#E2DCEB] bg-white text-[15px] font-bold"
          >
            <LogOut size={17} /> Log out
          </button>
        </Panel>
      )}
      {overlay === "limit" && (
        <Panel onClose={() => setOverlay(null)} title="You've used your free sheets">
          <p className="text-[15px] text-[#4A4560]">Order a sheet and you unlock 5 more styles to try. Everything you made is saved under My stickers.</p>
          <button onClick={() => { setOverlay(null); const c = current ?? items[0]?.c; if (c) openSheet(c); }} disabled={!items.length} className="mt-4 h-12 w-full rounded-2xl bg-[#C2185B] font-bold text-white disabled:opacity-60">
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
          key={screen}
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
              party={partyList}
              left={left}
              account={account}
              onEdit={(t) => { setEditing(t); setEditLabel(t.label); }}
              onOpen={openSheet}
              inBag={(c) => bagCount(lineOf(c))}
              onBag={(c) => addToBag(lineOf(c))}
              onNew={() => setView("create")}
              onAccount={() => setOverlay("contact")}
            />
          )}

          {view === "create" && !building && (
            <Create
              left={left}
              sheets={sheets}
              styles={styles}
              busy={!!making}
              onShot={(data, o) => make({ ...o, photo: data, preview: data })}
              onDesign={() => setDesign({ photoUrl: activePhoto })}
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

          {sheetScreen && (
        <main className="mx-auto max-w-md px-4 pb-[calc(120px+env(safe-area-inset-bottom))]">
          {/* back to the Library, and through its sheets (same row while a new one is drawn, so nothing jumps) */}
          <div className="flex h-12 items-center justify-between">
            {building ? (
              making!.phase === "error" ? (
                <button onClick={() => setMaking(null)} className="flex h-10 items-center gap-1 rounded-full bg-white pl-2 pr-3.5 text-[14px] font-bold shadow-sm ring-1 ring-black/5"><ChevronLeft size={18} /> Start over</button>
              ) : null
            ) : (
              <>
                <button onClick={() => setView("library")} className="flex h-10 items-center gap-1 rounded-full bg-white pl-2 pr-3.5 text-[14px] font-bold shadow-sm ring-1 ring-black/5">
                  <ChevronLeft size={18} /> Library
                </button>
                {items.length > 1 && at >= 0 && (
                  <div className="flex items-center gap-1">
                    <button onClick={() => step(-1)} disabled={at === 0} aria-label="Previous sheet" className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-black/5 disabled:opacity-35"><ChevronLeft size={20} /></button>
                    <span className="min-w-[60px] text-center text-[13px] font-bold tabular-nums text-[#6B6580]">{at + 1} of {items.length}</span>
                    <button onClick={() => step(1)} disabled={at === items.length - 1} aria-label="Next sheet" className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-black/5 disabled:opacity-35"><ChevronRight size={20} /></button>
                  </div>
                )}
              </>
            )}
          </div>
          {/* swipe the name or the cartoon: the next sheet (the sheet below swipes through its versions) */}
          <SwipeArea onStep={building ? undefined : step} prev={at > 0} next={at >= 0 && at < items.length - 1}>
          {p.gift?.from && cur?.id === p.gift.sheetId && !building && (
            <p className="mb-2 flex items-center justify-center gap-1.5 text-[13px] font-semibold text-[#6B6580]">
              <Gift size={14} className="text-[#C2185B]" /> Made for you by {p.gift.from}{freeGift ? " · your first sheet is free" : ""}
            </p>
          )}

          {/* the sheet's name (tap the pencil to rename), and whether it's been printed */}
          {building && <div className="pb-2 pt-1"><p className="h-8 text-center text-[14px] font-semibold leading-8 text-[#6B6580]">Your new sheet</p></div>}
          {(cur || curParty) && !building && (
            <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5 pb-2 pt-1">
              <h1 className={cn(FREDOKA, "line-clamp-2 max-w-full text-balance text-center text-[22px] font-bold leading-[1.15]")}>{cur ? cur.label ?? styleById(cur.look)?.name ?? "My sheet" : curParty!.event}</h1>
              <button
                onClick={() => {
                  const label = cur ? cur.label ?? styleById(cur.look)?.name ?? "My sheet" : curParty!.event;
                  setEditing({ kind: cur ? "sheet" : "party", id: cur ? String(cur.id) : curParty!.orderId, label, mode: "rename" });
                  setEditLabel(label);
                }}
                aria-label="Rename this sheet"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[#6B6580] shadow-sm ring-1 ring-black/5"
              >
                <Pencil size={14} />
              </button>
              {cur && (
                <button
                  onClick={() => openShare(cur)}
                  aria-label={`Send this sheet to ${nameFromLabel(cur.label) || "them"}`}
                  className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-white px-2.5 text-[12px] font-bold text-[#C2185B] shadow-sm ring-1 ring-black/5"
                >
                  <Send size={13} /> Send
                </button>
              )}
              <PrintedBadge n={(cur ? groupPrinted(cur) : curParty!.printed) ?? 0} />
            </div>
          )}
          {cur && !building && shares.some((x) => x.groupId === (cur.groupId ?? cur.id)) && (
            <div className="-mt-1 mb-2 flex flex-wrap justify-center gap-1.5">
              {shares.filter((x) => x.groupId === (cur.groupId ?? cur.id)).map((x) => (
                x.claimed ? (
                  <span key={x.url} className="rounded-full bg-[#E7F6EC] px-2.5 py-1 text-[12px] font-bold text-[#2E7D4F]">{x.name} joined ✓</span>
                ) : (
                  <button key={x.url} onClick={() => { setSharing({ sheet: cur, name: x.name, made: x, busy: false, copied: false }); }} className="rounded-full bg-[#F4F2F7] px-2.5 py-1 text-[12px] font-semibold text-[#4A4560]">
                    Sent to {x.name} · <span className="underline">copy link again</span>
                  </button>
                )
              ))}
            </div>
          )}

          {/* top: their photo ↔ their cartoon (or just the big cartoon when there's no real photo) */}
          {shown?.hero && (activePhoto && activePhoto !== shown.hero ? (
            <RevealCard key={`${shown.id}-${shown.hero}`} photo={activePhoto} hero={shown.hero} big={shown.id === fresh} name={(building && cleanTitle(sheetName)) || shown!.title || first(name)} onName={building && !building.projectId && making!.phase !== "finishing" ? setSheetName : undefined} onPlayed={revealed} />
          ) : (
            <BigCartoon key={`c${shown.id}`} src={shown.hero} />
          ))}
          {!shown && curParty?.hero && (curParty.photo && curParty.photo !== curParty.hero ? (
            <RevealCard key={curParty.orderId} photo={curParty.photo} hero={curParty.hero} big={false} name={first(name)} onPlayed={revealed} />
          ) : (
            <BigCartoon key={`p${curParty.orderId}`} src={curParty.hero} />
          ))}
          </SwipeArea>

          {/* buying is one tap away at every point: under the cartoon, and again under the sheet */}
          {image && !building && <BuyRow className="mt-4" free={freeGift} inBag={bagCount(curLine())} busy={buying} onBuy={() => buyNow(curLine())} onBag={() => addToBag(curLine())} />}

          {/* the whole sheet below it */}
          <section ref={sheetRef} className="scroll-mt-[64px] pt-4" aria-label="Your sticker sheet">
            {building ? (
              <SheetBuilding sheet={building} name={cleanTitle(sheetName) || building.title || first(name)} phase={making!.phase} error={making!.error} weak={making!.weak} onRetry={() => fill(building)} />
            ) : image && versions.length > 1 ? (
              <>
                <VersionCarousel versions={versions} current={focusVersion ?? cur!.id} drafts={drafts} onUse={(id) => versionAction(id, "activate")} onDelete={(id) => versionAction(id, "deleteVersion")} onZoom={(u) => { setZoomUrl(u); setOverlay("zoom"); }} />
              </>
            ) : image ? (
              <div className="relative mx-auto" style={SHEET_FIT}>
                <button onClick={() => { setZoomUrl(image); setOverlay("zoom"); }} className="block h-full w-full" aria-label="See the sheet bigger">
                  <motion.span key={image} initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.5 }} className="block h-full w-full"><SmartImage src={image} w={800} alt="Your sticker sheet" className="h-full w-full rounded-[22px] bg-white shadow-[0_14px_40px_rgba(30,27,46,0.18)]" imgClassName="rounded-[22px]" /></motion.span>
                </button>
                {p.gift?.videoUrl && cur?.id === p.gift.sheetId && (
                  <button onClick={() => setOverlay("video")} className="absolute left-3 top-3 flex items-center gap-1 rounded-full bg-[#1E1B2E]/85 px-3 py-1.5 text-[13px] font-bold text-white">
                    <Play size={13} fill="white" /> Your video
                  </button>
                )}
              </div>
            ) : null}
          </section>

          {image && !building && (
            <>
              <BuyRow className="mt-3" free={freeGift} inBag={bagCount(curLine())} busy={buying} onBuy={() => buyNow(curLine())} onBag={() => addToBag(curLine())} />
              <p className="mt-1.5 text-center text-[12px] font-semibold text-[#2E7D4F]">2 for {dollars(sheetTotal(2))} · 3 for {dollars(sheetTotal(3))} · mix any sheets</p>
              {error && !pay && !needInfo && <p role="alert" className="mt-2 rounded-xl bg-[#FDE8EF] px-3 py-2 text-center text-[13px] font-semibold text-[#A3124B]">{error}</p>}
            </>
          )}

          {/* change it: type (or say) what should change; a new draft appears in the carousel */}
          {cur?.sheetUrl && !building && <EditBox k={p.k} busy={editBusy} note={editNote} onSubmit={submitEdit} />}
        </main>
          )}

          {view === "shop" && (
            <main className="mx-auto max-w-md px-4 pb-[calc(110px+env(safe-area-inset-bottom))]">
              <h1 className={cn(FREDOKA, "pt-3 text-[30px] font-bold")}>Shop</h1>
              <p className="text-[14px] text-[#6B6580]">Printed by us and mailed free in the US. The more sheets, the better the price.</p>
              {bag.length === 0 ? (
                <div className="mt-6 rounded-[24px] bg-white p-6 text-center shadow-sm ring-1 ring-black/5">
                  <ShoppingBag className="mx-auto text-[#C2185B]" size={34} />
                  <p className="mt-2 text-[16px] font-bold">Your bag is empty</p>
                  <p className="text-[14px] text-[#6B6580]">{items.length ? "Pick one of your sheets below." : "Make a sheet to order it."}</p>
                  {!items.length && <button onClick={() => setView("create")} className="mt-4 h-12 rounded-2xl bg-[#C2185B] px-6 font-bold text-white">Go to Create</button>}
                </div>
              ) : (
                <div className="mt-4 rounded-[24px] bg-white p-4 shadow-sm ring-1 ring-black/5">
                  <ul className="divide-y divide-[#F1ECF5]">
                    {bag.map((l) => (
                      <li key={l.key} className="flex items-center gap-3 py-2.5">
                        {l.preview ? <SmartImage src={l.preview} w={320} className="h-20 w-[47px] shrink-0 rounded-md bg-white shadow-sm ring-1 ring-black/5" /> : <span className="h-20 w-[47px] rounded-md bg-[#F4F0FA]" />}
                        <span className="min-w-0 flex-1 truncate text-[15px] font-bold">{l.label}</span>
                        <Stepper small value={l.qty} onChange={(n) => setBag((b) => b.map((x) => (x.key === l.key ? { ...x, qty: Math.max(1, Math.min(MAX_SHEETS, n)) } : x)))} />
                        <button onClick={() => setBag((b) => b.filter((x) => x.key !== l.key))} aria-label={`Remove ${l.label}`} className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F4F2F7]"><X size={16} /></button>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2 flex items-end justify-between border-t border-[#F1ECF5] pt-3">
                    <div className="text-[13px] font-semibold text-[#2E7D4F]">
                      {bagQty(bag)} {bagQty(bag) === 1 ? "sheet" : "sheets"}{bagQty(bag) > 1 ? ` · you save ${dollars(bagQty(bag) * sheetTotal(1) - sheetTotal(Math.min(MAX_SHEETS, bagQty(bag))))}` : ""}
                    </div>
                    <div className={cn(FREDOKA, "text-[28px] font-bold leading-none")}>{dollars(sheetTotal(Math.min(MAX_SHEETS, bagQty(bag))))}</div>
                  </div>
                  {bagQty(bag) > MAX_SHEETS && <p className="mt-1 text-[12px] text-[#A3124B]">Up to {MAX_SHEETS} sheets per order.</p>}
                  <div className="mt-3">
                    {giftPays ? (
                      <button onClick={giftBag} disabled={buying || bagQty(bag) > MAX_SHEETS} className="flex h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-[#C2185B] text-[17px] font-bold text-white disabled:opacity-60">
                        {buying ? <LoaderCircle className="animate-spin" size={19} /> : <ShoppingBag size={19} />} Check out
                      </button>
                    ) : bagQty(bag) <= MAX_SHEETS ? (
                      <SheetCheckout k={p.k} cart={toCart(bag)} amount={sheetTotal(bagQty(bag))} sheets={bagQty(bag)} email={p.email} onPaid={() => paidFor(true)} />
                    ) : null}
                  </div>
                  {error && !needInfo && !pay && <p className="mt-2 rounded-xl bg-[#FDE8EF] px-3 py-2 text-center text-[13px] font-semibold text-[#A3124B]">{error}</p>}
                </div>
              )}
              {/* their other sheets: one tap adds each, without leaving */}
              {(() => {
                const more = items.map((x) => lineOf(x.c)).filter((l): l is BagLine => !!l && !bag.some((b) => b.key === l.key)).slice(0, 12);
                const n = bagQty(bag);
                if (!more.length || n >= MAX_SHEETS) return null;
                return (
                  <section className="mt-5">
                    <h2 className={cn(FREDOKA, "text-[18px] font-semibold")}>{n ? "Add another" : "Tap to add"}</h2>
                    {n > 0 && n < 3 && <p className="text-[13px] font-semibold text-[#2E7D4F]">{n + 1} sheets for {dollars(sheetTotal(n + 1))}{(n + 1) * sheetTotal(1) > sheetTotal(n + 1) ? ` (save ${dollars((n + 1) * sheetTotal(1) - sheetTotal(n + 1))})` : ""}</p>}
                    <div className="-mx-4 mt-2 flex gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none]">
                      {more.map((l) => (
                        <button key={l.key} onClick={() => addToBag(l)} aria-label={`Add ${l.label} to the bag`} className="relative w-[92px] shrink-0 text-left">
                          <SmartImage src={l.preview!} w={320} lazy className="aspect-[1170/2010] w-full rounded-lg bg-white shadow-sm ring-1 ring-black/5" />
                          <span className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-[#C2185B] text-white shadow"><Plus size={18} strokeWidth={2.8} /></span>
                          <span className="mt-1 block truncate text-[12px] font-bold">{l.label}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                );
              })()}
              <button onClick={() => setView("create")} className="mt-3 flex h-11 w-full items-center justify-center gap-1.5 rounded-2xl border-2 border-[#E2DCEB] bg-white text-[15px] font-bold">
                <Plus size={17} /> Make a new sheet
              </button>
            </main>
          )}
        </motion.div>
      </AnimatePresence>

      {/* added: a little note above the tabs that points at Shop */}
      <AnimatePresence>
        {added && (view === "sheet" || view === "library") && (
          <motion.button
            initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 16, opacity: 0 }}
            onClick={() => setView("shop")}
            className="fixed inset-x-0 bottom-[calc(80px+max(14px,env(safe-area-inset-bottom)))] z-40 mx-auto flex h-11 w-fit items-center gap-2 rounded-full bg-[#2E7D4F] px-4 text-[14px] font-bold text-white shadow-lg"
          >
            <Check size={16} /> Added · {bagQty(bag)} in your bag · <span className="underline">Shop</span>
          </motion.button>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {editing && (
          <Panel onClose={() => setEditing(null)} title={editing.mode === "rename" ? "Rename" : editing.mode === "delete" ? "Delete this sheet?" : editing.label}>
            {editing.mode === "menu" && (
              <div className="space-y-2">
                {editing.kind === "sheet" && (() => {
                  const sh = sheets.find((x) => x.id === Number(editing.id));
                  return sh ? (
                    <button onClick={() => openShare(sh)} className="flex h-12 w-full items-center gap-2.5 rounded-2xl bg-[#FDE8EF] px-4 text-[16px] font-bold text-[#C2185B]"><Send size={18} /> Send to {nameFromLabel(sh.label) || "them"}</button>
                  ) : null;
                })()}
                <button onClick={() => setEditing({ ...editing, mode: "rename" })} className="flex h-12 w-full items-center gap-2.5 rounded-2xl bg-[#F4F2F7] px-4 text-[16px] font-bold"><Pencil size={18} /> Rename</button>
                <button onClick={() => setEditing({ ...editing, mode: "delete" })} className="flex h-12 w-full items-center gap-2.5 rounded-2xl bg-[#FDE8EF] px-4 text-[16px] font-bold text-[#A3124B]"><Trash2 size={18} /> Delete</button>
              </div>
            )}
            {editing.mode === "rename" && (
              <form onSubmit={(e) => { e.preventDefault(); if (editLabel.trim()) editSheet("rename"); }} className="space-y-2.5">
                <input autoFocus value={editLabel} onChange={(e) => setEditLabel(e.target.value)} maxLength={60} className="h-12 w-full rounded-xl border-2 border-[#E2DCEB] bg-white px-3 text-[16px] outline-none focus:border-[#C2185B]" aria-label="Sheet name" />
                <button disabled={!editLabel.trim()} className="h-12 w-full rounded-2xl bg-[#C2185B] font-bold text-white disabled:opacity-50">Save</button>
              </form>
            )}
            {editing.mode === "delete" && (
              <>
                <p className="text-[15px] text-[#4A4560]">&ldquo;{editing.label}&rdquo; will be removed from your stickers{editing.kind === "sheet" ? ", with all its versions" : ""}. Changed your mind later? Message us and we can bring it back.</p>
                <button onClick={() => editSheet("delete")} className="mt-3 h-12 w-full rounded-2xl bg-[#A3124B] font-bold text-white">Delete</button>
                <button onClick={() => setEditing(null)} className="mt-2 h-12 w-full rounded-2xl border-2 border-[#E2DCEB] bg-white font-bold">Keep it</button>
              </>
            )}
            {error && <p className="mt-2 rounded-xl bg-[#FDE8EF] px-3 py-2 text-center text-[13px] font-semibold text-[#A3124B]">{error}</p>}
          </Panel>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {sharing && (
          <Panel onClose={() => setSharing(null)} title={sharing.made ? `Sent to ${sharing.made.name}` : "Send it to them"}>
            {!sharing.made ? (
              <form onSubmit={(e) => { e.preventDefault(); sendShare(); }} className="space-y-2.5">
                <p className="text-[14px] text-[#4A4560]">They get a link to this sheet. One tap and it&apos;s on their own page, where they can change it, make more of themselves and order it.</p>
                <input autoFocus value={sharing.name} onChange={(e) => setSharing({ ...sharing, name: e.target.value })} maxLength={30} placeholder="Their first name" aria-label="Their first name" className="h-12 w-full rounded-xl border-2 border-[#E2DCEB] bg-white px-3 text-[16px] outline-none focus:border-[#C2185B]" />
                <button disabled={sharing.busy || !sharing.name.trim()} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#C2185B] font-bold text-white disabled:opacity-50">
                  {sharing.busy ? <LoaderCircle size={18} className="animate-spin" /> : <><Send size={17} /> Send to {sharing.name.trim() || "them"}</>}
                </button>
              </form>
            ) : (
              <div className="space-y-2">
                <p className="break-all rounded-xl bg-[#F4F2F7] px-3 py-2 text-[13px] text-[#4A4560]">{sharing.made.text}</p>
                {typeof navigator !== "undefined" && !!navigator.share && (
                  <button onClick={() => navigator.share({ title: "Your sticker sheet", text: sharing.made!.text }).catch(() => {})} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#C2185B] font-bold text-white"><Send size={17} /> Share again</button>
                )}
                <button onClick={() => copyShare(sharing.made!)} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#1E1B2E] font-bold text-white"><Copy size={17} /> {sharing.copied ? "Copied ✓" : "Copy link"}</button>
                <a href={`sms:?&body=${encodeURIComponent(sharing.made.text)}`} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 border-[#E2DCEB] bg-white font-bold"><MessageCircle size={17} /> Text it</a>
                {sharing.made.claimed && <p className="text-center text-[13px] font-semibold text-[#2E7D4F]">{sharing.made.name} already joined ✓</p>}
              </div>
            )}
            {error && <p className="mt-2 rounded-xl bg-[#FDE8EF] px-3 py-2 text-center text-[13px] font-semibold text-[#A3124B]">{error}</p>}
          </Panel>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {(needInfo || pay) && (
          <Panel onClose={() => { setNeedInfo(false); setPay(null); setError(null); }} title={pay ? "Buy now" : "Who's it for?"}>
            {!pay && needInfo && (
              <>
                <p className="text-[14px] text-[#4A4560]">The name goes on top of the sheet.</p>
                <NameOnly name={name} setName={setName} onDone={(nm) => { titleRef.current = nm; setName(nm); setNeedInfo(false); buyNow(pendingBuy.current, true); }} />
              </>
            )}
            {pay && (
              <>
                <div className="mb-3 flex items-center gap-3">
                  {pay.preview && <SmartImage src={(pay.sheet && sheets.find((x) => x.id === pay.sheet)?.sheetUrl) || pay.preview} w={320} className="h-[86px] w-[50px] shrink-0 rounded-md bg-white shadow-sm ring-1 ring-black/5" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-bold">{pay.label}</p>
                    <p className={cn(FREDOKA, "text-[24px] font-bold leading-tight")}>{dollars(sheetTotal(pay.qty))}</p>
                    {pay.qty < 3 && <p className="text-[12px] font-semibold text-[#2E7D4F]">{pay.qty + 1} for {dollars(sheetTotal(pay.qty + 1))}</p>}
                  </div>
                  <Stepper small value={pay.qty} onChange={(n) => setPay({ ...pay, qty: Math.max(1, Math.min(MAX_SHEETS, n)) })} />
                </div>
                {buying ? (
                  <p className="flex h-[54px] items-center justify-center gap-2 text-[14px] font-bold text-[#6B6580]"><LoaderCircle className="animate-spin" size={18} /> Putting your name on it…</p>
                ) : (
                  <SheetCheckout k={p.k} cart={toCart([pay])} amount={sheetTotal(pay.qty)} sheets={pay.qty} email={p.email} onPaid={() => paidFor(false)} />
                )}
              </>
            )}
            {error && <p className="mt-2 rounded-xl bg-[#FDE8EF] px-3 py-2 text-center text-[13px] font-semibold text-[#A3124B]">{error}</p>}
          </Panel>
        )}
      </AnimatePresence>
      {hasStuff && <TabBar view={view} onTab={setView} bag={bagQty(bag)} />}
      <AnimatePresence>
        {design && (
          <DesignChat
            k={p.k}
            open={design}
            sheets={sheets}
            onSheet={(sh) => {
              // a sheet the chat made from one of theirs is its newest version: the others step back
              if (sh.groupId && sh.groupId !== sh.id) setSheets((all) => all.map((x) => ((x.groupId ?? x.id) === sh.groupId ? { ...x, active: false } : x)));
              upsert(sh);
              if (sh.groupId && sh.groupId !== sh.id) setCurrent({ kind: "sheet", id: sh.id });
            }}
            onOrder={(id) => {
              // the chat's own history entry becomes the Library, with the sheet on top of it
              const own = !!window.history.state?.design;
              setDesign(null);
              if (own) {
                swap({ v: "library" });
                push({ v: "sheet", g: `s${sheets.find((x) => x.id === id)?.groupId ?? id}` });
                libScroll.current = 0;
                show({ kind: "sheet", id });
                setViewState("sheet");
                window.scrollTo({ top: 0 });
              } else openSheet({ kind: "sheet", id });
            }}
            onAccount={() => setOverlay("contact")}
            onClose={() => setDesign(null)}
          />
        )}
      </AnimatePresence>
      {overlays}
      <NameWatcher name={name} onSettled={retitle} />
    </div>
  );
}

// ---------------------------------------------------------------- top bar

export function TopBar({ onProfile }: { onProfile: () => void }) {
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

/** Swipe left/right here for the next/previous sheet. The before/after slider's own handle keeps its drag. */
function SwipeArea({ children, onStep, prev, next }: { children: React.ReactNode; onStep?: (d: 1 | -1) => void; prev: boolean; next: boolean }) {
  const drag = useDragControls();
  const moved = useRef(false);
  return (
    <motion.div
      drag={onStep ? "x" : false}
      dragListener={false}
      dragControls={drag}
      dragDirectionLock
      dragSnapToOrigin
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={{ left: next ? 0.6 : 0.12, right: prev ? 0.6 : 0.12 }}
      style={{ touchAction: "pan-y" }}
      onPointerDown={(e) => {
        moved.current = false;
        if (onStep && !(e.target as Element).closest("[data-handle]")) drag.start(e);
      }}
      onDragStart={() => { moved.current = true; }}
      onDragEnd={(_, i) => {
        if (!onStep || Math.abs(i.offset.x) < Math.abs(i.offset.y)) return;
        if ((i.offset.x < -60 || i.velocity.x < -450) && next) onStep(1);
        else if ((i.offset.x > 60 || i.velocity.x > 450) && prev) onStep(-1);
      }}
      // a swipe isn't a tap on the slider or a button
      onClickCapture={(e) => { if (moved.current) { e.stopPropagation(); e.preventDefault(); moved.current = false; } }}
    >
      {children}
    </motion.div>
  );
}

/** Tabs slide in from the side they're on. */
export const SLIDE = {
  enter: (d: number) => ({ x: d === 0 ? 0 : `${d * 100}%`, opacity: d === 0 ? 0 : 1 }),
  center: { x: 0, opacity: 1 },
  exit: (d: number) => ({ x: d === 0 ? 0 : `${-d * 100}%`, opacity: d === 0 ? 0 : 1 }),
};

const TAB_ITEMS: { v: View; label: string; Icon: LucideIcon }[] = [
  { v: "library", label: "Library", Icon: LibraryIcon },
  { v: "create", label: "Create", Icon: Camera },
  { v: "shop", label: "Shop", Icon: ShoppingBag },
];

export function TabBar({ view, onTab, bag }: { view: View; onTab: (v: View) => void; bag: number }) {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 px-4 pb-[max(14px,env(safe-area-inset-bottom))]" aria-label="Sections">
      <div className="mx-auto flex max-w-[360px] rounded-full bg-[#1E1B2E]/95 p-1.5 shadow-[0_12px_32px_rgba(30,27,46,0.35)] backdrop-blur-md">
        {TAB_ITEMS.map(({ v, label, Icon }) => {
          const on = view === v || (v === "library" && view === "sheet");
          return (
            <button key={v} onClick={() => onTab(v)} aria-current={on ? "page" : undefined} className="relative flex h-12 flex-1 items-center justify-center gap-1.5 rounded-full text-[14px] font-bold">
              {on && <motion.span layoutId="tab-pill" className="absolute inset-0 rounded-full bg-white" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
              <span className={cn("relative flex items-center gap-1.5", on ? "text-[#1E1B2E]" : "text-white/75")}>
                <Icon size={18} strokeWidth={2.3} /> {label}
                {v === "shop" && bag > 0 && <motion.span key={bag} initial={{ scale: 1.8 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 500, damping: 15 }} className="rounded-full bg-[#C2185B] px-1.5 text-[11px] leading-[18px] text-white">{bag}</motion.span>}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

// ---------------------------------------------------------------- the countdown while we draw them

const LINES = ["The crew is warming up…", "Sketching your smile…", "Finding your best angle…", "Drawing you twelve ways at once…", "Mixing the colors…", "Adding the sparkle…", "The crew wants to meet you…", "Almost time for the big reveal…"];

function Waiting({ k, making, account, mustSave, name, setName, onSaved, onBack, onRetry }: {
  k: string; making: Making; account: boolean; mustSave?: boolean; name: string; setName: (s: string) => void; onSaved: (name: string | null) => void; onBack: () => void; onRetry?: () => void;
}) {
  const ready = !!making.sheet && making.phase !== "error";
  const [n, setN] = useState(20);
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
            <p className={cn(FREDOKA, "text-[26px] font-semibold")}>{making.offline ? "Waiting for your signal" : <>Hmm, that one didn&apos;t work</>}</p>
          ) : (
            <>
              {ready && mustSave ? (
                <motion.p initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className={cn(FREDOKA, "text-[30px] font-bold leading-tight text-[#C2185B]")}>
                  Your cartoon is ready!
                </motion.p>
              ) : (
                <>
                  <motion.div key={n} initial={{ scale: 1.25, opacity: 0.4 }} animate={{ scale: 1, opacity: 1 }} className={cn(FREDOKA, "text-[76px] font-bold leading-none text-[#C2185B] tabular-nums")}>
                    {n > 0 ? n : "✦"}
                  </motion.div>
                  <AnimatePresence mode="wait">
                    <motion.p key={n > 0 ? line : "x"} className="mt-1 text-[17px] font-bold text-[#4A4560]" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
                      {making.weak ? WEAK : n > 0 ? LINES[line] : "Any second now…"}
                    </motion.p>
                  </AnimatePresence>
                </>
              )}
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
            <h2 className={cn(FREDOKA, "text-[19px] font-semibold")}>{mustSave ? (ready ? "Add your name and email to see it" : "While we draw you: who's it for?") : "Add your name to put it on your sheet"}</h2>
            <p className="text-[13px] text-[#6B6580]">{mustSave ? "Your name goes on top of your sheet, and your email keeps your stickers saved." : "And your email so we can save your stickers and send your order."}</p>
            <GoogleButton k={k} className="mt-3" />
            <div className="my-2 text-center text-[12px] font-semibold text-[#6B6580]">or type it in</div>
            <ContactForm k={k} name={name} setName={setName} cta={mustSave ? (ready ? "Show me my stickers" : "Save and reveal when ready") : "Save my stickers"} onSaved={(nm) => { setSaved(true); onSaved(nm); }} />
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

/** The name going on the sheet being made, with a pencil: tap it to type another one, right there. */
function NameEdit({ name, onChange }: { name: string; onChange?: (t: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null); // the text while they type
  if (!onChange) return <>{name}</>;
  if (draft !== null)
    return (
      <input
        autoFocus
        value={draft}
        maxLength={24}
        size={Math.max(4, draft.length + 1)}
        aria-label="Name on the sheet"
        autoComplete="off"
        autoCapitalize="words"
        enterKeyHint="done"
        onFocus={(e) => e.target.select()}
        onChange={(e) => { setDraft(e.target.value); onChange(e.target.value); }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        onBlur={() => setDraft(null)}
        className="max-w-[240px] border-b-2 border-[#C2185B] bg-transparent text-center text-inherit outline-none"
      />
    );
  return (
    <button type="button" onClick={() => setDraft(name)} aria-label="Change the name on the sheet" className="inline-flex items-center gap-1.5">
      {name}
      <Pencil size={16} className="shrink-0 text-[#6B6580]" />
    </button>
  );
}

/** Their photo in a spinning rainbow ring, with cartoon characters (invented people, our style previews) dancing around it like the booth's hosts, and sticker shapes in between. */
const DANCERS = ["/styles/dancer-default.webp", "/styles/dancer-chibi.webp", "/styles/dancer-yellow.webp", "/styles/dancer-retro.webp"];
function Orbit({ photo }: { photo: string | null }) {
  const shapes = [Star, Heart, Sparkle, Note];
  const ring: ({ kind: "dancer"; src: string } | { kind: "shape"; S: typeof Star })[] = DANCERS.flatMap((src, i) => [{ kind: "dancer" as const, src }, { kind: "shape" as const, S: shapes[i] }]);
  return (
    <div className="relative mx-auto mt-2 flex aspect-square w-[min(86vw,340px)] items-center justify-center">
      <motion.div className="absolute inset-0" animate={{ rotate: 360 }} transition={{ duration: 18, repeat: Infinity, ease: "linear" }}>
        {ring.map((r, i) => {
          const ang = (i / ring.length) * Math.PI * 2 - Math.PI / 2;
          const w = r.kind === "dancer" ? 27 : 15;
          return (
            <motion.div
              key={i}
              className="absolute"
              style={{ width: `${w}%`, left: `${(50 + Math.cos(ang) * 40 - w / 2).toFixed(2)}%`, top: `${(50 + Math.sin(ang) * 40 - w / 2).toFixed(2)}%` }}
              animate={r.kind === "dancer" ? { rotate: [-360 - 8, -360 + 8, -360 - 8], y: [0, -14, 0], scaleY: [1, 0.94, 1] } : { rotate: -360, y: [0, -8, 0], scale: [1, 1.1, 1] }}
              transition={
                r.kind === "dancer"
                  ? { rotate: { duration: 0.9 + (i % 3) * 0.15, repeat: Infinity, ease: "easeInOut" }, y: { duration: 0.45 + (i % 3) * 0.08, repeat: Infinity, ease: "easeOut" }, scaleY: { duration: 0.45 + (i % 3) * 0.08, repeat: Infinity } }
                  : { rotate: { duration: 18, repeat: Infinity, ease: "linear" }, y: { duration: 0.8 + i * 0.1, repeat: Infinity }, scale: { duration: 1.2 + i * 0.1, repeat: Infinity } }
              }
            >
              {r.kind === "dancer" ? (
                // the ring spins one way and each dancer counter-spins, so they stay upright and bop
                <motion.div animate={{ rotate: -360 }} transition={{ duration: 18, repeat: Infinity, ease: "linear" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={r.src} alt="" className="h-auto w-full drop-shadow-[0_6px_8px_rgba(30,27,46,0.28)]" />
                </motion.div>
              ) : (
                <r.S color={BRAND[i % BRAND.length]} />
              )}
            </motion.div>
          );
        })}
      </motion.div>
      <motion.div className="absolute rounded-full p-[6px]" style={{ width: "62%", aspectRatio: "1", background: "conic-gradient(#C2185B, #FF9F43, #FECA57, #2ED573, #45C4FF, #7C5CFC, #C2185B)" }} animate={{ rotate: 360 }} transition={{ duration: 2.6, repeat: Infinity, ease: "linear" }}>
        <div className="h-full w-full rounded-full bg-white" />
      </motion.div>
      {photo ? (
        <SmartImage src={photo} w={480} alt="Your photo" className="absolute aspect-square w-[56%] overflow-hidden rounded-full" imgClassName="object-cover" />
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

/** "Printed" (×n) once a sheet has gone to the printer. */
function PrintedBadge({ n }: { n: number }) {
  if (!n) return null;
  return <span className="shrink-0 rounded-full bg-[#E7F6EC] px-2 py-0.5 text-[11px] font-bold text-[#2E7D4F]">Printed{n > 1 ? ` ×${n}` : ""}</span>;
}

// ---------------------------------------------------------------- versions

/** A sheet's versions, one per page like phone home screens: swipe, see which is in use, pick or delete. */
/** A sheet sized so the whole thing fits on the phone screen at once (between the top bar and the tabs). */
const SHEET_FIT: React.CSSProperties = { height: "min(calc(100svh - 196px), calc((min(100vw, 448px) - 40px) * 2010 / 1170))", aspectRatio: "1170 / 2010", maxWidth: "100%" };

function VersionCarousel({ versions, current, drafts, onUse, onDelete, onZoom }: {
  versions: HomeSheet[]; current: number; drafts: Set<number>; onUse: (id: number) => void; onDelete: (id: number) => void; onZoom: (url: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(() => Math.max(0, versions.findIndex((v) => v.id === current)));
  // open on the version being looked at
  useEffect(() => {
    const el = box.current;
    const i = versions.findIndex((v) => v.id === current);
    if (el && i >= 0) {
      // land exactly on its page, also once the page has laid out and the pictures have loaded
      const go = () => {
        el.scrollLeft = i * el.clientWidth;
      };
      go();
      const ts = [60, 300, 900].map((ms) => setTimeout(go, ms));
      setPage(i);
      return () => ts.forEach(clearTimeout);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [versions.length, current]);
  const onScroll = () => {
    const el = box.current;
    if (!el) return;
    const i = Math.round(el.scrollLeft / el.clientWidth);
    if (i !== page && versions[i]) setPage(i);
  };
  return (
    <div className="mx-auto w-full max-w-[360px]">
      <div ref={box} onScroll={onScroll} className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {versions.map((v, i) => (
          <div key={v.id} className="w-full shrink-0 snap-center px-1">
            <div className="relative mx-auto" style={SHEET_FIT}>
              {v.sheetUrl && !drafts.has(v.id) ? (
                <button onClick={() => onZoom(v.sheetUrl!)} className="block h-full w-full" aria-label="See the sheet bigger">
                  <SmartImage src={v.sheetUrl} w={800} lazy={v.id !== current} alt={`Version ${i + 1}`} className="h-full w-full rounded-[22px] bg-white shadow-[0_10px_28px_rgba(30,27,46,0.18)]" imgClassName="rounded-[22px]" />
                </button>
              ) : (
                <DraftCard v={v} />
              )}
              <button onClick={() => onDelete(v.id)} aria-label={`Delete version ${i + 1}`} className="absolute -right-1 -top-1 flex h-8 w-8 items-center justify-center rounded-full bg-[#1E1B2E]/85 text-white shadow"><X size={15} /></button>
              <div className="absolute -left-1 -top-1 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold shadow ring-1 ring-black/5">Version {i + 1}</div>
            </div>
            <div className="mt-2 flex justify-center">
              {drafts.has(v.id) || !v.sheetUrl ? (
                <span className="flex h-10 items-center gap-1.5 rounded-full bg-[#F4F0FA] px-4 text-[14px] font-bold text-[#6B6580]"><LoaderCircle size={16} className="animate-spin" /> Drafting…</span>
              ) : v.active !== false ? (
                <span className="flex h-10 items-center gap-1.5 rounded-full bg-[#E7F6EC] px-4 text-[14px] font-bold text-[#2E7D4F]"><Check size={16} /> In use</span>
              ) : (
                <button onClick={() => onUse(v.id)} className="h-10 rounded-full bg-[#1E1B2E] px-5 text-[14px] font-bold text-white">Use this one</button>
              )}
            </div>
            {v.feedback && <p className="mt-1 truncate px-3 text-center text-[12px] text-[#6B6580]">&ldquo;{v.feedback}&rdquo;</p>}
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-center gap-1.5" aria-hidden="true">
        {versions.map((v, i) => <span key={v.id} className={cn("h-2 rounded-full transition-all", i === page ? "w-5 bg-[#1E1B2E]" : "w-2 bg-[#CFC8DA]")} />)}
      </div>
    </div>
  );
}

/** A draft filling in: its 12 stickers pop in as they're drawn. */
function DraftCard({ v }: { v: HomeSheet }) {
  const all = [v.hero, ...v.poses];
  const done = all.filter(Boolean).length;
  return (
    <div className="relative h-full w-full overflow-hidden rounded-[22px] bg-white p-[5%] shadow-[0_14px_40px_rgba(30,27,46,0.18)]">
      <motion.div className="absolute inset-0 bg-gradient-to-r from-transparent via-[#FDE8EF]/70 to-transparent" animate={{ x: ["-100%", "100%"] }} transition={{ duration: 1.6, repeat: Infinity, ease: "linear" }} />
      <p className={cn(FREDOKA, "relative text-center text-[18px] font-bold text-[#C2185B]")}>{done >= 12 ? "Laying it out…" : `Drawing ${done}/12…`}</p>
      <div className="relative mt-[4%] grid grid-cols-3 grid-rows-4 gap-[3%]" style={{ height: "86%" }}>
        {all.map((u, i) => (
          <div key={i} className="flex items-center justify-center">
            {u ? (
              <motion.div initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 220, damping: 14 }} className="h-full w-full"><SmartImage src={u} w={320} className="h-full w-full" /></motion.div>
            ) : (
              <motion.div className="h-[80%] w-[80%] rounded-2xl bg-[#F4F0FA]" animate={{ opacity: [0.4, 1, 0.4] }} transition={{ duration: 1.2, repeat: Infinity, delay: (i % 4) * 0.15 }} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Type (or say) what should change on this sheet. */
function EditBox({ k, busy, note, onSubmit }: { k: string; busy: boolean; note: string | null; onSubmit: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState("");
  const [rec, setRec] = useState<"idle" | "rec" | "busy">("idle");
  const recRef = useRef<MediaRecorder | null>(null);
  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    if (await onSubmit(t)) setText("");
  };
  const mic = async () => {
    if (rec === "rec") return recRef.current?.stop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => chunks.push(e.data);
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setRec("busy");
        try {
          const blob = new Blob(chunks, { type: mr.mimeType || "audio/webm" });
          const audio = await new Promise<string>((res) => {
            const fr = new FileReader();
            fr.onload = () => res(String(fr.result));
            fr.readAsDataURL(blob);
          });
          const r = await post<{ said?: string }>("/api/me/talk", { k, audio });
          if (r.said) setText((t0) => (t0 ? `${t0} ${r.said}` : r.said!));
        } catch {}
        setRec("idle");
      };
      recRef.current = mr;
      mr.start();
      setRec("rec");
    } catch {
      setRec("idle");
    }
  };
  return (
    <section className="mx-auto mt-4 max-w-[360px]" aria-label="Change this sheet">
      <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex items-end gap-2 rounded-[22px] bg-white p-2 shadow-sm ring-1 ring-black/5">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={2}
          maxLength={400}
          placeholder="What should change? e.g. swap sticker 6 for her surfing, make the title gold"
          className="min-h-[52px] flex-1 resize-none rounded-xl bg-transparent px-2 py-1.5 text-[16px] outline-none"
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
          aria-label="What should change"
        />
        <button type="button" onClick={mic} disabled={busy || rec === "busy"} aria-label={rec === "rec" ? "Stop and use what I said" : "Say it"} className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-full", rec === "rec" ? "animate-pulse bg-[#A3124B] text-white" : "bg-[#F4F0FA] text-[#1E1B2E]")}>
          {rec === "busy" ? <LoaderCircle size={18} className="animate-spin" /> : <Mic size={18} />}
        </button>
        <button type="submit" disabled={busy || !text.trim()} aria-label="Make this change" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#C2185B] text-white disabled:opacity-40">
          {busy ? <LoaderCircle size={18} className="animate-spin" /> : <ArrowUp size={20} strokeWidth={2.6} />}
        </button>
      </form>
      {note && <p className="mt-1.5 px-2 text-center text-[13px] font-semibold text-[#4A4560]">{note}</p>}
      <p className="mt-1 text-center text-[12px] text-[#6B6580]">Each change makes a new draft above. Pick the one you like with <b>Use this one</b>.</p>
    </section>
  );
}

// ---------------------------------------------------------------- the reveal

/** No real photo to compare with: just their big cartoon. */
function BigCartoon({ src }: { src: string }) {
  return (
    <section className="pt-3" aria-label="Your cartoon">
      <motion.div initial={{ scale: 0.94, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 200, damping: 18 }} className="mx-auto aspect-square w-full max-w-[360px] overflow-hidden rounded-[28px] border-[5px] border-white bg-white shadow-[0_14px_40px_rgba(30,27,46,0.18)]">
        <SmartImage src={src} w={800} alt="Your cartoon" className="h-full w-full p-3" />
      </motion.div>
    </section>
  );
}

function RevealCard({ photo, hero, big, name, onName, onPlayed }: { photo: string; hero: string; big: boolean; name: string; onName?: (t: string) => void; onPlayed: () => void }) {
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
            {name ? <>Look at you, <span className="text-[#C2185B]"><NameEdit name={name} onChange={onName} /></span>{onName ? "" : "!"}</> : <>Look at <span className="text-[#C2185B]">you</span>!</>}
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
          <ImageRevealSlider beforeSrc={small(photo, 800)} afterSrc={small(hero, 800)} altBefore="Photo" altAfter="Cartoon" height={side} sweep={big} onLoaded={big ? onPlayed : undefined} noHint={!big} initial={big ? 1 : 55} afterBg="#FFFFFF" className="!rounded-[28px] border-[5px] border-white shadow-[0_14px_40px_rgba(30,27,46,0.18)]" />
        </motion.div>
      )}
      {big && <p className="mt-2 text-center text-[13px] font-semibold text-[#6B6580]">Your sticker sheet is coming together below ↓</p>}
    </section>
  );
}

/** The sheet filling in, laid out like the printed party sheet: trim, their name, 12 stickers popping in. */
function SheetBuilding({ sheet, name, phase, error, weak, onRetry }: { sheet: HomeSheet; name: string; phase: Making["phase"]; error?: string; weak?: boolean; onRetry: () => void }) {
  const all = [sheet.hero, ...sheet.poses].slice(0, 12);
  const done = all.filter(Boolean).length;
  const { frame, tag } = partyTheme(sheet.theme);
  const css = (c: number[]) => `rgb(${c.join(",")})`;
  return (
    <div className="mx-auto w-full max-w-[340px]">
      <div className="relative aspect-[1170/2010] w-full rounded-[22px] p-[3.5%] shadow-[0_14px_40px_rgba(30,27,46,0.18)]" style={{ background: css(frame.outer) }}>
        <div className="pointer-events-none absolute inset-[1.4%] rounded-[19px] border-[3px] border-dotted" style={{ borderColor: css(frame.dot) }} />
        <div className="relative flex h-full flex-col rounded-[16px] bg-white px-[4%] pb-[4%] pt-[3%]">
          <div className="flex h-[12%] items-center justify-center">
            <span className={cn(FREDOKA, "max-w-full truncate bg-gradient-to-b from-[#FF6BB5] to-[#C2185B] bg-clip-text", name.length > 12 ? "text-[22px]" : "text-[34px]", "font-bold text-transparent [-webkit-text-stroke:1px_rgba(255,255,255,0.6)]")} style={isSceneTheme(sheet.theme) ? { backgroundImage: "none", backgroundColor: css(frame.outer) } : undefined}>{name || "Your name"}</span>
          </div>
          <div className="grid flex-1 grid-cols-3 grid-rows-4 gap-[2%]">
            {all.map((u, i) => (
              <div key={i} className="relative flex items-center justify-center">
                {u ? (
                  <motion.div initial={{ scale: 0, rotate: -14, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }} transition={{ type: "spring", stiffness: 210, damping: 13 }} className="absolute inset-0"><SmartImage src={u} w={320} className="h-full w-full" imgClassName="drop-shadow-[0_3px_4px_rgba(30,27,46,0.25)]" /></motion.div>
                ) : (
                  <motion.div className="h-[86%] w-[86%] rounded-2xl bg-[#F4F0FA]" animate={{ opacity: [0.5, 1, 0.5] }} transition={{ duration: 1.3, repeat: Infinity, delay: (i % 4) * 0.18 }} />
                )}
              </div>
            ))}
          </div>
          <div className="mx-auto mt-[2%] rounded-full px-3 py-0.5 text-[10px] font-bold" style={{ background: css(tag.fill), color: css(tag.text) }}>@mesticker.fun</div>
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
            <p className="mt-1.5 text-[13px] font-bold text-[#6B6580]">{weak ? WEAK : phase === "finishing" ? "Putting your sheet together…" : `Drawing sticker ${Math.min(12, done + 1)} of 12…`}</p>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- order bits

/** Buy now (pays right here) or drop it in the bag. */
function BuyRow({ free, inBag, busy, onBuy, onBag, className }: { free: boolean; inBag: number; busy: boolean; onBuy: () => void; onBag: () => void; className?: string }) {
  return (
    <div className={cn("mx-auto flex max-w-[360px] gap-2.5", className)}>
      <button onClick={onBuy} disabled={busy} className="flex h-[54px] flex-1 items-center justify-center gap-2 rounded-2xl bg-[#C2185B] text-[17px] font-bold text-white shadow-[0_8px_20px_rgba(194,24,91,0.28)] active:scale-[0.98] disabled:opacity-60">
        {busy ? <LoaderCircle className="animate-spin" size={19} /> : <Zap size={18} fill="white" />} {free ? "Get it free" : `Buy now · ${dollars(sheetTotal(1))}`}
      </button>
      <button onClick={onBag} className="flex h-[54px] items-center justify-center gap-1.5 rounded-2xl border-2 border-[#1E1B2E] bg-white px-4 text-[15px] font-bold text-[#1E1B2E] active:scale-[0.98]">
        {inBag ? <><Check size={17} /> In bag ({inBag})</> : <><ShoppingBag size={17} /> Add to bag</>}
      </button>
    </div>
  );
}

function Stepper({ value, onChange, small }: { value: number; onChange: (n: number) => void; small?: boolean }) {
  const b = small ? "h-9 w-9" : "h-11 w-11";
  return (
    <div className="flex items-center rounded-full bg-[#F4F0FA] p-1" role="group" aria-label="How many sheets">
      <button onClick={() => onChange(value - 1)} disabled={value <= 1} aria-label="One fewer sheet" className={cn("flex items-center justify-center rounded-full bg-white shadow-sm disabled:opacity-40", b)}>
        <Minus size={18} strokeWidth={2.6} />
      </button>
      <motion.span key={value} initial={{ scale: 1.3 }} animate={{ scale: 1 }} className={cn(FREDOKA, "text-center font-bold tabular-nums", small ? "w-7 text-[18px]" : "w-9 text-[22px]")} aria-live="polite">{value}</motion.span>
      <button onClick={() => onChange(value + 1)} disabled={value >= MAX_SHEETS} aria-label="One more sheet" className={cn("flex items-center justify-center rounded-full bg-[#1E1B2E] text-white shadow-sm disabled:opacity-40", b)}>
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
        {image && <motion.img initial={{ rotate: -6, y: 20, opacity: 0 }} animate={{ rotate: -3, y: 0, opacity: 1 }} src={small(image, 480)} alt="Your sheet" className="mx-auto mt-4 w-[46%] rounded-2xl bg-white shadow-[0_12px_30px_rgba(30,27,46,0.18)]" />}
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

function Tile({ label, img, art, active, disabled, onClick, compact }: { label: string; img: string | null; art?: { bg: string; fg: string; Icon: LucideIcon }; active: boolean; disabled?: boolean; onClick: () => void; compact?: boolean }) {
  const Icon = art?.Icon ?? Sparkles;
  return (
    <button onClick={onClick} disabled={disabled} className={cn("flex shrink-0 flex-col items-center gap-1 disabled:opacity-50", compact ? "w-[64px]" : "w-[76px]")} aria-pressed={active}>
      <span className={cn("flex items-center justify-center overflow-hidden rounded-2xl bg-white ring-2", compact ? "h-[64px] w-[64px]" : "h-[76px] w-[76px]", active ? "ring-[3px] ring-[#C2185B]" : "ring-[#E2DCEB]")} style={!img && art ? { background: art.bg } : undefined}>
        {img ? <SmartImage src={img} w={320} className="h-full w-full" /> : <Icon style={{ color: art?.fg ?? "#C2185B" }} size={30} strokeWidth={2.2} />}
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
      const r = await post<{ name: string | null; phoneTaken?: boolean; codeSent?: boolean }>("/api/me/contact", { k, name, ...(PHONE ? { phone: contact } : { email: contact }) }, { tries: 3 });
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

/** Library: their original photos, one per sheet; tap one to see the reveal and the sheet, ready to buy. */
type EditTarget = { kind: "sheet" | "party"; id: string; label: string; mode: "menu" | "rename" | "delete" };
function Library({ sheets, party, left, account, inBag, onBag, onOpen, onNew, onAccount, onEdit }: {
  inBag: (c: NonNullable<Current>) => number; onBag: (c: NonNullable<Current>) => void;
  sheets: HomeSheet[]; party: PartySheetCard[]; left: number; account: boolean;
  onOpen: (c: NonNullable<Current>) => void; onNew: () => void; onAccount: () => void; onEdit: (t: EditTarget) => void;
}) {
  const cards = [
    ...sheets.map((s) => ({ key: `s${s.id}`, printed: s.printed ?? 0, edit: { kind: "sheet" as const, id: String(s.id) }, c: { kind: "sheet" as const, id: s.id }, photo: s.hero || s.sheetUrl!, label: s.label ?? styleById(s.look)?.name ?? "Sheet", sheet: s.sheetUrl })),
    ...party.map((x) => ({ key: `p${x.orderId}`, printed: x.printed ?? 0, edit: { kind: "party" as const, id: x.orderId }, c: { kind: "party" as const, orderId: x.orderId }, photo: x.hero || x.url, label: x.event, sheet: x.url })),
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
        <CreateTile onClick={onNew} />
        {!cards.length && <EmptySpot />}
        {cards.map((x, i) => (
          <motion.div key={x.key} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.03 }} className="relative">
          <button
            onClick={() => onOpen(x.c)}
            className="group relative w-full overflow-hidden rounded-2xl bg-white text-left shadow-sm ring-1 ring-black/5 active:scale-[0.98]"
          >
            <SmartImage src={x.photo} w={480} lazy={i > 5} className="aspect-[4/5] w-full bg-white" imgClassName="p-2" />
            {x.sheet && <span className="absolute bottom-9 right-2 block w-[30%] rotate-3"><SmartImage src={x.sheet} w={320} lazy={i > 5} className="aspect-[1170/2010] w-full rounded-md bg-white shadow-md ring-2 ring-white" /></span>}
            <span className="flex items-center gap-1.5 truncate px-2.5 py-2 pr-9 text-[13px] font-bold"><span className="truncate">{x.label}</span></span>
            {x.printed > 0 && <span className="absolute left-2 top-2 flex"><PrintedBadge n={x.printed} /></span>}
          </button>
          <button onClick={() => onBag(x.c)} aria-label={`Add ${x.label} to the bag`} className={cn("absolute right-2 top-2 flex h-9 min-w-9 items-center justify-center gap-1 rounded-full px-2 text-[13px] font-bold shadow-md", inBag(x.c) ? "bg-[#1E1B2E] text-white" : "bg-white text-[#C2185B] ring-1 ring-black/5")}>
            {inBag(x.c) ? <><Check size={15} /> {inBag(x.c)}</> : <ShoppingBag size={17} />}
          </button>
          <button onClick={() => onEdit({ ...x.edit, label: x.label, mode: "menu" })} aria-label={`Rename or delete ${x.label}`} className="absolute bottom-1 right-1 flex h-8 w-8 items-center justify-center rounded-full text-[#6B6580] active:bg-[#F4F2F7]">
            <MoreHorizontal size={18} />
          </button>
          </motion.div>
        ))}
      </div>
      {left < 900 && <p className="mt-6 text-center text-[13px] font-semibold text-[#6B6580]">{left} free {left === 1 ? "sheet" : "sheets"} left · every order unlocks 5 more</p>}
    </main>
  );
}

/** Always the Library's first tile (the size of a sheet card): opens Create. */
export function CreateTile({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex w-full flex-col overflow-hidden rounded-2xl border-2 border-dashed border-[#C2185B] bg-[#FDE8EF] text-[#C2185B] active:scale-[0.98]">
      <span className="flex aspect-[4/5] w-full items-center justify-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#C2185B] text-white shadow-[0_8px_20px_rgba(194,24,91,0.3)]"><Plus size={32} strokeWidth={2.6} /></span>
      </span>
      <span className="w-full py-2 text-center text-[14px] font-bold">Create new</span>
    </button>
  );
}
/** Where their first sheet will go. */
export function EmptySpot() {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl bg-white p-4 text-center shadow-sm ring-1 ring-black/5">
      <p className="text-[15px] font-bold">No sheets yet</p>
      <p className="mt-0.5 text-[13px] text-[#6B6580]">Your first one will show up here.</p>
    </div>
  );
}

type Pick = { id: string; label: string; img: string | null; opts: { style?: string; styleId?: number; label: string } };

/** Create: the camera looking at them, styles below; nothing is drawn until they tap the shutter (3-2-1, flash). */
export function Create({ left, sheets, styles, busy, onShot, onDesign }: {
  left: number; sheets: HomeSheet[]; styles: CustomStyle[]; busy: boolean;
  onShot: (data: string, o: { style?: string; styleId?: number; label: string }) => void; onDesign: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [camErr, setCamErr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const [flash, setFlash] = useState(false);
  const picks: Pick[] = [
    ...OFFERED_STYLES().map((t) => {
      const own = sheets.find((s) => s.look === t.id && s.hero)?.hero ?? null;
      return { id: t.id, label: t.name, img: own ?? `/styles/preview-${t.id}.webp`, opts: { style: t.id, label: t.name } };
    }),
    ...styles.map((c) => ({ id: `style:${c.id}`, label: c.name, img: c.preview, opts: { styleId: c.id, label: c.name } })),
  ];
  const [sel, setSel] = useState(picks[0].id);
  const chosen = picks.find((x) => x.id === sel) ?? picks[0];

  // ask nicely before the phone's own camera prompt (unless they already said yes before)
  const [camOn, setCamOn] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem("ms-cam-ok") === "1") setCamOn(true);
    } catch {}
    navigator.permissions?.query({ name: "camera" as PermissionName }).then((r) => r.state === "granted" && setCamOn(true)).catch(() => {});
  }, []);
  useEffect(() => {
    if (!camOn) return;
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
        try {
          localStorage.setItem("ms-cam-ok", "1");
        } catch {}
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
  }, [camOn]);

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
    onShot(c.toDataURL("image/jpeg", 0.9), chosen.opts);
  };
  const shoot = () => {
    if (count !== null || busy || !ready) return;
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
      onShot(await shrink(f), chosen.opts);
    } catch (e) {
      setCamErr((e as Error).message);
    }
  };

  return (
    <main className="mx-auto max-w-md px-4 pb-[calc(110px+env(safe-area-inset-bottom))] pt-2">
      <div className={cn("relative mx-auto w-full max-w-full overflow-hidden", camOn && !camErr ? "aspect-[4/5] max-h-[calc(100svh-396px)] w-auto" : "h-[clamp(214px,calc(100svh-396px),430px)] max-w-[330px]", "rounded-[28px] bg-[#1E1B2E] shadow-[0_14px_40px_rgba(30,27,46,0.22)]")}>
        {!camErr && <video ref={videoRef} playsInline muted autoPlay onLoadedData={() => setReady(true)} className="h-full w-full -scale-x-100 object-cover" />}
        {camErr && (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-white">
            <Camera size={34} className="opacity-70" />
            <p className="text-[15px]">{camErr}</p>
            <button onClick={() => fileRef.current?.click()} className="h-11 rounded-2xl bg-white px-5 font-bold text-[#1E1B2E]">Upload a photo</button>
          </div>
        )}
        {!camErr && !camOn && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-gradient-to-b from-[#2B1E4A] to-[#1E1B2E] p-4 text-center text-white">
            <Camera size={38} className="[@media(max-height:760px)]:hidden" />
            <p className={cn(FREDOKA, "text-[22px] font-semibold leading-tight")}>Allow your camera to snap a selfie</p>
            <p className="text-[14px] text-white/75">Your phone will ask next. Tap Allow.</p>
            <button onClick={() => setCamOn(true)} className="h-12 rounded-2xl bg-white px-6 text-[16px] font-bold text-[#1E1B2E]">Turn on camera</button>
            <button onClick={() => fileRef.current?.click()} className="text-[14px] font-bold text-white/85 underline underline-offset-2">Upload a photo instead</button>
          </div>
        )}
        {!camErr && camOn && !ready && <div className="absolute inset-0 flex items-center justify-center text-white/80"><LoaderCircle className="animate-spin" size={30} /></div>}
        <AnimatePresence>
          {count !== null && (
            <motion.div key={count} initial={{ scale: 1.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }} className={cn(FREDOKA, "absolute inset-0 flex items-center justify-center text-[120px] font-bold text-white [text-shadow:0_6px_30px_rgba(0,0,0,0.45)]")}>
              {count}
            </motion.div>
          )}
        </AnimatePresence>
        {flash && <motion.div initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ duration: 0.45 }} className="absolute inset-0 bg-white" />}
        {camOn && !camErr && <span className="absolute left-3 top-3 rounded-full bg-black/45 px-3 py-1 text-[12px] font-bold text-white backdrop-blur">{chosen.label}</span>}
      </div>

      <div className="mt-3 flex items-center justify-center gap-6">
        <button onClick={() => fileRef.current?.click()} disabled={busy} className="flex h-12 w-12 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-black/5 disabled:opacity-50" aria-label="Upload a photo">
          <Upload size={20} />
        </button>
        <button onClick={shoot} disabled={busy || !ready || count !== null || left <= 0} className="flex h-[74px] w-[74px] items-center justify-center rounded-full bg-white p-1.5 shadow-[0_8px_24px_rgba(194,24,91,0.35)] ring-4 ring-[#C2185B] disabled:opacity-50" aria-label="Take the photo">
          <span className="h-full w-full rounded-full bg-[#C2185B]" />
        </button>
        <span className="h-12 w-12" aria-hidden="true" />
      </div>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />

      <div className="mt-4 flex items-baseline justify-between">
        <h2 className={cn(FREDOKA, "text-[18px] font-semibold")}>Pick a style</h2>
        {left < 900 && <span className="text-[12px] font-semibold text-[#6B6580]">{left} free {left === 1 ? "sheet" : "sheets"} left</span>}
      </div>
      <div className="-mx-4 mt-2 flex justify-between gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {picks.map((x) => (
          <Tile compact key={x.id} label={x.label} img={x.img} art={TILE_ART[x.id]} active={sel === x.id} onClick={() => setSel(x.id)} />
        ))}
        <button onClick={onDesign} disabled={busy} className="flex w-[64px] shrink-0 flex-col items-center gap-1 disabled:opacity-50">
          <span className="flex h-[64px] w-[64px] items-center justify-center rounded-2xl border-2 border-dashed border-[#C2185B] bg-[#FDE8EF] text-[#C2185B]">
            <Sparkles size={26} />
          </span>
          <span className="text-center text-[11px] font-bold leading-tight">Design with me</span>
        </button>
      </div>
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

export function Panel({ children, onClose, title, tall }: { children: React.ReactNode; onClose: () => void; title: string; tall?: boolean }) {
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

/** Profile: their friendly page link, with a copy button */
function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-4 rounded-2xl border-2 border-[#E2DCEB] bg-white p-3">
      <p className="text-[12px] font-semibold text-[#6B6580]">Your page link (keep it to yourself)</p>
      <div className="mt-1 flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[14px] font-bold">{url.replace(/^https:\/\//, "")}</span>
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            } catch {}
          }}
          className="shrink-0 rounded-full bg-[#1E1B2E] px-3 py-1.5 text-[13px] font-bold text-white"
        >
          {copied ? "Copied ✓" : "Copy"}
        </button>
      </div>
    </div>
  );
}
