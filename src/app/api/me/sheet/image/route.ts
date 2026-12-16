import { NextRequest, NextResponse } from "next/server";
import { linkOwner } from "@/lib/studio-guest";
import { setSheetImage, studioOn } from "@/lib/studio";

/** Save a finished sheet's picture (made on the phone, uploaded via /api/upload). POST { k, sheet, url } */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  const { k, sheet, url } = (await req.json().catch(() => ({}))) as { k?: string; sheet?: number; url?: string };
  const o = await linkOwner(k);
  if ("error" in o) return NextResponse.json({ error: o.error }, { status: o.status });
  if (typeof url !== "string" || !/^https:\/\/(mesticker\.fun\/api\/images\/|[\w-]+\.public\.blob\.vercel-storage\.com\/)/.test(url)) return NextResponse.json({ error: "Bad image" }, { status: 400 });
  await setSheetImage(Number(sheet), o.ownerId, o.orderId, url);
  return NextResponse.json({ ok: true });
}
