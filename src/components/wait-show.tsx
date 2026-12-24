"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Cut, type CutName } from "@/components/home/cast";
import SmartImage from "@/components/smart-image";
import { hapticLight } from "@/lib/haptics";
import { cn } from "@/lib/utils";

/**
 * What they watch while their stickers are made: Bradley and Phoebe (from our logo) run their photo
 * through the sticker shop in five little scenes, and tapping the stage slaps stickers on it.
 */
const SCENES = [
  { id: "snap", say: "Got you!", secs: 4.2 },
  { id: "paint", say: "Phoebe is painting you…", secs: 5 },
  { id: "machine", say: "Into the sticker machine…", secs: 5 },
  { id: "cut", say: "Cutting around your good side…", secs: 4.6 },
  { id: "party", say: "Sticker party!", secs: 4.6 },
] as const;
type SceneId = (typeof SCENES)[number]["id"];

const BELT: CutName[] = ["astro", "duo-wave", "sofia-fly", "king-throne", "rock", "wizard", "gals-jump", "chef"];
const SLAPS: CutName[] = ["dog-wave", "astro", "sofia-cake", "duo-leaves", "rock", "king-feast", "wizard", "groovy-disco", "chef", "ind-dance", "crew-five", "fam-lights", "jordan-sing", "us-jump"];
const SPRING = { type: "spring", stiffness: 260, damping: 15 } as const;

export default function WaitShow({ photo, seconds, still, ready }: { photo: string | null; /** the countdown */ seconds: number; /** something went wrong: hold the first scene */ still?: boolean; ready?: boolean }) {
  const calm = useReducedMotion();
  const [at, setAt] = useState(0);
  const [slaps, setSlaps] = useState<{ id: number; name: CutName; x: number; y: number; r: number }[]>([]);
  const count = useRef(0);
  const scene = SCENES[ready ? 4 : at];

  useEffect(() => {
    if (still || ready) return;
    const t = setTimeout(() => setAt((n) => (n + 1) % SCENES.length), SCENES[at].secs * 1000);
    return () => clearTimeout(t);
  }, [at, still, ready]);

  const slap = (e: React.PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const n = count.current++;
    hapticLight();
    setSlaps((s) => [...s.slice(-13), { id: n, name: SLAPS[n % SLAPS.length], x: ((e.clientX - b.left) / b.width) * 100, y: ((e.clientY - b.top) / b.height) * 100, r: ((n * 37) % 50) - 25 }]);
  };

  return (
    <div className="mt-2">
      <div onPointerDown={slap} className="relative h-[min(50svh,390px)] w-full cursor-pointer touch-manipulation select-none overflow-hidden rounded-[28px] border-[3px] border-ink bg-sunshine shadow-[5px_6px_0_#3A0A1E]">
        <AnimatePresence initial={false}>
          <motion.div
            key={scene.id}
            className={cn("absolute inset-0 overflow-hidden", BG[scene.id])}
            initial={calm ? { opacity: 0 } : { x: "100%" }}
            animate={calm ? { opacity: 1 } : { x: 0 }}
            exit={calm ? { opacity: 0 } : { x: "-100%" }}
            transition={{ duration: 0.45, ease: [0.3, 0.9, 0.3, 1] }}
          >
            <Scene id={scene.id} photo={photo} />
          </motion.div>
        </AnimatePresence>

        {/* the stickers they slapped on: they stay through every scene */}
        {slaps.map((s) => (
          <motion.div key={s.id} className="pointer-events-none absolute z-20 w-[21%]" style={{ left: `${s.x}%`, top: `${s.y}%`, x: "-50%", y: "-50%" }} initial={{ scale: 2.4, rotate: s.r - 40, opacity: 0 }} animate={{ scale: 1, rotate: s.r, opacity: 1 }} transition={{ type: "spring", stiffness: 520, damping: 20 }}>
            <Cut name={s.name} eager className="w-full drop-shadow-[2px_3px_0_rgba(58,10,30,0.45)]" />
          </motion.div>
        ))}

        {!still && !ready && (
          <div className="absolute left-3 top-3 z-30 flex h-[62px] w-[62px] items-center justify-center rounded-full border-[3px] border-ink bg-white font-flash text-[28px] leading-none text-ink shadow-[2px_3px_0_#3A0A1E]" aria-label={`${seconds} seconds to go`}>
            <motion.span key={seconds} initial={{ scale: 1.5 }} animate={{ scale: 1 }}>{seconds > 0 ? seconds : "…"}</motion.span>
          </div>
        )}
        {!slaps.length && !still && (
          <span className="ms-pulse pointer-events-none absolute bottom-3 right-3 z-30 rounded-full border-2 border-ink bg-white px-3 py-1 text-[14px] font-bold">Tap to stick!</span>
        )}
      </div>

      {/* where we are in the shop */}
      {!still && !ready && (
        <div className="mx-auto mt-4 flex w-[62%] gap-1.5" aria-hidden="true">
          {SCENES.map((s, i) => (
            <span key={s.id} className="h-2.5 flex-1 overflow-hidden rounded-full border-2 border-ink bg-white">
              {i === at ? <motion.span key={at} className="block h-full bg-pop" initial={{ width: 0 }} animate={{ width: "100%" }} transition={{ duration: s.secs, ease: "linear" }} /> : <span className={cn("block h-full", i < at && "bg-pop")} />}
            </span>
          ))}
        </div>
      )}
      {!still && !ready && (
        <p className="mt-3 text-center" aria-live="polite">
          <span className="ms-caption">{seconds > 0 ? scene.say : "Any second now…"}</span>
        </p>
      )}
    </div>
  );
}

const BG: Record<SceneId, string> = { snap: "bg-sky-brand", paint: "bg-blush", machine: "bg-sunshine", cut: "bg-bubble", party: "bg-ink" };

/** Their photo as a print, any size. */
function Photo({ photo, className }: { photo: string | null; className?: string }) {
  if (!photo) return <span className={cn("block bg-white", className)} />;
  return <SmartImage src={photo} w={480} alt="" className={cn("block overflow-hidden", className)} imgClassName="object-cover" />;
}

function Scene({ id, photo }: { id: SceneId; photo: string | null }) {
  if (id === "snap")
    return (
      <>
        <motion.div className="absolute -bottom-3 left-[-3%] w-[62%]" initial={{ y: 60, rotate: -8 }} animate={{ y: [60, 0, 0, -10, 0], rotate: [-8, 0, 0, 3, 0] }} transition={{ duration: 1.3, times: [0, 0.4, 0.6, 0.8, 1] }}>
          <Cut name="us-snap" eager className="w-full" />
        </motion.div>
        {/* the instant print drops out and develops */}
        <motion.div className="absolute right-[5%] top-[7%] w-[43%] rounded-[8px] border-[3px] border-ink bg-white p-[3%] pb-[10%] shadow-[4px_5px_0_#3A0A1E]" initial={{ y: -40, scale: 0.2, rotate: -30, opacity: 0 }} animate={{ y: 0, scale: 1, rotate: 7, opacity: 1 }} transition={{ ...SPRING, delay: 1 }}>
          <motion.div initial={{ filter: "brightness(0.15) saturate(0)" }} animate={{ filter: "brightness(1) saturate(1)" }} transition={{ delay: 1.5, duration: 1.6 }}>
            <Photo photo={photo} className="aspect-square w-full" />
          </motion.div>
        </motion.div>
        <motion.div className="absolute inset-0 bg-white" initial={{ opacity: 0 }} animate={{ opacity: [0, 0, 1, 0, 0.8, 0] }} transition={{ duration: 1.5, times: [0, 0.45, 0.5, 0.65, 0.7, 1] }} />
      </>
    );
  if (id === "paint")
    return (
      <>
        {[["#FFD21F", "8%", "66%", 0.7], ["#9BDCFF", "76%", "78%", 1.6], ["#FF2E7E", "84%", "12%", 2.5], ["#FFD21F", "56%", "88%", 3.2]].map(([c, x, y, d], i) => (
          <motion.span key={i} className="absolute h-16 w-16 rounded-[46%_54%_60%_40%]" style={{ background: c as string, left: x as string, top: y as string }} initial={{ scale: 0 }} animate={{ scale: [0, 1.5, 1.2] }} transition={{ delay: d as number, duration: 0.35 }} />
        ))}
        {/* grey photo, painted bright from left to right */}
        <div className="absolute right-[5%] top-[8%] w-[52%] rotate-3 rounded-[10px] border-[4px] border-ink bg-white p-1.5 shadow-[4px_5px_0_#3A0A1E]">
          <div className="relative aspect-square w-full overflow-hidden">
            <div className="absolute inset-0 grayscale"><Photo photo={photo} className="h-full w-full" /></div>
            <motion.div className="absolute inset-0" style={{ filter: "contrast(1.55) saturate(2.1) brightness(1.08)" }} initial={{ clipPath: "inset(0 100% 0 0)" }} animate={{ clipPath: ["inset(0 100% 0 0)", "inset(0 62% 0 0)", "inset(0 66% 0 0)", "inset(0 28% 0 0)", "inset(0 32% 0 0)", "inset(0 0% 0 0)"] }} transition={{ delay: 0.6, duration: 3.4 }}>
              <Photo photo={photo} className="h-full w-full" />
            </motion.div>
          </div>
        </div>
        <motion.div className="absolute -bottom-2 left-[-2%] w-[56%] origin-bottom" animate={{ rotate: [-3, 5, -3], x: [0, 10, 0] }} transition={{ duration: 0.85, repeat: Infinity, ease: "easeInOut" }}>
          <Cut name="phoebe-paint" eager className="w-full" />
        </motion.div>
      </>
    );
  if (id === "machine")
    return (
      <>
        <motion.div className="absolute left-[25%] top-[3%] w-[50%] origin-bottom" animate={{ rotate: [0, -3, 3, 0], y: [0, -4, 0] }} transition={{ duration: 0.7, repeat: Infinity }}>
          <Cut name="us-lever" eager className="mx-auto h-[min(27svh,212px)] w-auto" />
        </motion.div>
        {/* the belt: out come stickers, theirs among them */}
        <div className="absolute inset-x-0 bottom-0 h-[13%] border-t-[4px] border-ink bg-ink">
          <motion.div className="h-full w-[200%]" style={{ background: "repeating-linear-gradient(90deg, #FFDCE8 0 14px, transparent 14px 48px)" }} animate={{ x: [0, 96] }} transition={{ duration: 0.7, repeat: Infinity, ease: "linear" }} />
        </div>
        <motion.div className="absolute bottom-[10%] right-0 flex w-max items-end gap-5" initial={{ x: "0%" }} animate={{ x: "56%" }} transition={{ duration: 5.4, ease: "linear" }}>
          {[...BELT.slice(0, 4), null, ...BELT.slice(4)].map((n, i) => (
            <motion.span key={i} className="block" animate={{ y: [0, -7, 0] }} transition={{ duration: 0.45, repeat: Infinity, delay: (i % 3) * 0.12 }}>
              {n ? <Cut name={n} eager className="h-[92px] w-auto" /> : <Photo photo={photo} className="h-[92px] w-[92px] rounded-full border-[6px] border-white shadow-[2px_3px_0_#3A0A1E]" />}
            </motion.span>
          ))}
        </motion.div>
      </>
    );
  if (id === "cut")
    return (
      <>
        <motion.div className="absolute right-[6%] top-[8%] w-[50%]" initial={{ rotate: 0 }} animate={{ rotate: [0, 0, -7, 6, 0], scale: [1, 1, 1.12, 1.08, 1.1] }} transition={{ duration: 4.2, times: [0, 0.68, 0.78, 0.88, 1] }}>
          <Photo photo={photo} className="aspect-square w-full rounded-[34%] border-[10px] border-white shadow-[4px_5px_0_#3A0A1E]" />
          <svg viewBox="0 0 100 100" className="absolute -inset-[5%] h-[110%] w-[110%] overflow-visible" fill="none" aria-hidden="true">
            <motion.rect x="1.5" y="1.5" width="97" height="97" rx="35" stroke="#3A0A1E" strokeWidth="2.2" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 2.8, ease: "linear" }} />
          </svg>
        </motion.div>
        <motion.div className="absolute -bottom-2 left-[-1%] w-[56%] origin-bottom" animate={{ rotate: [-2, 4, -2] }} transition={{ duration: 0.5, repeat: Infinity }}>
          <Cut name="phoebe-cut" eager className="w-full" />
        </motion.div>
      </>
    );
  return (
    <>
      {/* disco lights and everybody dancing */}
      {["#FF2E7E", "#FFD21F", "#9BDCFF"].map((c, i) => (
        <motion.span key={c} className="absolute left-1/2 top-[-20%] h-[150%] w-[34%] origin-top" style={{ background: `linear-gradient(${c}, transparent 85%)`, clipPath: "polygon(46% 0, 54% 0, 100% 100%, 0 100%)", opacity: 0.55, x: "-50%" }} animate={{ rotate: [-34 + i * 30, 4 + i * 30, -34 + i * 30] }} transition={{ duration: 2.2 + i * 0.4, repeat: Infinity, ease: "easeInOut" }} />
      ))}
      <motion.div className="absolute left-1/2 top-[5%] w-[34%]" style={{ x: "-50%" }} animate={{ y: [0, -12, 0], rotate: [-6, 6, -6] }} transition={{ duration: 0.9, repeat: Infinity }}>
        <Photo photo={photo} className="aspect-square w-full rounded-full border-[6px] border-white" />
      </motion.div>
      {([["dog-frisbee", "0%", "24%", 0.1], ["us-dance", "28%", "46%", 0], ["groovy-disco", "72%", "28%", 0.2]] as [CutName, string, string, number][]).map(([n, x, w, d]) => (
        <motion.div key={n} className="absolute bottom-[3%] origin-bottom" style={{ left: x, width: w }} animate={{ y: [0, -16, 0], rotate: [-5, 5, -5], scaleY: [0.96, 1.03, 0.96] }} transition={{ duration: 0.62, repeat: Infinity, delay: d }}>
          <Cut name={n} eager className="w-full" />
        </motion.div>
      ))}
    </>
  );
}
