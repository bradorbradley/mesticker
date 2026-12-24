"use client";

import { useRef, useState } from "react";
import { motion, useAnimationControls, useInView } from "framer-motion";
import { CUTS } from "./cuts";
import { hapticMedium } from "@/lib/haptics";
import { cn } from "@/lib/utils";

/* eslint-disable @next/next/no-img-element */

export type CutName = keyof typeof CUTS;

/** Who's who: the same few characters turn up all over the site. */
const WHO: [string, string][] = [["us", "Bradley & Phoebe"], ["phoebe", "Phoebe"], ["dog", "Biscuit"], ["king", "King Biscuit"], ["groovy", "Nana & Pop"], ["duo", "Min & Rafa"], ["fam", "The Brooks family"], ["sofia", "Sofia"], ["ind", "Priya & Dev"], ["gals", "The Wild Ones"], ["crew", "Launch Team"], ["jordan-friends", "Jordan & crew"], ["jordan", "Jordan"], ["astro", "Zoe"], ["rock", "Grandma Yuki"], ["wizard", "Pop Leon"], ["chef", "Chef Benny"]];
const whoIs = (name: CutName) => WHO.find(([start]) => name.startsWith(start))?.[1] ?? "MeSticker";

export function Cut({ name, className, eager }: { name: CutName; className?: string; eager?: boolean }) {
  const [w, h] = CUTS[name];
  return <img src={`/home/c-${name}.webp`} width={w} height={h} alt="" draggable={false} loading={eager ? "eager" : "lazy"} decoding="async" className={cn("pointer-events-none h-auto select-none", className)} />;
}

/** where a character hides before it pops out */
const FROM = {
  below: { y: "70%", rotate: 8 },
  left: { x: "-110%", rotate: -28 },
  right: { x: "110%", rotate: 28 },
  pop: { scale: 0.2, rotate: -20 },
} as const;

/**
 * One of our characters popping up as you scroll to it. Tap it: it jumps, and says something if it has a line.
 * Position it with className (absolute, width).
 */
export function Peek({ name, from = "below", say, delay = 0, tilt = 0, className, eager }: { name: CutName; from?: keyof typeof FROM; say?: string; delay?: number; tilt?: number; className?: string; eager?: boolean }) {
  // watched from where it will stand: hidden off the side of the screen, it would never count as in view
  const spot = useRef<HTMLDivElement>(null);
  const seen = useInView(spot, { once: true, amount: 0.1 });
  const jump = useAnimationControls();
  const [talking, setTalking] = useState(false);
  const [side, setSide] = useState("");
  const tap = () => {
    hapticMedium();
    jump.start({ y: [0, -34, 0, -10, 0], rotate: [0, -9, 8, -3, 0], scale: [1, 1.12, 0.95, 1.03, 1], transition: { duration: 0.75 } });
    if (!say) return;
    // near an edge of the screen, the bubble opens inwards
    const b = spot.current?.getBoundingClientRect();
    const mid = b ? (b.left + b.width / 2) / window.innerWidth : 0.5;
    setSide(mid < 0.3 ? "left-3 origin-bottom-left" : mid > 0.7 ? "right-7 origin-bottom-right" : "inset-x-0 mx-auto origin-bottom");
    setTalking(true);
    setTimeout(() => setTalking(false), 2200);
  };
  return (
    <div ref={spot} className={cn("absolute z-10", className)}>
    <motion.div
      initial={{ opacity: 0, ...FROM[from] }}
      animate={seen ? { opacity: 1, x: 0, y: 0, scale: 1, rotate: tilt } : undefined}
      transition={{ type: "spring", stiffness: 210, damping: 13, delay, opacity: { duration: 0.15, delay } }}
    >
      <motion.button type="button" aria-label={`${whoIs(name)}${say ? `: ${say}` : ""}`} onClick={tap} animate={jump} whileHover={{ scale: 1.06 }} className="ms-focus relative block w-full rounded-3xl">
        <span className="ms-bob block" style={{ animationDelay: `${-delay * 3}s` }}>
          <Cut name={name} eager={eager} className="w-full drop-shadow-[0_8px_8px_rgba(58,10,30,0.22)]" />
        </span>
        {talking && (
          <motion.span initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className={cn("absolute bottom-[92%] z-20 w-max max-w-[170px] rounded-2xl border-[2.5px] border-ink bg-white px-3 py-1.5 text-left font-display text-[15px] font-extrabold leading-tight text-ink", side)}>
            <span className="block font-body text-[12px] font-bold text-pop">{whoIs(name)}</span>
            {say}
          </motion.span>
        )}
      </motion.button>
    </motion.div>
    </div>
  );
}

// the 12 stickers' cells on our sheet template, as fractions of the whole sheet
const COLS = [0.045, 0.345, 0.655, 0.955];
const ROWS = [0.128, 0.32, 0.514, 0.71, 0.902];

/** A real sheet whose 12 stickers pop in one by one. Change `run` to play it again. */
export function PopSheet({ id, alt, run = 0, on = true, className }: { id: string; alt: string; run?: number; on?: boolean; className?: string }) {
  const url = `/home/sheet-${id}.webp`;
  return (
    <div role="img" aria-label={alt} className={cn("relative aspect-[600/1031] overflow-hidden rounded-[5%/3%] bg-white shadow-lift", className)}>
      <img src={url} width={600} height={1031} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full" />
      <div className="absolute bg-white" style={{ left: "4.5%", right: "4.5%", top: "12.8%", bottom: "9.8%" }} />
      {Array.from({ length: 12 }, (_, i) => {
        const c = i % 3, r = Math.floor(i / 3);
        const x = COLS[c], y = ROWS[r], w = COLS[c + 1] - x, h = ROWS[r + 1] - y;
        return (
          <motion.div
            key={`${id}-${run}-${i}`}
            className="absolute"
            initial={{ opacity: 0, scale: 0.2, rotate: i % 2 ? 24 : -24 }}
            animate={on ? { opacity: 1, scale: 1, rotate: 0 } : undefined}
            transition={{ type: "spring", stiffness: 320, damping: 15, delay: 0.12 + i * 0.085, opacity: { duration: 0.1, delay: 0.12 + i * 0.085 } }}
            style={{
              left: `${x * 100}%`,
              top: `${y * 100}%`,
              width: `${w * 100}%`,
              height: `${h * 100}%`,
              backgroundImage: `url(${url})`,
              backgroundSize: `${100 / w}% ${100 / h}%`,
              backgroundPosition: `${(x / (1 - w)) * 100}% ${(y / (1 - h)) * 100}%`,
            }}
          />
        );
      })}
    </div>
  );
}
