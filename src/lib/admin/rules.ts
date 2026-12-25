/**
 * The admin's judgement calls as plain functions: what the big status says, whether a failed print
 * may be sitting in the tray, how much paper is left. No imports: the page, the API and the tests share them.
 */

export const OWNER_CANCEL = "cancelled by the owner";
/** one sheet normally takes ~7 minutes; well past this it's jammed or the station died mid-print */
export const SHEET_STUCK_SECONDS = 600;
export const TYPICAL_SHEET_SECONDS = 400;
export const TRAY = 18;
export const RIBBON = 36;

export interface AdminOrder {
  id: string;
  kind: "booth" | "mail" | "studio";
  status: "queued" | "printing" | "done" | "failed";
  name: string | null;
  sheets: number;
  /** card = paid by card, free = a free event or the owner's own print, unpaid = still at checkout */
  pay: "card" | "free" | "unpaid";
  preview: string | null;
  stage: "preparing" | "printing" | null;
  detail: string | null;
  error: string | null;
  attempts: number;
  createdAt: string;
  claimedAt: string | null;
  doneAt: string | null;
  /** the owner tapped Skip on this failure */
  skipped?: boolean;
}

export interface AdminMail {
  id: string;
  status: "paid" | "printing" | "shipped";
  name: string | null;
  email: string | null;
  address: string[];
  sheets: number;
  amount: number;
  preview: string | null;
  lines: { label: string; qty: number; preview: string | null }[];
  paidAt: string;
  printedAt: string | null;
  shippedAt: string | null;
  /** whose it is: a person in /admin (guest id, or "order:<page>") */
  owner: string | null;
}

export interface AdminStation {
  secondsAgo: number;
  nextBeat: number;
  connected: boolean;
  printer: string;
  alerts: string[];
  auto: boolean;
  current: { id: string; sheet: number; sheets: number; text: string } | null;
  pause: string | null;
  supplies: string;
  log: string[];
}

export const seconds = (from: string | null, now: number) => (from ? Math.max(0, Math.round((now - Date.parse(from)) / 1000)) : 0);

/** Quiet for longer than it said it would be: the laptop is asleep, offline or its page is closed. */
export const stationOffline = (s: AdminStation | null) => !s || s.secondsAgo > Math.max(45, s.nextBeat + 60);

export const wasCancelled = (o: Pick<AdminOrder, "error">) => o.error === OWNER_CANCEL;

/** Failures the owner still has to decide on. */
export const needsDecision = (o: AdminOrder) => o.status === "failed" && !wasCancelled(o) && !o.skipped;

/**
 * Could a sheet of this order be in the tray already? Printing it again without looking would
 * print (and give away) it twice. Only a clear "nothing printed" counts as no.
 */
export function mayHaveComeOut(o: Pick<AdminOrder, "status" | "error" | "stage" | "attempts">): boolean {
  if (o.status === "queued") return false;
  if (o.status !== "failed") return true;
  const e = o.error ?? "";
  if (/may already be there|look in the tray|may have (come out|printed)|check the tray/i.test(e)) return true;
  if (/nothing printed|did not print|didn't print|never started/i.test(e)) return false;
  return o.stage === "printing" || (o.attempts > 0 && o.stage == null);
}

export type OrderAction = "retry" | "cameOut" | "skip" | "front" | "cancel" | "reprint";

/**
 * May this action run on the order as it is now? `cameOut`: the owner's answer to "Did it come out?".
 * Returns why not, or null when it's fine. The server asks this too, not just the page.
 */
export function refuse(action: OrderAction, o: AdminOrder, sure: { nothingCameOut?: boolean; confirmed?: boolean } = {}): string | null {
  const changed = "This order just changed. Have another look.";
  if (o.pay === "unpaid" && action !== "cancel") return "This order isn't paid yet.";
  switch (action) {
    case "retry":
      if (o.status !== "failed") return changed;
      return mayHaveComeOut(o) && !sure.nothingCameOut ? "Look in the tray first: it may have come out." : null;
    case "cameOut":
    case "skip":
      return o.status === "failed" ? null : changed;
    case "front":
      return o.status === "queued" ? null : changed;
    case "cancel":
      if (o.status !== "queued" && o.status !== "printing") return changed;
      return sure.confirmed ? null : "Please confirm.";
    case "reprint":
      if (o.status !== "done") return changed;
      return sure.confirmed ? null : "Please confirm.";
  }
}

/** What went wrong, short enough for a card. The printer's own code words stay out. */
export function plainReason(o: Pick<AdminOrder, "error" | "stage">): string {
  const e = (o.error ?? "").trim();
  if (/may already be there|look in the tray/i.test(e)) return "It stopped near the end. The sheet may be in the tray.";
  if (/jam/i.test(e)) return "Paper jam.";
  if (/no paper|out of paper|paper (is )?(out|empty)|media.*empty/i.test(e)) return "The printer ran out of paper.";
  if (/ribbon/i.test(e)) return "The ribbon ran out or isn't in right.";
  if (/did not print|nothing printed/i.test(e)) return "It didn't print. Nothing came out.";
  if (/disconnect|not connected|usb|bluetooth|timed? ?out|no answer/i.test(e)) return "The printer stopped answering.";
  if (!e || e === "failed") return "It stopped without saying why.";
  return e.length > 110 ? `${e.slice(0, 107).trimEnd()}…` : e;
}

/** The new station counts sheets itself ("paper 12, ribbon 30"). Anything else means we don't know. */
export function parseSupplies(s: string | null | undefined): { paper: number; ribbon: number } | null {
  const m = /^paper (\d{1,3}), ribbon (\d{1,3})$/.exec((s ?? "").trim());
  return m ? { paper: Number(m[1]), ribbon: Number(m[2]) } : null;
}

/** How far the sheet on the printer is, 0 to 0.97: by the clock, since the printer gives no percentage. */
export function sheetProgress(o: Pick<AdminOrder, "claimedAt" | "sheets">, sheetSeconds: number, now: number): { part: number; leftSeconds: number } {
  const whole = Math.max(60, sheetSeconds) * Math.max(1, o.sheets);
  const spent = seconds(o.claimedAt, now);
  return { part: Math.min(0.97, spent / whole), leftSeconds: Math.max(0, whole - spent) };
}

/** Typical seconds for one sheet from what really printed (claim to cut), or the usual when there's nothing to go by. */
export function typicalSheet(orders: AdminOrder[]): number {
  const t = orders
    .filter((o) => o.status === "done" && o.claimedAt && o.doneAt)
    .map((o) => (Date.parse(o.doneAt!) - Date.parse(o.claimedAt!)) / 1000 / Math.max(1, o.sheets))
    .filter((s) => s > 60 && s < 1500)
    .sort((a, b) => a - b);
  return t.length ? Math.round(t[Math.floor(t.length / 2)]) : TYPICAL_SHEET_SECONDS;
}

export interface Headline {
  tone: "good" | "busy" | "warn" | "bad" | "quiet";
  title: "Printing" | "Ready" | "Needs you" | "Offline";
  text: string;
  /** what to do about it, when there's something to do */
  todo: string | null;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What to do about a printer problem, by the words the station uses. */
export function fixFor(problem: string): string {
  if (/jam/i.test(problem)) return "Open the printer, take out the stuck sheet, close it.";
  if (/paper|media/i.test(problem)) return "Refill the paper tray.";
  if (/ribbon|marker.supply|consumable/i.test(problem)) return "Put in a new ribbon.";
  if (/cover|lid|door|open/i.test(problem)) return "Close the printer's lid.";
  if (/connect|usb|bluetooth/i.test(problem)) return "Turn the printer on and check its cable.";
  return "Go look at the printer.";
}

/** The printer's own words ("media-jam") as a person would say them. */
export function sayPlainly(problem: string): string {
  if (/jam/i.test(problem)) return "There's a paper jam.";
  if (/(media|paper).*(empty|out|needed|low)|out of (media|paper)/i.test(problem)) return "It's out of paper.";
  if (/ribbon|marker.supply|consumable/i.test(problem)) return "The ribbon needs changing.";
  if (/cover|lid|door/i.test(problem)) return "The lid is open.";
  const t = problem.replace(/[-_]+/g, " ").trim();
  return `${t.charAt(0).toUpperCase()}${t.slice(1)}${/[.!?]$/.test(t) ? "" : "."}`;
}

/** Is everything OK, and what do I need to do? */
export function headline(station: AdminStation | null, orders: AdminOrder[], now: number): Headline {
  const waiting = orders.filter((o) => o.status === "queued" && o.pay !== "unpaid").length;
  const printing = orders.filter((o) => o.status === "printing");
  const stuck = printing.find((o) => seconds(o.claimedAt, now) > SHEET_STUCK_SECONDS * Math.max(1, o.sheets));
  const decide = orders.filter(needsDecision).length;

  if (stationOffline(station)) {
    const held = waiting + printing.length;
    return held
      ? { tone: "bad", title: "Offline", text: `${count(held, "order")} can't print.`, todo: "Wake the booth laptop and open the print page." }
      : { tone: "quiet", title: "Offline", text: "Nothing is waiting to print.", todo: null };
  }
  const s = station!;
  if (s.pause) return { tone: "bad", title: "Needs you", text: s.pause, todo: null };
  if (!s.connected) return { tone: "bad", title: "Needs you", text: "The printer isn't connected.", todo: fixFor("connect") };
  const trouble = s.alerts[0] ?? (!s.current && s.printer && !/^ready$/i.test(s.printer) && /attention|error|jam|empty|out of|open/i.test(s.printer) ? s.printer.replace(/^Needs attention:\s*/i, "") : null);
  if (trouble) return { tone: "bad", title: "Needs you", text: sayPlainly(trouble), todo: fixFor(trouble) };
  if (stuck) return { tone: "bad", title: "Needs you", text: `One order has been printing for ${Math.round(seconds(stuck.claimedAt, now) / 60)} minutes.`, todo: "Go look at the printer." };
  if (!s.auto && waiting) return { tone: "warn", title: "Needs you", text: `Auto print is off and ${count(waiting, "order")} ${waiting === 1 ? "is" : "are"} waiting.`, todo: "Turn it on on the booth laptop." };
  if (decide) return { tone: "warn", title: "Needs you", text: `${count(decide, "order")} didn't finish.`, todo: null };
  if (s.current || printing.length) return { tone: "busy", title: "Printing", text: waiting ? `${count(waiting, "more order")} waiting.` : "Nothing else waiting.", todo: null };
  if (waiting) return { tone: "busy", title: "Ready", text: `${count(waiting, "order")} about to print.`, todo: null };
  return { tone: "good", title: "Ready", text: "All caught up.", todo: null };
}
