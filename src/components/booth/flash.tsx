"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { u } from "./units";

/**
 * The walk-up booth's look: the brand kit's loud "Flash" mood (pink burst, ink outlines, sunshine
 * buttons). Styles are in src/app/booth/flash.css, all under `.booth-flash`. Party pages keep their
 * own themes: components they share with the walk-up booth ask useFlash() before changing anything.
 */
const FlashLook = createContext(false);
export const FlashProvider = FlashLook.Provider;
export const useFlash = () => useContext(FlashLook);

/** An icon in the Flash look (no emoji there), the emoji party pages have always had elsewhere. */
export function Ico({ e, i: Icon }: { e: string; i: LucideIcon }) {
  return useFlash() ? <Icon aria-hidden className="booth-ico" /> : <>{e} </>;
}

/** Our shared texts end in the odd emoji: without it. */
export const plain = (s: string) => s.replace(/[\p{Extended_Pictographic}\uFE0F]/gu, "").trim();

/* eslint-disable @next/next/no-img-element */
export const Wordmark = ({ className, style }: { className?: string; style?: React.CSSProperties }) => (
  <img src="/brand/wordmark-400.webp" alt="MeSticker" draggable={false} className={className} style={style} />
);

export function Character({ who = "chibi", className, style }: { who?: "chibi" | "dog"; className?: string; style?: React.CSSProperties }) {
  return (
    <motion.img
      src={`/brand/booth-${who}.webp`}
      alt=""
      draggable={false}
      className={cn("pointer-events-none object-contain", className)}
      style={style}
      animate={{ y: [0, -10, 0] }}
      transition={{ duration: who === "dog" ? 2.6 : 3.1, repeat: Infinity, ease: "easeInOut" }}
    />
  );
}

export const Spark = ({ style }: { style?: React.CSSProperties }) => (
  <svg viewBox="-2 -2 28 28" aria-hidden className="pointer-events-none absolute" style={style}>
    <path d="M12 0C13 8 16 11 24 12C16 13 13 16 12 24C11 16 8 13 0 12C8 11 11 8 12 0Z" fill="#FFD21F" stroke="#3A0A1E" strokeWidth="1.8" strokeLinejoin="round" />
  </svg>
);

export const Spinner = ({ size }: { size: number }) => (
  <motion.span
    className="block rounded-full border-[5px] border-[var(--purple)] border-t-transparent"
    style={{ width: u(size), height: u(size) }}
    animate={{ rotate: 360 }}
    transition={{ duration: 0.9, repeat: Infinity, ease: "linear" }}
  />
);

/** The booth's background, slowly turning while the sticker draws. */
export const TurningRays = () => (
  <motion.div
    className="pointer-events-none absolute left-1/2 top-1/2 -z-10 aspect-square w-[260vmax] bg-[url(/brand/burst-pink.svg)] bg-cover"
    style={{ x: "-50%", y: "-50%" }}
    animate={{ rotate: 360 }}
    transition={{ duration: 60, repeat: Infinity, ease: "linear" }}
  />
);

const DRAWING = ["Looking at your photo", "Drawing you", "Adding cartoon energy", "Perfecting the details", "Cutting out the background", "Making you sticker-ready", "Almost there"];

/** While the main sticker draws (~10–30 s): the photo in a sticker target, numbers stamping down. */
export function Countdown({ photo, ready }: { photo: string | null; ready: boolean }) {
  const [left, setLeft] = useState(30);
  useEffect(() => {
    const t = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    return () => clearInterval(t);
  }, []);
  const text = ready ? "Ready!" : left ? DRAWING[Math.min(DRAWING.length - 1, Math.floor((30 - left) / 4.3))] : "Finishing up";
  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden landscape:flex-row portrait:flex-col" style={{ gap: u(5), padding: u(2) }}>
      <div className="booth-target relative shrink-0" style={{ width: u(40) }}>
        {photo && <img src={photo} alt="Your photo" className="absolute inset-[17%] h-[66%] w-[66%] rounded-full border-white object-cover" style={{ borderWidth: u(0.7) }} />}
        <Character className="absolute -bottom-[4%] -left-[14%] h-[52%] -rotate-6" />
        <Character who="dog" className="absolute -bottom-[2%] -right-[14%] h-[36%] rotate-6" />
      </div>
      <div className="relative flex flex-col items-center" style={{ gap: u(2), width: u(34) }}>
        <div className="booth-stamp relative flex items-center justify-center" style={{ height: u(20) }}>
          <AnimatePresence mode="popLayout">
            <motion.span key={ready || !left ? "end" : left} initial={{ scale: 1.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
              {ready || !left ? <Spark style={{ position: "static", width: u(15) }} /> : left}
            </motion.span>
          </AnimatePresence>
        </div>
        <p className="booth-caption text-center">{text}</p>
      </div>
    </div>
  );
}
