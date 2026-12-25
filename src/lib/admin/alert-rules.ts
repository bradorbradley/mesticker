/**
 * Which phone alerts go out, as plain functions: sorting an alert into a kind, the cool-down that
 * stops the same problem buzzing twice, and quiet hours. No imports, so they're tested on their own.
 */

export const ALERT_KINDS = ["printer", "offline", "failed", "supplies", "mail", "chat", "booking"] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export interface AlertSettings {
  kinds: Record<AlertKind, boolean>;
  quiet: { on: boolean; from: number; to: number; tz: string };
}
export const DEFAULT_SETTINGS: AlertSettings = {
  kinds: { printer: true, offline: true, failed: true, supplies: true, mail: true, chat: true, booking: true },
  quiet: { on: false, from: 23, to: 8, tz: "America/New_York" },
};

export const validTz = (tz: unknown): tz is string => {
  if (typeof tz !== "string" || tz.length > 60) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/** Whatever was stored or sent, made safe. */
export function cleanSettings(x: unknown): AlertSettings {
  const o = (x && typeof x === "object" ? x : {}) as { kinds?: Record<string, unknown>; quiet?: Record<string, unknown> };
  const hour = (v: unknown, d: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < 24 ? (v as number) : d);
  const d = DEFAULT_SETTINGS;
  return {
    kinds: Object.fromEntries(ALERT_KINDS.map((k) => [k, typeof o.kinds?.[k] === "boolean" ? o.kinds[k] : d.kinds[k]])) as Record<AlertKind, boolean>,
    quiet: { on: o.quiet?.on === true, from: hour(o.quiet?.from, d.quiet.from), to: hour(o.quiet?.to, d.quiet.to), tz: validTz(o.quiet?.tz) ? (o.quiet!.tz as string) : d.quiet.tz },
  };
}

export function isQuiet(q: AlertSettings["quiet"], now: number): boolean {
  if (!q.on || q.from === q.to) return false;
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: q.tz, hour: "numeric", hourCycle: "h23" }).format(now));
  return q.from < q.to ? h >= q.from && h < q.to : h >= q.from || h < q.to;
}

/** The kind of a print-station alert, from the title the station gives it. */
export function kindOf(title: string): AlertKind {
  if (/instagram/i.test(title)) return "chat";
  if (/mail order/i.test(title)) return "mail";
  if (/running low/i.test(title)) return "supplies";
  if (/order .*(can't be printed|failed)|check order/i.test(title)) return "failed";
  return "printer";
}

/** The same problem said in different words (by the station, by our own health check) is one problem. */
export function problemKey(kind: AlertKind, text: string): string {
  if (kind === "failed") return `failed:${/order (\S{4,})/i.exec(text)?.[1].slice(-6).toLowerCase() ?? "?"}`;
  if (kind === "offline") return "offline";
  if (kind === "mail" || kind === "chat" || kind === "booking") return `${kind}:${text.slice(0, 80)}`;
  // a "paper jam" is a jam
  const word = ["jam", "ribbon", "paper", "lid", "cover", "connect", "log in", "button"].find((w) => text.toLowerCase().includes(w)) ?? "other";
  return `${kind}:${word}`;
}

export const COOL_DOWN_MS: Record<AlertKind, number> = { printer: 20 * 60_000, offline: 20 * 60_000, failed: 60 * 60_000, supplies: 3 * 3600_000, mail: 0, chat: 10 * 60_000, booking: 0 };

/** The tab an alert opens. */
export const alertTab = (kind: AlertKind) => ({ mail: "orders", chat: "chats", booking: "events", printer: "printer", offline: "printer", failed: "printer", supplies: "printer" })[kind];

/** Which alerts went out lately: key → when. */
export type Sent = Record<string, number>;

/** Send it? And what to remember if so. */
export function decide(kind: AlertKind, key: string, settings: AlertSettings, sent: Sent, now: number): { send: boolean; why: string; sent: Sent } {
  if (!settings.kinds[kind]) return { send: false, why: "turned off", sent };
  if (isQuiet(settings.quiet, now)) return { send: false, why: "quiet hours", sent };
  const last = sent[key];
  if (last && now - last < COOL_DOWN_MS[kind]) return { send: false, why: "just sent", sent };
  const fresh = Object.fromEntries(Object.entries(sent).filter(([, at]) => now - at < 24 * 3600_000));
  return { send: true, why: "ok", sent: { ...fresh, [key]: now } };
}
