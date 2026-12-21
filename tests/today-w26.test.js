// Πίνακας W26 (BR-TODAY-40): the number row (host stats + providers).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const A = require("../today/agg.js");
const L = require("../today/layout.js");

test("Budget's stats: balance in the main currency and 12 months in/out", () => {
  globalThis.OrosBudgetFeed = require("../budget/feed.js");
  globalThis.OrosBudgetPlan = require("../budget/plan.js");
  globalThis.OrosBudgetLoans = require("../budget/loans.js");
  const P = require("../budget/today.js");
  const raw = {
    set: { cur: "EUR" },
    acc: [{ id: "a1", n: "Bank", o: 100000 }, { id: "a2", n: "USD", o: 5000, cur: "USD" }],
    tx: [{ id: "t1", d: "2026-12-01", k: "o", a: 20000, ac: "a1" }, { id: "t2", d: "2026-12-05", k: "i", a: 50000, ac: "a1" },
         { id: "t3", d: "2026-11-10", k: "i", a: 7000, ac: "a1" }, { id: "t4", d: "2026-12-28", k: "o", a: 999, ac: "a1" },
         { id: "t5", d: "2025-12-31", k: "i", a: 1, ac: "a1" }, { id: "t6", d: "2026-12-02", k: "i", a: 3, src: "pl" }]
  };
  const ctx = { today: "2026-12-20", lang: "en", addDays: A.addDays, diff: A.diff, readJSON: () => raw };
  const o = P.stats(ctx);
  assert.equal(o.cur, "EUR");
  assert.equal(o.bal, 100000 - 20000 + 50000 + 7000 + 1, "every entry up to today, the later one not");
  assert.equal(o.months.length, 12);
  assert.equal(o.months[0].mk, "2026-01");
  assert.deepEqual(o.months[11], { mk: "2026-12", i: 50000, o: 20000, ic: [{ n: "", a: 50000 }], oc: [{ n: "", a: 20000 }] }, "a later entry and a Ledger record outside an account count nowhere");
  assert.deepEqual(o.months[10], { mk: "2026-11", i: 7000, o: 0, ic: [{ n: "", a: 7000 }], oc: [] });
  assert.equal(P.stats({ ...ctx, readJSON: () => null }), null);
  const jan = P.stats({ ...ctx, today: "2026-01-15" });
  assert.equal(jan.months[0].mk, "2025-02");
  assert.equal(jan.months[11].mk, "2026-01");
});

test("Billing's stats: owed by age, top debtors, bills; names dropped under strict", () => {
  const saved = globalThis.OrosInvoicesCore;
  globalThis.OrosInvoicesCore = {
    STORAGE_KEY: "k", parse: () => ({ bills: [] }),
    dueRows: () => [{ id: "d1", who: "Acme", due: "2026-12-24", bal: 12000, cur: "EUR" },
                    { id: "d2", who: "Old", due: "2026-12-01", bal: 3000, cur: "EUR" },
                    { id: "d3", who: "Older", due: "2026-10-01", bal: 500, cur: "EUR" },
                    { id: "d4", who: "Acme", due: "2026-11-10", bal: 1000, cur: "EUR" },
                    { id: "d5", who: "US", due: "2026-12-24", bal: 99999, cur: "USD" },
                    { id: "d6", who: "Paid", due: "2026-12-01", bal: 0, cur: "EUR" }],
    live: () => [{ id: "b1", cur: "EUR" }, { id: "b2", cur: "USD" }],
    billBalance: (data, b) => ({ b1: 4000, b2: 7 })[b.id]
  };
  delete require.cache[require.resolve("../invoices/today.js")];
  const P = require("../invoices/today.js");
  const ctx = { today: "2026-12-20", cur: "EUR", addDays: A.addDays, diff: A.diff, readRaw: () => "{}" };
  const o = P.stats(ctx);
  assert.equal(o.cur, "EUR");
  assert.equal(o.owed, 16500);
  assert.equal(o.n, 4);
  assert.deepEqual(o.age, { due: 12000, a: 3000, b: 1000, c: 500 });
  assert.deepEqual(o.top[0], { who: "Acme", bal: 13000 });
  assert.equal(o.iowe, 4000);
  assert.equal(o.bills, 1);
  assert.equal(o.other, true);
  assert.deepEqual(P.stats({ ...ctx, strict: true }).top, []);
  assert.equal(P.stats({ ...ctx, cur: undefined }).cur, "USD", "with no Budget currency, the one with the most open");
  globalThis.OrosInvoicesCore = saved;
});

test("Shop's stats: the month, best titles, owed to creators", () => {
  const P = require("../shop/today.js");
  const d = { shops: { "glarolykoi.net": { m: Date.now(), cur: "EUR", x: {
    sales: { month: { o: 12, g: 34500, pe: 3 } },
    titles: { rows: [{ n: "Book A", q: 9, s: 9000 }, { n: "Book B", q: 2, s: 3000 }] },
    splits: { rows: [{ n: "X", rem: 1000 }, { n: "Y", rem: -5 }, { n: "Z", rem: 635 }] } } },
    "old.example": { m: 0 } } };
  const o = P.stats({ readJSON: () => d });
  assert.equal(o.shops.length, 1);
  assert.deepEqual(o.shops[0].month, { o: 12, g: 34500, pe: 3 });
  assert.equal(o.shops[0].titles[0].n, "Book A");
  assert.equal(o.shops[0].owe, 1635);
  assert.equal(P.stats({ readJSON: () => null }), null);
});

test("the shell asks only switched-on apps and nothing under Sensitive work", () => {
  const h = read("today/host.js");
  assert.match(h, /var STATS_APPS = \["budget", "invoices", "shop", "habits"\];/);
  assert.match(h, /if \(strictOn\(\)\) return Promise\.resolve\(\{ strict: true \}\);\n    return Promise\.all\(apps\.map\(function \(a\) \{ return loadApp\(a, version\); \}\)\)\.then\(function \(\) \{\n      var ctx = \{ today: today, now: now,/);
  assert.match(h, /stats: stats,/);
});

test("layout: the kpi widget, in the default and joined once", () => {
  assert.ok(L.WIDGETS.kpi);
  assert.ok(L.ids(L.defaults()).indexOf("kpi") === 3);
  const j = L.withKpi({ v: 3, items: [{ id: "top", size: "F" }, { id: "attn", size: "F" }, { id: "clock", size: "S" }] });
  assert.deepEqual(L.ids(j), ["top", "attn", "kpi", "clock"]);
  assert.deepEqual(L.ids(L.withKpi(j)), ["top", "attn", "kpi", "clock"]);
  assert.deepEqual(L.ids(L.withKpi({ v: 3, items: [{ id: "clock", size: "S" }] })), ["kpi", "clock"]);
  assert.ok(L.inTab("kpi", "money") && L.inTab("kpi", "shop") && !L.inTab("kpi", "life"));
  const js = read("today/today.js");
  assert.match(js, /if \(localStorage\.getItem\("oros-today-kpi"\)\) return;/);
  assert.match(js, /if \(id === "kpi"\) return kpiWidget\(it, res\);/);
  assert.match(js, /function cashMoney\(c, cur\) \{\n    if \(cashHidden\(\)\) return "•••";/, "Hide amounts covers the row");
  const de = read("i18n/de/today.js");
  ["w.kpi", "d.kpi", "k.bal", "k.in", "k.out", "k.owed", "k.owedLate", "k.owedNone", "k.orders", "k.wait", "k.prev", "k.open", "k.strict", "k.none"].forEach((k) => {
    assert.strictEqual(js.split('"' + k + '": "').length, 3, k);
    assert.ok(de.indexOf('"' + k + '"') >= 0, k + " DE");
  });
});
