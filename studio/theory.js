// ============================================================
// orOS Studio — score check and dromoi (v1.0.0, STUDIO-TH TH-1)
// Reads the MIDI parts of a song and lists the places a player or an
// arranger would question. It never changes a note: every finding is a
// question, answered by ear. No model and no network; pure, so the
// Studio command `review`, the checks after `compose`/`part` and the
// tests run the same code (Node too).
//   check({ parts: [{ id, name, inst, notes: [[pitch, beat, len, vel]] }],
//           chords?: [{ beat, len, root, q }], dromos?: { k, d },
//           where?: beat → { bar, beat }, sig?: 4, bpm?: 120,
//           focus?: part id (only findings that involve it), lang? }) →
//     { findings: [{ id, sev, at, bar, beat, parts, text }],
//       chords, guess: { k, d, fit } | null, counts, accepted }
//   Checks: C clashes (m2/m9 held against each other), P parallel 5ths
//   and octaves between single lines (doubled lines left out), N notes
//   outside the chord not resolved by step (passing, neighbour,
//   appoggiatura, suspension, retardation, pedal, anticipation and
//   escape tones accepted), L close intervals low down, R instrument
//   ranges, H duplicate/overlapping/tiny notes, D notes outside a dromos
//   (information only).
//   guess(parts) → the dromos or scale the notes fit best;
//   partsOf(S, data, pid, opts) → the input from Studio's data (S =
//   StudioCore); lines(result, lang, max) → the findings as text, the
//   first `max` and «and N more».
// Ideas after owoevan-dev/music-skill `review` (MIT): which questions a
// score review asks, the held-clash and doubled-octave rules. The code
// is original.
// ============================================================
(function (root) {
  "use strict";
  var TICK = 96;                                   // ticks per beat for «the same attack»
  var PCN = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  // Chords the check knows (intervals from the root). The guess prefers
  // triads; 7ths and others win only when their notes really sound.
  var QUAL = { maj: [0, 4, 7], min: [0, 3, 7], dim: [0, 3, 6], aug: [0, 4, 8], sus2: [0, 2, 7], sus4: [0, 5, 7],
    "5": [0, 7], "6": [0, 4, 7, 9], m6: [0, 3, 7, 9], "7": [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10],
    m7b5: [0, 3, 6, 10], dim7: [0, 3, 6, 9], add9: [0, 2, 4, 7], madd9: [0, 2, 3, 7], "7sus4": [0, 5, 7, 10] };
  var GUESS_Q = ["maj", "min", "dim", "sus4", "7", "maj7", "m7", "m7b5", "dim7", "6", "m6"];
  var QSYM = { maj: "", min: "m", dim: "dim", aug: "aug", sus2: "sus2", sus4: "sus4", "5": "5", "6": "6", m6: "m6", "7": "7",
    maj7: "maj7", m7: "m7", m7b5: "m7b5", dim7: "dim7", add9: "add9", madd9: "madd9", "7sus4": "7sus4" };
  // The lowest note the LOWER note of an interval should sit on before a
  // voicing turns muddy (the common arranging chart; ears decide).
  var LOW_LIMIT = { 1: 52, 2: 51, 3: 48, 4: 46, 5: 46, 6: 47, 7: 34, 8: 43, 9: 41, 10: 41, 11: 41, 13: 40, 14: 39, 15: 36, 16: 34 };
  var IV = { 1: "m2", 2: "M2", 3: "m3", 4: "M3", 5: "P4", 6: "A4", 7: "P5", 8: "m6", 9: "M6", 10: "m7", 11: "M7", 13: "m9", 14: "M9", 15: "m10", 16: "M10" };
  // Practical ranges: [low, high, comfortable top or 0]. Approximate.
  var RANGES = { bass: [28, 67, 60], guitar: [40, 86, 81], bouzouki: [48, 88, 84], baglamas: [62, 93, 88], piano: [21, 108, 0],
    keys: [28, 103, 0], organ: [36, 96, 0], pad: [36, 100, 0], violin: [55, 100, 93], viola: [48, 88, 81], cello: [36, 81, 72],
    flute: [60, 96, 91], clarinet: [50, 94, 86], sax: [49, 81, 77], trumpet: [54, 84, 79], trombone: [40, 77, 70], brass: [40, 84, 79],
    accordion: [41, 93, 0], soprano: [60, 81, 77], alto: [53, 74, 70], tenor: [48, 69, 65], baritone: [43, 65, 62],
    bassvoice: [40, 64, 60], voice: [40, 81, 0] };
  // Track names (EN, EL, DE) and Studio's instruments → a range above
  // i18n-inline-ok: Greek instrument words matched in track names (data, no UI text)
  var ALIASES = { "μπουζούκι": "bouzouki", "μπουζουκι": "bouzouki", "μπαγλαμάς": "baglamas", "μπαγλαμας": "baglamas", "κιθάρα": "guitar",
    "κιθαρα": "guitar", "gitarre": "guitar", "μπάσο": "bass", "μπασο": "bass", "bass": "bass", "bass guitar": "bass", "πιάνο": "piano", "πιανο": "piano",
    "klavier": "piano", "epiano": "keys", "rhodes": "keys", "strings": "pad", "έγχορδα": "pad", "εγχορδα": "pad", "streicher": "pad",
    "βιολί": "violin", "βιολι": "violin", "geige": "violin", "violine": "violin", "βιόλα": "viola", "τσέλο": "cello", "τσελο": "cello",
    "φλάουτο": "flute", "φλαουτο": "flute", "flöte": "flute", "κλαρίνο": "clarinet", "κλαρινο": "clarinet", "klarinette": "clarinet",
    "σαξόφωνο": "sax", "σαξοφωνο": "sax", "saxophon": "sax", "τρομπέτα": "trumpet", "trompete": "trumpet", "τρομπόνι": "trombone",
    "posaune": "trombone", "ακορντεόν": "accordion", "ακορντεον": "accordion", "akkordeon": "accordion", "όργανο": "organ", "orgel": "organ",
    "lead": "voice", "melody": "voice", "vocal": "voice", "vocals": "voice", "voice": "voice", "φωνή": "voice", "φωνη": "voice",
    "μελωδία": "voice", "μελωδια": "voice", "gesang": "voice", "stimme": "voice", "melodie": "voice", "pad": "pad", "organ": "organ",
    "piano": "piano", "keys": "keys", "guitar": "guitar", "bouzouki": "bouzouki", "baglamas": "baglamas", "violin": "violin",
    "viola": "viola", "cello": "cello", "flute": "flute", "clarinet": "clarinet", "sax": "sax", "saxophone": "sax", "trumpet": "trumpet",
    "trombone": "trombone", "brass": "brass", "accordion": "accordion", "soprano": "soprano", "alto": "alto", "tenor": "tenor",
    "baritone": "baritone" };
  var INST_KIND = { piano: "piano", epiano: "keys", organ: "organ", strings: "pad", lead: "voice", bass: "bass" };
  var UNPITCHED = /drum|perc|κρουστ|ντραμ|τύμπαν|schlagzeug/i;
  // Dromoi and scales as pitch classes from the tonic. Houzam and Segah
  // need quarter tones: MIDI cannot tell them apart, so they are left out.
  var DROMOI = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], niaventi: [0, 2, 3, 5, 7, 8, 11],
    rast: [0, 2, 4, 5, 7, 9, 10], usak: [0, 1, 3, 5, 7, 8, 10], hijaz: [0, 1, 4, 5, 7, 8, 10], hijazkiar: [0, 1, 4, 5, 7, 8, 11],
    sabah: [0, 2, 3, 4, 7, 8, 10], pireotikos: [0, 1, 4, 6, 7, 8, 11], nikriz: [0, 2, 3, 6, 7, 9, 10] };
  var D_ORDER = ["major", "minor", "niaventi", "rast", "usak", "hijaz", "hijazkiar", "sabah", "pireotikos", "nikriz"];
  var MAX_NOTES = 20000;

  function pc(n) { return ((n % 12) + 12) % 12; }
  function name(p) { return PCN[pc(p)] + (Math.floor(p / 12) - 1); }
  function tk(b) { return Math.round(b * TICK); }
  function chordName(c) { return c ? PCN[c.root] + QSYM[c.q] : ""; }
  function tonesOf(c) { return (QUAL[c.q] || QUAL.maj).map(function (x) { return pc(c.root + x); }); }

  function kindOf(part) {
    var words = [String(part.range || ""), String(part.name || "")].map(function (s) { return s.toLowerCase().trim(); });
    for (var i = 0; i < words.length; i++) {
      if (!words[i]) continue;
      if (ALIASES[words[i]]) return ALIASES[words[i]];
      var ws = words[i].split(/[\s_\-0-9.,()]+/);
      for (var j = 0; j < ws.length; j++) if (ALIASES[ws[j]]) return ALIASES[ws[j]];
    }
    return INST_KIND[part.inst] || null;
  }
  function unpitched(part) { return part.inst === "drums" || (!kindOf(part) && UNPITCHED.test(String(part.name || ""))); }

  // ---------- the chords ----------
  // The chord that best explains the pitches sounding in beats a..b.
  function bestChord(notes, a, b) {
    var w = new Array(12).fill(0), sum = 0, lowest = 999;
    notes.forEach(function (q) {
      var o = Math.min(b, q[1] + q[2]) - Math.max(a, q[1]);
      if (o <= 1e-6) return;
      w[pc(q[0])] += o; sum += o;
      if (q[0] < lowest) lowest = q[0];
    });
    if (sum < 0.25) return null;
    var best = null, score = -1e9;
    for (var r = 0; r < 12; r++) {
      GUESS_Q.forEach(function (q) {
        var t = QUAL[q].map(function (x) { return pc(r + x); }), s = 0, weak = 0;
        for (var i = 0; i < 12; i++) s += t.indexOf(i) >= 0 ? w[i] : -0.6 * w[i];
        t.forEach(function (x) { if (w[x] < sum * 0.05) weak++; });       // a chord tone that does not sound
        s += w[r] * 0.3 + (pc(lowest) === r ? sum * 0.15 : 0) - weak * sum * 0.25 - (t.length - 3) * sum * 0.1 - (q === "dim" ? sum * 0.1 : 0);
        if (s > score + 1e-9) { score = s; best = { root: r, q: q }; }
      });
    }
    return best;
  }
  // One chord per bar, or per half bar where the song changes there.
  // bars: [{ beat, sig }]
  function chordsOf(notes, bars) {
    var out = [];
    bars.forEach(function (bar) {
      var whole = bestChord(notes, bar.beat, bar.beat + bar.sig);
      if (!whole) return;
      if (bar.sig >= 4 && bar.sig % 2 === 0) {
        var h = bar.sig / 2, x = bestChord(notes, bar.beat, bar.beat + h), y = bestChord(notes, bar.beat + h, bar.beat + bar.sig);
        if (x && y && (x.root !== y.root || x.q !== y.q)) {
          out.push({ beat: bar.beat, len: h, root: x.root, q: x.q });
          out.push({ beat: bar.beat + h, len: h, root: y.root, q: y.q });
          return;
        }
      }
      out.push({ beat: bar.beat, len: bar.sig, root: whole.root, q: whole.q });
    });
    return out;
  }
  function chordAt(chords, beat) {
    for (var i = 0; i < chords.length; i++) if (chords[i].beat - 1e-6 <= beat && beat < chords[i].beat + chords[i].len - 1e-6) return chords[i];
    return null;
  }

  // ---------- the parts ----------
  // Top note per attack, when the part is (almost) a single line; else null.
  function lineOf(notes) {
    var by = {}, keys = [];
    notes.forEach(function (q) { var k = tk(q[1]); if (!by[k]) { by[k] = []; keys.push(k); } by[k].push(q); });
    if (!keys.length) return null;
    var single = keys.filter(function (k) { return by[k].length === 1; }).length / keys.length;
    if (single < 0.9) return null;
    keys.sort(function (a, b) { return a - b; });
    return keys.map(function (k) { return by[k].reduce(function (m, q) { return q[0] > m[0] ? q : m; }); });
  }
  function pitched(parts, skip) {
    var out = [];
    parts.forEach(function (pt) {
      if (unpitched(pt) || (skip && skip[pt.id])) return;
      pt.notes.forEach(function (q) { out.push({ on: q[1], end: q[1] + q[2], p: q[0], part: pt.id }); });
    });
    return out.sort(function (a, b) { return a.on - b.on || a.p - b.p; });
  }

  // ---------- the checks ----------
  function checkClashes(o) {
    var items = pitched(o.parts, o.allow), found = [], active = [];
    items.forEach(function (n) {
      active = active.filter(function (a) { return a.end - n.on >= 0.5 - 1e-9; });
      active.forEach(function (a) {
        var d = Math.abs(n.p - a.p);
        if (d !== 1 && d !== 13) return;
        var ov = Math.min(n.end, a.end) - n.on;
        if (ov < 0.5 - 1e-9 || Math.max(n.end - n.on, a.end - a.on) < 0.75 - 1e-9) return;
        var exposed = o.isBar(n.on);
        found.push({ id: "C", sev: exposed ? "clash" : "warn", at: n.on, parts: uniq([n.part, a.part]),
          lo: name(Math.min(n.p, a.p)), hi: name(Math.max(n.p, a.p)), iv: d === 1 ? "m2" : "m9", exposed: exposed, ov: ov });
      });
      if (n.end - n.on >= 0.5 - 1e-9) active.push(n);
    });
    return found;
  }
  function checkParallels(o) {
    var lines = {}, ids = [], found = [], doubled = 0;
    o.parts.forEach(function (pt) {
      if (unpitched(pt)) return;
      var ln = lineOf(pt.notes);
      if (ln && ln.length > 1) { lines[pt.id] = ln; ids.push(pt.id); }
    });
    for (var i = 0; i < ids.length; i++) for (var j = i + 1; j < ids.length; j++) {
      var A = lines[ids[i]], B = lines[ids[j]], at = {}, shared = [];
      B.forEach(function (q, k) { at[tk(q[1])] = k; });
      A.forEach(function (q, k) { if (at[tk(q[1])] !== undefined) shared.push([k, at[tk(q[1])]]); });
      var size = shared.map(function (s) { var d = Math.abs(A[s[0]][0] - B[s[1]][0]) % 12; return d === 7 ? "5" : d === 0 ? "8" : ""; });
      for (var m = 1; m < shared.length; m++) {
        var k0 = shared[m - 1][0], j0 = shared[m - 1][1], k1 = shared[m][0], j1 = shared[m][1];
        if (!size[m] || size[m] !== size[m - 1] || k1 !== k0 + 1 || j1 !== j0 + 1) continue;
        var da = A[k1][0] - A[k0][0], db = B[j1][0] - B[j0][0];
        if (!da || !db || (da > 0) !== (db > 0)) continue;
        if (A[k1][1] - (A[k0][1] + A[k0][2]) > 0.5 || B[j1][1] - (B[j0][1] + B[j0][2]) > 0.5) continue;
        var lo = Math.max(0, m - 4), hi = Math.min(shared.length, m + 4), eights = 0;
        for (var x = lo; x < hi; x++) if (size[x] === "8") eights++;
        if (size[m] === "8" && eights / Math.max(1, hi - lo) >= 0.75) { doubled++; continue; }   // a line doubled on purpose
        found.push({ id: "P", sev: "warn", at: A[k1][1], parts: [ids[i], ids[j]], kind: size[m],
          from: name(A[k0][0]) + "/" + name(B[j0][0]), to: name(A[k1][0]) + "/" + name(B[j1][0]) });
      }
    }
    return { found: found, doubled: doubled };
  }
  function motion(a, b) {
    if (a === null || b === null) return null;
    var d = b - a;
    return d === 0 ? 0 : (d > 0 ? 1 : -1) * (Math.abs(d) <= 2 ? 1 : 2);
  }
  // The usual names of embellishing tones, from the motion into and out of
  // a note outside the chord (0 held, ±1 step, ±2 leap, null a rest).
  function embellishment(ap, dp, continues, anticipates) {
    if (ap === 0) return continues ? "pedal" : dp === -1 ? "suspension" : dp === 1 ? "retardation" : null;
    if (continues) return anticipates ? "anticipation" : null;
    if (dp === 1 || dp === -1) {
      if (ap === 1 || ap === -1) return ap === dp ? "passing" : "neighbour";
      return ap === 2 || ap === -2 ? "appoggiatura" : "left by step";
    }
    if ((dp === 2 || dp === -2) && (ap === 1 || ap === -1) && ap * dp < 0) return "escape";
    return null;
  }
  function checkNonChord(o) {
    var found = [], accepted = 0;
    if (!o.chords.length) return { found: found, accepted: 0 };
    o.parts.forEach(function (pt) {
      if (unpitched(pt)) return;
      var ln = lineOf(pt.notes);
      if (!ln) return;                                // chord parts are voiced from the chords
      ln.forEach(function (q, i) {
        var p = q[0], on = q[1], d = q[2], c = chordAt(o.chords, on);
        if (!c || tonesOf(c).indexOf(pc(p)) >= 0) return;
        var onBeat = Math.abs(on - Math.round(on)) < 1e-3;
        if (d < 0.5 - 1e-9 && !onBeat) { accepted++; return; }
        var prev = i > 0 ? ln[i - 1] : null, nxt = i + 1 < ln.length ? ln[i + 1] : null;
        var pp = prev && on - (prev[1] + prev[2]) <= 0.5 ? prev[0] : null, np = nxt && nxt[1] - (on + d) <= 0.5 ? nxt[0] : null;
        var cEnd = c.beat + c.len, continues = on + d > cEnd + 1e-6, nc = continues ? chordAt(o.chords, cEnd) : null;
        var inNext = nc && tonesOf(nc).indexOf(pc(p)) >= 0, antic = continues && inNext && cEnd - on <= 1 + 1e-6;
        if (continues && inNext && !antic) return;    // held into a chord it belongs to
        if (embellishment(motion(pp, p), motion(p, np), continues, antic)) { accepted++; return; }
        found.push({ id: "N", sev: "warn", at: on, parts: [pt.id], note: name(p), chord: chordName(c),
          left: np === null ? "end" : Math.abs(np - p) > 2 ? "leap" : "step", next: np === null ? "" : name(np) });
      });
    });
    return { found: found, accepted: accepted };
  }
  function checkLow(o) {
    var items = pitched(o.parts, o.allow), found = [], seen = {}, starts = {};
    o.parts.forEach(function (pt) {
      var by = {};
      pt.notes.forEach(function (q) { var k = tk(q[1]); (by[k] = by[k] || {})[pc(q[0])] = 1; });
      starts[pt.id] = by;
    });
    for (var i = 0; i < items.length; i++) {
      var a = items[i];
      if (a.p >= 52) continue;                        // no limit reaches above E3
      for (var j = i + 1; j < items.length && items[j].on < a.end; j++) {
        var b = items[j], lo = Math.min(a.p, b.p), hi = Math.max(a.p, b.p), d = hi - lo;
        if (!LOW_LIMIT[d] || lo >= LOW_LIMIT[d]) continue;
        if (Math.min(a.end, b.end) - Math.max(a.on, b.on) < 0.5 - 1e-9) continue;
        if (a.part === b.part && (d === 5 || d === 7) && Object.keys(starts[a.part][tk(a.on)] || {}).length === 2) continue;   // a power chord on purpose
        var at = Math.max(a.on, b.on), key = tk(at) + ":" + lo + ":" + hi;
        if (seen[key]) continue;
        seen[key] = 1;
        found.push({ id: "L", sev: "warn", at: at, parts: uniq([a.part, b.part]), iv: IV[d], lo: name(lo), hi: name(hi), limit: name(LOW_LIMIT[d]) });
      }
    }
    return found;
  }
  function checkRanges(o) {
    var found = [];
    o.parts.forEach(function (pt) {
      var kind = kindOf(pt);
      if (!kind || !pt.notes.length || unpitched(pt)) return;
      var r = RANGES[kind], out = pt.notes.filter(function (q) { return q[0] < r[0] || q[0] > r[1]; });
      if (out.length) found.push({ id: "R", sev: "warn", at: out[0][1], parts: [pt.id], n: out.length, lo: name(r[0]), hi: name(r[1]) });
      if (r[2]) {
        var high = pt.notes.filter(function (q) { return q[0] > r[2]; }).length;
        if (high / pt.notes.length > 0.25) found.push({ id: "Rt", sev: "info", at: pt.notes[0][1], parts: [pt.id], pct: Math.round(high * 100 / pt.notes.length), top: name(r[2]) });
      }
    });
    return found;
  }
  function checkHygiene(o) {
    var found = [], tiny = 0.005 * o.bpm / 60;
    o.parts.forEach(function (pt) {
      var ns = pt.notes.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }), dup = 0, short = 0, f1 = null, f2 = null;
      ns.forEach(function (q, k) {
        if (q[2] < tiny) { short++; if (f2 === null) f2 = q[1]; }
        var pr = k ? ns[k - 1] : null;
        if (pr && pr[0] === q[0] && (Math.abs(pr[1] - q[1]) < 1e-6 || pr[1] + pr[2] > q[1] + 1e-6)) { dup++; if (f1 === null) f1 = q[1]; }
      });
      if (dup) found.push({ id: "H", sev: "warn", at: f1, parts: [pt.id], n: dup });
      if (short) found.push({ id: "Hs", sev: "warn", at: f2, parts: [pt.id], n: short });
    });
    return found;
  }
  // Q2 (Chris 2026-12-15): notes outside the dromos are information only.
  function checkDromos(o) {
    var found = [], dr = o.dromos;
    if (!dr || !DROMOI[dr.d]) return found;
    var set = DROMOI[dr.d].map(function (x) { return pc(dr.k + x); });
    o.parts.forEach(function (pt) {
      if (unpitched(pt)) return;
      var out = pt.notes.filter(function (q) { return set.indexOf(pc(q[0])) < 0; });
      if (out.length) found.push({ id: "D", sev: "info", at: out[0][1], parts: [pt.id], n: out.length, note: name(out[0][0]), dromos: dr.d, root: PCN[pc(dr.k)] });
    });
    return found;
  }

  // ---------- the dromos the notes fit ----------
  // Weighted by length; the tonic is the key's when given, else the note
  // the lines end on or sit on most. → { k, d, fit 0..1 } | null
  function guess(parts, key) {
    var w = new Array(12).fill(0), sum = 0, last = null, lastAt = -1;
    parts.forEach(function (pt) {
      if (unpitched(pt)) return;
      pt.notes.forEach(function (q) {
        var x = Math.min(q[2], 4);
        w[pc(q[0])] += x; sum += x;
        if (q[1] > lastAt) { lastAt = q[1]; last = pc(q[0]); }
      });
    });
    if (sum < 1) return null;
    var tonics = key && key.k >= 0 ? [pc(key.k)] : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    var best = null;
    tonics.forEach(function (t) {
      D_ORDER.forEach(function (d) {
        var set = DROMOI[d].map(function (x) { return pc(t + x); }), fit = 0;
        set.forEach(function (x) { fit += w[x]; });
        fit /= sum;
        // the tonic sounding, and the line ending on it, tell apart modes of one set
        var s = fit + (w[t] / sum) * 0.25 + (last === t ? 0.05 : 0) - D_ORDER.indexOf(d) * 1e-4;
        if (!best || s > best.s + 1e-9) best = { k: t, d: d, fit: Math.round(fit * 100) / 100, s: s };
      });
    });
    return best ? { k: best.k, d: best.d, fit: best.fit } : null;
  }

  function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }
  var SEV = { clash: 0, warn: 1, info: 2 };
  function check(o) {
    o = o || {};
    var total = 0, parts = (o.parts || []).map(function (pt) {
      var ns = (pt.notes || []).filter(function (q) { return q && isFinite(q[0]) && isFinite(q[1]) && isFinite(q[2]) && q[2] > 0; });
      ns = ns.slice(0, Math.max(0, MAX_NOTES - total)); total += ns.length;
      return { id: pt.id, name: pt.name || "", inst: pt.inst || "", range: pt.range || "", notes: ns.sort(function (a, b) { return a[1] - b[1] || a[0] - b[0]; }) };
    });
    var sig = o.sig || 4, bpm = o.bpm || 120;
    var where = o.where || function (b) { var bar = Math.floor(b / sig + 1e-9); return { bar: bar + 1, beat: Math.round((b - bar * sig + 1) * 100) / 100 }; };
    var isBar = o.isBar || function (b) { var w = where(b); return Math.abs(w.beat - 1) < 1e-3; };
    var allow = {};
    parts.forEach(function (pt) { if (/drone|ison|ίσο|ισοκράτ/i.test(pt.name)) allow[pt.id] = 1; });
    var chords = o.chords;
    if (!chords) {
      // the harmony comes from the parts that play chords (and the bass),
      // so the lines being judged do not make their own chords
      var all = [], end = 0, src = parts.filter(function (pt) { return !unpitched(pt) && pt.notes.length && !lineOf(pt.notes); });
      if (src.length) src = src.concat(parts.filter(function (pt) { return src.indexOf(pt) < 0 && kindOf(pt) === "bass"; }));
      else src = parts.filter(function (pt) { return !unpitched(pt); });
      src.forEach(function (pt) { pt.notes.forEach(function (q) { all.push(q); }); });
      parts.forEach(function (pt) { pt.notes.forEach(function (q) { end = Math.max(end, q[1] + q[2]); }); });
      var bars = o.bars || [];
      if (!bars.length) for (var b = 0; b < end && bars.length < 2000; b += sig) bars.push({ beat: b, sig: sig });
      chords = chordsOf(all, bars);
    }
    var ctx = { parts: parts, chords: chords, allow: allow, isBar: isBar, bpm: bpm, dromos: o.dromos || null };
    var par = checkParallels(ctx), nct = checkNonChord(ctx);
    var findings = [].concat(checkClashes(ctx), par.found, nct.found, checkLow(ctx), checkRanges(ctx), checkHygiene(ctx), checkDromos(ctx));
    if (o.focus) findings = findings.filter(function (f) { return f.parts.indexOf(o.focus) >= 0; });
    var names = {};
    parts.forEach(function (pt) { names[pt.id] = pt.name || pt.id; });
    findings.forEach(function (f) { var w = where(f.at); f.bar = w.bar; f.beat = w.beat; f.names = f.parts.map(function (id) { return names[id]; }); });
    findings.sort(function (a, b) { return SEV[a.sev] - SEV[b.sev] || a.at - b.at; });
    var counts = {};
    findings.forEach(function (f) { var k = f.id.charAt(0); counts[k] = (counts[k] || 0) + 1; });
    if (o.lang) findings.forEach(function (f) { f.text = text(f, o.lang); });
    return { findings: findings, chords: chords, guess: guess(parts, o.key), counts: counts, accepted: nct.accepted, doubled: par.doubled };
  }

  // ---------- the words ----------
  var T = {
    en: { at: "Bar {bar}, beat {beat}: ", C: "{lo} and {hi} rub ({iv}) between {parts}", Cx: ", on the downbeat",
      C1: "{lo} and {hi} rub ({iv}) {in} {parts}",
      P: "parallel {kind} between {parts} ({from} → {to})", k5: "fifths", k8: "octaves",
      N: "{note} {in} {parts} is outside {chord} and {left}", Lend: "the line ends on it", Lleap: "leaps away to {next}", Lstep: "does not resolve by step",
      L: "{iv} {lo}–{hi} {in} {parts} is muddy this low (keep its lower note from {limit} up)",
      R: "{parts}: {n} notes outside the usual range ({lo}–{hi})", Rt: "{parts}: {pct} % of the notes sit above the comfortable top ({top})",
      H: "{parts}: {n} doubled or overlapping notes of one pitch", Hs: "{parts}: {n} notes shorter than 5 ms",
      D: "{parts}: {n} notes outside {dromos} on {root} (information, e.g. {note})",
      R1: "{parts}: 1 note outside the usual range ({lo}–{hi})", H1: "{parts}: 1 doubled or overlapping note of one pitch", Hs1: "{parts}: 1 note shorter than 5 ms",
      D1: "{parts}: 1 note outside {dromos} on {root} (information: {note})",
      more: "… and {n} more", none: "The score check found nothing to question.",
      guess: "The notes fit {dromos} on {root} ({pct} %).", and: " and ", in1: "in", in2: "in",
      d: { major: "major", minor: "natural minor", niaventi: "niaventi (harmonic minor)", rast: "rast", usak: "usak / kiourdi", hijaz: "hijaz",
        hijazkiar: "hijazkiar", sabah: "sabah", pireotikos: "pireotikos", nikriz: "nikriz" } },
    el: { at: "Μέτρο {bar}, χτύπος {beat}: ", C: "τα {lo} και {hi} τρίβονται ({iv}) ανάμεσα σε {parts}", Cx: ", στο πρώτο χτύπο",
      C1: "τα {lo} και {hi} τρίβονται ({iv}) μέσα {in} {parts}",
      P: "παράλληλες {kind} ανάμεσα σε {parts} ({from} → {to})", k5: "πέμπτες", k8: "οκτάβες",
      N: "το {note} {in} {parts} είναι έξω από τη {chord} και {left}", Lend: "η γραμμή τελειώνει εκεί", Lleap: "φεύγει με πήδημα στο {next}", Lstep: "δεν λύνεται με βήμα",
      L: "το {iv} {lo}–{hi} {in} {parts} θολώνει τόσο χαμηλά (κράτα τη χαμηλή νότα από {limit} και πάνω)",
      R: "{parts}: {n} νότες έξω από τη συνηθισμένη έκταση ({lo}–{hi})", Rt: "{parts}: το {pct} % των νοτών είναι πάνω από το άνετο ψηλό ({top})",
      H: "{parts}: {n} διπλές ή επικαλυπτόμενες νότες ίδιου τόνου", Hs: "{parts}: {n} νότες μικρότερες από 5 ms",
      D: "{parts}: {n} νότες έξω από τον δρόμο {dromos} στο {root} (πληροφορία, π.χ. {note})",
      R1: "{parts}: 1 νότα έξω από τη συνηθισμένη έκταση ({lo}–{hi})", H1: "{parts}: 1 διπλή ή επικαλυπτόμενη νότα ίδιου τόνου", Hs1: "{parts}: 1 νότα μικρότερη από 5 ms",
      D1: "{parts}: 1 νότα έξω από τον δρόμο {dromos} στο {root} (πληροφορία: {note})",
      more: "… και {n} ακόμη", none: "Ο έλεγχος παρτιτούρας δεν βρήκε κάτι για συζήτηση.",
      guess: "Οι νότες ταιριάζουν στο {dromos} στο {root} ({pct} %).", and: " και ", in1: "στο", in2: "στα",
      d: { major: "ματζόρε", minor: "φυσικό μινόρε", niaventi: "νιαβέντ (αρμονικό μινόρε)", rast: "ραστ", usak: "ουσάκ / κιουρντί", hijaz: "χιτζάζ",
        hijazkiar: "χιτζαζκιάρ", sabah: "σαμπάχ", pireotikos: "πειραιώτικο", nikriz: "νικρίζ" } },
    de: { at: "Takt {bar}, Schlag {beat}: ", C: "{lo} und {hi} reiben sich ({iv}) zwischen {parts}", Cx: ", auf der Eins",
      C1: "{lo} und {hi} reiben sich ({iv}) {in} {parts}",
      P: "{kind} zwischen {parts} ({from} → {to})", k5: "Quintparallelen", k8: "Oktavparallelen",
      N: "{note} {in} {parts} liegt außerhalb von {chord} und {left}", Lend: "die Linie endet darauf", Lleap: "springt weiter zu {next}", Lstep: "löst sich nicht schrittweise auf",
      L: "{iv} {lo}–{hi} {in} {parts} klingt so tief matschig (die untere Note ab {limit})",
      R: "{parts}: {n} Noten außerhalb des üblichen Umfangs ({lo}–{hi})", Rt: "{parts}: {pct} % der Noten liegen über der bequemen Höhe ({top})",
      H: "{parts}: {n} doppelte oder überlappende Noten gleicher Höhe", Hs: "{parts}: {n} Noten kürzer als 5 ms",
      D: "{parts}: {n} Noten außerhalb von {dromos} auf {root} (zur Info, z. B. {note})",
      R1: "{parts}: 1 Note außerhalb des üblichen Umfangs ({lo}–{hi})", H1: "{parts}: 1 doppelte oder überlappende Note gleicher Höhe", Hs1: "{parts}: 1 Note kürzer als 5 ms",
      D1: "{parts}: 1 Note außerhalb von {dromos} auf {root} (zur Info: {note})",
      more: "… und {n} weitere", none: "Die Partiturprüfung hat nichts zu fragen gefunden.",
      guess: "Die Noten passen zu {dromos} auf {root} ({pct} %).", and: " und ", in1: "in", in2: "in",
      d: { major: "Dur", minor: "natürliches Moll", niaventi: "Niaventi (harmonisches Moll)", rast: "Rast", usak: "Usak / Kiourdi", hijaz: "Hijaz",
        hijazkiar: "Hijazkiar", sabah: "Sabah", pireotikos: "Pireotikos", nikriz: "Nikriz" } }
  };
  function langOf(l) { l = String(l || "en").slice(0, 2).toLowerCase(); return T[l] ? l : "en"; }
  function fill(s, v) { return s.replace(/\{(\w+)\}/g, function (m, k) { return v[k] !== undefined ? v[k] : m; }); }
  function text(f, lang) {
    var L = T[langOf(lang)], v = {}, k;
    for (k in f) v[k] = f[k];
    v.parts = (f.names || f.parts).map(function (x) { return "«" + x + "»"; }).join(L.and);
    v["in"] = f.parts.length > 1 ? L.in2 : L.in1;
    var s, one = f.n === 1 && L[f.id + "1"] ? f.id + "1" : f.id;
    if (f.id === "C") s = fill(f.parts.length > 1 ? L.C : L.C1, v) + (f.exposed ? L.Cx : "");
    else if (f.id === "P") { v.kind = L["k" + f.kind]; s = fill(L.P, v); }
    else if (f.id === "N") { v.left = fill(f.left === "end" ? L.Lend : f.left === "leap" ? L.Lleap : L.Lstep, v); s = fill(L.N, v); }
    else if (f.id === "D") { v.dromos = L.d[f.dromos] || f.dromos; s = fill(L[one], v); }
    else s = fill(L[one], v);
    return f.id === "R" || f.id === "Rt" || f.id === "H" || f.id === "Hs" || f.id === "D" ? s : fill(L.at, v) + s;
  }
  // The findings as lines: the first `max`, then «… and N more».
  function lines(res, lang, max) {
    var L = T[langOf(lang)], fs = res.findings, m = max || 8, out = fs.slice(0, m).map(function (f) { return text(f, lang); });
    if (fs.length > m) out.push(fill(L.more, { n: fs.length - m }));
    return out;
  }
  function guessLine(g, lang) {
    if (!g) return "";
    var L = T[langOf(lang)];
    return fill(L.guess, { dromos: L.d[g.d] || g.d, root: PCN[g.k], pct: Math.round(g.fit * 100) });
  }
  function noneLine(lang) { return T[langOf(lang)].none; }

  // ---------- from Studio's data ----------
  // S = StudioCore. The MIDI tracks of a project as check() parts (beats
  // from the song's start), its bars, where(beat) and the key.
  // opts: { tracks: [ids] (only these), from, to (beats) }
  function partsOf(S, data, pid, opts) {
    opts = opts || {};
    var p = S.find(data, "projects", pid), map = S.tempoMap(p), parts = [], end = 0;
    S.tracksOf(data, pid).forEach(function (tr) {
      if (tr.bus === 1 || tr.mute) return;
      if (opts.tracks && opts.tracks.indexOf(tr.id) < 0) return;
      var notes = [];
      S.clipsOfTrack(data, tr.id).forEach(function (c) {
        if (!S.isMidi(c)) return;
        S.clipNotes(c, 0, Infinity).forEach(function (q) {
          var b = S.beatAtSec(map, q.s), e = S.beatAtSec(map, q.end);
          if (opts.from !== undefined && (b < opts.from - 1e-6 || b >= opts.to - 1e-6)) return;
          notes.push([q.p, Math.round(b * 1e4) / 1e4, Math.round((e - b) * 1e4) / 1e4, q.v]);
          end = Math.max(end, e);
        });
      });
      if (notes.length) parts.push({ id: tr.id, name: tr.name || "", inst: tr.inst || "", notes: notes });
    });
    var bars = [];
    for (var bar = 1; bars.length < 4000; bar++) {
      var b0 = bar - 1, g = map[0];
      for (var i = 1; i < map.length && map[i].b0 <= b0 + 1e-9; i++) g = map[i];
      var at = g.beat + (b0 - g.b0) * g.sig;
      if (at >= end) break;
      bars.push({ beat: at, sig: g.sig });
    }
    function where(b) {
      var w = S.barBeatAt(map, S.secAtBeat(map, b));
      return { bar: w.bar, beat: Math.round((w.beat + w.frac) * 100) / 100 };
    }
    return { parts: parts, bars: bars, where: where, isBar: function (b) { return S.beatIsBar(map, b); }, key: p && p.key ? p.key : null,
             bpm: map[0].bpm, sig: map[0].sig };
  }

  // ---------- TH-3: humanize with a feel ----------
  // Moves start times and velocities a little, never pitches. Caps ±25 ms
  // and ±25 velocity. Kept: the bar's first beat in time, short ornaments
  // in time, chords and their roll (notes starting within 30 ms move
  // together), accents over 100 never softer, swing (the moves are small
  // and centred). laiko: beats a touch heavier, off-beats laid back;
  // lofi: late and with even velocities.
  var FEELS = { tight: { t: 0.004, v: 4 }, medium: { t: 0.010, v: 8 }, loose: { t: 0.020, v: 15 },
    lofi: { t: 0.012, v: 10, late: 0.010, squash: 0.6 }, laiko: { t: 0.007, v: 7, beat: 6, off: -5, lay: 0.006 } };
  var FEEL_NAMES = ["tight", "medium", "loose", "lofi", "laiko"];
  // notes: [[pitch, sec, len, vel]] in the clip's own time; sel: indices
  // (none = all); o: { feel, origin: the project time of the clip's time 0,
  // spb: seconds a beat, sig: beats a bar, rnd, min: the earliest start }
  // → { notes (sorted by start, pitch), sel (the same notes) }
  function feel(notes, sel, o) {
    o = o || {};
    var F = FEELS[o.feel] || FEELS.medium, rnd = o.rnd || Math.random, spb = o.spb > 0 ? o.spb : 0.5, sig = o.sig || 4, org = o.origin || 0, min = o.min || 0;
    var on = {}, all = !sel || !sel.length;
    (sel || []).forEach(function (i) { on[i] = 1; });
    var items = notes.map(function (q, i) { return { q: q.slice(), s: all || !!on[i], i: i }; });
    var picked = items.filter(function (x) { return x.s; }).sort(function (a, b) { return a.q[1] - b.q[1]; });
    var groupAt = -1, dt = 0;
    picked.forEach(function (x) {
      var q = x.q, beat = (org + q[1]) / spb, inBar = ((beat % sig) + sig) % sig, frac = beat - Math.round(beat);
      var onBeat = Math.abs(frac) < 0.03, downbeat = onBeat && (inBar < 0.03 || inBar > sig - 0.03), ornament = q[2] < spb / 8 - 1e-9;
      if (groupAt < 0 || q[1] - groupAt > 0.03) {                  // a new chord or note: its own move
        groupAt = q[1];
        dt = (rnd() * 2 - 1) * F.t + (F.late || 0) + (F.lay && !onBeat ? F.lay : 0);
        dt = Math.max(-0.025, Math.min(0.025, dt));
      }
      if (!downbeat && !ornament) q[1] = Math.max(min, Math.round((q[1] + dt) * 1e4) / 1e4);
      var v0 = q[3], v = v0 + (rnd() * 2 - 1) * F.v;
      if (F.squash) v = 80 + (v - 80) * F.squash;
      if (F.beat) v += onBeat ? F.beat : F.off;
      v = Math.max(v0 - 25, Math.min(v0 + 25, v));
      if (v0 > 100) v = Math.max(v0, v);
      q[3] = Math.max(1, Math.min(127, Math.round(v)));
    });
    items.sort(function (a, b) { return a.q[1] - b.q[1] || a.q[0] - b.q[0] || a.q[2] - b.q[2] || a.q[3] - b.q[3]; });
    var outSel = [];
    if (!all) items.forEach(function (x, k) { if (x.s) outSel.push(k); });
    return { notes: items.map(function (x) { return x.q; }), sel: outSel };
  }

  var api = { VERSION: "1.0.0", FEELS: FEELS, FEEL_NAMES: FEEL_NAMES, feel: feel, check: check, guess: guess, chordsOf: chordsOf, bestChord: bestChord, lineOf: lineOf, kindOf: kindOf,
              embellishment: embellishment, text: text, lines: lines, guessLine: guessLine, noneLine: noneLine, partsOf: partsOf,
              chordName: chordName, name: name, DROMOI: DROMOI, D_ORDER: D_ORDER, RANGES: RANGES, LOW_LIMIT: LOW_LIMIT, QUAL: QUAL };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StudioTheory = api;
})(typeof window !== "undefined" ? window : this);
