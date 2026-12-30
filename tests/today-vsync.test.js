// BR-TODAY-96: the office queue's marks (done, snooze) and the Village
// look's settings follow the person to every device through the synced
// "today" slice (today/agg.js om / vk), each entry on its own.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const A = require("../today/agg.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const NOW = Date.UTC(2026, 11, 27, 12);

test("an older slice keeps its exact bytes; om and vk appear only once used", () => {
  const d = A.normData(null);
  assert.equal(JSON.stringify(A.normData(JSON.parse(JSON.stringify(d)))), JSON.stringify(d));
  assert.ok(!("om" in d) && !("vk" in d));
  assert.equal(JSON.stringify(A.setMarks(d, { done: {}, snooze: {} }, NOW)), JSON.stringify(d), "no marks, no change");
  assert.equal(JSON.stringify(A.setVk(d, { biz: null }, NOW)), JSON.stringify(d), "unsetting nothing changes nothing");
});

test("marks: done and snooze per item; a taken-back mark stays taken back after a merge", () => {
  let pc = A.setMarks(null, { done: { a: 5, b: 7 }, snooze: { c: NOW + 864e5 } }, NOW);
  assert.deepEqual(A.marksOf(pc), { done: { a: 5, b: 7 }, snooze: { c: NOW + 864e5 } });
  // the phone got that slice, then takes «a» back and snoozes «d»
  let phone = A.setMarks(pc, { done: { b: 7 }, snooze: { c: NOW + 864e5, d: NOW + 3600e3 } }, NOW + 1000);
  // meanwhile the PC marks «e» done
  pc = A.setMarks(pc, { done: { a: 5, b: 7, e: 9 }, snooze: { c: NOW + 864e5 } }, NOW + 2000);
  const m = A.marksOf(A.merge(pc, phone)), m2 = A.marksOf(A.merge(phone, pc));
  assert.deepEqual(m, { done: { b: 7, e: 9 }, snooze: { c: NOW + 864e5, d: NOW + 3600e3 } });
  assert.deepEqual(m2, m, "the same either way");
});

test("marks: an ended snooze is not written away; bad keys and values are left out", () => {
  const d = A.setMarks(null, { snooze: { c: NOW + 1000 } }, NOW);
  assert.equal(JSON.stringify(A.setMarks(d, { snooze: {} }, NOW + 5000)), JSON.stringify(d), "it ended by itself: no upload");
  const e = A.setMarks(null, { done: { ["x".repeat(130)]: 5, ok: "5", neg: -1 }, snooze: { old: NOW - 1 } }, NOW);
  assert.ok(!("om" in e));
  assert.ok(A.OM_MAX >= 300);
});

test("Village settings: per name, newest wins, null unsets, only plain values", () => {
  let a = A.setVk(null, { biz: "Γλαρόλυκοι", decor: false, from: "08:30", bad: { x: 1 }, list: ["a", "b"], long: "x".repeat(201) }, NOW);
  assert.deepEqual(A.vkOf(a), { biz: "Γλαρόλυκοι", decor: false, from: "08:30", list: ["a", "b"] });
  const b = A.setVk(a, { biz: null }, NOW + 10);
  a = A.setVk(a, { decor: true }, NOW + 20);
  assert.deepEqual(A.vkOf(A.merge(a, b)), { decor: true, from: "08:30", list: ["a", "b"] });
  assert.deepEqual(A.vkOf(A.merge(b, a)), A.vkOf(A.merge(a, b)));
});

test("wiring: host, office marks with a one-time upload, the Village settings", () => {
  const h = read("today/host.js");
  assert.match(h, /marks: marks,\n    setMarks: setMarks,\n    vk: vk,\n    setVk: setVk,/);
  const o = read("today/office.js");
  assert.match(o, /var MARKS_UP = "oros-today-office-up";/);
  assert.match(o, /if \(H\) \{ try \{ H\.setMarks\(\{ done: m\.done, snooze: m\.snooze \}\); \} catch \(e\) \{\} \}/);
  const v = read("today/vskin.js");
  assert.match(v, /if \(H\) \{ try \{ H\.setVk\(patch\); \} catch \(e\) \{\} \}/);
});
