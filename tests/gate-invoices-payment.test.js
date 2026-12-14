// orOS Gate INV-PAY (9.50.00): invoices_payment — payments on documents
// already in Invoices, found by number or id (no refs), the app's own
// payment row, at most what is owed, a paid one skipped, all or none,
// undo with invoicesUndo, queued with orOS closed (9.50.00 or newer).
// Also the Assistant's gate refs: with storage full the oldest go first
// and the index's own refs stay.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
global.window = global.window || {};
const G = require("../gate/gate.js");
const C = require("../invoices/core.js");
let R;
test.before(async () => { R = await import("../relay/gate.js"); });

const NOW = Date.UTC(2026, 10, 29, 12, 0, 0);
function base() {
  const r = G.invoicesRecord(C, C.empty(), null, { documents: [
    { number: "ΤΠΥ0148", date: "2026-11-02", client: "Client A", net: "600.00", vat: "144.00", withholding: "120.00" },
    { number: "ΤΠΥ0149", date: "2026-11-10", client: "Client B", net: "712.90", vat: "171.10" },
    { number: "ΤΠΥ0150", date: "2026-11-12", client: "Client B", net: "100.00", vat: "24.00", paid: { method: "bank", date: "2026-11-13" } }
  ] }, NOW - 86400000 * 5);
  assert.equal(r.ok, true, r.err);
  return { d: r.data, ids: r.ids };
}

test("pays by number and by id, all owed by default, partial amounts add up, balance after", () => {
  const { d, ids } = base();
  const r = G.invoicesPay(C, d, { payments: [
    { document: "τπυ 0148", method: "bank", date: "2026-11-28" },
    { document: ids[1].id, method: "iris", amount: "500.00", date: "2026-11-28", note: "first part" },
    { document: "ΤΠΥ0149", method: "iris", amount: "384.00" }
  ] }, NOW);
  assert.equal(r.ok, true, r.err);
  assert.deepEqual(r.skipped, []);
  assert.deepEqual(r.paid.map((x) => [x.document, x.amount, x.date, x.balance]),
    [["ΤΠΥ0148", "624.00", "2026-11-28", "0.00"], ["ΤΠΥ0149", "500.00", "2026-11-28", "0.00"], ["ΤΠΥ0149", "384.00", "2026-11-29", "0.00"]]);
  const p = C.live(r.data.pays).filter((x) => x.doc === ids[1].id);
  assert.equal(p.length, 2);
  assert.ok(p.every((x) => x.how === "iris"));
  assert.equal(p.find((x) => x.amt === 50000).note, "first part");
  assert.equal(C.status(r.data, C.doc(r.data, ids[0].id), "2026-11-29"), "paid");
  // undo with the record's own undo: the payments go, the documents stay
  const u = G.invoicesUndo(C, r.data, r.undo, NOW + 1000);
  assert.equal(u.ok, true);
  assert.equal(C.live(u.data.pays).filter((x) => x.doc !== ids[2].id).length, 0);
  assert.equal(C.live(u.data.docs).length, 3);
});

test("a paid document is skipped; nothing new gives no data", () => {
  const { d } = base();
  const r = G.invoicesPay(C, d, { payments: [{ document: "ΤΠΥ0150", method: "bank" }] }, NOW);
  assert.equal(r.ok, true);
  assert.equal(r.data, null);
  assert.equal(r.skipped[0].why, "already paid");
  // the same change sent twice: the second skips
  const a = G.invoicesPay(C, d, { payments: [{ document: "ΤΠΥ0148", method: "bank" }] }, NOW);
  const b = G.invoicesPay(C, a.data, { payments: [{ document: "ΤΠΥ0148", method: "bank" }] }, NOW);
  assert.equal(b.data, null);
  assert.equal(b.skipped.length, 1);
});

test("refusals: all or none", () => {
  const { d } = base();
  const bad = (p, re) => { const r = G.invoicesPay(C, d, { payments: p }, NOW); assert.equal(r.ok, false); assert.match(r.err, re); };
  bad([{ document: "ΤΠΥ9999", method: "bank" }], /no issued document "ΤΠΥ9999".*invoices_record/);
  bad([{ document: "ΤΠΥ0148", method: "bank", amount: "625.00" }], /more than what ΤΠΥ0148 still owes \(624\.00\)/);
  bad([{ document: "ΤΠΥ0148", method: "bank", amount: "400" }, { document: "ΤΠΥ0148", method: "bank", amount: "300" }], /payments\[1\].*still owes \(224\.00\)/);
  bad([{ document: "ΤΠΥ0148", method: "cheque" }], /method must be one of/);
  bad([{ document: "ΤΠΥ0148", method: "bank", date: "2026-12-05" }], /future/);
  bad([{ document: "ΤΠΥ0148", method: "bank", date: "2026-10-01" }], /before the document's date/);
  bad([{ document: "ΤΠΥ0148", method: "bank", amount: "0" }], /more than 0/);
  bad([{ method: "bank" }], /document is required/);
  bad([], /1 to 50/);
  assert.match(G.invoicesPay(C, null, { payments: [{ document: "x", method: "bank" }] }, NOW).err, /could not be read/);
  // a draft is not found; two documents with one number ask for the id
  const d2 = JSON.parse(JSON.stringify(d));
  const twin = Object.assign({}, C.live(d2.docs).find((x) => x.num === "ΤΠΥ0148"), { id: "dup-1" });
  d2.docs.push(twin);
  const r = G.invoicesPay(C, C.normalize(d2), { payments: [{ document: "ΤΠΥ0148", method: "bank" }] }, NOW);
  assert.match(r.err, /2 documents numbered "ΤΠΥ0148"; give the id/);
});

test("wiring: queued, gate tool with version 9.50.00, notice words, Assistant twin", () => {
  assert.ok(G.QUEUED.indexOf("invoices_payment") >= 0);
  const t = R.TOOLS.find((x) => x.name === "invoices_payment");
  assert.ok(t);
  assert.equal(t.annotations.readOnlyHint, false);
  assert.deepEqual(t.inputSchema.required, ["payments"]);
  assert.deepEqual(t.inputSchema.properties.payments.items.required, ["document", "method"]);
  assert.equal(R.pendApp("invoices_payment", {}), "invoices");
  assert.equal(R.minVer("invoices_payment", {}), 95000);
  // INV-PAY (9.50.00) left the "added lately" list for MT-ASR transcribe (the list holds 8); it stays a gate tool
  assert.ok(R.TOOLS.some((x) => x.name === "invoices_payment"));
  const src = fs.readFileSync(path.join(__dirname, "../gate/gate.js"), "utf8");
  assert.match(src, /if \(name === "invoices_payment"\) return invoicesPayChange\(/);
  assert.equal((src.match(/invoices_payment: "/g) || []).length, 3, "the notice in EN, EL and DE");
});

test("Assistant gate refs: storage full trims the oldest, keeps the index's refs", () => {
  const src = fs.readFileSync(path.join(__dirname, "../assistant/assistant.js"), "utf8");
  const a = src.indexOf("  var GATE_REFS_MIN"), b = src.indexOf("  // The closed-orOS copy's search");
  assert.ok(a > 0 && b > a);
  const store = {};
  let cap = 0;
  const localStorage = { setItem(k, v) { if (v.length > cap) throw new Error("QuotaExceededError"); store[k] = v; } };
  const gateConv = { refN: 0, refs: {} }, gateKeys = {};
  const gateKey = (x) => x.app + "|" + x.id;
  const GATE_REFS_MAX = 6000;
  const make = new Function("localStorage", "gateConv", "gateKeys", "gateKey", "GATE_REFS_MAX", "GATE_REFS_KEY", "gateRefsRoom", src.slice(a, b) + "; return { save: gateRefsSave };");
  const api = make(localStorage, gateConv, gateKeys, gateKey, GATE_REFS_MAX, "oros-gate-refs", false);   // SY-ROOM: the localStorage fallback (no IndexedDB)
  for (let i = 1; i <= 4000; i++) { const x = { app: "invoices", id: "d" + i, title: "Document number " + i }; gateConv.refs["r" + i] = x; gateKeys[gateKey(x)] = "r" + i; }
  gateConv.refN = 4000;
  const keep = { r1: 1, r2: 1 };
  for (let i = 3500; i <= 4000; i++) keep["r" + i] = 1;
  cap = JSON.stringify({ n: 4000, refs: Object.fromEntries(Object.entries(gateConv.refs).slice(0, 1200)) }).length;
  assert.equal(api.save(keep), true);
  const kept = Object.keys(JSON.parse(store["oros-gate-refs"]).refs);
  assert.ok(kept.length <= 1200 && kept.length >= 503, String(kept.length));
  Object.keys(keep).forEach((r) => assert.ok(kept.indexOf(r) >= 0, r + " kept"));
  assert.ok(kept.indexOf("r3") < 0, "the oldest go first");
  assert.equal(gateKeys["invoices|d3"], undefined);
  // nothing fits: false, and the index's refs are still there
  cap = 10;
  assert.equal(api.save(keep), false);
  Object.keys(keep).forEach((r) => assert.ok(gateConv.refs[r], r + " still held"));
});
