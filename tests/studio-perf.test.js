// STUDIO-DAW PERF-1 + FRZ-1 (inbox chat-20261207-6, Chris 2026-12-07:
// «Μετρητής απόδοσης», «Freeze αλυσίδων NULL», frozen audio = synced FLAC).
// The chain processor times its blocks only while the meter asks; a frozen
// track's model, what its signature follows, what cannot be frozen; the
// wiring in fx.js / studio.js, strings in EN/EL/DE and the help.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const C = require("../studio/core.js");

function proc() {
  let Proc = null;
  const posted = [];
  globalThis.sampleRate = 48000;
  globalThis.currentTime = 0;
  globalThis.AudioWorkletProcessor = class { constructor() { this.port = { postMessage: (m) => posted.push(m) }; } };
  globalThis.registerProcessor = (name, cls) => { Proc = cls; };
  require(path.join(ROOT, "studio/nullfx/runtime/eel-rt.js"));
  require(path.join(ROOT, "studio/nullfx/runtime/null-fx.js"));
  require(path.join(ROOT, "studio/nullfx/fx/channel_utility.js"));
  delete require.cache[require.resolve(path.join(ROOT, "studio/fxchain.worklet.js"))];
  require(path.join(ROOT, "studio/fxchain.worklet.js"));
  return { Proc, posted };
}
function done() { delete globalThis.registerProcessor; delete globalThis.AudioWorkletProcessor; delete globalThis.sampleRate; delete globalThis.currentTime; }
const blk = (v) => [new Float32Array(128).fill(v), new Float32Array(128).fill(v)];

test("PERF-1: the chain times its blocks only while the meter is open, a summary 4 times a second", () => {
  const { Proc, posted } = proc();
  const p = new Proc({ processorOptions: { chain: [{ uid: "fa", id: "channel_utility", sliders: { 2: 0, 6: 0 }, key: 0 }] } });
  const run = (n) => { for (let i = 0; i < n; i++) p.process([blk(0.5)], [blk(0)], {}); };
  run(200);
  assert.equal(posted.filter((m) => m.type === "perf").length, 0, "closed: nothing is posted");
  p.onMessage({ type: "perf", on: true });
  run(94);                                        // 94 × 128 = 12032 frames ≥ 48000 / 4
  const pf = posted.filter((m) => m.type === "perf");
  assert.equal(pf.length, 1);
  assert.equal(pf[0].n, 94);
  assert.ok(Math.abs(pf[0].budget - 128000 / 48000) < 1e-9);
  assert.ok(pf[0].sum >= 0 && pf[0].max >= 0 && pf[0].over >= 0 && pf[0].over <= 94);
  const out = blk(0); p.process([blk(0.5)], [out], {});
  assert.ok(Math.abs(out[0][127] - 0.5) < 1e-5, "the sound is the same while timed");
  p.onMessage({ type: "perf", on: false });
  run(200);
  assert.equal(posted.filter((m) => m.type === "perf").length, 1, "closed again: quiet");
  done();
});

test("PERF-1: no allocation on the timed path; fx.js turns every live chain on and off", () => {
  const w = read("studio/fxchain.worklet.js"), fx = read("studio/fx.js");
  assert.match(w, /"studio-fx-chain" \(v1\.[4-9]\.0\)/);
  const hot = w.slice(w.indexOf("P.process = function"), w.indexOf("P.run = function"));
  assert.ok(!/new |\[\]|\{ n: 0/.test(hot.replace(/this\.post\(\{[^}]*\}\);/, "")), "only the posted summary makes an object");
  assert.match(w, /case "perf": this\.pf = m\.on \? \{ n: 0, sum: 0, max: 0, over: 0 \} : null; break;/);
  assert.match(fx, /if \(!offline\) \{ live\[key\] = rec; perfWire\(key, rec\); \}/);
  assert.match(fx, /else if \(m\.type === "perf"\) \{ if \(ch\.onperf\) ch\.onperf\(m\); \}/);
  assert.match(fx, /isOpen: function \(\) \{ return !!openKey; \}, perf: perf,/);
});

test("FRZ-1: the frozen track in the model, kept by older readers, never in templates", () => {
  const tr = { id: "tvox00001", m: 1, p: "pr1test01", name: "Vox", color: "#3584e4", vol: 0, pan: 0, mute: false, solo: false, ord: 0, fx: [] };
  const fz = { path: "/internal/Studio/frozen/pr1test01/tvox00001-1.flac", a: 0, b: 12.5, sig: "0a1b2c3d", at: 1 };
  assert.deepEqual(C.normTrack(Object.assign({}, tr, { fz })).fz, fz);
  ["/internal/Music/x.flac", "/internal/Studio/frozen/x.wav", "/internal/Studio/../x.flac"].forEach((p) =>
    assert.equal(C.normTrack(Object.assign({}, tr, { fz: Object.assign({}, fz, { path: p }) })).fz, undefined, p));
  assert.equal(C.normTrack(Object.assign({}, tr, { fz: Object.assign({}, fz, { sig: "XYZ" }) })).fz, undefined);
  assert.equal(C.normTrack(Object.assign({}, tr, { fz: Object.assign({}, fz, { b: 0 }) })).fz, undefined);
  assert.match(read("studio/core.js"), /delete o\.p; delete o\.m; delete o\.auto; delete o\.br; delete o\.lv; delete o\.solo; delete o\.fz;/);
});

test("FRZ-1: the signature follows the chain, its automation, the clips and the tempo, not the fader", () => {
  const fx = [{ u: "fa0000001", id: "limiter", on: true, s: { 1: -3 } }];
  const tr = { id: "tvox00001", fx, vol: 0, pan: 0 }, clips = [{ id: "ca0000001", t: "tvox00001", s: "sa0000001", at: 0, len: 4, m: 5 }];
  const base = C.freezeSig(tr, clips, { bpm: 120 });
  assert.match(base, /^[0-9a-f]{8}$/);
  assert.equal(C.freezeSig(Object.assign({}, tr, { vol: -6, pan: 30 }), clips, { bpm: 120 }), base, "fader and pan stay live");
  assert.equal(C.freezeSig(tr, [Object.assign({}, clips[0], { m: 9 })], { bpm: 120 }), base, "an edit stamp alone changes nothing");
  assert.notEqual(C.freezeSig(Object.assign({}, tr, { fx: [Object.assign({}, fx[0], { s: { 1: -6 } })] }), clips, { bpm: 120 }), base);
  assert.notEqual(C.freezeSig(tr, [Object.assign({}, clips[0], { at: 1 })], { bpm: 120 }), base);
  assert.notEqual(C.freezeSig(tr, clips, { bpm: 90 }), base);
  assert.notEqual(C.freezeSig(Object.assign({}, tr, { auto: [{ k: "fx.fa0000001.1", p: [[0, 1]] }] }), clips, { bpm: 120 }), base, "the effects' automation");
  assert.equal(C.freezeSig(Object.assign({}, tr, { auto: [{ k: "vol", p: [[0, 1]] }] }), clips, { bpm: 120 }), base, "the fader's automation stays live");
});

test("FRZ-1: what cannot be frozen, and why", () => {
  const on = [{ u: "fa0000001", id: "limiter", on: true, s: {} }], cl = [{ id: "ca0000001", t: "t1", at: 0, len: 1 }];
  const T = (id, x) => Object.assign({ id, fx: on }, x || {});
  assert.equal(C.freezeBlock([T("t1")], T("t1"), cl), "");
  assert.equal(C.freezeBlock([], null, cl), "none");
  assert.equal(C.freezeBlock([T("t1", { bus: 1 })], T("t1", { bus: 1 }), cl), "folder");
  assert.equal(C.freezeBlock([T("t1", { fx: [] })], T("t1", { fx: [] }), cl), "nofx");
  assert.equal(C.freezeBlock([T("t1", { fx: [{ u: "fa0000001", id: "limiter", on: false, s: {} }] })], T("t1", { fx: [{ u: "fa0000001", id: "limiter", on: false, s: {} }] }), cl), "nofx");
  assert.equal(C.freezeBlock([T("t1")], T("t1", { fx: [{ u: "fa0000001", id: "bridge", on: true, s: {}, br: { p: "vst3:ABCDEF0123", n: "X" } }] }), cl), "bridge");
  assert.equal(C.freezeBlock([T("t1")], T("t1", { fx: [{ u: "fa0000001", id: "ducker", on: true, s: {}, sc: "t2" }] }), cl), "keyed");
  assert.equal(C.freezeBlock([T("t1"), T("t2", { fx: [{ u: "fb0000001", id: "ducker", on: true, s: {}, sc: "t1" }] })], T("t1"), cl), "keys");
  assert.equal(C.freezeBlock([T("t1")], T("t1"), []), "empty");
  assert.equal(C.freezeBlock([T("t1")], T("t1"), [Object.assign({}, cl[0], { mu: 1 })]), "empty");
});

test("FRZ-1 wiring: a frozen track plays its file instead of its chain, live and in an export, at the export rate", () => {
  const st = read("studio/studio.js");
  assert.match(st, /if \(offline \? fzBuf\(tr\) : liveFz\(tr\)\) return \[\];/);              // LITE-1: live also a prepared track
  assert.match(st, /var b = fzBuf\(tr\); return b \? \{ buf: b, fz: tr\.fz \} : null;/);
  assert.match(st, /if \(n\.fz && n\.fzr\) schedFrozen\(a, n, n\.fz, n\.fzr, ps\.from, ps\.to, ps\.start \+ n\.shift, p\.sources\);/);
  assert.match(st, /if \(n\.fz && n\.fzr\) schedFrozen\(oc, n, n\.fz, n\.fzr, r\.a, r\.b, n\.shift, null\);/);
  assert.match(st, /lat\[tr\.id\] = fzOf\(tr\) \? 0 :/);
  assert.match(st, /var sr = prefs\.rate \|\| 48000, pid = proj\.id, sig = fzSig\(tr\)/);
  assert.match(st, /var FZ_DIR = "\/internal\/Studio\/frozen"/);
  assert.match(st, /new F\.Encoder\(chans, sr, 24,/);
  assert.match(st, /return b && b !== "err" && tr\.fz\.sig === fzSig\(tr\) \? b : null;/, "a changed chain plays live again");
  const html = read("studio/index.html");
  ["pf-btn", "pf-dlg", "pf-load", "pf-bar", "pf-worst", "pf-drops", "pf-lat", "pf-mem", "pf-rows", "pf-reset", "pf-close", "pf-idle"].forEach((id) => assert.ok(html.includes('id="' + id + '"'), id));
  assert.match(st, /\{ id: "freeze", g: "tk", k: \[\], when: hasTrack,/);
  assert.match(st, /\{ id: "perf", g: "vw", k: \[\], run: function \(\) \{ openPerf\(\); \} \},/);
});

test("PERF-1 + FRZ-1: strings in EN, EL and DE, help in all three", () => {
  const st = read("studio/studio.js"), de = read("i18n/de/studio.js");
  const keys = ["fz.freeze", "fz.unfreeze", "fz.again", "fz.busy", "fz.done", "fz.undone", "fz.fail", "fz.changed", "fz.noDisk", "fz.stale", "fz.badge",
    "fz.no.none", "fz.no.folder", "fz.no.bridge", "fz.no.nofx", "fz.no.keyed", "fz.no.keys", "fz.no.empty", "ac.freeze", "ac.perf",
    "pf.btn", "pf.title", "pf.hint", "pf.load", "pf.worst", "pf.drops", "pf.lat", "pf.mem", "pf.audio", "pf.heap", "pf.reset", "pf.track", "pf.share", "pf.est", "pf.idle", "pf.ms", "pf.noStats"];
  keys.forEach((k) => {
    assert.equal(st.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  });
  assert.match(read("studio/help.en.txt"), /## Performance meter and Freeze/);
  assert.match(read("studio/help.el.txt"), /## Μετρητής απόδοσης και Πάγωμα/);
  assert.match(read("i18n/de/help/studio.txt"), /## Leistungsanzeige und Einfrieren/);
});

test("PERF-V (Chris's PC test 2026-12-14): a frozen track's chains are dropped, not left running unheard", () => {
  const s = read("studio/studio.js");
  const at = s.indexOf("FX.prune(");
  const near = s.slice(at - 400, at + 400);
  assert.match(near, /tracks\(\)\.forEach\(function \(tr\) \{ if \(liveFz\(tr\)\) fzIds\[tr\.id\] = 1; \}\);/);
  assert.match(near, /tracks\(\)\.filter\(function \(tr\) \{ return !fzIds\[tr\.id\]; \}\)/, "the track's own chain");
  assert.match(near, /c\.fx && c\.fx\.length && !fzIds\[c\.t\]/, "its clips' take effects");
});
