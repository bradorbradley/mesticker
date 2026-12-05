import { NextResponse } from "next/server";

/** Is the ElevenLabs key on the server working? Plan and usage only, never the key. */
export const dynamic = "force-dynamic";

export async function GET() {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return NextResponse.json({ configured: false });
  try {
    const r = await fetch("https://api.elevenlabs.io/v1/user/subscription", { headers: { "xi-api-key": key }, cache: "no-store" });
    const d = (await r.json()) as Record<string, unknown>;
    if (!r.ok) return NextResponse.json({ configured: true, ok: false, status: r.status, error: (d.detail as { message?: string })?.message ?? "error" });
    const pick = ["tier", "status", "character_count", "character_limit", "next_character_count_reset_unix", "can_use_instant_voice_cloning", "can_use_professional_voice_cloning", "voice_limit"];
    return NextResponse.json({ configured: true, ok: true, ...Object.fromEntries(pick.filter((k) => k in d).map((k) => [k, d[k]])) });
  } catch (e) {
    return NextResponse.json({ configured: true, ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}
