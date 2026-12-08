// RPP-RT wave RT1 (inbox chat-20261207-18, Chris 2026-12-07 «Ναι, όλα με τη
// σειρά», «Ναι, κλειστά»): a song opened from a .rpp is linked to it, and
// Save to REAPER writes back only what Studio changed (studio/rpp.js
// patch). A save with no change gives the same bytes; each change touches
// its own lines; what cannot be written yet is reported and kept in Studio.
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
const G = (n) => "{" + String(n).padStart(8, "0") + "-0000-4000-8000-000000000000}";
const clap = (id, name, pairs, fxid) => [
  "BYPASS 0 0 0",
  `<CLAP "CLAP: ${name} (NULL JSFX)" tech.nulljsfx.${id} ""`,
  "  CFG 4 480 380 \"\"",
  "  <STATE",
  "    " + dpf(pairs),
  "  >",
  ">",
  "FXID " + fxid,
  "WAK 0 0"
];
const item = (g, o) => [
  "<ITEM",
  "  POSITION " + o.at, "  SNAPOFFS 0", "  LENGTH " + o.len, "  LOOP " + (o.loop || 0),
  "  FADEIN 1 0 0 1 0 0 0", "  FADEOUT 1 0 0 1 0 0 0", "  MUTE 0 0",
  "  IGUID " + g, "  NAME " + (o.name || "kick.wav"), "  VOLPAN 1 0 1 -1", "  SOFFS 0",
  "  PLAYRATE 1 1 0 -1 0 0.0025", "  CHANMODE 0", "  GUID " + G(9000 + parseInt(g.slice(1, 9), 10)),
  ...(o.src || ["<SOURCE WAVE", "  FILE \"Media\\kick.wav\"", ">"]).map((l) => "  " + l),
  ">"
];
const ind = (n, lines) => lines.map((l) => " ".repeat(n) + l);
const RPP = [
  "<REAPER_PROJECT 0.1 \"7.27/win64\" 1765100000",
  "  TEMPO 120 4 4 0",
  "  MASTER_VOLUME 1 0 -1 -1 1",
  "  MARKER 1 2 Verse 0 0 1 B {A}",
  "  <TRACK " + G(1),
  "    NAME Drums",
  "    VOLPAN 1 0 -1 -1 1",
  "    MUTESOLO 0 0 0",
  "    ISBUS 0 0",
  "    TRACKID " + G(1),
  "    <FXCHAIN",
  ...ind(6, clap("glue_comp", "Glue Comp", [["threshold", -18], ["ratio", 1], ["attack", 5], ["release", 1], ["makeup", 4], ["mix", 100], ["sc_hpf", 80]], G(101))),
  "    >",
  ...ind(4, item(G(11), { at: 1, len: 0.5 })),
  ...ind(4, item(G(12), { at: 2, len: 0.5 })),
  "  >",
  "  <TRACK " + G(2),
  "    NAME Keys",
  "    VOLPAN 0.5 0 -1 -1 1",
  "    MUTESOLO 0 0 0",
  "    ISBUS 0 0",
  "    TRACKID " + G(2),
  "    <FXCHAIN",
  ...ind(6, clap("dj_filter", "DJ Filter", [["filter", 0]], G(102)).slice(0, 8)),
  "      <PARMENV 0:0 -100 100 0 \"Filter / DJ Filter\"",
  "        ACT 1 -1",
  "        VIS 1 1 1",
  "        PT 0 0 0",
  "        PT 4 -60 0",
  "      >",
  "      WAK 0 0",
  "    >",
  ...ind(4, item(G(21), { at: 0, len: 2, name: "keys.mid", src: ["<SOURCE MIDI", "  HASDATA 1 960 QN", "  E 0 90 3c 60", "  E 960 80 3c 00", "  E 960 b0 7b 00", "  GUID " + G(8001), ">"] })),
  "  >",
  ">"
].join("\r\n") + "\r\n";
const O = { base: "/internal/Drive/PC/Songs/Test", fxMeta: meta, name: "Test", guid: (() => { let n = 7000; return () => G(++n); })() };

function open(text) {
  const pk = R.toPackage(text, O);
  const p = SP.parse(pk.content, { newId: (k) => C.newId(k, Math.random), now: 1 });
  const L = R.linkOf(text, O, p.ids);
  return { p, link: L.link, missing: L.missing, cur: { project: p.project, tracks: p.tracks, clips: p.clips, sources: p.sources } };
}
const clone = (x) => JSON.parse(JSON.stringify(x));
const diffLines = (a, b) => { const x = a.split("\r\n"), y = b.split("\r\n"), out = []; for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) out.push([i, x[i], y[i]]); return out; };

test("RT1: the link names every track, item and effect by REAPER's GUID", () => {
  const o = open(RPP);
  assert.equal(o.missing, 0);
  assert.deepEqual(Object.keys(o.link.t).sort(), [G(1), G(2)]);
  assert.deepEqual(Object.keys(o.link.c).sort(), [G(11), G(12), G(21)]);
  assert.deepEqual(Object.keys(o.link.f).sort(), [G(101), G(102)]);
  const nl = C.normRppLink(Object.assign({ path: O.base + "/Test.rpp", h: R.hash(RPP) }, o.link));
  assert.deepEqual(nl.t, o.link.t, "the project keeps it through core.js");
  assert.equal(C.normRppLink({ path: "/internal/Studio/x.rpp", h: "zz", t: {} }), null);
  const pr = C.normProject(Object.assign({}, o.p.project, { m: 1, rpp: nl }));
  assert.equal(pr.rpp.h, R.hash(RPP));
});

test("RT1: a save with no change gives the same bytes", () => {
  const o = open(RPP), r = R.patch(RPP, o.cur, o.link, O);
  assert.equal(r.changed, 0);
  assert.equal(r.text, RPP);
  assert.deepEqual(r.report, []);
});

test("RT1: each change touches its own lines, and reads back", () => {
  const o = open(RPP), c = clone(o.cur);
  const drums = c.tracks.find((t) => t.name === "Drums"), keys = c.tracks.find((t) => t.name === "Keys");
  drums.name = "Drums 2"; drums.vol = -6; drums.solo = true;
  const k1 = c.clips.filter((x) => x.t === drums.id).sort((a, b) => a.at - b.at);
  k1[0].at = 1.25; k1[0].fi = 0.1;
  const glue = drums.fx[0]; glue.s["1"] = -12;
  const lane = keys.auto[0]; lane.p = [[0, 0], [2, -30], [4, -60]];
  c.project.bpm = 100;
  const r = R.patch(RPP, c, o.link, O);
  const d = diffLines(RPP, r.text).map((x) => x[2] && x[2].trim());
  assert.ok(d.includes("NAME \"Drums 2\""));
  assert.ok(d.includes("VOLPAN 0.50118723362727 0 -1 -1 1"));
  assert.ok(d.includes("MUTESOLO 0 2 0"));
  assert.ok(d.includes("POSITION 1.25"));
  assert.ok(d.includes("TEMPO 100 4 4 0"));
  const back = open(r.text).p, bd = back.tracks.find((t) => t.name === "Drums 2");
  assert.equal(bd.vol, -6);
  assert.equal(bd.solo, true);
  assert.equal(bd.fx[0].s["1"], -12, "the NULL JSFX setting went into the DPF state");
  const bc = back.clips.filter((x) => x.t === bd.id).sort((a, b) => a.at - b.at)[0];
  assert.equal(bc.at, 1.25); assert.equal(bc.fi, 0.1);
  assert.deepEqual(back.tracks.find((t) => t.name === "Keys").auto[0].p, [[0, 0], [2, -30], [4, -60]]);
  assert.equal(back.project.bpm, 100);
  assert.equal(r.text.split("\r\n").filter((l) => l === "").length, 1, "line endings kept (the last line only)");
});

test("RT1: removed and added clips, tracks and effects; MIDI notes", () => {
  const o = open(RPP), c = clone(o.cur);
  const drums = c.tracks.find((t) => t.name === "Drums"), keys = c.tracks.find((t) => t.name === "Keys");
  const k = c.clips.filter((x) => x.t === drums.id).sort((a, b) => a.at - b.at);
  c.clips = c.clips.filter((x) => x !== k[1]);                                   // a clip deleted
  c.clips.push(Object.assign(clone(k[0]), { id: C.newId("c", Math.random), at: 3 }));   // a split piece / a copy
  keys.fx = [];                                                                 // the effect and its lane removed
  keys.auto = [];
  const mid = c.clips.find((x) => x.t === keys.id);
  mid.n = [[60, 0, 0.5, 96], [64, 0.5, 0.5, 90]];                               // notes edited
  const nt = { id: C.newId("t", Math.random), m: 1, p: c.project.id, name: "Vox", color: drums.color, vol: 0, pan: 0, mute: false, solo: false, ord: 9, fx: [] };
  c.tracks.push(nt);
  c.clips.push({ id: C.newId("c", Math.random), m: 1, p: c.project.id, t: nt.id, at: 0, off: 0, len: 1, gain: 0, fi: 0, fo: 0, name: "hum", n: [[67, 0, 1, 80]] });
  const r = R.patch(RPP, c, o.link, O);
  assert.deepEqual(r.report, []);
  assert.ok(!r.text.includes("IGUID " + G(12)), "the deleted item is gone");
  assert.ok(!r.text.includes("dj_filter") && !r.text.includes("PARMENV"), "the removed effect and its lane are gone");
  assert.ok(r.text.includes("NAME Vox"));
  assert.ok(Object.values(r.link.t).includes(nt.id), "the new track joins the link");
  const back = open(r.text).p;
  assert.equal(back.tracks.length, 3);
  const bk = back.tracks.find((t) => t.name === "Keys"), bm = back.clips.find((x) => x.t === bk.id);
  assert.deepEqual(bm.n.map((x) => [x[0], x[1], x[2], x[3]]), [[60, 0, 0.5, 96], [64, 0.5, 0.5, 90]]);
  const bd = back.tracks.find((t) => t.name === "Drums");
  assert.deepEqual(back.clips.filter((x) => x.t === bd.id).map((x) => x.at).sort(), [1, 3]);
  const bv = back.tracks.find((t) => t.name === "Vox");
  assert.deepEqual(back.clips.find((x) => x.t === bv.id).n.map((x) => x[0]), [67]);
  // and the written file saves again with no change as itself
  const o2 = open(r.text), r2 = R.patch(r.text, o2.cur, o2.link, O);
  assert.equal(r2.changed, 0);
});

test("RT1: what cannot be written yet is reported, nothing else is touched", () => {
  const o = open(RPP), c = clone(o.cur);
  const drums = c.tracks.find((t) => t.name === "Drums");
  drums.snd = [{ to: c.tracks.find((t) => t.name === "Keys").id, vol: 0, pan: 0 }];
  c.tracks.forEach((t) => { t.ord = t.name === "Keys" ? 0 : 1; });
  drums.fx.push({ u: C.newId("f", Math.random), id: "dj_filter", on: true, s: {} });
  const r = R.patch(RPP, c, o.link, O);
  assert.deepEqual(r.report.map((x) => x.k).sort(), ["rt.newfx", "rt.order", "rt.send"]);
  assert.equal(r.changed, 0);
  assert.equal(r.text, RPP);
});

const KITH = "/mnt/user-data/uploads/Γκρίνια και κακό/Kithares3.rpp";
test("RT1: Kithares3.rpp saves back unchanged, and a mute changes one line (when this machine has it)", { skip: !fs.existsSync(KITH) && "Kithares3.rpp is not on this machine" }, () => {
  const t = fs.readFileSync(KITH, "utf8"), o = open(t);
  assert.equal(o.missing, 0);
  const r = R.patch(t, o.cur, o.link, O);
  assert.equal(r.changed, 0);
  assert.equal(r.text, t);
  const c = clone(o.cur);
  c.tracks.find((x) => x.name === "Kick").mute = true;
  const r2 = R.patch(t, c, o.link, O);
  assert.equal(diffLines(t, r2.text).length, 1);
});
