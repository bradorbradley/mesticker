"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCw } from "lucide-react";
import { small, type SmallWidth } from "@/lib/small-image";
import { cn } from "@/lib/utils";

const TRIES = 4;
/** a small picture that hasn't arrived by now is stuck: start it over */
const STUCK_MS = 30_000;

/**
 * One of our pictures on screen, for phones with a bad signal: a small copy (`w`), a soft shimmer
 * until it's there, a few quiet retries when it drops (again when the signal or the page comes
 * back), then a tile to tap. The browser's broken-picture icon never shows.
 * `className` sizes the box; `imgClassName` styles the picture inside it (it fills the box).
 */
export default function SmartImage({ src, w, alt = "", className, imgClassName, lazy }: {
  src: string; w?: SmallWidth; alt?: string; className?: string; imgClassName?: string; lazy?: boolean;
}) {
  const url = w ? small(src, w) : src;
  const [state, setState] = useState<{ url: string; n: number; at: "loading" | "waiting" | "ok" | "failed" }>({ url, n: 1, at: "loading" });
  // a new picture starts over
  const s = state.url === url ? state : { url, n: 1, at: "loading" as const };
  const ref = useRef<HTMLImageElement>(null);
  const failed = (n: number) => setState({ url, n, at: n >= TRIES ? "failed" : "waiting" });
  const loaded = (n: number) => setState({ url, n, at: "ok" });
  const restart = () => setState((x) => ({ url, n: x.url === url ? x.n + 1 : 1, at: "loading" }));

  // it can finish (or fail) before the page is interactive, when no event reaches us
  useEffect(() => {
    const el = ref.current;
    if (s.at !== "loading" || !el?.complete || !el.currentSrc) return;
    if (el.naturalWidth > 0) loaded(s.n);
    else failed(s.n);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, s.n, s.at]);

  useEffect(() => {
    if (s.at === "ok") return;
    const again = () => s.at !== "loading" && restart();
    const seen = () => document.visibilityState === "visible" && again();
    const t =
      s.at === "waiting" ? setTimeout(restart, 700 * 2 ** (s.n - 1))
      : s.at === "loading" && !lazy ? setTimeout(() => failed(s.n), STUCK_MS)
      : undefined;
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", seen);
    return () => {
      clearTimeout(t);
      window.removeEventListener("online", again);
      document.removeEventListener("visibilitychange", seen);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, s.n, s.at, lazy]);

  return (
    <span className={cn("relative block", className)}>
      {(s.at === "loading" || s.at === "waiting") && <span className="absolute inset-[7%] animate-pulse rounded-2xl bg-[#F4F0FA]" aria-hidden="true" />}
      {s.at === "failed" ? (
        // a span, since pictures often sit inside a button
        <span
          role="button"
          tabIndex={0}
          onClick={(e) => { e.stopPropagation(); e.preventDefault(); setState({ url, n: 1, at: "loading" }); }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); setState({ url, n: 1, at: "loading" }); } }}
          aria-label={`Load the picture again${alt ? `: ${alt}` : ""}`}
          className="absolute inset-[7%] flex cursor-pointer flex-col items-center justify-center gap-1 overflow-hidden rounded-2xl bg-[#F4F0FA] text-center text-[11px] font-bold leading-tight text-[#6B6580]"
        >
          <RotateCw size={18} /> Tap to load
        </span>
      ) : s.at !== "waiting" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={`${url}#${s.n}`}
          ref={ref}
          src={url}
          alt={alt}
          loading={lazy ? "lazy" : undefined}
          draggable={false}
          onLoad={() => loaded(s.n)}
          onError={() => failed(s.n)}
          className={cn("h-full w-full object-contain transition-opacity duration-200", s.at === "ok" ? "opacity-100" : "opacity-0", imgClassName)}
        />
      ) : null}
    </span>
  );
}
