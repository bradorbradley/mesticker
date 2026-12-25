"use client";

import { useState } from "react";
import { ChevronRight, CircleCheck, Copy, ExternalLink, RotateCw } from "lucide-react";
import type { AiCard, Got, Home as HomeData, Money, Site, Visits } from "@/lib/admin/home";
import { LINKS } from "@/lib/admin/links";
import { cn } from "@/lib/utils";
import { Bars } from "./bars";
import { ago, Badge, Big, Button, Card, Choice, day, Loading, money, Out, Panel, plural, Sorry, Title } from "./bits";

export interface Todo { id: string; text: string; more?: string; go: () => void }
export type Days = "7" | "30";

/** Everything at a glance: what needs you, money, visitors, credits, and the site itself. */
export default function Home({ data, error, busy, days, setDays, again, todo, now, onNumbers, onBalance }: {
  data: HomeData | null; error: string | null; busy: boolean; days: Days; setDays: (d: Days) => void; again: () => void; todo: Todo[] | null; now: number; onNumbers: () => void; onBalance: (dollars: number) => Promise<string | null>;
}) {
  const low = data?.ai.filter((a) => a.needed && (a.state === "empty" || a.state === "low")) ?? [];
  const list: Todo[] | null = todo && [...low.map((a) => ({ id: a.id, text: a.state === "empty" ? `${a.name} is out of credit` : `${a.name} credit is low`, more: "Top it up so stickers keep drawing", go: () => void window.open(a.link, "_blank", "noopener") })), ...todo];
  return (
    <>
      <Big right={<button onClick={again} disabled={busy} aria-label="Check everything again" className="flex h-11 w-11 items-center justify-center rounded-full bg-[color:var(--paper)] [box-shadow:var(--shadow-pill)]"><RotateCw size={19} className={cn(busy && "animate-spin")} /></button>}>Home</Big>
      {error && <Sorry>{error}</Sorry>}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2 lg:grid-rows-[auto_1fr] lg:gap-x-8">
        <div className="grid grid-cols-1 gap-6">
          <div>
            <Title n={list?.length || undefined}>Needs you</Title>
            {!list ? <Loading className="h-24" /> : !list.length ? <Card className="flex items-center gap-3 text-[17px] font-bold"><CircleCheck size={24} className="shrink-0 text-[color:var(--status-ok)]" /> Nothing right now.</Card> : (
              <Card className="p-2">
                {list.map((t) => (
                  <button key={t.id} onClick={t.go} className="flex w-full items-center gap-3 rounded-[20px] p-3 text-left transition hover:bg-[color:var(--liner)]">
                    <span className="min-w-0 flex-1"><b className="block text-[17px] font-extrabold leading-snug">{t.text}</b>{t.more && <span className="block truncate text-[15px] text-[color:var(--ink-soft)]">{t.more}</span>}</span>
                    <ChevronRight size={20} className="shrink-0 text-[color:var(--pop-pink)]" />
                  </button>
                ))}
              </Card>
            )}
          </div>
          <div>
            <Title>Credits</Title>
            {!data ? <Loading className="h-52" /> : <Card className="grid grid-cols-1 gap-5">{data.ai.map((a) => <Credit key={a.id} a={a} now={now} onBalance={a.id === "openai" ? onBalance : undefined} />)}</Card>}
          </div>
        </div>
        <div className="grid grid-cols-1 gap-6 lg:row-span-2">
          <Choice label="Which days" on={days} pick={setDays} all={[{ id: "7", name: "7 days" }, { id: "30", name: "30 days" }]} />
          <div>
            <Title>Money</Title>
            {!data ? <Loading className="h-44" /> : <MoneyCard got={data.money} onNumbers={onNumbers} />}
          </div>
          <div>
            <Title>Visitors</Title>
            {!data ? <Loading className="h-72" /> : <VisitsCard got={data.visits} />}
          </div>
        </div>
        <div>
          <Title>Site and Claude</Title>
          {!data ? <Loading className="h-52" /> : <SiteCard got={data.site} now={now} />}
        </div>
      </div>
      {data && <p className="mt-6 px-1 text-[14px] text-[color:var(--ink-soft)]">Checked {ago(data.at, now)}.</p>}
    </>
  );
}

const WORD: Record<AiCard["state"], { is: "ok" | "wait" | "problem"; word: string }> = {
  ok: { is: "ok", word: "Working" }, low: { is: "wait", word: "Low" }, empty: { is: "problem", word: "Out of credit" }, trouble: { is: "problem", word: "Not working" }, unknown: { is: "wait", word: "No news" },
};

function Credit({ a, now, onBalance }: { a: AiCard; now: number; onBalance?: (dollars: number) => Promise<string | null> }) {
  const [typing, setTyping] = useState(false);
  const w = WORD[a.state];
  const story =
    a.left && a.id === "eleven" ? `${a.left.text}${a.left.note ? `, new ones ${day(a.left.note, now)}` : ""}`
    : a.state === "ok" || a.state === "low" ? (a.at ? `Last worked ${ago(a.at, now)}` : "Working")
    : a.state === "empty" ? `Refused ${a.at ? ago(a.at, now) : "lately"}`
    : a.state === "trouble" ? `Failed ${a.at ? ago(a.at, now) : "lately"}`
    : a.why ?? "Hasn't been used since this page started watching";
  const typed = a.left && a.id !== "eleven" ? `${a.left.text}${a.left.note ? `, typed ${day(a.left.note, now)}` : ""}` : null;
  return (
    <div className="border-b border-[color:var(--hairline)] pb-5 last:border-0 last:pb-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><b className="block text-[17px] font-extrabold">{a.name}</b><span className="block text-[15px] leading-snug text-[color:var(--ink-soft)]">{a.does}</span></div>
        <Badge is={!a.needed && a.state === "empty" ? "wait" : w.is}>{w.word}</Badge>
      </div>
      {a.left?.part != null && <div className="mt-3 h-2.5 rounded bg-[color:var(--blush)]" role="img" aria-label={a.left.text}><div className="h-full rounded bg-[color:var(--cut-line)]" style={{ width: `${Math.min(100, Math.max(2, a.left.part * 100))}%` }} /></div>}
      <p className="mt-2 text-[15px] leading-snug">{typed && <b className="block">{typed}</b>}{story}{a.spent30 != null && <span className="block text-[color:var(--ink-soft)]">{money(Math.round(a.spent30 * 100))} spent in 30 days</span>}</p>
      {a.id !== "eleven" && !a.left && a.state !== "empty" && <p className="mt-1 text-[14px] leading-snug text-[color:var(--ink-soft)]">{a.name} won&apos;t tell this page your balance. See it on their site.</p>}
      <div className="mt-3 flex flex-wrap gap-2.5">
        <Out href={a.link}>{a.id === "eleven" ? "Open ElevenLabs" : a.state === "empty" || a.state === "low" ? "Top up" : "Check or top up"} <ExternalLink size={16} /></Out>
        {onBalance && <Button look="row" onClick={() => setTyping(true)}>{a.left ? "Type it again" : "Type my balance"}</Button>}
      </div>
      {typing && onBalance && <BalancePanel save={onBalance} onClose={() => setTyping(false)} counts={a.spent30 != null} />}
    </div>
  );
}

function BalancePanel({ save, onClose, counts }: { save: (dollars: number) => Promise<string | null>; onClose: () => void; counts: boolean }) {
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    const n = Number(v.replace(/[$,\s]/g, ""));
    if (!v.trim() || !Number.isFinite(n) || n < 0) return setError("Type it as a number, like 20.");
    setBusy(true);
    const why = await save(n);
    setBusy(false);
    if (why) setError(why);
    else onClose();
  };
  return (
    <Panel title="What does OpenAI say you have?" onClose={onClose}>
      <p className="text-[16px] leading-snug">{counts ? "This page takes off what you spend from then on, so type it again after you top up." : "This page remembers it with today's date. It can't count down by itself yet."}</p>
      <label className="mt-4 block text-[15px] font-bold">Balance ($)<input value={v} onChange={(e) => setV(e.target.value)} inputMode="decimal" placeholder="20" className="mt-1 h-12 w-full rounded-[18px] border-2 border-dashed border-[color:var(--cut-line)] bg-[color:var(--paper)] px-3.5 text-[17px]" /></label>
      {error && <p role="alert" className="mt-3 text-[15px] font-bold text-[color:var(--status-problem)]">{error}</p>}
      <Button className="mt-5 w-full" busy={busy} onClick={go}>Save</Button>
    </Panel>
  );
}

/** A key this page needs that isn't in Vercel yet: what to do, ready to copy. */
function NeedsKey({ name, what, steps }: { name: string; what: string; steps: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <p className="text-[17px] font-bold leading-snug">{what}</p>
      <ol className="mt-3 grid list-decimal gap-2.5 pl-5 text-[16px] leading-snug marker:font-extrabold">{steps}
        <li>Add it in <a href={LINKS.vercelKeys} target="_blank" rel="noreferrer" className="font-extrabold text-[color:var(--pop-pink)] underline underline-offset-2">Vercel</a> with this name, then redeploy.</li>
      </ol>
      <button onClick={() => navigator.clipboard?.writeText(name).then(() => setCopied(true), () => {})} className="mt-3 flex min-h-11 w-full items-center justify-between gap-3 rounded-2xl bg-[color:var(--liner)] px-4 py-3 text-left"><code className="min-w-0 break-all text-[14px] font-bold">{name}</code><span className="flex shrink-0 items-center gap-1.5 text-[15px] font-extrabold text-[color:var(--pop-pink)]"><Copy size={16} />{copied ? "Copied" : "Copy"}</span></button>
    </>
  );
}

function MoneyCard({ got, onNumbers }: { got: Got<Money>; onNumbers: () => void }) {
  const m = got.ok ? got.is : null;
  return (
    <Card>
      {m ? (
        <>
          <b className="block font-display text-[50px] font-extrabold leading-none tracking-tight">{money(m.taken - m.refunded)}</b>
          <p className="mt-2 text-[16px] text-[color:var(--ink-soft)]">{m.payments ? `${plural(m.payments, "payment")}${m.more ? " or more" : ""} in Stripe${m.refunded ? `, after ${money(m.refunded)} refunded` : ""}.` : "No payments in Stripe."} Your own test orders count too.</p>
          <p className="mt-3 text-[16px] font-bold">{money(m.ready)} ready to pay out{m.coming ? `, ${money(m.coming)} on the way` : ""}.</p>
          {m.test && <p className="mt-2"><Badge is="wait">Stripe is in test mode</Badge></p>}
        </>
      ) : <p className="text-[17px] leading-snug">{!got.ok && got.off ? "Stripe isn't connected here." : `Couldn't read Stripe. ${got.ok ? "" : got.failed}`}</p>}
      <div className="mt-4 flex flex-wrap gap-2.5">
        <Out href={LINKS.stripe}>Payments <ExternalLink size={16} /></Out>
        <Out href={LINKS.stripeBalance}>Payouts <ExternalLink size={16} /></Out>
        <Button look="row" onClick={onNumbers}>Sales and printing</Button>
      </div>
    </Card>
  );
}

function VisitsCard({ got }: { got: Got<Visits> }) {
  const v = got.ok ? got.is : null;
  if (!v) {
    return (
      <Card>
        {!got.ok && got.off
          ? <NeedsKey name={got.off} what="One key from PostHog and your visitors show here." steps={<li>Make a key in <a href={LINKS.posthogKey} target="_blank" rel="noreferrer" className="font-extrabold text-[color:var(--pop-pink)] underline underline-offset-2">PostHog</a>. The only permission it needs is <b>Query, Read</b>.</li>} />
          : <p className="text-[17px] leading-snug">Couldn&apos;t read PostHog. {got.ok ? "" : got.failed}</p>}
        <Out href={LINKS.posthog} className="mt-4">Open PostHog <ExternalLink size={16} /></Out>
      </Card>
    );
  }
  const top = Math.max(1, ...v.from.map((f) => f.people));
  return (
    <Card>
      <b className="block font-display text-[50px] font-extrabold leading-none tracking-tight">{v.people.toLocaleString("en-US")}</b>
      <p className="mt-2 text-[16px] text-[color:var(--ink-soft)]">{v.people === 1 ? "visitor" : "visitors"}, {plural(v.views, "page")} looked at. Some are robots.</p>
      <Bars bars={v.days.map((d) => ({ key: d.key, value: d.people }))} say={(n) => plural(n, "visitor")} className="h-28" />
      <h3 className="mb-1 mt-6 font-display text-[19px] font-extrabold">How far they got</h3>
      <ol>
        {v.steps.map((s) => (
          <li key={s.name} className="flex items-center justify-between gap-3 border-b border-[color:var(--hairline)] py-2 text-[16px] last:border-0"><span>{s.name}</span><b>{s.people}</b></li>
        ))}
      </ol>
      <p className="mt-1.5 text-[14px] text-[color:var(--ink-soft)]">Everything after &quot;Visited&quot; is counted from Dec 25, 2026.</p>
      {v.from.length > 0 && (
        <>
          <h3 className="mb-2.5 mt-6 font-display text-[19px] font-extrabold">Where from</h3>
          <div className="grid grid-cols-1 gap-3">
            {v.from.map((f) => (
              <div key={f.name}>
                <p className="flex justify-between gap-3 text-[16px]"><span>{f.name}</span><b>{f.people}</b></p>
                <div className="mt-1 h-2.5 rounded bg-[color:var(--blush)]"><div className="h-full rounded bg-[color:var(--cut-line)]" style={{ width: `${(f.people / top) * 100}%` }} /></div>
              </div>
            ))}
          </div>
        </>
      )}
      <Out href={LINKS.posthog} className="mt-5">Open PostHog <ExternalLink size={16} /></Out>
    </Card>
  );
}

function SiteCard({ got, now }: { got: Got<Site>; now: number }) {
  const [all, setAll] = useState(false);
  const s = got.ok ? got.is : null;
  const waiting = s?.waiting ?? [];
  return (
    <Card>
      {s ? (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0"><b className="block text-[17px] font-extrabold">Newest change</b><span className="block text-[15px] leading-snug text-[color:var(--ink-soft)]">{s.message}{s.at ? `, ${ago(s.at, now)}` : ""}</span></div>
            {s.build === "failure" ? <Badge is="problem">Didn&apos;t go live</Badge> : s.build === "pending" ? <Badge is="wait">Going live</Badge> : s.live || s.build === "success" ? <Badge is="ok">Live</Badge> : <Badge is="wait">Not sure</Badge>}
          </div>
          {s.waiting && (
            <div className="mt-5">
              <h3 className="mb-1 font-display text-[19px] font-extrabold">Built, waiting for your yes</h3>
              {!waiting.length && <p className="text-[16px] text-[color:var(--ink-soft)]">Nothing is waiting.</p>}
              {waiting.slice(0, all ? undefined : 3).map((p) => (
                <a key={p.n} href={p.url} target="_blank" rel="noreferrer" className="flex min-h-11 items-center justify-between gap-3 border-b border-[color:var(--hairline)] py-2.5 text-[16px] last:border-0"><span className="min-w-0 leading-snug">{p.title}</span><span className="shrink-0 text-[14px] text-[color:var(--ink-soft)]">{day(p.at, now)}</span></a>
              ))}
              {waiting.length > 3 && !all && <button onClick={() => setAll(true)} className="min-h-11 text-[15px] font-extrabold text-[color:var(--pop-pink)]">See all {waiting.length}</button>}
            </div>
          )}
        </>
      ) : <p className="text-[17px] leading-snug">Couldn&apos;t read what&apos;s being built. {got.ok ? "" : got.failed}</p>}
      <div className="mt-4 flex flex-wrap gap-2.5">
        <Out href={LINKS.claude}>Claude Code <ExternalLink size={16} /></Out>
        <Out href={LINKS.vercel}>Vercel <ExternalLink size={16} /></Out>
        <Out href={LINKS.vercelLogs}>Site logs <ExternalLink size={16} /></Out>
        <Out href={LINKS.vercelKeys}>Keys <ExternalLink size={16} /></Out>
        <Out href={LINKS.github}>GitHub <ExternalLink size={16} /></Out>
        <Out href={LINKS.resend}>Emails sent <ExternalLink size={16} /></Out>
      </div>
    </Card>
  );
}
