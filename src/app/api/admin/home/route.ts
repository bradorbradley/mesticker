import type { NextRequest } from "next/server";
import { validTz } from "@/lib/admin/alert-rules";
import { denied, reply } from "@/lib/admin/auth";
import { forgetHome, home, typeBalance } from "@/lib/admin/home";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const zone = (tz: unknown) => (validTz(tz) ? tz : "America/New_York");

/** GET ?days=7|30&tz=<time zone>[&fresh=1]: credits, money, visitors, the site · POST { dollars, tz }: the OpenAI balance the owner just read */
export async function GET(req: NextRequest) {
  const no = await denied(req);
  if (no) return no;
  const q = req.nextUrl.searchParams;
  try {
    return reply(await home(q.get("days") === "30" ? 30 : 7, zone(q.get("tz")), q.get("fresh") === "1"));
  } catch (e) {
    console.error("[admin] home failed:", e instanceof Error ? e.message : e);
    return reply({ error: "Couldn't load this page." }, 500);
  }
}

export async function POST(req: NextRequest) {
  const no = await denied(req);
  if (no) return no;
  const b = (await req.json().catch(() => ({}))) as { dollars?: unknown; tz?: unknown };
  if (typeof b.dollars !== "number" || !Number.isFinite(b.dollars) || b.dollars < 0 || b.dollars > 100_000) return reply({ error: "Type the balance in dollars." }, 400);
  try {
    await typeBalance(Math.round(b.dollars * 100) / 100);
    await forgetHome(zone(b.tz));
    return reply({ ok: true });
  } catch (e) {
    console.error("[admin] balance not saved:", e instanceof Error ? e.message : e);
    return reply({ error: "That didn't save. Try again." }, 500);
  }
}
