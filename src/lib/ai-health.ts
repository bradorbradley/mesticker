import { isEmpty, isRefusal } from "@/lib/admin/home-math";
import { readDoc, writeDoc } from "@/lib/queue-signal";

/**
 * Did the drawing service answer last time, or is its credit gone? None of them tells us a balance, so
 * this is the owner's warning light in /admin: the last success and the last refusal of each, kept in R2
 * (never the database). Written now and then, never waited for, and it can't break a drawing.
 */
export type AiName = "openai" | "google" | "fal";
export interface AiHealth { okAt: string | null; badAt: string | null; empty: boolean; why: string | null }

const key = (n: AiName) => `sys/admin-ai-${n}.json`;
const NONE: AiHealth = { okAt: null, badAt: null, empty: false, why: null };
const last = new Map<AiName, { ok: boolean; at: number }>();
const EVERY_MS = 10 * 60_000;

export const readAi = async (n: AiName): Promise<AiHealth> => ({ ...NONE, ...((await readDoc<AiHealth>(key(n)).catch(() => null)) ?? {}) });

export function noteAi(n: AiName, error?: unknown): void {
  const why = error == null ? null : (error instanceof Error ? error.message : String(error)).slice(0, 200);
  if (why && !isEmpty(why) && isRefusal(why)) return;
  const was = last.get(n), ok = !why;
  if (was && was.ok === ok && Date.now() - was.at < EVERY_MS) return;
  last.set(n, { ok, at: Date.now() });
  void (async () => {
    const h = await readAi(n), now = new Date().toISOString();
    await writeDoc(key(n), ok ? { ...h, okAt: now } : { ...h, badAt: now, empty: isEmpty(why!), why });
  })().catch(() => {});
}
