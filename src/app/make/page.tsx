import MakeStart from "@/components/make-start";

export const metadata = {
  title: "Make your sticker sheet · MeSticker",
  description: "Snap a selfie and see yourself as a sheet of cartoon stickers in seconds. We print it and mail it to you.",
};

/** The website's front door: snap a selfie (or upload a photo) and your sheet starts drawing. */
export default function MakePage() {
  return <MakeStart />;
}
