"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, LoaderCircle } from "lucide-react";
import GoogleButton from "@/components/google-button";
import { Wordmark } from "@/components/brand";

/** phone logins (texted code) switch on with texting; until then it's email (a link to their page) */
const PHONE = process.env.NEXT_PUBLIC_PHONE_ACCOUNTS === "1";

export default function FindMine({ emailReady = false, problem = null }: { emailReady?: boolean; problem?: "google" | "expired" | null }) {
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const post = async (url: string, body: unknown) => {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Something went wrong");
    return j;
  };
  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (!PHONE) {
        await post("/api/me/email-login", { email });
        setSent(true);
      } else {
        const j = await post("/api/me/login", code === null ? { phone } : { phone, code });
        if (code === null) setCode("");
        else window.location.href = j.url;
      }
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const field = "ms-input";
  return (
    <main className="mx-auto flex min-h-[100svh] max-w-md flex-col px-5 pt-4 text-ink">
      <Link href="/" className="ms-focus -ml-1 self-start"><Wordmark /></Link>
      <h1 className="mt-6 font-display text-[32px] font-extrabold leading-[1.05]">Log in to your stickers</h1>
      <p className="mt-1 text-[16px] leading-snug text-ink-soft">Use the email you gave us at a party or when you made your stickers.</p>
      {problem && !sent && (
        <p role="alert" className="ms-oops mt-3">
          {problem === "expired" ? "That link has expired. Log in again and you're back." : "Google didn't finish logging you in. Try again, or get a link by email below."}
        </p>
      )}
      <GoogleButton className="mt-4" />
      <div className="my-5 flex items-center gap-3 text-[13px] font-semibold text-ink-soft"><span className="h-px flex-1 bg-hairline" /> or <span className="h-px flex-1 bg-hairline" /></div>
      {!PHONE && !emailReady ? (
        <p className="ms-card p-4 text-center text-[15px] !text-ink-soft">Email login is coming soon. For now, use <b>Continue with Google</b> above.</p>
      ) : sent ? (
        <div className="ms-card mt-4 p-4">
          <p className="flex items-center gap-2 text-[17px] font-bold text-ok"><Check size={20} /> Check your inbox</p>
          <p className="mt-1 text-[15px] text-ink-soft">We just emailed {email.trim()} a link: straight to your stickers, or, if there are none under that email yet, a link to make your first ones. It can take a minute, and check your spam folder too.</p>
          <p className="mt-2 text-[14px] text-ink-soft">No stickers yet? <Link href="/make?new=1" className="font-bold text-pop">Make your first one</Link></p>
          <button onClick={() => setSent(false)} className="ms-hit mt-3 text-[14px] font-bold text-pop">Use a different email</button>
        </div>
      ) : (
        <form onSubmit={send} className="mt-2 space-y-3">
          <p className="text-[15px] text-ink-soft">
            {PHONE ? (code === null ? "Enter the phone number you saved your stickers with. We'll text you a code." : "Enter the code we just texted you.") : "Enter the email you gave us at a party or when you made your stickers. We'll email you a link to them."}
          </p>
          {!PHONE ? (
            <input className={field} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" placeholder="you@email.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email" />
          ) : code === null ? (
            <input className={field} type="tel" inputMode="tel" autoComplete="tel" placeholder="(555) 123-4567" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="Phone number" />
          ) : (
            <input className={field} inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} aria-label="Code" />
          )}
          {err && <p className="ms-oops">{err}</p>}
          <button disabled={busy || (!PHONE ? !email.trim() : code === null ? !phone.trim() : code.replace(/\D/g, "").length < 6)} className="ms-btn sm w-full">
            {busy && <LoaderCircle className="animate-spin" size={18} />} {!PHONE ? "Email me my link" : code === null ? "Text me a code" : "Open my stickers"}
          </button>
        </form>
      )}
      <Link href="/make?new=1" className="ms-hit mt-7 block text-center text-[15px] font-bold text-pop">New here? Make your sheet</Link>
    </main>
  );
}
