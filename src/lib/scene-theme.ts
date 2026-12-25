import OpenAI from "openai";
import sharp from "sharp";
import { loadImageBuffer } from "@/lib/sheet-render";
import { sceneTheme, themeText, type PartyTheme } from "@/lib/party-themes";
import { moderatePrompt, nameIn } from "@/lib/moderation";

/**
 * A sheet that fits its photo: the art director looks at the PLACE, clothes, objects and activity in
 * the picture (a sushi counter, a ski slope, a birthday) and picks the trim, lettering, corner
 * stickers and 11 poses. Also turns words into a theme ("make it Japanese themed") for edits.
 */

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY ?? "" });
const MODEL = process.env.SCENE_MODEL || "gpt-4.1";

export interface SceneConcept { theme: PartyTheme; /** theme as stored on the sheet */ stored: string; decor: [string, string]; poses: string[] }

/** a plain photo gets one of these moods, so everyday selfies don't all look alike */
const MOODS = [
  "sunny citrus: tangerine, lemon and leaf green", "retro arcade: teal, coral and navy", "garden picnic: leaf green, strawberry red and cream",
  "beach day: aqua, sand and coral", "corner cafe: espresso brown, cream and terracotta", "night sky: deep navy, gold and soft blue",
  "candy shop: bubblegum pink, mint and red", "road trip: burnt orange, teal and cream", "record store: mustard, brick red and charcoal",
  "rainy-day cozy: slate blue, butter yellow and cream",
];

const system = (from: "photo" | "words", poses: boolean) => `You are the star art director at MeSticker. You design printed sheets of 12 cartoon stickers that make people scream "that's SO us!". ${from === "photo" ? "Design one for everyone in this photo: look at WHERE they are, what they wear, hold and are doing, and the occasion. Be a detective about the setting: name the most specific place or moment the OBJECTS and clothes point to (a chef's jacket + chopsticks + a wooden counter = a sushi bar; matching team jerseys = game day; tuxedo + corsage = a wedding), then commit to it 100%." : "The guest told you the theme they want in words. Commit to it 100%."}
${from === "photo" ? `Base the theme ONLY on the place, decor, objects, food, clothing, activity and event you can see. NEVER base it on anyone's ethnicity, nationality, skin, face, hair, age, gender or body, and never guess from how someone looks. If nothing suggests a real setting (a plain selfie, a car, a wall, someone just smiling), don't invent a bland one like "evening glow": use this mood instead and make it playful: MOOD.
` : ""}Never name a brand, restaurant, team, franchise, character, celebrity or trademark. Family-friendly and kind: no alcohol, smoking or drugs if anyone could be under 21, no weapons (a chef's knife with food is fine), nothing that mocks a culture.
Reply with compact JSON only, in this order:
{"setting":"the specific place and moment, under 12 words","name":"2-3 word theme name","outer":"#hex","inner":"#hex","light":"#hex","dot":"#hex","tag_fill":"#hex","tag_rim":"#hex","tag_text":"#hex","logo":"...","palette":"...","decor":["...","..."]${poses ? `,"poses":["...", 11 in total]` : ""}}
- Colours: the bold signature colours people instantly connect with that setting, NOT the colours of the walls or the lighting in the photo (sushi bar: lacquer red, ink black, gold; beach: aqua, coral, sand; ski lodge: ice blue, pine, red). outer = the thick trim, saturated and medium-dark; inner = a thin accent line that pops on it; light = a pale tint; dot = small high-contrast dots on the trim. Avoid brown, beige, grey and purple trims unless the setting demands them.
- tag_*: a small pill label, easy to read.
- logo: how a name would be lettered (under 25 words): letter style, colours and one small ornament from the setting. Describe the style only; never include words to write. Real Latin letters, bold and easy to read.
- palette: 3-4 colours in words.
- decor: the 2 most iconic, cute objects of the setting (sushi bar: a smiling salmon nigiri, a red paper lantern), different from each other, under 9 words each, no text on them, no people.${poses ? `
- poses: exactly 11, each under 16 words, one funny frozen moment everyone in the photo does TOGETHER, readable in a 1-inch sticker. At least 7 use a REAL, visible, often giant prop or action from the setting, a different one each time (sushi bar: hugging a giant salmon nigiri; slurping one enormous bowl of ramen, noodles flying; a chopstick duel over the last shrimp; chef slicing a huge tuna while the others cheer). The other 3-4 are big personality: crying laughing, dramatic gasp, too cool in sunglasses, wild happy dance, each with a small touch of the setting. If someone has a special role or uniform, let them star in 2-3 while the others react.
  Never write: anything imaginary, invisible or pretend; plain smiling, standing, waving, nodding, looking or gazing; close-ups; what anyone looks like. If there is only one person, write every pose for one person alone.` : ""}`;

const isStr = (x: unknown): x is string => typeof x === "string" && !!x.trim();

async function design(from: "photo" | "words", input: string, opts: { poses: boolean; model?: string }): Promise<SceneConcept | null> {
  const r = await openai.chat.completions.create({
    model: opts.model || MODEL,
    max_tokens: opts.poses ? 900 : 400,
    temperature: 0.9,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: system(from, opts.poses).replace("MOOD", MOODS[Math.floor(Math.random() * MOODS.length)]) },
      { role: "user", content: from === "photo" ? [{ type: "image_url", image_url: { url: input, detail: "high" } }] : `The theme they want: ${input.slice(0, 400)}` },
    ],
  });
  const j = JSON.parse(r.choices[0]?.message?.content ?? "{}") as Record<string, unknown>;
  const decor = Array.isArray(j.decor) ? j.decor.filter(isStr).map((d) => d.trim().slice(0, 90)) : [];
  const poses = Array.isArray(j.poses) ? j.poses.filter(isStr).map((p) => p.trim().replace(/[.\s]+$/, "").slice(0, 160)).filter((p) => !nameIn(p) && !/\b(invisible|imaginary|pretend(ing|s)?)\b/i.test(p)).slice(0, 11) : [];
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

/** The picture as the art director sees it: without the black bars of a screenshot, 768 px. */
async function lookAt(photo: string): Promise<string> {
  const buf = await loadImageBuffer(photo);
  const cut = await sharp(buf).rotate().trim({ background: "#000000", threshold: 24 }).toBuffer().catch(() => buf);
  const jpg = await sharp(cut).resize(768, 768, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  return `data:image/jpeg;base64,${jpg.toString("base64")}`;
}

/** The sheet concept for a photo (data URL or link), or null (then the style's own trim and poses are used). */
export async function conceptFromPhoto(photo: string, model?: string): Promise<SceneConcept | null> {
  try {
    const c = await design("photo", await lookAt(photo), { poses: true, model });
    return c && c.poses.length >= 8 ? c : null;
  } catch (e) {
    console.error("[scene-theme] photo", e instanceof Error ? e.message : e);
    return null;
  }
}

/** A theme asked for in words; `poses` also plans 11 new stickers. */
export async function conceptFromWords(words: string, poses: boolean, people = 1): Promise<SceneConcept | null> {
  try {
    return await design("words", `${words}${poses ? ` (${people === 1 ? "one person" : `${people} people`} on the sheet)` : ""}`, { poses });
  } catch (e) {
    console.error("[scene-theme] words", e instanceof Error ? e.message : e);
    return null;
  }
}
