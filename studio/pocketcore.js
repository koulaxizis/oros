// ============================================================
// orOS Studio — Pocket, the data (POCKET-1, v1.2.0)
// Pure, no DOM, no Web Audio (window.StudioPocketCore; tests/studio-pocket.test.js).
//
// Pocket is Studio on a phone: pads, steps and keys. It writes the very
// same project the full Studio opens: a beat is MIDI clips on a drum
// track; the grid it was made on rides along on the project as pk, so
// Pocket can show it again:
//   pk: { v: 1, k: kit (sounds.js pack id), tr: the drum track's id,
//         cur: "A".."H" (the pattern on screen), sw: swing 0..50,
//         len: { a: 32, ... } (steps, when not 16), ch: ["A", ...] (P3),
//         p: { a: { "36": "7...7...", ... }, ... },   (keys: the small letter)
//         ky: { tr: the keys track's id, s: sound (midi.js preset or a sounds.js
//               pack id), sc: { k: tonic 0..11, d: dromos id (theory.js) }, o: octave,
//               p: { a: [[step, pitch, steps long, strength 1..9], ...] } },   (P2)
//         mt: the mic track's id, tk: { a: [source id, ms to skip at its start] } } (P4)
// A pattern is one string per drum key, one character per sixteenth
// step: "." is silent, "1".."9" a hit at that strength (VEL). Small on
// purpose: a project row keeps it within an older Studio's 8000
// characters of fields it does not know (core.js "Forward safety").
// Each pattern of the chain becomes a MIDI clip on the drum track,
// clip.pk = its letter; the notes are what the full Studio edits.
// ============================================================
(function (root) {
  "use strict";

  var V = 1;
  var LETTERS = "ABCDEFGH";
  var LENS = [8, 12, 16, 24, 32];
  var VEL = [0, 20, 35, 50, 65, 80, 95, 105, 115, 127];   // "1".."9"
  var MAX_SW = 50;
  var MAX_CHAIN = 64;
  var MAX_LANES = 24;
  var MAX_CHARS = 7000;                          // JSON of pk at most
  var KIT_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
  var TR_RE = /^t[a-z0-9]{6,20}$/;
  var LANE_RE = /^[.1-9]{1,32}$/;
  var NOTE_LEN = 0.9;
  var SOUNDS = ["piano", "epiano", "organ", "strings", "lead", "bass"];   // midi.js presets the keys offer
  var DR_RE = /^[a-z]{2,16}$/;
  var MAX_KEYNOTES = 48;
  var SRC_RE = /^s[a-z0-9]{6,20}$/;                         // notes of the keys in one pattern                            // a hit lasts this part of its step (drums ring out anyway)

  function isNum(n) { return typeof n === "number" && isFinite(n); }
  function clamp(n, a, b) { return Math.min(b, Math.max(a, n)); }
  function okLetter(l) { return typeof l === "string" && l.length === 1 && LETTERS.indexOf(l) >= 0; }
  function okKey(k) { var n = +k; return /^\d{1,3}$/.test(k) && n >= 0 && n <= 127; }
  // stored under the small letter: core.js keeps unknown fields only under keys that start with one
  function K(l) { return String(l).toLowerCase(); }
  function pat(pk, l) { return (pk && pk.p && pk.p[K(l)]) || null; }

  // a pattern: only keys 0..127 with a lane of the right length, never all silent
  function normPat(p, len) {
    var o = {}, n = 0;
    if (!p || typeof p !== "object") return o;
    Object.keys(p).sort(function (a, b) { return a - b; }).forEach(function (k) {
      var s = p[k];
      if (n >= MAX_LANES || !okKey(k) || typeof s !== "string" || !LANE_RE.test(s)) return;
      s = s.length >= len ? s.slice(0, len) : s + new Array(len - s.length + 1).join(".");
      if (/[1-9]/.test(s)) { o[String(+k)] = s; n++; }
    });
    return o;
  }
  // the keys' notes of one pattern: whole steps inside the pattern, one note per step and pitch
  function normNotes(a, len) {
    var seen = {}, o = [];
    (Array.isArray(a) ? a : []).forEach(function (q) {
      if (!Array.isArray(q) || q.length !== 4 || !q.every(function (v) { return typeof v === "number" && v === Math.round(v); })) return;
      if (q[0] < 0 || q[0] >= len || q[1] < 0 || q[1] > 127 || q[2] < 1 || q[2] > 32 || q[3] < 1 || q[3] > 9) return;
      if (seen[q[0] + ":" + q[1]]) return;
      seen[q[0] + ":" + q[1]] = 1;
      o.push(q.slice());
    });
    return o.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).slice(0, MAX_KEYNOTES);
  }
  function normKeys(y, lenOf) {
    if (!y || typeof y !== "object" || !TR_RE.test(y.tr)) return null;
    var s = SOUNDS.indexOf(y.s) >= 0 || KIT_RE.test(y.s) ? y.s : "piano";
    var sc = y.sc && typeof y.sc === "object" ? y.sc : {};
    var o = { tr: y.tr, s: s, sc: { k: isNum(sc.k) ? clamp(Math.round(sc.k), 0, 11) : 0, d: DR_RE.test(sc.d) ? sc.d : "major" },
      o: isNum(y.o) ? clamp(Math.round(y.o), 1, 6) : 4, p: {} };
    LETTERS.split("").forEach(function (l) {
      var n = normNotes(y.p && y.p[K(l)], lenOf(l));
      if (n.length) o.p[K(l)] = n;
    });
    return o;
  }
  // pk as stored, or null when it is not one
  function norm(x) {
    if (!x || typeof x !== "object" || x.v !== V || !KIT_RE.test(x.k) || !TR_RE.test(x.tr)) return null;
    var o = { v: V, k: x.k, tr: x.tr, cur: okLetter(x.cur) ? x.cur : "A", sw: isNum(x.sw) ? clamp(Math.round(x.sw), 0, MAX_SW) : 0, len: {}, p: {} };
    LETTERS.split("").forEach(function (l) {
      var len = x.len && LENS.indexOf(x.len[K(l)]) >= 0 ? x.len[K(l)] : 16;
      if (len !== 16) o.len[K(l)] = len;
      var p = normPat(x.p && x.p[K(l)], len);
      if (Object.keys(p).length) o.p[K(l)] = p;
    });
    var ky = normKeys(x.ky, function (l) { return o.len[K(l)] || 16; });
    if (ky) o.ky = ky;
    if (TR_RE.test(x.mt)) {
      o.mt = x.mt;
      var tk = {};
      LETTERS.split("").forEach(function (l) {
        var q = x.tk && x.tk[K(l)];
        if (Array.isArray(q) && q.length === 2 && SRC_RE.test(q[0]) && isNum(q[1])) tk[K(l)] = [q[0], clamp(Math.round(q[1]), 0, 2000)];
      });
      if (Object.keys(tk).length) o.tk = tk;
    }
    if (Array.isArray(x.ch)) {
      var ch = x.ch.filter(okLetter).slice(0, MAX_CHAIN);
      if (ch.length) o.ch = ch;
    }
    return JSON.stringify(o).length <= MAX_CHARS ? o : null;
  }
  function make(kit, tr) { return norm({ v: V, k: kit, tr: tr, cur: "A", sw: 0, len: {}, p: {} }); }
  function lenOf(pk, l) { return (pk.len && pk.len[K(l)]) || 16; }
  function copy(pk) { return JSON.parse(JSON.stringify(pk)); }
  function laneOf(pk, l, key) {
    var p = pat(pk, l), s = p && p[String(key)];
    return s || new Array(lenOf(pk, l) + 1).join(".");
  }
  // the strength 0..9 of a step
  function stepAt(pk, l, key, i) { var c = laneOf(pk, l, key).charAt(i); return c === "." || !c ? 0 : +c; }

  // ---- edits: each returns a new pk (null when it would not fit) ----
  function setStep(pk, l, key, i, lvl) {
    var len = lenOf(pk, l);
    if (!okLetter(l) || i < 0 || i >= len) return pk;
    var o = copy(pk), s = laneOf(pk, l, key).split("");
    s[i] = lvl > 0 ? String(clamp(Math.round(lvl), 1, 9)) : ".";
    if (!o.p[K(l)]) o.p[K(l)] = {};
    o.p[K(l)][String(key)] = s.join("");
    return norm(o);
  }
  function toggle(pk, l, key, i, lvl) { return setStep(pk, l, key, i, stepAt(pk, l, key, i) ? 0 : (lvl || 7)); }
  function clearPat(pk, l) { var o = copy(pk); delete o.p[K(l)]; if (o.ky) delete o.ky.p[K(l)]; if (o.tk) delete o.tk[K(l)]; return norm(o); }
  function copyPat(pk, from, to) {
    var o = copy(pk);
    if (o.p[K(from)]) o.p[K(to)] = copy(o.p[K(from)]); else delete o.p[K(to)];
    if (o.ky) { if (o.ky.p[K(from)]) o.ky.p[K(to)] = copy(o.ky.p[K(from)]); else delete o.ky.p[K(to)]; }
    if (o.tk) { if (o.tk[K(from)]) o.tk[K(to)] = o.tk[K(from)].slice(); else delete o.tk[K(to)]; }
    if (lenOf(pk, from) !== 16) o.len[K(to)] = lenOf(pk, from); else delete o.len[K(to)];
    return norm(o);
  }
  // a new length: a longer pattern repeats what it had, a shorter one is cut
  function setLen(pk, l, len) {
    if (LENS.indexOf(len) < 0) return pk;
    var o = copy(pk), old = lenOf(pk, l), p = o.p[K(l)] || {};
    Object.keys(p).forEach(function (k) {
      var s = p[k];
      while (s.length < len) s += s.slice(0, old);
      p[k] = s.slice(0, len);
    });
    if (o.ky && o.ky.p[K(l)]) {
      var src = o.ky.p[K(l)], n = [];
      for (var r = 0; r * old < len; r++) src.forEach(function (q) { if (q[0] + r * old < len) n.push([q[0] + r * old, q[1], q[2], q[3]]); });
      o.ky.p[K(l)] = n;
    }
    if (len === 16) delete o.len[K(l)]; else o.len[K(l)] = len;
    return norm(o);
  }
  function keyPat(pk, l) { return (pk && pk.ky && pk.ky.p[K(l)]) || null; }
  function takeOf(pk, l) { return (pk && pk.tk && pk.tk[K(l)]) || null; }
  function used(pk) { return LETTERS.split("").filter(function (l) { return !!pat(pk, l) || !!keyPat(pk, l) || !!takeOf(pk, l); }); }
  // ---- the mic (P4): one take per pattern, an audio clip on the mic track wherever the pattern plays ----
  function setTake(pk, mt, l, sid, ms) {
    var o = copy(pk);
    o.mt = mt; o.tk = Object.assign({}, o.tk || {});
    if (sid) o.tk[K(l)] = [sid, ms || 0]; else delete o.tk[K(l)];
    return norm(o);
  }
  function takeClips(pk, bpm, durOf) {
    var at = 0, out = [];
    chain(pk).forEach(function (l) {
      var len = patSec(pk, l, bpm), q = takeOf(pk, l);
      if (q) {
        var off = q[1] / 1000, dur = durOf ? durOf(q[0]) : len + off;
        out.push({ pk: l, s: q[0], at: +at.toFixed(6), off: +off.toFixed(6), len: +Math.max(0.05, Math.min(len, dur - off)).toFixed(6) });
      }
      at += len;
    });
    return out;
  }

  // ---- the keys (P2) ----
  function setKeys(pk, patch) { var o = copy(pk); o.ky = Object.assign({ p: {} }, o.ky || {}, patch); return norm(o); }
  // a note on a step: the same pitch on the same step is replaced
  function addNote(pk, l, i, pitch, steps, lvl) {
    if (!pk.ky || !okLetter(l)) return pk;
    var o = copy(pk), a = (o.ky.p[K(l)] || []).filter(function (q) { return !(q[0] === i && q[1] === pitch); });
    a.push([i, pitch, clamp(Math.round(steps) || 1, 1, 32), clamp(Math.round(lvl) || 7, 1, 9)]);
    if (a.length > MAX_KEYNOTES) return null;
    o.ky.p[K(l)] = a;
    return norm(o);
  }
  function clearStep(pk, l, i) {
    if (!pk.ky) return pk;
    var o = copy(pk);
    o.ky.p[K(l)] = (o.ky.p[K(l)] || []).filter(function (q) { return q[0] !== i; });
    return norm(o);
  }
  function notesAt(pk, l, i) { return (keyPat(pk, l) || []).filter(function (q) { return q[0] === i; }); }
  // the pitches the key pads show: n notes of the dromos up from the tonic in octave o
  function scalePitches(iv, k, o, n) {
    var out = [], base = 12 * (o + 1) + k;
    if (!Array.isArray(iv) || !iv.length) iv = [0, 2, 4, 5, 7, 9, 11];
    for (var j = 0; out.length < n; j++) {
      var p = base + 12 * Math.floor(j / iv.length) + iv[j % iv.length];
      if (p > 127) break;
      out.push(p);
    }
    return out;
  }
  // the keys' notes of a pattern for a MIDI clip, swing like the drums
  function keyNotes(pk, l, bpm) {
    var d = stepSec(bpm), len = lenOf(pk, l);
    return (keyPat(pk, l) || []).map(function (q) {
      var at = stepTime(q[0], bpm, pk.sw), end = Math.min(len, q[0] + q[2]) * d;
      return [q[1], +at.toFixed(6), +Math.max(d * 0.5, end - at - d * 0.05).toFixed(6), VEL[q[3]]];
    }).sort(function (a, b) { return a[1] - b[1] || a[0] - b[0]; });
  }
  function keyClips(pk, bpm) {
    var at = 0;
    return chain(pk).map(function (l) {
      var len = patSec(pk, l, bpm), c = { pk: l, at: +at.toFixed(6), len: +len.toFixed(6), n: keyNotes(pk, l, bpm) };
      at += len;
      return c;
    });
  }
  // the song: the chain when one is set (P3), else every pattern with hits, in order
  function chain(pk) { if (pk.ch && pk.ch.length) return pk.ch.slice(); var u = used(pk); return u.length ? u : [pk.cur]; }

  // ---- time ----
  function stepSec(bpm) { return 60 / bpm / 4; }
  // where step i sounds, in seconds from the pattern's start (swing moves every second sixteenth later)
  function stepTime(i, bpm, sw) { var d = stepSec(bpm); return i * d + (Math.abs(i % 2) === 1 ? d * (sw || 0) / 100 : 0); }
  function patSec(pk, l, bpm) { return lenOf(pk, l) * stepSec(bpm); }
  // the notes of a pattern for a MIDI clip: [[pitch, start, len, vel]] in time order
  function notes(pk, l, bpm) {
    var out = [], p = pat(pk, l) || {}, d = stepSec(bpm);
    Object.keys(p).forEach(function (k) {
      var s = p[k];
      for (var i = 0; i < s.length; i++) {
        var c = s.charAt(i);
        if (c !== ".") out.push([+k, +stepTime(i, bpm, pk.sw).toFixed(6), +(d * NOTE_LEN).toFixed(6), VEL[+c]]);
      }
    });
    return out.sort(function (a, b) { return a[1] - b[1] || a[0] - b[0]; });
  }
  // the clips the drum track should hold: [{ pk: letter, at, len, n }]
  function clips(pk, bpm) {
    var at = 0;
    return chain(pk).map(function (l) {
      var len = patSec(pk, l, bpm), c = { pk: l, at: +at.toFixed(6), len: +len.toFixed(6), n: notes(pk, l, bpm) };
      at += len;
      return c;
    });
  }
  // what a clip's notes say, back as lanes (the full Studio may have moved or added notes):
  // every note is put on its nearest step; the strongest hit on a step wins
  function readBack(n, bpm, len, sw) {
    var d = stepSec(bpm), out = {};
    (n || []).forEach(function (q) {
      var j0 = Math.floor(q[1] / d), i = j0, best = Infinity;
      for (var j = j0 - 1; j <= j0 + 2; j++) { var e = Math.abs(stepTime(j, bpm, sw) - q[1]); if (e < best) { best = e; i = j; } }
      if (i < 0 || i >= len || !(q[0] >= 0 && q[0] <= 127)) return;
      var lvl = lvlOf(q[3]);
      var s = (out[q[0]] || new Array(len + 1).join(".")).split("");
      if (s[i] === "." || +s[i] < lvl) s[i] = String(lvl);
      out[q[0]] = s.join("");
    });
    return normPat(out, len);
  }
  // the keys' notes of a clip back as [step, pitch, steps, strength] (P5: edits made in the full Studio)
  function readBackKeys(n, bpm, len, sw) {
    var d = stepSec(bpm), out = [];
    (n || []).forEach(function (q) {
      var j0 = Math.floor(q[1] / d), i = j0, best = Infinity;
      for (var j = j0 - 1; j <= j0 + 2; j++) { var e = Math.abs(stepTime(j, bpm, sw) - q[1]); if (e < best) { best = e; i = j; } }
      if (i < 0 || i >= len) return;
      out.push([i, Math.round(q[0]), clamp(Math.round((q[1] + q[2]) / d) - i, 1, 32), lvlOf(q[3])]);
    });
    return normNotes(out, len);
  }
  // the step a moment of the pattern falls on (live pads: the nearest step)
  function nearestStep(sec, bpm, len) { var i = Math.round(sec / stepSec(bpm)); return ((i % len) + len) % len; }
  // a hit's strength from its velocity
  function lvlOf(vel) { var lvl = 1; for (var k = 1; k <= 9; k++) if (Math.abs(VEL[k] - vel) < Math.abs(VEL[lvl] - vel)) lvl = k; return lvl; }

  var api = {
    V: V, LETTERS: LETTERS, LENS: LENS, VEL: VEL, MAX_SW: MAX_SW, MAX_CHARS: MAX_CHARS,
    norm: norm, make: make, pat: pat, lenOf: lenOf, laneOf: laneOf, stepAt: stepAt,
    setStep: setStep, toggle: toggle, clearPat: clearPat, copyPat: copyPat, setLen: setLen,
    used: used, chain: chain, stepSec: stepSec, stepTime: stepTime, patSec: patSec,
    notes: notes, clips: clips, readBack: readBack, nearestStep: nearestStep, lvlOf: lvlOf,
    SOUNDS: SOUNDS, MAX_KEYNOTES: MAX_KEYNOTES, keyPat: keyPat, setKeys: setKeys, addNote: addNote, clearStep: clearStep,
    takeOf: takeOf, setTake: setTake, takeClips: takeClips, readBackKeys: readBackKeys, notesAt: notesAt, scalePitches: scalePitches, keyNotes: keyNotes, keyClips: keyClips
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.StudioPocketCore = api;
})(typeof window !== "undefined" ? window : this);
