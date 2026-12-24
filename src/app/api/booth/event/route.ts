import { NextRequest, NextResponse } from "next/server";
import { getEvent, setEvent } from "@/lib/booth-event";
import { boothOpen, stationAuthorized } from "@/lib/booth-queue";
import { dbOn } from "@/lib/db";

/**
 * Event settings (see src/lib/booth-event.ts).
 *   GET  → { free }                       anyone (the booth and guest phones read it)
 *   POST { free: true } → { free }        always needs the station key: it makes every sheet free, so no
 *                                         guest's phone may do it, even while the booth controls are open
 *   POST { free: false } → { free }       like the other booth controls (boothOpen)
 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const e = await getEvent();
    // stored: orders and images are kept, so share links, QR codes and the album work
    return NextResponse.json({ free: e.free, stored: dbOn() }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ free: false, stored: false });
  }
}

export async function POST(request: NextRequest) {
  if (!process.env.MCP_SECRET) return NextResponse.json({ error: "Set MCP_SECRET" }, { status: 503 });
  const body = await request.json().catch(() => ({}));
  if (!(body.free === true ? stationAuthorized(request) : boothOpen(request))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (typeof body.free !== "boolean") return NextResponse.json({ error: "Send { free: true | false }" }, { status: 400 });
  try {
    return NextResponse.json(await setEvent({ free: body.free }));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't save" }, { status: 500 });
  }
}
