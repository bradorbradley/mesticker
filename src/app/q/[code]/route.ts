import { NextRequest, NextResponse } from "next/server";
import { qrTarget } from "@/lib/sheet-qr";

/** A printed sheet's QR: /q/<CODE> → that sheet's page (or its claim link). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const url = await qrTarget(code.toUpperCase()).catch(() => null);
  return NextResponse.redirect(url ?? new URL("/", req.url), 302);
}
