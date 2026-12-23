"use client";

/**
 * Talking to our server from a phone with a bad signal. A dropped connection ("Load failed" on
 * iPhones, "Failed to fetch" elsewhere) is retried with growing pauses, and right away when the
 * signal comes back or the page is opened again; people never see the browser's own error text.
 */
export const WEAK = "Weak signal, still working on it…";
const GAVE_UP = "Your signal is weak right now. Try again in a moment.";

/** An error whose cause was the connection, not our server's answer. */
export const isOffline = (e: unknown): boolean => !!(e as { offline?: boolean } | null)?.offline;

/** Wait this long, or less if the signal comes back or they return to the page. */
export function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(t);
      window.removeEventListener("online", done);
      document.removeEventListener("visibilitychange", seen);
      resolve();
    };
    const seen = () => document.visibilityState === "visible" && done();
    const t = setTimeout(done, ms);
    window.addEventListener("online", done);
    document.addEventListener("visibilitychange", seen);
  });
}

export interface PostOptions {
  /** how many times to try when the connection drops. Only for calls that are safe to repeat (default 1) */
  tries?: number;
  /** a try with no answer after this long counts as dropped */
  timeoutMs?: number;
  /** true when a try drops and we're trying again, false once an answer arrives */
  onWeak?: (weak: boolean) => void;
}

export async function post<T>(url: string, body: unknown, { tries = 1, timeoutMs = 130_000, onWeak }: PostOptions = {}): Promise<T> {
  const payload = JSON.stringify(body);
  let dropped = false;
  for (let n = 1; ; n++) {
    const stop = new AbortController();
    const t = setTimeout(() => stop.abort(), timeoutMs);
    let r: Response;
    let text: string;
    try {
      r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, signal: stop.signal });
      text = await r.text(); // the answer can be cut off halfway too
    } catch {
      if (n >= tries) throw Object.assign(new Error(GAVE_UP), { offline: true });
      dropped = true;
      onWeak?.(true);
      await pause(Math.min(10_000, 1000 * 2 ** (n - 1)));
      continue;
    } finally {
      clearTimeout(t);
    }
    if (dropped) onWeak?.(false);
    let j: Record<string, unknown> = {};
    try {
      j = JSON.parse(text);
    } catch {}
    if (!r.ok) throw Object.assign(new Error(typeof j.error === "string" && j.error ? j.error : "Something hiccuped on our side. Give it another go."), j);
    return j as T;
  }
}

/** Load a picture into the browser cache, trying again when it drops. Resolves false if it never came. */
export async function loadImage(url: string, tries = 4): Promise<boolean> {
  for (let n = 1; n <= tries; n++) {
    const ok = await new Promise<boolean>((resolve) => {
      const img = new Image();
      const t = setTimeout(() => resolve(false), 30_000);
      const end = (v: boolean) => (clearTimeout(t), resolve(v));
      img.onload = () => end(true);
      img.onerror = () => end(false);
      img.src = url;
    });
    if (ok) return true;
    if (n < tries) await pause(700 * 2 ** (n - 1));
  }
  return false;
}
