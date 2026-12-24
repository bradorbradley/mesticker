import type { MetadataRoute } from "next";
import { USE_CASES } from "@/components/home/use-cases";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.NEXT_PUBLIC_APP_URL || "https://mesticker.fun";
  return [
    { url: `${base}/`, changeFrequency: "weekly", priority: 1.0 },
    { url: `${base}/pets`, changeFrequency: "weekly", priority: 0.9 },
    ...USE_CASES.filter((u) => u.href !== "/pets").map((u) => ({ url: `${base}${u.href}`, changeFrequency: "monthly" as const, priority: 0.8 })),
    { url: `${base}/events`, changeFrequency: "monthly", priority: 0.9 },
    { url: `${base}/events/terms`, changeFrequency: "yearly", priority: 0.3 },
    // Legal
    { url: `${base}/privacy`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/terms`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/refunds`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/contact`, changeFrequency: "yearly", priority: 0.4 },
  ];
}
