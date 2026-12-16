"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Printer, Undo2 } from "lucide-react";
import type { MailOrder } from "@/lib/studio";
import { cn } from "@/lib/utils";

const TABS = [
  { id: "todo", label: "To print", match: (o: MailOrder) => o.status === "paid" },
  { id: "ship", label: "To mail", match: (o: MailOrder) => o.status === "printing" },
  { id: "done", label: "Shipped", match: (o: MailOrder) => o.status === "shipped" },
] as const;

/** The owner's list of paid mail orders: print each one, then mark it mailed. */
export default function MailQueue({ k, orders }: { k: string; orders: MailOrder[] }) {
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("todo");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const act = async (id: string, action: "print" | "shipped" | "undo") => {
    setBusy(id + action);
    setError(null);
    const r = await fetch("/api/me/mail", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ k, id, action }) });
    if (!r.ok) setError((await r.json().catch(() => ({}))).error ?? "Failed");
    setBusy(null);
    router.refresh();
  };
  const shown = orders.filter(TABS.find((t) => t.id === tab)!.match);
  return (
    <main className="mx-auto min-h-dvh max-w-md bg-[#f7f2ff] px-4 pb-16 pt-5 text-[#1d1530]">
      <h1 className="font-display text-[26px] font-bold">Mail orders 📬</h1>
      <p className="text-[13px] text-[#7a7190]">Paid sheets to print yourself and mail. Bookmark this page, it&apos;s private.</p>
      <div className="mt-3 flex gap-2">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className={cn("rounded-full px-3 py-1.5 text-[13px] font-extrabold", tab === t.id ? "bg-[#1d1530] text-white" : "bg-white text-[#7a7190] ring-1 ring-[#eee8ff]")}>
            {t.label} · {orders.filter(t.match).length}
          </button>
        ))}
      </div>
      {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
      {!shown.length && <p className="mt-10 text-center text-[14px] text-[#8b84a0]">Nothing here.</p>}
      <div className="mt-4 grid gap-3">
        {shown.map((o) => {
          const a = o.ship?.address ?? {};
          return (
            <div key={o.sessionId} className="flex gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-black/5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {o.preview ? <a href={o.preview} target="_blank" rel="noreferrer"><img src={o.preview} alt="" className="w-24 rounded-lg border object-contain" /></a> : <div className="w-24 rounded-lg bg-[#f3eefc]" />}
              <div className="min-w-0 flex-1 text-[13px]">
                <div className="flex items-baseline justify-between">
                  <b className="text-[16px]">{o.sheets} sheet{o.sheets > 1 ? "s" : ""}</b>
                  <span className="font-bold text-[#7C5CFC]">${((o.amount ?? 0) / 100).toFixed(2)}</span>
                </div>
                <div className="text-[#8b84a0]">{new Date(o.paidAt ?? o.createdAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · {o.email}</div>
                {o.lines?.length ? (
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {o.lines.map((l, i) => (
                      <a key={i} href={l.preview ?? undefined} target="_blank" rel="noreferrer" className="flex items-center gap-1 rounded-lg bg-[#f1ecfb] py-0.5 pl-0.5 pr-2 text-[12px] font-bold">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {l.preview && <img src={l.preview} alt="" className="h-8 w-5 rounded object-cover" />}
                        {l.qty}× {l.label}
                      </a>
                    ))}
                  </div>
                ) : null}
                <div className="mt-1.5 whitespace-pre-line rounded-lg bg-[#faf8ff] p-2 font-semibold leading-snug select-all">
                  {[o.ship?.name, a.line1, a.line2, [a.city, a.state, a.postal_code].filter(Boolean).join(" ")].filter(Boolean).join("\n") || "No address"}
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {o.status !== "shipped" && (
                    <button onClick={() => act(o.sessionId, "print")} disabled={!!busy} className="flex items-center gap-1 rounded-xl bg-[#7C5CFC] px-3 py-2 font-extrabold text-white disabled:opacity-50">
                      {busy === o.sessionId + "print" ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} />} {o.status === "printing" ? "Print again" : "Send to printer"}
                    </button>
                  )}
                  {o.status !== "shipped" && (
                    <button onClick={() => act(o.sessionId, "shipped")} disabled={!!busy} className="flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 font-extrabold text-white disabled:opacity-50">
                      <Check size={14} /> Mailed
                    </button>
                  )}
                  {o.status !== "paid" && (
                    <button onClick={() => act(o.sessionId, "undo")} disabled={!!busy} className="flex items-center gap-1 rounded-xl bg-white px-3 py-2 font-bold text-[#7a7190] ring-1 ring-[#eee8ff] disabled:opacity-50">
                      <Undo2 size={14} /> Back to to-print
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-8 text-center text-[12px] text-[#8b84a0]">&quot;Send to printer&quot; puts it on the station queue (prints like a booth order). Watch it on /booth/admin.</p>
    </main>
  );
}
