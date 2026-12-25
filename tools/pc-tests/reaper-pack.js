#!/usr/bin/env node
// ============================================================
// orOS weekly PC tests (Α5, Chris 2026-12-24 «Ναι, PC και Actions»):
// the REAPER round trip pack. Studio → .rpp → the real REAPER → Studio,
// with the real studio/rpp.js and NULL JSFX's parameter map.
//
//   node reaper-pack.js make <dir>     writes <dir>/studio.rpp (a project
//                                      as Studio's "Save to REAPER" writes
//                                      it), <dir>/expect.lua (what REAPER
//                                      must read in it) and check.lua
//   node reaper-pack.js back <dir>     reads <dir>/reaper.rpp (REAPER's own
//                                      save of it, made by check.lua) back
//                                      into Studio: the same effects,
//                                      values, lanes, folders and sends,
//                                      and a save from Studio changes nothing
//   node reaper-pack.js files          the orOS files this needs, one per
//                                      line (the PC script downloads them)
//
// Only NULL JSFX CLAP effects (the only form on Chris's REAPER, his rule
// 2026-12-19); no audio items, so REAPER asks nothing about media.
// Exits 1 with the failures listed; prints "ok" otherwise.
// Tests: tests/pc-tests-reaper-pack.test.js
// ============================================================
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const ROOT = process.env.OROS_SRC || path.join(__dirname, "../..");
const FX_USED = ["glue_comp", "reverb", "delay", "dj_filter", "maximizer"];
const FILES = ["studio/core.js", "studio/rpp.js", "studio/package.js", "studio/podcast.js", "studio/nullfx/fx/params.json"]
  .concat(FX_USED.map((id) => "studio/nullfx/fx/" + id + ".js"));

function load() {
  const R = require(path.join(ROOT, "studio/rpp.js"));
  const SP = require(path.join(ROOT, "studio/package.js"));
  const C = require(path.join(ROOT, "studio/core.js"));
  const FXDIR = path.join(ROOT, "studio/nullfx/fx");
  const PARAMS = JSON.parse(fs.readFileSync(path.join(FXDIR, "params.json"), "utf8")).plugins;
  const meta = (id) => {
    const f = path.join(FXDIR, id + ".js");
    if (!fs.existsSync(f)) return null;
    const m = /var FX = (\{.*\});\s*$/m.exec(fs.readFileSync(f, "utf8"));
    if (!m) return null;
    const pm = PARAMS[id], x = JSON.parse(m[1]);
    return pm ? Object.assign(x, { params: pm.sliders, clap: pm.clap, jsfx: pm.jsfx, name: x.name || pm.name }) : x;
  };
  return { R, SP, C, PARAMS, meta };
}

// Same ids every run, so two packs of the same code are the same bytes.
function seeded(n) { let s = n >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const G = (n) => "{" + String(n).padStart(8, "0") + "-0000-4000-8000-000000000000}";

function dpf(pairs) {
  return Buffer.from("__dpf_parameters_begin__\0" + pairs.map(([k, v]) => k + "\0" + v + "\0").join("") + "__dpf_parameters_end__\0\xfe\0", "latin1").toString("base64");
}

// The project as REAPER 7 writes a small song: one NULL effect of each
// form REAPER already has (a CLAP Glue Comp, a CLAP Reverb), two tracks.
function baseRpp() {
  const clap = (id, name, pairs, fxid) => [
    "BYPASS 0 0 0", `<CLAP "CLAP: ${name} (NULL JSFX)" tech.nulljsfx.${id} ""`, "  CFG 4 480 380 \"\"",
    "  <STATE", "    " + dpf(pairs), "  >", ">", "FLOATPOS 0 0 0 0", "FXID " + fxid, "WAK 0 0"
  ];
  const ind = (n, lines) => lines.map((l) => " ".repeat(n) + l);
  return [
    "<REAPER_PROJECT 0.1 \"7.27/win64\" 1765100000",
    "  TEMPO 120 4 4 0",
    "  MASTER_VOLUME 1 0 -1 -1 1",
    "  <TRACK " + G(1), "    NAME Drums", "    VOLPAN 1 0 -1 -1 1", "    MUTESOLO 0 0 0", "    ISBUS 0 0", "    TRACKID " + G(1),
    "    <FXCHAIN", "      SHOW 0", "      LASTSEL 0", "      DOCKED 0",
    ...ind(6, clap("glue_comp", "Glue Comp", [["threshold", -18], ["ratio", 1], ["attack", 5], ["release", 1], ["makeup", 4], ["mix", 100], ["sc_hpf", 80]], G(101))),
    ...ind(6, clap("reverb", "Reverb", [["room_size", 100], ["decay", 80], ["damping", 35], ["mix", 25]], G(102))),
    "    >",
    "  >",
    "  <TRACK " + G(2), "    NAME Keys", "    VOLPAN 1 0 -1 -1 1", "    MUTESOLO 0 0 0", "    ISBUS 0 0", "    TRACKID " + G(2), "  >",
    ">"
  ].join("\r\n") + "\r\n";
}

function opener(L) {
  const rnd = seeded(7);
  let g = 7000;
  const O = { base: "/internal/Drive/PC/orOS-tests/pack", fxMeta: L.meta, name: "pack", guid: () => G(++g) };
  const open = (text) => {
    const pk = L.R.toPackage(text, O);
    const p = L.SP.parse(pk.content, { newId: (k) => L.C.newId(k, rnd), now: 1 });
    const link = L.R.linkOf(text, O, p.ids).link;
    return { p, link, report: pk.report, cur: { project: p.project, tracks: p.tracks, clips: p.clips, sources: p.sources } };
  };
  return { O, open, rnd };
}

// What Studio does to the song before "Save to REAPER": a changed value
// of a linked effect, new effects with values, a lane with points, a new
// folder track holding both, a pre-fader send, an effect on the master.
function studioEdits(L, c, rnd) {
  const slot = (id, s) => ({ u: L.C.newId("f", rnd), id, on: true, s: s || {} });
  const dr = c.tracks.find((x) => x.name === "Drums"), keys = c.tracks.find((x) => x.name === "Keys");
  dr.fx[0].s["1"] = -22.5;          // Glue Comp threshold
  dr.fx[0].s["2"] = 2;              // ratio 10:1 (an enum)
  const filt = slot("dj_filter", {});
  keys.fx = [slot("delay", { "1": 375, "2": 40, "3": 25 }), filt];
  keys.auto = [{ k: L.C.fxLaneKey(filt.u, 1), p: [[0, 0], [2, -30], [4, -60]] }];
  const bus = { id: L.C.newId("t", rnd), m: 1, p: c.project.id, name: "Band", color: dr.color, vol: -3, pan: 0, mute: false, solo: false, ord: 0, fx: [], bus: 1 };
  c.tracks.push(bus);
  keys.ord = 1; keys.par = bus.id;
  dr.ord = 2; dr.par = bus.id;
  dr.snd = [{ to: keys.id, vol: -6, pan: 0, pre: true }];
  c.project.fx = [slot("maximizer", L.C.matchCeil({}, -1, -14.2))];
  return c;
}

const clone = (x) => JSON.parse(JSON.stringify(x));
const order = (tracks) => tracks.slice().sort((a, b) => (a.ord || 0) - (b.ord || 0));

// What Studio holds after the save, in a form both sides compare.
function shape(L, p) {
  const fxOf = (list) => (list || []).map((x) => ({ id: x.id, on: x.on !== false, s: x.s }));
  const byId = {};
  p.tracks.forEach((t) => { byId[t.id] = t.name; });
  return {
    master: fxOf(p.project.fx),
    tracks: order(p.tracks).map((t) => ({
      name: t.name, bus: t.bus || 0, par: t.par ? byId[t.par] : null, vol: t.vol,
      snd: (t.snd || []).map((s) => ({ to: byId[s.to], vol: s.vol, pre: !!s.pre })),
      fx: fxOf(t.fx),
      auto: (t.auto || []).map((a) => ({ fx: (t.fx || []).findIndex((x) => a.k.indexOf("fx." + x.u + ".") === 0), slider: +a.k.split(".").pop(), p: a.p }))
    }))
  };
}

function make(dir) {
  const L = load(), K = opener(L);
  const base = baseRpp(), o = K.open(base);
  const c = studioEdits(L, clone(o.cur), K.rnd);
  const r = L.R.patch(base, c, o.link, K.O);
  if (r.report.length) throw new Error("Studio could not write everything: " + JSON.stringify(r.report));
  const want = shape(L, K.open(r.text).p);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "studio.rpp"), r.text);
  fs.writeFileSync(path.join(dir, "expect.json"), JSON.stringify(want, null, 1) + "\n");
  fs.writeFileSync(path.join(dir, "expect.lua"), expectLua(L, want));
  fs.copyFileSync(path.join(__dirname, "check.lua"), path.join(dir, "check.lua"));
  return want;
}

// For REAPER: every effect by its REAPER name, every parameter as the
// normalized value (0..1) REAPER reports for a CLAP parameter.
function expectLua(L, want) {
  const q = (s) => JSON.stringify(String(s));
  const fxLua = (f) => {
    const pm = L.PARAMS[f.id];
    const ps = pm.sliders.filter((e) => !e.file && f.s[String(e.slider)] !== undefined).map((e) => {
      // DPF's own normalization: linear, or logarithmic for shape "log"
      const v = f.s[String(e.slider)];
      const n = !(e.max > e.min) ? 0 : e.shape === "log" && e.min > 0 ? Math.log(v / e.min) / Math.log(e.max / e.min) : (v - e.min) / (e.max - e.min);
      return `{ i = ${e.param}, name = ${q(e.name)}, norm = ${+n.toFixed(9)}, v = ${v} }`;
    });
    return `{ name = ${q(pm.clap.reaper)}, on = ${f.on}, params = {\n      ${ps.join(",\n      ")} } }`;
  };
  const tr = want.tracks.map((t) => {
    const depth = t.bus ? 1 : (t.par && want.tracks.filter((x) => x.par === t.par).pop().name === t.name ? -1 : 0);
    const env = t.auto.map((a) => {
      const e = L.PARAMS[t.fx[a.fx].id].sliders.find((x) => x.slider === a.slider);
      return `{ fx = ${a.fx}, i = ${e.param}, points = ${a.p.length} }`;
    });
    return `  { name = ${q(t.name)}, depth = ${depth}, sends = ${t.snd.length}, receives = ${want.tracks.reduce((n, x) => n + x.snd.filter((s) => s.to === t.name).length, 0)},\n    fx = { ${t.fx.map(fxLua).join(",\n    ")} },\n    env = { ${env.join(", ")} } }`;
  });
  return "-- What REAPER must read in studio.rpp (written by tools/pc-tests/reaper-pack.js)\nreturn {\n master = { " +
    want.master.map(fxLua).join(", ") + " },\n tracks = {\n" + tr.join(",\n") + "\n }\n}\n";
}

function near(a, b) { return typeof a === "number" && typeof b === "number" ? Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a)) : JSON.stringify(a) === JSON.stringify(b); }
function diff(want, got, at, out) {
  if (want && typeof want === "object") {
    if (!got || typeof got !== "object") { out.push(at + ": missing"); return out; }
    if (Array.isArray(want) && want.length !== got.length) out.push(at + ": " + want.length + " expected, " + got.length + " found");
    Object.keys(want).forEach((k) => diff(want[k], got[k], at + "." + k, out));
  } else if (!near(want, got)) out.push(at + ": " + JSON.stringify(want) + " expected, " + JSON.stringify(got) + " found");
  return out;
}

function back(dir) {
  const L = load(), K = opener(L);
  const want = JSON.parse(fs.readFileSync(path.join(dir, "expect.json"), "utf8"));
  const text = fs.readFileSync(path.join(dir, "reaper.rpp"), "utf8");
  const o = K.open(text);
  const fails = diff(want, shape(L, o.p), "studio", []);
  const again = L.R.patch(text, clone(o.cur), o.link, K.O);
  if (again.changed) fails.push("a save from Studio right after REAPER's save changed " + again.changed + " lines");
  if (again.report.length) fails.push("Studio reports on REAPER's save: " + JSON.stringify(again.report));
  return fails;
}

if (require.main === module) {
  const [cmd, dir] = process.argv.slice(2);
  try {
    if (cmd === "files") { console.log(FILES.join("\n")); process.exit(0); }
    if (cmd === "make" && dir) { make(dir); console.log("ok"); process.exit(0); }
    if (cmd === "back" && dir) {
      const f = back(dir);
      if (f.length) { console.log(f.join("\n")); process.exit(1); }
      console.log("ok"); process.exit(0);
    }
    console.error("usage: reaper-pack.js make <dir> | back <dir> | files");
    process.exit(2);
  } catch (e) { console.log("error: " + (e && e.stack || e)); process.exit(1); }
}

module.exports = { make, back, expectLua, FILES, FX_USED, baseRpp };
