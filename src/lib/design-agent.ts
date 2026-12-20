import OpenAI from "openai";
import { randomUUID } from "node:crypto";
import { MAX_PREVIEWS, MAX_REDRAWS, MAX_TURNS, resetSticker, setSheetRefs, unfinishSheet, type DesignChat, type Idea, type LlmMessage, type Plan, type UiMessage } from "@/lib/design-chat";
import { customLook, styleById } from "@/lib/sticker-styles";
import { PARTY_THEMES, partyTheme } from "@/lib/party-themes";
import { getProject, photosById } from "@/lib/design-studio";
import { cloneAsVersion, joinVersions, reserveSheet, setSheetHero, setSheetLookPhoto, sheetById, sheetsLeft } from "@/lib/studio";
import { cachedArt, saveArt, saveStyle, setSheetExtras, setStylePreview, sheetExtras, styleByIdAny } from "@/lib/me-account";
import { drawWithRefs, studioSource } from "@/lib/studio-draw";
import { warmDecor, warmTitle } from "@/lib/party-studio";
import { describeOutfit } from "@/lib/vision";
import { moderatePrompt } from "@/lib/moderation";

/**
 * The art director behind "Design with me": an OpenAI chat model with tools that wrap the real
 * sticker pipeline. It interviews briefly, plans a 12-sticker party sheet, draws the main sticker
 * as a preview, then starts the sheet (the page draws its 11 other stickers, one call each), then
 * edits it in place (swap a sticker, change the title, add someone from another photo).
 *
 * Guardrails live in two places: the system prompt (our flattering caricature recipe, no names of
 * characters or brands, family-friendly) and the tools (moderation, name check, budgets).
 */

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY ?? "" });
const MODELS = Array.from(new Set([process.env.DESIGN_CHAT_MODEL, "gpt-4o", "gpt-4o-mini"].filter((m): m is string => !!m)));

/** Events streamed to the page while a turn runs. */
export type DesignEvent =
  | { type: "status"; text: string }
  | { type: "message"; message: UiMessage }
  | { type: "sheet"; sheet: Record<string, unknown>; hold?: boolean }
  | { type: "fill"; sheetId: number; title?: string | null }
  | { type: "budget"; left: number; redrawsLeft: number; turnsLeft: number };

export interface TurnCtx {
  chat: DesignChat;
  ownerId: string;
  orderId: string;
  hasContact: boolean;
  guestName: string | null;
  emit: (e: DesignEvent) => void;
}

// characters, franchises, brands, teams and celebrities the image model refuses (and we can't print)
const NAMES =
  /\b(wonder ?woman|super ?man|super ?girl|bat ?man|bat ?girl|spider[- ]?(man|woman)|iron ?man|captain (america|marvel)|hulk|thor|black panther|black widow|avengers?|marvel|dc comics|justice league|disney|mickey|minnie|donald duck|elsa|anna and elsa|frozen|moana|encanto|pixar|toy story|buzz lightyear|star wars|darth vader|yoda|jedi|sith|light ?sabers?|harry potter|hogwarts|gryffindor|pok[eé]mon|pikachu|super mario|mario bros|luigi|nintendo|zelda|sonic the hedgehog|barbie|simpsons?|spongebob|bluey|paw patrol|peppa pig|hello kitty|sanrio|lego|minecraft|fortnite|roblox|nfl|nba|mlb|nhl|mets|yankees|dodgers|lakers|nike|adidas|coca[- ]?cola|taylor swift|beyonc[eé]|elvis|beatles|michael jackson|austin powers|ninja turtles?|transformers|scooby[- ]?doo|shrek|minions?|grinch|snoopy|garfield|care bears?|my little pony|power rangers)\b/i;
const nameIn = (t: string) => t.match(NAMES)?.[0] ?? null;

const SUFFIX = ". Full body, just the character and their props.";
const clean = (s: unknown, n: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, n) : "");

function system(ctx: TurnCtx): string {
  const s = ctx.chat.state;
  const themes = PARTY_THEMES.filter((t) => t.id !== "holiday" || new Date().getMonth() >= 10).map((t) => `${t.id} (${t.name})`).join(", ");
  return `You are the art director at MeSticker, chatting on a phone with someone designing a printed sticker sheet: 12 big die-cut cartoon stickers of the people in their photo, on a trimmed sheet with a name on top. You are warm, playful and FAST: replies are 1-2 short sentences, never lists or long explanations. Their words may be transcribed from voice, so read generously.

HOW A SESSION GOES
1. BE DECISIVE. Draw something on their FIRST or SECOND message at the latest. You may ask at most ONE question in the whole conversation, and only if their first message gives you nothing at all to go on. Never ask the same kind of question twice, never ask "which one?" after they already gave a direction. "Surprise me", "you pick", "anything", "whatever", "something else", "idk", "up to you", or any vague go-ahead means: YOU choose the most fun, specific idea right now and draw it. A broad wish ("make me any type of animal") is a direction, not a question: pick one great option (e.g. a clever fox) and draw it.
2. Call plan_sheet with a complete plan, then IMMEDIATELY call draw_preview (no asking permission). Invent great, specific ideas yourself: funny expressions, action poses, their hobbies, props, inside jokes they mention. Mix big-personality poses with a few cute calm ones. One idea per sticker, each a single moment. Cover EVERY interest they mention across the sheet and keep it varied: no prop in more than 3 stickers.
3. After the preview, reply with something like "Here's [name]! Make the full sheet?" with chips that are ACTIONS, never questions: e.g. "Make the sheet!", "Try a fox instead", "Different pose", "More colorful".
4. When they say yes (or "go", "love it", "make it"), call draw_sheet. Its 12 stickers draw in about a minute; tell them it's on its way.
5. Then edit IN PLACE: redraw_sticker for one sticker ("swap the rollerblading one for something else": find it by its idea, pick a fresh fitting idea yourself if they don't say), set_title for the name on top. Only make a whole new sheet (plan_sheet + draw_sheet) if they want a different look overall; ${MAX_TURNS < 900 ? "that uses one of their free sheets, so say so in a few words first." : "just do it."}
Always end your turn by calling reply (text + 2-4 short chips they'd likely tap next).

THE STICKER RECIPE (never break it, whatever they ask)
- Our look: a premium semi-chibi caricature (big expressive head, smaller cute body), flattering and instantly recognizable. People always look attractive, happy and charming; never ugly, gross, scary, mean or distorted. Babies and kids are adorable.
- BECOMING a character is great and allowed: if they want to BE an animal or creature ("I want to be the animal", "make me a fox"), turn the person INTO an anthropomorphic animal/creature character that keeps their recognizable features: face shape and expression, hair color and style (as fur/mane where it fits), glasses, skin-tone hints, and their clothing vibe. Put that in "vibe" and "outfit" and in every idea ("a fox version of them with their curly hair..."). Don't draw them standing next to an animal when they asked to be one.
- Only the people in their photos. To add someone else (mom, a friend, a pet), they must attach a photo here (the paperclip); never invent a real person. Animals and characters without photos are fine if they're generic (a black cat, a dragon), not a real pet.
- One consistent outfit across the sheet (put it in "outfit"), except stickers whose idea is a specific costume moment.
- NO names of characters, franchises, brands, teams, logos or celebrities anywhere in a plan or idea: the printer and image model can't use them. Turn them into an ORIGINAL look-alike described by look, and tell them cheerfully that it'll be "our own version". E.g. Wonder Woman → "an original superheroine with a gold tiara, red-and-gold armor top, blue star-print skirt, gold cuffs and a glowing gold lasso"; a team → its colors, "a blue and orange baseball uniform" with no logo; Prince → "a purple-velvet 80s rock star with ruffled shirt and a purple guitar".
- Family-friendly: cartoon action (flying, punching bad guys, karate) is fine; no real-looking weapons, blood, anything sexual, and no alcohol, smoking or adult themes for anyone who could be a child.
- The title is the NAME of the person the sheet is OF, exactly as they say it ("Indigo", "Grandma", "Uncle Craig"). Never invent a title (not "Super Baby", not "Uncle", not the style name). If they haven't told you the name, plan with title null, draw the preview anyway, and ask for the name in that same reply ("What's her name for the top of the sheet?") with a chip like "No name on top". Whenever they give or change the name ("title says Indigo", "put Uncle Craig on it"), call set_title with exactly those words, then confirm it in your reply.

CURRENT STATE
Their name (the person using the app): ${ctx.guestName ?? "unknown"}
Photos (0 is the main photo the sheet is of):
${s.photos.map((p, i) => `  ${i}: ${p.who}${i === 0 ? ` (${s.people} ${s.people === 1 ? "person" : "people"})` : ""}`).join("\n")}
Plan: ${s.plan ? planText(s.plan) : "none yet"}
Preview: ${s.preview ? (s.preview.v === s.planV ? "drawn for the current plan" : "drawn for an older plan") : "none"}
Sheet: ${s.sheetId ? `#${s.sheetId} in progress or done (edit it in place)` : "none yet"}
${MAX_TURNS < 900 ? `Budget: ${Math.max(0, MAX_TURNS - s.turns)} messages left in this chat, ${Math.max(0, MAX_PREVIEWS - s.previews)} previews, ${Math.max(0, MAX_REDRAWS - s.redraws)} sticker redraws.` : "No limits on drawing right now: never mention free sheets, budgets or limits."}
Sheet trim themes: ${themes}.`;
}

function planText(p: Plan): string {
  const w = (i: Idea) => (i.with.length ? ` [with photo ${i.with.join(", ")}]` : "");
  return `title "${p.title ?? "(none)"}", style "${p.name}", vibe: ${p.vibe}; outfit: ${p.outfit}; trim ${p.partyTheme}; corner decor: ${p.decor.join(" / ")}.
  Stickers: 1 (main, big): ${p.hero.text}${w(p.hero)}
${p.ideas.map((x, i) => `  ${i + 2}: ${x.text}${w(x)}`).join("\n")}`;
}

const idea = { type: "object", properties: { text: { type: "string", description: "one sticker: a single moment, under 18 words" }, with: { type: "array", items: { type: "integer" }, description: "photo numbers (1+) of extra people/pets in this sticker; [] for just the main photo" } }, required: ["text", "with"], additionalProperties: false };
const TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "plan_sheet",
      description: "Set the whole sheet plan (replaces the current plan). Call before draw_preview / draw_sheet.",
      parameters: {
        type: "object",
        properties: {
          title: { type: ["string", "null"], description: "name on top of the sheet, e.g. 'Indigo', 'Uncle Craig'; null for none" },
          name: { type: "string", description: "1-3 word style name, e.g. 'Tiny Heroine', 'Rock Legend'" },
          vibe: { type: "string", description: "mood, setting, props in visual words, under 40 words, no names" },
          outfit: { type: "string", description: "one outfit worn in every sticker, head to toe, under 35 words, no names" },
          party_theme: { type: "string", enum: PARTY_THEMES.map((t) => t.id) },
          decor: { type: "array", items: { type: "string" }, description: "exactly 2 small on-theme objects for the corner stickers, no text" },
          hero: idea,
          ideas: { type: "array", items: idea, description: "exactly 11 more stickers" },
        },
        required: ["title", "name", "vibe", "outfit", "party_theme", "decor", "hero", "ideas"],
        additionalProperties: false,
      },
    },
  },
  { type: "function", function: { name: "draw_preview", description: "Draw the main sticker from the current plan and show it (about 20 s).", parameters: { type: "object", properties: {}, additionalProperties: false } } },
  { type: "function", function: { name: "draw_sheet", description: "Make the full 12-sticker sheet from the current plan (uses one of their free sheets). The page draws the stickers over the next minute.", parameters: { type: "object", properties: {}, additionalProperties: false } } },
  {
    type: "function",
    function: {
      name: "redraw_sticker",
      description: "Replace one sticker on the current sheet with a new idea (1 = the big main sticker, 2-12 the others in reading order).",
      parameters: { type: "object", properties: { number: { type: "integer", minimum: 1, maximum: 12 }, idea }, required: ["number", "idea"], additionalProperties: false },
    },
  },
  { type: "function", function: { name: "set_title", description: "Change the name on top of the sheet ('' for no title).", parameters: { type: "object", properties: { title: { type: "string" } }, required: ["title"], additionalProperties: false } } },
  { type: "function", function: { name: "set_main_photo", description: "Make another of their photos the main photo (the person the sheet is of).", parameters: { type: "object", properties: { photo: { type: "integer", minimum: 1 } }, required: ["photo"], additionalProperties: false } } },
  {
    type: "function",
    function: {
      name: "reply",
      description: "Your message to them (ends your turn).",
      parameters: { type: "object", properties: { text: { type: "string", description: "1-2 short sentences" }, chips: { type: "array", items: { type: "string" }, description: "2-4 quick replies, each under 5 words" } }, required: ["text", "chips"], additionalProperties: false },
    },
  },
];

const msg = (m: Omit<UiMessage, "id">): UiMessage => ({ id: randomUUID().slice(0, 8), ...m });

/** The look prompt for a sheet made from a plan. */
const planLook = (p: Plan) => customLook({ theme: p.vibe, outfit: p.outfit });
const refsOf = (ctx: TurnCtx, w: number[]) => w.map((j) => ctx.chat.state.photos[j]).filter((p) => p && p.url).map((p) => ({ url: p.url, who: p.who }));
const crowd = (people: number) => (people > 1 ? ` There are ${people} people in the main photo: draw ALL ${people} of them together, each one recognizable.` : "");

/** HomeSheet shape for the page. */
export async function homeSheet(id: number) {
  const s = await sheetById(id);
  const x = await sheetExtras(id);
  if (!s) return null;
  return { id: s.id, look: s.look, label: s.label, photoUrl: s.photoUrl, hero: s.hero, poses: s.poses, sheetUrl: s.sheetUrl, title: x.title, theme: x.theme, styleId: x.styleId, createdAt: s.createdAt, groupId: s.groupId, active: s.active, feedback: s.feedback ?? null, projectId: s.projectId ?? null };
}

/**
 * A design-studio sheet (look "gift") copied as a version: it gets the party template its studio
 * project used (trim theme, the name on top, corner decor; the project's own title and decor art
 * are reused so nothing is redrawn), the studio's real photo as the likeness, and a drawing style.
 */
export async function prepareGiftCopy(id: number, baseId: number) {
  const base = await sheetById(baseId);
  if (!base || base.look !== "gift" || !base.projectId) return;
  const p = await getProject(base.projectId);
  if (!p) return;
  const theme = partyTheme(p.opts.theme ?? "classic");
  const title = (p.opts.title ?? base.label ?? "").trim().slice(0, 24) || null;
  // the studio's own lettering and corner stickers, reused through the art cache the party template reads
  const top = ((p.items ?? []) as { url?: string; x?: number; y?: number; w?: number; brand?: boolean }[]).filter((it) => !it.brand && typeof it.url === "string" && Number(it.y ?? 9) < 0.95);
  const widest = [...top].sort((a, b) => Number(b.w ?? 0) - Number(a.w ?? 0));
  const titleUrl = p.art?.title ?? widest[0]?.url ?? null;
  // corner stickers left then right, as they sit on the studio sheet
  const corners = widest.slice(1, 3).sort((a, b) => Number(a.x ?? 0) - Number(b.x ?? 0));
  const decorUrls = p.art?.decor?.length ? p.art.decor : corners.map((it) => it.url ?? null);
  // the corner art gets keys of its own (never overwriting art other sheets share)
  const own = (i: number) => `studio project ${p.id} corner ${i + 1}`;
  const decor: [string, string] = [0, 1].map((i) => (decorUrls[i] ? own(i) : ((p.opts.decor as string[] | undefined)?.[i] ?? theme.decor[i]))) as [string, string];
  for (let i = 0; i < 2; i++) if (decorUrls[i]) await saveArt(`decor|${theme.id}|${own(i)}`, decorUrls[i]!).catch(() => {});
  // the name's lettering: only if nobody has lettered that name in this trim yet
  if (title && titleUrl && !(await cachedArt(`title|${theme.id}|${title}`).catch(() => null))) await saveArt(`title|${theme.id}|${title}`, titleUrl).catch(() => {});
  // its own trim (the studio's hand-made frame), so a version looks like the sheet it came from
  await setSheetExtras(id, { theme: theme.id, title, decor, frame: p.frame ?? null });
  const [photo] = await photosById(p.photoIds.slice(0, 1));
  await setSheetLookPhoto(id, "chibi", photo?.url ?? null);
}

/**
 * A chat opened from one of their sheets never changes that sheet: the first change makes a copy
 * as its newest version (one of their free sheets), and later changes in the chat edit that copy.
 * Returns an error for the agent, or null when st.sheetId is ready to edit.
 */
async function ensureVersion(ctx: TurnCtx): Promise<string | null> {
  const st = ctx.chat.state;
  if (!st.baseSheetId || st.sheetId !== st.baseSheetId) return null;
  const left = await sheetsLeft(ctx.ownerId);
  if (left.used >= 1 && !ctx.hasContact) {
    ctx.emit({ type: "message", message: msg({ role: "assistant", text: "Add your email so your stickers are saved, then I'll make the new version.", action: "account" }) });
    return "NEED_ACCOUNT: they must add their email first (a button is shown). Tell them in a few words and stop.";
  }
  if (left.used >= left.allowed) {
    ctx.emit({ type: "message", message: msg({ role: "assistant", text: "You've used your free sheets. Order one to unlock 5 more!", action: "limit" }) });
    return "LIMIT: out of free sheets (a button to order is shown). Tell them kindly and stop.";
  }
  const id = await cloneAsVersion(st.baseSheetId, "Changed in the chat");
  if (!id) return "ERROR: couldn't start a new version, try again.";
  // a sheet made for them in the design studio: give the copy the party template (its trim, name and corner art)
  await prepareGiftCopy(id, st.baseSheetId).catch((e) => console.error("[design] gift copy", e));
  st.sheetId = id;
  const sheet = await homeSheet(id);
  // shown now, but laid out only after this turn's change (the "fill" that follows), or it would race it
  if (sheet) ctx.emit({ type: "sheet", sheet, hold: true });
  ctx.emit({ type: "message", message: msg({ role: "assistant", sheetId: id }) });
  const after = await sheetsLeft(ctx.ownerId);
  ctx.emit({ type: "budget", left: Math.max(0, after.allowed - after.used), redrawsLeft: Math.max(0, MAX_REDRAWS - st.redraws), turnsLeft: Math.max(0, MAX_TURNS - st.turns) });
  return null;
}

type ToolResult = string;

async function runTool(ctx: TurnCtx, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  const st = ctx.chat.state;
  switch (name) {
    case "plan_sheet": {
      const toIdea = (v: unknown): Idea => {
        const o = (v ?? {}) as { text?: unknown; with?: unknown };
        const w = Array.isArray(o.with) ? o.with.map(Number).filter((j) => j >= 1 && j < st.photos.length && st.photos[j].kind !== "main") : [];
        return { text: clean(o.text, 160), with: Array.from(new Set(w)).slice(0, 3) };
      };
      const ideas = (Array.isArray(args.ideas) ? args.ideas : []).map(toIdea).filter((i) => i.text).slice(0, 11);
      if (ideas.length < 8) return "ERROR: give exactly 11 ideas.";
      const decor = (Array.isArray(args.decor) ? args.decor : []).map((d) => clean(d, 80)).filter(Boolean);
      const plan: Plan = {
        title: args.title === null ? null : clean(args.title, 24) || null,
        name: clean(args.name, 30) || "My style",
        vibe: clean(args.vibe, 400),
        outfit: clean(args.outfit, 300),
        partyTheme: PARTY_THEMES.some((t) => t.id === args.party_theme) ? String(args.party_theme) : "classic",
        decor: [decor[0] ?? "a glossy pink star with little sparkles", decor[1] ?? "a shiny purple heart with a sparkle"],
        hero: toIdea(args.hero),
        ideas,
      };
      if (!plan.hero.text) return "ERROR: hero idea missing.";
      const all = [plan.vibe, plan.outfit, plan.name, ...plan.decor, plan.hero.text, ...plan.ideas.map((i) => i.text)].join(" | ");
      const named = nameIn(all);
      if (named) return `ERROR: the plan names "${named}". Rewrite it as an original look-alike described only by look (colors, costume, emblem shapes, props), with no names, and call plan_sheet again. Tell them it'll be our own version.`;
      if (!(await moderatePrompt(all)).allowed) return "ERROR: the plan isn't sticker-friendly. Make it family-friendly and try again.";
      st.plan = plan;
      st.planV += 1;
      st.styleId = null;
      return `Plan v${st.planV} saved. Now call draw_preview.`;
    }

    case "draw_preview": {
      const p = st.plan;
      if (!p) return "ERROR: call plan_sheet first.";
      if (st.preview?.v === st.planV) return "The preview for this plan is already shown.";
      if (st.previews >= MAX_PREVIEWS) return "LIMIT: no previews left in this chat. Offer to make the sheet now.";
      ctx.emit({ type: "status", text: "Drawing your main sticker…" });
      const source = await studioSource(ctx.orderId, st.photos[0].url);
      if (!source) return "ERROR: couldn't read the main photo.";
      const prompt = planLook(p) + ` The main sticker: ${p.hero.text}.` + crowd(st.people);
      try {
        const url = await drawWithRefs(source, refsOf(ctx, p.hero.with), prompt);
        st.preview = { url, v: st.planV };
        st.previews += 1;
        ctx.emit({ type: "message", message: msg({ role: "assistant", image: url }) });
        return "Preview drawn and shown to them.";
      } catch (e) {
        console.error("[design] preview", e);
        return /safety|moderat|refus|policy/i.test(e instanceof Error ? e.message : "") ? "ERROR: the image model refused this one. Soften the idea (no names, nothing scary) and re-plan." : "ERROR: drawing failed, try draw_preview once more.";
      }
    }

    case "draw_sheet": {
      const p = st.plan;
      if (!p) return "ERROR: call plan_sheet first.";
      const left = await sheetsLeft(ctx.ownerId);
      if (left.used >= 1 && !ctx.hasContact) {
        ctx.emit({ type: "message", message: msg({ role: "assistant", text: "Add your email so your stickers are saved, then I'll make the sheet.", action: "account" }) });
        return "NEED_ACCOUNT: they must add their email first (a button is shown). Tell them in a few words and stop.";
      }
      if (left.used >= left.allowed) {
        ctx.emit({ type: "message", message: msg({ role: "assistant", text: "You've used your free sheets. Order one to unlock 5 more!", action: "limit" }) });
        return "LIMIT: out of free sheets (a button to order is shown). Tell them kindly and stop.";
      }
      ctx.emit({ type: "status", text: "Starting your sheet…" });
      // the plan becomes a saved style (reusable later from their style row)
      const style = await saveStyle(ctx.ownerId, { name: p.name, theme: p.vibe, outfit: p.outfit, partyTheme: p.partyTheme, decor: p.decor, poses: p.ideas.map((i) => i.text) });
      st.styleId = style.id;
      const ideas = p.ideas.map((i) => i.text + SUFFIX);
      while (ideas.length < 11) ideas.push(ideas[ideas.length % Math.max(1, p.ideas.length)] ?? "big happy wave" + SUFFIX);
      const id = await reserveSheet({ guestId: ctx.ownerId, orderId: ctx.orderId, look: `style:${style.id}`, label: p.name, photoUrl: st.photos[0].url, people: st.people, ideas });
      if (id === null) return "LIMIT: out of free sheets.";
      await setSheetExtras(id, { theme: p.partyTheme, decor: p.decor, title: p.title, styleId: style.id });
      const extras = st.photos.slice(1).map((ph) => ({ url: ph.url, who: ph.who }));
      if (extras.length) await setSheetRefs(id, { photos: extras, per: [p.hero.with, ...p.ideas.map((i) => i.with)] });
      void Promise.all([warmDecor(p.decor, p.partyTheme), p.title ? warmTitle(p.title, p.partyTheme) : null]).catch(() => {});
      try {
        let hero = st.preview?.v === st.planV ? st.preview.url : null;
        if (!hero) {
          ctx.emit({ type: "status", text: "Drawing your main sticker…" });
          const source = (await studioSource(ctx.orderId, st.photos[0].url))!;
          hero = await drawWithRefs(source, refsOf(ctx, p.hero.with), planLook(p) + ` The main sticker: ${p.hero.text}.` + crowd(st.people));
        }
        await setSheetHero(id, hero);
        await setStylePreview(style.id, hero).catch(() => {});
        const outfit = await Promise.race([describeOutfit(hero), new Promise<null>((r) => setTimeout(() => r(null), 8000))]);
        if (outfit) await setSheetExtras(id, { outfit }).catch(() => {});
      } catch (e) {
        console.error("[design] sheet hero", e);
        const { dropSheet } = await import("@/lib/studio");
        await dropSheet(id).catch(() => {});
        return "ERROR: couldn't draw the main sticker (it didn't count). Try draw_sheet again.";
      }
      // made from a chat on one of their sheets: it's a new version of that sheet
      if (st.baseSheetId) await joinVersions(id, st.baseSheetId, "Redesigned in the chat").catch(() => {});
      st.sheetId = id;
      const sheet = await homeSheet(id);
      if (sheet) ctx.emit({ type: "sheet", sheet });
      ctx.emit({ type: "message", message: msg({ role: "assistant", sheetId: id }) });
      const after = await sheetsLeft(ctx.ownerId);
      ctx.emit({ type: "budget", left: Math.max(0, after.allowed - after.used), redrawsLeft: Math.max(0, MAX_REDRAWS - st.redraws), turnsLeft: Math.max(0, MAX_TURNS - st.turns) });
      return `Sheet #${id} started; its 12 stickers appear on their screen over the next minute. Free sheets left: ${Math.max(0, after.allowed - after.used)}.`;
    }

    case "redraw_sticker": {
      if (!st.sheetId) return "ERROR: there's no sheet yet. Use plan_sheet/draw_preview to change the plan instead.";
      if (st.redraws >= MAX_REDRAWS) return "LIMIT: no sticker redraws left for this sheet. Offer to order it or start a new sheet.";
      const n = Math.floor(Number(args.number));
      const o = (args.idea ?? {}) as { text?: unknown; with?: unknown };
      const text = clean(o.text, 160);
      if (!(n >= 1 && n <= 12) || !text) return "ERROR: give a sticker number 1-12 and an idea.";
      const nv = await ensureVersion(ctx);
      if (nv) return nv;
      const named = nameIn(text);
      if (named) return `ERROR: the idea names "${named}". Describe an original look-alike instead and call redraw_sticker again.`;
      if (!(await moderatePrompt(text)).allowed) return "ERROR: not sticker-friendly, pick another idea.";
      const w = Array.isArray(o.with) ? o.with.map(Number).filter((j) => j >= 1 && j < st.photos.length) : [];
      const sheet = await sheetById(st.sheetId);
      if (!sheet?.hero) return "ERROR: the sheet isn't ready yet.";
      // extra photos added after the sheet was made: keep them on the sheet too
      if (w.length) {
        const extras = st.photos.slice(1).map((ph) => ({ url: ph.url, who: ph.who }));
        const { sheetRefs } = await import("@/lib/design-chat");
        const cur = (await sheetRefs(st.sheetId)) ?? { photos: [], per: [] };
        await setSheetRefs(st.sheetId, { photos: extras, per: cur.per });
      }
      st.redraws += 1;
      if (st.plan) {
        if (n === 1) st.plan.hero = { text, with: w };
        else if (st.plan.ideas[n - 2]) st.plan.ideas[n - 2] = { text, with: w };
      }
      if (n === 1) {
        ctx.emit({ type: "status", text: "Redrawing your main sticker…" });
        const look = await sheetLook(sheet.look);
        const source = (await studioSource(ctx.orderId, sheet.photoUrl))!;
        try {
          const hero = await drawWithRefs(source, refsOf(ctx, w), look + ` The main sticker: ${text}.` + crowd(sheet.people));
          await setSheetHero(st.sheetId, hero);
          await unfinishSheet(st.sheetId);
        } catch {
          return "ERROR: couldn't redraw that one, try a different idea.";
        }
      } else {
        await resetSticker(st.sheetId, n - 1, text + SUFFIX, w);
      }
      ctx.emit({ type: "fill", sheetId: st.sheetId });
      return `Sticker ${n} is being redrawn on their sheet (they'll see it update in a moment).`;
    }

    case "set_title": {
      const t = clean(args.title, 24).replace(/[^\p{L}\p{N} '&.!-]/gu, "");
      if (st.plan) st.plan.title = t || null;
      if (!st.sheetId) return `Title set to "${t || "(none)"}" on the plan.`;
      const nv = await ensureVersion(ctx);
      if (nv) return nv;
      await setSheetExtras(st.sheetId, { title: t || null });
      await unfinishSheet(st.sheetId);
      const x = await sheetExtras(st.sheetId);
      if (t) void warmTitle(t, x.theme ?? "classic").catch(() => {});
      ctx.emit({ type: "fill", sheetId: st.sheetId, title: t || null });
      return `Title changed to "${t || "(none)"}"; the sheet is being laid out again.`;
    }

    case "set_main_photo": {
      const j = Math.floor(Number(args.photo));
      if (!(j >= 1 && j < st.photos.length) || st.photos[j].kind === "pet") return "ERROR: no such photo of a person.";
      const [main] = st.photos.splice(j, 1);
      st.photos.unshift({ ...main, kind: "main" });
      st.photos[1] = { ...st.photos[1], kind: "person" };
      st.preview = null;
      return "Main photo changed. The preview needs redrawing (draw_preview).";
    }
  }
  return "ERROR: unknown tool.";
}

/** The look prompt for an existing sheet (a preset, a saved style). */
export async function sheetLook(look: string): Promise<string> {
  const preset = styleById(look);
  if (preset) return preset.prompt;
  const m = look.match(/^style:(\d+)$/);
  const custom = m ? await styleByIdAny(Number(m[1])) : null;
  return custom ? customLook(custom) : styleById("default")!.prompt;
}

/** Keep the model history short and valid (start at a user message, no orphan tool results). */
function trimLlm(llm: LlmMessage[]): LlmMessage[] {
  let out = llm.slice(-36);
  while (out.length && out[0].role !== "user") out = out.slice(1);
  return out;
}

/**
 * One turn: their message in, the agent's tool calls run (streaming pictures and the sheet to the
 * page), its reply out. Mutates ctx.chat (ui, llm, state); the caller saves it.
 */
export async function runTurn(ctx: TurnCtx, userText: string): Promise<void> {
  const chat = ctx.chat;
  chat.state.turns += 1;
  chat.llm = trimLlm([...chat.llm, { role: "user", content: userText }]);
  let replied = false;
  // decisive: a vague go-ahead, or a second message with nothing drawn yet, goes straight to drawing
  const vague = /\b(surprise me|you (pick|choose|decide)|anything|whatever|random|idk|i don'?t know|up to you|your call|dealer'?s choice|something else|just (do|make) (it|one)|go for it|any (one|kind|type))\b/i.test(userText);
  const forceDraw = !chat.state.preview && (vague || (chat.state.asked ?? 0) >= 1);
  for (let step = 0; step < 7 && !replied; step++) {
    const s = chat.state;
    const forced: OpenAI.Chat.Completions.ChatCompletionToolChoiceOption | null =
      forceDraw && step < 3 && !s.preview ? { type: "function", function: { name: s.plan && s.planV ? "draw_preview" : "plan_sheet" } } : null;
    let res: OpenAI.Chat.Completions.ChatCompletion | null = null;
    let lastErr: unknown = null;
    for (const model of MODELS) {
      try {
        res = await openai.chat.completions.create({
          model,
          temperature: 0.8,
          messages: [{ role: "system", content: system(ctx) }, ...(chat.llm as unknown as OpenAI.Chat.Completions.ChatCompletionMessageParam[])],
          tools: TOOLS,
          tool_choice: step === 6 ? { type: "function", function: { name: "reply" } } : forced ?? "required",
          parallel_tool_calls: false,
        });
        break;
      } catch (e) {
        lastErr = e;
        console.warn(`[design] ${model} failed:`, e instanceof Error ? e.message : e);
      }
    }
    if (!res) throw lastErr instanceof Error ? lastErr : new Error("The art director is busy");
    const m = res.choices[0]?.message;
    if (!m) break;
    const calls = (m.tool_calls ?? []).filter((c) => c.type === "function");
    if (!calls.length) {
      const text = clean(m.content, 600) || "Got it!";
      chat.llm.push({ role: "assistant", content: text });
      const out = msg({ role: "assistant", text });
      chat.ui.push(out);
      ctx.emit({ type: "message", message: out });
      replied = true;
      break;
    }
    chat.llm.push({ role: "assistant", content: m.content ?? null, tool_calls: calls.map((c) => ({ id: c.id, type: "function", function: { name: c.function.name, arguments: c.function.arguments } })) });
    for (const c of calls) {
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(c.function.arguments || "{}");
      } catch {}
      if (c.function.name === "reply") {
        const text = clean(args.text, 600) || "Here you go!";
        const chips = (Array.isArray(args.chips) ? args.chips : []).map((x) => clean(x, 40)).filter(Boolean).slice(0, 4);
        const out = msg({ role: "assistant", text, chips });
        chat.ui.push(out);
        ctx.emit({ type: "message", message: out });
        chat.llm.push({ role: "tool", tool_call_id: c.id, content: "sent" });
        replied = true;
        continue;
      }
      // pictures and sheet cards the tools emit are part of the conversation too
      const emit0 = ctx.emit;
      ctx.emit = (e) => {
        if (e.type === "message") chat.ui.push(e.message);
        emit0(e);
      };
      let result: string;
      try {
        result = await runTool(ctx, c.function.name, args);
      } catch (e) {
        console.error("[design] tool", c.function.name, e);
        result = "ERROR: something went wrong, try once more or move on.";
      } finally {
        ctx.emit = emit0;
      }
      chat.llm.push({ role: "tool", tool_call_id: c.id, content: result });
    }
  }
  // a reply with nothing drawn yet was a question: only one of those before we draw
  if (!chat.state.preview) chat.state.asked = (chat.state.asked ?? 0) + 1;
  if (!replied) {
    const out = msg({ role: "assistant", text: "Take a look! What should we change?", chips: ["Make the sheet!", "Change something"] });
    chat.ui.push(out);
    ctx.emit({ type: "message", message: out });
  }
}
