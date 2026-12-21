// orOS Studio STUDIO-NULL-PARITY P4 (Chris 2026-12-21, card option A
// «Μετατροπή σε NULL Sample Keys»): in a song linked to REAPER a sample
// instrument is made into a NULL Sample Keys set (NULL JSFX's sfz2null.js,
// format 2) and the track plays it through NULL Sample Keys, as REAPER does.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const C = require(path.join(ROOT, "studio/core.js"));
const S = require(path.join(ROOT, "studio/nullfx/runtime/sfz2null.js"));

// the numbers of a map as file_var reads them (null-node.js parseNumbers)
function nums(text) {
  return Float64Array.from(String(text).split(/[\n,]/).map((p) => /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(p)).filter(Boolean).map((m) => parseFloat(m[0])));
}
function sine(n, f, rate) { const d = new Float64Array(n); for (let i = 0; i < n; i++) d[i] = 0.5 * Math.sin(2 * Math.PI * f * i / rate); return d; }

test("P4: keys paths in Studio and the audio a map names, found beside the map as the plugin finds it", () => {
  assert.equal(C.KEYS_DIR, "/internal/Studio/keys/");
  assert.equal(C.keysMapPath("upright-piano"), "/internal/Studio/keys/upright-piano.txt");
  assert.equal(C.keysMapPath("u-ab12cd34"), "/internal/Studio/keys/u-ab12cd34.txt");
  assert.equal(C.keysMapPath("../x"), null);
  assert.equal(C.keysAudioRel("u-ab12cd34"), "studio/audio/u-ab12cd34.wav");
  const set = S.build(S.parse("<region> sample=a.wav lokey=0 hikey=127 pitch_keycenter=69").regions,
    { "a.wav": { channels: 1, srate: 44100, data: sine(4410, 440, 44100) } }, { rate: 44100, audio: C.keysAudioRel("u-ab12cd34") });
  const rel = C.keysMapAudio(nums(set.text));
  assert.equal(rel, "studio/audio/u-ab12cd34.wav");
  assert.equal(C.keysAudioFor(C.keysMapPath("u-ab12cd34"), rel), "/internal/Studio/keys/audio/u-ab12cd34.wav");
  // a map that would leave the folder, an old format, or junk names nothing
  assert.equal(C.keysMapAudio([2, 44100, 2, 1, 1, 3, 46, 46, 47]), null);
  assert.equal(C.keysMapAudio([2, 44100, 2, 1, 1, 2, 47, 120]), null);
  assert.equal(C.keysMapAudio([1, 44100, 2, 1, 1]), null);
  assert.equal(C.keysMapAudio([2, 44100, 2, 1, 1, 2, 300, 1]), null);
  // the slot keeps the set's path (normFx: a path under /internal/Studio/)
  const fx = C.normFx([{ u: "fsk000001", id: "sample_keys", on: true, s: { "12": 1, "13": 1 }, f: { "13": C.keysMapPath("u-ab12cd34") } }]);
  assert.equal(fx[0].f["13"], "/internal/Studio/keys/u-ab12cd34.txt");
});

function proc(chain) {
  let Proc = null;
  globalThis.sampleRate = 48000;
  globalThis.currentTime = 0;
  globalThis.AudioWorkletProcessor = class { constructor() { this.port = { postMessage() {} }; } };
  globalThis.registerProcessor = (name, cls) => { Proc = cls; };
  require(path.join(ROOT, "studio/nullfx/runtime/eel-rt.js"));
  require(path.join(ROOT, "studio/nullfx/runtime/null-fx.js"));
  chain.forEach((it) => require(path.join(ROOT, "studio/nullfx/fx/" + it.id + ".js")));
  delete require.cache[require.resolve(path.join(ROOT, "studio/fxchain.worklet.js"))];
  require(path.join(ROOT, "studio/fxchain.worklet.js"));
  const p = new Proc({ processorOptions: { chain } });
  const run = (n) => {
    let peak = 0;
    for (let b = 0; b < n; b++) {
      const out = [[new Float32Array(128), new Float32Array(128)]];
      p.process([[new Float32Array(128), new Float32Array(128)]], out, {});
      for (let i = 0; i < 128; i++) peak = Math.max(peak, Math.abs(out[0][0][i]), Math.abs(out[0][1][i]));
    }
    return peak;
  };
  const done = () => { delete globalThis.registerProcessor; delete globalThis.AudioWorkletProcessor; delete globalThis.sampleRate; delete globalThis.currentTime; };
  return { p, run, done };
}

test("P4: the chain hands Sample Keys a set (\"files\"), it reads it with @init and plays it", () => {
  const rel = C.keysAudioRel("u-ab12cd34");
  const set = S.build(S.parse("<region> sample=a.wav lokey=0 hikey=127 pitch_keycenter=69 ampeg_release=0.05").regions,
    { "a.wav": { channels: 1, srate: 44100, data: sine(44100, 440, 44100) } }, { rate: 44100, audio: rel });
  // the audio as decodeFile gives it from the WAV: interleaved stereo at its own rate
  const audio = { channels: 2, srate: set.rate, data: Float64Array.from(set.audio) };
  const { p, run, done } = proc([{ uid: "fsk000001", id: "sample_keys", sliders: { 12: 1, 13: 0 } }]);
  try {
    run(2);
    const s = p.slots[0];
    p.onMessage({ type: "slider", uid: "fsk000001", i: 13, v: 1 });
    p.onMessage({ type: "files", uid: "fsk000001", files: { slider13: { channels: 0, srate: 0, data: nums(set.text) }, ["null_jsfx_keys/" + rel]: audio } });
    assert.ok(s.fx.files.slider13 && s.fx.files["null_jsfx_keys/" + rel], "both files are there");
    run(1);
    assert.equal(s.fx.inst.getVar("set_ok"), 1, "Sample Keys read the set");
    assert.equal(s.fx.inst.getVar("nz"), 1, "one zone");
    p.onMessage({ type: "midi", ev: [[0, 0x90, 69, 100]] });
    assert.ok(run(20) > 0.05, "the note sounds");
    // a message with junk changes nothing
    p.onMessage({ type: "files", uid: "fsk000001", files: { x: null } });
    p.onMessage({ type: "files", uid: "nobody", files: {} });
  } finally { done(); }
});

test("P4: wired in Studio (linked songs convert, the set plays from the disk, Save to REAPER reports it, strings)", () => {
  const st = read("studio/studio.js"), fx = read("studio/fx.js"), w = read("studio/fxchain.worklet.js"), snd = read("studio/sounds.js"), rpp = read("studio/rpp.js");
  assert.match(st, /if \(rppLink\(\) && smk\) \{ keysSound\(tr\.id, smk\[1\]\); return; \}/);
  assert.match(st, /sc\.src = "nullfx\/runtime\/sfz2null\.js\?v=" \+ VER;/);
  assert.match(st, /S\.build\(parsed\.regions, bufs, \{ rate: RATE, audio: rel \}\)/);
  assert.match(st, /\{ "12": 1, "13": 1 \}/);
  assert.match(snd, /function raw\(id\)/);
  assert.match(fx, /function keysSet\(fs, path\)/);
  assert.match(fx, /chain\.setFiles\(x\.u, files\);/);
  assert.match(w, /case "files":/);
  assert.match(rpp, /note\("rt\.fxfile", label \+ ": " \+ x\.id\)/);
  ["sk.busy", "sk.done", "sk.fail", "sk.noDisk", "rt.r.fxfile"].forEach((k) => {
    assert.equal(st.split('"' + k + '": ').length - 1, 2, k + " in EN and EL");
    assert.ok(read("i18n/de/studio.js").indexOf('"' + k + '"') >= 0, k + " in DE");
  });
});

// ---------- part 2: Save to REAPER (NULL JSFX inbox nulljsfx-20261221-p4-setfile-reply) ----------
const R = require(path.join(ROOT, "studio/rpp.js"));
const SP = require(path.join(ROOT, "studio/package.js"));
const NS = require(path.join(ROOT, "studio/nullfx/runtime/null-state.js"));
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
const RPP = ["<REAPER_PROJECT 0.1 \"7.86/win64\" 1765100000", "  TEMPO 120 4 4 0", "  MASTER_VOLUME 1 0 -1 -1 1",
  "  <TRACK " + G(1), "    NAME Keys", "    VOLPAN 1 0 -1 -1 1", "    TRACKID " + G(1), "  >", ">"].join("\r\n") + "\r\n";
const O = () => ({ base: "/internal/Drive/PC/Songs/Test", fxMeta: meta, nullState: NS, name: "Test", guid: (() => { let n = 7000; return () => G(++n); })() });
function open(text, o) {
  const pk = R.toPackage(text, o);
  const p = SP.parse(pk.content, { newId: (k) => C.newId(k, Math.random), now: 1 });
  const L = R.linkOf(text, o, p.ids);
  return { link: L.link, cur: { project: p.project, tracks: p.tracks, clips: p.clips, sources: p.sources } };
}
const stateOf = (text) => R.dpfState(/<STATE\r\n([\s\S]*?)\r\n\s*>/.exec(text)[1].replace(/\s+/g, ""));

test("P4: setfile spelling both ways (forward slashes; only sets Studio keeps)", () => {
  assert.equal(R.keysSetfile({ id: "sample_keys", f: { "13": "/internal/Studio/keys/u-ab12cd34.txt" } }), "studio/u-ab12cd34.txt");
  assert.equal(R.keysSetfile({ id: "sample_keys", f: { "13": "/internal/Studio/fx/x.txt" } }), null);
  assert.equal(R.keysSetfile({ id: "sampler", f: { "13": "/internal/Studio/keys/a.txt" } }), null);
  assert.equal(R.keysFromSetfile("studio/upright-piano.txt"), "/internal/Studio/keys/upright-piano.txt");
  assert.equal(R.keysFromSetfile("studio\\upright-piano.txt"), "/internal/Studio/keys/upright-piano.txt");
  assert.equal(R.keysFromSetfile("C:/Users/x/set.txt"), null);
  assert.equal(R.keysFromSetfile("studio/../x.txt"), null);
});

test("P4: Save to REAPER writes Sample Keys (CLAP) with setfile studio/<id>.txt; it opens again as the same set; another set rewrites it", { skip: !meta("sample_keys") || !PARAMS.sample_keys }, () => {
  const o = O(), x = open(RPP, o), c = JSON.parse(JSON.stringify(x.cur));
  c.tracks[0].fx = [{ u: "fsk000001", id: "sample_keys", on: true, s: { "12": 1, "13": 1 }, f: { "13": "/internal/Studio/keys/u-ab12cd34.txt" } }];
  const r = R.patch(RPP, c, x.link, o);
  assert.ok(!r.report.some((q) => q.k === "rt.fxfile"), "the set travels: " + JSON.stringify(r.report));
  assert.match(r.text, /tech\.nulljsfx\.sample_keys/);
  assert.equal(stateOf(r.text).setfile, "studio/u-ab12cd34.txt");
  const y = open(r.text, o), sk = y.cur.tracks[0].fx.filter((q) => q.id === "sample_keys")[0];
  assert.equal(sk.f["13"], "/internal/Studio/keys/u-ab12cd34.txt");
  const c2 = JSON.parse(JSON.stringify(y.cur));
  c2.tracks[0].fx = c2.tracks[0].fx.map((q) => q.id === "sample_keys" ? Object.assign({}, q, { f: { "13": "/internal/Studio/keys/upright-piano.txt" } }) : q);
  const r2 = R.patch(r.text, c2, y.link, o);
  assert.equal(stateOf(r2.text).setfile, "studio/upright-piano.txt");
  assert.equal((r2.text.match(/tech\.nulljsfx\.sample_keys/g) || []).length, 1, "the same plugin, not a second one");
  // an IR (Convolution) is still reported
  const c3 = JSON.parse(JSON.stringify(x.cur));
  c3.tracks[0].fx = [{ u: "fcv000001", id: "convolution", on: true, s: {}, f: { "1": "/internal/Studio/fx/s1-ir.wav" } }];
  if (meta("convolution") && PARAMS.convolution) assert.ok(R.patch(RPP, c3, x.link, o).report.some((q) => q.k === "rt.fxfile"));
});

test("P4: sets beside the .rpp and REAPER's script copies them into Data/null_jsfx_keys/studio", () => {
  const st = read("studio/studio.js"), lua = read("studio/reaper/orOS-Studio.lua");
  assert.match(st, /function rppKeys\(rppPath, pid\)/);
  assert.match(st, /if \(base\) rppKeysIn\(base, r\.pid\)/);
  assert.match(st, /"\/null_jsfx_keys\/"/);
  assert.match(lua, /Use this song's sample sets"\)/);
  assert.match(lua, /"Data" \.\. S \.\. "null_jsfx_keys" \.\. S \.\. "studio"/);
  assert.match(lua, /elseif choice == 6 then sets\(\) end/);
  assert.equal(st.split('"rt.keys": ').length - 1, 2);
  assert.ok(read("i18n/de/studio.js").indexOf('"rt.keys"') >= 0);
});
