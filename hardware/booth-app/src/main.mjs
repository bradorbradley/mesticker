/**
 * MeSticker Booth: the guests' screen, the owner's PIN and controls. Printing runs in the background keeper
 * (keeper.mjs), so nothing here can stop a sheet.
 */
import { app, BrowserWindow, ipcMain, Menu, powerSaveBlocker, safeStorage } from "electron";
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { openGuest } from "./guest.mjs";
import { ask, pipeFor } from "./link.mjs";
import { Owner } from "./owner.mjs";
import { Settings } from "./settings.mjs";

const HERE = import.meta.dirname, ROOT = join(HERE, "..");
const NAME = "MeSticker Booth";
// the switches for tests and `npm start` from the repo do nothing in the installed app
const dev = app.isPackaged ? {} : process.env;
const BASE = (dev.BOOTH_APP_SITE || "https://mesticker.fun").replace(/\/$/, "");
const KIOSK = !dev.BOOTH_APP_WINDOWED;
const IDLE = Number(dev.BOOTH_APP_IDLE) || 120_000; // the owner's window locks itself
if (dev.BOOTH_APP_DATA) app.setPath("userData", dev.BOOTH_APP_DATA);
app.setName(NAME);
app.setAppUserModelId("fun.mesticker.booth");
app.commandLine.appendSwitch("disable-pinch");
app.commandLine.appendSwitch("overscroll-history-navigation", "0");
if (dev.BOOTH_APP_FAKE_CAMERA) for (const s of ["use-fake-device-for-media-stream"]) app.commandLine.appendSwitch(s);

const DIR = app.getPath("userData");
const STOP = process.argv.includes("--stop-all");
const log = (line) => {
  try {
    mkdirSync(DIR, { recursive: true });
    const f = join(DIR, "app.log");
    (existsSync(f) && statSync(f).size > 1_000_000 ? writeFileSync : appendFileSync)(f, `${new Date().toISOString()} ${line}\n`);
  } catch {}
};

let settings, owner, guest = null, ownerWin = null, unlocked = false, touched = 0, busy = 0, leaving = false;

const vault = {
  seal: (text) => {
    if (!safeStorage.isEncryptionAvailable()) throw new Error("Windows can't protect the key right now. Log out, log in and try again");
    return safeStorage.encryptString(text).toString("base64");
  },
  open: (text) => safeStorage.decryptString(Buffer.from(text, "base64")),
};

// ---------------------------------------------------------------- the keeper

function startKeeper() {
  const child = spawn(process.execPath, [join(HERE, "keeper.mjs"), "keep"], { detached: true, windowsHide: true, stdio: ["pipe", "ignore", "ignore"], env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
  child.on("error", (e) => log(`keeper: ${e.message}`));
  child.stdin.on("error", () => {});
  // the key goes over this private pipe, never on a command line or in a log
  child.stdin.end(JSON.stringify({
    dir: DIR, version: app.getVersion(), token: settings.token(), env: owner.env(),
    app: { cmd: process.execPath, args: app.isPackaged ? [] : [ROOT], cwd: ROOT },
    ...(dev.BOOTH_APP_PRETEND ? { pretend: dev.BOOTH_APP_PRETEND } : {}),
    ...(dev.BOOTH_APP_SPEEDS ? { speeds: JSON.parse(dev.BOOTH_APP_SPEEDS) } : {}),
  }));
  child.unref();
}
let missed = 0, beating = false;
async function beat() {
  if (leaving || beating) return;
  beating = true;
  try {
    const k = await owner.keeper({ do: "beat", pid: process.pid });
    missed = 0;
    // an update replaced the app under a running keeper: let it finish its sheet and start the new one
    if (k.version !== app.getVersion() && !k.stopping) await owner.keeper({ do: "stop" });
  } catch (e) {
    // gone (or never started): start it. Anything else, wait a little first
    if (e.code === "ENOENT" || e.code === "ECONNREFUSED" || ++missed >= 3) {
      missed = 0;
      startKeeper();
    }
  } finally {
    beating = false;
  }
}

async function leave(how) {
  leaving = true;
  await owner.keeper(how).catch(() => {});
  guest?.close();
  app.exit(0);
}

/** For the installer: before an update or removal. A sheet in the printer gets a few seconds, its notes are on disk. */
async function stopAll() {
  const gone = () => ask(pipeFor(DIR), { do: "hello" }, 1000).then(() => false, (e) => e.code === "ENOENT" || e.code === "ECONNREFUSED");
  await owner.keeper({ do: "stop" }).catch(() => {});
  for (let i = 0; i < 40; i++) {
    if (await gone()) return;
    if (i === 30) await owner.keeper({ do: "stop", now: true }).catch(() => {});
    await new Promise((r) => setTimeout(r, 500));
  }
}

// ---------------------------------------------------------------- windows

const startUrl = () => `${BASE}${settings.d.booth}?kiosk=1&app=1`;
function showGuest() {
  if (guest && !guest.win.isDestroyed()) return;
  guest = openGuest({ start: startUrl(), kiosk: KIOSK, onHold: showOwner, log });
}

const OWNER_PAGE = join(ROOT, "ui", "owner.html");
function showOwner() {
  if (ownerWin && !ownerWin.isDestroyed()) return void ownerWin.focus();
  unlocked = false;
  touched = Date.now();
  ownerWin = new BrowserWindow({
    width: 960, height: 760, center: true, frame: false, resizable: false, minimizable: false, backgroundColor: "#fff1f6",
    webPreferences: { preload: join(HERE, "owner-preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: !app.isPackaged, partition: "owner" },
  });
  if (KIOSK) ownerWin.setAlwaysOnTop(true, "screen-saver", 1);
  const wc = ownerWin.webContents;
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  wc.on("will-navigate", (e) => e.preventDefault());
  wc.session.setPermissionRequestHandler((_w, _p, done) => done(false));
  ownerWin.on("closed", () => {
    unlocked = false;
    ownerWin = null;
    // setup closed halfway: there's no booth to go back to yet
    if (!leaving && !guest) leave({ do: "closing" });
  });
  ownerWin.loadFile(OWNER_PAGE);
}
const hideOwner = () => ownerWin?.close();

setInterval(() => {
  if (!ownerWin || busy) return;
  const idle = Date.now() - touched;
  if (!guest) {
    if (unlocked && settings.hasPin() && idle > IDLE * 5) unlocked = false; // setup, left alone
  } else if (idle > (unlocked ? IDLE : IDLE / 4)) hideOwner();
}, 1000);

// ---------------------------------------------------------------- the owner's window asks

/** Long jobs keep the window open. */
const long = async (fn) => {
  busy++;
  try {
    return await fn();
  } finally {
    busy--;
    touched = Date.now();
  }
};
const open = {
  look: () => ({ pin: settings.hasPin(), unlocked, wait: settings.wait(), ready: settings.d.ready, hasKey: !!settings.secret("key"), version: app.getVersion() }),
  "first-pin": (pin) => {
    if (settings.hasPin()) throw new Error("There's a PIN already");
    settings.setPin(String(pin));
    unlocked = true;
  },
  unlock: (pin) => {
    unlocked = settings.try("pin", pin);
  },
  forgot: ({ key, pin } = {}) => {
    settings.try("key", String(key).trim());
    settings.setPin(String(pin));
    unlocked = true;
  },
  close: () => {
    if (guest) hideOwner();
    else leave({ do: "closing" });
  },
};
const locked = {
  state: async () => ({ ...(await owner.state()), kiosk: KIOSK }),
  touch: () => {},
  "save-key": (key) => owner.saveKey(String(key).trim()),
  "import-old": () => owner.importOld(),
  "take-over": () => long(() => owner.takeOver()),
  "find-robots": () => long(() => owner.findRobots()),
  "save-robot": (r) => owner.saveRobot(r ?? {}),
  "test-robot": () => long(() => owner.local("test-button", {}, 600_000)),
  "test-plug": () => long(() => owner.local("test-plug", {}, 600_000)),
  "restart-printer": () => long(() => owner.local("restart-printer", {}, 600_000)),
  "speed-test": () => long(() => owner.local("speed-test", {}, 1_200_000)),
  "speed-save": (pace) => owner.local("speed-save", { pace }),
  reload: ({ what, count } = {}) => owner.local("reload", { what, ...(count ? { count } : {}) }),
  pause: () => owner.local("pause", {}),
  resume: () => owner.local("resume", {}),
  retry: () => owner.local("retry", {}),
  answer: (a) => owner.local("answer", a),
  // paper is only ever used after the exact words
  print: ({ count, confirm } = {}) => owner.local("stress", { count, confirm }, 60_000),
  "print-stop": () => owner.local("stress-stop", {}),
  free: (on) => owner.setFree(on),
  reprint: (id) => owner.reprint(String(id)),
  skip: (id) => owner.skip(String(id)),
  booth: (path) => {
    owner.saveBooth(path);
    if (guest) {
      guest.close();
      guest = null;
      showGuest();
      ownerWin?.moveTop();
    }
  },
  "new-pin": (pin) => settings.setPin(String(pin)),
  staff: () => {
    guest?.staffPanel();
    hideOwner();
  },
  done: () => {
    if (!settings.secret("key")) throw new Error("Enter the station key first");
    settings.save({ ready: true });
    showGuest();
    hideOwner();
  },
  quit: () => leave({ do: "closing" }), // the desktop is back; printing goes on
};
ipcMain.handle("owner", async (e, name, arg) => {
  // only our own page, only in the owner's window, and past the PIN for everything that matters
  if (!ownerWin || e.senderFrame !== ownerWin.webContents.mainFrame || e.senderFrame.url !== pathToFileURL(OWNER_PAGE).href) return { error: "no" };
  const fn = Object.hasOwn(open, name) ? open[name] : unlocked && Object.hasOwn(locked, name) ? locked[name] : null;
  if (!fn) return { error: "locked", locked: true };
  if (name !== "state" && name !== "look") touched = Date.now();
  try {
    return { ok: (await fn(arg)) ?? null };
  } catch (err) {
    return { error: String(err?.message ?? err).slice(0, 400) };
  }
});

// ---------------------------------------------------------------- start

if (!app.requestSingleInstanceLock()) {
  // the running app got our arguments (below). The installer waits for everything to stop
  if (STOP) {
    for (let i = 0; i < 45; i++) {
      if (await ask(pipeFor(DIR), { do: "hello" }, 1000).then(() => false, (e) => e.code === "ENOENT" || e.code === "ECONNREFUSED")) break;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  app.exit(0);
} else {
  app.on("second-instance", async (_e, argv) => {
    if (argv.includes("--stop-all")) {
      leaving = true;
      await stopAll();
      return leave({ do: "closing" });
    }
    if (settings?.d.ready) showGuest();
    else showOwner();
  });
  app.on("window-all-closed", () => {}); // leave() decides
  app.on("web-contents-created", (_e, wc) => wc.on("will-attach-webview", (e) => e.preventDefault()));
  // (not awaited at the top of the file: Electron isn't ready before this file has finished)
  app.whenReady().then(begin).catch((e) => {
    log(`start: ${e.stack ?? e}`);
    app.exit(1); // the keeper, or the next log-on, tries again
  });
}

async function begin() {
  // no keychain in the test container; Windows always has one
  if (process.platform === "linux" && dev.BOOTH_APP_DATA) safeStorage.setUsePlainTextEncryption(true);
  settings = new Settings(join(DIR, "settings.json"), vault);
  const bundled = join(ROOT, "vendor", "button", "python.exe");
  owner = new Owner({ settings, base: BASE, dir: DIR, station: existsSync(join(ROOT, "station")) ? join(ROOT, "station") : join(ROOT, "..", "station"), python: process.platform === "win32" && existsSync(bundled) ? bundled : null });
  if (STOP) {
    leaving = true;
    await stopAll();
    app.exit(0);
  } else {
    Menu.setApplicationMenu(null);
    powerSaveBlocker.start("prevent-display-sleep");
    if (app.isPackaged && process.platform === "win32") app.setLoginItemSettings({ openAtLogin: true, name: NAME });
    await beat();
    setInterval(beat, 5000);
    if (settings.d.ready && settings.hasPin()) showGuest();
    else showOwner();
  }
}
