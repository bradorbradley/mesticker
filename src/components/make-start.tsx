"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { post } from "@/lib/net";
import { lookQuery, type Look } from "@/lib/looks";
import { track } from "@/lib/track";
import { shrinkPhoto, takeSnap } from "@/lib/snap";
import { Camera, ImagePlus, LoaderCircle } from "lucide-react";
import { Wordmark } from "@/components/brand";

/** Snap or upload: our look is picked for you, or the one they tapped on the home page. */
export default function MakeStart({ look = null }: { look?: Look | null }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const go = async (f: File | string | undefined) => {
    if (!f) return;
    setErr(null);
    setBusy(true);
    try {
      const photo = typeof f === "string" ? f : await shrinkPhoto(f);
      setPreview(photo);
      const j = await post<{ k: string }>("/api/make", { photo }, { tries: 5, timeoutMs: 60_000 });
      track("photo_added", {}, true);
      window.location.href = `/me/${j.k}${look ? `?${lookQuery(look)}` : ""}`;
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
      setPreview(null);
    }
  };
  // already snapped on the home page: straight on
  const once = useRef(false);
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const snap = takeSnap();
    if (snap) void goRef.current(snap);
  }, []);
  return (
    <main className="mx-auto flex h-[100svh] max-w-md flex-col px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-4 text-ink">
      <Link href="/" className="ms-focus -ml-1 self-start"><Wordmark /></Link>
      <h1 className="mt-3 font-display text-[36px] font-extrabold leading-none tracking-[-0.4px]">{look && look.id !== "mine" ? `Your turn: ${look.name}` : look ? "Your style, your face" : "Turn yourself into a cartoon sticker"}</h1>
      <p className="mt-2 text-[16px] font-medium leading-snug text-ink-soft">{look?.id === "mine" ? <>&ldquo;{look.idea}&rdquo; Add your photo and watch 12 stickers appear.</> : "Add your photo and watch 12 stickers appear. Order the sheet if you love it."}</p>
      <div className="relative mt-4 flex max-h-[360px] min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[24px] bg-sky-brand p-4 shadow-card">
        {preview ? (
          <img src={preview} alt="" className="absolute inset-0 h-full w-full object-cover opacity-80" />
        ) : (
          <div className="flex h-full max-h-[300px] w-full items-center justify-center gap-2">
            <img src="/presets/hero-before.jpg" alt="A selfie" className="aspect-square w-[34%] -rotate-3 rounded-2xl object-cover shadow-md ring-4 ring-white" />
            <span className="text-2xl font-bold text-ink" aria-hidden="true">→</span>
            {look?.img ? <img src={look.img} alt={look.name} className="max-h-full w-[52%] rounded-[12px] object-contain" /> : <div className="relative h-full w-[56%]">
              {([["suit", "-rotate-[9deg] left-0"], ["toon", "rotate-[9deg] right-0"], ["hat", "left-1/2 -translate-x-1/2"]] as const).map(([id, at]) => (
                <img key={id} src={`/home/sheet-${id}.webp`} alt="" className={`absolute top-1/2 max-h-full w-[68%] -translate-y-1/2 rounded-[8px] object-contain shadow-lift ${at}`} />
              ))}
            </div>}
          </div>
        )}
        {busy && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/70 font-display text-[18px] font-extrabold">
            <LoaderCircle className="animate-spin text-ink" size={36} /> Getting your photo ready…
          </div>
        )}
      </div>
      {err && <p className="ms-oops mt-3">{err}</p>}
      <label className={`ms-btn mt-4 w-full shrink-0 ${busy ? "pointer-events-none opacity-60" : ""}`}>
        <Camera size={21} /> Take a selfie
        <input type="file" accept="image/*" capture="user" className="sr-only" disabled={busy} onChange={(e) => go(e.target.files?.[0])} />
      </label>
      <label className={`ms-btn2 mt-4 !min-h-[52px] w-full shrink-0 ${busy ? "pointer-events-none opacity-60" : ""}`}>
        <ImagePlus size={19} /> Upload a photo
        <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => go(e.target.files?.[0])} />
      </label>
      <p className="mt-3 text-center text-[14px] text-ink-soft">
        Made stickers before? <Link href="/mine" className="ms-hit inline-block font-bold text-pop">Log in</Link>
      </p>
    </main>
  );
}
