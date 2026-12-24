/** The arithmetic behind the admin's numbers, without the database, so it's tested on its own. */

export type Range = "today" | "7d" | "30d" | "event";
export const RANGES: Range[] = ["today", "7d", "30d", "event"];

const DAY = 24 * 3600_000;
const parts = (t: number, tz: string) => Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(t).map((p) => [p.type, p.value]));
export const localDay = (t: number, tz: string) => {
  const p = parts(t, tz);
  return `${p.year}-${p.month}-${p.day}`;
};

/** Midnight at the start of that local day. */
export function startOfDay(t: number, tz: string): number {
  const day = localDay(t, tz);
  const offset = (at: number) => {
    const p = parts(at, tz);
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(at / 1000) * 1000;
  };
  const utc = Date.parse(`${day}T00:00:00Z`);
  // twice: the first guess can sit on the other side of a clock change
  const guess = utc - offset(utc);
  return utc - offset(guess);
}

/** Every bar on the chart, empty ones included: hours today, else days. */
export function buckets(range: "today" | "7d" | "30d", now: number, tz: string): { from: number; keys: string[] } {
  const today = localDay(now, tz);
  if (range === "today") return { from: startOfDay(now, tz), keys: Array.from({ length: 24 }, (_, h) => `${today} ${String(h).padStart(2, "0")}`) };
  const n = range === "7d" ? 7 : 30;
  const noon = Date.parse(`${today}T12:00:00Z`);
  const keys = Array.from({ length: n }, (_, i) => new Date(noon - (n - 1 - i) * DAY).toISOString().slice(0, 10));
  return { from: startOfDay(startOfDay(now, tz) - (n - 1) * DAY + 12 * 3600_000, tz), keys };
}

export interface RawMetrics {
  /** paid booth orders: how many with this many sheets, per bucket (our price list turns them into money) */
  booth: { key: string; sheets: number; orders: number }[];
  /** paid mail orders, per bucket: what the customer really paid */
  mail: { key: string; orders: number; cents: number }[];
  prints: { orders: number; sheets: number; failed: number; sheetSeconds: number | null; waitSeconds: number | null };
  made: number;
  bought: number;
  styles: { look: string; n: number }[];
}

export interface Metrics {
  range: Range;
  /** the party this is about ("event" only) */
  event: string | null;
  revenue: number;
  boothRevenue: number;
  mailRevenue: number;
  orders: number;
  average: number | null;
  sheets: number;
  /** prints that failed, of all that finished or failed; null when nothing printed */
  failRate: number | null;
  failed: number;
  sheetSeconds: number | null;
  waitSeconds: number | null;
  made: number;
  bought: number;
  bars: { key: string; cents: number; orders: number }[];
  styles: { name: string; n: number }[];
  at: string;
}

export function summarize(range: Range, event: string | null, raw: RawMetrics, keys: string[], price: (sheets: number) => number, styleName: (look: string) => string, now: number): Metrics {
  const bars = new Map(keys.map((key) => [key, { key, cents: 0, orders: 0 }]));
  let boothRevenue = 0, mailRevenue = 0, orders = 0;
  const add = (key: string, cents: number, n: number) => {
    orders += n;
    const b = bars.get(key);
    if (b) {
      b.cents += cents;
      b.orders += n;
    }
  };
  for (const b of raw.booth) {
    const cents = price(b.sheets) * b.orders;
    boothRevenue += cents;
    add(b.key, cents, b.orders);
  }
  for (const m of raw.mail) {
    mailRevenue += m.cents;
    add(m.key, m.cents, m.orders);
  }
  const revenue = boothRevenue + mailRevenue;
  const tried = raw.prints.orders + raw.prints.failed;
  const styles = new Map<string, number>();
  for (const s of raw.styles) styles.set(styleName(s.look), (styles.get(styleName(s.look)) ?? 0) + s.n);
  return {
    range, event, revenue, boothRevenue, mailRevenue, orders,
    average: orders ? Math.round(revenue / orders) : null,
    sheets: raw.prints.sheets, failed: raw.prints.failed, failRate: tried ? raw.prints.failed / tried : null,
    sheetSeconds: raw.prints.sheetSeconds, waitSeconds: raw.prints.waitSeconds,
    made: raw.made, bought: raw.bought,
    bars: [...bars.values()],
    styles: [...styles].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, 5),
    at: new Date(now).toISOString(),
  };
}
