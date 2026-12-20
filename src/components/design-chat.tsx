"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUp, ChevronLeft, Keyboard, LoaderCircle, Mic, Paperclip, ShoppingBag, Sparkles, X } from "lucide-react";
import type { HomeSheet } from "@/components/sticker-home";
import { cn } from "@/lib/utils";

/**
 * "Design with me": a chat with our art director, voice first. They say what they want, it sketches
 * the main sticker, then makes the 12-sticker sheet right here in the chat, then changes it in place
 * ("swap the rollerblading one", "make the title say Uncle Craig", "add her mom" with a photo).
 * Everything is saved to their account; the finished sheet orders like any other.
 */

interface Msg { id: string; role: "user" | "assistant"; text?: string; image?: string; sheetId?: number; chips?: string[]; action?: "account" | "limit" | "order" }
interface ChatView { id: number; ui: Msg[]; sheetId: number | null; left: number; redrawsLeft: number; turnsLeft: number }
export interface DesignOpen { sheetId?: number; photoUrl?: string | null; fresh?: boolean }

const FREDOKA = "font-['Fredoka',system-ui]";

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `Something went wrong (${r.status})`), j);
  return j as T;
}
async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  const q = [...items];
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => {
    while (q.length) await fn(q.shift()!);
  }));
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

export default function DesignChat({ k, open, sheets, onSheet, onOrder, onAccount, onClose }: {
  k: string;
  open: DesignOpen;
  sheets: HomeSheet[];
  onSheet: (s: HomeSheet) => void;
  onOrder: (sheetId: number) => void;
  onAccount: () => void;
  onClose: () => void;
}) {
  const [chat, setChat] = useState<ChatView | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [mode, setMode] = useState<"voice" | "type">("voice");
  const [rec, setRec] = useState<"idle" | "rec">("idle");
  const [typed, setTyped] = useState("");
  const [filling, setFilling] = useState<Set<number>>(new Set());
  const [zoom, setZoom] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const downAt = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);
  const sheetsRef = useRef(sheets);
  sheetsRef.current = sheets;

  // open (or resume) the chat
  useEffect(() => {
    let live = true;
    post<{ chat: ChatView }>("/api/me/design", { k, open })
      .then((r) => {
        if (!live) return;
        setChat(r.chat);
        setMsgs(r.chat.ui);
      })
      .catch((e) => live && setErr((e as Error).message));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [msgs.length, status, filling.size]);

  // the phone's back button closes the chat
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    window.history.pushState({ design: true }, "");
    const onPop = () => closeRef.current();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const close = () => (window.history.state?.design ? window.history.back() : onClose());

  /** Draw whatever a sheet is missing, then lay it out (a new sheet, a swapped sticker, a new title). */
  const fillSheet = useCallback(
    async (id: number, base?: HomeSheet) => {
      setFilling((f) => new Set(f).add(id));
      let s = base ?? sheetsRef.current.find((x) => x.id === id) ?? null;
      try {
        for (let round = 0; round < 3; round++) {
          const r = await post<{ sheetUrl?: string | null; title?: string | null; missing?: number[] }>("/api/me/finish", { k, sheet: id });
          if (r.sheetUrl) {
            if (s) onSheet({ ...s, sheetUrl: r.sheetUrl, title: r.title ?? s.title });
            return;
          }
          const missing = r.missing ?? [];
          if (s) {
            s = { ...s, sheetUrl: null, poses: s.poses.map((p, i) => (missing.includes(i) ? null : p)) };
            onSheet(s);
          }
          await pool(missing, 6, async (i) => {
            for (let t = 0; t < 2; t++) {
              try {
                const p = await post<{ url: string }>("/api/me/sheet/pose", { k, sheet: id, i });
                if (s) {
                  s = { ...s, poses: s.poses.map((x, j) => (j === i ? p.url : x)) };
                  onSheet(s);
                }
                return;
              } catch {
                await new Promise((res) => setTimeout(res, 1500));
              }
            }
          });
        }
        setErr("A sticker didn't come out. Say \"try again\" and I'll redo it.");
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setFilling((f) => {
          const n = new Set(f);
          n.delete(id);
          return n;
        });
      }
    },
    [k, onSheet]
  );

  // a sheet left half-drawn (they closed the chat mid-way): finish it
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || !chat?.sheetId) return;
    const s = sheetsRef.current.find((x) => x.id === chat.sheetId);
    if (s && !s.sheetUrl) {
      resumed.current = true;
      fillSheet(s.id, s);
    }
  }, [chat?.sheetId, fillSheet]);

  const send = async (payload: { text?: string; audio?: string; photo?: string }) => {
    if (!chat || busy) return;
    setBusy(true);
    setErr(null);
    setStatus(payload.audio ? "Listening…" : "Thinking…");
    setTyped("");
    try {
      const r = await fetch("/api/me/design", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ k, chat: chat.id, ...payload }) });
      if (!r.ok || !r.body) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j.error || "Something hiccuped, try again");
      }
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          let e: Record<string, unknown>;
          try {
            e = JSON.parse(line);
          } catch {
            continue;
          }
          if (e.type === "status") setStatus(String(e.text));
          else if (e.type === "message") {
            const m = e.message as Msg;
            setMsgs((all) => (all.some((x) => x.id === m.id) ? all : [...all, m]));
          } else if (e.type === "said") setMsgs((all) => [...all, { id: `s${Date.now()}`, role: "user", text: String(e.text) }]);
          else if (e.type === "sheet") {
            const s = e.sheet as unknown as HomeSheet;
            onSheet(s);
            if (!e.hold) fillSheet(s.id, s);
          } else if (e.type === "fill") {
            const id = Number(e.sheetId);
            const s = sheetsRef.current.find((x) => x.id === id);
            if (s) onSheet({ ...s, sheetUrl: null, ...(e.title !== undefined ? { title: (e.title as string | null) ?? null } : {}) });
            fillSheet(id);
          } else if (e.type === "budget") setChat((c) => (c ? { ...c, left: Number(e.left), redrawsLeft: Number(e.redrawsLeft), turnsLeft: Number(e.turnsLeft) } : c));
          else if (e.type === "error") setErr(String(e.error));
          else if (e.type === "done" && e.chat) setChat(e.chat as ChatView);
        }
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
      setStatus(null);
    }
  };

  // ---------------------------------------------------------------- voice

  const startRec = async () => {
    if (busy || rec === "rec") return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported?.(t)) ?? "";
      const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const parts: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && parts.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setRec("idle");
        const blob = new Blob(parts, { type: r.mimeType || type || "audio/webm" });
        if (blob.size < 1500) return;
        const fr = new FileReader();
        fr.onload = () => send({ audio: String(fr.result).replace(/^data:([^;,]+)[^,]*,/, "data:$1;base64,") });
        fr.readAsDataURL(blob);
      };
      recorder.current = r;
      r.start();
      setRec("rec");
      setTimeout(() => r.state === "recording" && r.stop(), 45_000);
    } catch {
      setErr("Couldn't use the mic. Allow it in your browser, or type instead.");
      setMode("type");
    }
  };
  const stopRec = () => recorder.current?.state === "recording" && recorder.current.stop();
  // tap to start, tap to stop; or hold and let go
  const micDown = () => {
    downAt.current = Date.now();
    if (rec === "rec") stopRec();
    else startRec();
  };
  const micUp = () => {
    if (rec === "rec" && Date.now() - downAt.current > 700) stopRec();
  };

  const attach = async (f: File | undefined) => {
    if (!f) return;
    try {
      const data = await shrink(f);
      send({ photo: data, text: typed.trim() || undefined });
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const lastChips = [...msgs].reverse().find((m) => m.role === "assistant" && (m.text || m.chips))?.chips ?? [];
  const out = chat ? chat.turnsLeft <= 0 : false;

  return (
    <motion.div className="fixed inset-0 z-40 flex flex-col bg-[#FFF7EC] text-[#1E1B2E]" initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 24, opacity: 0 }} role="dialog" aria-label="Design with me" data-busy={busy || filling.size > 0 ? "true" : "false"}>
      <header className="border-b border-black/[0.05] bg-[#FFF7EC]/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-md items-center justify-between px-3">
          <button onClick={close} className="flex h-10 items-center gap-0.5 rounded-full pl-1 pr-3 text-[15px] font-bold" aria-label="Back to my sheet">
            <ChevronLeft size={24} /> Back
          </button>
          <div className="text-center">
            <p className={cn(FREDOKA, "text-[18px] font-semibold leading-tight")}>Design with me</p>
            {chat && chat.left < 900 && <p className="text-[11px] font-semibold text-[#6B6580]">{chat.left} free {chat.left === 1 ? "sheet" : "sheets"} · {chat.redrawsLeft} changes left</p>}
          </div>
          <span className="w-[72px]" />
        </div>
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-md space-y-3 px-4 py-4">
          {!chat && !err && (
            <div className="flex items-center justify-center gap-2 py-16 text-[15px] font-semibold text-[#6B6580]">
              <LoaderCircle className="animate-spin" size={20} /> Getting your sketchbook…
            </div>
          )}
          {msgs.map((m) => (
            <Bubble key={m.id} m={m} sheet={m.sheetId ? sheets.find((s) => s.id === m.sheetId) ?? null : null} drawing={!!m.sheetId && filling.has(m.sheetId)} onZoom={setZoom} onOrder={onOrder} onAccount={onAccount} />
          ))}
          {(status || busy) && (
            <div className="flex max-w-[85%] items-center gap-2 rounded-2xl rounded-bl-md bg-white px-3.5 py-2.5 text-[14px] font-semibold text-[#6B6580] shadow-sm">
              <span className="flex gap-1">
                {[0, 1, 2].map((i) => <motion.span key={i} className="h-1.5 w-1.5 rounded-full bg-[#C2185B]" animate={{ opacity: [0.3, 1, 0.3] }} transition={{ duration: 1, repeat: Infinity, delay: i * 0.18 }} />)}
              </span>
              {status ?? "Thinking it up…"}
            </div>
          )}
          {/* while the main sticker draws: a card sketching itself, so there's always something moving */}
          {status?.startsWith("Drawing") && (
            <div className="relative h-56 w-56 overflow-hidden rounded-3xl bg-white shadow-sm">
              <motion.div className="absolute inset-0 bg-gradient-to-r from-transparent via-[#FDE8EF] to-transparent" animate={{ x: ["-100%", "100%"] }} transition={{ duration: 1.3, repeat: Infinity, ease: "linear" }} />
              <motion.div className="absolute inset-0 flex items-center justify-center" animate={{ rotate: [-8, 8, -8], y: [0, -6, 0] }} transition={{ duration: 1.6, repeat: Infinity }}>
                <Sparkles size={44} className="text-[#C2185B]" />
              </motion.div>
              <p className="absolute inset-x-0 bottom-3 text-center text-[13px] font-bold text-[#6B6580]">Sketching you…</p>
            </div>
          )}
          {err && <p className="rounded-xl bg-[#FDE8EF] px-3 py-2 text-center text-[13px] font-semibold text-[#A3124B]">{err}</p>}
          <div ref={endRef} />
        </div>
      </div>

      {/* composer: quick replies, then the mic (or a text box) */}
      <div className="border-t border-black/[0.05] bg-white/90 pb-[max(10px,env(safe-area-inset-bottom))] backdrop-blur">
        <div className="mx-auto max-w-md px-3 pt-2.5">
          {!!lastChips.length && !busy && !out && (
            <div className="-mx-3 mb-2.5 flex gap-2 overflow-x-auto px-3 [scrollbar-width:none]">
              {lastChips.map((c) => (
                <button key={c} onClick={() => send({ text: c })} className="shrink-0 rounded-full border-2 border-[#C2185B]/25 bg-[#FDE8EF] px-3.5 py-2 text-[14px] font-bold text-[#A3124B] active:scale-95">
                  {c}
                </button>
              ))}
            </div>
          )}
          {out ? (
            <p className="py-3 text-center text-[14px] font-semibold text-[#6B6580]">This chat is full! Order your sheet, or close and start a new design.</p>
          ) : mode === "voice" ? (
            <div className="flex items-center justify-between px-2 pb-1">
              <label className={cn("flex h-12 w-12 cursor-pointer items-center justify-center rounded-full bg-[#F4F0FA] text-[#1E1B2E]", (busy || !chat) && "pointer-events-none opacity-40")} aria-label="Add a photo">
                <Paperclip size={20} />
                <input type="file" accept="image/*" className="sr-only" onChange={(e) => { attach(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
              <div className="flex flex-col items-center gap-1">
                <button
                  onPointerDown={micDown}
                  onPointerUp={micUp}
                  disabled={busy || !chat}
                  aria-label={rec === "rec" ? "Stop and send" : "Talk"}
                  className={cn("flex h-[72px] w-[72px] select-none items-center justify-center rounded-full text-white shadow-[0_8px_20px_rgba(194,24,91,0.35)] transition-transform", rec === "rec" ? "scale-110 animate-pulse bg-[#A3124B]" : "bg-[#C2185B]", (busy || !chat) && "opacity-50")}
                >
                  {busy ? <LoaderCircle className="animate-spin" size={30} /> : <Mic size={32} />}
                </button>
                <span className="text-[12px] font-bold text-[#6B6580]">{rec === "rec" ? "Listening… tap to send" : busy ? "Working on it…" : "Tap and talk"}</span>
              </div>
              <button onClick={() => setMode("type")} className="flex h-12 w-12 flex-col items-center justify-center rounded-full bg-[#F4F0FA] text-[#1E1B2E]" aria-label="Type instead">
                <Keyboard size={20} />
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); if (typed.trim()) send({ text: typed.trim() }); }} className="flex items-end gap-2 pb-1">
              <label className={cn("flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#F4F0FA]", (busy || !chat) && "pointer-events-none opacity-40")} aria-label="Add a photo">
                <Paperclip size={19} />
                <input type="file" accept="image/*" className="sr-only" onChange={(e) => { attach(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
              <textarea
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (typed.trim()) send({ text: typed.trim() }); } }}
                rows={1}
                maxLength={500}
                placeholder="Tell me what you want…"
                aria-label="Message"
                className="max-h-28 min-h-[44px] flex-1 resize-none rounded-[22px] border-2 border-[#E2DCEB] bg-white px-4 py-2.5 text-[16px] outline-none focus:border-[#C2185B]"
              />
              {typed.trim() ? (
                <button type="submit" disabled={busy || !chat} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#C2185B] text-white disabled:opacity-50" aria-label="Send">
                  {busy ? <LoaderCircle className="animate-spin" size={18} /> : <ArrowUp size={20} strokeWidth={2.6} />}
                </button>
              ) : (
                <button type="button" onClick={() => setMode("voice")} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#F4F0FA]" aria-label="Talk instead">
                  <Mic size={19} />
                </button>
              )}
            </form>
          )}
        </div>
      </div>

      <AnimatePresence>
        {zoom && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setZoom(null)}>
            <button aria-label="Close" className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/90"><X size={20} /></button>
            <img src={zoom} alt="" className="max-h-[88svh] w-auto rounded-2xl bg-white object-contain" />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

function Bubble({ m, sheet, drawing, onZoom, onOrder, onAccount }: { m: Msg; sheet: HomeSheet | null; drawing: boolean; onZoom: (u: string) => void; onOrder: (id: number) => void; onAccount: () => void }) {
  if (m.sheetId) {
    if (!sheet) return null;
    return (
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mx-auto w-full max-w-[300px]">
        {sheet.sheetUrl && !drawing ? (
          <>
            <button onClick={() => onZoom(sheet.sheetUrl!)} className="block w-full" aria-label="See the sheet bigger">
              <img src={sheet.sheetUrl} alt="Your sticker sheet" className="aspect-[1170/2010] w-full rounded-[20px] bg-white object-contain shadow-[0_12px_32px_rgba(30,27,46,0.18)]" />
            </button>
            <button onClick={() => onOrder(sheet.id)} className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#C2185B] text-[16px] font-bold text-white shadow-[0_8px_20px_rgba(194,24,91,0.3)]">
              <ShoppingBag size={18} /> Order this sheet
            </button>
          </>
        ) : (
          <MiniBuilding sheet={sheet} />
        )}
      </motion.div>
    );
  }
  const mine = m.role === "user";
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className={cn("flex flex-col gap-1.5", mine ? "items-end" : "items-start")}>
      {m.image && (
        <button onClick={() => onZoom(m.image!)} className={cn("overflow-hidden rounded-2xl", mine ? "w-28 ring-2 ring-white" : "w-52 bg-white p-2 shadow-[0_8px_24px_rgba(30,27,46,0.12)]")} aria-label="See it bigger">
          <img src={m.image} alt={mine ? "Your photo" : "Your sticker"} className={cn("w-full", mine ? "aspect-square object-cover" : "die-cut aspect-square object-contain")} />
        </button>
      )}
      {m.text && (
        <p className={cn("max-w-[85%] whitespace-pre-line px-3.5 py-2.5 text-[15px] leading-snug", mine ? "rounded-2xl rounded-br-md bg-[#1E1B2E] text-white" : "rounded-2xl rounded-bl-md bg-white shadow-sm")}>{m.text}</p>
      )}
      {m.action === "account" && (
        <button onClick={onAccount} className="rounded-full bg-[#1E1B2E] px-4 py-2 text-[14px] font-bold text-white">Add my email</button>
      )}
    </motion.div>
  );
}

/** A sheet drawing itself in the chat: 12 spots popping in. */
function MiniBuilding({ sheet }: { sheet: HomeSheet }) {
  const all = [sheet.hero, ...sheet.poses].slice(0, 12);
  const done = all.filter(Boolean).length;
  return (
    <div>
      <div className="relative aspect-[1170/2010] w-full rounded-[20px] bg-[#7C5CFC] p-[3.5%] shadow-[0_12px_32px_rgba(30,27,46,0.18)]">
        <div className="pointer-events-none absolute inset-[1.4%] rounded-[17px] border-[3px] border-dotted border-white/90" />
        <div className="relative flex h-full flex-col rounded-[14px] bg-white px-[4%] pb-[4%] pt-[3%]">
          <div className="flex h-[11%] items-center justify-center">
            <span className={cn(FREDOKA, "truncate bg-gradient-to-b from-[#FF6BB5] to-[#C2185B] bg-clip-text text-[26px] font-bold text-transparent")}>{sheet.title || ""}</span>
          </div>
          <div className="grid flex-1 grid-cols-3 grid-rows-4 gap-[2%]">
            {all.map((u, i) => (
              <div key={i} className="relative flex items-center justify-center">
                {u ? (
                  <motion.img src={u} alt="" initial={{ scale: 0, rotate: -12, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }} transition={{ type: "spring", stiffness: 210, damping: 13 }} className="die-cut h-full w-full object-contain drop-shadow-[0_3px_4px_rgba(30,27,46,0.25)]" />
                ) : (
                  <motion.div className="h-[84%] w-[84%] rounded-2xl bg-[#F4F0FA]" animate={{ opacity: [0.5, 1, 0.5] }} transition={{ duration: 1.3, repeat: Infinity, delay: (i % 4) * 0.18 }} />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className="mt-2 flex items-center justify-center gap-1.5 text-[13px] font-bold text-[#6B6580]">
        <Sparkles size={14} className="text-[#C2185B]" /> {done >= 12 ? "Putting your sheet together…" : `Drawing sticker ${done + 1} of 12…`}
      </p>
    </div>
  );
}
