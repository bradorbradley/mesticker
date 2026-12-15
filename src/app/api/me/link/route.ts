import { NextRequest, NextResponse } from "next/server";
import { meKey } from "@/lib/me-link";
import { getCreation } from "@/lib/guests";
import { ownerAuthorized } from "@/lib/owner-auth";

/** Owner only: the private "my stickers" link for a booth order. POST { orderId } → { url } */
export async function POST(req: NextRequest) {
  if (!(await ownerAuthorized(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { orderId } = (await req.json().catch(() => ({}))) as { orderId?: string };
  if (typeof orderId !== "string" || !(await getCreation(orderId))) return NextResponse.json({ error: "no such order" }, { status: 404 });
  return NextResponse.json({ url: `https://mesticker.fun/me/${meKey(orderId)}` });
}
