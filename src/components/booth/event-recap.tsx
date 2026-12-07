import type { PartyEvent } from "@/lib/party-events";

/** After the party: the booth is closed; the landing page links to the class photo, the photos and the video. */
export default function EventRecap({ event }: { event: PartyEvent }) {
  const look = event.look;
  const recap = event.recap ?? {};
  const links = [
    recap.album && { href: recap.album, label: "See the class photo", sub: "Everyone's cartoon, plus the real you next to the cartoon you", primary: true },
    recap.photos && { href: recap.photos, label: "Download all the photos", sub: "Every original photo and cartoon, named, ready to save" },
    recap.video && { href: recap.video, label: "Watch the recap video", sub: "The night, as a cartoon" },
  ].filter(Boolean) as { href: string; label: string; sub: string; primary?: boolean }[];
  return (
    <main className="min-h-[100svh] bg-[#fbefd5] px-5 pb-12 pt-8 text-[#3b1210]">
      <div className="mx-auto flex max-w-md flex-col items-center gap-5 text-center">
        {look?.logo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={look.logo} alt={event.name} className="w-[min(92%,420px)] drop-shadow-[0_10px_20px_rgba(80,10,10,0.25)]" />
        )}
        <div>
          <h1 style={{ fontFamily: "var(--font-carol), cursive", color: "#a3161c", fontSize: "clamp(34px, 9vw, 48px)", lineHeight: 1.05 }}>Thanks for coming!</h1>
          <p className="mt-2 text-lg font-semibold">The photo booth is closed{event.when ? ` — what a night, ${event.when}` : ""}. Here&apos;s everything from the party.</p>
        </div>
        {look?.hosts?.length ? (
          <div className="flex items-end justify-center gap-2">
            {look.hosts.map((h) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={h.name} src={h.cut ?? h.img} alt={h.name} className="h-40 w-auto object-contain" />
            ))}
          </div>
        ) : null}
        <div className="flex w-full flex-col gap-3">
          {links.map((l) => (
            <a
              key={l.href}
              href={l.href}
              target={l.href.startsWith("http") ? "_blank" : undefined}
              rel="noreferrer"
              className={`block rounded-3xl px-5 py-4 text-left shadow-md transition active:scale-[0.98] ${l.primary ? "bg-[#a3161c] text-white" : "bg-white text-[#3b1210]"}`}
            >
              <span className="block text-xl font-extrabold">{l.label} →</span>
              <span className={`block text-sm ${l.primary ? "text-white/85" : "text-[#7a4a40]"}`}>{l.sub}</span>
            </a>
          ))}
        </div>
        <p className="mt-4 text-sm text-[#7a4a40]">
          Cartoon stickers by <a href="https://mesticker.fun" className="font-bold underline">MeSticker</a> · IG @mesticker.fun
        </p>
      </div>
    </main>
  );
}
