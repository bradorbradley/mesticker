import { NextRequest, NextResponse } from "next/server";
import { linkOwner } from "@/lib/studio-guest";
import { activateVersion, deleteVersion, getStudioSheet, hideSheetGroup, renameSheet, sheetVersions, studioOn } from "@/lib/studio";
import { getCreation, getGuest, hasEmail } from "@/lib/guests";
import { setPartyPageInfo } from "@/lib/me-account";

/**
 * A guest tidying their own page. POST { k, ... }:
 *  { sheet, action: "rename", label } · { sheet, action: "delete" } (the sheet and its versions, hidden, recoverable)
 *  { sheet, action: "activate" } (this version is the one used) · { sheet, action: "deleteVersion" } (never the last)
 *  { party, action: "rename", label } · { party, action: "delete" } (a party sheet, off their page)
 * → { ok, versions? }
 */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  const b = (await req.json().catch(() => ({}))) as { k?: string; sheet?: number; party?: string; action?: string; label?: string };
  const o = await linkOwner(b.k);
  if ("error" in o) return NextResponse.json({ error: o.error }, { status: o.status });
  const label = typeof b.label === "string" ? b.label.trim().slice(0, 60) : "";

  if (typeof b.party === "string") {
    const c = await getCreation(b.party);
    let mine = !!c && (c.orderId === o.orderId || (!!o.guestId && c.guestId === o.guestId));
    if (c && !mine && c.guestId && o.guestId) {
      const [a, g] = await Promise.all([getGuest(c.guestId), getGuest(o.guestId)]);
      mine = !!a && !!g && hasEmail(a.email) && a.email.toLowerCase() === g.email.toLowerCase();
    }
    if (!mine) return NextResponse.json({ error: "Couldn't find that sheet" }, { status: 404 });
    if (b.action === "rename" && label) await setPartyPageInfo(b.party, { label });
    else if (b.action === "delete") await setPartyPageInfo(b.party, { hidden: true });
    else return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  const sheet = await getStudioSheet(Number(b.sheet), o.ownerId, o.orderId);
  if (!sheet) return NextResponse.json({ error: "Couldn't find that sheet" }, { status: 404 });
  if (b.action === "rename" && label) await renameSheet(sheet.id, label);
  else if (b.action === "delete") await hideSheetGroup(sheet.id);
  else if (b.action === "activate") await activateVersion(sheet.id);
  else if (b.action === "deleteVersion") {
    if (!(await deleteVersion(sheet.id))) return NextResponse.json({ error: "That's the only version, keep at least one" }, { status: 400 });
  } else return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  const versions = await sheetVersions(sheet.id).catch(() => []);
  return NextResponse.json({ ok: true, versions: versions.map((v) => ({ id: v.id, active: v.active })) });
}
