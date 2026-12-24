/** The print station itself, unchanged (hardware/station/box), as its own process. Its settings arrive over IPC. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// packed: next to src/. In the repo: hardware/station
const box = [join(import.meta.dirname, "..", "station", "box"), join(import.meta.dirname, "..", "..", "station", "box")].find((d) => existsSync(join(d, "main.mjs")));
const load = (name) => import(pathToFileURL(join(box, name)).href);

process.once("message", async ({ env, token, pretend }) => {
  const [{ run }, { configFrom }] = await Promise.all([load("main.mjs"), load("config.mjs")]);
  // only tests and `npm start` from the repo ever send `pretend`; the installed app has no such file
  const extra = pretend ? await import(pathToFileURL(pretend).href).then((m) => m.pretend()) : {};
  const { cfg: tweak, ...parts } = extra;
  // free and cash orders print only when the site says they're allowed, whatever an old settings file says
  const cfg = { ...configFrom({ ...env, INCLUDE_UNVERIFIED: "0" }), ...tweak };
  // our keeper died: finish the sheet, then make room for the next keeper's station
  process.on("disconnect", () => {
    const stop = () => fetch(`http://127.0.0.1:${cfg.port}/quit`, { method: "POST", headers: { "x-station": token } }).then((r) => r.ok || setTimeout(stop, 2000), () => setTimeout(stop, 2000));
    stop();
  });
  await run(cfg, { token, ...parts });
});
