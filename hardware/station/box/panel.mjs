/** The owner's page on the station's own screen: http://127.0.0.1:4747 (this computer only). Big buttons, for a finger. */
import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Print station</title>
<style>
body{font:20px/1.4 system-ui,sans-serif;margin:0;background:#f6f4fb;color:#1d1633}main{max-width:900px;margin:auto;padding:24px}
h1{font-size:34px;margin:0 0 16px}.card{background:#fff;border-radius:18px;padding:20px;margin:0 0 16px;box-shadow:0 1px 4px #0002}
.bad{background:#fff0ee;border:2px solid #e5484d}.big{font-size:28px;font-weight:700}
button,a.b{font:600 20px system-ui;min-height:60px;padding:0 22px;border:0;border-radius:14px;background:#7c5cfc;color:#fff;margin:6px 8px 6px 0;display:inline-flex;align-items:center;text-decoration:none}
.plain{background:#e8e3f8;color:#1d1633}pre{white-space:pre-wrap;font-size:14px;margin:0}#say{font-weight:600}
</style><main><h1>Print station</h1><div id="v"></div><p id="say" role="status"></p>
<div class="card"><button data-do="reload" data-what="paper">I reloaded paper</button><button data-do="reload" data-what="ribbon">I changed the ribbon</button><button data-do="retry">Try again</button></div>
<div class="card"><button class="plain" data-do="pause">Pause</button><button class="plain" data-do="resume">Go</button><button class="plain" data-do="test-button">Test the button robot</button><button class="plain" data-do="test-plug">Test the plug</button><button class="plain" data-do="stress-stop">Stop the paper test</button></div>
<div class="card"><a class="b" id="back">Back to the booth</a><button class="plain" data-do="exit-booth">Close the booth screen</button></div>
<div class="card"><pre id="log"></pre></div></main>
<script>
const $=(i)=>document.getElementById(i),el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!==undefined)e.textContent=x;return e};
async function post(p,b){$("say").textContent="Working…";const r=await fetch("/"+p,{method:"POST",headers:{"x-station":"1","content-type":"application/json"},body:JSON.stringify(b||{})});const d=await r.json();$("say").textContent=d.error||(d.steps?d.steps.map(s=>s.text).join(" → "):"Done");load()}
document.addEventListener("click",(e)=>{const b=e.target.closest("[data-do]");if(b)post(b.dataset.do,{...b.dataset}).catch(()=>$("say").textContent="The station isn't answering")});
async function load(){try{const s=await(await fetch("/status")).json();const v=$("v");v.replaceChildren();
const c=el("div","card"+(s.needsYou?" bad":""));c.append(el("div","big",s.paused?"Paused":s.printer));if(s.current)c.append(el("div","",s.current.text));
c.append(el("div","","Paper "+s.paper+" of "+s.tray+" · Ribbon "+s.ribbon+" of "+s.ribbonFull+" · Waiting "+s.waiting+" · Printed "+s.printed+(s.offline?" · No internet (still printing what's here)":"")));
if(s.stress)c.append(el("div","","Paper test: "+s.stress.done+" of "+s.stress.count));v.append(c);
for(const o of s.check){const d=el("div","card bad");d.append(el("div","big","Order "+o.short),el("div","",o.text));for(const [w,t] of [["printed","It's here"],["reprint","Print it again"]]){const b=el("button","",t);b.dataset.do="answer";b.dataset.id=o.id;b.dataset.answer=w;d.append(b)}v.append(d)}
$("back").href=s.booth;$("log").textContent=s.log.join("\\n")}catch{$("say").textContent="The station isn't answering"}}
load();setInterval(load,3000);
</script></html>`;

const same = (a, b) => {
  const x = Buffer.from(String(a ?? "")), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * Binding the port is also the "only one station on this computer" lock.
 * With a `token` (the Booth app) there's no page, and every call needs the token: the app has its own
 * screens behind a PIN, and neither the guest page nor any other program's web page may use this.
 */
export function startPanel(station, { port, booth, actions = {}, token = null }) {
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const server = createServer(async (req, res) => {
    const send = (code, body, type = "application/json") => {
      res.writeHead(code, { "content-type": `${type}; charset=utf-8`, "cache-control": "no-store", "x-frame-options": "DENY" });
      res.end(typeof body === "string" ? body : JSON.stringify(body));
    };
    // a web page can't press these buttons: wrong Host (DNS tricks), and no way to send the header without our OK
    if (!hosts.has(req.headers.host)) return send(403, { error: "no" });
    if (token && !same(req.headers["x-station"], token)) return send(403, { error: "this station belongs to the MeSticker Booth app" });
    if (req.method === "GET") {
      if (req.url === "/" && !token) return send(200, PAGE, "text/html");
      if (req.url === "/status") return send(200, { ...station.view(), booth });
      return send(404, { error: "not found" });
    }
    if (req.method !== "POST" || (!token && req.headers["x-station"] !== "1")) return send(403, { error: "no" });
    try {
      let text = "";
      for await (const c of req) if ((text += c).length > 10_000) return send(413, { error: "too big" });
      const b = text ? JSON.parse(text) : {};
      const run = {
        reload: () => station.reloaded(["paper", "ribbon"].includes(b.what) ? b.what : "both", b.count),
        retry: () => station.tryAgain(),
        pause: () => station.pause(true),
        resume: () => station.pause(false),
        answer: () => station.answer(String(b.id), b.answer === "printed" ? "printed" : "reprint"),
        skip: () => station.skip(String(b.id)),
        "restart-printer": () => station.restartPrinter(),
        "speed-test": () => station.speedTest(),
        "speed-save": () => station.savePace(b.pace === null ? null : Number(b.pace)),
        "test-button": () => station.testButton(),
        "test-plug": () => station.testPlug(),
        "stress-stop": () => {
          if (station.stress) station.stress.stop = true;
        },
        ...actions,
      }[req.url.slice(1)];
      if (!run) return send(404, { error: "not found" });
      return send(200, (await run(b)) ?? { ok: true });
    } catch (e) {
      return send(409, { error: e instanceof Error ? e.message : String(e) });
    }
  });
  server.requestTimeout = 0;
  return new Promise((res, rej) => {
    server.once("error", rej);
    server.listen(port, "127.0.0.1", () => res(server));
  });
}
