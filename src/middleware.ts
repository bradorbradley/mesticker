import { NextRequest, NextResponse } from "next/server";

/**
 * A printed sheet's QR holds an uppercase link (HTTPS://MESTICKER.FUN/Q/ABC2DEF: uppercase fits
 * the QR's compact mode). Send it to the /q/ handler. This is done here, not as a next.config
 * redirect, because config paths match case-insensitively, so /q/ also matched and looped.
 */
export function middleware(req: NextRequest) {
  const m = req.nextUrl.pathname.match(/^\/Q\/([A-Za-z0-9]{4,16})\/?$/);
  if (!m) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = `/q/${m[1]}`;
  return NextResponse.rewrite(url);
}

export const config = { matcher: ["/Q/:path*"] };
