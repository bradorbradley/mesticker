/**
 * Content moderation for custom style prompts and talk-to-make.
 * Two layers: local banned words + OpenAI moderation API.
 *
 * Cartoon action is fine on a sticker ("my niece as Wonder Woman punching bad guys", "a superhero
 * fight", "ninja kicks"), so plain "violence" doesn't block. Sexual content, hate, drugs, gore and
 * real-world weapon violence (shooting, bombs) still do.
 */

import { askIfAllowed, onGoogle, openai } from "@/lib/ai";

/** Always blocked, matched as whole words (so "something" isn't "meth" and "Essex" isn't "sex"). */
const BANNED_WORDS = [
  "nude", "nudes", "naked", "nsfw", "porn", "porno", "sex", "sexual", "erotic", "hentai", "boobs", "topless", "stripper",
  "gore", "gory", "murder", "murdering", "behead", "beheading",
  "gun", "guns", "rifle", "pistol", "shoot", "shooting", "shooter", "bomb", "bombs", "bombing", "terrorist", "terrorism",
  "drug", "drugs", "cocaine", "heroin", "meth", "crack pipe",
  "racist", "nazi", "nazis", "hitler", "kkk", "slur",
  "child abuse",
];
/** Blocked anywhere in a word. */
const BANNED_STEMS = ["pedophil", "paedophil"];
/** Toy guns, photo shoots, shooting stars and bath bombs are fine on a sticker. */
const HARMLESS = /\b((water|nerf|squirt|bubble|ray|laser|glue|confetti|foam|toy|finger|t-shirt|tshirt|candy|hair|blow)[ -]?guns?|(photo|video) ?shoots?|shooting (star|stars|hoops|baskets)|shoot(s|ing)? (hoops|baskets|the moon)|(bath|glitter|da|cherry) bombs?)\b/g;

export interface ModerationResult {
  allowed: boolean;
  reason?: string;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const WORDS_RE = new RegExp(`\\b(${BANNED_WORDS.map(escape).join("|")})\\b`);

/** Fast local check against banned words */
export function checkBannedTerms(prompt: string): ModerationResult {
  const lower = prompt.toLowerCase().replace(/[’']/g, "'").replace(HARMLESS, " ");
  if (WORDS_RE.test(lower) || BANNED_STEMS.some((s) => lower.includes(s))) return { allowed: false, reason: "banned_term" };
  return { allowed: true };
}

/**
 * Which OpenAI moderation categories block a sticker. Plain "violence" is left out on purpose
 * (superhero fights and cartoon punches read as violence); graphic violence still blocks, and real
 * weapons are caught by the local word list.
 */
const BLOCKING = ["sexual", "sexual/minors", "hate", "hate/threatening", "harassment/threatening", "self-harm", "self-harm/intent", "self-harm/instructions", "violence/graphic", "illicit/violent"];
export function blockedByModeration(result: { flagged?: boolean; categories?: object } | undefined): boolean {
  if (!result?.flagged) return false;
  const cats = (result.categories ?? {}) as Record<string, boolean | undefined>;
  return BLOCKING.some((c) => cats[c]);
}

/** Full moderation: local check + OpenAI moderation API */
export async function moderatePrompt(prompt: string): Promise<ModerationResult> {
  // Layer 1: local banned words (instant)
  const localCheck = checkBannedTerms(prompt);
  if (!localCheck.allowed) return localCheck;

  // Layer 2: OpenAI moderation API (async, more nuanced)
  try {
    if (onGoogle()) return (await askIfAllowed(prompt)) ? { allowed: true } : { allowed: false, reason: "content_policy" };
    const moderation = await openai.moderations.create({ model: "omni-moderation-latest", input: prompt });
    if (blockedByModeration(moderation.results[0])) return { allowed: false, reason: "content_policy" };
  } catch {
    // If moderation API fails, allow through (local check already passed)
  }

  return { allowed: true };
}

// characters, franchises, brands, teams and celebrities the image model refuses (and we can't print)
const NAMES =
  /\b(wonder ?woman|super ?man|super ?girl|bat ?man|bat ?girl|spider[- ]?(man|woman)|iron ?man|captain (america|marvel)|hulk|thor|black panther|black widow|avengers?|marvel|dc comics|justice league|disney|mickey|minnie|donald duck|elsa|anna and elsa|frozen|moana|encanto|pixar|toy story|buzz lightyear|star wars|darth vader|yoda|jedi|sith|light ?sabers?|harry potter|hogwarts|gryffindor|pok[eé]mon|pikachu|super mario|mario bros|luigi|nintendo|zelda|sonic the hedgehog|barbie|simpsons?|spongebob|bluey|paw patrol|peppa pig|hello kitty|sanrio|lego|minecraft|fortnite|roblox|nfl|nba|mlb|nhl|mets|yankees|dodgers|lakers|nike|adidas|coca[- ]?cola|taylor swift|beyonc[eé]|elvis|beatles|michael jackson|austin powers|ninja turtles?|transformers|scooby[- ]?doo|shrek|minions?|grinch|snoopy|garfield|care bears?|my little pony|power rangers)\b/i;
/** The first such name in a text, or null. */
export const nameIn = (t: string) => t.match(NAMES)?.[0] ?? null;
