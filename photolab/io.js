// ============================================================
// orOS Photo Lab — files in and out (v1.0.0)
//   - open a picture (PNG, JPG, WebP, GIF first frame, BMP, AVIF,
//     SVG…) as a new project, or place it as a new layer; the
//     browser decodes it as an IMAGE (an SVG through <img>, where
//     scripts never run), EXIF orientation applied, scaled down to
//     the device limit with a notice
//   - drag and drop, paste (system clipboard pictures or our own)
//   - export PNG / JPG / WebP through orosDialog (R33), or into
//     the shared Pictures folder of the orOS disk (/internal/
//     Pictures, Files shows it; Montage puts its frames there too)
//   - "Use as wallpaper" (parent.orosWallpaper.setImage, this
//     device only)
//   - project thumbnails for the home screen
//   - camera RAW files (raw.js): developed by LibRaw where the
//     browser allows it, else the JPEG preview stored in the file
//   - the orOS file (.orosphoto, package.js + ../bundle.js): the
//     whole project, every layer, mask and setting, in one open ZIP;
//     also from an unzipped folder
// ============================================================
(function () {
  "use strict";

  var PL = window.PL, C = PL.C, st = PL.st;
  var MAX_FILE = 50 * 1024 * 1024;
  var PICTURES = "/internal/Pictures";
  var IMG_EXT = /\.(png|jpe?g|webp|gif|bmp|avif|svg|ico|psd|psb|xcf|ora|kra|orosphoto|dng|cr2|cr3|crw|nef|nrw|arw|srf|sr2|orf|raf|rw2|rwl|pef|srw|x3f|3fr|fff|iiq|erf|kdc|dcr|mrw|mos|mef)$/i;
  var RAW_ACCEPT = ".dng,.cr2,.cr3,.crw,.nef,.nrw,.arw,.srf,.sr2,.orf,.raf,.rw2,.rwl,.pef,.srw,.x3f,.3fr,.fff,.iiq,.erf,.kdc,.dcr,.mrw,.mos,.mef";
  var RAW_MAX = 300 * 1024 * 1024;
  var LAYERED_MAX = 300 * 1024 * 1024;              // a PSD, OpenRaster or Krita file
  function t(k, p) { return PL.t(k, p); }

  function dialogHost() {
    try { return window.orosDialog || (window.parent && window.parent.orosDialog) || null; }
    catch (e) { return window.orosDialog || null; }
  }
  function baseName(n) { return C.cleanName(String(n || "").replace(/\.[a-z0-9]{1,5}$/i, "")) || t("doc.untitled"); }

  // ---------- Decoding ----------
  function viaImg(blob) {
    return new Promise(function (ok, fail) {
      var url = URL.createObjectURL(blob), img = new Image();
      img.onload = function () {
        var w = img.naturalWidth || 1024, h = img.naturalHeight || 1024;
        ok({ src: img, w: w, h: h, done: function () { URL.revokeObjectURL(url); } });
      };
      img.onerror = function () { URL.revokeObjectURL(url); fail(new Error("decode")); };
      img.src = url;
    });
  }
  function source(blob) {
    var svg = /svg/i.test(blob.type || "");
    if (!svg && typeof createImageBitmap === "function") {
      return createImageBitmap(blob, { imageOrientation: "from-image" }).then(function (bm) {
        return { src: bm, w: bm.width, h: bm.height, done: function () { try { bm.close(); } catch (e) {} } };
      }, function () { return viaImg(blob); });
    }
    return viaImg(blob);
  }
  // → Promise<{ w, h, data, scaled }>
  function decode(blob) {
    if (!blob || blob.size > MAX_FILE) return Promise.reject(new Error("big"));
    return source(blob).then(function (s) {
      var fit = C.fitSize(s.w, s.h, PL.limits);
      var c = PL.view.canvas(fit.w, fit.h), g = c.getContext("2d");
      g.imageSmoothingQuality = "high";
      g.drawImage(s.src, 0, 0, fit.w, fit.h);
      s.done();
      var d = g.getImageData(0, 0, fit.w, fit.h);
      c.width = c.height = 0;
      return { w: fit.w, h: fit.h, data: d.data, scaled: fit.scaled };
    });
  }
  function kindOf(file) {
    var n = String(file && file.name || "");
    if (/\.ps[db]$/i.test(n) || /photoshop/i.test(file.type || "")) return "psd";
    if (/\.ora$/i.test(n) || /openraster/i.test(file.type || "")) return "ora";
    if (/\.kra$/i.test(n) || /x-krita/i.test(file.type || "")) return "kra";
    if (/\.xcf$/i.test(n) || /x-xcf/i.test(file.type || "")) return "xcf";
    if (PL.RAW.isRaw(n)) return "raw";
    return "";
  }
  // An .orosphoto (by its first bytes or its name) always opens as a
  // new project; anything else goes the picture way.
  function openPictureFile(file, asLayer) {
    return isPackageFile(file).then(function (yes) {
      return yes ? openPackageFile(file) : openPictureOnly(file, asLayer);
    });
  }
  function openPictureOnly(file, asLayer) {
    var kind = kindOf(file);
    if (kind === "raw") return openRaw(file, asLayer);
    if (kind) return openLayered(file, kind);
    PL.busy(true);
    return decode(file).then(function (img) {
      PL.busy(false);
      if (img.scaled) PL.toast(t("msg.scaled", { w: img.w, h: img.h }));
      if (asLayer && st.doc) PL.ops.pasteImage(img, null, null, baseName(file.name));
      else return PL.closeProject(true).then(function () { PL.newFromImage(img, baseName(file.name)); st.lensSrc = file; return metaFrom(file); });
    }, function (e) {
      PL.busy(false);
      PL.toast(t(e && e.message === "big" ? "msg.tooBig" : "msg.notPicture"));
    });
  }
  function openPicture(asLayer) {
    var dlg = dialogHost();
    var p = dlg && typeof dlg.openFile === "function" ? dlg.openFile("image/*,.psd,.psb,.xcf,.ora,.kra,.orosphoto,application/x-oros-photo," + RAW_ACCEPT) : Promise.resolve(null);
    if (!dlg) PL.toast(t("msg.noDialogs"));
    return p.then(function (f) { if (f) return openPictureFile(f, asLayer); });
  }
  // A Lightroom / Camera Raw preset (.xmp) → adjustment layers
  // (xmp.js), above the active layer, as one undo step.
  function openLrPreset() {
    if (!st.doc) return Promise.resolve();
    var dlg = dialogHost();
    if (!dlg || typeof dlg.openFile !== "function") { PL.toast(t("msg.noDialogs")); return Promise.resolve(); }
    return dlg.openFile(".xmp,application/rdf+xml").then(function (f) {
      if (!f) return;
      if (f.size > 2 * 1024 * 1024) { PL.toast(t("msg.xmpBad")); return; }
      return f.text().then(function (text) {
        var res;
        try { res = PL.XMP.parse(text); } catch (e) { PL.toast(t("msg.xmpBad")); return; }
        var name = res.name || baseName(f.name);
        if (!res.layers.length) { PL.toast(t("msg.xmpEmpty", { name: name })); return; }
        var n = PL.ops.addAdjLayers(res.layers, t("step.lrPreset"), name);
        if (!n) return;
        PL.toast(t("msg.xmpDone", { name: name, n: n }) + (res.skipped.length ? " " + t("msg.xmpSkipped", { n: res.skipped.length }) : ""));
      });
    }).catch(function () { PL.toast(t("msg.xmpBad")); });
  }
  // PRF-3: a colour look from a .cube file (numbers only) → the look's
  // dialog with its amount and a live preview.
  function openCube() {
    if (!st.doc) return Promise.resolve();
    var dlg = dialogHost();
    if (!dlg || typeof dlg.openFile !== "function") { PL.toast(t("msg.noDialogs")); return Promise.resolve(); }
    return dlg.openFile(".cube,text/plain").then(function (f) {
      if (!f) return;
      if (f.size > 16 * 1024 * 1024) { PL.toast(t("msg.cubeBad")); return; }
      return f.text().then(function (text) {
        var lut = PL.A.parseCube(text);
        if (!lut) { PL.toast(t("msg.cubeBad")); return; }
        PL.cubeDialog(lut, baseName(f.name));
      });
    }).catch(function () { PL.toast(t("msg.cubeBad")); });
  }
  // PRF-3: an orOS look saved as a .cube file for other programs.
  function saveCube(id, title) {
    var text = PL.A.lookCube(PL.FX, id, 33, title);
    var dlg = dialogHost();
    if (!text) return Promise.resolve();
    if (!dlg || typeof dlg.saveFile !== "function") { PL.toast(t("msg.noDialogs")); return Promise.resolve(); }
    var name = (C.cleanName(String(title || id)) || id) + ".cube";
    return dlg.saveFile({ blob: new Blob([text], { type: "text/plain" }), filename: name, mime: "text/plain",
                          types: [{ description: "Cube LUT", accept: { "text/plain": [".cube"] } }] })
      .then(function (r) { if (r && r.ok) PL.toast(t("msg.cubeSaved", { name: name })); }, function () { PL.toast(t("msg.exportFail")); });
  }
  // A picture already on the orOS disk (e.g. Montage's frame grab).
  // back: { app, key } (C.normBack) = the app that asked for the edit;
  // "Done" sends the picture back there (sendBack).
  // G-S1 (STUDIO-DAW): a picture of an orOS Drive folder that is in the
  // cloud only on this device, downloaded first (vault cloudBlob).
  // → Promise<Blob | null>
  function cloudBlob(path) {
    var V = null;
    try { V = window.parent && window.parent !== window ? window.parent.orosVault : null; } catch (e) { V = null; }
    return V && typeof V.cloudBlob === "function" ? Promise.resolve(V.cloudBlob(path)) : Promise.resolve(null);
  }
  function openDiskPath(path, back) {
    var fs = PL.fs();
    if (!fs || typeof path !== "string" || path.indexOf("/internal/") !== 0 || path.indexOf("..") >= 0 || !IMG_EXT.test(path)) {
      PL.toast(t("msg.openFail")); return Promise.resolve();
    }
    return Promise.resolve(fs.read(path)).then(function (b) { return b || cloudBlob(path); }, function () { return cloudBlob(path); }).then(function (b) {
      if (!b) throw new Error("nofile");
      var name = path.split("/").pop();
      var type = /\.svg$/i.test(name) ? "image/svg+xml" : (b.type || "");
      return openPictureFile(new File([b], name, { type: type }), false);
    }).then(function () {
      if (back && st.doc) { st.doc.bk = back; PL.emit("doc"); PL.changed(); }
    }).catch(function () { PL.toast(t("msg.openFail")); });
  }

  // ---------- Camera RAW ----------
  // raw.js result → { w, h, data, scaled } within this device's limits
  // (target: an exact size instead, e.g. for a batch).
  function rawPixels(r, target) {
    var fit = target ? { w: target.w, h: target.h, scaled: target.w !== r.w || target.h !== r.h } : C.fitSize(r.w, r.h, PL.limits);
    if (r.img && !fit.scaled) return { w: r.w, h: r.h, data: r.img.data, scaled: false };
    var src = r.canvas;
    if (!src) {
      src = PL.view.canvas(r.w, r.h);
      src.getContext("2d").putImageData(new ImageData(r.img.data, r.w, r.h), 0, 0);
    }
    var c = PL.view.canvas(fit.w, fit.h), g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(src, 0, 0, fit.w, fit.h);
    src.width = src.height = 0;
    var d = g.getImageData(0, 0, fit.w, fit.h);
    c.width = c.height = 0;
    return { w: fit.w, h: fit.h, data: d.data, scaled: fit.scaled };
  }
  function openRaw(file, asLayer) {
    if (file.size > RAW_MAX) { PL.toast(t("msg.rawBig")); return Promise.resolve(); }
    PL.busy(true);
    PL.toast(t("msg.rawDeveloping"));
    // Phones develop at half size: a quarter of the memory.
    return PL.RAW.decode(file, { half: PL.phone }).then(function (r) {
      var img = rawPixels(r);
      PL.busy(false);
      var notes = [];
      if (r.via === "preview") notes.push(t("msg.rawPreview", { w: r.w, h: r.h }));
      if (img.scaled) notes.push(t("msg.scaled", { w: img.w, h: img.h }));
      if (notes.length) PL.toast(notes.join(" "));
      if (asLayer && st.doc) PL.ops.pasteImage(img, null, null, baseName(file.name));
      else return PL.closeProject(true).then(function () { PL.newFromImage(img, baseName(file.name)); st.lensSrc = file; });
    }, function () {
      PL.busy(false);
      PL.toast(t("msg.rawFail"));
    });
  }

  // ---------- Bridge back (Atelier "Edit picture") ----------
  // The finished picture becomes a new asset, /internal/Assets/
  // <sha256>.png (Atelier's naming: the hash is the name, so nothing
  // is ever overwritten), then __orosOpenAt(bk.app, { editedPicture:
  // { key, path, w, h } }) tells the app that asked. The project stays
  // in Photo Lab for later changes.
  function hex(buf) {
    var b = new Uint8Array(buf), s = "";
    for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16);
    return s;
  }
  function sendBack() {
    var bk = st.doc && st.doc.bk, fs = PL.fs();
    if (!bk) return Promise.resolve(false);
    if (!fs) { PL.toast(t("msg.noDisk")); return Promise.resolve(false); }
    var d = st.doc, c = PL.view.flatten(null, 1), blob = null, path = null;
    PL.busy(true);
    return new Promise(function (res) { c.toBlob(res, "image/png"); }).then(function (b) {
      c.width = c.height = 0;
      if (!b) throw new Error("png");
      blob = b;
      return b.arrayBuffer().then(function (ab) { return crypto.subtle.digest("SHA-256", ab); });
    }).then(function (h) {
      path = "/internal/Assets/" + hex(h) + ".png";
      return fs.stat(path).catch(function () { return fs.write(path, blob); });
    }).then(function () {
      PL.busy(false);
      var w = null;
      try { w = window.parent; } catch (e) {}
      if (!w || w === window || typeof w.__orosOpenAt !== "function") { PL.toast(t("msg.noBridge")); return false; }
      w.__orosOpenAt(bk.app, { editedPicture: { key: bk.key, path: path, w: d.w, h: d.h } });
      return true;
    }).catch(function () { PL.busy(false); PL.toast(t("msg.exportFail")); return false; });
  }

  // ---------- Layered files (PSD, OpenRaster, Krita) ----------
  // Krita (.kra, ora.js readKra): 8-bit RGBA paint layers come as
  // pixels; anything else opens as the file's merged picture, one
  // layer, with a notice.
  // Always a new project. Too big for this device: every layer is
  // scaled with the canvas (one notice). Over the layer limit: the
  // lowest layers are merged into one, so the picture looks the same.
  function openLayered(file, kind) {
    if (file.size > LAYERED_MAX) { PL.toast(t("msg.layeredBig")); return Promise.resolve(); }
    PL.busy(true);
    return file.arrayBuffer().then(function (buf) {
      var bytes = new Uint8Array(buf);
      if (kind === "psd" || kind === "xcf") return PL.job(kind, { bytes: bytes, o: { maxPixels: PL.phone ? PL.limits.area * 2 : 120e6 } });
      if (kind === "kra") return PL.ORA.readKra(bytes, window.AtelierZip, { maxPixels: PL.phone ? PL.limits.area * 2 : 120e6 }).then(oraPixels);
      return PL.ORA.read(bytes, window.AtelierZip).then(oraPixels);
    }).then(function (r) {
      var layers = r.layers;
      if (!layers.length && r.merged) layers = [{ name: t("layer.bg"), x: 0, y: 0, img: r.merged, op: 100, bl: "normal", vis: 1 }];
      if (!layers.length) throw new Error("empty");
      var fit = C.fitSize(r.w, r.h, PL.limits);
      if (fit.scaled) layers = scaleLayers(layers, fit.w / r.w);
      layers = capLayers(layers);
      return PL.closeProject(true).then(function () {
        PL.busy(false);
        PL.newFromLayers(fit.w, fit.h, baseName(file.name), layers, r.groups);
        var notes = [];
        if (fit.scaled) notes.push(t("msg.scaled", { w: fit.w, h: fit.h }));
        if (r.notes) {                                       // a PSD: what came over, in a window
          if (layers.capped) notes.push(t("msg.layeredMerged", { n: C.MAX_LAYERS }));
          psdReport(file.name, layers, r, notes);
          return;
        }
        var sk = r.skipped || {};
        if (sk.flat) notes.push(t("msg.kraFlat"));           // a Krita file opened flat: nothing else to say
        else {
          if (sk.groups || sk.masks) notes.push(t("msg.layeredFlat"));
          if (sk.empty || sk.missing || sk.other) notes.push(t("msg.layeredSkipped"));
        }
        if (sk.blends) notes.push(t("msg.layeredBlend"));
        if (layers.capped) notes.push(t("msg.layeredMerged", { n: C.MAX_LAYERS }));
        if (notes.length) PL.toast(notes.join(" "));
      });
    }).catch(function (e) {
      PL.busy(false);
      var m = e && e.message || "";
      PL.toast(t(m === "psd-mode" ? "msg.psdMode" : m === "psd-big" || m === "xcf-big" ? "msg.layeredBig" : m === "psd-zip" ? "msg.psdZip" : "msg.layeredFail"));
    });
  }
  // What a PSD brought: what stays editable (a toast when nothing else
  // needs saying), else a window listing what became pixels, what was
  // set as close as Photo Lab allows and what was left out, with the
  // layers' names.
  var PSD_LINES = ["text", "smart", "adjApprox", "adjLost", "fxApprox", "fxLost", "fillApprox", "fillLost", "fillFx",
    "clip", "clipAdj", "clipLost", "groups", "groupBlend", "groupFx", "blend", "blendIf", "vmaskLost", "artboard",
    "empty", "cmyk", "hdr", "duotone"];
  var FX_LOST = ["bevel", "innerShadow", "satin", "gradientOverlay", "patternOverlay"];
  function psdReport(fileName, layers, r, extra) {
    var n = r.notes || {}, names = r.names || {};
    var kept = { mk: 0, adj: 0, fx: 0 };
    layers.forEach(function (L) { if (L.mk) kept.mk++; if (L.k === "adj") kept.adj++; if (L.fx) kept.fx++; });
    var keptText = t("psd.kept", { layers: layers.length, masks: kept.mk, adj: kept.adj, fx: kept.fx });
    var lines = extra.slice();
    function who(k) { return names[k] && names[k].length ? " " + t("psd.names", { list: names[k].join(", ") }) : ""; }
    PSD_LINES.forEach(function (k) { if (n[k]) lines.push(t("psd." + k) + who(k)); });
    FX_LOST.forEach(function (k) { if (n["fx_" + k]) lines.push(t("psd.fxGone", { style: t("psd.fx." + k) }) + who("fx_" + k)); });
    if (!lines.length) { PL.toast(keptText); return; }
    var list = document.createElement("ul");
    list.className = "psd-notes";
    lines.forEach(function (x) { var li = document.createElement("li"); li.textContent = x; list.appendChild(li); });
    var p = document.createElement("p");
    p.textContent = keptText;
    PL.dialog({ title: t("psd.title", { name: baseName(fileName) }), ok: null, body: [p, list] });
  }
  // OpenRaster layers are PNGs: decoded by the browser, one by one.
  // Krita layers come as pixels already (L.img).
  function oraPixels(r) {
    var out = [], chain = Promise.resolve();
    r.layers.forEach(function (L) {
      chain = chain.then(function () {
        if (L.img) {
          if (L.img.w * L.img.h > PL.limits.area) throw new Error("psd-big");
          out.push({ name: L.name, x: L.x, y: L.y, op: L.op, bl: L.bl, vis: L.vis, g: L.g, img: L.img });
          return;
        }
        return source(new Blob([L.png], { type: "image/png" })).then(function (s) {
          if (s.w * s.h > PL.limits.area) { s.done(); throw new Error("psd-big"); }
          out.push({ name: L.name, x: L.x, y: L.y, op: L.op, bl: L.bl, vis: L.vis, g: L.g, img: pixelsOf(s) });
        });
      });
    });
    return chain.then(function () {
      if (out.length || !r.merged) return { w: r.w, h: r.h, layers: out, groups: r.groups, merged: null, skipped: r.skipped };
      return source(new Blob([r.merged], { type: "image/png" })).then(function (s) {
        return { w: r.w, h: r.h, layers: [], merged: pixelsOf(s), skipped: r.skipped };
      });
    });
  }
  function pixelsOf(s) {
    var c = PL.view.canvas(s.w, s.h), g = c.getContext("2d");
    g.drawImage(s.src, 0, 0);
    s.done();
    var d = g.getImageData(0, 0, s.w, s.h).data;
    c.width = c.height = 0;
    return { w: s.w, h: s.h, data: d };
  }
  function scaleLayers(layers, k) {
    return layers.map(function (L) {
      var o = { name: L.name, x: Math.round(L.x * k), y: Math.round(L.y * k), op: L.op, bl: L.bl, vis: L.vis, g: L.g };
      if (L.k === "adj") { o.k = "adj"; o.aj = L.aj; o.x = 0; o.y = 0; }
      else {
        var w = Math.max(1, Math.round(L.img.w * k)), h = Math.max(1, Math.round(L.img.h * k));
        o.img = PL.R.resize(L.img, w, h);
      }
      if (L.fx) o.fx = L.fx;
      if (L.mk) {
        var m = L.mk, mw = Math.max(1, Math.round(m.img.w * k)), mh = Math.max(1, Math.round(m.img.h * k));
        var g = PL.R.resize(greyRgba(m.img), mw, mh), d = new Uint8Array(mw * mh);
        for (var i = 0; i < d.length; i++) d[i] = g.data[i * 4];
        o.mk = { x: Math.round(m.x * k), y: Math.round(m.y * k), img: { w: mw, h: mh, data: d }, bg: m.bg, on: m.on };
      }
      return o;
    });
  }
  function greyRgba(g) {
    var d = new Uint8ClampedArray(g.w * g.h * 4);
    for (var i = 0; i < g.w * g.h; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = g.data[i]; d[i * 4 + 3] = 255; }
    return { w: g.w, h: g.h, data: d };
  }
  function maskVal(m, x, y) {
    var gx = x - m.x, gy = y - m.y;
    return gx < 0 || gy < 0 || gx >= m.img.w || gy >= m.img.h ? m.bg : m.img.data[gy * m.img.w + gx];
  }
  function capLayers(layers) {
    if (layers.length <= C.MAX_LAYERS) return layers;
    var n = layers.length - C.MAX_LAYERS + 1, low = layers.slice(0, n);
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    low.forEach(function (L) {
      if (!L.vis || !L.img) return;
      x0 = Math.min(x0, L.x); y0 = Math.min(y0, L.y);
      x1 = Math.max(x1, L.x + L.img.w); y1 = Math.max(y1, L.y + L.img.h);
    });
    var merged = { name: t("layer.merged"), x: 0, y: 0, op: 100, bl: "normal", vis: 1, img: { w: 1, h: 1, data: new Uint8ClampedArray(4) } };
    if (x1 > x0) {
      var c = PL.view.canvas(x1 - x0, y1 - y0), g = c.getContext("2d"), tmp = PL.view.canvas(1, 1);
      low.forEach(function (L) {
        if (!L.vis) return;
        if (L.k === "adj") {                             // an adjustment changes what is below it
          var all = g.getImageData(0, 0, c.width, c.height), before = new Uint8ClampedArray(all.data);
          PL.A.run({ w: c.width, h: c.height, data: all.data }, L.aj.id, L.aj.p);
          for (var j = 0; j < before.length; j += 4) {
            var mv = L.mk && L.mk.on ? maskVal(L.mk, x0 + (j / 4) % c.width, y0 + Math.floor(j / 4 / c.width)) / 255 : 1, k = mv * L.op / 100;
            for (var q = 0; q < 3; q++) all.data[j + q] = Math.round(before[j + q] + (all.data[j + q] - before[j + q]) * k);
          }
          g.putImageData(all, 0, 0);
          return;
        }
        var px = L.img.data;
        if (L.mk && L.mk.on) {
          px = new Uint8ClampedArray(px);
          for (var yy = 0; yy < L.img.h; yy++) for (var xx = 0; xx < L.img.w; xx++) {
            var a = (yy * L.img.w + xx) * 4 + 3;
            px[a] = Math.round(px[a] * maskVal(L.mk, L.x + xx, L.y + yy) / 255);
          }
        }
        tmp.width = L.img.w; tmp.height = L.img.h;
        tmp.getContext("2d").putImageData(new ImageData(px, L.img.w, L.img.h), 0, 0);
        window.PhotoLab.blendx.drawOver(g, tmp, L.x - x0, L.y - y0, L.op / 100, L.bl, C.blendOp(L.bl), null,
          function (x, y) { return [x + x0, y + y0]; });
      });
      merged.x = x0; merged.y = y0;
      merged.img = { w: c.width, h: c.height, data: g.getImageData(0, 0, c.width, c.height).data };
      c.width = c.height = tmp.width = tmp.height = 0;
    }
    var out = [merged].concat(layers.slice(n));
    out.capped = true;
    return out;
  }

  // ---------- Clipboard ----------
  var clip = null;              // our own: { img, x, y }
  function setClipboard(img, x, y) {
    clip = { img: { w: img.w, h: img.h, data: new Uint8ClampedArray(img.data) }, x: x, y: y };
    // Also to the system clipboard as PNG, where the browser allows it.
    try {
      if (navigator.clipboard && navigator.clipboard.write && typeof ClipboardItem === "function") {
        var c = PL.view.canvas(img.w, img.h);
        c.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(img.data), img.w, img.h), 0, 0);
        var blob = new Promise(function (ok) { c.toBlob(function (b) { ok(b); }, "image/png"); });
        navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]).catch(function () {});
      }
    } catch (e) {}
    PL.toast(t("msg.copied"));
  }
  function pasteOwn() {
    if (!clip) { PL.toast(t("msg.clipEmpty")); return; }
    PL.ops.pasteImage({ w: clip.img.w, h: clip.img.h, data: new Uint8ClampedArray(clip.img.data) }, clip.x, clip.y);
  }
  function pasteBlob(b) {
    PL.busy(true);
    decode(b).then(function (img) {
      PL.busy(false);
      // Our own copy came back through the system clipboard: keep its place.
      if (clip && clip.img.w === img.w && clip.img.h === img.h) PL.ops.pasteImage(img, clip.x, clip.y);
      else PL.ops.pasteImage(img, null, null);
    }, function () { PL.busy(false); PL.toast(t("msg.notPicture")); });
  }
  function pasteFromMenu() {
    if (navigator.clipboard && navigator.clipboard.read) {
      navigator.clipboard.read().then(function (items) {
        for (var i = 0; i < items.length; i++) {
          var type = items[i].types.filter(function (x) { return /^image\//.test(x); })[0];
          if (type) return items[i].getType(type).then(pasteBlob);
        }
        pasteOwn();
      }, pasteOwn);
    } else pasteOwn();
  }

  // ---------- orOS file (.orosphoto) ----------
  // The project as an orOS bundle (../bundle.js, docs/oros-bundle.md;
  // the model ↔ content.json mapping is package.js): layers, masks,
  // adjustment layers, text, shapes, styles, guides and saved
  // selections as they are, each owner's pixels as a lossless PNG in
  // media/, preview/image.png = the flattened picture, plus a
  // thumbnail. Opening one ALWAYS makes a new project with fresh ids
  // (core.js normDoc decides what is kept).
  var PKG_MIME = "application/x-oros-photo";
  function pkgReady() { return !!(window.OrosBundle && PL.PKG); }
  function canvasPng(c) {
    return new Promise(function (ok, fail) {
      c.toBlob(function (b) {
        c.width = c.height = 0;
        if (!b) { fail(new Error("png")); return; }
        b.arrayBuffer().then(function (x) { ok(new Uint8Array(x)); }, fail);
      }, "image/png");
    });
  }
  // AI-MARK-2: the project keeps L.ai per layer; with a visible AI layer
  // the preview image.png and the thumbnail carry the XMP mark too.
  function renderPackage() {
    var d = st.doc, built = null, image = null, IA = null;
    return iaIfAI().then(function (ia) {
      IA = ia;
      return PL.PKG.build(d, st.surfaces, PL.T, window.OrosBundle.sha256);
    }).then(function (b) {
      built = b;
      return canvasPng(PL.view.flatten(null, 1));
    }).then(function (png) {
      image = markPng(IA, png);
      var k = 512 / Math.max(d.w, d.h);
      return k >= 1 ? image : canvasPng(PL.view.flatten(null, k)).then(function (th) { return markPng(IA, th); });      // small pictures: the picture is the thumbnail
    }).then(function (thumb) {
      return window.OrosBundle.writeBlob({
        mime: PKG_MIME, app: "photolab", schema: "photolab/1", content: built.content,
        meta: { title: d.name, modified: d.m || undefined, id: d.id, language: PL.LANG, generator: "orOS Photo Lab" },
        media: built.media, thumbnail: thumb, date: new Date(),
        preview: [{ name: "image.png", data: image, type: "image/png" }]
      });
    });
  }
  function isPackageFile(f) {
    if (!pkgReady() || !f || typeof f.slice !== "function") return Promise.resolve(false);
    var named = /\.orosphoto$/i.test(String(f.name || ""));
    return f.slice(0, 128).arrayBuffer().then(function (ab) {
      return window.OrosBundle.sniff(new Uint8Array(ab)) === PKG_MIME || named;
    }, function () { return named; });
  }
  function packageFail(e) {
    PL.busy(false);
    if (window.console) console.error("[orOS] photolab bundle open failed:", e);
    PL.toast(t(e && e.code === "newer" ? "msg.orosNewer" : "msg.orosBad"));
    return false;
  }
  // A read bundle (file or folder) → a new project.
  function applyPackage(r) {
    var res = PL.PKG.parse(r && r.content, C, { now: Date.now(), name: t("doc.untitled") });
    var fit = C.fitSize(res.doc.w, res.doc.h, PL.limits);
    if (fit.scaled) { PL.busy(false); PL.toast(t("msg.orosBig", { w: res.doc.w, h: res.doc.h })); return false; }
    var surfaces = {}, missing = 0, chain = Promise.resolve();
    res.pieces.forEach(function (p) {
      chain = chain.then(function () {
        var m = r.media && r.media[p.key];
        if (!m) { missing++; return; }
        return (m.bytes ? Promise.resolve(m.bytes) : m.blob.arrayBuffer().then(function (x) { return new Uint8Array(x); })).then(function (bytes) {
          // Our own PNGs read exactly; another program's through the browser.
          return PL.PKG.decodePng(bytes).catch(function () {
            return source(new Blob([bytes], { type: "image/png" })).then(pixelsOf);
          });
        }).then(function (img) {
          if (img.w !== p.w || img.h !== p.h) { missing++; return; }
          var s = surfaces[p.sid] || (surfaces[p.sid] = PL.T.create());
          PL.T.writeRect(s, p.x, p.y, img);
        }, function () { missing++; });
      });
    });
    return chain.then(function () {
      return PL.closeProject(true);
    }).then(function () {
      PL.busy(false);
      PL.newFromDoc(res.doc, surfaces);
      if (missing) PL.toast(t("msg.orosMissing", { n: missing }));
      return true;
    });
  }
  function openPackageFile(f) {
    PL.busy(true);
    return window.OrosBundle.read(f, { mime: PKG_MIME, big: true })
      .then(applyPackage).then(null, packageFail);
  }
  function openPackageFolder() {
    if (!pkgReady()) return Promise.resolve(false);
    return window.OrosBundle.pickFolder().then(function (files) {
      if (!files) return false;
      PL.busy(true);
      return window.OrosBundle.readFolder(files, { mime: PKG_MIME }).then(applyPackage);
    }).then(null, packageFail);
  }

  // ---------- Export ----------
  var MIME = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", psd: "image/vnd.adobe.photoshop", ora: "image/openraster", orosphoto: PKG_MIME,
               avif: "image/avif", pngs: "image/png", cmykjpg: "image/jpeg", cmyktif: "image/tiff" };
  var LAYERED = { psd: 1, ora: 1 };
  // IMG-ENC (image tools P5): AVIF, a smaller PNG and print CMYK (JPEG,
  // TIFF with the Coated FOGRA39 profile) through ../imgenc.js, loaded
  // on first use. An AI picture never goes as AVIF: that file cannot
  // carry the AI mark yet. A TIFF carries it (and the picture
  // information) as XMP in the file.
  var encP = null;
  function imgEnc() {
    if (window.orosImgEnc) return Promise.resolve(window.orosImgEnc);
    if (!encP) {
      encP = new Promise(function (res, rej) {
        var sc = document.createElement("script");
        sc.src = "../imgenc.js";
        sc.onload = function () { if (window.orosImgEnc) res(window.orosImgEnc); else rej(new Error("load")); };
        sc.onerror = function () { rej(new Error("load")); };
        document.head.appendChild(sc);
      });
      encP.catch(function () { encP = null; });
    }
    return encP;
  }
  var ENC = { avif: 1, pngs: 1, cmykjpg: 1, cmyktif: 1 };
  var EXT = { pngs: "png", cmykjpg: "jpg", cmyktif: "tif" };
  function extOf(fmt) { return EXT[fmt] || fmt; }
  function tifXmp() {
    var f = metaFields(), any = Object.keys(f).some(function (k) { return f[k]; });
    return Promise.all([iaIfAI(), any ? imgMeta().catch(function () { return null; }) : null]).then(function (r) {
      var x = r[0] ? r[0].xmpPacket(AI_INFO) : "";
      if (r[1]) x = r[1].merge(x, r[1].clean(f));
      return x || null;
    });
  }
  function renderEnc(fmt, q, scale) {
    if (fmt === "avif" && aiOn()) return Promise.reject(new Error("aiAvif"));
    var c = PL.view.flatten(null, scale);
    return Promise.all([imgEnc(), fmt === "cmyktif" ? tifXmp() : null]).then(function (r) {
      return r[0].encodeCanvas(c, fmt, q, { xmp: r[1] });
    }).then(function (b) { c.width = c.height = 0; return b; }, function (e) { c.width = c.height = 0; throw e; });
  }
  function render(fmt, q, scale) {
    if (ENC[fmt]) return renderEnc(fmt, q, scale);
    var c = PL.view.flatten(null, scale);
    if (fmt === "jpg") {                                  // JPEG has no transparency: white below
      var w = PL.view.canvas(c.width, c.height), g = w.getContext("2d");
      g.fillStyle = "#ffffff"; g.fillRect(0, 0, w.width, w.height); g.drawImage(c, 0, 0);
      c.width = c.height = 0; c = w;
    }
    return new Promise(function (ok) {
      c.toBlob(function (b) { c.width = c.height = 0; ok(b); }, MIME[fmt], q);
    });
  }
  function fileName(ext) {
    return (C.cleanName(st.doc.name).replace(/[\\\/:*?"<>|]+/g, "-") || "picture") + "." + ext;
  }
  // ---------- Layered export (PSD, OpenRaster) ----------
  // The doc's groups as the files' list: [{ name, vis, op, bl, open, p:
  // parent index }], at = { group id: index }.
  function groupIndex(d) {
    var at = {}, list = [];
    (d.gr || []).forEach(function (G, i) { at[G.id] = i; });
    (d.gr || []).forEach(function (G) {
      list.push({ name: G.name, vis: G.vis, op: G.op, bl: G.bl, open: G.open, p: G.p && at[G.p] != null ? at[G.p] : null });
    });
    return { at: at, list: list };
  }
  // Every layer as { name, x, y, img, op, bl, vis } (text and shapes
  // as their pixels), trimmed to its content, bottom → top.
  // keepMasks (PSD): a picture layer's mask goes as a mask, so it stays
  // editable in Photoshop, GIMP and Photopea.
  function layerPixels(keepMasks) {
    var gi = groupIndex(st.doc);
    return st.doc.layers.map(function (L) {
      var o = { name: L.name, op: L.op, bl: L.bl, vis: L.vis, x: L.x, y: L.y, img: { w: 0, h: 0, data: new Uint8ClampedArray(0) } };
      if (L.g && gi.at[L.g] != null) o.g = gi.at[L.g];
      if (keepMasks && L.k === "raster" && L.mk && !L.fx) {
        var ps = PL.surface(L.id), pb = PL.T.contentBounds(ps);
        if (pb) { o.x = L.x + pb.x; o.y = L.y + pb.y; o.img = PL.T.readRect(ps, pb.x, pb.y, pb.w, pb.h); }
        o.mk = maskPlane(L);
        return o;
      }
      // Masks, styles and adjustment layers go baked into pixels
      // (cut to the canvas).
      if (L.mk || L.fx || L.k === "adj") {
        var d = st.doc, c = PL.view.renderLayer(L);
        var px = { w: d.w, h: d.h, data: c.getContext("2d").getImageData(0, 0, d.w, d.h).data };
        c.width = c.height = 0;
        var r = PL.R.trimRect(px);
        if (r) { o.x = r.x; o.y = r.y; o.img = PL.R.crop(px, r); }
        else { o.x = 0; o.y = 0; }
        return o;
      }
      if (L.k !== "raster") {
        var v = PL.ops.vectorPixels(L);
        o.x = v.x; o.y = v.y; o.img = v.img;
        return o;
      }
      var s = PL.surface(L.id), b = PL.T.contentBounds(s);
      if (b) { o.x = L.x + b.x; o.y = L.y + b.y; o.img = PL.T.readRect(s, b.x, b.y, b.w, b.h); }
      return o;
    });
  }
  // The painted part of a layer mask as grey (canvas pixels), the rest bg.
  function maskPlane(L) {
    var mk = L.mk, ms = PL.surface(mk.id), b = ms && PL.T.contentBounds(ms);
    if (!b) return { x: 0, y: 0, img: { w: 1, h: 1, data: new Uint8Array([mk.bg]) }, bg: mk.bg, on: mk.on };
    var px = PL.T.readRect(ms, b.x, b.y, b.w, b.h), n = b.w * b.h, d = new Uint8Array(n);
    for (var i = 0; i < n; i++) { var a = px.data[i * 4 + 3]; d[i] = Math.round((px.data[i * 4] * a + mk.bg * (255 - a)) / 255); }
    return { x: L.x + b.x, y: L.y + b.y, img: { w: b.w, h: b.h, data: d }, bg: mk.bg, on: mk.on };
  }
  function pngOf(img) {
    var c = PL.view.canvas(Math.max(1, img.w), Math.max(1, img.h));
    if (img.w && img.h) c.getContext("2d").putImageData(new ImageData(img.data, img.w, img.h), 0, 0);
    return new Promise(function (ok, fail) {
      c.toBlob(function (b) {
        c.width = c.height = 0;
        if (!b) { fail(new Error("png")); return; }
        b.arrayBuffer().then(function (x) { ok(new Uint8Array(x)); }, fail);
      }, "image/png");
    });
  }
  function renderLayered(fmt) {
    return iaIfAI().then(function (IA) { return renderLayeredWith(fmt, IA); });
  }
  // IA set: the PSD gets the XMP as image resource 1060; in an ORA every
  // AI layer's PNG, the merged image and the thumbnail carry it.
  function renderLayeredWith(fmt, IA) {
    var d = st.doc, layers = layerPixels(fmt === "psd");
    var mc = PL.view.flatten(null, 1), merged = { w: d.w, h: d.h, data: mc.getContext("2d").getImageData(0, 0, d.w, d.h).data };
    mc.width = mc.height = 0;
    if (fmt === "psd") {
      var pd = { w: d.w, h: d.h, layers: layers, groups: groupIndex(d).list, merged: merged };
      if (IA) pd.xmp = IA.xmpPacket(AI_INFO);
      return PL.job("psdWrite", { doc: pd }).then(function (bytes) {
        return new Blob([bytes], { type: MIME.psd });
      });
    }
    var k = Math.min(1, 256 / Math.max(d.w, d.h));
    var out = { w: d.w, h: d.h, layers: [], groups: groupIndex(d).list }, chain = Promise.resolve();
    layers.forEach(function (L, i) {
      var src = d.layers[i];
      chain = chain.then(function () { return pngOf(L.img); }).then(function (png) {
        if (src && src.ai) png = markPng(IA, png);
        out.layers.push({ name: L.name, x: L.img.w ? L.x : 0, y: L.img.w ? L.y : 0, op: L.op, bl: L.bl, vis: L.vis, g: L.g, png: png });
      });
    });
    return chain.then(function () { return pngOf(merged); }).then(function (png) {
      out.merged = markPng(IA, png);
      return pngOf(PL.R.resize(merged, d.w * k, d.h * k));
    }).then(function (thumb) {
      out.thumb = markPng(IA, thumb);
      return new Blob([PL.ORA.write(out)], { type: MIME.ora });
    });
  }

  // AI-MARK (EU AI Act art. 50(2)): a PNG / JPEG / WebP of a picture with
  // layers an AI made or redrew says so in its XMP (imgai.js markBlob,
  // loaded here when the AI was used in an earlier session).
  var iaP = null;
  function imageAI() {
    if (window.OrosImageAI) return Promise.resolve(window.OrosImageAI);
    if (!iaP) {
      iaP = new Promise(function (ok, fail) {
        var v = (document.querySelector('script[src*="app.js?v="]') || {}).src || "", m = v.match(/[?&]v=([^&#]+)/);
        var sc = document.createElement("script");
        sc.src = "../assistant/imgai.js" + (m ? "?v=" + m[1] : "");
        sc.onload = function () { if (window.OrosImageAI) ok(window.OrosImageAI); else fail(new Error("imgai")); };
        sc.onerror = function () { fail(new Error("imgai")); };
        document.head.appendChild(sc);
      });
      iaP.catch(function () { iaP = null; });
    }
    return iaP;
  }
  var AI_INFO = { src: "edit", tool: "orOS Photo Lab" };
  function aiOn() { return !!(st.doc && st.doc.layers.some(function (L) { return L.ai && L.vis !== 0; })); }
  // AI-MARK-2: the layered and orOS files. → Promise<OrosImageAI | null>
  // (null: no visible AI layer, or imgai.js could not load: unmarked).
  function iaIfAI() {
    if (!aiOn()) return Promise.resolve(null);
    return imageAI().then(function (IA) { return IA; }, function () { return null; });
  }
  function markPng(IA, png) { return IA ? IA.markBytes(png, AI_INFO).bytes : png; }
  function aiMark(blob) {
    var ai = blob && aiOn();
    if (!ai) return blob;
    return imageAI().then(function (IA) { return IA.markBlob(blob, AI_INFO); }, function () { return blob; });
  }
  // IMG-META: the picture's creator, copyright, … (st.doc.meta, with this
  // device's own defaults under it) written into an exported JPEG, PNG or
  // WebP by ../imgmeta.js, after the AI mark (which it keeps).
  var metaP = null;
  function imgMeta() {
    if (window.orosImgMeta) return Promise.resolve(window.orosImgMeta);
    if (!metaP) {
      metaP = new Promise(function (res, rej) {
        var sc = document.createElement("script");
        sc.src = "../imgmeta.js";
        sc.onload = function () { if (window.orosImgMeta) res(window.orosImgMeta); else rej(new Error("load")); };
        sc.onerror = function () { rej(new Error("load")); };
        document.head.appendChild(sc);
      });
      metaP.catch(function () { metaP = null; });
    }
    return metaP;
  }
  function metaFields() {
    var f = {}, dev = PL.prefs && PL.prefs.meta || {}, own = st.doc && st.doc.meta || {};
    ["creator", "copyright", "credit"].forEach(function (k) { if (typeof dev[k] === "string" && dev[k].trim()) f[k] = dev[k].trim(); });
    Object.keys(own).forEach(function (k) { f[k] = own[k]; });
    return f;
  }
  function metaPut(blob) {
    var f = metaFields();
    if (!blob || !/^image\/(jpeg|png|webp)$/.test(blob.type) || !Object.keys(f).some(function (k) { return f[k]; })) return blob;
    return imgMeta().then(function (M) {
      return blob.arrayBuffer().then(function (ab) {
        var r = M.write(new Uint8Array(ab), f);
        return r.how === "xmp" ? new Blob([r.bytes], { type: blob.type }) : blob;
      });
    }).catch(function () { return blob; });
  }
  // every picture that leaves Photo Lab as a file: the AI mark, then the
  // picture information
  function finish(blob) { return Promise.resolve(aiMark(blob)).then(metaPut); }
  function renderOut(fmt, q, scale) { return render(fmt, q, scale).then(finish); }
  // an opened JPEG/PNG/WebP brings its picture information along
  function metaFrom(file) {
    if (!file || !/\.(jpe?g|jfif|png|webp)$/i.test(file.name || "") || !st.doc) return Promise.resolve();
    var doc = st.doc;
    return imgMeta().then(function (M) {
      return file.arrayBuffer().then(function (ab) {
        var f = M.read(new Uint8Array(ab)).fields;
        if (!Object.keys(f).length || st.doc !== doc) return;
        doc.meta = PL.C.normMeta(f);
        PL.changed();
      });
    }).catch(function () {});
  }
  function exportImage(fmt, q, scale, toPictures) {
    if (!st.doc) return;
    PL.busy(true);
    if (fmt === "oros") fmt = "orosphoto";
    (fmt === "orosphoto" ? renderPackage() : LAYERED[fmt] ? renderLayered(fmt) : renderOut(fmt, q, scale)).then(function (blob) {
      PL.busy(false);
      if (!blob) { PL.toast(t("msg.exportFail")); return; }
      if (fmt === "webp" && blob.type !== "image/webp") { PL.toast(t("msg.noWebp")); fmt = "png"; }
      var ext = extOf(fmt);
      if (toPictures) return saveToPictures(blob, fileName(ext));
      var dlg = dialogHost();
      if (!dlg || typeof dlg.saveFile !== "function") { PL.toast(t("msg.noDialogs")); return; }
      var acc = {}; acc[MIME[fmt]] = ["." + ext];
      var desc = fmt === "orosphoto" ? "orOS Photo Lab" : ext.toUpperCase();
      return dlg.saveFile({ blob: blob, filename: fileName(ext), mime: MIME[fmt], types: [{ description: desc, accept: acc }] })
        .then(function (r) { if (r && r.ok) PL.toast(t("msg.exported")); });
    }, function (e) { PL.busy(false); PL.toast(t(e && e.message === "aiAvif" ? "msg.aiAvif" : "msg.exportFail")); });
  }
  function saveToPictures(blob, name) {
    var fs = PL.fs();
    if (!fs) { PL.toast(t("msg.noDisk")); return; }
    var dot = name.lastIndexOf("."), base = name.slice(0, dot), ext = name.slice(dot);
    function tryName(n) {
      var p = PICTURES + "/" + (n ? base + " (" + n + ")" : base) + ext;
      return fs.stat(p).then(function () { return n < 99 ? tryName(n + 1) : Promise.reject(new Error("name")); },
                             function () { return p; });
    }
    // Resolves with the saved path (null when it failed; the toast says so).
    return tryName(0).then(function (p) {
      return fs.write(p, blob).then(function () { PL.toast(t("msg.savedPictures", { name: p.split("/").pop() })); return p; });
    }).catch(function () { PL.toast(t("msg.saveFail")); return null; });
  }

  // ---------- Wallpaper ----------
  function wallApi() {
    try {
      var w = window.parent && window.parent !== window && window.parent.orosWallpaper;
      return w && typeof w.setImage === "function" ? w : null;
    } catch (e) { return null; }
  }
  function setWallpaper() {
    var api = wallApi();
    if (!api || !st.doc) return;
    var k = Math.min(1, 3840 / Math.max(st.doc.w, st.doc.h));
    PL.busy(true);
    render("png", 1, k).then(function (blob) {
      PL.busy(false);
      var job;
      try { job = api.setImage(blob, { bg: "#000000" }); } catch (e) { job = null; }
      return Promise.resolve(job).then(function (ok) { PL.toast(t(ok ? "msg.wallpaper" : "msg.wallpaperFail")); });
    }, function () { PL.busy(false); PL.toast(t("msg.wallpaperFail")); });
  }

  // ---------- Send to someone (share wave 4, an album of one) ----------
  // The flattened picture as JPEG, at most 2048 px; the shell's send
  // window draws it again (no EXIF) and sends it as a link with an expiry.
  function shareApi() {
    try {
      var s = window.parent && window.parent !== window && window.parent.orosShare;
      return s && typeof s.open === "function" ? s : null;
    } catch (e) { return null; }
  }
  function sendToSomeone() {
    var api = shareApi();
    if (!api || !st.doc) return;
    var k = Math.min(1, 2048 / Math.max(st.doc.w, st.doc.h));
    PL.busy(true);
    render("jpg", 0.92, k).then(function (blob) {
      PL.busy(false);
      if (!blob) { PL.toast(t("msg.exportFail")); return; }
      var name = C.cleanName(st.doc.name);
      api.open({ kind: "album", data: { t: name }, photos: [{ blob: blob, name: fileName("jpg"), c: name }] });
    }, function () { PL.busy(false); PL.toast(t("msg.exportFail")); });
  }

  // ---------- Send to… (the shell's sheet: Mail, Layout, a person) ----------
  // The flattened picture as PNG, at most 4096 px, saved in Pictures
  // first: the receivers take a path on the orOS disk.
  function sendApi() {
    try {
      var s = window.parent && window.parent !== window && window.parent.orosSend;
      return s && typeof s.open === "function" ? s : null;
    } catch (e) { return null; }
  }
  function sendTo() {
    var api = sendApi();
    if (!api || !st.doc) return;
    var k = Math.min(1, 4096 / Math.max(st.doc.w, st.doc.h));
    PL.busy(true);
    render("png", 1, k).then(function (blob) {
      PL.busy(false);
      if (!blob) { PL.toast(t("msg.exportFail")); return; }
      return saveToPictures(blob, fileName("png")).then(function (p) {
        if (!p) return;
        var it = { path: p, name: p.split("/").pop() };
        var opts = { kind: "files", data: { items: [it] } };
        if (shareApi()) opts.share = { kind: "album", data: { t: "" }, photos: [it] };
        api.open(opts);
      });
    }, function () { PL.busy(false); PL.toast(t("msg.exportFail")); });
  }

  // ---------- Thumbnails ----------
  function saveThumb() {
    var fs = PL.fs(), d = st.doc;
    if (!fs || !d) return;
    var k = Math.min(1, 320 / Math.max(d.w, d.h));
    var c = PL.view.flatten(null, k), w = PL.view.canvas(c.width, c.height), g = w.getContext("2d");
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, w.width, w.height);   // the list shows clear areas as white
    g.drawImage(c, 0, 0);
    c.width = c.height = 0;
    var id = d.id;
    w.toBlob(function (b) { w.width = w.height = 0; if (b) PL.ST.saveThumb(fs, id, b).catch(function () {}); }, "image/jpeg", 0.8);
  }

  // ---------- Drop + paste events ----------
  function firstImage(list) {
    for (var i = 0; i < (list ? list.length : 0); i++) {
      var f = list[i];
      if (f && (/^image\//.test(f.type) || IMG_EXT.test(f.name || ""))) return f;
    }
    return null;
  }
  function wire() {
    document.addEventListener("dragover", function (e) { e.preventDefault(); document.body.classList.add("dropping"); });
    document.addEventListener("dragleave", function (e) { if (!e.relatedTarget) document.body.classList.remove("dropping"); });
    document.addEventListener("drop", function (e) {
      e.preventDefault();
      document.body.classList.remove("dropping");
      var f = firstImage(e.dataTransfer && e.dataTransfer.files);
      if (f) openPictureFile(f, !!st.doc);
      else if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) PL.toast(t("msg.notPicture"));
    });
    document.addEventListener("paste", function (e) {
      if (document.querySelector("dialog[open]")) return;
      var tg = e.target && e.target.tagName;
      if (tg === "INPUT" || tg === "TEXTAREA") return;
      var cd = e.clipboardData, f = cd && firstImage(cd.files);
      if (!f && cd && cd.items) {
        for (var i = 0; i < cd.items.length; i++) if (/^image\//.test(cd.items[i].type)) { f = cd.items[i].getAsFile(); break; }
      }
      e.preventDefault();
      if (f) pasteBlob(f); else pasteOwn();
    });
  }

  PL.io = {
    PICTURES: PICTURES, decode: decode, openPicture: openPicture, openPictureFile: openPictureFile,
    openDiskPath: openDiskPath, cloudBlob: cloudBlob, setClipboard: setClipboard, pasteFromMenu: pasteFromMenu,
    exportImage: exportImage, setWallpaper: setWallpaper, canWallpaper: function () { return !!wallApi(); },
    sendToSomeone: sendToSomeone, canShare: function () { return !!shareApi(); },
    sendTo: sendTo, canSend: function () { return !!sendApi(); },
    saveThumb: saveThumb, wire: wire, sendBack: sendBack, openLrPreset: openLrPreset, openCube: openCube, saveCube: saveCube,
    IMG_EXT: IMG_EXT, RAW_ACCEPT: RAW_ACCEPT, RAW_MAX: RAW_MAX, rawPixels: rawPixels, source: source,
    dialogHost: dialogHost, saveToPictures: saveToPictures, render: render, renderOut: renderOut, extOf: extOf, imgEnc: imgEnc, aiOn: aiOn, finish: finish, metaFields: metaFields, imgMeta: imgMeta, fileName: fileName,
    canPackage: pkgReady, openPackageFolder: openPackageFolder, isPackageFile: isPackageFile
  };
})();
