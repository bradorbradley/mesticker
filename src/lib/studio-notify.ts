import { tellChatPaid } from "@/lib/ig/paid";
import { bringAlong } from "@/lib/me-account";
import { getStripe } from "@/lib/stripe";
import { claimStudioAlert, markStudioPaid, paidBefore } from "@/lib/studio";
import { trackPaid } from "@/lib/track-server";
import { tellOwner } from "@/lib/owner-alert";
import { meKey } from "@/lib/me-link";
import { getCreation, getGuest, hasEmail, setGuestEmail } from "@/lib/guests";

/** The owner's private mail-order queue, where paid sheets wait to be printed and marked shipped. */
export const MAIL_ADMIN_ID = "mail-orders-admin";
export const mailAdminUrl = () => `https://mesticker.fun/booth/mail/${meKey(MAIL_ADMIN_ID)}`;

type Ship = { name?: string | null; address?: Record<string, string | null> | null } | null | undefined;

/**
 * After a studio checkout: if Stripe says it's paid, mark it paid in the mail queue (with the
 * shipping address) and tell the owner once. Returns whether it's paid. Safe to call repeatedly.
 */
export async function confirmStudioOrder(sessionId: string, forOrder?: string): Promise<boolean> {
  if (!process.env.STRIPE_SECRET_KEY || !/^(cs|pi)_/.test(sessionId)) return false;
  try {
    // Stripe Checkout (redirect) or the in-page PaymentIntent: the same facts from either
    let paid: { ship: Ship; email: string | null; amount: number | null; orderId: string | undefined; meta: Record<string, string> | null };
    if (sessionId.startsWith("pi_")) {
      const pi = await getStripe().paymentIntents.retrieve(sessionId, { expand: ["latest_charge"] });
      if (pi.status !== "succeeded" || pi.metadata?.kind !== "studio") return false;
      if (forOrder && pi.metadata.orderId !== forOrder) return false;
      const charge = pi.latest_charge && typeof pi.latest_charge === "object" ? pi.latest_charge : null;
      const ship = pi.shipping ?? (charge?.shipping as Ship) ?? null;
      paid = { ship: ship ? { name: ship.name ?? undefined, address: (ship.address as Record<string, string | null>) ?? undefined } : null, email: pi.receipt_email ?? charge?.billing_details?.email ?? null, amount: pi.amount_received ?? pi.amount, orderId: pi.metadata.orderId, meta: pi.metadata };
    } else {
      const s = await getStripe().checkout.sessions.retrieve(sessionId);
      if (s.payment_status !== "paid" || s.metadata?.kind !== "studio") return false;
      const loose = s as unknown as { collected_information?: { shipping_details?: Ship }; shipping_details?: Ship };
      const ship = loose.collected_information?.shipping_details ?? loose.shipping_details;
      paid = { ship: ship ? { name: ship.name ?? undefined, address: ship.address ?? undefined } : null, email: s.customer_details?.email ?? null, amount: s.amount_total ?? null, orderId: s.metadata?.orderId, meta: s.metadata };
    }
    const ship = paid.ship;
    await markStudioPaid(sessionId, ship ? { name: ship.name ?? undefined, address: ship.address ?? undefined } : null, paid.amount);
    // no email on the guest yet: keep the one they paid with, so their sheets are tied to them
    const paidEmail = paid.email;
    const orderId = paid.orderId;
    if (paidEmail && orderId) {
      const c = await getCreation(orderId).catch(() => null);
      const g = c?.guestId ? await getGuest(c.guestId).catch(() => null) : null;
      if (!g || !hasEmail(g.email)) await setGuestEmail(orderId, { email: paidEmail, name: ship?.name ?? undefined, marketing: false }).catch(() => {});
      const now = (await getCreation(orderId).catch(() => null))?.guestId;
      if (now && now !== c?.guestId) await bringAlong(orderId, now).catch((e) => console.error("[studio] bring sheets along", e));
    }
    const first = await claimStudioAlert(sessionId);
    if (first) {
      const reorder = await paidBefore(sessionId).catch(() => false);
      await trackPaid({ meta: paid.meta, amount: paid.amount ?? 0, sheets: first.sheets, reorder, fallbackId: first.queueId });
      const a = ship?.address ?? {};
      const address = [ship?.name, a.line1, a.line2, [a.city, a.state, a.postal_code].filter(Boolean).join(" ")].filter(Boolean).join("\n");
      const text = `New mail order: ${first.sheets} sheet${first.sheets === 1 ? "" : "s"} ($${((paid.amount ?? 0) / 100).toFixed(2)}).\nPrint it here: ${mailAdminUrl()}\nCustomer: ${paidEmail ?? ""}\nShip to:\n${address}`;
      await tellOwner({ title: "MeSticker mail order", subject: `New mail order: ${first.sheets} sheet${first.sheets === 1 ? "" : "s"}`, text });
      if (orderId) await tellChatPaid(orderId, first.sheets).catch((e) => console.error("[studio] tell chat", e instanceof Error ? e.message : e));
    }
    return true;
  } catch (e) {
    console.error("[studio] confirm failed:", e);
    return false;
  }
}
