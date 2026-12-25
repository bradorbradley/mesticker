import { NextResponse } from "next/server";
import { chatPicture } from "@/lib/ig/picture";

/** A sticker or sheet as the JPEG we send in an Instagram chat: /dm/pic/<image id>.jpg (see src/lib/ig/picture.ts). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const pic = await chatPicture((await params).id.replace(/\.jpg$/, "")).catch((e) => {
    console.error("[dm/pic]", e instanceof Error ? e.message : e);
    return null;
  });
  if (!pic) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(pic), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable" } });
}
