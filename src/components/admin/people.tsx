"use client";

import { useEffect, useMemo, useState } from "react";
import { AtSign, ExternalLink, Mail, Phone, Search } from "lucide-react";
import type { PersonMore } from "@/lib/admin/people";
import { findPeople, isKnown, type PeopleSort, type Person } from "@/lib/admin/people-math";
import { ago, Badge, Big, call, Card, Choice, day, Loading, money, Out, Panel, Pic, plural, Sorry } from "./bits";

type Who = "known" | "buyers" | "unknown";
const PAGE = 40;
export const personName = (p: Person) => p.name ?? (p.instagram ? `@${p.instagram}` : p.email ?? p.phone ?? "No name yet");

/** Everyone who made or bought stickers: who they are, what they made, what they spent. */
export default function People({ people, error, now, onOpen }: { people: Person[] | null; error: string | null; now: number; onOpen: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [who, setWho] = useState<Who>("known");
  const [sort, setSort] = useState<PeopleSort>("recent");
  const [shown, setShown] = useState(PAGE);
  const rows = useMemo(() => findPeople(people ?? [], q, sort, who), [people, q, sort, who]);
  const known = useMemo(() => (people ?? []).filter(isKnown), [people]);
  if (!people) return <><Big>People</Big>{error ? <Sorry>{error}</Sorry> : <Loading />}</>;
  // the owner's own test orders aren't customers
  const others = known.filter((p) => !p.you), buyers = others.filter((p) => p.orders > 0);
  const fresh = others.filter((p) => now - Date.parse(p.firstAt) < 7 * 86_400_000).length;
  const tile = (value: string, name: string) => <div className="min-w-0"><b className="block font-display text-[27px] font-extrabold leading-tight">{value}</b><span className="block text-[14px] leading-snug text-[color:var(--ink-soft)]">{name}</span></div>;
  return (
    <>
      <Big>People</Big>
      {error && <Sorry>{error}</Sorry>}
      <Card className="mb-4 grid grid-cols-3 gap-3 lg:max-w-2xl">
        {tile(String(others.length), `people, ${fresh} new this week`)}
        {tile(String(buyers.length), "bought something")}
        {tile(money(buyers.reduce((n, p) => n + p.spent, 0)), "spent in all")}
      </Card>
      <div className="mb-4 grid grid-cols-1 gap-3 lg:max-w-2xl">
        <label className="flex h-[52px] items-center gap-2.5 rounded-[18px] bg-[color:var(--paper)] px-4 [box-shadow:var(--shadow-pill)]">
          <Search size={19} className="shrink-0 text-[color:var(--ink-soft)]" />
          <input value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} type="search" placeholder="Name, email, @handle or party" aria-label="Find someone" className="h-full min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-[color:var(--ink-soft)]" />
        </label>
        <Choice label="Who to show" className="lg:max-w-none" on={who} pick={(w) => { setWho(w); setShown(PAGE); }} all={[{ id: "known", name: "Everyone", n: known.length }, { id: "buyers", name: "Buyers", n: known.filter((p) => p.orders).length }, { id: "unknown", name: "No name", n: people.length - known.length }]} />
        <label className="flex items-center justify-between gap-3 px-1 text-[15px] text-[color:var(--ink-soft)]">
          {rows.length === 1 ? "1 person" : `${rows.length} people`}
          <select value={sort} onChange={(e) => setSort(e.target.value as PeopleSort)} aria-label="Order" className="h-11 rounded-full bg-transparent pr-1 text-right text-[15px] font-extrabold text-[color:var(--ink)]">
            <option value="recent">Newest first</option>
            <option value="spent">Spent the most</option>
            <option value="sheets">Made the most</option>
          </select>
        </label>
      </div>
      {!rows.length ? <Card className="text-[17px] lg:max-w-2xl">{q ? "Nobody matches that." : who === "buyers" ? "Nobody has bought yet." : "Nobody here yet."}</Card> : (
        <Card className="p-2 lg:max-w-2xl">
          {rows.slice(0, shown).map((p) => (
            <button key={p.id} onClick={() => onOpen(p.id)} className="flex w-full items-center gap-3.5 rounded-[20px] p-2.5 text-left transition hover:bg-[color:var(--liner)]">
              <Pic src={p.preview} className="h-[60px] w-11" />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2"><b className="truncate text-[17px] font-extrabold">{personName(p)}</b>{p.you && <Badge is="wait">You</Badge>}</span>
                <span className="block truncate text-[15px] leading-snug text-[color:var(--ink-soft)]">{[p.from[0], ago(p.lastAt, now)].filter(Boolean).join(", ")}</span>
              </span>
              <span className="shrink-0 text-right text-[14px] leading-snug text-[color:var(--ink-soft)]">
                <b className="block text-[17px] text-[color:var(--ink)]">{p.spent ? money(p.spent) : p.orders ? "Free" : "–"}</b>
                {plural(p.sheets, "sheet")}
              </span>
            </button>
          ))}
          {rows.length > shown && <button onClick={() => setShown(shown + PAGE)} className="h-12 w-full text-[15px] font-extrabold text-[color:var(--pop-pink)]">Show more</button>}
        </Card>
      )}
      <p className="mt-3 px-1 text-[14px] leading-snug text-[color:var(--ink-soft)] lg:max-w-2xl">Booth money uses your price list. Refunds aren&apos;t taken off.</p>
    </>
  );
}

const STATUS: Record<string, string> = { paid: "To print", printing: "At the printer", shipped: "Mailed", queued: "Waiting", done: "Printed", failed: "Didn't print" };

export function PersonPanel({ person: p, now, onClose }: { person: Person; now: number; onClose: () => void }) {
  const [more, setMore] = useState<PersonMore | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    call<{ more: PersonMore }>(`/api/admin/people?id=${encodeURIComponent(p.id)}`).then((r) => !gone && setMore(r.more), (e) => !gone && setError(e instanceof Error ? e.message : "That didn't load."));
    return () => { gone = true; };
  }, [p.id]);
  const tile = (value: string, name: string) => <div><b className="block font-display text-[25px] font-extrabold leading-tight">{value}</b><span className="block text-[14px] text-[color:var(--ink-soft)]">{name}</span></div>;
  const row = "flex min-h-11 items-center gap-3 text-[16px] font-bold";
  return (
    <Panel title={personName(p)} onClose={onClose}>
      <p className="text-[15px] leading-snug text-[color:var(--ink-soft)]">{[p.from.join(", "), `since ${day(p.firstAt, now)}`, `last here ${ago(p.lastAt, now)}`].filter(Boolean).join(" · ")}</p>
      <div className="mt-4 grid grid-cols-3 gap-3 rounded-2xl bg-[color:var(--liner)] p-4">
        {tile(money(p.spent), "spent")}
        {tile(String(p.orders), p.orders === 1 ? "order" : "orders")}
        {tile(String(p.sheets), p.sheets === 1 ? "sheet made" : "sheets made")}
      </div>
      {(p.email || p.phone || p.instagram) && (
        <div className="mt-3 px-1">
          {p.email && <a href={`mailto:${p.email}`} className={row}><Mail size={18} className="shrink-0" /><span className="truncate">{p.email}</span></a>}
          {p.phone && <a href={`tel:${p.phone}`} className={row}><Phone size={18} className="shrink-0" />{p.phone}</a>}
          {p.instagram && <a href={`https://www.instagram.com/${encodeURIComponent(p.instagram)}/`} target="_blank" rel="noreferrer" className={row}><AtSign size={18} className="shrink-0" />{p.instagram}</a>}
        </div>
      )}
      {error && <p className="mt-4 text-[15px] font-bold text-[color:var(--status-problem)]">{error}</p>}
      {!more ? !error && <Loading className="mt-4 h-40" /> : (
        <>
          {more.url && <Out look="main" href={more.url} className="mt-4 flex w-full">Open their page <ExternalLink size={17} /></Out>}
          {more.orders.length > 0 && (
            <div className="mt-6">
              <h3 className="mb-1 font-display text-[19px] font-extrabold">Orders</h3>
              {more.orders.map((o) => (
                <p key={o.id} className="flex items-baseline justify-between gap-3 border-b border-[color:var(--hairline)] py-2.5 text-[16px] last:border-0">
                  <span><b>{o.cents ? money(o.cents) : "Free"}</b> <span className="text-[color:var(--ink-soft)]">{plural(o.sheets, "sheet")}, {o.kind === "mail" ? "by mail" : "at the booth"}</span></span>
                  <span className="shrink-0 text-right text-[14px] text-[color:var(--ink-soft)]">{STATUS[o.status] ?? o.status}, {day(o.at, now)}</span>
                </p>
              ))}
            </div>
          )}
          {more.sheets.length > 0 && (
            <div className="mt-6">
              <h3 className="mb-2.5 font-display text-[19px] font-extrabold">Sheets</h3>
              <div className="grid grid-cols-3 gap-3">
                {more.sheets.map((s) => (
                  <figure key={s.id} className="min-w-0">
                    <Pic src={s.preview} className="aspect-[3.9/6.7] w-full" />
                    <figcaption className="mt-1 truncate text-[13px] text-[color:var(--ink-soft)]">{s.title ?? (s.at ? day(s.at, now) : "")}</figcaption>
                  </figure>
                ))}
              </div>
            </div>
          )}
          <p className="mt-6 text-[14px] leading-snug text-[color:var(--ink-soft)]">
            {more.photos == null ? "Never asked if you can post their photos." : more.photos ? "The \"feature me\" box was ticked, but it starts ticked. Ask before you post their photo." : "Said no to being featured. Don't post their photos."}
            {more.emails ? " OK to email." : ""}
          </p>
        </>
      )}
    </Panel>
  );
}
