import type { NextRequest } from "next/server";
import { denied, reply } from "@/lib/admin/auth";
import { actOnOrder } from "@/lib/admin/data";
import { actOnMail, type MailAction } from "@/lib/admin/mail";
import { dbOn } from "@/lib/db";
import type { OrderAction } from "@/lib/admin/rules";

export const dynamic = "force-dynamic";

const ORDER: OrderAction[] = ["retry", "cameOut", "skip", "front", "cancel", "reprint"];
const MAIL: MailAction[] = ["print", "printAgain", "shipped", "undo"];

/**
 * POST { on: "order" | "mail", id, action, nothingCameOut?, confirmed? }
 * The rules in src/lib/admin/rules.ts are enforced here, so no page (old, open twice) can print a sheet twice by accident.
 */
export async function POST(req: NextRequest) {
  const no = await denied(req);
  if (no) return no;
  const b = (await req.json().catch(() => ({}))) as { on?: string; id?: unknown; action?: string; nothingCameOut?: unknown; confirmed?: unknown };
  const id = typeof b.id === "string" && b.id.length <= 200 ? b.id : "";
  if (!id) return reply({ error: "Which order?" }, 400);
  try {
    let why: string | null;
    if (b.on === "order" && ORDER.includes(b.action as OrderAction)) why = await actOnOrder(b.action as OrderAction, id, { nothingCameOut: b.nothingCameOut === true, confirmed: b.confirmed === true });
    else if (b.on === "mail" && MAIL.includes(b.action as MailAction) && dbOn()) why = await actOnMail(b.action as MailAction, id, b.confirmed === true);
    else return reply({ error: "Unknown action" }, 400);
    return why ? reply({ error: why }, 409) : reply({ ok: true });
  } catch (e) {
    console.error("[admin] action failed:", e);
    return reply({ error: "That didn't work. Have another look before trying again." }, 500);
  }
}
