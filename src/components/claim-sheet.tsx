"use client";

import { useState } from "react";
import Link from "next/link";
import { Gift, LoaderCircle, Mail } from "lucide-react";
import SmartImage from "@/components/smart-image";
import { Wordmark } from "@/components/brand";
import { cn } from "@/lib/utils";

const DISPLAY = "font-display font-extrabold";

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
    <main className="mx-auto min-h-[100dvh] max-w-md px-4 pb-10 pt-4 text-ink">
      <Link href="/" className="ms-focus -ml-1 inline-block"><Wordmark /></Link>
      <p className="mt-3 flex items-center gap-1.5 text-[15px] font-semibold text-ink-soft">
        <Gift size={17} className="text-ink" /> {p.from ? `${p.from} made this for you` : "Someone made this for you"}
      </p>
      <h1 className={cn(DISPLAY, "mt-1 text-[32px] leading-[1.05]")}>{p.name}, you&apos;re a sticker sheet!</h1>
      <div className="relative mt-4">
        <SmartImage src={p.sheetUrl} w={800} alt={`${p.name}'s sticker sheet`} className="mx-auto aspect-[1170/2010] h-[56dvh] max-w-full overflow-hidden rounded-2xl bg-white shadow-lift" />
        {p.hero && <span className="absolute -bottom-4 -left-1 block w-[34%] -rotate-6 drop-shadow-xl"><SmartImage src={p.hero} w={480} className="aspect-square w-full" /></span>}
      </div>

      {state === "form" && (
        <form onSubmit={claim} className="ms-card mt-8 space-y-3 p-4">
          <p className="font-display text-[21px] font-extrabold leading-tight">Make it yours</p>
          <p className="!mt-1 text-[14px] leading-snug text-ink-soft">It goes on your own page: change anything, make more of yourself in other styles, and we&apos;ll print and mail the sheets.</p>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} autoComplete="given-name" placeholder="First name" aria-label="First name" className="ms-input" />
          <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" inputMode="email" autoComplete="email" placeholder="Email" aria-label="Email" className="ms-input" />
          <button disabled={busy || !name.trim() || !email.trim()} className="ms-btn w-full">
            {busy ? <LoaderCircle size={20} className="animate-spin" /> : "See my stickers"}
          </button>
          {error && <p className="ms-oops">{error}</p>}
          <p className="text-center text-[13px] text-ink-soft">Your email is your account. We only use it for your stickers.</p>
        </form>
      )}
      {(state === "existing" || state === "emailed") && (
        <div className="ms-card mt-8 p-5 text-center">
          <Mail size={28} className="mx-auto text-ink" />
          <p className="mt-2 font-display text-[21px] font-extrabold">It&apos;s on your page now</p>
          <p className="mt-1 text-[14px] text-ink-soft">{state === "emailed" ? "You already have a MeSticker page, so we added it there and emailed you the link. Open it from your inbox." : "You already have a MeSticker page, so we added it there."}</p>
          <Link href="/mine" className="ms-btn sm mt-4">Log in to my stickers</Link>
        </div>
      )}
      {state === "taken" && (
        <div className="ms-card mt-8 p-5 text-center">
          <p className="font-display text-[21px] font-extrabold leading-tight">This sheet has already been claimed</p>
          <p className="mt-1 text-[14px] text-ink-soft">If that was you, log in to see it on your page.</p>
          <Link href="/mine" className="ms-btn sm mt-4">Log in to my stickers</Link>
          <Link href="/make" className="ms-hit mt-6 block text-[15px] font-bold text-pop underline">Or make your own sheet</Link>
        </div>
      )}
    </main>
  );
}
