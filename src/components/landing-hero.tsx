"use client";

import { motion, MotionConfig } from "framer-motion";
import { Camera, Sparkles, Package, ChevronDown, User } from "lucide-react";
import { LogoOnBullseye, Wordmark } from "@/components/brand";
import { hapticMedium } from "@/lib/haptics";
import { OFFERED_STYLES } from "@/lib/sticker-styles";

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
        <h1 className="font-display text-[38px] font-extrabold leading-none tracking-[-0.4px]">Turn yourself into a sticker sheet</h1>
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
          {/* Sticker Pack Card */}
          <div className="ms-card p-4 flex flex-col items-center text-center gap-2">
            <div className="relative w-full h-24 flex items-center justify-center">
              {/* Fan layout: 3 overlapping copies */}
              {[-12, 0, 12].map((rotate, i) => (
                <div
                  key={i}
                  className="absolute w-16 h-16 rounded-lg overflow-hidden shadow-card border border-border"
                  style={{
                    transform: `rotate(${rotate}deg)`,
                    zIndex: i,
                    left: `calc(50% - 32px + ${(i - 1) * 6}px)`,
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/presets/hero-after.jpg"
                    alt="Sticker"
                    className="w-full h-full object-cover"
                  />
                </div>
              ))}
            </div>
            <div>
              <p className="font-display text-[18px] font-extrabold">Stack of Me</p>
              <p className="text-[14px] text-ink-soft">
                $14.99 · 6 of one sticker
              </p>
            </div>
          </div>

          {/* Variation Sheet Card */}
          <div className="ms-card p-4 flex flex-col items-center text-center gap-2">
            <div className="relative w-full h-24 flex items-center justify-center">
              {/* Mini 2x3 grid */}
              <div className="grid grid-cols-3 grid-rows-2 gap-1">
                {[...Array(6)].map((_, i) => (
                  <div
                    key={i}
                    className="w-7 h-7 rounded-md overflow-hidden border border-border bg-muted/30"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/presets/hero-after.jpg"
                      alt={`Variation ${i + 1}`}
                      className="w-full h-full object-cover"
                      style={{
                        filter: `hue-rotate(${i * 40}deg)`,
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>
            <div>
              <p className="font-display text-[18px] font-extrabold">Pack of Me</p>
              <p className="text-[14px] text-ink-soft">
                $14.99 · 6 unique poses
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
