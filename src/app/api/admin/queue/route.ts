import type { NextRequest } from "next/server";
import { denied, reply } from "@/lib/admin/auth";
import { readQueue } from "@/lib/admin/data";

export const dynamic = "force-dynamic";

/** Booth and mail orders: live ones, last week's failures, the last day's prints. */
export async function GET(req: NextRequest) {
  const no = await denied(req);
  if (no) return no;
  try {
    return reply(await readQueue());
  } catch (e) {
    console.error("[admin] queue failed:", e);
    return reply({ error: "Couldn't load the orders." }, 500);
  }
}
