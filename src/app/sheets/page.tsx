import SheetDesigner from "@/components/sheet-designer";

export const metadata = {
  title: "Design your own sticker sheet · MeSticker",
  description: "Pick a theme (Christmas, birthday, girls' night…) or type your own idea, add a photo, and get a full sheet of cartoon stickers of you. Ships free in the US.",
  openGraph: {
    title: "Design your own sticker sheet · MeSticker",
    description: "A whole sheet of themed cartoon stickers of you.",
    images: ["/sheets/christmas.webp"],
  },
};

export default function SheetsPage() {
  return <SheetDesigner />;
}
