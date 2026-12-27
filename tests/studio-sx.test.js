"use strict";
// SX1-SX4 (Open Mind Radio, Chris 2026-12-25 «Προχώρα»): Studio's export
// through Gate: MP3 chapters from the markers, kbps, mono, the podcast
// episode's own file, the studio_export tool, and an encode that keeps
// going in a window that is not on screen.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const CMD = require(path.join(ROOT, "studio/commands.js"));
let G;
test.before(async () => { G = await import(path.join(ROOT, "relay/gate.js")); });

const ex = (o) => CMD.check([Object.assign({ op: "export", out: "Studio/Exports" }, o)]);

test("SX1/SX2: export takes chapters, kbps, mono and episode for one MP3 of the mix", () => {
  assert.equal(ex({ fmt: "mp3", chapters: "on", kbps: 128, ch: 1 }).ok, true);
  assert.equal(ex({ fmt: "mp3", episode: "on" }).ok, true);
  assert.equal(ex({ fmt: "mp3", chapters: "on", region: "Intro" }).ok, true);
  assert.match(ex({ fmt: "wav", chapters: "on" }).err, /for fmt mp3/);
  assert.match(ex({ fmt: "mp3", kbps: 100 }).err, /kbps must be/);
  assert.match(ex({ fmt: "mp3", kbps: 500 }).err, /not allowed/);
  assert.match(ex({ fmt: "mp3", chapters: "on", stems: "on" }).err, /one file of the mix/);
  assert.match(ex({ fmt: "mp3", episode: "on", kbps: 128 }).err, /episode on takes/);
  assert.match(ex({ fmt: "mp3", episode: "on", region: "1" }).err, /episode on takes/);
  assert.ok(CMD.KBPS.every((k) => require(path.join(ROOT, "studio/encode.js")).MP3_KBPS.indexOf(k) > 0), "every kbps is an MP3 bitrate");
  ["chapters on", "kbps", "ch 1", "episode on"].forEach((w) => assert.ok(CMD.GUIDE.indexOf(w) >= 0, "the guide names " + w));
});

test("SX1: an MP3 with chapters carries CHAP and CTOC frames", () => {
  const E = require(path.join(ROOT, "studio/encode.js"));
  const n = 44100 * 3, l = new Float32Array(n);
  const enc = new E.Mp3Encoder([l], 44100, 128, { title: "OpenMind", tags: { title: "OpenMind", chapters: [{ id: "ch0", start: 0, end: 1500, title: "Αρχή" }, { id: "ch1", start: 1500, end: 3000, title: "Ερώτηση" }] } });
  while (!enc.step(60)) { /* encode */ }
  const b = Buffer.from(enc.bytes()), s = b.toString("latin1");
  assert.equal(s.slice(0, 3), "ID3");
  assert.ok(s.indexOf("CHAP") > 0 && s.indexOf("CTOC") > 0, "chapters written");
  assert.ok(b.indexOf(Buffer.from("Ερώτηση", "utf8")) > 0, "chapter titles in UTF-8");
});

test("SX1/SX2/SX4: Studio wires the options, the episode file and the hidden-window steps", () => {
  const st = read("studio/studio.js"), pu = read("studio/podcastui.js");
  assert.match(st, /function mp3Opts\(title, r, mo\)/);
  assert.match(st, /PC\.chapters\(mk, r\.b - r\.a, t\("pod\.intro"\)\)/, "chapters from the markers inside the range, relative to its start");
  assert.match(st, /st\.episode === "on"[\s\S]{0,200}Pod\.epFile\(\)/);
  assert.match(st, /exportWhy = "notEpisode"/);
  assert.match(st, /function soon\(fn\)[\s\S]{0,400}document\.hidden[\s\S]{0,300}MessageChannel/);
  assert.ok(!/setTimeout\(step, 0\)/.test(st), "every encode step goes through soon");
  assert.match(pu, /function encodeEp\(s, p, ep, r, say\)/);
  assert.match(pu, /function epFile\(say\)/);
  assert.match(pu, /epFile: epFile/);
  assert.match(pu, /H\.soon\(step\)/);
  assert.match(st, /encoder: E, soon: soon/);
  // makeFile still writes the episode record from the shared encoder
  assert.match(pu, /encodeEp\(s, p, ep, r, function \(x\) \{ status\("pod-ep-err", x\); \}\)/);
});

test("SX3: studio_export becomes Studio's edit_in_app export", () => {
  const c = (a) => G.exportCall({ name: "studio_export", arguments: a });
  assert.equal(G.exportCall({ name: "transcribe", arguments: {} }), null);
  assert.deepEqual(c({ project: "OpenMind 2026-12-12", out: "Studio/Podcasts/Exports", chapters: true, kbps: 128, mono: true }),
    { name: "edit_in_app", arguments: { app: "studio", designs: "named", name: "OpenMind 2026-12-12", steps: [{ op: "export", fmt: "mp3", out: "Studio/Podcasts/Exports", chapters: "on", ch: 1, kbps: 128 }] } });
  assert.deepEqual(c({ out: "Mixes", fmt: "flac", bits: 24 }).arguments, { app: "studio", designs: "open", steps: [{ op: "export", fmt: "flac", out: "Mixes", bits: 24 }] });
  assert.deepEqual(c({ out: "Mixes", episode: true }).arguments.steps[0], { op: "export", fmt: "mp3", out: "Mixes", episode: "on" });
  assert.match(c({}).err, /needs out/);
  assert.match(c({ out: "a/../b" }).err, /needs out/);
  assert.match(c({ out: "local:C:/x" }).err, /needs out/);
  assert.match(c({ out: "x", fmt: "aiff" }).err, /fmt must be/);
  assert.match(c({ out: "x", fmt: "wav", chapters: true }).err, /for fmt mp3/);
  assert.match(c({ out: "x", kbps: 100 }).err, /kbps must be/);
  assert.match(c({ out: "x", fmt: "mp3", bits: 24 }).err, /bits is for/);
  assert.match(c({ out: "x", episode: true, mono: true }).err, /episode takes/);
  assert.match(c({ out: "x", chapters: "yes" }).err, /true or false/);
  // every call it makes is one Studio takes
  for (const a of [{ out: "x", chapters: true, kbps: 320, mono: true }, { out: "x", episode: true }, { out: "x", fmt: "wav", bits: 16, region: "2" }]) {
    assert.equal(CMD.check(c(a).arguments.steps).ok, true, JSON.stringify(a));
  }
  // an older orOS refuses the new fields: the job waits for one that knows them
  assert.equal(G.minVer("edit_in_app", c({ out: "x", chapters: true }).arguments), G.STUDIO_EXPORT_MV);
  assert.notEqual(G.minVer("edit_in_app", c({ out: "x", fmt: "wav" }).arguments), G.STUDIO_EXPORT_MV);
  const tool = G.TOOLS.find((t) => t.name === "studio_export");
  assert.ok(tool && tool.inputSchema.required.indexOf("out") >= 0);
  assert.ok(G.NEW_TOOLS.indexOf("studio_export") >= 0 && G.NEW_TOOLS.length <= 8);
  const src = read("relay/gate.js"), at = src.indexOf("const exc = imp ? null : exportCall(p);");
  assert.ok(at > src.indexOf('if (p.name === "gate_call")') && at < src.indexOf("TOOL_NAMES.indexOf(p.name) < 0 &&"), "resolved before the tool check, also inside gate_call");
  assert.equal(c({ out: "x", mono: false }).arguments.steps[0].ch, 2);
});

test("SX3: the closed check takes studio_export against the copy's projects", () => {
  const SC = CMD, ops = {};
  Object.keys(SC.CATALOG).forEach((op) => { ops[op] = {}; Object.keys(SC.CATALOG[op].args).forEach((k) => { const sp = SC.CATALOG[op].args[k]; ops[op][k] = { t: sp.t, v: sp.v, lo: sp.lo, hi: sp.hi, req: sp.req }; }); });
  const pack = { studio: { max: SC.MAX_STEPS, ops, docs: ["OpenMind 2026-12-12", "Demo"], open: "Demo" } };
  const ok = G.editCheck(pack, G.exportCall({ name: "studio_export", arguments: { project: "openmind", out: "x", chapters: true } }).arguments, {});
  assert.deepEqual(ok.errs, []);
  assert.deepEqual(ok.docs, ["OpenMind 2026-12-12"]);
  assert.match(G.editCheck(pack, G.exportCall({ name: "studio_export", arguments: { project: "Nope", out: "x" } }).arguments, {}).errs[0], /no document is called "Nope"/);
});
