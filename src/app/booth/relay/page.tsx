"use client";

import { useEffect, useState } from "react";

type Item = { sheet?: number; n: number; url: string; x?: number; y?: number; w: number; h: number; brand?: boolean };
type Msg = { type?: string; order?: { id: string; productId: string; frame: string | null; items: Item[] } };

/**
 * Rescue: booth tabs in this browser that couldn't reach the print queue keep offering their order
 * on a BroadcastChannel. Open this page in the same browser and it forwards each one to the queue.
 */
export default function Relay() {
  const [log, setLog] = useState<string[]>(["Listening… switch to each stuck booth tab for a few seconds, then come back."]);
  useEffect(() => {
    const say = (s: string) => setLog((l) => [`${new Date().toLocaleTimeString()}  ${s}`, ...l]);
    const event = new URLSearchParams(location.search).get("e") || "kaborymas";
    const ch = new BroadcastChannel("mesticker-local-print");
    const busy = new Set<string>();
    const done = new Set<string>();
    ch.onmessage = async (e) => {
      const m = e.data as Msg;
      if (m?.type !== "order" || !m.order?.id) return;
      const o = m.order;
      if (done.has(o.id)) return ch.postMessage({ type: "ack", id: o.id });
      if (busy.has(o.id)) return;
      busy.add(o.id);
      say(`Got order ${o.id.slice(-6)} (${o.items.length} stickers), sending…`);
      try {
        const cache = new Map<string, Promise<string>>();
        const up = (image: string) => {
          if (!image.startsWith("data:")) return Promise.resolve(image);
          if (!cache.has(image))
            cache.set(
              image,
              fetch("/api/upload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image }) })
                .then((r) => r.json())
                .then((d) => {
                  if (!d.url) throw new Error(d.error || "upload failed");
                  return d.url as string;
                })
            );
          return cache.get(image)!;
        };
        const items = await Promise.all(o.items.map(async (it) => ({ ...it, url: await up(it.url) })));
        const r = await fetch("/api/booth/kit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items, guides: [], order: { id: o.id, sheets: o.productId.split("+"), event } }),
        });
        const d = await r.json();
        if (!d.queued) throw new Error(d.error || "queue refused");
        done.add(o.id);
        ch.postMessage({ type: "ack", id: o.id });
        say(`✅ Order ${o.id.slice(-6)} is on the print queue`);
      } catch (err) {
        say(`❌ Order ${o.id.slice(-6)} failed: ${err instanceof Error ? err.message : err}. Will retry when the tab offers it again.`);
      } finally {
        busy.delete(o.id);
      }
    };
    return () => ch.close();
  }, []);
  return (
    <main style={{ maxWidth: 480, margin: "0 auto", padding: 16, fontFamily: "system-ui", fontSize: 15 }}>
      <h1 style={{ fontSize: 22, fontWeight: 700 }}>Rescue stuck orders</h1>
      <p style={{ color: "#555" }}>Keep this tab open. Visit each stuck booth tab (the one saying “Sending to the printer…”) for ~5 seconds, then come back here.</p>
      <ul style={{ marginTop: 12, display: "grid", gap: 6, padding: 0, listStyle: "none" }}>
        {log.map((l, i) => (
          <li key={i} style={{ fontFamily: "ui-monospace,monospace", fontSize: 13 }}>{l}</li>
        ))}
      </ul>
    </main>
  );
}
