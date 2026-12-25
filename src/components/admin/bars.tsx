"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

export interface Bar { key: string; value: number; more?: string }

const hour = (h: number) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;
/** "2026-12-24" or "2026-12-24 15" (an hour), as a person says it */
const barName = (key: string, long: boolean) => {
  const [d, h] = key.split(" ");
  if (h) return hour(Number(h));
  return new Date(`${d}T12:00:00`).toLocaleDateString("en-US", long ? { weekday: "short", month: "short", day: "numeric" } : { month: "short", day: "numeric" });
};

/** One number per day (or hour). One colour, one scale; tap or point at a bar for its number. */
export function Bars({ bars, say, className = "h-36" }: { bars: Bar[]; say: (value: number) => string; className?: string }) {
  const best = bars.reduce((a, b, i) => (b.value > bars[a].value ? i : a), 0);
  const [at, setAt] = useState<number | null>(null);
  const max = Math.max(1, ...bars.map((b) => b.value));
  const on = at != null && at < bars.length ? at : bars[best]?.value ? best : null;
  const ends = [0, Math.floor((bars.length - 1) / 2), bars.length - 1];
  return (
    <div className="mt-6" onMouseLeave={() => setAt(null)}>
      <p className="h-6 text-[15px]" aria-live="polite">{on != null && <><b>{say(bars[on].value)}</b> <span className="text-[color:var(--ink-soft)]">{at == null ? `best ${bars[on].key.includes(" ") ? "hour" : "day"}, ` : ""}{barName(bars[on].key, true)}</span></>}</p>
      <div className={cn("mt-2 flex items-stretch border-b-2 border-[color:var(--hairline)]", className)}>
        {bars.map((b, i) => (
          <button key={b.key} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onClick={() => setAt(i)} aria-label={`${barName(b.key, true)}: ${say(b.value)}${b.more ? `, ${b.more}` : ""}`} className="group flex min-w-0 flex-1 items-end justify-center px-px">
            <span className={cn("block w-full max-w-6 rounded-t transition-colors lg:max-w-16", on === i ? "bg-[color:var(--ink)]" : "bg-[color:var(--bubble)]")} style={{ height: b.value ? `${Math.max(3, (b.value / max) * 100)}%` : 0 }} />
          </button>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[14px] text-[color:var(--ink-soft)]" aria-hidden="true">{ends.map((i) => <span key={i}>{barName(bars[i].key, false)}</span>)}</div>
    </div>
  );
}
