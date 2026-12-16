import { getStripe } from "@/lib/stripe";
import { claimStudioAlert, markStudioPaid } from "@/lib/studio";
import { sendAlert } from "@/lib/alerts";
import { LEGAL } from "@/lib/legal";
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
export async function confirmStudioOrder(sessionId: string): Promise<boolean> {
  if (!process.env.STRIPE_SECRET_KEY || !sessionId.startsWith("cs_")) return false;
  try {
    const s = await getStripe().checkout.sessions.retrieve(sessionId);
    if (s.payment_status !== "paid" || s.metadata?.kind !== "studio") return false;
    const loose = s as unknown as { collected_information?: { shipping_details?: Ship }; shipping_details?: Ship };
    const ship = loose.collected_information?.shipping_details ?? loose.shipping_details;
    await markStudioPaid(sessionId, ship ? { name: ship.name ?? undefined, address: ship.address ?? undefined } : null, s.amount_total ?? null);
    // no email on the guest yet: keep the one they paid with, so their sheets are tied to them
    const paidEmail = s.customer_details?.email;
    const orderId = s.metadata?.orderId;
    if (paidEmail && orderId) {
      const c = await getCreation(orderId).catch(() => null);
      const g = c?.guestId ? await getGuest(c.guestId).catch(() => null) : null;
      if (!g || !hasEmail(g.email)) await setGuestEmail(orderId, { email: paidEmail, name: ship?.name ?? undefined, marketing: false }).catch(() => {});
    }
    const first = await claimStudioAlert(sessionId);
    if (first) {
      const a = ship?.address ?? {};
      const address = [ship?.name, a.line1, a.line2, [a.city, a.state, a.postal_code].filter(Boolean).join(" ")].filter(Boolean).join("\n");
      const text = `New mail order: ${first.sheets} sheet${first.sheets === 1 ? "" : "s"} ($${((s.amount_total ?? 0) / 100).toFixed(2)}).\nPrint it here: ${mailAdminUrl()}\nCustomer: ${s.customer_details?.email ?? ""}\nShip to:\n${address}`;
      await sendAlert({ level: "info", title: "MeSticker mail order", message: text });
      const key = process.env.RESEND_API_KEY;
      const from = process.env.BOOTH_EMAIL_FROM || process.env.GUEST_EMAIL_FROM;
      if (key && from) {
        await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from, to: [process.env.OWNER_EMAIL || LEGAL.email], subject: `New mail order: ${first.sheets} sheet${first.sheets === 1 ? "" : "s"}`, text }),
        }).catch(() => {});
      }
    }
    return true;
  } catch (e) {
    console.error("[studio] confirm failed:", e);
    return false;
  }
}
