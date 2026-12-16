// ============================================================
// NULL JSFX - SFZ to NULL sample set (format 2), for NULL Sample Keys
// Copyright (C) 2026 Christos Koulaxizis / NULL JSFX
// SPDX-License-Identifier: MIT
//
// Turns an SFZ instrument into a set Sample Keys plays in every form (JSFX, GFX, VST3/CLAP/
// LV2, the web runtime): one stereo float WAV with every sample and a map (.txt, numbers only)
// of its zones. No NULL plugin reads .sfz itself: the conversion happens once, here, so every
// form reads the same numbers and the same audio (the format: FORMAT.md of null-jsfx-sounds,
// "format 2").
//
//   - parse(text): an .sfz file -> { regions, warnings }, with the rules of orOS Studio's
//     studio/sfz.js (headers <control> <global> <master> <group> <region>, // and /* */
//     comments, note names, default_path, note_offset/octave_offset; the opcodes it plays;
//     anything else is listed once in warnings and ignored; #include and #define are not
//     followed).
//   - samplePath(p): a sample's path inside the instrument's folder, or null when it would
//     leave it.
//   - samples(regions): the sample files an instrument needs, once each.
//   - build(regions, buffers, opts): the set. buffers: { path: { channels, srate, data } }
//     (data interleaved, -1..1). opts: rate (44100), audio (the audio file's path inside
//     null_jsfx_keys, e.g. "studio/piano.wav"). Returns { audio: Float32Array (stereo,
//     interleaved), frames, rate, map: [numbers], text: the .txt, zones, warnings }.
//   - wav(audio, rate): the audio as a 32-bit float stereo WAV (Uint8Array).
// Works in a browser (window.NULLSfz) and in node (require).
// ============================================================
(function (root) {
  "use strict";

  var FORMAT = 2;
  var ZONE_VALUES = 29;
  var MAX_ZONES = 1024;
  // the JSFX memory of Sample Keys for the notes: 33554432 - 65536 - 16 values, stereo
  var MAX_FRAMES = Math.floor((33554432 - 65536 - 16) / 2);
  var MAX_PATH = 240;
  var NOTES = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
  var KNOWN = {
    sample: 1, lokey: 1, hikey: 1, key: 1, pitch_keycenter: 1, lovel: 1, hivel: 1, volume: 1, pan: 1, tune: 1,
    transpose: 1, pitch_keytrack: 1, amp_veltrack: 1, offset: 1, ampeg_attack: 1, ampeg_hold: 1, ampeg_decay: 1,
    ampeg_sustain: 1, ampeg_release: 1, ampeg_delay: 1, loop_mode: 1, loopmode: 1, loop_start: 1, loopstart: 1,
    loop_end: 1, loopend: 1, trigger: 1, seq_length: 1, seq_position: 1, lorand: 1, hirand: 1, group: 1, off_by: 1,
    default_path: 1, note_offset: 1, octave_offset: 1,
    // labels and hints that change nothing in the sound
    group_label: 1, region_label: 1, sw_label: 1, ampeg_dynamic: 1, label_cc: 1, set_cc: 1
  };
  var LOOP_MODES = { "": 0, one_shot: 1, loop_continuous: 2, loop_sustain: 3 };

  function note(v) {
    if (v == null) return NaN;
    var s = String(v).trim().toLowerCase();
    if (/^-?\d+$/.test(s)) return +s;
    var m = /^([a-g])([#b]?)(-?\d+)$/.exec(s);
    if (!m) return NaN;
    return (+m[3] + 1) * 12 + NOTES[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
  }
  function num(v, d) { var n = parseFloat(v); return isFinite(n) ? n : d; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function strip(text) {
    return String(text || "").replace(/\r/g, "").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|\s)\/\/.*$/gm, "$1");
  }
  // headers and key=value pairs; a value runs to the next opcode or header (a sample name may
  // hold spaces)
  function tokens(text) {
    var out = [], s = strip(text), re = /<(\w+)>|([A-Za-z][A-Za-z0-9_]*)=/g, m, last = null;
    while ((m = re.exec(s))) {
      if (last) { last.value = s.slice(last.end, m.index).trim(); out.push(last); last = null; }
      if (m[1]) out.push({ header: m[1].toLowerCase() });
      else last = { key: m[2].toLowerCase(), end: re.lastIndex };
    }
    if (last) { last.value = s.slice(last.end).trim(); out.push(last); }
    return out;
  }

  function samplePath(p) {
    var s = String(p || "").replace(/\\/g, "/").trim(), parts = [];
    if (!s || s.charAt(0) === "/" || /^[a-z]+:/i.test(s)) return null;
    var bad = s.split("/").some(function (x) {
      if (x === "" || x === ".") return false;
      if (x !== "..") { parts.push(x); return false; }
      return !parts.pop();
    });
    return bad || !parts.length ? null : parts.join("/");
  }

  function region(o, ctl, warn) {
    var off = num(ctl.note_offset, 0) + 12 * num(ctl.octave_offset, 0);
    var r = {}, lo, hi;
    if (!o.sample) return null;
    var path = samplePath((ctl.default_path || "").replace(/\\/g, "/") + (o.sample || ""));
    if (!path) { warn("path", o.sample); return null; }
    r.sample = path;
    if (o.key != null) lo = hi = note(o.key);
    lo = o.lokey != null ? note(o.lokey) : lo;
    hi = o.hikey != null ? note(o.hikey) : hi;
    r.lokey = clamp(isNaN(lo) || lo == null ? 0 : lo + off, 0, 127);
    r.hikey = clamp(isNaN(hi) || hi == null ? 127 : hi + off, 0, 127);
    var kc = o.pitch_keycenter != null ? note(o.pitch_keycenter) : o.key != null ? note(o.key) : 60;
    r.center = isNaN(kc) ? 60 : kc + off;
    r.lovel = clamp(Math.round(num(o.lovel, 0)), 0, 127);
    r.hivel = clamp(Math.round(num(o.hivel, 127)), 0, 127);
    r.volume = clamp(num(o.volume, 0), -144, 48);
    r.pan = clamp(num(o.pan, 0), -100, 100);
    r.tune = clamp(num(o.tune, 0), -9600, 9600) + 100 * clamp(Math.round(num(o.transpose, 0)), -127, 127);
    r.keytrack = clamp(num(o.pitch_keytrack, 100), -1200, 1200);
    r.veltrack = clamp(num(o.amp_veltrack, 100), -100, 100);
    r.offset = Math.max(0, Math.round(num(o.offset, 0)));
    r.delay = clamp(num(o.ampeg_delay, 0), 0, 100);
    r.attack = clamp(num(o.ampeg_attack, 0), 0, 100);
    r.hold = clamp(num(o.ampeg_hold, 0), 0, 100);
    r.decay = clamp(num(o.ampeg_decay, 0), 0, 100);
    r.sustain = clamp(num(o.ampeg_sustain, 100), 0, 100) / 100;
    r.release = clamp(num(o.ampeg_release, 0.001), 0.001, 100);
    var lm = String(o.loop_mode || o.loopmode || "").toLowerCase();
    r.loop = lm === "loop_continuous" || lm === "loop_sustain" ? lm : lm === "one_shot" ? "one_shot" : "";
    var ls = o.loop_start != null ? o.loop_start : o.loopstart, le = o.loop_end != null ? o.loop_end : o.loopend;
    if (r.loop && r.loop !== "one_shot") {
      r.loopStart = Math.max(0, Math.round(num(ls, 0)));
      r.loopEnd = Math.max(0, Math.round(num(le, 0)));
    }
    var tr = String(o.trigger || "attack").toLowerCase();
    if (tr !== "attack" && tr !== "release") { warn("trigger", tr); return null; }
    r.trigger = tr;
    r.seqLength = Math.max(1, Math.round(num(o.seq_length, 1)));
    r.seqPos = Math.max(1, Math.round(num(o.seq_position, 1)));
    r.lorand = clamp(num(o.lorand, 0), 0, 1);
    r.hirand = clamp(num(o.hirand, 1), 0, 1);
    if (o.group != null) r.group = Math.round(num(o.group, 0));
    if (o.off_by != null) r.offBy = Math.round(num(o.off_by, 0));
    if (r.lokey > r.hikey || r.lovel > r.hivel) return null;
    return r;
  }

  function parse(text) {
    var lv = { control: {}, global: {}, master: {}, group: {} }, raw = [], where = null, cur = null;
    var warnings = [], seen = {};
    function warn(k, v) {
      var key = k + ":" + v;
      if (seen[key] || warnings.length >= 50) return;
      seen[key] = 1;
      warnings.push(k === "path" ? "sample outside the folder: " + v : k === "trigger" ? "trigger=" + v + " not played" :
        k === "header" ? "<" + v + "> ignored" : k + " ignored");
    }
    tokens(text).forEach(function (t) {
      if (t.header) {
        where = t.header;
        if (where === "region") {
          cur = {};
          for (var k in lv.global) cur[k] = lv.global[k];
          for (k in lv.master) cur[k] = lv.master[k];
          for (k in lv.group) cur[k] = lv.group[k];
          raw.push({ o: cur, ctl: Object.assign({}, lv.control) });
          return;
        }
        cur = null;
        if (where === "global") { lv.global = {}; lv.master = {}; lv.group = {}; }
        else if (where === "master") { lv.master = {}; lv.group = {}; }
        else if (where === "group") lv.group = {};
        else if (where === "control") lv.control = {};
        else warn("header", where);
        return;
      }
      if (!KNOWN[t.key]) warn(t.key);
      if (where === "region" && cur) cur[t.key] = t.value;
      else if (lv[where]) lv[where][t.key] = t.value;
    });
    var regions = [];
    raw.forEach(function (x) {
      if (regions.length >= MAX_ZONES) return;
      var r = region(x.o, x.ctl, warn);
      if (r) regions.push(r);
    });
    if (raw.length > MAX_ZONES) warnings.push("only the first " + MAX_ZONES + " regions");
    return { regions: regions, warnings: warnings };
  }

  function samples(regions) {
    var seen = {}, out = [];
    regions.forEach(function (r) { if (!seen[r.sample]) { seen[r.sample] = 1; out.push(r.sample); } });
    return out;
  }

  // ---------- resampling ----------
  // windowed sinc (Blackman, 32 zero crossings each side, cut at the lower Nyquist); one
  // channel of interleaved data -> a Float64Array at the new rate
  var HALF = 32;
  function resampleChannel(data, ch, c, n, from, to) {
    var ratio = to / from, m = Math.max(1, Math.round(n * ratio)), out = new Float64Array(m);
    var fc = Math.min(1, ratio), i, k, t, x, w, sum, j0, j1, d;
    for (i = 0; i < m; i++) {
      t = i / ratio;
      j0 = Math.ceil(t - HALF / fc);
      j1 = Math.floor(t + HALF / fc);
      sum = 0;
      for (k = j0; k <= j1; k++) {
        if (k < 0 || k >= n) continue;
        d = t - k;
        x = d * fc;
        w = 0.42 + 0.5 * Math.cos(Math.PI * x / HALF) + 0.08 * Math.cos(2 * Math.PI * x / HALF);
        if (x === 0) sum += data[k * ch + c] * fc;
        else sum += data[k * ch + c] * fc * Math.sin(Math.PI * x) / (Math.PI * x) * w;
      }
      out[i] = sum;
    }
    return out;
  }
  // a buffer as stereo at the set's rate: [left, right] (mono on both, more channels: the first two)
  function stereoAt(buf, rate) {
    var ch = Math.max(1, buf.channels | 0), n = Math.floor(buf.data.length / ch), l, r;
    if (buf.srate === rate) {
      l = new Float64Array(n); r = new Float64Array(n);
      for (var i = 0; i < n; i++) { l[i] = buf.data[i * ch]; r[i] = buf.data[i * ch + (ch > 1 ? 1 : 0)]; }
      return [l, r];
    }
    l = resampleChannel(buf.data, ch, 0, n, buf.srate, rate);
    r = ch > 1 ? resampleChannel(buf.data, ch, 1, n, buf.srate, rate) : l;
    return [l, r];
  }

  // the first frame of sound, as orOS Studio's sfz.js lead(): leading samples that are all
  // but zero (encoder padding) are skipped, at most 0.1 s; at the source rate
  function lead(buf) {
    var ch = Math.max(1, buf.channels | 0), len = Math.floor(buf.data.length / ch);
    var n = Math.min(len, Math.round(buf.srate * 0.1)), first = n, c, i, d;
    for (c = 0; c < ch; c++)
      for (i = 0; i < first; i++) { d = buf.data[i * ch + c]; if (d > 1e-5 || d < -1e-5) { first = i; break; } }
    return first >= n ? 0 : first;
  }

  // ---------- the set ----------
  // a number as the map writes it: at most 6 decimals, no exponent
  function fmt(v) {
    if (!isFinite(v)) v = 0;
    var s = (Math.round(v * 1e6) / 1e6).toFixed(6).replace(/\.?0+$/, "");
    return s === "-0" ? "0" : s;
  }
  function utf8(s) {
    var out = [], b = unescape(encodeURIComponent(s));
    for (var i = 0; i < b.length; i++) out.push(b.charCodeAt(i));
    return out;
  }

  function build(regions, buffers, opts) {
    opts = opts || {};
    var rate = opts.rate || 44100, audioPath = String(opts.audio || "studio/set.wav");
    var warnings = [], placed = {}, chunks = [], frames = 0, zones = [];
    var codes = utf8(audioPath);
    if (codes.length > MAX_PATH) throw new Error("the audio path is longer than " + MAX_PATH + " bytes");
    regions.slice(0, MAX_ZONES).forEach(function (r) {
      var buf = buffers[r.sample];
      if (!buf) { warnings.push("missing sample: " + r.sample); return; }
      var p = placed[r.sample];
      if (!p) {
        var st = stereoAt(buf, rate);
        p = placed[r.sample] = { start: frames, len: st[0].length, scale: rate / buf.srate, lead: lead(buf) };
        chunks.push(st);
        frames += st[0].length;
        if (frames > MAX_FRAMES) throw new Error("the set is longer than " + (MAX_FRAMES / rate).toFixed(0) + " s at " + rate + " Hz");
      }
      // offsets and loops count from the first frame of sound (as orOS Studio plays them)
      var offset = Math.round((p.lead + r.offset) * p.scale);
      if (offset >= p.len) { warnings.push("offset past the end of the sample: " + r.sample); return; }
      var lm = LOOP_MODES[r.loop] || 0, ls = 0, ll = 0;
      if (lm >= 2 && r.loopEnd > r.loopStart) {
        ls = Math.round((p.lead + r.loopStart) * p.scale) - offset;
        ll = Math.round((p.lead + r.loopEnd + 1) * p.scale) - offset - ls;
        if (ls < 0 || ll < 2 || ls + ll > p.len - offset) { ls = 0; ll = 0; lm = lm === 3 || lm === 2 ? 0 : lm; warnings.push("loop outside the sample: " + r.sample); }
      } else if (lm >= 2) { lm = 0; }
      zones.push([
        r.lokey, r.hikey, r.center, Math.max(0, r.lovel), r.hivel, r.seqPos,
        p.start + offset, p.len - offset, ls, ll, 0,
        r.volume, r.pan, r.tune, r.keytrack, r.veltrack,
        r.delay, r.attack, r.hold, r.decay, r.sustain * 100, r.release,
        lm, r.trigger === "release" ? 1 : 0, r.lorand, r.hirand,
        r.group || 0, r.offBy || 0, r.seqLength
      ]);
    });
    var audio = new Float32Array(frames * 2), o = 0;
    chunks.forEach(function (st) { for (var i = 0; i < st[0].length; i++) { audio[o++] = st[0][i]; audio[o++] = st[1][i]; } });
    var map = [FORMAT, rate, 2, frames, zones.length, codes.length].concat(codes);
    zones.forEach(function (z) { map = map.concat(z); });
    var lines = [[FORMAT, rate, 2, frames, zones.length].join(","), [codes.length].concat(codes).join(",")];
    zones.forEach(function (z) { lines.push(z.map(fmt).join(",")); });
    return { audio: audio, frames: frames, rate: rate, map: map.map(function (v) { return +fmt(v); }), text: lines.join("\n") + "\n",
      zones: zones.length, warnings: warnings };
  }

  function wav(audio, rate) {
    var n = audio.length, b = new Uint8Array(44 + n * 4), dv = new DataView(b.buffer);
    function tag(o, s) { for (var i = 0; i < 4; i++) b[o + i] = s.charCodeAt(i); }
    tag(0, "RIFF"); dv.setUint32(4, 36 + n * 4, true); tag(8, "WAVE");
    tag(12, "fmt "); dv.setUint32(16, 16, true); dv.setUint16(20, 3, true); dv.setUint16(22, 2, true);
    dv.setUint32(24, rate, true); dv.setUint32(28, rate * 8, true); dv.setUint16(32, 8, true); dv.setUint16(34, 32, true);
    tag(36, "data"); dv.setUint32(40, n * 4, true);
    for (var i = 0; i < n; i++) dv.setFloat32(44 + i * 4, audio[i], true);
    return b;
  }

  var api = { parse: parse, samplePath: samplePath, samples: samples, note: note, lead: lead, build: build, wav: wav,
    FORMAT: FORMAT, ZONE_VALUES: ZONE_VALUES, MAX_ZONES: MAX_ZONES, MAX_FRAMES: MAX_FRAMES };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.NULLSfz = api;
})(typeof window !== "undefined" ? window : this);
