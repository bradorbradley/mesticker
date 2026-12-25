import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import "../admin.css";
import AdminDemo from "@/components/admin/demo";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "MeSticker Admin, tryout", robots: { index: false, follow: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#FFF1F6" };

/** The admin with made-up people and numbers, to look at a change before it's live. Not on the real site. */
export default function DemoPage() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return <AdminDemo />;
}
