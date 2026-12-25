import type { NextRequest } from "next/server";
import { denied, reply } from "@/lib/admin/auth";
import { dbOn } from "@/lib/db";
import { igOn } from "@/lib/ig/api";
import { listChats } from "@/lib/ig/chats";
import { clearProblem, wakeBot } from "@/lib/ig/store";

export const dynamic = "force-dynamic";

const state = async () => ({ on: igOn(), chats: dbOn() ? await listChats() : [] });

/** GET → { on, chats } · POST { id } → the bot answers that chat again */
export async function GET(req: NextRequest) {
  const no = await denied(req);
  if (no) return no;
  try {
    return reply(await state());
  } catch (e) {
    console.error("[admin] chats failed:", e);
    return reply({ error: "Couldn't load your Instagram chats." }, 500);
  }
}

export async function POST(req: NextRequest) {
  const no = await denied(req);
  if (no) return no;
  const { id } = (await req.json().catch(() => ({}))) as { id?: unknown };
  if (typeof id !== "string" || !id || id.length > 100) return reply({ error: "Which chat?" }, 400);
  try {
    await wakeBot(id);
    await clearProblem(id);
    return reply(await state());
  } catch (e) {
    console.error("[admin] chat failed:", e);
    return reply({ error: "That didn't work. Try again." }, 500);
  }
}
