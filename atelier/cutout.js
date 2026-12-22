// ============================================================
// orOS Atelier — cutout.js: remove a picture's background (v1.0.0)
// On the device, no key, no upload: the U²-Net "u2netp" model
// (Apache-2.0; rembg's ONNX copy, kept unchanged in our own
// koulaxizis/oros-models-vision on GitHub Pages and checked against the
// SHA-256 below) runs in ONNX Runtime Web (MIT, vendor/ort/,
// WebAssembly, one thread). The model finds the main
// subject; everything else becomes transparent.
//   - the files (about 16 MB) are fetched once, on the first use,
//     and kept in this app's IndexedDB "oros-atelier-ai" (the
//     service worker's caches are renewed on every release), so it
//     works offline from then on
//   - pure steps (prep / toMask / alphaFor) are unit-tested in node
//   - a file spec with sha (SHA-256) is kept only when it matches
//     (Photo Lab's Enlarge with AI model, from oros-models-vision)
// Exposes window.AtelierCutout (browser) or module.exports.
// ============================================================
(function (root) {
  "use strict";

  var S = 320;                                  // the model's input side
  var MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
  var FILES = {
    js:   "../vendor/ort/ort.wasm.min.js",
    mjs:  "../vendor/ort/ort-wasm-simd-threaded.mjs",
    wasm: "../vendor/ort/ort-wasm-simd-threaded.wasm",
    model: "https://koulaxizis.github.io/oros-models-vision/u2netp/u2netp.onnx"
  };
  // size = bytes, sha = SHA-256 of the model files (oros-models-vision
  // index.json); a downloaded file is kept only when it matches.
  var SUMS = {
    "u2netp.onnx": { size: 4574861, sha: "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8" },
    "migan512.onnx": { size: 26639447, sha: "8cf778c94b2b20d93ee7dca47d85468e71f2d6a07f0f91323d3b886d1ef69ab1" }
  };
  function sumOf(url) { return SUMS[String(url).split("/").pop()] || null; }
  // AI-HQ: BiRefNet lite fp16 (koulaxizis/oros-models-large index.json)
  var HQ_MODEL_SPEC = {
    url: "https://koulaxizis.github.io/oros-models-large/birefnet-lite/onnx/model_fp16.onnx", v: "birefnet-lite-fp16-de15b22",
    size: 114538221, sha: "d39b897ceb16ae654c1731f3dba0cf9b368d9cae74b5a57459b455cc8bfec402",
    parts: [{ size: 95000000, sha: "8cdb8b933b8405da09ff9bf8185d1eb3259773f28c4aea24be1d18ef8bb0f1b4" },
            { size: 19538221, sha: "5b5ecfba151cad73ee3b00bcaac1034e6e6473c3469e33fe271563cb0bf10c0a" }]
  };
  var FILES_VER = "ort1.22.0-u2netp";           // a new value fetches them again
  var APPROX_MB = 16;
  var LO = 0.12, SPAN = 0.76;                   // the soft edge: below LO gone, above LO + SPAN kept

  // ---------- Pure steps ----------
  // RGBA (w × h) → Float32Array 3 × S × S (CHW), bilinear, scaled by
  // the brightest channel value, then normalized like ImageNet.
  function prep(rgba, w, h, side) {
    side = side || S;
    var max = 1e-6, i;
    for (i = 0; i < rgba.length; i += 4) {
      if (rgba[i] > max) max = rgba[i];
      if (rgba[i + 1] > max) max = rgba[i + 1];
      if (rgba[i + 2] > max) max = rgba[i + 2];
    }
    var out = new Float32Array(3 * side * side), plane = side * side;
    for (var y = 0; y < side; y++) {
      var sy = Math.min(h - 1, Math.max(0, (y + 0.5) * h / side - 0.5));
      var y0 = Math.floor(sy), y1 = Math.min(h - 1, y0 + 1), fy = sy - y0;
      for (var x = 0; x < side; x++) {
        var sx = Math.min(w - 1, Math.max(0, (x + 0.5) * w / side - 0.5));
        var x0 = Math.floor(sx), x1 = Math.min(w - 1, x0 + 1), fx = sx - x0;
        var a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, d = (y1 * w + x1) * 4;
        for (var ch = 0; ch < 3; ch++) {
          var v = (rgba[a + ch] * (1 - fx) + rgba[b + ch] * fx) * (1 - fy) + (rgba[c + ch] * (1 - fx) + rgba[d + ch] * fx) * fy;
          out[ch * plane + y * side + x] = (v / max - MEAN[ch]) / STD[ch];
        }
      }
    }
    return out;
  }

  // The model's first output (S × S floats) → 0..255, stretched
  // between its own lowest and highest value.
  function toMask(pred, side) {
    side = side || S;
    var n = side * side, lo = Infinity, hi = -Infinity, i;
    for (i = 0; i < n; i++) { if (pred[i] < lo) lo = pred[i]; if (pred[i] > hi) hi = pred[i]; }
    var m = new Uint8ClampedArray(n), span = hi - lo || 1;
    for (i = 0; i < n; i++) m[i] = Math.round((pred[i] - lo) / span * 255);
    return m;
  }

  // Mask (side × side) → alpha (w × h), bilinear, with a soft
  // threshold: below lo is gone, above hi is kept, a ramp between
  // (clean edges without a hard cut).
  function alphaFor(mask, side, w, h, lo, hi) {
    side = side || S;
    lo = lo == null ? LO : lo; hi = hi == null ? LO + SPAN : hi;
    var out = new Uint8ClampedArray(w * h), span = (hi - lo) * 255;
    for (var y = 0; y < h; y++) {
      var sy = Math.min(side - 1, Math.max(0, (y + 0.5) * side / h - 0.5));
      var y0 = Math.floor(sy), y1 = Math.min(side - 1, y0 + 1), fy = sy - y0;
      for (var x = 0; x < w; x++) {
        var sx = Math.min(side - 1, Math.max(0, (x + 0.5) * side / w - 0.5));
        var x0 = Math.floor(sx), x1 = Math.min(side - 1, x0 + 1), fx = sx - x0;
        var v = (mask[y0 * side + x0] * (1 - fx) + mask[y0 * side + x1] * fx) * (1 - fy) +
                (mask[y1 * side + x0] * (1 - fx) + mask[y1 * side + x1] * fx) * fy;
        out[y * w + x] = Math.round((v - lo * 255) / span * 255);
      }
    }
    return out;
  }

  // alpha → into rgba (multiplied with the picture's own alpha).
  // Returns the share of the picture that stays (0..1).
  function applyAlpha(rgba, alpha) {
    var kept = 0, n = alpha.length;
    for (var i = 0; i < n; i++) {
      var a = Math.round(rgba[i * 4 + 3] * alpha[i] / 255);
      rgba[i * 4 + 3] = a;
      if (a > 127) kept++;
    }
    return n ? kept / n : 0;
  }

  var pure = { HQ_MODEL: HQ_MODEL_SPEC, S: S, LO: LO, prep: prep, toMask: toMask, alphaFor: alphaFor, applyAlpha: applyAlpha, FILES: FILES, APPROX_MB: APPROX_MB, SUMS: SUMS, sumOf: sumOf };
  if (typeof module !== "undefined" && module.exports) { module.exports = pure; return; }

  // ---------- Files (IndexedDB) ----------
  var DB_NAME = "oros-atelier-ai";
  var dbP = null;
  function db() {
    if (!dbP) {
      dbP = new Promise(function (resolve, reject) {
        var req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = function () { if (!req.result.objectStoreNames.contains("files")) req.result.createObjectStore("files"); };
        req.onsuccess = function () { var d = req.result; d.onversionchange = function () { d.close(); dbP = null; }; resolve(d); };
        req.onerror = function () { reject(req.error); };
        req.onblocked = function () { reject(new Error("blocked")); };
      });
      dbP.catch(function () { dbP = null; });
    }
    return dbP;
  }
  function tx(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var t = d.transaction("files", mode), res, r = fn(t.objectStore("files"));
        if (r) r.onsuccess = function () { res = r.result; };
        t.oncomplete = function () { resolve(res); };
        t.onerror = t.onabort = function () { reject(t.error || new Error("idb")); };
      });
    });
  }
  // A file list: { name: { url, v } }. The runtime (js, mjs, wasm) is
  // shared by every picture tool, so it downloads once for all.
  function list(urls, v) {
    var o = {};
    Object.keys(urls).forEach(function (k) {
      o[k] = { url: urls[k], v: v };
      var c = sumOf(urls[k]);                   // our model copies carry their SHA-256
      if (c) o[k].sha = c.sha;
    });
    return o;
  }
  var CUT_FILES = list(FILES, FILES_VER);
  function stored(name, v) {
    return tx("readonly", function (s) { return s.get(name); }).then(function (rec) {
      return rec && rec.v === v && rec.blob instanceof Blob ? rec.blob : null;
    }, function () { return null; });
  }
  // Is everything here already? (no download needed)
  function readyOf(spec) {
    return Promise.all(Object.keys(spec).map(function (k) { return stored(k, spec[k].v); }))
      .then(function (l) { return l.every(Boolean); }, function () { return false; });
  }
  function ready() { return readyOf(CUT_FILES); }
  // fetch with progress: onBytes(n) for every chunk
  function fetchFile(url, onBytes, signal) {
    return fetch(url, { cache: "no-cache", signal: signal }).then(function (res) {
      if (!res.ok) throw new Error("http " + res.status);
      if (!res.body || !res.body.getReader) return res.blob().then(function (b) { onBytes(b.size); return b; });
      var reader = res.body.getReader(), parts = [];
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) return new Blob(parts);
          parts.push(r.value); onBytes(r.value.byteLength);
          return pump();
        });
      }
      return pump();
    });
  }
  // A file whose spec has a sha (SHA-256, hex) is kept only when its
  // bytes match it; otherwise the download fails with "hash" (and
  // nothing is stored). No Web Crypto (not a secure page) = no check
  // possible = fails too.
  function checkSha(blob, want) {
    var sub = root.crypto && root.crypto.subtle;
    if (!sub) return Promise.reject(new Error("hash"));
    return blob.arrayBuffer().then(function (buf) { return sub.digest("SHA-256", buf); }).then(function (h) {
      var hex = Array.prototype.map.call(new Uint8Array(h), function (b) { return (b < 16 ? "0" : "") + b.toString(16); }).join("");
      if (hex !== String(want).toLowerCase()) throw new Error("hash");
      return blob;
    });
  }
  // → { name: Blob } for every file. onProgress(0..1) while downloading
  // (mb: about how much a first download is).
  function filesOf(spec, mb, onProgress, signal) {
    var names = Object.keys(spec), got = {}, done = 0, total = mb * 1024 * 1024;
    return names.reduce(function (p, name) {
      return p.then(function () {
        return stored(name, spec[name].v).then(function (b) {
          if (b) { got[name] = b; return; }
          return fetchFile(spec[name].url, function (n) {
            done += n;
            if (onProgress) onProgress(Math.min(0.99, done / total));
          }, signal).then(function (blob) {
            return spec[name].sha ? checkSha(blob, spec[name].sha) : blob;
          }).then(function (blob) {
            got[name] = blob;
            return tx("readwrite", function (s) { s.put({ v: spec[name].v, blob: blob }, name); }).catch(function () {});
          });
        });
      });
    }, Promise.resolve()).then(function () { if (onProgress) onProgress(1); return got; });
  }
  // Removes every picture tool (the runtime is shared).
  function forget() { sessions = {}; return tx("readwrite", function (s) { s.clear(); }).catch(function () {}); }

  // ---------- Runtime ----------
  var sessions = {}, wasmSet = false;
  function loadScript(blob) {
    return new Promise(function (resolve, reject) {
      if (root.ort && root.ort.InferenceSession) { resolve(); return; }
      var s = document.createElement("script");
      s.src = URL.createObjectURL(new Blob([blob], { type: "text/javascript" }));
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("script")); };
      document.head.appendChild(s);
    });
  }
  // The ONNX session for one model (key = its file name in the spec),
  // downloading the runtime and the model first when needed.
  function sessionOf(spec, model, mb, onProgress, signal) {
    if (sessions[model]) return sessions[model];
    var p = sessions[model] = filesOf(spec, mb, onProgress, signal).then(function (f) {
      return loadScript(f.js).then(function () {
        var ort = root.ort;
        if (!ort || !ort.InferenceSession) throw new Error("runtime");
        if (!wasmSet) {
          ort.env.wasm.numThreads = 1;
          ort.env.wasm.proxy = false;
          ort.env.wasm.wasmPaths = {
            mjs: URL.createObjectURL(new Blob([f.mjs], { type: "text/javascript" })),
            wasm: URL.createObjectURL(new Blob([f.wasm], { type: "application/wasm" }))
          };
          wasmSet = true;
        }
        return f[model].arrayBuffer().then(function (buf) {
          return ort.InferenceSession.create(new Uint8Array(buf), { executionProviders: ["wasm"] });
        });
      });
    });
    p.catch(function () { if (sessions[model] === p) sessions[model] = null; });
    return p;
  }
  function session(onProgress, signal) { return sessionOf(CUT_FILES, "model", APPROX_MB, onProgress, signal); }

  // A drawable (img / canvas / bitmap) → { w, h, render(lo, maxSide) }:
  // render gives a canvas (at most maxSide on its long side) with the
  // background transparent; lo 0..0.6 moves the soft edge (higher
  // = keeps less). The model runs once; render is cheap.
  function cut(src, opts) {
    opts = opts || {};
    var w = src.naturalWidth || src.videoWidth || src.width, h = src.naturalHeight || src.videoHeight || src.height;
    if (!w || !h) return Promise.reject(new Error("decode"));
    var base = document.createElement("canvas");
    base.width = w; base.height = h;
    base.getContext("2d").drawImage(src, 0, 0, w, h);
    return session(opts.onProgress, opts.signal).then(function (sess) {
      if (opts.signal && opts.signal.aborted) throw new Error("abort");
      if (opts.onRun) opts.onRun();
      // let the "Working…" text paint before the busy run
      return new Promise(function (r) { setTimeout(r, 30); }).then(function () {
        var small = scaled(base, 1024), g = small.getContext("2d", { willReadFrequently: true });
        var px = g.getImageData(0, 0, small.width, small.height).data;
        var feeds = {};
        feeds[sess.inputNames[0]] = new root.ort.Tensor("float32", prep(px, small.width, small.height, S), [1, 3, S, S]);
        return sess.run(feeds);
      }).then(function (out) {
        var mask = toMask(out[sess.outputNames[0]].data, S);
        return {
          w: w, h: h, mask: mask,
          render: function (lo, maxSide) {
            var cv = scaled(base, maxSide || Math.max(w, h)), cw = cv.width, ch = cv.height;
            var g2 = cv.getContext("2d", { willReadFrequently: true });
            var img = g2.getImageData(0, 0, cw, ch);
            lo = Math.max(0, Math.min(0.6, lo == null ? LO : lo));
            var kept = applyAlpha(img.data, alphaFor(mask, S, cw, ch, lo, Math.min(1, lo + SPAN)));
            g2.putImageData(img, 0, 0);
            cv.kept = kept;
            return cv;
          }
        };
      });
    });
  }
  // ---------- High quality (AI-HQ, image tools study P4, Chris 2026-12-21) ----------
  // BiRefNet lite (MIT; fp16 ONNX export by onnx-community, an unchanged
  // copy in koulaxizis/oros-models-large, two parts checked by SHA-256
  // through ../modelfetch.js) on the browser's graphics card (WebGPU) in
  // cutout-hq-worker.js. About 115 MB once, plus the WebGPU runtime that
  // Enlarge with AI shares (keys g.*). Without WebGPU it is not offered and
  // the standard model above stays the way. The graphics card must offer
  // 16-bit shaders ("shader-f16"), which the fp16 model needs.
  var HQ_SIDE = 1024, HQ_MB = 115, HQ_GPU_MB = 22, HQ_LO = 0.04, HQ_SPAN = 0.92;
  var GPU_FILES = { "g.js": "../vendor/ort/ort.webgpu.min.js", "g.mjs": "../vendor/ort/ort-wasm-simd-threaded.jsep.mjs",
                    "g.wasm": "../vendor/ort/ort-wasm-simd-threaded.jsep.wasm" };
  var GPU_VER = "ort1.22.0-webgpu";              // the same keys and version as Photo Lab's Enlarge with AI
  var HQ_MODEL = HQ_MODEL_SPEC;
  var SELF = (function () {
    try { return new URL(".", document.currentScript.src).href; } catch (e) { return ""; }
  })();
  var gpuP = null;
  function gpuOk() {
    if (gpuP) return gpuP;
    var g = root.navigator && root.navigator.gpu;
    gpuP = !g || typeof g.requestAdapter !== "function" || typeof Worker !== "function" ? Promise.resolve(false)
      : Promise.resolve().then(function () { return g.requestAdapter({ powerPreference: "high-performance" }); })
          // the fp16 model needs 16-bit shaders (most graphics cards of the last years have them)
          .then(function (a) { return !!(a && a.features && a.features.has("shader-f16")); }, function () { return false; });
    return gpuP;
  }
  var GPU_SPEC = (function () {
    var o = {};
    Object.keys(GPU_FILES).forEach(function (k) { o[k] = { url: GPU_FILES[k], v: GPU_VER }; });
    return o;
  })();
  // { gpu: offered here, have: nothing to download, mb: a first download }
  function hqState() {
    return gpuOk().then(function (gpu) {
      if (!gpu) return { gpu: false, have: false, mb: 0 };
      return Promise.all([readyOf(GPU_SPEC), stored("birefnet", HQ_MODEL.v)]).then(function (r) {
        return { gpu: true, have: r[0] && !!r[1], mb: (r[0] ? 0 : HQ_GPU_MB) + (r[1] ? 0 : HQ_MB) };
      });
    });
  }
  function fetchLib() {
    if (root.OrosModelFetch) return Promise.resolve(root.OrosModelFetch);
    return new Promise(function (ok, fail) {
      var s = document.createElement("script");
      s.src = new URL("../modelfetch.js", SELF).href;
      s.onload = function () { if (root.OrosModelFetch) ok(root.OrosModelFetch); else fail(new Error("runtime")); };
      s.onerror = function () { fail(new Error("runtime")); };
      document.head.appendChild(s);
    });
  }
  function hqModel(onBytes, signal) {
    return stored("birefnet", HQ_MODEL.v).then(function (b) {
      if (b) return b;
      return fetchLib().then(function (F) {
        return F.get(HQ_MODEL, { onBytes: onBytes, cancelled: function () { return !!(signal && signal.aborted); } });
      }).then(function (blob) {
        return tx("readwrite", function (s) { s.put({ v: HQ_MODEL.v, blob: blob }, "birefnet"); }).catch(function () {}).then(function () { return blob; });
      });
    });
  }
  var hqP = null;
  function hqEngine(onProgress, signal) {
    if (hqP) return hqP;
    var p = hqP = hqState().then(function (st) {
      if (!st.gpu) { var e = new Error("nogpu"); e.code = "nogpu"; throw e; }
      var total = st.mb * 1048576, done = 0;
      function bump(n) { done += n; if (onProgress) onProgress(Math.min(0.99, done / (total || 1))); }
      return filesOf(GPU_SPEC, HQ_GPU_MB, function () {}, signal).then(function (rt) {
        if (!st.have) bump(0);
        return hqModel(bump, signal).then(function (model) { return { rt: rt, model: model }; });
      });
    }).then(function (f) {
      if (onProgress) onProgress(1);
      return f.model.arrayBuffer().then(function (buf) {
        return new Promise(function (ok, fail) {
          var w;
          try { w = new Worker(new URL("cutout-hq-worker.js", SELF).href); } catch (e) { fail(e); return; }
          var job = null;
          w.onerror = function (ev) {
            if (ev && ev.preventDefault) ev.preventDefault();
            var j = job; job = null;
            if (j) j.fail(new Error("worker")); else fail(new Error("worker"));
          };
          w.onmessage = function (ev) {
            var m = ev.data || {};
            if (m.op === "ready") { ok(eng); return; }
            if (m.op === "error") {
              var er = new Error(m.e || "run"); er.code = m.e; er.detail = m.detail;
              var j = job; job = null;
              if (j) j.fail(er); else { try { w.terminate(); } catch (x) {} fail(er); }
              return;
            }
            if (m.op === "mask" && job) { var d = job; job = null; d.ok(m.mask); }
          };
          var eng = {
            run: function (rgba) {
              return new Promise(function (ok2, fail2) {
                job = { ok: ok2, fail: fail2 };
                w.postMessage({ op: "run", rgba: rgba, side: HQ_SIDE }, [rgba.buffer]);
              });
            }
          };
          w.postMessage({ op: "init", model: buf,
            js: URL.createObjectURL(new Blob([f.rt["g.js"]], { type: "text/javascript" })),
            mjs: URL.createObjectURL(new Blob([f.rt["g.mjs"]], { type: "text/javascript" })),
            wasm: URL.createObjectURL(new Blob([f.rt["g.wasm"]], { type: "application/wasm" })) }, [buf]);
        });
      });
    });
    p.catch(function () { if (hqP === p) hqP = null; });
    return p;
  }
  // The last choice on this device, shared by Photo Lab and Atelier:
  // hqPref() → bool, hqPref(bool) keeps it.
  function hqPref(v) {
    try {
      if (v === undefined) return root.localStorage.getItem("oros-cut-hq") === "1";
      root.localStorage.setItem("oros-cut-hq", v ? "1" : "0");
    } catch (e) {}
    return !!v;
  }
  // Like cut(), with BiRefNet: { w, h, mask (1024²), side, lo, span, render }.
  function cutHQ(src, opts) {
    opts = opts || {};
    var w = src.naturalWidth || src.videoWidth || src.width, h = src.naturalHeight || src.videoHeight || src.height;
    if (!w || !h) return Promise.reject(new Error("decode"));
    var base = document.createElement("canvas");
    base.width = w; base.height = h;
    base.getContext("2d").drawImage(src, 0, 0, w, h);
    return hqEngine(opts.onProgress, opts.signal).then(function (eng) {
      if (opts.signal && opts.signal.aborted) throw new Error("abort");
      if (opts.onRun) opts.onRun();
      var sq = document.createElement("canvas");
      sq.width = sq.height = HQ_SIDE;
      var g = sq.getContext("2d", { willReadFrequently: true });
      g.imageSmoothingQuality = "high";
      g.drawImage(base, 0, 0, HQ_SIDE, HQ_SIDE);
      return eng.run(g.getImageData(0, 0, HQ_SIDE, HQ_SIDE).data);
    }).then(function (mask) {
      return {
        w: w, h: h, mask: mask, side: HQ_SIDE, lo: HQ_LO, span: HQ_SPAN, hq: true,
        render: function (lo, maxSide) {
          var cv = scaled(base, maxSide || Math.max(w, h)), cw = cv.width, ch = cv.height;
          var g2 = cv.getContext("2d", { willReadFrequently: true });
          var img = g2.getImageData(0, 0, cw, ch);
          lo = Math.max(0, Math.min(0.6, lo == null ? HQ_LO : lo));
          cv.kept = applyAlpha(img.data, alphaFor(mask, HQ_SIDE, cw, ch, lo, Math.min(1, lo + HQ_SPAN)));
          g2.putImageData(img, 0, 0);
          return cv;
        }
      };
    });
  }

  // a copy at most `side` on its long side (the same canvas when it fits)
  function scaled(cv, side) {
    var k = Math.min(1, side / Math.max(cv.width, cv.height));
    var out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(cv.width * k)); out.height = Math.max(1, Math.round(cv.height * k));
    out.getContext("2d").drawImage(cv, 0, 0, out.width, out.height);
    return out;
  }

  root.AtelierCutout = {
    S: S, prep: prep, toMask: toMask, alphaFor: alphaFor, applyAlpha: applyAlpha,
    LO: LO, ready: ready, cut: cut, forget: forget, APPROX_MB: APPROX_MB,
    // for the other picture tools (inpaint.js)
    FILES: FILES, FILES_VER: FILES_VER, list: list, readyOf: readyOf, sessionOf: sessionOf, scaled: scaled,
    filesOf: filesOf,  // Photo Lab's Enlarge with AI (its own worker runs the model)
    // AI-HQ: BiRefNet on the graphics card
    hqState: hqState, cutHQ: cutHQ, hqPref: hqPref, HQ_SIDE: HQ_SIDE, HQ_LO: HQ_LO, HQ_SPAN: HQ_SPAN, HQ_MB: HQ_MB, HQ_MODEL: HQ_MODEL
  };
})(typeof window !== "undefined" ? window : this);
