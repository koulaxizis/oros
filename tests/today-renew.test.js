// Πίνακας proposal 30 (BR-TODAY-85): renewals and expiries.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("a yearly expense's next day comes from Budget's own occurrence rules", () => {
  const F = require("../budget/feed.js");
  assert.deepEqual(F.occurrences({ id: "r1", f: "y", s: "2024-01-15", a: 100 }, "2026-12-21", "2027-02-19"), ["2027-01-15"]);
  assert.deepEqual(F.occurrences({ id: "r1", f: "y", s: "2024-03-15", a: 100 }, "2026-12-21", "2027-02-19"), []);
});

test("Garage renewal alerts carry r-keys, service plans p-keys", () => {
  const src = read("garage/core.js");
  assert.match(src, /key: "r" \+ r\.id \+ r\.exp, type: "renewal"/);
  assert.match(src, /key: "p" \+ pl\.id/);
});

test("the host: own providers with the horizon, switches, Sensitive work, yearly expenses", () => {
  const h = read("today/host.js");
  const f = h.slice(h.indexOf("  function renewals(days) {"), h.indexOf("  // Πίνακας proposal 29 (BR-TODAY-84)"));
  assert.ok(f.length > 200);
  assert.match(h, /var RENEW_APPS = \["garage", "files", "passwords", "budget"\];/);
  assert.match(f, /A\.appOn\(data, a\.id\)/);
  assert.match(f, /strict: strict \}/);
  assert.match(f, /A\.run\(provs, ctx/);
  assert.match(f, /r\.app === "garage" && r\.id\.charAt\(0\) !== "r"/);
  assert.match(f, /r\.f !== "y" \|\| r\.k !== "o"/);
  assert.match(f, /"rec:" \+ r\.id/);
  assert.match(h, /    renewals: renewals,/);
});

test("the widget is on the board, reads only, opens the item", () => {
  assert.deepEqual(L.WIDGETS.renew.sizes, ["S", "M", "L"]);
  assert.equal(L.PROFILES.all.indexOf("renew"), L.PROFILES.all.indexOf("recent") + 1);
  assert.equal(L.PROFILES.freelancer.indexOf("renew"), L.PROFILES.freelancer.indexOf("mailcli") + 1);
  assert.equal(L.PROFILES.home.indexOf("renew"), L.PROFILES.home.indexOf("soon") + 1);
  assert.ok(L.inTab("renew", "money") && L.inTab("renew", "life") && !L.inTab("renew", "shop"));
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- Πίνακας proposal 30 (BR-TODAY-85)"), j = tj.indexOf("  // ---------- Πίνακας proposal 29 (BR-TODAY-84)");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(|H\.act\(/);
  assert.match(w, /H\.open\(x\.app, x\.target \|\| null\)/);
  assert.match(w, /cashMoney\(x\.a, x\.cur \|\| "EUR"\)/);
  ["w.renew", "d.renew", "rn.late", "rn.on", "rn.row", "rn.empty"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k);
    assert.ok(read("i18n/de/today.js").indexOf('"' + k + '":') > 0, k + " DE");
  });
});
