// Πίνακας proposal 16 (BR-TODAY-74): stock that runs out in X days, print order card.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

const NOW = Date.UTC(2026, 9, 12, 10, 0, 0), TODAY = "2026-10-12";
const k = (n) => n * 1000;
const item = (id, extra) => Object.assign({ id, m: 1000, name: "Item " + id, unit: "pcs" }, extra || {});
const mv = (id, t, d, lines) => ({ id, m: 1000, t, d, lines });

test("the provider: days left at the 30-day pace, soonest first, ≤ 90 days", () => {
  globalThis.OrosStockCore = require("../stock/core.js");
  try {
    const P = require("../stock/today.js");
    const raw = { items: [item("item01"), item("item02"), item("item03", { arch: 1 }), item("item04"), item("item05")], cats: [], units: [], sups: [], tombs: {},
      moves: [
        mv("m00001", "in", "2026-09-01", [{ i: "item01", q: k(30) }, { i: "item02", q: k(300) }, { i: "item03", q: k(5) }, { i: "item04", q: k(10) }, { i: "item05", q: k(2) }]),
        mv("m00002", "out", "2026-10-01", [{ i: "item01", q: k(-15) }, { i: "item02", q: k(-3) }, { i: "item03", q: k(-3) }, { i: "item05", q: k(-2) }])
      ] };
    const r = P.runout({ readJSON: () => raw, today: TODAY, now: NOW });
    // item01: 15 left, 0.5 a day → 30 days; item02: 297 left, 0.1 a day → too far; item03 archived;
    // item04 has no pace; item05 is out (0 days)
    assert.deepEqual(r.map((x) => [x.id, x.q, x.days, x.out]), [["item05", 0, 0, true], ["item01", k(15), 30, false]]);
    assert.deepEqual(P.runout({ readJSON: () => null, today: TODAY, now: NOW }), []);
  } finally { delete globalThis.OrosStockCore; }
});

test("the widget is on the board, reads only, makes the Kanban card through asNew", () => {
  assert.deepEqual(L.WIDGETS.runout.sizes, ["S", "M", "L", "F"]);
  assert.equal(L.PROFILES.all.indexOf("runout"), L.PROFILES.all.indexOf("pre") + 1);
  assert.equal(L.PROFILES.shop.indexOf("runout"), L.PROFILES.shop.indexOf("pre") + 1);
  assert.ok(L.inTab("runout", "shop") && !L.inTab("runout", "money"));
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- Πίνακας proposal 16 (BR-TODAY-74)"), j = tj.indexOf("  // Πίνακας W7: the shell's command bar");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(|H\.act\(/);
  assert.match(w, /H\.open\("kanban", \{ asNew: nv \}\)/);
  assert.match(w, /note: t\("ro\.notes"/);
  assert.match(w, /H\.open\("stock", \{ item: x\.id \}\)/);
  assert.match(tj, /localStorage\.getItem\("oros-today-runout"\)/);
  assert.match(tj, /if \(id === "runout"\) return runoutWidget\(it, res\);/);
  assert.match(read("today/host.js"), /    runout: runout,/);
  const K = require("../kanban/today.js"), got = [];
  K.open({ asNew: { title: "x" } }, { __orosOpenAt: (a, t) => got.push([a, t]), __orosOpenKanbanCard: () => got.push("card") });
  K.open({ board: "b", col: "c", card: "k" }, { __orosOpenAt: () => got.push("at"), __orosOpenKanbanCard: (a, b, c) => got.push([a, b, c]) });
  assert.deepEqual(got, [["kanban", { asNew: { title: "x" } }], ["b", "c", "k"]]);
  assert.match(read("kanban/tools.js"), /var nt = typeof x\.note === "string" \? x\.note : x\.description;/);
});

test("strings in EN, EL and DE; help in three languages; Bible", () => {
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  ["w.runout", "d.runout", "ro.left", "ro.days", "ro.d0", "ro.d1", "ro.card", "ro.cardFor", "ro.title", "ro.notes", "ro.row", "ro.none", "ro.hint"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k + " EN+EL");
    assert.ok(de.indexOf('"' + k + '":') > 0, k + " DE");
  });
  assert.match(read("today/help.en.txt"), /`Runs out soon`/);
  assert.match(read("today/help.el.txt"), /`Τελειώνει σύντομα`/);
  assert.match(read("i18n/de/help/today.txt"), /`Bald aufgebraucht`/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-74 · Πίνακας proposal 16/);
});
