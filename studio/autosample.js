// ============================================================
// orOS Studio — autosample.js (v1.0.0, STUDIO-DAW E8)
// Makes a sample instrument from an instrument plugin of this computer:
// orOS Bridge plays the plugin (with the sound the person set in its
// window) note by note at a few velocities, and each note becomes a WAV
// of an .sfz instrument in Studio's instruments folder (StudioSounds.save),
// which then plays in the browser with no bridge and no delay. Nothing
// leaves the person's own orOS disk: the samples are theirs to use under
// the plugin's licence, never shared by orOS.
//   plan({ lo, hi, step, layers }) → [{ key, lokey, hikey, vel, lovel, hivel }]
//   layers(n) → [[lovel, hivel, vel]] (n 1..4)
//   tailEnd(chans, sr, floorDb) → frames worth keeping (the release
//     included, the silence after it cut, at least 20 ms)
//   peakDb(chans) → dBFS of the loudest sample
//   sfz(name, list) → .sfz text for [{ file, key, lokey, hikey, lovel, hivel }]
//   run(BR, o, onStep) → Promise<{ notes: [{ item, chans }], silent }>:
//     o { plugin, state (base64 or ""), sr, hold (s), tail (s), items
//     (from plan), cancelled() }; onStep(done, total)
//   estimate(items, hold, tail, sr) → { notes, seconds, mb } (24-bit stereo)
// Pure apart from run(); runs in Node for the tests.
// ============================================================
(function (root) {
  "use strict";

  var MAX_NOTES = 128 * 4;
  var LAYERS = {
    1: [[1, 127, 100]],
    2: [[1, 80, 64], [81, 127, 112]],
    3: [[1, 56, 40], [57, 100, 80], [101, 127, 120]],
    4: [[1, 40, 32], [41, 72, 56], [73, 104, 88], [105, 127, 124]]
  };
  function layers(n) { return LAYERS[Math.max(1, Math.min(4, Math.round(n || 3)))]; }
  function clampKey(k) { return Math.max(0, Math.min(127, Math.round(k))); }

  // the notes to play: every `step` semitones from lo to hi (hi always),
  // each covering the keys around it; the first reaches down to 0 and
  // the last up to 127, so every key of the keyboard sounds
  function plan(o) {
    var lo = clampKey(Math.min(o.lo, o.hi)), hi = clampKey(Math.max(o.lo, o.hi)), step = Math.max(1, Math.min(12, Math.round(o.step || 3)));
    var keys = [];
    for (var k = lo; k <= hi; k += step) keys.push(k);
    if (keys[keys.length - 1] !== hi) keys.push(hi);
    var out = [], ls = layers(o.layers);
    keys.forEach(function (key, i) {
      var a = i ? Math.floor((keys[i - 1] + key) / 2) + 1 : 0, b = i < keys.length - 1 ? Math.floor((key + keys[i + 1]) / 2) : 127;
      ls.forEach(function (l) { out.push({ key: key, lokey: a, hikey: b, vel: l[2], lovel: l[0], hivel: l[1] }); });
    });
    return out.slice(0, MAX_NOTES);
  }

  function peakDb(chans) {
    var m = 0;
    chans.forEach(function (c) { for (var i = 0; i < c.length; i++) { var v = Math.abs(c[i]); if (v > m) m = v; } });
    return m > 0 ? 20 * Math.log10(m) : -Infinity;
  }
  // the last frame louder than floorDb below the peak (or -90 dBFS), plus 20 ms
  function tailEnd(chans, sr, floorDb) {
    var n = chans.length ? chans[0].length : 0, pk = peakDb(chans);
    if (!n || pk === -Infinity) return Math.min(n, Math.round(sr * 0.02));
    var th = Math.pow(10, Math.max(-90, pk + (floorDb == null ? -60 : floorDb)) / 20), last = 0;
    chans.forEach(function (c) { for (var i = c.length - 1; i > last; i--) if (Math.abs(c[i]) > th) { last = i; break; } });
    return Math.min(n, Math.max(Math.round(sr * 0.02), last + Math.round(sr * 0.02)));
  }
  // a short fade at the cut, so the sample never ends in a click
  function cut(chans, len, sr) {
    var f = Math.min(len, Math.round(sr * 0.01));
    return chans.map(function (c) {
      var d = c.slice(0, len);
      for (var i = 0; i < f; i++) d[len - 1 - i] *= i / f;
      return d;
    });
  }

  function sfz(name, list) {
    var lines = ["// " + String(name).replace(/[\r\n]+/g, " ") + " (sampled in orOS Studio from a plugin of this computer; for the owner's own use)"];
    list.forEach(function (r) {
      lines.push("<region> sample=" + r.file + " lokey=" + r.lokey + " hikey=" + r.hikey + " pitch_keycenter=" + r.key +
        " lovel=" + r.lovel + " hivel=" + r.hivel + " ampeg_release=0.3");
    });
    return lines.join("\n") + "\n";
  }

  function estimate(items, hold, tail, sr) {
    var sec = items.length * (hold + tail);
    return { notes: items.length, seconds: sec, mb: Math.round(sec * (sr || 48000) * 2 * 3 / 1e5) / 10 };
  }

  // the plugin, note by note: one open handle, reset before each note
  function run(BR, o, onStep) {
    var sr = o.sr || 48000, hold = Math.round(o.hold * sr), len = hold + Math.round(o.tail * sr), BLOCK = 4096;
    var items = o.items || [], notes = [], h = 0, lat = 0, loudest = -Infinity;
    var cancelled = o.cancelled || function () { return false; };
    return Promise.resolve(BR.open(o.plugin, sr, BLOCK)).then(function (j) {
      h = j.h; lat = j.latency | 0;
      return o.state ? BR.setState(h, o.state) : null;
    }).then(function () {
      return items.reduce(function (p, it, i) {
        return p.then(function () {
          if (cancelled()) throw new Error("cancelled");
          return Promise.resolve(BR.reset(h)).then(function () {
            return BR.renderAll(h, [], [[0, 0x90, it.key, it.vel], [hold, 0x80, it.key, 0]], len, lat, BLOCK);
          }).then(function (outs) {
            var chans = outs.length ? [outs[0], outs[1] || outs[0]] : [new Float32Array(len), new Float32Array(len)];
            var pk = peakDb(chans);
            if (pk > loudest) loudest = pk;
            notes.push({ item: it, chans: cut(chans, tailEnd(chans, sr, -60), sr) });
            if (onStep) onStep(i + 1, items.length);
          });
        });
      }, Promise.resolve());
    }).then(function () {
      BR.close(h);
      return { notes: notes, silent: !(loudest > -80) };
    }, function (e) { if (h) BR.close(h); throw e; });
  }

  var api = { VERSION: "1.0.0", plan: plan, layers: layers, peakDb: peakDb, tailEnd: tailEnd, sfz: sfz, estimate: estimate, run: run, MAX_NOTES: MAX_NOTES };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StudioAutosample = api;
})(typeof window !== "undefined" ? window : this);
