// Πίνακας BR-TODAY-75: the shop's sales per day (Store Pulse 1.10.0, orOS Connect 1.9.0).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const C = require("../shop/core.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

function days(start, n, f) {
  const out = [], d = new Date(start + "T12:00:00");
  for (let i = 0; i < n; i++) {
    const y = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    out.push(Object.assign({ d: y }, f(i)));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

test("the digest's daily series: cents, every day, gaps end it, newest 92 kept", () => {
  const daily = days("2026-10-27", 56, (i) => ({ o: i % 3, g: i === 5 ? 54.2 : 10 }));
  const x = C.parseDigest({ areas: { sales: { daily: { version: "1.10.0", days: 56, daily } } } }, "2026-12-21");
  assert.equal(x.sales.daily.s, "2026-10-27");
  assert.equal(x.sales.daily.o.length, 56);
  assert.equal(x.sales.daily.g[5], 5420);
  assert.equal(x.sales.daily.g[0], 1000);
  const gap = daily.slice(0, 3).concat(daily.slice(4));
  assert.equal(C.parseDigest({ areas: { sales: { daily: { daily: gap } } } }, "2026-12-21").sales.daily.o.length, 3);
  const long = days("2026-01-01", 100, () => ({ o: 1, g: 1 }));
  const lx = C.parseDigest({ areas: { sales: { daily: { daily: long } } } }, "2026-12-21").sales.daily;
  assert.equal(lx.o.length, 92);
  assert.equal(lx.s, "2026-01-09");
  const err = C.parseDigest({ areas: { sales: { month: { completed: { count: 1 } } } }, errors: { "sales.daily": "source_missing" } }, "2026-12-21");
  assert.equal(err.err["sales.daily"], "source_missing");
  assert.equal(err.sales.daily, undefined);
});

test("the stored copy keeps it and the shop provider hands it to the Dashboard", () => {
  const x = C.parseDigest({ areas: { sales: { daily: { daily: days("2026-12-01", 21, (i) => ({ o: 1, g: i })) } } } }, "2026-12-21");
  const d = C.normalize({ v: 1, shops: { acct0001: { a: "acct0001", m: 5, cur: "EUR", x } } });
  const e = d.shops.acct0001;
  assert.deepEqual(e.x.sales.daily.o.length, 21);
  const P = require("../shop/today.js");
  const st = P.stats({ readJSON: () => d });
  assert.equal(st.shops[0].daily.s, "2026-12-01");
  assert.equal(st.shops[0].daily.g[20], 2000);
  const d2 = C.normalize({ v: 1, shops: { acct0001: { a: "acct0001", m: 5, cur: "EUR", x: { on: ["sales"], err: { "sales.daily": "source_missing" }, sales: { month: { o: 1, g: 2 } } } } } });
  assert.equal(P.stats({ readJSON: () => d2 }).shops[0].dailyErr, "source_missing");
});

test("the widget is on the board and reads only", () => {
  assert.deepEqual(L.WIDGETS.daily.sizes, ["M", "L", "F"]);
  assert.equal(L.PROFILES.all.indexOf("daily"), L.PROFILES.all.indexOf("week") + 1);
  assert.equal(L.PROFILES.shop.indexOf("daily"), L.PROFILES.shop.indexOf("week") + 1);
  assert.ok(L.inTab("daily", "shop") && L.inTab("daily", "money"));
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- Πίνακας BR-TODAY-75"), j = tj.indexOf("  // Πίνακας W7: the shell's command bar");
  assert.ok(i > 0 && j > i);
  assert.doesNotMatch(tj.slice(i, j), /localStorage|innerHTML|fetch\(|H\.act\(/);
  assert.match(tj, /"week", "goals", "daily"[,\]]/);
  assert.match(tj, /if \(id === "daily"\) return dailyWidget\(it, res\);/);
  assert.match(tj, /localStorage\.getItem\("oros-today-daily"\)/);
});

test("strings in EN, EL and DE; help in three languages; Bible", () => {
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  ["w.daily", "d.daily", "dy.last7", "dy.prev7", "dy.day", "dy.aria", "dy.need", "dy.best"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k + " EN+EL");
    assert.ok(de.indexOf('"' + k + '":') > 0, k + " DE");
  });
  assert.match(read("today/help.en.txt"), /`Shop sales per day`/);
  assert.match(read("today/help.el.txt"), /`Πωλήσεις καταστήματος ανά μέρα`/);
  assert.match(read("i18n/de/help/today.txt"), /`Shop-Umsatz pro Tag`/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-75 · the shop's sales per day/);
});
