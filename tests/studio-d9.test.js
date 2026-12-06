// STUDIO-DAW D9: a fast stretch while editing, the full one for Export,
// formants kept, audio clips that follow the tempo.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const C = require("../studio/core.js");
const CMD = require("../studio/commands.js");

const ROOT = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const clip = (x) => C.normClip(Object.assign({ id: "caaaaaaaa1", m: 0, p: "paaaaaaaa1", t: "taaaaaaaa1", s: "saaaaaaaa1", at: 4, off: 1, len: 2, gain: 0, fi: 0.5, fo: 0.25 }, x));

test("formants are kept only with a pitch shift; follow is an audio field", () => {
  assert.strictEqual(clip({ st: 3, fm: 1 }).fm, 1);
  assert.ok(!("fm" in clip({ fm: 1 })), "no pitch shift, nothing to keep");
  assert.strictEqual(clip({ ft: 1 }).ft, 1);
  assert.ok(!("ft" in clip({ ft: 2 })));
});

test("an audio clip that follows the tempo keeps its bars and beats", () => {
  const c = clip({ ft: 1, pp: 1 });
  const slower = C.retimeClip(c, 120 / 60);              // 120 → 60 bpm
  assert.deepStrictEqual([slower.at, slower.off, slower.len, slower.fi, slower.fo, slower.r], [8, 1, 4, 1, 0.5, 0.5]);
  assert.strictEqual(slower.pp, 1);
  const faster = C.retimeClip(c, 100 / 125);
  assert.strictEqual(faster.at, 3.2);
  assert.strictEqual(faster.len, 1.6);
  assert.strictEqual(faster.r, 1.25);
  const lim = C.retimeClip(clip({ ft: 1, r: 2 }), 1 / 3);  // rate 6 is past the limit 4
  assert.strictEqual(lim.r, 4);
  assert.strictEqual(lim.len, 1, "the same stretch of the file, at the fastest rate");
  assert.strictEqual(C.retimeClip(clip({}), 2).at, 4, "other audio stays where it is in time");
  assert.ok(C.followsTempo(c) && !C.followsTempo(clip({})));
});

const PID = "psong001";
function data() {
  return C.mergeStudio({
    projects: [{ id: PID, m: 1, name: "Song", bpm: 120, sig: 4 }],
    tracks: [{ id: "tvocal01", m: 1, p: PID, name: "Vocals", ord: 0 }],
    sources: [{ id: "svox0001", m: 1, p: PID, name: "Take 1", path: "/internal/Studio/audio/take1.wav", dur: 20 }],
    clips: [{ id: "cvox0001", m: 1, p: PID, t: "tvocal01", s: "svox0001", at: 2, off: 0, len: 8 },
      { id: "cvox0002", m: 1, p: PID, t: "tvocal01", s: "svox0001", at: 12, off: 0, len: 4 }],
    tombs: {}
  }, null);
}
function run(steps, d) {
  const chk = CMD.check(steps);
  assert.ok(chk.ok, chk.err);
  const w = CMD.work(d || data(), PID);
  const env = { notes: [], now: 5000, newId: (k) => k + "new0001" };
  chk.steps.forEach((st) => { CMD.apply(w, st, env); });
  return { w, notes: env.notes, c: (id) => C.find(w.data, "clips", id) };
}

test("the clip command sets formants and follow; the project command moves following clips", () => {
  const a = run([{ op: "clip", ids: "cvox0001", semis: 2, formants: "on", follow: "on" }]);
  const c = a.c("cvox0001");
  assert.deepStrictEqual([c.st, c.fm, c.ft, c.pp], [2, 1, 1, 1]);
  const b = run([{ op: "project", bpm: 60 }], a.w.data);
  assert.strictEqual(b.c("cvox0001").at, 4);
  assert.strictEqual(b.c("cvox0001").len, 16);
  assert.strictEqual(b.c("cvox0001").r, 0.5);
  assert.strictEqual(b.c("cvox0002").at, 12, "a clip that does not follow stays in time");
  const fast = run([{ op: "project", bpm: 240 }], a.w.data);
  assert.strictEqual(fast.c("cvox0001").len, 4);
  assert.strictEqual(fast.c("cvox0001").r, 2);
});

test("the catalog, the guide and the outline know formants and follow", () => {
  assert.ok(CMD.CATALOG.clip.args.formants && CMD.CATALOG.clip.args.follow);
  const src = read("studio/commands.js");
  assert.match(src, /S\.followsTempo\(c\)/);
  assert.match(src, /if \(c\.fm\) e\.formants = true;/);
  assert.match(src, /if \(x\.ft && !st\.keeppitch\) x\.pp = 1;/);
});

test("Studio plays a fast copy and renders the full one", () => {
  const st = read("studio/studio.js"), sx = read("studio/stretch.js");
  assert.match(sx, /node\.configure\(\{ preset: "cheaper" \}\)/);
  assert.match(sx, /formantCompensation: !!\(o\.formants && semis\)/);
  assert.match(sx, /VERSION: "1\.\d+\.\d+"/);
  assert.match(st, /function stretchKey\(c, fast\)/);
  assert.match(st, /then\(function \(\) \{ return ensureStretch\(true\); \}\)/, "renderMix asks for the full quality");
  assert.match(st, /var sb = stretchNeeded\(c\) \? stretchedBuf\(c\) : null;/);
  assert.match(st, /if \(!C\.followsTempo\(c\)\) return;/);
  ["it-fm", "it-ft"].forEach(id => assert.ok(read("studio/index.html").includes('id="' + id + '"'), id));
  ["it.fm", "it.ft"].forEach(k => assert.strictEqual(st.split('"' + k + '":').length - 1, 2, k + " in EN and EL"));
  const box = {};
  new Function("window", sx)(box);
  assert.match(box.StudioStretch.VERSION, /^1\.\d+\.\d+$/);
});
