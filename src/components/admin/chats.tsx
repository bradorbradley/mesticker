"use client";

import { useState } from "react";
import type { AdminChat } from "@/lib/ig/chats";
import { ago, Badge, Button, Card, Panel, Pic, plural } from "./bits";

export interface Chats { on: boolean; chats: AdminChat[] }

const STATE: Record<AdminChat["state"], { is: "ok" | "wait" | "problem"; word: string; text: string }> = {
  needsYou: { is: "problem", word: "Needs you", text: "The bot stopped. Reply to them in Instagram, or let the bot answer again." },
  yours: { is: "wait", word: "You're on it", text: "You wrote to them, so the bot is staying quiet." },
  drawing: { is: "wait", word: "Drawing", text: "Their stickers are being drawn now." },
  paid: { is: "ok", word: "Paid", text: "They bought it. It's in your queue." },
  sheetSent: { is: "ok", word: "Sheet sent", text: "They have their sheet and the Buy buttons." },
  stopped: { is: "problem", word: "Didn't finish", text: "The drawing stopped before the sheet was sent." },
  waiting: { is: "wait", word: "Their turn", text: "They got the first sticker. The bot is waiting for their answer to draw the rest." },
  started: { is: "wait", word: "No photo yet", text: "They wrote, but haven't sent a photo we could draw." },
};
const who = (c: AdminChat) => (c.handle ? `@${c.handle}` : c.name ?? "Someone on Instagram");

/** Everyone who wrote to us on Instagram: where each one is, their sheet, and what went wrong. */
export default function ChatList({ data, error, now, wake }: { data: Chats | null; error: string | null; now: number; wake: (id: string) => Promise<void> }) {
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const c = data?.chats.find((x) => x.id === open);
  return (
    <>
      <h1 className="mb-5 px-1 font-display text-[32px] font-extrabold leading-none">Instagram</h1>
      {error && <Card className="mb-4 text-[17px]">{error}</Card>}
      {!data ? !error && <div className="h-72 animate-pulse rounded-3xl bg-[color:var(--blush)]" aria-label="Loading" />
        : !data.chats.length ? <Card className="text-[17px]">{data.on ? "No one has written yet." : "Instagram isn't connected yet."}</Card>
        : (
          <Card className="p-2 lg:max-w-2xl">
            {data.chats.map((x) => (
              <button key={x.id} onClick={() => setOpen(x.id)} className="flex w-full items-center gap-3.5 rounded-[20px] p-2.5 text-left transition hover:bg-[color:var(--liner)]">
                <Pic src={x.picture} className="h-[60px] w-11" />
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-[17px] font-extrabold">{who(x)}</b>
                  <span className="block truncate text-[15px] leading-snug text-[color:var(--ink-soft)]">{ago(x.at, now)}</span>
                  {x.problem && <span className="block truncate text-[14px] text-[color:var(--status-problem)]">{x.problem}</span>}
                </span>
                <Badge is={STATE[x.state].is}>{STATE[x.state].word}</Badge>
              </button>
            ))}
          </Card>
        )}
      {c && (
        <Panel title={who(c)} onClose={() => setOpen(null)}>
          <div className="flex items-center gap-4">
            <Pic src={c.picture} w={480} className="h-52 w-[122px] rounded-2xl" />
            <div className="grid min-w-0 gap-2 text-[17px] leading-snug">
              <span><Badge is={STATE[c.state].is}>{STATE[c.state].word}</Badge></span>
              <p>{STATE[c.state].text}</p>
              {c.paidSheets > 0 && <p>Bought {plural(c.paidSheets, "sheet")}.</p>}
              <p className="text-[15px] text-[color:var(--ink-soft)]">Last active {ago(c.at, now)}</p>
            </div>
          </div>
          {c.problem && <p className="mt-4 break-words rounded-2xl bg-[color:var(--liner)] p-4 text-[15px] leading-snug"><b className="block">What went wrong{c.problemAt ? `, ${ago(c.problemAt, now)}` : ""}</b>{c.problem}</p>}
          <div className="mt-5 grid gap-2.5">
            <a href="https://www.instagram.com/direct/inbox/" target="_blank" rel="noreferrer" className="ms-btn flex items-center justify-center px-5">Open Instagram</a>
            {c.quiet && <Button look="second" busy={busy} onClick={async () => { setBusy(true); await wake(c.id); setBusy(false); }}>Let the bot answer again</Button>}
          </div>
        </Panel>
      )}
    </>
  );
}
