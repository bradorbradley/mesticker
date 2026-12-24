"use client";

import { useEffect, useState } from "react";

/**
 * Only on the booth's own screen (opened with ?kiosk=1 by the print station's launcher):
 * - a small "back in a minute" while the unattended print station needs its owner. It never blocks
 *   the booth: photos and orders go on, and print when the printer is back.
 * - hold the top left corner for 3 seconds: the owner's print station page on this computer.
 */
export default function KioskHelper() {
  const [on, setOn] = useState(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    try {
      if (new URLSearchParams(window.location.search).get("kiosk") === "1") sessionStorage.setItem("mesticker-kiosk", "1");
      setOn(sessionStorage.getItem("mesticker-kiosk") === "1");
    } catch {}
  }, []);

  useEffect(() => {
    if (!on) return;
    let alive = true;
    // the station's last report, kept in R2: this never touches the database
    const look = () =>
      fetch("/api/booth/queue?station=1", { cache: "no-store" })
        .then((r) => r.json())
        .then((d: { station?: { pause?: string | null; secondsAgo?: number } | null }) => alive && setPaused(!!d.station?.pause && (d.station.secondsAgo ?? 1e9) < 600))
        .catch(() => {});
    look();
    const t = setInterval(look, 45_000);
    let hold: ReturnType<typeof setTimeout> | undefined;
    const drop = () => clearTimeout(hold);
    const down = (e: PointerEvent) => {
      if (e.clientX < 70 && e.clientY < 70) hold = setTimeout(() => window.location.assign("http://127.0.0.1:4747/"), 3000);
    };
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", drop);
    window.addEventListener("pointercancel", drop);
    return () => {
      alive = false;
      clearInterval(t);
      drop();
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", drop);
      window.removeEventListener("pointercancel", drop);
    };
  }, [on]);

  if (!on || !paused) return null;
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-3 z-[100] flex justify-center px-4">
      <p className="rounded-full bg-[#1d1633] px-5 py-3 text-center text-base font-semibold text-white shadow-lg">The printer is taking a short break. Back in a minute!</p>
    </div>
  );
}
