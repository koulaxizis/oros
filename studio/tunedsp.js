/* orOS Studio — StudioTuneDsp 1.0.0 (STUDIO-DAW D7): tuning voices and
 * instruments, our own code (MIT, no third-party algorithm code).
 *
 *  - yin(mono, sr, a, b)      the pitch curve of a stretch of sound: YIN
 *                             (de Cheveigné & Kawahara 2002) on a copy
 *                             averaged down to about 11 kHz, 70 Hz-1 kHz
 *  - pitchOf(buf, sr)         one estimate, for the live tuner
 *  - notesOf(track)           the curve cut into notes ("blobs")
 *  - shifts(track, blobs, ed) how far each frame moves, in semitones, from
 *                             the edits: [a, b, cents, drift %, vibrato %]
 *  - psola(chans, sr, track, sh, a, b)
 *                             TD-PSOLA: pitch-synchronous grains of the
 *                             sound laid closer or further apart, so the
 *                             pitch moves and the formants stay (a voice
 *                             keeps its colour); where nothing moves the
 *                             sound comes out sample for sample
 *  - chroma(mono, sr), keyOf(chroma)
 *                             the song's key: pitch-class energy against
 *                             the Krumhansl-Kessler profiles
 *
 * Runs in a page, a worker (tune.worker.js) and Node (the tests).
 */
(function (root) {
  "use strict";

  var FMIN = 70, FMAX = 1000, THR = 0.15, WIN = 256, HOP = 96;
  var NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

  function midiOf(hz) { return 69 + 12 * Math.log(hz / 440) / Math.LN2; }
  function hzOf(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  // { midi (nearest), cents (-50..50), name } of a frequency against A4 = a4 Hz
  function noteOf(hz, a4) {
    if (!(hz > 0)) return null;
    var m = 69 + 12 * Math.log(hz / (a4 || 440)) / Math.LN2, n = Math.round(m);
    return { midi: n, cents: Math.round((m - n) * 1000) / 10, name: NOTE_NAMES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1) };
  }

  // the factor a stretch is averaged down by, so it runs at about 11 kHz
  function decim(sr) { return Math.max(1, Math.round(sr / 11025)); }
  function down(x, a, b, d) {
    var n = Math.floor((b - a) / d), y = new Float32Array(n);
    for (var j = 0; j < n; j++) { var s = 0, o = a + j * d; for (var k = 0; k < d; k++) s += x[o + k]; y[j] = s / d; }
    return y;
  }
  // YIN at one frame of y (from t): → [hz (0 = no pitch), clarity 0..1]
  function yinAt(y, t, fs, w, thr, dd) {
    var tMin = Math.max(2, Math.floor(fs / FMAX)), tMax = Math.min(Math.ceil(fs / FMIN), y.length - t - w);
    if (tMax <= tMin + 2) return [0, 0];
    var e = 0;
    for (var j = 0; j < w; j++) e += y[t + j] * y[t + j];
    if (e / w < 1e-7) return [0, 0];                // quieter than about -70 dBFS
    dd[0] = 1;
    var run = 0, tau = -1;
    for (var k = 1; k <= tMax; k++) {
      var s = 0;
      for (var i = 0; i < w; i++) { var v = y[t + i] - y[t + i + k]; s += v * v; }
      run += s;
      dd[k] = run > 0 ? s * k / run : 1;
    }
    for (k = tMin; k <= tMax; k++) {
      if (dd[k] < thr) { while (k + 1 <= tMax && dd[k + 1] < dd[k]) k++; tau = k; break; }
    }
    if (tau < 0) return [0, 0];
    var a = dd[tau - 1], b = dd[tau], c = tau + 1 <= tMax ? dd[tau + 1] : b, den = a - 2 * b + c;
    var ft = den > 0 ? tau + (a - c) / (2 * den) : tau;
    return [fs / ft, Math.max(0, Math.min(1, 1 - b))];
  }
  // the pitch curve of mono[a..b): { sr, hop (in samples of the source), a,
  // f0: Float32Array (Hz, 0 = no pitch), cl: clarity }
  function yin(mono, sr, a, b, thr) {
    a = Math.max(0, a | 0); b = Math.min(mono.length, b == null ? mono.length : b | 0);
    var d = decim(sr), fs = sr / d, y = down(mono, a, b, d), n = Math.max(0, Math.floor((y.length - WIN) / HOP)), dd = new Float32Array(Math.ceil(fs / FMIN) + 2);
    var f0 = new Float32Array(n), cl = new Float32Array(n);
    for (var i = 0; i < n; i++) { var r = yinAt(y, i * HOP, fs, WIN, thr || THR, dd); f0[i] = r[0]; cl[i] = r[1]; }
    // a frame stands for the middle of its window
    return { sr: sr, hop: HOP * d, a: a + Math.round(WIN * d / 2), f0: f0, cl: cl };
  }
  // one estimate from a buffer (the tuner): Hz or 0
  function pitchOf(buf, sr) {
    var d = decim(sr), fs = sr / d, y = down(buf, 0, buf.length, d), w = Math.min(512, Math.floor(y.length / 2));
    if (w < 64) return 0;
    return yinAt(y, 0, fs, w, 0.2, new Float32Array(Math.ceil(fs / FMIN) + 2))[0];
  }

  function median(a) { var s = a.slice().sort(function (x, y) { return x - y; }); return s.length ? s[s.length >> 1] : 0; }
  // the curve cut into notes: [{ a, b (frames, b not in it), m (median MIDI pitch) }]
  // A note ends where the pitch stops, or where its slow course (the curve
  // averaged over about one vibrato period, so a wide vibrato stays one
  // note) moves 0.5 semitones away for three frames; the cut goes where
  // that course is halfway to the new pitch. A sliver under six frames joins the note it follows, or is no note.
  function notesOf(tr) {
    var n = tr.f0.length, m = new Float64Array(n), out = [], H = Math.max(2, Math.round(0.09 * tr.sr / tr.hop));
    for (var i = 0; i < n; i++) m[i] = tr.f0[i] > 0 ? midiOf(tr.f0[i]) : NaN;
    var md = new Float64Array(n), sl = new Float64Array(n);
    for (i = 0; i < n; i++) {                        // a 5-frame median irons out single-frame errors
      if (isNaN(m[i])) { md[i] = NaN; continue; }
      var w = [];
      for (var k = i - 2; k <= i + 2; k++) if (k >= 0 && k < n && !isNaN(m[k])) w.push(m[k]);
      md[i] = median(w);
    }
    for (i = 0; i < n; i++) {                        // the slow course, within the voiced run
      if (isNaN(md[i])) { sl[i] = NaN; continue; }
      var s = 0, c = 0;
      for (k = i; k >= i - H && k >= 0 && !isNaN(md[k]); k--) { s += md[k]; c++; }
      for (k = i + 1; k <= i + H && k < n && !isNaN(md[k]); k++) { s += md[k]; c++; }
      sl[i] = s / c;
    }
    var cur = null;
    function med(a, b) { var v = []; for (var q = a; q < b; q++) if (!isNaN(m[q])) v.push(m[q]); return median(v); }
    function end(at) {
      if (!cur) return;
      var last = out[out.length - 1];
      if (at - cur.a >= 6) out.push({ a: cur.a, b: at, m: med(cur.a, at) });
      else if (last && last.b === cur.a) { last.b = at; last.m = med(last.a, at); }   // a sliver joins the note before
      cur = null;
    }
    for (i = 0; i < n; i++) {
      if (isNaN(sl[i])) { end(i); continue; }
      if (!cur) { cur = { a: i, sum: sl[i], k: 1 }; continue; }
      var ref = cur.sum / cur.k, far = function (j) { return j < n && !isNaN(sl[j]) && Math.abs(sl[j] - ref) > 0.5; };
      if (far(i) && far(i + 1) && far(i + 2)) {
        // the slow course crosses halfway to the new pitch where the step is
        var lvl = (md[i] + md[i + 1] + md[i + 2]) / 3, mid = (ref + lvl) / 2, cut = i;
        for (k = Math.max(cur.a + 6, i - H); k <= i; k++) if ((sl[k] - mid) * (lvl - ref) >= 0) { cut = k; break; }
        end(cut); cur = { a: cut, sum: lvl * 3, k: 3 };
        continue;
      }
      cur.sum += sl[i]; cur.k++;
    }
    end(n);
    // a short piece at a step (where the window straddles two notes) joins
    // the neighbour nearest in pitch; touching notes under 0.35 apart are one
    var short = Math.round(0.08 * tr.sr / tr.hop);
    for (var again = true; again;) {
      again = false;
      for (i = 0; i < out.length; i++) {
        var x = out[i], p = out[i - 1], q = out[i + 1], touchP = p && p.b === x.a, touchQ = q && q.a === x.b, into = null;
        if (touchP && Math.abs(p.m - x.m) < 0.35) into = p;
        else if (touchQ && Math.abs(q.m - x.m) < 0.35) into = q;
        else if (x.b - x.a < short && (touchP || touchQ)) into = !touchQ || (touchP && Math.abs(p.m - x.m) <= Math.abs(q.m - x.m)) ? p : q;
        if (!into) continue;
        into.a = Math.min(into.a, x.a); into.b = Math.max(into.b, x.b); into.m = med(into.a, into.b);
        out.splice(i, 1); again = true; break;
      }
    }
    return out;
  }
  // seconds of the source ↔ frames of a track
  function frameAt(tr, sec) { return (sec * tr.sr - tr.a) / tr.hop; }
  function secOf(tr, f) { return (tr.a + f * tr.hop) / tr.sr; }
  // the edit of a note: the stored one that overlaps it most (edits are
  // [a, b (source seconds), cents, drift 0..100, vibrato 0..200])
  function editOf(tr, bl, eds) {
    var a = secOf(tr, bl.a), b = secOf(tr, bl.b), best = null, ov = 0;
    (eds || []).forEach(function (e) { var o = Math.min(b, e[1]) - Math.max(a, e[0]); if (o > ov) { ov = o; best = e; } });
    return best && ov > 0.5 * Math.min(b - a, e1(best)) ? best : null;
  }
  function e1(e) { return e[1] - e[0]; }
  function isPlain(e) { return !e || (!e[2] && !e[3] && (e[4] == null || e[4] === 100)); }
  // how far every frame moves (semitones): the note's own pitch plus cents,
  // its slow drift pulled toward that pitch by drift %, the fast wobble
  // (vibrato) scaled by vibrato %; eased in and out over 20 ms at a note's ends
  function shifts(tr, blobs, eds) {
    var n = tr.f0.length, sh = new Float32Array(n), half = Math.max(1, Math.round(0.075 * tr.sr / tr.hop)), ease = Math.max(1, Math.round(0.02 * tr.sr / tr.hop));
    blobs.forEach(function (bl) {
      var e = editOf(tr, bl, eds);
      if (isPlain(e)) return;
      var c = (e[2] || 0) / 100, dr = (e[3] || 0) / 100, vb = (e[4] == null ? 100 : e[4]) / 100, m = [];
      for (var i = bl.a; i < bl.b; i++) m.push(tr.f0[i] > 0 ? midiOf(tr.f0[i]) : NaN);
      for (i = bl.a; i < bl.b; i++) {
        var x = m[i - bl.a];
        if (isNaN(x)) continue;
        var s = 0, k = 0;
        for (var j = Math.max(bl.a, i - half); j < Math.min(bl.b, i + half + 1); j++) if (!isNaN(m[j - bl.a])) { s += m[j - bl.a]; k++; }
        var slow = s / k, want = bl.m + c + (slow - bl.m) * (1 - dr) + (x - slow) * vb;
        var g = Math.min(1, (i - bl.a + 1) / ease, (bl.b - i) / ease);
        sh[i] = (want - x) * g;
      }
    });
    return sh;
  }

  // TD-PSOLA over [a, b) of every channel (the rest is copied):
  // → new Float32Arrays. tr: the pitch curve of the same sound, sh its shifts.
  function psola(chans, sr, tr, sh, a, b) {
    var len = chans[0].length, out = chans.map(function (c) { return new Float32Array(c); });
    a = Math.max(0, a | 0); b = Math.min(len, b | 0);
    if (b - a < 16) return out;
    var mono = chans.length > 1 ? chans[0].map(function (v, i) { return 0.5 * (v + chans[1][i]); }) : chans[0];
    function fAt(t) { var f = Math.round(frameAt(tr, t / sr)); return f >= 0 && f < tr.f0.length ? f : -1; }
    // analysis marks: one per period on the loudest sample near where the period predicts
    var marks = [a], t = a, uv = Math.round(sr * 0.005);
    while (t < b) {
      var f = fAt(t), T = f >= 0 && tr.f0[f] > 0 ? sr / tr.f0[f] : uv, next = t + T;
      if (f >= 0 && tr.f0[f] > 0) {
        var lo = Math.round(next - T / 4), hi = Math.round(next + T / 4), best = Math.round(next), bv = -Infinity;
        for (var i = Math.max(lo, t + 1); i <= Math.min(hi, len - 1); i++) { var v = mono[i]; if (v > bv) { bv = v; best = i; } }
        next = best;
      }
      next = Math.max(t + 1, Math.round(next));
      if (next >= b) break;
      marks.push(next); t = next;
    }
    marks.push(b);
    var acc = chans.map(function () { return new Float64Array(b - a); }), ws = new Float64Array(b - a);
    function grain(k, at) {
      var p = marks[k], L = Math.max(p - marks[Math.max(0, k - 1)], marks[Math.min(marks.length - 1, k + 1)] - p, 1);
      for (var n = -L + 1; n < L; n++) {
        var o = at + n, s = p + n;
        if (o < a || o >= b || s < 0 || s >= len) continue;
        var w = 0.5 + 0.5 * Math.cos(Math.PI * n / L);
        ws[o - a] += w;
        for (var c = 0; c < chans.length; c++) acc[c][o - a] += w * chans[c][s];
      }
    }
    // synthesis marks: as far apart as the analysis marks there, divided by the pitch factor
    var ts = a, k = 0;
    while (ts < b) {
      while (k + 1 < marks.length && Math.abs(marks[k + 1] - ts) <= Math.abs(marks[k] - ts)) k++;
      grain(k, Math.round(ts));
      var fr = fAt(ts), beta = fr >= 0 ? Math.pow(2, sh[fr] / 12) : 1, gap = (marks[Math.min(marks.length - 1, k + 1)] - marks[k]) || uv;
      ts += Math.max(1, gap / beta);
    }
    for (var o = a; o < b; o++) {
      var wv = ws[o - a], dv = Math.max(wv, 0.25);   // thin cover (the region's ends, a deep drop) leans on the sound itself
      for (var c = 0; c < chans.length; c++) out[c][o] = (acc[c][o - a] + (dv - wv) * chans[c][o]) / dv;
    }
    return out;
  }

  // ---------- The song's key ----------
  function fft(re, im) {                             // in place, length a power of two
    var n = re.length, i, j = 0, k, l;
    for (i = 1; i < n; i++) { k = n >> 1; while (j & k) { j ^= k; k >>= 1; } j |= k; if (i < j) { var tr = re[i]; re[i] = re[j]; re[j] = tr; var ti = im[i]; im[i] = im[j]; im[j] = ti; } }
    for (l = 2; l <= n; l <<= 1) {
      var h = l >> 1, ang = -2 * Math.PI / l, wr = Math.cos(ang), wi = Math.sin(ang);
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
  // pitch-class energy (12 numbers, C first) of a sound, 55 Hz-2 kHz
  function chroma(mono, sr) {
    var N = 8192, out = new Float64Array(12), re = new Float64Array(N), im = new Float64Array(N), hann = new Float64Array(N), pc = new Int8Array(N / 2);
    for (var i = 0; i < N; i++) hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
    for (i = 1; i < N / 2; i++) { var hz = i * sr / N; pc[i] = hz >= 55 && hz <= 2000 ? ((Math.round(midiOf(hz)) % 12) + 12) % 12 : -1; }
    for (var s = 0; s + N <= mono.length; s += N) {
      for (i = 0; i < N; i++) { re[i] = mono[s + i] * hann[i]; im[i] = 0; }
      fft(re, im);
      for (i = 1; i < N / 2; i++) if (pc[i] >= 0) out[pc[i]] += Math.sqrt(re[i] * re[i] + im[i] * im[i]);
    }
    return Array.prototype.slice.call(out);
  }
  var KK_MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  var KK_MIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  function corr(x, p, k) {
    var mx = 0, mp = 0, i;
    for (i = 0; i < 12; i++) { mx += x[i]; mp += p[i]; }
    mx /= 12; mp /= 12;
    var sxy = 0, sxx = 0, syy = 0;
    for (i = 0; i < 12; i++) { var a = x[(i + k) % 12] - mx, b = p[i] - mp; sxy += a * b; sxx += a * a; syy += b * b; }
    return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
  }
  // → { k (0 = C), s: "major" | "minor", r (how well it fits, -1..1) } or null
  function keyOf(ch) {
    if (!ch || ch.every(function (v) { return !v; })) return null;
    var best = null;
    for (var k = 0; k < 12; k++) {
      var a = corr(ch, KK_MAJ, k), b = corr(ch, KK_MIN, k);
      if (!best || a > best.r) best = { k: k, s: "major", r: a };
      if (b > best.r) best = { k: k, s: "minor", r: b };
    }
    best.r = Math.round(best.r * 1000) / 1000;
    return best;
  }
  // Studio's scales → NULL Pitch Correction's Scale slider (0 = Chromatic)
  var PC_SCALE = { major: 1, minor: 2, harm: 3, penta: 4, mpenta: 5, blues: 6, dorian: 7, mixo: 8 };
  function pcScale(s) { return PC_SCALE[s] || 0; }

  var api = { VERSION: "1.0.0", WIN: WIN, HOP: HOP, midiOf: midiOf, hzOf: hzOf, noteOf: noteOf, yin: yin, pitchOf: pitchOf,
              notesOf: notesOf, frameAt: frameAt, secOf: secOf, editOf: editOf, shifts: shifts, psola: psola,
              fft: fft, chroma: chroma, keyOf: keyOf, pcScale: pcScale, NOTE_NAMES: NOTE_NAMES };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.StudioTuneDsp = api;
})(typeof window !== "undefined" ? window : typeof self !== "undefined" ? self : this);
