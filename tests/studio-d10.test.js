// STUDIO-DAW D10: the tempo map (bars, beats and the grid under tempo and
// time-signature changes), regions, stems and the export step's new fields.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const C = require("../studio/core.js");

const ROOT = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, (msg || "") + " " + a + " vs " + b);

test("one tempo: the map gives what bpm and sig give", () => {
  const m = C.tempoMap({ bpm: 97, sig: 3 });
  assert.strictEqual(m.length, 1);
  [0, 0.31, 1.7, 5.55, 13.2, 60.01].forEach(x => {
    ["bar", "beat", "8", "16", "off"].forEach(g => near(C.snapAt(m, x, g), C.snap(x, 97, 3, g), g));
    assert.deepStrictEqual((({ bar, beat }) => ({ bar, beat }))(C.barBeatAt(m, x)), (({ bar, beat }) => ({ bar, beat }))(C.barBeat(x, 97, 3)));
  });
  assert.deepStrictEqual(C.barLines(m, 0, 4).map(q => q.n), [1, 2, 3]);
  assert.deepStrictEqual(C.tempoMap(null)[0], { t: 0, bpm: 120, sig: 4, beat: 0, b0: 0 });
});

test("tempo and time-signature changes: bars, beats, the click and the grid follow", () => {
  const m = C.tempoMap({ bpm: 120, sig: 4, tm: [{ t: 0, bpm: 120 }, { t: 4, bpm: 60, sig: 3 }, { t: 10, bpm: 90 }] });
  assert.deepStrictEqual(m.map(g => [g.t, g.bpm, g.sig, g.beat, g.b0]), [[0, 120, 4, 0, 0], [4, 60, 3, 8, 2], [10, 90, 3, 14, 4]]);
  assert.deepStrictEqual(C.barLines(m, 0, 16), [{ t: 0, n: 1 }, { t: 2, n: 2 }, { t: 4, n: 3 }, { t: 7, n: 4 }, { t: 10, n: 5 }, { t: 12, n: 6 }, { t: 14, n: 7 }, { t: 16, n: 8 }]);
  assert.deepStrictEqual((({ bar, beat }) => ({ bar, beat }))(C.barBeatAt(m, 5.5)), { bar: 3, beat: 2 });
  near(C.beatAtSec(m, 11), 15.5);
  near(C.secAtBeat(m, 9), 5);
  near(C.secAtBeat(m, 15.5), 11);
  assert.ok(C.beatIsBar(m, 8) && C.beatIsBar(m, 11) && !C.beatIsBar(m, 9) && C.beatIsBar(m, 17));
  near(C.snapAt(m, 4.4, "bar"), 4, "a change is a grid line");
  near(C.snapAt(m, 6.2, "bar"), 7);
  near(C.snapAt(m, 10.5, "beat"), 10 + 2 / 3);
  near(C.snapAt(m, 3.9, "beat"), 4);
  near(C.gridStepAt(m, 5, "bar"), 3);
  // a change between bars with the same signature: the bars go on from where they were
  const m2 = C.tempoMap({ bpm: 120, sig: 4, tm: [{ t: 0, bpm: 120 }, { t: 3, bpm: 60 }] });
  near(m2[1].b0, 1.5);
  assert.deepStrictEqual(C.barLines(m2, 0, 9).map(q => [q.t, q.n]), [[0, 1], [2, 2], [5, 3], [9, 4]]);
});

test("the project keeps its tempo changes and regions", () => {
  const p = C.normProject({ id: "paaaaaaa1", m: 0, name: "S", bpm: 100, sig: 4,
    tm: [{ t: 0, bpm: 80 }, { t: 8, bpm: 140, sig: 3 }, { t: 6, bpm: 90 }], rg: [{ a: 4, b: 8, n: "Chorus" }, { a: 0, b: 4, n: "Intro" }, { a: 2, b: 2 }] });
  assert.deepStrictEqual(p.tm, [{ t: 0, bpm: 100 }, { t: 8, bpm: 140, sig: 3 }], "the first is the song's tempo; out of order is dropped");
  assert.deepStrictEqual(p.rg.map(q => q.n), ["Intro", "Chorus"]);
  assert.ok(!("tm" in C.normProject({ id: "paaaaaaa1", m: 0, bpm: 100, tm: [{ t: 0, bpm: 100 }] })), "one tempo needs no map");
});

test("Claude exports stems, some tracks, dry, a region; the outline names them", () => {
  const CMD = require("../studio/commands.js");
  const PID = "psong001";
  const data = C.mergeStudio({
    projects: [{ id: PID, m: 1, name: "Song", bpm: 120, sig: 4, tm: [{ t: 0, bpm: 120 }, { t: 16, bpm: 100, sig: 3 }], rg: [{ a: 0, b: 8, n: "Verse" }, { a: 8, b: 16, n: "Chorus" }] }],
    tracks: [{ id: "tvocal01", m: 1, p: PID, name: "Vocals", ord: 0 }, { id: "tbass001", m: 1, p: PID, name: "Bass", ord: 1 }],
    sources: [], clips: [], tombs: {}
  }, null);
  assert.ok(CMD.check([{ op: "export", out: "Drive/Mixes", stems: "on", dry: "on", region: "Chorus" }]).ok);
  assert.ok(!CMD.check([{ op: "export", out: "Drive/Mixes", stems: "maybe" }]).ok);
  const all = CMD.exportPlan(data, PID, { stems: "on", dry: "on", region: "chorus" });
  assert.deepStrictEqual(all.tracks, ["tvocal01", "tbass001"]);
  assert.strictEqual(all.dry, true);
  assert.deepStrictEqual(all.region, { a: 8, b: 16, n: "Chorus" });
  assert.deepStrictEqual(CMD.exportPlan(data, PID, { tracks: "2", region: "1" }).tracks, ["tbass001"]);
  assert.strictEqual(CMD.exportPlan(data, PID, { tracks: "2", region: "1" }).region.n, "Verse");
  assert.deepStrictEqual(CMD.exportPlan(data, PID, {}), { tracks: null, region: null, dry: false }, "the mix, as before");
  assert.strictEqual(CMD.exportPlan(data, PID, { region: "Bridge" }).err, "noRegion");
  assert.strictEqual(CMD.exportPlan(data, PID, { tracks: "Drums" }).err, "noTrack");
  const o = CMD.outline({ id: PID, store: data });
  assert.deepStrictEqual(o.tempoChanges, [{ at: 16, bpm: 100, sig: 3 }]);
  assert.deepStrictEqual(o.regions, [{ n: 1, name: "Verse", from: 0, to: 8 }, { n: 2, name: "Chorus", from: 8, to: 16 }]);
  ["stems", "dry", "region"].forEach(k => assert.ok(CMD.GUIDE.includes(k), k));
});

test("wiring: the grid, the click and the ruler use the map; stems render dry or through the master", () => {
  const st = read("studio/studio.js"), html = read("studio/index.html"), css = read("studio/studio.css");
  assert.ok(!/C\.snap\(/.test(st), "every snap goes through the map");
  assert.match(st, /function snapP\(sec, grid\) \{ return C\.snapAt\(tmap\(\), sec, grid\); \}/);
  assert.match(st, /scheduleClick\(a, when, C\.beatIsBar\(map, ps\.beat\)\)/);
  assert.match(st, /hz = C\.beatIsBar\(map, k\) \? 1600 : 1000/);
  assert.match(st, /C\.barLines\(map, 0, total, every\)/);
  assert.match(st, /var bb = C\.barBeatAt\(tmap\(\), pos\);/);
  assert.match(st, /function renderMix\(r, rate, only, dry\)/);
  assert.match(st, /var n = dry \? null : FX\.insert\(a, "master", proj\.fx, to, offline, null, extra\);/);
  assert.match(st, /function dryFx\(list\) \{ var x = FX\.instrumentOf\(list\); return x \? list\.slice\(0, list\.indexOf\(x\) \+ 1\) : \[\]; \}/);
  assert.match(st, /renderMix\(r, rate, id, dry\)/);
  assert.match(read("studio/assist.js"), /H\.exportAs\(st\.fmt, st\)\.then\(function \(x\) \{ return Array\.isArray\(x\) && x\.length \? x : x && !Array\.isArray\(x\) \? \[x\] : why\(\); \}\)/);
  assert.match(css, /background:\n    var\(--grid, repeating-linear-gradient/);
  ["tc-btn", "tc-dlg", "tc-list", "tc-add", "rg-list", "rg-add", "export-stems", "sx-dlg", "sx-list", "sx-fx", "sx-go"].forEach(id =>
    assert.strictEqual(html.split('id="' + id + '"').length - 1, 1, id));
  ["tc.btn", "tc.title", "tc.hint", "rg.add", "rg.export", "export.region", "st.btn", "st.hint", "st.dry", "st.done"].forEach(k =>
    assert.strictEqual(st.split('"' + k + '":').length - 1, 2, k + " in EN and EL"));
});

test("no function of studio.js is declared twice (the later one would win silently)", () => {
  const names = (read("studio/studio.js").match(/^  function [A-Za-z0-9_$]+/gm) || []).map(x => x.slice(11));
  assert.deepStrictEqual(names.filter((n, i) => names.indexOf(n) !== i), []);
});
