/**
 * Cloudflare R2 (S3-compatible) for images: free 10 GB, no download fees. Signed requests with
 * AWS Signature V4, no SDK. On when R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and
 * R2_BUCKET are set in Vercel. Images are still served at mesticker.fun/api/images/<id>.
 */
import { createHash, createHmac } from "node:crypto";

const clean = (v: string | undefined) => (v ?? "").trim().replace(/^["']|["']$/g, "");
/** the account id is a 32-character hex string; accept it pasted as a full endpoint URL too */
const accountId = (v: string | undefined) => {
  const c = clean(v);
  return c.match(/[0-9a-f]{32}/i)?.[0].toLowerCase() ?? c;
};
const env = () => ({
  account: accountId(process.env.R2_ACCOUNT_ID),
  key: clean(process.env.R2_ACCESS_KEY_ID),
  secret: clean(process.env.R2_SECRET_ACCESS_KEY),
  bucket: clean(process.env.R2_BUCKET).replace(/^\/+|\/+$/g, ""),
});
/** what's set, without the secrets: for the health check */
export const r2Shape = () => {
  const { account, key, secret, bucket } = env();
  return { accountLooksRight: /^[0-9a-f]{32}$/.test(account ?? ""), accountLength: (account ?? "").length, keyLength: (key ?? "").length, secretLength: (secret ?? "").length, bucket };
};
export const r2On = () => {
  const e = env();
  return !!(e.account && e.key && e.secret && e.bucket);
};

const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
const hmac = (k: string | Buffer, s: string) => createHmac("sha256", k).update(s).digest();

async function r2(method: "PUT" | "GET" | "DELETE", id: string, body?: Buffer, contentType?: string, query = "") {
  const { account, key, secret, bucket } = env();
  const host = `${account}.r2.cloudflarestorage.com`;
  const path = id ? `/${bucket}/${encodeURIComponent(id)}` : `/${bucket}`;
  const now = new Date();
  const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const day = amz.slice(0, 8);
  const payload = sha(body ?? "");
  const headers: Record<string, string> = { host, "x-amz-content-sha256": payload, "x-amz-date": amz };
  if (contentType) headers["content-type"] = contentType;
  const names = Object.keys(headers).sort();
  const canonical = [method, path, query, names.map((n) => `${n}:${headers[n]}\n`).join(""), names.join(";"), payload].join("\n");
  const scope = `${day}/auto/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amz, scope, sha(canonical)].join("\n");
  const kSign = hmac(hmac(hmac(hmac(`AWS4${secret}`, day), "auto"), "s3"), "aws4_request");
  const sig = createHmac("sha256", kSign).update(toSign).digest("hex");
  const auth = `AWS4-HMAC-SHA256 Credential=${key}/${scope}, SignedHeaders=${names.join(";")}, Signature=${sig}`;
  const { host: _h, ...send } = headers;
  void _h;
  return fetch(`https://${host}${path}${query ? `?${query}` : ""}`, { method, headers: { ...send, authorization: auth }, body: body ? new Uint8Array(body) : undefined, cache: "no-store" });
}

export async function r2Put(id: string, buf: Buffer, contentType: string) {
  const res = await r2("PUT", id, buf, contentType);
  if (!res.ok) throw new Error(`R2 upload failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
}

export async function r2Get(id: string): Promise<{ data: Buffer; contentType: string } | null> {
  const res = await r2("GET", id);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`R2 read failed: ${res.status}`);
  return { data: Buffer.from(await res.arrayBuffer()), contentType: res.headers.get("content-type") ?? "application/octet-stream" };
}

/** Gone afterwards, whether or not it was there. */
export async function r2Delete(id: string) {
  if (!id) throw new Error("R2 delete needs a file name"); // without one the request would be about the whole bucket
  const res = await r2("DELETE", id);
  if (!res.ok && res.status !== 404) throw new Error(`R2 delete failed: ${res.status}`);
}

/** object keys after `startAfter` that begin with `prefix` (ListObjectsV2), up to 1000 */
export async function r2List(prefix: string, startAfter: string): Promise<{ id: string; size: number; at: string }[]> {
  const enc = (v: string) => encodeURIComponent(v).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  const query = [`list-type=2`, `max-keys=1000`, `prefix=${enc(prefix)}`, `start-after=${enc(startAfter)}`].sort().join("&");
  const res = await r2("GET", "", undefined, undefined, query);
  if (!res.ok) throw new Error(`R2 list failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  const xml = await res.text();
  return [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map((m) => ({
    id: m[1].match(/<Key>([^<]+)<\/Key>/)?.[1] ?? "",
    size: Number(m[1].match(/<Size>(\d+)<\/Size>/)?.[1] ?? 0),
    at: m[1].match(/<LastModified>([^<]+)<\/LastModified>/)?.[1] ?? "",
  }));
}
