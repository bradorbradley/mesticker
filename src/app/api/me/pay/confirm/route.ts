import { NextRequest, NextResponse } from "next/server";
import { linkOwner } from "@/lib/studio-guest";
import { confirmStudioOrder } from "@/lib/studio-notify";

/** After the in-page payment goes through: mark the mail order paid (the webhook does too). POST { k, pi } → { ok } */
export async function POST(req: NextRequest) {
  const { k, pi } = (await req.json().catch(() => ({}))) as { k?: string; pi?: string };
  const o = await linkOwner(k);
  if ("error" in o) return NextResponse.json({ error: o.error }, { status: o.status });
  if (typeof pi !== "string" || !pi.startsWith("pi_")) return NextResponse.json({ error: "No payment" }, { status: 400 });
  const ok = await confirmStudioOrder(pi, o.orderId);
  return NextResponse.json({ ok });
}
