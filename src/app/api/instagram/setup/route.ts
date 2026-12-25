import { NextResponse } from "next/server";
import { whoIsIt } from "@/lib/admin/auth";
import { graph, igOn } from "@/lib/ig/api";
import { STARTERS } from "@/lib/ig/bot";

const page = (body: string) => new NextResponse(`<!doctype html><meta name="viewport" content="width=device-width"><title>Instagram setup</title><body style="font:17px/1.5 system-ui;max-width:480px;margin:32px auto;padding:0 20px">${body}`, { headers: { "Content-Type": "text/html; charset=utf-8" } });
const esc = (s: string) => s.replace(/[<>&"]/g, "");

/** For the owner, signed in at /admin: is Instagram connected, and one button to connect it. */
export async function GET() {
  if (!(await whoIsIt()).owner) return page(`<h1>Sign in first</h1><p><a href="/admin">Sign in to your admin</a>, then open this page again.</p>`);
  const has = (n: string) => `<li>${process.env[n] ? "✅" : "❌"} ${n}</li>`;
  return page(`<h1>Instagram setup</h1><ul>${["IG_ACCESS_TOKEN", "IG_APP_SECRET", "IG_VERIFY_TOKEN"].map(has).join("")}</ul>${igOn() ? `<form method="post"><button style="font-size:18px;padding:12px 20px">Turn on messages and starter buttons</button></form>` : "<p>Add the missing ones in Vercel, then redeploy.</p>"}`);
}

export async function POST(req: Request) {
  // the form on this page only: another site can't press the button for them
  const from = req.headers.get("origin");
  if (!(await whoIsIt()).owner || !from || new URL(from).host !== req.headers.get("host")) return page("<h1>Sign in first</h1>");
  const step = async (name: string, run: () => Promise<unknown>) => run().then(() => `<li>✅ ${name}</li>`, (e: Error) => `<li>❌ ${name}: ${esc(e.message)}</li>`);
  const done = [
    await step("Receive messages", () => graph("/subscribed_apps", { subscribed_fields: ["messages", "messaging_postbacks", "messaging_referral"] })),
    await step("Starter buttons", () => graph("/messenger_profile?platform=instagram", { platform: "instagram", ice_breakers: [{ locale: "default", call_to_actions: STARTERS }] })),
  ];
  return page(`<h1>Instagram setup</h1><ul>${done.join("")}</ul>`);
}
