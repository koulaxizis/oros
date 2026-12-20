// YP-1 (Γλαρόλυκοι inbox gl-20261219-budget-plan, Chris card 2026-12-18
// «Ναι, ανά μήνα με εποχικότητα»): Budget › Plan › Year plan, the year's
// planned income and expenses per month, area and kind (optionally per main
// category), and the Gate / Assistant tool budget_plan that reads it beside
// the actual amounts and sets it (all or none, ≤ 200 cells, undo, queued).
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
global.window = global.window || {};
const G = require("../gate/gate.js");
const P = require("../budget/plan.js");
const C = require("../assistant/core.js");
let R;
test.before(async () => { R = await import("../relay/gate.js"); });

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const NOW = Date.UTC(2026, 11, 19, 12, 0, 0);
const newId = () => "x1";
function base() {
  return { ver: 1, set: { m: 1, cur: "EUR" }, tombs: {}, acc: [{ id: "pir", m: 1, n: "Πειραιώς" }],
    area: [{ id: "pub", m: 1, col: 1, n: "Εκδόσεις", q: "" }, { id: "snd", m: 1, col: 2, n: "Ηχοληψίες", q: "" }],
    cats: [{ id: "print", m: 1, name: "Τυπογραφείο", k: "o" }, { id: "paper", m: 1, name: "Χαρτί", k: "o", p: "print" }], rule: [],
    tx: [
      { id: "a1", m: 10, d: "2027-01-10", a: 150000, k: "i", c: "i-free", dm: "pub", ac: "pir" },
      { id: "a2", m: 10, d: "2027-01-12", a: 40000, k: "o", c: "paper", dm: "pub", ac: "pir" },
      { id: "a3", m: 10, d: "2027-01-15", a: 9000, k: "o", c: "o-bills", ac: "pir" },
      { id: "l-pl-s1-o1", m: 10, d: "2027-01-16", a: 3000, k: "i", src: "pl", dm: "pub" },   // Ledger only: counts nowhere
      { id: "a4", m: 10, d: "2027-02-02", a: 60000, k: "i", c: "i-free", dm: "snd", ac: "pir" }
    ] };
}

test("the id is the same in plan.js, budget.js and gate.js", () => {
  const src = read("budget/budget.js");
  const B = new Function(src.slice(src.indexOf("  function plnHash("), src.indexOf("  function normPln(")) + "\nreturn { plnId };")();
  [["2027-01", "i", "pub", ""], ["2027-12", "o", "", "print"], ["1999-02", "o", "a-very-long-area-id-0123456789", "cat"]].forEach((a) => {
    const id = P.plnId.apply(null, a);
    assert.equal(id, B.plnId.apply(null, a));
    assert.equal(id, G.plnIdG.apply(null, a));
    assert.match(id, /^[a-z0-9-]{1,64}$/);
  });
  assert.notEqual(P.plnId("2027-01", "i", "pub", ""), P.plnId("2027-01", "o", "pub", ""));
  assert.notEqual(P.plnId("2027-01", "i", "pub", ""), P.plnId("2027-01", "i", "", "pub"));
});

test("Gate budget_plan: set cells all or none, read them beside the actuals, remove, undo", () => {
  const w = G.budgetWrite("plan", base(), { cells: [
    { month: "2027-01", kind: "income", area: "Εκδόσεις", amount: "2400" },
    { month: "2027-01", kind: "expense", area: "εκδοσεις", amount: "800.50" },
    { month: "2027-01", kind: "expense", area: "Εκδόσεις", category: "Τυπογραφείο", amount: "300" },
    { month: "2027-02", kind: "income", area: "Ηχοληψίες", amount: 500 },
    { month: "2027-02", kind: "expense", amount: "0" }
  ] }, NOW, newId);
  assert.equal(w.ok, true, w.err);
  assert.equal(w.data.pln.length, 5);
  const c0 = w.data.pln.find((x) => x.mk === "2027-01" && x.k === "i");
  assert.deepEqual(Object.keys(c0), ["id", "m", "a", "ar", "c", "k", "mk"]);
  assert.deepEqual([c0.a, c0.ar, c0.c, c0.m], [240000, "pub", "", NOW]);
  assert.match(w.text, /5 plan cells set/);
  // the same again changes nothing
  assert.match(G.budgetWrite("plan", w.data, { cells: [{ month: "2027-01", kind: "income", area: "Εκδόσεις", amount: "2400.00" }] }, NOW + 1, newId).err, /Nothing would change/);
  // all or none: one bad cell, nothing set
  const bad = [
    [{ month: "2027-13", kind: "income", amount: "1" }, /month must be YYYY-MM/],
    [{ month: "2027-01", kind: "gift", amount: "1" }, /kind must be/],
    [{ month: "2027-01", kind: "income", area: "Μουσική", amount: "1" }, /no area "Μουσική"\. Areas: Εκδόσεις, Ηχοληψίες/],
    [{ month: "2027-01", kind: "expense", category: "Χαρτί", amount: "1" }, /subcategory; plan its main category/],
    [{ month: "2027-01", kind: "expense", category: "Ταξίδια", amount: "1" }, /no expense category/],
    [{ month: "2027-01", kind: "expense", amount: "-5" }, /amount must be/],
    [{ month: "2027-01", kind: "expense", amount: "1.234" }, /amount must be/]
  ];
  bad.forEach(([cell, re]) => {
    const r = G.budgetWrite("plan", base(), { cells: [{ month: "2027-03", kind: "income", amount: "1" }, cell] }, NOW, newId);
    assert.equal(r.ok, false);
    assert.match(r.err, re);
  });
  assert.match(G.budgetWrite("plan", base(), { cells: [{ month: "2027-03", kind: "income", amount: "1" }, { month: "2027-03", kind: "income", area: "", amount: "2" }] }, NOW, newId).err, /the same cell as cells\[0\]/);
  const many = [];
  for (let i = 0; i < 201; i++) many.push({ month: "2027-01", kind: "income", amount: String(i) });
  assert.match(G.budgetWrite("plan", base(), { cells: many }, NOW, newId).err, /1 to 200 cells/);

  // read: the whole-kind cell wins over its categories; actuals by area, Ledger-only left out, subcategory in its main one
  const r = G.planRead(w.data, { year: 2027, categories: true });
  assert.equal(r.ok, true, r.err);
  const d = r.data;
  assert.deepEqual([d.year, d.currency, d.areas], [2027, "EUR", ["Εκδόσεις", "Ηχοληψίες"]]);
  assert.match(d.model, /whole-kind amount when set, else the sum of its category amounts/);
  assert.deepEqual(d.months[0], { month: "2027-01", income: { plan: "2400.00", actual: "1500.00" }, expense: { plan: "800.50", actual: "490.00" }, result: { plan: "1599.50", actual: "1010.00" } });
  assert.deepEqual(d.months[1].income, { plan: "500.00", actual: "600.00" });
  assert.deepEqual(d.total.income, { plan: "2900.00", actual: "2100.00" });
  const pub = d.by_area.find((a) => a.area === "Εκδόσεις"), none = d.by_area.find((a) => a.area === "");
  assert.deepEqual(pub.months[0].expense, { plan: "800.50", actual: "400.00" });
  assert.equal(pub.months[1].income.planned, false);
  assert.deepEqual(none.months[0].expense, { plan: "0.00", actual: "90.00", planned: false });
  assert.deepEqual(none.months[1].expense, { plan: "0.00", actual: "0.00" });   // planned 0
  assert.deepEqual(d.cells.find((x) => x.category), { month: "2027-01", area: "Εκδόσεις", kind: "expense", amount: "300.00", category: "Τυπογραφείο" });
  assert.deepEqual(d.by_category[0].months[0], { month: "2027-01", plan: "300.00", actual: "400.00" });   // Χαρτί counts in Τυπογραφείο
  // one area only
  const only = G.planRead(w.data, { year: "2027", area: "Ηχοληψίες" }).data;
  assert.deepEqual([only.area, only.by_area.length, only.total.income.actual], ["Ηχοληψίες", 1, "600.00"]);
  assert.match(G.planRead(w.data, { year: 27 }).err, /year must be/);
  // without a whole-kind cell the categories add up
  const w2 = G.budgetWrite("plan", w.data, { cells: [{ month: "2027-01", kind: "expense", area: "Εκδόσεις", remove: true }] }, NOW + 10, newId);
  assert.equal(w2.ok, true, w2.err);
  assert.match(w2.text, /0 plan cells set, 1 removed/);
  assert.ok(w2.data.tombs["pln:" + G.plnIdG("2027-01", "o", "pub", "")] >= NOW + 10);
  assert.equal(G.planRead(w2.data, { year: 2027 }).data.by_area[0].months[0].expense.plan, "300.00");
  assert.match(G.budgetWrite("plan", w2.data, { cells: [{ month: "2027-01", kind: "expense", area: "Εκδόσεις", remove: true }] }, NOW + 11, newId).err, /Nothing would change/);
  // undo puts the removed cell back; undo of the first write takes every cell away
  const u2 = G.budgetUndo(w2.data, w2.undo, NOW + 20);
  assert.equal(u2.n, 1);
  assert.equal(G.planRead(u2.data, { year: 2027 }).data.by_area[0].months[0].expense.plan, "800.50");
  const u1 = G.budgetUndo(w.data, w.undo, NOW + 30);
  assert.deepEqual([u1.n, u1.data.pln.length], [5, 0]);
  // the same through plan.js (Budget's own screen)
  const live = w.data.pln, txs = base().tx.filter((x) => x.src !== "pl").map((x) => Object.assign({}, x, { c: x.c === "paper" ? "print" : x.c }));
  const yp = P.yearPlan(live, txs, "2027", (x) => x.dm || "", ["pub", "snd"]);
  assert.deepEqual([yp.months[0].i, yp.months[0].o, yp.i.p, yp.o.p], [{ p: 240000, a: 150000 }, { p: 80050, a: 49000 }, 290000, 80050]);
  assert.deepEqual(yp.areas.map((a) => a.ar), ["pub", "snd", ""]);
});

test("Budget keeps the cells: normPln, the collection after mcl, an older version's place", () => {
  const src = read("budget/budget.js");
  assert.match(src, /\{ key: "pln",  tomb: "pln",  norm: normPln \}/);
  assert.match(src, /mcl: 1, pln: 1, set: 1/);
  assert.match(src, /areas: areas, areaOf: areaOf,   \/\/ YP-1/);
  const ui = read("budget/planui.js");
  assert.match(ui, /renderYearPlan\(box\);\n    renderEnvelopes\(box\);/);
  ["yp", "ypIntro", "ypArea", "ypAll", "ypNoArea", "ypPick", "ypIn", "ypOut", "ypRes", "ypReal", "ypLine", "ypNone", "ypDlg", "ypHint", "ypRest", "ypCats", "ypSaved", "ypOld"].forEach((k) => {
    assert.equal(ui.split(" " + k + ": ").length - 1, 2, k + " in EN and EL");
    assert.match(read("i18n/de/budget.js"), new RegExp('"' + k + '":'), k + " in DE");
  });
});

test("wiring: gate lists, queue, relay tool and closed copy, Assistant twin", () => {
  const g = read("gate/gate.js");
  assert.ok(G.toolsOf("budget").indexOf("budget_plan") >= 0, "a reader of Budget may read the plan");
  assert.ok(G.QUEUED.indexOf("budget_plan") >= 0);
  assert.match(g, /budget_month: "month", budget_plan: "plan" \}\[name\]/);
  assert.match(g, /calls\.push\(\["budget_plan", \{ year: d\.getFullYear\(\) \+ 1 \}\]\)/);
  assert.match(g, /coll\("pln", "pln", u\.p, u\.pa\);/);
  ["changed Budget's year plan", "άλλαξε το ετήσιο πλάνο του Budget", "den Jahresplan im Budget geändert"].forEach((s) => assert.ok(g.indexOf(s) >= 0, s));
  const t = R.TOOLS.find((x) => x.name === "budget_plan");
  assert.equal(t.inputSchema.properties.cells.maxItems, 200);
  assert.deepEqual(t.inputSchema.properties.cells.items.required, ["month", "kind"]);
  assert.equal(t.annotations.readOnlyHint, false);
  assert.equal(R.pendApp("budget_plan", {}), "budget");
  assert.equal(R.minVer("budget_plan", {}), 106200);   // 10.62.00
  assert.ok(R.NEW_TOOLS.indexOf("budget_plan") >= 0);
  assert.match(read("relay/gate.js"), /if \(name === "budget_plan" && !\(args && typeof args === "object" && args\.cells !== undefined\)\)/);
  const at = C.toolsFor({ budget: 1 }).find((x) => x.name === "budget_plan");
  assert.deepEqual(Object.keys(at.params.properties).sort(), Object.keys(t.inputSchema.properties).sort());
  assert.equal(C.BUDGET_OPS.budget_plan, "plan");
  assert.match(read("assistant/assistant.js"), /if \(op === "plan" && !\(args && typeof args === "object" && args\.cells !== undefined\)\)/);
});

test("closed copy: the relay answers a year's plan from the copy, and only reads", async () => {
  const ans = { 'budget_plan {"year":2027}': JSON.stringify({ year: 2027, cells: [] }) };
  const src = read("relay/gate.js");
  const i = src.indexOf("    // YP-1: budget_plan without cells only reads: from the copy");
  assert.ok(i > 0);
  const body = src.slice(i, src.indexOf("    // NL-GROUPS: newsletter_groups without groups only reads", i));
  const fn = new Function("name", "args", "cp", "when", "stableArgs", "withPend",
    body.replace(/const /g, "var ") + "\nreturn null;");
  const pend = (r) => r;
  const cp = { at: NOW, lv: { budget: "read" }, ans };
  assert.match(fn("budget_plan", { year: 2027 }, cp, "now", R.stableArgs, pend).c, /copy of now\]\n\{"year":2027/);
  assert.match(fn("budget_plan", { year: 2027, area: "Εκδόσεις" }, cp, "now", R.stableArgs, pend).c, /the whole year/);
  assert.match(fn("budget_plan", { year: 2030 }, cp, "now", R.stableArgs, pend).c, /Ask the owner to open orOS/);
  assert.equal(fn("budget_plan", { cells: [] }, cp, "now", R.stableArgs, pend), null, "a change goes on to the queue");
  assert.match(fn("budget_plan", { year: 2027 }, { at: NOW, lv: {}, ans }, "now", R.stableArgs, pend).c, /does not let Claude read Budget/);
});
