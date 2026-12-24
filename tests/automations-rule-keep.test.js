// RULE-KEEP (Chris 2026-12-24): rules proposed through orOS Gate are
// saved at once in the list, off, so many arrive together.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

test("the host saves a proposed rule off and drops outward allow marks", () => {
  const h = read("automations/host.js");
  assert.match(h, /addOff: function \(raw\) \{/);
  assert.match(h, /draft\.on = false;/);
  assert.match(h, /delete a\.ok;/);
  assert.match(h, /if \(!res\.rule \|\| res\.rule\.on\) return "";/);
});

test("Gate's propose_rule saves through addOff and says so", () => {
  const a = read("assistant/assistant.js");
  assert.match(a, /typeof AH\.addOff === "function"/);
  assert.match(a, /Saved in Automations, turned off/);
});

test("put keeps a rule off and gives it a fresh id each time", () => {
  const C = require("../automations/core.js");
  const r = { name: "R", on: false, when: { t: "day", at: "09:00", wd: [] }, do: [{ a: "notify", text: "x" }] };
  let d = C.empty();
  const a = C.put(d, r, 1000); d = a.data;
  const b = C.put(d, r, 2000); d = b.data;
  assert.notEqual(a.rule.id, b.rule.id);
  assert.equal(d.rules.length, 2);
  assert.ok(d.rules.every((x) => x.on === false));
});
