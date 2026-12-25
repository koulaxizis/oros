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

test("a Gate rule keeps its mark until edited, and one press turns them all on", () => {
  const C = require("../automations/core.js");
  const r = { name: "R", on: false, src: "gate", when: { t: "day", at: "09:00", wd: [] }, do: [{ a: "notify", text: "x" }] };
  let d = C.put(C.empty(), r, 1000).data;
  d = C.put(d, Object.assign({}, r, { name: "S" }), 1100).data;
  assert.ok(d.rules.every((x) => x.src === "gate" && !x.on));
  assert.equal(C.normalize({ rules: [Object.assign({ id: "z", m: 1 }, r, { src: "evil" })] }).rules[0].src, undefined);
  const app = fs.readFileSync(path.join(__dirname, "..", "automations", "app.js"), "utf8");
  assert.match(app, /r\.src === "gate" && !r\.on/);
  assert.match(app, /toast\(t\("gate\.done"/);       // with an undo
});
