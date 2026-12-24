import { NextRequest } from "next/server";
import { POST as mailAction } from "@/app/api/me/mail/route";
import { getDb } from "@/lib/db";
import { meKey } from "@/lib/me-link";
import { MAIL_ADMIN_ID } from "@/lib/studio-notify";

export type MailAction = "print" | "printAgain" | "shipped" | "undo";

/** The mail queue page's own action, so /admin prints mail orders exactly the way it does. */
async function run(id: string, action: "print" | "shipped" | "undo"): Promise<string | null> {
  const res = await mailAction(new NextRequest("https://mesticker.fun/api/me/mail", { method: "POST", body: JSON.stringify({ k: meKey(MAIL_ADMIN_ID), id, action }) }));
  return res.ok ? null : ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "That didn't work.";
}

export async function actOnMail(action: MailAction, id: string, confirmed: boolean): Promise<string | null> {
  if (action === "shipped" || action === "undo") return run(id, action);
  if (action === "printAgain" && !confirmed) return "Please confirm.";
  // take the order first, in one step, so two taps (or two phones) print it once
  const sql = getDb();
  const got = action === "print"
    ? await sql`UPDATE studio_orders SET status = 'printing', printed_at = NOW() WHERE session_id = ${id} AND status = 'paid' RETURNING session_id`
    : await sql`UPDATE studio_orders SET printed_at = NOW() WHERE session_id = ${id} AND status = 'printing' AND (printed_at IS NULL OR printed_at < NOW() - INTERVAL '30 seconds') RETURNING session_id`;
  if (!got.length) return action === "print" ? "It's already at the printer." : "That was just sent. Give it a moment.";
  let why: string | null;
  try {
    why = await run(id, "print");
  } catch (e) {
    // part of it may already be in the queue: leave it as sent, so nobody prints it twice by accident
    console.error("[admin] mail print failed:", e);
    return "Something went wrong while sending it. Look in the queue before you print it again.";
  }
  if (why && action === "print") await sql`UPDATE studio_orders SET status = 'paid', printed_at = NULL WHERE session_id = ${id} AND status = 'printing'`;
  return why;
}
