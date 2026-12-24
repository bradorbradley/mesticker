import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { loggedInAccount } from "@/lib/account-link";
import { orderFromKey } from "@/lib/me-link";
import { creationsOf, getCreation, getGuest, hasEmail } from "@/lib/guests";
import { getPartyEvent } from "@/lib/party-events";
import { SHEET_LIMIT, guestPhotos, printedByPreview, sheetsLeft, studioOn, studioPhoto, studioSheets } from "@/lib/studio";
import { getProject } from "@/lib/design-studio";
import { getOrder } from "@/lib/booth-queue";
import { confirmStudioOrder } from "@/lib/studio-notify";
import { wantedLook } from "@/lib/looks";
import { bringAlong, contactOf, guestIdsForEmail, partyPageInfo, sheetsExtras, stylesOf } from "@/lib/me-account";
import StickerHome, { type HomeSheet, type PartySheetCard } from "@/components/sticker-home";
import { getGift, giftStillFree } from "@/lib/gifts";
import { sharesOf, shareUrl } from "@/lib/sheet-share";
import { pageUrl } from "@/lib/page-slug";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your stickers · MeSticker", robots: { index: false, follow: false } };

/**
 * A guest's private page: their sheet with Buy, other styles to try, and everything they've made.
 * Booth links open on their party sheet, invite links on the sheet made for them, and links from
 * mesticker.fun/make start drawing their first sheet right away.
 */
export default async function MePage({ params, searchParams }: { params: Promise<{ k: string }>; searchParams: Promise<{ paid?: string; payment_intent?: string; tab?: string; style?: string; look?: string; idea?: string }> }) {
  const { k } = await params;
  const sp = await searchParams;
  // ?paid=cs_… after Stripe Checkout; ?paid=pi_…&payment_intent=pi_… after an in-page payment that needed a bank check
  const paid = sp.payment_intent ?? sp.paid;
  const orderId = orderFromKey(k);
  // first: paying can move the page to the account with that email
  const paidOk = paid && orderId ? await confirmStudioOrder(paid, orderId) : false;
  const creation = orderId ? await getCreation(orderId) : null;
  if (!orderId || !creation) notFound();
  const guest = creation.guestId ? await getGuest(creation.guestId) : null;
  // the same person at several events (one guest record each): all their party sheets on one page
  const sameEmail = guest && hasEmail(guest.email) ? await guestIdsForEmail(guest.email).catch(() => [guest.id]) : guest ? [guest.id] : [];
  const all = guest ? Array.from(new Map((await Promise.all(sameEmail.map((id) => creationsOf(id)))).flat().map((c) => [c.orderId, c])).values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : [creation];
  const on = studioOn();
  const ownerId = guest?.id ?? `order:${orderId}`;
  const ownerIds = Array.from(new Set([ownerId, `order:${orderId}`]));
  if (on && guest) await bringAlong(orderId, guest.id).catch((e) => console.error("[me] bring sheets along", e));
  const raw = on ? await studioSheets(ownerId, orderId).catch(() => []) : [];
  const extras = on ? await sheetsExtras(raw.map((s) => s.id)).catch(() => new Map()) : new Map();
  // printed: their mail orders that went to the printer, plus a studio sheet's own prints
  const printedMail = on ? await printedByPreview(ownerIds).catch(() => new Map<string, number>()) : new Map<string, number>();
  const projIds = [...new Set(raw.map((s) => s.projectId).filter((x): x is number => !!x))];
  const projPrinted = new Map((await Promise.all(projIds.map((id) => getProject(id).catch(() => null)))).filter(Boolean).map((p) => [p!.id, p!.printed]));
  const sheets: HomeSheet[] = raw.map((s) => {
    const x = extras.get(s.id);
    return { id: s.id, look: s.look, label: s.label, photoUrl: s.photoUrl, hero: s.hero, poses: s.poses, sheetUrl: s.sheetUrl, title: x?.title ?? null, theme: x?.theme ?? null, styleId: x?.styleId ?? null, createdAt: s.createdAt, groupId: s.groupId, active: s.active, feedback: s.feedback ?? null, projectId: s.projectId ?? null, printed: (s.sheetUrl ? printedMail.get(s.sheetUrl) ?? 0 : 0) + (s.look === "gift" && s.projectId ? projPrinted.get(s.projectId) ?? 0 : 0) };
  });
  const partyAll = all.filter((c) => c.event !== "web" && c.event !== "gift" && c.sheets[0]);
  const printedParty = new Map((await Promise.all(partyAll.map(async (c) => [c.orderId, (await getOrder(c.orderId).catch(() => null))?.status === "done" ? 1 : 0] as const))));
  const pinfo = on ? await partyPageInfo(partyAll.map((c) => c.orderId)).catch(() => new Map()) : new Map();
  const party: PartySheetCard[] = partyAll
    .filter((c) => !pinfo.get(c.orderId)?.hidden)
    .map((c) => ({ orderId: c.orderId, url: c.sheets[0], event: pinfo.get(c.orderId)?.label ?? getPartyEvent(c.event)?.name ?? "Party sheet", photo: c.photoUrl ?? null, hero: c.stickerUrl ?? null, printed: printedParty.get(c.orderId) ?? 0 }));
  const photos = on ? (await Promise.all(ownerIds.map((id) => guestPhotos(id).catch(() => [])))).flat() : [];
  const styles = on ? await stylesOf(ownerIds).catch(() => []) : [];
  const left = on ? await sheetsLeft(ownerId).catch(() => null) : null;
  const contact = guest ? await contactOf(guest.id).catch(() => null) : null;
  // signed in on this phone: never ask who they are on a page they started themselves
  const who = !(contact?.phone || contact?.email) && creation.event === "web" ? await loggedInAccount().catch(() => null) : null;
  const gift = on ? await getGift(orderId).catch(() => null) : null;
  const giftFree = gift ? await giftStillFree(gift) : false;
  // the sheets they've sent to the people on them (only theirs: a copy they received is a different group)
  const groups = [...new Set(raw.map((s) => s.groupId))];
  const shares = on ? (await sharesOf(groups).catch(() => [])).filter((x) => ownerIds.includes(x.senderOwner)).map((x) => ({ groupId: x.groupId, name: x.name, url: shareUrl(x.code), text: `${x.name}! ${x.senderName ? `${x.senderName} made` : "I made"} you a sticker sheet 🎉 See it and make more: ${shareUrl(x.code)}`, claimed: !!x.claimedAt })) : [];
  // their friendly link (mesticker.fun/<name>-<code>), made the first time the page opens
  const myLink = await pageUrl(orderId, guest?.name ?? gift?.name ?? null).catch(() => null);
  const linkPhoto = (on ? await studioPhoto(orderId).catch(() => null) : null) ?? creation.photoUrl;
  return (
    <StickerHome
      k={k}
      name={guest?.name?.split(" ")[0] ?? gift?.name ?? who?.name?.split(" ")[0] ?? null}
      hasAccount={!!(contact?.phone || contact?.email || who)}
      email={contact?.email ?? who?.email ?? null}
      instagram={contact?.instagram ?? null}
      linkPhoto={linkPhoto}
      sheets={sheets}
      party={party}
      photos={Array.from(new Set(photos))}
      styles={styles}
      left={left ? Math.max(0, left.allowed - left.used) : SHEET_LIMIT}
      paid={paidOk}
      start={!sheets.length && !party.length}
      tab={sp.tab ?? null}
      google={(await auth().catch(() => null))?.user?.email ?? null}
      landParty={creation.event !== "web" && creation.event !== "gift" && party.some((c) => c.orderId === orderId) ? orderId : null}
      shares={shares}
      startLook={wantedLook(sp)}
      myLink={myLink}
      gift={gift ? { from: gift.from, free: giftFree, sheetId: gift.sheetId ?? null, videoUrl: gift.videoUrl ?? null } : null}
    />
  );
}
