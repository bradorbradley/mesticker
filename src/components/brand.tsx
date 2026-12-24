import { cn } from "@/lib/utils";

/* eslint-disable @next/next/no-img-element */

/** The wordmark, 80px wide and up. Never recolour, stretch or retype it. */
export function Wordmark({ className }: { className?: string }) {
  return <img src="/brand/wordmark-260.webp" srcSet="/brand/wordmark-260.webp 260w, /brand/wordmark-400.webp 400w" sizes="122px" width={122} height={44} alt="MeSticker" className={cn("h-[44px] w-[122px]", className)} />;
}

/** The logo standing on the rings it comes from: the home page's hero. */
export function LogoOnBullseye({ className }: { className?: string }) {
  return (
    <div className={cn("relative aspect-square", className)}>
      <div className="ms-target absolute inset-0" />
      <img
        src="/brand/logo-480.webp"
        srcSet="/brand/logo-480.webp 480w, /brand/logo-720.webp 720w"
        sizes="(max-width: 480px) 78vw, 340px"
        width={480}
        height={472}
        fetchPriority="high"
        alt="MeSticker logo: a couple taking a selfie"
        className="absolute left-[3%] top-[4%] h-auto w-[94%] drop-shadow-[0_14px_14px_rgba(58,10,30,0.28)]"
      />
    </div>
  );
}

/** The peeled corner, bottom right, on things that really are stickers or sheets. `ground` = the page behind it. */
export function Curl({ ground = "rgb(var(--c-liner))", className }: { ground?: string; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 100 100" className={cn("pointer-events-none absolute -bottom-px -right-px h-[34px] w-[34px]", className)}>
      <path d="M0 101L101 0V101Z" fill={ground} />
      <path d="M0 100C14 84 24 62 22 24C30 58 62 40 100 0C84 40 48 84 0 100Z" fill="#F3C9DB" />
      <path d="M0 100C14 84 24 62 22 24C52 34 80 18 100 0" fill="none" stroke="#E9A9C4" strokeWidth="2" />
    </svg>
  );
}

/** The four-point spark from the logo: our only decoration, three at most on a screen. */
export function Spark({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="-2 -2 28 28" className={cn("pointer-events-none", className)}>
      <path d="M12 0C13 8 16 11 24 12C16 13 13 16 12 24C11 16 8 13 0 12C8 11 11 8 12 0Z" fill="#FFD21F" stroke="#3A0A1E" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

// 18 rays from the middle, long enough to reach past every corner while they turn
const RAYS = Array.from({ length: 18 }, (_, i) => {
  const at = (deg: number) => `${(800 + 1200 * Math.cos((deg * Math.PI) / 180)).toFixed(0)} ${(800 + 1200 * Math.sin((deg * Math.PI) / 180)).toFixed(0)}`;
  return `M800 800L${at(i * 20)}L${at(i * 20 + 10)}Z`;
}).join("");

/** The rays of a big moment: put it first inside a `.ms-burst` (add `sun` for the yellow one). */
export function Rays() {
  return <svg className="ms-rays" aria-hidden="true" viewBox="0 0 1600 1600"><path d={RAYS} /></svg>;
}
