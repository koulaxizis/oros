// ============================================================
// orOS designkit — assets.js (v1.0.0)
// Images shared by Layout and Atelier, stored ONCE as files on the
// orOS disk (orosFS): /internal/Assets/<sha256>.<jpg|png>. Vault
// Drive syncs them per file, encrypted, like any other file; the
// documents keep only the id (never image bytes in localStorage,
// R30).
//   - import: decoded by the browser as an IMAGE (an SVG goes
//     through <img>, where scripts never run), downscaled to
//     MAX_SIDE (6000 px: 300 ppi up to ~50 cm; keep_full keeps up to
//     FULL_SIDE / FULL_AREA, and a browser that cannot draw that big
//     a canvas gets SAFE_AREA instead), re-encoded (JPEG when opaque, PNG with alpha):
//     metadata and anything that is not pixels is dropped.
//   - get(id): a decoded, cached drawable, or null while the file is
//     missing (not synced yet); onChange() tells the caller when a
//     late file lands.
// Exposes orosDK.assets (browser only).
// ============================================================
(function (root) {
  "use strict";

  var FOLDER = "/internal/Assets";
  var MAX_SIDE = 6000;            // LY-FULL (Γ7): was 3500
  var FULL_SIDE = 16000, FULL_AREA = 120e6;
  var OLD_SIDE = 3500;            // the limit before LY-FULL (LY_SLA.shrunk finds pictures cut to it)
  var SAFE_AREA = 16e6;           // iOS Safari's canvas limit (~16.7 Mpx)

  // Scale factor (≤ 1) for a w×h picture: MAX_SIDE, or with keep_full
  // the original up to FULL_SIDE / FULL_AREA; `area` caps the pixel
  // count (the retry for browsers with small canvases).
  function scaleFor(w, h, opts) {
    var full = !!(opts && opts.keep_full);
    var s = Math.min(1, (full ? FULL_SIDE : MAX_SIDE) / Math.max(w, h));
    var area = Math.min(full ? FULL_AREA : Infinity, (opts && opts.area) || Infinity);
    if (w * h * s * s > area) s = Math.sqrt(area / (w * h));
    return s;
  }
  var ID_RE = /^[0-9a-f]{64}\.(jpg|png)$/;

  function fs() {
    try { return (root.parent && root.parent.orosFS) || root.orosFS || null; }
    catch (e) { return root.orosFS || null; }
  }
  function pathOf(id) { return FOLDER + "/" + id; }

  function hex(buf) {
    var b = new Uint8Array(buf), s = "";
    for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16);
    return s;
  }
  function sha256(blob) {
    return blob.arrayBuffer().then(function (ab) { return root.crypto.subtle.digest("SHA-256", ab); }).then(hex);
  }

  // Blob → HTMLImageElement (works for SVG too; an <img> never runs
  // scripts or loads external resources of an SVG).
  function decode(blob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob), img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("decode")); };
      img.src = url;
    });
  }

  function hasAlpha(ctx, w, h) {
    // sample a grid instead of every pixel (large photos)
    var step = Math.max(1, Math.floor(Math.max(w, h) / 200));
    var data = ctx.getImageData(0, 0, w, h).data;
    for (var y = 0; y < h; y += step) {
      for (var x = 0; x < w; x += step) if (data[(y * w + x) * 4 + 3] < 250) return true;
    }
    return false;
  }

  // LY-LINEART (GL-L5-GAPS 26): line art (a barcode, a logo, a scan of
  // text: at most 256 colours) stays a lossless PNG; a JPEG would blur
  // its edges and add noise between the bars
  function fewColours(ctx, w, h) {
    try {
      var data = ctx.getImageData(0, 0, w, h).data, seen = {}, n = 0;
      for (var i = 0; i < data.length; i += 4) {
        var k = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
        if (!seen[k]) { seen[k] = 1; if (++n > 256) return false; }
      }
      return true;
    } catch (e) { return false; }
  }

  function toBlob(cv, type, q) {
    return new Promise(function (resolve, reject) {
      cv.toBlob(function (b) { if (b) resolve(b); else reject(new Error("encode")); }, type, q);
    });
  }

  // File → { id, w, h, name }. Rejects "decode" for a file that is
  // not an image, "nofs" when the disk is unavailable.
  // opts.keep_full (LY-FULL): keep the original pixels (see scaleFor).
  function importFile(file, opts) {
    var F = fs();
    if (!F) return Promise.reject(new Error("nofs"));
    return decode(file).then(function (img) {
      var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
      if (!w || !h) {            // an SVG without intrinsic size
        w = 1200; h = 1200;
      }
      function draw(o) {
        var s = scaleFor(w, h, o);
        var cw = Math.max(1, Math.round(w * s)), ch = Math.max(1, Math.round(h * s));
        var cv = document.createElement("canvas");
        cv.width = cw; cv.height = ch;
        var ctx = cv.getContext("2d");
        if (!ctx) throw new Error("encode");
        ctx.drawImage(img, 0, 0, cw, ch);
        var alpha = hasAlpha(ctx, cw, ch) || fewColours(ctx, cw, ch);   // LY-LINEART: line art stays PNG
        return toBlob(cv, alpha ? "image/png" : "image/jpeg", 0.92).then(function (b) { return { blob: b, alpha: alpha, cw: cw, ch: ch }; });
      }
      // a canvas too big for this browser fails to draw or encode: once more within SAFE_AREA
      function tryDraw() {
        try { return draw(opts); } catch (e) { return Promise.reject(e); }
      }
      return tryDraw().then(null, function (e) {
        if (w * h * Math.pow(scaleFor(w, h, opts), 2) <= SAFE_AREA) throw e;
        return draw(Object.assign({}, opts, { area: SAFE_AREA }));
      }).then(function (r) {
        var blob = r.blob, alpha = r.alpha, cw = r.cw, ch = r.ch;
        return sha256(blob).then(function (h256) {
          var id = h256 + (alpha ? ".png" : ".jpg");
          var path = pathOf(id);
          return F.stat(path).then(function () { return null; }, function () { return F.write(path, blob); })
            .then(function () {
              cache[id] = { img: null, p: null };
              return loadInto(id, blob).then(function () {
                return { id: id, w: cw, h: ch, ow: w, oh: h, name: String(file.name || "").slice(0, 120) };
              });
            });
        });
      });
    });
  }

  // ---------- Cache ----------
  var cache = {};               // id → { img, p (pending promise), miss }
  var listeners = [];
  function onChange(fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (f) { return f !== fn; }); }; }
  function emit(id) { listeners.forEach(function (fn) { try { fn(id); } catch (e) {} }); }

  function loadInto(id, blob) {
    return decode(blob).then(function (img) {
      cache[id] = { img: img, p: null, miss: false };
      emit(id);
      return img;
    });
  }

  // Drawable or null (starts loading in the background).
  function get(id) {
    if (!ID_RE.test(id || "")) return null;
    var c = cache[id];
    if (c && c.img) return c.img;
    if (!c || (!c.p && !c.miss)) request(id);
    return null;
  }
  function request(id) {
    var F = fs();
    if (!F) return Promise.resolve(null);
    var c = cache[id] = cache[id] || { img: null, p: null, miss: false };
    if (c.img) return Promise.resolve(c.img);
    if (c.p) return c.p;
    c.p = F.read(pathOf(id)).then(function (blob) { return loadInto(id, blob); }, function () {
      cache[id] = { img: null, p: null, miss: true };
      return null;
    });
    return c.p;
  }
  // Retry everything that was missing (e.g. after a Vault sync).
  function retryMissing() {
    Object.keys(cache).forEach(function (id) { if (cache[id].miss) { cache[id].miss = false; request(id); } });
  }
  function isMissing(id) { var c = cache[id]; return !!(c && c.miss); }
  function load(id) { return request(id); }

  // Raw file (packages).
  function blob(id) {
    var F = fs();
    if (!F || !ID_RE.test(id || "")) return Promise.resolve(null);
    return F.read(pathOf(id)).catch(function () { return null; });
  }

  // A file from a package: verified against its name before it is
  // written (the hash IS the id), then decoded once as an image.
  function put(id, b) {
    var F = fs();
    if (!F || !ID_RE.test(id || "")) return Promise.reject(new Error("badid"));
    return sha256(b).then(function (h) {
      if (h + id.slice(64) !== id) throw new Error("hash");
      return decode(b);
    }).then(function () {
      var path = pathOf(id);
      return F.stat(path).then(function () { return null; }, function () { return F.write(path, b); });
    }).then(function () { cache[id] = { img: null, p: null, miss: false }; return id; });
  }

  root.orosDK = root.orosDK || {};
  root.orosDK.assets = {
    FOLDER: FOLDER, MAX_SIDE: MAX_SIDE, FULL_SIDE: FULL_SIDE, FULL_AREA: FULL_AREA, SAFE_AREA: SAFE_AREA, OLD_SIDE: OLD_SIDE, ID_RE: ID_RE, scaleFor: scaleFor,
    importFile: importFile, get: get, load: load, blob: blob, put: put,
    onChange: onChange, retryMissing: retryMissing, isMissing: isMissing, decode: decode, fewColours: fewColours
  };
})(window);
