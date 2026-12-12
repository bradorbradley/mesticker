import { NextRequest, NextResponse } from "next/server";
import { generateAtQuality } from "@/lib/generation";
import { moderatePrompt } from "@/lib/moderation";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";
import { recordGeneration, isThrottled } from "@/lib/spend-tracker";
import { heroPrompt, posePrompt } from "@/lib/sheet-prompts";

export const maxDuration = 120;

/**
 * One sticker for a themed sheet.
 *   kind "hero": image = the guest's photo, text = the look → the themed cartoon
 *   kind "pose": image = the hero sticker,  text = the pose → another sticker of them
 */
export async function POST(req: NextRequest) {
  const ip = getClientIP(req);
  if (!checkRateLimit(`sheets-sticker:${ip}`, 60, 60 * 60 * 1000).allowed) {
    return NextResponse.json({ error: "Too many stickers for now. Please try again later." }, { status: 429 });
  }
  if (isThrottled()) return NextResponse.json({ error: "High demand. Please try again shortly." }, { status: 503 });

  const { image, kind, text } = (await req.json().catch(() => ({}))) as { image?: string; kind?: string; text?: string };
  if (!image?.startsWith("data:image/") || (kind !== "hero" && kind !== "pose") || !text) {
    return NextResponse.json({ error: "Missing image or description" }, { status: 400 });
  }
  const t = String(text).slice(0, 300);
  const mod = await moderatePrompt(t);
  if (!mod.allowed) return NextResponse.json({ error: "Let's keep it party-friendly." }, { status: 400 });

  const prompt = kind === "hero" ? heroPrompt(t) : posePrompt(t);
  try {
    const out = await generateAtQuality(image, prompt, kind === "hero" ? "medium" : "low");
    recordGeneration(kind === "hero" ? "preview" : "preview");
    return NextResponse.json({ image: out, prompt });
  } catch (e) {
    console.error("[sheets/sticker]", e);
    const msg = e instanceof Error ? e.message : "";
    return NextResponse.json({ error: /safety|moderation|rejected/i.test(msg) ? "That photo couldn't be cartooned. Try another one." : "Couldn't make that sticker. Try again." }, { status: 502 });
  }
}
