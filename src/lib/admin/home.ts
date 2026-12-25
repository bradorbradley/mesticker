import { readAi, type AiName } from "@/lib/ai-health";
import { getDoc, putDoc } from "./docs";
import { aiState, leftOf, sources, type AiState, type TypedBalance } from "./home-math";
import { LINKS, POSTHOG_PROJECT, REPO } from "./links";

/**
 * The admin's home page: credits, money, visitors and the site itself, from the services that know.
 * Every number is one a service gave us; when one can't or won't, the page says so and links to it.
 * Kept ten minutes in R2, so opening the page doesn't ask eight companies each time. Never the database.
 */
const KEEP_MS = 10 * 60_000;
const DAY = 86_400_000;

export interface AiCard {
  id: string; name: string; does: string; state: AiState;
  /** one plain line: when it last worked, or what it said */
  at: string | null; why: string | null;
  /** what's left, when the service tells (or the owner typed it) */
  left: { text: string; part: number | null; note: string | null } | null;
  spent30: number | null;
  link: string;
  /** false: stickers still get made without it */
  needed: boolean;
}
export interface Money { ready: number; coming: number; taken: number; refunded: number; payments: number; more: boolean; test: boolean }
export interface Visits {
  days: { key: string; people: number }[]; people: number; views: number;
  steps: { name: string; people: number }[]; from: { name: string; people: number }[];
}
export interface Site { message: string | null; at: string | null; live: boolean | null; build: "success" | "pending" | "failure" | null; waiting: { n: number; title: string; url: string; at: string }[] | null }
/** `off`: a key we need isn't in Vercel. `failed`: we asked and got no answer. */
export type Got<T> = { ok: true; is: T } | { ok: false; off?: string; failed?: string };
export interface Home { ai: AiCard[]; money: Got<Money>; visits: Got<Visits>; site: Got<Site>; at: string }

async function ask<T>(url: string, headers: Record<string, string>, body?: unknown): Promise<T> {
  const r = await fetch(url, { method: body ? "POST" : "GET", headers: { ...headers, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: "no-store", signal: AbortSignal.timeout(12_000) });
  // the status only: an answer could repeat our key
  if (!r.ok) throw new Error(`${new URL(url).hostname} answered ${r.status}`);
  return (await r.json()) as T;
}
const failed = (what: string) => (e: unknown): { ok: false; failed: string } => {
  console.error(`[admin] ${what}:`, e instanceof Error ? e.message : "failed");
  const s = /answered (\d+)/.exec(e instanceof Error ? e.message : "")?.[1];
  return { ok: false, failed: s === "401" || s === "403" ? "It didn't accept our key." : s === "429" ? "It's busy. Try again in a few minutes." : "It didn't answer." };
};

// ---------------------------------------------------------------- credits

/** What OpenAI says we spent since that moment (whole UTC days), in dollars. Needs an admin key: the normal one can't see money. */
async function openaiSpent(from: number): Promise<number | null> {
  const key = process.env.OPENAI_ADMIN_KEY;
  if (!key) return null;
  const start = Math.floor(from / DAY) * (DAY / 1000);
  let sum = 0, page: string | null = null;
  for (let i = 0; i < 5; i++) {
    const r: { data: { results: { amount?: { value?: number | string } }[] }[]; has_more?: boolean; next_page?: string | null } = await ask(`https://api.openai.com/v1/organization/costs?start_time=${start}&limit=90${page ? `&page=${encodeURIComponent(page)}` : ""}`, { Authorization: `Bearer ${key}` });
    for (const b of r.data) for (const x of b.results) sum += Number(x.amount?.value) || 0;
    if (!r.has_more || !r.next_page) return sum;
    page = r.next_page;
  }
  return sum;
}
const usd = (n: number) => `$${n.toFixed(n < 100 ? 2 : 0)}`;

async function openai(): Promise<AiCard> {
  const [h, typed] = await Promise.all([readAi("openai"), getDoc<TypedBalance>("openai-balance").catch(() => null)]);
  const [spent30, since] = await Promise.all([openaiSpent(Date.now() - 30 * DAY).catch(() => null), typed ? openaiSpent(Date.parse(typed.at)).catch(() => null) : null]);
  const left = typed && leftOf(typed, since);
  const state = aiState(h);
  return {
    id: "openai", name: "OpenAI", does: "Draws every sticker and answers Instagram", needed: true, link: LINKS.openai, spent30,
    state: (state === "ok" || state === "unknown") && left != null && left < 5 ? "low" : state, at: state === "ok" ? h.okAt : h.badAt, why: h.why,
    left: typed ? { text: left != null ? `About ${usd(left)} left` : `You typed ${usd(typed.dollars)}`, part: left != null && typed.dollars ? left / typed.dollars : null, note: typed.at } : null,
  };
}
async function helper(n: AiName, id: string, name: string, does: string, link: string): Promise<AiCard> {
  const h = await readAi(n), state = aiState(h);
  return { id, name, does, needed: false, link, spent30: null, state, at: state === "ok" ? h.okAt : h.badAt, why: h.why, left: null };
}
async function eleven(key: string): Promise<AiCard> {
  const card: AiCard = { id: "eleven", name: "ElevenLabs", does: "Voices and music for videos", needed: false, link: LINKS.eleven, spent30: null, state: "unknown", at: null, why: null, left: null };
  try {
    const s = await ask<{ character_count: number; character_limit: number; next_character_count_reset_unix?: number | null; status?: string }>("https://api.elevenlabs.io/v1/user/subscription", { "xi-api-key": key });
    const left = Math.max(0, s.character_limit - s.character_count), part = s.character_limit ? left / s.character_limit : 0;
    return { ...card, state: left <= 0 ? "empty" : part < 0.1 ? "low" : "ok", at: new Date().toISOString(), left: { text: `${left.toLocaleString("en-US")} of ${s.character_limit.toLocaleString("en-US")} credits left`, part, note: s.next_character_count_reset_unix ? new Date(s.next_character_count_reset_unix * 1000).toISOString() : null } };
  } catch (e) {
    return { ...card, why: (failed("elevenlabs")(e)).failed };
  }
}

async function credits(): Promise<AiCard[]> {
  const env = process.env;
  const google = env.GEMINI_API_KEY || env.GOOGLE_GENERATIVE_AI_API_KEY || env.GOOGLE_API_KEY || env.GOOGLE_AI_API_KEY || env.GOOGLE_GEMINI_API_KEY;
  return Promise.all([
    openai(),
    ...(google ? [helper("google", "google", "Google AI", "Sheet titles and videos. OpenAI does the titles when this is empty", LINKS.google)] : []),
    ...(env.ELEVENLABS_API_KEY ? [eleven(env.ELEVENLABS_API_KEY)] : []),
    ...(env.FAL_KEY ? [helper("fal", "fal", "fal.ai", "Backup for drawing stickers", LINKS.fal)] : []),
  ]);
}

/** After a top-up the owner types the new balance; from then on we take off what OpenAI says we spent. */
export async function typeBalance(dollars: number) {
  const at = new Date().toISOString();
  const base = await openaiSpent(Date.parse(at)).catch(() => null);
  await putDoc("openai-balance", { dollars, at, base } satisfies TypedBalance);
}

// ---------------------------------------------------------------- money

async function stripe(days: number): Promise<Got<Money>> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return { ok: false, off: "STRIPE_SECRET_KEY" };
  const h = { Authorization: `Bearer ${key}` };
  type Amounts = { amount: number; currency: string }[];
  const dollars = (a: Amounts) => a.filter((x) => x.currency === "usd").reduce((n, x) => n + x.amount, 0);
  const balance = ask<{ available: Amounts; pending: Amounts; livemode: boolean }>("https://api.stripe.com/v1/balance", h);
  const since = Math.floor((Date.now() - days * DAY) / 1000);
  let taken = 0, refunded = 0, payments = 0, after = "", more = true;
  for (let i = 0; i < 5 && more; i++) {
    const r = await ask<{ data: { id: string; amount: number; amount_refunded: number; status: string; currency: string; captured: boolean }[]; has_more: boolean }>(`https://api.stripe.com/v1/charges?limit=100&created[gte]=${since}${after && `&starting_after=${after}`}`, h);
    for (const c of r.data) {
      if (c.status !== "succeeded" || !c.captured || c.currency !== "usd") continue;
      taken += c.amount;
      refunded += c.amount_refunded;
      payments++;
    }
    after = r.data.at(-1)?.id ?? "";
    more = r.has_more && !!after;
  }
  const b = await balance;
  return { ok: true, is: { ready: dollars(b.available), coming: dollars(b.pending), taken, refunded, payments, more, test: !b.livemode } };
}

// ---------------------------------------------------------------- visitors

const OURS = `(properties.$host = 'mesticker.fun' OR event = 'order_paid') AND ifNull(toString(properties.internal), '') != 'true'`;
const STEPS = [["$pageview", "Visited"], ["photo_added", "Added a photo"], ["sheet_made", "Got their sheet"], ["checkout_opened", "Opened checkout"], ["order_paid", "Paid"]] as const;

async function posthog(days: number, tz: string): Promise<Got<Visits>> {
  const key = process.env.POSTHOG_PERSONAL_API_KEY;
  if (!key) return { ok: false, off: "POSTHOG_PERSONAL_API_KEY" };
  const q = async (name: string, query: string) => (await ask<{ results: (string | number)[][] }>(`https://us.posthog.com/api/projects/${process.env.POSTHOG_PROJECT_ID || POSTHOG_PROJECT}/query/`, { Authorization: `Bearer ${key}` }, { name: `admin ${name}`, query: { kind: "HogQLQuery", query } })).results;
  // tz is one the browser named and validTz checked: letters, / _ + - only
  const zone = /^[\w/+-]{1,60}$/.test(tz) ? tz : "America/New_York";
  const from = `toStartOfDay(toTimeZone(now(), '${zone}')) - INTERVAL ${Math.round(days) - 1} DAY`;
  const [daily, totals, refs] = await Promise.all([
    q("days", `SELECT toString(toDate(toTimeZone(timestamp, '${zone}'))) AS day, uniq(person_id) AS people FROM events WHERE timestamp >= ${from} AND event = '$pageview' AND ${OURS} GROUP BY day ORDER BY day LIMIT 100`),
    q("totals", `SELECT countIf(event = '$pageview') AS views, ${STEPS.map(([e], i) => `uniqIf(person_id, event = '${e}') AS s${i}`).join(", ")} FROM events WHERE timestamp >= ${from} AND event IN (${STEPS.map(([e]) => `'${e}'`).join(", ")}) AND ${OURS}`),
    q("sources", `SELECT ifNull(nullIf(toString(properties.$referring_domain), ''), '$direct') AS source, uniq(person_id) AS people FROM events WHERE timestamp >= ${from} AND event = '$pageview' AND ${OURS} AND source NOT IN ('mesticker.fun', 'accounts.google.com', 'checkout.stripe.com') GROUP BY source ORDER BY people DESC LIMIT 20`),
  ]);
  const by = new Map(daily.map((r) => [String(r[0]), Number(r[1])]));
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(Date.now());
  const noon = Date.parse(`${today}T12:00:00Z`);
  const t = (totals[0] ?? []).map(Number);
  return {
    ok: true,
    is: {
      days: Array.from({ length: days }, (_, i) => new Date(noon - (days - 1 - i) * DAY).toISOString().slice(0, 10)).map((k) => ({ key: k, people: by.get(k) ?? 0 })),
      views: t[0] || 0, people: t[1] || 0,
      steps: STEPS.map(([, name], i) => ({ name, people: t[i + 1] || 0 })),
      from: sources(refs.map((r) => ({ source: String(r[0]), people: Number(r[1]) }))),
    },
  };
}

// ---------------------------------------------------------------- the site and what's being built

async function site(): Promise<Got<Site>> {
  // the repository is public; a GITHUB_TOKEN is only needed if it stops being so, or GitHub gets tired of us
  const h = { Accept: "application/vnd.github+json", "User-Agent": "mesticker-admin", ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) };
  const api = `https://api.github.com/repos/${REPO}`;
  const [main, status, pulls] = await Promise.all([
    ask<{ sha: string; commit: { message: string; committer: { date: string } } }>(`${api}/commits/main`, h),
    ask<{ state: string; statuses: unknown[] }>(`${api}/commits/main/status`, h).catch(() => null),
    ask<{ number: number; title: string; html_url: string; updated_at: string }[]>(`${api}/pulls?state=open&sort=updated&direction=desc&per_page=50`, h).catch(() => null),
  ]);
  const here = process.env.VERCEL_ENV === "production" ? process.env.VERCEL_GIT_COMMIT_SHA : null;
  return {
    ok: true,
    is: {
      message: main.commit.message.split("\n")[0].replace(/ \(#\d+\)$/, "").slice(0, 140), at: main.commit.committer.date, live: here ? here === main.sha : null,
      build: !status?.statuses.length ? null : status.state === "success" ? "success" : status.state === "pending" ? "pending" : "failure",
      waiting: pulls && pulls.filter((p) => Date.now() - Date.parse(p.updated_at) < 21 * DAY).map((p) => ({ n: p.number, title: p.title.slice(0, 120), url: p.html_url, at: p.updated_at })),
    },
  };
}

// ---------------------------------------------------------------- all of it

export async function home(days: 7 | 30, tz: string, fresh: boolean): Promise<Home> {
  const name = `home-${days}-${tz.replace(/\W+/g, "_")}`;
  const had = fresh ? null : await getDoc<Home>(name).catch(() => null);
  if (had && Date.now() - Date.parse(had.at) < KEEP_MS) return had;
  const [ai, money, visits, where] = await Promise.all([credits(), stripe(days).catch(failed("stripe")), posthog(days, tz).catch(failed("posthog")), site().catch(failed("github"))]);
  const h: Home = { ai, money, visits, site: where, at: new Date().toISOString() };
  // a service that didn't answer is asked again next time
  if (![money, visits, where].some((x) => !x.ok && x.failed)) await putDoc(name, h).catch(() => {});
  return h;
}
/** Forget the kept copies (after the owner typed a balance). */
export const forgetHome = async (tz: string) => {
  for (const d of [7, 30]) await putDoc(`home-${d}-${tz.replace(/\W+/g, "_")}`, null).catch(() => {});
};
