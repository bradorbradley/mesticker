import { NextRequest, NextResponse } from "next/server";
import { auth, signIn } from "@/lib/auth";
import { meKey, orderFromKey } from "@/lib/me-link";
import { getCreation } from "@/lib/guests";
import { latestOrderForEmail, saveContact } from "@/lib/me-account";

export const dynamic = "force-dynamic";

const COOKIE = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/", maxAge: 60 * 60 * 24 * 365 };

/**
 * Continue with Google (the guest page's login). GET /api/me/google[?k=<page key>]
 * Not signed in yet: off to Google, and back here. Signed in (a verified Google email):
 *  - from a page (?k): their Google name + email are saved on that page (unlocks the reveal), back to it
 *  - else their newest page for that email (party sheets from any event included), on the Create tab
 *  - else a new visitor: the logged-in tabs on Create (the first photo makes their page with this email)
 * Either way the page is remembered on this phone (ms_me).
 */
export async function GET(req: NextRequest) {
  const k = req.nextUrl.searchParams.get("k");
  const session = await auth();
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) {
    const back = new URL(req.nextUrl.pathname + req.nextUrl.search, "https://mesticker.fun").toString();
    return signIn("google", { redirectTo: back });
  }
  const name = session?.user?.name?.trim() || null;
  const site = "https://mesticker.fun";

  const fromPage = orderFromKey(k);
  if (fromPage && (await getCreation(fromPage))) {
    await saveContact(fromPage, { name, email, phone: null, instagram: null, sms: false }).catch((e) => console.error("[me/google] save", e));
    const res = NextResponse.redirect(`${site}/me/${k}`);
    res.cookies.set("ms_me", String(k), COOKIE);
    return res;
  }
  const orderId = await latestOrderForEmail(email).catch(() => null);
  if (orderId) {
    const key = meKey(orderId);
    const res = NextResponse.redirect(`${site}/me/${key}?tab=create`);
    res.cookies.set("ms_me", key, COOKIE);
    return res;
  }
  // a new visitor: the logged-in tabs on Create (the first photo makes their page with this email)
  const res = NextResponse.redirect(`${site}/make`);
  res.cookies.set("ms_me", "", { ...COOKIE, maxAge: 0 });
  return res;
}
