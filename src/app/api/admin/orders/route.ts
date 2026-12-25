import type { NextRequest } from "next/server";
import { denied, reply } from "@/lib/admin/auth";
import { onlineOrders } from "@/lib/admin/orders";

export const dynamic = "force-dynamic";

/** Every online order, and the checkouts nobody finished lately. Changes go through /api/admin/act. */
export async function GET(req: NextRequest) {
  const no = await denied(req);
  if (no) return no;
  try {
    return reply(await onlineOrders());
  } catch (e) {
    console.error("[admin] orders failed:", e instanceof Error ? e.message : e);
    return reply({ error: "Couldn't load your orders." }, 500);
  }
}
