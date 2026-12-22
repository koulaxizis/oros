// MR-1 (10.21.00, Chris 2026-12-12 card, «Αλάνθαστο Budget» proposal 4):
// Budget's import rules carry an area as well as a category, match
// Greek/Latin look-alike letters as the same, and Claude reads them
// (budget_lines rules: true) and changes them (budget_rules) through
// the Gate, all or none, with undo.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
global.window = global.window || {};
const K = require("../budget/bank.js");
const G = require("../gate/gate.js");
let R;
test.before(async () => { R = await import("../relay/gate.js"); });

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let seq = 0;
const newId = () => "r" + (++seq);
function base() {
  return { ver: 1, set: { m: 1, cur: "EUR" }, tombs: {}, acc: [], tx: [],
    area: [{ id: "pub", m: 1, n: "Εκδόσεις", col: 1 }, { id: "me", m: 1, n: "Προσωπικά", col: 2 }],
    cats: [{ id: "u1", m: 1, k: "o", name: "Εκτύπωση", col: 0 }],
    rule: [{ id: "old", m: 5, c: "o-groc", hi: 0, k: "o", lo: 0, nt: "", py: "", q: "LIDL" }] };
}

test("look-alike letters: a Latin A/K in a Greek name still matches, and the other way", () => {
  const r = { k: "o", q: "ΑΒ ΒΑΣΙΛΟΠΟΥΛΟΣ", c: "o-groc" };
  assert.equal(K.ruleMatches(r, "o", 1000, "POS AB BAΣIΛOΠOYΛOΣ 1234"), true);   // Latin A, B, I, O, Y
  assert.equal(K.ruleMatches({ k: "o", q: "KOTSOVOLOS" }, "o", 1000, "ΚΟΤSΟVΟLΟS ΑΘΗΝΑ"), true);
  assert.equal(K.ruleMatches({ k: "o", q: "LIDL" }, "o", 1000, "ΣΚΛΑΒΕΝΙΤΗΣ"), false);
});

test("the rule's area goes to an imported line (before the areas' words), and to an uncategorised entry", () => {
  const rules = [{ id: "a", m: 1, k: "o", c: "u1", q: "ΓΡΑΦΗΜΑ", lo: 0, hi: 0, py: "", nt: "", dm: "pub" }];
  const areas = [{ id: "pub", q: "" }, { id: "me", q: "grafima" }];
  const rows = K.plan([{ d: "2026-12-10", amt: -43367, text: "IRIS ΓPAΦHMA AE" }], { ac: "", tx: [], rules: rules, areas: areas });
  assert.deepEqual([rows[0].c, rows[0].dm], ["u1", "pub"]);
  assert.equal(K.ruleArea(rules[0], [{ id: "me" }]), "", "an area that is gone");
  const ch = K.rerun([{ id: "t1", k: "o", a: 500, c: "", n: "ΓΡΑΦΗΜΑ", ot: "ΓΡΑΦΗΜΑ" }, { id: "t2", k: "o", a: 500, c: "", n: "ΓΡΑΦΗΜΑ", dm: "me" }], rules, false, areas);
  assert.deepEqual(ch.map((x) => [x.id, x.c, x.dm]), [["t1", "u1", "pub"], ["t2", "u1", undefined]]);
});

test("Gate budget_rules: make, change, remove, all or none, undo", () => {
  const r = G.budgetWrite("rules", base(), { rules: [
    { text: "ΓΡΑΦΗΜΑ", kind: "expense", category: "Εκτύπωση", area: "Εκδόσεις", note: "τυπογραφείο" },
    { text: "lidl", kind: "expense", area: "Προσωπικά" }
  ] }, 2000, newId);
  assert.equal(r.ok, true, r.err);
  const by = Object.fromEntries(r.data.rule.map((x) => [x.q, x]));
  assert.deepEqual(Object.keys(by["ΓΡΑΦΗΜΑ"]), ["id", "m", "c", "hi", "k", "lo", "nt", "py", "q", "dm"]);
  assert.deepEqual([by["ΓΡΑΦΗΜΑ"].c, by["ΓΡΑΦΗΜΑ"].dm, by["ΓΡΑΦΗΜΑ"].nt], ["u1", "pub", "τυπογραφείο"]);
  assert.deepEqual([by.LIDL.id, by.LIDL.c, by.LIDL.dm], ["old", "o-groc", "me"]);
  assert.ok(by.LIDL.m > 5);
  // listed by budget_lines rules: true
  const L = G.budgetLines(r.data, { from: "2026-12-01", to: "2026-12-31", rules: true }, null, "2026-12-12");
  assert.deepEqual(L.data.rules.map((x) => [x.text, x.category, x.area || ""]), [["LIDL", "Groceries", "Προσωπικά"], ["ΓΡΑΦΗΜΑ", "Εκτύπωση", "Εκδόσεις"]]);
  // all or none
  const bad = G.budgetWrite("rules", r.data, { rules: [{ text: "ΝΕΟ", kind: "expense", category: "Εκτύπωση" }, { text: "Χ", kind: "expense" }] }, 3000, newId);
  assert.match(bad.err, /needs its category/);
  assert.match(G.budgetWrite("rules", r.data, { rules: [{ text: "Χ", kind: "expense", category: "Nope" }] }, 3000, newId).err, /Categories:/);
  assert.match(G.budgetWrite("rules", r.data, { rules: [{ text: "lidl", kind: "expense", area: "Προσωπικά" }] }, 3000, newId).err, /Nothing would change/);
  // remove, then undo brings it back
  const rm = G.budgetWrite("rules", r.data, { rules: [{ text: "Lidl", kind: "expense", remove: true }] }, 4000, newId);
  assert.equal(rm.ok, true, rm.err);
  assert.equal(rm.data.rule.some((x) => x.id === "old"), false);
  assert.ok(rm.data.tombs["rule:old"] > 0);
  const un = G.budgetUndo(rm.data, rm.undo, 5000);
  assert.equal(un.data.rule.filter((x) => x.id === "old").length, 1);
  assert.equal(un.data.tombs["rule:old"], undefined);
  // undo of the first change: the new rule goes, LIDL back to no area
  const un1 = G.budgetUndo(r.data, r.undo, 6000);
  assert.deepEqual(un1.data.rule.map((x) => [x.id, x.dm || ""]), [["old", ""]]);
});

test("wiring: relay tool, queued, newest tools, UI area field, strings", () => {
  const t = R.TOOLS.find((x) => x.name === "budget_rules");
  assert.ok(t, "relay tool");
  assert.deepEqual(t.inputSchema.required, ["rules"]);
  assert.equal(R.NEW_TOOLS.indexOf("budget_rules"), -1);   // NL-TOOLS (2026-12-22) pushed it out of NEW_TOOLS (8 at most); gate_tools still lists it
  const g = read("gate/gate.js");
  assert.match(g, /"budget_refresh", "budget_rules"[,\]]/);
  assert.match(g, /"budget_transfer", "budget_rules",/);
  const ui = read("budget/bankui.js");
  assert.match(ui, /dm: arSel \? arSel\.value : ""/);
  assert.equal(ui.split("rule_area:").length - 1, 2);
  assert.match(read("i18n/de/budget.js"), /"rule_area":/);
});
