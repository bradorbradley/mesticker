import { NextRequest, NextResponse } from "next/server";
import { pageOwner } from "@/lib/studio-guest";
import { LIMITS_ON, addGuestPhoto, getStudioSheet, guestPhotos, sheetsLeft, studioOn, studioPhoto, studioSheets } from "@/lib/studio";
import { MAX_DAY_TURNS, MAX_REDRAWS, MAX_TURNS, chatForSheet, chatsOf, freshState, getChat, newChat, saveChat, turnsToday, type DesignChat, type DesignState, type UiMessage } from "@/lib/design-chat";
import { runTurn, type DesignEvent } from "@/lib/design-agent";
import { sheetExtras, styleByIdAny } from "@/lib/me-account";
import { styleById } from "@/lib/sticker-styles";
import { studioSource } from "@/lib/studio-draw";
import { uploadImage } from "@/lib/storage";
import { captionPhoto, photoOptions, transcribe } from "@/lib/vision";
import { moderatePrompt } from "@/lib/moderation";
import { getGuest } from "@/lib/guests";
import { gensById, getProject, photosById } from "@/lib/design-studio";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";
import { randomUUID } from "node:crypto";

export const maxDuration = 180;

type Owner = Exclude<Awaited<ReturnType<typeof pageOwner>>, { error: string }>;
const id8 = () => randomUUID().slice(0, 8);
const SUFFIX = /\. Full body, just the character and their props\.$/;

/** What the page needs to show a chat. */
async function view(chat: DesignChat, o: Owner) {
  const left = await sheetsLeft(o.ownerId);
  return {
    id: chat.id,
    ui: chat.ui,
    sheetId: chat.state.sheetId,
    photos: chat.state.photos.map((p) => p.url),
    left: Math.max(0, left.allowed - left.used),
    redrawsLeft: Math.max(0, MAX_REDRAWS - chat.state.redraws),
    turnsLeft: Math.max(0, MAX_TURNS - chat.state.turns),
  };
}

/** Only photos that belong to this link or account. */
async function ownPhoto(o: Owner, url: unknown): Promise<string | null> {
  const booth = (await studioPhoto(o.orderId).catch(() => null)) ?? o.creation.photoUrl;
  if (typeof url !== "string" || url === booth) return booth;
  const mine = new Set([...(await Promise.all(o.ownerIds.map((id) => guestPhotos(id)))).flat(), ...(await studioSheets(o.ownerId, o.orderId)).map((s) => s.photoUrl)]);
  return mine.has(url) ? url : booth;
}

/** A chat about a sheet they already have: its plan comes from the sheet, so edits land on it. */
async function seedFromSheet(o: Owner, sheetId: number): Promise<DesignChat | null> {
  const sheet = await getStudioSheet(sheetId, o.ownerId, o.orderId);
  if (!sheet?.hero) return null;
  const x = await sheetExtras(sheet.id);
  const preset = styleById(sheet.look);
  const m = sheet.look.match(/^style:(\d+)$/);
  const custom = m ? await styleByIdAny(Number(m[1])) : null;
  // a design-studio sheet: its ideas are the studio drawings' ideas, its likeness the studio's real photo
  let giftIdeas: string[] | null = null;
  let likeness = sheet.photoUrl;
  if (sheet.look === "gift" && sheet.projectId) {
    const p = await getProject(sheet.projectId).catch(() => null);
    if (p) {
      const gens = await gensById(p.picks).catch(() => []);
      giftIdeas = gens.map((g) => (g.idea ?? "").trim()).filter(Boolean);
      const [ph] = await photosById(p.photoIds.slice(0, 1)).catch(() => []);
      if (ph?.url) likeness = ph.url;
    }
  }
  const cap = await captionPhoto(likeness);
  const state: DesignState = {
    ...freshState(likeness, sheet.people),
    plan: {
      title: x.title,
      name: preset?.name ?? custom?.name ?? sheet.label ?? "My sheet",
      vibe: custom?.theme ?? preset?.name ?? "fun party",
      outfit: x.outfit ?? custom?.outfit ?? "",
      partyTheme: x.theme ?? "classic",
      decor: x.decor ?? ["a glossy pink star with little sparkles", "a shiny purple heart with a sparkle"],
      hero: { text: giftIdeas?.[0] ?? (preset ? preset.hero.replace(/^ The main sticker: /, "") : "big happy wave"), with: [] },
      ideas: giftIdeas?.length ? Array.from({ length: 11 }, (_, i) => ({ text: giftIdeas![(i + 1) % giftIdeas!.length], with: [] })) : sheet.ideas.map((t) => ({ text: t.replace(SUFFIX, ""), with: [] })),
    },
    planV: 1,
    sheetId: sheet.id,
    baseSheetId: sheet.id,
    styleId: custom?.id ?? null,
  };
  state.photos[0].who = cap.caption;
  const hello: UiMessage = {
    id: id8(),
    role: "assistant",
    text: `What should we change? I can swap any sticker, change the name on top, or add someone from another photo. Changes make a new version of this sheet${LIMITS_ON ? " (uses 1 of your free sheets, your other versions stay saved)" : " (your other versions stay saved)"}.`,
    chips: ["Change the name", "Swap a sticker", "Add someone"],
  };
  return newChat(o.ownerId, o.orderId, state, [hello, { id: id8(), role: "assistant", sheetId: sheet.id }]);
}

/** A brand-new design: greet them with ideas tailored to the photo. */
async function startFresh(o: Owner, photoUrl: string): Promise<DesignChat> {
  const [cap, options] = await Promise.all([captionPhoto(photoUrl), photoOptions(photoUrl)]);
  const state = freshState(photoUrl, Math.max(1, cap.people));
  state.photos[0].who = cap.caption;
  const hello: UiMessage = {
    id: id8(),
    role: "assistant",
    text: "Hi! I'm your sticker artist. Who's this sheet for, and what's the vibe? Tell me anything: their hobbies, a theme, an inside joke.",
    chips: [...options.slice(0, 3), "It's a gift"].slice(0, 4),
  };
  return newChat(o.ownerId, o.orderId, state, [{ id: id8(), role: "user", image: photoUrl }, hello]);
}

/**
 * "Design with me" (the guest page's art-director chat).
 * POST { k, open: { sheetId?, photoUrl?, fresh? } } → { chat }           open or resume a chat
 * POST { k, chat, text?, audio?: data URL, photo?: data URL } → NDJSON stream of events, then { type: "done", chat }
 */
export async function POST(req: NextRequest) {
  if (!studioOn()) return NextResponse.json({ error: "Not available right now" }, { status: 503 });
  if (!checkRateLimit(`me-design:${getClientIP(req)}`, 120, 3600_000).allowed) return NextResponse.json({ error: "Too many tries, take a break and come back" }, { status: 429 });
  const b = (await req.json().catch(() => ({}))) as { k?: string; open?: { sheetId?: number; photoUrl?: string; fresh?: boolean }; chat?: number; text?: string; audio?: string; photo?: string };
  const o = await pageOwner(b.k);
  if ("error" in o) return NextResponse.json({ error: o.error }, { status: o.status });

  if (b.open) {
    try {
      let chat: DesignChat | null = null;
      const sid = Number(b.open.sheetId);
      if (sid) chat = (await chatForSheet(sid, o.ownerIds)) ?? (await seedFromSheet(o, sid));
      if (!chat && !b.open.fresh) {
        const recent = (await chatsOf(o.ownerIds, 5)).find((c) => !c.state.sheetId && Date.now() - Date.parse(c.updatedAt) < 3 * 86400_000 && c.state.turns > 0);
        if (recent) chat = recent;
      }
      if (!chat) {
        const photo = await ownPhoto(o, b.open.photoUrl);
        if (!photo) return NextResponse.json({ error: "Take a selfie first" }, { status: 400 });
        chat = await startFresh(o, photo);
      }
      return NextResponse.json({ chat: await view(chat, o) });
    } catch (e) {
      console.error("[me/design] open", e);
      return NextResponse.json({ error: "Couldn't open the designer, try again" }, { status: 502 });
    }
  }

  const chat = await getChat(Number(b.chat), o.ownerIds);
  if (!chat) return NextResponse.json({ error: "That chat is gone, start a new one" }, { status: 404 });
  if (chat.state.turns >= MAX_TURNS) return NextResponse.json({ error: "This chat is full! Order your sheet, or start a new design.", limit: true }, { status: 429 });
  if ((await turnsToday(o.ownerIds)) >= MAX_DAY_TURNS) return NextResponse.json({ error: "That's a lot of designing for one day! Come back tomorrow for more.", limit: true }, { status: 429 });

  const guest = o.guestId ? await getGuest(o.guestId).catch(() => null) : null;
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: DesignEvent | Record<string, unknown>) => {
        try {
          controller.enqueue(enc.encode(JSON.stringify(e) + "\n"));
        } catch {}
      };
      try {
        let said = typeof b.text === "string" ? b.text.trim().slice(0, 600) : "";
        if (!said && typeof b.audio === "string") {
          const m = b.audio.match(/^data:(audio\/[\w.+-]+)(?:;[^,]*)?;base64,(.+)$/);
          const buf = m ? Buffer.from(m[2], "base64") : null;
          if (buf && buf.length < 8_000_000) said = await transcribe(buf, m![1]).catch(() => "");
          if (!said && !b.photo) {
            send({ type: "error", error: "Didn't catch that. Tap the mic and try again." });
            return;
          }
        }
        let note = "";
        if (typeof b.photo === "string" && b.photo.startsWith("data:image/")) {
          send({ type: "status", text: "Looking at your photo…" });
          const url = await uploadImage((await studioSource(o.orderId, null, b.photo))!);
          await addGuestPhoto(o.ownerId, url).catch(() => {});
          const cap = await captionPhoto(url);
          const n = chat.state.photos.length;
          chat.state.photos.push({ url, who: said ? `${cap.caption} (they said: "${said.slice(0, 80)}")` : cap.caption, kind: cap.kind === "pet" ? "pet" : cap.kind === "thing" ? "thing" : "person" });
          const pm: UiMessage = { id: id8(), role: "user", image: url };
          chat.ui.push(pm);
          send({ type: "message", message: pm });
          note = `[They attached photo ${n}: ${cap.caption}]`;
        }
        if (said) {
          if (!(await moderatePrompt(said)).allowed) {
            send({ type: "said", text: said });
            send({ type: "error", error: "Let's keep it sticker-friendly. Try different words." });
            return;
          }
          const um: UiMessage = { id: id8(), role: "user", text: said };
          chat.ui.push(um);
          send({ type: "message", message: um });
        }
        if (!said && !note) {
          send({ type: "error", error: "Say or type what you'd like." });
          return;
        }
        send({ type: "status", text: "Thinking…" });
        await runTurn({ chat, ownerId: o.ownerId, orderId: o.orderId, hasContact: o.hasContact, guestName: guest?.name?.split(" ")[0] ?? null, emit: send }, [said, note].filter(Boolean).join(" "));
      } catch (e) {
        console.error("[me/design] turn", e);
        send({ type: "error", error: "Something hiccuped, say that again?" });
      } finally {
        await saveChat(chat).catch((e) => console.error("[me/design] save", e));
        send({ type: "done", chat: await view(chat, o).catch(() => null) });
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
}
