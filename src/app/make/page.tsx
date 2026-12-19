import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import MakeStart from "@/components/make-start";
import { orderFromKey } from "@/lib/me-link";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Make your sticker sheet · MeSticker",
  description: "Snap a selfie and see yourself as a sheet of cartoon stickers in seconds. We print it and mail it to you.",
};

/**
 * The website's front door: snap a selfie (or upload a photo) and your sheet starts drawing.
 * Someone already logged in on this device goes to their own page, on the Create tab.
 */
export default async function MakePage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const sp = await searchParams;
  const k = (await cookies()).get("ms_me")?.value;
  if (k && !sp.new && orderFromKey(k)) redirect(`/me/${k}?tab=create`);
  return <MakeStart />;
}
