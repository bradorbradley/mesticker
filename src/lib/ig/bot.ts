import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { POST as makeSheet } from "@/app/api/me/make/route";
import { POST as editSheet } from "@/app/api/me/edit/route";
import { POST as drawPose } from "@/app/api/me/sheet/pose/route";
import { POST as finishSheet } from "@/app/api/me/finish/route";
import { claimCreation, fillCreation } from "@/lib/guests";
import { uploadImage } from "@/lib/storage";
import { activateVersion, sheetById } from "@/lib/studio";
import { meKey } from "@/lib/me-link";
import { setSheetExtras, sheetExtras } from "@/lib/me-account";
import { warmDecor, warmTitle } from "@/lib/party-studio";
import { moderatePrompt } from "@/lib/moderation";
import { tellOwner } from "@/lib/owner-alert";
import { dollars, sheetTotal } from "@/lib/studio-price";
import { fetchPhoto, handleOf, sendButtons, sendText, type Reply } from "@/lib/ig/api";
import { pictureUrl, sendPicture } from "@/lib/ig/picture";
import { ABOUT_STICKERS, readMessage, type Meaning } from "@/lib/ig/read";
import { ASKED, PERSON_HOURS, changeWaiting, claimDelivery, clearProblem, firstTime, getChat, holdChange, isOurs, lock, rememberOurs, setHandle, setHuman, setName, setOrder, setProblem, setReview, setSheet, setStep, spend, takeChange, unlock, unspend, wakeBot, type Chat, type Quiet } from "@/lib/ig/store";

/**
 * Making and buying a sheet inside an Instagram chat: photo in → first sticker back → "does it look right?"
 * (Love it / Change something / Surprise me) → the whole sheet with Buy buttons → changes → our Stripe
 * checkout (/dm/buy). Draws with the same routes as the guest page. Feedback sent while it draws is worked
 * in. A person is the last resort (refunds, complaints, existing orders, or when they ask for one): then it
 * tells the owner and goes quiet, until they write about their stickers again.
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
  const chat = await getChat(id);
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
    let read: Meaning | undefined;
    if (chat.human) {
      if (chat.ownerHere) return; // never talk over the owner
      // it had handed this chat to a person: anything about their stickers brings it back (after a hiccup, anything does)
      if (!photo) {
        if (!text) return;
        read = await readMessage(text, at(chat));
        if (chat.quiet !== "broke" && !ABOUT_STICKERS.includes(read.kind)) return;
      }
      await wakeBot(id);
    }
    if (photo) return await onPhoto(chat, photo, files.filter((a) => a.type === "image").length > 1);
    if (text) return await onText(chat, text, read);
    if (files.some((a) => a.type === "story_mention")) return; // tagging us in a story isn't a question
    await say(id, "I can only draw from a photo. Send me a clear one right here and I'll turn it into stickers.");
  } catch (err) {
    console.error("[ig]", err instanceof Error ? err.message : err);
    await toPerson(chat, "broke", "Something broke while answering them.", plain(err), "Something went wrong on our side, sorry! I've told a person. Or send that again and I'll retry.").catch((x) => console.error("[ig] hand-off", x instanceof Error ? x.message : x));
  }
}

const plain = (e: unknown) => (e instanceof Error ? e.message : "Something broke").replace(/^(make|pose|finish) .*/, "The drawing failed ($&)").slice(0, 300);

const askPhoto = (id: string) =>
  say(id, `Send me one clear photo and I'll turn it into 12 cartoon stickers. It's free to see them. You only pay if you want them printed and mailed (${dollars(sheetTotal(1))} a sheet).\n\nBy sending a photo you agree to our terms and privacy policy: ${SITE}/terms and ${SITE}/privacy`);

async function onTap(chat: Chat, tap: string) {
  if (tap === "START") return askPhoto(chat.id);
  if (tap === "GIFT") return say(chat.id, `Fun! Send me a clear photo of the person (or pet) it's for. When you buy the sheet, type their address and we'll mail it straight to them, free in the US.\n\nBy sending a photo you agree to our terms and privacy policy: ${SITE}/terms and ${SITE}/privacy`);
  if (tap === "BOOTH") return say(chat.id, `We'd love to come! Tell us about your party here and we'll get back to you: ${SITE}/events`);
  if (tap === "QUESTION") return say(chat.id, "Ask away! If I don't know, I'll get a person.");
  if (tap === "NO_NAME") {
    await setStep(chat.id, null);
    return say(chat.id, "No problem, no name on this one.");
  }
  if (tap === "PERSON") return toPerson(chat, "asked", "They have a question the bot couldn't answer and asked for a person.", `${ASKED}: a question the bot couldn't answer. Read it in Instagram.`);
  if (tap === "CHANGE") return say(chat.id, chat.sheetId ? `What should I change? Clothes, hair, pose, theme, style, the name: just say it. Like "I'm in a brown dress" or "make it beachy".` : "Send me a photo first and I'll draw your stickers.");
  if (tap === "OK") return onOk(chat);
  if (tap === "SURPRISE") return onSurprise(chat);
}

const at = (chat: Chat) => ({ hasSheet: !!chat.sheetId, askedName: chat.step === "name", review: chat.review, busy: chat.busy });

/** After the first sticker: nothing else is drawn until they're happy with it. */
const askIfRight = async (id: string, text: string) =>
  rememberOurs(await sendButtons(id, text, [
    { type: "postback", title: "Love it", payload: "OK" },
    { type: "postback", title: "Change something", payload: "CHANGE" },
    { type: "postback", title: "Surprise me", payload: "SURPRISE" },
  ]));

async function onOk(chat: Chat) {
  if (chat.busy) return say(chat.id, "Yay! I'm drawing, it lands here in a moment.");
  if (!chat.sheetId) return askPhoto(chat.id);
  if (chat.review) return draw(chat, { rest: chat.sheetId }, "Yes! Drawing the other 11 now. Your whole sheet lands here in about a minute.");
  return say(chat.id, `So glad! Get it printed and mailed to you here: ${buyUrl(chat.sheetId, 1)}\n\nOr tell me what to change.`);
}

const SURPRISES = ["1970s groovy road trip", "tropical beach surf club", "outer space adventure", "retro ski lodge", "safari explorer", "roller disco", "wild west rodeo", "underwater explorer", "rock concert", "circus ringmaster"];
async function onSurprise(chat: Chat) {
  if (!chat.sheetId && !chat.busy) return askPhoto(chat.id);
  const theme = SURPRISES[Math.floor(Math.random() * SURPRISES.length)];
  return change(chat, `Surprise me: make it ${theme} themed, with clothes and props to match`, "Ooh, my turn to pick. Give me about half a minute.");
}

/** Do what they asked. While something is being drawn it's kept, and worked in as soon as that lands. */
async function change(chat: Chat, text: string, hello: string) {
  if (chat.busy && (await holdChange(chat.id, text))) return say(chat.id, "Got it! I'm still drawing, so I'll work that in before I show you.");
  if (!chat.sheetId) return askPhoto(chat.id);
  return draw(chat, { change: text.slice(0, 400), of: chat.sheetId }, hello);
}

async function onText(chat: Chat, text: string, read?: Meaning) {
  const r = read ?? (await readMessage(text, at(chat)));
  const id = chat.id;
  switch (r.kind) {
    case "start":
      return chat.busy ? say(id, "I'm on it! Your stickers land here in a moment.") : askPhoto(id);
    case "booth":
      return onTap(chat, "BOOTH");
    case "answer":
    case "chat":
      return say(id, r.text);
    case "ok":
      return onOk(chat);
    case "surprise":
      return onSurprise(chat);
    case "buy":
      if (chat.busy) return say(id, "Almost there! I'll send the whole sheet with a Buy button as soon as it's drawn.");
      if (!chat.sheetId) return askPhoto(id);
      if (chat.review) return askIfRight(id, "Almost there! First: does this first sticker look right? Then I'll draw the other 11 and you can buy the sheet.");
      return say(id, `Here you go: ${buyUrl(chat.sheetId, 1)}`);
    case "name": {
      const name = r.text.replace(/[^\p{L}\p{N} '&.!-]/gu, "").trim().slice(0, 24);
      if (!name || !(await moderatePrompt(name)).allowed) return say(id, "Let's try a different name.");
      await setName(id, name);
      if (chat.review && !chat.busy) return askIfRight(id, `${name} goes on top. And the first sticker, does it look right?`);
      await say(id, `${name} goes on top.`);
      // the sheet is already laid out without it: do it again, with the name
      if (!chat.busy && chat.sheetId) await deliver(id);
      return;
    }
    case "change":
      return change(chat, text, "On it!");
    case "unclear":
      return say(id, r.text);
    case "unsure":
      return say(id, "Good question, I don't know that one. Want a person to answer it?", [{ title: "Yes, get a person", payload: "PERSON" }]);
  }
  return toPerson(chat, "asked", `They wrote: "${text.slice(0, 300)}"`, `${ASKED}: a refund, a complaint or an order. Read it in Instagram.`);
}

async function onPhoto(chat: Chat, url: string, several: boolean) {
  const photo = await sharp(await fetchPhoto(url)).rotate().resize(1280, 1280, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  await draw(chat, { photo: `data:image/jpeg;base64,${photo.toString("base64")}` }, `${several ? "I'll start with the first photo. " : "Great photo! "}Drawing now. Your first sticker lands here in about a minute.`);
}

/** a new photo (its first sticker) · something to change · the other 11, now that the first is right */
type Ask = { photo: string } | { change: string; of: number; /** they haven't seen the sticker this is about */ unseen?: boolean } | { rest: number };
const LIMIT_MS = 270_000; // the webhook may run 300 s: say something before it's cut off
const ANOTHER_MS = 120_000; // what one more change needs, at most

async function draw(chat: Chat, ask: Ask, hello: string | null, until = Date.now() + LIMIT_MS): Promise<void> {
  const id = chat.id;
  if (!(await lock(id))) {
    if ("change" in ask && (await holdChange(id, ask.change))) return void (await say(id, "Got it! I'll work that in."));
    if ("rest" in ask) return; // tapped twice
    return void (await say(id, "I'm still drawing your last one. Send that again as soon as it lands and I'll do it."));
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // a new photo pays for its whole sheet; trying things out on the first sticker is one drawing each
    const ok = "rest" in ask ? "ok" : await spend(id, "change" in ask && chat.review ? 1 : 4);
    if (ok === "person") return void (await say(id, "That's all the drawing I can do for you today. Your last sheet is still here to buy, or come back tomorrow for more."));
    if (ok === "everyone") return void (await say(id, "So many people are making stickers right now! Send that again in about an hour."));
    await setProblem(id, null);
    // the name is asked while we draw, so the sheet is laid out once, with it on
    const wantName = "photo" in ask && !chat.name;
    if (wantName) await setStep(id, "name");
    if (hello) await say(id, wantName ? `${hello}\n\nMeanwhile, what name should go on top of the sheet? Type it here.` : hello, wantName ? [{ title: "No name", payload: "NO_NAME" }] : undefined);
    const late = new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error("Took too long")), until - Date.now())));
    // they already told us something else: don't show them the old one first (when there's time for another round)
    const stale = async () => until - Date.now() > ANOTHER_MS && (await changeWaiting(id));
    await Promise.race(["photo" in ask ? drawFirst(chat, ask, stale) : "rest" in ask ? drawRest(chat, ask.rest, stale) : changeSheet(chat, ask, stale), late]);
  } catch (e) {
    await takeChange(id).catch(() => {});
    throw e;
  } finally {
    clearTimeout(timer);
    await unlock(id).catch(() => {});
  }
  // what they sent while we drew
  const more = await takeChange(id);
  if (!more) return;
  const now = await getChat(id);
  if (!now.sheetId) return;
  if (until - Date.now() <= ANOTHER_MS) return void (await say(id, "I didn't get to your last change yet. Send it once more and I'll do it now."));
  return draw(now, { change: more, of: now.sheetId, unseen: true }, null, until);
}

/** Our image service is out of credit or overloaded: not their fault, and a person can't fix it in the chat. */
const RESTING = /quick break/i;
async function resting(id: string) {
  await unspend(id);
  await setProblem(id, "The drawing service said no: out of credit or too busy. Check OpenAI billing.");
  if (await firstTime(`resting-${new Date().toISOString().slice(0, 13)}`))
    await tellOwner({ title: "Stickers can't be drawn", subject: "MeSticker can't draw right now", text: "The drawing service is refusing us: out of credit, or too busy. Check OpenAI billing: https://platform.openai.com/settings/organization/billing/", level: "warning" });
  await say(id, "Our sticker artist is taking a quick break, sorry! Send that again in a little while. It didn't count.");
}

/** One of the guest page's own routes, called right here (no trip over the network). */
async function call<T>(route: (r: NextRequest) => Promise<Response>, igsid: string, body: unknown): Promise<{ status: number; j: T & { error?: string } }> {
  const r = await route(new NextRequest(`${SITE}/api/me`, { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": `ig-${igsid}` }, body: JSON.stringify(body) }));
  return { status: r.status, j: await r.json() };
}

type Stale = () => Promise<boolean>;

/** The first sticker of a new photo, then wait for their OK. */
async function drawFirst(chat: Chat, ask: { photo: string }, stale: Stale) {
  const id = chat.id;
  let orderId = chat.orderId;
  let body: Record<string, unknown> = { ...ask };
  if (!orderId) {
    orderId = randomUUID();
    await claimCreation(orderId, null, "instagram");
    await fillCreation(orderId, { photoUrl: await uploadImage(ask.photo), stickerUrl: null, stickers: [], sheets: [] });
    await setOrder(id, orderId);
    body = {};
  }
  const made = await call<{ sheet?: { id: number; hero: string } }>(makeSheet, id, { k: meKey(orderId!), title: chat.name ?? undefined, pause: true, ...body });
  const sheet = made.j.sheet;
  if (!sheet) {
    if (RESTING.test(made.j.error ?? "")) return resting(id);
    // their photo or words: they can fix it. Ours: a person should know
    if (made.status < 500 || /blocked|different photo/i.test(made.j.error ?? "")) return say(id, made.j.error ?? "Try a different photo?");
    throw new Error(`make ${made.status}`);
  }
  await setReview(id, sheet.id);
  await setSheet(id, sheet.id);
  if (!(await stale())) await showFirst(id, sheet.hero, "Here's your first sticker! Does it look right? Once you're happy I'll draw the other 11.");
}

async function showFirst(id: string, hero: string, text: string) {
  await picture(id, hero);
  await askIfRight(id, text);
}

/** They love the first one: the other 11, then the sheet. */
async function drawRest(chat: Chat, sheetId: number, stale: Stale) {
  const id = chat.id;
  const [s, x] = await Promise.all([sheetById(sheetId), sheetExtras(sheetId)]);
  if (!s) throw new Error("pose 0");
  // the lettering and corner stickers get drawn alongside, so laying it out doesn't wait for them
  if (x.theme) void Promise.all([x.decor ? warmDecor(x.decor, x.theme) : null, chat.name ? warmTitle(chat.name, x.theme) : null]).catch(() => {});
  await drawPoses(id, meKey(chat.orderId!), sheetId, s.poses.flatMap((p, i) => (p ? [] : [i])));
  await setReview(id, null); // only now: if the drawing breaks, "Love it" starts it again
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
async function changeSheet(chat: Chat, ask: { change: string; of: number; unseen?: boolean }, stale: Stale) {
  const id = chat.id;
  const k = meKey(chat.orderId!);
  const [before, x] = await Promise.all([sheetById(ask.of), sheetExtras(ask.of)]);
  // a name they typed since the drawing started
  if (chat.name !== x.title) await setSheetExtras(ask.of, { title: chat.name });
  const r = await call<{ sheet?: { id: number; hero: string; poses: (string | null)[]; title: string | null }; reply?: string }>(editSheet, id, { k, sheet: ask.of, text: ask.change, first: chat.review });
  const sheet = r.j.sheet;
  if (!sheet) {
    if (RESTING.test(r.j.error ?? "")) await resting(id);
    else {
      await unspend(id);
      if (r.status >= 500 && !/blocked|different words/i.test(r.j.error ?? "")) throw new Error(`make ${r.status}`);
      await say(id, r.status === 400 && /not sure/i.test(r.j.error ?? "") ? 'I didn\'t get that one. What should be different? Like "a brown dress" or "curly hair".' : r.j.error ?? "Try saying that another way?");
    }
    // they still haven't seen what we drew before this
    if (ask.unseen) await (chat.review && before?.hero ? showFirst(id, before.hero, "Here's your first sticker so far. Does it look right?") : deliver(id));
    return;
  }
  await activateVersion(sheet.id);
  if (sheet.title !== chat.name) await setName(id, sheet.title);
  const redrawn = sheet.hero !== before?.hero;
  if (chat.review) {
    // still on the first sticker: show it again, the other 11 wait
    await setReview(id, sheet.id);
    await setSheet(id, sheet.id);
    if (await stale()) return;
    if (!redrawn) await unspend(id);
    return redrawn || ask.unseen ? showFirst(id, sheet.hero, `${redrawn ? "Better?" : r.j.reply || "Noted!"} If it looks right, I'll draw the other 11 to match.`) : askIfRight(id, `${r.j.reply || "Noted!"} Is the first sticker right? Then I'll draw the other 11.`);
  }
  const left = sheet.poses.flatMap((p, i) => (p ? [] : [i]));
  if (redrawn) {
    const shown = await picture(id, sheet.hero);
    await say(id, `${shown ? "Here's the new main one!" : "The new main one is drawn!"}${left.length ? ` Drawing the other${left.length > 1 ? ` ${left.length}` : ""} now.` : ""}`);
  } else if (left.length) await say(id, r.j.reply || "Drawing it now.");
  else await unspend(id);
  await drawPoses(id, k, sheet.id, left);
  await setSheet(id, sheet.id);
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
      await sendButtons(id, "Your sheet is ready! 12 kiss-cut stickers, printed by us and mailed free in the US.", [
        { type: "web_url", title: `Buy this sheet · ${dollars(sheetTotal(1))}`, url: buyUrl(c.sheetId, 1) },
        shown ? { type: "web_url", title: `Buy 2 · ${dollars(sheetTotal(2))}`, url: buyUrl(c.sheetId, 2) } : { type: "web_url", title: "See your sheet", url: pictureUrl(r.j.sheetUrl) },
        { type: "postback", title: "Change something", payload: "CHANGE" },
      ])
    );
    return;
  }
}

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
