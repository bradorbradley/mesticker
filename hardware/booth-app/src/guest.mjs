/** The guests' window: our booth page, full screen, and nothing else. */
import { BrowserWindow, session } from "electron";
import { join } from "node:path";

/** The start page's own address only: not the rest of the site, and never another site. */
export function allowed(url, start) {
  try {
    const a = new URL(url), b = new URL(start);
    return a.origin === b.origin && a.pathname.replace(/\/$/, "") === b.pathname.replace(/\/$/, "");
  } catch {
    return false;
  }
}

/** Keys a guest may use: typing (their name and email), nothing that leaves or changes the page. */
export function blockedKey({ key, control, alt, meta }) {
  if (/^F\d+$/.test(key) || /^Browser|^Launch|^(ContextMenu|PrintScreen|Meta)$/.test(key)) return true;
  if (control && alt && key.length === 1) return false; // AltGr, how many keyboards type @
  if (meta || alt) return true;
  return control && !["a", "c", "v", "x", "z", "Control", "Shift"].includes(key.length === 1 ? key.toLowerCase() : key);
}

export function openGuest({ start, kiosk, onHold, log }) {
  const origin = new URL(start).origin;
  const ses = session.fromPartition("persist:booth");
  const ours = (url) => {
    try {
      return new URL(url).origin === origin;
    } catch {
      return false;
    }
  };
  // the camera and full screen, for our site only. No microphone, no location, no USB, no downloads
  ses.setPermissionRequestHandler((wc, what, done, d) => {
    const from = d.securityOrigin || d.requestingUrl || wc?.getURL();
    done(ours(from) && d.isMainFrame !== false && ((what === "media" && d.mediaTypes?.length > 0 && d.mediaTypes.every((t) => t === "video")) || what === "fullscreen"));
  });
  ses.setPermissionCheckHandler((_wc, what, from, d) => ours(from) && ((what === "media" && d.mediaType === "video") || what === "fullscreen"));
  ses.setDevicePermissionHandler(() => false);
  ses.removeAllListeners("will-download");
  ses.on("will-download", (e) => e.preventDefault());

  const win = new BrowserWindow({
    width: 1280, height: 800, kiosk, frame: !kiosk, show: true, backgroundColor: "#ff2e7e", autoHideMenuBar: true,
    webPreferences: { preload: join(import.meta.dirname, "guest-preload.cjs"), session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, devTools: !kiosk, autoplayPolicy: "no-user-gesture-required", backgroundThrottling: false, spellcheck: false },
  });
  if (kiosk) win.setAlwaysOnTop(true, "screen-saver");
  const wc = win.webContents;
  let closing = false, retry = null, stuck = null;
  const go = () => {
    clearTimeout(retry);
    if (!win.isDestroyed()) win.loadURL(start).catch(() => {}); // did-fail-load handles it
  };
  const home = (why) => {
    log(`booth screen: ${why}, back to the start`);
    clearTimeout(retry);
    retry = setTimeout(go, 300);
  };

  win.on("close", (e) => !closing && e.preventDefault());
  win.on("closed", () => (clearTimeout(retry), clearTimeout(stuck)));
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  wc.on("will-navigate", (e) => !allowed(e.url, start) && e.preventDefault());
  wc.on("will-redirect", (e) => e.isMainFrame && !allowed(e.url, start) && (e.preventDefault(), home("a redirect somewhere else")));
  wc.on("did-navigate-in-page", (_e, url, main) => main && !allowed(url, start) && home("another page"));
  wc.on("will-attach-webview", (e) => e.preventDefault());
  wc.on("before-input-event", (e, i) => i.type === "keyDown" && blockedKey(i) && e.preventDefault());
  wc.on("context-menu", (e) => e.preventDefault());
  wc.on("did-finish-load", () => {
    wc.setZoomFactor(1);
    wc.setVisualZoomLevelLimits(1, 1).catch(() => {});
  });

  // no internet, the site is down, a crash, a freeze: say "back in a minute" and keep trying
  const offline = () => {
    win.loadFile(join(import.meta.dirname, "..", "ui", "offline.html")).catch(() => {});
    clearTimeout(retry);
    retry = setTimeout(go, 8000);
  };
  wc.on("did-fail-load", (_e, code, text, url, main) => {
    if (!main || code === -3 || closing) return; // -3: we stopped it ourselves
    log(`booth screen: ${text || code}`);
    offline();
  });
  wc.on("did-navigate", (_e, _url, status) => status >= 500 && offline());
  wc.on("render-process-gone", (_e, d) => !closing && home(`crashed (${d.reason})`));
  win.on("unresponsive", () => {
    clearTimeout(stuck);
    stuck = setTimeout(() => wc.forcefullyCrashRenderer(), 15_000); // render-process-gone brings it back
  });
  win.on("responsive", () => clearTimeout(stuck));
  wc.ipc.on("owner-please", () => onHold());
  go();

  return {
    win,
    reload: go,
    staffPanel: () => wc.executeJavaScript('dispatchEvent(new Event("mesticker-staff"))').catch(() => {}),
    close: () => {
      closing = true;
      win.destroy();
    },
  };
}
