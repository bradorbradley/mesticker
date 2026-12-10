"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft, Check, Loader2, RefreshCw, Sparkles, Wand2 } from "lucide-react";
import CameraCapture from "@/components/camera-capture";
import UnifiedCheckout from "@/components/unified-checkout";
import OrderConfirmation from "@/components/order-confirmation";
import { useCart } from "@/lib/cart";
import { formatPrice } from "@/lib/pricing";
import { composeSheetClient } from "@/lib/compose-sheet-client";
import { CUSTOM_THEME, SHEET_THEMES, type SheetTheme } from "@/lib/sheet-themes";
import { HERO_REPRINT } from "@/lib/sheet-prompts";
import { cn } from "@/lib/utils";

type Step = "design" | "photo" | "sheet";
interface Slot {
  text: string;
  status: "waiting" | "loading" | "done" | "error";
  image?: string;
  prompt?: string;
}

const IDEAS = ["Christmas martini", "30th birthday in Vegas", "ski trip", "cowgirl bachelorette", "beach day", "coffee addict"];

/** Downscale a data URL so requests stay small (PNG keeps sticker transparency). */
function shrink(src: string, max: number, type: "image/jpeg" | "image/png"): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL(type, 0.9));
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Something went wrong (${r.status})`);
  return j as T;
}

export default function SheetDesigner() {
  const cart = useCart();
  const [step, setStep] = useState<Step>("design");
  const [theme, setTheme] = useState<SheetTheme | null>(null);
  const [keywords, setKeywords] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [remix, setRemix] = useState("");
  const [sheet, setSheet] = useState<string | null>(null);
  const runId = useRef(0);

  // checkout
  const [checkout, setCheckout] = useState<{ clientSecret: string; paymentIntentId: string; amount: number } | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [paid, setPaid] = useState(false);

  const active = theme ?? CUSTOM_THEME;
  const canDesign = !!theme || keywords.trim().length > 2;
  const hero = slots[0]?.status === "done" ? slots[0] : null;
  const allDone = slots.length === 6 && slots.every((s) => s.status === "done");
  const busy = slots.some((s) => s.status === "loading" || s.status === "waiting");

  const patch = (i: number, s: Partial<Slot>) => setSlots((prev) => prev.map((x, j) => (j === i ? { ...x, ...s } : x)));

  const makePose = useCallback(async (run: number, i: number, heroImg: string, text: string) => {
    patch(i, { status: "loading", text });
    try {
      const r = await post<{ image: string; prompt: string }>("/api/sheets/sticker", { image: heroImg, kind: "pose", text });
      if (runId.current === run) patch(i, { status: "done", image: r.image, prompt: r.prompt });
    } catch {
      if (runId.current === run) patch(i, { status: "error" });
    }
  }, []);

  /** Plan the poses for the theme + keywords, then make the hero (unless kept) and the five poses. */
  const build = useCallback(
    async (words: string, keepHero?: Slot) => {
      const run = ++runId.current;
      setError(null);
      setSheet(null);
      setCheckout(null);
      setSlots(Array.from({ length: 6 }, (_, i) => (i === 0 && keepHero ? keepHero : { text: "", status: "waiting" })));
      try {
        const plan = await post<{ look: string; poses: string[] }>("/api/sheets/plan", { theme: active.id, keywords: words });
        if (runId.current !== run) return;
        let heroSlot = keepHero;
        if (!heroSlot) {
          patch(0, { status: "loading", text: plan.look });
          const small = await shrink(photo!, 1024, "image/jpeg");
          const r = await post<{ image: string }>("/api/sheets/sticker", { image: small, kind: "hero", text: plan.look });
          if (runId.current !== run) return;
          heroSlot = { text: plan.look, status: "done", image: r.image, prompt: HERO_REPRINT };
          patch(0, heroSlot);
        }
        const heroImg = await shrink(heroSlot.image!, 768, "image/png");
        plan.poses.slice(0, 5).forEach((p, k) => makePose(run, k + 1, heroImg, p));
      } catch (e) {
        if (runId.current !== run) return;
        setError(e instanceof Error ? e.message : "Something went wrong");
        setSlots((prev) => prev.map((s) => (s.status === "done" ? s : { ...s, status: "error" })));
      }
    },
    [active.id, photo, makePose]
  );

  // start once the photo is in
  useEffect(() => {
    if (step === "sheet" && photo && slots.length === 0) build(keywords);
  }, [step, photo, slots.length, build, keywords]);

  // compose the printable sheet when all six are ready
  useEffect(() => {
    if (!allDone) return;
    let live = true;
    composeSheetClient(slots.map((s) => s.image!)).then((s) => live && setSheet(s)).catch(() => {});
    return () => {
      live = false;
    };
  }, [allDone, slots]);

  const redo = async (i: number) => {
    if (!hero || i === 0) return;
    const heroImg = await shrink(hero.image!, 768, "image/png");
    makePose(runId.current, i, heroImg, slots[i].text || active.poses[i - 1]);
  };

  const buy = async () => {
    if (!sheet || !hero) return;
    setCreatingOrder(true);
    setCheckoutError(null);
    cart.clear();
    const item = {
      kind: "variations" as const,
      composedImage: sheet,
      thumbnail: hero.image!,
      label: `${active.name === "Your idea" ? "Custom" : active.name} sticker sheet`,
      sourceCartoon: await shrink(hero.image!, 900, "image/png"),
      prompts: slots.map((s) => s.prompt!),
    };
    cart.addItem(item);
    try {
      const data = await post<{ clientSecret: string; paymentIntentId: string; amount: number }>("/api/order", {
        items: [{ generatedImage: await shrink(item.composedImage, 700, "image/jpeg"), stylePreset: `sheet-${active.id}`, sheetVariant: "pack", tierId: "sheet-1", sourceCartoon: item.sourceCartoon, prompts: item.prompts }],
        totalCents: 1499,
      });
      setCheckout(data);
    } catch (e) {
      setCheckoutError(e instanceof Error ? e.message : "Checkout failed");
    } finally {
      setCreatingOrder(false);
    }
  };

  const startOver = () => {
    runId.current++;
    setStep("design");
    setSlots([]);
    setSheet(null);
    setCheckout(null);
    setPaid(false);
    setError(null);
  };

  const chips = useMemo(() => (theme ? theme.remixes : IDEAS), [theme]);
  const addWord = (w: string) => setKeywords((k) => (k.toLowerCase().includes(w.toLowerCase()) ? k : k ? `${k}, ${w}` : w));

  return (
    <main className="min-h-screen bg-gradient-to-b from-[#fff7ef] to-[#fdeef4]">
      <div className="mx-auto max-w-md px-4 pb-16 pt-5">
        <header className="mb-5 flex items-center justify-between">
          {step === "design" ? (
            <Link href="/" className="text-lg font-black tracking-tight text-primary">MeSticker</Link>
          ) : (
            <button onClick={() => (step === "photo" ? setStep("design") : startOver())} className="flex items-center gap-1 text-sm font-semibold text-muted-foreground">
              <ArrowLeft size={16} /> {step === "photo" ? "Back" : "Start over"}
            </button>
          )}
          <span className="rounded-full bg-white/80 px-3 py-1 text-xs font-bold text-muted-foreground shadow-sm">
            {step === "design" ? "1 · Design" : step === "photo" ? "2 · Your photo" : "3 · Your sheet"}
          </span>
        </header>

        <AnimatePresence mode="wait">
          {step === "design" && (
            <motion.section key="design" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }}>
              <h1 className="text-3xl font-black leading-tight tracking-tight">Design your whole sticker sheet</h1>
              <p className="mt-2 text-sm text-muted-foreground">Pick a vibe or type your own. We cartoon you into a full sheet of themed stickers, printed and shipped free.</p>

              <div className="mt-5 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-black/5">
                <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  <Wand2 size={14} /> {theme ? `${theme.emoji} ${theme.name}, plus…` : "Describe your sheet"}
                </label>
                <input
                  value={keywords}
                  onChange={(e) => setKeywords(e.target.value)}
                  maxLength={200}
                  placeholder={theme ? "add a twist, e.g. martini, red dress" : "e.g. Christmas martini, ski trip, 30th in Vegas"}
                  className="mt-2 w-full rounded-xl border border-border bg-[#fafafa] px-3 py-3 text-base outline-none focus:border-primary"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {chips.map((c) => (
                    <button key={c} onClick={() => addWord(c)} className="rounded-full border border-border bg-white px-2.5 py-1 text-xs font-semibold text-foreground/80 active:scale-95">
                      + {c}
                    </button>
                  ))}
                </div>
              </div>

              <h2 className="mb-2 mt-6 text-sm font-bold uppercase tracking-wide text-muted-foreground">Or start from a vibe</h2>
              <div className="grid grid-cols-2 gap-3">
                {SHEET_THEMES.map((t) => {
                  const on = theme?.id === t.id;
                  return (
                    <button
                      key={t.id}
                      onClick={() => setTheme(on ? null : t)}
                      className={cn("relative overflow-hidden rounded-2xl bg-white text-left shadow-sm ring-2 transition active:scale-[0.98]", on ? "ring-primary" : "ring-transparent")}
                      style={on ? { boxShadow: `0 0 0 3px ${t.color}33` } : undefined}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={t.example} alt={`${t.name} sticker sheet example`} className="aspect-[9/16] w-full object-cover" loading="lazy" />
                      <div className="p-2.5">
                        <div className="text-sm font-black">{t.emoji} {t.name}</div>
                        <div className="text-xs text-muted-foreground">{t.blurb}</div>
                      </div>
                      {on && (
                        <span className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full text-white shadow" style={{ background: t.color }}>
                          <Check size={16} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="sticky bottom-4 mt-6">
                <button
                  disabled={!canDesign}
                  onClick={() => setStep("photo")}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-primary py-4 text-base font-black text-primary-foreground shadow-lg disabled:bg-neutral-300 disabled:text-neutral-600"
                >
                  <Sparkles size={18} /> {canDesign ? "Next: add your photo" : "Pick a vibe or type an idea"}
                </button>
              </div>
            </motion.section>
          )}

          {step === "photo" && (
            <motion.section key="photo" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }}>
              <h1 className="text-2xl font-black tracking-tight">Now a photo of you</h1>
              <p className="mb-4 mt-1 text-sm text-muted-foreground">Face the camera in good light. One person per sheet.</p>
              <CameraCapture
                onCapture={(img) => {
                  setPhoto(img);
                  setSlots([]);
                  setStep("sheet");
                }}
              />
            </motion.section>
          )}

          {step === "sheet" && (
            <motion.section key="sheet" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }}>
              <h1 className="text-2xl font-black tracking-tight">
                {allDone ? "Your sheet is ready 🎉" : `Designing your ${active.id === "custom" ? "" : active.name + " "}sheet…`}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {allDone ? "Tap any sticker to redo it, or remix the whole sheet below." : hero ? "You're cartooned! Making the rest of your stickers…" : "Cartooning you first, about 30 seconds."}
              </p>

              {/* the sheet */}
              <div className="mt-4 rounded-3xl bg-white p-3 shadow-md ring-1 ring-black/5">
                <div className="grid grid-cols-2 gap-2">
                  {slots.map((s, i) => (
                    <button
                      key={i}
                      disabled={i === 0 || s.status === "loading" || busy}
                      onClick={() => redo(i)}
                      className={cn("relative flex aspect-square items-center justify-center rounded-2xl", s.status === "done" ? "bg-[repeating-conic-gradient(#f6f6f6_0_25%,#fff_0_50%)] bg-[length:16px_16px]" : "bg-muted/40")}
                    >
                      {s.status === "done" && s.image ? (
                        <motion.img initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} src={s.image} alt="" className="h-full w-full object-contain p-1" />
                      ) : s.status === "error" ? (
                        <span className="flex flex-col items-center gap-1 text-xs font-semibold text-muted-foreground">
                          <RefreshCw size={18} /> Tap to retry
                        </span>
                      ) : (
                        <span className="flex flex-col items-center gap-2 px-3 text-center text-[11px] leading-tight text-muted-foreground">
                          <Loader2 size={20} className={cn(s.status === "loading" && "animate-spin")} />
                          {s.status === "loading" && s.text ? s.text : i === 0 ? "You, cartooned" : "Up next"}
                        </span>
                      )}
                      {i === 0 && s.status === "done" && <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-bold text-white">YOU</span>}
                    </button>
                  ))}
                </div>
              </div>

              {error && (
                <div className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">
                  {error}{" "}
                  <button className="font-bold underline" onClick={() => (hero ? build(keywords, hero) : setStep("photo"))}>
                    {hero ? "Try again" : "Use another photo"}
                  </button>
                </div>
              )}

              {/* remix */}
              {hero && !busy && !paid && (
                <div className="mt-4 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-black/5">
                  <label className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Remix the other 5 stickers</label>
                  <div className="mt-2 flex gap-2">
                    <input
                      value={remix}
                      onChange={(e) => setRemix(e.target.value)}
                      maxLength={200}
                      placeholder="e.g. more martinis, snowboarding, cat"
                      className="min-w-0 flex-1 rounded-xl border border-border bg-[#fafafa] px-3 py-2.5 text-base outline-none focus:border-primary"
                    />
                    <button
                      onClick={() => {
                        const w = [keywords, remix].filter(Boolean).join(", ");
                        setKeywords(w);
                        setRemix("");
                        build(w, hero);
                      }}
                      className="rounded-xl bg-neutral-900 px-4 text-sm font-bold text-white"
                    >
                      Remix
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {active.remixes.slice(0, 4).map((c) => (
                      <button key={c} onClick={() => setRemix(c)} className="rounded-full border border-border px-2.5 py-1 text-xs font-semibold text-foreground/80">
                        {c}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* buy */}
              {allDone && (
                <div className="mt-4">
                  {paid ? (
                    <OrderConfirmation imageUrl={hero?.image || ""} quantity={1} onNewSticker={startOver} />
                  ) : checkout ? (
                    <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-black/5">
                      <UnifiedCheckout
                        clientSecret={checkout.clientSecret}
                        paymentIntentId={checkout.paymentIntentId}
                        amount={checkout.amount}
                        cartItems={cart.items.map((i) => ({
                          id: i.id,
                          generatedImage: i.composedImage,
                          originalImage: photo || "",
                          stylePreset: `sheet-${active.id}`,
                          sheetVariant: "pack" as const,
                          tierId: "sheet-1",
                        }))}
                        onSuccess={() => {
                          setPaid(true);
                          cart.clear();
                        }}
                        onError={(e) => setCheckoutError(e)}
                        compact
                      />
                    </div>
                  ) : (
                    <button
                      onClick={buy}
                      disabled={!sheet || creatingOrder}
                      className="flex w-full items-center justify-center gap-2 rounded-2xl bg-primary py-4 text-base font-black text-primary-foreground shadow-lg disabled:opacity-50"
                    >
                      {creatingOrder || !sheet ? <Loader2 size={18} className="animate-spin" /> : null}
                      Get this sheet · {formatPrice(1499)} · free shipping
                    </button>
                  )}
                  {checkoutError && <p className="mt-2 text-center text-sm text-red-600">{checkoutError}</p>}
                  <p className="mt-2 text-center text-xs text-muted-foreground">Kiss-cut vinyl stickers, printed in high quality and shipped free in the US.</p>
                </div>
              )}
            </motion.section>
          )}
        </AnimatePresence>
      </div>
    </main>
  );
}
