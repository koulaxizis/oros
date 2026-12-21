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
