// orOS Gate ST-GATE (9.84.00): stock_count (products added or counted
// through Stock's own CSV import, one count movement) and
// stock_shop_sync (Stock › Shop's import of the shop's products with the
// shop's quantities: only counted, only published, one brand), undo
// (count voided, new products archived, changed ones restored), wiring.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
global.window = global.window || {};
const G = require("../gate/gate.js");
const S = require("../stock/core.js");
const W = require("../links/woo.js");
let R;
test.before(async () => { R = await import("../relay/gate.js"); });

const NOW = Date.UTC(2026, 11, 1, 10, 0, 0);
let n = 0;
const newId = () => "t" + (++n).toString(36).padStart(7, "0");
const qty = (d, name) => { const it = d.items.find((x) => x.name === name); return it ? (S.qtyMap(d)[it.id] || 0) / 1000 : null; };

test("stock_count: new products with category, minimum and quantity in one count; a second count stores the difference", () => {
  const r = G.stockCount(S, null, { items: [
    { name: "Bubblewrap", category: "Υλικά συσκευασίας", quantity: 1, minimum: 1 },
    { name: "Βάσεις κρεμάσματος", category: "Εξοπλισμός εκθέσεων", quantity: 2, note: "- για το περίπτερο" },
    { name: "Ταινίες, διάφανες", quantity: "1" }
  ] }, NOW, newId);
  assert.equal(r.ok, true, r.err);
  assert.equal(r.plan.stats.added, 3);
  assert.equal(r.plan.move.t, "count");
  const a = G.stockApply(S, r.d, r.plan, NOW, "orOS Gate");
  assert.equal(qty(a.data, "Βάσεις κρεμάσματος"), 2);
  assert.equal(qty(a.data, "Ταινίες, διάφανες"), 1);
  assert.equal(a.data.moves[0].ref, "orOS Gate");
  assert.deepEqual(a.data.cats.map((c) => c.name).sort(), ["Εξοπλισμός εκθέσεων", "Υλικά συσκευασίας"]);
  const bw = a.data.items.find((x) => x.name === "Bubblewrap");
  assert.equal(bw.min, 1000);
  assert.equal(a.data.items.find((x) => x.name === "Βάσεις κρεμάσματος").note, "- για το περίπτερο");
  // counted again: matched by name, one line with the difference
  const r2 = G.stockCount(S, a.data, { items: [{ name: "bubblewrap", quantity: 0 }] }, NOW + 1000, newId);
  assert.equal(r2.ok, true, r2.err);
  assert.equal(r2.plan.stats.added, 0);
  assert.deepEqual(r2.plan.move.lines.map((l) => [l.q, l.n]), [[-1000, 0]]);
  const a2 = G.stockApply(S, r2.d, r2.plan, NOW + 1000, "orOS Gate");
  assert.equal(qty(a2.data, "Bubblewrap"), 0);
  assert.equal(a2.data.cats.length, 2, "no new category");
  // nothing new: no move
  const r3 = G.stockCount(S, a2.data, { items: [{ name: "Bubblewrap", quantity: 0 }] }, NOW + 2000, newId);
  assert.equal(r3.plan.move, null);
  assert.equal(r3.plan.items.length, 0);
});

test("stock_count: refusals, all or none", () => {
  const bad = (items, re, raw) => { const r = G.stockCount(S, raw || null, { items }, NOW, newId); assert.equal(r.ok, false); assert.match(r.err, re); };
  bad([], /1 to 200/);
  bad([{ name: "A" }], /quantity must be/);
  bad([{ name: "A", quantity: -1 }], /quantity must be/);
  bad([{ quantity: 1 }], /name is required/);
  bad([{ sku: "X1", quantity: 1 }], /no product with sku "X1"/);
  bad([{ name: "A", quantity: 1 }, { name: "a", quantity: 2 }], /same product as items\[0\]/);
  bad([{ name: "A", quantity: 1, price: "abc" }], /price must be a number/);
  bad([{ name: "A", quantity: 1, vat_rate: 120 }], /vat_rate/);
});

function shop() {
  const p = (id, o) => Object.assign({ id, type: "simple", status: "publish", name: "P" + id, sku: "S" + id, regular_price: "10", manage_stock: true, stock_quantity: 5,
    categories: [{ name: "Βιβλία" }], brands: [{ id: 49854, name: "Γλαρόλυκοι" }] }, o);
  return [
    p(1, { name: "Ο ψίθυρος", stock_quantity: 14 }),
    p(2, { name: "Ebook", manage_stock: false, stock_quantity: null }),
    p(3, { name: "Draft", status: "draft" }),
    p(4, { name: "Other publisher", brands: [{ id: 7, name: "Άλλος" }] }),
    p(5, { name: "Tee", type: "variable", manage_stock: false, stock_quantity: null })
  ];
}
const VARS = { 5: [{ id: 51, sku: "T-S", regular_price: "20", manage_stock: true, stock_quantity: 3, attributes: [{ option: "S" }] },
                   { id: 52, sku: "T-M", regular_price: "20", manage_stock: false, attributes: [{ option: "M" }] }] };

test("stock_shop_sync: only counted, published and one brand; quantities from the shop; undo", () => {
  const b = G.stockBrand(W, shop(), "γλαρολυκοι");
  assert.deepEqual(b, { id: 49854, name: "Γλαρόλυκοι" });
  assert.match(G.stockBrand(W, shop(), "Nope").err, /no product of the shop has the brand "Nope".*Γλαρόλυκοι \(4\)/i);
  const sp = G.stockShopPlan(S, W, null, shop(), VARS, { acct: "acct01", now: NOW, today: "2026-12-01", brand: b.id });
  assert.deepEqual(sp.plan.links.map((l) => l.name).sort(), ["Tee – S", "Ο ψίθυρος"]);
  assert.equal(sp.plan.stats.qty, 2);
  const a = G.stockApply(S, sp.d, sp.plan, NOW, "");
  assert.equal(qty(a.data, "Ο ψίθυρος"), 14);
  assert.equal(qty(a.data, "Tee – S"), 3);
  assert.equal(a.data.moves[0].ref, "WooCommerce");
  // every sellable product when only_counted is off (still published, the brand)
  const all = G.stockShopPlan(S, W, null, shop(), VARS, { acct: "acct01", now: NOW, today: "2026-12-01", managed: false, brand: b.id });
  assert.equal(all.plan.links.length, 4);
  // the shop sold one: a second run counts the difference, adds nothing
  const s2 = shop(); s2[0].stock_quantity = 13;
  const sp2 = G.stockShopPlan(S, W, a.data, s2, VARS, { acct: "acct01", now: NOW + 5000, today: "2026-12-01", brand: b.id });
  assert.equal(sp2.plan.stats.added, 0);
  assert.deepEqual(sp2.plan.move.lines.map((l) => l.n), [13000]);
  const a2 = G.stockApply(S, sp2.d, sp2.plan, NOW + 5000, "");
  assert.equal(qty(a2.data, "Ο ψίθυρος"), 13);
  // undo the second: its count is voided (14 again); undo the first: archived, nothing on hand
  const u2 = G.stockUndo(S, a2.data, a2.undo, NOW + 9000);
  assert.equal(u2.ok, true);
  assert.equal(qty(u2.data, "Ο ψίθυρος"), 14);
  const u1 = G.stockUndo(S, u2.data, a.undo, NOW + 9500);
  assert.equal(qty(u1.data, "Ο ψίθυρος"), 0);
  assert.ok(u1.data.items.filter((x) => x.name === "Ο ψίθυρος" || x.name === "Tee – S").every((x) => x.arch === 1));
});

test("undo keeps a product the owner changed since, and restores a changed one", () => {
  const r = G.stockCount(S, null, { items: [{ name: "Lightbox", quantity: 1 }] }, NOW, newId);
  const a = G.stockApply(S, r.d, r.plan, NOW, "orOS Gate");
  const it = a.data.items.find((x) => x.name === "Lightbox");
  const edited = JSON.parse(JSON.stringify(a.data));
  Object.assign(edited.items.find((x) => x.id === it.id), { loc: "Ράφι 2", m: NOW + 100 });
  const u = G.stockUndo(S, edited, a.undo, NOW + 200);
  assert.equal(u.kept, 1);
  assert.equal(u.data.items.find((x) => x.id === it.id).arch, 0);
  assert.equal(qty(u.data, "Lightbox"), 0, "the count is voided all the same");
  // a changed product (a new price) gets its fields back
  const r2 = G.stockCount(S, a.data, { items: [{ name: "Lightbox", quantity: 1, price: "30" }] }, NOW + 300, newId);
  const a2 = G.stockApply(S, r2.d, r2.plan, NOW + 300, "orOS Gate");
  assert.equal(a2.data.items.find((x) => x.id === it.id).price, 3000);
  const u2 = G.stockUndo(S, a2.data, a2.undo, NOW + 400);
  assert.equal(u2.data.items.find((x) => x.id === it.id).price, 0);
});

test("wiring: Stock's own writes, queued, relay tools with version 9.84.00, notice words, parity", () => {
  assert.deepEqual(G.OWN_WRITES.stock, ["stock_count", "stock_shop_sync"]);
  ["stock_count", "stock_shop_sync"].forEach((name) => {
    assert.ok(G.QUEUED.indexOf(name) >= 0, name + " queued");
    const t = R.TOOLS.find((x) => x.name === name);
    assert.ok(t, name);
    assert.equal(t.annotations.readOnlyHint, false);
    assert.equal(R.pendApp(name, {}), "stock");
    assert.equal(R.minVer(name, {}), 98400);
    // NL-SUBS (2026-12-15) pushed stock_shop_sync and YP-1 (10.62.00) stock_count out of NEW_TOOLS (8 at most); gate_tools still lists them
    assert.equal(R.NEW_TOOLS.indexOf(name), -1);
    assert.ok(R.INSTRUCTIONS.indexOf("gate_tools shows it") >= 0);
  });
  assert.equal(R.pendApp("stock_items", {}), "");
  assert.deepEqual(R.TOOLS.find((x) => x.name === "stock_count").inputSchema.properties.items.items.required, ["quantity"]);
  const src = fs.readFileSync(path.join(__dirname, "../gate/gate.js"), "utf8");
  assert.match(src, /if \(name === "stock_count"\) return stockCountChange\(/);
  assert.match(src, /if \(name === "stock_shop_sync"\) return stockShopChange\(/);
  assert.equal((src.match(/stock_shop_sync: "/g) || []).length, 3, "the notice in EN, EL and DE");
  assert.equal((src.match(/stock_count: "/g) || []).length, 3);
});
