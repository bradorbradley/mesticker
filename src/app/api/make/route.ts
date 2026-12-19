import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { claimCreation, fillCreation } from "@/lib/guests";
import { getDb } from "@/lib/db";
import { studioOn } from "@/lib/studio";
import { loadImageBuffer } from "@/lib/sheet-render";
import { uploadImage } from "@/lib/storage";
import { meKey } from "@/lib/me-link";
import { auth } from "@/lib/auth";
import { saveContact } from "@/lib/me-account";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

export const maxDuration = 60;

/** Most new sheets started from mesticker.fun/make per hour, for everyone together (a spend guard). */
const HOURLY_CAP = Number(process.env.MAKE_HOURLY_CAP) || 120;

/**
 * The website's front door: a selfie or an uploaded photo starts a new private page
 * (/me/<key>), which then draws their first sheet in the MeSticker look.
 * POST { photo: data URL } → { k }
 */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  const ip = getClientIP(req);
  if (!checkRateLimit(`make:${ip}`, 8, 3600_000).allowed) return NextResponse.json({ error: "That's a lot of photos! Take a break and come back in a bit." }, { status: 429 });
  const { photo } = (await req.json().catch(() => ({}))) as { photo?: string };
  if (typeof photo !== "string" || !photo.startsWith("data:image/") || photo.length > 12_000_000) return NextResponse.json({ error: "Take a selfie or pick a photo to start" }, { status: 400 });
  const [n] = await getDb()`SELECT COUNT(*)::int AS n FROM guest_creations WHERE event = 'web' AND created_at > NOW() - INTERVAL '1 hour'`.catch(() => [{ n: 0 }]);
  if (Number(n.n) >= HOURLY_CAP) return NextResponse.json({ error: "We're super busy right now, try again in a few minutes!" }, { status: 503 });

  let url: string;
  try {
    const jpeg = await sharp(await loadImageBuffer(photo)).rotate().resize(1280, 1280, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    url = await uploadImage(`data:image/jpeg;base64,${jpeg.toString("base64")}`);
  } catch {
    return NextResponse.json({ error: "Couldn't read that photo, try another" }, { status: 400 });
  }
  const orderId = randomUUID();
  await claimCreation(orderId, null, "web");
  await fillCreation(orderId, { photoUrl: url, stickerUrl: null, stickers: [], sheets: [] });
  // signed in with Google already: the page is theirs (name + verified email) from the start
  const session = await auth().catch(() => null);
  const email = session?.user?.email?.trim().toLowerCase();
  if (email) await saveContact(orderId, { name: session?.user?.name ?? null, email, phone: null, instagram: null, sms: false }).catch(() => {});
  return NextResponse.json({ k: meKey(orderId) });
}
