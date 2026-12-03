import { Bangers, Lobster } from "next/font/google";
import BoothApp from "@/components/booth/booth-app";
import { PARTY_EVENTS } from "@/lib/party-events";

const eventFont = Lobster({ weight: "400", subsets: ["latin"], variable: "--font-carol", display: "swap" });
const comicFont = Bangers({ weight: "400", subsets: ["latin"], variable: "--font-comic", display: "swap" });

export const metadata = { title: "Kaborymas · MeSticker" };

/** Kaborymas (December 4): Kabir and Tory's Christmas party booth. */
export default function KaborymasBooth() {
  return (
    <div className={`${eventFont.variable} ${comicFont.variable}`}>
      <BoothApp event={PARTY_EVENTS.kaborymas} />
    </div>
  );
}
