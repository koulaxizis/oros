// ============================================================
// orOS Photo Lab — jobs (v1.0.0)
// PL.job(op, args) → Promise of the result, run in photolab/
// worker.js when the browser allows a worker, else on the main
// thread with the same engine functions (same result either way).
// Inputs are copied to the worker (never transferred), so a worker
// that fails to start can always fall back to the main thread.
// ============================================================
(function () {
  "use strict";

  var PL = window.PL;
  var worker = null, broken = false, seq = 0, waiting = {};

  function getWorker() {
    if (worker || broken) return worker;
    try {
      worker = new Worker("worker.js");
      worker.onmessage = function (e) {
        var m = e.data || {}, w = waiting[m.id];
        if (!w) return;
        delete waiting[m.id];
        if (m.ok) w.ok(m.r); else w.fail(new Error(m.e || "job"));
      };
      worker.onerror = function () {
        broken = true; worker = null;
        Object.keys(waiting).forEach(function (id) { var w = waiting[id]; delete waiting[id]; w.retry(); });
      };
    } catch (e) { broken = true; worker = null; }
    return worker;
  }

  // GIMP's reader is loaded only when a .xcf opens without the worker
  // (same ?v= as the page's psd.js).
  var xcfP = null;
  function loadXcf() {
    var NS = window.PhotoLab || {};
    if (NS.xcf) return Promise.resolve(NS.xcf);
    if (xcfP) return xcfP;
    xcfP = new Promise(function (ok, fail) {
      var tag = document.querySelector('script[src^="psd.js"]'), q = tag ? (tag.getAttribute("src").split("?")[1] || "") : "";
      var s = document.createElement("script");
      s.src = "xcf.js" + (q ? "?" + q : "");
      s.onload = function () { if (window.PhotoLab && window.PhotoLab.xcf) ok(window.PhotoLab.xcf); else fail(new Error("xcf")); };
      s.onerror = function () { xcfP = null; fail(new Error("xcf")); };
      document.head.appendChild(s);
    });
    return xcfP;
  }
  function local(op, a) {
    var S = PL.S, R = PL.R, A = PL.A;
    switch (op) {
      case "wand": return S.wand(a.img, a.x, a.y, a.tol, a.contiguous);
      case "feather": return S.feather(a.mask, a.r);
      case "grow": return S.grow(a.mask, a.px);
      case "transform": return R.transform(a.img, a.m, a.w, a.h);
      case "perspective": return window.PhotoLab.warp.perspective(a.img, a.q, a.w, a.h);
      case "meshWarp": return window.PhotoLab.warp.meshWarp(a.img, a.pts, a.n, a.w, a.h);
      case "liquify": return window.PhotoLab.warp.liquify(a.img, a.field);
      case "resize": return R.resize(a.img, a.w, a.h);
      case "rotate": return R.rotate(a.img, a.deg);
      case "adjust":
        A.run(a.img, a.id, a.p, PL.FX);
        if (a.before) A.masked(a.before, a.img, a.mask, a.ox, a.oy);
        return a.img;
      case "filter":
        var e = a.pad || 0, out = PL.F.crop(PL.F.run(a.img, a.id, a.p, a.at), e, e, a.img.w - 2 * e, a.img.h - 2 * e);
        if (a.before) A.masked(a.before, out, a.mask, a.ox, a.oy);
        return out;
      case "lens": return window.PhotoLab.lens.apply(a.img, a.o);
      case "stack": return window.PhotoLab.stack.job(a);
      case "pano": return window.PhotoLab.pano.job(a);
      case "psd": return PL.PSD.read(a.bytes, a.o);
      case "psdWrite": return PL.PSD.write(a.doc);
      case "xcf": return loadXcf().then(function (X) { return X.read(a.bytes, a.o); });
      case "stack": return PL.B.applyStack(a.img, a.stack, A, PL.FX);
    }
    throw new Error("op");
  }
  function runLocal(op, a) {
    return new Promise(function (ok, fail) {
      setTimeout(function () { try { ok(local(op, a)); } catch (e) { fail(e); } }, 16);
    });
  }
  PL.job = function (op, a) {
    var w = getWorker();
    if (!w) return runLocal(op, a);
    return new Promise(function (ok, fail) {
      var id = ++seq;
      waiting[id] = { ok: ok, fail: fail, retry: function () { runLocal(op, a).then(ok, fail); } };
      try { w.postMessage({ id: id, op: op, a: a }); }
      catch (e) { delete waiting[id]; broken = true; worker = null; runLocal(op, a).then(ok, fail); }
    });
  };
})();
