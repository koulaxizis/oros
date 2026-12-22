// orOS Studio P5 Print for REAPER (STUDIO-NULL-PARITY, plan
// orOS-20261208-parity-1; rpp.js 1.14.0): a clip whose sound only Studio's
// own DSP makes (stretch with the pitch kept, semitones, formants, stretch
// markers, the pitch envelope, reverse, a looped clip's spectral edits) is
// printed on Save to REAPER as the item's active take ("Media/orOS print/
// <name>-<key>.wav", 32-bit float, rate 1 or the clip's rate, no pitch
// change); the take it came from stays; the print's .json brings the
// Studio-only fields back on import, only while the key still matches.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const R = require("../studio/rpp.js");
const SP = require("../studio/package.js");
const C = require("../studio/core.js");

const G = (n) => "{" + String(n).padStart(8, "0") + "-0000-4000-8000-000000000000}";
function rpp(items) {
  return ["<REAPER_PROJECT 0.1 \"7.86/win64\" 1765100000", "  TEMPO 120 4 4 0", "  MASTER_VOLUME 1 0 -1 -1 1",
    "  <TRACK " + G(1), "    NAME Voice", "    VOLPAN 1 0 -1 -1 1", "    TRACKID " + G(1), ...(items || []), "  >", ">"].join("\r\n") + "\r\n";
}
const item = (o) => [
  "    <ITEM", "      POSITION 2", "      LENGTH 4", "      LOOP 0", "      IGUID " + G(50), "      NAME vox.wav", "      VOLPAN 0.5 -0.25 1 -1",
  "      SOFFS 1", "      PLAYRATE " + ((o && o.r) || 1) + " " + ((o && o.pp) ? 1 : 0) + " " + ((o && o.st) || 0) + " -1 0 0.0025", "      CHANMODE 0", "      GUID " + G(51),
  "      <SOURCE WAVE", "        FILE \"Media\\vox.wav\"", "      >", ...((o && o.extra) || []), "    >"];
const BASE = "/internal/Drive/PC/Songs/Test";
const O = (more) => Object.assign({ base: BASE, name: "Test", guid: (() => { let n = 7000; return () => G(++n); })() }, more);
function open(text, o) {
  const pk = R.toPackage(text, o);
  const p = SP.parse(pk.content, { newId: (k) => C.newId(k, Math.random), now: 1 });
  const L = R.linkOf(text, o, p.ids);
  return { pk, p, link: L.link, cur: { project: p.project, tracks: p.tracks, clips: p.clips, sources: p.sources } };
}
const SM = [[0, 0], [1.5, 1.8], [3, 3.2]];

test("P5: printKey follows every field that makes the copy, and only those", () => {
  const c = { s: "x", off: 1, len: 4, r: 1.25, pp: 1, st: 2, sm: SM };
  const k = R.printKey(c, "Media\\vox.wav");
  assert.match(k, /^[0-9a-f]{16}$/);
  assert.equal(R.printKey(c, "/internal/Drive/PC/Songs/Test/Media/vox.wav"), k, "the file's name, whatever its folder or slashes");
  assert.equal(R.printKey(Object.assign({}, c, { off: 3, len: 1, gain: -3, pan: 20 }), "vox.wav"), k, "offset, length, gain and pan are REAPER's");
  for (const ch of [{ r: 1.5 }, { pp: 0 }, { st: 3 }, { fm: 1 }, { sm: [[0, 0], [1, 1.1]] }, { ep: [[0, 1]] }, { rv: 1 }, { sp: [{ a: 1, b: 2, lo: 100, hi: 200, g: -6 }] }])
    assert.notEqual(R.printKey(Object.assign({}, c, ch), "vox.wav"), k, JSON.stringify(ch));
  assert.equal(R.printKey(Object.assign({}, c, { pp: 0, r: 2 }), "vox.wav"), R.printKey(Object.assign({}, c, { pp: 0, r: 0.5 }), "vox.wav"), "pitch moving: the rate is REAPER's resampling");
  assert.equal(R.printName("Lead \"vox\".wav", k), "Media/orOS print/Lead vox-" + k + ".wav");
  const side = JSON.parse(R.printSideText(Object.assign({ gain: -2 }, c), k));
  assert.deepEqual(side, { orOS: "studio-print", v: 1, k, c: { sm: SM } });
});

test("P5: Save writes the print as the active take, the take it came from stays; open brings the clip back", () => {
  const text = rpp(item({ r: 1.25, pp: 1 }));
  const a = open(text, O());
  const sc = Object.assign({}, a.cur.clips[0], { sm: SM, st: 0 });
  const key = R.printKey(sc, "vox.wav"), rel = R.printName("vox.wav", key);
  const out = R.patch(text, Object.assign({}, a.cur, { clips: [sc] }), a.link, O({ prints: { [sc.id]: { rel, key } } }));
  assert.ok(out.changed >= 1);
  const t = out.text;
  assert.match(t, /\r\n      TAKE SEL\r\n      NAME "vox\.wav \(orOS\)"\r\n      TAKEVOLPAN -0\.25 0\.5 -1\r\n      SOFFS 0\.8\r\n      PLAYRATE 1 0 0 -1 0 0\.0025\r\n      CHANMODE 0\r\n      GUID \{[0-9A-F-]+\}\r\n      <SOURCE WAVE\r\n        FILE "Media\\orOS print\\vox-[0-9a-f]{16}\.wav"\r\n      >\r\n    >/, "backslashes like the project");
  assert.match(t, /PLAYRATE 1\.25 1 0 -1 0 0\.0025[\s\S]*FILE "Media\\vox\.wav"[\s\S]*TAKE SEL/, "the first take as it was");
  assert.deepEqual(R.printFiles(t), [rel]);
  // open again with the .json: one clip (no take lane), the Studio-only fields back, the first take's own settings
  const side = { [rel]: JSON.parse(R.printSideText(sc, key)) };
  const pk = R.toPackage(t, O({ printSide: side }));
  const cl = JSON.parse(JSON.stringify(SP.parse(pk.content, { newId: (k) => C.newId(k, Math.random), now: 1 }).clips));
  assert.equal(cl.length, 1, "the print is not a take lane");
  assert.deepEqual(cl[0].sm, SM);
  assert.equal(cl[0].r, 1.25); assert.equal(cl[0].pp, 1); assert.equal(cl[0].off, 1); assert.equal(cl[0].gain, sc.gain); assert.equal(cl[0].pan, sc.pan);
  assert.ok(!pk.report.some((x) => x.k === "print"));
  // without the .json, or after the take was changed in REAPER: the first take alone, reported
  const pk2 = R.toPackage(t, O());
  assert.ok(pk2.report.some((x) => x.k === "print"));
  const t3 = t.replace("PLAYRATE 1.25 1 0", "PLAYRATE 1.5 1 0");
  const pk3 = R.toPackage(t3, O({ printSide: side }));
  assert.ok(pk3.report.some((x) => x.k === "print"), "the key no longer matches");
  assert.equal(SP.parse(pk3.content, { newId: (k) => C.newId(k, Math.random), now: 1 }).clips[0].sm, undefined);
});

test("P5: saving again changes nothing; a new key swaps the file; no print selects the first take again", () => {
  const text0 = rpp(item({ r: 1.25, pp: 1 }));
  const a0 = open(text0, O());
  const sc = Object.assign({}, a0.cur.clips[0], { sm: SM });
  const key = R.printKey(sc, "vox.wav"), rel = R.printName("vox.wav", key);
  const t1 = R.patch(text0, Object.assign({}, a0.cur, { clips: [sc] }), a0.link, O({ prints: { [sc.id]: { rel, key } } })).text;
  const side = { [rel]: JSON.parse(R.printSideText(sc, key)) };
  const a1 = open(t1, O({ printSide: side }));
  const c1 = a1.cur.clips[0];
  const same = R.patch(t1, a1.cur, a1.link, O({ printSide: side, prints: { [c1.id]: { rel, key } } }));
  assert.equal(same.changed, 0, "nothing to write");
  assert.equal(same.text, t1);
  // the clip moves and gets louder: both takes follow (item lines, the print's TAKEVOLPAN as the first take's)
  const moved = R.patch(t1, Object.assign({}, a1.cur, { clips: [Object.assign({}, c1, { at: 3, pan: 50 })] }), a1.link, O({ printSide: side, prints: { [c1.id]: { rel, key } } })).text;
  assert.match(moved, /POSITION 3\r\n/);
  assert.match(moved, /VOLPAN 0\.5 0\.5 1 -1/);
  assert.match(moved, /TAKEVOLPAN 0\.5 0\.5 -1/);
  // other stretch markers: a new print file in the same take
  const c2 = Object.assign({}, c1, { sm: [[0, 0], [2, 2.5]] }), k2 = R.printKey(c2, "vox.wav"), rel2 = R.printName("vox.wav", k2);
  const t2 = R.patch(t1, Object.assign({}, a1.cur, { clips: [c2] }), a1.link, O({ printSide: side, prints: { [c2.id]: { rel: rel2, key: k2 } } })).text;
  assert.deepEqual(R.printFiles(t2), [rel2]);
  assert.equal(t2.split("TAKE SEL").length, 2, "still one print take");
  // the stretch taken away in Studio: the print goes, the first take plays
  const c3 = Object.assign({}, c1); delete c3.sm; c3.pp = 0; c3.r = 1;
  const t3 = R.patch(t1, Object.assign({}, a1.cur, { clips: [c3] }), a1.link, O({ printSide: side, prints: {} })).text;
  assert.equal(R.printFiles(t3).length, 0);
  assert.ok(!/\bTAKE\b/.test(t3), "no TAKE line left");
  assert.match(t3, /PLAYRATE 1 0 0 -1 0 0\.0025/);
  // REAPER's user picked the first take: Studio's next save plays its print again
  const t4 = t1.replace("TAKE SEL", "TAKE");
  const a4 = open(t4, O({ printSide: side }));
  const c4 = Object.assign({}, a4.cur.clips[0], { sm: SM });
  const t5 = R.patch(t4, Object.assign({}, a4.cur, { clips: [c4] }), a4.link, O({ printSide: side, prints: { [c4.id]: { rel, key } } })).text;
  assert.match(t5, /\r\n      TAKE SEL\r\n/);
  // a print Studio could not make now (file not loaded): the item keeps its print
  const t6 = R.patch(t1, Object.assign({}, a1.cur, { clips: [Object.assign({}, c1, { at: 2.5 })] }), a1.link, O({ printSide: side, prints: { [c1.id]: { keep: 1 } } })).text;
  assert.deepEqual(R.printFiles(t6), [rel]);
});

test("P5: a new clip gets its print take; media from outside the folder come in through o.media", () => {
  const text = rpp([]);
  const a = open(text, O());
  const tr = a.cur.tracks[0];
  const src = { id: "s1", name: "stem.wav", dur: 8, ch: 2, media: "", drive: "/internal/Studio/audio/stem.wav" };
  const c = { id: "c1", t: tr.id, s: "s1", at: 0, off: 0, len: 4, gain: 0, fi: 0, fo: 0, st: 3, name: "Stem" };
  const cur = Object.assign({}, a.cur, { sources: [src], clips: [c] });
  const none = R.patch(text, cur, a.link, O());
  assert.ok(none.report.some((x) => x.k === "rt.media"), "outside the folder: not written");
  const key = R.printKey(c, "stem.wav"), rel = R.printName("Stem", key);
  const out = R.patch(text, cur, a.link, O({ media: { s1: "Media/stem.wav" }, prints: { c1: { rel, key } } }));
  assert.ok(!out.report.some((x) => x.k === "rt.media"));
  assert.match(out.text, /FILE Media\/stem\.wav\r\n      >\r\n      TAKE SEL\r\n      NAME "Stem \(orOS\)"\r\n      TAKEVOLPAN 0 1 -1\r\n      SOFFS 0\r\n      PLAYRATE 1 0 0 -1 0 0\.0025[\s\S]*FILE "Media\/orOS print\/Stem-[0-9a-f]{16}\.wav"/);
  assert.match(out.text, /PLAYRATE 1 0 3 -1 0 0\.0025/, "the first take keeps REAPER's own semitones");
  const noPrint = R.patch(text, cur, a.link, O({ media: { s1: "Media/stem.wav" } }));
  assert.ok(noPrint.report.some((x) => x.k === "rt.clip" && /print/.test(x.x)), "a print that could not be made is reported");
});

test("P5: 32-bit float WAV keeps the samples exactly", () => {
  const L = new Float32Array([0, 0.5, -1.25, 1e-9]), Rr = new Float32Array([1, -0.5, 0.25, 2]);
  const b = C.wavBytes([L, Rr], 48000, 32), dv = new DataView(b.buffer);
  assert.equal(String.fromCharCode(...b.slice(0, 4)), "RIFF");
  assert.equal(dv.getUint16(20, true), 3, "IEEE float");
  assert.equal(dv.getUint16(34, true), 32);
  assert.equal(dv.getUint32(40, true), 4 * 2 * 4);
  const back = []; for (let i = 0; i < 8; i++) back.push(dv.getFloat32(44 + 4 * i, true));
  assert.deepEqual(back, [0, 1, 0.5, -0.5, -1.25, 0.25, Math.fround(1e-9), 2], "no clipping, no rounding");
  assert.equal(new DataView(C.wavBytes([L], 44100, 16).buffer).getUint16(20, true), 1, "16-bit stays PCM");
});

test("P5: Studio wiring (rppSave prints, reads the .json, copies media; strings EN/EL/DE)", () => {
  const s = read("studio/studio.js"), de = read("i18n/de/studio.js");
  assert.match(s, /function printNeeded\(c\) \{ return !C\.isMidi\(c\) && !c\.ln && \(stretchNeeded\(c\) \|\| c\.rv === 1/);
  assert.match(s, /C\.wavBytes\(chans, b\.sampleRate, 32\)/);
  assert.match(s, /ensureStretch\(true\)/);
  assert.match(s, /prints: p5\.prints, media: p5\.media, printSide: p5\.side/);
  assert.match(s, /rppPrintSide\(R, base, text\)\.then\(function \(x\) \{ side = x; \}\)/, "import reads the .json");
  for (const k of ["rt.printing", "rt.prints", "rt.copied", "rpp.r.print"]) {
    assert.equal(s.split('"' + k + '": ').length - 1, 2, k + " EN + EL");
    assert.ok(de.includes('"' + k + '"'), k + " DE");
  }
  assert.equal(R.VERSION, "1.14.0");
});
