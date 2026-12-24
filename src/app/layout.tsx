import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { AuthProvider } from "@/components/auth-provider";
import { PostHogProvider } from "@/components/posthog-provider";
import { CartProvider } from "@/lib/cart";
import Footer from "@/components/footer";
import SiteFrame from "@/components/site-frame";
import "./globals.css";

// The brand kit's three typefaces, cut down to the letters we use (11 to 18 KB each). Only the
// headline face is preloaded; Titan One loads when a big moment first uses it.
const baloo = localFont({ src: "../fonts/baloo-2-800.woff2", weight: "800", variable: "--font-baloo", display: "swap" });
const figtree = localFont({
  src: [
    { path: "../fonts/figtree-400.woff2", weight: "400" },
    { path: "../fonts/figtree-500.woff2", weight: "500" },
    { path: "../fonts/figtree-600.woff2", weight: "600" },
    { path: "../fonts/figtree-700.woff2", weight: "700" },
  ],
  variable: "--font-figtree",
  display: "swap",
  preload: false,
});
const titan = localFont({ src: "../fonts/titan-one-400.woff2", weight: "400", variable: "--font-titan", display: "swap", preload: false });

export const metadata: Metadata = {
  title: "MeSticker — Turn yourself into a cartoon sticker",
  description:
    "Upload a photo, pick a cartoon style, and get custom kiss-cut stickers shipped to your door. MeSticker, Chibi, Yellow Toon, Groovy, and more!",
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL || "https://mesticker.fun"
  ),
  openGraph: {
    title: "MeSticker — Turn yourself into a cartoon sticker",
    description:
      "Upload a photo, pick a cartoon style, and get real kiss-cut stickers shipped to your door!",
    url: "https://mesticker.fun",
    siteName: "MeSticker",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "MeSticker — Photo to cartoon sticker",
      },
    ],
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "MeSticker — Turn yourself into a cartoon sticker",
    description:
      "Upload a photo, pick a cartoon style, and get real kiss-cut stickers shipped to your door!",
    images: ["/og-image.png"],
    creator: "@brad_or_bradley",
  },
  icons: {
    icon: [
      { url: "/brand/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/brand/favicon-48.png", sizes: "48x48", type: "image/png" },
      { url: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: "/brand/apple-touch-icon.png",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#FFF1F6",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${baloo.variable} ${figtree.variable} ${titan.variable}`}>
      <body className="min-h-dvh bg-background antialiased font-body">
        <PostHogProvider>
          <AuthProvider>
            <CartProvider>
              <SiteFrame>
                {children}
                <Footer />
              </SiteFrame>
            </CartProvider>
          </AuthProvider>
        </PostHogProvider>
      </body>
    </html>
  );
}
