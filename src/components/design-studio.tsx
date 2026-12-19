"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, ImagePlus, Loader2, Plus, Printer, RefreshCw, Sparkles, Star, Trash2, Wand2, X } from "lucide-react";
import { DEFAULT_STUDIO_STYLE, photosAreSamePerson, STUDIO_STYLES } from "@/lib/studio-themes";
import { DEFAULT_PARTY_THEME, defaultTitle, PARTY_THEMES, partyTheme } from "@/lib/party-themes";
import type { DsGen, DsOpts, DsPhoto, DsProject } from "@/lib/design-studio";
import { cn } from "@/lib/utils";
import InviteMaker from "@/components/invite-maker";

const GRAD = "bg-gradient-to-br from-[#7C5CFC] to-[#FF6B9D]";
const CHECKER = "bg-[repeating-conic-gradient(#f4f0fb_0_25%,#fff_0_50%)] bg-[length:14px_14px]";
const LAYOUTS = [
  { id: "party", name: "Party sheet" },
  { id: "auto", name: "Auto" },
  { id: "kit8", name: "8 stickers" },
  { id: "pack13", name: "12 + @handle" },
  { id: "pack12", name: "12" },
  { id: "big1", name: "1 big" },
];

function shrink(file: File, max = 1600): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = reject;
    r.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * s);
        c.height = Math.round(img.height * s);
        c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/jpeg", 0.88));
      };
      img.src = String(r.result);
    };
    r.readAsDataURL(file);
  });
}

type Tab = "create" | "results" | "sheet";

/**
 * The owner's design studio for custom gift sheets: a photo library, a project per sheet, every
 * sticker generated kept to compare, and the sheet built from the picks. Everything is saved on
 * the server and refreshed every few seconds, so laptop and phone stay in step.
 */
export default function DesignStudio({ k }: { k: string }) {
  const api = useCallback(
    async <T,>(body: Record<string, unknown>, path = "/api/studio"): Promise<T> => {
      const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ k, ...body }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Failed (${r.status})`);
      return j as T;
    },
    [k]
  );

  const [photos, setPhotos] = useState<DsPhoto[]>([]);
  const [projects, setProjects] = useState<DsProject[]>([]);
  const [gens, setGens] = useState<DsGen[]>([]);
  const [pid, setPid] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>("create");
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const flash = (t: string) => {
    setToast(t);
    setTimeout(() => setToast(null), 2600);
  };

  // remember the open project on this device
  useEffect(() => {
    try {
      const v = Number(localStorage.getItem("ds-project"));
      if (v) setPid(v);
    } catch {}
  }, []);
  useEffect(() => {
    try {
      if (pid) localStorage.setItem("ds-project", String(pid));
    } catch {}
  }, [pid]);

  // ---- server state, refreshed every few seconds (laptop and phone stay in step)
  const project = projects.find((p) => p.id === pid) ?? null;
  const [draft, setDraft] = useState<Partial<DsProject>>({});
  const dirty = useRef(false);
  const load = useCallback(async () => {
    try {
      const s = await api<{ photos: DsPhoto[]; projects: DsProject[]; gens: DsGen[] }>({ action: "state", projectId: pid ?? undefined });
      setPhotos(s.photos);
      setProjects(s.projects);
      setGens(s.gens);
      if (!pid && s.projects[0]) setPid(s.projects[0].id);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [api, pid]);
  useEffect(() => {
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [load]);
  // the working copy of the project's fields (brief, style, photos, ideas, picks, layout)
  useEffect(() => {
    if (project && !dirty.current) setDraft({ brief: project.brief, style: project.style, photoIds: project.photoIds, ideas: project.ideas, picks: project.picks, layout: project.layout, opts: project.opts });
  }, [project]);
  const cur = { ...project, ...draft } as DsProject;
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const edit = (p: Partial<DsProject>) => {
    if (!pid) return;
    dirty.current = true;
    setDraft((d) => ({ ...d, ...p }));
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try {
        await api({ action: "saveProject", projectId: pid, ...p, ...draftRef.current });
      } catch (e) {
        setError((e as Error).message);
      }
      dirty.current = false;
    }, 700);
  };
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const opts: DsOpts = cur.opts ?? {};
  const editOpts = (o: DsOpts) => edit({ opts: { ...opts, ...o } });

  // ---- projects
  const newProject = async () => {
    const name = prompt("Name this sheet (e.g. Mom: Japan trip)")?.trim();
    if (!name) return;
    const r = await api<{ id: number }>({ action: "newProject", name });
    dirty.current = false;
    setDraft({});
    setPid(r.id);
    setTab("create");
    await load();
  };
  const switchProject = (id: number) => {
    dirty.current = false;
    setDraft({});
    setPid(id);
  };

  // ---- photos
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const list = Array.from(files).slice(0, 12);
    setUploading(list.length);
    const ids: number[] = [];
    for (const f of list) {
      try {
        const r = await api<{ id: number }>({ action: "photo", image: await shrink(f), label: f.name.replace(/\.[^.]+$/, "").slice(0, 40) });
        ids.push(r.id);
      } catch (e) {
        setError((e as Error).message);
      }
      setUploading((n) => n - 1);
    }
    if (ids.length && pid) edit({ photoIds: Array.from(new Set([...(cur.photoIds ?? []), ...ids])).slice(-4) });
    await load();
  };
  const togglePhoto = (id: number) => {
    const sel = cur.photoIds ?? [];
    edit({ photoIds: sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id].slice(-4) });
  };

  // several photos: the same person (extra angles) or different people drawn together
  const samePerson = photosAreSamePerson(opts.samePerson, (cur.photoIds ?? []).map((id) => photos.find((p) => p.id === id)?.label ?? null));

  // ---- ideas + generating
  const ideas = cur.ideas ?? [];
  const [suggesting, setSuggesting] = useState(false);
  const [newIdea, setNewIdea] = useState("");
  const [per, setPer] = useState(1);
  const suggest = async () => {
    if (!cur.brief?.trim()) return setError("Describe the person, places and moments first");
    setSuggesting(true);
    setError(null);
    try {
      const r = await api<{ ideas: string[] }>({ action: "suggest", brief: cur.brief, n: 8 });
      edit({ ideas: [...ideas, ...r.ideas.map((text) => ({ text, on: true }))] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSuggesting(false);
    }
  };
  const [inflight, setInflight] = useState(0);
  const generate = async (list: string[], opts?: { style?: string; photoIds?: number[] }) => {
    const style = opts?.style ?? (cur.style || DEFAULT_STUDIO_STYLE);
    const photoIds = opts?.photoIds ?? cur.photoIds ?? [];
    if (!pid) return setError("Make a project first");
    if (!photoIds.length) return setError("Pick at least one photo");
    if (!style.trim()) return setError("Pick or type a style");
    setError(null);
    const jobs = list.flatMap((idea) => Array.from({ length: per }, () => idea));
    setInflight((n) => n + jobs.length);
    flash(`Drawing ${jobs.length} sticker${jobs.length > 1 ? "s" : ""}… they'll appear in Results`);
    setTab((t) => (t === "create" && window.innerWidth < 1024 ? "results" : t));
    // a few at a time so the image API isn't flooded
    const queue = [...jobs];
    const worker = async () => {
      while (queue.length) {
        const idea = queue.shift()!;
        api({ projectId: pid, photoIds, style, idea }, "/api/studio/gen")
          .catch((e) => setError((e as Error).message))
          .finally(() => {
            setInflight((n) => n - 1);
            load();
          });
        await new Promise((r) => setTimeout(r, 1500));
        load();
      }
    };
    worker();
  };
  const genTicked = () => {
    const list = ideas.filter((i) => i.on && i.text.trim()).map((i) => i.text.trim());
    generate(list.length ? list : [""]);
  };

  // ---- results + sheet
  const [filter, setFilter] = useState<"all" | "starred" | "sheet">("all");
  const picks = cur.picks ?? [];
  const shown = gens.filter((g) => (filter === "starred" ? g.starred : filter === "sheet" ? picks.includes(g.id) : true));
  const [zoom, setZoom] = useState<string | null>(null);
  const togglePick = (id: number) => edit({ picks: picks.includes(id) ? picks.filter((x) => x !== id) : [...picks, id].slice(0, 16) });
  const move = (id: number, d: -1 | 1) => {
    const i = picks.indexOf(id);
    const j = i + d;
    if (i < 0 || j < 0 || j >= picks.length) return;
    const next = [...picks];
    [next[i], next[j]] = [next[j], next[i]];
    edit({ picks: next });
  };
  const star = async (g: DsGen) => {
    setGens((all) => all.map((x) => (x.id === g.id ? { ...x, starred: !g.starred } : x)));
    await api({ action: "star", id: g.id, starred: !g.starred }).catch(() => {});
  };
  const hide = async (g: DsGen) => {
    setGens((all) => all.filter((x) => x.id !== g.id));
    if (picks.includes(g.id)) edit({ picks: picks.filter((x) => x !== g.id) });
    await api({ action: "hide", id: g.id }).catch(() => {});
  };
  const [busy, setBusy] = useState<string | null>(null);
  const sheetAction = async (action: "preview" | "finalize") => {
    if (!pid) return;
    setBusy(action);
    setError(null);
    try {
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        await api({ action: "saveProject", projectId: pid, ...draftRef.current });
        dirty.current = false;
      }
      const r = await api<{ warnings?: string[] }>({ action, projectId: pid });
      await load();
      if (r.warnings?.length) setError(r.warnings.join(". "));
      flash(action === "finalize" ? "Sheet made ✓ ready to print" : "Preview updated");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const [copies, setCopies] = useState(1);
  const print = async () => {
    if (!pid) return;
    setBusy("print");
    try {
      await api({ action: "print", projectId: pid, copies });
      flash(`Sent ${copies} cop${copies > 1 ? "ies" : "y"} to the printer`);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const redrawArt = async () => {
    if (!pid) return;
    await api({ action: "redrawArt", projectId: pid }).catch((e) => setError((e as Error).message));
    sheetAction("preview");
  };
  const party = (cur.layout ?? "party") === "party";
  const theme = partyTheme(opts.theme ?? DEFAULT_PARTY_THEME);
  const pickedGens = useMemo(() => picks.map((id) => gens.find((g) => g.id === id)).filter((g): g is DsGen => !!g), [picks, gens]);
  const pending = gens.filter((g) => g.status === "pending").length;

  // ---------------------------------------------------------------- panels
  const Create = (
    <div className="grid gap-5">
      <section>
        <div className="flex items-center justify-between">
          <h3 className="text-[13px] font-extrabold uppercase tracking-wide text-[#7d7591]">1 · Who&apos;s on it <span className="normal-case">(tap up to 4)</span></h3>
          <button onClick={() => fileRef.current?.click()} className="flex items-center gap-1.5 rounded-full bg-[#1a1325] px-3 py-1.5 text-[13px] font-bold text-white">
            {uploading ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />} {uploading ? `Uploading ${uploading}…` : "Upload photos"}
          </button>
          <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
        </div>
        {photos.length ? (
          <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-6">
            {photos.map((p) => {
              const on = (cur.photoIds ?? []).includes(p.id);
              return (
                <div key={p.id} className="group relative">
                  <button onClick={() => togglePhoto(p.id)} className={cn("block aspect-square w-full overflow-hidden rounded-xl", on ? "ring-[3px] ring-[#7C5CFC]" : "ring-1 ring-black/10")}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.url} alt="" className="h-full w-full object-cover" />
                  </button>
                  {on && (
                    <span className="pointer-events-none absolute left-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#7C5CFC] text-[11px] font-bold text-white">
                      {(cur.photoIds ?? []).indexOf(p.id) + 1}
                    </span>
                  )}
                  <button onClick={() => confirm("Remove this photo from the library?") && api({ action: "deletePhoto", id: p.id }).then(load)} className="absolute right-1 top-1 hidden rounded-full bg-black/50 p-1 text-white group-hover:block" aria-label="Remove photo">
                    <X size={12} />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="mt-2 rounded-xl bg-white p-4 text-center text-[14px] text-[#7d7591] ring-1 ring-[#ece6f6]">Upload photos to start. They stay in your library.</p>
        )}
        {(cur.photoIds?.length ?? 0) > 1 && (
          <div className="mt-2 rounded-xl bg-white p-2 ring-1 ring-[#ece6f6]">
            <div className="text-[12px] font-bold text-[#5f5774]">These {cur.photoIds!.length} photos are…</div>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              {([[true, "One person", "extra photos just help the likeness"], [false, "Different people", "everyone drawn together"]] as const).map(([v, name, sub]) => (
                <button key={name} onClick={() => editOpts({ samePerson: v })} className={cn("rounded-lg px-2 py-1.5 text-left", samePerson === v ? "bg-[#1a1325] text-white" : "bg-[#f4f0fb] text-[#1a1325]")}>
                  <div className="text-[13px] font-extrabold">{name}</div>
                  <div className="text-[11px] opacity-75">{sub}</div>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <section>
        <h3 className="text-[13px] font-extrabold uppercase tracking-wide text-[#7d7591]">2 · Style</h3>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {STUDIO_STYLES.map((s) => (
            <button key={s.id} onClick={() => edit({ style: s.id })} className={cn("rounded-full px-3 py-1.5 text-[13px] font-bold", (cur.style || DEFAULT_STUDIO_STYLE) === s.id ? "bg-[#1a1325] text-white" : "bg-white text-[#5a3fd6] ring-1 ring-[#e4dcff]")}>
              {s.name}
            </button>
          ))}
        </div>
        <input
          value={STUDIO_STYLES.some((s) => s.id === cur.style) ? "" : cur.style ?? ""}
          onChange={(e) => edit({ style: e.target.value })}
          placeholder="…or describe a style: claymation, 90s cartoon, storybook…"
          className="mt-2 w-full rounded-xl border-2 border-[#ece6f6] bg-white px-3 py-2.5 text-[15px] outline-none focus:border-[#7C5CFC]"
        />
      </section>

      <section>
        <h3 className="text-[13px] font-extrabold uppercase tracking-wide text-[#7d7591]">3 · The experience</h3>
        <textarea
          value={cur.brief ?? ""}
          onChange={(e) => edit({ brief: e.target.value })}
          rows={3}
          placeholder="Who it's for and what to show: places, trips, foods, hobbies, inside jokes… e.g. Mom's trip to Japan: ramen in Tokyo, Mt Fuji, deer in Nara, karaoke night"
          className="mt-2 w-full resize-y rounded-xl border-2 border-[#ece6f6] bg-white px-3 py-2.5 text-[15px] outline-none focus:border-[#7C5CFC]"
        />
        <button onClick={suggest} disabled={suggesting} className="mt-2 flex items-center gap-1.5 rounded-full bg-[#f1ecfb] px-3.5 py-2 text-[13.5px] font-extrabold text-[#5a3fd6] disabled:opacity-50">
          {suggesting ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />} Suggest 8 sticker ideas
        </button>
        <div className="mt-3 grid gap-1.5">
          {ideas.map((it, i) => (
            <div key={i} className="flex items-center gap-2 rounded-xl bg-white px-2.5 py-1.5 ring-1 ring-[#ece6f6]">
              <input type="checkbox" checked={it.on} onChange={() => edit({ ideas: ideas.map((x, j) => (j === i ? { ...x, on: !x.on } : x)) })} className="h-4 w-4 accent-[#7C5CFC]" />
              <input value={it.text} onChange={(e) => edit({ ideas: ideas.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} className="min-w-0 flex-1 bg-transparent py-1 text-[14px] outline-none" />
              <button onClick={() => generate([it.text])} title="Draw just this one" className="rounded-lg p-1.5 text-[#7C5CFC] hover:bg-[#f1ecfb]">
                <Wand2 size={15} />
              </button>
              <button onClick={() => edit({ ideas: ideas.filter((_, j) => j !== i) })} title="Remove" className="rounded-lg p-1.5 text-[#b0a8c4] hover:bg-[#f4f0fb]">
                <X size={15} />
              </button>
            </div>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newIdea.trim()) return;
              edit({ ideas: [...ideas, { text: newIdea.trim(), on: true }] });
              setNewIdea("");
            }}
            className="flex gap-2"
          >
            <input value={newIdea} onChange={(e) => setNewIdea(e.target.value)} placeholder="Add your own idea: hugging the dog on the beach…" className="min-w-0 flex-1 rounded-xl border-2 border-dashed border-[#d9d0ff] bg-white px-3 py-2 text-[14px] outline-none focus:border-[#7C5CFC]" />
            <button className="rounded-xl bg-[#f1ecfb] px-3 text-[#5a3fd6]" aria-label="Add idea">
              <Plus size={18} />
            </button>
          </form>
        </div>
      </section>

      <section className="sticky bottom-[72px] z-10 rounded-2xl bg-white/95 p-3 shadow-[0_8px_24px_rgba(30,10,60,.12)] ring-1 ring-[#ece6f6] backdrop-blur lg:bottom-3">
        <div className="mb-2 flex items-center justify-between text-[13px] font-bold text-[#5f5774]">
          <span>Versions of each:</span>
          <div className="flex gap-1">
            {[1, 2, 3].map((n) => (
              <button key={n} onClick={() => setPer(n)} className={cn("h-8 w-8 rounded-lg", per === n ? "bg-[#1a1325] text-white" : "bg-[#f4f0fb]")}>
                {n}
              </button>
            ))}
          </div>
        </div>
        <button onClick={genTicked} className={cn("flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[16px] font-extrabold text-white", GRAD)}>
          <Wand2 size={18} /> Generate {Math.max(1, ideas.filter((i) => i.on && i.text.trim()).length) * per} sticker{Math.max(1, ideas.filter((i) => i.on).length) * per > 1 ? "s" : ""}
        </button>
      </section>
    </div>
  );

  const Results = (
    <div>
      <div className="mb-3 flex items-center gap-1.5">
        {(["all", "starred", "sheet"] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={cn("rounded-full px-3 py-1.5 text-[13px] font-bold", filter === f ? "bg-[#1a1325] text-white" : "bg-white ring-1 ring-[#ece6f6]")}>
            {f === "all" ? `All ${gens.length}` : f === "starred" ? `★ Starred ${gens.filter((g) => g.starred).length}` : `On sheet ${picks.length}`}
          </button>
        ))}
        {pending > 0 && (
          <span className="ml-auto flex items-center gap-1 text-[12.5px] font-bold text-[#7C5CFC]">
            <Loader2 size={14} className="animate-spin" /> {pending} drawing
          </span>
        )}
      </div>
      {!shown.length && <p className="rounded-xl bg-white p-6 text-center text-[14px] text-[#7d7591] ring-1 ring-[#ece6f6]">Nothing here yet. Generate some stickers from the Create panel.</p>}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {shown.map((g) => {
          const on = picks.includes(g.id);
          return (
            <div key={g.id} className={cn("overflow-hidden rounded-2xl bg-white ring-1", on ? "ring-[3px] ring-[#7C5CFC]" : "ring-[#ece6f6]")}>
              <button onClick={() => g.url && setZoom(g.url)} className={cn("relative flex aspect-square w-full items-center justify-center", CHECKER)}>
                {g.status === "done" && g.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={g.url} alt="" className="h-full w-full object-contain p-1.5" />
                ) : g.status === "pending" ? (
                  <span className="flex flex-col items-center gap-1 text-[12px] font-bold text-[#7C5CFC]">
                    <Loader2 className="animate-spin" /> Drawing…
                  </span>
                ) : (
                  <span className="px-3 text-center text-[12px] font-bold text-red-600">{g.error ?? "Failed"}</span>
                )}
                {on && <span className="absolute left-1.5 top-1.5 rounded-full bg-[#7C5CFC] px-2 py-0.5 text-[10.5px] font-extrabold text-white">#{picks.indexOf(g.id) + 1} on sheet</span>}
              </button>
              <div className="px-2 pt-1.5 text-[11.5px] leading-snug text-[#5f5774]">
                <span className="font-bold">{STUDIO_STYLES.find((s) => s.id === g.style)?.name ?? g.style}</span>
                {g.idea ? ` · ${g.idea}` : ""}
              </div>
              <div className="flex items-center gap-1 p-1.5">
                <button onClick={() => star(g)} disabled={g.status !== "done"} className={cn("rounded-lg p-1.5 disabled:opacity-30", g.starred ? "text-amber-500" : "text-[#b0a8c4]")} aria-label="Star">
                  <Star size={17} fill={g.starred ? "currentColor" : "none"} />
                </button>
                <button onClick={() => generate([g.idea ?? ""], { style: g.style, photoIds: g.photoIds })} className="rounded-lg p-1.5 text-[#7d7591]" title="Another version" aria-label="Another version">
                  <RefreshCw size={16} />
                </button>
                <button onClick={() => confirm("Hide this sticker?") && hide(g)} className="rounded-lg p-1.5 text-[#b0a8c4]" aria-label="Hide">
                  <Trash2 size={16} />
                </button>
                <button onClick={() => togglePick(g.id)} disabled={g.status !== "done"} className={cn("ml-auto whitespace-nowrap rounded-lg px-2 py-1.5 text-[12px] font-extrabold disabled:opacity-30", on ? "bg-[#7C5CFC] text-white" : "bg-[#f1ecfb] text-[#5a3fd6]")}>
                  {on ? <span className="flex items-center gap-1"><Check size={13} /> On sheet</span> : "+ Sheet"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const Sheet = (
    <div className="grid gap-4">
      <section>
        <h3 className="text-[13px] font-extrabold uppercase tracking-wide text-[#7d7591]">Stickers on the sheet, in order ({picks.length})</h3>
        {pickedGens.length ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {pickedGens.map((g, i) => (
              <div key={g.id} className="w-[84px] rounded-xl bg-white p-1 ring-1 ring-[#ece6f6]">
                <div className={cn("relative aspect-square rounded-lg", CHECKER)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={g.url!} alt="" className="h-full w-full object-contain" />
                  <span className="absolute left-0.5 top-0.5 rounded-full bg-[#1a1325] px-1.5 text-[10px] font-bold text-white">{i + 1}</span>
                </div>
                <div className="mt-1 flex justify-between">
                  <button onClick={() => move(g.id, -1)} className="rounded p-0.5 text-[#7d7591]" aria-label="Earlier"><ChevronLeft size={16} /></button>
                  <button onClick={() => togglePick(g.id)} className="rounded p-0.5 text-[#b0a8c4]" aria-label="Remove"><X size={15} /></button>
                  <button onClick={() => move(g.id, 1)} className="rounded p-0.5 text-[#7d7591]" aria-label="Later"><ChevronRight size={16} /></button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2 rounded-xl bg-white p-4 text-[14px] text-[#7d7591] ring-1 ring-[#ece6f6]">Tap “+ Sheet” on stickers in Results. The first one goes biggest.</p>
        )}
        <p className="mt-1.5 text-[12px] text-[#7d7591]">Fewer stickers than slots repeat to fill the sheet.</p>
      </section>
      <section>
        <h3 className="text-[13px] font-extrabold uppercase tracking-wide text-[#7d7591]">Layout</h3>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {LAYOUTS.map((l) => (
            <button key={l.id} onClick={() => edit({ layout: l.id })} className={cn("rounded-full px-3 py-1.5 text-[13px] font-bold", (cur.layout ?? "party") === l.id ? "bg-[#1a1325] text-white" : "bg-white ring-1 ring-[#ece6f6]")}>
              {l.name}
            </button>
          ))}
        </div>
      </section>
      {party && (
        <section className="grid gap-2.5">
          <div>
            <h3 className="text-[13px] font-extrabold uppercase tracking-wide text-[#7d7591]">Title <span className="normal-case">(their name, drawn as the logo)</span></h3>
            <input
              value={opts.title ?? defaultTitle(project?.name ?? "")}
              onChange={(e) => editOpts({ title: e.target.value })}
              placeholder="No title"
              className="mt-1.5 w-full rounded-xl border-2 border-[#ece6f6] bg-white px-3 py-2.5 text-[15px] font-bold outline-none focus:border-[#7C5CFC]"
            />
            <p className="mt-1 text-[11.5px] text-[#7d7591]">Leave it empty for a sheet without a title.</p>
          </div>
          <div>
            <h3 className="text-[13px] font-extrabold uppercase tracking-wide text-[#7d7591]">Theme</h3>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {PARTY_THEMES.map((t) => (
                <button key={t.id} onClick={() => editOpts({ theme: t.id })} className={cn("flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-bold", theme.id === t.id ? "bg-[#1a1325] text-white" : "bg-white ring-1 ring-[#ece6f6]")}>
                  <span className="h-3 w-3 rounded-full ring-2" style={{ background: `rgb(${t.frame.outer.join(",")})`, ["--tw-ring-color" as string]: `rgb(${t.frame.inner.join(",")})` }} />
                  {t.name}
                </button>
              ))}
            </div>
          </div>
          <div>
            <h3 className="text-[13px] font-extrabold uppercase tracking-wide text-[#7d7591]">Corner stickers</h3>
            <input
              value={opts.decor ?? ""}
              onChange={(e) => editOpts({ decor: e.target.value })}
              placeholder={theme.decor.join(", ")}
              className="mt-1.5 w-full rounded-xl border-2 border-[#ece6f6] bg-white px-3 py-2.5 text-[14px] outline-none focus:border-[#7C5CFC]"
            />
            <p className="mt-1 text-[11.5px] text-[#7d7591]">Two small things for the top corners, comma separated (e.g. scissors and a comb, a football).</p>
          </div>
        </section>
      )}
      <section className="rounded-2xl bg-white p-3 ring-1 ring-[#ece6f6]">
        <div className="flex items-center justify-center rounded-xl bg-[#f6f3fb] p-3">
          {cur.sheetUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={cur.sheetUrl} alt="Sheet preview" onClick={() => setZoom(cur.sheetUrl!)} className="max-h-[520px] w-auto cursor-zoom-in rounded-lg bg-white shadow-[0_14px_30px_rgba(40,10,80,.18)]" />
          ) : (
            <div className="py-16 text-center text-[14px] text-[#7d7591]">No preview yet. Tap “Preview sheet”.</div>
          )}
        </div>
        <div className="mt-2 text-center text-[12.5px] font-bold">{cur.final ? <span className="text-emerald-700">✓ Finalized{cur.printed ? ` · printed ${cur.printed}×` : ""}</span> : <span className="text-[#7d7591]">Draft: changes since the last preview aren&apos;t shown</span>}</div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button onClick={() => sheetAction("preview")} disabled={!!busy || !picks.length} className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#f1ecfb] text-[14.5px] font-extrabold text-[#5a3fd6] disabled:opacity-40">
            {busy === "preview" ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={15} />} Preview sheet
          </button>
          <button onClick={() => sheetAction("finalize")} disabled={!!busy || !picks.length} className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#1a1325] text-[14.5px] font-extrabold text-white disabled:opacity-40">
            {busy === "finalize" ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} {party ? "Make sheet" : "Finalize"}
          </button>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <div className="flex items-center rounded-xl ring-1 ring-[#ece6f6]">
            <button onClick={() => setCopies((c) => Math.max(1, c - 1))} className="h-11 w-9 font-bold">−</button>
            <span className="w-14 text-center text-[13.5px] font-extrabold">{copies} cop{copies > 1 ? "ies" : "y"}</span>
            <button onClick={() => setCopies((c) => Math.min(10, c + 1))} className="h-11 w-9 font-bold">+</button>
          </div>
          <button onClick={print} disabled={!!busy || !cur.final} className={cn("flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl text-[14.5px] font-extrabold text-white disabled:opacity-40", GRAD)}>
            {busy === "print" ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />} Print
          </button>
        </div>
        {party && (
          <button onClick={redrawArt} disabled={!!busy || !picks.length} className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-[12.5px] font-bold text-[#5a3fd6] disabled:opacity-40">
            <Sparkles size={14} /> Redraw the title + corner stickers
          </button>
        )}
        <p className="mt-1.5 text-center text-[11.5px] text-[#7d7591]">{party ? "The first preview draws the title and corner art (about half a minute). " : ""}Print sends it to the station queue (watch it on /booth/admin).</p>
      </section>
      <InviteMaker api={api} projectId={cur.id} projectName={cur.name} final={cur.final} />
    </div>
  );

  return (
    <main className="min-h-dvh bg-[#FBF9FE] pb-24 text-[#1a1325] lg:pb-6">
      <header className="sticky top-0 z-20 border-b border-[#ece6f6] bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1500px] items-center gap-2 px-4 py-2.5">
          <span className="hidden bg-gradient-to-br from-[#7C5CFC] to-[#FF6B9D] bg-clip-text font-display text-[20px] font-bold text-transparent sm:block">Design studio</span>
          <select value={pid ?? ""} onChange={(e) => switchProject(Number(e.target.value))} className="min-w-0 flex-1 rounded-xl border-2 border-[#ece6f6] bg-white px-2.5 py-2 text-[15px] font-bold outline-none sm:max-w-xs">
            {!projects.length && <option value="">No projects yet</option>}
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.final ? "✓ " : ""}
                {p.name}
              </option>
            ))}
          </select>
          <button onClick={newProject} className={cn("flex items-center gap-1 rounded-xl px-3 py-2 text-[14px] font-extrabold text-white", GRAD)}>
            <Plus size={16} /> New sheet
          </button>
          {inflight > 0 && <span className="hidden text-[12.5px] font-bold text-[#7C5CFC] sm:block">{inflight} sending…</span>}
        </div>
      </header>

      {error && (
        <div className="mx-auto mt-2 flex max-w-[1500px] items-start gap-2 px-4">
          <p className="flex-1 rounded-xl bg-red-50 px-3 py-2 text-[13.5px] text-red-700">{error}</p>
          <button onClick={() => setError(null)} className="p-2 text-red-400" aria-label="Dismiss"><X size={16} /></button>
        </div>
      )}

      {!project ? (
        <div className="mx-auto mt-16 max-w-md px-6 text-center">
          <div className="font-display text-[26px] font-bold">Start a sheet</div>
          <p className="mt-2 text-[15px] text-[#7d7591]">One project per gift. Everything you upload, generate and pick is saved as you go.</p>
          <button onClick={newProject} className={cn("mx-auto mt-5 flex h-12 items-center gap-2 rounded-xl px-6 text-[16px] font-extrabold text-white", GRAD)}>
            <Plus size={18} /> New sheet
          </button>
        </div>
      ) : (
        <div className="mx-auto max-w-[1500px] px-4 pt-4">
          {/* laptop: three columns; phone: one panel at a time */}
          <div className="hidden gap-5 lg:grid lg:grid-cols-[minmax(340px,1fr)_minmax(0,1.6fr)_minmax(320px,1fr)]">
            <div>{Create}</div>
            <div>{Results}</div>
            <div className="sticky top-[70px] self-start">{Sheet}</div>
          </div>
          <div className="lg:hidden">{tab === "create" ? Create : tab === "results" ? Results : Sheet}</div>
        </div>
      )}

      {project && (
        <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-[#ece6f6] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
          {(
            [
              ["create", "Create", ideas.filter((i) => i.on).length],
              ["results", "Results", pending || gens.length],
              ["sheet", "Sheet", picks.length],
            ] as const
          ).map(([id, label, n]) => (
            <button key={id} onClick={() => setTab(id)} className={cn("flex h-14 flex-col items-center justify-center text-[13px] font-extrabold", tab === id ? "text-[#7C5CFC]" : "text-[#7d7591]")}>
              {label}
              <span className="text-[11px] font-bold opacity-70">{id === "results" && pending ? `${pending} drawing` : n}</span>
            </button>
          ))}
        </nav>
      )}

      {toast && <div className="fixed bottom-20 left-1/2 z-40 -translate-x-1/2 rounded-full bg-[#1a1325] px-4 py-2 text-[13.5px] font-bold text-white shadow-lg lg:bottom-6">{toast}</div>}
      {zoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" onClick={() => setZoom(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoom} alt="" className={cn("max-h-full max-w-full rounded-xl", CHECKER)} />
        </div>
      )}
    </main>
  );
}
