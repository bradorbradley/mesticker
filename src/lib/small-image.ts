/** Screen-size copies of our stored images: /api/images/<id>?w=<one of these>. Client-safe. */
export const SMALL_WIDTHS = [320, 480, 800] as const;
export type SmallWidth = (typeof SMALL_WIDTHS)[number];

/**
 * The small webp of one of our images, for showing on screen (a 0.9 MB sticker becomes ~20 KB).
 * Anything that isn't ours (a photo just taken, a file in /public) comes back as it is.
 * Print, zoom and downloads keep using the original URL.
 */
export function small(url: string, w: SmallWidth): string {
  return /\/api\/images\/[\w.-]+\.(png|jpe?g|webp)$/i.test(url) ? `${url}?w=${w}` : url;
}
