// STUDIO-TH wave TH-4 (theory doc approved by Chris 2026-12-15 «Ναι σε όλα»):
// a MIDI clip's lyrics travel through Save to REAPER. REAPER keeps a lyric
// as a text event inside the item's MIDI source, a <X block whose data is
// FF 05 and the syllable in UTF-8 (checked in REAPER 7 on 2026-12-15:
// "<X 0 0 0 0 5 καρ-" / "/wXOus6xz4Et" / ">"), and the block's delta moves
// the time on like an E line's. studio/rpp.js reads them into clip.ly and
// writes them again from the notes (StudioTheory.smfLyrics).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../studio/rpp.js");
const SP = require("../studio/package.js");
const C = require("../studio/core.js");
const TH = require("../studio/theory.js");

const G = (n) => "{" + String(n).padStart(8, "0") + "-0000-4000-8000-000000000000}";
const b64 = (s) => Buffer.concat([Buffer.from([0xff, 0x05]), Buffer.from(s, "utf8")]).toString("base64");
const midiItem = (g, src) => [
  "    <ITEM", "      POSITION 0", "      SNAPOFFS 0", "      LENGTH 2", "      LOOP 0", "      MUTE 0 0", "      IGUID " + g, "      NAME voice.mid",
  "      VOLPAN 1 0 1 -1", "      SOFFS 0", "      PLAYRATE 1 1 0 -1 0 0.0025", "      CHANMODE 0", "      GUID " + G(9001),
  "      <SOURCE MIDI", "        HASDATA 1 960 QN", ...src.map((l) => "        " + l), "        GUID " + G(8001), "      >", "    >"];
const rpp = (src) => ["<REAPER_PROJECT 0.1 \"7.38/win64\" 1765100000", "  TEMPO 120 4 4 0",
  "  <TRACK " + G(1), "    NAME Voice", "    VOLPAN 1 0 -1 -1 1", "    MUTESOLO 0 0 0", "    ISBUS 0 0", "    TRACKID " + G(1),
  ...midiItem(G(11), src), "  >", ">"].join("\r\n") + "\r\n";
// two notes, as REAPER writes them with a lyric on each (a quarter = 0.5 s at 120)
const SUNG = rpp([
  "<X 0 0 0 0 5 καρ-", "  " + b64("καρ-"), ">",
  "E 0 90 3c 60",
  "E 480 80 3c 00",
  "<X 480 0 0 0 5 διά", "  " + b64("διά"), ">",
  "E 0 90 3e 60",
  "E 960 80 3e 00",
  "E 0 b0 7b 00"]);
const O = { base: "/internal/Drive/PC/Songs/Test", name: "Test", guid: (() => { let n = 7000; return () => G(++n); })(),
  lyrics: (c) => TH.smfLyrics(c.n, c.ly, 0.03) };
function open(text) {
  const pk = R.toPackage(text, O);
  const p = SP.parse(pk.content, { newId: (k) => C.newId(k, Math.random), now: 1 });
  const L = R.linkOf(text, O, p.ids);
  return { p, link: L.link, cur: { project: p.project, tracks: p.tracks, clips: p.clips, sources: p.sources } };
}
const clone = (x) => JSON.parse(JSON.stringify(x));
const lyrX = (text) => [...text.matchAll(/<X (\d+) 0 0 0 5 (\S+)\r\n\s*(\S+)\r\n/g)].map((m) => [+m[1], m[2], Buffer.from(m[3], "base64").slice(2).toString("utf8")]);

test("TH-4 rpp: REAPER's lyric events come in as the clip's lyrics, and their deltas keep the notes in time", () => {
  const o = open(SUNG), c = o.cur.clips[0];
  assert.equal(c.ly, "καρ-διά", "a word split over notes keeps its hyphen");
  assert.deepEqual(c.n.map((q) => [q[0], q[1], q[2]]), [[60, 0, 0.25], [62, 0.5, 0.5]], "the second note starts after the <X block's 480 ticks");
});

test("TH-4 rpp: a save with no change gives the same bytes", () => {
  const o = open(SUNG), r = R.patch(SUNG, o.cur, o.link, O);
  assert.equal(r.changed, 0);
  assert.equal(r.text, SUNG);
});

test("TH-4 rpp: new lyrics are written as lyric events on the notes, and read back", () => {
  const o = open(SUNG), c = clone(o.cur);
  c.clips[0].ly = "μια μέρα";
  const r = R.patch(SUNG, c, o.link, O);
  assert.deepEqual(r.report, []);
  assert.deepEqual(lyrX(r.text), [[0, "μια", "μια"], [480, "μέ-", "μέ-"], [0, "ρα", "ρα"]], "one syllable a note (deltas from the event before); one with no note at the last");
  assert.ok(!/καρ-|διά/.test(r.text), "the old lyric events are gone");
  const back = open(r.text);
  assert.equal(back.cur.clips[0].ly, "μια μέ-ρα", "every word comes back, split as it was sung");
  assert.deepEqual(back.cur.clips[0].n.map((q) => [q[0], q[1]]), [[60, 0], [62, 0.5]]);
  const o2 = open(r.text), r2 = R.patch(r.text, o2.cur, o2.link, O);
  assert.equal(r2.changed, 0, "the written file saves again as itself");
});

test("TH-4 rpp: edited notes take their lyrics along; a clip Studio adds carries its lyrics", () => {
  const o = open(SUNG), c = clone(o.cur);
  c.clips[0].n = [[60, 0, 0.5, 96], [64, 1, 0.5, 90]];
  const nt = { id: C.newId("t", Math.random), m: 1, p: c.project.id, name: "Echo", color: c.tracks[0].color, vol: 0, pan: 0, mute: false, solo: false, ord: 9, fx: [] };
  c.tracks.push(nt);
  c.clips.push({ id: C.newId("c", Math.random), m: 1, p: c.project.id, t: nt.id, at: 0, off: 0, len: 2, gain: 0, fi: 0, fo: 0, name: "echo", n: [[67, 0, 0.5, 80], [69, 0.5, 0.5, 80]], ly: "Lie-be" });
  const r = R.patch(SUNG, c, o.link, O);
  assert.deepEqual(r.report, []);
  const back = open(r.text).cur, voice = back.clips.find((x) => x.name === "voice.mid"), echo = back.clips.find((x) => x.name === "echo");
  assert.equal(voice.ly, "καρ-διά");
  assert.deepEqual(voice.n.map((q) => q[1]), [0, 1]);
  assert.equal(echo.ly, "Lie-be");
  assert.deepEqual(lyrX(r.text).filter((x) => /Lie|be/.test(x[1])), [[0, "Lie-", "Lie-"], [0, "be", "be"]]);
});

test("TH-4 rpp: other text events stay REAPER's and the lyrics are reported", () => {
  const t = rpp(["<X 0 0 0 0 1 hello", "  " + Buffer.from([0xff, 0x01, 0x68, 0x69]).toString("base64"), ">", "E 0 90 3c 60", "E 480 80 3c 00", "E 0 b0 7b 00"]);
  const o = open(t), c = clone(o.cur);
  assert.equal(c.clips[0].ly, undefined, "a plain text event is no lyric");
  c.clips[0].ly = "la";
  const r = R.patch(t, c, o.link, O);
  assert.deepEqual(r.report.map((x) => x.k), ["rt.lyrics"]);
  assert.equal(r.text, t);
});

test("TH-4 rpp: without StudioTheory to place them, lyrics are reported and the item is left as it was", () => {
  const o = open(SUNG), c = clone(o.cur);
  c.clips[0].ly = "άλλα λόγια";
  const r = R.patch(SUNG, c, o.link, Object.assign({}, O, { lyrics: undefined }));
  assert.deepEqual(r.report.map((x) => x.k), ["rt.lyrics"]);
  assert.equal(r.text, SUNG);
});

test("TH-4 rpp: quotes in a syllable stay writable", () => {
  const o = open(SUNG), c = clone(o.cur);
  c.clips[0].ly = "x";
  const r = R.patch(SUNG, c, o.link, Object.assign({}, O, { lyrics: () => [[0, "it's"], [0.5, "\"ε\" `x`"]] }));
  assert.deepEqual(r.report, []);
  assert.ok(r.text.includes("<X 0 0 0 0 5 \"it's\""), "quoted the way REAPER quotes");
  assert.equal(open(r.text).cur.clips[0].ly, "it's \"ε\" 'x'", "a backtick becomes an apostrophe, the rest as written");
});
