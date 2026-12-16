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
