/**
 * Themes for the party sheet (the default studio sheet): the trim's colours, the @mesticker.fun
 * tag's colours, and how the title logo and the two corner decor stickers are drawn.
 * Client-safe (no sharp): the studio page lists these.
 */

export type RGB = [number, number, number];

export interface PartyTheme {
  id: string;
  name: string;
  /** trim: thick outer band, thin inner line, light inner line, dots on the band */
  frame: { outer: RGB; inner: RGB; light: RGB; dot: RGB };
  /** the @mesticker.fun pill: fill, rim (and its two dots), text */
  tag: { fill: RGB; rim: RGB; text: RGB };
  /** lettering style for the title logo */
  logo: string;
  /** colours in words, for the decor art */
  palette: string;
  /** the two corner decor stickers when the owner doesn't name their own */
  decor: [string, string];
}

export const PARTY_THEMES: PartyTheme[] = [
  {
    id: "classic",
    name: "Classic",
    frame: { outer: [124, 92, 252], inner: [255, 107, 157], light: [236, 228, 255], dot: [255, 255, 255] },
    tag: { fill: [26, 19, 37], rim: [255, 107, 157], text: [255, 255, 255] },
    logo: "fun chunky glossy bubble-letter logo in a purple-to-pink gradient with a dark purple outline and a few tiny sparkles",
    palette: "purple, hot pink and white",
    decor: ["a glossy pink star with little sparkles", "a shiny purple heart with a sparkle"],
  },
  {
    id: "groovy70s",
    name: "Groovy 70s",
    frame: { outer: [226, 112, 38], inner: [214, 160, 40], light: [246, 222, 180], dot: [255, 255, 255] },
    tag: { fill: [120, 66, 30], rim: [214, 160, 40], text: [255, 243, 220] },
    logo: "groovy 1970s logo in big chunky retro bubble letters with an orange, mustard yellow and brown rainbow stripe, cream outline, two tiny daisies at the ends",
    palette: "orange, mustard yellow, brown and cream",
    decor: ["a flower-power peace sign made of daisies", "a vinyl record with an orange label"],
  },
  {
    id: "rock",
    name: "Rock & roll",
    frame: { outer: [120, 28, 36], inner: [214, 168, 60], light: [244, 222, 200], dot: [255, 255, 255] },
    tag: { fill: [28, 22, 24], rim: [214, 168, 60], text: [255, 236, 200] },
    logo: "classic 70s rock-band logo in chrome metal letters with a red-orange sunset gradient and a yellow lightning bolt underneath",
    palette: "burgundy, gold, black and chrome",
    decor: ["an electric guitar", "a yellow lightning bolt"],
  },
  {
    id: "baseball",
    name: "Baseball",
    frame: { outer: [22, 62, 170], inner: [255, 108, 20], light: [210, 224, 250], dot: [255, 255, 255] },
    tag: { fill: [22, 62, 170], rim: [255, 108, 20], text: [255, 255, 255] },
    logo: "vintage baseball team script logo in royal blue with an orange outline and a swoosh tail underline",
    palette: "royal blue, orange and white",
    decor: ["a baseball with red stitching", "a wooden baseball bat"],
  },
  {
    id: "hearts",
    name: "Blush & gold",
    frame: { outer: [236, 150, 170], inner: [212, 170, 90], light: [252, 230, 236], dot: [255, 255, 255] },
    tag: { fill: [150, 60, 90], rim: [212, 170, 90], text: [255, 240, 244] },
    logo: "romantic logo in plump blush-pink bubble letters with a gold outline and tiny hearts",
    palette: "blush pink, rose and gold",
    decor: ["a shiny red heart with a gold outline", "a pink love-letter envelope with a heart seal"],
  },
  {
    id: "comic",
    name: "Comic hero",
    frame: { outer: [214, 40, 40], inner: [255, 204, 0], light: [255, 240, 200], dot: [255, 255, 255] },
    tag: { fill: [24, 52, 150], rim: [255, 204, 0], text: [255, 255, 255] },
    logo: "bold comic-book title logo in chunky italic yellow letters with a thick red outline, a dark blue drop shadow and a burst of action lines behind",
    palette: "bold red, bright yellow and royal blue",
    decor: ["a comic-book action burst shape in red and yellow, no letters", "a gold star with a lightning bolt"],
  },
  {
    id: "holiday",
    name: "Holiday",
    frame: { outer: [196, 40, 48], inner: [40, 120, 70], light: [244, 226, 210], dot: [255, 255, 255] },
    tag: { fill: [30, 90, 55], rim: [214, 170, 60], text: [255, 245, 230] },
    logo: "festive Christmas logo in candy-cane red and white striped letters with snow on top and a sprig of holly",
    palette: "Christmas red, pine green, gold and white",
    decor: ["a decorated Christmas tree with a gold star", "a red present with a gold bow"],
  },
];

export const DEFAULT_PARTY_THEME = "classic";
export const partyTheme = (id: unknown): PartyTheme => PARTY_THEMES.find((t) => t.id === id) ?? PARTY_THEMES.find((t) => t.id === DEFAULT_PARTY_THEME)!;

/** The sheet's title by default: the people's names, from the project name ("Mom: Japan trip" → "Mom"). */
export function defaultTitle(projectName: string): string {
  return projectName
    .split(/[:(|–—]| - /)[0]
    .replace(/\b(project|sheet|stickers?|gift)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 24);
}

/** The owner's own decor ideas ("scissors, a football") or the theme's two. */
export function decorIdeas(theme: PartyTheme, custom?: string | null): [string, string] {
  const own = (custom ?? "").split(/,| and /).map((s) => s.trim()).filter(Boolean);
  return [own[0] ?? theme.decor[0], own[1] ?? theme.decor[1]];
}
