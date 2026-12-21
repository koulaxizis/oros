// orOS Studio TUN-SONG (STUDIO-NULL-PARITY, inbox nulljsfx-20261218-studio,
// Chris 2026-12-19 «Ναι, ανά τραγούδι»): NULL JSFX 4.5's Tuning User 1-8
// play the song's own Scala files. Studio keeps them on the project (tu),
// hands them to the instrument as null_jsfx_tuning/user-0N.txt (the path
// the JSFX opens), writes them beside a linked .rpp, and orOS-Studio.lua
// copies them into REAPER's Data/null_jsfx_tuning.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const C = require(path.join(ROOT, "studio/core.js"));

const JUST = "! just.scl\n!\nFive-limit just\n 12\n!\n16/15\n9/8\n6/5\n5/4\n4/3\n45/32\n3/2\n8/5\n5/3\n9/5\n15/8\n2/1\n";
const CENTS = "My 12 cents\r\n12\r\n100.0\r\n203.9\r\n294.1\r\n386.3\r\n498.0\r\n590.2\r\n701.955\r\n792.2\r\n884.4\r\n996.1\r\n1088.3\r\n2/1\r\n";

test("TUN-SONG: scalaParse reads a Scala scale as NULL's tun_user does", () => {
  const a = C.scalaParse(CENTS);
  assert.equal(a.ok, true);
  assert.equal(a.desc, "My 12 cents");
  assert.deepEqual(a.cents, [0, 0, 3.9, -5.9, -13.7, -2, -9.8, 1.955, -7.8, -15.6, -3.9, -11.7]);
  const j = C.scalaParse(JUST);
  assert.equal(j.ok, true);
  assert.ok(Math.abs(j.cents[1] - 11.731285) < 1e-5, "16/15 is 111.73 cents");
  assert.ok(Math.abs(j.cents[7] - 1.955001) < 1e-5, "3/2 is 701.955 cents");
  // the short text: no comments, LF only, and it reads the same
  assert.equal(j.text.indexOf("!"), -1);
  assert.equal(a.text.indexOf("\r"), -1);
  assert.deepEqual(C.scalaParse(j.text).cents, j.cents);
  assert.equal(C.scalaParse(j.text).text, j.text);
  // only 12 notes play; anything else NULL plays as Equal, so it is refused
  assert.equal(C.scalaParse("seven\n7\n100.\n200.\n300.\n400.\n500.\n600.\n2/1\n").why, "notes");
  assert.equal(C.scalaParse("x\n12\n100.\nabc\n").ok, false);
  assert.equal(C.scalaParse("x\n12\n100.\n200.\n").ok, false, "too few pitches");
  assert.equal(C.scalaParse(42).ok, false);
  assert.equal(C.scalaParse("x".repeat(70000)).why, "big");
  // a blank description and words after a number, as the JSFX reads them
  const d = C.scalaParse("\n12\n100.5 extra\n200.\n300.\n400.\n500.\n600.\n700.\n800.\n900.\n1000.\n1100.\n1200.\n");
  assert.equal(d.ok, true);
  assert.equal(d.cents[1], 0.5);
});

test("TUN-SONG: the project keeps tu (slots 1-8, valid scales only) and the files carry NULL's names", () => {
  const p = C.normProject({ id: "pabc123", m: 1, name: "S", tu: { "1": JUST, "3": CENTS, "9": JUST, "2": "bad", "4": 5 } });
  assert.deepEqual(Object.keys(p.tu), ["1", "3"]);
  assert.equal(p.tu["1"], C.scalaParse(JUST).text);
  assert.equal(C.normProject({ id: "pabc123", m: 1, name: "S", tu: { "2": "bad" } }).tu, undefined);
  assert.equal(C.tuningPath(3), "null_jsfx_tuning/user-03.txt");
  const f = C.tuningFiles(p.tu);
  assert.deepEqual(Object.keys(f), ["null_jsfx_tuning/user-01.txt", "null_jsfx_tuning/user-03.txt"]);
  assert.equal(f["null_jsfx_tuning/user-03.txt"].text, p.tu["3"]);
  assert.equal(C.tuningFiles(null), null);
  // the Tuning slider and its User slots (as null-jsfx 4.5 writes them)
  const sl = { i: 16, name: "Tuning", min: 0, max: 18, enums: ["Equal", "Dromos Soft 2nd", "Makam Rast", "Makam Ussak", "Makam Huseyni", "Makam Hicaz", "Maqam Rast", "Maqam Bayati", "Maqam Sikah", "Dastgah Shur", "Dastgah Segah", "User 1", "User 2", "User 3", "User 4", "User 5", "User 6", "User 7", "User 8"] };
  assert.equal(C.tuningSlider({ sliders: [{ i: 1, name: "Model", enums: ["a"] }, sl] }), sl);
  assert.equal(C.tuningSlider({ sliders: [{ i: 1, name: "Tuning", enums: ["Equal"] }] }), null);
  assert.equal(C.tuningSlot(sl, 0), 0);
  assert.equal(C.tuningSlot(sl, 11), 1);
  assert.equal(C.tuningSlot(sl, 18), 8);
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
  const run = (n) => { for (let b = 0; b < n; b++) p.process([[new Float32Array(128), new Float32Array(128)]], [[new Float32Array(128), new Float32Array(128)]], {}); };
  const done = () => { delete globalThis.registerProcessor; delete globalThis.AudioWorkletProcessor; delete globalThis.sampleRate; delete globalThis.currentTime; };
  return { p, run, done };
}

test("TUN-SONG: the chain hands a slot its files before the first @init, swaps them later and keeps the effect's own state", () => {
  const files = C.tuningFiles({ "2": C.scalaParse(JUST).text });
  const { p, run, done } = proc([{ uid: "fdm000001", id: "drum_machine", sliders: {}, files }]);
  try {
    const s = p.slots[0];
    assert.equal(s.fx.files["null_jsfx_tuning/user-02.txt"].text, files["null_jsfx_tuning/user-02.txt"].text);
    run(4);
    const st = s.fx.getState();
    assert.ok(Array.isArray(st) && st.length > 0, "Drum Machine has a pattern");
    // the song's tunings change: same slot, new files, @init again, the pattern stays
    const files2 = C.tuningFiles({ "5": C.scalaParse(CENTS).text });
    p.onMessage({ type: "chain", chain: [{ uid: "fdm000001", id: "drum_machine", sliders: {}, files: files2 }] });
    assert.equal(p.slots[0], s, "the same slot");
    assert.equal(s.fx.files["null_jsfx_tuning/user-02.txt"], undefined, "a slot the song dropped is gone");
    assert.equal(s.fx.files["null_jsfx_tuning/user-05.txt"].text, files2["null_jsfx_tuning/user-05.txt"].text);
    assert.deepEqual(s.fx.getState(), st, "the pattern survives the new @init");
    // unchanged files do nothing
    const sig = s.filesSig;
    p.onMessage({ type: "chain", chain: [{ uid: "fdm000001", id: "drum_machine", sliders: {}, files: files2 }] });
    assert.equal(s.filesSig, sig);
    p.onMessage({ type: "chain", chain: [{ uid: "fdm000001", id: "drum_machine", sliders: {} }] });
    assert.equal(s.fx.files["null_jsfx_tuning/user-05.txt"], undefined, "no tunings: no files");
    run(2);
  } finally { done(); }
});

// After the NULL JSFX 4.5 sync brings the Tuning instruments: the instrument
// itself reads the song's file and plays the same cents as scalaParse
const PLUCK = path.join(ROOT, "studio/nullfx/fx/pluck.js");
const HAS45 = fs.existsSync(PLUCK) && read("studio/nullfx/fx/pluck.js").indexOf("null_jsfx_tuning") >= 0;
test("TUN-SONG: NULL Pluck plays the song's User file with scalaParse's cents (needs NULL JSFX 4.5)", { skip: !HAS45 && "studio/nullfx is older than NULL JSFX 4.5" }, () => {
  const tu = { "3": C.scalaParse(JUST).text };
  require(path.join(ROOT, "studio/nullfx/runtime/eel-rt.js"));
  require(path.join(ROOT, "studio/nullfx/runtime/null-fx.js"));
  require(PLUCK);
  const FX = globalThis.NULLFX.pluck, sl = C.tuningSlider(FX), sliders = {};
  sliders[sl.i] = sl.min + sl.enums.indexOf("User 3");
  const fx = new globalThis.NULLFXHost.Effect(FX, globalThis.NULLRT, { srate: 48000, blockSize: 128, sliders, files: C.tuningFiles(tu) });
  fx.process([new Float64Array(128), new Float64Array(128)], [new Float64Array(128), new Float64Array(128)], 128, 0, []);
  const want = C.scalaParse(tu["3"]).cents;
  for (let k = 0; k < 12; k++) assert.ok(Math.abs(fx.inst.getVar("tc" + k) - want[k]) < 1e-6, "key " + k);
});

test("TUN-SONG: wired in Studio (Tuning row, chain files, Save to REAPER, REAPER script, help)", () => {
  const fx = read("studio/fx.js"), st = read("studio/studio.js"), w = read("studio/fxchain.worklet.js"), lua = read("studio/reaper/orOS-Studio.lua");
  assert.match(fx, /if \(tf && C\.tuningSlider\(FX\)\) it\.files = tf;/);
  assert.match(fx, /C\.tuningSlider\(fxMeta\(x\.id\)\) === sl\) row\.appendChild\(tuningEl\(sl, v\)\)/);
  assert.match(fx, /host\.pickFiles\("\.scl,\.txt,text\/plain"/);
  assert.match(st, /setTunings: function \(tu\) \{ setProject\(\{ tu: tu \|\| undefined \}\); \}/);
  assert.match(st, /function rppTunings\(rppPath, pid\)/);
  assert.match(st, /\/null_jsfx_tuning"/);
  assert.match(st, /if \(base\) rppTuningsIn\(base, r\.pid\)/);
  assert.match(w, /"studio-fx-chain" \(v1\.7\.0\)/);
  assert.match(w, /P\.setFiles = function \(s, files\)/);
  assert.match(lua, /Use this song's tunings[|"]/);
  assert.match(lua, /"Data" \.\. S \.\. "null_jsfx_tuning"/);
  assert.match(lua, /Main_openProject\("noprompt:" \.\. projfn\)/);
  ["fx.tunHas", "fx.tunNone", "fx.tunWhere", "fx.tunLoad", "fx.tunDrop", "fx.tunSet", "fx.tunBad", "fx.tun12", "rt.tunings"].forEach((k) => {
    assert.equal(st.split('"' + k + '": ').length - 1, 2, k + " in EN and EL");
    assert.ok(read("i18n/de/studio.js").indexOf('"' + k + '"') >= 0, k + " in DE");
  });
  ["studio/help.en.txt", "studio/help.el.txt", "i18n/de/help/studio.txt"].forEach((f) => assert.match(read(f), /Scala/, f));
});
