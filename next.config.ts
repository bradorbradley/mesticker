import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // lets two dev servers run side by side (NEXT_DIST_DIR=.next-b)
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // short link for the party QR code
  async redirects() {
    return [
      // a printed sheet's QR holds an uppercase link (smaller code): /Q/ABC → /q/ABC
      { source: "/Q/:code", destination: "/q/:code", permanent: false },
      { source: "/christmascarol", destination: "/booth/christmascarol", permanent: false },
      { source: "/hanukkah", destination: "/booth/hanukkah", permanent: false },
      { source: "/kaborymas", destination: "/booth/kaborymas", permanent: false },
      { source: "/", has: [{ type: "host", value: "kaborymas.mesticker.fun" }], destination: "/booth/kaborymas", permanent: false },
      // birthright.mesticker.fun opens the Hanukkah party's booth
      { source: "/", has: [{ type: "host", value: "birthright.mesticker.fun" }], destination: "/booth/hanukkah", permanent: false },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**",
      },
    ],
  },
};

export default nextConfig;
