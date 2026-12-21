// orOS Studio P2 part 2 (STUDIO-NULL-PARITY, NULL JSFX nulljsfx-20261215-nullstate,
// rpp.js 1.11.0): what an effect learnt (@serialize: a noise profile, a pattern)
// travels both ways between Studio and REAPER. A JSFX keeps it in <JS_SER>
// (float32 LE, seen in REAPER 7.86, C30 forms); a CLAP keeps it as DPF state
// keys, which NULL JSFX's NULLState (null-jsfx 4.4 web/runtime/null-state.js)
// converts. Where nothing can carry it (VST3, no NULLState) the report says so.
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
// a stand-in for NULLState: the profile as text (the real one is checked below when present)
const NS = {
  toDpf: (id, a) => (id === "noise_reduction" && a && a.length >= 3 ? { noiseprofile: "P:" + a.join(",") } : null),
  fromDpf: (id, kv) => (id === "noise_reduction" && kv && /^P:/.test(kv.noiseprofile || "") ? kv.noiseprofile.slice(2).split(",").map(Number) : null)
};
const PARAMS_NR = [["learn", 0], ["auto", 0], ["reduction", 18], ["threshold", 3], ["smoothing", 50], ["attack", 10], ["release", 150], ["listen", 0], ["mix", 100], ["use_noise_file", 0]]
  .map(([k, v]) => k + "\0" + v + "\0").join("");
const stateB64 = (section) => Buffer.from((section || "") + "__dpf_parameters_begin__\0" + PARAMS_NR + "__dpf_parameters_end__\0\xfe\0", "latin1").toString("base64");
const SECTION = "__dpf_state_begin__\0noisefile\0C:/noise.wav\0noiseprofile\0P:1312,1,2\0__dpf_state_end__\0";
function rpp(fx) {
  return [
    "<REAPER_PROJECT 0.1 \"7.86/win64\" 1765100000",
    "  TEMPO 120 4 4 0",
    "  MASTER_VOLUME 1 0 -1 -1 1",
    "  <TRACK " + G(1),
    "    NAME Voice",
    "    VOLPAN 1 0 -1 -1 1",
    "    MUTESOLO 0 0 0",
    "    ISBUS 0 0",
    "    TRACKID " + G(1),
    "    <FXCHAIN",
    "      SHOW 0",
    "      LASTSEL 0",
    "      DOCKED 0",
    ...fx,
    "    >",
    "  >",
    ">"
  ].join("\r\n") + "\r\n";
}
const clapFx = (b64) => [
  "      BYPASS 0 0 0",
  "      <CLAP \"CLAP: Noise Reduction (NULL JSFX)\" tech.nulljsfx.noise_reduction \"\"",
  "        CFG 4 0 0 \"\"",
  "        <STATE",
  ...b64.match(/.{1,128}/g).map((l) => "          " + l),
  "        >",
  "      >",
  "      FLOATPOS 0 0 0 0",
  "      FXID " + G(101),
  "      WAK 0 0"
];
const f32 = (arr) => { const b = Buffer.alloc(arr.length * 4); arr.forEach((v, i) => b.writeFloatLE(v, i * 4)); return b.toString("base64"); };
const jsRow = "0 0 18 3 50 10 150 0 100 0 " + Array(54).fill("-").join(" ");
const jsFx = (ser) => [
  "      BYPASS 0 0 0",
  "      <JS null_jsfx/noise_reduction.jsfx \"\"",
  "        " + jsRow,
  "      >",
  ...(ser ? ["      <JS_SER", "        " + ser, "      >"] : []),
  "      FLOATPOS 0 0 0 0",
  "      FXID " + G(101),
  "      WAK 0 0"
];
const O = (more) => Object.assign({ base: "/internal/Drive/PC/Songs/Test", fxMeta: meta, name: "Test", guid: (() => { let n = 7000; return () => G(++n); })() }, more);
function open(text, o) {
  const pk = R.toPackage(text, o);
  const p = SP.parse(pk.content, { newId: (k) => C.newId(k, Math.random), now: 1 });
  const L = R.linkOf(text, o, p.ids);
  return { p, link: L.link, cur: { project: p.project, tracks: p.tracks, clips: p.clips, sources: p.sources } };
}
const dpfText = (text) => Buffer.from(/<STATE\r\n([\s\S]*?)\r\n\s*>/.exec(text)[1].replace(/\s+/g, ""), "base64").toString("latin1");

test("P2.2: the DPF state section reads and writes, keys kept, a section added before the parameters", () => {
  assert.deepEqual(R.dpfState(stateB64(SECTION)), { noisefile: "C:/noise.wav", noiseprofile: "P:1312,1,2" });
  assert.equal(R.dpfState(stateB64("")), null);
  const w = Buffer.from(R.dpfStateWrite(stateB64(SECTION), { noiseprofile: "X", extra: "ü" }), "base64").toString("latin1");
  assert.ok(w.startsWith("__dpf_state_begin__\0noisefile\0C:/noise.wav\0noiseprofile\0X\0extra\0\xc3\xbc\0__dpf_state_end__\0__dpf_parameters_begin__\0"));
  assert.ok(w.endsWith("__dpf_parameters_end__\0\xfe\0"), "the closing bytes stay");
  const a = Buffer.from(R.dpfStateWrite(stateB64(""), { noiseprofile: "Y" }), "base64").toString("latin1");
  assert.ok(a.startsWith("__dpf_state_begin__\0noiseprofile\0Y\0__dpf_state_end__\0__dpf_parameters_begin__\0learn\0"));
  assert.equal(R.dpfStateWrite(Buffer.from("junk").toString("base64"), { a: "b" }), null, "no parameters: not a DPF state");
  assert.equal(R.dpfState(R.dpfStateWrite(stateB64(SECTION), {})).noiseprofile, "P:1312,1,2");
});

test("P2.2: a CLAP's learnt state opens in Studio and a new one is written into its state; Noise File kept", () => {
  const text = rpp(clapFx(stateB64(SECTION))), o = O({ nullState: NS }), x = open(text, o);
  assert.deepEqual(x.cur.tracks[0].fx[0].st, [1312, 1, 2], "REAPER's profile in Studio");
  // unchanged: nothing written, the text as it was
  const same = R.patch(text, JSON.parse(JSON.stringify(x.cur)), x.link, o);
  assert.deepEqual(same.report, []);
  assert.equal(same.text, text);
  // learnt again in Studio
  const c = JSON.parse(JSON.stringify(x.cur));
  c.tracks[0].fx[0].st = [1312, 1, 2, 48000, 0.000000123];
  c.tracks[0].fx[0].s["3"] = 24;
  const r = R.patch(text, c, x.link, o);
  assert.deepEqual(r.report, [], "nothing left to report");
  const t = dpfText(r.text);
  assert.ok(t.startsWith("__dpf_state_begin__\0noisefile\0C:/noise.wav\0noiseprofile\0P:1312,1,2,48000,1.23e-7\0__dpf_state_end__\0"), t.slice(0, 120));
  assert.ok(t.includes("reduction\x0024\0"), "the parameter change too");
  const back = open(r.text, o);
  assert.deepEqual(back.cur.tracks[0].fx[0].st, [1312, 1, 2, 48000, 1.23e-7], "and back");
});

test("P2.2: without NULLState or with nothing to carry, the report names it and REAPER's state stays", () => {
  const text = rpp(clapFx(stateB64(SECTION))), x = open(text, O({ nullState: NS }));
  const c = JSON.parse(JSON.stringify(x.cur));
  c.tracks[0].fx[0].st = [1312, 1, 2, 44100];
  const r = R.patch(text, c, x.link, O());
  assert.deepEqual(r.report.map((q) => [q.k, q.x]), [["rt.learnt", "Voice: noise_reduction"]]);
  assert.ok(dpfText(r.text).includes("noiseprofile\0P:1312,1,2\0"), "REAPER's profile untouched");
  const c2 = JSON.parse(JSON.stringify(x.cur));
  c2.tracks[0].fx[0].st = [9];
  assert.deepEqual(R.patch(text, c2, x.link, O({ nullState: NS })).report.map((q) => q.k), ["rt.learnt"], "toDpf null");
});

test("P2.2: a JSFX's <JS_SER> opens, is rewritten, added and dropped; its GUID still links", () => {
  const ser = f32([1312, 1, 2, 48000, 0.25]), text = rpp(jsFx(ser)), o = O(), x = open(text, o);
  assert.deepEqual(x.cur.tracks[0].fx[0].st, [1312, 1, 2, 48000, 0.25]);
  const same = R.patch(text, JSON.parse(JSON.stringify(x.cur)), x.link, o);
  assert.deepEqual(same.report, []);
  assert.equal(same.text, text, "the link holds across <JS_SER> (FXID after it)");
  const c = JSON.parse(JSON.stringify(x.cur));
  c.tracks[0].fx[0].st = [1312, 1, 2, 44100, 0.5];
  const r = R.patch(text, c, x.link, o);
  assert.deepEqual(r.report, []);
  assert.ok(r.text.includes("<JS_SER\r\n        " + f32([1312, 1, 2, 44100, 0.5]) + "\r\n      >"));
  assert.equal((r.text.match(/<JS_SER/g) || []).length, 1);
  // learnt in Studio where REAPER had nothing: the block comes right after <JS>
  const plain = rpp(jsFx(null)), y = open(plain, o), c2 = JSON.parse(JSON.stringify(y.cur));
  assert.equal(y.cur.tracks[0].fx[0].st, undefined);
  c2.tracks[0].fx[0].st = [1312, 1, 0, 48000];
  const r2 = R.patch(plain, c2, y.link, o);
  assert.deepEqual(r2.report, []);
  assert.match(r2.text, /\r\n      >\r\n      <JS_SER\r\n        [A-Za-z0-9+\/=]+\r\n      >\r\n      FLOATPOS/);
  assert.deepEqual(open(r2.text, o).cur.tracks[0].fx[0].st, [1312, 1, 0, 48000]);
  // removed from the chain: the whole unit goes, <JS_SER> with it
  const c3 = JSON.parse(JSON.stringify(x.cur));
  c3.tracks[0].fx = [];
  const r3 = R.patch(text, c3, x.link, o);
  assert.ok(!/JS_SER|<JS |FXID/.test(r3.text), r3.text);
});

test("P2.2: new NULL effects carry what they learnt in Studio (JSFX and CLAP)", () => {
  const base = rpp([]), x = open(base, O({ nullState: NS }));
  const add = (form) => {
    const c = JSON.parse(JSON.stringify(x.cur));
    c.tracks[0].fx.push({ u: C.newId("f", Math.random), id: "noise_reduction", on: true, s: {}, st: [1312, 1, 2, 48000] });
    return R.patch(base, c, x.link, O({ nullState: NS, nullForm: form }));
  };
  const js = add("js");
  assert.deepEqual(js.report, []);
  assert.match(js.text, /<JS null_jsfx\/noise_reduction\.jsfx ""\r\n\s+[^\r]+\r\n\s+>\r\n\s+<JS_SER\r\n\s+[A-Za-z0-9+\/=]+\r\n\s+>/);
  assert.deepEqual(open(js.text, O()).cur.tracks[0].fx[0].st, [1312, 1, 2, 48000]);
  const cl = add("clap");
  assert.deepEqual(cl.report, []);
  assert.ok(dpfText(cl.text).startsWith("__dpf_state_begin__\0noiseprofile\0P:1312,1,2,48000\0__dpf_state_end__\0__dpf_parameters_begin__\0"));
  assert.deepEqual(open(cl.text, O({ nullState: NS })).cur.tracks[0].fx[0].st, [1312, 1, 2, 48000]);
  const c = JSON.parse(JSON.stringify(x.cur));
  c.tracks[0].fx.push({ u: C.newId("f", Math.random), id: "noise_reduction", on: true, s: {}, st: [1312, 1, 2] });
  assert.deepEqual(R.patch(base, c, x.link, O()).report.map((q) => q.k), ["rt.learnt"], "a CLAP without NULLState");
});

test("P2.2: Studio keeps a learnt state up to 8192 numbers with 9 significant digits", () => {
  const big = Array.from({ length: 4104 }, (_, i) => (i < 4 ? [1312, 1, 48000, 3][i] : 1e-9 * (i + 1)));
  const got = C.normFx([{ u: "faaaaaaa1", id: "room_tone", on: true, s: {}, st: big }])[0].st;
  assert.equal(got.length, 4104, "Room Tone's 4104 numbers kept");
  assert.equal(got[10], 1.1e-8, "a tiny profile value survives");
  assert.equal(C.normFx([{ u: "faaaaaaa1", id: "room_tone", on: true, s: {}, st: new Array(8193).fill(1) }])[0].st, undefined, "more than 8192: not kept");
  assert.match(read("studio/core.js"), /var MAX_FX_STATE = 8192;/);
  assert.match(read("studio/core.js"), /toPrecision\(9\)/);
});

test("P2.2: Studio loads NULLState lazily and hands it to rpp.js on open, link and save", () => {
  const js = read("studio/studio.js");
  assert.match(js, /sc\.src = "nullfx\/runtime\/null-state\.js\?v=" \+ VER;/);
  assert.match(js, /concat\(\[rppParamsLoad\(\), rppStateLoad\(\)\]\)/);
  assert.equal((js.match(/nullState: window\.NULLState \|\| null/g) || []).length, 3);
  assert.equal(R.VERSION, "1.13.0");
});

// the real conversion, once the NULL JSFX 4.4 bundle is in studio/nullfx
const NSFILE = path.join(ROOT, "studio/nullfx/runtime/null-state.js");
test("P2.2: with NULL JSFX's own NULLState, a Noise Reduction profile learnt in Studio reaches the CLAP and comes back", { skip: !fs.existsSync(NSFILE) && "null-state.js arrives with the NULL JSFX 4.4 sync" }, () => {
  const RNS = require(NSFILE);
  const prof = [1312, 1, 2, 48000, 96000, 0, 0];
  for (let k = 0; k < 1025; k++) prof.push(Math.fround(1e-7 * (k + 1)));
  const text = rpp(clapFx(stateB64(SECTION))), o = O({ nullState: RNS }), x = open(text, o);
  assert.equal(x.cur.tracks[0].fx[0].st, undefined, "the stand-in profile is not a real one");
  const c = JSON.parse(JSON.stringify(x.cur));
  c.tracks[0].fx[0].st = prof;
  const r = R.patch(text, c, x.link, o);
  assert.deepEqual(r.report, []);
  const kv = R.dpfState(/<STATE\r\n([\s\S]*?)\r\n\s*>/.exec(r.text)[1].replace(/\s+/g, ""));
  assert.equal(kv.noisefile, "C:/noise.wav", "the Noise File path stays");
  assert.deepEqual(kv, Object.assign({ noisefile: "C:/noise.wav" }, RNS.toDpf("noise_reduction", prof)));
  const back = open(r.text, o).cur.tracks[0].fx[0].st;
  assert.equal(back.length, prof.length);
  back.forEach((v, i) => assert.ok(Math.abs(v - prof[i]) <= Math.abs(prof[i]) * 1e-6, i + ": " + v + " vs " + prof[i]));
});
