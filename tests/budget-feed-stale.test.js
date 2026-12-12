// FEED-STALE (10.21.00, Chris 2026-12-12 card, «Αλάνθαστο Budget»
// proposal 1): a bank-linked account whose feed stopped bringing lines
// while money for it was seen elsewhere (shop orders paid with its
// method, Invoices payments booked to it) is flagged in Budget and in
// Gate budget_lines; a bank balance that has not moved since the last
// line is old, and auto-match never "corrects" to it.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
global.window = global.window || {};
const K = require("../budget/bank.js");
const G = require("../gate/gate.js");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const ACC = [{ id: "viva", n: "Viva Business", o: 0 }, { id: "alpha", n: "Alpha", o: 0 }];
const FEEDS = [
  { id: "f1", ac: "viva", bk: "Viva", bb: 62578, bc: "EUR", bd: "2026-12-11" },
  { id: "f2", ac: "alpha", bk: "Alpha Bank", bb: 10000, bc: "EUR", bd: "2026-12-11" },
];
const TX = [
  { id: "b1", m: 1, d: "2026-12-01", a: 62578, k: "i", ac: "viva", src: "bank", n: "VIVA" },
  { id: "b2", m: 1, d: "2026-12-11", a: 10000, k: "i", ac: "alpha", src: "bank", n: "IRIS" },
  { id: "l-pl-s1234567-o88700", m: 1, d: "2026-12-04", a: 2000, k: "i", src: "pl", n: "#88700 · Viva Wallet" },
  { id: "l-pl-s1234567-o88701", m: 1, d: "2026-12-06", a: 1500, k: "i", src: "pl", n: "#88701 · Viva Wallet" },
  { id: "l-pl-s1234567-o88702", m: 1, d: "2026-12-06", a: 900, k: "i", src: "pl", n: "#88702 · PayPal" },
  { id: "l-pl-s1234567-o88703", m: 1, d: "2026-12-11", a: 700, k: "i", src: "pl", n: "#88703 · Viva Wallet" },   // inside the grace days
  { id: "l-pl-s1234567-e5", m: 1, d: "2026-12-06", a: 300, k: "i", src: "pl", n: "Off-site · Viva" },           // not an order
];

test("feedStale: Viva quiet since 01/12 with two Viva orders waiting; its balance has not moved", () => {
  const bal = (id, d) => (id === "viva" && d === "2026-12-01" ? 62578 : null);
  const r = K.feedStale(ACC, TX, FEEDS, "2026-12-12", bal);
  assert.deepEqual(r, [{ ac: "viva", name: "Viva Business", last_line: "2026-12-01", days: 11, waiting: 2, amount: 3500, since: "2026-12-04", balance_old: true, bank_day: "2026-12-11" }]);
});

test("feedStale: no flag inside 3 days, without waiting money, or once the balance moved", () => {
  assert.deepEqual(K.feedStale(ACC, TX, FEEDS, "2026-12-03", () => 62578), []);
  assert.deepEqual(K.feedStale(ACC, TX.filter((x) => x.src !== "pl"), FEEDS, "2026-12-12", () => 62578), []);
  const r = K.feedStale(ACC, TX, FEEDS, "2026-12-12", () => 50000);
  assert.equal(r[0].balance_old, false);
  // an Invoices payment booked to the account counts as waiting money
  const inv = [TX[0], { id: "l-invoices-p1", m: 1, d: "2026-12-05", a: 12400, k: "i", ac: "alpha", src: "invoices", n: "ΤΠΥ0150" },
    Object.assign({}, TX[1], { d: "2026-12-02" })];
  const r2 = K.feedStale(ACC, inv, FEEDS, "2026-12-12", () => null);
  assert.deepEqual(r2.map((x) => [x.ac, x.waiting, x.amount]), [["alpha", 1, 12400]]);
});

test("Gate budget_lines: accounts[].stale and bank.old", () => {
  const raw = { set: { cur: "EUR" }, acc: ACC, tombs: {}, tx: TX, bnk: FEEDS };
  const r = G.budgetLines(raw, { from: "2026-12-01", to: "2026-12-12" }, null, "2026-12-12");
  assert.equal(r.ok, true, r.err);
  const by = Object.fromEntries(r.data.accounts.map((a) => [a.id, a]));
  assert.deepEqual(by.viva.stale, { last_line: "2026-12-01", days: 11, waiting: 2, amount: "35.00", since: "2026-12-04", bank_balance_old: true });
  assert.equal(by.viva.bank.old, true);
  assert.equal(by.alpha.stale, undefined);
  assert.equal(by.alpha.bank.old, undefined);
});

test("Budget wiring: banner, auto-match skips a stale account, strings in EN/EL/DE", () => {
  const src = read("budget/budget.js");
  assert.match(src, /function renderStale\(\)/);
  assert.match(src, /renderAccStrip\(\);\s*renderStale\(\);/);
  assert.match(src, /if \(!a\.am \|\| stale\[a\.id\]\) return;/);
  assert.match(read("budget/index.html"), /id="feed-stale"/);
  ["fs.line", "fs.bal"].forEach((k) => {
    assert.equal(src.split('"' + k + '":').length - 1, 2, k + " EN + EL");
    assert.match(read("i18n/de/budget.js"), new RegExp('"' + k.replace(".", "\\.") + '":'));
  });
  assert.match(read("relay/gate.js"), /stale\.last_line/);
});
