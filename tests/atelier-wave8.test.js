// Atelier → Canva-level plan, wave 8: Voice-over and captions on the
// device (VOX-1: orOS voices, Whisper).
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
require(path.join(ROOT, "designkit/text.js"));
const M = require(path.join(ROOT, "designkit/model.js"));
require(path.join(ROOT, "designkit/fx.js"));
const AX = require(path.join(ROOT, "atelier/ax.js"));
const AN = require(path.join(ROOT, "atelier/anim.js"));
const CK = require(path.join(ROOT, "atelier/check.js"));
const VX = require(path.join(ROOT, "atelier/voice.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
function table(src, name) {
  const i = src.indexOf("  var " + name + " = {"), j = src.indexOf("\n  };\n", i);
  return new Function("return " + src.slice(i + ("  var " + name + " = ").length, j + 4).replace(/;\s*$/, ""))();
}

test("voice: a WAV the browser can play: RIFF header, 16-bit mono, clipped samples", () => {
  const buf = VX.wav(new Float32Array([0, 0.5, -0.5, 2, -2]), 22050);
  const v = new DataView(buf);
  const str = (o, n) => String.fromCharCode(...new Uint8Array(buf, o, n));
  assert.equal(str(0, 4), "RIFF"); assert.equal(str(8, 4), "WAVE"); assert.equal(str(36, 4), "data");
  assert.equal(v.getUint16(22, true), 1); assert.equal(v.getUint32(24, true), 22050); assert.equal(v.getUint16(34, true), 16);
  assert.equal(v.getUint32(40, true), 10); assert.equal(buf.byteLength, 54);
  assert.equal(v.getInt16(44 + 6, true), 32767); assert.equal(v.getInt16(44 + 8, true), -32768);
});

test("voice: the page's words in reading order, each a sentence", () => {
  const d = AX.newDesign({ name: "V", w: 1080, h: 1080, unit: "px", pages: 2 }, 1);
  const [p1, p2] = M.pagesInOrder(d).map((p) => p.id);
  AX.addItem(d, p1, { k: "text", tx: "Christ is risen!", x: 100, y: 400, w: 800 }, 1);
  AX.addItem(d, p1, { k: "text", tx: "Happy\nEaster", x: 100, y: 100, w: 800 }, 1);
  AX.addItem(d, p1, { k: "text", tx: "  ", x: 100, y: 700, w: 800 }, 1);
  AX.addItem(d, p2, { k: "text", tx: "Other page", x: 100, y: 100, w: 800 }, 1);
  assert.equal(VX.pageText(d, p1), "Happy Easter.\nChrist is risen!");
});

test("captions: times on the page follow the clip's start, short ones stretched, empty ones out", () => {
  const cues = [{ start: 0, end: 1.5, text: "Too early" }, { start: 2, end: 4.04, text: " Hello  there " }, { start: 4, end: 4.1, text: "Hi" }, { start: 5, end: 6, text: "  " }, { start: 70, end: 72, text: "Too late" }];
  assert.deepEqual(VX.cueTimes(cues, 2, 60), [{ text: "Hello there", t0: 0, t1: 2 }, { text: "Hi", t0: 2, t1: 2.4 }]);
  assert.equal(VX.cueTimes(Array.from({ length: 200 }, (_, i) => ({ start: i * 0.2, end: i * 0.2 + 0.2, text: "w" + i })), 0, 60).length, VX.MAX_CUES);
});

test("captions: one text per cue that shows only while it is said, and the check lets them be", () => {
  const d = AX.newDesign({ name: "C", w: 1080, h: 1920, unit: "px", pages: 1 }, 1);
  const pg = M.pagesInOrder(d)[0].id;
  const specs = VX.captionSpecs([{ text: "Hello there", t0: 0, t1: 2 }, { text: "Second line", t0: 2, t1: 4 }], 1080, 1920);
  assert.equal(specs.length, 2);
  specs.forEach((sp) => AX.addItem(d, pg, sp, 1));
  const n = M.normDoc(d);
  const caps = n.items.filter((i) => i.ax.k === "text");
  assert.equal(caps.length, 2);
  caps.forEach((it) => {
    assert.ok(it.ext && it.ext.anim && it.ext.anim.t1 > 0, "kept through the model");
    assert.equal(it.ax.fc, "#ffffff");
    assert.ok(it.ax.tfx && it.ax.tfx.ow > 0, "a dark outline reads over any picture");
    assert.ok(it.y > 1920 * 0.7);
  });
  assert.equal(caps.find((i) => i.ax.tx === "Second line").ext.anim.t0, 2);
  assert.deepEqual(CK.run(n).filter((f) => f.k === "overlap"), [], "one after the other never overlap");
});

test("voice strings, the AI tab section and the models are orOS's own", () => {
  const src = read("atelier/voice.js");
  const STR = table(src, "STR");
  assert.deepEqual(Object.keys(STR.el).sort(), Object.keys(STR.en).sort());
  [...src.matchAll(/\bt\("([a-z0-9.]+)"/g)].forEach((m) => assert.ok(m[1] in STR.en || m[1] === "btn.cancel" || m[1] === "btn.undo", m[1]));
  assert.match(src, /script\("\.\.\/voicekit\/voicekit\.js"\)/);
  assert.match(src, /script\("\.\.\/montage\/asr\.js"\)/);
  assert.doesNotMatch(src, /speechSynthesis|SpeechRecognition|webkitSpeech/, "rule 30: no browser speech services");
  assert.match(src, /!v\.free/, "a non-commercial voice says so");
  assert.match(read("atelier/ai.js"), /AT\.voice\.section\(body/);
  assert.match(read("atelier/index.html"), /<script src="voice\.js\?v=/);
});
