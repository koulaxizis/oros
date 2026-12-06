// STUDIO-DAW D5: the MIDI editor at hand: controller points on MIDI
// clips, the sustain pedal, more note tools, scales, chords, and the
// wiring of the docked piano roll.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const C = require("../studio/core.js");
const N = require("../studio/notes.js");

const ROOT = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const midi = (o) => Object.assign({ id: "caaaaaa01", m: 1, p: "ptest0001", t: "taaaaaa01", at: 2, off: 0, len: 4, gain: 0, fi: 0, fo: 0, n: [[60, 0, 0.5, 100]] }, o || {});

test("controller points: kept in order, clamped, one value per time; none writes nothing", () => {
  const c = C.normClip(midi({ cc: [[1, 64, 0], [0, 64, 127], [0.5, 1, 40], [0.5, 1, 50], [0, 128, 9000], [0, 130, 1], [0, 1.5, 3]] }));
  assert.deepStrictEqual(c.cc, [[0, 64, 127], [0, 128, 8191], [0.5, 1, 50], [1, 64, 0]]);
  assert.ok(!("cc" in C.normClip(midi({ cc: [] }))));
  assert.ok(!("cc" in (C.normClip({ id: "caaaaaa02", m: 1, p: "ptest0001", t: "taaaaaa01", s: "ssrc00001", at: 0, off: 0, len: 1, gain: 0, fi: 0, fo: 0, cc: [[0, 1, 1]] }) || {})), "audio clips have none");
  assert.strictEqual(C.ccAt(c.cc, 1, 0.4), null);
  assert.strictEqual(C.ccAt(c.cc, 1, 0.6), 50);
});

test("controllers play as MIDI with each value chased to the start", () => {
  const c = C.normClip(midi({ cc: [[0, 1, 30], [0.5, 1, 50], [0, 128, -8192], [1.5, 129, 5]] }));
  const ev = C.clipCc(c, 2.7, 99);
  assert.deepStrictEqual(ev.map(e => [e.at, e.cc]), [[2.7, [0xB9, 1, 50]], [2.7, [0xE9, 0, 0]], [3.5, [0xC9, 5]]]);
  assert.deepStrictEqual(C.ccBytes(128, 0), [0xE9, 0, 64]);
});

test("the sustain pedal holds the notes it catches", () => {
  const c = C.normClip(midi({ cc: [[0, 64, 127], [1, 64, 0]] }));
  assert.strictEqual(C.clipNotes(c, 0, 99)[0].end, 3);
  assert.strictEqual(C.clipNotes(C.normClip(midi()), 0, 99)[0].end, 2.5);
});

test("split, retime and glue carry the controllers", () => {
  const c = C.normClip(midi({ cc: [[0, 1, 30], [2, 1, 90]] }));
  const [l, r] = C.splitClip(c, 3, "caaaaaa02");
  assert.deepStrictEqual(l.cc, [[0, 1, 30]]);
  assert.deepStrictEqual(r.cc, [[1, 1, 30], [2, 1, 90]], "the right half starts with the value");
  assert.deepStrictEqual(C.retimeClip(c, 2).cc, [[0, 1, 30], [4, 1, 90]]);
  const g = C.glue([l, r], "cglued0001");
  assert.deepStrictEqual(g.cc, [[0, 1, 30], [1, 1, 30], [2, 1, 90]]);
});

test("note tools: swing, humanize, legato, split, glue", () => {
  assert.deepStrictEqual(N.quantize([[60, 0.27, 0.1, 100], [60, 0.49, 0.1, 100]], [], 0, 0.25, 1, 0.5).notes.map(q => q[1]), [0.3125, 0.5]);
  let k = 0; const rnd = () => [1, 0][k++ % 2];
  const h = N.humanize([[60, 1, 0.5, 100]], [], 0.01, 8, rnd, 0);
  assert.deepStrictEqual(h.notes, [[60, 1.01, 0.5, 92]]);
  assert.deepStrictEqual(N.legato([[60, 0, 0.1, 100], [62, 0, 0.1, 100], [64, 1, 0.1, 100]], []).notes.map(q => q[2]), [1, 1, 0.1]);
  const s = N.splitNote([[60, 0, 1, 100]], 0, 0.25);
  assert.deepStrictEqual(s.notes, [[60, 0, 0.25, 100], [60, 0.25, 0.75, 100]]);
  assert.strictEqual(N.splitNote([[60, 0, 1, 100]], 0, 2), null);
  assert.deepStrictEqual(N.glueNotes(s.notes, [0, 1]).notes, [[60, 0, 1, 100]]);
  assert.strictEqual(N.glueNotes([[60, 0, 1, 100], [62, 1, 1, 100]], [0, 1]), null, "different pitches");
});

test("scales and chord names", () => {
  assert.ok(N.inScale(64, 0, "major") && !N.inScale(63, 0, "major"));
  assert.strictEqual(N.toScale(61, 0, "major"), 60);
  assert.deepStrictEqual(N.fitScale([[61, 0, 1, 100], [66, 1, 1, 100]], [], 9, "minor").notes.map(q => q[0]), [60, 65]);
  assert.deepStrictEqual(["C", "Am", "G7", "F/A", "Dm7", "Bdim", "Esus4", ""], [[60, 64, 67], [57, 60, 64], [55, 59, 62, 65], [57, 60, 65], [50, 53, 57, 60], [59, 62, 65], [52, 57, 59], [60]].map(N.chordName));
  assert.deepStrictEqual(N.chordsIn([[60, 0, 1, 100], [64, 0, 1, 100], [67, 0, 1, 100], [57, 1, 1, 100], [60, 1, 1, 100], [64, 1, 1, 100]], 0, 2, 0.5), [{ t: 0, name: "C" }, { t: 1, name: "Am" }]);
});

test("ccSweep replaces one controller's points in the swept range only", () => {
  const cc = [[0, 1, 10], [1, 1, 20], [2, 1, 30], [1, 7, 99]];
  assert.deepStrictEqual(N.ccSweep(cc, 1, 0.5, 1.5, [[1, 64]]), [[0, 1, 10], [1, 1, 64], [1, 7, 99], [2, 1, 30]]);
  assert.deepStrictEqual(N.ccSweep(cc, 1, 0, 2, []), [[1, 7, 99]]);
});

test("the docked roll, its tools and lanes are wired, with EN and EL", () => {
  const st = read("studio/studio.js"), roll = read("studio/roll.js"), html = read("studio/index.html"), rpp = read("studio/rpp.js");
  ["pr-dock", "pr-more", "pr-tools2", "pr-qs", "pr-sw", "pr-hum", "pr-leg", "pr-glue", "pr-key", "pr-scale", "pr-fit", "pr-ghost", "pr-chords", "pr-step", "pr-stepc", "pr-lane-sel"]
    .forEach(id => assert.ok(html.includes('id="' + id + '"'), id));
  assert.match(roll, /if \(dock && d\.show\) \{ d\.show\(\); host\.layout\(\); \}/);
  assert.match(st, /dialog\[open\]:not\(\.dock\)/);
  assert.match(st, /notes: withCc\(passNotes\(from, to\), from, to\)/);
  assert.match(st, /if \(q\.cc\) return q\.s < from - 1e-6 \? \[\] :/);
  assert.match(st, /Roll\.stepKey\(m\.type, m\.note, m\.vel\)/);
  assert.match(rpp, /cc\.push\(\[t, C\.CC_BEND, \(\(d2 << 7\) \| d1\) - 8192\]\)/);
  ["pr.erase", "pr.splitT", "pr.dock", "pr.hum", "pr.leg", "pr.glue", "pr.fit", "pr.step", "pr.l.bend", "pr.sc.blues", "pr.gh.track", "pr.noGlue"].forEach(k =>
    assert.strictEqual(st.split('"' + k + '":').length - 1, 2, k + " in EN and EL"));
});
