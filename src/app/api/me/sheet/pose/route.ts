import { NextRequest, NextResponse } from "next/server";
import { linkOwner } from "@/lib/studio-guest";
import { getStudioSheet, setSheetPose, studioOn } from "@/lib/studio";
import { SAFE_POSES, customPosePrompt, deckLook, deckPosePrompt } from "@/lib/studio-themes";
import { drawSticker, fillRefusedPose, finishSheet, studioSource } from "@/lib/studio-draw";

export const maxDuration = 120;

/** One of a sheet's pose stickers (drawn once, then reused). POST { k, sheet, i } → { url } */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  const { k, sheet: sheetId, i: rawI } = (await req.json().catch(() => ({}))) as { k?: string; sheet?: number; i?: number };
  const o = await linkOwner(k);
  if ("error" in o) return NextResponse.json({ error: o.error }, { status: o.status });
  const sheet = await getStudioSheet(Number(sheetId), o.ownerId, o.orderId);
  const i = Math.floor(Number(rawI));
  if (!sheet?.hero || !(i >= 0 && i < sheet.ideas.length)) return NextResponse.json({ error: "No such sticker" }, { status: 404 });
  if (sheet.poses[i]) return NextResponse.json({ url: sheet.poses[i], sheetUrl: sheet.sheetUrl ?? (await finishSheet(sheet.id).catch(() => null)) });
  try {
    const source = (await studioSource(o.orderId, sheet.photoUrl))!;
    const look = deckLook(sheet.look);
    const idea = sheet.promptIdea ?? sheet.label ?? "a fun party";
    const prompt = look ? deckPosePrompt(look, sheet.ideas[i], sheet.people) : customPosePrompt(idea, sheet.label ? sheet.ideas[i].split(sheet.label).join(idea) : sheet.ideas[i], sheet.people);
    const safe = look ? deckPosePrompt(look, SAFE_POSES[i % SAFE_POSES.length], sheet.people) : customPosePrompt(idea, SAFE_POSES[i % SAFE_POSES.length], sheet.people);
    // a pose the image model refuses is swapped for a safe one, so the sheet still fills up
    const url = await drawSticker(source, prompt).catch(() => drawSticker(source, safe));
    await setSheetPose(sheet.id, i, url);
    // the last sticker in: lay out the finished sheet
    const sheetUrl = await finishSheet(sheet.id).catch((e) => (console.error("[me/sheet/finish]", e), null));
    return NextResponse.json({ url, sheetUrl });
  } catch (e) {
    console.error("[me/sheet/pose]", e);
    // refused even after the fallbacks: reuse one of the sheet's other poses here
    const filled = await fillRefusedPose(sheet.id, i).catch(() => null);
    const again = await getStudioSheet(sheet.id, o.ownerId, o.orderId).catch(() => null);
    if (again?.poses[i]) return NextResponse.json({ url: again.poses[i], sheetUrl: filled });
    return NextResponse.json({ error: "Couldn't draw that one" }, { status: 502 });
  }
}
