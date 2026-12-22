// ============================================================
// orOS Core — imgmeta.js: who made a picture, read and written in the
// file (IMG-META, Chris 2026-12-21, image tools study proposal 6)
// ------------------------------------------------------------
// Creator, copyright, credit, title and description, the IPTC Core
// fields every photo program and agency reads, kept in the picture's
// XMP (dc:creator, dc:rights, photoshop:Credit, dc:title,
// dc:description). Read also from the older IPTC (JPEG APP13) and EXIF
// (Artist, Copyright, ImageDescription) when a file has no XMP for a
// field. Written only into XMP: the picture's own bytes stay byte for
// byte, every other XMP property stays as it was (AI-MARK's
// DigitalSourceType included), and a file with Content Credentials
// (C2PA) is left alone, because changing it would break its seal.
// JPEG, PNG and WebP. Pure: no DOM, no storage. Loaded on first use by
// Files and Photo Lab (window.orosImgMeta), module.exports in Node.
//   FIELDS                      ["creator", "copyright", "credit", "title", "description"]
//   read(bytes) → { kind, fields: { field: text }, c2pa, ai }
//   write(bytes, fields) → { bytes, how: "xmp" | "same" | "c2pa" | "big" | "" }
//       fields: a value replaces, "" removes, a missing field stays.
//   clean(fields) → the fields trimmed to their limits (no controls)
// Nothing from a file is ever run or shown as markup: values are text.
// ============================================================
(function (root) {
  "use strict";

  var FIELDS = ["creator", "copyright", "credit", "title", "description"];
  var MAX = { creator: 200, copyright: 300, credit: 200, title: 200, description: 2000 };
  var XMP_NS = "http://ns.adobe.com/xap/1.0/";
  var PROP = { creator: "dc:creator", copyright: "dc:rights", credit: "photoshop:Credit", title: "dc:title", description: "dc:description" };
  var NSDECL = { dc: "http://purl.org/dc/elements/1.1/", photoshop: "http://ns.adobe.com/photoshop/1.0/" };

  function ascii(b, o, n) { var s = ""; for (var i = 0; i < n && o + i < b.length; i++) s += String.fromCharCode(b[o + i]); return s; }
  function u16be(b, o) { return (b[o] << 8) | b[o + 1]; }
  function u32be(b, o) { return b[o] * 16777216 + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]); }
  function u32le(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 16777216; }
  function be32(v) { return new Uint8Array([(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]); }
  function le32(v) { return new Uint8Array([v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]); }
  function concat(parts) {
    var n = 0, i, p = 0;
    for (i = 0; i < parts.length; i++) n += parts[i].length;
    var out = new Uint8Array(n);
    for (i = 0; i < parts.length; i++) { out.set(parts[i], p); p += parts[i].length; }
    return out;
  }
  function utf8(s) { return new TextEncoder().encode(s); }
  function fromUtf8(b) { try { return new TextDecoder("utf-8", { fatal: false }).decode(b); } catch (e) { return ""; } }
  function latin1(b) { var s = ""; for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; }
  var CRC = null;
  function crc32(b) {
    if (!CRC) {
      CRC = new Int32Array(256);
      for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c; }
    }
    var x = -1;
    for (var i = 0; i < b.length; i++) x = CRC[(x ^ b[i]) & 255] ^ (x >>> 8);
    return (x ^ -1) >>> 0;
  }
  function kindOf(b) {
    if (!b || b.length < 12) return "";
    if (b[0] === 0x89 && ascii(b, 1, 3) === "PNG") return "png";
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
    if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "webp";
    return "";
  }
  function clean(f) {
    var out = {};
    FIELDS.forEach(function (k) {
      if (!f || f[k] === undefined || f[k] === null) return;
      out[k] = String(f[k]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffe\uffff]/g, "").replace(/\r\n?/g, "\n").trim().slice(0, MAX[k]);
    });
    return out;
  }
  function xmlEsc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function xmlUnesc(s) {
    return String(s).replace(/&#x([0-9a-f]{1,6});/gi, function (m, h) { var c = parseInt(h, 16); return c < 0x110000 ? String.fromCodePoint(c) : ""; })
      .replace(/&#(\d{1,7});/g, function (m, d) { var c = +d; return c < 0x110000 ? String.fromCodePoint(c) : ""; })
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  }

  // ---------- the XMP packet in each kind of file ----------
  // → { xmp: string | "", c2pa: bool, big: bool }
  function findXmp(b, kind) {
    var r = { xmp: "", c2pa: false };
    if (kind === "jpeg") {
      var p = 2, head = XMP_NS + "\u0000";
      while (p + 4 <= b.length && b[p] === 0xff) {
        var m = b[p + 1];
        if (m === 0xda || m === 0xd9) break;
        if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { p += 2; continue; }
        var len = u16be(b, p + 2), end = p + 2 + len;
        if (end > b.length) break;
        if (m === 0xeb && ascii(b, p + 4, Math.min(len, 64)).indexOf("JP") >= 0) r.c2pa = true;
        if (m === 0xe1 && ascii(b, p + 4, head.length) === head && !r.xmp) r.xmp = fromUtf8(b.subarray(p + 4 + head.length, end));
        p = end;
      }
    } else if (kind === "png") {
      var q = 8;
      while (q + 12 <= b.length) {
        var ln = u32be(b, q), t = ascii(b, q + 4, 4), e2 = q + 12 + ln;
        if (e2 > b.length) break;
        if (t === "caBX") r.c2pa = true;
        if (t === "iTXt" && ascii(b, q + 8, 18) === "XML:com.adobe.xmp\u0000" && !r.xmp) {
          // keyword \0, compression flag, method, language \0, translated keyword \0, text
          var d = b.subarray(q + 8, q + 8 + ln), i = 18;
          if (d[i] === 0) {                                  // uncompressed only (as XMP writers do)
            i += 2;
            while (i < d.length && d[i] !== 0) i++;
            i++;
            while (i < d.length && d[i] !== 0) i++;
            i++;
            r.xmp = fromUtf8(d.subarray(i));
          }
        }
        q = e2;
        if (t === "IEND") break;
      }
    } else if (kind === "webp") {
      var w = 12;
      while (w + 8 <= b.length) {
        var id = ascii(b, w, 4), l2 = u32le(b, w + 4), e3 = w + 8 + l2 + (l2 & 1);
        if (w + 8 + l2 > b.length) break;
        if (id === "C2PA") r.c2pa = true;
        if (id === "XMP " && !r.xmp) r.xmp = fromUtf8(b.subarray(w + 8, w + 8 + l2));
        w = e3;
      }
    }
    return r;
  }

  // ---------- reading ----------
  // a property's text in an XMP packet: an element (rdf:Seq / rdf:Bag /
  // rdf:Alt list items joined by "; ", or plain text) or an attribute
  function xmpGet(x, prop) {
    var re = new RegExp("<" + prop + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + prop + ">"), m = re.exec(x);
    if (m) {
      var items = [], li = /<rdf:li(?:\s[^>]*)?>([\s\S]*?)<\/rdf:li>/g, k;
      while ((k = li.exec(m[1]))) items.push(xmlUnesc(k[1].replace(/<[^>]*>/g, "")).trim());
      var v = items.length ? (/<rdf:Alt/.test(m[1]) ? items[0] : items.filter(Boolean).join("; ")) : xmlUnesc(m[1].replace(/<[^>]*>/g, "")).trim();
      if (v) return v;
    }
    var a = new RegExp("\\s" + prop + "=\"([^\"]*)\"").exec(x) || new RegExp("\\s" + prop + "='([^']*)'").exec(x);
    return a ? xmlUnesc(a[1]).trim() : "";
  }
  // IPTC IIM (JPEG APP13 "Photoshop 3.0", 8BIM 0x0404): 2:80 by-line,
  // 2:116 copyright, 2:110 credit, 2:05 object name, 2:120 caption
  function iptcOf(b) {
    var out = {}, p = 2;
    while (p + 4 <= b.length && b[p] === 0xff) {
      var m = b[p + 1];
      if (m === 0xda || m === 0xd9) break;
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { p += 2; continue; }
      var len = u16be(b, p + 2), end = p + 2 + len;
      if (end > b.length) break;
      if (m === 0xed && ascii(b, p + 4, 14) === "Photoshop 3.0\u0000") {
        var q = p + 18;
        while (q + 12 <= end && ascii(b, q, 4) === "8BIM") {
          var rid = u16be(b, q + 4), nl = b[q + 6], np = q + 7 + nl + ((nl + 1) & 1), sz = u32be(b, np), dp = np + 4;
          if (dp + sz > end) break;
          if (rid === 0x0404) {
            var u8 = false, r = dp, e = dp + sz, MAP = { 80: "creator", 116: "copyright", 110: "credit", 5: "title", 120: "description" };
            while (r + 5 <= e && b[r] === 0x1c) {
              var rec = b[r + 1], ds = b[r + 2], dl = u16be(b, r + 3), vs = r + 5;
              if (dl & 0x8000) break;                         // extended length: not for these short fields
              var val = b.subarray(vs, Math.min(e, vs + dl));
              if (rec === 1 && ds === 90 && ascii(val, 0, 3) === "\u001b%G") u8 = true;
              if (rec === 2 && MAP[ds] && !out[MAP[ds]]) out[MAP[ds]] = (u8 ? fromUtf8(val) : latin1(val)).trim();
              r = vs + dl;
            }
          }
          q = dp + sz + (sz & 1);
        }
      }
      p = end;
    }
    return out;
  }
  // EXIF IFD0 (JPEG APP1 "Exif"): 0x013B Artist, 0x8298 Copyright, 0x010E ImageDescription
  function exifOf(b) {
    var out = {}, p = 2;
    while (p + 4 <= b.length && b[p] === 0xff) {
      var m = b[p + 1];
      if (m === 0xda || m === 0xd9) break;
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { p += 2; continue; }
      var len = u16be(b, p + 2), end = p + 2 + len;
      if (end > b.length) break;
      if (m === 0xe1 && ascii(b, p + 4, 6) === "Exif\u0000\u0000") {
        var t = p + 10, le = ascii(b, t, 2) === "II";
        var g16 = function (o) { return le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]; };
        var g32 = function (o) { return le ? u32le(b, o) : u32be(b, o); };
        var ifd = t + g32(t + 4), n = ifd + 2 <= end ? g16(ifd) : 0, TAG = { 0x013b: "creator", 0x8298: "copyright", 0x010e: "description" };
        for (var i = 0; i < n && i < 512; i++) {
          var e = ifd + 2 + i * 12;
          if (e + 12 > end) break;
          var tag = g16(e), type = g16(e + 2), cnt = g32(e + 4);
          if (!TAG[tag] || type !== 2 || cnt > 4000) continue;
          var vo = cnt <= 4 ? e + 8 : t + g32(e + 8);
          if (vo + cnt > end) continue;
          var s = fromUtf8(b.subarray(vo, vo + cnt)).replace(/\u0000+$/, "");
          if (tag === 0x8298) s = s.split("\u0000")[0];       // photographer \0 editor
          if (s.trim()) out[TAG[tag]] = s.trim();
        }
        break;
      }
      p = end;
    }
    return out;
  }
  // the XMP names the property at all (an empty one says "removed here",
  // so the older IPTC/EXIF copy no longer counts)
  function xmpHas(x, prop) { return new RegExp("<" + prop + "[\\s/>]|\\s" + prop + "=").test(x); }
  function legacyOf(b, kind) {
    if (kind !== "jpeg") return {};
    var o1 = iptcOf(b), o2 = exifOf(b), out = {};
    FIELDS.forEach(function (k) { if (o1[k] || o2[k]) out[k] = o1[k] || o2[k]; });
    return out;
  }
  function read(b) {
    var kind = kindOf(b), fields = {};
    if (!kind) return { kind: "", fields: fields, c2pa: false, ai: false };
    var f = findXmp(b, kind), old = legacyOf(b, kind);
    FIELDS.forEach(function (k) {
      var v = f.xmp && xmpHas(f.xmp, PROP[k]) ? xmpGet(f.xmp, PROP[k]) : (old[k] || "");
      if (v) fields[k] = v;
    });
    return { kind: kind, fields: clean(fields), c2pa: f.c2pa, ai: /rainedAlgorithmicMedia/.test(f.xmp) };
  }

  // ---------- writing ----------
  function propXml(k, v) {
    var e = xmlEsc(v);
    if (k === "creator") return "<dc:creator><rdf:Seq>" + v.split(/\s*;\s*/).filter(Boolean).slice(0, 20).map(function (x) { return "<rdf:li>" + xmlEsc(x) + "</rdf:li>"; }).join("") + "</rdf:Seq></dc:creator>";
    if (k === "credit") return "<photoshop:Credit>" + e + "</photoshop:Credit>";
    return "<" + PROP[k] + "><rdf:Alt><rdf:li xml:lang=\"x-default\">" + e + "</rdf:li></rdf:Alt></" + PROP[k] + ">";
  }
  function freshPacket() {
    return '<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
      '<rdf:Description rdf:about=""></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>';
  }
  // the packet with these fields set ("" removes one), the rest kept
  // gone: fields an older IPTC/EXIF copy still holds, so a removal
  // leaves an empty property that hides that copy
  function merge(x, f, gone) {
    gone = gone || {};
    if (!x || !/<rdf:Description[\s>]/.test(x) || !/<\/rdf:RDF>/.test(x)) x = freshPacket();
    var add = [];
    FIELDS.forEach(function (k) {
      if (f[k] === undefined) return;
      var pr = PROP[k];
      x = x.replace(new RegExp("<" + pr + "(?:\\s[^>]*)?>[\\s\\S]*?</" + pr + ">", "g"), "").replace(new RegExp("<" + pr + "(?:\\s[^>]*)?/>", "g"), "")
        .replace(new RegExp("\\s" + pr + "=(\"[^\"]*\"|'[^']*')", "g"), "");
      if (f[k]) add.push(propXml(k, f[k]));
      else if (gone[k]) add.push("<" + pr + "/>");
    });
    if (!add.length) return x;
    // into the first rdf:Description, opened if it was written empty (<… />)
    var m = /<rdf:Description\b([^>]*?)(\/?)>/.exec(x);
    var attrs = m[1];
    Object.keys(NSDECL).forEach(function (p) { if (!new RegExp("xmlns:" + p + "=").test(attrs)) attrs += " xmlns:" + p + "=\"" + NSDECL[p] + "\""; });
    var open = "<rdf:Description" + attrs + ">";
    if (m[2]) return x.slice(0, m.index) + open + add.join("") + "</rdf:Description>" + x.slice(m.index + m[0].length);
    var rest = x.slice(m.index + m[0].length), close = rest.indexOf("</rdf:Description>");
    if (close < 0) return x;
    return x.slice(0, m.index) + open + rest.slice(0, close) + add.join("") + rest.slice(close);
  }
  function putJpeg(b, xmp) {
    var head = utf8(XMP_NS + "\u0000"), body = concat([head, utf8(xmp)]);
    if (body.length + 2 > 65535) return "big";
    var seg = concat([new Uint8Array([0xff, 0xe1, ((body.length + 2) >> 8) & 255, (body.length + 2) & 255]), body]);
    var parts = [b.subarray(0, 2)], p = 2, put = false, hs = XMP_NS + "\u0000";
    while (p + 4 <= b.length && b[p] === 0xff) {
      var m = b[p + 1];
      if (m === 0xda || m === 0xd9) break;
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { parts.push(b.subarray(p, p + 2)); p += 2; continue; }
      var len = u16be(b, p + 2), end = p + 2 + len;
      if (end > b.length) return null;
      var isXmp = m === 0xe1 && ascii(b, p + 4, hs.length) === hs;
      if (!put && !(m === 0xe0 || (m === 0xe1 && !isXmp))) { parts.push(seg); put = true; }
      if (!isXmp) parts.push(b.subarray(p, end));
      p = end;
    }
    if (!put) parts.push(seg);
    parts.push(b.subarray(p));
    return concat(parts);
  }
  function putPng(b, xmp) {
    var parts = [b.subarray(0, 8)], p = 8, put = false;
    var body = concat([utf8("XML:com.adobe.xmp"), new Uint8Array([0, 0, 0, 0, 0]), utf8(xmp)]);
    var type = utf8("iTXt"), chunk = concat([be32(body.length), type, body, be32(crc32(concat([type, body])))]);
    while (p + 12 <= b.length) {
      var len = u32be(b, p), t = ascii(b, p + 4, 4), end = p + 12 + len;
      if (end > b.length) return null;
      var isXmp = t === "iTXt" && ascii(b, p + 8, 18) === "XML:com.adobe.xmp\u0000";
      if (!isXmp) parts.push(b.subarray(p, end));
      if (t === "IHDR" && !put) { parts.push(chunk); put = true; }
      p = end;
      if (t === "IEND") break;
    }
    return put ? concat(parts) : null;
  }
  function putWebp(b, xmp) {
    var chunks = [], p = 12, vp8x = -1, img = null;
    while (p + 8 <= b.length) {
      var id = ascii(b, p, 4), len = u32le(b, p + 4), end = p + 8 + len + (len & 1);
      if (p + 8 + len > b.length) return null;
      if (id !== "XMP ") {
        var c = b.slice(p, Math.min(end, b.length));
        if (id === "VP8X") vp8x = chunks.length;
        if ((id === "VP8 " || id === "VP8L") && !img) img = { id: id, d: c.subarray(8) };
        chunks.push(c);
      }
      p = end;
    }
    if (vp8x < 0) {
      if (!img) return null;
      var w, h, alpha = 0, d = img.d;
      if (img.id === "VP8 ") { if (d.length < 10) return null; w = (d[6] | (d[7] << 8)) & 0x3fff; h = (d[8] | (d[9] << 8)) & 0x3fff; }
      else { if (d.length < 5 || d[0] !== 0x2f) return null; var bits = u32le(d, 1); w = (bits & 0x3fff) + 1; h = ((bits >>> 14) & 0x3fff) + 1; alpha = (bits >>> 28) & 1; }
      var x = new Uint8Array(18);
      x.set(utf8("VP8X")); x.set(le32(10), 4);
      x[8] = alpha ? 0x10 : 0;
      x[12] = (w - 1) & 255; x[13] = ((w - 1) >> 8) & 255; x[14] = ((w - 1) >> 16) & 255;
      x[15] = (h - 1) & 255; x[16] = ((h - 1) >> 8) & 255; x[17] = ((h - 1) >> 16) & 255;
      chunks.unshift(x); vp8x = 0;
    }
    chunks[vp8x][8] |= 0x04;
    var data = utf8(xmp), pad = data.length & 1 ? new Uint8Array([0]) : new Uint8Array(0);
    chunks.push(concat([utf8("XMP "), le32(data.length), data, pad]));
    var all = concat(chunks);
    return concat([utf8("RIFF"), le32(all.length + 4), utf8("WEBP"), all]);
  }
  function write(b, fields) {
    var kind = kindOf(b), none = { bytes: b, how: "" };
    if (!kind) return none;
    var f = clean(fields), found = findXmp(b, kind);
    if (found.c2pa) return { bytes: b, how: "c2pa" };
    var now = read(b).fields, same = FIELDS.every(function (k) { return f[k] === undefined || (f[k] || "") === (now[k] || ""); });
    if (same) return { bytes: b, how: "same" };
    var out;
    try {
      var xmp = merge(found.xmp, f, legacyOf(b, kind));
      out = kind === "jpeg" ? putJpeg(b, xmp) : kind === "png" ? putPng(b, xmp) : putWebp(b, xmp);
    } catch (e) { out = null; }
    if (out === "big") return { bytes: b, how: "big" };
    return out ? { bytes: out, how: "xmp" } : none;
  }

  var api = { FIELDS: FIELDS, MAX: MAX, read: read, write: write, clean: clean, kindOf: kindOf, merge: merge };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.orosImgMeta = api;
})(typeof window !== "undefined" ? window : this);
