import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { databaseUrl, dbOn } from "@/lib/db";

/** Is the database reachable (even while the app has it paused)? → { configured, paused, ok, error? } */
export const dynamic = "force-dynamic";

export async function GET() {
  const url = databaseUrl();
  const which = process.env.FRESH_DATABASE_URL ? "fresh" : "old";
  if (!url) return NextResponse.json({ configured: false, paused: !dbOn(), ok: false });
  try {
    await neon(url)`SELECT 1`;
    return NextResponse.json({ configured: true, which, paused: !dbOn(), ok: true });
  } catch (e) {
    return NextResponse.json({ configured: true, which, paused: !dbOn(), ok: false, error: String(e instanceof Error ? e.message : e).slice(0, 160) });
  }
}
