import { NextRequest, NextResponse } from "next/server";
import { linkOwner } from "@/lib/studio-guest";
import { LIMITS_ON, cloneAsVersion, getStudioSheet, setSheetHidden, setSheetHero, setSheetIdeas, setSheetLookPhoto, sheetById, sheetsLeft, studioOn } from "@/lib/studio";
import { resetSticker, unfinishSheet } from "@/lib/design-chat";
import { prepareGiftCopy, sheetLook, homeSheet } from "@/lib/design-agent";
import { setSheetExtras, sheetExtras } from "@/lib/me-account";
import { drawSticker, studioSource } from "@/lib/studio-draw";
import { joinOutfit, outfitLock, splitOutfit } from "@/lib/sheet-poses";
import { planSheetEdit, stickerCaptions } from "@/lib/vision";
import { joinIdea, splitIdea } from "@/lib/sheet-ideas";
import { moderatePrompt } from "@/lib/moderation";
import { conceptFromWords } from "@/lib/scene-theme";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

export const maxDuration = 120;
const SUFFIX = ". Full body, just the character and their props.";
const withSuffix = (t: string) => joinIdea(splitIdea(t).moment + SUFFIX, splitIdea(t).wearing);

/**
 * Change a sheet without leaving the page: POST { k, sheet, text } → { sheet, reply }
 * The request is read against the sheet's 12 stickers (by number or by what each shows), and a
 * new DRAFT version is made (not in use until they pick it): stickers to redraw are cleared (the
 * page draws them and lays the draft out), the main sticker is redrawn here, the name is changed,
 * or a whole new look clears them all. The sheet itself is never changed.
 */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  if (!checkRateLimit(`me-edit:${getClientIP(req)}`, 40, 3600_000).allowed) return NextResponse.json({ error: "Too many changes, take a break" }, { status: 429 });
  const b = (await req.json().catch(() => ({}))) as { k?: string; sheet?: number; text?: string; /** they've only seen the first sticker: the other 11 aren't drawn yet */ first?: boolean };
  const o = await linkOwner(b.k);
  if ("error" in o) return NextResponse.json({ error: o.error }, { status: o.status });
  const text = typeof b.text === "string" ? b.text.trim().slice(0, 400) : "";
  if (!text) return NextResponse.json({ error: "Tell us what to change" }, { status: 400 });
  if (!(await moderatePrompt(text)).allowed) return NextResponse.json({ error: "Let's keep it sticker-friendly. Try different words." }, { status: 400 });
  const base = await getStudioSheet(Number(b.sheet), o.ownerId, o.orderId);
  if (!base?.hero) return NextResponse.json({ error: "Couldn't find that sheet" }, { status: 404 });
  // an Instagram chat has its own daily limit (src/lib/ig), and a tweak there isn't a whole new sheet
  if (LIMITS_ON && o.creation.event !== "instagram") {
    const left = await sheetsLeft(o.ownerId);
    if (left.used >= left.allowed) return NextResponse.json({ error: "You've used your free sheets. Order one to unlock 5 more!", limit: true }, { status: 429 });
  }

  // what each sticker shows, by position (a studio sheet has none stored yet: look at the pictures once)
  let ideas = base.ideas.map((t) => t.replace(SUFFIX, ""));
  if (!ideas.length || ideas.every((t) => !t || t === "gift")) {
    ideas = await stickerCaptions(base.poses.map((p) => p ?? "").filter(Boolean));
    await setSheetIdeas(base.id, ideas).catch(() => {});
  }
  const [heroIdea] = await stickerCaptions([base.hero]);
  const x = await sheetExtras(base.id);
  let plan: Awaited<ReturnType<typeof planSheetEdit>>;
  try {
    plan = await planSheetEdit(text, [heroIdea, ...ideas], x.title, b.first === true);
  } catch (e) {
    console.error("[me/edit] plan", e);
    if ((e as { status?: number })?.status === 429) return NextResponse.json({ error: "Our sticker artist is taking a quick break. Try again in a few minutes." }, { status: 503 });
    return NextResponse.json({ error: "Something hiccuped, try that again?" }, { status: 502 });
  }
  // another drawing style, or different clothes everywhere, means every sticker again
  const newStyle = plan.style && plan.style !== base.look ? plan.style : null;
  const mix = plan.outfits.length >= 10;
  const restyle = plan.restyle || (newStyle || plan.looks || (plan.outfit && !mix && (!plan.changes.length || b.first)) ? plan.outfit || "same moment" : null);
  // clothes for single stickers: the same moment in other clothes
  if (!restyle) for (const c of plan.outfits) if (!plan.changes.some((x) => x.n === c.n)) plan.changes.push({ n: c.n, idea: splitIdea(c.n === 1 ? heroIdea : ideas[c.n - 2] ?? "a fun pose").moment });
  const wearing = (n: number, idea: string) => joinIdea(idea, plan.outfits.find((c) => c.n === n)?.outfit ?? splitIdea(idea).wearing ?? (plan.outfit || n === 1 ? null : splitIdea(ideas[n - 2] ?? "").wearing));
  const titleAsked = (typeof plan.title === "string" && plan.title.trim()) || /\b(no|remove|without|delete|drop)\b.{0,12}\b(name|title)\b/i.test(text);
  if (!plan.changes.length && !titleAsked && !restyle && !plan.theme) return NextResponse.json({ error: "Not sure what to change. Try e.g. \"swap sticker 6 for her surfing\"." }, { status: 400 });

  // a new theme: trim, title lettering and corner stickers (and fresh poses when every sticker changes too)
  const words = `${plan.theme}. Their words: "${text}"`;
  const concept = plan.theme ? ((await conceptFromWords(words, !!restyle, base.people)) ?? (await conceptFromWords(words, !!restyle, base.people))) : null;
  if (plan.theme && !concept && !plan.changes.length && !titleAsked && !restyle) return NextResponse.json({ error: "Couldn't make that theme, try different words" }, { status: 502 });

  const id = await cloneAsVersion(base.id, text, { activate: false });
  if (!id) return NextResponse.json({ error: "Couldn't start a new version, try again" }, { status: 500 });
  try {
    await prepareGiftCopy(id, base.id).catch((e) => console.error("[me/edit] gift copy", e));
    if (newStyle) await setSheetLookPhoto(id, newStyle, null);
    // new clothes for the whole sheet replace the ones from the photo (the groovy look brings its own)
    const was = splitOutfit(x.outfit);
    if (mix) await setSheetExtras(id, { outfit: joinOutfit(null, was.looks) });
    if (restyle && (plan.outfit || plan.looks || newStyle === "retro"))
      await setSheetExtras(id, { outfit: joinOutfit(newStyle === "retro" ? null : plan.outfit ?? was.outfit, [was.looks, plan.looks].filter(Boolean).join("; ").slice(-300) || null) });
    const copy = (await sheetById(id))!;
    await setSheetIdeas(id, ideas.map(withSuffix));
    // a whole new look: every sticker again, with the new look folded in (kept as this version's note)
    const fresh = restyle && concept && concept.poses.length >= 8 ? [...concept.poses, ...ideas.map((t) => `${splitIdea(t).moment}, ${restyle}`)].slice(0, 11) : null;
    const changes = restyle && fresh ? [{ n: 1, idea: `waving hello with a big smile, ${restyle}` }, ...fresh.map((t, i) => ({ n: i + 2, idea: t }))] : restyle ? [{ n: 1, idea: `${heroIdea}, ${restyle}` }, ...ideas.map((t, i) => ({ n: i + 2, idea: joinIdea(`${splitIdea(t).moment}, ${restyle}`, splitIdea(t).wearing) }))] : plan.changes;
    // "make it beachy, and have me surfing in number 3": the single stickers they named win
    if (restyle) for (const c of plan.changes) changes[c.n - 1] = c;
    // "SUFFIX" goes on the moment, the clothes for just that sticker stay behind it
    for (const c of changes) c.idea = wearing(c.n, plan.outfit ? splitIdea(c.idea).moment : c.idea);
    for (const c of changes.filter((c) => c.n > 1)) await resetSticker(id, c.n - 1, withSuffix(c.idea), null);
    const hero = changes.find((c) => c.n === 1);
    if (hero) {
      const source = (await studioSource(o.orderId, copy.photoUrl))!;
      const url = await drawSticker(source, (await sheetLook(copy.look)) + ` The main sticker: ${hero.idea}.` + (base.people > 1 ? ` There are ${base.people} people in the photo: draw ALL of them together, each one recognizable.` : "") + outfitLock((await sheetExtras(id)).outfit, splitIdea(hero.idea).wearing));
      await setSheetHero(id, url);
    }
    // the old trim is dropped, so the draft is laid out in the new one
    if (concept) await setSheetExtras(id, { theme: concept.stored, decor: concept.decor, frame: null });
    // a new name only when they asked for one (the model's null means "unchanged" unless they asked to remove it)
    const newTitle = typeof plan.title === "string" ? plan.title.trim().slice(0, 24) : "";
    if (newTitle) await setSheetExtras(id, { title: newTitle });
    else if (/\b(no|remove|without|delete|drop)\b.{0,12}\b(name|title)\b/i.test(text)) await setSheetExtras(id, { title: null });
    await unfinishSheet(id);
    const sheet = await homeSheet(id);
    return NextResponse.json({ sheet, reply: plan.reply });
  } catch (e) {
    console.error("[me/edit]", e);
    await setSheetHidden(id, true).catch(() => {});
    const msg = e instanceof Error ? e.message : "";
    return NextResponse.json({ error: /safety|moderat|refus/i.test(msg) ? "That one got blocked. Try different words." : /credit|quota|429/i.test(msg) ? "Our sticker artist is taking a quick break. Try again in a few minutes." : "Couldn't make that change, try again" }, { status: 502 });
  }
}
