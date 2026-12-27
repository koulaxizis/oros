// AudioWorklet processor "null-fx-chain": a chain of translated NULL JSFX effects (MIT
// License). Load eel-rt.js, null-fx.js, the effect files and then this file with
// audioWorklet.addModule() (null-node.js does it), and drive it from the page through
// null-node.js. Input and output are stereo; effects process in place, one after another.
// Instruments (FX.usesMidi) get the MIDI the page schedules ("midi" messages, on the audio
// clock) and make sound from it; they ignore the input.
/* global AudioWorkletProcessor, registerProcessor, sampleRate, currentTime, NULLRT, NULLFXHost, NULLFX */
(function () {
  "use strict";
  var BLOCK = 128;

  class NullFxChain extends AudioWorkletProcessor {
    constructor(options) {
      super();
      var self = this, o = (options && options.processorOptions) || {};
      this.slots = [];
      this.time = { tempo: 120, playing: false, position: 0, beat: 0, num: 4, denom: 4 };
      this.timeDirty = true;
      this.a = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
      this.zero = new Float32Array(BLOCK);
      this.lastPdc = -1;
      this.sched = new NULLFXHost.Sched();
      this.port.onmessage = function (e) { self.onMessage(e.data); };
      if (o.time) this.setTime(o.time);
      if (o.chain) this.setChain(o.chain);
      // an offline render gets its whole timeline up front (messages may arrive too late)
      if (o.midi) this.sched.addMidi(o.midi);
      if (o.times) o.times.forEach(function (t) { self.sched.addTime(t); });
    }
  }

  NullFxChain.prototype.post = function (m) { this.port.postMessage(m); };

  NullFxChain.prototype.onMessage = function (m) {
    if (!m || typeof m !== "object") return;
    var s = m.uid != null ? this.find(m.uid) : null;
    switch (m.type) {
      case "chain": this.setChain(m.chain || []); break;
      case "slider": if (s) s.fx.setSlider(m.i, +m.v); break;
      case "bypass": if (s) s.bypass = !!m.on; break;
      // with "at" (seconds on the audio clock) the change waits for that sample
      case "time": if (m.at >= 0) this.sched.addTime(m); else { if (m.playing === false) this.sched.clear(); this.setTime(m); } break;
      // MIDI for the instruments: ev = [[at, status, data1, data2], ...]; "midi-clear" drops what waits
      case "midi": if (Array.isArray(m.ev)) this.sched.addMidi(m.ev); break;
      case "midi-clear": this.sched.midi = []; break;
      // the state an effect saves (@serialize), and variables its interface sets (FX.pokes)
      case "state": if (s) s.fx.setState(m.data); break;
      case "vars": if (s && m.vars) setVars(s, m.vars); break;
      case "file":
        // a decoded audio file for a file slider (Convolution's IR): channels, srate, data
        // (interleaved); the slider gets a new value so the effect reloads it
        if (s && m.data) {
          s.fx.files["slider" + m.i] = { channels: m.channels | 0, srate: +m.srate, data: m.data };
          s.fx.setSlider(m.i, +m.v);
        }
        break;
      // the files of filename:N lines (Drum Kit's kits): { N: { channels, srate, data } }; the
      // effect runs @init again and reads them
      case "files": if (s && m.files) s.fx.setFiles(m.files); break;
      case "peek": if (s) this.peek(s, m.req); break;
      case "getstate": this.post({ type: "state", uid: m.uid, req: m.req, data: s ? s.fx.getState() : null }); break;
    }
  };

  function setVars(s, vars) {
    (s.FX.pokes || []).forEach(function (k) { if (typeof vars[k] === "number" && isFinite(vars[k])) s.fx.inst.setVar(k, vars[k]); });
  }

  NullFxChain.prototype.find = function (uid) {
    for (var i = 0; i < this.slots.length; i++) if (this.slots[i].uid === uid) return this.slots[i];
    return null;
  };

  // chain: [{ uid, id, sliders: { index: value }, bypass }]; slots that keep their uid and
  // effect keep their state (a reorder does not reset reverb tails)
  NullFxChain.prototype.setChain = function (list) {
    var old = {}, self = this;
    this.slots.forEach(function (s) { old[s.uid] = s; });
    var next = [];
    list.forEach(function (it) {
      var s = old[it.uid];
      if (!s || s.id !== it.id) s = self.make(it);
      if (!s) return;
      s.bypass = !!it.bypass;
      next.push(s);
    });
    this.slots = next;
    this.reportPdc();
  };

  NullFxChain.prototype.make = function (it) {
    var FX = typeof NULLFX !== "undefined" ? NULLFX[it.id] : null;
    if (!FX) { this.post({ type: "missing", uid: it.uid, id: it.id }); return null; }
    var fx;
    try {
      fx = new NULLFXHost.Effect(FX, NULLRT, { srate: sampleRate, blockSize: BLOCK, sliders: it.sliders || {}, playing: this.time.playing });
      if (it.state) fx.setState(it.state);
    } catch (e) {
      this.post({ type: "error", uid: it.uid, id: it.id, message: String(e && e.message || e) });
      return null;
    }
    // extra input pins (Sidechain Ducker's key input) get silence for now
    var ins = [this.a[0], this.a[1]];
    for (var k = 2; k < FX.inPins.length; k++) ins.push(this.zero);
    return { uid: it.uid, id: it.id, FX: FX, fx: fx, bypass: false, ins: ins };
  };

  // beat_position as REAPER gives it: the tempo counts quarter notes, the beat position counts the
  // time signature's beats (eighths in 9/8 or 7/8); the effects turn it back into quarter notes
  // with ts_denom. In x/4 it is the quarter-note position itself.
  function beatOf(T) {
    var q = T.position * T.tempo / 60;
    return T.denom !== 4 ? q * T.denom / 4 : q;
  }

  NullFxChain.prototype.setTime = function (t) {
    var T = this.time;
    if (t.tempo > 0) T.tempo = +t.tempo;
    if (t.num > 0) T.num = +t.num;
    if (t.denom > 0) T.denom = +t.denom;
    if (t.position != null) T.position = +t.position;
    T.beat = beatOf(T);
    if (t.playing != null) T.playing = !!t.playing;
    this.timeDirty = true;
  };

  // live variables for the page's @gfx mirror, plus the scope tap memory of the NULL GFX library
  NullFxChain.prototype.peek = function (s, req) {
    var inst = s.fx.inst, live = new Float64Array(s.FX.live.length);
    inst.getLive(live);
    var msg = { type: "live", uid: s.uid, req: req, live: live };
    if (s.FX.vars && s.FX.vars.indexOf("ng_tb") >= 0) {
      var base = inst.getVar("ng_tb"), len = inst.getVar("ng_tl") * 2;
      if (base > 0 && len > 0 && len <= 65536) msg.mem = { base: base, data: inst.mem.read(base, len) };
    }
    flashOut(s, msg);
    viewOut(s, msg);
    this.post(msg);
  };
  // memory the audio writes for @gfx (or a pads page) to read as it is (FX.view): a copy at every peek
  function viewOut(s, msg) {
    if (!s.FX.view) return;
    var inst = s.fx.inst;
    msg.view = s.FX.view.map(function (f) {
      var base = inst.getVar(f[0]), n = f[1] | 0;
      if (!(base >= 0) || n < 1 || n > 4096) return null;
      return { base: base, data: inst.mem.read(base, n) };
    }).filter(Boolean);
  }
  // memory the audio writes for @gfx to fade (FX.flash): handed over once, then cleared here
  function flashOut(s, msg) {
    if (!s.FX.flash) return;
    var inst = s.fx.inst;
    msg.flash = s.FX.flash.map(function (f) {
      var base = inst.getVar(f[0]), n = f[1] | 0;
      if (!(base >= 0) || n < 1 || n > 4096) return null;
      var d = inst.mem.read(base, n);
      inst.mem.write(base, new Float64Array(n));
      return { base: base, data: d };
    }).filter(Boolean);
  }

  NullFxChain.prototype.reportPdc = function () {
    var total = 0;
    for (var i = 0; i < this.slots.length; i++) if (!this.slots[i].bypass) total += this.slots[i].fx.pdc();
    if (total !== this.lastPdc) { this.lastPdc = total; this.post({ type: "pdc", samples: total }); }
  };

  NullFxChain.prototype.process = function (inputs, outputs) {
    var inp = inputs[0] || [], out = outputs[0] || [];
    var n = out[0] ? out[0].length : BLOCK;
    var a0 = this.a[0], a1 = this.a[1], i;
    var l = inp[0], r = inp[1] || inp[0];
    if (l) { for (i = 0; i < n; i++) { a0[i] = l[i]; a1[i] = r[i]; } }
    else { a0.fill(0); a1.fill(0); }
    var due = this.sched.block(currentTime, n, sampleRate);
    if (due.time) this.setTime(due.time);
    var T = this.time;
    for (var k = 0; k < this.slots.length; k++) {
      var s = this.slots[k];
      if (s.bypass) continue;
      if (this.timeDirty || T.playing) s.fx.setTime(T);
      try {
        s.fx.process(s.ins, this.a, n, 2, s.FX.usesMidi ? due.midi : null);
      } catch (e) {
        s.bypass = true;
        this.post({ type: "error", uid: s.uid, id: s.id, message: String(e && e.message || e) });
      }
    }
    this.timeDirty = false;
    if (T.playing) { T.position += n / sampleRate; T.beat = beatOf(T); }
    if (out[0]) out[0].set(n === BLOCK ? a0 : a0.subarray(0, n));
    if (out[1]) out[1].set(n === BLOCK ? a1 : a1.subarray(0, n));
    for (i = 2; i < out.length; i++) out[i].fill(0);
    this.reportPdc();
    return true;
  };

  registerProcessor("null-fx-chain", NullFxChain);
})();
