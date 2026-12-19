import { NextRequest, NextResponse } from "next/server";
import { designAuthorized } from "@/lib/design-studio-auth";
import { designOn, failGen, finishGen, gensById, getProject, photosById, startGen } from "@/lib/design-studio";
import { photosAreSamePerson, SAME_PERSON, studioStickerPrompt } from "@/lib/studio-themes";
import { drawSticker, studioSource } from "@/lib/studio-draw";
import { generateGroupSticker } from "@/lib/image-providers";
import { countPeople, describeWithoutNames } from "@/lib/vision";
import { uploadImage } from "@/lib/storage";

export const maxDuration = 180;

const refused = (e: unknown) => /safety|moderat|refus|policy/i.test(e instanceof Error ? e.message : String(e));

/**
 * Draw one sticker for a design-studio project and keep it. POST { k, projectId, photoIds, style, idea } → { gen }.
 * One photo: that person (or people). Several: everyone from all of them together in one sticker,
 * unless the project says they're the same person (then the extra photos only help the likeness).
 */
export async function POST(req: NextRequest) {
  if (!designOn()) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  const b = (await req.json().catch(() => ({}))) as { k?: string; projectId?: number; photoIds?: number[]; style?: string; idea?: string };
  if (!designAuthorized(b.k)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const project = await getProject(Number(b.projectId));
  const photos = await photosById((b.photoIds ?? []).map(Number).slice(0, 4));
  const style = String(b.style ?? "").trim().slice(0, 300);
  const idea = String(b.idea ?? "").trim().slice(0, 300);
  if (!project || !photos.length || !style) return NextResponse.json({ error: "Pick a project, at least one photo and a style" }, { status: 400 });

  const id = await startGen(project.id, photos.map((p) => p.id), style, idea || null);
  try {
    const sources = await Promise.all(photos.map((p) => studioSource("", p.url)));
    const first = sources[0]!;
    const same = photos.length > 1 && photosAreSamePerson(project.opts.samePerson, photos.map((p) => p.label));
    const people = photos.length > 1 && !same ? 0 : await countPeople(first).catch(() => 1);
    // the project's brief ("this baby as Wonder Woman") is the theme of every sticker on the sheet
    const brief = project.brief?.trim() ? ` The whole sheet's theme: ${project.brief.trim().slice(0, 600)}.` : "";
    const draw = async (thisIdea: string, theme = brief) => {
      const prompt = studioStickerPrompt(style, thisIdea, people) + theme;
      if (photos.length === 1) return drawSticker(first, prompt, "print");
      const img = same
        ? await generateGroupSticker(first, sources.slice(1) as string[], prompt + SAME_PERSON, "1:1", { samePerson: true })
        : await generateGroupSticker(first, sources.slice(1) as string[], `${prompt} Draw every person from all of these photos together in this one sticker, each one recognizable, nobody added or left out.`, "1:1");
      return img.startsWith("data:") ? uploadImage(img) : img;
    };
    let url: string;
    try {
      url = await draw(idea);
    } catch (e) {
      // a brand or character name gets refused: describe it instead and try once more
      if (!refused(e)) throw e;
      const plainBrief = brief ? ` The whole sheet's theme: ${await describeWithoutNames(project.brief!.trim())}.` : "";
      url = await draw(idea ? await describeWithoutNames(idea) : "", plainBrief);
    }
    await finishGen(id, url);
  } catch (e) {
    console.error("[studio/gen]", e);
    await failGen(id, refused(e) ? "The image model refused this one. Try different words or another photo." : e instanceof Error ? e.message : "Failed");
  }
  const [g] = await gensById([id]);
  return NextResponse.json({ gen: g });
}
