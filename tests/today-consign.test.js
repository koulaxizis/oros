// Πίνακας proposal 22 (BR-TODAY-80): bookstore consignments and their settlement days.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("the provider: copies held, value less the shop's discount, next settlement", () => {
  globalThis.OrosStockCore = require("../stock/core.js");
  try {
    const P = require("../stock/today.js");
    const raw = { items: [{ id: "item01", m: 1, name: "A", unit: "pcs", price: 1500 }, { id: "item02", m: 1, name: "B", unit: "pcs", price: 2000 }],
      whs: [{ id: "wh0001", m: 1, name: "Πόλις" }, { id: "wh0002", m: 1, name: "Ιανός" }, { id: "wh0003", m: 1, name: "Άδειο" }, { id: "wh0004", m: 1, name: "Off" }],
      cons: [{ id: "wh0001", m: 1, on: 1, disc: 30, every: 3 }, { id: "wh0002", m: 1, on: 1, disc: 35, every: 0 },
             { id: "wh0003", m: 1, on: 1, disc: 30, every: 2 }, { id: "wh0004", m: 1, on: 0, disc: 30, every: 2 }],
      cats: [], units: [], sups: [], tombs: {},
      moves: [{ id: "m00001", m: 1, t: "in", d: "2026-08-10", w: "wh0001", lines: [{ i: "item01", q: 10000 }, { i: "item02", q: 5000 }] },
              { id: "m00002", m: 1, t: "in", d: "2026-11-01", w: "wh0002", lines: [{ i: "item01", q: 4000 }] },
              { id: "m00003", m: 1, t: "in", d: "2026-11-01", w: "wh0004", lines: [{ i: "item01", q: 4000 }] }] };
    const r = P.consign({ readJSON: () => raw, today: "2026-12-21", now: Date.now() });
    assert.equal(JSON.stringify(r), JSON.stringify([
      { id: "wh0001", n: "Πόλις", units: 15000, value: 17500, cur: "EUR", last: "", due: "2026-11-10", late: true },
      { id: "wh0002", n: "Ιανός", units: 4000, value: 3900, cur: "EUR", last: "", due: "", late: false }]));
    assert.equal(JSON.stringify(P.consign({ readJSON: () => null, today: "2026-12-21", now: 1 })), "[]");
  } finally { delete globalThis.OrosStockCore; }
});

test("the widget is on the board, reads only, opens Stock's Consignment", () => {
  assert.deepEqual(L.WIDGETS.consign.sizes, ["S", "M", "L"]);
  assert.equal(L.PROFILES.all.indexOf("consign"), L.PROFILES.all.indexOf("runout") + 1);
  assert.equal(L.PROFILES.shop.indexOf("consign"), L.PROFILES.shop.indexOf("runout") + 1);
  assert.ok(L.inTab("consign", "shop") && L.inTab("consign", "money") && !L.inTab("consign", "work"));
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- Πίνακας proposal 22 (BR-TODAY-80)"), j = tj.indexOf("  // ---------- Πίνακας proposal 17 (BR-TODAY-79)");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(|H\.act\(/);
  assert.match(w, /H\.open\("stock", \{ view: "cons" \}\)/);
  assert.match(w, /cashMoney\(x\.value, x\.cur \|\| "EUR"\)/);
  assert.match(tj, /localStorage\.getItem\("oros-today-consign"\)/);
  assert.match(tj, /if \(id === "consign"\) return consignWidget\(it\);/);
  assert.match(read("today/host.js"), /    consign: consign,/);
  assert.match(read("stock/core.js"), /addMonths: addMonths, firstIn: firstIn/);
});

test("strings in EN, EL and DE; help in three languages; Bible", () => {
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  ["w.consign", "d.consign", "cn.due", "cn.late", "cn.none", "cn.held", "cn.held1", "cn.value", "cn.last", "cn.row", "cn.empty"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k + " EN+EL");
    assert.ok(de.indexOf('"' + k + '":') > 0, k + " DE");
  });
  assert.match(read("today/help.en.txt"), /`Bookstore consignments`/);
  assert.match(read("today/help.el.txt"), /`Παρακαταθήκες βιβλιοπωλείων`/);
  assert.match(read("i18n/de/help/today.txt"), /`Kommissionen bei Buchhandlungen`/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-80 · bookstore consignments/);
});
