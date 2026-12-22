// ============================================================
// orOS Core — imgenc.js: picture files a canvas cannot make
// (IMG-ENC, Chris 2026-12-21, image tools study proposal 5)
// ------------------------------------------------------------
// AVIF (libavif/libaom through the vendored jSquash encoder), PNG made
// smaller without any loss (oxipng), and print files in CMYK: a JPEG
// (Adobe CMYK, the way Photoshop writes it) or a TIFF, both with the
// print profile embedded (ICC), the colours converted through that
// profile (designkit/pdfx.js cmyk(), relative colorimetric, greys in
// black ink, as Layout's print PDF). Everything on this device: the
// encoders are files of orOS (vendor/jsquash, vendor/icc), loaded on
// first use, nothing is sent anywhere.
//   avif(img, { quality 1..100, lossless })      → Promise<Uint8Array>
//   pngSmaller(pngBytes, { level 1..6 })           → Promise<Uint8Array> (the input when not smaller)
//   cmyk(img, conv) → Uint8Array c m y k per pixel (0 = no ink; transparency over white)
//   jpegCmyk(img, { quality, icc, conv })          → Uint8Array (sync; conv from cmykConv)
//   tiffCmyk(img, { icc, conv, deflate })          → Promise<Uint8Array>
//   cmykConv(iccBytes, pdfx) → { at(r, g, b, out) } | null
//   load(what) → Promise: "avif" | "png" | "cmyk" ({ conv, icc } for the built-in FOGRA39)
//   KINDS { avif, pngs, cmykjpg, cmyktif } → { ext, mime }: the formats
//     apps add to their export lists ("pngs" = PNG made smaller)
//   encodeCanvas(canvas, kind, q 0..1, { xmp }) → Promise<Blob> (browser)
// img: { width, height, data: RGBA bytes } (an ImageData). Pure parts
// run in Node (tests); load() needs a browser.
// ============================================================
(function (root) {
  "use strict";

  // ---------- where the vendored files are ----------
  var BASE = "";
  try {
    var cs = typeof document !== "undefined" && document.currentScript;
    if (cs && cs.src) BASE = cs.src.replace(/[^/]*$/, "");
  } catch (e) {}
  function url(p) { return BASE ? new URL(p, BASE).href : p; }

  // ---------- small helpers ----------
  function concat(parts) {
    var n = 0, i, p = 0;
    for (i = 0; i < parts.length; i++) n += parts[i].length;
    var out = new Uint8Array(n);
    for (i = 0; i < parts.length; i++) { out.set(parts[i], p); p += parts[i].length; }
    return out;
  }
  function ascii(s) { var b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; }
  function clampQ(q, d) { q = Math.round(+q); return q >= 1 && q <= 100 ? q : d; }

  // ---------- CMYK pixels ----------
  // conv: the profile's rgb → cmyk on a 33³ grid (fast per pixel)
  function cmykConv(icc, pdfx) {
    if (!icc || !pdfx) return null;
    var c = pdfx.cmyk(icc);
    if (!c) return null;
    return { at: pdfx.grid(function (r, g, b) { return c.rgb(r, g, b); }, 4, 33), rgb: c.rgb };
  }
  function cmyk(img, conv) {
    var d = img.data, n = img.width * img.height, out = new Uint8Array(n * 4), q = [0, 0, 0, 0], memo = new Map();
    for (var i = 0; i < n; i++) {
      var a = d[i * 4 + 3], r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
      if (a < 255) {                                     // over white paper
        r = Math.round(r * a / 255 + 255 - a); g = Math.round(g * a / 255 + 255 - a); b = Math.round(b * a / 255 + 255 - a);
      }
      var key = (r << 16) | (g << 8) | b, v = memo.get(key);
      if (v === undefined) {
        // a grey stays black ink alone: the grid's corners around it are not grey
        if (conv.rgb && Math.max(r, g, b) - Math.min(r, g, b) <= 2) q = conv.rgb(r / 255, g / 255, b / 255).slice();
        else conv.at(r, g, b, q);
        v = ((Math.round(Math.max(0, Math.min(1, q[0])) * 255) << 24) >>> 0) + (Math.round(Math.max(0, Math.min(1, q[1])) * 255) << 16) +
            (Math.round(Math.max(0, Math.min(1, q[2])) * 255) << 8) + Math.round(Math.max(0, Math.min(1, q[3])) * 255);
        if (memo.size < 262144) memo.set(key, v);
      }
      out[i * 4] = v >>> 24; out[i * 4 + 1] = (v >>> 16) & 255; out[i * 4 + 2] = (v >>> 8) & 255; out[i * 4 + 3] = v & 255;
    }
    return out;
  }

  // ---------- a baseline JPEG with four components (Adobe CMYK) ----------
  var ZZ = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
    35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
  var LUM = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
    18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
  var DC_BITS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], DC_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  var AC_BITS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
  var AC_VALS = [0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08,
    0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0, 0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
    0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59,
    0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
    0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6,
    0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
    0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa];
  var AAN = [1.0, 1.387039845, 1.306562965, 1.175875602, 1.0, 0.785694958, 0.541196100, 0.275899379];
  function huff(bits, vals) {                            // → { code[v], len[v] }
    var code = new Uint16Array(256), len = new Uint8Array(256), c = 0, k = 0;
    for (var l = 1; l <= 16; l++) {
      for (var i = 0; i < bits[l - 1]; i++) { code[vals[k]] = c; len[vals[k]] = l; k++; c++; }
      c <<= 1;
    }
    return { code: code, len: len };
  }
  var DC_T = huff(DC_BITS, DC_VALS), AC_T = huff(AC_BITS, AC_VALS);
  function qTable(quality) {
    var q = clampQ(quality, 90), s = q < 50 ? 5000 / q : 200 - q * 2, t = new Uint8Array(64);
    for (var i = 0; i < 64; i++) t[i] = Math.max(1, Math.min(255, Math.floor((LUM[i] * s + 50) / 100)));
    return t;                                            // natural order
  }
  function fdct(d) {                                     // in place, AAN (libjpeg jfdctflt)
    var i, o;
    for (var pass = 0; pass < 2; pass++) {
      for (i = 0; i < 8; i++) {
        var st = pass ? 8 : 1; o = pass ? i : i * 8;
        var d0 = d[o], d1 = d[o + st], d2 = d[o + 2 * st], d3 = d[o + 3 * st], d4 = d[o + 4 * st], d5 = d[o + 5 * st], d6 = d[o + 6 * st], d7 = d[o + 7 * st];
        var t0 = d0 + d7, t7 = d0 - d7, t1 = d1 + d6, t6 = d1 - d6, t2 = d2 + d5, t5 = d2 - d5, t3 = d3 + d4, t4 = d3 - d4;
        var t10 = t0 + t3, t13 = t0 - t3, t11 = t1 + t2, t12 = t1 - t2;
        d[o] = t10 + t11; d[o + 4 * st] = t10 - t11;
        var z1 = (t12 + t13) * 0.707106781;
        d[o + 2 * st] = t13 + z1; d[o + 6 * st] = t13 - z1;
        t10 = t4 + t5; t11 = t5 + t6; t12 = t6 + t7;
        var z5 = (t10 - t12) * 0.382683433, z2 = 0.541196100 * t10 + z5, z4 = 1.306562965 * t12 + z5, z3 = t11 * 0.707106781;
        var z11 = t7 + z3, z13 = t7 - z3;
        d[o + 5 * st] = z13 + z2; d[o + 3 * st] = z13 - z2; d[o + st] = z11 + z4; d[o + 7 * st] = z11 - z4;
      }
    }
  }
  function Bits() {
    var buf = new Uint8Array(65536), n = 0, acc = 0, cnt = 0;
    function byte(b) {
      if (n + 2 > buf.length) { var nb = new Uint8Array(buf.length * 2); nb.set(buf); buf = nb; }
      buf[n++] = b;
      if (b === 0xff) buf[n++] = 0;
    }
    return {
      put: function (code, len) {
        while (len > 0) {
          var take = Math.min(len, 8 - cnt);
          acc = (acc << take) | ((code >>> (len - take)) & ((1 << take) - 1));
          cnt += take; len -= take;
          if (cnt === 8) { byte(acc); acc = 0; cnt = 0; }
        }
      },
      end: function () {
        if (cnt) { acc = (acc << (8 - cnt)) | ((1 << (8 - cnt)) - 1); byte(acc); acc = 0; cnt = 0; }
        return buf.subarray(0, n);
      }
    };
  }
  function catOf(v) { v = v < 0 ? -v : v; var c = 0; while (v) { c++; v >>= 1; } return c; }
  function seg(marker, body) { var l = body.length + 2; return concat([new Uint8Array([0xff, marker, l >> 8, l & 255]), body]); }
  function iccSegs(icc) {                                // APP2 "ICC_PROFILE\0" seq count, at most 65519 bytes each
    if (!icc || !icc.length) return [];
    var max = 65519, n = Math.ceil(icc.length / max), out = [];
    if (n > 255) return [];
    for (var i = 0; i < n; i++) out.push(seg(0xe2, concat([ascii("ICC_PROFILE\u0000"), new Uint8Array([i + 1, n]), icc.subarray(i * max, Math.min(icc.length, (i + 1) * max))])));
    return out;
  }
  // cm: c m y k bytes per pixel (0 = no ink); stored inverted, as Adobe does
  function jpegFromCmyk(w, h, cm, quality, icc) {
    var qt = qTable(quality), fd = new Float32Array(64);
    for (var r = 0; r < 8; r++) for (var c = 0; c < 8; c++) fd[r * 8 + c] = 1 / (qt[r * 8 + c] * AAN[r] * AAN[c] * 8);
    var bits = Bits(), prev = [0, 0, 0, 0], blk = new Float32Array(64), q = new Int32Array(64);
    var bw = Math.ceil(w / 8), bh = Math.ceil(h / 8);
    for (var by = 0; by < bh; by++) for (var bx = 0; bx < bw; bx++) for (var comp = 0; comp < 4; comp++) {
      for (var y = 0; y < 8; y++) {
        var yy = Math.min(h - 1, by * 8 + y);
        for (var x = 0; x < 8; x++) {
          var xx = Math.min(w - 1, bx * 8 + x);
          blk[y * 8 + x] = (255 - cm[(yy * w + xx) * 4 + comp]) - 128;
        }
      }
      fdct(blk);
      for (var i = 0; i < 64; i++) { var v = blk[ZZ[i]] * fd[ZZ[i]]; q[i] = Math.round(v); }
      var diff = q[0] - prev[comp], cat = catOf(diff);
      prev[comp] = q[0];
      bits.put(DC_T.code[cat], DC_T.len[cat]);
      if (cat) bits.put(diff < 0 ? (diff - 1) & ((1 << cat) - 1) : diff, cat);
      var run = 0;
      for (var k = 1; k < 64; k++) {
        var a = q[k];
        if (!a) { run++; continue; }
        while (run > 15) { bits.put(AC_T.code[0xf0], AC_T.len[0xf0]); run -= 16; }
        var ca = catOf(a), sym = (run << 4) | ca;
        bits.put(AC_T.code[sym], AC_T.len[sym]);
        bits.put(a < 0 ? (a - 1) & ((1 << ca) - 1) : a, ca);
        run = 0;
      }
      if (run) bits.put(AC_T.code[0], AC_T.len[0]);
    }
    var data = bits.end();
    var dqt = new Uint8Array(65); dqt[0] = 0;
    for (var z = 0; z < 64; z++) dqt[1 + z] = qt[ZZ[z]];
    var sof = new Uint8Array([8, h >> 8, h & 255, w >> 8, w & 255, 4, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 4, 0x11, 0]);
    var dht = concat([new Uint8Array([0x00]), new Uint8Array(DC_BITS), new Uint8Array(DC_VALS), new Uint8Array([0x10]), new Uint8Array(AC_BITS), new Uint8Array(AC_VALS)]);
    var sos = new Uint8Array([4, 1, 0, 2, 0, 3, 0, 4, 0, 0, 63, 0]);
    var adobe = concat([ascii("Adobe"), new Uint8Array([0, 100, 0, 0, 0, 0, 0])]);   // version 100, flags 0, transform 0 (CMYK)
    return concat([new Uint8Array([0xff, 0xd8]), seg(0xee, adobe)].concat(iccSegs(icc), [seg(0xdb, dqt), seg(0xc0, sof), seg(0xc4, dht), seg(0xda, sos), data, new Uint8Array([0xff, 0xd9])]));
  }
  function jpegCmyk(img, o) {
    if (img.width > 65535 || img.height > 65535) throw new Error("big");
    return jpegFromCmyk(img.width, img.height, cmyk(img, o.conv), clampQ(o.quality, 90), o.icc ? new Uint8Array(o.icc) : null);
  }

  // ---------- a TIFF in CMYK ----------
  function deflate(bytes) {
    if (typeof CompressionStream === "undefined") return Promise.resolve(null);
    var cs = new CompressionStream("deflate");                // zlib, what TIFF compression 8 is
    var out = new Response(new Blob([bytes]).stream().pipeThrough(cs)).arrayBuffer();
    return out.then(function (ab) { return new Uint8Array(ab); }, function () { return null; });
  }
  function tiffFromCmyk(w, h, data, packed, icc, xmp) {
    // little-endian; header, then the IFD, then its values, then the strip
    var tags = [], extra = [];
    function add(tag, type, count, value) { tags.push({ tag: tag, type: type, count: count, value: value }); }
    var SHORT = 3, LONG = 4, RATIONAL = 5, UNDEF = 7, ASCII = 2;
    add(256, LONG, 1, w); add(257, LONG, 1, h);
    add(258, SHORT, 4, [8, 8, 8, 8]);
    add(259, SHORT, 1, packed ? 8 : 1);
    add(262, SHORT, 1, 5);                               // separated (CMYK)
    add(273, LONG, 1, 0);                                // strip offset, set below
    add(277, SHORT, 1, 4); add(278, LONG, 1, h); add(279, LONG, 1, data.length);
    add(282, RATIONAL, 1, [300, 1]); add(283, RATIONAL, 1, [300, 1]);
    add(284, SHORT, 1, 1); add(296, SHORT, 1, 2);
    add(305, ASCII, 0, "orOS\u0000");
    add(332, SHORT, 1, 1);                               // ink set: CMYK
    if (xmp && xmp.length) add(700, 1, xmp.length, xmp);      // XMP (the AI mark, picture information)
    if (icc && icc.length) add(34675, UNDEF, icc.length, icc);
    tags.sort(function (a, b) { return a.tag - b.tag; });
    var ifdLen = 2 + tags.length * 12 + 4, valAt = 8 + ifdLen, size = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1 };
    var head = new Uint8Array(8 + ifdLen), dv = new DataView(head.buffer);
    head.set([0x49, 0x49, 42, 0]); dv.setUint32(4, 8, true); dv.setUint16(8, tags.length, true);
    var vals = [], vlen = 0;
    tags.forEach(function (t, i) {
      if (t.type === ASCII) t.count = t.value.length;
      var e = 10 + i * 12, n = size[t.type] * t.count;
      dv.setUint16(e, t.tag, true); dv.setUint16(e + 2, t.type, true); dv.setUint32(e + 4, t.count, true);
      var bytes = new Uint8Array(n), bv = new DataView(bytes.buffer);
      if (t.type === SHORT) [].concat(t.value).forEach(function (v, j) { bv.setUint16(j * 2, v, true); });
      else if (t.type === LONG) [].concat(t.value).forEach(function (v, j) { bv.setUint32(j * 4, v, true); });
      else if (t.type === RATIONAL) { bv.setUint32(0, t.value[0], true); bv.setUint32(4, t.value[1], true); }
      else if (t.type === ASCII) bytes.set(ascii(t.value));
      else bytes.set(t.value);
      if (n <= 4) head.set(bytes, e + 8);
      else {
        if (vlen & 1) { vals.push(new Uint8Array(1)); vlen++; }
        dv.setUint32(e + 8, valAt + vlen, true); vals.push(bytes); vlen += n;
      }
      t.entry = e;
    });
    if (vlen & 1) { vals.push(new Uint8Array(1)); vlen++; }
    var strip = tags.filter(function (t) { return t.tag === 273; })[0];
    dv.setUint32(strip.entry + 8, valAt + vlen, true);
    return concat([head].concat(vals, [data]));
  }
  function tiffCmyk(img, o) {
    var cm = cmyk(img, o.conv), icc = o.icc ? new Uint8Array(o.icc) : null;
    var xmp = o.xmp ? (typeof o.xmp === "string" ? new TextEncoder().encode(o.xmp) : o.xmp) : null;
    var pack = o.deflate === false ? Promise.resolve(null) : deflate(cm);
    return pack.then(function (z) { return tiffFromCmyk(img.width, img.height, z || cm, !!z, icc, xmp); });
  }

  // ---------- the vendored encoders (browser) ----------
  var loads = {};
  function once(key, fn) {
    if (!loads[key]) { loads[key] = fn(); loads[key].catch(function () { loads[key] = null; }); }
    return loads[key];
  }
  function dynImport(u) { return import(u); }          // a classic script may import a module (no eval: CSP)
  function avifModule() {
    return once("avif", function () {
      return dynImport(url("vendor/jsquash/avif/avif_enc.js")).then(function (m) { return m.default({ noInitialRun: true }); });
    });
  }
  function pngModule() {
    return once("png", function () {
      return dynImport(url("vendor/jsquash/oxipng/squoosh_oxipng.js")).then(function (m) { return m.default().then(function () { return m; }); });
    });
  }
  var AVIF_DEF = { quality: 50, qualityAlpha: -1, denoiseLevel: 0, tileColsLog2: 0, tileRowsLog2: 0, speed: 6, subsample: 1,
    chromaDeltaQ: false, sharpness: 0, tune: 0, enableSharpYUV: false, bitDepth: 8, lossless: false };
  function avifOpts(o) {
    var x = {};
    Object.keys(AVIF_DEF).forEach(function (k) { x[k] = AVIF_DEF[k]; });
    x.quality = clampQ(o && o.quality, 60);
    if (o && o.lossless) { x.lossless = true; x.quality = 100; x.qualityAlpha = -1; x.subsample = 3; }
    return x;
  }
  function avif(img, o) {
    return avifModule().then(function (M) {
      var out = M.encode(new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength), img.width, img.height, avifOpts(o || {}));
      if (!out) throw new Error("encode");
      return new Uint8Array(out.buffer ? out.buffer : out);
    });
  }
  function pngSmaller(bytes, o) {
    var level = Math.max(1, Math.min(6, Math.round(+(o && o.level) || 2)));
    return pngModule().then(function (m) {
      var out = m.optimise(new Uint8Array(bytes), level, false, false);
      out = new Uint8Array(out.buffer ? out.buffer : out);
      return out.length && out.length < bytes.length ? out : bytes;
    });
  }
  function script(src, test) {
    if (test()) return Promise.resolve();
    return new Promise(function (res, rej) {
      var s = document.createElement("script");
      s.src = src;
      s.onload = function () { if (test()) res(); else rej(new Error("load")); };
      s.onerror = function () { rej(new Error("load")); };
      document.head.appendChild(s);
    });
  }
  // the built-in print profile (Coated FOGRA39) and its conversion
  function cmykReady() {
    return once("cmyk", function () {
      return script(url("designkit/pdfx.js"), function () { return !!(root.orosDK && root.orosDK.pdfx); }).then(function () {
        return fetch(url("vendor/icc/ISOcoated_v2_eci.icc")).then(function (r) { if (!r.ok) throw new Error("icc"); return r.arrayBuffer(); });
      }).then(function (ab) {
        var icc = new Uint8Array(ab), conv = cmykConv(icc, root.orosDK.pdfx);
        if (!conv) throw new Error("icc");
        return { icc: icc, conv: conv, name: "Coated FOGRA39" };
      });
    });
  }
  var KINDS = { avif: { ext: "avif", mime: "image/avif" }, pngs: { ext: "png", mime: "image/png" },
    cmykjpg: { ext: "jpg", mime: "image/jpeg" }, cmyktif: { ext: "tif", mime: "image/tiff" } };
  function pixels(c) {
    var g = c.getContext("2d");
    return g.getImageData(0, 0, c.width, c.height);
  }
  function blobOf(c, mime, q) {
    if (typeof c.convertToBlob === "function") return c.convertToBlob({ type: mime, quality: q });
    return new Promise(function (ok, no) { c.toBlob(function (b) { if (b) ok(b); else no(new Error("encode")); }, mime, q); });
  }
  function encodeCanvas(c, kind, q, o) {
    o = o || {};
    var K = KINDS[kind];
    if (!K) return Promise.reject(new Error("kind"));
    var qq = Math.round((q > 0 && q <= 1 ? q : 0.9) * 100);
    if (kind === "pngs") {
      return blobOf(c, "image/png").then(function (b) { return b.arrayBuffer(); }).then(function (ab) {
        return pngSmaller(new Uint8Array(ab), { level: o.level || 3 });
      }).then(function (u) { return new Blob([u], { type: K.mime }); });
    }
    var img = pixels(c);
    if (kind === "avif") return avif(img, { quality: qq, lossless: o.lossless }).then(function (u) { return new Blob([u], { type: K.mime }); });
    return cmykReady().then(function (P) {
      if (kind === "cmykjpg") return new Blob([jpegCmyk(img, { quality: qq, icc: P.icc, conv: P.conv })], { type: K.mime });
      return tiffCmyk(img, { icc: P.icc, conv: P.conv, xmp: o.xmp }).then(function (u) { return new Blob([u], { type: K.mime }); });
    });
  }
  function load(what) { return what === "avif" ? avifModule() : what === "png" ? pngModule() : cmykReady(); }
  var api = { avif: avif, avifOpts: avifOpts, pngSmaller: pngSmaller, cmyk: cmyk, cmykConv: cmykConv, jpegCmyk: jpegCmyk, tiffCmyk: tiffCmyk,
    jpegFromCmyk: jpegFromCmyk, tiffFromCmyk: tiffFromCmyk, load: load, cmykReady: cmykReady, KINDS: KINDS, encodeCanvas: encodeCanvas,
    MIME: { avif: "image/avif", png: "image/png", jpg: "image/jpeg", tif: "image/tiff" } };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.orosImgEnc = api;
})(typeof window !== "undefined" ? window : this);
