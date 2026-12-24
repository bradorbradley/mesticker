"use client";

import { useEffect, useState } from "react";
import { Camera, LoaderCircle } from "lucide-react";
import { makeHref, type Look } from "@/lib/looks";
import { keepSnap, shrinkPhoto } from "@/lib/snap";
import { cn } from "@/lib/utils";

/**
 * One tap from a style to their photo in it: opens the phone's camera (selfie), or the photo picker,
 * then carries on at /make in that look.
 */
export default function SnapButton({ look, selfie = false, disabled, onBlocked, className, children }: { look: Look | null; selfie?: boolean; disabled?: boolean; onBlocked?: () => void; className?: string; children: React.ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // came back with the browser's back button: ready to go again
  useEffect(() => {
    const on = () => setBusy(false);
    window.addEventListener("pageshow", on);
    return () => window.removeEventListener("pageshow", on);
  }, []);
  const go = async (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    setBusy(true);
    try {
      keepSnap(await shrinkPhoto(f));
      window.location.href = makeHref(look);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <>
      <label className={cn("ms-btn w-full", busy && "pointer-events-none opacity-70", className)} onClick={(e) => { if (disabled) { e.preventDefault(); onBlocked?.(); } }}>
        {busy ? <LoaderCircle size={21} className="animate-spin" /> : <Camera size={21} />} {children}
        <input type="file" accept="image/*" {...(selfie ? { capture: "user" as const } : {})} className="sr-only" disabled={busy} onChange={(e) => { void go(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {err && <p className="ms-oops mt-3">{err}</p>}
    </>
  );
}
