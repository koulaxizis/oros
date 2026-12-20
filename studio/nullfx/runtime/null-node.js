// Page side of the "null-fx-chain" AudioWorklet (NULL JSFX, MIT License): loads the runtime
// and effect files into an AudioContext (or OfflineAudioContext) and wraps the node.
// Plain ES5 with Promises; registers globalThis.NULLFXNode.
//
//   NULLFXNode.load(ctx, "path/to/web/", ["reverb", "tilt"]).then(function () {
//     var chain = new NULLFXNode.Chain(ctx, { chain: [{ uid: "a", id: "reverb", sliders: { 1: 30 } }] });
//     source.connect(chain.node); chain.node.connect(ctx.destination);
//   });
(function (g) {
  "use strict";

  var loaded = typeof WeakMap !== "undefined" ? new WeakMap() : null;

  // base: the folder that holds runtime/ and fx/ (with a trailing slash)
  function load(ctx, base, ids) {
    var st = loaded && loaded.get(ctx);
    if (!st) {
      st = { fx: {}, core: null };
      st.core = ["runtime/eel-rt.js", "runtime/null-fx.js"].reduce(function (p, f) {
        return p.then(function () { return ctx.audioWorklet.addModule(base + f); });
      }, Promise.resolve());
      if (loaded) loaded.set(ctx, st);
    }
    var core = st.core;
    var parts = (ids || []).map(function (id) {
      if (!/^[a-z0-9_]+$/.test(id)) return Promise.reject(new Error("bad effect id " + id));
      if (!st.fx[id]) st.fx[id] = core.then(function () { return ctx.audioWorklet.addModule(base + "fx/" + id + ".js"); });
      return st.fx[id];
    });
    if (!st.proc) st.proc = core.then(function () { return ctx.audioWorklet.addModule(base + "runtime/null-worklet.js"); });
    return Promise.all(parts.concat([st.proc]));
  }

  // opts: { chain: [{ uid, id, sliders, bypass, state }], time: { tempo, playing, position },
  //        midi: [[at, status, data1, data2]], times: [{ at, playing, position }] } (the last two
  //        for an OfflineAudioContext, where messages can arrive after the render started)
  function Chain(ctx, opts) {
    opts = opts || {};
    var self = this;
    this.ctx = ctx;
    this.node = new AudioWorkletNode(ctx, "null-fx-chain", {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
      channelCount: 2, channelCountMode: "explicit", channelInterpretation: "speakers",
      processorOptions: { chain: opts.chain || [], time: opts.time || null, midi: opts.midi || null, times: opts.times || null }
    });
    this.pdc = 0;
    this.waiting = {};
    this.req = 0;
    this.onpdc = null; this.onerror = null; this.onmissing = null;
    this.node.port.onmessage = function (e) {
      var m = e.data || {};
      if (m.type === "pdc") { self.pdc = m.samples; if (self.onpdc) self.onpdc(m.samples); }
      else if (m.type === "live") { var w = self.waiting[m.req]; if (w) { delete self.waiting[m.req]; w(m); } }
      else if (m.type === "state") { var ws = self.waiting[m.req]; if (ws) { delete self.waiting[m.req]; ws(m.data); } }
      else if (m.type === "error") { if (self.onerror) self.onerror(m); }
      else if (m.type === "missing") { if (self.onmissing) self.onmissing(m); }
    };
  }
  Chain.prototype.send = function (m) { this.node.port.postMessage(m); };
  Chain.prototype.setChain = function (chain) { this.send({ type: "chain", chain: chain }); };
  Chain.prototype.setSlider = function (uid, i, v) { this.send({ type: "slider", uid: uid, i: i, v: v }); };
  Chain.prototype.setBypass = function (uid, on) { this.send({ type: "bypass", uid: uid, on: !!on }); };
  // { tempo, playing, position (seconds), num, denom }
  Chain.prototype.setTime = function (t) { var m = { type: "time" }; for (var k in t) m[k] = t[k]; this.send(m); };
  // { at (seconds on ctx.currentTime's clock), tempo, playing, position, num, denom }: the
  // transport changes at that sample (a play start, a loop jump)
  Chain.prototype.setTimeAt = function (at, t) { var m = { type: "time", at: at }; for (var k in t) m[k] = t[k]; this.send(m); };
  // MIDI for the chain's instruments: [[at, status, data1, data2], ...]
  Chain.prototype.midi = function (ev) { this.send({ type: "midi", ev: ev }); };
  Chain.prototype.midiClear = function () { this.send({ type: "midi-clear" }); };
  // what Effect.getState() returned (@serialize), and variables an interface set (FX.pokes)
  Chain.prototype.setState = function (uid, data) { this.send({ type: "state", uid: uid, data: data }); };
  Chain.prototype.setVars = function (uid, vars) { this.send({ type: "vars", uid: uid, vars: vars }); };
  // an AudioBuffer for a file slider (Convolution's IR File); v: the new slider value
  Chain.prototype.setFile = function (uid, i, v, buf) {
    var ch = buf.numberOfChannels, n = buf.length, data = new Float64Array(n * ch);
    for (var c = 0; c < ch; c++) { var src = buf.getChannelData(c); for (var j = 0; j < n; j++) data[j * ch + c] = src[j]; }
    this.node.port.postMessage({ type: "file", uid: uid, i: i, v: v, channels: ch, srate: buf.sampleRate, data: data }, [data.buffer]);
  };
  // the files of an effect's filename:N lines (FX.filenames: Drum Kit's kits), as
  // { N: { channels, srate, data } } from decodeFile(); the effect runs @init again and reads them
  Chain.prototype.setFiles = function (uid, files) {
    var transfer = [];
    for (var k in files) if (files[k] && files[k].data && files[k].data.buffer) transfer.push(files[k].data.buffer);
    this.node.port.postMessage({ type: "files", uid: uid, files: files }, transfer);
  };
  // resolves with { live: Float64Array, mem?: { base, data } } for the @gfx mirror
  Chain.prototype.peek = function (uid) {
    var self = this, req = ++this.req;
    return new Promise(function (res) { self.waiting[req] = res; self.send({ type: "peek", uid: uid, req: req }); });
  };
  // resolves with what the effect saves now (Effect.getState(): @serialize, e.g. a profile Noise
  // Reduction learnt while it played), or null; store it with the project for setState()
  Chain.prototype.getState = function (uid) {
    var self = this, req = ++this.req;
    return new Promise(function (res) { self.waiting[req] = res; self.send({ type: "getstate", uid: uid, req: req }); });
  };
  Chain.prototype.disconnect = function () { try { this.node.disconnect(); } catch (e) { /* not connected */ } this.node.port.onmessage = null; };

  // the numbers of a text file as file_var reads them (the same as NULLFXHost.parseNumbers in
  // runtime/null-fx.js, which runs in the worklet)
  function parseNumbers(text) {
    var out = [], parts = String(text).split(/[\n,]/);
    for (var i = 0; i < parts.length; i++) {
      var m = /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(parts[i]);
      if (m) out.push(parseFloat(m[0]));
    }
    return Float64Array.from(out);
  }
  // the sample rate a WAV or FLAC file declares (0 when it is neither)
  function fileRate(bytes) {
    var b = new Uint8Array(bytes), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    var tag = function (o) { return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]); };
    if (b.length > 22 && tag(0) === "fLaC") return (b[18] << 12) | (b[19] << 4) | (b[20] >> 4); // STREAMINFO
    if (b.length > 12 && tag(0) === "RIFF" && tag(8) === "WAVE")
      for (var o = 12; o + 8 <= b.length; o += 8 + dv.getUint32(o + 4, true) + (dv.getUint32(o + 4, true) & 1))
        if (tag(o) === "fmt ") return dv.getUint32(o + 12, true);
    return 0;
  }
  // a file for setFiles(): a .txt as its numbers (parseNumbers), audio decoded at the file's own
  // rate (an OfflineAudioContext at that rate, so the browser does not resample it, as the JSFX
  // engine does not), interleaved. Resolves with { channels, srate, data: Float64Array }.
  function decodeFile(name, bytes) {
    if (/\.txt$/i.test(name)) {
      var text = new TextDecoder().decode(bytes);
      return Promise.resolve({ channels: 0, srate: 0, data: parseNumbers(text) });
    }
    var rate = fileRate(bytes);
    if (!rate) return Promise.reject(new Error(name + ": not a WAV or FLAC file"));
    var Off = g.OfflineAudioContext || g.webkitOfflineAudioContext;
    return new Off(1, 1, rate).decodeAudioData(bytes.slice(0)).then(function (buf) {
      var ch = buf.numberOfChannels, n = buf.length, data = new Float64Array(n * ch);
      for (var c = 0; c < ch; c++) { var src = buf.getChannelData(c); for (var j = 0; j < n; j++) data[j * ch + c] = src[j]; }
      return { channels: ch, srate: buf.sampleRate, data: data };
    });
  }
  // fetches and decodes the files of the filename:N lines given (indexes), from base + the
  // line's path, or from base(path) when base is a function (e.g. the NULL JSFX Sounds
  // repository at a commit, whose sets/kits/ holds what the JSFX reads as null_jsfx_kits/); a
  // file that is missing is left out. Resolves with what setFiles() takes.
  function fetchFiles(FX, base, indexes) {
    var url = typeof base === "function" ? base : function (p) { return base + p; };
    var out = {};
    return Promise.all(indexes.map(function (n) {
      var p = FX.filenames && FX.filenames[n];
      if (!p) return null;
      return fetch(url(p)).then(function (r) { return r.ok ? r.arrayBuffer() : null; }).then(function (bytes) {
        return bytes ? decodeFile(p, bytes).then(function (f) { out[n] = f; }) : null;
      }).catch(function () { return null; });
    })).then(function () { return out; });
  }

  var API = { load: load, Chain: Chain, decodeFile: decodeFile, fetchFiles: fetchFiles, fileRate: fileRate };
  g.NULLFXNode = API;
  if (typeof module !== "undefined" && module.exports) module.exports = API;
})(typeof globalThis !== "undefined" ? globalThis : this);
