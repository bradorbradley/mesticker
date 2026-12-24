import { OFFERED_STYLES } from "@/lib/sticker-styles";

/**
 * Looks people can tap on the home page and try right away: /make?look=<id> (or /make?idea=<their words>)
 * carries it through the camera into their first sheet. A look is one of our styles, or an idea in words
 * (turned into a style by /api/me/make, like anything they'd type themselves).
 */
export interface Look { id: string; name: string; style?: string; idea?: string; img: string }

const cut = (n: string) => `/home/c-${n}.webp`;
const IDEAS: Look[] = [
  { id: "astronaut", name: "Astronaut", idea: "an astronaut in a white space suit with orange details, floating among stars, moon walks and rockets", img: cut("astro") },
  { id: "rodeo", name: "Rodeo", idea: "a rodeo star with a cowboy hat, fringe jacket, boots and a lasso", img: cut("cowgirl") },
  { id: "rockstar", name: "Rock star", idea: "a glam rock star in a sparkly pink jacket with an electric guitar", img: cut("rock") },
  { id: "wizard", name: "Wizard", idea: "an original wizard in a purple starry robe and pointy hat, casting sparkly spells", img: cut("wizard") },
  { id: "pizza", name: "Pizza chef", idea: "a pizza chef in a white apron and chef hat, tossing dough", img: cut("chef") },
  { id: "birthday-hero", name: "Birthday superhero", idea: "a birthday superhero in an original red and gold costume with a cape, with cake, balloons and presents", img: cut("sofia-fly") },
  { id: "space-crew", name: "Space crew", idea: "a space crew in matching white and orange astronaut suits, rocket launches and moon walks", img: cut("crew-rover") },
  { id: "safari", name: "Safari", idea: "safari explorers in khaki outfits and hats, jeep rides, giraffes, elephants and binoculars", img: cut("gals-jeep") },
  { id: "royal", name: "Royalty", idea: "royalty in a gold crown and a red velvet royal robe with white fur trim, throne, scepter and a royal feast", img: cut("king-throne") },
  { id: "suit", name: "Boss mode", idea: "a sharp black suit and dark sunglasses, total boss", img: "/home/sheet-suit.webp" },
];

const STYLE_ART: Record<string, string> = { default: "ind-wave", chibi: "fam-wave", yellow: "duo-wave", retro: "groovy-disco" };
export const LOOKS: Look[] = [...OFFERED_STYLES().map((s) => ({ id: s.id, name: s.name, style: s.id, img: STYLE_ART[s.id] ? cut(STYLE_ART[s.id]) : `/styles/preview-${s.id}.webp` })), ...IDEAS];
export const lookById = (id: unknown) => LOOKS.find((l) => l.id === id);

export const cleanIdea = (s: unknown) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, 200) : "");

/** the look a link asks for (?look=, the older ?style=, or ?idea= in their own words), or null */
export function wantedLook(q: { look?: unknown; style?: unknown; idea?: unknown }): Look | null {
  const known = lookById(q.look) ?? lookById(q.style);
  if (known) return known;
  const idea = cleanIdea(q.idea);
  return idea ? { id: "mine", name: "Your idea", idea, img: "" } : null;
}

/** "look=astronaut" or "idea=…", to keep it in the address on the way to the camera */
export const lookQuery = (l: Look | null) => (!l ? "" : l.id === "mine" ? `idea=${encodeURIComponent(l.idea!)}` : `look=${l.id}`);
export const makeHref = (l: Look | null) => (l ? `/make?${lookQuery(l)}` : "/make");
