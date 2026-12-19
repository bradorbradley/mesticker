import FindMine from "@/components/find-mine";

export const metadata = { title: "My stickers · MeSticker", robots: { index: false, follow: false } };

/** Back to your stickers with your phone number (a texted code). */
export default function MinePage() {
  return <FindMine />;
}
