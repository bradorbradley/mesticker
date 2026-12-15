import { notFound } from "next/navigation";
import { orderFromKey } from "@/lib/me-link";
import { creationsOf, getCreation, getGuest, hasEmail } from "@/lib/guests";
import { getPartyEvent } from "@/lib/party-events";
import { STUDIO_LIMIT, studioOn, studioPhoto, studioStickers } from "@/lib/studio";
import { confirmStudioOrder } from "@/lib/studio-notify";
import MeStudio from "@/components/me-studio";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your stickers · MeSticker", robots: { index: false, follow: false } };

/** A guest's private page: their event stickers and sheets, plus a studio to make and order more. */
export default async function MePage({ params, searchParams }: { params: Promise<{ k: string }>; searchParams: Promise<{ paid?: string }> }) {
  const { k } = await params;
  const { paid } = await searchParams;
  const orderId = orderFromKey(k);
  const creation = orderId ? await getCreation(orderId) : null;
  if (!orderId || !creation) notFound();
  const guest = creation.guestId ? await getGuest(creation.guestId) : null;
  const all = guest ? await creationsOf(guest.id) : [creation];
  const made = studioOn() ? await studioStickers(guest?.id ?? null, orderId).catch(() => []) : [];
  const paidOk = paid ? await confirmStudioOrder(paid) : false;
  return (
    <MeStudio
      k={k}
      name={guest?.name?.split(" ")[0] ?? null}
      hasAccount={!!guest && hasEmail(guest.email)}
      photoUrl={(studioOn() ? await studioPhoto(orderId).catch(() => null) : null) ?? creation.photoUrl}
      events={all.map((c) => ({
        orderId: c.orderId,
        event: getPartyEvent(c.event)?.name ?? "MeSticker booth",
        date: c.createdAt,
        sheets: c.sheets,
        stickers: c.stickers,
        hero: c.stickerUrl,
      }))}
      made={made.map((m) => ({ url: m.url, style: m.style, bonus: m.bonus }))}
      limit={STUDIO_LIMIT}
      paid={paidOk}
    />
  );
}
