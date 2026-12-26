import type { PartyTheme, RGB } from "@/lib/party-themes";

/**
 * The trim around a sheet, as an SVG: the same place and thickness every time (so the stickers never
 * meet it), in one of these patterns, in the theme's colours. Client-safe: the page draws the same
 * trim while a sheet fills in. "dots" is the original one.
 */
export const TRIMS = ["dots", "stripes", "gingham", "scallops", "stars", "hearts", "confetti", "zigzag", "waves", "rainbow", "film", "flowers", "bunting"] as const;
export type Trim = (typeof TRIMS)[number];
export const isTrim = (t: unknown): t is Trim => TRIMS.includes(t as Trim);
/** What the art director reads when it picks. */
export const TRIM_GUIDE = "dots (polka dots), stripes (candy stripes), gingham (picnic checks), scallops (lacy, sweet), stars (stage, night, hero), hearts (love, family), confetti (party), zigzag (energy, sport, 90s), waves (water, beach, music), rainbow (retro bands), film (movies, city, cool), flowers (garden, spring), bunting (fair, celebration)";

const W = 1170, H = 2010;
const rgb = ([r, g, b]: RGB) => `rgb(${r},${g},${b})`;
const n1 = (v: number) => Math.round(v * 10) / 10;

/** Points spread evenly around a rounded rectangle `d` px in from the edge, with the way out (angle, degrees). */
function around(d: number, r: number, step: number, even = false): { x: number; y: number; out: number; i: number }[] {
  const w = W - 2 * d - 2 * r, h = H - 2 * d - 2 * r, q = (Math.PI * r) / 2, total = 2 * (w + h + 2 * q);
  let n = Math.round(total / step);
  if (even && n % 2) n++;
  return Array.from({ length: n }, (_, i) => {
    let s = (i * total) / n;
    const x0 = d, y0 = d, x1 = W - d, y1 = H - d;
    const arc = (cx: number, cy: number, from: number) => {
      const a = from + (s / q) * 90, t = (a * Math.PI) / 180;
      return { x: cx + r * Math.cos(t), y: cy + r * Math.sin(t), out: a, i };
    };
    if (s < w) return { x: x0 + r + s, y: y0, out: -90, i };
    if ((s -= w) < q) return arc(x1 - r, y0 + r, -90);
    if ((s -= q) < h) return { x: x1, y: y0 + r + s, out: 0, i };
    if ((s -= h) < q) return arc(x1 - r, y1 - r, 0);
    if ((s -= q) < w) return { x: x1 - r - s, y: y1, out: 90, i };
    if ((s -= w) < q) return arc(x0 + r, y1 - r, 90);
    if ((s -= q) < h) return { x: x0, y: y1 - r - s, out: 180, i };
    s -= h;
    return arc(x0 + r, y0 + r, 180);
  });
}
const ring = (d: number, width: number, stroke: string) => `<rect x="${d}" y="${d}" width="${W - 2 * d}" height="${H - 2 * d}" rx="${52 - d}" fill="none" stroke="${stroke}" stroke-width="${width}"/>`;
const poly = (pts: { x: number; y: number }[]) => pts.map((p) => `${n1(p.x)},${n1(p.y)}`).join(" ");
const at = (p: { x: number; y: number; out: number }, shape: string, turn = 90) => `<use href="#s" transform="translate(${n1(p.x)} ${n1(p.y)}) rotate(${n1(p.out + turn)})"/>`.replace("#s", shape);

const STAR = "M0-11 3.2-3.6 11-3 5 2.2 7 10 0 5.8-7 10-5 2.2-11-3-3.2-3.6Z";
const HEART = "M0 10C-14 0-11-10-5-10-2-10 0-7 0-5 0-7 2-10 5-10 11-10 14 0 0 10Z";

export function trimSvg(theme: Pick<PartyTheme, "frame" | "trim">): string {
  const outer = rgb(theme.frame.outer), inner = rgb(theme.frame.inner), light = rgb(theme.frame.light), dot = rgb(theme.frame.dot);
  const wrap = (body: string, defs = "") => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${defs ? `<defs>${defs}</defs>` : ""}${body}</svg>`;
  const band = ring(21, 30, outer), edge = ring(40, 5, inner); // 6 to 36 px, then a thin line to 42.5
  const pattern = (size: number, body: string, turn = 0) => `<pattern id="p" width="${size}" height="${size}" patternUnits="userSpaceOnUse" patternTransform="rotate(${turn})">${body}</pattern>`;
  const stamps = (shape: string, step: number, colours = [dot]) => {
    const defs = colours.map((c, i) => `<path id="s${i}" d="${shape}" fill="${c}"/>`).join("");
    return wrap(band + edge + around(21, 31, step).map((p) => at(p, `#s${p.i % colours.length}`)).join(""), defs);
  };
  switch (theme.trim) {
    case "stripes": return wrap(ring(21, 30, "url(#p)") + edge, pattern(44, `<rect width="44" height="44" fill="${outer}"/><rect width="20" height="44" fill="${light}"/>`, 45));
    case "gingham": return wrap(ring(21, 30, "#fff") + ring(21, 30, "url(#p)") + ring(39, 4, outer), pattern(30, `<rect width="15" height="30" y="0" fill="${outer}" fill-opacity=".5"/><rect width="30" height="15" fill="${outer}" fill-opacity=".5"/><rect width="15" height="15" fill="${outer}"/>`));
    case "scallops": return wrap(around(28, 24, 30).map((p) => `<circle cx="${n1(p.x)}" cy="${n1(p.y)}" r="17" fill="${outer}"/>`).join("") + ring(17, 22, outer) + around(28, 24, 30).map((p) => `<circle cx="${n1(p.x)}" cy="${n1(p.y)}" r="5.5" fill="${dot}"/>`).join("") + ring(11, 4, inner));
    case "stars": return stamps(STAR, 52, [dot, dot, light]);
    case "hearts": return stamps(HEART, 48, [dot, light]);
    case "confetti": {
      const c = [dot, inner, light, dot];
      return wrap(band + edge + around(21, 31, 17).map((p) => {
        // scattered, but the same every time
        const k = (p.i * 7919) % 97, off = ((k % 5) - 2) * 4.6, t = (p.out * Math.PI) / 180, x = p.x + off * Math.cos(t), y = p.y + off * Math.sin(t);
        return k % 3 ? `<rect x="${n1(x - 5)}" y="${n1(y - 2.5)}" width="10" height="5" rx="1.5" fill="${c[k % 4]}" transform="rotate(${(k * 37) % 180} ${n1(x)} ${n1(y)})"/>` : `<circle cx="${n1(x)}" cy="${n1(y)}" r="3.6" fill="${c[k % 4]}"/>`;
      }).join(""));
    }
    case "zigzag": {
      const a = around(21, 31, 25, true), pts = a.map((p) => { const t = (p.out * Math.PI) / 180, k = p.i % 2 ? 9 : -9; return { x: p.x - k * Math.cos(t), y: p.y - k * Math.sin(t) }; });
      return wrap(band + `<polygon points="${poly(pts)}" fill="none" stroke="${dot}" stroke-width="6.5" stroke-linejoin="round"/>` + edge);
    }
    case "waves": {
      const wave = (d: number, amp: number) => around(d, 52 - d, 6).map((p, _, all) => {
        const t = (p.out * Math.PI) / 180, turns = Math.round((all.length * 6) / 62), k = amp * Math.sin((p.i / all.length) * turns * 2 * Math.PI);
        return { x: p.x + k * Math.cos(t), y: p.y + k * Math.sin(t) };
      });
      return wrap(ring(17, 22, outer) + `<polygon points="${poly(wave(29, 6))}" fill="none" stroke="${outer}" stroke-width="16"/><polygon points="${poly(wave(27, 6))}" fill="none" stroke="${inner}" stroke-width="6"/><polygon points="${poly(wave(15, 3))}" fill="none" stroke="${light}" stroke-width="3.5"/>`);
    }
    case "rainbow": return wrap(ring(11, 11, outer) + ring(21, 9.5, inner) + ring(30, 9.5, light) + ring(39, 8, outer));
    case "film": return wrap(band + edge + around(21, 31, 34).map((p) => `<rect x="${n1(p.x - 8)}" y="${n1(p.y - 8)}" width="16" height="16" rx="4" fill="${dot}" transform="rotate(${n1(p.out)} ${n1(p.x)} ${n1(p.y)})"/>`).join(""));
    case "flowers": {
      const petals = [0, 72, 144, 216, 288].map((a) => `<circle cx="${n1(6.6 * Math.cos((a * Math.PI) / 180))}" cy="${n1(6.6 * Math.sin((a * Math.PI) / 180))}" r="5"/>`).join("");
      const flower = (id: string, c: string) => `<g id="${id}"><g fill="${c}">${petals}</g><circle r="4" fill="${inner}"/></g>`;
      return wrap(band + edge + around(21, 31, 28, true).map((p) => (p.i % 2 ? `<circle cx="${n1(p.x)}" cy="${n1(p.y)}" r="2.8" fill="${dot}"/>` : at(p, p.i % 4 ? "#s1" : "#s0"))).join(""), flower("s0", dot) + flower("s1", light));
    }
    case "bunting": {
      const c = [outer, inner, light];
      return wrap(around(17, 35, 40).filter((p) => p.out % 90 === 0).map((p) => `<path d="M-17-3H17L0 27Z" fill="${c[p.i % 3]}" transform="translate(${n1(p.x)} ${n1(p.y)}) rotate(${n1(p.out + 90)})"/>`).join("") + ring(13, 14, outer) + ring(13, 3.5, dot));
    }
    default: {
      const dots: string[] = [];
      for (let x = 60; x < W - 40; x += 78) for (const cy of [19, H - 20]) dots.push(`<circle cx="${x}" cy="${cy}" r="6"/>`);
      for (let y = 70; y < H - 50; y += 78) for (const cx of [19, W - 20]) dots.push(`<circle cx="${cx}" cy="${y}" r="6"/>`);
      return wrap(`<rect x="19" y="19" width="${W - 38}" height="${H - 38}" rx="33" fill="none" stroke="${outer}" stroke-width="26"/><rect x="34.5" y="34.5" width="${W - 69}" height="${H - 69}" rx="27.5" fill="none" stroke="${inner}" stroke-width="5"/><rect x="41.5" y="41.5" width="${W - 83}" height="${H - 83}" rx="22.5" fill="none" stroke="${light}" stroke-width="3"/><g fill="${dot}">${dots.join("")}</g>`);
    }
  }
}
