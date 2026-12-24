import { createCipheriv, createECDH, createHash, createPrivateKey, hkdfSync, randomBytes, sign } from "node:crypto";

/**
 * Web push with nothing but node:crypto: VAPID (RFC 8292) to say who's sending, aes128gcm
 * (RFC 8291) so only the owner's phone can read it.
 *
 * The sending key is derived from the site's own login secret, so there's no key to create or
 * paste. If that secret ever changes, phones have to turn alerts on again (the page notices).
 */

const b64 = (b: Buffer | Uint8Array | string) => Buffer.from(b as Uint8Array).toString("base64url");
const un64 = (s: string) => Buffer.from(s, "base64url");
const hkdf = (salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) => Buffer.from(hkdfSync("sha256", ikm, salt, info, n));

export interface PushKeys { publicKey: string; d: Buffer }
export interface Subscription { endpoint: string; p256dh: string; auth: string }

const ORDER = BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");

/** A P-256 key pair that's always the same for the same secret. */
export function pushKeys(secret: string): PushKeys {
  if (!secret) throw new Error("No secret to derive the push key from");
  // 48 bytes reduced into [1, n-1]: no usable bias
  const wide = BigInt(`0x${hkdf(Buffer.from("mesticker"), Buffer.from(secret), Buffer.from("web-push vapid p256 v1"), 48).toString("hex")}`);
  const d = Buffer.from(((wide % (ORDER - BigInt(1))) + BigInt(1)).toString(16).padStart(64, "0"), "hex");
  const ec = createECDH("prime256v1");
  ec.setPrivateKey(d);
  return { publicKey: b64(ec.getPublicKey()), d };
}

/** Only the browsers' own push services: a subscription must never make us call anything else. */
export function okEndpoint(url: unknown): url is string {
  if (typeof url !== "string" || url.length > 1000) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.port && !u.username && /^(fcm\.googleapis\.com|(.+\.)?push\.apple\.com|(.+\.)?push\.services\.mozilla\.com|(.+\.)?notify\.windows\.com)$/.test(u.hostname);
  } catch {
    return false;
  }
}

export function okSubscription(x: unknown): Subscription | null {
  const s = x as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  if (!s || !okEndpoint(s.endpoint) || typeof s.keys?.p256dh !== "string" || typeof s.keys.auth !== "string") return null;
  if (un64(s.keys.p256dh).length !== 65 || un64(s.keys.auth).length !== 16) return null;
  return { endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth };
}

export function vapidHeader(endpoint: string, keys: PushKeys, contact: string, now = Date.now()): string {
  const pub = un64(keys.publicKey);
  const key = createPrivateKey({ format: "jwk", key: { kty: "EC", crv: "P-256", d: b64(keys.d), x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) } });
  const body = `${b64(JSON.stringify({ typ: "JWT", alg: "ES256" }))}.${b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: contact }))}`;
  return `vapid t=${body}.${b64(sign("sha256", Buffer.from(body), { key, dsaEncoding: "ieee-p1363" }))}, k=${keys.publicKey}`;
}

/** `fixed`: the salt and one-time key from the RFC's example (tests only). */
export function encrypt(text: string, sub: Pick<Subscription, "p256dh" | "auth">, fixed?: { salt: Buffer; d: Buffer }): Buffer {
  const ec = createECDH("prime256v1");
  if (fixed) ec.setPrivateKey(fixed.d);
  else ec.generateKeys();
  const salt = fixed?.salt ?? randomBytes(16);
  const ours = ec.getPublicKey(), theirs = un64(sub.p256dh);
  const ikm = hkdf(un64(sub.auth), ec.computeSecret(theirs), Buffer.concat([Buffer.from("WebPush: info\0"), theirs, ours]), 32);
  const key = hkdf(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0"), 12);
  const c = createCipheriv("aes-128-gcm", key, nonce);
  const sealed = Buffer.concat([c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([ours.length]), ours, sealed]);
}

export interface PushMessage { title: string; body: string; tag: string; url: string }

/** ok, gone (that phone turned alerts off or the key changed: forget it) or failed (try again another time). */
export async function sendPush(sub: Subscription, msg: PushMessage, keys: PushKeys, contact: string): Promise<"ok" | "gone" | "failed"> {
  if (!okEndpoint(sub.endpoint)) return "gone";
  try {
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        Authorization: vapidHeader(sub.endpoint, keys, contact),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "3600",
        Urgency: "high",
        // the same problem replaces the one that's still on its way
        Topic: createHash("sha256").update(msg.tag).digest("base64url").slice(0, 32),
      },
      body: new Uint8Array(encrypt(JSON.stringify(msg), sub)),
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) return "ok";
    console.warn("[owner-push] push service said", res.status);
    return res.status === 404 || res.status === 410 || res.status === 403 ? "gone" : "failed";
  } catch (e) {
    console.warn("[owner-push] send failed:", e instanceof Error ? e.message : e);
    return "failed";
  }
}
