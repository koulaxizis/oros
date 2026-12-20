// Πίνακας items 9, 10, 12 (BR-TODAY-53): At a glance in groups, trivia last, no 0:00 on days off.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const js = read("today/today.js"), de = read("i18n/de/today.js");
const T = require("../timesheet/core.js");
globalThis.orosTimesheetCore = T;
const TS = require("../timesheet/today.js");
const A = require("../today/agg.js");

test("groups by tab, headings only with two groups, name and world days last", () => {
  assert.match(js, /function trivia\(r\) \{ return r\.app === "calendar" && \/\^\(names\|obs\):\/\.test\(String\(r\.id \|\| ""\)\); \}/);
  assert.match(js, /var TOP_ORDER = \["money", "work", "shop", "life"\];/);
  assert.match(js, /order = TOP_ORDER\.concat\(\["day"\]\)/);
  assert.match(js, /if \(used\.length < 2\)/);
  assert.equal(js.split('"tg.day": "').length, 3);
  assert.ok(de.indexOf('"tg.day": "') >= 0);
});

test("Timesheet: no Tracked today 0:00 on a Saturday or Sunday", () => {
  const raw = JSON.stringify(T.normalize({ ver: 1, clients: [], projects: [], entries: [], prefs: { cur: "EUR", rate: 0, goal: 480, round: 0, rup: 1 } }));
  const ctx = (day) => ({ today: day, horizon: 3, now: new Date(day + "T10:00:00").getTime(), lang: "en",
    readRaw: (k) => (k === T.STORAGE_KEY ? raw : null), readJSON: () => null, addDays: A.addDays, diff: A.diff });
  assert.ok(!TS.collect(ctx("2026-12-20")).some((r) => r.id === "day"), "Sunday");
  assert.ok(!TS.collect(ctx("2026-12-19")).some((r) => r.id === "day"), "Saturday");
  assert.ok(TS.collect(ctx("2026-12-21")).some((r) => r.id === "day"), "Monday keeps the goal line");
});

test("help and Bible", () => {
  assert.ok(read("today/help.en.txt").indexOf("under The day") >= 0);
  assert.ok(read("today/help.el.txt").indexOf("στο «Η μέρα»") >= 0);
  assert.ok(read("i18n/de/help/today.txt").indexOf("unter Der Tag") >= 0);
  assert.ok(read("OROS_BIBLE.md").indexOf("BR-TODAY-53") >= 0);
});
