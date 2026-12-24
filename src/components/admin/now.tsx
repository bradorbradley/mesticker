"use client";

import { Check, ChevronRight, CircleAlert, Moon, Printer, WifiOff } from "lucide-react";
import { mayHaveComeOut, needsDecision, parseSupplies, plainReason, RIBBON, sheetProgress, stationOffline, TRAY, typicalSheet, type AdminMail, type AdminOrder, type AdminStation, type Headline } from "@/lib/admin/rules";
import { cn } from "@/lib/utils";
import type { Act, Open } from "./admin-app";
import { ago, Button, Card, minutes, Pic, plural, Title } from "./bits";
import { MailRow, OrderRow } from "./queue";
import { useState } from "react";

const TONES = {
  good: { mark: "bg-[color:var(--status-ok)] text-[color:var(--paper)]", ink: "text-[color:var(--status-ok)]", Icon: Check },
  busy: { mark: "bg-[color:var(--ink)] text-[color:var(--paper)]", ink: "", Icon: Printer },
  warn: { mark: "bg-[color:var(--sunshine)]", ink: "", Icon: CircleAlert },
  bad: { mark: "bg-[color:var(--status-problem)] text-[color:var(--paper)]", ink: "text-[color:var(--status-problem)]", Icon: CircleAlert },
  quiet: { mark: "bg-[color:var(--blush)]", ink: "", Icon: Moon },
};

/** Is everything OK, and what do I need to do? */
export default function Now({ head, station, queue, now, onOpen, act, goQueue }: {
  head: Headline | null; station: AdminStation | null; queue: { orders: AdminOrder[]; mail: AdminMail[] } | null; now: number; onOpen: (o: Open) => void; act: Act; goQueue: () => void;
}) {
  if (!head || !queue) return <div className="grid gap-4 lg:grid-cols-2" aria-label="Loading"><div className="h-48 animate-pulse rounded-3xl bg-[color:var(--blush)]" /><div className="h-48 animate-pulse rounded-3xl bg-[color:var(--blush)]" /></div>;
  const t = TONES[head.tone];
  const Icon = head.title === "Offline" && head.tone === "bad" ? WifiOff : t.Icon;
  const failed = queue.orders.filter(needsDecision);
  const printing = queue.orders.find((o) => o.id === station?.current?.id) ?? queue.orders.find((o) => o.status === "printing");
  const waiting = queue.orders.filter((o) => o.status === "queued" && o.pay !== "unpaid");
  const toMail = queue.mail.filter((m) => m.status !== "shipped");
  const each = typicalSheet(queue.orders);

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[1.15fr_1fr] lg:gap-8">
      <div className="grid gap-5">
        <section className={"relative overflow-hidden rounded-3xl bg-[color:var(--paper)] p-6 [box-shadow:var(--shadow-card)]"}>
          <div className={cn("relative z-10", head.tone === "good" && "pr-28")}>
            <span className={cn("flex h-12 w-12 items-center justify-center rounded-full", t.mark)}><Icon size={26} strokeWidth={2.4} /></span>
            <h1 className={cn("mt-2 font-display text-[42px] font-extrabold leading-none tracking-tight", t.ink)}>{head.title}</h1>
            <p className="mt-2.5 text-[18px] font-bold leading-snug">{head.text}</p>
            {head.todo && <p className="mt-1 text-[16px] leading-snug">{head.todo}</p>}
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {head.tone === "good" && <><span className="absolute -bottom-12 -right-10 h-48 w-48 rounded-full bg-[color:var(--sky)]" /><img src="/admin/character.webp" alt="" className="absolute -bottom-9 right-1 h-48 w-auto" /></>}
        </section>

        {failed.length > 0 && (
          <div>
            <Title n={failed.length}>Didn&apos;t finish</Title>
            <div className="grid gap-3">{failed.map((o, i) => <FailedCard key={o.id} first={!i} o={o} now={now} act={act} onOpen={onOpen} />)}</div>
          </div>
        )}

        {printing && printing.status === "printing" && !stationOffline(station) && <OnThePrinter o={printing} station={station} each={each} now={now} onOpen={onOpen} />}
        <Supplies station={station} />
      </div>

      <div className="grid gap-5">
        <div>
          <Title n={waiting.length || undefined}>Up next</Title>
          <Card className="p-2">
            {waiting.slice(0, 4).map((o) => <OrderRow key={o.id} o={o} now={now} onOpen={onOpen} />)}
            {!waiting.length && <p className="p-3 text-[16px] text-[color:var(--ink-soft)]">No one is waiting.</p>}
            {waiting.length > 4 && <button onClick={goQueue} className="flex w-full items-center justify-center gap-1 p-3 text-[15px] font-extrabold text-[color:var(--pop-pink)]">See all {waiting.length} <ChevronRight size={17} /></button>}
          </Card>
        </div>
        {toMail.length > 0 && (
          <div>
            <Title n={toMail.length}>To mail</Title>
            <Card className="p-2">
              {toMail.slice(0, 3).map((m) => <MailRow key={m.id} m={m} now={now} onOpen={onOpen} act={act} />)}
              {toMail.length > 3 && <button onClick={goQueue} className="flex w-full items-center justify-center gap-1 p-3 text-[15px] font-extrabold text-[color:var(--pop-pink)]">See all {toMail.length} <ChevronRight size={17} /></button>}
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}

function FailedCard({ o, first, now, act, onOpen }: { o: AdminOrder; first: boolean; now: number; act: Act; onOpen: (o: Open) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (action: string) => {
    setBusy(action);
    await act({ on: "order", id: o.id, action });
    setBusy(null);
  };
  const ask = mayHaveComeOut(o);
  return (
    <Card>
      <button onClick={() => onOpen({ kind: "order", id: o.id })} className="flex w-full items-center gap-4 text-left">
        <Pic src={o.preview} className="h-20 w-14" />
        <span className="min-w-0 flex-1">
          <b className="block truncate font-display text-[19px] font-extrabold">{o.name ?? "No name"}</b>
          <span className="mt-0.5 block text-[15px] leading-snug">{plainReason(o)}</span>
          <span className="mt-0.5 block text-[14px] text-[color:var(--ink-soft)]">{plural(o.sheets, "sheet")}, {ago(o.doneAt ?? o.createdAt, now)}</span>
        </span>
      </button>
      <div className="mt-4 flex gap-2.5">
        <Button look={first ? "main" : "second"} className="flex-1" busy={busy === "retry"} disabled={!!busy} onClick={() => (ask ? onOpen({ kind: "tray", id: o.id }) : run("retry"))}>Print again</Button>
        <Button look="second" busy={busy === "skip"} disabled={!!busy} onClick={() => run("skip")}>Skip</Button>
      </div>
    </Card>
  );
}

/** What the printer says it's doing, in plain words. */
const doing = (o: AdminOrder, text: string | undefined) => {
  const d = `${o.detail ?? ""} ${text ?? ""}`.toLowerCase();
  const colour = /yellow|magenta|cyan/.exec(d)?.[0];
  return /cut/.test(d) ? "Cutting" : colour ? `Printing ${colour}` : /overcoat|laminat/.test(d) ? "Adding the shiny coat" : o.stage === "printing" ? "Printing" : "Getting it ready";
};

function OnThePrinter({ o, station, each, now, onOpen }: { o: AdminOrder; station: AdminStation | null; each: number; now: number; onOpen: (o: Open) => void }) {
  const { part, leftSeconds } = sheetProgress(o, each, now);
  const cur = station?.current?.id === o.id ? station.current : null;
  return (
    <div>
      <Title>On the printer</Title>
      <Card>
        <button onClick={() => onOpen({ kind: "order", id: o.id })} className="flex w-full items-center gap-5 text-left">
          <Pic src={o.preview} w={480} className="h-40 w-28 rounded-2xl" />
          <span className="min-w-0 flex-1">
            <b className="block truncate font-display text-[24px] font-extrabold leading-tight">{o.name ?? "No name"}</b>
            <span className="mt-1 block text-[16px]">{doing(o, cur?.text)}{o.sheets > 1 ? `, sheet ${cur?.sheet || 1} of ${o.sheets}` : ""}</span>
            <span className="mt-4 block h-3 overflow-hidden rounded-full bg-[color:var(--blush)]"><span className="block h-full rounded-full bg-[color:var(--ink)] transition-[width] duration-1000" style={{ width: `${Math.max(4, part * 100)}%` }} /></span>
            <span className="mt-2 block text-[15px] text-[color:var(--ink-soft)]">{leftSeconds > 45 ? `About ${minutes(Math.max(60, leftSeconds))} left` : "Almost done"}</span>
          </span>
        </button>
      </Card>
    </div>
  );
}

function Supplies({ station }: { station: AdminStation | null }) {
  const s = parseSupplies(station?.supplies);
  if (!station) return null;
  if (!s) return <p className="px-1 text-[15px] leading-snug text-[color:var(--ink-soft)]">Paper and ribbon aren&apos;t counted yet. The new print station does that.</p>;
  return (
    <div>
      <Title>Left in the printer</Title>
      <Card className="grid grid-cols-2 gap-5">
        {([["Paper", s.paper, TRAY], ["Ribbon", s.ribbon, RIBBON]] as const).map(([name, n, full]) => {
          const low = n <= 3;
          return (
            <div key={name}>
              <p className="flex items-baseline gap-1.5"><b className="font-display text-[28px] font-extrabold leading-none">{n}</b><span className="text-[15px] text-[color:var(--ink-soft)]">{name === "Paper" ? "sheets" : "prints"}</span></p>
              <div className="mt-2.5 h-2.5 overflow-hidden rounded-full bg-[color:var(--blush)]"><div className={cn("h-full rounded-full", low ? "bg-[color:var(--status-problem)]" : "bg-[color:var(--status-ok)]")} style={{ width: `${Math.min(100, Math.max(n ? 6 : 0, (n / full) * 100))}%` }} /></div>
              <p className={cn("mt-1.5 text-[15px] font-bold", low && "text-[color:var(--status-problem)]")}>{low ? <span className="inline-flex items-center gap-1"><CircleAlert size={16} strokeWidth={2.4} /> {name} is low</span> : name}</p>
            </div>
          );
        })}
      </Card>
    </div>
  );
}
