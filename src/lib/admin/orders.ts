import { dbOn, getDb } from "@/lib/db";
import { mailFrom, rowsOrNone } from "./data";
import type { AdminMail } from "./rules";

/** Every online order ever, newest first, and the checkouts of the last two weeks that nobody finished. */
export interface Unpaid { id: string; email: string | null; sheets: number; amount: number; preview: string | null; at: string; owner: string }
export interface OnlineOrders { orders: AdminMail[]; unpaid: Unpaid[]; more: boolean }
const LIMIT = 300;

export async function onlineOrders(): Promise<OnlineOrders> {
  if (!dbOn()) return { orders: [], unpaid: [], more: false };
  const sql = getDb();
  const [paid, open] = await Promise.all([
    rowsOrNone(sql`SELECT session_id, status, email, ship, sheets, amount, preview, lines, paid_at, printed_at, shipped_at, created_at, guest_id FROM studio_orders WHERE status <> 'pending' ORDER BY COALESCE(paid_at, created_at) DESC LIMIT ${LIMIT + 1}`),
    // one per person: opening the checkout five times is one person who didn't buy (and none if they paid after)
    rowsOrNone(sql`SELECT DISTINCT ON (o.guest_id) o.session_id, o.guest_id, o.sheets, o.amount, o.preview, o.created_at, COALESCE(o.email, g.email) AS email
        FROM studio_orders o LEFT JOIN event_guests g ON g.id = o.guest_id
        WHERE o.status = 'pending' AND o.created_at > NOW() - INTERVAL '14 days'
          AND NOT EXISTS (SELECT 1 FROM studio_orders p WHERE p.guest_id = o.guest_id AND p.status <> 'pending' AND COALESCE(p.paid_at, p.created_at) > o.created_at)
        ORDER BY o.guest_id, o.created_at DESC`),
  ]);
  return {
    orders: paid.slice(0, LIMIT).map(mailFrom),
    more: paid.length > LIMIT,
    unpaid: open.map((r) => ({
      id: String(r.session_id), owner: String(r.guest_id), sheets: Number(r.sheets) || 1, amount: Number(r.amount) || 0, at: new Date(r.created_at as string).toISOString(),
      email: typeof r.email === "string" && !r.email.endsWith(".invalid") ? r.email : null, preview: typeof r.preview === "string" && /^(https?:\/\/|\/)/.test(r.preview) && r.preview.length < 600 ? r.preview : null,
    })).sort((a, b) => b.at.localeCompare(a.at)),
  };
}
