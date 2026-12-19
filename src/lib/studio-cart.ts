import { getCreation, getGuest, hasEmail } from "@/lib/guests";
import { getOrder, type QueueItem } from "@/lib/booth-queue";
import { MAX_SHEETS, sheetTotal } from "@/lib/studio-price";
import { getStudioSheet } from "@/lib/studio";
import { deckLook } from "@/lib/studio-themes";
import { getGift, type Gift } from "@/lib/gifts";
import { sheetExtras } from "@/lib/me-account";
import { styleById } from "@/lib/sticker-styles";

export const okUrl = (u: unknown): u is string => {
  try {
    const x = new URL(String(u));
    return x.protocol === "https:" && (x.hostname === "mesticker.fun" || x.hostname.endsWith(".mesticker.fun") || x.hostname.endsWith(".public.blob.vercel-storage.com"));
  } catch {
    return false;
  }
};
export type Line =
  | { party: string; qty: number } // a sheet from the booth, reprinted exactly
  | { sheet: number; qty: number; items?: unknown; preview?: unknown }; // a sheet made on the page

/** One sheet's stickers, checked: inside the printable area (unless the owner laid it out), our images only. */
function cleanItems(raw: unknown, ownerLaidOut = false): QueueItem[] | null {
  const list = Array.isArray(raw) ? raw.slice(0, 16) : [];
  const out: QueueItem[] = [];
  for (const it of list as Record<string, unknown>[]) {
    const n = Number(it.n), x = Number(it.x), y = Number(it.y), w = Number(it.w), h = Number(it.h);
    if (!okUrl(it.url) || ![n, x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
    if (!ownerLaidOut && (x < 0 || y < 0 || x + w > 3.95 || y + h > 6.75)) return null;
    out.push({ n, url: it.url, x, y, w, h, ...(it.brand ? { brand: true } : {}) });
  }
  return out.filter((i) => !i.brand).length ? out : null;
}


export interface BuiltCart { items: QueueItem[]; lines: { label: string; preview: string | null; qty: number }[]; frame: string | null; sheets: number; amount: number; gift: Gift | null }

/** A guest's bag of sheets, checked and expanded into print items (one printed page per copy). */
export async function buildCart(o: { orderId: string; ownerId: string; guestId: string | null }, cart: Line[]): Promise<BuiltCart | { error: string; status: number }> {
  // a gift or invite page: its first sheet may be free, and an invite's designed sheet prints with its trim
  const gift = await getGift(o.orderId).catch(() => null);

  // every copy of every sheet, in order; sheet index s is the printed page
  const items: QueueItem[] = [];
  const lines: { label: string; preview: string | null; qty: number }[] = [];
  let frame: string | null = null;
  let sheetFrame: string | null = null;
  let count = 0;
  for (const line of cart.slice(0, MAX_SHEETS)) {
    const qty = Math.max(1, Math.min(MAX_SHEETS, Math.floor(Number(line.qty) || 1)));
    let sheetItems: QueueItem[] | null = null;
    let label = "Sheet";
    let preview: string | null = null;
    let lineFrame: string | null = null;
    if ("party" in line) {
      // only the guest's own booth sheets
      const original = await getCreation(String(line.party));
      const sameEmail = async () => {
        if (!original?.guestId || !o.guestId) return false;
        const [a, b] = await Promise.all([getGuest(original.guestId), getGuest(o.guestId)]);
        return !!a && !!b && hasEmail(a.email) && a.email.toLowerCase() === b.email.toLowerCase();
      };
      const mine = original && (original.orderId === o.orderId || (o.guestId && original.guestId === o.guestId) || (await sameEmail()));
      const queued = mine ? await getOrder(original.orderId) : null;
      if (!queued) return { error: "Couldn't find your party sheet, message us and we'll sort it", status: 404 };
      sheetItems = queued.items.filter((it) => (it.sheet ?? 0) === 0).map((it) => ({ ...it, sheet: undefined }));
      frame = queued.frame ?? frame;
      lineFrame = queued.frame ?? null;
      label = "Party sheet";
      preview = original?.sheets[0] ?? null;
    } else {
      const sheet = await getStudioSheet(Number(line.sheet), o.ownerId, o.orderId);
      if (!sheet) return { error: "Couldn't find that sheet", status: 404 };
      // the layout the server made when the sheet was finished (the phone's copy only as a fallback)
      const invited = !!gift?.sheetId && sheet.id === gift.sheetId;
      sheetItems = sheet.items?.length ? cleanItems(sheet.items, invited || sheet.look === "gift") : cleanItems(line.items);
      label = sheet.label ?? styleById(sheet.look)?.name ?? deckLook(sheet.look)?.name ?? "Sheet";
      // a party-template sheet prints with its trim
      lineFrame = (invited && gift?.frame) || ((await sheetExtras(sheet.id).catch(() => null))?.frame ?? null);
      sheetFrame ??= lineFrame;
      preview = sheet.sheetUrl ?? (okUrl(line.preview) ? line.preview : null);
    }
    if (!sheetItems) return { error: "Something's off with a sheet, try again", status: 400 };
    // each printed page remembers its own trim, so a mixed bag prints every sheet with the right one
    for (let c = 0; c < qty && count < MAX_SHEETS; c++, count++) items.push(...sheetItems.map((it) => ({ ...it, sheet: count, frame: lineFrame })));
    lines.push({ label, preview, qty });
  }
  // the event's trim only fits booth sheets, an invite's trim only its designed sheet; a mixed bag prints without one
  if (gift?.sheetId && gift.frame && cart.every((l) => "sheet" in l && Number(l.sheet) === gift.sheetId)) frame = gift.frame;
  else if (cart.every((l) => "sheet" in l) && sheetFrame) frame = sheetFrame;
  else if (!cart.every((l) => "party" in l)) frame = null;
  const sheets = count;
  const amount = sheetTotal(sheets);
  return { items, lines, frame, sheets, amount, gift };
}
