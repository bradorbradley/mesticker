"use client";

import { useState } from "react";
import { CONSENT_TEXT } from "@/lib/consent-text";
import type { PartyEvent } from "@/lib/party-events";
import { u } from "./units";
import { cn } from "@/lib/utils";
import { primeMusic } from "./event-booth";

/**
 * Event sign-up (before printing, or on a guest's phone after a QR scan): email (stickers are
 * emailed), name, and two choices, ticked by default and easy to untick: posting their photos and
 * stickers, and marketing emails. Continuing = agreeing to the terms (the line under the button).
 */
export default function GuestSignup({
  event,
  onDone,
  onCancel,
  cta = "Next: take my photo 📸",
  initial,
}: {
  /** what they typed before (coming back to fix a typo) */
  initial?: { name?: string; email?: string };
  cta?: string;
  event: PartyEvent;
  onDone: (g: SavedGuest) => void;
  onCancel: () => void;
}) {
  return (
    <div className="absolute inset-0 z-50 overflow-y-auto bg-[var(--cream,#fffaf3)]">
      <div className="mx-auto flex w-full max-w-md flex-col short:max-w-3xl short:!gap-2 short:!px-4 short:!py-2" style={{ gap: u(1.6), padding: `${u(2.5)} ${u(2)} ${u(4)}` }}>
        <div className="text-center">
          <div className="short:hidden" style={{ fontSize: `max(40px, ${u(5)})` }}>{event.look?.emoji ?? "🎄"}</div>
          <h1 className="font-fun font-bold short:!text-[22px]" style={{ fontSize: `max(28px, ${u(3.4)})`, lineHeight: 1.1 }}>
            {event.name}
          </h1>
          <p className="t-body short:!mt-0 short:text-[12px]" style={{ marginTop: u(0.6) }}>
            First, who are these stickers for? Your name goes on a few of them.
          </p>
        </div>
        <GuestForm event={event} cta={cta} onDone={onDone} initial={initial} />
        <button type="button" className="t-body underline" onClick={onCancel}>
          Back
        </button>
      </div>
    </div>
  );
}

/**
 * The sign-up fields on their own (email, name, the two pre-ticked choices, the terms line), so they
 * can sit right on the reveal screen: one tap prints. The submit tap also unlocks the story's music.
 */
export function GuestForm({
  event,
  cta,
  onDone,
  compact = false,
  namePlaceholder = "First name",
  submitRef,
  initial,
}: {
  initial?: { name?: string; email?: string };
  event: PartyEvent;
  cta: string;
  onDone: (g: SavedGuest) => void;
  compact?: boolean;
  namePlaceholder?: string;
  /** no button of its own: the page submits it (e.g. the camera's "Use this!") and gets the guest, or null if it isn't filled in */
  submitRef?: React.MutableRefObject<(() => Promise<SavedGuest | null>) | null>;
}) {
  const [email, setEmail] = useState(initial?.email ?? "");
  const [name, setName] = useState(initial?.name ?? "");
  const [media, setMedia] = useState(true);
  const [marketing, setMarketing] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // the name goes on the stickers; the email is optional (it's how we send them)
  const emailOk = !email.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
  const valid = !!name.trim() && emailOk;

  async function submit(e?: React.FormEvent): Promise<SavedGuest | null> {
    e?.preventDefault();
    if (busy) return null;
    if (!valid) {
      setError(name.trim() ? "That email doesn't look right" : "Add your name first 👆");
      return null;
    }
    primeMusic(event.look?.music); // this tap lets the welcome video play its music
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/events/guest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event: event.slug, email: email.trim() || null, name: name.trim() || null, terms: true, media, marketing }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Couldn't save");
      const g = { id: d.guestId, token: d.token, email: email.trim(), name: name.trim() };
      onDone(g);
      return g;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save, try again");
      setBusy(false);
      return null;
    }
  }
  if (submitRef) submitRef.current = () => submit();

  const box = "mt-0.5 h-5 w-5 shrink-0 accent-[var(--purple,#7c5cfc)]";
  const input = cn(
    "w-full rounded-2xl border-2 border-[var(--line,#e6e0f5)] bg-white px-4 outline-none focus:border-[var(--purple,#7c5cfc)]",
    compact ? "py-2.5 text-base" : "py-3 text-lg"
  );
  return (
    <form onSubmit={submit} className="flex w-full flex-col" style={{ gap: compact ? u(0.9) : u(1.4) }}>
      <div className={cn("grid gap-2", compact ? "grid-cols-2 short:grid-cols-2" : "grid-cols-1 short:grid-cols-2")}>
        <input type="text" autoComplete="given-name" required value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={namePlaceholder} aria-label="Name" className={input} />
        <input type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email (optional)" aria-label="Email" className={input} />
      </div>
      <div className={cn("flex flex-col rounded-2xl bg-white/80 text-left text-[13px] leading-snug", !submitRef && "short:flex-row short:gap-3", "short:!px-3 short:!py-1.5 short:text-[11px] short:leading-tight")} style={{ gap: u(0.7), padding: compact ? "8px 12px" : 14 }}>
        <label className="flex items-start gap-2.5">
          <input type="checkbox" className={box} checked={media} onChange={(e) => setMedia(e.target.checked)} />
          <span>{CONSENT_TEXT.media}</span>
        </label>
        <label className="flex items-start gap-2.5">
          <input type="checkbox" className={box} checked={marketing} onChange={(e) => setMarketing(e.target.checked)} />
          <span>{CONSENT_TEXT.marketing}</span>
        </label>
      </div>
      {error && <p className="text-center font-semibold text-[var(--pink,#e5487a)]">{error}</p>}
      {!submitRef && (
        <button type="submit" className={cn("btn btn-lg btn-main justify-center", "short:!py-2.5")} disabled={!valid || busy}>
          {busy ? "One sec…" : cta}
        </button>
      )}
      <p className="t-body text-center short:!text-[10px] short:!leading-tight" style={{ fontSize: `max(10px, ${u(0.95)})`, lineHeight: 1.3 }}>
        By continuing you agree to our{" "}
        <a href="/terms" target="_blank" className="underline">Terms</a> and{" "}
        <a href="/privacy" target="_blank" className="underline">Privacy Policy</a> and confirm you&apos;re 18+ (or a parent or guardian of everyone in the photo).
      </p>
    </form>
  );
}

export type SavedGuest = { id: string; token: string; email: string; name?: string };

/** The guest signed up on this phone before (their own phone, after a QR scan). */
export function loadSavedGuest(slug: string): SavedGuest | null {
  try {
    const g = JSON.parse(localStorage.getItem(`mesticker-guest-${slug}`) || "null");
    return g?.id && g?.token ? g : null;
  } catch {
    return null;
  }
}

export function saveGuest(slug: string, g: SavedGuest) {
  try {
    localStorage.setItem(`mesticker-guest-${slug}`, JSON.stringify(g));
  } catch {}
}

/** Claim an order for a signed-up guest (retries while the booth is still saving it). */
export async function claimOrder(orderId: string, g: SavedGuest): Promise<boolean> {
  for (let i = 0; i < 20; i++) {
    const r = await fetch("/api/events/claim", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId, guestId: g.id, token: g.token }) }).catch(() => null);
    if (r?.ok) return true;
    if (r && r.status !== 404) return false;
    await new Promise((res) => setTimeout(res, 3000));
  }
  return false;
}
