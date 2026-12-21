// Πίνακας proposal 5 (BR-TODAY-59, Chris 2026-12-21): one period for the
// number row and the money chart, compared with a year earlier.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const A = require("../today/agg.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("Budget's stats carry the same twelve months a year earlier", () => {
  globalThis.OrosBudgetFeed = require("../budget/feed.js");
  delete require.cache[require.resolve("../budget/today.js")];
  const P = require("../budget/today.js");
  const raw = { set: { cur: "EUR" }, acc: [],
    tx: [{ id: "a", d: "2025-12-03", k: "i", a: 100 }, { id: "b", d: "2025-01-10", k: "o", a: 40 },
         { id: "c", d: "2024-12-31", k: "i", a: 7 }, { id: "d", d: "2026-12-01", k: "i", a: 900 }] };
  const o = P.stats({ today: "2026-12-20", lang: "en", addDays: A.addDays, diff: A.diff, readJSON: () => raw });
  assert.equal(o.py.length, 12);
  assert.equal(o.py[0].mk, "2025-01");
  assert.equal(o.py[11].mk, "2025-12");
  assert.deepEqual(o.py[11], { mk: "2025-12", i: 100, o: 0 });
  assert.deepEqual(o.py[0], { mk: "2025-01", i: 0, o: 40 });
  assert.equal(o.months[11].i, 900, "this year's months are untouched");
  assert.ok(!o.py.some((m) => m.i === 7), "older than two years counts nowhere");
});

test("the period: four choices on this device, sums and a year-ago line", () => {
  const tj = read("today/today.js");
  assert.match(tj, /var PERIODS = \["m", "q", "ytd", "12m"\], PD_KEY = "oros-today-period";/);
  const i = tj.indexOf("  function periodLen(ms, p) {"), j = tj.indexOf("  function kpiTiles(v, p) {");
  const f = new Function("period", tj.slice(i, tj.indexOf("\n  }\n", tj.indexOf("function periodSum")) + 4) + "\nreturn { periodLen, pct, periodSum };");
  const ms = Array.from({ length: 12 }, (_, k) => ({ mk: "2026-" + String(k + 1).padStart(2, "0"), i: 10, o: 1 }));
  assert.equal(f("m").periodLen(ms), 1);
  assert.equal(f("q").periodLen(ms), 3);
  assert.equal(f("m").periodLen(ms, "q"), 3, "a card's own period wins (BR-TODAY-61)");
  assert.equal(f("ytd").periodLen(ms), 12);
  assert.equal(f("ytd").periodLen(ms.slice(0, 7).map((m, k) => ({ ...m, mk: "2027-" + String(k + 1).padStart(2, "0") }))), 7);
  assert.equal(f("12m").periodSum(ms, "i", 3), 30);
  assert.equal(f("m").pct(150, 100), "+50%");
  assert.equal(f("m").pct(50, 100), "-50%");
  assert.equal(f("m").pct(5, 0), "");
  assert.ok(j > 0);
  assert.match(tj, /t\("k\.yoy", \{ m: cashMoney\(was, b\.cur\), p: pct\(now, was\) \}\)/);
  assert.match(tj, /class: "bar-ly in"/);
});

test("strings, help and Bible", () => {
  const tj = read("today/today.js");
  assert.ok(tj.includes('"pd.ytd": "This year"') && tj.includes('"pd.ytd": "Φέτος"'));
  assert.ok(read("i18n/de/today.js").includes('"pd.ytd": "Dieses Jahr"'));
  assert.ok(read("today/help.en.txt").includes("a year earlier"));
  assert.ok(read("today/help.el.txt").includes("πέρσι"));
  assert.ok(read("i18n/de/help/today.txt").includes("Vorjahr"));
  assert.ok(read("OROS_BIBLE.md").includes("BR-TODAY-59"));
});
