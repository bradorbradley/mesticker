import type { NextRequest } from "next/server";
import { denied, reply } from "@/lib/admin/auth";
import { addPhone, loadPhones, loadSettings, publicKey, removePhone, saveSettings, sendTest } from "@/lib/admin/push";
import { okSubscription } from "@/lib/admin/web-push";

export const dynamic = "force-dynamic";

const state = async () => ({ settings: await loadSettings(), phones: (await loadPhones()).map(({ endpoint, name, at }) => ({ endpoint, name, at })), publicKey: publicKey() });

/**
 * GET → { settings, phones, publicKey }
 * POST { action: "on", subscription, name } | { action: "off", endpoint } | { action: "test", endpoint } | { action: "settings", settings }
 */
export async function GET(req: NextRequest) {
  const no = await denied(req);
  if (no) return no;
  try {
    return reply(await state());
  } catch (e) {
    console.error("[admin] alerts failed:", e);
    return reply({ error: "Couldn't load your alerts." }, 500);
  }
}

export async function POST(req: NextRequest) {
  const no = await denied(req);
  if (no) return no;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    if (b.action === "on") {
      const sub = okSubscription(b.subscription);
      if (!sub) return reply({ error: "This browser gave us an address we can't use." }, 400);
      await addPhone(sub, typeof b.name === "string" && b.name ? b.name : "Phone");
    } else if (b.action === "off") await removePhone(String(b.endpoint ?? ""));
    else if (b.action === "settings") await saveSettings(b.settings);
    else if (b.action === "test") {
      if (!(await sendTest(String(b.endpoint ?? "")))) return reply({ error: "It didn't go through. Turn alerts off and on again." }, 502);
    } else return reply({ error: "Unknown action" }, 400);
    return reply(await state());
  } catch (e) {
    console.error("[admin] alerts failed:", e);
    return reply({ error: "That didn't save. Try again." }, 500);
  }
}
