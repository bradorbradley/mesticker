import { Bangers, Rubik } from "next/font/google";
import BoothApp from "@/components/booth/booth-app";
import { PARTY_EVENTS } from "@/lib/party-events";

// the event font (headings, the name ribbon): Rubik, rounded and bold, with Hebrew letters too
const eventFont = Rubik({ weight: ["700", "800"], subsets: ["latin", "hebrew"], variable: "--font-carol", display: "swap" });
const comicFont = Bangers({ weight: "400", subsets: ["latin"], variable: "--font-comic", display: "swap" });

export const metadata = { title: "Excel Hanukkah Party · MeSticker" };

/** Birthright Israel Excel's Hanukkah party (December 5): the booth in blue, white, gold and silver. */
export default function HanukkahBooth() {
  return (
    <div className={`${eventFont.variable} ${comicFont.variable}`}>
      <BoothApp event={PARTY_EVENTS.hanukkah} />
    </div>
  );
}
