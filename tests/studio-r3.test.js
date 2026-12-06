// STUDIO-DAW R3: count-in before a recording, punch in/out on the time
// selection, MIDI loop recording into take lanes.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "studio/core.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("notesWindow keeps what lies in the window, from 0; a note a hair early starts on the beat", () => {
  const notes = [[60, -0.5, 0.2, 90], [62, -0.03, 0.5, 90], [64, 1, 3, 100], [65, 2.5, 0.2, 80]];
  const cc = [[-0.2, 64, 127], [0.5, 1, 40], [3, 1, 80]];
  const w = C.notesWindow(notes, cc, 0, 2, 0.05);
  assert.deepEqual(w.n, [[62, 0, 0.47, 90], [64, 1, 1, 100]]);
  assert.deepEqual(w.cc, [[0.5, 1, 40]]);
  assert.deepEqual(C.notesWindow(notes, cc, 0, Infinity, 0).n.map((q) => q[0]), [64, 65], "no tolerance: the early note goes");
  assert.deepEqual(C.notesWindow(notes, null, 1, 3).n, [[64, 0, 2, 100], [65, 1.5, 0.2, 80]]);
});

test("countIn: bars of clicks at the tempo where the take starts, the first beat of each bar accented", () => {
  const map = C.tempoMap({ bpm: 120, sig: 4 });
  const ci = C.countIn(map, 10, 1);
  assert.deepEqual(ci.map((q) => q.dt), [2, 1.5, 1, 0.5]);
  assert.deepEqual(ci.map((q) => q.accent), [true, false, false, false]);
  assert.equal(C.countIn(map, 0, 2).length, 8, "also at the very start: the clicks come before the song plays");
  assert.equal(C.countIn(map, 3, 0).length, 0);
  const m3 = C.tempoMap({ bpm: 60, sig: 3, tm: [{ t: 0, bpm: 60, sig: 3 }, { t: 6, bpm: 120, sig: 4 }] });
  assert.deepEqual(C.countIn(m3, 2, 1).map((q) => q.dt), [3, 2, 1]);
  assert.deepEqual(C.countIn(m3, 8, 1).map((q) => q.dt), [2, 1.5, 1, 0.5]);
});

test("punchWindow: a time selection with the loop off when punch is on", () => {
  assert.deepEqual(C.punchWindow({ on: false, a: 4, b: 8 }, true, 2), { a: 4, b: 8 });
  assert.deepEqual(C.punchWindow({ on: true, a: 4, b: 8 }, true, 2), { a: 2, b: null }, "the loop on: loop recording");
  assert.deepEqual(C.punchWindow({ on: false, a: 4, b: 8 }, false, 2), { a: 2, b: null });
  assert.deepEqual(C.punchWindow({ on: false, a: 0, b: 0 }, true, 2), { a: 2, b: null });
});

test("MIDI loop recording: each round its own notes, the comp has no overlap", () => {
  const c = { id: "cmid0001", m: 1, p: "pabc0001", t: "taaa0001", at: 1, off: 0, len: 9, gain: 0,
    n: [[60, 0.5, 0.5, 100], [62, 3.2, 0.3, 100], [64, 3.9, 0.5, 100], [65, 7.5, 0.2, 100]], cc: [[3.5, 1, 20]] };
  const r = C.loopRounds(c, 0, 4);                // first pass 1..4, then rounds 0..4
  assert.deepEqual(r.map((x) => [x.at, x.len]), [[1, 3], [0, 4], [0, 2]]);
  assert.deepEqual(r[0].n, [[60, 0.5, 0.5, 100]]);
  assert.deepEqual(r[1].n, [[62, 0.2, 0.3, 100], [64, 0.9, 0.5, 100]]);
  assert.deepEqual(r[1].cc, [[0.5, 1, 20]]);
  assert.deepEqual(r[2].n, [[65, 0.5, 0.2, 100]]);
  assert.equal(C.compRound(r, 0, 4), 1, "the last whole round goes into the comp");
  const ops = C.compTake([], Object.assign({}, r[1], { ln: 2 }), 0, 4, () => "cnew0001");
  assert.equal(ops.put[0].at, 0); assert.equal(ops.put[0].len, 4);
});

test("Studio: count-in clicks, punch out, the windows applied to audio and MIDI takes, settings, strings, help", () => {
  const js = read("studio/studio.js"), html = read("studio/index.html"), de = read("i18n/de/studio.js");
  assert.match(js, /var t0 = a\.currentTime \+ 0\.06 \+ \(opts\.delay \|\| 0\);/);
  assert.match(js, /\(opts\.cin \|\| \[\]\)\.forEach\(function \(q\) \{ playing\.clicks\.push\(scheduleClick\(a, t0 - q\.dt, q\.accent\)\); \}\);/);
  assert.match(js, /if \(pr && pr\.keepB != null && position\(\) >= pr\.keepB \+ 0\.15\) \{ stopRecording\(\); return; \}/);
  assert.match(js, /if \(r\.keepA != null && at < r\.keepA\)/);
  assert.match(js, /var w = C\.notesWindow\(r\.notes, r\.cc, x0, x1, 0\.05\);/);
  assert.match(js, /if \(r\.loop\) kept = landTake\(tr, clip, r\.loop\);/);
  assert.match(js, /cin: int\(p\.cin, 0, 2, 0\)/);
  for (const id of ["cin-in", "punch-in"]) assert.ok(html.includes('id="' + id + '"'), id);
  const keys = [...new Set((js.match(/"rc\.[a-zA-Z0-9]+"/g) || []).map((s) => s.slice(1, -1)))]
    .concat(["rc.sec", "rc.cin", "rc.cin0", "rc.cin1", "rc.cin2", "rc.punch", "rc.hint", "ac.cin", "ac.punch"]);
  for (const k of new Set(keys)) {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  }
  assert.ok(read("studio/help.en.txt").includes("- Count-in (settings › Recording)"));
  assert.ok(read("studio/help.el.txt").includes("- Μέτρημα (ρυθμίσεις › Ηχογράφηση)"));
  assert.ok(read("i18n/de/help/studio.txt").includes("- Einzählen (Einstellungen › Aufnahme)"));
});
