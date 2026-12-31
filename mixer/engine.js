// ============================================================
// orOS Sound Mixer — audio engine (v1.2.0)
// Runs in the SHELL window (the Sound Mixer app loads it there), so
// the sound keeps playing after the app closes; the taskbar chip
// (shell mixerTrayTick) and the app both drive it through
// window.__orosMixerHost. Every sound is synthesized live with Web
// Audio: no audio files, no network.
// Host API (plain JSON in and out; nothing keeps the app's objects):
//   play({ mix, vol, mute, timer, label, tone, until?, by? }) → "ok" | "none" | "noaudio"
//   cue("in" | "out" | "hold", level) breathing guide note
//   pause(reason) · toggle() · stop() (pause + the chip goes away)
//   update({ mix?, vol?, mute?, label?, tone? })  live changes
//   setTimer(minutes)                      0 = off, else 1–720; restarts while playing
//   state() → { active, playing, endAt, mix, vol, mute, timer, label }
//   subscribe(fn(event)) → unsubscribe; events "play" | "pause" |
//     "change" | "timer" (the sleep timer ended) | "tick" (1/s playing)
//   selfTest(id, seconds, nc) → Promise<{ rms, peak, nan }> (harness)
// Sections:
//   1. Constants + helpers
//   2. Sound: noise buffers, envelopes, the channel builders
//   3. Engine: context, channels, scheduler, play / pause, timer
//   4. Host
// ============================================================
(function (w) {
  "use strict";
  if (w.__orosMixerHost) return;                     // one engine per shell

  // ---------- 1. Constants + helpers ----------
  // The first thirteen keep their place (number keys, older saved
  // mixes); M1 (Moodist level, 2026-12-31) added the rest.
  var CHANNELS = ["rain", "thunder", "wind", "waves", "stream", "fire", "cafe",
                  "crickets", "birds", "noise", "train", "keyboard", "clock",
                  "heavyrain", "window", "tent", "roof", "river", "waterfall", "underwater",
                  "snow", "leaves", "cave", "cicadas", "owl", "frogs", "seagulls", "wolves",
                  "purr", "goatbells", "traffic", "crowd", "bells", "library", "office",
                  "airplane", "boat", "car", "typewriter", "pages", "fan", "washer",
                  "chimes", "bowl", "heartbeat", "vinyl"];
  var NOISE_COLORS = ["pink", "brown", "white"];
  var FADE_MS = 30000;                               // sleep-timer fade-out

  function clampInt(v, lo, hi, dflt) {
    if (typeof v !== "number" || !isFinite(v)) return dflt;
    v = Math.round(v);
    return v < lo ? lo : (v > hi ? hi : v);
  }
  // The app's mix, copied into this window (fixed shape).
  function copyMix(m) {
    m = (m && typeof m === "object") ? m : {};
    var src = (m.ch && typeof m.ch === "object") ? m.ch : {}, ch = {};
    CHANNELS.forEach(function (id) {
      var c = (src[id] && typeof src[id] === "object") ? src[id] : {};
      ch[id] = { o: c.o === 1 ? 1 : 0, v: clampInt(c.v, 0, 100, 50) };
    });
    return { ch: ch, nc: NOISE_COLORS.indexOf(m.nc) >= 0 ? m.nc : "pink" };
  }
  function anyOn(m) { return CHANNELS.some(function (id) { return m.ch[id].o === 1 && m.ch[id].v > 0; }); }
  // M3: a steady tone under the mix, device-local (never in saved
  // mixes): binaural (a different pitch in each ear, for headphones)
  // or isochronic (one pitch pulsing). beat = the difference or the
  // pulse rate in Hz, car = the pitch in Hz, v = level.
  var TONE_MODES = ["off", "binaural", "iso"];
  function copyTone(x) {
    x = (x && typeof x === "object") ? x : {};
    var beat = typeof x.beat === "number" && isFinite(x.beat) ? Math.round(x.beat * 10) / 10 : 10;
    return { mode: TONE_MODES.indexOf(x.mode) >= 0 ? x.mode : "off",
             beat: beat < 0.5 ? 0.5 : (beat > 45 ? 45 : beat),
             car: clampInt(x.car, 60, 600, 200), v: clampInt(x.v, 0, 100, 40) };
  }
  function toneOn(x) { return x.mode !== "off" && x.v > 0; }
  // A sleep timer: one of the menu's choices or own minutes, 1–720.
  function okTimer(m) { return typeof m === "number" && isFinite(m) && Math.floor(m) === m && m >= 0 && m <= 720 ? m : 0; }
  // Perceived loudness: level² (a slider at half sounds about half).
  function levelGain(v) { var x = clampInt(v, 0, 100, 0) / 100; return x * x; }
  // Sleep-timer fade: 1 until the last 30 s, then linear to 0.
  function fadeFactor(remainingMs) {
    if (!(remainingMs > 0)) return 0;
    return remainingMs >= FADE_MS ? 1 : remainingMs / FADE_MS;
  }

  // ---------- 2. Sound ----------
  // A channel builder gets (ctx, out, rnd, opts) and returns
  //   { tick(from, to), stop(at) }
  // tick schedules every event that starts in [from, to); the engine
  // calls it a little ahead of time. It works the same on an
  // OfflineAudioContext (the self-test renders each channel).
  function rr(rnd, a, b) { return a + (b - a) * rnd(); }

  function noiseBuf(ctx, kind) {
    ctx.__orosNoise = ctx.__orosNoise || {};
    if (ctx.__orosNoise[kind]) return ctx.__orosNoise[kind];
    var len = Math.floor(ctx.sampleRate * 4);
    var buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (var c = 0; c < 2; c++) {
      var d = buf.getChannelData(c);
      var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
      for (var i = 0; i < len; i++) {
        var w = Math.random() * 2 - 1;
        if (kind === "white") d[i] = w * 0.5;
        else if (kind === "brown") { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
        else {                                   // pink (Paul Kellet)
          b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.96900 * b2 + w * 0.1538520; b3 = 0.86650 * b3 + w * 0.3104856;
          b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980;
          d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
          b6 = w * 0.115926;
        }
      }
    }
    ctx.__orosNoise[kind] = buf;
    return buf;
  }

  function Bag(ctx) { this.ctx = ctx; this.srcs = []; }
  Bag.prototype.loop = function (kind, at) {
    var s = this.ctx.createBufferSource();
    s.buffer = noiseBuf(this.ctx, kind);
    s.loop = true;
    s.start(at || 0, Math.random() * s.buffer.duration);
    this.srcs.push(s);
    return s;
  };
  Bag.prototype.stop = function (at) {
    this.srcs.forEach(function (s) { try { s.stop(at); } catch (e) {} });
    this.srcs = [];
  };

  function node(ctx, kind, props) {
    var n = kind === "gain" ? ctx.createGain()
          : kind === "pan" ? (ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain())
          : ctx.createBiquadFilter();
    if (kind !== "gain" && kind !== "pan") n.type = kind;
    Object.keys(props || {}).forEach(function (k) {
      if (n[k] && n[k].setValueAtTime) n[k].value = props[k];
    });
    return n;
  }

  function chain() {
    for (var i = 0; i < arguments.length - 1; i++) arguments[i].connect(arguments[i + 1]);
    return arguments[arguments.length - 1];
  }

  // One short noise burst through a filter, with an envelope.
  function burst(ctx, out, at, o) {
    var s = ctx.createBufferSource();
    s.buffer = noiseBuf(ctx, o.kind || "white");
    var f = node(ctx, o.type || "bandpass", { frequency: o.f, Q: o.q || 1 });
    var g = node(ctx, "gain", { gain: 0 });
    var p = node(ctx, "pan", { pan: o.pan || 0 });
    chain(s, f, g, p, out);
    var a = o.a || 0.002;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(o.peak, at + a);
    g.gain.exponentialRampToValueAtTime(0.0001, at + a + o.d);
    s.start(at, Math.random() * (s.buffer.duration - 1));
    s.stop(at + a + o.d + 0.05);
  }

  // One tone: sine from f0 to f1, with an envelope.
  function tone(ctx, out, at, o) {
    var osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(o.f0, at);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, at + o.d);
    var g = node(ctx, "gain", { gain: 0 });
    var p = node(ctx, "pan", { pan: o.pan || 0 });
    chain(osc, g, p, out);
    var a = o.a || 0.005;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(o.peak, at + a);
    g.gain.exponentialRampToValueAtTime(0.0001, at + a + o.d);
    osc.start(at);
    osc.stop(at + a + o.d + 0.05);
  }

  // Poisson-ish events: calls fire(t) for every event in [from, to).
  function every(state, key, from, to, gap, fire) {
    if (state[key] === undefined || state[key] < from - 1) state[key] = from + gap();
    while (state[key] < to) {
      fire(Math.max(state[key], from));
      state[key] += gap();
    }
  }

  // A struck bell or chime: a few sine partials, each dying away
  // (higher ones sooner).
  function bell(ctx, out, at, o) {
    var parts = o.parts || [1, 2.76, 5.4];
    parts.forEach(function (k, j) {
      tone(ctx, out, at, { f0: o.f * k * (1 + (j ? (Math.random() - 0.5) * 0.004 : 0)),
                           d: o.d / (1 + j * 0.6), peak: o.peak / (1 + j * 0.8), pan: o.pan || 0, a: o.a || 0.002 });
    });
  }

  // A steady oscillator (hum, buzz, purr) into out; returns it.
  function hum(ctx, out, f, gain, type) {
    var osc = ctx.createOscillator();
    osc.type = type || "sine";
    osc.frequency.value = f;
    var g = node(ctx, "gain", { gain: gain });
    chain(osc, g, out);
    osc.start(0);
    return { osc: osc, g: g };
  }

  // Amplitude wobble: gain = base + depth·sin(2π·rate·t), from an LFO.
  function wobble(ctx, base, depth, rate) {
    var g = node(ctx, "gain", { gain: base });
    var l = ctx.createOscillator();
    l.frequency.value = rate;
    var d = node(ctx, "gain", { gain: depth });
    l.connect(d);
    d.connect(g.gain);
    l.start(0);
    return { g: g, lfo: l, depth: d };
  }

  // A filtered noise bed straight into out; returns its gain node.
  function bed(ctx, bag, out, kind, filters, gain) {
    var args = [bag.loop(kind)];
    (filters || []).forEach(function (f) { args.push(node(ctx, f[0], { frequency: f[1], Q: f[2] || 0.7 })); });
    var g = node(ctx, "gain", { gain: gain });
    args.push(g);
    chain.apply(null, args).connect(out);
    return g;
  }

  function stopAll(list, at) { list.forEach(function (o) { try { o.stop(at); } catch (e) {} }); }

  // Voices murmuring (café, crowd): n band-passed noise "speakers" that
  // talk and pause, over a low bed; with cup clinks for a café.
  function voices(ctx, out, rnd, n, bedGain, clinks) {
    var bag = new Bag(ctx), st = {}, vs = [];
    chain(bag.loop("pink"), node(ctx, "lowpass", { frequency: 600 }), node(ctx, "gain", { gain: bedGain }), out);
    for (var i = 0; i < n; i++) {
      var f = node(ctx, "bandpass", { frequency: rr(rnd, 250, 950), Q: rr(rnd, 2, 5) });
      var g = node(ctx, "gain", { gain: 0 });
      chain(bag.loop("pink"), f, g, node(ctx, "pan", { pan: rr(rnd, -0.8, 0.8) }), out);
      vs.push({ f: f, g: g, amp: n > 5 ? 0.6 : 1 });
    }
    return {
      tick: function (from, to) {
        vs.forEach(function (v, i) {
          every(st, "v" + i, from, to, function () { return rr(rnd, 0.12, 0.45); }, function (at) {
            var talking = rnd() < 0.7;
            v.g.gain.setTargetAtTime(talking ? rr(rnd, 0.25, 0.7) * v.amp : 0, at, 0.05);
            v.f.frequency.setTargetAtTime(rr(rnd, 250, 950), at, 0.1);
          });
        });
        if (!clinks) return;
        every(st, "clink", from, to, function () { return rr(rnd, 1.5, 6); }, function (at) {
          var base = rr(rnd, 2000, 3400), pan = rr(rnd, -0.8, 0.8), d = rr(rnd, 0.15, 0.4);
          [1, 2.76, 5.4].forEach(function (k, j) {
            tone(ctx, out, at, { f0: base * k, d: d / (j + 1), peak: 0.05 / (j + 1), pan: pan, a: 0.001 });
          });
        });
      },
      stop: function (at) { bag.stop(at); }
    };
  }

  // A page turning: a soft swish that rises and falls, then a flap.
  function page(ctx, out, at, rnd) {
    var pan = rr(rnd, -0.5, 0.5), d = rr(rnd, 0.25, 0.45);
    burst(ctx, out, at, { kind: "pink", f: rr(rnd, 2000, 3500), q: 0.6, peak: rr(rnd, 0.08, 0.14), d: d, a: d * 0.5, pan: pan });
    burst(ctx, out, at + d * 0.9, { kind: "pink", type: "lowpass", f: 1500, q: 0.8, peak: 0.08, d: 0.06, a: 0.004, pan: pan });
  }

  var BUILD = {
    rain: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      var bed = chain(bag.loop("pink"), node(ctx, "highpass", { frequency: 450 }),
                      node(ctx, "lowpass", { frequency: 9000 }), node(ctx, "gain", { gain: 0.55 }));
      bed.connect(out);
      return {
        tick: function (from, to) {
          every(st, "swell", from, to, function () { return rr(rnd, 2, 5); }, function (at) {
            bed.gain.setTargetAtTime(rr(rnd, 0.42, 0.65), at, 1.5);
          });
          every(st, "drop", from, to, function () { return -Math.log(1 - rnd()) / 28; }, function (at) {
            burst(ctx, out, at, { f: rr(rnd, 2500, 7500), q: rr(rnd, 1, 4), peak: rr(rnd, 0.03, 0.12),
                                  d: rr(rnd, 0.015, 0.05), pan: rr(rnd, -0.8, 0.8) });
          });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    thunder: function (ctx, out, rnd) {
      var st = {};
      return {
        tick: function (from, to) {
          if (st.next === undefined) st.next = from + rr(rnd, 1, 5);
          while (st.next < to) {
            var at = Math.max(st.next, from);
            var s = ctx.createBufferSource();
            s.buffer = noiseBuf(ctx, "brown");
            var lp = node(ctx, "lowpass", { frequency: rr(rnd, 180, 420), Q: 0.7 });
            var g = node(ctx, "gain", { gain: 0 });
            var p = node(ctx, "pan", { pan: rr(rnd, -0.6, 0.6) });
            chain(s, lp, g, p, out);
            var atk = rr(rnd, 0.08, 0.9), dec = rr(rnd, 3, 7), peak = rr(rnd, 0.7, 1.2);
            g.gain.setValueAtTime(0.0001, at);
            g.gain.linearRampToValueAtTime(peak, at + atk);
            g.gain.setTargetAtTime(peak * 0.5, at + atk, 0.4);
            g.gain.exponentialRampToValueAtTime(0.0001, at + atk + dec);
            lp.frequency.setTargetAtTime(80, at + atk, dec / 3);
            s.start(at, Math.random() * 3);
            s.stop(at + atk + dec + 0.1);
            if (rnd() < 0.35) burst(ctx, out, at, { f: rr(rnd, 900, 2200), q: 0.8, peak: 0.35, d: 0.18, a: 0.004 });
            st.next += rr(rnd, 12, 40);
          }
        },
        stop: function () {}
      };
    },

    wind: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      var bp = node(ctx, "bandpass", { frequency: 420, Q: 0.8 });
      var g = node(ctx, "gain", { gain: 0.8 });
      chain(bag.loop("brown"), bp, g, out);
      var wbp = node(ctx, "bandpass", { frequency: 1300, Q: 6 });
      var wg = node(ctx, "gain", { gain: 0.02 });
      chain(bag.loop("pink"), wbp, wg, out);
      return {
        tick: function (from, to) {
          every(st, "gust", from, to, function () { return rr(rnd, 0.8, 2.5); }, function (at) {
            var k = rnd();
            bp.frequency.setTargetAtTime(250 + k * 500, at, 1.4);
            g.gain.setTargetAtTime(0.35 + k * 0.9, at, 1.8);
            wbp.frequency.setTargetAtTime(rr(rnd, 900, 1800), at, 2);
            wg.gain.setTargetAtTime(k * 0.06, at, 2);
          });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    waves: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      var lp = node(ctx, "lowpass", { frequency: 400 });
      var g = node(ctx, "gain", { gain: 0.15 });
      chain(bag.loop("brown"), lp, g, out);
      var hp = node(ctx, "highpass", { frequency: 1500 });
      var hg = node(ctx, "gain", { gain: 0.01 });
      chain(bag.loop("pink"), hp, hg, out);
      return {
        tick: function (from, to) {
          if (st.next === undefined) st.next = from;
          while (st.next < to) {
            var at = Math.max(st.next, from), per = rr(rnd, 6, 11), up = per * rr(rnd, 0.35, 0.45);
            var peak = rr(rnd, 0.7, 1.1);
            g.gain.setValueAtTime(0.15, at);
            g.gain.linearRampToValueAtTime(peak, at + up);
            g.gain.linearRampToValueAtTime(0.15, at + per);
            lp.frequency.setValueAtTime(350, at);
            lp.frequency.linearRampToValueAtTime(rr(rnd, 1100, 1700), at + up);
            lp.frequency.linearRampToValueAtTime(350, at + per);
            hg.gain.setValueAtTime(0.01, at);
            hg.gain.linearRampToValueAtTime(peak * 0.16, at + up + 0.3);
            hg.gain.linearRampToValueAtTime(0.01, at + per);
            st.next += per;
          }
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    stream: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      chain(bag.loop("pink"), node(ctx, "bandpass", { frequency: 1700, Q: 0.6 }), node(ctx, "gain", { gain: 0.45 }), out);
      chain(bag.loop("white"), node(ctx, "highpass", { frequency: 3500 }), node(ctx, "gain", { gain: 0.04 }), out);
      return {
        tick: function (from, to) {
          every(st, "bub", from, to, function () { return -Math.log(1 - rnd()) / 11; }, function (at) {
            var f0 = rr(rnd, 500, 1400);
            tone(ctx, out, at, { f0: f0, f1: f0 * rr(rnd, 1.3, 2.1), d: rr(rnd, 0.025, 0.07),
                                 peak: rr(rnd, 0.01, 0.045), pan: rr(rnd, -0.7, 0.7), a: 0.003 });
          });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    fire: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      var roar = node(ctx, "gain", { gain: 0.4 });
      chain(bag.loop("brown"), node(ctx, "lowpass", { frequency: 420 }), roar, out);
      return {
        tick: function (from, to) {
          every(st, "roar", from, to, function () { return rr(rnd, 1, 3); }, function (at) {
            roar.gain.setTargetAtTime(rr(rnd, 0.28, 0.5), at, 0.8);
          });
          every(st, "crk", from, to, function () {
            return rnd() < 0.3 ? rr(rnd, 0.01, 0.05) : -Math.log(1 - rnd()) / 6;    // clusters
          }, function (at) {
            burst(ctx, out, at, { type: "highpass", f: rr(rnd, 1500, 5000), q: 0.7, peak: rr(rnd, 0.1, 0.5),
                                  d: rr(rnd, 0.004, 0.03), a: 0.0008, pan: rr(rnd, -0.4, 0.4) });
          });
          every(st, "pop", from, to, function () { return rr(rnd, 0.6, 2.5); }, function (at) {
            burst(ctx, out, at, { f: rr(rnd, 300, 900), q: 3, peak: rr(rnd, 0.15, 0.35), d: 0.08, a: 0.001,
                                  pan: rr(rnd, -0.3, 0.3) });
          });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    cafe: function (ctx, out, rnd) { return voices(ctx, out, rnd, 5, 0.12, true); },

    crickets: function (ctx, out, rnd) {
      var st = {}, bugs = [], oscs = [];
      for (var i = 0; i < 3; i++) {
        var osc = ctx.createOscillator();
        osc.frequency.value = rr(rnd, 4200, 5200);
        var g = node(ctx, "gain", { gain: 0 });
        chain(osc, g, node(ctx, "pan", { pan: rr(rnd, -0.8, 0.8) }), out);
        osc.start(0);
        oscs.push(osc);
        bugs.push({ g: g, amp: rr(rnd, 0.05, 0.12) });
      }
      return {
        tick: function (from, to) {
          bugs.forEach(function (b, i) {
            every(st, "c" + i, from, to, function () { return rnd() < 0.12 ? rr(rnd, 2, 5) : rr(rnd, 0.6, 1.2); }, function (at) {
              var n = 3 + Math.floor(rnd() * 2);
              for (var k = 0; k < n; k++) {
                var p = at + k * 0.04;
                b.g.gain.setValueAtTime(0, p);
                b.g.gain.linearRampToValueAtTime(b.amp, p + 0.004);
                b.g.gain.setValueAtTime(b.amp, p + 0.014);
                b.g.gain.linearRampToValueAtTime(0, p + 0.019);
              }
            });
          });
        },
        stop: function (at) { oscs.forEach(function (o) { try { o.stop(at); } catch (e) {} }); }
      };
    },

    birds: function (ctx, out, rnd) {
      var st = {};
      return {
        tick: function (from, to) {
          every(st, "song", from, to, function () { return rr(rnd, 1, 4); }, function (at) {
            var n = 2 + Math.floor(rnd() * 5), pan = rr(rnd, -0.8, 0.8), p = at;
            var base = rr(rnd, 2500, 5000);
            for (var k = 0; k < n; k++) {
              var d = rr(rnd, 0.05, 0.15), f0 = base * rr(rnd, 0.85, 1.2);
              tone(ctx, out, p, { f0: f0, f1: f0 * rr(rnd, 0.7, 1.45), d: d, peak: rr(rnd, 0.08, 0.18), pan: pan, a: 0.008 });
              p += d + rr(rnd, 0.02, 0.09);
            }
          });
        },
        stop: function () {}
      };
    },

    // A train: low rumble with a slow sway, the wheels' "ta-dum ta-dum"
    // over the rail joints, now and then a distant horn.
    train: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      var rumble = node(ctx, "gain", { gain: 0.5 });
      var lp = node(ctx, "lowpass", { frequency: 220, Q: 0.8 });
      chain(bag.loop("brown"), lp, rumble, out);
      chain(bag.loop("pink"), node(ctx, "bandpass", { frequency: 900, Q: 0.7 }), node(ctx, "gain", { gain: 0.05 }), out);
      var beat = rr(rnd, 0.95, 1.25);                // seconds between joints
      return {
        tick: function (from, to) {
          every(st, "sway", from, to, function () { return rr(rnd, 2, 4); }, function (at) {
            rumble.gain.setTargetAtTime(rr(rnd, 0.38, 0.6), at, 1.2);
            lp.frequency.setTargetAtTime(rr(rnd, 170, 300), at, 1.5);
          });
          if (st.joint === undefined || st.joint < from - 1) st.joint = from + rr(rnd, 0.1, 0.6);
          while (st.joint < to) {
            var at = Math.max(st.joint, from), pan = rr(rnd, -0.2, 0.2);
            [0, 0.16].forEach(function (dt, k) {
              burst(ctx, out, at + dt, { kind: "brown", type: "lowpass", f: rr(rnd, 500, 800), q: 1,
                                         peak: rr(rnd, 0.5, 0.75) * (k ? 0.8 : 1), d: 0.09, a: 0.003, pan: pan });
              burst(ctx, out, at + dt, { f: rr(rnd, 1800, 2600), q: 3, peak: 0.05, d: 0.03, a: 0.001, pan: pan });
            });
            st.joint += beat * rr(rnd, 0.97, 1.03);
          }
          every(st, "horn", from, to, function () { return rr(rnd, 70, 160); }, function (at) {
            var f = rr(rnd, 280, 340), d = rr(rnd, 1.2, 2.2);
            [1, 1.26].forEach(function (k) {
              tone(ctx, out, at, { f0: f * k, f1: f * k * 0.985, d: d, peak: 0.035, pan: rr(rnd, -0.5, 0.5), a: 0.25 });
            });
          });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    // Someone typing: bursts of key clicks in words, a lower space bar,
    // pauses to think.
    keyboard: function (ctx, out, rnd) {
      var st = {};
      return {
        tick: function (from, to) {
          if (st.next === undefined || st.next < from - 1) st.next = from + rr(rnd, 0.1, 0.8);
          while (st.next < to) {
            var at = Math.max(st.next, from), pan = rr(rnd, -0.25, 0.25);
            var space = (st.left || 0) <= 0;
            if (space) {
              burst(ctx, out, at, { f: rr(rnd, 500, 800), q: 1.5, peak: rr(rnd, 0.4, 0.55), d: 0.05, a: 0.002, pan: pan });
              burst(ctx, out, at, { type: "highpass", f: 1800, q: 0.7, peak: 0.13, d: 0.025, a: 0.001, pan: pan });
              st.left = 2 + Math.floor(rnd() * 8);           // letters in the next word
              st.next += rnd() < 0.15 ? rr(rnd, 0.9, 2.8) : rr(rnd, 0.12, 0.3);
            } else {
              burst(ctx, out, at, { type: "highpass", f: rr(rnd, 2200, 4200), q: 0.8, peak: rr(rnd, 0.2, 0.35),
                                    d: rr(rnd, 0.012, 0.025), a: 0.0008, pan: pan });
              burst(ctx, out, at + 0.004, { f: rr(rnd, 900, 1500), q: 2, peak: rr(rnd, 0.08, 0.16), d: 0.03, a: 0.001, pan: pan });
              st.left -= 1;
              st.next += rr(rnd, 0.07, 0.19);
            }
          }
        },
        stop: function () {}
      };
    },

    // A wall clock: tick … tock, once a second, a little uneven.
    clock: function (ctx, out, rnd) {
      var st = {}, f = rr(rnd, 2600, 3400);
      return {
        tick: function (from, to) {
          if (st.next === undefined || st.next < from - 1) { st.next = from + 0.2; st.n = 0; }
          while (st.next < to) {
            var at = Math.max(st.next, from), tock = st.n % 2 === 1;
            burst(ctx, out, at, { f: tock ? f * 0.78 : f, q: 9, peak: rr(rnd, 0.8, 0.95), d: 0.014, a: 0.0005, pan: tock ? 0.05 : -0.05 });
            burst(ctx, out, at, { kind: "brown", type: "lowpass", f: 600, q: 1, peak: 0.25, d: 0.03, a: 0.001 });
            st.n++;
            st.next += 1 + rr(rnd, -0.004, 0.004);
          }
        },
        stop: function () {}
      };
    },

    // ----- M1 (Moodist level): more sounds, all synthesized -----
    // Rain that pours: a fuller, lower bed and many more drops.
    heavyrain: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      var g = bed(ctx, bag, out, "pink", [["highpass", 250], ["lowpass", 7000]], 0.75);
      bed(ctx, bag, out, "brown", [["lowpass", 500]], 0.3);
      return {
        tick: function (from, to) {
          every(st, "swell", from, to, function () { return rr(rnd, 1.5, 4); }, function (at) {
            g.gain.setTargetAtTime(rr(rnd, 0.6, 0.9), at, 1.2);
          });
          every(st, "drop", from, to, function () { return -Math.log(1 - rnd()) / 70; }, function (at) {
            burst(ctx, out, at, { f: rr(rnd, 1800, 7000), q: rr(rnd, 1, 3), peak: rr(rnd, 0.04, 0.14),
                                  d: rr(rnd, 0.015, 0.05), pan: rr(rnd, -0.9, 0.9) });
          });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    // Rain heard through a window: the street muffled, drops ticking on
    // the glass, now and then a trickle running down.
    window: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      bed(ctx, bag, out, "pink", [["highpass", 200], ["lowpass", 1800]], 0.45);
      return {
        tick: function (from, to) {
          every(st, "tick", from, to, function () { return -Math.log(1 - rnd()) / 7; }, function (at) {
            tone(ctx, out, at, { f0: rr(rnd, 2800, 5500), f1: rr(rnd, 2000, 2700), d: rr(rnd, 0.01, 0.03),
                                 peak: rr(rnd, 0.02, 0.07), pan: rr(rnd, -0.7, 0.7), a: 0.001 });
          });
          every(st, "run", from, to, function () { return rr(rnd, 4, 12); }, function (at) {
            var n = 3 + Math.floor(rnd() * 5), p = at, pan = rr(rnd, -0.6, 0.6);
            for (var k = 0; k < n; k++) {
              var f0 = rr(rnd, 600, 1200);
              tone(ctx, out, p, { f0: f0, f1: f0 * 1.6, d: 0.04, peak: rr(rnd, 0.01, 0.025), pan: pan, a: 0.003 });
              p += rr(rnd, 0.05, 0.14);
            }
          });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    // Rain on a tent: soft, close thuds on the canvas.
    tent: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      bed(ctx, bag, out, "pink", [["lowpass", 1400]], 0.28);
      var low = bed(ctx, bag, out, "brown", [["lowpass", 300]], 0.25);
      return {
        tick: function (from, to) {
          every(st, "swell", from, to, function () { return rr(rnd, 2, 5); }, function (at) {
            low.gain.setTargetAtTime(rr(rnd, 0.15, 0.35), at, 1.5);
          });
          every(st, "tap", from, to, function () { return -Math.log(1 - rnd()) / 16; }, function (at) {
            burst(ctx, out, at, { type: "lowpass", f: rr(rnd, 450, 1100), q: 1.2, peak: rr(rnd, 0.18, 0.45),
                                  d: rr(rnd, 0.03, 0.07), a: 0.002, pan: rr(rnd, -0.8, 0.8) });
          });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    // Rain on a tin roof: metallic pings over a bright hiss.
    roof: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      bed(ctx, bag, out, "pink", [["highpass", 700], ["lowpass", 8000]], 0.3);
      bed(ctx, bag, out, "brown", [["lowpass", 250]], 0.15);
      return {
        tick: function (from, to) {
          every(st, "ping", from, to, function () { return -Math.log(1 - rnd()) / 20; }, function (at) {
            bell(ctx, out, at, { f: rr(rnd, 1700, 4200), parts: [1, 2.37, 3.91], d: rr(rnd, 0.05, 0.16),
                                 peak: rr(rnd, 0.02, 0.07), pan: rr(rnd, -0.9, 0.9), a: 0.001 });
          });
          every(st, "tick", from, to, function () { return -Math.log(1 - rnd()) / 25; }, function (at) {
            burst(ctx, out, at, { type: "highpass", f: rr(rnd, 2500, 6000), q: 0.8, peak: rr(rnd, 0.05, 0.14),
                                  d: 0.012, a: 0.0008, pan: rr(rnd, -0.9, 0.9) });
          });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    // A river: a broad, deep rush that swells and settles.
    river: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      var lo = bed(ctx, bag, out, "brown", [["bandpass", 500, 0.5]], 1.1);
      var hi = bed(ctx, bag, out, "pink", [["bandpass", 1300, 0.6]], 0.4);
      return {
        tick: function (from, to) {
          every(st, "swell", from, to, function () { return rr(rnd, 1, 3); }, function (at) {
            lo.gain.setTargetAtTime(rr(rnd, 0.85, 1.25), at, 1);
            hi.gain.setTargetAtTime(rr(rnd, 0.3, 0.5), at, 0.8);
          });
          every(st, "bub", from, to, function () { return -Math.log(1 - rnd()) / 18; }, function (at) {
            var f0 = rr(rnd, 300, 900);
            tone(ctx, out, at, { f0: f0, f1: f0 * rr(rnd, 1.3, 1.9), d: rr(rnd, 0.03, 0.08),
                                 peak: rr(rnd, 0.01, 0.03), pan: rr(rnd, -0.8, 0.8), a: 0.003 });
          });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    // A waterfall: a steady, full roar.
    waterfall: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      var w = bed(ctx, bag, out, "white", [["lowpass", 6500]], 0.25);
      bed(ctx, bag, out, "pink", [["lowpass", 3000]], 0.55);
      bed(ctx, bag, out, "brown", [["lowpass", 220]], 0.55);
      return {
        tick: function (from, to) {
          every(st, "swell", from, to, function () { return rr(rnd, 2, 5); }, function (at) {
            w.gain.setTargetAtTime(rr(rnd, 0.2, 0.3), at, 2);
          });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    // Under water: a deep, slow rumble and rising bubbles.
    underwater: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      var lp = node(ctx, "lowpass", { frequency: 320, Q: 0.7 });
      var g = node(ctx, "gain", { gain: 0.9 });
      chain(bag.loop("brown"), lp, g, out);
      return {
        tick: function (from, to) {
          every(st, "sway", from, to, function () { return rr(rnd, 3, 7); }, function (at) {
            lp.frequency.setTargetAtTime(rr(rnd, 180, 480), at, 2.5);
            g.gain.setTargetAtTime(rr(rnd, 0.7, 1.05), at, 2.5);
          });
          every(st, "bub", from, to, function () { return rnd() < 0.25 ? rr(rnd, 0.04, 0.12) : rr(rnd, 0.8, 3); }, function (at) {
            var f0 = rr(rnd, 140, 420);
            tone(ctx, out, at, { f0: f0, f1: f0 * rr(rnd, 1.4, 2.2), d: rr(rnd, 0.05, 0.16),
                                 peak: rr(rnd, 0.03, 0.08), pan: rr(rnd, -0.6, 0.6), a: 0.01 });
          });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    // A snow storm: a howling, hissing wind.
    snow: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      var bp = node(ctx, "bandpass", { frequency: 350, Q: 0.7 });
      var g = node(ctx, "gain", { gain: 0.7 });
      chain(bag.loop("brown"), bp, g, out);
      var hiss = bed(ctx, bag, out, "white", [["bandpass", 3000, 0.5]], 0.08);
      var wbp = node(ctx, "bandpass", { frequency: 900, Q: 9 });
      var wg = node(ctx, "gain", { gain: 0.03 });
      chain(bag.loop("pink"), wbp, wg, out);
      return {
        tick: function (from, to) {
          every(st, "gust", from, to, function () { return rr(rnd, 0.7, 2.2); }, function (at) {
            var k = rnd();
            bp.frequency.setTargetAtTime(220 + k * 500, at, 1.2);
            g.gain.setTargetAtTime(0.4 + k * 0.8, at, 1.4);
            hiss.gain.setTargetAtTime(0.04 + k * 0.1, at, 1.2);
            wbp.frequency.setTargetAtTime(rr(rnd, 600, 1400), at, 1.6);
            wg.gain.setTargetAtTime(k * 0.09, at, 1.6);
          });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    // Leaves in the wind: rustling that comes and goes with the gusts.
    leaves: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      var g = bed(ctx, bag, out, "pink", [["highpass", 1800], ["lowpass", 9000]], 0.1);
      bed(ctx, bag, out, "brown", [["bandpass", 400, 0.8]], 0.12);
      var gust = 0.3;
      return {
        tick: function (from, to) {
          every(st, "gust", from, to, function () { return rr(rnd, 0.6, 2); }, function (at) {
            gust = rnd();
            g.gain.setTargetAtTime(0.05 + gust * 0.45, at, 0.5);
          });
          every(st, "rus", from, to, function () { return -Math.log(1 - rnd()) / (6 + gust * 40); }, function (at) {
            burst(ctx, out, at, { type: "highpass", f: rr(rnd, 2500, 6000), q: 0.7, peak: rr(rnd, 0.02, 0.07) * (0.5 + gust),
                                  d: rr(rnd, 0.01, 0.04), a: 0.002, pan: rr(rnd, -0.9, 0.9) });
          });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    // Drops in a cave: each drip rings and comes back twice.
    cave: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      bed(ctx, bag, out, "brown", [["lowpass", 160]], 0.25);
      return {
        tick: function (from, to) {
          every(st, "drip", from, to, function () { return rnd() < 0.2 ? rr(rnd, 0.2, 0.5) : rr(rnd, 0.6, 2.4); }, function (at) {
            var f0 = rr(rnd, 700, 2100), pan = rr(rnd, -0.8, 0.8), peak = rr(rnd, 0.08, 0.2);
            [0, 0.19, 0.41].forEach(function (dt, k) {
              tone(ctx, out, at + dt, { f0: f0, f1: f0 * 1.55, d: 0.05 + k * 0.02, peak: peak * [1, 0.32, 0.12][k],
                                        pan: pan * (k ? -0.5 : 1), a: 0.002 });
            });
          });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    // Cicadas on a summer afternoon: a buzzing chorus that swells and
    // fades, two groups left and right.
    cicadas: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {}, groups = [];
      [-0.6, 0.6].forEach(function (pan) {
        var w = wobble(ctx, 0.5, 0.5, rr(rnd, 38, 55));
        var sw = node(ctx, "gain", { gain: 0 });
        chain(bag.loop("white"), node(ctx, "bandpass", { frequency: rr(rnd, 4800, 6200), Q: 5 }), w.g, sw,
              node(ctx, "pan", { pan: pan }), out);
        groups.push({ sw: sw, lfo: w.lfo });
      });
      return {
        tick: function (from, to) {
          groups.forEach(function (gr, i) {
            every(st, "g" + i, from, to, function () { return rr(rnd, 3, 9); }, function (at) {
              gr.sw.gain.setTargetAtTime(rnd() < 0.8 ? rr(rnd, 1.2, 2.4) : 0.15, at, rr(rnd, 0.8, 2));
              gr.lfo.frequency.setTargetAtTime(rr(rnd, 38, 55), at, 1.5);
            });
          });
        },
        stop: function (at) { bag.stop(at); groups.forEach(function (gr) { try { gr.lfo.stop(at); } catch (e) {} }); }
      };
    },

    // An owl far off: hoo … hoo-hoo-hoo.
    owl: function (ctx, out, rnd) {
      var st = {}, f = rr(rnd, 360, 440);
      return {
        tick: function (from, to) {
          if (st.next === undefined || st.next < from - 1) st.next = from + rr(rnd, 1, 4);
          while (st.next < to) {
            var at = Math.max(st.next, from), pan = rr(rnd, -0.7, 0.7), p = at;
            var pat = rnd() < 0.5 ? [0.45, 0.9, 0.22, 0.22, 0.4] : [0.5, 0.7, 0.5];
            for (var k = 0; k < pat.length; k += 2) {
              tone(ctx, out, p, { f0: f * (k ? 0.97 : 1.02), f1: f * 0.93, d: pat[k], peak: 0.14, pan: pan, a: 0.06 });
              p += pat[k] + (pat[k + 1] || 0);
            }
            st.next += rr(rnd, 7, 18);
          }
        },
        stop: function () {}
      };
    },

    // Frogs by a pond: a few of them, each with its own croak.
    frogs: function (ctx, out, rnd) {
      var st = {}, frogs = [];
      for (var i = 0; i < 4; i++) frogs.push({ f: rr(rnd, 420, 1000), rate: rr(rnd, 22, 40), pan: rr(rnd, -0.8, 0.8) });
      return {
        tick: function (from, to) {
          frogs.forEach(function (fr, i) {
            every(st, "f" + i, from, to, function () { return rr(rnd, 0.8, 3.5); }, function (at) {
              var n = 4 + Math.floor(rnd() * 6);
              for (var k = 0; k < n; k++) {
                burst(ctx, out, at + k / fr.rate, { f: fr.f * rr(rnd, 0.97, 1.03), q: 7, peak: 1.4, d: 0.02, a: 0.002, pan: fr.pan });
              }
            });
          });
        },
        stop: function () {}
      };
    },

    // Seagulls over the shore.
    seagulls: function (ctx, out, rnd) {
      var st = {};
      return {
        tick: function (from, to) {
          every(st, "call", from, to, function () { return rr(rnd, 3, 11); }, function (at) {
            var n = 2 + Math.floor(rnd() * 4), pan = rr(rnd, -0.9, 0.9), p = at, f = rr(rnd, 1300, 1900);
            for (var k = 0; k < n; k++) {
              var d = rr(rnd, 0.18, 0.34);
              tone(ctx, out, p, { f0: f, f1: f * rr(rnd, 0.55, 0.7), d: d, peak: 0.07, pan: pan, a: 0.02 });
              tone(ctx, out, p, { f0: f * 2, f1: f * 1.3, d: d * 0.8, peak: 0.025, pan: pan, a: 0.02 });
              p += d + rr(rnd, 0.05, 0.2);
            }
          });
        },
        stop: function () {}
      };
    },

    // Wolves howling far away.
    wolves: function (ctx, out, rnd) {
      var st = {}, lp = node(ctx, "lowpass", { frequency: 1400 });
      lp.connect(out);
      return {
        tick: function (from, to) {
          if (st.next === undefined || st.next < from - 1) st.next = from + rr(rnd, 2, 6);
          while (st.next < to) {
            var at = Math.max(st.next, from), n = 1 + Math.floor(rnd() * 3);
            for (var k = 0; k < n; k++) {
              var t0 = at + k * rr(rnd, 0.6, 1.8), f0 = rr(rnd, 330, 430), top = f0 * rr(rnd, 1.45, 1.75);
              var d = rr(rnd, 2, 3.6), osc = ctx.createOscillator(), g = node(ctx, "gain", { gain: 0 });
              var p = node(ctx, "pan", { pan: rr(rnd, -0.8, 0.8) });
              chain(osc, g, p, lp);
              osc.frequency.setValueAtTime(f0, t0);
              osc.frequency.linearRampToValueAtTime(top, t0 + d * 0.3);
              osc.frequency.linearRampToValueAtTime(top * 0.97, t0 + d * 0.75);
              osc.frequency.linearRampToValueAtTime(f0 * 0.9, t0 + d);
              g.gain.setValueAtTime(0.0001, t0);
              g.gain.linearRampToValueAtTime(0.06, t0 + 0.35);
              g.gain.setValueAtTime(0.06, t0 + d * 0.7);
              g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
              osc.start(t0);
              osc.stop(t0 + d + 0.05);
            }
            st.next += rr(rnd, 16, 40);
          }
        },
        stop: function () {}
      };
    },

    // A cat purring close by: a soft rumble that breathes in and out.
    purr: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      var w = wobble(ctx, 0.5, 0.45, rr(rnd, 24, 28));
      var g = node(ctx, "gain", { gain: 0.8 });
      chain(bag.loop("brown"), node(ctx, "lowpass", { frequency: 280 }), w.g, g, out);
      return {
        tick: function (from, to) {
          if (st.next === undefined || st.next < from - 1) { st.next = from; st.inn = false; }
          while (st.next < to) {
            var at = Math.max(st.next, from), len = rr(rnd, 1.1, 1.6);
            st.inn = !st.inn;
            g.gain.setTargetAtTime(st.inn ? rr(rnd, 0.7, 0.9) : rr(rnd, 0.45, 0.6), at, 0.25);
            w.lfo.frequency.setTargetAtTime(st.inn ? rr(rnd, 25, 28) : rr(rnd, 22, 25), at, 0.3);
            st.next += len;
          }
        },
        stop: function (at) { bag.stop(at); try { w.lfo.stop(at); } catch (e) {} }
      };
    },

    // Goat bells on a hillside: little clusters of clanks.
    goatbells: function (ctx, out, rnd) {
      var st = {}, goats = [];
      for (var i = 0; i < 5; i++) goats.push({ f: rr(rnd, 650, 1500), pan: rr(rnd, -0.9, 0.9) });
      return {
        tick: function (from, to) {
          every(st, "move", from, to, function () { return rr(rnd, 0.8, 3.5); }, function (at) {
            var gt = goats[Math.floor(rnd() * goats.length)], n = 1 + Math.floor(rnd() * 4), p = at;
            for (var k = 0; k < n; k++) {
              bell(ctx, out, p, { f: gt.f * rr(rnd, 0.99, 1.01), parts: [1, 2.11, 3.32, 4.73], d: rr(rnd, 0.3, 0.7),
                                  peak: rr(rnd, 0.03, 0.08), pan: gt.pan, a: 0.001 });
              p += rr(rnd, 0.12, 0.45);
            }
          });
        },
        stop: function () {}
      };
    },

    // A city street: a low hum of traffic, cars passing left to right.
    traffic: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      bed(ctx, bag, out, "brown", [["lowpass", 380]], 0.45);
      bed(ctx, bag, out, "pink", [["bandpass", 700, 0.6]], 0.06);
      return {
        tick: function (from, to) {
          every(st, "car", from, to, function () { return rr(rnd, 2.5, 8); }, function (at) {
            var s = ctx.createBufferSource();
            s.buffer = noiseBuf(ctx, rnd() < 0.5 ? "pink" : "brown");
            var lp = node(ctx, "lowpass", { frequency: 300, Q: 0.8 });
            var g = node(ctx, "gain", { gain: 0 });
            var p = node(ctx, "pan", { pan: 0 });
            chain(s, lp, g, p, out);
            var d = rr(rnd, 2.5, 5), dir = rnd() < 0.5 ? -1 : 1, peak = rr(rnd, 0.25, 0.6);
            g.gain.setValueAtTime(0.0001, at);
            g.gain.linearRampToValueAtTime(peak, at + d / 2);
            g.gain.linearRampToValueAtTime(0.0001, at + d);
            lp.frequency.setValueAtTime(300, at);
            lp.frequency.linearRampToValueAtTime(rr(rnd, 1000, 1800), at + d / 2);
            lp.frequency.linearRampToValueAtTime(260, at + d);
            if (p.pan) { p.pan.setValueAtTime(-0.9 * dir, at); p.pan.linearRampToValueAtTime(0.9 * dir, at + d); }
            s.start(at, Math.random() * 2);
            s.stop(at + d + 0.1);
          });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    // A busy square: many voices murmuring, no clinks.
    crowd: function (ctx, out, rnd) { return voices(ctx, out, rnd, 9, 0.2, false); },

    // Church bells far off: a slow peal now and then.
    bells: function (ctx, out, rnd) {
      var st = {}, lp = node(ctx, "lowpass", { frequency: 2200 });
      lp.connect(out);
      var notes = [1, 0.89, 0.75, 0.67].map(function (k) { return k * rr(rnd, 330, 360); });
      return {
        tick: function (from, to) {
          if (st.next === undefined || st.next < from - 1) st.next = from + rr(rnd, 1, 4);
          while (st.next < to) {
            var at = Math.max(st.next, from), n = 4 + Math.floor(rnd() * 6), pan = rr(rnd, -0.5, 0.5);
            for (var k = 0; k < n; k++) {
              bell(ctx, lp, at + k * rr(rnd, 1.1, 1.5), { f: notes[k % notes.length], parts: [0.5, 1, 1.19, 1.5, 2, 2.5],
                                                          d: rr(rnd, 3.5, 5), peak: 0.07, pan: pan, a: 0.003 });
            }
            st.next += n * 1.4 + rr(rnd, 40, 110);
          }
        },
        stop: function () {}
      };
    },

    // A library: a quiet room, a page turning, soft steps.
    library: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      bed(ctx, bag, out, "brown", [["lowpass", 200]], 0.18);
      bed(ctx, bag, out, "pink", [["lowpass", 700]], 0.04);
      return {
        tick: function (from, to) {
          every(st, "page", from, to, function () { return rr(rnd, 5, 16); }, function (at) { page(ctx, out, at, rnd); });
          every(st, "step", from, to, function () { return rr(rnd, 12, 30); }, function (at) {
            var n = 3 + Math.floor(rnd() * 5), pan = rr(rnd, -0.8, 0.8);
            for (var k = 0; k < n; k++) {
              burst(ctx, out, at + k * rr(rnd, 0.5, 0.62), { kind: "brown", type: "lowpass", f: 350, q: 1,
                                                             peak: 0.12, d: 0.08, a: 0.005, pan: pan });
            }
          });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    // An office: air conditioning and typing across the room.
    office: function (ctx, out, rnd) {
      var bag = new Bag(ctx);
      bed(ctx, bag, out, "pink", [["lowpass", 500]], 0.22);
      var h = hum(ctx, out, 120, 0.006);
      var far = node(ctx, "gain", { gain: 0.35 });
      chain(far, node(ctx, "lowpass", { frequency: 2600 }), out);
      var keys = BUILD.keyboard(ctx, far, rnd);
      return {
        tick: function (from, to) { keys.tick(from, to); },
        stop: function (at) { bag.stop(at); keys.stop(at); try { h.osc.stop(at); } catch (e) {} }
      };
    },

    // An airplane cabin: the engines' rumble and now and then a chime.
    airplane: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      bed(ctx, bag, out, "brown", [["lowpass", 520]], 0.85);
      bed(ctx, bag, out, "pink", [["bandpass", 320, 0.6]], 0.25);
      var h = hum(ctx, out, rr(rnd, 105, 118), 0.012);
      return {
        tick: function (from, to) {
          every(st, "chime", from, to, function () { return rr(rnd, 90, 240); }, function (at) {
            bell(ctx, out, at, { f: 880, parts: [1, 2], d: 1.3, peak: 0.05 });
            bell(ctx, out, at + 0.55, { f: 698, parts: [1, 2], d: 1.6, peak: 0.05 });
          });
        },
        stop: function (at) { bag.stop(at); try { h.osc.stop(at); } catch (e) {} }
      };
    },

    // A sailing boat: water lapping at the hull, ropes and wood creaking.
    boat: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      var lap = node(ctx, "gain", { gain: 0.2 });
      chain(bag.loop("brown"), node(ctx, "lowpass", { frequency: 650 }), lap, out);
      return {
        tick: function (from, to) {
          every(st, "lap", from, to, function () { return rr(rnd, 1.5, 3.5); }, function (at) {
            lap.gain.setValueAtTime(0.15, at);
            lap.gain.linearRampToValueAtTime(rr(rnd, 0.45, 0.8), at + 0.4);
            lap.gain.linearRampToValueAtTime(0.15, at + rr(rnd, 1.2, 1.8));
          });
          every(st, "creak", from, to, function () { return rr(rnd, 2.5, 8); }, function (at) {
            burst(ctx, out, at, { kind: "pink", f: rr(rnd, 280, 700), q: 18, peak: rr(rnd, 0.25, 0.5),
                                  d: rr(rnd, 0.3, 0.7), a: rr(rnd, 0.1, 0.25), pan: rr(rnd, -0.7, 0.7) });
          });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    // A car at night: engine hum and the road under the tyres.
    car: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      var road = bed(ctx, bag, out, "brown", [["lowpass", 200]], 0.7);
      bed(ctx, bag, out, "pink", [["bandpass", 900, 0.5]], 0.08);
      var h = hum(ctx, out, rr(rnd, 58, 70), 0.04);
      return {
        tick: function (from, to) {
          every(st, "sway", from, to, function () { return rr(rnd, 2, 5); }, function (at) {
            road.gain.setTargetAtTime(rr(rnd, 0.55, 0.8), at, 1.5);
            h.osc.frequency.setTargetAtTime(rr(rnd, 58, 72), at, 2);
          });
        },
        stop: function (at) { bag.stop(at); try { h.osc.stop(at); } catch (e) {} }
      };
    },

    // An old typewriter: firm clacks, the bell near the end of a line,
    // the carriage going back.
    typewriter: function (ctx, out, rnd) {
      var st = {};
      return {
        tick: function (from, to) {
          if (st.next === undefined || st.next < from - 1) { st.next = from + rr(rnd, 0.2, 0.8); st.col = 0; st.len = 50; }
          while (st.next < to) {
            var at = Math.max(st.next, from), pan = rr(rnd, -0.3, 0.3);
            if (st.col >= st.len) {
              burst(ctx, out, at, { kind: "brown", type: "lowpass", f: 900, q: 1, peak: 0.35, d: 0.5, a: 0.08, pan: 0 });
              burst(ctx, out, at + 0.55, { type: "lowpass", f: 1200, q: 1, peak: 0.6, d: 0.08, a: 0.002 });
              st.col = 0; st.len = 40 + Math.floor(rnd() * 25);
              st.next += rnd() < 0.3 ? rr(rnd, 2, 5) : rr(rnd, 1, 1.6);
              continue;
            }
            burst(ctx, out, at, { type: "lowpass", f: rr(rnd, 1200, 1900), q: 1.5, peak: rr(rnd, 0.45, 0.65), d: 0.04, a: 0.001, pan: pan });
            burst(ctx, out, at, { type: "highpass", f: rr(rnd, 2500, 4000), q: 0.8, peak: 0.2, d: 0.02, a: 0.0008, pan: pan });
            st.col++;
            if (st.col === st.len - 6) bell(ctx, out, at + 0.05, { f: 2600, parts: [1, 2.7], d: 0.7, peak: 0.12, pan: 0.4 });
            st.next += rnd() < 0.12 ? rr(rnd, 0.4, 1.2) : rr(rnd, 0.11, 0.24);
          }
        },
        stop: function () {}
      };
    },

    // Pages turning while someone reads.
    pages: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      bed(ctx, bag, out, "brown", [["lowpass", 180]], 0.06);
      return {
        tick: function (from, to) {
          every(st, "page", from, to, function () { return rr(rnd, 3, 10); }, function (at) { page(ctx, out, at, rnd); });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    // A fan: steady air, a soft motor hum, the blades' slow beat.
    fan: function (ctx, out, rnd) {
      var bag = new Bag(ctx);
      var w = wobble(ctx, 0.75, 0.08, rr(rnd, 6, 9));
      chain(bag.loop("pink"), node(ctx, "lowpass", { frequency: 1300 }), w.g, out);
      bed(ctx, bag, out, "brown", [["lowpass", 300]], 0.3);
      var h = hum(ctx, out, 100, 0.008);
      return {
        tick: function () {},
        stop: function (at) { bag.stop(at); try { w.lfo.stop(at); h.osc.stop(at); } catch (e) {} }
      };
    },

    // A washing machine: the drum turning and the water sloshing.
    washer: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {}, per = rr(rnd, 1.3, 1.7);
      bed(ctx, bag, out, "brown", [["lowpass", 260]], 0.35);
      var h = hum(ctx, out, 50, 0.01);
      return {
        tick: function (from, to) {
          if (st.next === undefined || st.next < from - 1) st.next = from + 0.3;
          while (st.next < to) {
            var at = Math.max(st.next, from);
            burst(ctx, out, at, { kind: "pink", f: rr(rnd, 500, 900), q: 0.8, peak: rr(rnd, 0.25, 0.4), d: per * 0.5, a: per * 0.25 });
            burst(ctx, out, at + per * 0.3, { kind: "brown", type: "lowpass", f: 300, q: 1, peak: 0.3, d: 0.15, a: 0.01 });
            st.next += per * rr(rnd, 0.95, 1.05);
          }
        },
        stop: function (at) { bag.stop(at); try { h.osc.stop(at); } catch (e) {} }
      };
    },

    // Wind chimes: notes of a pentatonic scale when the air moves.
    chimes: function (ctx, out, rnd) {
      var st = {}, notes = [1047, 1175, 1319, 1568, 1760, 2093];
      return {
        tick: function (from, to) {
          every(st, "gust", from, to, function () { return rr(rnd, 1.5, 6); }, function (at) {
            var n = 1 + Math.floor(rnd() * 5), p = at;
            for (var k = 0; k < n; k++) {
              bell(ctx, out, p, { f: notes[Math.floor(rnd() * notes.length)], d: rr(rnd, 2, 3.5),
                                  peak: rr(rnd, 0.03, 0.07), pan: rr(rnd, -0.6, 0.6), a: 0.001 });
              p += rr(rnd, 0.08, 0.5);
            }
          });
        },
        stop: function () {}
      };
    },

    // A singing bowl: a long, beating tone, struck again now and then.
    bowl: function (ctx, out, rnd) {
      var st = {}, f = rr(rnd, 190, 250);
      return {
        tick: function (from, to) {
          if (st.next === undefined || st.next < from - 1) st.next = from + 0.3;
          while (st.next < to) {
            var at = Math.max(st.next, from);
            [1, 2.71, 5.15].forEach(function (k, j) {
              [0, 1.5].forEach(function (det) {
                tone(ctx, out, at, { f0: f * k + det * (j + 1), d: 12 / (1 + j * 0.7), peak: 0.07 / (1 + j), pan: det ? 0.2 : -0.2, a: 0.004 });
              });
            });
            st.next += rr(rnd, 14, 24);
          }
        },
        stop: function () {}
      };
    },

    // A calm heartbeat, about 60 a minute.
    heartbeat: function (ctx, out, rnd) {
      var st = {}, beat = 60 / rr(rnd, 56, 64), lp = node(ctx, "lowpass", { frequency: 180 });
      lp.connect(out);
      return {
        tick: function (from, to) {
          if (st.next === undefined || st.next < from - 1) st.next = from + 0.2;
          while (st.next < to) {
            var at = Math.max(st.next, from);
            tone(ctx, lp, at, { f0: 70, f1: 42, d: 0.12, peak: 0.9, a: 0.008 });
            tone(ctx, lp, at + 0.28, { f0: 62, f1: 38, d: 0.1, peak: 0.6, a: 0.008 });
            st.next += beat * rr(rnd, 0.98, 1.02);
          }
        },
        stop: function () {}
      };
    },

    // A record player: crackle, hiss and a low rumble between songs.
    vinyl: function (ctx, out, rnd) {
      var bag = new Bag(ctx), st = {};
      bed(ctx, bag, out, "white", [["highpass", 4000]], 0.03);
      bed(ctx, bag, out, "brown", [["lowpass", 70]], 0.15);
      return {
        tick: function (from, to) {
          every(st, "crk", from, to, function () { return rnd() < 0.2 ? rr(rnd, 0.005, 0.03) : -Math.log(1 - rnd()) / 14; }, function (at) {
            burst(ctx, out, at, { type: "highpass", f: rr(rnd, 1500, 6000), q: 0.7, peak: rr(rnd, 0.05, 0.3),
                                  d: rr(rnd, 0.002, 0.012), a: 0.0005, pan: rr(rnd, -0.3, 0.3) });
          });
          every(st, "turn", from, to, function () { return rr(rnd, 1.75, 1.85); }, function (at) {
            burst(ctx, out, at, { kind: "brown", type: "lowpass", f: 400, q: 1, peak: 0.12, d: 0.03, a: 0.002 });
          });
        },
        stop: function (at) { bag.stop(at); }
      };
    },

    noise: function (ctx, out, rnd, o) {
      var bag = new Bag(ctx);
      var kind = (o && NOISE_COLORS.indexOf(o.nc) >= 0) ? o.nc : "pink";
      chain(bag.loop(kind), node(ctx, "gain", { gain: kind === "white" ? 0.35 : 0.6 }), out);
      return { tick: function () {}, stop: function (at) { bag.stop(at); } };
    }
  };


  // ---------- 3. Engine ----------
  var ctx = null, master = null, live = {}, playing = false, active = false;
  var schedTimer = null, tickTimer = null, endAt = 0;
  var cur = { mix: copyMix(null), vol: 70, mute: 0, timer: 0, label: "", tone: copyTone(null) };
  var toneLive = null;
  var by = "";                                        // M4: who started this play ("pomodoro", "auto", "")
  var subs = [];

  function emit(ev) {
    for (var i = subs.length - 1; i >= 0; i--) {
      try { subs[i](ev); } catch (e) { subs.splice(i, 1); }   // a closed frame
    }
  }

  function audioCtor() { return w.AudioContext || w.webkitAudioContext || null; }

  function ensureCtx() {
    if (ctx) return true;
    var C = audioCtor();
    if (!C) return false;
    try {
      ctx = new C();
      master = ctx.createGain();
      master.gain.value = 0;
      var comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10; comp.ratio.value = 4; comp.attack.value = 0.01; comp.release.value = 0.3;
      master.connect(comp);
      comp.connect(ctx.destination);
      return true;
    } catch (e) { ctx = null; return false; }
  }

  function masterTarget() {
    if (cur.mute) return 0;
    var g = levelGain(cur.vol);
    if (endAt) g *= fadeFactor(endAt - Date.now());
    return g;
  }
  function applyMaster(tc) {
    if (!ctx) return;
    master.gain.setTargetAtTime(playing ? masterTarget() : 0, ctx.currentTime, tc || 0.15);
  }

  function chanTarget(id) { return levelGain(cur.mix.ch[id].v) * (live[id] && live[id].rec ? live[id].rg : 1); }

  // ---------- M2: recorded sounds (oros-sounds ambient/, CC0 / public domain) ----------
  // Device-local choice (oros-mixer-prefs.rec). A sound with a recording
  // plays it as a loop instead of its synthesis; the file is fetched the
  // first time that sound plays with recordings on, kept in the Cache
  // Storage "oros-sounds" (kept by sw.js across releases), then plays
  // offline. Until it is ready, or if it cannot come, the synthesis plays.
  var REC_BASE = "https://koulaxizis.github.io/oros-sounds/ambient/";
  var REC_MAX = 6e6;
  var rec = { on: false, index: null, idx: null, bufs: {}, busy: {}, bad: {} };
  function recCache() {
    try { return w.caches ? w.caches.open("oros-sounds") : Promise.resolve(null); } catch (e) { return Promise.resolve(null); }
  }
  function recFile(url, fresh) {
    return recCache().catch(function () { return null; }).then(function (c) {
      var net = function () {
        return w.fetch(url, { cache: "no-cache", credentials: "omit" }).then(function (r) {
          if (!r.ok) throw new Error("http " + r.status);
          if (c) c.put(url, r.clone()).catch(function () {});
          return r;
        });
      };
      if (!c) return net();
      return c.match(url).then(function (hit) {
        if (hit && !fresh) return hit;
        return hit ? net().catch(function () { return hit; }) : net();
      });
    });
  }
  // One entry of ambient/index.json, or null.
  function recClean(x) {
    if (!x || typeof x !== "object" || CHANNELS.indexOf(x.id) < 0) return null;
    if (typeof x.file !== "string" || !/^[a-z0-9][a-z0-9-]{0,39}\.(mp3|m4a)$/.test(x.file)) return null;
    if (!(x.bytes > 0 && x.bytes <= REC_MAX)) return null;
    var src = typeof x.src === "string" && /^https:\/\/commons\.wikimedia\.org\/wiki\/File:[^\s<>"]{1,250}$/.test(x.src) ? x.src : "";
    var lic = typeof x.lic === "string" ? x.lic.slice(0, 40) : "";
    if (!src || !/^(CC0 1\.0|Public domain)$/.test(lic)) return null;
    return { id: x.id, file: x.file, bytes: Math.floor(x.bytes), lic: lic, src: src,
             by: typeof x.by === "string" ? x.by.slice(0, 120) : "", title: typeof x.title === "string" ? x.title.slice(0, 120) : "",
             g: typeof x.g === "number" && x.g > 0 && x.g <= 4 ? x.g : 1 };
  }
  function recLoadIndex() {
    if (rec.idx) return rec.idx;
    rec.idx = recFile(REC_BASE + "index.json", true).then(function (r) { return r.json(); }).then(function (d) {
      var o = {};
      ((d && Array.isArray(d.sounds)) ? d.sounds : []).forEach(function (x) { var c = recClean(x); if (c && !o[c.id]) o[c.id] = c; });
      rec.index = o;
      emit("rec");
      return o;
    }, function () { rec.idx = null; return null; });
    return rec.idx;
  }
  function recWant(id) { return !!(rec.on && rec.bufs[id]); }
  // Fetch and decode the recording of a sound that is on (once).
  function recFetch(id) {
    if (!rec.on || rec.bufs[id] || rec.busy[id] || rec.bad[id] || !ctx) return;
    rec.busy[id] = 1;
    recLoadIndex().then(function (ix) {
      var e = ix && ix[id];
      if (!e) return null;
      return recFile(REC_BASE + e.file, false).then(function (r) { return r.arrayBuffer(); }).then(function (ab) {
        if (ab.byteLength > REC_MAX) throw new Error("too big");
        return new Promise(function (ok, no) { ctx.decodeAudioData(ab, ok, no); });
      }).then(function (buf) {
        rec.bufs[id] = buf;
        emit("rec");
        syncChannels();                              // the synthesis gives way to the recording
      });
    }).catch(function (e) {
      rec.bad[id] = 1;                               // this session keeps the synthesis
      try { console.warn("[orOS] mixer recording " + id + ": " + (e && e.message || e)); } catch (x) {}
    }).then(function () { delete rec.busy[id]; });
  }
  function recPrefOn() {
    try { var p = JSON.parse(w.localStorage.getItem("oros-mixer-prefs") || "null"); return !!(p && p.rec === 1); } catch (e) { return false; }
  }
  // A recording as a channel: a loop from a random point, nothing to tick.
  function recInstance(ctx, out, buf) {
    var src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(out);
    src.start(ctx.currentTime + 0.02, Math.random() * Math.max(0, buf.duration - 1));
    return { tick: function () {}, stop: function (at) { try { src.stop(at); } catch (e) {} } };
  }

  function startChannel(id) {
    var g = ctx.createGain();
    g.gain.value = 0;
    g.connect(master);
    var r = recWant(id);
    var inst = r ? recInstance(ctx, g, rec.bufs[id]) : BUILD[id](ctx, g, Math.random, { nc: cur.mix.nc });
    inst.rec = r;
    inst.rg = r && rec.index && rec.index[id] ? rec.index[id].g : 1;
    inst.out = g;
    inst.until = ctx.currentTime;
    inst.nc = cur.mix.nc;
    live[id] = inst;
    g.gain.setTargetAtTime(chanTarget(id), ctx.currentTime, 0.25);
    if (rec.on && !r) recFetch(id);
    inst.tick(inst.until, ctx.currentTime + 0.4);
    inst.until = ctx.currentTime + 0.4;
  }

  function stopChannel(id) {
    var inst = live[id];
    if (!inst) return;
    delete live[id];
    var now = ctx.currentTime;
    inst.out.gain.setTargetAtTime(0, now, 0.2);
    inst.stop(now + 1.5);
    w.setTimeout(function () { try { inst.out.disconnect(); } catch (e) {} }, 2000);
  }

  // The tone: rebuilt when its kind or pitch changes, level live.
  function toneGain(x) { return levelGain(x.v) * 0.25; }
  function startTone() {
    var g = ctx.createGain();
    g.gain.value = 0;
    g.connect(master);
    var oscs = toneNodes(ctx, g, cur.tone);
    g.gain.setTargetAtTime(toneGain(cur.tone), ctx.currentTime, 0.4);
    toneLive = { g: g, oscs: oscs, key: cur.tone.mode + ":" + cur.tone.beat + ":" + cur.tone.car };
  }
  // Works on an OfflineAudioContext too (selfTest "tone").
  function toneNodes(ctx, g, x) {
    var oscs = [];
    if (x.mode === "binaural") {
      var merge = ctx.createChannelMerger(2);
      [x.car - x.beat / 2, x.car + x.beat / 2].forEach(function (f, i) {
        var o = ctx.createOscillator();
        o.frequency.value = f;
        o.connect(merge, 0, i);
        o.start(0);
        oscs.push(o);
      });
      merge.connect(g);
    } else {
      var c = ctx.createOscillator(), am = ctx.createGain(), lfo = ctx.createOscillator();
      var sm = ctx.createBiquadFilter(), dep = ctx.createGain();
      c.frequency.value = x.car;
      am.gain.value = 0.5;
      lfo.type = "square";
      lfo.frequency.value = x.beat;
      sm.type = "lowpass";
      sm.frequency.value = Math.max(8, x.beat * 4);     // soft edges: no clicks
      dep.gain.value = 0.5;
      chain(lfo, sm, dep);
      dep.connect(am.gain);
      chain(c, am, g);
      c.start(0); lfo.start(0);
      oscs.push(c, lfo);
    }
    return oscs;
  }
  function stopTone() {
    var t0 = toneLive;
    if (!t0) return;
    toneLive = null;
    t0.g.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
    t0.oscs.forEach(function (o) { try { o.stop(ctx.currentTime + 1.5); } catch (e) {} });
    w.setTimeout(function () { try { t0.g.disconnect(); } catch (e) {} }, 2000);
  }
  function syncTone() {
    var x = cur.tone, key = x.mode + ":" + x.beat + ":" + x.car;
    if (toneLive && (!toneOn(x) || toneLive.key !== key)) stopTone();
    if (toneOn(x) && !toneLive) startTone();
    else if (toneLive) toneLive.g.gain.setTargetAtTime(toneGain(x), ctx.currentTime, 0.15);
  }

  // Bring the running channels in line with the mix.
  function syncChannels() {
    if (!ctx || !playing) return;
    syncTone();
    CHANNELS.forEach(function (id) {
      var on = cur.mix.ch[id].o === 1 && cur.mix.ch[id].v > 0;
      if (on && live[id] && id === "noise" && live[id].nc !== cur.mix.nc) stopChannel(id);
      if (on && live[id] && live[id].rec !== recWant(id)) stopChannel(id);   // M2: recording ⇄ synthesis
      if (on && !live[id]) startChannel(id);
      else if (!on && live[id]) stopChannel(id);
      else if (on) live[id].out.gain.setTargetAtTime(chanTarget(id), ctx.currentTime, 0.15);
    });
  }

  function schedule() {
    if (!ctx || !playing) return;
    var to = ctx.currentTime + 0.4;
    Object.keys(live).forEach(function (id) {
      var inst = live[id];
      if (inst.until < to) {
        try { inst.tick(Math.max(inst.until, ctx.currentTime), to); } catch (e) { console.error("[orOS] mixer " + id, e); }
        inst.until = to;
      }
    });
  }

  function tick() {
    if (playing && endAt) {
      var left = endAt - Date.now();
      if (left <= 0) { pause("timer"); emit("timer"); return; }
      if (left < FADE_MS + 1000) applyMaster(0.5);
    }
    emit("tick");
  }

  function take(o) {
    if (!o || typeof o !== "object") return;
    if (o.mix) cur.mix = copyMix(JSON.parse(JSON.stringify(o.mix)));
    if (o.vol !== undefined) cur.vol = clampInt(o.vol, 0, 100, cur.vol);
    if (o.mute !== undefined) cur.mute = o.mute ? 1 : 0;
    if (o.timer !== undefined) cur.timer = okTimer(o.timer);
    if (o.tone !== undefined) cur.tone = copyTone(o.tone);
    if (typeof o.label === "string") cur.label = o.label.slice(0, 60);
  }

  function play(o) {
    take(o);
    if (!anyOn(cur.mix) && !toneOn(cur.tone)) return "none";
    if (!ensureCtx()) return "noaudio";
    playing = true;
    active = true;
    if (ctx.state === "suspended" && ctx.resume) ctx.resume();
    // M4: until = an exact end (ms) from Time's Pomodoro or an Automations step
    if (o && typeof o.until === "number" && isFinite(o.until) && o.until > Date.now() && o.until < Date.now() + 720 * 60000) {
      endAt = Math.floor(o.until);
      cur.timer = 0;
    } else if (cur.timer && !endAt) endAt = Date.now() + cur.timer * 60000;
    by = o && typeof o.by === "string" ? o.by.slice(0, 20) : "";
    rec.on = o && typeof o.rec === "boolean" ? o.rec : recPrefOn();   // M2: the app says it; others go by its prefs
    syncChannels();
    applyMaster(0.6);                                // M3: about 2 s fade in
    w.clearInterval(schedTimer);
    schedTimer = w.setInterval(schedule, 100);
    w.clearInterval(tickTimer);
    tickTimer = w.setInterval(tick, 1000);
    mediaSession();
    emit("play");
    return "ok";
  }

  function pause(reason) {
    if (!playing) return;
    playing = false;
    endAt = 0;
    w.clearInterval(schedTimer); schedTimer = null;
    w.clearInterval(tickTimer); tickTimer = null;
    if (ctx) {
      applyMaster(0.35);                             // M3: about 1.5 s fade out
      var c = ctx;
      w.setTimeout(function () {
        if (playing || c !== ctx) return;
        Object.keys(live).forEach(stopChannel);
        stopTone();
        if (c.suspend) c.suspend();
      }, 2000);
    }
    mediaSession();
    if (reason !== "timer") emit("pause");
  }

  function mediaSession() {
    try {
      var ms = w.navigator.mediaSession;
      if (!ms || typeof w.MediaMetadata !== "function") return;
      ms.metadata = new w.MediaMetadata({ title: cur.label || "Sound Mixer", artist: "orOS · Sound Mixer" });
      ms.setActionHandler("play", function () { play(); });
      ms.setActionHandler("pause", function () { pause(); });
      ms.playbackState = playing ? "playing" : "paused";
    } catch (e) {}
  }

  // ---------- 4. Host ----------
  w.__orosMixerHost = {
    ver: 1,
    CHANNELS: CHANNELS.slice(),
    play: play,
    pause: function (reason) { pause(typeof reason === "string" ? reason : ""); },
    toggle: function () { if (playing) pause(); else play(); },
    // M4 breathing guide: a soft cue, "in" (rising), "out" (falling) or
    // "hold" (a short low note), at a level of its own (0–100).
    cue: function (kind, level) {
      if (!ensureCtx()) return false;
      if (ctx.state === "suspended" && ctx.resume) ctx.resume();
      var g = levelGain(clampInt(level, 0, 100, 40)) * 0.3;
      if (!(g > 0)) return true;
      var out = ctx.createGain();
      out.gain.value = g;
      out.connect(ctx.destination);
      var at = ctx.currentTime + 0.02;
      if (kind === "in") tone(ctx, out, at, { f0: 330, f1: 440, d: 0.9, peak: 0.5, a: 0.25 });
      else if (kind === "out") tone(ctx, out, at, { f0: 440, f1: 330, d: 0.9, peak: 0.5, a: 0.25 });
      else tone(ctx, out, at, { f0: 294, d: 0.35, peak: 0.35, a: 0.05 });
      w.setTimeout(function () { try { out.disconnect(); } catch (e) {} }, 2000);
      return true;
    },
    stop: function () { pause(); active = false; emit("change"); },
    // M2: recordings on or off (the app also keeps it in its prefs).
    setRec: function (on) {
      rec.on = !!on;
      if (rec.on) { rec.bad = {}; recLoadIndex(); }
      syncChannels();
      emit("rec");
    },
    // M2: what recordings exist and which are ready (plain JSON).
    recInfo: function () {
      if (rec.on && !rec.index) recLoadIndex();
      var ix = rec.index || {}, list = Object.keys(ix).map(function (k) { var e = ix[k]; return { id: e.id, bytes: e.bytes, lic: e.lic, src: e.src, by: e.by, title: e.title }; });
      return { on: rec.on, known: !!rec.index, list: list, ready: Object.keys(rec.bufs), busy: Object.keys(rec.busy) };
    },
    recClean: recClean,
    update: function (o) {
      take(o);
      if (o && (o.mix || o.tone)) {
        syncChannels();
        if (playing && !anyOn(cur.mix) && !toneOn(cur.tone)) pause();
      }
      applyMaster(0.08);
      if (o && o.label !== undefined) mediaSession();
      emit("change");
    },
    setTimer: function (minutes) {
      take({ timer: minutes });
      endAt = (playing && cur.timer) ? Date.now() + cur.timer * 60000 : 0;
      applyMaster(0.3);
      emit("change");
    },
    state: function () {
      return { active: active, playing: playing, endAt: endAt, mix: JSON.parse(JSON.stringify(cur.mix)),
               vol: cur.vol, mute: cur.mute, timer: cur.timer, label: cur.label, tone: copyTone(cur.tone), by: by };
    },
    subscribe: function (fn) {
      if (typeof fn !== "function") return function () {};
      subs.push(fn);
      return function () { var i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); };
    },
    // Renders one channel offline and reports its level (harness).
    selfTest: function (id, seconds, nc) {
      var O = w.OfflineAudioContext || w.webkitOfflineAudioContext;
      var tone = id === "tone" ? copyTone(nc) : null;     // selfTest("tone", s, { mode, beat, car, v })
      if (!O || (!BUILD[id] && !tone)) return Promise.resolve(null);
      var sr = 22050, oc = new O(2, Math.floor(sr * seconds), sr);
      var g = oc.createGain();
      g.connect(oc.destination);
      if (tone) { g.gain.value = toneGain(tone); toneNodes(oc, g, tone); }
      else BUILD[id](oc, g, Math.random, { nc: nc || "pink" }).tick(0, seconds);
      return oc.startRendering().then(function (buf) {
        var sum = 0, peak = 0, nan = 0, n = 0, lr = 0;
        if (buf.numberOfChannels === 2) {                // how different the ears are
          var L = buf.getChannelData(0), R = buf.getChannelData(1);
          for (var k = 0; k < L.length; k++) lr += Math.abs(L[k] - R[k]);
          lr /= Math.max(1, L.length);
        }
        for (var c = 0; c < buf.numberOfChannels; c++) {
          var d = buf.getChannelData(c);
          for (var i = 0; i < d.length; i++) {
            var v = d[i];
            if (v !== v) { nan++; continue; }
            sum += v * v; n++;
            if (Math.abs(v) > peak) peak = Math.abs(v);
          }
        }
        return { rms: Math.sqrt(sum / Math.max(1, n)), peak: peak, nan: nan, lr: lr };
      });
    }
  };
})(window);
