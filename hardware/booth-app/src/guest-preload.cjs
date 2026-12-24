/**
 * The only thing the app adds to the booth page: hold the top left corner (the MeSticker logo) for 3 seconds and
 * the app asks for the owner's PIN. The page itself gets nothing: no functions, no settings, no key.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a sandboxed preload can't use import
const { ipcRenderer } = require("electron");
let hold;
const drop = () => clearTimeout(hold);
addEventListener("pointerdown", (e) => {
  drop();
  if (e.clientX < 170 && e.clientY < 90) hold = setTimeout(() => ipcRenderer.send("owner-please"), 3000);
}, true);
for (const t of ["pointerup", "pointercancel", "blur"]) addEventListener(t, drop, true);
addEventListener("pointermove", (e) => (e.clientX > 220 || e.clientY > 130) && drop(), true);
