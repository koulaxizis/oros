// Πίνακας W10 (BR-TODAY-31): the morning notice names the first three
// of «ΤΩΡΑ»; an optional evening notice about tomorrow.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const A = require("../today/agg.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("morning notice: counts, then the first three names, cut short", () => {
  const c = { overdue: 1, today: 3, soon: 0 };
  assert.deepEqual(A.noticeText(c, "en"), { title: "Today", body: "1 overdue · 3 today" }, "no names: as before");
  const t = A.noticeText(c, "en", ["Call the printer", "  Send   the invoice ", "x".repeat(200), "Fourth"]);
  const lines = t.body.split(" — ");
  assert.equal(lines[0], "1 overdue · 3 today");
  assert.match(lines[1], /^First: Call the printer · Send the invoice · x+…$/);
  assert.ok(!lines[1].includes("Fourth"));
  assert.ok(lines[1].length < 160);
  assert.equal(A.noticeText(c, "el", ["Α"]).body.split(" — ")[1], "Πρώτα: Α");
});

test("evening notice: tomorrow's rows, first time, names; nothing tomorrow = none", () => {
  const res = { today: "2026-12-20", groups: { soon: [
    { day: "2026-12-21", rows: [{ app: "calendar", kind: "event", time: "09:30", title: "Rehearsal" }, { app: "todo", kind: "task", time: null, title: "Buy strings" }, { kind: "info", title: "x" }] },
    { day: "2026-12-22", rows: [{ app: "todo", kind: "task", title: "Later" }] }] } };
  const rows = A.tomorrowRows(res);
  assert.equal(rows.length, 2);
  assert.deepEqual(A.eveText(rows, "en", []), { title: "Tomorrow", body: "2 tomorrow, from 09:30" });
  assert.equal(A.eveText(rows, "el", ["Rehearsal 09:30"]).body, "2 για αύριο, από τις 09:30 — Πρώτα: Rehearsal 09:30");
  assert.equal(A.eveText(rows.slice(1), "en").body, "1 tomorrow");
  assert.equal(A.eveText([], "en"), null);
  assert.deepEqual(A.tomorrowRows({ today: "bad" }), []);
});

test("settings: names (on) and night (off) sync, kept only once set", () => {
  const d0 = A.normData(null);
  assert.ok(!("names" in d0) && !("night" in d0), "an older slice keeps its exact bytes");
  assert.equal(A.namesOf(d0), true);
  assert.equal(A.nightOf(d0), false);
  const d1 = A.setField(d0, "night", true, 1000);
  assert.equal(A.nightOf(d1), true);
  assert.ok(!("names" in d1));
  const d2 = A.setField(d0, "names", false, 2000);
  const m = A.merge(d1, d2);
  assert.equal(A.nightOf(m), true);
  assert.equal(A.namesOf(m), false);
  assert.deepEqual(A.merge(m, d0), m);
  assert.equal(A.setField(d0, "night", "yes", 3000).night, undefined, "only booleans");
});

test("the shell: names only with the switch on and never under Sensitive work or from sensitive apps", () => {
  const h = read("today/host.js");
  assert.match(h, /function firstNames\(res, data\) \{\s*if \(!A\.namesOf\(data\) \|\| strictOn\(\)\) return Promise\.resolve\(\[\]\);/);
  assert.match(h, /function eveNames\(res, rows, data\) \{\s*if \(!A\.namesOf\(data\) \|\| strictOn\(\)\) return Promise\.resolve\(\[\]\);/);
  assert.match(h, /a\.sensitive\) off\[a\.id\] = 1/);
  assert.match(h, /Sg\.rank\(\[Sg\.fromRows\(res, \{\}\)\], attnStateFor\(Sg\), res\.today\)/);
  assert.match(h, /Sg\.areaOn\(st, Sg\.APP_AREA\[r\.app\]\) && !st\.mute/);
  assert.match(h, /!A\.nightOf\(data\) \|\| !hour \|\| local\.eve === today/);
  assert.match(h, /key: "eve-" \+ res\.today/);
  assert.match(h, /building = build\(true\)[\s\S]{0,900}\}\)\.then\(function \(\) \{ building = null; \}/, "the reminders hold until the notice is out");
  assert.match(h, /loadOne\("today\/signal\.js"/);
});

test("strings EN/EL/DE, settings switches, help, Bible", () => {
  const js = read("today/today.js"), de = read("i18n/de/today.js");
  ["s.names", "s.namesHint", "s.night", "s.nightHint"].forEach((k) => {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k);
    assert.ok(de.includes('"' + k + '":'), k + " DE");
  });
  ["n.first", "n.eve", "n.tmr", "n.tmr1", "n.from"].forEach((k) => assert.ok(de.includes('"' + k + '":'), k + " DE"));
  assert.match(js, /save\("names", v\)/);
  assert.match(js, /save\("night", v\)/);
  assert.match(read("today/help.en.txt"), /Name the first three in the morning notice/);
  assert.match(read("today/help.el.txt"), /Τα τρία πρώτα στην πρωινή ειδοποίηση/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-31 · Πίνακας W10/);
});
