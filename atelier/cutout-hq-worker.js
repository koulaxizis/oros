// ============================================================
// orOS Atelier / Photo Lab — cutout-hq-worker.js: the high-quality
// background model (BiRefNet lite, MIT, koulaxizis/oros-models-large)
// in ONNX Runtime Web's WebGPU build, off the page (AI-HQ, image tools
// study P4, Chris 2026-12-21).
//   init { js, mjs, wasm (blob: URLs of vendor/ort's WebGPU build),
//          model (ArrayBuffer) } → { op: "ready" } | { op: "error", e }
//   run { rgba (Uint8ClampedArray, side × side), side }
//     → { op: "mask", mask (Uint8Array side × side, 0..255) }
// The picture comes already drawn at side × side; this file only
// normalises it (ImageNet mean/std after /255, as the export's
// preprocessor_config says), runs the model and turns its logits into
// 0..255 with a sigmoid. Inputs and outputs may be float32 or float16;
// both are handled. Nothing leaves the device.
// ============================================================
/* global ort */
"use strict";

var MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
var sess = null, half = false;

// float32 → IEEE half (bits), and back
var f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
function toHalf(v) {
  f32[0] = v;
  var x = u32[0], s = (x >>> 16) & 0x8000, e = ((x >>> 23) & 0xff) - 112, m = x & 0x7fffff;
  if (e <= 0) return s;                         // tiny values flush to zero (inputs are within ±3)
  if (e >= 31) return s | 0x7c00;
  return s | (e << 10) | ((m + 0x1000) >>> 13);
}
function fromHalf(h) {
  var s = h & 0x8000 ? -1 : 1, e = (h >>> 10) & 0x1f, m = h & 0x3ff;
  if (e === 0) return s * m * Math.pow(2, -24);
  if (e === 31) return m ? NaN : s * Infinity;
  return s * (1 + m / 1024) * Math.pow(2, e - 15);
}

function prep(rgba, side) {
  var n = side * side, out = new Float32Array(3 * n);
  for (var i = 0; i < n; i++) {
    for (var c = 0; c < 3; c++) out[c * n + i] = (rgba[i * 4 + c] / 255 - MEAN[c]) / STD[c];
  }
  return out;
}
function tensorOf(data, side) {
  if (!half) return new ort.Tensor("float32", data, [1, 3, side, side]);
  var h = new Uint16Array(data.length);
  for (var i = 0; i < data.length; i++) h[i] = toHalf(data[i]);
  return new ort.Tensor("float16", h, [1, 3, side, side]);
}
function maskOf(t) {
  var d = t.data, n = d.length, out = new Uint8Array(n), isHalf = t.type === "float16" && !(d instanceof Float32Array);
  for (var i = 0; i < n; i++) {
    var v = isHalf ? fromHalf(d[i]) : d[i];
    out[i] = Math.round(255 / (1 + Math.exp(-v)));
  }
  return out;
}

self.onmessage = function (ev) {
  var m = ev.data || {};
  if (m.op === "init") {
    try {
      importScripts(m.js);
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      ort.env.wasm.wasmPaths = { mjs: m.mjs, wasm: m.wasm };
    } catch (e) { self.postMessage({ op: "error", e: "runtime" }); return; }
    // ep "wasm" only in tests (no graphics card there); the app always asks for WebGPU
    ort.InferenceSession.create(new Uint8Array(m.model), { executionProviders: [m.ep === "wasm" ? "wasm" : "webgpu"] }).then(function (s) {
      sess = s;
      var meta = s.inputMetadata && s.inputMetadata[0];
      half = !!(meta && meta.type === "float16");
      self.postMessage({ op: "ready" });
    }, function (e) { self.postMessage({ op: "error", e: "nogpu", detail: String(e && e.message || e).slice(0, 200) }); });
    return;
  }
  if (m.op === "run") {
    if (!sess) { self.postMessage({ op: "error", e: "runtime" }); return; }
    var side = m.side, data = prep(m.rgba, side);
    function go() {
      var feeds = {};
      feeds[sess.inputNames[0]] = tensorOf(data, side);
      return sess.run(feeds);
    }
    go().catch(function (e) {
      // an export whose input is float16 when the metadata did not say so
      if (half || !/float16|type/i.test(String(e && e.message || e))) throw e;
      half = true;
      return go();
    }).then(function (out) {
      var mask = maskOf(out[sess.outputNames[sess.outputNames.length - 1]]);
      self.postMessage({ op: "mask", mask: mask }, [mask.buffer]);
    }, function (e) { self.postMessage({ op: "error", e: "run", detail: String(e && e.message || e).slice(0, 200) }); });
  }
};
