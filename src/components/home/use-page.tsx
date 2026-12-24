"use client";

import { useState } from "react";
import Link from "next/link";
import { motion, MotionConfig } from "framer-motion";
import { Camera, RotateCcw } from "lucide-react";
import { Wordmark } from "@/components/brand";
import { Peek, PopSheet } from "@/components/home/cast";
import { dollars, sheetTotal } from "@/lib/studio-price";
import { USE_CASES } from "@/components/home/use-cases";
import { cn } from "@/lib/utils";

export default function UsePage({ slug }: { slug: string }) {
  const u = USE_CASES.find((x) => x.slug === slug)!;
  const [run, setRun] = useState(0);
  const booth = ["weddings", "birthdays", "teams", "holidays"].includes(slug);
  return (
    <MotionConfig reducedMotion="user">
      <main className="overflow-x-clip">
        <div className={cn("relative rounded-b-[40px] pb-24", u.bg)}>
          <div className="mx-auto max-w-lg px-5">
            <header className="flex items-center justify-between pt-4">
              <Link href="/" className="ms-focus"><Wordmark /></Link>
              <Link href="/make" className="ms-pill">Order online</Link>
            </header>
            <h1 className="mt-6 font-display text-[42px] font-extrabold leading-[0.95] tracking-[-0.5px]">{u.title}</h1>
            <p className="mt-4 text-[18px] font-medium leading-snug">{u.blurb}</p>
            <Link href="/make" className="ms-btn mt-6 w-full"><Camera size={21} /> Start with a photo</Link>
            <p className="mt-4 text-center text-[14px] font-medium">Free to try · {dollars(sheetTotal(1))} a sheet · free US shipping</p>
          </div>
        </div>
        <div className="relative mx-auto -mt-14 w-full max-w-lg px-5">
          <PopSheet id={u.sheet} alt={u.sheetAlt} run={run} className="mx-auto w-[76%]" />
          <button type="button" onClick={() => setRun((n) => n + 1)} className="ms-pill mx-auto mt-5 !flex"><RotateCcw size={16} aria-hidden="true" /> Play it again</button>
          <Peek name={u.cast[0]} from="left" tilt={-8} say={u.say[0]} delay={0.9} className="-left-3 top-[26%] w-[33%]" />
          <Peek name={u.cast[1]} from="right" tilt={8} say={u.say[1]} delay={1.2} className="-right-3 top-[60%] w-[33%]" />
        </div>
        <div className="mx-auto flex max-w-lg flex-col gap-3 px-5 pt-12">
          {u.ideas.map((x, i) => (
            <motion.div key={x.title} initial={{ x: i % 2 ? 70 : -70, opacity: 0, rotate: i % 2 ? 3 : -3 }} whileInView={{ x: 0, opacity: 1, rotate: 0 }} viewport={{ once: true, amount: 0.4 }} transition={{ type: "spring", stiffness: 170, damping: 16 }} className="ms-card p-5">
              <h2 className="font-display text-[23px] font-extrabold leading-tight">{x.title}</h2>
              <p className="mt-1 text-[16px] leading-snug text-ink-soft">{x.text}</p>
            </motion.div>
          ))}
          <Link href="/make" className="ms-btn mt-5 w-full">Make mine free</Link>
          {booth && <Link href="/events" className="ms-btn2 mt-2 w-full">Bring the booth to your event</Link>}
        </div>
      </main>
    </MotionConfig>
  );
}
