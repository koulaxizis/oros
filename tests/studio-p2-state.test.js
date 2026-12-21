// orOS Studio P2 (STUDIO-NULL-PARITY, NULL JSFX nulljsfx-20261211-parity-p2,
// NULL Bible B27): what an effect with @serialize learns from the audio
// (Noise Reduction's noise profile) reaches the page as "state" and is kept
// with the song (fx.js stateFromAudio → item .st), so it survives a reload
// and travels to REAPER. Automation never makes a report.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

function proc(id, uid) {
  let Proc = null;
  const posted = [];
  globalThis.sampleRate = 48000;
  globalThis.currentTime = 0;
  globalThis.AudioWorkletProcessor = class { constructor() { this.port = { postMessage: (m) => posted.push(m) }; } };
  globalThis.registerProcessor = (name, cls) => { Proc = cls; };
  require(path.join(ROOT, "studio/nullfx/runtime/eel-rt.js"));
  require(path.join(ROOT, "studio/nullfx/runtime/null-fx.js"));
  require(path.join(ROOT, "studio/nullfx/fx/" + id + ".js"));
  delete require.cache[require.resolve(path.join(ROOT, "studio/fxchain.worklet.js"))];
  require(path.join(ROOT, "studio/fxchain.worklet.js"));
  const p = new Proc({ processorOptions: { chain: [{ uid, id, sliders: {} }] } });
  let seed = 7;
  const noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 0.2; };
  const run = (n, params) => {
    for (let b = 0; b < n; b++) {
      const l = new Float32Array(128), r = new Float32Array(128);
      for (let i = 0; i < 128; i++) { l[i] = noise(); r[i] = noise(); }
      p.process([[l, r]], [[new Float32Array(128), new Float32Array(128)]], params || {});
    }
  };
  const done = () => { delete globalThis.registerProcessor; delete globalThis.AudioWorkletProcessor; delete globalThis.sampleRate; delete globalThis.currentTime; };
  return { p, posted, run, done };
}

test("P2: Noise Reduction's learnt profile is reported after Learn, once, and restores in a new chain", () => {
  const { p, posted, run, done } = proc("noise_reduction", "fnr000001");
  const states = () => posted.filter((m) => m.type === "state");
  run(40);
  assert.equal(states().length, 0, "nothing moved: no state");
  p.onMessage({ type: "slider", uid: "fnr000001", i: 1, v: 1 });       // Learn on
  run(Math.ceil(48000 / 128));                                        // a second of noise
  p.onMessage({ type: "slider", uid: "fnr000001", i: 1, v: 0 });       // Learn off
  run(40);
  const s = states();
  assert.ok(s.length >= 1, "the state is reported");
  const last = s[s.length - 1];
  assert.equal(last.uid, "fnr000001");
  assert.ok(Array.isArray(last.data) && last.data.length > 0, "the profile as numbers");
  const n = states().length;
  run(200);
  assert.equal(states().length, n, "no report while nothing moves");
  // automation does not ask for the state
  p.onMessage({ type: "auto", map: [{ k: 0, uid: "fnr000001", i: 2, inc: 0, min: 0, max: 100 }] });
  run(80, { a0: new Float32Array([40]) });
  assert.equal(states().length, n, "automation makes no state report");
  // asked for (before a save)
  p.onMessage({ type: "getstate", uid: "fnr000001", req: 5 });
  const asked = states().slice(-1)[0];
  assert.equal(asked.req, 5);
  assert.deepEqual(asked.data, last.data);
  // a new chain given the state has the same state
  const q = proc("noise_reduction", "fnr000002");
  q.p.onMessage({ type: "state", uid: "fnr000002", data: last.data });
  q.p.onMessage({ type: "getstate", uid: "fnr000002", req: 1 });
  assert.deepEqual(q.posted.filter((m) => m.type === "state")[0].data, last.data);
  q.done();
  done();
});

test("P2: an effect without @serialize never reports state", () => {
  const { p, posted, run, done } = proc("assisted_eq", "fae000001");
  p.onMessage({ type: "slider", uid: "fae000001", i: 1, v: 1 });
  run(Math.ceil(48000 / 128));
  p.onMessage({ type: "slider", uid: "fae000001", i: 1, v: 0 });
  p.onMessage({ type: "getstate", uid: "fae000001", req: 1 });
  run(40);
  assert.equal(posted.filter((m) => m.type === "state").length, 0);
  done();
});

test("P2: the page keeps a real change of the state with the song, as one undo step", () => {
  const fx = read("studio/fx.js"), w = read("studio/fxchain.worklet.js");
  assert.match(w, /"studio-fx-chain" \(v1\.[567]\.0\)/);
  assert.match(fx, /m\.type === "state"\) \{ if \(ch\.onstate\) ch\.onstate\(m\); \}/);
  assert.match(fx, /if \(!offline\) ch\.onstate = function \(m\) \{ stateFromAudio\(key, m\.uid, m\.data, ch\); \};/);
  assert.match(fx, /if \(!FX \|\| !FX\.serialize \|\| !data \|\| !data\.length\) return;/);
  assert.match(fx, /if \(x\.st && JSON\.stringify\(x\.st\) === JSON\.stringify\(st\)\) return;/);
  assert.match(fx, /function stateFromAudio[\s\S]*?host\.burst\("fxst" \+ u, \{ live: true \}\)/);
});

// ---- Save to REAPER (rpp.js 1.8.0) ----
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
// a Noise Reduction REAPER saved with a learnt profile: the state section first (STATE_FORMATS §3)
const NR_BYTES = Buffer.from("__dpf_state_begin__\0noisefile\0\0noiseprofile\0AAAA-learnt-in-REAPER\0__dpf_state_end__\0__dpf_parameters_begin__\0" +
  [["learn", 0], ["auto", 0], ["reduction", 18], ["threshold", 3], ["smoothing", 50], ["attack", 10], ["release", 150], ["listen", 0], ["mix", 100], ["use_noise_file", 0]].map(([k, v]) => k + "\0" + v + "\0").join("") +
  "__dpf_parameters_end__\0\xfe\0", "latin1").toString("base64");
const RPP = [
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
  "      BYPASS 0 0 0",
  "      <CLAP \"CLAP: Noise Reduction (NULL JSFX)\" tech.nulljsfx.noise_reduction \"\"",
  "        CFG 4 0 0 \"\"",
  "        <STATE",
  ...NR_BYTES.match(/.{1,128}/g).map((l) => "          " + l),
  "        >",
  "      >",
  "      FLOATPOS 0 0 0 0",
  "      FXID " + G(101),
  "      WAK 0 0",
  "    >",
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

test("P2: a profile learnt in Studio is named as kept in Studio; REAPER's learnt state and a new value both survive", () => {
  const o = open(RPP), c = JSON.parse(JSON.stringify(o.cur)), v = c.tracks.find((x) => x.name === "Voice");
  assert.equal(v.fx[0].id, "noise_reduction");
  v.fx[0].st = [1312, 1, 48000, 4800, 0.5, 0.25];
  v.fx[0].s["3"] = 24;                                    // Reduction
  const r = R.patch(RPP, c, o.link, O);
  assert.deepEqual(r.report.map((x) => [x.k, x.x]), [["rt.learnt", "Voice: noise_reduction"]]);
  const b64 = /<STATE\r\n([\s\S]*?)\r\n\s*>/.exec(r.text)[1].replace(/\s+/g, "");
  const bytes = Buffer.from(b64, "base64").toString("latin1");
  assert.ok(bytes.startsWith("__dpf_state_begin__\0noisefile\0\0noiseprofile\0AAAA-learnt-in-REAPER\0__dpf_state_end__\0"), "REAPER's profile untouched");
  assert.ok(bytes.includes("reduction\x0024\0"), "the new Reduction written");
  // nothing learnt in Studio: no report
  const c2 = JSON.parse(JSON.stringify(o.cur));
  c2.tracks[0].fx[0].s["3"] = 20;
  assert.deepEqual(R.patch(RPP, c2, o.link, O).report, []);
});

test("P2: a new Noise Reduction with a profile learnt in Studio is written and the profile named", () => {
  const o = open(RPP), c = JSON.parse(JSON.stringify(o.cur)), v = c.tracks[0];
  v.fx.push({ u: C.newId("f", Math.random), id: "noise_reduction", on: true, s: {}, st: [1312, 1, 48000, 10, 0.1] });
  const r = R.patch(RPP, c, o.link, O);
  assert.deepEqual(r.report.map((x) => x.k), ["rt.learnt"]);
  assert.equal((r.text.match(/tech\.nulljsfx\.noise_reduction/g) || []).length, 2);
});

test("P2: the report has words in EN, EL and DE", () => {
  const js = read("studio/studio.js"), de = read("i18n/de/studio.js");
  assert.equal((js.match(/"rt\.r\.learnt":/g) || []).length, 2);
  assert.ok(de.includes('"rt.r.learnt":'));
});
