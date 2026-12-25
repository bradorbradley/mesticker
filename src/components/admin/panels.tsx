"use client";

import { useState } from "react";
import { Check, ChevronRight, Copy } from "lucide-react";
import { mayHaveComeOut, needsDecision, plainReason, wasCancelled, type AdminMail, type AdminOrder } from "@/lib/admin/rules";
import type { Act } from "./admin-app";
import { ago, Button, clock, day, money, Panel, Pic, plural } from "./bits";

/** One thing at a time: a tap that spends paper or stops a print asks once more, in the same spot. */
function useSteps(act: Act, on: "order" | "mail", id: string) {
  const [busy, setBusy] = useState<string | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  const run = async (action: string, more: { nothingCameOut?: boolean; confirmed?: boolean } = {}) => {
    setBusy(action);
    await act({ on, id, action, ...more });
    setBusy(null);
    setSure(null);
  };
  return { busy, sure, setSure, run };
}

const Confirm = ({ text, yes, busy, onYes, onNo, danger }: { text: string; yes: string; busy: boolean; onYes: () => void; onNo: () => void; danger?: boolean }) => (
  <div className="mt-5">
    <p className="mb-3 text-[17px] font-bold leading-snug">{text}</p>
    <div className="grid gap-2.5">
      <Button look={danger ? "stop" : "main"} busy={busy} onClick={onYes}>{yes}</Button>
      <Button look="second" disabled={busy} onClick={onNo}>Never mind</Button>
    </div>
  </div>
);

/** Asked before any print that could already be sitting in the tray. */
export function TrayQuestion({ order: o, act, onClose }: { order: AdminOrder; act: Act; onClose: () => void }) {
  const { busy, run } = useSteps(act, "order", o.id);
  const many = o.sheets > 1;
  return (
    <Panel title={many ? `Did all ${o.sheets} sheets come out?` : "Did it come out?"} onClose={onClose}>
      <div className="flex items-center gap-4">
        <Pic src={o.preview} w={480} className="h-36 w-[100px] rounded-2xl" />
        <p className="text-[17px] leading-snug">Look in the printer&apos;s tray for {o.name ? <b>{o.name}</b> : "this one"}.{many && <span className="mt-2 block text-[15px] text-[color:var(--ink-soft)]">If some are missing, it may print all {o.sheets} again.</span>}</p>
      </div>
      <div className="mt-5 grid gap-2.5">
        <Button look="second" busy={busy === "cameOut"} disabled={!!busy} onClick={() => run("cameOut")}>{many ? `Yes, all ${o.sheets}` : "Yes, it's there"}</Button>
        <Button busy={busy === "retry"} disabled={!!busy} onClick={() => run("retry", { nothingCameOut: true })}>No, print it again</Button>
      </div>
    </Panel>
  );
}

export function OrderPanel({ order: o, now, act, onClose, onTray }: { order: AdminOrder; now: number; act: Act; onClose: () => void; onTray: () => void }) {
  const { busy, sure, setSure, run } = useSteps(act, "order", o.id);
  const from = o.kind === "mail" ? "Mail order" : o.kind === "studio" ? "Your own print" : o.pay === "card" ? "Booth, paid" : o.pay === "free" ? "Booth, free" : "Booth, not paid yet";
  const state =
    o.status === "queued" ? (o.pay === "unpaid" ? "It prints as soon as they pay." : `Waiting since ${clock(o.createdAt)}`)
    : o.status === "printing" ? `Started ${clock(o.claimedAt ?? o.createdAt)}`
    : o.status === "done" ? `Done at ${clock(o.doneAt ?? o.createdAt)}`
    : wasCancelled(o) ? "You cancelled it." : plainReason(o);
  return (
    <Panel title={o.name ?? "No name"} onClose={onClose}>
      <div className="flex items-center gap-4">
        <Pic src={o.preview} w={480} className="h-44 w-[122px] rounded-2xl" />
        <p className="text-[17px] leading-relaxed">{plural(o.sheets, "sheet")}<br />{from}<br />{state}{o.status === "failed" && <><br /><span className="text-[color:var(--ink-soft)]">{ago(o.doneAt ?? o.createdAt, now)}</span></>}</p>
      </div>
      {sure === "cancel" ? (
        <Confirm danger yes="Yes, cancel it" text={`${o.status === "printing" ? "The sheet on the printer still finishes." : "It won't print."}${o.pay === "card" ? " This doesn't give their money back." : ""}`} busy={busy === "cancel"} onYes={() => run("cancel", { confirmed: true })} onNo={() => setSure(null)} />
      ) : sure === "reprint" ? (
        <Confirm yes={`Print ${plural(o.sheets, "sheet")}`} text="This prints another copy." busy={busy === "reprint"} onYes={() => run("reprint", { confirmed: true })} onNo={() => setSure(null)} />
      ) : (
        <div className="mt-5 grid gap-2.5">
          {o.status === "queued" && o.pay !== "unpaid" && <Button busy={busy === "front"} disabled={!!busy} onClick={() => run("front")}>Print this one next</Button>}
          {o.status === "failed" && o.pay !== "unpaid" && <Button busy={busy === "retry"} disabled={!!busy} onClick={() => (mayHaveComeOut(o) ? onTray() : run("retry"))}>Print again</Button>}
          {needsDecision(o) && <Button look="second" busy={busy === "skip"} disabled={!!busy} onClick={() => run("skip")}>Skip</Button>}
          {o.status === "done" && <Button look="second" onClick={() => setSure("reprint")}>Print another copy</Button>}
          {(o.status === "queued" || o.status === "printing") && <Button look="stop" disabled={!!busy} onClick={() => setSure("cancel")}>Cancel this order</Button>}
        </div>
      )}
    </Panel>
  );
}

export function MailPanel({ mail: m, act, onClose, onPerson }: { mail: AdminMail; act: Act; onClose: () => void; onPerson: (id: string) => void }) {
  const { busy, sure, setSure, run } = useSteps(act, "mail", m.id);
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard?.writeText(m.address.join("\n")).then(() => setCopied(true), () => {});
  return (
    <Panel title={m.name ?? "Mail order"} onClose={onClose}>
      <p className="text-[17px]">{plural(m.sheets, "sheet")}, {money(m.amount)}</p>
      <p className="text-[15px] text-[color:var(--ink-soft)]">Paid {day(m.paidAt)}{m.shippedAt ? `, mailed ${day(m.shippedAt)}` : ""}</p>
      <div className="mt-4 flex gap-4 overflow-x-auto pb-1">
        {(m.lines.length ? m.lines : [{ label: "", qty: m.sheets, preview: m.preview }]).map((l, i) => (
          <figure key={i} className="w-[104px] shrink-0">
            <Pic src={l.preview} className="h-[150px] w-[104px] rounded-2xl" />
            <figcaption className="mt-1.5 truncate text-[14px] font-bold">{l.qty > 1 ? `${l.qty}× ` : ""}{l.label}</figcaption>
          </figure>
        ))}
      </div>
      <button onClick={copy} disabled={!m.address.length} className="mt-4 flex w-full items-center justify-between gap-3 rounded-2xl bg-[color:var(--liner)] p-4 text-left">
        <span className="whitespace-pre-line text-[17px] font-bold leading-snug">{m.address.join("\n") || "No address"}</span>
        {m.address.length > 0 && <span className="flex shrink-0 items-center gap-1.5 text-[15px] font-extrabold text-[color:var(--pop-pink)]">{copied ? <><Check size={17} /> Copied</> : <><Copy size={17} /> Copy</>}</span>}
      </button>
      {m.email && <a href={`mailto:${m.email}`} className="mt-3 block truncate px-1 text-[15px] font-bold text-[color:var(--ink-soft)] underline underline-offset-2">{m.email}</a>}
      {m.owner && <button onClick={() => onPerson(m.owner!)} className="mt-1 flex min-h-11 items-center gap-1 px-1 text-[15px] font-extrabold text-[color:var(--pop-pink)]">See this customer <ChevronRight size={17} /></button>}
      {sure === "printAgain" ? (
        <Confirm yes={`Print ${plural(m.sheets, "sheet")}`} text="You already sent this one. This prints another copy." busy={busy === "printAgain"} onYes={() => run("printAgain", { confirmed: true })} onNo={() => setSure(null)} />
      ) : (
        <div className="mt-5 grid gap-2.5">
          {m.status === "paid" && <Button busy={busy === "print"} disabled={!!busy} onClick={() => run("print")}>Print</Button>}
          {m.status === "printing" && <Button busy={busy === "shipped"} disabled={!!busy} onClick={() => run("shipped")}>I shipped it</Button>}
          {m.status === "printing" && <Button look="second" disabled={!!busy} onClick={() => setSure("printAgain")}>Print another copy</Button>}
          {m.status !== "paid" && <Button look="second" busy={busy === "undo"} disabled={!!busy} onClick={() => run("undo")}>Move back to print</Button>}
        </div>
      )}
    </Panel>
  );
}
