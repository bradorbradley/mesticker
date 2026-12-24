"use client";

import Link from "next/link";
import { useState } from "react";
import { post } from "@/lib/net";
import { Camera, ImagePlus, LoaderCircle } from "lucide-react";
import { Wordmark } from "@/components/brand";

function shrink(file: File, max = 1280): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(new Error("Couldn't read that photo"));
    fr.onload = () => {
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * s);
        c.height = Math.round(img.height * s);
        c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/jpeg", 0.88));
      };
      img.onerror = () => reject(new Error("Couldn't read that photo, try a JPG or PNG"));
      img.src = String(fr.result);
    };
    fr.readAsDataURL(file);
  });
}

/** Snap or upload: no choices to make, our look is picked for you. */
export default function MakeStart() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const go = async (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    setBusy(true);
    try {
      const photo = await shrink(f);
      setPreview(photo);
      const j = await post<{ k: string }>("/api/make", { photo }, { tries: 5, timeoutMs: 60_000 });
      window.location.href = `/me/${j.k}`;
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
      setPreview(null);
    }
  };
  return (
    <main className="mx-auto flex h-[100svh] max-w-md flex-col px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-4 text-ink">
      <Link href="/" className="ms-focus -ml-1 self-start"><Wordmark /></Link>
      <h1 className="mt-3 font-display text-[36px] font-extrabold leading-none tracking-[-0.4px]">Turn yourself into a cartoon sticker</h1>
      <p className="mt-2 text-[16px] font-medium leading-snug text-ink-soft">Snap a selfie and watch 12 stickers of you appear. We print the sheet and mail it to you.</p>
      <div className="relative mt-4 flex max-h-[360px] min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[24px] bg-sky-brand p-4 shadow-card">
        {preview ? (
          <img src={preview} alt="" className="absolute inset-0 h-full w-full object-cover opacity-80" />
        ) : (
          <div className="flex h-full max-h-[300px] w-full items-center justify-center gap-2">
            <img src="/presets/hero-before.jpg" alt="A selfie" className="aspect-square w-[34%] -rotate-3 rounded-2xl object-cover shadow-md ring-4 ring-white" />
            <span className="text-2xl font-bold text-ink" aria-hidden="true">→</span>
            <div className="relative h-full w-[56%]">
              {([["suit", "-rotate-[9deg] left-0"], ["toon", "rotate-[9deg] right-0"], ["hat", "left-1/2 -translate-x-1/2"]] as const).map(([id, at]) => (
                <img key={id} src={`/home/sheet-${id}.webp`} alt="" className={`absolute top-1/2 max-h-full w-[68%] -translate-y-1/2 rounded-[8px] object-contain shadow-lift ${at}`} />
              ))}
            </div>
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
