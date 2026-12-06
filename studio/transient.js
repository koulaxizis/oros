// ============================================================
// orOS Studio — transients (v1.0.0, STUDIO-DAW E5)
// Finds where hits start in a sound (drums, plucks, any attack): the
// rise of its high-frequency energy, frame by frame. Pure and small:
// studio.js loads it on demand (lazyScript) for Transients… (split at
// transients, quantize the hits to the grid, hits to MIDI drums).
//   onsets(x, sr, { sens 1..5, gap ms }) -> [{ i: sample, v: 0..1 }]
//     x: one channel (Float32Array); sens 3 = the middle; gap: two hits
//     closer than this are one (default 60 ms). i is a little before the
//     attack (PRE_MS), so a cut there never clips it; v is the hit's peak.
//   mono(chans) -> one channel, the average of all.
// No dependencies; runs in a page or in Node (tests).
// ============================================================
(function (root) {
  "use strict";
  var PRE_MS = 1, HOP_MS = 2.5;
  // per sensitivity: [the rise (dB over two hops) that counts, how far under the loudest part a hit may be (dB)]
  var SENS = { 1: [12, 24], 2: [9, 30], 3: [6.5, 36], 4: [4.5, 44], 5: [3, 54] };

  function mono(chans) {
    if (chans.length === 1) return chans[0];
    var n = chans[0].length, out = new Float32Array(n), k = 1 / chans.length;
    chans.forEach(function (c) { for (var i = 0; i < n && i < c.length; i++) out[i] += c[i] * k; });
    return out;
  }

  function onsets(x, sr, opts) {
    opts = opts || {};
    var s = SENS[opts.sens] || SENS[3], gap = Math.max(5, opts.gap > 0 ? opts.gap : 60) / 1000;
    var hop = Math.max(16, Math.round(sr * HOP_MS / 1000)), win = hop * 4, n = x.length;
    var frames = Math.floor(Math.max(0, n - win) / hop) + 1;
    if (n < win || frames < 3) return [];
    // high-frequency energy (first difference) per frame, in dB
    var env = new Float64Array(frames), top = -200, f, j;
    for (f = 0; f < frames; f++) {
      var a = f * hop, e = 0;
      for (j = Math.max(1, a); j < a + win; j++) { var d = x[j] - x[j - 1]; e += d * d; }
      env[f] = 10 * Math.log(e / win + 1e-12) / Math.LN10;
      if (env[f] > top) top = env[f];
    }
    var floor = top - s[1], rise = new Float64Array(frames);
    for (f = 2; f < frames; f++) rise[f] = Math.max(0, env[f] - Math.min(env[f - 1], env[f - 2]));
    var out = [], last = -1e9, pre = Math.round(sr * PRE_MS / 1000);
    for (f = 2; f < frames; f++) {
      if (rise[f] < s[0] || env[f] < floor) continue;
      if (rise[f] < rise[f - 1] || (f + 1 < frames && rise[f] < rise[f + 1])) continue;     // the steepest frame of the rise
      // the attack: the first sample over a quarter of the peak that follows
      var a0 = Math.max(0, (f - 2) * hop), a1 = Math.min(n, f * hop + win * 2), pk = 0;
      for (j = f * hop; j < a1; j++) pk = Math.max(pk, Math.abs(x[j]));
      var at = f * hop;
      for (j = a0; j < a1; j++) if (Math.abs(x[j]) >= pk * 0.25) { at = j; break; }
      at = Math.max(0, at - pre);
      if ((at - last) / sr < gap) continue;
      var v = 0, e2 = Math.min(n, at + Math.round(sr * 0.03));
      for (j = at; j < e2; j++) v = Math.max(v, Math.abs(x[j]));
      out.push({ i: at, v: Math.min(1, v) });
      last = at;
    }
    return out;
  }

  var api = { onsets: onsets, mono: mono, SENS: SENS, PRE_MS: PRE_MS };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StudioTransient = api;
})(typeof window !== "undefined" ? window : this);
