/**
 * Delete a guest for good: their rows AND their image files (originals, stickers, sheets, and the small
 * w320/w480/w800 copies). Pages share files (a sheet sent to a friend is copied row by row, versions reuse
 * stickers, printed orders point at them), so a file goes only when nothing else in the database mentions it.
 *
 * No imports from the app here, so it runs in tests with a fake store; the real one is guest-delete-store.ts.
 */

export interface Scope { owners: string[]; orders: string[] }

export interface GuestStore {
  /** their owner ids and booth/page order ids; null when there's no such guest */
  scope(guestId: string): Promise<Scope | null>;
  /** every row of theirs that would go, as text, per table */
  rows(s: Scope): Promise<Record<string, string[]>>;
  /** which of these file keys are mentioned anywhere outside this scope's rows (null: anywhere at all) */
  usedKeys(keys: string[], s: Scope | null): Promise<Set<string>>;
  /** in one go: remember these files as waiting to be deleted, and delete the rows */
  deleteRows(s: Scope, files: string[]): Promise<void>;
  /** files still waiting (an earlier storage error) */
  waiting(limit: number): Promise<string[]>;
  /** these are dealt with; those failed and keep waiting */
  settle(done: string[], failed: Map<string, string>): Promise<void>;
  /** delete stored files and their small copies; returns the ones that failed, with why. Must not throw per file. */
  removeFiles(ids: string[]): Promise<Map<string, string>>;
}

export interface FileReport { removed: number; kept: number; failed: number }
export type DeleteReport =
  | { found: false }
  | { found: true; done: boolean; rows: Record<string, number>; files: FileReport; /** links we don't recognise as our own stored files: left alone */ skipped: number };

/** The random part of a stored file's name (`<kind>-<time>-<12 hex>.<ext>`): how we look for other uses of it. */
export const fileKey = (id: string): string | null => id.match(/-([0-9a-f]{12})\.[a-z0-9]{3,4}$/)?.[1] ?? null;

/** The stored files a piece of text links to, and how many image links aren't recognisably ours. */
export function filesIn(text: string): { ids: string[]; skipped: number } {
  const all = new Set([...text.matchAll(/\/api\/images\/([\w.-]{6,80})/g)].map((m) => m[1]));
  const ids = [...all].filter(fileKey);
  const blobs = new Set(text.match(/[\w.-]+\.blob\.vercel-storage\.com\/[\w.%-]+/g) ?? []);
  return { ids, skipped: all.size - ids.length + blobs.size };
}

const split = (ids: string[], used: Set<string>) => ({
  free: ids.filter((id) => !used.has(fileKey(id)!)),
  kept: ids.filter((id) => used.has(fileKey(id)!)),
});
const keysOf = (ids: string[]) => ids.map((id) => fileKey(id)!);

/** Delete the files nothing mentions any more; the rest stay. A storage error leaves that file waiting for a retry. */
async function sweep(ids: string[], store: GuestStore): Promise<FileReport> {
  if (!ids.length) return { removed: 0, kept: 0, failed: 0 };
  // asked again after the rows are gone: someone may have been given a copy in between
  const { free, kept } = split(ids, await store.usedKeys(keysOf(ids), null));
  let failed: Map<string, string>;
  try {
    failed = free.length ? await store.removeFiles(free) : new Map();
  } catch (e) {
    failed = new Map(free.map((id) => [id, e instanceof Error ? e.message : String(e)]));
  }
  await store.settle([...kept, ...free.filter((id) => !failed.has(id))], failed);
  return { removed: free.length - failed.size, kept: kept.length, failed: failed.size };
}

/** What deleting this guest removes; it only happens with `confirm`. */
export async function deleteGuest(guestId: string, store: GuestStore, confirm: boolean): Promise<DeleteReport> {
  const scope = await store.scope(guestId);
  if (!scope) return { found: false };
  const texts = await store.rows(scope);
  const rows = Object.fromEntries(Object.entries(texts).map(([t, r]) => [t, r.length]).filter(([, n]) => n));
  const { ids, skipped } = filesIn(Object.values(texts).flat().join("\n"));
  if (!confirm) {
    const { free, kept } = split(ids, ids.length ? await store.usedKeys(keysOf(ids), scope) : new Set());
    return { found: true, done: false, rows, files: { removed: free.length, kept: kept.length, failed: 0 }, skipped };
  }
  await store.deleteRows(scope, ids);
  let files: FileReport;
  try {
    files = await sweep(ids, store);
  } catch (e) {
    // the rows are gone; the files are on the waiting list, so a retry can finish
    console.error("[guest-delete] files not finished:", e);
    files = { removed: 0, kept: 0, failed: ids.length };
  }
  console.log(`[guest-delete] ${guestId}`, JSON.stringify({ rows, files, skipped }));
  return { found: true, done: true, rows, files, skipped };
}

/** Try the files again that storage refused earlier. */
export async function retryFiles(store: GuestStore, limit = 500): Promise<FileReport> {
  const files = await sweep(await store.waiting(limit), store);
  console.log("[guest-delete] retry", JSON.stringify(files));
  return files;
}
