import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { POST as makeSheet } from "@/app/api/me/make/route";
import { POST as editSheet } from "@/app/api/me/edit/route";
import { POST as drawPose } from "@/app/api/me/sheet/pose/route";
import { POST as finishSheet } from "@/app/api/me/finish/route";
import { claimCreation, fillCreation } from "@/lib/guests";
import { uploadImage } from "@/lib/storage";
import { activateVersion, cloneAsVersion, setSheetHero, setSheetLookPhoto, sheetById, versionBefore } from "@/lib/studio";
import { ideaOf, planBold } from "@/lib/bold-sheet";
import { drawGroups } from "@/lib/group-draw";
import { sheetLook } from "@/lib/design-agent";
import { resetSticker, unfinishSheet } from "@/lib/design-chat";
import { partyTheme, themeText } from "@/lib/party-themes";
import { splitIdea } from "@/lib/sheet-ideas";
import { drawSticker, studioSource } from "@/lib/studio-draw";
import { loadImageBuffer } from "@/lib/sheet-render";
import { joinOutfit, outfitLock, splitOutfit } from "@/lib/sheet-poses";
import { meKey } from "@/lib/me-link";
import { setSheetExtras, sheetExtras } from "@/lib/me-account";
import { warmDecor, warmTitle } from "@/lib/party-studio";
import { moderatePrompt } from "@/lib/moderation";
import { tellOwner } from "@/lib/owner-alert";
import { dollars, sheetTotal } from "@/lib/studio-price";
import { fetchPhoto, handleOf, sendButtons, sendText, type Button, type Reply } from "@/lib/ig/api";
import { pictureUrl, sendPicture } from "@/lib/ig/picture";
import { isStartOver, think, type Now, type Step, type Thought } from "@/lib/ig/brain";
import { ASKED, PERSON_HOURS, changeWaiting, claimDelivery, clearProblem, firstTime, getChat, holdChange, isOurs, lock, moveStage, noteLine, notJustSaid, putInbox, rememberOurs, respend, runOf, setHandle, setHuman, setName, setOrder, setOwnClothes, setProblem, setRetry, setSheet, setStage, setStep, setWish, spend, startOver, takeChange, takeInbox, unlock, unspend, wakeBot, type Ask, type Chat, type Item, type Quiet, type Wish } from "@/lib/ig/store";

/**
 * Making and buying a sheet inside an Instagram chat. What they type is read by the brain (brain.ts), with the
 * whole conversation in view: it answers and picks things to do, and `act` below does them. The big decisions
 * also have buttons. Every chat is at ONE step (`stage`):
 *   photo   "send me a photo"
 *   review  first sticker: Looks good / Change it (typing here = what to change)
 *   theme   "what theme?": type it / Choose for me
 *   sheet   the other 11 are drawn (the name on top is asked meanwhile; the sheet never waits for it)
 *   done    the sheet: Buy / Buy 2 / Change something → our Stripe checkout (/dm/buy)
 * "Start over" works at any moment, also while we draw or after a person had the chat.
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

/** They started over while this was being drawn: it isn't wanted any more. */
class Stopped extends Error {}
const job = new AsyncLocalStorage<{ id: string; run: number }>();
/** Inside a drawing: stop here if they started over since. Before anything is said or saved. */
async function wanted() {
  const j = job.getStore();
  if (j && (await runOf(j.id)) !== j.run) throw new Stopped();
}

const say = async (id: string, text: string, replies?: Reply[]) => {
  await wanted();
  await rememberOurs(await sendText(id, text, replies));
  await noteLine(id, true, text);
};
const template = async (id: string, text: string, list: Button[]) => {
  await wanted();
  await rememberOurs(await sendButtons(id, text, list));
  await noteLine(id, true, text);
};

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
  const id = chat.id;
  const text = items.flatMap((i) => i.text ?? []).join("\n").slice(0, 800);
  const photos = items.flatMap((i) => i.photo ?? []);
  const again = isStartOver(text);
  if (again) {
    await startOver(id);
    if (!photos.length) return say(id, `Fresh start! ${PHOTO}\n\n${TERMS}`);
    chat = await getChat(id);
  }
  if (chat.human && chat.ownerHere) return; // never talk over the owner
  const t = text && !again ? await think(text, await now(chat, photos.length > 0)) : null;
  if (chat.human) {
    // a person has this chat: anything we can do about their stickers brings the bot back (after a hiccup, anything does)
    if (!photos.length && chat.quiet !== "broke" && !t?.steps.some((s) => s.do !== "person")) return;
    await wakeBot(id);
  }
  if (text || photos.length) await noteLine(id, false, [text, photos.length ? "[sent a photo]" : ""].filter(Boolean).join(" "));
  if (t || photos.length) return act(await getChat(id), text, t ?? { reply: "", steps: [] }, photos);
  return ask(id, items.some((i) => i.other === "audio") ? "I can't listen to voice messages yet, so type it for me." : "I can't open that one.");
}

/** Everything the brain gets to see. */
async function now(chat: Chat, photo: boolean): Promise<Now> {
  const s = chat.sheetId && chat.stage !== "photo" ? await sheetById(chat.sheetId).catch(() => null) : null;
  const x = s ? await sheetExtras(s.id).catch(() => null) : null;
  const whole = chat.stage === "done";
  const last = (whole && s?.sheetUrl) || s?.hero;
  const picture = last ? await loadImageBuffer(last).then((b) => sharp(b).resize(640, 900, { fit: "inside" }).flatten({ background: "#fff" }).jpeg({ quality: 75 }).toBuffer()).then((b) => `data:image/jpeg;base64,${b.toString("base64")}`).catch(() => null) : null;
  const short = (t: string) => {
    const { moment, wearing } = splitIdea(t);
    return `${moment.replace(/^HEAD .*?FEELING: (.*?), at full volume\. FACE: .*?\. POSE: /, "$1: ").replace(/\. Full body, just.*/, "").slice(0, 140)}${wearing ? ` (wearing ${wearing.slice(0, 100)})` : ""}`;
  };
  return {
    stage: chat.stage, busy: chat.busy, askedName: chat.step === "name", name: chat.name, photo, picture, history: chat.recent,
    stickers: s ? ["the big main one, top left", ...(whole ? s.ideas.map(short) : [])] : [],
    theme: whole && x?.theme ? partyTheme(x.theme).name : chat.wish.theme ?? null,
    wishes: whole ? null : chat.wish.notes ?? null,
  };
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
  template(id, text, list.map(([title, payload]) => ({ type: "postback", title, payload })));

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
  if (chat.stage === "done" && s) return template(id, `${lead}Want this sheet printed and mailed to you? Or tell me what to change, or send a new photo.`, buyButtons(s));
  if (chat.retry) return buttons(id, `${lead}Your first sticker isn't drawn yet. Try again, or send another photo.`, [["Try again", "RETRY"]]);
  return say(id, `${lead}${PHOTO}\n\n${TERMS}`);
}
/** Our own words, with the buttons for where they are (no question repeated: they were answering, not lost). */
async function answer(id: string, reply: string) {
  if (!reply) return ask(id);
  const chat = await getChat(id), s = chat.sheetId;
  if (chat.busy) return say(id, reply, chat.step === "name" ? NO_NAME : undefined);
  if (chat.stage === "review") return buttons(id, reply, [["Looks good", `OK:${s}`], ["Change it", `CHANGE:${s}`]]);
  if (chat.stage === "theme") return buttons(id, reply, [["Choose for me", `THEME:${s}`]]);
  if (chat.stage === "sheet" || chat.retry) return buttons(id, reply, [["Try again", "RETRY"]]);
  if (chat.stage === "done" && s) return template(id, reply, buyButtons(s));
  // no photo yet: how it works, and our terms, once per chat
  return say(id, chat.recent.some((l) => l.us && l.text.includes("clear photo")) ? reply : `${reply}\n\n${PHOTO}\n\n${TERMS}`);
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

/** The first sticker is right: on to the theme (or straight to drawing, when they told us one before). */
async function onOk(chat: Chat, reply = "Yay!") {
  if (!chat.busy && (await moveStage(chat.id, "review", "theme"))) return chat.wish.theme ? onTheme({ ...chat, stage: "theme" }, chat.wish.theme, reply) : ask(chat.id, reply);
  return ask(chat.id, "", true);
}

async function onTheme(chat: Chat, theme: string | null, reply = "") {
  if (chat.busy || chat.stage !== "theme" || !chat.sheetId) return ask(chat.id, "", true);
  return draw(chat, { theme, of: chat.sheetId, notes: chat.wish.notes }, reply || (theme ? "Love it!" : "I've got just the thing!"));
}

async function onRetry(chat: Chat, reply = "", note: string | null = null) {
  const hello = reply || "Trying again now. Give me about a minute.";
  if (chat.busy || !chat.retry) {
    if (!chat.busy && chat.stage === "sheet" && chat.sheetId) return draw(chat, { theme: null, of: chat.sheetId }, hello, note);
    return ask(chat.id, "", true);
  }
  return draw(chat, chat.retry, hello, note);
}

/** Do what the brain made of their message: every step of it, with its reply. */
async function act(chat: Chat, text: string, t: Thought, photos: string[]): Promise<void> {
  const id = chat.id;
  const all = (what: Step["do"]) => t.steps.filter((s) => s.do === what).map((s) => s.text).filter(Boolean).join(". Also: ").slice(0, 400);
  const has = (what: Step["do"]) => t.steps.some((s) => s.do === what);
  const reply = t.reply;

  if (has("start_over")) {
    await startOver(id);
    chat = await getChat(id);
  }
  if (has("person")) return toPerson(chat, "asked", `They wrote: "${text.slice(0, 300)}"`, `${ASKED}: a refund, a complaint, an order or a question. Read it in Instagram.`);

  if (photos.length && chat.busy) {
    // what they wrote is about the one being drawn; the photo has to wait
    if (t.steps.length) await act(chat, text, { ...t, reply: "" }, []);
    return onPhoto(chat, photos[0], false, null);
  }

  if (has("name")) {
    const name = all("name").replace(/[^\p{L}\p{N} '&.!-]/gu, "").trim().slice(0, 24) || null;
    if (name && !(await moderatePrompt(name)).allowed) return say(id, "Let's try a different name.", NO_NAME);
    await setName(id, name);
    chat = { ...chat, name, step: null };
  }
  const theme = all("theme").slice(0, 200);
  const wish = all("wish");
  const edit = all("edit");
  if ((theme || wish) && !(await moderatePrompt(`${theme} ${wish}`)).allowed) return answer(id, "Let's keep it sticker-friendly. Something else?");

  // before the sheet is drawn, a theme or wish is kept until it's time
  const early = !!photos.length || ["photo", "review"].includes(chat.stage) || (chat.stage === "theme" && !chat.busy);
  if (early && (theme || wish)) {
    const base: Wish = photos.length && chat.stage === "done" ? {} : chat.wish;
    chat = { ...chat, wish: { theme: theme || base.theme, notes: [base.notes, wish].filter(Boolean).join(". Also: ").slice(-400) || undefined } };
    await setWish(id, chat.wish);
  }
  if (photos.length) return onPhoto(chat, photos[0], photos.length > 1, edit || null, reply, has("name"), !!(theme || wish));

  if (chat.busy) {
    const hold = [edit, !early && theme ? `make the whole sheet ${theme} themed` : "", !early ? wish : ""].filter(Boolean).join(". Also: ");
    if (hold && !(await holdChange(id, hold))) return act(await getChat(id), text, { ...t, steps: t.steps.filter((s) => s.do !== "name" && !(early && (s.do === "theme" || s.do === "wish"))) }, []); // it just landed
    return answer(id, reply || (hold ? "Got it! I'm still drawing, so I'll work that in." : ""));
  }

  if (has("buy") && !edit && !theme) {
    if (chat.stage !== "done" || !chat.sheetId) return ask(id, chat.stage === "photo" ? "" : "Almost there! You can buy it as soon as the whole sheet is drawn.");
    const n = Math.min(20, Math.floor(Number(all("buy").match(/\d+/)?.[0] ?? 1)));
    return template(id, reply || "Here you go!", n > 2 ? [{ type: "web_url", title: `Buy ${n} · ${dollars(sheetTotal(n))}`, url: buyUrl(chat.sheetId, n) }] : buyButtons(chat.sheetId));
  }
  if (has("booth")) return onTap(chat, "BOOTH");
  if (has("undo") && chat.sheetId && ["review", "done"].includes(chat.stage)) {
    const whole = chat.stage === "done";
    const back = await versionBefore(chat.sheetId, !whole);
    if (!back) return answer(id, "This is the first version, so there's nothing to go back to. What should I change?");
    await activateVersion(back);
    await setSheet(id, back);
    if (reply) await say(id, reply);
    return whole ? deliver(id) : showFirst(id, (await sheetById(back))!.hero!, back, "Here's the one from before. Does it look right?");
  }
  if (has("show") && chat.sheetId && chat.stage !== "photo") {
    const s = await sheetById(chat.sheetId);
    const url = (chat.stage === "done" && s?.sheetUrl) || s?.hero;
    if (url) await picture(id, url);
    return answer(id, reply || "Here it is!");
  }

  if (chat.stage === "sheet" && (has("retry") || edit || theme || wish || has("surprise"))) return onRetry(chat, reply, [edit, theme && `make the whole sheet ${theme} themed`, wish].filter(Boolean).join(". Also: ") || null);
  if (has("retry")) return onRetry(chat, reply);
  if (chat.stage === "done" && chat.sheetId) {
    if (theme || has("surprise")) return draw(chat, { theme: theme || SURPRISES[Math.floor(Math.random() * SURPRISES.length)], of: chat.sheetId, redo: true, notes: [edit, wish].filter(Boolean).join(". Also: ") || undefined }, reply || "Ooh, let me plan that!");
    if (edit || wish) return draw(chat, { change: [edit, wish].filter(Boolean).join(". Also: ").slice(0, 400), of: chat.sheetId }, reply || "On it!");
    if (has("name")) {
      // only the name: lay the same stickers out again
      await say(id, reply || (chat.name ? `${chat.name} goes on top.` : "No name, got it."));
      return deliver(id);
    }
  }
  if (chat.stage === "review" || chat.stage === "theme") {
    if (edit && chat.sheetId) {
      if (chat.stage === "theme") await setStage(id, "review"); // about the first sticker after all
      return draw({ ...chat, stage: "review" }, { change: edit, of: chat.sheetId }, reply || "On it!");
    }
    if (chat.stage === "review" && has("approve")) return onOk(chat, reply || undefined);
    if (chat.stage === "theme" && (theme || has("surprise"))) return onTheme(chat, theme || null, reply);
  }
  return answer(id, reply);
}
const SURPRISES = ["1970s groovy road trip", "tropical beach surf club", "outer space adventure", "retro ski lodge", "safari explorer", "roller disco", "wild west rodeo", "underwater explorer", "rock concert", "circus ringmaster"];

async function onPhoto(chat: Chat, url: string, several: boolean, note: string | null, reply = "", named = false, wished = false) {
  if (chat.busy) return ask(chat.id, "Nice photo! I'm still on your last one. Send this again when that lands and I'll start on it.");
  if (chat.stage === "done") {
    // another sheet, maybe of someone else: its own name and theme
    if (!named) await setName(chat.id, null);
    if (!wished) await setWish(chat.id, {});
    chat = await getChat(chat.id);
  }
  const photo = await sharp(await fetchPhoto(url)).rotate().resize(1280, 1280, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  // kept on our side first: "Try again" still has it when Instagram's own link is gone
  const kept = await uploadImage(`data:image/jpeg;base64,${photo.toString("base64")}`);
  await draw(chat, { photo: kept }, `${several ? "I'll start with the first photo. " : reply ? `${reply}\n\n` : "Great photo! "}Drawing your first sticker now. It lands here in about half a minute.`, note);
}

const LIMIT_MS = 270_000; // the webhook may run 300 s: say something before it's cut off
const ANOTHER_MS = 120_000; // what one more change needs, at most

/** One drawing at a time. `note`: a change to work in right after (sent along with the photo, or while we drew). */
async function draw(chat: Chat, ask1: Ask, hello: string | null, note: string | null = null, until = Date.now() + LIMIT_MS): Promise<void> {
  const id = chat.id;
  const run = await lock(id);
  if (run === null) {
    if ("change" in ask1 && (await holdChange(id, ask1.change))) return answer(id, hello ?? "");
    return ask(id, "", true);
  }
  if (note) await holdChange(id, note);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // a new photo pays for its whole sheet; trying things out on the first sticker is one drawing each
    const ok = "theme" in ask1 && !ask1.redo ? "ok" : await spend(id, "change" in ask1 && chat.stage === "review" ? 1 : 4);
    if (ok !== "ok") {
      await takeChange(id);
      return void (await say(id, ok === "person" ? "That's all the drawing I can do for you today. Your last sheet is still here to buy, or come back tomorrow for more." : "So many people are making stickers right now! Send that again in about an hour."));
    }
    await setProblem(id, null);
    await setRetry(id, ask1); // until it's done: this is what "Try again" does
    if ("photo" in ask1) await setStage(id, "photo");
    if (hello && !("theme" in ask1)) await say(id, hello);
    const late = new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error("Took too long")), until - Date.now())));
    // they already told us something else: don't show them the old one first (when there's time for another round)
    const stale = async () => until - Date.now() > ANOTHER_MS && (await changeWaiting(id));
    const work = job.run({ id, run }, () => ("photo" in ask1 ? drawFirst(chat, ask1, stale) : "theme" in ask1 ? drawRest(chat, ask1, stale, hello ?? "") : changeSheet(chat, ask1, stale)));
    await Promise.race([work, late]);
    if ((await runOf(id)) !== run) return;
    await setRetry(id, null);
  } catch (e) {
    // they started over: this drawing is nobody's any more
    if (e instanceof Stopped || (await runOf(id).catch(() => run)) !== run) return;
    if ("photo" in ask1 && chat.stage === "done") await setStage(id, "done").catch(() => {});
    await takeChange(id).catch(() => {});
    if (!("theme" in ask1) || ask1.redo) await unspend(id).catch(() => {});
    if (e instanceof Resting || RESTING.test(plain(e))) await resting(id);
    else {
      console.error("[ig] drawing", e instanceof Error ? e.message : e);
      await unlock(id, run).catch(() => {});
      await broke(id, plain(e));
    }
    return;
  } finally {
    clearTimeout(timer);
    await unlock(id, run).catch(() => {});
  }
  // what they sent while we drew
  if ((await runOf(id)) !== run) return;
  const more = await takeChange(id);
  if (!more) return;
  const then = await getChat(id);
  if (!then.sheetId || then.stage === "photo") return;
  if (until - Date.now() <= ANOTHER_MS) return void (await say(id, "I didn't get to your last change yet. Send it once more and I'll do it now."));
  return draw(then, { change: more, of: then.sheetId, unseen: true }, null, null, until);
}

/** Our image service is out of credit or overloaded: not their fault, and a person can't fix it in the chat. */
class Resting extends Error {}
const RESTING = /quick break|out of credit/i;
async function resting(id: string) {
  await setProblem(id, "The drawing service said no: out of credit or too busy. Check the credit in Google AI Studio.");
  if (await firstTime(`resting-${new Date().toISOString().slice(0, 13)}`))
    await tellOwner({ title: "Stickers can't be drawn", subject: "MeSticker can't draw right now", text: "The drawing service is refusing us: out of credit, or too busy. Check the credit in Google AI Studio: https://aistudio.google.com/", level: "warning" });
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
  const made = await call<{ sheet?: { id: number; hero: string } }>(makeSheet, id, { k: meKey(orderId!), style: "cute", title: chat.name ?? "", pause: true, ...body });
  const sheet = made.j.sheet;
  await wanted();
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

/**
 * They like the first one and picked a theme (or we do: the one that fits their photo): plan the sheet,
 * draw the other 11, lay it out. `redo`: a finished sheet in a new theme, as a new version, first sticker too.
 */
async function drawRest(chat: Chat, ask1: { theme: string | null; of: number; redo?: boolean; notes?: string }, stale: Stale, hello: string) {
  const id = chat.id, k = meKey(chat.orderId!);
  const s = await sheetById(ask1.of);
  if (!s) throw new Error("no sheet");
  const x = await sheetExtras(s.id);
  const source = (await studioSource(chat.orderId!, s.photoUrl))!;
  let sheet = s.id;
  // a retry after the sheet was already planned goes straight to the drawing
  if (chat.stage === "sheet") {
    if (hello) await say(id, hello);
  } else {
    // the name is asked while the sheet draws. The sheet doesn't wait for it
    const noName = !chat.name && !ask1.redo;
    if (noName) await setStep(id, "name");
    const first = `${hello ? `${hello} ` : ""}Your whole sheet lands here in about a minute.`;
    await say(id, noName ? `${first}\n\nMeanwhile: what name goes on top? Type it here.` : first, noName ? NO_NAME : undefined);
    const { outfit, looks } = splitOutfit(x.outfit);
    const notes = [ask1.notes, chat.ownClothes && outfit ? `they told us they wear: ${outfit}. Keep that outfit in every sticker, unless they ask for mixed or other outfits here` : ""].filter(Boolean).join(". ");
    const plan = await planBold(source, s.people, ask1.theme, chat.name ?? "", notes).catch((e) => {
      if (RESTING.test(plain(e))) throw new Resting();
      console.error("[ig] plan", plain(e));
      return null;
    });
    await wanted();
    if (!plan) {
      if (ask1.redo) await unspend(id);
      await setStep(id, null);
      return ask(id, "I couldn't make that theme work. Try another one?", false, true);
    }
    const theme = themeText(plan.theme), decor = plan.theme.decor;
    if (ask1.redo) {
      const copy = await cloneAsVersion(s.id, ask1.theme, { activate: false });
      if (!copy) throw new Error("no new version");
      sheet = copy;
      if (s.look !== "cute") await setSheetLookPhoto(sheet, "cute", null);
    }
    for (let i = 1; i < 12; i++) await resetSticker(sheet, i, ideaOf(plan, i), null);
    await setSheetExtras(sheet, { theme, decor, title: chat.name, frame: null, outfit: joinOutfit(null, looks) });
    void Promise.all([warmDecor(decor, theme), chat.name ? warmTitle(chat.name, theme) : null]).catch(() => {});
    if (ask1.redo) {
      const idea = ideaOf(plan, 0);
      const hero = await drawSticker(source, `${await sheetLook("cute")} The main sticker: ${idea}.${s.people > 1 ? ` There are ${s.people} people in the photo: draw ALL of them together.` : ""}${outfitLock(joinOutfit(null, looks), splitIdea(idea).wearing)}`);
      await setSheetHero(sheet, hero);
      await unfinishSheet(sheet);
    } else await setStage(id, "sheet");
  }
  const s1 = await sheetById(sheet);
  await drawPoses(id, k, sheet, s1!.poses.flatMap((p, i) => (p ? [] : [i])), source);
  await wanted();
  if (ask1.redo) {
    await activateVersion(sheet);
    await setSheet(id, sheet);
  }
  await setStage(id, "done");
  await setWish(id, {});
  if (!(await stale())) await deliver(id);
}

/** Draw these stickers of a sheet: six to a picture where we can (faster, and a quarter of the price), the rest one by one. */
async function drawPoses(id: string, k: string, sheet: number, which: number[], source: string) {
  const s = await sheetById(sheet);
  if (s?.look === "cute" && which.length > 2) {
    const done = await drawGroups(s, which, source, await sheetExtras(sheet));
    which = which.filter((i) => !done.includes(i));
    await wanted();
  }
  await Promise.all(
    which.map(async (i) => {
      for (let t = 0; t < 2; t++) if ((await call(drawPose, id, { k, sheet, i })).status === 200) return;
      throw new Error(`pose ${i}`);
    })
  );
}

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
  await wanted();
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
  const source = (await studioSource(chat.orderId!, before?.photoUrl ?? null))!;
  const left = sheet.poses.flatMap((p, i) => (p ? [] : [i]));
  if (redrawn) {
    const shown = await picture(id, sheet.hero);
    await say(id, `${shown ? "Here's the new main one!" : "The new main one is drawn!"}${left.length ? ` Drawing the other${left.length > 1 ? ` ${left.length}` : ""} now.` : ""}`);
  } else if (!left.length) await unspend(id);
  if (left.length + (redrawn ? 1 : 0) < 4 && (left.length || redrawn)) await respend(id, left.length + (redrawn ? 1 : 0));
  await drawPoses(id, k, sheet.id, left, source);
  await wanted();
  await setSheet(id, sheet.id);
  await setStage(id, "done");
  if (!(await stale())) await deliver(id);
}

/** A picture that won't go through never stops the sheet: the owner sees why in /admin. */
async function picture(id: string, url: string): Promise<boolean> {
  await wanted();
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
    const name = c.step === "name" && !c.name ? " Tell me a name and I'll put it on top." : "";
    await template(id, `Your sheet is ready! 12 kiss-cut stickers, printed by us and mailed free in the US.${name}${shown ? "" : ` See it: ${pictureUrl(r.j.sheetUrl)}`}`, buyButtons(c.sheetId));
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
  await setStep(chat.id, null);
  await setProblem(chat.id, problem);
  const handle = await handleOf(chat.id);
  if (handle) await setHandle(chat.id, handle);
  await tellOwner({ title: "Instagram chat needs you", subject: `Instagram: ${handle ? `@${handle}` : "someone"} needs you`, text: `${why}\n\nReply in the Instagram app${handle ? ` (@${handle})` : ""}. The bot stays quiet there until they write about their stickers again.`, level: "warning" });
  await say(chat.id, tell);
}
