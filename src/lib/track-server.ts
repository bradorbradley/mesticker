/** The one funnel event the server sends: a paid order, once (the caller holds the once-only claim). */
const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[^\w .:-]/g, "").slice(0, n) : "");

/** What the page says about the visitor, as Stripe metadata (no names, no page key). */
export function trackMeta(t: unknown): Record<string, string> {
  const r = (t && typeof t === "object" ? t : {}) as { id?: unknown; utm?: unknown; internal?: unknown; look?: unknown };
  const id = clip(r.id, 80);
  if (!id) return {};
  const utm = clip(r.utm, 100), look = clip(r.look, 30);
  return { ph_id: id, ...(utm ? { ph_utm: utm } : {}), ...(look ? { ph_look: look } : {}), ...(r.internal === true ? { ph_internal: "1" } : {}) };
}

export async function trackPaid(o: { meta: Record<string, string> | null | undefined; amount: number; sheets: number; reorder: boolean; fallbackId: string }) {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) return;
  const m = o.meta ?? {};
  const internal = m.ph_internal === "1" || process.env.VERCEL_ENV !== "production";
  try {
    const r = await fetch(`${(process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com").replace(/\/$/, "")}/i/v0/e/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: key,
        event: "order_paid",
        distinct_id: m.ph_id || o.fallbackId,
        properties: {
          $process_person_profile: false,
          $geoip_disable: true, // this is our server's address, not theirs
          surface: "guest_page",
          sheets: o.sheets,
          amount: o.amount / 100,
          reorder: o.reorder,
          ...(m.ph_look ? { look: m.ph_look } : {}),
          ...(m.ph_utm ? { first_utm_source: m.ph_utm } : {}),
          ...(internal ? { internal: true } : {}),
        },
      }),
      signal: AbortSignal.timeout(3000),
    });
    if (!r.ok) console.error("[track] order_paid", r.status);
  } catch (e) {
    console.error("[track] order_paid", (e as Error).message);
  }
}
