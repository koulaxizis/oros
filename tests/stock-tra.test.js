// ST-CONS (GL-SYNC2 W5, Chris «Όλες, Π1–Π7», 2026-12-14): the shop's
// consignments (Trade Accounts 1.13 /tra/consignments) as Stock places;
// ST-SYNC leaves those copies out of the shop's quantity, and a
// settlement order is never also a shop sale.
// Run: node --test tests/
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const C = require("../stock/core.js");
const L = require("../links/core.js");
const W = require("../links/woo.js");

global.window = global.window || {};
window.OrosLinksWoo = W;
window.OrosLinksCore = L;
new Function("window", "localStorage", fs.readFileSync(path.join(__dirname, "..", "stock", "shop.js"), "utf8"))(window, { getItem: () => null, setItem: () => {} });
const SH = window.OrosStockShop;

const ACCT = "acct01shop0001";
const k = (n) => n * 1000;
const xid = (pid) => L.extId("woo", ACCT, "p", pid + ":0");
function data() {
  return {
    items: [
      C.normItem({ id: xid(86690), m: 1, name: "Θελάκια", sku: "978-618-0001", unit: "pcs", price: 1100, vat: 6 }),
      C.normItem({ id: xid(80748), m: 1, name: "Άμμος", sku: "978-618-0002", unit: "pcs", price: 1800, vat: 6 })
    ],
    cats: [], units: [], sups: [], tombs: {}, whs: [], cons: [],
    moves: [{ id: "mvopen01", m: 1, d: "2026-11-01", t: "in", ref: "", note: "", lines: [{ i: xid(86690), q: k(21) }, { i: xid(80748), q: k(20) }] }].map(C.normMove)
  };
}
const cons = (id, lines, extra) => Object.assign({ id, account: { id: 65, name: "Grafo ex Machina" }, given: "2026-12-11", state: "open", closed: "",
  lines: lines.map(([p, g, s, r]) => ({ product: p, given: g, sold: s || 0, returned: r || 0, price: "6.60" })), orders: [] }, extra || {});
// apply a plan like stock.js putRows does (by id, newer wins)
function apply(d, plan) {
  const put = (list, rows) => rows.forEach((r) => { const i = d[list].findIndex((x) => x.id === r.id); const row = Object.assign({}, r, { m: (i >= 0 ? d[list][i].m : 0) + 1 }); if (i >= 0) d[list][i] = row; else d[list].push(row); });
  put("whs", plan.whs); put("cons", plan.cons); put("moves", plan.moves);
  return d;
}
const plan = (d, list) => W.traPlan(C, d, ACCT, list, { today: "2026-12-14" });

test("a consignment becomes a Stock place: given copies move there, own stock goes down, the total stays", () => {
  const d = apply(data(), plan(data(), [cons(88696, [[86690, 3]])]));
  const wh = W.traWh(ACCT, 65);
  assert.deepEqual(d.whs.map((w) => [w.id, w.name]), [[wh, "Grafo ex Machina"]]);
  assert.equal(d.cons[0].id, wh);
  assert.equal(C.qtyIn(d, wh)[xid(86690)], k(3));
  assert.equal(C.qtyIn(d, "")[xid(86690)], k(18));
  assert.equal(C.qtyMap(d)[xid(86690)], k(21));
  // the same plan again writes nothing
  const again = plan(d, [cons(88696, [[86690, 3]])]);
  assert.equal(again.moves.length + again.whs.length + again.cons.length, 0);
});

test("a settlement: sold copies are sales at the bookshop, returns go back; a correction rewrites, a 0 voids", () => {
  let d = apply(data(), plan(data(), [cons(88696, [[86690, 3]])]));
  const st = cons(88696, [[86690, 3, 2, 1]], { state: "closed", closed: "2026-12-20", orders: [{ id: 90001, date: "2026-12-20", cancelled: false }] });
  d = apply(d, plan(d, [st]));
  const wh = W.traWh(ACCT, 65);
  assert.equal(C.qtyIn(d, wh)[xid(86690)] || 0, 0);
  assert.equal(C.qtyIn(d, "")[xid(86690)], k(19));
  const sale = d.moves.find((m) => m.t === "out" && m.w === wh);
  assert.equal(sale.d, "2026-12-20");
  assert.equal(sale.lines[0].p, 660);
  assert.equal(sale.ref, "#90001");
  assert.deepEqual(W.traOrders(d, ACCT), Object.assign(Object.create(null), { 90001: true }));
  // a cancelled settlement order reopens it on the site: the sale is voided
  d = apply(d, plan(d, [cons(88696, [[86690, 3]])]));
  assert.equal(d.moves.find((m) => m.id === sale.id).v, 1);
  assert.equal(C.qtyIn(d, wh)[xid(86690)], k(3));
});

test("the settlement order is not imported again as a shop sale", () => {
  const d = apply(data(), plan(data(), [cons(88696, [[86690, 3, 3]], { orders: [{ id: 90001, date: "2026-12-20" }] })]));
  const o = W.normOrder({ id: 90001, status: "completed", date_paid_gmt: "2026-12-20T10:00:00",
    line_items: [{ name: "x", sku: "978-618-0001", quantity: 3, product_id: 86690, variation_id: 0, total: "19.80", total_tax: "0" }] });
  assert.equal(SH.autoMoves(C, d, ACCT, [o], "2026-12-20", (l) => l.sku).moves.length, 0);
});

test("ST-SYNC compares the shop with Stock less the bookshop copies (the site took them off when given)", () => {
  const d = apply(data(), plan(data(), [cons(88696, [[86690, 3]])]));
  const p = W.syncPlan(C, d, ACCT, [{ id: 86690, type: "simple", manage_stock: true, stock_quantity: 18 }, { id: 80748, type: "simple", manage_stock: true, stock_quantity: 20 }], {}, { now: 1, readAt: 1, today: "2026-12-14" });
  assert.equal(p.move, null, "18 on the site = 21 in Stock less 3 at the bookshop");
});

test("only products Stock holds; a deleted place stays deleted", () => {
  const p = plan(data(), [cons(88227, [[99999, 3], [80748, 3]])]);
  assert.equal(p.moves.length, 1);
  const d = data();
  d.tombs[W.traWh(ACCT, 65)] = 5;
  const q = plan(d, [cons(88227, [[80748, 3]])]);
  assert.equal(q.moves.length + q.whs.length, 0);
});
