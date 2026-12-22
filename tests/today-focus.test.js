// Πίνακας proposal 3 (BR-TODAY-62): Focus, the timer and the pomodoro on a task.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("Timesheet's provider gives the running timer and today's total, no names under Sensitive work", () => {
  globalThis.orosTimesheetCore = require("../timesheet/core.js");
  delete require.cache[require.resolve("../timesheet/today.js")];
  const P = require("../timesheet/today.js");
  const C = globalThis.orosTimesheetCore;
  const now = Date.parse("2026-12-21T10:00:00");
  const raw = JSON.stringify(C.normalize({ ver: 1, clients: [], projects: [{ id: "pppppp1", name: "Book cover", m: 1 }],
    entries: [{ id: "eeeeee1", p: "pppppp1", desc: "sketches", s: now - 3600000, e: 0, billed: 0, m: 1 }], prefs: { goal: 360 } }));
  const ctx = { today: "2026-12-21", now, lang: "en", readRaw: (k) => (k === C.STORAGE_KEY ? raw : null), strict: false };
  const o = P.focus(ctx);
  assert.equal(o.run.s, now - 3600000);
  assert.equal(o.run.name, "Book cover");
  assert.equal(o.run.desc, "sketches");
  assert.equal(o.goal, 360 * 60000);
  assert.ok(o.ms >= 3600000 - 1000);
  const s = P.focus({ ...ctx, strict: true });
  assert.equal(s.run.name, "");
  assert.equal(s.run.desc, "");
  assert.deepEqual(P.focus({ ...ctx, readRaw: () => null }), { run: null, ms: 0, goal: 0 });
});

test("the widget is on the board and only opens the apps", () => {
  assert.ok(L.WIDGETS.focus);
  assert.ok(L.PROFILES.freelancer.includes("focus"));
  assert.ok(L.inTab("focus", "work"));
  const tj = read("today/today.js");
  const i = tj.indexOf("  function focusWidget(it, res) {"), j = tj.indexOf("  // ---------- Πίνακας proposal 9 (BR-TODAY-65)");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(/);
  assert.match(w, /H\.open\("timesheet", \{ stopTimer: true \}\)/);
  assert.match(w, /H\.open\("timesheet", \{ startTimer: st \}\)/);
  assert.match(w, /H\.open\("timesheet", \{ toggle: true \}\)/);
  assert.match(w, /H\.open\("time", \{ pane: "pomodoro" \}\)/);
  assert.match(read("time/today.js"), /target\.pane === "pomodoro"/);
  assert.match(read("today/host.js"), /timer: timer,/);
});

test("the source key Timesheet keeps: only To-Do tasks and Kanban cards", () => {
  const tj = read("today/today.js");
  const i = tj.indexOf("  function focusSrc(r) {");
  const f = new Function(tj.slice(i, tj.indexOf("\n  }\n", i) + 4) + "\nreturn focusSrc;")();
  assert.equal(f({ app: "todo", id: "l1/t9" }), "todo:t9");
  assert.equal(f({ app: "kanban", id: "b1/c7/start" }), "kanban:c7");
  assert.equal(f({ app: "calendar", id: "e1" }), "");
  assert.equal(f({ app: "todo", id: "l1/bad id!" }), "");
});

test("strings in EN, EL and DE", () => {
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  ["w.focus", "d.focus", "fc.none", "fc.noname", "fc.since", "fc.stop", "fc.pomo", "fc.start", "fc.task", "fc.pick", "fc.what", "fc.day", "fc.dayGoal"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k);
    assert.ok(de.includes('"' + k + '":'), k + " DE");
  });
});
