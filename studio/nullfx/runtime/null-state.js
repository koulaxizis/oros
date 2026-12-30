// NULL JSFX state conversion (MIT License): the state a plugin saves beyond its sliders, between
// the web runtime's form (Effect.getState() / chain.getState(uid): the JSFX's @serialize numbers,
// single precision) and the DPF state keys the CLAP and VST3 save (web/STATE_FORMATS.md 3, 7).
// Pure functions, plain ES5, no dependencies; UMD: globalThis.NULLState or require().
//
//   NULLState.toDpf(id, stateArray[, opts]) -> { key: value, ... } or null
//   NULLState.fromDpf(id, { key: value, ... }) -> stateArray or null
//   NULLState.ids -> the plugins it knows
//
// null means "nothing to carry": an unknown plugin, nothing learnt, or a state it cannot read.
// toDpf leaves out a key it has nothing for, so a host keeps that key as it is.
// opts.noisefile: Noise Reduction's Noise File path, which only the page knows (the JSFX keeps
// a position in its folder's listing, not a path).
(function (g) {
  "use strict";

  var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

  // base64 as native/plugins/noise_reduction/NoiseFile.hpp writes and reads it
  function b64encode(bytes) {
    var s = "", n = bytes.length;
    for (var i = 0; i < n; i += 3) {
      var v = bytes[i] << 16 | (i + 1 < n ? bytes[i + 1] << 8 : 0) | (i + 2 < n ? bytes[i + 2] : 0);
      s += B64.charAt(v >> 18 & 63) + B64.charAt(v >> 12 & 63) +
        (i + 1 < n ? B64.charAt(v >> 6 & 63) : "=") + (i + 2 < n ? B64.charAt(v & 63) : "=");
    }
    return s;
  }
  function b64decode(s) {
    var out = [], acc = 0, bits = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (c === "=" || c === "\n" || c === "\r" || c === " ") continue;
      var v = B64.indexOf(c);
      if (v < 0) return null;
      acc = (acc << 6 | v) & 0xFFFFFF;
      bits += 6;
      if (bits >= 8) { bits -= 8; out.push(acc >> bits & 0xFF); }
    }
    return new Uint8Array(out);
  }

  // little-endian float32 blobs
  function blob(n) { var b = new Uint8Array(n); return { b: b, v: new DataView(b.buffer) }; }
  function putF(o, at, x) { o.v.setFloat32(at, +x || 0, true); }
  function getF(v, at) { return v.getFloat32(at, true); }
  function finite(x) { return typeof x === "number" && isFinite(x); }
  function num(a, i) { var x = +a[i]; return finite(x) ? x : 0; }
  function clampInt(x, lo, hi) { x = Math.trunc ? Math.trunc(x) : (x < 0 ? Math.ceil(x) : Math.floor(x)); return Math.max(lo, Math.min(hi, x)); }

  var NB = 1025;           // bins of Noise Reduction's and Room Tone's 2048-point FFT
  var MARK = 1312;         // @serialize mark of Noise Reduction and Room Tone
  var DM_TRACKS = 10, DM_STEPS = 16, DM_PATTERN = DM_TRACKS * DM_STEPS + DM_TRACKS, DM_SONG = 16, DM_SECTIONS = 8;
  var DM_STEPSTATE = 2 * DM_TRACKS * DM_STEPS + DM_TRACKS; // Drum Machine "steps" (4.8)
  // options of the Pattern slider (Off, User, the factory patterns): a song section is one of
  // them (0 = End); native nulldrum::kNumPatternOptions, web/test/state_check.js checks the slider
  var DM_PATTERNS = 51;
  var SE_MARK = 1313, SE_MAX = 256;
  var SM_MARK = 7351, SM_MAX = 4096;
  var RF_MARK = 1314, RF_N = 160;
  var PM_N = 576, PM_MAX = 262143;

  var conv = {
    // JSFX: 1312, 1, source (0 none, 1 file, 2 Learn), rate, length, Use Noise File, cut, then NB
    // averages (only with a source). Native "noiseprofile": base64 of version 1, source, gate,
    // cut (bytes), rate, length, NB averages (float32 LE); "" = none (NoiseFile.hpp).
    noise_reduction: {
      keys: ["noisefile", "noiseprofile"],
      toDpf: function (a, opts) {
        if (!a || a.length < 7 || +a[0] !== MARK || +a[1] !== 1) return null;
        var out = {}, src = num(a, 2), sr = num(a, 3);
        if (opts && typeof opts.noisefile === "string") out.noisefile = opts.noisefile;
        if (src < 1 || src > 2 || !(sr > 0) || a.length < 7 + NB) { out.noiseprofile = ""; return out; }
        var o = blob(12 + 4 * NB);
        o.b[0] = 1; o.b[1] = src; o.b[2] = num(a, 5) >= 0.5 ? 1 : 0; o.b[3] = num(a, 6) >= 0.5 ? 1 : 0;
        putF(o, 4, sr); putF(o, 8, num(a, 4));
        for (var k = 0; k < NB; k++) putF(o, 12 + 4 * k, num(a, 7 + k));
        out.noiseprofile = b64encode(o.b);
        return out;
      },
      fromDpf: function (st) {
        var s = st && st.noiseprofile;
        if (typeof s !== "string" || !s) return null;
        var b = b64decode(s);
        if (!b || b.length !== 12 + 4 * NB || b[0] !== 1 || b[1] < 1 || b[1] > 2) return null;
        var v = new DataView(b.buffer), sr = getF(v, 4), len = getF(v, 8);
        if (!(sr > 0) || !finite(sr) || !finite(len)) return null;
        var a = [MARK, 1, b[1], sr, len, b[2] ? 1 : 0, b[3] ? 1 : 0];
        for (var k = 0; k < NB; k++) {
          var x = getF(v, 12 + 4 * k);
          if (!finite(x) || x < 0) return null;
          a.push(x);
        }
        return a;
      }
    },

    // JSFX: version (1, 2 or 3), the User pattern (170: 10 tracks x 16 steps, then 10 lengths),
    // then with version 2 the song (8 sections, then 8 bar counts), with version 3 (4.8) the
    // step conditions (160, 0..10), ratchets (160, 0..3) and track speeds (10, 0..3). Native
    // "pattern", "song" and "steps": the same integers separated by spaces (drum_machine/Plugin.cpp
    // encode, decode, decodeSong, decodeSteps).
    drum_machine: {
      keys: ["pattern", "song", "steps"],
      toDpf: function (a) {
        if (!a || a.length < 1 + DM_PATTERN) return null;
        var ver = num(a, 0), p = [], k;
        if (ver < 1) return null;
        for (k = 0; k < DM_PATTERN; k++)
          p.push(k >= DM_TRACKS * DM_STEPS ? clampInt(num(a, 1 + k), 1, 16) : clampInt(num(a, 1 + k), 0, 5));
        var out = { pattern: p.join(" ") };
        if (ver >= 2 && a.length >= 1 + DM_PATTERN + DM_SONG) {
          var s = [];
          for (k = 0; k < DM_SONG; k++)
            s.push(k >= DM_SECTIONS ? clampInt(num(a, 1 + DM_PATTERN + k), 1, 16) : clampInt(num(a, 1 + DM_PATTERN + k), 0, DM_PATTERNS - 1));
          out.song = s.join(" ");
          if (ver >= 3 && a.length >= 1 + DM_PATTERN + DM_SONG + DM_STEPSTATE) {
            var q = [];
            for (k = 0; k < DM_STEPSTATE; k++)
              q.push(clampInt(num(a, 1 + DM_PATTERN + DM_SONG + k), 0, k < DM_TRACKS * DM_STEPS ? 10 : 3));
            out.steps = q.join(" ");
          }
        }
        return out;
      },
      fromDpf: function (st) {
        var p = ints(st && st.pattern, DM_PATTERN);
        if (!p) return null;
        for (var k = 0; k < DM_PATTERN; k++)
          p[k] = k >= DM_TRACKS * DM_STEPS ? Math.max(1, Math.min(16, p[k])) : Math.max(0, Math.min(5, p[k]));
        var s = ints(st.song, DM_SONG);
        if (!s) return [1].concat(p);
        for (k = 0; k < DM_SONG; k++)
          s[k] = k >= DM_SECTIONS ? Math.max(1, Math.min(16, s[k])) : Math.max(0, Math.min(DM_PATTERNS - 1, s[k]));
        var q = ints(st.steps, DM_STEPSTATE);
        if (!q) return [2].concat(p, s);
        for (k = 0; k < DM_STEPSTATE; k++)
          q[k] = Math.max(0, Math.min(k < DM_TRACKS * DM_STEPS ? 10 : 3, q[k]));
        return [3].concat(p, s, q);
      }
    },

    // JSFX: 1312, 1, rate, frames learnt (0 = none), then 4 x NB sums (power L, power R, cross
    // real, cross imaginary) only with frames. Native "roomtoneprofile": base64 of version 1,
    // three zero bytes, rate, frames, 4 x NB sums (float32 LE); "" = none (RoomToneState.hpp).
    room_tone: {
      keys: ["roomtoneprofile"],
      toDpf: function (a) {
        if (!a || a.length < 4 || +a[0] !== MARK || +a[1] !== 1) return null;
        var sr = num(a, 2), cnt = num(a, 3);
        if (!(sr > 0) || !(cnt >= 1) || a.length < 4 + 4 * NB) return { roomtoneprofile: "" };
        var o = blob(12 + 16 * NB);
        o.b[0] = 1;
        putF(o, 4, sr); putF(o, 8, cnt);
        for (var k = 0; k < 4 * NB; k++) putF(o, 12 + 4 * k, num(a, 4 + k));
        return { roomtoneprofile: b64encode(o.b) };
      },
      fromDpf: function (st) {
        var s = st && st.roomtoneprofile;
        if (typeof s !== "string" || !s) return null;
        var b = b64decode(s);
        if (!b || b.length !== 12 + 16 * NB || b[0] !== 1) return null;
        var v = new DataView(b.buffer), sr = getF(v, 4), cnt = getF(v, 8);
        if (!(sr > 0) || !finite(sr) || !(cnt >= 1) || !finite(cnt)) return null;
        var a = [MARK, 1, sr, cnt];
        for (var k = 0; k < 4 * NB; k++) {
          var x = getF(v, 12 + 4 * k);
          if (!finite(x)) return null;
          a.push(x);
        }
        return a;
      }
    },

    // JSFX (after 4.3): 7351, 1, length, then one value per byte (UTF-8) of the full path of a
    // file dropped on the GFX (0 = none: the Sample File slider plays). Native "sample": the path.
    // No dropped path means nothing to carry: the file slider has no native counterpart.
    sampler: {
      keys: ["sample"],
      toDpf: function (a) {
        if (!a || a.length < 3 || +a[0] !== SM_MARK || +a[1] !== 1) return null;
        var n = Math.floor(num(a, 2));
        if (n < 1 || n > SM_MAX || a.length < 3 + n) return null;
        var b = new Uint8Array(n);
        for (var i = 0; i < n; i++) b[i] = clampInt(num(a, 3 + i), 0, 255);
        return { sample: utf8decode(b) };
      },
      fromDpf: function (st) {
        var s = st && st.sample;
        if (typeof s !== "string") return null;
        var b = utf8encode(s);
        if (b.length > SM_MAX) return null;
        return [SM_MARK, 1, b.length].concat(Array.prototype.slice.call(b));
      }
    },

    // (4.5) JSFX: 1314, 1, whether there are edits, then 32 each of plays, degree, velocity draw
    // (thousandths), accent, tie. Native "pattern": the same as integers separated by spaces,
    // "1 <has> ..." (RiffDSP.hpp encodeEdits); "" = none.
    riff: {
      keys: ["pattern"],
      toDpf: function (a) {
        if (!a || a.length < 3 + RF_N || +a[0] !== RF_MARK || +a[1] !== 1) return null;
        var o = ["1", num(a, 2) >= 0.5 ? "1" : "0"];
        for (var i = 0; i < RF_N; i++) o.push(String(Math.floor(num(a, 3 + i) + 0.5)));
        return { pattern: o.join(" ") };
      },
      fromDpf: function (st) {
        var s = st && st.pattern;
        if (typeof s !== "string") return null;
        if (s.trim() === "") return [RF_MARK, 1, 0].concat(new Array(RF_N).fill(0));
        var v = ints(s, RF_N + 2);
        if (!v || v[0] !== 1) return null;
        var a = [RF_MARK, 1, v[1] !== 0 ? 1 : 0];
        for (var i = 0; i < RF_N; i++) {
          var x = v[2 + i], k = i >> 5;
          a.push(k === 1 ? clampInt(x, 0, 63) : k === 2 ? clampInt(x, 0, 1000) : x !== 0 ? 1 : 0);
        }
        return a;
      }
    },

    // JSFX: version 1, then patterns A and B, 32 steps of 9 each (count, then up to 8 notes as
    // note + 128 x velocity + 16384 x channel). Native "patterns": "1" and the same 576 numbers
    // as integers separated by spaces (PatternMorphSliders.hpp encode/decode).
    pattern_morph: {
      keys: ["patterns"],
      toDpf: function (a) {
        if (!a || a.length < 1 + PM_N || +a[0] !== 1) return null;
        var o = ["1"];
        for (var i = 0; i < PM_N; i++) o.push(String(clampInt(num(a, 1 + i) + 0.5, 0, PM_MAX)));
        return { patterns: o.join(" ") };
      },
      fromDpf: function (st) {
        var v = ints(st && st.patterns, PM_N + 1);
        if (!v || v[0] !== 1) return null;
        for (var i = 0; i < PM_N; i++) {
          if (v[1 + i] < 0 || v[1 + i] > PM_MAX) return null;
          if (i % 9 === 0 && v[1 + i] > 8) return null;
        }
        return v;
      }
    },

    // JSFX: 1313, 1, count, then per edit a and b each as whole seconds plus the fraction, lo, hi,
    // g. Native "edits": "a b lo hi g;" per edit (SpectralEditPlugin.hpp encodeEdits, %.17g;
    // here the shortest text that reads back as the same double).
    spectral_edit: {
      keys: ["edits"],
      toDpf: function (a) {
        if (!a || a.length < 3 || +a[0] !== SE_MARK || +a[1] !== 1) return null;
        var n = Math.max(0, Math.min(SE_MAX, Math.floor(num(a, 2) + 0.5))), s = "";
        for (var i = 0; i < n && 3 + 7 * i + 6 < a.length; i++) {
          var p = 3 + 7 * i;
          s += [num(a, p) + num(a, p + 1), num(a, p + 2) + num(a, p + 3), num(a, p + 4), num(a, p + 5), num(a, p + 6)]
            .map(String).join(" ") + ";";
        }
        return { edits: s };
      },
      fromDpf: function (st) {
        var s = st && st.edits;
        if (typeof s !== "string") return null;
        var e = [], m, re = /^[ ;]*([^ ;]+) +([^ ;]+) +([^ ;]+) +([^ ;]+) +([^ ;]+)/;
        while (e.length < SE_MAX && (m = re.exec(s))) {
          var v = [+m[1], +m[2], +m[3], +m[4], +m[5]];
          if (!v.every(finite)) break;
          e.push(v);
          s = s.slice(m[0].length);
        }
        var a = [SE_MARK, 1, e.length];
        e.forEach(function (x) {
          var wa = Math.floor(x[0]), wb = Math.floor(x[1]);
          a.push(Math.fround(wa), Math.fround(x[0] - wa), Math.fround(wb), Math.fround(x[1] - wb),
            Math.fround(x[2]), Math.fround(x[3]), Math.fround(x[4]));
        });
        return a;
      }
    }
  };

  // UTF-8 without TextEncoder, so it also runs in an AudioWorklet scope or an old browser
  function utf8encode(s) {
    var out = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0xD800 && c < 0xDC00 && i + 1 < s.length) {
        var d = s.charCodeAt(i + 1);
        if (d >= 0xDC00 && d < 0xE000) { c = 0x10000 + ((c - 0xD800) << 10) + (d - 0xDC00); i++; }
      }
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | c >> 6, 0x80 | c & 63);
      else if (c < 0x10000) out.push(0xE0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63);
      else out.push(0xF0 | c >> 18, 0x80 | c >> 12 & 63, 0x80 | c >> 6 & 63, 0x80 | c & 63);
    }
    return new Uint8Array(out);
  }
  function utf8decode(b) {
    var s = "";
    for (var i = 0; i < b.length;) {
      var c = b[i++], n = c >= 0xF0 ? 3 : c >= 0xE0 ? 2 : c >= 0xC0 ? 1 : 0;
      if (n) c &= 0x3F >> n;
      while (n-- > 0 && i < b.length) c = c << 6 | b[i++] & 63;
      s += c >= 0x10000 ? String.fromCharCode(0xD800 + (c - 0x10000 >> 10), 0xDC00 + (c - 0x10000 & 1023)) : String.fromCharCode(c);
    }
    return s;
  }

  // n integers separated by spaces, as strtol reads them, or null
  function ints(s, n) {
    if (typeof s !== "string") return null;
    var t = s.trim().split(/\s+/), out = [];
    if (t.length < n) return null;
    for (var i = 0; i < n; i++) {
      var x = parseInt(t[i], 10);
      if (!finite(x)) return null;
      out.push(x);
    }
    return out;
  }

  var NULLState = {
    ids: Object.keys(conv),
    keys: function (id) { return conv[id] ? conv[id].keys.slice() : null; },
    toDpf: function (id, arr, opts) { return conv[id] ? conv[id].toDpf(arr, opts) : null; },
    fromDpf: function (id, st) { return conv[id] && st ? conv[id].fromDpf(st) : null; }
  };

  if (typeof module !== "undefined" && module.exports) module.exports = NULLState;
  else g.NULLState = NULLState;
})(typeof globalThis !== "undefined" ? globalThis : this);
