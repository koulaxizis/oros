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
// Exact layout (OFFICE-1, ΑΥΤ-8, Chris 2026-12-22): office files that
// Pandoc cannot read or write (PDF with Word's layout, old .doc/.xls/.ppt,
// spreadsheets and presentations between Office and OpenDocument) go to
// LibreOffice, an optional pack on computers only, run in its own window
// (office.html / office.js: it needs cross-origin isolation, which a
// frame of the shell cannot have).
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
  // Exact layout (OFFICE-1): input extension → family; a family's
  // outputs. PDF is written from every family.
  var OFFICE_READ = {
    ".doc": "text", ".docx": "text", ".odt": "text", ".fodt": "text", ".rtf": "text",
    ".xls": "sheet", ".xlsx": "sheet", ".ods": "sheet", ".fods": "sheet",
    ".ppt": "slides", ".pptx": "slides", ".odp": "slides", ".fodp": "slides"
  };
  var OFFICE_WRITE = {
    ".pdf": ["pdf", "application/pdf", ""],
    ".docx": ["docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text"],
    ".odt": ["odt", "application/vnd.oasis.opendocument.text", "text"],
    ".xlsx": ["xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "sheet"],
    ".ods": ["ods", "application/vnd.oasis.opendocument.spreadsheet", "sheet"],
    ".pptx": ["pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation", "slides"],
    ".odp": ["odp", "application/vnd.oasis.opendocument.presentation", "slides"]
  };
  // Moving pictures stay moving only into a format that moves.
  var MOVES = { ".gif": 1, ".webp": 1 };
  // Sound and video (CONV-3): nothing to download. Mediabunny (already
  // in orOS, WebCodecs) reads and writes the containers; MP3 and FLAC
  // come from Studio's own encoders (studio/encode.js, studio/flac.js),
  // because browsers do not encode them. A video can become sound only;
  // sound never becomes a video.
  var AV_SOUND_IN = [".mp3", ".wav", ".flac", ".aac", ".m4a", ".oga", ".ogg", ".opus"];
  var AV_VIDEO_IN = [".mp4", ".m4v", ".mov", ".mkv", ".webm", ".ogv", ".ts", ".mts"];
  var AV_WRITE = {
    ".mp4": ["mp4", "video/mp4", 1],
    ".webm": ["webm", "video/webm", 1],
    ".mkv": ["mkv", "video/x-matroska", 1],
    ".mov": ["mov", "video/quicktime", 1],
    ".mp3": ["mp3", "audio/mpeg", 0],
    ".wav": ["wav", "audio/wav", 0],
    ".flac": ["flac", "audio/flac", 0],
    ".ogg": ["ogg", "audio/ogg", 0],
    ".m4a": ["m4a", "audio/mp4", 0]
  };
  var MAX = 64 * 1024 * 1024, PIC_MAX = 128 * 1024 * 1024, AV_MAX = 2048 * 1024 * 1024;
  // Longest sound our own encoders take in one go (they hold it whole).
  var AV_LONG = { mp3: 2 * 3600, flac: 30 * 60 };
  var ENGINES = {
    doc: { pack: "convert", worker: "vendor/pandoc/pandoc-worker.js" },
    pic: { pack: "convert-pictures", worker: "vendor/magick/magick-worker.js", module: true },
    av: { local: true },
    office: { pack: "office", page: "converter/office.html" }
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
    var fam = OFFICE_READ[ext], ow = OFFICE_WRITE[to];
    if (fam && ow && (!ow[2] || ow[2] === fam)) return { engine: "office", inExt: ext.slice(1), to: ow[0], mime: ow[1], max: MAX };
    var aw = AV_WRITE[to], snd = AV_SOUND_IN.indexOf(ext) !== -1, vid = AV_VIDEO_IN.indexOf(ext) !== -1;
    if (aw && (vid || (snd && !aw[2]))) {
      return { engine: "av", out: aw[0], mime: aw[1], video: !!aw[2], max: AV_MAX };
    }
    var pw = PIC_WRITE[to];
    if (PIC_READ.indexOf(ext) !== -1 && pw) {
      return { engine: "pic", out: pw[0], mime: pw[1], frames: !!(MOVES[ext] && MOVES[to]), max: PIC_MAX };
    }
    return null;
  }
  // The input types that can become `to`.
  function fromFor(to) {
    to = String(to || "").toLowerCase();
    var off = Object.keys(OFFICE_READ).filter(function (e) { var w = OFFICE_WRITE[to]; return w && (!w[2] || w[2] === OFFICE_READ[e]); });
    if (WRITE[to]) return uniq(Object.keys(READ).concat(off));
    if (to === ".pdf") return uniq(PIC_READ.concat(off));
    if (OFFICE_WRITE[to]) return off;
    if (PIC_WRITE[to]) return PIC_READ.slice();
    if (AV_WRITE[to]) return AV_WRITE[to][2] ? AV_VIDEO_IN.slice() : AV_VIDEO_IN.concat(AV_SOUND_IN);
    return [];
  }
  // The PCM of a 16-bit WAV (RIFF or RF64) Mediabunny wrote:
  // { rate, ch, frames, data (Int16Array, interleaved) } or null.
  function wavPcm(buf) {
    var v = new DataView(buf), id = function (o) { return String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3)); };
    if (buf.byteLength < 12 || (id(0) !== "RIFF" && id(0) !== "RF64") || id(8) !== "WAVE") return null;
    var o = 12, rate = 0, ch = 0, bits = 0, big = 0;
    while (o + 8 <= buf.byteLength) {
      var k = id(o), n = v.getUint32(o + 4, true);
      if (k === "ds64") big = v.getUint32(o + 16, true) + v.getUint32(o + 20, true) * 4294967296;
      if (k === "fmt ") { ch = v.getUint16(o + 10, true); rate = v.getUint32(o + 12, true); bits = v.getUint16(o + 22, true); }
      if (k === "data") {
        if (bits !== 16 || !ch || !rate) return null;
        var len = n === 0xffffffff ? (big || buf.byteLength - o - 8) : n;
        len = Math.min(len, buf.byteLength - o - 8);
        var count = Math.floor(len / 2 / ch) * ch;
        var at = o + 8, data = (at & 1) ? new Int16Array(buf.slice(at, at + count * 2)) : new Int16Array(buf, at, count);
        return { rate: rate, ch: ch, frames: count / ch, data: data };
      }
      o += 8 + n + (n & 1);
    }
    return null;
  }
  // A first format to offer for a file (Files › Convert to another
  // format…): the person can change it before converting.
  function suggest(name) {
    var ext = extOf(name), pick = function (a, b) { return same(ext, a) ? b : a; };
    if (AV_VIDEO_IN.indexOf(ext) !== -1) return pick(".mp4", ".webm");
    if (AV_SOUND_IN.indexOf(ext) !== -1) return pick(".mp3", ".wav");
    if (PIC_READ.indexOf(ext) !== -1) return pick(".jpg", ".png");
    if (ext === ".doc" || ext === ".rtf") return ".docx";
    if (OFFICE_READ[ext] === "sheet") return pick(".xlsx", ".ods");
    if (ext === ".ppt" || ext === ".odp" || ext === ".fodp") return ".pptx";
    if (READ[ext]) return pick(".docx", ".odt");
    if (OFFICE_READ[ext]) return ".pdf";
    return "";
  }
  function uniq(list) { return list.filter(function (x, i) { return list.indexOf(x) === i; }); }

  // A computer (OFFICE-1: LibreOffice needs about 750 MB of memory while
  // it works): a fine pointer that can hover, and 4 GB or more where the
  // browser says.
  function computer(w) {
    try {
      if (!(w.matchMedia && w.matchMedia("(hover: hover) and (pointer: fine)").matches)) return false;
      var mem = w.navigator && w.navigator.deviceMemory;
      return !(typeof mem === "number" && mem < 4);
    } catch (e) { return false; }
  }
  function jobId(n) { return "j" + n + "-" + Math.random().toString(36).slice(2, 10); }

  var api = { READ: READ, WRITE: WRITE, PIC_READ: PIC_READ, PIC_WRITE: PIC_WRITE, OFFICE_READ: OFFICE_READ, OFFICE_WRITE: OFFICE_WRITE,
    plan: plan, fromFor: fromFor, suggest: suggest, extOf: extOf, computer: computer, jobId: jobId,
    from: uniq(Object.keys(READ).concat(Object.keys(OFFICE_READ), PIC_READ, AV_VIDEO_IN, AV_SOUND_IN)),
    to: uniq(Object.keys(WRITE).concat(Object.keys(OFFICE_WRITE), Object.keys(PIC_WRITE), Object.keys(AV_WRITE))),
    docTo: Object.keys(WRITE), picTo: Object.keys(PIC_WRITE), avTo: Object.keys(AV_WRITE),
    officeTo: Object.keys(OFFICE_WRITE).filter(function (k) { return !WRITE[k]; }),
    AV_WRITE: AV_WRITE, AV_SOUND_IN: AV_SOUND_IN, AV_VIDEO_IN: AV_VIDEO_IN, AV_LONG: AV_LONG, wavPcm: wavPcm,
    MAX: MAX, PIC_MAX: PIC_MAX, AV_MAX: AV_MAX };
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

  // ---- Sound and video (CONV-3): Mediabunny + Studio's encoders ----
  var scripts = {};
  function script(path, name) {
    if (root[name]) return Promise.resolve(root[name]);
    if (scripts[path]) return scripts[path];
    scripts[path] = new Promise(function (ok, no) {
      var s = root.document.createElement("script");
      s.src = here + path + (ver ? "?v=" + encodeURIComponent(ver) : "");
      s.onload = function () { root[name] ? ok(root[name]) : no(err("load")); };
      s.onerror = function () { delete scripts[path]; no(err("load")); };
      root.document.head.appendChild(s);
    });
    return scripts[path];
  }
  function tick() { return new Promise(function (ok) { setTimeout(ok, 0); }); }
  function avFormat(M, out) {
    switch (out) {
      case "mp4": case "m4a": return new M.Mp4OutputFormat();
      case "webm": return new M.WebMOutputFormat();
      case "mkv": return new M.MkvOutputFormat();
      case "mov": return new M.MovOutputFormat();
      case "ogg": return new M.OggOutputFormat();
      default: return new M.WavOutputFormat();     // wav, and the PCM our encoders take
    }
  }
  function avRun(M, file, job, audio, onProgress, share) {
    var input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS });
    return input.computeDuration().then(function (sec) {
      var own = job.out === "mp3" || job.out === "flac";
      if (own && sec > AV_LONG[job.out]) throw err("toolong");
      var output = new M.Output({ format: avFormat(M, own ? "wav" : job.out), target: new M.BufferTarget() });
      var o = { input: input, output: output, audio: audio };
      if (!job.video) o.video = { discard: true };
      return M.Conversion.init(o).then(function (conv) {
        if (!conv.isValid) throw err("codec");
        if (job.video && !conv.utilizedTracks.some(function (t) { return t.type === "video"; })) throw err("codec");
        if (!job.video && !conv.utilizedTracks.some(function (t) { return t.type === "audio"; })) throw err("nosound");
        if (onProgress) conv.onProgress = function (p) { onProgress(share * p); };
        return conv.execute().then(function () { return output.target.buffer; });
      });
    });
  }
  function floatChans(w, from, n) {
    var out = [];
    for (var c = 0; c < w.ch; c++) {
      var a = new Float32Array(n);
      for (var i = 0, j = from * w.ch + c; i < n; i++, j += w.ch) a[i] = w.data[j] / 32768;
      out.push(a);
    }
    return out;
  }
  function avConvert(file, job, onProgress) {
    var M;
    return script("vendor/mediabunny.min.js", "Mediabunny").then(function (m) {
      M = m;
      if (job.out === "mp3") {
        return script("studio/encode.js", "StudioEncode").then(function (E) {
          return avRun(M, file, job, { codec: "pcm-s16", numberOfChannels: 2, sampleRate: 44100 }, onProgress, 0.4).then(function (buf) {
            var w = wavPcm(buf);
            if (!w || !w.frames) throw err("nosound");
            var enc = new E.Mp3Encoder(null, w.rate, 192, { channels: w.ch, samples: w.frames }), at = 0, PART = 1152 * 200;
            function next() {
              if (at < w.frames) { var n = Math.min(PART, w.frames - at); enc.push(floatChans(w, at, n)); at += n; }
              var done = enc.step(400);
              if (onProgress) onProgress(0.4 + 0.6 * enc.progress());
              if (done && at >= w.frames) return enc.bytes();
              return tick().then(next);
            }
            return next();
          });
        });
      }
      if (job.out === "flac") {
        return script("studio/flac.js", "StudioFlac").then(function (F) {
          return avRun(M, file, job, { codec: "pcm-s16", numberOfChannels: 2 }, onProgress, 0.4).then(function (buf) {
            var w = wavPcm(buf);
            if (!w || !w.frames) throw err("nosound");
            var enc = new F.Encoder(floatChans(w, 0, w.frames), w.rate, 16, {}), steps = 0, all = Math.ceil(w.frames / 4096);
            function next() {
              var done = enc.step(16); steps += 16;
              if (onProgress) onProgress(0.4 + 0.6 * Math.min(1, steps / all));
              return done ? enc.bytes() : tick().then(next);
            }
            return next();
          });
        });
      }
      var audio = job.out === "m4a" ? { codec: "aac" } : job.out === "ogg" ? { codec: "opus" } : job.out === "wav" ? { codec: "pcm-s16" } : undefined;
      return avRun(M, file, job, audio, onProgress, 1);
    }).then(function (bytes) { return { bytes: bytes }; });
  }

  // ---- Exact layout (OFFICE-1): the LibreOffice window ----
  var bc = null, office = { state: "", code: "", win: false, opened: 0 }, jobs = {}, jobSeq = 0;
  function channel() {
    if (bc || typeof root.BroadcastChannel !== "function") return bc;
    bc = new root.BroadcastChannel("oros-office");
    bc.onmessage = function (e) {
      var m = e.data || {};
      if (m.t === "here") { office.state = m.state; office.code = m.code || ""; office.win = true; wake(); return; }
      var j = typeof m.id === "string" && jobs[m.id];
      if (!j) return;
      if (m.t === "done" && m.bytes instanceof ArrayBuffer) { delete jobs[m.id]; j.ok(m.bytes); }
      else if (m.t === "fail") { delete jobs[m.id]; j.no(err(m.code === "unsupported" ? "unsupported" : "failed")); }
    };
    return bc;
  }
  var wakers = [];
  function wake() { wakers.splice(0).forEach(function (f) { f(); }); }
  function until(test, ms) {
    return new Promise(function (ok, no) {
      var timer = setTimeout(function () { no(err("load")); }, ms);
      (function check() {
        var r = test();
        if (r === true) { clearTimeout(timer); ok(); return; }
        if (r instanceof Error) { clearTimeout(timer); no(r); return; }
        wakers.push(check);
      })();
    });
  }
  // Opens the window at once (inside the click that started the work, so
  // the browser lets it open), or finds the one already open.
  function officeOpen() {
    if (!computer(root) || !channel()) return false;
    if (office.win && office.state !== "fail") return true;
    // Opened a moment ago and still starting: no second window.
    if (Date.now() - office.opened < 60000 && office.state !== "fail") return true;
    office.win = false; office.state = "";
    var w = null;
    try { w = root.open(here + ENGINES.office.page + (ver ? "?v=" + encodeURIComponent(ver) : ""), "oros-office", "popup,width=480,height=380"); } catch (e) {}
    bc.postMessage({ t: "hello" });
    if (w) office.opened = Date.now();
    return !!w;
  }
  function officeConvert(file, job, onProgress) {
    if (!computer(root)) return Promise.reject(err("office-device"));
    if (!channel()) return Promise.reject(err("load"));
    bc.postMessage({ t: "hello" });
    // A window already open answers within moments; otherwise one opens.
    return new Promise(function (ok) { setTimeout(ok, 400); }).then(function () {
      if (!office.win || office.state === "fail") {
        if (!officeOpen()) throw err("popup");
      }
      if (onProgress) onProgress(0.05);
      // The first time includes the download (77 MB) and LibreOffice's start.
      return until(function () {
        if (office.state === "ready") return true;
        if (office.state === "fail") return err(office.code === "isolation" ? "office-browser" : "load");
        return false;
      }, 20 * 60 * 1000);
    }).then(function () {
      if (onProgress) onProgress(0.5);
      return file.arrayBuffer();
    }).then(function (buf) {
      return new Promise(function (ok, no) {
        var id = jobId(++jobSeq), timer = setTimeout(function () { delete jobs[id]; no(err("failed")); }, 10 * 60 * 1000);
        jobs[id] = { ok: function (b) { clearTimeout(timer); ok(b); }, no: function (e) { clearTimeout(timer); no(e); } };
        bc.postMessage({ t: "job", id: id, name: String(file.name || "").slice(0, 200), inExt: job.inExt, to: job.to, bytes: buf }, [buf]);
      });
    }).then(function (bytes) { return { bytes: bytes }; });
  }
  // Called by the Converter inside the click that starts the work: opens
  // the LibreOffice window when one of the files needs it.
  function prepare(items) {
    var need = (items || []).some(function (x) { var j = x && plan(x.name, x.to); return j && j.engine === "office"; });
    return need ? officeOpen() : false;
  }

  function convert(file, opts) {
    opts = opts || {};
    var job = plan(file && file.name, opts.to);
    if (!job) return Promise.reject(err("unsupported"));
    if (file.size > job.max) return Promise.reject(err("toobig"));
    var onProgress = typeof opts.onProgress === "function" ? opts.onProgress : null;
    if (job.engine === "av" || job.engine === "office") {
      return (job.engine === "av" ? avConvert(file, job, onProgress) : officeConvert(file, job, onProgress)).then(function (m) {
        if (onProgress) onProgress(1);
        var base = String(file.name || "").replace(/\.[a-z0-9]+$/i, "") || "Untitled";
        return { blob: new Blob([m.bytes], { type: job.mime }), name: base + String(opts.to).toLowerCase(), warnings: [] };
      });
    }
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
    docTo: api.docTo, picTo: api.picTo, avTo: api.avTo, officeTo: api.officeTo, fromFor: fromFor, suggest: suggest,
    extOf: extOf,   // FILES-CTX: Files' menu asks it (anyConvertPaths); without it every right-click threw
    prepare: prepare, onComputer: function () { return computer(root); },
    mimeFor: function (ext) { var w = WRITE[ext] || OFFICE_WRITE[ext] || PIC_WRITE[ext] || AV_WRITE[ext]; return w ? w[1] : "application/octet-stream"; }
  };
})(typeof window !== "undefined" ? window : this);
