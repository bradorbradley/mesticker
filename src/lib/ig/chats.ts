import { getDb } from "@/lib/db";
import { sheetById } from "@/lib/studio";
import { handleOf } from "@/lib/ig/api";
import { ready, setHandle } from "@/lib/ig/store";

/** Every Instagram chat, for the owner's admin. No message text: we don't keep any. */
export interface AdminChat {
  id: string; handle: string | null; name: string | null; at: string;
  state: "needsYou" | "yours" | "drawing" | "paid" | "sheetSent" | "stopped" | "waiting" | "started";
  paidSheets: number; picture: string | null; problem: string | null; problemAt: string | null; quiet: boolean;
}

export async function listChats(): Promise<AdminChat[]> {
  await ready();
  await sheetById(0); // makes sure the sheet and order tables are there
  const rows = await getDb()`SELECT c.*, c.busy_until > NOW() AS busy, c.human_until > NOW() AS human, s.hero, s.sheet_url,
      (SELECT COALESCE(SUM(o.sheets), 0)::int FROM studio_orders o WHERE o.order_id = c.order_id AND o.status <> 'pending') AS paid
    FROM ig_chats c LEFT JOIN studio_sheets s ON s.id = c.sheet_id ORDER BY c.updated_at DESC LIMIT 100`;
  // chats from before we kept handles
  await Promise.all(rows.filter((r) => r.handle == null).slice(0, 10).map(async (r) => {
    r.handle = (await handleOf(String(r.igsid))) ?? "";
    await setHandle(String(r.igsid), r.handle as string);
  }));
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  return rows.map((r) => ({
    id: String(r.igsid), handle: (r.handle as string) || null, name: (r.name as string) ?? null, at: iso(r.updated_at)!,
    state: r.human ? (r.quiet === "person" ? "yours" : "needsYou") : r.busy ? "drawing" : Number(r.paid) > 0 ? "paid" : r.review != null && r.review === r.sheet_id ? "waiting" : r.delivered ? "sheetSent" : r.sheet_id ? "stopped" : "started",
    paidSheets: Number(r.paid), picture: (r.sheet_url as string) || (r.hero as string) || null,
    problem: (r.problem as string) ?? null, problemAt: iso(r.problem_at), quiet: !!r.human,
  }));
}
