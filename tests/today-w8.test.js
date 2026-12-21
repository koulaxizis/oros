// Πίνακας W8 (BR-TODAY-29): the day hour by hour. A strip 08:00–22:00
// (busy / free / now), and a task with no time goes into a free stretch
// as a Calendar event the person saves in Calendar.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const D = require("../today/dayline.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const at = (h, m) => new Date(2026, 11, 20, h, m || 0).getTime();

test("strip: busy and free parts in percent of 08:00–22:00, and now", () => {
  const g = { today: [{ app: "calendar", id: "e", kind: "event", time: "15:00", end: "17:00", title: "Meet" }] };
  const sh = D.shape(g, at(9, 0));
  const st = D.strip(sh, at(9, 0));
  assert.deepEqual(st.parts.map((p) => [p.k, p.from, p.to]), [["free", "09:00", "15:00"], ["busy", "15:00", "17:00"], ["free", "17:00", "22:00"]]);
  assert.equal(st.parts[1].left, 50);
  assert.equal(Math.round(st.parts[1].width * 10) / 10, 14.3);
  assert.equal(st.now, 7.1);
  assert.equal(D.strip(sh, at(23, 30)).now, null, "after 22:00: no marker");
  assert.equal(st.hours[0].h, "08");
});

test("unplaced: late first, then today's, only tasks with no time, no doubles, at most 8", () => {
  const g = { overdue: [{ app: "todo", id: "a", kind: "task", title: "Late" }],
    today: [{ app: "todo", id: "b", kind: "task", title: "Today" }, { app: "todo", id: "c", kind: "task", time: "10:00", title: "Timed" },
            { app: "calendar", id: "d", kind: "event", title: "Ev" }, { app: "todo", id: "a", kind: "task", title: "Late" },
            { app: "todo", id: "e", kind: "task", title: "  " }] };
  assert.deepEqual(D.unplaced(g).map((r) => r.id), ["a", "b"]);
  const many = { today: Array.from({ length: 20 }, (_, i) => ({ app: "todo", id: "t" + i, kind: "task", title: "T" + i })) };
  assert.equal(D.unplaced(many).length, D.PLACE_MAX);
});

test("slot: an hour at the start of the stretch, less when it is shorter", () => {
  assert.deepEqual(D.slot({ from: "11:45", to: "20:00" }), { start: "11:45", end: "12:45" });
  assert.deepEqual(D.slot({ from: "21:30", to: "22:00" }), { start: "21:30", end: "22:00" });
  assert.equal(D.slot({ from: "x", to: "22:00" }), null);
});

test("the Dashboard hands the slot to Calendar's New event window (saved there), the task stays", () => {
  const tj = read("today/today.js");
  const fn = tj.slice(tj.indexOf("function planIn"), tj.indexOf("function planGap"));
  assert.match(fn, /p\.__orosOpenCalendarNew\(\{ date: today, start: s\.start, end: s\.end, title:/);
  assert.doesNotMatch(tj.slice(tj.indexOf("function planIn"), tj.indexOf("function dayStrip")), /localStorage|__orosOpenAt\("todo"/);
  assert.match(tj, /e\.dataTransfer\.setData\("text\/x-oros-plan", String\(allT\.indexOf\(r\)\)\)/, "drag a chip onto a stretch (its place in the whole list, BR-TODAY-54)");
  assert.match(tj, /w\.setAttribute\("aria-hidden", "true"\);\s*\/\/ the list below says the same/);
  const de = read("i18n/de/today.js");
  for (const k of ["ag.plan", "ag.planAt", "ag.drag", "ag.from"]) {
    assert.equal((tj.match(new RegExp('"' + k.replace(".", "\\.") + '":', "g")) || []).length, 2, k);
    assert.ok(de.includes('"' + k + '":'), k + " DE");
  }
  assert.match(read("today/today.css"), /\.plan-menu\[hidden\] \{ display: none; \}/);
});
