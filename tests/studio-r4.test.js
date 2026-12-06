// STUDIO-DAW R4: stretch markers in audio clips (REAPER's), warp to grid.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "studio/core.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, (msg || "") + " " + a + " ≠ " + b);

test("normSm: sorted, both times growing, capped; normClip keeps sm only on audio", () => {
  assert.deepEqual(C.normSm([[2, 2.5], [1, 1], [1.005, 3], "x", [3, 2.504]]), [[1, 1], [2, 2.5]]);
  assert.equal(C.normSm(Array.from({ length: 100 }, (_, i) => [i, i])).length, C.MAX_SM);
  const a = C.normClip({ id: "caud0001", m: 1, p: "pabc0001", t: "taaa0001", at: 0, off: 0, len: 4, s: "saaa0001", sm: [[1, 1.5]] });
  assert.deepEqual(a.sm, [[1, 1.5]]);
  const m = C.normClip({ id: "cmid0001", m: 1, p: "pabc0001", t: "taaa0001", at: 0, off: 0, len: 4, n: [], sm: [[1, 1.5]] });
  assert.equal(m.sm, undefined);
});

test("warpMap and warpInv are each other's inverse; the ends shift, the middle stretches", () => {
  const sm = [[1, 1], [2, 3]];                    // file 1..2 plays over warped 1..3 (half speed)
  near(C.warpMap(sm, 0.5), 0.5); near(C.warpMap(sm, 2), 1.5); near(C.warpMap(sm, 4), 3);
  for (const q of [0, 0.7, 1.3, 2.9, 5]) near(C.warpInv(sm, C.warpMap(sm, q)), q, "q " + q);
  near(C.warpDur({ sm }, 4), 5, "4 s of file last 5 s");
  assert.equal(C.warpDur({}, 4), 4);
  const segs = C.warpSegs(sm, 4);
  assert.deepEqual(segs.map((s) => [s.q, s.p, s.rate]), [[0, 0, 1], [1, 1, 0.5], [3, 2, 1]]);
  const early = C.warpSegs([[1, 0.5]], 4);       // the first marker moved earlier: the file's start is left out
  assert.deepEqual(early.map((s) => [s.q, s.p, s.rate]), [[0, 0.5, 1]]);
});

test("addSm, moveSm and smQuantize", () => {
  const c = { at: 10, off: 0, len: 4, r: 1 };
  assert.deepEqual(C.addSm(c, 1), [[1, 1]]);
  const two = C.addSm(Object.assign({}, c, { sm: [[1, 1]] }), 3);
  assert.deepEqual(two, [[1, 1], [3, 3]]);
  assert.deepEqual(C.moveSm(two, 0, 5), [[1, 2.99], [3, 3]], "kept before its neighbour");
  assert.deepEqual(C.moveSm(two, 1, 1.5), [[1, 1], [3, 1.5]]);
  const sm = C.smQuantize(c, [11.1, 12.95], (t) => Math.round(t), 100);
  assert.deepEqual(sm, [[0, 0], [1.1, 1], [2.95, 3], [4, 4]]);
  const half = C.smQuantize(c, [11.1], (t) => Math.round(t), 50);
  near(half[1][1], 1.05);
});

test("Studio: handles, the drag, W, the clip menu, warp to grid, reverse drops markers, strings, help", () => {
  const js = read("studio/studio.js"), html = read("studio/index.html"), de = read("i18n/de/studio.js"), sx = read("studio/stretch.js");
  assert.match(sx, /function renderWarp\(buf, segs, wdur, rate, semis, o\)/);
  assert.match(js, /SS\.renderWarp\(src, C\.pitchSegs\(C\.warpSegs\(c\.sm, src\.duration\), c\.ep, C\.warpDur\(c, src\.duration\), c\.st \|\| 0\), C\.warpDur\(c, src\.duration\)/);
  assert.match(js, /\{ id: "smAdd", g: "cl", k: \["W"\]/);
  assert.match(js, /if \(field === "rv" && \(n\.sm \|\| n\.ev \|\| n\.ep\)\) \{ delete n\.sm;/);
  assert.match(js, /var sm = C\.smQuantize\(c, trState\.hits\[c\.id\]/);
  assert.ok(html.includes('id="tx-warp"'));
  for (const k of ["sm.handle", "sm.dropped", "sm.none", "sm.added", "sm.cleared", "sm.removed", "sm.quant", "sm.quantDone", "ac.smAdd", "ac.smClear"]) {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  }
  assert.ok(read("studio/help.en.txt").includes("## Stretch markers"));
  assert.ok(read("studio/help.el.txt").includes("## Δείκτες stretch"));
  assert.ok(read("i18n/de/help/studio.txt").includes("## Stretch-Marker"));
});
