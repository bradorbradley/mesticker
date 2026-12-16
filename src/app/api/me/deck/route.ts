import { NextRequest, NextResponse } from "next/server";
import { linkOwner } from "@/lib/studio-guest";
import { claimDeckSheet, deckOrderPeople, dropSheet, resetDeckSheet, setSheetHero, studioOn, studioPhoto } from "@/lib/studio";
import { deckLook } from "@/lib/studio-themes";
import { drawSticker, studioSource } from "@/lib/studio-draw";
import { countPeople } from "@/lib/vision";
import { ownerAuthorized } from "@/lib/owner-auth";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

export const maxDuration = 180;

/**
 * A ready-made style for a guest's page: their main sticker in one of the deck looks, drawn once
 * (free, no email needed). POST { k, look } → { sheet } | { pending: true }.
 * Owner only: { orderId, look, reset: true } throws it away so it's drawn again.
 */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { k?: string; look?: string; orderId?: string; reset?: boolean };
  if (body.reset) {
    if (!(await ownerAuthorized(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    if (!body.orderId || !/^[\w-]{8,64}$/.test(body.orderId)) return NextResponse.json({ error: "bad order" }, { status: 400 });
    await resetDeckSheet(body.orderId, String(body.look));
    return NextResponse.json({ ok: true });
  }
  if (!checkRateLimit(`me-deck:${getClientIP(req)}`, 80, 3600_000).allowed) return NextResponse.json({ error: "Too many tries" }, { status: 429 });
  const o = await linkOwner(body.k);
  if ("error" in o) return NextResponse.json({ error: o.error }, { status: o.status });
  const look = deckLook(body.look);
  if (!look) return NextResponse.json({ error: "Unknown style" }, { status: 400 });
  const photoUrl = (await studioPhoto(o.orderId).catch(() => null)) ?? o.creation.photoUrl;
  if (!photoUrl) return NextResponse.json({ error: "No photo" }, { status: 400 });

  const known = await deckOrderPeople(o.orderId);
  let source: string | null = null;
  let people = known ?? 1;
  if (known === null) {
    source = await studioSource(o.orderId, photoUrl).catch(() => null);
    if (!source) return NextResponse.json({ error: "Couldn't read the photo" }, { status: 400 });
    people = await countPeople(source).catch(() => 1);
  }
  const slot = await claimDeckSheet({ orderId: o.orderId, ownerId: o.ownerId, look: look.id, photoUrl, people, ideas: look.poses });
  if (slot === "pending") return NextResponse.json({ pending: true });
  if (typeof slot !== "number") return NextResponse.json({ sheet: slot });
  try {
    source ??= (await studioSource(o.orderId, photoUrl))!;
    const crowd = people > 1 ? ` There are ${people} people in the photo: draw ALL ${people} of them together, each one recognizable.` : "";
    const hero = await drawSticker(source, look.prompt + (look.hero ?? "") + crowd, "print");
    await setSheetHero(slot, hero);
    return NextResponse.json({
      sheet: { id: slot, look: look.id, label: null, photoUrl, people, hero, poses: look.poses.map(() => null), ideas: look.poses, sheetUrl: null, createdAt: new Date().toISOString(), bonus: true },
    });
  } catch (e) {
    await dropSheet(slot).catch(() => {});
    console.error("[me/deck]", e);
    return NextResponse.json({ error: "Couldn't draw that one" }, { status: 502 });
  }
}
