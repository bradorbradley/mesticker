/** A pretend mesticker.fun: the few calls the station and the app make, and a page that wants the camera. */
import { createServer } from "node:http";

export const KEY = "pretend-station-key-123";
const PAGE = `<!doctype html><title>booth</title><body style="font:40px sans-serif;margin:0"><b style="position:absolute;left:30px;top:20px">MeSticker</b>
<div style="padding-top:200px;text-align:center">Tap to start<br><video id=v autoplay muted width=300></video><br><a id=away href="https://example.com/">away</a> <a id=admin href="/booth/admin">admin</a></div>
<script>window.cam=navigator.mediaDevices.getUserMedia({video:true}).then(s=>(v.srcObject=s,"ok"),e=>e.name);window.mic=()=>navigator.mediaDevices.getUserMedia({audio:true}).then(()=>"ok",e=>e.name)</script>`;

export async function pretendSite() {
  const x = { free: false, orders: new Map(), hits: [], v: 1, down: false, sales: 0, alerts: 0 };
  x.add = (id, extra = {}) => (x.orders.set(id, { id, status: "queued", verified: true, checkoutId: "cs_1", productId: "pose", sheets: 1, items: [], guides: ["g"], attempts: 0, error: null, createdAt: new Date().toISOString(), ...extra }), x.v++);
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    x.hits.push(`${req.method} ${url.pathname}${url.search}`);
    const send = (code, d, type = "application/json") => (res.writeHead(code, { "content-type": type }), res.end(typeof d === "string" ? d : JSON.stringify(d)));
    if (x.down) return req.socket.destroy();
    const known = req.headers.authorization === `Bearer ${KEY}`;
    let text = "";
    for await (const c of req) text += c;
    const b = text ? JSON.parse(text) : {};
    if (url.pathname.startsWith("/booth")) return send(200, PAGE, "text/html");
    if (url.pathname === "/api/booth/event") {
      if (req.method === "POST") {
        if (b.free && !known) return send(401, { error: "Unauthorized" });
        x.free = b.free;
      }
      return send(200, { free: x.free });
    }
    if (url.pathname === "/api/booth/print-job") return send(200, { ok: true, issues: [], sheets: 1, jpeg: Buffer.alloc(20_000, 7).toString("base64"), plt: Buffer.alloc(3000, 65).toString("base64") });
    if (url.pathname !== "/api/booth/queue") return send(404, { error: "no" });
    if (url.searchParams.get("station")) return send(200, { station: x.report ?? null });
    if (url.searchParams.get("sales")) return (x.sales++, known ? send(200, { sales: { paidOrders: 7, paidSheets: 11, cents: 12200, freeOrders: 0, freeSheets: 0 } }) : send(401, { error: "Unauthorized" }));
    if (req.method === "GET") return url.searchParams.get("since") === String(x.v) ? send(200, { unchanged: true, v: String(x.v) }) : send(200, { orders: [...x.orders.values()].reverse(), v: String(x.v) });
    const o = x.orders.get(b.id);
    if (b.action === "alert") return known ? (b.title ? (x.alerts++, send(200, { ok: true })) : send(400, { error: "alert needs title and message" })) : send(401, { error: "Unauthorized" });
    if (b.action === "report") return (x.report = { ...b.report, agent: req.headers["user-agent"], secondsAgo: 0 }), send(200, { ok: true });
    if (b.action === "claim") {
      const next = [...x.orders.values()].find((y) => y.status === "queued" && y.verified);
      if (next) Object.assign(next, { status: "printing", attempts: next.attempts + 1 }), x.v++;
      return send(200, { order: next ?? null });
    }
    if (b.action === "check") return send(200, { status: o?.status ?? null });
    if (b.action === "progress") return send(200, { ok: true });
    if (o) Object.assign(o, { status: b.action === "requeue" ? "queued" : b.action === "cancel" ? "failed" : b.action, error: b.error ?? null }), x.v++;
    return send(200, { order: o });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  x.url = `http://127.0.0.1:${server.address().port}`;
  x.close = () => (server.closeAllConnections(), server.close());
  return x;
}
