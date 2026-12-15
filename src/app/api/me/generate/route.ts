import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { orderFromKey } from "@/lib/me-link";
import { getCreation, getGuest, hasEmail } from "@/lib/guests";
import { STUDIO_LIMIT, fillGeneration, releaseGeneration, reserveGeneration, studioOn, studioPhoto } from "@/lib/studio";
import { STICKER_SUFFIX, resolvePresetPrompt, stylePresets } from "@/lib/presets";
import { moderatePrompt } from "@/lib/moderation";
import { generateSticker } from "@/lib/image-providers";
import { loadImageBuffer } from "@/lib/sheet-render";
import { uploadImage } from "@/lib/storage";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";
import { recordGeneration } from "@/lib/spend-tracker";

export const maxDuration = 120;

/**
 * One new sticker for a returning guest, from their booth photo or a new selfie, in a preset style
 * or their own idea. Each account gets STUDIO_LIMIT of these (failed ones don't count).
 */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  if (!checkRateLimit(`me-gen:${getClientIP(req)}`, 30, 3600_000).allowed) return NextResponse.json({ error: "Too many tries, take a break and come back" }, { status: 429 });
  const { k, style, idea, photo } = (await req.json().catch(() => ({}))) as { k?: string; style?: string; idea?: string; photo?: string };
  const orderId = orderFromKey(k);
  const creation = orderId ? await getCreation(orderId) : null;
  if (!orderId || !creation?.guestId) return NextResponse.json({ error: "This link isn't valid" }, { status: 404 });
  const guest = await getGuest(creation.guestId);
  if (!guest || !hasEmail(guest.email)) return NextResponse.json({ error: "Add your email first", needAccount: true }, { status: 403 });

  // the prompt: a preset style, or the guest's own idea in our sticker look
  let prompt: string;
  let label: string;
  const preset = stylePresets.find((p) => p.id === style && p.id !== "custom" && p.id !== "random");
  const text = typeof idea === "string" ? idea.trim().slice(0, 240) : "";
  if (text) {
    const mod = await moderatePrompt(text);
    if (!mod.allowed) return NextResponse.json({ error: "Let's keep it party-friendly. Try different words." }, { status: 400 });
    prompt = `Transform this photo into a polished cartoon caricature sticker of this exact person (or people): big expressive head, smaller body, bold clean outlines, rich colors. Keep their real face shape, eyes, nose, smile, skin tone, hairstyle and hair color so friends know them instantly. Theme and style: ${text}. No text or letters anywhere.${STICKER_SUFFIX}`;
    label = text;
  } else if (preset) {
    prompt = resolvePresetPrompt(preset.id).prompt;
    label = preset.name;
  } else return NextResponse.json({ error: "Pick a style or type an idea" }, { status: 400 });

  // the source photo: a new selfie, or the one from the booth
  let source: Buffer;
  try {
    if (typeof photo === "string" && photo.startsWith("data:image/")) source = await loadImageBuffer(photo);
    else if ((await studioPhoto(orderId)) ?? creation.photoUrl) source = await loadImageBuffer(((await studioPhoto(orderId)) ?? creation.photoUrl)!);
    else return NextResponse.json({ error: "Take a selfie to start" }, { status: 400 });
    source = await sharp(source).rotate().resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
  } catch {
    return NextResponse.json({ error: "Couldn't read that photo, try another" }, { status: 400 });
  }

  const slot = await reserveGeneration(guest.id, orderId, label);
  if (slot === null) return NextResponse.json({ error: `You've made all ${STUDIO_LIMIT} new stickers. Order a sheet, or message us for more!`, limit: true }, { status: 429 });
  try {
    const out = await generateSticker(`data:image/jpeg;base64,${source.toString("base64")}`, prompt, "preview");
    recordGeneration("preview");
    const url = out.image.startsWith("data:") ? await uploadImage(out.image) : out.image;
    await fillGeneration(slot, url);
    return NextResponse.json({ url, style: label });
  } catch (e) {
    await releaseGeneration(slot).catch(() => {});
    const msg = e instanceof Error ? e.message : "";
    console.error("[me/generate]", e);
    return NextResponse.json({ error: /safety|moderat|reject/i.test(msg) ? "That one got blocked. Try a different style or photo." : "Couldn't make that sticker, try again (it didn't count)." }, { status: 502 });
  }
}
