// node --experimental-strip-types --test tests/order-price.test.mjs
// The old checkout's price comes from the number of sheets, never from the browser. Stripe is faked.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const calls = (globalThis.__calls = []);
globalThis.__pi = {};
const FAKES = {
  "@/lib/stripe": `
    const log = (...c) => globalThis.__calls.push(c);
    export const getStripe = () => ({ paymentIntents: { retrieve: async (id) => globalThis.__pi[id] ?? { id, metadata: {} } } });
    export const createPaymentIntent = async (amount, metadata) => { log("create", amount, metadata); return { id: "pi_new", client_secret: "fake" }; };
    export const updatePaymentIntentAmount = async (id, amount) => log("amount", id, amount);
    export const updatePaymentIntentMetadata = async (id) => log("metadata", id);`,
  "@/lib/storage": `export const uploadImage = async () => "https://x.test/i.png"; export const uploadJson = async () => "https://x.test/cart.json";`,
  "@/lib/auth": `export const auth = async () => null;`,
  "@/lib/session": `export const getSessionIdFromCookie = () => null;`,
};
registerHooks({
  resolve(spec, ctx, next) {
    if (FAKES[spec]) return { url: `data:text/javascript,${encodeURIComponent(FAKES[spec])}`, shortCircuit: true };
    if (spec.startsWith("@/")) return next(new URL(`../src/${spec.slice(2)}.ts`, import.meta.url).href, ctx);
    if (spec === "next/server") return next("next/server.js", ctx);
    return next(spec, ctx);
  },
});
process.env.OLD_CHECKOUT = "on";
const { POST, PATCH } = await import("../src/app/api/order/route.ts");

const items = (...tiers) => tiers.map((tierId) => ({ tierId, stylePreset: "x", sheetVariant: "pack", generatedImage: "" }));
const send = async (fn, body) => {
  const r = await fn(new Request("https://x.test/api/order", { method: "POST", body: JSON.stringify(body) }));
  return { status: r.status, ...(await r.json()) };
};
beforeEach(() => {
  calls.length = 0;
  globalThis.__pi = {
    pi_old: { metadata: { cartUrl: "https://x.test/cart.json" } },
    pi_guest: { metadata: { source: "booth", kind: "studio", sheets: "3" } },
  };
});

test("new order: $10, $18, $27, then $9 a sheet, whatever the browser says", async () => {
  for (const [n, cents] of [[1, 1000], [2, 1800], [3, 2700], [4, 3600]]) {
    const r = await send(POST, { items: items(...Array(n).fill("sheet-1")), totalCents: 1 });
    assert.equal(r.amount, cents);
    assert.equal(calls.at(-1)[1], cents);
  }
});

test("a pack counts its sheets", async () => {
  assert.equal((await send(POST, { items: items("sheet-3", "sheet-1") })).amount, 3600);
});

test("changed bag: priced again on the server", async () => {
  const r = await send(PATCH, { paymentIntentId: "pi_old", items: items("sheet-1", "sheet-1"), totalCents: 1 });
  assert.equal(r.amount, 1800);
  assert.deepEqual(calls, [["amount", "pi_old", 1800]]);
});

test("no items: the amount stays as it is", async () => {
  await send(PATCH, { paymentIntentId: "pi_old", email: "a@x.test", totalCents: 1 });
  assert.deepEqual(calls, [["metadata", "pi_old"]]);
});

test("a payment from another checkout can't be re-priced here", async () => {
  const r = await send(PATCH, { paymentIntentId: "pi_guest", items: items("sheet-1") });
  assert.equal(r.status, 404);
  assert.deepEqual(calls, []);
});

test("the old checkout is closed unless it is switched on", async () => {
  process.env.OLD_CHECKOUT = "";
  assert.equal((await send(POST, { items: items("sheet-1") })).status, 410);
  assert.equal((await send(PATCH, { paymentIntentId: "pi_old" })).status, 410);
  assert.equal(calls.length, 0);
  process.env.OLD_CHECKOUT = "on";
});
