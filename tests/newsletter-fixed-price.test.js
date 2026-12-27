// Newsletter N4 (Γλαρόλυκοι inbox glarolykoi-20261221-newsletter-gaps,
// Chris 2026-12-22): the pre-send check warns when a product block shows
// a book inside its fixed book price window under 90% of its price, or a
// coupon goes over 10% while such books exist (Publishing's fpList /
// fpDocLines, read only). Warnings only; without Publishing nothing.
// Run: node --test tests/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../newsletter/core.js");
const P = require("../publish/core.js");

const NOW = Date.UTC(2026, 11, 24, 12);
const PUB = { titles: [{ id: "tt1", t: "Το νησί", st: "out", rel: "2026-06-01", fmts: [{ id: "fm1", k: "print", isbn: "9786180000001", price: 15 }] }] };
const LIST = { id: "lst1", m: 1, name: "News", from: "me@example.org", addr: "Οδός 1", salt: "abcdefghijk" };
function issue(blocks) {
  return { id: "iss1", m: 1, list: "lst1", subj: "Νέα", fmt: "blocks", st: "draft", blocks };
}
function run(x, fp) {
  const d = C.normalize({ lists: [LIST], issues: [x] });
  return C.preflight(d, C.issue(d, "iss1"), { chan: null, aud: 1, now: NOW, fp }).map((r) => r.k);
}
const fp = () => ({ rows: P.fpList(P.normalize(PUB), "2026-12-24"), lines: P.fpDocLines });
const prod = (price) => ({ k: "prod", items: [{ name: "Το νησί", href: "https://example.org/p", price }] });
const cpn = (dt, amt, min) => ({ k: "cpn", code: "XMAS", dt, amt, exp: "2027-01-31", min: min || "" });

test("a book under its fixed price floor in a product block is warned", () => {
  assert.ok(fp().rows.length, "the title is inside its window");
  assert.ok(run(issue([{ k: "p", t: "Γεια" }, prod(1300)]), fp()).includes("fpProd"), "13.00 < 13.50");
  assert.ok(!run(issue([{ k: "p", t: "Γεια" }, prod(1350)]), fp()).includes("fpProd"), "13.50 is allowed");
  assert.ok(!run(issue([{ k: "p", t: "Γεια" }, prod(1300)]), null).includes("fpProd"), "no Publishing: nothing");
});

test("a coupon over 10% is warned while fixed-price books exist", () => {
  assert.ok(run(issue([{ k: "p", t: "Γεια" }, cpn("pct", "15")]), fp()).includes("fpCoupon"));
  assert.ok(!run(issue([{ k: "p", t: "Γεια" }, cpn("pct", "10")]), fp()).includes("fpCoupon"));
  assert.ok(run(issue([{ k: "p", t: "Γεια" }, cpn("fix", "5", "30")]), fp()).includes("fpCoupon"), "5 off 30 is more than 10%");
  assert.ok(!run(issue([{ k: "p", t: "Γεια" }, cpn("fix", "3", "40")]), fp()).includes("fpCoupon"));
  const old = { rows: P.fpList(P.normalize(PUB), "2028-06-01"), lines: P.fpDocLines };
  assert.equal(old.rows.length, 0);
  assert.ok(!run(issue([{ k: "p", t: "Γεια" }, cpn("pct", "30")]), old).includes("fpCoupon"), "window over: free price");
});
