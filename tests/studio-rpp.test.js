// STUDIO-DAW D1 (2026-12-05): REAPER projects open in Studio (studio/rpp.js):
// a small project made here with every kind of thing «Γκρίνια και κακό»
// (Kithares3.rpp) has: folders, sends, NULL JSFX CLAP state, take FX,
// automation, playrate with preserved pitch, a selected second take, MIDI
// (looped), a frozen track, markers and regions. The package it makes goes
// through StudioPackage.parse like any .orosstudio.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const R = require("../studio/rpp.js");
const SP = require("../studio/package.js");
const C = require("../studio/core.js");

const FXDIR = path.join(__dirname, "../studio/nullfx/fx");
const meta = (id) => {
  const f = path.join(FXDIR, id + ".js");
  if (!fs.existsSync(f)) return null;
  const m = /var FX = (\{.*\});\s*$/m.exec(fs.readFileSync(f, "utf8"));
  return m ? JSON.parse(m[1]) : null;
};
const dpf = (pairs) => Buffer.from("__dpf_parameters_begin__\0" + pairs.map(([k, v]) => k + "\0" + v + "\0").join("") + "__dpf_parameters_end__\0\xfe\0", "latin1").toString("base64");
const clap = (id, name, pairs, inst) => `<CLAP${inst ? "i" : ""} "CLAP${inst ? "i" : ""}: ${name} (NULL JSFX)" tech.nulljsfx.${id} ""
CFG 4 480 380 ""
<STATE
${dpf(pairs).match(/.{1,40}/g).join("\n")}
>
>`;
const item = (o) => `<ITEM
POSITION ${o.at}
LENGTH ${o.len}
LOOP ${o.loop || 0}
FADEIN ${o.fis || 1} ${o.fi || 0} 0 1 0 0 0
FADEOUT ${o.fos || 1} ${o.fo || 0} 0 1 0 0 0
MUTE ${o.mute ? 1 : 0} 0
${o.lock ? "LOCK 1" : ""}
${o.freeze ? "FREEZE 0 10 0" : ""}
NAME "${o.name || "x.wav"}"
VOLPAN ${o.vol || 1} ${o.pan || 0} 1 -1
SOFFS ${o.off || 0}
PLAYRATE ${o.r || 1} ${o.pp ? 1 : 0} ${o.st || 0} -1 0 0.0025
CHANMODE 0
${o.src || `<SOURCE WAVE\nFILE "${o.file || "Media\\x.wav"}"\n>`}
${o.extra || ""}
>`;
const RPP = `<REAPER_PROJECT 0.1 "7.86/win64" 1796376583 0
  LOOP 1
  SELECTION 4 8
  TEMPO 92 4 4 0
  MASTER_VOLUME 0.5 0 -1 -1 1
  MARKER 1 2 "Verse" 0 0 1 B {A}
  MARKER 2 10 "Chorus" 1 0 1 R {B}
  MARKER 2 18 "" 1
  <TRACK {1}
    NAME BEAT
    PEAKCOL 16576
    VOLPAN 0.5 0 -1 -1 1
    MUTESOLO 0 0 0
    IPHASE 0
    ISBUS 1 1
    <FXCHAIN
      BYPASS 0 0 0
      ${clap("glue_comp", "Glue Comp", [["threshold", -18], ["ratio", 1], ["attack", 5], ["release", 1], ["makeup", 4], ["mix", 100], ["sc_hpf", 80]])}
      FXID {f}
    >
  >
  <TRACK {2}
    NAME Kick
    PEAKCOL 33489151
    VOLPAN 1 -0.5 -1 -1 1
    MUTESOLO 0 1 0
    IPHASE 1
    ISBUS 0 0
    ${item({ at: 1, len: 0.5, fi: 0.01, fo: 0.2, fos: 2, pan: 0.25 })}
    ${item({ at: 2, len: 0.5, mute: true, lock: true })}
    ${item({ at: 3, len: 0.5, extra: `TAKE SEL\nNAME "rev.wav"\nTAKEVOLPAN 0.5 0.5 -1\nSOFFS 0\nPLAYRATE 1 1 0 -1 0 0.0025\n<SOURCE WAVE\nFILE "Media\\rev.wav"\n>` })}
  >
  <TRACK {3}
    NAME Congas
    VOLPAN 1 0 -1 -1 1
    ISBUS 2 -1
    ${item({ at: 4, len: 6, loop: 1, r: 0.7931044973545, pp: true, file: "Media\\congas.wav",
      extra: `<TAKEFX\nBYPASS 1 0 0\n${clap("glitch_fx", "Glitch FX", [["rate", 4], ["length", 2]])}\n>` })}
    ${item({ at: 12, len: 1, file: "C:\\\\Samples\\\\abs.wav" })}
  >
  <TRACK {4}
    NAME Verb
    VOLPAN 1 0 -1 -1 1
    AUXRECV 2 0 0.5 0.2 0 0 0 0 0 -1:U 0 -1 ''
    AUXRECV 1 3 0.25 0 0 0 0 0 0 -1:U 0 -1 ''
    <FXCHAIN
      ${clap("dj_filter", "DJ Filter", [["filter", 0]])}
      <PARMENV 0:0 -100 100 0 "Filter / DJ Filter"
        ACT 1 -1
        VIS 1 1 1
        PT 0 0 0
        PT 5 -60 0
      >
      ${clap("warped-delay", "Warped Delay", [["time", 300]])}
      <VST "VST: ReaEQ (Cockos)" reaeq.dll 0 ""
      >
    >
  >
  <TRACK {5}
    NAME Bass
    VOLPAN 0.56 0 -1 -1 1
    <FXCHAIN
      ${clap("bass_presence", "Bass Presence", [["amount", 20]])}
    >
    <FREEZE 0
      <FXCHAIN
        ${clap("bass", "Bass", [["oscillator", 0], ["octave", 0]], true)}
      >
      ${item({ at: 10, len: 4, loop: 1, name: "bass.mid", src: `<SOURCE MIDI\nHASDATA 1 480 QN\nE 0 90 2d 55\nE 480 80 2d 00\nE 480 b0 7b 00\n>` })}
    >
    ${item({ at: 10, len: 4, freeze: true, file: "Media\\freeze_Bass.wav" })}
  >
>`;
const BASE = "/internal/Drive/PC/Music/Projects/Γκρίνια και κακό";

test("the tree and the tokens follow REAPER's quoting", () => {
  assert.deepEqual(R.tokens(`NAME "Two words" 'it"s' \`b\` plain`), ["NAME", "Two words", "it\"s", "b", "plain"]);
  const P = R.parse(RPP);
  assert.equal(P.tag, "REAPER_PROJECT");
  assert.equal(P.kids.filter((k) => k.tag === "TRACK").length, 5);
  assert.deepEqual(R.dpfParams(dpf([["amount", 20]])), [{ sym: "amount", v: 20 }]);
  assert.throws(() => R.toPackage("<OTHER\n>", {}), /notrpp/);
});

test("a REAPER project becomes a package with everything Studio has", () => {
  const out = R.toPackage(RPP, { base: BASE, fxMeta: meta, name: "Song" });
  const c = out.content, by = Object.fromEntries(c.tracks.map((t) => [t.name, t]));
  assert.equal(c.project.bpm, 92);
  assert.equal(c.project.vol, -6);
  assert.deepEqual(c.project.loop, { on: true, a: 4, b: 8 });
  assert.deepEqual(c.project.mk.map((m) => [m.t, m.n]), [[2, "Verse"]]);
  assert.deepEqual(c.project.rg, [{ a: 10, b: 18, n: "Chorus" }]);
  // folders
  assert.equal(by.BEAT.bus, 1);
  assert.equal(by.Kick.par, by.BEAT.id);
  assert.equal(by.Congas.par, by.BEAT.id, "the folder closes after Congas");
  assert.equal(by.Verb.par, undefined);
  // track fields
  assert.equal(by.Kick.solo, true);
  assert.equal(by.Kick.ph, 1);
  assert.equal(by.Kick.pan, -50);
  assert.equal(by.Kick.rgb, "#ff00ff", "PEAKCOL 0x1FF00FF: red, green, blue from the low byte up");
  assert.equal(by.BEAT.vol, -6);
  // sends: AUXRECV on the receiver becomes the source's send
  assert.deepEqual(by.Congas.snd, [{ to: by.Verb.id, vol: -6, pan: 20 }]);
  assert.deepEqual(by.Kick.snd, [{ to: by.Verb.id, vol: -12, pan: 0, pre: true }]);
  // effects by DPF state, in slider order
  assert.deepEqual(by.BEAT.fx[0].s, { 1: -18, 2: 1, 3: 5, 4: 1, 5: 4, 6: 100, 7: 80 });
  assert.deepEqual(by.Verb.fx.map((x) => x.id), ["dj_filter", "warped_delay"], "warped-delay's CLAP id; ReaEQ is not ours");
  assert.equal(by.Verb.auto[0].k, C.fxLaneKey(by.Verb.fx[0].u, 1));
  assert.deepEqual(by.Verb.auto[0].p, [[0, 0], [5, -60]]);
  assert.equal(by.Verb.auto[0]._vis, undefined, "VIS is not kept in the lane");
  const vi = c.tracks.indexOf(by.Verb);
  assert.deepEqual(out.shown, [{ t: vi, s: 0, i: 1 }], "a lane REAPER showed: track place, slot place, slider");
  // frozen track: live, with the instrument first, and the frozen audio muted below
  assert.deepEqual(by.Bass.fx.map((x) => x.id), ["bass", "bass_presence"]);
  assert.equal(by["Bass (frozen)"].mute, true);
  const cl = (tid) => c.clips.filter((x) => x.t === tid);
  assert.equal(cl(by["Bass (frozen)"].id).length, 1);
  const midi = cl(by.Bass.id)[0];
  assert.equal(midi.n.length, 4, "a two-beat MIDI source (1.304 s at 92 BPM) looped over the 4 s item: 4 notes");
  // items
  const kick = cl(by.Kick.id).filter((x) => !x.ln);
  assert.equal(kick.length, 3, "R1: the muted item comes in muted (and locked)");
  const mk = kick.find((x) => x.mu === 1);
  assert.ok(mk && mk.at === 2 && mk.lk === 1);
  kick.splice(kick.indexOf(mk), 1);
  // E1: both takes of the two-take item wait in take lanes 1 and 2, the selected one also plays
  const lanes = cl(by.Kick.id).filter((x) => x.ln).sort((x, y) => x.ln - y.ln);
  assert.deepEqual(lanes.map((x) => [x.ln, x.at, c.sources.find((s) => s.id === x.s).name]), [[1, 3, lanes[0] && c.sources.find((s) => s.id === lanes[0].s).name], [2, 3, "rev.wav"]]);
  assert.notEqual(lanes[0].s, lanes[1].s);
  assert.equal(lanes[1].gain, -6);
  assert.equal(kick[0].fo, 0.2); assert.equal(kick[0].fos, "log"); assert.equal(kick[0].pan, 25);
  assert.equal(c.sources.find((s) => s.id === kick[1].s).name, "rev.wav", "the selected take");
  assert.equal(kick[1].gain, -6);
  const cg = cl(by.Congas.id);
  assert.equal(cg.length, 1, "the media file outside the project is left out");
  assert.equal(cg[0].r, 0.7931044973545); assert.equal(cg[0].pp, 1); assert.equal(cg[0].lp, 1);
  assert.equal(cg[0].fx[0].id, "glitch_fx"); assert.equal(cg[0].fx[0].on, false);
  assert.ok(c.sources.every((s) => s.drive.startsWith(BASE + "/Media/") && s.media === ""));
  const codes = out.report.map((r) => r.k).sort();
  assert.deepEqual(codes, ["abspath", "plugin"], "audio takes go to take lanes (E1)");
});

test("the package opens as a new project with the media read in place", () => {
  const out = R.toPackage(RPP, { base: BASE, fxMeta: meta, name: "Song" });
  let n = 0;
  const p = SP.parse(JSON.parse(JSON.stringify(out.content)), { newId: (k) => k + "imp" + String(n++).padStart(6, "0"), now: 7 });
  assert.equal(p.files.length, 0, "nothing to copy");
  assert.ok(p.sources.every((s) => s.path.startsWith(BASE + "/Media/")));
  assert.equal(p.tracks.length, out.content.tracks.length);
  assert.equal(p.clips.length, out.content.clips.length);
  const by = Object.fromEntries(p.tracks.map((t) => [t.name, t]));
  assert.equal(by.Kick.par, by.BEAT.id);
  assert.equal(by.Verb.auto[0].k, C.fxLaneKey(by.Verb.fx[0].u, 1), "the lane follows its slot's new id");
  assert.ok(p.clips.some((c) => c.fx && c.fx[0].id === "glitch_fx"));
  const d = C.emptyData();
  d.projects = [p.project]; d.tracks = p.tracks; d.sources = p.sources; d.clips = p.clips;
  assert.ok(C.fitsStore(d));
});

test("without an orOS Drive folder the media are reported, not guessed", () => {
  const out = R.toPackage(RPP, { base: "", fxMeta: meta });
  assert.equal(out.content.sources.length, 0);
  assert.ok(out.report.some((r) => r.k === "nobase"));
  assert.ok(out.content.clips.every((c) => c.n), "only the MIDI comes in");
});

test("Signalsmith Stretch is vendored with its licence and credited; .rpp reads as text through the Gate", () => {
  const root = path.join(__dirname, "..");
  const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
  assert.ok(fs.existsSync(path.join(root, "vendor/signalsmith-stretch/SignalsmithStretch.js")));
  assert.match(read("vendor/signalsmith-stretch/LICENSE"), /Geraint Luff \/ Signalsmith Audio Ltd/);
  assert.match(read("CREDITS.md"), /Signalsmith Stretch/);
  assert.match(read("shell.js"), /k: "cr\.signalsmith"/);
  assert.match(read("studio/stretch.js"), /\.\.\/vendor\/signalsmith-stretch\/SignalsmithStretch\.js/);
  assert.match(read("assistant/claudefiles.js"), /rpp: 1,[^}]*\};/);
  const K = read("studio/commands.js");
  assert.match(K, /\\\.\(\?:orosstudio\|rpp\)\$\/i/);
});

test("Studio opens the lanes REAPER showed (VIS 1)", () => {
  const js = fs.readFileSync(path.join(__dirname, "..", "studio/studio.js"), "utf8");
  assert.match(js, /rppShowLanes\(r\.pid, out\.shown\);/);
  assert.match(js, /prefs\.auto\[tr\.id\] = true; prefs\.autoSel\[tr\.id\] = k;/);
  assert.equal(R.VERSION, "1.12.0");
});
