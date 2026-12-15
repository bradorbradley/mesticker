import { getStripe } from "@/lib/stripe";
import { claimStudioAlert } from "@/lib/studio";
import { sendAlert } from "@/lib/alerts";
import { LEGAL } from "@/lib/legal";

type Ship = { name?: string | null; address?: Record<string, string | null> | null } | null | undefined;

/**
 * After a studio checkout: if Stripe says it's paid, tell the owner once (who, what, where to mail).
 * Returns whether it's paid. Safe to call on every page load.
 */
export async function confirmStudioOrder(sessionId: string): Promise<boolean> {
  if (!process.env.STRIPE_SECRET_KEY || !sessionId.startsWith("cs_")) return false;
  try {
    const s = await getStripe().checkout.sessions.retrieve(sessionId);
    if (s.payment_status !== "paid" || s.metadata?.kind !== "studio") return false;
    const first = await claimStudioAlert(sessionId);
    if (first) {
      const loose = s as unknown as { collected_information?: { shipping_details?: Ship }; shipping_details?: Ship };
      const ship = loose.collected_information?.shipping_details ?? loose.shipping_details;
      const a = ship?.address ?? {};
      const address = [ship?.name, a.line1, a.line2, [a.city, a.state, a.postal_code].filter(Boolean).join(" ")].filter(Boolean).join("\n");
      const text = `New mail order: ${first.sheets} sheet${first.sheets === 1 ? "" : "s"} ($${((s.amount_total ?? 0) / 100).toFixed(2)}).\nPrint queue order: ${first.queueId}\nCustomer: ${s.customer_details?.email ?? ""}\nShip to:\n${address}`;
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
