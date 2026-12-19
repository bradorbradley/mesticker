"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Camera, Check, ImagePlus, Loader2, Maximize2, Mic, Minus, Plus, ShoppingBag, Square, Truck, X } from "lucide-react";
import CameraCapture from "@/components/camera-capture";
import { DECK, deckLook } from "@/lib/studio-themes";
import { MAX_SHEETS, dollars, perSheet, sheetTotal } from "@/lib/studio-price";
import type { StudioSheet } from "@/lib/studio";
import { cn } from "@/lib/utils";

interface EventPart { orderId: string; event: string; date: string; sheets: string[]; stickers: string[]; hero: string | null }
interface Props {
  k: string;
  name: string | null;
  hasAccount: boolean;
  photoUrl: string | null;
  events: EventPart[];
  sheets: StudioSheet[];
  photos: string[];
  left: number;
  paid: boolean;
  /** a gift page: who it's from, and whether the first sheet is still free */
  gift?: { from: string | null; free: boolean; name: string | null } | null;
}

const GRAD = "bg-gradient-to-br from-[#7C5CFC] to-[#FF6B9D]";
const INK = "#1a1325";
const LADDER = [1, 2, 3, 5];
/** each look's card colour and emoji */
const SKIN: Record<string, { bg: string; emoji: string }> = {
  party: { bg: "from-[#fbe7ec] to-[#f1e6ff]", emoji: "🎉" },
  holiday: { bg: "from-[#e1f4e7] to-[#fdeee4]", emoji: "🎄" },
  chibi: { bg: "from-[#e6ecff] to-[#f6e8ff]", emoji: "🌸" },
  simpsons: { bg: "from-[#fff4cf] to-[#e3f1ff]", emoji: "🍩" },
  glam: { bg: "from-[#e8e4ff] to-[#ffe3ef]", emoji: "🥂" },
  idea: { bg: "from-[#f3ecff] to-[#e9f7ff]", emoji: "✨" },
};

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `Something went wrong (${r.status})`), j);
  return j as T;
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
function shrink(src: string, max = 1280): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL("image/jpeg", 0.88));
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

type Card =
  | { key: string; kind: "party"; title: string; sub: string; skin: string; img: string; orderId: string }
  | { key: string; kind: "sheet"; title: string; sub: string; skin: string; sheet: StudioSheet | null; fresh: boolean };

/**
 * A guest's page: one scrolling feed of full-size sheets (their party sheet, then the sheets we
 * made of them in other styles), one bag, one checkout. "+ New sheet" makes another from any photo.
 */
export default function MeStudio({ k, name, hasAccount: initialAccount, photoUrl, events, sheets: initialSheets, photos: savedPhotos, left: initialLeft, paid, gift }: Props) {
  const [account, setAccount] = useState(initialAccount);
  const [left, setLeft] = useState(initialLeft);
  const [error, setError] = useState<string | null>(null);
  const [sheets, setSheets] = useState<StudioSheet[]>(initialSheets);
  const upd = useCallback((id: number, f: (s: StudioSheet) => StudioSheet) => setSheets((all) => all.map((s) => (s.id === id ? f(s) : s))), []);

  // ---- the feed: sheets they made (newest first), their party sheet, then the ones we made for them
  const party = useMemo(() => events.filter((e) => e.sheets[0]), [events]);
  const cards: Card[] = useMemo(() => {
    const titleOf = (s: StudioSheet) => (s.label ? `You: ${s.label}` : `You, ${deckLook(s.look)?.name ?? "new"} edition`);
    return [
      ...sheets
        .filter((s) => !s.bonus)
        .map((s) => ({ key: `s${s.id}`, kind: "sheet" as const, title: titleOf(s), sub: "Your new sheet", skin: s.label ? "idea" : s.look, sheet: s, fresh: true })),
      ...party.map((e) => ({ key: `p${e.orderId}`, kind: "party" as const, title: "Your party sheet", sub: `${e.event} · the one you took home`, skin: "party", img: e.sheets[0], orderId: e.orderId })),
      ...DECK.map((d) => {
        const s = sheets.find((x) => x.bonus && x.look === d.id) ?? null;
        return { key: `d${d.id}`, kind: "sheet" as const, title: `You, ${d.name} edition`, sub: `New · ${d.tagline.toLowerCase()}`, skin: d.id, sheet: s, fresh: false };
      }),
    ];
  }, [party, sheets]);

  // ---- anything not finished yet gets finished here (normally it was all made before the link went out)
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    DECK.filter((d) => !initialSheets.some((s) => s.bonus && s.look === d.id)).forEach(async (d) => {
      for (let i = 0; i < 40; i++) {
        try {
          const r = await post<{ sheet?: StudioSheet }>("/api/me/deck", { k, look: d.id });
          if (r.sheet) return setSheets((all) => (all.some((s) => s.id === r.sheet!.id) ? all : [...all, r.sheet!]));
        } catch {
          if (i > 2) return;
        }
        await wait(6000);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const requested = useRef(new Set<string>());
  useEffect(() => {
    sheets.forEach((s) => {
      if (!s.hero || s.sheetUrl) return;
      const allDrawn = s.poses.every(Boolean);
      s.poses.forEach((done, i) => {
        const key = `${s.id}:${i}`;
        // a drawn sticker is skipped, unless every one is drawn and the sheet still needs laying out (one call does it)
        if ((done && !(allDrawn && i === 0)) || requested.current.has(key)) return;
        requested.current.add(key);
        post<{ url: string; sheetUrl?: string | null }>("/api/me/sheet/pose", { k, sheet: s.id, i })
          .catch(() => post<{ url: string; sheetUrl?: string | null }>("/api/me/sheet/pose", { k, sheet: s.id, i }))
          .then((p) => upd(s.id, (x) => ({ ...x, poses: x.poses.map((v, j) => (j === i ? p.url : v)), sheetUrl: p.sheetUrl ?? x.sheetUrl })))
          .catch(() => requested.current.delete(key));
      });
    });
  }, [sheets, k, upd]);

  // ---- the bag
  const [bag, setBag] = useState<Record<string, number>>({});
  const [bagOpen, setBagOpen] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const count = Object.values(bag).reduce((a, b) => a + b, 0);
  const setQty = (key: string, n: number) =>
    setBag((b) => {
      const others = Object.entries(b).reduce((a, [k2, v]) => a + (k2 === key ? 0 : v), 0);
      const q = Math.max(0, Math.min(n, MAX_SHEETS - others));
      const next = { ...b };
      if (q) next[key] = q;
      else delete next[key];
      return next;
    });
  const nextTier = LADDER.concat([10]).find((n) => n > count && perSheet(n) < perSheet(Math.max(1, count)));
  const cardOf = (key: string) => cards.find((c) => c.key === key);
  const imgOf = (c?: Card) => (!c ? null : c.kind === "party" ? c.img : c.sheet?.sheetUrl ?? c.sheet?.hero ?? null);
  const [ordering, setOrdering] = useState(false);
  const checkout = async () => {
    setOrdering(true);
    setError(null);
    try {
      const cart = Object.entries(bag).map(([key, qty]) => {
        const c = cardOf(key)!;
        if (c.kind === "party") return { party: c.orderId, qty };
        if (!c.sheet?.sheetUrl) throw new Error(`${c.title} is still being made, give it a moment!`);
        return { sheet: c.sheet.id, qty };
      });
      const r = await post<{ url: string }>("/api/me/order", { k, cart });
      window.location.href = r.url;
    } catch (e) {
      setError((e as Error).message);
      setOrdering(false);
    }
  };

  // ---- + New sheet
  const [maker, setMaker] = useState(false);
  const [photo, setPhoto] = useState<{ kind: "booth" } | { kind: "saved"; url: string } | { kind: "new"; data: string }>({ kind: "booth" });
  const [added, setAdded] = useState<string[]>([]);
  const [camera, setCamera] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [reveal, setReveal] = useState<number | null>(null);
  const [needEmail, setNeedEmail] = useState(false);
  const [form, setForm] = useState({ name: name ?? "", email: "", marketing: true });
  const [savingAcct, setSavingAcct] = useState(false);
  const photoSrc = photo.kind === "booth" ? photoUrl : photo.kind === "saved" ? photo.url : photo.data;
  const addPhoto = (data: string) => {
    setAdded((a) => [data, ...a].slice(0, 3));
    setPhoto({ kind: "new", data });
  };
  // what to draw: a ready-made look or an idea (spoken, tapped or typed); kept so the email step can resume it
  const want = useRef<{ look?: string; idea?: string }>({});
  const make = async (ok = false, w?: { look?: string; idea?: string }) => {
    if (w) want.current = w;
    if (!account && !ok) return setNeedEmail(true);
    const { look: wl, idea: wi } = want.current;
    if (!wl && !wi?.trim()) return;
    if (wi) setCurrent(wi.trim());
    setBusy(true);
    setError(null);
    try {
      const r = await post<{ sheet: StudioSheet; left: number }>("/api/me/sheet", {
        k,
        look: wi ? undefined : wl,
        idea: wi ? wi.trim() : undefined,
        photo: photo.kind === "new" ? photo.data : undefined,
        photoUrl: photo.kind === "saved" ? photo.url : undefined,
      });
      setLeft(r.left);
      setSheets((all) => [r.sheet, ...all]);
      setMaker(false);
      setReveal(r.sheet.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  // ---- talk to make: tap the mic, say what you want, we draw it (and suggest what's next)
  const [current, setCurrent] = useState<string | null>(null);
  const [talk, setTalk] = useState<"idle" | "rec" | "think">("idle");
  const [chat, setChat] = useState<{ said: string; reply: string } | null>(null);
  const [opts, setOpts] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const [typing, setTyping] = useState(false);
  const rec = useRef<MediaRecorder | null>(null);
  useEffect(() => {
    if (!maker) return;
    setOpts([]);
    post<{ options: string[] }>("/api/me/talk", { k, suggest: true, photoUrl: photo.kind === "saved" ? photo.url : undefined })
      .then((r) => setOpts(r.options))
      .catch(() => {});
  }, [maker, photo, k]);
  const say = (text: string) => {
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.05;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch {}
  };
  const ask = async (payload: { audio?: string; text?: string }) => {
    setTalk("think");
    setError(null);
    try {
      const r = await post<{ said: string; reply: string; idea: string; options: string[] }>("/api/me/talk", { k, ...payload, current: current ?? undefined, people: 1 });
      setChat({ said: r.said, reply: r.reply });
      if (r.options.length) setOpts(r.options);
      say(r.reply);
      setTalk("idle");
      make(false, { idea: r.idea });
    } catch (e) {
      setError((e as Error).message);
      setTalk("idle");
    }
  };
  const mic = async () => {
    if (talk === "rec") return rec.current?.stop();
    if (talk !== "idle") return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported?.(t)) ?? "";
      const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const parts: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && parts.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(parts, { type: r.mimeType || type || "audio/webm" });
        if (blob.size < 1500) return setTalk("idle");
        const fr = new FileReader();
        fr.onload = () => ask({ audio: String(fr.result).replace(/^data:([^;,]+)[^,]*,/, "data:$1;base64,") });
        fr.readAsDataURL(blob);
      };
      rec.current = r;
      r.start();
      setTalk("rec");
      setTimeout(() => r.state === "recording" && r.stop(), 30_000);
    } catch {
      setError("Couldn't use the mic. Allow it in your browser, or type it instead.");
      setTyping(true);
    }
  };

  const saveAccount = async () => {
    setSavingAcct(true);
    setError(null);
    try {
      await post("/api/me/account", { k, ...form });
      setAccount(true);
      setNeedEmail(false);
      setTimeout(() => make(true), 0);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSavingAcct(false);
    }
  };
  const revealed = reveal ? sheets.find((s) => s.id === reveal) : null;

  return (
    <main className="min-h-dvh bg-[#FBF9FE] text-[#1a1325]">
      <div className="mx-auto max-w-md pb-36">
        <header className="sticky top-0 z-20 flex items-center justify-between bg-[#FBF9FE]/90 px-5 pb-2 pt-3.5 backdrop-blur">
          <Link href="/" className="bg-gradient-to-br from-[#7C5CFC] to-[#FF6B9D] bg-clip-text font-display text-[21px] font-bold text-transparent">MeSticker</Link>
          <button onClick={() => { setError(null); setMaker(true); }} className="flex items-center gap-1.5 rounded-full bg-[#1a1325] px-3.5 py-2 text-[13.5px] font-extrabold text-white">
            <Plus size={16} strokeWidth={3} /> New sheet
          </button>
        </header>

        <div className="px-5 pb-4 pt-1">
          <h1 className="font-display text-[27px] font-bold leading-[1.08]">{name ? `${name}, your stickers 🎉` : "Your stickers 🎉"}</h1>
          <p className="mt-1.5 text-[14px] leading-snug text-[#7d7591]">
            {party[0] ? `From ${party[0].event.replace(/^The /, "")}` : "Your sheet"}, plus {DECK.length} new sheets we made of you. Scroll down ↓
          </p>
          {gift?.free && (
            <div className="mt-3 flex items-center gap-2.5 rounded-2xl bg-gradient-to-br from-[#efe9ff] to-[#ffe9f1] px-3.5 py-3 text-[14px] ring-1 ring-[#e4dcff]">
              <span className="text-[22px]">🎁</span>
              <span>
                <b>Your first sheet is on {gift.from || "us"}!</b> Add one to your bag. It&apos;s free at checkout, shipping included.
              </span>
            </div>
          )}
          {paid && (
            <div className="mt-3 flex items-center gap-2 rounded-2xl bg-emerald-50 px-3 py-2.5 text-[13.5px] text-emerald-900 ring-1 ring-emerald-200">
              <Truck size={16} className="shrink-0" /> <b>Order received!</b> We&apos;ll print and mail it in 3–5 days.
            </div>
          )}
        </div>

        <div className="grid gap-4 px-4">
          {cards.map((c) => {
            const qty = bag[c.key] ?? 0;
            const img = c.kind === "party" ? c.img : c.sheet?.sheetUrl ?? null;
            const s = c.kind === "sheet" ? c.sheet : null;
            const done = s ? s.poses.filter(Boolean).length : 0;
            return (
              <section key={c.key} className={cn("rounded-[28px] bg-gradient-to-br px-[18px] pb-4 pt-[18px]", SKIN[c.skin]?.bg ?? SKIN.idea.bg)}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="font-display text-[24px] font-bold leading-none">{c.title}</h2>
                    <div className="mt-1 text-[13px] text-[#5f5774]">{c.sub}</div>
                  </div>
                  {c.kind === "party" ? (
                    <span className="flex-none rounded-full bg-white px-2.5 py-1 text-[11.5px] font-extrabold text-[#7C5CFC]">🎉 Original</span>
                  ) : c.kind === "sheet" && c.fresh ? (
                    <span className="flex-none rounded-full bg-white px-2.5 py-1 text-[11.5px] font-extrabold text-[#7C5CFC]">✨ New</span>
                  ) : (
                    <span className="flex-none text-[22px]">{SKIN[c.skin]?.emoji}</span>
                  )}
                </div>
                <button onClick={() => img && setZoom(img)} className="my-4 flex w-full justify-center" aria-label="See the full sheet">
                  {img ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={img} alt={`${c.title} sticker sheet`} className="w-[78%] -rotate-2 rounded-xl bg-white shadow-[0_2px_3px_rgba(0,0,0,.06),0_22px_40px_rgba(40,10,80,.22)]" />
                  ) : (
                    <div className="relative flex aspect-[1170/2010] w-[78%] -rotate-2 flex-col items-center justify-center gap-2 overflow-hidden rounded-xl bg-white/80 shadow-[0_22px_40px_rgba(40,10,80,.14)]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {s?.hero && <img src={s.hero} alt="" className="absolute inset-x-6 top-8 h-1/2 w-auto self-center object-contain opacity-90" />}
                      <div className="absolute bottom-6 flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-[12.5px] font-extrabold text-[#7C5CFC] shadow">
                        <Loader2 size={14} className="animate-spin" /> {s?.hero ? `Making your sheet · ${done}/7` : "Drawing you…"}
                      </div>
                    </div>
                  )}
                </button>
                <div className="flex items-center gap-2.5">
                  {qty ? (
                    <>
                      <div className="flex h-[54px] flex-1 items-center justify-center gap-1.5 rounded-2xl bg-white text-[16px] font-extrabold text-emerald-700">
                        <Check size={18} strokeWidth={3} /> In your bag
                      </div>
                      <Stepper value={qty} onChange={(n) => setQty(c.key, n)} max={MAX_SHEETS - count + qty} />
                    </>
                  ) : (
                    <button onClick={() => setQty(c.key, 1)} disabled={!img || count >= MAX_SHEETS} className="flex h-[54px] flex-1 items-center justify-center gap-2 rounded-2xl bg-[#1a1325] text-[16.5px] font-extrabold text-white disabled:opacity-40">
                      {img ? <><Plus size={18} strokeWidth={3} /> Add to bag · {count ? dollars(perSheet(count + 1)) : "$10"}</> : "Almost ready…"}
                    </button>
                  )}
                  <button onClick={() => img && setZoom(img)} disabled={!img} aria-label="See it big" className="flex h-[54px] w-[54px] flex-none items-center justify-center rounded-2xl bg-white/80 text-[#1a1325] disabled:opacity-40">
                    <Maximize2 size={19} />
                  </button>
                </div>
              </section>
            );
          })}

          {/* the end of the feed: make another */}
          <button onClick={() => { setError(null); setMaker(true); }} className="rounded-[28px] border-2 border-dashed border-[#c9b9ff] bg-white px-5 py-6 text-center">
            <div className="text-[28px]">✨</div>
            <div className="mt-1 font-display text-[22px] font-bold">Make a new sheet</div>
            <div className="mt-1 text-[13.5px] text-[#7d7591]">Upload any photo, pick a style or type your own idea.</div>
            <div className={cn("mx-auto mt-4 flex h-12 w-fit items-center gap-2 rounded-2xl px-5 text-[15px] font-extrabold text-white", GRAD)}>
              <Plus size={17} strokeWidth={3} /> New sheet
            </div>
          </button>
        </div>
      </div>

      {/* the dock: price ladder, then the bag */}
      <div className="fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t from-[#FBF9FE] via-[#FBF9FE]/95 to-transparent px-4 pb-5 pt-6">
        <div className="mx-auto max-w-md">
          {count === 0 ? (
            <div className="flex gap-1 rounded-[18px] bg-white p-1.5 shadow-[0_8px_24px_rgba(30,10,60,.12)]">
              {LADDER.map((n) => (
                <div key={n} className={cn("flex-1 rounded-[13px] py-1.5 text-center", n === 3 && "bg-[#f1ecfb]")}>
                  <div className="text-[14px] font-extrabold">
                    {n} · {dollars(sheetTotal(n))}
                  </div>
                  <div className="text-[11px] font-bold text-[#7d7591]">{n === 1 ? "sheet" : `${dollars(perSheet(n))} each`}</div>
                </div>
              ))}
            </div>
          ) : (
            <>
              {nextTier && (
                <div className="mb-1.5 text-center text-[13px] font-extrabold text-[#7C5CFC]">
                  🔥 Add {nextTier - count} more → {dollars(perSheet(nextTier))} each (save {dollars(sheetTotal(count) + perSheet(nextTier) * (nextTier - count) - sheetTotal(nextTier))})
                </div>
              )}
              <button onClick={() => setBagOpen(true)} className="flex h-[62px] w-full items-center justify-between rounded-[18px] pl-4 pr-2 text-white shadow-[0_12px_30px_rgba(20,10,40,.28)]" style={{ background: INK }}>
                <span className="text-left">
                  <span className="flex items-center gap-2 text-[15px] font-extrabold">
                    <ShoppingBag size={18} /> {count} sheet{count > 1 ? "s" : ""} · {dollars(sheetTotal(count))}
                  </span>
                  <span className="block text-[12px] opacity-70">{count > 1 ? `${dollars(perSheet(count))} each · ` : ""}free shipping</span>
                </span>
                <span className={cn("flex h-[46px] items-center rounded-[13px] px-4 text-[15.5px] font-extrabold", GRAD)}>Checkout →</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* bag */}
      {bagOpen && (
        <Sheet onClose={() => setBagOpen(false)}>
          <div className="font-display text-[25px] font-bold">Your bag</div>
          <div className="mt-3 grid gap-3">
            {Object.entries(bag).map(([key, q]) => {
              const c = cardOf(key);
              const img = imgOf(c);
              return (
                <div key={key} className="flex items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {img ? <img src={img} alt="" className="h-[70px] w-[41px] rounded-md border border-[#ece6f6] bg-white object-cover" /> : <div className="h-[70px] w-[41px] rounded-md bg-[#f4f0fb]" />}
                  <div className="min-w-0 flex-1 text-[15px] font-extrabold leading-tight">{c?.title}</div>
                  <Stepper value={q} onChange={(n) => setQty(key, n)} max={MAX_SHEETS - count + q} small />
                </div>
              );
            })}
          </div>
          {nextTier && (
            <button onClick={() => setBagOpen(false)} className="mt-4 flex w-full items-center gap-2 rounded-2xl bg-gradient-to-br from-[#efe9ff] to-[#ffe9f1] px-3.5 py-3 text-left text-[13.5px]">
              <span className="text-[18px]">💸</span>
              <span className="flex-1">
                Add <b>{nextTier - count} more</b> and every sheet is <b>{dollars(perSheet(nextTier))}</b>
              </span>
              <b className="text-[#7C5CFC]">Browse →</b>
            </button>
          )}
          <div className="mt-4 flex items-center justify-between text-[15px]">
            <span className="text-[#7d7591]">
              {count} × {dollars(perSheet(count))} · free US shipping
            </span>
            <b className="text-[19px]">{dollars(sheetTotal(count))}</b>
          </div>
          {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
          <button onClick={checkout} disabled={ordering || !count} className="mt-4 flex h-[58px] w-full items-center justify-center gap-2 rounded-2xl text-[18px] font-extrabold text-white disabled:opacity-50" style={{ background: INK }}>
            {ordering && <Loader2 className="animate-spin" size={18} />} Pay · {dollars(sheetTotal(count))}
          </button>
          <p className="mt-2 text-center text-[12px] text-[#7d7591]">Apple Pay, Google Pay or card. Printed by us, mailed in 3–5 days.</p>
        </Sheet>
      )}

      {/* + New sheet */}
      {maker && (
        <Sheet onClose={() => setMaker(false)}>
          <div className="font-display text-[26px] font-bold leading-tight">Make a new sheet</div>
          <div className="text-[13.5px] text-[#7d7591]">Any photo, any style. Ready in about a minute.</div>

          <div className="mb-2 mt-4 text-[12px] font-extrabold uppercase tracking-wide text-[#7d7591]">1 · Who&apos;s on it?</div>
          <div className="flex gap-2.5 overflow-x-auto pb-1 [scrollbar-width:none]">
            <button onClick={() => fileRef.current?.click()} className="w-[76px] flex-none text-center">
              <div className="flex h-[76px] items-center justify-center rounded-2xl text-white" style={{ background: INK }}>
                <ImagePlus size={26} />
              </div>
              <div className="mt-1 text-[11.5px] font-extrabold">Upload</div>
            </button>
            <button onClick={() => setCamera(true)} className="w-[76px] flex-none text-center">
              <div className="flex h-[76px] items-center justify-center rounded-2xl text-white" style={{ background: INK }}>
                <Camera size={26} />
              </div>
              <div className="mt-1 text-[11.5px] font-extrabold">Selfie</div>
            </button>
            {[
              ...added.map((d) => ({ src: d, label: "New photo", on: photo.kind === "new" && photo.data === d, pick: { kind: "new", data: d } as const })),
              ...(photoUrl ? [{ src: photoUrl, label: "Party photo", on: photo.kind === "booth", pick: { kind: "booth" } as const }] : []),
              ...savedPhotos.slice(0, 4).map((u) => ({ src: u, label: "Your photo", on: photo.kind === "saved" && photo.url === u, pick: { kind: "saved", url: u } as const })),
            ].map((t) => (
              <button key={t.src.slice(-40)} onClick={() => setPhoto(t.pick)} className="w-[76px] flex-none text-center">
                <div className={cn("relative h-[76px] overflow-hidden rounded-2xl", t.on ? "ring-[3px] ring-[#7C5CFC]" : "ring-1 ring-black/10")}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={t.src} alt="" className="h-full w-full object-cover" />
                  {t.on && (
                    <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#7C5CFC] text-white">
                      <Check size={12} strokeWidth={3} />
                    </span>
                  )}
                </div>
                <div className={cn("mt-1 text-[11.5px] font-extrabold", t.on && "text-[#7C5CFC]")}>{t.label}</div>
              </button>
            ))}
          </div>

          <div className="mb-2 mt-4 text-[12px] font-extrabold uppercase tracking-wide text-[#7d7591]">2 · Tell us what you want</div>
          <button
            onClick={mic}
            disabled={talk === "think" || busy || left === 0}
            className={cn(
              "flex h-[72px] w-full items-center justify-center gap-3 rounded-2xl text-[18px] font-extrabold text-white shadow-[0_10px_24px_rgba(124,92,252,.32)] disabled:opacity-60",
              talk === "rec" ? "animate-pulse bg-[#ff3b5c]" : GRAD
            )}
          >
            {talk === "rec" ? <><Square size={20} fill="white" /> Listening… tap when done</> : talk === "think" ? <><Loader2 size={20} className="animate-spin" /> Got it, thinking…</> : <><Mic size={22} /> {current ? "Tap & say what to change" : "Tap & say it"}</>}
          </button>
          <div className="mt-1.5 text-center text-[12px] text-[#7d7591]">
            {current ? <>Now: <b>{current}</b></> : <>Like &ldquo;us as Mets superfans eating hot dogs&rdquo; or &ldquo;my niece as Wonder Woman&rdquo;</>}
          </div>
          {chat && (
            <div className="mt-3 space-y-1.5 text-[14px]">
              <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-[#1a1325] px-3 py-2 text-white">{chat.said}</div>
              <div className="w-fit max-w-[85%] rounded-2xl rounded-bl-md bg-[#f1ecfb] px-3 py-2 text-[#3b2a7a]">🎨 {chat.reply}</div>
            </div>
          )}
          <div className="mb-1.5 mt-4 text-[12px] font-extrabold uppercase tracking-wide text-[#7d7591]">Or tap one</div>
          <div className="flex flex-wrap gap-2">
            {opts.map((t) => (
              <button key={t} onClick={() => make(false, { idea: current ? `${current}. Change: ${t}` : t })} disabled={busy || left === 0} className="rounded-full bg-[#1a1325] px-3.5 py-2 text-[14px] font-extrabold text-white">
                ✨ {t}
              </button>
            ))}
            {DECK.map((d) => (
              <button key={d.id} onClick={() => make(false, { look: d.id })} disabled={busy || left === 0} className="rounded-full bg-[#f1ecfb] px-3.5 py-2 text-[14px] font-extrabold text-[#5a3fd6]">
                {SKIN[d.id]?.emoji ?? ""} {d.name}
              </button>
            ))}
          </div>
          {typing ? (
            <form onSubmit={(e) => { e.preventDefault(); if (typed.trim().length > 1) ask({ text: typed.trim() }); }} className="mt-3 flex gap-2">
              <input value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={200} autoFocus placeholder="Type what you want" className="min-w-0 flex-1 rounded-2xl border-2 border-[#7C5CFC] px-3.5 py-3 text-base outline-none" />
              <button type="submit" className={cn("rounded-2xl px-4 font-extrabold text-white", GRAD)}>Go</button>
            </form>
          ) : (
            <button onClick={() => setTyping(true)} className="mt-3 w-full text-center text-[13px] font-bold text-[#7C5CFC]">or type it instead</button>
          )}
          {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
          <div className="mt-3 text-center text-[12px] text-[#7d7591]">{left === 0 ? "Order a sheet to unlock 5 more" : `Free · ${left} left`}</div>
        </Sheet>
      )}

      {/* drawing */}
      {busy && (
        <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-4 bg-white/92 px-8 text-center backdrop-blur">
          <div className="rounded-full bg-[conic-gradient(#7C5CFC,#FF6B9D,#ffd36b,#7C5CFC)] p-1.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {photoSrc && <img src={photoSrc} alt="" className="h-40 w-40 animate-pulse rounded-full border-4 border-white object-cover" />}
          </div>
          <div className="font-display text-[27px] font-bold leading-tight">Drawing you…</div>
          <div className="text-[14px] text-[#7d7591]">About 30 seconds. Keep this open.</div>
        </div>
      )}

      {/* ta-da */}
      {revealed && (
        <div className="fixed inset-0 z-50 flex flex-col items-center overflow-y-auto bg-gradient-to-b from-[#f3ecff] to-[#fff2f6] px-6 pb-8 pt-10 text-center">
          <span className="rounded-full bg-white px-3 py-1 text-[12px] font-extrabold text-[#7C5CFC]">Ta-da! Your new sheet</span>
          <div className="mt-2 font-display text-[27px] font-bold leading-tight">{revealed.label ? `You: ${revealed.label}` : `You, ${deckLook(revealed.look)?.name} edition`}</div>
          <div className="mt-5 flex w-full flex-1 items-center justify-center">
            {revealed.sheetUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={revealed.sheetUrl} alt="" className="w-[78%] -rotate-2 animate-[pop_.5s_ease-out] rounded-xl bg-white shadow-[0_22px_44px_rgba(40,10,80,.25)]" />
            ) : (
              <div className="flex flex-col items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={revealed.hero!} alt="" className="max-h-[46dvh] w-auto animate-[pop_.6s_cubic-bezier(.2,1.4,.4,1)] object-contain drop-shadow-[0_16px_24px_rgba(60,20,90,.25)]" />
                <div className="flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-[13px] font-extrabold text-[#7C5CFC] shadow">
                  <Loader2 size={14} className="animate-spin" /> Making your full sheet · {revealed.poses.filter(Boolean).length}/7
                </div>
              </div>
            )}
          </div>
          <div className="mt-6 w-full max-w-sm">
            <button
              onClick={() => { setQty(`s${revealed.id}`, Math.max(1, bag[`s${revealed.id}`] ?? 0)); setReveal(null); window.scrollTo({ top: 0, behavior: "smooth" }); }}
              disabled={!revealed.sheetUrl}
              className="flex h-[58px] w-full items-center justify-center gap-2 rounded-2xl text-[17px] font-extrabold text-white disabled:opacity-50"
              style={{ background: INK }}
            >
              {revealed.sheetUrl ? <><Plus size={18} strokeWidth={3} /> Add to bag</> : "Almost ready…"}
            </button>
            <button onClick={() => { setCurrent(revealed.label ?? deckLook(revealed.look)?.name ?? null); setChat(null); setReveal(null); setMaker(true); }} className="mt-3 flex h-[50px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-[#7C5CFC] text-[16px] font-extrabold text-[#7C5CFC]">
              <Mic size={18} /> Change something
            </button>
            <button onClick={() => { setReveal(null); window.scrollTo({ top: 0, behavior: "smooth" }); }} className="mt-3 text-[15px] font-extrabold text-[#7C5CFC]">
              See all my sheets
            </button>
          </div>
        </div>
      )}

      {/* full sheet */}
      {zoom && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-4" onClick={() => setZoom(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoom} alt="Sticker sheet" className="max-h-full max-w-full rounded-xl bg-white" />
          <button aria-label="Close" className="absolute right-4 top-4 rounded-full bg-white/20 p-2 text-white">
            <X size={22} />
          </button>
        </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          const data = await new Promise<string>((res, rej) => {
            const r = new FileReader();
            r.onload = () => res(String(r.result));
            r.onerror = rej;
            r.readAsDataURL(f);
          }).catch(() => null);
          if (data) addPhoto(await shrink(data));
        }}
      />
      {camera && (
        <div className="fixed inset-0 z-[80] flex flex-col bg-black">
          <button onClick={() => setCamera(false)} aria-label="Close camera" className="absolute right-4 top-4 z-10 rounded-full bg-white/20 p-2 text-white">
            <X size={22} />
          </button>
          <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center p-4">
            <CameraCapture onCapture={async (img) => { setCamera(false); addPhoto(await shrink(img)); }} />
          </div>
        </div>
      )}
      {needEmail && (
        <Sheet onClose={() => setNeedEmail(false)} z="z-[65]">
          <div className="font-display text-[23px] font-bold leading-tight">Save your new sheet 🎨</div>
          <p className="mt-1 text-[14px] text-[#7d7591]">Your email keeps everything you make on your account.</p>
          <div className="mt-3 grid gap-2">
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="First name" className="rounded-2xl border-2 border-[#ece6f6] px-3.5 py-3 text-base outline-none focus:border-[#7C5CFC]" />
            <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} type="email" placeholder="Email" autoFocus className="rounded-2xl border-2 border-[#ece6f6] px-3.5 py-3 text-base outline-none focus:border-[#7C5CFC]" />
            <label className="flex items-center gap-2 text-[13px] text-[#7d7591]">
              <input type="checkbox" checked={form.marketing} onChange={(e) => setForm({ ...form, marketing: e.target.checked })} /> Send me new styles and offers
            </label>
            {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
            <button onClick={saveAccount} disabled={savingAcct || !form.email.includes("@")} className={cn("flex h-14 items-center justify-center gap-2 rounded-2xl text-[17px] font-extrabold text-white disabled:opacity-50", GRAD)}>
              {savingAcct && <Loader2 className="animate-spin" size={18} />} Continue
            </button>
            <p className="text-center text-[11px] text-[#7d7591]">
              By continuing you agree to our <a href="/terms" className="underline">Terms</a> and <a href="/privacy" className="underline">Privacy Policy</a>.
            </p>
          </div>
        </Sheet>
      )}
      <style>{`@keyframes pop{0%{transform:scale(.6) rotate(-2deg);opacity:0}100%{transform:scale(1) rotate(-2deg);opacity:1}}`}</style>
    </main>
  );
}

function Sheet({ children, onClose, z = "z-40" }: { children: React.ReactNode; onClose: () => void; z?: string }) {
  return (
    <div className={cn("fixed inset-0 flex items-end bg-black/45", z)} onClick={onClose}>
      <div className="relative mx-auto max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-white px-5 pb-7 pt-2.5" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-3 h-[5px] w-10 rounded-full bg-[#e3ddef]" />
        <button onClick={onClose} aria-label="Close" className="absolute right-4 top-4 p-1 text-[#7d7591]">
          <X size={20} />
        </button>
        {children}
      </div>
    </div>
  );
}

function Stepper({ value, onChange, max = MAX_SHEETS, small = false }: { value: number; onChange: (n: number) => void; max?: number; small?: boolean }) {
  return (
    <div className={cn("flex flex-none items-center rounded-2xl bg-white", small ? "h-10 border-[1.5px] border-[#ece6f6]" : "h-[54px]")}>
      <button aria-label="Fewer" onClick={() => onChange(value - 1)} className="flex h-full w-10 items-center justify-center text-[#7C5CFC]">
        <Minus size={18} strokeWidth={3} />
      </button>
      <span className="min-w-[20px] text-center text-[16px] font-extrabold">{value}</span>
      <button aria-label="More" onClick={() => onChange(value + 1)} disabled={value >= max} className="flex h-full w-10 items-center justify-center text-[#7C5CFC] disabled:opacity-30">
        <Plus size={18} strokeWidth={3} />
      </button>
    </div>
  );
}
