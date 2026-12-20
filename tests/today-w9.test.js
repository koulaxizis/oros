// Πίνακας W9 (BR-TODAY-30): the cash of the next 30 days, from Budget's
// accounts, recurring entries and loans and Billing's invoices. A
// forecast only: nothing is booked.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const C = require("../today/cash.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("forecast: now → end, lowest point, first day below zero, in/out, one point a day", () => {
  const f = C.forecast({ cur: "EUR", start: 50000, other: 1,
    moves: [{ d: "2026-12-25", a: -80000, t: "Rent", app: "budget" }, { d: "2026-12-22", a: 20000, t: "INV-1", app: "invoices" },
            { d: "2027-01-10", a: 100000, t: "Salary" }],
    late: { in: 3000, out: 0 } }, "2026-12-20", 30);
  assert.equal(f.known, true);
  assert.equal(f.start, 50000);
  assert.equal(f.end, 90000);
  assert.deepEqual(f.low, { d: "2026-12-25", a: -10000 });
  assert.equal(f.neg, "2026-12-25");
  assert.equal(f.ins, 120000);
  assert.equal(f.outs, 80000);
  assert.equal(f.series.length, 31);
  assert.deepEqual(f.next.map((m) => m.t), ["INV-1", "Rent", "Salary"], "in day order");
  assert.deepEqual(f.late, { in: 3000, out: 0 });
  assert.equal(f.other, 1);
});

test("forecast: bad moves, days outside the range and no account are handled", () => {
  const f = C.forecast({ start: null, moves: [
    { d: "2026-12-19", a: -100 }, { d: "2027-02-01", a: -100 }, { d: "x", a: 1 }, { d: "2026-12-21", a: 1.5 },
    { d: "2026-12-21", a: 0 }, { d: "2026-12-21", a: 1e15 }, null, { d: "2026-12-21", a: -500, t: "a\u0000b" }] }, "2026-12-20", 30);
  assert.equal(f.known, false);
  assert.equal(f.start, null);
  assert.equal(f.neg, null, "no account: never «below zero»");
  assert.equal(f.next.length, 1);
  assert.equal(f.next[0].t, "a b");
  assert.equal(f.cur, "EUR");
  assert.equal(C.forecast({}, "bad", 30), null);
  const many = C.forecast({ start: 0, moves: Array.from({ length: 20 }, (_, i) => ({ d: "2026-12-21", a: i + 1 })) }, "2026-12-20", 30);
  assert.equal(many.next.length, C.NEXT_MAX);
  assert.equal(C.forecast({ start: 0 }, "2026-12-20", 999).days, 90);
});

test("Budget's cash: main-currency accounts today, later entries, recurring from tomorrow", () => {
  globalThis.OrosBudgetFeed = require("../budget/feed.js");
  globalThis.OrosBudgetPlan = require("../budget/plan.js");
  globalThis.OrosBudgetLoans = require("../budget/loans.js");
  const P = require("../budget/today.js");
  const A = require("../today/agg.js");
  const raw = {
    set: { cur: "EUR" },
    acc: [{ id: "a1", n: "Bank", o: 100000 }, { id: "a2", n: "USD", o: 5000, cur: "USD" }],
    tx: [{ id: "t1", d: "2026-12-01", k: "o", a: 20000, ac: "a1" }, { id: "t2", d: "2026-12-28", k: "o", a: 5000, ac: "a1", n: "Gift" },
         { id: "t3", d: "2026-12-28", k: "o", a: 9, ac: "a2" }],
    rec: [{ id: "r1", k: "o", f: "m", a: 60000, s: "2026-01-01", n: "Rent" }, { id: "r2", k: "i", f: "m", a: 150000, s: "2026-01-15", n: "Pay" }]
  };
  const ctx = { today: "2026-12-20", lang: "en", addDays: A.addDays, readJSON: () => raw };
  const o = P.cash(ctx, 30);
  assert.equal(o.cur, "EUR");
  assert.equal(o.start, 80000);
  assert.equal(o.other, 1);
  const m = o.moves.map((x) => [x.d, x.a, x.t]).sort();
  assert.ok(m.some((x) => x[0] === "2026-12-28" && x[1] === -5000), "a later entry in the main currency");
  assert.ok(m.some((x) => x[0] === "2027-01-01" && x[1] === -60000 && x[2] === "Rent"), "recurring out");
  assert.ok(m.some((x) => x[0] === "2027-01-15" && x[1] === 150000), "recurring in");
  assert.ok(!m.some((x) => x[0] === "2026-12-20"), "today's recurring may be booked already: not counted");
  assert.ok(!m.some((x) => x[1] === -9), "another currency's entries are left out");
  assert.equal(P.cash({ ...ctx, readJSON: () => null }, 30), null);
  const f = C.forecast(o, "2026-12-20", 30);
  assert.equal(f.end, 80000 - 5000 - 60000 + 150000);
});

test("Billing's cash: owed to you in, bills out, past their day = late; names dropped under strict", () => {
  const saved = globalThis.OrosInvoicesCore;
  globalThis.OrosInvoicesCore = {
    STORAGE_KEY: "k", parse: () => ({ bills: [] }),
    dueRows: () => [{ id: "d1", num: "A-1", who: "Acme", due: "2026-12-24", bal: 12000, cur: "EUR" },
                    { id: "d2", num: "A-0", who: "Old", due: "2026-12-01", bal: 3000, cur: "EUR" },
                    { id: "d3", num: "A-2", who: "US", due: "2026-12-24", bal: 999, cur: "USD" }],
    live: () => [{ id: "b1", num: "S-1", due: "2026-12-30", cur: "EUR", sup: { name: "Power" } },
                 { id: "b2", num: "S-0", due: "2026-12-10", cur: "EUR", sup: { name: "Water" } },
                 { id: "b3", num: "S-9", due: "2027-03-01", cur: "EUR", sup: { name: "Far" } }],
    billBalance: (data, b) => ({ b1: 4000, b2: 1500, b3: 7 })[b.id]
  };
  delete require.cache[require.resolve("../invoices/today.js")];
  const P = require("../invoices/today.js");
  const A = require("../today/agg.js");
  const ctx = { today: "2026-12-20", cur: "EUR", addDays: A.addDays, readRaw: () => "{}" };
  const o = P.cash(ctx, 30);
  assert.deepEqual(o.moves.map((x) => [x.d, x.a, x.t]), [["2026-12-24", 12000, "A-1 · Acme"], ["2026-12-30", -4000, "S-1 · Power"]]);
  assert.deepEqual(o.late, { in: 3000, out: 1500 });
  const s = P.cash({ ...ctx, strict: true }, 30);
  assert.deepEqual(s.moves.map((x) => x.t), ["A-1", "S-1"]);
  globalThis.OrosInvoicesCore = saved;
});

test("the shell: only with Budget or Billing on, nothing under Sensitive work", () => {
  const h = read("today/host.js");
  assert.match(h, /function cash\(days, only\)/);
  // item 17 (BR-TODAY-51): Shop and Timesheet join with possible amounts only
  assert.match(h, /var CASH_APPS = \["budget", "invoices", "shop", "timesheet"\];/);
  assert.match(h, /CASH_APPS\.indexOf\(a\.id\) >= 0 && A\.appOn\(data, a\.id\) && \(!Array\.isArray\(only\)/);
  assert.match(h, /if \(!apps\.some\(function \(a\) \{ return a\.id === "budget" \|\| a\.id === "invoices"; \}\)\) return Promise\.resolve\(null\);\s*if \(strictOn\(\)\) return Promise\.resolve\(\{ strict: true \}\);/);
  assert.match(h, /cash: cash,/);
  assert.match(read("today/index.html"), /<script src="cash\.js\?v=[^"]+"><\/script>/);
});

test("the widget: in the layout and profiles, no markup strings, Hide amounts, strings EN/EL/DE", () => {
  const L = require("../today/layout.js");
  assert.equal(L.WIDGETS.cash.def, "L");
  ["all", "freelancer", "shop"].forEach((p) => assert.ok(L.PROFILES[p].includes("cash"), p));
  assert.ok(L.ORDER.includes("cash"));
  const js = read("today/today.js");
  const w = js.slice(js.indexOf("function cashLoad"), js.indexOf("function askWidget"));
  assert.ok(w.length > 500);
  assert.doesNotMatch(w, /innerHTML|insertAdjacentHTML/);
  assert.match(w, /createElementNS/);
  assert.match(w, /state\(\)\.hide/);
  assert.match(w, /"•••"/);
  assert.match(w, /H\.open\("budget"\)/);
  assert.match(js, /if \(id === "cash"\) return cashWidget\(it, res\);/);
  const de = read("i18n/de/today.js");
  ["w.cash", "d.cash", "cs.now", "cs.end", "cs.low", "cs.neg", "cs.in", "cs.out", "cs.late", "cs.other", "cs.noAcc", "cs.none", "cs.strict", "cs.wait", "cs.hint", "cs.chart", "cs.open"].forEach((k) => {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " EN + EL");
    assert.ok(de.includes('"' + k + '":'), k + " DE");
  });
  assert.match(read("today/help.en.txt"), /## Cash of the next 30 days/);
  assert.match(read("today/help.el.txt"), /## Ταμείο των επόμενων 30 ημερών/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-30 · Πίνακας W9/);
});
