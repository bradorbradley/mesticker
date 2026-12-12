"use client";

/**
 * Screens for a booked event's own booth (/booth/<slug> with a `look`): the hosts as chibi mascots,
 * the event's art and colours, a one-picture reveal, and the welcome video that plays while the
 * sheet prints. The flow underneath is the regular booth's.
 */
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import QRCode from "qrcode";
import type { PartyEvent } from "@/lib/party-events";
import { u } from "./units";
import { cn } from "@/lib/utils";
import { LAYOUTS, SHEET_H, SHEET_W } from "@/lib/sheet-layouts";
import ImageRevealSlider from "@/components/image-reveal";
import { CarolGames } from "./games/carol-games";

type Look = NonNullable<PartyEvent["look"]>;

/**
 * The welcome video's music. Phones only let a page play sound from inside a tap, and the video
 * starts a few seconds after the guest taps Print, so the tap "unlocks" this one audio element
 * (start + immediate pause) and the video plays it later.
 */
let music: HTMLAudioElement | null = null;
export function primeMusic(url?: string) {
  if (!url || typeof Audio === "undefined") return;
  if (!music || !music.src.endsWith(url)) {
    music = new Audio(url);
    music.loop = true;
    music.preload = "auto";
  }
  const a = music;
  a.muted = true;
  a.play()
    .then(() => {
      a.pause();
      a.currentTime = 0;
      a.muted = false;
    })
    .catch(() => {
      a.muted = false;
    });
}

/** The hosts side by side, gently bobbing: the event's mascots. */
export function HostsMascot({ look, className, style }: { look: Look; className?: string; style?: React.CSSProperties }) {
  return (
    <div className={`flex items-end justify-center overflow-visible ${className ?? ""}`} style={style}>
      {look.hosts.map((h, i) => (
        <motion.img
          key={h.name}
          src={h.img}
          alt={h.name}
          className="h-full min-w-0 object-contain drop-shadow-[0_8px_14px_rgba(80,10,10,0.25)]"
          style={{ width: `${100 / look.hosts.length + 4}%`, marginLeft: i ? "-4%" : 0, zIndex: i === 1 ? 2 : 1 }}
          animate={{ y: [0, i === 1 ? -10 : -6, 0], rotate: [0, i % 2 ? 2 : -2, 0] }}
          transition={{ duration: 1.6 + i * 0.25, repeat: Infinity, ease: "easeInOut" }}
        />
      ))}
    </div>
  );
}

/** Start screen: the invite, the hosts, tap to start, and a QR to use your own phone. */
export function EventAttract({ event, look, onStart, outOfPaper, qrPath, phone }: { event: PartyEvent; look: Look; onStart: () => void; outOfPaper: boolean; qrPath: string; phone: boolean }) {
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    if (phone) return;
    QRCode.toDataURL(`${location.origin}${qrPath}`, { width: 360, margin: 1, color: { dark: "#3a1410", light: "#ffffff" } })
      .then(setQr)
      .catch(() => {});
  }, [phone, qrPath]);

  return (
    <button className="relative flex h-full w-full items-center justify-center text-left" onClick={onStart} disabled={outOfPaper}>
      <div className="flex h-full w-full items-center justify-center landscape:flex-row portrait:flex-col" style={{ gap: u(3), padding: `${u(1)} ${u(4)} ${u(2.5)}` }}>
        <div className="flex w-full min-w-0 flex-col items-center text-center landscape:w-[50%] short:gap-2" style={{ gap: u(1.6) }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={look.logo} alt={event.name} className="w-[min(92%,640px)] max-w-full object-contain drop-shadow-[0_10px_20px_rgba(80,10,10,0.25)] short:max-h-[36vh] short:w-auto" />
          {event.when && <div className="carol-ribbon short:!text-[18px]">{event.when}</div>}
          <p className="t-lead max-w-[28ch] short:hidden">Become a cartoon and peel off your own sticker sheet, printed right here. Free tonight!</p>
          {outOfPaper ? (
            <div className="t-h3 card w-fit" style={{ padding: `${u(1.2)} ${u(2.4)}` }}>
              Out of stickers. Back in a minute!
            </div>
          ) : (
            <motion.div className="btn btn-lg btn-main w-fit" animate={{ scale: [1, 1.06, 1] }} transition={{ duration: 1.4, repeat: Infinity }}>
              Tap to start {look.emoji ?? "🎄"}
            </motion.div>
          )}
          <ol className="flex flex-wrap justify-center short:hidden" style={{ gap: `${u(0.6)} ${u(1.4)}` }}>
            {["Snap a pic", "See your cartoon", "Print & peel"].map((t, i) => (
              <li key={t} className="t-body flex items-center" style={{ gap: u(0.6) }}>
                <span className="carol-num">{i + 1}</span>
                {t}
              </li>
            ))}
          </ol>
        </div>
        <div className="relative flex items-center justify-center landscape:h-full landscape:flex-1 portrait:w-full portrait:min-h-0 portrait:flex-1">
          <HostsMascot look={look} className="h-[62%] max-h-full w-full portrait:h-full short:h-[78%]" />
          {qr && !phone && !outOfPaper && (
            <div className="card absolute bottom-[3%] right-[2%] z-20 flex items-center short:hidden" style={{ gap: u(1), padding: u(1) }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt="Scan to use your phone" className="shrink-0 bg-white" style={{ width: `max(96px, ${u(10)})`, height: `max(96px, ${u(10)})` }} />
              <div style={{ maxWidth: "10em" }}>
                <div className="t-h3">📱 Use your phone</div>
                <div className="t-body">Scan to snap on your own phone. It prints right here.</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </button>
  );
}

/** One picture: the guest's cartoon, then straight to printing (no sheet choices). */
export function EventReveal({ sticker, onPrint, onRetake, onRetry, canRetry, form }: { sticker: string; onPrint: () => void; onRetake: () => void; onRetry: () => void; canRetry: boolean; form?: React.ReactNode }) {
  return (
    <div className={cn("flex h-full w-full items-center landscape:flex-row landscape:justify-center portrait:flex-col", form && "portrait:overflow-y-auto")} style={{ gap: form ? u(1.2) : u(3), padding: form ? `${u(0.8)} ${u(2)} ${u(1.5)}` : `${u(1)} ${u(4)} ${u(2.5)}` }}>
      <div className={cn("relative flex items-center justify-center landscape:h-full landscape:w-[44%] portrait:w-full", form ? "portrait:h-[32vh] portrait:shrink-0" : "portrait:min-h-0 portrait:flex-1")}>
        <motion.div
          className="absolute rounded-full"
          style={{ width: "78%", aspectRatio: "1", background: "radial-gradient(circle, rgba(255,214,140,0.55), transparent 65%)" }}
          animate={{ scale: [0.95, 1.05, 0.95], opacity: [0.7, 1, 0.7] }}
          transition={{ duration: 2.4, repeat: Infinity }}
        />
        <motion.img
          src={sticker}
          alt="Your cartoon"
          className="die-cut relative max-h-[88%] max-w-[88%] object-contain"
          initial={{ scale: 0.3, rotate: -18, opacity: 0 }}
          animate={{ scale: 1, rotate: -3, opacity: 1 }}
          transition={{ type: "spring", stiffness: 140, damping: 11 }}
        />
      </div>
      <div className={cn("flex flex-col landscape:w-[48%] portrait:items-center portrait:text-center", form && "w-full max-w-md landscape:max-h-full landscape:overflow-y-auto landscape:py-2")} style={{ gap: form ? u(1) : u(1.6) }}>
        <h2 className="t-h2">
          Look at <span className="pop">you!</span>
        </h2>
        <p className={form ? "t-body short:hidden" : "t-lead"}>{form ? "Add your name for your name stickers, then print!" : "Your sheet: this cartoon, you with Fred, Augustine & Alex, name stickers and 8 festive poses."}</p>
        {form ?? (
          <button className="btn btn-lg btn-main w-fit" onClick={onPrint}>
            🖨️ Print my stickers
          </button>
        )}
        <div className="flex flex-wrap" style={{ gap: u(1) }}>
          <button className="btn btn-soft" onClick={onRetake}>
            📸 New photo
          </button>
          {canRetry && (
            <button className="btn btn-soft" onClick={onRetry}>
              🔄 Redraw it
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The welcome video while the sheet prints, full screen: a little story starring the guest. The
 * hosts say hi, there's a knock, the guest's cartoon walks in, Santa needs help, and the guest goes on
 * an adventure using their own pose stickers, with comic captions, speech bubbles and music.
 *
 * Staged, not piled up: at most three characters at a time, each in its own spot (left / centre /
 * right), sized to the stage, bubbles above whoever's talking. Paced to the real wait: the whole
 * story stretches or tightens to the print's estimated time, then `onEnd` (the save screen).
 */
type Slot = "L" | "C" | "R" | "LC" | "RC";
type Actor = { key: string; src: string; at: Slot; anim?: "bob" | "jump" | "fly" | "zoom"; big?: boolean; lift?: number };
type Beat = {
  scene: "home" | "street" | "roof";
  ms: number;
  cast: Actor[];
  caption?: string;
  bubble?: { who: string; text: string };
  ribbon?: string;
  door?: "knock" | "open";
  notes?: boolean;
  /** manga-style motion: speed lines, an impact flash, a camera shake */
  fx?: ("speed" | "impact" | "shake" | "flash")[];
  /** a big comic sound word, e.g. "WHOOSH!" */
  sfx?: string;
  /** punch in on whoever has this key */
  zoom?: string;
  /** an interactive chapter: play CarolGames game N (0 snowball toss, 1 target practice, 2 memory) */
  game?: number;
};
const SLOT_X: Record<Slot, number> = { L: 4, LC: 20, C: 36, RC: 52, R: 68 }; // left edge, % of stage width
const ACTOR_W = 28; // % of stage width
const ACTOR_BIG = 34;

export function storyBeats(event: PartyEvent, look: Look, me: string, pose: (k: number) => string, name: string | null): Beat[] {
  const who = name || "friend";
  const hosts = look.hosts;
  const host = (i: number) => hosts[Math.min(i, hosts.length - 1)];
  // die-cut versions (white sticker edge) so the hosts match the guest's stickers
  const H = (i: number, at: Slot, extra: Partial<Actor> = {}): Actor => ({ key: `h${i}`, src: host(i).cut ?? host(i).img, at, anim: "bob", ...extra });
  const santa = look.cameo?.cut ?? look.cameo?.img ?? hosts[0].img;
  const S = (at: Slot, extra: Partial<Actor> = {}): Actor => ({ key: "santa", src: santa, at, anim: "bob", ...extra });
  const G = (at: Slot, extra: Partial<Actor> = {}): Actor => ({ key: "guest", src: me, at, anim: "bob", big: true, ...extra });
  const P = (k: number, at: Slot, extra: Partial<Actor> = {}): Actor => ({ key: `p${k}`, src: pose(k), at, anim: "bob", big: true, ...extra });
  const n = (i: number) => hosts[Math.min(i, hosts.length - 1)].name;
  // all the hosts in a row (two hosts stand left and right)
  const trio = (extra: Partial<Actor> = {}) => (hosts.length === 2 ? [H(0, "L", extra), H(1, "R", extra)] : [H(0, "L", extra), H(1, "C", extra), H(2, "R", extra)]);
  const names = hosts.length === 2 ? `${n(0)} & ${n(1)}` : `${n(0)}, ${n(1)} & ${n(2)}`;
  const last = Math.min(2, hosts.length - 1);
  const sp = look.storyPoses ?? { saved: 4, finale: 3 };
  const cheer = (look.cheer ?? ["Merry", "Christmas!"]).join(" ");
  // sticker order: 0 reindeer, 1 stocking, 2 ornament, 3 carols with the hosts, 4 stockings with the hosts, 5 Santa's sleigh
  // One room, one story, two games: the guest arrives, Santa swipes the presents (Target Practice
  // wins them back), then nobody remembers who's coming (Memory Match), then everyone sings.
  return [
    { scene: "home", ms: 2400, cast: trio({ anim: "jump" }), caption: `WELCOME TO ${event.name.toUpperCase()}!`, sfx: "♪♫♪", fx: ["flash"] },
    { scene: "home", ms: 2400, cast: trio(), bubble: { who: "h1", text: `We're ${names}!` } },
    { scene: "home", ms: 1800, cast: trio(), caption: "KNOCK KNOCK!", door: "knock", fx: ["shake"], sfx: "KNOCK!" },
    { scene: "home", ms: 2400, cast: [H(0, "L"), G("RC", { anim: "jump" })], door: "open", ribbon: `It's ${who}!`, fx: ["impact", "flash"], sfx: "TA-DA!" },
    { scene: "home", ms: 2300, cast: [H(0, "L"), H(1, "LC"), G("R")], bubble: { who: "h1", text: `Welcome, ${who}! Presents are under the tree 🎁` } },
    { scene: "home", ms: 2300, cast: [G("R"), S("L", { anim: "jump" })], caption: "BUT WAIT…", bubble: { who: "santa", text: "Ho ho ho… mine now!" }, fx: ["shake"], sfx: "SWIPE!" },
    { scene: "home", ms: 2400, cast: [G("LC", { anim: "jump" }), H(last, "R", { anim: "jump" })], bubble: { who: `h${last}`, text: "He took the presents! Get him!" }, fx: ["speed"], sfx: "HEY!" },
    { scene: "home", ms: 28000, cast: [], game: 1 },
    { scene: "home", ms: 2500, cast: [G("L", { anim: "jump" }), S("R")], bubble: { who: "santa", text: "Okay, okay! Here, take them back!" }, sfx: "SPLAT!", fx: ["impact"] },
    { scene: "home", ms: 2300, cast: [P(sp.saved, "C", { anim: "jump", big: true })], caption: "PRESENTS SAVED!", fx: ["flash"], sfx: "YAY!" },
    { scene: "home", ms: 2600, cast: trio(), bubble: { who: "h0", text: "Wait… who else is coming tonight?" } },
    { scene: "home", ms: 2300, cast: [H(1, "L"), G("R", { anim: "jump" })], bubble: { who: "guest", text: "Let's match the guest list!" }, fx: ["speed"] },
    { scene: "home", ms: 30000, cast: [], game: 2 },
    { scene: "home", ms: 3200, cast: [P(sp.finale, "C", { anim: "jump", big: true })], caption: "AND EVERYONE SANG!", notes: true, fx: ["flash"], ribbon: `${cheer} 🎄` },
  ];
}

export function WelcomeVideo({ event, look, sticker, poses = [], name, etaSec, onEnd, games = false, script, quiet = false }: { event: PartyEvent; look: Look; sticker: string | null; poses?: (string | null | false)[]; name: string | null; etaSec?: number; onEnd?: () => void; games?: boolean; /** play these beats instead of the story (the opener while the cartoon is drawn) */ script?: Beat[]; /** no music */ quiet?: boolean }) {
  const me = sticker ?? look.hosts[0].img;
  const pose = (k: number) => (typeof poses[k] === "string" ? (poses[k] as string) : me);
  // the games are chapters of the story (left out when watching it again)
  const beats = script ?? storyBeats(event, look, me, pose, name).filter((b) => games || b.game == null);
  const gameStickers = Array.from(new Set([...poses.filter((p): p is string => typeof p === "string"), me]));
  // pace the whole story to the estimated wait (fixed once it starts)
  const pace = useRef<number | null>(null);
  if (pace.current === null) {
    const base = beats.reduce((t, b) => t + b.ms, 0);
    pace.current = etaSec && base ? 1 : 1; // fixed: games fill the rest of the wait
    try {
      const forced = Number(localStorage.getItem("mesticker-story-pace")); // testing: e.g. 0.3
      if (forced > 0) pace.current = forced;
    } catch {}
  }
  // load every backdrop and sticker up front so no scene starts blank
  useEffect(() => {
    const urls = [look.scene, look.scenes?.street, look.scenes?.roof, ...beats.flatMap((b) => b.cast.map((c) => c.src))].filter((x): x is string => !!x);
    new Set(urls).forEach((u) => {
      const im = new Image();
      im.src = u;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [i, setI] = useState(0);
  const next = () => (i + 1 < beats.length ? setI(i + 1) : onEnd?.());
  useEffect(() => {
    if (beats[i].game != null) return; // a game chapter moves on when it's played
    const t = setTimeout(next, beats[i].ms * pace.current!);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i]);
  const beat = beats[i];

  // measure the stage so characters and bubbles are placed in real pixels
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const tall = size.h > size.w * 0.8; // portrait phones: a 4:5 stage, cropped backdrop, no door
  const stageW = size.w && size.h ? Math.min(size.w, size.h * (tall ? 0.8 : 16 / 9)) : 0;
  const stageH = tall ? stageW / 0.8 : stageW * (9 / 16);
  const floor = stageH * 0.05;
  const widthOf = (a: Actor) => (stageW * (a.big ? ACTOR_BIG : ACTOR_W)) / 100;
  const heightOf = (a: Actor) => widthOf(a) * 1.18;
  const xOf = (a: Actor) => (stageW * SLOT_X[a.at]) / 100 + (a.big ? -stageW * 0.03 : 0);
  const yOf = (a: Actor) => floor + (stageH * (a.lift ?? 0)) / 100;

  // music, unlocked by the Print tap (primeMusic)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [muted, setMuted] = useState(false);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    if (!look.music || quiet) return;
    if (!music || !music.src.endsWith(look.music)) primeMusic(look.music);
    const a = music!;
    a.volume = 0.55;
    a.muted = false;
    audioRef.current = a;
    a.play().catch(() => setBlocked(true));
    return () => {
      a.pause();
      audioRef.current = null;
    };
  }, [look.music, quiet]);
  useEffect(() => {
    if (audioRef.current) audioRef.current.muted = muted;
  }, [muted]);

  const backdrop = (beat.scene === "street" ? look.scenes?.street : beat.scene === "roof" ? look.scenes?.roof : look.scene) ?? look.scene;
  const speaker = beat.bubble ? beat.cast.find((a) => a.key === beat.bubble!.who) : undefined;
  const rightSide = !!speaker && xOf(speaker) + widthOf(speaker) / 2 > stageW * 0.55; // bubble grows leftward, tail on the right
  const bubbleLeft = speaker ? Math.max(8, Math.min(stageW - stageW * 0.46, xOf(speaker) + widthOf(speaker) * 0.15)) : stageW * 0.3;
  const bubbleRight = speaker ? Math.max(8, stageW - (xOf(speaker) + widthOf(speaker) * 0.85)) : 0;
  const fx = new Set(beat.fx ?? []);
  const zoomed = beat.zoom ? beat.cast.find((a) => a.key === beat.zoom) : undefined;
  const zoomOn = !!zoomed && stageW > 0;
  const zoomAt = zoomed ? `${((xOf(zoomed) + widthOf(zoomed) / 2) / (stageW || 1)) * 100}% ${100 - ((yOf(zoomed) + heightOf(zoomed) * 0.7) / (stageH || 1)) * 100}%` : "50% 50%";
  const bubbleBottom = speaker ? Math.min(stageH * 0.78, yOf(speaker) + heightOf(speaker) * 0.92) : stageH * 0.6;

  return (
    <div ref={box} className="relative flex h-full w-full items-center justify-center overflow-hidden">
      {/* the same scene, blurred, fills the screen around the stage */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={backdrop} alt="" className="absolute inset-0 h-full w-full scale-110 object-cover blur-2xl brightness-75" />
      {stageW > 0 && (
        <div className="relative overflow-hidden rounded-[18px] shadow-[0_18px_50px_rgba(0,0,0,0.45)]" style={{ width: stageW, height: stageH }}>
          {/* the "camera": punches in on the speaker, shakes on impacts */}
          <motion.div
            className="absolute inset-0"
            style={{ transformOrigin: zoomAt }}
            animate={{ scale: zoomOn ? 1.22 : i % 2 ? 1.08 : 1.02, x: fx.has("shake") ? [0, -10, 9, -7, 6, -3, (i % 2) * 0.01] : 0, y: fx.has("shake") ? [0, 5, -6, 4, -2, (i % 2) * 0.01] : 0 }}
            transition={{ scale: { duration: 0.5, ease: "easeOut" }, x: { duration: 0.45 }, y: { duration: 0.45 } }}
          >
          <AnimatePresence initial={false}>
            <motion.img key={beat.scene} src={backdrop} alt="" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: tall ? "40% 50%" : "50% 50%" }} initial={{ opacity: 0, scale: 1.06 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.7 }} />
          </AnimatePresence>
          <Snow />

          {beat.scene === "home" && !tall && (
            <>
              <div className="absolute z-[6] rounded-t-[6px]" style={{ left: "86.4%", top: "24%", width: "13.2%", height: "53.4%", background: "radial-gradient(circle at 50% 40%, #fff3c8, #e9a64b 70%, #8a4b1a)" }} />
              <motion.div
                className="absolute z-[7] origin-left rounded-t-[6px] border-[2px] border-[#5e1010] bg-[#8f1d1d]"
                style={{ left: "86.4%", top: "24%", width: "13.2%", height: "53.4%", transformPerspective: 600 }}
                animate={beat.door === "open" ? { rotateY: -82, x: 0 } : beat.door === "knock" ? { rotateY: 0, x: [0, -3, 3, -2, 2, 0] } : { rotateY: 0, x: 0 }}
                transition={beat.door === "open" ? { duration: 0.9, ease: "easeOut" } : { duration: 0.45, repeat: beat.door === "knock" ? 3 : 0 }}
              >
                <div className="absolute left-1/2 top-[16%] aspect-square w-[62%] -translate-x-1/2 rounded-full border-[5px] border-[#2f6b3a]" />
              </motion.div>
            </>
          )}

          <AnimatePresence>
            {beat.cast.map((a) => {
              const x = xOf(a), w = widthOf(a), y = yOf(a);
              const travel = a.anim === "zoom" || a.anim === "fly" ? stageW * 0.34 : 0;
              return (
                <motion.img
                  key={`${beat.scene}-${a.key}`}
                  src={a.src}
                  alt=""
                  className="absolute object-contain drop-shadow-[0_8px_12px_rgba(0,0,0,0.3)]"
                  style={{
                    width: w,
                    height: heightOf(a),
                    bottom: y,
                    zIndex: a.key === "guest" || a.key.startsWith("p") ? 20 : 10,
                  }}
                  initial={{ opacity: 0, scale: 0.4, left: x - (a.anim === "zoom" ? stageW * 0.15 : 0) }}
                  animate={{
                    opacity: 1,
                    scale: 1,
                    left: x + travel,
                    y: a.anim === "jump" ? [0, -stageH * 0.06, 0] : a.anim === "fly" ? [0, -stageH * 0.04, 0] : [0, -stageH * 0.015, 0],
                    rotate: a.anim === "zoom" ? [-4, 4, -4] : a.anim === "fly" ? [-6, 2, -6] : 0,
                  }}
                  exit={{ opacity: 0, scale: 0.6 }}
                  transition={{
                    left: { duration: travel ? (beat.ms * pace.current!) / 1000 : 0.8, ease: travel ? "linear" : "easeInOut" },
                    y: { duration: a.anim === "jump" ? 0.55 : 1.2, repeat: Infinity, ease: "easeInOut" },
                    rotate: { duration: 0.8, repeat: Infinity },
                    opacity: { duration: 0.3 },
                    scale: { type: "spring", stiffness: 180, damping: 14 },
                  }}
                />
              );
            })}
          </AnimatePresence>

          <AnimatePresence mode="wait">
            {beat.caption && (
              <motion.div key={`c${i}`} className="comic-caption absolute left-[3%] top-[4%] z-40" style={{ maxWidth: "70%", whiteSpace: "normal" }} initial={{ x: -40, opacity: 0, rotate: -6 }} animate={{ x: 0, opacity: 1, rotate: -2 }} exit={{ opacity: 0 }} transition={{ type: "spring", stiffness: 220, damping: 16 }}>
                {beat.caption}
              </motion.div>
            )}
          </AnimatePresence>
          <AnimatePresence mode="wait">
            {beat.bubble && (
              <motion.div key={`b${i}`} className={cn("comic-bubble absolute z-40", rightSide && "tail-right")} style={{ ...(rightSide ? { right: bubbleRight } : { left: bubbleLeft }), bottom: bubbleBottom, maxWidth: stageW * 0.46 }} initial={{ scale: 0.3, opacity: 0, y: 12 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ scale: 0.6, opacity: 0 }} transition={{ type: "spring", stiffness: 280, damping: 17 }}>
                {beat.bubble.text}
              </motion.div>
            )}
          </AnimatePresence>
          </motion.div>
          {fx.has("speed") && <SpeedLines key={`s${i}`} />}
          {fx.has("impact") && <ImpactBurst key={`i${i}`} />}
          {fx.has("flash") && <motion.div key={`f${i}`} className="pointer-events-none absolute inset-0 z-[45] bg-white" initial={{ opacity: 0.85 }} animate={{ opacity: 0 }} transition={{ duration: 0.35 }} />}
          <AnimatePresence>
            {beat.sfx && (
              <motion.div key={`x${i}`} className="manga-sfx pointer-events-none absolute right-[5%] top-[30%] z-[46]" initial={{ scale: 0.2, rotate: -25, opacity: 0 }} animate={{ scale: [0.2, 1.35, 1], rotate: 10, opacity: 1 }} exit={{ opacity: 0, scale: 1.6 }} transition={{ duration: 0.4 }}>
                {beat.sfx}
              </motion.div>
            )}
          </AnimatePresence>
          {/* story progress */}
          <div className="absolute inset-x-0 bottom-0 z-50 h-1.5 bg-black/30">
            <div className="h-full bg-[#ffd36b] transition-[width] duration-300" style={{ width: `${((i + 1) / beats.length) * 100}%` }} />
          </div>
          {beat.notes && <Notes />}
          <AnimatePresence>
            {beat.ribbon && (
              <motion.div key={`r${i}`} className="absolute inset-x-0 top-[16%] z-40 flex justify-center" initial={{ scale: 0.3, opacity: 0, y: -20 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ type: "spring", stiffness: 180, damping: 12, delay: 0.3 }}>
                <div className="carol-ribbon carol-ribbon-lg">{beat.ribbon}</div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
      {beat.game != null && (
        <div className="absolute inset-0 z-[52] bg-[#2a0d0b]">
          <CarolGames
            key={i}
            only={beat.game}
            durationMs={beat.ms}
            stickers={gameStickers}
            hero={me}
            hosts={look.hosts.map((h) => ({ name: h.name, img: h.cut ?? h.img }))}
            name={name}
            onDone={next}
            label={beat.game === 1 ? "Game 1 of 2" : "Game 2 of 2"}
            {...(beat.game === 1 ? { targets: [look.cameo?.cut ?? look.cameo?.img ?? me], howto: "Tap Santa when he pops up to win the presents back!" } : { howto: "Who's coming to the party? Flip two cards to find a pair!" })}
          />
        </div>
      )}
      {look.music && !quiet && beat.game == null && (
        <button
          className="absolute right-3 top-3 z-50 rounded-full bg-black/45 px-3 py-1.5 text-sm font-bold text-white"
          onClick={() => {
            if (blocked && audioRef.current) audioRef.current.play().then(() => setBlocked(false)).catch(() => {});
            else setMuted((m) => !m);
          }}
        >
          {blocked ? "🔊 Tap for music" : muted ? "🔇" : "🔊"}
        </button>
      )}
    </div>
  );
}

/** manga speed lines radiating from the centre */
function SpeedLines() {
  const lines = Array.from({ length: 28 }, (_, k) => k);
  return (
    <motion.svg className="pointer-events-none absolute inset-0 z-[44] h-full w-full" viewBox="-50 -50 100 100" preserveAspectRatio="none" initial={{ opacity: 0 }} animate={{ opacity: [0, 0.9, 0.6, 0.9], rotate: [0, 3] }} transition={{ duration: 0.6, repeat: Infinity, repeatType: "mirror" }}>
      {lines.map((k) => {
        const a = (k / lines.length) * Math.PI * 2 + (k % 3) * 0.05;
        const r0 = 30 + (k % 4) * 5;
        return <line key={k} x1={Math.cos(a) * r0} y1={Math.sin(a) * r0} x2={Math.cos(a) * 80} y2={Math.sin(a) * 80} stroke="white" strokeWidth={k % 2 ? 0.5 : 1.1} strokeLinecap="round" opacity={0.85} />;
      })}
    </motion.svg>
  );
}

/** a jagged comic impact star that pops and fades */
function ImpactBurst() {
  const pts = Array.from({ length: 24 }, (_, k) => {
    const a = (k / 24) * Math.PI * 2;
    const r = k % 2 ? 22 : 46;
    return `${50 + Math.cos(a) * r},${50 + Math.sin(a) * r}`;
  }).join(" ");
  return (
    <motion.svg className="pointer-events-none absolute left-1/2 top-1/2 z-[44] h-[90%] w-[90%] -translate-x-1/2 -translate-y-1/2" viewBox="0 0 100 100" initial={{ scale: 0.2, opacity: 1, rotate: -20 }} animate={{ scale: 1.3, opacity: 0, rotate: 10 }} transition={{ duration: 0.55, ease: "easeOut" }}>
      <polygon points={pts} fill="#ffd36b" stroke="#c0392b" strokeWidth={2} />
    </motion.svg>
  );
}

function Notes() {
  return (
    <div className="pointer-events-none absolute inset-0 z-30">
      {Array.from({ length: 10 }, (_, k) => (
        <motion.span
          key={k}
          className="absolute text-[#fbefd5]"
          style={{ left: `${10 + k * 8}%`, bottom: "40%", fontSize: 18 + (k % 3) * 8, textShadow: "0 2px 4px rgba(0,0,0,0.5)" }}
          initial={{ y: 0, opacity: 0 }}
          animate={{ y: [-10, -120], opacity: [0, 1, 0], x: [0, k % 2 ? 14 : -14] }}
          transition={{ duration: 2.6, repeat: Infinity, delay: k * 0.25 }}
        >
          {k % 2 ? "♪" : "♫"}
        </motion.span>
      ))}
    </div>
  );
}

function Snow() {
  const flakes = Array.from({ length: 16 }, (_, i) => i);
  return (
    <div className="pointer-events-none absolute inset-0 z-[5]">
      {flakes.map((i) => (
        <motion.span
          key={i}
          className="absolute block rounded-full bg-white/80"
          // transform only (GPU): animating `top` re-laid out the page every frame and made touch feel slow
          style={{ left: `${(i * 37) % 100}%`, top: 0, width: 4 + (i % 4) * 2, height: 4 + (i % 4) * 2, willChange: "transform" }}
          initial={{ y: "-5vh" }}
          animate={{ y: "105vh", x: [0, i % 2 ? 12 : -12, 0] }}
          transition={{ duration: 6 + (i % 5), repeat: Infinity, delay: (i % 9) * 0.7, ease: "linear" }}
        />
      ))}
    </div>
  );
}

/** Making the cartoon (~20 s): the hosts dance around the guest's photo, with snow and a countdown. */
export function EventGenerating({ look, photo, ready }: { look: Look; photo: string | null; ready: boolean }) {
  const lines = ["Warming up the choir…", "Drawing you in chibi style…", "Hanging the tinsel…", "Adding a sprinkle of snow…", "Tying it with a bow…", "Almost ready to sing…"];
  const [n, setN] = useState(30);
  const [k, setK] = useState(0);
  useEffect(() => {
    const a = setInterval(() => setN((x) => Math.max(0, x - 1)), 1000);
    const b = setInterval(() => setK((x) => (x + 1) % lines.length), 3200);
    return () => {
      clearInterval(a);
      clearInterval(b);
    };
  }, [lines.length]);
  const dancers = [...look.hosts, ...(look.cameo ? [look.cameo] : [])];
  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden" style={{ gap: u(2) }}>
      <Snow />
      <div className="relative flex items-center justify-center" style={{ width: "min(78vw, 58vh)", aspectRatio: "1" }}>
        {/* the hosts circling the photo */}
        <motion.div className="absolute inset-0" animate={{ rotate: 360 }} transition={{ duration: 14, repeat: Infinity, ease: "linear" }}>
          {dancers.map((d, i) => {
            const ang = (i / dancers.length) * Math.PI * 2;
            return (
              <motion.img
                key={d.name}
                src={d.img}
                alt={d.name}
                className="absolute w-[30%] drop-shadow-[0_6px_10px_rgba(80,10,10,0.3)]"
                style={{ left: `${50 + Math.cos(ang) * 44 - 15}%`, top: `${50 + Math.sin(ang) * 44 - 15}%` }}
                animate={{ rotate: -360, y: [0, -12, 0] }}
                transition={{ rotate: { duration: 14, repeat: Infinity, ease: "linear" }, y: { duration: 0.7 + i * 0.1, repeat: Infinity } }}
              />
            );
          })}
        </motion.div>
        <motion.div className="absolute rounded-full" style={{ width: "54%", aspectRatio: "1", background: "conic-gradient(var(--purple, #a3161c), var(--yellow, #e2b65a), var(--purple, #a3161c), var(--yellow, #e2b65a), var(--purple, #a3161c))", padding: 6 }} animate={{ rotate: 360 }} transition={{ duration: 3, repeat: Infinity, ease: "linear" }}>
          <div className="h-full w-full rounded-full bg-[var(--ev-paper,#fbf2e1)]" />
        </motion.div>
        {photo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="Your photo" className="absolute rounded-full object-cover" style={{ width: "50%", aspectRatio: "1" }} />
        )}
      </div>
      <div className="z-10 text-center">
        <div className="t-hero" style={{ lineHeight: 1 }}>{ready ? "Ta-da!" : n}</div>
        <AnimatePresence mode="wait">
          <motion.p key={k} className="t-lead" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
            {lines[k]}
          </motion.p>
        </AnimatePresence>
      </div>
    </div>
  );
}

/**
 * Every sticker the guest got, big, floating with a little drift: the guest's own stickers (with
 * their name ribbons and white die-cut borders), not a tiny picture of the sheet.
 */
export function FloatingStickers({
  stickers,
  className,
  sheet,
  mode,
}: {
  /** in sheet order (hero first); null = still being drawn (a gift placeholder holds its spot) */
  stickers: (string | null)[];
  className?: string;
  sheet?: { logo?: string; pill?: string; frame?: string; decor?: string[]; layout?: "event15" | "event19" };
  /** "sheet": always laid out like the printed sheet, whatever the box's shape */
  mode?: "sheet";
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const float = (k: number, cell: number) => ({
    animate: { y: [0, -cell * 0.04, 0], rotate: [k % 2 ? -2.5 : 2.5, k % 2 ? 2.5 : -2.5, k % 2 ? -2.5 : 2.5] },
    transition: { duration: 2.6 + (k % 4) * 0.4, repeat: Infinity, ease: "easeInOut" as const, delay: (k % 5) * 0.3 },
  });
  const pop = (k: number) => ({ initial: { scale: 0, rotate: -15, opacity: 0 }, animate: { scale: 1, rotate: 0, opacity: 1 }, transition: { type: "spring" as const, stiffness: 200, damping: 13, delay: 0.1 + k * 0.06 } });
  const img = "h-full w-full object-contain drop-shadow-[0_8px_10px_rgba(60,8,10,0.35)]";

  // portrait: laid out like the printed sheet (logo, hero and groups big, name stickers, poses, the pill,
  // inside the trim border), without the white sheet behind
  const full = !!(sheet?.logo && sheet?.pill);
  const lay = LAYOUTS[sheet?.layout ?? "event15"];
  const slots = full ? lay : lay.slice(1, -1);
  const portrait = mode === "sheet" || (size.h >= size.w * 0.9 && stickers.length >= 6);
  if (portrait) {
    const decor = full ? (sheet!.decor ?? []) : [];
    const own = slots.length - 2 - decor.length; // the guest's slots (between the logo and the decorations)
    const mine = stickers.slice(0, full ? own : slots.length);
    const srcs: (string | null)[] = full ? [sheet!.logo!, ...mine, ...(mine.length === own ? decor : []), sheet!.pill!] : mine;
    const used = full
      ? [slots[0], ...slots.slice(1, 1 + mine.length), ...(mine.length === own ? slots.slice(1 + own, 1 + own + decor.length) : []), slots[slots.length - 1]]
      : slots.slice(0, srcs.length);
    const framed = full && !!sheet?.frame;
    const x0 = framed ? 0 : Math.min(...used.map((sl) => sl[0])), y0 = framed ? 0 : Math.min(...used.map((sl) => sl[1]));
    const x1 = framed ? SHEET_W : Math.max(...used.map((sl) => sl[0] + sl[2])), y1 = framed ? SHEET_H : Math.max(...used.map((sl) => sl[1] + sl[3]));
    const k = Math.min(size.w / (x1 - x0), size.h / (y1 - y0));
    return (
      <div ref={box} className={cn("relative", className)}>
        <div className="absolute left-1/2 top-1/2" style={{ width: (x1 - x0) * k, height: (y1 - y0) * k, transform: "translate(-50%, -50%)" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {framed && <img src={sheet!.frame} alt="" className="absolute inset-0 h-full w-full" />}
          {srcs.map((src, i) => {
            const [x, y, w, h] = used[i];
            const brand = full && (i === 0 || i > mine.length);
            return (
              <motion.div key={`${i}-${src ? src.slice(-24) : "pending"}`} className="absolute" style={{ left: (x - x0) * k, top: (y - y0) * k, width: w * k, height: h * k }} {...pop(src ? i % 4 : 0)}>
                {src ? (
                  <motion.img src={src} alt="" className={img} {...(brand ? {} : float(i, h * k))} />
                ) : (
                  <motion.div className="flex h-full w-full items-center justify-center rounded-2xl border-2 border-dashed border-[#a3161c]/30 bg-white/40" style={{ fontSize: Math.min(w, h) * k * 0.3 }} animate={{ opacity: [0.4, 0.9, 0.4] }} transition={{ duration: 1.4, repeat: Infinity, delay: (i % 4) * 0.2 }}>
                    🎁
                  </motion.div>
                )}
              </motion.div>
            );
          })}
        </div>
      </div>
    );
  }

  // landscape: the column count that gives the biggest stickers while showing every one
  const list = Array.from(new Set([...(sheet?.logo ? [sheet.logo] : []), ...stickers.filter((x): x is string => !!x), ...(sheet?.pill ? [sheet.pill] : [])])).slice(0, 18);
  const n = list.length || 1;
  let cols = 1, cell = 0;
  for (let c = 1; c <= n; c++) {
    const rows = Math.ceil(n / c);
    const sz = Math.min(size.w / c, size.h / rows);
    if (sz > cell) [cols, cell] = [c, sz];
  }
  return (
    <div ref={box} className={cn("relative flex items-center justify-center", className)}>
      {cell > 0 && (
        <div className="grid" style={{ gridTemplateColumns: `repeat(${cols}, ${cell}px)`, gridAutoRows: `${cell}px` }}>
          {list.map((src, k) => (
            <motion.div key={src} className="flex items-center justify-center" style={{ padding: cell * 0.04 }} {...pop(k)}>
              <motion.img src={src} alt="" className={img} {...float(k, cell)} />
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The end (right after the games): the whole sheet's stickers floating, big. On a phone, one tap saves
 * every sticker to Photos; on the booth's tablet, a QR sends them to the guest's own phone.
 */
export function EventDone({
  stickers,
  onFinish,
  emailedTo,
  sheet,
  orderId,
  handset = true,
  albumUrl,
  cheer = ["Merry", "Christmas!"],
}: {
  /** the last screen's cheer, the second part in colour */
  cheer?: [string, string];
  /** the event's class photo and gallery, open to guests once their stickers are made */
  albumUrl?: string | null;
  stickers: string[];
  onFinish: () => void;
  emailedTo: string | null;
  sheet?: { logo?: string; pill?: string; frame?: string; decor?: string[]; layout?: "event15" | "event19" };
  orderId?: string | null;
  handset?: boolean;
}) {
  const [status, setStatus] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  // the QR sends the stickers to any phone: only when the order is kept (it's looked up by id)
  const [shareable, setShareable] = useState(false);
  useEffect(() => {
    fetch("/api/booth/event", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { stored?: boolean }) => setShareable(d.stored === true))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!orderId || !shareable) return;
    QRCode.toDataURL(`${location.origin}/booth/mine/${orderId}`, { width: 360, margin: 1, color: { dark: "#3b1210", light: "#ffffff" } }).then(setQr).catch(() => {});
  }, [orderId, shareable]);
  const save = async () => {
    setStatus("Getting them ready…");
    const { saveImages } = await import("./my-order-stickers");
    setStatus(await saveImages(Array.from(new Set(stickers))).catch(() => "Tip: press and hold any sticker to save it."));
  };
  return (
    <div className="flex h-full w-full landscape:flex-row landscape:items-center portrait:flex-col" style={{ gap: u(1.6), padding: `${u(1)} ${u(2)} max(${u(2)}, env(safe-area-inset-bottom))` }}>
      <Snow />
      <FloatingStickers stickers={stickers} sheet={sheet} className="min-h-0 flex-1 landscape:h-full" />
      <div className="z-10 flex shrink-0 flex-col items-center text-center landscape:w-[34%]" style={{ gap: handset ? 6 : u(1) }}>
        <h2 className="t-h2">
          {cheer[0]} <span className="pop">{cheer[1]}</span>
        </h2>
        <p className="t-body" style={{ fontSize: handset ? 13 : undefined, lineHeight: 1.25 }}>{shareable ? "Grab your sheet from the printer." : "Tap Save to keep your stickers."}{emailedTo && shareable ? ` We're emailing every sticker to ${emailedTo}.` : ""}</p>
        {/* always: a QR that sends every sticker to the guest's own phone (this screen may be the booth's) */}
        {qr && (
          <div className="card flex items-center text-left" style={{ gap: handset ? 10 : u(1.2), padding: handset ? 8 : u(1.2) }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt="Scan to get your stickers" style={{ width: handset ? 64 : `max(120px, ${u(14)})` }} />
            <div className={handset ? "text-sm font-bold leading-tight" : "t-h3"} style={{ maxWidth: handset ? "13em" : "10em" }}>
              📲 Scan with any phone to get these stickers, or show a friend
            </div>
          </div>
        )}
        {handset && (
          <button className="btn btn-lg btn-main w-fit" onClick={save}>
            📲 Save my stickers to Photos
          </button>
        )}
        {status && <p className="t-body">{status}</p>}
        <div className="flex flex-wrap justify-center" style={{ gap: u(0.8) }}>
          {handset && albumUrl && shareable && (
            <a className="btn btn-soft w-fit" href={albumUrl} target="_blank">
              🎓 Class photo
            </a>
          )}
          <button className="btn btn-soft w-fit" onClick={onFinish}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

export type WaitInfo = { pct: number; label: string; detail?: string; done: boolean; etaSec: number };

/**
 * Right after the cartoon is drawn (the sheet is already on its way to the printer): the reveal.
 * The guest's cartoon big, and every other sticker popping in as it's drawn (beside it in landscape,
 * below it in portrait). Nothing to do: they can watch the story and play the games, or walk off and
 * come back for the sheet. A slim print status floats at the bottom.
 */
export function EventWait({
  event,
  look,
  sticker,
  poses,
  name,
  info,
  stickers,
  onDone,
  photo,
  sheetArt,
}: {
  /** the photo they took (the hero's slider reveals it) */
  photo?: string | null;
  /** the sheet's logo, pill, trim and decorations */
  sheetArt?: { logo?: string; pill?: string; frame?: string; decor?: string[]; layout?: "event15" | "event19" };
  event: PartyEvent;
  look: Look;
  sticker: string | null;
  poses: (string | null | false)[];
  name: string | null;
  info: WaitInfo;
  orderId?: string | null;
  handset?: boolean;
  sheet?: string | null;
  stickers: string[];
  onDone: () => void;
}) {
  const [phase, setPhase] = useState<"reveal" | "video">("reveal");
  // the others: as printed once the sheet is built (name ribbons, borders), until then as they're drawn
  // the sheet, slot by slot: as printed once it's built (name ribbons, borders), until then as each is drawn
  const order = event.sheet ?? poses.map((_, k) => k);
  const drawn: (string | null)[] = [sticker, ...order.map((k) => (typeof poses[k] === "string" ? (poses[k] as string) : poses[k] === false ? sticker : null))];
  const all: (string | null)[] = drawn.every(Boolean) && stickers.length > 1 ? stickers : drawn;
  const left = all.filter((o) => !o).length;
  // the hero's slider is as big as its column allows (square)
  const heroBox = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState(0);
  useEffect(() => {
    const el = heroBox.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSide(Math.floor(Math.min(el.clientWidth, el.clientHeight || el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [phase]);

  return (
    <div className="fixed inset-0 z-[60] overflow-hidden bg-[var(--ev-dark,#2a0d0b)]">
      {phase === "video" ? (
        <WelcomeVideo event={event} look={look} sticker={sticker} poses={poses} name={name} games onEnd={onDone} />
      ) : (
        <div className="theme-reveal relative flex h-full w-full landscape:flex-row landscape:items-stretch portrait:flex-col portrait:overflow-y-auto" style={{ gap: u(1.4), padding: "12px 16px 88px", background: "var(--ev-reveal, linear-gradient(#fbefd5, #f1d9ad))" }}>
          <Snow />
          {/* the guest's cartoon: slid all the way to the cartoon, drag back to see the photo */}
          <div className="relative flex shrink-0 flex-col items-center text-center landscape:w-[44%] portrait:w-full" style={{ gap: u(0.8) }}>
            <h2 className="shrink-0 short:hidden" style={{ fontFamily: "var(--font-carol), cursive", color: "var(--purple, #a3161c)", fontSize: `max(28px, ${u(4)})`, lineHeight: 1.05 }}>
              {name ? `Look at you, ${name}!` : "Look at you!"}
            </h2>
            <div ref={heroBox} className="flex w-full min-h-0 items-center justify-center landscape:flex-1 portrait:h-[min(92vw,46vh)]">
              {sticker && side > 0 && (
                <div style={{ width: side, height: side }}>
                  {photo ? (
                    <ImageRevealSlider beforeSrc={photo} afterSrc={sticker} altBefore="Photo" altAfter="Cartoon" initial={98} noHint afterBg={look.story === false ? "#f4f8ff" : "#fff8ea"} height={side} className="!rounded-[26px] border-[5px] border-white" />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={sticker} alt="Your cartoon" className="h-full w-full object-contain" />
                  )}
                </div>
              )}
            </div>
            <p className="shrink-0 text-xs font-semibold text-[var(--ink-2,#7a4a3a)] short:hidden">◀ Drag to see your photo</p>
            {look.story !== false && (
            <button
              className="btn btn-lg btn-main shrink-0 short:!py-2 short:text-sm"
              onClick={() => {
                primeMusic(look.music);
                setPhase("video");
              }}
            >
              ▶ Story &amp; games while it prints
            </button>
            )}
            <p className="shrink-0 text-sm font-semibold text-[var(--ink-2,#7a4a3a)] short:hidden">{look.story !== false ? "Or come back in a few minutes: your sheet is printing." : "Your sheet is printing. Grab it at the printer in a few minutes!"}</p>
          </div>
          {/* the whole sheet, floating, each sticker landing as it's drawn */}
          <div className="relative flex min-h-0 flex-col landscape:flex-1 portrait:w-full">
            <div className="shrink-0 text-center font-bold text-[var(--ink-2,#7a2a22)]" style={{ fontSize: `max(15px, ${u(1.6)})`, marginBottom: 4 }}>
              {left ? `Your sticker sheet · drawing ${left} more…` : "Your sticker sheet ✨"}
            </div>
            <FloatingStickers stickers={all} sheet={sheetArt} mode="sheet" className="w-full landscape:min-h-0 landscape:flex-1 portrait:aspect-[1170/2010]" />
          </div>
        </div>
      )}

      {/* print status + done, floating (hidden under a game) */}
      <div className="absolute inset-x-0 bottom-0 z-50 flex justify-center p-3" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
        <div className="flex w-full max-w-xl items-center rounded-full bg-black/70 py-2 pl-5 pr-2 text-white backdrop-blur" style={{ gap: 12 }}>
          {/* the real clock: measured print time, counting down every second */}
          {!info.done && info.etaSec > 0 && (
            <div className="shrink-0 text-center leading-none">
              <div className="text-2xl font-extrabold tabular-nums">
                {Math.floor(info.etaSec / 60)}:{String(Math.round(info.etaSec) % 60).padStart(2, "0")}
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-wide opacity-80">to go</div>
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-bold">{info.label}</div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/25">
              <motion.div className="h-full rounded-full bg-gradient-to-r from-[#e2b65a] to-[#fbefd5]" animate={{ width: `${Math.round(info.pct * 100)}%` }} transition={{ duration: 0.8 }} />
            </div>
          </div>
          <button className={info.done ? "btn btn-main shrink-0" : "btn btn-soft shrink-0 !py-2 text-sm"} onClick={onDone}>
            {info.done ? "Got them! 🎉" : "Done"}
          </button>
        </div>
      </div>
    </div>
  );
}
