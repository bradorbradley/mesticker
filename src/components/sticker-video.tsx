"use client";

import { useEffect, useRef, useState } from "react";
import { Clapperboard, Download, LoaderCircle, Send } from "lucide-react";
import { small } from "@/lib/small-image";

/**
 * "Your sticker video": a short vertical clip made right on their phone from the pictures they already
 * have (photo → cartoon → 12 stickers dancing → the sheet), with a little beat. Nothing to install,
 * nothing to wait for, and it costs us nothing. Then the phone's own share menu (Instagram, Messages…) or Save.
 */
export interface Clip { photo: string | null; hero: string | null; stickers: string[]; sheet: string | null; name: string | null }

const W = 720, H = 1280, SECS = 9, BPM = 124;
const INK = "#3A0A1E", PINK = "#FF2E7E", SUN = "#FFD21F", SKY = "#9BDCFF";

const load = (url: string | null, w: 320 | 480 | 800) =>
  new Promise<HTMLImageElement | null>((done) => {
    if (!url) return done(null);
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onload = () => done(im);
    im.onerror = () => done(null);
    // on our own site, load it from the same address so the phone lets us draw it into a video
    const u = new URL(small(url, w), location.href);
    im.src = u.hostname.replace(/^www\./, "") === location.hostname.replace(/^www\./, "") ? u.pathname + u.search : u.href;
  });

const clamp = (n: number) => Math.max(0, Math.min(1, n));
/** 0 → 1 with a springy overshoot */
const pop = (t: number) => { const x = clamp(t); return x === 0 ? 0 : x === 1 ? 1 : 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2; };

function recorderType(): string | null {
  if (typeof MediaRecorder === "undefined" || !("captureStream" in HTMLCanvasElement.prototype)) return null;
  return ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t)) ?? null;
}

/** kick, clap, hat and a bouncy bass, scheduled for the whole clip */
function beat(ac: AudioContext, out: AudioNode, from: number) {
  const step = 60 / BPM / 2;
  const noise = ac.createBuffer(1, ac.sampleRate * 0.2, ac.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const tone = (t: number, f: number, to: number, len: number, vol: number, type: OscillatorType) => {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + len);
  };
  const hiss = (t: number, len: number, vol: number, hz: number) => {
    const s = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter();
    s.buffer = noise;
    f.type = "highpass";
    f.frequency.value = hz;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    s.connect(f).connect(g).connect(out);
    s.start(t);
    s.stop(t + len);
  };
  const bass = [131, 0, 131, 165, 0, 196, 165, 0, 110, 0, 110, 131, 0, 165, 196, 220];
  const tune = [523, 0, 659, 784, 0, 659, 880, 784];
  for (let i = 0; i * step < SECS - 0.3; i++) {
    const t = from + i * step;
    if (i % 2 === 0) tone(t, 150, 42, 0.2, 0.75, "sine");
    if (i % 4 === 2) hiss(t, 0.14, 0.32, 1400);
    hiss(t + step / 2, 0.04, 0.12, 7000);
    if (bass[i % 16]) tone(t, bass[i % 16], bass[i % 16] * 0.99, 0.2, 0.22, "triangle");
    if (i >= 8 && tune[i % 8]) tone(t, tune[i % 8], tune[i % 8] * 1.002, 0.17, 0.07, "square");
  }
}

async function makeClip(c: Clip, type: string, onProgress: (n: number) => void): Promise<File> {
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ac = new AC(); // made on the tap itself, or iPhones keep it silent
  void ac.resume();
  let raf = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  try {
    const [photo, hero, sheet, logo, us, ...st] = await Promise.all([load(c.photo, 800), load(c.hero, 800), load(c.sheet, 800), load("/brand/wordmark-400.webp", 800), load("/home/c-us-jump.webp", 800), ...c.stickers.slice(0, 12).map((u) => load(u, 320))]);
    const stickers = st.filter((x): x is HTMLImageElement => !!x);
    if (!hero && !sheet) throw new Error("Your signal is weak right now. Try again in a moment.");
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext("2d")!;
    const flash = getComputedStyle(document.documentElement).getPropertyValue("--font-flash") || getComputedStyle(document.body).getPropertyValue("--font-flash") || "Arial Black";

    const rays = (a: string, b: string, spin: number) => {
      g.fillStyle = a;
      g.fillRect(0, 0, W, H);
      g.fillStyle = b;
      for (let i = 0; i < 14; i++) {
        const r = spin + (i / 14) * Math.PI * 2;
        g.beginPath();
        g.moveTo(W / 2, H * 0.46);
        g.lineTo(W / 2 + Math.cos(r) * 1500, H * 0.46 + Math.sin(r) * 1500);
        g.lineTo(W / 2 + Math.cos(r + 0.22) * 1500, H * 0.46 + Math.sin(r + 0.22) * 1500);
        g.fill();
      }
    };
    /** draw to fit a w×h box centred on x,y */
    const put = (im: CanvasImageSource & { width: number; height: number }, x: number, y: number, w: number, h: number, s = 1, r = 0) => {
      const k = Math.min(w / im.width, h / im.height) * Math.max(0, s);
      if (!k) return;
      g.save();
      g.translate(x, y);
      g.rotate(r);
      g.shadowColor = "rgba(58,10,30,.35)";
      g.shadowBlur = 14;
      g.shadowOffsetY = 8;
      g.drawImage(im, (-im.width * k) / 2, (-im.height * k) / 2, im.width * k, im.height * k);
      g.restore();
    };
    const shout = (text: string, y: number, size: number, s = 1, r = 0) => {
      if (s <= 0) return;
      g.save();
      g.translate(W / 2, y);
      g.rotate(r);
      g.scale(s, s);
      g.textAlign = "center";
      g.textBaseline = "middle";
      let px = size;
      do g.font = `400 ${px}px ${flash}, "Arial Black", sans-serif`;
      while (g.measureText(text).width > W - 70 && (px -= 4) > 30);
      g.fillStyle = INK;
      g.fillText(text, 5, 7);
      g.lineJoin = "round";
      g.lineWidth = px * 0.17;
      g.strokeStyle = INK;
      g.strokeText(text, 0, 0);
      g.fillStyle = "#fff";
      g.fillText(text, 0, 0);
      g.restore();
    };
    const polaroid = (s: number, r: number, y: number) => {
      g.save();
      g.translate(W / 2, y);
      g.rotate(r);
      g.scale(s, s);
      g.fillStyle = INK;
      g.fillRect(-262, -302, 540, 624);
      g.fillStyle = "#fff";
      g.fillRect(-270, -312, 540, 624);
      if (photo) {
        const q = Math.min(photo.width, photo.height);
        g.drawImage(photo, (photo.width - q) / 2, (photo.height - q) * 0.35, q, q, -244, -286, 488, 488);
      }
      g.restore();
    };

    const draw = (t: number) => {
      const b = Math.abs(Math.sin(t * Math.PI * (BPM / 60))); // bounces on the beat
      if (t < 1.9 && photo) {
        rays(PINK, "#FF5596", t * 0.3);
        polaroid(pop(t / 0.5) * (1 + b * 0.02), -0.06 + Math.sin(t * 5) * 0.03, H * 0.5);
        shout("Me…", 190, 120, pop((t - 0.3) / 0.35), -0.05);
      } else if (t < 3.7 && hero) {
        const u = t - (photo ? 1.9 : 0);
        rays(SUN, "#FFE169", t * 0.5);
        put(hero, W / 2, H * 0.54 - b * 26, 660, 860, pop(u / 0.45), Math.sin(t * 6) * 0.05);
        shout("but a sticker!", 175, 100, pop((u - 0.2) / 0.35), 0.04);
      } else if (t < 6.5 && stickers.length > 3) {
        const u = t - 3.7;
        rays(SKY, "#B9E7FF", -t * 0.3);
        stickers.forEach((im, i) => {
          const x = 130 + (i % 3) * 230, y = 300 + Math.floor(i / 3) * 262;
          const dance = Math.sin(t * Math.PI * (BPM / 60) + i) * 0.09;
          put(im, x, y - Math.abs(Math.sin(t * Math.PI * (BPM / 60) + (i % 2) * 1.57)) * 14, 220, 250, pop((u - i * 0.1) / 0.32), dance);
        });
        shout("12 of me", 105, 92, pop(u / 0.3));
      } else {
        const u = t - 6.5;
        rays(PINK, "#FF5596", t * 0.3);
        if (sheet) put(sheet, W / 2, H * 0.46, 560, 940, pop(u / 0.45) * (1 + b * 0.012), -0.05 + Math.sin(t * 3) * 0.015);
        if (us) put(us, W - 125, H - 260 - b * 20, 270, 270, pop((u - 0.45) / 0.35), 0.06);
        if (logo) put(logo, W / 2 - 60, H - 130, 420, 150, pop((u - 0.3) / 0.35));
        g.save();
        g.globalAlpha = clamp((u - 0.6) / 0.3);
        g.font = "700 36px system-ui, sans-serif";
        g.textAlign = "center";
        g.fillStyle = "#fff";
        g.fillText("mesticker.fun", W / 2 - 60, H - 34);
        g.restore();
      }
      // a camera flash between scenes
      const f = [1.9, 3.7, 6.5].reduce((m, x) => Math.max(m, t > x - 0.05 && t < x + 0.22 ? 1 - Math.abs(t - x) / 0.22 : 0), 0);
      if (f > 0) {
        g.fillStyle = `rgba(255,255,255,${f})`;
        g.fillRect(0, 0, W, H);
      }
    };

    draw(0);
    const stream = canvas.captureStream(30);
    const dest = ac.createMediaStreamDestination();
    const gain = ac.createGain();
    gain.gain.value = 0.8;
    gain.connect(dest);
    dest.stream.getAudioTracks().forEach((x) => stream.addTrack(x));
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6_000_000 });
    const parts: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    const stopped = new Promise<void>((ok, no) => { rec.onstop = () => ok(); rec.onerror = () => no(new Error("The video didn't work on this phone")); });
    rec.start(500);
    beat(ac, gain, ac.currentTime + 0.05);
    const t0 = performance.now();
    await new Promise<void>((ok) => {
      const tick = () => {
        const t = (performance.now() - t0) / 1000;
        draw(Math.min(t, SECS));
        onProgress(Math.min(1, t / SECS));
        if (t >= SECS) return ok();
        raf = requestAnimationFrame(tick);
      };
      tick();
      // switched apps halfway: drawing pauses, so make sure it still ends
      timer = setInterval(() => { if (performance.now() - t0 > SECS * 1000 + 1500) ok(); }, 500);
    });
    rec.stop();
    await stopped;
    stream.getTracks().forEach((x) => x.stop());
    const mp4 = type.startsWith("video/mp4");
    return new File(parts, `my-stickers.${mp4 ? "mp4" : "webm"}`, { type: mp4 ? "video/mp4" : "video/webm" });
  } finally {
    cancelAnimationFrame(raf);
    clearInterval(timer);
    void ac.close().catch(() => {});
  }
}

export default function StickerVideo({ clip }: { clip: Clip }) {
  const [state, setState] = useState<{ at: "idle" | "busy" | "done"; n: number; url?: string; file?: File; error?: string }>({ at: "idle", n: 0 });
  const [type, setType] = useState<string | null>(null);
  const url = useRef<string | null>(null);
  useEffect(() => {
    setType(recorderType());
    return () => { if (url.current) URL.revokeObjectURL(url.current); };
  }, []);
  if (!type) return null; // a phone that can't record: no button that doesn't work

  const go = async () => {
    setState({ at: "busy", n: 0 });
    try {
      const file = await makeClip(clip, type, (n) => setState((s) => (s.at === "busy" ? { ...s, n } : s)));
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = URL.createObjectURL(file);
      setState({ at: "done", n: 1, url: url.current, file });
    } catch (e) {
      setState({ at: "idle", n: 0, error: (e as Error).message || "That didn't work, try again" });
    }
  };
  const canShare = !!state.file && typeof navigator !== "undefined" && !!navigator.canShare?.({ files: [state.file] });
  return (
    <div>
      {state.at === "done" && state.url ? (
        <>
          <video src={state.url} className="mx-auto mt-1 aspect-[9/16] w-[62%] rounded-[20px] border-[3px] border-ink bg-ink" autoPlay loop muted playsInline controls />
          {canShare && (
            <button onClick={() => navigator.share({ files: [state.file!] }).catch(() => {})} className="ms-btn mt-4 w-full"><Send size={19} /> Share my video</button>
          )}
          <a href={state.url} download={state.file?.name} className={canShare ? "ms-btn2 sm mt-3 w-full" : "ms-btn mt-4 w-full"}><Download size={18} /> Save it</a>
        </>
      ) : (
        <button onClick={go} disabled={state.at === "busy"} className="ms-btn relative w-full overflow-hidden">
          {state.at === "busy" && <span className="absolute inset-y-0 left-0 bg-ink/20" style={{ width: `${Math.round(state.n * 100)}%` }} />}
          <span className="relative flex items-center gap-2">{state.at === "busy" ? <><LoaderCircle size={20} className="animate-spin" /> Filming your stickers…</> : <><Clapperboard size={20} /> Make my sticker video</>}</span>
        </button>
      )}
      {state.error && <p role="alert" className="ms-oops mt-2">{state.error}</p>}
    </div>
  );
}
