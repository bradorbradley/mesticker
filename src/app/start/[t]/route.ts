import { NextRequest, NextResponse } from "next/server";
import { ACCT_COOKIE, acctToken, emailFromAcctToken } from "@/lib/account-link";
import { latestOrderForEmail } from "@/lib/me-account";
import { meKey } from "@/lib/me-link";

export const dynamic = "force-dynamic";

const SITE = "https://mesticker.fun";
const COOKIE = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/", maxAge: 60 * 60 * 24 * 365 };

/**
 * The "start your stickers" link from a login email for an address with no page yet.
 * A page made since then: straight to it. Otherwise: logged in on this phone (ms_acct), on to the tabs.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ t: string }> }) {
  const { t } = await params;
  const email = emailFromAcctToken(t);
  if (!email) return NextResponse.redirect(`${SITE}/mine?expired=1`);
  const orderId = await latestOrderForEmail(email).catch(() => null);
  if (orderId) {
    const key = meKey(orderId);
    const res = NextResponse.redirect(`${SITE}/me/${key}?tab=create`);
    res.cookies.set("ms_me", key, COOKIE);
    return res;
  }
  const res = NextResponse.redirect(`${SITE}/make`);
  res.cookies.set(ACCT_COOKIE, acctToken(email, 365), COOKIE);
  res.cookies.set("ms_me", "", { ...COOKIE, maxAge: 0 });
  return res;
}
