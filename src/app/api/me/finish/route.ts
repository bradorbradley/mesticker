import { NextRequest, NextResponse } from "next/server";
import { linkOwner } from "@/lib/studio-guest";
import { getStudioSheet, studioOn } from "@/lib/studio";
import { finishPartySheet } from "@/lib/party-studio";
import { sheetExtras } from "@/lib/me-account";

export const maxDuration = 180;

/**
 * Lay out a guest-page sheet once all 12 stickers are drawn (trim, title, decor, tag), or again
 * with a new title. POST { k, sheet, title?: string | null } → { sheetUrl } | { missing: [i…] }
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
  if (!(await sheetExtras(sheet.id)).theme) return NextResponse.json({ sheetUrl: sheet.sheetUrl });
  try {
    const title = b.title === undefined ? undefined : typeof b.title === "string" ? b.title.replace(/[^\p{L}\p{N} '&.!-]/gu, "").slice(0, 24) : null;
    const sheetUrl = await finishPartySheet(sheet.id, title);
    return NextResponse.json({ sheetUrl, title: (await sheetExtras(sheet.id)).title });
  } catch (e) {
    console.error("[me/finish]", e);
    return NextResponse.json({ error: "Couldn't lay out the sheet, try again" }, { status: 502 });
  }
}
