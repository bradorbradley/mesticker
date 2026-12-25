import type { NextRequest } from "next/server";
import { denied, reply } from "@/lib/admin/auth";
import { addEvent, readEvents, saveEvent } from "@/lib/admin/events";

export const dynamic = "force-dynamic";

/** GET → { events, parties } · POST { id, change } saves one · POST { add } makes one. Both answer with the new list. */
export async function GET(req: NextRequest) {
  const no = await denied(req);
  if (no) return no;
  try {
    return reply(await readEvents());
  } catch (e) {
    console.error("[admin] events failed:", e instanceof Error ? e.message : e);
    return reply({ error: "Couldn't load your events." }, 500);
  }
}

export async function POST(req: NextRequest) {
  const no = await denied(req);
  if (no) return no;
  const b = (await req.json().catch(() => ({}))) as { id?: unknown; change?: unknown; add?: unknown };
  const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  try {
    let why: string | null;
    if (obj(b.add)) why = await addEvent(b.add);
    else if (typeof b.id === "string" && b.id && b.id.length <= 100 && obj(b.change)) why = await saveEvent(b.id, b.change);
    else return reply({ error: "Which event?" }, 400);
    return why ? reply({ error: why }, 400) : reply(await readEvents());
  } catch (e) {
    console.error("[admin] event not saved:", e instanceof Error ? e.message : e);
    return reply({ error: "That didn't save. Try again." }, 500);
  }
}
