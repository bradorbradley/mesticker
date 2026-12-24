/**
 * The button robot's helper (hardware/station/box/switchbot.py) needs Python and Bluetooth packages.
 * This puts a private copy of both in vendor/button, so the laptop needs no Python of its own.
 * Every file is pinned by hash in button.lock.json: python.org's embeddable Python plus wheels from PyPI.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = join(import.meta.dirname, "..", "vendor", "button");
const lock = readFileSync(join(import.meta.dirname, "button.lock.json"), "utf8");
const stamp = join(out, "lock.sha256"), want = createHash("sha256").update(lock.replace(/\r/g, "")).digest("hex");
if (existsSync(stamp) && readFileSync(stamp, "utf8") === want) {
  console.log("vendor/button is up to date");
  process.exit(0);
}
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "site-packages"), { recursive: true });
for (const { url, sha256, to } of JSON.parse(lock)) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const file = Buffer.from(await res.arrayBuffer());
  if (createHash("sha256").update(file).digest("hex") !== sha256) throw new Error(`${url} isn't the file we pinned`);
  const zip = join(out, "part.zip");
  writeFileSync(zip, file);
  // Windows' own tar opens zips; Linux and Mac have unzip
  if (process.platform === "win32") execFileSync(join(process.env.SystemRoot, "System32", "tar.exe"), ["-xf", zip, "-C", join(out, to)]);
  else execFileSync("unzip", ["-qo", zip, "-d", join(out, to)]);
  rmSync(zip);
  console.log("ok", url.split("/").pop());
}
writeFileSync(join(out, "python313._pth"), "python313.zip\r\n.\r\nsite-packages\r\n");
writeFileSync(stamp, want);
