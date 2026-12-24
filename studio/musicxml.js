// ============================================================
// orOS Studio — MusicXML (v1.0.0, NOTE-1, ΠΡΦ-4)
// Pure: no DOM, no Web Audio. Loaded on demand by studio.js (window.StudioMusicXml)
// and by tests/studio-musicxml.test.js.
//   - write(song): MusicXML 4.0 partwise from Studio's notes. Notes are
//     rounded to sixteenths or eighth-note triplets (12 divisions a beat),
//     split at bar lines with ties; overlapping notes go to up to four
//     voices; chords (theory.js chordsOf) as chord symbols.
//   - read(text): a MusicXML score (partwise or timewise) back into notes
//     in beats. Its own small XML reader: elements, attributes, text and
//     the five named entities; DOCTYPE, comments and processing
//     instructions are skipped, so no DTD or outside entity is ever
//     fetched or expanded. Nothing in the file is run.
//   - fromProject(S, data, pid, tracks): the song of a Studio project (S =
//     StudioCore), notes in beats through the tempo map.
// A note is [pitch, beat, len, vel]; beats are quarter notes.
// ============================================================
(function (root) {
  "use strict";

  var DIV = 12;                       // divisions a beat: 1/16 = 3, 1/8 triplet = 4
  var MAX_NOTES = 20000, MAX_BARS = 2000, MAX_TEXT = 20 * 1024 * 1024, MAX_DEPTH = 64, MAX_VOICES = 4;
  var SHARP = ["C", "C", "D", "D", "E", "F", "F", "G", "G", "A", "A", "B"], SHARP_ALT = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0];
  var FLAT = ["C", "D", "D", "E", "E", "F", "G", "G", "A", "A", "B", "B"], FLAT_ALT = [0, -1, 0, -1, 0, 0, -1, 0, -1, 0, -1, 0];
  var STEP_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  // durations in divisions → [type, dots, triplet]
  var DUR = { 48: ["whole", 0], 36: ["half", 1], 24: ["half", 0], 18: ["quarter", 1], 12: ["quarter", 0], 9: ["eighth", 1],
    6: ["eighth", 0], 3: ["16th", 0], 8: ["quarter", 0, 1], 4: ["eighth", 0, 1], 2: ["16th", 0, 1], 1: ["32nd", 0, 1] };
  var DUR_ORDER = [48, 36, 24, 18, 12, 9, 8, 6, 4, 3, 2, 1];
  // relative major of a Studio key scale (core.js KEY_SCALES), in semitones up from the tonic
  var SCALE_MAJOR = { major: 0, minor: 3, harm: 3, dorian: 10, mixo: 5, penta: 0, mpenta: 3, blues: 3 };
  var FIFTHS = { 0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 6: 6, 5: -1, 10: -2, 3: -3, 8: -4, 1: -5 };
  // theory.js chord qualities → MusicXML kind
  var KIND = { maj: "major", min: "minor", dim: "diminished", aug: "augmented", sus2: "suspended-second", sus4: "suspended-fourth",
    "5": "power", "6": "major-sixth", m6: "minor-sixth", "7": "dominant", maj7: "major-seventh", m7: "minor-seventh",
    m7b5: "half-diminished", dim7: "diminished-seventh", add9: "major", madd9: "minor", "7sus4": "suspended-fourth" };

  var QSYM = { maj: "", min: "m", dim: "dim", aug: "aug", sus2: "sus2", sus4: "sus4", "5": "5", "6": "6", m6: "m6", "7": "7",
    maj7: "maj7", m7: "m7", m7b5: "m7b5", dim7: "dim7", add9: "add9", madd9: "madd9", "7sus4": "7sus4" };

  function isNum(n) { return typeof n === "number" && isFinite(n); }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function esc(s) {
    return String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function pc(n) { return ((n % 12) + 12) % 12; }

  // ---------- rounding ----------
  // a beat position to divisions: the nearer of the sixteenth and the
  // triplet grids, the sixteenth on a tie
  function snap(beat) {
    var u = beat * DIV, a = Math.round(u / 3) * 3, b = Math.round(u / 4) * 4;
    return Math.abs(b - u) < Math.abs(a - u) - 1e-6 ? b : a;
  }
  // the fifths of a Studio key { k, s } (null: C major)
  function fifthsOf(key) {
    if (!key || !isNum(key.k)) return 0;
    var maj = pc(key.k + (SCALE_MAJOR[key.s] || 0));
    return FIFTHS[maj];
  }
  function minorKey(key) { return !!key && ["minor", "harm", "mpenta", "blues", "dorian"].indexOf(key.s) >= 0; }
  function spell(p, flats) {
    var c = pc(p), oct = Math.floor(p / 12) - 1;
    return flats ? { step: FLAT[c], alter: FLAT_ALT[c], octave: oct } : { step: SHARP[c], alter: SHARP_ALT[c], octave: oct };
  }
  // a length in divisions starting at `pos` (in the bar) as written values
  // where a written value may start in the bar (in divisions)
  var START = { 48: 48, 36: 12, 24: 12, 18: 12, 12: 6, 9: 6, 6: 3, 3: 3, 8: 4, 4: 4, 2: 2, 1: 1 };
  function pieces(pos, len) {
    var out = [];
    while (len > 0) {
      var v = 1;
      for (var i = 0; i < DUR_ORDER.length; i++) {
        var d = DUR_ORDER[i];
        if (d > len || pos % START[d] !== 0) continue;
        if (pos % 6 !== 0 && Math.floor(pos / 12) !== Math.floor((pos + d - 1) / 12)) continue;   // off the eighths: not over a beat
        v = d; break;
      }
      out.push(v); pos += v; len -= v;
    }
    return out;
  }

  // ---------- voices ----------
  // notes of a part in divisions → voices: [[{ s, e, ps: [pitch], vel }]]
  function voicesOf(notes) {
    var groups = [], byKey = {};
    notes.forEach(function (q) {
      if (!q || !isNum(q[0]) || !isNum(q[1]) || !isNum(q[2])) return;
      var s = Math.max(0, snap(q[1])), e = snap(q[1] + q[2]);
      if (e <= s) e = s + 3;
      var k = s + ":" + e, g = byKey[k];
      if (!g) { g = byKey[k] = { s: s, e: e, ps: [], vel: 0 }; groups.push(g); }
      var p = clamp(Math.round(q[0]), 0, 127);
      if (g.ps.indexOf(p) < 0) g.ps.push(p);
      g.vel = Math.max(g.vel, isNum(q[3]) ? q[3] : 90);
    });
    groups.sort(function (a, b) { return a.s - b.s || b.e - a.e; });
    var voices = [];
    groups.forEach(function (g) {
      g.ps.sort(function (a, b) { return a - b; });
      for (var v = 0; v < voices.length; v++) {
        var last = voices[v][voices[v].length - 1];
        if (last.e <= g.s) { voices[v].push(g); return; }
      }
      if (voices.length < MAX_VOICES) { voices.push([g]); return; }
      // every voice still sounds: the one that ends first is cut short here
      var best = 0;
      for (v = 1; v < voices.length; v++) if (voices[v][voices[v].length - 1].e < voices[best][voices[best].length - 1].e) best = v;
      var cut = voices[best][voices[best].length - 1];
      if (g.s > cut.s) cut.e = g.s; else voices[best].pop();
      voices[best].push(g);
    });
    return voices;
  }

  // ---------- write ----------
  function durXml(v) {
    var d = DUR[v], x = "<type>" + d[0] + "</type>";
    if (d[1]) x += "<dot/>";
    if (d[2]) x += "<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>";
    return x;
  }
  function restXml(v, voice, whole) {
    return "<note><rest" + (whole ? ' measure="yes"' : "") + "/><duration>" + v + "</duration><voice>" + voice + "</voice>" +
      (whole ? "" : durXml(v)) + "</note>";
  }
  function noteXml(p, flats, v, voice, chord, tieStop, tieStart, vel, stem) {
    var sp = spell(p, flats), x = '<note dynamics="' + Math.round(clamp(vel, 1, 127) / 90 * 10000) / 100 + '">';
    if (chord) x += "<chord/>";
    x += "<pitch><step>" + sp.step + "</step>" + (sp.alter ? "<alter>" + sp.alter + "</alter>" : "") + "<octave>" + sp.octave + "</octave></pitch>";
    x += "<duration>" + v + "</duration>";
    if (tieStop) x += '<tie type="stop"/>';
    if (tieStart) x += '<tie type="start"/>';
    x += "<voice>" + voice + "</voice>" + durXml(v);
    if (stem) x += "<stem>" + stem + "</stem>";
    if (tieStop || tieStart) x += "<notations>" + (tieStop ? '<tied type="stop"/>' : "") + (tieStart ? '<tied type="start"/>' : "") + "</notations>";
    return x + "</note>";
  }
  function harmonyXml(c, flats, offset) {
    var sp = spell(c.root + 60, flats), kind = KIND[c.q] || "major";
    return "<harmony>" + "<root><root-step>" + sp.step + "</root-step>" + (sp.alter ? "<root-alter>" + sp.alter + "</root-alter>" : "") + "</root>" +
      '<kind text="' + esc(QSYM[c.q] != null ? QSYM[c.q] : "") + '">' + kind + "</kind>" + (offset ? "<offset>" + offset + "</offset>" : "") + "</harmony>";
  }

  // song: { title, bpm, sig, key, parts: [{ name, prog, notes }], chords: [{ beat, len, root, q, sym }] }
  // → { xml, bars, parts, notes } or null when there is nothing to write
  function write(song) {
    song = song || {};
    var sig = clamp(Math.round(isNum(song.sig) ? song.sig : 4), 1, 12), bar = sig * DIV, flats = fifthsOf(song.key) < 0;
    var parts = (song.parts || []).filter(function (p) { return p && !p.drums && Array.isArray(p.notes) && p.notes.length; }).slice(0, 64);
    if (!parts.length) return null;
    var total = 0, count = 0, made = parts.map(function (p) {
      var notes = p.notes.slice(0, MAX_NOTES), vs = voicesOf(notes), end = 0, sum = 0, n = 0;
      vs.forEach(function (v) { v.forEach(function (g) { end = Math.max(end, g.e); g.ps.forEach(function (x) { sum += x; n++; }); }); });
      count += notes.length;
      total = Math.max(total, end);
      return { name: p.name || "", prog: p.prog, voices: vs, clef: n && sum / n < 57 ? "F" : "G" };
    });
    var bars = clamp(Math.ceil(total / bar), 1, MAX_BARS), fifths = fifthsOf(song.key), bpm = isNum(song.bpm) ? Math.round(song.bpm * 100) / 100 : 120;
    var chords = (song.chords || []).filter(function (c) { return c && isNum(c.beat) && isNum(c.root); }).map(function (c) {
      return { s: snap(c.beat), root: pc(c.root), q: c.q };
    });
    var x = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n';
    x += '<score-partwise version="4.0">';
    if (song.title) x += "<work><work-title>" + esc(song.title) + "</work-title></work>";
    x += "<identification><encoding><software>orOS Studio</software></encoding></identification><part-list>";
    made.forEach(function (p, i) {
      x += '<score-part id="P' + (i + 1) + '"><part-name>' + esc(p.name) + "</part-name>";
      if (isNum(p.prog)) x += '<midi-instrument id="P' + (i + 1) + '-I1"><midi-program>' + (clamp(p.prog, 0, 127) + 1) + "</midi-program></midi-instrument>";
      x += "</score-part>";
    });
    x += "</part-list>";
    made.forEach(function (p, pi) {
      x += '<part id="P' + (pi + 1) + '">';
      var at = p.voices.map(function () { return 0; });          // index of the next group in each voice
      var carry = p.voices.map(function () { return null; });   // a group tied over the bar line
      for (var m = 0; m < bars; m++) {
        var a = m * bar, b = a + bar;
        x += '<measure number="' + (m + 1) + '">';
        if (m === 0) {
          x += "<attributes><divisions>" + DIV + "</divisions><key><fifths>" + fifths + "</fifths><mode>" + (minorKey(song.key) ? "minor" : "major") + "</mode></key>" +
            "<time><beats>" + sig + "</beats><beat-type>4</beat-type></time><clef><sign>" + p.clef + "</sign><line>" + (p.clef === "F" ? 4 : 2) + "</line></clef></attributes>";
          if (pi === 0) x += '<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>' + bpm + "</per-minute></metronome></direction-type><sound tempo=\"" + bpm + '"/></direction>';
        }
        var bc = pi === 0 ? chords.filter(function (c) { return c.s >= a && c.s < b; }) : [], used = [];
        var voicesHere = 0;
        for (var v = 0; v < p.voices.length; v++) {
          var list = p.voices[v], pos = a, body = "", any = false, stem = p.voices.length > 1 ? (v % 2 ? "down" : "up") : "";
          var emit = function (g, from, to) {
            var vs = pieces(from - a, to - from), q = from;
            vs.forEach(function (d, k) {
              if (v === 0) bc.forEach(function (c, ci) { if (used[ci] !== true && c.s === q) { body += harmonyXml(c, flats, 0); used[ci] = true; } });
              var tieStop = from > g.s || k > 0, tieStart = to < g.e || k < vs.length - 1;
              g.ps.forEach(function (pp, j) { body += noteXml(pp, flats, d, v + 1, j > 0, tieStop, tieStart, g.vel, stem); });
              q += d;
            });
          };
          var rest = function (from, to) {
            if (to <= from) return;
            if (v === 0 && from === a && to === b) { body += restXml(bar, 1, true); return; }
            var q = from;
            pieces(from - a, to - from).forEach(function (d) {
              if (v === 0) bc.forEach(function (c, ci) { if (used[ci] !== true && c.s === q) { body += harmonyXml(c, flats, 0); used[ci] = true; } });
              body += restXml(d, v + 1, false); q += d;
            });
          };
          if (carry[v]) {
            var g0 = carry[v], e0 = Math.min(g0.e, b);
            emit(g0, a, e0); pos = e0; any = true;
            carry[v] = g0.e > b ? g0 : null;
          }
          while (!carry[v] && at[v] < list.length && list[at[v]].s < b) {
            var g = list[at[v]++], s = Math.max(g.s, pos);
            if (s >= g.e) continue;
            if (v === 0) rest(pos, s); else if (s > pos) body += forward(s - pos, v + 1);
            var e = Math.min(g.e, b);
            emit(g, s, e); pos = e; any = true;
            if (g.e > b) carry[v] = g;
          }
          if (v === 0) rest(pos, b);
          else if (!any) continue;
          if (voicesHere > 0) x += "<backup><duration>" + bar + "</duration></backup>";
          x += body;
          voicesHere++;
          if (v > 0 && pos < b) x += forward(b - pos, v + 1);
        }
        // chord symbols with no note or rest of their own: from the bar's start
        var left = bc.filter(function (c, ci) { return used[ci] !== true; });
        if (left.length) {
          x += "<backup><duration>" + bar + "</duration></backup>";
          left.forEach(function (c) { x += harmonyXml(c, flats, c.s - a); });
          x += "<forward><duration>" + bar + "</duration></forward>";
        }
        x += "</measure>";
      }
      x += "</part>";
    });
    x += "</score-partwise>\n";
    return { xml: x, bars: bars, parts: made.length, notes: count };
  }
  function forward(d, voice) { return "<forward><duration>" + d + "</duration><voice>" + voice + "</voice></forward>"; }

  // ---------- a small XML reader ----------
  // → { n: name, a: { attr }, c: [children], t: text } of the root element
  var ENT = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
  function unent(s) {
    return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, function (m, e) {
      if (e[0] === "#") {
        var n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return n > 0 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : "";
      }
      return ENT.hasOwnProperty(e) ? ENT[e] : m;
    });
  }
  function parseXml(text) {
    if (typeof text !== "string" || text.length > MAX_TEXT) throw new Error("size");
    var i = 0, n = text.length, stack = [], top = null, rootEl = null;
    if (text.charCodeAt(0) === 0xfeff) i = 1;
    while (i < n) {
      var lt = text.indexOf("<", i);
      if (lt < 0) lt = n;
      if (top && lt > i) top.t += unent(text.slice(i, lt));
      if (lt >= n) break;
      if (text.startsWith("<!--", lt)) { var ce = text.indexOf("-->", lt + 4); if (ce < 0) throw new Error("xml"); i = ce + 3; continue; }
      if (text.startsWith("<![CDATA[", lt)) {
        var cd = text.indexOf("]]>", lt + 9); if (cd < 0) throw new Error("xml");
        if (top) top.t += text.slice(lt + 9, cd);
        i = cd + 3; continue;
      }
      if (text.startsWith("<?", lt)) { var pe = text.indexOf("?>", lt + 2); if (pe < 0) throw new Error("xml"); i = pe + 2; continue; }
      if (text.startsWith("<!", lt)) {                        // DOCTYPE (with an internal subset): skipped, never read
        var depth = 0, j = lt + 2;
        for (; j < n; j++) {
          var ch = text[j];
          if (ch === "[") depth++;
          else if (ch === "]") depth--;
          else if (ch === ">" && depth <= 0) break;
        }
        i = j + 1; continue;
      }
      var gt = lt + 1, q = "";
      for (; gt < n; gt++) {                                  // the tag's end, outside quoted values
        var c2 = text[gt];
        if (q) { if (c2 === q) q = ""; } else if (c2 === '"' || c2 === "'") q = c2; else if (c2 === ">") break;
      }
      if (gt >= n) throw new Error("xml");
      var tag = text.slice(lt + 1, gt);
      i = gt + 1;
      if (tag[0] === "/") {
        var name = tag.slice(1).trim();
        if (!top || top.n !== name) throw new Error("xml");
        stack.pop(); top = stack[stack.length - 1] || null;
        continue;
      }
      var self = tag[tag.length - 1] === "/";
      if (self) tag = tag.slice(0, -1);
      var m = /^([^\s/>]+)/.exec(tag);
      if (!m) throw new Error("xml");
      var elx = { n: m[1].replace(/^[^:]*:/, ""), a: {}, c: [], t: "" }, ar = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g, am;
      var rest = tag.slice(m[1].length);
      while ((am = ar.exec(rest))) elx.a[am[1]] = unent(am[3] != null ? am[3] : am[4]);
      if (top) top.c.push(elx); else if (!rootEl) rootEl = elx; else throw new Error("xml");
      if (!self) {
        if (stack.length >= MAX_DEPTH) throw new Error("xml");
        stack.push(elx); top = elx;
      }
    }
    if (!rootEl || stack.length) throw new Error("xml");
    return rootEl;
  }
  function kid(e, name) { if (!e) return null; for (var i = 0; i < e.c.length; i++) if (e.c[i].n === name) return e.c[i]; return null; }
  function kids(e, name) { return e ? e.c.filter(function (x) { return x.n === name; }) : []; }
  function txt(e, name) { var k = name ? kid(e, name) : e; return k ? k.t.trim() : ""; }
  function num(e, name, d) { var v = parseFloat(txt(e, name)); return isFinite(v) ? v : d; }

  // timewise → partwise: the same measures, regrouped by part
  function partwise(rootEl) {
    if (rootEl.n === "score-partwise") return rootEl;
    if (rootEl.n !== "score-timewise") throw new Error("notscore");
    var out = { n: "score-partwise", a: {}, c: [], t: "" }, byId = {};
    rootEl.c.forEach(function (e) {
      if (e.n !== "measure") { out.c.push(e); return; }
      kids(e, "part").forEach(function (p) {
        var id = p.a.id || "";
        if (!byId[id]) { byId[id] = { n: "part", a: { id: id }, c: [], t: "" }; out.c.push(byId[id]); }
        byId[id].c.push({ n: "measure", a: e.a, c: p.c, t: "" });
      });
    });
    return out;
  }

  // text → { title, bpm, sig: [beats, type], key: { fifths, mode }, parts: [{ name, prog, drums, notes }] }
  // throws Error("xml" | "notscore" | "size")
  function read(text) {
    var sc = partwise(parseXml(text)), info = {}, title = txt(kid(kid(sc, "work"), "work-title")) || txt(kid(sc, "movement-title"));
    kids(kid(sc, "part-list"), "score-part").forEach(function (sp) {
      var mi = kid(sp, "midi-instrument"), prog = mi ? num(mi, "midi-program", 0) : 0, ch = mi ? num(mi, "midi-channel", 0) : 0;
      var unp = {};
      kids(sp, "midi-instrument").forEach(function (x) { var u = num(x, "midi-unpitched", 0); if (u > 0) unp[x.a.id || ""] = u - 1; });
      info[sp.a.id || ""] = { name: txt(sp, "part-name") || txt(sp, "part-abbreviation"), prog: prog > 0 ? Math.round(prog) - 1 : null, drums: ch === 10, unp: unp };
    });
    var out = { title: title, bpm: 0, sig: null, key: null, parts: [] }, total = 0;
    kids(sc, "part").forEach(function (part) {
      var pi = info[part.a.id || ""] || { name: "", prog: null, drums: false, unp: {} };
      var divisions = 1, start = 0, notes = [], open = {}, vel = 80, transpose = 0, drums = pi.drums;
      var measures = kids(part, "measure").slice(0, MAX_BARS);
      measures.forEach(function (meas) {
        var pos = 0, far = 0, lastStart = 0;
        meas.c.forEach(function (e) {
          if (e.n === "attributes") {
            divisions = Math.max(1e-6, num(e, "divisions", divisions));
            var tm = kid(e, "time");
            if (tm && !out.sig) out.sig = [Math.round(num(tm, "beats", 4)) || 4, Math.round(num(tm, "beat-type", 4)) || 4];
            var ky = kid(e, "key");
            if (ky && !out.key && kid(ky, "fifths")) out.key = { fifths: clamp(Math.round(num(ky, "fifths", 0)), -7, 7), mode: txt(ky, "mode") || "major" };
            var tr = kid(e, "transpose");
            if (tr) transpose = Math.round(num(tr, "chromatic", 0) + 12 * num(tr, "octave-change", 0));
            var cl = kid(e, "clef");
            if (cl && txt(cl, "sign") === "percussion") drums = true;
          } else if (e.n === "direction" || e.n === "sound") {
            var snd = e.n === "sound" ? e : kid(e, "sound");
            if (snd) {
              if (!out.bpm && parseFloat(snd.a.tempo) > 0) out.bpm = parseFloat(snd.a.tempo);
              if (parseFloat(snd.a.dynamics) >= 0) vel = clamp(Math.round(parseFloat(snd.a.dynamics) * 0.9), 1, 127);
            }
            var mt = kid(kid(e, "direction-type"), "metronome");
            if (mt && !out.bpm && num(mt, "per-minute", 0) > 0) {
              var unit = txt(mt, "beat-unit"), f = { whole: 4, half: 2, quarter: 1, eighth: 0.5, "16th": 0.25 }[unit] || 1;
              out.bpm = num(mt, "per-minute", 0) * f * (kid(mt, "beat-unit-dot") ? 1.5 : 1);
            }
          } else if (e.n === "backup") {
            pos = Math.max(0, pos - num(e, "duration", 0));
          } else if (e.n === "forward") {
            pos += Math.max(0, num(e, "duration", 0)); far = Math.max(far, pos);
          } else if (e.n === "note") {
            if (kid(e, "grace") || kid(e, "cue")) return;
            var dur = Math.max(0, num(e, "duration", 0)), chord = !!kid(e, "chord"), at = chord ? lastStart : pos;
            if (!chord) { lastStart = pos; pos += dur; far = Math.max(far, pos); }
            if (kid(e, "rest")) return;
            var p = null, pt = kid(e, "pitch"), up = kid(e, "unpitched");
            if (pt) {
              var st = STEP_PC[txt(pt, "step").toUpperCase()];
              if (st === undefined) return;
              p = st + Math.round(num(pt, "alter", 0)) + 12 * (Math.round(num(pt, "octave", 4)) + 1) + transpose;
            } else if (up) {
              var ins = kid(e, "instrument"), u = ins && pi.unp.hasOwnProperty(ins.a.id || "") ? pi.unp[ins.a.id] : null;
              var ds = STEP_PC[txt(up, "display-step").toUpperCase()];
              p = u != null ? u : ds !== undefined ? ds + 12 * (Math.round(num(up, "display-octave", 4)) + 1) : null;
              drums = true;
              if (p == null) return;
            } else return;
            if (p < 0 || p > 127) return;
            var b = start + at / divisions, len = dur / divisions, v = parseFloat(e.a.dynamics) >= 0 ? clamp(Math.round(parseFloat(e.a.dynamics) * 0.9), 1, 127) : vel;
            var ties = kids(e, "tie").map(function (x) { return x.a.type; }), key = p + ":" + (txt(e, "voice") || "1");
            var o = open[key];
            if (ties.indexOf("stop") >= 0 && o && Math.abs(o[1] + o[2] - b) < 1e-4) o[2] = Math.round((o[2] + len) * 1e6) / 1e6;
            else if (len > 0) { o = [p, Math.round(b * 1e6) / 1e6, Math.round(len * 1e6) / 1e6, v]; if (total < MAX_NOTES) { notes.push(o); total++; } }
            if (ties.indexOf("start") >= 0) open[key] = o; else delete open[key];
          }
        });
        start += far / divisions;
      });
      notes.sort(function (a, b) { return a[1] - b[1] || a[0] - b[0]; });
      out.parts.push({ name: pi.name, prog: pi.prog, drums: drums, notes: notes });
    });
    if (!out.bpm) out.bpm = 120;
    return out;
  }
  // a MusicXML key → Studio's { k, s }
  function studioKey(key) {
    if (!key || !isNum(key.fifths)) return null;
    var maj = pc(key.fifths * 7);
    return key.mode === "minor" ? { k: pc(maj + 9), s: "minor" } : { k: maj, s: "major" };
  }

  // ---------- a Studio project's song ----------
  // S = StudioCore; tracks: ids (empty = every instrument track)
  function fromProject(S, data, pid, tracks) {
    var p = S.find(data, "projects", pid), map = S.tempoMap(p), parts = [];
    S.tracksOf(data, pid).forEach(function (tr) {
      if (tr.bus === 1 || tr.mute) return;
      if (tracks && tracks.length && tracks.indexOf(tr.id) < 0) return;
      var notes = [];
      S.clipsOfTrack(data, tr.id).forEach(function (c) {
        if (!S.isMidi(c) || c.mu === 1) return;
        S.clipNotes(c, 0, Infinity).forEach(function (q) {
          var b = S.beatAtSec(map, q.s), e = S.beatAtSec(map, q.end);
          notes.push([q.p, Math.round(b * 1e4) / 1e4, Math.round((e - b) * 1e4) / 1e4, q.v]);
        });
      });
      if (notes.length) parts.push({ id: tr.id, name: tr.name || "", inst: tr.inst || "", drums: tr.inst === "drums", notes: notes });
    });
    return { title: p ? p.name || "" : "", bpm: map[0].bpm, sig: map[0].sig, key: p && p.key ? p.key : null, parts: parts };
  }
  // bars of a song for theory.js chordsOf: [{ beat, sig }]
  function barsOf(song) {
    var end = 0, sig = song.sig || 4, out = [];
    song.parts.forEach(function (p) { p.notes.forEach(function (q) { end = Math.max(end, q[1] + q[2]); }); });
    for (var b = 0; b < end && out.length < MAX_BARS; b += sig) out.push({ beat: b, sig: sig });
    return out;
  }

  var api = { VERSION: "1.0.0", DIV: DIV, write: write, read: read, parseXml: parseXml, fromProject: fromProject, barsOf: barsOf,
    studioKey: studioKey, fifthsOf: fifthsOf, snap: snap, pieces: pieces, voicesOf: voicesOf };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.StudioMusicXml = api;
})(this);
