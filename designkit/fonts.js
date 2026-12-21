// ============================================================
// orOS designkit — fonts.js (v1.9.0)
// Font families a Layout document names besides the built-in Noto
// ones. Owner: Layout.
//   - "fs_<id>": a Fontsource family (open licences, mostly SIL OFL),
//     fetched as TTF subset files on demand and kept in this
//     device's Cache Storage, so it works offline after its first use.
//   - "uf_<16 hex>": a font file of the user's, stored once on the
//     orOS disk as /internal/Fonts/<sha256>.ttf (Vault syncs it like
//     any file; a document keeps only the file name). The files on
//     the disk are the user's font library on every device.
// A style names the family in ext.fam and keeps its built-in `font`
// as the stand-in (designkit/text.js); the document lists its
// families in setup.ext.fonts = [{ id, name, fb, r, b, i, bi }]
// (fb = the stand-in, r/b/i/bi = file names of a uf_ family), so a
// device that does not have a font yet still knows its name.
// Fonts are checked before they are kept: TrueType outlines only
// (jsPDF cannot embed PostScript outlines), never a font whose
// licence forbids embedding (OS/2 fsType "restricted"), ≤ 15 MB. A
// WOFF or WOFF2 file is unpacked to TTF/OTF first (WOFF2 since 1.1.0:
// vendor/brotli/ loads on the first .woff2 only).
// 1.1.0 (Settings › Fonts, FM-1) adds, without changing what 1.0
// callers get: coverage() (which Greek, polytonic, Latin and Cyrillic
// letters a font has), licence() (what the file says about its
// licence, fsType in plain categories, open: OFL / Apache), inspect(),
// library({ all: true }) (PostScript-outline files too, marked cff),
// remove() (a font file to the orOS Trash) and catalog() entries
// with poly (greek-ext) and lic (the Fontsource licence id).
// 1.2.0 (FM-2) adds cols: font collections and notes, the synced
// slice "fonts" (section 8), and keepOffline() for a collection.
// 1.3.0 (FM-3) adds ttcFace(): one face of a .ttc/.otc collection.
// 1.4.0 (FM-6) adds uses(): where a family is used (documents, Writer,
// the font of orOS), from what the caller read.
// 1.5.0 (FM-7) adds overview(): the families the person can use, with
// letters, kind, licence and collections, for the Assistant and orOS
// Gate (list_fonts), from what the caller read.
// 1.6.0 (vector wave V5) adds outliner() and outlineGlyphs(): TrueType
// glyph outlines as path commands, for text to outlines.
// 1.7.0 (LY-PORT-F) adds twins(): match() falls back to the free font
// with the same widths (Calibri → Carlito, Arial → Liberation Sans…).
// 1.8.0 (LY-FONTDIR2): info() also gives ps, the PostScript name (name
// ID 6), the name a PDF calls the font by.
// 1.9.0 (OTF-CFF, Chris 2026-12-12 «Ναι, μετατροπή στη συσκευή»):
// toTrueType() turns a font with PostScript (CFF) outlines into a
// TrueType one on the device (vendor/pdf-lib fontkit reads the
// outlines, loaded on the first such font only; cubic curves become
// quadratic within 1/4000 em, contours turn clockwise), and
// importFile() keeps a .otf that way instead of refusing it (also for
// Settings › Fonts and Atelier, which kept PostScript outlines as such).
// Exposes orosDK.fonts (browser) or module.exports (Node: the pure
// parts).
// ============================================================
(function (root) {
  "use strict";

  var T;
  if (typeof module !== "undefined" && module.exports) T = require("./text.js");
  else T = root.orosDK.text;

  var FOLDER = "/internal/Fonts";
  var FILE_RE = /^[0-9a-f]{64}\.ttf$/;
  var MAX = 15 * 1024 * 1024, MAX_FONTS = 40;
  var CACHE = "oros-atelier-fonts";        // shared with Atelier (same files)
  var CATALOG = "https://api.fontsource.org/v1/fonts";
  var CDN = "https://cdn.jsdelivr.net/fontsource/fonts/";
  var SUBSETS = ["latin", "latin-ext", "greek", "greek-ext"];
  var BUILTIN = ["serif", "sans", "mono"];

  // ---------- 1. Ids and names ----------
  function isFam(id) { return typeof id === "string" && id.length <= 63 && T.FAM_RE.test(id); }
  function fsIdOf(slug) { return "fs_" + String(slug).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""); }
  function fsSlug(id) { return id.slice(3).replace(/_/g, "-"); }
  function ufIdOf(file) { return "uf_" + file.slice(0, 16); }
  // "Times New Roman" / "TimesNewRomanPS-BoldMT" / "ABCDEF+Constantia,Bold"
  // → "timesnewroman" / "constantia": what two names of one family share.
  var STYLE_WORDS = /(regular|book|normal|medium|semibold|demibold|bold|extrabold|black|heavy|light|thin|italic|oblique|condensed|ps|mt)$/;
  function squash(name) {
    var s = String(name || "").replace(/^[A-Z]{6}\+/, "").split(/[-,]/)[0].toLowerCase().replace(/[^a-z0-9]/g, "");
    var prev;
    do { prev = s; s = s.replace(STYLE_WORDS, ""); } while (s !== prev && s.length > 3);
    return s;
  }

  // ---------- 2. Font files ----------
  function tables(dv) {
    var n = dv.getUint16(4), out = {};
    for (var t = 0; t < n; t++) {
      var off = 12 + t * 16;
      var tag = String.fromCharCode(dv.getUint8(off), dv.getUint8(off + 1), dv.getUint8(off + 2), dv.getUint8(off + 3));
      out[tag] = { off: dv.getUint32(off + 8), len: dv.getUint32(off + 12) };
    }
    return out;
  }
  function utf16(dv, o, n) {
    var s = "";
    for (var i = 0; i + 1 < n; i += 2) s += String.fromCharCode(dv.getUint16(o + i));
    return s;
  }
  function latin1(dv, o, n) {
    var s = "";
    for (var i = 0; i < n; i++) s += String.fromCharCode(dv.getUint8(o + i));
    return s;
  }
  // The name table's strings with these ids → { id: { rank, s } }
  // (Windows English first, then any Windows, then Mac Roman).
  function nameStrings(dv, tb, ids) {
    var names = {};
    if (!tb.name) return names;
    var o = tb.name.off, count = dv.getUint16(o + 2), str = o + dv.getUint16(o + 4);
    for (var r = 0; r < count; r++) {
      var ro = o + 6 + r * 12;
      var pid = dv.getUint16(ro), eid = dv.getUint16(ro + 2), lang = dv.getUint16(ro + 4), nid = dv.getUint16(ro + 6);
      var len = dv.getUint16(ro + 8), off = str + dv.getUint16(ro + 10);
      if (ids.indexOf(nid) < 0 || off + len > dv.byteLength) continue;
      var rank = pid === 3 && lang === 0x409 ? 3 : pid === 3 ? 2 : pid === 1 && eid === 0 ? 1 : 0;
      if (!rank || (names[nid] && names[nid].rank >= rank)) continue;
      names[nid] = { rank: rank, s: (pid === 3 ? utf16(dv, off, len) : latin1(dv, off, len)).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim() };
    }
    return names;
  }
  // What a TTF says about itself: { family, sub, b, i, fb, fsType,
  // glyf } (family / sub: the typographic names, else the legacy ones).
  function info(buf) {
    var dv = new DataView(buf), tb = tables(dv), names = nameStrings(dv, tb, [1, 2, 6, 16, 17]);
    Object.keys(names).forEach(function (k) { names[k].s = names[k].s.replace(/[\u0000-\u001F]/g, "").trim(); });
    var fam = (names[16] || names[1] || {}).s || "", sub = (names[17] || names[2] || {}).s || "";
    var b = 0, i = 0, fsType = 0, fb = "serif";
    if (tb["OS/2"]) {
      var os = tb["OS/2"].off, sel = dv.getUint16(os + 62);
      fsType = dv.getUint16(os + 8);
      i = sel & 1 ? 1 : 0; b = sel & 32 ? 1 : 0;
      var pan = dv.getUint8(os + 32), serif = dv.getUint8(os + 33), prop = dv.getUint8(os + 35);
      if (pan === 2 && serif >= 11 && serif <= 13) fb = "sans";
      if (pan === 2 && prop === 9) fb = "mono";
    } else if (tb.head) {
      var ms = dv.getUint16(tb.head.off + 44);
      b = ms & 1 ? 1 : 0; i = ms & 2 ? 1 : 0;
    }
    if (/sans/i.test(fam)) fb = "sans";
    if (/mono|code|courier/i.test(fam)) fb = "mono";
    return { family: fam.slice(0, 60), sub: sub.slice(0, 40), b: b, i: i, fb: fb, fsType: fsType, glyf: !!tb.glyf, ps: ((names[6] || {}).s || "").slice(0, 80) };
  }

  // A WOFF (1.0) file → the TTF it packs (zlib through
  // DecompressionStream); a WOFF2 one through woff2() (1.1.0).
  // Promise of an ArrayBuffer, or null.
  function unwoff(buf) {
    var dv = new DataView(buf);
    if (buf.byteLength >= 48 && latin1(dv, 0, 4) === "wOF2") {
      return brotli().then(function (b) { return woff2(buf, b.decompress); }).then(null, function () { return null; });
    }
    if (latin1(dv, 0, 4) !== "wOFF") return Promise.resolve(buf);
    if (typeof DecompressionStream === "undefined") return Promise.resolve(null);
    var n = dv.getUint16(12), dir = [];
    for (var t = 0; t < n; t++) {
      var o = 44 + t * 20;
      dir.push({ tag: dv.getUint32(o), off: dv.getUint32(o + 4), clen: dv.getUint32(o + 8), olen: dv.getUint32(o + 12), sum: dv.getUint32(o + 16) });
    }
    return Promise.all(dir.map(function (d) {
      var raw = new Uint8Array(buf, d.off, d.clen);
      if (d.clen >= d.olen) return Promise.resolve(raw.slice(0));
      var stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate"));
      return new Response(stream).arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
    })).then(function (datas) {
      var size = 12 + 16 * n;
      datas.forEach(function (d) { size += (d.length + 3) & ~3; });
      if (size > MAX) return null;
      var out = new Uint8Array(size), ov = new DataView(out.buffer), pos = 12 + 16 * n;
      ov.setUint32(0, dv.getUint32(4));
      ov.setUint16(4, n);
      var p2 = 1, lg = 0;
      while (p2 * 2 <= n) { p2 *= 2; lg++; }
      ov.setUint16(6, p2 * 16); ov.setUint16(8, lg); ov.setUint16(10, n * 16 - p2 * 16);
      dir.forEach(function (d, k) {
        var e = 12 + k * 16;
        ov.setUint32(e, d.tag); ov.setUint32(e + 4, d.sum); ov.setUint32(e + 8, pos); ov.setUint32(e + 12, datas[k].length);
        out.set(datas[k], pos);
        pos += (datas[k].length + 3) & ~3;
      });
      return out.buffer;
    }, function () { return null; });
  }

  // ---------- 2b. WOFF2 (1.1.0) ----------
  // A WOFF2 file → the TTF/OTF it packs, as the W3C WOFF2 spec builds
  // it back: one Brotli stream holds every table; "glyf"/"loca" may
  // come transformed (version 0) and "hmtx" too (version 1). Pure: the
  // Brotli decoder is passed in. Throws on anything it does not
  // understand; font collections (ttcf) are refused.
  var KNOWN = ["cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep", "CFF ", "VORG", "EBDT", "EBLC", "gasp", "hdmx", "kern", "LTSH", "PCLT", "VDMX", "vhea", "vmtx", "BASE", "GDEF", "GPOS", "GSUB", "EBSC", "JSTF", "MATH", "CBDT", "CBLC", "COLR", "CPAL", "SVG ", "sbix", "acnt", "avar", "bdat", "bloc", "bsln", "cvar", "fdsc", "feat", "fmtx", "fvar", "gvar", "hsty", "just", "lcar", "mort", "morx", "opbd", "prop", "trak", "Zapf", "Silf", "Glat", "Gloc", "Feat", "Sill"];
  function tagNum(tag) { return ((tag.charCodeAt(0) << 24) | (tag.charCodeAt(1) << 16) | (tag.charCodeAt(2) << 8) | tag.charCodeAt(3)) >>> 0; }
  function Reader(u8, off, end) { this.b = u8; this.p = off || 0; this.end = end === undefined ? u8.length : end; }
  Reader.prototype.need = function (n) { if (this.p + n > this.end) throw new Error("woff2: short"); };
  Reader.prototype.u8 = function () { this.need(1); return this.b[this.p++]; };
  Reader.prototype.u16 = function () { this.need(2); var v = (this.b[this.p] << 8) | this.b[this.p + 1]; this.p += 2; return v; };
  Reader.prototype.i16 = function () { var v = this.u16(); return v & 0x8000 ? v - 0x10000 : v; };
  Reader.prototype.u32 = function () { this.need(4); var b = this.b, p = this.p; this.p += 4; return ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0; };
  Reader.prototype.base128 = function () {
    var v = 0;
    for (var i = 0; i < 5; i++) {
      var c = this.u8();
      if (i === 0 && c === 0x80) throw new Error("woff2: base128");
      if (v & 0xFE000000) throw new Error("woff2: base128");
      v = (v * 128) + (c & 0x7F);
      if (!(c & 0x80)) return v;
    }
    throw new Error("woff2: base128");
  };
  Reader.prototype.u255 = function () {
    var c = this.u8();
    if (c === 253) return this.u16();
    if (c === 255) return this.u8() + 253;
    if (c === 254) return this.u8() + 506;
    return c;
  };
  Reader.prototype.bytes = function (n) { this.need(n); var v = this.b.subarray(this.p, this.p + n); this.p += n; return v; };

  // Growable byte writer (big endian).
  function Writer(n) { this.b = new Uint8Array(n || 1024); this.p = 0; }
  Writer.prototype.room = function (n) {
    if (this.p + n <= this.b.length) return;
    var len = this.b.length * 2;
    while (len < this.p + n) len *= 2;
    var nb = new Uint8Array(len); nb.set(this.b.subarray(0, this.p)); this.b = nb;
  };
  Writer.prototype.u8 = function (v) { this.room(1); this.b[this.p++] = v & 255; };
  Writer.prototype.u16 = function (v) { this.room(2); this.b[this.p++] = (v >> 8) & 255; this.b[this.p++] = v & 255; };
  Writer.prototype.u32 = function (v) { this.room(4); this.b[this.p++] = (v >>> 24) & 255; this.b[this.p++] = (v >>> 16) & 255; this.b[this.p++] = (v >>> 8) & 255; this.b[this.p++] = v & 255; };
  Writer.prototype.put = function (u8) { this.room(u8.length); this.b.set(u8, this.p); this.p += u8.length; };
  Writer.prototype.pad4 = function () { while (this.p & 3) this.u8(0); };
  Writer.prototype.out = function () { return this.b.slice(0, this.p); };

  function withSign(flag, v) { return flag & 1 ? v : -v; }
  // The transformed glyf table → { glyf, loca, xMin[] } (W3C WOFF2 §5.1).
  function unglyf(data, locaFormat) {
    var r = new Reader(data);
    r.u16();                                       // reserved
    var opt = r.u16(), nGlyphs = r.u16(), fmt = r.u16();
    var sizes = [];
    for (var k = 0; k < 7; k++) sizes.push(r.u32());
    var off = r.p, streams = [];
    sizes.forEach(function (n) { if (off + n > data.length) throw new Error("woff2: glyf streams"); streams.push(new Reader(data, off, off + n)); off += n; });
    var nCont = streams[0], nPts = streams[1], flags = streams[2], gl = streams[3], comp = streams[4], bbox = streams[5], instr = streams[6];
    var bmLen = ((nGlyphs + 31) >> 5) << 2, bm = bbox.bytes(bmLen);
    var ov = null;                                 // OVERLAP_SIMPLE bits, after the streams
    if (opt & 1) { if (off + ((nGlyphs + 7) >> 3) > data.length) throw new Error("woff2: overlap"); ov = data.subarray(off, off + ((nGlyphs + 7) >> 3)); }
    var out = new Writer(Math.max(1024, data.length * 2)), loca = [], xMin = new Int16Array(nGlyphs);
    for (var g = 0; g < nGlyphs; g++) {
      loca.push(out.p);
      var nc = nCont.i16(), hasBox = bm[g >> 3] & (0x80 >> (g & 7));
      if (nc === 0) { if (hasBox) throw new Error("woff2: empty glyph box"); continue; }
      if (nc === -1) {
        if (!hasBox) throw new Error("woff2: composite box");
        var bx = [bbox.i16(), bbox.i16(), bbox.i16(), bbox.i16()];
        var start = comp.p, more = true, instrs = false;
        while (more) {
          var f = comp.u16();
          comp.u16();                              // glyph index
          comp.bytes(f & 1 ? 4 : 2);
          if (f & 0x8) comp.bytes(2); else if (f & 0x40) comp.bytes(4); else if (f & 0x80) comp.bytes(8);
          if (f & 0x100) instrs = true;
          more = !!(f & 0x20);
        }
        var cbytes = data.subarray(start, comp.p);
        out.u16(0xFFFF); bx.forEach(function (v) { out.u16(v & 0xFFFF); });
        out.put(cbytes);
        if (instrs) { var il = gl.u255(); out.u16(il); out.put(instr.bytes(il)); }
        xMin[g] = bx[0];
      } else if (nc > 0) {
        var ends = [], total = 0;
        for (var c = 0; c < nc; c++) { total += nPts.u255(); ends.push(total - 1); }
        var xs = new Int32Array(total), ys = new Int32Array(total), on = new Uint8Array(total), x = 0, y = 0;
        for (var i = 0; i < total; i++) {
          var fl = flags.u8(), dx, dy, b0, b1, b2;
          on[i] = fl & 0x80 ? 0 : 1; fl &= 0x7F;
          if (fl < 10) { dx = 0; dy = withSign(fl, ((fl & 14) << 7) + gl.u8()); }
          else if (fl < 20) { dx = withSign(fl, (((fl - 10) & 14) << 7) + gl.u8()); dy = 0; }
          else if (fl < 84) { b0 = fl - 20; b1 = gl.u8(); dx = withSign(fl, 1 + (b0 & 0x30) + (b1 >> 4)); dy = withSign(fl >> 1, 1 + ((b0 & 0x0C) << 2) + (b1 & 0x0F)); }
          else if (fl < 120) { b0 = fl - 84; b1 = gl.u8(); b2 = gl.u8(); dx = withSign(fl, 1 + (Math.floor(b0 / 12) << 8) + b1); dy = withSign(fl >> 1, 1 + (((b0 % 12) >> 2) << 8) + b2); }
          else if (fl < 124) { b0 = gl.u8(); b1 = gl.u8(); b2 = gl.u8(); dx = withSign(fl, (b0 << 4) + (b1 >> 4)); dy = withSign(fl >> 1, ((b1 & 0x0F) << 8) + b2); }
          else { b0 = gl.u16(); b1 = gl.u16(); dx = withSign(fl, b0); dy = withSign(fl >> 1, b1); }
          x += dx; y += dy; xs[i] = x; ys[i] = y;
        }
        var ilen = gl.u255(), ins = instr.bytes(ilen), box;
        if (hasBox) box = [bbox.i16(), bbox.i16(), bbox.i16(), bbox.i16()];
        else {
          box = [xs[0], ys[0], xs[0], ys[0]];
          for (var q = 1; q < total; q++) { box[0] = Math.min(box[0], xs[q]); box[1] = Math.min(box[1], ys[q]); box[2] = Math.max(box[2], xs[q]); box[3] = Math.max(box[3], ys[q]); }
        }
        xMin[g] = box[0];
        out.u16(nc); box.forEach(function (v) { out.u16(v & 0xFFFF); });
        ends.forEach(function (e) { out.u16(e); });
        out.u16(ilen); out.put(ins);
        // flags + coordinates, plain TrueType encoding (short where it fits)
        var fw = [], xw = new Writer(total * 2 + 4), yw = new Writer(total * 2 + 4), px = 0, py = 0;
        for (var j = 0; j < total; j++) {
          var f2 = on[j] ? 1 : 0, ddx = xs[j] - px, ddy = ys[j] - py;
          if (ddx === 0) f2 |= 0x10;
          else if (ddx > -256 && ddx < 256) { f2 |= 0x02 | (ddx > 0 ? 0x10 : 0); xw.u8(Math.abs(ddx)); }
          else xw.u16(ddx & 0xFFFF);
          if (ddy === 0) f2 |= 0x20;
          else if (ddy > -256 && ddy < 256) { f2 |= 0x04 | (ddy > 0 ? 0x20 : 0); yw.u8(Math.abs(ddy)); }
          else yw.u16(ddy & 0xFFFF);
          if (j === 0 && ov && (ov[g >> 3] & (0x80 >> (g & 7)))) f2 |= 0x40;
          fw.push(f2); px = xs[j]; py = ys[j];
        }
        fw.forEach(function (v) { out.u8(v); });
        out.put(xw.out()); out.put(yw.out());
      } else throw new Error("woff2: contours");
      out.pad4();
    }
    loca.push(out.p);
    var glyf = out.out(), lw = new Writer((nGlyphs + 1) * 4);
    var lf = locaFormat === undefined ? fmt : locaFormat;
    loca.forEach(function (o) { if (lf) lw.u32(o); else lw.u16(o >> 1); });
    return { glyf: glyf, loca: lw.out(), xMin: xMin, nGlyphs: nGlyphs, fmt: fmt };
  }
  // The transformed hmtx table (W3C WOFF2 §5.4).
  function unhmtx(data, nH, nGlyphs, xMin) {
    var r = new Reader(data), f = r.u8(), adv = [], lsb = [];
    for (var i = 0; i < nH; i++) adv.push(r.u16());
    for (i = 0; i < nH; i++) lsb.push(f & 1 ? xMin[i] : r.i16());
    for (i = nH; i < nGlyphs; i++) lsb.push(f & 2 ? xMin[i] : r.i16());
    var w = new Writer(nH * 4 + (nGlyphs - nH) * 2);
    for (i = 0; i < nGlyphs; i++) { if (i < nH) w.u16(adv[i]); w.u16(lsb[i] & 0xFFFF); }
    return w.out();
  }
  function checksum(u8) {
    var sum = 0, n = u8.length;
    for (var i = 0; i < n; i += 4) sum = (sum + (((u8[i] << 24) | ((u8[i + 1] || 0) << 16) | ((u8[i + 2] || 0) << 8) | (u8[i + 3] || 0)) >>> 0)) >>> 0;
    return sum;
  }
  // { tag: Uint8Array } → an sfnt ArrayBuffer (tables sorted, 4-aligned,
  // checksums and head.checkSumAdjustment set).
  function sfnt(flavor, tbls) {
    var tags = Object.keys(tbls).sort(function (a, b) { return tagNum(a) - tagNum(b); }), n = tags.length;
    if (tbls.head && tbls.head.length >= 12) { tbls.head = tbls.head.slice(); tbls.head.set([0, 0, 0, 0], 8); }
    var size = 12 + 16 * n;
    tags.forEach(function (t) { size += (tbls[t].length + 3) & ~3; });
    if (size > MAX) throw new Error("woff2: size");
    var out = new Uint8Array(size), dv = new DataView(out.buffer), pos = 12 + 16 * n, p2 = 1, lg = 0;
    while (p2 * 2 <= n) { p2 *= 2; lg++; }
    dv.setUint32(0, flavor); dv.setUint16(4, n); dv.setUint16(6, p2 * 16); dv.setUint16(8, lg); dv.setUint16(10, n * 16 - p2 * 16);
    var headAt = -1;
    tags.forEach(function (t, k) {
      var d = tbls[t], e = 12 + k * 16;
      dv.setUint32(e, tagNum(t)); dv.setUint32(e + 4, checksum(d)); dv.setUint32(e + 8, pos); dv.setUint32(e + 12, d.length);
      out.set(d, pos);
      if (t === "head") headAt = pos;
      pos += (d.length + 3) & ~3;
    });
    if (headAt >= 0) dv.setUint32(headAt + 8, (0xB1B0AFBA - checksum(out)) >>> 0);
    return out.buffer;
  }
  function woff2(buf, decompress) {
    var u8 = new Uint8Array(buf), r = new Reader(u8);
    if (r.u32() !== 0x774F4632) throw new Error("woff2: signature");
    var flavor = r.u32();
    if (flavor === 0x74746366) throw new Error("woff2: collection");
    r.u32();                                       // length
    var n = r.u16();
    r.u16(); r.u32();                              // reserved, totalSfntSize
    var clen = r.u32();
    r.p = 48;
    if (!n || n > 200) throw new Error("woff2: tables");
    var dir = [];
    for (var t = 0; t < n; t++) {
      var fl = r.u8(), tag = (fl & 0x3F) === 0x3F ? String.fromCharCode(r.u8(), r.u8(), r.u8(), r.u8()) : KNOWN[fl & 0x3F];
      var ver = fl >> 6, olen = r.base128(), tr = (tag === "glyf" || tag === "loca") ? ver === 0 : ver !== 0;
      var len = tr ? r.base128() : olen;
      if (olen > MAX || len > MAX) throw new Error("woff2: table size");
      dir.push({ tag: tag, ver: ver, olen: olen, len: len, tr: tr });
    }
    if (r.p + clen > u8.length) throw new Error("woff2: short");
    var raw = decompress(u8.subarray(r.p, r.p + clen));
    if (!raw) throw new Error("woff2: brotli");
    raw = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    var tbls = {}, at = 0, byTag = {};
    dir.forEach(function (d) {
      if (at + d.len > raw.length) throw new Error("woff2: data");
      byTag[d.tag] = d; d.data = raw.subarray(at, at + d.len); at += d.len;
    });
    var gx = null;
    if (byTag.glyf && byTag.glyf.tr) {
      if (byTag.glyf.ver !== 0 || !byTag.loca || !byTag.loca.tr) throw new Error("woff2: glyf");
      var hd = byTag.head && byTag.head.data;
      gx = unglyf(byTag.glyf.data, hd && hd.length >= 52 ? ((hd[50] << 8) | hd[51]) : undefined);
      tbls.glyf = gx.glyf; tbls.loca = gx.loca;
    }
    dir.forEach(function (d) {
      if (d.tag === "glyf" || d.tag === "loca") { if (!d.tr) tbls[d.tag] = d.data.slice(); return; }
      if (!d.tr) { tbls[d.tag] = d.data.slice(); return; }
      if (d.tag === "hmtx" && d.ver === 1 && gx && byTag.hhea && byTag.maxp) {
        var hh = byTag.hhea.data, mp = byTag.maxp.data;
        tbls.hmtx = unhmtx(d.data, (hh[34] << 8) | hh[35], (mp[4] << 8) | mp[5], gx.xMin);
        return;
      }
      throw new Error("woff2: transform " + d.tag);
    });
    return sfnt(flavor, tbls);
  }
  // The Brotli decoder (vendor/brotli/, Apache-2.0 + MIT), once.
  var brotliP = null;
  function brotli() {
    if (root.orosBrotli) return Promise.resolve(root.orosBrotli);
    if (typeof module !== "undefined" && module.exports && typeof require === "function") {
      require("../vendor/brotli/brotli.min.js");
      return Promise.resolve(globalThis.orosBrotli);
    }
    if (brotliP) return brotliP;
    brotliP = new Promise(function (resolve, reject) {
      var s = document.createElement("script"), v = root.orosI18n && root.orosI18n.ver;
      s.src = "../vendor/brotli/brotli.min.js" + (v ? "?v=" + encodeURIComponent(v) : "");
      s.onload = function () { if (root.orosBrotli) resolve(root.orosBrotli); else reject(new Error("brotli")); };
      s.onerror = function () { reject(new Error("brotli")); };
      document.head.appendChild(s);
    });
    brotliP.then(null, function () { brotliP = null; });
    return brotliP;
  }


  // ---------- 2b. PostScript (CFF) outlines → TrueType (1.9.0) ----------
  var kitP = null;
  function kit() {
    if (root.fontkit) return Promise.resolve(root.fontkit);
    if (typeof module !== "undefined" && module.exports && typeof require === "function") return Promise.resolve(require("../vendor/pdf-lib/fontkit.umd.min.js"));
    if (kitP) return kitP;
    kitP = new Promise(function (resolve, reject) {
      var sc = document.createElement("script"), v = root.orosI18n && root.orosI18n.ver;
      sc.src = "../vendor/pdf-lib/fontkit.umd.min.js" + (v ? "?v=" + encodeURIComponent(v) : "");
      sc.onload = function () { if (root.fontkit) resolve(root.fontkit); else reject(new Error("fontkit")); };
      sc.onerror = function () { reject(new Error("fontkit")); };
      document.head.appendChild(sc);
    });
    kitP.then(null, function () { kitP = null; });
    return kitP;
  }
  // one cubic → [[cx, cy, x, y], …] quadratics within tol
  function cubicToQuads(x0, y0, x1, y1, x2, y2, x3, y3, tol) {
    var dx = x3 - 3 * x2 + 3 * x1 - x0, dy = y3 - 3 * y2 + 3 * y1 - y0;
    var err = Math.sqrt(3) / 36 * Math.sqrt(dx * dx + dy * dy);
    var n = Math.max(1, Math.min(32, Math.ceil(Math.cbrt(err / tol)))), out = [];
    function at(t) {
      var u = 1 - t;
      return [u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3];
    }
    function d(t) {   // derivative / 3
      var u = 1 - t;
      return [u * u * (x1 - x0) + 2 * u * t * (x2 - x1) + t * t * (x3 - x2), u * u * (y1 - y0) + 2 * u * t * (y2 - y1) + t * t * (y3 - y2)];
    }
    for (var i = 0; i < n; i++) {
      var ta = i / n, tb = (i + 1) / n, h = (tb - ta);
      var a = at(ta), b = at(tb), da = d(ta), db = d(tb);
      // the piece as a cubic: c1 = a + h·da, c2 = b − h·db; its best quadratic control
      var c1x = a[0] + h * da[0], c1y = a[1] + h * da[1], c2x = b[0] - h * db[0], c2y = b[1] - h * db[1];
      out.push([(3 * (c1x + c2x) - a[0] - b[0]) / 4, (3 * (c1y + c2y) - a[1] - b[1]) / 4, b[0], b[1]]);
    }
    return out;
  }
  // path commands (fontkit) → contours [[{ x, y, on }]], TrueType order
  function ttContours(cmds, tol) {
    var list = [], cur = null, px = 0, py = 0;
    function end() {
      if (!cur) return;
      var pts = cur, f = pts[0], l = pts[pts.length - 1];
      if (pts.length > 1 && l.on && l.x === f.x && l.y === f.y) pts.pop();
      var q = [];
      pts.forEach(function (p) { var b = q[q.length - 1]; if (!b || b.x !== p.x || b.y !== p.y || b.on !== p.on) q.push(p); });
      if (q.length >= 3) {
        q.reverse();   // PostScript contours run counter-clockwise, TrueType ones clockwise
        var k = 0;
        while (k < q.length && !q[k].on) k++;
        if (k < q.length) list.push(q.slice(k).concat(q.slice(0, k)));
      }
      cur = null;
    }
    function pt(x, y, on) { cur.push({ x: Math.round(x), y: Math.round(y), on: on }); }
    (cmds || []).forEach(function (c) {
      var a = c.args || [];
      if (c.command === "moveTo") { end(); cur = []; px = a[0]; py = a[1]; pt(px, py, true); return; }
      if (!cur) { cur = []; pt(px, py, true); }
      if (c.command === "lineTo") { px = a[0]; py = a[1]; pt(px, py, true); }
      else if (c.command === "quadraticCurveTo") { pt(a[0], a[1], false); px = a[2]; py = a[3]; pt(px, py, true); }
      else if (c.command === "bezierCurveTo") {
        cubicToQuads(px, py, a[0], a[1], a[2], a[3], a[4], a[5], tol).forEach(function (q) { pt(q[0], q[1], false); pt(q[2], q[3], true); });
        px = a[4]; py = a[5];
      } else if (c.command === "closePath") end();
    });
    end();
    return list;
  }
  // contours → { bytes (Uint8Array, 4-aligned), box, points }
  function glyfBytes(cs) {
    if (!cs.length) return { bytes: new Uint8Array(0), box: null, points: 0 };
    var all = [].concat.apply([], cs), n = all.length;
    var box = [Infinity, Infinity, -Infinity, -Infinity];
    all.forEach(function (p) { box[0] = Math.min(box[0], p.x); box[1] = Math.min(box[1], p.y); box[2] = Math.max(box[2], p.x); box[3] = Math.max(box[3], p.y); });
    var len = 10 + 2 * cs.length + 2 + n + 4 * n, size = (len + 3) & ~3;
    var b = new Uint8Array(size), v = new DataView(b.buffer), o = 0;
    v.setInt16(0, cs.length); v.setInt16(2, box[0]); v.setInt16(4, box[1]); v.setInt16(6, box[2]); v.setInt16(8, box[3]); o = 10;
    var e = -1;
    cs.forEach(function (c) { e += c.length; v.setUint16(o, e); o += 2; });
    v.setUint16(o, 0); o += 2;                                   // no instructions
    all.forEach(function (p) { b[o++] = p.on ? 1 : 0; });       // flags: two-byte deltas
    var lx = 0, ly = 0;
    all.forEach(function (p) { v.setInt16(o, p.x - lx); lx = p.x; o += 2; });
    all.forEach(function (p) { v.setInt16(o, p.y - ly); ly = p.y; o += 2; });
    return { bytes: b, box: box, points: n };
  }
  function sfntTables(buf) {
    var v = new DataView(buf), n = v.getUint16(4), out = {};
    for (var i = 0; i < n; i++) {
      var r = 12 + 16 * i, tag = String.fromCharCode(v.getUint8(r), v.getUint8(r + 1), v.getUint8(r + 2), v.getUint8(r + 3));
      var off = v.getUint32(r + 8), len = v.getUint32(r + 12);
      if (off + len > buf.byteLength) throw new Error("table");
      out[tag] = new Uint8Array(buf, off, len).slice();
    }
    return out;
  }
  function sum32(b) {
    var s = 0, v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = b.byteLength & ~3, i;
    for (i = 0; i < n; i += 4) s = (s + v.getUint32(i)) >>> 0;
    if (n < b.byteLength) { var t = 0; for (i = n; i < b.byteLength; i++) t |= b[i] << (24 - 8 * (i - n)); s = (s + (t >>> 0)) >>> 0; }
    return s;
  }
  function writeSfnt(tables) {
    var tags = Object.keys(tables).sort(), n = tags.length, p = 1, e = 0;
    while (p * 2 <= n) { p *= 2; e++; }
    var size = 12 + 16 * n;
    tags.forEach(function (t) { size += (tables[t].byteLength + 3) & ~3; });
    var out = new Uint8Array(size), v = new DataView(out.buffer), off = 12 + 16 * n, headAt = -1;
    v.setUint32(0, 0x00010000); v.setUint16(4, n); v.setUint16(6, p * 16); v.setUint16(8, e); v.setUint16(10, n * 16 - p * 16);
    tags.forEach(function (t, i) {
      var b = tables[t], r = 12 + 16 * i;
      for (var k = 0; k < 4; k++) v.setUint8(r + k, t.charCodeAt(k));
      v.setUint32(r + 4, sum32(b)); v.setUint32(r + 8, off); v.setUint32(r + 12, b.byteLength);
      out.set(b, off);
      if (t === "head") headAt = off;
      off += (b.byteLength + 3) & ~3;
    });
    if (headAt >= 0) v.setUint32(headAt + 8, (0xB1B0AFBA - sum32(out)) >>> 0);
    return out.buffer;
  }
  // A font with CFF outlines → Promise of the same font with TrueType
  // outlines (ArrayBuffer), or null when it is not one or cannot be.
  function toTrueType(buf) {
    var tb;
    try { tb = sfntTables(buf); } catch (e) { return Promise.resolve(null); }
    if (!tb["CFF "] || tb.glyf || !tb.head || !tb.maxp || !tb.hhea || !tb.hmtx) return Promise.resolve(null);
    return kit().then(function (fk) {
      var font = fk.create(new Uint8Array(buf)), n = font.numGlyphs, upm = font.unitsPerEm || 1000;
      var tol = Math.max(0.25, upm / 4000), parts = [], locs = [0], at = 0, maxP = 0, maxC = 0;
      var box = [Infinity, Infinity, -Infinity, -Infinity], xmin = [];
      for (var g = 0; g < n; g++) {
        var cs = [];
        try { cs = ttContours(font.getGlyph(g).path.commands, tol); } catch (e) { cs = []; }
        var r = glyfBytes(cs);
        parts.push(r.bytes); at += r.bytes.byteLength; locs.push(at);
        maxP = Math.max(maxP, r.points); maxC = Math.max(maxC, cs.length);
        xmin.push(r.box ? r.box[0] : 0);
        if (r.box) { box[0] = Math.min(box[0], r.box[0]); box[1] = Math.min(box[1], r.box[1]); box[2] = Math.max(box[2], r.box[2]); box[3] = Math.max(box[3], r.box[3]); }
      }
      var glyf = new Uint8Array(at), o = 0;
      parts.forEach(function (b) { glyf.set(b, o); o += b.byteLength; });
      var loca = new Uint8Array(4 * (n + 1)), lv = new DataView(loca.buffer);
      locs.forEach(function (x, i) { lv.setUint32(4 * i, x); });
      var head = tb.head.slice(), hv = new DataView(head.buffer);
      hv.setUint32(8, 0); hv.setInt16(50, 1);
      if (box[0] !== Infinity) { hv.setInt16(36, box[0]); hv.setInt16(38, box[1]); hv.setInt16(40, box[2]); hv.setInt16(42, box[3]); }
      var maxp = new Uint8Array(32), mv = new DataView(maxp.buffer);
      mv.setUint32(0, 0x00010000); mv.setUint16(4, n); mv.setUint16(6, maxP); mv.setUint16(8, maxC); mv.setUint16(14, 2);
      // left side bearings = each outline's left edge
      var hmtx = tb.hmtx.slice(), xv = new DataView(hmtx.buffer), nh = new DataView(tb.hhea.buffer, tb.hhea.byteOffset).getUint16(34);
      for (var i = 0; i < n; i++) {
        var pos = i < nh ? 4 * i + 2 : 4 * nh + 2 * (i - nh);
        if (pos + 2 <= hmtx.byteLength) xv.setInt16(pos, xmin[i]);
      }
      var out = {};
      Object.keys(tb).forEach(function (t) { if (t !== "CFF " && t !== "CFF2" && t !== "VORG" && t !== "DSIG") out[t] = tb[t]; });
      out.head = head; out.maxp = maxp; out.hmtx = hmtx; out.glyf = glyf; out.loca = loca;
      return writeSfnt(out);
    }).then(null, function () { return null; });
  }

  // ---------- 2c. What a font covers, what its licence says (1.1.0) ----------
  // Letter sets: [first, last] code point ranges.
  var SETS = {
    // monotonic Greek: the alphabet, tonos and dialytika, ano teleia
    greek: [[0x0386, 0x0386], [0x0387, 0x0387], [0x0388, 0x038A], [0x038C, 0x038C], [0x038E, 0x03A1], [0x03A3, 0x03CE]],
    // polytonic: every letter of Greek Extended
    poly: [[0x1F00, 0x1F15], [0x1F18, 0x1F1D], [0x1F20, 0x1F45], [0x1F48, 0x1F4D], [0x1F50, 0x1F57], [0x1F59, 0x1F59], [0x1F5B, 0x1F5B], [0x1F5D, 0x1F5D], [0x1F5F, 0x1F7D], [0x1F80, 0x1FB4], [0x1FB6, 0x1FBC], [0x1FC2, 0x1FC4], [0x1FC6, 0x1FCC], [0x1FD0, 0x1FD3], [0x1FD6, 0x1FDB], [0x1FE0, 0x1FEC], [0x1FF2, 0x1FF4], [0x1FF6, 0x1FFC]],
    latin: [[0x0020, 0x007E]],
    latinExt: [[0x00A0, 0x017F]],
    cyr: [[0x0401, 0x0401], [0x0410, 0x044F], [0x0451, 0x0451]]
  };
  var SET_KEYS = ["greek", "poly", "latin", "latinExt", "cyr"];
  function setPoints(k) {
    var out = [];
    SETS[k].forEach(function (r) { for (var c = r[0]; c <= r[1]; c++) out.push(c); });
    return out;
  }
  // A font (TTF/OTF ArrayBuffer, or the map of parseTTF) → { greek: {
  // have, total, missing }, poly, latin, latinExt, cyr }; missing: the
  // first 80 letters it lacks, as a string.
  function coverage(src) {
    var map = src && src.byteLength !== undefined ? T.parseTTF(src).map : (src && src.map) || src || {};
    var out = {};
    SET_KEYS.forEach(function (k) {
      var pts = setPoints(k), have = 0, miss = "";
      pts.forEach(function (c) {
        if (map[c]) have++;
        else if (miss.length < 80) miss += String.fromCharCode(c);
      });
      out[k] = { have: have, total: pts.length, missing: miss };
    });
    return out;
  }
  // "full" (every letter), "most" (95% or more), "some" (30% or
  // more), "few" (a handful: a few symbols, no real alphabet), "none".
  function level(c) {
    if (!c || !c.total || !c.have) return "none";
    if (c.have === c.total) return "full";
    var r = c.have / c.total;
    return r >= 0.95 ? "most" : r >= 0.3 ? "some" : "few";
  }
  // Fontsource subsets → the same levels, before a file is fetched.
  function subsetLevels(subs) {
    subs = Array.isArray(subs) ? subs : [];
    function has(s) { return subs.indexOf(s) >= 0 ? "full" : "none"; }
    return { greek: has("greek"), poly: has("greek-ext"), latin: has("latin"), latinExt: has("latin-ext"), cyr: has("cyrillic") };
  }
  var OFL_RE = /SIL Open Font|Open Font Licen[cs]e|\bOFL\b|openfontlicense\.org|scripts\.sil\.org\/OFL/i;
  var APACHE_RE = /Apache Licen[cs]e|apache\.org\/licenses/i;
  // What the file says about its licence: { copyright, version, maker,
  // designer, text (≤ 2000), url (http(s) only), embed: "installable" |
  // "editable" | "print" | "restricted", noSubset, bitmapOnly, kind:
  // "ofl" | "apache" | "", open }. Embedding (OS/2 fsType): with more
  // than one bit set the least restrictive counts, as the spec says.
  function licence(buf) {
    var dv = new DataView(buf), tb = tables(dv), n = nameStrings(dv, tb, [0, 5, 8, 9, 13, 14]), fsType = 0;
    if (tb["OS/2"] && tb["OS/2"].off + 10 <= dv.byteLength) fsType = dv.getUint16(tb["OS/2"].off + 8);
    function s(id, max) { return ((n[id] || {}).s || "").slice(0, max); }
    var f = fsType & 0x000F;
    var embed = f === 0 ? "installable" : f & 0x0008 ? "editable" : f & 0x0004 ? "print" : "restricted";
    var url = s(14, 300);
    if (!/^https?:\/\/[^\s<>"]+$/i.test(url)) url = "";
    var all = s(13, 4000) + " " + url;
    var kind = OFL_RE.test(all) ? "ofl" : APACHE_RE.test(all) ? "apache" : "";
    return {
      copyright: s(0, 400), version: s(5, 100), maker: s(8, 100), designer: s(9, 200), text: s(13, 2000), url: url,
      embed: embed, fsType: fsType, noSubset: !!(fsType & 0x0100), bitmapOnly: !!(fsType & 0x0200), kind: kind, open: !!kind
    };
  }
  // Everything Settings › Fonts shows about one file: { info, cov, lic,
  // cff, glyphs, map (code point → glyph) } or null when it is not a font.
  function inspect(buf) {
    try {
      var m = T.parseTTF(buf), nfo = info(buf);
      return { info: nfo, cov: coverage(m), lic: licence(buf), cff: !nfo.glyf, glyphs: m.adv.length, map: m.map };
    } catch (e) { return null; }
  }

  // Can this file be kept? → { ok, err, info }; err: "size" | "type" |
  // "outlines" (PostScript) | "restricted" (licence forbids embedding).
  // opts.cff: PostScript outlines are fine (Atelier keeps the fonts a
  // Canva PowerPoint brought and draws their text as a picture in a
  // PDF; Layout never asks, so its library stays TrueType only).
  function check(buf, opts) {
    if (!buf || buf.byteLength > MAX) return { ok: false, err: "size" };
    var nfo;
    try { T.parseTTF(buf); nfo = info(buf); } catch (e) { return { ok: false, err: "type" }; }
    if (!nfo.glyf && !(opts && opts.cff)) return { ok: false, err: "outlines", info: nfo };
    if ((nfo.fsType & 0x000F) === 0x0002) return { ok: false, err: "restricted", info: nfo };
    if (!nfo.family) return { ok: false, err: "type" };
    return { ok: true, err: "", info: nfo };
  }

  // ---------- 3. A document's families ----------
  function variantOf(b, i) { return b ? (i ? "bi" : "b") : (i ? "i" : "r"); }
  function normEntry(e) {
    if (!e || !isFam(e.id)) return null;
    var o = { id: e.id, name: String(e.name || "").replace(/[\u0000-\u001F]/g, "").slice(0, 60) || e.id, fb: BUILTIN.indexOf(e.fb) >= 0 ? e.fb : "serif" };
    if (e.id.indexOf("uf_") === 0) {
      ["r", "b", "i", "bi"].forEach(function (v) { if (FILE_RE.test(e[v] || "")) o[v] = e[v]; });
      if (!o.r) { var any = o.b || o.i || o.bi; if (!any) return null; o.r = any; }
    }
    return o;
  }
  function docFonts(doc) {
    var x = doc && doc.setup && doc.setup.ext, out = [], seen = {};
    (x && Array.isArray(x.fonts) ? x.fonts : []).forEach(function (e) {
      var o = normEntry(e);
      if (o && !seen[o.id]) { seen[o.id] = 1; out.push(o); }
    });
    return out;
  }
  // The families the document's styles name.
  function famsUsed(doc) {
    var ids = {};
    (doc.pstyles || []).concat(doc.cstyles || []).forEach(function (s) {
      var f = s.ext && s.ext.fam;
      if (isFam(f)) ids[f] = 1;
    });
    return Object.keys(ids).sort();
  }
  // Free families offered by name (Layout's type pairs) that have
  // fewer faces than regular, bold, italic and bold italic: the faces
  // they have. Fontsource's GFS Didot is regular only, so its italic
  // is the fallback's italic, not the regular drawn upright (T1).
  var FS_ONLY = { fs_gfs_didot: ["r"] };
  function fontsourceUrls(id) {
    var slug = fsSlug(id);
    function files(w, st) { return SUBSETS.map(function (s) { return CDN + slug + "@latest/" + s + "-" + w + "-" + st + ".ttf"; }); }
    return { r: files(400, "normal"), b: files(700, "normal"), i: files(400, "italic"), bi: files(700, "italic") };
  }
  // Registers every family the document names (once per family) and
  // returns the font keys its styles may need.
  function register(doc) {
    var byId = {}, keys = [];
    docFonts(doc).forEach(function (e) { byId[e.id] = e; });
    famsUsed(doc).forEach(function (id) {
      var e = byId[id] || fromLibrary(id) || { id: id, name: id.indexOf("fs_") === 0 ? fsName(id) : id, fb: "serif" }, urls;
      if (id.indexOf("fs_") === 0) {
        urls = fontsourceUrls(id);
        // a free family with fewer faces than the four: the others are its fallback's
        if (FS_ONLY[id]) Object.keys(urls).forEach(function (v) { if (FS_ONLY[id].indexOf(v) < 0) urls[v] = []; });
      } else {
        if (!e.r) return;
        urls = {};
        ["r", "b", "i", "bi"].forEach(function (v) { urls[v] = e[v] ? ["asset:" + e[v]] : []; });
      }
      if (!T.registerFamily(id, { name: e.name, urls: urls, fallback: e.fb, only: FS_ONLY[id] ? 1 : 0 })) return;
      ["r", "b", "i", "bi"].forEach(function (v) { keys.push(id + "-" + v); });
    });
    return keys;
  }
  // A uf_ family the list does not have (two devices added fonts at
  // once and one list won): its files on this disk, by the hash
  // prefix in the id (known after library()).
  function fromLibrary(id) {
    if (id.indexOf("uf_") !== 0) return null;
    var lib = Object.keys(known).map(function (f) { return known[f]; }).filter(function (r) { return r && !r.cff; });
    return families(lib).filter(function (f) { return f.id === id; })[0] || null;
  }
  function fsName(id) { return fsSlug(id).split("-").map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(" "); }
  // The document with this family listed (pure; the caller stamps).
  function withEntry(list, e) {
    var o = normEntry(e);
    if (!o) return list;
    var out = list.filter(function (x) { return x.id !== o.id; });
    out.push(o);
    return out.slice(-MAX_FONTS);
  }

  // ---------- 4. Files: the disk, the cache, the network ----------
  function fs() {
    try { return (root.parent && root.parent.orosFS) || root.orosFS || null; }
    catch (e) { return root.orosFS || null; }
  }
  // A copy made in this window: the shell's orosFS (and a file picked
  // through it) gives ArrayBuffers of the shell's window, which fail
  // text.js's `instanceof ArrayBuffer`.
  function local(ab) { return new Uint8Array(ab).slice().buffer; }
  function hex(buf) {
    var b = new Uint8Array(buf), s = "";
    for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16);
    return s;
  }
  function sha256(buf) { return root.crypto.subtle.digest("SHA-256", buf).then(hex); }
  function cached(url) {
    if (typeof caches === "undefined") return Promise.resolve(null);
    return caches.open(CACHE).then(function (c) { return c.match(url); }, function () { return null; });
  }
  function keep(url, res) {
    if (typeof caches === "undefined") return;
    caches.open(CACHE).then(function (c) { return c.put(url, res); }).then(null, function () {});
  }
  // designkit/text.js fetcher: "asset:<file>" from the disk, a web
  // address from the cache first. null = not there (a subset or weight
  // a family does not have is remembered as such).
  function fetcher(url) {
    if (url.indexOf("asset:") === 0) {
      var name = url.slice(6), F = fs();
      if (!F || !FILE_RE.test(name)) return Promise.resolve(null);
      return F.read(FOLDER + "/" + name).then(function (b) { return b.arrayBuffer().then(local); }, function () { return null; });
    }
    return cached(url).then(function (hit) {
      if (hit) return hit.status === 204 ? null : hit.arrayBuffer();
      return fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", mode: "cors" }).then(function (r) {
        if (r.status === 404 || r.status === 403) { keep(url, new Response(null, { status: 204 })); return null; }
        if (!r.ok) throw new Error("font " + r.status);
        return r.arrayBuffer().then(function (ab) {
          if (ab.byteLength > MAX) throw new Error("font size");
          keep(url, new Response(ab, { headers: { "Content-Type": "font/ttf" } }));
          return ab;
        });
      });
    });
  }

  // The font files on the disk: [{ file, family, sub, b, i, fb }],
  // TrueType only; opts.all (1.1.0): PostScript-outline files too, each
  // record with cff: true|false and size (bytes).
  var known = {};
  function rec(name, nfo, size) {
    return { file: name, family: nfo.family, sub: nfo.sub, b: nfo.b, i: nfo.i, fb: nfo.fb, cff: !nfo.glyf, size: size };
  }
  function library(opts) {
    var F = fs(), all = !!(opts && opts.all);
    if (!F) return Promise.resolve([]);
    return F.ls(FOLDER).then(function (list) {
      var files = (list || []).map(function (e) { return e.name; }).filter(function (n) { return FILE_RE.test(n); });
      return Promise.all(files.map(function (f) {
        if (known[f]) return known[f];
        return F.read(FOLDER + "/" + f).then(function (b) { return b.arrayBuffer(); }).then(local).then(function (ab) {
          var c = check(ab, { cff: true });
          if (!c.ok) return null;
          known[f] = rec(f, c.info, ab.byteLength);
          return known[f];
        }, function () { return null; });
      }));
    }, function () { return []; }).then(function (l) {
      return l.filter(function (r) { return r && (all || !r.cff); }).sort(function (a, b) { return a.family.localeCompare(b.family) || (a.b - b.b) || (a.i - b.i); });
    });
  }
  // The library grouped by family: [{ id, name, fb, r, b, i, bi }].
  function families(lib) {
    var by = {}, out = [];
    lib.forEach(function (f) {
      var k = squash(f.family) || f.family.toLowerCase();
      var e = by[k];
      if (!e) { e = by[k] = { name: f.family, fb: f.fb, files: {} }; out.push(e); }
      var v = variantOf(f.b, f.i);
      if (!e.files[v]) e.files[v] = f.file;
    });
    return out.map(function (e) {
      var r = e.files.r || e.files.b || e.files.i || e.files.bi;
      var o = { id: ufIdOf(r), name: e.name, fb: e.fb, r: r };
      ["b", "i", "bi"].forEach(function (v) { if (e.files[v]) o[v] = e.files[v]; });
      return o;
    });
  }
  // A file the user picked → kept on the disk (once: the name is its
  // hash). Promise of { file, family, sub, b, i, fb } or { err }.
  // opts: as check().
  function importFile(file, opts) {
    var F = fs();
    if (!F) return Promise.resolve({ err: "disk" });
    if (!file || file.size > MAX * 2) return Promise.resolve({ err: "size" });
    return file.arrayBuffer().then(local).then(unwoff).then(function (buf) {
      // 1.9.0: PostScript outlines become TrueType ones (every app can then use them); a
      // caller that takes PostScript outlines (opts.cff) keeps the file as it is when that fails
      if (!buf) return buf;
      return check(buf).err === "outlines" ? toTrueType(buf).then(function (tt) { return tt || buf; }) : buf;
    }).then(function (buf) {
      if (!buf) return { err: "type" };
      var c = check(buf, opts);
      if (!c.ok) return { err: c.err };
      return sha256(buf).then(function (h) {
        var name = h + ".ttf", path = FOLDER + "/" + name;
        var r = rec(name, c.info, buf.byteLength);
        return F.stat(path).then(function () { return null; }, function () {
          return F.mkdir(FOLDER).then(null, function () {}).then(function () { return F.write(path, new Blob([buf], { type: "font/ttf" })); });
        }).then(function () {
          known[name] = r;                         // library() leaves cff ones out unless opts.all
          return { file: r.file, family: r.family, sub: r.sub, b: r.b, i: r.i, fb: r.fb };
        });
      });
    }, function () { return { err: "type" }; });
  }
  // A font file from a package: checked against its name (the hash).
  // opts: as check().
  function put(name, blob, opts) {
    var F = fs();
    if (!F || !FILE_RE.test(name || "")) return Promise.reject(new Error("badid"));
    return blob.arrayBuffer().then(local).then(function (ab) {
      return sha256(ab).then(function (h) {
        if (h + ".ttf" !== name) throw new Error("hash");
        if (!check(ab, opts).ok) throw new Error("font");
        var path = FOLDER + "/" + name;
        return F.stat(path).then(function () { return null; }, function () {
          return F.mkdir(FOLDER).then(null, function () {}).then(function () { return F.write(path, new Blob([ab], { type: "font/ttf" })); });
        });
      });
    }).then(function () { return name; });
  }
  // A font file of the disk → the orOS Trash, as Files does it (the
  // record first; taken back when the move fails). Needs Files' core
  // (files/files-core.js, OrosFilesCore). Promise; rejects when the
  // file is not moved.
  function remove(name, core) {
    var F = fs();
    core = core || root.OrosFilesCore;
    if (!F || !core || !FILE_RE.test(name || "")) return Promise.reject(new Error("badid"));
    var now = Date.now(), id = core.trashId(now, Math.random().toString(36).slice(2, 10)), path = FOLDER + "/" + name;
    return F.writeText(core.trashMetaPath(id), JSON.stringify(core.makeMeta(path, false, now))).then(function () {
      return F.mv(path, core.trashItemDir(id) + "/" + name);
    }).then(function () { delete known[name]; return name; }, function (e) {
      return F.rm(core.trashMetaPath(id)).then(null, function () {}).then(function () { throw e; });
    });
  }
  function blob(name) {
    var F = fs();
    if (!F || !FILE_RE.test(name || "")) return Promise.resolve(null);
    return F.read(FOLDER + "/" + name).then(null, function () { return null; });
  }

  // The variants fontsourceUrls() can fetch for a catalog entry.
  function varsOf(f) {
    var w = Array.isArray(f.weights) ? f.weights : [], st = Array.isArray(f.styles) ? f.styles : [], out = [];
    var it = st.indexOf("italic") >= 0, up = st.indexOf("normal") >= 0 || !st.length;
    if (w.indexOf(400) >= 0) { if (up) out.push("r"); if (it) out.push("i"); }
    if (w.indexOf(700) >= 0) { if (up) out.push("b"); if (it) out.push("bi"); }
    return out;
  }
  // The Fontsource catalog (once per device, then from the cache):
  // [{ id, family, cat, greek }]; 1.1.0 adds poly, cyr, subs, lic and
  // vars (["r", "b", "i", "bi"], those it has).
  var catalogP = null;
  function catalog() {
    if (catalogP) return catalogP;
    catalogP = cached(CATALOG).then(function (hit) {
      if (hit && hit.status === 200) return hit.json();
      return fetch(CATALOG, { credentials: "omit", referrerPolicy: "no-referrer", mode: "cors" }).then(function (r) {
        if (!r.ok) throw new Error("catalog " + r.status);
        return r.clone().json().then(function (j) { keep(CATALOG, r); return j; });
      });
    }).then(function (j) {
      return (Array.isArray(j) ? j : []).filter(function (f) {
        return f && typeof f.id === "string" && /^[a-z0-9-]{1,60}$/.test(f.id) && typeof f.family === "string" && f.type !== "icons";
      }).map(function (f) {
        var subs = Array.isArray(f.subsets) ? f.subsets : [];
        return {
          id: fsIdOf(f.id), family: f.family.slice(0, 60), cat: f.category === "monospace" ? "mono" : f.category === "serif" ? "serif" : "sans", greek: subs.indexOf("greek") >= 0,
          // 1.1.0
          poly: subs.indexOf("greek-ext") >= 0, cyr: subs.indexOf("cyrillic") >= 0, subs: subs.filter(function (x) { return typeof x === "string"; }).slice(0, 40),
          lic: typeof f.license === "string" ? f.license.slice(0, 40) : "", vars: varsOf(f)
        };
      });
    }).then(null, function () { catalogP = null; return []; });
    return catalogP;
  }

  // The family to use for a font name found in a PDF or another
  // program's file: one on the disk, else Fontsource. Promise of an
  // entry for setup.ext.fonts, or null.
  // A font that is not free (Calibri, Cambria, Arial…) and is not on
  // the disk: its free twin with the same character widths, so every
  // line breaks where it did (LY-PORT-F). The twin from the disk counts
  // as it is; from Fontsource only one that has Greek, since the books
  // are Greek (Caladea has no Greek: Cambria then stays an orOS font
  // with tracking). The entry carries like: the name asked for.
  var TWINS = {
    calibri: ["Carlito"], cambria: ["Caladea"],
    arial: ["Liberation Sans", "Arimo"], helvetica: ["Liberation Sans", "Arimo"], arialnarrow: ["Liberation Sans Narrow"],
    timesnewroman: ["Liberation Serif", "Tinos"], times: ["Liberation Serif", "Tinos"],
    couriernew: ["Liberation Mono", "Cousine"], courier: ["Liberation Mono", "Cousine"]
  };
  function twins(name) { return TWINS[squash(name)] || []; }
  function match(name, lib, opts) {
    var k = squash(name);
    if (!k) return Promise.resolve(null);
    var fams = families(lib || []);
    var onDisk = function (key) { return fams.filter(function (f) { return squash(f.name) === key; })[0]; };
    var mine = onDisk(k);
    if (mine) return Promise.resolve(mine);
    var tw = (TWINS[k] || []).map(squash), like = function (e) { e.like = String(name).slice(0, 60); return e; };
    for (var j = 0; j < tw.length; j++) { var d = onDisk(tw[j]); if (d) return Promise.resolve(like(d)); }
    if (opts && opts.offline) return Promise.resolve(null);
    return catalog().then(function (cat) {
      var f = cat.filter(function (c) { return squash(c.family) === k; })[0];
      if (f) return { id: f.id, name: f.family, fb: f.cat };
      for (var j = 0; j < tw.length; j++) {
        var t = cat.filter(function (c) { return squash(c.family) === tw[j] && c.greek; })[0];
        if (t) return like({ id: t.id, name: t.family, fb: t.cat });
      }
      return null;
    });
  }


  // ---------- 9. One face of a font collection (1.3.0, FM-3) ----------
  // A .ttc / .otc (as the fonts of this device often come) → the face
  // with this PostScript name (name ID 6; "" = the first) as a plain
  // sfnt, its tables copied as they are. Any other font comes back as
  // it is; null when the collection has no such face or is damaged.
  function ttcFace(buf, ps) {
    try {
      var dv = new DataView(buf);
      if (dv.byteLength < 12 || dv.getUint32(0) !== 0x74746366) return buf;     // "ttcf"
      var n = dv.getUint32(8);
      if (n < 1 || n > 256 || 12 + n * 4 > dv.byteLength) return null;
      for (var k = 0; k < n; k++) {
        var off = dv.getUint32(12 + k * 4);
        if (off + 12 > dv.byteLength) return null;
        var nt = dv.getUint16(off + 4), tb = {}, ok = true;
        if (nt < 1 || nt > 100 || off + 12 + nt * 16 > dv.byteLength) return null;
        for (var t = 0; t < nt; t++) {
          var e = off + 12 + t * 16;
          var tag = String.fromCharCode(dv.getUint8(e), dv.getUint8(e + 1), dv.getUint8(e + 2), dv.getUint8(e + 3));
          var to = dv.getUint32(e + 8), tl = dv.getUint32(e + 12);
          if (to + tl > dv.byteLength) { ok = false; break; }
          tb[tag] = { off: to, len: tl };
        }
        if (!ok) return null;
        var name = (nameStrings(dv, tb, [6])[6] || {}).s || "";
        if (ps && name !== ps) continue;
        var tbls = {};
        Object.keys(tb).forEach(function (tg) { tbls[tg] = new Uint8Array(buf, tb[tg].off, tb[tg].len).slice(); });
        return sfnt(dv.getUint32(off), tbls);
      }
      return null;
    } catch (e) { return null; }
  }

  // ---------- 8. Collections and notes (1.2.0, FM-2) ----------
  // The synced slice "fonts" (FONTS v1, key oros-fonts-data), shared by
  // Settings › Fonts, Layout and Atelier:
  //   { ver: 1,
  //     cols:  { <cid>: { name, m } },
  //     mem:   { "<cid>:<family id>": { on: 0|1, name, fb, m } },
  //     notes: { <family id>: { t, m } },          t "" = note removed
  //     docs:  { "<app>:<doc id>": { body, head, m } },
  //     tombs: { <cid>: <ts> } }
  // docs: the fonts of a document of an app whose documents have no
  // ext bag (Writer, FM-4): body / head = { id, name, fb } or null.
  // Every record is LWW by m (equal m → the larger canonical JSON); a
  // family's place in a collection is its own record, so two devices
  // that add fonts to one collection at once keep both. Tombstones
  // max-union; a tomb ≥ m drops the collection and its members.
  // A document keeps only its collection's id in setup.ext.col.
  var COLS_KEY = "oros-fonts-data";
  var CLIM = { cols: 100, mem: 5000, notes: 1000, docs: 2000, tombs: 300, name: 60, note: 500 };
  var DOCKEY_RE = /^[a-z]{2,16}:[A-Za-z0-9_-]{1,64}$/;
  var CID_RE = /^c[a-z0-9]{4,24}$/;
  function okM(m) { return typeof m === "number" && isFinite(m) && m > 0; }
  function cleanLine(s, max) {
    if (typeof s !== "string") return "";
    return s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  }
  function cleanNote(s) {
    if (typeof s !== "string") return "";
    return s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").trim().slice(0, CLIM.note);
  }
  function canon(x) {
    if (x === null || typeof x !== "object") return JSON.stringify(x);
    if (Array.isArray(x)) return "[" + x.map(canon).join(",") + "]";
    return "{" + Object.keys(x).sort().map(function (k) { return JSON.stringify(k) + ":" + canon(x[k]); }).join(",") + "}";
  }
  function newest(obj, max, mOf) {
    return Object.keys(obj).sort(function (a, b) { return mOf(obj[b]) - mOf(obj[a]) || (a < b ? -1 : 1); }).slice(0, max).sort();
  }
  function famOk(id) { return isFam(id) && (id.indexOf("uf_") !== 0 || /^uf_[0-9a-f]{16}$/.test(id)); }
  function colsNorm(data) {
    var out = { ver: 1, cols: {}, mem: {}, notes: {}, docs: {}, tombs: {} };
    if (!data || typeof data !== "object") return out;
    var src = data.tombs && typeof data.tombs === "object" ? data.tombs : {}, tombs = {};
    Object.keys(src).forEach(function (id) { if (CID_RE.test(id) && okM(src[id])) tombs[id] = src[id]; });
    newest(tombs, CLIM.tombs, function (v) { return v; }).forEach(function (id) { out.tombs[id] = tombs[id]; });
    function dead(cid, m) { return out.tombs[cid] !== undefined && out.tombs[cid] >= m; }
    var c = data.cols && typeof data.cols === "object" ? data.cols : {}, cols = {};
    Object.keys(c).forEach(function (id) {
      var x = c[id];
      if (!CID_RE.test(id) || !x || typeof x !== "object" || !okM(x.m) || dead(id, x.m)) return;
      var name = cleanLine(x.name, CLIM.name);
      if (name) cols[id] = { name: name, m: x.m };
    });
    newest(cols, CLIM.cols, function (v) { return v.m; }).forEach(function (id) { out.cols[id] = cols[id]; });
    var mm = data.mem && typeof data.mem === "object" ? data.mem : {}, mem = {};
    Object.keys(mm).forEach(function (k) {
      var x = mm[k], i = k.indexOf(":"), cid = k.slice(0, i), fam = k.slice(i + 1);
      if (i < 0 || !CID_RE.test(cid) || !famOk(fam) || !x || typeof x !== "object" || !okM(x.m) || dead(cid, x.m)) return;
      mem[k] = { on: x.on === 1 ? 1 : 0, name: cleanLine(x.name, CLIM.name) || fam, fb: BUILTIN.indexOf(x.fb) >= 0 ? x.fb : "sans", m: x.m };
    });
    newest(mem, CLIM.mem, function (v) { return v.m; }).forEach(function (k) { out.mem[k] = mem[k]; });
    var nn = data.notes && typeof data.notes === "object" ? data.notes : {}, notes = {};
    Object.keys(nn).forEach(function (fam) {
      var x = nn[fam];
      if (!famOk(fam) || !x || typeof x !== "object" || !okM(x.m)) return;
      notes[fam] = { t: cleanNote(x.t), m: x.m };
    });
    newest(notes, CLIM.notes, function (v) { return v.m; }).forEach(function (k) { out.notes[k] = notes[k]; });
    var dd = data.docs && typeof data.docs === "object" ? data.docs : {}, docs = {};
    function famRec(f) {
      if (!f || typeof f !== "object" || !famOk(f.id)) return null;
      return { id: f.id, name: cleanLine(f.name, CLIM.name) || f.id, fb: BUILTIN.indexOf(f.fb) >= 0 ? f.fb : "serif" };
    }
    Object.keys(dd).forEach(function (k) {
      var x = dd[k];
      if (!DOCKEY_RE.test(k) || !x || typeof x !== "object" || !okM(x.m)) return;
      docs[k] = { body: famRec(x.body), head: famRec(x.head), m: x.m };
    });
    newest(docs, CLIM.docs, function (v) { return v.m; }).forEach(function (k) { out.docs[k] = docs[k]; });
    return out;
  }
  function newer(a, b) {
    if (!a) return b;
    if (!b) return a;
    if (a.m !== b.m) return a.m > b.m ? a : b;
    return canon(a) >= canon(b) ? a : b;
  }
  function colsMerge(A, B) {
    var a = colsNorm(A), b = colsNorm(B), out = { cols: {}, mem: {}, notes: {}, docs: {}, tombs: {} };
    [a, b].forEach(function (x) {
      Object.keys(x.tombs).forEach(function (id) { out.tombs[id] = Math.max(out.tombs[id] || 0, x.tombs[id]); });
      ["cols", "mem", "notes", "docs"].forEach(function (part) {
        Object.keys(x[part]).forEach(function (k) { out[part][k] = newer(out[part][k], x[part][k]); });
      });
    });
    return colsNorm(out);
  }
  function stamp(d, now) {
    // a stamp after every record already there, so an edit always wins here
    var m = Math.max(now || Date.now(), 1);
    ["cols", "mem", "notes", "docs"].forEach(function (p) { Object.keys(d[p]).forEach(function (k) { if (d[p][k].m >= m) m = d[p][k].m + 1; }); });
    Object.keys(d.tombs).forEach(function (k) { if (d.tombs[k] >= m) m = d.tombs[k] + 1; });
    return m;
  }
  function colOrder(d, lang) {
    var cs = (d && d.cols) || {};
    return Object.keys(cs).sort(function (a, b) {
      return cs[a].name.localeCompare(cs[b].name, lang || "en", { sensitivity: "base" }) || (a < b ? -1 : 1);
    });
  }
  function colByName(d, name, lang) {
    var n = cleanLine(name, CLIM.name), ids = colOrder(d, lang);
    if (!n) return "";
    for (var i = 0; i < ids.length; i++) if (d.cols[ids[i]].name.localeCompare(n, lang || "en", { sensitivity: "base" }) === 0) return ids[i];
    return "";
  }
  // The families in a collection: [{ id, name, fb }] by name.
  function colFams(d, cid, lang) {
    var out = [];
    if (!d || !d.cols || !d.cols[cid]) return out;
    Object.keys(d.mem).forEach(function (k) {
      var x = d.mem[k];
      if (x.on && k.slice(0, k.indexOf(":")) === cid) out.push({ id: k.slice(k.indexOf(":") + 1), name: x.name, fb: x.fb });
    });
    return out.sort(function (a, b) { return a.name.localeCompare(b.name, lang || "en", { sensitivity: "base" }) || (a.id < b.id ? -1 : 1); });
  }
  // The collections a family is in (ids, by name).
  function colsOf(d, fam, lang) {
    return colOrder(d, lang).filter(function (cid) { var x = d.mem[cid + ":" + fam]; return !!(x && x.on); });
  }
  // Edits (in place on a normalized copy; each returns the copy).
  function colAdd(d, name, now, rnd, lang) {
    var n = cleanLine(name, CLIM.name);
    if (!n) return { d: d, id: "" };
    var have = colByName(d, n, lang);
    if (have) return { d: d, id: have };
    var r = typeof rnd === "number" ? rnd : Math.random();
    var m = stamp(d, now), id = "c" + m.toString(36) + Math.floor(r * 1679616).toString(36);
    d.cols[id] = { name: n, m: m };
    return { d: colsNorm(d), id: id };
  }
  function colRename(d, cid, name, now) {
    var n = cleanLine(name, CLIM.name);
    if (n && d.cols[cid]) d.cols[cid] = { name: n, m: stamp(d, now) };
    return colsNorm(d);
  }
  function colDelete(d, cid, now) {
    if (!d.cols[cid]) return d;
    d.tombs[cid] = stamp(d, now);
    return colsNorm(d);
  }
  function colSet(d, cid, fam, on, now) {
    if (!d.cols[cid] || !famOk(fam && fam.id)) return d;
    d.mem[cid + ":" + fam.id] = { on: on ? 1 : 0, name: cleanLine(fam.name, CLIM.name) || fam.id, fb: fam.fb, m: stamp(d, now) };
    return colsNorm(d);
  }
  function noteOf(d, fam) { var x = d && d.notes && d.notes[fam]; return x ? x.t : ""; }
  function noteSet(d, fam, text, now) {
    if (!famOk(fam)) return d;
    var t = cleanNote(text);
    if (t === noteOf(d, fam)) return d;
    d.notes[fam] = { t: t, m: stamp(d, now) };
    return colsNorm(d);
  }
  // The fonts of an app's document ("writer:<id>"): { body, head } or null.
  function docFontsOf(d, key) {
    var x = d && d.docs && d.docs[key];
    return x ? { body: x.body, head: x.head } : null;
  }
  function docFontsSet(d, key, o, now) {
    if (!DOCKEY_RE.test(key || "")) return d;
    var cur = docFontsOf(d, key) || { body: null, head: null };
    var next = { body: o && "body" in o ? o.body : cur.body, head: o && "head" in o ? o.head : cur.head };
    if (canon(next) === canon(cur)) return d;
    d.docs[key] = { body: next.body, head: next.head, m: stamp(d, now) };
    return colsNorm(d);
  }
  // A document's collection (setup.ext.col), when it still exists.
  function docCol(doc, d) {
    var c = doc && doc.setup && doc.setup.ext && doc.setup.ext.col;
    return typeof c === "string" && CID_RE.test(c) && (!d || d.cols[c]) ? c : "";
  }
  // The slice in a page: load, register with orOS sync (the shell's,
  // when the page is an app frame), edit, follow other windows and
  // devices. onChange(data) after a pull or another window's write.
  function syncApi(win) {
    try { return (win.parent && win.parent.orosSync) || win.orosSync || null; }
    catch (e) { return win.orosSync || null; }
  }
  function colsBind(win, onChange) {
    var data = colsNorm(null), suppress = false;
    function read() {
      var raw = null;
      try { raw = win.localStorage.getItem(COLS_KEY); } catch (e) {}
      if (!raw) return colsNorm(null);
      try { return colsNorm(JSON.parse(raw)); } catch (e) { return colsNorm(null); }
    }
    data = read();
    function write() {
      try { win.localStorage.setItem(COLS_KEY, JSON.stringify(data)); } catch (e) { return false; }
      if (!suppress) { var s = syncApi(win); if (s && s.markDirty) s.markDirty(); }
      return true;
    }
    var api = syncApi(win);
    if (api && typeof api.registerSlice === "function") {
      api.registerSlice("fonts", function () { return colsNorm(data); }, function (incoming) {
        if (!incoming || typeof incoming !== "object") return;
        var next = colsNorm(incoming);
        if (canon(next) === canon(data)) return;
        suppress = true;
        try { data = next; write(); } finally { suppress = false; }   // a pull never marks dirty
        if (onChange) onChange(data);
      }, COLS_KEY, colsMerge);
    }
    // another window of this device (storage event)
    try {
      win.addEventListener("storage", function (e) {
        if (e.key !== COLS_KEY || !e.newValue) return;
        var next;
        try { next = colsMerge(data, JSON.parse(e.newValue)); } catch (x) { return; }
        if (canon(next) === canon(data)) return;
        data = next;
        if (onChange) onChange(data);
      });
    } catch (e) {}
    return {
      get: function () { return data; },
      // fn(copy) → the edited copy; written and synced when it changed
      edit: function (fn) {
        var before = canon(data), next = fn(colsNorm(JSON.parse(JSON.stringify(data))));
        if (!next || canon(next) === before) return false;
        // whatever another window wrote meanwhile is kept
        var stored = read();
        data = colsMerge(next, stored);
        return write();
      }
    };
  }
  // Every file of the Fontsource families given, into the cache, so
  // they work offline. progress(done, total). Promise of { ok, failed }.
  function keepOffline(fams, progress) {
    var urls = [];
    (fams || []).forEach(function (f) {
      if (!f || typeof f.id !== "string" || f.id.indexOf("fs_") !== 0 || !isFam(f.id)) return;
      var u = fontsourceUrls(f.id), vars = Array.isArray(f.vars) && f.vars.length ? f.vars : ["r", "b", "i", "bi"];
      vars.forEach(function (v) { (u[v] || []).forEach(function (x) { urls.push(x); }); });
    });
    var done = 0, ok = 0, failed = 0;
    if (progress) progress(0, urls.length);
    var chain = Promise.resolve();
    urls.forEach(function (u) {
      chain = chain.then(function () {
        return fetcher(u).then(function () { ok++; }, function () { failed++; }).then(function () { done++; if (progress) progress(done, urls.length); });
      });
    });
    return chain.then(function () { return { ok: ok, failed: failed, total: urls.length }; });
  }

  // ---------- 10. Where a family is used (1.4.0, FM-6) ----------
  // id: a family id. src (what the caller read, nothing is fetched):
  //   layout / atelier: [{ path, text }] (package files, JSON text);
  //   writer: the Writer slice ({ docs: [{ id, title, del }] }) or null;
  //   cols: FONTS v1 data (its docs["writer:<id>"]); ui: the font of
  //   orOS ({ id } or null).
  // → [{ app, doc, name }] (app "layout" | "atelier" | "writer" | "oros";
  // doc the document id; name its name, "" when it has none), Layout
  // and Atelier by name. A package names the family only as a JSON
  // string (ext.fam, setup.ext.fonts[].id), so its quoted id is enough
  // to tell; only those packages are parsed, for their name and id.
  function uses(id, src) {
    var out = [];
    if (!isFam(id) || !src) return out;
    var q = JSON.stringify(id);
    ["layout", "atelier"].forEach(function (app) {
      var rows = [];
      (Array.isArray(src[app]) ? src[app] : []).forEach(function (f) {
        if (!f || typeof f.text !== "string" || f.text.indexOf(q) < 0) return;
        var pkg = null;
        try { pkg = JSON.parse(f.text); } catch (e) { return; }
        var d = pkg && pkg.doc;
        if (!d || typeof d.id !== "string") return;
        rows.push({ app: app, doc: d.id, name: typeof d.name === "string" ? cleanLine(d.name, 80) : "" });
      });
      rows.sort(function (a, b) { return a.name.localeCompare(b.name) || (a.doc < b.doc ? -1 : 1); });
      out = out.concat(rows);
    });
    var docs = src.cols && src.cols.docs, titles = {};
    ((src.writer && Array.isArray(src.writer.docs)) ? src.writer.docs : []).forEach(function (d) {
      if (d && typeof d.id === "string") titles[d.id] = d.del ? null : (typeof d.title === "string" ? cleanLine(d.title, 80) : "");
    });
    Object.keys(docs || {}).sort().forEach(function (k) {
      var x = docs[k];
      if (k.indexOf("writer:") !== 0 || !x) return;
      if (!((x.body && x.body.id === id) || (x.head && x.head.id === id))) return;
      var wid = k.slice(7);
      if (titles[wid] === null) return;                // deleted
      out.push({ app: "writer", doc: wid, name: titles[wid] || "" });
    });
    if (src.ui && src.ui.id === id) out.push({ app: "oros", doc: "", name: "" });
    return out;
  }

  // ---------- 11. The families one can use (1.5.0, FM-7) ----------
  // src (what the caller read, nothing is fetched):
  //   disk: [{ id, name, fb, r, b, i, bi, cov: { greek, poly } levels
  //          or null, lic: "ofl" | "apache" | "" or null, embed }]
  //          (families() of the disk, with inspect() of each regular file);
  //   cols: FONTS v1 data; catalog: Fontsource entries (catalog()) for
  //   the free families in collections, [] when not at hand;
  //   ui: the font of orOS ({ id, name }) or null; lang.
  // filt: { letters: "greek" | "polytonic" (all or nearly all of those
  //   letters), kind: "serif" | "sans" | "mono", collection: a name,
  //   source: "disk" | "free", query: part of the name }.
  // → { ok, total, families: [{ name, source, kind, greek, polytonic,
  //   licence, styles, collections, note?, ui? }] (≤ 100, by name),
  //   more?, collections: [names], ui: the font of orOS's name } or
  //   { ok: false, err }. Levels: full, most, some, few, none, unknown.
  var OV_MAX = 100;
  var OV_STYLE = { r: "regular", b: "bold", i: "italic", bi: "bold italic" };
  function ovKind(fb) { return fb === "serif" || fb === "mono" ? fb : "sans"; }
  function ovLic(s) {
    s = String(s || "");
    if (/^ofl/i.test(s)) return "OFL";
    if (/^apache/i.test(s)) return "Apache 2.0";
    return s ? s.slice(0, 40) : "";
  }
  function overview(src, filt) {
    src = src || {};
    var f = filt && typeof filt === "object" ? filt : {};
    var lang = src.lang || "en";
    var letters = f.letters === "greek" || f.letters === "polytonic" ? f.letters : "";
    if (f.letters && !letters) return { ok: false, err: "letters must be greek or polytonic." };
    var kind = f.kind ? String(f.kind) : "";
    if (kind && ["serif", "sans", "mono"].indexOf(kind) < 0) return { ok: false, err: "kind must be serif, sans or mono." };
    var source = f.source ? String(f.source) : "";
    if (source && source !== "disk" && source !== "free") return { ok: false, err: "source must be disk or free." };
    var d = colsNorm(src.cols), names = colOrder(d, lang).map(function (c) { return d.cols[c].name; });
    var cid = "";
    if (f.collection) {
      cid = colByName(d, String(f.collection), lang);
      if (!cid) return { ok: false, err: "no collection named " + cleanLine(String(f.collection), 60) + (names.length ? "; the collections are: " + names.join(", ") + "." : "; there are no collections.") };
    }
    function fold(x) { return String(x).toLowerCase().replace(/\s+/g, ""); }
    var q = fold(cleanLine(String(f.query || ""), 60));
    var cat = {};
    (Array.isArray(src.catalog) ? src.catalog : []).forEach(function (c) { if (c && isFam(c.id)) cat[c.id] = c; });
    var rows = {}, order = [];
    function row(id) {
      if (!rows[id]) { rows[id] = { id: id }; order.push(id); }
      return rows[id];
    }
    (Array.isArray(src.disk) ? src.disk : []).forEach(function (e) {
      if (!e || !isFam(e.id) || typeof e.name !== "string") return;
      var x = row(e.id);
      x.name = cleanLine(e.name, 60); x.source = "disk"; x.kind = ovKind(e.fb);
      x.greek = e.cov ? e.cov.greek || "unknown" : "unknown";
      x.polytonic = e.cov ? e.cov.poly || "unknown" : "unknown";
      x.licence = e.lic === "ofl" ? "OFL" : e.lic === "apache" ? "Apache 2.0" : e.lic === "" ? "other (see Settings › Fonts)" : "unknown";
      if (e.embed && e.embed !== "installable") x.embedding = e.embed;
      x.styles = ["r", "b", "i", "bi"].filter(function (v) { return !!e[v]; }).map(function (v) { return OV_STYLE[v]; });
    });
    Object.keys(d.mem).forEach(function (k) {
      var m = d.mem[k], id = k.slice(k.indexOf(":") + 1);
      if (!m.on || !isFam(id)) return;
      var x = row(id);
      if (x.source) return;
      var c = cat[id];
      x.name = cleanLine(m.name || (c && c.family) || id, 60);
      x.source = id.indexOf("fs_") === 0 ? "free" : "disk";
      x.kind = ovKind(c ? c.cat : m.fb);
      if (c) {
        x.greek = c.greek ? "full" : "none"; x.polytonic = c.poly ? "full" : "none"; x.licence = ovLic(c.lic) || "open";
        x.styles = (Array.isArray(c.vars) ? c.vars : []).map(function (v) { return OV_STYLE[v]; }).filter(Boolean);
      } else {
        x.greek = "unknown"; x.polytonic = "unknown"; x.licence = x.source === "free" ? "open" : "unknown"; x.styles = [];
        if (x.source === "disk") x.missing = true;     // in a collection, its files not on this disk
      }
    });
    var uiId = src.ui && isFam(src.ui.id) ? src.ui.id : "";
    var good = { full: 1, most: 1 };
    var out = order.map(function (id) {
      var x = rows[id], o = { name: x.name, source: x.source, kind: x.kind, greek: x.greek, polytonic: x.polytonic, licence: x.licence, styles: x.styles };
      if (x.embedding) o.embedding = x.embedding;
      if (x.missing) o.files = "not on the disk";
      o.collections = colsOf(d, id, lang).map(function (c) { return d.cols[c].name; });
      var n = d.notes[id];
      if (n && n.t) o.note = n.t.slice(0, 200);
      if (id === uiId) o.ui = true;
      o._id = id;
      return o;
    }).filter(function (o) {
      if (letters && !good[letters === "greek" ? o.greek : o.polytonic]) return false;
      if (kind && o.kind !== kind) return false;
      if (source && o.source !== source) return false;
      if (cid && !(d.mem[cid + ":" + o._id] && d.mem[cid + ":" + o._id].on)) return false;
      if (q && fold(o.name).indexOf(q) < 0) return false;
      return true;
    }).sort(function (a, b) { return a.name.localeCompare(b.name, lang, { sensitivity: "base" }) || (a._id < b._id ? -1 : 1); });
    out.forEach(function (o) { delete o._id; });
    var res = { ok: true, total: out.length, families: out.slice(0, OV_MAX), collections: names,
                ui: uiId ? cleanLine((src.ui && src.ui.name) || (rows[uiId] && rows[uiId].name) || uiId, 60) : "Nunito" };
    if (out.length > OV_MAX) res.more = out.length - OV_MAX;
    return res;
  }

  // ---------- 10. Glyph outlines (1.6.0, vector wave V5) ----------
  // TrueType outlines (glyf / loca, simple and composite glyphs) as
  // designkit path commands in font units (y up), quadratic curves as
  // the cubics they are. PostScript-outline (CFF) files have none here:
  // outliner() is null for them. Pure; the parsed faces are kept per
  // file buffer.
  var OUT_CACHE = typeof WeakMap === "function" ? new WeakMap() : null;
  function outliner(buf) {
    if (!buf || !buf.byteLength) return null;
    if (OUT_CACHE && OUT_CACHE.has(buf)) return OUT_CACHE.get(buf);
    var r = null;
    try {
      var dv = new DataView(buf), tb = tables(dv);
      if (tb.glyf && tb.loca && tb.head && tb.maxp) {
        var lf = dv.getInt16(tb.head.off + 50), ng = dv.getUint16(tb.maxp.off + 4), memo = {};
        r = {
          upm: dv.getUint16(tb.head.off + 18) || 1000,
          glyph: function (gid) {
            if (!(gid >= 0 && gid < ng)) return [];
            if (!memo[gid]) { try { memo[gid] = glyphOut(dv, tb, lf, ng, gid, 0); } catch (e) { memo[gid] = []; } }
            return memo[gid];
          }
        };
      }
    } catch (e) { r = null; }
    if (OUT_CACHE) OUT_CACHE.set(buf, r);
    return r;
  }
  function locaAt(dv, tb, lf, i) {
    return lf ? dv.getUint32(tb.loca.off + i * 4) : dv.getUint16(tb.loca.off + i * 2) * 2;
  }
  function glyphOut(dv, tb, lf, ng, gid, depth) {
    var a = locaAt(dv, tb, lf, gid), b = locaAt(dv, tb, lf, gid + 1);
    if (b <= a || a >= tb.glyf.len) return [];
    var o = tb.glyf.off + a, nc = dv.getInt16(o);
    if (nc >= 0) return simpleGlyph(dv, o, nc);
    if (depth > 4) return [];
    var out = [], p = o + 10, more = true;
    while (more) {
      var fl = dv.getUint16(p), sub = dv.getUint16(p + 2), dx, dy;
      p += 4;
      if (fl & 1) { dx = dv.getInt16(p); dy = dv.getInt16(p + 2); p += 4; }
      else { dx = dv.getInt8(p); dy = dv.getInt8(p + 1); p += 2; }
      if (!(fl & 2)) { dx = 0; dy = 0; }                 // anchored by point numbers: not supported, kept at 0
      var xa = 1, xb = 0, xc = 0, xd = 1;
      if (fl & 8) { xa = xd = dv.getInt16(p) / 16384; p += 2; }
      else if (fl & 0x40) { xa = dv.getInt16(p) / 16384; xd = dv.getInt16(p + 2) / 16384; p += 4; }
      else if (fl & 0x80) { xa = dv.getInt16(p) / 16384; xb = dv.getInt16(p + 2) / 16384; xc = dv.getInt16(p + 4) / 16384; xd = dv.getInt16(p + 6) / 16384; p += 8; }
      if (sub < ng) glyphOut(dv, tb, lf, ng, sub, depth + 1).forEach(function (c) {
        var n = [c[0]];
        for (var i = 1; i < c.length; i += 2) n.push(xa * c[i] + xc * c[i + 1] + dx, xb * c[i] + xd * c[i + 1] + dy);
        out.push(n);
      });
      more = !!(fl & 0x20);
    }
    return out;
  }
  function simpleGlyph(dv, o, nc) {
    if (!nc) return [];
    var ends = [], p = o + 10;
    for (var i = 0; i < nc; i++) { ends.push(dv.getUint16(p)); p += 2; }
    var n = ends[nc - 1] + 1;
    p += 2 + dv.getUint16(p);
    var fl = new Uint8Array(n);
    for (var k = 0; k < n;) {
      var f = dv.getUint8(p++);
      fl[k++] = f;
      if (f & 8) { var rep = dv.getUint8(p++); while (rep-- > 0 && k < n) fl[k++] = f; }
    }
    var xs = new Array(n), ys = new Array(n), v = 0, j;
    for (j = 0; j < n; j++) {
      if (fl[j] & 2) { var dx = dv.getUint8(p++); v += fl[j] & 16 ? dx : -dx; }
      else if (!(fl[j] & 16)) { v += dv.getInt16(p); p += 2; }
      xs[j] = v;
    }
    v = 0;
    for (j = 0; j < n; j++) {
      if (fl[j] & 4) { var dy = dv.getUint8(p++); v += fl[j] & 32 ? dy : -dy; }
      else if (!(fl[j] & 32)) { v += dv.getInt16(p); p += 2; }
      ys[j] = v;
    }
    var out = [], s = 0;
    ends.forEach(function (e) {
      var pts = [];
      for (var q = s; q <= e; q++) pts.push({ x: xs[q], y: ys[q], on: !!(fl[q] & 1) });
      s = e + 1;
      contour(pts, out);
    });
    return out;
  }
  // one closed contour of on / off curve points → M (L | C)* Z
  function contour(pts, out) {
    var m = pts.length, st = 0;
    if (m < 2) return;
    while (st < m && !pts[st].on) st++;
    var start, seq = [];
    if (st < m) { start = pts[st]; for (var i = 1; i <= m; i++) seq.push(pts[(st + i) % m]); }
    else { start = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2, on: true }; seq = pts.slice(1).concat([pts[0], start]); }
    out.push(["M", start.x, start.y]);
    var cur = start, ctl = null;
    function quad(c, e) {
      out.push(["C", cur.x + 2 / 3 * (c.x - cur.x), cur.y + 2 / 3 * (c.y - cur.y), e.x + 2 / 3 * (c.x - e.x), e.y + 2 / 3 * (c.y - e.y), e.x, e.y]);
      cur = e;
    }
    seq.forEach(function (pt, k) {
      if (pt.on) {
        if (ctl) quad(ctl, pt);
        else if (k < seq.length - 1) { out.push(["L", pt.x, pt.y]); cur = pt; }
        ctl = null;
      } else {
        if (ctl) quad(ctl, { x: (ctl.x + pt.x) / 2, y: (ctl.y + pt.y) / 2 });
        ctl = pt;
      }
    });
    out.push(["Z"]);
  }
  // The face that draws a character, as text.js metrics() picks it: the
  // key, its regular, an extra family's stand-in, Noto Sans.
  function faceOf(key, cp) {
    var p = key.split("-"), f = T.FAMILIES[p[0]];
    var keys = [key, p[0] + "-r"];
    if (f && f.urls) keys.push((f.fallback || "sans") + "-" + p[1]);
    keys.push("sans-r");
    for (var i = 0; i < keys.length; i++) {
      var parts = T.faceParts(keys[i]);
      for (var j = 0; j < parts.length; j++) {
        var gid = parts[j].map[cp];
        if (gid !== undefined) return { part: parts[j], gid: gid };
      }
    }
    return null;
  }
  // Glyphs at their places → outlines in the same space (y down).
  // glyphs: [{ key, ch, size, x, y (baseline start), rot (radians,
  // about x/y) }] → { cmds, missing (characters with no outline: no
  // face, or a PostScript-outline face) }. White space draws nothing.
  function outlineGlyphs(glyphs) {
    var out = [], missing = 0;
    (glyphs || []).forEach(function (g) {
      var ch = String(g.ch || "");
      if (!ch || /^\s+$/.test(ch)) return;
      var fc = faceOf(g.key, ch.codePointAt(0));
      var ol = fc && fc.part.bytes ? outliner(partBuf(fc.part)) : null;
      if (!ol) { missing++; return; }
      var k = g.size / ol.upm, c = Math.cos(g.rot || 0), s = Math.sin(g.rot || 0);
      ol.glyph(fc.gid).forEach(function (cmd) {
        var n = [cmd[0]];
        for (var i = 1; i < cmd.length; i += 2) {
          var x = cmd[i] * k, y = -cmd[i + 1] * k;
          n.push(g.x + x * c - y * s, g.y + x * s + y * c);
        }
        out.push(n);
      });
    });
    return { cmds: out, missing: missing };
  }
  // Laid-out lines (designkit/text.js runs: t, x, y, key, size, track,
  // kern, u; on a path g = [{ ch, w, x, y, rot }]) → glyphs where the
  // canvas draws them (render.js drawLines) and underlines as boxes.
  // → { glyphs, boxes: [[x, y, w, h]] }
  function runGlyphs(lines) {
    var glyphs = [], boxes = [];
    (lines || []).forEach(function (ln) {
      (ln.runs || []).forEach(function (r) {
        if (!r.t) return;
        if (r.g) {
          r.g.forEach(function (g) {
            var c = Math.cos(g.rot || 0), s = Math.sin(g.rot || 0);
            glyphs.push({ key: r.key, ch: g.ch, size: r.size, x: g.x - c * g.w / 2, y: g.y - s * g.w / 2, rot: g.rot || 0 });
          });
          return;
        }
        var x = r.x, prev = "";
        Array.from(r.t).forEach(function (ch) {
          if (r.kern && prev) x += T.kernPair(r.key, prev, ch, r.size);
          glyphs.push({ key: r.key, ch: ch, size: r.size, x: x, y: r.y, rot: 0 });
          x += T.measure(r.key, ch, r.size, r.track || 0);
          prev = ch;
        });
        if (r.u) boxes.push([r.x, r.y + r.size * 0.12, r.w, Math.max(0.3, r.size * 0.05)]);
      });
    });
    return { glyphs: glyphs, boxes: boxes };
  }
  // Laid-out lines → outlines by line and colour (run.color as laid
  // out): { parts: [{ line, color, cmds }], missing }, in the lines'
  // space. Underlines are wound as the glyphs are (nonzero).
  function outlineLines(lines) {
    var parts = [], missing = 0;
    (lines || []).forEach(function (ln, li) {
      var by = {};
      (ln.runs || []).forEach(function (r) {
        var rg = runGlyphs([{ runs: [r] }]), o = outlineGlyphs(rg.glyphs), c = r.color || "";
        missing += o.missing;
        rg.boxes.forEach(function (b) {
          o.cmds.push(["M", b[0], b[1]], ["L", b[0], b[1] + b[3]], ["L", b[0] + b[2], b[1] + b[3]], ["L", b[0] + b[2], b[1]], ["Z"]);
        });
        if (!o.cmds.length) return;
        if (!by[c]) { by[c] = { line: li, color: c, cmds: [] }; parts.push(by[c]); }
        by[c].cmds = by[c].cmds.concat(o.cmds);
      });
    });
    return { parts: parts, missing: missing };
  }
  // one buffer per face part, so the outliner's cache holds
  var PART_BUF = typeof WeakMap === "function" ? new WeakMap() : null;
  function partBuf(part) {
    var key = part.map;
    if (PART_BUF && PART_BUF.has(key)) return PART_BUF.get(key);
    var b = part.cff ? null : part.bytes().buffer;
    if (PART_BUF) PART_BUF.set(key, b);
    return b;
  }

  var api = {
    FOLDER: FOLDER, FILE_RE: FILE_RE, MAX: MAX,
    isFam: isFam, fsIdOf: fsIdOf, ufIdOf: ufIdOf, squash: squash, info: info, check: check,
    docFonts: docFonts, famsUsed: famsUsed, register: register, withEntry: withEntry, families: families,
    unwoff: unwoff, fetcher: fetcher, library: library, importFile: importFile, put: put, blob: blob,
    catalog: catalog, match: match, twins: twins,
    // 1.1.0
    woff2: woff2, brotli: brotli, coverage: coverage, level: level, subsetLevels: subsetLevels, SETS: SETS, SET_KEYS: SET_KEYS,
    licence: licence, inspect: inspect, remove: remove, fontsourceUrls: fontsourceUrls,
    // 1.2.0
    cols: {
      KEY: COLS_KEY, CID_RE: CID_RE, LIM: CLIM,
      normalize: colsNorm, merge: colsMerge, order: colOrder, byName: colByName, fams: colFams, of: colsOf,
      add: colAdd, rename: colRename, remove: colDelete, set: colSet, note: noteOf, setNote: noteSet,
      docCol: docCol, bind: colsBind, keepOffline: keepOffline, docFonts: docFontsOf, setDocFonts: docFontsSet
    },
    // 1.3.0
    ttcFace: ttcFace,
    // 1.4.0
    uses: uses,
    // 1.5.0
    overview: overview,
    // 1.6.0
    outliner: outliner, outlineGlyphs: outlineGlyphs, runGlyphs: runGlyphs, outlineLines: outlineLines,
    // 1.9.0
    toTrueType: toTrueType, cubicToQuads: cubicToQuads
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else { root.orosDK = root.orosDK || {}; root.orosDK.fonts = api; }
})(typeof window !== "undefined" ? window : this);
