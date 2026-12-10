import { STICKER_SUFFIX, buildVariationPrompt } from "@/lib/presets";

/** The first sticker: turns the photo into the themed cartoon every other sticker is built from. */
export function heroPrompt(look: string): string {
  return (
    "Transform this photo into a polished premium cartoon caricature sticker of this exact person: big expressive head, smaller body, " +
    "bold clean outlines, rich colors. Keep THEIR real face shape, eye shape and color, eyebrows, nose, smile, skin tone, hairstyle, " +
    `hair color and any facial hair so friends know them instantly. They are ${look}. Waist-up or full figure, this one person only. ` +
    "NO TEXT, no letters, no words anywhere." +
    STICKER_SUFFIX
  );
}

/** Another sticker of the same cartoon (input image = the hero sticker). */
export const posePrompt = (pose: string) => buildVariationPrompt(`${pose}. Keep the same themed outfit`);

/** Re-renders the hero itself at print time (the order webhook regenerates every prompt from the hero). */
export const HERO_REPRINT = buildVariationPrompt("nothing; keep this exact sticker, same pose and outfit");
