// STUDIO-DAW G-S2 + G-S3: Claude measures a mix on the device (Studio's
// edit_in_app `measure` → a JSON file into Claude's folder) and reads and
// changes effects, sends, folders, automation and clip playrate through
// read_in_app / edit_in_app (studio/commands.js), with no relay change.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const CMD = require(path.join(ROOT, "studio/commands.js"));
const S = require(path.join(ROOT, "studio/core.js"));
const M = require(path.join(ROOT, "studio/meter.js"));
const R = require(path.join(ROOT, "recipes/core.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

const PID = "pabcdef1";
function data() {
  return S.mergeStudio({
    projects: [{ id: PID, m: 1, name: "Song", bpm: 120, sig: 4, fx: [] }],
    tracks: [{ id: "tbus0001", m: 1, p: PID, name: "Band", ord: 0, bus: 1 }, { id: "tvocal01", m: 1, p: PID, name: "Vocals", ord: 1 },
      { id: "tkeys001", m: 1, p: PID, name: "Keys", ord: 2, inst: "piano", fx: [{ u: "fabcdef1", id: "reverb", s: { 1: 0.3 } }] },
      { id: "tverb001", m: 1, p: PID, name: "Verb", ord: 3, snd: [{ to: "tvocal01", vol: -6 }] }],
    sources: [{ id: "svox0001", m: 1, p: PID, name: "Take 1", path: "/internal/Studio/audio/take1.wav", dur: 20 }],
    clips: [{ id: "cvox0001", m: 1, p: PID, t: "tvocal01", s: "svox0001", at: 2, off: 0, len: 8 },
      { id: "ckeys001", m: 1, p: PID, t: "tkeys001", at: 0, off: 0, len: 8, n: [[60, 0, 1, 100]] }],
    tombs: {}
  }, null);
}
function run(steps, d) {
  const chk = CMD.check(steps);
  assert.ok(chk.ok, chk.err);
  const w = CMD.work(d || data(), PID);
  let seq = 0, n = 0;
  const env = { notes: [], now: 5000, newId: (k) => k + "new000" + (++seq) };
  chk.steps.forEach((st) => { n += CMD.apply(w, st, env); });
  const f = (key, id) => S.find(w.data, key, id);
  return { w, n, notes: env.notes, p: f("projects", PID), tr: (id) => f("tracks", id), c: (id) => f("clips", id) };
}

test("fx: add with settings, change a slot, bypass, remove; master and take effects", () => {
  let r = run([{ op: "fx", tracks: "Vocals", add: "channel_utility", params: "1=-6, 3=0.5", wet: 50 }]);
  assert.deepEqual(r.tr("tvocal01").fx, [{ u: "fnew0001", id: "channel_utility", on: true, s: { 1: -6, 3: 0.5 }, wd: 50 }]);
  r = run([{ op: "fx", tracks: "Keys", add: "eq", to_slot: 1 }, { op: "fx", tracks: "Keys", slot: 2, on: "off", params: "1=0.5" }]);
  assert.deepEqual(r.tr("tkeys001").fx.map((x) => [x.id, x.on, x.s]), [["eq", true, {}], ["reverb", false, { 1: 0.5 }]]);
  r = run([{ op: "fx", tracks: "Keys", slot: 1, remove: "on" }]);
  assert.deepEqual(r.tr("tkeys001").fx, []);
  r = run([{ op: "fx", master: "on", add: "limiter" }, { op: "fx", ids: "cvox0001", add: "deesser" }]);
  assert.equal(r.p.fx[0].id, "limiter");
  assert.equal(r.c("cvox0001").fx[0].id, "deesser");
  r = run([{ op: "fx", tracks: "Vocals", slot: 3, on: "off" }]);
  assert.deepEqual(r.notes, ["noSlot"]);
  const k = CMD.check([{ op: "fx", tracks: "1", add: "Bad Id" }]);
  assert.ok(!k.ok);
  assert.ok(!CMD.check([{ op: "fx", tracks: "1" }]).ok, "add or slot");
  // Studio's own check: an effect it does not know is not added
  const w = CMD.work(data(), PID), env = { notes: [], now: 5000, fxKnown: () => false };
  CMD.apply(w, CMD.check([{ op: "fx", tracks: "Vocals", add: "nothing_here" }]).steps[0], env);
  assert.deepEqual(env.notes, ["unknownFx"]);
});

test("send: add, change and remove; a loop is refused", () => {
  let r = run([{ op: "send", tracks: "Vocals", to: "Keys", vol: -12, pre: "on" }]);
  assert.deepEqual(r.tr("tvocal01").snd, [{ to: "tkeys001", vol: -12, pan: 0, pre: true }]);
  r = run([{ op: "send", tracks: "Vocals", to: "Verb", vol: -3 }]);
  assert.deepEqual(r.notes, ["sendLoop"], "Verb already sends to Vocals");
  assert.equal(r.tr("tvocal01").snd, undefined);
  r = run([{ op: "send", tracks: "Verb", to: "Vocals", remove: "on" }]);
  assert.equal(r.tr("tverb001").snd, undefined);
});

test("auto: points in seconds or bars on volume, pan or an effect slider; clear and switch", () => {
  let r = run([{ op: "auto", tracks: "Keys", lane: "vol", points: "0=-6, b3=0" }, { op: "auto", tracks: "Keys", lane: "fx:1:1", points: "1=0.2, 2=0.8" }]);
  const a = r.tr("tkeys001").auto;
  assert.deepEqual(a.find((l) => l.k === "vol").p, [[0, -6], [4, 0]]);
  assert.deepEqual(a.find((l) => l.k === "fx.fabcdef1.1").p, [[1, 0.2], [2, 0.8]]);
  r = run([{ op: "auto", tracks: "Keys", lane: "vol", points: "0=-6" }, { op: "auto", tracks: "Keys", lane: "vol", on: "off" }]);
  assert.equal(r.tr("tkeys001").auto[0].on, false);
  r = run([{ op: "auto", tracks: "Keys", lane: "vol", points: "0=-6" }, { op: "auto", tracks: "Keys", lane: "vol", clear: "on" }]);
  assert.equal(r.tr("tkeys001").auto, undefined);
  r = run([{ op: "auto", tracks: "Vocals", lane: "pan", on: "on" }]);
  assert.deepEqual(r.notes, ["noLane"]);
  assert.ok(!CMD.check([{ op: "auto", tracks: "1", lane: "vol", points: "zero=1" }]).ok);
});

test("track: into a folder, folder, polarity, width; clip: playrate, pitch, reverse, pan, fade shapes", () => {
  let r = run([{ op: "track", tracks: "Vocals", into: "Band", phase: "on", width: 60 }, { op: "track", tracks: "Keys", folder: "on" }]);
  assert.equal(r.tr("tvocal01").par, "tbus0001");
  assert.equal(r.tr("tvocal01").ph, 1);
  assert.equal(r.tr("tvocal01").w, 60);
  assert.equal(r.tr("tkeys001").bus, 1);
  r = run([{ op: "track", tracks: "Vocals", into: "Keys" }]);
  assert.deepEqual(r.notes, ["noFolder"]);
  r = run([{ op: "clip", ids: "cvox0001", rate: 2, keeppitch: "on", semis: -2, pan: 30, fis: "s" }]);
  const c = r.c("cvox0001");
  assert.deepEqual([c.r, c.pp, c.st, c.pan, c.fis], [2, 1, -2, 30, "s"]);
  assert.ok(S.clipEnd(c) <= 2 + 20 / 2 + 1e-9, "cut to its file at that rate");
  r = run([{ op: "clip", ids: "cvox0001", reverse: "on" }]);
  assert.deepEqual([r.c("cvox0001").rv, r.c("cvox0001").off], [1, 12]);
  r = run([{ op: "clip", ids: "ckeys001", rate: 2 }]);
  assert.deepEqual(r.notes, ["audioOnly"]);
});

test("the outline shows effects with their settings, sends, folders and lanes", () => {
  const d = run([{ op: "auto", tracks: "Keys", lane: "fx:1:1", points: "1=0.2, 2=0.8" }, { op: "track", tracks: "Vocals", into: "Band" }]).w.data;
  const o = CMD.outline(CMD.view(d).docs[0]);
  const keys = o.tracks.find((x) => x.name === "Keys"), voc = o.tracks.find((x) => x.name === "Vocals"), verb = o.tracks.find((x) => x.name === "Verb");
  assert.deepEqual(keys.effects, [{ slot: 1, id: "reverb", params: { 1: 0.3 } }]);
  assert.deepEqual(keys.automation, [{ lane: "fx:1:1", points: 2, from: 1, to: 2, min: 0.2, max: 0.8, p: [[1, 0.2], [2, 0.8]] }]);
  assert.equal(voc.into, 1);
  assert.equal(o.tracks[0].folder, true);
  assert.deepEqual(verb.sends, [{ to: 2, vol: -6 }]);
});

test("measure: a file for out, nothing changes; the preview counts its file", () => {
  const chk = CMD.check([{ op: "measure", out: "Drive/Mixes", each: "on" }]);
  assert.ok(chk.ok);
  const w = CMD.work(data(), PID);
  assert.equal(CMD.apply(w, chk.steps[0], { notes: [] }), 0);
  assert.equal(R.outFiles(chk.steps, 2), 2);
  assert.equal(CMD.preview(CMD.view(data()), [PID], chk.steps).files, 1);
  assert.ok(!CMD.check([{ op: "measure" }]).ok, "out is needed");
});

test("meter.js Spectrum: a full-scale 1 kHz sine is -3 dBFS in its band; correlation and side", () => {
  const sr = 48000, n = sr, L = new Float32Array(n), Rr = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = Math.sin(2 * Math.PI * 1000 * i / sr); Rr[i] = L[i]; }
  let sp = new M.Spectrum(sr); sp.push([L, Rr], n, 0); let r = sp.read();
  assert.deepEqual(r.bands.filter((b) => b[1] > -60), [[1000, -3]]);
  assert.equal(r.corr, 1);
  assert.equal(r.side, -200);
  for (let i = 0; i < n; i++) Rr[i] = 0;
  sp = new M.Spectrum(sr); sp.push([L, Rr], n, 0); r = sp.read();
  assert.equal(r.side, 0, "one side only: side and mid alike");
  assert.equal(M.BANDS.length, 31);
});

test("wiring: Studio measures and checks effects; the card shows the app's own words", () => {
  const st = read("studio/studio.js"), as = read("studio/assist.js"), ast = read("assistant/assistant.js");
  assert.match(as, /if \(st\.op === "measure"\) return H\.measure\(st\.each === "on"\)/);
  assert.match(as, /fxKnown: H\.fxKnown/);
  assert.match(st, /function renderMix\(r, rate, only, dry\)/);
  assert.match(st, /\}, only, dry, brOut\) \/ rate;/);
  assert.match(st, /format: "orosmeasure", v: 1/);
  assert.match(ast, /function edNote\(k\)/);
  assert.match(read("recipes/core.js"), /st\.op === "measure" && typeof st\.out === "string"/);
});
