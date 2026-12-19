// GL-SYNC2 W6: Shop keeps orOS Connect 1.6's «dates» (events, pre-order dates) for Calendar's feed.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const S = require("../shop/core.js");

const DIG = { v: 1, areas: { dates: {
  upcoming: { events: [{ id: 5, title: "Παρουσίαση <b>βιβλίου</b>", start: "2027-01-20T19:00:00+02:00", end: "2027-01-20T21:00:00+02:00", venue: { name: "Βιβλιοπωλείο", city: "Αθήνα" }, online: false }] },
  past: { events: [{ id: 4, title: "Old", start: "2026-11-02T18:00:00+02:00" }, { id: 9, title: "No time" }] },
  preorders: { products: [{ product_id: 77133, title: "Κ", release: "2027-03-01", preorder_end: "2027-02-28", state: "preorder" },
                          { product_id: 1, title: "x", release: "", preorder_end: "", state: "weird" }] } } } };

test("the dates area is read, cleaned, and kept through normalize", () => {
  const x = S.parseDigest ? S.parseDigest(DIG, "2026-12-14") : null;
  const d = S.pDates(DIG.areas.dates);
  assert.equal(d.ev.length, 2);
  assert.deepEqual(d.ev[0], { i: 5, n: "Παρουσίαση βιβλίου", s: "2027-01-20T19:00", e: "2027-01-20T21:00", v: "Βιβλιοπωλείο", c: "Αθήνα", o: 0 });
  assert.deepEqual(d.pre, [{ id: 77133, n: "Κ", r: "2027-03-01", pe: "2027-02-28", st: "preorder" }]);
  const n = S.normalize({ v: 1, shops: { acct01shop0001: { a: "acct01shop0001", m: 5, base: {}, x: { on: [], err: {}, dates: d } } } });
  assert.deepEqual(n.shops.acct01shop0001.x.dates, d);
  if (x) assert.deepEqual(x.dates, d);
});

test("Calendar has the shop feed, its chip, its app and its words", () => {
  const cal = fs.readFileSync(path.join(__dirname, "..", "calendar", "calendar.js"), "utf8");
  assert.match(cal, /id: "lbl-feed-shop"/);
  assert.match(cal, /"lbl-feed-shop": "shop"/);
  assert.match(cal, /\.concat\(shopFeedOn\(dateStr\)\)/);
  for (const k of ["lbl.feed.shop", "shop.rel", "shop.pe", "shop.online"]) assert.equal((cal.match(new RegExp('"' + k.replace(/\./g, "\\.") + '"', "g")) || []).length >= 2, true, k);
});
