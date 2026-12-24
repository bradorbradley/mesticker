import type { NextRequest } from "next/server";
import { denied, reply } from "@/lib/admin/auth";
import { readStation } from "@/lib/admin/data";

export const dynamic = "force-dynamic";

/** The printer right now, and the queue's version (the page reads the queue only when it moves). No database. */
export async function GET(req: NextRequest) {
  const no = await denied(req);
  if (no) return no;
  try {
    return reply(await readStation());
  } catch (e) {
    console.error("[admin] status failed:", e);
    return reply({ error: "Couldn't reach the printer's status." }, 500);
  }
}
