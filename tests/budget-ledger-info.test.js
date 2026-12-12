// PL-INFO (10.20.00, Chris 2026-12-12 card «Το Ledger έξω από τα
// σύνολα»): the shop's Production Ledger records (src "pl") outside an
// account are information: listed behind their own filter, counted in
// no total, chart, area result, limit or Plan; the bank line is the
// money (never a twin of a Ledger record any more). Gate and the
// Assistant's month summary say so.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
global.window = global.window || {};
const K = require("../budget/bank.js");
const G = require("../gate/gate.js");
const S = require("../assistant/summary.js");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const TX = [
  { id: "l-pl-x-e67", m: 1, d: "2026-12-05", a: 15000, k: "o", c: "", n: "Ledger cost", src: "pl" },
  { id: "l-pl-x-o9", m: 1, d: "2026-12-05", a: 2426, k: "i", c: "", n: "Order 9", src: "pl", ac: "acc1" },   // took a bank line's place (PL-3)
  { id: "l-pl-x-o8", m: 1, d: "2026-12-05", a: 1300, k: "i", c: "", n: "Order 8", src: "pl", ac: "gone" },   // its account is gone
  { id: "bbank1", m: 1, d: "2026-12-05", a: 15000, k: "o", c: "", n: "IRIS", src: "bank", ac: "acc1" }
];

test("budget.js counted: a Ledger record counts only inside a live account", () => {
  const src = read("budget/budget.js");
  const a = src.indexOf("  function counted(x)"), b = src.indexOf("\n", src.indexOf("  function countedTx(list)"));
  const ctx = { data: { acc: [{ id: "acc1" }], tx: TX }, findIn: (l, id) => l.find((x) => x.id === id) || null };
  vm.runInNewContext(src.slice(a, b) + "; this.counted = counted; this.countedTx = countedTx;", ctx);
  assert.deepEqual(ctx.countedTx().map((x) => x.id), ["l-pl-x-o9", "bbank1"]);
  // where it applies
  assert.match(src, /return data\.tx\.filter\(function \(x\) \{ return counted\(x\) && \(!v \|\| areaOf\(x\) === v\); \}\);/);
  assert.match(src, /tx: rolledTx\(countedTx\(data\.tx\)\)/);
  assert.match(src, /totals\(countedTx\(data\.tx\), mk\)/);
  assert.match(src, /if \(filter === "pl"\) \{ if \(counted\(x\)\) return false; \}\n    else if \(!query && !counted\(x\)\) return false;/);
  assert.match(src, /add\("pl", t\("flt\.pl"/);
  assert.match(src, /if \(counted\(x\)\) \{ if \(x\.k === "i"\) dayIn/);
  assert.match(src, /if \(PL_INFO \|\| !B \|\| !B\.shopTwins\) return \[\];/);
  const ov = read("budget/overviewui.js");
  ["O.perArea(CTX()", "O.wholeYear(CTX()", "O.areaYear(CTX()"].forEach((s) => assert.ok(ov.includes(s), s));
  ["flt.pl", "pl.info"].forEach((k) => {
    assert.equal(src.split('"' + k + '":').length - 1, 2, k + " EN + EL");
    assert.match(read("i18n/de/budget.js"), new RegExp('"' + k.replace(".", "\\.") + '":'));
  });
});

test("bank import: a Ledger record is never the twin of a bank line, a payout comes in", () => {
  const items = [{ d: "2026-12-06", amt: -15000, text: "IRIS ΠΛΗΡΩΜΗ" }, { d: "2026-12-07", amt: 9935, text: "VIVA WALLET PAYOUT" }];
  const r = K.plan(items, { ac: "acc2", tx: [TX[0], Object.assign({}, TX[1], { ac: "", a: 9935, d: "2026-12-06" })] });
  assert.deepEqual(r.map((x) => [x.st, x.on, !!x.adopt]), [["new", true, false], ["new", true, false]]);
});

test("Gate budget_lines and the month summary: not_counted, and out of the totals", () => {
  const raw = { set: { cur: "EUR" }, acc: [{ id: "acc1", n: "Alpha" }], tombs: {}, tx: TX };
  const r = G.budgetLines(raw, { from: "2026-12-01", to: "2026-12-31" });
  assert.equal(r.ok, true, r.err);
  const by = Object.fromEntries(r.data.lines.map((x) => [x.id, x]));
  assert.equal(by["l-pl-x-e67"].not_counted, true);
  assert.equal(by["l-pl-x-o8"].not_counted, true);
  assert.equal(by["l-pl-x-o9"].not_counted, undefined);
  assert.equal(by.bbank1.not_counted, undefined);
  const m = S.budgetMonth(raw, "2026-12", "en");
  assert.equal(m.expenses, 150);
  assert.equal(m.income, 24.26);
  assert.equal(m.entries, 2);
  assert.equal(m.ledger_not_counted, 2);
});
