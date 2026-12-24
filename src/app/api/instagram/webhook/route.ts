import { after, NextRequest, NextResponse } from "next/server";
import { studioOn } from "@/lib/studio";
import { igOn, signedByMeta } from "@/lib/ig/api";
import { onEvent, type IgEvent } from "@/lib/ig/bot";

export const maxDuration = 300;

/** Meta checking that this address is ours (once, when it's typed in the Meta dashboard). */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const want = process.env.IG_VERIFY_TOKEN;
  if (!want || q.get("hub.mode") !== "subscribe" || q.get("hub.verify_token") !== want) return new NextResponse("No", { status: 403 });
  return new NextResponse(q.get("hub.challenge") ?? "", { headers: { "Content-Type": "text/plain" } });
}

/** Every Instagram message to us. Answer Meta right away (it wants 200 within seconds), then do the work. */
export async function POST(req: NextRequest) {
  if (!igOn() || !studioOn()) return NextResponse.json({ error: "Not set up" }, { status: 503 });
  const raw = await req.text();
  if (!signedByMeta(raw, req.headers.get("x-hub-signature-256"))) return NextResponse.json({ error: "Bad signature" }, { status: 401 });
  let events: IgEvent[] = [];
  try {
    const b = JSON.parse(raw) as { object?: string; entry?: { messaging?: IgEvent[] }[] };
    if (b.object === "instagram") events = (b.entry ?? []).flatMap((x) => x.messaging ?? []);
  } catch {}
  after(() => Promise.all(events.map((e) => onEvent(e).catch((x) => console.error("[ig webhook]", x instanceof Error ? x.message : x)))));
  return NextResponse.json({ ok: true });
}
