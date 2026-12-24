/**
 * The unattended print station: takes paid orders from the queue, keeps them on this computer, prints
 * and cuts them one sheet at a time, and gets the printer going again by itself when it hangs.
 *
 * Two loops that don't wait for each other:
 *   fetchLoop  reports finished orders, claims new ones and downloads their finished print files
 *   printLoop  prints what's on disk, with or without internet
 *
 * The two rules everything else serves:
 *   1. A sheet that may have come out is never printed again by itself. Only a sheet that can't have
 *      (the printer never got all of it, or was seen stuck before taking paper) is retried.
 *   2. The printer's power is touched only when it's hung or gone, never while a sheet may be moving,
 *      never for something a person has to fix (jam, paper, ribbon, cover), and never without looking
 *      at the printer over USB right before each press of its button.
 *
 * Everything outside (USB, site, button, plug) is passed in, so the tests run it with fakes.
 */
import { ALERTS, SUB_STATE } from "../pixcut/protocol.mjs";
import { isOurs } from "./api.mjs";
import { PACES } from "./config.mjs";
import { freshSheet } from "./store.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const msg = (e) => (e instanceof Error ? e.message : String(e));
const short = (id) => id.slice(-6);
const within = (p, ms, what) => {
  let t;
  return Promise.race([p, new Promise((_, rej) => (t = setTimeout(() => rej(new Error(`${what} took too long`)), ms)))]).finally(() => clearTimeout(t));
};

/** The printer has the sheet but no paper has moved yet. */
const BEFORE_PAPER = new Set([3002, 3014, 3015, 3016]);
/** Says nothing about paper: idle, cancelling, and how a job ended. */
const NEUTRAL = new Set([0, 1000, 2000, 3006, 7000, 8000, 9000]);
const isPaper = (sub) => !BEFORE_PAPER.has(sub) && !NEUTRAL.has(sub);
const READY = new Set([20, 30]);
/** "No paper" and "tray isn't in": what the speed test wants to see. */
const TRAY_OUT = new Set([5401, 5402]);

const FIX = {
  5001: "Paper jam: open the printer, take the stuck sheet out and close it",
  5306: "The paper didn't feed: take the tray out, straighten the sheets and push it back in",
  5401: "Out of paper: load the tray",
  5402: "The paper tray isn't in: push it in until it clicks",
  5506: "The printer's cover is open: close it",
  8101: "Ribbon problem: take the ribbon out and put it back in",
  8102: "No ribbon: put one in",
  8104: "The ribbon is used up: put in a new one",
  8106: "Wrong ribbon: use the one for 4x7 sticker sheets",
};
const needsHands = (alerts) => alerts.filter((c) => c in ALERTS);
const fixText = (alerts) => [...new Set(needsHands(alerts).map((c) => FIX[c] ?? `Wrong paper loaded: use 4x7 sticker sheets`))].join(". ");

export class Station {
  /** usb: { present(), open() → { printer, close() } } */
  constructor({ cfg, store, api, usb, button = null, plug = null, log = () => {}, notify = () => {} }) {
    Object.assign(this, { cfg, store, api, usb, button, plug, log, notify, t: cfg.t });
    this.h = null; //        the open printer
    this.help = null; //     { key, text, since }: what a person has to do
    this.note = null; //     same, but printing goes on
    this.current = null; //  what's printing, for the screens
    this.busy = null; //     a sheet, a recovery or a test: nothing else may use the printer
    this.conflict = null; // the old print page is still running somewhere
    this.workingOn = null; // the order in hand, from its last check with the site to its sheet's end
    this.speed = null; //    { text }: the speed test is running
    this.api.id = store.state.id;
    this.stopped = false;
    this.printed = 0;
    this.lines = [];
    this.told = new Map();
    this.lastActive = Date.now();
    // the last thing we know about the printer
    this.lastSub = null;
    this.stuck = null; // { key, since }
    this.idleCycled = false;
    // a sheet was in the printer when we died: until we've asked, treat it as still printing
    this.blindSince = null;
    for (const j of store.open()) for (const s of j.sheets) if (s.state === "committed") this.blindSince = Math.max(this.blindSince ?? 0, s.committedAt ?? 0);
  }

  say(line) {
    this.log(line);
    this.lines = [`${new Date().toLocaleTimeString()}  ${line}`, ...this.lines].slice(0, 30);
  }

  // ------------------------------------------------------------------ telling people

  /** Once per problem (again after 10 minutes): log, this computer, and the owner's phone. */
  tell(key, title, text) {
    const now = Date.now();
    if (now - (this.told.get(key) ?? 0) < this.t.helpAgain) return;
    this.told.set(key, now);
    this.say(`TELL OWNER ${title}: ${text}`);
    this.notify(title, text);
    this.store.state.alerts = [...this.store.state.alerts, { at: now, title, text }].slice(-20);
    try {
      this.store.saveState();
    } catch {} // a full disk is exactly when this has to get out
    this.sendAlerts();
  }
  async sendAlerts() {
    if (this.sending) return;
    this.sending = true;
    try {
      while (this.store.state.alerts.length) {
        const a = this.store.state.alerts[0];
        if (Date.now() - a.at < 3600_000) await this.api.alert(a.title, a.text);
        this.store.state.alerts.shift();
        this.store.saveState();
      }
    } catch {
      /* no internet: tried again with the next report */
    } finally {
      this.sending = false;
    }
  }
  /** Printing can't go on until someone does this (or it clears by itself). */
  needHelp(key, text) {
    if (this.help?.key !== key || this.help.text !== text) this.help = { key, text, since: this.help?.key === key ? this.help.since : Date.now() };
    this.tell(`help-${key}${key === "hands" ? text : ""}`, "Printer needs you", text);
    this.reportSoon();
  }
  fine() {
    if (!this.help) return;
    this.say(`OK again (was: ${this.help.text})`);
    // if it comes back in a couple of minutes, say so again (but a flapping cable can't flood the phone)
    for (const [k, at] of this.told) if (k.startsWith(`help-${this.help.key}`)) this.told.set(k, Math.min(at, Date.now() - this.t.helpAgain + Math.min(120_000, this.t.helpAgain)));
    this.help = null;
    this.reportSoon();
  }

  // ------------------------------------------------------------------ USB

  async link() {
    if (this.h) return this.h;
    const h = await within(this.usb.open(), this.t.usbCall, "opening the printer");
    h.printer.pollMs = this.t.jobPoll;
    this.h = h;
    if (!this.greeted) {
      this.greeted = true;
      // out of the box the printer switches itself off after 20 minutes without work
      await within(h.printer.request?.("set-prop", { "auto-off-interval": 0 }) ?? Promise.resolve(), this.t.usbCall, "").catch(() => {});
    }
    return h;
  }
  async unlink() {
    const h = this.h;
    this.h = null;
    if (h) await within(Promise.resolve(h.close()), 5000, "closing").catch(() => {});
  }
  async status() {
    const { printer } = await this.link();
    try {
      const st = await within(printer.status(), this.t.usbCall, "asking the printer");
      this.lastSub = st.sub;
      return st;
    } catch (e) {
      await this.unlink();
      throw e;
    }
  }
  /** What is the printer right now? gone (not on USB) · off (says so) · mute (there, no answer) · held (another program has it) · on */
  async look() {
    if (!this.usb.present()) {
      await this.unlink();
      return { is: "gone" };
    }
    try {
      const st = await this.status();
      return st.state === 50 ? { is: "off", st } : { is: "on", st };
    } catch (e) {
      return { is: e.code === "HELD" ? "held" : this.usb.present() ? "mute" : "gone" };
    }
  }
  isOff(p) {
    return p.is === "gone" || p.is === "off" || (p.is === "mute" && this.store.state.offLooks === "mute");
  }
  async waitLook(want, ms) {
    const until = Date.now() + ms;
    for (;;) {
      const p = await this.look();
      if (want(p)) return p;
      if (Date.now() >= until) return null;
      await sleep(Math.min(1000, this.t.jobPoll));
    }
  }
  limit(sub) {
    return this.cfg.limits[sub] ?? this.cfg.limits.default;
  }

  // ------------------------------------------------------------------ is it ready? (called over and over while idle)

  async ready() {
    let st;
    try {
      st = await this.status();
      this.goneSince = null;
    } catch (e) {
      if (e.code === "HELD") {
        this.needHelp("held", "Another program is holding the printer. Close the old print page (booth/admin) in the browser, StixCut and the Liene app");
        return false;
      }
      this.goneSince ??= Date.now();
      if (Date.now() - this.goneSince < this.t.goneGrace || this.maybePrinting()) return false;
      if (!(await this.power("the printer is off or not answering"))) this.needHelp("gone", this.offHelp());
      return false; // if it's back, the next look says so
    }
    if (needsHands(st.alerts).length) {
      this.stuck = null;
      this.needHelp("hands", fixText(st.alerts));
      return false;
    }
    if (READY.has(st.state) && !st.alerts.length) {
      this.stuck = null;
      this.idleCycled = false;
      this.blindSince = null;
      if (["gone", "held", "hands", "stuck"].includes(this.help?.key)) this.fine();
      return true;
    }
    if (st.state === 50) {
      if (!(await this.power("the printer is off"))) this.needHelp("gone", this.offHelp());
      return false;
    }
    // busy with nothing of ours, or an error: give it the time that stage normally takes, then step in
    const key = `${st.state}|${st.sub}|${st.alerts}`;
    if (this.stuck?.key !== key) this.stuck = { key, since: Date.now() };
    if (Date.now() - this.stuck.since > (st.state === 60 ? this.t.idleWait : this.limit(st.sub))) {
      this.say(`Printer stuck on "${SUB_STATE[st.sub] ?? st.sub}" with nothing to print`);
      this.stuck = null;
      await this.recover();
    }
    return false;
  }
  /** A sheet we lost sight of may still be moving. */
  maybePrinting() {
    return !!this.blindSince && Date.now() - this.blindSince < this.t.normalPrint;
  }
  offHelp() {
    const why = this.powerWhy ? ` (${this.powerWhy})` : "";
    return `The printer is off or unplugged${why}. Check its power and USB cable, and press its power button`;
  }

  // ------------------------------------------------------------------ getting it going again

  /** Cancel, reopen USB, restart the power; stops at the first step that works. True = the printer is idle. */
  async recover(job = null) {
    const step = async (name, before) => {
      this.say(`Recovery: ${name}`);
      try {
        if (before) await before();
        const { printer } = await this.link();
        const ids = await within(printer.activeJobs(), this.t.usbCall, "listing jobs");
        for (const id of ids) await within(printer.cancel(id), this.t.usbCall, "cancelling").catch(() => {});
      } catch (e) {
        this.say(`  ${msg(e)}`);
        await this.unlink();
      }
      return this.waitIdle();
    };
    let r = await step("cancelling what the printer still holds");
    if (r === "stuck") r = await step("reconnecting USB", async () => {
      await this.unlink();
      await sleep(this.t.relinkPause);
    });
    if (r === "stuck" && (await this.power("the printer is stuck", job))) r = await this.waitIdle();
    if (r === "idle") {
      this.say("Printer is ready again");
      if (["gone", "stuck"].includes(this.help?.key)) this.fine();
      return true;
    }
    if (r === "stuck") this.needHelp("stuck", `The printer is stuck and restarting it didn't help${this.powerWhy ? ` (${this.powerWhy})` : ""}. Switch it off with its button, wait 10 seconds and switch it on`);
    return false;
  }
  /** "idle", "hands" (a person has to fix something: never touch the power then) or "stuck". A moving sheet gets its time. */
  async waitIdle() {
    let key = "", until = Date.now() + this.t.idleWait;
    for (;;) {
      try {
        const st = await this.status();
        if (needsHands(st.alerts).length) {
          this.needHelp("hands", fixText(st.alerts));
          return "hands";
        }
        if (READY.has(st.state)) return "idle";
        const k = `${st.state}|${st.sub}`;
        if (k !== key && isPaper(st.sub)) until = Math.max(until, Date.now() + this.limit(st.sub));
        key = k;
      } catch {}
      if (Date.now() >= until) return "stuck";
      await sleep(Math.min(1000, this.t.jobPoll));
    }
  }

  /**
   * Restart the printer with the button (and the plug if the button can't switch it off).
   * Looks at the printer before every press. True = it's on again.
   */
  async power(why, job = null, { test = false } = {}) {
    const S = this.store.state;
    this.powerWhy = null;
    const no = (w) => {
      this.powerWhy = w;
      return false;
    };
    if (!this.button && !this.plug) return no("no button presser set up");
    if (!test) {
      if (job?.cycled) return no("already restarted once for this order");
      if (!job && this.idleCycled) return no("already restarted once");
      if (this.maybePrinting()) return no("a sheet may still be printing, waiting for it");
      S.cycles = S.cycles.filter((c) => Date.now() - c < 3600_000);
      if (S.cycles.length >= this.cfg.cyclesPerHour) return no(`already restarted ${S.cycles.length} times this hour`);
      S.cycles.push(Date.now());
      this.cycles = (this.cycles ?? 0) + 1;
      this.store.saveState();
      if (job) {
        job.cycled = true;
        this.store.save(job);
      } else this.idleCycled = true;
    }
    this.say(`Restarting the printer: ${why}`);
    const press = async (hold) => {
      const r = await Promise.resolve(this.button.press(hold)).catch((e) => ({ ok: false, error: msg(e) }));
      this.say(`  button ${hold ? `held ${hold} s` : "pressed"}: ${r.ok ? "ok" : r.error}`);
      if (typeof r.battery === "number" && r.battery <= 15) this.tell("battery", "Button presser battery low", `The robot that presses the printer's button is at ${r.battery}%. Change its battery`);
      if (!r.ok) this.tell("button", "Button presser problem", `The robot that presses the printer's button didn't work: ${r.error}`);
      return r;
    };
    const b = this.cfg.button ?? {};

    // 1. off
    let p = await this.look();
    if (p.is === "held") return no("another program is holding the printer");
    if (!this.isOff(p)) {
      let off = null, presser = null;
      for (let i = 0; this.button && i < 2 && !off; i++) {
        p = await this.look();
        if (this.isOff(p)) { off = p; break; }
        if (p.is === "on" && needsHands(p.st.alerts).length) return no("it needs a person, not a restart");
        if (p.is === "on" && READY.has(p.st.state)) return true; // it came round by itself
        presser = await press(b.offHold ?? 3);
        off = await this.waitLook((x) => this.isOff(x), this.t.off);
        if (!presser.ok && !off) break;
      }
      if (!off && this.plug) {
        this.say("  the button didn't switch it off: using the smart plug");
        try {
          await this.plug.cycle(this.t.plugOff);
        } catch (e) {
          return no(`the smart plug didn't work: ${msg(e)}`);
        }
      } else if (!off) {
        const now = await this.look();
        if (now.is === "on" && READY.has(now.st.state)) return true;
        return no(presser && !presser.ok ? presser.error : "the button press didn't switch it off");
      }
      await sleep(this.t.settle);
    }

    // 2. on. Two presses that change nothing leave it as it was, so a loose cable can't end with a printer switched off
    for (let i = 0; i < 2; i++) {
      p = await this.look();
      if (p.is === "on") break;
      if (!this.button) return no("the power is back, but someone has to press the printer's button");
      const r = await press(b.onHold ?? 0);
      if (await this.waitLook((x) => x.is === "on", this.t.boot)) break;
      if (!r.ok) return no(r.error);
    }
    if ((await this.look()).is !== "on") return no("the button was pressed but the printer didn't come on");
    this.blindSince = null;
    this.goneSince = null;
    this.say("  printer is on");
    return true;
  }

  // ------------------------------------------------------------------ one sheet

  /**
   * Run or follow one sheet in the printer. → { how: "printed" | "again" | "unclear", why }
   * again: it can't have come out. unclear: it may have.
   */
  async drive(job, s, files) {
    const { printer } = await this.link();
    const pace = this.store.state.pace;
    // a second try always goes at the vendor's own pace
    printer.chunkDelayMs = s.tries > 1 ? this.t.chunk : (pace ?? this.t.chunk);
    const mark = (what) => {
      if (!s.at?.[what]) s.at = { ...s.at, [what]: Date.now() };
    };
    const abort = new AbortController();
    const see = { key: "", at: Date.now(), sub: 0, seenAt: Date.now(), hung: null, hands: false, known: false, gap: !files, over: false };
    const lapse = this.t.jobPoll * 4 + this.t.usbCall / 4; // longer without an answer and we can't say what we missed
    const change = (key, sub) => {
      if (Date.now() - see.seenAt > lapse) see.gap = true;
      if (key !== see.key) Object.assign(see, { key, at: Date.now() });
      see.sub = sub;
      see.seenAt = Date.now();
    };
    const onStatus = (u) => {
      if (u.jobId && s.jobId !== u.jobId) {
        s.jobId = u.jobId;
        this.store.save(job);
      }
      if (u.phase !== "run") {
        change(`up${u.progress}`, "upload");
        this.show(job, s, "sending to the printer");
        return;
      }
      const subs = [u.jobSub, u.sub];
      const sub = subs.find(isPaper) ?? u.jobSub ?? u.sub;
      // (with the job unknown and the printer idle, "idle" can also mean "finished": not a safe sign)
      change(`${u.jobState}|${subs}|${u.cutDone}|${u.alerts}`, sub || u.sub);
      see.known = u.known;
      if (subs.some((x) => x >= 3018 && x <= 3020)) mark("colour");
      if (subs.includes(3030) || u.cutDone) mark("cut");
      if (subs.some(isPaper) && !s.paper) {
        s.paper = true;
        this.store.save(job);
        this.store.usedSheet();
        this.supplies();
      }
      see.hands = needsHands(u.alerts ?? []).length > 0;
      if (see.hands) this.needHelp("hands", fixText(u.alerts));
      else if (this.help?.key === "hands") this.fine();
      this.show(job, s, u.text.replace(/^job \d+: /, ""));
    };
    const dog = setInterval(() => {
      // waiting for someone to load paper isn't hanging
      if (see.hands || see.hung) return;
      const quiet = Date.now() - see.at;
      if (quiet > this.limit(see.sub)) {
        see.hung = `stuck on "${SUB_STATE[see.sub] ?? see.sub}" for ${Math.round(quiet / 1000)} s`;
        this.say(`  ${see.hung}: stopping it`);
        abort.abort();
      }
    }, Math.min(1000, this.t.jobPoll));
    let why;
    try {
      const run = files
        ? printer.printAndCut(files.jpeg, files.plt, {
            onStatus,
            signal: abort.signal,
            beforeCommit: (jobId) => {
              if (see.over || abort.signal.aborted) throw new Error("stopped");
              mark("sent");
              Object.assign(s, { state: "committed", jobId, committedAt: Date.now() });
              try {
                this.store.save(job); // on disk before the printer can start
              } catch (e) {
                s.state = "sending"; // no note, no print
                throw e;
              }
            },
          })
        : printer.watchJob(s.jobId, { onStatus, signal: abort.signal });
      // a call that never comes back at all must not hang the station either
      const gaveUp = new Promise((_, rej) => abort.signal.addEventListener("abort", () => setTimeout(() => rej(new Error("the printer stopped answering")), this.t.usbCall)));
      await Promise.race([run, gaveUp]);
      if (!s.paper) {
        s.paper = true;
        this.store.usedSheet();
      }
      mark("out");
      return { how: "printed" };
    } catch (e) {
      why = see.hung ?? msg(e);
      if (/stopped answering/.test(msg(e))) await this.unlink(); // whatever is still talking to it stops here
    } finally {
      clearInterval(dog);
      see.over = true;
    }

    if (s.state !== "committed") {
      if (pace !== null && s.tries === 1 && /chunk|during upload|stuck on "(upload|receiving)/.test(why)) {
        Object.assign(this.store.state, { pace: null, speed: null });
        this.store.saveState();
        this.say(`The faster sending speed (${pace} ms) gave trouble: back to the normal ${this.t.chunk} ms`);
      }
      return { how: "again", why };
    }
    // neither hung nor ended by the printer: we lost touch, and the sheet may be printing happily
    if (!see.hung && !/^job \d+ (aborted|cancelled)|^printer error:/.test(why)) return { how: "lost", why };
    if (s.paper) return { how: "unclear", why };
    // no paper seen. Only a fresh look can clear it: contact until now, stuck before the paper, job known
    let st = null;
    try {
      st = await this.status();
    } catch {
      this.blindSince = s.committedAt;
      return { how: "lost", why };
    }
    const fresh = Date.now() - see.seenAt < lapse + this.t.usbCall / 2;
    // still stuck before the paper, or it ended there while we were watching the whole time
    const early = BEFORE_PAPER.has(see.sub) || (!see.gap && see.known && NEUTRAL.has(see.sub) && see.sub !== 9000);
    if (isPaper(st.sub)) {
      s.paper = true;
      return { how: "unclear", why };
    }
    return { how: fresh && early ? "again" : "unclear", why };
  }

  /** Lost touch with a sheet in the printer (cable, or we were restarted): find it again and ask. */
  async follow(job, s) {
    let until = Date.now() + this.t.relink;
    for (let found = 0; ; ) {
      try {
        const { printer } = await this.link();
        const info = s.jobId ? await within(printer.jobInfo(s.jobId), this.t.usbCall, "asking about the job") : null;
        await this.status();
        this.blindSince = null;
        if (!info) return { how: "unclear", why: "lost contact while it was printing, and the printer no longer knows the job" };
        this.say(`  found job ${s.jobId} again`);
        const r = await this.drive(job, s, null);
        if (r.how !== "lost") return r;
        if (++found < 5) until = Date.now() + this.t.relink;
      } catch {
        await this.unlink();
      }
      if (Date.now() >= until) {
        this.blindSince = s.committedAt ?? Date.now();
        return { how: "unclear", why: "lost contact while it was printing" };
      }
      await sleep(Math.min(2000, this.t.jobPoll));
    }
  }

  /** Print sheet i of a job, trying again only when it can't have printed. Returns true when settled (printed or unclear). */
  async sheet(job, i) {
    const s = job.sheets[i];
    const t0 = Date.now();
    let r;
    if (s.state === "committed") r = await this.follow(job, s);
    else {
      s.state = "sending";
      s.tries++;
      delete s.jobId;
      s.at = { ...(s.at?.downloaded ? { downloaded: s.at.downloaded } : {}), sending: Date.now() };
      this.store.save(job);
      this.say(`Order ${short(job.id)} sheet ${i + 1}/${job.sheets.length}: sending (try ${s.tries})`);
      try {
        r = await this.drive(job, s, this.store.readSheet(job, i));
      } catch (e) {
        r = { how: s.state === "committed" ? "lost" : "again", why: msg(e) };
      }
      if (r.how === "lost") r = await this.follow(job, s);
    }
    this.current = null;
    s.seconds = Math.round((Date.now() - t0) / 1000);
    if (r.how === "printed") {
      s.state = "printed";
      this.store.save(job);
      this.printed++;
      this.supplies();
      this.say(`Order ${short(job.id)} sheet ${i + 1}: printed in ${s.seconds} s`);
      const steps = timesOf(job, s);
      if (steps.length) this.say(`  times: ${steps.map(([what, sec]) => `${what} ${sec} s`).join(", ")}`);
      return true;
    }
    s.why = r.why;
    if (r.how === "unclear") {
      s.state = "unclear";
      this.store.save(job);
      this.say(`Order ${short(job.id)} sheet ${i + 1}: can't tell if it came out (${r.why}). Not printing it again by itself`);
      if (!this.maybePrinting()) await this.recover(job); // out of sight: ready() steps in once it must be finished
      return true;
    }
    s.state = "todo";
    this.store.save(job);
    this.say(`Order ${short(job.id)} sheet ${i + 1}: didn't print (${r.why})`);
    const back = await this.recover(job);
    if (s.tries % 3 === 0) {
      if (s.tries >= 6) {
        s.state = "failed";
        this.store.save(job);
        return true;
      }
      if (back) this.needHelp("tries", `The printer refused the same sheet 3 times (${r.why}). Nothing came out. Trying again in ${Math.round(this.t.retryAfterHelp / 60_000)} minutes, or press Try again`);
      this.holdUntil = Date.now() + this.t.retryAfterHelp;
    }
    return false;
  }

  /** One step of an order. */
  async work(job) {
    this.workingOn = job.id;
    try {
      return await this.workOn(job);
    } finally {
      this.workingOn = null;
    }
  }
  async workOn(job) {
    const i = job.sheets.findIndex((s) => s.state === "committed" || s.state === "todo");
    if (i < 0) {
      this.close(job);
      return true;
    }
    if (job.sheets[i].state === "todo") {
      if (this.store.state.paper < 1 || this.store.state.ribbon < 1) {
        this.outOfSupplies();
        return false;
      }
      // cancelled, or handled by someone else, while it waited? (no internet: it was paid and ours, print it)
      if (job.kind === "order") {
        const status = await this.api.check(job.id).catch(() => "printing");
        if (status && status !== "printing") {
          this.say(`Order ${short(job.id)} is "${status}" on the site now: not printing it`);
          const done = job.sheets.some((s) => s.state !== "todo");
          Object.assign(job, { outcome: done ? "failed" : "cancelled", error: "cancelled", acked: true });
          this.store.save(job);
          return true;
        }
      }
    }
    await this.sheet(job, i);
    this.settle(job);
    return true;
  }
  settle(job) {
    if (!job.sheets.some((s) => s.state === "committed" || s.state === "todo")) this.close(job);
  }
  close(job) {
    const list = (state) => job.sheets.flatMap((s, i) => (s.state === state ? [i + 1] : []));
    const unclear = list("unclear"), failed = list("failed");
    const parts = [];
    if (unclear.length) parts.push(`Look in the tray: sheet ${unclear.join(", ")} of ${job.sheets.length} may already be there. If it isn't, press Reprint`);
    if (failed.length) parts.push(`Sheet ${failed.join(", ")} of ${job.sheets.length} did not print. Press Reprint when the printer is working`);
    const error = parts.join(". ") || null;
    Object.assign(job, { outcome: error ? "failed" : "done", error, doneAt: Date.now(), acked: job.kind !== "order" });
    this.store.save(job);
    this.say(`Order ${short(job.id)}: ${error ?? "done"}`);
    if (error && job.kind === "order") this.tell(`order-${job.id}-${job.doneAt}`, `Check order ${short(job.id)}`, error);
    this.wakeFetch?.();
  }

  // ------------------------------------------------------------------ paper and ribbon

  supplies() {
    const { paper, ribbon } = this.store.state;
    if (paper < 1 || ribbon < 1) return this.outOfSupplies();
    for (const [name, left] of [["paper", paper], ["ribbon", ribbon]])
      if (left <= this.cfg.warnAt && left > 0) this.tell(`low-${name}`, `${name === "paper" ? "Paper" : "Ribbon"} running low`, `${left} sheet${left === 1 ? "" : "s"} left. Refill, then press "I reloaded" on the station screen`);
  }
  outOfSupplies() {
    const { paper, ribbon } = this.store.state;
    const what = [paper < 1 && "the paper tray", ribbon < 1 && "the ribbon"].filter(Boolean).join(" and ");
    this.needHelp("supplies", `By my count ${what} is empty. Refill it, then press "I reloaded"`);
  }
  reloaded(what = "both", count) {
    const S = this.store.state;
    if (what !== "ribbon") S.paper = Number.isInteger(count) && count >= 0 ? Math.min(count, 100) : this.cfg.tray;
    if (what !== "paper") S.ribbon = what === "ribbon" && Number.isInteger(count) && count >= 0 ? Math.min(count, 100) : this.cfg.ribbon;
    this.store.saveState();
    for (const k of ["low-paper", "low-ribbon"]) this.told.delete(k);
    if (S.paper > 0 && S.ribbon > 0 && this.help?.key === "supplies") this.fine();
    this.say(`Reloaded: ${S.paper} sheets of paper, ribbon for ${S.ribbon}`);
    this.reportSoon();
  }

  // ------------------------------------------------------------------ the print loop

  async printLoop() {
    while (!this.stopped) {
      let wait = this.t.poll;
      try {
        wait = (await this.printStep()) ? 0 : this.t.poll;
      } catch (e) {
        this.say(`Print loop: ${msg(e)}`);
        // most likely the disk: without notes on disk nothing may print
        this.tell("loop", "Print station problem", msg(e).slice(0, 200));
      }
      if (this.store.open().length) wait = Math.min(wait, 1000);
      if (wait) await sleep(wait);
    }
  }
  /** True when it did something (so go straight on). */
  async printStep() {
    if (this.busy) return false;
    const jobs = this.store.open();
    // a sheet that was in the printer when we died comes before anything else, pause or not
    const lost = jobs.find((j) => j.sheets.some((s) => s.state === "committed"));
    if (lost) return this.using("following a sheet", () => this.sheet(lost, lost.sheets.findIndex((s) => s.state === "committed")).then(() => (this.settle(lost), true)));
    if (this.store.state.paused || this.conflict) return false;
    if (!(await this.using("checking", () => this.ready()))) return false;
    if (this.holdUntil && Date.now() < this.holdUntil) return false;
    if (this.help?.key === "tries") this.fine();
    const job = jobs.find((j) => j.sheets.every((s) => s.file || s.state === "printed"));
    if (!job) return false;
    this.lastActive = Date.now();
    return this.using("printing", () => this.work(job));
  }
  async using(what, fn) {
    if (this.busy) throw new Error(`busy: ${this.busy}`);
    this.busy = what;
    try {
      return await fn();
    } finally {
      this.busy = null;
    }
  }

  // ------------------------------------------------------------------ the fetch loop

  async fetchLoop() {
    while (!this.stopped) {
      let more = false;
      try {
        more = await this.fetchStep();
        this.offline = null;
      } catch (e) {
        if (e.status === 401) this.tell("key", "Print station can't log in", "The station key (MCP_SECRET) on this computer is wrong");
        if (!this.offline) this.say(`Site not reachable: ${msg(e)}. Printing what's already here`);
        this.offline ??= Date.now();
      }
      if (more) continue;
      const pause = Date.now() - this.lastActive < 600_000 && !this.offline ? this.t.claimBusy : this.t.claimIdle;
      await Promise.race([sleep(pause), new Promise((r) => (this.wakeFetch = r))]);
    }
  }
  /** True when there may be more to fetch right away. */
  async fetchStep() {
    for (const job of this.store.unreported()) {
      try {
        await this.api.finish(job.id, job.outcome, job.error);
      } catch (e) {
        if (e.status !== 404) throw e; // the order was deleted: nothing left to report
      }
      job.acked = true;
      this.store.save(job);
    }
    await this.report();
    if (this.conflict) return false;
    for (const job of this.store.open()) {
      if (job.kind !== "order" || Date.now() < (this.later?.[job.id] ?? 0)) continue;
      await this.download(job).catch((e) => {
        if (!e.status) throw e; // no internet
        this.say(`Order ${short(job.id)}: couldn't get the sheet yet (${msg(e)})`);
        this.later = { [job.id]: Date.now() + this.t.claimIdle * 2 }; // the others go on meanwhile
      });
    }
    if (!this.mayClaim()) return false;
    const order = await this.api.claim(this.cfg.includeUnverified);
    if (!order) return false;
    this.lastActive = Date.now();
    const { job, how } = this.store.accept(order);
    this.say(`Order ${short(order.id)} ${how === "known" ? "offered again, already here" : how === "again" ? "put back in line: printing it again" : `claimed: ${job.sheets.length} sheet${job.sheets.length > 1 ? "s" : ""}`}`);
    return true; // the next round downloads it
  }
  /** Never claim what this station can't print right now: it stays first in line. */
  mayClaim() {
    const { paper, ribbon, paused } = this.store.state;
    if (paused || this.stress || this.speed || this.help || (!this.h && !this.current)) return false;
    if (Math.min(paper, ribbon) - this.store.owed() < 1) return false;
    return this.store.open().filter((j) => j.sheets.every((s) => s.state === "todo")).length < this.cfg.ahead;
  }
  async download(job) {
    for (let i = 0; i < job.sheets.length; i++) {
      if (job.outcome || job.sheets[i].file || job.sheets[i].state !== "todo") continue;
      let d;
      try {
        d = await this.api.sheet(job.id, i);
      } catch (e) {
        if (Date.now() - job.claimedAt < this.t.downloadGiveUp || !e.status) throw e;
        d = { ok: false, issues: [msg(e)] };
      }
      if (!d.ok || !d.jpeg?.length || !d.plt?.length) {
        const why = `Sheet ${i + 1} failed its check: ${(d.issues ?? []).join("; ") || "no print data"}`.slice(0, 300);
        if (job.sheets.some((s) => s.state !== "todo")) job.sheets[i].state = "failed"; // the rest is under way
        else Object.assign(job, { outcome: "failed", error: `${why}. Nothing printed`, acked: false });
        this.store.save(job);
        this.tell(`order-${job.id}`, `Order ${short(job.id)} can't be printed`, why);
        continue;
      }
      while (job.sheets.length < Math.min(d.sheets, 12)) job.sheets.push(freshSheet());
      this.store.saveSheet(job, i, d.jpeg, d.plt);
    }
  }

  // ------------------------------------------------------------------ what the site (and the booth screen) sees

  show(job, s, text) {
    if (this.current?.text === text) return;
    const i = job.sheets.indexOf(s);
    this.current = { id: job.id, sheet: i + 1, sheets: job.sheets.length, text };
    // the guest's screen: only the steps it shows, not every tick
    const step = /sending/.test(text) ? "sending" : /decoding|rendering|receiving/.test(text) ? "prep" : /cut/.test(text) ? "cutting" : /yellow|magenta|cyan|lamin|printing/.test(text) ? "printing" : null;
    const key = `${job.id}|${i}|${step}`;
    if (job.kind === "order" && step && key !== this.lastStep) {
      this.lastStep = key;
      this.api.progress(job.id, text.split(" · ").slice(0, 2).join(" · ")).catch(() => {});
    }
  }
  /** Words for guests: the booth shows a small "back in a minute" while this is set. */
  pauseText() {
    return this.help || this.conflict ? (this.help ?? this.conflict).text : null;
  }
  reportSoon() {
    this.reportedAt = 0;
    this.wakeFetch?.();
  }
  async report() {
    const S = this.store.state;
    const problem = this.pauseText();
    const body = {
      connected: !!this.h,
      kind: "USB",
      printer: problem ? `Needs attention: ${problem}` : this.h ? "Ready" : "Not connected",
      alerts: [],
      auto: !S.paused,
      current: this.current,
      waiting: this.store.open().length,
      printedThisSession: this.printed,
      supplies: `paper ${S.paper}, ribbon ${S.ribbon}`,
      pause: problem,
      nextBeat: this.t.report / 1000,
    };
    const sig = JSON.stringify({ ...body, current: this.current && `${this.current.id}${this.current.sheet}` });
    const due = Date.now() - (this.reportedAt ?? 0);
    if (sig === this.reported && due < this.t.report) return;
    // the old print page reports to the same place: if it's alive and has a printer, two stations would share the queue
    const last = await this.api.lastReport();
    const quiet = Math.max(150, (Number(last?.nextBeat) || 0) + 60);
    if (last && !isOurs(last, this.store.state.id) && last.connected && last.secondsAgo < quiet) {
      const twin = isOurs(last);
      if (!this.conflict) this.say(twin ? "Another computer is running the print station: not claiming anything" : "The old print page is still running: not claiming anything");
      this.conflict = { text: twin
        ? "Another computer is running the MeSticker print station right now. Only one may print: close it there, and this one takes over by itself within 5 minutes"
        : "The old print page (booth/admin) is still open and connected to a printer. Close that browser tab: this station takes over by itself within 3 minutes" };
      this.tell("conflict", "Two print stations", this.conflict.text);
      return;
    }
    if (this.conflict) {
      this.conflict = null;
      this.say("The other one is gone: taking over");
      return this.report();
    }
    await this.api.report({ ...body, log: this.lines.slice(0, 15) });
    this.reported = sig;
    this.reportedAt = Date.now();
    this.sendAlerts();
  }

  // ------------------------------------------------------------------ what the owner can do (panel and command line)

  /** An unclear sheet: "printed" (it's in the tray) or "reprint". */
  async answer(id, what) {
    const job = this.store.jobs.get(id);
    if (!job || job.outcome !== "failed") throw new Error("That order isn't waiting for an answer");
    if (what === "printed") {
      for (const s of job.sheets) if (s.state === "unclear") s.state = "printed";
      if (job.sheets.some((s) => s.state !== "printed")) return void this.store.save(job);
      Object.assign(job, { outcome: "done", error: null, acked: false });
      this.store.save(job);
      this.wakeFetch?.();
    } else {
      if (!job.acked) throw new Error("No internet yet: the site has to know about this order first. Try again in a minute");
      // through the queue, so the site and the guest's screen know too; it comes back to us as "again"
      await this.api.finish(id, "requeue");
    }
    this.say(`Order ${short(id)}: owner says ${what === "printed" ? "it came out" : "print it again"}`);
  }
  tryAgain() {
    this.holdUntil = null;
    this.idleCycled = false;
    this.goneSince = null;
    for (const j of this.store.open()) j.cycled = false;
    this.told.clear();
    this.say("Try again pressed");
  }
  pause(on) {
    this.store.state.paused = on;
    this.store.saveState();
    this.say(on ? "Paused: finishing the sheet in the printer, then stopping" : "Going again");
    this.reportSoon();
  }

  /** Drop an order that isn't in the printer. The site hears "failed", so it can be reprinted later. */
  skip(id) {
    const job = this.store.jobs.get(id);
    if (!job || job.outcome) return { here: false };
    if (this.workingOn === id || job.sheets.some((s) => s.state === "committed" || s.state === "sending")) throw new Error("It's in the printer now: too late to skip it");
    Object.assign(job, { outcome: "failed", error: "skipped by the owner", doneAt: Date.now(), acked: job.kind !== "order" });
    this.store.save(job);
    this.say(`Order ${short(id)}: skipped`);
    this.wakeFetch?.();
    return { here: true };
  }

  /** The owner wants the printer off and on again. Never with a sheet in it. */
  async restartPrinter() {
    if (!this.button && !this.plug) throw new Error("No button robot set up: press the printer's own power button");
    if (this.busy && this.busy !== "checking") throw new Error("The printer is busy. Wait for the sheet to come out");
    if (this.maybePrinting() || this.store.open().some((j) => j.sheets.some((s) => s.state === "committed"))) throw new Error("A sheet may still be printing. Give it a few minutes");
    for (let i = 0; this.busy && i < 600; i++) await sleep(50);
    return this.using("restarting", async () => {
      const p = await this.look();
      if (p.is === "on" && needsHands(p.st.alerts).length) throw new Error(`Restarting won't fix this. ${fixText(p.st.alerts)}`);
      if (p.is === "on" && isPaper(p.st.sub)) throw new Error("The printer is moving paper. Wait until it's done");
      // a healthy one: the full off-and-on test. A stuck or dark one: the usual rescue
      if (p.is === "on" && READY.has(p.st.state) && this.button) return "test";
      if (!(await this.power("the owner asked", null, { test: true }))) throw new Error(`It didn't restart: ${this.powerWhy}`);
      return { ok: (await this.waitIdle()) === "idle", steps: [{ s: 0, ok: true, text: "The printer is back on" }] };
    }).then((r) => (r === "test" ? this.testButton() : r));
  }

  /** Stop the program, but never in the middle of a sheet. */
  async stop() {
    if (this.busy && this.busy !== "checking") throw new Error("Busy with a sheet: it stops when that's done");
    this.say("Stopping");
    this.busy = "stopping";
    this.stopped = true;
    await this.unlink();
  }

  /**
   * How fast can a sheet be sent? Tries PACES from slow to fast, `reps` times each. NO PAPER: the last
   * piece of the image is never sent and the job is cancelled each time. Stops at the first problem.
   * Changes nothing by itself: savePace() does, and only to one step slower than the fastest clean one.
   */
  async speedTest(reps = 3) {
    if (this.stress || this.speed) throw new Error("A test is already running");
    if (this.store.open().length) throw new Error("Orders are waiting: let them finish first");
    this.speed = { text: "Getting the test sheet" };
    try {
      const files = await this.api.testSheet();
      if (!files.jpeg || !files.plt) throw new Error("Couldn't get the test sheet from the site");
      for (let i = 0; this.busy && i < 600; i++) await sleep(50);
      return await this.using("testing the speed", () => this.speedRun(files, reps));
    } finally {
      this.speed = null;
    }
  }
  async speedRun(files, reps) {
    const rows = [];
    let problem = null, moved = false;
    const others = (alerts) => alerts.filter((c) => !TRAY_OUT.has(c));
    // idle again, and no paper ever moved?
    const calm = async () => {
      const until = Date.now() + this.t.idleWait;
      for (let last = "no answer"; ; ) {
        try {
          const st = await this.status();
          if (isPaper(st.sub)) {
            moved = true;
            return `the printer started "${st.subLabel}"`;
          }
          if (others(st.alerts).length) return fixText(others(st.alerts)) || `printer error ${others(st.alerts)}`;
          if (READY.has(st.state) || (st.alerts.length && st.state !== 40)) return null; // (only the tray is out)
          last = st.subLabel;
        } catch (e) {
          last = msg(e);
        }
        if (Date.now() >= until) return `the printer didn't go back to idle (${last})`;
        await sleep(Math.min(500, this.t.jobPoll));
      }
    };
    this.say("Speed test: no paper is used, every job is cancelled before its last piece");
    problem = await calm();
    if (problem) throw new Error(`The printer has to be on and idle first: ${problem}`);
    for (const pace of PACES) {
      const row = { pace, tries: [], ok: false };
      rows.push(row);
      for (let n = 1; n <= reps && !problem; n++) {
        this.speed = { text: `${pace} ms, ${n} of ${reps}`, rows };
        try {
          const { printer } = await this.link();
          const r = await within(printer.trialUpload(files.jpeg, files.plt, pace), this.t.relink * 2, "sending");
          problem = await calm();
          if (!problem) row.tries.push(r.ms / 1000);
        } catch (e) {
          problem = msg(e);
          if (/took too long/.test(problem)) await this.unlink();
          const after = await calm(); // did it at least recover?
          if (after) problem += `, then ${after}`;
        }
      }
      if (problem) {
        row.problem = problem;
        break;
      }
      row.ok = true;
      this.say(`Speed test: ${pace} ms is clean, ${(row.tries.reduce((a, c) => a + c, 0) / row.tries.length).toFixed(1)} s a sheet`);
    }
    const clean = rows.filter((r) => r.ok).length;
    const result = {
      at: Date.now(), bytes: files.jpeg.length + files.plt.length, rows, problem,
      fastest: clean ? PACES[clean - 1] : null,
      // one step slower than the fastest clean one, and never slower than the vendor's
      suggest: clean > 1 ? PACES[clean - 2] : PACES[0],
    };
    this.store.state.speed = result;
    this.store.saveState();
    if (problem) {
      this.say(`Speed test stopped at ${rows.at(-1).pace} ms: ${problem}`);
      if (moved) this.blindSince = Date.now(); // paper is moving: hands off its power
      else if (await calm()) await this.recover();
    }
    return result;
  }
  /** Use a faster pace for first tries. Only what the last speed test vouches for; null or 120 = the normal one. */
  savePace(ms) {
    const S = this.store.state;
    if (ms !== null && ms !== PACES[0]) {
      if (!PACES.includes(ms) || !S.speed) throw new Error("Run the speed test first");
      if (ms < S.speed.suggest) throw new Error(`Too fast: the test only vouches for ${S.speed.suggest} ms`);
    }
    S.pace = ms === PACES[0] ? null : ms;
    this.store.saveState();
    this.say(`Sending speed: ${S.pace ?? `${PACES[0]} (normal)`} ms`);
    return { pace: S.pace ?? PACES[0] };
  }

  /** Switch the printer off and on with the button and report how it went. Uses no paper. */
  async testButton() {
    if (!this.button) throw new Error("No button presser set up (BUTTON_TYPE in the settings file)");
    return this.using("testing the button", async () => {
      const steps = [];
      const t0 = Date.now();
      const step = (text, ok = true) => {
        steps.push({ s: Math.round((Date.now() - t0) / 100) / 10, text, ok });
        this.say(`Button test: ${text}`);
        return { ok, steps };
      };
      const b = this.cfg.button;
      const p = await this.look();
      if (p.is !== "on" || !READY.has(p.st.state) || p.st.alerts.length) return step(`the printer has to be on and idle first (it's ${p.is === "on" ? p.st.subLabel ?? "busy" : p.is})`, false);
      let r = await this.button.press(b.offHold);
      if (typeof r.battery === "number") step(`presser battery ${r.battery}%`);
      if (!r.ok) return step(`the presser didn't work: ${r.error}`, false);
      step(b.offHold ? `held the button ${b.offHold} s` : "pressed the button");
      if (!(await this.waitLook((x) => x.is !== "on", this.t.off))) return step("the printer is still on. Try another BUTTON_OFF_HOLD (0 = quick press, or 2 to 5 seconds), and check the finger reaches the button", false);
      await sleep(this.t.settle);
      const off = await this.look();
      if (off.is === "on") return step("it went off and came straight back: use a shorter BUTTON_OFF_HOLD", false);
      // on some setups the laptop's USB power keeps the printer visible while it's off: remember how "off" looks here
      this.store.state.offLooks = off.is === "mute" ? "mute" : null;
      this.store.saveState();
      step(off.is === "mute" ? "printer is off (still visible on USB, but silent)" : "printer is off");
      r = await this.button.press(b.onHold);
      if (!r.ok) return step(`couldn't press it on again: ${r.error}. Press the printer's button yourself`, false);
      step("pressed it on");
      if (!(await this.waitLook((x) => x.is === "on", this.t.boot))) return step("the printer didn't come back. Press its button yourself, then try another BUTTON_ON_HOLD", false);
      step("printer is on");
      return (await this.waitIdle()) === "idle" ? step("printer is ready: the button works") : step("the printer came on but isn't ready", false);
    });
  }
  /** Cut and restore the power with the smart plug, then the button. Uses no paper. */
  async testPlug() {
    if (!this.plug) throw new Error("No smart plug set up (PLUG_TYPE in the settings file). It's optional");
    return this.using("testing the plug", async () => {
      const steps = [];
      const t0 = Date.now();
      const step = (text, ok = true) => {
        steps.push({ s: Math.round((Date.now() - t0) / 100) / 10, text, ok });
        this.say(`Plug test: ${text}`);
        return { ok, steps };
      };
      const p = await this.look();
      if (p.is === "on" && !READY.has(p.st.state)) return step("the printer is busy: wait until it's idle", false);
      try {
        const st = await this.plug.status();
        step(`plug answers: ${st.on ? "on" : "off"}${st.watts === null ? "" : `, ${st.watts} W`}`);
        const { wentOff } = await this.plug.cycle(this.t.plugOff);
        if (!wentOff) return step("the plug said yes but never went off", false);
      } catch (e) {
        return step(msg(e), false);
      }
      step("power was off and is back on");
      await sleep(this.t.settle);
      const after = await this.look();
      step(after.is === "on" ? "the printer is on" : "the printer stayed off, as expected: it needs its button");
      if (after.is !== "on") {
        if (!this.button) return step("no button presser set up: press the printer's button yourself", false);
        if (!(await this.power("plug test", null, { test: true }))) return step(this.powerWhy, false);
      }
      return (await this.waitIdle()) === "idle" ? step("printer is ready: the plug works") : step("the printer isn't ready", false);
    });
  }

  /** Print `count` test sheets back to back and log each one. The caller has already asked for the paper. */
  async stressTest(count, record = () => {}) {
    if (this.stress) throw new Error("A test is already running");
    if (this.store.open().length) throw new Error("Orders are waiting: let them finish first");
    if (count > Math.min(this.store.state.paper, this.store.state.ribbon)) throw new Error(`Only ${this.store.state.paper} sheets and ribbon for ${this.store.state.ribbon} left by my count. Reload first`);
    const files = await this.api.testSheet();
    if (!files.jpeg || !files.plt) throw new Error("Couldn't get the test sheet from the site");
    this.stress = { count, done: 0, rows: [] };
    try {
      for (let n = 1; n <= count && !this.stress.stop && !this.stopped; n++) {
        const job = { id: `stress-${Date.now()}-${n}`, kind: "stress", claimedAt: Date.now(), order: {}, sheets: [freshSheet()], outcome: null, acked: true, cycled: false };
        this.store.saveSheet(job, 0, files.jpeg, files.plt);
        const cycles = this.cycles ?? 0;
        const t0 = Date.now();
        // the print loop does the printing, exactly as for an order
        while (!job.outcome && !this.stopped) {
          await sleep(Math.min(500, this.t.jobPoll));
          if (this.stress.stop && !this.busy && job.sheets[0].state === "todo") {
            Object.assign(job, { outcome: "cancelled" });
            this.store.save(job);
          }
        }
        const s = job.sheets[0];
        const row = { sheet: n, at: new Date(t0).toISOString(), seconds: Math.round((Date.now() - t0) / 1000), tries: s.tries, powerCycles: (this.cycles ?? 0) - cycles, result: s.state, why: s.why ?? "" };
        this.stress.rows.push(row);
        this.stress.done = n;
        record(row);
      }
      return this.stress.rows;
    } finally {
      this.stress = null;
    }
  }

  view() {
    const S = this.store.state;
    return {
      printer: this.help?.text ?? this.conflict?.text ?? (this.h ? (this.current ? "Printing" : "Ready") : "Looking for the printer"),
      needsYou: !!(this.help || this.conflict),
      paused: S.paused,
      paper: S.paper,
      ribbon: S.ribbon,
      tray: this.cfg.tray,
      ribbonFull: this.cfg.ribbon,
      offline: !!this.offline,
      current: this.current,
      waiting: this.store.open().length,
      printed: this.printed,
      button: !!this.button,
      plug: !!this.plug,
      stress: this.stress && { count: this.stress.count, done: this.stress.done, rows: this.stress.rows },
      check: [...this.store.jobs.values()].filter((j) => j.outcome === "failed" && j.kind === "order" && j.sheets.some((s) => s.state === "unclear")).slice(-10).map((j) => ({ id: j.id, short: short(j.id), text: j.error })),
      log: this.lines,
      pid: process.pid,
      connected: !!this.h,
      conflict: !!this.conflict,
      busy: !!this.busy && this.busy !== "checking",
      jobs: this.store.open().map((j) => ({ id: j.id, short: short(j.id), kind: j.kind, sheets: j.sheets.length, printed: j.sheets.filter((s) => s.state === "printed").length, now: this.workingOn === j.id })),
      pace: S.pace ?? PACES[0],
      speed: this.speed ? { running: true, ...this.speed } : S.speed,
      times: [...this.store.jobs.values()].flatMap((j) => j.sheets.filter((s) => s.at?.out).map((s) => ({ order: short(j.id), out: s.at.out, steps: timesOf(j, s) }))).sort((a, b) => b.out - a.out).slice(0, 8),
    };
  }
}

/** Where a sheet's time went, in seconds: [["in line", 4], ["download", 3], …]. */
export function timesOf(job, s) {
  const a = s.at ?? {};
  const steps = [["in line", job.orderedAt, job.claimedAt], ["download", job.claimedAt, a.downloaded], ["wait for the printer", a.downloaded, a.sending], ["sending", a.sending, a.sent], ["getting ready", a.sent, a.colour], ["colours", a.colour, a.cut], ["cutting", a.cut, a.out]];
  return steps.filter(([, from, to]) => from && to && to >= from).map(([what, from, to]) => [what, Math.round((to - from) / 100) / 10]);
}
