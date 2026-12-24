"use client";

import { useEffect, useRef } from "react";
import { ImageIcon, Loader2, X } from "lucide-react";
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

const LOOKS = {
  main: "bg-[#C2185B] text-white",
  dark: "bg-[#1E1B2E] text-white",
  soft: "bg-[#F4F0FA] text-[#1E1B2E]",
  danger: "bg-[#FDECEC] text-[#B3261E]",
};
export function Button({ look = "main", busy, className, children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { look?: keyof typeof LOOKS; busy?: boolean }) {
  return (
    <button {...p} disabled={p.disabled || busy} className={cn("flex h-12 items-center justify-center gap-2 rounded-full px-5 text-[16px] font-extrabold outline-none transition focus-visible:ring-4 focus-visible:ring-[#C2185B]/30 active:scale-[0.98] disabled:opacity-60", LOOKS[look], className)}>
      {busy ? <Loader2 size={18} className="animate-spin" aria-label="Working" /> : children}
    </button>
  );
}

export const Card = ({ className, ...p }: React.HTMLAttributes<HTMLElement>) => <section {...p} className={cn("rounded-[26px] bg-white p-5 shadow-[0_2px_14px_rgba(30,27,46,0.06)]", className)} />;
export const Title = ({ children, n }: { children: React.ReactNode; n?: number }) => (
  <h2 className="mb-2.5 flex items-baseline gap-2 px-1 font-display text-[19px] font-semibold">
    {children}
    {n != null && <span className="text-[15px] font-medium text-[#6B6580]">{n}</span>}
  </h2>
);

export const Pic = ({ src, className, w = 320 }: { src: string | null; className?: string; w?: 320 | 480 | 800 }) =>
  src ? <SmartImage src={src} w={w} className={cn("shrink-0 overflow-hidden rounded-xl bg-[#F8F5FC]", className)} /> : <span className={cn("flex shrink-0 items-center justify-center rounded-xl bg-[#F4F0FA] text-[#A79FBC]", className)}><ImageIcon size={20} /></span>;

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={cn("relative h-8 w-[52px] shrink-0 rounded-full outline-none transition-colors focus-visible:ring-4 focus-visible:ring-[#C2185B]/30", on ? "bg-[#2E7D4F]" : "bg-[#D5CFE0]")}>
      <span className={cn("absolute left-1 top-1 h-6 w-6 rounded-full bg-white shadow transition-transform", on && "translate-x-5")} />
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
      className="ph-no-capture mx-auto mb-0 mt-auto max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-[30px] bg-white p-0 font-body text-[#1E1B2E] shadow-2xl backdrop:bg-[#1E1B2E]/45 sm:mb-auto sm:rounded-[30px]"
    >
      <div className="p-5 pb-[max(20px,env(safe-area-inset-bottom))]">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="pt-1 font-display text-[23px] font-bold leading-tight">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F4F0FA]"><X size={19} /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
