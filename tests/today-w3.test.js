// Πίνακας W3 (BR-TODAY-23): sites' widgets and attention (PIN-WG),
// feeds from a web address (PIN-FEED / PIN-REF).
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const S = require("../today/signal.js");
const L = require("../today/layout.js");
const C = require("../shop/core.js");

const P = { id: "shop.example", name: "shop.example" };
const DECL = {
  version: 1,
  list: [
    { id: "sales", name: { en: "Sales today", el: "Πωλήσεις σήμερα" }, template: "stat", sizes: ["S", "M", "Q"], size: "M", area: "shop", link: "https://shop.example/wp-admin/" },
    { id: "orders", name: "Open orders", template: "list", sizes: ["M", "L"], size: "L" },
    { id: "alerts", name: { en: "Alerts" }, template: "signals", sizes: [], size: "F" },
    { id: "map", name: { en: "Map" }, template: "heatmap", sizes: ["F"], size: "F" },
    { id: "pulse", name: { en: "Pulse" }, template: "stat", sizes: ["S"] },
    { id: "Bad id", name: { en: "x" }, template: "stat" },
    { id: "noname", template: "stat" },
    { id: "sales", name: { en: "Double" }, template: "list" }
  ],
  data: {
    sales: { items: [{ label: "Orders", value: 12, delta: 8.04 }, { label: "Revenue", value: 340.5, currency: "EUR", hint: "<b>paid</b>" }, { label: "", value: 1 }, { label: "Big", value: "x".repeat(40) }] },
    orders: { rows: [{ title: "Order #1", text: "2 books", amount: { value: 23.4, currency: "EUR" }, due: "2026-12-21", link: "http://evil.example/" }, { title: "" }], more: 7 },
    alerts: { items: [{ id: "low", title: "Low stock: 3", level: "now", action: { label: "Open", kind: "app", app: "budget" } }, { id: "low", title: "dup" }] },
    map: { cells: [1, 2, 3] },
    pulse: { source_missing: true }
  }
};

test("W3: a widget declaration is cleaned to the contract (PIN-WG)", () => {
  const w = S.normWidgets(DECL, P);
  assert.deepStrictEqual(w.list.map((x) => x.id), ["sales", "orders", "alerts", "map", "pulse"]);
  assert.deepStrictEqual(w.list[0], { id: "sales", name: { en: "Sales today", el: "Πωλήσεις σήμερα" }, template: "stat", sizes: ["S", "M"], size: "M", area: "shop", link: "https://shop.example/wp-admin/" });
  assert.deepStrictEqual(w.list[1].name, { en: "Open orders" });
  assert.deepStrictEqual(w.list[2].sizes, ["M"]);           // no sizes → M
  assert.strictEqual(w.list[4].size, "S");
  // stat: empty labels out, long strings cut, deltas rounded, plain text
  assert.strictEqual(w.data.sales.items.length, 3);
  assert.strictEqual(w.data.sales.items[0].delta, 8);
  assert.strictEqual(w.data.sales.items[1].currency, "EUR");
  assert.strictEqual(w.data.sales.items[1].hint, "<b>paid</b>");   // shown with textContent, never as markup
  assert.ok(Array.from(w.data.sales.items[2].value).length <= 24);
  // list: an http link is dropped, empty rows out, more kept
  assert.deepStrictEqual(w.data.orders, { rows: [{ title: "Order #1", text: "2 books", amount: { value: 23.4, currency: "EUR" }, due: "2026-12-21" }], more: 7 });
  // signals: cleaned as signals; an outside producer cannot send kind "app"
  assert.strictEqual(w.data.alerts.items.length, 1);
  assert.strictEqual(w.data.alerts.items[0].action, undefined);
  // an unknown template is listed without data; source_missing is kept
  assert.strictEqual(w.data.map, undefined);
  assert.deepStrictEqual(w.data.pulse, { source_missing: true });
  // cleaning again changes nothing
  assert.deepStrictEqual(S.normWidgets(w, P), w);
});

test("W3: a newer declaration, a bad producer or nothing reads as nothing", () => {
  assert.strictEqual(S.normWidgets(Object.assign({}, DECL, { version: 2 }), P), null);
  assert.strictEqual(S.normWidgets(DECL, { id: "Bad Host" }), null);
  assert.strictEqual(S.normWidgets({ version: 1, list: [] }, P), null);
  assert.strictEqual(S.normWidgets(null, P), null);
  const many = { version: 1, list: Array.from({ length: 30 }, (_, i) => ({ id: "w" + i, name: "W" + i, template: "stat" })), data: {} };
  assert.strictEqual(S.normWidgets(many, P).list.length, S.WG_MAX);
});

test("W3: site ids", () => {
  assert.strictEqual(S.siteProducer("https://www.Shop.Example/"), "shop.example");
  assert.strictEqual(S.siteProducer("http://shop.example/"), "");
  assert.strictEqual(S.siteProducer("javascript:alert(1)"), "");
  assert.strictEqual(S.extId("shop.example", "sales"), "x:shop.example:sales");
  assert.strictEqual(S.extId("shop.example", "Sales"), "");
  assert.deepStrictEqual(S.parseExtId("x:shop.example:sales"), { producer: "shop.example", id: "sales" });
  assert.strictEqual(S.parseExtId("x:shop.example:"), null);
});

test("W3: feeds from a web address in the device-local state", () => {
  let st = S.normState({ urls: [{ u: "https://a.example/f.json", e: 5 }, { u: "http://b.example/f.json" }, { u: "https://a.example/f.json", e: 60 }, { u: "https://c.example/f", e: 7 }] });
  assert.deepStrictEqual(st.urls, [{ u: "https://a.example/f.json", e: 5 }, { u: "https://c.example/f", e: 15 }]);
  st = S.setUrl(st, "https://a.example/f.json", 30);
  assert.strictEqual(st.urls[0].e, 30);
  st = S.setUrl(st, "ftp://x.example/", 15);
  assert.strictEqual(st.urls.length, 2);
  for (let i = 0; i < 20; i++) st = S.setUrl(st, "https://n" + i + ".example/", 15);
  assert.strictEqual(st.urls.length, S.URLS_MAX);
  st = S.dropUrl(st, "https://a.example/f.json");
  assert.ok(!st.urls.some((x) => x.u === "https://a.example/f.json"));
  assert.strictEqual(S.normFeedUrl("http://localhost/f.json"), "");     // a web feed is https only
  const now = Date.parse("2026-12-20T12:00:00Z");
  assert.strictEqual(S.urlDue(0, 15, now), true);
  assert.strictEqual(S.urlDue(now - 14 * 60000, 15, now), false);
  assert.strictEqual(S.urlDue(now - 15 * 60000, 15, now), true);
  assert.strictEqual(S.urlDue(now - 4 * 60000, 5, now), false);
  assert.strictEqual(S.urlDue(now + 60000, 60, now), true);            // a clock set back
});

const DIGEST = {
  v: 1, site: "https://shop.example/", at: "2026-12-20T10:00:00+00:00",
  areas: {
    stock: { now: { threshold: 2, low: { count: 0, items: [] }, out: { count: 0, items: [] } } },
    attention: [{ id: "stock-low", title: "3 titles are low", level: "soon", area: "shop", link: "https://shop.example/wp-admin/" }, { id: "x", title: "<script>alert(1)</script>", action: { kind: "app", app: "passwords", label: "Go" } }, { title: "no id" }],
    widgets: DECL
  },
  errors: { attention: "forbidden", nothing: "x" }
};

test("W3: Shop keeps the digest's attention and widgets, cleaned (shop/core.js)", () => {
  const x = C.parseDigest(DIGEST, "2026-12-20");
  assert.strictEqual(x.site, "shop.example");
  assert.deepStrictEqual(x.on, ["stock"]);                       // no tab for them
  assert.strictEqual(x.att.length, 2);
  assert.strictEqual(x.att[1].title, "<script>alert(1)</script>");   // plain text, drawn with textContent
  assert.strictEqual(x.att[1].action, undefined);
  assert.strictEqual(x.att[0].key, undefined);                   // stored as the producer sent it
  assert.deepStrictEqual(x.err, { attention: "forbidden" });
  assert.deepStrictEqual(x.wg, S.normWidgets(DECL, P));
  const e = C.put(C.empty(), { a: "w1", m: 1766224800000, base: { today: { g: 0, n: 0, o: 0, i: 0, r: 0 } }, x: x });
  const again = C.normalize(JSON.parse(C.serialize(e)));
  assert.deepStrictEqual(again, e);                              // canonical (R26)
  assert.deepStrictEqual(again.shops.w1.x.att, x.att);
  // a digest without a site (or an older plugin) keeps none of it
  const old = C.parseDigest(Object.assign({}, DIGEST, { site: "" }), "2026-12-20");
  assert.strictEqual(old.att, undefined);
  assert.strictEqual(old.wg, undefined);
});

test("W3: the layout takes a site's widgets with their sizes (today/layout.js)", () => {
  const id = "x:shop.example:sales";
  assert.ok(L.isExt(id));
  assert.ok(!L.isExt("x:Shop:sales"));
  let l = L.add(L.defaults(), id, undefined, "S");
  assert.deepStrictEqual(l.items[l.items.length - 1], { id: id, size: "S" });
  assert.deepStrictEqual(L.norm(JSON.parse(JSON.stringify(l))), l);
  assert.strictEqual(L.nextSize(id, "S", ["S", "M"]), "M");
  assert.strictEqual(L.nextSize(id, "M", ["S", "M"]), "S");
  assert.strictEqual(L.nextSize(id, "M", null), "L");
  l = L.setSize(l, id, "F");
  assert.strictEqual(l.items[l.items.length - 1].size, "F");
  const many = { v: 3, items: Array.from({ length: 30 }, (_, i) => ({ id: "x:shop.example:w" + i, size: "M" })) };
  assert.strictEqual(L.norm(many).items.length, L.EXT_MAX);
  assert.ok(L.hidden(l).indexOf(id) < 0);
});

test("W3: the Dashboard draws site data with textContent and asks the shell for reads", () => {
  const root = path.join(__dirname, "..");
  const ext = fs.readFileSync(path.join(root, "today/ext.js"), "utf8");
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|eval\(|new Function/.test(ext));
  assert.ok(/noopener,noreferrer/.test(ext));
  const attn = fs.readFileSync(path.join(root, "today/attn.js"), "utf8");
  assert.ok(/credentials: "omit"/.test(attn) && /referrerPolicy: "no-referrer"/.test(attn));
  const shell = fs.readFileSync(path.join(root, "shell.js"), "utf8");
  assert.ok(/window\.orosShopBgNow = function/.test(shell));
  const app = fs.readFileSync(path.join(root, "shop/app.js"), "utf8");
  assert.ok(/bgParam\("age"\)/.test(app) && /bgParam\("fresh"\)/.test(app));
  const html = fs.readFileSync(path.join(root, "today/index.html"), "utf8");
  assert.ok(html.indexOf("attn.js") < html.indexOf("ext.js") && html.indexOf("ext.js") < html.indexOf("today.js"));
  const shop = fs.readFileSync(path.join(root, "shop/index.html"), "utf8");
  assert.ok(shop.indexOf("today/signal.js") >= 0 && shop.indexOf("today/signal.js") < shop.indexOf("core.js"));
});
