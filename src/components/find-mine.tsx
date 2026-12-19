"use client";

import Link from "next/link";
import { useState } from "react";
import { LoaderCircle } from "lucide-react";

export default function FindMine() {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/me/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(code === null ? { phone } : { phone, code }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Something went wrong");
      if (code === null) setCode("");
      else window.location.href = j.url;
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const field = "h-12 w-full rounded-xl border-2 border-[#E2DCEB] bg-white px-3 text-[17px] outline-none focus:border-[#C2185B]";
  return (
    <main className="mx-auto flex min-h-[100svh] max-w-md flex-col bg-[#FFF7EC] px-5 pt-4 text-[#1E1B2E]">
      <Link href="/" className="font-['Fredoka',system-ui] text-[22px] font-bold text-[#C2185B]">mesticker</Link>
      <h1 className="mt-6 font-['Fredoka',system-ui] text-[30px] font-semibold">Find my stickers</h1>
      <p className="mt-1 text-[15px] text-[#4A4560]">{code === null ? "Enter the phone number you saved your stickers with. We'll text you a code." : "Enter the code we just texted you."}</p>
      <div className="mt-5 space-y-3">
        {code === null ? (
          <input className={field} type="tel" inputMode="tel" autoComplete="tel" placeholder="(555) 123-4567" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="Phone number" />
        ) : (
          <input className={field} inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} aria-label="Code" />
        )}
        {err && <p className="text-[14px] font-semibold text-[#A3124B]">{err}</p>}
        <button onClick={send} disabled={busy || (code === null ? !phone.trim() : code.replace(/\D/g, "").length < 6)} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#C2185B] text-[17px] font-bold text-white disabled:opacity-60">
          {busy && <LoaderCircle className="animate-spin" size={18} />} {code === null ? "Text me a code" : "Open my stickers"}
        </button>
        <Link href="/make" className="block text-center text-[14px] font-bold text-[#C2185B]">New here? Make your sheet</Link>
      </div>
    </main>
  );
}
