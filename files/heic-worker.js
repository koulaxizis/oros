// ============================================================
// orOS Files — heic-worker.js: a HEIC / HEIF photo → RGBA pixels
// (OPEN-ALL V2). Runs libheif (vendor/libheif/, LGPL-3.0, with the
// libde265 HEVC decoder) in this worker, so a big photo never freezes
// the page. Loaded only when such a file is opened and closed after it.
// in:  { bytes: ArrayBuffer, max: pixels }
// out: { ok: true, w, h, data: ArrayBuffer (RGBA) } | { ok: false, e }
// Only the primary image is decoded; nothing in the file runs.
// ============================================================
/* global libheif */
"use strict";
self.onmessage = function (ev) {
  var msg = ev.data || {};
  function fail(e) { self.postMessage({ ok: false, e: String(e && e.message || e || "heic") }); }
  try {
    importScripts("../vendor/libheif/libheif.js");
  } catch (e) { fail("load"); return; }
  var base = new URL("../vendor/libheif/", self.location.href).href;
  Promise.resolve(libheif({ locateFile: function (f) { return base + f; } })).then(function (lib) {
    var dec = new lib.HeifDecoder();
    var imgs = dec.decode(new Uint8Array(msg.bytes));
    if (!imgs || !imgs.length) throw new Error("heic");
    var im = imgs[0], w = im.get_width(), h = im.get_height();
    if (!w || !h || w * h > (msg.max || 100e6)) { imgs.forEach(function (x) { x.free(); }); throw new Error("big"); }
    var out = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
    return new Promise(function (ok, no) {
      im.display(out, function (d) {
        imgs.forEach(function (x) { try { x.free(); } catch (e) {} });
        if (d) ok({ w: w, h: h, data: out.data.buffer }); else no(new Error("heic"));
      });
    });
  }).then(function (r) {
    self.postMessage({ ok: true, w: r.w, h: r.h, data: r.data }, [r.data]);
  }, fail);
};
