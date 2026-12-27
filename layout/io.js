// ============================================================
// orOS Layout — files in and out (v1.0.0)
//   - PDF export (designkit/pdf.js + jsPDF, loaded on first use):
//     images are cut to their frames and resampled to the chosen
//     resolution first, so the PDF carries only what shows.
//   - .oroslayout package: an orOS bundle (bundle.js): a ZIP with the
//     document (content.json), its images (media/) and a thumbnail;
//     older JSON packages (images as base64) still open, and so does
//     an unzipped bundle folder. Opened as a NEW document, every image
//     checked against its hash and decoded before it is stored.
//   - EPUB 3, reflowable (LY-EPUB: layout/epub.js, checked by
//     layout/epubcheck.js), saved, or previewed in Library.
//   - PNG / JPG of one page (72, 150 or 300 dpi, at most 16 MP).
//   - Scribus .sla / .sla.gz import (layout/sla.js) into a new document.
//   - Rebuild a print PDF with its original pictures (layout/rebuild.js)
//     and show what landed where it was.
//   - Many packages at once: picked together, a .zip of them (read a
//     piece at a time, designkit/zipin.js) or a folder in Files.
//   - Place image, import plain text, a picture sent from another app.
// All file I/O goes through orosDialog (R33).
// ============================================================
(function () {
  "use strict";

  var LY = window.LY, M = LY.M, T = LY.T, P = LY.P, A = LY.A, F = LY.F, t = LY.t;
  var ED = LY.ed, el = LY.el;
  var PKG_KIND = "oros-layout-package", PKG_VER = 1;
  var PKG_MAX = 300 * 1024 * 1024, TXT_MAX = 2 * 1024 * 1024;

  function fileName(doc, ext) {
    var n = String(doc.name || "layout").replace(/[\\\/:*?"<>|\u0000-\u001f]+/g, " ").trim().slice(0, 80) || "layout";
    return n + ext;
  }

  function saveBlob(blob, name, mime, desc, ext) {
    var dlg = LY.dialogHost();
    var types = [{ description: desc, accept: {} }];
    types[0].accept[mime] = [ext];
    if (dlg && typeof dlg.saveFile === "function") {
      return dlg.saveFile({ blob: blob, filename: name, mime: mime, types: types }).then(function (r) { return !!(r && r.ok); });
    }
    // standalone (no shell): classic download
    var url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 40000);
    return Promise.resolve(true);
  }

  function pickFile(accept) {
    var dlg = LY.dialogHost();
    if (dlg && typeof dlg.openFile === "function") return dlg.openFile(accept);
    return new Promise(function (resolve) {
      var inp = document.createElement("input");
      inp.type = "file"; inp.accept = accept;
      inp.addEventListener("change", function () { resolve(inp.files && inp.files[0] || null); });
      inp.click();
    });
  }
  // → Promise of an array of Files (empty when none were picked)
  function pickFiles(accept) {
    var dlg = LY.dialogHost();
    var pick = dlg && typeof dlg.openFiles === "function" ? dlg.openFiles(accept) : new Promise(function (resolve) {
      var inp = document.createElement("input");
      inp.type = "file"; inp.accept = accept; inp.multiple = true;
      inp.addEventListener("change", function () { resolve(inp.files ? Array.prototype.slice.call(inp.files) : null); });
      inp.click();
    });
    return pick.then(function (files) { return (Array.isArray(files) ? files : files ? [files] : []).filter(Boolean); });
  }

  // → Promise of a greyscale copy of a picture (luminance 0.299 R +
  // 0.587 G + 0.114 B, at most 4000 px a side). white: clear parts
  // become white and the copy is a JPEG; else a picture with clear
  // parts stays a PNG with them.
  var GREY_SIDE = 4000;
  function greyBlob(blob, white) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var w = img.naturalWidth || 1200, h = img.naturalHeight || 1200, k = Math.min(1, GREY_SIDE / Math.max(w, h));
        var cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
        var ctx = cv.getContext("2d");
        if (white) { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height); }
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
        var px = ctx.getImageData(0, 0, cv.width, cv.height), d = px.data, clear = false;
        for (var i = 0; i < d.length; i += 4) {
          var y = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
          d[i] = d[i + 1] = d[i + 2] = y;
          if (d[i + 3] < 255) clear = true;
        }
        ctx.putImageData(px, 0, 0);
        var png = !white && clear;
        cv.toBlob(function (b) { if (b) resolve(b); else reject(new Error("encode")); }, png ? "image/png" : "image/jpeg", 0.92);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("decode")); };
      img.src = url;
    });
  }

  // ---------- PDF ----------
  var jspdfP = null;
  function loadJsPDF() {
    if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
    if (jspdfP) return jspdfP;
    jspdfP = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "../vendor/jspdf.umd.min.js";
      s.onload = function () { if (window.jspdf && window.jspdf.jsPDF) resolve(window.jspdf.jsPDF); else reject(new Error("jspdf")); };
      s.onerror = function () { jspdfP = null; reject(new Error("jspdf")); };
      document.head.appendChild(s);
    });
    return jspdfP;
  }

  function toBlob(cv, type, q) {
    return new Promise(function (resolve, reject) {
      cv.toBlob(function (b) { if (b) resolve(b); else reject(new Error("encode")); }, type, q);
    });
  }

  // Image items that show on the chosen pages (their own + master).
  function imageItems(doc, pageIds) {
    var want = {}, out = [], seen = {};
    pageIds.forEach(function (id) { want[id] = 1; });
    var order = M.pagesInOrder(doc);
    order.forEach(function (pg, idx) {
      if (!want[pg.id]) return;
      var list = M.itemsOn(doc, pg.id);
      list = M.masterItems(doc, pg, M.sideOf(doc, idx)).concat(list);
      list.forEach(function (it) { if (it.t === "img" && it.a && !it.hide && !seen[it.id]) { seen[it.id] = 1; out.push(it); } });
    });
    return out;
  }

  // A mirrored picture (W4): the cut is drawn flipped.
  function mirror(cx, crop, cw, ch) {
    if (!crop.fh && !crop.fv) return;
    cx.translate(crop.fh ? cw : 0, crop.fv ? ch : 0);
    cx.scale(crop.fh ? -1 : 1, crop.fv ? -1 : 1);
  }
  // Text wrap by a picture's transparent edges (W4b): the profile of
  // its opaque pixels (R.alphaProfile on a copy at most 600 px high).
  // → Promise of the profile, [] (no transparent edges) or null (not
  // loaded).
  function wrapProfile(it) {
    if (!it || it.t !== "img" || !it.a) return Promise.resolve(null);
    return A.load(it.a).then(function (img) {
      if (!img) return null;
      var w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height;
      if (!(w0 > 0 && h0 > 0)) return null;
      var k = Math.min(1, 600 / h0, 1200 / w0), w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
      var cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      var cx = cv.getContext("2d", { willReadFrequently: true });
      cx.drawImage(img, 0, 0, w, h);
      return LY.R.alphaProfile({ w: w, h: h, data: cx.getImageData(0, 0, w, h).data }, 96) || [];
    }, function () { return null; });
  }
  // A frame set to wrap by transparency without its profile (set by a
  // command, or on another device) gets it here, once its picture
  // loads: derived data, so no undo step of its own.
  var wrapBusy = {};
  function fillWrapProfiles() {
    var doc = LY.doc;
    if (!doc) return;
    doc.items.forEach(function (it) {
      if (it.t !== "img" || !it.a || !it.ext || it.ext.wc !== "alpha" || (Array.isArray(it.ext.wpr) && it.ext.wpa === it.a) || wrapBusy[it.id + it.a]) return;
      var key = it.id + it.a;
      wrapBusy[key] = 1;
      wrapProfile(it).then(function (pr) {
        delete wrapBusy[key];
        if (!pr || LY.doc !== doc) return;
        var cur = M.find(doc.items, it.id);
        if (!cur || cur.a !== it.a || !cur.ext || cur.ext.wc !== "alpha" || (Array.isArray(cur.ext.wpr) && cur.ext.wpa === cur.a)) return;
        cur.ext.wpr = pr; cur.ext.wpa = cur.a;
        M.touch(cur, Date.now());
        LY.commit();
      });
    });
  }
  if (LY.on) { LY.on("open", fillWrapProfiles); LY.on("doc", fillWrapProfiles); }

  // The picture's colour corrections (W4b) on the cut that goes out
  // → their key ("" none).
  function adjust(cx, it, cw, ch) {
    var a = LY.R.adjOf(it);
    if (!a) return "";
    var id = cx.getImageData(0, 0, cw, ch);
    if (!LY.R.applyAdj({ w: cw, h: ch, data: id.data }, a)) return "";
    cx.putImageData(id, 0, 0);
    return LY.R.adjKey(a);
  }
  // LY-JPEG (Chris 2026-12-07, the book run): the pictures' resolution
  // and JPEG quality per export. Print 300 ppi at 90; the e-book PDF 150
  // ppi at 85; the screen PDF 150 ppi at 75 (a smaller file than the
  // e-book's); an edition's or the request's own ppi and quality win.
  LY.PPI_STEPS = [72, 96, 120, 150, 200, 300];
  LY.JQ_STEPS = [60, 75, 85, 95];
  // LY-WEB (Chris 2026-12-07, a web preset with a target size): the web PDF, a
  // screen PDF made for a page or an e-mail (96 ppi at 60, the title
  // its only detail). With a target size it is made again one step
  // lower each time until it fits (WEB_STEPS, best first).
  LY.WEB_STEPS = [[150, 80], [150, 70], [120, 70], [120, 60], [96, 60], [96, 50], [72, 50], [72, 40]];
  LY.WEB_MB = [1, 2, 5, 10, 20];
  // → Promise<{ res, fit, tries [{ ppi, jq, bytes }] }>: build(ppi, jq) →
  // Promise<res> with res.size (bytes); from `start` [ppi, jq] (the first
  // step at or under it) down until res.size <= max; the smallest if
  // none fits. max 0 = one build at start.
  function fitSize(start, max, build) {
    var steps = [start].concat(LY.WEB_STEPS.filter(function (x) { return x[0] < start[0] || (x[0] === start[0] && x[1] < start[1]); }));
    if (!max) steps = [start];
    var tries = [], best = null;
    function next(i) {
      var st = steps[i];
      return build(st[0], st[1]).then(function (res) {
        tries.push({ ppi: st[0], jq: st[1], bytes: res.size });
        if (!best || res.size < best.size) best = res;
        if (!max || res.size <= max) return { res: res, fit: true, tries: tries };
        if (i + 1 >= steps.length) return { res: best, fit: false, tries: tries };
        return next(i + 1);
      });
    }
    return next(0);
  }
  function picOut(prof, preset, own) {
    own = own || {};
    var screen = prof ? prof.k !== "print" || prof.q === "screen" : preset === "screen" || preset === "web";
    var ppi = own.ppi >= 72 ? own.ppi : prof && prof.ppi ? prof.ppi : prof ? (prof.q === "screen" ? 150 : 300) : preset === "web" ? 96 : screen ? 150 : 300;
    var jq = own.jq >= 40 ? own.jq : prof && prof.jq ? prof.jq : prof ? (prof.k === "print" && prof.q !== "screen" ? 90 : 85) : preset === "web" ? 60 : preset === "screen" ? 75 : 90;
    return { ppi: Math.max(72, Math.min(2400, ppi)), jq: Math.max(40, Math.min(100, jq)), screen: screen };
  }
  // a PNG with nothing see-through goes out as a JPEG for the screen
  function opaque(cx, w, h) {
    try {
      var d = cx.getImageData(0, 0, w, h).data;
      for (var i = 3; i < d.length; i += 4) if (d[i] < 255) return false;
      return true;
    } catch (e) { return false; }
  }
  // LY-LINEART: an image of at most 256 colours (sampled once per
  // picture, cached on it); big photos stop at the 257th colour
  function lineArt(img) {
    if (img.__orosArt !== undefined) return img.__orosArt;
    var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, r = false;
    if (w * h > 0 && w * h <= 40e6 && A.fewColours) {
      try {
        var cv = document.createElement("canvas");
        cv.width = w; cv.height = h;
        var c = cv.getContext("2d");
        c.drawImage(img, 0, 0);
        r = A.fewColours(c, w, h);
        cv.width = cv.height = 1;
      } catch (e) { r = false; }
    }
    try { img.__orosArt = r; } catch (e) {}
    return r;
  }
  // The visible part of one image, resampled to `ppi` (never up).
  // flat: on white, as a JPEG (PDF/X-1a holds no transparency, LY-W9).
  // o: { jq JPEG quality 40-100, jpg: an opaque PNG becomes a JPEG }
  function cropImage(it, ppi, flat, o) {
    o = o || {};
    var crop = P.imageCrop(it);
    if (!crop) return Promise.resolve(null);
    return A.load(it.a).then(function (img) {
      if (!img) return null;
      var k = (img.naturalWidth || img.width) / (it.iw || 1);
      var src = { x: crop.src.x * k, y: crop.src.y * k, w: crop.src.w * k, h: crop.src.h * k };
      // LY-LINEART (GL-L5-GAPS 26): line art (a PNG of at most 256
      // colours: a barcode, a logo) keeps its own pixels, never
      // resampled, never a JPEG; a print RIP keeps its edges sharp
      var art = /\.png$/.test(it.a) && !o.noArt && lineArt(img);
      var cw = Math.max(1, Math.round(art ? src.w : Math.min(src.w, crop.rect.w / 72 * ppi)));
      var ch = Math.max(1, Math.round(art ? src.h : Math.min(src.h, crop.rect.h / 72 * ppi)));
      var cv = document.createElement("canvas");
      cv.width = cw; cv.height = ch;
      // soft edges (LY-W14): the picture carries them as transparency
      var fx = M.itemFx ? M.itemFx(it) : null, fe = fx && fx.fe || 0;
      var png = (/\.png$/.test(it.a) || fe > 0) && (!flat || art), q = o.jq >= 40 ? o.jq / 100 : flat ? 0.95 : 0.9;
      var cx = cv.getContext("2d");
      if (art) cx.imageSmoothingEnabled = false;
      if (flat && !fe) { cx.fillStyle = "#fff"; cx.fillRect(0, 0, cw, ch); }
      mirror(cx, crop, cw, ch);
      cx.drawImage(img, src.x, src.y, src.w, src.h, 0, 0, cw, ch);
      var adj = adjust(cx, it, cw, ch);
      if (fe) {
        var sx = cw / crop.rect.w, sy = ch / crop.rect.h;
        cx.setTransform(1, 0, 0, 1, 0, 0);
        LY.R.feather(cx, cw, ch, { a: sx, b: 0, c: 0, d: sy, e: -(it.x + crop.rect.x) * sx, f: -(it.y + crop.rect.y) * sy }, Object.assign({}, it, { rot: 0 }), fe);
        if (flat) { cx.globalCompositeOperation = "destination-over"; cx.fillStyle = "#fff"; cx.fillRect(0, 0, cw, ch); cx.globalCompositeOperation = "source-over"; }
        adj = (adj ? adj + "-" : "") + "fe" + fe;
      }
      var was = png;
      if (png && o.jpg && !fe && !art && opaque(cx, cw, ch)) png = false;
      return toBlob(cv, png ? "image/png" : "image/jpeg", q).then(function (b) { return b.arrayBuffer(); }).then(function (ab) {
        return { data: new Uint8Array(ab), fmt: png ? "PNG" : "JPEG", rect: crop.rect, alias: it.id + "-" + ppi + "-" + Math.round(q * 100) + (flat ? "w" : "") + (crop.fh ? "h" : "") + (crop.fv ? "v" : "") + (adj ? "-" + adj : ""),
                 down: cw < Math.round(src.w) - 1, px: [cw, ch], src: [Math.round(src.w), Math.round(src.h)], was: was && !png ? "PNG" : "",
                 ppiOut: Math.round(cw / (crop.rect.w / 72)), art: art ? 1 : 0 };
      });
    });
  }

  // Shadows and glows (LY-W14) as the screen paints them: one PNG per
  // item, under the item in the PDF (images["fx:" + id]). A master's
  // text frame differs from page to page, so the PDF draws its shadow
  // itself (designkit/pdf.js).
  function fxPictures(doc, pageIds, L, images, ppi) {
    var want = {}, seen = {}, list = [];
    pageIds.forEach(function (id) { want[id] = 1; });
    M.pagesInOrder(doc).forEach(function (pg, idx) {
      if (!want[pg.id]) return;
      M.masterItems(doc, pg, M.sideOf(doc, idx)).filter(function (it) { return it.t !== "text"; }).concat(M.itemsOn(doc, pg.id)).forEach(function (it) {
        var fx = M.itemFx(it);
        if (fx && (fx.sh || fx.gl) && !it.hide && !seen[it.id]) { seen[it.id] = 1; list.push(it); }
      });
    });
    if (!list.length) return Promise.resolve();
    L = L || LY.R.computeLayout(doc);
    var mk = function (w, h) { var c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
    var chain = Promise.resolve();
    list.forEach(function (it) {
      chain = chain.then(function () { return it.t === "img" && it.a ? A.load(it.a).catch(function () { return null; }) : null; }).then(function (img) {
        var pic = LY.R.fxImage(doc, it, ppi / 72, { lines: function (id) { var f = L.frames[id]; return f && f.lines; }, getImage: function () { return img; }, preview: true }, mk);
        if (!pic) return null;
        return toBlob(pic.canvas, "image/png").then(function (b) { return b.arrayBuffer(); }).then(function (ab) {
          images["fx:" + it.id] = { data: new Uint8Array(ab), x: pic.x, y: pic.y, w: pic.w, h: pic.h, alias: "fx-" + it.id + "-" + (it.m || 0) + "-" + ppi };
        });
      }).catch(function () { /* the PDF draws this one's shadow itself */ });
    });
    return chain;
  }

  // A PDF of any document (not only the open one) → Promise<Blob>.
  // opts: pages (ids, default all), spreads, bleed, marks, ppi; and for
  // an e-book (LY-OUT): rgb, lang, links, outline, layout (of `doc`),
  // cover ({ doc, page } a Book cover's page: its front panel first).
  // opts.tagged (LY-N6): a tagged, accessible PDF (PDF/UA-1).
  function pdfBlob(doc, opts) {
    return pdfDoc(doc, opts).then(function (pdf) {
      if (!opts.tagged || !pdf.orosTag) return pdf.output("blob");
      return tagPdf(pdf, doc, opts);
    });
  }
  // ---------- tagged PDF (LY-N6) ----------
  // Each paragraph's role: a contents line, a heading (the levels the
  // bookmarks use, outprof.js), else a paragraph.
  function roleFor(doc) {
    var O = window.LY_OUT, lv = {};
    return function (sid, p) {
      var st = M.story(doc, sid), para = st && st.paras && st.paras[p];
      if (!para) return "P";
      if (st.ext && st.ext.hs === "toc") return "TOCI";
      if (!O || typeof O.level !== "function") return "P";
      if (!(para.ps in lv)) lv[para.ps] = O.level(doc, para.ps);
      return lv[para.ps] ? "H" + Math.min(6, lv[para.ps]) : "P";
    };
  }
  // the document's language: its own, the Publishing title's, else
  // the one orOS speaks (PDF/UA wants one)
  function docLang(doc, opts) {
    var O = window.LY_OUT, l = opts.lang || (O && typeof O.lang === "function" ? O.lang(doc, null) : "");
    return l || document.documentElement.lang || "en";
  }
  function tagPdf(pdf, doc, opts) {
    return tagBytes(pdf, doc, opts).then(function (x) {
      if (opts.tagStat) { opts.tagStat.elems = x.elems; opts.tagStat.figures = x.figures; opts.tagStat.links = x.links; }
      return new Blob([x.bytes], { type: "application/pdf" });
    });
  }
  // → Promise<{ bytes, elems, figures, links, notes }>
  function tagBytes(pdf, doc, opts) {
    var bytes = new Uint8Array(pdf.output("arraybuffer"));
    return Promise.all([script("../designkit/tagpdf.js", "DK_TAGPDF"), script("../vendor/pdf-lib/pdf-lib.min.js", "PDFLib")]).then(function (r) {
      return r[0].make(r[1], bytes, pdf.orosTag, { title: doc.name, lang: docLang(doc, opts),
        linkText: function (s, kind) { return kind === "page" && s ? s.replace(/\t/g, " ") : s; } });
    });
  }
  // ...the jsPDF document itself (its orosBoxes: TrimBox / BleedBox per
  // PDF page, read by the PDF/X step, LY-PRO W1); opts.imgStat (an
  // object) gets { n, down } (pictures out, pictures resampled).
  function pdfDoc(doc, opts) {
    var images = {}, JsPDF;
    var pages = opts.pages || M.pagesInOrder(doc).map(function (p) { return p.id; });
    return loadJsPDF().then(function (J) {
      JsPDF = J;
      var chain = Promise.resolve();
      imageItems(doc, pages).forEach(function (it) {
        chain = chain.then(function () { return cropImage(it, opts.ppi || 300, !!opts.x1a, { jq: opts.jq, jpg: !!(opts.rgb || opts.jpg) }); }).then(function (im) {
          if (!im) return;
          images[it.id] = im;
          if (opts.imgStat) {
            opts.imgStat.n = (opts.imgStat.n || 0) + 1;
            if (im.down) opts.imgStat.down = (opts.imgStat.down || 0) + 1;
            // LY-IMGREP: each picture as it goes out (the report's per-picture lines)
            (opts.imgStat.list = opts.imgStat.list || []).push({ id: it.id, pg: it.pg, nm: it.nm || "", fmt: im.fmt, was: im.was, px: im.px, src: im.src, ppi: im.ppiOut, bytes: im.data.length, down: !!im.down });
          }
        });
      });
      return chain;
    }).then(function () {
      return fxPictures(doc, pages, opts.layout || (doc === LY.doc && ED.L ? ED.L : null), images, Math.min(opts.ppi || 300, opts.rgb ? 150 : 300));   // GL-L5-GAPS 25: a print shadow at 300 ppi; the text above it stays vector
    }).then(function () {
      return opts.cover ? coverPage(JsPDF, doc, opts.cover, opts.ppi || 150, !!opts.tagged) : null;
    }).then(function (first) {
      var L = opts.layout || (doc === LY.doc && ED.L ? ED.L : LY.R.computeLayout(doc));
      var pdf = P.build(doc, { pages: pages, spreads: !!(opts.spreads && doc.setup.facing), bleed: opts.bleed, marks: opts.marks, title: doc.name, rgb: !!opts.rgb, lang: opts.lang || "", creep: opts.creep || 0, tagged: !!opts.tagged, plain: !!opts.plain },
        { jsPDF: JsPDF, layout: L, images: images, pdf: first, links: opts.links, outline: opts.outline, role: opts.tagged ? roleFor(doc) : null,
          artifacts: opts.tagged && window.LY_OUT && window.LY_OUT.barcodeItems ? window.LY_OUT.barcodeItems(doc) : null });
      return opts.back ? coverPage(JsPDF, doc, opts.back, opts.ppi || 150, !!opts.tagged, pdf, true) : pdf;
    });
  }

  // The front panel of a Book cover document (designkit/cover.js keeps
  // its trim, spine and flaps in setup.ext.cover, mm) as a JPEG, at
  // `ppi` (at most 16 MP for the whole spread) or `maxH` px high.
  // → Promise<{ blob, fw, fh (pt) } | null>
  // L2 (Glarolykoi 2026-12-08): any other document gives its first page
  // (back: its last page) whole; back = the Book cover's back panel.
  // maxW (LY-COVSZ): also at most maxW px wide (EPUB cover 1600×2400).
  function frontPanel(cd, ppi, maxH, back, maxW) {
    var g = cd && cd.setup && cd.setup.ext && cd.setup.ext.cover;
    var all = cd ? M.pagesInOrder(cd) : [], page = g || !back ? all[0] : all[all.length - 1];
    if (!page) return Promise.resolve(null);
    var MM = M.PT_PER.mm;   // the page is the trimmed spread: [flap] back · spine · front [flap]
    var fx = !g ? 0 : back ? (g.flap || 0) * MM : ((g.flap || 0) + g.w + (g.spine || 0)) * MM;
    var fw = g ? g.w * MM : cd.setup.w, fh = g ? g.h * MM : cd.setup.h;
    var chain = Promise.resolve();
    imageItems(cd, [page.id]).forEach(function (it) { chain = chain.then(function () { return A.load(it.a); }); });
    return chain.then(function () {
      var scale = Math.min(maxH ? maxH / fh : ppi / 72, maxW ? maxW / fw : Infinity, Math.sqrt(16e6 / (cd.setup.w * cd.setup.h)));
      var full = LY.R.renderPage(cd, page, LY.R.computeLayout(cd), scale, { getImage: A.get, background: "#fff" });
      var cv = document.createElement("canvas");
      cv.width = Math.max(1, Math.round(fw * scale)); cv.height = Math.max(1, Math.round(fh * scale));
      cv.getContext("2d").drawImage(full, -fx * scale, 0);
      return toBlob(cv, "image/jpeg", 0.9).then(function (blob) { return { blob: blob, fw: fw, fh: fh, w: cv.width, h: cv.height }; });
    });
  }
  // ...as the first page of an e-book PDF, the size of the book's page.
  // pdf given (L2 back_doc): added as the last page of that PDF.
  function coverPage(JsPDF, book, cov, ppi, tagged, pdf, back) {
    return frontPanel(cov.doc, ppi, 0, back).then(function (fp) {
      if (!fp) return pdf || null;
      return fp.blob.arrayBuffer().then(function (ab) {
        var W = book.setup.w, H = book.setup.h, fw = fp.fw, fh = fp.fh;
        if (pdf) pdf.addPage([W, H], W > H ? "l" : "p");
        else {
          pdf = new JsPDF({ unit: "pt", format: [W, H], orientation: W > H ? "l" : "p", compress: true });
          pdf.setProperties({ title: book.name, creator: "orOS Layout" });
        }
        // the picture keeps its proportions, centred on the page
        var k = Math.min(W / fw, H / fh), w = fw * k, h = fh * k;
        var paint = function () { pdf.addImage(new Uint8Array(ab), "JPEG", (W - w) / 2, (H - h) / 2, w, h, back ? "back" : "cover", "FAST"); };
        // tagged (LY-N6): the cover is a Figure, the book's title its text
        if (tagged) { P.tagStart(pdf); P.mc(pdf, { k: "f", key: back ? "fig:back" : "fig:cover", alt: t(back ? "tag.back" : "tag.cover", { title: book.name || "" }), x: (W - w) / 2, y: (H - h) / 2, w: w, h: h }, paint); }
        else paint();
        return pdf;
      });
    });
  }

  // The book's Publishing title data (read only; R19: the Publishing
  // app owns it).
  function publishData() {
    try { return JSON.parse(localStorage.getItem("oros-publish-data") || "null"); } catch (e) { return null; }
  }
  LY.publishData = publishData;

  // An output profile of the open document (LY-OUT): its edition (the
  // format's ISBN), its pages, and for an e-book PDF RGB, /Lang, the
  // contents as links and the headings as bookmarks.
  function exportProfile(prof) {
    var doc = LY.doc, O = window.LY_OUT;
    if (!doc || exporting || !O) return;
    if (prof.k === "epub") { exportEpub(prof); return; }
    LY.flushStory && LY.flushStory();
    var data = publishData(), ed = O.edition(doc, prof, data), d = ed.doc;
    var L = ed.changed ? LY.R.computeLayout(d) : (ED.L || LY.R.computeLayout(d));
    var pages = O.pagesFor(d, prof);
    if (!pages.length) { LY.toast(t("out.noPages")); return; }
    var po = picOut(prof), opts = { pages: pages, layout: L, ppi: po.ppi, jq: po.jq };
    if (prof.k === "print") {
      opts.bleed = !!prof.bleed; opts.marks = !!prof.marks; opts.spreads = !!(prof.spreads && d.setup.facing);
    } else {
      var heads = O.headings(d, L);
      opts.rgb = true;
      opts.tagged = prof.tag !== 0;   // an e-book PDF is tagged (PDF/UA, LY-N6) unless the profile says no
      opts.lang = O.lang(d, ed.pub);
      opts.outline = heads;
      opts.links = O.tocLinks(d, L, heads).concat(O.urlLinks ? O.urlLinks(d, L) : []);
      var cd = prof.cover ? LY.data().docs.filter(function (x) { return x.id === prof.cover && !x.del; })[0] : null;
      if (cd) opts.cover = { doc: cd };
      var bd = prof.back ? LY.data().docs.filter(function (x) { return x.id === prof.back && !x.del; })[0] : null;
      if (bd) opts.back = { doc: bd };
    }
    exporting = true;
    LY.toast(t("exp.working"));
    var suffix = prof.k === "ebook" ? "-ebook" : "", bad = 0;
    pdfBlob(d, opts).then(function (blob) {
      // GL-L5-PDFX: a print edition is a PDF/X-4 in the printer's CMYK
      // (colours and pictures), with its output intent
      if (prof.k !== "print") return blob;
      return Promise.all([blob.arrayBuffer(), script("pdfout.js", "LY_PDFOUT")]).then(function (r) {
        return r[1].pdfx(doc, new Uint8Array(r[0]), { cmyk: true, pics: true });
      }).then(function (x) { bad = (x.problems || []).length; return new Blob([x.bytes], { type: "application/pdf" }); });
    }).then(function (blob) {
      return saveBlob(blob, fileName(doc, suffix + ".pdf"), "application/pdf", "PDF", ".pdf");
    }).then(function (ok) {
      exporting = false;
      if (ok) LY.toast(bad ? t("exp.x4Bad", { n: bad }) : ed.isbn ? t("out.doneIsbn", { isbn: ed.isbn }) : t("exp.done"));
    }, function (e) {
      exporting = false;
      try { console.error("[orOS] layout: PDF export failed", e); } catch (x) {}
      LY.toast(t("exp.fail"));
    });
  }

  // ---------- EPUB (LY-EPUB, wave L7 E2) ----------
  // The converter (epub.js), the check (epubcheck.js) and the ZIP
  // writer (atelier/zip.js) load on first use.
  function epubLibs() {
    return script("../atelier/zip.js", "AtelierZip").then(function () {
      return script("epub.js", "LY_EPUB");
    }).then(function () { return script("epubcheck.js", "LY_EPUBCHECK"); });
  }
  function sha1(bytes) {
    return crypto.subtle.digest("SHA-1", bytes).then(function (ab) { return new Uint8Array(ab); });
  }
  // GX-1: an export made for the Assistant or orOS Gate also goes to out
  // (≤ 2 places: local:<root>/<folder> and/or a folder of Claude's on the
  // orOS disk). The shell's orOS Gate checks and writes it (gate.js
  // exportTo; a local folder also without it). → { saved, outFail }
  function saveOut(outs, name, blob, tool) {
    var list = (Array.isArray(outs) ? outs : typeof outs === "string" && outs ? [outs] : []).filter(function (x) { return typeof x === "string" && x.trim(); }).slice(0, 2);
    var saved = [], outFail = [], P = null;
    try { P = window.parent && window.parent !== window ? window.parent : null; } catch (e) { P = null; }
    var G = P && P.orosGate && typeof P.orosGate.exportTo === "function" ? P.orosGate : null, L = P && P.orosLocal && typeof P.orosLocal.write === "function" ? P.orosLocal : null;
    return list.reduce(function (pr, o) {
      return pr.then(function () {
        var go = G ? G.exportTo(o, name, blob, tool) : /^local:/i.test(o) && L ? L.write(o.trim(), name, blob, tool) : Promise.reject({ why: /^local:/i.test(o) ? "noBridge" : "gateOff" });
        return Promise.resolve(go).then(function (p) { if (typeof p === "string" && p) saved.push(p); else outFail.push({ to: o, why: "error" }); },
          function (e) { outFail.push({ to: o, why: e && typeof e.why === "string" ? e.why : "error" }); });
      });
    }, Promise.resolve()).then(function () { return { saved: saved, outFail: outFail }; });
  }
  function diskFs() {
    try {
      var f = window.parent && window.parent !== window ? window.parent.orosFS : window.orosFS;
      return f && typeof f.writeBlob === "function" && typeof f.readBlob === "function" ? f : null;
    } catch (e) { return null; }
  }
  // The pictures of the pages that go out (no master items: running
  // heads, ornaments of the master stay in print), cut to their frames,
  // at most 2400 px on the long side.
  function epubImages(doc, pages, q) {
    var want = {}, out = {}, chain = Promise.resolve();
    pages.forEach(function (id) { want[id] = 1; });
    doc.items.forEach(function (it) {
      if (it.t !== "img" || !it.a || it.hide || !want[it.pg]) return;
      var crop = P.imageCrop(it);
      if (!crop) return;
      var ppi = Math.min(q === "print" ? 300 : 150, window.LY_EPUB.MAX_IMG * 72 / Math.max(1, crop.rect.w, crop.rect.h));
      chain = chain.then(function () { return cropImage(it, ppi); }).then(function (im) {
        if (im) out[it.id] = { data: im.data, type: im.fmt === "PNG" ? "image/png" : "image/jpeg" };
      }, function () {});
    });
    return chain.then(function () { return out; });
  }
  // The cover: the front panel of the chosen Book cover, else (LY-ESET,
  // inbox chat-20261212-3) the set's Book cover or a document its name
  // calls the cover, else the Publishing title's cover picture. At most
  // 1600 × 2400 px (LY-ECOV, chat-20261212-6: e-book stores flag a
  // cover over 4 megapixels).
  var COVER_W = 1600, COVER_H = 2400;
  var COVER_WORDS = /(^|[\s·(-])(εξώφυλλο|εξωφυλλο|cover|umschlag)(?![\p{L}])/iu, BACK_WORDS = /(οπισθόφυλλο|οπισθοφυλλο|back|rückseite)/iu;   // i18n-inline-ok: words matched in document names
  function setCoverOf(doc) {
    var g = doc && LY.setOfDoc ? LY.setOfDoc(doc) : null;
    if (!g) return null;
    var docs = LY.data().docs.filter(function (x) { return !x.del && x.id !== doc.id && g.docs.some(function (y) { return y.id === x.id && y.role === "cover"; }); });
    var named = function (x) { var n = LY.docTitle ? LY.docTitle(x) : x.name || ""; return COVER_WORDS.test(n) && !BACK_WORDS.test(n); };
    var ebook = function (x) { return /e-?book/i.test(LY.docTitle ? LY.docTitle(x) : x.name || ""); };
    // a Book cover first; among the rest one named the cover, an e-book's first
    return docs.filter(function (x) { return x.setup && x.setup.ext && x.setup.ext.cover; })[0] ||
      docs.filter(function (x) { return named(x) && ebook(x); })[0] || docs.filter(named)[0] || null;
  }
  function fitCover(data, type) {
    if (typeof createImageBitmap !== "function") return Promise.resolve({ data: data, type: type });
    return createImageBitmap(new Blob([data], { type: type })).then(function (bm) {
      var w = bm.width, h = bm.height, k = Math.min(1, COVER_W / w, COVER_H / h);
      if (k >= 1) { if (bm.close) bm.close(); return { data: data, type: type, w: w, h: h }; }
      var cv = document.createElement("canvas");
      cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
      cv.getContext("2d").drawImage(bm, 0, 0, cv.width, cv.height);
      if (bm.close) bm.close();
      return toBlob(cv, "image/jpeg", 0.9).then(function (b) { return b.arrayBuffer(); }).then(function (ab) { return { data: new Uint8Array(ab), type: "image/jpeg", w: cv.width, h: cv.height, resized: [w, h] }; });
    }, function () { return { data: data, type: type }; });
  }
  function epubCover(prof, pub, doc) {
    var cd = prof.cover ? LY.data().docs.filter(function (x) { return x.id === prof.cover && !x.del; })[0] : null;
    var fromSet = !cd ? setCoverOf(doc) : null;
    if (cd || fromSet) return frontPanel(cd || fromSet, 0, COVER_H, false, COVER_W).then(function (fp) {
      return fp ? fp.blob.arrayBuffer().then(function (ab) { return { data: new Uint8Array(ab), type: "image/jpeg", w: fp.w, h: fp.h, from: cd ? "layout" : "set", doc: (cd || fromSet).id }; }) : null;
    });
    var fs = diskFs(), cov = pub && typeof pub.cov === "string" && /^[a-z0-9-]{1,80}\.(jpg|png)$/.test(pub.cov) ? pub.cov : "";
    if (!fs || !cov) return Promise.resolve(null);
    return Promise.resolve(fs.readBlob("/internal/Publishing/Covers/" + cov)).then(function (b) {
      return b ? b.arrayBuffer().then(function (ab) { return fitCover(new Uint8Array(ab), /\.png$/.test(cov) ? "image/png" : "image/jpeg"); }).then(function (c) { c.from = "publish"; return c; }) : null;
    }, function () { return null; });
  }
  // LY-ETXT (inbox chat-20261212-3): a reflowable EPUB cannot carry the
  // text of a picture. Pictures that fill most of a page, or that a text
  // frame lies over, are read on the device (Greek + English OCR, only
  // where the owner allowed the engine): a page picture that is mostly
  // text is an error, a frame over a picture with text a warning (it
  // comes out as a second, out-of-place paragraph).
  // → Promise<{ textPics: [{ page, item, letters }], overText: [{ page, item }], ocr: "on" | "off" | "" }>
  var OCR_MAX = 60;
  function epubTextPics(d, pages, L) {
    var none = { textPics: [], overText: [], ocr: "" }, want = {}, order = {};
    pages.forEach(function (id, i) { want[id] = 1; });
    M.pagesInOrder(d).forEach(function (p, i) { order[p.id] = i; });
    var S = d.setup, area = Math.max(1, S.w * S.h), first = M.firstNumber(d);
    var bc = window.LY_OUT && window.LY_OUT.barcodeItems ? window.LY_OUT.barcodeItems(d) : {};
    var cand = [];
    d.items.forEach(function (it) {
      if (it.t !== "img" || !it.a || it.hide || !want[it.pg] || bc[it.id]) return;
      var w = Math.min(S.w, it.x + it.w) - Math.max(0, it.x), h = Math.min(S.h, it.y + it.h) - Math.max(0, it.y);
      var full = w > 0 && h > 0 && w * h >= 0.6 * area;
      var over = d.items.filter(function (tf) {
        if (tf.t !== "text" || tf.hide || tf.pg !== it.pg || (tf.z || 0) <= (it.z || 0) || !L || !L.frames[tf.id] || !L.frames[tf.id].lines.length) return false;
        var ox = Math.min(tf.x + tf.w, it.x + it.w) - Math.max(tf.x, it.x), oy = Math.min(tf.y + tf.h, it.y + it.h) - Math.max(tf.y, it.y);
        return ox > 0 && oy > 0 && ox * oy >= 0.5 * tf.w * tf.h;
      });
      if (full || over.length) cand.push({ it: it, full: full, over: over });
    });
    if (!cand.length) return Promise.resolve(none);
    return script("../ocrkit.js", "OrosOcr").then(function (K) {
      if (!K.allowed()) return { textPics: [], overText: [], ocr: "off" };
      var out = { textPics: [], overText: [], ocr: "on" }, chain = Promise.resolve();
      cand.slice(0, OCR_MAX).forEach(function (c) {
        chain = chain.then(function () { return A.load(c.it.a); }).then(function (img) {
          if (!img) return;
          var crop = P.imageCrop(c.it);
          if (!crop) return;
          var k = (img.naturalWidth || img.width) / (c.it.iw || 1);
          var src = { x: crop.src.x * k, y: crop.src.y * k, w: crop.src.w * k, h: crop.src.h * k };
          var sc = Math.min(1, 1800 / Math.max(src.w, src.h)), cv = document.createElement("canvas");
          cv.width = Math.max(1, Math.round(src.w * sc)); cv.height = Math.max(1, Math.round(src.h * sc));
          var cx = cv.getContext("2d");
          cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
          mirror(cx, crop, cv.width, cv.height);
          cx.drawImage(img, src.x, src.y, src.w, src.h, 0, 0, cv.width, cv.height);
          return K.read(cv, {}).then(function (r) {
            var letters = (String(r && r.text || "").match(/\p{L}/gu) || []).length, page = String(order[c.it.pg] + first);
            if (c.full && letters >= 80) out.textPics.push({ page: page, item: c.it.id, letters: letters });
            else if (c.over.length && letters >= 20) out.overText.push({ page: page, item: c.over[0].id });
          });
        }).then(null, function () {});
      });
      return chain.then(function () { if (K.release) try { K.release(); } catch (e) {} return out; });
    }, function () { return none; });
  }
  // The font files of a face (open TrueType parts only).
  function epubFonts(key) {
    var parts = T.faceParts(key).filter(function (p) { return !p.cff; });
    return parts.length ? parts.map(function (p) { return { data: p.bytes(), range: p.range }; }) : null;
  }
  // Fixed layout (E3): each page's picture, at 150 ppi (screen) or 300
  // (print), at most 16 MP; "text" mode leaves out the text that the
  // EPUB carries as text (LY_EPUB.live frames).
  function epubBackgrounds(d, pages, L, prof) {
    var out = {}, chain = Promise.resolve(), w = d.setup.w, h = d.setup.h;
    var scale = (prof.q === "print" ? 300 : 150) / 72;
    if (w * h * scale * scale > IMG_MAX_PX) scale = Math.sqrt(IMG_MAX_PX / (w * h));
    var skip = prof.fx === 2 ? null : window.LY_EPUB.live, cv = document.createElement("canvas");
    imageItems(d, pages).forEach(function (it) { chain = chain.then(function () { return A.load(it.a); }).catch(function () {}); });
    pages.forEach(function (id) {
      chain = chain.then(function () {
        var page = M.find(d.pages, id);
        if (!page) return null;
        LY.R.renderPage(d, page, L, scale, { getImage: A.get, background: "#fff", skipText: skip, canvas: cv });
        return toBlob(cv, "image/jpeg", 0.9).then(function (b) { return b.arrayBuffer(); }).then(function (ab) { out[id] = { data: new Uint8Array(ab), type: "image/jpeg" }; });
      });
    });
    return chain.then(function () { cv.width = cv.height = 1; return out; });
  }
  function ymdOf(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  // → Promise<{ bytes, report, check, name, ed, pub, cover }>
  function epubOf(doc, prof) {
    var O = window.LY_OUT, data = publishData();
    return epubLibs().then(function () {
      var ed = O.edition(doc, prof, data), d = ed.doc, pub = ed.pub;
      var L = ed.changed ? LY.R.computeLayout(d) : (ED.L || LY.R.computeLayout(d));
      var pages = O.pagesFor(d, prof);
      if (!pages.length) throw new Error("nopages");
      // LY-ERIGHTS: a CC licence the title's notes name
      var cc = pub ? window.LY_EPUB.ccOf(pub.notes) : null;
      var meta = pub ? {
        title: pub.t || d.name, sub: pub.sub, ser: pub.ser, sn: pub.sn, lang: O.lang(d, pub), ppl: pub.ppl, isbn: ed.isbn, printIsbn: ed.printIsbn,
        publisher: data && data.set && data.set.imp, date: /^\d{4}-\d\d-\d\d$/.test(pub.rel || "") ? pub.rel : ymdOf(new Date()), desc: pub.blurb, kw: pub.kw,
        rights: cc ? cc.rights : "", license: cc ? cc.license : ""
      } : { title: d.name, lang: O.lang(d, null), date: ymdOf(new Date()) };
      if (prof.fx) {
        return Promise.all([epubBackgrounds(d, pages, L, prof), epubCover(prof, pub, doc)]).then(function (r) {
          return window.LY_EPUB.buildFixed(d, {
            L: L, pages: pages, meta: meta, modified: new Date().toISOString().replace(/\.\d+Z$/, "Z"), mode: prof.fx === 2 ? "image" : "text",
            backgrounds: r[0], cover: r[1], fontFiles: prof.nf ? null : epubFonts, zip: window.AtelierZip, sha1: sha1
          }).then(function (res) {
            return window.LY_EPUBCHECK.check(res.bytes, window.AtelierZip).then(function (chk) {
              return { bytes: res.bytes, report: res.report, check: chk, name: fileName(doc, ".epub"), ed: ed, pub: pub, imp: !!meta.publisher, cover: r[1] || (r[0][pages[0]] ? { fx: 1, w: Math.round(d.setup.w * (prof.q === "print" ? 300 : 150) / 72), h: Math.round(d.setup.h * (prof.q === "print" ? 300 : 150) / 72) } : null) };
            });
          });
        });
      }
      return Promise.all([epubImages(d, pages, prof.q), epubCover(prof, pub, doc), epubTextPics(d, pages, L)]).then(function (r) {
        return window.LY_EPUB.build(d, {
          L: L, pages: pages, meta: meta, modified: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
          images: r[0], cover: r[1], fontFiles: prof.nf ? null : epubFonts, pageList: !prof.npl, zip: window.AtelierZip, sha1: sha1, a11yCert: prof.cert || "",
          textPics: r[2].textPics.length   // LY-ETXT: pictures of text: no conformance claim
        }).then(function (res) {
          // LY-ETXT: pictures of text, and text frames over them
          res.report.textPics = r[2].textPics; res.report.overText = r[2].overText; res.report.ocr = r[2].ocr;
          return window.LY_EPUBCHECK.check(res.bytes, window.AtelierZip).then(function (chk) {
            return { bytes: res.bytes, report: res.report, check: chk, name: fileName(doc, ".epub"), ed: ed, pub: pub, cover: r[1], imp: !!meta.publisher };
          });
        });
      });
    });
  }
  // Export › an EPUB profile: build, check, then the report (save,
  // preview in Library, mark it in Publishing).
  function exportEpub(prof) {
    var doc = LY.doc;
    if (!doc || exporting) return;
    LY.flushStory && LY.flushStory();
    exporting = true;
    LY.toast(t("ep.working"));
    epubOf(doc, prof).then(function (res) {
      exporting = false;
      LY.panels.epubReport(res, prof);
    }, function (e) {
      exporting = false;
      try { console.error("[orOS] layout: EPUB export failed", e); } catch (x) {}
      LY.toast(t(e && e.message === "nopages" ? "out.noPages" : "ep.fail"));
    });
  }
  function saveEpub(res) {
    var blob = new Blob([res.bytes], { type: "application/epub+zip" });
    return saveBlob(blob, res.name, "application/epub+zip", "EPUB", ".epub");
  }
  // A copy on the orOS disk, /internal/Layout/EPUB/, then Library shows
  // it without adding it.
  function previewEpub(res) {
    var fs = diskFs();
    if (!fs) { LY.toast(t("ep.noDisk")); return Promise.resolve(false); }
    // an ASCII name: some browsers' private disk refuses other letters
    // (Library reads the title from the book, not from the file name)
    var base = res.name.replace(/\.epub$/i, "").replace(/[^A-Za-z0-9 ._-]+/g, "").replace(/\s+/g, " ").trim();
    if (!/[A-Za-z0-9]/.test(base)) base = "book-" + String((LY.doc && LY.doc.id) || Date.now()).replace(/[^A-Za-z0-9-]+/g, "").slice(-24);
    var path = "/internal/Layout/EPUB/" + base.slice(0, 120) + ".epub";
    return Promise.resolve(fs.writeBlob(path, new Blob([res.bytes], { type: "application/epub+zip" }))).then(function () {
      res.path = path;
      if (res.quiet) { res.quiet = false; return true; }
      var p = window.parent;
      try { if (p && p !== window && typeof p.__orosOpenAt === "function") { p.__orosOpenAt("library", { preview: { path: path } }); return true; } } catch (e) {}
      LY.toast(t("ep.savedAt", { path: path }));
      return true;
    }, function () { LY.toast(t("ep.noDisk")); return false; });
  }
  // More › Check an EPUB…: any EPUB, from anywhere.
  function checkEpubFile() {
    pickFile(".epub,application/epub+zip").then(function (f) {
      if (!f) return null;
      if (f.size > 300 * 1024 * 1024) { LY.toast(t("ep.tooBig")); return null; }
      return Promise.all([epubLibs(), f.arrayBuffer()]).then(function (r) {
        return window.LY_EPUBCHECK.check(new Uint8Array(r[1]), window.AtelierZip);
      }).then(function (chk) { LY.panels.epubReport({ check: chk, name: f.name, only: true }); });
    }).catch(function () { LY.toast(t("ep.fail")); });
  }

  // "Send to an app…" (BR-SEND-12): the PDF goes to Files › Layout › PDF
  // (a free name, never over another file), then the shell's "Send
  // to…" sheet offers it to Mail, Transfer, Scan & PDF, Library…
  var PDF_DIR = "/internal/Layout/PDF";
  function sendApi() {
    try { var p = window.parent; return p && p !== window && p.orosSend && typeof p.orosSend.open === "function" ? p.orosSend : null; }
    catch (e) { return null; }
  }
  function canSendPdf() { return !!(sendApi() && diskFs()); }
  function freePdfPath(fs, name) {
    var base = name.replace(/\.pdf$/i, ""), n = 1;
    function next() {
      var p = PDF_DIR + "/" + (n === 1 ? base : base + " (" + n + ")") + ".pdf";
      return Promise.resolve(fs.stat(p)).then(function (st) { return !!st; }, function () { return false; }).then(function (taken) {
        if (!taken) return p;
        n++;
        return n > 500 ? null : next();
      });
    }
    return next();
  }
  function sendPdf(blob, name) {
    var fs = diskFs(), api = sendApi();
    if (!fs || !api) return Promise.reject(new Error("nosend"));
    return Promise.resolve(fs.mkdir ? fs.mkdir(PDF_DIR) : null).then(null, function () {}).then(function () { return freePdfPath(fs, name); }).then(function (p) {
      if (!p) throw new Error("full");
      return Promise.resolve(fs.writeBlob(p, blob)).then(function () {
        LY.toast(t("exp.sentAt", { path: p.slice("/internal/".length) }));
        api.open({ kind: "files", data: { items: [{ path: p, name: p.slice(p.lastIndexOf("/") + 1) }] } });
        return "sent";
      });
    });
  }

  var exporting = false;
  function exportPdf(opts) {
    var doc = LY.doc;
    if (!doc || exporting) return;
    LY.flushStory && LY.flushStory();
    exporting = true;
    LY.toast(t("exp.working"));
    var bad = 0, x1a = !!(opts && opts.x1a), x4 = !!(opts && opts.pdfx) || x1a, name = fileName(doc, x1a ? " (PDF-X-1a).pdf" : x4 ? " (PDF-X-4).pdf" : ".pdf");
    // imposition (LY-W10): the pages as they are, then on the sheets
    // (marks and creep are the sheets' then, not the pages')
    var imp = opts && opts.impose && opts.impose.kind && !opts.web ? opts.impose : null;   // a web PDF is never imposed (LY-WEB)
    if (imp) name = name.replace(/\.pdf$/, " - " + t("imp.file." + imp.kind) + ".pdf");
    var bopts = imp ? Object.assign({}, opts, { marks: false, creep: 0, spreads: false }) : opts;
    // tags (LY-N6) do not survive imposition, and PDF/X-1a is PDF 1.4
    if (bopts.tagged && (imp || x1a)) bopts = Object.assign({}, bopts, { tagged: false });
    if (opts && opts.web) name = fileName(doc, " (web).pdf");
    // LY-WEB: a web PDF with a target size is made again lower until it fits
    var made = opts && opts.web && !imp ? fitSize([bopts.ppi || 96, bopts.jq || 60], opts.max || 0, function (ppi, jq) {
      return pdfBlob(doc, Object.assign({}, bopts, { ppi: ppi, jq: jq })).then(function (b) { return { blob: b, size: b.size }; });
    }).then(function (f) {
      if (opts.max) LY.toast(t(f.fit ? "exp.webFit" : "exp.webBig", { mb: (f.res.size / 1048576).toFixed(1), ppi: f.tries[f.tries.length - 1].ppi }));
      return f.res.blob;
    }) : pdfBlob(doc, bopts);
    made.then(function (blob) {
      if (!imp) return blob;
      return Promise.all([blob.arrayBuffer(), script("impose.js", "LY_IMPOSE"), script("../vendor/pdf-lib/pdf-lib.min.js", "PDFLib")]).then(function (r) {
        var n = new Uint8Array(r[0]);
        return r[2].PDFDocument.load(n, { updateMetadata: false }).then(function (d0) {
          var pl = r[1].plan(d0.getPageCount(), imp.kind, { sig: imp.sig, creep: opts.creep || 0 });
          return r[1].make(r[2], n, pl, { marks: !!opts.marks });
        });
      }).then(function (x) { return new Blob([x.bytes], { type: "application/pdf" }); });
    }).then(function (blob) {
      // PDF/X-4 for the printer (LY-PORT-C), its colours in CMYK when asked
      if (!x4) return blob;
      return Promise.all([blob.arrayBuffer(), script("pdfout.js", "LY_PDFOUT")]).then(function (r) {
        return r[1].pdfx(doc, new Uint8Array(r[0]), { cmyk: !!opts.cmyk, x1a: x1a });
      }).then(function (x) { bad = (x.problems || []).length; return new Blob([x.bytes], { type: "application/pdf" }); });
    }).then(function (blob) {
      if (opts && opts.send) return sendPdf(blob, name);
      return saveBlob(blob, name, "application/pdf", "PDF", ".pdf");
    }).then(function (ok) {
      exporting = false;
      if (ok === "sent") return;
      if (ok) LY.toast(bad ? t(x1a ? "exp.x1aBad" : "exp.x4Bad", { n: bad }) : t("exp.done"));
    }, function (e) {
      exporting = false;
      try { console.error("[orOS] layout: PDF export failed", e); } catch (x) {}
      LY.toast(t("exp.fail"));
    });
  }

  // ---------- SVG (VEC-4, svgout.js loaded on first use) ----------
  // A page or some of its items as one SVG; pictures cut to their
  // frames at 150 ppi, embedded.
  function svgOf(doc, page, ids) {
    return script("svgout.js", "LY_SVGOUT").then(function (SO) {
      var imgs = {}, chain = Promise.resolve();
      imageItems(doc, [page.id]).forEach(function (it) {
        if (ids && ids.indexOf(it.id) < 0) return;
        chain = chain.then(function () { return cropImage(it, 150); }).then(function (im) { if (im) imgs[it.id] = im; }, function () {});
      });
      return chain.then(function () { return SO.build(doc, page, doc === LY.doc && ED.L ? ED.L : LY.R.computeLayout(doc), { ids: ids }, { images: imgs }); });
    });
  }
  function exportSvg(page) {
    var doc = LY.doc, order = M.pagesInOrder(doc), n = order.indexOf(page) + 1;
    return svgOf(doc, page, null).then(function (r) {
      if (!r) return false;
      return saveBlob(new Blob([r.svg], { type: "image/svg+xml" }), fileName(doc, (order.length > 1 ? "-" + n : "") + ".svg"), "image/svg+xml", "SVG", ".svg");
    });
  }
  // The picked items: "copy" (clipboard, as SVG and as text) or "save".
  function svgSelection(mode) {
    var doc = LY.doc, page = ED.curPage && ED.curPage(), ids = (ED.sel || []).slice();
    if (!doc || !page || !ids.length) return;
    LY.flushStory && LY.flushStory();
    svgOf(doc, page, ids).then(function (r) {
      if (!r) { LY.toast(t("svg.none")); return; }
      if (mode === "save") {
        return saveBlob(new Blob([r.svg], { type: "image/svg+xml" }), fileName(doc, ".svg"), "image/svg+xml", "SVG", ".svg")
          .then(function (ok) { if (ok) LY.toast(t("exp.done")); });
      }
      var cb = navigator.clipboard, done = function () { LY.toast(t("svg.copied")); };
      if (!cb) { LY.toast(t("svg.noClip")); return; }
      var plain = function () { return cb.writeText(r.svg).then(done); };
      if (typeof ClipboardItem === "function" && cb.write && ClipboardItem.supports && ClipboardItem.supports("image/svg+xml")) {
        return cb.write([new ClipboardItem({ "image/svg+xml": new Blob([r.svg], { type: "image/svg+xml" }), "text/plain": new Blob([r.svg], { type: "text/plain" }) })]).then(done, plain);
      }
      return plain();
    }).then(null, function (e) {
      try { console.error("[orOS] layout: svg failed", e); } catch (x) {}
      LY.toast(t("svg.noClip"));
    });
  }

  // ---------- PNG / JPG of one page ----------
  var IMG_MAX_PX = 16e6;
  // every page, or every spread, as images in one .zip (LY-W10)
  function exportImages(doc, opts) {
    var spreads = opts.page === "**", groups = spreads ? M.spreads(doc) : M.pagesInOrder(doc).map(function (p) { return [p]; });
    var jpg = opts.fmt === "jpg", ext = jpg ? ".jpg" : ".png", files = [], capped = false;
    var chain = script("../atelier/zip.js", "AtelierZip");
    groups.forEach(function (g, gi) {
      chain = chain.then(function () {
        var c2 = Promise.resolve();
        g.forEach(function (pg) { imageItems(doc, [pg.id]).forEach(function (it) { c2 = c2.then(function () { return A.load(it.a); }); }); });
        return c2;
      }).then(function () {
        var sizes = g.map(function (pg) { return M.pageSize(doc, pg); }), w = sizes.reduce(function (a, z) { return a + z.w; }, 0), h = Math.max.apply(null, sizes.map(function (z) { return z.h; }));
        var scale = (opts.dpi || 150) / 72;
        if (w * h * scale * scale > IMG_MAX_PX) { scale = Math.sqrt(IMG_MAX_PX / (w * h)); capped = true; }
        var cv = document.createElement("canvas"), x = 0;
        cv.width = Math.max(1, Math.round(w * scale)); cv.height = Math.max(1, Math.round(h * scale));
        var cx = cv.getContext("2d");
        cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
        g.forEach(function (pg, k) {
          var one = LY.R.renderPage(doc, pg, ED.L, scale, { getImage: A.get, background: "#fff" });
          cx.drawImage(one, Math.round(x * scale), 0);
          x += sizes[k].w;
        });
        return toBlob(cv, jpg ? "image/jpeg" : "image/png", 0.92);
      }).then(function (b) { return b.arrayBuffer(); }).then(function (ab) {
        var n = String(gi + 1);
        while (n.length < String(groups.length).length) n = "0" + n;
        files.push({ name: (spreads ? t("imp.spreadN") : t("imp.pageN")) + "-" + n + ext, data: new Uint8Array(ab) });
      });
    });
    return chain.then(function () {
      var bytes = window.AtelierZip.write(files, new Date());
      return saveBlob(new Blob([bytes], { type: "application/zip" }), fileName(doc, " - " + (spreads ? t("imp.spreads") : t("imp.pages")) + ".zip"), "application/zip", "ZIP", ".zip");
    }).then(function (ok) { return { ok: ok, capped: capped }; });
  }
  function exportImage(opts) {
    var doc = LY.doc;
    if (!doc || exporting) return;
    if (opts.page === "*" || opts.page === "**") {
      LY.flushStory && LY.flushStory();
      exporting = true;
      LY.toast(t("exp.working"));
      exportImages(doc, opts).then(function (r) {
        exporting = false;
        if (r.ok) LY.toast(r.capped ? t("exp.capped", { n: "≤ " + (opts.dpi || 150) }) : t("exp.done"));
      }, function (e) {
        exporting = false;
        try { console.error("[orOS] layout: images export failed", e); } catch (x) {}
        LY.toast(t("exp.fail"));
      });
      return;
    }
    var order = M.pagesInOrder(doc), page = M.find(doc.pages, opts.page);
    if (!page) return;
    LY.flushStory && LY.flushStory();
    exporting = true;
    LY.toast(t("exp.working"));
    var psz = M.pageSize(doc, page), scale = (opts.dpi || 150) / 72, w = psz.w, h = psz.h, capped = false;
    if (w * h * scale * scale > IMG_MAX_PX) { scale = Math.sqrt(IMG_MAX_PX / (w * h)); capped = true; }
    var chain = Promise.resolve();
    imageItems(doc, [page.id]).forEach(function (it) { chain = chain.then(function () { return A.load(it.a); }); });
    var jpg = opts.fmt === "jpg", n = order.indexOf(page) + 1;
    if (opts.fmt === "svg") {
      chain.then(function () { return exportSvg(page); }).then(function (ok) {
        exporting = false;
        if (ok) LY.toast(t("exp.done"));
      }, function (e) {
        exporting = false;
        try { console.error("[orOS] layout: svg export failed", e); } catch (x) {}
        LY.toast(t("exp.fail"));
      });
      return;
    }
    chain.then(function () {
      var cv = LY.R.renderPage(doc, page, ED.L, scale, { getImage: A.get, background: "#fff" });
      return toBlob(cv, jpg ? "image/jpeg" : "image/png", 0.92);
    }).then(function (blob) {
      var ext = jpg ? ".jpg" : ".png";
      return saveBlob(blob, fileName(doc, (order.length > 1 ? "-" + n : "") + ext), jpg ? "image/jpeg" : "image/png", jpg ? "JPEG" : "PNG", ext);
    }).then(function (ok) {
      exporting = false;
      if (ok) LY.toast(capped ? t("exp.capped", { n: Math.round(scale * 72) }) : t("exp.done"));
    }, function (e) {
      exporting = false;
      try { console.error("[orOS] layout: image export failed", e); } catch (x) {}
      LY.toast(t("exp.fail"));
    });
  }

  // ---------- Packages ----------
  function b64ToBlob(b64, type) {
    var bin = atob(b64), n = bin.length, u = new Uint8Array(n);
    for (var i = 0; i < n; i++) u[i] = bin.charCodeAt(i);
    return new Blob([u], { type: type });
  }
  function assetIds(doc) {
    var ids = {};
    doc.items.forEach(function (it) { if (it.t === "img" && it.a) ids[it.a] = 1; });
    return Object.keys(ids).sort();
  }
  // The font files of the user's families the styles use (LY-FONT):
  // they travel in the package, so the document looks the same on a
  // device that never had them.
  function fontFiles(doc) {
    var used = {}, out = {};
    F.famsUsed(doc).forEach(function (id) { used[id] = 1; });
    F.docFonts(doc).forEach(function (e) {
      if (!used[e.id]) return;
      ["r", "b", "i", "bi"].forEach(function (v) { if (e[v]) out[e[v]] = 1; });
    });
    return Object.keys(out).sort();
  }

  // .oroslayout = an orOS bundle (bundle.js, docs/oros-bundle.md): a
  // ZIP with content.json (the package without its assets), media/<id>
  // (images) and a thumbnail of the first page (when the document is
  // the open one: its text layout is at hand).
  var BUNDLE_MIME = "application/x-oros-layout";
  function thumbOf(doc) {
    var page = M.pagesInOrder(doc)[0];
    if (!page || doc !== LY.doc || !ED.L) return Promise.resolve(null);
    var chain = Promise.resolve();
    imageItems(doc, [page.id]).forEach(function (it) { chain = chain.then(function () { return A.load(it.a); }); });
    return chain.then(function () {
      var cv = LY.R.renderPage(doc, page, ED.L, 512 / Math.max(M.pageSize(doc, page).w, M.pageSize(doc, page).h), { getImage: A.get, background: "#fff" });
      return toBlob(cv, "image/png");
    }).then(null, function () { return null; });
  }
  function exportPackage(doc) {
    if (!doc) return;
    if (doc === LY.doc && LY.flushStory) LY.flushStory();
    doc = LY.findDoc(doc.id) || doc;
    bundleBytes(doc).then(function (bytes) {
      return saveBlob(new Blob([bytes], { type: BUNDLE_MIME }), fileName(doc, ".oroslayout"), BUNDLE_MIME, "orOS Layout", ".oroslayout");
    }).then(function (ok) { if (ok) LY.toast(t("exp.pkgDone")); }, function () { LY.toast(t("exp.fail")); });
  }
  // the .oroslayout bytes of a document (also inside the print package, LY-W15)
  function bundleBytes(doc) {
    var media = {}, chain = Promise.resolve();
    assetIds(doc).forEach(function (id) {
      chain = chain.then(function () { return A.blob(id); }).then(function (b) { if (b) media[id] = b; });
    });
    fontFiles(doc).forEach(function (name) {
      chain = chain.then(function () { return F.blob(name); }).then(function (b) { if (b) media[name] = b; });
    });
    return chain.then(function () { return thumbOf(doc); }).then(function (thumb) {
      return window.OrosBundle.write({
        mime: BUNDLE_MIME, app: "layout", schema: "layout/" + PKG_VER,
        content: { kind: PKG_KIND, ver: PKG_VER, doc: doc },
        meta: { title: doc.name || "", modified: doc.m, id: doc.id, language: LY.LANG, generator: "orOS Layout" },
        media: media, thumbnail: thumb, date: new Date()
      });
    });
  }
  function bundleFail(e) { say(e && e.code === "newer" ? t("imp.newer") : t("imp.bad")); }
  function fromBundle(r) {
    var pkg = r && r.content && typeof r.content === "object" ? r.content : null;
    if (pkg) {
      pkg.assets = {};
      Object.keys(r.media).forEach(function (k) { pkg.assets[k] = r.media[k].bytes; });
    }
    return openPackage(pkg);
  }
  // Home › Open › Unzipped folder: a .oroslayout someone unzipped
  // (and maybe changed: an image swapped, a text fixed by hand).
  function importFolder() {
    window.OrosBundle.pickFolder().then(function (files) {
      if (!files) return;
      // a Scribus "Collect for output" folder: the .sla and its pictures
      var list = Array.prototype.slice.call(files), sla = list.filter(function (f) { return /\.sla(\.gz)?$/i.test(f.name || ""); })[0];
      if (sla && !list.some(function (f) { return f.name === "content.json"; })) return importSla(sla, list.filter(isPicture), list.filter(isPdf)[0]);
      return window.OrosBundle.readFolder(files, { mime: BUNDLE_MIME }).then(fromBundle, bundleFail);
    }).then(null, function () { LY.toast(t("imp.bad")); });
  }

  // Open a file: a .oroslayout package, a Scribus .sla, an InDesign
  // .idml, a PDF or SVG pages (Affinity and others). Several SVG files
  // at once become one document, a page each (by file name); other
  // files picked together open one after another.
  var OPEN_ACCEPT = ".oroslayout,.zip,application/zip,.sla,.gz,.idml,.pdf,.svg,application/json,.json,application/xml,text/xml,application/vnd.adobe.indesign-idml-package,application/pdf,image/svg+xml,image/*,.jpg,.jpeg,.jfif,.jpe,.png,.gif,.webp,.tif,.tiff";
  function isSvg(f) { return /\.svg$/i.test(f.name || "") || f.type === "image/svg+xml"; }
  function isPdf(f) { return /\.pdf$/i.test(f.name || "") || f.type === "application/pdf"; }
  function isPicture(f) { return /\.(jpe?g|jpe|jfif|pjpe?g|pjp|png|gif|webp|bmp|tiff?)$/i.test(f.name || "") || /^image\/(jpeg|png|gif|webp|bmp|tiff)$/.test(f.type || ""); }
  function importPackage() {
    var dlg = LY.dialogHost();
    var pick = dlg && typeof dlg.openFiles === "function" ? dlg.openFiles(OPEN_ACCEPT) : new Promise(function (resolve) {
      var inp = document.createElement("input");
      inp.type = "file"; inp.accept = OPEN_ACCEPT; inp.multiple = true;
      inp.addEventListener("change", function () { resolve(inp.files ? Array.prototype.slice.call(inp.files) : null); });
      inp.click();
    });
    pick.then(function (files) {
      files = (Array.isArray(files) ? files : files ? [files] : []).filter(Boolean);
      if (!files.length) return;
      if (files.every(isSvg)) return importSvg(files);
      if (files.every(isPkgOrZip) && (files.length > 1 || isZip(files[0]))) return importMany(files);
      // a Scribus file picked with pictures: they are its linked
      // pictures; with a PDF: its print PDF, for the line breaks
      var sla = files.filter(function (f) { return /\.sla(\.gz)?$/i.test(f.name || ""); });
      if (sla.length === 1 && files.length > 1) {
        var pics = files.filter(isPicture), pdf = files.filter(isPdf)[0];
        files = files.filter(function (f) { return f !== sla[0] && f !== pdf && pics.indexOf(f) < 0; });
        var first = importSla(sla[0], pics, pdf);
        files.forEach(function (f) { first = Promise.resolve(first).then(function () { return openFile(f); }); });
        return first;
      }
      var chain = Promise.resolve();
      files.forEach(function (f) { chain = chain.then(function () { return openFile(f); }); });
      return chain;
    }, function () { LY.toast(t("imp.bad")); });
  }
  // Also the way in for a file from the system's "Open with" (shell fileopen.js).
  function openFile(f) {
    return Promise.resolve(f).then(function (f) {
      if (!f) return;
      if (/\.sla(\.gz)?$/i.test(f.name || "")) return importSla(f);
      if (/\.idml$/i.test(f.name || "")) return importIdml(f);
      if (/\.pdf$/i.test(f.name || "") || f.type === "application/pdf") return importPdf(f);
      if (isSvg(f)) return importSvg([f]);
      if (f.size > PKG_MAX) { say(t("imp.bad")); return; }
      return f.slice(0, 4).arrayBuffer().then(function (head) {
        if (window.OrosBundle.sniff(new Uint8Array(head)) !== null) {
          return f.arrayBuffer().then(function (ab) {
            return window.OrosBundle.read(new Uint8Array(ab), { mime: BUNDLE_MIME });
          }).then(fromBundle, bundleFail);
        }
        return f.text().then(function (txt) {
          var pkg = null;
          try { pkg = JSON.parse(txt); } catch (e) {}
          if (!batch && LY.openStored && LY.openStored(f.name, pkg)) return;
          return openPackage(pkg);
        });
      });
    }).then(null, function () { say(t("imp.bad")); });
  }
  // pkg.assets: base64 (older JSON packages) or bytes (bundles)
  function openPackage(pkg) {
    return Promise.resolve().then(function () {
      var doc = pkg && pkg.kind === PKG_KIND && pkg.ver === PKG_VER ? M.normDoc(pkg.doc) : null;
      if (!doc) { say(t("imp.bad")); return; }
      // a NEW document: never overwrites or resurrects another one
      doc.id = M.newId("doc");
      doc.m = LY.now();
      // LY-LIB: opened from Home's library, it remembers its file
      if (libMark) { doc.setup.ext = doc.setup.ext || {}; doc.setup.ext.src = libMark.path; doc.setup.ext.srcm = libMark.m; }
      var assets = pkg.assets && typeof pkg.assets === "object" ? pkg.assets : {};
      var failed = 0, fontsFailed = 0, chain = Promise.resolve();
      assetIds(doc).forEach(function (id) {
        var b64 = assets[id];
        if (!(typeof b64 === "string" || b64 instanceof Uint8Array) || !A.ID_RE.test(id)) { failed++; return; }
        chain = chain.then(function () {
          var type = /\.png$/.test(id) ? "image/png" : "image/jpeg";
          return A.put(id, typeof b64 === "string" ? b64ToBlob(b64, type) : new Blob([b64], { type: type }));
        }).then(null, function () { failed++; });
      });
      // a font missing from the package may already be on this disk
      fontFiles(doc).forEach(function (name) {
        var b = assets[name];
        chain = chain.then(function () {
          if (b instanceof Uint8Array || typeof b === "string") return F.put(name, typeof b === "string" ? b64ToBlob(b, "font/ttf") : new Blob([b], { type: "font/ttf" }));
          return F.blob(name).then(function (have) { if (!have) throw new Error("nofont"); });
        }).then(null, function () { fontsFailed++; });
      });
      return chain.then(function () {
        if (batch) return batch.add(doc, failed, fontsFailed);
        LY.addDoc(doc);
        LY.toast(failed ? t("imp.imgFail", { n: failed }) : fontsFailed ? t("imp.fontFail", { n: fontsFailed }) : t("imp.done"));
      });
    }).then(null, function () { say(t("imp.bad")); });
  }

  // LY-G9 (Chris 2026-12-05 «Ναι, με διαδρομή»): a house style kept as a
  // .oroslayout file (e.g. in an orOS Drive folder) → its Layout
  // document. The first time it comes in quietly as a new document,
  // marked with the file's path (setup.ext.hfile), and syncs like every
  // document; afterwards the same file, or a house style of the same
  // name already here, is used as it is. → Promise<{ doc } | { why }>
  // (why: bad = not a Layout package, notHouse = no house style in it,
  // newer = made by a newer Layout, full = it could not be stored)
  function isHouseDoc(d) { var h = d && d.setup && d.setup.ext && d.setup.ext.house; return !!(h && typeof h === "object" && Array.isArray(h.rules)); }
  function houseFromFile(file, path) {
    path = typeof path === "string" ? path.slice(0, 1030) : "";
    if (!file || file.size > PKG_MAX) return Promise.resolve({ why: "bad" });
    return file.slice(0, 4).arrayBuffer().then(function (head) {
      if (window.OrosBundle.sniff(new Uint8Array(head)) !== null) {
        return file.arrayBuffer().then(function (ab) { return window.OrosBundle.read(new Uint8Array(ab), { mime: BUNDLE_MIME }); }).then(function (r) {
          var pkg = r && r.content && typeof r.content === "object" ? r.content : null;
          if (pkg) { pkg.assets = {}; Object.keys(r.media || {}).forEach(function (k) { pkg.assets[k] = r.media[k].bytes; }); }
          return pkg;
        });
      }
      return file.text().then(function (txt) { try { return JSON.parse(txt); } catch (e) { return null; } });
    }).then(function (pkg) {
      var doc = pkg && pkg.kind === PKG_KIND && pkg.ver === PKG_VER ? M.normDoc(pkg.doc) : null;
      if (!doc) return { why: "bad" };
      if (!isHouseDoc(doc)) return { why: "notHouse" };
      var here = LY.data().docs.filter(function (d) { return isHouseDoc(d) && !M.needsNewer(d); });
      var same = here.filter(function (d) { return path && d.setup.ext.hfile === path; })[0] ||
                 here.filter(function (d) { return LY.docTitle(d).toLocaleLowerCase() === LY.docTitle(doc).toLocaleLowerCase(); })[0];
      if (same) return { doc: same };
      doc.id = M.newId("doc");
      doc.m = LY.now();
      doc.setup.ext.hfile = path;
      var assets = pkg.assets && typeof pkg.assets === "object" ? pkg.assets : {}, chain = Promise.resolve();
      assetIds(doc).forEach(function (id) {
        var b = assets[id];
        if (!(typeof b === "string" || b instanceof Uint8Array) || !A.ID_RE.test(id)) return;
        chain = chain.then(function () {
          var type = /\.png$/.test(id) ? "image/png" : "image/jpeg";
          return A.put(id, typeof b === "string" ? b64ToBlob(b, type) : new Blob([b], { type: type }));
        }).then(null, function () {});
      });
      fontFiles(doc).forEach(function (name) {
        var b = assets[name];
        if (b instanceof Uint8Array || typeof b === "string") chain = chain.then(function () { return F.put(name, typeof b === "string" ? b64ToBlob(b, "font/ttf") : new Blob([b], { type: "font/ttf" })); }).then(null, function () {});
      });
      return chain.then(function () { return LY.addDocQuiet(doc); }).then(function (ok) {
        return ok ? { doc: LY.findDoc(doc.id) || doc } : { why: "full" };
      });
    }).then(null, function (e) { return { why: e && e.code === "newer" ? "newer" : "bad" }; });
  }

  // ---------- Many packages at once ----------
  // Home › Open › A file takes several .oroslayout files and .zip files
  // of them (e.g. a folder zipped on the computer); Home › Open › A
  // folder in Files takes every package in a folder of the orOS disk
  // and its subfolders. One after another, each a new document as with
  // one file; Home stays open and one toast tells how many came in.
  // Documents live in the shared localStorage (R30): the first one that
  // does not fit is taken back and the rest are not opened, so nothing
  // is shown that a reload would lose.
  var batch = null;
  function say(msg) { if (!batch) LY.toast(msg); }
  var BATCH_MAX = 500, DEPTH_MAX = 4, PKG_RE = /\.oroslayout$/i;
  function isZip(f) { return /\.zip$/i.test(f.name || "") || f.type === "application/zip"; }
  function isPkgOrZip(f) { return PKG_RE.test(f.name || "") || isZip(f); }
  function byName(a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; }
  // files: Files, or { name, get() → Promise<File|null> } (the disk).
  // → Promise of { ok, bad, full, imgFail }
  function importMany(files) {
    files = (files || []).filter(Boolean);
    if (!files.length || batch) return Promise.resolve(null);
    var res = { ok: 0, bad: 0, full: 0, imgFail: 0 }, n = 0;
    batch = {
      // a document counts once it is stored (on the disk: written and
      // read back; else in localStorage)
      add: function (doc, failed) {
        if (res.full) return;
        return Promise.resolve(LY.addDocQuiet(doc)).then(function (ok) {
          if (!ok) { res.full = 1; return; }
          res.ok++;
          if (failed) res.imgFail++;
        });
      }
    };
    function one(f) {
      if (res.full) return;
      if (n >= BATCH_MAX) { res.bad++; return; }
      n++;
      var before = res.ok;
      return openFile(f).then(function () { if (res.ok === before && !res.full) res.bad++; });
    }
    function zipOf(f) {
      return window.orosZipIn.list(f).then(function (entries) {
        var chain = Promise.resolve();
        entries.filter(function (e) { return PKG_RE.test(e.name) && !/(^|\/)(__MACOSX\/|\.)/.test(e.name); }).sort(byName).forEach(function (e) {
          chain = chain.then(function () {
            if (res.full) return;
            return e.get(PKG_MAX).then(function (b) { return one(new File([b], e.name.split("/").pop())); }, function () { res.bad++; });
          });
        });
        return chain;
      }, function () { res.bad++; });
    }
    LY.toast(t("imp.manyWorking"));
    var chain = Promise.resolve();
    files.forEach(function (f) {
      chain = chain.then(function () {
        if (res.full) return;
        // a picked File may come from the shell's window (orosDialog), where
        // a Blob check by class fails across windows: tell a file by what it can do
        return Promise.resolve(typeof f.arrayBuffer === "function" ? f : f.get()).then(function (file) {
          if (!file) { res.bad++; return; }
          return isZip(file) ? zipOf(file) : one(file);
        }).then(null, function () { res.bad++; });
      });
    });
    return chain.then(function () {
      batch = null;
      if (LY.doc) LY.goHome(); else LY.renderHome();
      LY.toast(res.full ? t("imp.full", { n: res.ok }) : res.bad ? t("imp.manyBad", { n: res.ok, bad: res.bad }) : t("imp.many", { n: res.ok }));
      return res;
    });
  }

  // Home › Open › A folder in Files: a small browser of the orOS disk's
  // folders; "Open" takes this folder and its subfolders.
  function diskFs() {
    try { return (window.parent && window.parent.orosFS) || window.orosFS || null; }
    catch (e) { return window.orosFS || null; }
  }
  var ROOT = "/internal";
  function lsOf(fs, path) {
    return Promise.resolve(typeof fs.ready === "function" ? fs.ready() : null).then(function () { return fs.ls(path); })
      .then(function (en) { return (en || []).filter(function (e) { return e && typeof e.name === "string" && e.name.charAt(0) !== "."; }); }, function () { return []; });
  }
  // Layout's own document files (LY-DISK) and the Trash are never
  // imported again as copies.
  var SKIP_DIRS = [ROOT + "/Trash", ROOT + "/Layout"];
  // every package under path (subfolders to DEPTH_MAX), sorted by path
  function packagesIn(fs, path) {
    var out = [];
    function walk(p, depth) {
      if (SKIP_DIRS.indexOf(p) >= 0) return Promise.resolve();
      return lsOf(fs, p).then(function (en) {
        var chain = Promise.resolve();
        en.sort(byName).forEach(function (e) {
          var q = p + "/" + e.name;
          if (e.dir) { if (depth < DEPTH_MAX && SKIP_DIRS.indexOf(q) < 0) chain = chain.then(function () { return walk(q, depth + 1); }); }
          else if (PKG_RE.test(e.name) && out.length < BATCH_MAX) out.push(q);
        });
        return chain;
      });
    }
    return walk(path, 0).then(function () { return out; });
  }
  function diskItems(fs, paths) {
    return paths.map(function (p) {
      return { name: p, get: function () {
        return fs.read(p).then(function (b) { return b ? new File([b], p.split("/").pop()) : null; });
      } };
    });
  }
  function importDisk() {
    var fs = diskFs();
    if (!fs) { LY.toast(t("img.nofs")); return; }
    var cwd = ROOT, gen = 0;
    LY.openDialog(t("imp.diskTitle"), function (body, close) {
      var bar = el("div", "pn-row");
      var up = el("button", "btn small", t("imp.diskUp")); up.type = "button";
      var where = el("span", "hint");
      bar.appendChild(up); bar.appendChild(where);
      var list = el("div", "imp-dirs");
      var found = el("p", "hint");
      var act = el("div", "dlg-actions");
      var c = el("button", "btn", t("btn.cancel")); c.type = "button";
      var o = el("button", "btn primary", t("imp.diskGo")); o.type = "button";
      act.appendChild(c); act.appendChild(o);
      body.appendChild(bar); body.appendChild(list); body.appendChild(found); body.appendChild(act);
      var paths = [];
      c.addEventListener("click", close);
      up.addEventListener("click", function () { if (cwd !== ROOT) go(cwd.replace(/\/[^\/]+$/, "") || ROOT); });
      o.addEventListener("click", function () {
        if (!paths.length) return;
        close();
        importMany(diskItems(fs, paths));
      });
      function go(path) {
        cwd = path;
        var my = ++gen;
        up.disabled = path === ROOT;
        where.textContent = path === ROOT ? "/" : path.slice(ROOT.length);
        list.textContent = "";
        found.textContent = t("imp.diskLooking");
        o.disabled = true;
        lsOf(fs, path).then(function (en) {
          if (my !== gen) return;
          en.filter(function (e) { return e.dir && !(path === ROOT && e.name === "Trash"); }).sort(byName).forEach(function (e) {
            var b = el("button", "btn small block", "\ud83d\udcc1 " + e.name); b.type = "button";
            b.addEventListener("click", function () { go(path + "/" + e.name); });
            list.appendChild(b);
          });
          return packagesIn(fs, path);
        }).then(function (ps) {
          if (my !== gen || !ps) return;
          paths = ps;
          o.disabled = !ps.length;
          found.textContent = ps.length ? t("imp.diskFound", { n: ps.length }) : t("imp.diskNone");
        });
      }
      go(ROOT);
    }, true);
  }

  // ---------- Home's library (LY-LIB) ----------
  // Chris 2026-12-11: Home also lists the .oroslayout files saved in the
  // folders of the orOS disk (a book's project folder, an orOS Drive
  // folder), the ones on this device and the ones in the cloud only
  // (VD-OD, names and sizes from the vault: nothing is downloaded to
  // list them). Layout's own files (/internal/Layout) and the Trash are
  // not listed. Opening one makes it a Layout document the first time
  // (setup.ext.src = its path, srcm = the file's time); afterwards the
  // same file opens that document. → Promise<[{ path, name, dir, s, m, cloud }]>
  var LIB_MAX = 2000, LIB_DEPTH = 12, LIB_DIRS = 5000, LIB_FRESH = 30000;
  var libList = null, libAt = 0, libRun = null, libMark = null;
  // LY-FONTDIR: the same walk notes the font files of the font folders
  // (a folder named Fonts, Γραμματοσειρές, Schriften or Polices, and
  // its subfolders); orOS's own library (/internal/Fonts) is not one.
  // A .zip there counts too (a font as downloaded): its font files are
  // read only when a font is looked for (fontsFromFolders).
  var FONT_FILE_RE = /\.(ttf|otf|ttc|otc|woff2?|zip)$/i, LIB_FONTS = 3000;
  var libFonts = [];
  function fontDirName(n) {
    var k = String(n || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    return /^(fonts?|γραμματοσειρες|schriften|polices)$/.test(k);
  }
  function inFontDir(p) {
    if (p.indexOf(ROOT + "/Fonts/") === 0) return false;
    var seg = p.slice(ROOT.length + 1).split("/");
    seg.pop();
    return seg.some(fontDirName);
  }
  function fontKey(n) { return String(n || "").replace(/^[A-Z]{6}\+/, "").replace(/\.[a-z0-9]+$/i, "").toLowerCase().replace(/[^a-z0-9]/g, ""); }
  function fontEntry(p, cloud) { return { path: p, key: fontKey(p.slice(p.lastIndexOf("/") + 1)), cloud: !!cloud, zip: /\.zip$/i.test(p) }; }
  function libVault() {
    try { var p = window.parent; if (p && p !== window && p.orosVault) return p.orosVault; } catch (e) { void e; }
    return window.orosVault || null;
  }
  function libSkip(p) {
    if (p !== ROOT && p.indexOf(ROOT + "/") !== 0) return true;
    if (/\/\./.test(p.slice(ROOT.length))) return true;
    return SKIP_DIRS.some(function (d) { return p === d || p.indexOf(d + "/") === 0; });
  }
  function libEntry(p, s, m, cloud) {
    var i = p.lastIndexOf("/");
    return { path: p, name: p.slice(i + 1).replace(PKG_RE, ""), dir: p.slice(0, i), s: Number(s) || 0, m: Number(m) || 0, cloud: !!cloud };
  }
  function diskLibrary(fresh) {
    if (!fresh && libList && Date.now() - libAt < LIB_FRESH) return Promise.resolve(libList);
    if (libRun) return libRun;
    var fs = diskFs(), out = [], fonts = [], seen = Object.create(null), dirs = 0;
    if (!fs) return Promise.resolve([]);
    function walk(p, depth) {
      if (depth > LIB_DEPTH || dirs >= LIB_DIRS || libSkip(p)) return Promise.resolve();
      dirs++;
      return lsOf(fs, p).then(function (en) {
        var chain = Promise.resolve();
        en.forEach(function (e) {
          var q = p + "/" + e.name;
          if (e.dir) { chain = chain.then(function () { return walk(q, depth + 1); }); return; }
          if (FONT_FILE_RE.test(e.name)) { if (!seen[q] && fonts.length < LIB_FONTS && inFontDir(q)) { seen[q] = 1; fonts.push(fontEntry(q, false)); } return; }
          if (!PKG_RE.test(e.name) || seen[q] || out.length >= LIB_MAX) return;
          seen[q] = 1;
          chain = chain.then(function () {
            return Promise.resolve(typeof fs.stat === "function" ? fs.stat(q) : null).then(null, function () { return null; }).then(function (st) {
              out.push(libEntry(q, st && st.size, st && st.mtime, false));
            });
          });
        });
        return chain;
      });
    }
    libRun = walk(ROOT, 0).then(function () {
      var V = libVault(), od = [];
      return Promise.resolve(V && typeof V.odReady === "function" ? V.odReady() : null).then(null, function () {}).then(function () {
        try { od = V && typeof V.remoteOnly === "function" ? V.remoteOnly(ROOT) || [] : []; } catch (e) { od = []; }
        od.forEach(function (e) {
          var p = e && typeof e.path === "string" ? e.path : "";
          if (p && !seen[p] && FONT_FILE_RE.test(p) && !libSkip(p) && fonts.length < LIB_FONTS && inFontDir(p)) { seen[p] = 1; fonts.push(fontEntry(p, true)); return; }
          if (!p || seen[p] || !PKG_RE.test(p) || libSkip(p) || out.length >= LIB_MAX) return;
          seen[p] = 1;
          out.push(libEntry(p, e.s, e.m, true));
        });
      });
    }).then(function () {
      out.sort(function (a, b) { return M.cmpStr(a.path, b.path); });
      fonts.sort(function (a, b) { return M.cmpStr(a.path, b.path); });
      libList = out; libFonts = fonts; libAt = Date.now(); libRun = null;
      return out;
    }, function () { libRun = null; return libList || []; });
    return libRun;
  }
  // the Layout document made from a library file, if any
  function libDocOf(path) {
    return LY.data().docs.filter(function (d) { return d.setup && d.setup.ext && d.setup.ext.src === path && !M.needsNewer(d); })
      .sort(function (a, b) { return M.maxM(b) - M.maxM(a); })[0] || null;
  }
  // e: an entry of diskLibrary. A file changed since its document was
  // made asks first: open the document, or bring the file in again as
  // a new document (the old one stays, nothing is overwritten).
  var libOpening = false;
  function openFromDisk(e) {
    if (!e || typeof e.path !== "string" || libOpening) return Promise.resolve(false);
    var have = libDocOf(e.path);
    if (have) {
      var was = srcmOf(have);
      if (!(e.m && was && e.m > was)) { LY.openDoc(have.id); return Promise.resolve(true); }
      return new Promise(function (resolve) {
        LY.openDialog(t("dlib.newerTitle"), function (body, close) {
          body.appendChild(el("p", "hint", t("dlib.newer", { name: LY.docTitle(have) })));
          var act = el("div", "dlg-actions");
          var keep = el("button", "btn", t("dlib.openCopy")); keep.type = "button";
          var again = el("button", "btn primary", t("dlib.bringNew")); again.type = "button";
          act.appendChild(keep); act.appendChild(again);
          body.appendChild(act);
          keep.addEventListener("click", function () { close(); LY.openDoc(have.id); resolve(true); });
          again.addEventListener("click", function () { close(); resolve(libImport(e)); });
        }, true);
      });
    }
    return libImport(e);
  }
  // LY-FOLDER (Chris 2026-12-12): a document changed through orOS Gate is
  // saved back to its folder file; the time of that write is kept on this
  // device (oros-layout-wb, path → mtime), so the file Layout wrote itself
  // never counts as newer than its document.
  var WB_KEY = "oros-layout-wb", WB_MAX = 300;
  function wbMap() {
    try { var o = JSON.parse(localStorage.getItem(WB_KEY) || "null"); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch (e) { return {}; }
  }
  function wbNote(path, m) {
    var o = wbMap();
    o[path] = m;
    var ks = Object.keys(o);
    if (ks.length > WB_MAX) ks.sort(function (a, b) { return o[a] - o[b]; }).slice(0, ks.length - WB_MAX).forEach(function (k) { delete o[k]; });
    try { localStorage.setItem(WB_KEY, JSON.stringify(o)); } catch (e) { void e; }
  }
  function srcmOf(doc) {
    var x = doc && doc.setup && doc.setup.ext ? doc.setup.ext : {};
    return Math.max(Number(x.srcm) || 0, Number(wbMap()[x.src]) || 0);
  }
  function libPathOk(path) { return typeof path === "string" && path.length < 1000 && PKG_RE.test(path) && path.indexOf("/..") < 0 && !libSkip(path); }
  // → Promise<id | null>: the document of a folder file, as Home opens it
  // (its document when the file is not newer, else the file brought in
  // as a new document; nothing is asked)
  function libFor(path) {
    var fs = diskFs();
    if (!fs || !libPathOk(path)) return Promise.resolve(null);
    return Promise.resolve(typeof fs.stat === "function" ? fs.stat(path) : null).then(null, function () { return null; }).then(function (st) {
      var m = st && typeof st.mtime === "number" ? st.mtime : 0, have = libDocOf(path);
      if (have && !(m && m > srcmOf(have))) return have.id;
      if (libOpening) return null;
      return libImport({ path: path, m: m, cloud: !st }).then(function (ok) { var d = ok ? libDocOf(path) : null; return d ? d.id : null; });
    });
  }
  // → Promise<bool>: the document written back to its folder file
  function libSave(id) {
    var d = LY.findDoc(id), fs = diskFs(), src = d && d.setup && d.setup.ext ? d.setup.ext.src : "";
    if (!d || !fs || typeof fs.write !== "function" || !libPathOk(src)) return Promise.resolve(false);
    if (d === LY.doc && LY.flushStory) LY.flushStory();
    return bundleBytes(LY.findDoc(id) || d).then(function (bytes) {
      return fs.write(src, new Blob([bytes], { type: BUNDLE_MIME }));
    }).then(function () {
      return Promise.resolve(typeof fs.stat === "function" ? fs.stat(src) : null).then(null, function () { return null; });
    }).then(function (st) {
      wbNote(src, st && typeof st.mtime === "number" ? st.mtime : Date.now());
      libAt = 0;
      return true;
    }, function () { return false; });
  }
  function libImport(e) {
    libOpening = true;
    LY.toast(e.cloud ? t("dlib.fetching") : t("dlib.opening"));
    var before = LY.data().docs.length;
    return Promise.resolve(LY.diskFile(e.path)).then(function (f) {
      if (!f) { LY.toast(t("dlib.cant")); return false; }
      libMark = { path: e.path, m: e.m || Date.now() };
      return openFile(f).then(function () { return LY.data().docs.length > before; });
    }).then(function (ok) { libMark = null; libOpening = false; return ok; }, function () { libMark = null; libOpening = false; LY.toast(t("dlib.cant")); return false; });
  }

  // ---------- Images ----------
  // ---------- Scribus, InDesign ----------
  // A NEW document from another program's file; images inside the file
  // are stored like placed ones, linked images stay as empty frames
  // that keep the file name.
  var FOREIGN_MAX = 100 * 1024 * 1024;
  function baseName(f, ext) { return String(f.name || "").replace(ext, "").slice(0, 120); }
  // pics: the pictures picked with the file (its linked pictures, by
  // name); pdf: its print PDF, whose line breaks the text takes.
  // → Promise of a report (the Assistant's card) or null:
  // { sla: 1, pages, items, skipped, placed, missing, fit }
  function importSla(f, pics, pdf, opts) {
    if (f.size > FOREIGN_MAX || !window.LY_SLA) { LY.toast(t("sla.bad")); return Promise.resolve(null); }
    LY.toast(t("sla.working"));
    // a compressed .sla.gz is unpacked first (gzip magic, not the name)
    return f.arrayBuffer().then(function (buf) {
      var u = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
      return u[0] === 0x1f && u[1] === 0x8b ? window.LY_SLA.gunzip(buf) : new TextDecoder().decode(buf);
    }).then(function (txt) {
      var res = null;
      if (typeof txt !== "string") { LY.toast(t("sla.bad")); return; }
      try { res = window.LY_SLA.convert(txt, { now: LY.now(), name: (opts && opts.name) || baseName(f, /\.sla(\.gz)?$/i) }); } catch (e) { res = null; }
      if (!res) { LY.toast(t("sla.bad")); return; }
      var fit = null;
      return useSrcFonts(res.doc).then(function () { return pdf ? fitToPdf(res.doc, pdf) : { msg: "" }; }).then(function (fr) {
        fit = fr.rep || null;
        return addForeign(res, window.LY_SLA.inlineImage, t("sla.done", { p: res.stats.pages, n: res.stats.items }) + fr.msg, "", pics);
      }).then(function (pl) {
        return { sla: 1, pages: res.stats.pages, items: res.stats.items, skipped: res.stats.skipped, placed: pl.placed, missing: pl.missing, fit: fit };
      });
    }).then(null, function () { LY.toast(t("sla.bad")); return null; });
  }
  // pics: pictures to fill the linked frames with, by name (a folder
  // port, LY-PORT3); opts.name: the new document's name
  function importIdml(f, pics, opts) {
    if (f.size > FOREIGN_MAX || !window.LY_IDML) { LY.toast(t("idml.bad")); return Promise.resolve(null); }
    LY.toast(t("idml.working"));
    return f.arrayBuffer().then(function (buf) {
      return window.LY_IDML.open(buf, { now: LY.now(), name: (opts && opts.name) || baseName(f, /\.idml$/i) });
    }).then(function (res) {
      if (!res) { LY.toast(t("idml.bad")); return null; }
      return addForeign(res, function (im) { return Promise.resolve(window.LY_IDML.imageBlob(im)); }, t("idml.done", { p: res.stats.pages, n: res.stats.items }), "idml.skipped", pics).then(function (pl) {
        return { idml: 1, pages: res.stats.pages, items: res.stats.items, skipped: res.stats.skipped, placed: pl.placed, missing: pl.missing };
      });
    }).then(null, function () { LY.toast(t("idml.bad")); return null; });
  }
  // ---------- A page of another file as a picture (LY-PRO W4b) ----------
  // A PDF, Scribus (.sla, .sla.gz) or InDesign (.idml) page, drawn at
  // up to 300 ppi (4000 px on its long side) and placed in the picture
  // frame like any picture: it.ext.pp = { f: file name, k: pdf|sla|idml,
  // p: page } says where it came from. An Affinity .af cannot be drawn
  // here (its pages are Affinity's own); export its PDF and place that.
  var PAGE_ACCEPT = ".pdf,application/pdf,.sla,.gz,.idml,application/vnd.adobe.indesign-idml-package";
  function pageKind(f) {
    var n = f.name || "";
    return /\.pdf$/i.test(n) || f.type === "application/pdf" ? "pdf" : /\.idml$/i.test(n) ? "idml" : /\.sla(\.gz)?$/i.test(n) ? "sla" : /\.af$/i.test(n) ? "af" : "";
  }
  // → Promise of { n, size(k) → { w, h } pt, draw(k, scale) → Promise of a canvas, close() } or null
  function pageSource(f, kind) {
    if (kind === "pdf") {
      return f.arrayBuffer().then(function (buf) { return window.LY_PDFIN.loadLib().then(function (lib) {
        if (!lib.GlobalWorkerOptions.workerSrc) lib.GlobalWorkerOptions.workerSrc = "../vendor/pdfjs/pdf.worker.min.js";
        return lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, enableXfa: false, disableAutoFetch: true, disableStream: true, stopAtErrors: false }).promise;
      }); }).then(function (pdf) {
        var sizes = {};
        return {
          n: pdf.numPages,
          draw: function (k, ppi) {
            return pdf.getPage(k).then(function (page) {
              var v1 = page.getViewport({ scale: 1 }), sc = Math.min(ppi / 72, 4000 / Math.max(v1.width, v1.height));
              var vp = page.getViewport({ scale: sc }), cv = document.createElement("canvas");
              cv.width = Math.max(1, Math.round(vp.width)); cv.height = Math.max(1, Math.round(vp.height));
              var cx = cv.getContext("2d");
              cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
              sizes[k] = { w: v1.width, h: v1.height };
              return page.render({ canvasContext: cx, viewport: vp }).promise.then(function () { return cv; });
            });
          },
          close: function () { try { pdf.destroy(); } catch (e) {} }
        };
      });
    }
    var made;
    if (kind === "sla") {
      made = f.arrayBuffer().then(function (buf) {
        var u = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
        return u[0] === 0x1f && u[1] === 0x8b ? window.LY_SLA.gunzip(buf) : new TextDecoder().decode(buf);
      }).then(function (txt) {
        var res = typeof txt === "string" ? window.LY_SLA.convert(txt, { now: LY.now(), name: baseName(f, /\.sla(\.gz)?$/i) }) : null;
        if (!res) return null;
        res.keep = 1;
        return useSrcFonts(res.doc).then(function () { return addForeign(res, window.LY_SLA.inlineImage, ""); });
      });
    } else if (kind === "idml") {
      made = f.arrayBuffer().then(function (buf) { return window.LY_IDML.open(buf, { now: LY.now(), name: baseName(f, /\.idml$/i) }); }).then(function (res) {
        if (!res) return null;
        res.keep = 1;
        return addForeign(res, function (im) { return Promise.resolve(window.LY_IDML.imageBlob(im)); }, "");
      });
    } else return Promise.resolve(null);
    return made.then(function (r) {
      if (!r || !r.doc) return null;
      var doc = r.doc, pages = M.pagesInOrder(doc), L = null;
      return Promise.all(assetIds(doc).map(function (id) { return A.load(id).then(null, function () { return null; }); })).then(function () {
        return {
          n: pages.length,
          draw: function (k, ppi) {
            var pg = pages[k - 1], sz = M.pageSize(doc, pg);
            L = L || LY.R.computeLayout(doc);
            return Promise.resolve(LY.R.renderPage(doc, pg, L, Math.min(ppi / 72, 4000 / Math.max(sz.w, sz.h)), { getImage: A.get, background: "#fff" }));
          },
          close: function () {}
        };
      });
    });
  }
  function askPage(n, name) {
    if (n <= 1) return Promise.resolve(1);
    return new Promise(function (resolve) {
      var done = false;
      var close = LY.openDialog(t("pp.title"), function (body, close) {
        body.appendChild(el("p", "hint", t("pp.which", { f: name, n: n })));
        var inp = el("input", "inp num");
        inp.type = "number"; inp.min = 1; inp.max = n; inp.value = 1;
        inp.setAttribute("aria-label", t("pp.page"));
        body.appendChild(inp);
        var act = el("div", "dlg-actions");
        var c = el("button", "btn", t("btn.cancel")); c.type = "button";
        var o = el("button", "btn primary", t("pp.place")); o.type = "button";
        c.addEventListener("click", function () { close(); });
        o.addEventListener("click", function () {
          var k = Math.round(Number(inp.value));
          if (!(k >= 1 && k <= n)) { inp.focus(); return; }
          done = true; close(); resolve(k);
        });
        inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); o.click(); } });
        act.appendChild(c); act.appendChild(o);
        body.appendChild(act);
      });
      var d = document.getElementById("dlg");
      if (d) d.addEventListener("close", function () { if (!done) resolve(0); }, { once: true });
      void close;
    });
  }
  // Page k of a file as a stored picture (the orOS Gate's placepage,
  // proassist.js): → Promise of { a, iw, ih, nm, pp } (throws { why }).
  function pageImage(f, k) {
    var kind = pageKind(f), src = null;
    if (kind === "af") return Promise.reject({ why: "affinity" });
    if (!kind) return Promise.reject({ why: "notPage" });
    if (f.size > FOREIGN_MAX) return Promise.reject({ why: "tooBig" });
    return pageSource(f, kind).then(function (s) {
      src = s;
      if (!src || !src.n) throw { why: "unreadable" };
      if (!(k >= 1 && k <= src.n)) throw { why: "noPage", pages: src.n };
      return src.draw(k, 300);
    }).then(function (cv) { return toBlob(cv, "image/png"); }).then(function (blob) {
      var nm = String(f.name || "page").replace(/\.(pdf|idml|sla(\.gz)?)$/i, "") + " · " + k + ".png";
      return A.importFile(new File([blob], nm, { type: "image/png" })).then(function (r) {
        if (src) src.close();
        return { a: r.id, iw: r.w, ih: r.h, nm: r.name, pp: { f: String(f.name || "").slice(0, 120), k: kind, p: k } };
      });
    }).then(null, function (e) { if (src) src.close(); throw e && e.why ? e : { why: "unreadable" }; });
  }
  // The picture frame `itemId` gets page k of file f (picked when f is
  // not given; k asked when there are several). → Promise of true/false
  function placePage(itemId, f, k) {
    var src = null;
    return (f ? Promise.resolve(f) : pickFile(PAGE_ACCEPT)).then(function (file) {
      if (!file) return false;
      f = file;
      var kind = pageKind(f);
      if (kind === "af") { LY.toast(t("pp.af")); return false; }
      if (!kind || f.size > FOREIGN_MAX) { LY.toast(t("pp.bad")); return false; }
      LY.toast(t("pp.working"));
      return pageSource(f, kind).then(function (s) {
        src = s;
        if (!src || !src.n) { LY.toast(t("pp.bad")); return false; }
        return (k >= 1 && k <= src.n ? Promise.resolve(k) : askPage(src.n, f.name || "")).then(function (pk) {
          if (!pk) return false;
          return src.draw(pk, 300).then(function (cv) { return toBlob(cv, "image/png"); }).then(function (blob) {
            var nm = String(f.name || "page").replace(/\.(pdf|idml|sla(\.gz)?)$/i, "") + " · " + pk + ".png";
            return A.importFile(new File([blob], nm, { type: "image/png" }));
          }).then(function (res) {
            var pic = { a: res.id, iw: res.w, ih: res.h, nm: res.name, pp: { f: String(f.name || "").slice(0, 120), k: kind, p: pk } };
            var ok = LY.op(function (doc, now) { return window.LayoutPro.setPage(doc, itemId, pic, now) ? undefined : false; });
            LY.toast(t("pp.done", { p: pk, f: f.name || "" }));
            return !!ok;
          });
        });
      });
    }).then(function (r) { if (src) src.close(); return r; }, function () { if (src) src.close(); LY.toast(t("pp.bad")); return false; });
  }

  // PDF: text → editable frames, the rest → one picture per page
  function importPdf(f) {
    if (f.size > FOREIGN_MAX || !window.LY_PDFIN) { LY.toast(t("pdf.bad")); return; }
    LY.toast(t("pdf.start"));
    return f.arrayBuffer().then(function (buf) {
      return window.LY_PDFIN.open(buf, { now: LY.now(), name: baseName(f, /\.pdf$/i) }, A.importFile, function (k, n) {
        LY.toast(t("pdf.working", { n: k, t: n }));
      });
    }).then(function (res) {
      if (!res) { LY.toast(t("pdf.bad")); return; }
      LY.addDoc(res.doc);
      var msg = t("pdf.done", { p: res.stats.pages, n: res.stats.frames, i: res.stats.pictures || 0 });
      if (res.stats.cut) msg += " " + t("pdf.cut", { n: res.stats.pages, t: res.stats.total });
      LY.toast(msg);
    }).then(null, function () { LY.toast(t("pdf.bad")); });
  }
  // Rebuild a print PDF: the PDF (its trim box) and, picked with it,
  // the original pictures and texts → a NEW document that looks like
  // the PDF, then the report of what landed where it was.
  var REBUILD_ACCEPT = ".pdf,application/pdf,image/*,.jpg,.jpeg,.jfif,.jpe,.png,.webp,.tif,.tiff,.txt,.md,.html,.htm,.af";
  var rebuilding = false;
  function rebuildPdf() {
    var RB = window.LY_REBUILD, dlg = LY.dialogHost();
    if (!RB || rebuilding) return;
    var pick = dlg && typeof dlg.openFiles === "function" ? dlg.openFiles(REBUILD_ACCEPT) : new Promise(function (resolve) {
      var inp = document.createElement("input");
      inp.type = "file"; inp.accept = REBUILD_ACCEPT; inp.multiple = true;
      inp.addEventListener("change", function () { resolve(inp.files ? Array.prototype.slice.call(inp.files) : null); });
      inp.click();
    });
    return pick.then(function (files) {
      files = (Array.isArray(files) ? files : files ? [files] : []).filter(Boolean);
      if (!files.length) return;
      var pdf = files.filter(function (f) { return /\.pdf$/i.test(f.name || "") || f.type === "application/pdf"; })[0];
      if (!pdf) { LY.toast(t("rb.noPdf")); return; }
      framesDlg(function (thread) {
        rebuild(pdf, files.filter(function (f) { return f !== pdf; }), { thread: thread }).then(null, function () { LY.toast(t("rb.bad")); });
      });
    }).then(null, function () { rebuilding = false; LY.toast(t("rb.bad")); });
  }
  // Text frames per page (every line where it was, the default) or an
  // article's frames going on from page to page (LY-THR); the choice
  // is kept for the session.
  var rbThread = false;
  function framesDlg(go) {
    var U = LY.ui;
    LY.openDialog(t("rb.frames"), function (body, close) {
      var wrap = el("div"), hint = el("p", "hint");
      function draw() {
        wrap.innerHTML = "";
        wrap.appendChild(U.seg([["page", t("rb.perPage")], ["thread", t("rb.thread")]], rbThread ? "thread" : "page", function (v) { rbThread = v === "thread"; draw(); }));
        hint.textContent = t(rbThread ? "rb.threadHint" : "rb.perPageHint");
      }
      draw();
      body.appendChild(wrap);
      body.appendChild(hint);
      var act = el("div", "dlg-actions");
      act.appendChild(el("span", "spacer"));
      act.appendChild(U.btn(t("btn.cancel"), close));
      act.appendChild(U.btn(t("rb.go"), function () { close(); go(rbThread); }, "primary"));
      body.appendChild(act);
    });
  }
  // also for the Assistant: pdf (a File), sources (Files), opts
  // { chat: the Assistant's conversation, for "Back to the Assistant",
  // thread: frames that go on from page to page }
  // → Promise of the report, or null. A print PDF may be big (pictures
  // at 300 ppi): up to REBUILD_MAX.
  var REBUILD_MAX = 1024 * 1024 * 1024;
  function rebuild(pdf, sources, opts) {
    var RB = window.LY_REBUILD;
    if (!RB || rebuilding) return Promise.resolve(null);
    if (pdf.size > REBUILD_MAX) { LY.toast(t("rb.bad")); return Promise.resolve(null); }
    rebuilding = true;
    fontDirNote = null;
    var stop = false;
    LY.toast(t("rb.start", { n: sources.length }), t("btn.cancel"), function () { stop = true; });
    return pdf.arrayBuffer().then(function (buf) {
      return RB.open(buf, sources, { now: LY.now(), name: (opts && opts.name) || baseName(pdf, /\.pdf$/i), lang: LY.BASE, names: RB.names(LY.LANG), thread: !!(opts && opts.thread), cancelled: function () { return stop; }, matchFonts: matchFonts }, A.importFile, function (k, n) {
        LY.toast(t("rb.working", { n: k, t: n }), t("btn.cancel"), function () { stop = true; });
      });
    }).then(function (res) {
      rebuilding = false;
      if (res && res.cancelled) { LY.toast(t("rb.stopped")); return null; }
      if (!res) { LY.toast(t("rb.bad")); return null; }
      if (fontDirNote && (fontDirNote.added.length || fontDirNote.ps.length)) res.report.fontDir = fontDirNote;
      LY.addDoc(res.doc);
      LY.toast(t("rb.done", { p: res.report.pages }));
      reportDlg(res.report, opts && opts.chat);
      return res.report;
    }, function (e) { rebuilding = false; throw e; });
  }
  // The line breaks of a document's own print PDF (Scribus import):
  // → Promise of { msg: a sentence for the message, rep: matchPdf's
  // report or null }.
  function fitToPdf(doc, pdf) {
    var RB = window.LY_REBUILD, bad = { msg: " " + t("sla.fitBad"), rep: null };
    if (!RB || pdf.size > REBUILD_MAX) return Promise.resolve(bad);
    LY.toast(t("sla.fitting"));
    return pdf.arrayBuffer().then(function (buf) { return RB.pdfText(buf); }).then(function (txt) {
      if (!txt) return bad;
      var rep = RB.matchPdf(doc, txt.pages, { fitName: t("sla.fitStyle"), lang: LY.BASE === "el" ? "el" : "en", now: LY.now() });
      if (!rep.matched) return { msg: bad.msg, rep: rep };
      return { msg: " " + t("sla.fit", { n: rep.inPlace, t: rep.checked }), rep: rep };
    }).then(null, function () { return bad; });
  }
  // Font names from a PDF or another program's file → the same families
  // on the orOS disk or at Fontsource, loaded (LY-FONT); a family that
  // does not load is left out, so our fonts stand in for it.
  // LY-FONTDIR (Chris 2026-12-11): a name that is not in the font
  // library is first looked for in the font folders of the orOS disk
  // (on this device or in the cloud only): a file whose name starts
  // like the font is read, and when its family is the one asked for
  // and it can be kept (TrueType outlines, embedding allowed: check()),
  // it joins the library, as if the person had added it in Settings ›
  // Fonts. A family found there with PostScript outlines only is noted
  // (fontDirNote.ps): Layout's PDFs need its TrueType file.
  var FD_PER_NAME = 8, FD_READS = 40, FD_ZIPS = 20, FD_ZIP_MAX = 100 * 1024 * 1024, FD_IN_ZIPS = 200, fontDirNote = null;
  // a PDF's font name → the family of the file found for it by its
  // PostScript name (LY-FONTDIR2), so match() finds that family
  var fontAlias = {};
  var FONT_IN_ZIP = /\.(ttf|otf|ttc|otc|woff2?)$/i;
  // the font files inside the font folders' zips, as entries with their
  // bytes (path "<zip>!<name>"); a zip that cannot be read adds none
  function zipFonts(zips) {
    var Z = window.LY_IDML, out = [], chain = Promise.resolve();
    if (!Z || typeof Z.unzipFiles !== "function") return Promise.resolve(out);
    zips.slice(0, FD_ZIPS).forEach(function (z) {
      chain = chain.then(function () { return LY.diskFile(z.path); }).then(function (blob) {
        if (!blob || blob.size > FD_ZIP_MAX) return null;
        return blob.arrayBuffer().then(function (buf) {
          return Z.unzipFiles(buf, function (n) { return FONT_IN_ZIP.test(n) && !/(^|\/)(__MACOSX|\.)/.test(n); });
        }).then(function (files) {
          Object.keys(files).sort().forEach(function (n) {
            if (out.length < FD_IN_ZIPS) out.push({ path: z.path + "!" + n, key: fontKey(n.slice(n.lastIndexOf("/") + 1)), data: files[n] });
          });
        });
      }).then(null, function () { return null; });
    });
    return chain.then(function () { return out; });
  }
  function fontNear(a, b) {
    var n = 0, m = Math.min(a.length, b.length);
    while (n < m && a.charCodeAt(n) === b.charCodeAt(n)) n++;
    return n >= 4 && n >= Math.min(m, 6);
  }
  function psName(nm) { return String(nm || "").replace(/^[A-Z]{6}\+/, ""); }
  function fontsFromFolders(names, lib) {
    var fams = F.families(lib || []), have = {};
    fams.forEach(function (f) { have[F.squash(f.name)] = 1; });
    var want = names.filter(function (nm) { var k = F.squash(nm); return k && !have[k]; });
    if (!want.length || !diskFs()) return Promise.resolve(false);
    // a fresh look: a font file put there a moment ago counts
    return diskLibrary(true).then(function () {
      var plain = libFonts.filter(function (f) { return !f.zip; });
      return zipFonts(libFonts.filter(function (f) { return f.zip; })).then(function (inZips) { return plain.concat(inZips); });
    }).then(function (files) {
      // LY-FONTDIR2 (Chris 2026-12-12, a zip named after the shop, a font
      // whose family is not its PDF name): every font file inside the
      // zips is checked (they are read already), a file on the disk only
      // when its name looks like the font; a file is the font when its
      // family or its PostScript name is the one the PDF names. A file
      // is read once (bufs) and checked for each name.
      var tried = {}, bufs = {}, reads = 0, added = {}, ps = {}, chain = Promise.resolve();
      var bytesOf = function (f) {
        if (!bufs[f.path]) bufs[f.path] = Promise.resolve(f.data ? new Blob([f.data]) : LY.diskFile(f.path)).then(function (blob) {
          return !blob || blob.size > F.MAX * 2 ? null : blob.arrayBuffer().then(F.unwoff);
        }).then(null, function () { return null; });
        return bufs[f.path];
      };
      want.forEach(function (nm) {
        // OTF-CFF (Chris 2026-12-12): a maker's prefix in the PDF's name ("NF-OneLittleFont")
        // also matches the font without it ("OneLittleFont")
        var bare = /^[A-Za-z]{1,3}[-_]./.test(psName(nm)) ? psName(nm).replace(/^[A-Za-z]{1,3}[-_]/, "") : "";
        var key = fontKey(nm), k = F.squash(nm), key2 = bare ? fontKey(bare) : "", k2 = bare ? F.squash(bare) : "", near = 0;
        files.forEach(function (f) {
          if (!f.data) {
            if (!(fontNear(key, f.key) || (key2 && fontNear(key2, f.key))) || near >= FD_PER_NAME) return;
            near++;
            if (!bufs[f.path]) { if (reads >= FD_READS) return; reads++; }
          }
          if (tried[f.path + "|" + nm]) return;
          tried[f.path + "|" + nm] = 1;
          chain = chain.then(function () { return bytesOf(f); }).then(function (buf) {
            if (!buf) return null;
            if (/\.(ttc|otc)$/i.test(f.path)) buf = F.ttcFace(buf, psName(nm)) || F.ttcFace(buf, "");
            if (!buf) return null;
            var c = F.check(buf), fam = c.info && c.info.family;
            if (!fam) return null;
            var pk = c.info.ps ? fontKey(c.info.ps) : "", byPs = !!pk && (pk === key || (!!key2 && pk === key2));
            if (F.squash(fam) !== k && !(k2 && F.squash(fam) === k2) && !byPs) return null;
            if (!c.ok && c.err !== "outlines") return null;
            if (F.squash(fam) !== k) fontAlias[nm] = fam;
            // OTF-CFF: importFile turns PostScript outlines into TrueType ones (fonts.js 1.9.0)
            return F.importFile(new Blob([buf], { type: "font/ttf" })).then(function (r) {
              if (r && !r.err) added[r.family] = 1;
              else if (c.err === "outlines") ps[fam] = 1;
            });
          }).then(null, function () { return null; });
        });
      });
      return chain.then(function () {
        Object.keys(added).forEach(function (a) { delete ps[a]; });
        fontDirNote = { added: Object.keys(added), ps: Object.keys(ps) };
        return fontDirNote.added.length > 0;
      });
    }, function () { return false; });
  }
  function matchFonts(names) {
    return F.library().then(function (lib0) {
      return fontsFromFolders(names.slice(0, 60), lib0).then(function (more) { return more ? F.library() : lib0; }, function () { return lib0; });
    }).then(function (lib) {
      var out = {}, chain = Promise.resolve();
      names.slice(0, 60).forEach(function (nm) {
        chain = chain.then(function () { return F.match(fontAlias[nm] || nm, lib, { offline: navigator.onLine === false }); }).then(function (e) { if (e) out[nm] = e; });
      });
      return chain.then(function () {
        var list = Object.keys(out).map(function (k) { return out[k]; });
        var keys = F.register({ setup: { ext: { fonts: list } }, pstyles: list.map(function (e) { return { ext: { fam: e.id } }; }), cstyles: [] });
        return T.load(keys).then(null, function () {}).then(function () {
          Object.keys(out).forEach(function (k) { if (!T.isLoaded(out[k].id + "-r")) delete out[k]; });
          return out;
        });
      });
    });
  }
  // Styles that name their font (ext.srcFont, from another program's
  // file) get that family when it is found; nothing changes otherwise.
  function useSrcFonts(doc) {
    var styles = doc.pstyles.concat(doc.cstyles), names = {};
    styles.forEach(function (s) { if (s.ext && typeof s.ext.srcFont === "string") names[s.ext.srcFont] = 1; });
    if (!Object.keys(names).length) return Promise.resolve();
    return matchFonts(Object.keys(names)).then(function (found) {
      var list = F.docFonts(doc);
      styles.forEach(function (s) {
        var e = s.ext && found[s.ext.srcFont];
        if (!e) return;
        s.ext.fam = e.id; s.font = e.fb;
        list = F.withEntry(list, e);
      });
      if (list.length) { doc.setup.ext = doc.setup.ext || {}; doc.setup.ext.fonts = list; }
    }, function () {});
  }
  function reportDlg(rep, chat) {
    var c = rep.check || { lines: 0, inPlace: 0 };
    var pct = c.lines ? Math.floor(c.inPlace / c.lines * 1000) / 10 : 100;
    var fmt = function (v) { return LY.BASE === "el" ? String(v).replace(".", ",") : String(v); };
    LY.openDialog(t("rb.title"), function (body, close) {
      // LY-RBQ: the next rebuild in line may replace this report
      if (body.parentNode && body.parentNode.classList) body.parentNode.classList.add("rb-rep");
      var p = function (txt, cls) { body.appendChild(el("p", cls || "", txt)); };
      p(t("rb.lines", { n: c.inPlace, t: c.lines, p: fmt(pct) }));
      p(t("rb.pics", { n: rep.pictures, o: rep.originals }));
      if (rep.gray) p(t("rb.gray", { n: rep.gray }), "hint");
      // pages whose text came as shapes: read it (OCR, LY-PORT-O)
      var drawn = (rep.drawn || []).slice(0, 40);
      if (drawn.length) {
        p(t("rb.drawn"), "hint");
        var dl = el("div", "rb-ocr");
        drawn.forEach(function (d) {
          var b = el("button", "btn small", t("rb.ocrPage", { n: d.page }));
          b.type = "button";
          b.addEventListener("click", function () { close(); ED.gotoItem && ED.gotoItem(d.id); ocrPicture(d.id); });
          dl.appendChild(b);
        });
        body.appendChild(dl);
      }
      p(t("rb.styles", { n: rep.styles }));
      if (rep.threads) p(t("rb.threads", { n: rep.threads.stories, f: rep.threads.frames }), "hint");
      if (rep.af && rep.af.failed) p(t("rb.afBad"), "hint");
      else if (rep.af) {
        p(t("rb.af", { n: rep.af.pictures }), "hint");
        if (rep.af.styles.length) p(t("rb.afStyles", { s: rep.af.styles.join(", ") }), "hint");
        if (rep.af.fonts.length) p(t("rb.afFonts", { f: rep.af.fonts.join(", ") }), "hint");
      }
      var fonts = (rep.fonts || []).filter(function (f) { return f.font && !f.as && !/^noto/i.test(f.font); }).map(function (f) { return f.font; });
      var same = {};
      var twin = {};
      (rep.fonts || []).forEach(function (f) { if (f.as && f.like) twin[f.like.replace(/^[A-Z]{6}\+/, "").split(/[-,]/)[0] + " → " + f.as] = 1; else if (f.as) same[f.as] = 1; });
      if (Object.keys(same).length) p(t("rb.fontsSame", { f: Object.keys(same).join(", ") }), "hint");
      if (Object.keys(twin).length) p(t("rb.fontsTwin", { f: Object.keys(twin).join(", ") }), "hint");
      if (rep.fontDir && rep.fontDir.added.length) p(t("rb.fontDir", { f: rep.fontDir.added.join(", ") }), "hint");
      if (rep.fontDir && rep.fontDir.ps.length) p(t("rb.fontPs", { f: rep.fontDir.ps.join(", ") }), "hint");
      if (fonts.length) p(t("rb.fonts", { f: fonts.join(", ") }), "hint");
      if (rep.numberStart !== null && rep.numberStart !== 1) p(t("rb.numbers", { n: rep.numberStart }), "hint");
      if (rep.cut) p(t("pdf.cut", { n: rep.pages, t: rep.total }), "hint");
      var off = (rep.framesOff || []).slice(0, 200);
      if (off.length) {
        p(t("rb.off"), "hint");
        var ul = el("ul", "pf-list"), order = M.pagesInOrder(LY.doc);
        off.forEach(function (x) {
          var pg = order[x.page - 1], li = el("li"), b = el("button", "pf-item warn");
          if (!pg) return;
          b.type = "button";
          b.appendChild(el("span", "pf-dot"));
          b.appendChild(el("span", "", t("pf.page", { n: x.page }) + " · " + t("rb.offLine", { n: Math.max(x.moved, Math.abs(x.got - x.want)) })));
          b.addEventListener("click", function () { close(); ED.gotoItem(x.id); });
          li.appendChild(b);
          ul.appendChild(li);
        });
        body.appendChild(ul);
      }
      var act = el("div", "dlg-actions"), ok = el("button", "btn primary", t("btn.close"));
      ok.type = "button";
      ok.addEventListener("click", close);
      act.appendChild(el("span", "spacer"));
      if (chat) {
        var bk = el("button", "btn", t("rb.back"));
        bk.type = "button";
        bk.addEventListener("click", function () {
          close();
          try { window.parent.__orosOpenAt("assistant", { chat: chat }); } catch (e) {}
        });
        act.appendChild(bk);
      }
      act.appendChild(ok);
      body.appendChild(act);
    }, true);
  }
  // ---------- Text from a picture (OCR, LY-PORT-O) ----------
  // A cover from InDesign often has its text as shapes, so the rebuild
  // brings it as a picture. OCR (ocrkit.js, Tesseract, on the device)
  // reads the picture as shown in its frame; the words come back as
  // text frames over it, one per paragraph, one line per paragraph of
  // the story, hidden by default so the page looks as it did
  // (Properties › Show hidden objects brings them out).
  function ocrFrames(words, box) { return window.LY_REBUILD.ocrFrames(words, box); }
  var ocrBusy = false;
  function ocrPicture(id) {
    var doc = LY.doc, it = doc && M.find(doc.items, id);
    if (!it || it.t !== "img" || !it.a || ocrBusy) return;
    var crop = P.imageCrop(it);
    if (!crop) return;
    script("../ocrkit.js", "OrosOcr").then(function (K) {
      if (K.allowed()) return go(K);
      // the engine is downloaded once (Greek + English), with the person's yes
      LY.openDialog(t("ocr.title"), function (body, close) {
        body.appendChild(el("p", "", t("ocr.ask")));
        var act = el("div", "dlg-actions"), no = el("button", "btn", t("btn.cancel")), yes = el("button", "btn primary", t("ocr.yes"));
        no.type = yes.type = "button";
        no.addEventListener("click", close);
        yes.addEventListener("click", function () { K.allow(); close(); go(K); });
        act.appendChild(el("span", "spacer")); act.appendChild(no); act.appendChild(yes);
        body.appendChild(act);
      });
    }, function () { LY.toast(t("ocr.fail")); });
    function go(K) {
      ocrBusy = true;
      LY.toast(t("ocr.working"));
      A.load(it.a).then(function (img) {
        if (!img) throw new Error("img");
        var k = (img.naturalWidth || img.width) / (it.iw || 1);
        var src = { x: crop.src.x * k, y: crop.src.y * k, w: crop.src.w * k, h: crop.src.h * k };
        var sc = Math.min(1, 3000 / Math.max(src.w, src.h));
        var cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round(src.w * sc)); cv.height = Math.max(1, Math.round(src.h * sc));
        var cx = cv.getContext("2d");
        cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
        mirror(cx, crop, cv.width, cv.height);
        cx.drawImage(img, src.x, src.y, src.w, src.h, 0, 0, cv.width, cv.height);
        return K.read(cv, {});
      }).then(function (r) {
        ocrBusy = false;
        var box = { x: it.x + crop.rect.x, y: it.y + crop.rect.y, w: crop.rect.w, h: crop.rect.h };
        var frames = ocrFrames(r.words || [], box);
        if (!frames.length) { LY.toast(t("ocr.none")); return; }
        ocrDlg(it, frames, String(r.text || ""));
      }, function (e) {
        ocrBusy = false;
        LY.toast(t(e && e.code === "offline" ? "ocr.offline" : "ocr.fail"));
      });
    }
  }
  function ocrDlg(it, frames, text) {
    LY.openDialog(t("ocr.title"), function (body, close) {
      var n = frames.reduce(function (a, f) { return a + f.lines.length; }, 0);
      body.appendChild(el("p", "", t("ocr.found", { n: n, f: frames.length })));
      var pre = el("pre", "ocr-text");
      pre.textContent = text.slice(0, 20000);
      pre.style.whiteSpace = "pre-wrap"; pre.style.maxHeight = "40vh"; pre.style.overflow = "auto";
      body.appendChild(pre);
      var hide = true;
      var lab = el("label", "chk"), cb = el("input");
      cb.type = "checkbox"; cb.checked = true;
      cb.addEventListener("change", function () { hide = cb.checked; });
      lab.appendChild(cb); lab.appendChild(el("span", "", t("ocr.hidden")));
      body.appendChild(lab);
      body.appendChild(el("p", "hint", t("ocr.hint")));
      var act = el("div", "dlg-actions"), cp = el("button", "btn", t("ocr.copy")), put = el("button", "btn primary", t("ocr.place"));
      cp.type = put.type = "button";
      cp.addEventListener("click", function () {
        try { navigator.clipboard.writeText(text).then(function () { LY.toast(t("ocr.copied")); }, function () { LY.toast(t("ocr.noClip")); }); } catch (e) { LY.toast(t("ocr.noClip")); }
      });
      put.addEventListener("click", function () { close(); placeOcr(it, frames, hide); });
      act.appendChild(el("span", "spacer")); act.appendChild(cp); act.appendChild(put);
      body.appendChild(act);
    });
  }
  function placeOcr(it, frames, hide) {
    var ids = [];
    LY.op(function (doc, now) {
      var src = M.find(doc.items, it.id);
      if (!src) return false;
      var sizes = {};
      frames.forEach(function (f, k) {
        var key = f.size + "/" + f.lead, ps = sizes[key];
        if (!ps) {
          ps = sizes[key] = M.newId("ps");
          doc.pstyles.push({ id: ps, m: now, name: t("ocr.style") + " " + f.size + "/" + f.lead, base: "ps-base", size: f.size, lead: f.lead, align: "left", fi: 0, sb: 0, sa: 0 });
        }
        var sid = M.newId("st");
        doc.stories.push({ id: sid, m: now, paras: f.lines.map(function (ln) { return { ps: ps, runs: [{ t: ln }] }; }) });
        var nid = M.newId("it");
        doc.items.push({ id: nid, m: now, t: "text", pg: src.pg, x: Math.round(f.x * 100) / 100, y: Math.round(f.y * 100) / 100, w: Math.round(f.w * 100) / 100, h: Math.round(f.h * 100) / 100,
                         story: sid, z: (src.z || 0) + 1 + k, hide: hide ? 1 : 0 });
        ids.push(nid);
      });
    });
    if (!ids.length) return;
    if (!hide) ED.select(ids);
    LY.toast(t(hide ? "ocr.placedHidden" : "ocr.placed", { n: ids.length }));
  }

  // SVG pages (Affinity: File › Export › SVG, text not as curves)
  function importSvg(files) {
    var S = window.LY_SVGIN;
    if (!S || files.some(function (f) { return f.size > S.MAX_FILE; })) { LY.toast(t("svg.bad")); return; }
    LY.toast(t("svg.working"));
    files = files.slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name), undefined, { numeric: true }); });
    var parsed = [], chain = Promise.resolve();
    files.forEach(function (f) {
      chain = chain.then(function () { return f.text(); }).then(function (txt) {
        var p = null;
        try { p = S.parse(txt); } catch (e) { p = null; }
        if (p) parsed.push(p);
      });
    });
    return chain.then(function () {
      var res = null;
      try { res = parsed.length ? S.convert(parsed, { now: LY.now(), name: baseName(files[0], /\.svg$/i) }) : null; } catch (e) { res = null; }
      if (!res) { LY.toast(t("svg.bad")); return; }
      return addForeign(res, function (im) { return Promise.resolve(S.imageBlob(im)); }, t("svg.done", { p: res.stats.pages, n: res.stats.items }), "svg.skipped");
    }).then(null, function () { LY.toast(t("svg.bad")); });
  }
  // res: { doc, images, linked, links?, stats }; blobOf(image) →
  // Promise of a Blob or null; pics: Files for res.links, by name.
  // → Promise of { placed: linked pictures found, missing }
  function addForeign(res, blobOf, done, skipKey, pics) {
    var doc = res.doc, failed = 0, found = 0, chain = Promise.resolve();
    function put(itemId, blob) {
      return A.importFile(blob).then(function (r) {
        var it = M.find(doc.items, itemId);
        if (!it) return;
        it.a = r.id; it.iw = r.w; it.ih = r.h;
        placeAs(it, r.ow, r.oh);
      });
    }
    res.images.forEach(function (im) {
      chain = chain.then(function () { return blobOf(im); }).then(function (blob) {
        if (!blob) { failed++; return; }
        blob.name = im.name;
        return put(im.item, blob);
      }).then(null, function () { failed++; });
    });
    var byName = picsByName(pics);
    (res.links || []).forEach(function (ln) {
      var f = byName[nameKey(ln.name)];
      if (!f) return;
      chain = chain.then(function () { return put(ln.item, f); }).then(function () { found++; }, function () {});
    });
    return chain.then(function () {
      if (res.keep) return { doc: M.normDoc(doc), placed: found, missing: res.linked - found + failed };   // a page to place (W4b)
      LY.addDoc(M.normDoc(doc));
      var parts = [done], left = res.linked - found + failed;
      if (left) parts.push(t("sla.linked", { n: left }));
      if (res.stats.tables) parts.push(t("idml.tables", { n: res.stats.tables }));
      if (res.stats.notes) parts.push(t("idml.notes", { n: res.stats.notes }));
      if (res.stats.skipped) parts.push(t(skipKey || "sla.skipped", { n: res.stats.skipped }));
      if (left && res.links) LY.toast(parts.join(" "), t("sla.find"), relinkPick);
      else LY.toast(parts.join(" "));
      return { placed: found, missing: left };
    });
  }
  var nameKey = function (n) { return window.LY_SLA.nameKey(n); }, placeAs = function (it, ow, oh) { window.LY_SLA.placePicture(it, ow, oh); };
  function picsByName(pics) {
    var out = {};
    (pics || []).forEach(function (f) { var k = nameKey(f.name); if (k && !out[k]) out[k] = f; });
    return out;
  }
  // Later: pick the missing pictures; frames of the open document that
  // name them get them, placed as they were.
  function relinkPick() {
    return pickFiles("image/*").then(function (files) {
      if (files.length) return relink(files);
    }).then(null, function () { LY.toast(t("img.fail")); });
  }
  function relink(files) {
    var doc = LY.doc, byName = picsByName(files), want = {}, chain = Promise.resolve(), got = {};
    if (!doc) return Promise.resolve(0);
    // empty frames, and frames whose Scribus picture was stored smaller
    // than its original before 7.96.01 (LY_SLA.shrunk): placed again
    var fill = function (it) { return it.t === "img" && it.nm && (!it.a || !!(window.LY_SLA && window.LY_SLA.shrunk(it, A.OLD_SIDE))); };
    doc.items.forEach(function (it) { if (fill(it) && byName[nameKey(it.nm)]) want[nameKey(it.nm)] = byName[nameKey(it.nm)]; });
    Object.keys(want).forEach(function (k) {
      chain = chain.then(function () { return A.importFile(want[k]); }).then(function (r) { got[k] = r; }, function () {});
    });
    return chain.then(function () {
      var n = 0;
      LY.op(function (d) {
        d.items.forEach(function (it) {
          var r = fill(it) ? got[nameKey(it.nm)] : null;
          if (!r) return;
          it.a = r.id; it.iw = r.w; it.ih = r.h;
          placeAs(it, r.ow, r.oh);
          n++;
        });
        return n > 0;
      });
      var left = LY.doc.items.filter(function (it) { return it.t === "img" && !it.a && it.nm; }).length;
      LY.toast(t("sla.relinked", { n: n }) + (left ? " " + t("sla.linked", { n: left }) : ""));
      return n;
    });
  }

  function placeImage(itemId) {
    pickFile("image/*").then(function (f) {
      if (!f) return;
      return A.importFile(f).then(function (res) {
        LY.op(function (doc, now) {
          var it = M.find(doc.items, itemId);
          if (!it || it.t !== "img") return false;
          it.a = res.id; it.nm = res.name; it.iw = res.w; it.ih = res.h;
          it.ix = 0; it.iy = 0; it.isc = 1; LY.R.uniform(it);
          if (it.fit === "custom") it.fit = "fill";
          M.touch(it, now);
        });
        LY.toast(t("img.placed"));
      }, function (e) {
        LY.toast(e && e.message === "nofs" ? t("img.nofs") : t("img.fail"));
      });
    });
  }

  // A picture from another app ("Send to…" → the deep link
  // { placeImage }): a new image frame on the current page, as large as
  // the margins allow with the picture's proportions, centred, one Undo
  // step. No document open → a new one with the New document defaults,
  // named after the picture.
  var IMG_MAX = 50 * 1024 * 1024;
  function placeFromBlob(blob, name) {
    name = String(name || "").slice(0, 120);
    if (!blob || !blob.size || blob.size > IMG_MAX) { LY.toast(t("img.fail")); return Promise.resolve(false); }
    var file = new File([blob], name || "picture", { type: blob.type || "" });
    return A.importFile(file).then(function (res) {
      if (!LY.doc) {
        var s = LY.newDocSetup();
        s.name = name.replace(/\.[^.]+$/, "").trim() || t("doc.untitled");
        LY.createDoc(s);
        if (!LY.doc) return false;
      }
      LY.flushStory && LY.flushStory();
      var P0 = ED.curP(), made = null;
      if (!P0) { LY.toast(t("img.fail")); return false; }
      LY.op(function (doc, now) {
        var mb = ED.marginBox(doc, P0.side, P0.page);
        var k = Math.min(mb.w / res.w, mb.h / res.h), w = res.w * k, h = res.h * k;
        made = ED.addItem(doc, { t: "img", pg: P0.id, side: P0.master ? P0.side : "",
                                 x: mb.x + (mb.w - w) / 2, y: mb.y + (mb.h - h) / 2, w: w, h: h }, now);
        if (!made) return false;
        made.a = res.id; made.nm = res.name; made.iw = res.w; made.ih = res.h;
      });
      if (!made) return false;
      ED.select([made.id]);
      LY.toast(t("img.sent"));
      return true;
    }, function (e) {
      LY.toast(e && e.message === "nofs" ? t("img.nofs") : t("img.fail"));
      return false;
    });
  }

  // ---------- AUT-5: equations ----------
  // The mathkit window (LaTeX or buttons, a preview, a colour); the
  // equation becomes a transparent PNG picture on the orOS disk (about
  // 1000 ppi at 14 pt) in an image frame that keeps the LaTeX (mx, mxd,
  // mxc in designkit/model.js), so a double-click opens it again and
  // changes the picture in place. New frames: 14 pt text size, centred
  // in the current page's margins.
  var EQ_PT = 14;
  function mathWord(k) { return window.OrosMath ? window.OrosMath.t(k) : ""; }
  function placeEquation(itemId) {
    var MK = window.OrosMath;
    if (!MK || !LY.doc) return;
    var old = itemId ? M.find(LY.doc.items, itemId) : null;
    if (itemId && (!old || old.t !== "img")) return;
    MK.palette({
      tex: old && old.mx || "", display: old ? old.mxd !== 0 : true, color: old && old.mxc || "#000000",
      onInsert: function (str, o) {
        MK.picture(o.tex, { display: o.display, color: o.color, px: 4 }).then(function (pic) {
          if (!pic) throw new Error("math");
          return new Promise(function (res) { pic.canvas.toBlob(res, "image/png"); }).then(function (blob) {
            if (!blob) throw new Error("math");
            return A.importFile(new File([blob], "equation.png", { type: "image/png" })).then(function (res) { return { res: res, pic: pic }; });
          });
        }).then(function (r) {
          var res = r.res, k = EQ_PT / 48, w = r.pic.w * k, h = r.pic.h * k;
          function mark(it) {
            it.a = res.id; it.nm = "equation"; it.iw = res.w; it.ih = res.h;
            it.ix = 0; it.iy = 0; it.isc = 1; it.fit = "fit";
            it.mx = o.tex; it.mxc = o.color;
            if (o.display) delete it.mxd; else it.mxd = 0;
          }
          if (old) {
            LY.op(function (doc, now) {
              var it = M.find(doc.items, itemId);
              if (!it || it.t !== "img") return false;
              // keep the size the person gave it: the old frame's width over the old equation's 14 pt width
              var cx = it.x + it.w / 2, cy = it.y + it.h / 2, was = (it.iw || 0) / 4 * k, sc = was > 0 ? it.w / was : 1;
              if (!(sc > 0 && isFinite(sc))) sc = 1;
              mark(it);
              it.w = w * sc; it.h = h * sc; it.x = cx - it.w / 2; it.y = cy - it.h / 2;
              LY.R.uniform(it);
              M.touch(it, now);
            });
            return;
          }
          LY.flushStory && LY.flushStory();
          var P0 = ED.curP(), made = null;
          if (!P0) return;
          LY.op(function (doc, now) {
            var mb = ED.marginBox(doc, P0.side, P0.page);
            if (w > mb.w) { h = h * mb.w / w; w = mb.w; }
            made = ED.addItem(doc, { t: "img", pg: P0.id, side: P0.master ? P0.side : "",
                                     x: mb.x + (mb.w - w) / 2, y: mb.y + (mb.h - h) / 2, w: w, h: h }, now);
            if (!made) return false;
            mark(made);
          });
          if (made) ED.select([made.id]);
        }).then(null, function (e) {
          LY.toast(e && e.message === "nofs" ? t("img.nofs") : t("img.fail"));
        });
      }
    });
  }

  // ---------- Text ----------
  // Plain text: one paragraph per line (blank lines dropped). A Word,
  // OpenDocument, RTF, HTML or Markdown file: read by Writer's own
  // reader (writer/io.js) and given paragraph styles through the
  // document's mapping (layout/wordin.js, LY-WD), chosen in a dialog.
  // Either goes into the selected text frame's story (appended), or a
  // new frame filling the current page's margins.
  var TEXT_ACCEPT = ".txt,.md,.markdown,.docx,.odt,.rtf,.html,.htm,text/plain";
  var DOC_MAX = 64 * 1024 * 1024;
  function script(src, name) {
    if (window[name]) return Promise.resolve(window[name]);
    return new Promise(function (res, rej) {
      var s = document.createElement("script");
      s.src = src;
      s.onload = function () { if (window[name]) res(window[name]); else rej(new Error(name)); };
      s.onerror = function () { rej(new Error(name)); };
      document.head.appendChild(s);
    });
  }
  function importText() {
    if (!LY.doc) return;
    pickFile(TEXT_ACCEPT).then(function (f) {
      if (!f) return;
      var ext = (/\.([a-z]+)$/i.exec(f.name || "") || ["", "txt"])[1].toLowerCase();
      if (ext !== "txt") return importDoc(f, ext);
      if (f.size > TXT_MAX) { LY.toast(t("txt.fail")); return; }
      return f.text().then(function (txt) {
        var lines = String(txt).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\t/g, " ")
          .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").split("\n")
          .map(function (s) { return s.replace(/\s+$/, ""); }).filter(function (s) { return s.trim(); });
        if (!lines.length) { LY.toast(t("txt.fail")); return; }
        // the body style of the document's Word mapping (LY-WD), if any
        var wm = LY.doc.setup.ext && LY.doc.setup.ext.wmap, ps = wm && M.find(LY.doc.pstyles, wm.p) ? wm.p : "ps-body";
        var fx = houseFix(lines.map(function (s) { return { ps: ps, runs: [{ t: s }] }; }));
        placeParas(fx.paras, null);
        LY.toast(t("txt.done") + fx.note);
      });
    }).then(null, function () { LY.toast(t("txt.fail")); });
  }
  function importDoc(f, ext) {
    return readDoc(f, ext).then(function (r) {
      var W = window.LY_WORDIN, n = r && W.counts(r.list);
      if (!n || !Object.keys(n).length) { LY.toast(t("txt.fail")); return; }
      mapDlg(W, n, function (map) {
        var fx = houseFix(W.paras(r.list, map));
        placeParas(fx.paras, map);
        LY.toast(t("wd.done", { n: r.list.length }) + fx.note);
      });
    });
  }
  // A text or document file → Promise of { list (wordin paragraphs with
  // roles), pictures (how many the file has; not placed) } or null.
  // Plain text: one paragraph per line, blank lines kept as empty ones.
  // opts.pics: the pictures as entries of the list (LY-IN), and the
  // footnotes' marks as runs with notes: [{ id, text }] (LY-NT)
  function readDoc(f, ext, opts) {
    var po = opts && opts.pics ? { pics: 1, notes: 1 } : null;
    ext = ext || (/\.([a-z]+)$/i.exec(f.name || "") || ["", "txt"])[1].toLowerCase();
    if (f.size > (ext === "txt" ? TXT_MAX : DOC_MAX)) return Promise.resolve(null);
    var zip = ext === "docx" || ext === "odt";
    return Promise.all([script("../writer/io.js", "WriterIO"), script("wordin.js", "LY_WORDIN"), zip ? f.arrayBuffer() : f.text()]).then(function (r) {
      var IO = r[0], W = r[1];
      if (ext === "txt") {
        var esc = function (x) { return x.replace(/&/g, "&amp;").replace(/</g, "&lt;"); };
        var html = String(r[2]).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n").map(function (x) { return "<p>" + esc(x) + "</p>"; }).join("");
        return { list: W.parse(html), pictures: 0 };
      }
      var md = ext === "md" || ext === "markdown", src = r[2];
      if (md && opts && opts.lines) src = verseMd(src);
      return Promise.resolve(zip ? IO.parseZipBuf(src, ext) : IO.parseTextOf(src, ext)).then(function (pl) {
        var html = String(pl && pl.html || "");
        var list = W.parse(html, po);
        if (md && opts && opts.lines) list.forEach(function (p) { if (p.runs.length === 1 && p.runs[0].t === VERSE_GAP) p.runs = []; });
        return { list: list, pictures: (html.match(/<img\b/gi) || []).length, notes: po && Array.isArray(pl.footnotes) ? pl.footnotes : [] };
      });
    });
  }
  // T8: verse in Markdown (opts.lines, a house style whose body is
  // verse): every line of a stanza is a paragraph of its own and an
  // empty line between stanzas stays an empty paragraph, as the
  // poetry starter sets them; headings, lists, quotes and the rest
  // read as Markdown says
  var VERSE_GAP = "\u2063";
  function verseMd(text) {
    var block = /^\s*(#{1,6}\s|>|[-*+]\s|\d+[.)]\s|\||```|(?:-{3,}|\*{3,}|_{3,})\s*$|\[\^\d+\]:)/;
    var lines = String(text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n"), out = [], prev = "";
    lines.forEach(function (L) {
      if (!L.trim()) { if (prev === "text") out.push(VERSE_GAP, ""); prev = "gap"; return; }
      if (block.test(L)) {
        if (out.length && out[out.length - 2] === VERSE_GAP) out.splice(out.length - 2, 2);
        out.push(L); prev = "block"; return;
      }
      if (prev === "block") out.push("");
      out.push(L.replace(/(?: {2,}|\\)$/, "").trim(), "");
      prev = "text";
    });
    return out.join("\n");
  }
  // a document made from a house style (LY-HS) fixes quotes, dashes,
  // ellipses and spaces as its rules say; words never change
  function houseFix(paras) {
    var H = window.LY_HOUSE, h = H && H.houseOf(LY.doc);
    if (!h) return { paras: paras, note: "" };
    var r = H.fixText(paras, h.rules), n = r.n.quotes + r.n.dash + r.n.ellipsis + r.n.spaces;
    return { paras: r.paras, note: n ? " · " + t("hs.fixed", { n: n }) : "" };
  }
  // one row per kind of paragraph the file has: its paragraph style
  function mapDlg(W, n, go) {
    var doc = LY.doc, map = W.mapOf(doc);
    var opts = doc.pstyles.map(function (s) { return [s.id, LY.label(s.name) || s.id]; });
    LY.openDialog(t("wd.title"), function (body, close) {
      body.appendChild(el("p", "hint", t("wd.hint")));
      W.ROLES.forEach(function (r) {
        if (!n[r]) return;
        body.appendChild(LY.ui.field(t("wd." + r) + " (" + n[r] + ")", LY.ui.select(opts, map[r], function (v) { map[r] = v; })));
      });
      var act = el("div", "dlg-actions");
      act.appendChild(el("span", "spacer"));
      act.appendChild(LY.ui.btn(t("btn.cancel"), close));
      act.appendChild(LY.ui.btn(t("wd.go"), function () { close(); go(map); }, "primary"));
      body.appendChild(act);
    });
  }
  // paragraphs into the selected text frame or a new one; map: the
  // mapping to keep with the document (setup.ext.wmap), or null
  function placeParas(paras, map) {
    LY.flushStory && LY.flushStory();
    var sel = ED.selItems().filter(function (it) { return it.t === "text"; });
    var target = sel.length === 1 ? sel[0] : null, made = null;
    LY.op(function (doc, now) {
      var x = doc.setup.ext || {};
      if (map && JSON.stringify(x.wmap) !== JSON.stringify(map)) {
        x.wmap = map;
        doc.setup.ext = x;
        doc.m = now;
      }
      if (target) {
        var st = M.story(doc, target.story);
        if (!st) return false;
        st.h = [st.m].concat(st.h || []);
        st.paras = T.hasText(st) ? st.paras.concat(paras) : paras;
        M.touch(st, now);
        return;
      }
      var P0 = ED.curP();
      if (!P0) return false;
      var mb = ED.marginBox(doc, P0.side, P0.page);
      var st2 = ED.newStory(doc, now, paras);
      made = ED.addItem(doc, { t: "text", pg: P0.id, side: P0.master ? P0.side : "", x: mb.x, y: mb.y, w: mb.w, h: mb.h, story: st2.id, cols: doc.setup.cols, gut: doc.setup.gut }, now);
      if (!made) return false;
    });
    if (made) ED.select([made.id]);
  }

  // ---------- Compare with a PDF, port a folder (LY-PORT-D, LY-PORT3) ----------
  // A document's pages beside a PDF's (rebuild.js compare): pictures
  // loaded first; opts.shift "auto" finds how many pages the PDF has
  // before ours (an e-book's cover), opts.keep false keeps only the
  // numbers. → Promise<{ pages, total, of, shift }>
  function compareDoc(doc, file, opts) {
    opts = opts || {};
    var RB = window.LY_REBUILD, R = LY.R;
    if (!RB || !doc || !file) return Promise.reject(new Error("compare"));
    var order = M.pagesInOrder(doc), chain = Promise.resolve(), L = null;
    doc.items.forEach(function (it) { if (it.t === "img" && it.a) chain = chain.then(function () { return LY.A.load(it.a); }).then(null, function () {}); });
    var ours = function (i, w, h) {
      var pg = order[i];
      if (!pg) return null;
      L = L || R.computeLayout(doc);
      var sz = M.pageSize ? M.pageSize(doc, pg) : doc.setup;
      var full = R.renderPage(doc, pg, L, w / sz.w, { getImage: LY.A.get, background: "#fff" });
      var c = document.createElement("canvas"); c.width = w; c.height = h;
      var x = c.getContext("2d", { willReadFrequently: true });
      x.fillStyle = "#fff"; x.fillRect(0, 0, w, h);
      x.drawImage(full, 0, 0, w, h);
      return c;
    };
    var buf = null;
    return chain.then(function () { return file.arrayBuffer(); }).then(function (b) {
      buf = b;
      if (opts.shift !== "auto") return { shift: +opts.shift || 0 };
      return RB.shiftOf(buf.slice(0), ours, order.length, { range: 6 });
    }).then(function (sh) {
      return RB.compare(buf, ours, order.length, { dpi: opts.dpi || 50, shift: sh.shift, keep: opts.keep !== false, cancelled: opts.cancelled });
    });
  }

  // Home › Open › Port a folder of books: every Scribus or InDesign file
  // in a folder of past work opens as a new document with the pictures
  // of its own folder (its print PDF, when there is one, also gives the
  // Scribus text its line breaks), is compared with its PDF and goes
  // into one report, which can be saved as CSV. Nothing in the folder
  // changes.
  var portBusy = false;
  function portFolder() {
    if (portBusy || !window.LY_PORT) return;
    window.OrosBundle.pickFolder().then(function (files) {
      if (!files) return;
      var plan = window.LY_PORT.plan(files);
      if (!plan.books.length) { LY.toast(t("port.none")); return; }
      portPlanDlg(plan);
    }).then(null, function () { LY.toast(t("imp.bad")); });
  }
  function portPlanDlg(plan) {
    var withPdf = plan.books.filter(function (b) { return b.pdf; }).length;
    LY.openDialog(t("port.title"), function (body, close) {
      body.appendChild(el("p", "", t("port.found", { n: plan.books.length, p: withPdf })));
      if (plan.more) body.appendChild(el("p", "hint warn", t("port.more", { n: plan.more })));
      body.appendChild(el("p", "hint", t("port.hint")));
      var ul = el("ul", "links-list");
      plan.books.forEach(function (b) {
        var li = el("li", "links-row");
        li.appendChild(el("span", "links-name", b.name));
        li.appendChild(el("span", "links-meta", b.path + " · " + t("port.pics", { n: b.pics.length }) + " · " + (b.pdf ? "PDF: " + b.pdfPath.split("/").pop() : t("port.noPdf"))));
        ul.appendChild(li);
      });
      body.appendChild(ul);
      var cmpBox = el("input"); cmpBox.type = "checkbox"; cmpBox.checked = withPdf > 0; cmpBox.disabled = !withPdf; cmpBox.id = "port-cmp";
      var lab = el("label", "chk"); lab.appendChild(cmpBox); lab.appendChild(document.createTextNode(" " + t("port.cmp")));
      body.appendChild(lab);
      var act = el("div", "dlg-actions");
      var c = el("button", "btn", t("btn.cancel")); c.type = "button"; c.addEventListener("click", close);
      var go = el("button", "btn primary", t("port.go")); go.type = "button";
      go.addEventListener("click", function () { var cmp = cmpBox.checked; close(); portRun(plan, cmp); });
      act.appendChild(c); act.appendChild(el("span", "spacer")); act.appendChild(go);
      body.appendChild(act);
    }, true);
  }
  function portRun(plan, cmp) {
    portBusy = true;
    var rows = [], stop = false, status = null, k = 0, n = plan.books.length;
    LY.openDialog(t("port.title"), function (body) {
      status = el("p", "", t("port.working", { i: 1, n: n, f: plan.books[0].name }));
      status.setAttribute("aria-live", "polite");
      body.appendChild(status);
      var act = el("div", "dlg-actions");
      var s = el("button", "btn", t("port.stop")); s.type = "button";
      s.addEventListener("click", function () { stop = true; s.disabled = true; });
      act.appendChild(el("span", "spacer")); act.appendChild(s);
      body.appendChild(act);
    });
    var chain = Promise.resolve();
    plan.books.forEach(function (b) {
      chain = chain.then(function () {
        if (stop) return;
        k++;
        if (status) status.textContent = t("port.working", { i: k, n: n, f: b.name });
        var before = {};
        LY.data().docs.forEach(function (d) { before[d.id] = 1; });
        var row = { book: b, rep: null, doc: null, cmp: null };
        rows.push(row);
        var imp = b.kind === "idml" ? importIdml(b.file, b.pics, { name: b.name }) : importSla(b.file, b.pics, b.pdf, { name: b.name });
        return Promise.resolve(imp).then(function (rep) {
          row.rep = rep;
          row.doc = LY.data().docs.filter(function (d) { return !d.del && !before[d.id]; })[0] || null;
          if (!row.doc || !cmp || !b.pdf || stop) return;
          if (status) status.textContent = t("port.comparing", { f: b.name });
          return compareDoc(row.doc, b.pdf, { shift: "auto", keep: false, dpi: 36, cancelled: function () { return stop; } }).then(function (res) {
            row.cmp = res;
          }, function () { row.cmpFail = 1; });
        }, function () { row.rep = null; });
      });
    });
    chain.then(function () {
      portBusy = false;
      portReport(rows, n, stop);
    });
  }
  function portRows(rows) {
    var P = window.LY_PORT, head = t("port.csvHead").split("|"), out = [head];
    rows.forEach(function (r) {
      var sc = r.cmp ? P.scoreOf(r.cmp.pages) : null;
      out.push([r.book.name, r.book.path, r.rep ? r.rep.pages : "", r.rep ? r.rep.items : "", r.rep ? r.rep.missing : "", r.book.pdfPath,
        r.cmp ? r.cmp.shift : "", sc ? sc.mean : "", sc ? sc.over : "", sc && sc.worst !== null ? sc.worst : "", sc && sc.worstPct !== null ? sc.worstPct : "",
        !r.doc ? t("port.fail") : r.cmpFail ? t("cmp.fail") : ""]);
    });
    return out;
  }
  function portReport(rows, n, stopped) {
    var P = window.LY_PORT, done = rows.filter(function (r) { return r.doc; }), cmpd = rows.filter(function (r) { return r.cmp && r.cmp.pages.length; });
    var fmt = function (v) { return LY.BASE === "el" ? String(v).replace(".", ",") : String(v); };
    var all = [];
    cmpd.forEach(function (r) { all = all.concat(r.cmp.pages); });
    var avg = P.scoreOf(all).mean;
    LY.openDialog(t("port.title"), function (body, close) {
      body.appendChild(el("p", "", t("port.done", { n: done.length, c: cmpd.length })));
      if (stopped) body.appendChild(el("p", "hint warn", t("port.stopped", { n: rows.length, t: n })));
      if (avg !== null) body.appendChild(el("p", "hint", t("port.avg", { p: fmt(avg) })));
      var ul = el("ul", "links-list");
      rows.forEach(function (r) {
        var sc = r.cmp ? P.scoreOf(r.cmp.pages) : null;
        var li = el("li", "links-row" + (!r.doc || (sc && sc.mean > 2) ? " warn" : ""));
        li.appendChild(el("span", "links-name", r.book.name));
        var meta = !r.doc ? t("port.fail") : t("port.row", { p: r.rep ? r.rep.pages : r.doc.pages.length, m: r.rep && r.rep.missing ? r.rep.missing : 0 });
        if (sc && sc.mean !== null) meta += " · " + t("port.diff", { p: fmt(sc.mean), o: sc.over });
        else if (r.book.pdf && r.doc) meta += " · " + (r.cmpFail ? t("cmp.fail") : t("port.noCmp"));
        if (r.cmp && r.cmp.shift > 0) meta += " · " + t("port.shift", { n: r.cmp.shift });
        li.appendChild(el("span", "links-meta", meta));
        if (r.doc) {
          var acts = el("span", "links-acts"), o = el("button", "btn small", t("port.open")); o.type = "button";
          o.addEventListener("click", function () { close(); LY.openDoc(r.doc.id); });
          acts.appendChild(o); li.appendChild(acts);
        }
        ul.appendChild(li);
      });
      body.appendChild(ul);
      var act = el("div", "dlg-actions");
      var sv = el("button", "btn", t("port.csv")); sv.type = "button";
      sv.addEventListener("click", function () {
        saveBlob(new Blob([P.csv(portRows(rows))], { type: "text/csv" }), t("port.csvName") + ".csv", "text/csv", "CSV", ".csv");
      });
      act.appendChild(sv); act.appendChild(el("span", "spacer"));
      var c = el("button", "btn primary", t("btn.close")); c.type = "button"; c.addEventListener("click", close);
      act.appendChild(c);
      body.appendChild(act);
    }, true);
  }

  LY.io = {
    picOut: picOut, fitSize: fitSize, mirror: mirror, relinkPick: relinkPick, ocrPicture: ocrPicture, exportPdf: exportPdf, canSendPdf: canSendPdf, exportProfile: exportProfile, exportEpub: exportEpub, epubOf: epubOf, script: script, saveEpub: saveEpub, previewEpub: previewEpub, checkEpubFile: checkEpubFile, pdfBlob: pdfBlob, pdfDoc: pdfDoc, tagBytes: tagBytes, freePdfPath: freePdfPath, diskFs: diskFs, saveOut: saveOut, PDF_DIR: PDF_DIR, saveBlob: saveBlob, fileName: fileName, exportImage: exportImage, svgOf: svgOf, svgSelection: svgSelection, exportPackage: exportPackage, bundleBytes: bundleBytes, assetIds: assetIds, fontFiles: fontFiles, importPackage: importPackage, houseFromFile: houseFromFile, importFolder: importFolder, portFolder: portFolder, compareDoc: compareDoc, openFile: openFile, importMany: importMany, importDisk: importDisk, packagesIn: packagesIn, diskLibrary: diskLibrary, openFromDisk: openFromDisk, libDocOf: libDocOf, libFor: libFor, libSave: libSave,
    placeImage: placeImage, placeEquation: placeEquation, mathWord: mathWord, importText: importText, readDoc: readDoc, TEXT_ACCEPT: TEXT_ACCEPT, openSla: importSla, isPicture: isPicture, placeFromBlob: placeFromBlob, rebuildPdf: rebuildPdf, rebuild: rebuild,
    // for the data merge (mergeui.js)
    adjust: adjust, placePage: placePage, pageImage: pageImage, pageKind: pageKind, wrapProfile: wrapProfile, fillWrapProfiles: fillWrapProfiles, saveBlob: saveBlob, pickFile: pickFile, pickFiles: pickFiles, greyBlob: greyBlob, loadJsPDF: loadJsPDF, fileName: fileName
  };
})();
