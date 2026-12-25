"use client";

import { useState } from "react";
import { Mail, MessageSquare, Phone } from "lucide-react";
import type { EventInquiry } from "@/lib/event-inquiries";
import { ago, Badge, Button, Card, Panel } from "./bits";

export interface Requests { requests: EventInquiry[] }
export const isOpen = (r: EventInquiry) => (r.stage ?? "new") === "new";

/** The form sends 2027-01-06; anything else is shown as they typed it. */
const day = (d: string | null) =>
  !d ? "No date yet" : /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : d;
const hours = (h: string | null) => h && (/[a-z]/i.test(h) ? h : `${h} hours`);
const mailto = (r: EventInquiry) => {
  const about = [r.eventType && `for your ${r.eventType.toLowerCase()}`, r.eventDate && `on ${day(r.eventDate)}`, r.location && `in ${r.location}`].filter(Boolean).join(" ");
  return `mailto:${encodeURIComponent(r.email)}?subject=${encodeURIComponent("MeSticker at your event")}&body=${encodeURIComponent(`Hi ${r.name.trim().split(/\s+/)[0]},\n\nThanks for asking about MeSticker${about ? ` ${about}` : ""}!\n\n`)}`;
};

/** Everyone who asked to book the booth on the events page, newest first. */
export default function Events({ data, error, now, mark }: { data: Requests | null; error: string | null; now: number; mark: (id: string, answered: boolean) => Promise<boolean> }) {
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const r = data?.requests.find((x) => x.id === open);
  const facts = r ? ([["Event", r.eventType], ["Date", day(r.eventDate)], ["Where", r.location], ["Guests", r.guests], ["Hours", hours(r.hours)], ["Email", r.email], ["Phone", r.phone]] as const).filter(([, v]) => v) : [];
  return (
    <>
      <h1 className="mb-5 px-1 font-display text-[32px] font-extrabold leading-none">Booking requests</h1>
      {error && <Card className="mb-4 text-[17px]">{error}</Card>}
      {!data ? !error && <div className="h-72 animate-pulse rounded-3xl bg-[color:var(--blush)]" aria-label="Loading" />
        : !data.requests.length ? <Card className="text-[17px]">Nobody has asked yet. Requests from your events page land here.</Card>
        : (
          <Card className="p-2 lg:max-w-2xl">
            {data.requests.map((x) => (
              <button key={x.id} onClick={() => setOpen(x.id)} className="flex w-full items-start gap-3 rounded-[20px] p-3 text-left transition hover:bg-[color:var(--liner)]">
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-[17px] font-extrabold">{x.name}</b>
                  <span className="block text-[15px] font-bold leading-snug">{day(x.eventDate)}</span>
                  <span className="block truncate text-[15px] leading-snug text-[color:var(--ink-soft)]">{[x.eventType, x.location, x.guests && `${x.guests} guests`].filter(Boolean).join(" · ") || "No details yet"}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1 text-[14px] text-[color:var(--ink-soft)]">
                  <Badge is={isOpen(x) ? "problem" : "ok"}>{isOpen(x) ? "Reply" : "Answered"}</Badge>
                  {ago(x.createdAt, now)}
                </span>
              </button>
            ))}
          </Card>
        )}
      {r && (
        <Panel title={r.name} onClose={() => setOpen(null)}>
          <p className="flex items-center gap-2.5 text-[15px] text-[color:var(--ink-soft)]"><Badge is={isOpen(r) ? "problem" : "ok"}>{isOpen(r) ? "Reply" : "Answered"}</Badge> Asked {ago(r.createdAt, now)}</p>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[17px] leading-snug">
            {facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-[color:var(--ink-soft)]">{k}</dt><dd className="min-w-0 select-text break-words font-bold">{v}</dd></div>)}
          </dl>
          {r.message && <p className="mt-4 whitespace-pre-line break-words rounded-2xl bg-[color:var(--liner)] p-4 text-[16px] leading-snug">{r.message}</p>}
          <div className="mt-5 grid gap-2.5">
            <a href={mailto(r)} className={`${isOpen(r) ? "ms-btn" : "ms-btn2"} relative flex items-center justify-center gap-2 px-5`}><Mail size={19} /> Reply by email</a>
            {r.phone && (
              <div className="grid grid-cols-2 gap-2.5">
                <a href={`tel:${r.phone.replace(/[^\d+]/g, "")}`} className="ms-btn2 flex items-center justify-center gap-2"><Phone size={18} /> Call</a>
                <a href={`sms:${r.phone.replace(/[^\d+]/g, "")}`} className="ms-btn2 flex items-center justify-center gap-2"><MessageSquare size={18} /> Text</a>
              </div>
            )}
            <Button look="second" busy={busy} onClick={async () => { setBusy(true); const ok = await mark(r.id, isOpen(r)); setBusy(false); if (ok && isOpen(r)) setOpen(null); }}>{isOpen(r) ? "Mark as answered" : "Not answered after all"}</Button>
          </div>
        </Panel>
      )}
    </>
  );
}
