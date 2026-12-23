import { headers } from "next/headers";
import { notFound } from "next/navigation";
import MePage from "@/app/me/[k]/page";
import { meKey } from "@/lib/me-link";
import { orderFromSlug, slugBlocked, slugMiss } from "@/lib/page-slug";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your stickers · MeSticker", robots: { index: false, follow: false } };

/**
 * A friendly page link, mesticker.fun/<firstname>-<code>: the same page as /me/<key>, with the
 * friendly address kept in the bar. Unknown slugs are a 404, and misses are rate-limited per IP.
 */
export default async function SlugPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ paid?: string; payment_intent?: string; tab?: string; style?: string }> }) {
  const { slug } = await params;
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
  if (slugBlocked(ip)) notFound();
  const orderId = await orderFromSlug(slug).catch(() => null);
  if (!orderId) {
    slugMiss(ip);
    notFound();
  }
  return MePage({ params: Promise.resolve({ k: meKey(orderId) }), searchParams });
}
