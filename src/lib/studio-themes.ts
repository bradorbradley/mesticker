import { STICKER_SUFFIX, eventStyleOptions, resolvePresetPrompt } from "@/lib/presets";

/**
 * What a returning guest can make in the studio (/me/<key>): art styles and party themes.
 * Client-safe: the page shows these as tiles and the API turns the chosen one into a prompt.
 */
export interface StudioLook { id: string; name: string; image: string; kind: "style" | "theme"; idea?: string }

const STYLE_LABEL: Record<string, string> = { pixar: "3D movie" };

export const STUDIO_LOOKS: StudioLook[] = [
  ...eventStyleOptions.map((p) => ({ id: p.id, name: STYLE_LABEL[p.id] ?? p.name, image: p.previewImage, kind: "style" as const })),
  { id: "t-christmas", name: "Christmas", image: "/me/christmas.webp", kind: "theme", idea: "cozy Christmas: ugly Christmas sweater, Santa hat, holding a mug of cocoa, string lights" },
  { id: "t-birthday", name: "Birthday", image: "/me/birthday.webp", kind: "theme", idea: "birthday party: party hat, balloons and a birthday cake with candles, celebrating" },
  { id: "t-girlsnight", name: "Girls' night", image: "/me/girlsnight.webp", kind: "theme", idea: "glam night out: sparkly cocktail outfit, holding a martini, striking a pose" },
  { id: "t-halloween", name: "Halloween", image: "/me/halloween.webp", kind: "theme", idea: "Halloween: spooky costume, holding a jack-o'-lantern, playful and fun" },
  { id: "t-renaissance", name: "Renaissance", image: "/me/renaissance.webp", kind: "theme", idea: "Renaissance oil painting portrait in a gilded collar, regal pose" },
];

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
