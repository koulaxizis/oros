// POCKET-1: Pocket, Studio on a phone. The grid rides on project.pk
// (pocketcore.js) and becomes MIDI clips on a drum track that the full
// Studio plays and edits like any other.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const P = require(path.join(ROOT, "studio/pocketcore.js"));
const S = require(path.join(ROOT, "studio/core.js"));

const TR = "tabcdefg1";
const base = () => P.make("kit-boom", TR);

test("a new beat is empty, on pattern A, and checks what it reads", () => {
  const x = base();
  assert.deepEqual(x, { v: 1, k: "kit-boom", tr: TR, cur: "A", sw: 0, len: {}, p: {} });
  assert.equal(P.norm(null), null);
  assert.equal(P.norm({ v: 2, k: "kit-boom", tr: TR }), null, "a newer version is not read as this one");
  assert.equal(P.norm({ v: 1, k: "Kit Boom", tr: TR }), null, "a kit is a pack id");
  assert.equal(P.norm({ v: 1, k: "kit-boom", tr: "x" }), null, "the drum track is a track id");
  const odd = P.norm({ v: 1, k: "kit-boom", tr: TR, cur: "Z", sw: 99, len: { a: 7, b: 32 }, ch: ["A", "Q", "B"],
    p: { a: { "36": "9...", "200": "9", "38": "<script>", "40": "...." }, b: { "36": "1" } } });
  assert.equal(odd.cur, "A");
  assert.equal(odd.sw, P.MAX_SW);
  assert.deepEqual(odd.len, { b: 32 }, "only the lengths Pocket offers");
  assert.deepEqual(odd.ch, ["A", "B"]);
  assert.deepEqual(odd.p.a, { "36": "9..............." }, "a lane is padded to its length; bad keys, bad lanes and silent lanes go");
  assert.equal(odd.p.b["36"].length, 32);
});

test("steps are set, toggled, made stronger, copied, cleared and lengthened", () => {
  let x = base();
  x = P.toggle(x, "A", 36, 0);
  x = P.toggle(x, "A", 36, 8);
  x = P.setStep(x, "A", 42, 2, 3);
  assert.equal(P.laneOf(x, "A", 36), "7.......7.......");
  assert.equal(P.stepAt(x, "A", 42, 2), 3);
  x = P.toggle(x, "A", 36, 8);
  assert.equal(P.laneOf(x, "A", 36), "7...............");
  x = P.setStep(x, "A", 36, 0, 12);
  assert.equal(P.stepAt(x, "A", 36, 0), 9, "strength is 1..9");
  assert.equal(P.setStep(x, "A", 36, 16, 5), x, "a step past the pattern changes nothing");
  x = P.copyPat(x, "A", "C");
  assert.deepEqual(P.pat(x, "C"), P.pat(x, "A"));
  x = P.setLen(x, "C", 32);
  assert.equal(P.laneOf(x, "C", 36), "9...............9...............", "a longer pattern repeats what it had");
  x = P.setLen(x, "C", 8);
  assert.equal(P.laneOf(x, "C", 36), "9.......");
  x = P.clearPat(x, "A");
  assert.equal(P.pat(x, "A"), null);
  assert.deepEqual(P.used(x), ["C"]);
});

test("the song is every pattern with a beat, in order, until a chain is set", () => {
  let x = base();
  assert.deepEqual(P.chain(x), ["A"], "nothing yet: the pattern on screen");
  x = P.toggle(x, "B", 36, 0);
  x = P.toggle(x, "D", 38, 4);
  assert.deepEqual(P.chain(x), ["B", "D"]);
  x = P.norm(Object.assign({}, x, { ch: ["D", "B", "D"] }));
  assert.deepEqual(P.chain(x), ["D", "B", "D"]);
});

test("a pattern becomes notes in time; swing moves every second sixteenth", () => {
  let x = base();
  [0, 4, 8, 12].forEach((i) => { x = P.toggle(x, "A", 36, i); });
  x = P.setStep(x, "A", 42, 1, 9);
  const n = P.notes(x, "A", 120);          // a sixteenth = 0.125 s
  assert.deepEqual(n.map((q) => q[1]), [0, 0.125, 0.5, 1, 1.5]);
  assert.equal(n[1][0], 42); assert.equal(n[1][3], 127);
  assert.equal(n[0][3], P.VEL[7]);
  x = P.norm(Object.assign({}, x, { sw: 40 }));
  assert.equal(P.notes(x, "A", 120)[1][1], 0.175, "the offbeat moves 40 % of a step");
  assert.equal(P.notes(x, "A", 120)[2][1], 0.5, "the downbeats stay");
});

test("the chain lies end to end as clips; read back, a clip gives the same lanes", () => {
  let x = base();
  x = P.toggle(x, "A", 36, 0);
  x = P.setLen(P.toggle(x, "B", 38, 3), "B", 32);
  x = P.norm(Object.assign({}, x, { ch: ["A", "B", "A"], sw: 25 }));
  const cl = P.clips(x, 100);
  assert.deepEqual(cl.map((c) => c.pk), ["A", "B", "A"]);
  assert.deepEqual(cl.map((c) => c.at), [0, 2.4, 7.2], "16 steps at 100 BPM = 2.4 s, 32 = 4.8 s");
  assert.equal(cl[1].len, 4.8);
  const back = P.readBack(cl[1].n, 100, 32, 25);
  assert.deepEqual(back, P.pat(x, "B"), "the swung offbeat comes back to its step");
  // the full Studio moved a note a little and made one quieter: it lands on the nearest step
  const moved = cl[0].n.map((q) => [q[0], q[1] + 0.02, q[2], 60]);
  assert.deepEqual(P.readBack(moved, 100, 16, 0), { "36": "4..............." });
  assert.equal(P.nearestStep(2.39, 100, 16), 0, "the end of a pattern wraps to its start");
});

test("Pocket's clips are ordinary MIDI clips to the full Studio, and keep their letter", () => {
  let x = P.toggle(base(), "A", 36, 0);
  const q = P.clips(x, 120)[0];
  const row = S.normClip({ id: "cabcdefg1", m: 1, p: "pabcdefg1", t: TR, gain: 0, fi: 0, fo: 0, at: q.at, off: 0, len: q.len, n: q.n, name: "Pocket A", pk: "A" });
  assert.ok(S.isMidi(row));
  assert.equal(row.pk, "A", "an older Studio keeps the letter as a field it does not know");
  assert.deepEqual(row.n, [[36, 0, 0.1125, P.VEL[7]]]);
  const proj = S.normProject({ id: "pabcdefg1", m: 1, name: "Rome", bpm: 120, sig: 4, pk: x });
  assert.deepEqual(P.norm(proj.pk), x, "the grid rides on the project");
});

test("a full grid still fits the project row an older Studio keeps", () => {
  let x = base();
  P.LETTERS.split("").forEach((l) => {
    x = P.setLen(x, l, 32);
    [36, 37, 38, 39, 41, 42, 45, 46, 48, 49, 51, 70].forEach((k) => { for (let i = 0; i < 32; i += 3) x = P.setStep(x, l, k, i, 5); });
  });
  assert.ok(x, "8 patterns × 12 sounds × 32 steps");
  assert.ok(JSON.stringify(x).length <= P.MAX_CHARS);
  assert.ok(JSON.stringify(x).length < 8000, "core.js keeps up to 8000 characters of unknown fields on a row");
});

test("the kits name their keys; sounds.js keeps those names", () => {
  const src = read("studio/sounds.js");
  assert.match(src, /drums: drumNames\(x\.drums\)/);
  const box = {};
  new Function("window", src)(box);
  // clean() is internal: run the catalog through a stubbed fetch
  return new Promise((done) => {
    box.caches = null;
    global.fetch = () => Promise.resolve({ ok: true, clone() { return this; }, json: () => Promise.resolve({ packs: [
      { id: "kit-greek", name: "Greek Percussion", kind: "drums", sfz: "instrument.sfz", bytes: 1000, files: 2,
        drums: { "36": { en: "Daouli boom", el: "Νταούλι" }, "999": { en: "x" }, "38": { el: "no en" } } }] }) });
    box.StudioSounds.catalog().then((l) => {
      delete global.fetch;
      assert.deepEqual(l[0].drums, { "36": { en: "Daouli boom", el: "Νταούλι" } });
      done();
    });
  });
});

test("Studio opens Pocket on a touch screen and writes through its own edits", () => {
  const js = read("studio/studio.js"), html = read("studio/index.html"), sw = read("sw.js");
  assert.match(html, /id="pk-btn"/);
  assert.match(js, /lazyScript\("pocketcore\.js", "StudioPocketCore"\)/);
  assert.match(js, /lazyScript\("pocket\.js", "StudioPocket"\)/);
  assert.match(js, /prefs\.pkOpen === null && touchOnly\(\)/, "a phone starts in Pocket until the person closes it");
  assert.match(js, /if \(Pocket\) Pocket\.changed\(\)/, "an undo or another device's change shows in Pocket");
  assert.match(js, /function pocketApply[\s\S]{0,200}edit\(function/, "one undo step per change");
  ["studio/pocket.js", "studio/pocketcore.js"].forEach((f) => assert.ok(sw.includes('"' + f + '"'), f + " precached"));
  const pk = read("studio/pocket.js");
  assert.doesNotMatch(pk, /AudioWorklet|audioWorklet/, "no worklet: Android plays it without gaps (PHONE-1)");
  assert.doesNotMatch(pk, /innerHTML\s*=(?!\s*"")/, "no markup at all: icons are DOM nodes, innerHTML only clears");
  // every string in English and Greek
  const m = pk.match(/en: \{([\s\S]*?)\n    \},\n    el: \{([\s\S]*?)\n    \}/);
  const keys = (s) => [...s.matchAll(/(?:^|,|\n)\s*(\w+): ["']/g)].map((k) => k[1]).sort();
  assert.deepEqual(keys(m[2]), keys(m[1]));
});

test("P2 keys: notes of a dromos on their own track, kept with the pattern", () => {
  const P = require("../studio/pocketcore.js");
  let x = P.make("kit-boom", "tabcdefg1");
  assert.equal(P.addNote(x, "A", 0, 60, 2, 7), x, "no keys yet: nothing to add to");
  x = P.setKeys(x, { tr: "tkeys12345", s: "epiano", sc: { k: 2, d: "hijaz" }, o: 4 });
  assert.deepEqual(x.ky.sc, { k: 2, d: "hijaz" });
  assert.equal(P.norm(Object.assign({}, x, { ky: Object.assign({}, x.ky, { s: "<b>" }) })).ky.s, "piano", "an unknown sound falls back to the piano");
  assert.deepEqual(P.scalePitches([0, 1, 4, 5, 7, 8, 10], 2, 4, 8), [62, 63, 66, 67, 69, 70, 72, 74]);
  x = P.addNote(x, "A", 0, 62, 2, 7);
  x = P.addNote(x, "A", 0, 62, 4, 9);                     // the same step and pitch is replaced
  x = P.addNote(x, "A", 4, 66, 2, 5);
  assert.deepEqual(x.ky.p.a, [[0, 62, 4, 9], [4, 66, 2, 5]]);
  assert.deepEqual(P.used(x), ["A"], "a pattern with only keys is part of the song");
  const kc = P.keyClips(x, 120);
  assert.equal(kc[0].n.length, 2);
  assert.deepEqual(kc[0].n[0].slice(0, 2), [62, 0]);
  assert.equal(kc[0].n[1][3], P.VEL[5]);
  // length, copy and clear carry the keys too
  let y = P.setLen(x, "A", 32);
  assert.deepEqual(y.ky.p.a.map((q) => q[0]), [0, 4, 16, 20]);
  y = P.copyPat(y, "A", "C");
  assert.deepEqual(y.ky.p.c, y.ky.p.a);
  y = P.clearPat(y, "A");
  assert.equal(y.ky.p.a, undefined);
  assert.deepEqual(P.clearStep(x, "A", 0).ky.p.a, [[4, 66, 2, 5]]);
  // notes outside the pattern, odd shapes and too many are dropped; it all stays small
  const bad = P.norm(Object.assign({}, x, { ky: Object.assign({}, x.ky, { p: { a: [[16, 60, 1, 5], [0, 200, 1, 5], [1, 60, 0, 5], "x", [2, 60, 1, 5]] } }) }));
  assert.deepEqual(bad.ky.p.a, [[2, 60, 1, 5]]);
  let full = x;
  for (let i = 0; i < 16; i++) for (const p of [60, 62, 64]) full = P.addNote(full, "A", i, p, 1, 5) || full;
  assert.ok(full.ky.p.a.length <= P.MAX_KEYNOTES);
  assert.ok(JSON.stringify(full).length < 8000);
  const C = require("../studio/core.js");
  const pr = C.normProject({ id: "pabcdefg1", m: 0, name: "x", bpm: 120, sig: 4, pk: full });
  assert.deepEqual(pr.pk.ky, full.ky, "core keeps the keys (an older Studio too)");
  const js = read("studio/studio.js");
  assert.match(js, /function pocketKeysTrack/);
  assert.match(js, /pocketClips\(kt, PC\.keyClips/);
});

test("P3 song order and P5 read back: the full Studio's edits come back into Pocket", () => {
  const P = require("../studio/pocketcore.js");
  let x = P.make("kit-boom", "tabcdefg1");
  x = P.setStep(x, "A", 36, 0, 7);
  x = P.setStep(x, "B", 38, 4, 7);
  x = P.norm(Object.assign({}, x, { ch: ["A", "A", "B", "A"] }));
  assert.deepEqual(P.clips(x, 120).map((c) => [c.pk, c.at]), [["A", 0], ["A", 2], ["B", 4], ["A", 6]]);
  x = P.setKeys(x, { tr: "tkeys12345", s: "piano", sc: { k: 0, d: "major" }, o: 4 });
  x = P.addNote(x, "A", 0, 60, 2, 7);
  x = P.addNote(x, "A", 8, 64, 4, 9);
  const n = P.keyNotes(x, "A", 120);
  assert.deepEqual(P.readBackKeys(n, 120, 16, 0), x.ky.p.a, "Pocket's own notes read back as they were");
  // a note moved a little and one added in the piano roll land on their nearest steps
  const edited = n.concat([[67, 0.51, 0.24, 80]]);
  edited[0] = [60, 0.02, 0.24, 105];
  assert.deepEqual(P.readBackKeys(edited, 120, 16, 0), [[0, 60, 2, 7], [4, 67, 2, 5], [8, 64, 4, 9]]);
  const js = read("studio/studio.js");
  assert.match(js, /function pocketReadBack/);
  assert.match(js, /readBack: function \(\) \{ edit\(pocketReadBack, \{ merge: true \}\); \}/, "read back joins the full Studio's last undo step");
  assert.match(read("studio/pocket.js"), /if \(host\.readBack\) host\.readBack\(\);/, "every open reads back first");
});

test("P4 mic: one take per pattern, an audio clip wherever the pattern plays", () => {
  const P = require("../studio/pocketcore.js");
  let x = P.make("kit-boom", "tabcdefg1");
  x = P.norm(Object.assign({}, x, { ch: ["A", "B", "A"] }));
  x = P.setTake(x, "tmic1234567", "A", "sabc12345", 120);
  assert.deepEqual(x.tk, { a: ["sabc12345", 120] });
  assert.deepEqual(P.takeClips(x, 120, () => 2.5).map((c) => [c.pk, c.at, c.off, c.len]), [["A", 0, 0.12, 2], ["A", 4, 0.12, 2]]);
  assert.deepEqual(P.takeClips(x, 120, () => 1.12)[0].len, 1, "a short take ends where it ends");
  assert.equal(P.norm(Object.assign({}, x, { tk: { a: ["../etc", 0] } })).tk, undefined, "only source ids");
  assert.equal(P.setTake(x, x.mt, "A", null).tk, undefined, "a deleted take leaves nothing");
  assert.deepEqual(P.copyPat(x, "A", "C").tk.c, ["sabc12345", 120]);
  const pk = read("studio/pocket.js"), js = read("studio/studio.js");
  assert.match(pk, /new root\.MediaRecorder\(stream\)/, "MediaRecorder, no worklet (PHONE-1)");
  assert.match(pk, /echoCancellation: false, noiseSuppression: false, autoGainControl: false/);
  assert.match(js, /addTake: function \(l, blob, ms\)/);
  assert.match(js, /pocketTakeClips\(mt, PC\.takeClips/);
});

test("C1, C2 chords: NULL Changes' notes kept per pattern, on chords, bass and lead tracks", () => {
  const P = require("../studio/pocketcore.js");
  let x = P.make("kit-boom", "tabcdefg1");
  x = P.setChanges(x, { tc: "tchords01", tb: "tbass0001", tl: "tlead0001", s: "epiano", set: { k: 2, pr: 99, sd: 0 }, v: [[38, 50, 53, 57, 60], [43, 55, 59, 62, 65], [-1, 1, 200]] });
  assert.deepEqual(x.cg.set, { k: 2, md: 0, pr: 9, sd: 1, n: 4, bs: 1 }, "every setting within NULL Changes' range");
  assert.equal(x.cg.v.length, 2, "a voicing with a pitch out of range is dropped");
  assert.equal(P.chordName(x.cg.v[0]), "Dm7");
  assert.equal(P.chordName(x.cg.v[1]), "G7");
  x = P.setChord(x, "A", 0, 1);
  x = P.setChord(x, "A", 8, 2);
  x = P.addLead(x, "A", 4, 74, 2, 7);
  assert.deepEqual(P.chordsOf(x, "A"), [{ i: 0, n: 1, steps: 8 }, { i: 8, n: 2, steps: 8 }], "a chord lasts until the next one");
  assert.deepEqual(P.cgNotes(x, "A", 120, "b").map((q) => [q[0], q[1]]), [[38, 0], [43, 1]]);
  assert.equal(P.cgNotes(x, "A", 120, "c").length, 8);
  assert.deepEqual(P.cgNotes(x, "A", 120, "l").map((q) => q[0]), [74]);
  assert.deepEqual(P.used(x), ["A"]);
  assert.deepEqual(P.cgClips(x, 120, "c").map((c) => [c.pk, c.at, c.len]), [["A", 0, 2]]);
  x = P.setLen(x, "A", 32);
  assert.equal(x.cg.c.a, "1.......2.......1.......2.......", "a longer pattern repeats its chords");
  x = P.copyPat(x, "A", "B");
  assert.equal(x.cg.c.b, x.cg.c.a);
  x = P.clearPat(x, "A");
  assert.deepEqual(P.used(x), ["B"]);
  assert.equal(P.norm(Object.assign({}, x, { cg: Object.assign({}, x.cg, { c: { a: "9..x" } }) })).cg.c.a, undefined, "only chords 1..8");
  assert.deepEqual(P.norm(Object.assign({}, x, { cg: Object.assign({}, x.cg, { x: ["b", "B", "z", "b"] }) })).cg.x, ["b"], "patterns left to the full Studio: small letters, once");
  const js = read("studio/studio.js"), pk = read("studio/pocket.js");
  assert.match(js, /pocketClips\(cgt\.tc, PC\.cgClips\(x, proj\.bpm, "c"\)/);
  assert.match(js, /function pocketClips\(tr, list, keep\)/, "chords changed in the full Studio keep their notes");
  assert.match(pk, /cgE\.fx\.process\(Z, ZO, 128, 2, ev\)/, "NULL Changes runs a block on the page: no worklet (PHONE-1)");
  assert.doesNotMatch(pk, /AudioWorklet|audioWorklet/);
});

test("C1: NULL Changes plays its chords on the white keys of octave 2 and its lead from octave 4", { skip: !fs.existsSync(path.join(__dirname, "..", "studio/nullfx/fx/changes.js")) }, () => {
  const dir = path.join(__dirname, "..", "studio/nullfx");
  const R = require(path.join(dir, "runtime/eel-rt.js")), H = require(path.join(dir, "runtime/null-fx.js"));
  globalThis.NULLRT = R; globalThis.NULLFXHost = H;
  require(path.join(dir, "fx/changes.js"));
  const fx = new H.Effect(globalThis.NULLFX.changes, R, { srate: 48000, blockSize: 128, sliders: { 1: 0, 19: 0, 20: 0 } });
  const z = () => [new Float32Array(128), new Float32Array(128)];
  const send = (ev) => { fx.process(z(), z(), 128, 2, ev); return fx.midiOut.slice(); };
  send(null);
  const on = send([[0, 0x90, 36, 100]]); send([[0, 0x80, 36, 0]]);
  assert.ok(on.some((e) => e[1] === 0x90 && e[2] % 12 === 0), "a chord on C on channel 1");
  assert.ok(on.some((e) => e[1] === 0x91), "its bass on channel 2");
  const lead = send([[0, 0x90, 60, 100]]); send([[0, 0x80, 60, 0]]);
  assert.ok(lead.length && lead.every((e) => e[1] === 0x92), "a lead note on channel 3");
});

test("P3 knobs: four NULL JSFX effects at the end of the drum track's chain, rendered for Pocket", () => {
  const P = require("../studio/pocketcore.js");
  let x = P.make("kit-boom", "tabcdefg1");
  assert.deepEqual(P.fxChain(x.fx), [], "no knob turned: no effect");
  x = P.setFx(x, "f", -250);
  x = P.setFx(x, "r", 60);
  x = P.setFx(x, "d", 0);
  assert.deepEqual(x.fx, { f: -100, r: 60 }, "within range; a knob at 0 is not kept");
  const own = { u: "fabc12345", id: "tilt", on: true, s: { 1: 3 } };
  const chain = S.normFx(P.withFx([own], x.fx));
  assert.deepEqual(chain.map((q) => [q.u, q.id]), [["fabc12345", "tilt"], ["fpkfilter", "dj_filter"], ["fpkspace0", "reverb"]], "the person's own effects stay first");
  assert.equal(chain[2].s[4], 27, "Space sets the reverb's mix");
  assert.deepEqual(S.normFx(P.withFx(chain, {})).map((q) => q.u), ["fabc12345"], "knobs back at 0 take Pocket's effects away, nothing else");
  const idx = JSON.parse(read("studio/nullfx/fx/index.json"));
  const ids = idx.effects.map((e) => (typeof e === "string" ? e : e.id));
  ["dj_filter", "saturation", "delay", "reverb"].forEach((id) => assert.ok(ids.includes(id), id + " is a NULL JSFX effect"));
  const js = read("studio/studio.js"), pk = read("studio/pocket.js");
  assert.match(js, /PC\.withFx\(tr\.fx, x\.fx\)/);
  assert.match(js, /new R\.Worker\(new URL\("nullfx\/", location\.href\)\.href\)/, "renders in a Web Worker");
  assert.match(pk, /new root\.OfflineAudioContext\(2, n \* 2, SR\)/, "two passes: what rings past the end sounds at the start");
  assert.match(pk, /loop: true/);
});
