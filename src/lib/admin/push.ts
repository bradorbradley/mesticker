import { LEGAL } from "@/lib/legal";
import { alertTab, cleanSettings, decide, kindOf, problemKey, type AlertKind, type AlertSettings, type Sent } from "./alert-rules";
import { getDoc, putDoc } from "./docs";
import { pushKeys, sendPush, type PushMessage, type Subscription } from "./web-push";

/**
 * Alerts on the owner's phone. Everything here is extra: email keeps going out as before, and a
 * failure in here is logged and never reaches whoever called it.
 */

export interface Phone extends Subscription { name: string; at: string }

const secret = () => process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || process.env.MCP_SECRET || "";
export const publicKey = () => (secret() ? pushKeys(secret()).publicKey : null);

export const loadPhones = async () => (await getDoc<Phone[]>("phones")) ?? [];
export const loadSettings = async (): Promise<AlertSettings> => cleanSettings(await getDoc("alerts"));
export const saveSettings = async (x: unknown) => {
  const s = cleanSettings(x);
  await putDoc("alerts", s);
  return s;
};
export async function addPhone(sub: Subscription, name: string) {
  const rest = (await loadPhones()).filter((p) => p.endpoint !== sub.endpoint);
  await putDoc("phones", [...rest, { ...sub, name: name.slice(0, 40), at: new Date().toISOString() }].slice(-10));
}
export async function removePhone(endpoint: string) {
  await putDoc("phones", (await loadPhones()).filter((p) => p.endpoint !== endpoint));
}

async function deliver(phones: Phone[], msg: PushMessage): Promise<number> {
  const keys = pushKeys(secret());
  const got = await Promise.all(phones.map((p) => sendPush(p, msg, keys, `mailto:${LEGAL.email}`)));
  // read again before dropping dead ones, in case a phone was added meanwhile
  const gone = new Set(phones.filter((_, i) => got[i] === "gone").map((p) => p.endpoint));
  if (gone.size) await putDoc("phones", (await loadPhones()).filter((p) => !gone.has(p.endpoint)));
  return got.filter((r) => r === "ok").length;
}

/** "Send me a test": only this phone, whatever the settings say. */
export async function sendTest(endpoint: string): Promise<boolean> {
  const phone = (await loadPhones()).find((p) => p.endpoint === endpoint);
  return !!phone && (await deliver([phone], { title: "It works", body: "This is how MeSticker will reach you.", tag: "test", url: "/admin" })) > 0;
}

/** Tell the owner's phone, unless it's turned off, quiet hours, or they just heard about it. Never throws. */
export async function alertPhone(a: { kind: AlertKind; title: string; body: string; about?: string }): Promise<void> {
  try {
    if (!secret()) return;
    const phones = await loadPhones();
    if (!phones.length) return;
    const key = problemKey(a.kind, a.about ?? `${a.title} ${a.body}`);
    const [settings, sent] = await Promise.all([loadSettings(), getDoc<Sent>("sent")]);
    const d = decide(a.kind, key, settings, sent ?? {}, Date.now());
    if (!d.send) return;
    await putDoc("sent", d.sent);
    // nobody got it: don't count it as told
    if (!(await deliver(phones, { title: a.title, body: a.body.slice(0, 240), tag: key, url: `/admin?tab=${alertTab(a.kind)}` }))) await putDoc("sent", sent ?? {});
  } catch (e) {
    console.error("[owner-push]", e instanceof Error ? e.message : e);
  }
}

/** The owner emails (src/lib/owner-alert.ts) on the phone too. A mail order's email has an address in it, so only its subject goes. */
export const alertFromEmail = (o: { title: string; subject?: string; text: string }) => {
  const title = o.title.replace(/^Print station:\s*/, "");
  const kind = kindOf(`${title} ${o.subject ?? ""}`);
  // someone's words don't belong on a lock screen
  if (kind === "chat") return alertPhone({ kind, title: "Instagram needs you", body: "The bot couldn't answer someone. Open Chats to see who.", about: o.text });
  return kind === "mail" ? alertPhone({ kind, title: "New mail order", body: (o.subject ?? "").replace(/^New mail order:\s*/, "") || "Open your orders to print it.", about: o.text }) : alertPhone({ kind, title, body: o.text });
};
