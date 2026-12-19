"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Camera, Check, ChevronLeft, Gift, ImagePlus, Images, Instagram, Keyboard, LoaderCircle, Mic, Play, ShoppingBag, Sparkles, X } from "lucide-react";
import { DEFAULT_STYLE_ID, IG_DM, IG_HANDLE, IG_PROFILE, STICKER_STYLES, type CustomStyle } from "@/lib/sticker-styles";
import { dollars, sheetTotal } from "@/lib/studio-price";
import { cn } from "@/lib/utils";

export interface HomeSheet {
  id: number; look: string; label: string | null; photoUrl: string; hero: string | null; poses: (string | null)[];
  sheetUrl: string | null; title: string | null; theme: string | null; styleId: number | null; createdAt: string;
}
export interface PartySheetCard { orderId: string; url: string; event: string }
interface Props {
  k: string;
  name: string | null;
  hasAccount: boolean;
  instagram: string | null;
  linkPhoto: string | null;
  sheets: HomeSheet[];
  party: PartySheetCard[];
  photos: string[];
  styles: CustomStyle[];
  left: number;
  paid: boolean;
  start: boolean;
  gift: { from: string | null; free: boolean; sheetId: number | null; videoUrl: string | null } | null;
}

type Current = { kind: "sheet"; id: number } | { kind: "party"; orderId: string } | null;
type MakeOpts = { style?: string; styleId?: number; idea?: string; photo?: string; photoUrl?: string; label?: string; preview?: string | null };
interface Making { label: string; preview: string | null; phase: "hero" | "poses" | "finishing" | "error"; sheet: HomeSheet | null; error?: string }

const INK = "#1E1B2E";

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `Something went wrong (${r.status})`), j);
  return j as T;
}
function shrink(file: File, max = 1280): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(new Error("Couldn't read that photo"));
    fr.onload = () => {
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * s);
        c.height = Math.round(img.height * s);
        c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/jpeg", 0.88));
      };
      img.onerror = () => reject(new Error("Couldn't read that photo, try a JPG or PNG"));
      img.src = String(fr.result);
    };
    fr.readAsDataURL(file);
  });
}
/** run tasks a few at a time */
async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  const q = [...items];
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => {
    while (q.length) await fn(q.shift()!);
  }));
}

/**
 * The guest page: their sheet up top with Buy, other styles underneath (the presets, "describe
 * your own", their saved styles), a new photo, and everything they've made under "My stickers".
 * New sheets are drawn on a reveal screen (their cartoon first, then the sheet fills in) that
 * also saves their name (the sheet's title) and phone (their account).
 */
export default function StickerHome(p: Props) {
  const [sheets, setSheets] = useState<HomeSheet[]>(p.sheets);
  const [styles, setStyles] = useState<CustomStyle[]>(p.styles);
  const [photos, setPhotos] = useState<string[]>(p.photos);
  const [left, setLeft] = useState(p.left);
  const [account, setAccount] = useState(p.hasAccount);
  const [name, setName] = useState(p.name ?? "");
  const finished = sheets.filter((s) => s.sheetUrl);
  const [current, setCurrent] = useState<Current>(() => {
    if (p.gift?.sheetId && p.sheets.some((s) => s.id === p.gift!.sheetId && s.sheetUrl)) return { kind: "sheet", id: p.gift.sheetId };
    const s = p.sheets.find((x) => x.sheetUrl);
    if (s) return { kind: "sheet", id: s.id };
    if (p.party[0]) return { kind: "party", orderId: p.party[0].orderId };
    return null;
  });
  const [qty, setQty] = useState(1);
  const [making, setMaking] = useState<Making | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<null | "describe" | "mine" | "contact" | "photo" | "zoom" | "video" | "limit">(null);
  const [paidOpen, setPaidOpen] = useState(p.paid);
  const [buying, setBuying] = useState(false);
  const pending = useRef<MakeOpts | null>(null);
  const titleRef = useRef(name);
  titleRef.current = name;

  const cur = current?.kind === "sheet" ? sheets.find((s) => s.id === current.id) ?? null : null;
  const curParty = current?.kind === "party" ? p.party.find((x) => x.orderId === current.orderId) ?? null : null;
  const image = cur?.sheetUrl ?? curParty?.url ?? null;
  const activePhoto = cur?.photoUrl ?? p.linkPhoto;
  const freeGift = !!p.gift?.free && cur?.id === p.gift.sheetId;
  const price = Math.max(0, sheetTotal(qty) - (freeGift ? 1000 : 0));
  const madeAny = sheets.some((s) => s.look !== "gift");

  // ---------------------------------------------------------------- drawing a sheet

  const upsert = useCallback((s: HomeSheet) => setSheets((all) => [s, ...all.filter((x) => x.id !== s.id)]), []);

  /** Draw a sheet's missing poses, then lay it out (also resumes one left half-drawn). */
  const fill = useCallback(
    async (s0: HomeSheet) => {
      let s = s0;
      setMaking((m) => ({ label: m?.label ?? s.label ?? "Your sheet", preview: m?.preview ?? null, phase: "poses", sheet: s }));
      const todo = s.poses.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
      const drawOne = async (i: number) => {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const r = await post<{ url: string }>("/api/me/sheet/pose", { k: p.k, sheet: s.id, i });
            s = { ...s, poses: s.poses.map((x, j) => (j === i ? r.url : x)) };
            setMaking((m) => (m ? { ...m, sheet: s } : m));
            return;
          } catch {
            await new Promise((r) => setTimeout(r, 1500));
          }
        }
      };
      await pool(todo, 6, drawOne);
      // a couple refused: one more pass (by now enough are drawn to stand in for them)
      const still = s.poses.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
      if (still.length) await pool(still, 6, drawOne);
      setMaking((m) => (m ? { ...m, phase: "finishing", sheet: s } : m));
      try {
        const title = titleRef.current.trim().split(/\s+/)[0] || null;
        const r = await post<{ sheetUrl: string | null; title?: string | null; missing?: number[] }>("/api/me/finish", { k: p.k, sheet: s.id, title });
        if (!r.sheetUrl) throw new Error("A few stickers are still drawing. Give it a minute and open the page again.");
        const done = { ...s, sheetUrl: r.sheetUrl, title: r.title ?? title };
        upsert(done);
        setCurrent({ kind: "sheet", id: done.id });
        setQty(1);
        setMaking(null);
      } catch (e) {
        setMaking((m) => (m ? { ...m, phase: "error", error: (e as Error).message } : m));
      }
    },
    [p.k, upsert]
  );

  const make = useCallback(
    async (o: MakeOpts) => {
      setError(null);
      if (left <= 0) return setOverlay("limit");
      if (madeAny && !account) {
        pending.current = o;
        return setOverlay("contact");
      }
      setOverlay(null);
      setMaking({ label: o.label ?? "Your sheet", preview: o.preview ?? null, phase: "hero", sheet: null });
      try {
        const r = await post<{ sheet: HomeSheet; left: number; style?: CustomStyle }>("/api/me/make", { k: p.k, ...o, label: undefined, preview: undefined, title: titleRef.current.trim().split(/\s+/)[0] || undefined });
        setLeft(r.left);
        if (r.style) setStyles((all) => [r.style!, ...all.filter((x) => x.id !== r.style!.id)]);
        if (o.photo) setPhotos((all) => [r.sheet.photoUrl, ...all.filter((x) => x !== r.sheet.photoUrl)]);
        upsert(r.sheet);
        await fill(r.sheet);
      } catch (e) {
        const err = e as Error & { needAccount?: boolean; limit?: boolean };
        setMaking(null);
        if (err.needAccount) {
          pending.current = o;
          setAccount(false);
          return setOverlay("contact");
        }
        if (err.limit) return setOverlay("limit");
        setError(err.message);
      }
    },
    [left, madeAny, account, p.k, upsert, fill]
  );

  // first visit from the website (or a link with nothing made yet): draw their first sheet right away
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const half = p.sheets.find((s) => !s.sheetUrl && s.hero && s.theme);
    if (half) fill(half);
    else if (p.start && !p.sheets.length && !p.party.length) make({ style: DEFAULT_STYLE_ID, label: "MeSticker", preview: p.linkPhoto });
  }, [p.sheets, p.party.length, p.start, p.linkPhoto, fill, make]);

  /** A style tile: show the sheet if they already have it for this photo, else draw it. */
  const pick = (o: MakeOpts & { look: string }) => {
    const have = sheets.find((s) => s.look === o.look && s.photoUrl === activePhoto && s.sheetUrl);
    if (have) return setCurrent({ kind: "sheet", id: have.id });
    make({ ...o, photoUrl: activePhoto ?? undefined });
  };

  const buy = async () => {
    if (!image) return;
    setBuying(true);
    setError(null);
    try {
      const cart = cur ? [{ sheet: cur.id, qty }] : [{ party: curParty!.orderId, qty }];
      const r = await post<{ url: string }>("/api/me/order", { k: p.k, cart });
      window.location.href = r.url;
    } catch (e) {
      setError((e as Error).message);
      setBuying(false);
    }
  };

  const onContactSaved = (nm: string | null) => {
    setAccount(true);
    if (nm) setName(nm);
    setOverlay(null);
    const next = pending.current;
    pending.current = null;
    if (next) setTimeout(() => make(next), 0);
  };

  // a new title after the sheet is laid out: lay it out again with the name on it
  const retitle = async (nm: string) => {
    const t = nm.trim().split(/\s+/)[0];
    if (!t || !cur?.sheetUrl || cur.title === t || !cur.theme) return;
    try {
      const r = await post<{ sheetUrl: string; title: string | null }>("/api/me/finish", { k: p.k, sheet: cur.id, title: t });
      if (r.sheetUrl) upsert({ ...cur, sheetUrl: r.sheetUrl, title: r.title ?? t });
    } catch {}
  };

  const tiles = useMemo(() => STICKER_STYLES, []);

  // ---------------------------------------------------------------- screens

  if (making) {
    return (
      <Reveal
        k={p.k}
        making={making}
        account={account}
        name={name}
        setName={setName}
        instagram={p.instagram}
        onSaved={(nm) => {
          setAccount(true);
          if (nm) setName(nm);
        }}
        onRetry={() => (making.sheet ? fill(making.sheet) : setMaking(null))}
        onCancel={() => setMaking(null)}
      />
    );
  }

  return (
    <main className="mx-auto flex h-[100svh] max-w-md flex-col bg-[#FFF7EC] px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 text-[#1E1B2E]">
      <header className="flex items-center justify-between">
        <Link href="/" className="font-['Fredoka',system-ui] text-[22px] font-bold tracking-tight text-[#C2185B]">mesticker</Link>
        <button onClick={() => setOverlay("mine")} className="flex h-10 items-center gap-1.5 rounded-full bg-white px-3.5 text-[14px] font-bold shadow-sm ring-1 ring-black/5">
          <Images size={17} /> My stickers
        </button>
      </header>

      {p.gift?.from && cur?.id === p.gift.sheetId && (
        <p className="mt-1.5 flex items-center justify-center gap-1.5 text-[13px] font-semibold text-[#6B6580]">
          <Gift size={14} className="text-[#C2185B]" /> Made for you by {p.gift.from}{freeGift ? " · your first sheet is free" : ""}
        </p>
      )}

      {/* the sheet */}
      <div className="relative mt-2 flex min-h-0 flex-1 items-center justify-center">
        {image ? (
          <button onClick={() => setOverlay("zoom")} className="h-full max-h-full" aria-label="See the sheet bigger">
            <img src={image} alt="Your sticker sheet" className="h-full max-h-full w-auto rounded-2xl bg-white object-contain shadow-[0_10px_30px_rgba(30,27,46,0.15)]" />
          </button>
        ) : (
          <div className="flex flex-col items-center gap-3 text-center">
            <p className="font-['Fredoka',system-ui] text-2xl font-semibold">Let&apos;s make your sheet</p>
            <button onClick={() => setOverlay("photo")} className="h-12 rounded-2xl bg-[#C2185B] px-6 font-bold text-white">Take a selfie</button>
          </div>
        )}
        {p.gift?.videoUrl && cur?.id === p.gift.sheetId && (
          <button onClick={() => setOverlay("video")} className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-[#1E1B2E]/85 px-3 py-1.5 text-[13px] font-bold text-white">
            <Play size={13} fill="white" /> Your video
          </button>
        )}
      </div>

      {image && (
        <>
          <div className="mt-3 grid grid-cols-3 gap-2" role="radiogroup" aria-label="How many sheets">
            {[1, 2, 3].map((n) => (
              <button
                key={n}
                role="radio"
                aria-checked={qty === n}
                onClick={() => setQty(n)}
                className={cn("h-11 rounded-xl border-2 text-[14px] font-bold", qty === n ? "border-[#1E1B2E] bg-[#1E1B2E] text-white" : "border-[#E2DCEB] bg-white")}
              >
                {n} · {dollars(sheetTotal(n))}
              </button>
            ))}
          </div>
          <button onClick={buy} disabled={buying} className="mt-2 flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[#C2185B] text-[17px] font-bold text-white shadow-[0_6px_16px_rgba(194,24,91,0.35)] active:scale-[0.99] disabled:opacity-70">
            {buying ? <LoaderCircle className="animate-spin" size={20} /> : <ShoppingBag size={19} />}
            {freeGift && qty === 1 ? "Get it free · we mail it to you" : `Buy ${qty === 1 ? "this sheet" : `${qty} sheets`} · ${dollars(price)}`}
          </button>
          <p className="mt-1 text-center text-[12px] text-[#6B6580]">Printed by us, mailed free in the US</p>
        </>
      )}

      {error && <p className="mt-2 rounded-xl bg-[#FDE8EF] px-3 py-2 text-center text-[13px] font-semibold text-[#A3124B]">{error}</p>}

      {/* other styles */}
      <div className="mt-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-[14px] font-bold">Try another style</h2>
          <span className="text-[12px] font-semibold text-[#6B6580]">{left} free {left === 1 ? "sheet" : "sheets"} left</span>
        </div>
        <div className="-mx-4 mt-2 flex gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
          <button onClick={() => setOverlay("describe")} className="flex w-[74px] shrink-0 flex-col items-center gap-1">
            <span className="flex h-[74px] w-[74px] items-center justify-center rounded-2xl border-2 border-dashed border-[#C2185B] bg-[#FDE8EF] text-[#C2185B]">
              <Mic size={28} />
            </span>
            <span className="text-center text-[11px] font-bold leading-tight">Describe your own</span>
          </button>
          {tiles.map((t) => (
            <Tile key={t.id} label={t.name} img={t.tile} active={cur?.look === t.id} onClick={() => pick({ look: t.id, style: t.id, label: t.name, preview: t.tile })} />
          ))}
          {styles.map((s) => (
            <Tile key={s.id} label={s.name} img={s.preview} active={cur?.look === `style:${s.id}`} onClick={() => pick({ look: `style:${s.id}`, styleId: s.id, label: s.name, preview: s.preview })} />
          ))}
        </div>
        <button onClick={() => setOverlay("photo")} className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-xl border-2 border-[#E2DCEB] bg-white text-[14px] font-bold">
          <Camera size={17} /> New photo
        </button>
      </div>

      <AnimatePresence>
        {overlay === "zoom" && image && (
          <Overlay onClose={() => setOverlay(null)} dark>
            <img src={image} alt="Your sticker sheet" className="max-h-[88svh] w-auto rounded-2xl bg-white object-contain" />
          </Overlay>
        )}
        {overlay === "video" && p.gift?.videoUrl && (
          <Overlay onClose={() => setOverlay(null)} dark>
            <video src={p.gift.videoUrl} className="max-h-[86svh] w-full rounded-2xl" autoPlay playsInline controls />
          </Overlay>
        )}
        {overlay === "photo" && (
          <PhotoPicker
            onClose={() => setOverlay(null)}
            onPhoto={(data) => {
              const style = cur && STICKER_STYLES.some((s) => s.id === cur.look) ? cur.look : DEFAULT_STYLE_ID;
              const st = STICKER_STYLES.find((s) => s.id === style)!;
              make({ style, photo: data, label: st.name, preview: data });
            }}
          />
        )}
        {overlay === "describe" && (
          <Describe
            k={p.k}
            onClose={() => setOverlay(null)}
            onMake={(idea) => make({ idea, photoUrl: activePhoto ?? undefined, label: "Your own style", preview: activePhoto })}
          />
        )}
        {overlay === "contact" && (
          <Panel onClose={() => { pending.current = null; setOverlay(null); }} title="Save your stickers">
            <p className="mb-3 text-[14px] text-[#4A4560]">Add your number to keep everything you make and make more sheets. We&apos;ll text you your link.</p>
            <ContactForm k={p.k} name={name} setName={setName} instagram={p.instagram} onSaved={(nm) => onContactSaved(nm)} cta="Save and keep going" />
          </Panel>
        )}
        {overlay === "limit" && (
          <Panel onClose={() => setOverlay(null)} title="You've used your free sheets">
            <p className="text-[15px] text-[#4A4560]">Order a sheet and you unlock 5 more styles to try. Everything you made is saved under My stickers.</p>
            <button onClick={() => { setOverlay(null); buy(); }} disabled={!image} className="mt-4 h-12 w-full rounded-2xl bg-[#C2185B] font-bold text-white disabled:opacity-60">
              Buy this sheet · {dollars(sheetTotal(qty))}
            </button>
          </Panel>
        )}
        {overlay === "mine" && (
          <Mine
            sheets={finished}
            party={p.party}
            photos={Array.from(new Set([...(p.linkPhoto ? [p.linkPhoto] : []), ...photos]))}
            styles={styles}
            left={left}
            account={account}
            onClose={() => setOverlay(null)}
            onSheet={(c) => { setCurrent(c); setQty(1); setOverlay(null); }}
            onStyle={(s) => { setOverlay(null); pick({ look: `style:${s.id}`, styleId: s.id, label: s.name, preview: s.preview }); }}
            onPhoto={(url) => { setOverlay(null); make({ style: DEFAULT_STYLE_ID, photoUrl: url, label: "MeSticker", preview: url }); }}
            onAccount={() => setOverlay("contact")}
          />
        )}
        {paidOpen && (
          <Panel onClose={() => setPaidOpen(false)} title="Order placed! 🎉">
            <Paid k={p.k} image={image} instagram={p.instagram} onDone={() => setPaidOpen(false)} />
          </Panel>
        )}
      </AnimatePresence>
      {/* keep the sheet title in step with a name typed later */}
      <NameWatcher name={name} onSettled={retitle} />
    </main>
  );
}

/** After checkout: follow us, and DM us from their own phone to get their sticker video back. */
function Paid({ k, image, instagram, onDone }: { k: string; image: string | null; instagram: string | null; onDone: () => void }) {
  const [ig, setIg] = useState(instagram ?? "");
  const [saved, setSaved] = useState(!!instagram);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    if (!ig.trim() || saved) return;
    setErr(null);
    try {
      await post("/api/me/contact", { k, instagram: ig });
      setSaved(true);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <div>
      <div className="flex gap-3">
        {image && <img src={image} alt="" className="h-28 w-auto rounded-lg bg-white shadow-sm ring-1 ring-black/5" />}
        <p className="text-[15px] text-[#4A4560]">We&apos;ll print your sheet and mail it to you. Want a little video of your stickers coming to life?</p>
      </div>
      {!saved ? (
        <label className="mt-4 block text-[13px] font-bold">
          Your Instagram
          <input className="mt-1 h-11 w-full rounded-xl border-2 border-[#E2DCEB] bg-white px-3 text-[16px] outline-none focus:border-[#C2185B]" autoCapitalize="none" autoCorrect="off" placeholder="@yourhandle" value={ig} onChange={(e) => setIg(e.target.value)} onBlur={save} />
        </label>
      ) : (
        <p className="mt-4 flex items-center gap-1.5 text-[14px] font-semibold text-[#2E7D4F]"><Check size={16} /> We&apos;ll look out for @{ig.replace(/^@/, "")}</p>
      )}
      {err && <p className="mt-1 text-[13px] font-semibold text-[#A3124B]">{err}</p>}
      <a
        href={IG_DM}
        target="_blank"
        rel="noreferrer"
        onClick={() => { save(); }}
        className="mt-3 flex h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-[17px] font-bold text-white shadow-[0_6px_16px_rgba(221,42,123,0.35)]"
      >
        <Instagram size={20} /> Get your sticker video on Instagram
      </a>
      <p className="mt-1.5 text-center text-[12px] text-[#6B6580]">Opens a DM to @{IG_HANDLE}. Say hi and we&apos;ll send it back.</p>
      <a href={IG_PROFILE} target="_blank" rel="noreferrer" className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-[#1E1B2E] font-bold text-white">
        <Instagram size={17} /> Follow @{IG_HANDLE}
      </a>
      <button onClick={onDone} className="mt-2 h-11 w-full rounded-2xl font-bold text-[#C2185B]">Make another style</button>
    </div>
  );
}

function NameWatcher({ name, onSettled }: { name: string; onSettled: (n: string) => void }) {
  const first = useRef(true);
  const fn = useRef(onSettled);
  fn.current = onSettled;
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => fn.current(name), 1500);
    return () => clearTimeout(t);
  }, [name]);
  return null;
}

function Tile({ label, img, active, onClick }: { label: string; img: string | null; active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex w-[74px] shrink-0 flex-col items-center gap-1" aria-pressed={active}>
      <span className={cn("flex h-[74px] w-[74px] items-center justify-center overflow-hidden rounded-2xl bg-white ring-2", active ? "ring-[#C2185B]" : "ring-[#E2DCEB]")}>
        {img ? <img src={img} alt="" className="h-full w-full object-cover" /> : <Sparkles className="text-[#C2185B]" size={26} />}
      </span>
      <span className="line-clamp-2 text-center text-[11px] font-bold leading-tight">{label}</span>
    </button>
  );
}

// ---------------------------------------------------------------- reveal

function Reveal({ k, making, account, name, setName, instagram, onSaved, onRetry, onCancel }: {
  k: string; making: Making; account: boolean; name: string; setName: (s: string) => void; instagram: string | null;
  onSaved: (name: string | null) => void; onRetry: () => void; onCancel: () => void;
}) {
  const s = making.sheet;
  const drawn = s ? [s.hero, ...s.poses].filter(Boolean).length : 0;
  const total = s ? s.poses.length + 1 : 12;
  const pct = making.phase === "hero" ? 6 : making.phase === "finishing" ? 96 : Math.round((drawn / total) * 90);
  const [savedHere, setSavedHere] = useState(false);
  const status =
    making.phase === "hero" ? "Drawing you…" : making.phase === "finishing" ? "Laying out your sheet…" : making.phase === "error" ? "Almost there" : `Drawing sticker ${Math.min(total, drawn + 1)} of ${total}…`;
  return (
    <main className="mx-auto flex min-h-[100svh] max-w-md flex-col bg-[#FFF7EC] px-4 pb-6 pt-3 text-[#1E1B2E]">
      <header className="flex items-center justify-between">
        <span className="font-['Fredoka',system-ui] text-[22px] font-bold text-[#C2185B]">mesticker</span>
        <span className="text-[13px] font-semibold text-[#6B6580]">{making.label}</span>
      </header>
      <div className="mt-3 flex h-[230px] items-center justify-center rounded-3xl bg-[#EDE7FF]">
        <AnimatePresence mode="wait">
          {s?.hero ? (
            <motion.img key="hero" src={s.hero} alt="You as a sticker" initial={{ scale: 0.6, opacity: 0, rotate: -6 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 220, damping: 14 }} className="h-[210px] w-auto object-contain drop-shadow-[0_8px_18px_rgba(30,27,46,0.25)]" />
          ) : (
            <motion.div key="wait" className="flex flex-col items-center gap-3" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              {making.preview ? <img src={making.preview} alt="" className="h-[150px] w-[150px] animate-pulse rounded-full object-cover opacity-80 ring-4 ring-white" /> : <Sparkles className="animate-pulse text-[#C2185B]" size={48} />}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <p className="mt-3 text-center font-['Fredoka',system-ui] text-[24px] font-semibold">{s?.hero ? "That's you!" : "Hang tight…"}</p>
      <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-[#EDE7F5]">
        <motion.div className="h-full rounded-full bg-[#C2185B]" animate={{ width: `${pct}%` }} transition={{ duration: 0.6 }} />
      </div>
      <p className="mt-1.5 text-center text-[13px] font-semibold text-[#6B6580]">{status}</p>
      {s && (
        <div className="mt-3 grid grid-cols-6 gap-1.5">
          {[s.hero, ...s.poses].map((u, i) => (
            <div key={i} className="aspect-square overflow-hidden rounded-xl bg-white ring-1 ring-black/5">
              {u ? <motion.img src={u} alt="" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="h-full w-full object-contain p-0.5" /> : <div className="h-full w-full animate-pulse bg-[#F4F1F8]" />}
            </div>
          ))}
        </div>
      )}
      {making.phase === "error" && (
        <div className="mt-3 rounded-2xl bg-white p-3 text-center">
          <p className="text-[14px] text-[#4A4560]">{making.error}</p>
          <div className="mt-2 flex gap-2">
            <button onClick={onRetry} className="h-11 flex-1 rounded-xl bg-[#C2185B] font-bold text-white">Try again</button>
            <button onClick={onCancel} className="h-11 flex-1 rounded-xl border-2 border-[#E2DCEB] font-bold">Back</button>
          </div>
        </div>
      )}
      {!account && !savedHere && (
        <section className="mt-4 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5">
          <h2 className="font-['Fredoka',system-ui] text-[19px] font-semibold">While we draw…</h2>
          <ContactForm
            k={k}
            name={name}
            setName={setName}
            instagram={instagram}
            cta="Save my stickers"
            onSaved={(nm) => {
              setSavedHere(true);
              onSaved(nm);
            }}
          />
        </section>
      )}
      {(account || savedHere) && (
        <p className="mt-4 flex items-center justify-center gap-1.5 text-[14px] font-semibold text-[#2E7D4F]">
          <Check size={16} /> Saved to your account{name ? `, ${name.split(" ")[0]}` : ""}
        </p>
      )}
    </main>
  );
}

// ---------------------------------------------------------------- contact

function ContactForm({ k, name, setName, instagram, onSaved, cta }: { k: string; name: string; setName: (s: string) => void; instagram: string | null; onSaved: (name: string | null) => void; cta: string }) {
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [ig, setIg] = useState(instagram ?? "");
  const [sms, setSms] = useState(false);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      if (code !== null) {
        await post("/api/me/contact", { k, phone, code });
        return onSaved(name || null);
      }
      const r = await post<{ name: string | null; phoneTaken?: boolean; codeSent?: boolean }>("/api/me/contact", { k, name, phone, email, instagram: ig, sms });
      if (r.phoneTaken && r.codeSent) {
        setCode("");
        return;
      }
      onSaved(r.name ?? (name || null));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const field = "h-11 w-full rounded-xl border-2 border-[#E2DCEB] bg-white px-3 text-[16px] outline-none focus:border-[#C2185B]";
  if (code !== null)
    return (
      <div className="mt-2 space-y-2">
        <p className="text-[14px] text-[#4A4560]">That number already has stickers with us. We texted you a code to link them up:</p>
        <input className={field} inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} aria-label="Code" />
        {err && <p className="text-[13px] font-semibold text-[#A3124B]">{err}</p>}
        <button onClick={save} disabled={busy || code.replace(/\D/g, "").length < 6} className="h-12 w-full rounded-2xl bg-[#C2185B] font-bold text-white disabled:opacity-60">Link my stickers</button>
      </div>
    );
  return (
    <div className="mt-2 space-y-2.5">
      <label className="block text-[13px] font-bold">
        Name on your sheet
        <input className={cn(field, "mt-1")} autoComplete="given-name" placeholder="First name" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="block text-[13px] font-bold">
        Phone, to save your stickers
        <input className={cn(field, "mt-1")} type="tel" inputMode="tel" autoComplete="tel" placeholder="(555) 123-4567" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </label>
      {more ? (
        <>
          <label className="block text-[13px] font-bold">
            Email <span className="font-normal text-[#6B6580]">(optional)</span>
            <input className={cn(field, "mt-1")} type="email" inputMode="email" autoComplete="email" placeholder="you@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="block text-[13px] font-bold">
            Instagram <span className="font-normal text-[#6B6580]">(optional, so we can send you your sticker video)</span>
            <input className={cn(field, "mt-1")} autoCapitalize="none" placeholder="@yourhandle" value={ig} onChange={(e) => setIg(e.target.value)} />
          </label>
        </>
      ) : (
        <button onClick={() => setMore(true)} className="text-[13px] font-bold text-[#C2185B]">+ Add email or Instagram</button>
      )}
      <label className="flex items-start gap-2 text-[12px] leading-snug text-[#4A4560]">
        <input type="checkbox" checked={sms} onChange={(e) => setSms(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#C2185B]" />
        Text me when new styles drop. Msg &amp; data rates may apply, reply STOP anytime.
      </label>
      {err && <p className="text-[13px] font-semibold text-[#A3124B]">{err}</p>}
      <button onClick={save} disabled={busy || (!phone.trim() && !email.trim())} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#C2185B] font-bold text-white disabled:opacity-60">
        {busy && <LoaderCircle className="animate-spin" size={18} />} {cta}
      </button>
      <a href={IG_PROFILE} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1.5 text-[13px] font-bold text-[#1E1B2E]">
        <Instagram size={15} /> Follow @{IG_HANDLE}
      </a>
    </div>
  );
}

// ---------------------------------------------------------------- describe your own (voice first)

function Describe({ k, onClose, onMake }: { k: string; onClose: () => void; onMake: (idea: string) => void }) {
  const [mode, setMode] = useState<"voice" | "type">("voice");
  const [state, setState] = useState<"idle" | "rec" | "think">("idle");
  const [turns, setTurns] = useState(0);
  const [chat, setChat] = useState<{ said: string; reply: string; idea: string } | null>(null);
  const [typed, setTyped] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const downAt = useRef(0);
  const MAX_TURNS = 2;

  const ask = async (payload: { audio?: string; text?: string }) => {
    setState("think");
    setErr(null);
    try {
      const r = await post<{ said: string; reply: string; idea: string }>("/api/me/talk", { k, ...payload, current: chat?.idea, people: 1 });
      setChat({ said: r.said, reply: r.reply, idea: r.idea });
      setTurns((t) => t + 1);
      setTyped("");
      try {
        const u = new SpeechSynthesisUtterance(r.reply);
        u.rate = 1.05;
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
      } catch {}
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setState("idle");
    }
  };
  const start = async () => {
    if (state !== "idle") return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported?.(t)) ?? "";
      const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const parts: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && parts.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(parts, { type: r.mimeType || type || "audio/webm" });
        if (blob.size < 1500) return setState("idle");
        const fr = new FileReader();
        fr.onload = () => ask({ audio: String(fr.result).replace(/^data:([^;,]+)[^,]*,/, "data:$1;base64,") });
        fr.readAsDataURL(blob);
      };
      rec.current = r;
      r.start();
      setState("rec");
      setTimeout(() => r.state === "recording" && r.stop(), 30_000);
    } catch {
      setErr("Couldn't use the mic. Allow it in your browser, or type it instead.");
      setMode("type");
    }
  };
  const stop = () => rec.current?.state === "recording" && rec.current.stop();
  // tap to start and tap to stop, or hold and let go
  const down = () => {
    downAt.current = Date.now();
    if (state === "rec") stop();
    else start();
  };
  const up = () => {
    if (state === "rec" && Date.now() - downAt.current > 700) stop();
  };
  const canTalk = turns < MAX_TURNS;

  return (
    <Panel onClose={onClose} title="Describe your own style" tall>
      {!chat ? (
        <p className="text-[15px] text-[#4A4560]">Say what you want to be. Like &ldquo;a 70s rock star with a motorcycle&rdquo; or &ldquo;an astronaut floating in space&rdquo;. We&apos;ll keep it cute and looking like you.</p>
      ) : (
        <div className="space-y-2">
          <p className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-[#EDE7FF] px-3 py-2 text-[15px]">&ldquo;{chat.said}&rdquo;</p>
          <p className="max-w-[90%] rounded-2xl rounded-bl-md bg-[#F4F2F7] px-3 py-2 text-[15px]">{chat.reply}</p>
          <button onClick={() => onMake(chat.idea)} className="flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[#C2185B] text-[17px] font-bold text-white">
            <Sparkles size={19} /> Make my sheet
          </button>
          {canTalk && <p className="pt-1 text-center text-[13px] font-semibold text-[#6B6580]">Or change something:</p>}
        </div>
      )}
      {canTalk && (
        mode === "voice" ? (
          <div className="mt-4 flex flex-col items-center gap-2">
            <button
              onPointerDown={down}
              onPointerUp={up}
              disabled={state === "think"}
              aria-label={state === "rec" ? "Stop recording" : "Talk"}
              className={cn("flex h-28 w-28 select-none items-center justify-center rounded-full text-white shadow-lg transition-transform", state === "rec" ? "scale-110 animate-pulse bg-[#A3124B]" : "bg-[#C2185B]", state === "think" && "opacity-70")}
            >
              {state === "think" ? <LoaderCircle className="animate-spin" size={40} /> : <Mic size={44} />}
            </button>
            <p className="text-[13px] font-semibold text-[#6B6580]">{state === "rec" ? "Listening… tap when you're done" : state === "think" ? "Thinking…" : "Tap and talk"}</p>
            <button onClick={() => setMode("type")} className="flex items-center gap-1.5 text-[14px] font-bold text-[#C2185B]">
              <Keyboard size={16} /> Type instead
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            <textarea value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={300} rows={3} placeholder="Me as a 70s rock star with a motorcycle" className="w-full rounded-xl border-2 border-[#E2DCEB] p-3 text-[16px] outline-none focus:border-[#C2185B]" />
            <button onClick={() => ask({ text: typed })} disabled={!typed.trim() || state === "think"} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#1E1B2E] font-bold text-white disabled:opacity-60">
              {state === "think" && <LoaderCircle className="animate-spin" size={18} />} Send
            </button>
            <button onClick={() => setMode("voice")} className="mx-auto flex items-center gap-1.5 text-[14px] font-bold text-[#C2185B]">
              <Mic size={16} /> Talk instead
            </button>
          </div>
        )
      )}
      {err && <p className="mt-2 text-center text-[13px] font-semibold text-[#A3124B]">{err}</p>}
    </Panel>
  );
}

// ---------------------------------------------------------------- new photo

function PhotoPicker({ onClose, onPhoto }: { onClose: () => void; onPhoto: (data: string) => void }) {
  const [err, setErr] = useState<string | null>(null);
  const take = async (f: File | undefined) => {
    if (!f) return;
    try {
      onPhoto(await shrink(f));
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Panel onClose={onClose} title="New photo">
      <p className="text-[14px] text-[#4A4560]">A clear photo of your face works best. We&apos;ll make a new sheet from it.</p>
      <label className="mt-3 flex h-[52px] w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-[#C2185B] text-[17px] font-bold text-white">
        <Camera size={19} /> Take a selfie
        <input type="file" accept="image/*" capture="user" className="sr-only" onChange={(e) => take(e.target.files?.[0])} />
      </label>
      <label className="mt-2 flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-[#1E1B2E] bg-white font-bold">
        <ImagePlus size={18} /> Upload a photo
        <input type="file" accept="image/*" className="sr-only" onChange={(e) => take(e.target.files?.[0])} />
      </label>
      {err && <p className="mt-2 text-[13px] font-semibold text-[#A3124B]">{err}</p>}
    </Panel>
  );
}

// ---------------------------------------------------------------- my stickers

function Mine({ sheets, party, photos, styles, left, account, onClose, onSheet, onStyle, onPhoto, onAccount }: {
  sheets: HomeSheet[]; party: PartySheetCard[]; photos: string[]; styles: CustomStyle[]; left: number; account: boolean;
  onClose: () => void; onSheet: (c: Current) => void; onStyle: (s: CustomStyle) => void; onPhoto: (url: string) => void; onAccount: () => void;
}) {
  return (
    <motion.div className="fixed inset-0 z-40 overflow-y-auto bg-[#FFF7EC]" initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }} transition={{ type: "tween", duration: 0.22 }}>
      <div className="mx-auto max-w-md px-4 pb-10 pt-3">
        <header className="flex items-center gap-2">
          <button onClick={onClose} aria-label="Back" className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm"><ChevronLeft size={22} /></button>
          <h1 className="font-['Fredoka',system-ui] text-[26px] font-semibold">My stickers</h1>
        </header>
        {!account && (
          <button onClick={onAccount} className="mt-3 w-full rounded-2xl bg-[#1E1B2E] p-3 text-left text-white">
            <span className="block font-bold">Save your stickers</span>
            <span className="text-[13px] opacity-80">Add your number so you never lose them</span>
          </button>
        )}
        <h2 className="mt-5 text-[12px] font-bold uppercase tracking-wide text-[#6B6580]">My sheets</h2>
        <div className="mt-2 grid grid-cols-3 gap-2.5">
          {sheets.map((s) => (
            <button key={s.id} onClick={() => onSheet({ kind: "sheet", id: s.id })} className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-black/5">
              <img src={s.sheetUrl!} alt={s.label ?? "Sheet"} className="aspect-[39/67] w-full object-cover" />
              <span className="block truncate px-1.5 py-1 text-[11px] font-bold">{s.label ?? "Sheet"}</span>
            </button>
          ))}
          {party.map((x) => (
            <button key={x.orderId} onClick={() => onSheet({ kind: "party", orderId: x.orderId })} className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-black/5">
              <img src={x.url} alt={x.event} className="aspect-[39/67] w-full object-cover" />
              <span className="block truncate px-1.5 py-1 text-[11px] font-bold">{x.event}</span>
            </button>
          ))}
          {!sheets.length && !party.length && <p className="col-span-3 text-[14px] text-[#6B6580]">Your sheets show up here.</p>}
        </div>
        {styles.length > 0 && (
          <>
            <h2 className="mt-6 text-[12px] font-bold uppercase tracking-wide text-[#6B6580]">My styles</h2>
            <div className="mt-2 flex flex-wrap gap-2.5">
              {styles.map((s) => <Tile key={s.id} label={s.name} img={s.preview} active={false} onClick={() => onStyle(s)} />)}
            </div>
          </>
        )}
        {photos.length > 0 && (
          <>
            <h2 className="mt-6 text-[12px] font-bold uppercase tracking-wide text-[#6B6580]">My photos</h2>
            <p className="text-[12px] text-[#6B6580]">Tap one to make a new sheet from it</p>
            <div className="mt-2 grid grid-cols-4 gap-2">
              {photos.map((u) => (
                <button key={u} onClick={() => onPhoto(u)} className="aspect-square overflow-hidden rounded-xl ring-1 ring-black/5">
                  <img src={u} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          </>
        )}
        <p className="mt-6 text-center text-[13px] font-semibold text-[#6B6580]">{left} free {left === 1 ? "sheet" : "sheets"} left · every order unlocks 5 more</p>
      </div>
    </motion.div>
  );
}

// ---------------------------------------------------------------- shells

function Overlay({ children, onClose, dark }: { children: React.ReactNode; onClose: () => void; dark?: boolean }) {
  return (
    <motion.div className={cn("fixed inset-0 z-50 flex items-center justify-center p-4", dark ? "bg-black/85" : "bg-black/40")} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <button aria-label="Close" className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-[#1E1B2E]"><X size={20} /></button>
      <div onClick={(e) => e.stopPropagation()}>{children}</div>
    </motion.div>
  );
}

function Panel({ children, onClose, title, tall }: { children: React.ReactNode; onClose: () => void; title: string; tall?: boolean }) {
  return (
    <motion.div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div
        role="dialog"
        aria-label={title}
        className={cn("max-h-[92svh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-4 text-[#1E1B2E]", tall && "min-h-[70svh]")}
        style={{ color: INK }}
        initial={{ y: 40 }}
        animate={{ y: 0 }}
        exit={{ y: 40 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-['Fredoka',system-ui] text-[22px] font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F4F2F7]"><X size={18} /></button>
        </div>
        {children}
      </motion.div>
    </motion.div>
  );
}
