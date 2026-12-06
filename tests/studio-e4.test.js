// STUDIO-DAW E4: the arranger. A region is a section of the song;
// duplicating, deleting, moving or copying it works on every track at once
// (clips and take lanes, automation, tempo changes, regions, markers, loop).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const S = require(path.join(ROOT, "studio/core.js"));
const CMD = require(path.join(ROOT, "studio/commands.js"));
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-4, (msg || "") + " " + a + " vs " + b);
// where a clip's first second sits in its file: the same sound plays at the same place
const origin = (c) => c.at - c.off / S.clipRate(c);

function song() {
  return {
    clips: [{ id: "cbed00001", t: "t1", s: "s1", at: 0, off: 0, len: 12, fi: 0.5, fo: 0.5, grp: "g1" },
      { id: "cout00001", t: "t1", s: "s2", at: 12, off: 0, len: 4, fi: 0, fo: 0 },
      { id: "ctake0001", t: "t2", s: "s3", at: 8, off: 0, len: 4, fi: 0, fo: 0, ln: 1 }],
    lanes: { t1: [{ k: "vol", p: [[0, 0], [8, -6]] }] },
    tm: [{ t: 0, bpm: 120, sig: 4 }, { t: 4, bpm: 90, sig: 4 }],
    rg: [{ a: 0, b: 4, n: "Intro" }, { a: 4, b: 8, n: "Verse" }, { a: 8, b: 12, n: "Chorus" }],
    mk: [{ id: "m1", t: 6, n: "x" }, { id: "m2", t: 13, n: "y" }],
    loop: { on: true, a: 12, b: 16 }
  };
}
function ids() { let n = 0; return () => "cnew" + String(++n).padStart(5, "0"); }
const byAt = (s) => s.clips.filter((c) => !c.ln).slice().sort((x, y) => x.at - y.at);

test("duplicate: a copy of the section right after it, everything after moves later", () => {
  const s = S.arrange(song(), { k: "dup", a: 8, b: 12 }, ids());
  const c = byAt(s);
  assert.deepEqual(c.map((x) => [x.at, x.len]), [[0, 12], [12, 4], [16, 4]]);
  assert.equal(c[1].s, "s1"); near(origin(c[1]), 4, "the copy plays bars 8-12 of the bed again");
  assert.equal(c[1].grp, undefined, "copies leave their group"); assert.equal(c[1].fi, 0, "no fade at a cut"); assert.equal(c[1].fo, 0.5, "the clip's own end keeps its fade");
  const take = s.clips.filter((x) => x.ln);
  assert.deepEqual(take.map((x) => [x.at, x.ln]), [[8, 1], [12, 1]], "take lanes go with the section");
  assert.deepEqual(s.rg.map((q) => [q.n, q.a, q.b]), [["Intro", 0, 4], ["Verse", 4, 8], ["Chorus", 8, 12], ["Chorus", 12, 16]]);
  near(S.autoValueAt(s.lanes.t1[0].p, 14), -6); near(S.autoValueAt(s.lanes.t1[0].p, 2), -1.5);
  assert.deepEqual(s.mk.map((m) => m.t), [6, 17]);
  assert.deepEqual([s.loop.a, s.loop.b], [16, 20]);
});

test("delete: the section goes with its music and the song closes up", () => {
  const s = S.arrange(song(), { k: "del", a: 4, b: 8 }, ids());
  const c = byAt(s);
  assert.deepEqual(c.map((x) => [x.at, x.len]), [[0, 4], [4, 4], [8, 4]]);
  near(c[1].off, 8, "the bed's part after the verse");
  assert.deepEqual(s.rg.map((q) => q.n), ["Intro", "Chorus"]);
  near(S.autoValueAt(s.lanes.t1[0].p, 3.9), -2.925); near(S.autoValueAt(s.lanes.t1[0].p, 4), -6, "the value after the cut");
  assert.deepEqual(s.mk.map((m) => m.t), [9], "a marker inside goes");
  assert.deepEqual(s.tm, [{ t: 0, bpm: 120, sig: 4 }, { t: 4, bpm: 90, sig: 4 }]);
});

test("move: before another section or to the end, tempo changes and lanes with it", () => {
  const s = S.arrange(song(), { k: "move", a: 8, b: 12, to: 4 }, ids());
  const c = byAt(s);
  assert.deepEqual(c.map((x) => [x.at, x.off]), [[0, 0], [4, 8], [8, 4], [12, 0]], "intro, chorus, verse, outro");
  assert.deepEqual(s.rg.map((q) => [q.n, q.a]).sort((x, y) => x[1] - y[1]), [["Intro", 0], ["Chorus", 4], ["Verse", 8]]);
  near(S.autoValueAt(s.lanes.t1[0].p, 5), -6, "the chorus keeps its level"); near(S.autoValueAt(s.lanes.t1[0].p, 8), -3, "the verse starts where it did");
  const e = S.arrange(song(), { k: "move", a: 0, b: 4, to: 16 }, ids());
  assert.deepEqual(e.tm, [{ t: 0, bpm: 90, sig: 4 }, { t: 12, bpm: 120, sig: 4 }, { t: 16, bpm: 90, sig: 4 }], "the intro's tempo goes with it");
  assert.deepEqual(byAt(e).map((x) => [x.at, x.s]), [[0, "s1"], [8, "s2"], [12, "s1"]]);
  // nowhere to go
  assert.equal(S.arrange(song(), { k: "move", a: 4, b: 8, to: 6 }, ids()), null, "inside itself");
  assert.equal(S.arrange(song(), { k: "move", a: 4, b: 8, to: 4 }, ids()), null, "already there");
  assert.equal(S.arrange(song(), { k: "del", a: 4, b: 4 }, ids()), null);
});

test("copy: the section goes in at another place too, the original stays", () => {
  const s = S.arrange(song(), { k: "copy", a: 0, b: 4, to: 16 }, ids());
  assert.deepEqual(byAt(s).map((x) => [x.at, x.len, x.s]), [[0, 12, "s1"], [12, 4, "s2"], [16, 4, "s1"]]);
  assert.deepEqual(s.tm, [{ t: 0, bpm: 120, sig: 4 }, { t: 4, bpm: 90, sig: 4 }, { t: 16, bpm: 120, sig: 4 }, { t: 20, bpm: 90, sig: 4 }]);
  assert.equal(s.rg.length, 4);
  assert.deepEqual(S.sectionSlots(song().rg, 16).map((x) => x.t), [0, 4, 8, 16]);
});

test("Assistant and Gate: section duplicates, moves and deletes a region on every track", () => {
  const PID = "pe4song01";
  const data = () => S.mergeStudio({
    projects: [{ id: PID, m: 1, name: "Song", bpm: 120, sig: 4, fx: [], rg: [{ a: 0, b: 4, n: "Intro" }, { a: 4, b: 8, n: "Verse" }] }],
    tracks: [{ id: "tbass0001", m: 1, p: PID, name: "Bass", ord: 0 }],
    sources: [{ id: "sa0000001", m: 1, p: PID, name: "A", path: "/internal/Studio/audio/a.wav", dur: 20 }],
    clips: [{ id: "cbed00001", m: 1, p: PID, t: "tbass0001", s: "sa0000001", at: 0, off: 0, len: 8 }], tombs: {}
  }, null);
  const run = (cmds) => { const w = CMD.work(data(), PID), env = { notes: [], now: 5000 }; const c = CMD.check(cmds); assert.ok(c.ok, c.err); c.steps.forEach((st) => CMD.apply(w, st, env)); return { w, env }; };
  let r = run([{ op: "section", region: "Verse", act: "duplicate" }]);
  assert.deepEqual(S.clipsOfTrack(r.w.data, "tbass0001").map((c) => [c.at, c.off, c.len]), [[0, 0, 8], [8, 4, 4]]);
  assert.equal(S.find(r.w.data, "projects", PID).rg.length, 3);
  r = run([{ op: "section", region: "1", act: "move", before: "end" }]);
  assert.deepEqual(S.clipsOfTrack(r.w.data, "tbass0001").map((c) => [c.at, c.off]), [[0, 4], [4, 0]]);
  assert.deepEqual(S.find(r.w.data, "projects", PID).rg.map((q) => q.n), ["Verse", "Intro"]);
  r = run([{ op: "section", region: "intro", act: "delete" }]);
  assert.deepEqual(S.clipsOfTrack(r.w.data, "tbass0001").map((c) => [c.at, c.off, c.len]), [[0, 4, 4]]);
  r = run([{ op: "section", region: "Chorus", act: "delete" }]);
  assert.ok(r.env.notes.includes("noRegion"));
  assert.equal(CMD.check([{ op: "section", region: "Verse", act: "move" }]).ok, false, "move needs before");
  assert.match(CMD.GUIDE.join ? CMD.GUIDE.join("\n") : String(CMD.GUIDE), /section: \(E4\)/);
});

test("Studio: arranger in the regions list and on the ruler, strings and help", () => {
  const js = read("studio/studio.js");
  assert.match(js, /var song = songNow\(\), next = C\.arrange\(song, op, newCid\);/);
  assert.match(js, /if \(was\[c\.id\] === JSON\.stringify\(c\)\) return;/, "unchanged clips are not written again (sync)");
  assert.match(js, /var rg = e\.target\.closest && e\.target\.closest\("\.rgn"\);/);
  assert.match(js, /arrangeSection\(\{ k: d\.copy \|\| e\.ctrlKey \|\| e\.metaKey \|\| e\.altKey \? "copy" : "move"/);
  assert.match(read("studio/studio.css"), /\.ruler \.rgn \{ pointer-events: auto;/);
  const de = read("i18n/de/studio.js");
  (js.match(/t\("ar\.[a-zA-Z]+"/g) || []).map((x) => x.slice(3, -1)).concat(["ar.dupDone", "ar.delDone", "ar.moveDone", "ar.copyDone"]).forEach((k) => {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  });
  ["studio/help.en.txt", "studio/help.el.txt", "i18n/de/help/studio.txt"].forEach((f) => assert.match(read(f), /^## Arranger$/m, f));
});
