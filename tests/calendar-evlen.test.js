// Calendar CAL-LEN: default length of a new event and a break that
// ends it early (calendar/calendar.js section 4b2y); free times keep
// the break as their gap (calendar/free.js).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "calendar", "calendar.js"), "utf8");
function block(from, to) {
  const i = src.indexOf(from), j = src.indexOf(to, i);
  if (i < 0 || j < 0) throw new Error("missing block " + from);
  return src.slice(i, j);
}
const R = new Function(
  "function pad(n) { return (n < 10 ? '0' : '') + n; }\n" +
  "function hmMin(s) { var p = String(s).split(':'); return (+p[0]) * 60 + (+p[1]); }\n" +
  "function fmtMin(m) { return pad(Math.floor(m / 60) % 24) + ':' + pad(m % 60); }\n" +
  block("  var EVLEN_LENS", "  var autoEnd") +
  "return { readEvLen, defaultEnd, evLenIsDefault };")();

test("unknown or missing settings fall back to 60 minutes, no break", () => {
  [null, undefined, 5, {}, { len: 61, brk: 3 }, { len: "30" }].forEach((x) =>
    assert.deepEqual(R.readEvLen(x), { len: 60, brk: 0 }, JSON.stringify(x)));
  assert.deepEqual(R.readEvLen({ len: 30, brk: 10 }), { len: 30, brk: 10 });
  assert.equal(R.evLenIsDefault(R.readEvLen(null)), true);
});

test("end = start + length − break, kept on the same day", () => {
  assert.equal(R.defaultEnd("09:00", { len: 60, brk: 0 }), "10:00");
  assert.equal(R.defaultEnd("09:00", { len: 30, brk: 5 }), "09:25");
  assert.equal(R.defaultEnd("14:15", { len: 120, brk: 10 }), "16:05");
  assert.equal(R.defaultEnd("23:30", { len: 90, brk: 0 }), "23:59");
  assert.equal(R.defaultEnd("23:59", { len: 15, brk: 0 }), "");
});

test("free times keep the break around every event", () => {
  const FREE = require("../calendar/free.js");
  const OCC = require("../calendar/occur.js");
  const ev = [{ id: "e", title: "x", date: "2026-12-28", start: "10:00", end: "11:00", recur: null }];
  const opts = { from: "2026-12-28", days: 1, len: 30, step: 30, dayStart: "09:00", dayEnd: "12:00", wdays: [1] };
  const plain = FREE.slots(ev, opts, OCC)[0].m;
  const kept = FREE.slots(ev, Object.assign({ gap: 10 }, opts), OCC)[0].m;
  assert.ok(plain.includes(9 * 60 + 30) && plain.includes(11 * 60));
  assert.ok(!kept.includes(9 * 60 + 30) && !kept.includes(11 * 60));
});
