import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { auth } from "@/lib/auth";

/**
 * An account with no page yet (someone logged in by email before making anything): a signed,
 * expiring token for their email. Emailed as /start/<token>, then kept in the ms_acct cookie, so
 * /make shows them the logged-in tabs and their first photo makes a page with this email.
 */
export const ACCT_COOKIE = "ms_acct";
const secret = () => process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || process.env.MCP_SECRET || "";
const sign = (body: string) => createHmac("sha256", secret()).update(`acct:${body}`).digest("base64url").slice(0, 27);

export function acctToken(email: string, days: number): string {
  if (!secret()) throw new Error("No signing secret configured");
  const exp = Math.floor(Date.now() / 1000) + days * 86400;
  const body = `${Buffer.from(email.trim().toLowerCase()).toString("base64url")}.${exp.toString(36)}`;
  return `${body}.${sign(body)}`;
}

/** The email a token stands for, or null if it's forged, malformed or expired. */
export function emailFromAcctToken(t: unknown): string | null {
  if (typeof t !== "string" || t.length > 400 || !secret()) return null;
  const parts = decodeURIComponent(t).split(".");
  if (parts.length !== 3) return null;
  const body = `${parts[0]}.${parts[1]}`;
  const want = Buffer.from(sign(body));
  const got = Buffer.from(parts[2]);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  if (parseInt(parts[1], 36) * 1000 < Date.now()) return null;
  const email = Buffer.from(parts[0], "base64url").toString("utf8");
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/** Who's logged in on this device without a page: Google first, then an emailed start link. */
export async function loggedInAccount(): Promise<{ email: string; name: string | null; via: "google" | "email" } | null> {
  const session = await auth().catch(() => null);
  const g = session?.user?.email?.trim().toLowerCase();
  if (g) return { email: g, name: session?.user?.name?.trim() || null, via: "google" };
  const e = emailFromAcctToken((await cookies()).get(ACCT_COOKIE)?.value);
  return e ? { email: e, name: null, via: "email" } : null;
}
