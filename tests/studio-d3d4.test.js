// STUDIO-DAW D3 + D4: effect slots (wet/dry, A/B), the effects browser,
// automation shapes, thinning and recorded moves.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const C = require("../studio/core.js");

const ROOT = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");

test("a slot keeps its wet share and its A/B settings; defaults write nothing", () => {
  const [a] = C.normFx([{ u: "faaaaaa01", id: "gain", on: true, s: { 1: 2 }, wd: 40, b: { 1: -3, 99: 1 }, ab: 1 }]);
  assert.strictEqual(a.wd, 40);
  assert.deepStrictEqual(a.b, { 1: -3 });
  assert.strictEqual(a.ab, 1);
  const [b] = C.normFx([{ u: "faaaaaa02", id: "gain", on: true, s: {}, wd: 100, b: {}, ab: 1 }]);
  assert.ok(!("wd" in b) && !("b" in b) && !("ab" in b), "100 % wet and an empty B are not written");
  assert.strictEqual(C.normFx([{ u: "faaaaaa03", id: "gain", s: {}, wd: -5 }])[0].wd, 0);
});

test("the chain processor blends a slot with what came in", () => {
  const w = read("studio/fxchain.worklet.js");
  assert.match(w, /case "mix": if \(s\) s\.mix = mixOf\(m\.v\)/);
  assert.match(w, /a0\[i\] = a0\[i\] \* wet \+ d0\[i\] \* dw/);
  assert.match(read("studio/fx.js"), /mix: x\.wd != null \? x\.wd \/ 100 : 1/);
});

test("point shapes: square holds, slow start and slow end bend; older points stay straight", () => {
  assert.deepStrictEqual(C.normAuto([{ k: "pan", p: [[0, 0, 2], [1, 10, 7]] }], [])[0].p, [[0, 0, 2], [1, 10]]);
  assert.strictEqual(C.autoValueAt([[0, 0], [1, 10]], 0.5), 5);
  assert.strictEqual(C.autoValueAt([[0, 0, 1], [1, 10]], 0.5), 0);
  assert.strictEqual(C.autoValueAt([[0, 0, 2], [1, 10]], 0.5), 2.5);
  assert.strictEqual(C.autoValueAt([[0, 0, 3], [1, 10]], 0.5), 7.5);
  const sq = C.autoEvents([[0, 0, 1], [1, 10]], 0, 2);
  assert.deepStrictEqual(sq.map(e => [e.at, e.v, e.ramp]), [[0, 0, false], [1, 10, false], [2, 10, true]], "square: a jump at the next point");
  const cv = C.autoEvents([[0, 0, 2], [1, 8]], 0, 1.5);
  assert.ok(cv.length > 4, "a curve is played as straight pieces");
  cv.forEach(e => assert.ok(Math.abs(e.v - C.autoValueAt([[0, 0, 2], [1, 8]], e.at)) < 1e-9, "every piece is on the curve"));
});

test("thinning keeps the line within the tolerance and never past the point limit", () => {
  const pts = [];
  for (let i = 0; i < 1000; i++) pts.push([i * 0.01, Math.round(Math.sin(i / 50) * 300) / 10]);
  const thin = C.thinPoints(pts, 0.005, "vol");
  assert.ok(thin.length < 120 && thin.length <= C.MAX_PTS);
  assert.deepStrictEqual(thin[0], pts[0]);
  assert.deepStrictEqual(thin[thin.length - 1], pts[pts.length - 1]);
  pts.forEach(q => assert.ok(Math.abs(C.autoValueAt(thin, q[0]) - q[1]) <= 0.005 * 66 + 1e-6));
  assert.deepStrictEqual(C.thinPoints([[0, 1], [1, 1], [2, 1]], 0.01, "vol"), [[0, 1], [2, 1]]);
});

test("recorded moves replace the lane where they were made, touch goes back after", () => {
  const lane = [[0, -10], [10, 0]];
  const out = C.recordInto(lane, [[2, -3], [3, -2]], 2, 3, true, "vol");
  assert.deepStrictEqual(out, [[0, -10], [2, -3], [3, -2], [3.05, -7], [10, 0]]);
  assert.deepStrictEqual(C.recordInto(lane, [[2, -3]], 2, 9, false, "vol"), [[0, -10], [2, -3], [10, 0]], "write: no way back");
  assert.deepStrictEqual(C.recordInto([], [[1, 4]], 1, 1, true, "pan"), [[1, 4]], "a new lane");
});

test("browser, chain actions and automation modes are wired", () => {
  const st = read("studio/studio.js"), fx = read("studio/fx.js"), html = read("studio/index.html"), b = read("studio/fxbrowser.js");
  assert.match(st, /lazyScript\("fxbrowser\.js", "StudioFxBrowser"\)/);
  assert.ok(!/src="fxbrowser\.js/.test(html));
  ["fxb", "fxb-btn", "fx-allbp", "fx-copy", "fx-paste", "fx-save", "fx-load", "fx-lane"].forEach(id => assert.ok(html.includes('id="' + id + '"'), id));
  assert.match(fx, /format: "orosfxchain"/);
  assert.match(fx, /host\.armLane\(touched\.key, touched\.u, touched\.i\)/);
  assert.match(st, /var AMODES = \["read", "touch", "latch", "write"\]/);
  assert.match(st, /if \(playing && prefs\.amode\[tid\]\)/);
  assert.match(st, /commitAll\(\);\n    playhead = position\(\);/);
  assert.ok(!/innerHTML\s*=\s*[^"\s]/.test(b), "the browser builds DOM nodes");
  const box = {};
  new Function("window", b)(box);
  assert.strictEqual(typeof box.StudioFxBrowser, "function");
  ["fxb.title", "fxb.hint", "fx.mix", "fx.lane", "au.m.touch", "au.thin", "au.sh3"].forEach(k =>
    assert.strictEqual(st.split('"' + k + '":').length - 1, 2, k + " in EN and EL"));
});
