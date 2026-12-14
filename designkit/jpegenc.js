// ============================================================
// orOS designkit — jpegenc.js (v1.0.0, GL-L5-PDFX): a small baseline
// JPEG encoder for CMYK pictures in a print PDF. Browsers encode only
// RGB JPEGs, so a picture converted to the printer's CMYK was kept as
// a lossless Flate stream (huge for a magazine full of photos).
//   encode(w, h, cmyk (Uint8Array, 4 bytes a pixel, 0 = no ink),
//          quality 1..100) → Uint8Array (a JFIF-less baseline JPEG,
//          4 components, no subsampling, no Adobe marker: the values
//          are the inks as they are, which PDF's DCTDecode with
//          /DeviceCMYK reads directly)
// The standard tables of ITU-T T.81 Annex K (the luminance ones for
// every ink), the separable AAN forward DCT, one scan. Pure: Node
// tests run it. Exposes orosDK.jpegenc / module.exports.
// ============================================================
(function (root) {
  "use strict";

  var ZZ = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
    35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
  var QL = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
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
  var AAN = [1, 1.387039845, 1.306562965, 1.175875602, 1, 0.785694958, 0.541196100, 0.275899379];

  // canonical Huffman codes from BITS / VALS → { value: [code, length] }
  function huff(bits, vals) {
    var out = {}, code = 0, k = 0;
    for (var len = 1; len <= 16; len++) {
      for (var i = 0; i < bits[len - 1]; i++) out[vals[k++]] = [code++, len];
      code <<= 1;
    }
    return out;
  }
  var HDC = huff(DC_BITS, DC_VALS), HAC = huff(AC_BITS, AC_VALS);

  function quantTable(quality) {
    var q = Math.max(1, Math.min(100, Math.round(quality || 90)));
    var s = q < 50 ? 5000 / q : 200 - q * 2, t = new Array(64), f = new Float64Array(64);
    for (var i = 0; i < 64; i++) t[i] = Math.max(1, Math.min(255, Math.floor((QL[i] * s + 50) / 100)));
    for (var r = 0, k = 0; r < 8; r++) for (var c = 0; c < 8; c++, k++) f[k] = 1 / (t[k] * AAN[r] * AAN[c] * 8);
    return { table: t, f: f };
  }

  // the AAN forward DCT of one 8×8 block (in place), then quantized
  function fdct(d, f, out) {
    var i, t0, t1, t2, t3, t4, t5, t6, t7, t10, t11, t12, t13, z1, z2, z3, z4, z5, z11, z13, p;
    for (p = 0; p < 64; p += 8) {
      t0 = d[p] + d[p + 7]; t7 = d[p] - d[p + 7]; t1 = d[p + 1] + d[p + 6]; t6 = d[p + 1] - d[p + 6];
      t2 = d[p + 2] + d[p + 5]; t5 = d[p + 2] - d[p + 5]; t3 = d[p + 3] + d[p + 4]; t4 = d[p + 3] - d[p + 4];
      t10 = t0 + t3; t13 = t0 - t3; t11 = t1 + t2; t12 = t1 - t2;
      d[p] = t10 + t11; d[p + 4] = t10 - t11;
      z1 = (t12 + t13) * 0.707106781; d[p + 2] = t13 + z1; d[p + 6] = t13 - z1;
      t10 = t4 + t5; t11 = t5 + t6; t12 = t6 + t7;
      z5 = (t10 - t12) * 0.382683433; z2 = 0.541196100 * t10 + z5; z4 = 1.306562965 * t12 + z5; z3 = t11 * 0.707106781;
      z11 = t7 + z3; z13 = t7 - z3;
      d[p + 5] = z13 + z2; d[p + 3] = z13 - z2; d[p + 1] = z11 + z4; d[p + 7] = z11 - z4;
    }
    for (p = 0; p < 8; p++) {
      t0 = d[p] + d[p + 56]; t7 = d[p] - d[p + 56]; t1 = d[p + 8] + d[p + 48]; t6 = d[p + 8] - d[p + 48];
      t2 = d[p + 16] + d[p + 40]; t5 = d[p + 16] - d[p + 40]; t3 = d[p + 24] + d[p + 32]; t4 = d[p + 24] - d[p + 32];
      t10 = t0 + t3; t13 = t0 - t3; t11 = t1 + t2; t12 = t1 - t2;
      d[p] = t10 + t11; d[p + 32] = t10 - t11;
      z1 = (t12 + t13) * 0.707106781; d[p + 16] = t13 + z1; d[p + 48] = t13 - z1;
      t10 = t4 + t5; t11 = t5 + t6; t12 = t6 + t7;
      z5 = (t10 - t12) * 0.382683433; z2 = 0.541196100 * t10 + z5; z4 = 1.306562965 * t12 + z5; z3 = t11 * 0.707106781;
      z11 = t7 + z3; z13 = t7 - z3;
      d[p + 40] = z13 + z2; d[p + 24] = z13 - z2; d[p + 8] = z11 + z4; d[p + 56] = z11 - z4;
    }
    for (i = 0; i < 64; i++) { var v = d[i] * f[i]; out[i] = v > 0 ? Math.floor(v + 0.5) : Math.ceil(v - 0.5); }
  }

  function Writer(size) {
    var buf = new Uint8Array(size), n = 0, acc = 0, nb = 0;
    function grow(k) { if (n + k <= buf.length) return; var b = new Uint8Array(Math.max(buf.length * 2, n + k + 1024)); b.set(buf.subarray(0, n)); buf = b; }
    return {
      byte: function (b) { grow(1); buf[n++] = b; },
      word: function (w) { grow(2); buf[n++] = (w >> 8) & 255; buf[n++] = w & 255; },
      bits: function (code, len) {
        acc = (acc << len) | code; nb += len;
        while (nb >= 8) {
          var b = (acc >> (nb - 8)) & 255;
          grow(2); buf[n++] = b; if (b === 255) buf[n++] = 0;   // byte stuffing
          nb -= 8;
        }
        acc &= (1 << nb) - 1;
      },
      flush: function () { if (nb > 0) this.bits((1 << (8 - nb)) - 1, 8 - nb); },
      done: function () { return buf.slice(0, n); }
    };
  }
  function bitsOf(v) { var a = v < 0 ? -v : v, n = 0; while (a) { n++; a >>= 1; } return n; }

  function encode(w, h, data, quality) {
    if (!(w > 0 && h > 0) || !data || data.length < w * h * 4) throw new Error("jpegenc");
    var Q = quantTable(quality), W = Writer(Math.max(4096, (w * h * 4) >> 2));
    // SOI, DQT, SOF0 (4 components 1×1), DHT ×2, SOS
    W.word(0xffd8);
    W.word(0xffdb); W.word(67); W.byte(0); for (var i = 0; i < 64; i++) W.byte(Q.table[ZZ[i]]);
    W.word(0xffc0); W.word(8 + 3 * 4); W.byte(8); W.word(h); W.word(w); W.byte(4);
    for (var c = 0; c < 4; c++) { W.byte(c + 1); W.byte(0x11); W.byte(0); }
    W.word(0xffc4); W.word(2 + 17 + 12 + 17 + 162);
    W.byte(0x00); DC_BITS.forEach(W.byte); DC_VALS.forEach(W.byte);
    W.byte(0x10); AC_BITS.forEach(W.byte); AC_VALS.forEach(W.byte);
    W.word(0xffda); W.word(6 + 2 * 4); W.byte(4);
    for (c = 0; c < 4; c++) { W.byte(c + 1); W.byte(0x00); }
    W.byte(0); W.byte(63); W.byte(0);
    var blk = new Float64Array(64), q = new Int32Array(64), pred = [0, 0, 0, 0];
    for (var by = 0; by < h; by += 8) {
      for (var bx = 0; bx < w; bx += 8) {
        for (c = 0; c < 4; c++) {
          for (var y = 0, k = 0; y < 8; y++) {
            var yy = Math.min(h - 1, by + y), row = yy * w;
            for (var x = 0; x < 8; x++, k++) blk[k] = data[(row + Math.min(w - 1, bx + x)) * 4 + c] - 128;
          }
          fdct(blk, Q.f, q);
          // DC
          var diff = q[0] - pred[c], nbits = bitsOf(diff);
          pred[c] = q[0];
          W.bits(HDC[nbits][0], HDC[nbits][1]);
          if (nbits) W.bits(diff < 0 ? diff + (1 << nbits) - 1 : diff, nbits);
          // AC, in zigzag order with runs of zeros
          var run = 0;
          for (var z = 1; z < 64; z++) {
            var v = q[ZZ[z]];
            if (!v) { run++; continue; }
            while (run > 15) { W.bits(HAC[0xf0][0], HAC[0xf0][1]); run -= 16; }
            var nb = bitsOf(v), sym = (run << 4) | nb;
            W.bits(HAC[sym][0], HAC[sym][1]);
            W.bits(v < 0 ? v + (1 << nb) - 1 : v, nb);
            run = 0;
          }
          if (run) W.bits(HAC[0][0], HAC[0][1]);   // end of block
        }
      }
    }
    W.flush();
    W.word(0xffd9);
    return W.done();
  }

  var api = { VERSION: "1.0.0", encode: encode };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else { root.orosDK = root.orosDK || {}; root.orosDK.jpegenc = api; }
})(typeof window !== "undefined" ? window : this);
