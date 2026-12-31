// OPEN-1 (CONTRACT-v1 «Open targets», Chris 2026-12-27 «όλα να οδηγούν
// παντού»): a click on a Dashboard or Village item opens its exact issue.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const V = require("../today/village.js");
const S = require("../today/vskin.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const TH = "https://claude.ai/code/project/chan_AAAAAAAAAA?thread=cmsg_BBBBBBBBBB";

function office(extra) {
  return JSON.stringify(Object.assign({ version: 1, project: "bakery", chan: "chan_AAAAAAAAAA", updated: "2026-12-27T17:00:00Z" }, extra));
}

test("every key is checked; a key that fails is dropped and the item stays", () => {
  const op = V.openOf({ open: { web: "https://shop.gr/wp-admin/post.php?post=12&action=edit", oros: { app: "stock", ref: "r7" },
    file: "Claude/Κοινό/routines/runs/x/report.md", label: "Εξυπηρέτηση παραγγελίας που είναι πολύ μακρύ κείμενο εδώ" } }, TH);
  assert.equal(op.claude, TH);
  assert.deepEqual(op.oros, { app: "stock", ref: "r7" });
  assert.equal(op.web, "https://shop.gr/wp-admin/post.php?post=12&action=edit");
  assert.equal(op.file, "Claude/Κοινό/routines/runs/x/report.md");
  assert.ok(Array.from(op.label).length <= 40);
  assert.equal(V.openOf({ open: { web: "http://shop.gr/x", oros: { app: "evil" }, file: "Claude/../secret", claude: "https://claude.ai/settings" } }, ""), null);
  ["token", "key", "secret", "sig", "code", "password", "auth", "nonce", "email"].forEach((q) => {
    assert.equal(V.openOf({ open: { web: "https://shop.gr/a?" + q + "=1" } }, ""), null, q);
  });
  assert.equal(V.openOf({ open: { web: "https://shop.gr/u/someone@mail.gr" } }, ""), null, "no e-mail address in the link");
  assert.equal(V.openOf({ open: { file: "/Claude/a.md" } }, ""), null, "no leading slash");
  assert.equal(V.openOf({ open: { label: "Μόνο ετικέτα" } }, ""), null, "a label alone leads nowhere");
  assert.deepEqual(V.openOf({}, "https://github.com/o/r/pull/5"), { web: "https://github.com/o/r/pull/5" }, "a plain link still goes somewhere");
});

test("the parse keeps open on every item list; old files keep working", () => {
  const o = V.parse(office({
    waiting: [{ title: "Παραγγελία 1234", open: { web: "https://shop.gr/wp-admin/post.php?post=1234&action=edit", label: "Εξυπηρέτηση παραγγελίας" } }, { title: "Παλιό", thread: "cmsg_CCCCCCCCCC" }],
    working: [{ title: "w", open: { oros: { app: "kanban", ref: "r1" } } }], done: [{ title: "d", at: "2026-12-26", open: { file: "Claude/x.md" } }],
    outside: [{ title: "o", who: "client", open: { web: "https://github.com/a/b" } }], ready: [{ title: "r", open: { file: "Claude/y.md" } }],
    products: [{ name: "p", open: { web: "https://github.com/a/c" } }], announce: [{ date: "2026-12-28", title: "a", open: { file: "Claude/z.md" } }],
    routines: [{ name: "rt", result: "failed", open: { file: "Claude/r.md" } }], roles: [{ id: "baker", state: "wait", thread: "cmsg_DDDDDDDDDD", open: { web: "https://shop.gr/o/1" } }]
  }), "office/bakery.json");
  assert.equal(o.waiting[0].open.label, "Εξυπηρέτηση παραγγελίας");
  assert.equal(o.waiting[1].open.claude, "https://claude.ai/code/project/chan_AAAAAAAAAA?thread=cmsg_CCCCCCCCCC", "chan + thread still works");
  assert.equal(o.working[0].open.oros.app, "kanban");
  assert.equal(o.done[0].open.file, "Claude/x.md");
  assert.equal(o.outside[0].open.web, "https://github.com/a/b");
  assert.equal(o.ready[0].open.file, "Claude/y.md");
  assert.equal(o.products[0].open.web, "https://github.com/a/c");
  assert.equal(o.announce[0].open.file, "Claude/z.md");
  assert.equal(o.routines[0].open.file, "Claude/r.md");
  assert.equal(o.roles[0].open.web, "https://shop.gr/o/1");
  assert.equal(o.roles[0].open.claude, "https://claude.ai/code/project/chan_AAAAAAAAAA?thread=cmsg_DDDDDDDDDD");
});

test("hosts: connected sites, github.com, claude.ai and «My sites» only", () => {
  assert.ok(V.webOk("https://github.com/a", []));
  assert.ok(V.webOk("https://claude.ai/code/x", []));
  assert.ok(V.webOk("https://www.shop.gr/a", ["shop.gr"]));
  assert.ok(!V.webOk("https://evil.gr/a", ["shop.gr"]));
  assert.ok(!V.webOk("https://shop.gr.evil.gr/a", ["shop.gr"]));
  assert.deepEqual(S.hostList("https://www.Shop.gr/path, other.com;bad host, x"), ["shop.gr", "other.com"]);
});

test("menu order: the label's target first, then claude, oros, web, file", () => {
  assert.deepEqual(V.openOrder({ claude: "c", oros: {}, web: "w", file: "f" }), ["claude", "oros", "web", "file"]);
  assert.deepEqual(V.openOrder({ claude: "c", web: "w", file: "f", label: "L" }), ["web", "claude", "file"]);
  assert.deepEqual(V.openOrder({ claude: "c", label: "L" }), ["claude"]);
  assert.deepEqual(V.openOrder(null), []);
});

test("the UI: one target opens at once, several show a menu; a click only opens", () => {
  const of = read("today/office.js");
  assert.match(of, /if \(list\.length === 1 && !details\) \{ run\(ctx, list\[0\]\); return; \}/);
  assert.match(of, /if \(!list\.length\) \{ if \(details\) details\(\); return; \}/);
  assert.match(of, /Vc\.webOk\(op\.web, hosts\)/, "web targets checked against the person's hosts at click time");
  assert.match(of, /H\.openItem\(op\.oros\.app, op\.oros\.title \|\| title\)/, "the orOS title first, else the item's own");
  assert.deepEqual(V.openOf({ open: { oros: { app: "shop", title: "#1234" } } }, "").oros, { app: "shop", ref: "", title: "#1234" });
  assert.match(of, /H\.open\("files", \{ path: "\/internal\/" \+ op\.file \}\)/);
  const h = read("today/host.js");
  assert.match(h, /return base \? base \+ "\/wp-admin\/post\.php\?post=" \+ id \+ "&action=edit" : "";/, "orders open on the shop's own admin page");
  assert.match(h, /sites: sites, orderUrl: orderUrl, couponUrl: couponUrl, openItem: openItem/);
  assert.match(read("today/today.js"), /H\.orderUrl\(s\.acct, o\.id\)/);
  assert.match(read("today/vskin.js"), /Of\.goTo\(cx, d, op, r\.name, null\)/);
  ["go.claude", "go.oros", "go.web", "go.file", "go.more", "go.fail"].forEach((k) => assert.equal(of.split('"' + k + '":').length - 1, 2, k + " EN+EL"));
});

// OPEN-2 (Chris 2026-12-31 «Ναι σε όλα»): coupons open in the shop's own
// coupon list (WooCommerce only), carts and coupons also open Shop.
test("OPEN-2: a coupon's link is the shop's coupon list searched by its code", () => {
  const h = read("today/host.js");
  const src = h.slice(h.indexOf("  function wooBase(acct) {"), h.indexOf("  // OPEN-1 `oros`"));
  const mk = (acct) => new Function("root", "siteHost", src + "; return couponUrl;")({ orosLinks: { get: (id) => acct[id] || null } }, (a) => a && a.site ? "x" : "");
  const cu = mk({ w: { p: "woo", site: "shop.example.gr/" }, s: { p: "shopify", site: "s.example" } });
  assert.equal(cu("w", "XMAS10"), "https://shop.example.gr/wp-admin/edit.php?post_type=shop_coupon&s=XMAS10");
  assert.equal(cu("w", "a b&c"), "https://shop.example.gr/wp-admin/edit.php?post_type=shop_coupon&s=a%20b%26c");
  assert.equal(cu("w", ""), "https://shop.example.gr/wp-admin/edit.php?post_type=shop_coupon");
  assert.equal(cu("s", "X"), "");
  assert.equal(cu("none", "X"), "");
  const tj = read("today/today.js");
  assert.match(tj, /goRow\(li, t\("ct\.go", \{ k: t\(k\[1\]\) \}\), null, openShop\)/);
  ["cp.go", "cp.site", "cp.all", "ct.go"].forEach((k) => assert.equal(tj.split('"' + k + '":').length - 1, 2, k));
});
