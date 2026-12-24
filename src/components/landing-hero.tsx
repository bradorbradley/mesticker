"use client";

import { useEffect, useState } from "react";
import { motion, MotionConfig, useReducedMotion } from "framer-motion";
import { Camera, Sparkles, Package, ChevronDown, User } from "lucide-react";
import { LogoOnBullseye, Wordmark } from "@/components/brand";
import { hapticMedium } from "@/lib/haptics";
import { dollars, perSheet, sheetTotal } from "@/lib/studio-price";

interface LandingHeroProps {
  onStart: () => void;
}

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

/** Real sheets from our own sheet maker. The first three all come from the one selfie shown above them. */
const SELFIE_SHEETS = [
  { id: "hat", name: "Just you", alt: "A sheet of 12 cartoon stickers of him in his hat, titled Bradley" },
  { id: "suit", name: "In a suit", alt: "The same man in a black suit and sunglasses, 12 stickers titled Boss Mode" },
  { id: "toon", name: "Yellow Toon", alt: "The same man as a yellow cartoon, 12 stickers titled Beach Day" },
];

const MORE_SHEETS = [
  { id: "jordan", name: "Birthdays", alt: "A birthday party sheet titled Jordan" },
  { id: "dog", name: "Pets", alt: "A sheet of a long-haired dachshund titled Biscuit" },
  { id: "couple", name: "Couples", alt: "A ski trip sheet of a couple titled Maya & Jordan" },
  { id: "maya", name: "Vacations", alt: "A beach vacation sheet titled Maya" },
];

/** A whole sheet, just as it prints */
function Sheet({ id, alt = "", className = "" }: { id: string; alt?: string; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/home/sheet-${id}.webp`} width={600} height={1031} alt={alt} loading="lazy" decoding="async" className={`h-auto rounded-[5%/3%] bg-white shadow-lift ${className}`} />
  );
}

/** One selfie, three sheets: tap a sticker of you (or let it run) and the big sheet changes */
function OneSelfie() {
  const [at, setAt] = useState(0);
  const [auto, setAuto] = useState(true);
  const still = useReducedMotion();
  useEffect(() => {
    if (!auto || still) return;
    const t = setInterval(() => setAt((n) => (n + 1) % SELFIE_SHEETS.length), 3200);
    return () => clearInterval(t);
  }, [auto, still]);
  return (
    <section className="px-5 pb-8 pt-2">
      <h2 className="font-display text-[30px] font-extrabold leading-none">One selfie. A whole sheet of you.</h2>
      <div className="relative mt-5 pl-[22%]">
        <div className="relative aspect-[900/1546]">
          {SELFIE_SHEETS.map((s, i) => (
            <Sheet key={s.id} id={s.id} alt={i === at ? s.alt : ""} className={`absolute inset-0 w-full transition-opacity duration-500 ${i === at ? "opacity-100" : "opacity-0"}`} />
          ))}
        </div>
        <figure className="absolute left-0 top-[9%] w-[34%] -rotate-6 rounded-[18px] bg-white p-1.5 shadow-lift">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/presets/hero-before.jpg" alt="The selfie all three sheets were made from" loading="lazy" className="aspect-square w-full rounded-[13px] object-cover" />
          <figcaption className="pb-0.5 pt-1 text-center font-display text-[15px] font-extrabold leading-tight">Your selfie</figcaption>
        </figure>
      </div>
      <div className="mt-5 grid grid-cols-3 gap-2">
        {SELFIE_SHEETS.map((s, i) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={i === at}
            onClick={() => {
              setAuto(false);
              setAt(i);
            }}
            className={`min-h-[48px] rounded-[16px] px-1 font-display text-[15px] font-extrabold leading-tight transition-colors ${i === at ? "bg-ink text-white" : "bg-white text-ink shadow-soft"}`}
          >
            {s.name}
          </button>
        ))}
      </div>
    </section>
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
          Snap a selfie, get real stickers. We print &amp; ship it to you.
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
      </div>

      <OneSelfie />

      {/* Swipe through finished sheets; the next one always peeks in */}
      <section className="py-6">
        <h2 className="px-5 font-display text-[30px] font-extrabold leading-none">Anyone. Any theme.</h2>
        <p className="mt-2 px-5 text-[16px] leading-snug text-ink-soft">Say it and we draw it: the poses, the outfits, even the border.</p>
        <div className="no-scrollbar flex snap-x snap-mandatory scroll-px-5 gap-4 overflow-x-auto px-5 pb-8 pt-5">
          {MORE_SHEETS.map((s) => (
            <figure key={s.id} className="w-[68%] flex-shrink-0 snap-start">
              <Sheet id={s.id} alt={s.alt} className="w-full" />
              <figcaption className="mt-3 text-center font-display text-[20px] font-extrabold">{s.name}</figcaption>
            </figure>
          ))}
        </div>
        <div className="px-5">
          <button
            onClick={() => {
              hapticMedium();
              onStart();
            }}
            className="ms-btn w-full"
          >
            Make mine free
          </button>
        </div>
      </section>

      {/* What you get: the printed thing in people's hands, and the price */}
      <section className="px-5 py-6">
        <h2 className="mb-4 font-display text-[30px] font-extrabold leading-none">Printed and mailed to you</h2>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/home/in-hand.webp" width={900} height={760} alt="Two people holding their printed sticker sheets" loading="lazy" className="h-auto w-full rounded-[24px] border-[5px] border-white shadow-card" />
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          {[1, 2, 3].map((n) => (
            <div key={n} className="ms-card px-1 py-3">
              <p className="font-display text-[26px] font-extrabold leading-none">{dollars(sheetTotal(n))}</p>
              <p className="mt-1 text-[14px] text-ink-soft">{n === 1 ? "1 sheet" : `${n} sheets`}</p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-center text-[14px] text-ink-soft">12 stickers on every sheet · more sheets {dollars(perSheet(4))} each</p>
      </section>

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
