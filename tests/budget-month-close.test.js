// MC-1 (10.22.00, Chris 2026-12-12 card, «Αλάνθαστο Budget» proposal 7):
// a month closes (by itself on the 5th when every check is at zero, or
// through the Gate), keeps its totals of that moment, and later changes
// show in budget_lines closed_months; month_checks say what keeps a
// month open; reopening is a tombstone, with undo.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
global.window = global.window || {};
const M = require("../budget/match.js");
const G = require("../gate/gate.js");
let R;
test.before(async () => { R = await import("../relay/gate.js"); });

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const NOW = Date.UTC(2026, 11, 5, 9, 0, 0);
let seq = 0;
const newId = () => "x" + (++seq);
function base() {
  return { ver: 1, set: { m: 1, cur: "EUR" }, tombs: {}, acc: [{ id: "pir", m: 1, n: "Πειραιώς" }], area: [], cats: [], rule: [],
    tx: [
      { id: "a1", m: 10, d: "2026-11-03", a: 5000, k: "o", c: "o-groc", ac: "pir", src: "bank", ot: "LIDL" },
      { id: "a2", m: 10, d: "2026-11-10", a: 20000, k: "i", c: "i-free", ac: "pir", src: "bank", ot: "IRIS" },
      { id: "l-pl-s1234567-o9", m: 10, d: "2026-11-12", a: 3000, k: "i", src: "pl", n: "#9 · Αντικαταβολή" },
      { id: "a3", m: 10, d: "2026-12-01", a: 700, k: "o", ac: "pir", src: "bank", ot: "?" },
    ] };
}

test("month checks: zero for a tidy month; an uncategorised line or an order paid online without its line keeps it open", () => {
  const d = base();
  const ok = M.monthChecks(d.tx, "2026-11", { accs: d.acc, feeds: [] });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(M.monthChecks(d.tx, "2026-12", { accs: d.acc, feeds: [] }).uncategorised, 1);
  const tx2 = d.tx.concat([{ id: "l-pl-s1234567-o10", m: 1, d: "2026-11-20", a: 900, k: "i", src: "pl", n: "#10 · PayPal" }]);
  const c2 = M.monthChecks(tx2, "2026-11", { accs: d.acc, feeds: [], stale: 1 });
  assert.deepEqual([c2.orders_without_payment, c2.stale_feeds, c2.ok], [1, 1, false]);
  assert.deepEqual(M.monthTotals(d.tx, "2026-11", d.acc), { i: 20000, o: 5000, n: 2 });   // the Ledger record counts nowhere
});

test("Gate budget_month: close keeps the totals; later changes show; reopen; undo", () => {
  const c = G.budgetWrite("month", base(), { month: "2026-11", action: "close" }, NOW, newId);
  assert.equal(c.ok, true, c.err);
  assert.deepEqual(c.data.mcl, [{ id: "2026-11", m: NOW, by: "claude", i: 20000, n: 2, o: 5000, t: NOW }]);
  assert.match(G.budgetWrite("month", c.data, { month: "2026-11", action: "close" }, NOW + 1, newId).err, /closed already/);
  assert.match(G.budgetWrite("month", base(), { month: "2026-12", action: "close" }, NOW, newId).err, /has not ended/);
  // a later change to November
  const d2 = JSON.parse(JSON.stringify(c.data));
  d2.tx[0].a = 5500; d2.tx[0].m = NOW + 5000;
  const L = G.budgetLines(d2, { from: "2026-11-01", to: "2026-11-30", checks: true }, null, "2026-12-05", { M, inv: null });
  assert.deepEqual(L.data.closed_months, [{ month: "2026-11", closed_on: "2026-12-05", by: "claude", changed_after_close: ["a1"],
    totals_at_close: { income: "200.00", expenses: "50.00", entries: 2 } }]);
  assert.equal(L.data.month_checks[0].month, "2026-11");
  assert.equal(L.data.month_checks[0].ok, true);
  // reopen, then undo of the reopen brings it back
  const r = G.budgetWrite("month", c.data, { month: "2026-11", action: "reopen" }, NOW + 10000, newId);
  assert.equal(r.ok, true, r.err);
  assert.deepEqual(r.data.mcl, []);
  assert.ok(r.data.tombs["mcl:2026-11"] > NOW);
  const u = G.budgetUndo(r.data, r.undo, NOW + 20000);
  assert.equal(u.data.mcl.length, 1);
  assert.equal(u.data.tombs["mcl:2026-11"], undefined);
});

test("wiring: Budget closes by itself on the 5th, keeps mcl, the note and Reopen; relay and Assistant tools", () => {
  const src = read("budget/budget.js");
  assert.match(src, /\{ key: "mcl",  tomb: "mcl",  norm: normMcl \}/);
  assert.match(src, /autoClose\(\);      \/\/ MC-1/);
  assert.match(src, /if \(\+today\.slice\(8, 10\) < 5\) return null;/);
  assert.match(src, /\("mcl:" \+ mk\) in data\.tombs/);
  assert.match(read("budget/index.html"), /id="month-closed"/);
  ["mc.closed", "mc.since", "mc.reopen", "mc.reopened", "mc.auto"].forEach((k) => {
    assert.equal(src.split('"' + k + '":').length - 1, 2, k);
    assert.match(read("i18n/de/budget.js"), new RegExp('"' + k.replace(".", "\\.") + '":'));
  });
  const t = R.TOOLS.find((x) => x.name === "budget_month");
  assert.deepEqual(t.inputSchema.required, ["month", "action"]);
  assert.equal(R.NEW_TOOLS.indexOf("budget_month"), -1);   // NL-TOOLS (2026-12-22) pushed it out of NEW_TOOLS (8 at most); gate_tools still lists it
  assert.match(read("assistant/core.js"), /budget_month: "month"/);
});
