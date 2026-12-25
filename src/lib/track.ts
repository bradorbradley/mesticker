import posthog from "posthog-js";
import { cleanProps, isPrivatePage, surfaceOf } from "@/lib/track-url";
import { styleById } from "@/lib/sticker-styles";

/**
 * PostHog, started once from instrumentation-client.ts. The funnel is five events:
 * photo_added → sheet_made → checkout_opened → order_paid (sent by the server, src/lib/track-server.ts),
 * and booking_requested. Only page views and these are sent: no photos, names, emails, phone numbers
 * or typed ideas, no click capture, no recordings. Every address is cleaned (src/lib/track-url.ts).
 */
export type FunnelEvent = "photo_added" | "sheet_made" | "checkout_opened" | "booking_requested" | "order_paid";
export interface FunnelProps { look?: string; sheets?: number; amount?: number; version?: boolean }

const OWN = "ms_internal"; // set on the owner's devices, so their own use can be left out
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch {} };
const on = () => typeof window !== "undefined" && !!process.env.NEXT_PUBLIC_POSTHOG_KEY;

/** Ours, not a customer: a device that has opened the owner's pages (or any link with ?internal=1), and every preview. */
function internal(): boolean {
  if (!/(^|\.)mesticker\.fun$/.test(location.hostname)) return true;
  return get(OWN) === "1" && surfaceOf(location.pathname) !== "booth"; // guests use the booth's laptop
}

function noteOwner() {
  if (/^\/(admin|studio|booth\/mail)(\/|$)/.test(location.pathname)) set(OWN, "1");
  const q = new URLSearchParams(location.search).get("internal");
  if (q === "1") set(OWN, "1");
  if (q === "0") set(OWN, null);
}

export function initTrack() {
  if (!on() || posthog.__loaded) return;
  noteOwner();
  posthog.init(process.env.NEXT_PUBLIC_POSTHOG_KEY!, {
    api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com",
    person_profiles: "identified_only",
    capture_pageview: "history_change",
    capture_pageleave: true,
    autocapture: false,
    rageclick: false,
    capture_dead_clicks: false,
    capture_heatmaps: false,
    capture_performance: false,
    capture_exceptions: false,
    disable_session_recording: true,
    disable_surveys: true,
    disable_external_dependency_loading: true,
    // its flags call would send the raw first address along
    advanced_disable_flags: true,
    before_send: (e) => {
      if (!e || isPrivatePage(location.pathname)) return null;
      const c = cleanProps(e);
      c.properties = { ...c.properties, surface: surfaceOf(location.pathname), ...(internal() ? { internal: true } : {}) };
      return c;
    },
  });
  // where they first came from, kept on this device and carried through to the order
  const utm = new URLSearchParams(location.search).get("utm_source");
  if (utm) posthog.register_once({ first_utm_source: utm.slice(0, 100) }, undefined);
}

/** `leaving`: the page is about to change, so send it now. */
export function track(event: FunnelEvent, props: FunnelProps = {}, leaving = false) {
  if (!on()) return;
  try {
    posthog.capture(event, props, leaving ? { send_instantly: true, transport: "sendBeacon" } : undefined);
  } catch {}
}

/** A sheet is finished for the first time (changing or re-laying it out later doesn't count again). */
export function trackSheet(id: number, look: string | null | undefined, version: boolean) {
  const seen = (get("ms_sheets_seen") ?? "").split(",").filter(Boolean);
  if (seen.includes(String(id))) return;
  set("ms_sheets_seen", [...seen, String(id)].slice(-200).join(","));
  track("sheet_made", { look: lookName(look), sheets: 1, version });
}

/** One of our styles by its id; anything they described themselves is just "custom". */
export const lookName = (look: string | null | undefined) => (look === "gift" ? "gift" : look && styleById(look) ? look : "custom");

export interface TrackRef { id: string; utm?: string; internal?: boolean; look?: string }
/** Who is paying, in PostHog's terms, so the server's order_paid joins up with their visit. */
export function trackRef(look?: string): TrackRef | undefined {
  if (!on()) return undefined;
  try {
    const utm = posthog.get_property("first_utm_source") as string | undefined;
    return { id: posthog.get_distinct_id(), ...(utm ? { utm } : {}), ...(internal() ? { internal: true } : {}), ...(look ? { look } : {}) };
  } catch {
    return undefined;
  }
}
