import { NextRequest, NextResponse, after } from "next/server";
import { awaitingPayment, bumpOrder, claimNext, finish, getOrder, listOrders, loadStationReport, saveStationReport, markVerified, setStage, stationAuthorized, QUEUE_STAGES, type QueueStage, type QueueStatus } from "@/lib/booth-queue";
import { checkoutPaid } from "@/lib/booth-payment";
import { logHealth, stationHealth } from "@/lib/station-health";
import { alertMissingPaid } from "@/lib/booth-paid";

/**
 * Print queue for the booth's print station (the Mac next to the PixCut).
 * Auth: the station key (MCP_SECRET) as `Authorization: Bearer …` or `?key=…`.
 *
 *   GET  ?status=queued|printing|done|failed   → { orders }   (no status: latest 50)
 *   POST { action: "claim", boothId?, includeUnverified? } → { order | null }
 *   POST { action: "done" | "failed" | "requeue", id, error? } → { order }
 *   POST { action: "progress", id, stage: "preparing" | "printing" } → { ok }  (shown live on the guest's screen)
 *   POST { action: "cancel", id } | { action: "cancel_all" } → cancelled (a cancelled order is never retried by the station)
 *   POST { action: "check", id } → { status }
 *
 * Orders are added by /api/booth/kit as soon as the booth has a checkout
 * (unpaid), and "claim" asks Stripe whether those have been paid since. It
 * only returns Stripe-verified orders, plus no-checkout ones (free mode / cash)
 * when includeUnverified is true, so a stranger posting kits can't burn paper.
 */

export const dynamic = "force-dynamic";

const CANCELLED = "cancelled by the owner";

const STATUSES: QueueStatus[] = ["queued", "printing", "done", "failed"];

function guard(request: NextRequest) {
  if (!process.env.MCP_SECRET) return NextResponse.json({ error: "Queue is off: set MCP_SECRET" }, { status: 503 });
  if (!stationAuthorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return null;
}

export async function GET(request: NextRequest) {
  const denied = guard(request);
  if (denied) return denied;
  if (request.nextUrl.searchParams.get("station")) return NextResponse.json({ station: await loadStationReport().catch(() => null) });
  const status = request.nextUrl.searchParams.get("status") as QueueStatus | null;
  if (status && !STATUSES.includes(status)) return NextResponse.json({ error: "Bad status" }, { status: 400 });
  try {
    return NextResponse.json({ orders: await listOrders(status ?? undefined) });
  } catch (e) {
    console.error("[booth/queue] list failed:", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Queue failed" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const denied = guard(request);
  if (denied) return denied;
  try {
    const body = await request.json().catch(() => ({}));
    const action = String(body.action ?? "");
    if (action === "claim") {
      const boothId = body.boothId ? String(body.boothId) : null;
      // orders sent before payment: ask Stripe whether they've been paid since
      const pending = await awaitingPayment();
      await Promise.all(pending.map(async (o) => o.checkoutId && (await checkoutPaid(o.checkoutId, o.productId)) && markVerified(o.id)));
      return NextResponse.json({ order: await claimNext(boothId, body.includeUnverified === true) });
    }
    if (action === "progress") {
      const stage = String(body.stage ?? "") as QueueStage;
      if (!body.id || !QUEUE_STAGES.includes(stage)) return NextResponse.json({ error: "progress needs id and stage (preparing|printing)" }, { status: 400 });
      return NextResponse.json({ ok: await setStage(String(body.id), stage, typeof body.detail === "string" ? body.detail.slice(0, 80) : null) });
    }
    // the owner's stop button: everything waiting or printing is cancelled (nothing prints until reprinted by hand)
    if (action === "cancel_all") {
      const live = [...(await listOrders("queued", 500)), ...(await listOrders("printing", 500))];
      await Promise.all(live.map((o) => finish(o.id, "failed", CANCELLED)));
      return NextResponse.json({ cancelled: live.length });
    }
    if (action === "cancel") {
      if (!body.id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
      return NextResponse.json({ order: await finish(String(body.id), "failed", CANCELLED) });
    }
    if (action === "bump") {
      if (!body.id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
      return NextResponse.json({ ok: await bumpOrder(String(body.id)) });
    }
    // the station's heartbeat (every few seconds): what it sees right now
    if (action === "report") {
      const r = body.report ?? {};
      const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(999, Math.round(v))) : null);
      const prev = await loadStationReport().catch(() => null);
      const report = {
        at: new Date().toISOString(),
        connected: r.connected === true,
        kind: typeof r.kind === "string" ? r.kind.slice(0, 30) : null,
        printer: String(r.printer ?? "").slice(0, 200),
        alerts: Array.isArray(r.alerts) ? r.alerts.slice(0, 10).map((a: unknown) => String(a).slice(0, 80)) : [],
        auto: r.auto === true,
        current: r.current && typeof r.current === "object" ? { id: String(r.current.id ?? ""), sheet: Number(r.current.sheet) || 0, sheets: Number(r.current.sheets) || 0, text: String(r.current.text ?? "").slice(0, 120) } : null,
        waiting: Number(r.waiting) || 0,
        printedThisSession: Number(r.printedThisSession) || 0,
        paperLeft: count(r.paperLeft),
        inkLeft: count(r.inkLeft),
        log: Array.isArray(r.log) ? r.log.slice(0, 15).map((l: unknown) => String(l).slice(0, 200)) : [],
        agent: String(request.headers.get("user-agent") ?? "").slice(0, 160),
      };
      await saveStationReport(report);
      // the floor's health in the runtime log: once a minute, and right away when the station's state changes
      const changed = !prev
        || prev.connected !== report.connected
        || prev.printer !== report.printer
        || prev.auto !== report.auto
        || prev.alerts.join() !== report.alerts.join()
        || (prev.current?.id ?? "") !== (report.current?.id ?? "");
      const newMinute = !prev || Math.floor(Date.parse(prev.at) / 60_000) !== Math.floor(Date.parse(report.at) / 60_000);
      if (changed || newMinute) after(() => stationHealth().then((h) => logHealth(h, changed ? "station changed" : "heartbeat")).catch(() => {}));
      // a guest who paid but whose order never arrived: the station can't see it, so check on its heartbeat
      if (newMinute) after(() => alertMissingPaid("station heartbeat").catch(() => 0));
      return NextResponse.json({ ok: true });
    }
    // the station asks before each sheet: still mine to print?
    if (action === "check") {
      const o = body.id ? await getOrder(String(body.id)) : null;
      return NextResponse.json({ status: o?.status ?? null });
    }
    if (action === "done" || action === "failed" || action === "requeue") {
      if (!body.id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
      // the station's own retry (and its "failed") never bring back an order someone cancelled meanwhile
      if (body.retry === true || action === "failed") {
        const cur = await getOrder(String(body.id));
        if (cur && cur.status !== "printing" && cur.status !== "queued") return NextResponse.json({ order: cur, skipped: "not printing any more" });
      }
      const order = await finish(String(body.id), action, body.error ? String(body.error) : undefined);
      if (!order) return NextResponse.json({ error: "No such order" }, { status: 404 });
      return NextResponse.json({ order });
    }
    return NextResponse.json({ error: "action must be claim, progress, done, failed or requeue" }, { status: 400 });
  } catch (e) {
    console.error("[booth/queue] failed:", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Queue failed" }, { status: 500 });
  }
}
