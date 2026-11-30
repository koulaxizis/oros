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
  assert.equal(R.checkExtReq("woo", S.orderPutReq(1, { status: "completed" })), "");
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

// AS-SHOP W3 (Mail thread OK 2026-11-29, its six conditions)
test("W3: product texts only on PUT /products/<id>, the same on the relay", async () => {
  const R = await import("../relay/ext.js");
  const both = (r, want) => {
    assert.equal(L.checkReq("woo", r), want, "links " + JSON.stringify(r).slice(0, 120));
    assert.equal(R.checkExtReq("woo", r), want, "relay " + JSON.stringify(r).slice(0, 120));
  };
  const put = (body) => ({ m: "PUT", path: "/products/5", body });
  both(put({ name: "Νέο βιβλίο", short_description: "<p>Μικρό</p>", description: "<p>Line\n\t<a href=\"https://x.gr\">x</a></p>", status: "publish", categories: [{ id: 3 }], tags: [{ id: 9 }, { id: 10 }] }), "");
  both(put({ stock_quantity: 4, regular_price: "12.00" }), "");   // shop_change still works
  // 1) never on a variation
  both({ m: "PUT", path: "/products/5/variations/2", body: { name: "x" } }, "body");
  both({ m: "PUT", path: "/products/5/variations/2", body: { description: "x" } }, "body");
  // 2) the whole body under the cap
  both(put({ description: "α".repeat(7999), short_description: "β".repeat(7999) }), "body");
  // 3) no active content, no control characters but \n and \t
  for (const bad of ["<script>x</script>", "<SCRIPT >", "< iframe src=x>", "<object>", "<embed src=x>", "<style>b{}</style>", "<img src=x onerror=alert(1)>",
    "<a href=\"javascript:alert(1)\">", "<a href=\"JaVaScRiPt:x\">", "<a href=\"java\tscript:x\">", "<a href=\"&#106;avascript:x\">", "<a href=\"&#x6A;avascript:x\">",
    "<a href=\"data:text/html,x\">", "<a href=\"javascript&colon;x\">", "<a href=\"java&Tab;script:alert(1)\">", "<a href=\"javascript&NewLine;:x\">", "<a href=\"jav&#x09;ascript:x\">", "a\rb", "a\u0000b", "a\u001bb", "x".repeat(8001)]) {
    both(put({ description: bad }), "body");
    assert.equal(S.okPHtml(bad), false, bad);
  }
  assert.equal(S.okPHtml("<p>One — «two» &amp; &#8217;</p>"), true);
  // 4) status and terms
  for (const st of ["trash", "future", "auto-draft", ""]) both(put({ status: st }), "body");
  for (const t of [[], Array(11).fill({ id: 1 }), [{ id: 0 }], [{ id: "3" }], [{ id: 3, name: "x" }], [{ name: "x" }], [3], [{ id: 1.5 }]]) both(put({ categories: t }), "body");
  both(put({ name: "<b>x</b>" }), "body");
  both(put({ name: "" }), "body");
  both(put({ images: [{ src: "https://x.gr/a.jpg" }] }), "body");   // never pictures
  // 5) categories and tags with a Greek search
  both({ m: "GET", path: "/products/categories?search=Ποίηση&per_page=100" }, "");
  both({ m: "GET", path: "/products/tags?search=book-2&page=2&per_page=50" }, "");
  both({ m: "GET", path: "/products/categories?search=a b" }, "path");
  both({ m: "GET", path: "/products/categories?search=<x>" }, "query");
  both({ m: "DELETE", path: "/products/5" }, "method");
  // the device sends only what passes
  ok(S.termsReq("categories", "Ελληνική ποίηση"));
  ok(S.termsReq("tags", "e-book"));
});

test("W3: plan, card rows, undo only while unchanged and only when the old texts pass", () => {
  const cur = S.textView({ id: 5, name: "Old", description: "<p>a</p>", short_description: "", status: "draft", categories: [{ id: 1, name: "Books" }], tags: [] });
  const g = S.textArgs({ name: "Νέο", status: "publish", categories: ["Ποίηση"], description: "<p>b</p>\r\n" });
  assert.ok(g.ok, g.err);
  assert.equal(g.set.description, "<p>b</p>");
  const p = S.textPlan(cur, Object.assign({}, g.set, { categories: [{ id: 7, name: "Ποίηση" }] }));
  assert.ok(p.ok, p.err);
  ok(S.textPutReq(5, p.body));
  assert.deepEqual(p.rows.map((r) => r.f), ["pname", "pdesc", "pstatus", "pcats"]);
  assert.ok(p.undoOk);
  const now = S.textView({ id: 5, name: "Νέο", description: "<p>b</p>", short_description: "", status: "publish", categories: [{ id: 7, name: "Ποίηση" }], tags: [] });
  const u = S.textUndoPlan(now, p);
  assert.ok(u.ok);
  ok(S.textPutReq(5, u.body));
  assert.equal(S.textUndoPlan(Object.assign({}, now, { status: "draft" }), p).err, "changed");
  // an old description with a script cannot be sent back: no Undo
  const risky = S.textView({ id: 6, name: "A", description: "<script>x</script>", short_description: "", status: "publish", categories: [], tags: [] });
  const p2 = S.textPlan(risky, { description: "<p>clean</p>" });
  assert.ok(p2.ok && p2.undoOk === false);
  // refusals on the device
  assert.ok(!S.textArgs({ description: "<iframe>" }).ok);
  assert.ok(!S.textArgs({ status: "trash" }).ok);
  assert.ok(!S.textArgs({ categories: [] }).ok);
  assert.ok(!S.textArgs({}).ok);
  assert.ok(!S.textPlan(cur, { name: "Old" }).ok, "nothing would change");
  assert.ok(!S.textPlan(cur, { description: "α".repeat(7999), short_description: "β".repeat(7999) }).ok, "too long together");
  assert.equal(S.termPick("categories", "ποιηση", [{ id: 7, name: "Ποίηση" }, { id: 8, name: "Ποίηση για παιδιά" }]).id, 7);
  assert.ok(S.termPick("categories", "Πεζά", [{ id: 7, name: "Ποίηση" }]).err);
  assert.match(SRC, /if \(mem\.wooTxt\) return shopTextUndo\(mem\.wooTxt\);/);
  assert.match(SRC, /var p2 = x\.S\.textPlan\(now, want\);/);
});
