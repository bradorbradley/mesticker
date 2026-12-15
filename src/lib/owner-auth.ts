import { createHash, timingSafeEqual } from "node:crypto";
import { dbOn, getDb } from "@/lib/db";

/** The owner's token (the one minted for /api/booth/eleven), sent as x-owner-token or x-eleven-token. */
export async function ownerAuthorized(req: Request): Promise<boolean> {
  if (!dbOn()) return false;
  const given = req.headers.get("x-owner-token") ?? req.headers.get("x-eleven-token") ?? "";
  if (!given) return false;
  await getDb()`CREATE TABLE IF NOT EXISTS app_tokens (name TEXT PRIMARY KEY, hash TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`;
  const [row] = await getDb()`SELECT hash FROM app_tokens WHERE name = 'eleven'`;
  const hash = createHash("sha256").update(given).digest("hex");
  return !!row && timingSafeEqual(Buffer.from(String(row.hash)), Buffer.from(hash));
}
