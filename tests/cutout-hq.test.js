// AI-HQ (image tools study P4, Chris 2026-12-21): BiRefNet lite on the
// graphics card for Remove background, in Photo Lab, Atelier and Gate.
// The worker runs against a fake ONNX Runtime here; the real model was
// checked with onnxruntime-node (fg share of a disc 0.187 = expected).
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const CUT = require("../atelier/cutout.js");

test("the model is our checked copy in oros-models-large, in two parts", () => {
  const m = CUT.HQ_MODEL;
  assert.strictEqual(m.url, "https://koulaxizis.github.io/oros-models-large/birefnet-lite/onnx/model_fp16.onnx");
  assert.match(m.sha, /^[0-9a-f]{64}$/);
  assert.strictEqual(m.parts.length, 2);
  assert.strictEqual(m.parts.reduce((s, p) => s + p.size, 0), m.size);
  m.parts.forEach((p) => assert.match(p.sha, /^[0-9a-f]{64}$/));
  assert.ok(m.v && /birefnet/.test(m.v));
});

function worker(fakeOut, seen) {
  const src = fs.readFileSync(path.join(ROOT, "atelier/cutout-hq-worker.js"), "utf8");
  const posted = [];
  const ctx = {
    Math, Float32Array, Uint32Array, Uint16Array, Uint8Array, String, Promise,
    importScripts: () => {
      ctx.ort = {
        env: { wasm: {} },
        Tensor: function (type, data, dims) { this.type = type; this.data = data; this.dims = dims; },
        InferenceSession: { create: (bytes, o) => { seen.ep = o.executionProviders; return Promise.resolve({
          inputNames: ["input_image"], outputNames: ["output_image"], inputMetadata: [{ type: fakeOut.inType || "float32" }],
          run: (feeds) => { seen.feed = feeds.input_image; return Promise.resolve({ output_image: fakeOut.tensor }); }
        }); } }
      };
    },
    postMessage: (m) => posted.push(m)
  };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return { ctx, posted };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test("the worker normalises like the export, asks WebGPU, and turns logits into 0..255", async () => {
  const seen = {};
  const logits = new Float32Array([-20, 0, 20, 2]);
  const w = worker({ tensor: { type: "float32", data: logits } }, seen);
  w.ctx.self.onmessage({ data: { op: "init", js: "x", mjs: "m", wasm: "w", model: new ArrayBuffer(4) } });
  await tick(); await tick();
  assert.strictEqual(w.posted[0].op, "ready");
  assert.deepStrictEqual(Array.from(seen.ep), ["webgpu"]);
  const rgba = new Uint8ClampedArray([255, 0, 128, 255, 0, 0, 0, 255, 255, 255, 255, 255, 124, 116, 104, 255]);
  w.ctx.self.onmessage({ data: { op: "run", rgba, side: 2 } });
  await tick(); await tick();
  const f = seen.feed;
  assert.strictEqual(f.type, "float32");
  assert.deepStrictEqual(Array.from(f.dims), [1, 3, 2, 2]);
  assert.ok(Math.abs(f.data[0] - (1 - 0.485) / 0.229) < 1e-5);          // R of pixel 0
  assert.ok(Math.abs(f.data[4 + 1] - (0 - 0.456) / 0.224) < 1e-5);      // G of pixel 1
  const m = w.posted[1];
  assert.strictEqual(m.op, "mask");
  assert.deepStrictEqual(Array.from(m.mask), [0, 128, 255, 225]);
});

test("a float16 model gets half floats and gives half floats back", async () => {
  const seen = {};
  // 0x4000 = 2.0, 0xC000 = -2.0 as IEEE half
  const w = worker({ inType: "float16", tensor: { type: "float16", data: new Uint16Array([0x4000, 0xc000, 0, 0]) } }, seen);
  w.ctx.self.onmessage({ data: { op: "init", js: "x", model: new ArrayBuffer(4) } });
  await tick(); await tick();
  w.ctx.self.onmessage({ data: { op: "run", rgba: new Uint8ClampedArray(16).fill(255), side: 2 } });
  await tick(); await tick();
  assert.strictEqual(seen.feed.type, "float16");
  assert.ok(seen.feed.data instanceof Uint16Array);
  // (1 - 0.485) / 0.229 = 2.2489… → half 0x407F or 0x4080
  assert.ok(Math.abs(seen.feed.data[0] - 0x4080) <= 1, seen.feed.data[0].toString(16));
  assert.deepStrictEqual(Array.from(w.posted[1].mask), [225, 30, 128, 128]);
});

test("Photo Lab, Atelier and Gate offer it; the standard model stays the way", () => {
  const sub = fs.readFileSync(path.join(ROOT, "photolab/subject.js"), "utf8");
  assert.match(sub, /CUT\.hqState\(\)/);
  assert.match(sub, /\(hq \? CUT\.cutHQ : CUT\.cut\)/);
  assert.match(sub, /CUT\.cutHQ\(src, \{\}\)\.catch\(function \(\) \{ return CUT\.cut\(src, \{\}\); \}\)/, "Gate: no graphics card = standard model");
  const ai = fs.readFileSync(path.join(ROOT, "atelier/ai.js"), "utf8");
  assert.match(ai, /\(hq \? CUT\.cutHQ : CUT\.cut\)/);
  assert.match(fs.readFileSync(path.join(ROOT, "photolab/commands.js"), "utf8"), /nobg: \{ kind: "ai", args: sel\(\{ hq: \{ t: "bool", def: 0 \} \}\) \}/);
  assert.match(fs.readFileSync(path.join(ROOT, "atelier/commands.js"), "utf8"), /cutout: \{ kind: "async", args: sel\(\{ hq: \{ t: "bool", def: 0 \} \}\) \}/);
  const cut = fs.readFileSync(path.join(ROOT, "atelier/cutout.js"), "utf8");
  assert.match(cut, /features\.has\("shader-f16"\)/, "offered only where the fp16 model can run");
});
