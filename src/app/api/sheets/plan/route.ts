import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { CUSTOM_THEME, findSheetTheme } from "@/lib/sheet-themes";
import { moderatePrompt } from "@/lib/moderation";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

export const maxDuration = 30;

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY ?? "" });

const SYSTEM = `You design themed cartoon sticker sheets of one person. Given a theme and the customer's keywords, write:
- "look": the person's outfit and vibe for the main sticker (one short phrase, e.g. "wearing a red velvet dress and a Santa hat, glamorous").
- "poses": exactly 5 more stickers of the same person, each one short phrase describing a distinct pose, expression and prop that fits the theme and keywords. Make them varied (a laugh, a cheers, a wink, a prop moment, a full-body pose) and fun. No text, captions or words in any sticker. Keep it tasteful and PG.
Reply as JSON: {"look": string, "poses": string[5]}.`;

/** Theme + keywords → the hero outfit and five poses. Without keywords, the theme's own set. */
export async function POST(req: NextRequest) {
  const ip = getClientIP(req);
  if (!checkRateLimit(`sheets-plan:${ip}`, 40, 60 * 60 * 1000).allowed) {
    return NextResponse.json({ error: "Too many tries. Please wait a bit." }, { status: 429 });
  }
  const { theme: themeId, keywords } = (await req.json().catch(() => ({}))) as { theme?: string; keywords?: string };
  const theme = findSheetTheme(themeId) ?? CUSTOM_THEME;
  const words = String(keywords ?? "").trim().slice(0, 200);
  if (!words) return NextResponse.json({ look: theme.look, poses: theme.poses, source: "theme" });

  const mod = await moderatePrompt(words);
  if (!mod.allowed) return NextResponse.json({ error: "Let's keep it party-friendly. Try different words." }, { status: 400 });

  try {
    const r = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      temperature: 1,
      max_tokens: 500,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: `Theme: ${theme.id === "custom" ? "(none, use the keywords)" : `${theme.name} (${theme.blurb})`}\nKeywords: ${words}` },
      ],
    });
    const j = JSON.parse(r.choices[0]?.message?.content ?? "{}") as { look?: unknown; poses?: unknown };
    const poses = Array.isArray(j.poses) ? j.poses.filter((p): p is string => typeof p === "string" && p.length > 4).slice(0, 5) : [];
    const look = typeof j.look === "string" && j.look.length > 4 ? j.look : `${theme.look}, with a ${words} twist`;
    while (poses.length < 5) poses.push(`${theme.poses[poses.length]}, with a ${words} twist`);
    return NextResponse.json({ look, poses, source: "ai" });
  } catch (e) {
    console.error("[sheets/plan]", e);
    return NextResponse.json({ look: `${theme.look}, with a ${words} twist`, poses: theme.poses.map((p) => `${p}, ${words} themed`), source: "fallback" });
  }
}
