"use client";

import { motion, MotionConfig } from "framer-motion";
import { Camera, Sparkles, Package, ChevronDown, User } from "lucide-react";
import { LogoOnBullseye, Wordmark } from "@/components/brand";
import { hapticMedium } from "@/lib/haptics";
import { OFFERED_STYLES } from "@/lib/sticker-styles";
import { dollars, perSheet, sheetTotal } from "@/lib/studio-price";

interface LandingHeroProps {
  onStart: () => void;
}

/** our own drawing in each style we offer, on a brand colour (the countdown's characters) */
const STYLE_TILE: Record<string, string> = { default: "bg-sky-brand", chibi: "bg-bubble", yellow: "bg-blush", retro: "bg-sunshine" };

const steps = [
  {
    icon: Camera,
    title: "Snap a selfie",
    color: "bg-sky-brand",
    desc: "Take a photo or upload from your gallery",
  },
  {
    icon: Sparkles,
    title: "Pick a style",
    color: "bg-bubble",
    desc: "MeSticker, Chibi, Yellow Toon, and more",
  },
  {
    icon: Package,
    title: "Get stickers",
    color: "bg-sunshine",
    desc: "Real kiss-cut stickers shipped to your door",
  },
];

const MINI = ["default", "chibi", "yellow", "retro"];

/** a little sheet of 12, drawn from our own characters */
function MiniSheet({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden="true" className={`grid h-24 w-[62px] grid-cols-3 grid-rows-4 gap-0.5 rounded-lg border-2 border-pop bg-white p-1 shadow-soft ${className}`}>
      {Array.from({ length: 12 }, (_, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={i} src={`/styles/dancer-${MINI[(i + Math.floor(i / 3)) % 4]}.webp`} alt="" loading="lazy" className="h-full min-h-0 w-full object-contain" />
      ))}
    </div>
  );
}

/** Reduce Motion on: things simply appear */
export default function LandingHero(p: LandingHeroProps) {
  return (
    <MotionConfig reducedMotion="user">
      <LandingHeroScreen {...p} />
    </MotionConfig>
  );
}

function LandingHeroScreen({ onStart }: LandingHeroProps) {
  return (
    <div className="relative mx-auto flex min-h-dvh max-w-lg flex-col overflow-hidden">
      <header className="flex items-center justify-between px-5 pt-4">
        <Wordmark className="-ml-1" />
        <a href="/mine" className="ms-pill">
          <User size={16} strokeWidth={2.2} aria-hidden="true" /> Log in
        </a>
      </header>

      {/* Hero section: the logo on the rings it comes from. No entrance fades here, so it paints at once on weak signal. */}
      <div className="flex flex-col px-5 pb-8 pt-3">
        <h1 className="font-display text-[38px] font-extrabold leading-none tracking-[-0.4px]">Turn yourself into a cartoon sticker</h1>
        <p className="mt-2 text-[17px] font-medium leading-snug text-ink-soft">
          Turn your selfie into a cartoon sticker. <span className="font-bold text-ink">For real.</span> We print &amp; ship it to you.
        </p>

        <LogoOnBullseye className="mx-auto my-5 w-[min(100%,340px,calc(100svh-374px))] min-w-[230px]" />

        {/* CTA Button */}
        <button
          onClick={() => {
            hapticMedium();
            onStart();
          }}
          className="ms-btn w-full"
        >
          Try it free
        </button>
        <p className="mt-4 text-center text-[14px] text-ink-soft">Free shipping in the US · ships in 3–5 days</p>
        <a href="/mine" className="ms-hit mt-3 text-center text-[15px] font-semibold text-ink-soft">
          Already made stickers? <span className="font-bold text-pop underline-offset-2 hover:underline">Log in</span>
        </a>

        {/* Before → After */}
        <div className="mt-9 flex items-center justify-center gap-4">
          <div className="h-32 w-32 overflow-hidden rounded-[20px] border-4 border-white shadow-card">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/presets/hero-before.jpg" alt="Your selfie" loading="lazy" className="h-full w-full object-cover" />
          </div>
          <span className="text-3xl font-bold" aria-hidden="true">
            →
          </span>
          <div className="h-32 w-32 rotate-2 overflow-hidden rounded-[20px] border-4 border-white shadow-card">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/presets/hero-after.jpg" alt="Cartoon sticker result" loading="lazy" className="h-full w-full object-cover" />
          </div>
        </div>
      </div>

      {/* Style preview marquee */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.6 }}
        className="overflow-hidden py-4"
      >
        <h2 className="mb-3 px-5 font-display text-[24px] font-extrabold leading-tight">Styles you can try</h2>
        <div className="relative">
          {/* Fade edges */}
          <div className="absolute left-0 top-0 bottom-0 w-12 bg-gradient-to-r from-background to-transparent z-10" />
          <div className="absolute right-0 top-0 bottom-0 w-12 bg-gradient-to-l from-background to-transparent z-10" />
          
          <motion.div
            className="flex gap-3 w-max"
            animate={{ x: ["0%", "-50%"] }}
            transition={{
              x: {
                duration: 20,
                repeat: Infinity,
                ease: "linear",
              },
            }}
          >
            {/* Four sets, sliding by two, so the loop never shows its end */}
            {[0, 1, 2, 3].flatMap((set) => OFFERED_STYLES().filter((st) => STYLE_TILE[st.id]).map((st) => ({ st, set }))).map(({ st, set }) => (
              <div
                key={`${st.id}-${set}`}
                aria-hidden={set > 0 || undefined}
                className={`flex h-[148px] w-28 flex-shrink-0 flex-col items-center overflow-hidden rounded-[18px] border-[3px] border-white shadow-soft ${STYLE_TILE[st.id]}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/styles/dancer-${st.id}.webp`} alt="" loading="lazy" className="min-h-0 w-full flex-1 object-contain p-1.5" />
                <p className="w-full bg-white py-1 text-center font-display text-[15px] font-extrabold leading-tight">{st.name}</p>
              </div>
            ))}
          </motion.div>
        </div>
      </motion.div>

      {/* What you get — Product Showcase */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.7 }}
        className="px-5 py-6"
      >
        <h2 className="mb-3 font-display text-[24px] font-extrabold leading-tight">What you get</h2>
        <div className="grid grid-cols-2 gap-3">
          <div className="ms-card flex flex-col items-center gap-2 p-4 text-center">
            <div className="flex h-28 w-full items-center justify-center"><MiniSheet /></div>
            <div>
              <p className="font-display text-[18px] font-extrabold">Your sheet</p>
              <p className="text-[14px] text-ink-soft">{dollars(sheetTotal(1))} · 12 stickers of you, printed and mailed</p>
            </div>
          </div>

          <div className="ms-card flex flex-col items-center gap-2 p-4 text-center">
            <div className="relative flex h-28 w-full items-center justify-center">
              <MiniSheet className="absolute -translate-x-5 -rotate-12" />
              <MiniSheet className="absolute translate-x-5 rotate-12" />
              <MiniSheet className="relative" />
            </div>
            <div>
              <p className="font-display text-[18px] font-extrabold">More sheets</p>
              <p className="text-[14px] text-ink-soft">
                {dollars(sheetTotal(2))} for 2 · {dollars(sheetTotal(3))} for 3, then {dollars(perSheet(4))} each
              </p>
            </div>
          </div>
        </div>
      </motion.div>

      {/* How it works */}
      <div className="px-5 pb-10">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.9 }}
          className="mb-3 flex items-center gap-1.5"
        >
          <h2 className="font-display text-[24px] font-extrabold leading-tight">How it works</h2>
          <ChevronDown size={18} aria-hidden="true" />
        </motion.div>

        <div className="flex flex-col gap-4">
          {steps.map((step, i) => (
            <motion.div
              key={step.title}
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 1.0 + i * 0.15, duration: 0.4 }}
              className="ms-card flex items-center gap-4 p-4"
            >
              <div
                className={`flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-[14px] ${step.color}`}
              >
                <step.icon size={22} className="text-ink" />
              </div>
              <div>
                <p className="font-display text-[18px] font-extrabold leading-tight">{step.title}</p>
                <p className="text-[15px] text-ink-soft mt-0.5">{step.desc}</p>
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </div>
  );
}
