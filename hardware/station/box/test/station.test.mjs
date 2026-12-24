// The whole station against a pretend printer. Run: node --test hardware/station/box/test/
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { rig, sleep, until } from "./fake.mjs";

const done = (x, id) => until(`${id} done`, () => x.site.orders.get(id).status === "done");
const failed = (x, id) => until(`${id} failed`, () => x.site.orders.get(id).status === "failed");
const scenes = [];
const scene = (name, opts, fn) => scenes.push([name, opts, fn]);
const run = ([name, opts, fn]) =>
  test(name, { timeout: 25_000 }, async () => {
    const x = rig(opts);
    try {
      await fn(x);
    } catch (e) {
      e.message += `\n--- station log\n${x.station?.lines.join("\n")}`;
      throw e;
    } finally {
      await x.end();
    }
  });
/** Never pressed the button of a printer that was on and idle. */
const noBlindPress = (x) => assert.ok(!(x.printer.pressLog ?? []).some((p) => p.idle), JSON.stringify(x.printer.pressLog));

scene("prints orders one at a time, once each, and counts the paper", {}, async (x) => {
  x.site.add("a", 1);
  x.site.add("b", 3);
  x.boot();
  await done(x, "a");
  await done(x, "b");
  assert.equal(x.printer.out, 4);
  assert.equal(x.station.store.state.paper, 14);
  assert.equal(x.station.store.state.ribbon, 32);
  assert.equal(x.printer.presses, 0);
});

scene("hang in decoding: cancelled, no paper lost, printed once", {}, async (x) => {
  x.printer.faults.hangAt = 3016;
  x.site.add("a");
  x.boot();
  await done(x, "a");
  assert.equal(x.printer.out, 1);
  assert.equal(x.printer.presses, 0, "cancelling was enough");
});

scene("hang that survives the cancel: button off, button on, printed once", {}, async (x) => {
  Object.assign(x.printer.faults, { hangAt: 3016, sticky: true });
  x.site.add("a");
  x.boot();
  await done(x, "a");
  assert.equal(x.printer.out, 1);
  assert.deepEqual(x.printer.pressLog.map((p) => [p.hold, p.wasOn]), [[3, true], [0, false]]);
  noBlindPress(x);
});

scene("a missed press is noticed over USB and pressed again", {}, async (x) => {
  Object.assign(x.printer.faults, { hangAt: 3016, sticky: true, missPresses: 1 });
  x.site.add("a");
  x.boot();
  await done(x, "a");
  assert.equal(x.printer.presses, 3);
  assert.equal(x.printer.out, 1);
  noBlindPress(x);
});

scene("the press that should switch it on is missed: pressed again, not left off", {}, async (x) => {
  Object.assign(x.printer.faults, { hangAt: 3016, sticky: true });
  x.site.add("a");
  const real = x.printer.setPower.bind(x.printer);
  x.printer.setPower = (on) => {
    real(on);
    if (!on && !x.once) x.once = x.printer.faults.missPresses = 1;
  };
  x.boot();
  await done(x, "a");
  assert.equal(x.printer.presses, 3);
  assert.ok(x.printer.power);
});

scene("wrong way round: the printer is already off when it's time to press off, so it's only pressed on", {}, async (x) => {
  Object.assign(x.printer.faults, { hangAt: 3016, sticky: true });
  x.site.add("a");
  x.boot();
  // someone switches the hung printer off by hand just before the robot would
  await until("ghost", () => x.printer.ghost);
  x.printer.setPower(false);
  await done(x, "a");
  assert.deepEqual(x.printer.pressLog.map((p) => p.wasOn), [false], "one press, and it was off");
  assert.equal(x.printer.out, 1);
});

scene("the printer comes round by itself: the button is left alone", {}, async (x) => {
  x.boot();
  await until("ready", () => x.station.h);
  x.printer.ghost = 3016;
  await until("stepping in", () => x.station.lines.some((l) => /reconnecting USB/.test(l)));
  x.printer.ghost = null;
  await sleep(300);
  assert.equal(x.printer.presses, 0);
  assert.equal(x.station.help, null);
});

scene("button robot out of range: owner told, nothing lost, printed when someone restarts it", {}, async (x) => {
  Object.assign(x.printer.faults, { hangAt: 3016, sticky: true });
  x.robot.reach = false;
  x.site.add("a");
  x.boot();
  await until("alert", () => x.site.alerts.some((a) => /robot.*battery is empty/.test(a)));
  await until("help", () => /Switch it off with its button/.test(x.station.help?.text));
  await until("booth told", () => x.site.reports.at(-1)?.pause);
  assert.equal(x.printer.out, 0);
  x.printer.setPower(false);
  x.printer.setPower(true);
  await done(x, "a");
  assert.equal(x.printer.out, 1);
  await until("booth cleared", () => x.site.reports.at(-1).pause === null);
});

scene("low battery in the robot is mentioned", {}, async (x) => {
  x.robot.battery = 9;
  x.printer.setPower(false);
  x.boot();
  await until("alert", () => x.site.alerts.some((a) => /9%/.test(a)));
  await until("on", () => x.printer.power);
});

scene("button does nothing to a hung printer: smart plug, then one press", { plug: true }, async (x) => {
  Object.assign(x.printer.faults, { hangAt: 3016, sticky: true, buttonIgnoredWhenHung: true });
  x.site.add("a");
  x.boot();
  await done(x, "a");
  assert.equal(x.socket.cycles, 1);
  assert.equal(x.printer.pressLog.at(-1).wasOn, false);
  assert.equal(x.printer.pressLog.filter((p) => !p.wasOn).length, 1);
  assert.equal(x.printer.out, 1);
});

scene("no button, no plug: asks for help and prints after", { button: false }, async (x) => {
  Object.assign(x.printer.faults, { hangAt: 3016, sticky: true });
  x.site.add("a");
  x.boot();
  await until("help", () => x.station.help?.key === "stuck");
  x.printer.ghost = null;
  await done(x, "a");
  assert.equal(x.printer.out, 1);
});

scene("restarts are limited: once per order, a few per hour", { cfg: { cyclesPerHour: 1 } }, async (x) => {
  Object.assign(x.printer.faults, { hangAt: 3016, sticky: true, always: true });
  x.site.add("a");
  x.boot();
  await until("help", () => x.station.help?.key === "stuck");
  await sleep(500);
  assert.equal(x.station.cycles, 1);
  assert.equal(x.printer.out, 0);
});

scene("aborted after the paper moved: not printed again, owner asked, reprint prints it", {}, async (x) => {
  x.printer.faults.abortAt = 3020;
  x.site.add("a", 2);
  x.boot();
  await failed(x, "a");
  assert.equal(x.printer.out, 1, "sheet 2 still printed");
  assert.match(x.site.orders.get("a").error, /sheet 1 of 2 may already be there/);
  assert.ok(x.site.alerts.some((a) => /Look in the tray/.test(a)));
  await until("reported", () => x.station.store.jobs.get("a").acked);
  await x.station.answer("a", "reprint");
  await done(x, "a");
  assert.equal(x.printer.out, 2, "only the missing sheet was printed again");
});

scene("unclear sheet, owner says it's there: done, nothing printed again", {}, async (x) => {
  x.printer.faults.abortAt = 3020;
  x.site.add("a");
  x.boot();
  await failed(x, "a");
  await x.station.answer("a", "printed");
  await done(x, "a");
  assert.equal(x.printer.out, 0);
});

scene("aborted before the paper moved: just printed again", {}, async (x) => {
  x.printer.faults.abortAt = 3016;
  x.site.add("a");
  x.boot();
  await done(x, "a");
  assert.equal(x.printer.out, 1);
});

scene("hang while printing colours: restarted, but the sheet is never repeated by itself", {}, async (x) => {
  Object.assign(x.printer.faults, { hangAt: 3019, sticky: true });
  x.site.add("a");
  x.boot();
  await failed(x, "a");
  await until("ready", () => x.printer.power && !x.printer.ghost && x.station.h);
  await sleep(150);
  assert.equal(x.printer.nextJob, 2, "one job only");
  assert.equal(x.printer.presses, 2);
});

scene("USB drops in the middle of sending: sent again, printed once", {}, async (x) => {
  x.printer.faults.dropAtChunk = 3;
  x.site.add("a");
  x.boot();
  await done(x, "a");
  assert.equal(x.printer.out, 1);
});

scene("USB drops while printing: finds the job again and doesn't repeat it", {}, async (x) => {
  x.printer.onStage = (s) => {
    if (s === 3019) {
      x.printer.unplug();
      setTimeout(() => (x.printer.cable = true), 40);
    }
  };
  x.site.add("a");
  x.boot();
  await done(x, "a");
  assert.equal(x.printer.out, 1);
  assert.equal(x.printer.nextJob, 2);
});

scene("cable out while printing: hands off the button until the sheet must be finished, then asks", {}, async (x) => {
  let cut = 0;
  x.printer.onStage = (s) => {
    if (s !== 3018) return;
    cut = Date.now();
    x.printer.unplug();
  };
  x.site.add("a");
  x.boot();
  const real = x.robot.press;
  let first = 0;
  x.robot.press = (h) => ((first ||= Date.now()), real(h));
  await failed(x, "a");
  assert.equal(x.printer.out, 1, "it did come out, we just couldn't see it");
  await until("owner asked to check the cable", () => x.station.help?.key === "gone");
  const sent = x.station.store.jobs.get("a").sheets[0].committedAt;
  assert.ok(cut && first - sent >= 500, `pressed ${first - sent} ms after sending`);
  assert.equal(x.printer.power, true, "two presses leave a printer with a loose cable as it was");
  assert.equal(x.printer.nextJob, 2);
});

scene("paper jam: the power is left alone, owner told, carries on when it's cleared", {}, async (x) => {
  Object.assign(x.printer.faults, { alertAt: 3017, alert: 5001 });
  x.site.add("a");
  x.boot();
  await until("alert", () => x.site.alerts.some((a) => /Paper jam/.test(a)));
  await sleep(500); // well past every "hung" limit
  assert.equal(x.printer.presses, 0);
  x.printer.alerts = [];
  await done(x, "a");
  assert.equal(x.printer.out, 1);
  assert.equal(x.printer.nextJob, 2);
});

scene("out of paper while idle: nothing claimed, power left alone", {}, async (x) => {
  x.printer.alerts = [5401];
  x.site.add("a");
  x.boot();
  await sleep(400);
  assert.equal(x.site.orders.get("a").status, "queued");
  assert.equal(x.printer.presses, 0);
  x.printer.alerts = [];
  await done(x, "a");
});

scene("crash while sending: printed once after the restart", {}, async (x) => {
  x.site.add("a");
  const w = x.printer.write.bind(x.printer);
  let n = 0;
  x.printer.write = (h, ep, b) => {
    if (ep === 4 && ++n === 3) x.kill();
    return w(h, ep, b);
  };
  x.boot();
  await until("dead", () => x.station.stopped);
  await sleep(30);
  assert.equal(x.printer.out, 0);
  x.boot();
  await done(x, "a");
  assert.equal(x.printer.out, 1);
});

for (const at of [3016, 3019, 3030, 9000])
  scene(`crash while the printer is at ${at}: the restart follows the same sheet, no second one`, {}, async (x) => {
    x.printer.onStage = (s) => s === at && !x.killed && ((x.killed = true), x.kill());
    x.site.add("a");
    x.boot();
    await until("dead", () => x.killed);
    await sleep(20);
    x.boot();
    await done(x, "a");
    assert.equal(x.printer.out, 1);
    assert.equal(x.printer.nextJob, 2);
  });

scene("crash, and the printer forgot the job: asks instead of printing again", {}, async (x) => {
  x.printer.faults.forgets = true;
  x.printer.onStage = (s) => s === 3030 && !x.killed && ((x.killed = true), x.kill());
  x.site.add("a");
  x.boot();
  await until("sheet out", () => x.printer.out === 1);
  await sleep(60);
  x.boot();
  await failed(x, "a");
  assert.equal(x.printer.out, 1);
  assert.equal(x.printer.nextJob, 2);
});

scene("no internet: what's here prints, and is reported later", {}, async (x) => {
  x.site.add("a");
  x.site.add("b");
  x.boot();
  await until("both here", () => x.station.store.jobs.size === 2 && [...x.station.store.jobs.values()].every((j) => j.sheets.every((s) => s.file)));
  x.site.online = false;
  await until("both printed", () => x.printer.out === 2);
  await until("closed", () => x.station.store.unreported().length > 0 && !x.station.store.open().length);
  assert.ok([...x.site.orders.values()].some((o) => o.status === "printing"));
  x.kill(); // and a restart meanwhile loses nothing
  x.boot();
  await sleep(100);
  x.site.online = true;
  await done(x, "a");
  await done(x, "b");
  assert.equal(x.printer.out, 2);
});

scene("offered the same order twice while printing: ignored; put back on purpose when done: printed again", {}, async (x) => {
  x.site.add("a");
  let again = false;
  x.printer.onStage = (s) => {
    if (s === 3018 && !again) again = x.site.orders.get("a").stale = true;
  };
  x.boot();
  await done(x, "a");
  await sleep(150);
  assert.equal(x.printer.out, 1);
  await until("acked", () => x.station.store.jobs.get("a").acked);
  x.site.orders.get("a").status = "queued"; // Reprint on the admin page
  await until("second", () => x.printer.out === 2);
  await done(x, "a");
});

scene("cancelled on the site before it starts: not printed", {}, async (x) => {
  x.printer.stageMs = 40;
  x.site.add("a");
  x.site.add("b");
  x.boot();
  await until("b here", () => x.station.store.jobs.get("b")?.sheets[0].file);
  x.site.orders.get("b").status = "failed";
  await done(x, "a");
  await until("dropped", () => x.station.store.jobs.get("b").outcome === "cancelled");
  assert.equal(x.printer.out, 1);
});

scene("supplies: warns at 5, stops at 0 without claiming, goes on after I reloaded", { tray: 6 }, async (x) => {
  for (let i = 0; i < 7; i++) x.site.add(`o${i}`);
  x.boot();
  await until("six", () => x.printer.out === 6, 12_000);
  assert.ok(x.site.alerts.some((a) => /Paper running low: 5 sheets/.test(a)));
  await until("asks", () => x.station.help?.key === "supplies");
  await sleep(150);
  assert.equal(x.site.orders.get("o6").status, "queued");
  x.station.reloaded("paper");
  await done(x, "o6");
  assert.equal(x.printer.out, 7);
});

scene("a sheet that fails the checks is never printed", {}, async (x) => {
  x.site.badSheet = true;
  x.site.add("a");
  x.boot();
  await failed(x, "a");
  assert.match(x.site.orders.get("a").error, /sticker 3 is blank/);
  assert.equal(x.printer.nextJob, 1);
});

scene("the old print page is open: claims nothing until it's gone", {}, async (x) => {
  x.site.other = { agent: "Mozilla/5.0 Chrome", connected: true, secondsAgo: 5, nextBeat: 0 };
  x.site.add("a");
  x.boot();
  await until("says so", () => x.site.alerts.some((a) => /old print page/i.test(a)));
  await sleep(200);
  assert.equal(x.site.claims, 0);
  x.site.other.secondsAgo = 1000;
  await done(x, "a");
});

scene("another program holds the printer: says so, never touches the power", {}, async (x) => {
  x.printer.held = true;
  x.site.add("a");
  x.boot();
  await until("says so", () => x.station.help?.key === "held");
  await sleep(300);
  assert.equal(x.printer.presses, 0);
  assert.equal(x.site.claims, 0);
  x.printer.held = false;
  await done(x, "a");
});

scene("test-button: off, on, ready, with times; learns a printer that stays visible on USB when off", {}, async (x) => {
  x.printer.usbPowered = true;
  x.boot();
  await until("ready", () => x.station.h && !x.station.busy);
  const r = await x.station.testButton();
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(x.station.store.state.offLooks, "mute");
  x.printer.pressLog = [];
  // and now a real stuck printer on such a setup
  x.printer.ghost = 3016;
  await until("restarted", () => x.printer.presses >= 4 && x.printer.power && !x.printer.ghost);
  noBlindPress(x);
});

scene("test-button: finger misses", {}, async (x) => {
  x.printer.faults.missPresses = 1;
  x.boot();
  await until("ready", () => x.station.h && !x.station.busy);
  const r = await x.station.testButton();
  assert.equal(r.ok, false);
  assert.match(r.steps.at(-1).text, /still on/);
  assert.ok(x.printer.power);
});

scene("test-plug: power cut, stays off, button brings it back", { plug: true }, async (x) => {
  x.boot();
  await until("ready", () => x.station.h && !x.station.busy);
  const r = await x.station.testPlug();
  assert.ok(r.ok, JSON.stringify(r));
  assert.ok(r.steps.some((s) => /stayed off/.test(s.text)));
});

scene("paper test: prints the count, one line per sheet, and blocks orders meanwhile", {}, async (x) => {
  x.boot();
  await until("ready", () => x.station.h);
  x.printer.faults.hangAt = 3016;
  const rows = [];
  await x.station.stressTest(4, (r) => rows.push(r));
  assert.equal(x.printer.out, 4);
  assert.deepEqual(rows.map((r) => r.result), Array(4).fill("printed"));
  assert.equal(rows[0].tries, 2);
  assert.deepEqual(x.site.finishes, []);
});

scene("speed test: tries every speed, no paper, and only its safe step can be saved", {}, async (x) => {
  const s = x.boot();
  await until("ready", () => s.h);
  assert.throws(() => s.savePace(30), /speed test first/);
  const r = await s.speedTest(1);
  assert.deepEqual(r.rows.map((w) => [w.pace, w.ok]), [[120, true], [60, true], [30, true], [10, true], [0, true]]);
  assert.equal(r.suggest, 10, "one step slower than the fastest clean one");
  assert.equal(x.printer.out, 0);
  assert.equal(s.store.state.paper, 18);
  assert.equal(x.printer.job, null, "nothing left in the printer");
  assert.equal(s.store.state.pace, null, "changes nothing by itself");
  assert.throws(() => s.savePace(0), /Too fast/);
  s.savePace(10);
  x.site.add("a");
  await done(x, "a");
  assert.equal(x.printer.paces.at(-1), 10);
  assert.equal(x.printer.out, 1);
});

scene("speed test: stops at the first refusal and stays above it", {}, async (x) => {
  const s = x.boot();
  await until("ready", () => s.h);
  x.printer.faults.tooFast = 25;
  const r = await s.speedTest(1);
  assert.deepEqual(r.rows.map((w) => w.pace), [120, 60, 30, 10], "0 ms is never tried");
  assert.match(r.problem, /refused/);
  assert.equal(r.fastest, 30);
  assert.equal(r.suggest, 60);
  assert.equal(x.printer.out, 0);
  x.printer.faults.tooFast = 0; // (orders in this simulation go at 1 ms)
  x.site.add("a");
  await done(x, "a");
});

scene("speed test: a printer that hangs is rescued, and nothing is saved", {}, async (x) => {
  const s = x.boot();
  await until("ready", () => s.h);
  Object.assign(x.printer.faults, { tooFast: 100, tooFastHangs: true, sticky: true });
  const r = await s.speedTest(1);
  assert.equal(r.suggest, 120);
  assert.match(r.problem, /refused.*didn't go back to idle/);
  assert.equal(x.printer.presses, 2, "off and on");
  assert.equal(x.printer.out, 0);
});

scene("speed test: works with the tray out, and not while orders wait", {}, async (x) => {
  x.printer.alerts = [5402];
  const s = x.boot();
  await until("asks for the tray", () => s.help);
  x.site.add("a");
  const r = await s.speedTest(1);
  assert.equal(r.problem, null);
  x.printer.alerts = [];
  await done(x, "a");
  s.pause(true);
  x.site.add("b");
  s.store.accept({ id: "local", sheets: 1 });
  await assert.rejects(s.speedTest(1), /Orders are waiting/);
});

scene("a faster speed that gives trouble: the retry goes at the normal one, and so does everything after", {}, async (x) => {
  const s = x.boot();
  s.store.state.speed = { suggest: 10 };
  s.savePace(10);
  x.printer.faults.tooFast = 0; // the fake's normal pace is 1 ms, so refuse exactly 10
  const write = x.printer.write.bind(x.printer);
  x.printer.write = (h, ep, b) => (ep === 4 && h.printer.chunkDelayMs === 10 ? void h.data.push("ER busy") : write(h, ep, b));
  x.site.add("a");
  await done(x, "a");
  assert.equal(x.printer.out, 1);
  assert.equal(s.store.state.pace, null);
  assert.equal(x.site.orders.get("a").status, "done");
});

scene("says where the time of a sheet went", {}, async (x) => {
  x.site.add("a");
  const s = x.boot();
  await done(x, "a");
  assert.deepEqual(s.view().times[0].steps.map(([w]) => w), ["download", "wait for the printer", "sending", "getting ready", "colours", "cutting"]);
  assert.ok(s.lines.some((l) => /times: download/.test(l)));
});

scene("skip: a waiting order goes, one in the printer doesn't", {}, async (x) => {
  x.printer.stageMs = 60;
  x.site.add("a");
  x.site.add("b");
  const s = x.boot();
  await until("a is printing and b is here", () => s.current?.id === "a" && s.store.jobs.has("b"));
  assert.throws(() => s.skip("a"), /in the printer/);
  s.skip("b");
  await failed(x, "b");
  assert.equal(x.site.orders.get("b").error, "skipped by the owner");
  await done(x, "a");
  assert.equal(x.printer.out, 1);
});

scene("restart on request: off and on when idle, refused with a sheet in it", {}, async (x) => {
  const s = x.boot();
  await until("ready", () => s.h);
  const r = await s.restartPrinter();
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(x.printer.presses, 2);
  x.printer.stageMs = 60;
  x.site.add("a");
  await until("printing", () => s.current?.id === "a");
  await assert.rejects(s.restartPrinter(), /busy/);
  await done(x, "a");
  assert.equal(x.printer.presses, 2);
});

scene("a second computer with the same key claims nothing while the first is alive", {}, async (x) => {
  x.site.other = { agent: "mesticker-station/1 othercomputer", connected: true, secondsAgo: 5 };
  x.site.add("a");
  const s = x.boot();
  await until("noticed", () => s.conflict);
  assert.match(s.conflict.text, /Another computer/);
  await sleep(100);
  assert.equal(x.site.claims, 0);
  x.site.other = { agent: `mesticker-station/1 ${s.store.state.id}`, connected: true, secondsAgo: 5 };
  await done(x, "a");
});

scene("disk full: nothing prints without its note on disk", {}, async (x) => {
  x.site.add("a");
  x.boot();
  const save = x.station.store.save.bind(x.station.store);
  x.station.store.save = (job) => {
    if (job.sheets.some((s) => s.state === "committed")) throw new Error("ENOSPC: no space left on device");
    save(job);
  };
  await sleep(500);
  assert.equal(x.printer.out, 0);
});

// side by side: most of the time is waiting
describe("print station", { concurrency: 8 }, () => scenes.forEach(run));
