"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, MotionConfig, useInView, useReducedMotion, useScroll, useSpring, useTransform } from "framer-motion";
import { ArrowRight, Camera, Pencil, User } from "lucide-react";
import { LogoOnBullseye, Rays, Spark, Wordmark } from "@/components/brand";
import { Cut, Peek, PopSheet, type CutName } from "@/components/home/cast";
import { hapticMedium } from "@/lib/haptics";
import { dollars, perSheet, sheetTotal } from "@/lib/studio-price";
import SnapButton from "@/components/home/snap-button";
import { cleanIdea, lookById, makeHref } from "@/lib/looks";
import { USE_CASES } from "@/components/home/use-cases";
import { cn } from "@/lib/utils";

/* eslint-disable @next/next/no-img-element */

const WRAP = "mx-auto w-full max-w-lg px-5";
const H2 = "font-display text-[38px] font-extrabold leading-[0.98] tracking-[-0.5px]";

/** Reduce Motion on: things simply appear */
export default function LandingHero({ onStart }: { onStart: () => void }) {
  const start = () => {
    hapticMedium();
    onStart();
  };
  return (
    <MotionConfig reducedMotion="user">
      <div className="relative overflow-x-clip">
        <Hero onStart={start} />
        <StickerStream />
        <SelfieToSheet />
        <SayIt />
        <UseCases />
        <StickIt />
        <Printed onStart={start} />
        <BookUs />
        <Curtain onStart={start} />
        <StickyBar onStart={start} />
      </div>
    </MotionConfig>
  );
}

/* ---------- 1. hello, and the two doors ---------- */

function Hero({ onStart }: { onStart: () => void }) {
  return (
    <section className={cn(WRAP, "relative pb-10")}>
      <header className="-mx-1 flex items-center justify-between pt-4">
        <Wordmark />
        <Link href="/mine" className="ms-pill">
          <User size={16} strokeWidth={2.2} aria-hidden="true" /> Log in
        </Link>
      </header>
      <h1 className="mt-3 font-display text-[40px] font-extrabold leading-[0.96] tracking-[-0.5px]">Turn yourself into a cartoon sticker</h1>

      {/* the whole gang comes out from behind the logo */}
      <div className="relative mx-auto mt-4 h-[290px] w-full max-w-[400px]">
        <Peek eager name="sofia-fly" from="pop" delay={0.35} tilt={-6} say="Up, up and away!" className="left-[-3%] top-[0%] !z-0 w-[33%]" />
        <Peek eager name="astro" from="pop" delay={0.5} tilt={10} say="Any style. Even space." className="right-[-2%] top-[-3%] !z-0 w-[33%]" />
        <LogoOnBullseye className="absolute left-1/2 top-[14px] z-[5] w-[236px] -translate-x-1/2" />
        <Peek eager name="dog-wave" from="pop" delay={0.65} tilt={-6} say="Pets too!" className="bottom-[-3%] left-[-2%] w-[30%]" />
        <Peek eager name="duo-wave" from="pop" delay={0.8} tilt={6} say="Simpsons style!" className="bottom-[-3%] right-[-3%] w-[34%]" />
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3">
        <motion.button type="button" onClick={onStart} whileTap={{ scale: 0.95, rotate: -1.5 }} className="ms-focus relative flex min-h-[156px] flex-col items-start overflow-hidden rounded-[26px] border-4 border-white bg-pop p-4 text-left text-white shadow-card">
          <span className="font-display text-[25px] font-extrabold leading-[0.95]">Order online</span>
          <span className="mt-1.5 max-w-[60%] text-[14px] font-medium leading-tight">From {dollars(sheetTotal(1))}, mailed to you</span>
          <Go className="bg-white text-pop" />
          <Cut eager name="maya-wave" className="ms-bob absolute -bottom-7 -right-1 w-[54%] max-w-[104px]" />
        </motion.button>
        <motion.div whileTap={{ scale: 0.95, rotate: 1.5 }}>
          <Link href="/events" className="ms-focus relative flex h-full min-h-[156px] flex-col items-start overflow-hidden rounded-[26px] border-4 border-white bg-sunshine p-4 text-left shadow-card">
            <span className="font-display text-[25px] font-extrabold leading-[0.95]">Book your event</span>
            <span className="mt-1.5 max-w-[56%] text-[14px] font-medium leading-tight">We bring the booth</span>
            <Go className="bg-ink text-white" />
            <Cut eager name="jordan-friends" className="ms-bob absolute -bottom-3 -right-2 w-[60%] max-w-[104px]" />
          </Link>
        </motion.div>
      </div>
      <p className="mt-3 text-center text-[14px] text-ink-soft">See your stickers first. Order only if you love them.</p>
    </section>
  );
}

function Go({ className }: { className: string }) {
  return (
    <span aria-hidden="true" className={cn("mt-auto flex h-9 w-9 items-center justify-center rounded-full", className)}>
      <ArrowRight size={20} strokeWidth={2.6} />
    </span>
  );
}

/* ---------- 2. two rows of stickers that slide as you scroll ---------- */

const ROW_A: CutName[] = ["cowgirl", "dog-frisbee", "groovy-disco", "jordan-sing", "duo-leaves", "chef", "crew-five", "maya-float"];
const ROW_B: CutName[] = ["fam-box", "rock", "king-throne", "ind-dance", "gals-jeep", "jordan-gift", "wizard", "groovy-moto"];

function StickerStream() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const p = useSpring(scrollYProgress, { stiffness: 90, damping: 24 });
  const left = useTransform(p, [0, 1], ["0%", "-46%"]);
  const right = useTransform(p, [0, 1], ["-46%", "0%"]);
  return (
    <div ref={ref} aria-hidden="true" className="-rotate-2 scale-105 overflow-hidden bg-ink py-4">
      {[ROW_A, ROW_B].map((row, r) => (
        <motion.div key={r} style={{ x: r ? right : left }} className="flex w-max gap-4 py-1.5">
          {[...row, ...row].map((n, i) => (
            <span key={i} className="flex h-[104px] w-[104px] flex-shrink-0 items-center justify-center">
              <Cut name={n} className={cn("max-h-full w-auto max-w-full", i % 2 ? "rotate-6" : "-rotate-6")} />
            </span>
          ))}
        </motion.div>
      ))}
    </div>
  );
}

/* ---------- 3. one selfie fills a sheet, live ---------- */

const LOOKS = [
  { id: "hat", look: "default", name: "Just you", alt: "A sheet of 12 cartoon stickers of him in his hat, titled Bradley" },
  { id: "suit", look: "suit", name: "In a suit", alt: "The same man in a black suit and sunglasses, 12 stickers titled Boss Mode" },
  { id: "toon", look: "yellow", name: "Simpsons", alt: "The same man in Simpsons style, 12 stickers titled Beach Day" },
];

function SelfieToSheet() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.45 });
  const [at, setAt] = useState(0);
  const [run, setRun] = useState(0);
  const snap = (i: number) => {
    hapticMedium();
    setAt(i);
    setRun((n) => n + 1);
  };
  return (
    <section className={cn(WRAP, "relative pb-20 pt-16")}>
      <h2 className={H2}>One selfie in. 12 stickers out.</h2>
      <p className="mt-3 text-[17px] leading-snug text-ink-soft">Tap the shutter and watch it happen.</p>
      <div ref={ref} className="relative mt-6 pl-[24%]">
        <PopSheet id={LOOKS[at].id} alt={LOOKS[at].alt} run={run} on={seen} />
        {/* the camera: tap it to snap again, in the next look */}
        <motion.button
          type="button"
          onClick={() => snap((at + 1) % LOOKS.length)}
          aria-label="Snap: make the next sheet from this selfie"
          initial={{ x: "-60%", rotate: -30 }}
          whileInView={{ x: 0, rotate: -6 }}
          viewport={{ once: true }}
          whileTap={{ scale: 0.93 }}
          transition={{ type: "spring", stiffness: 180, damping: 14 }}
          className="ms-focus absolute left-[-1%] top-[13%] z-10 w-[39%] rounded-[22px] bg-ink p-2 pb-2.5 shadow-lift"
        >
          <span className="relative block overflow-hidden rounded-[15px]">
            <img src="/presets/hero-before.jpg" alt="The selfie these sheets were made from" loading="lazy" className="aspect-square w-full object-cover" />
            <motion.span key={`${run}-${seen}`} initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ duration: 0.5 }} className="absolute inset-0 bg-white" />
          </span>
          <span aria-hidden="true" className="ms-pulse mx-auto mt-2 flex h-12 w-12 items-center justify-center rounded-full border-4 border-white bg-pop text-white">
            <Camera size={20} strokeWidth={2.6} />
          </span>
        </motion.button>
        <Spark className="absolute -right-3 -top-4 w-9 rotate-12" />
      </div>
      <div className="mt-6 grid grid-cols-3 gap-2">
        {LOOKS.map((s, i) => (
          <Chip key={s.id} on={i === at} onClick={() => snap(i)}>{s.name}</Chip>
        ))}
      </div>
      <SnapButton selfie look={lookById(LOOKS[at].look) ?? null} className="mt-6">Snap me like this</SnapButton>
    </section>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <motion.button type="button" aria-pressed={on} onClick={onClick} whileTap={{ scale: 0.92 }} className={cn("ms-focus min-h-[48px] rounded-[16px] px-3 font-display text-[16px] font-extrabold leading-tight", on ? "bg-ink text-white" : "bg-white text-ink shadow-soft")}>
      {children}
    </motion.button>
  );
}

/* ---------- 4. say any style, and snap yourself in it ---------- */

const WISHES: { look: string; text: string; cut: CutName }[] = [
  { look: "astronaut", text: "me as an astronaut", cut: "astro" },
  { look: "rockstar", text: "a rock star in pink sparkles", cut: "rock" },
  { look: "wizard", text: "a wizard casting a spell", cut: "wizard" },
  { look: "pizza", text: "a pizza chef tossing dough", cut: "chef" },
  { look: "rodeo", text: "a rodeo queen with a lasso", cut: "cowgirl" },
  { look: "yellow", text: "Simpsons style, both of us", cut: "duo-leaves" },
];

function SayIt() {
  const ref = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const inView = useInView(ref, { amount: 0.4 });
  const still = useReducedMotion();
  const [at, setAt] = useState(0);
  const [typed, setTyped] = useState(0);
  const [auto, setAuto] = useState(true);
  /** their own words; null while our examples play */
  const [mine, setMine] = useState<string | null>(null);
  const wish = WISHES[at];
  const own = mine !== null;
  const done = !own && typed >= wish.text.length;

  // types an example, then its sticker pops; moves on by itself until someone picks one or writes their own
  useEffect(() => {
    if (!inView || own) return;
    if (still) return setTyped(wish.text.length);
    if (!done) {
      const t = setTimeout(() => setTyped((n) => n + 1), 42);
      return () => clearTimeout(t);
    }
    if (!auto) return;
    const t = setTimeout(() => {
      setAt((n) => (n + 1) % WISHES.length);
      setTyped(0);
    }, 2600);
    return () => clearTimeout(t);
  }, [inView, own, still, done, typed, auto, wish.text.length]);

  const idea = cleanIdea(mine);
  const look = own ? (idea ? { id: "mine", name: "Your idea", idea, img: "" } : null) : lookById(wish.look) ?? null;
  return (
    <section ref={ref} className="ms-burst sun relative">
      <Rays />
      <div className={cn(WRAP, "relative pb-14 pt-14 text-center")}>
        <h2 className={H2}>Say it. We print it.</h2>
        <p className="mx-auto mt-3 max-w-[32ch] text-[17px] font-medium leading-snug">Tap a style or type your own, then snap your photo. The outfit, the poses, even the border match.</p>

        <div className="mt-6 flex min-h-[60px] items-center gap-2 rounded-[20px] border-[3px] border-ink bg-white py-1.5 pl-4 pr-2 text-left shadow-pop">
          <span className="relative min-w-0 flex-1">
            <input
              ref={field}
              value={mine ?? ""}
              onFocus={() => { setAuto(false); if (!own) setMine(""); }}
              onChange={(e) => setMine(e.target.value)}
              onBlur={() => { if (!idea) setMine(null); }}
              maxLength={200}
              enterKeyHint="done"
              onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
              aria-label="Type your own style"
              placeholder={own ? "a pirate with a parrot…" : ""}
              className="h-11 w-full bg-transparent text-[18px] font-semibold outline-none placeholder:text-ink/40"
            />
            {!own && (
              <span aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center text-[18px] font-semibold leading-tight">
                <span>{wish.text.slice(0, typed)}<span className="ms-caret">|</span></span>
              </span>
            )}
          </span>
          <button type="button" onClick={() => field.current?.focus()} aria-label="Write my own" className="ms-focus flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-pop text-white"><Pencil size={19} /></button>
        </div>

        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {WISHES.map((w, i) => (
            <Chip
              key={w.cut}
              on={!own && i === at}
              onClick={() => {
                hapticMedium();
                setAuto(false);
                setMine(null);
                setAt(i);
                setTyped(0);
              }}
            >
              {lookById(w.look)?.name}
            </Chip>
          ))}
        </div>

        <div className="relative mx-auto mt-5 h-[300px] w-full max-w-[340px]">
          <AnimatePresence mode="popLayout">
            {done ? (
              <motion.div key={wish.cut} className="absolute inset-0 flex items-center justify-center" initial={{ scale: 0.1, rotate: -160 }} animate={{ scale: 1, rotate: 0 }} exit={{ scale: 0.1, rotate: 60, opacity: 0 }} transition={{ type: "spring", stiffness: 190, damping: 15 }}>
                <Cut name={wish.cut} className="ms-bob max-h-full w-auto max-w-full drop-shadow-[0_14px_12px_rgba(58,10,30,0.3)]" />
              </motion.div>
            ) : (
              // a blank sticker, waiting for its picture (theirs, when they write their own)
              <motion.div key="blank" className="absolute inset-0 flex items-center justify-center" initial={{ scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1, rotate: [0, -3, 3, -3, 0] }} exit={{ scale: 1.3, opacity: 0 }} transition={{ rotate: { duration: 0.9, repeat: Infinity }, duration: 0.25 }}>
                <span className="flex h-[210px] w-[190px] items-center justify-center rounded-[56px] border-[4px] border-dashed border-ink/45 bg-white font-display text-[24px] font-extrabold leading-tight">{own ? "You here" : "…"}</span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <SnapButton selfie look={look} disabled={own && !idea} onBlocked={() => field.current?.focus()} className="mt-5">
          {own ? "Snap me like that" : `Snap me: ${look?.name}`}
        </SnapButton>
        <Link href={makeHref(look)} className="ms-hit mt-5 inline-block text-[16px] font-bold underline underline-offset-4">Use a photo I have</Link>
      </div>
    </section>
  );
}

/* ---------- 5. what people make them for ---------- */

function UseCases() {
  return (
    <section className={cn(WRAP, "relative pb-10 pt-16")}>
      <h2 className={H2}>Who are you sticking?</h2>
      <p className="mt-3 text-[17px] leading-snug text-ink-soft">Eight ideas, eight styles. Tap one.</p>
      <div className="mt-14 grid grid-cols-2 gap-x-3 gap-y-[68px]">
        {USE_CASES.map((u, i) => (
          <motion.div key={u.slug} initial={{ y: 50, opacity: 0, rotate: i % 2 ? 4 : -4 }} whileInView={{ y: 0, opacity: 1, rotate: 0 }} viewport={{ once: true, amount: 0.2 }} transition={{ type: "spring", stiffness: 160, damping: 16 }} whileTap={{ scale: 0.95, rotate: i % 2 ? 2 : -2 }}>
            <Link href={u.href} className={cn("ms-focus group relative block h-[218px] rounded-[26px] border-4 border-white p-4 shadow-card", u.bg)}>
              {/* the character stands taller than its card */}
              <motion.span className="absolute inset-x-0 -top-12 flex h-[168px] items-end justify-center" initial={{ y: 70, scale: 0.6 }} whileInView={{ y: 0, scale: 1 }} viewport={{ once: true, amount: 0.3 }} transition={{ type: "spring", stiffness: 220, damping: 12, delay: 0.12 + (i % 2) * 0.12 }}>
                <Cut name={u.cast[0]} className="ms-bob max-h-full w-auto max-w-[94%] drop-shadow-[0_8px_7px_rgba(58,10,30,0.22)]" />
              </motion.span>
              <span className="absolute -bottom-3.5 right-2 z-10 -rotate-2 rounded-[11px] border-2 border-ink bg-white px-2 py-0.5 text-[13px] font-bold">{lookById(u.look)?.name}</span>
              <span className="absolute inset-x-4 bottom-3 block">
                <span className="flex items-center justify-between font-display text-[23px] font-extrabold leading-none">
                  {u.name} <ArrowRight aria-hidden="true" size={20} strokeWidth={2.8} className="transition-transform group-hover:translate-x-1" />
                </span>
                <span className="mt-1.5 block min-h-[34px] text-[14px] font-medium leading-tight">{u.hook}</span>
              </span>
            </Link>
          </motion.div>
        ))}
      </div>
    </section>
  );
}

/* ---------- 6. peel one, stick it anywhere ---------- */

const PEELS: { cut: CutName; to: [number, number]; tilt: number }[] = [
  { cut: "dog-frisbee", to: [6, 10], tilt: -8 },
  { cut: "rock", to: [70, 2], tilt: 9 },
  { cut: "jordan-sing", to: [8, 58], tilt: 6 },
  { cut: "sofia-fly", to: [64, 60], tilt: -7 },
  { cut: "wizard", to: [38, 34], tilt: 4 },
];

function StickIt() {
  const area = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState<Record<number, boolean>>({});
  const [round, setRound] = useState(0);
  const n = Object.values(stuck).filter(Boolean).length;
  return (
    <section className="relative bg-sky-brand">
      <div className={cn(WRAP, "relative pb-14 pt-14")}>
        <h2 className={H2}>Go on, peel one.</h2>
        <p className="mt-3 text-[17px] font-medium leading-snug">Drag a sticker onto the laptop, or just tap it.</p>
        <div ref={area} className="relative mt-6 h-[430px]">
          {/* a laptop lid, a sad bare one */}
          <div className="absolute inset-x-0 top-0 h-[252px]">
            <div className="absolute inset-x-[3%] top-0 h-[236px] rounded-[20px_20px_8px_8px] bg-gradient-to-br from-[#fdfdfe] to-[#d5d9e2] shadow-lift" />
            <div className="absolute inset-x-[-2%] bottom-0 h-[16px] rounded-[4px_4px_14px_14px] bg-[#b9bfcb]" />
            <p className="absolute inset-x-0 top-[88px] text-center font-display text-[19px] font-extrabold text-ink/45" aria-live="polite">
              {n === 0 ? "So bare. So sad." : ""}
            </p>
          </div>
          {/* the backing they peel off */}
          <div className="absolute inset-x-0 bottom-0 h-[150px] rounded-[22px] border-4 border-dashed border-cut-line/50 bg-white" />
          {PEELS.map((p, i) => (
            <Peel key={`${round}-${i}`} {...p} home={i} area={area} stuck={!!stuck[i]} onStick={() => setStuck((s) => ({ ...s, [i]: true }))} />
          ))}
          {n === PEELS.length && (
            <motion.div initial={{ scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 220, damping: 13 }} className="absolute inset-x-6 bottom-9 text-center">
              <p className="font-display text-[24px] font-extrabold leading-tight">Much better.</p>
              <button type="button" onClick={() => { setStuck({}); setRound((r) => r + 1); }} className="ms-hit mt-1 text-[16px] font-bold text-pop underline underline-offset-4">Peel them again</button>
            </motion.div>
          )}
        </div>
      </div>
    </section>
  );
}

function Peel({ cut, to, tilt, home, area, stuck, onStick }: { cut: CutName; to: [number, number]; tilt: number; home: number; area: React.RefObject<HTMLDivElement | null>; stuck: boolean; onStick: () => void }) {
  const me = useRef<HTMLButtonElement>(null);
  const dragged = useRef(false);
  const [byTap, setByTap] = useState(false);
  const stick = () => {
    if (stuck) return;
    hapticMedium();
    onStick();
  };
  return (
    <motion.button
      ref={me}
      type="button"
      aria-label="Stick this one on the laptop"
      drag
      dragConstraints={area}
      dragElastic={0.12}
      dragMomentum={false}
      onDragStart={() => (dragged.current = true)}
      onDragEnd={() => {
        const a = area.current?.getBoundingClientRect(), b = me.current?.getBoundingClientRect();
        if (a && b && b.top + b.height / 2 < a.top + 260) stick();
        setTimeout(() => (dragged.current = false), 50);
      }}
      onClick={() => {
        if (dragged.current || stuck) return;
        setByTap(true);
        stick();
      }}
      whileDrag={{ scale: 1.5, rotate: 0, zIndex: 40 }}
      animate={{ scale: stuck ? 1.42 : 1, rotate: stuck ? tilt : 0, ...(byTap ? { left: `${to[0]}%`, top: `${to[1] * 0.5}%` } : {}) }}
      transition={{ type: "spring", stiffness: 260, damping: 15 }}
      style={{ left: `${2 + home * 19.6}%`, top: `${74 + (home % 2) * 4}%`, touchAction: "none" }}
      className="ms-focus absolute z-20 flex h-[78px] w-[18%] cursor-grab items-center justify-center active:cursor-grabbing"
    >
      <Cut name={cut} className="max-h-full w-auto max-w-full drop-shadow-[0_4px_4px_rgba(58,10,30,0.25)]" />
    </motion.button>
  );
}

/* ---------- 7. the real thing, and the price ---------- */

function Printed({ onStart }: { onStart: () => void }) {
  return (
    <section className={cn(WRAP, "relative pb-16 pt-16")}>
      <h2 className={H2}>Real stickers. In your mailbox.</h2>
      <div className="relative mt-7">
        <motion.img initial={{ rotate: -9, y: 50 }} whileInView={{ rotate: -2, y: 0 }} viewport={{ once: true, amount: 0.3 }} transition={{ type: "spring", stiffness: 130, damping: 13 }} src="/home/in-hand.webp" width={900} height={760} alt="Two people holding their printed sticker sheets" loading="lazy" className="h-auto w-full rounded-[26px] border-[6px] border-white shadow-lift" />
        <Peek name="chef" from="right" tilt={8} say="Now stick me on something" className="-bottom-12 -right-6 w-[31%]" />
      </div>
      <div className="mt-16 grid grid-cols-3 gap-2.5 text-center">
        {[1, 2, 3].map((n) => (
          <motion.div key={n} initial={{ scale: 0.3, rotate: -14 }} whileInView={{ scale: 1, rotate: n === 2 ? 0 : n === 1 ? -3 : 3 }} viewport={{ once: true }} transition={{ type: "spring", stiffness: 260, damping: 13, delay: n * 0.1 }} className={cn("ms-card px-1 py-4", n === 3 && "!bg-sunshine")}>
            <p className="font-display text-[33px] font-extrabold leading-none">{dollars(sheetTotal(n))}</p>
            <p className="mt-1.5 text-[15px] font-semibold">{n === 1 ? "1 sheet" : `${n} sheets`}</p>
          </motion.div>
        ))}
      </div>
      <p className="mt-4 text-center text-[15px] text-ink-soft">12 stickers a sheet · {dollars(perSheet(4))} each after that · shipping included</p>
      <button type="button" onClick={onStart} className="ms-btn mt-6 w-full">Make my stickers</button>
    </section>
  );
}

/* ---------- 8. book the booth ---------- */

function BookUs() {
  return (
    <section className="ms-burst ms-flash relative">
      <Rays />
      <div className={cn(WRAP, "relative pb-[250px] pt-14 text-center")}>
        <h2 className="ms-shout">Throwing a party?</h2>
        <p className="ms-caption mt-5">We bring the booth. Every guest leaves with stickers of themselves.</p>
        <div className="mt-7 flex flex-col gap-4">
          <Link href="/events#book" className="ms-btn">Book your event</Link>
          <Link href="/events" className="ms-btn2">See how it works</Link>
        </div>
        <Peek name="jordan-sing" say="One more song!" delay={0.05} className="-left-2 bottom-3 w-[37%]" />
        <Peek name="jordan-friends" say="Squad!" delay={0.2} className="bottom-0 left-[30%] w-[43%]" />
        <Peek name="ind-wave" say="We did it!" delay={0.35} className="-right-2 bottom-4 w-[36%]" />
      </div>
    </section>
  );
}

/* ---------- 9. everyone waves goodbye ---------- */

function Curtain({ onStart }: { onStart: () => void }) {
  return (
    <section className={cn(WRAP, "relative -mb-16 pb-[170px] pt-16 text-center")}>
      <h2 className={H2}>Your turn.</h2>
      <button type="button" onClick={onStart} className="ms-btn mt-6 w-full"><Camera size={21} /> Take a selfie</button>
      <Peek name="dog-roll" say="Belly rubs?" className="-left-3 bottom-0 w-[29%]" />
      <Peek name="sofia-cake" say="Save me a slice!" delay={0.12} className="bottom-0 left-[24%] w-[29%]" />
      <Peek name="jordan-balloons" say="Bye!" delay={0.24} className="bottom-0 left-[49%] w-[29%]" />
      <Peek name="groovy-disco" say="Groovy!" delay={0.36} className="-right-3 bottom-0 w-[29%]" />
    </section>
  );
}

/** Once the two doors have scrolled away, they follow along at the bottom (until the footer). */
function StickyBar({ onStart }: { onStart: () => void }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const on = () => setShow(window.scrollY > 760 && window.innerHeight + window.scrollY < document.documentElement.scrollHeight - 330);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <motion.div initial={false} animate={{ y: show ? 0 : 130 }} transition={{ type: "spring", stiffness: 260, damping: 26 }} inert={!show} className="fixed inset-x-0 bottom-0 z-50 px-3 pb-[max(12px,env(safe-area-inset-bottom))]">
      <div className="mx-auto flex max-w-md gap-2 rounded-[24px] bg-ink p-2 shadow-lift">
        <button type="button" onClick={onStart} className="ms-focus min-h-[50px] flex-1 rounded-[17px] bg-pop font-display text-[18px] font-extrabold text-white">Order online</button>
        <Link href="/events" className="ms-focus flex min-h-[50px] flex-1 items-center justify-center rounded-[17px] bg-sunshine font-display text-[18px] font-extrabold text-ink">Book your event</Link>
      </div>
    </motion.div>
  );
}
