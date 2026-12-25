// node --experimental-strip-types --test src/lib/admin/admin.test.mjs
import assert from "node:assert/strict";
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from "node:crypto";
import { test } from "node:test";
import { alertTab, cleanSettings, decide, DEFAULT_SETTINGS, isQuiet, kindOf, problemKey } from "./alert-rules.ts";
import { isOwner, ownerEmails, sameOrigin } from "./gate.ts";
import { buckets, localDay, startOfDay, summarize } from "./metrics-math.ts";
import { headline, mayHaveComeOut, needsDecision, OWNER_CANCEL, parseSupplies, plainReason, refuse, stationOffline } from "./rules.ts";
import { encrypt, okEndpoint, okSubscription, pushKeys, vapidHeader } from "./web-push.ts";
import { findPeople, people } from "./people-math.ts";
import { aiState, daysTo, groupEvents, isEmpty, isRefusal, leftOf, sources } from "./home-math.ts";

const NOW = Date.parse("2026-12-20T20:00:00Z");
const order = (o = {}) => ({ id: "o1", kind: "booth", status: "failed", name: "Test", sheets: 1, pay: "card", preview: null, stage: "printing", detail: null, error: "failed", attempts: 1, createdAt: "2026-12-20T19:40:00Z", claimedAt: "2026-12-20T19:50:00Z", doneAt: null, ...o });
const station = (s = {}) => ({ secondsAgo: 5, nextBeat: 30, connected: true, printer: "Ready", alerts: [], auto: true, current: null, pause: null, supplies: "", log: [], ...s });

// ---- who gets in
test("only the listed owner gets in, and an empty or broken list lets nobody in", () => {
  assert.deepEqual(ownerEmails({ ADMIN_EMAILS: " Boss@Example.com, two@example.com " }, "x@example.com"), ["boss@example.com", "two@example.com"]);
  assert.deepEqual(ownerEmails({ OWNER_EMAIL: "o@example.com" }, "x@example.com"), ["o@example.com"]);
  assert.deepEqual(ownerEmails({}, "x@example.com"), ["x@example.com"]);
  // a typo in the list doesn't fall back to somebody else
  assert.deepEqual(ownerEmails({ ADMIN_EMAILS: "nonsense" }, "x@example.com"), []);
  assert.equal(isOwner("BOSS@example.com ", ["boss@example.com"]), true);
  for (const who of [null, undefined, "", "guest@example.com", "boss@example.com.evil.com"]) assert.equal(isOwner(who, ["boss@example.com"]), false);
  assert.equal(isOwner("", [""]), false);
});
test("changes only from our own page", () => {
  const h = (o) => new Headers(o);
  assert.equal(sameOrigin(h({ host: "mesticker.fun", origin: "https://mesticker.fun" })), true);
  assert.equal(sameOrigin(h({ host: "internal", "x-forwarded-host": "mesticker.fun", origin: "https://mesticker.fun", "sec-fetch-site": "same-origin" })), true);
  assert.equal(sameOrigin(h({ host: "mesticker.fun", origin: "https://evil.example" })), false);
  assert.equal(sameOrigin(h({ host: "mesticker.fun", origin: "null" })), false);
  assert.equal(sameOrigin(h({ host: "mesticker.fun" })), false);
  assert.equal(sameOrigin(h({ host: "mesticker.fun", origin: "https://mesticker.fun", "sec-fetch-site": "same-site" })), false);
});

// ---- never print a sheet twice by accident
test("a print that may be in the tray needs an answer first", () => {
  const unclear = order({ error: "Look in the tray: sheet 1 of 2 may already be there. If it isn't, press Reprint" });
  assert.equal(mayHaveComeOut(unclear), true);
  assert.match(refuse("retry", unclear), /tray/);
  assert.equal(refuse("retry", unclear, { nothingCameOut: true }), null);
  // the old print page's failures say nothing useful: the stage decides
  assert.equal(mayHaveComeOut(order({ error: "Printer timed out", stage: "printing" })), true);
  assert.equal(mayHaveComeOut(order({ error: "Printer timed out", stage: "preparing" })), false);
  // cancelled while it was printing
  assert.equal(mayHaveComeOut(order({ error: OWNER_CANCEL, stage: "printing" })), true);
  // clear answers from the new station
  for (const error of ["Sheet 1 of 1 did not print. Press Reprint when the printer is working", "Sheet 1 failed its check: too dark. Nothing printed"]) {
    assert.equal(mayHaveComeOut(order({ error })), false);
    assert.equal(refuse("retry", order({ error })), null);
  }
});
test("an action on an order that moved on is refused", () => {
  assert.ok(refuse("retry", order({ status: "printing" }), { nothingCameOut: true }));
  assert.ok(refuse("retry", order({ status: "queued" }), { nothingCameOut: true }));
  assert.ok(refuse("reprint", order({ status: "queued" }), { confirmed: true }));
  assert.ok(refuse("reprint", order({ status: "done" })));
  assert.equal(refuse("reprint", order({ status: "done" }), { confirmed: true }), null);
  assert.ok(refuse("cancel", order({ status: "queued" })));
  assert.ok(refuse("cancel", order({ status: "done" }), { confirmed: true }));
  assert.ok(refuse("front", order({ status: "printing" })));
  // an unpaid checkout never prints
  assert.ok(refuse("retry", order({ pay: "unpaid", error: "Nothing printed" })));
  assert.ok(refuse("front", order({ status: "queued", pay: "unpaid" })));
});

// ---- the big status
test("the headline says what matters most", () => {
  const failed = order({ doneAt: "2026-12-20T19:55:00Z" });
  const waiting = order({ id: "w", status: "queued", error: null });
  const t = (s, o) => { const h = headline(s, o, NOW); return [h.title, h.tone]; };
  assert.deepEqual(t(station(), []), ["Ready", "good"]);
  assert.deepEqual(t(null, []), ["Offline", "quiet"]);
  assert.deepEqual(t(station({ secondsAgo: 400 }), [waiting]), ["Offline", "bad"]);
  assert.deepEqual(t(station({ pause: "Put in a new ribbon" }), [waiting]), ["Needs you", "bad"]);
  assert.deepEqual(t(station({ connected: false }), []), ["Needs you", "bad"]);
  assert.deepEqual(t(station({ alerts: ["media-jam"] }), []), ["Needs you", "bad"]);
  assert.deepEqual(t(station({ auto: false }), [waiting]), ["Needs you", "warn"]);
  assert.deepEqual(t(station(), [failed]), ["Needs you", "warn"]);
  assert.deepEqual(t(station(), [{ ...failed, skipped: true }]), ["Ready", "good"]);
  assert.deepEqual(t(station(), [order({ status: "printing", claimedAt: "2026-12-20T19:55:00Z" }), waiting]), ["Printing", "busy"]);
  assert.deepEqual(t(station(), [order({ status: "printing", claimedAt: "2026-12-20T19:30:00Z" })]), ["Needs you", "bad"]);
  assert.equal(headline(station({ alerts: ["media-jam"] }), [], NOW).text, "There's a paper jam.");
  // someone still at checkout isn't waiting for the printer
  assert.match(headline(station(), [{ ...waiting, pay: "unpaid" }], NOW).text, /caught up/);
});
test("the small readings", () => {
  assert.equal(stationOffline(station({ secondsAgo: 170, nextBeat: 120 })), false);
  assert.equal(stationOffline(station({ secondsAgo: 190, nextBeat: 120 })), true);
  assert.deepEqual(parseSupplies("paper 12, ribbon 30"), { paper: 12, ribbon: 30 });
  assert.equal(parseSupplies("ribbon-type=4"), null);
  assert.equal(needsDecision(order({ error: OWNER_CANCEL })), false);
  assert.match(plainReason(order({ error: "PRINTER JAM E3" })), /jam/i);
});

// ---- numbers
test("days start at the owner's midnight, clock changes included", () => {
  const tz = "America/New_York";
  assert.equal(new Date(startOfDay(Date.parse("2026-12-20T03:00:00Z"), tz)).toISOString(), "2026-12-19T05:00:00.000Z");
  assert.equal(new Date(startOfDay(Date.parse("2026-03-08T20:00:00Z"), tz)).toISOString(), "2026-03-08T05:00:00.000Z");
  assert.equal(new Date(startOfDay(Date.parse("2026-11-01T20:00:00Z"), tz)).toISOString(), "2026-11-01T04:00:00.000Z");
  const w = buckets("7d", Date.parse("2026-11-03T15:00:00Z"), tz);
  assert.deepEqual([w.keys[0], w.keys[6], w.keys.length], ["2026-10-28", "2026-11-03", 7]);
  assert.equal(new Date(w.from).toISOString(), "2026-10-28T04:00:00.000Z");
  assert.equal(localDay(w.from, tz), w.keys[0]);
  assert.equal(buckets("30d", NOW, tz).keys.length, 30);
  assert.equal(buckets("today", NOW, tz).keys[5], "2026-12-20 05");
});
test("the sums", () => {
  const price = (n) => [1000, 1800, 2700][Math.min(n, 3) - 1];
  const raw = { booth: [{ key: "a", sheets: 1, orders: 3 }, { key: "b", sheets: 2, orders: 1 }], mail: [{ key: "b", orders: 1, cents: 2700 }], prints: { orders: 9, sheets: 12, failed: 1, sheetSeconds: 400, waitSeconds: 60 }, made: 10, bought: 4, styles: [{ look: "style:1", n: 2 }, { look: "default", n: 5 }, { look: "style:9", n: 1 }] };
  const m = summarize("7d", null, raw, ["a", "b", "c"], price, (l) => (l === "default" ? "MeSticker" : "Custom"), NOW);
  assert.deepEqual([m.revenue, m.boothRevenue, m.mailRevenue, m.orders, m.average, m.failRate], [7500, 4800, 2700, 5, 1500, 0.1]);
  assert.deepEqual(m.bars.map((b) => b.cents), [3000, 4500, 0]);
  assert.deepEqual(m.styles, [{ name: "MeSticker", n: 5 }, { name: "Custom", n: 3 }]);
  const none = summarize("today", null, { booth: [], mail: [], prints: { orders: 0, sheets: 0, failed: 0, sheetSeconds: null, waitSeconds: null }, made: 0, bought: 0, styles: [] }, ["a"], price, String, NOW);
  assert.deepEqual([none.average, none.failRate, none.revenue], [null, null, 0]);
});

// ---- alerts
test("the same problem buzzes once per cool-down, a different one still gets through", () => {
  const jam = problemKey("printer", "Printer needs you There's a paper jam");
  assert.equal(jam, problemKey("printer", "Printer needs attention: media-jam jam"));
  const a = decide("printer", problemKey("printer", "media-jam"), DEFAULT_SETTINGS, {}, NOW);
  assert.equal(a.send, true);
  assert.equal(decide("printer", problemKey("printer", "it's jammed"), DEFAULT_SETTINGS, a.sent, NOW + 60_000).send, false);
  assert.equal(decide("printer", problemKey("printer", "ribbon empty"), DEFAULT_SETTINGS, a.sent, NOW + 60_000).send, true);
  assert.equal(decide("printer", problemKey("printer", "media-jam"), DEFAULT_SETTINGS, a.sent, NOW + 21 * 60_000).send, true);
  assert.notEqual(problemKey("failed", "order abc123"), problemKey("failed", "order def456"));
  assert.equal(problemKey("failed", "Order abc123 can't be printed"), problemKey("failed", "order abc123"));
});
test("switches and quiet hours", () => {
  const off = cleanSettings({ kinds: { mail: false } });
  assert.equal(decide("mail", "mail:x", off, {}, NOW).send, false);
  assert.equal(decide("printer", "p", off, {}, NOW).send, true);
  const night = { on: true, from: 23, to: 8, tz: "America/New_York" };
  assert.equal(isQuiet(night, Date.parse("2026-12-20T05:00:00Z")), true); // midnight
  assert.equal(isQuiet(night, Date.parse("2026-12-20T13:00:00Z")), false); // 8 AM
  assert.equal(isQuiet({ ...night, on: false }, Date.parse("2026-12-20T05:00:00Z")), false);
  assert.deepEqual(cleanSettings({ quiet: { on: true, from: 99, to: "x", tz: "Not/AZone" } }).quiet, { on: true, from: 23, to: 8, tz: "America/New_York" });
  assert.deepEqual(cleanSettings(null), DEFAULT_SETTINGS);
});
test("the station's own titles land in the right kind", () => {
  const kinds = { "Printer needs you": "printer", "Paper running low": "supplies", "Ribbon running low": "supplies", "Order 1a2b3c can't be printed": "failed", "Check order 1a2b3c": "failed", "Button presser problem": "printer", "MeSticker mail order": "mail" };
  for (const [title, kind] of Object.entries(kinds)) assert.equal(kindOf(title), kind, title);
});

// ---- web push
test("encryption matches the example in RFC 8291", () => {
  const un = (s) => Buffer.from(s, "base64url");
  const got = encrypt("When I grow up, I want to be a watermelon", { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" }, { salt: un("DGv6ra1nlYgDCS1FRnbzlw"), d: un("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw") });
  assert.equal(got.toString("base64url"), "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
});
test("a phone can open what we send, and only that phone", () => {
  const phone = createECDH("prime256v1"), auth = randomBytes(16);
  phone.generateKeys();
  const box = encrypt("hello", { p256dh: phone.getPublicKey("base64url"), auth: auth.toString("base64url") });
  const hk = (salt, ikm, info, n) => Buffer.from(hkdfSync("sha256", ikm, salt, info, n));
  const salt = box.subarray(0, 16), from = box.subarray(21, 86), sealed = box.subarray(86);
  const ikm = hk(auth, phone.computeSecret(from), Buffer.concat([Buffer.from("WebPush: info\0"), phone.getPublicKey(), from]), 32);
  const d = createDecipheriv("aes-128-gcm", hk(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0"), 16), hk(salt, ikm, Buffer.from("Content-Encoding: nonce\0"), 12));
  d.setAuthTag(sealed.subarray(-16));
  assert.equal(Buffer.concat([d.update(sealed.subarray(0, -16)), d.final()]).toString(), "hello\u0002");
});
test("the sending key is stable per secret and signs a valid ticket", () => {
  const keys = pushKeys("a secret");
  assert.equal(keys.publicKey, pushKeys("a secret").publicKey);
  assert.notEqual(keys.publicKey, pushKeys("another").publicKey);
  assert.throws(() => pushKeys(""));
  const pub = Buffer.from(keys.publicKey, "base64url");
  assert.equal(pub.length, 65);
  const [, t] = /t=([^,]+), k=/.exec(vapidHeader("https://web.push.apple.com/abc", keys, "mailto:a@example.com", NOW));
  const [h, b, s] = t.split(".");
  const key = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url") } });
  assert.equal(verify("sha256", Buffer.from(`${h}.${b}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url")), true);
  assert.equal(JSON.parse(Buffer.from(b, "base64url")).aud, "https://web.push.apple.com");
});
test("we only ever call the browsers' push services", () => {
  for (const u of ["https://web.push.apple.com/x", "https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/x", "https://wns2-by3p.notify.windows.com/x"]) assert.equal(okEndpoint(u), true, u);
  for (const u of ["http://web.push.apple.com/x", "https://evil.example/x", "https://push.apple.com.evil.example/x", "https://evilfcm.googleapis.com/", "https://localhost/", "https://fcm.googleapis.com:8443/x", "https://a@fcm.googleapis.com/x", null]) assert.equal(okEndpoint(u), false, String(u));
  assert.equal(okSubscription({ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: "short", auth: "short" } }), null);
});

// ---- people
const RAW = {
  guests: [{ id: "g1", name: "Rosa", email: "rosa@example.com", phone: null, instagram: null, at: "2026-12-01T00:00:00.000Z" }, { id: "g2", name: "Boss", email: "boss@example.com", phone: null, instagram: null, at: "2026-12-02T00:00:00.000Z" }],
  creations: [
    { orderId: "o1", guestId: "g1", event: "party", sheets: 1, preview: "/a.webp", at: "2026-12-03T00:00:00.000Z" },
    { orderId: "o2", guestId: null, event: "instagram", sheets: 0, preview: null, at: "2026-12-04T00:00:00.000Z" },
    { orderId: "o3", guestId: "g1", event: "web", sheets: 1, preview: null, at: "2026-12-05T00:00:00.000Z" },
  ],
  sheets: [{ owner: "g1", n: 2, preview: "/b.webp", at: "2026-12-05T00:00:00.000Z" }, { owner: "order:o2", n: 1, preview: "/c.webp", at: "2026-12-06T00:00:00.000Z" }, { owner: "order:o3", n: 1, preview: null, at: "2026-12-05T00:00:00.000Z" }],
  mail: [{ owner: "g1", orderId: "o3", cents: 2000, sheets: 2, at: "2026-12-07T00:00:00.000Z" }],
  booth: [{ orderId: "o1", sheets: 1, at: "2026-12-03T01:00:00.000Z" }, { orderId: "nobody", sheets: 1, at: "2026-12-03T01:00:00.000Z" }],
  chats: [{ orderId: "o2", name: null, handle: "kit" }],
};
test("a person is put together from every table, and money isn't counted twice", () => {
  const all = people(RAW, (s) => s.toUpperCase(), (n) => n * 1500, (e) => e === "boss@example.com");
  const rosa = all.find((p) => p.id === "g1"), kit = all.find((p) => p.id === "order:o2");
  assert.deepEqual([rosa.spent, rosa.orders, rosa.bought, rosa.sheets], [3500, 2, 3, 4]); // 1 at the party, 2 online, 1 on a page that became theirs
  assert.equal(rosa.preview, "/b.webp");
  assert.equal(rosa.page, "o3");
  assert.equal(rosa.lastAt, "2026-12-07T00:00:00.000Z");
  assert.equal(kit.instagram, "kit");
  assert.equal(all.find((p) => p.id === "g2").you, true);
  assert.equal(all.length, 3); // the booth order nobody claimed makes no person
});
test("finding people", () => {
  const all = people(RAW, (s) => s, () => 0, () => false);
  assert.deepEqual(findPeople(all, "@KIT", "recent", "known").map((p) => p.id), ["order:o2"]);
  assert.deepEqual(findPeople(all, "", "spent", "buyers").map((p) => p.id), ["g1"]);
  assert.equal(findPeople(all, "", "recent", "unknown").length, 0);
});

// ---- home
test("out of credit, broken and fine are told apart", () => {
  for (const s of ["You exceeded your current quota, please check your plan and billing details", "Your prepayment credits are depleted", "insufficient_quota"]) assert.equal(isEmpty(s), true, s);
  assert.equal(isEmpty("Your request was rejected by the safety system"), false);
  assert.equal(isRefusal("Your request was rejected by the safety system"), true);
  assert.equal(aiState({ okAt: null, badAt: null, empty: false }), "unknown");
  assert.equal(aiState({ okAt: "2026-12-02", badAt: "2026-12-01", empty: true }), "ok");
  assert.equal(aiState({ okAt: "2026-12-01", badAt: "2026-12-02", empty: true }), "empty");
  assert.equal(aiState({ okAt: "2026-12-01", badAt: "2026-12-02", empty: false }), "trouble");
});
test("a typed balance only counts down when we know the spending", () => {
  assert.equal(leftOf({ dollars: 20, at: "", base: null }, 5), null);
  assert.equal(leftOf({ dollars: 20, at: "", base: 2 }, null), null);
  assert.equal(leftOf({ dollars: 20, at: "", base: 2 }, 5), 17);
  assert.equal(leftOf({ dollars: 1, at: "", base: 0 }, 5), 0);
});
test("events: days, order, and dates we can't read", () => {
  assert.equal(daysTo("2027-01-06", "2026-12-25"), 12);
  assert.equal(daysTo("next spring", "2026-12-25"), null);
  const e = (id, stage, date) => ({ id, stage, date, at: "2026-12-25" });
  const g = groupEvents([e("a", "booked", null), e("b", "booked", "2027-02-01"), e("c", "booked", "2027-01-06"), e("d", "new", null)]);
  assert.deepEqual(g.booked.map((x) => x.id), ["c", "b", "a"]);
  assert.equal(g.fresh.length, 1);
});
test("one place with many addresses is one line", () => {
  assert.deepEqual(sources([{ source: "l.instagram.com", people: 3 }, { source: "www.instagram.com", people: 4 }, { source: "$direct", people: 5 }]), [{ name: "Instagram", people: 7 }, { name: "Typed it or tapped a link", people: 5 }]);
});
test("Instagram and booking alerts have their own switch and open their own tab", () => {
  assert.equal(kindOf("Instagram chat needs you"), "chat");
  assert.equal(alertTab("booking"), "events");
  assert.equal(alertTab("chat"), "chats");
  assert.equal(cleanSettings({ kinds: { chat: false } }).kinds.chat, false);
});
