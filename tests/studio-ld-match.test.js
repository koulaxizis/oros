// LD-MATCH (inbox nulljsfx-20261207-lufs-1): «Match the target» in the
// Loudness window and Gate's match step.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const C = require("../studio/core.js");
const K = require("../studio/commands.js");
const root = path.join(__dirname, "..");
const PID = C.newId("p", Math.random);
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

test("matchStep moves Input Gain by the miss, clamped and rounded to 0.1 dB", () => {
  assert.deepStrictEqual(C.matchStep(0, -14, -17.26), { gain: 3.3, done: false, end: "" });
  assert.deepStrictEqual(C.matchStep(3.3, -14, -13.95), { gain: 3.3, done: true, end: "" });
  assert.deepStrictEqual(C.matchStep(2, -14, -11), { gain: -1, done: false, end: "" });
  assert.deepStrictEqual(C.matchStep(10, -14, -20), { gain: 12, done: false, end: "" });
  assert.deepStrictEqual(C.matchStep(12, -14, -16), { gain: 12, done: true, end: "hi" });
  assert.deepStrictEqual(C.matchStep(-12, -23, -20), { gain: -12, done: true, end: "lo" });
  assert.strictEqual(C.matchStep(0, -14, -Infinity).fail, true);
  assert.strictEqual(C.matchStep(0, -14, -80).fail, true);
  assert.strictEqual(C.MATCH_PASSES, 6);
});

test("matchCeil puts the ceiling at or under the true peak, True Peak on, Learn untouched", () => {
  assert.deepStrictEqual(C.matchCeil({ "1": 2, "16": 1 }, -1), { "1": 2, "2": -1, "13": 1, "16": 1 });
  assert.deepStrictEqual(C.matchCeil({ "2": -2 }, -1), { "2": -2, "13": 1 });
  assert.deepStrictEqual(C.matchCeil({}, -1.5), { "2": -1.5, "13": 1 });
  assert.deepStrictEqual(C.matchCeil({}, -9), { "2": -3, "13": 1 });
  const s = { "2": -0.3 };
  C.matchCeil(s, -1);
  assert.deepStrictEqual(s, { "2": -0.3 }, "the slot's own object is not changed");
});

test("the custom target is kept with the song, in range", () => {
  assert.deepStrictEqual(C.normLt({ i: -14, tp: -1.5 }), { i: -14, tp: -1.5 });
  assert.deepStrictEqual(C.normLt({ i: -40, tp: 2 }), { i: -24, tp: -0.1 });
  assert.strictEqual(C.normLt({ i: "x", tp: -1 }), null);
  const p = C.normProject({ id: PID, m: 1, name: "S", lt: { i: -14.04, tp: -1.5 } });
  assert.deepStrictEqual(p.lt, { i: -14, tp: -1.5 });
  assert.strictEqual("lt" in C.normProject({ id: PID, m: 1, name: "S" }), false);
});

test("Gate's match step: one command, custom needs its numbers, preview names the target", () => {
  assert.ok(K.check([{ op: "match", target: "spotify" }]).ok);
  assert.ok(!K.check([{ op: "match", target: "loud" }]).ok);
  assert.ok(!K.check([{ op: "match", target: "custom", lufs: -14 }]).ok);
  assert.ok(!K.check([{ op: "match", target: "apple" }, { op: "rename", title: "x" }]).ok);
  assert.deepStrictEqual(K.matchGoal({ target: "apple" }), { i: -16, tp: -1 });
  assert.deepStrictEqual(K.matchGoal({ target: "custom", lufs: -14, tp: -1.5 }), { i: -14, tp: -1.5 });
  const pr = { id: "pabc", m: 1, name: "Trailer", bpm: 120, sig: 4, vol: 0, loop: { on: false, a: 0, b: 0 }, fx: [] };
  const store = C.emptyData(); store.projects.push(pr);
  const out = K.preview({ docs: [{ id: "pabc", store: store }] }, ["pabc"], K.check([{ op: "match", target: "custom", lufs: -14, tp: -1.5 }]).steps);
  assert.strictEqual(out.n, 1);
  assert.strictEqual(out.per[0].name, "Trailer");
  assert.deepStrictEqual(out.notes, ["match -14 LUFS / -1.5 dBTP"]);
  const w = K.work(store, "pabc");
  assert.strictEqual(K.apply(w, { op: "match", target: "ebu" }, {}), 0, "the data copy is not changed: Studio runs it");
});

test("the Loudness window has the button, the custom fields and EN/EL/DE strings", () => {
  const html = read("studio/index.html"), js = read("studio/studio.js"), de = read("i18n/de/studio.js");
  ["ld-match", "ld-mstop", "ld-custom", "ld-ci", "ld-ctp", "ld-addbox", "ld-addyes", "ld-addno"].forEach((id) => assert.ok(html.includes('id="' + id + '"'), id));
  ["ld.match", "ld.matchAdd", "ld.matchDone", "ld.matchHi", "ld.matchLo", "ld.t.custom", "ld.v.cUp"].forEach((k) => {
    assert.strictEqual(js.split('"' + k + '":').length - 1, 2, k + " EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " DE");
  });
  assert.ok(/LD_TARGETS = \[[^\]]*"custom"/.test(js));
  assert.ok(read("studio/help.en.txt").includes("`Match the target`"));
  assert.ok(read("studio/help.el.txt").includes("`Ταίριαξε στον στόχο`"));
  ["ed.op.match", "ed.v.target.custom"].forEach((k) => {
    assert.strictEqual(read("assistant/assistant.js").split('"' + k + '":').length - 1, 2, k);
    assert.ok(read("i18n/de/assistant.js").includes('"' + k + '":'), k + " DE");
  });
});
