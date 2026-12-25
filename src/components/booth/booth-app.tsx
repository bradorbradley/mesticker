"use client";

import { inBoothApp, STAFF_EVENT } from "@/lib/booth-screen";
import { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence, MotionConfig } from "framer-motion";
import { Camera, Check, Mail, Printer, RefreshCw, RotateCcw, Smartphone } from "lucide-react";
import QRCode from "qrcode";
import { eventStyleOptions } from "@/lib/presets";
import {
  BOOTH_FREE_MODE,
  BOOTH_FROM_LABEL,
  BOOTH_STYLE,
  SHEET_DESIGNS,
  SHEETS_PER_CASSETTE,
  STICKERS_PER_SHEET,
  bundlePrice,
  getSheet,
  priceLabel,
  type SheetKind,
} from "@/lib/booth-config";
import { addStickerBorder, composePrintSheet, slotPlacement, trimmedAspect, withNameRibbon } from "@/lib/booth-print";
import { LAYOUTS, SHEET_H, SHEET_W } from "@/lib/sheet-layouts";
import BoothReveal from "./booth-reveal";
import { sounds } from "@/lib/booth-sounds";
import { cn } from "@/lib/utils";
import { track } from "@/lib/track";
import type { PartyEvent } from "@/lib/party-events";
import GuestSignup, { GuestForm, loadSavedGuest, saveGuest, type SavedGuest } from "@/components/booth/guest-signup";
import { EventAttract, EventDone, EventGenerating, EventReveal, EventWait, HostsMascot, primeMusic, type WaitInfo } from "@/components/booth/event-booth";
import BoothCamera from "./booth-camera";
import { Character, Countdown, TurningRays, FlashProvider, Ico, Spark, Spinner, Wordmark, plain, useFlash } from "./flash";
import OperatorPanel, { IMAGE_MODELS, providersFor, type BoothSettings, type GenStats } from "./operator-panel";
import { u } from "./units";
import { WAIT_GAMES, type WaitGameId } from "./games/wait-games";

type Step = "attract" | "camera" | "generating" | "reveal" | "sheets" | "printing" | "done";

/** The two sets of extra stickers made from the photo. */
type VariantKind = "pose" | "face";
/** 7 extras per set: null = still making, false = failed */
type Variants = Record<VariantKind, (string | null | false)[]>;
/**
 * The event this page is for (/booth/<slug>), set once by BoothApp. Event sheets use their own
 * layout (logo on top, 8 themed poses) and their own artwork.
 */
let ACTIVE_EVENT: PartyEvent | null = null;
const EXTRAS = 7;
/** event poses, plus the guest-with-the-hosts sticker as the last "pose" */
/** the event's sheet ideas: its poses (some slots swapped for a random alternative, so sheets differ), then the group sticker */
const eventIdeas = () => {
  const ev = ACTIVE_EVENT;
  if (!ev?.poses) return null;
  const pick = (i: number, base: string) => {
    const opts = [base, ...(ev.poseAlts?.[i] ?? [])];
    return opts[Math.floor(Math.random() * opts.length)];
  };
  return [...ev.poses.map((p, i) => pick(i, p)), ...(ev.groups ?? []).map((g) => g.idea)];
};
const slotsOf = (kind: VariantKind) => Array.from({ length: kind === "pose" && ACTIVE_EVENT?.poses ? eventIdeas()!.length : EXTRAS }, (_, i) => i);
/** a group sticker draws the guest with the hosts (or the cameo, e.g. Santa) from their own images */
const groupRefs = (kind: VariantKind, i: number) => {
  const ev = ACTIVE_EVENT;
  const g = kind === "pose" && ev?.poses ? ev.groups?.[i - ev.poses.length] : undefined;
  if (!g || !ev?.look) return {};
  return { refs: g.with === "cameo" && ev.look.cameo ? [ev.look.cameo.img] : ev.look.hosts.map((h) => h.ref ?? h.img) };
};
/**
 * A typed name as it goes on a sticker: tidy spaces, each word capitalized ("bradley freeman" →
 * "Bradley Freeman", "McKay" stays), and short enough for the ribbon (first name alone past 16 characters).
 */
export function ribbonName(raw: string | null | undefined): string | null {
  const words = (raw ?? "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (!words.length) return null;
  const cap = (w: string) => (/[A-Z]/.test(w.slice(1)) ? w : w.toLowerCase()).replace(/(^|[-'’])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
  const full = words.map(cap).join(" ");
  return (full.length <= 16 ? full : cap(words[0])).slice(0, 16);
}
/** the guest's name, for the name stickers on event sheets (set once they sign up) */
let ACTIVE_NAME: string | null = null;
const emptyVariants = (): Variants => ({ pose: slotsOf("pose").map(() => null), face: slotsOf("face").map(() => null) });
const sheetLayout = () => (ACTIVE_EVENT?.look ? (ACTIVE_EVENT.layout ?? "event15") : ("pack13" as const));
const PILL = "/brand/handle-pill.png";

/** Expressions for the Big Feelings sheet (same pose ideas engine isn't needed). */
const EXPRESSIONS = [
  "laughing out loud, eyes squeezed shut, huge open-mouth smile",
  "winking with a finger-gun and a cheeky grin",
  "heart eyes, hands clasped, totally in love",
  "shocked and surprised, mouth wide open, hands on cheeks",
  "too cool, wearing dark sunglasses, smug smirk, arms crossed",
  "happy tears of joy, crying-laughing",
  "pouty grumpy face, arms crossed, cheeks puffed (cute, not mean)",
];

/** Fallback poses for Pose Party when the per-person ideas take too long. */
const POSES = [
  "big thumbs up with a huge grin",
  "jumping for joy, arms up in the air",
  "peace sign next to the face with a wink",
  "flexing a bicep, proud and confident",
  "waving hello with a big friendly smile",
  "dancing, mid-groove, one arm up",
  "pointing at the viewer, 'you got this' face",
];
const IDEAS_TIMEOUT_MS = 3500;

/**
 * What goes in each of a sheet's 12 slots (pack12 order: hero, 2 beside it,
 * then 3 rows of 3). "main" = their sticker; [kind, i] = extra i of that set.
 * Big slots get the strongest stickers; the small last row repeats favourites.
 */
type Src = "main" | "logo" | "pill" | [VariantKind, number] | ["decor", number];
const SHEET_RECIPES: Record<SheetKind, Src[]> = {
  pose: ["main", ["pose", 0], ["pose", 1], ["pose", 2], ["pose", 3], ["pose", 4], ["pose", 5], ["pose", 6], "main", ["pose", 0], ["pose", 3], ["pose", 5], "pill"],
  face: ["main", ["face", 0], ["face", 1], ["face", 2], ["face", 3], ["face", 4], ["face", 5], ["face", 6], "main", ["face", 0], ["face", 2], ["face", 4], "pill"],
  best: ["main", ["face", 0], ["pose", 0], ["pose", 1], ["face", 1], ["pose", 2], ["face", 2], ["pose", 3], ["face", 3], ["pose", 4], ["face", 4], "main", "pill"],
};
/** event11: the event logo, the guest, their 8 themed poses, the handle pill */
/** event sheet: logo, the guest, then the event's sheet order (groups, name stickers, poses), handle pill */
const eventRecipe = (): Src[] => {
  const ev = ACTIVE_EVENT;
  const n = (ev?.poses?.length ?? 0) + (ev?.groups?.length ?? 0);
  const order = ev?.sheet ?? Array.from({ length: n }, (_, k) => k);
  const decor = (ev?.look?.decor ?? []).map((_, k) => ["decor", k] as Src);
  return ["logo", "main", ...order.map((k) => ["pose", k] as Src), ...decor, "pill"];
};

/** Raw sticker per slot: null while an extra is still being made (preview only); failed extras fall back to the main sticker. */
function sheetSources(kind: SheetKind, main: string, variants: Variants, preview: boolean): (string | null)[] {
  const look = ACTIVE_EVENT?.look;
  return (look ? eventRecipe() : SHEET_RECIPES[kind]).map((s) => {
    if (s === "main") return main;
    if (s === "logo") return look?.logo ?? main;
    if (s === "pill") return look?.pill ?? PILL;
    if (s[0] === "decor") return decorPick(s[1]) ?? main;
    const v = variants[s[0]][s[1]];
    return v ? v : v === null && preview ? null : main;
  });
}

/** One sticker placement for the print station: which sheet, which slot, where (inches from the printable area's top-left). */
export interface KitItem {
  sheet: number; // 0-based, in order of the guest's picks
  n: number; // slot number on that sheet's guide (1–12)
  src: string; // the sticker as it prints: transparent, with its white die-cut border
  x: number;
  y: number;
  w: number;
  h: number;
  /** event logo / handle pill: printed on every sheet, not one of the guest's own stickers */
  brand?: boolean;
}

/** Slot i's sticker before its border: event name stickers get the guest's name on a ribbon. */
const ribbonCache = new Map<string, Promise<string>>();
function prepSlot(raw: string, i: number): Promise<string> {
  const look = ACTIVE_EVENT?.look;
  const r = look ? eventRecipe()[i] : null;
  if (!look || !ACTIVE_NAME || !Array.isArray(r) || r[0] !== "pose" || !ACTIVE_EVENT?.namePoses?.includes(r[1])) return Promise.resolve(raw);
  const key = `${raw.length}:${raw.slice(-64)}:${ACTIVE_NAME}`;
  if (!ribbonCache.has(key)) {
    const host = document.querySelector(".booth") ?? document.body;
    const family = getComputedStyle(host).getPropertyValue("--font-carol").trim() || "cursive";
    ribbonCache.set(
      key,
      document.fonts
        .load(`64px ${family}`)
        .catch(() => [])
        .then(() => withNameRibbon(raw, ACTIVE_NAME!, family))
        .catch(() => raw)
    );
  }
  return ribbonCache.get(key)!;
}
const isBrandSlot = (i: number) => {
  const r = ACTIVE_EVENT?.look ? eventRecipe()[i] : SHEET_RECIPES.pose[i];
  return r === "logo" || r === "pill" || (Array.isArray(r) && r[0] === "decor");
};
/** the sheet's little decorations: one per corner slot, picked once per guest (so every sheet differs a bit) */
let DECOR_PICKS: string[] | null = null;
const decorPick = (k: number) => {
  const pools = ACTIVE_EVENT?.look?.decor;
  if (!pools?.length) return null;
  if (!DECOR_PICKS) {
    const used = new Set<string>();
    DECOR_PICKS = pools.map((pool) => {
      const free = pool.filter((p) => !used.has(p));
      const pick = (free.length ? free : pool)[Math.floor(Math.random() * (free.length || pool.length))];
      used.add(pick);
      return pick;
    });
  }
  return DECOR_PICKS[k] ?? null;
};

/** Bordered copies are slow to make; reuse them between the live preview and printing. */
const borderCache = new Map<string, Promise<string>>();
// one at a time, with a breath between, so the canvas work never freezes the screen (the story, the games)
let borderQueue: Promise<unknown> = Promise.resolve();
const breath = () => new Promise((r) => setTimeout(r, 24));
const bordered = (src: string) => {
  if (!borderCache.has(src)) {
    if (borderCache.size > 60) borderCache.clear();
    // event sheets: a wider white rim (the standard one printed too thin)
    const rim = ACTIVE_EVENT?.look ? 0.06 : undefined;
    const job = borderQueue.then(breath).then(() => addStickerBorder(src, rim));
    borderQueue = job.catch(() => null);
    borderCache.set(src, job);
  }
  return borderCache.get(src)!;
};

/** One sheet exactly as it will print (pending extras drawn as placeholders when previewing). */
async function buildSheet(kind: SheetKind, main: string, variants: Variants, preview: boolean, numbers = false) {
  const srcs = await Promise.all(sheetSources(kind, main, variants, preview).map((s, i) => (s ? prepSlot(s, i).then(bordered) : Promise.resolve(null))));
  return composePrintSheet(srcs, sheetLayout(), { numbers, frame: ACTIVE_EVENT?.look?.frame });
}

/** Every sticker placement for the guest's sheets, for the print station. */
async function buildKit(sheets: SheetKind[], main: string, variants: Variants): Promise<KitItem[]> {
  const aspects = new Map<string, Promise<number>>();
  const aspect = (src: string) => {
    if (!aspects.has(src)) aspects.set(src, trimmedAspect(src));
    return aspects.get(src)!;
  };
  const perSheet = await Promise.all(
    sheets.map((kind, sheet) =>
      Promise.all(
        sheetSources(kind, main, variants, false).map(async (raw, i) => {
          const src = await bordered(await prepSlot(raw!, i));
          return { sheet, n: i + 1, src, ...slotPlacement(sheetLayout(), i, await aspect(src)), ...(isBrandSlot(i) ? { brand: true } : {}) };
        })
      )
    )
  );
  return perSheet.flat();
}

const MAX_TRIES = 3; // generations per guest

/** Seconds of no touches before a screen gives up and returns to attract. */
const IDLE_SECONDS: Partial<Record<Step, number>> = {
  camera: 75,
  reveal: 180,
  sheets: 180,
  done: 60,
};

const SETTINGS_KEY = "mesticker-booth-settings";
const today = () => new Date().toISOString().slice(0, 10);

function loadSettings(): BoothSettings {
  const base: BoothSettings = { sheetsLeft: SHEETS_PER_CASSETTE, freeMode: BOOTH_FREE_MODE, salesToday: 0, salesDate: today() };
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
    const s = { ...base, ...saved };
    return s.salesDate === today() ? s : { ...s, salesToday: 0, salesDate: today() };
  } catch {
    return base;
  }
}

/** Two-panel screen: side by side in landscape, stacked in portrait. */
function Split({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn("flex h-full w-full items-center justify-center landscape:flex-row portrait:flex-col", className)}
      style={{ gap: u(3), padding: `0 ${u(4)} ${u(2.5)}` }}
    >
      {children}
    </div>
  );
}

/** Upload an image (data URL) once and get its public URL. */
async function uploadUrl(raw: string): Promise<string> {
  // Vercel refuses request bodies over 4.5 MB
  const image = raw.startsWith("data:") && raw.length > 3_000_000 ? await shrink(raw) : raw;
  const d = await fetch("/api/upload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image }) }).then((r) => r.json());
  if (!d.url) throw new Error("upload failed");
  return d.url as string;
}

export default function BoothApp({ event }: { event?: PartyEvent } = {}) {
  ACTIVE_EVENT = event ?? null;
  // event links (/booth/<slug>): same booth, free, event theme. Guests sign up when they scan a QR on their
  // phone: here when the booth's "use your phone" QR opened this page (?qr=1), or via /booth/snap and /booth/get.
  const eventSlug = useRef(event?.slug ?? null);
  const [, setFromQr] = useState(false);
  useEffect(() => {
    const qr = new URLSearchParams(location.search).get("qr") === "1";
    setFromQr(qr);
    fromQrRef.current = qr;
    if (qr && eventSlug.current) setGuest(loadSavedGuest(eventSlug.current));
  }, []);
  const [guest, setGuest] = useState<SavedGuest | null>(null);
  const [signupOpen, setSignupOpen] = useState(false);
  const [signupDraft, setSignupDraft] = useState<{ name: string; email: string } | null>(null);
  const [autoPrint, setAutoPrint] = useState(false);
  const guestRef = useRef(guest);
  guestRef.current = guest;
  // backup booth: a stand-in guest, so nothing asks for a name
  useEffect(() => {
    if (SIMPLE) setGuest((g) => g ?? simpleGuest());
  }, []);
  ACTIVE_NAME = ribbonName(guest?.name);
  const fromQrRef = useRef(false);
  /** event looks: sign-up comes right before printing, then the print starts */
  const printAfterSignup = useRef(false);
  const photoUrl = useRef<Promise<string | null> | null>(null);
  const collectGuest = useRef(!!event?.collectGuest);
  const [step, setStep] = useState<Step>("attract");
  // warm the story's art while the guest looks at their cartoon, so it starts instantly
  useEffect(() => {
    const look = event?.look;
    if (step !== "sheets" || !look) return;
    [look.scene, look.scenes?.street, look.scenes?.roof, look.cameo?.cut, ...look.hosts.map((h) => h.cut ?? h.img)].forEach((u) => {
      if (!u) return;
      const im = new Image();
      im.src = u;
    });
  }, [step, event]);
  const [photo, setPhoto] = useState<string | null>(null);
  const [sticker, setSticker] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [, setError] = useState<string | null>(null);
  const [lastGen, setLastGen] = useState<GenStats | null>(null);
  // numbered guide per picked sheet, shown while printing
  const [guides, setGuides] = useState<string[] | null>(null);
  const [kit, setKit] = useState<KitItem[] | null>(null);
  // the event sheet's fixed art (logo, pill, trim, this guest's decorations), for the on-screen sheet views
  const eventSheetArt = event?.look
    ? {
        logo: kit?.find((k) => k.brand && k.n === 1)?.src ?? event.look.logo,
        pill: kit?.filter((k) => k.brand && k.sheet === 0).at(-1)?.src ?? event.look.pill ?? PILL,
        frame: event.look.frame,
        layout: event.layout,
        decor: (event.look.decor ?? []).map((_, k) => decorPick(k)).filter((x): x is string => !!x),
      }
    : undefined;
  // one id per paid order, so reopening the kit never queues it twice
  const [printOrder, setPrintOrder] = useState<PrintOrder | null>(null);
  const [digitalUrl, setDigitalUrl] = useState<string | null>(null);
  const [settings, setSettings] = useState<BoothSettings | null>(null);
  const [operatorOpen, setOperatorOpen] = useState(false);
  // in the Booth app: no staff panel by holding the logo (the app asks for the owner's PIN first), and
  // "free" comes only from the owner's switch on the server, never from this page's own settings
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    if (!inBoothApp()) return;
    setLocked(true);
    const open = () => setOperatorOpen(true);
    window.addEventListener(STAFF_EVENT, open);
    return () => window.removeEventListener(STAFF_EVENT, open);
  }, []);
  const [paid, setPaid] = useState(false);
  // Sticker is done but the guest is mid-game: the "It's ready!" takeover plays first.
  const [stickerReady, setStickerReady] = useState(false);
  // the guest's cart: which of the three sheets (1–3)
  const [picked, setPicked] = useState<SheetKind[]>(["pose"]);
  const [emailOn, setEmailOn] = useState(false);
  const [autoEmailedTo, setAutoEmailedTo] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/booth/send")
      .then((r) => r.json())
      .then((d) => setEmailOn(!!d.email))
      .catch(() => {});
  }, []);

  // ---- Pose / Mix packs: 8 extra stickers, started the moment the photo is taken
  const [variants, setVariantsState] = useState<Variants>(emptyVariants);
  const variantsRef = useRef<Variants>(emptyVariants());
  // draw the stickers' white borders while the guest types their name, so Print starts the story at once
  useEffect(() => {
    if (step !== "sheets" || !event?.look || !sticker) return;
    const recipe = eventRecipe();
    sheetSources("pose", sticker, variants, true).forEach((raw, i) => {
      const r = recipe[i];
      const named = Array.isArray(r) && r[0] === "pose" && event.namePoses?.includes(r[1]);
      if (raw && !named) bordered(raw).catch(() => {});
    });
  }, [step, event, sticker, variants]);
  // what the guest takes home: the stickers exactly as printed (name ribbons, die-cut borders), else the raw ones
  const guestStickers = kit?.some((k) => !k.brand)
    ? kit.filter((k) => !k.brand && k.sheet === 0).sort((a, b) => a.n - b.n).map((k) => k.src)
    : [sticker, ...variants.pose].filter((x): x is string => typeof x === "string");
  const genId = useRef(0);
  const setVariant = (kind: VariantKind, i: number, v: string | false, id: number) => {
    if (id !== genId.current) return; // a newer photo/style replaced this one
    const next = { ...variantsRef.current, [kind]: variantsRef.current[kind].map((x, j) => (j === i ? v : x)) };
    variantsRef.current = next;
    setVariantsState(next);
  };
  const resetVariants = () => {
    genId.current += 1;
    variantJobs.current = {};
    ideasJob.current = null;
    variantPhoto.current = null;
    variantsRef.current = emptyVariants();
    setVariantsState(variantsRef.current);
  };

  useEffect(() => {
    const s = loadSettings();
    // /booth?model=nano|mixed|openai|default picks the image model for this laptop (remembered)
    const m = new URLSearchParams(location.search).get("model");
    if (m && IMAGE_MODELS.some((x) => x.id === m)) {
      s.imageModel = m as BoothSettings["imageModel"];
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
      } catch {}
    }
    setSettings(s);
  }, []);
  // the staff panel's image model, read when a request goes out (generate() is a stable callback)
  const modelRef = useRef(providersFor(undefined));
  modelRef.current = providersFor(settings?.imageModel);
  // the event's cartoon style, from the staff panel (default chibi)
  const styleRef = useRef(BOOTH_STYLE);
  const themeRef = useRef<string | undefined>(undefined);
  themeRef.current = event?.theme || settings?.eventTheme || undefined;
  styleRef.current = event?.style ? event.style : settings?.eventStyle && eventStyleOptions.some((p) => p.id === settings.eventStyle) ? settings.eventStyle : BOOTH_STYLE;
  const updateSettings = useCallback((patch: Partial<BoothSettings>) => {
    setSettings((s) => {
      const next = { ...(s ?? loadSettings()), ...patch };
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const reset = useCallback(() => {
    setStep("attract");
    setPhoto(null);
    setSticker(null);
    setTries(0);
    setError(null);
    setGuides(null);
    setKit(null);
    setPrintOrder(null);
    setDigitalUrl(null);
    setPaid(false);
    setStickerReady(false);
    setPicked(["pose"]);
    setAutoEmailedTo(null);
    photoUrl.current = null;
    setSignupOpen(false);
    printAfterSignup.current = false;
    if (!fromQrRef.current) setGuest(SIMPLE ? simpleGuest() : null);
    setSignupDraft(null);
    resetVariants();
    setOperatorOpen(false);
    printCopy.current = null;
  }, []);

  // ---- idle reset
  const lastTouch = useRef(Date.now());
  useEffect(() => {
    const touch = () => (lastTouch.current = Date.now());
    window.addEventListener("pointerdown", touch);
    return () => window.removeEventListener("pointerdown", touch);
  }, []);
  useEffect(() => {
    lastTouch.current = Date.now();
    const limit = IDLE_SECONDS[step];
    if (!limit || operatorOpen) return;
    const id = setInterval(() => {
      if (Date.now() - lastTouch.current > limit * 1000) reset();
    }, 1000);
    return () => clearInterval(id);
  }, [step, operatorOpen, reset]);

  // ---- generation
  // The guest waits only for a fast preview; a sharper print copy is made in
  // the background while they look and pay, and printing uses it if ready.
  const printCopy = useRef<Promise<string | null> | null>(null);
  const startPrintCopy = (image: string, resolvedStyle: string) => {
    printCopy.current = fetch("/api/booth/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image, styleId: resolvedStyle, tier: "print", provider: modelRef.current.hero, theme: themeRef.current }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => (d?.generatedImage as string | undefined) ?? null)
      .catch(() => null);
  };

  /** Bordered sticker → public URL for the guest's phone (QR / email). */
  const uploadDigital = (img: string) =>
    addStickerBorder(img)
      .then(uploadUrl)
      .then((url) => {
        setDigitalUrl(url);
        return url;
      })
      .catch(() => null);

  /**
   * Make the 14 extra stickers from the original photo, in parallel with the
   * main one (all chibi): "pose" = 7 poses designed for this person by the
   * vision engine, "face" = 7 expressions. Both start at capture so all three
   * sheets fill in during the reveal. Each request retries once.
   */
  const ideasJob = useRef<Promise<string[]> | null>(null);
  const variantPhoto = useRef<string | null>(null);
  const variantJobs = useRef<Partial<Record<VariantKind, Promise<unknown>>>>({});
  // how many people are in the photo (couples get both of them on every sticker, and two sheets)
  const peopleRef = useRef(1);
  const peopleJob = useRef<Promise<number>>(Promise.resolve(1));
  const [people, setPeople] = useState(1);
  const startVariants = (kind: VariantKind) => {
    const image = variantPhoto.current;
    if (!image || variantJobs.current[kind]) return;
    const id = genId.current;
    const post = (body: object) =>
      fetch("/api/booth/pose", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, provider: modelRef.current.extras }) }).then((r) =>
        r.ok ? r.json() : Promise.reject(new Error(String(r.status)))
      );
    const retry = <T,>(fn: () => Promise<T>) => fn().catch(() => new Promise<T>((ok, no) => setTimeout(() => fn().then(ok, no), 3000)));
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const ideas: Promise<string[]> =
      kind === "face"
        ? Promise.resolve(EXPRESSIONS)
        : ACTIVE_EVENT?.poses
          ? Promise.resolve(eventIdeas()!)
          : (ideasJob.current ??= Promise.race([
            // poses designed for this person, if the vision engine answers quickly; otherwise the stock poses, so Pose Party doesn't lag
            post({ photo: image }).then((d: { ideas: string[] }) => (d.ideas?.length ? d.ideas : POSES)),
            new Promise<string[]>((r) => setTimeout(() => r(POSES), IDEAS_TIMEOUT_MS)),
          ]).catch(() => POSES));
    variantJobs.current[kind] = Promise.all([ideas, Promise.race([peopleJob.current, wait(20000).then(() => 1)])])
      .then(([list]) =>
        // stagger so 14 image requests don't all land in the same instant
        Promise.allSettled(
          slotsOf(kind).map((i) =>
            wait(i * 350 + (kind === "face" ? 175 : 0))
              .then(() =>
                retry(() =>
                  post({
                    photo: image,
                    styleId: styleRef.current,
                    idea: list[i % list.length],
                    theme: themeRef.current,
                    // the guest-with-the-hosts sticker: draw them from the hosts' own images
                    ...groupRefs(kind, i),
                    ...(peopleRef.current > 1 ? { people: peopleRef.current } : {}),
                  })
                )
              )
              .then((d) => setVariant(kind, i, d.image, id))
              .catch(() => setVariant(kind, i, false, id))
          )
        )
      )
      .catch(() => slotsOf(kind).forEach((i) => variantsRef.current[kind][i] === null && setVariant(kind, i, false, id)));
  };

  const startVariantsRef = useRef(startVariants);
  startVariantsRef.current = startVariants;

  // counted once per photo, not once per try
  const photoCounted = useRef<string | null>(null);
  const sheetCounted = useRef<string | null>(null);
  const generate = useCallback(async (image: string) => {
    printCopy.current = null;
    resetVariants();
    setStickerReady(false);
    setStep("generating");
    setError(null);
    setSticker(null);
    setGuides(null);
    setTries((t) => t + 1);
    if (photoCounted.current !== image) track("photo_added");
    photoCounted.current = image;
    // main sticker first, then the 14 sheet stickers right behind it
    const main = fetch("/api/booth/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image, styleId: styleRef.current, provider: modelRef.current.hero, theme: themeRef.current }),
    });
    snapAt = Date.now();
    // the sharp print copy starts with the snap (not after the cartoon shows), so the order isn't held
    // waiting on it: up to 30s sooner at the printer. Needs a fixed style; "random" is only known after.
    const earlyCopy = styleRef.current !== "random";
    if (earlyCopy) startPrintCopy(image, styleRef.current);
    variantPhoto.current = image;
    peopleRef.current = 1;
    setPeople(1);
    setPicked(["pose"]);
    DECOR_PICKS = null;
    peopleJob.current = ACTIVE_EVENT?.look
      ? fetch("/api/booth/pose", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ photo: image, count: true }) })
          .then((r) => (r.ok ? r.json() : { people: 1 }))
          .then((d: { people?: number }) => {
            const n = Math.max(1, Math.min(6, Number(d.people) || 1));
            peopleRef.current = n;
            setPeople(n);
            // one sheet per order, however many people are in the photo
            return n;
          })
          .catch(() => 1)
      : Promise.resolve(1);
    if (collectGuest.current) photoUrl.current = uploadUrl(image).catch(() => null);
    startVariantsRef.current("pose");
    if (!ACTIVE_EVENT?.look) startVariantsRef.current("face");
    try {
      const res = await main;
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong");
      setSticker(data.generatedImage);
      setLastGen({ provider: data.provider, model: data.model, ms: data.ms });
      if (!earlyCopy) startPrintCopy(image, data.stylePreset);
      try {
        localStorage.setItem("mesticker-booth-gen-ms", String(data.ms));
      } catch {}
      setStickerReady(true);
      if (sheetCounted.current !== image) track("sheet_made", { sheets: 1 });
      sheetCounted.current = image;
      if (ACTIVE_EVENT?.look && ACTIVE_EVENT.collectGuest && guestRef.current) setAutoPrint(true);
      else setStep("sheets");
      sounds.success();
      uploadDigital(data.generatedImage);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      setStep("reveal");
    }
  }, []);

  // redo from a saved photo (?redo=photo-….jpg): an order that never reached the queue, rebuilt
  // from the photo the booth stored at the snap
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("redo");
    if (!id || !/^photo-[\w.-]+$/.test(id)) return;
    (async () => {
      const blob = await (await fetch(`/api/images/${id}`)).blob();
      const data = await new Promise<string>((ok) => {
        const fr = new FileReader();
        fr.onload = () => ok(String(fr.result));
        fr.readAsDataURL(blob);
      });
      setPhoto(data);
      generate(data);
    })().catch((e) => setError(`Couldn't load the saved photo: ${e instanceof Error ? e.message : e}`));
  }, [generate]);

  // ---- printing: build the sheets, hand them to the print station, send the digital copy
  /**
   * The print files for these sheets: the sharp main sticker (≤30s wait), the
   * extras (≤60s for stragglers; any that failed print as the main sticker),
   * a numbered guide per sheet and every sticker's placement.
   */
  const buildPrintFiles = useCallback(
    async (sheets: SheetKind[], quick = false) => {
      if (!sticker) throw new Error("no sticker");
      const pending = printCopy.current;
      const hq = pending && !quick ? await Promise.race([pending, new Promise<null>((r) => setTimeout(() => r(null), 30000))]) : null;
      const main = hq || sticker;
      const needs = new Set<VariantKind>(sheets.flatMap((k) => (k === "best" ? ["pose", "face"] : [k])) as VariantKind[]);
      // quick: whatever's drawn right now (the full kit follows); otherwise wait up to 60 s for stragglers
      if (!quick) await Promise.race([Promise.all([...needs].map((k) => variantJobs.current[k])), new Promise((r) => setTimeout(r, 60000))]);
      const v = variantsRef.current;
      const sheetGuides = await Promise.all(sheets.map((k) => buildSheet(k, main, v, false, true)));
      return { main, guides: sheetGuides, kit: await buildKit(sheets, main, v) };
    },
    [sticker]
  );

  /**
   * As soon as a Stripe checkout exists, send the complete order to the print
   * queue (unpaid). The server checks Stripe itself, so the order prints once
   * paid even if this tab never sees the payment (a phone paying in another
   * tab pauses this one).
   */
  const prepared = useRef<{ checkoutId: string; orderId: string } | null>(null);
  const prepareOrder = useCallback(
    async (checkoutId: string) => {
      if (!sticker || !picked.length) return;
      const sheets = picked;
      const orderId = newOrderId();
      prepared.current = { checkoutId, orderId };
      const order = { id: orderId, sheets, checkoutId };
      // 1) right away, with what's drawn so far, so Pay is ready in a few seconds (the station
      //    fills any gaps if this tab gets paused while paying on the same phone) ...
      const quick = await buildPrintFiles(sheets, true);
      await sendKit(quick.guides, quick.kit, order);
      // 2) ... then the full kit, same order, once every sheet sticker is drawn
      buildPrintFiles(sheets)
        .then((full) => prepared.current?.orderId === orderId && sendKit(full.guides, full.kit, order))
        .catch((e) => console.error("full kit resend failed", e));
    },
    [sticker, picked, buildPrintFiles]
  );

  const startPrint = useCallback(
    async (checkoutId?: string) => {
      if (!sticker || !picked.length) return;
      const sheets = picked;
      setPaid(true);
      // same order id as the one already sent unpaid, so it's one order, now paid
      const orderId = checkoutId && prepared.current?.checkoutId === checkoutId ? prepared.current.orderId : newOrderId();
      setPrintOrder({ id: orderId, sheets, checkoutId: checkoutId ?? null });
      setStep("printing");
      try {
        const { main, guides: sheetGuides, kit: sheetKit } = await buildPrintFiles(sheets);
        if (event?.collectGuest) {
          // saved for the guest to claim from their phone: original photo, main sticker, clean sheets (no numbers)
          const v = variantsRef.current;
          const [photo, stickerUrl, sheetUrls] = await Promise.all([
            photoUrl.current ?? Promise.resolve(null),
            uploadUrl(await addStickerBorder(main)).catch(() => null),
            Promise.all(sheets.map(async (k) => uploadUrl(await buildSheet(k, main, v, false, false)).catch(() => null))),
          ]);
          setPrintOrder({
            id: orderId,
            sheets,
            checkoutId: checkoutId ?? null,
            event: event.slug,
            ...(event.look?.frame ? { frame: `${location.origin}${event.look.frame}` } : {}),
            ...(guestRef.current && !SIMPLE ? { guest: { id: guestRef.current.id, token: guestRef.current.token } } : {}),
            photoUrl: photo,
            stickerUrl,
            sheetUrls: sheetUrls.filter((u): u is string => !!u),
          });
          const guest = guestRef.current;
          if (guest) {
            const [user, domain] = guest.email.split("@");
            setAutoEmailedTo(domain ? `${user.slice(0, 2)}•••@${domain}` : null);
          }
        }
        setGuides(sheetGuides);
        setKit(sheetKit);
        setSettings((s) => {
          if (!s) return s;
          const next = { ...s, sheetsLeft: Math.max(0, s.sheetsLeft - sheets.length), salesToday: s.salesToday + 1 };
          try {
            localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
          } catch {}
          return next;
        });
        // the sharp copy replaces the preview for the phone QR, then email it to whoever paid
        const url = await uploadDigital(main);
        if (url && checkoutId && emailOn) {
          fetch("/api/booth/send", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ imageUrl: url, sessionId: checkoutId }),
          })
            .then((r) => r.json())
            .then((d) => d.sent && setAutoEmailedTo(d.to))
            .catch(() => {});
        }
      } catch (e) {
        console.error("print file failed", e);
      }
    },
    [sticker, picked, emailOn, buildPrintFiles, event]
  );

  // Events with the guest already signed up (on the camera page): the sheet goes to the printer the
  // moment the cartoon is drawn, and the reveal shows on the wait screen. No extra tap, the line moves.
  // (straight from the countdown to the wait screen: one screen change, not two in a row)
  useEffect(() => {
    if (!autoPrint || !sticker || step !== "generating") return;
    setAutoPrint(false);
    startPrint();
  }, [autoPrint, sticker, step, startPrint]);

  const outOfPaper = false; // the phone can't see the real tray; never block on its own count
  // the admin page's event switch (server) or this device's staff panel
  const [eventFree, setEventFree] = useState(false);
  useEffect(() => {
    let alive = true;
    const check = () =>
      fetch("/api/booth/event", { cache: "no-store" })
        .then((r) => r.json())
        .then((d) => alive && setEventFree(d.free === true))
        .catch(() => {});
    check();
    const t = setInterval(check, 20000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  const freeMode = !!event?.free || eventFree || (locked ? BOOTH_FREE_MODE : (settings?.freeMode ?? BOOTH_FREE_MODE));

  // ---- "Take from mobile": the guest's phone takes the photo, then either device picks sheets / pays.
  // This laptop stays the brain (it makes the stickers and sends the print order); the phone
  // follows through /api/booth/pair. Both poll every 1.5 s.
  // a real phone (not an iPad in portrait): no "take from mobile" QR on the device that IS the phone
  const handset = useIsHandset();
  const [pairCode, setPairCode] = useState<string | null>(null);
  const [pairQr, setPairQr] = useState<string | null>(null);
  const [pairOpen, setPairOpen] = useState(false);
  const [phoneConnected, setPhoneConnected] = useState(false);
  const [payShare, setPayShare] = useState<{ url: string; payFor: string } | null>(null);
  const pairSeen = useRef({ photoAt: "", seq: 0, print: 0, startedAt: 0 });
  const stepRef = useRef(step);
  stepRef.current = step;
  const phonePrintRef = useRef<() => void>(() => {});
  phonePrintRef.current = () => {
    if (freeMode && stepRef.current === "sheets" && !paid && picked.length) startPrint();
  };

  const startPairing = useCallback(() => {
    sounds.tap();
    const rand = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join("");
    const code = rand + Date.now().toString(36).slice(-4);
    pairSeen.current = { photoAt: "", seq: 0, print: 0, startedAt: Date.now() };
    setPairCode(code);
    setPhoneConnected(false);
    setPayShare(null);
    setPairQr(null);
    setPairOpen(true);
    QRCode.toDataURL(`${location.origin}/booth/snap?p=${code}${eventSlug.current ? `&e=${eventSlug.current}` : ""}`, { width: 520, margin: 1, color: { dark: "#1a1a2e", light: "#ffffff" } })
      .then(setPairQr)
      .catch(() => {});
  }, []);

  const onPayUrl = useCallback((url: string | null, sheets: SheetKind[]) => {
    const key = sheets.join("+");
    setPayShare((cur) => (url ? { url, payFor: key } : cur?.payFor === key ? null : cur));
  }, []);

  // follow the phone: its photo, sheet changes, free-mode print
  useEffect(() => {
    if (!pairCode) return;
    let alive = true;
    const tick = async () => {
      try {
        const d = await (await fetch(`/api/booth/pair?p=${pairCode}`, { cache: "no-store" })).json();
        if (!alive) return;
        if (d.connectedAt) {
          setPhoneConnected(true);
          // the guest is busy on their phone: don't idle-reset the booth under them (for up to 10 min)
          if (Date.now() - pairSeen.current.startedAt < 10 * 60_000) lastTouch.current = Date.now();
        }
        if (d.photoAt && d.photoAt !== pairSeen.current.photoAt) {
          pairSeen.current.photoAt = d.photoAt;
          if (stepRef.current === "camera" || stepRef.current === "attract") {
            const { photo } = await (await fetch(`/api/booth/pair?p=${pairCode}&photo=1`, { cache: "no-store" })).json();
            if (alive && photo) {
              setPairOpen(false);
              sounds.success();
              setPhoto(photo);
              generate(photo);
            }
          }
        }
        const ph = d.phone ?? {};
        if (ph.seq && ph.seq > pairSeen.current.seq) {
          pairSeen.current.seq = ph.seq;
          if (Array.isArray(ph.picked) && ph.picked.length) setPicked(ph.picked as SheetKind[]);
        }
        if (ph.print && ph.print > pairSeen.current.print) {
          pairSeen.current.print = ph.print;
          phonePrintRef.current();
        }
      } catch {}
    };
    tick();
    const id = setInterval(tick, 1500);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [pairCode, generate]);

  // tell the phone what this screen shows
  const pairPayUrl = payShare && payShare.payFor === picked.join("+") ? payShare.url : null;
  useEffect(() => {
    if (!pairCode) return;
    const state = { step, picked, sticker: digitalUrl, payUrl: pairPayUrl, payFor: pairPayUrl ? picked.join("+") : null, freeMode, paid, event: event?.slug ?? null, orderId: printOrder?.id ?? null };
    const t = setTimeout(() => {
      fetch("/api/booth/pair", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ p: pairCode, role: "laptop", state }) }).catch(() => {});
    }, 150);
    return () => clearTimeout(t);
  }, [pairCode, step, picked, digitalUrl, pairPayUrl, freeMode, paid, event?.slug, printOrder?.id]);

  // a new guest (reset / idle): end the pairing and tell the old phone
  const pairCodeRef = useRef(pairCode);
  pairCodeRef.current = pairCode;
  useEffect(() => {
    if (step !== "attract" || !pairCodeRef.current) return;
    const code = pairCodeRef.current;
    fetch("/api/booth/pair", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p: code, role: "laptop", state: { step: "attract", picked: [], sticker: null, payUrl: null, payFor: null, freeMode, paid: false } }),
    }).catch(() => {});
    setPairCode(null);
    setPairOpen(false);
    setPayShare(null);
    setPhoneConnected(false);
  }, [step, freeMode]);

  const flash = !event?.look; // the walk-up booth has our look, party pages their own
  return (
    <FlashProvider value={flash}>
    <MotionConfig reducedMotion={flash ? "user" : "never"}>
    <div className={cn("booth fixed inset-0 z-40 flex flex-col overflow-hidden", event?.look ? event.look.themeClass : "booth-flash")}>
      {flash && step === "generating" && <TurningRays />}
      <TopBar
        step={step}
        canJump={(s) =>
          step !== "generating" && step !== "printing" && step !== "done" && step !== s &&
          (s === "camera" || (s === "sheets" && !!sticker))
        }
        onJump={(s) => {
          sounds.tap();
          if (s === "camera") setPhoto(null);
          setStep(s);
        }}
        onSecret={() => !locked && setOperatorOpen(true)}
        onHome={step !== "attract" && step !== "printing" ? reset : undefined}
      />

      <main className="relative min-h-0 flex-1">
        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            className="absolute inset-0"
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.02 }}
            transition={{ duration: 0.25 }}
          >
            {step === "attract" && event?.look && (
              <EventAttract
                event={event}
                look={event.look}
                outOfPaper={outOfPaper}
                phone={handset}
                qrPath={`/booth/${event.slug}?qr=1`}
                onStart={() => {
                  sounds.unlock();
                  sounds.tap();
                  document.documentElement.requestFullscreen?.().catch(() => {});
                  // name (and optional email, the two choices) first, then the camera
                  if (event.collectGuest && !guest) setSignupOpen(true);
                  else setStep("camera");
                }}
              />
            )}
            {step === "attract" && !event?.look && (
              <Attract
                outOfPaper={outOfPaper}
                freeMode={freeMode}
                qrPath={event ? `/booth/${event.slug}?qr=1` : undefined}
                onStart={() => {
                  sounds.unlock();
                  sounds.tap();
                  document.documentElement.requestFullscreen?.().catch(() => {});
                  if (event?.collectGuest && !guest) setSignupOpen(true); // name (and email, consents) first, then the camera
                  else setStep("camera");
                }}
              />
            )}
            {step === "camera" && (
              <BoothCamera
                onBack={() => {
                  setStep("attract");
                  // events: back goes to the name screen (what they typed is still there to fix)
                  if (event?.collectGuest && guest && !fromQrRef.current) {
                    setSignupDraft({ name: guest.name ?? "", email: guest.email ?? "" });
                    setGuest(null);
                    guestRef.current = null;
                    ACTIVE_NAME = null;
                    setSignupOpen(true);
                  }
                }}
                onCapture={(p) => {
                  setPairOpen(false);
                  setPhoto(p);
                  generate(p);
                }}
                big={!!event?.look}
                onMobile={startPairing}
                mascot={event?.look ? <HostsMascot look={event.look} style={{ height: u(20) }} className="self-start short:hidden portrait:hidden" /> : undefined}
              />
            )}
            {step === "generating" && (event?.look ? <EventGenerating look={event.look} photo={photo} ready={stickerReady} /> : <Countdown photo={photo} ready={stickerReady} />)}
            {step === "reveal" && (
              <Reveal
                canRetry={tries < MAX_TRIES}
                onRetry={() => (photo ? generate(photo) : setStep("camera"))}
                onRetake={() => {
                  setPhoto(null);
                  setStep("camera");
                }}
              />
            )}
            {step === "sheets" && sticker && event?.look && !(event.collectGuest && guest) && (
              <EventReveal
                sticker={sticker}
                canRetry={tries < MAX_TRIES}
                onRetry={() => photo && generate(photo)}
                onRetake={() => {
                  setPhoto(null);
                  setStep("camera");
                }}
                onPrint={() => {
                  sounds.tap();
                  primeMusic(event.look?.music);
                  if (event.collectGuest && !guest) {
                    printAfterSignup.current = true;
                    setSignupOpen(true);
                  } else startPrint();
                }}
                form={
                  event.collectGuest && !guest ? (
                    <>
                    {false && people > 1 && (
                      <label className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-white/80 px-3 py-2 font-semibold">
                        <input type="checkbox" className="h-5 w-5 accent-[var(--purple,#7c5cfc)]" checked={picked.length > 1} onChange={(e) => setPicked(e.target.checked ? ["pose", "pose"] : ["pose"])} />
                        <span>👯 {people} of you! Print 2 sheets, one each</span>
                      </label>
                    )}
                    <GuestForm
                      event={event}
                      compact
                      namePlaceholder={people > 1 ? "Your names" : undefined}
                      cta="🖨️ Print my stickers"
                      onDone={(g) => {
                        sounds.tap();
                        setGuest(g);
                        guestRef.current = g;
                        ACTIVE_NAME = ribbonName(g.name);
                        if (fromQrRef.current) saveGuest(event.slug, g);
                        startPrint();
                      }}
                    />
                    </>
                  ) : undefined
                }
              />
            )}
            {step === "sheets" && sticker && !event?.look && (
              <SheetShop
                photo={photo}
                sticker={sticker}
                variants={variants}
                picked={picked}
                freeMode={freeMode}
                sheetsLeft={locked ? SHEETS_PER_CASSETTE : (settings?.sheetsLeft ?? SHEETS_PER_CASSETTE)}
                onToggle={(id) => {
                  sounds.tap();
                  setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : SHEET_DESIGNS.map((d) => d.id).filter((x) => x === id || p.includes(x))));
                }}
                canRetry={tries < MAX_TRIES}
                onRetry={() => photo && generate(photo)}
                onRetake={() => {
                  setPhoto(null);
                  setStep("camera");
                }}
                onPaid={startPrint}
                onCheckout={prepareOrder}
                onPayUrl={pairCode ? onPayUrl : undefined}
              />
            )}
            {step === "printing" && (
              <PrintKit
                guides={guides}
                kit={kit}
                order={printOrder}
                onDone={() => setStep("done")}
                waitWith={
                  event?.look
                    ? (_status, info) => (
                        <EventWait
                          event={event}
                          look={event.look!}
                          sticker={sticker}
                          poses={variants.pose}
                          name={ribbonName(guest?.name)}
                          info={info}
                          orderId={printOrder?.id ?? null}
                          handset={handset}
                          sheet={printOrder?.sheetUrls?.[0] ?? null}
                          stickers={guestStickers}
                          photo={photo}
                          sheetArt={eventSheetArt}
                          onDone={() => setStep("done")}
                        />
                      )
                    : undefined
                }
              />
            )}
            {step === "done" && event?.look && (
              <EventDone
                cheer={event.look?.cheer}
                stickers={guestStickers}
                sheet={eventSheetArt}
                orderId={printOrder?.id ?? null}
                handset={handset}
                albumUrl={guest?.token ? `/booth/album/${event.slug}?t=${encodeURIComponent(guest.token)}` : null}
                emailedTo={autoEmailedTo}
                onFinish={reset}
              />
            )}
            {step === "done" && !event?.look && <Done sticker={sticker} digitalUrl={digitalUrl} emailOn={emailOn} autoEmailedTo={autoEmailedTo} onFinish={reset} claim={event?.collectGuest && printOrder ? { event: event.slug, orderId: printOrder.id } : null} />}
          </motion.div>
        </AnimatePresence>
        {signupOpen && event && (
          <GuestSignup
            event={event}
            initial={signupDraft ?? undefined}
            onCancel={() => setSignupOpen(false)}
            onDone={(g) => {
              setGuest(g);
              guestRef.current = g;
              ACTIVE_NAME = ribbonName(g.name);
              if (fromQrRef.current) saveGuest(event.slug, g);
              setSignupOpen(false);
              if (printAfterSignup.current) {
                printAfterSignup.current = false;
                startPrint();
              } else setStep("camera");
            }}
          />
        )}
      </main>

      {pairOpen && step === "camera" && (
        <PhonePairOverlay qr={pairQr} connected={phoneConnected} onClose={() => setPairOpen(false)} />
      )}
      {pairCode && phoneConnected && !pairOpen && (step === "generating" || step === "sheets" || step === "reveal") && (
        <div className="t-body pointer-events-none fixed bottom-3 left-1/2 z-40 -translate-x-1/2 rounded-full bg-white/90 px-4 py-1 shadow [&>svg]:mr-2 [&>svg]:inline">
          <Ico e="📱" i={Smartphone} />Phone connected: pick sheets or pay on either screen
        </div>
      )}

    </div>
      {/* outside the guests' look on purpose */}
      {operatorOpen && settings && (
        <div className={cn("booth contents", event?.look?.themeClass)}>
        <OperatorPanel
          locked={locked}
          settings={settings}
          update={updateSettings}
          lastGen={lastGen}
          canReprint={!!kit && step === "done"}
          canMarkPaid={(step === "reveal" || step === "sheets") && !!sticker && !paid && picked.length > 0}
          onReprint={() => kit && setStep("printing")}
          onMarkPaid={() => {
            setOperatorOpen(false);
            startPrint();
          }}
          onReset={reset}
          onClose={() => setOperatorOpen(false)}
        />
        </div>
      )}
    </MotionConfig>
    </FlashProvider>
  );
}

// ================================================================ take from mobile

/** QR for the guest's phone: snap a selfie or pick a photo there, the stickers appear here. */
function PhonePairOverlay({ qr, connected, onClose }: { qr: string | null; connected: boolean; onClose: () => void }) {
  const flash = useFlash();
  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(26,26,46,0.55)]"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      onClick={onClose}
    >
      <motion.div
        className="card flex items-center bg-white landscape:flex-row portrait:flex-col"
        style={{ gap: u(3), padding: u(3), maxWidth: "92vw" }}
        initial={{ scale: 0.9 }}
        animate={{ scale: 1 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex aspect-square shrink-0 items-center justify-center bg-white" style={{ width: `clamp(200px, ${u(30)}, 70vw)` }}>
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt="Scan with your phone" className="h-full w-full" />
          ) : flash ? (
            <Spinner size={6} />
          ) : (
            <motion.span style={{ fontSize: u(5) }} animate={{ rotate: 360 }} transition={{ duration: 1, repeat: Infinity, ease: "linear" }}>
              ✨
            </motion.span>
          )}
        </div>
        <div className="flex max-w-md flex-col" style={{ gap: u(1.2) }}>
          <h2 className="t-h2">
            Complete from <span className="pop">another device</span>
          </h2>
          <ol className="t-lead" style={{ display: "grid", gap: u(0.6) }}>
            <li>1. Scan with your phone&apos;s camera</li>
            <li>2. Snap a selfie or pick a photo</li>
            <li>3. Your cartoon appears right here, then your stickers print</li>
          </ol>
          {connected ? (
            <motion.div className="t-lead booth-ok font-bold text-[#15803d]" animate={{ opacity: [0.5, 1, 0.5] }} transition={{ duration: 1.6, repeat: Infinity }}>
              {!flash && "📱 "}Phone connected: waiting for your photo…
            </motion.div>
          ) : (
            <div className="t-body opacity-70">Waiting for your phone…</div>
          )}
          <button className="btn btn-soft w-fit" onClick={onClose}>
            ← Use this camera instead
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

// ================================================================ top bar

const STEP_LABELS: { label: string; target: Step; steps: Step[] }[] = [
  { label: "Snap", target: "camera", steps: ["camera"] },
  { label: "Your stickers", target: "sheets", steps: ["generating", "reveal", "sheets"] },
  { label: "Print", target: "printing", steps: ["printing", "done"] },
];

function TopBar({
  step,
  canJump,
  onJump,
  onSecret,
  onHome,
}: {
  step: Step;
  canJump: (s: Step) => boolean;
  onJump: (s: Step) => void;
  onSecret: () => void;
  onHome?: () => void;
}) {
  const flash = useFlash();
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const current = STEP_LABELS.findIndex((s) => s.steps.includes(step));
  return (
    <header className="flex shrink-0 items-center justify-between short:!h-10" style={{ height: flash ? `max(64px, calc(var(--tap) + 16px), ${u(6.5)})` : `max(56px, ${u(6.5)})`, padding: `0 ${u(3)}`, gap: u(1.5) }}>
      <div
        className="font-fun shrink-0 font-bold"
        style={{ fontSize: `max(17px, ${u(2.6)})` }}
        onPointerDown={() => (hold.current = setTimeout(onSecret, 2000))}
        onPointerUp={() => hold.current && clearTimeout(hold.current)}
        onPointerLeave={() => hold.current && clearTimeout(hold.current)}
        onContextMenu={(e) => e.preventDefault()}
      >
        {flash ? <Wordmark className="pointer-events-none" style={{ width: `clamp(84px, ${u(14)}, 270px)` }} /> : <>Me<span className="pop">Sticker</span></>}
      </div>

      {current >= 0 && (
        <ol className="flex min-w-0 items-center" style={{ gap: u(0.6) }}>
          {STEP_LABELS.map((s, i) => {
            const jumpable = i !== current && canJump(s.target);
            return (
              <li key={s.label}>
                <button
                  disabled={!jumpable}
                  onClick={() => onJump(s.target)}
                  className={flash ? "flex items-center" : cn(
                    "chip flex min-h-[36px] items-center transition-colors",
                    i === current
                      ? "bg-[var(--purple)] text-white"
                      : jumpable
                        ? "bg-[#dcfce7] text-[#15803d] active:scale-95"
                        : i < current
                          ? "bg-[#dcfce7] text-[#15803d]"
                          : "bg-white/50 text-[#a8a4bd]"
                  )}
                  style={flash ? { minHeight: "var(--tap)" } : { gap: u(0.5) }}
                >
                  {flash ? (
                    <span
                      className={cn("chip flex min-h-[40px] items-center whitespace-nowrap border-[3px] border-[var(--ink)]", i === current ? "bg-[var(--ink)] text-white" : "bg-white text-[var(--ink)]", !jumpable && i > current && "opacity-70")}
                      style={{ gap: u(0.5) }}
                    >
                      {i < current ? <Check aria-hidden className="booth-ico" /> : <span>{i + 1}</span>}
                      <span className={cn(i === current ? "max-[374px]:hidden" : "max-[700px]:hidden")}>{s.label}</span>
                    </span>
                  ) : (
                    <>
                      <span>{i < current ? "✓" : i + 1}</span>
                      <span className={cn(i !== current && "max-[700px]:hidden")}>{s.label}</span>
                    </>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      )}

      <div className="flex shrink-0 justify-end" style={{ minWidth: u(10) }}>
        {onHome && (
          <button className="btn btn-soft" onClick={onHome} aria-label="Start over">
            <Ico e="↺" i={RotateCcw} />
            <span className="max-[700px]:hidden">Start over</span>
          </button>
        )}
      </div>
    </header>
  );
}

// ================================================================ attract

/** The start screen: tap anywhere. */
function Attract({ onStart, outOfPaper, freeMode, qrPath = "/booth" }: { onStart: () => void; outOfPaper: boolean; freeMode: boolean; qrPath?: string }) {
  // on the booth laptop: a QR so guests can do the whole thing on their own phone (orders still print here)
  const phone = useIsPhone();
  const [phoneQr, setPhoneQr] = useState<string | null>(null);
  useEffect(() => {
    if (phone) return;
    QRCode.toDataURL(`${location.origin}${qrPath}`, { width: 360, margin: 1, color: { dark: "#3a0a1e", light: "#ffffff" } })
      .then(setPhoneQr)
      .catch(() => {});
  }, [phone, qrPath]);
  const withQr = !!phoneQr && !phone && !outOfPaper;
  return (
    <button className="relative h-full w-full text-left" onClick={onStart} disabled={outOfPaper}>
      <Split className="portrait:!justify-evenly">
        <div className="flex flex-col items-start landscape:w-[50%] portrait:items-center portrait:text-center" style={{ gap: u(1.8) }}>
          <h1 className="t-hero">
            Step up. <br className="portrait:hidden" />
            Get stuck.
          </h1>
          <p className="booth-caption">A sticker sheet of you in under 10 minutes</p>
          {outOfPaper ? (
            <div className="t-h3 card w-fit" style={{ padding: `${u(1.2)} ${u(2.4)}` }}>
              Out of stickers. Back in a minute!
            </div>
          ) : (
            <div className="flex flex-wrap items-center portrait:justify-center" style={{ gap: u(1.6) }}>
              <motion.div className="btn btn-lg btn-main" animate={{ scale: [1, 1.04, 1] }} transition={{ duration: 1.4, repeat: Infinity }}>
                <Camera aria-hidden className="booth-ico" />
                Tap to start
              </motion.div>
              <span className="chip -rotate-3 bg-white text-[var(--ink)]" style={{ fontSize: `max(17px, ${u(1.7)})` }}>
                {freeMode ? "Free today!" : `From ${BOOTH_FROM_LABEL}`}
              </span>
            </div>
          )}

          <ol className="flex flex-wrap short:hidden [@media(max-height:620px)]:hidden portrait:justify-center" style={{ gap: `${u(0.8)} ${u(1.6)}` }}>
            {["Snap a pic", "Pick your sheets", freeMode ? null : "Pay by phone", "Peel and stick"]
              .filter((t) => t !== null)
              .map((t, i) => (
                <li key={t} className="t-body flex items-center font-bold" style={{ gap: u(0.6) }}>
                  <span className="flex items-center justify-center rounded-full bg-white font-bold" style={{ width: `max(24px, ${u(2.4)})`, height: `max(24px, ${u(2.4)})` }}>
                    {i + 1}
                  </span>
                  {t}
                </li>
              ))}
          </ol>
          <p className="t-body max-w-[52ch] short:hidden" style={{ fontSize: `max(13px, ${u(1)})` }}>
            By taking a photo you agree to our Terms and Privacy Policy at mesticker.fun. Photos are turned into cartoons by AI services, never used
            for facial recognition, and deleted within 14 days.
          </p>
        </div>

        <div className="relative flex flex-col items-center justify-center landscape:h-full landscape:flex-1 portrait:order-first portrait:min-h-0 portrait:w-full portrait:flex-1">
          <div className="relative flex min-h-0 w-full flex-1 items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo-720.webp" alt="MeSticker" draggable={false} className="max-h-full max-w-[78%] object-contain portrait:max-w-[70%]" />
            <Spark style={{ left: "4%", top: "8%", width: u(5) }} />
            <Spark style={{ right: "5%", top: "2%", width: u(3) }} />
          </div>
          {/* phones: the laptop shows this next to its QR */}
          {!withQr && <Character className="shrink-0 short:hidden [@media(max-height:700px)]:hidden" style={{ height: u(15), marginTop: u(0.5) }} />}
          {withQr && (
            <div className="relative flex w-full items-end justify-center short:hidden" style={{ gap: u(1.2), marginTop: u(1.5) }}>
              <Character className="-rotate-3" style={{ height: u(17) }} />
              <div className="card flex items-center" style={{ gap: u(1.2), padding: u(1) }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={phoneQr} alt="Scan to use your phone" className="shrink-0" style={{ width: `max(96px, ${u(12)})`, height: `max(96px, ${u(12)})` }} />
                <div style={{ maxWidth: "12em" }}>
                  <div className="t-h3">Use your phone</div>
                  <div className="t-body">Scan to snap and pick your sheets on your own phone. It prints right here.</div>
                </div>
              </div>
            </div>
          )}
        </div>
      </Split>
    </button>
  );
}

// ================================================================ generating

/**
 * Snap's mini-games with a status panel beside them (laptop) or above them
 * (phone). Used while the sheet prints.
 */
function PlayWhileYouWait({ status }: { status: React.ReactNode }) {
  const [game, setGame] = useState<WaitGameId>(() => WAIT_GAMES[Math.floor(Math.random() * WAIT_GAMES.length)].id);
  const Game = WAIT_GAMES.find((g) => g.id === game)!.Comp;
  const tabs = (
    <nav className="flex flex-wrap justify-center" style={{ gap: u(0.5) }}>
      {WAIT_GAMES.map((g) => (
        <button
          key={g.id}
          className={cn("chip min-h-[36px] whitespace-nowrap", g.id === game ? "bg-[var(--ink)] text-white" : "bg-[var(--lav)] text-[var(--ink)]")}
          style={{ minHeight: "var(--tap)" }}
          onClick={() => {
            sounds.tap();
            setGame(g.id);
          }}
        >
          <span className="max-[700px]:hidden">{plain(g.label)}</span>
          <span className="min-[701px]:hidden">{plain(g.short)}</span>
        </button>
      ))}
    </nav>
  );
  return (
    <div className="relative flex h-full w-full flex-col landscape:flex-row short:!flex-col" style={{ padding: `0 ${u(3)} ${u(1)}`, gap: u(1) }}>
      <div className="card flex shrink-0 flex-col landscape:w-[32%] landscape:justify-center short:!w-full" style={{ padding: u(1.2), gap: u(1) }}>
        {status}
        <div className="t-body text-center short:hidden">Play a game while it prints</div>
        {tabs}
      </div>
      <div className="relative min-h-0 flex-1">
        <AnimatePresence mode="wait">
          <motion.div key={game} className="absolute inset-0" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
            <Game />
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

// ================================================================ reveal

function Reveal({ canRetry, onRetry, onRetake }: { canRetry: boolean; onRetry: () => void; onRetake: () => void }) {
  return (
    <Split>
      <div className="flex items-center justify-center landscape:h-full landscape:w-[36%] portrait:w-full portrait:min-h-0 portrait:flex-1">
        {ACTIVE_EVENT?.look ? <HostsMascot look={ACTIVE_EVENT.look} className="h-[60%] max-h-full w-full" /> : <Character className="h-[75%] max-h-full" />}
      </div>
      <div className="flex flex-col landscape:w-[48%] portrait:items-center portrait:text-center" style={{ gap: u(2) }}>
        <h2 className="t-h2">
          Oops! That one <span className="pop">didn&apos;t develop.</span>
        </h2>
        <p className="t-lead">Let&apos;s try again. You haven&apos;t been charged.</p>
        <div className="flex flex-wrap" style={{ gap: u(1.2) }}>
          {canRetry && (
            <button className="btn btn-lg btn-main" onClick={onRetry}>
              Try again
            </button>
          )}
          <button className="btn btn-soft" onClick={onRetake}>
            <Ico e="📸" i={Camera} />
            New photo
          </button>
        </div>
      </div>
    </Split>
  );
}

// ================================================================ sheets + pay

/** "Add 1 more for $8" — what the next sheet costs at the bundle price. */
function bundleHint(count: number) {
  if (count >= 3) return `Best deal: ${priceLabel(bundlePrice(1) * 3 - bundlePrice(3))} off`;
  if (count === 0) return `1 for ${priceLabel(bundlePrice(1))} · 2 for ${priceLabel(bundlePrice(2))} · 3 for ${priceLabel(bundlePrice(3))}`;
  return `Add ${count === 1 ? "another" : "the last one"} for just ${priceLabel(bundlePrice(count + 1) - bundlePrice(count))}`;
}

/** A phone held upright: the guest is on their own device, so "Pay" beats a QR. */
function useIsHandset() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 600px), (max-height: 500px) and (pointer: coarse)");
    const f = () => setOn(mq.matches);
    f();
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, []);
  return on;
}

function useIsPhone() {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(orientation: portrait) and (max-width: 820px)");
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return phone;
}

/** Where each sticker sits on a pack12 sheet, as % of the sheet (for the loading spinners). */
const slotCenters = () => LAYOUTS[sheetLayout()].map(([x, y, w, h]) => ({ left: ((x + w / 2) / SHEET_W) * 100, top: ((y + h / 2) / SHEET_H) * 100, size: (Math.min(w, h) / SHEET_W) * 100 }));

/**
 * The moment the sticker lands, in two parts on one scrolling screen:
 *   1. the before/after slider, big; dragging it all the way (or tapping
 *      "See my sheets") scrolls down to
 *   2. all three 12-sticker sheets side by side, a spinner on every sticker
 *      that's still being drawn, tap to add/remove, and the order with a big
 *      pay QR (Pose Party is picked from the start, so the QR is already up).
 */
function SheetShop({
  photo,
  sticker,
  variants,
  picked,
  freeMode,
  sheetsLeft,
  canRetry,
  onToggle,
  onRetry,
  onRetake,
  onPaid,
  onCheckout,
  onPayUrl,
}: {
  photo: string | null;
  sticker: string;
  variants: Variants;
  picked: SheetKind[];
  freeMode: boolean;
  sheetsLeft: number;
  canRetry: boolean;
  onToggle: (id: SheetKind) => void;
  onRetry: () => void;
  onRetake: () => void;
  onPaid: (checkoutId?: string) => void;
  onCheckout: (checkoutId: string) => Promise<void>;
  /** the live Stripe checkout for these sheets (shared with a paired phone) */
  onPayUrl?: (url: string | null, sheets: SheetKind[]) => void;
}) {
  const [previews, setPreviews] = useState<Partial<Record<SheetKind, string>>>({});
  const scroller = useRef<HTMLDivElement>(null);
  const sheetsRef = useRef<HTMLElement>(null);
  const scrolled = useRef(false);
  const showSheets = useCallback(() => {
    scrolled.current = true;
    sheetsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);
  // not everyone drags the slider: move on by itself after a while
  useEffect(() => {
    const t = setTimeout(() => !scrolled.current && showSheets(), 12000);
    return () => clearTimeout(t);
  }, [showSheets]);

  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      SHEET_DESIGNS.forEach((d) =>
        buildSheet(d.id, sticker, variants, true)
          .then((img) => alive && setPreviews((p) => ({ ...p, [d.id]: img })))
          .catch(() => {})
      );
    }, 120);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [sticker, variants]);

  const count = picked.length;
  const tooMany = count > sheetsLeft;
  const phone = useIsPhone();
  // carousel (phone): which sheet is centred, and jumping to one
  const carousel = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(0);
  const onCarouselScroll = () => {
    const el = carousel.current;
    if (!el || !el.children.length) return;
    const w = (el.children[0] as HTMLElement).offsetWidth;
    setShown(Math.max(0, Math.min(SHEET_DESIGNS.length - 1, Math.round(el.scrollLeft / (w || 1)))));
  };
  const scrollToSheet = (i: number) => (carousel.current?.children[i] as HTMLElement | undefined)?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });

  return (
    <div ref={scroller} className="h-full w-full overflow-y-auto overflow-x-hidden scroll-smooth">
      {/* 1 — the reveal */}
      <section className="flex h-full flex-col items-center" style={{ gap: u(0.8), padding: `${u(0.4)} ${u(2)} ${u(1)}` }}>
        <h2 className="t-h2 text-center short:hidden">
          Ta-da! <span className="pop">That&apos;s you.</span>
        </h2>
        <div className="relative min-h-0 w-full flex-1">
          <BoothReveal photo={photo} sticker={sticker} onRevealed={() => setTimeout(showSheets, 700)} />
        </div>
        <div className="booth-caption text-center">Drag the slider all the way to see your whole sticker</div>
        <div className="flex flex-wrap justify-center" style={{ gap: u(0.8) }}>
          <button className="btn btn-lg btn-main" onClick={showSheets}>
            See my sticker sheets
          </button>
          {canRetry && (
            <button className="btn btn-soft" onClick={onRetry}>
              <RefreshCw aria-hidden className="booth-ico" />
              Redo
            </button>
          )}
          <button className="btn btn-soft" onClick={onRetake}>
            <Camera aria-hidden className="booth-ico" />
            New photo
          </button>
        </div>
      </section>

      {/* 2 — the sheets + the order.
          Phone (portrait): one big sheet at a time in a swipe carousel, a big Add button under
          each, and a compact pay bar pinned to the bottom.
          Laptop (landscape): the three sheets side by side, the order + QR beside them. */}
      <section
        ref={sheetsRef}
        className="relative flex min-h-full flex-col landscape:flex-row short:!flex-col"
        style={{ gap: u(1.2), paddingTop: u(1) }}
      >
        <div className="flex min-w-0 flex-1 flex-col" style={{ gap: u(0.6) }}>
          <div style={{ padding: `0 ${u(2)}` }}>
            <h2 className="t-h2">
              Pick your <span className="pop">sheets</span>
            </h2>
            <div className="t-body">
              12 stickers each · <span className="landscape:hidden">swipe to see all 3 · </span>
              <b>{bundleHint(count)}</b>
            </div>
          </div>
          <div
            ref={carousel}
            onScroll={onCarouselScroll}
            className="flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden landscape:grid landscape:grid-cols-3 landscape:overflow-visible [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            style={{ gap: u(1.2), padding: `${u(0.6)} ${u(2)} ${u(0.8)}`, scrollPaddingInline: u(2) }}
          >
            {SHEET_DESIGNS.map((d) => {
              const on = picked.includes(d.id);
              const srcs = sheetSources(d.id, sticker, variants, true);
              const loading = srcs.flatMap((src, i) => (src ? [] : [i]));
              return (
                <div
                  key={d.id}
                  className="flex shrink-0 snap-center flex-col items-center portrait:w-[min(70vw,max(170px,calc((100dvh-450px)*0.582)),420px)] landscape:w-auto"
                  style={{ gap: u(0.7) }}
                >
                  {/* the sheet itself, big, like the real thing on the table */}
                  <motion.button
                    onClick={() => onToggle(d.id)}
                    className={cn(
                      "relative w-full bg-white transition-shadow landscape:w-[min(100%,max(110px,calc((100dvh-240px-var(--u)*14)*0.582)))]",
                      on ? "shadow-[0_0_0_6px_var(--yellow),0_0_0_9px_var(--ink)]" : "shadow-[0_0_0_3px_var(--ink)]"
                    )}
                    style={{ aspectRatio: "3.9 / 6.7", borderRadius: 14 }}
                    whileTap={{ scale: 0.98 }}
                    aria-pressed={on}
                    aria-label={`${d.name} sheet`}
                  >
                    {previews[d.id] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={previews[d.id]} alt={`${d.name} sheet`} className="h-full w-full rounded-[14px]" />
                    ) : (
                      <div className="h-full w-full rounded-[14px] bg-[var(--lav)]" />
                    )}
                    {loading.map((i) => (
                      <span
                        key={i}
                        className="absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center"
                        style={{ left: `${slotCenters()[i].left}%`, top: `${slotCenters()[i].top}%`, width: `${slotCenters()[i].size * 0.5}%`, aspectRatio: "1" }}
                      >
                        <motion.span
                          className="block h-full w-full rounded-full border-[3px] border-[var(--purple)] border-t-transparent"
                          animate={{ rotate: 360 }}
                          transition={{ duration: 0.9, repeat: Infinity, ease: "linear" }}
                        />
                      </span>
                    ))}
                    {on && (
                      <span className="absolute -right-2 -top-2 flex items-center justify-center rounded-full border-[3px] border-[var(--ink)] bg-[var(--yellow)] text-[var(--ink)]" style={{ width: u(3.2), height: u(3.2), minWidth: 30, minHeight: 30, fontSize: `max(15px, ${u(1.6)})` }}>
                        <Check aria-hidden className="booth-ico" />
                      </span>
                    )}
                  </motion.button>
                  <div className="mt-1.5 text-center">
                    <div className="t-h3" style={{ fontSize: `max(17px, ${u(1.8)})` }}>
                      {d.name}
                    </div>
                    <div className="t-body" style={{ fontSize: `max(14px, ${u(1.1)})` }}>
                      {loading.length ? `Drawing ${loading.length} more` : d.blurb}
                    </div>
                  </div>
                  <button
                    className={cn("btn w-full", on ? "btn-main" : "btn-soft")}
                    onClick={() => onToggle(d.id)}
                    style={{ maxWidth: 320 }}
                  >
                    {on ? "In your order" : `Add · ${priceLabel(bundlePrice(count + 1) - bundlePrice(count))}`}
                  </button>
                </div>
              );
            })}
          </div>
          {/* which sheet you're looking at (phone) */}
          <div className="flex justify-center landscape:hidden" style={{ gap: 8 }}>
            {SHEET_DESIGNS.map((d, i) => (
              <button
                key={d.id}
                aria-label={`Show ${d.name}`}
                onClick={() => scrollToSheet(i)}
                className={cn("h-2.5 rounded-full transition-all", i === shown ? "w-6 bg-[var(--ink)]" : "w-2.5 bg-white", picked.includes(d.id) && i !== shown && "bg-[var(--yellow)]")}
              />
            ))}
          </div>
        </div>

        {/* the order: what's in it, the price, the QR (laptop) / a pay button (phone) */}
        <div
          className="card z-10 flex shrink-0 flex-col landscape:mr-[var(--gut)] landscape:mb-[var(--gut)] landscape:w-[32%] landscape:self-center portrait:sticky portrait:bottom-0 portrait:rounded-b-none short:!w-full"
          style={{ gap: u(0.7), padding: u(1.3), ["--gut" as string]: u(2) } as React.CSSProperties}
        >
          <div className="flex flex-wrap items-center" style={{ gap: u(0.5) }}>
            <span className="t-h3">Your order</span>
            {picked.map((id) => (
              <span key={id} className="chip bg-[var(--lav)] text-[var(--ink)]">
                {getSheet(id).name}
              </span>
            ))}
            {!count && <span className="t-body">Add a sheet above</span>}
          </div>
          {tooMany && <div className="t-body booth-bad">Only {sheetsLeft} sheet{sheetsLeft === 1 ? "" : "s"} of paper left. Pick fewer.</div>}
          {count > 0 &&
            !tooMany &&
            (freeMode ? (
              <button className="btn btn-lg btn-main" onClick={() => onPaid()}>
                <Printer aria-hidden className="booth-ico" />
                Print {count === 1 ? "my sheet" : `my ${count} sheets`} · {count * STICKERS_PER_SHEET} stickers
              </button>
            ) : (
              <PayWithQr key={picked.join("+")} sheets={picked} onPaid={onPaid} onCheckout={onCheckout} onPayUrl={onPayUrl} compact={phone} />
            ))}
        </div>
      </section>
    </div>
  );
}

function PayWithQr({
  sheets,
  onPaid,
  onCheckout,
  onPayUrl,
  compact = false,
}: {
  sheets: SheetKind[];
  onPaid: (checkoutId?: string) => void;
  onCheckout: (checkoutId: string) => Promise<void>;
  onPayUrl?: (url: string | null, sheets: SheetKind[]) => void;
  /** phone: price + a big Pay button, QR on request */
  compact?: boolean;
}) {
  const [showQr, setShowQr] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  // paying on this same phone pauses this tab: only offer it once the order is safely sent
  const [sentAhead, setSentAhead] = useState(false);
  const [payUrl, setPayUrl] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "waiting" | "free" | "error">("loading");
  const paidRef = useRef(false);
  const price = bundlePrice(sheets.length);
  const onPayUrlRef = useRef(onPayUrl);
  onPayUrlRef.current = onPayUrl;

  useEffect(() => {
    let alive = true;
    let poll: ReturnType<typeof setInterval> | undefined;
    // guests often tap 2–3 sheets in a row: wait a beat before making a checkout
    const start = setTimeout(async () => {
      try {
        const res = await fetch("/api/booth/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sheets }),
        });
        const data = await res.json();
        if (!alive) return;
        if (data.free) return setState("free");
        if (!res.ok || !data.url) throw new Error(data.error);
        setQr(await QRCode.toDataURL(data.url, { width: 560, margin: 1, color: { dark: "#3a0a1e", light: "#ffffff" } }));
        setPayUrl(data.url);
        track("checkout_opened", { sheets: sheets.length, amount: bundlePrice(sheets.length) / 100 });
        setState("waiting");
        onCheckout(data.id)
          .catch((e) => console.error("order pre-send failed", e))
          .finally(() => {
            if (!alive) return;
            setSentAhead(true);
            // a paired phone can pay this checkout too (the order is already at the print station)
            onPayUrlRef.current?.(data.url, sheets);
          });
        poll = setInterval(async () => {
          try {
            const r = await fetch(`/api/booth/checkout?id=${data.id}`);
            const s = await r.json();
            if (s.paid && !paidRef.current) {
              paidRef.current = true;
              clearInterval(poll);
              sounds.success();
              track("order_paid", { sheets: sheets.length, amount: bundlePrice(sheets.length) / 100 });
              onPaid(data.id);
            }
          } catch {}
        }, 2000);
      } catch {
        if (alive) setState("error");
      }
    }, 600);
    return () => {
      alive = false;
      clearTimeout(start);
      if (poll) clearInterval(poll);
      onPayUrlRef.current?.(null, sheets);
    };
  }, [sheets, onPaid, onCheckout]);

  if (state === "free") {
    return (
      <button className="btn btn-lg btn-main w-fit" onClick={() => onPaid()}>
        <Printer aria-hidden className="booth-ico" />
        Print my sheets
      </button>
    );
  }

  if (compact && !showQr) {
    const ready = !!payUrl && sentAhead;
    return (
      <div className="flex flex-col" style={{ gap: u(0.5) }}>
        <div className="flex items-center" style={{ gap: u(1) }}>
          <div className="shrink-0">
            <div className="font-fun font-bold" style={{ fontSize: `max(30px, ${u(3.4)})`, lineHeight: 1 }}>
              {priceLabel(price)}
            </div>
            <div className="t-body">
              {sheets.length * STICKERS_PER_SHEET} stickers
            </div>
          </div>
          {ready ? (
            <a className="btn btn-lg btn-main flex-1 justify-center text-center" href={payUrl!} target="_blank" rel="noopener noreferrer">
              Pay {priceLabel(price)}
            </a>
          ) : (
            <button className="btn btn-lg btn-main flex-1" disabled>
              {state === "error" ? "Payment is down, ask staff" : "Getting ready…"}
            </button>
          )}
        </div>
        <div className="t-body flex items-center justify-between">
          <span>Apple Pay · Google Pay · card · prints right after</span>
          {qr && (
            <button className="min-h-[44px] px-2 font-bold text-[var(--ink)] underline" onClick={() => setShowQr(true)}>
              Show QR
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between" style={{ gap: u(1) }}>
      <div className="flex min-w-0 flex-col" style={{ gap: u(0.3) }}>
        <div className="font-fun font-bold" style={{ fontSize: u(3.6), lineHeight: 1 }}>
          {priceLabel(price)}
        </div>
        <div className="t-h3">Scan to pay</div>
        <div className="t-body">Apple Pay, Google Pay, card</div>
        {payUrl &&
          (sentAhead ? (
            // already on your phone? pay in a new tab: the order is already at the print station
            <a className="btn btn-soft mt-1 w-fit" href={payUrl} target="_blank" rel="noopener noreferrer">
              Pay here
            </a>
          ) : (
            <span className="t-body mt-1">Getting your sheets ready…</span>
          ))}
        {state === "waiting" && (
          <div className="t-body booth-ok flex items-center font-bold" style={{ gap: 6 }}>
            <Printer aria-hidden className="booth-ico" />
            Printing starts automatically
          </div>
        )}
      </div>
      <div className="flex aspect-square shrink-0 items-center justify-center overflow-hidden bg-white" style={{ width: `clamp(140px, ${u(17)}, 50%)` }}>
        {qr ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qr} alt="Scan to pay" className="h-full w-full" />
        ) : state === "error" ? (
          <span className="t-body booth-bad text-center">Payment is down. Please ask staff.</span>
        ) : (
          <Spinner size={4} />
        )}
      </div>
    </div>
  );
}

// ================================================================ printing

/**
 * Printing = the hand-off to the print station (the Mac running StixCut).
 * Uploads each sticker once plus a numbered guide per sheet, and puts the
 * order on the print queue with every sticker's exact spot, while the guest
 * watches their sheets.
 */
type PrintOrder = {
  id: string;
  sheets: SheetKind[];
  checkoutId: string | null;
  /** event links: who made it, and their originals for their record */
  event?: string;
  guest?: { id: string; token: string };
  photoUrl?: string | null;
  stickerUrl?: string | null;
  sheetUrls?: string[];
  /** printed trim under the stickers (event sheets) */
  frame?: string;
};

/** when the current guest's photo was taken: how long snap-to-queue takes goes in the server log */
let snapAt = 0;

const newOrderId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `o-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * No database: orders can't wait on the server, so the booth hands each one straight to the print
 * admin tab open in the same browser (BroadcastChannel), stickers included, and hears progress back.
 */
/**
 * The backup booth (?simple=1 on any booth link): no sign-up, straight to the camera, and the sheet
 * prints. Nothing about the guest is asked or kept.
 */
const SIMPLE = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("simple") === "1";
const simpleGuest = (): SavedGuest => ({ id: `simple-${Date.now().toString(36)}`, token: "", email: "" });
/** orders handed to the admin tab in this browser instead of the queue */
const localIds = new Set<string>();
const LOCAL_CHANNEL = "mesticker-local-print";
let localPrint: boolean | null = null;
const localProgress = new Map<string, OrderProgress>();
async function isLocalPrint() {
  if (localPrint === null) {
    localPrint = await fetch("/api/booth/event", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { stored?: boolean }) => d.stored === false)
      .catch(() => false);
  }
  return localPrint;
}
/** same pixels, smaller file: WebP at full size, lower quality only if still too big */
const shrink = (src: string) =>
  new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext("2d")!.drawImage(img, 0, 0);
      let out = c.toDataURL("image/webp", 0.95);
      if (out.length > 3_000_000) out = c.toDataURL("image/webp", 0.85);
      resolve(out.length < src.length ? out : src);
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
/** a sticker as a compact data URL (WebP keeps the transparent edge), so a whole sheet fits in one request */
const compact = (src: string) =>
  new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const k = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL("image/webp", 0.9));
    };
    img.onerror = () => reject(new Error("sticker image failed to load"));
    img.src = src;
  });
async function sendLocal(kit: KitItem[], order: PrintOrder): Promise<boolean> {
  const unique = Array.from(new Set(kit.map((k) => k.src)));
  const small = new Map(await Promise.all(unique.map(async (s) => [s, await compact(s)] as const)));
  localIds.add(order.id);
  const message = {
    type: "order",
    order: { id: order.id, productId: order.sheets.join("+"), frame: order.frame ?? null, items: kit.map((k) => ({ sheet: k.sheet, n: k.n, url: small.get(k.src), x: k.x, y: k.y, w: k.w, h: k.h, ...(k.brand ? { brand: true } : {}) })) },
  };
  const ch = new BroadcastChannel(LOCAL_CHANNEL);
  return new Promise<boolean>((resolve) => {
    let tries = 0;
    const post = () => ch.postMessage(message);
    const timer = setInterval(() => {
      // keep offering it until the admin tab answers (it may be opened a moment later)
      if (++tries > 100) {
        clearInterval(timer);
        resolve(false);
      } else post();
    }, 3000);
    ch.onmessage = (e) => {
      const m = e.data as { type?: string; id?: string; progress?: OrderProgress };
      if (m?.id !== order.id) return;
      if (m.type === "ack") {
        clearInterval(timer);
        resolve(true);
      }
      if (m.type === "progress" && m.progress) localProgress.set(order.id, m.progress);
    };
    post();
  });
}

/** Upload each sticker once plus the guides, and put the order on the print queue. */
async function sendKit(guides: string[], kit: KitItem[], order: PrintOrder): Promise<boolean> {
  if (await isLocalPrint()) return sendLocal(kit, order);
  try {
    if (await sendQueued(guides, kit, order)) return true;
  } catch (e) {
    console.error("queue failed, handing the order to the admin tab on this device", e);
  }
  // the queue didn't take it (often a dropped connection): offer it to an admin tab in this
  // same browser, and keep retrying the queue every 5 s; whichever takes it first wins
  return new Promise<boolean>((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (!done && ok) {
        done = true;
        resolve(true);
      }
    };
    sendLocal(kit, order).then((ok) => ok && finish(true));
    (async () => {
      for (let i = 0; i < 120 && !done; i++) {
        await new Promise((r) => setTimeout(r, 5000));
        if (done) return;
        try {
          if (await sendQueued(guides, kit, order)) {
            localIds.delete(order.id);
            return finish(true);
          }
        } catch {}
      }
      if (!done) {
        done = true;
        resolve(false);
      }
    })();
  });
}
async function sendQueued(guides: string[], kit: KitItem[], order: PrintOrder): Promise<boolean> {
  const up = async (raw: string) => {
    // Vercel refuses request bodies over 4.5 MB: re-encode big ones as WebP at full size
    const image = raw.startsWith("data:") && raw.length > 3_000_000 ? await shrink(raw) : raw;
    return fetch("/api/upload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image }) })
      .then((r) => r.json())
      .then((d) => {
        if (!d.url) throw new Error("upload failed");
        return d.url as string;
      });
  };
  const unique = Array.from(new Set(kit.map((k) => k.src)));
  const [guideUrls, imageUrls] = await Promise.all([Promise.all(guides.map(up)), Promise.all(unique.map(up))]);
  const urlOf = new Map(unique.map((s, i) => [s, imageUrls[i]]));
  const res = await fetch("/api/booth/kit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      guide: guideUrls[0],
      guides: guideUrls,
      items: kit.map((k) => ({ sheet: k.sheet, n: k.n, url: urlOf.get(k.src), x: k.x, y: k.y, w: k.w, h: k.h, ...(k.brand ? { brand: true } : {}) })),
      order,
      sinceSnapMs: snapAt ? Date.now() - snapAt : null,
    }),
  });
  const data = await res.json();
  return !!data.queued;
}

/** What /api/booth/order-status returns. */
type OrderProgress = {
  status: "queued" | "printing" | "done" | "failed";
  stage: "preparing" | "printing" | null;
  stageAt: string | null;
  verified: boolean;
  ahead: number;
  sheets: number;
  serverTime: string;
  claimedAt?: string | null;
  detail?: string | null;
  sheetSeconds?: number;
  aheadSeconds?: number;
};
const SHEET_SECONDS = 400; // print + cut per sheet, until the station has measured its own

const clock = (sec: number) => `${Math.floor(Math.max(0, sec) / 60)}:${String(Math.round(Math.max(0, sec)) % 60).padStart(2, "0")}`;
/** the printer's own words, for a guest */
const friendly = (detail: string | null | undefined) => {
  const d = (detail ?? "").toLowerCase();
  if (!d) return null;
  if (d.includes("sending")) return "Sending your sheet to the printer";
  if (d.includes("yellow")) return "Printing: yellow layer";
  if (d.includes("magenta")) return "Printing: red layer";
  if (d.includes("cyan")) return "Printing: blue layer";
  if (d.includes("overcoat") || d.includes("laminat")) return "Printing: glossy coat";
  if (d.includes("cut")) return "Cutting out your stickers ✂️";
  if (d.includes("loading paper") || d.includes("feed")) return "Loading the paper";
  if (d.includes("print")) return "Printing your stickers";
  return null;
};

/** Turn the order's live status into a bar position (0–1), a line of text and the seconds left (measured, not guessed). */
function printPhase(sent: "sending" | "queued" | "error", p: OrderProgress | null, clockSkew: number): { pct: number; label: string; detail?: string; left?: number } {
  if (sent === "error") return { pct: 0.02, label: "Couldn't reach the printer", detail: "Please tell staff: your payment went through." };
  if (sent === "sending" || !p) return { pct: 0.04, label: "Sending to the printer…" };
  const since = (iso: string | null) => (iso ? Math.max(0, (Date.now() + clockSkew - Date.parse(iso)) / 1000) : 0);
  if (p.status === "failed") return { pct: 0.5, label: "The printer hit a snag", detail: "Staff have been told and will sort it out." };
  if (p.status === "done") return { pct: 1, label: "Done! Grab your stickers 🎉" };
  const per = (p.sheetSeconds || SHEET_SECONDS) * p.sheets;
  if (p.status === "queued") {
    if (!p.verified) return { pct: 0.08, label: "Confirming your payment…" };
    const left = (p.aheadSeconds || 0) + per;
    return p.ahead > 0
      ? { pct: 0.12, label: `In line: ${p.ahead} ${p.ahead === 1 ? "sheet" : "sheets"} ahead of you`, detail: `Ready in about ${clock(left)}`, left }
      : { pct: 0.16, label: "You're up next!", detail: `Ready in about ${clock(left)}`, left };
  }
  // printing: the clock runs from when the station took the order; the label is what the printer says it's doing
  const t = since(p.claimedAt ?? p.stageAt);
  const left = Math.max(5, Math.round(per - t));
  const doing = friendly(p.detail) ?? (p.stage !== "printing" ? "Getting your sheet ready" : t < per * 0.45 ? "Printing your stickers" : "Cutting out your stickers ✂️");
  return { pct: Math.min(0.97, 0.2 + 0.77 * (t / per)), label: doing, detail: t > per ? "Almost there…" : `${clock(left)} left`, left };
}

function PrintKit({ guides, kit, order, onDone, waitWith }: { guides: string[] | null; kit: KitItem[] | null; order: PrintOrder | null; onDone: () => void; waitWith?: (status: React.ReactNode, info: WaitInfo) => React.ReactNode }) {
  const [sent, setSent] = useState<"sending" | "queued" | "error">("sending");
  const [progress, setProgress] = useState<OrderProgress | null>(null);
  const [skew, setSkew] = useState(0);
  const [, tick] = useState(0);

  useEffect(() => {
    if (!kit || !guides || !order) return;
    let alive = true;
    (async () => {
      try {
        const queued = await sendKit(guides, kit, order);
        if (alive) setSent(queued ? "queued" : "error");
      } catch {
        if (alive) setSent("error");
      }
    })();
    return () => {
      alive = false;
    };
  }, [kit, guides, order]);

  // live status from the print station, every 2 s until it's done
  useEffect(() => {
    if (sent !== "queued" || !order) return;
    let alive = true;
    const poll = async () => {
      try {
        let p: OrderProgress;
        if (localPrint || localIds.has(order.id)) {
          // no database: the admin tab tells this tab how the print is going
          const lp = localProgress.get(order.id);
          if (!lp) return;
          p = { ...lp, serverTime: new Date().toISOString() };
        } else {
          const r = await fetch(`/api/booth/order-status?id=${encodeURIComponent(order.id)}`, { cache: "no-store" });
          if (!r.ok) return;
          p = (await r.json()) as OrderProgress;
        }
        if (!alive) return;
        setSkew(Date.parse(p.serverTime) - Date.now());
        setProgress((prev) => {
          if (p.status === "done" && prev?.status !== "done") sounds.success();
          return p;
        });
      } catch {}
    };
    poll();
    const id = setInterval(poll, 2000);
    const t = setInterval(() => tick((n) => n + 1), 1000); // smooth countdown between polls
    return () => {
      alive = false;
      clearInterval(id);
      clearInterval(t);
    };
  }, [sent, order]);

  const phase = printPhase(sent, progress, skew);
  const done = progress?.status === "done";
  const n = order?.sheets.length ?? 1;

  const status = (
    <div className="flex flex-col items-center text-center" style={{ gap: u(0.8) }}>
      <div className="flex items-center" style={{ gap: u(1) }}>
        {guides?.[0] && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={guides[0]} alt="Your sheet" className="shrink-0 rounded-md bg-white shadow-[0_0_0_2px_var(--ink)] short:hidden" style={{ height: `max(72px, ${u(11)})`, aspectRatio: "3.9 / 6.7" }} />
        )}
        <div className="flex flex-col text-left" style={{ gap: 2 }}>
          <div className="t-h3">{n === 1 ? "Your sheet" : `Your ${n} sheets`}</div>
          <div className={cn("t-body font-bold", done ? "booth-ok" : (sent === "error" || progress?.status === "failed") && "booth-bad")}>{plain(phase.label)}</div>
          {phase.detail && <div className="t-body">{phase.detail}</div>}
        </div>
      </div>
      <div className="h-5 w-full overflow-hidden rounded-full border-[2.5px] border-[var(--ink)] bg-white" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(phase.pct * 100)}>
        <motion.div
          className={cn("h-full rounded-full", done ? "bg-[var(--ok)]" : "bg-[var(--yellow)]")}
          animate={{ width: `${phase.pct * 100}%` }}
          transition={{ duration: 0.8 }}
        />
      </div>
      <div className="t-body flex w-full justify-between" style={{ fontSize: `max(13px, ${u(1)})` }}>
        <span>Sent</span>
        <span>In line</span>
        <span>Printing</span>
        <span>Cut</span>
      </div>
      {/* always there, so staff can move on if the station is offline; loud once it's done */}
      <button className={done ? "btn btn-lg btn-main" : "btn btn-soft"} onClick={onDone}>
        {done ? "Got them!" : "I've got my stickers"}
      </button>
    </div>
  );

  // seconds until the sheet is in hand (for the event video's pacing)
  const etaSec = done ? 0 : (phase.left ?? ((progress?.sheetSeconds || SHEET_SECONDS) * n + 20));
  return waitWith ? <>{waitWith(status, { pct: phase.pct, label: phase.detail ? `${phase.label} · ${phase.detail}` : phase.label, done, etaSec })}</> : <PlayWhileYouWait status={status} />;
}

// ================================================================ done

function Done({
  sticker,
  digitalUrl,
  emailOn,
  autoEmailedTo,
  onFinish,
  claim,
}: {
  sticker: string | null;
  digitalUrl: string | null;
  emailOn: boolean;
  autoEmailedTo: string | null;
  onFinish: () => void;
  /** event links: the QR also signs the guest up and claims this order */
  claim?: { event: string; orderId: string } | null;
}) {
  const [qr, setQr] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [sendState, setSendState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [sentTo, setSentTo] = useState<string | null>(null);

  useEffect(() => {
    if (!digitalUrl) return;
    const page = `${location.origin}/booth/get?u=${encodeURIComponent(digitalUrl)}${claim ? `&e=${claim.event}&o=${claim.orderId}` : ""}`;
    QRCode.toDataURL(page, { width: 420, margin: 1, color: { dark: "#3a0a1e", light: "#ffffff" } }).then(setQr).catch(() => {});
  }, [digitalUrl, claim]);

  const send = async () => {
    if (!digitalUrl || !email) return;
    setSendState("sending");
    try {
      const r = await fetch("/api/booth/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageUrl: digitalUrl, email }),
      });
      const d = await r.json();
      if (!r.ok || !d.sent) throw new Error();
      setSentTo(d.to);
      setSendState("sent");
      setEmail("");
      sounds.success();
    } catch {
      setSendState("error");
    }
  };

  return (
    <div className="relative h-full w-full">
      <Confetti />
      <Split>
        <div className="relative flex items-center justify-center short:hidden landscape:h-full landscape:w-[34%] portrait:w-full portrait:min-h-0 portrait:flex-1">
          {sticker && (
            <motion.img
              src={sticker}
              alt=""
              className="die-cut h-[80%] max-h-full max-w-full object-contain"
              animate={{ rotate: [-5, 5, -5], scale: [1, 1.04, 1] }}
              transition={{ duration: 2.4, repeat: Infinity }}
            />
          )}
        </div>
        <div className="flex flex-col landscape:w-[54%] short:!w-full portrait:items-center portrait:text-center" style={{ gap: u(1.4) }}>
          <h2 className="t-h2">
            Peel, stick, <span className="pop">show off!</span>
          </h2>
          <p className="t-lead short:hidden">Grab your stickers from the tray, and take the pics with you.</p>

          <div className="card flex w-full flex-wrap items-center text-left portrait:justify-center" style={{ gap: u(1.6), padding: u(1.4) }}>
            {/* phone QR */}
            <div className="flex items-center" style={{ gap: u(1.2) }}>
              <div className="flex shrink-0 items-center justify-center bg-white" style={{ width: `max(104px, ${u(12)})`, height: `max(104px, ${u(12)})` }}>
                {qr ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={qr} alt="Scan to save" className="h-full w-full" />
                ) : (
                  <Spinner size={3} />
                )}
              </div>
              <div style={{ maxWidth: "15em" }}>
                <div className="t-h3">{claim && !autoEmailedTo ? "Get all your stickers" : "Save to your phone"}</div>
                <div className="t-body">{claim && !autoEmailedTo ? "Scan, add your email, and we'll send you every sticker." : "Scan with your camera, then tap Save or text it to friends."}</div>
              </div>
            </div>

            {/* email */}
            {emailOn && (
              <div className="flex min-w-[240px] flex-1 flex-col" style={{ gap: u(0.6) }}>
                <div className="t-h3 flex items-center" style={{ gap: u(0.6) }}><Mail aria-hidden className="booth-ico" />Email me the pics</div>
                {autoEmailedTo && <div className="t-body booth-ok font-bold">Sent to {autoEmailedTo}</div>}
                {sendState === "sent" ? (
                  <div className="t-body booth-ok font-bold">Sent to {sentTo}! Check your inbox.</div>
                ) : (
                  <form
                    className="flex"
                    style={{ gap: u(0.6) }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      send();
                    }}
                  >
                    <input
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      placeholder="you@email.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="booth-input flex-1"
                      aria-label="Your email"
                      style={{ userSelect: "text" }}
                    />
                    <button className="btn btn-main" disabled={!email || !digitalUrl || sendState === "sending"}>
                      {sendState === "sending" ? "Sending…" : "Send"}
                    </button>
                  </form>
                )}
                {sendState === "error" && <div className="t-body booth-bad">Couldn&apos;t send. Check the address and try again.</div>}
              </div>
            )}
          </div>

          <button className="btn btn-soft w-fit" onClick={onFinish}>
            Done
          </button>
        </div>
      </Split>
    </div>
  );
}

function Confetti() {
  const colors = ["#ffd21f", "#ffffff", "#9bdcff", "#ffdce8"];
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {Array.from({ length: 48 }).map((_, i) => (
        <motion.div
          key={i}
          className="absolute rounded-sm"
          style={{ left: `${(i * 37) % 100}%`, width: u(0.8), height: u(1.1), background: colors[i % colors.length] }}
          initial={{ y: -40, rotate: 0, opacity: 1 }}
          animate={{ y: "110vh", rotate: 360 * (i % 2 ? 1 : -1) }}
          transition={{ duration: 3 + (i % 5) * 0.5, delay: (i % 10) * 0.15, ease: "easeIn" }}
        />
      ))}
    </div>
  );
}
