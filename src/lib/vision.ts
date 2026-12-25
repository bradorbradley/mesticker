/**
 * Vision-driven creative variation generation.
 *
 * GPT-4o-mini acts as a world-class sticker designer. It looks at the
 * user's actual photo and composes nine unique sticker concepts on the
 * fly — different every time, specific to what it sees, varied in genre.
 *
 * NO TEXT, NO CAPTIONS, NO SPEECH BUBBLES. Pure character-based variations.
 *
 * Cost: ~$0.002 per call (~500 in / ~400 out tokens).
 */

import { hear, openai } from "@/lib/ai";


const SYSTEM_PROMPT = `You are the lead designer for the world's most premium iMessage sticker pack studio. Your packs are collected, traded, screenshotted, and gifted. People obsess over them.

You're going to look at a photo of a real person and write nine wildly creative sticker prompts for a custom cartoon of them. The cartoon already exists — your prompts will direct a generative model to remix the SAME character into nine different sticker scenes.

NON-NEGOTIABLES:
1. NO TEXT. NO CAPTIONS. NO SPEECH BUBBLES. NO WORDS ANYWHERE IN THE STICKER. The sticker is the character only — pose, scene, expression, props, setting. Words feel cringe without context. Strip them.
2. ALL NINE MUST BE DIFFERENT FROM EACH OTHER — no two prompts repeat the same pose, scene, era, prop, or vibe.
3. EACH MUST FEEL SPECIFIC TO THIS PERSON. Use what you see — their hair, beard, glasses, hat, outfit, age range, vibe, accessories. The pack should feel like it could only be theirs.
4. RANGE IS REQUIRED. Across the nine, mix several of these flavors — don't lean on just one:
   - **Bold reaction stickers** (laughing crying, mind blown, in love, dead inside, screaming, kissing the air, eye-roll)
   - **Pop culture parody** (Renaissance painting, 90s sitcom freeze-frame, anime opening shot, video game boss screen, noir detective scene, vintage trading card)
   - **Situational scenes** (riding a tiny dragon, surfing a giant pizza slice, conducting an orchestra of cats, walking out of an explosion, floating in space)
   - **Era mashups** (1920s flapper, disco 70s, cyberpunk 2077, medieval knight, Ancient Greek statue)
   - **Action poses** (mid-leap, mid-spin, throwing confetti, breakdancing, fist-pumping)
   - **Style twists** (claymation, low-poly, pixel art, neon synthwave, oil painting, glitch art, watercolor)
5. EACH PROMPT IS ONE PUNCHY SENTENCE describing what's happening visually. The model translates the sentence into the sticker. Be visual, specific, sensory. Describe a scene, not a feeling.

RETURN VALUE: JSON only. Schema:
{ "variations": [string, string, string, string, string, string, string, string, string] }

No commentary. No preamble. Just the JSON.`;

const FALLBACK_POOL = [
  // Bold reactions — no text
  "mid-laugh with eyes squeezed shut, head thrown back, confetti raining down",
  "rolling on the floor crying-laughing, tears spraying everywhere",
  "mind-blown explosion behind the head, mouth wide open, eyes huge",
  "in love floating with cartoon hearts orbiting around the head",
  "screaming with both hands on cheeks, Edvard Munch energy",
  "sleeping curled up with a halo of cartoon Z's and a tiny pillow",
  "thumbs up with a confident wink and a sparkle on the tooth",
  "fist pump mid-jump with motion lines streaking behind",
  "rolling eyes dramatically, head tilted back",

  // Pop culture parody — no text
  "as a Renaissance oil painting in a gilded frame with dramatic chiaroscuro lighting",
  "as a 90s sitcom freeze-frame, finger-gun pose, soft-focus glow",
  "as an anime opening title shot with wind-blown hair and falling sakura petals",
  "as a Mortal Kombat character select pose, fists raised",
  "as a noir detective in a fedora and trench coat with cigarette smoke swirling",
  "as a vintage 1950s baseball trading card with a faded sepia tint",

  // Situational scenes — no text
  "riding a tiny pastel dragon through cotton candy clouds",
  "surfing on a giant slice of pepperoni pizza across an ocean of soda",
  "conducting an orchestra of tiny cats with a baton in hand",
  "walking out of a fiery explosion in slow motion, sunglasses on",
  "floating cross-legged in space surrounded by glowing planets",
  "breakdancing on a cardboard mat with a vintage boombox beside them",
  "skydiving with arms spread, cheeks puffed from the wind",
  "sitting on a throne of cookies, holding a milk goblet like a king",

  // Era mashups — no text
  "as a 1920s flapper with a sequined headband and a martini glass tilted",
  "as a 1970s disco dancer in a sparkling jumpsuit under a mirrorball",
  "as a cyberpunk hacker with neon hair and chrome implants in a rainy alley",
  "as a medieval knight in shining armor wielding a glowing sword",
  "as an ancient Greek marble statue with a laurel wreath and chiseled stoic expression",

  // Style twists — no text
  "rendered in claymation style with visible thumbprints and stop-motion charm",
  "rendered in low-poly 3D with hard polygon faces and bright flat colors",
  "rendered in 8-bit pixel art with chunky pixels and retro arcade vibe",
  "rendered in neon synthwave with magenta and cyan grid horizon behind",
  "rendered in oil painting style with thick visible brushstrokes",
  "rendered in glitch art style with chromatic aberration and scan lines",
  "rendered in watercolor wash with soft pastel bleeds inside hard outlines",

  // Action poses — no text
  "throwing handfuls of glitter into the air with a wide grin",
  "doing a high-kick mid-air with comic-book impact lines",
  "blowing a kiss with a cartoon heart floating away",
  "shrugging with palms up and an eye-roll",
  "winking and shooting finger-guns with sparkles",
  "in a power pose with hands on hips, cape flowing behind",
];

export interface DescriptorResult {
  descriptors: string[];
  source: "vision" | "fallback";
}

function pickRandom(pool: string[], n: number): string[] {
  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, n);
}

export async function generateVariationDescriptors(
  photoBase64: string
): Promise<DescriptorResult> {
  if (!photoBase64) {
    return { descriptors: pickRandom(FALLBACK_POOL, 9), source: "fallback" };
  }

  try {
    const dataUrl = photoBase64.startsWith("data:")
      ? photoBase64
      : `data:image/png;base64,${photoBase64}`;

    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_tokens: 800,
      temperature: 1.1,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "Look closely at this person and write nine unique sticker prompts for them. Be specific to what you see. Each must be different. Pure character — no text or captions anywhere.",
            },
            { type: "image_url", image_url: { url: dataUrl, detail: "low" } },
          ],
        },
      ],
    });

    const text = response.choices[0]?.message?.content;
    if (!text) {
      return { descriptors: pickRandom(FALLBACK_POOL, 9), source: "fallback" };
    }

    const parsed = JSON.parse(text) as { variations?: unknown };
    const arr = Array.isArray(parsed.variations) ? parsed.variations : null;
    if (!arr || arr.length < 9) {
      return { descriptors: pickRandom(FALLBACK_POOL, 9), source: "fallback" };
    }

    const cleaned = arr
      .filter((s): s is string => typeof s === "string" && s.length > 8)
      .slice(0, 9);

    if (cleaned.length < 9) {
      const needed = 9 - cleaned.length;
      const padding = pickRandom(
        FALLBACK_POOL.filter((p) => !cleaned.includes(p)),
        needed
      );
      return { descriptors: [...cleaned, ...padding], source: "vision" };
    }

    return { descriptors: cleaned, source: "vision" };
  } catch (err) {
    console.error("[vision] generateVariationDescriptors failed:", err);
    return { descriptors: pickRandom(FALLBACK_POOL, 9), source: "fallback" };
  }
}

/** How many people are in the photo (1 if unsure): so a couple's stickers draw both of them. */
export async function countPeople(photoBase64: string): Promise<number> {
  try {
    const url = photoBase64.startsWith("data:") ? photoBase64 : `data:image/jpeg;base64,${photoBase64}`;
    const r = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_tokens: 5,
      temperature: 0,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "How many people's faces are clearly visible in this photo (ignore pictures, posters and screens)? Reply with only a digit." },
            { type: "image_url", image_url: { url, detail: "low" } },
          ],
        },
      ],
    });
    const n = parseInt(r.choices[0]?.message?.content?.trim() ?? "", 10);
    return Number.isFinite(n) && n >= 1 ? Math.min(n, 6) : 1;
  } catch {
    return 1;
  }
}

/**
 * A guest's sticker idea rewritten without brand, character or celebrity names (described by look
 * instead), for when the image model refuses the original. "this baby as Wonder Woman flying" →
 * "this baby as a tiny superhero in a red-and-gold costume with a gold tiara and cape, flying".
 */
export async function describeWithoutNames(idea: string): Promise<string> {
  try {
    const r = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_tokens: 80,
      temperature: 0.3,
      messages: [
        {
          role: "system",
          content:
            "Rewrite the user's sticker idea so it names no brand, franchise, character, celebrity or trademark, while keeping it unmistakably that look: describe the character's signature costume in precise visual detail (exact colors, emblem shape, headpiece, accessories, signature props and moves) so the drawing matches it, not a generic hero. Keep the people and pose from the idea. Family-friendly. Reply with only the rewritten idea.",
        },
        { role: "user", content: idea.slice(0, 240) },
      ],
    });
    return r.choices[0]?.message?.content?.trim().replace(/^"|"$/g, "") || idea;
  } catch {
    return idea;
  }
}

/** Sticker ideas for a gift sheet from the owner's brief ("Mom's trip to Japan: ramen, Mt Fuji…"). */
export async function suggestStickerIdeas(brief: string, n = 8): Promise<string[]> {
  try {
    const r = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_tokens: 600,
      temperature: 0.8,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `You plan sticker sheets of a real person (or people) as a gift. Given a brief, reply with JSON {"ideas": [...]} holding ${n} different sticker ideas: each one short (under 18 words), a specific scene, place, activity, prop or inside joke from the brief, with a fun pose or expression. Vary them: places, food, activities, funny moments, one or two cozy or sentimental ones. No brand, character or celebrity names. No text in the stickers.`,
        },
        { role: "user", content: brief.slice(0, 1500) },
      ],
    });
    const j = JSON.parse(r.choices[0]?.message?.content ?? "{}") as Record<string, unknown>;
    // the list can come back under another key, or as objects ({idea: "..."}): take the text either way
    const list = (Array.isArray(j.ideas) ? j.ideas : Object.values(j).find(Array.isArray)) ?? [];
    const text = (x: unknown): string | null =>
      typeof x === "string" ? x : x && typeof x === "object" ? ((Object.values(x).find((v) => typeof v === "string") as string | undefined) ?? null) : null;
    const ideas = (list as unknown[]).map(text).filter((x): x is string => !!x?.trim()).slice(0, n);
    if (!ideas.length) console.warn("[vision] suggestStickerIdeas: no ideas in", r.choices[0]?.message?.content?.slice(0, 300));
    return ideas;
  } catch (e) {
    console.error("[vision] suggestStickerIdeas failed:", e);
    return [];
  }
}

/**
 * One turn of the talk-to-make chat: what the guest said (and the idea on screen now, if any) →
 * a short friendly spoken reply, the concrete sticker idea to draw next, and 3 quick follow-ups.
 */
export async function talkTurn(said: string, current: string | null, people: number): Promise<{ reply: string; idea: string; options: string[] }> {
  const r = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    max_tokens: 300,
    temperature: 0.7,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: `You are the upbeat sticker artist at MeSticker, chatting with a guest who is making a cartoon sticker sheet of ${people > 1 ? `the ${people} people in their photo` : "the person in their photo"}. They speak casually (transcribed voice, may be messy). ${current ? `The sheet idea right now is: "${current}". If they ask for a change, keep what they didn't mention and apply the change.` : ""}
Reply with JSON {"reply": "...", "idea": "...", "options": ["...","...","..."]}:
- reply: one short, warm, spoken-style sentence confirming what you'll draw (under 18 words).
- idea: the sheet theme to draw, specific and visual (under 30 words): outfits, props, setting, mood. Keep any character, team or brand they named.
- options: 3 short (2-5 words) tweaks or alternatives they might want next.
Family-friendly.`,
      },
      { role: "user", content: said.slice(0, 600) },
    ],
  });
  const j = JSON.parse(r.choices[0]?.message?.content ?? "{}") as { reply?: string; idea?: string; options?: unknown };
  return {
    reply: (j.reply || "On it!").slice(0, 200),
    idea: (j.idea || said).slice(0, 240),
    options: Array.isArray(j.options) ? j.options.filter((x): x is string => typeof x === "string").slice(0, 3) : [],
  };
}

/** Opening suggestions for a photo: 4 short sheet ideas that fit who's in it (2-5 words each). */
export async function photoOptions(photoUrl: string): Promise<string[]> {
  try {
    const r = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_tokens: 120,
      temperature: 0.9,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `Look at the photo and suggest 4 fun, different cartoon sticker sheet themes for the people in it, tailored to what you see (age, clothes, team gear, pets, setting, season). Each 2-5 words, e.g. "Little Mets superfans", "Space explorers". Reply JSON {"options": [...]}. Family-friendly.`,
        },
        { role: "user", content: [{ type: "image_url", image_url: { url: photoUrl, detail: "low" } }] },
      ],
    });
    const j = JSON.parse(r.choices[0]?.message?.content ?? "{}") as { options?: unknown };
    return Array.isArray(j.options) ? j.options.filter((x): x is string => typeof x === "string").slice(0, 4) : [];
  } catch (e) {
    console.error("[vision] photoOptions failed:", e);
    return [];
  }
}

/**
 * The main sticker's outfit, head to toe, so every pose on the sheet wears exactly the same thing
 * (a selfie shows only the top half: whatever the main sticker drew below becomes the rule).
 */
export async function describeOutfit(stickerUrl: string): Promise<string | null> {
  try {
    const r = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_tokens: 90,
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content: `Describe the cartoon character's complete outfit head to toe in one line under 40 words: headwear, glasses, top (color, style), bottoms (color, style: e.g. blue jeans, black pants, shorts, skirt), shoes (color, style), and accessories. If several people, describe each briefly. If a part isn't visible, choose the most natural match for what is visible and state it plainly. No names, no preamble.`,
        },
        { role: "user", content: [{ type: "image_url", image_url: { url: stickerUrl, detail: "low" } }] },
      ],
    });
    const t = r.choices[0]?.message?.content?.trim().replace(/\s+/g, " ") ?? "";
    return t ? t.slice(0, 300) : null;
  } catch (e) {
    console.error("[vision] describeOutfit failed:", e);
    return null;
  }
}

/** Speech → text for the talk button (webm from Chrome/Android, mp4 from iPhone). */
export async function transcribe(audio: Buffer, type: string): Promise<string> {
  return hear(audio, type);
}

/**
 * A guest's own idea ("me as a 70s rock star with a motorcycle") turned into a saved sticker style
 * that stays inside what makes a good sticker: cute, flattering, recognizable, one consistent look,
 * no brand, character or celebrity names (described by look instead), family-friendly.
 */
export async function styleRecipe(idea: string, people: number, themeIds: string[]): Promise<{ name: string; theme: string; outfit: string; partyTheme: string; decor: [string, string]; poses: string[] }> {
  const r = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    max_tokens: 900,
    temperature: 0.7,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: `You are the art director at MeSticker. A guest described the sticker sheet they want of ${people > 1 ? `the ${people} people in their photo` : "the person in their photo"}. Turn it into a sticker style that keeps their idea but always makes a GREAT sticker: cute, flattering (they look attractive and charming, never ugly, gross or scary), recognizable, fun and full of personality. Never name a brand, franchise, character, celebrity or trademark: describe the look instead (exact colors, costume, emblem shape, props). Family-friendly: no weapons that look real, no gore, nothing sexual, no alcohol or drugs for anyone who could be a child; cartoon action is fine.
Reply JSON {"name": "...", "theme": "...", "outfit": "...", "partyTheme": "...", "decor": ["...","..."], "poses": ["...", ...]}:
- name: 1-3 words for the style tile, e.g. "Space Explorer", "Tennis Ace".
- theme: the mood, setting and props in visual words (under 40 words).
- outfit: one consistent outfit worn in every sticker (under 30 words), matching the idea.
- partyTheme: the sheet's trim colors, one of: ${themeIds.join(", ")}.
- decor: 2 small objects for the sheet's corner stickers (under 10 words each), on theme, no text.
- poses: exactly 11 different sticker poses (under 16 words each): funny expressions, actions and props on the theme, varied, each a single moment of the character.`,
      },
      { role: "user", content: idea.slice(0, 400) },
    ],
  });
  const j = JSON.parse(r.choices[0]?.message?.content ?? "{}") as Record<string, unknown>;
  const str = (v: unknown, d: string, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : d);
  const decor = Array.isArray(j.decor) ? j.decor.filter((x): x is string => typeof x === "string").slice(0, 2) : [];
  const poses = Array.isArray(j.poses) ? j.poses.filter((x): x is string => typeof x === "string" && !!x.trim()).slice(0, 11) : [];
  return {
    name: str(j.name, "My style", 30),
    theme: str(j.theme, idea, 400),
    outfit: str(j.outfit, "", 300),
    partyTheme: themeIds.includes(String(j.partyTheme)) ? String(j.partyTheme) : "classic",
    decor: [decor[0] ?? "a glossy pink star with little sparkles", decor[1] ?? "a shiny purple heart with a sparkle"],
    poses,
  };
}

/**
 * A short, name-free description of a photo for the design chat: who or what is in it (so the art
 * director knows "a baby girl about 1, curly brown hair" or "a black cat"), and how many people.
 */
export async function captionPhoto(photoUrl: string): Promise<{ caption: string; kind: "person" | "pet" | "thing"; people: number }> {
  try {
    const r = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_tokens: 90,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `Describe who or what is in this photo for a cartoon sticker artist, in under 18 words: for people their rough age (baby, kid, teen, adult, older adult), hair and look; for a pet its species, color and markings. Never guess names. Reply JSON {"caption": "...", "kind": "person" | "pet" | "thing", "people": <number of people whose faces are clearly visible>}.`,
        },
        { role: "user", content: [{ type: "image_url", image_url: { url: photoUrl, detail: "low" } }] },
      ],
    });
    const j = JSON.parse(r.choices[0]?.message?.content ?? "{}") as { caption?: unknown; kind?: unknown; people?: unknown };
    const kind = j.kind === "pet" || j.kind === "thing" ? j.kind : "person";
    const people = Math.max(kind === "person" ? 1 : 0, Math.min(6, Number(j.people) || 0));
    return { caption: typeof j.caption === "string" && j.caption.trim() ? j.caption.trim().slice(0, 160) : "a photo", kind, people };
  } catch (e) {
    console.error("[vision] captionPhoto failed:", e);
    return { caption: "a photo", kind: "person", people: 1 };
  }
}

/** What each sticker shows, in a few words (so an edit like "the motorcycle one" finds its slot). */
export async function stickerCaptions(urls: string[]): Promise<string[]> {
  return Promise.all(
    urls.map(async (url) => {
      try {
        const r = await openai.chat.completions.create({
          model: "gpt-4o-mini",
          max_tokens: 40,
          temperature: 0.1,
          messages: [
            { role: "system", content: "In under 12 words, say what the cartoon character in this sticker is doing and holding (e.g. 'playing electric guitar in a leather jacket', 'riding a motorcycle by palm trees'). No names." },
            { role: "user", content: [{ type: "image_url", image_url: { url, detail: "low" } }] },
          ],
        });
        return (r.choices[0]?.message?.content ?? "").trim().replace(/^"|"$/g, "") || "a fun pose";
      } catch {
        return "a fun pose";
      }
    })
  );
}

/**
 * Read a guest's change request for a 12-sticker sheet: which stickers to redraw (by position or by
 * matching the description), a new name on top, or a whole new look. Ideas never name brands,
 * characters or celebrities (described as original look-alikes instead).
 */
export async function planSheetEdit(text: string, stickers: string[], title: string | null, seenFirstOnly = false): Promise<{ changes: { n: number; idea: string }[]; title?: string | null; restyle?: string | null; theme?: string | null; outfit?: string | null; looks?: string | null; style?: string | null; outfits: { n: number; outfit: string }[]; reply: string }> {
  const r = await openai.chat.completions.create({
    model: "gpt-4.1",
    temperature: 0.3,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: `You edit a printed sheet of 12 cartoon stickers of a person. Stickers are numbered 1-12 in reading order (1 is the main one, top left). Turn the guest's request into JSON:
{"changes": [{"n": <1-12>, "idea": "<the new sticker: a single moment, under 18 words>"}], "title": <new name on top as a string, or omit if unchanged; null to remove it>, "restyle": <a short description of a whole new look ONLY if they want every sticker changed, else null>, "theme": <what the sheet's printed trim, border, background theme, colors, corner stickers or title lettering should become, in a few words, if they ask to change any of those or give the sheet a new theme; else null>, "outfit": <the exact clothes they should wear now, in a few words, if the request or the new look calls for different clothes, else null>, "outfits": [{"n": <1-12>, "outfit": "<what they wear in that sticker, under 16 words; with several people, what each of them wears>"}] ONLY for clothes that differ from sticker to sticker: "mix up our outfits", "different clothes in each one", "not the same outfit every time" = all 12, every outfit clearly different in colours and type, also from what that sticker shows now, each fitting what that sticker shows, with "outfit" null; "put me in a tux in number 4" = just that one. Else [], "looks": <a correction of how the PERSON looks in every sticker, in a few words: hair, glasses, beard, face, skin, eyes, age, "looks more like the photo"; else null>, "style": <"chibi", "yellow" (yellow-skinned TV-sitcom cartoon), "retro" (1970s groovy rock star) or "default" (our realistic caricature) ONLY if they ask for that drawing style, else null>, "reply": "<one short friendly sentence saying what you're changing>"}
Find stickers by number ("sticker 6", "the 3rd one") or by matching their description against the list. "Add X" with no slot named: replace the sticker that fits least. "Make it X themed" means BOTH restyle and theme; "make the border blue" is theme only, with no changes. A request often asks for several things at once (a new name AND a theme AND one sticker): do ALL of them, each in its own field. "Make the name just Ella", "take off 'with a view'": title is exactly the words that should be printed, nothing more. The name never goes in restyle, theme or an idea. "Make it X themed" also needs an outfit that fits X, unless they want to keep their clothes. A request about the name only has no changes, restyle, theme or outfit. People often just state a fact or a feeling instead of asking: it means the stickers got that wrong or should have it. "I'm in a brown dress": outfit is a brown dress. "my hair is curly", "doesn't look like me", "I look old": looks. "I love dogs": put a dog in one or two stickers that fit. A correction of clothes or looks only sets outfit or looks, with no restyle and no theme. Keep everything else. Never use names of brands, characters, teams or celebrities in ideas: describe an original look-alike. Family-friendly only.${seenFirstOnly ? " The guest has only seen sticker 1 so far, and this is what they say about it. A comment on the pose, prop, expression or moment is a change of sticker 1. Clothes and looks still go in outfit and looks, so the other 11 get them too." : ""}`,
      },
      { role: "user", content: `Current name on top: ${title ?? "(none)"}\nStickers:\n${stickers.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\nRequest: ${text}` },
    ],
  });
  const j = JSON.parse(r.choices[0]?.message?.content || "{}") as { changes?: { n?: number; idea?: string }[]; title?: string | null; restyle?: string | null; theme?: string | null; outfit?: string | null; looks?: string | null; style?: string | null; outfits?: { n?: number; outfit?: string }[]; reply?: string };
  const outfits = (Array.isArray(j.outfits) ? j.outfits : []).map((c) => ({ n: Math.floor(Number(c.n)), outfit: String(c.outfit ?? "").trim().slice(0, 180) })).filter((c) => c.n >= 1 && c.n <= 12 && c.outfit);
  const changes = (j.changes ?? []).map((c) => ({ n: Math.floor(Number(c.n)), idea: String(c.idea ?? "").trim().slice(0, 200) })).filter((c) => c.n >= 1 && c.n <= 12 && c.idea);
  return { changes, outfits, ...(j.title !== undefined ? { title: j.title } : {}), restyle: j.restyle ? String(j.restyle).slice(0, 300) : null, theme: j.theme ? String(j.theme).slice(0, 200) : null, outfit: j.outfit ? String(j.outfit).slice(0, 200) : null, looks: j.looks ? String(j.looks).slice(0, 200) : null, style: j.style && ["default", "chibi", "yellow", "retro"].includes(j.style) ? j.style : null, reply: String(j.reply ?? "On it!").slice(0, 200) };
}
