import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * A guest's private "my stickers" link: /me/<orderId>.<sig>. Order ids show up in public places
 * (the event album), so the link carries an HMAC of the order id that only the server can make.
 */
const secret = () => process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || process.env.MCP_SECRET || "";
const sig = (orderId: string) => createHmac("sha256", secret()).update(`me:${orderId}`).digest("base64url").slice(0, 22);

export function meKey(orderId: string): string {
  if (!secret()) throw new Error("No signing secret configured");
  return `${orderId}.${sig(orderId)}`;
}

/** The order id a link key stands for, or null if the key is forged or malformed. */
export function orderFromKey(key: unknown): string | null {
  if (typeof key !== "string" || key.length > 120 || !secret()) return null;
  const [orderId, given] = decodeURIComponent(key).split(".");
  if (!orderId || !given || !/^[\w-]{8,64}$/.test(orderId)) return null;
  const want = Buffer.from(sig(orderId));
  const got = Buffer.from(given);
  return want.length === got.length && timingSafeEqual(want, got) ? orderId : null;
}
