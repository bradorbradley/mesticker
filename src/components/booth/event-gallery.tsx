import { cookies } from "next/headers";
import { unstable_cache } from "next/cache";
import EventAlbum from "@/components/booth/event-album";
import { eventAlbum } from "@/lib/guests";
import { orderFromKey } from "@/lib/me-link";
import type { PartyEvent } from "@/lib/party-events";

/**
 * The event photo + gallery (guests who agreed to be featured), open to anyone with the event link.
 * The list is cached for a few minutes so a busy event link doesn't hit the database on every view.
 */
const featured = (slug: string) =>
  unstable_cache(() => eventAlbum(slug, false), ["event-album", slug], { revalidate: 300, tags: [`event-album:${slug}`] })();

export default async function EventGallery({ event }: { event: PartyEvent }) {
  const [entries, jar] = await Promise.all([featured(event.slug).catch(() => []), cookies()]);
  // logged in on this phone (their /me key): their tile is highlighted and "See my stickers" opens their page
  const key = jar.get("ms_me")?.value ?? null;
  const orderId = orderFromKey(key);
  const viewer = key && orderId ? { key, orderId } : null;
  // real photos are only sent to someone logged in; everyone else gets the cartoons
  return (
    <EventAlbum
      name={event.name}
      when={event.when ?? null}
      hosts={(event.look?.hosts ?? []).map((h) => ({ name: h.name, img: h.cut ?? h.img, photo: viewer ? h.photo : undefined }))}
      entries={viewer ? entries : entries.map((e) => ({ ...e, photoUrl: null }))}
      owner={false}
      viewer={viewer}
    />
  );
}
