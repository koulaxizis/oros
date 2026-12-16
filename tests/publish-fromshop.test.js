// PB-SHOP (GL-SYNC2 W3): the shop's own titles as proposed changes to Publishing.
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../publish/core.js");

const ACCT = "acct01shop0001", OWN = 49854, OTHER = 53590, T0 = 1797000000000;
let n = 0;
const uid = () => "u" + String(++n).padStart(9, "0");
function prod(id, sku, x) {
  return Object.assign({ id, name: "Book " + id, sku, type: "simple", status: "publish", regular_price: "14.00",
    weight: "0.32", dimensions: { length: "20.5", width: "14", height: "1.8" }, description: "", short_description: "",
    brands: [{ id: OWN, name: "Own" }], attributes: [], meta_data: [] }, x || {});
}
function data() {
  let d = C.empty();
  d = C.put(d, "titles", { id: "ti00000001", t: "Κότες", st: "out", blurb: "Typed in orOS.", ppl: [{ r: "a", n: "A. Writer" }],
    fmts: [{ id: "fm00000001", k: "pb", isbn: "9786185321000", price: 12, wt: 300, w: 140, h: 205 }] }, T0);
  d = C.put(d, "titles", { id: "ti00000002", t: "Θελάκια", st: "out", ppl: [],
    fmts: [{ id: "fm00000002", k: "pb", isbn: "", wp: { a: ACCT, id: 500 } }] }, T0);
  return d;
}
const O = { acct: ACCT, brand: OWN, sameCur: true, wu: "kg", du: "cm" };

test("fromShop: only the publisher's own books; other publishers, feed products and merchandise stay out", () => {
  const ps = [
    prod(100, "978-618-5321-00-0"),
    prod(200, "9789600455120", { brands: [{ id: OTHER }] }),
    prod(300, "9786180261097", { meta_data: [{ id: 1, key: "_bkf_source", value: "feed" }] }),
    prod(400, "", { name: "Poster" }),
    prod(401, "POSTER-1"),
    prod(402, "9786185321017", { type: "variable" })
  ];
  const p = C.fromShop(data(), ps, O);
  assert.deepEqual(p.skip, { feed: 1, brand: 1, noIsbn: 2 });
  assert.equal(p.add.length, 0);
  assert.equal(p.upd.length, 1);
  assert.equal(p.upd[0].f, "fm00000001");
});

test("fromShop: a matched format gets link, price, weight and size; typed text is never proposed over", () => {
  const p = C.fromShop(data(), [prod(100, "9786185321000", { description: "<p>Shop text</p>", attributes: [{ name: "Συγγραφείς", slug: "pa_syggrafeis", options: ["B. Other"] }] })], O);
  const ks = p.upd[0].ch.map((c) => c.k);
  assert.deepEqual(ks, ["wp", "price", "wt", "sp"]);
  assert.deepEqual(p.upd[0].ch.find((c) => c.k === "wt"), { k: "wt", was: 300, now: 320 });
  assert.deepEqual(p.upd[0].ch.find((c) => c.k === "sp"), { k: "sp", was: 0, now: 18 });
  // another currency: no price; unknown units: no weight or size
  const q = C.fromShop(data(), [prod(100, "9786185321000")], { acct: ACCT, brand: OWN, sameCur: false, wu: "", du: "" });
  assert.deepEqual(q.upd[0].ch.map((c) => c.k), ["wp"]);
});

test("fromShop: matched by link first; empty back cover and authors are filled from the shop", () => {
  const p = C.fromShop(data(), [prod(500, "", { description: "<p>First &amp; best.</p><p>Second<br>line</p><script>x()</script>",
    attributes: [{ name: "Συγγραφείς", slug: "pa_syggrafeis", options: ["Μπλε Γεράνι"] }] })], O);
  assert.equal(p.upd.length, 1);
  const by = Object.fromEntries(p.upd[0].ch.map((c) => [c.k, c.now]));
  assert.equal(by.blurb, "First & best.\n\nSecond\nline");
  assert.equal(by.by, "Μπλε Γεράνι");
  assert.equal(by.wp, undefined, "already linked");
});

test("fromShop: an unknown ISBN is a new title; applyShop applies only what was ticked", () => {
  const d = data();
  const p = C.fromShop(d, [prod(100, "9786185321000"), prod(600, "9786185321024", { name: "Νέο <b>βιβλίο</b>", description: "<p>About</p>" })], O);
  assert.equal(p.add.length, 1);
  assert.equal(p.add[0].isbn, "9786185321024");
  assert.equal(p.add[0].name, "Νέο βιβλίο");
  const next = C.applyShop(d, p, [{ ti: "ti00000001", f: "fm00000001", ks: ["price", "wp"] }], p.add, ACCT, uid, T0 + 1000);
  const k = C.find(next, "titles", "ti00000001");
  assert.equal(k.fmts[0].price, 14);
  assert.deepEqual(k.fmts[0].wp, { a: ACCT, id: 100 });
  assert.equal(k.fmts[0].wt, 300, "not ticked");
  assert.equal(k.blurb, "Typed in orOS.");
  const nt = next.titles.find((x) => x.fmts[0] && x.fmts[0].isbn === "9786185321024");
  assert.equal(nt.st, "idea");
  assert.equal(nt.blurb, "About");
  assert.deepEqual(nt.fmts[0].wp, { a: ACCT, id: 600 });
  // the same plan again adds nothing twice
  const again = C.applyShop(next, p, [], p.add, ACCT, uid, T0 + 2000);
  assert.equal(again.titles.length, next.titles.length);
  assert.equal(C.fromShop(next, [prod(600, "9786185321024")], O).add.length, 0);
});

test("applyShop: text typed in orOS after the read is kept", () => {
  const d = data();
  const p = C.fromShop(d, [prod(500, "", { description: "<p>Shop</p>" })], O);
  const typed = C.put(d, "titles", Object.assign({}, C.find(d, "titles", "ti00000002"), { blurb: "Mine" }), T0 + 500);
  const next = C.applyShop(typed, p, [{ ti: "ti00000002", f: "fm00000002", ks: ["blurb"] }], [], ACCT, uid, T0 + 1000);
  assert.equal(C.find(next, "titles", "ti00000002").blurb, "Mine");
});
