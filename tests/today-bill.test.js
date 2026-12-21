// Πίνακας proposal 26 (BR-TODAY-72): time still to invoice, Invoice now.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("the provider: per client with an amount, names from Timesheet's clients", () => {
  const P = require("../timesheet/today.js");
  const C = {
    STORAGE_KEY: "k",
    parse: (raw) => JSON.parse(raw),
    unbilled: () => [
      { cid: "c1", ms: 5400000, amount: 12000, since: "2026-12-01", n: 3 },
      { cid: "", ms: 3600000, amount: 5000, since: "2026-12-10", n: 1 },
      { cid: "c2", ms: 7200000, amount: 0, since: "2026-12-05", n: 2 }
    ],
    client: (d, id) => d.clients.find((c) => c.id === id) || null
  };
  globalThis.orosTimesheetCore = C;
  try {
    const raw = JSON.stringify({ prefs: { cur: "USD" }, clients: [{ id: "c1", name: "Acme" }] });
    const r = P.unbilled({ readRaw: () => raw, today: "2026-12-21", now: 0 });
    assert.deepEqual(r, { cur: "USD", rows: [
      { cid: "c1", name: "Acme", ms: 5400000, amount: 12000, since: "2026-12-01", n: 3 },
      { cid: "", name: "", ms: 3600000, amount: 5000, since: "2026-12-10", n: 1 }] });
    assert.deepEqual(P.unbilled({ readRaw: () => null, today: "2026-12-21", now: 0 }), { cur: "EUR", rows: [] });
  } finally { delete globalThis.orosTimesheetCore; }
});

test("the host keeps it from Sensitive work; the widget is on the board and reads only", () => {
  const h = read("today/host.js");
  const f = h.slice(h.indexOf("  function unbilled() {"), h.indexOf("  var STATS_APPS"));
  assert.match(f, /if \(strictOn\(\)\) return Promise\.resolve\(\{ strict: true \}\);/);
  assert.match(f, /p\.unbilled\(ctx\)/);
  assert.match(h, /    unbilled: unbilled,/);
  assert.deepEqual(L.WIDGETS.bill.sizes, ["S", "M", "L", "F"]);
  assert.equal(L.PROFILES.all.indexOf("bill"), L.PROFILES.all.indexOf("rs") + 1);
  assert.equal(L.PROFILES.freelancer.indexOf("bill"), L.PROFILES.freelancer.indexOf("owed") + 1);
  assert.ok(L.inTab("bill", "money") && L.inTab("bill", "work") && !L.inTab("bill", "life"));
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- Πίνακας proposal 26 (BR-TODAY-72)"), j = tj.indexOf("  // Πίνακας W7: the shell's command bar");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(|H\.act\(/);
  assert.match(w, /H\.open\("timesheet", \{ tab: "bill", invoice: x\.cid \}\)/);
  assert.match(w, /cashMoney\(x\.amount, r\.cur\)/);
  assert.match(tj, /localStorage\.getItem\("oros-today-bill"\)/);
  assert.match(tj, /if \(id === "bill"\) return billWidget\(it, res\);/);
  assert.match(tj, /billLoad\(res\);/);
  assert.match(read("timesheet/timesheet.js"), /if \(un\.some\(function \(r\) \{ return String\(r\.cid \|\| ""\) === t\.invoice; \}\)\) createInvoiceFor/);
});

test("strings in EN, EL and DE; help in three languages; Bible", () => {
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  ["w.bill", "d.bill", "bi.total", "bi.none", "bi.noCli", "bi.inv", "bi.invTo", "bi.since", "bi.row", "bi.more", "bi.hint"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k + " EN+EL");
    assert.ok(de.indexOf('"' + k + '":') > 0, k + " DE");
  });
  assert.match(read("today/help.en.txt"), /`To invoice`/);
  assert.match(read("today/help.el.txt"), /`Για τιμολόγηση`/);
  assert.match(read("i18n/de/help/today.txt"), /`Abzurechnen`/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-72 · Πίνακας proposal 26/);
});
