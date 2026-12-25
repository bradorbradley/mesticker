"use client";

import { useState } from "react";
import { CornerDownRight, Mail, MessageSquare, Phone } from "lucide-react";
import type { BookingMail } from "@/lib/booking-mail";
import { splitQuote } from "@/lib/booking-mail-rules";
import type { EventInquiry } from "@/lib/event-inquiries";
import { cn } from "@/lib/utils";
import { ago, Badge, Button, Card, Panel } from "./bits";

export interface Requests { requests: EventInquiry[]; mail: BookingMail[]; canSend: boolean }
type Change = (what: { id: string; answered: boolean } | { id: string; send: string; req: string }) => Promise<boolean>;
export const isOpen = (r: EventInquiry) => (r.stage ?? "new") === "new";

/** The form sends 2027-01-06; anything else is shown as they typed it. */
const day = (d: string | null) =>
  !d ? "No date yet" : /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : d;
const hours = (h: string | null) => h && (/[a-z]/i.test(h) ? h : `${h} hours`);
const mailto = (r: EventInquiry) => {
  const about = [r.eventType && `for your ${r.eventType.toLowerCase()}`, r.eventDate && `on ${day(r.eventDate)}`, r.location && `in ${r.location}`].filter(Boolean).join(" ");
  return `mailto:${encodeURIComponent(r.email)}?subject=${encodeURIComponent("MeSticker at your event")}&body=${encodeURIComponent(`Hi ${r.name.trim().split(/\s+/)[0]},\n\nThanks for asking about MeSticker${about ? ` ${about}` : ""}!\n\n`)}`;
};

function Letter({ m, now, name }: { m: BookingMail; now: number; name: string }) {
  const [words, quote] = splitQuote(m.body);
  return (
    <div className={cn("min-w-0 rounded-2xl p-4", m.out ? "ml-6 bg-[color:var(--blush)]" : "mr-6 bg-[color:var(--liner)]")}>
      <p className="mb-1 flex justify-between gap-3 text-[14px] text-[color:var(--ink-soft)]"><b className="min-w-0 truncate">{m.out ? "You" : name}</b><span className="shrink-0">{ago(m.at, now)}</span></p>
      <p className="select-text whitespace-pre-line break-words text-[16px] leading-snug">{words || "(no words)"}</p>
      {m.files.length > 0 && <p className="mt-2 break-words text-[14px] text-[color:var(--ink-soft)]">Attached: {m.files.join(", ")} (open it in your email)</p>}
      {quote && <details className="mt-2 text-[14px] text-[color:var(--ink-soft)]"><summary className="cursor-pointer py-1 font-bold">Earlier emails</summary><p className="whitespace-pre-line break-words">{quote}</p></details>}
    </div>
  );
}

/** Everyone who asked to book the booth on the events page, newest first. */
export default function Events({ data, error, now, change }: { data: Requests | null; error: string | null; now: number; change: Change }) {
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // what's being written, per request, and the id that makes a double tap send it once
  const [drafts, setDrafts] = useState<Record<string, { text: string; req: string }>>({});
  const r = data?.requests.find((x) => x.id === open);
  const mail = data?.mail.filter((m) => m.inquiryId === open) ?? [];
  const other = data?.mail.filter((m) => !m.inquiryId).reverse() ?? [];
  const draft = open ? drafts[open] : undefined;
  const send = async () => {
    if (!r || !draft?.text.trim()) return;
    setBusy(true);
    if (await change({ id: r.id, send: draft.text, req: draft.req })) setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== r.id)));
    setBusy(false);
  };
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
                  {ago(data.mail.findLast((m) => m.inquiryId === x.id)?.at ?? x.createdAt, now)}
                </span>
              </button>
            ))}
          </Card>
        )}
      {other.length > 0 && (
        <details className="mt-6 lg:max-w-2xl">
          <summary className="cursor-pointer px-1 font-display text-[19px] font-extrabold">Other emails ({other.length})</summary>
          <div className="mt-2.5 grid grid-cols-1 gap-2.5">{other.map((m) => <Letter key={m.id} m={m} now={now} name={`${m.from}: ${m.subject}`} />)}</div>
        </details>
      )}
      {r && (
        <Panel title={r.name} onClose={() => setOpen(null)}>
          <p className="flex items-center gap-2.5 text-[15px] text-[color:var(--ink-soft)]"><Badge is={isOpen(r) ? "problem" : "ok"}>{isOpen(r) ? "Reply" : "Answered"}</Badge> Asked {ago(r.createdAt, now)}</p>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[17px] leading-snug">
            {facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-[color:var(--ink-soft)]">{k}</dt><dd className="min-w-0 select-text break-words font-bold">{v}</dd></div>)}
          </dl>
          {r.message && <p className="mt-4 whitespace-pre-line break-words rounded-2xl bg-[color:var(--liner)] p-4 text-[16px] leading-snug">{r.message}</p>}
          {mail.length > 0 && (
            <>
              <h3 className="mb-2 mt-6 font-display text-[19px] font-extrabold">Emails</h3>
              <div className="grid grid-cols-1 gap-2.5">{mail.map((m) => <Letter key={m.id} m={m} now={now} name={m.from === r.email.toLowerCase() ? r.name : m.from || r.name} />)}</div>
            </>
          )}
          {data!.canSend && (
            <form className="mt-5 grid gap-2.5" onSubmit={(e) => { e.preventDefault(); void send(); }}>
              <textarea
                aria-label={`Your email to ${r.name}`} placeholder={`Write to ${r.name.trim().split(/\s+/)[0]}…`} rows={4} value={draft?.text ?? ""} maxLength={10_000}
                onChange={(e) => { const text = e.target.value; setDrafts((d) => ({ ...d, [r.id]: { text, req: crypto.randomUUID() } })); }}
                className="w-full rounded-[18px] border-2 border-dashed border-[color:var(--cut-line)] bg-[color:var(--paper)] p-3.5 text-[17px] text-[color:var(--ink)]"
              />
              <Button type="submit" busy={busy} disabled={!draft?.text.trim()}><CornerDownRight size={19} /> Send email</Button>
            </form>
          )}
          <div className={cn("grid gap-2.5", data!.canSend ? "mt-2.5" : "mt-5")}>
            {!data!.canSend && <a href={mailto(r)} className={`${isOpen(r) ? "ms-btn" : "ms-btn2"} relative flex items-center justify-center gap-2 px-5`}><Mail size={19} /> Reply by email</a>}
            {r.phone && (
              <div className="grid grid-cols-2 gap-2.5">
                <a href={`tel:${r.phone.replace(/[^\d+]/g, "")}`} className="ms-btn2 flex items-center justify-center gap-2"><Phone size={18} /> Call</a>
                <a href={`sms:${r.phone.replace(/[^\d+]/g, "")}`} className="ms-btn2 flex items-center justify-center gap-2"><MessageSquare size={18} /> Text</a>
              </div>
            )}
            <Button look="second" busy={busy} onClick={async () => { setBusy(true); const ok = await change({ id: r.id, answered: isOpen(r) }); setBusy(false); if (ok && isOpen(r)) setOpen(null); }}>{isOpen(r) ? "Mark as answered" : "Not answered after all"}</Button>
          </div>
        </Panel>
      )}
    </>
  );
}
