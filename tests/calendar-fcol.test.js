// CAL-FCOL: the person recolours the app feed labels in the Calendar
// (calendar/feedcolors.js + the wiring in calendar.js, strings, help).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const FC = require(path.join(ROOT, "calendar/feedcolors.js"));

const IDS = ["lbl-feed-bday", "lbl-feed-hol", "lbl-feed-todo"];
const COLORS = ["#d4af37", "#a78bfa", "#7aa2f7", "#9ece6a", "#ef6b5b"];

test("sanitize: known feed, allowed colour or reset, mtime for merge", () => {
  assert.deepEqual(FC.sanitize({ id: "lbl-feed-bday", color: "#a78bfa", mtime: 5, x: 1 }, IDS, COLORS, true),
    { id: "lbl-feed-bday", color: "#a78bfa", mtime: 5 });
  assert.deepEqual(FC.sanitize({ id: "lbl-feed-bday", color: "", mtime: 5 }, IDS, COLORS, true),
    { id: "lbl-feed-bday", color: "", mtime: 5 });
  assert.equal(FC.sanitize({ id: "lbl-work", color: "#a78bfa", mtime: 5 }, IDS, COLORS, true), null);
  assert.equal(FC.sanitize({ id: "lbl-feed-bday", color: "red", mtime: 5 }, IDS, COLORS, true), null);
  assert.equal(FC.sanitize({ id: "lbl-feed-bday", color: "#a78bfa" }, IDS, COLORS, true), null);
  assert.equal(FC.sanitize({ id: "lbl-feed-bday", color: "#a78bfa" }, IDS, COLORS, false).mtime, 0);
  assert.equal(FC.sanitize(null, IDS, COLORS, false), null);
});

test("merge: newer wins per feed, sorted, the same on both sides", () => {
  const a = [{ id: "lbl-feed-todo", color: "#a78bfa", mtime: 10 }, { id: "lbl-feed-bday", color: "#7aa2f7", mtime: 3 }];
  const b = [{ id: "lbl-feed-bday", color: "", mtime: 7 }, { id: "lbl-feed-hol", color: "#9ece6a", mtime: 1 },
             { id: "lbl-feed-gone", color: "#9ece6a", mtime: 99 }];
  const ab = FC.merge(a, b, IDS, COLORS), ba = FC.merge(b, a, IDS, COLORS);
  assert.deepEqual(ab, ba);
  assert.deepEqual(ab, [
    { id: "lbl-feed-bday", color: "", mtime: 7 },
    { id: "lbl-feed-hol", color: "#9ece6a", mtime: 1 },
    { id: "lbl-feed-todo", color: "#a78bfa", mtime: 10 }
  ]);
  // Equal times: one deterministic winner.
  const t1 = [{ id: "lbl-feed-hol", color: "#a78bfa", mtime: 4 }], t2 = [{ id: "lbl-feed-hol", color: "#7aa2f7", mtime: 4 }];
  assert.deepEqual(FC.merge(t1, t2, IDS, COLORS), FC.merge(t2, t1, IDS, COLORS));
  // Idempotent: merge(x, x) = x.
  assert.deepEqual(FC.merge(ab, ab, IDS, COLORS), ab);
  assert.deepEqual(FC.merge(null, undefined, IDS, COLORS), []);
});

test("colorOf and set: pick, reset, nothing stored for an untouched feed", () => {
  let rows = [];
  assert.equal(FC.colorOf(rows, "lbl-feed-hol", "#ef6b5b"), "#ef6b5b");
  rows = FC.set(rows, "lbl-feed-hol", "#a78bfa", "#ef6b5b", 100);
  assert.deepEqual(rows, [{ id: "lbl-feed-hol", color: "#a78bfa", mtime: 100 }]);
  assert.equal(FC.colorOf(rows, "lbl-feed-hol", "#ef6b5b"), "#a78bfa");
  // Back to its own colour: a reset row ("") so other devices follow.
  rows = FC.set(rows, "lbl-feed-hol", "#ef6b5b", "#ef6b5b", 200);
  assert.deepEqual(rows, [{ id: "lbl-feed-hol", color: "", mtime: 200 }]);
  assert.equal(FC.colorOf(rows, "lbl-feed-hol", "#ef6b5b"), "#ef6b5b");
  // Never picked and set to its own colour: no row, no upload.
  assert.deepEqual(FC.set([], "lbl-feed-bday", "#9ece6a", "#9ece6a", 300), []);
});

test("mergeData: the slice shape, canonical", () => {
  const d = { rows: [{ id: "lbl-feed-hol", color: "#a78bfa", mtime: 4 }] };
  assert.deepEqual(FC.mergeData(d, null, IDS, COLORS), d);
  assert.deepEqual(FC.mergeData(null, null, IDS, COLORS), { rows: [] });
  assert.deepEqual(FC.mergeData(FC.mergeData(d, null, IDS, COLORS), null, IDS, COLORS), FC.mergeData(d, null, IDS, COLORS));
  assert.equal(FC.SLICE, "calfcol");
  assert.equal(FC.KEY, "oros-calendar-fcol");
});

test("wiring: script before calendar.js, own slice, label manager", () => {
  const html = read("calendar/index.html");
  assert.ok(html.indexOf('src="feedcolors.js') > 0 && html.indexOf('src="feedcolors.js') < html.indexOf('src="calendar.js'));
  const js = read("calendar/calendar.js");
  assert.match(js, /registerSlice\(FC\.SLICE,/);
  // The calendar blob itself is unchanged (older Calendars rebuild it).
  assert.doesNotMatch(js, /out\.fcol|state\.fcol/);
  const reg = js.slice(js.indexOf("registerSlice(FC.SLICE"), js.indexOf("FC.KEY, fcolMerge);"));
  assert.doesNotMatch(reg, /dirty\(/, "the pull-fed setter never marks dirty");
  assert.match(js, /fcolData = \{ rows: FC\.set\(fcolData\.rows, fl\.id, c, fl\.def, Date\.now\(\)\) \};/);
  const sec = js.slice(js.indexOf("CAL-FCOL: the person may recolour"), js.indexOf("function feedLabelName"));
  assert.doesNotMatch(sec, /innerHTML/);
  const mgr = js.slice(js.indexOf("CAL-FCOL:\n    // the colour can change"), js.indexOf("// BR-HH: the shared calendars in the label manager"));
  assert.doesNotMatch(mgr, /innerHTML/);
});

test("strings and help: EN, EL, DE", () => {
  const js = read("calendar/calendar.js");
  assert.equal((js.match(/"lbl\.color\.def":/g) || []).length, 2);
  assert.match(read("i18n/de/calendar.js"), /"lbl\.color\.def":/);
  assert.match(read("calendar/help.en.txt"), /colour of a feed/);
  assert.match(read("calendar/help.el.txt"), /χρώμα μιας ροής/);
});
