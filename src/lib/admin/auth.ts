import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { LEGAL } from "@/lib/legal";
import { isOwner, ownerEmails, sameOrigin } from "./gate";

/**
 * The owner's login for /admin: the site's Google sign-in (verified emails only) plus a list of
 * who's allowed. ADMIN_EMAILS in Vercel (comma separated), else OWNER_EMAIL, else the business address.
 * Every admin page and API asks here; any error means no.
 */
export async function whoIsIt(): Promise<{ email: string | null; owner: boolean }> {
  try {
    const email = (await auth())?.user?.email?.trim().toLowerCase() || null;
    return { email, owner: isOwner(email, ownerEmails(process.env as Record<string, string | undefined>, LEGAL.email)) };
  } catch (e) {
    console.error("[admin] sign-in check failed:", e instanceof Error ? e.message : e);
    return { email: null, owner: false };
  }
}

const NO_STORE = { "Cache-Control": "private, no-store" };
export const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: NO_STORE });

/** Null when it's the owner; otherwise the answer to send back. Changes (POST) must come from our own page. */
export async function denied(req: NextRequest): Promise<NextResponse | null> {
  const { email, owner } = await whoIsIt();
  if (!owner) return reply({ error: email ? "This account can't open the admin." : "Please sign in." }, email ? 403 : 401);
  if (req.method !== "GET" && (!sameOrigin(req.headers) || !req.headers.get("content-type")?.startsWith("application/json"))) return reply({ error: "Open the admin page and try again." }, 403);
  return null;
}
