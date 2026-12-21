// FBP (Greek fixed book price, ν. 4549/2018; shared inbox
// glarolykoi-20261221-fixed-book-price, Chris 2026-12-21 «Όλα, W1–W4»):
// publish/core.js fixedPrice / fpFloor / fpList, the same window in
// Gate's publish_titles (gate/gate.js fpWindow), the title's new fields
// relp / fpx surviving sync, and change_item release_month / fixed_price.
// Run: node --test tests/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../publish/core.js");
const G = require("../gate/gate.js");
const E = require("../assistant/edits.js");
require("../assistant/edits4.js");   // the Publishing change module

test("18 months from the release month: until the last day of month 17, free the next day", () => {
  const w = C.fixedPrice({ rel: "2025-07-15", st: "out" }, "2026-12-21");
  assert.deepEqual(w, { st: "in", until: "2026-12-31", free: "2027-01-01", from: "2025-07-01", noMonth: false, floor: 0.9 });
  assert.equal(C.fixedPrice({ rel: "2025-07-15", st: "out" }, "2026-12-31").st, "in");
  assert.equal(C.fixedPrice({ rel: "2025-07-15", st: "out" }, "2027-01-01").st, "free");
  // the register's rows (Claude/Γλαρόλυκοι/compliance/enaia-timi-vivliou-mitroo.md)
  const rows = [["2025-08-01", "2027-01-31"], ["2025-12-01", "2027-05-31"], ["2026-02-01", "2027-07-31"],
                ["2026-06-01", "2027-11-30"], ["2026-10-01", "2028-03-31"], ["2026-12-01", "2028-05-31"]];
  rows.forEach(([rel, until]) => assert.equal(C.fixedPrice({ rel, st: "out" }, "2026-12-21").until, until, rel));
  // a leap February at the end
  assert.equal(C.fixedPrice({ rel: "2026-09-10", st: "prod" }, "2026-12-21").until, "2028-02-29");
});

test("only the year known: from January, month missing; outside and no window", () => {
  const y = C.fixedPrice({ rel: "2026-05-01", relp: "y", st: "out" }, "2026-12-21");
  assert.equal(y.until, "2027-06-30");
  assert.equal(y.noMonth, true);
  assert.equal(C.fixedPrice({ rel: "2026-05-01", fpx: "issn", st: "out" }, "2026-12-21").st, "exempt");
  assert.equal(C.fixedPrice({ rel: "2026-05-01", fpx: "free", st: "out" }, "2026-12-21").st, "exempt");
  assert.equal(C.fixedPrice({ rel: "", st: "out" }, "2026-12-21").st, "none");
  assert.equal(C.fixedPrice({ rel: "2026-05-01", st: "idea" }, "2026-12-21").st, "none");
  assert.equal(C.fixedPrice({ rel: "2026-05-01", st: "out", mt: { k: "single" } }, "2026-12-21").st, "none");
});

test("the lowest price to the public: 90%, rounded up to the cent", () => {
  assert.equal(C.fpFloor(15), 13.5);
  assert.equal(C.fpFloor(13.99), 12.6);
  assert.equal(C.fpFloor(12.5), 11.25);
  assert.equal(C.fpFloor(0), 0);
  const d = C.normalize({ titles: [
    { id: "a1", m: 1, t: "Άμμος", st: "out", rel: "2026-06-01", fmts: [{ id: "f1", k: "pb", isbn: "9786185321001", price: 15 }, { id: "f2", k: "eb", price: 6.99 }] },
    { id: "a2", m: 1, t: "Παλιό", st: "out", rel: "2024-01-01", fmts: [{ id: "f3", k: "pb", isbn: "9786185321018", price: 10 }] }
  ] });
  const l = C.fpList(d, "2026-12-21");
  assert.deepEqual(l.map((x) => [x.fmt, x.floor, x.until]), [["f1", 13.5, "2027-11-30"], ["f2", 6.3, "2027-11-30"]]);
});

test("relp and fpx survive normalize and merge; bad values are dropped", () => {
  const a = C.normalize({ titles: [{ id: "a1", m: 2, t: "X", rel: "2026-01-01", relp: "y", fpx: "issn" }] });
  assert.equal(a.titles[0].relp, "y");
  assert.equal(a.titles[0].fpx, "issn");
  const b = C.normalize({ titles: [{ id: "a1", m: 1, t: "X", rel: "2026-01-01", relp: "m", fpx: "other" }] });
  assert.equal(b.titles[0].relp, undefined);
  assert.equal(b.titles[0].fpx, undefined);
  assert.deepEqual(C.merge(a, b), C.merge(b, a));
  assert.equal(C.merge(a, b).titles[0].fpx, "issn");
});

test("Gate's publish_titles window equals Publishing's for every month of three years", () => {
  for (let y = 2025; y <= 2027; y++) for (let m = 1; m <= 12; m++) {
    const rel = y + "-" + String(m).padStart(2, "0") + "-15";
    for (const today of ["2026-12-21", "2028-06-01", "2029-12-31"]) {
      for (const relp of [undefined, "y"]) {
        const x = { id: "a", t: "X", st: "out", rel, relp };
        const c = C.fixedPrice(x, today), g = G.fpWindow(x, today);
        assert.equal(g.until, c.until, rel);
        assert.equal(g.free_from, c.free, rel);
        assert.equal(g.state, c.st === "in" ? "inside" : "free", rel + " " + today);
        assert.equal(!!g.month_missing, c.noMonth);
      }
    }
  }
  const r = G.publishTitles({ titles: [
    { id: "a1", m: 1, t: "Μ", st: "out", rel: "2026-01-01", fpx: "issn" },
    { id: "a2", m: 1, t: "Ν", st: "out", rel: "2026-01-01", relp: "y", fmts: [{ id: "f", k: "pb", price: 13.99 }] }
  ] }, {}, null, "2026-12-21").data.titles;
  assert.deepEqual(r[0].fixed_price, { state: "outside", why: "magazine" });
  assert.deepEqual(r[1].fixed_price, { state: "inside", until: "2027-06-30", free_from: "2027-07-01", floor_pct: 90, month_missing: true });
  assert.equal(r[1].formats[0].lowest_public_price, "12.60");
});

const NOW = 1790000000000;
function data() {
  const d = C.put(C.empty(), "titles", { id: "t1", t: "Ψίθυρος", st: "out", rel: "2026-03-10", fmts: [{ id: "f1", k: "pb", price: 15 }] }, NOW - 1000);
  return JSON.parse(JSON.stringify(d));
}
function change(d, set) {
  const ch = E.normArgs(Object.assign({ ref: "r1", action: "update" }, set));
  if (!ch.ok) return ch;
  const p = E.plan("publish", d, { title: "t1" }, ch, NOW);
  if (!p.ok) return p;
  return E.apply("publish", d, { title: "t1" }, ch, NOW, p.before);
}
const title = (d) => C.find(C.normalize(d), "titles", "t1");

test("change_item: release_month YYYY-MM or YYYY, fixed_price applies / magazine / free", () => {
  let d = data();
  const step = (set) => { const r = change(d, set); assert.equal(r.ok, true, r.err); d = r.data; };
  step({ release_month: "2026" });
  assert.equal(title(d).rel, "2026-01-01");
  assert.equal(title(d).relp, "y");
  step({ release_month: "2026-02" });
  assert.equal(title(d).rel, "2026-02-01");
  assert.equal(title(d).relp, undefined);
  step({ release_month: "2026" });
  step({ date: "2026-02-14" });
  assert.equal(title(d).relp, undefined, "a whole date clears year only");
  step({ fixed_price: "magazine" });
  assert.equal(title(d).fpx, "issn");
  step({ fixed_price: "applies" });
  assert.equal(title(d).fpx, undefined);
  assert.equal(change(d, { release_month: "02/2026" }).ok, false);
  assert.equal(change(d, { fixed_price: "maybe" }).ok, false);
  assert.equal(change(d, { release_month: "2026-02", date: "2026-02-01" }).ok, false);
});

// ---------- W2: Calendar feed and Today ----------
const F = require("../publish/feed.js");
const TD = require("../publish/today.js");
const A = require("../today/agg.js");

test("Calendar feed: the day the fixed price ends, EN and EL; none for free, outside or out-of-print titles", () => {
  const raw = { ver: 1, titles: [
    { id: "a1", m: 1, t: "Η συμφωνία του αίματος", st: "out", rel: "2025-07-01" },
    { id: "a2", m: 1, t: "Μ", st: "out", rel: "2025-07-01", fpx: "issn" },
    { id: "a3", m: 1, t: "Ο", st: "oop", rel: "2025-07-01" },
    { id: "a4", m: 1, t: "Ι", st: "prod", rel: "2026-01-01", relp: "y" }
  ] };
  const days = F.byDay(raw);
  assert.deepEqual(days["2027-01-01"].filter((r) => r.k === "fp").map((r) => r.title), ["a1"]);
  assert.deepEqual(days["2027-07-01"].map((r) => r.title), ["a4"]);
  const r = days["2027-01-01"].filter((x) => x.k === "fp")[0];
  assert.equal(F.label(r, "en"), "Free discount from today: Η συμφωνία του αίματος");
  assert.equal(F.label(r, "el"), "Ελεύθερη έκπτωση από σήμερα: Η συμφωνία του αίματος");
});

test("Today: an event on the day, and a line 30 days ahead past the horizon", () => {
  const store = { "oros-publish-data": { ver: 1, titles: [
    { id: "a1", m: 1, t: "Η συμφωνία", st: "out", rel: "2025-07-01" },
    { id: "a2", m: 1, t: "Τίτο", st: "out", rel: "2025-08-01" },
    { id: "a3", m: 1, t: "Μακριά", st: "out", rel: "2026-12-01" }
  ] } };
  const ctx = (today) => ({ today, horizon: A.HORIZON, now: Date.parse(today + "T09:00:00Z"), lang: "el",
    readJSON: (k) => (k in store ? JSON.parse(JSON.stringify(store[k])) : null), readRaw: (k) => (k in store ? JSON.stringify(store[k]) : null),
    addDays: A.addDays, diff: A.diff });
  const on = TD.collect(ctx("2026-12-30")).filter((x) => /^fp/.test(x.id));
  assert.deepEqual(on.filter((x) => x.id === "fp-a1").map((x) => [x.due, x.kind]), [["2027-01-01", "event"]]);
  assert.equal(on.some((x) => x.id === "fpsoon-a1"), false, "inside the horizon: the event only");
  assert.equal(on.some((x) => x.id === "fpsoon-a2"), false, "33 days ahead: not yet");
  const later = TD.collect(ctx("2027-01-05")).filter((x) => /^fp/.test(x.id));
  assert.deepEqual(later.filter((x) => x.id === "fpsoon-a2").map((x) => [x.kind, x.title]), [["info", "Ελεύθερη τιμή σε 27 μέρες (01/02/2027): Τίτο"]]);
  assert.equal(on.some((x) => /a3/.test(x.id)), false);
  // past the day: nothing
  assert.equal(TD.collect(ctx("2027-01-02")).some((x) => x.id === "fp-a1"), false);
});

// ---------- W3: Stock's till and price lists ----------
const P = require("../stock/pos-core.js");

test("Stock: lines and price lists under 90% of a book inside the window, by ISBN in barcode or SKU", () => {
  const idx = {};
  C.fpList(C.normalize({ titles: [{ id: "a1", m: 1, t: "Άμμος", st: "out", rel: "2026-06-01", fmts: [{ id: "f1", k: "pb", isbn: "9786185321000", price: 15 }] }] }), "2026-12-21")
    .forEach((r) => { idx[r.isbn] = { t: r.t, floor: r.floor, until: r.until }; });
  const data = { items: [
    { id: "i1", name: "Άμμος", bc: "9786185321000", price: 1415, vat: 6 },       // 15.00 with VAT 6%
    { id: "i2", name: "Άλλο", sku: "978-618-5321-01-7", price: 900, vat: 6 },     // not in Publishing
    { id: "i3", name: "Μπλουζάκι", bc: "5201234567890", price: 1000, vat: 24 }
  ], pls: [{ id: "pres", name: "Παρουσίαση", pct: -40, p: {} }, { id: "ten", name: "−10%", pct: -10, p: {} }] };
  assert.equal(P.fpKey(data.items[1]), "9786185321017");
  assert.equal(P.fpKey(data.items[2]), "");
  // −20%: 12.00 gross < 13.50
  const under = P.fpUnder(data, [{ i: "i1", q: 1000, p: 1132, vat: 6 }, { i: "i3", q: 1000, p: 500, vat: 24 }, { i: P.OTHER, q: 1000, p: 1, vat: 6 }], idx);
  assert.deepEqual(under, [{ i: "i1", n: "Άμμος", g: 1200, f: 1350, until: "2027-11-30" }]);
  // exactly −10% is allowed
  assert.deepEqual(P.fpUnder(data, [{ i: "i1", q: 1000, p: 1274, vat: 6 }], idx), []);
  assert.deepEqual(P.fpPlUnder(data, "pres", idx).map((x) => x.i), ["i1"]);
  assert.deepEqual(P.fpPlUnder(data, "ten", idx), []);
  assert.deepEqual(P.fpUnder(data, [{ i: "i1", q: 1000, p: 1, vat: 6 }], {}), [], "no Publishing data, no warning");
});

// ---------- W3: Shop reads the shop's products by SKU = ISBN (read only) ----------
const S = require("../shop/core.js");

test("Shop: asks only GET /products by ISBN, allowed by Links, and lists products under the floor", () => {
  const L = require("../links/core.js");
  const rows = C.fpList(C.normalize({ titles: [
    { id: "a1", m: 1, t: "Άμμος", st: "out", rel: "2026-06-01", fmts: [{ id: "f1", k: "pb", isbn: "978-618-5321-00-0", price: 15 }, { id: "f2", k: "eb", isbn: "", price: 8 }] },
    { id: "a2", m: 1, t: "Νερό", st: "out", rel: "2026-10-01", fmts: [{ id: "f1", k: "pb", isbn: "9786185321017", price: 20 }] },
    { id: "a3", m: 1, t: "Παλιό", st: "out", rel: "2020-01-01", fmts: [{ id: "f1", k: "pb", isbn: "9789600000000", price: 10 }] }
  ] }), "2026-12-21");
  const idx = S.fpIndex(rows);
  assert.deepEqual(Object.keys(idx).sort(), ["9786185321000", "9786185321017"]);
  const calls = S.fpReqs(idx);
  assert.equal(calls.length, 1);
  calls[0].forEach((r) => {
    assert.equal(r.m, "GET");
    assert.match(r.path, /^\/products\?sku=[0-9-]+&per_page=5$/);
    assert.equal(L.checkReq("woo", r), "", r.path);
  });
  // at most FP_MAX asks, 10 per call
  const many = {};
  for (let i = 0; i < 50; i++) many["97861853" + String(i).padStart(5, "0")] = { isbn: "", floor: 1, t: "x", until: "2027-01-31" };
  const mc = S.fpReqs(many);
  assert.equal(mc.reduce((n, c) => n + c.length, 0), S.FP_MAX);
  assert.ok(mc.every((c) => c.length <= 10));
  // answers: one under (12.00 < 13.50), one at the floor (18.00 = 90% of 20), a draft, a failure, an unknown SKU
  const res = [
    { status: 200, data: [{ id: 7, name: "Άμμος &amp; θάλασσα", sku: "978-618-5321-00-0", price: "12.00", on_sale: true, status: "publish" }] },
    { status: 200, data: [{ id: 8, name: "Νερό", sku: "9786185321017", price: "18.00", status: "publish" }, { id: 9, name: "Νερό draft", sku: "9786185321017", price: "1", status: "draft" }] },
    { status: 500, data: null },
    { status: 200, data: [{ id: 10, name: "Άλλο", sku: "9789600000000", price: "1" }] }
  ];
  const code = (a) => (a.status >= 400 ? "server" : "");
  assert.deepEqual(S.fpShop(idx, res, code), [{ id: 7, n: "Άμμος & θάλασσα", t: "Άμμος", p: 1200, f: 1350, until: "2027-11-30", sale: true }]);
  assert.deepEqual(S.fpShop({}, res, code), [], "no Publishing data, no warning");
});

// ---------- W4: Quote and Billing lines ----------
test("Quote/Billing: lines under 90% after line and document discount, by ISBN code or title name", () => {
  const rows = C.fpList(C.normalize({ titles: [
    { id: "a1", m: 1, t: "Άμμος", st: "out", rel: "2026-06-01", fmts: [{ id: "f1", k: "pb", isbn: "9786185321000", price: 15 }, { id: "f2", k: "eb", isbn: "", price: 8 }] },
    { id: "a3", m: 1, t: "Παλιό", st: "out", rel: "2020-01-01", fmts: [{ id: "f1", k: "pb", isbn: "9789600000000", price: 10 }] }
  ] }), "2026-12-21");
  // 15.00 public with 6% VAT → net 14.15; −20% line → 12.00 gross
  const lines = [
    { code: "978-618-5321-00-0", name: "x", unit: 14.15, disc: 20, vat: 6 },   // ISBN code: under (12.00 < 13.50)
    { code: "", name: "ΑΜΜΟΣ", unit: 7.55, disc: 0, vat: 6 },                  // by name: 8.00 ≥ lowest floor 7.20 → fine
    { code: "", name: "άμμος", unit: 6, disc: 0, vat: 6 },                     // by name: 6.36 < 7.20 → under
    { code: "9789600000000", name: "Παλιό", unit: 1, disc: 0, vat: 6 },        // outside the window
    { code: "9786185321000", name: "", unit: 0, disc: 0, vat: 6 },             // a free copy is not a sale
    { code: "9786185321000", name: "", unit: 14.15, disc: 10, vat: 6 }         // exactly −10%: allowed
  ];
  assert.deepEqual(C.fpDocLines(rows, lines, 0), [
    { i: 0, n: "Άμμος", g: 1200, f: 1350, until: "2027-11-30" },
    { i: 2, n: "Άμμος", g: 636, f: 720, until: "2027-11-30" }
  ]);
  // the document discount counts too: −10% line and −5% on the document
  assert.deepEqual(C.fpDocLines(rows, [lines[5]], 5).map((x) => x.g), [1282]);
  assert.deepEqual(C.fpDocLines([], lines, 0), []);
  assert.deepEqual(C.FP_BUYERS, ["shop", "author", "body"]);
});

test("Billing keeps the allowed buyer on a document", () => {
  const IC = require("../invoices/core.js");
  const d = IC.normDoc({ id: "doc1", m: 1, kind: "inv", st: "draft", date: "2026-12-21", fpb: "shop",
    lines: [{ code: "9786185321000", d: "Άμμος", q: 1, unit: "", p: 1132, disc: 0, vat: 6 }] });
  assert.equal(d.fpb, "shop");
});
