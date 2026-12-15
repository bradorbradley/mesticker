import { notFound } from "next/navigation";
import { orderFromKey } from "@/lib/me-link";
import { listMailOrders, studioOn } from "@/lib/studio";
import { MAIL_ADMIN_ID, confirmStudioOrder } from "@/lib/studio-notify";
import MailQueue from "@/components/mail-queue";

export const dynamic = "force-dynamic";
export const metadata = { title: "Mail orders · MeSticker", robots: { index: false, follow: false } };

/** The owner's mail-order queue: paid sheets to print by hand and mail. Private link only. */
export default async function MailPage({ params }: { params: Promise<{ k: string }> }) {
  const { k } = await params;
  if (orderFromKey(k) !== MAIL_ADMIN_ID || !studioOn()) notFound();
  let orders = await listMailOrders();
  // checkouts still marked unpaid: ask Stripe (a guest may have paid and closed the tab)
  const pending = orders.filter((o) => o.status === "pending");
  if (pending.length) {
    await Promise.all(pending.map((o) => confirmStudioOrder(o.sessionId)));
    orders = await listMailOrders();
  }
  return <MailQueue k={k} orders={orders.filter((o) => o.status !== "pending")} />;
}
