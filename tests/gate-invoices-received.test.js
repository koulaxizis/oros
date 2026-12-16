// LINK-5 (10.22.00, Chris 2026-12-12 card, «Αλάνθαστο Budget» proposal
// 5): invoices_received records supplier invoices in Invoices' received
// invoices (bills) with area, payment, account and the Budget line that
// paid it; skipped when already there; all or none; undo; budget/match.js
// billLinks ties each payment to its expense line; Gate shows both ways.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
global.window = global.window || {};
const G = require("../gate/gate.js");
const C = require("../invoices/core.js");
const M = require("../budget/match.js");
let R;
test.before(async () => { R = await import("../relay/gate.js"); });

const NOW = Date.UTC(2026, 11, 12, 12, 0, 0);
const BUD = { set: { cur: "EUR" }, tombs: {},
  acc: [{ id: "pir", m: 1, n: "Πειραιώς" }],
  area: [{ id: "pub", m: 1, n: "Εκδόσεις" }],
  tx: [
    { id: "o1", m: 1, d: "2026-11-26", a: 43367, k: "o", ac: "pir", src: "bank", ot: "ΠΛΗΡΩΜΗ ΠΡΟΣ GRAFIMA AE" },
    { id: "o2", m: 1, d: "2026-11-27", a: 12400, k: "o", ac: "pir", src: "bank", ot: "IRIS 5180" },
    { id: "i1", m: 1, d: "2026-11-27", a: 12400, k: "i", ac: "pir", src: "bank", ot: "ΚΑΤΑΘΕΣΗ" },
  ] };

test("records received invoices with area, paid account and line; skips one already there; all or none", () => {
  const r = G.invoicesBills(C, C.empty(), BUD, { invoices: [
    { number: "Α-1201", supplier: "Γράφημα Α.Ε.", supplier_vat_id: "099999999", date: "2026-11-20", net: "349.73", vat: "83.94", total: "433.67", area: "Εκδόσεις",
      paid: { method: "bank", date: "2026-11-26", budget_line: "o1" } },
    { number: "55", supplier: "Τυπογραφείο Β", date: "2026-11-21", net: "100.00", vat: "24.00", paid: { method: "iris", date: "2026-11-27", account: "Πειραιώς" } },
    { number: "77", supplier: "Χαρτί Γ", date: "2026-11-22", net: "50.00", vat: "0.00", due: "2026-12-22" },
  ] }, NOW);
  assert.equal(r.ok, true, r.err);
  assert.equal(r.ids.length, 3);
  const bills = C.live(r.data.bills), pays = C.live(r.data.bpays);
  const g = bills.find((b) => b.num === "Α-1201");
  assert.deepEqual([g.sup.name, g.sup.afm, g.net, g.vat, g.dm, C.billTotal(g)], ["Γράφημα Α.Ε.", "099999999", 34973, 8394, "pub", 43367]);
  const gp = pays.find((p) => p.bill === g.id);
  assert.deepEqual([gp.amt, gp.how, gp.date, gp.ac, gp.bl], [43367, "bank", "2026-11-26", "pir", "o1"]);
  assert.equal(C.billBalance(r.data, g), 0);
  assert.equal(C.billBalance(r.data, bills.find((b) => b.num === "77")), 5000);
  // again: skipped (by supplier and number), not refused
  const again = G.invoicesBills(C, r.data, BUD, { invoices: [{ number: "a 1201", supplier: "ΓΡΑΦΗΜΑ Α.Ε.", date: "2026-11-20", net: "349.73", vat: "83.94" }] }, NOW);
  assert.equal(again.ok, true, again.err);
  assert.equal(again.data, null);
  assert.equal(again.skipped[0].why, "already in Invoices");
  // all or none
  for (const [bad, re] of [
    [{ number: "1", supplier: "X", date: "2026-11-20", net: "10.00", vat: "2.40", total: "12.00" }, /total 12.00 is not net \+ vat = 12.40/],
    [{ number: "1", supplier: "X", date: "2026-11-20", net: "10.00", vat: "0", area: "Nope" }, /Areas: Εκδόσεις/],
    [{ number: "1", supplier: "X", date: "2026-11-20", net: "10.00", vat: "0", paid: { method: "bank", budget_line: "i1" } }, /is an income/],
    [{ number: "1", supplier: "", date: "2026-11-20", net: "10.00", vat: "0" }, /supplier is required/],
  ]) assert.match(G.invoicesBills(C, C.empty(), BUD, { invoices: [{ number: "ok", supplier: "Y", date: "2026-11-20", net: "1.00", vat: "0" }, bad] }, NOW).err, re);
  // undo: bills and their payments go
  const un = G.invoicesUndo(C, r.data, r.undo, NOW + 1000);
  assert.equal(un.ok, true);
  assert.equal(C.live(un.data.bills).length, 0);
  assert.equal(C.live(un.data.bpays).length, 0);
});

test("billLinks: the line named, the supplier's name, the only amount; Gate shows both ways", () => {
  const r = G.invoicesBills(C, C.empty(), BUD, { invoices: [
    { number: "Α-1201", supplier: "Γράφημα Α.Ε.", date: "2026-11-20", net: "433.67", vat: "0", paid: { method: "bank", date: "2026-11-26" } },
    { number: "55", supplier: "Τυπογραφείο Β", date: "2026-11-21", net: "100.00", vat: "24.00", paid: { method: "iris", date: "2026-11-27" } },
  ] }, NOW);
  const L = M.billLinks(BUD.tx, r.data);
  assert.deepEqual(L.links.map((l) => [l.num, l.lines.join(), l.by]), [["Α-1201", "o1", "name"], ["55", "o2", "amount"]]);
  const bl = G.budgetLines(BUD, { from: "2026-11-01", to: "2026-11-30" }, null, "2026-12-12", { M, inv: r.data });
  const by = Object.fromEntries(bl.data.lines.map((x) => [x.id, x]));
  assert.deepEqual(by.o1.received_invoices, ["Γράφημα Α.Ε. Α-1201"]);
  const il = G.invoiceList(C, r.data, { from: "2026-11-01", to: "2026-11-30", received: true }, "2026-12-12", BUD, M);
  assert.deepEqual(il.data.documents.map((d) => [d.number, d.budget_lines]), [["Α-1201", ["o1"]], ["55", ["o2"]]]);
});

test("wiring: relay tool, queued, newest, own writes", () => {
  const t = R.TOOLS.find((x) => x.name === "invoices_received");
  assert.ok(t);
  assert.deepEqual(t.inputSchema.properties.invoices.items.required, ["number", "supplier", "date", "net", "vat"]);
  assert.ok(R.INSTRUCTIONS.indexOf("gate_tools shows it") >= 0, "it left NEW_TOOLS (MT-ASR transcribe, the list keeps 8); gate_tools still lists it");
  assert.ok(R.minVer("invoices_received", {}) >= 102200);
});
