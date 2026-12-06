// STUDIO-DAW D0 (2026-12-05): the model for full DAW projects (a REAPER
// project such as «Γκρίνια και κακό»): limits, folders, sends, clip
// playrate/loop/reverse/pan/fade shapes/take FX, tempo map, regions,
// sources in orOS Drive, long chains that survive older Studios.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../studio/core.js");

const P = "pdawproj01";
const tr = (id, o) => Object.assign({ id, m: 1, p: P, name: id, color: C.COLORS[0], vol: 0, pan: 0, mute: false, solo: false, ord: 0, fx: [] }, o || {});
const slot = (i) => ({ u: "fslot" + String(i).padStart(3, "0"), id: "glue_comp", s: { 1: -18 } });

test("limits: 64 tracks, 2000 clips, 32 effects, 3 MB guard", () => {
  assert.equal(C.MAX_TRACKS, 64);
  assert.equal(C.MAX_CLIPS, 2000);
  assert.equal(C.MAX_FX, 32);
  assert.equal(C.MAX_BYTES, 3 * 1024 * 1024);
  assert.equal(C.normFx(Array.from({ length: 40 }, (_, i) => slot(i))).length, 32);
  assert.equal(C.fitsStore(C.emptyData()), true);
  assert.equal(C.fitsStore({ big: "x".repeat(C.MAX_BYTES + 1) }), false);
});

test("track fields: folder, parent, sends, phase, width, exact colour", () => {
  const t = C.normTrack(tr("tbusbeat1", { bus: 1, ph: 1, w: 150, rgb: "#40B0C0", snd: [{ to: "tverbbus1", vol: -6, pan: 20, pre: true }, { to: "tbusbeat1" }, { to: "bad" }] }));
  assert.equal(t.bus, 1);
  assert.equal(t.ph, 1);
  assert.equal(t.w, 150);
  assert.equal(t.rgb, "#40b0c0");
  assert.deepEqual(t.snd, [{ to: "tverbbus1", vol: -6, pan: 20, pre: true }], "no send to itself or a bad id");
  const k = C.normTrack(tr("tkick0001", { par: "tbusbeat1", w: 100 }));
  assert.equal(k.par, "tbusbeat1");
  assert.equal(k.w, undefined, "100 % is the default, not written");
  const plain = C.normTrack(tr("tplain001"));
  ["bus", "par", "snd", "ph", "w", "rgb", "fn"].forEach((f) => assert.equal(plain[f], undefined, f + " only when set"));
});

test("clip fields: playrate, preserve pitch, semitones, loop, reverse, pan, fade shapes, take FX, group", () => {
  const c = C.normClip({ id: "cconga001", m: 1, p: P, t: "tconga001", s: "sconga001", at: 1, off: 0, len: 4, gain: 0, fi: 0.1, fo: 0.2,
    r: 0.7931044973545, pp: 1, st: 30, lp: 1, rv: 1, pan: -40, fis: "s", fos: "exp", fx: [slot(1), slot(2)], grp: "g1" });
  assert.equal(c.r, 0.793104);
  assert.equal(c.pp, 1);
  assert.equal(c.st, 24, "semitones clamp to 24");
  assert.equal(c.lp, 1);
  assert.equal(c.rv, 1);
  assert.equal(c.pan, -40);
  assert.equal(c.fis, "s");
  assert.equal(c.fos, "exp");
  assert.equal(c.fx.length, 2);
  assert.equal(c.grp, "g1");
  const tfx = C.normClip({ id: "cglitch01", m: 1, p: P, t: "t0000001", s: "s0000001", at: 0, off: 0, len: 1, fx: Array.from({ length: 12 }, (_, i) => slot(i)) });
  assert.equal(tfx.fx.length, C.MAX_TAKE_FX);
  const plain = C.normClip({ id: "cplain001", m: 1, p: P, t: "t0000001", s: "s0000001", at: 0, off: 0, len: 1, r: 1, fis: "lin", pan: 0 });
  ["r", "pp", "st", "lp", "rv", "pan", "fis", "fos", "fx", "grp"].forEach((f) => assert.equal(plain[f], undefined, f + " only when set"));
  const midi = C.normClip({ id: "cmidi0001", m: 1, p: P, t: "t0000001", at: 0, off: 0, len: 1, n: [[45, 0, 0.5, 85]], r: 2, lp: 1 });
  assert.equal(midi.r, undefined, "playrate is for audio clips");
});

test("project: tempo map from 0, regions; markers stay podcast.js's project.mk", () => {
  const p = C.normProject({ id: P, m: 1, name: "Γκρίνια", bpm: 92, sig: 4, vol: 0, fx: [],
    tm: [{ t: 0, bpm: 999 }, { t: 30, bpm: 100, sig: 3 }, { t: 20, bpm: 90 }], rg: [{ a: 10, b: 5, n: "x" }, { a: 0, b: 16, n: "Intro" }],
    mk: [{ id: "kabcdef1", t: 3, n: "Verse" }] });
  assert.deepEqual(p.tm, [{ t: 0, bpm: 92 }, { t: 30, bpm: 100, sig: 3 }], "the first tempo is the project's bpm; out of order dropped");
  assert.deepEqual(p.rg, [{ a: 0, b: 16, n: "Intro" }]);
  assert.deepEqual(p.mk, [{ id: "kabcdef1", t: 3, n: "Verse" }], "markers ride along unchanged");
  const one = C.normProject({ id: P, m: 1, name: "x", bpm: 92, sig: 4, vol: 0, fx: [], tm: [{ t: 0, bpm: 92 }] });
  assert.equal(one.tm, undefined, "one tempo is just bpm");
});

test("sources may be read where they are in orOS Drive, never elsewhere", () => {
  const s = (path) => C.normSource({ id: "sdrive001", m: 1, p: P, name: "kick", path, dur: 1, ch: 2 });
  assert.ok(s("/internal/Drive/ckDesktop/Music/Projects/Γκρίνια και κακό/Media/epic-kick-001.wav"));
  assert.ok(s("/internal/Studio/audio/a.wav"));
  assert.equal(s("/internal/Notes/a.wav"), null);
  assert.equal(s("/internal/Drive/../Notes/a.wav"), null);
  // effect files stay in Studio's own folder
  assert.equal(C.normFx([{ u: "fir000001", id: "convolution", f: { 1: "/internal/Drive/x/ir.wav" } }])[0].f, undefined);
});

test("a chain longer than 8 survives an older Studio that cut it and changed the track", () => {
  const full = C.normTrack(tr("tvox00001", { m: 10, fx: Array.from({ length: 12 }, (_, i) => slot(i)) }));
  assert.equal(full.fn, 12);
  // the older Studio: normFx keeps 8, keepExtras keeps fn, its change wins by m
  const old = Object.assign({}, full, { m: 20, vol: -3, fx: full.fx.slice(0, 8) });
  const merged = C.mergeStudio({ tracks: [full] }, { tracks: [old] }).tracks[0];
  assert.equal(merged.vol, -3, "the older Studio's change is kept");
  assert.equal(merged.fx.length, 12, "and the tail of the chain comes back");
  assert.deepEqual(merged.fx.map((x) => x.u), full.fx.map((x) => x.u));
  assert.equal(merged.fn, 12);
  const other = C.mergeStudio({ tracks: [old] }, { tracks: [full] }).tracks[0];
  assert.deepEqual(other, merged, "the same either way round");
  // a new Studio that removed slots on purpose writes no fn: nothing comes back
  const cut = C.normTrack(Object.assign({}, full, { m: 30, fx: full.fx.slice(0, 8), fn: undefined }));
  assert.equal(cut.fn, undefined);
  assert.equal(C.mergeStudio({ tracks: [full] }, { tracks: [cut] }).tracks[0].fx.length, 8);
  // the master chain too
  const pj = C.normProject({ id: P, m: 1, name: "x", bpm: 92, sig: 4, vol: 0, fx: Array.from({ length: 10 }, (_, i) => slot(i)) });
  assert.equal(pj.fn, 10);
  const pOld = Object.assign({}, pj, { m: 5, fx: pj.fx.slice(0, 8) });
  assert.equal(C.mergeStudio({ projects: [pj] }, { projects: [pOld] }).projects[0].fx.length, 10);
});

test("routing: folders, sends, loops left out, children play before their folder", () => {
  const trs = [
    tr("tbeat0001", { bus: 1 }), tr("tkick0001", { par: "tbeat0001" }), tr("tsnare001", { par: "tbeat0001", snd: [{ to: "tverb0001", vol: -10, pan: 0 }] }),
    tr("tverb0001", { snd: [{ to: "tsnare001", vol: 0, pan: 0 }] }),         // would loop back: left out
    tr("tnotbus01"), tr("torphan01", { par: "tnotbus01" }),                  // parent is not a folder
    tr("tloopa001", { bus: 1, par: "tloopb001" }), tr("tloopb001", { bus: 1, par: "tloopa001" })
  ];
  const rt = C.routing(trs);
  assert.equal(rt.par.tkick0001, "tbeat0001");
  assert.equal(rt.par.torphan01, undefined);
  assert.deepEqual(rt.kids.tbeat0001.sort(), ["tkick0001", "tsnare001"]);
  assert.equal(rt.depth.tkick0001, 1);
  assert.deepEqual(rt.snd.tsnare001.map((q) => q.to), ["tverb0001"]);
  assert.equal(rt.snd.tverb0001, undefined, "the send that closes a loop is left out");
  assert.ok(!(rt.par.tloopa001 && rt.par.tloopb001), "a folder loop is broken");
  const at = (id) => rt.order.indexOf(id);
  assert.ok(at("tkick0001") < at("tbeat0001") && at("tsnare001") < at("tbeat0001") && at("tsnare001") < at("tverb0001"));
  assert.equal(rt.order.length, trs.length);
});

test("mute and solo through folders", () => {
  const trs = [tr("tbeat0001", { bus: 1 }), tr("tkick0001", { par: "tbeat0001" }), tr("tvox00001")];
  let rt = C.routing(trs);
  assert.deepEqual(C.audibleIn(trs, rt), { tbeat0001: true, tkick0001: true, tvox00001: true });
  trs[0].mute = true;
  assert.equal(C.audibleIn(trs, C.routing(trs)).tkick0001, false, "a muted folder mutes what is in it");
  trs[0].mute = false; trs[0].solo = true;
  rt = C.routing(trs);
  assert.deepEqual(C.audibleIn(trs, rt), { tbeat0001: true, tkick0001: true, tvox00001: false }, "a soloed folder plays with its children");
  trs[0].solo = false; trs[1].solo = true;
  assert.deepEqual(C.audibleIn(trs, C.routing(trs)), { tbeat0001: true, tkick0001: true, tvox00001: false }, "a soloed child plays through its folder");
});

test("fade shapes and where the source plays (rate, loop)", () => {
  assert.equal(C.fadeCurve("lin", 0.5), 0.5);
  assert.equal(C.fadeCurve("exp", 0.5), 0.25);
  assert.equal(C.fadeCurve("log", 0.25), 0.5);
  assert.ok(Math.abs(C.fadeCurve("s", 0.5) - 0.5) < 1e-12);
  const c = { at: 0, off: 0.5, len: 2, fi: 1, fo: 0, fis: "exp", r: 2, lp: 1 };
  assert.equal(C.fadeGainAt(c, 0.5), 0.25);
  assert.equal(C.srcPos(c, 0.5, 10), 1.5);
  assert.equal(C.srcPos(c, 5, 3), (0.5 + 10) % 3, "looped sources wrap");
});

test("split and trim keep the audio in place at another playrate", () => {
  const c = C.normClip({ id: "cgtr00001", m: 1, p: P, t: "t0000001", s: "s0000001", at: 10, off: 1, len: 4, r: 0.5 });
  const [l, r] = C.splitClip(c, 12, "cgtr00002");
  assert.equal(l.len, 2);
  assert.equal(r.off, 2, "2 s of project time at 0.5 = 1 s of source");
  const t = C.trimStart(c, 11, 100);
  assert.equal(t.off, 1.5);
  const e = C.trimEnd(c, 30, 3);                           // source 3 s: 2 s left from off at 0.5 = 4 s of project
  assert.equal(C.clipEnd(e), 14);
  const loop = C.trimEnd(Object.assign({}, c, { lp: 1 }), 30, 3);
  assert.equal(C.clipEnd(loop), 30, "a looped clip may run past its file");
});

test("older data keeps its bytes (nothing new is written)", () => {
  const d = C.mergeStudio({ ver: 1, projects: [{ id: P, m: 1, name: "a", bpm: 120, sig: 4, vol: 0, loop: { on: false, a: 0, b: 0 }, fx: [] }],
    tracks: [tr("t0000001")], sources: [], clips: [{ id: "c0000001", m: 1, p: P, t: "t0000001", s: "s0000001", at: 0, off: 0, len: 1, gain: 0, fi: 0, fo: 0 }] }, null);
  assert.equal(JSON.stringify(C.mergeStudio(d, d)), JSON.stringify(d));
  assert.deepEqual(Object.keys(d.clips[0]), ["id", "m", "p", "t", "s", "at", "off", "len", "gain", "fi", "fo"]);
});

test("engine plan: solo in place reaches send targets, path latency through folders", () => {
  const trs = [
    tr("tbusbeat1", { bus: 1 }),
    tr("tkick0001", { par: "tbusbeat1", solo: true, snd: [{ to: "tverbbus1", vol: -6 }] }),
    tr("tsnare001", { par: "tbusbeat1" }),
    tr("tverbbus1"),
    tr("tvox00001"),
  ].map(C.normTrack);
  const rt = C.routing(trs);
  const aud = C.audibleIn(trs, rt);
  assert.equal(aud.tkick0001, true);
  assert.equal(aud.tbusbeat1, true, "the folder of a soloed track plays");
  assert.equal(aud.tverbbus1, true, "what a soloed track sends to is heard");
  assert.equal(aud.tsnare001, false);
  assert.equal(aud.tvox00001, false);
  const muted = trs.map((t) => t.id === "tverbbus1" ? Object.assign({}, t, { mute: true }) : t);
  assert.equal(C.audibleIn(muted, C.routing(muted)).tverbbus1, false, "a muted send target stays muted");
  const pl = C.paths(trs, rt, { tbusbeat1: 64, tkick0001: 100, tverbbus1: 30 });
  assert.equal(pl.path.tkick0001, 164);
  assert.equal(pl.path.tsnare001, 64);
  assert.equal(pl.path.tbusbeat1, 64);
  assert.equal(pl.path.tvox00001, 0);
  assert.equal(pl.max, 164);
});

test(".orosstudio carries folders, sends, clip fields, take FX and Drive sources", () => {
  const SP = require("../studio/package.js");
  const d = C.emptyData();
  d.projects = [C.normProject({ id: P, m: 1, name: "D0", bpm: 92, sig: 4, vol: 0, loop: { on: false, a: 0, b: 0 }, fx: [], tm: [{ t: 0, bpm: 92 }] })];
  d.tracks = [tr("tbusbeat1", { bus: 1 }), tr("tkick0001", { ord: 1, par: "tbusbeat1", ph: 1, w: 50, rgb: "#40b0c0", snd: [{ to: "tverbbus1", vol: -6, pre: true }] }), tr("tverbbus1", { ord: 2 })].map(C.normTrack);
  d.sources = [C.normSource({ id: "sdrive001", m: 1, p: P, name: "kick", path: "/internal/Drive/PC/Γκρίνια/Media/kick.wav", dur: 2, ch: 2 })];
  d.clips = [C.normClip({ id: "ckick0001", m: 1, p: P, t: "tkick0001", s: "sdrive001", at: 0, off: 0, len: 1, gain: 0, r: 2, lp: 1, rv: 1, pan: -30, fis: "s", fx: [slot(1)] })];
  const built = SP.build(d, P, { src: {}, fx: {} });
  assert.equal(built.content.sources[0].drive, "/internal/Drive/PC/Γκρίνια/Media/kick.wav");
  let n = 0;
  const parsed = SP.parse(JSON.parse(JSON.stringify(built.content)), { newId: (k) => k + "new" + String(n++).padStart(5, "0"), now: 5 });
  const byName = Object.fromEntries(parsed.tracks.map((t) => [t.name, t]));
  assert.equal(byName.tbusbeat1.bus, 1);
  assert.equal(byName.tkick0001.par, byName.tbusbeat1.id, "the folder points at the new id");
  assert.deepEqual(byName.tkick0001.snd, [{ to: byName.tverbbus1.id, vol: -6, pan: 0, pre: true }]);
  assert.equal(byName.tkick0001.ph, 1);
  assert.equal(byName.tkick0001.w, 50);
  assert.equal(byName.tkick0001.rgb, "#40b0c0");
  const c = parsed.clips[0];
  assert.equal(c.r, 2); assert.equal(c.lp, 1); assert.equal(c.rv, 1); assert.equal(c.pan, -30); assert.equal(c.fis, "s");
  assert.equal(c.fx.length, 1);
  assert.notEqual(c.fx[0].u, "fslot001", "take FX slots get fresh ids");
  assert.equal(parsed.sources[0].path, "/internal/Drive/PC/Γκρίνια/Media/kick.wav", "read in place, nothing to copy");
  assert.equal(parsed.files.length, 0);
  assert.deepEqual(parsed.project.tm, d.projects[0].tm);
});
