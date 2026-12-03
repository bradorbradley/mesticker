import { NextRequest, NextResponse } from "next/server";
import { getOrder, boothOpen } from "@/lib/booth-queue";
import { buildCalibrationJob, buildPrintJob, sheetCount } from "@/lib/print-job";

/**
 * Print data for one sheet of a queued order, for a device that prints by itself
 * (the admin page, over USB or Bluetooth). Auth: the station key, like the queue.
 *
 *   GET ?id=<order>&sheet=<0-based>&light=1 → { ok, issues, warnings, jpeg, plt, preview, sheets }
 *   GET ?calibration=1&light=1              → the cut alignment test sheet, same shape (sheets: 1)
 *
 * `light=1` asks for a smaller image (Bluetooth). jpeg/plt are base64.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST { order: { productId, items, frame? }, sheet?, light? } → the same print data, built from an
 * order sent in the request instead of one read from the queue. For printing with no database:
 * the booth hands its order straight to the admin tab on the same computer (stickers as data URLs).
 */
export async function POST(request: NextRequest) {
  if (!boothOpen(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const { order, sheet = 0, light = false } = await request.json();
    const items = Array.isArray(order?.items) ? order.items.slice(0, 40) : [];
    if (!items.length || !items.every((it: { url?: unknown }) => typeof it.url === "string" && /^(data:image\/|https:\/\/)/.test(it.url))) return NextResponse.json({ error: "Need order.items with images" }, { status: 400 });
    const local = { id: String(order.id ?? "local"), productId: String(order.productId ?? "pose"), items, guides: [], frame: typeof order.frame === "string" ? order.frame : null } as unknown as Parameters<typeof buildPrintJob>[0];
    const job = await buildPrintJob(local, Number(sheet) || 0, light === true);
    return NextResponse.json({ ...job, sheets: sheetCount(local) });
  } catch (e) {
    console.error("[booth/print-job] local order failed:", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't build the sheet" }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  if (!process.env.MCP_SECRET) return NextResponse.json({ error: "Queue is off: set MCP_SECRET" }, { status: 503 });
  if (!boothOpen(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const q = request.nextUrl.searchParams;
  if (q.get("calibration") === "1") {
    try {
      return NextResponse.json({ ...(await buildCalibrationJob(q.get("light") === "1")), sheets: 1 });
    } catch (e) {
      console.error("[booth/print-job] test sheet failed:", e);
      return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't build the test sheet" }, { status: 500 });
    }
  }
  const id = q.get("id");
  const sheet = Number(q.get("sheet") ?? 0);
  if (!id || !Number.isInteger(sheet) || sheet < 0 || sheet > 11) return NextResponse.json({ error: "Need id and sheet" }, { status: 400 });
  try {
    const order = await getOrder(id);
    if (!order) return NextResponse.json({ error: "No such order" }, { status: 404 });
    const job = await buildPrintJob(order, sheet, q.get("light") === "1");
    return NextResponse.json({ ...job, sheets: sheetCount(order) });
  } catch (e) {
    console.error("[booth/print-job] failed:", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't build the sheet" }, { status: 500 });
  }
}
