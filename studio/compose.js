// ============================================================
// orOS Studio — compose a part (v1.0.0, STUDIO-DAW D12 path 1)
// Writes a MIDI part that follows the song: its key, the chords its
// other MIDI tracks play (or a progression in the key when there are
// none) and, for a bass, the kick drum's hits. No model and no network:
// small rules and a seeded random choice, so the same settings give the
// same part and «another version» is another seed. Pure: studio.js
// loads it on demand (Compose part…), commands.js uses it for the
// Gate/Assistant `compose` command; runs in Node for the tests.
//   compose({ role, style, bars: [{ beat, sig }], key: { k, s } | null,
//             context: [[pitch, beat, len]], kicks: [beat], density 1..5,
//             register "low"|"mid"|"high"|"", seed }) →
//     { notes: [[pitch, beat, len, vel]] (beats from the song's start),
//       chords: [{ beat, len, root, q }], from: "song" | "key" }
//   ROLES, STYLES, INST (role → Studio instrument), pitchOf("F#2") → 42
//   barsOf(tempoMap, from, to), and with StudioCore (S): songInput(S,
//   data, pid, skipTrack) → { map, key, context, kicks }, defaultBars(S,
//   project, map) → [from, to], toClip(S, map, notes, fromBeat, toBeat)
// ============================================================
(function (root) {
  "use strict";
  var ROLES = ["bass", "chords", "arp", "melody", "drums"];
  var STYLES = { bass: ["groove", "root", "walk"], chords: ["pad", "stabs", "rhythm"], arp: ["up", "updown", "down"],
                 melody: ["steps", "leaps"], drums: ["rock", "four", "half"] };
  var INST = { bass: "bass", chords: "epiano", arp: "piano", melody: "lead", drums: "drums" };
  var SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], harm: [0, 2, 3, 5, 7, 8, 11], dorian: [0, 2, 3, 5, 7, 9, 10],
                 mixo: [0, 2, 4, 5, 7, 9, 10], penta: [0, 2, 4, 7, 9], mpenta: [0, 3, 5, 7, 10], blues: [0, 3, 5, 6, 7, 10] };
  var QUAL = { maj: [0, 4, 7], min: [0, 3, 7], dim: [0, 3, 6] };
  // where each role sits (MIDI note at the middle of its range)
  var CENTER = { bass: { low: 36, mid: 43, high: 50 }, chords: { low: 52, mid: 60, high: 69 }, arp: { low: 55, mid: 64, high: 74 },
                 melody: { low: 62, mid: 71, high: 79 } };
  var KICK = 36, SNARE = 38, HAT = 42, OHAT = 46, CRASH = 49, TOM_L = 45, TOM_H = 48;
  var MAX_NOTES = 2000;

  function rng(seed) {
    var s = (Math.abs(Math.floor(seed || 1)) % 2147483646) + 1;
    return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  }
  function r3(x) { return Math.round(x * 1000) / 1000; }
  function pc(n) { return ((n % 12) + 12) % 12; }
  var NAMES = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
  // "C4" = 60, "F#2", "Bb3", or a number 0..127; -1 when it is not a note
  function pitchOf(s) {
    if (typeof s === "number") return s === Math.round(s) && s >= 0 && s <= 127 ? s : -1;
    var t = String(s || "").trim(), m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(t);
    if (/^\d{1,3}$/.test(t)) return pitchOf(+t);
    if (!m) return -1;
    var n = NAMES[m[1].toLowerCase()] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + (+m[3] + 1) * 12;
    return n >= 0 && n <= 127 ? n : -1;
  }
  function scaleOf(key) {
    var s = key && SCALES[key.s] ? SCALES[key.s] : SCALES.major, k = key && key.k >= 0 ? key.k : 0;
    return s.map(function (x) { return pc(k + x); });
  }
  // ---------- the chords ----------
  // the triad that best explains the pitches sounding in beats a..b
  function bestChord(context, a, b) {
    var w = new Array(12).fill(0), low = new Array(12).fill(0), sum = 0, lowest = 999;
    context.forEach(function (q) {
      var o = Math.min(b, q[1] + q[2]) - Math.max(a, q[1]);
      if (o <= 1e-6) return;
      w[pc(q[0])] += o; sum += o;
      if (q[0] < lowest) lowest = q[0];
    });
    if (sum < 0.25) return null;
    if (lowest < 999) low[pc(lowest)] = 1;
    var best = null, score = -1e9;
    for (var r = 0; r < 12; r++) {
      Object.keys(QUAL).forEach(function (q) {
        var tones = QUAL[q].map(function (x) { return pc(r + x); }), s = 0;
        for (var i = 0; i < 12; i++) s += tones.indexOf(i) >= 0 ? w[i] : -0.6 * w[i];
        s += w[r] * 0.3 + low[r] * sum * 0.15 - (q === "dim" ? sum * 0.1 : 0);
        if (s > score) { score = s; best = { root: r, q: q }; }
      });
    }
    return best;
  }
  // a progression in the key: I V vi IV (major) or i VI III VII (minor)
  function keyChord(key, n) {
    var minor = key && /minor|harm|dorian|mpenta|blues/.test(key.s), k = key && key.k >= 0 ? key.k : 0;
    var deg = minor ? [[0, "min"], [8, "maj"], [3, "maj"], [10, "maj"]] : [[0, "maj"], [7, "maj"], [9, "min"], [5, "maj"]];
    var d = deg[n % 4];
    return { root: pc(k + d[0]), q: d[1] };
  }
  // one chord per bar, or per half bar where the song changes there
  function chordsOf(bars, context, key) {
    var out = [], found = 0;
    bars.forEach(function (bar, i) {
      var whole = bestChord(context, bar.beat, bar.beat + bar.sig);
      if (whole) found++;
      var c = whole || keyChord(key, i);
      if (whole && bar.sig >= 4 && bar.sig % 2 === 0) {
        var h = bar.sig / 2, x = bestChord(context, bar.beat, bar.beat + h), y = bestChord(context, bar.beat + h, bar.beat + bar.sig);
        if (x && y && (x.root !== y.root || x.q !== y.q)) {
          out.push({ beat: bar.beat, len: h, root: x.root, q: x.q });
          out.push({ beat: bar.beat + h, len: h, root: y.root, q: y.q });
          return;
        }
      }
      out.push({ beat: bar.beat, len: bar.sig, root: c.root, q: c.q });
    });
    return { list: out, from: found ? "song" : "key" };
  }
  function chordAt(chords, beat) {
    for (var i = chords.length - 1; i >= 0; i--) if (chords[i].beat <= beat + 1e-6) return chords[i];
    return chords[0];
  }
  function tonesOf(c) { return QUAL[c.q].map(function (x) { return pc(c.root + x); }); }
  // the pitch with class p nearest to the centre
  function near(p, center) { var n = center + ((pc(p) - pc(center) + 18) % 12) - 6; return n; }
  // ---------- the roles ----------
  function vel(r, strong, density) { return Math.max(30, Math.min(127, Math.round((strong ? 100 : 82) + (density - 3) * 4 + (r() - 0.5) * 12))); }
  function bassPart(o, chords, r) {
    var out = [], c0 = CENTER.bass[o.register] || CENTER.bass.low, d = o.density;
    o.bars.forEach(function (bar) {
      var a = bar.beat, b = bar.beat + bar.sig, hits = [];
      if (o.style === "walk") {
        for (var k = 0; k < bar.sig; k++) {
          var t = a + k, c = chordAt(chords, t), next = chordAt(chords, t + 1), tones = tonesOf(c), p;
          if (k === 0 || chordAt(chords, t - 1) !== c) p = near(c.root, c0);
          else if (next !== c && t + 1 < b + 1) p = near(next.root, c0) + (r() < 0.5 ? -1 : 1);       // a step into the next chord
          else p = near(tones[Math.floor(r() * 3)], c0);
          out.push([p, t, 0.9, vel(r, k === 0, d)]);
        }
        return;
      }
      if (o.style === "groove" && o.kicks.length) {
        o.kicks.forEach(function (k) { if (k >= a - 1e-6 && k < b - 1e-6) hits.push(k); });
      }
      if (!hits.length) {
        var pat = o.style === "root"
          ? [[0], [0, bar.sig / 2], [0, 1, 2, 3], null, null][d - 1]
          : [[0], [0, 2.5], [0, 1.5, 2.5], [0, 0.5, 1.5, 2, 2.5, 3.5], null][d - 1];
        if (!pat) { pat = []; for (var e = 0; e < bar.sig; e += 0.5) pat.push(e); }
        pat.forEach(function (x) { if (x < bar.sig) hits.push(a + x); });
      }
      hits.sort(function (x, y) { return x - y; });
      hits.forEach(function (t, i) {
        var c = chordAt(chords, t), end = i + 1 < hits.length ? hits[i + 1] : b;
        var p = near(c.root, c0);
        if (d >= 4 && i % 2 === 1 && r() < 0.5) p = near(tonesOf(c)[2], c0);            // the fifth now and then
        if (d === 5 && i % 4 === 3 && r() < 0.5) p += 12;                                   // an octave up
        out.push([p, t, Math.max(0.2, Math.min(end - t, o.style === "root" ? bar.sig : 1.5) * 0.92), vel(r, Math.abs(t - a) < 1e-6, d)]);
      });
    });
    return out;
  }
  function voicing(c, center) { return tonesOf(c).map(function (p) { return near(p, center); }).sort(function (x, y) { return x - y; }); }
  function chordsPart(o, chords, r) {
    var out = [], c0 = CENTER.chords[o.register] || CENTER.chords.mid, d = o.density;
    chords.forEach(function (c) {
      var v = voicing(c, c0), a = c.beat, len = c.len, hits;
      if (o.style === "pad") hits = [[0, len]];
      else if (o.style === "stabs") {
        hits = [];
        var step = d >= 4 ? 0.5 : 1;
        for (var x = d >= 3 ? 0.5 : 1; x < len; x += step * (d <= 2 ? 2 : 1)) hits.push([x, 0.25]);
        if (!hits.length) hits = [[0, 0.5]];
      } else {
        var st = d <= 2 ? 1 : d <= 4 ? 0.5 : 0.25;
        hits = [];
        for (var y = 0; y < len - 1e-6; y += st) hits.push([y, st * 0.85]);
      }
      hits.forEach(function (h, i) {
        v.forEach(function (p) { out.push([p, a + h[0], h[1] * (o.style === "pad" ? 0.98 : 1), vel(r, i === 0, d) - (o.style === "pad" ? 15 : 0)]); });
      });
    });
    return out;
  }
  function arpPart(o, chords, r) {
    var out = [], c0 = CENTER.arp[o.register] || CENTER.arp.mid, d = o.density, step = d <= 1 ? 1 : d <= 3 ? 0.5 : 0.25;
    chords.forEach(function (c) {
      var v = voicing(c, c0), seq = v.concat(v.map(function (p) { return p + 12; }));
      if (o.style === "down") seq = seq.slice().reverse();
      if (o.style === "updown") seq = seq.concat(seq.slice(1, -1).reverse());
      var k = 0;
      for (var t = 0; t < c.len - 1e-6; t += step, k++) out.push([seq[k % seq.length], c.beat + t, step * 0.9, vel(r, k === 0, d)]);
    });
    return out;
  }
  // rhythm cells of one beat, by density (fractions of the beat where notes start)
  var CELLS = [[[0]], [[0], [0, 0.5]], [[0], [0, 0.5], [0.5]], [[0, 0.5], [0, 0.25, 0.5], [0, 0.5, 0.75]], [[0, 0.25, 0.5, 0.75], [0, 0.5, 0.75], [0, 0.25, 0.5]]];
  function melodyPart(o, chords, r) {
    var out = [], c0 = CENTER.melody[o.register] || CENTER.melody.mid, scale = scaleOf(o.key), d = o.density;
    var cur = near(tonesOf(chords[0])[0], c0);
    function stepIn(p, dir) {
      for (var i = 1; i < 13; i++) { var n = p + dir * i; if (scale.indexOf(pc(n)) >= 0) return n; }
      return p + dir;
    }
    o.bars.forEach(function (bar, bi) {
      var last = bi % 2 === 1;                                    // a breath at the end of each two bars
      for (var k = 0; k < bar.sig; k++) {
        if (last && k >= bar.sig - 1) break;
        var cells = CELLS[d - 1], cell = cells[Math.floor(r() * cells.length)];
        cell.forEach(function (x, j) {
          var t = bar.beat + k + x, c = chordAt(chords, t), strong = x === 0 && (k === 0 || k === Math.floor(bar.sig / 2));
          if (strong) {
            var tones = tonesOf(c), bestP = cur, bd = 99;
            tones.forEach(function (tp) { var n = near(tp, cur); if (Math.abs(n - cur) < bd) { bd = Math.abs(n - cur); bestP = n; } });
            cur = bestP;
          } else if (o.style === "leaps" && r() < 0.35) {
            cur = near(tonesOf(c)[Math.floor(r() * 3)], cur + (r() < 0.5 ? 5 : -5));
          } else {
            var dir = cur > c0 + 7 ? -1 : cur < c0 - 7 ? 1 : (r() < 0.5 ? -1 : 1);
            cur = stepIn(cur, dir);
          }
          var nextX = j + 1 < cell.length ? cell[j + 1] : 1, len = (nextX - x) * 0.9;
          out.push([cur, t, len, vel(r, strong, d)]);
        });
      }
    });
    return out;
  }
  // beat groups of a bar: 4 = 2+2, 7 = 3+2+2 (as a kalamatianos), 5 = 3+2, 6 = 3+3
  function groups(sig) { return { 2: [2], 3: [3], 4: [2, 2], 5: [3, 2], 6: [3, 3], 7: [3, 2, 2] }[sig] || [sig]; }
  function drumsPart(o, r) {
    var out = [], d = o.density;
    o.bars.forEach(function (bar, bi) {
      var a = bar.beat, gs = groups(bar.sig), starts = [], x = 0;
      gs.forEach(function (g) { starts.push(x); x += g; });
      var hat = d <= 1 ? 1 : d <= 4 ? 0.5 : 0.25;
      if (bi === 0 && d >= 2) out.push([CRASH, a, 1, 100]);
      if (o.style === "four" && bar.sig === 4) {
        for (var k = 0; k < 4; k++) { out.push([KICK, a + k, 0.25, vel(r, true, d)]); out.push([OHAT, a + k + 0.5, 0.25, vel(r, false, d) - 10]); }
        [1, 3].forEach(function (k) { out.push([SNARE, a + k, 0.25, vel(r, true, d)]); });
      } else {
        var kicks = [], snares = [];
        if (o.style === "half" && bar.sig === 4) { kicks = [0]; snares = [2]; if (d >= 3) kicks.push(2.5); }
        else if (bar.sig === 4) { kicks = [0, 2]; snares = [1, 3]; if (d >= 3) kicks.push(2.5); if (d >= 5) kicks.push(1.5); }
        else { kicks = [0]; snares = starts.slice(1); if (d >= 3 && starts.length < 2) snares = [Math.floor(bar.sig / 2)]; }
        kicks.forEach(function (k) { out.push([KICK, a + k, 0.25, vel(r, k === 0, d)]); });
        snares.forEach(function (k) { out.push([SNARE, a + k, 0.25, vel(r, true, d)]); });
      }
      if (o.style !== "four" || bar.sig !== 4) for (var h = 0; h < bar.sig - 1e-6; h += hat) out.push([HAT, a + h, Math.min(hat, 0.25), vel(r, Math.abs(h - Math.round(h)) < 1e-6, d) - 15]);
      // a short fill at the end of every fourth bar
      if (d >= 3 && bi % 4 === 3) {
        out = out.filter(function (q) { return !(q[1] >= a + bar.sig - 1 - 1e-6 && q[1] < a + bar.sig && q[0] !== KICK); });
        [[SNARE, 0], [SNARE, 0.25], [TOM_H, 0.5], [TOM_L, 0.75]].forEach(function (f) { out.push([f[0], a + bar.sig - 1 + f[1], 0.25, 90 + Math.round(f[1] * 30)]); });
      }
    });
    return out;
  }
  function compose(opts) {
    var o = {
      role: ROLES.indexOf(opts.role) >= 0 ? opts.role : "bass",
      bars: (opts.bars || []).filter(function (b) { return b && b.sig > 0; }).slice(0, 512),
      key: opts.key || null, context: opts.context || [], kicks: (opts.kicks || []).slice().sort(function (x, y) { return x - y; }),
      density: Math.max(1, Math.min(5, Math.round(opts.density || 3))),
      register: opts.register || "", seed: opts.seed || 1
    };
    o.style = STYLES[o.role].indexOf(opts.style) >= 0 ? opts.style : STYLES[o.role][0];
    if (!o.bars.length) return { notes: [], chords: [], from: "key" };
    var r = rng(o.seed), ch = chordsOf(o.bars, o.context, o.key), notes;
    if (o.role === "bass") notes = bassPart(o, ch.list, r);
    else if (o.role === "chords") notes = chordsPart(o, ch.list, r);
    else if (o.role === "arp") notes = arpPart(o, ch.list, r);
    else if (o.role === "melody") notes = melodyPart(o, ch.list, r);
    else notes = drumsPart(o, r);
    var end = o.bars[o.bars.length - 1].beat + o.bars[o.bars.length - 1].sig;
    notes = notes.filter(function (q) { return q[0] >= 0 && q[0] <= 127 && q[1] < end - 1e-6; })
      .map(function (q) { return [q[0], r3(q[1]), r3(Math.max(0.05, Math.min(q[2], end - q[1]))), Math.max(1, Math.min(127, q[3]))]; })
      .sort(function (x, y) { return x[1] - y[1] || x[0] - y[0]; }).slice(0, MAX_NOTES);
    return { notes: notes, chords: ch.list, from: ch.from };
  }
  // the bars from..to (1-based, both in) under a tempo map of core.js (tempoMap) → [{ beat, sig }]
  function barsOf(map, from, to) {
    var out = [];
    for (var bar = Math.max(1, from); bar <= to && out.length < 512; bar++) {
      var b0 = bar - 1, g = map[0];
      for (var i = 1; i < map.length && map[i].b0 <= b0 + 1e-9; i++) g = map[i];
      out.push({ beat: g.beat + (b0 - g.b0) * g.sig, sig: g.sig });
    }
    return out;
  }
  // What the song plays around a new part, from Studio's data (S = StudioCore):
  // the other MIDI tracks' notes as [pitch, beat, len] and the kick drum's
  // beats (notes 35/36 of drum tracks). skip: the track the part goes on.
  function songInput(S, data, pid, skip) {
    var p = S.find(data, "projects", pid), map = S.tempoMap(p), ctx = [], kicks = [];
    S.tracksOf(data, pid).forEach(function (tr) {
      if (tr.id === skip) return;
      S.clipsOfTrack(data, tr.id).forEach(function (c) {
        if (!S.isMidi(c)) return;
        S.clipNotes(c, 0, Infinity).forEach(function (q) {
          var b = S.beatAtSec(map, q.at), e = S.beatAtSec(map, q.end);
          if (tr.inst === "drums") { if (q.p === 35 || q.p === KICK) kicks.push(r3(b)); }
          else if (ctx.length < 20000) ctx.push([q.p, b, e - b]);
        });
      });
    });
    return { map: map, key: p && p.key ? p.key : null, context: ctx, kicks: kicks };
  }
  // The bars a part takes when none are named: the loop when it is on, else 1-8.
  function defaultBars(S, p, map) {
    if (p && p.loop && p.loop.on && p.loop.b - p.loop.a >= S.MIN_LEN) {
      var a = S.barBeatAt(map, p.loop.a), b = S.barBeatAt(map, p.loop.b - 1e-3);
      return [a.bar, Math.max(a.bar, b.bar)];
    }
    return [1, 8];
  }
  // A part's notes (beats from the song's start) as a MIDI clip's fields:
  // { at, len, n: [[pitch, sec, len, vel]] } from beat `from` to beat `to`.
  function toClip(S, map, notes, from, to) {
    var at = S.secAtBeat(map, from), len = S.secAtBeat(map, to) - at;
    return { at: at, len: len, n: notes.map(function (q) {
      var s = S.secAtBeat(map, q[1]), e = S.secAtBeat(map, q[1] + q[2]);
      return [q[0], Math.round((s - at) * 1e6) / 1e6, Math.max(S.MIN_NOTE || 0.01, Math.round((e - s) * 1e6) / 1e6), q[3]];
    }) };
  }
  var api = { VERSION: "1.0.0", ROLES: ROLES, STYLES: STYLES, INST: INST, compose: compose, barsOf: barsOf, pitchOf: pitchOf, bestChord: bestChord, KICK: KICK,
              songInput: songInput, defaultBars: defaultBars, toClip: toClip };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StudioCompose = api;
})(typeof window !== "undefined" ? window : this);
