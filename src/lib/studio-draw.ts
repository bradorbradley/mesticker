import sharp from "sharp";
import { generateSticker, type Tier } from "@/lib/image-providers";
import { loadImageBuffer } from "@/lib/sheet-render";
import { uploadImage } from "@/lib/storage";
import { recordGeneration } from "@/lib/spend-tracker";
import { studioPhoto } from "@/lib/studio";

/** The photo a studio sticker starts from: a new selfie, else the owner-picked photo, else the booth photo. */
export async function studioSource(orderId: string, boothPhoto: string | null, selfie?: unknown): Promise<string | null> {
  let buf: Buffer;
  if (typeof selfie === "string" && selfie.startsWith("data:image/")) buf = await loadImageBuffer(selfie);
  else {
    const url = (await studioPhoto(orderId).catch(() => null)) ?? boothPhoto;
    if (!url) return null;
    buf = await loadImageBuffer(url);
  }
  buf = await sharp(buf).rotate().resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
  return `data:image/jpeg;base64,${buf.toString("base64")}`;
}

/** Draw one sticker and store it; returns its public url. */
export async function drawSticker(source: string, prompt: string, tier: Tier = "preview"): Promise<string> {
  const out = await generateSticker(source, prompt, tier);
  recordGeneration(tier === "print" ? "print" : "preview");
  return out.image.startsWith("data:") ? await uploadImage(out.image) : out.image;
}
