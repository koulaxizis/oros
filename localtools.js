/* ============================================================
   orOS — Programs on this computer (shared, LOCAL-TOOLS, SC-4)

   Chris 2026-12-21 (image tools study, proposal 10, «Ναι, με κλειστή
   λίστα»): heavy work a browser cannot do (Ghostscript print PDFs,
   Tesseract OCR, FFmpeg, Pandoc, Blender, Real-ESRGAN on the graphics
   card…) goes to a program on this computer through orOS Bridge
   (koulaxizis/oros-bridge 0.18.0+, DESIGN 25). The web orOS stands
   alone: every job here also has a way inside orOS (ACTIONS[].inside),
   and these are extras.

   The list is closed on both sides. A page names one of the bridge's
   jobs and picks options from the fixed lists below (the bridge checks
   them again); it never names a program, a path or an argument. The
   files go up under the bridge's own names into a folder of the job's
   own, which jobClose deletes.

   Same pairing token as Studio, Scanner & PDF and Play on
   (oros-studio-bridge): a browser paired once is paired.

   Protocol: op tools → [{id, found, version?, actions, install}];
   toolInstall {tool} → events toolProgress / toolDone; jobStart
   {action, inputs: [{name, size}], options} → {job, chunk}; binary
   "ORU1" | u32 job | u32 input | u32 offset | bytes, event jobPut
   {job, input, received}; jobProgress {job, step, pct?}; jobDone
   {job, outputs: [{name, size}], clean?} | jobError {job, code, error};
   jobRead {job, output, offset, length} → binary "ORF1" | u32 offset |
   u32 length | bytes, then the answer; jobCancel; jobClose.

   Pure parts (Node tests): ACTIONS, TOOLS, actionsFor, cleanOptions,
   cleanTools, block, parseBlock, outName, reportText.
   Browser: client(WS, storage), run(cl, action, files, options, onStep),
   dialog({ doc, files, lang, save, inside, only }).
   UMD: window.OrosLocalTools, or module.exports in Node.
   Nothing from the bridge is inserted as HTML: textContent only.
   ============================================================ */
(function (root) {
  "use strict";

  var PORT = 47621, KEY = "oros-studio-bridge";
  var CHUNK = 4194304, MAX_IN = 4294967295, MAX_OUT = 2147483648;

  var IMG = ["png", "jpg", "jpeg", "webp", "tif", "tiff", "bmp", "gif", "heic", "avif", "psd"];
  var MEDIA = ["mp4", "mov", "mkv", "webm", "avi", "m4v", "mp3", "wav", "flac", "ogg", "opus", "m4a", "aac", "wma", "wmv", "mts"];

  // The tools the bridge knows (src/tools.cpp), with their guide pages.
  var TOOLS = ["ghostscript", "qpdf", "imagemagick", "exiftool", "tesseract", "ffmpeg", "pandoc", "blender", "realesrgan"];

  // The jobs, as the bridge takes them. opts: name → list of values
  // (first = default) or [min, max, default] for numbers (num: true).
  // out: "file" (saved next to the original) or "report" (shown).
  // inside: what orOS does without the program (a string key).
  var ACTIONS = {
    "pdf-compress": { tool: "ghostscript", from: ["pdf"], out: "file", sfx: "print",
      opts: { preset: ["ebook", "screen", "printer", "prepress"] }, inside: "pdfSmall" },
    "pdf-web": { tool: "qpdf", from: ["pdf"], out: "file", sfx: "web", opts: {}, inside: "pdfSmall" },
    "pdf-check": { tool: "qpdf", from: ["pdf"], out: "report", opts: {}, inside: "pdfCheck" },
    "image-convert": { tool: "imagemagick", from: IMG, out: "file", sfx: "copy",
      opts: { format: ["png", "jpg", "webp", "tif", "avif"], quality: { num: true, min: 1, max: 100, def: 92 },
              width: { num: true, min: 0, max: 30000, def: 0 } }, inside: "image" },
    "image-cmyk": { tool: "imagemagick", from: IMG, out: "file", sfx: "cmyk",
      opts: { format: ["tif", "jpg"], quality: { num: true, min: 1, max: 100, def: 92 } }, icc: true, inside: "cmyk" },
    "meta-read": { tool: "exiftool", from: IMG.concat(["pdf", "mp4", "mov", "mp3", "wav", "flac", "dng", "cr2", "nef", "arw"]),
      out: "report", opts: {}, inside: "meta" },
    "ocr": { tool: "tesseract", from: ["png", "jpg", "jpeg", "tif", "tiff", "bmp", "webp", "gif"], out: "file", sfx: "text",
      opts: { lang: ["ell+eng", "eng", "ell", "deu", "ell+eng+deu"], format: ["txt", "pdf"] }, inside: "ocr" },
    "media-convert": { tool: "ffmpeg", from: MEDIA, out: "file", sfx: "copy",
      opts: { preset: ["mp4", "webm", "mp3", "m4a", "wav", "flac", "ogg"], height: [0, 2160, 1080, 720, 480] }, inside: "media" },
    "doc-convert": { tool: "pandoc", from: ["docx", "odt", "md", "html", "epub", "rtf", "txt", "tex"], out: "file", sfx: "copy",
      opts: { to: ["docx", "odt", "md", "html", "epub", "rtf", "txt"] }, inside: "doc" },
    "blender-render": { tool: "blender", from: ["blend"], out: "file", sfx: "render",
      opts: { engine: ["CYCLES", "BLENDER_EEVEE_NEXT", "BLENDER_WORKBENCH"], format: ["PNG", "JPEG"],
              frame: { num: true, min: 0, max: 1000000, def: 1 } }, inside: "render" },
    "upscale-gpu": { tool: "realesrgan", from: ["png", "jpg", "jpeg", "webp"], out: "file", sfx: "4x",
      opts: { model: ["realesrgan-x4plus", "realesrgan-x4plus-anime"] }, inside: "upscale" }
  };
  var ORDER = Object.keys(ACTIONS);

  function extOf(name) {
    var m = /\.([a-z0-9]{1,8})$/i.exec(String(name || ""));
    return m ? m[1].toLowerCase() : "";
  }

  // The jobs that take every one of these file names (one job per file).
  function actionsFor(names, only) {
    var exts = (names || []).map(extOf);
    if (!exts.length) return [];
    return ORDER.filter(function (a) {
      if (only && only.indexOf(a) < 0) return false;
      return exts.every(function (e) { return e && ACTIONS[a].from.indexOf(e) >= 0; });
    });
  }

  // Options made safe: known names only, a listed value or a whole number
  // in range, defaults for the rest.
  function cleanOptions(action, o) {
    var A = ACTIONS[action];
    if (!A) return null;
    o = o && typeof o === "object" ? o : {};
    var out = {};
    Object.keys(A.opts).forEach(function (k) {
      var spec = A.opts[k], v = o[k];
      if (Array.isArray(spec)) {
        var hit = spec.filter(function (x) { return String(x) === String(v); })[0];
        out[k] = hit === undefined ? spec[0] : hit;
      } else {
        var n = typeof v === "number" ? v : parseInt(v, 10);
        out[k] = isFinite(n) && n % 1 === 0 && n >= spec.min && n <= spec.max ? n : spec.def;
      }
    });
    if (action === "upscale-gpu") out.scale = 4;
    return out;
  }

  // What the bridge said about its tools, made safe.
  function cleanTools(list) {
    var out = {};
    (Array.isArray(list) ? list : []).slice(0, 64).forEach(function (x) {
      if (!x || TOOLS.indexOf(x.id) < 0) return;
      out[x.id] = {
        id: x.id,
        found: x.found === true,
        version: typeof x.version === "string" ? x.version.slice(0, 40) : "",
        install: ["bridge", "system", "later"].indexOf(x.install) >= 0 ? x.install : "unknown",
        actions: (Array.isArray(x.actions) ? x.actions : []).filter(function (a) { return ACTIONS[a]; })
      };
    });
    return out;
  }

  // "ORU1" | u32 job | u32 input | u32 offset | bytes
  function block(job, input, offset, bytes) {
    var b = new Uint8Array(16 + bytes.length), dv = new DataView(b.buffer);
    b[0] = 79; b[1] = 82; b[2] = 85; b[3] = 49;
    dv.setUint32(4, job >>> 0, true); dv.setUint32(8, input >>> 0, true); dv.setUint32(12, offset >>> 0, true);
    b.set(bytes, 16);
    return b;
  }

  // "ORF1" | u32 offset | u32 length | bytes → { offset, data } or null
  function parseBlock(buf) {
    if (!buf || buf.byteLength < 12) return null;
    var u8 = new Uint8Array(buf);
    if (u8[0] !== 79 || u8[1] !== 82 || u8[2] !== 70 || u8[3] !== 49) return null;
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    var off = dv.getUint32(4, true), len = dv.getUint32(8, true);
    if (u8.length !== 12 + len) return null;
    return { offset: off, data: u8.subarray(12) };
  }

  // "Cover.png" + the job's output "out.tif" → "Cover (cmyk).tif"
  function outName(src, action, output, sfx) {
    var base = String(src || "file").replace(/\.[^.\/]{1,8}$/, "") || "file";
    var ext = extOf(output) || extOf(src) || "bin";
    return base + " (" + String(sfx || ACTIONS[action] && ACTIONS[action].sfx || "copy") + ")." + ext;
  }

  // A report job's output as plain text: qpdf's lines, or ExifTool's
  // JSON as "Group:Tag: value" lines (binary values left out).
  function reportText(action, text) {
    text = String(text || "");
    if (action !== "meta-read") return text.slice(0, 200000);
    var j;
    try { j = JSON.parse(text); } catch (e) { return text.slice(0, 200000); }
    var lines = [];
    (Array.isArray(j) ? j : []).slice(0, 16).forEach(function (f) {
      if (!f || typeof f !== "object") return;
      Object.keys(f).slice(0, 600).forEach(function (k) {
        if (k === "SourceFile" || /^(System|ExifTool):/.test(k)) return;
        var v = f[k];
        if (v && typeof v === "object") v = JSON.stringify(v);
        v = String(v);
        if (/^\(Binary data/.test(v)) return;
        lines.push(k + ": " + v.slice(0, 500));
      });
      lines.push("");
    });
    return lines.join("\n").trim();
  }

  // ---------- the bridge (browser only) ----------

  function client(WS, storage) {
    var ws = null, next = 1, waits = {}, listeners = [], hello = null, authed = false, lastBlock = null;
    function token() { try { return storage.getItem(KEY) || ""; } catch (e) { return ""; } }
    function keep(t) { try { if (t) storage.setItem(KEY, t); else storage.removeItem(KEY); } catch (e) {} }
    function fail(m, code) { var e = new Error(m); e.code = code || m; return e; }
    function emit(m) { listeners.forEach(function (f) { try { f(m); } catch (e) {} }); }
    function drop() {
      ws = null; authed = false; hello = null;
      Object.keys(waits).forEach(function (k) { waits[k].rej(fail("closed")); });
      waits = {};
      emit({ event: "closed" });
    }
    function cmd(o, ms) {
      if (!ws || ws.readyState !== 1) return Promise.reject(fail("closed"));
      var id = next++;
      return new Promise(function (res, rej) {
        var tm = setTimeout(function () { if (waits[id]) { delete waits[id]; rej(fail("timeout")); } }, ms || 10000);
        waits[id] = { res: function (j) { clearTimeout(tm); res(j); }, rej: function (e) { clearTimeout(tm); rej(e); } };
        ws.send(JSON.stringify(Object.assign({ id: id }, o)));
      });
    }
    function onMessage(m) {
      if (typeof m.data !== "string") { lastBlock = parseBlock(m.data); return; }
      var j;
      try { j = JSON.parse(m.data); } catch (e) { return; }
      if (!j || typeof j !== "object") return;
      if (j.event === "hello") { hello = j; return; }
      if (j.event) { emit(j); return; }
      var w = waits[j.id];
      if (!w) return;
      delete waits[j.id];
      if (j.ok) w.res(j); else w.rej(fail(String(j.error || "error"), typeof j.code === "string" ? j.code : ""));
    }
    // → "ok", "pair" (a code is needed) or "old" (a bridge before 0.18.0);
    // rejects ("nobridge") when no bridge answers
    function connect(ms) {
      if (ws && ws.readyState === 1 && authed) return Promise.resolve("ok");
      return new Promise(function (res, rej) {
        var sk, done = false;
        try { sk = new WS("ws://127.0.0.1:" + PORT + "/"); } catch (e) { rej(fail("nobridge")); return; }
        sk.binaryType = "arraybuffer";
        var timer = setTimeout(function () { if (!done) { done = true; try { sk.close(); } catch (e) {} rej(fail("nobridge")); } }, ms || 2500);
        sk.onopen = function () { ws = sk; };
        sk.onmessage = function (m) {
          onMessage(m);
          if (!done && hello) { done = true; clearTimeout(timer); res(); }
        };
        sk.onerror = function () { if (!done) { done = true; clearTimeout(timer); rej(fail("nobridge")); } };
        sk.onclose = function () { if (ws === sk) drop(); if (!done) { done = true; clearTimeout(timer); rej(fail("nobridge")); } };
      }).then(function () {
        if (!hello || hello.tools !== true) return "old";
        var tk = token();
        if (!tk) return "pair";
        return cmd({ op: "auth", token: tk }, 5000).then(function () { authed = true; return "ok"; },
          function () { keep(""); return "pair"; });
      });
    }
    function readBlock(job, output, offset, length) {
      lastBlock = null;
      return cmd({ op: "jobRead", job: job, output: output, offset: offset, length: length }, 60000).then(function (j) {
        var b = lastBlock;
        lastBlock = null;
        if (!b || b.offset !== offset || b.data.length !== j.length) throw fail("read");
        return { data: b.data.slice(), size: j.size };
      });
    }
    return {
      connect: connect,
      version: function () { return hello && typeof hello.version === "string" ? hello.version : ""; },
      pair: function () { return cmd({ op: "pair" }, 5000); },
      sendCode: function (code) {
        return cmd({ op: "pair", code: String(code).replace(/\D/g, "").slice(0, 6) }, 5000).then(function (j) { keep(j.token); authed = true; });
      },
      tools: function () { return cmd({ op: "tools" }, 20000).then(function (j) { return cleanTools(j.tools); }); },
      install: function (id) { return cmd({ op: "toolInstall", tool: id }, 10000); },
      start: function (action, inputs, options) {
        return cmd({ op: "jobStart", action: action, inputs: inputs, options: options }, 15000);
      },
      send: function (bytes) { if (!ws || ws.readyState !== 1) throw fail("closed"); ws.send(bytes); },
      read: readBlock,
      cancel: function (job) { return cmd({ op: "jobCancel", job: job }, 5000).then(null, function () {}); },
      closeJob: function (job) { return cmd({ op: "jobClose", job: job }, 5000).then(null, function () {}); },
      on: function (f) { listeners.push(f); return function () { listeners = listeners.filter(function (x) { return x !== f; }); }; },
      close: function () { if (ws) try { ws.close(); } catch (e) {} }
    };
  }

  // One job: files [{ name, blob }] (an .icc may come along for
  // image-cmyk) → [{ name, blob }] of the outputs (a report job gives
  // its text as { text }). onStep({ phase, pct }) for the progress line.
  // opts.signal: { cancelled } checked between blocks; .job is set.
  function run(cl, action, files, options, onStep, ctl) {
    ctl = ctl || {};
    var A = ACTIONS[action];
    if (!A) return Promise.reject(new Error("unknown action"));
    var job = 0, off = null, waitPut = null, ended = null;
    function step(p, pct) { try { if (onStep) onStep({ phase: p, pct: pct }); } catch (e) {} }
    var inputs = files.map(function (f, i) {
      var e = extOf(f.name);
      return { name: "in" + i + "." + e, size: f.blob.size };
    });
    if (inputs.some(function (x) { return !x.size || x.size > MAX_IN; })) return Promise.reject(Object.assign(new Error("size"), { code: "size" }));
    var finished = new Promise(function (res, rej) { ended = { res: res, rej: rej }; });
    finished.catch(function () {});
    off = cl.on(function (m) {
      if (!job || m.job !== job) { if (m.event === "closed") ended.rej(Object.assign(new Error("closed"), { code: "closed" })); return; }
      if (m.event === "jobPut" && waitPut) { var w = waitPut; waitPut = null; w(m); }
      else if (m.event === "jobProgress") step("work", typeof m.pct === "number" ? m.pct : null);
      else if (m.event === "jobDone") ended.res(m);
      else if (m.event === "jobError") ended.rej(Object.assign(new Error(String(m.error || m.code)), { code: String(m.code || "failed") }));
    });
    function put(i, at) {
      var f = files[i];
      if (ctl.cancelled) throw Object.assign(new Error("cancelled"), { code: "cancelled" });
      if (at >= f.blob.size) return i + 1 < files.length ? put(i + 1, 0) : null;
      return f.blob.slice(at, at + CHUNK).arrayBuffer().then(function (ab) {
        var got = new Promise(function (res) { waitPut = res; });
        cl.send(block(job, i, at, new Uint8Array(ab)));
        var total = files.reduce(function (s, x) { return s + x.blob.size; }, 0);
        var done = files.slice(0, i).reduce(function (s, x) { return s + x.blob.size; }, 0) + at + ab.byteLength;
        step("up", Math.round(done / total * 100));
        return Promise.race([got, finished.then(function () { return null; })]).then(function () { return put(i, at + ab.byteLength); });
      });
    }
    function fetchOut(o) {
      var parts = [], size = Math.min(o.size, MAX_OUT);
      function more(at) {
        if (at >= size) return null;
        return cl.read(job, o.name, at, Math.min(CHUNK, size - at)).then(function (b) {
          parts.push(b.data);
          step("down", Math.round((at + b.data.length) / size * 100));
          if (!b.data.length) return null;
          return more(at + b.data.length);
        });
      }
      return Promise.resolve(more(0)).then(function () { return new Blob(parts); });
    }
    return cl.start(action, inputs, cleanOptions(action, options)).then(function (j) {
      job = j.job;
      ctl.job = job;
      step("up", 0);
      return put(0, 0);
    }).then(function () {
      step("work", null);
      return finished;
    }).then(function (d) {
      var outs = (Array.isArray(d.outputs) ? d.outputs : []).filter(function (o) {
        return o && typeof o.name === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(o.name) && typeof o.size === "number";
      }).slice(0, 8);
      return outs.reduce(function (p, o) {
        return p.then(function (acc) { return fetchOut(o).then(function (b) { acc.push({ name: o.name, blob: b }); return acc; }); });
      }, Promise.resolve([])).then(function (acc) {
        if (A.out !== "report") return { files: acc, clean: d.clean };
        return (acc[0] ? acc[0].blob.text() : Promise.resolve("")).then(function (tx) {
          return { text: reportText(action, tx), clean: d.clean };
        });
      });
    }).then(function (r) {
      if (off) off();
      if (job) cl.closeJob(job);
      return r;
    }, function (e) {
      if (off) off();
      if (job) { if (ctl.cancelled) cl.cancel(job); cl.closeJob(job); }
      throw e;
    });
  }

  // ---------- strings ----------

  var STR = {
    en: {
      "title": "Programs on this computer",
      "close": "Close",
      "intro": "Heavier work for a program installed on this computer, through orOS Bridge. Your files go only to this computer, and orOS Bridge runs only its own fixed jobs.",
      "looking": "Looking for orOS Bridge…",
      "nobridge": "orOS Bridge is not running on this computer. It comes with installed orOS, orOS Portable and orOS USB; on another computer, install it from the Download page.",
      "old": "This orOS Bridge is too old for programs. Update it to version 0.18 or newer.",
      "pair": "Connect to orOS Bridge",
      "code": "The 6-digit code orOS Bridge shows",
      "codeok": "Connect",
      "badcode": "That code did not work. Try again.",
      "files": "{n} file(s): {names}",
      "pick": "What should happen?",
      "none": "No program here works on these files.",
      "found": "Installed",
      "missing": "Not installed",
      "install": "Install",
      "installing": "Installing {tool}…",
      "installFail": "It could not be installed. The guide says how to add it by hand.",
      "installSystem": "Install it from the Software Center, or as the guide says.",
      "guide": "Guide",
      "inside": "Without it: {what}",
      "go": "Start",
      "cancel": "Cancel",
      "up": "Sending {name}… {pct}%",
      "work": "Working on {name}…",
      "workPct": "Working on {name}… {pct}%",
      "down": "Getting the result… {pct}%",
      "done": "Done: {n} new file(s).",
      "saved": "Saved: {name}",
      "reportClean": "No problems found.",
      "reportIssues": "Problems found:",
      "err.notool": "The program is not on this computer any more.",
      "err.options": "orOS Bridge did not accept these choices.",
      "err.upload": "The file could not be sent.",
      "err.cancelled": "Cancelled.",
      "err.nostart": "The program would not start.",
      "err.timeout": "The program took too long and was stopped.",
      "err.failed": "The program could not finish this file.",
      "err.size": "Too big (or empty) for this job.",
      "err.closed": "orOS Bridge closed the connection.",
      "err.other": "Something went wrong.",
      "a.pdf-compress": "PDF for print or screen (Ghostscript)",
      "a.pdf-web": "PDF for fast web view (qpdf)",
      "a.pdf-check": "Check the PDF in depth (qpdf)",
      "a.image-convert": "Convert or resize the picture (ImageMagick)",
      "a.image-cmyk": "Picture in CMYK for print (ImageMagick)",
      "a.meta-read": "All hidden details of the file (ExifTool)",
      "a.ocr": "Read the text in the picture (Tesseract)",
      "a.media-convert": "Convert video or audio (FFmpeg)",
      "a.doc-convert": "Convert the document (Pandoc)",
      "a.blender-render": "Render the Blender scene (Blender)",
      "a.upscale-gpu": "Enlarge 4× on the graphics card (Real-ESRGAN)",
      "o.preset": "Quality",
      "o.format": "Format",
      "o.quality": "Quality (1–100)",
      "o.width": "Width in pixels (0 = as it is)",
      "o.lang": "Language",
      "o.height": "Height",
      "o.to": "To",
      "o.engine": "Render engine",
      "o.frame": "Frame",
      "o.model": "Kind of picture",
      "o.icc": "Profile for coated paper (FOGRA39, ISO Coated v2)",
      "v.ebook": "Screen and office printers (150 dpi)",
      "v.screen": "Smallest, screen only (72 dpi)",
      "v.printer": "Printer (300 dpi)",
      "v.prepress": "Print shop (300 dpi, colours kept)",
      "v.ell+eng": "Greek and English",
      "v.eng": "English",
      "v.ell": "Greek",
      "v.deu": "German",
      "v.ell+eng+deu": "Greek, English and German",
      "v.0": "As it is",
      "v.2160": "2160 (4K)",
      "v.1080": "1080",
      "v.720": "720",
      "v.480": "480",
      "v.realesrgan-x4plus": "Photo",
      "v.realesrgan-x4plus-anime": "Drawing or illustration",
      "v.CYCLES": "Cycles",
      "v.BLENDER_EEVEE_NEXT": "EEVEE",
      "v.BLENDER_WORKBENCH": "Workbench",
      "in.pdfSmall": "Files › Make PDF smaller",
      "in.pdfCheck": "Files › Check PDF",
      "in.image": "Photo Lab › Export, or Files › Make smaller",
      "in.cmyk": "Photo Lab › Export › CMYK JPG or TIFF",
      "in.meta": "Picture information in Files and Photo Lab",
      "in.ocr": "Scanner & PDF › Read the text",
      "in.media": "Montage and Studio export",
      "in.doc": "Writer opens and saves DOCX, ODT and Markdown",
      "in.render": "Mockups, in the browser",
      "in.upscale": "Photo Lab › Enlarge with AI",
      "sfx.print": "print",
      "sfx.web": "web",
      "sfx.copy": "copy",
      "sfx.cmyk": "cmyk",
      "sfx.text": "text",
      "sfx.render": "render",
      "sfx.4x": "4x"
    },
    el: {
      "title": "Προγράμματα σε αυτόν τον υπολογιστή",
      "close": "Κλείσιμο",
      "intro": "Πιο βαριά δουλειά για ένα πρόγραμμα εγκατεστημένο σε αυτόν τον υπολογιστή, μέσω του orOS Bridge. Τα αρχεία σου πηγαίνουν μόνο σε αυτόν τον υπολογιστή, και το orOS Bridge κάνει μόνο τις δικές του, σταθερές δουλειές.",
      "looking": "Αναζήτηση του orOS Bridge…",
      "nobridge": "Το orOS Bridge δεν τρέχει σε αυτόν τον υπολογιστή. Έρχεται με το εγκατεστημένο orOS, το orOS Portable και το orOS USB· σε άλλον υπολογιστή, εγκατάστησέ το από τη σελίδα Λήψη.",
      "old": "Αυτό το orOS Bridge είναι πολύ παλιό για προγράμματα. Ενημέρωσέ το στην έκδοση 0.18 ή νεότερη.",
      "pair": "Σύνδεση με το orOS Bridge",
      "code": "Ο 6ψήφιος κωδικός που δείχνει το orOS Bridge",
      "codeok": "Σύνδεση",
      "badcode": "Ο κωδικός δεν δούλεψε. Δοκίμασε ξανά.",
      "files": "{n} αρχεία: {names}",
      "pick": "Τι να γίνει;",
      "none": "Κανένα πρόγραμμα εδώ δεν δουλεύει με αυτά τα αρχεία.",
      "found": "Εγκατεστημένο",
      "missing": "Δεν είναι εγκατεστημένο",
      "install": "Εγκατάσταση",
      "installing": "Εγκατάσταση: {tool}…",
      "installFail": "Δεν έγινε η εγκατάσταση. Ο οδηγός λέει πώς να το προσθέσεις με το χέρι.",
      "installSystem": "Εγκατάστησέ το από το Κέντρο λογισμικού, ή όπως λέει ο οδηγός.",
      "guide": "Οδηγός",
      "inside": "Χωρίς αυτό: {what}",
      "go": "Έναρξη",
      "cancel": "Ακύρωση",
      "up": "Αποστολή: {name}… {pct}%",
      "work": "Επεξεργασία: {name}…",
      "workPct": "Επεξεργασία: {name}… {pct}%",
      "down": "Λήψη αποτελέσματος… {pct}%",
      "done": "Έτοιμο: {n} νέα αρχεία.",
      "saved": "Αποθηκεύτηκε: {name}",
      "reportClean": "Δεν βρέθηκε πρόβλημα.",
      "reportIssues": "Βρέθηκαν προβλήματα:",
      "err.notool": "Το πρόγραμμα δεν υπάρχει πια σε αυτόν τον υπολογιστή.",
      "err.options": "Το orOS Bridge δεν δέχτηκε αυτές τις επιλογές.",
      "err.upload": "Το αρχείο δεν στάλθηκε.",
      "err.cancelled": "Ακυρώθηκε.",
      "err.nostart": "Το πρόγραμμα δεν ξεκίνησε.",
      "err.timeout": "Το πρόγραμμα άργησε πολύ και σταμάτησε.",
      "err.failed": "Το πρόγραμμα δεν τελείωσε αυτό το αρχείο.",
      "err.size": "Πολύ μεγάλο (ή άδειο) για αυτή τη δουλειά.",
      "err.closed": "Το orOS Bridge έκλεισε τη σύνδεση.",
      "err.other": "Κάτι πήγε στραβά.",
      "a.pdf-compress": "PDF για εκτύπωση ή οθόνη (Ghostscript)",
      "a.pdf-web": "PDF για γρήγορη προβολή στο web (qpdf)",
      "a.pdf-check": "Σε βάθος έλεγχος του PDF (qpdf)",
      "a.image-convert": "Μετατροπή ή αλλαγή μεγέθους εικόνας (ImageMagick)",
      "a.image-cmyk": "Εικόνα σε CMYK για εκτύπωση (ImageMagick)",
      "a.meta-read": "Όλα τα κρυφά στοιχεία του αρχείου (ExifTool)",
      "a.ocr": "Ανάγνωση του κειμένου της εικόνας (Tesseract)",
      "a.media-convert": "Μετατροπή βίντεο ή ήχου (FFmpeg)",
      "a.doc-convert": "Μετατροπή του εγγράφου (Pandoc)",
      "a.blender-render": "Απόδοση της σκηνής Blender (Blender)",
      "a.upscale-gpu": "Μεγέθυνση 4× στην κάρτα γραφικών (Real-ESRGAN)",
      "o.preset": "Ποιότητα",
      "o.format": "Μορφή",
      "o.quality": "Ποιότητα (1–100)",
      "o.width": "Πλάτος σε pixel (0 = όπως είναι)",
      "o.lang": "Γλώσσα",
      "o.height": "Ύψος",
      "o.to": "Σε",
      "o.engine": "Μηχανή απόδοσης",
      "o.frame": "Καρέ",
      "o.model": "Είδος εικόνας",
      "o.icc": "Προφίλ για χαρτί με επίστρωση (FOGRA39, ISO Coated v2)",
      "v.ebook": "Οθόνη και εκτυπωτές γραφείου (150 dpi)",
      "v.screen": "Το μικρότερο, μόνο για οθόνη (72 dpi)",
      "v.printer": "Εκτυπωτής (300 dpi)",
      "v.prepress": "Τυπογραφείο (300 dpi, με τα χρώματα)",
      "v.ell+eng": "Ελληνικά και Αγγλικά",
      "v.eng": "Αγγλικά",
      "v.ell": "Ελληνικά",
      "v.deu": "Γερμανικά",
      "v.ell+eng+deu": "Ελληνικά, Αγγλικά και Γερμανικά",
      "v.0": "Όπως είναι",
      "v.2160": "2160 (4K)",
      "v.1080": "1080",
      "v.720": "720",
      "v.480": "480",
      "v.realesrgan-x4plus": "Φωτογραφία",
      "v.realesrgan-x4plus-anime": "Σχέδιο ή εικονογράφηση",
      "v.CYCLES": "Cycles",
      "v.BLENDER_EEVEE_NEXT": "EEVEE",
      "v.BLENDER_WORKBENCH": "Workbench",
      "in.pdfSmall": "Αρχεία › Μικρότερο PDF",
      "in.pdfCheck": "Αρχεία › Έλεγχος PDF",
      "in.image": "Photo Lab › Εξαγωγή, ή Αρχεία › Μικρότερο",
      "in.cmyk": "Photo Lab › Εξαγωγή › CMYK JPG ή TIFF",
      "in.meta": "Στοιχεία εικόνας στα Αρχεία και στο Photo Lab",
      "in.ocr": "Σαρωτής & PDF › Ανάγνωση του κειμένου",
      "in.media": "Εξαγωγή από Montage και Studio",
      "in.doc": "Ο Writer ανοίγει και αποθηκεύει DOCX, ODT και Markdown",
      "in.render": "Mockups, μέσα στον browser",
      "in.upscale": "Photo Lab › Μεγέθυνση με AI",
      "sfx.print": "εκτύπωση",
      "sfx.web": "web",
      "sfx.copy": "αντίγραφο",
      "sfx.cmyk": "cmyk",
      "sfx.text": "κείμενο",
      "sfx.render": "απόδοση",
      "sfx.4x": "4x"
    }
  };

  // ---------- the dialog ----------

  var CSS = [
    ".oros-lt-dlg{margin:auto;border:1px solid var(--line,var(--border,#2e2c28));border-radius:14px;padding:0;",
    "background:var(--panel,var(--panel-bg,#1b1a18));color:var(--fg,var(--text,#e8e6e3));",
    "width:min(460px,calc(100vw - 24px));max-height:calc(100dvh - 24px);font:inherit}",
    ".oros-lt-dlg::backdrop{background:rgba(0,0,0,.5)}",
    ".oros-lt-box{padding:14px 16px 16px;overflow:auto;max-height:calc(100dvh - 26px)}",
    ".oros-lt-head{display:flex;align-items:center;gap:8px;margin-bottom:4px}",
    ".oros-lt-head h3{flex:1;font-size:1.05em;margin:0}",
    ".oros-lt-note{font-size:.85em;color:var(--muted,var(--text-dim,#9aa4b0));margin:4px 0 10px;line-height:1.4}",
    ".oros-lt-row{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;min-height:44px;padding:8px 10px;margin:0 0 6px;",
    "border:1px solid var(--line,var(--border,#2e2c28));border-radius:10px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}",
    ".oros-lt-row[aria-pressed=true]{border-color:var(--accent,#d4af37);background:var(--accent-soft,rgba(212,175,55,.15))}",
    ".oros-lt-row:focus-visible,.oros-lt-x:focus-visible,.oros-lt-btn:focus-visible{outline:2px solid var(--accent,#d4af37);outline-offset:2px}",
    ".oros-lt-sub{font-size:.82em;color:var(--muted,var(--text-dim,#9aa4b0))}",
    ".oros-lt-x{min-width:44px;min-height:44px;border:0;background:transparent;color:inherit;font:inherit;font-size:1.1em;cursor:pointer}",
    ".oros-lt-field{display:flex;flex-direction:column;gap:4px;margin:0 0 10px;font-size:.9em}",
    ".oros-lt-field select,.oros-lt-field input[type=number],.oros-lt-code input{min-height:40px;padding:0 10px;border-radius:10px;",
    "border:1px solid var(--line,var(--border,#2e2c28));background:var(--bg,transparent);color:inherit;font:inherit}",
    ".oros-lt-check{display:flex;gap:8px;align-items:center;min-height:40px;font-size:.9em;margin:0 0 10px}",
    ".oros-lt-bar{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;margin-top:12px}",
    ".oros-lt-btn{min-height:44px;padding:0 16px;border-radius:10px;border:1px solid var(--line,var(--border,#2e2c28));",
    "background:transparent;color:inherit;font:inherit;cursor:pointer}",
    ".oros-lt-btn.primary{background:var(--accent,#d4af37);border-color:var(--accent,#d4af37);color:var(--on-accent,#141210)}",
    ".oros-lt-btn[disabled]{opacity:.5;cursor:default}",
    ".oros-lt-code{display:flex;gap:8px;margin:0 0 6px}",
    ".oros-lt-code input{flex:1;min-width:0;letter-spacing:.2em}",
    ".oros-lt-status{min-height:1.4em;font-size:.9em;margin:8px 0 0;white-space:pre-wrap;overflow-wrap:anywhere}",
    ".oros-lt-report{max-height:40vh;overflow:auto;font:12px/1.45 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;",
    "background:rgba(127,127,127,.08);border-radius:8px;padding:8px;margin:6px 0 0}"
  ].join("");

  // o: { doc, files: [{ name, blob }], lang, only: [actions], save(name,
  // blob, src) → Promise<name>, inside(key) (opens the way inside orOS),
  // guide(toolId) }. Returns a Promise that settles when it closes.
  function dialog(o) {
    var doc = o.doc || root.document, win = doc.defaultView;
    var I = root.orosI18n, LANG = o.lang === "el" ? "el" : (I && I.lang() !== "el" ? I.lang() : (o.lang || "en"));
    var S0 = STR[LANG] || (I ? I.table(STR, "localtools", LANG) : STR.en);
    function t(k, p) {
      var s = S0[k] || STR.en[k] || k;
      if (p) Object.keys(p).forEach(function (x) { s = s.split("{" + x + "}").join(String(p[x])); });
      return s;
    }
    function el(tag, cls, text) {
      var e = doc.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    }
    if (!doc.getElementById("oros-lt-css")) {
      var st = el("style");
      st.id = "oros-lt-css";
      st.textContent = CSS;
      doc.head.appendChild(st);
    }
    var store = null;
    try { store = win.localStorage; } catch (e) {}
    var files = (o.files || []).slice(0, 50);
    var acts = actionsFor(files.map(function (f) { return f.name; }), o.only);
    var cl = client(win.WebSocket, store);
    var state = "looking", tools = {}, chosen = acts[0] || "", opts = {}, useIcc = true;
    var busy = false, ctl = null, status = "", report = "", errMsg = "", installing = "";

    var dlg = el("dialog", "oros-lt-dlg");
    dlg.setAttribute("aria-label", t("title"));
    var box = el("div", "oros-lt-box");
    dlg.appendChild(box);
    doc.body.appendChild(dlg);

    function guideBtn(id) {
      var g = el("button", "oros-lt-btn", t("guide"));
      g.type = "button";
      g.addEventListener("click", function () { if (o.guide) o.guide(id); });
      return g;
    }
    function field(label, ctrl) {
      var l = el("label", "oros-lt-field");
      l.appendChild(el("span", null, label));
      l.appendChild(ctrl);
      return l;
    }
    function optionsFor(a) {
      var A = ACTIONS[a], wrap = el("div");
      var cur = cleanOptions(a, opts[a]);
      opts[a] = cur;
      Object.keys(A.opts).forEach(function (k) {
        var spec = A.opts[k];
        if (Array.isArray(spec)) {
          var s = el("select");
          spec.forEach(function (v) {
            var op = el("option", null, S0["v." + v] || STR.en["v." + v] || String(v).toUpperCase());
            op.value = String(v);
            if (String(cur[k]) === String(v)) op.selected = true;
            s.appendChild(op);
          });
          s.addEventListener("change", function () { opts[a][k] = typeof spec[0] === "number" ? Number(s.value) : s.value; });
          wrap.appendChild(field(t("o." + k), s));
        } else {
          var n = el("input");
          n.type = "number"; n.min = spec.min; n.max = spec.max; n.step = 1; n.value = cur[k];
          n.addEventListener("change", function () { opts[a][k] = parseInt(n.value, 10); });
          wrap.appendChild(field(t("o." + k), n));
        }
      });
      if (A.icc) {
        var c = el("label", "oros-lt-check"), cb = el("input");
        cb.type = "checkbox"; cb.checked = useIcc;
        cb.addEventListener("change", function () { useIcc = cb.checked; });
        c.appendChild(cb);
        c.appendChild(el("span", null, t("o.icc")));
        wrap.appendChild(c);
      }
      return wrap;
    }

    function render() {
      box.textContent = "";
      var head = el("div", "oros-lt-head");
      head.appendChild(el("h3", null, t("title")));
      var x = el("button", "oros-lt-x", "✕");
      x.type = "button";
      x.setAttribute("aria-label", t("close"));
      x.addEventListener("click", close);
      head.appendChild(x);
      box.appendChild(head);
      box.appendChild(el("p", "oros-lt-note", t("intro")));
      var names = files.map(function (f) { return f.name; });
      box.appendChild(el("p", "oros-lt-sub", t("files", { n: files.length, names: names.slice(0, 3).join(", ") + (names.length > 3 ? "…" : "") })));
      if (!acts.length) { box.appendChild(el("p", "oros-lt-note", t("none"))); return; }

      if (state === "looking") { box.appendChild(el("p", "oros-lt-status", t("looking"))); }
      else if (state === "nobridge" || state === "old") {
        box.appendChild(el("p", "oros-lt-status", t(state)));
      } else if (state === "pair") {
        var pb = el("button", "oros-lt-btn primary", t("pair"));
        pb.type = "button";
        pb.addEventListener("click", function () {
          cl.pair().then(function () { state = "code"; errMsg = ""; render(); }, function () { state = "nobridge"; render(); });
        });
        box.appendChild(pb);
      } else if (state === "code") {
        var f = el("form", "oros-lt-code"), inp = el("input");
        inp.inputMode = "numeric"; inp.autocomplete = "one-time-code"; inp.maxLength = 6;
        inp.setAttribute("aria-label", t("code")); inp.placeholder = t("code");
        var ok = el("button", "oros-lt-btn primary", t("codeok"));
        ok.type = "submit";
        f.appendChild(inp); f.appendChild(ok);
        f.addEventListener("submit", function (ev) {
          ev.preventDefault();
          cl.sendCode(inp.value).then(look, function () { errMsg = t("badcode"); render(); });
        });
        box.appendChild(f);
        setTimeout(function () { try { inp.focus(); } catch (e) {} }, 0);
      }

      // the jobs, always listed, so the way inside orOS shows too
      box.appendChild(el("p", "oros-lt-sub", t("pick")));
      acts.forEach(function (a) {
        var A = ACTIONS[a], tl = tools[A.tool];
        var b = el("button", "oros-lt-row");
        b.type = "button";
        b.setAttribute("aria-pressed", a === chosen ? "true" : "false");
        b.appendChild(el("span", null, t("a." + a)));
        var sub = state === "ok" ? (tl && tl.found ? t("found") + (tl.version ? " · " + tl.version : "") : t("missing")) + " · " : "";
        b.appendChild(el("span", "oros-lt-sub", sub + t("inside", { what: t("in." + A.inside) })));
        b.disabled = busy;
        b.addEventListener("click", function () { chosen = a; report = ""; status = ""; render(); });
        box.appendChild(b);
      });

      var A2 = ACTIONS[chosen], tl2 = tools[A2.tool], bar = el("div", "oros-lt-bar");
      if (state === "ok" && tl2 && tl2.found) box.appendChild(optionsFor(chosen));
      if (state === "ok" && !(tl2 && tl2.found)) {
        if (tl2 && tl2.install === "bridge" && !installing) {
          var ib = el("button", "oros-lt-btn primary", t("install"));
          ib.type = "button";
          ib.addEventListener("click", function () { install(A2.tool); });
          bar.appendChild(ib);
        } else if (!installing) {
          box.appendChild(el("p", "oros-lt-note", t("installSystem")));
        }
      }
      bar.appendChild(guideBtn(A2.tool));
      if (o.inside) {
        var inb = el("button", "oros-lt-btn", t("in." + A2.inside));
        inb.type = "button";
        inb.disabled = busy;
        inb.addEventListener("click", function () { close(); o.inside(A2.inside, files); });
        bar.appendChild(inb);
      }
      if (busy) {
        var cb2 = el("button", "oros-lt-btn", t("cancel"));
        cb2.type = "button";
        cb2.addEventListener("click", function () { if (ctl) ctl.cancelled = true; });
        bar.appendChild(cb2);
      } else if (state === "ok" && tl2 && tl2.found) {
        var go = el("button", "oros-lt-btn primary", t("go"));
        go.type = "button";
        go.addEventListener("click", start);
        bar.appendChild(go);
      }
      box.appendChild(bar);
      var sl = el("p", "oros-lt-status", errMsg || status);
      sl.setAttribute("role", "status");
      box.appendChild(sl);
      if (report) box.appendChild(el("pre", "oros-lt-report", report));
    }

    function look() {
      errMsg = "";
      cl.tools().then(function (m) { tools = m; state = "ok"; render(); }, function () { state = "nobridge"; render(); });
    }
    function install(id) {
      installing = id;
      status = t("installing", { tool: id });
      render();
      var off = cl.on(function (m) {
        if (m.tool !== id) return;
        if (m.event === "toolProgress" && typeof m.line === "string") { status = t("installing", { tool: id }) + "\n" + m.line.slice(0, 200); render(); }
        if (m.event === "toolDone") {
          off();
          installing = "";
          status = m.ok ? "" : t("installFail");
          look();
        }
      });
      cl.install(id).then(null, function () { off(); installing = ""; status = t("installFail"); render(); });
    }
    function errText(e) {
      var c = e && e.code;
      return S0["err." + c] || STR.en["err." + c] ? t("err." + c) : t("err.other");
    }
    function iccFile() {
      return fetch(new URL("vendor/icc/ISOcoated_v2_eci.icc", SELF_BASE).href).then(function (r) {
        if (!r.ok) throw new Error("icc");
        return r.blob();
      }).then(function (b) { return { name: "profile.icc", blob: b }; });
    }
    function start() {
      var a = chosen, A = ACTIONS[a], made = 0, texts = [];
      busy = true; report = ""; errMsg = ""; ctl = { cancelled: false };
      render();
      var icc = A.icc && useIcc ? iccFile().catch(function () { return null; }) : Promise.resolve(null);
      icc.then(function (prof) {
        return files.reduce(function (p, f) {
          return p.then(function () {
            if (ctl.cancelled) throw Object.assign(new Error("cancelled"), { code: "cancelled" });
            var ins = [f].concat(prof ? [prof] : []);
            return run(cl, a, ins, opts[a], function (s) {
              if (s.phase === "up") status = t("up", { name: f.name, pct: s.pct || 0 });
              else if (s.phase === "work") status = s.pct == null ? t("work", { name: f.name }) : t("workPct", { name: f.name, pct: Math.round(s.pct) });
              else status = t("down", { pct: s.pct || 0 });
              var sl = box.querySelector(".oros-lt-status");
              if (sl) sl.textContent = status;
            }, ctl).then(function (r) {
              if (A.out === "report") {
                var body = r.text || "";
                if (a === "pdf-check") body = (r.clean ? t("reportClean") : t("reportIssues")) + "\n" + body;
                texts.push((files.length > 1 ? f.name + "\n" : "") + body);
                return null;
              }
              return r.files.reduce(function (q, out) {
                return q.then(function () {
                  return Promise.resolve(o.save(outName(f.name, a, out.name, t("sfx." + A.sfx)), out.blob, f)).then(function () { made++; });
                });
              }, Promise.resolve());
            });
          });
        }, Promise.resolve());
      }).then(function () {
        busy = false;
        report = texts.join("\n\n");
        status = A.out === "report" ? "" : t("done", { n: made });
        render();
      }, function (e) {
        busy = false;
        report = texts.join("\n\n");
        errMsg = errText(e) + (made ? " " + t("done", { n: made }) : "");
        render();
      });
    }

    var settle;
    var closed = new Promise(function (res) { settle = res; });
    function close() {
      if (ctl) ctl.cancelled = true;
      try { dlg.close(); } catch (e) {}
      if (dlg.parentNode) dlg.parentNode.removeChild(dlg);
      cl.close();
      settle();
    }
    dlg.addEventListener("cancel", function (ev) { ev.preventDefault(); if (!busy) close(); });
    render();
    try { dlg.showModal(); } catch (e) { dlg.setAttribute("open", ""); }
    if (acts.length) {
      cl.connect().then(function (r) {
        if (r === "ok") look();
        else { state = r; render(); }
      }, function () { state = "nobridge"; render(); });
    }
    return closed;
  }

  // Where this file lives (for vendor/icc), from any app folder.
  var SELF_BASE = (function () {
    try {
      var s = root.document && root.document.currentScript;
      if (s && s.src) return new URL(".", s.src).href;
      return new URL("../", root.location.href).href;
    } catch (e) { return ""; }
  })();

  var api = {
    PORT: PORT, KEY: KEY, CHUNK: CHUNK, TOOLS: TOOLS, ACTIONS: ACTIONS, STR: STR,
    extOf: extOf, actionsFor: actionsFor, cleanOptions: cleanOptions, cleanTools: cleanTools,
    block: block, parseBlock: parseBlock, outName: outName, reportText: reportText,
    client: client, run: run, dialog: dialog
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OrosLocalTools = api;
})(typeof window !== "undefined" ? window : this);
