"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { cn } from "@/lib/utils";
import { loadImage, pause } from "@/lib/net";

/** Auto-slide hint: nudges the divider to show the comparison (the after image fills the left part, up to position %) */
function useSliderHint(
  allImagesLoaded: boolean,
  isDragging: boolean,
  setPosition: (p: number, ms?: number) => void,
  sweep = false
) {
  const hasInteracted = useRef(false);
  const [showHint, setShowHint] = useState(true);

  useEffect(() => {
    if (isDragging) {
      hasInteracted.current = true;
      setShowHint(false);
    }
  }, [isDragging]);

  useEffect(() => {
    if (!allImagesLoaded || hasInteracted.current) return;

    // Start fully showing sticker, then nudge to show comparison; "sweep": a slow wipe from the
    // photo all the way to the cartoon (the big reveal), then settle in the middle
    const steps: { pos: number; delay: number; ms?: number }[] = sweep
      ? [
          { pos: 99, delay: 700, ms: 1400 },
          { pos: 55, delay: 2900, ms: 700 },
        ]
      : [
          { pos: 40, delay: 800 },
          { pos: 15, delay: 1400 },
          { pos: 50, delay: 2000 },
        ];

    const timeouts = steps.map(({ pos, delay, ms }) =>
      setTimeout(() => {
        if (!hasInteracted.current) setPosition(pos, ms);
      }, delay)
    );

    const hideHint = setTimeout(() => setShowHint(false), sweep ? 5200 : 3500);

    return () => {
      timeouts.forEach(clearTimeout);
      clearTimeout(hideHint);
    };
  }, [allImagesLoaded, setPosition, sweep]);

  return showHint;
}

interface ImageRevealSliderProps {
  beforeSrc: string;
  afterSrc: string;
  altBefore?: string;
  altAfter?: string;
  initial?: number;
  height?: number;
  className?: string;
  /** called once, when the guest drags the slider (nearly) all the way to the sticker side */
  onRevealed?: () => void;
  /** no opening nudge: stay where `initial` put it */
  noHint?: boolean;
  /** a transparent sticker as the "after": show all of it on this backdrop (the photo doesn't show through) */
  afterBg?: string;
  /** the big reveal: start on the photo and wipe slowly across to the cartoon */
  sweep?: boolean;
  /** both pictures are loaded (the reveal starts now) */
  onLoaded?: () => void;
}

export default function ImageRevealSlider({
  beforeSrc,
  afterSrc,
  altBefore = "Original",
  altAfter = "Styled",
  initial = 0,
  height = 420,
  className,
  onRevealed,
  noHint = false,
  afterBg,
  sweep = false,
  onLoaded,
}: ImageRevealSliderProps) {
  const [position, setPosition] = useState(initial);

  const [isDragging, setIsDragging] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const [animMs, setAnimMs] = useState(300);
  const [imagesLoaded, setImagesLoaded] = useState({
    before: false,
    after: false,
  });
  const containerRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number>(null);

  const allImagesLoaded = imagesLoaded.before && imagesLoaded.after;
  const loadedFn = useRef(onLoaded);
  loadedFn.current = onLoaded;
  const toldLoaded = useRef(false);
  useEffect(() => {
    if (allImagesLoaded && !toldLoaded.current) {
      toldLoaded.current = true;
      loadedFn.current?.();
    }
  }, [allImagesLoaded]);

  // position = how much of the after image (left side) shows; 100 = all sticker
  const revealedRef = useRef(false);
  useEffect(() => {
    if (isDragging && position >= 92 && !revealedRef.current && onRevealed) {
      revealedRef.current = true;
      onRevealed();
    }
  }, [isDragging, position, onRevealed]);

  useEffect(() => {
    // on a bad signal keep trying (slower after the first few), with the placeholder up meanwhile
    let live = true;
    const load = async (key: "before" | "after", src: string) => {
      while (live && !(await loadImage(src))) await pause(15_000);
      if (live) setImagesLoaded((prev) => ({ ...prev, [key]: true }));
    };
    void load("before", beforeSrc);
    void load("after", afterSrc);
    return () => {
      live = false;
    };
  }, [beforeSrc, afterSrc]);

  const getClipPath = useCallback(() => {
    return `inset(0 ${100 - position}% 0 0)`;
  }, [position]);

  const updatePosition = useCallback((newPosition: number) => {
    const clamped = Math.max(1, Math.min(99, newPosition));
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => setPosition(clamped));
  }, []);

  const getPositionFromEvent = useCallback(
    (clientX: number) => {
      if (!containerRef.current) return position;
      const rect = containerRef.current.getBoundingClientRect();
      return ((clientX - rect.left) / rect.width) * 100;
    },
    [position]
  );

  const animateToPosition = useCallback((target: number) => {
    setAnimMs(300);
    setIsAnimating(true);
    setPosition(Math.max(1, Math.min(99, target)));
    setTimeout(() => setIsAnimating(false), 300);
  }, []);

  const handleTap = useCallback(
    (clientX: number) => {
      if (isDragging) return;
      const newPos = getPositionFromEvent(clientX);
      const snapPoints = [25, 50, 75];
      const nearest = snapPoints.reduce((prev, curr) =>
        Math.abs(curr - newPos) < Math.abs(prev - newPos) ? curr : prev
      );
      animateToPosition(nearest);
    },
    [isDragging, getPositionFromEvent, animateToPosition]
  );

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (
      e.target === handleRef.current ||
      (e.target as Element).closest("[data-handle]")
    ) {
      setIsDragging(true);
      e.preventDefault();
    }
  }, []);

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!isDragging) return;
      e.preventDefault();
      updatePosition(getPositionFromEvent(e.clientX));
    },
    [isDragging, getPositionFromEvent, updatePosition]
  );

  const handleMouseUp = useCallback(() => {
    if (isDragging) setIsDragging(false);
  }, [isDragging]);

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    if (
      e.target === handleRef.current ||
      (e.target as Element).closest("[data-handle]")
    ) {
      setIsDragging(true);
      e.preventDefault();
    }
  }, []);

  const handleTouchMove = useCallback(
    (e: TouchEvent) => {
      if (!isDragging) return;
      e.preventDefault();
      updatePosition(getPositionFromEvent(e.touches[0].clientX));
    },
    [isDragging, getPositionFromEvent, updatePosition]
  );

  const handleTouchEnd = useCallback(() => {
    if (isDragging) setIsDragging(false);
  }, [isDragging]);

  useEffect(() => {
    if (isDragging) {
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      document.addEventListener("touchmove", handleTouchMove, {
        passive: false,
      });
      document.addEventListener("touchend", handleTouchEnd);

      return () => {
        document.removeEventListener("mousemove", handleMouseMove);
        document.removeEventListener("mouseup", handleMouseUp);
        document.removeEventListener("touchmove", handleTouchMove);
        document.removeEventListener("touchend", handleTouchEnd);
      };
    }
  }, [
    isDragging,
    handleMouseMove,
    handleMouseUp,
    handleTouchMove,
    handleTouchEnd,
  ]);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const showHint = useSliderHint(allImagesLoaded && !noHint, isDragging, (p, ms = 300) => {
    setAnimMs(ms);
    setIsAnimating(true);
    setPosition(p);
    setTimeout(() => setIsAnimating(false), ms);
  }, sweep);

  if (!afterSrc) {
    return (
      <div
        className={cn(
          "relative rounded-2xl bg-muted flex items-center justify-center",
          className
        )}
        style={{ height }}
      >
        <p className="text-muted-foreground text-sm">No image yet</p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={cn(
        "relative overflow-hidden rounded-2xl bg-white shadow-lg cursor-pointer select-none",
        className
      )}
      style={{ height }}
      onClick={(e) => handleTap(e.clientX)}
      onMouseDown={handleMouseDown}
      onTouchStart={handleTouchStart}
    >
      {!allImagesLoaded && (
        <div className="absolute inset-0 bg-muted animate-pulse flex items-center justify-center">
          <div className="text-muted-foreground text-sm">
            Loading images...
          </div>
        </div>
      )}

      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={beforeSrc}
        alt={altBefore}
        className={cn(
          "absolute inset-0 w-full h-full object-cover",
          !allImagesLoaded && "opacity-0"
        )}
        draggable={false}
      />

      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={afterSrc}
        alt={altAfter}
        className={cn(
          "absolute inset-0 w-full h-full transition-all",
          afterBg ? "object-contain p-[3%]" : "object-cover",
          isAnimating ? "ease-in-out" : "duration-0",
          !allImagesLoaded && "opacity-0"
        )}
        style={{
          clipPath: getClipPath(),
          ...(isAnimating ? { transitionDuration: `${animMs}ms` } : {}),
          transform: isDragging ? "translateZ(0)" : "none",
          ...(afterBg ? { background: afterBg } : {}),
        }}
        draggable={false}
      />

      {allImagesLoaded && (
        <>
          <div
            className="absolute top-4 left-4 bg-black/50 text-white px-3 py-1 rounded-lg text-sm font-semibold transition-opacity duration-200"
            style={{ opacity: position > 20 ? 1 : 0 }}
          >
            {/* the after image is clipped to the left part (0 → position%) */}
            {altAfter}
          </div>
          <div
            className="absolute top-4 right-4 bg-black/50 text-white px-3 py-1 rounded-lg text-sm font-semibold transition-opacity duration-200"
            style={{ opacity: position < 80 ? 1 : 0 }}
          >
            {altBefore}
          </div>

          <div
            className={cn(
              "absolute top-0 bottom-0 w-0.5 bg-white shadow-lg transition-all",
              isAnimating ? "duration-300 ease-in-out" : "duration-0"
            )}
            style={{
              left: `${position}%`,
              transform: "translateX(-50%)",
              ...(isAnimating ? { transitionDuration: `${animMs}ms` } : {}),
            }}
          />

          <div
            ref={handleRef}
            data-handle
            role="slider"
            tabIndex={0}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(position)}
            aria-label="Image comparison slider"
            className={cn(
              "absolute w-12 h-12 rounded-full bg-white border-3 border-primary shadow-xl flex items-center justify-center cursor-grab active:cursor-grabbing focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 transition-all",
              isAnimating ? "ease-in-out" : "duration-0",
              isDragging && "scale-110 shadow-2xl",
              showHint && "animate-pulse"
            )}
            style={{
              left: `${position}%`,
              top: "50%",
              transform: "translate(-50%, -50%)",
              ...(isAnimating ? { transitionDuration: `${animMs}ms` } : {}),
            }}
          >
            {/* Left/right arrows */}
            <div className="flex items-center gap-0.5 text-primary">
              <svg width="8" height="12" viewBox="0 0 8 12" fill="currentColor"><path d="M7 1L2 6l5 5" stroke="currentColor" strokeWidth="2" fill="none"/></svg>
              <div className="w-0.5 h-5 bg-primary rounded-full" />
              <svg width="8" height="12" viewBox="0 0 8 12" fill="currentColor"><path d="M1 1l5 5-5 5" stroke="currentColor" strokeWidth="2" fill="none"/></svg>
            </div>
          </div>

          {/* Hint text */}
          {showHint && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-black/60 text-white px-3 py-1.5 rounded-full text-xs font-semibold animate-pulse">
              ← Slide to compare →
            </div>
          )}
        </>
      )}
    </div>
  );
}
