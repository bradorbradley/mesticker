/** The admin home page's judgement calls, without the network or the database. No imports, so they're tested on their own. */

/** The ways the drawing services say "you've run out of money". */
export const isEmpty = (why: string) => /insufficient_quota|exceeded your current quota|credits? (are|is) depleted|prepay|billing|exhausted balance|insufficient (funds|balance|credit)/i.test(why);
/** The photo or the words were refused: that says nothing about the service. */
export const isRefusal = (why: string) => /safety|moderation|refus|policy|no image/i.test(why);

export type AiState = "ok" | "empty" | "trouble" | "unknown" | "low";
export const aiState = (h: { okAt: string | null; badAt: string | null; empty: boolean }): AiState => (h.badAt && h.badAt > (h.okAt ?? "") ? (h.empty ? "empty" : "trouble") : h.okAt ? "ok" : "unknown");

/** The balance the owner typed in, less what OpenAI says we spent since. `base`: that day's spending when they typed it. */
export interface TypedBalance { dollars: number; at: string; base: number | null }
export const leftOf = (b: TypedBalance, spentSinceThatDay: number | null) => (spentSinceThatDay == null || b.base == null ? null : Math.max(0, b.dollars - Math.max(0, spentSinceThatDay - b.base)));

/** Which bookings need the owner, and in what order the rest are shown. */
export type Stage = "new" | "talking" | "booked" | "done" | "lost";
export const STAGES: Stage[] = ["new", "talking", "booked", "done", "lost"];
export const isDay = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
/** "2027-01-06" → days from today (negative: it's over). Null when the date isn't one we can read. */
export const daysTo = (day: string | null, today: string) => (isDay(day) ? Math.round((Date.parse(`${day}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000) : null);

export function groupEvents<E extends { stage: Stage; date: string | null; at: string }>(all: E[]) {
  const soonest = (a: E, b: E) => (isDay(a.date) ? a.date : "9999").localeCompare(isDay(b.date) ? b.date : "9999") || b.at.localeCompare(a.at);
  const of = (s: Stage) => all.filter((e) => e.stage === s);
  return {
    fresh: of("new").sort((a, b) => b.at.localeCompare(a.at)),
    booked: of("booked").sort(soonest),
    talking: of("talking").sort(soonest),
    done: of("done").sort((a, b) => soonest(b, a)),
    lost: of("lost").sort((a, b) => b.at.localeCompare(a.at)),
  };
}

/** Where visitors came from, in words. */
export function sourceName(domain: string): string {
  if (!domain || domain === "$direct") return "Typed it or tapped a link";
  const known: [RegExp, string][] = [[/instagram/, "Instagram"], [/facebook|fb\.me/, "Facebook"], [/^t\.co$|twitter|^x\.com/, "X"], [/google/, "Google"], [/tiktok/, "TikTok"], [/bing/, "Bing"], [/linkedin|lnkd/, "LinkedIn"]];
  return known.find(([re]) => re.test(domain))?.[1] ?? domain.replace(/^www\./, "");
}
/** Several addresses of one place count together. A person who came two ways is in both, so these are "at least". */
export function sources(rows: { source: string; people: number }[]): { name: string; people: number }[] {
  const by = new Map<string, number>();
  for (const r of rows) by.set(sourceName(r.source), (by.get(sourceName(r.source)) ?? 0) + r.people);
  return [...by].map(([name, people]) => ({ name, people })).sort((a, b) => b.people - a.people).slice(0, 5);
}
