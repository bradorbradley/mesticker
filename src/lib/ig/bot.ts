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
import { moderatePrompt } from "@/lib/moderation";
import { tellOwner } from "@/lib/owner-alert";
import { dollars, sheetTotal } from "@/lib/studio-price";
import { fetchPhoto, handleOf, sendButtons, sendText, type Reply } from "@/lib/ig/api";
import { pictureUrl, sendPicture } from "@/lib/ig/picture";
import { readMessage } from "@/lib/ig/read";
import { claimDelivery, firstTime, getChat, isOurs, lock, rememberOurs, setHandle, setHuman, setName, setOrder, setProblem, setSheet, setStep, spend, unlock, unspend, wakeBot, type Chat, type Quiet } from "@/lib/ig/store";

/**
 * Making and buying a sheet inside an Instagram chat: photo in → first sticker back → the whole sheet
 * with Buy buttons → changes → our Stripe checkout (/dm/buy). Draws with the same routes as the guest
 * page. When it can't help, it tells the customer a person is coming, tells the owner, and goes quiet.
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
    if (!(await isOurs(mid))) await setHuman(id, 12, "person"); // someone typed it in the Instagram app: they have it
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
    if (/\bdelete\b.{0,20}\b(data|photos?|account|info(rmation)?)\b/i.test(m?.text ?? "")) return await toPerson(chat, "asked", "They asked us to delete their data (their photos, stickers and details).", "They asked us to delete their data.", "Got it. We'll delete your photos, stickers and details, and tell you here when it's done.");
    const files = m?.attachments ?? [];
    const photo = files.find((a) => a.type === "image" && a.payload?.url)?.payload?.url;
    if (chat.human) {
      // it only went quiet because something broke: a new photo is them trying again
      if (!photo || chat.quiet === "person" || chat.quiet === "asked") return;
      await wakeBot(id);
    }
    if (photo) return await onPhoto(chat, photo, files.filter((a) => a.type === "image").length > 1);
    if (m?.text?.trim()) return await onText(chat, m.text.trim());
    if (files.some((a) => a.type === "story_mention")) return; // tagging us in a story isn't a question
    await say(id, "I can only draw from a photo. Send me a clear one right here and I'll turn it into stickers.");
  } catch (err) {
    console.error("[ig]", err instanceof Error ? err.message : err);
    await toPerson(chat, "broke", "Something broke while answering them.", plain(err)).catch((x) => console.error("[ig] hand-off", x instanceof Error ? x.message : x));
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
  if (tap === "CHANGE") return say(chat.id, chat.sheetId ? 'What should I change? Something like "make me a chef" or "more dancing".' : "Send me a photo first and I'll draw your stickers.");
}

async function onText(chat: Chat, text: string) {
  const r = await readMessage(text, { hasSheet: !!chat.sheetId, askedName: chat.step === "name" });
  if (r.kind === "start") return askPhoto(chat.id);
  if (r.kind === "booth") return onTap(chat, "BOOTH");
  if (r.kind === "answer") return say(chat.id, r.text);
  if (r.kind === "buy") {
    if (!chat.sheetId) return askPhoto(chat.id);
    if (chat.busy) return say(chat.id, "Almost there! I'll send the whole sheet with a Buy button as soon as it's drawn.");
    return say(chat.id, `Here you go: ${buyUrl(chat.sheetId, 1)}`);
  }
  if (r.kind === "name") {
    const name = r.text.replace(/[^\p{L}\p{N} '&.!-]/gu, "").trim().slice(0, 24);
    if (!name || !(await moderatePrompt(name)).allowed) return say(chat.id, "Let's try a different name.");
    await setName(chat.id, name);
    await say(chat.id, `${name} goes on top.`);
    // the sheet is already laid out without it: do it again, with the name
    if (!chat.busy && chat.sheetId) await deliver(chat.id);
    return;
  }
  if (r.kind === "change") {
    if (!chat.sheetId) return askPhoto(chat.id);
    return draw(chat, { change: text.slice(0, 400), of: chat.sheetId }, "On it!");
  }
  return toPerson(chat, "asked", `They wrote: "${text.slice(0, 300)}"`, "They asked something the bot can't answer. Read it in Instagram.");
}

async function onPhoto(chat: Chat, url: string, several: boolean) {
  const photo = await sharp(await fetchPhoto(url)).rotate().resize(1280, 1280, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  await draw(chat, { photo: `data:image/jpeg;base64,${photo.toString("base64")}` }, `${several ? "I'll start with the first photo. " : "Great photo! "}Drawing now. Your first sticker lands here in about a minute.`);
}

type Ask = { photo: string } | { change: string; of: number };
const LIMIT_MS = 270_000; // the webhook may run 300 s: say something before it's cut off

async function draw(chat: Chat, ask: Ask, hello: string) {
  const id = chat.id;
  if (!(await lock(id))) return say(id, "I'm still drawing your last one. Send that again as soon as it lands and I'll do it.");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const ok = await spend(id);
    if (ok === "person") return await say(id, "That's all the drawing I can do for you today. Your last sheet is still here to buy, or come back tomorrow for more.");
    if (ok === "everyone") return await say(id, "So many people are making stickers right now! Send that again in about an hour.");
    await setProblem(id, null);
    // the name is asked while we draw, so the sheet is laid out once, with it on
    const wantName = "photo" in ask && !chat.name;
    if (wantName) await setStep(id, "name");
    await say(id, wantName ? `${hello}\n\nMeanwhile, what name should go on top of the sheet? Type it here.` : hello, wantName ? [{ title: "No name", payload: "NO_NAME" }] : undefined);
    const late = new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error("Took too long")), LIMIT_MS)));
    await Promise.race(["photo" in ask ? drawSheet(chat, ask) : changeSheet(chat, ask), late]);
  } finally {
    clearTimeout(timer);
    await unlock(id).catch(() => {});
  }
}

/** One of the guest page's own routes, called right here (no trip over the network). */
async function call<T>(route: (r: NextRequest) => Promise<Response>, igsid: string, body: unknown): Promise<{ status: number; j: T & { error?: string } }> {
  const r = await route(new NextRequest(`${SITE}/api/me`, { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": `ig-${igsid}` }, body: JSON.stringify(body) }));
  return { status: r.status, j: await r.json() };
}

async function drawSheet(chat: Chat, ask: { photo: string }) {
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
  const k = meKey(orderId!);
  const made = await call<{ sheet?: { id: number; hero: string } }>(makeSheet, id, { k, title: chat.name ?? undefined, ...body });
  const sheet = made.j.sheet;
  if (!sheet) {
    // their photo or words: they can fix it. Ours: a person should know
    if (made.status < 500 || /blocked|different photo/i.test(made.j.error ?? "")) return say(id, made.j.error ?? "Try a different photo?");
    throw new Error(`make ${made.status}`);
  }
  await setSheet(id, sheet.id);
  const shown = await picture(id, sheet.hero);
  await say(id, shown ? "There's the first one! Drawing the other 11 now." : "The first one is drawn! Drawing the other 11 now.");
  await drawPoses(id, k, sheet.id, Array.from({ length: 11 }, (_, i) => i));
  await deliver(id);
}

const drawPoses = (id: string, k: string, sheet: number, which: number[]) =>
  Promise.all(
    which.map(async (i) => {
      for (let t = 0; t < 2; t++) if ((await call(drawPose, id, { k, sheet, i })).status === 200) return;
      throw new Error(`pose ${i}`);
    })
  );

/** What they asked for, all of it (name, theme, clothes, style, single stickers): a new version where only that changes. */
async function changeSheet(chat: Chat, ask: { change: string; of: number }) {
  const id = chat.id;
  const k = meKey(chat.orderId!);
  const before = await sheetById(ask.of);
  const r = await call<{ sheet?: { id: number; hero: string; poses: (string | null)[]; title: string | null }; reply?: string }>(editSheet, id, { k, sheet: ask.of, text: ask.change });
  const sheet = r.j.sheet;
  if (!sheet) {
    await unspend(id);
    if (r.status < 500 || /blocked|different words/i.test(r.j.error ?? "")) return say(id, r.j.error ?? "Try saying that another way?");
    throw new Error(`make ${r.status}`);
  }
  const left = sheet.poses.flatMap((p, i) => (p ? [] : [i]));
  if (sheet.hero !== before?.hero) {
    const shown = await picture(id, sheet.hero);
    await say(id, `${shown ? "Here's the new main one!" : "The new main one is drawn!"}${left.length ? ` Drawing the other${left.length > 1 ? ` ${left.length}` : ""} now.` : ""}`);
  } else if (left.length) await say(id, r.j.reply || "Drawing it now.");
  else await unspend(id);
  await drawPoses(id, k, sheet.id, left);
  await activateVersion(sheet.id);
  await setName(id, sheet.title);
  await setSheet(id, sheet.id);
  await deliver(id);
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

async function toPerson(chat: Chat, quiet: Quiet, why: string, problem: string, tell = "Let me get a person for you. They'll reply right here.") {
  await setHuman(chat.id, 24, quiet);
  await setProblem(chat.id, problem);
  const handle = await handleOf(chat.id);
  if (handle) await setHandle(chat.id, handle);
  await tellOwner({ title: "Instagram chat needs you", subject: `Instagram: ${handle ? `@${handle}` : "someone"} needs you`, text: `${why}\n\nReply in the Instagram app${handle ? ` (@${handle})` : ""}. The bot stays quiet in that chat for a day.`, level: "warning" });
  await say(chat.id, tell);
}
