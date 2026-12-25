// node --experimental-strip-types --test src/lib/booking-mail.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { address, answersTo, bodyText, isThreadAddress, placeMail, replyDomain, splitQuote } from "./booking-mail-rules.ts";

const D = "abc123.resend.app";
const all = [{ id: "new-1", email: "Dana@example.com" }, { id: "t-2", email: "tom@example.com" }, { id: "old-3", email: "dana@example.com" }];
const where = (m) => { const p = placeMail(m, all, D); return [p.inquiry?.id ?? null, p.out, p.from]; };

test("an answer to the request's own address, even from another mailbox", () => {
  assert.deepEqual(where({ from: "Pat <pat@example.com>", to: [answersTo("t-2", D)] }), ["t-2", false, "pat@example.com"]);
  assert.deepEqual(where({ from: "dana@example.com", to: [`Me <${answersTo("old-3", D).toUpperCase()}>`.replace("B-OLD-3", "b-old-3")] }), ["old-3", false, "dana@example.com"]);
  assert.equal(isThreadAddress({ to: ["bookings@" + D] }, D), false);
  assert.equal(isThreadAddress({ to: ["b-t-2@evil.example"] }, D), false);
});
test("passed on by a Gmail filter: their name is on it, the latest request gets it", () => {
  assert.deepEqual(where({ from: "Dana <DANA@example.com>", to: ["owner@example.com"], received_for: ["bookings@" + D] }), ["new-1", false, "dana@example.com"]);
});
test("the owner's own email with us in copy", () => {
  assert.deepEqual(where({ from: "owner@example.com", to: ["Tom <tom@example.com>"], bcc: ["bookings@" + D] }), ["t-2", true, "owner@example.com"]);
});
test("forwarded by hand, both ways", () => {
  const f = (who, to) => ({ from: "owner@example.com", to: ["bookings@" + D], text: `---------- Forwarded message ---------\nFrom: ${who}\nDate: Fri\nTo: ${to}\n\nHi` });
  assert.deepEqual(where(f("Tom <tom@example.com>", "owner@example.com")), ["t-2", false, "tom@example.com"]);
  assert.deepEqual(where(f("Owner <owner@example.com>", "<tom@example.com>")), ["t-2", true, "owner@example.com"]);
});
test("someone else's email isn't put under a request", () => {
  assert.deepEqual(where({ from: "x@example.org", to: ["bookings@" + D], text: "hello nottom@example.com" }), [null, false, "x@example.org"]);
  assert.deepEqual(where({}), [null, false, ""]);
});
test("words and quotes", () => {
  assert.equal(bodyText({ text: null, html: "<style>p{}</style><p>Hi &amp; hello</p><div>Yes<br>please</div>" }), "Hi & hello\nYes\nplease");
  assert.deepEqual(splitQuote("Sounds good!\n\nOn Fri, Dec 25, 2026 at 7:25 PM MeSticker <a@b.co> wrote:\n> Hi"), ["Sounds good!", "On Fri, Dec 25, 2026 at 7:25 PM MeSticker <a@b.co> wrote:\n> Hi"]);
  assert.deepEqual(splitQuote("On Friday we have 100 people"), ["On Friday we have 100 people", ""]);
  assert.equal(address("nobody"), "");
  assert.equal(replyDomain("https://x.y"), null);
  assert.equal(replyDomain(" ABC.resend.app "), "abc.resend.app");
});
