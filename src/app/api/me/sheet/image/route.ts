import { NextRequest, NextResponse } from "next/server";
import { studioGuest } from "@/lib/studio-guest";
import { setSheetImage, studioOn } from "@/lib/studio";

/** Save the finished sheet's picture (made on the phone, uploaded via /api/upload). POST { k, sheet, url } */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  const { k, sheet, url } = (await req.json().catch(() => ({}))) as { k?: string; sheet?: number; url?: string };
  const g = await studioGuest(k);
  if ("error" in g) return NextResponse.json({ error: g.error }, { status: g.status });
  if (typeof url !== "string" || !/^https:\/\/(mesticker\.fun\/api\/images\/|[\w-]+\.public\.blob\.vercel-storage\.com\/)/.test(url)) return NextResponse.json({ error: "Bad image" }, { status: 400 });
  await setSheetImage(Number(sheet), g.guestId, url);
  return NextResponse.json({ ok: true });
}
