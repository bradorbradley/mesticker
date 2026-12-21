import { NextRequest, NextResponse } from "next/server";
import { QR_CODE_RE, qrPng } from "@/lib/sheet-qr";

/** The QR + "scan for your stickers" piece printed on a sheet's backing. GET ?side=l|r → PNG. No database needed. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!QR_CODE_RE.test(code)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const side = req.nextUrl.searchParams.get("side") === "l" ? "l" : "r";
  const png = await qrPng(code, side);
  return new NextResponse(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=31536000, immutable" } });
}
