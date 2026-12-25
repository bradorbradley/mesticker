"use client";

import { useState } from "react";
import type { AdminEvent, Party } from "@/lib/admin/events";
import type { Home } from "@/lib/admin/home";
import type { Metrics } from "@/lib/admin/metrics-math";
import type { OnlineOrders } from "@/lib/admin/orders";
import type { PersonMore } from "@/lib/admin/people";
import type { Person } from "@/lib/admin/people-math";
import { DEFAULT_SETTINGS } from "@/lib/admin/alert-rules";
import type { AdminMail, AdminOrder, AdminStation } from "@/lib/admin/rules";
import type { AdminChat } from "@/lib/ig/chats";
import AdminApp from "./admin-app";
import { answerWith } from "./bits";

/** Everybody and every number in here is invented. It lives in the page's memory: a reload puts it back. */
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const sheet = (n: string) => `/home/sheet-${n}.webp`;

function world() {
  const t0 = Date.now(), at = (ms: number) => new Date(t0 - ms).toISOString(), on = (days: number) => new Date(t0 + days * DAY).toISOString().slice(0, 10);
  const mail = (id: string, status: AdminMail["status"], name: string, sheets: number, amount: number, pic: string, ago: number, owner: string): AdminMail => ({
    id, status, name, email: `${name.split(" ")[0].toLowerCase()}@example.com`, address: ["1 Sample Street", "Brooklyn, NY 11211"], sheets, amount, preview: sheet(pic), lines: [{ label: "Sticker sheet", qty: sheets, preview: sheet(pic) }],
    paidAt: at(ago), printedAt: status === "paid" ? null : at(ago - HOUR), shippedAt: status === "shipped" ? at(ago - 5 * HOUR) : null, owner,
  });
  const mails = [mail("m1", "paid", "Rosa Sample", 2, 2000, "gals", 50 * MIN, "g1"), mail("m2", "paid", "Theo Sample", 1, 1000, "hat", 3 * HOUR, "g2"), mail("m3", "printing", "June Sample", 3, 2700, "family", 26 * HOUR, "g3"), mail("m4", "shipped", "Rosa Sample", 1, 1000, "groovy", 6 * DAY, "g1")];
  const print = (id: string, status: AdminOrder["status"], name: string, pic: string, ago: number, more: Partial<AdminOrder> = {}): AdminOrder => ({
    id, kind: "booth", status, name, sheets: 1, pay: "card", preview: sheet(pic), stage: null, detail: null, error: null, attempts: 1, createdAt: at(ago), claimedAt: status === "queued" ? null : at(ago - 2 * MIN), doneAt: status === "done" ? at(ago - 9 * MIN) : null, ...more,
  });
  const orders = [print("p1", "done", "Ollie Sample", "duo", 2 * DAY), print("p2", "done", "Mina Sample", "crew", 2 * DAY + 20 * MIN)];
  const station: AdminStation = { secondsAgo: 12, nextBeat: 30, connected: true, printer: "Ready", alerts: [], auto: true, current: null, pause: null, supplies: "", log: [] };
  const person = (id: string, name: string | null, from: string, pic: string, sheets: number, orders: number, bought: number, spent: number, last: number, more: Partial<Person> = {}): Person => ({
    id, name, email: name ? `${name.split(" ")[0].toLowerCase()}@example.com` : null, phone: null, instagram: null, you: false, from: [from], sheets, orders, bought, spent, firstAt: at(last + 3 * DAY), lastAt: at(last), preview: sheet(pic), page: id, pages: 1, ...more,
  });
  const people = [
    person("g1", "Rosa Sample", "Instagram", "gals", 4, 2, 3, 3000, 50 * MIN, { instagram: "rosa_sample" }), person("g2", "Theo Sample", "Website", "hat", 1, 1, 1, 1000, 3 * HOUR), person("g3", "June Sample", "Sample Birthday", "family", 5, 1, 3, 2700, 26 * HOUR, { phone: "555-0100" }),
    person("g4", "Ollie Sample", "Sample Birthday", "duo", 2, 1, 1, 0, 2 * DAY), person("g5", "Mina Sample", "Sample Birthday", "crew", 3, 1, 1, 1500, 2 * DAY), person("g6", "Kit Sample", "Instagram", "groovy", 1, 0, 0, 0, 9 * DAY, { instagram: "kit_sample", email: null }),
    person("order:x1", null, "Website", "jordan", 1, 0, 0, 0, 5 * HOUR),
  ];
  const event = (id: string, stage: AdminEvent["stage"], name: string, days: number | null, more: Partial<AdminEvent>): AdminEvent => ({
    id, stage, name, email: `${name.split(" ")[0].toLowerCase()}@example.com`, phone: null, date: days == null ? null : on(days), place: null, guests: null, hours: null, type: null, message: null, notes: null, price: null, paid: false, mine: false, at: at(DAY), ...more,
  });
  const events = [
    event("e1", "new", "Dana Sample", 21, { type: "Corporate event", place: "Queens, NY", guests: "80", hours: "4", message: "Could you do stickers for our team party? We'd love a design with our mascot.", at: at(5 * HOUR) }),
    event("e2", "booked", "Priya Sample", 9, { type: "Birthday", place: "Brooklyn, NY", guests: "25", hours: "3", price: 45000, paid: true, notes: "Bring the small table." }),
    event("e3", "talking", "Marco Sample", 40, { type: "Wedding", place: "Hudson, NY", guests: "120", hours: "5", price: 120000, mine: true }),
    event("e4", "done", "Lena Sample", -12, { type: "Birthday", guests: "15", price: 45000, paid: true }),
  ];
  const parties: Party[] = [{ slug: "sample-birthday", name: "Sample Birthday", when: "Dec 20", on: on(-5), free: false, guests: 18, stickers: 96, sheets: 21, failed: 1, cents: 28500 }];
  const chat = (id: string, handle: string, state: AdminChat["state"], ago: number, more: Partial<AdminChat> = {}): AdminChat => ({ id, handle, name: null, at: at(ago), state, paidSheets: state === "paid" ? 2 : 0, orderId: null, picture: null, problem: null, problemAt: null, quiet: state === "needsYou", ...more });
  const chats = { on: true, chats: [chat("c1", "lou_sample", "needsYou", 12 * MIN, { problem: "They asked something the bot can't answer", problemAt: at(12 * MIN) }), chat("c2", "rosa_sample", "paid", 50 * MIN, { picture: sheet("gals") }), chat("c3", "kit_sample", "sheetSent", 5 * HOUR, { picture: sheet("groovy") })] };
  return { t0, at, on, mails, orders, station, people, events, parties, chats, balance: null as number | null };
}
type World = ReturnType<typeof world>;

function homeOf(w: World, days: number): Home {
  const wave = Array.from({ length: days }, (_, i) => ({ key: w.on(i - days + 1), people: [6, 9, 4, 12, 17, 11, 14][i % 7] }));
  const total = wave.reduce((n, d) => n + d.people, 0);
  return {
    at: new Date().toISOString(),
    ai: [
      { id: "openai", name: "OpenAI", does: "Draws every sticker and answers Instagram", needed: true, link: "https://platform.openai.com/settings/organization/billing/overview", spent30: null, state: "ok", at: w.at(40 * MIN), why: null, left: w.balance == null ? null : { text: `You typed $${w.balance.toFixed(2)}`, part: null, note: new Date().toISOString() } },
      { id: "google", name: "Google AI", does: "Sheet titles and videos. OpenAI does the titles when this is empty", needed: false, link: "https://aistudio.google.com/billing", spent30: null, state: "empty", at: w.at(3 * HOUR), why: "Your credits are depleted", left: null },
      { id: "eleven", name: "ElevenLabs", does: "Voices and music for videos", needed: false, link: "https://elevenlabs.io/app/subscription", spent30: null, state: "ok", at: w.at(0), why: null, left: { text: "71,200 of 100,000 credits left", part: 0.712, note: w.at(-11 * DAY) } },
    ],
    money: { ok: true, is: { ready: 8400, coming: 3000, taken: days === 7 ? 5700 : 24300, refunded: 0, payments: days === 7 ? 4 : 17, more: false, test: false } },
    visits: { ok: true, is: { days: wave, people: total, views: total * 3, steps: [["Visited", 1], ["Added a photo", 0.3], ["Got their sheet", 0.24], ["Opened checkout", 0.11], ["Paid", 0.05]].map(([name, part]) => ({ name: String(name), people: Math.round(total * Number(part)) })), from: [{ name: "Instagram", people: Math.round(total * 0.5) }, { name: "Typed it or tapped a link", people: Math.round(total * 0.35) }, { name: "Google", people: Math.round(total * 0.1) }] } },
    site: { ok: true, is: { message: "A sample change to the site", at: w.at(4 * HOUR), live: true, build: "success", waiting: [{ n: 1, title: "A sample change that waits for you", url: "https://github.com/bradorbradley/mesticker/pulls", at: w.at(DAY) }] } },
  };
}

function numbersOf(w: World, range: Metrics["range"]): Metrics {
  const n = range === "30d" ? 30 : range === "7d" ? 7 : 24;
  const today = w.on(0);
  const bars = Array.from({ length: n }, (_, i) => ({ key: n === 24 ? `${today} ${String(i).padStart(2, "0")}` : w.on(i - n + 1), cents: i % 3 === 1 ? 2500 : 0, orders: i % 3 === 1 ? 2 : 0 }));
  const revenue = bars.reduce((t, b) => t + b.cents, 0), orders = bars.reduce((t, b) => t + b.orders, 0);
  return { range, event: range === "event" ? "Sample Birthday" : null, revenue, boothRevenue: revenue, mailRevenue: 0, orders, average: Math.round(revenue / orders), sheets: orders, failRate: 0.05, failed: 1, sheetSeconds: 410, waitSeconds: 540, made: orders * 3, bought: orders, bars, styles: [{ name: "Groovy", n: 9 }, { name: "Comic", n: 5 }], at: new Date().toISOString() };
}

function answers(w: World) {
  const no = (why: string): never => { throw new Error(why); };
  return async (url: string, body?: unknown): Promise<unknown> => {
    await new Promise((r) => setTimeout(r, 250));
    const u = new URL(url, "https://demo.invalid"), b = body as Record<string, unknown> | undefined;
    switch (u.pathname) {
      case "/api/admin/status": return { station: w.station, v: "demo" };
      case "/api/admin/queue": return { orders: w.orders, mail: w.mails.map((m) => ({ ...m })), v: "demo" };
      case "/api/admin/orders": return { orders: w.mails.map((m) => ({ ...m })), more: false, unpaid: [{ id: "u1", owner: "g6", sheets: 1, amount: 1000, email: null, preview: sheet("groovy"), at: w.at(2 * DAY) }] } satisfies OnlineOrders;
      case "/api/admin/act": {
        const m = w.mails.find((x) => x.id === b?.id);
        if (!m) return no("The tryout only moves online orders.");
        const now = new Date().toISOString(), a = String(b?.action);
        if (/ship|mail/i.test(a) && !/un|back|not/i.test(a)) Object.assign(m, { status: "shipped", shippedAt: now });
        else if (/print/i.test(a) && !/un|back|not/i.test(a)) Object.assign(m, { status: "printing", printedAt: now });
        else Object.assign(m, m.status === "shipped" ? { status: "printing", shippedAt: null } : { status: "paid", printedAt: null });
        return { ok: true };
      }
      case "/api/admin/people": {
        const id = u.searchParams.get("id");
        if (!id) return { people: w.people };
        const p = w.people.find((x) => x.id === id) ?? no("They aren't here any more.");
        return { more: { url: "https://mesticker.fun/", photos: id === "g3" ? true : null, emails: id === "g1", sheets: Array.from({ length: Math.min(3, p.sheets) }, (_, i) => ({ id: `${id}${i}`, title: null, preview: [p.preview, sheet("duo"), sheet("crew")][i], at: p.lastAt, from: p.from[0] })), orders: w.mails.filter((m) => m.owner === id).map((m) => ({ id: m.id, kind: "mail" as const, cents: m.amount, sheets: m.sheets, status: m.status, at: m.paidAt })) } satisfies PersonMore };
      }
      case "/api/admin/events":
        if (b?.change) w.events = w.events.map((e) => (e.id === b.id ? { ...e, ...(b.change as Partial<AdminEvent>) } : e));
        if (b?.add) w.events = [{ id: `e${Date.now()}`, stage: "talking", name: "", email: null, phone: null, date: null, place: null, guests: null, hours: null, type: null, message: null, notes: null, price: null, paid: false, mine: true, at: new Date().toISOString(), ...(b.add as Partial<AdminEvent>) }, ...w.events];
        return { events: w.events, parties: w.parties };
      case "/api/admin/chats":
        if (b?.id) w.chats = { ...w.chats, chats: w.chats.chats.map((c) => (c.id === b.id ? { ...c, state: "started" as const, problem: null, quiet: false } : c)) };
        return w.chats;
      case "/api/admin/home":
        if (b) { w.balance = Number(b.dollars); return { ok: true }; }
        return homeOf(w, u.searchParams.get("days") === "30" ? 30 : 7);
      case "/api/admin/numbers": return { numbers: numbersOf(w, (u.searchParams.get("range") ?? "7d") as Metrics["range"]) };
      case "/api/admin/alerts": return b ? no("Alerts don't work in the tryout.") : { settings: DEFAULT_SETTINGS, phones: [], publicKey: null };
    }
    return no("That isn't in the tryout.");
  };
}

export default function AdminDemo() {
  // set before the first call goes out; the server never fetches while it renders
  useState(() => typeof window !== "undefined" && answerWith(answers(world())));
  return <AdminApp demo email="you@example.com" logOut={async () => {}} />;
}
