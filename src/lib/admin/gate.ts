/**
 * Who may open /admin, as plain functions (no imports, so they're tested on their own).
 * Everything fails closed: no list, no email or no origin means no.
 */

const list = (v: string | undefined) => (v ?? "").split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+$/.test(e));

/** ADMIN_EMAILS (comma separated) when set, else the address the owner's emails already go to. */
export function ownerEmails(env: { ADMIN_EMAILS?: string; OWNER_EMAIL?: string }, fallback: string): string[] {
  if (env.ADMIN_EMAILS?.trim()) return list(env.ADMIN_EMAILS);
  const owner = list(env.OWNER_EMAIL);
  return owner.length ? owner : list(fallback);
}

export function isOwner(email: string | null | undefined, owners: string[]): boolean {
  const e = email?.trim().toLowerCase();
  return !!e && owners.includes(e);
}

/** A change must come from our own page: the browser's Origin has to be this very host. */
export function sameOrigin(h: { get(name: string): string | null }): boolean {
  const site = h.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0].trim().toLowerCase();
  const origin = h.get("origin");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host;
  } catch {
    return false;
  }
}
