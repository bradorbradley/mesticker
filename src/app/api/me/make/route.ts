import { NextRequest, NextResponse, after } from "next/server";
import { pageOwner } from "@/lib/studio-guest";
import { addGuestPhoto, dropSheet, getStudioSheet, setSheetPose, guestPhotos, joinVersions, reserveSheet, setSheetHero, setSheetIdeas, sheetsLeft, studioOn, studioPhoto, studioSheets } from "@/lib/studio";
import { DEFAULT_STYLE_ID, customLook, styleById, type CustomStyle } from "@/lib/sticker-styles";
import { PARTY_THEMES, isSceneTheme, partyTheme } from "@/lib/party-themes";
import { conceptFromPhoto, quickTheme } from "@/lib/scene-theme";
import { drawSticker, studioSource } from "@/lib/studio-draw";
import { loggedInAccount } from "@/lib/account-link";
import { signInPage, getStyle, markPrefetch, prefetchFailed, saveStyle, setSheetExtras, setStylePreview, sheetExtras, sheetsExtras } from "@/lib/me-account";
import { drawPose, outfitLock } from "@/lib/sheet-poses";
import { warmDecor, warmTitle } from "@/lib/party-studio";
import { moderatePrompt } from "@/lib/moderation";
import { uploadImage } from "@/lib/storage";
import { getGuest } from "@/lib/guests";
import { countPeople, describeOutfit, styleRecipe } from "@/lib/vision";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";
import { makeOnce } from "@/lib/make-once";

export const maxDuration = 120;

const GENERIC_POSES = [
  "laughing so hard they're crying", "too cool in sunglasses, arms crossed", "heart eyes, hands clasped", "jumping for joy, arms up",
  "dramatic gasp, hands on cheeks", "flexing a bicep with a wink", "dancing mid-groove", "taking a selfie, peace sign",
  "eating a giant slice of pizza", "sleepy, hugging a huge coffee mug", "blowing a kiss",
];

/**
 * Start a sheet on the guest page: the main sticker is drawn now (the 11 poses next, one call
 * each to /api/me/sheet/pose, then /api/me/finish lays out the party sheet).
 * POST { k, style?: preset id, styleId?: saved style, idea?: their own words, photo?: data URL,
 *        photoUrl?: one of theirs, title?: name on the sheet } → { sheet, left, style? }
 * Their first sheet needs nothing; after that they need a phone or email on the account.
 */
/** Asked twice for the same drawing (a dropped connection, a reloaded page): drawn, and counted, once. */
export const POST = (req: NextRequest) => makeOnce(req, draw);

async function draw(req: NextRequest): Promise<NextResponse> {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  if (!checkRateLimit(`me-make:${getClientIP(req)}`, 20, 3600_000).allowed) return NextResponse.json({ error: "Too many tries, take a break and come back" }, { status: 429 });
  const b = (await req.json().catch(() => ({}))) as { k?: string; style?: string; styleId?: number; idea?: string; photo?: string; photoUrl?: string; title?: string; versionOf?: number; feedback?: string };
  let o = await pageOwner(b.k);
  // already signed in, on a page they started on the website before signing in: it's theirs, never ask again
  if (!("error" in o) && !o.hasContact && o.creation.event === "web") {
    const who = await loggedInAccount().catch(() => null);
    if (who) {
      await signInPage(o.orderId, who).catch((e) => console.error("[me/make] sign-in", e));
      o = await pageOwner(b.k);
    }
  }
  if ("error" in o) return NextResponse.json({ error: o.error }, { status: o.status });

  // a new version of one of their sheets: same photo, same look, same name, plus what they want changed
  let base: Awaited<ReturnType<typeof getStudioSheet>> = null;
  let feedback: string | null = null;
  let kept: { theme: string; decor: [string, string] | null } | null = null;
  if (b.versionOf) {
    base = await getStudioSheet(Number(b.versionOf), o.ownerId, o.orderId);
    if (!base?.hero) return NextResponse.json({ error: "Couldn't find that sheet" }, { status: 404 });
    feedback = typeof b.feedback === "string" ? b.feedback.trim().slice(0, 300) : "";
    if (!feedback) return NextResponse.json({ error: "Tell us what to change" }, { status: 400 });
    if (!(await moderatePrompt(feedback)).allowed) return NextResponse.json({ error: "Let's keep it sticker-friendly. Try different words." }, { status: 400 });
    const bx = await sheetExtras(base.id).catch(() => null);
    b.style = styleById(base.look) ? base.look : undefined;
    b.styleId = base.look.startsWith("style:") ? Number(base.look.slice(6)) : bx?.styleId ?? undefined;
    if (!b.style && !b.styleId) b.style = DEFAULT_STYLE_ID;
    b.idea = undefined;
    b.photo = undefined;
    b.photoUrl = base.photoUrl;
    b.title = bx?.title ?? b.title;
    // a sheet themed after its photo keeps that theme (and its poses) in every version
    if (bx?.theme && isSceneTheme(bx.theme)) kept = { theme: bx.theme, decor: bx.decor };
  }
  // what they asked to change, folded into our recipe (it never overrides flattering, cute and recognizable)
  const change = feedback ? ` Change requested for this version: "${feedback}". Apply it while keeping the same cute, flattering, recognizable sticker style; no brand or character names, nothing unkind.` : "";

  const left0 = await sheetsLeft(o.ownerId);
  // an Instagram chat is its own account: no email to ask for, and the chat has its own daily limit (src/lib/ig)
  const inChat = o.creation.event === "instagram";
  if (left0.used >= 1 && !o.hasContact && !inChat) return NextResponse.json({ error: "Add your email to save your stickers and make more", needAccount: true }, { status: 403 });
  if (left0.used >= left0.allowed && !inChat) return NextResponse.json({ error: "You've made all your free sheets. Order one to unlock 5 more!", limit: true }, { status: 429 });

  // the look: a preset, one of their saved styles, or their own words (made into a saved style)
  let preset = styleById(b.style ?? (b.styleId || b.idea ? undefined : DEFAULT_STYLE_ID));
  let custom: CustomStyle | null = null;
  let madeStyle = false;
  if (!preset && b.styleId) custom = await getStyle(Number(b.styleId), o.ownerIds);
  if (!preset && !custom && typeof b.idea === "string" && b.idea.trim()) {
    const idea = b.idea.trim().slice(0, 400);
    if (!(await moderatePrompt(idea)).allowed) return NextResponse.json({ error: "Let's keep it sticker-friendly. Try different words." }, { status: 400 });
    try {
      const r = await styleRecipe(idea, 1, PARTY_THEMES.map((t) => t.id));
      if (!(await moderatePrompt(`${r.theme} ${r.outfit} ${r.poses.join(" ")}`)).allowed) return NextResponse.json({ error: "Let's keep it sticker-friendly. Try different words." }, { status: 400 });
      const poses = r.poses.length >= 11 ? r.poses : r.poses.concat(GENERIC_POSES).slice(0, 11);
      custom = await saveStyle(o.ownerId, { name: r.name, theme: r.theme, outfit: r.outfit, partyTheme: r.partyTheme, decor: r.decor, poses });
      madeStyle = true;
    } catch (e) {
      console.error("[me/make] recipe", e);
      return NextResponse.json({ error: "Something hiccuped, try that again?" }, { status: 502 });
    }
  }
  if (!preset && !custom) preset = styleById(DEFAULT_STYLE_ID);

  // the photo: a new one (saved), one of theirs, or the link's photo
  const booth = (await studioPhoto(o.orderId).catch(() => null)) ?? o.creation.photoUrl;
  let photoUrl: string | null = booth;
  try {
    if (typeof b.photo === "string" && b.photo.startsWith("data:image/")) {
      photoUrl = await uploadImage((await studioSource(o.orderId, null, b.photo))!);
      await addGuestPhoto(o.ownerId, photoUrl);
    } else if (base) {
      photoUrl = base.photoUrl;
    } else if (typeof b.photoUrl === "string" && b.photoUrl !== booth) {
      const mine = new Set([...(await Promise.all(o.ownerIds.map((id) => guestPhotos(id)))).flat(), ...(await studioSheets(o.ownerId, o.orderId)).map((s) => s.photoUrl)]);
      if (mine.has(b.photoUrl)) photoUrl = b.photoUrl;
    }
  } catch {
    return NextResponse.json({ error: "Couldn't read that photo, try another" }, { status: 400 });
  }
  if (!photoUrl) return NextResponse.json({ error: "Take a selfie to start" }, { status: 400 });
  const source = await studioSource(o.orderId, photoUrl).catch(() => null);
  if (!source) return NextResponse.json({ error: "Couldn't read that photo, try another" }, { status: 400 });

  // in parallel (they're quick): how many people, and what they're wearing in the photo, so the main
  // sticker and all 11 poses can start together and still match (styles with their own costume skip it)
  const keepsClothes = !!preset && ["default", "chibi", "yellow"].includes(preset.id) && !preset.prompt.includes("Outfit: a ");
  const t0 = Date.now();
  // the sheet's concept from the photo (trim, lettering, corner stickers, poses that fit the scene). It takes a
  // few seconds longer than the rest, so the main sticker starts without it and only the poses wait for it
  // the trims of their last sheets, so the next one looks different
  const recent = kept ? [] : await studioSheets(o.ownerId, o.orderId).then((all) => sheetsExtras(all.slice(0, 4).map((s) => s.id))).then((m) => [...m.values()].map((x) => partyTheme(x.theme).trim)).catch(() => []);
  const scene = keepsClothes && !kept
    ? Promise.race([conceptFromPhoto(source, undefined, recent), new Promise<null>((r) => setTimeout(() => r(null), 12_000))])
    : null;
  const [people, photoOutfit] = await Promise.all([
    countPeople(source).catch(() => 1),
    keepsClothes ? Promise.race([describeOutfit(source), new Promise<null>((r) => setTimeout(() => r(null), 6000))]) : Promise.resolve(null),
  ]);
  const look = preset ? preset.prompt : customLook(custom!);
  let poses = kept && base!.ideas.length === 11 ? base!.ideas : preset ? preset.poses : custom!.poses.map((p) => `${p}. Full body, just the character and their props.`);
  let theme = kept?.theme ?? (preset ? preset.theme : custom!.partyTheme);
  // styles with their own costume keep their colours, with a trim of their own
  if (!kept && !scene) theme = await quickTheme(theme, null, recent);
  let decor = kept?.decor ?? (preset ? preset.decor : custom!.decor);
  const guest = o.guestId ? await getGuest(o.guestId).catch(() => null) : null;
  const title = (typeof b.title === "string" ? b.title.trim() : guest?.name?.split(" ")[0] ?? "").slice(0, 24) || null;
  const id = await reserveSheet({ guestId: o.ownerId, orderId: o.orderId, look: preset ? preset.id : `style:${custom!.id}`, label: preset ? preset.name : custom!.name, photoUrl, people, ideas: poses });
  if (id === null) return NextResponse.json({ error: "You've made all your free sheets. Order one to unlock 5 more!", limit: true }, { status: 429 });
  // the theme stays empty until the concept is in, so nothing is lettered in the wrong colours meanwhile
  await setSheetExtras(id, { ...(scene ? {} : { theme }), decor, title, styleId: custom?.id ?? null, ...(photoOutfit ? { outfit: photoOutfit } : {}) });
  if (base) await joinVersions(id, base.id, feedback);
  const crowd = people > 1 ? ` There are ${people} people in the photo: draw ALL ${people} of them together, each one recognizable. Never leave anyone out.` : "";
  const heroRun = drawSticker(source, look + (preset ? preset.hero : " The main sticker: waving hello with a big happy smile, showing off the outfit.") + crowd + outfitLock(photoOutfit) + change);
  heroRun.catch(() => {}); // handled below, where it's awaited
  if (scene) {
    const c = await scene;
    if (c) {
      theme = c.stored;
      decor = c.decor;
      poses = [...c.poses.map((p) => `${p}. Full body, just the character and their props.`), ...poses].slice(0, 11);
      await setSheetIdeas(id, poses);
    } else theme = await quickTheme(theme, source, recent);
    await setSheetExtras(id, { theme, decor });
    console.log(`[me/make] scene ${id} ${Date.now() - t0} ms:`, c ? c.theme.name : "none, using the style's own");
  }
  // the 11 poses start NOW, alongside the main sticker (like the booth): each lands in the sheet as it's drawn,
  // and the page's pose calls just pick them up
  const reserved = await getStudioSheet(id, o.ownerId, o.orderId).catch(() => null);
  let posesRun: Promise<unknown> | null = null;
  if (reserved) {
    await markPrefetch(id).catch(() => {});
    posesRun = Promise.all(
      reserved.ideas.map((_, i) =>
        drawPose(reserved, i, source, { outfit: photoOutfit }, change)
          .then((url) => setSheetPose(id, i, url))
          .catch((e) => (console.warn("[me/make] pose", i, e instanceof Error ? e.message : e), prefetchFailed(id, i).catch(() => {})))
      )
    );
  }
  // the corner decor and the title logo get drawn while the stickers are
  const artRun = Promise.all([warmDecor(decor, theme), title ? warmTitle(title, theme) : null]).catch(() => {});
  after(() => artRun);

  try {
    const hero = await heroRun;
    await setSheetHero(id, hero);
    // the poses keep drawing after we answer (the page picks each one up as it lands)
    if (posesRun) after(() => posesRun);
    if (custom && !custom.preview) {
      await setStylePreview(custom.id, hero).catch(() => {});
      custom = { ...custom, preview: hero };
    }
    const left = await sheetsLeft(o.ownerId);
    return NextResponse.json({
      sheet: { id, look: preset ? preset.id : `style:${custom!.id}`, label: preset ? preset.name : custom!.name, photoUrl, people, hero, poses: poses.map(() => null), ideas: poses, sheetUrl: null, createdAt: new Date().toISOString(), bonus: false, title, theme, styleId: custom?.id ?? null },
      left: Math.max(0, left.allowed - left.used),
      ...(madeStyle || custom ? { style: custom } : {}),
    });
  } catch (e) {
    await dropSheet(id).catch(() => {});
    const msg = e instanceof Error ? e.message : "";
    console.error("[me/make]", e);
    // out of image credit (or rate-limited): say so kindly, it isn't their photo
    if (/credit|quota|429|rate limit/i.test(msg) || (e as { status?: number })?.status === 429)
      return NextResponse.json({ error: "Our sticker artist is taking a quick break. Please try again in a few minutes (it didn't count)." }, { status: 503 });
    return NextResponse.json({ error: /safety|moderat|reject|refus/i.test(msg) ? "That one got blocked. Try a different photo or idea." : "Couldn't draw that one, try again (it didn't count)." }, { status: 502 });
  }
}
