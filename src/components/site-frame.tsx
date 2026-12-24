"use client";

import { usePathname } from "next/navigation";

/** the booth (and its print and guest tools), the owner's admin and design studio: they keep the classic look */
export const CLASSIC = /^\/(booth|admin|studio)(\/|$)/;

/** Puts each page in its look: the brand kit, or the classic one with its own fonts (never loaded on customer pages). */
export default function SiteFrame({ children }: { children: React.ReactNode }) {
  const classic = CLASSIC.test(usePathname() ?? "");
  if (classic)
    return (
      <div className="look-classic">
        <link rel="stylesheet" precedence="default" href="https://fonts.googleapis.com/css2?family=Fredoka:wght@400;500;600;700&family=Nunito:wght@400;500;600;700;800&display=swap" />
        {children}
      </div>
    );
  return <>{children}</>;
}
