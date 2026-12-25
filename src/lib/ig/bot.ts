import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { POST as makeSheet } from "@/app/api/me/make/route";
import { POST as editSheet } from "@/app/api/me/edit/route";
import { POST as drawPose } from "@/app/api/me/sheet/pose/route";
import { POST as finishSheet } from "@/app/api/me/finish/route";
import { claimCreation, fillCreation } from "@/lib/guests";
import { uploadImage } from "@/lib/storage";
import { activateVersion, setSheetIdeas, sheetById } from "@/lib/studio";
import { conceptFromWords } from "@/lib/scene-theme";
import { loadImageBuffer } from "@/lib/sheet-render";
import { joinOutfit, splitOutfit } from "@/lib/sheet-poses";
import { meKey } from "@/lib/me-link";
import { setSheetExtras, sheetExtras } from "@/lib/me-account";
import { warmDecor, warmTitle } from "@/lib/party-studio";
import { moderatePrompt } from "@/lib/moderation";
import { tellOwner } from "@/lib/owner-alert";
import { dollars, sheetTotal } from "@/lib/studio-price";
import { fetchPhoto, handleOf, sendButtons, sendText, type Button, type Reply } from "@/lib/ig/api";
import { pictureUrl, sendPicture } from "@/lib/ig/picture";
import { ABOUT_STICKERS, readMessage, type Meaning } from "@/lib/ig/read";
import { ASKED, PERSON_HOURS, changeWaiting, claimDelivery, clearProblem, firstTime, getChat, holdChange, isOurs, lock, moveStage, notJustSaid, putInbox, rememberOurs, setHandle, setHuman, setName, setOrder, setOwnClothes, setProblem, setRetry, setSheet, setStage, setStep, spend, takeChange, takeInbox, unlock, unspend, wakeBot, type Ask, type Chat, type Item, type Quiet } from "@/lib/ig/store";

/**
 * Making and buying a sheet inside an Instagram chat. Every chat is at ONE step (`stage`), every step is
 * one question with buttons, and anything we can't place gets that question again:
 *   photo   "send me a photo"
 *   review  first sticker: Looks good / Change it (typing here = what to change)
 *   theme   "what theme?": type it / Choose for me
 *   sheet   the other 11 are drawn (the name on top is asked meanwhile; the sheet never waits for it)
 *   done    the sheet: Buy / Buy 2 / Change something → our Stripe checkout (/dm/buy)
 * Messages sent close together are answered as one. Feedback sent while we draw is worked in. A failure
 * offers "Try again". A person is the last resort (refunds, complaints, existing orders, or when asked for).
 */
const SITE = "https://mesticker.fun";
/** the starter buttons on an empty chat (set on Instagram by /api/instagram/setup) */
export const STARTERS: { question: string; payload: string }[] = [
  { question: "Make my sticker sheet", payload: "START" },
  { question: "Buy a sheet as a gift", payload: "GIFT" },
  { question: "Book the booth", payload: "BOOTH" },
  { question: "I have a question", payload: "QUESTION" },
];

export interface IgEvent {
  sender?: { id?: string };
  recipient?: { id?: string };
  message?: { mid?: string; text?: string; is_echo?: boolean; is_deleted?: boolean; is_unsupported?: boolean; quick_reply?: { payload?: string }; attachments?: { type?: string; payload?: { url?: string } }[] };
  postback?: { mid?: string; payload?: string };
}

const say = async (id: string, text: string, replies?: Reply[]) => rememberOurs(await sendText(id, text, replies));

export async function onEvent(e: IgEvent): Promise<void> {
  const m = e.message;
  const id = m?.is_echo ? e.recipient?.id : e.sender?.id;
  const mid = m?.mid ?? e.postback?.mid;
  if (!id || !mid || m?.is_deleted) return;
  if (m?.is_echo) {
    // our own messages come back too; give the one we just sent a moment to be noted down
    await new Promise((r) => setTimeout(r, 6000));
    if (await isOurs(mid)) return;
    // someone typed it in the Instagram app: they have it
    await setHuman(id, PERSON_HOURS, "person");
    await clearProblem(id);
    return;
  }
  if (!(await firstTime(mid))) return;
  let chat = await getChat(id);
  try {
    const tap = e.postback?.payload ?? m?.quick_reply?.payload;
    if (tap) {
      if (chat.human) await wakeBot(id);
      return await onTap(chat, tap);
    }
    if (/\bdelete\b.{0,20}\b(data|photos?|account|info(rmation)?)\b/i.test(m?.text ?? "")) return await toPerson(chat, "asked", "They asked us to delete their data (their photos, stickers and details).", `${ASKED}: delete their data.`, "Got it. We'll delete your photos, stickers and details, and tell you here when it's done.");
    const files = m?.attachments ?? [];
    const photo = files.find((a) => a.type === "image" && a.payload?.url)?.payload?.url;
    const text = m?.text?.trim();
    if (!photo && !text && files.some((a) => a.type === "story_mention")) return; // tagging us in a story isn't a question
    // three quick messages get one answer: wait a moment, and only the last one in goes on, with all of them
    await putInbox(id, mid, { ...(text ? { text } : {}), ...(photo ? { photo } : {}), ...(!photo && !text ? { other: files[0]?.type ?? "something" } : {}) });
    await new Promise((r) => setTimeout(r, QUIET_MS));
    const items = await takeInbox(id, mid);
    if (!items) return;
    chat = await getChat(id);
    await onMessages(chat, items);
  } catch (err) {
    console.error("[ig]", err instanceof Error ? err.message : err);
    await broke(id, plain(err)).catch((x) => console.error("[ig] couldn't even say so", x instanceof Error ? x.message : x));
  }
}
const QUIET_MS = 2500;

async function onMessages(chat: Chat, items: Item[]) {
  if (chat.human && chat.ownerHere) return; // never talk over the owner
  const text = items.flatMap((i) => i.text ?? []).join("\n").slice(0, 600);
  const photos = items.flatMap((i) => i.photo ?? []);
  const read = text ? await readMessage(text, at(chat)) : null;
  if (chat.human) {
    // it had handed this chat to a person: anything about their stickers brings it back (after a hiccup, anything does)
    if (!photos.length && chat.quiet !== "broke" && !(read && ABOUT_STICKERS.includes(read.kind))) return;
    await wakeBot(chat.id);
  }
  if (photos.length && read?.kind === "name") {
    await onText(chat, text, read);
    chat = await getChat(chat.id);
  }
  if (photos.length) return onPhoto(chat, photos[0], photos.length > 1, read?.kind === "change" ? text : null);
  if (read) return onText(chat, text, read);
  return ask(chat.id, items.some((i) => i.other === "audio") ? "I can't listen to voice messages yet, so type it for me." : "I can't open that one.");
}

/** Something failed on our side: say so, keep the step, offer to try again. The owner hears about it once an hour. */
async function broke(id: string, why: string) {
  await setProblem(id, why);
  if (await firstTime(`broke-${id}-${new Date().toISOString().slice(0, 13)}`)) {
    const handle = await handleOf(id);
    if (handle) await setHandle(id, handle);
    await tellOwner({ title: "Instagram chat hit a problem", subject: `Instagram: a problem with ${handle ? `@${handle}` : "a chat"}`, text: `${why}\n\nWe told them and gave them a "Try again" button. See every chat: ${SITE}/admin?tab=chats`, level: "warning" });
  }
  await buttons(id, "Sorry, something went wrong on our side. Your stickers are safe.", [["Try again", "RETRY"]]);
}

const plain = (e: unknown) => (e instanceof Error ? e.message : "Something broke").replace(/^(make|pose|finish) .*/, "The drawing failed ($&)").slice(0, 300);

const buttons = async (id: string, text: string, list: [string, string][]) =>
  rememberOurs(await sendButtons(id, text, list.map(([title, payload]) => ({ type: "postback", title, payload }))));

const at = (chat: Chat) => ({ stage: chat.stage, askedName: chat.step === "name", busy: chat.busy });

const TERMS = `By sending a photo you agree to our terms and privacy policy: ${SITE}/terms and ${SITE}/privacy`;
const PHOTO = `Send me one clear photo: tap the camera to take one, or the picture icon to upload one. I'll turn it into 12 cartoon stickers. It's free to see them. You only pay if you want them printed and mailed (${dollars(sheetTotal(1))} a sheet).`;

/**
 * The question this chat is at, with its buttons (after `first`, a line of our own). The buttons carry the
 * sheet they're about, so an old one tapped late can't act on a newer sheet.
 */
async function ask(id: string, first = "", tapped = false, doneDrawing = false) {
  const chat = { ...(await getChat(id)), ...(doneDrawing ? { busy: false } : {}) };
  // a button tapped twice: the question is already there
  if (!(await notJustSaid(id, chat.busy ? "drawing" : tapped && first ? `${chat.stage}, old button` : chat.stage, chat.busy ? 25 : tapped ? 10 : 0))) return;
  const lead = first ? `${first}\n\n` : "";
  const s = chat.sheetId;
  if (chat.busy) {
    if (chat.step === "name") return say(id, `${lead}I'm drawing right now. Meanwhile: what name goes on top of the sheet?`, NO_NAME);
    return say(id, `${lead}I'm drawing right now, it lands here in a moment.`);
  }
  if (chat.stage === "review") return buttons(id, `${lead}Does your first sticker look right? If not, tell me what's off, like "I'm in a brown dress".`, [["Looks good", `OK:${s}`], ["Change it", `CHANGE:${s}`]]);
  if (chat.stage === "theme") return buttons(id, `${lead}What theme do you want for the whole sheet? Type anything: beach, 80s, dogs, cowboys... Or let me pick.`, [["Choose for me", `THEME:${s}`]]);
  if (chat.stage === "sheet") return buttons(id, `${lead}Your sheet isn't finished yet.`, [["Try again", "RETRY"]]);
  if (chat.stage === "done" && s) return rememberOurs(await sendButtons(id, `${lead}Want this sheet printed and mailed to you? Or tell me what to change, or send a new photo.`, buyButtons(s)));
  if (chat.retry) return buttons(id, `${lead}Your first sticker isn't drawn yet. Try again, or send another photo.`, [["Try again", "RETRY"]]);
  return say(id, `${lead}${PHOTO}\n\n${TERMS}`);
}
const NO_NAME: Reply[] = [{ title: "No name", payload: "NO_NAME" }];

async function onTap(chat: Chat, payload: string) {
  const id = chat.id;
  const [tap, about] = payload.split(":");
  // a button under an older sticker or sheet: say where we are now instead
  if (about && Number(about) !== chat.sheetId) return ask(id, "That button is from an older one. Here's where we are.", true);
  switch (tap) {
    case "START":
      return chat.busy || chat.stage === "photo" ? ask(id, "", true) : say(id, `Let's make a new one! ${PHOTO}\n\n${TERMS}`);
    case "GIFT":
      return say(id, `Fun! Send me a clear photo of the person (or pet) it's for. When you buy the sheet, type their address and we'll mail it straight to them, free in the US.\n\n${TERMS}`);
    case "BOOTH":
      return say(id, `We'd love to come! Tell us about your party here and we'll get back to you: ${SITE}/events`);
    case "QUESTION":
      return say(id, "Ask away! If I don't know, I'll get a person.");
    case "PERSON":
      return toPerson(chat, "asked", "They have a question the bot couldn't answer and asked for a person.", `${ASKED}: a question the bot couldn't answer. Read it in Instagram.`);
    case "NO_NAME":
      if (chat.step !== "name") return ask(id, "", true);
      await setStep(id, null);
      return say(id, "No problem, no name on this one.");
    case "OK":
      return onOk(chat);
    case "THEME":
      return onTheme(chat, null);
    case "CHANGE":
      if (chat.busy || !chat.sheetId || chat.stage === "sheet") return ask(id, "", true);
      if (chat.stage === "theme") await setStage(id, "review");
      return say(id, `What should I change? Clothes, hair, pose, anything: just type it. Like "I'm in a brown dress" or "curly hair".`);
    case "RETRY":
      return onRetry(chat);
  }
  return ask(id, "", true); // a button we don't have any more
}

/** The first sticker is right: on to the theme. */
async function onOk(chat: Chat) {
  if (!chat.busy && (await moveStage(chat.id, "review", "theme"))) return ask(chat.id, "Yay!");
  return ask(chat.id, "", true);
}

async function onTheme(chat: Chat, theme: string | null) {
  if (chat.busy || chat.stage !== "theme" || !chat.sheetId) return ask(chat.id, "", true);
  if (theme && !(await moderatePrompt(theme)).allowed) return ask(chat.id, "Let's keep it sticker-friendly.");
  return draw(chat, { theme: theme?.slice(0, 200) ?? null, of: chat.sheetId }, null);
}

async function onRetry(chat: Chat) {
  if (chat.busy || !chat.retry) {
    if (!chat.busy && chat.stage === "sheet" && chat.sheetId) return draw(chat, { theme: null, of: chat.sheetId }, "Trying again now. Give me about a minute.");
    return ask(chat.id, "", true);
  }
  return draw(chat, chat.retry, "Trying again now. Give me about a minute.");
}

async function onText(chat: Chat, text: string, r: Meaning): Promise<void> {
  const id = chat.id;
  switch (r.kind) {
    case "human":
      return toPerson(chat, "asked", `They wrote: "${text.slice(0, 300)}"`, `${ASKED}: a refund, a complaint or an order. Read it in Instagram.`);
    case "change":
      return change(chat, text);
    case "theme":
      return onTheme(chat, r.text);
    case "ok":
      return chat.stage === "review" ? onOk(chat) : ask(id, chat.stage === "done" ? "So glad you like it!" : "");
    case "no":
      if (!chat.busy && chat.stage === "review") return onTap(chat, "CHANGE");
      if (chat.step === "name") return onTap(chat, "NO_NAME");
      return ask(id);
    case "surprise":
      if (!chat.busy && chat.stage === "theme") return onTheme(chat, null);
      if (!chat.busy && chat.stage === "done") return change(chat, `Surprise me: make it ${SURPRISES[Math.floor(Math.random() * SURPRISES.length)]} themed, with clothes and props to match`);
      return ask(id);
    case "retry":
      return onRetry(chat);
    case "name": {
      const name = r.text.replace(/[^\p{L}\p{N} '&.!-]/gu, "").trim().slice(0, 24);
      if (!name || !(await moderatePrompt(name)).allowed) return say(id, "Let's try a different name.", NO_NAME);
      await setName(id, name);
      if (chat.stage !== "done") return chat.busy ? say(id, `${name} goes on top.`) : ask(id, `${name} goes on top.`);
      await say(id, `${name} goes on top.`);
      // the sheet is already laid out without it: do it again, with the name
      if (!chat.busy) await deliver(id);
      return;
    }
    case "buy":
      if (!chat.busy && chat.stage === "done" && chat.sheetId) return say(id, `Here you go: ${buyUrl(chat.sheetId, 1)}`);
      return ask(id, chat.stage === "photo" && !chat.busy ? "" : "Almost there! You can buy it as soon as the whole sheet is drawn.");
    case "booth":
      return onTap(chat, "BOOTH");
    case "answer":
    case "chat":
      return ask(id, r.text);
    case "start":
      return chat.stage === "done" ? onTap(chat, "START") : ask(id);
    case "unsure":
      return say(id, "Good question, I don't know that one. Want a person to answer it? Or just carry on with your stickers.", [{ title: "Yes, get a person", payload: "PERSON" }]);
    default:
      return ask(id, "Hmm, I didn't get that.");
  }
}
const SURPRISES = ["1970s groovy road trip", "tropical beach surf club", "outer space adventure", "retro ski lodge", "safari explorer", "roller disco", "wild west rodeo", "underwater explorer", "rock concert", "circus ringmaster"];

/** Do what they asked. While something is being drawn it's kept, and worked in as soon as that lands. */
async function change(chat: Chat, text: string) {
  const id = chat.id;
  if (chat.busy && (await holdChange(id, text))) return (await notJustSaid(id, "held", 20)) ? say(id, "Got it! I'm still drawing, so I'll work that in before I show you.") : undefined;
  const of = chat.sheetId;
  if (!of || chat.stage === "photo") return ask(id);
  if (chat.stage === "theme") {
    // about the sticker after all: back to it, then the theme again
    await setStage(id, "review");
    chat = { ...chat, stage: "review" };
  }
  return draw(chat, { change: text.slice(0, 400), of }, "On it!");
}

async function onPhoto(chat: Chat, url: string, several: boolean, note: string | null) {
  if (chat.busy) return ask(chat.id, "Nice photo! I'm still on your last one. Send this again when that lands and I'll start on it.");
  const photo = await sharp(await fetchPhoto(url)).rotate().resize(1280, 1280, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  // kept on our side first: "Try again" still has it when Instagram's own link is gone
  const kept = await uploadImage(`data:image/jpeg;base64,${photo.toString("base64")}`);
  await draw(chat, { photo: kept }, `${several ? "I'll start with the first photo. " : "Great photo! "}Drawing your first sticker now. It lands here in about half a minute.`, note);
}

const LIMIT_MS = 270_000; // the webhook may run 300 s: say something before it's cut off
const ANOTHER_MS = 120_000; // what one more change needs, at most

/** One drawing at a time. `note`: a change to work in right after (sent along with the photo, or while we drew). */
async function draw(chat: Chat, ask1: Ask, hello: string | null, note: string | null = null, until = Date.now() + LIMIT_MS): Promise<void> {
  const id = chat.id;
  if (!(await lock(id))) {
    if ("change" in ask1 && (await holdChange(id, ask1.change))) return;
    return ask(id, "", true);
  }
  if (note) await holdChange(id, note);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // a new photo pays for its whole sheet; trying things out on the first sticker is one drawing each
    const ok = "theme" in ask1 ? "ok" : await spend(id, "change" in ask1 && chat.stage === "review" ? 1 : 4);
    if (ok !== "ok") {
      await takeChange(id);
      return void (await say(id, ok === "person" ? "That's all the drawing I can do for you today. Your last sheet is still here to buy, or come back tomorrow for more." : "So many people are making stickers right now! Send that again in about an hour."));
    }
    await setProblem(id, null);
    await setRetry(id, ask1); // until it's done: this is what "Try again" does
    if (hello) await say(id, hello);
    const late = new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error("Took too long")), until - Date.now())));
    // they already told us something else: don't show them the old one first (when there's time for another round)
    const stale = async () => until - Date.now() > ANOTHER_MS && (await changeWaiting(id));
    await Promise.race(["photo" in ask1 ? drawFirst(chat, ask1, stale) : "theme" in ask1 ? drawRest(chat, ask1, stale) : changeSheet(chat, ask1, stale), late]);
    await setRetry(id, null);
  } catch (e) {
    await takeChange(id).catch(() => {});
    if (!("theme" in ask1)) await unspend(id).catch(() => {});
    if (e instanceof Resting) await resting(id);
    else {
      console.error("[ig] drawing", e instanceof Error ? e.message : e);
      await unlock(id).catch(() => {});
      await broke(id, plain(e));
    }
    return;
  } finally {
    clearTimeout(timer);
    await unlock(id).catch(() => {});
  }
  // what they sent while we drew
  const more = await takeChange(id);
  if (!more) return;
  const now = await getChat(id);
  if (!now.sheetId || now.stage === "photo") return;
  if (until - Date.now() <= ANOTHER_MS) return void (await say(id, "I didn't get to your last change yet. Send it once more and I'll do it now."));
  return draw(now, { change: more, of: now.sheetId, unseen: true }, null, null, until);
}

/** Our image service is out of credit or overloaded: not their fault, and a person can't fix it in the chat. */
class Resting extends Error {}
const RESTING = /quick break/i;
async function resting(id: string) {
  await setProblem(id, "The drawing service said no: out of credit or too busy. Check OpenAI billing.");
  if (await firstTime(`resting-${new Date().toISOString().slice(0, 13)}`))
    await tellOwner({ title: "Stickers can't be drawn", subject: "MeSticker can't draw right now", text: "The drawing service is refusing us: out of credit, or too busy. Check OpenAI billing: https://platform.openai.com/settings/organization/billing/", level: "warning" });
  await buttons(id, "Our sticker artist is taking a quick break, sorry! Give it a few minutes. It didn't count.", [["Try again", "RETRY"]]);
}

/** One of the guest page's own routes, called right here (no trip over the network). */
async function call<T>(route: (r: NextRequest) => Promise<Response>, igsid: string, body: unknown): Promise<{ status: number; j: T & { error?: string } }> {
  const r = await route(new NextRequest(`${SITE}/api/me`, { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": `ig-${igsid}` }, body: JSON.stringify(body) }));
  return { status: r.status, j: await r.json() };
}

type Stale = () => Promise<boolean>;

/** The first sticker of a new photo, then: does it look right? */
async function drawFirst(chat: Chat, ask1: { photo: string }, stale: Stale) {
  const id = chat.id;
  let orderId = chat.orderId;
  let body: Record<string, unknown> = {};
  if (!orderId) {
    orderId = randomUUID();
    await claimCreation(orderId, null, "instagram");
    await fillCreation(orderId, { photoUrl: ask1.photo, stickerUrl: null, stickers: [], sheets: [] });
    await setOrder(id, orderId);
  } else body = { photo: `data:image/jpeg;base64,${(await loadImageBuffer(ask1.photo)).toString("base64")}` };
  const made = await call<{ sheet?: { id: number; hero: string } }>(makeSheet, id, { k: meKey(orderId!), title: chat.name ?? undefined, pause: true, ...body });
  const sheet = made.j.sheet;
  if (!sheet) {
    if (RESTING.test(made.j.error ?? "")) throw new Resting();
    // their photo: they can fix it. Ours: try again
    if (made.status < 500 || /blocked|different photo/i.test(made.j.error ?? "")) {
      await unspend(id);
      return void (await say(id, `${made.j.error ?? "That photo didn't work."} Send me another photo.`));
    }
    throw new Error(`make ${made.status}`);
  }
  await setSheet(id, sheet.id);
  await setStage(id, "review");
  await setOwnClothes(id, false);
  if (!(await stale())) await showFirst(id, sheet.hero, sheet.id, "Here's your first sticker! Does it look right?");
}

async function showFirst(id: string, hero: string, sheet: number, text: string) {
  await picture(id, hero);
  await notJustSaid(id, "review", 0); // a tap right after this doesn't need the question again
  await buttons(id, text, [["Looks good", `OK:${sheet}`], ["Change it", `CHANGE:${sheet}`]]);
}

/** They like the first one and picked a theme (or we did: the one that fits their photo): the other 11, then the sheet. */
async function drawRest(chat: Chat, ask1: { theme: string | null; of: number }, stale: Stale) {
  const id = chat.id;
  const [s, x] = await Promise.all([sheetById(ask1.of), sheetExtras(ask1.of)]);
  if (!s) throw new Error("no sheet");
  let { theme, decor } = x;
  if (ask1.theme && chat.stage !== "sheet") await say(id, "Ooh, let me plan that...");
  // a retry after the theme was already planned goes straight to the drawing
  if (chat.stage !== "sheet") {
    if (ask1.theme) {
      const words = `${ask1.theme}. Their words: "${ask1.theme}"`;
      const c = (await conceptFromWords(words, true, s.people)) ?? (await conceptFromWords(words, true, s.people));
      if (!c || c.poses.length < 8) {
        return ask(id, "I couldn't make that theme work.", false, true);
      }
      theme = c.stored;
      decor = c.decor;
      // clothes to match the theme, unless they told us what they wear
      const dressed = chat.ownClothes ? "" : ". Dressed for the theme";
      await setSheetIdeas(s.id, [...c.poses, ...s.ideas].slice(0, 11).map((p, i) => (i < c.poses.length ? `${p}${dressed}. Full body, just the character and their props.` : p)));
      await setSheetExtras(s.id, { theme, decor, ...(chat.ownClothes ? {} : { outfit: joinOutfit(null, splitOutfit(x.outfit).looks) }) });
    }
    await setStage(id, "sheet");
    // the name is asked while the sheet draws. The sheet doesn't wait for it
    if (!chat.name) await setStep(id, "name");
    const hello = `${ask1.theme ? "Love it!" : "I've got just the thing!"} Drawing your whole sheet now. It lands here in about a minute.`;
    await say(id, chat.name ? hello : `${hello}\n\nMeanwhile: what name goes on top? Type it here.`, chat.name ? undefined : NO_NAME);
  }
  // the lettering and corner stickers get drawn alongside, so laying it out doesn't wait for them
  if (theme) void Promise.all([decor ? warmDecor(decor, theme) : null, chat.name ? warmTitle(chat.name, theme) : null]).catch(() => {});
  await drawPoses(id, meKey(chat.orderId!), s.id, s.poses.flatMap((p, i) => (p ? [] : [i])));
  await setStage(id, "done");
  if (!(await stale())) await deliver(id);
}

const drawPoses = (id: string, k: string, sheet: number, which: number[]) =>
  Promise.all(
    which.map(async (i) => {
      for (let t = 0; t < 2; t++) if ((await call(drawPose, id, { k, sheet, i })).status === 200) return;
      throw new Error(`pose ${i}`);
    })
  );

/** What they asked for, all of it (name, theme, clothes, looks, style, single stickers): a new version where only that changes. */
async function changeSheet(chat: Chat, ask1: { change: string; of: number; unseen?: boolean }, stale: Stale) {
  const id = chat.id;
  const k = meKey(chat.orderId!);
  const first = chat.stage === "review";
  const [before, x] = await Promise.all([sheetById(ask1.of), sheetExtras(ask1.of)]);
  // a name they typed since the drawing started
  if (chat.name !== x.title) await setSheetExtras(ask1.of, { title: chat.name });
  const r = await call<{ sheet?: { id: number; hero: string; poses: (string | null)[]; title: string | null }; reply?: string }>(editSheet, id, { k, sheet: ask1.of, text: ask1.change, first });
  const sheet = r.j.sheet;
  const err = r.j.error ?? "";
  if (!sheet) {
    if (RESTING.test(err)) throw new Resting();
    if (r.status >= 500 && !/blocked|different words/i.test(err)) throw new Error(`make ${r.status}`);
    await unspend(id);
    const sorry = r.status === 400 && /not sure/i.test(err) ? "I didn't get what to change." : err || "Try saying that another way.";
    // they may not have seen what we drew before this
    if (ask1.unseen && first && before?.hero) return showFirst(id, before.hero, ask1.of, "Here's your first sticker so far. Does it look right?");
    if (ask1.unseen) return deliver(id);
    return ask(id, sorry, false, true);
  }
  await activateVersion(sheet.id);
  if (sheet.title !== chat.name) await setName(id, sheet.title);
  if (splitOutfit((await sheetExtras(sheet.id)).outfit).outfit !== splitOutfit(x.outfit).outfit) await setOwnClothes(id, true);
  const redrawn = sheet.hero !== before?.hero;
  if (first) {
    // still on the first sticker: show it again, the rest waits
    await setSheet(id, sheet.id);
    if (!redrawn) await unspend(id);
    if (await stale()) return;
    if (redrawn || ask1.unseen) return showFirst(id, sheet.hero, sheet.id, redrawn ? "Better? If not, tell me what's still off." : "Here's your first sticker! Does it look right?");
    return ask(id, r.j.reply || "Noted!", false, true);
  }
  const left = sheet.poses.flatMap((p, i) => (p ? [] : [i]));
  if (redrawn) {
    const shown = await picture(id, sheet.hero);
    await say(id, `${shown ? "Here's the new main one!" : "The new main one is drawn!"}${left.length ? ` Drawing the other${left.length > 1 ? ` ${left.length}` : ""} now.` : ""}`);
  } else if (left.length) await say(id, r.j.reply || "Drawing it now.");
  else await unspend(id);
  await drawPoses(id, k, sheet.id, left);
  await setSheet(id, sheet.id);
  await setStage(id, "done");
  if (!(await stale())) await deliver(id);
}

/** A picture that won't go through never stops the sheet: the owner sees why in /admin. */
async function picture(id: string, url: string): Promise<boolean> {
  try {
    await rememberOurs(await sendPicture(id, url));
    return true;
  } catch (e) {
    console.error("[ig] picture not sent:", e instanceof Error ? e.message : e);
    await setProblem(id, `A picture didn't go through. ${plain(e)}`);
    return false;
  }
}

/** Lay the sheet out and send it with the Buy buttons. A name typed meanwhile is picked up. */
async function deliver(id: string) {
  for (let t = 0; t < 3; t++) {
    const c = await getChat(id);
    if (!c.orderId || !c.sheetId) return;
    const r = await call<{ sheetUrl?: string }>(finishSheet, id, { k: meKey(c.orderId), sheet: c.sheetId, title: c.name });
    if (!r.j.sheetUrl) throw new Error(`finish ${r.status}`);
    if ((await getChat(id)).name !== c.name) continue;
    if (!(await claimDelivery(id, `${c.sheetId}:${c.name ?? ""}`))) return;
    const shown = await picture(id, r.j.sheetUrl);
    await rememberOurs(
      await sendButtons(id, `Your sheet is ready! 12 kiss-cut stickers, printed by us and mailed free in the US.${shown ? "" : ` See it: ${pictureUrl(r.j.sheetUrl)}`}`, buyButtons(c.sheetId))
    );
    return;
  }
}

const buyButtons = (sheet: number): Button[] => [
  { type: "web_url", title: `Buy this sheet · ${dollars(sheetTotal(1))}`, url: buyUrl(sheet, 1) },
  { type: "web_url", title: `Buy 2 · ${dollars(sheetTotal(2))}`, url: buyUrl(sheet, 2) },
  { type: "postback", title: "Change something", payload: `CHANGE:${sheet}` },
];

/** The checkout link for one exact sheet. It opens nothing but its own checkout. */
export const buyUrl = (sheetId: number, n: number) => `${SITE}/dm/buy/${meKey(`dmsheet-${sheetId}`)}${n > 1 ? `?n=${n}` : ""}`;

async function toPerson(chat: Chat, quiet: Quiet, why: string, problem: string, tell = "Let me get a person for you. They'll reply right here. I can still work on your stickers, just tell me.") {
  await setHuman(chat.id, 24, quiet);
  await setProblem(chat.id, problem);
  const handle = await handleOf(chat.id);
  if (handle) await setHandle(chat.id, handle);
  await tellOwner({ title: "Instagram chat needs you", subject: `Instagram: ${handle ? `@${handle}` : "someone"} needs you`, text: `${why}\n\nReply in the Instagram app${handle ? ` (@${handle})` : ""}. The bot stays quiet there until they write about their stickers again.`, level: "warning" });
  await say(chat.id, tell);
}
