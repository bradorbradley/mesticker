"use client";
import { useEffect } from "react";

/**
 * Refresh something every `ms` while someone is actually looking: never while the tab is hidden,
 * and not after `idleMs` with no tap or key (a page left open overnight stops asking the server,
 * so the database can sleep). Coming back (a tap, a key, the tab shown) refreshes at once.
 */
export function useQuietPoll(fn: () => unknown, ms: number, idleMs = 10 * 60_000) {
  useEffect(() => {
    let last = Date.now();
    const run = () => void Promise.resolve(fn()).catch(() => {});
    const wake = () => {
      const was = Date.now() - last > idleMs;
      last = Date.now();
      if (was) run();
    };
    const shown = () => {
      if (!document.hidden) wake();
    };
    run();
    const t = setInterval(() => {
      if (document.hidden || Date.now() - last > idleMs) return;
      run();
    }, ms);
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    document.addEventListener("visibilitychange", shown);
    return () => {
      clearInterval(t);
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
      document.removeEventListener("visibilitychange", shown);
    };
  }, [fn, ms, idleMs]);
}
