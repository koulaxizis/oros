// CARD-ECHO (10.15.00, Chris 2026-12-11 card «Συγχώνευση στο orOS»):
// a debit card and its account read as two feeds into one Budget
// account book each card purchase twice. bank.js cardPairs finds the
// pairs, budget.js joinCards keeps the account line (with the card
// line's category, area and note) and tombstones the card line, the
// Gate's budget_lines tells joined and waiting card lines.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
global.window = global.window || {};
const B = require("../budget/bank.js");
const G = require("../gate/gate.js");

const AC = "acalpha1", CC = "accredit1";
function line(id, d, a, ot, extra) { return Object.assign({ id, m: 1, d, a, k: "o", c: "", n: ot, ot, src: "bank", ac: AC }, extra || {}); }

test("cardKey: the card's Latin text and the account's Greek look-alike capitals match, the suffix goes", () => {
  assert.equal(B.cardKey("LAGANO E E · Αγορά"), B.cardKey("LΑGΑΝΟ Ε Ε"));
  assert.equal(B.cardKey("FREENOW · Πάγιες Εντολές"), B.cardKey("FREENOW"));
  assert.notEqual(B.cardKey("LAGANO E E"), B.cardKey("LIDL HELLAS"));
  assert.equal(B.cardKey("ΣΚΛΑΒΕΝΙΤΗΣ · Αγορά"), B.cardKey("ΣΚΛΑΒΕΝΙΤΗΣ"));
});

test("cardPairs: the account's echo 0-6 days later joins the card line, oldest first; refunds too", () => {
  const tx = [
    line("bcard1", "2026-12-01", 1250, "LAGANO E E · Αγορά"),
    line("bcard2", "2026-12-04", 1250, "LAGANO E E · Αγορά"),
    line("bacct1", "2026-12-04", 1250, "LΑGΑΝΟ Ε Ε"),
    line("bacct2", "2026-12-08", 1250, "LΑGΑΝΟ Ε Ε"),
    line("brefc", "2026-12-02", 399, "FREENOW · Αγορά", { k: "i" }),
    line("brefa", "2026-12-05", 399, "FREENOW", { k: "i" }),
    line("bonly", "2026-12-09", 700, "ΙΚΑ · RF123")       // an account line of its own
  ];
  const p = B.cardPairs(tx, [AC]).map((x) => [x.card.id, x.acct.id]).sort();
  assert.deepEqual(p, [["bcard1", "bacct1"], ["bcard2", "bacct2"], ["brefc", "brefa"]]);
});

test("cardPairs stays apart: other account, too late, before the card, same feed, already joined, unclear", () => {
  const base = line("bc", "2026-12-01", 1250, "LAGANO E E · Αγορά");
  const none = (tx) => assert.deepEqual(B.cardPairs(tx, [AC, CC]), []);
  none([base, line("ba", "2026-12-03", 1250, "LΑGΑΝΟ Ε Ε", { ac: CC })]);           // the credit card account
  none([base, line("ba", "2026-12-08", 1250, "LΑGΑΝΟ Ε Ε")]);                       // 7 days
  none([base, line("ba", "2026-11-30", 1250, "LΑGΑΝΟ Ε Ε")]);                       // before the card line
  none([base, line("ba", "2026-12-03", 1251, "LΑGΑΝΟ Ε Ε")]);                       // other amount
  none([base, line("ba", "2026-12-03", 1250, "LΑGΑΝΟ Ε Ε", { mg: "bold" })]);       // joined already
  none([line("b1", "2026-12-01", 1250, "LAGANO E E", { bf: "row1" }), line("b2", "2026-12-03", 1250, "LΑGΑΝΟ Ε Ε", { bf: "row1" })]);   // one feed
  none([line("b1", "2026-12-01", 1250, "LAGANO E E"), line("b2", "2026-12-03", 1250, "LAGANO E E")]);   // two real purchases
  none([line("b1", "2026-12-01", 1250, "LAGANO E E"), line("b2", "2026-12-03", 1250, "LΑGΑΝΟ Ε Ε")]);   // neither tells which is the card
  none([line("b1", "2026-12-01", 1250, "LAGANO E E · Αγορά", { pp: 1 }), line("b2", "2026-12-03", 1250, "LΑGΑΝΟ Ε Ε")]);
  // a card feed tells it without the " · "
  const cf = B.cardPairs([line("b1", "2026-12-01", 1250, "LAGANO E E", { bf: "card" }), line("b2", "2026-12-03", 1250, "LΑGΑΝΟ Ε Ε", { bf: "acct" })], [AC], { card: 1 });
  assert.deepEqual(cf.map((x) => [x.card.id, x.acct.id]), [["b1", "b2"]]);
});

test("cardPending: a card feed's lines still waiting, once one of its lines was joined", () => {
  const tx = [line("ba", "2026-12-04", 1250, "LΑGΑΝΟ Ε Ε", { bf: "acct", mg: "bc", mf: "card" }),
              line("bw", "2026-12-10", 800, "CAFE · Αγορά", { bf: "card" }),
              line("bx", "2026-12-10", 800, "OTHER", { bf: "acct" })];
  assert.deepEqual(B.cardPending(tx), { bw: 1 });
  assert.equal(B.entries([{ on: true, id: "bz", st: "new", d: "2026-12-01", a: 1, k: "o", text: "x" }], AC, false, "card")[0].bf, "card");
});

test("budget.js joinCards: the account line stays with the card's category, area and note; the card line is tombstoned; Undo keeps them apart", () => {
  const src = fs.readFileSync(path.join(__dirname, "../budget/budget.js"), "utf8");
  const a = src.indexOf("  var CE_KEEP"), b = src.indexOf("  function initPay() {");
  assert.ok(a > 0 && b > a);
  let undo = null, toast = "";
  const data = { acc: [{ id: AC }, { id: CC }], bnk: [], tombs: {}, tx: [
    line("bcard1", "2026-12-01", 1250, "LAGANO E E · Αγορά", { c: "catfood", dm: "arhome", n: "Lunch with A.", bf: "card" }),
    line("bacct1", "2026-12-04", 1250, "LΑGΑΝΟ Ε Ε", { bf: "acct" }),
    line("bother", "2026-12-04", 999, "OTHER", { bf: "acct" })
  ] };
  const ctx = {
    window: { OrosBudgetBank: B, OrosBudgetBankApi: { isCard: () => false } }, document: { querySelector: () => null },
    data, JSON, findIn: (l, id) => l.find((x) => x.id === id) || null, stamp: (m) => (m || 0) + 1,
    tombstone: (k, id) => { data.tombs[k + ":" + id] = 5; }, untomb: (k, id) => { delete data.tombs[k + ":" + id]; },
    commit: () => {}, renderAll: () => {}, t: (k, p) => k + ":" + p.n, undoToast: (txt, fn) => { toast = txt; undo = fn; }
  };
  vm.runInNewContext(src.slice(a, b) + "; this.joinCards = joinCards;", ctx);
  assert.equal(ctx.joinCards(), 1);
  assert.equal(toast, "ce.joined:1");
  assert.equal(data.tx.find((x) => x.id === "bcard1"), undefined);
  assert.ok("tx:bcard1" in data.tombs);
  const y = data.tx.find((x) => x.id === "bacct1");
  assert.deepEqual([y.d, y.ot, y.c, y.dm, y.n, y.mg, y.mf], ["2026-12-04", "LΑGΑΝΟ Ε Ε", "catfood", "arhome", "Lunch with A.", "bcard1", "card"]);
  assert.equal(ctx.joinCards(), 0, "nothing twice");
  undo();
  assert.ok(data.tx.find((x) => x.id === "bcard1"));
  assert.ok(!("tx:bcard1" in data.tombs));
  const z = data.tx.find((x) => x.id === "bacct1");
  assert.deepEqual([z.c, z.mg, z.nj], ["", undefined, 1]);
  assert.equal(ctx.joinCards(), 0, "undone pairs stay apart");
});

test("wiring: boot and every live reading join; bank row on new lines; Gate flags; words in EN, EL, DE", () => {
  const bud = fs.readFileSync(path.join(__dirname, "../budget/budget.js"), "utf8");
  const live = fs.readFileSync(path.join(__dirname, "../budget/banklive.js"), "utf8");
  const de = fs.readFileSync(path.join(__dirname, "../i18n/de/budget.js"), "utf8");
  assert.match(bud, /renderAll\(\);\n    joinCards\(\);/);
  assert.match(bud, /joinCards: joinCards/);
  assert.match(live, /B\.entries\(plan, row\.ac, pp, row\.id\)/);
  assert.match(live, /A\.joinCards\(\)/);
  assert.equal((bud.match(/"ce\.joined":/g) || []).length, 2);
  assert.match(de, /"ce\.joined":/);
  const raw = { set: { cur: "EUR" }, acc: [{ id: AC, n: "Alpha Bank" }], tombs: {}, tx: [
    line("bacct1", "2026-12-04", 1250, "LΑGΑΝΟ Ε Ε", { bf: "acct", mg: "bcard1", mf: "card" }),
    line("bwait", "2026-12-10", 800, "CAFE · Αγορά", { bf: "card" })] };
  const r = G.budgetLines(raw, { from: "2026-12-01", to: "2026-12-11" });
  assert.equal(r.ok, true, r.err);
  const L = r.data.lines;
  assert.equal(L[0].joined_card_line, "bcard1");
  assert.equal(L[1].card_pending, true);
  assert.equal(L[0].bf, undefined, "internal fields stay out");
});

test("CARD-PFX: the account's echo cut at 20 characters still joins its card line (Alpha, 14/12)", () => {
  const tx = [
    line("bclaude", "2026-12-12", 18000, "ANTHROPIC* CLAUDE SUB · Πάγιες Εντολές"),
    line("bclaudeA", "2026-12-14", 18000, "ΑΝΤΗRΟΡΙC* CLΑUDΕ SU"),
    line("btel", "2026-12-10", 2002, "TELEKOM MOBILE TELCO MPAY · Αγορά"),
    line("btelA", "2026-12-14", 2002, "ΤΕLΕΚΟΜ ΜΟΒΙLΕ ΤΕLCΟ")
  ];
  const p = B.cardPairs(tx, [AC]).map((x) => [x.card.id, x.acct.id]).sort();
  assert.deepEqual(p, [["bclaude", "bclaudeA"], ["btel", "btelA"]]);
  // too short a start is no match, and another merchant of the same amount stays apart
  assert.deepEqual(B.cardPairs([line("b1", "2026-12-01", 500, "CAFE ROMA CENTRAL · Αγορά"), line("b2", "2026-12-02", 500, "CAFE")], [AC]), []);
  assert.deepEqual(B.cardPairs([line("b1", "2026-12-01", 500, "TELEKOM MOBILE TELCO MPAY · Αγορά"), line("b2", "2026-12-02", 500, "ΣΚΛΑΒΕΝΙΤΗΣ")], [AC]), []);
});
