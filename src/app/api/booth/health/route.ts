import { NextResponse, after } from "next/server";
import { stationHealth } from "@/lib/station-health";
import { alertMissingPaid } from "@/lib/booth-paid";

/**
 * GET → is the print floor OK right now? { state, urgent, problems[], heartbeatSeconds, printer,
 * autoPrint, printingNow, queue: { waiting, oldestWaitSeconds, printing, printingSeconds, … } }.
 *
 * Public on purpose, like /api/booth/order-status: it lets a watcher (or the owner's phone) check
 * the floor without the station key. It holds counts and the printer's own status words only:
 * no order ids, no checkout ids, no images, no guest details, no station log.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const h = await stationHealth();
    if (h.paidNotQueued) after(() => alertMissingPaid("health check").catch(() => 0));
    return NextResponse.json(h, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[station-health] health failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ state: "unknown", urgent: true, problems: ["Health check couldn't read the queue (database?)"] }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
