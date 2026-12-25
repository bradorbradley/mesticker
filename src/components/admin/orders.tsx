"use client";

import { useState } from "react";
import type { OnlineOrders, Unpaid } from "@/lib/admin/orders";
import type { AdminMail } from "@/lib/admin/rules";
import type { Act, Open } from "./admin-app";
import { ago, Big, Card, Choice, Loading, money, Pic, plural, Sorry, Title } from "./bits";
import { MailRow } from "./queue";

type View = "do" | "sent" | "open";

/** Orders from the website and Instagram: print, pack, mail. The booth's own prints are under Printer. */
export default function Orders({ all, live, error, now, onOpen, act, onPerson }: {
  all: OnlineOrders | null; live: AdminMail[] | null; error: string | null; now: number; onOpen: (o: Open) => void; act: Act; onPerson: (id: string) => void;
}) {
  const [view, setView] = useState<View>("do");
  if (!all || !live) return <><Big>Online orders</Big>{error ? <Sorry>{error}</Sorry> : <Loading />}</>;
  // the live list knows first what changed
  const fresh = new Map(live.map((m) => [m.id, m]));
  const orders = [...live.filter((m) => !all.orders.some((o) => o.id === m.id)), ...all.orders.map((o) => fresh.get(o.id) ?? o)];
  const of = (s: AdminMail["status"]) => orders.filter((o) => o.status === s);
  const print = of("paid").sort((a, b) => a.paidAt.localeCompare(b.paidAt)), pack = of("printing"), sent = of("shipped");
  const list = (name: string, rows: AdminMail[]) => rows.length > 0 && (
    <div key={name}>
      <Title n={rows.length}>{name}</Title>
      <Card className="p-2">{rows.map((m) => <MailRow key={m.id} m={m} now={now} onOpen={onOpen} act={act} />)}</Card>
    </div>
  );
  return (
    <>
      <Big>Online orders</Big>
      {error && <Sorry>{error}</Sorry>}
      <Choice label="Which orders" className="mb-5" on={view} pick={setView} all={[{ id: "do", name: "To do", n: print.length + pack.length }, { id: "sent", name: "Mailed", n: sent.length }, { id: "open", name: "Didn't pay", n: all.unpaid.length }]} />
      <div className="grid grid-cols-1 gap-6 lg:max-w-2xl">
        {view === "do" && (print.length + pack.length ? <>{list("Print these", print)}{list("Pack and mail", pack)}</> : <Card className="text-[17px]">All caught up. Nothing to print or mail.</Card>)}
        {view === "sent" && (sent.length ? list("Mailed", sent) : <Card className="text-[17px]">Nothing mailed yet.</Card>)}
        {view === "open" && (
          all.unpaid.length ? (
            <div>
              <p className="mb-3 px-1 text-[15px] leading-snug text-[color:var(--ink-soft)]">They opened the checkout in the last two weeks and didn&apos;t pay. One line per person.</p>
              <Card className="p-2">{all.unpaid.map((u) => <Left key={u.id} u={u} now={now} onPerson={onPerson} />)}</Card>
            </div>
          ) : <Card className="text-[17px]">Nobody left the checkout without paying.</Card>
        )}
        {all.more && view === "sent" && <p className="px-1 text-[14px] text-[color:var(--ink-soft)]">These are the newest 300. Older ones are in Stripe.</p>}
      </div>
    </>
  );
}

const Left = ({ u, now, onPerson }: { u: Unpaid; now: number; onPerson: (id: string) => void }) => (
  <button onClick={() => onPerson(u.owner)} className="flex w-full items-center gap-3.5 rounded-[20px] p-2.5 text-left transition hover:bg-[color:var(--liner)]">
    <Pic src={u.preview} className="h-[60px] w-11" />
    <span className="min-w-0 flex-1">
      <b className="block truncate text-[17px] font-extrabold">{u.email ?? "No email yet"}</b>
      <span className="block text-[15px] text-[color:var(--ink-soft)]">{plural(u.sheets, "sheet")}, {money(u.amount)}</span>
    </span>
    <span className="shrink-0 text-[14px] text-[color:var(--ink-soft)]">{ago(u.at, now)}</span>
  </button>
);
