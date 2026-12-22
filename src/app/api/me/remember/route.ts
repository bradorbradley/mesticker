import { NextRequest, NextResponse } from "next/server";
import { orderFromKey } from "@/lib/me-link";
import { getCreation } from "@/lib/guests";

/** The cookie that keeps someone "logged in" to their page on this device (their private link key). */
const ME_COOKIE = "ms_me";

/** POST { k }: remember this page on this device. DELETE: forget it (log out). */
export async function POST(req: NextRequest) {
  const { k } = (await req.json().catch(() => ({}))) as { k?: string };
  const orderId = orderFromKey(k);
  if (!orderId || !(await getCreation(orderId))) return NextResponse.json({ error: "This link isn't valid" }, { status: 404 });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ME_COOKIE, String(k), { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  return res;
}
export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ME_COOKIE, "", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });
  // and the Google sign-in
  // the emailed start link (logged in with nothing made yet)
  res.cookies.set("ms_acct", "", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });
  for (const c of ["__Secure-authjs.session-token", "authjs.session-token", "__Secure-next-auth.session-token", "next-auth.session-token"]) res.cookies.set(c, "", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });
  return res;
}
