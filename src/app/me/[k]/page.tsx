import { notFound } from "next/navigation";
import { orderFromKey } from "@/lib/me-link";
import { creationsOf, getCreation, getGuest, hasEmail } from "@/lib/guests";
import { getPartyEvent } from "@/lib/party-events";
import { SHEET_LIMIT, guestPhotos, sheetsLeft, studioOn, studioPhoto, studioSheets } from "@/lib/studio";
import { confirmStudioOrder } from "@/lib/studio-notify";
import MeStudio from "@/components/me-studio";
import { getGift, giftStillFree } from "@/lib/gifts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your stickers · MeSticker", robots: { index: false, follow: false } };

/** A guest's private page: their party sheets and the sheets they've made, plus a studio to make and order more. */
export default async function MePage({ params, searchParams }: { params: Promise<{ k: string }>; searchParams: Promise<{ paid?: string }> }) {
  const { k } = await params;
  const { paid } = await searchParams;
  const orderId = orderFromKey(k);
  const creation = orderId ? await getCreation(orderId) : null;
  if (!orderId || !creation) notFound();
  const guest = creation.guestId ? await getGuest(creation.guestId) : null;
  const all = guest ? await creationsOf(guest.id) : [creation];
  const on = studioOn();
  const paidOk = paid ? await confirmStudioOrder(paid) : false;
  const sheets = on ? await studioSheets(guest?.id ?? `order:${orderId}`, orderId).catch(() => []) : [];
  const photos = on && guest ? await guestPhotos(guest.id).catch(() => []) : [];
  const left = on && guest ? await sheetsLeft(guest.id).catch(() => null) : null;
  const gift = on ? await getGift(orderId).catch(() => null) : null;
  const giftFree = gift ? await giftStillFree(gift) : false;
  return (
    <MeStudio
      gift={gift ? { from: gift.from, free: giftFree, name: gift.name, sheetId: gift.sheetId ?? null, videoUrl: gift.videoUrl ?? null } : null}
      k={k}
      name={guest?.name?.split(" ")[0] ?? gift?.name ?? null}
      hasAccount={!!guest && hasEmail(guest.email)}
      photoUrl={(on ? await studioPhoto(orderId).catch(() => null) : null) ?? creation.photoUrl}
      events={all.map((c) => ({
        orderId: c.orderId,
        event: getPartyEvent(c.event)?.name ?? "MeSticker booth",
        date: c.createdAt,
        sheets: c.sheets,
        stickers: c.stickers,
        hero: c.stickerUrl,
      }))}
      sheets={sheets}
      photos={photos}
      left={left ? Math.max(0, left.allowed - left.used) : SHEET_LIMIT}
      paid={paidOk}
    />
  );
}
