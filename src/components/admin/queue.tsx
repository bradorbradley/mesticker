"use client";

import { useState } from "react";
import { needsDecision, plainReason, wasCancelled, type AdminMail, type AdminOrder } from "@/lib/admin/rules";
import { cn } from "@/lib/utils";
import type { Act, Open } from "./admin-app";
import { ago, Button, Card, clock, minutes, money, Pic, plural, Title } from "./bits";

const PAY = { card: "Paid", free: "Free", unpaid: "Not paid yet" };
const FROM = { booth: null, mail: "Mail order", studio: "Your print" };

export function OrderRow({ o, now, onOpen }: { o: AdminOrder; now: number; onOpen: (o: Open) => void }) {
  const when =
    o.status === "queued" ? (o.pay === "unpaid" ? "Still paying" : `Waiting ${minutes((now - Date.parse(o.createdAt)) / 1000)}`)
    : o.status === "printing" ? "Printing now"
    : o.status === "done" ? `Done ${clock(o.doneAt ?? o.createdAt)}`
    : wasCancelled(o) ? "Cancelled" : o.skipped ? "Skipped" : plainReason(o);
  return (
    <button onClick={() => onOpen({ kind: "order", id: o.id })} className="flex w-full items-center gap-3.5 rounded-[20px] p-2.5 text-left outline-none transition hover:bg-[#FBF8FE] focus-visible:ring-4 focus-visible:ring-[#C2185B]/30">
      <Pic src={o.preview} className="h-[60px] w-11" />
      <span className="min-w-0 flex-1">
        <b className="block truncate text-[17px] font-extrabold">{o.name ?? "No name"}</b>
        <span className="block text-[15px] leading-snug text-[#4A4560]">{when}</span>
      </span>
      <span className="shrink-0 text-right text-[14px] leading-snug text-[#4A4560]">
        <span className="block">{plural(o.sheets, "sheet")}</span>
        <span className={cn("block font-bold", o.pay === "card" ? "text-[#2E7D4F]" : o.pay === "unpaid" ? "text-[#8A5300]" : "")}>{FROM[o.kind] ?? PAY[o.pay]}</span>
      </span>
    </button>
  );
}

export function MailRow({ m, now, onOpen, act }: { m: AdminMail; now: number; onOpen: (o: Open) => void; act: Act }) {
  const [busy, setBusy] = useState(false);
  const run = async (action: string) => {
    setBusy(true);
    await act({ on: "mail", id: m.id, action });
    setBusy(false);
  };
  return (
    <div className="flex items-center gap-2 p-2.5">
      <button onClick={() => onOpen({ kind: "mail", id: m.id })} className="flex min-w-0 flex-1 items-center gap-3.5 rounded-[16px] text-left outline-none focus-visible:ring-4 focus-visible:ring-[#C2185B]/30">
        <Pic src={m.preview} className="h-[60px] w-11" />
        <span className="min-w-0 flex-1">
          <b className="block truncate text-[17px] font-extrabold">{m.name ?? "No name"}</b>
          <span className="block truncate text-[15px] text-[#4A4560]">{plural(m.sheets, "sheet")}, {money(m.amount)}</span>
          <span className="block truncate text-[14px] text-[#6B6580]">{m.status === "paid" ? ago(m.paidAt, now) : m.status === "printing" ? "Sent to the printer" : `Shipped ${ago(m.shippedAt ?? m.paidAt, now)}`}</span>
        </span>
      </button>
      {m.status === "paid" && <Button busy={busy} onClick={() => run("print")} className="h-11 px-4 text-[15px]">Print</Button>}
      {m.status === "printing" && <Button look="dark" busy={busy} onClick={() => run("shipped")} className="h-11 px-4 text-[15px]">Shipped</Button>}
    </div>
  );
}

/** Every order in one place, in the order you'd deal with it. Tap one for more. */
export default function Queue({ queue, now, onOpen, act }: { queue: { orders: AdminOrder[]; mail: AdminMail[] } | null; now: number; onOpen: (o: Open) => void; act: Act }) {
  if (!queue) return <div className="h-72 animate-pulse rounded-[30px] bg-black/[0.05]" aria-label="Loading" />;
  const today = new Date(now).toDateString();
  const isToday = (iso: string | null) => !!iso && new Date(iso).toDateString() === today;
  const by = (f: (o: AdminOrder) => boolean) => queue.orders.filter(f);
  const groups: { name: string; rows: AdminOrder[] }[] = [
    { name: "Didn't finish", rows: by(needsDecision) },
    { name: "Printing", rows: by((o) => o.status === "printing") },
    { name: "Waiting", rows: by((o) => o.status === "queued") },
  ];
  const done: { name: string; rows: AdminOrder[] }[] = [
    { name: "Done today", rows: by((o) => o.status === "done" && isToday(o.doneAt)) },
    { name: "Cancelled or skipped", rows: by((o) => o.status === "failed" && !needsDecision(o)) },
  ];
  const mail = [
    { name: "Mail orders to print", rows: queue.mail.filter((m) => m.status === "paid") },
    { name: "Pack and ship", rows: queue.mail.filter((m) => m.status === "printing") },
    { name: "Shipped this week", rows: queue.mail.filter((m) => m.status === "shipped") },
  ];
  const list = (g: { name: string; rows: AdminOrder[] }) => g.rows.length > 0 && (
    <div key={g.name}>
      <Title n={g.rows.length}>{g.name}</Title>
      <Card className="p-2">{g.rows.map((o) => <OrderRow key={o.id} o={o} now={now} onOpen={onOpen} />)}</Card>
    </div>
  );
  const posts = (g: { name: string; rows: AdminMail[] }) => g.rows.length > 0 && (
    <div key={g.name}>
      <Title n={g.rows.length}>{g.name}</Title>
      <Card className="p-2">{g.rows.map((m) => <MailRow key={m.id} m={m} now={now} onOpen={onOpen} act={act} />)}</Card>
    </div>
  );
  const nothing = ![...groups, ...done].some((g) => g.rows.length) && !queue.mail.length;
  return (
    <>
      <h1 className="mb-5 px-1 font-display text-[32px] font-bold leading-none">Queue</h1>
      {nothing ? <Card className="text-[17px]">No orders yet today.</Card> : (
        <div className="grid items-start gap-6 lg:grid-cols-2 lg:gap-8">
          <div className="grid gap-6">{groups.map(list)}{!groups.some((g) => g.rows.length) && <Card className="text-[17px]">Nothing is waiting to print.</Card>}<div className="hidden gap-6 lg:grid">{done.map(list)}</div></div>
          <div className="grid gap-6">{mail.map(posts)}<div className="grid gap-6 lg:hidden">{done.map(list)}</div></div>
        </div>
      )}
    </>
  );
}
