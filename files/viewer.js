// ============================================================
// orOS Files — viewer.js: the built-in Preview for every file
// (OPEN-ALL, Chris 2026-12-20 «Όλα τα αρχεία … πρέπει να μπορούν να
// ανοίξουν και για απλή προβολή/αναπαραγωγή εντός του orOS»).
// ------------------------------------------------------------
// A double click in Files opens the Preview; the editors (Montage,
// Music, Photo Lab, Writer …) stay under "Open with…" unless the
// person picked one as the default for the type (Settings › Default
// apps). The Preview never copies, imports or changes the file, and
// nothing from a file ever runs.
//
// V1: video and sound.  V2: pictures.  V3: documents.
//   kind(name)            "video" | "audio" | "image" | "book" | "document"
//                         | "sheet" | "slides" | "archive" | "font" | "model"
//                         (3D-1) | ""
//   decodeText(bytes, lang)  = decodeSubs: UTF-8, else the old code page
//   imageWay(name)        how a picture is shown: "native" (the browser,
//                         SVG too, in an <img> where no script runs),
//                         "heic" (libheif in heic-worker.js), "tiff"
//                         (decodeTiff below), "raw" (Photo Lab's raw.js),
//                         "psd" (Photo Lab's psd.js, the merged picture)
//   decodeTiff(bytes)     → Promise<{ w, h, data RGBA }> (baseline TIFF:
//                         none, PackBits, LZW, Deflate; strips or tiles;
//                         1/8/16-bit grey, RGB(A), palette, CMYK)
//   imageView(opts)       the picture viewer (DOM): see below
//   subsFor(name, names)  the subtitle files next to a video:
//                         movie.srt, movie.vtt, movie.el.srt … →
//                         [{ name, lang }] (same stem, best first)
//   decodeSubs(bytes, lang) the text of a subtitle file: UTF-8, else
//                         the old Windows code page (Greek 1253 for
//                         Greek, else 1252), the usual .srt from the web
//   toVtt(text, ext)      WebVTT for a <track> (.srt converted)
//   playlist(names, name) the sound files of a folder, in name order,
//                         and where name is in it
//   clock(sec)            "1:05", "1:02:03"
//   player(opts)          the player (DOM): see below
// UMD: window.OrosViewer, or module.exports in Node (pure parts).
// ============================================================
(function (root) {
  "use strict";

  var VIDEO = ["mp4", "m4v", "webm", "mov", "mkv", "ogv", "avi", "wmv", "flv", "3gp", "3g2", "m2ts", "mpg", "mpeg", "vob", "asf"];
  var AUDIO = ["mp3", "m4a", "m4b", "aac", "ogg", "oga", "opus", "flac", "wav", "wave", "weba", "wma", "aif", "aiff", "amr", "ac3", "mka"];
  var IMAGE = ["png", "jpg", "jpeg", "jfif", "pjpeg", "gif", "webp", "bmp", "ico", "cur", "avif", "apng", "svg"];
  var HEIC = ["heic", "heif", "hif"];
  var TIFF = ["tif", "tiff"];
  var RAW = ["dng", "cr2", "cr3", "crw", "nef", "nrw", "arw", "srf", "sr2", "orf", "raf", "rw2", "rwl", "pef", "srw", "x3f", "3fr", "fff", "iiq", "erf", "kdc", "dcr", "mrw", "mos", "mef"];
  var PSD = ["psd", "psb"];
  var PICTURES = IMAGE.concat(HEIC, TIFF, RAW, PSD);
  // V3: documents. Books and PDF read in Library without being added
  // (its preview); the others show read-only in Files (files/docview.js).
  var BOOK = ["pdf", "epub", "fb2", "cbz", "cbr"];
  var DOCUMENT = ["docx", "odt", "rtf"];
  var SHEET = ["xlsx", "xlsm", "xls", "ods", "csv", "tsv"];
  var DECK = ["pptx", "odp"];
  // OPEN-ALL V4: archives (ZIP itself, the rest through libarchive) and fonts
  var ARCHIVE = ["zip", "7z", "rar", "tar", "tgz", "gz", "tbz", "tbz2", "bz2", "txz", "xz"];
  var FONT = ["ttf", "otf", "woff", "woff2"];
  var MODEL = ["stl", "obj", "3mf", "glb", "gltf"];     // 3D-1 (files/model3d.js)
  var SUB_EXT = ["vtt", "srt"];
  var SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

  function extOf(name) {
    var m = /\.([a-z0-9]{1,8})$/i.exec(String(name || ""));
    return m ? m[1].toLowerCase() : "";
  }
  function stem(name) {
    var s = String(name || ""), d = s.lastIndexOf(".");
    return d > 0 ? s.slice(0, d) : s;
  }
  function kind(name) {
    var x = extOf(name);
    if (!x) return "";
    if (VIDEO.indexOf(x) !== -1) return "video";
    if (AUDIO.indexOf(x) !== -1) return "audio";
    if (PICTURES.indexOf(x) !== -1) return "image";
    if (BOOK.indexOf(x) !== -1 || /\.fb2\.zip$/i.test(String(name))) return "book";
    if (DOCUMENT.indexOf(x) !== -1) return "document";
    if (SHEET.indexOf(x) !== -1) return "sheet";
    if (DECK.indexOf(x) !== -1) return "slides";
    if (ARCHIVE.indexOf(x) !== -1) return "archive";
    if (FONT.indexOf(x) !== -1) return "font";
    if (MODEL.indexOf(x) !== -1) return "model";
    return "";
  }
  function imageWay(name) {
    var x = extOf(name);
    if (IMAGE.indexOf(x) !== -1) return "native";
    if (HEIC.indexOf(x) !== -1) return "heic";
    if (TIFF.indexOf(x) !== -1) return "tiff";
    if (RAW.indexOf(x) !== -1) return "raw";
    if (PSD.indexOf(x) !== -1) return "psd";
    return "";
  }
  // The pictures of a folder in name order, and where name is in it.
  function gallery(names, name) {
    var list = (names || []).filter(function (n) { return kind(n) === "image"; }).slice().sort(cmpNames);
    return { list: list, at: list.indexOf(name) };
  }

  // ---------- TIFF (baseline, no JPEG-in-TIFF) ----------
  // Every offset and count is checked against the file; at most
  // maxPixels (default 100 MP) are allocated. Rejects Error("tiff"),
  // "tiff-big" or "tiff-kind" (a compression or layout not read here).
  function decodeTiff(bytes, maxPixels) {
    return new Promise(function (ok) { ok(); }).then(function () {
      var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      if (b.length < 8) throw new Error("tiff");
      var le = b[0] === 0x49 && b[1] === 0x49;
      if (!le && !(b[0] === 0x4d && b[1] === 0x4d)) throw new Error("tiff");
      function u16(o) { if (o + 2 > b.length) throw new Error("tiff"); return le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]; }
      function u32(o) {
        if (o + 4 > b.length) throw new Error("tiff");
        return le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 16777216 : b[o] * 16777216 + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);
      }
      if (u16(2) !== 42) throw new Error("tiff");
      var off = u32(4), n = u16(off), tags = {};
      if (n > 1000) throw new Error("tiff");
      var SZ = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 16: 8 };
      for (var k = 0; k < n; k++) {
        var e = off + 2 + k * 12, tag = u16(e), type = u16(e + 2), cnt = u32(e + 4), sz = SZ[type];
        if (!sz || cnt > 1e7) continue;
        var at = sz * cnt <= 4 ? e + 8 : u32(e + 8);
        if (at + sz * cnt > b.length) continue;
        var vals = [];
        for (var i = 0; i < cnt && i < 1e6; i++) {
          var o = at + i * sz;
          vals.push(type === 3 || type === 8 ? u16(o) : type === 4 || type === 9 ? u32(o) : type === 16 ? u32(le ? o : o + 4) : b[o]);
        }
        tags[tag] = vals;
      }
      function one(t, d) { return tags[t] && tags[t].length ? tags[t][0] : d; }
      var w = one(256, 0), h = one(257, 0);
      if (!w || !h) throw new Error("tiff");
      if (w * h > (maxPixels || 100e6)) throw new Error("tiff-big");
      var spp = one(277, 1), bps = one(258, 1), comp = one(259, 1), photo = one(262, spp >= 3 ? 2 : 1);
      var planar = one(284, 1), pred = one(317, 1), fmt = one(339, 1);
      if (planar !== 1 && spp > 1) throw new Error("tiff-kind");
      if ([1, 8, 16].indexOf(bps) === -1 || fmt === 3) throw new Error("tiff-kind");
      if ([1, 5, 8, 32946, 32773].indexOf(comp) === -1) throw new Error("tiff-kind");
      if (bps === 1 && spp !== 1) throw new Error("tiff-kind");
      var tiled = !!tags[324], tw = tiled ? one(322, 0) : w, th = tiled ? one(323, 0) : Math.min(h, one(278, h) || h);
      var offs = tiled ? tags[324] : tags[273], cnts = tiled ? tags[325] : tags[279];
      if (!offs || !offs.length || !tw || !th) throw new Error("tiff");
      var bpp = bps === 1 ? 0 : spp * bps / 8;
      var rowBytes = bps === 1 ? Math.ceil(tw / 8) : tw * bpp;
      var out = new Uint8ClampedArray(w * h * 4);
      var across = tiled ? Math.ceil(w / tw) : 1;
      var map = tags[320], extra = (tags[338] || []).length;
      var chunks = offs.map(function (o2, i) {
        var c = cnts && cnts[i] != null ? cnts[i] : b.length - o2;
        if (o2 + c > b.length) c = Math.max(0, b.length - o2);
        return b.subarray(o2, o2 + c);
      });
      return chunks.reduce(function (p, raw, ci) {
        return p.then(function () {
          return unpack(raw, comp, rowBytes * th).then(function (d) {
            if (pred === 2) unpredict(d, rowBytes, th, bps === 16 ? spp * 2 : spp, bps === 16, le);
            var x0 = tiled ? (ci % across) * tw : 0, y0 = tiled ? Math.floor(ci / across) * th : ci * th;
            for (var y = 0; y < th && y0 + y < h; y++) {
              var r = y * rowBytes;
              for (var x = 0; x < tw && x0 + x < w; x++) {
                var q = ((y0 + y) * w + x0 + x) * 4, R, G, B, A = 255;
                if (bps === 1) {
                  var bit = (d[r + (x >> 3)] >> (7 - (x & 7))) & 1;
                  R = G = B = (photo === 0 ? !bit : bit) ? 255 : 0;
                } else {
                  var s0 = r + x * bpp;
                  var v = function (c) { return bps === 16 ? (le ? d[s0 + c * 2 + 1] : d[s0 + c * 2]) : d[s0 + c]; };
                  if (photo === 3 && map) {
                    var ix = bps === 16 ? (le ? d[s0] | (d[s0 + 1] << 8) : (d[s0] << 8) | d[s0 + 1]) : d[s0], nc = map.length / 3;
                    R = map[ix] >> 8; G = map[nc + ix] >> 8; B = map[2 * nc + ix] >> 8;
                  } else if (photo === 5 && spp >= 4) {
                    var K = 255 - v(3);
                    R = (255 - v(0)) * K / 255; G = (255 - v(1)) * K / 255; B = (255 - v(2)) * K / 255;
                  } else if (spp >= 3) {
                    R = v(0); G = v(1); B = v(2);
                    if (spp >= 4 && extra) A = v(3);
                  } else {
                    R = G = B = photo === 0 ? 255 - v(0) : v(0);
                    if (spp === 2 && extra) A = v(1);
                  }
                }
                out[q] = R; out[q + 1] = G; out[q + 2] = B; out[q + 3] = A;
              }
            }
          });
        });
      }, Promise.resolve()).then(function () { return { w: w, h: h, data: out }; });
    });
  }
  function unpack(raw, comp, want) {
    if (comp === 1) return Promise.resolve(raw);
    if (comp === 32773) return Promise.resolve(packBits(raw, want));
    if (comp === 5) return Promise.resolve(lzw(raw, want));
    if (typeof DecompressionStream !== "function") return Promise.reject(new Error("tiff-kind"));
    var ds = new DecompressionStream("deflate");
    var blob = new Blob([raw]);
    return new Response(blob.stream().pipeThrough(ds)).arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
  }
  function packBits(src, want) {
    var out = new Uint8Array(want), o = 0, i = 0;
    while (i < src.length && o < want) {
      var n = src[i++];
      if (n < 128) { for (var k = 0; k <= n && i < src.length && o < want; k++) out[o++] = src[i++]; }
      else if (n > 128) { var v = src[i++]; for (var j = 0; j < 257 - n && o < want; j++) out[o++] = v; }
    }
    return out;
  }
  // TIFF LZW: MSB first, 9–12 bits, Clear 256, EOI 257, early change.
  function lzw(src, want) {
    var out = new Uint8Array(want), o = 0;
    var dict = [], width = 9, pos = 0, total = src.length * 8, prev = null;
    function reset() { dict = []; for (var i = 0; i < 256; i++) dict[i] = [i]; dict[256] = null; dict[257] = null; width = 9; }
    function read() {
      if (pos + width > total) return 257;
      var v = 0;
      for (var i = 0; i < width; i++) { v = (v << 1) | ((src[(pos + i) >> 3] >> (7 - ((pos + i) & 7))) & 1); }
      pos += width;
      return v;
    }
    reset();
    for (;;) {
      var c = read();
      if (c === 257) break;
      if (c === 256) { reset(); prev = null; continue; }
      var entry;
      if (c < dict.length && dict[c]) entry = dict[c];
      else if (prev && c === dict.length) entry = prev.concat(prev[0]);
      else break;
      for (var k = 0; k < entry.length && o < want; k++) out[o++] = entry[k];
      if (prev) dict.push(prev.concat(entry[0]));
      prev = entry;
      if (dict.length + 1 >= (1 << width) && width < 12) width++;
      if (o >= want) break;
    }
    return out;
  }
  function unpredict(d, rowBytes, rows, step, wide, le) {
    for (var y = 0; y < rows; y++) {
      var r = y * rowBytes;
      if (!wide) { for (var i = step; i < rowBytes; i++) d[r + i] = (d[r + i] + d[r + i - step]) & 255; }
      else {
        for (var j = step; j + 1 < rowBytes; j += 2) {
          var a = le ? d[r + j] | (d[r + j + 1] << 8) : (d[r + j] << 8) | d[r + j + 1];
          var p = le ? d[r + j - step] | (d[r + j - step + 1] << 8) : (d[r + j - step] << 8) | d[r + j - step + 1];
          var v = (a + p) & 0xffff;
          if (le) { d[r + j] = v & 255; d[r + j + 1] = v >> 8; } else { d[r + j] = v >> 8; d[r + j + 1] = v & 255; }
        }
      }
    }
  }

  // Subtitles next to a video: "<stem>.srt" first, then "<stem>.<lang>.srt"
  // (a 2–3 letter language, or a short word like "greek"), .vtt before
  // .srt for the same name. Case does not matter.
  function subsFor(name, names) {
    var st = stem(name).toLowerCase(), out = [];
    (names || []).forEach(function (n) {
      var x = extOf(n);
      if (SUB_EXT.indexOf(x) === -1) return;
      var s = stem(n), low = s.toLowerCase();
      if (low === st) { out.push({ name: n, lang: "", rank: 0, x: x }); return; }
      if (low.indexOf(st + ".") === 0) {
        var tag = s.slice(st.length + 1);
        if (/^[A-Za-z][A-Za-z0-9_-]{0,15}$/.test(tag)) out.push({ name: n, lang: tag, rank: 1, x: x });
      }
    });
    out.sort(function (a, b) {
      return a.rank - b.rank || (a.x === b.x ? 0 : a.x === "vtt" ? -1 : 1) || (a.lang < b.lang ? -1 : a.lang > b.lang ? 1 : 0);
    });
    return out.map(function (o) { return { name: o.name, lang: o.lang }; });
  }

  // bytes: Uint8Array. UTF-8 when it is valid UTF-8 (a BOM is dropped),
  // else the old code page most .srt files of that language use.
  function decodeSubs(bytes, lang) {
    if (typeof TextDecoder === "undefined") return "";
    var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
    if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b.subarray(2));
    if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b.subarray(2));
    try { return new TextDecoder("utf-8", { fatal: true }).decode(b).replace(/^\uFEFF/, ""); }
    catch (e) {
      var cp = String(lang || "").slice(0, 2) === "el" ? "windows-1253" : "windows-1252";
      try { return new TextDecoder(cp).decode(b); } catch (e2) { return new TextDecoder("utf-8").decode(b); }
    }
  }

  // SubRip → WebVTT: the numbers stay (they are cue ids), "," in the
  // times becomes ".", tags other than <b>/<i>/<u> go (WebVTT shows
  // them as text). A .vtt comes back as it is, with a header if it had
  // none.
  function toVtt(text, ext) {
    var s = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    if (String(ext || "").toLowerCase() === "vtt") return /^WEBVTT/.test(s) ? s : "WEBVTT\n\n" + s;
    var out = s.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{1,3})/g, "$1.$2")
      .replace(/(^|\n)(\d{2}:\d{2}),(\d{3})/g, "$1$2.$3")
      .replace(/<(?!\/?[biu]>)[^>\n]{0,200}>/gi, "")
      .replace(/\{\\[^}\n]{0,80}\}/g, "");
    return "WEBVTT\n\n" + out.trim() + "\n";
  }

  var collator = null;
  function cmpNames(a, b) {
    if (!collator && typeof Intl !== "undefined" && Intl.Collator) {
      try { collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }); } catch (e) { collator = null; }
    }
    if (collator) return collator.compare(a, b);
    a = a.toLowerCase(); b = b.toLowerCase();
    return a < b ? -1 : a > b ? 1 : 0;
  }
  // { list: [names], at: index of name (-1 when not a sound file) }
  function playlist(names, name) {
    var list = (names || []).filter(function (n) { return kind(n) === "audio"; }).slice().sort(cmpNames);
    return { list: list, at: list.indexOf(name) };
  }

  function clock(sec) {
    sec = Math.max(0, Math.floor(+sec || 0));
    var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    var ss = (s < 10 ? "0" : "") + s;
    return h ? h + ":" + (m < 10 ? "0" : "") + m + ":" + ss : m + ":" + ss;
  }

  // ---------- the player (DOM) ----------
  // opts:
  //   kind     "video" | "audio"
  //   name     the file's name (the title until the tags are read)
  //   url      object URL of the file
  //   t(k, v)  the Files strings ("vw.*")
  //   subs     [{ label, load() → Promise<vtt text> }] (video)
  //   list     [names] and at (audio: the folder's sound files)
  //   go(i)    play list[i] (the host builds a new player)
  //   shuffle, repeat  the audio list settings, kept by the host
  //   onPrefs({ shuffle, repeat, rate })   the person changed one
  //   rate     the starting speed
  //   onError(code)  the browser can't play it: "codec" | "network" | "other"
  //   tags     Promise<{ t, a, al, pic: Blob url }> (audio, optional)
  // → { el, media, destroy(), key(e) → true when handled }
  function player(o) {
    var d = root.document, t = o.t;
    var box = d.createElement("div");
    box.className = "vw vw-" + o.kind;
    var m = d.createElement(o.kind === "video" ? "video" : "audio");
    m.className = "vw-media";
    m.controls = true;
    m.preload = "metadata";
    m.setAttribute("playsinline", "");
    m.setAttribute("controlslist", "nodownload");
    // Video: the media first, then the bar. Sound: a cover and the
    // title, the native controls, the bar, the folder's list.
    var cover = null, ttl = null, sub = null;
    if (o.kind === "audio") {
      var head = d.createElement("div");
      head.className = "vw-ahead";
      cover = d.createElement("div");
      cover.className = "vw-cover";
      cover.setAttribute("aria-hidden", "true");
      cover.innerHTML = '<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
      var tx = d.createElement("div");
      tx.className = "vw-atext";
      ttl = d.createElement("strong");
      ttl.textContent = stem(o.name);
      sub = d.createElement("span");
      sub.className = "vw-asub";
      tx.appendChild(ttl);
      tx.appendChild(sub);
      head.appendChild(cover);
      head.appendChild(tx);
      box.appendChild(head);
    }
    box.appendChild(m);

    var bar = d.createElement("div");
    bar.className = "vw-bar";
    function btn(label, svg, fn, cls) {
      var b = d.createElement("button");
      b.type = "button";
      b.className = "pv-btn vw-b" + (cls ? " " + cls : "");
      b.title = label;
      b.setAttribute("aria-label", label);
      b.innerHTML = svg;
      b.addEventListener("click", fn);
      bar.appendChild(b);
      return b;
    }
    var SVG = {
      back: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 17l-5-5 5-5"/><path d="M18 17l-5-5 5-5"/></svg>',
      fwd: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 17l5-5-5-5"/><path d="M6 17l5-5-5-5"/></svg>',
      prev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="19 20 9 12 19 4 19 20"/><line x1="5" y1="19" x2="5" y2="5"/></svg>',
      next: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/></svg>',
      shuffle: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>',
      repeat: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
      full: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/></svg>',
      pip: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><rect x="12" y="12" width="7" height="5" rx="1"/></svg>',
      cc: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3"/></svg>'
    };

    var list = o.list || [], at = typeof o.at === "number" ? o.at : -1;
    var many = o.kind === "audio" && list.length > 1 && at !== -1;
    var shuffle = !!o.shuffle, repeat = o.repeat === "one" || o.repeat === "all" ? o.repeat : "off";
    function prefs() { if (o.onPrefs) o.onPrefs({ shuffle: shuffle, repeat: repeat, rate: m.playbackRate }); }
    function pick(step) {
      if (!many) return -1;
      if (shuffle && list.length > 1) {
        var j = at;
        while (j === at) j = Math.floor(Math.random() * list.length);
        return j;
      }
      var k = at + step;
      if (k < 0 || k >= list.length) return repeat === "all" ? (k + list.length) % list.length : -1;
      return k;
    }
    if (many) btn(t("vw.prev"), SVG.prev, function () {
      if (m.currentTime > 3) { m.currentTime = 0; return; }
      var k = pick(-1);
      if (k !== -1) o.go(k);
    });
    btn(t("vw.back10"), SVG.back, function () { m.currentTime = Math.max(0, m.currentTime - 10); });
    btn(t("vw.fwd10"), SVG.fwd, function () { m.currentTime = Math.min(m.duration || 0, m.currentTime + 10); });
    if (many) btn(t("vw.next"), SVG.next, function () { var k = pick(1); if (k !== -1) o.go(k); });

    var sp = d.createElement("select");
    sp.className = "vw-rate";
    sp.title = t("vw.speed");
    sp.setAttribute("aria-label", t("vw.speed"));
    SPEEDS.forEach(function (v) {
      var op = d.createElement("option");
      op.value = String(v);
      op.textContent = (v === 1 ? t("vw.normal") : String(v).replace(".", ",") + "×");
      sp.appendChild(op);
    });
    var rate = SPEEDS.indexOf(+o.rate) !== -1 ? +o.rate : 1;
    sp.value = String(rate);
    sp.addEventListener("change", function () { m.playbackRate = +sp.value || 1; prefs(); });
    bar.appendChild(sp);

    var shB = null, rpB = null;
    if (many) {
      shB = btn(t("vw.shuffle"), SVG.shuffle, function () { shuffle = !shuffle; paint(); prefs(); });
      rpB = btn(t("vw.repeat.off"), SVG.repeat, function () {
        repeat = repeat === "off" ? "all" : repeat === "all" ? "one" : "off";
        paint(); prefs();
      });
    }
    function paint() {
      if (shB) { shB.classList.toggle("on", shuffle); shB.setAttribute("aria-pressed", shuffle ? "true" : "false"); }
      if (rpB) {
        rpB.classList.toggle("on", repeat !== "off");
        rpB.title = t("vw.repeat." + repeat);
        rpB.setAttribute("aria-label", rpB.title);
        rpB.dataset.one = repeat === "one" ? "1" : "";
      }
      m.loop = repeat === "one" || (!many && repeat === "all");
    }

    // Subtitles: a menu of the files found next to the video, and
    // "Add subtitles…" for one from the device.
    var ccSel = null, tracks = [];
    function addTrack(label, vtt, show) {
      var blobUrl = URL.createObjectURL(new Blob([vtt], { type: "text/vtt" }));
      var tr = d.createElement("track");
      tr.kind = "subtitles";
      tr.label = label;
      tr.src = blobUrl;
      m.appendChild(tr);
      tracks.push({ el: tr, url: blobUrl });
      var op = d.createElement("option");
      op.value = String(tracks.length - 1);
      op.textContent = label;
      ccSel.appendChild(op);
      if (show) { ccSel.value = op.value; showTrack(tracks.length - 1); }
    }
    function showTrack(i) {
      for (var k = 0; k < m.textTracks.length; k++) m.textTracks[k].mode = k === i ? "showing" : "disabled";
    }
    if (o.kind === "video") {
      ccSel = d.createElement("select");
      ccSel.className = "vw-cc";
      ccSel.title = t("vw.subs");
      ccSel.setAttribute("aria-label", t("vw.subs"));
      var off = d.createElement("option");
      off.value = "";
      off.textContent = t("vw.subsOff");
      ccSel.appendChild(off);
      var add = d.createElement("option");
      add.value = "add";
      add.textContent = t("vw.subsAdd");
      ccSel.appendChild(add);
      var lastCc = "";
      ccSel.addEventListener("change", function () {
        if (ccSel.value === "add") {
          ccSel.value = lastCc;
          var inp = d.createElement("input");
          inp.type = "file";
          inp.accept = ".srt,.vtt";
          inp.addEventListener("change", function () {
            var f = inp.files && inp.files[0];
            if (!f || f.size > 4 * 1024 * 1024) return;
            f.arrayBuffer().then(function (ab) {
              addTrack(f.name, toVtt(decodeSubs(new Uint8Array(ab), o.lang), extOf(f.name)), true);
              lastCc = ccSel.value;
            });
          });
          inp.click();
          return;
        }
        lastCc = ccSel.value;
        showTrack(ccSel.value === "" ? -1 : +ccSel.value);
      });
      var ccWrap = d.createElement("span");
      ccWrap.className = "vw-ccw";
      ccWrap.innerHTML = SVG.cc;
      ccWrap.appendChild(ccSel);
      bar.appendChild(ccWrap);
      // move "Add subtitles…" to the end as tracks arrive
      var addOpt = add;
      (o.subs || []).forEach(function (s, i) {
        s.load().then(function (vtt) {
          if (destroyed || !vtt) return;
          ccSel.removeChild(addOpt);
          addTrack(s.label, vtt, i === 0 && ccSel.value === "");
          ccSel.appendChild(addOpt);
          lastCc = ccSel.value;
        }, function () {});
      });
      if (d.pictureInPictureEnabled) btn(t("vw.pip"), SVG.pip, function () {
        if (d.pictureInPictureElement) d.exitPictureInPicture().catch(function () {});
        else if (m.requestPictureInPicture) m.requestPictureInPicture().catch(function () {});
      });
      btn(t("vw.full"), SVG.full, fullscreen);
    }
    function fullscreen() {
      if (d.fullscreenElement) { d.exitFullscreen().catch(function () {}); return; }
      var target = o.kind === "video" ? m : box;
      if (target.requestFullscreen) target.requestFullscreen().catch(function () {});
    }
    var time = d.createElement("span");
    time.className = "vw-time";
    time.setAttribute("aria-live", "off");
    bar.appendChild(time);
    box.appendChild(bar);
    paint();

    // The folder's sound files, the current one marked.
    var ul = null;
    if (many) {
      ul = d.createElement("ol");
      ul.className = "vw-list";
      ul.setAttribute("aria-label", t("vw.list"));
      list.forEach(function (n, i) {
        var li = d.createElement("li");
        var b = d.createElement("button");
        b.type = "button";
        b.textContent = stem(n);
        b.title = n;
        if (i === at) { li.className = "cur"; b.setAttribute("aria-current", "true"); }
        b.addEventListener("click", function () { if (i !== at) o.go(i); });
        li.appendChild(b);
        ul.appendChild(li);
      });
      box.appendChild(ul);
      setTimeout(function () {
        var cur = ul.querySelector(".cur");
        if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "nearest" });
      }, 0);
    }

    var destroyed = false;
    function tick() {
      time.textContent = clock(m.currentTime) + (isFinite(m.duration) && m.duration > 0 ? " / " + clock(m.duration) : "");
    }
    m.addEventListener("timeupdate", tick);
    m.addEventListener("loadedmetadata", function () { m.playbackRate = rate; tick(); });
    m.addEventListener("ended", function () {
      if (repeat === "one") return;
      var k = pick(1);
      if (k !== -1) o.go(k, true);
    });
    m.addEventListener("error", function () {
      if (destroyed) return;
      var e = m.error, c = e ? e.code : 0;
      if (o.onError) o.onError(c === 4 || c === 3 ? "codec" : c === 2 ? "network" : "other");
    });
    m.src = o.url;
    m.playbackRate = rate;

    if (o.tags && ttl) o.tags.then(function (tg) {
      if (destroyed || !tg) return;
      if (tg.t) ttl.textContent = tg.t;
      sub.textContent = [tg.a, tg.al].filter(Boolean).join(" · ");
      if (tg.pic) {
        cover.textContent = "";
        var img = d.createElement("img");
        img.alt = "";
        img.src = tg.pic;
        cover.appendChild(img);
      }
      mediaSession(tg);
    }, function () {});
    function mediaSession(tg) {
      var ms = root.navigator && root.navigator.mediaSession;
      if (!ms || typeof root.MediaMetadata !== "function") return;
      try {
        ms.metadata = new root.MediaMetadata({ title: (tg && tg.t) || stem(o.name), artist: (tg && tg.a) || "", album: (tg && tg.al) || "",
          artwork: tg && tg.pic ? [{ src: tg.pic }] : [] });
        if (many) {
          ms.setActionHandler("previoustrack", function () { var k = pick(-1); if (k !== -1) o.go(k, true); });
          ms.setActionHandler("nexttrack", function () { var k = pick(1); if (k !== -1) o.go(k, true); });
        }
      } catch (e) {}
    }
    mediaSession(null);

    function key(e) {
      var tag = e.target && e.target.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return false;
      if (e.ctrlKey || e.metaKey || e.altKey) return false;
      var k = e.key;
      if (k === " " || k === "k" || k === "K") {
        // the focused native controls take Space themselves
        if (k === " " && e.target === m) return false;
        if (m.paused) m.play().catch(function () {}); else m.pause();
        return true;
      }
      if (k === "ArrowLeft" || k === "j" || k === "J") { m.currentTime = Math.max(0, m.currentTime - (k === "ArrowLeft" ? 5 : 10)); return true; }
      if (k === "ArrowRight" || k === "l" || k === "L") { m.currentTime = Math.min(m.duration || 0, m.currentTime + (k === "ArrowRight" ? 5 : 10)); return true; }
      if (k === "m" || k === "M") { m.muted = !m.muted; return true; }
      if ((k === "f" || k === "F") && o.kind === "video") { fullscreen(); return true; }
      if ((k === "n" || k === "N") && many) { var nx = pick(1); if (nx !== -1) o.go(nx, !m.paused); return true; }
      if ((k === "p" || k === "P") && many) { var pv = pick(-1); if (pv !== -1) o.go(pv, !m.paused); return true; }
      return false;
    }

    return {
      el: box,
      media: m,
      key: key,
      play: function () { var p = m.play(); if (p && p.catch) p.catch(function () {}); },
      destroy: function () {
        destroyed = true;
        try { m.pause(); m.removeAttribute("src"); m.load(); } catch (e) {}
        tracks.forEach(function (x) { try { URL.revokeObjectURL(x.url); } catch (e) {} });
        var ms = root.navigator && root.navigator.mediaSession;
        if (ms) try { ms.metadata = null; ms.setActionHandler("previoustrack", null); ms.setActionHandler("nexttrack", null); } catch (e) {}
        if (box.parentNode) box.parentNode.removeChild(box);
      }
    };
  }

  // ---------- the picture viewer (DOM) ----------
  // opts:
  //   t(k, v)      the Files strings ("vw.*")
  //   list, at     the folder's pictures (gallery()) and where to start
  //   load(name)   → Promise<{ url }>: the picture as the browser shows
  //                it (the host turns HEIC, TIFF, RAW and PSD into a PNG
  //                or JPEG first); rejects with an Error whose .msg, when
  //                set, is what the stage says
  //   shown(name, pic)  a picture is on the stage
  //   info(name, { w, h }) → Promise<[[label, value]]> (the details)
  // Zoom with the wheel, pinch, + / − or a double click (fit ↔ 100 %),
  // drag to move a zoomed picture, swipe or ← / → for the next one,
  // R turns the view (never the file).
  // → { el, img(), name(), key(e) → true when handled, reset(), go(i), destroy() }
  function imageView(o) {
    var d = root.document, t = o.t;
    var list = o.list && o.list.length ? o.list : [o.name];
    var at = o.at >= 0 && o.at < list.length ? o.at : 0;
    var box = d.createElement("div");
    box.className = "vw vw-image";
    var stage = d.createElement("div");
    stage.className = "vw-stage";
    var img = d.createElement("img");
    img.className = "pv-img";
    img.alt = "";
    img.draggable = false;
    img.style.visibility = "hidden";
    var msg = d.createElement("div");
    msg.className = "pv-msg vw-imsg";
    stage.appendChild(img);
    stage.appendChild(msg);
    box.appendChild(stage);

    var SVG = {
      zin: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>',
      zout: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/></svg>',
      rl: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>',
      rr: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>',
      info: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
      full: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/></svg>',
      left: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>',
      right: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>'
    };
    function button(label, svg, fn, cls, parent) {
      var b = d.createElement("button");
      b.type = "button";
      b.className = cls || "pv-btn vw-b";
      b.title = label;
      b.setAttribute("aria-label", label);
      b.innerHTML = svg;
      b.addEventListener("click", function (e) { e.stopPropagation(); fn(); });
      parent.appendChild(b);
      return b;
    }
    var many = list.length > 1, prevB = null, nextB = null;
    if (many) {
      prevB = button(t("vw.prevPic"), SVG.left, function () { go(at - 1); }, "vw-nav vw-nav-l", stage);
      nextB = button(t("vw.nextPic"), SVG.right, function () { go(at + 1); }, "vw-nav vw-nav-r", stage);
    }

    var bar = d.createElement("div");
    bar.className = "vw-bar";
    button(t("vw.zoomOut"), SVG.zout, function () { zoomBy(1 / 1.25); }, "", bar);
    var zl = d.createElement("button");
    zl.type = "button";
    zl.className = "pv-btn vw-b vw-zl";
    zl.title = t("vw.fitTip");
    zl.setAttribute("aria-label", t("vw.fitTip"));
    zl.addEventListener("click", function () { toggleZoom(0, 0); });
    bar.appendChild(zl);
    button(t("vw.zoomIn"), SVG.zin, function () { zoomBy(1.25); }, "", bar);
    button(t("vw.rotL"), SVG.rl, function () { turn(-90); }, "", bar);
    button(t("vw.rotR"), SVG.rr, function () { turn(90); }, "", bar);
    var count = d.createElement("span");
    count.className = "vw-time vw-count";
    bar.appendChild(count);
    var infoB = button(t("vw.details"), SVG.info, function () { infoOpen = !infoOpen; paintInfo(); }, "", bar);
    if (box.requestFullscreen) button(t("vw.full"), SVG.full, function () {
      if (d.fullscreenElement) d.exitFullscreen().catch(function () {}); else box.requestFullscreen().catch(function () {});
    }, "", bar);
    box.appendChild(bar);
    var infoEl = d.createElement("dl");
    infoEl.className = "vw-info";
    infoEl.hidden = true;
    box.appendChild(infoEl);

    // ---- zoom, move, turn ----
    var nw = 0, nh = 0, s = 1, x = 0, y = 0, r = 0, seq = 0, destroyed = false, infoOpen = false;
    function sw() { return stage.clientWidth || 1; }
    function sh() { return stage.clientHeight || 1; }
    function rw() { return r % 180 ? nh : nw; }
    function rh() { return r % 180 ? nw : nh; }
    function fitS() { return nw && nh ? Math.min(1, sw() / rw(), sh() / rh()) : 1; }
    function minS() { return Math.max(0.01, Math.min(fitS(), 1) / 4); }
    var MAX_S = 16;
    function fitted() { return Math.abs(s - fitS()) < 1e-3; }
    function clampXY() {
      var mx = Math.max(0, (rw() * s - sw()) / 2), my = Math.max(0, (rh() * s - sh()) / 2);
      x = Math.max(-mx, Math.min(mx, x));
      y = Math.max(-my, Math.min(my, y));
    }
    function apply() {
      img.style.transform = "translate(" + x + "px," + y + "px) rotate(" + r + "deg) scale(" + s + ")";
      img.style.imageRendering = s >= 3 ? "pixelated" : "";
      zl.textContent = Math.round(s * 100) + "%";
      stage.classList.toggle("vw-pan", !fitted() && (rw() * s > sw() + 1 || rh() * s > sh() + 1));
    }
    function fit() { s = fitS(); x = 0; y = 0; apply(); }
    // Zoom to z keeping the point (px, py) from the stage's middle still.
    function zoomTo(z, px, py) {
      if (!nw) return;
      z = Math.max(minS(), Math.min(MAX_S, z));
      px = px || 0; py = py || 0;
      x = px - (px - x) * z / s;
      y = py - (py - y) * z / s;
      s = z;
      clampXY();
      apply();
    }
    function zoomBy(f, px, py) { zoomTo(s * f, px, py); }
    function toggleZoom(px, py) {
      var f = fitS();
      if (fitted()) zoomTo(f < 1 ? 1 : Math.min(MAX_S, f * 2), px, py); else fit();
    }
    function turn(deg) { r = (r + deg + 360) % 360; fit(); }
    function rel(e) {
      var b = stage.getBoundingClientRect();
      return { x: e.clientX - b.left - b.width / 2, y: e.clientY - b.top - b.height / 2 };
    }

    stage.addEventListener("wheel", function (e) {
      if (!nw) return;
      e.preventDefault();
      var p = rel(e), dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomBy(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.002)), p.x, p.y);
    }, { passive: false });

    // pointers: one moves a zoomed picture (or swipes), two pinch
    var pts = {}, pinch = null, drag = null, lastTap = null;
    function ptList() { return Object.keys(pts).map(function (k) { return pts[k]; }); }
    stage.addEventListener("pointerdown", function (e) {
      if (e.target.closest && e.target.closest(".vw-nav")) return;
      if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      try { stage.setPointerCapture(e.pointerId); } catch (er) {}
      var l = ptList();
      if (l.length === 2) {
        drag = null;
        var a = l[0], b = l[1];
        pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: s };
      } else if (l.length === 1) {
        drag = { x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, moved: false };
      }
    });
    stage.addEventListener("pointermove", function (e) {
      if (!pts[e.pointerId]) return;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      var l = ptList();
      if (pinch && l.length >= 2) {
        var a = l[0], b = l[1], mid = rel({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
        zoomTo(pinch.s * Math.hypot(a.x - b.x, a.y - b.y) / pinch.dist, mid.x, mid.y);
        return;
      }
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY;
      if (Math.abs(e.clientX - drag.x0) + Math.abs(e.clientY - drag.y0) > 8) drag.moved = true;
      if (stage.classList.contains("vw-pan")) { x += dx; y += dy; clampXY(); apply(); }
    });
    function up(e) {
      if (!pts[e.pointerId]) return;
      delete pts[e.pointerId];
      if (pinch) { if (ptList().length < 2) pinch = null; drag = null; return; }
      var g = drag;
      drag = null;
      if (!g || e.type === "pointercancel") return;
      var tx = e.clientX - g.x0, ty = e.clientY - g.y0;
      if (g.moved) {
        // a swipe turns the page when the picture is not zoomed in
        if (!stage.classList.contains("vw-pan") && Math.abs(tx) > 60 && Math.abs(tx) > Math.abs(ty) * 1.5) go(at + (tx < 0 ? 1 : -1));
        lastTap = null;
        return;
      }
      var now = Date.now();
      if (lastTap && now - lastTap.t < 350 && Math.abs(lastTap.x - e.clientX) < 30 && Math.abs(lastTap.y - e.clientY) < 30) {
        lastTap = null;
        var p = rel(e);
        toggleZoom(p.x, p.y);
      } else lastTap = { t: now, x: e.clientX, y: e.clientY };
    }
    stage.addEventListener("pointerup", up);
    stage.addEventListener("pointercancel", up);

    var ro = typeof root.ResizeObserver === "function" ? new root.ResizeObserver(function () {
      if (!nw) return;
      if (fitted() || s < fitS()) fit(); else { clampXY(); apply(); }
    }) : null;
    if (ro) ro.observe(stage);

    // ---- the pictures ----
    function paintNav() {
      count.textContent = many ? (at + 1) + " / " + list.length : "";
      if (prevB) prevB.disabled = at <= 0;
      if (nextB) nextB.disabled = at >= list.length - 1;
    }
    function paintInfo() {
      infoB.classList.toggle("on", infoOpen);
      infoEl.hidden = !infoOpen;
      if (!infoOpen || !o.info) return;
      var mine = seq, name = list[at];
      infoEl.textContent = "";
      o.info(name, { w: nw, h: nh }).then(function (rows) {
        if (destroyed || mine !== seq) return;
        infoEl.textContent = "";
        (rows || []).forEach(function (row) {
          if (!row || row[1] == null || row[1] === "") return;
          var dt = d.createElement("dt"), dd = d.createElement("dd");
          dt.textContent = row[0];
          dd.textContent = String(row[1]);
          infoEl.appendChild(dt);
          infoEl.appendChild(dd);
        });
      }, function () {});
    }
    function say(text) {
      msg.textContent = text || "";
      msg.hidden = !text;
    }
    function show() {
      var mine = ++seq, name = list[at];
      nw = 0; nh = 0; r = 0;
      img.style.visibility = "hidden";
      stage.classList.remove("vw-pan");
      paintNav();
      say(t("status.loading"));
      o.load(name).then(function (pic) {
        if (destroyed || mine !== seq) return;
        img.onload = function () {
          if (destroyed || mine !== seq) return;
          // an SVG without a size: a size that fits the stage
          nw = img.naturalWidth || Math.max(300, sw());
          nh = img.naturalHeight || Math.max(200, sh());
          img.style.width = nw + "px";
          img.style.height = nh + "px";
          img.style.marginLeft = -nw / 2 + "px";
          img.style.marginTop = -nh / 2 + "px";
          fit();
          say("");
          img.style.visibility = "";
          if (o.shown) o.shown(name, pic);
          paintInfo();
        };
        img.onerror = function () {
          if (destroyed || mine !== seq) return;
          say(t("vw.imgFail"));
        };
        img.src = pic.url;
      }, function (e) {
        if (destroyed || mine !== seq) return;
        img.removeAttribute("src");
        say((e && e.msg) || t("vw.imgFail"));
        if (o.shown) o.shown(name, null);
      });
    }
    function go(i) {
      if (i < 0 || i >= list.length || i === at) return;
      at = i;
      show();
    }
    show();

    function key(e) {
      var tag = e.target && e.target.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return false;
      if (e.ctrlKey || e.metaKey || e.altKey) return false;
      var k = e.key;
      if (k === "ArrowLeft" || k === "PageUp") { go(at - 1); return true; }
      if (k === "ArrowRight" || k === "PageDown") { go(at + 1); return true; }
      if (k === "Home") { go(0); return true; }
      if (k === "End") { go(list.length - 1); return true; }
      if (k === "+" || k === "=") { zoomBy(1.25); return true; }
      if (k === "-" || k === "_") { zoomBy(1 / 1.25); return true; }
      if (k === "0") { fit(); return true; }
      if (k === "1") { zoomTo(1); return true; }
      if (k === "r") { turn(90); return true; }
      if (k === "R") { turn(-90); return true; }
      if (k === "i" || k === "I") { infoOpen = !infoOpen; paintInfo(); return true; }
      return false;
    }

    return {
      el: box,
      img: function () { return img; },
      name: function () { return list[at]; },
      key: key,
      go: go,
      reset: function () { r = 0; if (nw) fit(); },
      destroy: function () {
        destroyed = true;
        if (ro) ro.disconnect();
        img.onload = img.onerror = null;
        img.removeAttribute("src");
        if (box.parentNode) box.parentNode.removeChild(box);
      }
    };
  }

  var api = {
    VIDEO: VIDEO, AUDIO: AUDIO, PICTURES: PICTURES, SPEEDS: SPEEDS,
    BOOK: BOOK, DOCUMENT: DOCUMENT, SHEET: SHEET, DECK: DECK, ARCHIVE: ARCHIVE, FONT: FONT, decodeText: decodeSubs,
    imageWay: imageWay, gallery: gallery, decodeTiff: decodeTiff, imageView: imageView,
    extOf: extOf, kind: kind, subsFor: subsFor, decodeSubs: decodeSubs, toVtt: toVtt,
    playlist: playlist, clock: clock, player: player
  };
  root.OrosViewer = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
