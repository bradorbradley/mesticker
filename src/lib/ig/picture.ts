import sharp from "sharp";
import { getImage } from "@/lib/image-store";
import { sendImage, sendImageFile } from "@/lib/ig/api";

/**
 * Our pictures, the way Instagram takes them: a plain JPEG, well under its 8 MB. They have their own
 * address (/dm/pic/…) because robots.txt keeps robots out of /api/, and Meta's picture fetcher is one.
 */
const SITE = "https://mesticker.fun";
const idOf = (url: string) => /\/api\/images\/([\w.-]+)$/.exec(url)?.[1] ?? null;

export const pictureUrl = (url: string) => (idOf(url) ? `${SITE}/dm/pic/${idOf(url)}.jpg` : url);

export async function chatPicture(id: string): Promise<Buffer | null> {
  const img = await getImage(id);
  if (!img?.contentType.startsWith("image/")) return null;
  return sharp(img.data).rotate().resize(1600, 2000, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 88 }).toBuffer();
}

/** By its address; if Instagram can't get it there, the file itself. */
export async function sendPicture(to: string, url: string): Promise<string> {
  try {
    return await sendImage(to, pictureUrl(url));
  } catch (e) {
    const id = idOf(url);
    const file = id ? await chatPicture(id) : null;
    if (!file) throw e;
    console.warn("[ig] picture by address refused, sending the file:", e instanceof Error ? e.message : e);
    return sendImageFile(to, file);
  }
}
