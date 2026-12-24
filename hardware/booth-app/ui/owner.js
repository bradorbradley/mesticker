"use strict";
const $ = (id) => document.getElementById(id);
/** h("button", {onclick}, "text", child…): text is always text, never HTML. */
const h = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  for (const [k, v] of Object.entries(props)) if (k.includes("-")) e.setAttribute(k, v);
  e.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  return e;
};
let toastTimer;
const toast = (text) => {
  $("toast").textContent = text;
  $("toast").className = "on";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").className = ""), 6000);
};
const call = async (name, arg) => {
  const r = await window.booth.call(name, arg);
  if (r.locked) {
    screen = "pin";
    await start();
  }
  if (r.error) throw new Error(r.error === "locked" ? "Enter the PIN again" : r.error);
  return r.ok;
};
/** Run a button's job: once at a time, say how it went. */
const job = (name, arg, done) => async (ev) => {
  const b = ev?.currentTarget;
  if (b) b.disabled = true;
  try {
    const r = await call(name, typeof arg === "function" ? arg() : arg);
    if (done) toast(typeof done === "function" ? done(r) : done);
    return r;
  } catch (e) {
    toast(e.message);
  } finally {
    if (b) b.disabled = false;
    if (screen === "admin" || screen === "setup") refresh();
  }
};
/** Ask first. With `word`, they have to type it. */
const sure = (text, yes, word, warn) => new Promise((res) => {
  $("ask-text").textContent = text;
  $("ask-yes").textContent = yes;
  $("ask-yes").className = warn ? "warn" : "";
  const input = $("ask-word");
  input.hidden = !word;
  input.value = "";
  input.placeholder = word ? `Type ${word}` : "";
  input.oninput = () => ($("ask-yes").disabled = !!word && input.value.trim().toUpperCase() !== word);
  input.oninput();
  const end = (v) => (($("ask").onclose = null), $("ask").close(), res(v));
  $("ask-yes").onclick = () => end(true);
  $("ask-no").onclick = () => end(false);
  $("ask").onclose = () => res(false);
  $("ask").showModal();
});
const btn = (text, onclick, props = {}) => h("button", { type: "button", onclick, ...props }, text);
const mark = () => h("img", { className: "mark", src: "brand/wordmark.webp", alt: "MeSticker" });
const say = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

let screen = "pin", s = null, me = null, result = {};
addEventListener("pointerdown", () => screen !== "pin" && window.booth.call("touch"), true);
addEventListener("keydown", () => screen !== "pin" && window.booth.call("touch"), true);

// ------------------------------------------------------------------ PIN
function pinScreen(mode, first) {
  screen = "pin";
  let pin = "";
  const dots = h("div", { className: "dots", "aria-label": "PIN" }), note = h("p", { className: "err", role: "alert" });
  const show = () => (dots.textContent = "•".repeat(pin.length) || " ");
  const wait = (sec) => {
    if (!sec) return;
    note.textContent = `Too many tries. Wait ${sec} seconds`;
    setTimeout(() => screen === "pin" && note.isConnected && (sec > 1 ? wait(sec - 1) : (note.textContent = "")), 1000);
  };
  const go = async () => {
    try {
      if (mode === "unlock") await call("unlock", pin);
      else if (!first) return pinScreen(mode, pin);
      else if (first !== pin) {
        pinScreen(mode);
        return toast("They weren't the same. Start again");
      } else await call(mode === "change" ? "new-pin" : "first-pin", pin);
      await start();
    } catch (e) {
      pin = "";
      show();
      if (mode !== "unlock") pinScreen(mode);
      note.textContent = e.message;
      if (mode !== "unlock") toast(e.message);
      const sec = Number(/Wait (\d+)/.exec(e.message)?.[1]);
      if (sec) wait(sec);
    }
  };
  const press = (d) => {
    if (pin.length < 8) pin += d;
    show();
  };
  const title = mode === "unlock" ? "Owner PIN" : first ? "Same PIN again" : mode === "change" ? "New PIN" : "Pick an owner PIN";
  $("app").replaceChildren(h("div", { className: "pin" },
    mark(), h("h1", {}, title),
    mode === "first" && h("p", { className: "dim" }, first ? "" : "4 to 8 digits. Guests can't get to the controls without it."),
    dots, note,
    h("div", { className: "pad" }, [1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => btn(String(d), () => press(d))), btn("⌫", () => ((pin = pin.slice(0, -1)), show()), { "aria-label": "Delete" }), btn("0", () => press(0)), btn("OK", go, { className: "go" })),
    h("div", { className: "row" }, btn(mode === "unlock" ? "Back to the booth" : mode === "change" ? "Cancel" : "Close", () => (mode === "change" ? start() : call("close")), { className: "link" }), mode === "unlock" && me?.hasKey && btn("Forgot it?", forgotScreen, { className: "link" }))));
  onkeydown = (e) => {
    if (screen !== "pin" || !dots.isConnected) return;
    if (/^\d$/.test(e.key)) press(e.key);
    if (e.key === "Backspace") (pin = pin.slice(0, -1)), show();
    if (e.key === "Enter") e.preventDefault(), go();
  };
  show();
  if (mode === "unlock") wait(me?.wait);
}
function forgotScreen() {
  const key = h("input", { type: "password", placeholder: "Station key", autocomplete: "off" }), pin = h("input", { type: "password", inputMode: "numeric", maxLength: 8, placeholder: "New PIN", autocomplete: "off" });
  $("app").replaceChildren(h("div", { className: "pin" }, h("h1", {}, "New PIN"), h("p", { className: "dim" }, "The station key proves it's you."), key, pin,
    h("div", { className: "row" }, btn("Back", start, { className: "soft" }), btn("Save", async () => {
      try {
        await call("forgot", { key: key.value, pin: pin.value });
        await start();
      } catch (e) {
        toast(e.message);
      }
    }))));
}

// ------------------------------------------------------------------ what's going on, in one line
function now() {
  const st = s.station;
  if (!s.hasKey) return ["wait", "Enter the station key to start printing"];
  if (s.keeper === "other" || st.foreign) return ["bad", "The old print station is still running on this laptop"];
  if (st.off) return ["wait", "The print station is starting"];
  if (st.stress) return ["wait", `Test print: ${st.stress.done} of ${st.stress.count} done`];
  if (st.speed?.running) return ["wait", `Speed test: ${st.speed.text}`];
  if (st.needsYou) return ["bad", st.printer];
  if (st.paused) return ["wait", "Paused. Nothing prints until you press Go"];
  if (st.current) return ["ok", `Printing: ${st.current.text || `sheet ${st.current.sheet} of ${st.current.sheets}`}`];
  return [st.connected ? "ok" : "wait", st.connected ? "Printer ready" : st.printer];
}
const banner = () => {
  const [tone, text] = now();
  return h("div", { className: `card now ${tone}` }, h("div", { className: "row between" }, h("p", {}, h("span", { className: "icon", "aria-hidden": "true" }, { ok: "✓", wait: "…", bad: "!" }[tone]), text),
    h("div", { className: "row" },
      (s.keeper === "other" || s.station.foreign) && btn("Stop the old one", takeOver, { className: "soft" }),
      s.station.stress && btn("Stop after this sheet", job("print-stop"), { className: "soft" }),
      s.station.needsYou && !s.station.conflict && btn("Try again", job("retry"), { className: "soft" }))),
    s.station.offline && h("p", {}, "No internet. Sheets already here still print."));
};
const takeOver = async (e) => {
  const b = e.currentTarget;
  if (await sure("Stop the print station that was installed before, so this app prints?\nIf a sheet is printing, let it come out first.", "Stop the old one")) job("take-over", null, "This app prints now")({ currentTarget: b });
};

// ------------------------------------------------------------------ admin
const money = (c) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const STATUS = { queued: "waiting", printing: "printing", done: "printed", failed: "didn't print" };
function paySwitch() {
  const { free } = s.site;
  const set = async (on) => {
    // "Guests pay" always goes out: it can only make things safer
    if (on && s.site.free) return;
    if (on && !(await sure("Switch to a free party?\nEvery new sheet prints without paying, on this booth and on guests' phones, until you switch back.", "Make it free", null, true))) return;
    job("free", on, on ? "Free party: nobody pays" : "Guests pay again")();
  };
  return h("div", { className: "card" }, h("h2", {}, "Paying"),
    h("div", { className: "pay" }, btn("Guests pay", () => set(false), { "aria-pressed": free === false, disabled: free === null }), btn("Free party", () => set(true), { className: "free", "aria-pressed": free === true, disabled: free === null })),
    s.booth !== "/booth" && h("p", { className: "note dim" }, "This booth shows a party page. Party pages are always free, whatever this says."));
}
function supply(name, left, full, what, done) {
  const low = left <= 5;
  return h("div", { className: "card" }, h("h2", {}, name), h("div", { className: `big ${low ? "err" : ""}` }, left ?? "?"), h("p", { className: "dim" }, `of ${full ?? "?"} sheets left`),
    h("div", { className: "row", style: "margin-top:10px" }, btn(done, job("reload", { what }, `Set to ${full}`), { className: "soft", disabled: s.station.off })));
}
function orders() {
  const list = s.site.orders;
  if (!list) return h("p", { className: "dim" }, s.site.error ?? "Loading");
  const shown = [...list.filter((o) => o.status === "printing"), ...list.filter((o) => o.status === "queued").reverse(), ...list.filter((o) => o.status === "done" || o.status === "failed").slice(0, 12)];
  if (!shown.length) return h("p", { className: "dim" }, "No orders yet");
  return h("table", {}, shown.map((o) => {
    const inPrinter = s.station.jobs?.some((j) => j.id === o.id && j.now);
    const unpaid = !o.verified;
    return h("tr", {},
      h("td", {}, h("b", {}, o.short), h("br"), h("small", {}, new Date(o.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }))),
      h("td", {}, say(o.sheets, "sheet")),
      h("td", {}, unpaid ? "not paid" : (o.status === "failed" && o.error) || STATUS[o.status], !unpaid && !o.card ? h("small", {}, " · no payment") : null),
      h("td", {}, (o.status === "queued" || o.status === "printing") && !inPrinter && !unpaid ? btn("Skip", async (e) => { const b = e.currentTarget; if (await sure(`Skip order ${o.short}? It won't print unless you reprint it.`, "Skip it")) job("skip", o.id, "Skipped")({ currentTarget: b }); }, { className: "soft" })
        : (o.status === "done" || o.status === "failed") && !unpaid ? btn("Reprint", async (e) => { const b = e.currentTarget; if (await sure(`Print order ${o.short} again? Uses ${say(o.sheets, "sheet")} of paper.`, "Print again")) job("reprint", o.id, "Back in line")({ currentTarget: b }); }, { className: "soft" }) : ""));
  }));
}
function admin() {
  const st = s.station, sales = s.site.sales;
  const idle = !st.off && !st.current && !st.stress && !st.speed?.running;
  return [
    h("div", { className: "row between" }, h("div", { className: "row" }, mark(), h("h1", {}, "Your booth")), btn("Back to the booth", () => call("close"))),
    banner(),
    (st.check ?? []).map((o) => h("div", { className: "card" }, h("h2", {}, `Order ${o.short}`), h("p", {}, o.text), h("div", { className: "row", style: "margin-top:10px" }, btn("It's here", job("answer", { id: o.id, answer: "printed" }, "Good")), btn("Print it again", job("answer", { id: o.id, answer: "reprint" }, "Back in line"), { className: "soft" })))),
    h("div", { className: "grid" }, supply("Paper", st.paper, st.tray, "paper", "I reloaded paper"), supply("Ribbon", st.ribbon, st.ribbonFull, "ribbon", "I reloaded ribbon"),
      paySwitch(),
      h("div", { className: "card" }, h("h2", {}, "Today"), sales ? [h("div", { className: "big" }, money(sales.cents)), h("p", { className: "dim" }, `${say(sales.paidOrders, "paid order")}, ${say(sales.paidSheets, "sheet")}${sales.freeOrders ? `. ${say(sales.freeOrders, "order")} without payment` : ""}`)] : h("p", { className: "dim" }, s.site.error ?? "Loading"))),
    h("div", { className: "card row" },
      btn(st.paused ? "Go" : "Pause", job(st.paused ? "resume" : "pause"), { className: "soft", disabled: st.off }),
      btn("Restart printer", async (e) => { const b = e.currentTarget; if (await sure("The robot switches the printer off and on. It takes a minute or two and no paper.", "Restart it")) toast("Restarting the printer"), job("restart-printer", null, robotSays)({ currentTarget: b }); }, { className: "soft", disabled: !idle }),
      btn("Test print", async (e) => { const b = e.currentTarget; if (await sure("Print one test sheet? It uses 1 sheet of paper and ribbon.", "Print it")) job("print", { count: 1, confirm: "PRINT 1" }, "Printing one test sheet")({ currentTarget: b }); }, { className: "soft", disabled: !idle }),
      btn("Style and theme", job("staff"), { className: "soft" }),
      btn("Setup", () => ((screen = "setup"), paint()), { className: "soft" })),
    h("div", { className: "card" }, h("h2", {}, "Orders"), orders()),
    h("details", { open: result.log, ontoggle: (e) => (result.log = e.target.open) }, h("summary", {}, "What the printer has been doing"), (st.times ?? []).map((t) => h("p", { className: "dim" }, `${t.order}: ${t.steps.map(([w, n]) => `${w} ${n} s`).join(" · ")}`)), h("pre", {}, (st.log ?? []).join("\n"))),
    h("div", { className: "card row between" }, h("p", { className: "dim" }, "Need the laptop? Printing goes on. Open MeSticker Booth on the desktop to come back."), btn("Close the booth", async () => (await sure("Close the booth screen? Orders keep printing.", "Close it")) && call("quit"), { className: "soft" })),
  ];
}
const robotSays = (r) => (r?.ok ? "The printer is back on" : (r?.steps?.findLast?.((x) => !x.ok)?.text ?? "It didn't restart"));

// ------------------------------------------------------------------ setup
const keep = {}; // what's typed or picked survives the repaint
const field = (id, props) => h("input", { value: keep[id] ?? props.start ?? "", oninput: (e) => (keep[id] = e.target.value), autocomplete: "off", id, ...props });
function step(n, ok, title, ...body) {
  return h("div", { className: "card step" }, h("div", { className: `num ${ok ? "ok" : ""}` }, ok ? "✓" : String(n)), h("div", {}, h("h2", {}, title), body));
}
const hold = (id, value, label) => h("label", {}, `${label} `, h("select", { id, onchange: (e) => job("save-robot", { [id]: Number(e.target.value) })() }, [[0, "quick press"], [1, "1 s"], [2, "2 s"], [3, "3 s"], [5, "5 s"]].map(([v, t]) => h("option", { value: v, selected: v === value }, t))));
function setup() {
  const st = s.station, r = s.robot, sp = st.speed;
  const connected = !!st.connected;
  const idle = !st.off && !st.current && !st.stress && !sp?.running;
  const bots = result.bots;
  return [
    h("div", { className: "row between" }, h("div", { className: "row" }, mark(), h("h1", {}, "Set up this laptop")), s.ready && btn("Done", () => ((screen = "admin"), paint()))),
    step(1, s.hasKey, "Station key",
      h("p", { className: "dim" }, "The MCP_SECRET value from Vercel → Settings → Environment Variables. It stays on this laptop, locked by Windows. Never send it to anyone."),
      h("div", { className: "row" }, field("key", { type: "password", placeholder: s.hasKey ? "Saved. Paste a new one to change it" : "Paste the key", style: "flex:1" }), btn("Save", async (e) => { if ((await job("save-key", keep.key ?? "", "The site knows this key")(e)) === null) (keep.key = ""), paint(); })),
      s.oldFile && !s.hasKey && h("div", { className: "row" }, btn("Use the key already on this laptop", job("import-old", null, "Copied the key and the robot's settings"), { className: "soft" }))),
    step(2, connected, "Printer",
      h("p", { className: connected ? "good" : "dim" }, connected ? "Found, and it answers. No paper used." : s.hasKey ? now()[1] : "Plug it in with the USB cable and switch it on."),
      (s.keeper === "other" || st.foreign) && h("div", { className: "row" }, btn("Stop the old print station", takeOver)),
      st.needsYou && !st.conflict && h("div", { className: "row" }, btn("Try again", job("retry"), { className: "soft" }))),
    step(3, r.type === "switchbot" && result.robot?.ok, "Button robot",
      h("p", { className: "dim" }, r.type === "switchbot" ? `Using the SwitchBot at ${r.address}.` : "Stick the SwitchBot Bot on the printer's power button, set it to Press mode in its phone app, then close that app."),
      h("div", { className: "row" }, btn("Find the robot", async (e) => { result.bots = await job("find-robots")(e); paint(); }, { className: r.type === "switchbot" ? "soft" : "", id: "find" }), r.type === "switchbot" && btn("Test it (off and on, no paper)", async (e) => { result.robot = await job("test-robot", null, robotSays)(e); paint(); }, { disabled: !idle }), r.type === "switchbot" && btn("Remove", job("save-robot", { type: "none", address: "" }), { className: "link" })),
      bots && (bots.bots?.length ? h("div", { className: "row" }, bots.bots.map((b) => btn(`Use ${b.address}${b.battery != null ? `, battery ${b.battery}%` : ""}`, job("save-robot", { type: "switchbot", address: b.address }, "Saved. Now test it"), { className: "soft" }))) : h("p", { className: "note err" }, bots.error ?? "Nothing found")),
      result.robot && h("pre", {}, (result.robot.steps ?? []).map((x) => `${String(x.s).padStart(5)} s  ${x.ok ? "ok" : "NO"}  ${x.text}`).join("\n")),
      r.type === "switchbot" && h("div", { className: "row" }, hold("offHold", r.offHold, "Hold to switch off"), hold("onHold", r.onHold, "to switch on")),
      h("details", { open: result.plug, ontoggle: (e) => (result.plug = e.target.open) }, h("summary", {}, "Smart plug (optional, Shelly)"), h("div", { className: "row" }, field("plug", { placeholder: "Its address, like 192.168.1.50", start: r.plug }), btn("Save", job("save-robot", () => ({ plug: (keep.plug ?? r.plug).trim() }), "Saved"), { className: "soft" }), r.plug && btn("Test it (no paper)", job("test-plug", null, robotSays), { className: "soft", disabled: !idle })))),
    step(4, sp?.rows && !sp.problem && !sp.running, "Speed test (optional)",
      h("p", { className: "dim" }, `Finds out if this printer can take a sheet faster. Sending speed now: ${st.pace ?? 120} ms. Take the paper tray out first: it should use no paper, but that isn't proven on the real printer yet.`),
      sp?.rows && h("pre", {}, sp.rows.map((x) => `${String(x.pace).padStart(4)} ms  ${x.problem ? `stopped: ${x.problem}` : x.tries.map((t) => `${t.toFixed(1)} s`).join("  ")}`).join("\n")),
      h("div", { className: "row" }, btn(sp?.running ? sp.text : "Start the speed test", async (e) => { const b = e.currentTarget; if (await sure("Is the paper tray out?\nThis sends a sheet at 5 speeds, never its last piece, and cancels it every time. About 3 minutes. It stops at the first problem.", "Tray is out, start")) job("speed-test", null, (r2) => (r2.problem ? "It stopped at a problem. See the list" : "All speeds were fine"))({ currentTarget: b }); }, { className: "soft", disabled: !idle || !connectedOrTray(st) }),
        sp?.suggest < 120 && !sp.running && st.pace !== sp.suggest && btn(`Use ${sp.suggest} ms`, job("speed-save", sp.suggest, "Saved. A second try always goes at the normal speed")),
        st.pace < 120 && btn("Back to normal", job("speed-save", null, "Back to 120 ms"), { className: "link" }))),
    step(5, st.stress === null && result.full, "Full test: 18 sheets",
      h("p", { className: "dim" }, "Before the first party. About 1¼ hours, and it uses 18 sheets of paper and ribbon. Aim for 18 good ones with nobody touching it."),
      h("div", { className: "row" }, st.stress ? btn("Stop after this sheet", job("print-stop")) : btn("Print 18 test sheets", async (e) => { const b = e.currentTarget; if (await sure("This prints 18 test sheets and uses 18 sheets of paper and ribbon.", "Print 18", "PRINT 18", true)) { result.full = true; job("print", { count: 18, confirm: "PRINT 18" }, "Started")({ currentTarget: b }); } }, { className: "soft", disabled: !idle || !connected }), st.stress && h("p", {}, `${st.stress.done} of ${st.stress.count} done`))),
    step(6, s.ready, "Booth page",
      h("p", { className: "dim" }, "/booth for any event, or a party's own page."),
      h("div", { className: "row" }, field("booth", { start: s.booth, placeholder: "/booth" }), btn("Save", job("booth", () => keep.booth ?? s.booth, "Saved"), { className: "soft" }))),
    s.hasKey && paySwitch(),
    h("div", { className: "row between", style: "margin-top:18px" }, h("p", { className: "dim" }, "To get back here: hold the MeSticker logo for 3 seconds, then your PIN."), h("div", { className: "row" }, btn("Change PIN", () => pinScreen("change"), { className: "link" }), !s.ready && btn("Open the booth", job("done"), { disabled: !s.hasKey, id: "open" }))),
  ];
}
const connectedOrTray = (st) => st.connected || /tray|paper/i.test(st.printer ?? "");

// ------------------------------------------------------------------ paint
function paint() {
  if (screen !== "admin" && screen !== "setup") return;
  const app = $("app"), top = app.scrollTop, on = document.activeElement?.id, at = on && document.activeElement.selectionStart;
  app.replaceChildren(...(screen === "admin" ? admin() : setup()).flat().filter(Boolean));
  app.scrollTop = top;
  if (on && $(on)) {
    $(on).focus();
    try {
      $(on).setSelectionRange(at, at);
    } catch {}
  }
}
let last = "";
async function refresh() {
  if (screen === "pin") return;
  try {
    s = await call("state");
  } catch {
    return;
  }
  const next = JSON.stringify([screen, s]);
  // repaint only when something changed, never under a finger or an open menu
  if (next === last || document.activeElement?.tagName === "SELECT" || pressed) return;
  last = next;
  paint();
}
let pressed = false;
addEventListener("pointerdown", () => (pressed = true), true);
for (const t of ["pointerup", "pointercancel"]) addEventListener(t, () => setTimeout(() => (pressed = false), 50), true);

async function start() {
  me = (await window.booth.call("look")).ok;
  if (!me.pin) return pinScreen("first");
  if (!me.unlocked) return pinScreen("unlock");
  screen = me.ready ? "admin" : "setup";
  last = "";
  await refresh();
}
start();
setInterval(refresh, 2000);
