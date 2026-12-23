"use client";

import { useState } from "react";
import Link from "next/link";
import { Gift, LoaderCircle, Mail } from "lucide-react";
import SmartImage from "@/components/smart-image";
import { cn } from "@/lib/utils";

const FREDOKA = "font-['Fredoka',system-ui]";

/** The landing for a sheet someone sent you: see it, claim it with your first name + email. */
export default function ClaimSheet(p: { code: string; from: string | null; name: string; hero: string | null; sheetUrl: string; claimed: boolean }) {
  const [name, setName] = useState(p.name);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<"form" | "existing" | "emailed" | "taken">(p.claimed ? "taken" : "form");

  const claim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/share/claim", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: p.code, name, email }) });
      const j = (await r.json().catch(() => ({}))) as { url?: string; existing?: boolean; emailed?: boolean; taken?: boolean; error?: string };
      if (j.url) {
        window.location.href = j.url;
        return;
      }
      if (j.taken) setState("taken");
      else if (j.existing) setState(j.emailed ? "emailed" : "existing");
      else setError(j.error ?? "Something went wrong, try again");
    } catch {
      setError("Couldn't reach us, check your connection");
    }
    setBusy(false);
  };

  return (
    <main className="mx-auto min-h-[100dvh] max-w-md bg-[#FFF8F0] px-4 pb-10 pt-5 text-[#1E1B2E]">
      <Link href="/" className={cn(FREDOKA, "text-[22px] font-bold text-[#C2185B]")}>mesticker</Link>
      <p className="mt-4 flex items-center gap-1.5 text-[14px] font-semibold text-[#6B6580]">
        <Gift size={16} className="text-[#C2185B]" /> {p.from ? `${p.from} made this for you` : "Someone made this for you"}
      </p>
      <h1 className={cn(FREDOKA, "mt-1 text-[30px] font-bold leading-tight")}>{p.name}, you&apos;re a sticker sheet! 🎉</h1>
      <div className="relative mt-4">
        <SmartImage src={p.sheetUrl} w={800} alt={`${p.name}'s sticker sheet`} className="mx-auto aspect-[1170/2010] h-[56dvh] max-w-full overflow-hidden rounded-2xl bg-white shadow-lg ring-1 ring-black/5" />
        {p.hero && <span className="absolute -bottom-4 -left-1 block w-[34%] -rotate-6 drop-shadow-xl"><SmartImage src={p.hero} w={480} className="aspect-square w-full" /></span>}
      </div>

      {state === "form" && (
        <form onSubmit={claim} className="mt-8 space-y-2.5 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5">
          <p className="text-[15px] font-bold">Make it yours</p>
          <p className="text-[13px] text-[#6B6580]">It goes on your own page: change anything, make more of yourself in other styles, and we&apos;ll print and mail the sheets.</p>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} autoComplete="given-name" placeholder="First name" aria-label="First name" className="h-12 w-full rounded-xl border-2 border-[#E2DCEB] bg-white px-3 text-[16px] outline-none focus:border-[#C2185B]" />
          <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" inputMode="email" autoComplete="email" placeholder="Email" aria-label="Email" className="h-12 w-full rounded-xl border-2 border-[#E2DCEB] bg-white px-3 text-[16px] outline-none focus:border-[#C2185B]" />
          <button disabled={busy || !name.trim() || !email.trim()} className="flex h-13 w-full items-center justify-center gap-2 rounded-2xl bg-[#C2185B] py-3.5 text-[17px] font-bold text-white disabled:opacity-50">
            {busy ? <LoaderCircle size={20} className="animate-spin" /> : "See my stickers ✨"}
          </button>
          {error && <p className="rounded-xl bg-[#FDE8EF] px-3 py-2 text-center text-[13px] font-semibold text-[#A3124B]">{error}</p>}
          <p className="text-center text-[11px] text-[#9C99A6]">Your email is your account. We only use it for your stickers.</p>
        </form>
      )}
      {(state === "existing" || state === "emailed") && (
        <div className="mt-8 rounded-3xl bg-white p-4 text-center shadow-sm ring-1 ring-black/5">
          <Mail size={28} className="mx-auto text-[#C2185B]" />
          <p className="mt-2 text-[16px] font-bold">It&apos;s on your page now</p>
          <p className="mt-1 text-[14px] text-[#6B6580]">{state === "emailed" ? "You already have a MeSticker page, so we added it there and emailed you the link. Open it from your inbox." : "You already have a MeSticker page, so we added it there."}</p>
          <Link href="/mine" className="mt-3 inline-block rounded-full bg-[#1E1B2E] px-5 py-3 text-[15px] font-bold text-white">Log in to my stickers</Link>
        </div>
      )}
      {state === "taken" && (
        <div className="mt-8 rounded-3xl bg-white p-4 text-center shadow-sm ring-1 ring-black/5">
          <p className="text-[16px] font-bold">This sheet has already been claimed</p>
          <p className="mt-1 text-[14px] text-[#6B6580]">If that was you, log in to see it on your page.</p>
          <Link href="/mine" className="mt-3 inline-block rounded-full bg-[#1E1B2E] px-5 py-3 text-[15px] font-bold text-white">Log in to my stickers</Link>
          <Link href="/make" className="mt-2 block text-[14px] font-bold text-[#C2185B] underline">Or make your own sheet</Link>
        </div>
      )}
    </main>
  );
}
