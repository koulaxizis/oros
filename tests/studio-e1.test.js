// STUDIO-DAW E1: take lanes and comping. Clips with ln lie in a take lane
// and do not play; loop recording keeps every round; comping copies a
// stretch of a take into what the track plays, with short crossfades.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const S = require(path.join(ROOT, "studio/core.js"));
const CMD = require(path.join(ROOT, "studio/commands.js"));
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, (msg || "") + " " + a + " vs " + b);
const PID = "pe1song01";
// where the clip's first second sits in its file: the same take plays the same sound there
const origin = (c) => c.at - c.off / S.clipRate(c);

test("a take lane is ln 1..16 on a clip; it is kept, merged and left out of the track's clips", () => {
  const base = { id: "cabc00001", m: 1, p: PID, t: "tvox00001", s: "sa0000001", at: 1, off: 0, len: 4 };
  assert.equal(S.normClip(Object.assign({}, base, { ln: 3 })).ln, 3);
  [0, 17, 2.5, "2", -1].forEach((v) => assert.equal(S.normClip(Object.assign({}, base, { ln: v })).ln, undefined, String(v)));
  const d = S.mergeStudio({ projects: [], tracks: [], sources: [], clips: [base, Object.assign({}, base, { id: "cabc00002", ln: 2 }), Object.assign({}, base, { id: "cabc00003", ln: 1, at: 0 })], tombs: {} }, null);
  assert.deepEqual(S.clipsOfTrack(d, "tvox00001").map((c) => c.id), ["cabc00001"]);
  assert.deepEqual(S.takesOfTrack(d, "tvox00001").map((c) => c.id), ["cabc00003", "cabc00002"], "by lane, then time");
  assert.equal(S.allClipsOfTrack(d, "tvox00001").length, 3);
  assert.deepEqual(S.laneNums(S.takesOfTrack(d, "tvox00001")), [1, 2]);
  assert.ok(S.isTake({ ln: 1 }) && !S.isTake({}) && !S.isTake(null));
});

test("a loop recording is cut into rounds: the first from the start, then the loop each time", () => {
  const c = { id: "cx", t: "t", s: "s", at: 1, off: 0, len: 13.5, fi: 0, fo: 0 };
  const r = S.loopRounds(c, 2, 6);
  assert.deepEqual(r.map((x) => [x.at, x.off, x.len]), [[1, 0, 5], [2, 5, 4], [2, 9, 4]],
    "a last part under a second is dropped");
  assert.equal(S.compRound(r, 2, 6), 2, "the last whole round plays");
  // a part of a second or more is kept as a take, but the last whole round still plays
  const r2 = S.loopRounds(Object.assign({}, c, { len: 11.5 }), 2, 6);
  assert.deepEqual(r2.map((x) => [x.at, x.off, x.len]), [[1, 0, 5], [2, 5, 4], [2, 9, 2.5]]);
  assert.equal(S.compRound(r2, 2, 6), 1);
  // the take never reached the loop's end: one take
  assert.equal(S.loopRounds(Object.assign({}, c, { len: 3 }), 2, 6).length, 1);
  // with playrate the file moves r times as fast
  const r3 = S.loopRounds(Object.assign({}, c, { r: 2 }), 2, 6);
  assert.equal(r3[1].off, 10);
});

test("comping: the track's clips are cut there and the take's piece goes in, crossfaded", () => {
  let n = 0;
  const id = () => "cnew" + String(++n).padStart(5, "0");
  const main = [{ id: "cmain0001", t: "t", s: "sold", at: 0, off: 0, len: 10, fi: 0, fo: 0, gain: 0, grp: "g1" }];
  const tk = { id: "ctake0001", t: "t", s: "snew", at: 0, off: 0, len: 10, fi: 0, fo: 0, gain: -3, ln: 2 };
  const ops = S.compTake(main, tk, 4, 6, id);
  const x = S.COMP_XF;
  assert.deepEqual(ops.del, []);
  const [left, right, piece] = ops.put;
  near(S.clipEnd(left), 4 + x); near(left.fo, 2 * x);
  near(right.at, 6 - x); near(right.fi, 2 * x); assert.equal(right.id, "cnew00001"); assert.equal(right.grp, undefined, "the new piece leaves the group");
  near(origin(right), 0, "the right part plays the same sound as before");
  assert.equal(piece.s, "snew"); assert.equal(piece.ln, undefined); assert.equal(piece.gain, -3);
  near(piece.at, 4 - x); near(S.clipEnd(piece), 6 + x); near(piece.fi, 2 * x); near(piece.fo, 2 * x);
  near(origin(piece), 0, "the take's sound stays where it was recorded");
  // a stretch that covers a clip removes it; nothing under the take: only the piece
  const ops2 = S.compTake([{ id: "cin000001", t: "t", s: "s", at: 4.5, off: 0, len: 1, fi: 0, fo: 0 }], tk, 4, 6, id);
  assert.deepEqual(ops2.del, ["cin000001"]);
  assert.equal(ops2.put.length, 1);
  // the take is not there: nothing
  assert.equal(S.compTake(main, Object.assign({}, tk, { at: 20 }), 4, 6, id), null);
  // the take's own edges: no crossfade past them
  const ops3 = S.compTake(main, Object.assign({}, tk, { at: 4, len: 2, off: 1 }), 0, 100, id);
  const p3 = ops3.put[ops3.put.length - 1];
  near(p3.at, 4); near(S.clipEnd(p3), 6); near(origin(p3), 3);
});

function data() {
  return S.mergeStudio({
    projects: [{ id: PID, m: 1, name: "Song", bpm: 120, sig: 4, fx: [] }],
    tracks: [{ id: "tvocal01", m: 1, p: PID, name: "Vocals", ord: 0 }],
    sources: [{ id: "sa0000001", m: 1, p: PID, name: "Take A", path: "/internal/Studio/audio/a.wav", dur: 20 },
      { id: "sb0000001", m: 1, p: PID, name: "Take B", path: "/internal/Studio/audio/b.wav", dur: 20 }],
    clips: [{ id: "cmain0001", m: 1, p: PID, t: "tvocal01", s: "sa0000001", at: 0, off: 0, len: 8 },
      { id: "clane0001", m: 1, p: PID, t: "tvocal01", s: "sa0000001", at: 0, off: 0, len: 8, ln: 1 },
      { id: "clane0002", m: 1, p: PID, t: "tvocal01", s: "sb0000001", at: 0, off: 0, len: 8, ln: 4 }],
    tombs: {}
  }, null);
}

test("Assistant and Gate: the outline lists the take lanes, comp takes a stretch of one", () => {
  const o = CMD.outline(CMD.view(data()).docs[0]);
  assert.deepEqual(o.tracks[0].takes, [{ take: 1, clips: [[0, 8]] }, { take: 2, clips: [[0, 8]] }]);
  assert.equal(o.clips.length, 1, "the take lanes are not clips that play");
  const chk = CMD.check([{ op: "comp", tracks: "Vocals", take: 2, bars: "2-2" }]);
  assert.ok(chk.ok, chk.err);
  const w = CMD.work(data(), PID);
  let seq = 0;
  const env = { notes: [], now: 5000, newId: (k) => k + "new000" + (++seq) };
  assert.ok(CMD.apply(w, chk.steps[0], env) > 0);
  const main = S.clipsOfTrack(w.data, "tvocal01");
  assert.deepEqual(main.map((c) => c.s), ["sa0000001", "sb0000001", "sa0000001"]);
  near(main[1].at, 2 - S.COMP_XF); near(S.clipEnd(main[1]), 4 + S.COMP_XF);
  assert.equal(S.takesOfTrack(w.data, "tvocal01").length, 2, "the lanes stay");
  assert.equal(CMD.check([{ op: "comp", tracks: "Vocals" }]).ok, false, "take is needed");
  assert.equal(CMD.check([{ op: "comp", tracks: "Vocals", take: 1, bars: "1-2", time: 3 }]).ok, false);
  const w2 = CMD.work(data(), PID), env2 = { notes: [], now: 5000 };
  assert.equal(CMD.apply(w2, CMD.check([{ op: "comp", tracks: "Vocals", take: 3 }]).steps[0], env2), 0);
  assert.ok(env2.notes.includes("noTake"));
  // deleting the track takes its take lanes too
  const w3 = CMD.work(data(), PID);
  CMD.apply(w3, CMD.check([{ op: "deltrack", tracks: "Vocals" }]).steps[0], { notes: [], now: 5000 });
  assert.equal(w3.data.clips.length, 0);
});

test("Studio: loop recording, landing a take, the lanes and their strings", () => {
  const js = read("studio/studio.js");
  assert.match(js, /var lp = proj\.loop\.on && playhead < proj\.loop\.b \? \{ a: proj\.loop\.a, b: proj\.loop\.b \} : null(, go = recStart\(\))?;/);
  assert.match(js, /play\(go\.from, \{ noLoop: !lp, open: true, delay: go\.delay, cin: go\.cin \}\);/);
  assert.match(js, /var n = landTake\(tr, C\.normClip\(\{ id: newCid\(\), m: 0, p: proj\.id, t: tr\.id, s: src\.id, at: at, off: 0, len: buf\.duration \}\), r\.loop\);/);
  assert.match(js, /landTake\(dest, C\.normClip\(/, "a take through orOS Bridge lands the same way");
  assert.match(js, /return data\.clips\.filter\(function \(c\) \{ return c\.p === proj\.id && ids\[c\.t\] && !C\.isTake\(c\); \}\);/, "take lanes never play");
  assert.ok(!/projClips\(\)\.length/.test(js), "counts include the take lanes");
  assert.match(js, /allClips\(\)\.forEach\(function \(c\) \{ if \(c\.s\) used\[c\.s\] = true; \}\);/, "a take's sound goes into the .orosstudio file");
  assert.match(js, /C\.allClipsOfTrack\(data, tid\)\.forEach\(function \(c\) \{ remove\("clips", c\.id\); \}\);/);
  assert.match(js, /var tkEl = e\.target\.closest && e\.target\.closest\("\.tk-lane"\);\n    if \(tkEl\) \{ takeDown\(e, tkEl\); return; \}/);
  assert.match(js, /takes: idMap\(p\.takes, function \(v\) \{ return v === true; \}\)/);
  const de = read("i18n/de/studio.js");
  (js.match(/t\("tl\.[a-zA-Z]+"/g) || []).map((x) => x.slice(3, -1)).forEach((k) => {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  });
  assert.match(read("studio/studio.css"), /\.tk-lane \{/);
  ["studio/help.en.txt", "studio/help.el.txt", "i18n/de/help/studio.txt"].forEach((f) => assert.match(read(f), /^## (Takes and comping|Λήψεις και comping|Takes und Comping)$/m, f));
});
