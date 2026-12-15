// P1 of «Studio tools as NULL JSFX» (orOS-20261208-parity-1, Chris
// 2026-12-08 «Ναι σε όλα… Clap μόνο»): Save to REAPER also writes the NULL
// effects added in Studio (in the form the project's NULL effects use, CLAP
// when it has none), their automation, new lanes of linked effects and
// Studio's order of a chain; foreign plugins keep their places. A new
// effect reads back with the same settings.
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
const PARAMS = JSON.parse(fs.readFileSync(path.join(FXDIR, "params.json"), "utf8")).plugins;
const meta = (id) => {
  const f = path.join(FXDIR, id + ".js");
  if (!fs.existsSync(f)) return null;
  const m = /var FX = (\{.*\});\s*$/m.exec(fs.readFileSync(f, "utf8"));
  if (!m) return null;
  const pm = PARAMS[id], x = JSON.parse(m[1]);
  return pm ? Object.assign(x, { params: pm.sliders, clap: pm.clap, jsfx: pm.jsfx, name: x.name || pm.name }) : x;
};
const dpf = (pairs) => Buffer.from("__dpf_parameters_begin__\0" + pairs.map(([k, v]) => k + "\0" + v + "\0").join("") + "__dpf_parameters_end__\0\xfe\0", "latin1").toString("base64");
const G = (n) => "{" + String(n).padStart(8, "0") + "-0000-4000-8000-000000000000}";
const clap = (id, name, pairs, fxid) => [
  "BYPASS 0 0 0",
  `<CLAP "CLAP: ${name} (NULL JSFX)" tech.nulljsfx.${id} ""`,
  "  CFG 4 480 380 \"\"",
  "  <STATE",
  "    " + dpf(pairs),
  "  >",
  ">",
  "FLOATPOS 0 0 0 0",
  "FXID " + fxid,
  "WAK 0 0"
];
const reaeq = (fxid) => ["BYPASS 0 0 0", "<VST \"VST: ReaEQ (Cockos)\" reaeq.dll 0 \"\" 1919247729<56535472656571726561657100000000> \"\"", "  ZXFzcu5e7f4AAAAAAgAAAAEAAAAAAAAAAgAAAAAAAAACAAAAAQAAAAAAAAACAAAAAAAAAFwAAAABAAAAAAAAAA==", ">", "FLOATPOS 0 0 0 0", "FXID " + fxid, "WAK 0 0"];
const ind = (n, lines) => lines.map((l) => " ".repeat(n) + l);
const glue = clap("glue_comp", "Glue Comp", [["threshold", -18], ["ratio", 1], ["attack", 5], ["release", 1], ["makeup", 4], ["mix", 100], ["sc_hpf", 80]], G(101));
const RPP = (opts = {}) => [
  "<REAPER_PROJECT 0.1 \"7.27/win64\" 1765100000",
  "  TEMPO 120 4 4 0",
  "  MASTER_VOLUME 1 0 -1 -1 1",
  "  <TRACK " + G(1),
  "    NAME Drums",
  "    VOLPAN 1 0 -1 -1 1",
  "    MUTESOLO 0 0 0",
  "    ISBUS 0 0",
  "    TRACKID " + G(1),
  "    <FXCHAIN",
  "      SHOW 0",
  "      LASTSEL 0",
  "      DOCKED 0",
  ...ind(6, opts.js ? ["BYPASS 0 0 0", "<JS null_jsfx/glue_comp.jsfx \"\"", "  -18 1 5 1 4 100 80 " + Array(57).fill("-").join(" "), ">", "FLOATPOS 0 0 0 0", "FXID " + G(101), "WAK 0 0"] : glue),
  ...ind(6, reaeq(G(103))),
  ...ind(6, clap("reverb", "Reverb", [["room_size", 100], ["decay", 80], ["damping", 35], ["mix", 25]], G(102))),
  "    >",
  "    <ITEM",
  "      POSITION 1", "      LENGTH 0.5", "      IGUID " + G(11), "      NAME kick", "      GUID " + G(12),
  "      <SOURCE WAVE", "        FILE \"Media\\kick.wav\"", "      >",
  "    >",
  "  >",
  "  <TRACK " + G(2),
  "    NAME Keys",
  "    VOLPAN 1 0 -1 -1 1",
  "    MUTESOLO 0 0 0",
  "    ISBUS 0 0",
  "    TRACKID " + G(2),
  "  >",
  ">"
].join("\r\n") + "\r\n";
const O = { base: "/internal/Drive/PC/Songs/Test", fxMeta: meta, name: "Test", guid: (() => { let n = 7000; return () => G(++n); })() };

function open(text) {
  const pk = R.toPackage(text, O);
  const p = SP.parse(pk.content, { newId: (k) => C.newId(k, Math.random), now: 1 });
  const L = R.linkOf(text, O, p.ids);
  return { p, link: L.link, cur: { project: p.project, tracks: p.tracks, clips: p.clips, sources: p.sources } };
}
const clone = (x) => JSON.parse(JSON.stringify(x));
const slot = (id, s, on) => ({ u: C.newId("f", Math.random), id, on: on !== false, s: s || {} });

test("P1: a save with no change still gives the same bytes", () => {
  const t = RPP(), o = open(t), r = R.patch(t, o.cur, o.link, O);
  assert.equal(r.changed, 0);
  assert.equal(r.text, t);
});

test("P1: a NULL effect added in Studio is written as CLAP and reads back", () => {
  const t = RPP(), o = open(t), c = clone(o.cur), keys = c.tracks.find((x) => x.name === "Keys");
  const del = slot("delay", { "1": 250 });
  keys.fx = [slot("glue_comp", { "1": -22.5, "2": 2 }), del];
  const r = R.patch(t, c, o.link, O);
  assert.deepEqual(r.report, []);
  assert.ok(r.text.includes("<CLAP \"CLAP: Glue Comp (NULL JSFX)\" tech.nulljsfx.glue_comp \"\""));
  assert.ok(r.text.includes("<CLAP \"CLAP: Delay (NULL JSFX)\" tech.nulljsfx.delay \"\""));
  assert.equal(Object.values(r.link.f).filter((u) => keys.fx.some((x) => x.u === u)).length, 2, "both join the link");
  const back = open(r.text).p, bk = back.tracks.find((x) => x.name === "Keys");
  assert.deepEqual(bk.fx.map((x) => x.id), ["glue_comp", "delay"]);
  assert.equal(bk.fx[0].s["1"], -22.5);
  assert.equal(bk.fx[0].s["2"], 2);
  assert.equal(bk.fx[1].s["1"], 250);
  // every other slider at its default, as a fresh plugin would be
  PARAMS.glue_comp.sliders.filter((e) => e.slider > 2 && !e.file).forEach((e) => assert.equal(bk.fx[0].s[String(e.slider)], e.def, e.symbol));
  // saved again with no change: nothing written
  const o2 = open(r.text), r2 = R.patch(r.text, o2.cur, o2.link, O);
  assert.equal(r2.changed, 0);
  assert.equal(r2.text, r.text);
});

test("P1: the DPF state of a new effect is the native layout (parameters, then FE 00)", () => {
  const t = RPP(), o = open(t), c = clone(o.cur), keys = c.tracks.find((x) => x.name === "Keys");
  keys.fx = [slot("glue_comp", { "1": -18, "2": 1, "3": 5, "4": 1, "5": 4, "6": 100, "7": 80 })];
  const r = R.patch(t, c, o.link, O);
  const m = /<CLAP "CLAP: Glue Comp \(NULL JSFX\)"[^\n]*\n[^\n]*\n\s*<STATE\r?\n([\s\S]*?)\r?\n\s*>/.exec(r.text.slice(r.text.indexOf("NAME Keys")));
  assert.ok(m);
  assert.equal(m[1].replace(/\s+/g, ""), glue[4].trim(), "the same bytes REAPER wrote for these values");
});

test("P1: a fresh Glue Comp has the state REAPER 7.86 wrote on Chris's PC (2026-12-12)", () => {
  // c30-reaper.rpp: CLAP Glue Comp inserted in REAPER 7.86/win64, defaults
  const real = "X19kcGZfcGFyYW1ldGVyc19iZWdpbl9fAHRocmVzaG9sZAAtMTAAcmF0aW8AMABhdHRhY2sANAByZWxlYXNlADQAbWFrZXVwADAAbWl4ADEwMABzY19ocGYAMABfX2RwZl9wYXJhbWV0ZXJzX2VuZF9fAP4A";
  const t = RPP(), o = open(t), c = clone(o.cur), keys = c.tracks.find((x) => x.name === "Keys");
  keys.fx = [slot("glue_comp", {})];
  const r = R.patch(t, c, o.link, O);
  const m = /<CLAP "CLAP: Glue Comp \(NULL JSFX\)"[^\n]*\n\s*CFG 4 0 0 ""\r?\n\s*<STATE\r?\n([\s\S]*?)\r?\n\s*>/.exec(r.text.slice(r.text.indexOf("NAME Keys")));
  assert.ok(m, "CFG 4 0 0 as REAPER writes for a fresh CLAP plugin");
  assert.equal(m[1].replace(/\s+/g, ""), real);
});

test("P1: new effects go after the last one Studio knows; foreign plugins keep their places; order is Studio's", () => {
  const t = RPP(), o = open(t), c = clone(o.cur), dr = c.tracks.find((x) => x.name === "Drums");
  assert.deepEqual(dr.fx.map((x) => x.id), ["glue_comp", "reverb"], "ReaEQ is not a NULL effect");
  dr.fx = [dr.fx[1], dr.fx[0], slot("delay", {}, false)];
  const r = R.patch(t, c, o.link, O);
  assert.deepEqual(r.report, []);
  const chain = r.text.slice(r.text.indexOf("<FXCHAIN"), r.text.indexOf("<ITEM"));
  const at = (s) => chain.indexOf(s);
  assert.ok(at("tech.nulljsfx.reverb") < at("reaeq.dll") && at("reaeq.dll") < at("tech.nulljsfx.glue_comp") && at("tech.nulljsfx.glue_comp") < at("tech.nulljsfx.delay"));
  assert.ok(/BYPASS 1 0 0\s*\r\n\s*<CLAP "CLAP: Delay/.test(chain), "a switched-off effect is bypassed");
  const back = open(r.text).p, bd = back.tracks.find((x) => x.name === "Drums");
  assert.deepEqual(bd.fx.map((x) => [x.id, x.on]), [["reverb", true], ["glue_comp", true], ["delay", false]]);
});

test("P1: lanes of new effects and new lanes of linked effects become PARMENV", () => {
  const t = RPP(), o = open(t), c = clone(o.cur), dr = c.tracks.find((x) => x.name === "Drums"), keys = c.tracks.find((x) => x.name === "Keys");
  const nf = slot("dj_filter", {});
  keys.fx = [nf];
  keys.auto = [{ k: C.fxLaneKey(nf.u, 1), p: [[0, 0], [4, -60]] }];
  dr.auto = [{ k: C.fxLaneKey(dr.fx[0].u, 1), p: [[1, -10], [2, -20]] }];
  const r = R.patch(t, c, o.link, O);
  assert.deepEqual(r.report, []);
  assert.ok(r.text.includes("<PARMENV 0:0 -100 100 0 \"Filter / DJ Filter / filter\"\r\n"), "named as REAPER names a CLAP lane");
  assert.ok(r.text.includes("<PARMENV 0:0 -40 0 -20 \"Threshold / Glue Comp / threshold\"\r\n"));
  const back = open(r.text).p;
  assert.deepEqual(back.tracks.find((x) => x.name === "Keys").auto[0].p, [[0, 0], [4, -60]]);
  assert.deepEqual(back.tracks.find((x) => x.name === "Drums").auto[0].p, [[1, -10], [2, -20]]);
});

test("C30: JSFX lanes are named after the plugin's desc: line, as REAPER 7.86 names them", () => {
  const t = RPP({ js: true }), o = open(t), c = clone(o.cur), dr = c.tracks.find((x) => x.name === "Drums"), keys = c.tracks.find((x) => x.name === "Keys");
  const nf = slot("dj_filter", {});
  keys.fx = [nf];
  keys.auto = [{ k: C.fxLaneKey(nf.u, 1), p: [[0, 0], [4, -60]] }];
  dr.auto = [{ k: C.fxLaneKey(dr.fx[0].u, 1), p: [[1, -10], [2, -20]] }];
  const r = R.patch(t, c, o.link, O);
  assert.deepEqual(r.report, []);
  assert.match(r.text, /<PARMENV 0 -100 100 0 "Filter \/ NULL DJ Filter"\r\n/);
  assert.match(r.text, /<PARMENV 0 -40 0 -20 "Threshold \/ NULL Glue Comp"\r\n/);
  const back = open(r.text).p;
  assert.deepEqual(back.tracks.find((x) => x.name === "Keys").auto[0].p, [[0, 0], [4, -60]]);
});

test("P1: a project whose NULL effects are JSFX gets JSFX; a new track and the master get a chain", () => {
  const t = RPP({ js: true }), o = open(t), c = clone(o.cur);
  const nt = { id: C.newId("t", Math.random), m: 1, p: c.project.id, name: "Bus", color: c.tracks[0].color, vol: 0, pan: 0, mute: false, solo: false, ord: 9, fx: [slot("saturation", { "1": 3 })] };
  c.tracks.push(nt);
  c.project.fx = [slot("maximizer", C.matchCeil({}, -1, -14.2))];
  const r = R.patch(t, c, o.link, O);
  assert.deepEqual(r.report, []);
  assert.ok(r.text.includes("<JS null_jsfx/saturation.jsfx \"\""));
  assert.ok(r.text.includes("<MASTERFXLIST") && r.text.includes("<JS null_jsfx/maximizer.jsfx \"\""));
  assert.ok(r.text.indexOf("<MASTERFXLIST") < r.text.indexOf("<TRACK"), "the master's chain before the tracks");
  const back = open(r.text).p;
  assert.equal(back.tracks.find((x) => x.name === "Bus").fx[0].s["1"], 3);
  assert.equal(back.project.fx[0].s["15"], -14, "the target loudness in the Maximizer's Target, in its 0.5 dB steps");
  assert.equal(back.project.fx[0].s["2"], -1);
});

test("P1: an effect the map cannot write stays in Studio and is reported", () => {
  const t = RPP(), o = open(t), c = clone(o.cur), keys = c.tracks.find((x) => x.name === "Keys");
  keys.fx = [slot("no_such_fx", {})];
  const r = R.patch(t, c, o.link, O);
  assert.deepEqual(r.report.map((x) => x.k), ["rt.newfx"]);
  assert.equal(r.changed, 0);
});

test("P1: Studio's track order, folders and sends are written; sends keep their sources", () => {
  const t = RPP(), o = open(t), c = clone(o.cur);
  const dr = c.tracks.find((x) => x.name === "Drums"), keys = c.tracks.find((x) => x.name === "Keys");
  const bus = { id: C.newId("t", Math.random), m: 1, p: c.project.id, name: "Band", color: dr.color, vol: 0, pan: 0, mute: false, solo: false, ord: 0, fx: [], bus: 1 };
  c.tracks.push(bus);
  keys.ord = 1; keys.par = bus.id;
  dr.ord = 2; dr.par = bus.id;
  dr.snd = [{ to: keys.id, vol: -6, pan: 0, pre: true }];
  const r = R.patch(t, c, o.link, O);
  assert.deepEqual(r.report, []);
  const names = [...r.text.matchAll(/^\s*NAME (\S+)/gm)].map((m) => m[1]).filter((n) => ["Band", "Keys", "Drums"].includes(n));
  assert.deepEqual(names, ["Band", "Keys", "Drums"]);
  assert.ok(/NAME Band[\s\S]*?ISBUS 1 1/.test(r.text));
  assert.ok(/NAME Drums[\s\S]*?ISBUS 2 -1/.test(r.text), "the last child closes the folder");
  assert.ok(/NAME Keys[\s\S]*?AUXRECV 2 3 0.50118723362727 0 /.test(r.text), "the send from Drums, now the third track, pre-fader");
  const back = open(r.text).p, bb = back.tracks.find((x) => x.name === "Band"), bk = back.tracks.find((x) => x.name === "Keys"), bd = back.tracks.find((x) => x.name === "Drums");
  assert.equal(bb.bus, 1);
  assert.equal(bk.par, bb.id); assert.equal(bd.par, bb.id);
  assert.deepEqual(bd.snd, [{ to: bk.id, vol: -6, pan: 0, pre: true }]);
  // and back again: the send is removed, the folder undone, the old order
  const o2 = open(r.text), c2 = clone(o2.cur);
  c2.tracks.forEach((x) => { delete x.par; delete x.snd; x.ord = { Drums: 0, Keys: 1, Band: 2 }[x.name]; if (x.name === "Band") delete x.bus; });
  const r2 = R.patch(r.text, c2, o2.link, O);
  assert.deepEqual(r2.report, []);
  assert.ok(!r2.text.includes("AUXRECV"));
  assert.ok(!/ISBUS [12]/.test(r2.text));
});

test("P1: a master volume without its line gets one", () => {
  const t = RPP().replace("  MASTER_VOLUME 1 0 -1 -1 1\r\n", ""), o = open(t), c = clone(o.cur);
  c.project.vol = -3;
  const r = R.patch(t, c, o.link, O);
  assert.deepEqual(r.report, []);
  assert.ok(r.text.includes("MASTER_VOLUME 0.70794578438414 0 -1 -1 1"));
});
