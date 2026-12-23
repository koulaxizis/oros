// ============================================================
// orOS Montage — multicam sync (MC-1, ΠΡΦ-6 wave B). Pure, no DOM.
// Finds how far apart two recordings of the same moment are from their
// sound: each sound becomes an onset curve (how fast its loudness rises,
// RATE values a second), and the curves are cross-correlated with an FFT.
// The answer is the offset off (seconds) with b's time = a's time + off,
// and how sure it is (score = the peak over the next best peak more than
// half a second away; below SURE it asks the person to line them up).
//
//   MontageMulticam.onset(env)            Float32Array envelope → onset
//   MontageMulticam.offset(envA, envB)    → { off, score, sure }
//   MontageMulticam.envelope(samples, sr) mono samples → RATE Hz loudness
//
// UMD: module.exports in Node, window.MontageMulticam in the browser.
// ============================================================
(function (root) {
  "use strict";

  var RATE = 200;                     // envelope values a second (5 ms)
  var MAX_SEC = 40 * 60;              // longest stretch compared, each side
  var SURE = 1.3;

  // Loudness (RMS) of every 1/RATE s of mono samples at sr Hz.
  function envelope(x, sr) {
    var hop = sr / RATE, n = Math.floor(x.length / hop), out = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var a = Math.floor(i * hop), b = Math.floor((i + 1) * hop), e = 0;
      for (var j = a; j < b; j++) e += x[j] * x[j];
      out[i] = Math.sqrt(e / Math.max(1, b - a));
    }
    return out;
  }
  // How fast the loudness rises (log scale, so a quiet camera mic and a
  // loud recorder look alike), zero mean and unit spread.
  function onset(env) {
    var n = env.length, out = new Float32Array(n), prev = 0, sum = 0;
    for (var i = 0; i < n; i++) {
      var l = Math.log(1e-4 + env[i]), d = i ? l - prev : 0;
      prev = l;
      out[i] = d > 0 ? d : 0;
      sum += out[i];
    }
    var mean = n ? sum / n : 0, v = 0;
    for (var k = 0; k < n; k++) { out[k] -= mean; v += out[k] * out[k]; }
    var sd = Math.sqrt(v / Math.max(1, n)) || 1;
    for (var m = 0; m < n; m++) out[m] /= sd;
    return out;
  }

  // In-place radix-2 FFT of re/im (length a power of two); inv = inverse
  // without the 1/n.
  function fft(re, im, inv) {
    var n = re.length, i, j, k;
    for (i = 1, j = 0; i < n; i++) {
      var bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { var tr = re[i]; re[i] = re[j]; re[j] = tr; var ti = im[i]; im[i] = im[j]; im[j] = ti; }
    }
    for (var len = 2; len <= n; len <<= 1) {
      var ang = (inv ? 2 : -2) * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (i = 0; i < n; i += len) {
        var cr = 1, ci = 0, half = len >> 1;
        for (k = 0; k < half; k++) {
          var a = i + k, b = a + half;
          var xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
          var nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
        }
      }
    }
  }

  // c[k] = Σ a[n] b[n + k] for k in −(na−1) … nb−1, through one FFT size.
  function xcorr(a, b) {
    var size = 1;
    while (size < a.length + b.length) size <<= 1;
    var ar = new Float64Array(size), ai = new Float64Array(size), br = new Float64Array(size), bi = new Float64Array(size);
    ar.set(a); br.set(b);
    fft(ar, ai, false); fft(br, bi, false);
    for (var i = 0; i < size; i++) {
      // conj(A) · B
      var r = ar[i] * br[i] + ai[i] * bi[i], im = ar[i] * bi[i] - ai[i] * br[i];
      ar[i] = r; ai[i] = im;
    }
    fft(ar, ai, true);
    var out = new Float64Array(a.length + b.length - 1);
    for (var k = -(a.length - 1); k < b.length; k++) out[k + a.length - 1] = ar[(k + size) % size] / size;
    return { c: out, zero: a.length - 1 };
  }

  // Offset of b against a from their envelopes (RATE Hz).
  function offset(envA, envB) {
    var cap = MAX_SEC * RATE;
    var a = onset(envA.length > cap ? envA.subarray(0, cap) : envA), b = onset(envB.length > cap ? envB.subarray(0, cap) : envB);
    if (a.length < RATE || b.length < RATE) return { off: 0, score: 0, sure: false };
    var r = xcorr(a, b), c = r.c, best = -1, bv = -Infinity;
    // a lag with little overlap is not trusted: each lag needs 2 s in common
    var minOv = 2 * RATE;
    for (var i = 0; i < c.length; i++) {
      var k = i - r.zero, ov = Math.min(a.length, b.length - k) - Math.max(0, -k);
      if (ov < minOv) continue;
      var v = c[i] / Math.sqrt(ov);
      if (v > bv) { bv = v; best = i; }
    }
    if (best < 0) return { off: 0, score: 0, sure: false };
    var second = -Infinity, guard = RATE / 2;
    for (var j = 0; j < c.length; j++) {
      if (Math.abs(j - best) <= guard) continue;
      var kk = j - r.zero, ov2 = Math.min(a.length, b.length - kk) - Math.max(0, -kk);
      if (ov2 < minOv) continue;
      var v2 = c[j] / Math.sqrt(ov2);
      if (v2 > second) second = v2;
    }
    // sub-sample peak (parabola through the three around it)
    var k0 = best - r.zero, frac = 0;
    if (best > 0 && best < c.length - 1) {
      var y0 = c[best - 1], y1 = c[best], y2 = c[best + 1], den = y0 - 2 * y1 + y2;
      if (den < 0) frac = Math.max(-0.5, Math.min(0.5, 0.5 * (y0 - y2) / den));
    }
    var score = second > 0 ? bv / second : (bv > 0 ? 9 : 0);
    return { off: Math.round((k0 + frac) / RATE * 1000) / 1000, score: Math.round(score * 100) / 100, sure: score >= SURE };
  }

  var api = { RATE: RATE, SURE: SURE, MAX_SEC: MAX_SEC, envelope: envelope, onset: onset, fft: fft, xcorr: xcorr, offset: offset };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.MontageMulticam = api;
})(typeof window !== "undefined" ? window : this);
