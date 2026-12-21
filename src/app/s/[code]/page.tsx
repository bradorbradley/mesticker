import { notFound, redirect } from "next/navigation";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import { getShare, shareSheetView } from "@/lib/sheet-share";
import { meKey, orderFromKey } from "@/lib/me-link";
import { studioOn } from "@/lib/studio";
import ClaimSheet from "@/components/claim-sheet";

export const dynamic = "force-dynamic";

async function load(code: string) {
  if (!studioOn()) return null;
  const share = await getShare(code).catch(() => null);
  if (!share) return null;
  const view = await shareSheetView(share.groupId).catch(() => null);
  return view ? { share, view } : null;
}

/** iMessage / WhatsApp show the sheet itself. */
export async function generateMetadata({ params }: { params: Promise<{ code: string }> }): Promise<Metadata> {
  const { code } = await params;
  const x = await load(code);
  const title = x ? `${x.share.senderName ?? "Someone"} made you a sticker sheet 🎉` : "MeSticker";
  return {
    title,
    description: "See it, change it, make more of yourself, and get it printed.",
    robots: { index: false, follow: false },
    openGraph: x ? { title, description: "Tap to see your stickers ✨", images: [{ url: x.view.sheetUrl }] } : undefined,
    twitter: x ? { card: "summary_large_image", title, images: [x.view.sheetUrl] } : undefined,
  };
}

/**
 * A sheet someone sent you: /s/<code>. Claim it with your first name + email (your account) and it's
 * on your own page, ready to change, remix and order. Opened again after it's claimed: this device
 * goes to that page; anyone else is asked to log in.
 */
export default async function SharePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const x = await load(code);
  if (!x) notFound();
  const device = orderFromKey((await cookies()).get("ms_me")?.value);
  if (x.share.claimedAt && x.share.recipientOrder && device === x.share.recipientOrder) redirect(`/me/${meKey(x.share.recipientOrder)}?tab=create`);
  return (
    <ClaimSheet
      code={code}
      from={x.share.senderName}
      name={x.share.name}
      hero={x.view.hero}
      sheetUrl={x.view.sheetUrl}
      claimed={!!x.share.claimedAt}
    />
  );
}
