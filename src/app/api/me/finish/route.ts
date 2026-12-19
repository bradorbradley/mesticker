import { NextRequest, NextResponse } from "next/server";
import { linkOwner } from "@/lib/studio-guest";
import { getStudioSheet, sheetById, studioOn } from "@/lib/studio";
import { finishPartySheet, isStandard, standardizeSheet } from "@/lib/party-studio";
import { sheetExtras } from "@/lib/me-account";
import { giftFrameForSheet } from "@/lib/gifts";
import { sheetLayers } from "@/lib/sheet-layers";

export const maxDuration = 180;

const cleanTitle = (t: unknown) => (typeof t === "string" ? t.replace(/[^\p{L}\p{N} '&.!-]/gu, "").slice(0, 24) : null);

/**
 * Lay out a guest-page sheet once all 12 stickers are drawn (trim, title, decor, tag), or again
 * with a new title. An older sheet (not on the template yet) is moved onto it, keeping its stickers.
 * POST { k, sheet, title?: string | null } → { sheetUrl, title, layers } | { missing: [i…] }
 */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  const b = (await req.json().catch(() => ({}))) as { k?: string; sheet?: number; title?: string | null };
  const o = await linkOwner(b.k);
  if ("error" in o) return NextResponse.json({ error: o.error }, { status: o.status });
  const sheet = await getStudioSheet(Number(b.sheet), o.ownerId, o.orderId);
  if (!sheet?.hero) return NextResponse.json({ error: "No such sheet" }, { status: 404 });
  const missing = sheet.poses.map((p, i) => (p ? -1 : i)).filter((i) => i >= 0);
  if (missing.length) return NextResponse.json({ missing });
  try {
    const x0 = await sheetExtras(sheet.id);
    const title = b.title === undefined ? undefined : cleanTitle(b.title);
    let sheetUrl: string | null;
    if (!isStandard(sheet.look, x0)) sheetUrl = await standardizeSheet(sheet.id, title ?? null);
    // a gift keeps the title it was designed with
    else if (sheet.look === "gift") sheetUrl = x0.theme ? await finishPartySheet(sheet.id) : sheet.sheetUrl;
    else sheetUrl = await finishPartySheet(sheet.id, title);
    const [x, s] = await Promise.all([sheetExtras(sheet.id), sheetById(sheet.id)]);
    const frame = x.frame ?? (sheet.look === "gift" ? await giftFrameForSheet(sheet.id).catch(() => null) : null);
    return NextResponse.json({ sheetUrl, title: x.title, theme: x.theme, layers: sheetLayers(frame, s?.items) });
  } catch (e) {
    console.error("[me/finish]", e);
    return NextResponse.json({ error: "Couldn't lay out the sheet, try again" }, { status: 502 });
  }
}
