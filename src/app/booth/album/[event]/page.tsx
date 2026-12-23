import { timingSafeEqual } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { Lobster } from "next/font/google";
import EventAlbum from "@/components/booth/event-album";
import EventGallery from "@/components/booth/event-gallery";
import { eventAlbum } from "@/lib/guests";
import { getPartyEvent } from "@/lib/party-events";

const carolFont = Lobster({ weight: "400", subsets: ["latin"], variable: "--font-carol", display: "swap" });

export const dynamic = "force-dynamic";
export const metadata = { title: "Event photo · MeSticker", robots: { index: false, follow: false } };

/**
 * The "event photo" (every featured guest's cartoon with their name, the hosts up front) and the
 * gallery of each real photo beside its cartoon. Open to anyone with the link, with a nudge to log in;
 * after the party the event's own page shows it, so this address sends people there.
 * `?key=<station key>` is the owner's view (everyone, including guests who didn't tick "feature me").
 */
export default async function AlbumPage({ params, searchParams }: { params: Promise<{ event: string }>; searchParams: Promise<{ key?: string }> }) {
  const [{ event: slug }, { key }] = await Promise.all([params, searchParams]);
  const event = getPartyEvent(slug);
  if (!event?.look) notFound();
  const secret = process.env.MCP_SECRET ?? "";
  const a = Buffer.from(key ?? ""), b = Buffer.from(secret);
  const owner = !!secret && a.length === b.length && timingSafeEqual(a, b);
  if (owner) {
    const entries = await eventAlbum(event.slug, true).catch(() => []);
    return (
      <div className={carolFont.variable}>
        <EventAlbum name={event.name} when={event.when ?? null} hosts={event.look.hosts.map((h) => ({ name: h.name, img: h.cut ?? h.img, photo: h.photo }))} entries={entries} owner />
      </div>
    );
  }
  if (event.recap) redirect(`/booth/${event.slug}`);
  return (
    <div className={carolFont.variable}>
      <EventGallery event={event} />
    </div>
  );
}
