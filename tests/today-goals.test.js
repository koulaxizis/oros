// Πίνακας proposal 7 (BR-TODAY-64): goals with progress.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const A = require("../today/agg.js");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("goals are a synced field: checked, newest wins, kept in name order", () => {
  const g = [{ k: "in", p: "m", t: 300000 }, { k: "habit", p: "w", t: 5, h: "h1" }];
  let d = A.setField(A.normData({}), "goals", g, 1000);
  assert.deepEqual(A.goalsOf(d), g);
  assert.equal(d.goals.m, 1000);
  // bad ones are refused: unknown kind, habit without id, extra key, zero, too many
  [[{ k: "x", p: "m", t: 1 }], [{ k: "habit", p: "m", t: 1 }], [{ k: "in", p: "m", t: 1, h: "a" }], [{ k: "in", p: "m", t: 0 }],
   [{ k: "in", p: "q", t: 1 }], Array.from({ length: 9 }, () => ({ k: "in", p: "m", t: 1 }))].forEach((bad) => {
    assert.deepEqual(A.goalsOf(A.setField(d, "goals", bad, 2000)), g);
  });
  const other = A.setField(A.normData({}), "goals", [{ k: "orders", p: "y", t: 50 }], 3000);
  assert.deepEqual(A.goalsOf(A.merge(d, other)), [{ k: "orders", p: "y", t: 50 }]);
  assert.deepEqual(A.goalsOf(A.merge(other, d)), [{ k: "orders", p: "y", t: 50 }]);
  assert.deepEqual(A.goalsOf({}), []);
  assert.equal(JSON.stringify(A.normData({ ver: 1, on: { v: true, m: 0 } })).includes("goals"), false, "an older slice keeps its bytes");
});

test("Habits' stats: days done, or the sum of a number habit, by week, month and year", () => {
  globalThis.OrosHabitsCore = require("../habits/core.js");
  delete require.cache[require.resolve("../habits/today.js")];
  const P = require("../habits/today.js");
  const comp = (h, d, extra) => Object.assign({ id: h + "|" + d, habitId: h, date: d, mtime: 1, del: false }, extra || {});
  const raw = { ver: 2, habits: [{ id: "run", name: "Run", days: [], mtime: 1, del: false },
                                 { id: "words", name: "Words", days: [], mtime: 1, del: false, num: { u: "w", t: 500, c: "ge", s: 100 } },
                                 { id: "gone", name: "Gone", days: [], mtime: 1, del: true }],
    comps: [comp("run", "2026-12-21"), comp("run", "2026-12-15"), comp("run", "2026-11-30"), comp("run", "2026-12-20", { del: true }),
            comp("words", "2026-12-22", { v: { a: [300, 1] } }), comp("words", "2026-12-01", { v: { a: [200, 1], b: [50, 1] } })] };
  const o = P.stats({ today: "2026-12-23", readJSON: () => raw, addDays: A.addDays });
  assert.deepEqual(o.list.map((x) => x.id), ["run", "words"]);
  assert.deepEqual([o.list[0].w, o.list[0].m, o.list[0].y], [1, 2, 3]);
  assert.deepEqual([o.list[1].w, o.list[1].m, o.list[1].num, o.list[1].u], [300, 550, true, "w"]);
});

test("progress and pace from the stats the Dashboard reads", () => {
  const tj = read("today/today.js");
  const i = tj.indexOf("  function goalNow(g, r, today) {"), j = tj.indexOf("  function goalFmt(x, n) {");
  const f = new Function(tj.slice(i, j) + "\nreturn { goalNow, goalFrac, goalPace };")();
  const r = { budget: { cur: "EUR", months: [{ mk: "2025-12", i: 900 }, { mk: "2026-11", i: 100 }, { mk: "2026-12", i: 50 }] },
              invoices: { cur: "EUR", mo: 70, yr: 700, wk: [{ a: 1 }, { a: 7 }] },
              shop: { shops: [{ month: { o: 3 }, year: { o: 30 } }, { month: { o: 2 } }] },
              habits: { list: [{ id: "run", n: "Run", num: false, u: "", w: 2, m: 5, y: 40 }] } };
  assert.equal(f.goalNow({ k: "in", p: "m" }, r, "2026-12-23").v, 50);
  assert.equal(f.goalNow({ k: "in", p: "y" }, r, "2026-12-23").v, 150);
  assert.equal(f.goalNow({ k: "sales", p: "w" }, r, "2026-12-23").v, 7);
  assert.equal(f.goalNow({ k: "sales", p: "y" }, r, "2026-12-23").v, 700);
  assert.equal(f.goalNow({ k: "orders", p: "m" }, r, "2026-12-23").v, 5);
  assert.equal(f.goalNow({ k: "orders", p: "y" }, r, "2026-12-23").v, 30);
  assert.equal(f.goalNow({ k: "habit", p: "m", h: "run" }, r, "2026-12-23").v, 5);
  assert.equal(f.goalNow({ k: "habit", p: "m", h: "nope" }, r, "2026-12-23"), null);
  assert.equal(f.goalFrac("w", "2026-12-21"), 1 / 7, "Monday");
  assert.equal(f.goalFrac("m", "2026-12-31"), 1);
  assert.equal(f.goalPace(10, 10, 0.2), "done");
  assert.equal(f.goalPace(5, 10, 0.5), "ok");
  assert.equal(f.goalPace(2, 10, 0.5), "behind");
  assert.ok(L.WIDGETS.goals && L.inTab("goals", "life"));
  const body = tj.slice(tj.indexOf("  function goalsWidget(it, res) {"), tj.indexOf("  // Πίνακας proposal 3 (BR-TODAY-62)"));
  assert.doesNotMatch(body, /innerHTML|localStorage|fetch\(/);
  assert.match(body, /H\.setSetting\("goals", list\)|goalSave\(n\)/);
});

test("strings in EN, EL and DE", () => {
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  ["w.goals", "d.goals", "gl.k.in", "gl.k.sales", "gl.k.orders", "gl.k.habit", "gl.habit", "gl.p.w", "gl.p.m", "gl.p.y", "gl.name", "gl.of",
   "gl.pace.done", "gl.pace.ok", "gl.pace.behind", "gl.nodata", "gl.empty", "gl.kind", "gl.per", "gl.target", "gl.add", "gl.need", "gl.full", "gl.del", "gl.hint"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k);
    assert.ok(de.includes('"' + k + '":'), k + " DE");
  });
});
