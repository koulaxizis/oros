// AS-SHOP W2 (Chris 2026-11-29, parity card «Ναι, με κάρτα Εφαρμογή»):
// the Assistant reads the shop's orders, sales and coupons, and after the
// user's Apply changes an order's status, adds a note, makes coupons and
// new DRAFT products. Every request stays inside the allowlist that
// links/core.js and relay/ext.js already have; no customer's personal
// data leaves assistant/shop.js.
// Run: node --test tests/assistant-shop2.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const S = require(path.join(ROOT, "assistant/shop.js"));
const C = require(path.join(ROOT, "assistant/core.js"));
const L = require(path.join(ROOT, "links/core.js"));
const SRC = fs.readFileSync(path.join(ROOT, "assistant/assistant.js"), "utf8");

const ok = (r) => assert.equal(L.checkReq("woo", r), "", JSON.stringify(r));

test("reads on the read switch, changes only with write", () => {
  const names = (o) => C.toolsFor(o).map((t) => t.name);
  assert.deepEqual(names({ shop: true }), ["shop_find", "shop_orders", "shop_sales", "shop_coupons"]);
  for (const n of ["shop_order_change", "shop_coupon_create", "shop_new_product"]) assert.ok(names({ shop: "write" }).includes(n), n);
  assert.deepEqual(names({}).filter((n) => /^shop_/.test(n)), []);
});

test("every request is one the allowlist already lets through", async () => {
  ok(S.ordersReq({ status: "", after: "" }));
  ok(S.ordersReq({ status: "on-hold", after: "2026-11-01" }));
  ok(S.orderReq(1234));
  ok(S.orderPutReq(1234, { status: "completed" }));
  ok(S.orderNoteReq(1234, { note: "Sent with ELTA", customer_note: true }));
  S.salesReqs({ from: "2026-01-01", to: "2026-11-29" }).forEach(ok);
  ok(S.couponReq("WINTER10"));
  const cp = S.couponsPlan([{ code: "WINTER10", amount: "10", expires: "2026-12-31", minimum_amount: "30", usage_limit: 100, individual_use: true, description: "Newsletter" },
                            { code: "FIVE", discount_type: "fixed_cart", amount: "5.5", expires: "2027-01-31" }], "2026-11-29");
  assert.ok(cp.ok, cp.err);
  ok(S.couponsReq(cp.list));
  const d = S.draftPlan({ name: "Νέο βιβλίο", sku: "9786180000000", regular_price: "14.9", short_description: "<p>Short</p>", description: "<p>Long</p>", virtual: false });
  assert.ok(d.ok, d.err);
  assert.equal(d.body.status, "draft");
  ok(S.draftReq(d.body));
  // the relay checks the same requests (a shop that answers only through it)
  const R = await import("../relay/ext.js");
  if (typeof R.checkReq === "function") assert.equal(R.checkReq("woo", S.orderPutReq(1, { status: "completed" })), "");
});

test("an order carries no customer's personal data", () => {
  const raw = { id: 77, number: "77", status: "processing", date_created: "2026-11-28T10:12:00", total: "24.80", currency: "EUR", total_tax: "4.80",
    payment_method_title: "Card", customer_note: "Call me at 69…", billing: { first_name: "Maria", last_name: "P", email: "m@example.com", phone: "69", address_1: "Street 1" },
    shipping: { first_name: "Maria", address_1: "Street 1" }, customer_ip_address: "1.2.3.4", line_items: [{ name: "Book", quantity: 2, total: "20.00", sku: "B1", product_id: 9 }] };
  const v = S.orderView(raw);
  const txt = JSON.stringify(v);
  for (const bad of ["Maria", "example.com", "Street", "1.2.3.4", "Call me", "billing", "shipping\":{"]) assert.ok(!txt.includes(bad), bad);
  assert.equal(v.number, "77");
  assert.equal(v.items[0].qty, 2);
});

test("order changes: plan, refusals, undo only while unchanged", () => {
  const cur = { status: "processing", number: "77" };
  assert.ok(!S.orderPlan(cur, {}).ok);
  assert.ok(!S.orderPlan(cur, { status: "processing" }).ok, "nothing would change");
  assert.ok(!S.orderPlan(cur, { status: "shipped" }).ok);
  assert.ok(!S.orderPlan(cur, { note_to_customer: true }).ok);
  assert.ok(!S.orderPlan(cur, { note: "x".repeat(1001) }).ok);
  const p = S.orderPlan(cur, { status: "completed", note: "Sent", note_to_customer: true });
  assert.ok(p.ok);
  assert.deepEqual(p.put, { status: "completed" });
  assert.deepEqual(p.note, { note: "Sent", customer_note: true });
  assert.equal(p.rows[1].f, "onotecust", "the card says the customer gets it");
  assert.deepEqual(S.orderUndoPlan({ status: "completed" }, p), { ok: true, body: { status: "processing" } });
  assert.equal(S.orderUndoPlan({ status: "cancelled" }, p).err, "changed");
});

test("coupons and drafts: the same limits as the allowlist", () => {
  const bad = [[{ code: "ab", amount: "10", expires: "2026-12-31" }], [{ code: "X10", amount: "150", expires: "2026-12-31" }],
    [{ code: "X10", amount: "10", expires: "2026-11-01" }], [{ code: "X10", amount: "10", expires: "2026-12-31", discount_type: "fixed_product" }],
    [{ code: "X10", amount: "10", expires: "2026-12-31" }, { code: "x10", amount: "5", expires: "2026-12-31" }]];
  for (const b of bad) assert.ok(!S.couponsPlan(b, "2026-11-29").ok, JSON.stringify(b));
  assert.ok(!S.couponsPlan(Array(11).fill({ code: "AAA", amount: "1", expires: "2027-01-01" }), "2026-11-29").ok);
  assert.ok(!S.draftPlan({}).ok);
  assert.ok(!S.draftPlan({ name: "x", sku: "a b" }).ok);
  assert.equal(S.draftPlan({ name: "<b>x</b>" }).body.name, "x");
});

test("sales: at most 400 days, figures and best sellers only", () => {
  assert.ok(!S.salesArgs({ from: "2025-01-01", to: "2026-11-29" }).ok);
  assert.ok(!S.salesArgs({ from: "2026-12-01", to: "2026-11-29" }).ok);
  const v = S.salesView([{ total_sales: "100.00", net_sales: "80", total_orders: 3, total_items: 5 }], [{ title: "Book", product_id: 9, quantity: 4 }]);
  assert.equal(v.total_sales, "100.00");
  assert.deepEqual(v.top_sellers, [{ name: "Book", quantity: 4, product_id: 9 }]);
});

test("the Assistant: cards, Apply, re-check, undo, never in routines", () => {
  assert.match(SRC, /return askChange\(x\.pick\.name, \{ title: title, rows: p\.rows \}, "update"\)/);
  assert.match(SRC, /var p2 = x\.S\.orderPlan\(now, a\);/);
  assert.match(SRC, /if \(mem\.wooOrd\) return shopOrderUndo\(mem\.wooOrd\);/);
  assert.match(SRC, /return askCreate\(x\.pick\.name, p\.rows, false\)/);
  assert.match(SRC, /The shop has these codes already/);
  assert.match(SRC, /var shops = builtin \|\| ro \? \[\] : shopAccts\(apps\);/);
  const DE = fs.readFileSync(path.join(ROOT, "i18n/de/assistant.js"), "utf8");
  for (const k of ["f.ostatus", "f.onotecust", "v.os.on-hold", "tool.shopRd.orders", "shop.ordMoved", "shop.draft"]) {
    assert.equal(SRC.split('"' + k + '":').length - 1, 2, k);
    assert.ok(DE.includes('"' + k + '":'), k + " DE");
  }
});
