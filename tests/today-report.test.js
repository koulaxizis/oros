// Πίνακας proposal 32 (BR-TODAY-86): the week report.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("Budget range counts money in and out between two days like stats", () => {
  const P = require("../budget/today.js");
  const raw = { set: { cur: "EUR" }, acc: [{ id: "acc1" }], tx: [
    { d: "2026-12-14", k: "i", a: 10000 }, { d: "2026-12-16", k: "o", a: 2500 }, { d: "2026-12-21", k: "o", a: 500 },
    { d: "2026-12-13", k: "i", a: 99900 }, { d: "2026-12-22", k: "i", a: 99900 },
    { d: "2026-12-15", k: "o", a: 700, src: "pl" }, { d: "2026-12-15", k: "o", a: 300, src: "pl", ac: "acc1" }] };
  assert.deepEqual(P.range({ readJSON: () => raw, today: "2026-12-21" }, "2026-12-14", "2026-12-27"), { cur: "EUR", i: 10000, o: 3300 });
  assert.equal(P.range({ readJSON: () => null, today: "2026-12-21" }, "2026-12-14", "2026-12-20"), null);
});

test("Timesheet range sums the tracked time between two days", () => {
  const C = require("../timesheet/core.js");
  globalThis.orosTimesheetCore = C;
  try {
    delete require.cache[require.resolve("../timesheet/today.js")];
    const P = require("../timesheet/today.js");
    const at = (d, h) => new Date(d + "T" + h + ":00").getTime();
    const raw = JSON.stringify(C.normalize({ ver: 1, clients: [], projects: [{ id: "pppppp1", name: "Book", m: 1 }], entries: [
      { id: "eeeeee1", p: "pppppp1", s: at("2026-12-15", "09:00"), e: at("2026-12-15", "11:30"), billed: 0, m: 1 },
      { id: "eeeeee2", p: "pppppp1", s: at("2026-12-10", "09:00"), e: at("2026-12-10", "10:00"), billed: 0, m: 1 }] }));
    const r = P.range({ readRaw: () => raw, now: at("2026-12-21", "12:00") }, "2026-12-14", "2026-12-20");
    assert.equal(r.ms, 2.5 * 3600000);
  } finally { delete globalThis.orosTimesheetCore; }
});

test("the host: Monday to today against all of last week, Sensitive work hides it", () => {
  const h = read("today/host.js");
  const f = h.slice(h.indexOf("  function weekReport() {"), h.indexOf("  // Πίνακας proposal 30 (BR-TODAY-85)"));
  assert.ok(f.length > 200);
  assert.ok(f.indexOf("strictOn()") > 0 && f.indexOf("strictOn()") < f.indexOf("loadApp("));
  assert.match(f, /mon = A\.addDays\(today, -\(\(wd \+ 6\) % 7\)\)/);
  assert.match(f, /call\("budget", "range", \[mon, today\]\), pb = call\("budget", "range", \[pmon, psun\]\)/);
  assert.match(f, /w0\.w === mon && w1 && w1\.w === pmon/);
  assert.match(h, /    weekReport: weekReport,/);
});

test("the widget is on the board, reads only, copies the lines as shown", () => {
  assert.deepEqual(L.WIDGETS.report.sizes, ["M", "L", "F"]);
  assert.equal(L.PROFILES.all.indexOf("report"), L.PROFILES.all.indexOf("ask") + 1);
  assert.equal(L.PROFILES.freelancer.indexOf("report"), L.PROFILES.freelancer.indexOf("goals") + 1);
  assert.equal(L.PROFILES.shop.indexOf("report"), L.PROFILES.shop.indexOf("cash") + 1);
  assert.ok(L.inTab("report", "money") && L.inTab("report", "work") && L.inTab("report", "shop"));
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- Πίνακας proposal 32 (BR-TODAY-86)"), j = tj.indexOf("  // ---------- Πίνακας proposal 30 (BR-TODAY-85)");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(|H\.act\(/);
  assert.match(w, /navigator\.clipboard\.writeText\(txt\)/);
  assert.match(w, /cashMoney\(r\.money\.i, r\.money\.cur\)/);
  assert.match(w, /k\.strict/);
  ["w.report", "d.report", "rp.sun", "rp.in", "rp.out", "rp.inv", "rp.shop", "rp.orders", "rp.orders1", "rp.hours", "rp.habits", "rp.last", "rp.copy", "rp.copied", "rp.none", "rp.title", "rp.range"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k);
    assert.ok(read("i18n/de/today.js").indexOf('"' + k + '":') > 0, k + " DE");
  });
});
