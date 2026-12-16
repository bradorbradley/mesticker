import { notFound } from "next/navigation";
import { orderFromKey } from "@/lib/me-link";
import { creationsOf, getCreation, getGuest, hasEmail } from "@/lib/guests";
import { getPartyEvent } from "@/lib/party-events";
import { SHEET_LIMIT, guestPhotos, sheetsLeft, studioOn, studioPhoto, studioSheets, studioStickers } from "@/lib/studio";
import { confirmStudioOrder } from "@/lib/studio-notify";
import MeStudio from "@/components/me-studio";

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
  const previews = on ? await studioStickers(guest?.id ?? null, orderId).catch(() => []) : [];
  const sheets = on && guest ? await studioSheets(guest.id).catch(() => []) : [];
  const photos = on && guest ? await guestPhotos(guest.id).catch(() => []) : [];
  const left = on && guest ? await sheetsLeft(guest.id).catch(() => null) : null;
  return (
    <MeStudio
      k={k}
      name={guest?.name?.split(" ")[0] ?? null}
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
      previews={previews.filter((m) => m.bonus && m.style).map((m) => ({ look: m.style!, url: m.url }))}
      sheets={sheets}
      photos={photos}
      left={left ? Math.max(0, left.allowed - left.used) : SHEET_LIMIT}
      paid={paidOk}
    />
  );
}
