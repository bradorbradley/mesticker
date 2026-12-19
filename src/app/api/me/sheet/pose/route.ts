import { NextRequest, NextResponse } from "next/server";
import { linkOwner } from "@/lib/studio-guest";
import { getStudioSheet, setSheetPose, studioOn, type StudioSheet } from "@/lib/studio";
import { prefetchPending, sheetExtras } from "@/lib/me-account";
import { drawPose, posePrompts } from "@/lib/sheet-poses";
import { drawSticker, drawWithRefs, fillRefusedPose, finishSheet, studioSource } from "@/lib/studio-draw";
import { sheetRefs } from "@/lib/design-chat";

export const maxDuration = 120;

/**
 * One of a sheet's pose stickers (drawn once, then reused). POST { k, sheet, i } → { url, sheetUrl }
 * Party-template sheets (the guest page's) are laid out by /api/me/finish once all are drawn;
 * older sheets lay themselves out here when the last pose comes in.
 */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  const { k, sheet: sheetId, i: rawI } = (await req.json().catch(() => ({}))) as { k?: string; sheet?: number; i?: number };
  const o = await linkOwner(k);
  if ("error" in o) return NextResponse.json({ error: o.error }, { status: o.status });
  const sheet = await getStudioSheet(Number(sheetId), o.ownerId, o.orderId);
  const i = Math.floor(Number(rawI));
  if (!sheet?.hero || !(i >= 0 && i < sheet.ideas.length)) return NextResponse.json({ error: "No such sticker" }, { status: 404 });
  const extras = await sheetExtras(sheet.id).catch(() => null);
  const party = !!extras?.theme;
  const finish = () => (party ? Promise.resolve(null) : finishSheet(sheet.id).catch((e) => (console.error("[me/sheet/finish]", e), null)));
  if (sheet.poses[i]) return NextResponse.json({ url: sheet.poses[i], sheetUrl: sheet.sheetUrl ?? (await finish()) });
  // /api/me/make is already drawing this one (in parallel with the main sticker): wait for it rather than drawing it twice
  for (let n = 0; n < 80 && (await prefetchPending(sheet.id, i).catch(() => false)); n++) {
    await new Promise((r) => setTimeout(r, 1000));
    const now = await getStudioSheet(sheet.id, o.ownerId, o.orderId).catch(() => null);
    if (now?.poses[i]) return NextResponse.json({ url: now.poses[i], sheetUrl: null });
  }
  try {
    const source = (await studioSource(o.orderId, sheet.photoUrl))!;
    // a pose the image model refuses is swapped for a safe one, so the sheet still fills up
    // a designed sheet can have other people or pets (from their other photos) in some stickers
    const refs = party ? await sheetRefs(sheet.id).catch(() => null) : null;
    const withThem = (refs?.per?.[i + 1] ?? []).map((j) => refs!.photos[j - 1]).filter(Boolean);
    const url = withThem.length
      ? await (async () => {
          const [prompt, safe] = await posePrompts(sheet, i, extras?.outfit);
          return drawWithRefs(source, withThem, prompt).catch(() => drawSticker(source, safe));
        })()
      : await drawPose(sheet, i, source, extras);
    await setSheetPose(sheet.id, i, url);
    return NextResponse.json({ url, sheetUrl: await finish() });
  } catch (e) {
    console.error("[me/sheet/pose]", e);
    // refused even after the fallbacks: reuse one of the sheet's other stickers here
    const again = await getStudioSheet(sheet.id, o.ownerId, o.orderId).catch(() => null);
    if (party && again) {
      const drawn = [again.hero, ...again.poses].filter((p): p is string => !!p);
      if (drawn.length >= 4 && !again.poses[i]) {
        await setSheetPose(sheet.id, i, drawn[i % drawn.length]);
        return NextResponse.json({ url: drawn[i % drawn.length], sheetUrl: null });
      }
    } else if (again) {
      const filled = await fillRefusedPose(sheet.id, i).catch(() => null);
      const after = await getStudioSheet(sheet.id, o.ownerId, o.orderId).catch(() => null);
      if (after?.poses[i]) return NextResponse.json({ url: after.poses[i], sheetUrl: filled });
    }
    return NextResponse.json({ error: "Couldn't draw that one" }, { status: 502 });
  }
}
