import { orderFromKey } from "@/lib/me-link";
import { getCreation, getGuest, hasEmail, type Creation } from "@/lib/guests";

/** Who a /me link belongs to: their guest record if there is one, else the booth order itself. */
export async function linkOwner(k: unknown): Promise<{ orderId: string; creation: Creation; ownerId: string; guestId: string | null; email: string | null } | { error: string; status: number }> {
  const orderId = orderFromKey(k);
  const creation = orderId ? await getCreation(orderId) : null;
  if (!orderId || !creation) return { error: "This link isn't valid", status: 404 };
  const guest = creation.guestId ? await getGuest(creation.guestId) : null;
  return { orderId, creation, ownerId: guest?.id ?? `order:${orderId}`, guestId: guest?.id ?? null, email: guest && hasEmail(guest.email) ? guest.email : null };
}

/** The guest behind a /me link, if they've added their email (needed to make their own sheets). */
export async function studioGuest(k: unknown): Promise<{ orderId: string; creation: Creation; guestId: string; email: string } | { error: string; status: number }> {
  const o = await linkOwner(k);
  if ("error" in o) return o;
  if (!o.guestId) return { error: "This link isn't valid", status: 404 };
  if (!o.email) return { error: "Add your email first", status: 403 };
  return { orderId: o.orderId, creation: o.creation, guestId: o.guestId, email: o.email };
}

/**
 * The link's owner for the guest page, plus who else their things may belong to (made on this
 * link before the account existed), and whether they've given a phone or email yet.
 */
export async function pageOwner(k: unknown) {
  const o = await linkOwner(k);
  if ("error" in o) return o;
  const { contactOf } = await import("@/lib/me-account");
  const contact = o.guestId ? await contactOf(o.guestId).catch(() => null) : null;
  const ownerIds = Array.from(new Set([o.ownerId, `order:${o.orderId}`]));
  return { ...o, ownerIds, contact, hasContact: !!(contact?.phone || contact?.email) };
}
