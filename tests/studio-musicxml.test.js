// NOTE-1 (ΠΡΦ-4): Studio's MusicXML writer and reader (studio/musicxml.js).
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const M = require("../studio/musicxml.js");

function same(a, b) {
  const k = (q) => q[0] + "@" + q[1].toFixed(3) + "+" + q[2].toFixed(3);
  assert.deepStrictEqual(a.map(k).sort(), b.map(k).sort());
}

test("notes on the grid come back the same, with ties over the bar line", () => {
  const notes = [[60, 0, 1, 90], [64, 0, 1, 90], [67, 1.5, 0.5, 80], [72, 3, 2, 100], [62, 5.25, 0.25, 64], [65, 6, 1 / 3, 70], [67, 6 + 1 / 3, 1 / 3, 70], [69, 6 + 2 / 3, 1 / 3, 70]];
  const w = M.write({ title: "Test", bpm: 100, sig: 4, parts: [{ name: "Lead", prog: 0, notes }] });
  assert.strictEqual(w.bars, 2);
  assert.match(w.xml, /<tie type="start"\/>/);
  assert.match(w.xml, /<time-modification>/);
  const r = M.read(w.xml);
  assert.strictEqual(r.title, "Test");
  assert.strictEqual(r.bpm, 100);
  assert.deepStrictEqual(r.sig, [4, 4]);
  assert.strictEqual(r.parts.length, 1);
  assert.strictEqual(r.parts[0].name, "Lead");
  assert.strictEqual(r.parts[0].prog, 0);
  same(r.parts[0].notes, notes);
  r.parts[0].notes.forEach((q) => assert.ok(q[3] >= 60 && q[3] <= 101, "velocity kept: " + q[3]));
});

test("notes off the grid are rounded to sixteenths or triplets", () => {
  assert.strictEqual(M.snap(0.26), 3);          // a sixteenth
  assert.strictEqual(M.snap(0.34), 4);          // an eighth-note triplet
  assert.strictEqual(M.snap(0.5), 6);
  const w = M.write({ sig: 3, parts: [{ notes: [[60, 0.02, 0.97, 90]] }] });
  const r = M.read(w.xml);
  same(r.parts[0].notes, [[60, 0, 1, 90]]);
  assert.deepStrictEqual(r.sig, [3, 4]);
});

test("every written value is one MusicXML knows, and pieces add up", () => {
  for (let pos = 0; pos < 48; pos++) {
    for (let len = 1; len <= 48 - pos; len++) {
      const ps = M.pieces(pos, len);
      assert.strictEqual(ps.reduce((a, b) => a + b, 0), len);
    }
  }
  assert.deepStrictEqual(M.pieces(0, 48), [48]);
  assert.deepStrictEqual(M.pieces(6, 12), [12]);         // an off-beat quarter stays one quarter
  assert.deepStrictEqual(M.pieces(3, 12), [6, 3, 3]);    // a quarter a sixteenth late is tied at the beat
  assert.deepStrictEqual(M.pieces(0, 18), [18]);         // a dotted quarter on the beat
});

test("overlapping notes go to separate voices; same start and end make a chord", () => {
  const vs = M.voicesOf([[60, 0, 4, 90], [64, 0, 4, 90], [72, 1, 1, 90], [74, 2, 1, 90]]);
  assert.strictEqual(vs.length, 2);
  assert.deepStrictEqual(vs[0][0].ps, [60, 64]);
  assert.strictEqual(vs[1].length, 2);
  const many = [];
  for (let i = 0; i < 8; i++) many.push([60 + i, i * 0.25, 4, 90]);
  assert.ok(M.voicesOf(many).length <= 4);
  const w = M.write({ parts: [{ notes: [[60, 0, 4, 90], [64, 0, 4, 90], [72, 1, 1, 90]] }] });
  assert.match(w.xml, /<backup><duration>48<\/duration><\/backup>/);
  same(M.read(w.xml).parts[0].notes, [[60, 0, 4, 90], [64, 0, 4, 90], [72, 1, 1, 90]]);
});

test("the key gives the signature and the spelling; chords become symbols", () => {
  assert.strictEqual(M.fifthsOf({ k: 2, s: "major" }), 2);
  assert.strictEqual(M.fifthsOf({ k: 2, s: "minor" }), -1);
  assert.strictEqual(M.fifthsOf({ k: 5, s: "major" }), -1);
  assert.strictEqual(M.fifthsOf(null), 0);
  const w = M.write({ key: { k: 5, s: "major" }, parts: [{ notes: [[70, 0, 1, 90]] }], chords: [{ beat: 0, len: 4, root: 10, q: "maj7" }, { beat: 2, len: 2, root: 7, q: "min" }] });
  assert.match(w.xml, /<fifths>-1<\/fifths><mode>major<\/mode>/);
  assert.match(w.xml, /<step>B<\/step><alter>-1<\/alter>/);         // B flat, not A sharp
  assert.match(w.xml, /<root-step>B<\/root-step><root-alter>-1<\/root-alter><\/root><kind text="maj7">major-seventh<\/kind>/);
  assert.match(w.xml, /<kind text="m">minor<\/kind><offset>|<kind text="m">minor<\/kind><\/harmony><note>/);
  assert.deepStrictEqual(M.studioKey({ fifths: -1, mode: "major" }), { k: 5, s: "major" });
  assert.deepStrictEqual(M.studioKey({ fifths: 1, mode: "minor" }), { k: 4, s: "minor" });
});

test("names are escaped, drum parts and empty songs are left out", () => {
  const w = M.write({ title: 'A "&" <b>', parts: [{ name: "<script>", notes: [[60, 0, 1, 90]] }, { name: "Drums", drums: true, notes: [[36, 0, 1, 90]] }] });
  assert.ok(!/<script>/.test(w.xml));
  assert.match(w.xml, /&lt;script&gt;/);
  assert.strictEqual(w.parts, 1);
  assert.strictEqual(M.write({ parts: [] }), null);
  assert.strictEqual(M.write({ parts: [{ drums: true, notes: [[36, 0, 1, 90]] }] }), null);
});

test("a score from another program: DOCTYPE, chords, backup, ties, a transposing part, a pickup", () => {
  const xml = fs.readFileSync(path.join(__dirname, "fixtures", "musicxml", "other.musicxml"), "utf8");
  const r = M.read(xml);
  assert.strictEqual(r.title, "Μικρό τραγούδι");
  assert.strictEqual(r.bpm, 90);
  assert.deepStrictEqual(r.sig, [3, 4]);
  assert.deepStrictEqual(r.key, { fifths: 1, mode: "major" });
  assert.strictEqual(r.parts.length, 2);
  const [fl, cl] = r.parts;
  assert.strictEqual(fl.name, "Flute");
  assert.strictEqual(fl.prog, 73);
  // pickup: one beat, then a bar of 3/4 with a chord and a second voice, then a tied note
  same(fl.notes, [[67, 0, 1, 0], [71, 1, 2, 0], [74, 1, 2, 0], [62, 1, 1, 0], [64, 2, 1, 0], [79, 4, 3, 0]]);
  // the clarinet in B flat sounds a tone lower than written
  same(cl.notes, [[60, 0, 1, 0]]);
  assert.strictEqual(fl.notes[0][3], 72);                 // dynamics="80" → velocity 72
});

test("a timewise score and a percussion part are read too", () => {
  const xml = '<?xml version="1.0"?><score-timewise><part-list><score-part id="P1"><part-name>Kit</part-name>' +
    '<midi-instrument id="P1-X1"><midi-channel>10</midi-channel><midi-unpitched>37</midi-unpitched></midi-instrument></score-part></part-list>' +
    '<measure number="1"><part id="P1"><attributes><divisions>2</divisions><clef><sign>percussion</sign></clef></attributes>' +
    '<note><unpitched><display-step>C</display-step><display-octave>4</display-octave></unpitched><duration>2</duration><instrument id="P1-X1"/></note>' +
    '<note><rest/><duration>6</duration></note></part></measure></score-timewise>';
  const r = M.read(xml);
  assert.strictEqual(r.parts.length, 1);
  assert.strictEqual(r.parts[0].drums, true);
  same(r.parts[0].notes, [[36, 0, 1, 0]]);
});

test("the reader never fetches or expands anything and refuses what is not a score", () => {
  const evil = '<?xml version="1.0"?><!DOCTYPE score-partwise [<!ENTITY x SYSTEM "file:///etc/passwd"><!ENTITY y "boom">]>' +
    '<score-partwise><work><work-title>&x;&y;&lt;ok&gt;&#65;</work-title></work><part-list/></score-partwise>';
  const r = M.read(evil);
  assert.strictEqual(r.title, "&x;&y;<ok>A");
  assert.throws(() => M.read("<html><body>no</body></html>"), /notscore/);
  assert.throws(() => M.read("<score-partwise><part>"), /xml/);
  assert.throws(() => M.read("not xml at all"), /xml/);
  let deep = "";
  for (let i = 0; i < 100; i++) deep += "<a>";
  assert.throws(() => M.read("<score-partwise>" + deep), /xml/);
});

test("fromProject reads a Studio project's instrument tracks in beats", () => {
  const C = require("../studio/core.js");
  const data = { projects: [{ id: "p1", m: 0, name: "Song", bpm: 120, sig: 4, key: { k: 7, s: "major" } }],
    tracks: [{ id: "t1", m: 0, p: "p1", name: "Keys", inst: "piano", o: 0 }, { id: "t2", m: 0, p: "p1", name: "Kit", inst: "drums", o: 1 }],
    clips: [{ id: "c1", m: 0, p: "p1", t: "t1", at: 2, off: 0, len: 4, n: [[60, 0, 0.5, 90], [62, 0.5, 0.5, 90]] },
            { id: "c2", m: 0, p: "p1", t: "t2", at: 0, off: 0, len: 2, n: [[36, 0, 0.25, 100]] }] };
  const s = M.fromProject(C, data, "p1");
  assert.strictEqual(s.title, "Song");
  assert.strictEqual(s.bpm, 120);
  assert.deepStrictEqual(s.key, { k: 7, s: "major" });
  const keys = s.parts.find((p) => p.id === "t1");
  same(keys.notes, [[60, 4, 1, 90], [62, 5, 1, 90]]);
  assert.strictEqual(s.parts.find((p) => p.id === "t2").drums, true);
  assert.strictEqual(M.fromProject(C, data, "p1", ["t1"]).parts.length, 1);
  assert.strictEqual(M.barsOf(s).length, 2);
  const w = M.write(s);
  assert.match(w.xml, /<fifths>1<\/fifths>/);
  assert.strictEqual(w.parts, 1);
});
