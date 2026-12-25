// Automations FIRST-STEPS (AUTO-START): three example rules, off.
// Run: node --test tests/automations-starters.test.js
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../automations/core.js");

test("an empty list gets the three starters, off and untouched", () => {
  const d = C.seedStarters(C.empty(), "el");
  assert.deepEqual(d.rules.map((r) => r.id).sort(), ["starter-invoice-overdue", "starter-mail-todo", "starter-morning"]);
  d.rules.forEach((r) => { assert.equal(r.on, false); assert.equal(r.m, 1); assert.ok(C.isStarter(r)); });
  assert.deepEqual(d.rules.map((r) => r.when.t).sort(), ["day", "event", "notice"]);
  assert.equal(C.find(d, "starter-mail-todo").when.word, "επείγον");
});

test("a list that ever held a rule gets none", () => {
  const own = C.put(C.empty(), { name: "Mine", when: { t: "open" }, do: [{ a: "open", app: "today" }] }, 100).data;
  assert.equal(C.seedStarters(own, "en").rules.length, 1);
  const gone = C.remove(own, own.rules[0].id, 200);
  assert.equal(C.seedStarters(gone, "en").rules.length, 0);
});

test("seeding twice, or on two devices, gives one of each (merge stays symmetric)", () => {
  const a = C.seedStarters(C.empty(), "en"), b = C.seedStarters(C.empty(), "el");
  assert.equal(C.seedStarters(a, "en").rules.length, 3);
  assert.equal(C.serialize(C.merge(a, b)), C.serialize(C.merge(b, a)));
  assert.equal(C.merge(a, b).rules.length, 3);
});

test("a delete or an edit elsewhere beats a device that seeds later", () => {
  const seeded = C.seedStarters(C.empty(), "en");
  const del = C.remove(seeded, "starter-morning", 1000);
  const fresh = C.seedStarters(C.empty(), "en");            // a device that has not synced yet
  assert.equal(C.find(C.merge(del, fresh), "starter-morning"), null);
  const on = C.setOn(seeded, "starter-mail-todo", true, 2000);
  const r = C.find(C.merge(fresh, on), "starter-mail-todo");
  assert.equal(r.on, true);
  assert.equal(C.isStarter(r), false);                       // touched: no longer an example
});
