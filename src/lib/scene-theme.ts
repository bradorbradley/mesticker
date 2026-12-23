import OpenAI from "openai";
import { sceneTheme, themeText, type PartyTheme } from "@/lib/party-themes";
import { moderatePrompt, nameIn } from "@/lib/moderation";

/**
 * A sheet that fits its photo: the art director looks at the PLACE, clothes, objects and activity in
 * the picture (a sushi counter, a ski slope, a birthday) and picks the trim, lettering, corner
 * stickers and 11 poses. Also turns words into a theme ("make it Japanese themed") for edits.
 */

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY ?? "" });
const MODEL = process.env.SCENE_MODEL || "gpt-4.1-mini";

export interface SceneConcept { theme: PartyTheme; /** theme as stored on the sheet */ stored: string; decor: [string, string]; poses: string[] }

/** a plain photo gets one of these moods, so everyday selfies don't all look alike */
const MOODS = [
  "sunny citrus: tangerine, lemon and leaf green", "retro arcade: teal, coral and navy", "garden picnic: leaf green, strawberry red and cream",
  "beach day: aqua, sand and coral", "corner cafe: espresso brown, cream and terracotta", "night sky: deep navy, gold and soft blue",
  "candy shop: bubblegum pink, mint and red", "road trip: burnt orange, teal and cream", "record store: mustard, brick red and charcoal",
  "rainy-day cozy: slate blue, butter yellow and cream",
];

const system = (from: "photo" | "words", poses: boolean) => `You are the art director at MeSticker. You design a printed sheet of 12 cartoon stickers of ${from === "photo" ? "everyone in this photo. Look at WHERE they are, what they wear, hold and are doing, and the occasion, then design a sheet that clearly belongs to that moment" : "the people in someone's photo. They told you the theme they want in words; design the sheet around it"}.
${from === "photo" ? `Base the theme ONLY on the place, decor, objects, food, clothing, activity and event you can see. NEVER base it on anyone's ethnicity, nationality, skin, face, hair, age, gender or body, and never guess from how someone looks. If nothing in the picture suggests a setting (a plain selfie, a car, a blank wall), use a fun neutral theme: MOOD.
` : ""}Never name a brand, restaurant, team, franchise, character, celebrity or trademark. Family-friendly and kind: no alcohol, smoking or drugs if anyone could be under 21, no weapons (a chef's knife with food is fine), no clichés that mock a culture.
Reply with compact JSON only, in this order:
{"name":"2-3 word theme name","outer":"#hex","inner":"#hex","light":"#hex","dot":"#hex","tag_fill":"#hex","tag_rim":"#hex","tag_text":"#hex","logo":"...","palette":"...","decor":["...","..."]${poses ? `,"poses":["...", 11 in total]` : ""}}
- outer: the thick printed trim, a rich medium or dark colour typical of the theme. inner: a thin accent line that pops against it. light: a pale tint. dot: small dots on the trim, high contrast. Don't default to purple.
- tag_*: a small pill label, easy to read.
- logo: how the name is lettered (under 25 words): letter style, colours, one small ornament. Real Latin letters that are easy to read.
- palette: 3-4 colours in words.
- decor: 2 different small objects from the theme, under 9 words each, no text on them, no people.${poses ? `
- poses: exactly 11, each a single funny or charming moment under 15 words, written as an action everyone in the photo does TOGETHER ("clinking tiny cups in a toast, big grins"). About 7 use props and actions from the setting (a different prop each time; big, playful, oversized props work best); about 4 are pure personality and expression (belly laughing, dramatic gasp, too-cool sunglasses, happy dance) with a small touch of the theme. If one person has a special role or uniform, let them star in 2-3 while the others react. No two alike. Don't describe what anyone looks like. If there is only one person, write every pose for one person alone.` : ""}`;

const isStr = (x: unknown): x is string => typeof x === "string" && !!x.trim();

async function design(from: "photo" | "words", input: string, opts: { poses: boolean; model?: string }): Promise<SceneConcept | null> {
  const r = await openai.chat.completions.create({
    model: opts.model || MODEL,
    max_tokens: opts.poses ? 800 : 350,
    temperature: 0.9,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: system(from, opts.poses).replace("MOOD", MOODS[Math.floor(Math.random() * MOODS.length)]) },
      { role: "user", content: from === "photo" ? [{ type: "image_url", image_url: { url: input, detail: "low" } }] : `The theme they want: ${input.slice(0, 400)}` },
    ],
  });
  const j = JSON.parse(r.choices[0]?.message?.content ?? "{}") as Record<string, unknown>;
  const decor = Array.isArray(j.decor) ? j.decor.filter(isStr).map((d) => d.trim().slice(0, 90)) : [];
  const poses = Array.isArray(j.poses) ? j.poses.filter(isStr).map((p) => p.trim().replace(/[.\s]+$/, "").slice(0, 160)).filter((p) => !nameIn(p)).slice(0, 11) : [];
  if (decor.length < 2) return null;
  const theme = sceneTheme({
    name: j.name, logo: j.logo, palette: j.palette, decor: [decor[0], decor[1]],
    frame: { outer: j.outer, inner: j.inner, light: j.light, dot: j.dot }, tag: { fill: j.tag_fill, rim: j.tag_rim, text: j.tag_text },
  });
  if (!theme) return null;
  const words = [theme.name, theme.logo, theme.palette, ...theme.decor].join(". ");
  if (nameIn(words) || !(await moderatePrompt(`${words}. ${poses.join(". ")}`)).allowed) return null;
  return { theme, stored: themeText(theme), decor: theme.decor, poses };
}

/** The sheet concept for a photo (data URL or link), or null (then the style's own trim and poses are used). */
export async function conceptFromPhoto(photo: string, model?: string): Promise<SceneConcept | null> {
  try {
    const c = await design("photo", photo, { poses: true, model });
    return c && c.poses.length >= 8 ? c : null;
  } catch (e) {
    console.error("[scene-theme] photo", e instanceof Error ? e.message : e);
    return null;
  }
}

/** A theme asked for in words; `poses` also plans 11 new stickers. */
export async function conceptFromWords(words: string, poses: boolean): Promise<SceneConcept | null> {
  try {
    return await design("words", words, { poses });
  } catch (e) {
    console.error("[scene-theme] words", e instanceof Error ? e.message : e);
    return null;
  }
}
