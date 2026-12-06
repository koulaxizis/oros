// studio/spectral.js — StudioSpectral 1.0.0 (STUDIO-DAW R8, the REAPER
// gap list Chris approved on 2026-12-06): spectral editing of an audio
// clip, as REAPER's spectral edits. An edit is a rectangle in the source
// file's time and frequency { a, b seconds, lo, hi Hz, g dB } that turns
// that part of the sound up or down (g -60 = gone), with soft edges
// (10 ms in time, a third of an octave in frequency) so no click and no
// ringing edge is heard. apply() runs a short-time Fourier transform
// (Hann 2048, hop 512, overlap-add) only over the frames the edits touch,
// so the rest of the file stays sample for sample. Pure: no DOM; Studio
// keeps the result in memory (never on the disk, never synced).
(function (root) {
  "use strict";
  var N = 2048, HOP = 512, EDGE_T = 0.01, EDGE_F = Math.pow(2, 1 / 6);    // half of a third of an octave each way
  var WIN = (function () { var w = new Float32Array(N); for (var i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N); return w; })();
  // Hann² at hop N/4 sums to 1.5: the overlap-add divides by it
  var NORM = 1.5;

  function fft(re, im, inv) {                         // in place, radix 2; inv: the inverse (not scaled)
    var n = re.length, i, j = 0, k, l;
    for (i = 1; i < n; i++) { k = n >> 1; while (j & k) { j ^= k; k >>= 1; } j |= k; if (i < j) { var tr = re[i]; re[i] = re[j]; re[j] = tr; var ti = im[i]; im[i] = im[j]; im[j] = ti; } }
    for (l = 2; l <= n; l <<= 1) {
      var h = l >> 1, ang = (inv ? 2 : -2) * Math.PI / l, wr = Math.cos(ang), wi = Math.sin(ang);
      for (i = 0; i < n; i += l) {
        var cr = 1, ci = 0;
        for (k = 0; k < h; k++) {
          var ar = re[i + k + h] * cr - im[i + k + h] * ci, ai = re[i + k + h] * ci + im[i + k + h] * cr;
          re[i + k + h] = re[i + k] - ar; im[i + k + h] = im[i + k] - ai; re[i + k] += ar; im[i + k] += ai;
          var nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
        }
      }
    }
  }
  function smooth(x) { return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x); }
  // how much of an edit applies at time t (s) and frequency f (Hz): 0..1
  function weight(e, t, f) {
    var wt = smooth((t - (e.a - EDGE_T)) / EDGE_T) * smooth(((e.b + EDGE_T) - t) / EDGE_T);
    if (!wt) return 0;
    var lo = Math.max(1, e.lo), hi = Math.max(lo, e.hi), ff = Math.max(1, f);
    var wf = smooth(Math.log(ff / (lo / EDGE_F)) / Math.log(EDGE_F)) * smooth(Math.log((hi * EDGE_F) / ff) / Math.log(EDGE_F));
    return wt * wf;
  }
  // the gain (linear) at time t and frequency f: the edits multiply
  function gainAt(edits, t, f) {
    var g = 1;
    for (var i = 0; i < edits.length; i++) {
      var w = weight(edits[i], t, f);
      if (w) g *= Math.pow(10, edits[i].g * w / 20);
    }
    return g;
  }
  // chans: [Float32Array] of one file at sr → new arrays with the edits applied
  function apply(chans, sr, edits) {
    var out = chans.map(function (c) { return new Float32Array(c); });
    edits = (edits || []).filter(function (e) { return e && e.b > e.a && e.hi > e.lo && e.g; });
    if (!edits.length) return out;
    var len = chans[0].length, pad = EDGE_T + N / sr;
    var a = Math.min.apply(null, edits.map(function (e) { return e.a; })) - pad, b = Math.max.apply(null, edits.map(function (e) { return e.b; })) + pad;
    var f0 = Math.max(0, Math.floor(a * sr / HOP) - 4), f1 = Math.min(Math.ceil(len / HOP), Math.ceil(b * sr / HOP) + 4);
    var s0 = f0 * HOP, s1 = Math.min(len, f1 * HOP + N);     // samples [s0, s1) are written again from frames f0..f1
    var re = new Float32Array(N), im = new Float32Array(N), gains = new Float32Array(N / 2 + 1), half = N / 2;
    chans.forEach(function (x, ch) {
      var acc = new Float32Array(s1 - s0 + N), y = out[ch];
      for (var fr = f0 - 3; fr <= f1; fr++) {
        var st = fr * HOP;
        for (var i = 0; i < N; i++) { var k = st + i; re[i] = k >= 0 && k < len ? x[k] * WIN[i] : 0; im[i] = 0; }
        fft(re, im, false);
        var tc = (st + half) / sr;
        for (var bin = 0; bin <= half; bin++) gains[bin] = gainAt(edits, tc, bin * sr / N);
        for (bin = 0; bin <= half; bin++) {
          var gg = gains[bin];
          re[bin] *= gg; im[bin] *= gg;
          if (bin && bin < half) { re[N - bin] *= gg; im[N - bin] *= gg; }
        }
        fft(re, im, true);
        for (i = 0; i < N; i++) { var o = st + i - s0; if (o >= 0 && o < acc.length) acc[o] += re[i] / N * WIN[i] / NORM; }
      }
      // inside [s0 + N, s1 - N) every sample has its full set of frames; at the ends crossfade into the untouched file
      var x0 = s0 + N, x1 = s1 - N, fade = HOP;
      for (var k2 = Math.max(0, s0); k2 < s1; k2++) {
        var w = 1;
        if (k2 < x0 + fade) w = smooth((k2 - x0) / fade);
        if (k2 > x1 - fade) w = Math.min(w, smooth((x1 - k2) / fade));
        if (s0 === 0 && k2 < x0) w = 1;                 // the file's start: the frames before it cover it
        y[k2] = w * acc[k2 - s0] + (1 - w) * x[k2];
      }
    });
    return out;
  }
  // magnitudes for a picture: cols columns over [a, b) s, rows bins on a
  // log scale from 30 Hz to sr/2 → { cols, rows, db: Float32Array rows*cols (row 0 = top = high) }
  function picture(x, sr, a, b, cols, rows) {
    var n = 1024, re = new Float32Array(n), im = new Float32Array(n), db = new Float32Array(rows * cols), w = new Float32Array(n);
    for (var i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n);
    var fLo = 30, fHi = sr / 2, lr = Math.log(fHi / fLo);
    for (var c = 0; c < cols; c++) {
      var mid = Math.round((a + (b - a) * (c + 0.5) / cols) * sr), st = mid - n / 2;
      for (i = 0; i < n; i++) { var k = st + i; re[i] = k >= 0 && k < x.length ? x[k] * w[i] : 0; im[i] = 0; }
      fft(re, im, false);
      for (var r = 0; r < rows; r++) {
        var f = fLo * Math.exp(lr * (1 - (r + 0.5) / rows)), bin = Math.min(n / 2, Math.max(1, Math.round(f * n / sr)));
        var m = Math.sqrt(re[bin] * re[bin] + im[bin] * im[bin]) / (n / 4);
        db[r * cols + c] = 20 * Math.log(Math.max(m, 1e-9)) / Math.LN10;
      }
    }
    return { cols: cols, rows: rows, db: db, fLo: fLo, fHi: fHi };
  }
  // a row of the picture ↔ its frequency
  function rowFreq(p, r) { return p.fLo * Math.exp(Math.log(p.fHi / p.fLo) * (1 - r / p.rows)); }
  function freqRow(p, f) { return p.rows * (1 - Math.log(Math.max(p.fLo, Math.min(p.fHi, f)) / p.fLo) / Math.log(p.fHi / p.fLo)); }

  var api = { VERSION: "1.0.0", apply: apply, gainAt: gainAt, weight: weight, picture: picture, rowFreq: rowFreq, freqRow: freqRow, fft: fft, N: N, HOP: HOP };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StudioSpectral = api;
})(typeof window !== "undefined" ? window : this);
