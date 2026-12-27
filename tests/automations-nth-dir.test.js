// Automations: "the first Thursday of the month" (NTH-1) and a bridge
// rule that names its watched folder (DIR-1), both for the 2026-12-24
// final rule list. Run: node --test tests/automations-nth-dir.test.js
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const C = require("../automations/core.js");

const NOW = new Date(2026, 11, 24, 12, 0).getTime();
const mk = (when) => C.put(C.empty(), { name: "R", on: true, when, do: [{ a: "notify", text: "x" }] }, NOW - 1000).rule;

test("nth weekday is kept and bad ones are dropped", () => {
  assert.deepEqual(C.cleanWhen({ t: "month", at: "10:00", nth: 1, wdn: 4 }), { t: "month", at: "10:00", nth: 1, wdn: 4 });
  assert.deepEqual(C.cleanWhen({ t: "month", at: "10:00", nth: -1, wdn: 1 }), { t: "month", at: "10:00", nth: -1, wdn: 1 });
  assert.equal(C.cleanWhen({ t: "month", at: "10:00", nth: 5, wdn: 4 }), null);
  assert.equal(C.cleanWhen({ t: "month", at: "10:00", nth: 0, wdn: 4 }), null);
  assert.equal(C.cleanWhen({ t: "month", at: "10:00", nth: 1, wdn: 7 }), null);
  assert.equal(C.cleanWhen({ t: "month", at: "10:00", nth: 1 }), null);
  assert.deepEqual(C.cleanWhen({ t: "month", at: "10:00", md: 5 }), { t: "month", at: "10:00", md: 5 }, "a plain day still works");
});

test("the first Thursday and the last Monday fall on the right days", () => {
  const first = { t: "month", at: "10:00", nth: 1, wdn: 4 };
  // January 2027: Fri 1st, so the first Thursday is the 7th.
  assert.equal(C.nextAt(first, NOW), new Date(2027, 0, 7, 10, 0).getTime());
  assert.equal(C.nextAt(first, new Date(2027, 0, 7, 11, 0).getTime()), new Date(2027, 1, 4, 10, 0).getTime());
  const lastMon = { t: "month", at: "09:00", nth: -1, wdn: 1 };
  assert.equal(C.nextAt(lastMon, NOW), new Date(2026, 11, 28, 9, 0).getTime());
  const third = { t: "month", at: "09:00", nth: 3, wdn: 6 };
  assert.equal(C.nextAt(third, NOW), new Date(2027, 0, 16, 9, 0).getTime());
});

test("a rule on the first Thursday runs once on that day", () => {
  const r = mk({ t: "month", at: "10:00", nth: 1, wdn: 4 });
  const at = new Date(2027, 0, 7, 10, 5).getTime();
  const d = C.due(r, at, "", 0);
  assert.ok(d, "due");
  assert.equal(C.due(r, at, d.key, 0), null, "not twice");
  assert.equal(C.due(r, new Date(2027, 0, 14, 10, 5).getTime(), "", 0), null, "not the second Thursday");
});

test("the words say which day, in both languages", () => {
  assert.equal(C.whenText({ t: "month", at: "10:00", nth: 1, wdn: 4 }, "en").indexOf("Every first Thursday of the month"), 0);
  assert.equal(C.whenText({ t: "month", at: "10:00", nth: 1, wdn: 4 }, "el").indexOf("Κάθε πρώτη Πέμπτη του μήνα"), 0);
  assert.equal(C.whenText({ t: "month", at: "10:00", nth: -1, wdn: 6 }, "el").indexOf("Κάθε τελευταίο Σάββατο του μήνα"), 0);
});

test("a bridge rule with a folder takes only files from that folder", () => {
  const r = mk({ t: "event", ev: "bridge.pdf", dir: "C:\\Users\\koula\\Documents\\Τιμολόγια\\" });
  assert.ok(r && r.when.dir, "kept");
  const sig = { kind: "event", name: "bridge.pdf", key: "bridge:0123456789abcdef", text: "a.pdf", dir: "c:/users/koula/documents/τιμολόγια" };
  assert.ok(C.matches(r, sig, NOW), "same folder, other slashes and case");
  assert.ok(C.matches(r, Object.assign({}, sig, { dir: "C:\\Users\\koula\\Documents\\Τιμολόγια\\2027" }), NOW), "a folder below");
  assert.equal(C.matches(r, Object.assign({}, sig, { dir: "C:\\Users\\koula\\Documents\\Τιμολόγια παλιά" }), NOW), null, "a folder with a longer name");
  assert.equal(C.matches(r, Object.assign({}, sig, { dir: "C:\\Users\\koula\\Documents\\Χειρόγραφα" }), NOW), null);
  assert.equal(C.matches(r, Object.assign({}, sig, { dir: undefined }), NOW), null, "no folder said: no match");
  const any = mk({ t: "event", ev: "bridge.pdf" });
  assert.ok(C.matches(any, Object.assign({}, sig, { dir: undefined }), NOW), "a rule without a folder takes any");
  assert.equal(C.cleanWhen({ t: "event", ev: "webhook.in", dir: "C:\\x" }).dir, undefined, "only bridge rules keep a folder");
  assert.match(C.whenText(r.when, "el"), /στο C:\\Users/);
});

test("the shell hands the bridge folder to the rules; Gate can say both", () => {
  const host = fs.readFileSync(path.join(__dirname, "..", "automations", "host.js"), "utf8");
  assert.match(host, /sig\.dir = ref\.folder/);
  const br = fs.readFileSync(path.join(__dirname, "..", "automations", "bridge.js"), "utf8");
  assert.match(br, /folder: file\.sub \? file\.folder \+ "\/" \+ file\.sub : file\.folder[,}]/);
  const A = require("../assistant/core.js");
  const src = fs.readFileSync(path.join(__dirname, "..", "assistant", "core.js"), "utf8");
  assert.match(src, /week_of_month/);
  assert.match(src, /when\.dir = wn\.folder/);
  assert.ok(A);
});

test("Gate's propose_rule makes both into a rule", () => {
  global.OrosAutomationsCore = C;
  const A = require("../assistant/core.js");
  const a = A.normRule({ name: "N", when: { type: "month", at: "10:00", week_of_month: 1, weekday: 4 }, steps: [{ "do": "notify", text: "x" }] });
  assert.ok(a.ok);
  assert.deepEqual(a.rule.when, { t: "month", at: "10:00", nth: 1, wdn: 4 });
  const b = A.normRule({ name: "I", when: { type: "event", event: "bridge.pdf", folder: "C:\\Users\\k\\Documents\\Τιμολόγια" }, steps: [{ "do": "notify", text: "x" }] });
  assert.ok(b.ok);
  assert.equal(b.rule.when.dir, "C:\\Users\\k\\Documents\\Τιμολόγια");
  assert.equal(A.normRule({ name: "B", when: { type: "month", at: "10:00", week_of_month: 6, weekday: 4 }, steps: [{ "do": "notify", text: "x" }] }).ok, false);
});
