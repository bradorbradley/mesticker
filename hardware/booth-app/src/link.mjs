/** How the app talks to its keeper: one JSON line there, one back, over a named pipe on this computer only. */
import { createHash } from "node:crypto";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function pipeFor(dir) {
  const id = createHash("sha256").update(dir).digest("hex").slice(0, 16);
  return process.platform === "win32" ? `\\\\.\\pipe\\mesticker-booth-${id}` : join(tmpdir(), `mesticker-booth-${id}.sock`);
}

export function ask(pipe, message, timeout = 4000) {
  return new Promise((res, rej) => {
    const s = connect(pipe);
    let text = "";
    const fail = (e) => (s.destroy(), rej(e));
    s.setTimeout(timeout, () => fail(new Error("the keeper didn't answer")));
    s.once("error", fail);
    s.on("data", (d) => (text += d));
    s.once("end", () => {
      try {
        const d = JSON.parse(text);
        return d.error ? rej(new Error(d.error)) : res(d);
      } catch {
        rej(new Error("the keeper hung up"));
      }
    });
    s.once("connect", () => s.write(`${JSON.stringify(message)}\n`));
  });
}
