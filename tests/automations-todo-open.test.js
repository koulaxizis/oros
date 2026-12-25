// Β7 (automations survey, Frigoplus; Chris 2026-12-25): todo.open, a
// To-Do task still open some days after it was made.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const C = require("../automations/core.js");

const DAY = 86400000;
const NOW = Date.parse("2026-12-25T12:00:00Z");
const idAt = (t, tail = "abcde") => t.toString(36) + tail;

test("todo.open keeps 1-365 days, default 7", () => {
  assert.deepEqual(C.cleanWhen({ t: "event", ev: "todo.open" }), { t: "event", ev: "todo.open", days: 7 });
  assert.equal(C.cleanWhen({ t: "event", ev: "todo.open", days: 30 }).days, 30);
  assert.equal(C.cleanWhen({ t: "event", ev: "todo.open", days: 400 }).days, 7);
  assert.equal(C.cleanWhen({ t: "event", ev: "todo.open", days: 3, word: "Frigoplus" }).word, "Frigoplus");
  assert.equal(C.whenText({ t: "event", ev: "todo.open", days: 5 }, "el"), "Όταν μια εργασία είναι ακόμη ανοιχτή 5 μέρες μετά στο To-Do");
});

test("a task's age comes from its id; ids that do not say it never count", () => {
  assert.equal(C.todoMade(idAt(NOW - 3 * DAY), NOW), NOW - 3 * DAY);
  assert.equal(C.todoMade("gtasks-123", NOW), 0);
  assert.equal(C.todoMade(idAt(NOW + 5 * DAY), NOW), 0);           // from the future
  assert.equal(C.todoMade(idAt(Date.parse("2010-01-01")), NOW), 0);  // too old to be a uid
  assert.equal(C.todoMade(42, NOW), 0);
});

test("only open, plain tasks at least a day old, oldest first", () => {
  const data = { lists: [
    { id: "l1", name: "Frigoplus", items: [
      { id: idAt(NOW - 10 * DAY), text: "Προσφορά ψυγείων", done: false },
      { id: idAt(NOW - 20 * DAY, "zzzzz"), text: "done one", done: true },
      { id: idAt(NOW - 9 * DAY, "rrrrr"), text: "every week", recurrence: { every: 7 } },
      { id: idAt(NOW - 2 * 3600000), text: "today" },
      { id: "imported-1", text: "imported" }
    ] },
    { id: "l2", name: "Home", items: [{ id: idAt(NOW - 30 * DAY), text: "Βάψιμο" }] }
  ] };
  const out = C.todoOpenList(data, NOW);
  assert.deepEqual(out, [
    { key: "todoopen:" + idAt(NOW - 30 * DAY), text: "Home \u00b7 Βάψιμο", n: 30 },
    { key: "todoopen:" + idAt(NOW - 10 * DAY), text: "Frigoplus \u00b7 Προσφορά ψυγείων", n: 10 }
  ]);
  assert.deepEqual(C.todoOpenList(null, NOW), []);
  assert.deepEqual(C.todoOpenList({ lists: "x" }, NOW), []);
});

test("a rule runs once the task has been open its days, and the word picks the list", () => {
  const rule = C.cleanRule({ id: "r1", name: "Ξέχασες", on: true, m: 1, when: { t: "event", ev: "todo.open", days: 7, word: "Frigoplus" },
    "do": [{ a: "notify", text: "{text}" }] });
  const sig = (n, text) => ({ kind: "event", name: "todo.open", key: "todoopen:x", text, n });
  assert.equal(C.matches(rule, sig(6, "Frigoplus · a"), NOW), null);
  const k = C.matches(rule, sig(7, "Frigoplus · a"), NOW);
  assert.ok(k);
  assert.equal(C.matches(rule, sig(12, "Frigoplus · a"), NOW), k, "the same run key: it runs once per task");
  assert.equal(C.matches(rule, sig(12, "Home · a"), NOW), null);
});

test("the host, the editor and the Assistant know todo.open", () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  const host = read("automations/host.js");
  assert.match(host, /todo\\.open\$/);
  assert.match(host, /C\.todoOpenList\(readJSON\("oros-todo-data"\), now\)/);
  const app = read("automations/app.js");
  assert.match(app, /ev === "event\.ahead" \|\| ev === "todo\.open"/);
  assert.ok((app.match(/"f\.daysOpen"/g) || []).length >= 2, "EN + EL");
  assert.match(read("automations/index.html"), /id="days-lbl"/);
  const as = read("assistant/core.js");
  assert.match(as, /"todo\.open"\]/);
  assert.match(as, /days_open: \{ type: "number"/);
  assert.match(as, /wn\.event === "todo\.open" && wn\.days_open !== undefined/);
});
