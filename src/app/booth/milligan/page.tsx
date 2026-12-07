import { Bangers, Lobster } from "next/font/google";
import BoothApp from "@/components/booth/booth-app";
import EventRecap from "@/components/booth/event-recap";
import { PARTY_EVENTS } from "@/lib/party-events";

const eventFont = Lobster({ weight: "400", subsets: ["latin"], variable: "--font-carol", display: "swap" });
const comicFont = Bangers({ weight: "400", subsets: ["latin"], variable: "--font-comic", display: "swap" });

export const metadata = { title: "The Milligan Eggnog Extravaganza · MeSticker" };

/** The Milligan Merry Christmas Eggnog Extravaganza (December 12): Toby and Alex's party booth. */
export default function MilliganBooth() {
  return (
    <div className={`${eventFont.variable} ${comicFont.variable}`}>
      {PARTY_EVENTS.milligan.recap ? <EventRecap event={PARTY_EVENTS.milligan} /> : <BoothApp event={PARTY_EVENTS.milligan} />}
    </div>
  );
}
