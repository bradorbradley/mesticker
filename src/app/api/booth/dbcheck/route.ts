import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { databaseUrl, dbOn } from "@/lib/db";
import { r2Get, r2On, r2Put, r2Shape } from "@/lib/r2";

/** image storage: R2 connected and answering (writes and reads back a tiny file) */
async function images() {
  if (!r2On()) return { r2: false };
  try {
    await r2Put("healthcheck.txt", Buffer.from("ok"), "text/plain");
    const back = await r2Get("healthcheck.txt");
    return { r2: true, r2ok: back?.data.toString() === "ok" };
  } catch (e) {
    const cause = e instanceof Error && e.cause ? ` (${String((e.cause as Error).message ?? e.cause).slice(0, 120)})` : "";
    return { r2: true, r2ok: false, r2error: String(e instanceof Error ? e.message : e).slice(0, 160) + cause, shape: r2Shape() };
  }
}

/** Is the database reachable (even while the app has it paused)? → { configured, paused, ok, error? } */
export const dynamic = "force-dynamic";

export async function GET() {
  const img = await images();
  const url = databaseUrl();
  const which = process.env.FRESH_DATABASE_URL ? "fresh" : "old";
  if (!url) return NextResponse.json({ configured: false, paused: !dbOn(), ok: false, ...img });
  try {
    await neon(url)`SELECT 1`;
    return NextResponse.json({ configured: true, which, paused: !dbOn(), ok: true, ...img });
  } catch (e) {
    return NextResponse.json({ configured: true, which, paused: !dbOn(), ok: false, error: String(e instanceof Error ? e.message : e).slice(0, 160), ...img });
  }
}
