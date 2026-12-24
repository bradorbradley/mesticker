/** The site's print queue, as the station uses it. Same calls as the old print page. */
const AGENT = "mesticker-station/1";

export class Api {
  constructor({ base, key }) {
    this.base = base;
    this.key = key;
  }
  /** Which station on which disk: two computers with the same key must notice each other. */
  id = "";
  get headers() {
    return { authorization: `Bearer ${this.key}`, "content-type": "application/json", "user-agent": `${AGENT}${this.id && ` ${this.id}`}` };
  }
  async call(path, body, timeout = 20_000) {
    const res = await fetch(this.base + path, { method: body ? "POST" : "GET", headers: this.headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) throw Object.assign(new Error(data?.error ? String(data.error).slice(0, 200) : `the site answered ${res.status}`), { status: res.status });
    return data;
  }
  queue(body) {
    return this.call("/api/booth/queue", body);
  }
  claim(includeUnverified) {
    return this.queue({ action: "claim", includeUnverified }).then((d) => d.order ?? null);
  }
  check(id) {
    return this.queue({ action: "check", id }).then((d) => d.status);
  }
  progress(id, detail) {
    return this.queue({ action: "progress", id, stage: "printing", detail });
  }
  finish(id, outcome, error) {
    return this.queue({ action: outcome, id, ...(error ? { error } : {}) });
  }
  report(report) {
    return this.queue({ action: "report", report });
  }
  lastReport() {
    return this.call("/api/booth/queue?station=1").then((d) => d.station ?? null);
  }
  alert(title, message) {
    return this.queue({ action: "alert", title, message });
  }
  async sheet(id, i) {
    return this.unpack(await this.call(`/api/booth/print-job?id=${encodeURIComponent(id)}&sheet=${i}`, null, 90_000));
  }
  async testSheet() {
    return this.unpack(await this.call("/api/booth/print-job?calibration=1", null, 90_000));
  }
  unpack(d) {
    return { ok: d.ok === true, issues: d.issues ?? [], sheets: d.sheets ?? 1, jpeg: d.jpeg && Buffer.from(d.jpeg, "base64"), plt: d.plt && Buffer.from(d.plt, "base64") };
  }
}
/** Did this station (or an older version that didn't sign its name) write that report? */
export function isOurs(report, id = "") {
  const [name, who] = String(report?.agent ?? "").split(" ");
  return name.startsWith("mesticker-station/") && (!who || !id || who === id);
}
