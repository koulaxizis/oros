// LINK-1 (10.22.00, Chris 2026-12-12 cards, «Αλάνθαστο Budget»
// proposals 2 and 3): budget/match.js finds the Budget line that paid
// each Invoices payment (amount, ±10 days, client's name; one sales
// receipt ↔ many lines) and each shop order (its number, or its amount
// on the account its method names; cash on delivery waits). Gate
// budget_lines and invoice_list show the links and the review lists;
// Budget gives the invoice's area to lines without one.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
global.window = global.window || {};
const M = require("../budget/match.js");
const G = require("../gate/gate.js");
const C = require("../invoices/core.js");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const INV = {
  docs: [
    { id: "doc1", m: 1, kind: "inv", st: "issued", ser: "s-tpy", num: "ΤΠΥ0148", date: "2026-11-02", c: { name: "Ανδρεάδης Νίκος" } },
    { id: "doc2", m: 1, kind: "inv", st: "issued", ser: "s-tpy", num: "ΤΠΥ0149", date: "2026-11-10", c: { name: "WAVE ΙΚΕ" } },
    { id: "doc3", m: 1, kind: "rcpt", st: "issued", ser: "s-alp", num: "ΑΛΠ0666", date: "2026-12-07", c: { name: "" }, notes: "Σύνολο πωλήσεων" },
    { id: "doc4", m: 1, kind: "inv", st: "issued", ser: "s-tpy", num: "ΤΠΥ0150", date: "2026-11-12", c: { name: "Πάσιος" } },
    { id: "doc5", m: 1, kind: "inv", st: "void", ser: "s-tpy", num: "ΤΠΥ0151", date: "2026-11-12", c: { name: "X" } },
  ],
  pays: [
    { id: "pay1", m: 1, doc: "doc1", date: "2026-11-28", amt: 62400 },
    { id: "pay2", m: 1, doc: "doc2", date: "2026-11-27", amt: 88400 },
    { id: "pay3", m: 1, doc: "doc3", date: "2026-12-07", amt: 37700 },
    { id: "pay4", m: 1, doc: "doc4", date: "2026-11-29", amt: 18600 },
    { id: "pay5", m: 1, doc: "doc5", date: "2026-11-29", amt: 18600 },
  ],
};
const ACC = [{ id: "pir", n: "Πειραιώς" }, { id: "viva", n: "Viva Business" }, { id: "pp", n: "PayPal" }];
const FEEDS = [{ id: "f1", ac: "viva", bk: "Viva" }];
const TX = [
  { id: "b1", m: 1, d: "2026-11-26", a: 62400, k: "i", ac: "pir", src: "bank", ot: "IRIS ANDREADIS NIKOLAOS" },
  { id: "b2", m: 1, d: "2026-11-26", a: 88400, k: "i", ac: "pir", src: "bank", ot: "ΕΜΒΑΣΜΑ WAVE" },
  { id: "b3", m: 1, d: "2026-11-30", a: 18600, k: "i", ac: "pir", src: "bank", ot: "ΚΑΤΑΘΕΣΗ" },   // only one of that amount: «amount»
  { id: "v1", m: 1, d: "2026-12-02", a: 12000, k: "i", ac: "viva", src: "bank", ot: "VIVA CARD" },
  { id: "v2", m: 1, d: "2026-12-04", a: 15500, k: "i", ac: "viva", src: "bank", ot: "VIVA CARD" },
  { id: "v3", m: 1, d: "2026-12-06", a: 10200, k: "i", ac: "viva", src: "bank", ot: "VIVA CARD" },   // 120 + 155 + 102 = 377
  { id: "b9", m: 1, d: "2026-12-08", a: 25000, k: "i", ac: "pir", src: "bank", ot: "ΠΙΣΤΩΣΗ ΑΓΝΩΣΤΟΥ" },
  { id: "l-pl-s1234567-o88700", m: 1, d: "2026-12-02", a: 12000, k: "i", src: "pl", n: "#88700 · Viva Wallet" },
  { id: "l-pl-s1234567-o88701", m: 1, d: "2026-12-05", a: 4000, k: "i", src: "pl", n: "#88701 · Τραπεζική μεταφορά" },
  { id: "l-pl-s1234567-o88702", m: 1, d: "2026-12-06", a: 2500, k: "i", src: "pl", n: "#88702 · Αντικαταβολή" },
  { id: "l-pl-s1234567-o88703", m: 1, d: "2026-12-06", a: 900, k: "i", src: "pl", n: "#88703 · PayPal" },
  { id: "b10", m: 1, d: "2026-12-07", a: 4000, k: "i", ac: "pir", src: "bank", ot: "IRIS ΠΑΡΑΓΓΕΛΙΑ 88701" },
];

test("invoice payments: by name (Greek ↔ Latin), by the only amount, a sales receipt as the sum of lines; a void one never", () => {
  const r = M.invoiceLinks(TX, INV, { serArea: { "s-tpy": "snd", "s-alp": "pub" } });
  assert.deepEqual(r.links.map((l) => [l.num, l.lines.join("+"), l.by, l.dm]).sort(), [
    ["ΑΛΠ0666", "v1+v2+v3", "sum", "pub"], ["ΤΠΥ0148", "b1", "name", "snd"], ["ΤΠΥ0149", "b2", "name", "snd"], ["ΤΠΥ0150", "b3", "amount", "snd"],
  ]);
  assert.deepEqual(r.unmatched, []);
  // two payments of one amount and one line, no name: neither is guessed
  const two = { docs: INV.docs.concat([{ id: "doc6", m: 1, kind: "inv", st: "issued", num: "ΤΠΥ0152", date: "2026-11-20", c: { name: "Άλλος" } }]),
    pays: INV.pays.concat([{ id: "pay6", m: 1, doc: "doc6", date: "2026-11-30", amt: 18600 }]) };
  const r2 = M.invoiceLinks(TX, two, {});
  assert.deepEqual(r2.unmatched.map((u) => u.num).sort(), ["ΤΠΥ0150", "ΤΠΥ0152"]);
});

test("shop orders: by number in a line, by amount on the account the method names, cash on delivery waits", () => {
  const r = M.orderPays(TX, ACC, FEEDS);
  assert.deepEqual(r.links.map((l) => [l.order.slice(-5), l.line, l.by]), [["88701", "b10", "number"], ["88700", "v1", "amount"]]);
  assert.deepEqual(r.waiting, [{ order: "l-pl-s1234567-o88702", cod: true }, { order: "l-pl-s1234567-o88703" }]);
});

test("Gate budget_lines: links on the lines, and the three review lists", () => {
  const raw = { set: { cur: "EUR" }, acc: ACC, bnk: FEEDS, tombs: {}, tx: TX,
    area: [{ id: "snd", m: 1, n: "Ήχος", iv: "s-tpy" }, { id: "pub", m: 1, n: "Εκδόσεις", iv: "s-alp" }] };
  const r = G.budgetLines(raw, { from: "2026-11-01", to: "2026-12-31" }, null, "2026-12-12", { M, inv: INV });
  assert.equal(r.ok, true, r.err);
  const by = Object.fromEntries(r.data.lines.map((x) => [x.id, x]));
  assert.deepEqual(by.b1.invoices, ["ΤΠΥ0148"]);
  assert.deepEqual(by.v2.invoices, ["ΑΛΠ0666"]);
  assert.equal(by["l-pl-s1234567-o88700"].payment_line, "v1");
  assert.deepEqual(by.v1.shop_orders, ["#88700"]);
  assert.deepEqual(r.data.orders_without_payment.map((x) => [x.id.slice(-5), !!x.cash_on_delivery]), [["88702", true], ["88703", false]]);
  assert.equal(r.data.invoice_payments_without_line, undefined);
  assert.deepEqual(r.data.income_without_invoice.map((x) => x.id), ["b9"]);
  // without Invoices: no invoice links and no income list (everything would be in it)
  const r2 = G.budgetLines(raw, { from: "2026-11-01", to: "2026-12-31" }, null, "2026-12-12", { M, inv: null });
  assert.equal(r2.data.income_without_invoice, undefined);
  assert.equal(r2.data.lines.find((x) => x.id === "b1").invoices, undefined);
});

test("Gate invoice_list: each document's Budget lines", () => {
  const r = G.invoiceList(C, INV, { from: "2026-11-01", to: "2026-12-31" }, "2026-12-12", { tombs: {}, tx: TX, area: [] }, M);
  assert.equal(r.ok, true, r.err);
  const by = Object.fromEntries(r.data.documents.map((x) => [x.number, x]));
  assert.deepEqual(by["ΤΠΥ0148"].budget_lines, ["b1"]);
  assert.deepEqual(by["ΑΛΠ0666"].budget_lines, ["v1", "v2", "v3"]);
});

test("wiring: loaded in the shell and in Budget, area pass at start and after a bank read, strings", () => {
  assert.match(read("index.html"), /budget\/match\.js\?v=/);
  assert.match(read("budget/index.html"), /"match\.js\?v=/);
  assert.match(read("sw.js"), /"budget\/match\.js"/);
  const src = read("budget/budget.js");
  assert.match(src, /linkAreas\(\);\s+\/\/ LINK-1/);
  assert.match(read("budget/banklive.js"), /A\.linkAreas\(\)/);
  assert.match(read("gate/gate.js"), /M: root\.OrosBudgetMatch \|\| null, inv: okIds\.indexOf\("invoices"\) >= 0/);
  ["lk.paid", "lk.none", "lk.cod", "lk.area"].forEach((k) => {
    assert.equal(src.split('"' + k + '":').length - 1, 2, k);
    assert.match(read("i18n/de/budget.js"), new RegExp('"' + k.replace(".", "\\.") + '":'));
  });
});
