// ============================================================
// orOS Converter — anyformat.js: any document or picture to another format (CONV-1, CONV-2)
// Self-contained OS study ΑΥΤ-3 (Chris 2026-12-21): the Converter also
// turns a document from one format into another, not only into orOS's
// own bundles. Engine: Pandoc 3.14 (GPL-2.0-or-later) as WebAssembly,
// hosted by orOS in koulaxizis/oros-tools and kept with the "convert"
// offline pack (../packs.js: downloaded once, size and SHA-256 checked,
// on orOS Portable/USB once on the stick), run in a worker
// (../vendor/pandoc/pandoc-worker.js) with Pandoc's sandbox on: it reads
// only the file it is given, has no network and runs nothing from it.
// Converter contract (converter.js): window.OrosConvert.anyformat =
//   { from: [ext…], to: [ext…], convert(file, { to, onProgress }) →
//     { blob, name, warnings }, mimeFor(ext) }
// Pure tables and helpers are exported for tests (module.exports).
// ============================================================
(function (root) {
  "use strict";

  // Input extension → Pandoc reader.
  var READ = {
    ".docx": "docx", ".odt": "odt", ".fodt": "fodt", ".epub": "epub", ".md": "markdown", ".markdown": "markdown",
    ".html": "html", ".htm": "html", ".rst": "rst", ".tex": "latex", ".txt": "markdown", ".rtf": "rtf",
    ".org": "org", ".textile": "textile", ".fb2": "fb2", ".ipynb": "ipynb", ".csv": "csv", ".tsv": "tsv",
    ".typ": "typst", ".adoc": "asciidoc", ".wiki": "mediawiki", ".opml": "opml", ".pptx": "pptx",
    ".xlsx": "xlsx", ".dj": "djot", ".bib": "bibtex", ".ris": "ris", ".man": "man", ".1": "man"
  };
  // Output extension → Pandoc writer and file type.
  var WRITE = {
    ".docx": ["docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    ".odt": ["odt", "application/vnd.oasis.opendocument.text"],
    ".epub": ["epub3", "application/epub+zip"],
    ".pptx": ["pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
    ".html": ["html5", "text/html"],
    ".md": ["markdown", "text/markdown"],
    ".txt": ["plain", "text/plain"],
    ".rtf": ["rtf", "application/rtf"],
    ".tex": ["latex", "application/x-tex"],
    ".typ": ["typst", "text/plain"],
    ".rst": ["rst", "text/x-rst"],
    ".org": ["org", "text/plain"],
    ".adoc": ["asciidoc", "text/plain"],
    ".fb2": ["fb2", "application/x-fictionbook+xml"],
    ".ipynb": ["ipynb", "application/x-ipynb+json"],
    ".wiki": ["mediawiki", "text/plain"],
    ".opml": ["opml", "text/x-opml"],
    ".dj": ["djot", "text/plain"]
  };
  // Pictures (CONV-2): input extension → read as one picture; output
  // extension → [ImageMagick format, file type]. Engine: magick-wasm
  // (ImageMagick 7.1.2) from the "convert-pictures" pack. A PDF is only
  // written (reading one needs Ghostscript, which is not in the build).
  var PIC_READ = [".png", ".jpg", ".jpeg", ".webp", ".avif", ".gif", ".bmp", ".tif", ".tiff", ".heic", ".heif",
    ".jxl", ".psd", ".ico", ".tga", ".qoi", ".jp2", ".exr", ".hdr", ".dds", ".pcx", ".ppm", ".xcf", ".svg",
    ".dng", ".cr2", ".nef", ".arw"];
  var PIC_WRITE = {
    ".png": ["Png", "image/png"],
    ".jpg": ["Jpeg", "image/jpeg"],
    ".webp": ["WebP", "image/webp"],
    ".avif": ["Avif", "image/avif"],
    ".jxl": ["Jxl", "image/jxl"],
    ".tiff": ["Tiff", "image/tiff"],
    ".gif": ["Gif", "image/gif"],
    ".bmp": ["Bmp", "image/bmp"],
    ".ico": ["Ico", "image/x-icon"],
    ".qoi": ["Qoi", "image/qoi"],
    ".jp2": ["Jp2", "image/jp2"],
    ".tga": ["Tga", "image/x-tga"],
    ".pdf": ["Pdf", "application/pdf"]
  };
  // Moving pictures stay moving only into a format that moves.
  var MOVES = { ".gif": 1, ".webp": 1 };
  var MAX = 64 * 1024 * 1024, PIC_MAX = 128 * 1024 * 1024;
  var ENGINES = {
    doc: { pack: "convert", worker: "vendor/pandoc/pandoc-worker.js" },
    pic: { pack: "convert-pictures", worker: "vendor/magick/magick-worker.js", module: true }
  };

  function extOf(name) {
    var m = /(\.[a-z0-9]+)$/i.exec(String(name || ""));
    return m ? m[1].toLowerCase() : "";
  }
  // The job for one file, or null (unknown type, same format, or a
  // writer that does not exist).
  function same(a, b) { return a === b || (a === ".jpeg" && b === ".jpg") || (a === ".tif" && b === ".tiff"); }
  function plan(name, to) {
    var ext = extOf(name);
    to = String(to || "").toLowerCase();
    if (!ext || same(ext, to)) return null;
    var from = READ[ext], w = WRITE[to];
    if (from && w) return { engine: "doc", from: from, to: w[0], inExt: ext.slice(1), outExt: to.slice(1), mime: w[1], max: MAX };
    var pw = PIC_WRITE[to];
    if (PIC_READ.indexOf(ext) !== -1 && pw) {
      return { engine: "pic", out: pw[0], mime: pw[1], frames: !!(MOVES[ext] && MOVES[to]), max: PIC_MAX };
    }
    return null;
  }
  // The input types that can become `to`.
  function fromFor(to) {
    to = String(to || "").toLowerCase();
    if (WRITE[to]) return Object.keys(READ);
    if (PIC_WRITE[to]) return PIC_READ.slice();
    return [];
  }
  function uniq(list) { return list.filter(function (x, i) { return list.indexOf(x) === i; }); }

  var api = { READ: READ, WRITE: WRITE, PIC_READ: PIC_READ, PIC_WRITE: PIC_WRITE, plan: plan, fromFor: fromFor, extOf: extOf,
    from: uniq(Object.keys(READ).concat(PIC_READ)), to: uniq(Object.keys(WRITE).concat(Object.keys(PIC_WRITE))),
    docTo: Object.keys(WRITE), picTo: Object.keys(PIC_WRITE), MAX: MAX, PIC_MAX: PIC_MAX };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }

  // ---- Browser: the engine ----
  var here = new URL("../", (root.document && root.document.currentScript && root.document.currentScript.src) || root.location.href).href;
  var ver = (root.orosI18n && root.orosI18n.ver) || "";
  var engines = {};    // kind → Promise<Worker>
  var seq = 0, waiting = {};

  function err(code) { var e = new Error(code); e.code = code; return e; }
  function packs() {
    if (root.OrosPacks) return Promise.resolve(root.OrosPacks);
    return new Promise(function (ok, no) {
      var s = root.document.createElement("script");
      s.src = here + "packs.js" + (ver ? "?v=" + encodeURIComponent(ver) : "");
      s.onload = function () { root.OrosPacks ? ok(root.OrosPacks) : no(err("load")); };
      s.onerror = function () { no(err("load")); };
      root.document.head.appendChild(s);
    });
  }
  // Each engine arrives once (its offline pack); every later start reads
  // it from this device (or the stick) with no network.
  function start(kind, onProgress) {
    if (engines[kind]) return engines[kind];
    var E = ENGINES[kind];
    var p = packs().then(function (P) {
      return P.load().then(function (d) {
        var pack = d.packs.filter(function (x) { return x.id === E.pack; })[0];
        if (!pack) throw err("load");
        return P.files(pack).then(function (files) {
          var total = files.reduce(function (n, f) { return n + f.size; }, 0), got = 0;
          return P.get(files, {
            onBytes: function (n) { got += n; if (onProgress) onProgress(Math.min(0.5, 0.5 * got / Math.max(1, total))); }
          }).then(function () {
            var kept = P.kept();
            if (kept.indexOf(E.pack) === -1) { kept.push(E.pack); P.setKept(kept); }
            return root.fetch(files[0].url).then(function (r) {
              if (!r.ok) throw err("load");
              return r.arrayBuffer();
            });
          });
        });
      });
    }).then(function (wasm) {
      return new Promise(function (ok, no) {
        var url = here + E.worker + (ver ? "?v=" + encodeURIComponent(ver) : "");
        var w = E.module ? new Worker(url, { type: "module" }) : new Worker(url);
        w.onmessage = function (e) {
          var m = e.data || {};
          if (m.t === "ready") { ok(w); return; }
          if (m.t === "fail" && m.id == null) { no(err("load")); return; }
          var job = waiting[m.id];
          if (!job) return;
          delete waiting[m.id];
          if (m.t === "done") job.ok(m); else job.no(err("failed"));
        };
        w.onerror = function () { no(err("load")); };
        w.postMessage({ t: "init", wasm: wasm }, [wasm]);
      });
    });
    engines[kind] = p;
    p.then(null, function () { if (engines[kind] === p) delete engines[kind]; });
    return p;
  }

  function convert(file, opts) {
    opts = opts || {};
    var job = plan(file && file.name, opts.to);
    if (!job) return Promise.reject(err("unsupported"));
    if (file.size > job.max) return Promise.reject(err("toobig"));
    var onProgress = typeof opts.onProgress === "function" ? opts.onProgress : null;
    return start(job.engine, onProgress).then(function (w) {
      if (onProgress) onProgress(0.6);
      return file.arrayBuffer().then(function (buf) {
        return new Promise(function (ok, no) {
          var id = ++seq;
          waiting[id] = { ok: ok, no: no };
          var msg = job.engine === "doc"
            ? { t: "convert", id: id, from: job.from, to: job.to, inExt: job.inExt, outExt: job.outExt, bytes: buf }
            : { t: "convert", id: id, out: job.out, frames: job.frames, bytes: buf };
          w.postMessage(msg, [buf]);
        });
      });
    }).then(function (m) {
      if (onProgress) onProgress(1);
      var base = String(file.name || "").replace(/\.[a-z0-9]+$/i, "") || "Untitled";
      return { blob: new Blob([m.bytes], { type: job.mime }), name: base + String(opts.to).toLowerCase(), warnings: m.warnings ? ["pandoc"] : [] };
    });
  }

  root.OrosConvert = root.OrosConvert || {};
  root.OrosConvert.anyformat = {
    from: api.from, to: api.to, convert: convert, plan: plan,
    docTo: api.docTo, picTo: api.picTo, fromFor: fromFor,
    mimeFor: function (ext) { var w = WRITE[ext] || PIC_WRITE[ext]; return w ? w[1] : "application/octet-stream"; }
  };
})(typeof window !== "undefined" ? window : this);
