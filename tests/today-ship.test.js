// Πίνακας proposal 14 (BR-TODAY-69): the shop's orders to send, read live.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

function slice(src, start, end) {
  const i = src.indexOf(start), j = src.indexOf(end, i + 1);
  assert.ok(i > 0 && j > i, start);
  return src.slice(i, j);
}
function shipFn(root, strict) {
  const h = read("today/host.js");
  const code = slice(h, "  var SHIP_MS", "  // Πίνακας W9 (BR-TODAY-30)");
  return new Function("root", "strictOn", code + "\nreturn ship;")(root, () => !!strict);
}
function links(accts, answers, keys) {
  const calls = [];
  return {
    calls,
    list: (k) => (k === "woo" ? accts : []),
    hasKeys: (id) => Promise.resolve(keys ? keys(id) : true),
    statusCode: (x) => (x && x.status >= 400 ? x.status : 0),
    call: (id, reqs) => { calls.push([id, reqs]); return Promise.resolve([answers[id]]); }
  };
}
const ORDER = {
  id: 501, number: "1501", date_created: "2026-12-20T10:15:00", total: "24.90", currency: "EUR",
  line_items: [{ quantity: 2, name: "Book" }, { quantity: 1, name: "Mag" }],
  billing: { first_name: "Maria", last_name: "P", email: "m@example.com", phone: "690", address_1: "Street 1" },
  shipping: { first_name: "Maria", address_1: "Street 1" }, customer_note: "ring twice"
};

test("host.ship reads processing orders, oldest first, and keeps no customer data", async () => {
  const Lk = links([{ id: "w1", name: "My shop" }], { w1: { status: 200, data: [ORDER] } });
  const ship = shipFn({ orosLinks: Lk });
  const v = await ship(false);
  assert.equal(Lk.calls.length, 1);
  assert.equal(Lk.calls[0][1][0].m, "GET");
  assert.equal(Lk.calls[0][1][0].path, "/orders?status=processing&per_page=21&orderby=date&order=asc");
  assert.deepEqual(JSON.parse(JSON.stringify(v)), { shops: [{ acct: "w1", name: "My shop", list: [{ id: 501, no: "1501", at: "2026-12-20 10:15", n: 3, total: 2490, cur: "EUR" }], more: false }] });
  const s = JSON.stringify(v);
  ["Maria", "example.com", "690", "Street", "ring", "Book"].forEach((w) => assert.ok(s.indexOf(w) < 0, w));
  await ship(false);                          // kept 5 minutes
  assert.equal(Lk.calls.length, 1);
  await ship(true);                           // Read again
  assert.equal(Lk.calls.length, 2);
});

test("host.ship: no shop, Sensitive work, missing keys, read errors, more than 20", async () => {
  assert.equal(await shipFn({ orosLinks: links([], {}) })(false), null);
  assert.equal(await shipFn({})(false), null);
  assert.deepEqual(await shipFn({ orosLinks: links([{ id: "w1" }], {}) }, true)(false), { strict: true });
  const many = Array.from({ length: 21 }, (_, i) => Object.assign({}, ORDER, { id: i + 1, number: String(i + 1) }));
  const Lk = links([{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", site: "https://c.example" }, { id: "d", d: 1 }],
    { a: { status: 200, data: many }, c: { status: 401, data: {} } }, (id) => id !== "b");
  const v = await shipFn({ orosLinks: Lk })(false);
  assert.equal(v.shops.length, 3);            // a deleted account is left out
  assert.equal(v.shops[0].list.length, 20);
  assert.equal(v.shops[0].more, true);
  assert.equal(v.shops[1].err, "keys");
  assert.equal(v.shops[2].err, "read");
  assert.equal(v.shops[2].name, "c.example");
  assert.ok(Lk.calls.every((c) => c[0] !== "b"));
});

test("the widget is on the board: sizes, profiles, tab, joins once", () => {
  assert.deepEqual(L.WIDGETS.ship.sizes, ["S", "M", "L", "F"]);
  assert.equal(L.WIDGETS.ship.def, "M");
  assert.equal(L.PROFILES.all.indexOf("ship"), L.PROFILES.all.indexOf("soon") + 1);
  assert.equal(L.PROFILES.shop.indexOf("ship"), L.PROFILES.shop.indexOf("goals") + 1);
  assert.ok(L.inTab("ship", "shop") && !L.inTab("ship", "money") && !L.inTab("ship", "life"));
  const tj = read("today/today.js");
  assert.match(tj, /localStorage\.getItem\("oros-today-ship"\)/);
  assert.match(tj, /L\.withNew\(layout, \["ship"\], \["soon"/);
  assert.match(tj, /if \(id === "ship"\) return shipWidget\(it, res\);/);
  assert.match(tj, /shipLoad\(res, false\);/);
});

test("the widget reads only and opens Stock at the order", () => {
  const tj = read("today/today.js");
  const w = slice(tj, "  // ---------- Πίνακας proposal 14 (BR-TODAY-69)", "  // Πίνακας W7: the shell's command bar");
  assert.doesNotMatch(w, /localStorage|sessionStorage|innerHTML|fetch\(|H\.act\(|setSetting|orosLinks/);
  assert.match(w, /H\.open\("stock", order \? \{ view: "shop", tab: "orders", acct: acct, order: order \}/);
  assert.match(w, /H\.open\("shop"\)/);
  assert.match(w, /cashMoney\(o\.total, o\.cur\)/);
  assert.match(w, /H\.ship\(!!fresh\)/);
});

test("Stock opens its shop window on the orders, with that order marked", () => {
  const sj = read("stock/stock.js"), sh = read("stock/shop.js");
  assert.match(sj, /if \(target\.view === "shop"\) \{/);
  assert.match(sj, /openShop\(target\.tab === "orders" \? \{ tab: "orders"/);
  assert.match(sj, /start: start \|\| null,/);
  assert.match(sh, /var tab = start \? "orders" : "products";/);
  assert.match(sh, /if \(!cache\.orders && autoLoad\) \{ autoLoad = false; allAges = true; load\(\); return; \}/);
  assert.match(sh, /if \(allAges\) delete q\.after;/);
  assert.match(sh, /el\("li", "shop-row" \+ \(mark && o\.id === mark \? " hl" : ""\)\)/);
  assert.match(read("stock/stock.css"), /\.shop-row\.hl \{/);
});

test("strings in EN, EL and DE; help in three languages; Bible", () => {
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  ["w.ship", "d.ship", "sh.shop", "sh.again", "sh.wait", "sh.strict", "sh.none", "sh.keys", "sh.err", "sh.n", "sh.items", "sh.row", "sh.more", "sh.hint"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k + " EN+EL");
    assert.ok(de.indexOf('"' + k + '":') > 0, k + " DE");
  });
  assert.match(read("today/help.en.txt"), /`Orders to send`/);
  assert.match(read("today/help.el.txt"), /`Παραγγελίες για αποστολή`/);
  assert.match(read("i18n/de/help/today.txt"), /`Zu versendende Bestellungen`/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-69 · Πίνακας proposal 14/);
});
