"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Wordmark } from "@/components/brand";
import { CLASSIC } from "@/components/site-frame";
import { cn } from "@/lib/utils";

export default function Footer() {
  // the guest page and the owner's admin are apps with their own tab bar: no site footer under them
  const path = usePathname() ?? "";
  if (path.startsWith("/me/") || path.startsWith("/admin")) return null;
  const classic = CLASSIC.test(path);
  return (
    <footer className={cn("mt-16 border-t border-border", classic && "bg-background/50")}>
      <div className="mx-auto max-w-md px-6 py-8 flex flex-col gap-4 text-center">
        {classic ? <p className="font-display font-bold text-sm gradient-text">MeSticker</p> : <Wordmark className="mx-auto" />}
        <div className={cn("flex flex-wrap justify-center text-muted-foreground", classic ? "gap-x-4 gap-y-2 text-xs" : "gap-x-5 gap-y-1 text-[14px] [&>a]:inline-flex [&>a]:h-11 [&>a]:min-w-11 [&>a]:items-center [&>a]:justify-center")}>
          <Link href="/events" className="font-semibold text-primary hover:text-foreground">
            Book us for events
          </Link>
          <Link href="/privacy" className="hover:text-foreground">
            Privacy
          </Link>
          <Link href="/terms" className="hover:text-foreground">
            Terms
          </Link>
          <Link href="/refunds" className="hover:text-foreground">
            Refunds
          </Link>
          <Link href="/events/terms" className="hover:text-foreground">
            Event terms
          </Link>
          <Link href="/contact" className="hover:text-foreground">
            Contact
          </Link>
        </div>
        <p className={cn("text-muted-foreground", classic ? "text-[10px]" : "text-[13px]")}>
          © {new Date().getFullYear()} MeSticker · Made with care · Ships from the US
        </p>
      </div>
    </footer>
  );
}
