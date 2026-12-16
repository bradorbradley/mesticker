import { orderFromKey } from "@/lib/me-link";
import { getCreation, getGuest, hasEmail, type Creation } from "@/lib/guests";

/** The guest behind a /me link, if they've added their email (needed to make and save sheets). */
export async function studioGuest(k: unknown): Promise<{ orderId: string; creation: Creation; guestId: string; email: string } | { error: string; status: number }> {
  const orderId = orderFromKey(k);
  const creation = orderId ? await getCreation(orderId) : null;
  if (!orderId || !creation?.guestId) return { error: "This link isn't valid", status: 404 };
  const guest = await getGuest(creation.guestId);
  if (!guest || !hasEmail(guest.email)) return { error: "Add your email first", status: 403 };
  return { orderId, creation, guestId: guest.id, email: guest.email };
}
