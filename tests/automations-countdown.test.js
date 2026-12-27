// Β9 (automations survey, Audio Works; 2026-12-25): To-Do steps counted
// back from a Base record's date.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
global.window = global.window || {};
const AC = require("../automations/core.js");
const BC = require("../base/core.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const AT = new Date(2026, 11, 25, 10).getTime();

test("dueItem counts from the record's day, else from the run's day", () => {
  assert.deepEqual(AC.dueItem("Master @-14", AT, "2027-03-10"), { text: "Master", due: "2027-02-24" });
  assert.deepEqual(AC.dueItem("Release @0", AT, "2027-03-10"), { text: "Release", due: "2027-03-10" });
  assert.deepEqual(AC.dueItem("Promo @+3", AT, "2027-02-27"), { text: "Promo", due: "2027-03-02" });
  assert.deepEqual(AC.dueItem("In a week @+7", AT, ""), { text: "In a week", due: "2027-01-01" });
  assert.deepEqual(AC.dueItem("Bad day @-1", AT, "2027-02-30"), { text: "Bad day", due: "2026-12-24" });
  assert.deepEqual(AC.dueItem("Plain", AT, "2027-03-10"), { text: "Plain" });
  assert.deepEqual(AC.dueItem("@-3", AT, ""), { text: "@-3" }, "a line that is only the mark stays as written");
  assert.deepEqual(AC.dueItem("mail me@-x", AT, ""), { text: "mail me@-x" });
});

test("a To-Do step hands To-Do the due dates", () => {
  const c = AC.call({ a: "todo", items: ["Master @-14", "Plain"] }, AT, "el", "Automations", "", "2027-03-10");
  assert.deepEqual(c.arg.addItems.items, [{ text: "Master", due: "2027-02-24" }, { text: "Plain" }]);
  const d = AC.call({ a: "todo", items: ["Master @-14"] }, AT, "el", "Automations", "");
  assert.equal(d.arg.addItems.items[0].due, "2026-12-11");
});

test("base.add carries the record's first date field", () => {
  let d = BC.addBase(BC.empty(), "Audio Works", 100, "b1");
  d = BC.addTable(d, "b1", "Releases", 110, { field: "Name", grid: "Grid", cards: "Cards" }, { t: "t1", f: "fname", v1: "v1", v2: "v2" });
  d = BC.addField(d, "t1", "Release day", "date", {}, 120, "fday");
  d = BC.addField(d, "t1", "Mix due", "date", {}, 121, "fmix");
  const a = BC.addRecord(d, "t1", { fname: "Single", fday: "2027-03-10", fmix: "2027-02-01" }, 200, "r1").data;
  const ev = BC.events(d, a);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].day, "2027-03-10");
  const b = BC.addRecord(a, "t1", { fname: "No date" }, 300, "r2").data;
  assert.equal(BC.events(a, b)[0].day, undefined);
});

test("Base, the host and To-Do pass the day on", () => {
  assert.match(read("base/app.js"), /ev\.emit\(x\.ev, x\.key, x\.text, x\.day \? \{ day: x\.day \} : null\)/);
  const host = read("automations/host.js");
  assert.match(host, /emit: function \(name, key, text, extra\)/);
  assert.match(host, /keepSaid\(rk \+ "#day", ref\.day\)/);
  assert.match(host, /saidFor\(key \+ "#day"\)/);
  const todo = read("todo/todo.js");
  assert.match(todo, /due = addDue\(x\.due\)/);
  assert.match(todo, /newItemObj\(b\.it\.text, b\.it\.due \|\| null\)/);
  assert.match(todo, /newItemObj\(it\.text, it\.due \|\| null\)/);
  assert.match(read("assistant/core.js"), /an item ending in @-14/);
});
