// orOS Studio P3 (STUDIO-NULL-PARITY, NULL JSFX Spectral Edit 4.4+, option C,
// inbox nulljsfx-20261214-p3-3; rpp.js 1.12.0): a clip's spectral edits
// (clip.sp, studio/spectral.js) travel to REAPER as NULL Spectral Edit, first
// in the item's take FX, with Time Base Source (slider 3 = 0), Playrate
// (slider 4) = the clip's rate and the edits as the plugin's state; and back.
// A take FX Spectral Edit that Studio's edits cannot say the same way stays a
// take FX, played with REAPER's take-FX time (source seconds / playrate).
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
const NS = require("../studio/nullfx/runtime/null-state.js");
const FXDIR = path.join(ROOT, "studio/nullfx/fx");
const PARAMS = JSON.parse(fs.readFileSync(path.join(FXDIR, "params.json"), "utf8")).plugins;
const meta = (id) => {
  const f = path.join(FXDIR, id + ".js");
  if (!fs.existsSync(f)) return null;
  const m = /var FX = (\{.*\});\s*$/m.exec(fs.readFileSync(f, "utf8"));
  const pm = PARAMS[id], x = JSON.parse(m[1]);
  return pm ? Object.assign(x, { params: pm.sliders, clap: pm.clap, jsfx: pm.jsfx, name: x.name || pm.name }) : x;
};
const G = (n) => "{" + String(n).padStart(8, "0") + "-0000-4000-8000-000000000000}";
function rpp(item) {
  return [
    "<REAPER_PROJECT 0.1 \"7.86/win64\" 1765100000",
    "  TEMPO 120 4 4 0",
    "  MASTER_VOLUME 1 0 -1 -1 1",
    "  <TRACK " + G(1),
    "    NAME Voice",
    "    VOLPAN 1 0 -1 -1 1",
    "    TRACKID " + G(1),
    ...(item || []),
    "  >",
    ">"
  ].join("\r\n") + "\r\n";
}
const item = (extra, o) => [
  "    <ITEM",
  "      POSITION 2",
  "      LENGTH 4",
  "      LOOP " + ((o && o.loop) || 0),
  "      IGUID " + G(50),
  "      NAME vox.wav",
  "      VOLPAN 1 0 1 -1",
  "      SOFFS 1",
  "      PLAYRATE " + ((o && o.r) || 1) + " 1 0 -1 0 0.0025",
  "      CHANMODE 0",
  "      GUID " + G(51),
  "      <SOURCE WAVE",
  "        FILE \"Media\\vox.wav\"",
  "      >",
  ...(extra || []),
  "    >"
];
const O = (more) => Object.assign({ base: "/internal/Drive/PC/Songs/Test", fxMeta: meta, nullState: NS, name: "Test", guid: (() => { let n = 7000; return () => G(++n); })() }, more);
function open(text, o) {
  const pk = R.toPackage(text, o);
  const p = SP.parse(pk.content, { newId: (k) => C.newId(k, Math.random), now: 1 });
  const L = R.linkOf(text, o, p.ids);
  return { p, link: L.link, cur: { project: p.project, tracks: p.tracks, clips: p.clips, sources: p.sources } };
}
const SPX = [{ a: 1.25, b: 1.5, lo: 3000, hi: 6000, g: -30 }, { a: 2.1, b: 2.4, lo: 100, hi: 200, g: -12 }];
const stateOf = (text) => R.dpfState(/<STATE\r\n([\s\S]*?)\r\n\s*>/.exec(text)[1].replace(/\s+/g, ""));
const paramsOf = (text) => Object.fromEntries(R.dpfParams(/<STATE\r\n([\s\S]*?)\r\n\s*>/.exec(text)[1].replace(/\s+/g, "")).map((q) => [q.sym, q.v]));

test("P3: spState writes the plugin's @serialize data and spFrom reads it back", () => {
  const st = R.spState(SPX);
  assert.deepEqual(st.slice(0, 3), [1313, 1, 2]);
  assert.deepEqual(st.slice(3, 10), [1, 0.25, 1, 0.5, 3000, 6000, -30]);
  assert.deepEqual(R.spFrom({ id: "spectral_edit", on: true, s: {}, st }), SPX);
  assert.deepEqual(R.spFrom({ id: "spectral_edit", on: true, s: {}, st: NS.fromDpf("spectral_edit", NS.toDpf("spectral_edit", st)) }), SPX, "through float32 and the CLAP text");
  assert.equal(R.spFrom({ id: "spectral_edit", on: false, s: {}, st }), null, "bypassed");
  assert.equal(R.spFrom({ id: "spectral_edit", on: true, s: { 1: 50 }, st }), null, "Amount 50 %");
  assert.equal(R.spFrom({ id: "spectral_edit", on: true, s: { 3: 1 }, st }), null, "project time");
  assert.equal(R.spFrom({ id: "spectral_edit", on: true, s: { 5: 1 }, st }), null, "a solo");
  assert.equal(R.spFrom({ id: "spectral_edit", on: true, s: {}, st: [1313, 1, 1, 0, 0.1, 0, 0.2, 100, 200, 20] }), null, "+20 dB: more than Studio's +12");
});

test("P3: Save to REAPER writes a new clip's edits as NULL Spectral Edit (CLAP), first in its take FX, and they come back", () => {
  const base = rpp(item()), o = O(), x = open(base, o);
  assert.equal(x.cur.clips.length, 1);
  const c = JSON.parse(JSON.stringify(x.cur));
  c.clips[0].sp = SPX; c.clips[0].r = 1.25;
  const r = R.patch(base, c, x.link, o);
  assert.deepEqual(r.report, []);
  assert.match(r.text, /<SOURCE WAVE\r\n\s+FILE "Media\\vox\.wav"\r\n\s+>\r\n\s+<TAKEFX\r\n\s+WNDRECT 0 0 0 0\r\n\s+SHOW 0\r\n\s+LASTSEL 0\r\n\s+DOCKED 0\r\n\s+BYPASS 0 0 0\r\n\s+<CLAP "CLAP: Spectral Edit \(NULL JSFX\)" tech\.nulljsfx\.spectral_edit/);
  assert.deepEqual(stateOf(r.text), NS.toDpf("spectral_edit", R.spState(SPX)));
  const pm = paramsOf(r.text);
  assert.equal(+pm.time_base, 0); assert.equal(+pm.playrate, 1.25); assert.equal(+pm.amount, 100); assert.equal(+pm.solo_edit, 0);
  const back = open(r.text, o).cur.clips[0];
  assert.deepEqual(back.sp, SPX);
  assert.equal(back.fx, undefined, "not also a take FX in Studio");
  // changed edits replace the unit in place (same FXID), cleared edits remove the take FX
  const y = open(r.text, o), c2 = JSON.parse(JSON.stringify(y.cur));
  c2.clips[0].sp = [SPX[0]];
  const r2 = R.patch(r.text, c2, y.link, o);
  assert.equal((r2.text.match(/tech\.nulljsfx\.spectral_edit/g) || []).length, 1);
  assert.equal(/FXID (\S+)/.exec(r2.text)[1], /FXID (\S+)/.exec(r.text)[1]);
  assert.deepEqual(open(r2.text, o).cur.clips[0].sp, [SPX[0]]);
  const c3 = JSON.parse(JSON.stringify(y.cur));
  c3.clips[0].sp = [];
  assert.ok(!/TAKEFX/.test(R.patch(r.text, c3, y.link, o).text));
});

test("P3: the edits go after the take FX the item had, ahead of them, and follow a rate change", () => {
  const glitch = ["      <TAKEFX", "        SHOW 0", "        LASTSEL 0", "        DOCKED 0", "        BYPASS 0 0 0",
    "        <JS null_jsfx/glitch_fx.jsfx \"\"", "          4 2 " + Array(62).fill("-").join(" "), "        >", "        FLOATPOS 0 0 0 0", "        FXID " + G(90), "        WAK 0 0", "      >"];
  const base = rpp(item(glitch)), o = O(), x = open(base, o);
  assert.equal(x.cur.clips[0].fx.length, 1);
  const c = JSON.parse(JSON.stringify(x.cur));
  c.clips[0].sp = SPX;
  const r = R.patch(base, c, x.link, o);
  assert.deepEqual(r.report, []);
  assert.ok(r.text.indexOf("spectral_edit") < r.text.indexOf("glitch_fx"), "Spectral Edit first, as Studio applies its edits to the file");
  assert.match(r.text, /<JS null_jsfx\/spectral_edit\.jsfx ""\r\n\s+100 1 0 1 0 [- ]+\r\n\s+>\r\n\s+<JS_SER\r\n/, "the project's NULL form (JSFX) with its @serialize");
  const y = open(r.text, o);
  assert.deepEqual(y.cur.clips[0].sp, SPX);
  assert.equal(y.cur.clips[0].fx.length, 1);
  const c2 = JSON.parse(JSON.stringify(y.cur));
  c2.clips[0].r = 0.5;
  const r2 = R.patch(r.text, c2, y.link, o);
  assert.match(r2.text, /spectral_edit\.jsfx ""\r\n\s+100 1 0 0\.5 0 /, "Playrate follows the clip");
  assert.match(r2.text, /PLAYRATE 0\.5 0 0/);
});

test("P3: what Studio's edits cannot say stays a take FX; a looped clip keeps its edits in Studio", () => {
  const se = (row) => ["      <TAKEFX", "        SHOW 0", "        LASTSEL 0", "        DOCKED 0", "        BYPASS 0 0 0",
    "        <JS null_jsfx/spectral_edit.jsfx \"\"", "          " + row + " " + Array(59).fill("-").join(" "), "        >",
    "        <JS_SER", "          " + (() => { const a = R.spState(SPX), b = Buffer.alloc(a.length * 4); a.forEach((v, i) => b.writeFloatLE(v, i * 4)); return b.toString("base64"); })(), "        >",
    "        FLOATPOS 0 0 0 0", "        FXID " + G(91), "        WAK 0 0", "      >"];
  assert.deepEqual(open(rpp(item(se("100 1 0 1 0"))), O()).cur.clips[0].sp, SPX, "the plain case is Studio's edits");
  const half = open(rpp(item(se("50 1 0 1 0"))), O()).cur.clips[0];
  assert.equal(half.sp, undefined);
  assert.equal(half.fx[0].id, "spectral_edit");
  const base = rpp(item(null, { loop: 1 })), o = O(), x = open(base, o), c = JSON.parse(JSON.stringify(x.cur));
  c.clips[0].sp = SPX;
  const r = R.patch(base, c, x.link, o);
  assert.ok(!/TAKEFX/.test(r.text));
  assert.deepEqual(r.report.map((q) => q.k), ["rt.clip"]);
});

test("P3: Studio plays a take FX with REAPER's take-FX time and lets spectral edits into linked songs", () => {
  const js = read("studio/studio.js");
  assert.match(js, /function clipTransport\(c, pos\) \{ return Object\.assign\(transport\(pos\), \{ position: c\.off \/ C\.clipRate\(c\) \+ \(pos - c\.at\) \}\); \}/);
  assert.match(js, /FX\.setTimeAt\("k" \+ c\.id, start \+ n\.shift, clipTransport\(c, pos\)\)/);
  assert.ok(!/function openSpectral\(\) \{\s+if \(rppOff\(\)\)/.test(js), "spectral edits are no longer Studio-only in a linked song");
});
