"use client";

import { useRef, useState } from "react";
import { AnimatePresence, motion, MotionConfig } from "framer-motion";
import { LoaderCircle, LogOut, ShoppingBag } from "lucide-react";
import { Create, CreateTile, EmptySpot, Panel, SLIDE, TabBar, TopBar, type View } from "@/components/sticker-home";
import { post } from "@/lib/net";
import { track } from "@/lib/track";
import { lookQuery, type Look } from "@/lib/looks";
import { cn } from "@/lib/utils";

const DISPLAY = "font-display font-extrabold";
const TABS: View[] = ["library", "create", "shop"];

/**
 * Logged in (Google, or an emailed start link) but nothing made yet: the same three tabs as their page,
 * on Create. The first photo makes their page (with this email) and carries on there, into the countdown.
 */
/** Reduce Motion on: things simply appear */
export default function AccountStart(p: { look?: Look | null; name: string | null; email: string; via: "google" | "email"; left: number }) {
  return (
    <MotionConfig reducedMotion="user">
      <AccountStartScreen {...p} />
    </MotionConfig>
  );
}

function AccountStartScreen({ look = null, name, email, via, left }: { look?: Look | null; name: string | null; email: string; via: "google" | "email"; left: number }) {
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

  const start = async (photo: string, o: { style?: string; idea?: string }) => {
    setErr(null);
    setStarting(photo);
    try {
      const j = await post<{ k: string }>("/api/make", { photo }, { tries: 5, timeoutMs: 60_000 });
      track("photo_added", {}, true);
      // remember the new page on this phone, then carry on there (it opens on the countdown)
      await fetch("/api/me/remember", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ k: j.k }) }).catch(() => {});
      window.location.replace(`/me/${j.k}${o.idea && look ? `?${lookQuery(look)}` : o.style ? `?style=${encodeURIComponent(o.style)}` : ""}`);
    } catch (e) {
      setErr((e as Error).message);
      setStarting(null);
    }
  };

  return (
    <div className="min-h-[100svh] overflow-x-hidden bg-liner text-ink">
      <TopBar onProfile={() => setOverlay("profile")} />
      <AnimatePresence mode="popLayout" initial={false} custom={dir}>
        <motion.div key={view} custom={dir} variants={SLIDE} initial="enter" animate="center" exit="exit" transition={{ type: "spring", stiffness: 380, damping: 38 }}>
          {view === "create" && (
            <>
              <p className="mx-auto max-w-md px-4 pt-3 text-[15px] text-ink-soft">
                {first ? <>Hi <b className="text-ink">{first}</b>! </> : null}Snap a selfie to make your first sticker sheet.
              </p>
              {err && <p className="ms-oops mx-4 mt-2">{err}</p>}
              <Create want={look} left={left} sheets={[]} styles={[]} busy={!!starting} onShot={(data, o) => void start(data, o)} onDesign={() => setOverlay("custom")} />
            </>
          )}
          {view === "library" && (
            <main className="mx-auto max-w-md px-4 pb-[calc(110px+env(safe-area-inset-bottom))]">
              <h1 className={cn(DISPLAY, "pt-3 text-[32px] leading-[1.1]")}>Library</h1>
              <div className="mt-4 grid grid-cols-2 gap-4">
                <CreateTile onClick={() => setView("create")} />
                <EmptySpot />
              </div>
            </main>
          )}
          {view === "shop" && (
            <main className="mx-auto max-w-md px-4 pb-[calc(110px+env(safe-area-inset-bottom))]">
              <h1 className={cn(DISPLAY, "pt-3 text-[32px] leading-[1.1]")}>Shop</h1>
              <p className="mt-1 text-[15px] leading-snug text-ink-soft">Printed by us and mailed free in the US. The more sheets, the better the price.</p>
              <div className="ms-card mt-6 p-6 text-center">
                <ShoppingBag className="mx-auto text-ink" size={34} />
                <p className="mt-2 font-display text-[19px] font-extrabold">Your bag is empty</p>
                <p className="text-[14px] text-ink-soft">Make a sheet to order it.</p>
                <button onClick={() => setView("create")} className="ms-btn sm mt-4">Go to Create</button>
              </div>
            </main>
          )}
        </motion.div>
      </AnimatePresence>
      <TabBar view={view} onTab={setView} bag={0} />

      {starting && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-liner px-8 text-center">
          <img src={starting} alt="" className="h-44 w-44 rounded-full object-cover shadow-lift ring-4 ring-white" />
          <p className={cn(DISPLAY, "text-[26px]")}>Getting the crew ready…</p>
          <LoaderCircle className="animate-spin text-ink" size={28} />
        </div>
      )}

      <AnimatePresence>
        {overlay === "profile" && (
          <Panel onClose={() => setOverlay(null)} title="Your profile">
            <div className="space-y-1 text-[15px]">
              <p><span className="text-ink-soft">Name</span> <b className="ml-1">{name || "—"}</b></p>
              <p className="truncate"><span className="text-ink-soft">Email</span> <b className="ml-1">{email}</b></p>
              <p className="truncate text-[13px] text-ok">{via === "google" ? "Signed in with Google" : "Logged in by email"}</p>
            </div>
            <button
              onClick={async () => {
                await fetch("/api/me/remember", { method: "DELETE" }).catch(() => {});
                window.location.href = "/";
              }}
              className="ms-btn2 sm mt-4 w-full"
            >
              <LogOut size={17} /> Log out
            </button>
          </Panel>
        )}
        {overlay === "custom" && (
          <Panel onClose={() => setOverlay(null)} title="Design your own">
            <p className="text-[15px] text-ink-soft">Snap your selfie first. As soon as your first sheet is made, tap Design with me to create your own look with us.</p>
            <button onClick={() => setOverlay(null)} className="ms-btn sm mt-4 w-full">Got it</button>
          </Panel>
        )}
      </AnimatePresence>
    </div>
  );
}
