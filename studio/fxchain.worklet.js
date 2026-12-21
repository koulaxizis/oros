// ============================================================
// orOS Studio — effect chain processor "studio-fx-chain" (v1.7.0)
// Studio's own AudioWorklet processor for a chain of NULL JSFX effects.
// It speaks the same messages as NULL JSFX's "null-fx-chain"
// (nullfx/runtime/null-worklet.js, MIT License, driven through
// nullfx/runtime/null-node.js) and runs the same effects through the
// runtime's public API (NULLFXHost.Effect, NULLRT, NULLFX), plus two
// things Studio needs that the generic processor does not do:
//   - key inputs: input 0 is the track; inputs 1..8 are key signals.
//     A slot with { key: n } gets input n on its extra pins (Sidechain
//     Ducker's "Sidechain Left/Right"); other slots get silence there.
//   - automation: AudioParams a0..a15 (k-rate). Message "auto" maps
//     param k to a slider { k, uid, i, inc, min, max }; at each block
//     a mapped param whose value changed moves that slider. Because the
//     values are scheduled on AudioParams, an offline export plays the
//     automation at the very same samples as playback does.
//   - instruments (NULL Drum Machine): like null-fx-chain, MIDI and
//     transport changes scheduled on the audio clock (NULLFXHost.Sched,
//     messages "midi" and "time" with at), the plugin's own state
//     ("state", item.state) and its interface's pokes ("vars"); an
//     export hands its MIDI and transport over in processorOptions.
//   - wet/dry (v1.2.0): a slot's { mix } (0..1, message "mix") blends
//     what it makes with what came in.
//   - parallel (v1.3.0, STUDIO-DAW E3): a slot with { par: true } runs
//     beside the slot before it: each branch of a group hears what came
//     into the group, their outputs are added; a branch with less delay
//     than the group's slowest is delayed to match (up to RING samples).
//     A group whose branches are all bypassed passes its sound on.
//   - key follower (v1.3.0): a slot with a key and { km: { i, d, a, r,
//     min, max } } has its slider i moved by the key's level: 0 at
//     -60 dBFS and below, d % of the slider's range at 0 dBFS, attack
//     and release in ms. Any effect can follow a key this way.
//   - MIDI effects (Arpeggiator, Chords...) sit before the instrument:
//     the block's MIDI goes through the slots in order, and what a slot
//     that uses MIDI sends (midisend) is what the next slots receive.
//   - sliders the effect moves itself (sliderchange()/slider_automate()
//     in @slider, @block or @sample, e.g. an Assisted effect's Learn
//     writing its result): message "sliders" { uid, v: { i: value } }
//     tells the page, at most every FLUSH blocks, and only for values
//     that differ from what the page, a key or automation last set.
//     An instrument with more output pins plays them all, mixed into its pair.
//   - learnt state (v1.5.0, STUDIO-NULL-PARITY P2, NULL Bible B27): an
//     effect with @serialize (FX.serialize: Noise Reduction's profile,
//     Drum Machine's pattern, Room Tone's room) learns from the audio;
//     after the page or the effect itself moved one of its sliders (not automation) its state goes
//     to the page with the next report: message "state" { uid, data }.
//     "getstate" { uid, req } asks for it now (before a save).
//   - text files (v1.6.0, TUN-SONG): a slot's { files } ({ path: { text } },
//     the song's Scala tunings as null_jsfx_tuning/user-0N.txt) are what
//     the effect's file_open(path) and file_string read; when they change
//     the effect runs @init again and reads them (NULL JSFX setFiles).
//   - files (v1.7.0, STUDIO-NULL-PARITY P4): message "files" { uid, files }
//     (NULLFXNode Chain.setFiles: { name: { channels, srate, data } }, e.g.
//     Sample Keys' set as "slider13" and its audio under the path the map
//     names) are added to what the effect opens; it runs @init again and
//     reads them (its learnt state is carried over).
//   - performance (v1.4.0, PERF-1): message "perf" { on } times every
//     block with Date.now() (the only clock an AudioWorklet has, 1 ms
//     steps: the average over many blocks is good, the worst block is
//     whole milliseconds) and posts { type: "perf", n, sum, max, over,
//     budget } about 4 times a second. Off: one check per block.
// Lives in studio/ (not studio/nullfx/, which the sync workflow owns).
// Load eel-rt.js, null-fx.js and the effect files first.
// ============================================================
/* global AudioWorkletProcessor, registerProcessor, sampleRate, currentTime, NULLRT, NULLFXHost, NULLFX */
(function () {
  "use strict";
  var BLOCK = 128, PARAMS = 16, UNSET = -3e38, KEYS = 8, FLUSH = 16, MAX_OUTS = 16, RING = 32768, FLOOR_DB = -60;

  class StudioFxChain extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      var out = [];
      for (var k = 0; k < PARAMS; k++) out.push({ name: "a" + k, defaultValue: UNSET, minValue: UNSET, maxValue: 3e38, automationRate: "k-rate" });
      return out;
    }
    constructor(options) {
      super();
      var self = this, o = (options && options.processorOptions) || {};
      this.slots = [];
      this.time = { tempo: 120, playing: false, position: 0, beat: 0, num: 4, denom: 4 };
      this.timeDirty = true;
      this.a = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
      this.zero = new Float32Array(BLOCK);
      this.dry = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
      this.gin = [new Float32Array(BLOCK), new Float32Array(BLOCK)];     // a parallel group's input
      this.gsum = [new Float32Array(BLOCK), new Float32Array(BLOCK)];    // and the sum of its branches
      this.keyBufs = [];
      for (var k = 0; k <= KEYS; k++) this.keyBufs.push([new Float32Array(BLOCK), new Float32Array(BLOCK)]);
      this.map = [];
      this.last = new Float64Array(PARAMS).fill(NaN);
      this.lastPdc = -1;
      this.blocks = 0;
      this.pf = null;                                 // PERF-1: { n, sum, max, over } while the meter is open
      this.sched = new NULLFXHost.Sched();
      this.port.onmessage = function (e) { self.onMessage(e.data); };
      if (o.time) this.setTime(o.time);
      if (o.chain) this.setChain(o.chain);
      if (o.auto) this.setAuto(o.auto);
      if (o.midi) this.sched.addMidi(o.midi);
      if (o.times) o.times.forEach(function (t) { self.sched.addTime(t); });
    }
  }
  var P = StudioFxChain.prototype;
  // wet share of a slot (STUDIO-DAW D3): 1 = the effect alone, 0 = dry
  function mixOf(v) { v = +v; return v >= 0 && v < 1 ? v : 1; }
  // a block's MIDI [[offset, status, d1, d2]] in time order (stable: same offset keeps the order sent)
  function sortMidi(list) {
    for (var i = 1; i < list.length; i++) {
      var e = list[i], k = i;
      while (k > 0 && list[k - 1][0] > e[0]) { list[k] = list[k - 1]; k--; }
      list[k] = e;
    }
    return list;
  }

  P.post = function (m) { this.port.postMessage(m); };
  P.onMessage = function (m) {
    if (!m || typeof m !== "object") return;
    var s = m.uid != null ? this.find(m.uid) : null;
    switch (m.type) {
      case "chain": this.setChain(m.chain || []); break;
      case "slider": if (s) { this.setSl(s, m.i, +m.v); if (s.FX.serialize) s.stAsk = true; } break;     // Learn on or off: the state may change
      case "bypass": if (s) s.bypass = !!m.on; break;
      case "mix": if (s) s.mix = mixOf(m.v); break;
      case "time": if (m.at >= 0) this.sched.addTime(m); else { if (m.playing === false) this.sched.clear(); this.setTime(m); } break;
      case "auto": this.setAuto(m.map || []); break;
      case "midi": if (Array.isArray(m.ev)) this.sched.addMidi(m.ev); break;
      case "midi-clear": this.sched.midi = []; break;
      case "state": if (s) s.fx.setState(m.data); break;
      case "getstate": if (s && s.FX.serialize) this.post({ type: "state", uid: s.uid, req: m.req, data: s.fx.getState() }); break;
      case "vars":
        if (s && m.vars) (s.FX.pokes || []).forEach(function (k) { var v = m.vars[k]; if (typeof v === "number" && isFinite(v)) s.fx.inst.setVar(k, v); });
        break;
      case "file":
        if (s && m.data) {
          s.fx.files["slider" + m.i] = { channels: m.channels | 0, srate: +m.srate, data: m.data };
          this.setSl(s, m.i, +m.v);
        }
        break;
      case "files":
        if (s && m.files && typeof m.files === "object") {
          var st = s.FX.serialize ? s.fx.getState() : null;
          for (var fk in m.files) if (m.files[fk] && m.files[fk].data) s.fx.files[fk] = m.files[fk];
          s.fx.init();
          if (st) s.fx.setState(st);
        }
        break;
      case "peek": if (s) this.peek(s, m.req); break;
      case "perf": this.pf = m.on ? { n: 0, sum: 0, max: 0, over: 0 } : null; break;
    }
  };
  P.find = function (uid) {
    for (var i = 0; i < this.slots.length; i++) if (this.slots[i].uid === uid) return this.slots[i];
    return null;
  };
  // [{ uid, id, sliders, bypass, key }]: slots that keep their uid and effect keep their state
  P.setChain = function (list) {
    var old = {}, self = this;
    this.slots.forEach(function (s) { old[s.uid] = s; });
    var next = [];
    list.forEach(function (it) {
      var s = old[it.uid];
      if (!s || s.id !== it.id) s = self.make(it);
      if (!s) return;
      self.setFiles(s, it.files);
      s.bypass = !!it.bypass;
      s.key = it.key > 0 && it.key <= KEYS ? it.key | 0 : 0;
      s.mix = mixOf(it.mix);
      s.par = !!it.par && next.length > 0;
      self.setFollow(s, it);
      next.push(s);
    });
    // a branch of a group gets a delay line, made here and not on the audio clock
    next.forEach(function (s, j) {
      var inGroup = s.par || (next[j + 1] && next[j + 1].par);
      if (inGroup && !s.ring) s.ring = { b: [new Float32Array(RING), new Float32Array(RING)], w: 0 };
      if (!inGroup) s.ring = null;
      s.lag = 0;
    });
    this.slots = next;
    this.reportPdc();
  };
  // km: { i, d, a, r, min, max }; base = the slider's own value, which the follower moves from
  P.setFollow = function (s, it) {
    var k = it.km, old = s.km;
    if (k && s.key && k.i > 0 && k.d && isFinite(k.min) && isFinite(k.max)) {
      var same = old && old.i === k.i;
      s.km = { i: k.i | 0, d: +k.d / 100, min: +k.min, max: +k.max, inc: +k.inc || 0,
               ca: Math.exp(-1 / Math.max(1, (+k.a || 0) * sampleRate / 1000)),
               cr: Math.exp(-1 / Math.max(1, (+k.r || 1) * sampleRate / 1000)) };
      if (!same) {
        if (old) s.fx.setSlider(old.i, s.base);
        s.base = it.sliders && it.sliders[k.i] != null ? +it.sliders[k.i] : s.fx.inst.getSlider(k.i);
        s.env = 0; s.kmLast = NaN;
      }
    } else {
      if (old) { s.fx.setSlider(old.i, s.base); s.known[old.i] = s.base; }
      s.km = null;
    }
  };
  // the key's level moves the slider (once a block, only when it changed)
  P.follow = function (s, n) {
    var m = s.km, kb = this.keyBufs[s.key], l = kb[0], r = kb[1], env = s.env || 0, i, x;
    for (i = 0; i < n; i++) {
      x = Math.max(Math.abs(l[i]), Math.abs(r[i]));
      env = x > env ? x + m.ca * (env - x) : x + m.cr * (env - x);
    }
    s.env = env < 1e-9 ? 0 : env;
    var db = env > 1e-9 ? 20 * Math.log(env) / Math.LN10 : -200;
    var amt = Math.max(0, Math.min(1, (db - FLOOR_DB) / -FLOOR_DB));
    var v = s.base + m.d * (m.max - m.min) * amt;
    if (m.inc > 0) v = m.min + Math.round((v - m.min) / m.inc) * m.inc;
    v = m.max >= m.min ? Math.max(m.min, Math.min(m.max, v)) : Math.max(m.max, Math.min(m.min, v));
    if (Math.abs(v - s.kmLast) <= Math.abs(m.max - m.min) * 1e-4) return;
    s.kmLast = v;
    s.known[m.i] = v;
    s.fx.setSlider(m.i, v);
  };
  P.make = function (it) {
    var FX = typeof NULLFX !== "undefined" ? NULLFX[it.id] : null;
    if (!FX) { this.post({ type: "missing", uid: it.uid, id: it.id }); return null; }
    var fx;
    try {
      var tf = textFiles(it.files);                 // TUN-SONG: there for the first @init
      fx = new NULLFXHost.Effect(FX, NULLRT, { srate: sampleRate, blockSize: BLOCK, sliders: it.sliders || {}, playing: this.time.playing, files: tf });
      if (it.state) fx.setState(it.state);
    } catch (e) {
      this.post({ type: "error", uid: it.uid, id: it.id, message: String(e && e.message || e) });
      return null;
    }
    var known = {};
    FX.sliders.forEach(function (sl) { known[sl.i] = fx.inst.getSlider(sl.i); });
    return { uid: it.uid, id: it.id, FX: FX, fx: fx, bypass: false, key: 0, pins: FX.inPins.length, outs: this.outsFor(FX), known: known, pend: 0,
             filesSig: it.files ? JSON.stringify(it.files) : "", filesOld: tf };
  };
  // TUN-SONG: text files the effect opens by path; a change runs @init again
  // (an effect's own state, e.g. Sampler's, is carried over the new @init)
  function textFiles(files) {
    var o = {};
    if (files && typeof files === "object") for (var k in files) if (files[k] && typeof files[k].text === "string") o[k] = { channels: 0, srate: 0, data: [], text: files[k].text };
    return o;
  }
  P.setFiles = function (s, files) {
    var sig = files ? JSON.stringify(files) : "";
    if (sig === (s.filesSig || "")) return;
    var fx = s.fx, k, now = textFiles(files);
    for (k in (s.filesOld || {})) if (!(k in now)) delete fx.files[k];
    for (k in now) fx.files[k] = now[k];
    s.filesSig = sig; s.filesOld = now;
    var st = s.FX.serialize ? fx.getState() : null;
    fx.init();
    if (st) fx.setState(st);
  };
  // a slider the page (or automation) sets: known, so it is not reported back
  P.setSl = function (s, i, v) {
    s.known[i] = v;
    if (s.km && s.km.i === i) { s.base = v; s.kmLast = NaN; return; }    // the follower moves from here
    s.fx.setSlider(i, v);
  };
  // the sliders the effects moved themselves since the last report
  P.reportSliders = function () {
    for (var j = 0; j < this.slots.length; j++) {
      var s = this.slots[j], mask = s.pend, v = null;
      if (!mask) continue;
      s.pend = 0;
      for (var q = 0; q < s.FX.sliders.length; q++) {
        var i = s.FX.sliders[q].i;
        if (!(mask & Math.pow(2, i - 1))) continue;
        var x = s.fx.inst.getSlider(i);
        if (x === s.known[i] || !isFinite(x)) continue;
        s.known[i] = x;
        (v || (v = {}))[i] = x;
      }
      if (v) this.post({ type: "sliders", uid: s.uid, v: v });
      if (v && s.FX.serialize) s.stAsk = true;
    }
    // learnt state: a report after its sliders moved (the page compares)
    for (var k = 0; k < this.slots.length; k++) {
      var t = this.slots[k];
      if (!t.stAsk) continue;
      t.stAsk = false;
      this.post({ type: "state", uid: t.uid, data: t.fx.getState() });
    }
  };
  // An effect with more output pins than two (NULL Drum Machine 3.0: main + Snare, Hats
  // and Perc pairs) writes pins 1/2 into the chain and the rest into buffers of its own,
  // made here and not on the audio clock; mixDown() adds them to the pair, so the whole
  // kit sounds with Outputs = Groups too (with Main they are silent: nothing changes).
  // (The generated code would pad a short list, but with new buffers every block.)
  P.outsFor = function (FX) {
    var n = Math.min((FX.outPins || []).length, MAX_OUTS);
    if (n <= 2) return this.a;
    var o = [this.a[0], this.a[1]];
    while (o.length < n) o.push(new Float32Array(BLOCK));
    return o;
  };
  // the extra output pins into the chain's pair: odd pins (3, 5, ...) left, even right
  P.mixDown = function (o, n) {
    var a0 = this.a[0], a1 = this.a[1], k, i, x, y;
    for (k = 2; k + 1 < o.length; k += 2) {
      x = o[k]; y = o[k + 1];
      for (i = 0; i < n; i++) { a0[i] += x[i]; a1[i] += y[i]; }
    }
  };
  // [{ k, uid, i, inc, min, max }]
  P.setAuto = function (map) {
    this.map = [];
    for (var j = 0; j < map.length && j < PARAMS; j++) {
      var m = map[j];
      if (!m || !(m.k >= 0 && m.k < PARAMS)) continue;
      this.map.push({ k: m.k | 0, uid: m.uid, i: m.i | 0, inc: +m.inc || 0, min: +m.min, max: +m.max });
    }
    this.last.fill(NaN);
  };
  P.setTime = function (t) {
    var T = this.time;
    if (t.tempo > 0) T.tempo = +t.tempo;
    if (t.num > 0) T.num = +t.num;
    if (t.denom > 0) T.denom = +t.denom;
    if (t.position != null) { T.position = +t.position; T.beat = T.position * T.tempo / 60; }
    if (t.playing != null) T.playing = !!t.playing;
    this.timeDirty = true;
  };
  P.peek = function (s, req) {
    var inst = s.fx.inst, live = new Float64Array(s.FX.live.length);
    inst.getLive(live);
    var msg = { type: "live", uid: s.uid, req: req, live: live };
    if (s.FX.vars && s.FX.vars.indexOf("ng_tb") >= 0) {
      var base = inst.getVar("ng_tb"), len = inst.getVar("ng_tl") * 2;
      if (base > 0 && len > 0 && len <= 65536) msg.mem = { base: base, data: inst.mem.read(base, len) };
    }
    // memory the audio writes for the interface to fade (FX.flash): once, then cleared
    if (s.FX.flash) msg.flash = s.FX.flash.map(function (f) {
      var b = inst.getVar(f[0]), n = f[1] | 0;
      if (!(b >= 0) || n < 1 || n > 4096) return null;
      var d = inst.mem.read(b, n);
      inst.mem.write(b, new Float64Array(n));
      return { base: b, data: d };
    }).filter(Boolean);
    this.post(msg);
  };
  // groups add up; a parallel group takes its slowest branch and the others wait for it
  P.reportPdc = function () {
    var total = 0, sl = this.slots, i = 0;
    while (i < sl.length) {
      var j = i + 1;
      while (j < sl.length && sl[j].par) j++;
      var most = 0, k, d, f;
      // a branch's delay is set by its @slider: run a pending one now, so the first block lines up
      if (j - i > 1) for (k = i; k < j; k++) { f = sl[k].fx; if (f.mustSlider && !f.mustInit) { f.inst.slider(); f.mustSlider = false; } }
      for (k = i; k < j; k++) if (!sl[k].bypass) most = Math.max(most, sl[k].fx.pdc());
      for (k = i; k < j; k++) { d = sl[k].bypass ? 0 : most - sl[k].fx.pdc(); sl[k].lag = j - i > 1 ? Math.max(0, Math.min(RING - BLOCK, Math.round(d))) : 0; }
      total += most;
      i = j;
    }
    if (total !== this.lastPdc) { this.lastPdc = total; this.post({ type: "pdc", samples: total }); }
  };
  // a branch's output, delayed by its lag (the ring keeps the last RING samples)
  P.delay = function (s, n) {
    var R = s.ring, a = this.a, w = R.w, c, i, b, p;
    for (c = 0; c < 2; c++) {
      b = R.b[c];
      for (i = 0; i < n; i++) {
        b[(w + i) % RING] = a[c][i];
        p = (w + i - s.lag + RING) % RING;
        a[c][i] = b[p];
      }
    }
    R.w = (w + n) % RING;
  };
  // automation: move the mapped sliders whose param changed
  P.applyAuto = function (params) {
    for (var j = 0; j < this.map.length; j++) {
      var m = this.map[j], arr = params["a" + m.k];
      if (!arr || !arr.length) continue;
      var v = arr[0];
      if (!(v > UNSET / 2) || v === this.last[m.k]) continue;
      this.last[m.k] = v;
      if (m.inc > 0) v = m.min + Math.round((v - m.min) / m.inc) * m.inc;
      if (m.max >= m.min) v = Math.max(m.min, Math.min(m.max, v));
      else v = Math.max(m.max, Math.min(m.min, v));
      var s = this.find(m.uid);
      if (s) this.setSl(s, m.i, v);
    }
  };

  // PERF-1: the block timed around run() while the meter is open
  P.process = function (inputs, outputs, params) {
    var pf = this.pf;
    if (!pf) return this.run(inputs, outputs, params);
    var t0 = Date.now(), ok = this.run(inputs, outputs, params), dt = Date.now() - t0;
    var o0 = outputs[0] && outputs[0][0], n = o0 ? o0.length : BLOCK, budget = n * 1000 / sampleRate;
    pf.n++; pf.sum += dt;
    if (dt > pf.max) pf.max = dt;
    if (dt > budget) pf.over++;
    if (pf.n * n >= sampleRate / 4) {
      this.post({ type: "perf", n: pf.n, sum: pf.sum, max: pf.max, over: pf.over, budget: budget });
      pf.n = 0; pf.sum = 0; pf.max = 0; pf.over = 0;
    }
    return ok;
  };
  P.run = function (inputs, outputs, params) {
    var inp = inputs[0] || [], out = outputs[0] || [];
    var n = out[0] ? out[0].length : BLOCK;
    var a0 = this.a[0], a1 = this.a[1], i, k;
    var l = inp[0], r = inp[1] || inp[0];
    if (l) { for (i = 0; i < n; i++) { a0[i] = l[i]; a1[i] = r[i]; } }
    else { a0.fill(0); a1.fill(0); }
    // key inputs, copied so an effect cannot change them for another
    for (k = 1; k <= KEYS; k++) {
      var kin = inputs[k] || [], kb = this.keyBufs[k];
      if (kin[0]) { kb[0].set(kin[0]); kb[1].set(kin[1] || kin[0]); }
      else { kb[0].fill(0); kb[1].fill(0); }
    }
    if (params) this.applyAuto(params);
    this.reportPdc();                               // before the slots: a group's branches line up from the first block
    var due = this.sched.block(currentTime, n, sampleRate);
    if (due.time) this.setTime(due.time);
    var T = this.time, mid = due.midi, gin = this.gin, gsum = this.gsum, grp = false, any = false, last;
    for (var j = 0; j < this.slots.length; j++) {
      var s = this.slots[j], nextPar = j + 1 < this.slots.length && this.slots[j + 1].par;
      // parallel: the group's first branch keeps the input, the others start from it
      if (!s.par) {
        grp = nextPar;
        if (grp) { gin[0].set(a0); gin[1].set(a1); gsum[0].fill(0); gsum[1].fill(0); any = false; }
      } else if (grp) { a0.set(gin[0]); a1.set(gin[1]); }
      last = grp && !nextPar;
      if (s.bypass) {
        if (last) { var fin = any ? gsum : gin; a0.set(fin[0]); a1.set(fin[1]); }
        continue;
      }
      if (s.km && s.key) this.follow(s, n);
      if (this.timeDirty || T.playing) s.fx.setTime(T);
      var ins = [a0, a1], nin = 2;
      if (s.pins > 2) {
        var kk = this.keyBufs[s.key] || this.keyBufs[0];
        if (!s.key) { kk[0].fill(0); kk[1].fill(0); }
        ins.push(kk[0], kk[1]);
        for (var q = 4; q < s.pins; q++) ins.push(this.zero);
        nin = s.pins;
      }
      var wet = s.mix == null ? 1 : s.mix;
      if (wet < 1) { this.dry[0].set(a0); this.dry[1].set(a1); }
      try {
        s.fx.process(ins, s.outs, n, nin, s.FX.usesMidi ? mid : null);
        if (s.outs !== this.a) this.mixDown(s.outs, n);
        if (wet < 1) {
          var d0 = this.dry[0], d1 = this.dry[1], dw = 1 - wet;
          for (i = 0; i < n; i++) { a0[i] = a0[i] * wet + d0[i] * dw; a1[i] = a1[i] * wet + d1[i] * dw; }
        }
        // what a MIDI effect sends goes on to the next slots (the instrument); the others pass it on
        if (s.FX.usesMidi) mid = sortMidi(s.fx.midiOut);
        if (grp) {
          if (s.ring) this.delay(s, n);
          for (i = 0; i < n; i++) { gsum[0][i] += a0[i]; gsum[1][i] += a1[i]; }
          any = true;
          if (last) { a0.set(gsum[0]); a1.set(gsum[1]); }
        }
      } catch (e) {
        s.bypass = true;
        if (last) { var f2 = any ? gsum : gin; a0.set(f2[0]); a1.set(f2[1]); }
        this.post({ type: "error", uid: s.uid, id: s.id, message: String(e && e.message || e) });
      }
      if (s.fx.changed) { s.pend |= s.fx.changed; s.fx.changed = 0; }
    }
    if (++this.blocks >= FLUSH) { this.blocks = 0; this.reportSliders(); }
    this.timeDirty = false;
    if (T.playing) { T.position += n / sampleRate; T.beat = T.position * T.tempo / 60; }
    if (out[0]) out[0].set(n === BLOCK ? a0 : a0.subarray(0, n));
    if (out[1]) out[1].set(n === BLOCK ? a1 : a1.subarray(0, n));
    for (i = 2; i < out.length; i++) out[i].fill(0);
    return true;
  };

  registerProcessor("studio-fx-chain", StudioFxChain);
})();
