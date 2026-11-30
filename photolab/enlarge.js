// ============================================================
// orOS Photo Lab — enlarge.js: Image › Enlarge with AI (2× / 4×)
// (PL-UP, v1.2.0)
// Chris 2026-11-27 (model ideas, item 1): Real-ESRGAN general x4v3
// (BSD-3-Clause, about 10 MB with the "wdn" weights that Noise removal
// mixes in, PL-UP-DN 2026-11-28) on this device, downloaded only when the
// person asks, checked by SHA-256 before it is kept, in the ONNX
// Runtime Web Photo Lab and Atelier already share (atelier/cutout.js
// loads and keeps the files in the IndexedDB "oros-atelier-ai", so the
// runtime is downloaded once for all picture tools).
//   - the model runs in upscale-worker.js (the page stays usable; Cancel
//     stops the worker); where a worker cannot run it, on the page
//   - every photo layer goes through the model, tile by tile (steps in
//     upscale.js); masks and selections are resampled, text and shapes
//     grow as they are (ops.js resizeImage): one undo step
//   - the device's size limits (8192 px, phones 4096 px) still apply:
//     a picture too big for the factor is enlarged as far as they allow
// Loaded with upscale.js on first use (panels.js PL.enlargeTool).
//   - WebGPU (PL-UP-GPU, Chris 2026-11-29): where the browser has a
//     graphics adapter, the worker runs ONNX Runtime's WebGPU build
//     (vendor/ort, the same version Whisper small uses; its own files in
//     the shared store, keys g.js / g.mjs / g.wasm, about 22 MB once) with
//     bigger tiles; a session the GPU cannot make is made on the CPU part
//     of the same build, and a worker that fails falls back as before
//   - Noise removal 0–100 % (the model's dn): the dialog remembers the
//     last value on this device (localStorage "oros-pl-up-dn"; first 50)
// PL.enlarge = { open(), run(k, o) → Promise<{ w, h }> } (run: aiedit.js,
// the Assistant's and Claude's upscale with prov "device", dn 0..100).
// ============================================================
(function () {
  "use strict";

  var PL = window.PL, C = PL.C, st = PL.st, el = PL.el, U = window.PhotoLab.upscale;
  var RUNTIME_MB = 11, GPU_RUNTIME_MB = 22, MODEL_MB = 10, DN_KEY = "oros-pl-up-dn";
  var GPU_FILES = { "g.js": "../vendor/ort/ort.webgpu.min.js", "g.mjs": "../vendor/ort/ort-wasm-simd-threaded.jsep.mjs",
                    "g.wasm": "../vendor/ort/ort-wasm-simd-threaded.jsep.wasm" };
  var GPU_VER = "ort1.22.0-webgpu";
  function t(k, p) { return PL.t(k, p); }
  function ver() {
    var m = ((document.querySelector('script[src*="app.js?v="]') || {}).src || "").match(/[?&]v=([^&#]+)/);
    return m ? "?v=" + m[1] : "";
  }

  // ---------- Graphics card ----------
  // true when this browser has a WebGPU adapter (asked once; the high
  // performance one, so a laptop with two graphics chips uses the faster).
  var gpuP = null;
  function gpuOk() {
    if (gpuP) return gpuP;
    var g = window.navigator && navigator.gpu;
    gpuP = !g || typeof g.requestAdapter !== "function" || typeof Worker !== "function" ? Promise.resolve(false)
      : Promise.resolve().then(function () { return g.requestAdapter({ powerPreference: "high-performance" }); })
          .then(function (a) { return !!a; }, function () { return false; });
    return gpuP;
  }

  // ---------- Files ----------
  // The runtime: the plain build (shared with the background tool) or,
  // gpu, the WebGPU build.
  function runtimeOf(CUT, gpu) {
    if (gpu) {
      var g = {};
      Object.keys(GPU_FILES).forEach(function (k) { g[k] = { url: GPU_FILES[k], v: GPU_VER }; });
      return g;
    }
    var s = CUT.list(CUT.FILES, CUT.FILES_VER);
    delete s.model;                               // the background model is not needed
    return s;
  }
  function specOf(CUT, gpu) {
    var s = runtimeOf(CUT, gpu);
    s.esrgan = { url: U.MODEL.url, v: U.MODEL.v, sha: U.MODEL.sha };
    return s;
  }
  // { have: everything is on the device, mb: a first download's size,
  //   gpu: runs on the graphics card }
  function state() {
    return Promise.all([PL.subject.cutout(), gpuOk()]).then(function (a) {
      var CUT = a[0], gpu = a[1], model = { esrgan: specOf(CUT, gpu).esrgan };
      return Promise.all([CUT.readyOf(runtimeOf(CUT, gpu)), CUT.readyOf(model)]).then(function (r) {
        return { have: r[0] && r[1], gpu: gpu,
                 mb: (r[0] ? 0 : gpu ? GPU_RUNTIME_MB : RUNTIME_MB) + (r[1] ? 0 : MODEL_MB) };
      });
    });
  }

  // ---------- Engine ----------
  // A runner: { run(img, k, onTile) → Promise<img>, stop() }.
  var engineP = null;
  function engine(onProgress, signal) {
    if (engineP) return engineP;
    var p = engineP = PL.subject.cutout().then(function (CUT) {
      return state().then(function (s) {
        return CUT.filesOf(specOf(CUT, s.gpu), s.mb, onProgress, signal).then(function (f) {
          if (signal && signal.aborted) throw quiet();
          var rt = s.gpu ? { js: f["g.js"], mjs: f["g.mjs"], wasm: f["g.wasm"], gpu: true } : f;
          return inWorker(rt, f.esrgan).catch(function (e) {
            if (e && e.quiet) throw e;
            return onPage(CUT, specOf(CUT, false));   // the plain build on the page
          });
        });
      });
    });
    p.catch(function () { if (engineP === p) engineP = null; });
    return p;
  }
  function quiet() { var e = new Error("cancel"); e.quiet = true; return e; }
  var urls = {};
  // rt = { js, mjs, wasm (Blobs), gpu }, model = the model's Blob
  function inWorker(rt, model) {
    return model.arrayBuffer().then(function (buf) {
      return new Promise(function (ok, fail) {
        var w;
        try { w = new Worker("upscale-worker.js" + ver()); } catch (e) { fail(e); return; }
        var kind = rt.gpu ? "gpu" : "cpu";
        if (!urls[kind]) urls[kind] = {
          js: URL.createObjectURL(new Blob([rt.js], { type: "text/javascript" })),
          mjs: URL.createObjectURL(new Blob([rt.mjs], { type: "text/javascript" })),
          wasm: URL.createObjectURL(new Blob([rt.wasm], { type: "application/wasm" }))
        };
        var u = urls[kind];
        var job = null;
        w.onerror = function (ev) {
          if (ev && ev.preventDefault) ev.preventDefault();
          var j = job; job = null;
          if (j) j.fail(new Error("worker")); else fail(new Error("worker"));
        };
        w.onmessage = function (ev) {
          var m = ev.data || {};
          if (m.op === "ready") { runner.ep = m.ep || "wasm"; ok(runner); return; }
          if (m.op === "error") { var j = job; job = null; if (j) j.fail(new Error(m.e)); else fail(new Error(m.e)); return; }
          if (m.op === "tile") { if (job && job.onTile) job.onTile(m.done, m.total); return; }
          if (m.op === "done") { var d = job; job = null; if (d) d.ok(m.img); }
        };
        var runner = {
          ep: "wasm",
          run: function (img, k, onTile, dn) {
            return new Promise(function (ok2, fail2) {
              job = { ok: ok2, fail: fail2, onTile: onTile };
              w.postMessage({ op: "run", img: img, k: k, dn: dn }, [img.data.buffer]);
            });
          },
          stop: function () {
            try { w.terminate(); } catch (e) {}
            var j = job; job = null;
            if (j) j.fail(quiet());
          }
        };
        w.postMessage({ op: "init", js: u.js, mjs: u.mjs, wasm: u.wasm, gpu: !!rt.gpu, model: buf }, [buf]);
      });
    });
  }
  // No worker: the same steps on the page, letting it paint between tiles.
  function onPage(CUT, spec) {
    return CUT.sessionOf(spec, "esrgan", MODEL_MB, null, null).then(function (sess) {
      var stopped = false;
      return {
        ep: "wasm",
        run: function (img, k, onTile, dn) {
          stopped = false;
          return U.run(img, {
            k: k, R: window.PhotoLab.resample, onTile: onTile,
            infer: function (data, w, h) {
              return new Promise(function (r) { setTimeout(r, 0); }).then(function () {
                if (stopped) throw quiet();
                return sess.run(U.feeds(sess.inputNames, window.ort, data, w, h, dn));
              }).then(function (o) { return o[sess.outputNames[0]].data; });
            }
          });
        },
        stop: function () { stopped = true; }
      };
    });
  }
  // Cancel: the worker goes (a new one starts next time).
  function stop() {
    var p = engineP;
    engineP = null;
    if (p) p.then(function (r) { r.stop(); }, function () {});
  }

  // ---------- The whole picture ----------
  // The size the picture gets for factor k on this device.
  function sizeFor(k) {
    var d = st.doc;
    return C.fitSize(d.w * k, d.h * k, PL.limits);
  }
  // Noise removal as the person last set it (0..1).
  function savedDn() {
    try { var v = localStorage.getItem(DN_KEY); if (v !== null && v !== "") return U.dnOf(+v / 100); } catch (e) {}
    return U.DN;
  }
  function saveDn(pct) { try { localStorage.setItem(DN_KEY, String(pct)); } catch (e) {} }

  // k (2 or 4, or 3 from a command) → Promise<{ w, h }>, one undo step.
  // o = { onProgress(0..1) (download), onTile(done, total, layer, layers),
  //       signal, dn (Noise removal 0..100; left out: savedDn()),
  //       onEngine(ep) ("webgpu" or "wasm", before each layer) }
  function run(k, o) {
    o = o || {};
    var dn = o.dn == null || o.dn === "" || !isFinite(+o.dn) ? savedDn() : U.dnOf(Math.min(100, Math.max(0, +o.dn)) / 100);
    var d = st.doc;
    if (!d) return Promise.reject(new Error("no picture"));
    var z = sizeFor(k);
    if (z.w <= d.w && z.h <= d.h) return Promise.resolve({ w: d.w, h: d.h, same: true });
    var kx = z.w / d.w, ky = z.h / d.h, layers = 0, n = 0, err = null, chain = Promise.resolve();
    d.layers.forEach(function (L) { if (L.k === "raster") layers++; });
    var label = t("step.enlarge");
    return engine(o.onProgress, o.signal).then(function () {
      return PL.ops.resizeImage(z.w, z.h, {
        label: label,
        job: function (c, O, tw, th) {
          var p = chain = chain.then(function () {
            if (err) throw quiet();
            n++;
            return engine().then(function (r) {
              if (o.onEngine) o.onEngine(r.ep);
              return r.run(c.img, Math.min(kx, ky), function (done, total) {
                if (o.onTile) o.onTile(done, total, n, Math.max(n, layers));
              }, dn);
            }).then(function (img) {
              return img.w === tw && img.h === th ? img : PL.job("resize", { img: img, w: tw, h: th });
            });
          });
          p.catch(function (e) { if (!err) err = e; });
          return p.catch(function (e) { e = e || new Error("failed"); var q = new Error(e.message); q.quiet = true; q.cause = e; throw q; });
        }
      });
    }).then(function () {
      if (err) throw err;
      return { w: st.doc ? st.doc.w : z.w, h: st.doc ? st.doc.h : z.h };
    });
  }

  // A reason a person can read.
  function why(e) {
    var m = String((e && e.message) || e || "");
    if (m === "hash") return t("up.hash");
    if (/^http|fetch|network|load/i.test(m)) return t("up.net");
    return m.slice(0, 120);
  }

  // ---------- Dialog ----------
  function open() {
    if (!st.doc) return;
    PL.busy(true);
    state().then(function (s) { PL.busy(false); dialog(s); },
      function () { PL.busy(false); PL.toast(t("msg.upFail", { why: t("subject.noLoader") })); });
  }
  function dialog(s) {
    var d = st.doc, have = s.have, working = false;
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var z2 = sizeFor(2), z4 = sizeFor(4);
    var opts = [["2", t("up.x", { f: 2, w: z2.w, h: z2.h })], ["4", t("up.x", { f: 4, w: z4.w, h: z4.h })]];
    var pick = PL.ui.select(opts, z4.w > z2.w ? "4" : "2");
    var about = el("p", "hint", t("up.about"));
    var need = el("p", "hint", t("up.need", { mb: s.mb })); need.hidden = have;
    var lim = el("p", "hint");
    function limits() {
      var z = pick.value === "4" ? z4 : z2;
      lim.hidden = !z.scaled;
      lim.textContent = z.scaled ? t("up.limit", { w: z.w, h: z.h }) : "";
    }
    pick.addEventListener("change", limits); limits();
    var dn0 = Math.round(savedDn() * 100);
    var noise = PL.ui.range(t("up.dn"), dn0, 0, 100);
    var noiseHint = el("p", "hint", t("up.dnHint"));
    var bar = el("progress", "up-bar"); bar.max = 1; bar.value = 0; bar.hidden = true;
    var stat = el("p", "hint up-stat"); stat.setAttribute("aria-live", "polite");
    var big = z2.w <= d.w && z2.h <= d.h;
    if (big) stat.textContent = t("up.tooBig");
    var dlg = PL.dialog({
      title: t("dlg.enlarge"),
      ok: t(have ? "up.go" : "up.download"),
      body: [about, PL.ui.field(t("up.size"), pick), lim, noise, noiseHint, need, bar, stat],
      onOk: function () { if (!working && !big) go(); return false; },
      onCancel: function () { if (ctl) ctl.abort(); if (working) stop(); }
    });
    if (big) dlg.ok.disabled = true;
    function go() {
      working = true; dlg.ok.disabled = true; pick.disabled = true; noise.input.disabled = true; bar.hidden = false;
      var pct = +noise.input.value;
      saveDn(pct);
      var t0 = 0;
      stat.textContent = have ? t("up.start") : t("up.load", { p: 0 });
      var onGpu = false;
      run(+pick.value, {
        dn: pct,
        onEngine: function (ep) { onGpu = ep === "webgpu"; },
        signal: ctl ? ctl.signal : undefined,
        onProgress: function (p) { if (!have) { bar.value = p; stat.textContent = t("up.load", { p: Math.round(p * 100) }); } },
        onTile: function (done, total, layer, layers) {
          var now = Date.now();
          if (!t0 || done === 1) t0 = now;
          var p = done / total, left = done > 1 ? (now - t0) / (done - 1) * (total - done) : 0;
          bar.value = p;
          var txt = done > 2 ? t(left < 60000 ? "up.leftS" : "up.left", { p: Math.round(p * 100), m: Math.ceil(left / 60000) })
                             : t("up.run", { p: Math.round(p * 100) });
          if (onGpu) txt = t("up.gpu") + " " + txt;
          stat.textContent = layers > 1 ? t("up.layer", { i: layer, n: layers }) + " " + txt : txt;
        }
      }).then(function (r) {
        working = false;
        dlg.close("ok");
        PL.toast(r.same ? t("up.tooBig") : t("msg.upDone", { w: r.w, h: r.h }));
      }, function (e) {
        working = false;
        if (e && e.message === "cancel") return;
        bar.hidden = true;
        stat.textContent = t("msg.upFail", { why: why(e && e.cause || e) });
        dlg.ok.disabled = false; pick.disabled = false; noise.input.disabled = false;
      });
    }
  }

  PL.enlarge = { open: open, run: run, why: why, sizeFor: sizeFor };
})();
