import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Talking to Instagram (Meta's messaging API). Everything that depends on how the Meta app is set up
 * is an environment variable, so a different host, account id or version needs no code change:
 *  IG_ACCESS_TOKEN  the token that can send as @mesticker.fun (never logged)
 *  IG_APP_SECRET    checks that a webhook call really came from Meta
 *  IG_VERIFY_TOKEN  any made-up phrase, typed again in Meta's webhook form
 *  IG_GRAPH_URL     default https://graph.facebook.com/v27.0
 *  IG_NODE          whose /messages we post to, default "me"
 */
const base = () => `${process.env.IG_GRAPH_URL || "https://graph.facebook.com/v27.0"}/${process.env.IG_NODE || "me"}`;
const token = () => process.env.IG_ACCESS_TOKEN || "";

export const igOn = () => !!(token() && process.env.IG_APP_SECRET);

/** Meta signs the raw body with the app secret: `X-Hub-Signature-256: sha256=<hex>`. */
export function signedByMeta(raw: string, header: string | null): boolean {
  const secret = process.env.IG_APP_SECRET;
  if (!secret || !header?.startsWith("sha256=")) return false;
  const want = Buffer.from(createHmac("sha256", secret).update(raw).digest("hex"));
  const got = Buffer.from(header.slice(7));
  return want.length === got.length && timingSafeEqual(want, got);
}

/** TEST BRANCH ONLY: nothing goes to Instagram, the replies are collected here. */
export const captured: { at: number; message: unknown }[] = [];
export async function graph(path: string, body?: unknown): Promise<Record<string, unknown>> {
  if (body !== undefined || !path.startsWith("/")) {
    const form: unknown = body;
    if (body && !(form instanceof FormData)) captured.push({ at: Date.now(), message: (body as { message: unknown }).message });
    return { message_id: `test-${Date.now()}-${captured.length}` };
  }
  const url = path.startsWith("/") ? base() + path : `${base().slice(0, base().lastIndexOf("/"))}/${path}`;
  const r = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token()}`, ...((body as unknown) instanceof FormData ? {} : { "Content-Type": "application/json" }) },
    ...(body ? { body: (body as object) instanceof FormData ? (body as FormData) : JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(30_000),
  });
  const j = (await r.json().catch(() => ({}))) as { error?: { message?: string; code?: number; error_subcode?: number; error_user_msg?: string; fbtrace_id?: string } } & Record<string, unknown>;
  if (!r.ok || j.error) throw new Error(`Instagram ${r.status} (${[j.error?.code ?? "?", j.error?.error_subcode].filter(Boolean).join("/")}): ${[j.error?.message, j.error?.error_user_msg, j.error?.fbtrace_id].filter(Boolean).join(" · ").slice(0, 300)}`);
  return j;
}

const send = async (to: string, message: unknown) => String((await graph("/messages", { recipient: { id: to }, messaging_type: "RESPONSE", message })).message_id ?? "");

export type Reply = { title: string; payload: string };
export type Button = { type: "web_url"; title: string; url: string } | { type: "postback"; title: string; payload: string };

/** Each returns the id of the message sent. */
export const sendText = (to: string, text: string, replies?: Reply[]) =>
  send(to, { text: text.slice(0, 900), ...(replies?.length ? { quick_replies: replies.map((q) => ({ content_type: "text", title: q.title.slice(0, 20), payload: q.payload })) } : {}) });
export const sendImage = (to: string, url: string) => send(to, { attachment: { type: "image", payload: { url } } });
/** The picture's own bytes, so Instagram has nothing to fetch. */
export async function sendImageFile(to: string, jpeg: Buffer): Promise<string> {
  const f = new FormData();
  f.set("recipient", JSON.stringify({ id: to }));
  f.set("messaging_type", "RESPONSE");
  f.set("message", JSON.stringify({ attachment: { type: "image", payload: {} } }));
  f.set("filedata", new Blob([new Uint8Array(jpeg)], { type: "image/jpeg" }), "stickers.jpg");
  return String((await graph("/messages", f)).message_id ?? "");
}
export const sendButtons = (to: string, text: string, buttons: Button[]) =>
  send(to, { attachment: { type: "template", payload: { template_type: "button", text: text.slice(0, 640), buttons: buttons.slice(0, 3) } } });

/** Their @handle, so the owner can find the chat. Null when Instagram won't say. */
export async function handleOf(id: string): Promise<string | null> {
  const j = await graph(`${encodeURIComponent(id)}?fields=username`).catch(() => null);
  return typeof j?.username === "string" ? j.username : null;
}

/** The photo they sent (a short-lived link on Meta's own servers). */
export async function fetchPhoto(url: string): Promise<Buffer> {
  const u = new URL(url);
  if (u.protocol !== "https:" || !/(^|\.)(fbcdn\.net|fbsbx\.com|cdninstagram\.com|mesticker\.fun)$/.test(u.hostname)) throw new Error("Not an Instagram photo link");
  const r = await fetch(u, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`Photo ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length > 25_000_000) throw new Error("Photo too big");
  return b;
}
