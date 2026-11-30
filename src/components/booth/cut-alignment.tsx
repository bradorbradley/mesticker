"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Cut alignment: line the knife up with the print.
 *
 * 1. Print the alignment test sheet (5 squares with rulers). It's cut with the correction
 *    already saved, so the rulers read what is still off.
 * 2. Read where the cut crossed the ruler above a square and the one left of it.
 * 3. Add those readings: every sheet after that is cut with the new correction.
 *
 * Reading again after a fix should give 0 and 0.
 */
type Align = { downMm: number; rightMm: number; updatedAt: string | null };
type Api = (path: string, init?: RequestInit) => Promise<Record<string, unknown>>;

const fmt = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
const describe = (a: Align) => {
  if (!a.downMm && !a.rightMm) return "No correction yet: the knife follows the print as sent.";
  const parts = [];
  if (a.downMm) parts.push(`${fmt(Math.abs(a.downMm))} mm ${a.downMm > 0 ? "up" : "down"}`);
  if (a.rightMm) parts.push(`${fmt(Math.abs(a.rightMm))} mm ${a.rightMm > 0 ? "left" : "right"}`);
  return `Cuts are moved ${parts.join(" and ")} to meet the print.`;
};

export default function CutAlignment({
  api,
  say,
  printTest,
  canPrint,
}: {
  api: Api;
  say: (line: string) => void;
  /** prints the test sheet on the printer this page holds; reports progress */
  printTest: (onText: (text: string) => void) => Promise<void>;
  /** this page holds a printer */
  canPrint: boolean;
}) {
  const [align, setAlign] = useState<Align | null>(null);
  const [down, setDown] = useState("0");
  const [right, setRight] = useState("0");
  const [printing, setPrinting] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const a = await api("/api/booth/alignment");
      setAlign({ downMm: Number(a.downMm) || 0, rightMm: Number(a.rightMm) || 0, updatedAt: (a.updatedAt as string) ?? null });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [api]);
  useEffect(() => {
    load();
  }, [load]);

  const save = async (next: { downMm: number; rightMm: number }) => {
    setSaving(true);
    setError("");
    try {
      const a = await api("/api/booth/alignment", { method: "POST", body: JSON.stringify(next) });
      const saved = { downMm: Number(a.downMm) || 0, rightMm: Number(a.rightMm) || 0, updatedAt: (a.updatedAt as string) ?? null };
      setAlign(saved);
      setDown("0");
      setRight("0");
      say(`Cut alignment saved: ${describe(saved)}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const readDown = Number(down);
  const readRight = Number(right);
  const readingOk = Number.isFinite(readDown) && Number.isFinite(readRight) && Math.abs(readDown) <= 5 && Math.abs(readRight) <= 5;
  const nothingRead = readDown === 0 && readRight === 0;

  const print = async () => {
    if (!window.confirm("Print the alignment test? It uses 1 sheet.")) return;
    setError("");
    setPrinting("Getting the test sheet ready");
    try {
      await printTest(setPrinting);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPrinting(null);
    }
  };

  const field = "w-20 rounded-lg border border-neutral-300 px-2 py-2 text-right text-base";
  const btn = "rounded-xl px-4 py-3 text-base font-semibold disabled:opacity-40";

  return (
    <section className="space-y-3 rounded-2xl border border-neutral-200 p-4 text-sm">
      <div>
        <h2 className="font-bold">Cut alignment</h2>
        <p className="text-neutral-600">{align ? describe(align) : "Checking…"}</p>
      </div>

      <div className="space-y-1">
        <p>
          <b>1.</b> Print the test sheet: five squares, each with a ruler above it and one to its left.
        </p>
        <button className={`${btn} w-full bg-violet-600 text-white`} disabled={!canPrint || !!printing} onClick={print}>
          {printing ?? "Print alignment test (1 sheet)"}
        </button>
        {!canPrint && <p className="text-xs text-neutral-500">Connect the printer on this device first.</p>}
      </div>

      <div className="space-y-2">
        <p>
          <b>2.</b> Look at any square. Read the number where the cut line crosses each ruler (red 0 means spot on). All five should read about the same.
        </p>
        <label className="flex items-center justify-between gap-3">
          <span>
            Ruler above the square
            <br />
            <span className="text-xs text-neutral-500">plus = cut is low, minus = cut is high</span>
          </span>
          <input className={field} type="number" inputMode="decimal" step="0.5" min="-5" max="5" value={down} onChange={(e) => setDown(e.target.value)} />
        </label>
        <label className="flex items-center justify-between gap-3">
          <span>
            Ruler left of the square
            <br />
            <span className="text-xs text-neutral-500">plus = cut is to the right, minus = to the left</span>
          </span>
          <input className={field} type="number" inputMode="decimal" step="0.5" min="-5" max="5" value={right} onChange={(e) => setRight(e.target.value)} />
        </label>
      </div>

      <div className="space-y-1">
        <p>
          <b>3.</b> Save. Every sheet after this is cut to match. Print the test again to check: both rulers should read 0.
        </p>
        <button
          className={`${btn} w-full bg-pink-600 text-white`}
          disabled={!align || saving || !readingOk || nothingRead}
          onClick={() => align && save({ downMm: align.downMm + readDown, rightMm: align.rightMm + readRight })}
        >
          {saving ? "Saving…" : "Save correction"}
        </button>
        {align && (align.downMm !== 0 || align.rightMm !== 0) && (
          <button
            className="text-xs underline"
            disabled={saving}
            onClick={() => window.confirm("Remove the correction? Cuts go back to following the print as sent.") && save({ downMm: 0, rightMm: 0 })}
          >
            Reset to no correction
          </button>
        )}
      </div>

      {error && <p className="text-red-600">{error}</p>}
    </section>
  );
}
