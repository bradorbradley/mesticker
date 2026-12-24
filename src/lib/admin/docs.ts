import { readDoc, writeDoc } from "@/lib/queue-signal";
import { r2On } from "@/lib/r2";

/** The admin's few small documents (phones, alert settings, skipped failures, cached numbers): R2, never the database. In memory without R2 (local dev). */
const mem = () => ((globalThis as { __adminDocs?: Map<string, unknown> }).__adminDocs ??= new Map());
const key = (name: string) => `sys/admin-${name}.json`;

export async function getDoc<T>(name: string): Promise<T | null> {
  if (!r2On()) return (mem().get(name) as T) ?? null;
  return readDoc<T>(key(name));
}
export async function putDoc(name: string, doc: unknown) {
  if (!r2On()) return void mem().set(name, doc);
  await writeDoc(key(name), doc);
}
