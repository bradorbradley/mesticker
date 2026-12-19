import { notFound } from "next/navigation";
import { designAuthorized } from "@/lib/design-studio-auth";
import { designOn } from "@/lib/design-studio";
import DesignStudio from "@/components/design-studio";

export const dynamic = "force-dynamic";
export const metadata = { title: "Design studio · MeSticker", robots: { index: false, follow: false } };

/** The owner's design studio for custom gift sheets. Private link only. */
export default async function StudioPage({ params }: { params: Promise<{ k: string }> }) {
  const { k } = await params;
  if (!designAuthorized(k) || !designOn()) notFound();
  return <DesignStudio k={k} />;
}
