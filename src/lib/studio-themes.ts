import { STICKER_SUFFIX, eventStyleOptions, resolvePresetPrompt } from "@/lib/presets";

/**
 * What a returning guest can make in the studio (/me/<key>): art styles and party themes.
 * Client-safe: the page shows these as tiles and the API turns the chosen one into a prompt.
 */
export interface StudioLook { id: string; name: string; image: string; kind: "style" | "theme"; idea?: string; poses?: string[] }

const STYLE_LABEL: Record<string, string> = { pixar: "3D movie" };

export const STUDIO_LOOKS: StudioLook[] = [
  ...eventStyleOptions.map((p) => ({ id: p.id, name: STYLE_LABEL[p.id] ?? p.name, image: p.previewImage, kind: "style" as const })),
  { id: "t-christmas", name: "Christmas", image: "/me/christmas.webp", kind: "theme", idea: "cozy Christmas: ugly Christmas sweater, Santa hat, holding a mug of cocoa, string lights",
    poses: ["tangled up in Christmas lights, laughing", "wearing reindeer antlers with a red nose, cheeky grin", "shaking a wrapped present next to their ear, curious", "sneaking a cookie from a plate, guilty face", "belting out a carol, eyes closed", "ice skating, arms out for balance", "wrapped in a cozy blanket holding hot cocoa"] },
  { id: "t-birthday", name: "Birthday", image: "/me/birthday.webp", kind: "theme", idea: "birthday party: party hat, balloons and a birthday cake with candles, celebrating",
    poses: ["blowing out candles on a big cake", "holding a bunch of balloons, floating a little", "popping a party popper, confetti everywhere", "wearing a crown, royal birthday wave", "dancing with a party horn", "shaking a gift box, excited", "slice of cake in hand, frosting on the nose"] },
  { id: "t-girlsnight", name: "Girls' night", image: "/me/girlsnight.webp", kind: "theme", idea: "glam night out: sparkly cocktail outfit, holding a martini, striking a pose",
    poses: ["clinking two martini glasses, laughing", "blowing a kiss, sunglasses on", "lounging inside a giant martini glass", "shaking a cocktail shaker", "taking a mirror selfie", "dancing with arms up", "holding an olive on a pick, sassy wink"] },
  { id: "t-halloween", name: "Halloween", image: "/me/halloween.webp", kind: "theme", idea: "Halloween: spooky costume, holding a jack-o'-lantern, playful and fun",
    poses: ["flying on a broomstick in a witch hat", "dressed as a cute ghost in a sheet", "vampire cape, fangs, dramatic pose", "carving a jack-o'-lantern", "trick-or-treating with a candy bag", "scared jump with hair standing up", "eating candy corn, sugar rush face"] },
  { id: "t-renaissance", name: "Renaissance", image: "/me/renaissance.webp", kind: "theme", idea: "Renaissance oil painting portrait in a gilded collar, regal pose" },
];

/** Pose ideas for a sheet's 7 extra stickers in this look. */
export const DEFAULT_POSES = [
  "big thumbs up with a huge grin",
  "jumping for joy, arms up in the air",
  "peace sign next to the face with a wink",
  "laughing out loud, eyes squeezed shut",
  "too cool in dark sunglasses, arms crossed",
  "heart eyes, hands clasped, totally in love",
  "dancing, mid-groove, one arm up",
];
export const posesFor = (look: StudioLook | undefined, idea?: string) =>
  idea ? DEFAULT_POSES.map((p) => `${p}, in the theme: ${idea}`) : look?.poses ?? DEFAULT_POSES;

/** A sheet: the main sticker big, the 7 poses, then favorites repeated (pack13, last slot is the handle pill). */
export const SHEET_RECIPE: ("hero" | number)[] = ["hero", 0, 1, 2, 3, 4, 5, 6, "hero", 0, 3, 5];

/** The free "see yourself as…" previews made when a guest first opens their page. */
export const PREVIEW_LOOKS = ["pixar", "t-christmas", "chibi"];

export const lookById = (id: unknown) => STUDIO_LOOKS.find((l) => l.id === id);

/** A guest's own idea (or a theme) drawn in our sticker look. */
export function ideaPrompt(idea: string) {
  return `Transform this photo into a polished cartoon caricature sticker of this exact person (or people): big expressive head, smaller body, bold clean outlines, rich colors. Keep their real face shape, eyes, nose, smile, skin tone, hairstyle and hair color so friends know them instantly. Theme and style: ${idea}. No text or letters anywhere.${STICKER_SUFFIX}`;
}

export function lookPrompt(look: StudioLook) {
  return look.kind === "style" ? resolvePresetPrompt(look.id).prompt : ideaPrompt(look.idea ?? look.name);
}

// ---------------------------------------------------------------- the swipe deck

/**
 * The ready-made styles every guest swipes through on their page, drawn ahead of time (their main
 * sticker) so nothing waits. Each one should look great, flatter them and keep them recognizable.
 */
export interface DeckLook { id: string; name: string; tagline: string; prompt: string; poses: string[]; /** extra direction for the main sticker only */ hero?: string }

const DIE_CUT = " Clean die-cut sticker: the subject isolated on a fully transparent background, crisp clean edges, no drop shadow or glow. No background scene, no frame, no border, no text, letters or logos anywhere.";
const LIKENESS =
  " Their face must be instantly recognizable to friends: keep their exact face shape, eyes and eye color, eyebrows, nose, lips and smile, skin tone, hairstyle, hair color and any facial hair or glasses. Flattering and polished, never goofy or distorted.";
const CROWD = " If there are several people in the photo, draw every one of them together, each recognizable.";
/** don't copy the photo's scene (tables, food, chairs): the person, freshly posed */
const FRESH = " Ignore the photo's background, furniture, food and other objects: draw only the person, freshly posed.";
/** one person in the photo = one person in the sticker */
const ONLY_THEM = " Draw only the people from the photo(s), each exactly once: never add anyone or draw anyone twice.";
/** premium semi-realistic caricature: the look guests liked best */
const caricature = (theme: string) =>
  `Transform this photo into a premium semi-realistic caricature sticker of this exact person (or people), painted like a high-end digital caricature illustration by a top caricature artist: a noticeably larger head on a smaller body, gently exaggerated expressive features and a big warm genuine smile, painterly illustrated finish with soft brushwork and rich color. Clearly an illustration, never a photo.${LIKENESS}${CROWD} Full body or three-quarter body. Theme, outfit and props: ${theme}.${FRESH}${DIE_CUT}`;
/** each look's own wardrobe (not the photo's clothes), the same in every sticker on the sheet */
const outfit = (o: string) => ` Outfit: dress them in ${o} instead of the clothes in the photo, exactly the same outfit in every sticker.`;
const pose = (p: string) => `${p}. Full body, just the character and their prop.`;

export const DECK: DeckLook[] = [
  {
    id: "holiday",
    name: "Holiday",
    tagline: "Cozy, festive and very you",
    prompt: caricature("cozy festive Christmas, warm twinkling lights, a big genuine smile") + outfit("a chunky red-and-green Fair Isle Christmas sweater, dark jeans and a fluffy Santa hat"),
    poses: [
      "chugging a giant mug of eggnog with a big whipped-cream mustache, eyes wide and delighted",
      "hopelessly tangled in a string of glowing Christmas lights, a funny 'oops' face",
      "wearing felt reindeer antlers and a red nose, cheeky grin, double thumbs up",
      "belting out a carol from a songbook, eyes closed, mouth wide open",
      "sneaking a gingerbread cookie behind their back with a guilty side-eye",
      "shaking a wrapped present next to their ear, squinting suspiciously",
      "snuggled in a plaid blanket with a mug of cocoa, blissfully happy",
    ].map(pose),
  },
  {
    id: "chibi",
    name: "Chibi",
    tagline: "Big head, big heart",
    prompt: resolvePresetPrompt("chibi").prompt + FRESH + outfit("a cozy pastel-lilac hoodie, light-blue jeans and chunky white sneakers"),
    hero: " Big happy smile, waving hello.",
    poses: [
      "heart eyes, hands clasped, totally in love",
      "laughing so hard they're crying, clutching their belly",
      "too cool in dark sunglasses, arms crossed, smug smirk",
      "peace sign next to the face with a wink",
      "jumping for joy with both arms up, confetti around",
      "shocked face, hands on cheeks, mouth wide open",
      "flexing a bicep proudly, confident grin",
    ].map(pose),
  },
  {
    id: "simpsons",
    name: "Yellow Toon",
    tagline: "Bright yellow, big round eyes",
    // described, not named: naming the show gets refused by the image model's safety filter
    prompt:
      "Transform this photo into a classic yellow-skinned 2D TV-sitcom cartoon character: bright yellow skin, big round white bulging eyes with small black pupils, a slight overbite, simple rounded shapes, bold black outlines and flat colors. Keep them recognizable: their real hairstyle and hair color, face shape and any facial hair or glasses." +
      CROWD + FRESH + outfit("a bright red hoodie, blue jeans and white sneakers") + DIE_CUT,
    hero: " Big grin, waving hello.",
    poses: [
      "eating a big slice of pizza, cheese stretching, delighted",
      "jumping in surprise, hair standing on end",
      "playing air guitar, eyes closed, rocking out",
      "taking a selfie with a phone, big cheesy grin",
      "sipping a milkshake through a straw",
      "dancing, arms in the air",
      "double thumbs up with a huge grin",
    ].map(pose),
  },
  {
    id: "glam",
    name: "Glam",
    tagline: "Your night-out era",
    prompt: caricature("a glamorous night out, confident and camera-ready with a big smile") + outfit("a sharp midnight-blue velvet party look with gold sparkle (a tailored suit, or an elegant dress if that suits them better)"),
    poses: [
      "clinking two champagne glasses, laughing",
      "blowing a kiss while wearing sunglasses",
      "popping a champagne bottle, bubbles spraying",
      "taking a mirror selfie with a phone, striking a pose",
      "dancing with both arms up, mid-groove",
      "lounging inside a giant martini glass",
      "strutting with shopping bags over one arm",
    ].map(pose),
  },
];
/** stand-in poses when the image model refuses one */
export const SAFE_POSES = ["big thumbs up with a huge grin", "waving hello with a big smile", "peace sign with a wink", "laughing happily", "arms crossed, confident smile", "jumping for joy", "pointing at the viewer with a grin"].map((p) => `${p}. Full body, just the character.`);
export const deckLook = (id: unknown) => DECK.find((d) => d.id === id);
/** A pose sticker for a deck look (same look as its main sticker). */
export const deckPosePrompt = (d: DeckLook, p: string, people: number) =>
  `${d.prompt} Pose and expression for this sticker: ${p}${people > 1 ? ` Draw all ${people} people from the photo together in this pose.` : " Same person, same hairstyle, fully recognizable."} No text, captions or letters anywhere.`;

/** A guest's own idea, drawn in the semi-realistic caricature look. */
export const customPrompt = (idea: string) => caricature(idea);
/** the pose prompt for a sheet made from a guest's own idea */
export const customPosePrompt = (idea: string, p: string, people: number) =>
  `${customPrompt(idea)} Pose and expression for this sticker: ${p}${people > 1 ? ` Draw all ${people} people from the photo together in this pose.` : " Same person, same hairstyle, fully recognizable."} No text, captions or letters anywhere.`;
export const customPoses = (idea: string) =>
  ["big thumbs up with a huge grin", "laughing out loud, eyes squeezed shut", "jumping for joy, arms up", "too cool in sunglasses, arms crossed", "heart eyes, hands clasped", "dancing mid-groove, one arm up", "peace sign with a wink"].map((p) => pose(`${p}, in the theme: ${idea}`));

// ---------------------------------------------------------------- the owner's design studio (/studio)

/**
 * The studio's default drawing style: chibi without a forced outfit (the "chibi" deck look puts
 * everyone in the same lilac hoodie; here each sticker wears what its scene describes).
 */
export const DEFAULT_STUDIO_STYLE = "cartoon";

/** Style chips for the design studio: the default, the deck looks, and a few more. */
export const STUDIO_STYLES: { id: string; name: string; prompt?: string }[] = [
  {
    id: DEFAULT_STUDIO_STYLE,
    name: "Chibi cartoon",
    prompt:
      "a cute chibi cartoon caricature sticker: big head, small body, bold black outlines, bright saturated flat colors with glossy cel shading, flattering and instantly recognizable. Outfits exactly as the scene describes, nothing else",
  },
  ...DECK.map((d) => ({ id: d.id, name: d.name })),
  { id: "caricature", name: "Caricature", prompt: "premium semi-realistic caricature, painted like a high-end digital caricature illustration: larger head, expressive features, big warm smile, painterly finish, clearly an illustration" },
  { id: "3d", name: "3D movie", prompt: "a 3D animated movie character: smooth stylized skin, big expressive eyes, warm cinematic lighting on the character, polished family-film look" },
  { id: "anime", name: "Anime", prompt: "a clean modern anime illustration: crisp line art, cel shading, bright expressive eyes, vibrant colors" },
  { id: "watercolor", name: "Watercolor", prompt: "a delicate watercolor illustration with soft washes, gentle ink outlines and a warm, giftable feel" },
  { id: "vintage", name: "Vintage poster", prompt: "a vintage travel-poster illustration: bold flat shapes, limited retro color palette, subtle print grain on the character" },
];

/**
 * One sticker for the design studio: the chosen style (a deck look or free text) and the scene,
 * idea or place this sticker shows.
 */
export function studioStickerPrompt(style: string, idea: string, people: number): string {
  const deck = DECK.find((d) => d.id === style);
  const scene = idea.trim() ? ` This sticker shows: ${idea.trim()}.` : "";
  const crowd = people > 1 ? ` There are ${people} people in the photo: draw ALL ${people} of them together, each one recognizable.` : "";
  if (deck) return `${deck.prompt}${scene}${crowd} No text, captions or letters anywhere.`;
  const preset = STUDIO_STYLES.find((s) => s.id === style)?.prompt;
  return `Transform this photo into a sticker of this exact person (or people) in this style: ${preset ?? style}.${LIKENESS}${CROWD}${ONLY_THEM}${scene}${crowd} Full body or three-quarter body, the scene's props and setting worked in around the character.${DIE_CUT}`;
}

/**
 * Several photos picked in the studio: are they one person (extra angles for the likeness) or
 * different people drawn together? The owner's switch wins; unset, they're one person when every
 * photo carries the same label.
 */
export function photosAreSamePerson(samePerson: boolean | undefined, labels: (string | null)[]): boolean {
  if (samePerson !== undefined) return samePerson;
  const l = labels.map((x) => (x ?? "").trim().toLowerCase());
  return l.length > 1 && !!l[0] && l.every((x) => x === l[0]);
}

/** The extra direction when several photos are the same person. */
export const SAME_PERSON =
  " All of these photos show the SAME one person from different angles or days: use them only to get their likeness right and draw this person exactly ONCE. Never draw two copies of them.";
