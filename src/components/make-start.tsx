"use client";

import Link from "next/link";
import { useState } from "react";
import { Camera, ImagePlus, LoaderCircle } from "lucide-react";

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
export default function MakeStart({ signedIn }: { signedIn?: { name: string | null; email: string } | null } = {}) {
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
      const r = await fetch("/api/make", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ photo }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Something went wrong, try again");
      window.location.href = `/me/${j.k}`;
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
      setPreview(null);
    }
  };
  return (
    <main className="mx-auto flex h-[100svh] max-w-md flex-col bg-[#FFF7EC] px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-4 text-[#1E1B2E]">
      <Link href="/" className="font-['Fredoka',system-ui] text-[22px] font-bold text-[#C2185B]">mesticker</Link>
      <h1 className="mt-4 font-['Fredoka',system-ui] text-[34px] font-semibold leading-[1.05]">Turn yourself into a sticker sheet</h1>
      <p className="mt-2 text-[16px] text-[#4A4560]">Snap a selfie and watch 12 stickers of you appear. We print the sheet and mail it to you.</p>
      <div className="relative mt-4 flex max-h-[360px] min-h-0 flex-1 items-center justify-center overflow-hidden rounded-3xl bg-[#FBE3EC] p-4">
        {preview ? (
          <img src={preview} alt="" className="absolute inset-0 h-full w-full object-cover opacity-80" />
        ) : (
          <div className="flex h-full max-h-[300px] w-full items-center justify-center gap-2">
            <img src="/presets/hero-before.jpg" alt="A selfie" className="aspect-square w-[34%] -rotate-3 rounded-2xl object-cover shadow-md ring-4 ring-white" />
            <span className="text-2xl font-bold text-[#C2185B]" aria-hidden="true">→</span>
            <div className="grid w-[52%] grid-cols-2 gap-1.5">
              {["default", "retro", "comic", "chibi"].map((t, i) => (
                <img key={t} src={`/styles/${t}.webp`} alt="" className={`aspect-square w-full rounded-xl object-cover shadow-sm ring-2 ring-white ${i % 2 ? "rotate-2" : "-rotate-2"}`} />
              ))}
            </div>
          </div>
        )}
        {busy && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/50 font-bold">
            <LoaderCircle className="animate-spin text-[#C2185B]" size={36} /> Getting your photo ready…
          </div>
        )}
      </div>
      {err && <p className="mt-3 rounded-xl bg-[#FDE8EF] px-3 py-2 text-center text-[14px] font-semibold text-[#A3124B]">{err}</p>}
      <label className={`mt-4 flex h-14 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-[#C2185B] text-[18px] font-bold text-white shadow-[0_6px_16px_rgba(194,24,91,0.35)] ${busy ? "pointer-events-none opacity-60" : ""}`}>
        <Camera size={21} /> Take a selfie
        <input type="file" accept="image/*" capture="user" className="sr-only" disabled={busy} onChange={(e) => go(e.target.files?.[0])} />
      </label>
      <label className={`mt-2.5 flex h-[52px] w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-[#1E1B2E] bg-white text-[17px] font-bold ${busy ? "pointer-events-none opacity-60" : ""}`}>
        <ImagePlus size={19} /> Upload a photo
        <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => go(e.target.files?.[0])} />
      </label>
      {signedIn ? (
        <p className="mt-3 text-center text-[13px] text-[#6B6580]">
          Signed in as <b className="text-[#1E1B2E]">{signedIn.name?.split(" ")[0] || signedIn.email}</b>. No stickers on this account yet: your first selfie starts your page.
        </p>
      ) : (
        <p className="mt-3 text-center text-[13px] text-[#6B6580]">
          Made stickers before? <Link href="/mine" className="font-bold text-[#C2185B]">Log in</Link>
        </p>
      )}
    </main>
  );
}
