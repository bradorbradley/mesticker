"use client";

import { useCallback, useEffect, useState } from "react";
import { RotateCw } from "lucide-react";
import type { Metrics, Range } from "@/lib/admin/metrics-math";
import { cn } from "@/lib/utils";
import { Bars } from "./bars";
import { call, Card, money, plural, Title } from "./bits";

const RANGES: { id: Range; name: string }[] = [
  { id: "today", name: "Today" },
  { id: "7d", name: "7 days" },
  { id: "30d", name: "30 days" },
  { id: "event", name: "Last party" },
];

export default function Numbers() {
  const [range, setRange] = useState<Range>("7d");
  const [got, setGot] = useState<Partial<Record<Range, Metrics | null>>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (r: Range, fresh = false) => {
    setBusy(true);
    setError(null);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const { numbers } = await call<{ numbers: Metrics | null }>(`/api/admin/numbers?range=${r}&tz=${encodeURIComponent(tz)}${fresh ? "&fresh=1" : ""}`);
      setGot((g) => ({ ...g, [r]: numbers }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't load.");
    }
    setBusy(false);
  }, []);
  useEffect(() => { void load(range); }, [range, load]);
  const m = got[range];

  return (
    <>
      <div className="mb-4 flex items-center justify-between px-1">
        <h1 className="font-display text-[32px] font-extrabold leading-none">Numbers</h1>
        <button onClick={() => load(range, true)} disabled={busy} aria-label="Count again" className="flex h-11 w-11 items-center justify-center rounded-full bg-[color:var(--paper)] [box-shadow:var(--shadow-pill)]"><RotateCw size={19} className={cn(busy && "animate-spin")} /></button>
      </div>
      <div className="mb-5 flex rounded-full bg-[color:var(--paper)] p-1 [box-shadow:var(--shadow-pill)] lg:max-w-md" role="group" aria-label="Which days">
        {RANGES.map((r) => (
          <button key={r.id} onClick={() => setRange(r.id)} aria-pressed={range === r.id} className={cn("h-10 flex-1 whitespace-nowrap rounded-full text-[15px] font-extrabold", range === r.id ? "bg-[color:var(--ink)] text-[color:var(--paper)]" : "text-[color:var(--ink-soft)]")}>{r.name}</button>
        ))}
      </div>
      {error && <p role="alert" className="mb-4 rounded-2xl bg-[color:var(--paper)] [box-shadow:var(--shadow-card)] px-4 py-3 text-[15px] font-bold text-[color:var(--status-problem)]">{error}</p>}
      {m === undefined ? !error && <div className="h-80 animate-pulse rounded-3xl bg-[color:var(--blush)]" aria-label="Loading" />
        : m === null ? <Card className="text-[17px]">The database is off, so there&apos;s nothing to count.</Card>
        : range === "event" && !m.event ? <Card className="text-[17px]">No parties yet.</Card>
        : <Body m={m} />}
    </>
  );
}

function Body({ m }: { m: Metrics }) {
  const tile = (value: string, name: string, more?: string) => (
    <div>
      <b className="block font-display text-[27px] font-extrabold leading-tight">{value}</b>
      <span className="block text-[15px] text-[color:var(--ink-soft)]">{name}</span>
      {more && <span className="block text-[14px] text-[color:var(--ink-soft)]">{more}</span>}
    </div>
  );
  const top = Math.max(1, ...m.styles.map((s) => s.n));
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2 lg:gap-8">
      <Card className="lg:col-span-2">
        {m.event && <p className="mb-1 text-[16px] font-bold">{m.event}</p>}
        <b className="block font-display text-[50px] font-extrabold leading-none tracking-tight">{money(m.revenue)}</b>
        <p className="mt-2 text-[16px] text-[color:var(--ink-soft)]">{m.orders ? `${plural(m.orders, "paid order")}. ${money(m.boothRevenue)} at the booth, ${money(m.mailRevenue)} by mail.` : "No paid orders."}</p>
        {m.bars.length > 1 && <Bars bars={m.bars.map((b) => ({ key: b.key, value: b.cents, more: plural(b.orders, "order") }))} say={money} />}
      </Card>
      <div>
        <Title>Printing</Title>
        <Card className="grid grid-cols-2 gap-x-4 gap-y-5">
          {tile(String(m.sheets), "sheets printed", "free ones too")}
          {tile(m.failRate == null ? "–" : `${Math.round(m.failRate * 100)}%`, "prints failed", m.failRate == null ? "nothing printed" : `${m.failed} of them`)}
          {tile(m.sheetSeconds == null ? "–" : `${(m.sheetSeconds / 60).toFixed(1)} min`, "for one sheet", m.sheetSeconds == null ? "nothing to time" : "typical")}
          {tile(m.waitSeconds == null ? "–" : m.waitSeconds < 60 ? "< 1 min" : `${Math.round(m.waitSeconds / 60)} min`, "wait to start", m.waitSeconds == null ? "nothing to time" : "typical, at the booth")}
        </Card>
      </div>
      <div>
        <Title>People</Title>
        <Card className="grid grid-cols-2 gap-x-4 gap-y-5">
          {tile(String(m.made), "made stickers")}
          {tile(String(m.bought), "of them bought", m.made ? `${Math.round((m.bought / m.made) * 100)}%` : undefined)}
          {tile(m.average == null ? "–" : money(m.average), "average order")}
        </Card>
      </div>
      {m.styles.length > 0 && (
        <div>
          <Title>Top styles</Title>
          <Card className="grid gap-3.5">
            {m.styles.map((s) => (
              <div key={s.name}>
                <p className="flex justify-between text-[16px]"><b>{s.name}</b><span>{s.n}</span></p>
                <div className="mt-1.5 h-2.5 rounded bg-[color:var(--blush)]"><div className="h-full rounded bg-[color:var(--cut-line)]" style={{ width: `${(s.n / top) * 100}%` }} /></div>
              </div>
            ))}
            <p className="text-[14px] text-[color:var(--ink-soft)]">Sheets made on the website.</p>
          </Card>
        </div>
      )}
      <div>
        <Title>Good to know</Title>
        <ul className="grid gap-1.5 px-1 text-[15px] leading-snug text-[color:var(--ink-soft)]">
          <li>Booth money uses your price list, so discounts don&apos;t show.</li>
          <li>Refunds aren&apos;t taken off. Those are in Stripe.</li>
          <li>Visitors are on Home.</li>
          <li>Free and test orders don&apos;t count as money.</li>
        </ul>
      </div>
    </div>
  );
}
