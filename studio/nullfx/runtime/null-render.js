// Offline render of a chain of translated NULL JSFX effects, without an AudioWorklet (NULL JSFX,
// MIT License). The same block loop as runtime/null-worklet.js (128 frames, transport, MIDI and
// transport changes at their sample), as a plain function: for pages that cannot play an
// AudioWorklet live (orOS Studio Pocket on Android phones) and print the effects and instruments
// into buffers instead, in a Web Worker (runtime/null-render-worker.js) or in Node.
// Load eel-rt.js, null-fx.js and the effect files first. Plain ES5; registers globalThis.NULLRender.
//
//   var out = NULLRender.render({
//     srate: 48000, length: 96000,                      // frames to return
//     input: [left, right],                             // Float32Array or Float64Array, or none
//     chain: [{ uid: "a", id: "tilt", sliders: { 1: 40 } }, { uid: "b", id: "reverb" }],
//     time: { tempo: 120, playing: true, position: 0 },
//     midi: [[0, 0x90, 36, 100], [0.25, 0x80, 36, 0]],   // seconds from the start of the render
//     loop: true,                                       // the second pass of a loop: seamless
//     compensate: true                                  // the chain's latency taken out
//   });
//   // out.outputs: [Float32Array, Float32Array]; out.pdc; out.states: { uid: getState() }
(function (g) {
  "use strict";
  var BLOCK = 128;

  function host() {
    var H = g.NULLFXHost || (typeof require === "function" ? require("./null-fx.js") : null);
    var R = g.NULLRT || (typeof require === "function" ? require("./eel-rt.js") : null);
    if (!H || !R) throw new Error("NULLRender needs eel-rt.js and null-fx.js");
    return { H: H, R: R };
  }

  // beat_position as REAPER gives it (as in null-worklet.js): the time signature's beats
  function beatOf(T) {
    var q = T.position * T.tempo / 60;
    return T.denom !== 4 ? q * T.denom / 4 : q;
  }
  function setTime(T, t) {
    if (t.tempo > 0) T.tempo = +t.tempo;
    if (t.num > 0) T.num = +t.num;
    if (t.denom > 0) T.denom = +t.denom;
    if (t.position != null) T.position = +t.position;
    T.beat = beatOf(T);
    if (t.playing != null) T.playing = !!t.playing;
  }

  // job: see the top of the file. chain items: { uid, id, sliders, state, bypass, files }
  // (files as Effect takes them: { sliderN or N: { channels, srate, data } }). time.position is
  // in seconds; times: [{ at, playing, position, tempo, num, denom }] and midi times are seconds
  // from the start of the render. loop: the job is played twice, the transport jumping back to
  // time.position at the end of the first pass like a REAPER loop, and the second pass is
  // returned, so tails at the end of the loop sound at its start. compensate: renders the chain's
  // latency (pdc) longer and drops it from the start.
  function render(job) {
    var X = host(), FXS = g.NULLFX || {};
    var sr = +job.srate || 48000, len = Math.max(0, Math.floor(job.length || 0));
    var passes = job.loop ? 2 : 1, a = [new Float32Array(BLOCK), new Float32Array(BLOCK)]; // single precision between effects, as in the worklet
    var zero = new Float32Array(BLOCK), errors = [];
    var T = { tempo: 120, playing: false, position: 0, beat: 0, num: 4, denom: 4 };
    if (job.time) setTime(T, job.time);
    var start = { position: T.position, playing: T.playing, tempo: T.tempo, num: T.num, denom: T.denom };

    var slots = [];
    (job.chain || []).forEach(function (it) {
      var FX = FXS[it.id];
      if (!FX) { errors.push({ uid: it.uid, id: it.id, message: "missing" }); return; }
      try {
        var fx = new X.H.Effect(FX, X.R, { srate: sr, blockSize: BLOCK, sliders: it.sliders || {}, playing: T.playing, files: it.files || null });
        if (it.state) fx.setState(it.state);
        var ins = [a[0], a[1]];
        for (var k = 2; k < FX.inPins.length; k++) ins.push(zero);
        slots.push({ uid: it.uid, id: it.id, FX: FX, fx: fx, bypass: !!it.bypass, ins: ins });
      } catch (e) {
        errors.push({ uid: it.uid, id: it.id, message: String(e && e.message || e) });
      }
    });
    function pdcNow() {
      var t = 0;
      for (var i = 0; i < slots.length; i++) if (!slots[i].bypass) t += slots[i].fx.pdc();
      return t;
    }
    // @slider before the first block, after the transport, as the first process() would run it,
    // so a latency that @slider sets is known before the render starts
    slots.forEach(function (s) {
      s.fx.setTime(T);
      if (s.fx.mustInit) s.fx.init();
      s.fx.inst.setHost("samplesblock", BLOCK);
      s.fx.inst.setHost("num_ch", 2);
      s.fx.inst.slider();
      s.fx.mustSlider = false;
    });
    var pdc = job.compensate ? pdcNow() : 0;

    // the events of every pass, on one clock
    var sched = new X.H.Sched(), passLen = len / sr;
    for (var p = 0; p < passes; p++) {
      var off = p * passLen;
      if (job.midi) sched.addMidi(job.midi.filter(function (e) { return e && e[0] < passLen; }).map(function (e) { return [e[0] + off, e[1], e[2], e[3]]; }));
      (job.times || []).forEach(function (t) {
        if (!(t.at < passLen)) return;
        var c = {}; for (var k in t) c[k] = t[k]; c.at = t.at + off; sched.addTime(c);
      });
      if (p > 0) sched.addTime({ at: off, position: start.position, playing: start.playing, tempo: start.tempo, num: start.num, denom: start.denom });
    }

    var inL = job.input && job.input[0], inR = job.input && (job.input[1] || job.input[0]);
    var total = passes * len + pdc, keepFrom = (passes - 1) * len + pdc;
    var outL = new Float32Array(len), outR = new Float32Array(len);
    var timeDirty = true;
    for (var pos = 0; pos < total; pos += BLOCK) {
      var n = Math.min(BLOCK, total - pos), i;
      for (i = 0; i < n; i++) {
        var f = (pos + i) % (len || 1), inPass = pos + i < passes * len;
        a[0][i] = inL && inPass && f < inL.length ? inL[f] : 0;
        a[1][i] = inR && inPass && f < inR.length ? inR[f] : 0;
      }
      for (; i < BLOCK; i++) { a[0][i] = 0; a[1][i] = 0; }
      var due = sched.block(pos / sr, n, sr);
      if (due.time) { setTime(T, due.time); timeDirty = true; }
      for (var k = 0; k < slots.length; k++) {
        var s = slots[k];
        if (s.bypass) continue;
        if (timeDirty || T.playing) s.fx.setTime(T);
        try {
          s.fx.process(s.ins, a, n, 2, s.FX.usesMidi ? due.midi : null);
        } catch (e) {
          s.bypass = true;
          errors.push({ uid: s.uid, id: s.id, message: String(e && e.message || e) });
        }
      }
      timeDirty = false;
      if (T.playing) { T.position += n / sr; T.beat = beatOf(T); }
      for (i = 0; i < n; i++) {
        var o = pos + i - keepFrom;
        if (o >= 0 && o < len) { outL[o] = a[0][i]; outR[o] = a[1][i]; }
      }
    }
    var states = {};
    slots.forEach(function (s) { var st = s.fx.getState(); if (st) states[s.uid] = st; });
    return { outputs: [outL, outR], pdc: pdcNow(), states: states, errors: errors };
  }

  // Page side of runtime/null-render-worker.js: renders in a Web Worker, off the main thread.
  //   var w = new NULLRender.Worker("path/to/web/");
  //   w.load(["tilt", "reverb"]).then(function () { return w.render(job); }).then(function (out) { ... });
  // out as render() returns it; the input buffers of the job are copied, not moved.
  function RenderWorker(base, workerUrl) {
    var self = this;
    this.base = base;
    this.w = new g.Worker(workerUrl || base + "runtime/null-render-worker.js");
    this.req = 0;
    this.waiting = {};
    this.w.onmessage = function (e) {
      var m = e.data || {}, cb = self.waiting[m.req];
      if (!cb) return;
      delete self.waiting[m.req];
      if (m.type === "error") cb[1](new Error(m.message)); else cb[0](m.result);
    };
  }
  RenderWorker.prototype.ask = function (m) {
    var self = this, req = ++this.req;
    m.req = req;
    return new Promise(function (res, rej) { self.waiting[req] = [res, rej]; self.w.postMessage(m); });
  };
  // ids: the effects the jobs will use (fx/<id>.js), loaded once
  RenderWorker.prototype.load = function (ids) { return this.ask({ type: "load", base: this.base, ids: ids || [] }); };
  RenderWorker.prototype.render = function (job) { return this.ask({ type: "render", job: job }); };
  RenderWorker.prototype.terminate = function () { this.w.terminate(); };

  var API = { render: render, Worker: RenderWorker, BLOCK: BLOCK };
  g.NULLRender = API;
  if (typeof module !== "undefined" && module.exports) module.exports = API;
})(typeof globalThis !== "undefined" ? globalThis : this);
