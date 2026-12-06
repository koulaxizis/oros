// STUDIO-DAW R5: take envelopes (volume, pitch) and scrub.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "studio/core.js"));
const CMD = require(path.join(ROOT, "studio/commands.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-4, (msg || "") + " " + a + " ≠ " + b);

test("normEnv, envAt; normClip keeps ev and ep on audio clips only", () => {
  assert.deepEqual(C.normEnv([[2, -6], [1, 0], [1.0004, 3], [3, -99], "x"], -60, 12), [[1.0004, 3], [2, -6], [3, -60]], "the same moment: the later one");
  assert.equal(C.envAt([], 5), 0);
  const e = [[1, 0], [3, -6]];
  assert.equal(C.envAt(e, 0), 0); assert.equal(C.envAt(e, 2), -3); assert.equal(C.envAt(e, 9), -6);
  const base = { id: "caud0001", m: 1, p: "pabc0001", t: "taaa0001", at: 0, off: 0, len: 4, s: "saaa0001" };
  const a = C.normClip(Object.assign({}, base, { ev: [[1, -6]], ep: [[2, 30]], fm: 1 }));
  assert.deepEqual([a.ev, a.ep, a.fm], [[[1, -6]], [[2, 24]], 1], "formants with a pitch envelope alone");
  const m = C.normClip({ id: "cmid0001", m: 1, p: "pabc0001", t: "taaa0001", at: 0, off: 0, len: 4, n: [], ev: [[1, -6]] });
  assert.equal(m.ev, undefined);
});

test("gainCurve: gain, fades and the volume envelope on the clip's source time", () => {
  const c = { at: 5, off: 2, len: 4, r: 1, gain: -6, fi: 0, fo: 0, ev: [[2, 0], [6, -12]] };
  const cv = C.gainCurve(c, 0, 4, 3);
  near(cv[0], C.dbToGain(-6)); near(cv[1], C.dbToGain(-12)); near(cv[2], C.dbToGain(-18));
  near(C.clipQ({ off: 1, r: 2 }, 1.5), 4);
});

test("pitchSegs: flat pitch stays one piece, a glide becomes short steps, markers keep their rates", () => {
  assert.deepEqual(C.pitchSegs([{ q: 0, p: 0, rate: 1 }], null, 4, 2), [{ q: 0, p: 0, rate: 1, st: 2 }]);
  const g = C.pitchSegs([{ q: 0, p: 0, rate: 1 }], [[1, 0], [1.2, 2]], 4, 0, 0.1);
  assert.deepEqual(g.map((x) => [x.q, x.st]), [[0, 0], [1, 0.5], [1.1, 1.5], [1.2, 2]]);
  const w = C.pitchSegs([{ q: 0, p: 0, rate: 1 }, { q: 1, p: 1, rate: 0.5 }], [[0, 3]], 3, 0);
  assert.deepEqual(w, [{ q: 0, p: 0, rate: 1, st: 3 }, { q: 1, p: 1, rate: 0.5, st: 3 }]);
});

test("envY and envV: 0 dB near 40 %, pitch ±12 over the clip, round trips", () => {
  near(C.envY("v", 12), 0); near(C.envY("v", -60), 1); near(C.envY("p", 0), 0.5);
  assert.equal(C.envV("v", C.envY("v", -6)), -6);
  assert.equal(C.envV("p", 0.25), 6);
  assert.equal(C.envV("v", 2), -60);
});

const PID = "pabcdef1";
function data() {
  return C.mergeStudio({
    projects: [{ id: PID, m: 1, name: "Song", bpm: 120, sig: 4, fx: [] }],
    tracks: [{ id: "tvocal01", m: 1, p: PID, name: "Vocals", ord: 0 }],
    sources: [{ id: "svox0001", m: 1, p: PID, name: "Take 1", path: "/internal/Studio/audio/take1.wav", dur: 20 }],
    clips: [{ id: "cvox0001", m: 1, p: PID, t: "tvocal01", s: "svox0001", at: 2, off: 1, len: 8 }],
    tombs: {}
  }, null);
}
function run(steps, d) {
  const chk = CMD.check(steps);
  assert.ok(chk.ok, chk.err);
  const w = CMD.work(d || data(), PID), env = { notes: [], now: 5000, newId: (k) => k + "new0001" };
  chk.steps.forEach((st) => { CMD.apply(w, st, env); });
  return { w, notes: env.notes, c: (id) => C.find(w.data, "clips", id) };
}

test("Gate: volenv and pitchenv as seconds:value, off clears, reverse drops them, the outline shows them", () => {
  let r = run([{ op: "clip", ids: "cvox0001", volenv: "0:0, 2:-6, x", pitchenv: "1:2" }]);
  assert.deepEqual(r.c("cvox0001").ev, [[1, 0], [3, -6]], "on the source time (off 1)");
  assert.deepEqual(r.c("cvox0001").ep, [[2, 2]]);
  assert.deepEqual(r.notes, ["envPoint"]);
  const e = JSON.stringify(CMD.outline(CMD.view(r.w.data).docs[0]));
  assert.ok(e.includes('"volenv":"0:0, 2:-6"') && e.includes('"pitchenv":"1:2"'), e);
  const d = r.w.data;
  r = run([{ op: "clip", ids: "cvox0001", volenv: "off" }], d);
  assert.ok(!("ev" in r.c("cvox0001")) && r.c("cvox0001").ep);
  r = run([{ op: "clip", ids: "cvox0001", reverse: "on" }], d);
  assert.ok(!("ev" in r.c("cvox0001")) && !("ep" in r.c("cvox0001")));
});

test("Studio: the curve in clipFades, the stretched copy, the overlay, scrub, strings, help", () => {
  const js = read("studio/studio.js"), html = read("studio/index.html"), de = read("i18n/de/studio.js"), sx = read("studio/stretch.js");
  assert.match(sx, /raw\(piece, sr, r, g\.st != null \? g\.st : \(semis \|\| 0\), wantP \+ d, o\)/);
  assert.match(js, /var cv = C\.gainCurve\(c, x0, x1,/);
  assert.match(js, /SS\.renderWarp\(src, C\.pitchSegs\(C\.warpSegs\(c\.sm, src\.duration\), c\.ep,/);
  assert.match(js, /if \(prefs\.tenv && !C\.isMidi\(c\)\) envOverlay\(d, c\);/);
  assert.match(js, /scrub: !playing && \(e\.altKey \|\| \(prefs\.scrub && !e\.shiftKey\)\)/);
  assert.match(js, /scheduleClip\(a, c, pos, pos \+ L, T, tg, list\);/);
  for (const id of ["env-btn", "scrub-in"]) assert.ok(html.includes('id="' + id + '"'), id);
  for (const k of ["en.handle", "en.showV", "en.showP", "en.hide", "en.removed", "en.cleared", "en.scrubOn", "en.scrubOff", "en.btn", "en.btnV", "en.btnP", "en.scrub",
    "ac.envVol", "ac.envPitch", "ac.envClear", "ac.scrub", "rpp.r.takeenv"]) {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  }
  assert.ok(read("studio/help.en.txt").includes("## Take envelopes and scrub"));
  assert.ok(read("studio/help.el.txt").includes("## Καμπύλες take και scrub"));
  assert.ok(read("i18n/de/help/studio.txt").includes("## Take-Hüllkurven und Scrub"));
});
