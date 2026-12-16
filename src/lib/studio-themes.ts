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
