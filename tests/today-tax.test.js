// Πίνακας proposal 31 (BR-TODAY-76): tax days (VAT, EFKA) with an estimate.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const addDays = (d, n) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

test("the days: last working day of the next month, weekends and Greek holidays counted", () => {
  const P = require("../invoices/today.js");
  // Q3 2026: 31 Oct 2026 is a Saturday → Fri 30 Oct
  assert.deepEqual(P.taxDays("2026-10-01", "q").vat[0], { from: "2026-07-01", to: "2026-09-30", due: "2026-10-30" });
  // Q4 2026: 31 Jan 2027 Sunday → Fri 29 Jan; Q3 has passed
  const d = P.taxDays("2026-12-21", "q");
  assert.deepEqual(d.vat, [{ from: "2026-10-01", to: "2026-12-31", due: "2027-01-29" }]);
  assert.deepEqual(d.efka, { m: "2026-11", due: "2026-12-31" });
  // Q1 2027: Orthodox Easter 2027 is 2 May, so Good Friday 30 Apr → Thu 29 Apr
  assert.equal(P.taxDays("2027-04-10", "q").vat[0].due, "2027-04-29");
  // monthly: November and December both still ahead
  assert.deepEqual(P.taxDays("2026-12-21", "m").vat.map((p) => [p.from, p.due]), [["2026-11-01", "2026-12-31"], ["2026-12-01", "2027-01-29"]]);
  assert.deepEqual(P.taxDays("2026-12-21", "off").vat, []);
  // after the month's last working day, EFKA moves to this month
  assert.deepEqual(P.taxDays("2027-01-30", "q").efka, { m: "2027-01", due: "2027-02-26" });
  // Whit Monday 2026 is 1 June (Easter 12 Apr); 25 Mar and 15 Aug fixed
  assert.equal(P.taxDays("2026-05-15", "m").efka.due, "2026-05-29");
});

test("the VAT estimate: issued VAT minus received VAT, by date, up to today", () => {
  globalThis.OrosInvoicesCore = require("../invoices/core.js");
  try {
    const P = require("../invoices/today.js"), C = globalThis.OrosInvoicesCore;
    const fake = {
      docs: [{ id: "d1", date: "2026-11-05", cur: "EUR", v: 24 }, { id: "d2", date: "2026-12-10", cur: "EUR", v: 48 },
             { id: "d3", date: "2026-12-30", cur: "EUR", v: 100 }, { id: "d4", date: "2026-12-11", cur: "EUR", v: 10, cred: 1 },
             { id: "d5", date: "2026-12-11", cur: "USD", v: 77 }, { id: "d6", date: "2026-09-30", cur: "EUR", v: 5 }],
      bills: [{ id: "b1", date: "2026-10-20", cur: "EUR", vat: 30 }, { id: "b2", date: "2026-12-22", cur: "EUR", vat: 99 }]
    };
    const save = {};
    ["parse", "live", "counts", "sign", "totals"].forEach((k) => { save[k] = C[k]; });
    C.parse = () => fake;
    C.live = (a) => a;
    C.counts = () => true;
    C.sign = (x) => (x.cred ? -1 : 1);
    C.totals = (x) => ({ vat: x.v });
    try {
      const r = P.tax({ today: "2026-12-21", vp: "q", readRaw: () => "x" });
      assert.equal(r.cur, "EUR");
      assert.deepEqual(r.vat, [{ from: "2026-10-01", to: "2026-12-31", due: "2027-01-29", out: 24 + 48 - 10, inp: 30, open: true }]);
      const m = P.tax({ today: "2026-12-21", vp: "m", readRaw: () => "x" });
      assert.deepEqual(m.vat.map((p) => [p.out, p.inp, p.open]), [[24, 0, false], [48 - 10, 0, true]]);
    } finally { Object.assign(C, save); }
  } finally { delete globalThis.OrosInvoicesCore; }
});

test("Budget's EFKA: a recurring expense by name or category, else the latest of 75 days", () => {
  const B = require("../budget/today.js");
  const ctx = (raw) => ({ readJSON: () => raw, today: "2026-12-21", lang: "el", addDays });
  assert.deepEqual(B.efka(ctx({ rec: [{ id: "r1", k: "o", a: 25000, n: "Νοίκι" }, { id: "r2", k: "o", a: 24300, n: "Εισφορά ΕΦΚΑ" }] })), { a: 24300, cur: "EUR", rec: "r2" });
  assert.deepEqual(B.efka(ctx({ rec: [{ id: "r2", k: "o", a: 24300, n: "e-EFKA" }], tombs: { "rec:r2": 1 },
    tx: [{ id: "t1", k: "o", a: 23000, n: "ΕΦΚΑ Οκτ", d: "2026-11-02" }, { id: "t2", k: "o", a: 23500, n: "efka", d: "2026-11-30" },
         { id: "t3", k: "o", a: 1, n: "ΕΦΚΑ", d: "2026-08-01" }] })), { a: 23500, cur: "EUR", rec: "" });
  assert.equal(B.efka(ctx({ rec: [{ id: "r3", k: "o", a: 100, n: "Prefka shop" }] })), null);
  assert.equal(B.efka(ctx(null)), null);
});

test("the widget is on the board, reads only, opens Billing or Budget", () => {
  assert.deepEqual(L.WIDGETS.tax.sizes, ["S", "M", "L"]);
  assert.equal(L.PROFILES.all.indexOf("tax"), L.PROFILES.all.indexOf("bill") + 1);
  assert.equal(L.PROFILES.freelancer.indexOf("tax"), L.PROFILES.freelancer.indexOf("bill") + 1);
  assert.ok(L.inTab("tax", "money") && L.inTab("tax", "work") && !L.inTab("tax", "shop"));
  assert.deepEqual(L.OPTS.tax, { vp: ["m", "off"], ef: ["off"] });
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- Πίνακας proposal 31 (BR-TODAY-76)"), j = tj.indexOf("  // Πίνακας W7: the shell's command bar");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(|H\.act\(/);
  assert.match(w, /H\.open\("invoices", \{ dash: \{ from: p\.from/);
  assert.match(w, /H\.open\("budget", \{ rec: ef\.rec \}\)/);
  assert.match(w, /cashMoney\(net, cur\)/);
  assert.match(tj, /localStorage\.getItem\("oros-today-tax"\)/);
  assert.match(tj, /if \(id === "tax"\) return taxWidget\(it, res\);/);
  assert.match(read("today/host.js"), /    tax: tax,/);
  assert.match(read("invoices/invoices.js"), /prefs\.dash\.range = "custom";/);
});

test("strings in EN, EL and DE; help in three languages; Bible", () => {
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  ["w.tax", "d.tax", "op.vp", "op.ef", "tx.q", "tx.m", "tx.off", "tx.pq", "tx.vat", "tx.efka", "tx.by", "tx.in", "tx.in1", "tx.in0",
   "tx.pay", "tx.back", "tx.sofar", "tx.calc", "tx.efA", "tx.efNone", "tx.note", "tx.row", "tx.none"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k + " EN+EL");
    assert.ok(de.indexOf('"' + k + '":') > 0, k + " DE");
  });
  assert.match(read("today/help.en.txt"), /`Tax days`/);
  assert.match(read("today/help.el.txt"), /`Φορολογικές ημερομηνίες`/);
  assert.match(read("i18n/de/help/today.txt"), /`Steuertermine`/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-76 · tax days/);
});
