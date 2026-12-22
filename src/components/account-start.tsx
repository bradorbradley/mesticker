"use client";

import { useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Camera, LoaderCircle, LogOut, ShoppingBag, Sparkles } from "lucide-react";
import { Create, Panel, SLIDE, TabBar, TopBar, type View } from "@/components/sticker-home";
import { cn } from "@/lib/utils";

const FREDOKA = "font-['Fredoka',system-ui]";
const TABS: View[] = ["library", "create", "shop"];

/**
 * Logged in (Google, or an emailed start link) but nothing made yet: the same three tabs as their page,
 * on Create. The first photo makes their page (with this email) and carries on there, into the countdown.
 */
export default function AccountStart({ name, email, via, left }: { name: string | null; email: string; via: "google" | "email"; left: number }) {
  const [view, setViewRaw] = useState<View>("create");
  const [dir, setDir] = useState(0);
  const viewRef = useRef(view);
  viewRef.current = view;
  const setView = (v: View) => {
    const a = TABS.indexOf(viewRef.current), b = TABS.indexOf(v);
    setDir(a < 0 || b < 0 ? 1 : Math.sign(b - a));
    setViewRaw(v);
  };
  const [overlay, setOverlay] = useState<null | "profile" | "custom">(null);
  const [starting, setStarting] = useState<string | null>(null); // the photo, while their page is being made
  const [err, setErr] = useState<string | null>(null);
  const first = name?.trim().split(/\s+/)[0] || null;

  const start = async (photo: string, o: { style?: string }) => {
    setErr(null);
    setStarting(photo);
    try {
      const r = await fetch("/api/make", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ photo }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.k) throw new Error(j.error || "Something went wrong, try again");
      // remember the new page on this phone, then carry on there (it opens on the countdown)
      await fetch("/api/me/remember", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ k: j.k }) }).catch(() => {});
      window.location.replace(`/me/${j.k}${o.style ? `?style=${encodeURIComponent(o.style)}` : ""}`);
    } catch (e) {
      setErr((e as Error).message);
      setStarting(null);
    }
  };

  return (
    <div className="min-h-[100svh] overflow-x-hidden bg-[#FFF7EC] text-[#1E1B2E]">
      <TopBar onProfile={() => setOverlay("profile")} />
      <AnimatePresence mode="popLayout" initial={false} custom={dir}>
        <motion.div key={view} custom={dir} variants={SLIDE} initial="enter" animate="center" exit="exit" transition={{ type: "spring", stiffness: 380, damping: 38 }}>
          {view === "create" && (
            <>
              <p className="mx-auto max-w-md px-4 pt-3 text-[14px] text-[#6B6580]">
                {first ? <>Hi <b className="text-[#1E1B2E]">{first}</b>! </> : null}Snap a selfie to make your first sticker sheet.
              </p>
              {err && <p className="mx-auto mt-2 max-w-md px-4 text-[14px] font-semibold text-[#C2185B]">{err}</p>}
              <Create left={left} sheets={[]} styles={[]} busy={!!starting} onShot={(data, o) => void start(data, o)} onDesign={() => setOverlay("custom")} />
            </>
          )}
          {view === "library" && (
            <main className="mx-auto max-w-md px-4 pb-[calc(110px+env(safe-area-inset-bottom))]">
              <h1 className={cn(FREDOKA, "pt-3 text-[30px] font-bold")}>Library</h1>
              <div className="mt-6 rounded-[24px] bg-white p-6 text-center shadow-sm ring-1 ring-black/5">
                <Sparkles className="mx-auto text-[#7C5CFC]" size={34} />
                <p className="mt-2 text-[16px] font-bold">No sheets yet</p>
                <p className="text-[14px] text-[#6B6580]">Your first one will show up here.</p>
                <button onClick={() => setView("create")} className="mt-4 inline-flex h-12 items-center gap-2 rounded-2xl bg-[#C2185B] px-6 font-bold text-white"><Camera size={18} /> Make my first sheet</button>
              </div>
            </main>
          )}
          {view === "shop" && (
            <main className="mx-auto max-w-md px-4 pb-[calc(110px+env(safe-area-inset-bottom))]">
              <h1 className={cn(FREDOKA, "pt-3 text-[30px] font-bold")}>Shop</h1>
              <p className="text-[14px] text-[#6B6580]">Printed by us and mailed free in the US. The more sheets, the better the price.</p>
              <div className="mt-6 rounded-[24px] bg-white p-6 text-center shadow-sm ring-1 ring-black/5">
                <ShoppingBag className="mx-auto text-[#C2185B]" size={34} />
                <p className="mt-2 text-[16px] font-bold">Your bag is empty</p>
                <p className="text-[14px] text-[#6B6580]">Make a sheet to order it.</p>
                <button onClick={() => setView("create")} className="mt-4 h-12 rounded-2xl bg-[#C2185B] px-6 font-bold text-white">Go to Create</button>
              </div>
            </main>
          )}
        </motion.div>
      </AnimatePresence>
      <TabBar view={view} onTab={setView} bag={0} />

      {starting && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-[#FFF7EC] px-8 text-center">
          <img src={starting} alt="" className="h-44 w-44 rounded-full object-cover shadow-[0_14px_40px_rgba(30,27,46,0.22)] ring-4 ring-white" />
          <p className={cn(FREDOKA, "text-[24px] font-semibold")}>Getting the crew ready…</p>
          <LoaderCircle className="animate-spin text-[#C2185B]" size={28} />
        </div>
      )}

      <AnimatePresence>
        {overlay === "profile" && (
          <Panel onClose={() => setOverlay(null)} title="Your profile">
            <div className="space-y-1 text-[15px]">
              <p><span className="text-[#6B6580]">Name</span> <b className="ml-1">{name || "—"}</b></p>
              <p className="truncate"><span className="text-[#6B6580]">Email</span> <b className="ml-1">{email}</b></p>
              <p className="truncate text-[13px] text-[#2E7D4F]">{via === "google" ? "Signed in with Google" : "Logged in by email"}</p>
              <p className="pt-1 text-[13px] text-[#6B6580]">{left} free {left === 1 ? "sheet" : "sheets"} to start · every order unlocks 5 more</p>
            </div>
            <button
              onClick={async () => {
                await fetch("/api/me/remember", { method: "DELETE" }).catch(() => {});
                window.location.href = "/";
              }}
              className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 border-[#E2DCEB] bg-white text-[15px] font-bold"
            >
              <LogOut size={17} /> Log out
            </button>
          </Panel>
        )}
        {overlay === "custom" && (
          <Panel onClose={() => setOverlay(null)} title="Design your own">
            <p className="text-[15px] text-[#4A4560]">Snap your selfie first. As soon as your first sheet is made, tap Custom to design your own look with us.</p>
            <button onClick={() => setOverlay(null)} className="mt-4 h-12 w-full rounded-2xl bg-[#C2185B] font-bold text-white">Got it</button>
          </Panel>
        )}
      </AnimatePresence>
    </div>
  );
}
