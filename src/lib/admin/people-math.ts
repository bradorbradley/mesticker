/** Who our people are, put together from what each table knows. No imports, so it's tested on its own. */

export interface Person {
  /** their guest record, or "order:<id>" for a page nobody has put a name on yet */
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  instagram: string | null;
  /** the owner's own account */
  you: boolean;
  /** where they came from: party names, "Website", "Instagram", "Gift" */
  from: string[];
  /** sheets made for them (each sheet once, however many versions) */
  sheets: number;
  /** paid orders, the sheets on them, and what they paid in cents */
  orders: number;
  bought: number;
  spent: number;
  firstAt: string;
  lastAt: string;
  preview: string | null;
  /** the newest page they have (its order id) */
  page: string | null;
  pages: number;
}

export interface RawPeople {
  guests: { id: string; name: string | null; email: string | null; phone: string | null; instagram: string | null; at: string }[];
  creations: { orderId: string; guestId: string | null; event: string; sheets: number; preview: string | null; at: string }[];
  /** sheets per owner ("<guest id>" or "order:<id>") */
  sheets: { owner: string; n: number; preview: string | null; at: string }[];
  mail: { owner: string; orderId: string; cents: number; sheets: number; at: string }[];
  booth: { orderId: string; sheets: number; at: string }[];
  /** the name an Instagram chat gave, by page */
  chats: { orderId: string; name: string | null; handle: string | null }[];
}

export function people(raw: RawPeople, eventName: (slug: string) => string, price: (sheets: number) => number, isOwner: (email: string | null) => boolean): Person[] {
  const by = new Map<string, Person>();
  const ownerOf = new Map(raw.creations.map((c) => [c.orderId, c.guestId ?? `order:${c.orderId}`]));
  const seen = (p: Person, at: string) => {
    if (at < p.firstAt) p.firstAt = at;
    if (at > p.lastAt) p.lastAt = at;
  };
  const get = (id: string, at: string): Person => {
    let p = by.get(id);
    if (!p) by.set(id, (p = { id, name: null, email: null, phone: null, instagram: null, you: false, from: [], sheets: 0, orders: 0, bought: 0, spent: 0, firstAt: at, lastAt: at, preview: null, page: null, pages: 0 }));
    return p;
  };
  // what's on a page belongs to whoever the page belongs to now
  const whose = (owner: string, orderId?: string) => {
    if (by.has(owner)) return owner;
    const viaPage = ownerOf.get(owner.startsWith("order:") ? owner.slice(6) : orderId ?? "");
    return viaPage ?? owner;
  };

  for (const g of raw.guests) Object.assign(get(g.id, g.at), { name: g.name, email: g.email, phone: g.phone, instagram: g.instagram, you: isOwner(g.email) });
  for (const c of [...raw.creations].sort((a, b) => b.at.localeCompare(a.at))) {
    const p = get(c.guestId ?? `order:${c.orderId}`, c.at);
    seen(p, c.at);
    p.page ??= c.orderId;
    p.pages++;
    p.preview ??= c.preview;
    const from = eventName(c.event);
    if (!p.from.includes(from)) p.from.push(from);
    if (c.event !== "web" && c.event !== "gift" && c.event !== "instagram" && c.sheets > 0) p.sheets++;
  }
  const newest = new Map<Person, string>();
  for (const s of raw.sheets) {
    const p = get(whose(s.owner), s.at);
    seen(p, s.at);
    p.sheets += s.n;
    if (s.preview && s.at > (newest.get(p) ?? "")) {
      newest.set(p, s.at);
      p.preview = s.preview;
    }
  }
  for (const o of raw.mail) {
    const p = get(whose(o.owner, o.orderId), o.at);
    seen(p, o.at);
    p.spent += o.cents;
    p.bought += o.sheets;
    p.orders++;
  }
  for (const o of raw.booth) {
    const owner = ownerOf.get(o.orderId);
    if (!owner) continue; // made on the booth's own screen and never claimed: nobody to put it under
    const p = get(owner, o.at);
    seen(p, o.at);
    p.spent += price(o.sheets);
    p.bought += o.sheets;
    p.orders++;
  }
  for (const c of raw.chats) {
    const p = by.get(ownerOf.get(c.orderId) ?? "");
    if (!p) continue;
    p.name ??= c.name;
    p.instagram ??= c.handle;
  }
  return [...by.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

/** Somebody we can tell apart from a visitor who never left a name. */
export const isKnown = (p: Person) => !!(p.name || p.email || p.phone || p.instagram);

export type PeopleSort = "recent" | "spent" | "sheets";
export function findPeople(all: Person[], q: string, sort: PeopleSort, who: "known" | "buyers" | "unknown"): Person[] {
  const words = q.trim().toLowerCase().replace(/^@/, "");
  const hit = (p: Person) => !words || [p.name, p.email, p.phone, p.instagram, ...p.from].some((x) => x?.toLowerCase().includes(words));
  const in_ = (p: Person) => (who === "unknown" ? !isKnown(p) : who === "buyers" ? p.orders > 0 : isKnown(p));
  const by = { recent: (a: Person, b: Person) => b.lastAt.localeCompare(a.lastAt), spent: (a: Person, b: Person) => b.spent - a.spent, sheets: (a: Person, b: Person) => b.sheets - a.sheets }[sort];
  return all.filter((p) => in_(p) && hit(p)).sort((a, b) => by(a, b) || b.lastAt.localeCompare(a.lastAt));
}
