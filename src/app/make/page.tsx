import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import MakeStart from "@/components/make-start";
import AccountStart from "@/components/account-start";
import { meKey, orderFromKey } from "@/lib/me-link";
import { loggedInAccount } from "@/lib/account-link";
import { latestOrderForEmail } from "@/lib/me-account";
import { SHEET_LIMIT } from "@/lib/studio";
import { lookQuery, wantedLook } from "@/lib/looks";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Make your sticker sheet · MeSticker",
  description: "Snap a selfie and see yourself as a sheet of cartoon stickers in seconds. We print it and mail it to you.",
};

/**
 * The website's front door: snap a selfie (or upload a photo) and your sheet starts drawing.
 * Logged in (Google, an emailed start link, or a page remembered on this device): their page, on Create;
 * logged in with nothing made yet: the same three tabs, on Create.
 * ?look= / ?idea=: the style they tapped on the home page, kept all the way into the sheet.
 */
export default async function MakePage({ searchParams }: { searchParams: Promise<{ new?: string; look?: string; style?: string; idea?: string }> }) {
  const sp = await searchParams;
  const look = wantedLook(sp);
  const q = look ? `&${lookQuery(look)}` : "";
  const acct = await loggedInAccount().catch(() => null);
  if (acct) {
    const orderId = await latestOrderForEmail(acct.email).catch(() => null);
    if (orderId) redirect(`/me/${meKey(orderId)}?tab=create${q}`);
    return <AccountStart look={look} name={acct.name} email={acct.email} via={acct.via} left={SHEET_LIMIT} />;
  }
  const k = (await cookies()).get("ms_me")?.value;
  if (k && !sp.new && orderFromKey(k)) redirect(`/me/${k}?tab=create${q}`);
  return <MakeStart look={look} />;
}
