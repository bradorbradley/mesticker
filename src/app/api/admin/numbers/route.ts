import type { NextRequest } from "next/server";
import { validTz } from "@/lib/admin/alert-rules";
import { denied, reply } from "@/lib/admin/auth";
import { metrics } from "@/lib/admin/metrics";
import { RANGES, type Range } from "@/lib/admin/metrics-math";

export const dynamic = "force-dynamic";

/** GET ?range=today|7d|30d|event&tz=<time zone>[&fresh=1] */
export async function GET(req: NextRequest) {
  const no = await denied(req);
  if (no) return no;
  const q = req.nextUrl.searchParams;
  const range = q.get("range") as Range;
  if (!RANGES.includes(range)) return reply({ error: "Which days?" }, 400);
  const tz = q.get("tz");
  try {
    return reply({ numbers: await metrics(range, validTz(tz) ? tz : "America/New_York", q.get("fresh") === "1") });
  } catch (e) {
    console.error("[admin] numbers failed:", e);
    return reply({ error: "Couldn't add up the numbers." }, 500);
  }
}
