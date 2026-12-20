// Pure logic of Budget: amount parsing, dates and recurring
// occurrences, the slice merge (sync slice "budget"), the ready
// categories, totals, limits, due recurring entries and the CSV.
// Run: node --test tests/
//
// The app is a browser IIFE with no exports, so the constants and
// sections 2–5 are cut out of the source and evaluated on their own.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "budget/budget.js"), "utf8");
function block(from, to) {
  const i = src.indexOf(from), j = src.indexOf(to, i);
  if (i < 0 || j < 0) throw new Error("missing block " + from);
  return src.slice(i, j);
}
const B = new Function(
  block("  var STORAGE_KEY", "  // ---------- 1.") +
  block("  function cmpStr(", "  function newId(") +
  block("  // ---------- 2. Money", "  // ---------- 6. Storage") +
  "\nreturn { MAX_CENTS, parseAmount, centsToInput, centsPlain, parseYmd, daysIn, addDays, mkAdd, weekday," +
  " occurrences, recTxId, SEEDS, SEED_NAMES, normTx, normCat, normRec, mergeBudget, emptyData, categoryList," +
  " totals, monthSeries, limitState, dueRecurring, csvCell, buildCsv, normPrefill, normAcc, normXfer, normAdj, accBalances, parseSigned };")();

const canon = (x) => JSON.stringify(x);
function tx(id, m, extra) { return Object.assign({ id, m, d: "2026-10-08", a: 1250, k: "o", c: "o-groc", n: "" }, extra || {}); }
function D(parts) { return Object.assign(B.emptyData(), parts || {}); }

// ---------- amounts ----------
test("amounts: Greek and English ways of writing them, in cents", () => {
  const ok = { "12": 1200, "12,5": 1250, "12,50": 1250, "12.50": 1250, "0,99": 99, ".5": 50, "1.234,56": 123456,
    "1,234.56": 123456, "1.250": 125000, "1,250": 125000, "1 234,5": 123450, "1.234.567": 123456700,
    "€ 12,00": 1200, "+7": 700, "12.": 1200 };
  Object.keys(ok).forEach((s) => assert.equal(B.parseAmount(s), ok[s], s));
  ["", "0", "0,00", "-5", "abc", "1,2,3", "12,345,6", "1.2345", "1.23.4", "1..2", "1,2.3,4", null, 5]
    .forEach((s) => assert.equal(B.parseAmount(s), null, String(s)));
  assert.equal(B.parseAmount("1000000000"), B.MAX_CENTS);
  assert.equal(B.parseAmount("1000000000,01"), null);
});

test("amounts: back to input text and CSV text", () => {
  assert.equal(B.centsToInput(1250, "el"), "12,50");
  assert.equal(B.centsToInput(1250, "en"), "12.50");
  assert.equal(B.centsToInput(1200, "el"), "12");
  assert.equal(B.centsToInput(5, "en"), "0.05");
  [1, 99, 1250, 123456].forEach((c) => {
    assert.equal(B.parseAmount(B.centsToInput(c, "el")), c);
    assert.equal(B.parseAmount(B.centsToInput(c, "en")), c);
  });
  assert.equal(B.centsPlain(-1250, ","), "-12,50");
  assert.equal(B.centsPlain(7, "."), "0.07");
});

// ---------- dates + recurring ----------
test("dates: validity, month arithmetic", () => {
  assert.deepEqual(B.parseYmd("2028-02-29"), { y: 2028, m: 2, d: 29 });
  assert.equal(B.parseYmd("2027-02-29"), null);
  assert.equal(B.parseYmd("2026-13-01"), null);
  assert.equal(B.parseYmd("26-1-1"), null);
  assert.equal(B.daysIn(2026, 2), 28);
  assert.equal(B.addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(B.mkAdd("2026-01", -1), "2025-12");
  assert.equal(B.mkAdd("2026-11", 14), "2028-01");
  assert.equal(B.weekday("2026-10-08"), 4);   // Thursday
});

test("recurring: monthly keeps the day, clamped to short months", () => {
  const r = { f: "m", s: "2026-01-31", e: "" };
  assert.deepEqual(B.occurrences(r, "2026-01-01", "2026-05-31"),
    ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30", "2026-05-31"]);
  assert.deepEqual(B.occurrences({ f: "m", s: "2026-03-05", e: "2026-05-04" }, "2000-01-01", "2030-01-01"),
    ["2026-03-05", "2026-04-05"]);
  assert.deepEqual(B.occurrences(r, "2026-03-01", "2026-03-30"), []);
});

test("recurring: weekly and yearly (29 February)", () => {
  assert.deepEqual(B.occurrences({ f: "w", s: "2026-10-01", e: "" }, "2026-10-05", "2026-10-31"),
    ["2026-10-08", "2026-10-15", "2026-10-22", "2026-10-29"]);
  assert.deepEqual(B.occurrences({ f: "y", s: "2024-02-29", e: "" }, "2024-01-01", "2028-12-31"),
    ["2024-02-29", "2025-02-28", "2026-02-28", "2027-02-28", "2028-02-29"]);
  assert.deepEqual(B.occurrences({ f: "w", s: "2030-01-01", e: "" }, "2026-01-01", "2026-12-31"), []);
  assert.equal(B.recTxId("abc123", "2026-10-08"), "rabc123-20261008");
});

test("recurring: due entries are created once, never twice, never after a delete", () => {
  const rec = { id: "rent1", m: 5, k: "o", a: 50000, c: "o-home", n: "Rent", f: "m", s: "2026-08-01", e: "" };
  const d = B.mergeBudget(D({ rec: [rec] }), D());
  const made = B.dueRecurring(d, "2026-10-08");
  assert.deepEqual(made.map((x) => x.d), ["2026-08-01", "2026-09-01", "2026-10-01"]);
  made.forEach((x) => {
    assert.equal(x.id, B.recTxId("rent1", x.d));
    assert.equal(x.m, Date.parse(x.d + "T00:00:00Z"));
    assert.ok(B.normTx(x), "valid entry");
  });
  // Two devices make the same entries: identical, so the merge is a no-op.
  const A = B.mergeBudget(Object.assign({}, d, { tx: made }), D());
  const C = B.mergeBudget(Object.assign({}, d, { tx: B.dueRecurring(d, "2026-10-08") }), D());
  assert.equal(canon(B.mergeBudget(A, C)), canon(A));
  assert.deepEqual(B.dueRecurring(A, "2026-10-08"), []);
  // A deleted occurrence stays deleted, here and after a merge with a device that made it.
  const id = made[1].id;
  const del = B.mergeBudget(Object.assign({}, A, { tx: A.tx.filter((x) => x.id !== id), tombs: { ["tx:" + id]: Date.now() } }), D());
  assert.deepEqual(B.dueRecurring(del, "2026-10-08"), []);
  assert.ok(!B.mergeBudget(del, C).tx.some((x) => x.id === id));
  // A deleted recurring entry adds nothing more; old entries stay.
  const gone = B.mergeBudget(Object.assign({}, A, { rec: [], tombs: { "rec:rent1": Date.now() } }), D());
  assert.deepEqual(B.dueRecurring(gone, "2027-03-01"), []);
  assert.equal(gone.tx.length, 3);
});

test("recurring: back-fill is capped at two years", () => {
  const d = B.mergeBudget(D({ rec: [{ id: "old", m: 1, k: "i", a: 100, c: "", n: "", f: "w", s: "1990-01-01", e: "" }] }), D());
  const made = B.dueRecurring(d, "2026-10-08");
  assert.ok(made.length >= 104 && made.length <= 106, String(made.length));
  assert.ok(made[0].d >= "2024-10-08");
});

// ---------- normalize + merge ----------
test("normalize: bad entries drop out, text is cleaned", () => {
  assert.equal(B.normTx(tx("a1", 1, { a: 0 })), null);
  assert.equal(B.normTx(tx("a1", 1, { a: 12.5 })), null);
  assert.equal(B.normTx(tx("a1", 1, { k: "x" })), null);
  assert.equal(B.normTx(tx("a1", 1, { d: "2026-02-30" })), null);
  assert.equal(B.normTx(tx("A B", 1)), null);
  assert.equal(B.normTx(tx("a1", -1)), null);
  const x = B.normTx(tx("a1", 1, { n: "  hi\n\tthere  " + "x".repeat(200), c: "<b>", Extra: 1, obj: {} }));
  assert.equal(x.n.slice(0, 8), "hi there");
  assert.equal(x.n.length, 140);
  assert.equal(x.c, "");
  assert.deepEqual(Object.keys(x), ["id", "m", "d", "a", "k", "c", "n"]);
  assert.equal(B.normCat({ id: "o-groc", m: 1, k: "i", name: "", col: 0 }), null);   // a ready category keeps its kind
  assert.equal(B.normCat({ id: "u1", m: 1, k: "o", name: " ", col: 0 }), null);       // own needs a name
  assert.equal(B.normCat({ id: "u1", m: 1, k: "o", name: "Pets", col: 99 }).col, 8);
  assert.equal(B.normRec({ id: "r1", m: 1, k: "o", a: 5, c: "", n: "", f: "m", s: "2026-05-05", e: "2026-01-01" }).e, "");
});

function randomData(rnd) {
  const ids = ["a1", "a2", "a3", "b1", "rx-20261001"];
  const d = D();
  ids.forEach((id) => {
    if (rnd() < 0.6) d.tx.push(tx(id, Math.floor(rnd() * 5), { a: 1 + Math.floor(rnd() * 3), n: rnd() < 0.5 ? "x" : "" }));
    if (rnd() < 0.25) d.tombs["tx:" + id] = Math.floor(rnd() * 5);
  });
  ["o-groc", "u1"].forEach((id) => {
    if (rnd() < 0.5) d.cats.push({ id, m: Math.floor(rnd() * 5), k: "o", name: rnd() < 0.5 ? "N" : "M", col: Math.floor(rnd() * 9) });
    if (rnd() < 0.25) d.tombs["cat:" + id] = Math.floor(rnd() * 5);
  });
  if (rnd() < 0.5) d.bud.push({ id: "all", m: Math.floor(rnd() * 5), a: Math.floor(rnd() * 3) * 100 });
  if (rnd() < 0.5) d.rec.push({ id: "r1", m: Math.floor(rnd() * 5), k: "o", a: 9, c: "", n: "", f: "m", s: "2026-01-0" + (1 + Math.floor(rnd() * 3)), e: "" });
  if (rnd() < 0.2) d.tombs["rec:r1"] = Math.floor(rnd() * 5);
  d.set = { m: Math.floor(rnd() * 5), cur: rnd() < 0.5 ? "EUR" : "USD" };
  // shuffled order, so canonical sorting is exercised
  d.tx.sort(() => rnd() - 0.5);
  return d;
}
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

test("merge laws: idempotent, commutative, associative, canonical (fuzz 5,000)", () => {
  const rnd = rng(42);
  for (let i = 0; i < 5000; i++) {
    const a = randomData(rnd), b = randomData(rnd), c = randomData(rnd);
    const ab = B.mergeBudget(a, b);
    assert.equal(canon(B.mergeBudget(ab, ab)), canon(ab), "idempotent");
    assert.equal(canon(B.mergeBudget(b, a)), canon(ab), "commutative");
    assert.equal(canon(B.mergeBudget(B.mergeBudget(a, b), c)), canon(B.mergeBudget(a, B.mergeBudget(b, c))), "associative");
    const g = B.mergeBudget(a, a);
    assert.equal(canon(JSON.parse(canon(g))), canon(B.mergeBudget(g, g)), "get() is canonical (R26)");
    for (let k = 1; k < ab.tx.length; k++) assert.ok(ab.tx[k - 1].id < ab.tx[k].id, "sorted by id");
  }
});

test("merge: newer edit wins, equal stamps break the same way, delete wins ties", () => {
  const a = D({ tx: [tx("a1", 10, { a: 100 })] }), b = D({ tx: [tx("a1", 20, { a: 200 })] });
  assert.equal(B.mergeBudget(a, b).tx[0].a, 200);
  const c = D({ tx: [tx("a1", 10, { a: 300 })] });
  assert.equal(canon(B.mergeBudget(a, c)), canon(B.mergeBudget(c, a)));
  const del = D({ tombs: { "tx:a1": 20 } });
  assert.equal(B.mergeBudget(b, del).tx.length, 0, "tie: delete wins");
  assert.equal(B.mergeBudget(D({ tx: [tx("a1", 21)] }), del).tx.length, 1, "newer edit resurrects (R17)");
  assert.deepEqual(B.mergeBudget(b, del).tombs, { "tx:a1": 20 });
  assert.deepEqual(B.mergeBudget(D({ tombs: { "bad key": 1, "tx:a1": -3 } }), D()).tombs, {});
  // limits: no tombstones, 0 = no limit travels as a value
  const l1 = D({ bud: [{ id: "all", m: 5, a: 30000 }] }), l2 = D({ bud: [{ id: "all", m: 6, a: 0 }] });
  assert.equal(B.mergeBudget(l1, l2).bud[0].a, 0);
  // settings: later wins
  assert.equal(B.mergeBudget(D({ set: { m: 3, cur: "USD" } }), D({ set: { m: 2, cur: "GBP" } })).set.cur, "USD");
  assert.equal(B.mergeBudget(D({ set: { m: 3, cur: "XXX" } }), D()).set.cur, "EUR");
});

// ---------- categories ----------
test("ready categories: language-free ids, both languages named, nothing stored", () => {
  const ids = B.SEEDS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  ids.forEach((id) => {
    assert.match(id, /^[oi]-[a-z]+$/);
    assert.ok(B.SEED_NAMES.en[id] && B.SEED_NAMES.el[id], id);
  });
  const fresh = B.mergeBudget(D(), D());
  assert.deepEqual(fresh.cats, [], "a fresh device stores no category");
  const en = B.categoryList(fresh, B.SEED_NAMES.en), el = B.categoryList(fresh, B.SEED_NAMES.el);
  assert.equal(en.length, B.SEEDS.length);
  assert.equal(el.find((c) => c.id === "o-groc").name, "Σούπερ μάρκετ");
  // EN + EL fresh devices: identical slices
  assert.equal(canon(B.mergeBudget(D(), D())), canon(fresh));
});

test("categories: rename, colour, delete, own ones by name", () => {
  const d = B.mergeBudget(D({
    cats: [{ id: "o-eat", m: 2, k: "o", name: "Taverna", col: 5 }, { id: "uz", m: 1, k: "o", name: "Zoo", col: 1 },
           { id: "ua", m: 1, k: "i", name: "Allowance", col: 2 }],
    tombs: { "cat:o-cloth": 9 }
  }), D());
  const list = B.categoryList(d, B.SEED_NAMES.en);
  const eat = list.find((c) => c.id === "o-eat");
  assert.equal(eat.name, "Taverna");
  assert.equal(eat.col, 5);
  assert.ok(!list.some((c) => c.id === "o-cloth"), "deleted ready category stays gone");
  assert.deepEqual(list.slice(-2).map((c) => c.name), ["Allowance", "Zoo"]);
  const back = B.mergeBudget(d, D({ cats: [{ id: "o-cloth", m: 10, k: "o", name: "", col: 7 }] }));
  assert.ok(B.categoryList(back, B.SEED_NAMES.en).some((c) => c.id === "o-cloth"), "undo beats the tombstone");
});

// ---------- totals, series, limits ----------
test("totals per month, year and all; running balance over months", () => {
  const txs = [
    tx("a", 1, { d: "2026-09-30", a: 1000, k: "i", c: "i-salary" }),
    tx("b", 1, { d: "2026-10-01", a: 250, c: "o-groc" }),
    tx("c", 1, { d: "2026-10-31", a: 150, c: "o-groc" }),
    tx("d", 1, { d: "2026-10-15", a: 2000, k: "i", c: "i-salary" }),
    tx("e", 1, { d: "2025-12-31", a: 70, c: "" })
  ];
  const oct = B.totals(txs, "2026-10");
  assert.equal(oct.inc, 2000);
  assert.equal(oct.out, 400);
  assert.equal(oct.byCat["o:o-groc"], 400);
  assert.equal(B.totals(txs, "2026").n, 4);
  assert.equal(B.totals(txs, "").out, 470);
  assert.equal(B.totals(txs, "").byCat["o:"], 70);
  const s = B.monthSeries(txs, ["2026-09", "2026-10", "2026-11"]);
  assert.deepEqual(s.map((r) => r.bal), [930, 2530, 2530]);
  assert.deepEqual(s.map((r) => [r.inc, r.out]), [[1000, 0], [2000, 400], [0, 0]]);
});

test("limit states", () => {
  assert.equal(B.limitState(100, 0), "none");
  assert.equal(B.limitState(79, 100), "ok");
  assert.equal(B.limitState(80, 100), "warn");
  assert.equal(B.limitState(100, 100), "warn");
  assert.equal(B.limitState(101, 100), "over");
});

// ---------- CSV ----------
test("CSV: Greek Excel and standard formats, quoting, no formula injection", () => {
  const rows = [
    { d: "2026-10-01", k: "o", cat: "Σούπερ μάρκετ", a: 1250, n: '=HYPERLINK("x")' },
    { d: "2026-10-02", k: "i", cat: "Salary; main", a: 200000, n: "line\nbreak" }
  ];
  const head = ["Date", "Type", "Category", "Amount", "Currency", "Note"];
  const kn = (k) => (k === "i" ? "Income" : "Expense");
  const xl = B.buildCsv(rows, "excel", "EUR", head, kn);
  assert.ok(xl.startsWith("﻿Date;Type;"));
  const lines = xl.slice(1).split("\r\n");
  assert.equal(lines[1], "2026-10-01;Expense;Σούπερ μάρκετ;-12,50;EUR;\"'=HYPERLINK(\"\"x\"\")\"");
  assert.equal(lines[2], '2026-10-02;Income;"Salary; main";2000,00;EUR;"line\nbreak"');
  const std = B.buildCsv(rows, "std", "EUR", head, kn);
  assert.ok(std.includes("2026-10-01,Expense,Σούπερ μάρκετ,-12.50,EUR,"));
  assert.ok(std.includes("Salary; main,2000.00"));
  ["=1", "+1", "-1", "@a", "\tx"].forEach((s) => assert.equal(B.csvCell(s, ",")[0] === "'" || B.csvCell(s, ",")[1] === "'", true, s));
  assert.equal(B.csvCell("plain", ","), "plain");
});

// ---------- "Send to Budget" prefill (BR-B1) ----------
test("send to Budget: a prefill is strict on kind, amount and date", () => {
  assert.deepEqual(B.normPrefill({ k: "o", a: 4590, d: "2026-10-09", n: "  Service:\n oil ", c: "o-trans", src: "garage" }),
    { k: "o", a: 4590, d: "2026-10-09", n: "Service: oil", c: "o-trans", src: "garage" });
  assert.deepEqual(B.normPrefill({ k: "i", a: 1 }), { k: "i", a: 1, d: "", n: "", c: "", src: "" });
  [null, "x", 5, {}, { k: "x", a: 100 }, { k: "o" }, { k: "o", a: 0 }, { k: "o", a: -5 }, { k: "o", a: 12.5 },
   { k: "o", a: "100" }, { k: "o", a: B.MAX_CENTS + 1 }, { k: "o", a: 100, d: "2026-02-30" },
   { k: "o", a: 100, d: "9/10/2026" }, { k: "o", a: 100, d: 20261009 }]
    .forEach((p) => assert.equal(B.normPrefill(p), null, JSON.stringify(p)));
  assert.equal(B.normPrefill({ k: "o", a: B.MAX_CENTS }).a, B.MAX_CENTS);
});

test("send to Budget: optional parts are cleaned, never trusted", () => {
  const q = B.normPrefill({ k: "o", a: 100, n: "x".repeat(300), c: "<b>", src: "Garage!" });
  assert.equal(q.n.length, 140);
  assert.equal(q.c, "");
  assert.equal(q.src, "");
  assert.equal(B.normPrefill({ k: "o", a: 100, n: 7, c: 7, src: 7 }).n, "");
  assert.equal(B.normPrefill({ k: "o", a: 100, src: "a".repeat(21) }).src, "");
  assert.equal(B.normPrefill({ k: "o", a: 100, d: null }).d, "");
});

// ---------- forward compatibility (fields of a newer version) ----------
test("newer fields on items and settings survive a merge on this version", () => {
  const a = D({ tx: [tx("t1", 5, { ac: "cash", zz9: true, q: 2.5 })],
    rec: [{ id: "r1", m: 3, k: "o", a: 100, c: "", n: "", f: "m", s: "2026-01-01", e: "", ac: "card" }],
    set: { m: 4, cur: "EUR", dec: 2 } });
  const m = B.mergeBudget(a, B.emptyData());
  assert.equal(m.tx[0].ac, "cash");
  assert.equal(m.tx[0].zz9, true);
  assert.equal(m.tx[0].q, 2.5);
  assert.equal(m.rec[0].ac, "card");
  assert.equal(m.set.dec, 2);
  // known fields are never replaced, junk never travels
  const j = B.mergeBudget(D({ tx: [tx("t2", 5, { Bad: 1, obj: { x: 1 }, arr: [1], long: "x".repeat(501), nan: NaN, "a-b": 1 })] }), B.emptyData());
  assert.deepEqual(Object.keys(j.tx[0]), ["id", "m", "d", "a", "k", "c", "n"]);
  const many = {}; for (let i = 0; i < 30; i++) many["k" + String(i).padStart(2, "0")] = i;
  assert.equal(Object.keys(B.mergeBudget(D({ tx: [tx("t3", 5, many)] }), B.emptyData()).tx[0]).length, 7 + 16);
});

test("collections of a newer version merge LWW with their own tombstones", () => {
  const a = D({ wish: [{ id: "cash", m: 5, n: "Cash" }, { id: "card", m: 5, n: "Card" }], tombs: { "wish:card": 6 } });
  const b = D({ wish: [{ id: "cash", m: 7, n: "Wallet" }], plan: [{ id: "x1", m: 1, a: 100, f: "cash", t: "card" }] });
  const ab = B.mergeBudget(a, b), ba = B.mergeBudget(b, a);
  assert.equal(canon(ab), canon(ba));
  assert.equal(canon(B.mergeBudget(ab, ab)), canon(ab));
  assert.deepEqual(ab.wish, [{ id: "cash", m: 7, n: "Wallet" }]);
  assert.equal(ab.plan.length, 1);
  assert.equal(ab.tombs["wish:card"], 6);
  // key order is canonical whatever the order of the inputs
  assert.deepEqual(Object.keys(ab), ["ver", "tx", "cats", "bud", "rec", "acc", "xfer", "asg", "goal", "prof", "rule", "bnk", "bgt", "loan", "lpay", "adj", "area", "mcl", "pln", "plan", "wish", "set", "tombs"]);
  // not a collection: bad name, not an array, bad items
  const n = B.mergeBudget(D({ BAD: [{ id: "x", m: 1 }], toolongname: [{ id: "x", m: 1 }], obj: { a: 1 }, zz: [null, { id: "UP", m: 1 }, { id: "ok", m: -1 }] }), B.emptyData());
  assert.equal("BAD" in n || "toolongname" in n || "obj" in n, false);
  assert.deepEqual(n.zz, []);
});

// ---------- accounts and transfers (phase 2) ----------
test("accounts: shape, starting balance may be negative", () => {
  assert.deepEqual(B.normAcc({ id: "a1", m: 1, n: "  Cash ", o: -1250, col: 3 }), { id: "a1", m: 1, n: "Cash", o: -1250, col: 3 });
  assert.deepEqual(B.normAcc({ id: "a1", m: 1, n: "Card", o: 1.5, col: 99 }), { id: "a1", m: 1, n: "Card", o: 0, col: 8 });
  [null, { id: "a1", m: 1, n: "" }, { id: "A", m: 1, n: "x" }, { id: "a1", m: -1, n: "x" }]
    .forEach((x) => assert.equal(B.normAcc(x), null));
});

test("transfers: two different accounts, a positive amount, a real date", () => {
  const x = { id: "x1", m: 1, d: "2026-10-09", a: 500, f: "a1", t: "a2", n: " rent " };
  assert.deepEqual(B.normXfer(x), Object.assign({}, x, { n: "rent" }));
  [{ f: "a1", t: "a1" }, { a: 0 }, { d: "2026-13-01" }, { f: "" }, { t: 5 }]
    .forEach((bad) => assert.equal(B.normXfer(Object.assign({}, x, bad)), null, JSON.stringify(bad)));
});

test("entries and recurring entries keep a valid account only", () => {
  assert.equal(B.normTx(tx("t1", 1, { ac: "a1" })).ac, "a1");
  assert.equal("ac" in B.normTx(tx("t1", 1, { ac: "BAD!" })), false);
  assert.equal("ac" in B.normTx(tx("t1", 1)), false);
  const r = { id: "r1", m: 1, k: "o", a: 100, c: "", n: "", f: "m", s: "2026-10-01", e: "", ac: "a2" };
  assert.equal(B.normRec(r).ac, "a2");
  const made = B.dueRecurring(D({ rec: [B.normRec(r)] }), "2026-10-09");
  assert.equal(made.length, 1);
  assert.equal(made[0].ac, "a2");
  // no account → the recurring entry makes entries without one
  const r2 = Object.assign({}, r); delete r2.ac;
  assert.equal("ac" in B.dueRecurring(D({ rec: [B.normRec(r2)] }), "2026-10-09")[0], false);
});

test("account balances: start + income − expenses ± transfers, up to a day", () => {
  const d = B.mergeBudget(D({
    acc: [{ id: "cash", m: 1, n: "Cash", o: 1000, col: 0 }, { id: "bank", m: 1, n: "Bank", o: -200, col: 1 }],
    tx: [tx("t1", 1, { d: "2026-10-01", a: 300, k: "o", ac: "cash" }), tx("t2", 1, { d: "2026-10-02", a: 5000, k: "i", ac: "bank" }),
         tx("t3", 1, { d: "2026-10-20", a: 100, k: "o", ac: "cash" }), tx("t4", 1, { d: "2026-10-03", a: 999, ac: "gone" }),
         tx("t5", 1, { d: "2026-10-03", a: 77 })],
    xfer: [{ id: "x1", m: 1, d: "2026-10-05", a: 400, f: "bank", t: "cash", n: "" }]
  }), B.emptyData());
  assert.deepEqual(B.accBalances(d, "2026-10-09"), { cash: 1000 - 300 + 400, bank: -200 + 5000 - 400 });
  assert.deepEqual(B.accBalances(d, "2026-10-01"), { cash: 700, bank: -200 });
  assert.deepEqual(B.accBalances(B.emptyData(), "2026-10-09"), {});
});

test("AC-2: a balance correction moves only its account's balance, from its day, and is in no total", () => {
  const d = B.mergeBudget(D({
    acc: [{ id: "cash", m: 1, n: "Cash", o: 1000, col: 0 }],
    tx: [tx("t1", 1, { d: "2026-10-01", a: 300, k: "o", ac: "cash" })],
    adj: [{ id: "j1", m: 1, a: -250, ac: "cash", d: "2026-10-10", n: "" }, { id: "j2", m: 1, a: 40, ac: "gone", d: "2026-10-02", n: "" }]
  }), B.emptyData());
  assert.equal(d.adj.length, 2);
  assert.deepEqual(B.accBalances(d, "2026-10-09"), { cash: 700 });
  assert.deepEqual(B.accBalances(d, "2026-10-10"), { cash: 450 });
  const tt = B.totals(d.tx, "2026-10");
  assert.equal(tt.inc, 0);
  assert.equal(tt.out, 300);
  // a deleted correction stays deleted on a merge with an older copy
  const del = B.mergeBudget(Object.assign({}, d, { adj: d.adj.filter((x) => x.id !== "j1"), tombs: { "adj:j1": Date.now() } }), D());
  assert.ok(!B.mergeBudget(del, d).adj.some((x) => x.id === "j1"));
});

test("AC-2: a correction needs a non-zero whole amount, an account and a day", () => {
  assert.deepEqual(B.normAdj({ id: "j1", m: 5, a: -12, ac: "a1", d: "2026-11-04", n: "x" }), { id: "j1", m: 5, a: -12, ac: "a1", d: "2026-11-04", n: "x" });
  assert.equal(B.normAdj({ id: "j1", m: 5, a: 0, ac: "a1", d: "2026-11-04" }), null);
  assert.equal(B.normAdj({ id: "j1", m: 5, a: 1.5, ac: "a1", d: "2026-11-04" }), null);
  assert.equal(B.normAdj({ id: "j1", m: 5, a: 3, d: "2026-11-04" }), null);
  assert.equal(B.normAdj({ id: "j1", m: 5, a: 3, ac: "a1", d: "4/11" }), null);
  assert.equal(B.normAdj({ id: "j1", m: 5, a: B.MAX_CENTS + 1, ac: "a1", d: "2026-11-04" }), null);
});

test("signed amounts for starting balances", () => {
  const ok = { "": 0, "0": 0, "0,00": 0, "-0": 0, "12,50": 1250, "-12,50": -1250, "−1.234,56": -123456, "  -  5 ": -500 };
  Object.keys(ok).forEach((v) => assert.equal(B.parseSigned(v), ok[v], JSON.stringify(v)));
  ["abc", "--5", "-", "1,2,3"].forEach((v) => assert.equal(B.parseSigned(v), null, v));
});

test("CSV: an account column only with a 7th heading", () => {
  const rows = [{ d: "2026-10-09", k: "o", cat: "Groceries", a: 1250, n: "milk", acc: "=Cash" }];
  const six = ["Date", "Type", "Category", "Amount", "Currency", "Note"];
  assert.equal(B.buildCsv(rows, "std", "EUR", six, () => "Expense").split("\r\n")[1], "2026-10-09,Expense,Groceries,-12.50,EUR,milk");
  assert.equal(B.buildCsv(rows, "std", "EUR", six.concat("Account"), () => "Expense").split("\r\n")[1],
    "2026-10-09,Expense,Groceries,-12.50,EUR,milk,'=Cash");
});

test("accounts and transfers: merge stays canonical, deletes stick", () => {
  const a = D({ acc: [{ id: "cash", m: 5, n: "Cash", o: 0, col: 0 }], xfer: [{ id: "x1", m: 3, d: "2026-10-01", a: 10, f: "cash", t: "bank", n: "" }] });
  const b = D({ acc: [{ id: "cash", m: 6, n: "Wallet", o: 0, col: 0 }], tombs: { "xfer:x1": 3 } });
  const ab = B.mergeBudget(a, b);
  assert.equal(canon(ab), canon(B.mergeBudget(b, a)));
  assert.equal(canon(B.mergeBudget(ab, ab)), canon(ab));
  assert.equal(ab.acc[0].n, "Wallet");
  assert.deepEqual(ab.xfer, []);
  assert.deepEqual(Object.keys(B.emptyData()), ["ver", "tx", "cats", "bud", "rec", "acc", "xfer", "asg", "goal", "prof", "rule", "bnk", "bgt", "loan", "lpay", "adj", "area", "mcl", "pln", "set", "tombs"]);
});

test("CRM partner on an entry (BR-CRM-LINK): kept when valid, only when set, and through the prefill", () => {
  assert.equal(B.normTx(tx("t1", 1, { crm: "cust001" })).crm, "cust001");
  assert.equal("crm" in B.normTx(tx("t1", 1, { crm: "bad id!" })), false);
  assert.equal("crm" in B.normTx(tx("t1", 1)), false);
  assert.equal(B.normPrefill({ k: "i", a: 100, crm: "cust001" }).crm, "cust001");
  assert.equal("crm" in B.normPrefill({ k: "i", a: 100, crm: 7 }), false);
  // an older copy without the field and a newer one with it merge to the newer
  const a = D({ tx: [tx("t1", 1)] }), b = D({ tx: [tx("t1", 2, { crm: "cust001" })] });
  assert.equal(B.mergeBudget(a, b).tx[0].crm, "cust001");
  assert.equal(canon(B.mergeBudget(a, b)), canon(B.mergeBudget(b, a)));
});

// ---------- areas (PL-2) ----------
test("areas: a synced collection in name order, entries keep their area as dm", () => {
  const a1 = { id: "ar1", m: 5, n: " Εκδόσεις ", q: "viva, stripe", col: 2 };
  const a2 = { id: "ar2", m: 6, n: "Ηχοληψία", q: "", col: 3 };
  const d = D({ area: [a2, a1], tx: [tx("t1", 9, { dm: "ar1" }), tx("t2", 9, { dm: "BAD ID" })] });
  const out = B.mergeBudget(d, d);
  assert.deepEqual(out.area.map((x) => Object.keys(x)), [["id", "m", "col", "n", "q"], ["id", "m", "col", "n", "q"]]);
  assert.deepEqual(out.area.map((x) => [x.id, x.n]), [["ar1", "Εκδόσεις"], ["ar2", "Ηχοληψία"]]);
  assert.equal(out.tx[0].dm, "ar1");
  assert.equal(out.tx[1].dm, undefined);
  assert.equal(canon(B.mergeBudget(out, out)), canon(out));
  // a deleted area stays deleted; a nameless one is dropped
  const gone = B.mergeBudget(out, Object.assign({}, out, { area: [a2, { id: "ar3", m: 7, n: " " }], tombs: { "area:ar1": 10 } }));
  assert.deepEqual(gone.area.map((x) => x.id), ["ar2"]);
  // an older version's copy (area unknown to it, carried as extras in name order) merges to the same bytes
  const older = JSON.parse(canon(out));
  assert.equal(canon(B.mergeBudget(older, out)), canon(B.mergeBudget(out, older)));
});
