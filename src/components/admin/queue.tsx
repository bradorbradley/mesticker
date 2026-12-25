"use client";

import { useState } from "react";
import { needsDecision, plainReason, wasCancelled, type AdminMail, type AdminOrder } from "@/lib/admin/rules";
import type { Act, Open } from "./admin-app";
import { ago, Badge, Button, Card, clock, Loading, minutes, money, Pic, plural, Title } from "./bits";

const FROM = { booth: null, mail: "Mail order", studio: "Your print" };

export function OrderRow({ o, now, onOpen }: { o: AdminOrder; now: number; onOpen: (o: Open) => void }) {
  const when =
    o.status === "queued" ? (o.pay === "unpaid" ? "Still paying" : `Waiting ${minutes((now - Date.parse(o.createdAt)) / 1000)}`)
    : o.status === "printing" ? "Printing now"
    : o.status === "done" ? `Done ${clock(o.doneAt ?? o.createdAt)}`
    : wasCancelled(o) ? "Cancelled" : o.skipped ? "Skipped" : plainReason(o);
  return (
    <button onClick={() => onOpen({ kind: "order", id: o.id })} className="flex w-full items-center gap-3.5 rounded-[20px] p-2.5 text-left transition hover:bg-[color:var(--liner)]">
      <Pic src={o.preview} className="h-[60px] w-11" />
      <span className="min-w-0 flex-1">
        <b className="block truncate text-[17px] font-extrabold">{o.name ?? "No name"}</b>
        <span className="block text-[15px] leading-snug text-[color:var(--ink-soft)]">{when}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1 text-[14px] leading-snug text-[color:var(--ink-soft)]">
        <span>{plural(o.sheets, "sheet")}</span>
        {FROM[o.kind] ? <b>{FROM[o.kind]}</b> : o.pay === "card" ? <Badge is="ok">Paid</Badge> : o.pay === "unpaid" ? <Badge is="wait">Not paid yet</Badge> : <b>Free</b>}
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
      <button onClick={() => onOpen({ kind: "mail", id: m.id })} className="flex min-w-0 flex-1 items-center gap-3.5 rounded-[16px] text-left">
        <Pic src={m.preview} className="h-[60px] w-11" />
        <span className="min-w-0 flex-1">
          <b className="block truncate text-[17px] font-extrabold">{m.name ?? "No name"}</b>
          <span className="block truncate text-[15px] text-[color:var(--ink-soft)]">{plural(m.sheets, "sheet")}, {money(m.amount)}</span>
          <span className="block truncate text-[14px] text-[color:var(--ink-soft)]">{m.status === "paid" ? ago(m.paidAt, now) : m.status === "printing" ? "Sent to the printer" : `Shipped ${ago(m.shippedAt ?? m.paidAt, now)}`}</span>
        </span>
      </button>
      {m.status === "paid" && <Button look="row" busy={busy} onClick={() => run("print")}>Print</Button>}
      {m.status === "printing" && <Button look="row" busy={busy} onClick={() => run("shipped")}>Shipped</Button>}
    </div>
  );
}

/** Every print of the last days, in the order you'd deal with it. Tap one for more. */
export default function Queue({ queue, now, onOpen }: { queue: { orders: AdminOrder[] } | null; now: number; onOpen: (o: Open) => void }) {
  if (!queue) return <Loading />;
  const today = new Date(now).toDateString();
  const by = (f: (o: AdminOrder) => boolean) => queue.orders.filter(f);
  const live = [
    { name: "Didn't finish", rows: by(needsDecision) },
    { name: "Printing", rows: by((o) => o.status === "printing") },
    { name: "Waiting", rows: by((o) => o.status === "queued") },
  ];
  const over = [
    { name: "Done today", rows: by((o) => o.status === "done" && !!o.doneAt && new Date(o.doneAt).toDateString() === today) },
    { name: "Cancelled or skipped", rows: by((o) => o.status === "failed" && !needsDecision(o)) },
  ];
  const list = (g: { name: string; rows: AdminOrder[] }) => g.rows.length > 0 && (
    <div key={g.name}>
      <Title n={g.rows.length}>{g.name}</Title>
      <Card className="p-2">{g.rows.map((o) => <OrderRow key={o.id} o={o} now={now} onOpen={onOpen} />)}</Card>
    </div>
  );
  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2 lg:gap-8">
      <div className="grid grid-cols-1 gap-6">{live.map(list)}{!live.some((g) => g.rows.length) && <Card className="text-[17px]">Nothing is waiting to print.</Card>}</div>
      <div className="grid grid-cols-1 gap-6">{over.map(list)}</div>
    </div>
  );
}
