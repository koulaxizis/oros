// To-Do TD-BDATE: one due date for many selected tasks, with Undo
// putting back each task's own date (todo/todo.js section 7d).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "todo", "todo.js"), "utf8");
function block(from, to) {
  const i = src.indexOf(from), j = src.indexOf(to, i);
  if (i < 0 || j < 0) throw new Error("missing block " + from);
  return src.slice(i, j);
}

function make(today) {
  return new Function("TODAY",
    "var saved = 0, toasts = [], undoSnapshot, undoFn, undoViewList, view = { activeList: 'a' }, items = {};\n" +
    "function todayISO() { return TODAY; }\n" +
    block("  function pad(n)", "  function daysDiff") +
    "function touchField(it, f) { it.fm = it.fm || {}; it.fm[f] = (it.fm[f] || 0) + 1; }\n" +
    "function save() { saved++; } function scheduleRender() {} function renderAll() {}\n" +
    "function t(k) { return k; } function showToast(x, u) { toasts.push([x, u]); }\n" +
    "function findItem(id) { return items[id] ? { item: items[id] } : null; }\n" +
    block("  function shiftISO(", "  function openDateMenu(") +
    "return { shiftISO, setDueMany, items, toasts, undo: function () { undoFn(); }, saved: function () { return saved; } };")(today);
}

test("quick dates count from today, a month keeps to the month's last day", () => {
  const R = make("2026-01-31");
  assert.equal(R.shiftISO(0, 0), "2026-01-31");
  assert.equal(R.shiftISO(1, 0), "2026-02-01");
  assert.equal(R.shiftISO(7, 0), "2026-02-07");
  assert.equal(R.shiftISO(0, 1), "2026-02-28");
  assert.equal(make("2026-12-27").shiftISO(0, 1), "2027-01-27");
});

test("sets the date on every selected task and Undo puts each one back", () => {
  const R = make("2026-12-27");
  const a = { id: "a", due: "2026-12-01" }, b = { id: "b" }, c = { id: "c", due: "2026-12-30" };
  Object.assign(R.items, { a, b, c });
  const n = R.setDueMany([{ item: a }, { item: b }, { item: c }], "2026-12-30");
  assert.equal(n, 2, "a task that already has the date is not touched");
  assert.deepEqual([a.due, b.due, c.due], ["2026-12-30", "2026-12-30", "2026-12-30"]);
  assert.equal(c.fm, undefined);
  assert.equal(R.toasts[0][1], true, "toast offers Undo");
  R.undo();
  assert.equal(a.due, "2026-12-01");
  assert.equal("due" in b, false);
  assert.equal(c.due, "2026-12-30");
});

test("no date clears it; nothing to change saves nothing", () => {
  const R = make("2026-12-27");
  const a = { id: "a", due: "2026-12-01" }, b = { id: "b" };
  Object.assign(R.items, { a, b });
  assert.equal(R.setDueMany([{ item: a }, { item: b }], ""), 1);
  assert.equal("due" in a, false);
  const before = R.saved();
  assert.equal(R.setDueMany([{ item: b }], ""), 0);
  assert.equal(R.saved(), before);
});
