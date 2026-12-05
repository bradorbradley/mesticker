import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { dbOn, getDb } from "@/lib/db";
import { saveImage } from "@/lib/image-store";

/**
 * Owner-only ElevenLabs passthrough (the key stays on the server). The first POST {action:"claim"}
 * mints a token and stores only its hash; every later call needs it in x-eleven-token.
 * POST { method, path: "/v1/...", body } → JSON reply as text, or binary saved and returned as a URL.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
async function table() {
  await getDb()`CREATE TABLE IF NOT EXISTS app_tokens (name TEXT PRIMARY KEY, hash TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`;
}

export async function POST(req: NextRequest) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key || !dbOn()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  await table();
  const body = (await req.json().catch(() => ({}))) as { action?: string; method?: string; path?: string; body?: unknown };
  if (body.action === "claim") {
    const token = randomBytes(24).toString("base64url");
    const rows = await getDb()`INSERT INTO app_tokens (name, hash) VALUES ('eleven', ${sha(token)}) ON CONFLICT (name) DO NOTHING RETURNING name`;
    return rows.length ? NextResponse.json({ token }) : NextResponse.json({ error: "already claimed" }, { status: 409 });
  }
  const [row] = await getDb()`SELECT hash FROM app_tokens WHERE name = 'eleven'`;
  const given = sha(req.headers.get("x-eleven-token") ?? "");
  if (!row || !timingSafeEqual(Buffer.from(String(row.hash)), Buffer.from(given))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const method = ["GET", "POST", "DELETE"].includes(String(body.method)) ? String(body.method) : "GET";
  const path = String(body.path ?? "");
  if (!/^\/v\d+\/[\w\-/.,%=&?]*$/.test(path)) return NextResponse.json({ error: "bad path" }, { status: 400 });
  const r = await fetch(`https://api.elevenlabs.io${path}`, {
    method,
    headers: { "xi-api-key": key, ...(body.body ? { "content-type": "application/json" } : {}) },
    body: body.body ? JSON.stringify(body.body) : undefined,
  });
  const type = r.headers.get("content-type") ?? "";
  if (type.includes("json") || type.startsWith("text/")) return new NextResponse(await r.text(), { status: r.status, headers: { "content-type": type } });
  const buf = Buffer.from(await r.arrayBuffer());
  const kind = type.startsWith("video/") ? "video" : type.startsWith("image/") ? "photo" : "audio";
  const url = await saveImage(buf, type.split(";")[0] || "application/octet-stream", kind);
  return NextResponse.json({ status: r.status, url, bytes: buf.length, content_type: type });
}
