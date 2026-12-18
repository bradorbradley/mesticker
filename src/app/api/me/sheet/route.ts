import { NextRequest, NextResponse } from "next/server";
import { studioGuest } from "@/lib/studio-guest";
import { setSheetLabelPrompt, addGuestPhoto, dropSheet, guestPhotos, reserveSheet, setSheetHero, sheetsLeft, studioOn, studioPhoto } from "@/lib/studio";
import { customPoses, customPrompt, deckLook } from "@/lib/studio-themes";
import { drawSticker, studioSource } from "@/lib/studio-draw";
import { moderatePrompt } from "@/lib/moderation";
import { uploadImage } from "@/lib/storage";
import { countPeople, describeWithoutNames } from "@/lib/vision";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

export const maxDuration = 120;

/**
 * Start a sheet from the guest's own idea: draw the main sticker from the chosen photo and save it
 * to their account. The sheet's 7 poses are drawn next (/api/me/sheet/pose).
 * POST { k, idea, photo?: data URL (new), photoUrl?: one of theirs } → { sheet, left }
 */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  if (!checkRateLimit(`me-sheet:${getClientIP(req)}`, 30, 3600_000).allowed) return NextResponse.json({ error: "Too many tries, take a break and come back" }, { status: 429 });
  const { k, look: lookId, idea, photo, photoUrl } = (await req.json().catch(() => ({}))) as { k?: string; look?: string; idea?: string; photo?: string; photoUrl?: string };
  const g = await studioGuest(k);
  if ("error" in g) return NextResponse.json({ error: g.error, needAccount: g.status === 403 }, { status: g.status });

  const text = typeof idea === "string" ? idea.trim().slice(0, 240) : "";
  const look = text ? undefined : deckLook(lookId);
  if (!text && !look) return NextResponse.json({ error: "Pick a style or type an idea" }, { status: 400 });
  if (text && !(await moderatePrompt(text)).allowed) return NextResponse.json({ error: "Let's keep it party-friendly. Try different words." }, { status: 400 });

  // the photo: a new one (saved to their account), one of theirs, or the booth photo
  let url: string | null;
  try {
    if (typeof photo === "string" && photo.startsWith("data:image/")) {
      url = await uploadImage((await studioSource(g.orderId, null, photo))!);
      await addGuestPhoto(g.guestId, url);
    } else if (typeof photoUrl === "string" && (await guestPhotos(g.guestId)).includes(photoUrl)) url = photoUrl;
    else url = (await studioPhoto(g.orderId).catch(() => null)) ?? g.creation.photoUrl;
  } catch {
    return NextResponse.json({ error: "Couldn't read that photo, try another" }, { status: 400 });
  }
  if (!url) return NextResponse.json({ error: "Add a photo to start" }, { status: 400 });
  const source = await studioSource(g.orderId, url).catch(() => null);
  if (!source) return NextResponse.json({ error: "Couldn't read that photo, try another" }, { status: 400 });

  const people = await countPeople(source).catch(() => 1);
  const ideas = look ? look.poses : customPoses(text);
  const id = await reserveSheet({ guestId: g.guestId, orderId: g.orderId, look: look?.id ?? "idea", label: text || null, photoUrl: url, people, ideas });
  if (id === null) return NextResponse.json({ error: "You've used your free sheets. Order one to unlock 5 more!", limit: true }, { status: 429 });
  try {
    const crowd = people > 1 ? ` There are ${people} people in the photo: draw ALL ${people} of them together, each one recognizable. Never leave anyone out.` : "";
    let hero: string;
    try {
      hero = await drawSticker(source, (look ? look.prompt + (look.hero ?? "") : customPrompt(text)) + crowd);
    } catch (e) {
      // a typed idea naming a character or brand gets refused: describe it instead and try once more
      if (look || !/safety|moderat|refus|policy/i.test(e instanceof Error ? e.message : "")) throw e;
      const plain = await describeWithoutNames(text);
      hero = await drawSticker(source, customPrompt(plain) + crowd);
      await setSheetLabelPrompt(id, plain);
    }
    await setSheetHero(id, hero);
    const left = await sheetsLeft(g.guestId);
    return NextResponse.json({
      sheet: { id, look: look?.id ?? "idea", label: text || null, photoUrl: url, people, hero, poses: ideas.map(() => null), ideas, sheetUrl: null, createdAt: new Date().toISOString(), bonus: false },
      left: Math.max(0, left.allowed - left.used),
    });
  } catch (e) {
    await dropSheet(id).catch(() => {});
    const msg = e instanceof Error ? e.message : "";
    console.error("[me/sheet]", e);
    return NextResponse.json({ error: /safety|moderat|reject/i.test(msg) ? "That one got blocked. Try a different style or photo." : "Couldn't draw that one, try again (it didn't count)." }, { status: 502 });
  }
}
