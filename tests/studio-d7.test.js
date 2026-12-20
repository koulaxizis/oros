// STUDIO-DAW D7: tuning voices and instruments. The pitch curve, its notes,
// TD-PSOLA (sound unchanged where nothing moves), the song's key, the
// project key that Pitch Correction follows, tuned sources and their edits.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const C = require("../studio/core.js");
const T = require("../studio/tunedsp.js");

const ROOT = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const SR = 44100;
// a sung-like tone: 12 harmonics through two formants, notes [[seconds, MIDI pitch]], vibrato ±vib semitones at 5.5 Hz
function voice(notes, vib) {
  const n = Math.round(SR * notes.reduce((s, q) => s + q[0], 0)), x = new Float32Array(n);
  let ph = 0, i = 0;
  notes.forEach(([d, m]) => {
    const N = Math.round(d * SR);
    for (let k = 0; k < N; k++, i++) {
      const hz = T.hzOf(m + (vib || 0) * Math.sin(2 * Math.PI * 5.5 * i / SR));
      ph += 2 * Math.PI * hz / SR;
      let s = 0;
      for (let h = 1; h <= 12; h++) { const f = hz * h, g = Math.exp(-Math.pow((f - 700) / 400, 2)) + 0.5 * Math.exp(-Math.pow((f - 1200) / 500, 2)) + 0.05; s += g * Math.sin(h * ph) / h; }
      x[i] = 0.3 * s * Math.min(1, k / 400, (N - k) / 400);
    }
  });
  return x;
}
function pitchBetween(tr, a, b) {
  const v = [];
  for (let f = 0; f < tr.f0.length; f++) { const s = T.secOf(tr, f); if (s > a && s < b && tr.f0[f] > 0) v.push(T.midiOf(tr.f0[f])); }
  v.sort((p, q) => p - q);
  return { med: v[v.length >> 1], spread: v[Math.floor(v.length * 0.9)] - v[Math.floor(v.length * 0.1)], n: v.length };
}

test("the pitch curve and its notes: steps are cut, a wide vibrato stays one note", () => {
  const x = voice([[0.7, 57.4], [0.7, 59.7], [0.7, 61.3], [0.7, 62]], 0.25);
  const tr = T.yin(x, SR, 0, x.length), notes = T.notesOf(tr);
  assert.strictEqual(notes.length, 4);
  [57.4, 59.7, 61.3, 62].forEach((m, i) => assert.ok(Math.abs(notes[i].m - m) < 0.08, "note " + i + " at " + notes[i].m));
  notes.forEach((bl, i) => assert.ok(Math.abs(T.secOf(tr, bl.a) - 0.7 * i) < 0.05, "note " + i + " starts at its step"));
  const wide = voice([[2, 60]], 0.6), t2 = T.yin(wide, SR, 0, wide.length);
  assert.strictEqual(T.notesOf(t2).length, 1);
  assert.deepStrictEqual(T.noteOf(440), { midi: 69, cents: 0, name: "A4" });
  assert.strictEqual(T.noteOf(442, 442).cents, 0, "the reference A4 counts");
  assert.ok(Math.abs(T.pitchOf(x.subarray(4410, 8506), SR) - T.hzOf(57.4)) < 4, "the tuner hears one buffer");
});

test("PSOLA leaves the sound as it was where nothing moves, and moves notes where asked", () => {
  const x = voice([[0.6, 57], [0.6, 60.3], [0.6, 64]], 0.3);
  const tr = T.yin(x, SR, 0, x.length), notes = T.notesOf(tr);
  const same = T.psola([x], SR, tr, T.shifts(tr, notes, []), 0, x.length)[0];
  assert.ok(same.every((v, i) => v === x[i]), "sample for sample");
  const eds = [[T.secOf(tr, notes[1].a), T.secOf(tr, notes[1].b), Math.round((60 - notes[1].m) * 100), 0, 100],
               [T.secOf(tr, notes[2].a), T.secOf(tr, notes[2].b), 100, 100, 0]];
  const y = T.psola([x, x], SR, tr, T.shifts(tr, notes, eds), 0, x.length);
  assert.strictEqual(y.length, 2);
  const t2 = T.yin(y[0], SR, 0, y[0].length);
  assert.ok(Math.abs(pitchBetween(t2, 0.1, 0.5).med - 57) < 0.1, "an unedited note stays");
  assert.ok(Math.abs(pitchBetween(t2, 0.7, 1.1).med - 60) < 0.1, "snapped to C4");
  const n3 = pitchBetween(t2, 1.3, 1.7);
  assert.ok(Math.abs(n3.med - 65) < 0.1, "a semitone up");
  assert.ok(n3.spread < 0.15, "vibrato 0 % takes the wobble out (" + n3.spread + ")");
  let unv = 0;
  for (let f = 0; f < t2.f0.length; f++) { const s = T.secOf(t2, f); if (s % 0.6 > 0.05 && s % 0.6 < 0.55 && s < 1.75 && !(t2.f0[f] > 0)) unv++; }
  assert.strictEqual(unv, 0, "no breaks inside the notes");
});

test("the song's key from its sound", () => {
  const x = voice([[0.5, 57], [0.5, 61], [0.5, 64], [0.5, 66], [0.5, 62], [0.5, 69], [0.5, 57], [0.5, 64]]);
  assert.deepStrictEqual((({ k, s }) => ({ k, s }))(T.keyOf(T.chroma(x, SR))), { k: 9, s: "major" });
  assert.strictEqual(T.keyOf(new Array(12).fill(0)), null);
});

test("the project's key, effects that follow it, tuned sources keep their edits", () => {
  const p = C.normProject({ id: "paaaaaaa1", m: 0, name: "S", bpm: 120, key: { k: 9, s: "minor" } });
  assert.deepStrictEqual(p.key, { k: 9, s: "minor" });
  assert.ok(!("key" in C.normProject({ id: "paaaaaaa1", m: 0, key: { k: 12, s: "minor" } })));
  assert.ok(!("key" in C.normProject({ id: "paaaaaaa1", m: 0, key: { k: 2, s: "lydian" } })));
  assert.deepStrictEqual(C.keyParams("pitch_correction", { k: 9, s: "minor" }), { 1: 9, 2: 2 });
  assert.deepStrictEqual(C.keyParams("harmonizer", { k: 2, s: "blues" }), { 10: 2 }, "no blues there: the scale stays");
  assert.deepStrictEqual(C.keyParams("gain", { k: 2, s: "major" }), {});
  const chain = [{ u: "f1", id: "pitch_correction", on: true, s: {} }, { u: "f2", id: "pitch_correction", on: true, s: { 1: 4, 2: 1 } }, { u: "f3", id: "gain", on: true, s: {} }];
  const a = C.followKey(chain, null, { k: 9, s: "minor" });
  assert.deepStrictEqual(a.map(x => x.s), [{ 1: 9, 2: 2 }, { 1: 4, 2: 1 }, {}], "a fresh one follows, one set by hand stays");
  const b = C.followKey(a, { k: 9, s: "minor" }, { k: 7, s: "major" });
  assert.deepStrictEqual(b[0].s, { 1: 7, 2: 1 });
  assert.strictEqual(C.followKey(b, { k: 7, s: "major" }, { k: 7, s: "major" }), b, "nothing changed: the same chain");
  const src = C.normSource({ id: "saaaaaaa2", m: 0, p: "paaaaaaa1", name: "v (tuned)", path: "/internal/Studio/audio/v-saaaaaaa2.wav", dur: 3,
    st: { of: "saaaaaaa1", k: "tuned" }, tn: [[1.2, 1.9, -30.4, 50, 250], [0.1, 0.7, 100, -5, 0], [2, 1, 0, 0, 0]] });
  assert.deepStrictEqual(src.tn, [[0.1, 0.7, 100, 0, 0], [1.2, 1.9, -30, 50, 200]]);
  assert.ok(!("tn" in C.normSource(Object.assign({}, src, { st: { of: "saaaaaaa1", k: "voice" } }))), "edits only on a tuned source");
});

test("the Tune view, the tuner and the key are wired; the heavy work is in a worker", () => {
  const st = read("studio/studio.js"), html = read("studio/index.html"), tu = read("studio/tune.js"), w = read("studio/tune.worker.js");
  assert.match(st, /lazyScript\("tunedsp\.js", "StudioTuneDsp"\)\.then\(function \(\) \{ return lazyScript\("tune\.js", "StudioTune"\); \}\)/);
  assert.ok(!/src="tune/.test(html), "loaded on first use");
  ["tune-btn", "tune-dlg", "tune-cv", "tune-apply", "tuner-dlg", "tuner-src", "tuner-a4", "key-btn", "key-dlg", "key-detect", "track-pc", "track-tuner"].forEach(id => assert.ok(html.includes('id="' + id + '"'), id));
  assert.match(w, /importScripts\("tunedsp\.js"\)/);
  assert.match(tu, /new Worker\("tune\.worker\.js\?v="/);
  assert.match(st, /put\("sources", C\.normSource\(Object\.assign\(\{\}, src, \{ st: \{ of: orig\.id, k: "tuned" \}, tn: eds \}\)\)\)/);
  assert.match(st, /if \("key" in fields && JSON\.stringify\(proj\.key\) !== JSON\.stringify\(oldKey\)\) followKey\(oldKey, proj\.key\);/);
  assert.match(read("studio/fx.js"), /s: host\.keyParams \? host\.keyParams\(id\) : \{\}/);
  assert.match(st, /meter\.fftSize = 2048;/);
  assert.match(read("studio/mixer.js"), /host\.tuner\(tr\.id\)/);
  assert.ok(!/innerHTML/.test(tu), "the Tune view builds DOM nodes");
  const box = {};
  new Function("window", read("studio/tunedsp.js") + "\n" + tu)(box);
  assert.strictEqual(typeof box.StudioTune, "function");
  ["tu.btn", "tu.how", "tu.keyHint", "tu.tuner", "tu.pc", "tu.found", "tu.foundWeak", "tu.suffix"].forEach(k =>
    assert.strictEqual(st.split('"' + k + '":').length - 1, 2, k + " in EN and EL"));
});

test("Claude sets the key: tuning effects follow, the outline names it", () => {
  const CMD = require("../studio/commands.js");
  const PID = "psong001";
  const data = C.mergeStudio({
    projects: [{ id: PID, m: 1, name: "Song", bpm: 120, sig: 4 }],
    tracks: [{ id: "tvocal01", m: 1, p: PID, name: "Vocals", ord: 0, fx: [{ u: "fabcdef1", id: "pitch_correction", s: {} }] }],
    sources: [], clips: [], tombs: {}
  }, null);
  const run = (steps, d) => { const chk = CMD.check(steps); assert.ok(chk.ok, chk.err); const w = CMD.work(d, PID); chk.steps.forEach(st => CMD.apply(w, st, { notes: [], now: 5000 })); return w; };
  assert.ok(!CMD.check([{ op: "project", key: "H minor" }]).ok);
  const w = run([{ op: "project", key: "Bb dorian" }], data);
  assert.deepStrictEqual(C.find(w.data, "projects", PID).key, { k: 10, s: "dorian" });
  assert.deepStrictEqual(C.find(w.data, "tracks", "tvocal01").fx[0].s, { 1: 10, 2: 7 });
  assert.strictEqual(CMD.outline({ id: PID, store: w.data }).key, "Bb dorian");
  const w2 = run([{ op: "project", key: "none" }], w.data);
  assert.ok(!("key" in C.find(w2.data, "projects", PID)));
});

test("TU: the Tune view zooms, shows a playhead and plays a moved note (Chris 2026-12-15)", () => {
  const html = read("studio/index.html"), tu = read("studio/tune.js"), st = read("studio/studio.js");
  ["tune-zin", "tune-zout", "tune-hear", "tune-ph"].forEach(function (id) { assert.ok(html.includes('id="' + id + '"'), id); });
  assert.match(tu, /function zoom\(f, pitch, px, py\)/);
  assert.match(tu, /function hearSoon\(/);
  assert.match(tu, /host\.pref\("tuneHear"\) !== 0/);
  assert.match(st, /tuneHear: p\.tuneHear === 0 \? 0 : 1/);
  ["tu.zin", "tu.zout", "tu.hear"].forEach(function (k) { assert.equal((st.match(new RegExp('"' + k.replace(".", "\\.") + '"', "g")) || []).length, 2, k + " EN + EL"); });
});

test("TU: the REAPER audition script is a toggle that writes nothing", () => {
  const lua = read("studio/reaper/orOS-Tune-Audition.lua");
  assert.match(lua, /MIT License/);
  assert.match(lua, /reaper\.MIDI_GetHash\(/);
  assert.match(lua, /SetToggleCommandState/);
  assert.match(lua, /reaper\.atexit\(/);
  assert.doesNotMatch(lua, /io\.open|os\.remove|Undo_BeginBlock|Main_SaveProject|SetExtState|MIDI_SetNote/, "no file, undo, setting or note writes");
  ["studio/help.en.txt", "studio/help.el.txt", "i18n/de/help/studio.txt"].forEach(function (f) { assert.match(read(f), /useoros\.online\/studio\/reaper\/orOS-Tune-Audition\.lua/, f); });
});
