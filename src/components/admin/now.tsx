"use client";

import { AlertTriangle, ChevronRight, CircleCheck, Moon, Printer, WifiOff } from "lucide-react";
import { mayHaveComeOut, needsDecision, parseSupplies, plainReason, RIBBON, sheetProgress, stationOffline, TRAY, typicalSheet, type AdminMail, type AdminOrder, type AdminStation, type Headline } from "@/lib/admin/rules";
import { cn } from "@/lib/utils";
import type { Act, Open } from "./admin-app";
import { ago, Button, Card, minutes, Pic, plural, Title } from "./bits";
import { MailRow, OrderRow } from "./queue";
import { useState } from "react";

const TONES = {
  good: { box: "bg-[#DDF3E4]", ink: "text-[#1C5B37]", Icon: CircleCheck },
  busy: { box: "bg-[#EAE3FF]", ink: "text-[#4A2FBD]", Icon: Printer },
  warn: { box: "bg-[#FFE9BF]", ink: "text-[#7A4B00]", Icon: AlertTriangle },
  bad: { box: "bg-[#FFD9DC]", ink: "text-[#A3121F]", Icon: AlertTriangle },
  quiet: { box: "bg-[#ECE7F3]", ink: "text-[#4A4560]", Icon: Moon },
};

/** Is everything OK, and what do I need to do? */
export default function Now({ head, station, queue, now, onOpen, act, goQueue }: {
  head: Headline | null; station: AdminStation | null; queue: { orders: AdminOrder[]; mail: AdminMail[] } | null; now: number; onOpen: (o: Open) => void; act: Act; goQueue: () => void;
}) {
  if (!head || !queue) return <div className="grid gap-4 lg:grid-cols-2" aria-label="Loading"><div className="h-48 animate-pulse rounded-[30px] bg-black/[0.05]" /><div className="h-48 animate-pulse rounded-[30px] bg-black/[0.05]" /></div>;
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
        <section className={cn("relative overflow-hidden rounded-[30px] p-6", t.box)}>
          <div className={cn("relative z-10", head.tone === "good" && "pr-28")}>
            <Icon size={30} strokeWidth={2.5} className={t.ink} />
            <h1 className={cn("mt-2 font-display text-[42px] font-bold leading-none tracking-tight", t.ink)}>{head.title}</h1>
            <p className="mt-2.5 text-[18px] font-bold leading-snug">{head.text}</p>
            {head.todo && <p className="mt-1 text-[16px] leading-snug">{head.todo}</p>}
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {head.tone === "good" && <img src="/booth/mascot.webp" alt="" className="absolute -bottom-10 right-4 h-44 w-auto" />}
        </section>

        {failed.length > 0 && (
          <div>
            <Title n={failed.length}>Didn&apos;t finish</Title>
            <div className="grid gap-3">{failed.map((o) => <FailedCard key={o.id} o={o} now={now} act={act} onOpen={onOpen} />)}</div>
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
            {!waiting.length && <p className="p-3 text-[16px] text-[#4A4560]">No one is waiting.</p>}
            {waiting.length > 4 && <button onClick={goQueue} className="flex w-full items-center justify-center gap-1 p-3 text-[15px] font-extrabold text-[#C2185B]">See all {waiting.length} <ChevronRight size={17} /></button>}
          </Card>
        </div>
        {toMail.length > 0 && (
          <div>
            <Title n={toMail.length}>To mail</Title>
            <Card className="p-2">
              {toMail.slice(0, 3).map((m) => <MailRow key={m.id} m={m} now={now} onOpen={onOpen} act={act} />)}
              {toMail.length > 3 && <button onClick={goQueue} className="flex w-full items-center justify-center gap-1 p-3 text-[15px] font-extrabold text-[#C2185B]">See all {toMail.length} <ChevronRight size={17} /></button>}
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}

function FailedCard({ o, now, act, onOpen }: { o: AdminOrder; now: number; act: Act; onOpen: (o: Open) => void }) {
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
          <b className="block truncate font-display text-[19px] font-semibold">{o.name ?? "No name"}</b>
          <span className="mt-0.5 block text-[15px] leading-snug">{plainReason(o)}</span>
          <span className="mt-0.5 block text-[14px] text-[#6B6580]">{plural(o.sheets, "sheet")}, {ago(o.doneAt ?? o.createdAt, now)}</span>
        </span>
      </button>
      <div className="mt-4 flex gap-2.5">
        <Button className="flex-1" busy={busy === "retry"} disabled={!!busy} onClick={() => (ask ? onOpen({ kind: "tray", id: o.id }) : run("retry"))}>Print again</Button>
        <Button look="soft" busy={busy === "skip"} disabled={!!busy} onClick={() => run("skip")}>Skip</Button>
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
            <b className="block truncate font-display text-[24px] font-semibold leading-tight">{o.name ?? "No name"}</b>
            <span className="mt-1 block text-[16px]">{doing(o, cur?.text)}{o.sheets > 1 ? `, sheet ${cur?.sheet || 1} of ${o.sheets}` : ""}</span>
            <span className="mt-4 block h-3 overflow-hidden rounded-full bg-[#EAE3FF]"><span className="block h-full rounded-full bg-[#7C5CFC] transition-[width] duration-1000" style={{ width: `${Math.max(4, part * 100)}%` }} /></span>
            <span className="mt-2 block text-[15px] text-[#4A4560]">{leftSeconds > 45 ? `About ${minutes(Math.max(60, leftSeconds))} left` : "Almost done"}</span>
          </span>
        </button>
      </Card>
    </div>
  );
}

function Supplies({ station }: { station: AdminStation | null }) {
  const s = parseSupplies(station?.supplies);
  if (!station) return null;
  if (!s) return <p className="px-1 text-[15px] leading-snug text-[#4A4560]">Paper and ribbon aren&apos;t counted yet. The new print station does that.</p>;
  return (
    <div>
      <Title>Left in the printer</Title>
      <Card className="grid grid-cols-2 gap-5">
        {([["Paper", s.paper, TRAY], ["Ribbon", s.ribbon, RIBBON]] as const).map(([name, n, full]) => {
          const low = n <= 3;
          return (
            <div key={name}>
              <p className="flex items-baseline gap-1.5"><b className="font-display text-[28px] font-semibold leading-none">{n}</b><span className="text-[15px] text-[#4A4560]">{name === "Paper" ? "sheets" : "prints"}</span></p>
              <div className="mt-2.5 h-2.5 overflow-hidden rounded-full bg-[#F0EBF7]"><div className={cn("h-full rounded-full", low ? "bg-[#D92D3A]" : "bg-[#2E7D4F]")} style={{ width: `${Math.min(100, Math.max(n ? 6 : 0, (n / full) * 100))}%` }} /></div>
              <p className={cn("mt-1.5 text-[15px] font-bold", low && "text-[#A3121F]")}>{low ? `${name} is low` : name}</p>
            </div>
          );
        })}
      </Card>
    </div>
  );
}
