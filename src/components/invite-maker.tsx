"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Loader2, Send } from "lucide-react";
import { cn } from "@/lib/utils";

type Api = <T>(body: Record<string, unknown>) => Promise<T>;
interface Made { url: string; caption: string; code?: string | null }

/**
 * Design studio: turn a finished sheet into an invite link for the friend it's for (their page
 * with the video, this sheet to buy, and "make another of me"), plus a DM to paste with it.
 */
export default function InviteMaker({ api, projectId, projectName, final }: { api: Api; projectId: number; projectName: string; final: boolean }) {
  const [name, setName] = useState(projectName.split(/\s+/)[0] ?? "");
  const [from, setFrom] = useState("");
  const [video, setVideo] = useState("");
  const [free, setFree] = useState(true);
  const [made, setMade] = useState<Made | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  // the invite already made for this project, if any (same link every time)
  useEffect(() => {
    let live = true;
    setMade(null);
    setError(null);
    setName(projectName.split(/\s+/)[0] ?? "");
    api<{ invite: { url: string; caption: string; name: string | null; from: string | null; videoUrl: string | null; free: boolean } | null }>({ action: "inviteInfo", projectId })
      .then(({ invite }) => {
        if (!live || !invite) return;
        setMade({ url: invite.url, caption: invite.caption });
        if (invite.name) setName(invite.name);
        setFrom(invite.from ?? "");
        setVideo(invite.videoUrl ?? "");
        setFree(invite.free);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      setMade(await api<Made>({ action: "invite", projectId, name, from, free, videoUrl: video }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const copy = async (what: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 1800);
    } catch {}
  };

  const field = "w-full rounded-xl border-2 border-[#ece6f6] bg-white px-3 py-2 text-[14.5px] outline-none focus:border-[#7C5CFC]";
  return (
    <section className="rounded-2xl bg-white p-3 ring-1 ring-[#ece6f6]">
      <h3 className="text-[13px] font-extrabold uppercase tracking-wide text-[#7d7591]">Invite link</h3>
      <p className="mt-0.5 text-[12.5px] text-[#7d7591]">Their page: your video, this sheet to buy (printed &amp; mailed by you), and “make another of me”.</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Their first name" maxLength={40} className={field} />
        <input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="From (e.g. Brad)" maxLength={40} className={field} />
      </div>
      <input value={video} onChange={(e) => setVideo(e.target.value)} placeholder="Video link (.mp4, optional)" className={cn(field, "mt-2")} />
      <label className="mt-2 flex items-center gap-2 text-[13.5px] font-bold">
        <input type="checkbox" checked={free} onChange={(e) => setFree(e.target.checked)} /> First sheet free (one-time code)
      </label>
      {error && <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
      <button onClick={go} disabled={busy || !final || !name.trim()} className="mt-2 flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-[#1a1325] text-[14.5px] font-extrabold text-white disabled:opacity-40">
        {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} />} {made ? "Update invite" : "Make invite link"}
      </button>
      {!final && <p className="mt-1.5 text-center text-[11.5px] text-[#7d7591]">Finalize the sheet first.</p>}
      {made && (
        <div className="mt-3 grid gap-2">
          <div className="flex items-center gap-2">
            <a href={made.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-[13px] font-bold text-[#7C5CFC] underline">{made.url}</a>
            <button onClick={() => copy("link", made.url)} className="flex flex-none items-center gap-1 rounded-lg bg-[#f1ecfb] px-2.5 py-1.5 text-[12.5px] font-extrabold text-[#5a3fd6]">
              {copied === "link" ? <Check size={13} /> : <Copy size={13} />} Link
            </button>
          </div>
          <textarea readOnly value={made.caption} rows={5} className="w-full resize-none rounded-xl bg-[#f6f3fb] px-3 py-2 text-[13.5px] leading-snug outline-none" />
          <button onClick={() => copy("dm", made.caption)} className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-br from-[#7C5CFC] to-[#FF6B9D] text-[14px] font-extrabold text-white">
            {copied === "dm" ? <Check size={15} /> : <Copy size={15} />} {copied === "dm" ? "Copied!" : "Copy DM"}
          </button>
          {made.code && <p className="text-center text-[11.5px] text-[#7d7591]">Free code {made.code} applies by itself at checkout.</p>}
        </div>
      )}
    </section>
  );
}
