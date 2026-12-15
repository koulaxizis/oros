// ST-SYNC (GL-SYNC2 W2, shared inbox glarolykoi-20261214-stock1, Chris
// «Ναι, στείλε αίτημα» + «Όλες, Π1–Π7», 2026-12-14): Stock follows the
// shop's quantities by itself, and an order already inside a count of
// the shop's quantities is never taken off a second time (on 14/12 five
// titles were lower in Stock than on the site).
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
// stock/shop.js is a browser file: run it with a window
new Function("window", "localStorage", fs.readFileSync(path.join(__dirname, "..", "stock", "shop.js"), "utf8"))(window, { getItem: () => null, setItem: () => {} });
const SH = window.OrosStockShop;

const ACCT = "acct01shop0001";
const H = 3600000;
const T0 = Date.UTC(2026, 11, 14, 8, 0, 0);
const k = (n) => n * 1000;
const xid = (pid) => L.extId("woo", ACCT, "p", pid + ":0");
const iso = (ms) => new Date(ms).toISOString().slice(0, 19);

function data(q) {
  return {
    items: [
      C.normItem({ id: xid(86690), m: 1, name: "Θελάκια και Μποράκια", sku: "978-618-0001", unit: "pcs", price: 1500, vat: 6 }),
      C.normItem({ id: xid(77217), m: 1, name: "Κότες", sku: "978-618-0002", unit: "pcs", price: 1200, vat: 6 })
    ],
    cats: [], units: [], sups: [], tombs: {},
    moves: [
      { id: "mvopen01", m: 1, d: "2026-12-01", t: "in", ref: "", note: "", lines: [{ i: xid(86690), q: k(q || 18) }, { i: xid(77217), q: k(65) }] }
    ].map(C.normMove)
  };
}
const prod = (id, n, extra) => Object.assign({ id: id, name: "P" + id, type: "simple", sku: "", regular_price: "15.00", manage_stock: true, stock_quantity: n }, extra || {});
const order = (id, paid, pid, sku, q) => W.normOrder({
  id: id, number: String(id), status: "processing", currency: "EUR", total: "15.00",
  date_created: iso(paid), date_created_gmt: iso(paid), date_paid_gmt: iso(paid),
  line_items: [{ name: "x", sku: sku, quantity: q || 1, product_id: pid, variation_id: 0, total: "14.15", total_tax: "0.85" }]
});
const qty = (d, id) => C.qtyMap(d)[id] || 0;

test("normOrder keeps when the shop was paid (GMT), else when the order was made", () => {
  assert.equal(order(1, T0, 86690, "978-618-0001").paid, T0);
  const o = W.normOrder({ id: 2, status: "processing", date_created_gmt: "2026-12-14T08:00:00", line_items: [] });
  assert.equal(o.paid, T0);
  assert.equal(W.normOrder({ id: 3, status: "processing", line_items: [] }).paid, 0);
  assert.equal(W.normOrder({ id: 4, status: "processing", date_paid_gmt: "nonsense", line_items: [] }).paid, 0);
});

test("the cause of 14/12: a shop count, then the import of an order paid before it, took the order off twice; now once", () => {
  const d = data(18);
  // 08:00 a customer pays: the shop goes 18 → 17
  const o = order(88001, T0, 86690, "978-618-0001");
  // 09:00 the shop's quantities are taken (stock_shop_sync / Take the shop's)
  const plan = W.productPlan(C, d, [prod(86690, 17, { sku: "978-618-0001" })], {}, { acct: ACCT, now: T0 + H, readAt: T0 + H, today: "2026-12-14", setQty: true });
  assert.equal(plan.move.src, W.shopCountSrc(ACCT, T0 + H));
  d.moves.push(C.normMove(plan.move));
  assert.equal(qty(d, xid(86690)), k(17), "Stock = shop");
  // 10:00 Stock opens and imports the paid orders
  const code = (l) => l.sku;
  const r = SH.autoMoves(C, d, ACCT, [o], "2026-12-14", code);
  r.moves.forEach((m) => d.moves.push(m));
  assert.equal(qty(d, xid(86690)), k(17), "the order is already inside the count: not taken off again (was 16)");
  // an order paid after the count still goes off
  const o2 = order(88002, T0 + 2 * H, 86690, "978-618-0001");
  SH.autoMoves(C, d, ACCT, [o2], "2026-12-14", code).moves.forEach((m) => d.moves.push(m));
  assert.equal(qty(d, xid(86690)), k(16));
});

test("a voided shop count no longer holds orders back; another shop's count never does", () => {
  const d = data(18);
  const plan = W.productPlan(C, d, [prod(86690, 17, { sku: "978-618-0001" })], {}, { acct: ACCT, now: T0 + H, readAt: T0 + H, today: "2026-12-14", setQty: true });
  const mv = C.normMove(plan.move);
  mv.v = 1;
  d.moves.push(mv);
  assert.deepEqual(Object.keys(W.shopCountTimes(d, ACCT)), []);
  d.moves.push(C.normMove(Object.assign({}, plan.move, { id: "other001", src: W.shopCountSrc("othershop00001", T0 + H) })));
  assert.deepEqual(Object.keys(W.shopCountTimes(d, ACCT)), []);
  assert.equal(SH.autoMoves(C, d, ACCT, [order(88003, T0, 86690, "978-618-0001")], "2026-12-14", (l) => l.sku).moves.length, 1);
});

test("syncPlan: the shop's quantity is taken where it differs (RS copies, edits in WP, stock put back on the site)", () => {
  const d = data(18);
  const p = W.syncPlan(C, d, ACCT, [prod(86690, 18), prod(77217, 64), prod(99999, 5)], {}, { now: T0, readAt: T0, today: "2026-12-14" });
  assert.equal(p.checked, 2, "only products Stock holds from this shop");
  assert.equal(p.took, 1);
  assert.deepEqual(p.move.lines, [{ i: xid(77217), q: -k(1), n: k(64) }]);
  assert.equal(p.move.src, W.shopCountSrc(ACCT, T0));
  assert.equal(p.move.id, L.extId("woo", ACCT, "sync", String(Math.floor(T0 / H))), "the same id on every device in the same hour");
  assert.ok(C.normMove(p.move), "a valid Stock movement");
  d.moves.push(C.normMove(p.move));
  assert.equal(W.syncPlan(C, d, ACCT, [prod(86690, 18), prod(77217, 64)], {}, { now: T0 + H, readAt: T0 + H, today: "2026-12-14" }).move, null, "nothing left to do");
});

test("syncPlan: the site always wins, also over a sale made only in orOS (Chris 14/12)", () => {
  const d = data(18);
  // a shop count yesterday, then a sale at the fair today (in orOS only)
  d.moves.push(C.normMove({ id: "cnt00001", m: T0 - 20 * H, d: "2026-12-13", t: "count", ref: "WooCommerce", note: "", src: W.shopCountSrc(ACCT, T0 - 20 * H), lines: [{ i: xid(86690), q: 0, n: k(18) }] }));
  d.moves.push(C.normMove({ id: "sale0001", m: T0 - H, d: "2026-12-14", t: "out", ref: "", note: "", lines: [{ i: xid(86690), q: -k(2), p: 1500 }] }));
  const p = W.syncPlan(C, d, ACCT, [prod(86690, 18), prod(77217, 65)], {}, { now: T0, readAt: T0, today: "2026-12-14" });
  assert.equal(p.held, undefined);
  assert.deepEqual(p.move.lines, [{ i: xid(86690), q: k(2), n: k(18) }]);
});

test("syncPlan skips products the shop does not count, on-demand and archived ones; a negative shop quantity counts as 0", () => {
  const d = data(18);
  d.items[1] = C.normItem(Object.assign({}, d.items[1], { od: 1 }));
  assert.equal(W.syncPlan(C, d, ACCT, [prod(86690, 3, { manage_stock: false }), prod(77217, 1)], {}, { now: T0, readAt: T0, today: "2026-12-14" }).checked, 0);
  const d2 = data(18);
  const p = W.syncPlan(C, d2, ACCT, [prod(86690, -2)], {}, { now: T0, readAt: T0, today: "2026-12-14" });
  assert.deepEqual(p.move.lines, [{ i: xid(86690), q: -k(18), n: 0 }]);
});

// ---------- the shell's engine (shell.js 10t) ----------
{
  const shell = fs.readFileSync(path.join(__dirname, "..", "shell.js"), "utf8");
  const a = shell.indexOf("  var STOCKBG_EVERY"), b = shell.indexOf("  function stockBgDue("), c = shell.indexOf("\n  }\n", b) + 4;
  const due = new Function(shell.slice(a, shell.indexOf("\n", a)) + "\n" + shell.slice(b, c) + "\nreturn stockBgDue;")();
  const D = { items: [{ id: "x" }] };
  test("ST-SYNC engine: hourly per device, only with a shop and products, after a fresh sync round", () => {
    assert.equal(due(D, 1, {}, { on: false }, T0), true);
    assert.equal(due(D, 0, {}, { on: false }, T0), false, "no shop");
    assert.equal(due({ items: [] }, 1, {}, { on: false }, T0), false, "no products");
    assert.equal(due(D, 1, { at: T0 - 30 * 60000 }, { on: false }, T0), false, "within the hour");
    assert.equal(due(D, 1, { at: T0 - H }, { on: false }, T0), true);
    assert.equal(due(D, 1, {}, { on: true, at: 0 }, T0), false, "sync connected but no round finished yet: wait");
    assert.equal(due(D, 1, {}, { on: true, at: T0 - 60000 }, T0), true);
    assert.equal(due(D, 1, {}, { on: true, at: T0 - 10 * 60000 }, T0), false, "the last round is too old");
  });
  test("ST-SYNC engine: wired (tick, stop on open, hidden Stock frame, done message)", () => {
    assert.match(shell, /tickSafe\("stockBgTick", stockBgTickThrottled\)/);
    assert.match(shell, /stockBgStop\(app\.id\)/);
    assert.match(shell, /frameGo\(f, bgUrl\(app, "stockbg=1"\)\)/);
    const st = fs.readFileSync(path.join(__dirname, "..", "stock", "stock.js"), "utf8");
    assert.match(st, /if \(BG\) \{ registerSync\(\); bgRun\(\); return; \}/);
    assert.match(st, /oros: "stock-bg-done"/);
  });
}
