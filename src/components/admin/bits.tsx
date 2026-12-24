"use client";

import { useEffect, useRef } from "react";
import { Check, CircleAlert, Clock, ImageIcon, Loader2, X } from "lucide-react";
import SmartImage from "@/components/smart-image";
import { cn } from "@/lib/utils";

/** The small shared pieces of /admin. */

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", cents % 100 ? { minimumFractionDigits: 2 } : {})}`;
export const minutes = (s: number) => (s < 60 ? "under a minute" : s < 5400 ? `${Math.round(s / 60)} min` : s < 129600 ? `${Math.round(s / 3600)} hr` : `${Math.round(s / 86400)} days`);
export const ago = (iso: string, now: number) => {
  const s = (now - Date.parse(iso)) / 1000;
  return s < 60 ? "just now" : `${minutes(s)} ago`;
};
export const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

export async function call<T>(url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store", ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
  } catch {
    throw new Error("No connection. Try again in a moment.");
  }
  // signed out meanwhile: the page itself shows the login
  if (res.status === 401) location.reload();
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "That didn't work. Try again.");
  return data as T;
}

/** One "main" per screen, everything else is quieter (brand kit). "row" is the small one inside a list. */
const LOOKS = { main: "ms-btn px-5", second: "ms-btn2 px-5", stop: "ms-btn2 ms-stop px-5", row: "ms-pill px-4" };
export function Button({ look = "main", busy, className, children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { look?: keyof typeof LOOKS; busy?: boolean }) {
  return (
    <button {...p} disabled={p.disabled || busy} aria-busy={busy || undefined} className={cn("relative flex items-center justify-center gap-2 transition-transform duration-100", LOOKS[look], className)}>
      {busy ? <Loader2 size={18} className="animate-spin" aria-label="Working" /> : children}
    </button>
  );
}

const MARKS = { ok: Check, wait: Clock, problem: CircleAlert };
/** A status is always an icon and a word, never colour alone. */
export function Badge({ is, children }: { is: keyof typeof MARKS; children: React.ReactNode }) {
  const Icon = MARKS[is];
  return <span className={cn("ms-badge", is)}><Icon size={14} strokeWidth={2.6} aria-hidden="true" />{children}</span>;
}

export const Card = ({ className, ...p }: React.HTMLAttributes<HTMLElement>) => <section {...p} className={cn("rounded-3xl bg-[color:var(--paper)] p-5 [box-shadow:var(--shadow-card)]", className)} />;
export const Title = ({ children, n }: { children: React.ReactNode; n?: number }) => (
  <h2 className="mb-2.5 flex items-baseline gap-2 px-1 font-display text-[19px] font-extrabold">
    {children}
    {n != null && <span className="text-[15px] font-medium text-[color:var(--ink-soft)]">{n}</span>}
  </h2>
);

export const Pic = ({ src, className, w = 320 }: { src: string | null; className?: string; w?: 320 | 480 | 800 }) =>
  src ? <SmartImage src={src} w={w} className={cn("shrink-0 overflow-hidden rounded-xl bg-[color:var(--liner)]", className)} /> : <span className={cn("flex shrink-0 items-center justify-center rounded-xl bg-[color:var(--liner)] text-[color:var(--cut-line)]", className)}><ImageIcon size={20} /></span>;

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={cn("relative h-8 w-[52px] shrink-0 rounded-full transition-colors", on ? "bg-[color:var(--status-ok)]" : "bg-[color:var(--cut-line)]")}>
      <span className={cn("absolute left-1 top-1 h-6 w-6 rounded-full bg-[color:var(--paper)] shadow transition-transform", on && "translate-x-5")} />
    </button>
  );
}

/** Slides up from the bottom on a phone, sits in the middle on a laptop. */
export function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = box.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={box}
      aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="ph-no-capture mx-auto mb-0 mt-auto max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-[color:var(--paper)] p-0 font-body text-[color:var(--ink)] shadow-2xl backdrop:bg-[#3a0a1e]/45 sm:mb-auto sm:rounded-3xl"
    >
      <div className="p-5 pb-[max(20px,env(safe-area-inset-bottom))]">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="pt-1 font-display text-[23px] font-extrabold leading-tight">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[color:var(--liner)]"><X size={19} /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
