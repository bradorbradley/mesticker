/**
 * Page addresses as PostHog may see them. Guest pages are private links (the key IS the login), so
 * an address is only passed on when it is on this list; everything else becomes a pattern.
 */
const PUBLIC = new Set([
  "/", "/make", "/mine", "/events", "/events/terms", "/pets", "/gallery", "/contact", "/privacy", "/terms", "/refunds",
  "/booth", "/booth/christmascarol", "/booth/hanukkah", "/booth/kaborymas", "/booth/milligan", "/booth/snap", "/booth/get", "/booth/paid", "/booth/mine",
  "/christmascarol", "/hanukkah", "/kaborymas",
]);
const PATTERNS: [RegExp, string][] = [
  [/^\/me\/.+/, "/me/:page"],
  [/^\/p\/.+/, "/me/:page"],
  [/^\/s\/.+/i, "/s/:code"],
  [/^\/q\/.+/i, "/q/:code"],
  [/^\/my\/.+/, "/my/:token"],
  [/^\/start\/.+/, "/start/:token"],
  [/^\/booth\/mine\/.+/, "/booth/mine/:id"],
  [/^\/booth\/album\/.+/, "/booth/album/:event"],
  // the friendly page link, /<firstname>-<code>
  [/^\/[a-z0-9-]+-[a-z0-9]{7}$/, "/me/:page"],
];
const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];

/** The owner's own tools: never tracked. */
export const isPrivatePage = (path: string) => /^\/(admin|studio|booth\/(admin|mail|guests|kit|lab|games-lab|printer|relay)|events\/inquiries)(\/|$)/.test(path);
export const surfaceOf = (path: string) => (/^\/booth(\/|$)|^\/(christmascarol|hanukkah|kaborymas)\/?$/.test(path) ? "booth" : cleanPath(path) === "/me/:page" ? "guest_page" : "web");

export function cleanPath(raw: string): string {
  const p = raw.length > 1 ? raw.replace(/\/+$/, "") : raw;
  if (PUBLIC.has(p) || /^\/for\/[a-z-]{1,24}$/.test(p)) return p;
  return PATTERNS.find(([re]) => re.test(p))?.[1] ?? "/:other";
}

const ours = (host: string) => /(^|\.)mesticker\.fun$|\.vercel\.app$|^localhost$/.test(host);

/** An address with nothing private left in it: ours keep the pattern and utm tags, others only the site. */
export function cleanUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "";
  }
  if (!ours(u.hostname)) return u.origin === "null" ? u.protocol : `${u.origin}/`;
  const q = new URLSearchParams();
  for (const k of UTM) if (u.searchParams.has(k)) q.set(k, u.searchParams.get(k)!.slice(0, 100));
  const s = q.toString();
  return `${u.origin}${cleanPath(u.pathname)}${s ? `?${s}` : ""}`;
}

/** Every value in an event, with any address in it cleaned. Page titles go too: they can hold a name. */
export function cleanProps<T>(props: T): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") {
      if (/^[a-z][a-z-]*:\/\//i.test(v)) return cleanUrl(v);
      if (v.startsWith("/")) return cleanPath(v.split(/[?#]/)[0]);
      // an address inside other text (never expected): drop the text
      return /mesticker\.fun\/|\/me\//.test(v) ? "" : v;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object" && !(v instanceof Date)) return Object.fromEntries(Object.entries(v).filter(([k]) => k !== "title" && k !== "$title").map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(props) as T;
}
