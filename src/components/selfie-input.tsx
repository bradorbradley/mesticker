"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, LoaderCircle, X } from "lucide-react";

/** a laptop or desktop: `capture` does nothing there, a "take a photo" input only opens the file picker */
const isLaptop = () => matchMedia("(hover: hover) and (pointer: fine)").matches && !!navigator.mediaDevices?.getUserMedia;

/**
 * The input inside a "Take a selfie" button: a phone opens its own camera, a laptop opens the
 * webcam right on the page. Gives a file (phone) or a finished JPEG data URL (webcam).
 */
export default function SelfieInput({ onPhoto, disabled }: { onPhoto: (photo: File | string) => void; disabled?: boolean }) {
  const [cam, setCam] = useState(false);
  return (
    <>
      <input
        type="file"
        accept="image/*"
        capture="user"
        className="sr-only"
        disabled={disabled}
        onClick={(e) => {
          if (!isLaptop()) return;
          e.preventDefault();
          setCam(true);
        }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onPhoto(f);
          e.target.value = "";
        }}
      />
      {cam && createPortal(<Webcam onClose={() => setCam(false)} onPhoto={(p) => { setCam(false); onPhoto(p); }} />, document.body)}
    </>
  );
}

/** The webcam, mirrored, with a 3-2-1 before the photo. */
function Webcam({ onClose, onPhoto }: { onClose: () => void; onPhoto: (photo: File | string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const cb = useRef({ onClose, onPhoto });
  cb.current = { onClose, onPhoto };

  useEffect(() => {
    let stream: MediaStream | null = null;
    let closed = false;
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false })
      .then((s) => {
        if (closed) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        if (video.current) {
          video.current.srcObject = s;
          video.current.play().catch(() => {});
        }
      })
      .catch((e: DOMException) => !closed && setErr(e?.name === "NotAllowedError" ? "Your camera is blocked. Allow it in your browser, or upload a photo." : e?.name === "NotFoundError" ? "We can't find a camera on this computer. Upload a photo instead." : "Your camera didn't start. Close other apps using it, or upload a photo."));
    const key = (e: KeyboardEvent) => e.key === "Escape" && cb.current.onClose();
    window.addEventListener("keydown", key);
    return () => {
      closed = true;
      stream?.getTracks().forEach((t) => t.stop());
      window.removeEventListener("keydown", key);
    };
  }, []);

  useEffect(() => {
    if (count === null) return;
    const id = setTimeout(() => {
      if (count > 1) return setCount(count - 1);
      const v = video.current;
      if (!v?.videoWidth) return setCount(null);
      // a 4:5 crop from the middle, mirrored like the preview
      const w = Math.min(v.videoWidth, v.videoHeight * 0.8), h = w / 0.8;
      const scale = Math.min(1, 1280 / h);
      const c = document.createElement("canvas");
      c.width = Math.round(w * scale);
      c.height = Math.round(h * scale);
      const ctx = c.getContext("2d")!;
      ctx.translate(c.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, 0, 0, c.width, c.height);
      cb.current.onPhoto(c.toDataURL("image/jpeg", 0.9));
    }, 1000);
    return () => clearTimeout(id);
  }, [count]);

  return (
    <div role="dialog" aria-modal="true" aria-label="Take a selfie" className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-5 bg-ink/90 p-4">
      <button type="button" autoFocus aria-label="Close" onClick={onClose} className="ms-pill round !absolute right-3 top-3"><X size={20} /></button>
      <div className="relative aspect-[4/5] max-h-[70vh] w-full max-w-[420px] overflow-hidden rounded-[28px] border-[5px] border-white bg-ink shadow-card">
        {err ? (
          <p role="alert" className="flex h-full items-center justify-center p-6 text-center text-[17px] font-semibold text-white">{err}</p>
        ) : (
          <video ref={video} playsInline muted autoPlay onLoadedData={() => setReady(true)} className="h-full w-full -scale-x-100 object-cover" />
        )}
        {!err && !ready && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-[17px] font-semibold text-white">
            <LoaderCircle className="animate-spin" size={30} /> If your browser asks to use the camera, choose Allow.
          </div>
        )}
        {count !== null && <div aria-live="assertive" className="ms-shout absolute inset-0 flex items-center justify-center !text-[140px] ![text-shadow:5px_6px_0_#3A0A1E]">{count}</div>}
      </div>
      {err ? (
        <label className="ms-btn w-full max-w-[420px]">
          Upload a photo
          <input type="file" accept="image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) onPhoto(f); }} />
        </label>
      ) : (
        <button type="button" disabled={!ready || count !== null} onClick={() => setCount(3)} className="ms-btn w-full max-w-[420px] disabled:opacity-60"><Camera size={21} /> Take the photo</button>
      )}
    </div>
  );
}
