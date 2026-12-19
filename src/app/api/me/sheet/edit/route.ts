import { NextRequest, NextResponse } from "next/server";
import { linkOwner } from "@/lib/studio-guest";
import { getStudioSheet, setSheetHidden, setSheetLabel, studioOn } from "@/lib/studio";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

/**
 * A guest tidies their Library: rename a sheet, or delete it (it's hidden from their page; still
 * counts toward their free sheets, and past orders still print).
 * POST { k, sheet, label } → { ok, label } · POST { k, sheet, remove: true } → { ok }
 */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  if (!checkRateLimit(`me-edit:${getClientIP(req)}`, 120, 3600_000).allowed) return NextResponse.json({ error: "Too many tries, take a break and come back" }, { status: 429 });
  const b = (await req.json().catch(() => ({}))) as { k?: string; sheet?: number; label?: string; remove?: boolean };
  const o = await linkOwner(b.k);
  if ("error" in o) return NextResponse.json({ error: o.error }, { status: o.status });
  const sheet = await getStudioSheet(Number(b.sheet), o.ownerId, o.orderId);
  if (!sheet) return NextResponse.json({ error: "No such sheet" }, { status: 404 });
  if (b.remove) {
    await setSheetHidden(sheet.id, true);
    return NextResponse.json({ ok: true });
  }
  const label = typeof b.label === "string" ? b.label.replace(/\s+/g, " ").trim().slice(0, 40) : "";
  if (!label) return NextResponse.json({ error: "Give it a name" }, { status: 400 });
  await setSheetLabel(sheet.id, label);
  return NextResponse.json({ ok: true, label });
}
