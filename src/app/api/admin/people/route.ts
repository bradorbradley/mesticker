import type { NextRequest } from "next/server";
import { denied, reply } from "@/lib/admin/auth";
import { listPeople, personMore } from "@/lib/admin/people";

export const dynamic = "force-dynamic";

/** GET → { people } · GET ?id=<person> → { more } (their page, sheets and orders) */
export async function GET(req: NextRequest) {
  const no = await denied(req);
  if (no) return no;
  const id = req.nextUrl.searchParams.get("id");
  try {
    if (id == null) return reply({ people: await listPeople() });
    if (!/^(order:)?[\w-]{1,64}$/.test(id)) return reply({ error: "Who?" }, 400);
    const more = await personMore(id);
    return more ? reply({ more }) : reply({ error: "They aren't there any more." }, 404);
  } catch (e) {
    console.error("[admin] people failed:", e instanceof Error ? e.message : e);
    return reply({ error: "Couldn't load your people." }, 500);
  }
}
