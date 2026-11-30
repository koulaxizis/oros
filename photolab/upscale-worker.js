// ============================================================
// orOS Photo Lab — upscale-worker.js: Enlarge with AI off the main
// thread (PL-UP, v1.2.0)
// enlarge.js hands it the ONNX Runtime Web files and the model (already
// downloaded and hash-checked) and then one picture at a time; the
// steps are upscale.js. Cancel = the page terminates this worker.
//   in:  { op: "init", js, mjs, wasm (blob URLs), gpu, model (ArrayBuffer) }
//        gpu: js/mjs/wasm are ONNX Runtime's WebGPU build; the session is
//        made for WebGPU (CPU kernels where an operator has none), or on
//        the CPU part of that build when the GPU cannot make it
//        { op: "run", img { w, h, data }, k, dn (Noise removal 0..1) }
//   out: { op: "ready", ep: "webgpu" | "wasm" } | { op: "tile", done, total }
//        | { op: "done", img } | { op: "error", e }
// ============================================================
/* global importScripts, self, ort */
importScripts("resample.js", "upscale.js");

var sess = null, onGpu = false;
var GPU_TILE = 256;   // bigger tiles: fewer runs, the GPU has the memory

function fail(e) { self.postMessage({ op: "error", e: String((e && e.message) || e || "error") }); }

self.onmessage = function (ev) {
  var m = ev.data || {};
  if (m.op === "init") {
    try {
      if (!self.ort) importScripts(m.js);
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      ort.env.wasm.wasmPaths = { mjs: m.mjs, wasm: m.wasm };
      if (m.gpu && ort.env.webgpu) ort.env.webgpu.powerPreference = "high-performance";
    } catch (e) { fail(e); return; }
    var bytes = new Uint8Array(m.model);
    function make(eps) { return ort.InferenceSession.create(bytes, { executionProviders: eps }); }
    (m.gpu ? make(["webgpu", "wasm"]).then(function (s) { onGpu = true; return s; },
                                            function () { return make(["wasm"]); })
           : make(["wasm"])).then(function (s) {
      sess = s;
      self.postMessage({ op: "ready", ep: onGpu ? "webgpu" : "wasm" });
    }, fail);
    return;
  }
  if (m.op === "run") {
    if (!sess) { fail("not ready"); return; }
    var U = self.PhotoLab.upscale;
    U.run(m.img, {
      k: m.k, R: self.PhotoLab.resample, tile: onGpu ? GPU_TILE : undefined,
      infer: function (data, w, h) {
        return sess.run(U.feeds(sess.inputNames, ort, data, w, h, m.dn)).then(function (o) { return o[sess.outputNames[0]].data; });
      },
      onTile: function (done, total) { self.postMessage({ op: "tile", done: done, total: total }); }
    }).then(function (img) {
      self.postMessage({ op: "done", img: img }, [img.data.buffer]);
    }, fail);
  }
};
