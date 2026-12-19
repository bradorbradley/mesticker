import type { StudioSheet } from "@/lib/studio";
import { SAFE_POSES, customPosePrompt, deckLook, deckPosePrompt } from "@/lib/studio-themes";
import { customLook, posePrompt, styleById } from "@/lib/sticker-styles";
import { styleByIdAny, type SheetExtras } from "@/lib/me-account";
import { drawSticker } from "@/lib/studio-draw";

/** The prompt for pose i of a sheet, and a safe stand-in if that one is refused. */
async function basePrompts(sheet: StudioSheet, i: number): Promise<[string, string]> {
  const safeP = SAFE_POSES[i % SAFE_POSES.length];
  const preset = styleById(sheet.look);
  if (preset) return [posePrompt(preset.prompt, sheet.ideas[i], sheet.people), posePrompt(preset.prompt, safeP, sheet.people)];
  const m = sheet.look.match(/^style:(\d+)$/);
  const custom = m ? await styleByIdAny(Number(m[1])) : null;
  if (custom) {
    const look = customLook(custom);
    return [posePrompt(look, sheet.ideas[i], sheet.people), posePrompt(look, safeP, sheet.people)];
  }
  const look = deckLook(sheet.look);
  const idea = sheet.promptIdea ?? sheet.label ?? "a fun party";
  return look
    ? [deckPosePrompt(look, sheet.ideas[i], sheet.people), deckPosePrompt(look, safeP, sheet.people)]
    : [customPosePrompt(idea, sheet.label ? sheet.ideas[i].split(sheet.label).join(idea) : sheet.ideas[i], sheet.people), customPosePrompt(idea, safeP, sheet.people)];
}

/** The outfit lock every sticker on a sheet gets (the main sticker too), so the clothes match. */
export const outfitLock = (outfit: string | null | undefined) =>
  outfit ? ` OUTFIT LOCK: wear exactly this outfit: ${outfit}. Same colors, same pants, same shoes, same accessories, unless this pose explicitly calls for a costume.` : "";

/** Pose i's prompt (with the outfit lock and any requested change) and its safe stand-in. */
export async function posePrompts(sheet: StudioSheet, i: number, outfit: string | null | undefined): Promise<[string, string]> {
  const [p0, s0] = await basePrompts(sheet, i);
  const lock = outfitLock(outfit);
  const change = sheet.feedback ? ` Change requested for this version: "${sheet.feedback}". Apply it while keeping the same cute, flattering, recognizable sticker style; no brand or character names.` : "";
  return [p0 + lock + change, s0 + lock];
}

/**
 * Draw pose i the fast way (the booth's "extra" tier: the small sheet stickers don't need the
 * main sticker's quality), falling back to a safe pose if the model refuses.
 */
export async function drawPose(sheet: StudioSheet, i: number, source: string, extras: Pick<SheetExtras, "outfit"> | null): Promise<string> {
  const [prompt, safe] = await posePrompts(sheet, i, extras?.outfit);
  return drawSticker(source, prompt, "extra").catch(() => drawSticker(source, safe, "extra"));
}
