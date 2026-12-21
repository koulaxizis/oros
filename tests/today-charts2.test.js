// Πίνακας proposal 6 (BR-TODAY-63): categories, plan and actual, clients, weeks.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const A = require("../today/agg.js");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("Budget's stats carry this year's plan against actual, only when the year has a plan", () => {
  globalThis.OrosBudgetFeed = require("../budget/feed.js");
  globalThis.OrosBudgetPlan = require("../budget/plan.js");
  delete require.cache[require.resolve("../budget/today.js")];
  const P = require("../budget/today.js");
  const BP = globalThis.OrosBudgetPlan;
  const cell = (mk, k, a, c) => ({ id: BP.plnId(mk, k, "", c || ""), m: 1, a, ar: "", c: c || "", k, mk });
  const raw = { set: { cur: "EUR" }, acc: [],
    tx: [{ id: "a", d: "2026-03-03", k: "o", a: 500 }, { id: "b", d: "2026-03-10", k: "i", a: 2000 }, { id: "c", d: "2026-12-30", k: "o", a: 9 }],
    pln: [cell("2026-03", "o", 400), cell("2026-03", "i", 1000, "x1"), cell("2026-03", "i", 500, "x2")] };
  const ctx = { today: "2026-12-20", lang: "en", addDays: A.addDays, diff: A.diff, readJSON: () => raw };
  const o = P.stats(ctx);
  assert.equal(o.plan.y, 2026);
  assert.equal(o.plan.months.length, 12);
  assert.deepEqual(o.plan.months[2], { mk: "2026-03", pi: 1500, po: 400, ai: 2000, ao: 500 });
  assert.equal(o.plan.months[11].ao, 0, "an entry after today is not counted");
  assert.equal(P.stats({ ...ctx, readJSON: () => ({ ...raw, pln: [] }) }).plan, undefined);
});

test("Billing's stats: revenue by client (12 months) and by week (8 weeks); no names under strict", () => {
  const saved = globalThis.OrosInvoicesCore;
  const docs = [
    { id: "d1", cur: "EUR", date: "2026-12-21", who: "Acme", t: 10000 },
    { id: "d2", cur: "EUR", date: "2026-12-15", who: "Beta", t: 4000 },
    { id: "d3", cur: "EUR", date: "2026-12-14", who: "Acme", t: 1000, cred: true },
    { id: "d4", cur: "EUR", date: "2025-06-01", who: "Old", t: 99999 },
    { id: "d5", cur: "USD", date: "2026-12-20", who: "US", t: 5 },
    { id: "d6", cur: "EUR", date: "2026-12-21", who: "Draft", t: 7, draft: true }
  ];
  globalThis.OrosInvoicesCore = {
    STORAGE_KEY: "k", parse: () => ({ bills: [], docs }), dueRows: () => [], live: (l) => l, billBalance: () => 0,
    counts: (d) => !d.draft, sign: (d) => (d.cred ? -1 : 1), totals: (d) => ({ total: d.t }), partyName: (data, d) => d.who
  };
  delete require.cache[require.resolve("../invoices/today.js")];
  const P = require("../invoices/today.js");
  const ctx = { today: "2026-12-23", cur: "EUR", lang: "en", addDays: A.addDays, diff: A.diff, readRaw: () => "x", strict: false };
  const o = P.stats(ctx);
  assert.deepEqual(o.cli, [{ who: "Acme", a: 9000 }, { who: "Beta", a: 4000 }]);
  assert.equal(o.wk.length, 8);
  assert.equal(o.wk[7].w, "2026-12-21", "weeks start on Monday");
  assert.equal(o.wk[7].a, 10000);
  assert.equal(o.wk[6].a, 3000, "the week of the 14th: 4000 − a 1000 credit note");
  assert.deepEqual(P.stats({ ...ctx, strict: true }).cli, []);
  globalThis.OrosInvoicesCore = saved;
});

test("the widgets: layout, options, categories summed by name", () => {
  ["cats", "plan", "clients", "week"].forEach((id) => assert.ok(L.WIDGETS[id], id));
  assert.ok(L.inTab("plan", "money") && L.inTab("week", "shop"));
  const l = L.norm({ v: 3, items: [{ id: "cats", size: "M", o: { per: "q", k: "i" } }, { id: "plan", size: "L", o: { k: "x" } }] });
  assert.deepEqual(l.items[0].o, { per: "q", k: "i" });
  assert.equal(l.items[1].o, undefined);
  const tj = read("today/today.js");
  const i = tj.indexOf("  function catRows(ms, key) {");
  const f = new Function(tj.slice(i, tj.indexOf("\n  }\n", i) + 4) + "\nreturn catRows;")();
  const rows = f([{ oc: [{ n: "Rent", a: 500 }, { n: "", a: 20 }] }, { oc: [{ n: "Rent", a: 500 }, { n: "Food", a: 300 }] }], "oc");
  assert.deepEqual(rows, [{ n: "Rent", a: 1000 }, { n: "Food", a: 300 }, { n: "", a: 20 }]);
  const body = tj.slice(i, tj.indexOf("  // Πίνακας W18 (BR-TODAY-45)"));
  assert.doesNotMatch(body, /innerHTML|localStorage|fetch\(/);
  ["w.cats", "d.cats", "w.plan", "d.plan", "w.clients", "d.clients", "w.week", "d.week", "ct.out", "ct.in", "ct.list", "pl.in", "pl.out", "pl.tip",
   "pl.actual", "pl.plan", "cl.sub", "wk.sub", "wk.prev", "wk.aria", "wk.of", "op.k", "op.kO", "op.kI"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k);
    assert.ok(read("i18n/de/today.js").includes('"' + k + '":'), k + " DE");
  });
});
