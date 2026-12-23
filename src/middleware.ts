import { NextRequest, NextResponse } from "next/server";

/**
 * A printed sheet's QR holds an uppercase link (HTTPS://MESTICKER.FUN/Q/ABC2DEF: uppercase fits
 * the QR's compact mode). Send it to the /q/ handler. This is done here, not as a next.config
 * redirect, because config paths match case-insensitively, so /q/ also matched and looped.
 */
// a friendly page link, /<firstname>-<code> (see src/lib/page-slug.ts): served by /p/<slug>, address kept
const SLUG = /^\/([a-z0-9]{1,24}(?:-[a-z0-9]{1,24}){0,2}-[abcdefghjkmnpqrstuvwxyz23456789]{7})\/?$/;

export function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const q = path.match(/^\/Q\/([A-Za-z0-9]{4,16})\/?$/);
  const s = q ? null : path.match(SLUG);
  if (!q && !s) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = q ? `/q/${q[1]}` : `/p/${s![1]}`;
  return NextResponse.rewrite(url);
}

// one-segment paths shaped like a slug: name part(s), a dash, a 7-character code (no real route has that shape)
export const config = { matcher: ["/Q/:path*", "/:slug((?:[a-z0-9]+-){1,3}[a-z0-9]{7})"] };
