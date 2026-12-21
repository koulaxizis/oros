// Πίνακας proposal 17 (BR-TODAY-79): cancellations and refunds.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("the shop provider passes the month's and year's cancelled and refunded orders", () => {
  const P = require("../shop/today.js");
  const d = { v: 1, shops: {
    acct0001: { a: "acct0001", m: 1000, cur: "EUR", x: { site: "glarolykoi.net", sales: {
      month: { o: 40, g: 120000, ca: 2, rf: 1, ra: 2500 }, year: { o: 400, ca: 10, rf: 6, ra: 15000 } } } },
    acct0002: { a: "acct0002", m: 1000, cur: "EUR", x: { sales: {} } } } };
  const r = P.stats({ readJSON: () => d, today: "2026-12-21" });
  const a = r.shops.find((x) => x.a === "acct0001"), b = r.shops.find((x) => x.a === "acct0002");
  assert.equal(JSON.stringify(a.back), JSON.stringify({ month: { o: 40, ca: 2, rf: 1, ra: 2500 }, year: { o: 400, ca: 10, rf: 6, ra: 15000 } }));
  assert.equal(a.site, "glarolykoi.net");
  assert.equal(b.back, undefined);
});

test("Stock's shop orders: «Cancelled or refunded», reachable from the Dashboard", () => {
  const sh = read("stock/shop.js"), st = read("stock/stock.js");
  assert.match(sh, /back: "cancelled,refunded"/);
  assert.match(sh, /\["back", t\("ordBack"\)\]/);
  assert.match(sh, /cache\.ost = start\.ost === "back" \? "back" : "open";/);
  assert.match(sh, /o\.st !== "cancelled" && o\.st !== "refunded"/);   // no Completed on those
  assert.match(st, /ost: target\.ost === "back" \? "back" : ""/);
  assert.ok(sh.indexOf('ordBack: "Cancelled or refunded"') > 0 && sh.indexOf('ordBack: "Ακυρωμένες ή με επιστροφή"') > 0);
  assert.ok(read("i18n/de/stock.js").indexOf('"ordBack":') > 0);
  assert.match(read("links/core.js"), /WORDS = \/\^\[a-z\]\[a-z,-\]\{0,80\}\$\//);   // the status list passes the request check
});

test("the widget is on the board and reads only", () => {
  assert.deepEqual(L.WIDGETS.returns.sizes, ["S", "M", "L"]);
  assert.equal(L.PROFILES.all.indexOf("returns"), L.PROFILES.all.indexOf("daily") + 1);
  assert.equal(L.PROFILES.shop.indexOf("returns"), L.PROFILES.shop.indexOf("daily") + 1);
  assert.ok(L.inTab("returns", "shop") && !L.inTab("returns", "money"));
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- Πίνακας proposal 17 (BR-TODAY-79)"), j = tj.indexOf("  // ---------- Πίνακας proposal 28 (BR-TODAY-78)");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(|H\.act\(/);
  assert.match(w, /H\.open\("stock", \{ view: "shop", tab: "orders", acct: x\.a, ost: "back" \}\)/);
  assert.match(w, /cashMoney\(p\.ra, cur\)/);
  assert.match(tj, /localStorage\.getItem\("oros-today-returns"\)/);
  assert.match(tj, /if \(id === "returns"\) return returnsWidget\(it, res\);/);
});

test("strings in EN, EL and DE; help in three languages; Bible", () => {
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  ["w.returns", "d.returns", "rt.mo", "rt.yr", "rt.line", "rt.amt", "rt.rate", "rt.none", "rt.see", "rt.seeFor"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k + " EN+EL");
    assert.ok(de.indexOf('"' + k + '":') > 0, k + " DE");
  });
  assert.match(read("today/help.en.txt"), /`Cancellations and refunds`/);
  assert.match(read("today/help.el.txt"), /`Ακυρώσεις και επιστροφές`/);
  assert.match(read("i18n/de/help/today.txt"), /`Stornos und Erstattungen`/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-79 · cancellations and refunds/);
});
