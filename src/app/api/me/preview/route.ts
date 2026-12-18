import { NextRequest, NextResponse } from "next/server";
import { orderFromKey } from "@/lib/me-link";
import { getCreation } from "@/lib/guests";
import { claimPreview, releaseGeneration, fillGeneration, studioOn, studioPhoto } from "@/lib/studio";
import { PREVIEW_LOOKS, lookById, lookPrompt } from "@/lib/studio-themes";
import { drawSticker, studioSource } from "@/lib/studio-draw";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

export const maxDuration = 120;

/**
 * A free "see yourself as…" preview: the guest's booth photo in one of a few looks, made the
 * first time they open their page (no email needed, doesn't count against their free stickers).
 */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  if (!checkRateLimit(`me-preview:${getClientIP(req)}`, 40, 3600_000).allowed) return NextResponse.json({ error: "Too many tries" }, { status: 429 });
  const { k, look: id } = (await req.json().catch(() => ({}))) as { k?: string; look?: string };
  const orderId = orderFromKey(k);
  const creation = orderId ? await getCreation(orderId) : null;
  const look = lookById(id);
  if (!orderId || !creation) return NextResponse.json({ error: "This link isn't valid" }, { status: 404 });
  if (!look || !PREVIEW_LOOKS.includes(look.id)) return NextResponse.json({ error: "Unknown look" }, { status: 400 });

  const slot = await claimPreview(orderId, creation.guestId ?? null, look.id);
  if (slot === "pending") return NextResponse.json({ pending: true });
  if (typeof slot !== "number") return NextResponse.json({ url: slot.url, look: look.id });
  try {
    const source = await studioSource(orderId, (await studioPhoto(orderId).catch(() => null)) ?? creation.photoUrl);
    if (!source) throw new Error("no photo");
    const url = await drawSticker(source, lookPrompt(look));
    await fillGeneration(slot, url);
    return NextResponse.json({ url, look: look.id });
  } catch (e) {
    await releaseGeneration(slot).catch(() => {});
    console.error("[me/preview]", e);
    return NextResponse.json({ error: "Couldn't draw that one" }, { status: 502 });
  }
}
