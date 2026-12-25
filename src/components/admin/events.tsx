"use client";

import { useState } from "react";
import { CalendarPlus, ExternalLink, Mail, MessageSquare, Phone } from "lucide-react";
import type { AdminEvent, Party } from "@/lib/admin/events";
import { daysTo, groupEvents, isDay, STAGES, type Stage } from "@/lib/admin/home-math";
import { cn } from "@/lib/utils";
import { ago, Badge, Big, Button, Card, day, Loading, money, Out, Panel, Sorry, Title } from "./bits";

export interface EventsData { events: AdminEvent[]; parties: Party[] }
export type SaveEvent = (body: { id: string; change: Record<string, unknown> } | { add: Record<string, unknown> }) => Promise<string | null>;

const STAGE: Record<Stage, { name: string; is: "ok" | "wait" | "problem" }> = {
  new: { name: "New", is: "problem" }, talking: { name: "Talking", is: "wait" }, booked: { name: "Booked", is: "ok" }, done: { name: "Done", is: "ok" }, lost: { name: "Not happening", is: "wait" },
};
export const localToday = (now: number) => new Intl.DateTimeFormat("en-CA").format(now);
const when = (e: AdminEvent, now: number) => {
  if (!e.date) return "No date yet";
  if (!isDay(e.date)) return e.date;
  const n = daysTo(e.date, localToday(now))!;
  return `${day(e.date, now)}${n === 0 ? ", today" : n === 1 ? ", tomorrow" : n > 1 && n <= 60 ? `, in ${n} days` : ""}`;
};
const facts = (e: AdminEvent) => [e.type, e.place, e.guests && `${e.guests} guests`, e.hours && (/[a-z]/i.test(e.hours) ? e.hours : `${e.hours} hours`)].filter(Boolean).join(" · ");

/** Booking requests and parties, from "someone asked" to "it happened". */
export default function Events({ data, error, now, save }: { data: EventsData | null; error: string | null; now: number; save: SaveEvent }) {
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  if (!data) return <><Big>Events</Big>{error ? <Sorry>{error}</Sorry> : <Loading />}</>;
  const g = groupEvents(data.events);
  const e = data.events.find((x) => x.id === open);
  const list = (name: string, rows: AdminEvent[]) => rows.length > 0 && (
    <div key={name}>
      <Title n={rows.length}>{name}</Title>
      <Card className="p-2">
        {rows.map((x) => {
          const over = x.stage === "booked" && (daysTo(x.date, localToday(now)) ?? 0) < 0;
          return (
            <button key={x.id} onClick={() => setOpen(x.id)} className="flex w-full items-start gap-3 rounded-[20px] p-3 text-left transition hover:bg-[color:var(--liner)]">
              <span className="min-w-0 flex-1">
                <b className="block truncate text-[17px] font-extrabold">{x.name}</b>
                <span className="block text-[15px] font-bold leading-snug">{when(x, now)}</span>
                <span className="block truncate text-[15px] leading-snug text-[color:var(--ink-soft)]">{facts(x) || "No details yet"}</span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1 text-[14px] text-[color:var(--ink-soft)]">
                {over ? <Badge is="wait">Did it happen?</Badge> : x.stage === "new" ? <Badge is="problem">Reply</Badge> : x.price != null && <b className="text-[17px] text-[color:var(--ink)]">{money(x.price)}</b>}
                {x.stage === "new" ? ago(x.at, now) : x.price != null && (x.stage === "booked" || x.stage === "done") ? (x.paid ? "Paid" : "Not paid yet") : null}
              </span>
            </button>
          );
        })}
      </Card>
    </div>
  );
  return (
    <>
      <Big right={<Button look="row" onClick={() => setAdding(true)}><CalendarPlus size={18} /> Add</Button>}>Events</Big>
      {error && <Sorry>{error}</Sorry>}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2 lg:gap-8">
        <div className="grid grid-cols-1 gap-6">
          {list("New requests", g.fresh)}
          {list("Coming up", g.booked)}
          {list("Talking", g.talking)}
          {!g.fresh.length && !g.booked.length && !g.talking.length && <Card className="text-[17px]">No events lined up. Requests from your events page land here.</Card>}
        </div>
        <div className="grid grid-cols-1 gap-6">
          {data.parties.length > 0 && (
            <div>
              <Title n={data.parties.length}>Party pages</Title>
              <div className="grid grid-cols-1 gap-3">{data.parties.map((p) => <PartyCard key={p.slug} p={p} now={now} />)}</div>
            </div>
          )}
          {list("Done", g.done)}
          {list("Not happening", g.lost)}
        </div>
      </div>
      {e && <EventPanel key={e.id} event={e} now={now} save={save} onClose={() => setOpen(null)} />}
      {adding && <AddPanel save={save} onClose={() => setAdding(false)} />}
    </>
  );
}

function PartyCard({ p, now }: { p: Party; now: number }) {
  const stat = (value: string, name: string) => <div><b className="block font-display text-[22px] font-extrabold leading-tight">{value}</b><span className="text-[14px] text-[color:var(--ink-soft)]">{name}</span></div>;
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><b className="block text-[17px] font-extrabold leading-snug">{p.name}</b><span className="text-[15px] text-[color:var(--ink-soft)]">{p.on ? day(p.on, now) : p.when ?? ""}{p.free ? ", free for guests" : ""}</span></div>
        <Out href={`/booth/${p.slug}`} aria-label={`Open the page for ${p.name}`} className="w-11 shrink-0 px-0"><ExternalLink size={17} /></Out>
      </div>
      {p.stickers > 0 ? <div className="mt-3 grid grid-cols-3 gap-3">{stat(String(p.guests), p.guests === 1 ? "guest" : "guests")}{stat(String(p.sheets), p.sheets === 1 ? "sheet printed" : "sheets printed")}{p.cents ? stat(money(p.cents), "sold there") : stat(String(p.failed), "prints failed")}</div> : <p className="mt-2 text-[15px] text-[color:var(--ink-soft)]">Nobody made stickers here yet.</p>}
    </Card>
  );
}

const box = "mt-1 w-full rounded-[18px] border-2 border-dashed border-[color:var(--cut-line)] bg-[color:var(--paper)] px-3.5 text-[17px] text-[color:var(--ink)]";
const Field = ({ label, children }: { label: string; children: React.ReactNode }) => <label className="block min-w-0 text-[15px] font-bold">{label}{children}</label>;
type Draft = Record<"name" | "email" | "phone" | "date" | "place" | "guests" | "hours" | "type" | "price" | "notes", string>;
const draftOf = (e?: AdminEvent): Draft => ({ name: e?.name ?? "", email: e?.email ?? "", phone: e?.phone ?? "", date: e?.date ?? "", place: e?.place ?? "", guests: e?.guests ?? "", hours: e?.hours ?? "", type: e?.type ?? "", price: e?.price != null ? String(e.price / 100) : "", notes: e?.notes ?? "" });
/** What changed, the way the server wants it. A string: what's wrong. */
function changes(d: Draft, was: Draft): Record<string, unknown> | string {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(d) as (keyof Draft)[]) if (d[k] !== was[k]) out[k] = d[k].trim() || null;
  if (out.price != null) {
    const n = Number(String(out.price).replace(/[$,\s]/g, ""));
    if (!Number.isFinite(n) || n < 0) return "Type the price as a number, like 850.";
    out.price = Math.round(n * 100);
  }
  return out;
}

function Fields({ d, set, all }: { d: Draft; set: (k: keyof Draft, v: string) => void; all: boolean }) {
  const input = (k: keyof Draft, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => <input value={d[k]} onChange={(e) => set(k, e.target.value)} className={cn(box, "h-12 font-normal")} {...more} />;
  return (
    <>
      {all && (
        <>
          <Field label="Name">{input("name", { autoComplete: "off" })}</Field>
          <div className="grid grid-cols-2 gap-3"><Field label="Date">{input("date", { type: "date" })}</Field><Field label="Kind of event">{input("type", { placeholder: "Birthday" })}</Field></div>
          <Field label="Where">{input("place")}</Field>
          <div className="grid grid-cols-2 gap-3"><Field label="Guests">{input("guests", { inputMode: "numeric" })}</Field><Field label="Hours">{input("hours", { inputMode: "decimal" })}</Field></div>
          <div className="grid grid-cols-2 gap-3"><Field label="Email">{input("email", { type: "email", autoComplete: "off" })}</Field><Field label="Phone">{input("phone", { type: "tel", autoComplete: "off" })}</Field></div>
        </>
      )}
      <Field label="Price ($)">{input("price", { inputMode: "decimal", placeholder: "850" })}</Field>
      <Field label="Notes, only for you"><textarea value={d.notes} onChange={(e) => set("notes", e.target.value)} rows={3} className={cn(box, "py-3 font-normal")} /></Field>
    </>
  );
}

function AddPanel({ save, onClose }: { save: SaveEvent; onClose: () => void }) {
  const none = draftOf();
  const [d, setD] = useState(none);
  const [stage, setStage] = useState<Stage>("booked");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async () => {
    const c = changes(d, none);
    if (typeof c === "string") return setError(c);
    setBusy(true);
    const why = await save({ add: { ...c, stage } });
    setBusy(false);
    if (why) setError(why);
    else onClose();
  };
  return (
    <Panel title="Add an event" onClose={onClose}>
      <div className="grid gap-4">
        <div className="flex gap-2" role="group" aria-label="Where it stands">{(["talking", "booked", "done"] as Stage[]).map((s) => <StageChip key={s} s={s} on={stage === s} onClick={() => setStage(s)} />)}</div>
        <Fields d={d} set={(k, v) => setD({ ...d, [k]: v })} all />
        {error && <p role="alert" className="text-[15px] font-bold text-[color:var(--status-problem)]">{error}</p>}
        <Button busy={busy} onClick={add}>Add it</Button>
      </div>
    </Panel>
  );
}

const StageChip = ({ s, on, busy, onClick }: { s: Stage; on: boolean; busy?: boolean; onClick: () => void }) => (
  <button onClick={onClick} disabled={busy} aria-pressed={on} className={cn("h-11 rounded-full px-4 text-[15px] font-extrabold", on ? "bg-[color:var(--ink)] text-[color:var(--paper)]" : "bg-[color:var(--liner)] text-[color:var(--ink-soft)]")}>{STAGE[s].name}</button>
);

function EventPanel({ event: e, now, save, onClose }: { event: AdminEvent; now: number; save: SaveEvent; onClose: () => void }) {
  const was = draftOf(e);
  const [d, setD] = useState(was);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const put = async (what: string, change: Record<string, unknown>) => {
    setBusy(what);
    setSaved(false);
    const why = await save({ id: e.id, change });
    setBusy(null);
    setError(why);
    return !why;
  };
  const c = changes(d, was);
  const dirty = typeof c === "string" || Object.keys(c).length > 0;
  const first = e.name.trim().split(/\s+/)[0];
  const mail = e.email && `mailto:${e.email}?subject=${encodeURIComponent("MeSticker at your event")}&body=${encodeURIComponent(`Hi ${first},\n\nThanks for asking about MeSticker${e.type ? ` for your ${e.type.toLowerCase()}` : ""}${isDay(e.date) ? ` on ${day(e.date, now)}` : ""}${e.place ? ` in ${e.place}` : ""}!\n\n`)}`;
  return (
    <Panel title={e.name} onClose={onClose}>
      <p className="text-[17px] font-bold">{when(e, now)}</p>
      <p className="text-[16px] leading-snug text-[color:var(--ink-soft)]">{facts(e) || "No details yet"}</p>
      <p className="mt-1 text-[14px] text-[color:var(--ink-soft)]">{e.mine ? "You added this" : "Asked on your site"} {ago(e.at, now)}</p>
      {e.message && <p className="mt-4 whitespace-pre-line break-words rounded-2xl bg-[color:var(--liner)] p-4 text-[16px] leading-snug">{e.message}</p>}
      <div className="mt-4 grid gap-2.5">
        {mail && <a href={mail} className="ms-btn relative flex items-center justify-center gap-2 px-5"><Mail size={19} /> Reply by email</a>}
        {e.phone && <div className="grid grid-cols-2 gap-2.5"><a href={`tel:${e.phone}`} className="ms-btn2 flex items-center justify-center gap-2"><Phone size={18} /> Call</a><a href={`sms:${e.phone}`} className="ms-btn2 flex items-center justify-center gap-2"><MessageSquare size={18} /> Text</a></div>}
        {(e.email || e.phone) && <p className="truncate px-1 text-[15px] text-[color:var(--ink-soft)]">{[e.email, e.phone].filter(Boolean).join(" · ")}</p>}
      </div>
      <h3 className="mb-2 mt-6 font-display text-[19px] font-extrabold">Where it stands</h3>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Where it stands">
        {STAGES.map((s) => <StageChip key={s} s={s} on={e.stage === s} busy={!!busy} onClick={() => e.stage !== s && put("stage", { stage: s })} />)}
      </div>
      <button onClick={() => put("paid", { paid: !e.paid })} disabled={!!busy} aria-pressed={e.paid} className="mt-3 flex min-h-11 items-center gap-2.5 text-[16px] font-bold"><Badge is={e.paid ? "ok" : "wait"}>{e.paid ? "Paid" : "Not paid"}</Badge><span className="text-[15px] font-extrabold text-[color:var(--pop-pink)]">{e.paid ? "Undo" : "They paid me"}</span></button>
      <div className="mt-4 grid gap-4">
        <Fields d={d} set={(k, v) => { setD({ ...d, [k]: v }); setSaved(false); }} all={all} />
        {!all && <button onClick={() => setAll(true)} className="min-h-11 text-left text-[15px] font-extrabold text-[color:var(--pop-pink)]">Change the date, place or contact</button>}
        {error && <p role="alert" className="text-[15px] font-bold text-[color:var(--status-problem)]">{error}</p>}
        {dirty ? <Button look={mail ? "second" : "main"} busy={busy === "save"} onClick={async () => { if (typeof c === "string") return setError(c); if (await put("save", c)) setSaved(true); }}>Save changes</Button> : saved && <p role="status" className="text-[15px] font-bold text-[color:var(--status-ok)]">Saved.</p>}
      </div>
    </Panel>
  );
}

