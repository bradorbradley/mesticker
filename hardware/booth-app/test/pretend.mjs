/** A pretend printer and robot for the station process (tests and `npm start` only; not in the installed app). */
import { FakePrinter, T } from "../../station/box/test/fake.mjs";

export function pretend() {
  const printer = new FakePrinter();
  printer.stageMs = Number(process.env.PRETEND_STAGE_MS) || 40;
  if (process.env.PRETEND_TOO_FAST) printer.faults.tooFast = Number(process.env.PRETEND_TOO_FAST);
  const robot = { press: async (hold) => (printer.pressButton(hold), { ok: true, battery: 88 }) };
  return {
    usb: printer.usb,
    makeRobot: (c) => (c?.type === "switchbot" ? robot : null),
    cfg: { t: { ...T, relink: 3000, normalPrint: 20_000, idleWait: 1000, claimBusy: 100, claimIdle: 200, report: 1000, poll: 50, jobPoll: 20 }, limits: { upload: 5000, default: 5000 } },
  };
}
