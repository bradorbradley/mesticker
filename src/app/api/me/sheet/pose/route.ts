import { NextRequest, NextResponse } from "next/server";
import { studioGuest } from "@/lib/studio-guest";
import { getStudioSheet, setSheetPose, studioOn } from "@/lib/studio";
import { ideaPrompt, lookById, lookPrompt } from "@/lib/studio-themes";
import { drawSticker, studioSource } from "@/lib/studio-draw";

export const maxDuration = 120;

/** One of a sheet's pose stickers (drawn once, then reused). POST { k, sheet, i } → { url } */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  const { k, sheet: sheetId, i: rawI } = (await req.json().catch(() => ({}))) as { k?: string; sheet?: number; i?: number };
  const g = await studioGuest(k);
  if ("error" in g) return NextResponse.json({ error: g.error }, { status: g.status });
  const sheet = await getStudioSheet(Number(sheetId), g.guestId);
  const i = Math.floor(Number(rawI));
  if (!sheet?.hero || !(i >= 0 && i < sheet.ideas.length)) return NextResponse.json({ error: "No such sticker" }, { status: 404 });
  if (sheet.poses[i]) return NextResponse.json({ url: sheet.poses[i] });
  try {
    const source = (await studioSource(g.orderId, sheet.photoUrl))!;
    const look = lookById(sheet.look);
    const base = sheet.label ? ideaPrompt(sheet.label) : look ? lookPrompt(look) : ideaPrompt("fun cartoon");
    const crowd = sheet.people > 1 ? ` There are ${sheet.people} people in the photo: draw ALL ${sheet.people} of them together in this sticker, each one recognizable. Never leave anyone out.` : "";
    const url = await drawSticker(source, `${base} Pose and expression for this sticker: ${sheet.ideas[i]}. ${sheet.people > 1 ? "The same people" : "Same person"}, same hairstyle and outfit, fully recognizable.${crowd} No text, captions or letters anywhere.`);
    await setSheetPose(sheet.id, i, url);
    return NextResponse.json({ url });
  } catch (e) {
    console.error("[me/sheet/pose]", e);
    return NextResponse.json({ error: "Couldn't draw that one" }, { status: 502 });
  }
}
