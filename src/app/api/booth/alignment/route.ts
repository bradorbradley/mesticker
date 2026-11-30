import { NextRequest, NextResponse } from "next/server";
import { getPrinterAlign, setPrinterAlign } from "@/lib/printer-settings";
import { boothOpen } from "@/lib/booth-queue";
import { MAX_ALIGN_MM } from "../../../../../hardware/station/pixcut/align.mjs";

/**
 * The printer's cut alignment (see src/lib/printer-settings.ts).
 *   GET  → { downMm, rightMm, updatedAt, maxMm }
 *   POST { downMm, rightMm } → the saved value    station key, like the queue (/booth/admin)
 * Values are millimetres, rounded to 0.1 and held to ±5.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ ...(await getPrinterAlign()), maxMm: MAX_ALIGN_MM }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't read" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  if (!process.env.MCP_SECRET) return NextResponse.json({ error: "Set MCP_SECRET" }, { status: 503 });
  if (!boothOpen(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const ok = (v: unknown) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= MAX_ALIGN_MM;
  if (!ok(body.downMm) || !ok(body.rightMm)) return NextResponse.json({ error: `Send { downMm, rightMm } in mm, each between -${MAX_ALIGN_MM} and ${MAX_ALIGN_MM}` }, { status: 400 });
  try {
    return NextResponse.json({ ...(await setPrinterAlign(body)), maxMm: MAX_ALIGN_MM });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't save" }, { status: 500 });
  }
}
