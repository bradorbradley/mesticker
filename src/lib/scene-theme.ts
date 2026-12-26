import { openai } from "@/lib/ai";
import sharp from "sharp";
import { loadImageBuffer } from "@/lib/sheet-render";
import { dressTheme, pickTrim, sceneTheme, themeText, type PartyTheme, type RGB } from "@/lib/party-themes";
import { NO_PALETTE, greyish, hex, hueGap, hueOf, photoColours, type PhotoPalette } from "@/lib/photo-colors";
import { TRIMS, TRIM_GUIDE, isTrim, type Trim } from "@/lib/trims";
import { moderatePrompt, nameIn } from "@/lib/moderation";

/**
 * A sheet that fits its photo: the art director looks at the PLACE, clothes, objects and activity in
 * the picture (a sushi counter, a ski slope, a birthday) and picks the trim, lettering, corner
 * stickers and 11 poses. The trim's colours are the photo's own strong ones (photo-colors.ts, checked
 * in code), and its pattern changes from sheet to sheet. Also turns words into a theme ("make it
 * Japanese themed") for edits.
 */

const MODEL = process.env.SCENE_MODEL || "gpt-4.1";

export interface SceneConcept { theme: PartyTheme; /** theme as stored on the sheet */ stored: string; decor: [string, string]; poses: string[] }

/** a plain photo gets one of these moods, so everyday selfies don't all look alike */
const MOODS = [
  "sunny citrus: tangerine, lemon and leaf green", "retro arcade: teal, coral and navy", "garden picnic: leaf green, strawberry red and cream",
  "beach day: aqua, sand and coral", "corner cafe: espresso brown, cream and terracotta", "night sky: deep navy, gold and soft blue",
  "candy shop: bubblegum pink, mint and red", "road trip: burnt orange, teal and cream", "record store: mustard, brick red and charcoal",
  "rainy-day cozy: slate blue, butter yellow and cream",
];

const system = (from: "photo" | "words", poses: boolean, { strong: colours }: PhotoPalette) => `You are the star art director at MeSticker. You design printed sheets of 12 cartoon stickers that make people scream "that's SO us!". ${from === "photo" ? "Design one for everyone in this photo: look at WHERE they are, what they wear, hold and are doing, and the occasion. Be a detective about the setting: name the most specific place or moment the OBJECTS and clothes point to (a chef's jacket + chopsticks + a wooden counter = a sushi bar; matching team jerseys = game day; tuxedo + corsage = a wedding), then commit to it 100%." : "The guest told you the theme they want in words. Commit to it 100%."}
${from === "photo" ? `Base the theme ONLY on the place, decor, objects, food, clothing, activity and event you can see. NEVER base it on anyone's ethnicity, nationality, skin, face, hair, age, gender or body, and never guess from how someone looks. If nothing suggests a real setting (a plain selfie, a car, a wall, someone just smiling), don't invent a bland one like "evening glow": use this mood instead and make it playful: MOOD.
` : ""}Never name a brand, restaurant, team, franchise, character, celebrity or trademark. Family-friendly and kind: no alcohol, smoking or drugs if anyone could be under 21, no weapons (a chef's knife with food is fine), nothing that mocks a culture.
Reply with compact JSON only, in this order:
{"setting":"the specific place and moment, under 12 words","name":"2-3 word theme name","outer":"#hex","inner":"#hex","light":"#hex","dot":"#hex","tag_fill":"#hex","tag_rim":"#hex","tag_text":"#hex","trims":["...","...","..."],${from === "words" ? `"own_lettering":false,` : ""}"logo":"...","palette":"...","decor":["...","..."]${poses ? `,"poses":["...", 11 in total]` : ""}}
- Colours: ${from === "photo" ? `they come from THIS photo, so the sheet looks made for it. ${colours.length ? `Its strong colours, measured, biggest first: ${colours.map((c) => `${hex(c.rgb)} (${Math.max(1, Math.round(c.share * 100))}%)`).join(", ")}. outer and inner are two of these, or another colour you clearly see on clothes or things` : "outer and inner are colours you clearly see on clothes or things, however faded; only if there is nothing but black, white and beige, take them from the mood or the setting"} (clothes and things that stand out beat a plain wall). Always make them bold and saturated for print (a faded sage hoodie becomes a rich green, washed jeans a real blue); add only white, black or gold. The theme's mood never replaces them.` : "the bold signature colours people instantly connect with that setting (sushi bar: lacquer red, ink black, gold; beach: aqua, coral, sand; ski lodge: ice blue, pine, red)."} outer = the thick trim, saturated and medium-dark; inner = a thin accent line that pops on it; light = a pale tint; dot = small high-contrast dots on the trim. Avoid brown, beige, grey and purple trims unless ${from === "photo" ? "someone wears that colour" : "the setting demands them"}.
- trims: the 3 border patterns that suit it best, different in character, from: ${TRIM_GUIDE}.${from === "words" ? " If they ask for a certain pattern, give only that one." : " Don't default to dots or stars."}${from === "words" ? "\n- own_lettering: true only if they ask for a certain style of letters or font for the name." : ""}
- tag_*: a small pill label, easy to read.
- logo: how a name would be lettered (under 25 words): letter style, colours and one small ornament from the setting. Describe the style only; never include words to write. Real Latin letters, bold and easy to read.
- palette: 3-4 colours in words.
- decor: the 2 most iconic, cute objects of the setting (sushi bar: a smiling salmon nigiri, a red paper lantern), different from each other, under 9 words each, no text on them, no people.${poses ? `
- poses: exactly 11, each under 16 words, one funny frozen moment everyone in the photo does TOGETHER, readable in a 1-inch sticker. At least 7 use a REAL, visible, often giant prop or action from the setting, a different one each time (sushi bar: hugging a giant salmon nigiri; slurping one enormous bowl of ramen, noodles flying; a chopstick duel over the last shrimp; chef slicing a huge tuna while the others cheer). The other 3-4 are big personality: crying laughing, dramatic gasp, too cool in sunglasses, wild happy dance, each with a small touch of the setting. If someone has a special role or uniform, let them star in 2-3 while the others react.
  Never write: anything imaginary, invisible or pretend; plain smiling, standing, waving, nodding, looking or gazing; close-ups; what anyone looks like. If there is only one person, write every pose for one person alone.` : ""}`;

const isStr = (x: unknown): x is string => typeof x === "string" && !!x.trim();

/** Hold the trim to the photo: a colour that isn't in it becomes the closest one that is. */
function toPhoto(c: unknown, { strong: colours, has }: PhotoPalette, not?: unknown): unknown {
  const m = typeof c === "string" ? c.trim().match(/^#?([0-9a-f]{6})$/i) : null;
  if (!m || !colours.length) return c;
  const v = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) as RGB;
  if (greyish(v) && not) return c; // a black, white or grey accent is fine
  if (!greyish(v) && has(hueOf(v))) return c;
  const free = colours.filter((p) => hex(p.rgb) !== not);
  if (!free.length) return c;
  return hex((greyish(v) ? free[0] : [...free].sort((a, b) => hueGap(hueOf(a.rgb), hueOf(v)) - hueGap(hueOf(b.rgb), hueOf(v)))[0]).rgb);
}

async function design(from: "photo" | "words", input: string, opts: { poses: boolean; model?: string; colours?: PhotoPalette; avoid?: (Trim | undefined)[] }): Promise<SceneConcept | null> {
  const colours = opts.colours ?? NO_PALETTE;
  const r = await openai.chat.completions.create({
    model: opts.model || MODEL,
    max_tokens: opts.poses ? 900 : 400,
    temperature: 0.9,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: system(from, opts.poses, colours).replace("MOOD", MOODS[Math.floor(Math.random() * MOODS.length)]) },
      { role: "user", content: from === "photo" ? [{ type: "image_url", image_url: { url: input, detail: "high" } }] : `The theme they want: ${input.slice(0, 400)}` },
    ],
  });
  const j = JSON.parse(r.choices[0]?.message?.content ?? "{}") as Record<string, unknown>;
  const decor = Array.isArray(j.decor) ? j.decor.filter(isStr).map((d) => d.trim().slice(0, 90)) : [];
  const poses = Array.isArray(j.poses) ? j.poses.filter(isStr).map((p) => p.trim().replace(/[.\s]+$/, "").slice(0, 160)).filter((p) => !nameIn(p) && !/\b(invisible|imaginary|pretend(ing|s)?)\b/i.test(p)).slice(0, 11) : [];
  if (decor.length < 2) return null;
  const fits = (Array.isArray(j.trims) ? j.trims : []).map((t) => String(t).trim().toLowerCase()).filter(isTrim);
  const outer = toPhoto(j.outer, colours), inner = toPhoto(j.inner, colours, outer);
  const theme = sceneTheme({
    trim: from === "words" && fits.length ? fits[0] : pickTrim(fits.length > 1 ? fits : TRIMS, opts.avoid), lettering: j.own_lettering === true ? "own" : "logo",
    name: j.name, logo: j.logo, palette: j.palette, decor: [decor[0], decor[1]],
    frame: { outer, inner, light: j.light, dot: j.dot }, tag: { fill: j.tag_fill, rim: j.tag_rim, text: j.tag_text },
  });
  if (!theme) return null;
  const words = [theme.name, theme.logo, theme.palette, ...theme.decor].join(". ");
  if (nameIn(words) || !(await moderatePrompt(`${words}. ${poses.join(". ")}`)).allowed) return null;
  return { theme, stored: themeText(theme), decor: theme.decor, poses };
}

/** No concept in time: the style's own theme, in the photo's colours when it has strong ones, with a fresh trim. */
export async function quickTheme(id: string, photo: string | null, avoid: (Trim | undefined)[] = []): Promise<string> {
  const { strong: c } = photo ? await loadImageBuffer(photo).then((b) => photoColours(b)).catch(() => NO_PALETTE) : NO_PALETTE;
  const trim = pickTrim(TRIMS, avoid);
  if (!c.length) return dressTheme(id, { trim });
  const made = sceneTheme({ logo: "bubble letters", palette: "photo", decor: ["a", "b"], frame: { outer: c[0].rgb, inner: c[1]?.rgb ?? [255, 200, 40], light: undefined, dot: [255, 255, 255] }, tag: {} });
  return dressTheme(id, { trim, ...(made ? { frame: made.frame, tag: made.tag } : {}) });
}

/** The picture as the art director sees it: without the black bars of a screenshot, 768 px. */
async function lookAt(photo: string): Promise<string> {
  const buf = await loadImageBuffer(photo);
  const cut = await sharp(buf).rotate().trim({ background: "#000000", threshold: 24 }).toBuffer().catch(() => buf);
  const jpg = await sharp(cut).resize(768, 768, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  return `data:image/jpeg;base64,${jpg.toString("base64")}`;
}

/** The sheet concept for a photo (data URL or link), or null (then the style's own trim and poses are used). */
export async function conceptFromPhoto(photo: string, model?: string, avoid: (Trim | undefined)[] = []): Promise<SceneConcept | null> {
  try {
    const [view, colours] = await Promise.all([lookAt(photo), loadImageBuffer(photo).then((b) => photoColours(b)).catch(() => NO_PALETTE)]);
    const c = await design("photo", view, { poses: true, model, colours, avoid });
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
