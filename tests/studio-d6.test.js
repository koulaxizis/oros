// STUDIO-DAW D2 + D6: editing helpers in studio/core.js, the mixer module,
// and the wiring in studio.js / index.html / fx.js.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const C = require("../studio/core.js");

const ROOT = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const P = "ptest0001";
const clip = (id, t, at, len, o) => Object.assign({ id, m: 1, p: P, t, s: "ssrc00001", at, off: 0, len, gain: 0, fi: 0, fo: 0 }, o || {});

test("grids: bar, beat, eighths and sixteenths", () => {
  assert.deepStrictEqual(C.GRIDS, ["bar", "beat", "8", "16"]);
  assert.strictEqual(C.gridStep(120, 4, "bar"), 2);
  assert.strictEqual(C.gridStep(120, 4, "beat"), 0.5);
  assert.strictEqual(C.gridStep(120, 4, "8"), 0.25);
  assert.strictEqual(C.gridStep(120, 4, "16"), 0.125);
  assert.strictEqual(C.gridStep(120, 4, "off"), 0);
  assert.strictEqual(C.snap(0.3, 120, 4, "16"), 0.25);
  assert.strictEqual(C.snap(0.3, 120, 4, "off"), 0.3);
});

test("crossfades: an overlap fades both clips over it, only where a moved clip is", () => {
  const a = clip("caaaaaa01", "taaaaaa01", 0, 2), b = clip("caaaaaa02", "taaaaaa01", 1.5, 2);
  const out = C.crossfades([a, b], ["caaaaaa02"]);
  const by = {}; out.forEach(c => { by[c.id] = c; });
  assert.strictEqual(by.caaaaaa01.fo, 0.5);
  assert.strictEqual(by.caaaaaa02.fi, 0.5);
  assert.deepStrictEqual(C.crossfades([a, b], []), [], "nothing moved: nothing changes");
  // other tracks, clips that only touch and one inside the other are left alone
  assert.deepStrictEqual(C.crossfades([a, clip("caaaaaa03", "taaaaaa02", 1, 2)], ["caaaaaa03"]), []);
  assert.deepStrictEqual(C.crossfades([a, clip("caaaaaa04", "taaaaaa01", 2, 1)], ["caaaaaa04"]), []);
  assert.deepStrictEqual(C.crossfades([a, clip("caaaaaa05", "taaaaaa01", 0.5, 1)], ["caaaaaa05"]), []);
  // MIDI clips have no fades
  const m = Object.assign(clip("caaaaaa06", "taaaaaa01", 1, 2), { n: [] }); delete m.s;
  assert.deepStrictEqual(C.crossfades([a, m], ["caaaaaa06"]), []);
});

test("ripple moves later clips up, never before the cut", () => {
  const l = [clip("caaaaaa01", "t1aaaaaaa", 0, 1), clip("caaaaaa02", "t1aaaaaaa", 3, 1), clip("caaaaaa03", "t1aaaaaaa", 5, 1)];
  const out = C.ripple(l, 3, 2);
  assert.deepStrictEqual(out.map(c => [c.id, c.at]), [["caaaaaa02", 3], ["caaaaaa03", 3]]);
  assert.deepStrictEqual(C.ripple(l, 3, 0), []);
});

test("slip moves the sound inside the clip within the file", () => {
  const c = clip("caaaaaa01", "taaaaaa01", 2, 1, { off: 1 });
  assert.strictEqual(C.slip(c, 0.5, 4).off, 0.5);
  assert.strictEqual(C.slip(c, 5, 4).off, 0, "not before the file's start");
  assert.strictEqual(C.slip(c, -9, 4).off, 3, "not past its end");
  assert.strictEqual(C.slip(Object.assign({}, c, { r: 2 }), 0.25, 4).off, 0.5, "playrate counts");
  assert.strictEqual(C.slip(Object.assign({}, c, { lp: 1 }), -3.5, 4).off, 0.5, "a loop wraps");
  assert.strictEqual(c.at, 2);
});

test("setFade keeps the fades inside the clip", () => {
  const c = clip("caaaaaa01", "taaaaaa01", 0, 2, { fo: 1.5 });
  const n = C.setFade(c, "fi", 1);
  assert.strictEqual(n.fi, 1);
  assert.strictEqual(n.fo, 1);
  assert.strictEqual(C.setFade(c, "fi", 9).fi, 2);
  assert.strictEqual(C.setFade(c, "fo", -1).fo, 0);
});

test("glue: MIDI clips always, audio pieces of one file in a row", () => {
  const m1 = { id: "caaaaaa01", m: 1, p: P, t: "taaaaaa01", at: 0, off: 0, len: 1, gain: 0, fi: 0, fo: 0, n: [[60, 0.5, 0.25, 100], [62, 1.5, 0.2, 90]] };
  const m2 = { id: "caaaaaa02", m: 1, p: P, t: "taaaaaa01", at: 2, off: 1, len: 1, gain: 0, fi: 0, fo: 0, n: [[64, 1.25, 0.5, 80]] };
  const g = C.glue([m2, m1], "cglued0001");
  assert.strictEqual(g.at, 0); assert.strictEqual(g.len, 3); assert.strictEqual(g.off, 0);
  assert.deepStrictEqual(g.n, [[60, 0.5, 0.25, 100], [64, 2.25, 0.5, 80]], "only the notes that play, at their place");
  const a = clip("caaaaaa03", "taaaaaa01", 0, 1, { off: 0 }), b = clip("caaaaaa04", "taaaaaa01", 1, 1, { off: 1, fo: 0.2 });
  const ga = C.glue([a, b], "cglued0002");
  assert.strictEqual(ga.len, 2); assert.strictEqual(ga.fo, 0.2); assert.strictEqual(ga.s, "ssrc00001");
  assert.strictEqual(C.glue([a, Object.assign({}, b, { off: 1.5 })], "x"), null, "not the next piece of the file");
  assert.strictEqual(C.glue([a, Object.assign({}, b, { gain: 3 })], "x"), null, "other settings");
  assert.strictEqual(C.glue([a, Object.assign({}, b, { t: "tother0001" })], "x"), null, "other track");
  assert.strictEqual(C.glue([a], "x"), null);
  assert.ok(C.normClip(Object.assign({}, g, { id: "cglued0001" })), "the glued MIDI clip is a valid clip");
});

test("normalizeGain brings the peak to the target within the gain range", () => {
  assert.strictEqual(C.normalizeGain(0.5, 0), 6);
  assert.strictEqual(C.normalizeGain(1, 0), 0);
  assert.strictEqual(C.normalizeGain(0.001, 0), 12, "up to +12 dB");
  assert.strictEqual(C.normalizeGain(0, 0), null);
});

test("take FX keys reach the clip in fx.js and studio.js", () => {
  const fx = read("studio/fx.js"), st = read("studio/studio.js");
  assert.match(fx, /\/\^kc\/\.test\(key\)/);
  assert.match(fx, /C\.MAX_TAKE_FX : C\.MAX_FX/);
  assert.match(st, /FX\.open\("k" \+ selClip\)/);
});

test("the mixer is loaded on first use and its strips change the song through the host", () => {
  const st = read("studio/studio.js"), mx = read("studio/mixer.js"), html = read("studio/index.html");
  assert.match(st, /lazyScript\("mixer\.js", "StudioMixer"\)/);
  assert.ok(!/src="mixer\.js/.test(html), "no script tag: it loads when opened");
  assert.match(html, /<section id="mixer" hidden/);
  assert.match(html, /id="mix-btn"/);
  assert.match(st, /\{ id: "mixer", g: "vw", k: \["Ctrl\+M"\], run: function \(\) \{ toggleMixer\(\); \} \}/);   // R2: Ctrl+M is an action
  ["setTrack", "setProject", "setChain"].forEach(k => assert.match(mx, new RegExp("host\\." + k + "\\(")));
  assert.ok(!/innerHTML\s*=\s*[^"\s]/.test(mx), "the mixer builds DOM nodes, no HTML strings");
  // it runs in node without a window (module shape)
  const box = {};
  new Function("window", mx)(box);
  assert.strictEqual(typeof box.StudioMixer, "function");
});

test("every new string has EN and EL", () => {
  const st = read("studio/studio.js");
  const keys = ["mx.title", "mx.send", "mx.noMove", "ed.keys", "ed.glue", "ed.noGlue", "it.rate", "fade.s", "snap.16"];
  keys.forEach(k => {
    const n = st.split('"' + k + '":').length - 1;
    assert.strictEqual(n, 2, k + " in both languages");
  });
});
