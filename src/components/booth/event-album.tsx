"use client";

import { useMemo, useState } from "react";
import type { AlbumEntry } from "@/lib/guests";

type Person = { name: string; img: string; host?: boolean };

const RED = "#a3161c", CREAM = "#fbefd5", INK = "#3b1210", GOLD = "#d4a24c";
const script = { fontFamily: 'var(--font-carol, "Lobster"), cursive' } as const;

/** The event photo as one PNG (title, hosts' row, every guest with their name), for sharing. */
async function classPhotoPng(title: string, sub: string, people: Person[], family: string): Promise<Blob> {
  const load = (src: string) =>
    new Promise<HTMLImageElement | null>((ok) => {
      const im = new Image();
      im.crossOrigin = "anonymous";
      im.onload = () => ok(im);
      im.onerror = () => ok(null);
      im.src = src;
    });
  await document.fonts.load(`80px ${family}`).catch(() => {});
  const imgs = await Promise.all(people.map((p) => load(p.img)));
  const hosts = people.filter((p) => p.host).length;
  const guests = people.length - hosts;
  const cols = Math.max(4, Math.min(8, Math.ceil(Math.sqrt(guests * 1.6))));
  const cell = 300, label = 64, pad = 80, head = 300;
  const rows = Math.ceil(guests / cols);
  const W = pad * 2 + cols * cell;
  const H = head + (hosts ? cell + label + 30 : 0) + rows * (cell + label) + pad;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const x = c.getContext("2d")!;
  x.fillStyle = CREAM;
  x.fillRect(0, 0, W, H);
  x.strokeStyle = RED;
  x.lineWidth = 10;
  x.strokeRect(24, 24, W - 48, H - 48);
  x.strokeStyle = GOLD;
  x.lineWidth = 4;
  x.strokeRect(40, 40, W - 80, H - 80);
  x.textAlign = "center";
  x.fillStyle = RED;
  x.font = `120px ${family}`;
  x.fillText(title, W / 2, 170);
  x.fillStyle = INK;
  x.font = `52px ${family}`;
  x.fillText(sub, W / 2, 245);
  const draw = (i: number, cx: number, top: number) => {
    const im = imgs[i];
    if (im) {
      const k = Math.min((cell - 30) / im.width, (cell - 10) / im.height);
      x.drawImage(im, cx - (im.width * k) / 2, top + cell - im.height * k, im.width * k, im.height * k);
    }
    x.fillStyle = people[i].host ? RED : INK;
    x.font = `44px ${family}`;
    x.fillText(people[i].name, cx, top + cell + 48, cell - 16);
  };
  let y = head;
  if (hosts) {
    for (let i = 0; i < hosts; i++) draw(i, W / 2 + (i - (hosts - 1) / 2) * cell, y);
    y += cell + label + 30;
  }
  for (let g = 0; g < guests; g++) {
    const r = Math.floor(g / cols), inRow = r === rows - 1 ? guests - r * cols : cols;
    const cx = W / 2 + ((g % cols) - (inRow - 1) / 2) * cell; // a short last row is centred
    draw(hosts + g, cx, y + r * (cell + label));
  }
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("no image"))), "image/png"));
}

type Viewer = { key: string; orderId: string } | null;

export default function EventAlbum({ name, when, hosts, entries, owner, viewer = null }: { name: string; when: string | null; hosts: { name: string; img: string; photo?: string }[]; entries: AlbumEntry[]; owner: boolean; viewer?: Viewer }) {
  const [busy, setBusy] = useState(false);
  // not logged in: tapping a face or "save" asks them to log in (the event photo + sheets stay theirs)
  const [nudge, setNudge] = useState<string | null>(null);
  const loggedIn = owner || !!viewer;
  const mine = (e: AlbumEntry) => !!viewer && e.orderId === viewer.orderId;
  const tap = (e: AlbumEntry) => {
    if (owner) return;
    if (mine(e)) window.location.href = `/me/${viewer!.key}`;
    else if (!viewer) setNudge(e.name ?? "you");
  };
  // photos that no longer load show the camera tile instead of a broken image
  const [broken, setBroken] = useState<Set<string>>(new Set());
  // one spot per person in the event photo (their latest cartoon); every creation in the gallery
  const classmates = useMemo(() => {
    const byName = new Map<string, AlbumEntry>();
    entries.forEach((e) => byName.set((e.name ?? e.orderId).trim().toLowerCase(), e));
    // the hosts already stand in the front row
    hosts.forEach((h) => byName.delete(h.name.trim().toLowerCase()));
    return [...byName.values()];
  }, [entries, hosts]);
  // the gallery: hosts with a real photo first, then every guest's creation
  const gallery: AlbumEntry[] = useMemo(
    () => [...hosts.filter((h) => h.photo).map((h) => ({ orderId: `host-${h.name}`, name: h.name, photoUrl: h.photo!, stickerUrl: h.img, createdAt: "" })), ...entries],
    [hosts, entries]
  );
  const people: Person[] = [...hosts.map(({ name, img }) => ({ name, img, host: true })), ...classmates.map((e) => ({ name: e.name ?? "Guest", img: e.stickerUrl }))];
  const sub = `${when ?? "Tonight"} · ${classmates.length} ${classmates.length === 1 ? "guest" : "guests"}`;

  const download = async () => {
    if (!loggedIn) return setNudge("");
    setBusy(true);
    try {
      const family = getComputedStyle(document.querySelector(".album")!).getPropertyValue("--font-carol").trim() || "cursive";
      const blob = await classPhotoPng(name, sub, people, family);
      const file = new File([blob], "event-photo.png", { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => {});
      else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = file.name;
        a.click();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="album min-h-screen" style={{ background: `linear-gradient(${CREAM}, #f3dcb0)`, color: INK }}>
      <section className="mx-auto max-w-6xl px-4 pb-10 pt-8 text-center">
        <h1 style={{ ...script, color: RED, fontSize: "clamp(34px, 7vw, 72px)", lineHeight: 1.05 }}>{name}</h1>
        <p style={{ ...script, fontSize: "clamp(18px, 3vw, 28px)" }}>{sub}</p>
        {owner && <p className="mt-1 text-sm font-semibold">Owner view: everyone, including guests who didn&apos;t tick &quot;feature me&quot;.</p>}

        <div className="mx-auto mt-6 rounded-[28px] border-4 bg-white/60 p-4 sm:p-8" style={{ borderColor: RED, boxShadow: `inset 0 0 0 3px ${GOLD}` }}>
          <div className="flex flex-wrap items-end justify-center gap-x-2 gap-y-2">
            {hosts.map((h) => (
              <figure key={h.name} className="w-[30%] sm:w-[22%] md:w-[15%] lg:w-[13%]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={h.img} alt={h.name} className="mx-auto aspect-square w-full object-contain drop-shadow-[0_6px_8px_rgba(60,8,10,0.25)]" />
                <figcaption style={{ ...script, color: RED, fontSize: "clamp(16px, 2.6vw, 26px)" }}>{h.name}</figcaption>
              </figure>
            ))}
          </div>
          {classmates.length ? (
            <div className="mt-4 flex flex-wrap justify-center gap-x-2 gap-y-4">
              {classmates.map((e) => (
                <figure key={e.orderId} onClick={() => tap(e)} className={`w-[30%] cursor-pointer rounded-2xl sm:w-[22%] md:w-[15%] lg:w-[13%] ${mine(e) ? "bg-white/80 ring-4 ring-[#d4a24c]" : ""}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={e.stickerUrl} alt={e.name ?? "Guest"} loading="lazy" className="mx-auto aspect-square w-full object-contain drop-shadow-[0_6px_8px_rgba(60,8,10,0.25)]" />
                  <figcaption className="truncate" style={{ ...script, fontSize: "clamp(14px, 2.2vw, 22px)" }}>{mine(e) ? "You!" : e.name ?? "Guest"}</figcaption>
                </figure>
              ))}
            </div>
          ) : (
            <p className="mt-6 font-semibold">The event photo fills in as guests make their stickers.</p>
          )}
        </div>
        <button onClick={download} disabled={busy || !classmates.length} className="mt-5 rounded-full px-7 py-3 text-lg font-bold text-white disabled:opacity-50" style={{ background: RED, boxShadow: `0 0 0 3px ${GOLD}` }}>
          {busy ? "Making it…" : "📸 Save the event photo"}
        </button>
      </section>

      {gallery.length > 0 && (
        <section className="mx-auto max-w-6xl px-4 pb-16">
          <h2 className="text-center" style={{ ...script, color: RED, fontSize: "clamp(26px, 5vw, 48px)" }}>The real you &amp; the cartoon you</h2>
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {gallery.map((e) => (
              <figure key={e.orderId} onClick={() => tap(e)} className={`cursor-pointer overflow-hidden rounded-3xl bg-white shadow-md ${mine(e) ? "ring-4 ring-[#d4a24c]" : ""}`}>
                <div className="grid grid-cols-2">
                  {e.photoUrl && !broken.has(e.orderId) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={e.photoUrl} alt="" loading="lazy" onError={() => setBroken((b) => new Set(b).add(e.orderId))} className="aspect-square h-full w-full object-cover" />
                  ) : (
                    <div className="flex aspect-square flex-col items-center justify-center gap-1 bg-[#f3dcb0] px-3 text-center">
                      <span className="text-3xl">📸</span>
                      {!viewer && !owner && <span className="text-sm font-semibold text-[#7a4a40]">Log in to see the real photo</span>}
                    </div>
                  )}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={e.stickerUrl} alt="" loading="lazy" className="aspect-square h-full w-full bg-[#fff8ea] object-contain p-2" />
                </div>
                <figcaption className="py-2 text-center" style={{ ...script, fontSize: 22 }}>{mine(e) ? "You!" : e.name ?? "Guest"}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      {!owner && (
        <div className="sticky bottom-3 z-20 mx-auto max-w-md px-4 pb-3">
          {viewer ? (
            <a href={`/me/${viewer.key}`} className="flex items-center justify-between gap-3 rounded-3xl px-5 py-4 font-bold text-white shadow-xl" style={{ background: RED, boxShadow: `0 0 0 3px ${GOLD}, 0 12px 30px rgba(60,8,10,0.3)` }}>
              <span>See my stickers</span>
              <span>→</span>
            </a>
          ) : (
            <div className="rounded-3xl bg-white p-4 text-left shadow-xl" style={{ boxShadow: `0 0 0 3px ${GOLD}, 0 12px 30px rgba(60,8,10,0.25)` }}>
              <p className="font-extrabold">Find yourself?</p>
              <p className="text-sm text-[#7a4a40]">Log in to get your stickers and make more.</p>
              <div className="mt-3 flex gap-2">
                <a href="/mine" className="flex-1 rounded-full py-2.5 text-center font-bold text-white" style={{ background: RED }}>Log in</a>
                <a href="/make" className="flex-1 rounded-full border-2 py-2.5 text-center font-bold" style={{ borderColor: INK }}>I&apos;m new: make mine</a>
              </div>
            </div>
          )}
        </div>
      )}

      {nudge !== null && (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/40" onClick={() => setNudge(null)}>
          <div className="w-full max-w-md rounded-t-[28px] bg-white p-6 pb-8 text-center" onClick={(ev) => ev.stopPropagation()}>
            <p className="text-2xl font-extrabold">{nudge ? `Is this you, ${nudge}?` : "Save the event photo"}</p>
            <p className="mt-1 text-[#7a4a40]">{nudge ? "Log in to see your sheet, order more and make new ones." : "Log in to save the event photo and see your stickers."}</p>
            <a href="/api/me/google" className="mt-5 flex h-12 items-center justify-center rounded-full border-2 font-bold" style={{ borderColor: INK }}>Continue with Google</a>
            <a href="/mine" className="mt-2.5 flex h-12 items-center justify-center rounded-full font-bold text-white" style={{ background: RED }}>Log in with email</a>
            <a href="/make" className="mt-4 block text-sm font-semibold text-[#7a4a40] underline">Not at the party? Make your own sheet</a>
          </div>
        </div>
      )}
    </main>
  );
}
