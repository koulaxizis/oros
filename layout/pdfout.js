// ============================================================
// orOS Layout — pdfout.js: a print PDF for the Assistant and orOS Gate
// (export_pdf, LY-PRO W1), loaded on first use.
//   __orosOpenAt("layout", { pdfOut: { key, chat, doc, preset, pages,
//                                      bleed, marks, spreads, down } })
// preset pdfx4 | print | screen. The request is checked again here.
// The named document opens, its PDF is built by designkit/pdf.js (bleed
// per side, the marks asked for), pdfx4 goes through designkit/pdfx.js
// (OutputIntent Coated FOGRA39, sRGB for RGB, XMP, embedded fonts
// only), preflight runs, the file goes to a free name in
// /internal/Layout/PDF/ and only numbers, boxes and check codes go
// back under `key` (never the book's text). The last report per
// document stays on this device (oros-layout-pdfout) for read_in_app.
// ============================================================
(function () {
  "use strict";

  var LY = window.LY, M = LY.M, t = LY.t;
  var MM = 25.4 / 72, LAST_KEY = "oros-layout-pdfout", LAST_MAX = 30;
  // E6: pdfx1a (all CMYK, the document's printer profile) and package
  // (the ZIP of Export › Package: PDF/X-4, IDML, SLA, Links, Fonts, report)
  var PRESETS = { pdfx4: 1, print: 1, screen: 1, web: 1, pdfx1a: 1, "package": 1 }, MARKS = ["crop", "bleed", "reg", "bars", "info"];
  var ICC = { cmyk: "../vendor/icc/ISOcoated_v2_eci.icc", srgb: "../vendor/icc/sRGB_IEC61966-2-1.icc" };

  function clean(v, n) { return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : ""; }
  // the request, checked again (assistant/core.js normPdf made it)
  function norm(rq) {
    var preset = PRESETS[rq.preset] ? rq.preset : "pdfx4";
    var pages = typeof rq.pages === "string" ? rq.pages.replace(/\s+/g, "").toLowerCase().slice(0, 60) : "";
    if (pages && !/^(all|odd|even|\d{1,4}(-\d{1,4})?(,\d{1,4}(-\d{1,4})?)*)$/.test(pages)) return null;
    var mk = {}, any = false, src = rq.marks && typeof rq.marks === "object" ? rq.marks : {};
    MARKS.forEach(function (k) { if (src[k]) { mk[k] = true; any = true; } });
    return { doc: clean(rq.doc, 200), id: typeof rq.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(rq.id) ? rq.id : "", edition: clean(rq.edition, 60), preset: preset, pages: pages === "all" ? "" : pages, bleed: !!rq.bleed,
             marks: any ? mk : null, spreads: !!rq.spreads, down: rq.down !== 0,
             // LY-JPEG: the pictures' resolution and JPEG quality (0 = the kind's own)
             ppi: Math.round(Number(rq.ppi)) >= 72 && Math.round(Number(rq.ppi)) <= 600 ? Math.round(Number(rq.ppi)) : 0,
             jq: Math.round(Number(rq.jq)) >= 40 && Math.round(Number(rq.jq)) <= 100 ? Math.round(Number(rq.jq)) : 0,
             creep: Math.max(0, Math.min(5, Number(rq.creep) || 0)), tagged: !!rq.tagged, replace: rq.replace === 1 || rq.replace === true,
             // LY-WEB: the web PDF's target size in bytes (0 = none)
             max: rq.preset === "web" && Number(rq.max) >= 100000 && Number(rq.max) <= 524288000 ? Math.round(Number(rq.max)) : 0,
             out: (Array.isArray(rq.out) ? rq.out : typeof rq.out === "string" ? [rq.out] : []).filter(function (o) { return typeof o === "string" && o.trim() && o.length <= 1030; }).slice(0, 2) };
  }
  // the document by name: the same name first, else a part of it; the
  // newest one wins
  function docFor(want, id) {
    var live = LY.data().docs.filter(function (d) { return !d.del && !M.needsNewer(d); });
    if (id) return live.filter(function (d) { return d.id === id; })[0] || null;
    want = want.toLowerCase();
    if (!want) return LY.doc && live.indexOf(LY.doc) !== -1 ? LY.doc : null;
    var eq = live.filter(function (d) { return LY.docTitle(d).toLowerCase() === want; });
    var part = eq.length ? eq : live.filter(function (d) { return LY.docTitle(d).toLowerCase().indexOf(want) !== -1; });
    return part.sort(function (a, b) { return M.maxM(b) - M.maxM(a); })[0] || null;
  }
  // "1-4,9" / "odd" / "even" / "" → page ids (positions from 1)
  function pageIds(doc, spec) {
    var order = M.pagesInOrder(doc), on = {};
    if (!spec) return order.map(function (p) { return p.id; });
    if (spec === "odd" || spec === "even") return order.filter(function (p, i) { return (i % 2 === 0) === (spec === "odd"); }).map(function (p) { return p.id; });
    spec.split(",").forEach(function (part) {
      var m = /^(\d+)(?:-(\d+))?$/.exec(part);
      if (!m) return;
      var a = +m[1], b = m[2] ? +m[2] : a;
      if (b < a) { var x = a; a = b; b = x; }
      for (var i = a; i <= b && i <= order.length; i++) on[i] = 1;
    });
    return order.filter(function (p, i) { return on[i + 1]; }).map(function (p) { return p.id; });
  }

  var iccP = null;
  function profiles() {
    if (iccP) return iccP;
    function get(u) {
      return fetch(u).then(function (r) { if (!r.ok) throw new Error("icc"); return r.arrayBuffer(); }).then(function (ab) { return new Uint8Array(ab); });
    }
    iccP = Promise.all([get(ICC.cmyk), get(ICC.srgb)]).then(function (r) { return { icc: r[0], srgb: r[1] }; });
    iccP.then(null, function () { iccP = null; });
    return iccP;
  }
  // a designkit script once → its orosDK[name]
  function dk(name) {
    if (window.orosDK && window.orosDK[name]) return Promise.resolve(window.orosDK[name]);
    return new Promise(function (res, rej) {
      var s = document.createElement("script");
      s.src = "../designkit/" + name + ".js";
      s.onload = function () { if (window.orosDK && window.orosDK[name]) res(window.orosDK[name]); else rej(new Error(name)); };
      s.onerror = function () { rej(new Error(name)); };
      document.head.appendChild(s);
    });
  }
  // GL-L5-PDFX: jpegenc writes the CMYK photos of a print PDF as JPEG;
  // without it they stay lossless Flate (bigger, still right)
  function pdfxLib() {
    var lib = LY.io.script("../vendor/pdf-lib/pdf-lib.min.js", "PDFLib");
    return Promise.all([lib, dk("pdfx"), profiles(), dk("jpegenc").then(null, function () { return null; })]);
  }

  // The checks the person sees in Preflight, plus pictures that stop
  // at the trim and an empty ISBN (Publishing's print format) — pages
  // by position from 1; master items carry no page.
  // LY-PF2 (Chris 2026-12-07): an e-book or screen PDF hears only what
  // matters on a screen (text that does not fit, missing or empty
  // pictures and frames, missing glyphs, very small text): never the
  // bleed, 300 ppi or the printer's ink checks; its ISBN is its own.
  var SCREEN_CODES = { overset: 1, empty: 1, missing: 1, glyph: 1, small: 1, isbnEmpty: 1 };
  function problems(doc, L, screenProf) {
    var order = M.pagesInOrder(doc), pos = {}, out = [], seen = {};
    order.forEach(function (p, i) { pos[p.id] = i + 1; });
    LY.R.preflight(doc, L, { isMissing: LY.A.isMissing }).forEach(function (p) {
      seen[p.code + ":" + p.id] = 1;
      if (screenProf && !SCREEN_CODES[p.code] && p.code.indexOf("gr_") !== 0) return;
      var o = { sev: p.sev, code: p.code, id: p.id, page: pos[p.pg] || 0 };
      if (p.code.indexOf("gr_") === 0) { o.n = p.n; o.ex = p.chars; }    // T3 Greek checks: how many, examples
      out.push(o);
    });
    var PRO = window.LayoutPro;
    if (PRO && !screenProf) PRO.noBleed(doc).forEach(function (p) { if (!seen["bleed:" + p.id]) out.push({ sev: "warn", code: "bleed", id: p.id, page: p.page }); });
    var O = window.LY_OUT, isbn = "";
    if (O) {
      var prof = screenProf && screenProf.k ? screenProf : O.list(doc).filter(function (p) { return p.k === "print"; })[0] || { k: "print" };
      try { isbn = O.edition(doc, prof, LY.publishData ? LY.publishData() : null).isbn || ""; } catch (e) { isbn = ""; }
    }
    if (!isbn) out.push({ sev: "warn", code: "isbnEmpty", page: 0 });
    return out;
  }
  function boxMm(b) { return b ? { w: Math.round((b[2] - b[0]) * MM * 10) / 10, h: Math.round((b[3] - b[1]) * MM * 10) / 10 } : null; }

  function keepLast(doc, rep) {
    try {
      var all = JSON.parse(localStorage.getItem(LAST_KEY) || "{}");
      if (!all || typeof all !== "object" || Array.isArray(all)) all = {};
      // LY-IMGREP: the four before it stay too (a screen PDF after an e-book PDF hides neither)
      var was = all[doc.id], prev = was && was.rep ? [{ at: was.at, rep: slim(was.rep) }].concat(Array.isArray(was.prev) ? was.prev : []).slice(0, 4) : [];
      all[doc.id] = { at: Date.now(), rep: rep, prev: prev };
      var ids = Object.keys(all).sort(function (a, b) { return (all[b].at || 0) - (all[a].at || 0); });
      ids.slice(LAST_MAX).forEach(function (id) { delete all[id]; });
      localStorage.setItem(LAST_KEY, JSON.stringify(all));
    } catch (e) {}
  }

  // an earlier report without its per-picture lines (room in localStorage)
  function slim(r) { var o = Object.assign({}, r); delete o.pics; delete o.problems; return o; }
  var busy = 0;   // since when (GL-L5-PDFX: a job that never answered frees it after 11 minutes)
  function make(doc0, q) {
    // E6: an edition (Export › Editions): its copy of the document (its
    // format's ISBN), its pages and its settings
    var O = window.LY_OUT, prof = q.prof || null, ed = prof && O ? O.edition(doc0, prof, LY.publishData ? LY.publishData() : null) : null, doc = ed ? ed.doc : doc0;
    var ids = prof && O ? O.pagesFor(doc, prof) : pageIds(doc, q.pages);
    if (!ids.length) return Promise.reject(new Error("nopages"));
    var L = doc === LY.doc && LY.ed && LY.ed.L ? LY.ed.L : LY.R.computeLayout(doc);
    var ebook = !!(prof && prof.k === "ebook");
    var stat = {}, web = !prof && q.preset === "web", print = !ebook && q.preset !== "screen" && !web;
    // LY-JPEG: the request's ppi and quality, else the edition's, else the kind's (io.js picOut)
    var po = LY.io.picOut(prof, q.preset, { ppi: q.ppi, jq: q.jq });
    var opts = { pages: ids, layout: L, spreads: !!((prof ? prof.spreads : q.spreads) && doc.setup.facing), bleed: print && (prof ? !!prof.bleed : q.bleed),
                 marks: print ? (prof ? (prof.marks ? { crop: true } : null) : q.marks) : null,
                 ppi: !q.down && !q.ppi ? 2400 : po.ppi, jq: po.jq, jpg: po.screen, rgb: ebook || q.preset === "screen" || web, plain: web, imgStat: stat,
                 creep: print && q.creep ? q.creep * 72 / 25.4 : 0, tagged: ebook ? prof.tag !== 0 : !!q.tagged };
    // the screen PDF: web and e-mail addresses are links (Chris 2026-11-18)
    if (!print && O && O.urlLinks) opts.links = O.urlLinks(doc, L);
    if (ebook && O) {
      var heads = O.headings(doc, L);
      opts.lang = O.lang(doc, ed.pub); opts.outline = heads;
      opts.links = O.tocLinks(doc, L, heads).concat(opts.links || []);
      var cd = prof.cover ? LY.data().docs.filter(function (x) { return x.id === prof.cover && !x.del; })[0] : null;
      if (cd) opts.cover = { doc: cd };
      var bd = prof.back ? LY.data().docs.filter(function (x) { return x.id === prof.back && !x.del; })[0] : null;   // L2
      if (bd) opts.back = { doc: bd };
    }
    var fontP = LY.T && LY.T.load ? Promise.resolve(LY.T.load(["sans-r"])).then(null, function () {}) : Promise.resolve();
    // GL-L5-PDFX (Γλαρόλυκοι 2026-12-13, Chris waits for it to print): a
    // print edition is always a PDF/X-4 for the printer, every colour
    // and picture in the printer's CMYK (the document's own profile,
    // else Coated FOGRA39) with its output intent; preset pdfx4 does
    // the same for a document in CMYK (colormode cmyk)
    var printEd = !!(prof && prof.k === "print"), inCmyk = printEd || isCmyk(doc0);
    var x4 = !ebook && (q.preset === "pdfx4" || printEd);
    var libs = x4 && !inCmyk ? pdfxLib() : Promise.resolve(null);
    return Promise.all([fontP, libs]).then(function (r) {
      return LY.io.pdfDoc(doc, opts).then(function (pdf) { return { pdf: pdf, libs: r[1] }; });
    }).then(function (o) {
      var boxes = (o.pdf.orosBoxes || []).slice(), n = o.pdf.getNumberOfPages();
      var base = { boxes: boxes, n: n, stat: stat, L: L, isbn: ed ? ed.isbn || "" : "", ppi: opts.ppi, jq: opts.jq, print: print };
      // tagged (LY-N6): the structure first, PDF/X keeps it
      var tg = q.tagged && o.pdf.orosTag ? LY.io.tagBytes(o.pdf, doc, opts) : Promise.resolve({ bytes: new Uint8Array(o.pdf.output("arraybuffer")) });
      return tg.then(function (tb) {
      if (tb.elems !== undefined) base.tagged = { elems: tb.elems, figures: tb.figures, links: tb.links };
      var bytes = tb.bytes;
      // E6: PDF/X-1a, every colour and picture in the printer's CMYK
      if (q.preset === "pdfx1a" && !ebook) return pdfx(doc0, bytes, { x1a: true }).then(function (x) { return Object.assign(base, { bytes: x.bytes, fx: x.problems || [], intent: x.intent, pdfx: "PDF/X-1a" }); });
      if (x4 && inCmyk) return pdfx(doc0, bytes, { cmyk: true, pics: true }).then(function (x) { return Object.assign(base, { bytes: x.bytes, fx: x.problems || [], intent: x.intent, pdfx: "PDF/X-4", cmyk: { colours: x.cmyk || 0, pictures: x.pictures || 0 } }); });
      if (!o.libs) return Object.assign(base, { bytes: bytes, fx: [] });
      return o.libs[1].make(o.libs[0], bytes, { icc: o.libs[2].icc, srgb: o.libs[2].srgb, title: doc.name || LY.docTitle(doc) })
        .then(function (x) { return Object.assign(base, { bytes: x.bytes, fx: x.problems, intent: x.intent, pdfx: "PDF/X-4" }); });
      });
    });
  }
  // LY-WEB: the web PDF; with a target size made again one step lower
  // (LY.WEB_STEPS) until it fits, the smallest when none does
  function makeWeb(d, q) {
    var po = LY.io.picOut(null, "web", { ppi: q.ppi, jq: q.jq });
    return LY.io.fitSize([po.ppi, po.jq], q.max, function (ppi, jq) {
      return make(d, Object.assign({}, q, { ppi: ppi, jq: jq, down: 1 })).then(function (res) { res.size = res.bytes.length; return res; });
    }).then(function (f) {
      f.res.web = { max: q.max, fit: f.fit, tries: f.tries };
      return f.res;
    });
  }
  function save(doc, q, bytes) {
    var fs = LY.io.diskFs();
    if (!fs || typeof fs.writeBlob !== "function") return Promise.resolve("");
    var zip = q.preset === "package", dir = LY.io.PDF_DIR, ext = zip ? ".zip" : ".pdf";
    var base = LY.io.fileName(doc, suffixOf(q, " (", ")")).replace(/\.(pdf|zip)$/i, "");
    return Promise.resolve(fs.mkdir ? fs.mkdir(dir) : null).then(null, function () {}).then(function () {
      return freePath(fs, dir, base, ext);
    }).then(function (p) {
      if (!p) return "";
      return Promise.resolve(fs.writeBlob(p, new Blob([bytes], { type: zip ? "application/zip" : "application/pdf" }))).then(function () {
        return q.replace ? replaceOld(fs, doc, q, dir, base, ext, p) : p;
      });
    }).then(null, function () { return ""; });
  }
  // LY-REPL (Chris 2026-12-07, the book run: "(2), (3) pile up"):
  // export_pdf replace. Only after the new file is written, the earlier
  // exports of this document under the same name that this device made
  // (oros-layout-pdfout keeps their paths) go to Files' Trash, as
  // Files' Delete does (30 days to restore), and the new file takes the
  // plain name when it is free. A file nobody exported here is never
  // touched. → Promise<path>; q.gone lists what went to the Trash.
  function replaceOld(fs, doc, q, dir, base, ext, p) {
    var C = window.OrosFilesCore, all = null;
    q.gone = [];
    if (!C || typeof fs.mv !== "function") return Promise.resolve(p);
    try { all = JSON.parse(localStorage.getItem(LAST_KEY) || "{}"); } catch (e) { all = null; }
    var r = all && all[doc.id], seen = {}, olds = [];
    var esc = function (s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); };
    var re = new RegExp("^" + esc(dir + "/" + base) + "( \\(\\d{1,3}\\))?" + esc(ext) + "$");
    [r && r.rep].concat(r && Array.isArray(r.prev) ? r.prev.map(function (x) { return x && x.rep; }) : []).forEach(function (x) {
      var op = x && typeof x.path === "string" ? x.path : "";
      if (op && op !== p && re.test(op) && !seen[op]) { seen[op] = 1; olds.push(op); }
    });
    var chain = Promise.resolve();
    olds.forEach(function (op) {
      chain = chain.then(function () {
        return Promise.resolve(fs.stat(op)).then(function (st) { return st && !st.dir ? st : null; }, function () { return null; }).then(function (st) {
          if (!st) return;
          var now = Date.now(), id = C.trashId(now, Math.random().toString(36).slice(2, 10));
          var meta = C.trashMetaPath(id);
          // the record first: when the move fails it is taken back (files.js moveToTrash)
          return Promise.resolve(fs.writeText(meta, JSON.stringify(C.makeMeta(op, false, now)))).then(function () {
            return Promise.resolve(fs.mv(op, C.trashItemDir(id) + "/" + C.baseName(op))).then(function () { q.gone.push(op); }, function () {
              return Promise.resolve(fs.rm(meta)).catch(function () {});
            });
          });
        }).then(null, function () {});
      });
    });
    var plain = dir + "/" + base + ext;
    return chain.then(function () {
      if (p === plain) return p;
      return Promise.resolve(fs.stat(plain)).then(function (st) { return !!st; }, function () { return false; }).then(function (taken) {
        if (taken) return p;
        return Promise.resolve(fs.mv(p, plain)).then(function () { return plain; }, function () { return p; });
      });
    });
  }

  // the file name's ending: the edition's name, else the preset's
  function suffixOf(q, a, b) {
    if (q.prof) return a + (q.prof.n || (q.prof.k === "ebook" ? "e-book" : "print")).replace(/[\\\/:*?"<>|]+/g, " ").trim() + b + ".pdf";
    if (q.preset === "package") return a + "package" + b + ".zip";
    return a + ({ pdfx4: "PDF-X-4", pdfx1a: "PDF-X-1a", screen: "screen", web: "web" }[q.preset] || "print") + b + ".pdf";
  }
  // a free name in dir: "name.ext", else "name (2).ext" …
  function freePath(fs, dir, base, ext) {
    var n = 1;
    function next() {
      var p = dir + "/" + (n === 1 ? base : base + " (" + n + ")") + ext;
      return Promise.resolve(fs.stat(p)).then(function (st) { return !!st; }, function () { return false; }).then(function (taken) {
        if (!taken) return p;
        n++;
        return n > 500 ? null : next();
      });
    }
    return next();
  }
  // LOCAL-1, GX-1: a copy in out (a local write folder the owner opened
  // and/or a folder of Claude's on the orOS disk); never replaces a file
  function saveOut(doc, q, bytes) {
    if (!q.out.length) return Promise.resolve({ saved: [], outFail: [] });
    var zip = q.preset === "package";
    return LY.io.saveOut(q.out, LY.io.fileName(doc, suffixOf(q, " - ", "")), new Blob([bytes], { type: zip ? "application/zip" : "application/pdf" }), "export_pdf");
  }
  function run(rq, back) {
    var q = norm(rq || {});
    if (!q) { back({ failed: 1, why: "bad" }); return; }
    if (busy && Date.now() - busy < 660000) { back({ failed: 1, why: "busy" }); return; }
    var doc = docFor(q.doc, q.id);
    if (!doc) { LY.toast(t("ep.noDoc")); back({ failed: 1, why: "noDoc" }); return; }
    // E6: an edition by name (print or e-book PDF; an EPUB edition goes to epubout.js)
    if (q.edition) {
      var O = window.LY_OUT, P = window.LayoutPro, prof = O && P ? P.editionOf(O.list(doc), q.edition) : null;
      if (!prof) { back({ failed: 1, why: "noEdition" }); return; }
      if (prof.k === "epub") {
        LY.io.script("epubout.js", "LY_EPUBOUT").then(function () {
          window.LY_EPUBOUT.run({ doc: q.doc, id: doc.id, edition: prof.n || "", out: q.out }, function (r) { back(Object.assign({ edition: prof.n || "epub", kind: "epub" }, r || {})); });
        }, function () { back({ failed: 1, why: "error" }); });
        return;
      }
      q.prof = prof;
      if (q.preset === "package") q.preset = "pdfx4";
    }
    busy = Date.now();
    if (!LY.doc || LY.doc.id !== doc.id) { if (LY.doc) LY.goHome(); LY.openDoc(doc.id); }
    var done = function (rep) { busy = 0; if (rep && rep.failed) keepLast(doc, Object.assign({ doc: LY.docTitle(doc).slice(0, 120), preset: q.prof ? (q.prof.k === "ebook" ? "ebook" : "print") : q.preset }, rep)); back(rep); };
    // after the editor has laid out the document it just opened
    setTimeout(function () {
      if (!LY.doc || LY.doc.id !== doc.id) { done({ failed: 1, why: "noDoc" }); return; }
      LY.flushStory && LY.flushStory();
      LY.toast(t("exp.working"));
      var d = LY.doc;
      (q.preset === "package" && !q.prof ? pkg(d, q) : q.preset === "web" && !q.prof ? makeWeb(d, q) : make(d, q)).then(function (res) {
        return Promise.all([save(d, q, res.bytes), saveOut(d, q, res.bytes)]).then(function (two) {
          var path = two[0], loc = two[1];
          var pf = problems(d, res.L, res.print ? null : q.prof || { screen: 1 });
          (res.fx || []).forEach(function (p) { pf.push({ sev: "err", code: p.code, page: p.page || 0 }); });
          var b0 = res.boxes[0] || null;
          // the report names what was made: an edition's kind, never the default preset (LY-PF2)
          var rep = { ok: 1, doc: LY.docTitle(d).slice(0, 120), preset: q.prof ? (q.prof.k === "ebook" ? "ebook" : "print") : q.preset, path: path, bytes: res.bytes.length, pages: res.n,
                      edition: q.prof ? q.prof.n || q.prof.k : undefined, kind: q.prof ? q.prof.k : undefined, isbn: res.isbn || undefined, files: res.files,
                      trim: b0 ? boxMm(b0.trim) : null, bleedBox: b0 ? boxMm(b0.bleed) : null, problems: pf.slice(0, 80), down: res.stat.down || 0 };
          if (res.intent) rep.intent = res.intent;
          // LY-IMGREP: what the pictures weigh, heaviest first
          if (res.ppi) { rep.ppi = res.ppi >= 2400 ? 0 : res.ppi; rep.jq = res.jq; }
          if (res.stat && res.stat.list) {
            var at = {};
            M.pagesInOrder(d).forEach(function (p, i) { at[p.id] = i + 1; });
            rep.pics = res.stat.list.map(function (x) { return Object.assign({}, x, { page: at[x.pg] || 0 }); }).sort(function (a, b) { return b.bytes - a.bytes; }).slice(0, 60);
            rep.picBytes = res.stat.list.reduce(function (a, x) { return a + x.bytes; }, 0);
            rep.picCount = res.stat.list.length;
          }
          if (res.pdfx) rep.pdfx = res.pdfx;
          if (res.cmyk) rep.cmyk = res.cmyk;   // GL-L5-PDFX: what went into the printer's CMYK
          if (res.web) rep.web = res.web;   // LY-WEB
          if (res.tagged) rep.tagged = res.tagged;
          if (!path) rep.why = "noDisk";
          if (q.gone && q.gone.length) rep.replaced = q.gone.slice(0, 20);   // LY-REPL
          if (loc.saved.length) rep.saved = loc.saved;
          if (loc.outFail.length) rep.outFail = loc.outFail;
          keepLast(d, rep);
          LY.toast(path ? t("exp.sentAt", { path: path.slice("/internal/".length) }) : t("ep.noDisk"));
          done(rep);
        });
      }).then(null, function (e) {
        try { console.error("[orOS] layout: the Assistant's PDF failed", e); } catch (x) {}
        var np = e && e.message === "nopages";
        LY.toast(t(np ? "out.noPages" : "exp.fail"));
        done({ failed: 1, why: np ? "noPages" : "error" });
      });
    }, 300);
  }

  // E6: the print package (xout.js packageZip): a PDF/X-4, IDML, SLA, the
  // pictures, the fonts and the report in one ZIP
  function pkg(d, q) {
    var L = d === LY.doc && LY.ed && LY.ed.L ? LY.ed.L : LY.R.computeLayout(d);
    var pf = LY.R.preflight(d, L, { isMissing: LY.A.isMissing });
    return LY.io.script("xout.js", "LY_XOUT").then(function () { return LY.xout.packageZip(d, pf); }).then(function (r) {
      var pdfs = d.pages.length;
      return { bytes: r.bytes, boxes: [], n: pdfs, stat: {}, L: L, fx: [], files: r.files.slice(0, 200), pdfx: "PDF/X-4" };
    });
  }
  // The person's own PDF/X-4 (Export › Quality › PDF/X-4, LY-PORT-C):
  // a print PDF's bytes → Promise<{ bytes, problems, cmyk }>; o.cmyk
  // converts its colours to the print profile's CMYK.
  // LY-W9: o.x1a makes PDF/X-1a (all CMYK, pictures too); the
  // document's own printer profile when it has one (LY.proof), and in
  // CMYK the colours that overprint do so.
  function pdfx(doc, bytes, o) {
    o = o || {};
    var own = LY.proof ? LY.proof.profile(doc) : Promise.resolve(null);
    return Promise.all([pdfxLib(), own]).then(function (q) {
      var r = q[0], pr = q[1], x1a = !!o.x1a, opt = { icc: pr ? pr.icc : r[2].icc, srgb: r[2].srgb, title: doc.name || LY.docTitle(doc), cmyk: !!o.cmyk, x1a: x1a };
      if (pr) opt.cond = pr.cond;
      if (x1a || (o.cmyk && o.pics)) { opt.decode = decodeJpeg; opt.pics = !!o.pics; opt.jpeg = r[3]; opt.jpegQ = 90; }
      if ((x1a || o.cmyk) && LY.proof) opt.overprint = LY.proof.opFor(doc);
      return r[1].make(r[0], bytes, opt);
    });
  }
  // the document is set up for print in CMYK (colormode cmyk)
  function isCmyk(doc) { return !!(doc && doc.setup && doc.setup.ext && doc.setup.ext.cm === "cmyk"); }
  // a JPEG's pixels → { w, h, data RGBA }
  function decodeJpeg(bytes) {
    var blob = new Blob([bytes], { type: "image/jpeg" });
    var get = typeof createImageBitmap === "function" ? createImageBitmap(blob) : new Promise(function (res, rej) {
      var u = URL.createObjectURL(blob), im = new Image();
      im.onload = function () { URL.revokeObjectURL(u); res(im); };
      im.onerror = function () { URL.revokeObjectURL(u); rej(new Error("jpeg")); };
      im.src = u;
    });
    return get.then(function (im) {
      var w = im.naturalWidth || im.width, h = im.naturalHeight || im.height, cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      var cx = cv.getContext("2d");
      cx.drawImage(im, 0, 0);
      if (im.close) im.close();
      return { w: w, h: h, data: cx.getImageData(0, 0, w, h).data };
    });
  }
  // GL-L5-PDFX (gap 22): a request that never reached run() (a window
  // stayed open past LY-QUEUE's 2 minutes, or the turn's 10-minute cap)
  // is kept as the document's last export too, so read_in_app's
  // last_export says why instead of nothing
  function fail(rq, rep) {
    var q = norm(rq || {}), doc = q ? docFor(q.doc, q.id) : null;
    if (doc && rep && rep.failed) keepLast(doc, Object.assign({ doc: LY.docTitle(doc).slice(0, 120), preset: q.edition ? "print" : q.preset }, rep));
  }
  window.LY_PDFOUT = { run: run, norm: norm, pdfx: pdfx, fail: fail };
})();
