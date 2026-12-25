/**
 * The sticker styles a guest can pick on their page (client-safe: the page shows them as tiles,
 * the API turns the picked one into prompts).
 *
 * "default" is the MeSticker look from the parties: a flattering semi-chibi, semi-realistic
 * caricature. The others are opinionated presets. A guest's own idea ("describe your own") is
 * always folded back into the default recipe, so it stays cute, flattering and recognizable.
 *
 * Every sheet is 12 stickers: the main one (hero) and 11 poses, laid out on the party sheet in
 * the style's party theme (trim, tag and title lettering).
 */

import { CUTE_LOOK } from "@/lib/cute-look";

export interface StickerStyle {
  id: string;
  name: string;
  /** tile picture (public path) */
  tile: string;
  /** party sheet theme (trim, tag, title lettering) */
  theme: string;
  /** the two little corner stickers */
  decor: [string, string];
  /** the whole look, used for every sticker on the sheet */
  prompt: string;
  /** extra direction for the main sticker */
  hero: string;
  /** the 11 other stickers */
  poses: string[];
  /** kept for sheets already made in it, but no longer offered */
  retired?: boolean;
}

const DIE_CUT =
  " Clean die-cut sticker: the subject isolated on a fully transparent background, crisp clean edges, no drop shadow or glow. No background scene, no frame, no border, no text, letters or logos anywhere.";
const LIKENESS =
  " Their face must be instantly recognizable to friends: keep their exact face shape, eyes and eye color, eyebrows, nose, lips and smile, skin tone, hairstyle, hair color and any facial hair or glasses. Always flattering: they should look their best, attractive and charming, never goofy, ugly or distorted.";
const CROWD = " If there are several people in the photo, draw every one of them together, each recognizable, each exactly once. Never add anyone.";
const FRESH = " Ignore the photo's background, furniture, food and other objects: draw only the person, freshly posed.";
const SAME_OUTFIT = " Keep the same outfit in every sticker on the sheet.";
const pose = (p: string) => `${p}. Full body, just the character and their props.`;

/** The MeSticker look: a premium semi-chibi, semi-realistic caricature. */
export const signatureLook = (theme: string, outfit = "the clothes they wear in the photo, neatened up") =>
  `Transform this photo into a premium semi-chibi caricature sticker of this exact person (or people): a big expressive head on a smaller cute body, semi-realistic face with soft painterly shading so they look like their real selves at their very best, big warm genuine smile, glossy polished cartoon finish, bold clean outline, rich bright colors. Cute and charming, clearly an illustration, never a photo.${LIKENESS}${CROWD} Theme, props and mood: ${theme}. Outfit: ${outfit}.${SAME_OUTFIT}${FRESH}${DIE_CUT}`;

const GENERAL_POSES = [
  "laughing so hard they're crying, clutching their belly",
  "too cool in dark sunglasses, arms crossed, smug little smirk",
  "heart eyes, hands clasped under the chin, totally smitten",
  "jumping for joy with both arms up, confetti bursting around them",
  "blowing a big pink bubblegum bubble, eyes crossed looking at it",
  "dramatic gasp, hands on cheeks, mouth wide open in shock",
  "flexing a bicep proudly with a confident wink",
  "dancing mid-groove, one finger pointing to the sky, disco style",
  "taking a selfie with a phone, peace sign, duck-face pout",
  "holding a giant slice of pizza, cheese stretching, delighted",
  "sleepy and cozy in a fluffy blanket, holding a huge coffee mug",
];

export const DEFAULT_STYLE_ID = "default";

export const STICKER_STYLES: StickerStyle[] = [
  {
    id: DEFAULT_STYLE_ID,
    name: "MeSticker",
    tile: "/styles/default.webp",
    theme: "classic",
    decor: ["a glossy pink star with little sparkles", "a shiny purple heart with a sparkle"],
    prompt: signatureLook("a fun, confident party mood with a big happy smile"),
    hero: " The main sticker: waving hello with their biggest, warmest smile.",
    poses: GENERAL_POSES.map(pose),
  },
  {
    // the new cute look (src/lib/bold-sheet.ts), used by the Instagram chat for now; not a tile on the page
    id: "cute",
    retired: true,
    name: "MeSticker",
    tile: "/styles/default.webp",
    theme: "classic",
    decor: ["a glossy pink star with little sparkles", "a shiny purple heart with a sparkle"],
    prompt: CUTE_LOOK,
    hero: " HEAD faces the viewer straight on, chin up. FEELING: pure joy, at full volume. FACE: eyes squeezed happily shut or sparkling, a huge open laugh. POSE: from the knees up, one arm thrown up in the air, bursting with energy. No backdrop, only a few small sparkles touching them.",
    poses: GENERAL_POSES.map(pose),
  },
  {
    id: "chibi",
    name: "Chibi",
    tile: "/styles/chibi.webp",
    theme: "hearts",
    decor: ["a shiny red heart with a gold outline", "a fluffy pink cloud with a little rainbow"],
    prompt:
      "Transform this photo into a super cute kawaii chibi sticker of this exact person (or people): huge round head, tiny body, big shiny sparkly eyes, rosy blushing cheeks, bold black outlines, bright saturated flat colors with glossy cel shading. Adorable, but keep THEIR real eye shape and color, eyebrows, nose, smile, face shape, skin tone, hairstyle, hair color and any facial hair or glasses so friends know them instantly. Outfit: the clothes they wear in the photo, made extra cute." +
      SAME_OUTFIT + CROWD + FRESH + DIE_CUT,
    hero: " The main sticker: a big happy smile and a peace sign.",
    poses: [
      "hugging a giant fluffy teddy bear, eyes closed, blissful",
      "sparkly heart eyes, hands clasped, floating little hearts",
      "crying happy anime tears, laughing",
      "eating a giant bowl of ramen with chopsticks, cheeks full",
      "sleepy, curled up on a big squishy pillow with a nightcap",
      "angry pout, puffed cheeks, tiny fists, totally harmless",
      "jumping for joy, sparkles and stars all around",
      "holding a huge ice cream cone, tongue out, about to lick it",
      "shy and blushing, peeking from behind their hands",
      "running late with toast in their mouth, little speed lines",
      "blowing a kiss with a wink, a little heart floating out",
    ].map(pose),
  },
  {
    id: "yellow",
    name: "Simpsons",
    tile: "/styles/yellow.webp",
    theme: "classic",
    decor: ["a pink frosted donut with sprinkles", "a big glazed yellow star"],
    // described, never named: naming the show gets refused by the image model
    prompt:
      "Transform this photo into a classic yellow-skinned 2D TV-sitcom cartoon character: bright yellow skin, big round white bulging eyes with small black pupils, a slight overbite, simple rounded shapes, bold black outlines and flat bright colors. Keep them recognizable: their real hairstyle and hair color, face shape and any facial hair or glasses. Outfit: the clothes they wear in the photo, in simple flat cartoon colors." +
      SAME_OUTFIT + CROWD + FRESH + DIE_CUT,
    hero: " The main sticker: a big grin, waving hello.",
    poses: [
      "eating a huge pink frosted donut with sprinkles, delighted",
      "screaming in surprise, hair standing on end",
      "playing air guitar, eyes closed, rocking out",
      "slumped on a couch holding a TV remote, eyes half closed",
      "sipping a giant milkshake through a straw",
      "skateboarding, arms out, big grin",
      "dancing, arms in the air",
      "double thumbs up with a huge cheesy grin",
      "sneaking away on tiptoes with a stolen cake, guilty face",
      "fist pump celebrating, shouting with joy",
      "napping in a hammock with a newspaper over the belly",
    ].map(pose),
  },
  {
    id: "retro",
    name: "Groovy",
    tile: "/styles/retro.webp",
    theme: "rock",
    decor: ["an electric guitar", "a yellow lightning bolt"],
    prompt: signatureLook(
      "a 1970s rock-and-roll legend: groovy, confident, total rock star energy, big smile",
      "a 1970s rock star look: a fitted leather or suede fringe jacket over a patterned shirt, flared jeans and boots, tinted aviator sunglasses pushed up on the head"
    ),
    hero: " The main sticker: rocking an electric guitar mid-strum, big grin.",
    poses: [
      "riding a chopper motorcycle, hair blowing in the wind, waving",
      "belting into a vintage microphone on a stand, eyes closed",
      "doing a power-slide on their knees with an electric guitar",
      "holding up a vinyl record, proud grin",
      "throwing the rock-on horns with both hands, tongue out",
      "dancing on a light-up disco floor, one finger to the sky",
      "on roller skates, mid-spin, arms out",
      "signing an autograph with a fat marker, cool wink",
      "playing the drums, sticks flying, wild hair",
      "lounging in a giant bean bag with headphones on, blissed out",
      "jumping off an amp stack, legs kicked out, guitar overhead",
    ].map(pose),
  },
  {
    id: "comic",
    retired: true,
    name: "Comic Hero",
    tile: "/styles/comic.webp",
    theme: "comic",
    decor: ["a comic-book POW burst shape in red and yellow, no letters", "a gold star emblem with a lightning bolt"],
    prompt: signatureLook(
      "an original comic-book superhero: brave, heroic and fun, a big confident smile, dynamic action-comic shading",
      "an original superhero costume they'd love: a sleek suit in bold red, blue and gold with a gold lightning-bolt chest emblem, a flowing cape and a matching domino mask pushed up on the forehead so their face shows"
    ),
    hero: " The main sticker: classic hero pose, fists on hips, cape flowing.",
    poses: [
      "flying through the air, one fist forward, cape streaming",
      "lifting a car over their head with one hand, easy grin",
      "landing in a dramatic three-point superhero landing",
      "rescuing a tiny kitten from a tree, proud smile",
      "dodging a laser beam, leaning back, eyes wide",
      "shooting sparkly energy blasts from their palms",
      "signing autographs for fans, cheesy wink",
      "running at super speed, speed lines and dust behind",
      "flexing both biceps, the emblem glowing",
      "relaxing on a rooftop eating a hot dog, cape fluttering",
      "fist bump with a tiny sidekick robot",
    ].map(pose),
  },
];

/** the styles offered on the page, in order */
export const OFFERED_STYLES = () => STICKER_STYLES.filter((s) => !s.retired);
export const styleById = (id: unknown) => STICKER_STYLES.find((s) => s.id === id);

/** One pose sticker in a look (the same look as its main sticker). */
export const posePrompt = (look: string, p: string, people: number) =>
  `${look} Pose and expression for this sticker: ${p}${people > 1 ? ` Draw all ${people} people from the photo together in this pose.` : " Same person, same hairstyle, fully recognizable."} No text, captions or letters anywhere.`;

/** A guest's own style, folded into the MeSticker look (always cute, flattering and recognizable). */
export interface CustomStyle { id: number; name: string; theme: string; outfit: string; partyTheme: string; decor: [string, string]; poses: string[]; preview: string | null }
export const customLook = (s: Pick<CustomStyle, "theme" | "outfit">) => signatureLook(s.theme, s.outfit || undefined);

/** Our Instagram: guests follow it, and DM it (from their own phone) to get their sticker video back. */
export const IG_HANDLE = (process.env.NEXT_PUBLIC_IG_HANDLE || "mesticker.fun").replace(/^@/, "");
export const IG_PROFILE = `https://www.instagram.com/${IG_HANDLE}/`;
export const IG_DM = `https://ig.me/m/${IG_HANDLE}`;
