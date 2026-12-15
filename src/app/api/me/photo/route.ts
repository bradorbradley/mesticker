import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { getCreation } from "@/lib/guests";
import { ownerAuthorized } from "@/lib/owner-auth";
import { setStudioPhoto } from "@/lib/studio";
import { loadImageBuffer } from "@/lib/sheet-render";
import { uploadImage } from "@/lib/storage";

export const maxDuration = 60;

/** Owner only: set the photo a guest's studio starts from. POST { orderId, image: data URL or https URL } */
export async function POST(req: NextRequest) {
  if (!(await ownerAuthorized(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { orderId, image } = (await req.json().catch(() => ({}))) as { orderId?: string; image?: string };
  if (typeof orderId !== "string" || !(await getCreation(orderId))) return NextResponse.json({ error: "no such order" }, { status: 404 });
  if (typeof image !== "string") return NextResponse.json({ error: "missing image" }, { status: 400 });
  const jpeg = await sharp(await loadImageBuffer(image)).rotate().resize(1280, 1280, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  const url = await uploadImage(`data:image/jpeg;base64,${jpeg.toString("base64")}`);
  await setStudioPhoto(orderId, url);
  return NextResponse.json({ url });
}
