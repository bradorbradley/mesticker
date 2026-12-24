import FindMine from "@/components/find-mine";
import { guestEmailReady } from "@/lib/guest-email";

export const metadata = { title: "My stickers · MeSticker", robots: { index: false, follow: false } };

export const dynamic = "force-dynamic";

/** Back to your stickers: Continue with Google, or an emailed link once email is set up. */
export default async function MinePage({ searchParams }: { searchParams: Promise<{ error?: string; expired?: string }> }) {
  const { error, expired } = await searchParams;
  return <FindMine emailReady={guestEmailReady()} problem={error ? "google" : expired ? "expired" : null} />;
}
