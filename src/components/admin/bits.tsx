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

/** The demo page answers from sample data instead of the server. */
let stand: ((url: string, body?: unknown) => Promise<unknown>) | null = null;
export const answerWith = (f: typeof stand) => void (stand = f);

export async function call<T>(url: string, body?: unknown): Promise<T> {
  if (stand) return (await stand(url, body)) as T;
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

/** Another site, in a new tab. */
export const Out = ({ look = "row", className, children, ...p }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { look?: keyof typeof LOOKS }) => (
  <a target="_blank" rel="noreferrer" {...p} className={cn("relative inline-flex items-center justify-center gap-2 text-center", LOOKS[look], className)}>{children}</a>
);

/** A short row of choices, one on. */
export function Choice<T extends string>({ all, on, pick, label, className }: { all: { id: T; name: string; n?: number }[]; on: T; pick: (id: T) => void; label: string; className?: string }) {
  return (
    <div className={cn("flex rounded-full bg-[color:var(--paper)] p-1 [box-shadow:var(--shadow-pill)] lg:max-w-md", className)} role="group" aria-label={label}>
      {all.map((x) => (
        <button key={x.id} onClick={() => pick(x.id)} aria-pressed={on === x.id} className={cn("flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-1 text-[15px] font-extrabold", on === x.id ? "bg-[color:var(--ink)] text-[color:var(--paper)]" : "text-[color:var(--ink-soft)]")}>
          {x.name}
          {!!x.n && <span className="text-[13px] font-bold opacity-80">{x.n}</span>}
        </button>
      ))}
    </div>
  );
}

export const Loading = ({ className = "h-72" }: { className?: string }) => <div className={cn("animate-pulse rounded-3xl bg-[color:var(--blush)]", className)} aria-label="Loading" />;
export const Sorry = ({ children }: { children: React.ReactNode }) => <p role="alert" className="mb-4 rounded-2xl bg-[color:var(--paper)] px-4 py-3 text-[15px] font-bold text-[color:var(--status-problem)] [box-shadow:var(--shadow-card)]">{children}</p>;
export const Big = ({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) => (
  <div className="mb-4 flex min-h-11 items-center justify-between gap-3 px-1">
    <h1 className="font-display text-[32px] font-extrabold leading-none">{children}</h1>
    {right}
  </div>
);
/** "Dec 24", with the year when it isn't this one. */
export const day = (iso: string, now = Date.now()) => {
  const d = /^\d{4}-\d\d-\d\d$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date(iso);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }) });
};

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
