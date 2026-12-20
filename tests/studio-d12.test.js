// STUDIO-DAW D12 (path 1): compose a part. compose.js writes a MIDI part
// that follows the song (key, the other tracks' chords, the kick drum);
// the Studio commands `compose` and `part` put it on a track, the same in
// Studio's dialog, the Assistant and Gate's edit_in_app.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const S = require(path.join(ROOT, "studio/core.js"));
const CP = require(path.join(ROOT, "studio/compose.js"));
const CMD = require(path.join(ROOT, "studio/commands.js"));

const PID = "pd12song1";
// A minor at 120 bpm: Am F G C on an electric piano, one bar each, and a kick
function song(extra) {
  const d = S.emptyData();
  d.projects.push(S.normProject(Object.assign({ id: PID, m: 1, name: "Song", bpm: 120, sig: 4, vol: 0, loop: { on: false, a: 0, b: 0 }, fx: [], key: { k: 9, s: "minor" } }, extra || {})));
  d.tracks.push(S.normTrack({ id: "tkeys0001", m: 1, p: PID, name: "Keys", color: S.COLORS[0], ord: 0, inst: "epiano", fx: [] }));
  d.tracks.push(S.normTrack({ id: "tdrum0001", m: 1, p: PID, name: "Drums", color: S.COLORS[1], ord: 1, inst: "drums", fx: [] }));
  const n = [];
  [[57, 60, 64], [53, 57, 60], [55, 59, 62], [48, 52, 55]].forEach((c, k) => c.forEach((p) => n.push([p, k * 2, 2, 90])));
  d.clips.push(S.normClip({ id: "ckeys0001", m: 1, p: PID, t: "tkeys0001", at: 0, off: 0, len: 8, gain: 0, fi: 0, fo: 0, n }));
  const dn = [];
  for (let b = 0; b < 4; b++) dn.push([36, b * 2, 0.1, 100], [36, b * 2 + 1.25, 0.1, 100], [38, b * 2 + 0.5, 0.1, 100], [38, b * 2 + 1.5, 0.1, 100]);
  d.clips.push(S.normClip({ id: "cdrum0001", m: 1, p: PID, t: "tdrum0001", at: 0, off: 0, len: 8, gain: 0, fi: 0, fo: 0, n: dn }));
  return d;
}
function run(d, steps, env) {
  const c = CMD.check(steps);
  if (!c.ok) return { err: c.err };
  const w = CMD.work(d, PID), e = Object.assign({ notes: [], now: 5 }, env || {});
  let k = 0;
  c.steps.forEach((s) => { k += CMD.apply(w, s, e); });
  const was = new Set(d.clips.map((x) => x.id)), wasT = new Set(d.tracks.map((x) => x.id));
  return { k, notes: e.notes, w, clip: w.data.clips.find((x) => x.p === PID && !was.has(x.id)), track: w.data.tracks.find((x) => x.p === PID && !wasT.has(x.id)) };
}

test("the composer: every role and style, seeded, in the bars, chords from the song", () => {
  const bars = CP.barsOf(S.tempoMap({ bpm: 120, sig: 4 }), 1, 4);
  assert.deepEqual(bars, [{ beat: 0, sig: 4 }, { beat: 4, sig: 4 }, { beat: 8, sig: 4 }, { beat: 12, sig: 4 }]);
  const ctx = [];
  [[57, 60, 64], [53, 57, 60], [55, 59, 62], [48, 52, 55]].forEach((c, k) => c.forEach((p) => ctx.push([p, k * 4, 4])));
  CP.ROLES.forEach((role) => CP.STYLES[role].forEach((style) => {
    const o = { role, style, bars, key: { k: 9, s: "minor" }, context: ctx, kicks: [0, 2.5, 4, 6.5], density: 3, seed: 3 };
    const a = CP.compose(o), b = CP.compose(o);
    assert.ok(a.notes.length > 0, role + " " + style);
    assert.deepEqual(a, b, "the same settings give the same part");
    a.notes.forEach((q) => {
      assert.ok(q[0] >= 0 && q[0] <= 127 && q[1] >= 0 && q[1] + q[2] <= 16 + 1e-9 && q[2] > 0 && q[3] >= 1 && q[3] <= 127, JSON.stringify(q));
    });
  }));
  const r = CP.compose({ role: "chords", bars, context: ctx, key: { k: 9, s: "minor" }, seed: 1 });
  assert.equal(r.from, "song");
  assert.deepEqual(r.chords.map((c) => [c.root, c.q]), [[9, "min"], [5, "maj"], [7, "maj"], [0, "maj"]], "Am F G C heard from the keys");
  const bass = CP.compose({ role: "bass", style: "root", bars, context: ctx, seed: 1 });
  bass.notes.forEach((q) => assert.ok([9, 5, 7, 0].includes(((q[0] % 12) + 12) % 12) || q[1] % 4 !== 0, "a root on each bar's first beat"));
  assert.notDeepEqual(CP.compose({ role: "melody", bars, context: ctx, seed: 1 }).notes, CP.compose({ role: "melody", bars, context: ctx, seed: 2 }).notes, "another seed, another version");
  const k = CP.compose({ role: "chords", bars, key: { k: 2, s: "major" }, seed: 1 });
  assert.equal(k.from, "key");
  assert.deepEqual([k.chords[0].root, k.chords[0].q], [2, "maj"], "no chords in the song: a progression in D major");
  assert.equal(CP.pitchOf("C4"), 60); assert.equal(CP.pitchOf("F#2"), 42); assert.equal(CP.pitchOf("Bb3"), 58); assert.equal(CP.pitchOf("H2"), -1); assert.equal(CP.pitchOf("200"), -1);
  const odd = CP.barsOf(S.tempoMap({ bpm: 120, sig: 4, tm: [{ t: 4, bpm: 120, sig: 7 }] }), 2, 4);
  assert.deepEqual(odd, [{ beat: 4, sig: 4 }, { beat: 8, sig: 7 }, { beat: 15, sig: 7 }], "bars follow the tempo map");
  assert.ok(CP.compose({ role: "drums", bars: odd, seed: 1 }).notes.length > 0, "7/8 has drums too");
});

test("compose: a new track and clip in the song's bars, following its chords and kick", () => {
  const r = run(song(), [{ op: "compose", role: "bass", bars: "1-4" }], { partName: (role) => "P:" + role });
  assert.equal(r.k, 2);
  assert.deepEqual(r.notes, ["composedSong", "The score check found nothing to question."], "TH-1: the new part's score check follows");
  assert.equal(r.track.inst, "bass"); assert.equal(r.track.name, "P:bass");
  assert.equal(r.clip.t, r.track.id); assert.equal(r.clip.at, 0); assert.equal(r.clip.len, 8);
  assert.ok(r.clip.n.some((q) => q[1] === 1.25), "the groove bass plays with the kick at 1.25 s");
  assert.equal(r.clip.n[0][0] % 12, 9, "the first note is A");
  // chords: the loop when it is on (bars 3-4)
  const l = run(song({ loop: { on: true, a: 4, b: 8 } }), [{ op: "compose", role: "chords", style: "pad" }]);
  assert.equal(l.clip.at, 4); assert.equal(l.clip.len, 4); assert.equal(l.track.inst, "epiano");
  // onto an existing MIDI track: that track's own notes are not its context
  const m = run(song(), [{ op: "compose", role: "melody", tracks: "Keys" }]);
  assert.equal(m.track, undefined); assert.equal(m.clip.t, "tkeys0001"); assert.equal(m.notes[0], "composedKey");
  const c = run(song({ key: undefined }), [{ op: "compose", role: "arp", tracks: "keys" }]);
  assert.equal(c.notes[0], "composedC");
  // under a tempo change the notes land on the bars
  const tm = run(song({ tm: [{ t: 0, bpm: 120 }, { t: 4, bpm: 60, sig: 4 }] }), [{ op: "compose", role: "drums", style: "four", bars: "3" }]);
  assert.equal(tm.clip.at, 4); assert.equal(tm.clip.len, 4, "bar 3 at 60 bpm lasts 4 s");
  assert.deepEqual(tm.clip.n.filter((q) => q[0] === CP.KICK).map((q) => q[1]), [0, 1, 2, 3], "four on the floor, a second apart");
});

test("compose and part: checked before anything changes", () => {
  const bad = (steps, rx) => assert.match(CMD.check(steps).err || "", rx);
  bad([{ op: "compose" }], /role is missing/);
  bad([{ op: "compose", role: "guitar" }], /role "guitar" is not allowed/);
  bad([{ op: "compose", role: "bass", style: "pad" }], /style for bass is groove\|root\|walk/);
  bad([{ op: "compose", role: "bass", density: 9 }], /density 9 is not allowed/);
  bad([{ op: "compose", role: "bass", bars: "x" }], /bars must be like/);
  bad([{ op: "compose", role: "bass", tracks: "1,2" }], /tracks names one track/);
  bad([{ op: "part", notes: "C3:0" }], /pitch:beat:length/);
  bad([{ op: "part", notes: "X9:0:1" }], /pitch:beat:length/);
  bad([{ op: "part", notes: "C3:0:1:300" }], /pitch:beat:length/);
  bad([{ op: "part", notes: "C3:0:0" }], /pitch:beat:length/);
  bad([{ op: "part", notes: "C3:0:1", inst: "bass", tracks: "Keys" }], /inst is for a new track/);
  assert.equal(run(song(), [{ op: "compose", role: "bass", tracks: "Nope" }]).notes[0], "noTrack");
  const d = song();
  d.tracks.push(S.normTrack({ id: "taudio001", m: 1, p: PID, name: "Vox", color: S.COLORS[2], ord: 2, fx: [] }));
  d.sources.push({ id: "svox00001", m: 1, p: PID, name: "Vox", path: "/internal/Studio/audio/v.wav", dur: 8, ch: 1 });
  d.clips.push(S.normClip({ id: "cvox00001", m: 1, p: PID, t: "taudio001", s: "svox00001", at: 0, off: 0, len: 8, gain: 0, fi: 0, fo: 0 }));
  const v = run(d, [{ op: "compose", role: "bass", tracks: "Vox" }]);
  assert.equal(v.k, 0); assert.deepEqual(v.notes, ["notMidi"], "never on an audio track");
});

test("part: the model's own notes, by name or number, from a bar", () => {
  const r = run(song(), [{ op: "part", notes: "C3:0:1, E3:1:1, 55:2:2:90", bar: 3, title: "Riff", inst: "bass" }]);
  assert.equal(r.track.name, "Riff"); assert.equal(r.track.inst, "bass");
  assert.equal(r.clip.name, "Riff"); assert.equal(r.clip.at, 4); assert.equal(r.clip.len, 2);
  assert.deepEqual(r.clip.n, [[48, 0, 0.5, 100], [52, 0.5, 0.5, 100], [55, 1, 1, 90]]);
  const k = run(song(), [{ op: "part", notes: "A4:0:4", tracks: "1" }]);
  assert.equal(k.clip.t, "tkeys0001"); assert.equal(k.track, undefined);
  assert.equal(run(song({ bpm: 40 }), [{ op: "part", notes: "C4:0:1", bar: 2000 }]).notes[0], "noBars", "past Studio's longest song");
});

test("the browser loads the composer before the commands (Studio, Assistant) and both run without Node", () => {
  const js = read("studio/studio.js");
  assert.match(js, /return window\.StudioCompose \? null : load\("compose\.js"\); \}\)\s+\/\/ D12[^\n]*\n\s+\.then\(function \(\) \{ return window\.StudioTheory \? null : load\("theory\.js"\); \}\)\s+\/\/ TH-1[^\n]*\n\s+\.then\(function \(\) \{ return load\("commands\.js"\); \}\)/);
  assert.match(read("assistant/assistant.js"), /studio: \["\.\.\/studio\/core\.js", "\.\.\/studio\/compose\.js", "\.\.\/studio\/theory\.js", "\.\.\/studio\/commands\.js"\]/);
  const ctx = { window: {}, console };
  ctx.window.window = ctx.window;
  vm.createContext(ctx);
  ["recipes/core.js", "studio/core.js", "studio/compose.js", "studio/theory.js", "studio/commands.js"].forEach((x) => vm.runInContext(read(x), ctx, { filename: x }));
  const K = ctx.window.StudioCommands, w = K.work(song(), PID), env = { notes: [], now: 5 };
  assert.ok(ctx.window.StudioCompose && ctx.window.StudioCompose.VERSION);
  assert.equal(K.apply(w, K.check([{ op: "compose", role: "drums" }]).steps[0], env), 2);
  assert.match(CMD.GUIDE, /compose: \(D12\)/); assert.match(CMD.GUIDE, /part: \(D12\)/);
});

test("Studio: the Compose a part dialog, strings EN/EL/DE and help", () => {
  const js = read("studio/studio.js"), html = read("studio/index.html"), de = read("i18n/de/studio.js");
  ["add-compose", "cp-dlg", "cp-role", "cp-style", "cp-from", "cp-to", "cp-reg", "cp-dens", "cp-said", "cp-go", "cp-again", "cp-close"].forEach((id) => assert.ok(html.includes('id="' + id + '"'), id));
  const ids = html.match(/id="[^"]+"/g) || [];
  assert.equal(ids.length, new Set(ids).size, "no id twice in Studio's page");
  assert.match(js, /H\.set\(C\.mergeStudio\(data, w\.data\), true\);\n\s+cp\.last = /, "a part is one step of Undo");
  const keys = new Set((js.match(/t\("cp\.[a-zA-Z.]+"/g) || []).map((x) => x.slice(3, -1)).filter((k) => !k.endsWith(".")));
  CP.ROLES.forEach((r) => keys.add("cp.role." + r));
  Object.values(CP.STYLES).forEach((l) => l.forEach((s) => keys.add("cp.st." + s)));
  ["auto", "low", "mid", "high"].forEach((r) => keys.add("cp.reg." + r));
  (html.match(/data-i18n="cp\.[a-zA-Z.]+"/g) || []).forEach((x) => keys.add(x.slice(11, -1)));
  keys.forEach((k) => {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  });
  [["studio/help.en.txt", "Compose a part"], ["studio/help.el.txt", "Σύνθεση μέρους"], ["i18n/de/help/studio.txt", "Part komponieren"]]
    .forEach(([f, h]) => assert.match(read(f), new RegExp("^## " + h + "$", "m"), f));
  assert.match(read("studio/studio.css"), /\.cp-grid \{/);
});
