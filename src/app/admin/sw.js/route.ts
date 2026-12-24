/**
 * The admin's service worker: shows alerts, nothing else. No fetch handler and no cache, and it's
 * allowed on /admin only, so it can never touch a guest's page.
 */
const SCRIPT = `
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let m = {};
  try { m = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(m.title || "MeSticker", { body: m.body || "", tag: m.tag || "mesticker", renotify: true, icon: "/booth/icon-192.png", data: { url: m.url || "/admin" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const to = new URL(e.notification.data?.url || "/admin", self.location.origin);
  const url = to.origin === self.location.origin && to.pathname === "/admin" ? to.href : self.location.origin + "/admin";
  e.waitUntil(self.clients.matchAll({ type: "window" }).then(async (all) => {
    const open = all.find((c) => new URL(c.url).pathname === "/admin");
    if (!open) return self.clients.openWindow(url);
    open.postMessage({ open: url });
    return open.focus();
  }));
});
`;

export function GET() {
  return new Response(SCRIPT, { headers: { "Content-Type": "text/javascript; charset=utf-8", "Service-Worker-Allowed": "/admin", "Cache-Control": "no-cache" } });
}
