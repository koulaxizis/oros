// studio/stretch.js — StudioStretch 1.1.0 (STUDIO-DAW D1, Chris 2026-12-05
// «Ναι, μαζί με το D1»): a clip's playrate with its pitch kept (clip.pp)
// and its pitch moved in semitones (clip.st), as REAPER plays them.
// D9: a fast copy (the library's "cheaper" preset) for playing while one
// edits, the full one for Export and measuring; formants kept (clip.fm)
// when the pitch moves, so a voice does not turn into a cartoon.
// Signalsmith Stretch (MIT, © Geraint Luff / Signalsmith Audio Ltd.,
// vendor/signalsmith-stretch, loaded on first use) renders the whole
// source once per (file, rate, semitones) into a new buffer that then
// plays at speed 1; Studio keeps it in memory (never on the disk, never
// synced). The same file is the AudioWorklet module (it registers its
// processor when it runs in the worklet scope).
(function (root) {
  "use strict";
  var LIB = "../vendor/signalsmith-stretch/SignalsmithStretch.js";
  var loading = null;
  function libUrl() { return new URL(LIB, root.location.href).href; }
  function load() {
    if (root.SignalsmithStretch) return Promise.resolve(root.SignalsmithStretch);
    if (loading) return loading;
    loading = new Promise(function (res, rej) {
      var s = root.document.createElement("script");
      s.src = LIB;
      s.onload = function () {
        if (typeof root.SignalsmithStretch !== "function") { rej(new Error("stretch")); return; }
        root.SignalsmithStretch.moduleUrl = libUrl();   // the worklet from this origin, not a blob
        res(root.SignalsmithStretch);
      };
      s.onerror = function () { loading = null; rej(new Error("stretch")); };
      root.document.head.appendChild(s);
    });
    return loading;
  }
  // how many output samples the node runs late, found once per sample rate
  // and preset by stretching a second of noise and finding where it lines
  // up best (D9: a click's peak smears in a phase vocoder and was off by
  // tens of samples); the node's own latency report is for live input.
  var lagBySr = {};
  function lag(sr, fast) {
    var k = sr + (fast ? "f" : "");
    if (lagBySr[k] !== undefined) return Promise.resolve(lagBySr[k]);
    var n = sr, x = new Float32Array(n), seed = 1, max = Math.round(sr * 0.05);
    for (var i = 0; i < n; i++) { seed = seed * 16807 % 2147483647; x[i] = seed / 2147483647 - 0.5; }
    return raw([x, x], sr, 1, 0, n + max, { fast: fast }).then(function (out) {
      var y = out.getChannelData(0), best = -Infinity, at = 0, a = Math.round(n / 4), b = Math.round(n * 3 / 4);
      for (var d = 0; d <= max; d++) {
        var s = 0;
        for (var j = a; j < b; j += 2) s += x[j] * y[j + d];
        if (s > best) { best = s; at = d; }
      }
      lagBySr[k] = at;
      return at;
    });
  }
  function raw(chans, sr, rate, semis, len, o) {
    var OAC = root.OfflineAudioContext || root.webkitOfflineAudioContext;
    var oc = new OAC(2, len, sr);
    o = o || {};
    return load().then(function (SS) { return SS(oc); }).then(function (node) {
      return Promise.resolve(o.fast ? node.configure({ preset: "cheaper" }) : null).then(function () {
        return node.addBuffers(chans.map(function (c) { return c.slice(); }));
      }).then(function () {
        node.schedule({ output: 0, input: 0, rate: rate, semitones: semis, formantCompensation: !!(o.formants && semis), active: true });
        node.connect(oc.destination);
        var p = oc.startRendering();
        return p && typeof p.then === "function" ? p : new Promise(function (r) { oc.oncomplete = function (e) { r(e.renderedBuffer); }; });
      });
    });
  }
  // buf (AudioBuffer) at `rate` with the pitch moved `semis` semitones →
  // Promise<AudioBuffer> of length buf.duration / rate, in time with the source.
  // o: { fast: the quick preview, formants: keep them when the pitch moves }
  function render(buf, rate, semis, o) {
    o = o || {};
    var sr = buf.sampleRate, chans = [];
    for (var c = 0; c < buf.numberOfChannels; c++) chans.push(buf.getChannelData(c));
    if (chans.length === 1) chans.push(chans[0]);
    var want = Math.max(1, Math.round(buf.length / rate));
    return lag(sr, !!o.fast).then(function (d) {
      return raw(chans, sr, rate, semis || 0, want + d, o).then(function (out) {
        var res = new AudioBuffer({ numberOfChannels: 2, length: want, sampleRate: sr });
        for (var ch = 0; ch < 2; ch++) res.copyToChannel(out.getChannelData(ch).subarray(d, d + want), ch);
        return res;
      });
    });
  }
  root.StudioStretch = { VERSION: "1.1.0", load: load, render: render, lag: lag };
})(typeof window !== "undefined" ? window : this);
