// ============================================================
// orOS Files — hash-core.js: file checksums (HASH-1, v1.1.0 SUMS-1)
// Pure: no DOM, no storage. Exposes window.OrosHashCore (browser)
// or module.exports (Node tests). MIT, shared with Soffitta's
// File checksum tool (Claude/Κοινό/shared/soffitta-oros/).
//
// create(algo) → { update(Uint8Array), hex() } for "md5", "sha1",
// "sha256" and "sha512", fed in parts of any size, so a file of any
// size is hashed piece by piece (Files reads it in 8 MB slices).
// hex() ends the hash; the object must not be fed after it.
// detect(text) → { algo, hex } | null: a pasted checksum, its
// algorithm by its length (32 md5, 40 sha1, 64 sha256, 128 sha512
// hex digits). Spaces, a "sha256:" / "SHA-256 =" style label, a
// trailing "  file.iso" (the sha256sum line) and case are ignored.
// same(a, b): two hex strings are the same checksum (case ignored).
// ============================================================
(function (root) {
  "use strict";

  var ALGOS = ["md5", "sha1", "sha256", "sha512"];
  var BY_LEN = { 32: "md5", 40: "sha1", 64: "sha256", 128: "sha512" };
  var LABELS = { md5: "MD5", sha1: "SHA-1", sha256: "SHA-256", sha512: "SHA-512" };

  function hex32(w, little) {
    var s = "";
    for (var i = 0; i < 4; i++) {
      var b = little ? (w >>> (8 * i)) & 255 : (w >>> (24 - 8 * i)) & 255;
      s += (b < 16 ? "0" : "") + b.toString(16);
    }
    return s;
  }

  // A block hasher: blockLen bytes at a time, the tail kept in buf.
  // compress(block Uint8Array, offset) works on the state; finish()
  // pads with the length (lenBytes, big or little endian).
  function Blocks(blockLen, lenBytes, little, compress, out) {
    this.bl = blockLen;
    this.buf = new Uint8Array(blockLen);
    this.used = 0;
    this.lo = 0;        // bytes fed, low 32 bits
    this.hi = 0;        // bytes fed / 2^32
    this.lenBytes = lenBytes;
    this.little = little;
    this.compress = compress;
    this.out = out;
    this.done = false;
  }
  Blocks.prototype.update = function (data) {
    if (this.done) throw new Error("hash finished");
    if (!(data instanceof Uint8Array)) data = new Uint8Array(data);
    var n = data.length, i = 0, bl = this.bl;
    var lo = this.lo + n;
    this.hi += Math.floor(lo / 4294967296);
    this.lo = lo % 4294967296;
    if (this.used) {
      var take = Math.min(bl - this.used, n);
      this.buf.set(data.subarray(0, take), this.used);
      this.used += take; i = take;
      if (this.used < bl) return this;
      this.compress(this.buf, 0);
      this.used = 0;
    }
    for (; i + bl <= n; i += bl) this.compress(data, i);
    if (i < n) { this.buf.set(data.subarray(i), 0); this.used = n - i; }
    return this;
  };
  Blocks.prototype.hex = function () {
    if (this.done) throw new Error("hash finished");
    var bl = this.bl, lb = this.lenBytes;
    // bit length = bytes * 8, as hi:lo 32-bit words
    var bitsLo = (this.lo * 8) % 4294967296;
    var bitsHi = (this.hi * 8 + Math.floor(this.lo * 8 / 4294967296)) % 4294967296;
    var buf = this.buf, used = this.used;
    buf[used++] = 0x80;
    if (used > bl - lb) {
      buf.fill(0, used);
      this.compress(buf, 0);
      used = 0;
    }
    buf.fill(0, used);
    var p = bl - lb, k;
    if (this.little) {
      for (k = 0; k < 4; k++) buf[p + k] = (bitsLo >>> (8 * k)) & 255;
      for (k = 0; k < 4; k++) buf[p + 4 + k] = (bitsHi >>> (8 * k)) & 255;
    } else {
      for (k = 0; k < 4; k++) buf[bl - 1 - k] = (bitsLo >>> (8 * k)) & 255;
      for (k = 0; k < 4; k++) buf[bl - 5 - k] = (bitsHi >>> (8 * k)) & 255;
    }
    this.compress(buf, 0);
    this.done = true;
    return this.out();
  };

  // ---------- MD5 (RFC 1321) ----------
  var MD5_S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  var MD5_K = [];
  for (var mi = 0; mi < 64; mi++) MD5_K[mi] = Math.floor(Math.abs(Math.sin(mi + 1)) * 4294967296) | 0;
  function md5() {
    var h = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
    var x = new Int32Array(16);
    return new Blocks(64, 8, true, function (b, o) {
      for (var j = 0; j < 16; j++) {
        var q = o + j * 4;
        x[j] = b[q] | (b[q + 1] << 8) | (b[q + 2] << 16) | (b[q + 3] << 24);
      }
      var a = h[0], bb = h[1], c = h[2], d = h[3];
      for (var i = 0; i < 64; i++) {
        var f, g, r = i >> 4;
        if (r === 0) { f = (bb & c) | (~bb & d); g = i; }
        else if (r === 1) { f = (d & bb) | (~d & c); g = (5 * i + 1) & 15; }
        else if (r === 2) { f = bb ^ c ^ d; g = (3 * i + 5) & 15; }
        else { f = c ^ (bb | ~d); g = (7 * i) & 15; }
        var s = MD5_S[(r << 2) | (i & 3)];
        var t = (a + f + MD5_K[i] + x[g]) | 0;
        a = d; d = c; c = bb;
        bb = (bb + ((t << s) | (t >>> (32 - s)))) | 0;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + bb) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
    }, function () { return h.map(function (w) { return hex32(w, true); }).join(""); });
  }

  // ---------- SHA-1 (FIPS 180-4) ----------
  function sha1() {
    var h = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476, 0xc3d2e1f0 | 0];
    var w = new Int32Array(80);
    return new Blocks(64, 8, false, function (b, o) {
      var i;
      for (i = 0; i < 16; i++) {
        var q = o + i * 4;
        w[i] = (b[q] << 24) | (b[q + 1] << 16) | (b[q + 2] << 8) | b[q + 3];
      }
      for (; i < 80; i++) { var v = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]; w[i] = (v << 1) | (v >>> 31); }
      var a = h[0], bb = h[1], c = h[2], d = h[3], e = h[4];
      for (i = 0; i < 80; i++) {
        var f, k;
        if (i < 20) { f = (bb & c) | (~bb & d); k = 0x5a827999; }
        else if (i < 40) { f = bb ^ c ^ d; k = 0x6ed9eba1; }
        else if (i < 60) { f = (bb & c) | (bb & d) | (c & d); k = 0x8f1bbcdc | 0; }
        else { f = bb ^ c ^ d; k = 0xca62c1d6 | 0; }
        var t = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) | 0;
        e = d; d = c; c = (bb << 30) | (bb >>> 2); bb = a; a = t;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + bb) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0; h[4] = (h[4] + e) | 0;
    }, function () { return h.map(function (x) { return hex32(x, false); }).join(""); });
  }

  // ---------- SHA-256 (FIPS 180-4) ----------
  var K256 = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ].map(function (v) { return v | 0; });
  function sha256() {
    var h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
      .map(function (v) { return v | 0; });
    var w = new Int32Array(64);
    return new Blocks(64, 8, false, function (b, o) {
      var i;
      for (i = 0; i < 16; i++) {
        var q = o + i * 4;
        w[i] = (b[q] << 24) | (b[q + 1] << 16) | (b[q + 2] << 8) | b[q + 3];
      }
      for (; i < 64; i++) {
        var x = w[i - 15], y = w[i - 2];
        var s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
        var s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      var a = h[0], bb = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
      for (i = 0; i < 64; i++) {
        var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        var ch = (e & f) ^ (~e & g);
        var t1 = (hh + S1 + ch + K256[i] + w[i]) | 0;
        var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        var mj = (a & bb) ^ (a & c) ^ (bb & c);
        var t2 = (S0 + mj) | 0;
        hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + bb) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
      h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0;
    }, function () { return h.map(function (x) { return hex32(x, false); }).join(""); });
  }

  // ---------- SHA-512 (FIPS 180-4), 64-bit words as hi/lo pairs ----------
  var K512 = [
    "428a2f98d728ae22", "7137449123ef65cd", "b5c0fbcfec4d3b2f", "e9b5dba58189dbbc", "3956c25bf348b538",
    "59f111f1b605d019", "923f82a4af194f9b", "ab1c5ed5da6d8118", "d807aa98a3030242", "12835b0145706fbe",
    "243185be4ee4b28c", "550c7dc3d5ffb4e2", "72be5d74f27b896f", "80deb1fe3b1696b1", "9bdc06a725c71235",
    "c19bf174cf692694", "e49b69c19ef14ad2", "efbe4786384f25e3", "0fc19dc68b8cd5b5", "240ca1cc77ac9c65",
    "2de92c6f592b0275", "4a7484aa6ea6e483", "5cb0a9dcbd41fbd4", "76f988da831153b5", "983e5152ee66dfab",
    "a831c66d2db43210", "b00327c898fb213f", "bf597fc7beef0ee4", "c6e00bf33da88fc2", "d5a79147930aa725",
    "06ca6351e003826f", "142929670a0e6e70", "27b70a8546d22ffc", "2e1b21385c26c926", "4d2c6dfc5ac42aed",
    "53380d139d95b3df", "650a73548baf63de", "766a0abb3c77b2a8", "81c2c92e47edaee6", "92722c851482353b",
    "a2bfe8a14cf10364", "a81a664bbc423001", "c24b8b70d0f89791", "c76c51a30654be30", "d192e819d6ef5218",
    "d69906245565a910", "f40e35855771202a", "106aa07032bbd1b8", "19a4c116b8d2d0c8", "1e376c085141ab53",
    "2748774cdf8eeb99", "34b0bcb5e19b48a8", "391c0cb3c5c95a63", "4ed8aa4ae3418acb", "5b9cca4f7763e373",
    "682e6ff3d6b2b8a3", "748f82ee5defb2fc", "78a5636f43172f60", "84c87814a1f0ab72", "8cc702081a6439ec",
    "90befffa23631e28", "a4506cebde82bde9", "bef9a3f7b2c67915", "c67178f2e372532b", "ca273eceea26619c",
    "d186b8c721c0c207", "eada7dd6cde0eb1e", "f57d4f7fee6ed178", "06f067aa72176fba", "0a637dc5a2c898a6",
    "113f9804bef90dae", "1b710b35131c471b", "28db77f523047d84", "32caab7b40c72493", "3c9ebe0a15c9bebc",
    "431d67c49c100d4c", "4cc5d4becb3e42b6", "597f299cfc657e2a", "5fcb6fab3ad6faec", "6c44198c4a475817"
  ];
  var K512H = new Int32Array(80), K512L = new Int32Array(80);
  K512.forEach(function (s, i) { K512H[i] = parseInt(s.slice(0, 8), 16) | 0; K512L[i] = parseInt(s.slice(8), 16) | 0; });
  var IV512 = ["6a09e667f3bcc908", "bb67ae8584caa73b", "3c6ef372fe94f82b", "a54ff53a5f1d36f1",
    "510e527fade682d1", "9b05688c2b3e6c1f", "1f83d9abfb41bd6b", "5be0cd19137e2179"];
  function sha512() {
    var hH = new Int32Array(8), hL = new Int32Array(8);
    IV512.forEach(function (s, i) { hH[i] = parseInt(s.slice(0, 8), 16) | 0; hL[i] = parseInt(s.slice(8), 16) | 0; });
    var wH = new Int32Array(80), wL = new Int32Array(80);
    // rotr / shr of (h, l) giving the high or the low word
    function rH(h, l, n) { return n < 32 ? (h >>> n) | (l << (32 - n)) : (l >>> (n - 32)) | (h << (64 - n)); }
    function rL(h, l, n) { return n < 32 ? (l >>> n) | (h << (32 - n)) : (h >>> (n - 32)) | (l << (64 - n)); }
    function sH(h, l, n) { return h >>> n; }
    function sL(h, l, n) { return (l >>> n) | (h << (32 - n)); }
    var R = new Int32Array(2);   // result of add: R[0] high, R[1] low
    function add(ah, al, bh, bl) {
      var lo = (al >>> 0) + (bl >>> 0);
      R[0] = (ah + bh + (lo > 0xffffffff ? 1 : 0)) | 0;
      R[1] = lo | 0;
    }
    return new Blocks(128, 16, false, function (b, o) {
      var i;
      for (i = 0; i < 16; i++) {
        var q = o + i * 8;
        wH[i] = (b[q] << 24) | (b[q + 1] << 16) | (b[q + 2] << 8) | b[q + 3];
        wL[i] = (b[q + 4] << 24) | (b[q + 5] << 16) | (b[q + 6] << 8) | b[q + 7];
      }
      for (; i < 80; i++) {
        var xh = wH[i - 15], xl = wL[i - 15], yh = wH[i - 2], yl = wL[i - 2];
        var s0h = rH(xh, xl, 1) ^ rH(xh, xl, 8) ^ sH(xh, xl, 7);
        var s0l = rL(xh, xl, 1) ^ rL(xh, xl, 8) ^ sL(xh, xl, 7);
        var s1h = rH(yh, yl, 19) ^ rH(yh, yl, 61) ^ sH(yh, yl, 6);
        var s1l = rL(yh, yl, 19) ^ rL(yh, yl, 61) ^ sL(yh, yl, 6);
        add(wH[i - 16], wL[i - 16], s0h, s0l);
        add(R[0], R[1], wH[i - 7], wL[i - 7]);
        add(R[0], R[1], s1h, s1l);
        wH[i] = R[0]; wL[i] = R[1];
      }
      var ah = hH[0], al = hL[0], bh = hH[1], bL = hL[1], ch = hH[2], cl = hL[2], dh = hH[3], dl = hL[3];
      var eh = hH[4], el = hL[4], fh = hH[5], fl = hL[5], gh = hH[6], gl = hL[6], hh = hH[7], hl = hL[7];
      for (i = 0; i < 80; i++) {
        var S1h = rH(eh, el, 14) ^ rH(eh, el, 18) ^ rH(eh, el, 41);
        var S1l = rL(eh, el, 14) ^ rL(eh, el, 18) ^ rL(eh, el, 41);
        var chh = (eh & fh) ^ (~eh & gh), chl = (el & fl) ^ (~el & gl);
        add(hh, hl, S1h, S1l); add(R[0], R[1], chh, chl); add(R[0], R[1], K512H[i], K512L[i]); add(R[0], R[1], wH[i], wL[i]);
        var t1h = R[0], t1l = R[1];
        var S0h = rH(ah, al, 28) ^ rH(ah, al, 34) ^ rH(ah, al, 39);
        var S0l = rL(ah, al, 28) ^ rL(ah, al, 34) ^ rL(ah, al, 39);
        var mjh = (ah & bh) ^ (ah & ch) ^ (bh & ch), mjl = (al & bL) ^ (al & cl) ^ (bL & cl);
        add(S0h, S0l, mjh, mjl);
        var t2h = R[0], t2l = R[1];
        hh = gh; hl = gl; gh = fh; gl = fl; fh = eh; fl = el;
        add(dh, dl, t1h, t1l); eh = R[0]; el = R[1];
        dh = ch; dl = cl; ch = bh; cl = bL; bh = ah; bL = al;
        add(t1h, t1l, t2h, t2l); ah = R[0]; al = R[1];
      }
      add(hH[0], hL[0], ah, al); hH[0] = R[0]; hL[0] = R[1];
      add(hH[1], hL[1], bh, bL); hH[1] = R[0]; hL[1] = R[1];
      add(hH[2], hL[2], ch, cl); hH[2] = R[0]; hL[2] = R[1];
      add(hH[3], hL[3], dh, dl); hH[3] = R[0]; hL[3] = R[1];
      add(hH[4], hL[4], eh, el); hH[4] = R[0]; hL[4] = R[1];
      add(hH[5], hL[5], fh, fl); hH[5] = R[0]; hL[5] = R[1];
      add(hH[6], hL[6], gh, gl); hH[6] = R[0]; hL[6] = R[1];
      add(hH[7], hL[7], hh, hl); hH[7] = R[0]; hL[7] = R[1];
    }, function () {
      var s = "";
      for (var i = 0; i < 8; i++) s += hex32(hH[i], false) + hex32(hL[i], false);
      return s;
    });
  }

  var MAKERS = { md5: md5, sha1: sha1, sha256: sha256, sha512: sha512 };
  function create(algo) {
    var m = MAKERS[String(algo || "").toLowerCase()];
    if (!m) throw new Error("unknown algorithm");
    return m();
  }

  // A pasted checksum → { algo, hex } or null.
  function detect(text) {
    var s = String(text == null ? "" : text).trim();
    if (!s || s.length > 1000) return null;
    // "SHA256 (file.iso) = abc…" (BSD style): the part after the last "="
    var eq = s.lastIndexOf("=");
    if (eq >= 0 && /^[\s0-9a-fA-F]*$/.test(s.slice(eq + 1)) && s.slice(eq + 1).trim()) s = s.slice(eq + 1);
    // "sha256:abc…" / "SHA-256: abc…"
    s = s.replace(/^\s*(md5|sha-?1|sha-?256|sha-?512)\s*[:=]?\s*/i, "");
    s = s.trim();
    // "abc…  file.iso" / "abc… *file.iso" (sha256sum): the first word
    var first = s.split(/\s+/)[0].toLowerCase();
    if (/^[0-9a-f]+$/.test(first) && BY_LEN[first.length]) return { algo: BY_LEN[first.length], hex: first };
    // "ab cd ef …" written in groups
    var all = s.replace(/\s+/g, "").toLowerCase();
    if (/^[0-9a-f]+$/.test(all) && BY_LEN[all.length]) return { algo: BY_LEN[all.length], hex: all };
    return null;
  }

  function same(a, b) {
    a = String(a || "").replace(/\s+/g, "").toLowerCase();
    b = String(b || "").replace(/\s+/g, "").toLowerCase();
    if (!a || a.length !== b.length) return false;
    var d = 0;
    for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return d === 0;
  }

  // SUMS-1 (Soffitta round 2, Chris 2026-12-22): a SHA256SUMS file.
  // parseSums(text) → [{ hex, name }]: "hex  name" / "hex *name" lines
  // (sha256sum), 64 hex digits only; "./" dropped, "\\" read as "/";
  // a name that leaves the folder ("..", "/a", "C:"), is empty or has a
  // control character is skipped, so a check never reads outside.
  // Comments (#) and junk lines are skipped. At most MAX_SUMS rows.
  var MAX_SUMS = 5000;
  function safeName(n) {
    n = String(n || "").replace(/\\/g, "/").replace(/^(\.\/)+/, "");
    if (!n || n.length > 1000 || /[\u0000-\u001f\u007f]/.test(n) || /^\//.test(n) || /^[A-Za-z]:/.test(n)) return "";
    var parts = n.split("/");
    for (var i = 0; i < parts.length; i++) if (!parts[i] || parts[i] === "." || parts[i] === "..") return "";
    return n;
  }
  function parseSums(text) {
    var out = [];
    String(text == null ? "" : text).split(/\r?\n/).forEach(function (line) {
      if (out.length >= MAX_SUMS) return;
      var m = /^\s*([0-9a-fA-F]{64}) [ *](.+?)\s*$/.exec(line);
      if (!m) return;
      var name = safeName(m[2]);
      if (name) out.push({ hex: m[1].toLowerCase(), name: name });
    });
    return out;
  }
  // rows [{ name, hex }] → the text of a SHA256SUMS file (sorted by name,
  // "/" between folders, one "hex  name" line each, "\n" at the end).
  function makeSums(rows) {
    return (rows || []).filter(function (r) { return r && /^[0-9a-f]{64}$/.test(r.hex) && safeName(r.name); })
      .slice().sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; })
      .map(function (r) { return r.hex + "  " + r.name + "\n"; }).join("");
  }
  // A file that holds such a list, by its name.
  function isSumsName(name) { return /^(sha256sums?|checksums?)(\.txt)?$|\.sha256(sum)?$/i.test(String(name || "")); }

  var api = { version: "1.1.0", ALGOS: ALGOS, LABELS: LABELS, create: create, detect: detect, same: same,
              MAX_SUMS: MAX_SUMS, safeName: safeName, parseSums: parseSums, makeSums: makeSums, isSumsName: isSumsName };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OrosHashCore = api;
})(typeof self !== "undefined" ? self : this);
