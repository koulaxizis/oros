// Πίνακας proposals 18 and 19 (BR-TODAY-87): coupons and abandoned carts.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const C = require("../shop/core.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

const DIGEST = { site: "https://glarolykoi.net", areas: {
  coupons: { version: "1.11.0", rows: [
    { code: "tenoff", type: "percent", amount: 10, uses: { month: 2, year: 2, all: 2 }, discount: { month: 4.96, year: 4.96 }, limit: null, left: null, expires: null },
    { code: "<b>xmas</b>", type: "fixed_cart", amount: "5.50", uses: { month: 1, year: 3, all: 9 }, discount: { month: 5.5, year: 16.5 }, limit: 10, left: 1, expires: "2026-12-31",
      email_restrictions: ["a@b.c"], used_by: ["someone@x.y"] }] },
  carts: { version: "1.11.0", source: "store-pulse", idle_minutes: 60, since: "2026-12-22", counted_to: "2026-12-21T22:55:00+00:00",
    week: { n: 2, value: 49.6 }, month: { n: 3, value: 60 }, recovered: null } }, errors: {} };

test("the digest's coupons and carts are kept as codes and counts, no personal data", () => {
  const x = C.parseDigest(DIGEST, "2026-12-22");
  assert.deepEqual(x.coupons.rows[0], { c: "tenoff", t: "percent", a: 1000, um: 2, uy: 2, ua: 2, dm: 496, dy: 496, l: -1, lf: -1, ex: "" });
  assert.deepEqual(x.coupons.rows[1], { c: "xmas", t: "fixed_cart", a: 550, um: 1, uy: 3, ua: 9, dm: 550, dy: 1650, l: 10, lf: 1, ex: "2026-12-31" });
  assert.deepEqual(x.carts, { s: "2026-12-22", to: "2026-12-21T22:55:00+00:00", im: 60, w: { n: 2, v: 4960 }, m: { n: 3, v: 6000 } });
  const kept = JSON.stringify(C.normalize({ v: 1, shops: { a1: { a: "a1", m: 5, cur: "EUR", base: {}, x } } }).shops.a1.x);
  assert.doesNotMatch(kept, /@|used_by|email|recovered/);
  const n = JSON.parse(kept);
  assert.deepEqual(n.coupons, x.coupons);
  assert.deepEqual(n.carts, x.carts);
  const e = C.parseDigest({ areas: {}, errors: { coupons: "source_missing", carts: "sp_carts_off" } }, "2026-12-22");
  assert.deepEqual(e.err, { carts: "sp_carts_off", coupons: "source_missing" });
  assert.doesNotMatch(read("shop/core.js"), /\/coupons\b["?]/);   // never WooCommerce's /coupons (it carries emails)
});

test("the shop provider passes them, or why not", () => {
  const P = require("../shop/today.js");
  const x = C.parseDigest(DIGEST, "2026-12-22");
  const d = { v: 1, shops: { a1: { a: "a1", m: 1000, cur: "EUR", x }, a2: { a: "a2", m: 1000, cur: "EUR", x: { err: { coupons: "source_missing", carts: "sp_no_sessions" } } } } };
  const r = P.stats({ readJSON: () => d, today: "2026-12-22" });
  const a = r.shops.find((s) => s.a === "a1"), b = r.shops.find((s) => s.a === "a2");
  assert.equal(a.coupons.length, 2);
  assert.equal(a.coupons[1].lf, 1);
  assert.deepEqual(a.carts.w, { n: 2, v: 4960 });
  assert.equal(b.couponsErr, "source_missing");
  assert.equal(b.cartsErr, "sp_no_sessions");
});

test("the widgets are on the board and read only", () => {
  assert.deepEqual(L.WIDGETS.coupons.sizes, ["S", "M", "L"]);
  assert.deepEqual(L.WIDGETS.carts.sizes, ["S", "M"]);
  assert.equal(L.PROFILES.all.indexOf("coupons"), L.PROFILES.all.indexOf("returns") + 1);
  assert.equal(L.PROFILES.shop.indexOf("coupons"), L.PROFILES.shop.indexOf("report") + 1);
  assert.equal(L.PROFILES.shop.indexOf("carts"), L.PROFILES.shop.indexOf("coupons") + 1);
  assert.ok(L.inTab("coupons", "shop") && L.inTab("carts", "shop") && !L.inTab("carts", "money"));
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- Πίνακας proposals 18 and 19 (BR-TODAY-87)"), j = tj.indexOf("  // ---------- Πίνακας proposal 32 (BR-TODAY-86)");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  // OPEN-2 (Chris 2026-12-31): a row opens the coupon on the site or the Shop app; nothing else.
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(|H\.act\(/);
  assert.deepEqual(w.match(/H\.open\([^)]*\)/g), ['H.open("shop")']);
  assert.match(w, /H\.couponUrl\(x\.a, c\.c\)/);
  assert.match(w, /X\.openUrl\(u\)/);
  assert.match(w, /cashMoney\(c\.dm, cur\)/);
  assert.match(tj, /localStorage\.getItem\("oros-today-coupons"\)/);
  assert.match(tj, /if \(id === "coupons"\) return couponsWidget\(it, res\);/);
  assert.match(tj, /if \(id === "carts"\) return cartsWidget\(it, res\);/);
});

test("strings in EN and EL; help in both languages; Bible", () => {
  const tj = read("today/today.js");
  ["w.coupons", "d.coupons", "cp.use", "cp.use1", "cp.yr", "cp.disc", "cp.left", "cp.left1", "cp.ends", "cp.soon", "cp.none", "cp.old",
   "w.carts", "d.carts", "ct.wk", "ct.mo", "ct.line", "ct.line1", "ct.zero", "ct.since", "ct.off", "ct.nos", "ct.old"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k + " EN+EL");
  });
  assert.match(read("today/help.en.txt"), /`Coupons`.*`Abandoned carts`/);
  assert.match(read("today/help.el.txt"), /`Κουπόνια`.*`Εγκαταλελειμμένα καλάθια`/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-87 · coupons and abandoned carts/);
});
