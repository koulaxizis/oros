// ============================================================
// orOS Files — shrink-core.js: «Make smaller» for pictures
// (SHRINK-1, v1.0.0). Pure: no DOM, no storage. Exposes
// window.OrosShrink (browser) or module.exports (Node tests). MIT,
// shared with Soffitta's Image shrinker (Claude/Κοινό/shared/
// soffitta-oros/).
//
//   canShrink(name)          a picture the browser can draw
//   fit(w, h, long)          the size with the long side at most
//                            `long` (0 = as it is); never larger
//   outName(name, fmt, same) "Beach.jpg" → "Beach (small).jpg"; same:
//                            "Beach.jpg" (into the "Small" folder)
//                            (fmt "jpg" | "webp" | "png" | "avif")
//   ladder(q, under)         the attempts to fit under a size:
//                            [{ q, scale }…], the asked quality first,
//                            then lower qualities down to 40, then
//                            smaller sizes (no limit: one attempt)
//   exifApp1(jpeg)           the original's EXIF segment (FF E1 …)
//                            or null; bounded, never throws
//   upright(seg)             a copy with the orientation set to 1
//                            (the new picture is drawn upright)
//   withExif(jpeg, seg)      the new JPEG with that segment after
//                            SOI / JFIF (when the person keeps the
//                            location and camera details)
// ============================================================
(function (root) {
  "use strict";

  var DRAWABLE = /\.(jpe?g|jfif|png|webp|gif|bmp|avif)$/i;
  var EXT = { jpg: "jpg", webp: "webp", png: "png", avif: "avif" };
  var MIME = { jpg: "image/jpeg", webp: "image/webp", png: "image/png", avif: "image/avif" };
  var SIDES = [1280, 1920, 2560, 0];

  function canShrink(name) { return DRAWABLE.test(String(name || "")); }

  function fit(w, h, long) {
    w = Math.max(1, Math.round(+w || 1)); h = Math.max(1, Math.round(+h || 1));
    long = Math.round(+long || 0);
    var big = Math.max(w, h);
    if (!long || big <= long) return { w: w, h: h };
    var k = long / big;
    return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
  }

  // same (SHRINK-DIR, into the "Small" folder): the name stays, only
  // the extension follows the format.
  function outName(name, fmt, same) {
    var n = String(name || "picture"), dot = n.lastIndexOf(".");
    var stem = dot > 0 ? n.slice(0, dot) : n;
    return stem + (same ? "." : " (small).") + (EXT[fmt] || "jpg");
  }

  function ladder(q, under) {
    q = Math.max(40, Math.min(95, Math.round(+q || 82)));
    if (!(under > 0)) return [{ q: q, scale: 1 }];
    var out = [], v;
    for (v = q; v > 40; v -= 10) out.push({ q: v, scale: 1 });
    out.push({ q: 40, scale: 1 });
    [0.85, 0.7, 0.55, 0.4].forEach(function (s) { out.push({ q: Math.min(q, 70), scale: s }); });
    return out;
  }

  function u16(b, o, le) { return le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]; }
  function u32(b, o, le) {
    return le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 16777216
      : b[o] * 16777216 + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);
  }

  // The APP1 "Exif\0\0" segment of a JPEG, markers included.
  function exifApp1(b) {
    if (!b || b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
    var i = 2, guard = 0;
    while (i + 4 <= b.length && guard++ < 256) {
      if (b[i] !== 0xff) return null;
      var mk = b[i + 1];
      if (mk === 0xff) { i++; continue; }
      if (mk === 0xda || mk === 0xd9) return null;
      var len = (b[i + 2] << 8) | b[i + 3];
      if (len < 2 || i + 2 + len > b.length) return null;
      if (mk === 0xe1 && len >= 8 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 &&
          b[i + 7] === 0x66 && b[i + 8] === 0 && b[i + 9] === 0) {
        return b.slice(i, i + 2 + len);
      }
      i += 2 + len;
    }
    return null;
  }

  // A copy of the segment with IFD0's orientation (0x0112) set to 1.
  function upright(seg) {
    if (!seg) return null;
    var s = seg.slice(0), t = 10;          // FF E1 len(2) "Exif\0\0"
    if (s.length < t + 8) return s;
    var le = s[t] === 0x49 && s[t + 1] === 0x49;
    if (!le && !(s[t] === 0x4d && s[t + 1] === 0x4d)) return s;
    var ifd = t + u32(s, t + 4, le);
    if (ifd + 2 > s.length) return s;
    var n = Math.min(u16(s, ifd, le), 512);
    for (var k = 0; k < n; k++) {
      var e = ifd + 2 + k * 12;
      if (e + 12 > s.length) break;
      if (u16(s, e, le) === 0x0112 && u16(s, e + 2, le) === 3) {
        if (le) { s[e + 8] = 1; s[e + 9] = 0; } else { s[e + 8] = 0; s[e + 9] = 1; }
        break;
      }
    }
    return s;
  }

  // The new JPEG with seg placed after SOI (and after its JFIF APP0).
  function withExif(jpeg, seg) {
    if (!seg || !jpeg || jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return jpeg;
    var at = 2;
    if (jpeg[2] === 0xff && jpeg[3] === 0xe0 && jpeg.length > 6) at = 4 + ((jpeg[4] << 8) | jpeg[5]);
    if (at > jpeg.length) return jpeg;
    var out = new Uint8Array(jpeg.length + seg.length);
    out.set(jpeg.subarray(0, at), 0);
    out.set(seg, at);
    out.set(jpeg.subarray(at), at + seg.length);
    return out;
  }

  var api = { version: "1.0.0", SIDES: SIDES, MIME: MIME, canShrink: canShrink, fit: fit, outName: outName,
    ladder: ladder, exifApp1: exifApp1, upright: upright, withExif: withExif };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OrosShrink = api;
})(typeof self !== "undefined" ? self : this);
