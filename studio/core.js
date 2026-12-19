// ============================================================
// orOS Studio — core (v1.0.0)
// Pure logic, no DOM, no Web Audio: the project data and its merge,
// time in bars and beats, clip editing (move, trim, split), mute and
// solo, waveform peaks and WAV files. Loaded by studio.js
// (window.StudioCore) and the tests.
//
// Data (sync slice "studio", oros-studio-data), four flat lists merged
// one entity at a time, last change wins (R5, R17, R26):
//   { ver: 1,
//     projects: [{ id, m, name, bpm, sig, vol, loop: { on, a, b }, fx }],
//     tracks:   [{ id, m, p, name, color, vol, pan, mute, solo, ord, fx }],
//     sources:  [{ id, m, p, name, path, dur, ch }],
//     clips:    [{ id, m, p, t, s, at, off, len, gain, fi, fo }],
//     tombs:    { id: deletedAt } }
// p = project, t = track, s = source. A source is one audio file on
// the orOS disk (path); a clip plays part of a source on a track.
// Times are in seconds; volumes and gains in dB; pan -100..100.
// fx: the effect chain (NULL JSFX) of a track, or of the master on the
// project: [{ u, id, on, s: { slider: value }, f: { slider: path } }],
// u = the slot's own id, id = the effect (nullfx/fx/<id>.js), on =
// false when bypassed, f = audio files on the disk for file sliders
// (Convolution's IR). At most 8 per chain. sc (optional) = the track
// whose sound is the effect's key input (Sidechain Ducker).
// auto (optional, on tracks): automation lanes, [{ k, on?, p: [[t, v]] }]:
// k = "vol" (dB), "pan" (-100..100) or "fx.<u>.<slider>" (that slider's
// own units), p = points (seconds, value) in time order, on = false when
// the lane is switched off. Between points the value moves in a straight
// line; before the first and after the last it holds. At most 16 lanes,
// 256 points each. A lane needs at least one point.
// inst (optional, on tracks): the instrument of an instrument (MIDI)
// track, an id of midi.js (piano, epiano, organ, strings, lead, bass,
// drums); ids this version does not know are kept.
// MIDI clips (wave 40) are clips with no `s` and a list of notes:
//   { id, m, p, t, at, off, len, gain, fi, fo, name?, n: [[pitch, start, len, vel]] }
// pitch 0..127, start and len in seconds from the clip's content start
// (`off` is where the clip's window begins, as for audio), vel 1..127;
// at most 2000 notes, in time order. A note plays when its start is
// inside the window; it is cut at the clip's end.
// cc (optional, MIDI clips, STUDIO-DAW D5): controller moves,
// [[start, ctl, value]] in the notes' time: ctl 0..127 a MIDI CC
// (value 0..127), 128 pitch bend (-8192..8191), 129 program change
// (0..127). A value holds until the next point of its ctl. At most 4000.
// Sustain (CC 64 at 64 or more) holds the notes it catches, for every sound.
// lic (optional, on sources, Studio v1.7.0): where a sound comes from and
// how it may be used: { k, by?, title?, url? }, k = one of LICENCES
// (cc0, by, by-sa, pd, own, other), by = author, url = its page (http or
// https only). Kept with the source so a song can list its credits.
// st (optional, on sources, wave S2): a part separated from another source
// of the project (stems.js): { of: source id, k: vocals|drums|bass|other|inst },
// or the same sound with the noise cleaned out of the voice (wave K2,
// ../voiceclean.js): k = voice.
// STUDIO-DAW D0 (2026-12-05, Studio v2.0.0), all written only when set:
//   tracks: bus 1 (a folder: its child tracks play through it, its own
//   clips too), par (the folder track it sits in), snd [{ to, vol, pan,
//   pre }] (sends to other tracks), ph 1 (phase inverted), w (stereo
//   width 0..200 %), rgb (an exact colour, #rrggbb; color stays one of
//   COLORS for older Studios), fn (the chain's length, see below).
//   clips: r (playrate 0.25..4; off is in source seconds, the clip plays
//   the source from off at r), pp 1 (preserve pitch when r is not 1),
//   st (semitones -24..24), lp 1 (the source loops), rv 1 (reversed),
//   pan, fis/fos (fade shapes: lin | exp | log | s), fx (take FX: a
//   chain of at most 8, after the clip's gain), grp (a group id),
//   ln (1..16: the clip lies in that take lane and does not play; E1).
//   projects: tm (tempo map [{ t, bpm, sig? }], the first at 0; bpm
//   stays its first tempo), rg (regions [{ a, b, n }]), fn. Markers are
//   project.mk as podcast.js keeps them ([{ id, t, n }]).
//   Sources may also be files of an orOS Drive folder (/internal/Drive/…),
//   read where they are (a REAPER project's Media), never changed.
// Chains of more than 8 (MAX_FX is 32): an older Studio cuts a chain at 8
// when it normalises a row, and its change of that row would win the
// merge. A row with a longer chain carries fn = its length; an older
// Studio keeps fn as it is, so a winner whose chain is shorter than its
// fn lost its tail to an older Studio, and the merge puts the missing
// slots back from the other copy (rescueChain).
// New fields (sc, auto, inst, MIDI clips, lic, st) are written only when set, so
// projects made before them keep the very same bytes.
// Forward safe (wave A0): fields, lists and top-level records this version
// does not know are kept, bounded, and merged (see "Forward safety").
// The audio itself is never in this slice: it lives on the disk and
// travels with Vault Drive.
// ============================================================
(function (root) {
  "use strict";

  var DATA_VER     = 1;
  var MAX_PROJECTS = 50;             // songs: projects outside a book
  var MAX_CHAPTERS = 200;            // projects inside books (wave A2)
  var MAX_BOOKS    = 40;
  var MAX_TRACKS   = 64;           // D0 (was 8)
  var MAX_CLIPS    = 2000;         // per project (D0, was 500)
  var MAX_BYTES    = 3 * 1024 * 1024;   // D0: the Studio slice's JSON at most (a guard, localStorage is shared)
  var MAX_NAME     = 40;
  var MIN_BPM      = 30;
  var MAX_BPM      = 300;
  var SIGS         = [2, 3, 4, 5, 6, 7];
  var MAX_SEC      = 10800;        // a project is at most three hours long (a podcast talk, a book chapter)
  var MIN_LEN      = 0.01;         // shortest clip
  var VOL_MIN      = -60;          // dB; at the bottom the fader is silent
  var VOL_MAX      = 6;
  var GAIN_MIN     = -24;
  var GAIN_MAX     = 12;
  var COLORS       = ["#e06c75", "#ecc75f", "#87cf3e", "#4fc4cf", "#6d4aff", "#e09ecf", "#f28c5a", "#9aa4b0"];
  var ID_RE        = /^[ptsc][a-z0-9]{6,20}$/;
  var PATH_RE      = /^\/internal\/Studio\/[^\u0000-\u001f\\]{1,200}$/;
  var SRC_PATH_RE  = /^\/internal\/(Studio|Drive)\/[^\u0000-\u001f\\]{1,300}$/;   // D0: a REAPER project's Media, read in place
  var DEFAULT      = { bpm: 120, sig: 4 };
  var MAX_FX       = 32;           // effects in one chain (D0, was 8)
  var OLD_FX       = 8;            // what Studios before D0 keep of a chain
  var MAX_TAKE_FX  = 8;            // a clip's take FX
  var MAX_SENDS    = 8;
  var FADE_SHAPES  = ["lin", "exp", "log", "s"];
  var RGB_RE       = /^#[0-9a-f]{6}$/;
  var GRP_RE       = /^[a-z0-9]{1,12}$/;
  var MAX_TEMPOS   = 512;
  var MAX_MARKS    = 256;
  var MIN_RATE     = 0.25, MAX_RATE = 4;
  var FX_ID_RE     = /^[a-z0-9_]{1,40}$/;
  var BR_ID_RE     = /^(vst3|clap):[\x21-\x7e]{1,200}$/;   // a plugin on orOS Bridge (bridge.js)
  var MAX_FX_STATE = 8192;         // numbers a plugin's own state may hold (fx item .st; P2 part 2: Room Tone 4104, Sampler 4099)
  var FXU_RE       = /^f[a-z0-9]{6,20}$/;
  var BRIDGE_FX    = "bridge";         // D8: the chain slot of an orOS Bridge plugin (fx item .br)
  var BR_PLUGIN_RE = /^(vst3|clap):[\x21-\x7e]{1,200}$/;
  var SLIDER_RE    = /^[1-9][0-9]?$/;  // slider1 .. slider64
  var TRACK_RE     = /^t[a-z0-9]{6,20}$/;
  var MAX_LANES    = 16;           // automation lanes on a track
  var MAX_PTS      = 256;          // points in one lane
  var LANE_RE      = /^(vol|pan|fx\.f[a-z0-9]{6,20}\.[1-9][0-9]?)$/;
  var INST_RE      = /^[a-z0-9_]{1,20}$/;
  var SMP_RE       = /^[a-z0-9][a-z0-9-]{0,39}$/;    // a sample instrument (studio/sounds.js pack id)
  var MAX_NOTES    = 2000;         // notes in one MIDI clip
  var MIN_NOTE     = 0.005;        // shortest note (seconds)
  var MAX_CC       = 4000;         // controller points in one MIDI clip (STUDIO-DAW D5)
  var CC_BEND = 128, CC_PROG = 129;
  var LICENCES     = ["cc0", "by", "by-sa", "pd", "own", "other"];
  var CREDIT_LICS  = { by: true, "by-sa": true, other: true };   // must be credited
  var URL_RE       = /^https?:\/\/[^\s<>"]{1,300}$/i;

  function isNum(n) { return typeof n === "number" && isFinite(n); }
  function isInt(n) { return isNum(n) && Math.floor(n) === n; }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function cmpStr(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  function round(n, d) { var f = Math.pow(10, d); return Math.round(n * f) / f; }
  function num(v, a, b, def, d) { return isNum(v) ? round(clamp(v, a, b), d) : def; }
  function clipLine(s, n) {
    return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
  }
  function okId(id, kind) { return typeof id === "string" && ID_RE.test(id) && id.charAt(0) === kind; }
  function okM(m) { return isInt(m) && m >= 0; }

  // ---------- Forward safety (Studio wave A0) ----------
  // A newer Studio may add fields to a row or whole lists to the slice.
  // This one keeps what it does not know, bounded, so syncing through an
  // older device never drops a newer device's data: a field keeps its
  // place on its row (rides along, last change wins with the row), a list
  // of { id, m, ... } rows merges row by row (newer m wins, tombstones
  // delete), an object { m, ... } at the top merges as one record.
  // Fields this version knows are never kept as extras, so a known field
  // that fails its check is still dropped.
  var ANY_ID_RE      = /^[a-z][a-z0-9]{6,20}$/;      // tombstones and rows of lists this version does not know
  var EXTRA_KEY_RE   = /^[a-z][A-Za-z0-9_]{0,23}$/;
  var BAD_KEYS       = { constructor: 1, prototype: 1, hasOwnProperty: 1, toString: 1, valueOf: 1 };
  var MAX_EXTRA_KEYS = 16;          // unknown fields on one row
  var MAX_EXTRA      = 8000;        // their JSON, in characters, on one row
  var MAX_XLISTS     = 8;           // unknown top-level lists or records
  var MAX_XROWS      = 2000;        // rows in one unknown list
  var MAX_XROW       = 16000;       // JSON characters of one such row
  var MAX_DEPTH      = 6;
  var MAX_VER        = 99;
  function okKey(k) { return typeof k === "string" && EXTRA_KEY_RE.test(k) && !BAD_KEYS[k]; }
  // a plain object, also one made in another window (sync.js parses in the shell)
  function isPlain(v) {
    if (!v || typeof v !== "object" || Array.isArray(v) || Object.prototype.toString.call(v) !== "[object Object]") return false;
    var pr = Object.getPrototypeOf(v);
    return pr === null || Object.getPrototypeOf(pr) === null;
  }
  // A JSON-safe copy of v (strings, finite numbers, booleans, null, arrays,
  // plain objects with safe keys), or undefined when it is not one.
  function plainJson(v, depth) {
    if (v === null || typeof v === "boolean") return v;
    if (typeof v === "string") return v.length <= MAX_XROW ? v : undefined;
    if (isNum(v)) return v;
    if (depth >= MAX_DEPTH) return undefined;
    var out, bad = false;
    if (Array.isArray(v)) {
      if (v.length > MAX_XROW) return undefined;
      out = [];
      for (var i = 0; i < v.length && !bad; i++) {
        var e = plainJson(v[i], depth + 1);
        if (e === undefined) bad = true; else out.push(e);
      }
      return bad ? undefined : out;
    }
    if (!isPlain(v)) return undefined;
    out = {};
    var ks = Object.keys(v);
    for (var j = 0; j < ks.length && !bad; j++) {
      var k = ks[j];
      if (!okKey(k) && !/^[0-9]{1,6}$/.test(k)) { bad = true; break; }
      var x = plainJson(v[k], depth + 1);
      if (x === undefined) bad = true; else out[k] = x;
    }
    return bad ? undefined : out;
  }
  // Copy the fields of raw that this version does not know onto o, in key
  // order after the known ones (so the JSON is canonical).
  function keepExtras(o, raw, known) {
    var n = 0, size = 0;
    Object.keys(raw).filter(function (k) { return !known[k] && okKey(k); }).sort(cmpStr).forEach(function (k) {
      if (n >= MAX_EXTRA_KEYS) return;
      var v = plainJson(raw[k], 1);
      if (v === undefined) return;
      var len = JSON.stringify(v).length + k.length;
      if (size + len > MAX_EXTRA) return;
      o[k] = v; n++; size += len;
    });
    return o;
  }
  function keySet(list) { var o = {}; list.forEach(function (k) { o[k] = 1; }); return o; }
  var KNOWN = {
    projects: keySet(["id", "m", "name", "bpm", "sig", "vol", "loop", "fx", "bk", "kind", "tm", "rg", "fn", "key", "ref", "rpp", "lt", "tu"]),
    books: keySet(["id", "m", "name", "ch", "open", "close", "spec", "pub", "meta", "rt", "sample"]),
    tracks: keySet(["id", "m", "p", "name", "color", "vol", "pan", "mute", "solo", "ord", "fx", "inst", "smp", "auto", "br", "lv",
                    "bus", "par", "snd", "ph", "w", "rgb", "fn", "fz"]),
    sources: keySet(["id", "m", "p", "name", "path", "dur", "ch", "lic", "st", "tn", "ai", "aig"]),
    clips: keySet(["id", "m", "p", "t", "s", "at", "off", "len", "gain", "fi", "fo", "name", "n",
                   "r", "pp", "st", "lp", "rv", "pan", "fis", "fos", "fx", "grp", "cc", "fm", "ft", "ln", "mu", "lk", "sm", "ev", "ep", "sp"])
  };
  var TOP_KEYS = keySet(["ver", "projects", "tracks", "sources", "clips", "tombs", "books", "tpl"]);
  // A row of a list this version does not know, or null.
  function normXRow(x) {
    if (!isPlain(x) || typeof x.id !== "string" || !ANY_ID_RE.test(x.id) || !okM(x.m)) return null;
    var v = plainJson(x, 0);
    return v !== undefined && JSON.stringify(v).length <= MAX_XROW ? v : null;
  }

  // ---------- Normalise (every field bounded; unknown fields ride along, see above) ----------
  // An effect chain; effects this version does not know are kept, so a
  // newer device's chain survives a round trip through an older one.
  function normFx(list, max) {
    var out = [], seen = {};
    max = isInt(max) && max > 0 ? Math.min(max, MAX_FX) : MAX_FX;
    if (!Array.isArray(list)) return out;
    list.forEach(function (x) {
      if (out.length >= max || !x || typeof x !== "object") return;
      if (typeof x.u !== "string" || !FXU_RE.test(x.u) || seen[x.u]) return;
      if (typeof x.id !== "string" || !FX_ID_RE.test(x.id)) return;
      seen[x.u] = true;
      var s = {}, f = {}, hasF = false;
      if (x.s && typeof x.s === "object") {
        Object.keys(x.s).filter(function (k) { return SLIDER_RE.test(k) && +k <= 64 && isNum(x.s[k]); })
          .sort(function (a, b) { return a - b; })
          .forEach(function (k) { s[k] = round(clamp(x.s[k], -1e9, 1e9), 6); });
      }
      if (x.f && typeof x.f === "object") {
        Object.keys(x.f).filter(function (k) {
          return SLIDER_RE.test(k) && +k <= 64 && typeof x.f[k] === "string" && PATH_RE.test(x.f[k]) && x.f[k].indexOf("/..") < 0;
        }).sort(function (a, b) { return a - b; }).forEach(function (k) { f[k] = x.f[k]; hasF = true; });
      }
      var o = { u: x.u, id: x.id, on: x.on !== false, s: s };
      if (hasF) o.f = f;
      // st: what the plugin saves beyond its sliders (@serialize: an instrument's own pattern)
      if (Array.isArray(x.st) && x.st.length && x.st.length <= MAX_FX_STATE && x.st.every(isNum)) {
        // 9 significant digits (P2 part 2): a learnt noise profile holds tiny
        // values that 6 decimals would zero; float32 (REAPER) needs 9
        o.st = x.st.map(function (v) { var r = +clamp(v, -1e9, 1e9).toPrecision(9); return r === 0 ? 0 : r; });
      }
      if (typeof x.sc === "string" && TRACK_RE.test(x.sc)) o.sc = x.sc;
      // STUDIO-DAW E3: pl = 1 runs beside the slot before it (same input, outputs
      // added); km = the key's level moves slider i: { i, d depth % of its range
      // -100..100, a attack ms 0..500, r release ms 1..5000 }
      if (x.pl === 1) o.pl = 1;
      if (x.km && typeof x.km === "object" && isNum(x.km.i) && x.km.i === Math.round(x.km.i) && x.km.i >= 1 && x.km.i <= 64 &&
          isNum(x.km.d) && Math.round(clamp(x.km.d, -100, 100)) !== 0) {
        o.km = { i: x.km.i, d: Math.round(clamp(x.km.d, -100, 100)), a: isNum(x.km.a) ? Math.round(clamp(x.km.a, 0, 500)) : KM_ATTACK,
                 r: isNum(x.km.r) ? Math.round(clamp(x.km.r, 1, 5000)) : KM_RELEASE };
      }
      // STUDIO-DAW D8: a plugin of this computer, live through orOS Bridge:
      // br = { p: the bridge's plugin id, n: its name, i: 1 for an instrument }
      if (x.id === BRIDGE_FX) {
        if (!x.br || typeof x.br !== "object" || typeof x.br.p !== "string" || !BR_PLUGIN_RE.test(x.br.p)) return;
        o.br = { p: x.br.p, n: clipLine(x.br.n, 80) || x.br.p.replace(/^[a-z0-9]+:/, "").slice(0, 80) };
        if (x.br.i === 1) o.br.i = 1;
      }
      // STUDIO-DAW D3: wd = wet % (mix with the dry signal, absent = 100);
      // b = the other settings of an A/B compare, ab = 1 while B plays
      if (isNum(x.wd) && Math.round(clamp(x.wd, 0, 100)) < 100) o.wd = Math.round(clamp(x.wd, 0, 100));
      if (x.b && typeof x.b === "object") {
        var b = {}, hasB = false;
        Object.keys(x.b).filter(function (k) { return SLIDER_RE.test(k) && +k <= 64 && isNum(x.b[k]); })
          .sort(function (p1, p2) { return p1 - p2; })
          .forEach(function (k) { b[k] = round(clamp(x.b[k], -1e9, 1e9), 6); hasB = true; });
        if (hasB) { o.b = b; if (x.ab === 1) o.ab = 1; }
      }
      out.push(o);
    });
    return out;
  }
  // ---------- Automation ----------
  function laneRange(k) {
    if (k === "vol") return { min: VOL_MIN, max: VOL_MAX, d: 2 };
    if (k === "pan") return { min: -100, max: 100, d: 1 };
    return { min: -1e9, max: 1e9, d: 6 };
  }
  function fxLaneKey(u, i) { return "fx." + u + "." + i; }
  // "fx.<u>.<i>" -> { u, i }, else null
  function laneFx(k) {
    var m = /^fx\.(f[a-z0-9]{6,20})\.([1-9][0-9]?)$/.exec(String(k));
    return m && +m[2] <= 64 ? { u: m[1], i: +m[2] } : null;
  }
  // Points in time order; at most two at the same time (a step).
  function normPoints(list, k) {
    var r = laneRange(k), pts = [];
    if (!Array.isArray(list)) return pts;
    list.forEach(function (p, n) {
      if (!Array.isArray(p) || !isNum(p[0]) || !isNum(p[1])) return;
      pts.push({ t: round(clamp(p[0], 0, MAX_SEC), 4), v: round(clamp(p[1], r.min, r.max), r.d), n: n, sh: PT_SHAPES.indexOf(p[2]) > 0 ? p[2] : 0 });
    });
    pts.sort(function (a, b) { return a.t - b.t || a.n - b.n; });
    var out = [];
    pts.forEach(function (p, i) {
      if (i > 0 && i < pts.length - 1 && pts[i - 1].t === p.t && pts[i + 1].t === p.t) return;
      out.push(p.sh ? [p.t, p.v, p.sh] : [p.t, p.v]);
    });
    return out.slice(0, MAX_PTS);
  }
  // A track's lanes; `fx` is its chain: lanes of effects no longer on it go.
  function normAuto(list, fx) {
    var out = [], seen = {}, slots = {};
    (fx || []).forEach(function (x) { slots[x.u] = true; });
    if (!Array.isArray(list)) return out;
    list.forEach(function (x) {
      if (out.length >= MAX_LANES || !x || typeof x !== "object") return;
      if (typeof x.k !== "string" || !LANE_RE.test(x.k) || seen[x.k]) return;
      var f = laneFx(x.k);
      if (x.k.indexOf("fx.") === 0 && (!f || !slots[f.u])) return;
      var p = normPoints(x.p, x.k);
      if (!p.length) return;
      seen[x.k] = true;
      var o = { k: x.k };
      if (x.on === false) o.on = false;
      o.p = p;
      out.push(o);
    });
    return out;
  }
  // STUDIO-DAW D4: a point's third field is the shape of the line after
  // it: absent/0 straight, 1 square (holds, then jumps), 2 slow start,
  // 3 slow end. Older Studios read every line as straight.
  var PT_SHAPES = [0, 1, 2, 3], SHAPE_STEPS = 8;
  function shapeAt(sh, x) {
    if (sh === 1) return x >= 1 ? 1 : 0;
    if (sh === 2) return x * x;
    if (sh === 3) return 1 - (1 - x) * (1 - x);
    return x;
  }
  // The value of a lane at time t (seconds).
  function autoValueAt(p, t) {
    if (!p || !p.length) return NaN;
    if (t < p[0][0]) return p[0][1];
    var lo = 0, hi = p.length - 1;
    while (lo < hi) {                              // the last point at or before t
      var mid = (lo + hi + 1) >> 1;
      if (p[mid][0] <= t) lo = mid; else hi = mid - 1;
    }
    if (lo === p.length - 1) return p[lo][1];
    var a = p[lo], b = p[lo + 1];
    if (b[0] === a[0]) return b[1];
    return a[1] + (b[1] - a[1]) * shapeAt(a[2] || 0, (t - a[0]) / (b[0] - a[0]));
  }
  // What to schedule on an AudioParam for project time `from`..`to`:
  // [{ at (seconds after `from`), v, ramp }]: a set at 0, a ramp to each
  // point inside, a ramp to the value at `to`. A second point at the same
  // time is a jump (ramp false).
  function autoEvents(p, from, to) {
    if (!p || !p.length || !(to >= from)) return [];
    var ev = [{ at: 0, v: autoValueAt(p, from), ramp: false }], last = from;
    p.forEach(function (q, i) {
      var pr = p[i - 1], sh = pr ? pr[2] || 0 : 0;
      // a curved line: straight pieces along the curve (D4)
      if (pr && (sh === 2 || sh === 3) && q[0] > pr[0]) {
        for (var j = 1; j < SHAPE_STEPS; j++) {
          var tt = pr[0] + (q[0] - pr[0]) * j / SHAPE_STEPS;
          if (tt <= from || tt >= to) continue;
          ev.push({ at: round(tt - from, 6), v: pr[1] + (q[1] - pr[1]) * shapeAt(sh, j / SHAPE_STEPS), ramp: true });
          last = tt;
        }
      }
      if (q[0] <= from || q[0] >= to) return;
      ev.push({ at: round(q[0] - from, 6), v: q[1], ramp: q[0] !== last && sh !== 1 });
      last = q[0];
    });
    if (to > from && last < to) ev.push({ at: round(to - from, 6), v: autoValueAt(p, to), ramp: true });
    return ev;
  }
  // Fewer points for the same line (recorded moves): a point stays when
  // leaving it out would move the line more than `tol` (a share of the
  // lane's range). Shaped points always stay.
  function thinPoints(p, tol, k) {
    if (!p || p.length < 3) return (p || []).slice();
    var r = laneRange(k), span = isNum(tol) && tol > 0 ? tol : 0.01;
    var lo = Infinity, hi = -Infinity;
    p.forEach(function (q) { lo = Math.min(lo, q[1]); hi = Math.max(hi, q[1]); });
    var range = k === "vol" || k === "pan" ? r.max - r.min : Math.max(1e-9, hi - lo);
    var keep = p.map(function () { return false; });
    keep[0] = keep[p.length - 1] = true;
    (function rdp(a, b) {
      var worst = -1, at = -1;
      for (var i = a + 1; i < b; i++) {
        if (p[i][2] || p[i][0] === p[i - 1][0] || p[i][0] === p[i + 1][0]) { keep[i] = true; continue; }
        var x = p[b][0] === p[a][0] ? 0 : (p[i][0] - p[a][0]) / (p[b][0] - p[a][0]);
        var dv = Math.abs(p[i][1] - (p[a][1] + (p[b][1] - p[a][1]) * x)) / range;
        if (dv > worst) { worst = dv; at = i; }
      }
      if (at >= 0 && worst > span) { keep[at] = true; rdp(a, at); rdp(at, b); }
    })(0, p.length - 1);
    var out = p.filter(function (q, i) { return keep[i]; });
    return out.length > MAX_PTS ? thinPoints(out, span * 2, k) : out;
  }
  // Moves recorded between `from` and `to` replace the lane's points
  // there; `back` (touch, latch) adds the lane's old value just after, so
  // the line goes back to what it was.
  function recordInto(p, rec, from, to, back, k) {
    p = p || [];
    var old = p.length ? autoValueAt(p, to) : NaN;
    var out = p.filter(function (q) { return q[0] < from - 1e-6 || q[0] > to + 1e-6; });
    rec.forEach(function (q) { if (q[0] >= from - 1e-6 && q[0] <= to + 1e-6) out.push([q[0], q[1]]); });
    if (back && isNum(old) && !out.some(function (q) { return q[0] > to + 1e-6 && q[0] <= to + 0.05; })) out.push([round(to + 0.05, 4), old]);
    out.sort(function (a, b) { return a[0] - b[0]; });
    out = normPoints(out, k);
    return out.length > MAX_PTS ? thinPoints(out, 0.01, k) : out;
  }
  // The lane of a track for key k when it plays (on, with points).
  function activeLane(track, k) {
    var l = (track && track.auto || []).filter(function (x) { return x.k === k; })[0];
    return l && l.on !== false && l.p.length ? l : null;
  }
  // Change one lane: points (empty = remove the lane), on/off.
  function setLane(track, k, fields) {
    var list = (track.auto || []).map(function (x) { return x.k === k ? Object.assign({}, x, fields) : x; });
    if (!list.some(function (x) { return x.k === k; })) list.push(Object.assign({ k: k, p: [] }, fields));
    return normAuto(list, track.fx);
  }

  // ---------- Sidechain keys ----------
  // STUDIO-DAW E3: a key follower's defaults (ms)
  var KM_ATTACK = 5, KM_RELEASE = 150;
  // The groups of a chain run in parallel (pl): [[index, ...], ...] over the
  // whole list. A slot joins the group of the one before it only when both
  // are audio effects (canPar says which: no instrument, MIDI effect or
  // plugin through orOS Bridge); a slot that is off stays in its group.
  function fxGroups(list, canPar) {
    var out = [];
    (list || []).forEach(function (x, k) {
      var prev = k > 0 ? list[k - 1] : null;
      if (x.pl === 1 && prev && canPar(x) && canPar(prev)) out[out.length - 1].push(k);
      else out.push([k]);
    });
    return out;
  }
  // The delay of a chain: groups add up, a group takes its slowest branch
  function groupLatency(list, canPar, lat) {
    return fxGroups(list, canPar).reduce(function (n, g) {
      return n + g.reduce(function (m, k) { return Math.max(m, list[k].on ? lat(list[k]) : 0); }, 0);
    }, 0);
  }
  // The tracks a track's effects listen to (their key inputs).
  function keysOf(track) {
    var out = [];
    (track && track.fx || []).forEach(function (x) { if (x.on && x.sc && out.indexOf(x.sc) < 0) out.push(x.sc); });
    return out;
  }
  // Would `tid` listening to `key` close a loop (key already hears tid)?
  function keyLoops(tracks, tid, key) {
    var by = {}, seen = {}, stack = [key];
    tracks.forEach(function (t) { by[t.id] = t; });
    while (stack.length) {
      var x = stack.pop();
      if (x === tid) return true;
      if (seen[x]) continue;
      seen[x] = true;
      keysOf(by[x]).forEach(function (k) { stack.push(k); });
    }
    return false;
  }
  // Key connections that can be made: { tid: { key: true } }; a loop that came
  // in through sync is broken by leaving out the edge that closes it.
  function keyPlan(tracks) {
    var ok = {}, have = tracks.map(function (t) { return Object.assign({}, t, { fx: [] }); }), ids = {};
    tracks.forEach(function (t) { ids[t.id] = true; });
    tracks.slice().sort(function (a, b) { return cmpStr(a.id, b.id); }).forEach(function (t) {
      keysOf(t).sort(cmpStr).forEach(function (k) {
        if (!ids[k] || keyLoops(have, t.id, k)) return;
        (ok[t.id] = ok[t.id] || {})[k] = true;
        var h = have.filter(function (x) { return x.id === t.id; })[0];
        h.fx = h.fx.concat([{ on: true, sc: k }]);
      });
    });
    return ok;
  }

  // ---------- STUDIO-DAW D0 helpers ----------
  // fn: written when a chain is longer than an older Studio keeps (8).
  // `x` is the raw row: a chain an older Studio cut keeps the fn it had.
  function fnOf(o, x) {
    if (o.fx.length > OLD_FX) o.fn = o.fx.length;
    else if (isInt(x.fn) && x.fn > o.fx.length && x.fn <= MAX_FX && o.fx.length === OLD_FX) o.fn = x.fn;
  }
  // D8: the live orOS Bridge slot of a chain: { k: its place, x: the item } or
  // null. Only the first one that is on plays live; later ones are skipped.
  function bridgeSlot(items) {
    var list = items || [];
    for (var k = 0; k < list.length; k++) if (list[k].id === BRIDGE_FX && list[k].on && list[k].br) return { k: k, x: list[k] };
    return null;
  }
  // Tempo map: [{ t, bpm, sig? }] in time order, the first at 0 (it is the
  // project's bpm); null when there is only one tempo.
  function normTempos(list, proj) {
    if (!Array.isArray(list)) return null;
    var out = [], last = -1;
    list.slice(0, MAX_TEMPOS).forEach(function (q) {
      if (!q || typeof q !== "object" || !isNum(q.t) || !isNum(q.bpm)) return;
      var t = round(clamp(q.t, 0, MAX_SEC), 6);
      if (t <= last) return;
      var o = { t: t, bpm: round(clamp(q.bpm, MIN_BPM, MAX_BPM), 4) };
      if (SIGS.indexOf(q.sig) >= 0) o.sig = q.sig;
      out.push(o); last = t;
    });
    if (!out.length || out[0].t !== 0) return null;
    out[0].bpm = proj.bpm;
    return out.length > 1 ? out : null;
  }
  function normRegions(list) {
    var out = [];
    (Array.isArray(list) ? list : []).slice(0, MAX_MARKS).forEach(function (q) {
      if (!q || typeof q !== "object" || !isNum(q.a) || !isNum(q.b)) return;
      var a = round(clamp(q.a, 0, MAX_SEC), 6), b = round(clamp(q.b, 0, MAX_SEC), 6);
      if (b - a >= MIN_LEN) out.push({ a: a, b: b, n: clipLine(q.n, 80) });
    });
    return out.sort(function (x, y) { return x.a - y.a || x.b - y.b; });
  }
  function normSends(list, self) {
    var out = [], seen = {};
    (Array.isArray(list) ? list : []).forEach(function (q) {
      if (out.length >= MAX_SENDS || !q || typeof q !== "object" || !okId(q.to, "t") || q.to === self || seen[q.to]) return;
      seen[q.to] = 1;
      var o = { to: q.to, vol: num(q.vol, VOL_MIN, VOL_MAX, 0, 1), pan: isNum(q.pan) ? Math.round(clamp(q.pan, -100, 100)) : 0 };
      if (q.pre === true) o.pre = true;
      out.push(o);
    });
    return out;
  }
  // The merge winner `w` lost the tail of its chain to an older Studio
  // (fn says it was longer): the slots the other copy `o` still has go
  // back after it, in that copy's order.
  function rescueChain(w, o) {
    if (!w || !o || !isInt(w.fn) || w.fx.length >= w.fn || !Array.isArray(o.fx) || o.fx.length <= w.fx.length) return w;
    var have = {}, fx = w.fx.slice();
    fx.forEach(function (x) { have[x.u] = 1; });
    o.fx.forEach(function (x) { if (fx.length < w.fn && !have[x.u]) { fx.push(x); have[x.u] = 1; } });
    var n = Object.assign({}, w, { fx: fx });
    if (fx.length <= OLD_FX) delete n.fn; else n.fn = fx.length;
    return n;
  }
  // Folders and sends of a project's tracks, as they can play:
  // { par: { id: folder id }, kids: { folder id: [ids] }, depth: { id: n },
  //   snd: { id: [sends] }, order: [ids, children before their folder] }.
  // A parent that is gone, is not a folder, is in another project or would
  // close a loop is left out (the track plays to the master); a send that
  // would close a loop through folders and sends is left out.
  function routing(trs) {
    var by = {}, par = {}, kids = {}, depth = {}, snd = {};
    trs.forEach(function (t) { by[t.id] = t; });
    function up(id) {                                  // the folder chain of id
      var seen = {}, out = [], x = by[id];
      while (x && x.par && by[x.par] && by[x.par].bus === 1 && by[x.par].p === x.p && !seen[x.par] && out.length < 16) {
        seen[x.par] = 1; out.push(x.par); x = by[x.par];
      }
      return { list: out, loop: !!(x && x.par && seen[x.par]) };
    }
    trs.forEach(function (t) {
      var u = up(t.id);
      if (u.list.length && !(u.loop && u.list.indexOf(t.id) >= 0)) {
        par[t.id] = u.list[0];
        (kids[u.list[0]] = kids[u.list[0]] || []).push(t.id);
      }
    });
    // a loop of folders (two devices made each the other's parent): the
    // track with the smaller id plays to the master
    Object.keys(par).sort(cmpStr).forEach(function (id) {
      var seen = {}, x = id;
      while (par[x] && !seen[x]) { seen[x] = 1; x = par[x]; }
      if (par[x] && seen[x]) {
        var ring = [], y = x;
        do { ring.push(y); y = par[y]; } while (y !== x);
        var cut = ring.sort(cmpStr)[0];
        kids[par[cut]] = (kids[par[cut]] || []).filter(function (k) { return k !== cut; });
        delete par[cut];
      }
    });
    trs.forEach(function (t) { var d = 0, x = t.id; while (par[x] && d < 16) { d++; x = par[x]; } depth[t.id] = d; });
    // edges: a track feeds its folder and the targets of its sends
    function reaches(from, to) {
      var seen = {}, stack = [from];
      while (stack.length) {
        var x = stack.pop();
        if (x === to) return true;
        if (seen[x]) continue;
        seen[x] = 1;
        if (par[x]) stack.push(par[x]);
        (snd[x] || []).forEach(function (q) { stack.push(q.to); });
      }
      return false;
    }
    trs.slice().sort(function (a, b) { return cmpStr(a.id, b.id); }).forEach(function (t) {
      (t.snd || []).forEach(function (q) {
        if (!by[q.to] || by[q.to].p !== t.p || reaches(q.to, t.id)) return;
        (snd[t.id] = snd[t.id] || []).push(q);
      });
    });
    // play order: a track before everything it feeds
    var order = [], done = {}, busy = {};
    function visit(id) {
      if (done[id] || busy[id]) return;
      busy[id] = 1;
      trs.forEach(function (t) {
        if (par[t.id] === id || (snd[t.id] || []).some(function (q) { return q.to === id; })) visit(t.id);
      });
      done[id] = 1; order.push(id);
    }
    trs.forEach(function (t) { visit(t.id); });
    return { par: par, kids: kids, depth: depth, snd: snd, order: order };
  }
  // A track is heard when it, and every folder above it, is not muted,
  // and (with any solo) it, a folder above it or a track inside it is soloed.
  function audibleIn(trs, rt) {
    var by = {}, solo = anySolo(trs), out = {};
    trs.forEach(function (t) { by[t.id] = t; });
    function chain(id) { var l = [id]; while (rt.par[l[l.length - 1]]) l.push(rt.par[l[l.length - 1]]); return l; }
    var soloed = {};
    trs.forEach(function (t) { if (t.solo && !t.mute) chain(t.id).forEach(function (x) { soloed[x] = soloed[x] || (x === t.id ? 2 : 1); }); });
    trs.forEach(function (t) {
      var up = chain(t.id);
      var muted = up.some(function (x) { return by[x].mute; });
      var heard = !solo || up.some(function (x) { return soloed[x] === 2; }) || soloed[t.id] === 1;
      out[t.id] = !muted && heard;
    });
    // solo in place: what a heard track sends to is heard too (with its
    // folders), unless it or a folder above it is muted
    if (solo) rt.order.forEach(function (id) {
      if (!out[id]) return;
      (rt.snd[id] || []).forEach(function (q) {
        var up = chain(q.to);
        if (up.some(function (x) { return by[x].mute; })) return;
        up.forEach(function (x) { out[x] = true; });
      });
    });
    return out;
  }
  // Delay of each track's audio on its way to the master (samples): its
  // own chain and the chains of the folders above it. lat: { id: samples }.
  // → { path: { id: samples }, max }; a track's clips start max - path
  // later, so every track reaches the master in time (sends are not
  // compensated).
  function paths(trs, rt, lat) {
    var path = {}, max = 0;
    trs.forEach(function (t) {
      var d = 0, x = t.id, n = 0;
      while (x && n++ < 17) { d += lat[x] || 0; x = rt.par[x]; }
      path[t.id] = d; max = Math.max(max, d);
    });
    return { path: path, max: max };
  }
  // Fades with a shape: the gain at x (0..1) of the fade's length.
  function fadeCurve(shape, x) {
    x = clamp(x, 0, 1);
    if (shape === "exp") return x * x;
    if (shape === "log") return Math.sqrt(x);
    if (shape === "s") return 0.5 - 0.5 * Math.cos(Math.PI * x);
    return x;
  }
  // Where the source is at x seconds into the clip (playrate, loop,
  // reverse): source seconds from the file's start (reversed: from its end).
  function clipRate(c) { return c && isNum(c.r) && c.r > 0 ? c.r : 1; }
  function srcPos(c, x, srcDur) {
    var p = c.off + x * clipRate(c);
    if (c.lp === 1 && srcDur > 0) p = ((p % srcDur) + srcDur) % srcDur;
    return p;
  }
  // The Studio slice's size (JSON characters), for the guard.
  function dataBytes(dat) { try { return JSON.stringify(dat).length; } catch (e) { return Infinity; } }
  function fitsStore(dat) { return dataBytes(dat) <= MAX_BYTES; }

  function normProject(x) {
    if (!x || typeof x !== "object" || !okId(x.id, "p") || !okM(x.m)) return null;
    var lp = x.loop && typeof x.loop === "object" ? x.loop : {};
    var a = num(lp.a, 0, MAX_SEC, 0, 4), b = num(lp.b, 0, MAX_SEC, 0, 4);
    if (b < a) { var tmp = a; a = b; b = tmp; }
    var o = {
      id: x.id, m: x.m,
      name: clipLine(x.name, MAX_NAME),
      bpm: num(x.bpm, MIN_BPM, MAX_BPM, DEFAULT.bpm, 2),
      sig: SIGS.indexOf(x.sig) >= 0 ? x.sig : DEFAULT.sig,
      vol: num(x.vol, VOL_MIN, VOL_MAX, 0, 1),
      loop: { on: !!(x.loop && x.loop.on === true && b - a >= MIN_LEN), a: a, b: b },
      fx: normFx(x.fx)
    };
    // bk + kind (wave A2): the project is a part of a book; songs have neither
    if (okBookId(x.bk) && BOOK_KINDS.indexOf(x.kind) >= 0) { o.bk = x.bk; o.kind = x.kind; }
    var tm = normTempos(x.tm, o);
    if (tm) o.tm = tm;
    var rg = normRegions(x.rg);                    // markers stay project.mk (podcast.js normMarkers, an extra here)
    if (rg.length) o.rg = rg;
    fnOf(o, x);
    var key = normKey(x.key);                       // D7
    if (key) o.key = key;
    var rf = normRef(x.ref);                        // E7
    if (rf) o.ref = rf;
    var rl = normRppLink(x.rpp);                    // RT1
    if (rl) o.rpp = rl;
    var lt = normLt(x.lt);                          // LD-MATCH
    if (lt) o.lt = lt;
    var tu = normTunings(x.tu);                     // TUN-SONG
    if (tu) o.tu = tu;
    return keepExtras(o, x, KNOWN.projects);
  }
  // ---------- RPP-RT wave RT1: the REAPER project a song is linked to ----------
  // rpp (optional, on projects): { path: the .rpp on the orOS disk (an
  // orOS Drive folder), h: the hash of the text Studio last read or wrote
  // (8 hex), t / c / f: REAPER's GUID (an item's take: GUID#k) → the
  // Studio id of the track, clip or effect slot, z: the Studio ids of the
  // tracks that only show a frozen track's audio }. Save to REAPER writes
  // the song's changes into that file (rpp.js patch).
  var RPP_GUID_RE = /^\{[0-9A-Fa-f-]{36}\}(#\d{1,2})?$/, RPP_SID_RE = /^[tcf][a-z0-9]{6,24}$/;
  function normRppMap(m, kind, max) {
    var out = {}, n = 0;
    if (!isPlain(m)) return out;
    Object.keys(m).sort(cmpStr).forEach(function (g) {
      var v = m[g];
      if (n >= max || !RPP_GUID_RE.test(g) || typeof v !== "string" || !RPP_SID_RE.test(v) || v.charAt(0) !== kind) return;
      out[g] = v; n++;
    });
    return out;
  }
  function normRppLink(x) {
    if (!isPlain(x) || typeof x.path !== "string" || !SRC_PATH_RE.test(x.path) || x.path.indexOf("/..") >= 0 || !/\.rpp$/i.test(x.path)) return null;
    if (typeof x.h !== "string" || !/^[0-9a-f]{8}$/.test(x.h)) return null;
    var o = { path: x.path, h: x.h, t: normRppMap(x.t, "t", MAX_TRACKS * 2), c: normRppMap(x.c, "c", MAX_CLIPS * 2), f: normRppMap(x.f, "f", MAX_TRACKS * (MAX_FX + 4) + MAX_CLIPS) };
    var z = Array.isArray(x.z) ? x.z.filter(function (id) { return typeof id === "string" && RPP_SID_RE.test(id) && id.charAt(0) === "t"; }).slice(0, MAX_TRACKS) : [];
    if (z.length) o.z = z;
    return o;
  }
  // ---------- LD-MATCH: the song's own loudness target ----------
  // lt (optional, on projects): the Loudness window's Custom target,
  // { i: integrated LUFS -24..-6, tp: true peak dBTP -3..-0.1 }
  var LT_I = [-24, -6], LT_TP = [-3, -0.1];
  function normLt(x) {
    if (!x || typeof x !== "object" || !isNum(x.i) || !isNum(x.tp)) return null;
    return { i: round(clamp(x.i, LT_I[0], LT_I[1]), 1), tp: round(clamp(x.tp, LT_TP[0], LT_TP[1]), 1) };
  }
  // ---------- TUN-SONG: the song's own tunings (NULL JSFX 4.5 User 1-8) ----------
  // tu (optional, on projects): { "1".."8": Scala text } for the Tuning
  // slider's User 1-8 of NULL's pitched instruments (null-jsfx B39 P7).
  // REAPER reads them from Data/null_jsfx_tuning/user-0N.txt; Studio hands
  // the same text to the web runtime under that name (file_string). The
  // text is kept short: the comment lines (!) go, the lines after the 12th
  // pitch go (the reader stops there), so the plugin reads the same 12
  // values. scalaParse mirrors the JSFX reader (tun_num, tun_user) line for
  // line: a file it would play as Equal is refused here.
  var TUN_SLOTS = 8, TUN_LINE = 120, TUN_DESC = 200, TUN_MAX = 2048, TUN_IN_MAX = 64 * 1024;
  function tunNum(ln) {
    var i = 0, n = ln.length, c = n > 0 ? ln.charCodeAt(0) : 0, sg = 1, x = 0, dot = false, den = 0, d = 0, fi = 0, fk = 0;
    var at = function (j) { return j < n ? ln.charCodeAt(j) : 0; };
    while (i < n && (c === 32 || c === 9)) { i++; c = at(i); }
    if (c === 45) { sg = -1; i++; c = at(i); }
    while (i < n && c >= 48 && c <= 57) { x = x * 10 + c - 48; d++; i++; c = at(i); }
    if (c === 46) {
      dot = true; i++; c = at(i);
      while (i < n && c >= 48 && c <= 57) { fi = fi * 10 + c - 48; fk++; i++; c = at(i); }
      x += fi / Math.pow(10, fk);
    } else if (c === 47 && d > 0) {
      i++; c = at(i);
      while (i < n && c >= 48 && c <= 57) { den = den * 10 + c - 48; i++; c = at(i); }
    }
    return d > 0 || dot ? { x: x * sg, dot: dot, den: den } : null;
  }
  // text → { ok, desc, cents: [12] (key 0..11 off equal, 0 first), text (short) }
  // or { ok: false, why: "notes" | "bad" | "big" }
  function scalaParse(text) {
    if (typeof text !== "string" || text.length > TUN_IN_MAX) return { ok: false, why: "big" };
    var lines = text.replace(/\r\n?/g, "\n").split("\n");
    if (lines.length && lines[lines.length - 1] === "" && /\n$/.test(text.replace(/\r\n?/g, "\n"))) lines.pop();
    var st = 0, cnt = 0, j = 0, ok = true, w = 0, desc = "", keep = [], u = [], k;
    for (k = 0; k < lines.length && w < 1000 && j < 12; k++) {
      var ln = lines[k];
      w++;
      if (ln.charCodeAt(0) === 33) continue;                       // ! comment
      if (st === 0) { st = 1; desc = ln; keep.push(ln.slice(0, TUN_DESC)); continue; }
      var q = tunNum(ln);
      if (st === 1) { if (q) cnt = q.x; else ok = false; st = 2; keep.push(ln.slice(0, TUN_LINE)); continue; }
      if (q && (q.dot || (q.x > 0 && q.den >= 0))) {
        u.push((q.dot ? q.x : 1200 * Math.log(q.x / (q.den > 0 ? q.den : 1)) / Math.log(2)) - 100 * (j + 1));
      } else ok = false;
      keep.push(ln.slice(0, TUN_LINE));
      j++;
    }
    if (!ok || cnt !== 12 || j !== 12) return { ok: false, why: ok && st === 2 && cnt !== 12 ? "notes" : "bad" };
    var out = keep.join("\n") + "\n";
    if (out.length > TUN_MAX) return { ok: false, why: "big" };
    var cents = [0];
    for (k = 0; k < 11; k++) cents.push(Math.round(u[k] * 1e6) / 1e6);
    return { ok: true, desc: desc.trim().slice(0, 80), cents: cents, text: out };
  }
  function normTunings(x) {
    if (!isPlain(x)) return null;
    var o = {}, n = 0;
    for (var s = 1; s <= TUN_SLOTS; s++) {
      var v = x[String(s)];
      if (typeof v !== "string") continue;
      var r = scalaParse(v);
      if (r.ok) { o[String(s)] = r.text; n++; }
    }
    return n ? o : null;
  }
  function tuningPath(slot) { return "null_jsfx_tuning/user-0" + (slot | 0) + ".txt"; }
  // the files a NULL instrument opens (file_open of tuningPath), for the
  // web runtime: { "null_jsfx_tuning/user-0N.txt": { channels: 0, srate: 0, data: [], text } }
  function tuningFiles(tu) {
    var o = null;
    if (!isPlain(tu)) return null;
    for (var s = 1; s <= TUN_SLOTS; s++) {
      var v = tu[String(s)];
      if (typeof v === "string") (o || (o = {}))[tuningPath(s)] = { channels: 0, srate: 0, data: [], text: v };
    }
    return o;
  }
  // a NULL instrument's Tuning slider with User slots, or null
  function tuningSlider(FX) {
    var l = FX && FX.sliders ? FX.sliders.filter(function (sl) { return sl.name === "Tuning" && sl.enums && sl.enums.indexOf("User 1") >= 0; }) : [];
    return l[0] || null;
  }
  // the User slot (1-8) a Tuning value chooses, or 0
  function tuningSlot(sl, v) {
    if (!sl || !sl.enums) return 0;
    var k = Math.round(v - sl.min), u = sl.enums.indexOf("User 1");
    return u >= 0 && k >= u && k < u + TUN_SLOTS ? k - u + 1 : 0;
  }

  // One pass of «Match the target»: the NULL Maximizer's Input Gain moves
  // by the miss, clamped to its range (-12..+12 dB) and rounded to 0.1 dB.
  // → { gain, done, end: "" | "hi" (it needs more than +12) | "lo", fail }
  var MATCH_TOL = 0.1, MATCH_PASSES = 6, MATCH_GAIN = [-12, 12];
  function matchStep(gain, target, measured) {
    gain = isNum(gain) ? round(clamp(gain, MATCH_GAIN[0], MATCH_GAIN[1]), 1) : 0;
    if (!isNum(measured) || measured <= -70 || !isNum(target)) return { gain: gain, done: true, end: "", fail: true };
    var miss = target - measured;
    if (Math.abs(miss) <= MATCH_TOL + 1e-9) return { gain: gain, done: true, end: "" };
    var g = round(clamp(gain + miss, MATCH_GAIN[0], MATCH_GAIN[1]), 1);
    if (g === gain) return { gain: g, done: true, end: miss > 0 ? "hi" : "lo" };
    return { gain: g, done: false, end: "" };
  }
  // The Maximizer's sliders before the loop: the ceiling at or under the
  // target's true peak (-3..-0.1) and True Peak on; Learn (16) untouched.
  // P1 (orOS-20261208-parity-1): with i, the target loudness goes into its
  // Target (15, -24..-6 in 0.5 steps) too, so the Maximizer's own Learn in
  // REAPER aims at the same loudness → a new s object
  function matchCeil(s, tp, i) {
    var o = Object.assign({}, s || {}), lim = round(clamp(isNum(tp) ? tp : -1, LT_TP[0], LT_TP[1]), 1);
    var ceil = isNum(o["2"]) ? o["2"] : -0.3;
    if (ceil > lim) o["2"] = lim;
    o["13"] = 1;
    if (isNum(i)) o["15"] = Math.round(clamp(i, LT_I[0], LT_I[1]) * 2) / 2;
    return o;
  }

  // ---------- STUDIO-DAW E7: the reference track ----------
  // ref (optional, on projects): a finished song to compare with. It is
  // not a track: it never plays into the mix, an export, stems or a
  // measurement. { path: the file on the orOS disk, name, dur (s),
  // i: its integrated loudness (LUFS), off: the file's second at the
  // song's start (it plays in time with the song for A/B) }
  function normRef(x) {
    if (!x || typeof x !== "object" || typeof x.path !== "string" || !PATH_RE.test(x.path) || x.path.indexOf("/..") >= 0) return null;
    var o = { path: x.path, name: clipLine(x.name, 80), dur: num(x.dur, 0, MAX_SEC, 0, 3), off: num(x.off, -MAX_SEC, MAX_SEC, 0, 3) };
    if (isNum(x.i) && x.i >= -70 && x.i <= 10) o.i = round(x.i, 2);
    return o;
  }
  // the gain (dB) that puts the reference at the song's loudness; 0 when either is unknown
  function refGainDb(songI, refI) {
    if (!isNum(songI) || !isNum(refI) || songI <= -70 || refI <= -70) return 0;
    return round(clamp(songI - refI, -40, 24), 2);
  }
  // 1/3-octave bands ([[hz, db]], meter.js Spectrum) as a tonal balance:
  // each band against the mean of the bands from 40 Hz to 16 kHz, so two
  // songs at any loudness compare by their sound alone → [[hz, db]]
  function tonalBalance(bands) {
    if (!Array.isArray(bands)) return [];
    var use = bands.filter(function (b) { return Array.isArray(b) && isNum(b[0]) && isNum(b[1]) && b[0] >= 40 && b[0] <= 16000 && b[1] > -120; });
    if (!use.length) return [];
    var mean = use.reduce(function (s, b) { return s + b[1]; }, 0) / use.length;
    return use.map(function (b) { return [b[0], round(b[1] - mean, 1)]; });
  }
  // the reference's second for the song's second (A/B in time)
  function refAt(ref, sec) { return sec + (ref && isNum(ref.off) ? ref.off : 0); }
  // ---------- Books (Studio wave A2) ----------
  // { id, m, name, ch: [chapter project ids in order], open?, close?: the
  //   opening and closing credits projects, spec: "acx" | "storytel",
  //   pub?: { t, e } the Publishing title and its audiobook edition,
  //   meta?: { author, narrator, year, lang } when there is no Publishing,
  //   rt?: { path, dur, floor } the book's room tone on the disk,
  //   sample?: { p, a, b } the retail sample (project, seconds) }
  // A chapter that is gone (tombstone, other device) simply drops out of ch.
  var BOOK_KINDS = ["chapter", "open", "close"];
  var BOOK_SPECS = ["acx", "storytel"];
  var BOOK_ID_RE = /^b[a-z0-9]{6,20}$/;
  var PUB_ID_RE  = /^[A-Za-z0-9_-]{1,40}$/;
  function okBookId(id) { return typeof id === "string" && BOOK_ID_RE.test(id); }
  function normBook(x) {
    if (!x || typeof x !== "object" || !okBookId(x.id) || !okM(x.m)) return null;
    var seen = {}, ch = [];
    (Array.isArray(x.ch) ? x.ch : []).forEach(function (id) {
      if (ch.length < MAX_CHAPTERS && okId(id, "p") && !seen[id]) { seen[id] = 1; ch.push(id); }
    });
    var o = { id: x.id, m: x.m, name: clipLine(x.name, 120), ch: ch, spec: BOOK_SPECS.indexOf(x.spec) >= 0 ? x.spec : "acx" };
    if (okId(x.open, "p") && !seen[x.open]) o.open = x.open;
    if (okId(x.close, "p") && !seen[x.close] && x.close !== o.open) o.close = x.close;
    if (x.pub && typeof x.pub === "object" && typeof x.pub.t === "string" && PUB_ID_RE.test(x.pub.t)) {
      o.pub = { t: x.pub.t };
      if (typeof x.pub.e === "string" && PUB_ID_RE.test(x.pub.e)) o.pub.e = x.pub.e;
    }
    if (x.meta && typeof x.meta === "object") {
      var mt = {};
      ["author", "narrator"].forEach(function (k) { var v = clipLine(x.meta[k], 120); if (v) mt[k] = v; });
      if (isInt(x.meta.year) && x.meta.year >= 1000 && x.meta.year <= 9999) mt.year = x.meta.year;
      if (typeof x.meta.lang === "string" && /^[a-z]{2,3}$/.test(x.meta.lang)) mt.lang = x.meta.lang;
      if (Object.keys(mt).length) o.meta = mt;
    }
    if (x.rt && typeof x.rt === "object" && typeof x.rt.path === "string" && PATH_RE.test(x.rt.path) && x.rt.path.indexOf("/..") < 0) {
      o.rt = { path: x.rt.path, dur: num(x.rt.dur, 0, 120, 0, 3) };
      if (isNum(x.rt.floor) && x.rt.floor >= -200 && x.rt.floor <= 0) o.rt.floor = round(x.rt.floor, 1);
    }
    if (x.sample && typeof x.sample === "object" && okId(x.sample.p, "p")) {
      var a = num(x.sample.a, 0, MAX_SEC, 0, 3), b = num(x.sample.b, 0, MAX_SEC, 0, 3);
      if (b > a) o.sample = { p: x.sample.p, a: a, b: b };
    }
    return keepExtras(o, x, KNOWN.books);
  }
  // the parts of a book in playing order: [{ p (project), kind }]
  function bookParts(dat, bk) {
    var out = [], have = function (id) { var p = find(dat, "projects", id); return p && p.bk === bk.id ? p : null; };
    if (bk.open && have(bk.open)) out.push({ p: have(bk.open), kind: "open" });
    bk.ch.forEach(function (id) { var p = have(id); if (p) out.push({ p: p, kind: "chapter" }); });
    // a chapter of this book that ch does not list (its delete was undone, or
    // two devices added chapters at once) still shows, after the others
    var listed = {};
    out.forEach(function (x) { listed[x.p.id] = 1; });
    dat.projects.filter(function (p) { return p.bk === bk.id && p.kind === "chapter" && !listed[p.id]; })
      .sort(function (x, y) { return cmpStr(x.id, y.id); })
      .forEach(function (p) { out.push({ p: p, kind: "chapter" }); });
    if (bk.close && have(bk.close)) out.push({ p: have(bk.close), kind: "close" });
    return out;
  }
  function books(dat) { return Array.isArray(dat.books) ? dat.books : []; }
  function songCount(dat) { return dat.projects.filter(function (p) { return !p.bk; }).length; }
  function chapterCount(dat) { return dat.projects.filter(function (p) { return !!p.bk; }).length; }
  // ---------- STUDIO-DAW E6: templates and macros ----------
  // tpl (an optional top-level list, written only when there is one, like books):
  // { id: "y…", m, k: "track" | "project" | "macro", n: its name, d: its body as JSON text }
  //   track:   { tracks: [tracks without p, m, automation and freezes] } (a folder with its tracks)
  //   project: { proj: { bpm, sig, vol, fx, key, tm, rg }, tracks: [...] } (no clips, no sources)
  //   macro:   { steps: [commands.js commands] } ("@sel" in tracks or ids: what is selected)
  // d is text, so a Studio before E6 keeps a row as it is (wave A0 lists).
  var TPL_KINDS = ["track", "project", "macro"];
  var TPL_ID_RE = /^y[a-z0-9]{6,20}$/;
  var MAX_TPL   = 64;
  var MAX_TPL_D = 100000;           // characters of one body
  var MAX_MACRO = 40;               // steps of one macro (commands.js MAX_STEPS)
  function normTpl(x) {
    if (!isPlain(x) || typeof x.id !== "string" || !TPL_ID_RE.test(x.id) || !okM(x.m) || TPL_KINDS.indexOf(x.k) < 0) return null;
    if (typeof x.d !== "string" || x.d.length > MAX_TPL_D || x.d.charAt(0) !== "{") return null;
    return { id: x.id, m: x.m, k: x.k, n: clipLine(x.n, 80), d: x.d };
  }
  function tplList(dat, k) {
    return (Array.isArray(dat.tpl) ? dat.tpl : []).filter(function (x) { return !k || x.k === k; })
      .sort(function (a, b) { return a.n.localeCompare(b.n) || cmpStr(a.id, b.id); });
  }
  function tplBody(row) {
    if (!row) return null;
    var b; try { b = JSON.parse(row.d); } catch (e) { return null; }
    if (!isPlain(b)) return null;
    if (row.k === "macro") return Array.isArray(b.steps) ? { steps: b.steps.slice(0, MAX_MACRO).filter(isPlain) } : null;
    var trs = (Array.isArray(b.tracks) ? b.tracks : []).slice(0, MAX_TRACKS).filter(isPlain);
    if (row.k === "track") return trs.length ? { tracks: trs } : null;
    return { proj: isPlain(b.proj) ? b.proj : {}, tracks: trs };
  }
  function tplRow(k, name, body, id) {
    var d = JSON.stringify(body);
    if (d.length > MAX_TPL_D) return null;
    return normTpl({ id: id, m: 0, k: k, n: name, d: d });
  }
  // the tracks of a track template: ids and their folder tracks, in order
  function tplTracks(dat, ids) {
    var want = {}, first = ids.length ? find(dat, "tracks", ids[0]) : null;
    if (!first) return [];
    var all = tracksOf(dat, first.p), grew = true;
    ids.forEach(function (id) { want[id] = 1; });
    while (grew) {
      grew = false;
      all.forEach(function (t) { if (!want[t.id] && t.par && want[t.par]) { want[t.id] = 1; grew = true; } });
    }
    return all.filter(function (t) { return want[t.id]; }).map(function (t) {
      var o = JSON.parse(JSON.stringify(t));
      delete o.p; delete o.m; delete o.auto; delete o.br; delete o.lv; delete o.solo; delete o.fz;
      return o;
    });
  }
  function trackTpl(dat, ids, name, id) { var trs = tplTracks(dat, ids); return trs.length ? tplRow("track", name, { tracks: trs }, id) : null; }
  function projectTpl(dat, pid, name, id) {
    var p = find(dat, "projects", pid);
    if (!p) return null;
    var o = { bpm: p.bpm, sig: p.sig, vol: p.vol, fx: p.fx };
    ["key", "tm", "rg"].forEach(function (k) { if (p[k]) o[k] = p[k]; });
    return tplRow("project", name, { proj: o, tracks: tplTracks(dat, tracksOf(dat, pid).map(function (t) { return t.id; })) }, id);
  }
  // A template's tracks into project pid: new ids, folders, sends and
  // sidechain keys among them kept, those to other tracks dropped.
  // map: old id → new id (filled in) → normalised tracks (m 0)
  function remapFx(fx, map) {
    return (Array.isArray(fx) ? fx : []).map(function (x) {
      if (!isPlain(x) || !x.sc) return x;
      var y = Object.assign({}, x);
      if (map[x.sc]) y.sc = map[x.sc]; else { delete y.sc; delete y.km; }
      return y;
    });
  }
  function tplInsert(trs, pid, ord, newIdFn, map) {
    map = map || {};
    trs.forEach(function (t) { if (typeof t.id === "string") map[t.id] = newIdFn("t"); });
    var out = [];
    trs.forEach(function (t, k) {
      if (!map[t.id]) return;
      var x = Object.assign({}, t, { id: map[t.id], m: 0, p: pid, ord: ord + k, fx: remapFx(t.fx, map) });
      if (x.par) { if (map[x.par]) x.par = map[x.par]; else delete x.par; }
      if (Array.isArray(x.snd)) x.snd = x.snd.filter(function (q) { return q && map[q.to]; }).map(function (q) { return Object.assign({}, q, { to: map[q.to] }); });
      delete x.auto; delete x.br; delete x.lv; delete x.fz;
      var n = normTrack(x);
      if (n) out.push(n);
    });
    return out;
  }
  // A new project from a project template → { project, tracks }
  function tplProject(body, name, newIdFn) {
    var q = body.proj || {}, map = {};
    var trs = tplInsert(body.tracks || [], "pnew000000", 0, newIdFn, map);
    var pid = newIdFn("p");
    var p = normProject({ id: pid, m: 0, name: name, bpm: q.bpm, sig: q.sig, vol: q.vol, fx: remapFx(q.fx, map), key: q.key, tm: q.tm, rg: q.rg });
    return { project: p, tracks: trs.map(function (t) { return Object.assign({}, t, { p: pid }); }) };
  }
  // A macro's steps with "@sel" in tracks and ids put as the selection
  function macroSteps(steps, selTracks, selClips) {
    return steps.map(function (s) {
      var o = Object.assign({}, s);
      // nothing selected: "@sel" stays and picks nothing (never every track)
      if (o.tracks === "@sel" && selTracks.length) o.tracks = selTracks.join(",");
      if (o.ids === "@sel" && selClips.length) o.ids = selClips.join(",");
      return o;
    });
  }
  function normTrack(x) {
    if (!x || typeof x !== "object" || !okId(x.id, "t") || !okM(x.m) || !okId(x.p, "p")) return null;
    var t = {
      id: x.id, m: x.m, p: x.p,
      name: clipLine(x.name, MAX_NAME),
      color: COLORS.indexOf(x.color) >= 0 ? x.color : COLORS[0],
      vol: num(x.vol, VOL_MIN, VOL_MAX, 0, 1),
      pan: isNum(x.pan) ? Math.round(clamp(x.pan, -100, 100)) : 0,
      mute: x.mute === true,
      solo: x.solo === true,
      ord: isNum(x.ord) ? round(clamp(x.ord, -1e6, 1e6), 4) : 0,
      fx: normFx(x.fx)
    };
    if (x.bus === 1) t.bus = 1;
    if (okId(x.par, "t") && x.par !== x.id) t.par = x.par;
    var snd = normSends(x.snd, x.id);
    if (snd.length) t.snd = snd;
    if (x.ph === 1) t.ph = 1;
    if (isNum(x.w) && Math.round(clamp(x.w, 0, 200)) !== 100) t.w = Math.round(clamp(x.w, 0, 200));
    if (typeof x.rgb === "string" && RGB_RE.test(x.rgb.toLowerCase())) t.rgb = x.rgb.toLowerCase();
    fnOf(t, x);
    if (typeof x.inst === "string" && INST_RE.test(x.inst)) t.inst = x.inst;
    // smp: the pack that plays the notes; inst stays the built-in sound of
    // the same kind, which an older Studio (and a pack that cannot load) plays
    if (typeof x.smp === "string" && SMP_RE.test(x.smp)) t.smp = x.smp;
    var auto = normAuto(x.auto, t.fx);
    if (auto.length) t.auto = auto;
    // br: frozen through a plugin on orOS Bridge: the plugin, its state
    // on the disk and the track it was frozen from (studio.js 9c)
    var br = x.br;
    if (br && typeof br === "object" && typeof br.id === "string" && BR_ID_RE.test(br.id) && okId(br.from, "t")) {
      t.br = { id: br.id, name: clipLine(br.name, 80), st: "", from: br.from };
      if (typeof br.st === "string" && PATH_RE.test(br.st) && br.st.indexOf("/..") < 0) t.br.st = br.st;
    }
    // lv: recorded dry through a plugin live on the inputs (orOS Bridge 0.5.0):
    // the plugin and its sound on the disk, which a freeze starts from
    var lv = x.lv;
    if (lv && typeof lv === "object" && typeof lv.id === "string" && BR_ID_RE.test(lv.id)) {
      t.lv = { id: lv.id, name: clipLine(lv.name, 80), st: "" };
      if (typeof lv.st === "string" && PATH_RE.test(lv.st) && lv.st.indexOf("/..") < 0) t.lv.st = lv.st;
    }
    var fz = normFz(x.fz);
    if (fz) t.fz = fz;
    return keepExtras(t, x, KNOWN.tracks);
  }
  // FRZ-1: a track frozen to audio. { path (the sound on the disk, FLAC),
  // a, b (the song time it covers), sig (freezeSig when it was made), at }.
  // An older Studio keeps it (keepExtras) and plays the chain: the same sound.
  var FZ_SIG_RE = /^[0-9a-f]{8}$/;
  function normFz(z) {
    if (!isPlain(z) || typeof z.path !== "string" || !PATH_RE.test(z.path) || z.path.indexOf("/..") >= 0 || !/\.flac$/i.test(z.path)) return null;
    if (!isNum(z.a) || !isNum(z.b) || z.a < 0 || z.b <= z.a || z.b > MAX_SEC + 60 || typeof z.sig !== "string" || !FZ_SIG_RE.test(z.sig)) return null;
    return { path: z.path, a: Math.round(z.a * 1e6) / 1e6, b: Math.round(z.b * 1e6) / 1e6, sig: z.sig, at: isNum(z.at) && z.at > 0 ? Math.round(z.at) : 0 };
  }
  // What a freeze depends on, as 8 hex digits (FNV-1a over a stable JSON
  // without edit stamps): the track's chain, its effects' automation, its
  // clips (with their notes and take effects), its instrument and the tempo
  // map. Anything else (fader, pan, sends, folder) stays live.
  function stableJson(v) {
    if (Array.isArray(v)) return "[" + v.map(stableJson).join(",") + "]";
    if (isPlain(v)) return "{" + Object.keys(v).filter(function (k) { return k !== "m"; }).sort().map(function (k) { return JSON.stringify(k) + ":" + stableJson(v[k]); }).join(",") + "}";
    return JSON.stringify(v === undefined ? null : v);
  }
  function freezeSig(tr, clips, tempo) {
    var lanes = (tr && tr.auto || []).filter(function (l) { return !!laneFx(l.k); });
    var cl = (clips || []).filter(function (c) { return c && c.t === tr.id && !c.mu; }).slice().sort(function (p, q) { return p.id < q.id ? -1 : p.id > q.id ? 1 : 0; });
    var s = stableJson({ fx: tr.fx || [], auto: lanes, inst: tr.inst || "", smp: tr.smp || "", clips: cl, tempo: tempo || null }), h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ("0000000" + h.toString(16)).slice(-8);
  }
  // Why a track cannot be frozen ("" = it can): a folder, a live Bridge
  // slot (orOS Bridge has its own freeze), a sidechain in or out, nothing
  // in its chain, no clips
  function freezeBlock(tracks, tr, clips) {
    if (!tr) return "none";
    if (tr.bus === 1) return "folder";
    if (bridgeSlot(tr.fx)) return "bridge";
    var on = (tr.fx || []).filter(function (x) { return x.on; });
    if (!on.length) return "nofx";
    if (on.some(function (x) { return x.sc; })) return "keyed";
    if ((tracks || []).some(function (o) { return o.id !== tr.id && (o.fx || []).some(function (x) { return x.on && x.sc === tr.id; }); })) return "keys";
    if (!(clips || []).some(function (c) { return c.t === tr.id && !c.mu; })) return "empty";
    return "";
  }
  // A source's licence card; null when there is none.
  function normLic(x) {
    if (!x || typeof x !== "object" || LICENCES.indexOf(x.k) < 0) return null;
    var o = { k: x.k }, by = clipLine(x.by, 80), title = clipLine(x.title, 120);
    if (by) o.by = by;
    if (title) o.title = title;
    if (typeof x.url === "string" && URL_RE.test(x.url.trim())) o.url = x.url.trim();
    return o;
  }
  // st (optional, on sources, Studio wave S2): this sound is a part
  // separated from another source of the project (stems.js):
  // { of: source id, k: one of STEMS }. Kept so the Studio can tell
  // where a stem came from; written only when set.
  var STEMS = ["vocals", "drums", "bass", "other", "inst", "voice", "tuned"];   // D7: tuned (tunedsp.js)
  function normSt(x) {
    if (!x || typeof x !== "object" || !okId(x.of, "s") || STEMS.indexOf(x.k) < 0) return null;
    return { of: x.of, k: x.k };
  }
  // ---------- STUDIO-DAW D7: tuning ----------
  // A tuned source's edits, so its notes can be changed again:
  // [[a, b (seconds of the original), cents -2400..2400, drift 0..100, vibrato 0..200]]
  var MAX_TN = 4000;
  function normTn(x) {
    if (!Array.isArray(x)) return [];
    var out = [];
    x.slice(0, MAX_TN).forEach(function (e) {
      if (!Array.isArray(e) || !isNum(e[0]) || !isNum(e[1]) || !(e[1] > e[0])) return;
      out.push([round(clamp(e[0], 0, MAX_SEC), 3), round(clamp(e[1], 0, MAX_SEC), 3), Math.round(clamp(isNum(e[2]) ? e[2] : 0, -2400, 2400)),
                Math.round(clamp(isNum(e[3]) ? e[3] : 0, 0, 100)), Math.round(clamp(isNum(e[4]) ? e[4] : 100, 0, 200))]);
    });
    return out.sort(function (a, b) { return a[0] - b[0]; });
  }
  // The project's key: { k: 0 (C)..11, s: a scale of notes.js }
  var KEY_SCALES = ["major", "minor", "harm", "dorian", "mixo", "penta", "mpenta", "blues"];
  function normKey(x) {
    if (!x || typeof x !== "object" || !isNum(x.k) || x.k !== Math.round(x.k) || x.k < 0 || x.k > 11 || KEY_SCALES.indexOf(x.s) < 0) return null;
    return { k: x.k, s: x.s };
  }
  // NULL effects that tune to a key: the key's slider, the scale's slider
  // and the scale's value there (no value: the effect has no such scale)
  var KEYED_FX = {
    pitch_correction: { k: 1, s: 2, v: { major: 1, minor: 2, harm: 3, penta: 4, mpenta: 5, blues: 6, dorian: 7, mixo: 8 }, none: 0 },
    harmonizer: { k: 10, s: 11, v: { major: 0, minor: 1, dorian: 2, mixo: 3, harm: 4, penta: 5, mpenta: 6 } }
  };
  // a new effect's settings for the key: {} when it does not tune or there is no key
  function keyParams(id, key) {
    var f = KEYED_FX[id], o = {};
    key = normKey(key);
    if (!f || !key) return o;
    o[f.k] = key.k;
    if (f.v[key.s] != null) o[f.s] = f.v[key.s];
    return o;
  }
  // The project's key moved from old to key: every tuning effect still on
  // the old key (or, with no old key, on its defaults) follows. → the new
  // chain, or the same array when nothing changed.
  function followKey(items, old, key) {
    key = normKey(key); old = normKey(old);
    if (!key || !Array.isArray(items)) return items;
    var changed = false, out = items.map(function (x) {
      var f = KEYED_FX[x.id];
      if (!f) return x;
      var s = x.s || {}, k0 = isNum(s[f.k]) ? s[f.k] : 0, s0 = isNum(s[f.s]) ? s[f.s] : 0;
      var was = old ? (k0 === old.k && (f.v[old.s] == null || s0 === f.v[old.s])) : (k0 === 0 && s0 === (f.none != null ? f.none : s0));
      if (!was) return x;
      var ns = Object.assign({}, s, keyParams(x.id, key));
      if (JSON.stringify(ns) === JSON.stringify(s)) return x;
      changed = true;
      return Object.assign({}, x, { s: ns });
    });
    return changed ? out : items;
  }
  // ai (optional, on sources; ACE-3): the ACE-Step job that made this sound,
  // so «Another version» can run it again: { t task, k track ("" none),
  // c caption, l lyrics, g language, lm 0|1, s seed, a, d (song seconds),
  // fb, tb (the bars asked for), src [track ids it listened to] }.
  var AI_WORD_RE = /^[a-z0-9_]{1,20}$/;
  function normAi(x) {
    if (!x || typeof x !== "object" || typeof x.t !== "string" || !AI_WORD_RE.test(x.t)) return null;
    var o = { t: x.t, k: typeof x.k === "string" && AI_WORD_RE.test(x.k) ? x.k : "",
              c: typeof x.c === "string" ? x.c.replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, 400) : "",
              l: typeof x.l === "string" ? x.l.replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").slice(0, 4000) : "",
              g: typeof x.g === "string" && /^[a-z]{2,8}$/.test(x.g) ? x.g : "unknown", lm: x.lm === 1 ? 1 : 0,
              s: isNum(x.s) ? Math.floor(clamp(x.s, 0, 2147483647)) : 0, a: num(x.a, 0, MAX_SEC, 0, 3), d: num(x.d, 0, MAX_SEC, 0, 3),
              fb: Math.round(num(x.fb, 1, 2000, 1, 0)), tb: Math.round(num(x.tb, 1, 2000, 1, 0)), src: [] };
    if (o.tb < o.fb) o.tb = o.fb;
    if (Array.isArray(x.src)) x.src.slice(0, 64).forEach(function (id) { if (okId(id, "t") && o.src.indexOf(id) < 0) o.src.push(id); });
    return o;
  }
  function normSource(x) {
    if (!x || typeof x !== "object" || !okId(x.id, "s") || !okM(x.m) || !okId(x.p, "p")) return null;
    if (typeof x.path !== "string" || !SRC_PATH_RE.test(x.path) || x.path.indexOf("/..") >= 0) return null;
    var o = {
      id: x.id, m: x.m, p: x.p,
      name: clipLine(x.name, 80),
      path: x.path,
      dur: num(x.dur, 0, MAX_SEC, 0, 6),
      ch: x.ch === 1 ? 1 : 2
    };
    var lic = normLic(x.lic);
    if (lic) o.lic = lic;
    var st = normSt(x.st);
    if (st) o.st = st;
    if (st && st.k === "tuned") { var tn = normTn(x.tn); if (tn.length) o.tn = tn; }
    var ai = normAi(x.ai);
    if (ai) o.ai = ai;
    if (x.aig === 1) o.aig = 1;                   // AI-MARK-A: the sound was made by a generative AI (ACE-Step)
    return keepExtras(o, x, KNOWN.sources);
  }
  // The sounds a project's clips play that carry a licence card, in the
  // order they first play: [{ id, name, lic, credit }], credit = true when
  // the licence asks for the author to be named.
  function credits(dat, pid) {
    var seen = {}, out = [];
    ofProject(dat, "clips", pid).filter(function (c) { return !isMidi(c); })
      .sort(function (x, y) { return x.at - y.at || cmpStr(x.id, y.id); })
      .forEach(function (c) {
        if (seen[c.s]) return;
        seen[c.s] = true;
        var s = find(dat, "sources", c.s);
        if (s && s.lic) out.push({ id: s.id, name: s.name, lic: s.lic, credit: !!CREDIT_LICS[s.lic.k] });
      });
    return out;
  }
  // Notes of a MIDI clip: [pitch, start, len, vel], in time order.
  function cmpNote(a, b) { return a[1] - b[1] || a[0] - b[0] || a[2] - b[2] || a[3] - b[3]; }
  function normNotes(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length && out.length < MAX_NOTES * 2; i++) {
      var x = list[i];
      if (!Array.isArray(x) || !isNum(x[0]) || !isNum(x[1]) || !isNum(x[2]) || x[2] <= 0) continue;
      out.push([Math.round(clamp(x[0], 0, 127)), round(clamp(x[1], 0, MAX_SEC), 4),
                round(clamp(x[2], MIN_NOTE, MAX_SEC), 4), isNum(x[3]) ? Math.round(clamp(x[3], 1, 127)) : 100]);
    }
    return out.sort(cmpNote).slice(0, MAX_NOTES);
  }
  function isMidi(c) { return !!c && Array.isArray(c.n); }
  // ---------- Controllers (STUDIO-DAW D5) ----------
  function ccRange(ctl) { return ctl === CC_BEND ? [-8192, 8191] : [0, 127]; }
  function cmpCc(a, b) { return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]; }
  function normCc(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length && out.length < MAX_CC * 2; i++) {
      var x = list[i];
      if (!Array.isArray(x) || !isNum(x[0]) || !isInt(x[1]) || x[1] < 0 || x[1] > CC_PROG || !isNum(x[2])) continue;
      var r = ccRange(x[1]);
      out.push([round(clamp(x[0], 0, MAX_SEC), 4), x[1], Math.round(clamp(x[2], r[0], r[1]))]);
    }
    out.sort(cmpCc);
    // one value per ctl at one time: the last one written wins
    var keep = [];
    out.forEach(function (q) { var l = keep[keep.length - 1]; if (l && l[0] === q[0] && l[1] === q[1]) keep[keep.length - 1] = q; else keep.push(q); });
    return keep.slice(0, MAX_CC);
  }
  // the value of `ctl` at content time t (null before its first point)
  function ccAt(cc, ctl, t) {
    var v = null;
    (cc || []).forEach(function (q) { if (q[1] === ctl && q[0] <= t + 1e-9) v = q[2]; });
    return v;
  }
  // a controller event as MIDI bytes on channel 10 (a NULL instrument's channel)
  function ccBytes(ctl, v) {
    if (ctl === CC_BEND) { var b = clamp(Math.round(v), -8192, 8191) + 8192; return [0xE9, b & 127, b >> 7]; }
    if (ctl === CC_PROG) return [0xC9, clamp(Math.round(v), 0, 127)];
    return [0xB9, ctl, clamp(Math.round(v), 0, 127)];
  }
  // The sustain pedal's down spans in content time: [[from, to]]
  function pedalSpans(c) {
    var out = [], down = null;
    (c.cc || []).forEach(function (q) {
      if (q[1] !== 64) return;
      if (q[2] >= 64 && down == null) down = q[0];
      else if (q[2] < 64 && down != null) { out.push([down, q[0]]); down = null; }
    });
    if (down != null) out.push([down, Infinity]);
    return out;
  }
  // The controller moves of a MIDI clip in project time within from..to:
  // [{ at, s, ctl, v, cc: bytes }]. Each ctl's last value before the start
  // is sent at the start (chased), so a pass started anywhere sounds right.
  function clipCc(c, from, to) {
    var out = [];
    if (!isMidi(c) || !c.cc || !c.cc.length) return out;
    var o = c.at - c.off, start = Math.max(from, c.at), end = Math.min(clipEnd(c), to), chase = {};
    if (start >= end) return out;
    c.cc.forEach(function (q) {
      var s = o + q[0];
      if (s < start - 1e-9) { chase[q[1]] = q; return; }
      if (s >= end) return;
      out.push({ at: s, s: s, ctl: q[1], v: q[2], cc: ccBytes(q[1], q[2]) });
    });
    var head = Object.keys(chase).map(function (k) { var q = chase[k]; return { at: start, s: start, ctl: q[1], v: q[2], cc: ccBytes(q[1], q[2]) }; });
    return head.concat(out);
  }
  function normClip(x) {
    if (!x || typeof x !== "object" || !okId(x.id, "c") || !okM(x.m) ||
        !okId(x.p, "p") || !okId(x.t, "t")) return null;
    var midi = x.s === undefined && Array.isArray(x.n);
    if (!midi && !okId(x.s, "s")) return null;
    if (!isNum(x.len) || x.len <= 0) return null;
    var len = num(x.len, MIN_LEN, MAX_SEC, 0, 6);
    var fi = num(x.fi, 0, len, 0, 4), fo = num(x.fo, 0, len, 0, 4);
    if (fi + fo > len) { var k = len / (fi + fo); fi = round(fi * k, 4); fo = round(fo * k, 4); }
    var o = { id: x.id, m: x.m, p: x.p, t: x.t };
    if (!midi) o.s = x.s;
    o.at = num(x.at, 0, MAX_SEC, 0, 6);
    o.off = num(x.off, 0, MAX_SEC, 0, 6);
    o.len = len;
    o.gain = num(x.gain, GAIN_MIN, GAIN_MAX, 0, 1);
    o.fi = fi; o.fo = fo;
    if (midi) {
      var nm = clipLine(x.name, MAX_NAME);
      if (nm) o.name = nm;
      o.n = normNotes(x.n);
      var cc = normCc(x.cc);
      if (cc.length) o.cc = cc;
    }
    // STUDIO-DAW D0
    if (!midi) {
      if (isNum(x.r) && round(clamp(x.r, MIN_RATE, MAX_RATE), 6) !== 1) o.r = round(clamp(x.r, MIN_RATE, MAX_RATE), 6);
      if (x.pp === 1) o.pp = 1;
      if (isNum(x.st) && round(clamp(x.st, -24, 24), 3) !== 0) o.st = round(clamp(x.st, -24, 24), 3);
      if (x.lp === 1) o.lp = 1;
      if (x.rv === 1) o.rv = 1;
      if (x.ft === 1) o.ft = 1;                     // D9: follows the project's tempo
      var sm = normSm(x.sm);                        // R4: stretch markers
      if (sm.length) o.sm = sm;
      var ev = normEnv(x.ev, ENV_V[0], ENV_V[1]), ep = normEnv(x.ep, ENV_P[0], ENV_P[1]);   // R5: take envelopes
      if (ev.length) o.ev = ev;
      if (ep.length) o.ep = ep;
      var sp = normSp(x.sp);                        // R8: spectral edits
      if (sp.length) o.sp = sp;
      if (x.fm === 1 && (o.st || o.ep)) o.fm = 1;  // D9: formants kept while the pitch moves
    }
    if (isNum(x.pan) && Math.round(clamp(x.pan, -100, 100)) !== 0) o.pan = Math.round(clamp(x.pan, -100, 100));
    if (FADE_SHAPES.indexOf(x.fis) > 0) o.fis = x.fis;
    if (FADE_SHAPES.indexOf(x.fos) > 0) o.fos = x.fos;
    var tfx = normFx(x.fx, MAX_TAKE_FX);
    if (tfx.length) o.fx = tfx;
    if (typeof x.grp === "string" && GRP_RE.test(x.grp)) o.grp = x.grp;
    if (isNum(x.ln) && x.ln === Math.round(x.ln) && x.ln >= 1 && x.ln <= MAX_TAKES) o.ln = x.ln;   // E1: a take lane
    if (x.mu === 1) o.mu = 1;                     // R1: muted (stays in place, is not heard)
    if (x.lk === 1) o.lk = 1;                     // R1: locked (cannot be moved, trimmed or deleted by hand)
    return keepExtras(o, x, KNOWN.clips);
  }
  // A MIDI clip at another tempo: everything scaled by r (old bpm / new bpm),
  // so the notes stay on the same bars and beats.
  // D9: an audio clip that follows the tempo (ft) keeps its bars and beats
  // the same way: it starts and lasts r times as long and plays the same
  // stretch of its file at rate / r (pitch kept when pp is on). When the
  // rate reaches its limit, the clip ends where that rate's file runs out.
  function followsTempo(c) { return isMidi(c) || (!!c && c.ft === 1); }
  function retimeClip(c, r) {
    if (!(r > 0) || r === 1) return c;
    if (!isMidi(c)) {
      if (!c || c.ft !== 1) return c;
      var r0 = clipRate(c), r1 = clamp(r0 / r, MIN_RATE, MAX_RATE), k = r0 / r1;
      return normClip(Object.assign({}, c, { at: c.at * r, len: c.len * k, fi: c.fi * k, fo: c.fo * k, r: r1 })) || c;
    }
    var n = Object.assign({}, c, {
      at: c.at * r, off: c.off * r, len: c.len * r, fi: c.fi * r, fo: c.fo * r,
      n: c.n.map(function (q) { return [q[0], q[1] * r, q[2] * r, q[3]]; })
    });
    if (c.cc) n.cc = c.cc.map(function (q) { return [q[0] * r, q[1], q[2]]; });
    return normClip(n) || c;
  }
  // The notes of a MIDI clip that play, in project time, within from..to:
  // [{ at, end, p, v, g }] (g = the clip's gain and fades at the note's start).
  function clipNotes(c, from, to) {
    var out = [];
    if (!isMidi(c)) return out;
    var o = c.at - c.off, end = Math.min(clipEnd(c), to), cg = dbToGain(c.gain), ped = c.cc ? pedalSpans(c) : [];
    c.n.forEach(function (q) {
      if (q[1] < c.off - 1e-9) return;
      var s = o + q[1];
      if (s >= end) return;
      var ne = q[1] + q[2];
      ped.forEach(function (sp) { if (ne > sp[0] && ne < sp[1]) ne = sp[1]; });   // the pedal holds it
      var e = Math.min(end, o + ne), a = Math.max(s, from);
      if (e - a <= 1e-4) return;
      out.push({ at: a, end: e, s: s, p: q[0], v: q[3], g: cg * fadeGainAt(c, a - c.at) });
    });
    return out;
  }

  var NORM = { projects: normProject, tracks: normTrack, sources: normSource, clips: normClip };
  var LISTS = ["projects", "tracks", "sources", "clips"];

  function emptyData() { return { ver: DATA_VER, projects: [], tracks: [], sources: [], clips: [], tombs: {} }; }

  // ---------- Merge: symmetric, idempotent, canonical ----------
  // Same stamp, different content: the copy with more data wins (an older
  // Studio's copy lacks the fields it does not know, such as track.inst),
  // then the larger JSON text, so both sides pick the same one.
  function tieWins(x, cur) {
    var sx = JSON.stringify(x), sc = JSON.stringify(cur);
    return sx.length !== sc.length ? sx.length > sc.length : sx > sc;
  }
  function mergeStudio(A, B) {
    var a = A || {}, b = B || {};
    var tombs = {};
    [a.tombs, b.tombs].forEach(function (tm) {
      if (!tm || typeof tm !== "object" || Array.isArray(tm)) return;
      Object.keys(tm).forEach(function (id) {
        if (!ANY_ID_RE.test(id) || !okM(tm[id])) return;
        if (!(id in tombs) || tm[id] > tombs[id]) tombs[id] = tm[id];
      });
    });
    var out = emptyData();
    LISTS.forEach(function (key) {
      var best = {};
      [a[key], b[key]].forEach(function (list) {
        if (!Array.isArray(list)) return;
        list.forEach(function (raw) {
          var x = NORM[key](raw);
          if (!x) return;
          var cur = best[x.id];
          if (!cur || x.m > cur.m || (x.m === cur.m && tieWins(x, cur))) best[x.id] = (key === "tracks" || key === "projects") ? rescueChain(x, cur) : x;
          else if (key === "tracks" || key === "projects") best[x.id] = rescueChain(cur, x);
        });
      });
      Object.keys(best).sort(cmpStr).forEach(function (id) {
        if (id in tombs && tombs[id] >= best[id].m) return;
        out[key].push(best[id]);
      });
    });
    // books (wave A2): written only when there is one, so older data keeps its bytes
    var bb = {};
    [a.books, b.books].forEach(function (list) {
      if (!Array.isArray(list)) return;
      list.forEach(function (raw) {
        var x = normBook(raw);
        if (!x) return;
        var cur = bb[x.id];
        if (!cur || x.m > cur.m || (x.m === cur.m && tieWins(x, cur))) bb[x.id] = x;
      });
    });
    var bl = Object.keys(bb).sort(cmpStr).filter(function (id) { return !(id in tombs && tombs[id] >= bb[id].m); }).slice(0, MAX_BOOKS);
    if (bl.length) out.books = bl.map(function (id) { return bb[id]; });
    // templates and macros (STUDIO-DAW E6): the same way
    var tb = {};
    [a.tpl, b.tpl].forEach(function (list) {
      if (!Array.isArray(list)) return;
      list.forEach(function (raw) {
        var x = normTpl(raw);
        if (!x) return;
        var cur = tb[x.id];
        if (!cur || x.m > cur.m || (x.m === cur.m && tieWins(x, cur))) tb[x.id] = x;
      });
    });
    var tl = Object.keys(tb).sort(cmpStr).filter(function (id) { return !(id in tombs && tombs[id] >= tb[id].m); }).slice(0, MAX_TPL);
    if (tl.length) out.tpl = tl.map(function (id) { return tb[id]; });
    Object.keys(tombs).sort(cmpStr).forEach(function (id) { out.tombs[id] = tombs[id]; });
    // a newer Studio's data version and its lists or records (wave A0)
    [a.ver, b.ver].forEach(function (v) { if (isInt(v) && v > out.ver && v <= MAX_VER) out.ver = v; });
    var xkeys = {};
    [a, b].forEach(function (d) {
      if (!isPlain(d)) return;
      Object.keys(d).forEach(function (k) { if (!TOP_KEYS[k] && okKey(k)) xkeys[k] = 1; });
    });
    Object.keys(xkeys).sort(cmpStr).slice(0, MAX_XLISTS).forEach(function (key) {
      var va = a[key], vb = b[key];
      if (Array.isArray(va) || Array.isArray(vb)) {
        var best = {};
        [va, vb].forEach(function (list) {
          if (!Array.isArray(list)) return;
          list.forEach(function (raw) {
            var x = normXRow(raw);
            if (!x) return;
            var cur = best[x.id];
            if (!cur || x.m > cur.m || (x.m === cur.m && tieWins(x, cur))) best[x.id] = x;
          });
        });
        out[key] = Object.keys(best).sort(cmpStr).filter(function (id) {
          return !(id in tombs && tombs[id] >= best[id].m);
        }).slice(0, MAX_XROWS).map(function (id) { return best[id]; });
        return;
      }
      var rec = null;
      [va, vb].forEach(function (r) {
        if (!isPlain(r) || !okM(r.m)) return;
        var x = plainJson(r, 0);
        if (x === undefined || JSON.stringify(x).length > MAX_XROW) return;
        if (!rec || x.m > rec.m || (x.m === rec.m && tieWins(x, rec))) rec = x;
      });
      if (rec) out[key] = rec;
    });
    return out;
  }

  // ---------- Lookups ----------
  function find(dat, key, id) {
    var list = dat[key] || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function ofProject(dat, key, pid) { return dat[key].filter(function (x) { return x.p === pid; }); }
  function tracksOf(dat, pid) {
    return ofProject(dat, "tracks", pid).sort(function (x, y) { return x.ord - y.ord || cmpStr(x.id, y.id); });
  }
  // The clips that play on a track (take lanes left out, STUDIO-DAW E1).
  function byAt(x, y) { return x.at - y.at || cmpStr(x.id, y.id); }
  function clipsOfTrack(dat, tid) {
    return dat.clips.filter(function (c) { return c.t === tid && !isTake(c); }).sort(byAt);
  }
  // E1: the clips of a track's take lanes, and every clip of it.
  function takesOfTrack(dat, tid) {
    return dat.clips.filter(function (c) { return c.t === tid && isTake(c); }).sort(function (x, y) { return x.ln - y.ln || byAt(x, y); });
  }
  function allClipsOfTrack(dat, tid) { return dat.clips.filter(function (c) { return c.t === tid; }).sort(byAt); }
  function newestFirst(list) {
    return list.slice().sort(function (x, y) { return y.m - x.m || cmpStr(x.id, y.id); });
  }
  function newId(kind, r) {
    var s = kind;
    for (var i = 0; i < 12; i++) s += "abcdefghijklmnopqrstuvwxyz0123456789".charAt(Math.floor(r() * 36));
    return s;
  }
  // The next free colour for a new track (the first one not in use).
  function nextColor(tracks) {
    for (var i = 0; i < COLORS.length; i++) {
      if (!tracks.some(function (t) { return t.color === COLORS[i]; })) return COLORS[i];
    }
    return COLORS[tracks.length % COLORS.length];
  }

  // ---------- Time: bars and beats ----------
  function beatSec(bpm) { return 60 / clamp(bpm, MIN_BPM, MAX_BPM); }
  function barSec(bpm, sig) { return beatSec(bpm) * sig; }
  // 1-based bar and beat, and the fraction into the beat.
  function barBeat(sec, bpm, sig) {
    var b = Math.max(0, sec) / beatSec(bpm) + 1e-9, whole = Math.floor(b);
    return { bar: Math.floor(whole / sig) + 1, beat: (whole % sig) + 1, frac: b - whole };
  }
  // Snap to the nearest grid line; grid is "bar", "beat" or "off".
  // D6: also "8" and "16" (an eighth and a sixteenth note; the beat is a quarter).
  var GRIDS = ["bar", "beat", "8", "16"];
  function gridStep(bpm, sig, grid) {
    if (grid === "bar") return barSec(bpm, sig);
    if (grid === "beat") return beatSec(bpm);
    if (grid === "8") return beatSec(bpm) / 2;
    if (grid === "16") return beatSec(bpm) / 4;
    return 0;
  }
  function snap(sec, bpm, sig, grid) {
    var step = gridStep(bpm, sig, grid);
    if (!step) return Math.max(0, sec);
    return Math.max(0, Math.round(sec / step) * step);
  }
  // STUDIO-DAW D10: the tempo map as segments { t, bpm, sig, beat, b0 }:
  // beat = beats from the start at t, b0 = bars from the start at t (a
  // change of time signature starts a new bar). One segment without tm, and
  // then every function below gives what the plain bpm/sig ones give.
  function tempoMap(proj) {
    var bpm = proj && isNum(proj.bpm) ? proj.bpm : 120, sig = proj && SIGS.indexOf(proj.sig) >= 0 ? proj.sig : 4;
    var out = [{ t: 0, bpm: bpm, sig: sig, beat: 0, b0: 0 }];
    ((proj && Array.isArray(proj.tm)) ? proj.tm : []).forEach(function (q) {
      var p = out[out.length - 1];
      if (!q || !isNum(q.t) || !isNum(q.bpm) || q.t <= p.t) return;
      var beats = (q.t - p.t) / beatSec(p.bpm), s2 = SIGS.indexOf(q.sig) >= 0 ? q.sig : p.sig, b0 = p.b0 + beats / p.sig;
      if (s2 !== p.sig) b0 = Math.ceil(b0 - 1e-6);
      out.push({ t: q.t, bpm: clamp(q.bpm, MIN_BPM, MAX_BPM), sig: s2, beat: p.beat + beats, b0: b0 });
    });
    return out;
  }
  function segIndex(map, sec) {
    var lo = 0, hi = map.length - 1;
    while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (map[mid].t <= sec + 1e-9) lo = mid; else hi = mid - 1; }
    return lo;
  }
  function segAt(map, sec) { return map[segIndex(map, sec)]; }
  function beatAtSec(map, sec) { var g = segAt(map, sec); return g.beat + (Math.max(0, sec) - g.t) / beatSec(g.bpm); }
  function secAtBeat(map, k) {
    var g = map[0];
    for (var i = 1; i < map.length && map[i].beat <= k + 1e-9; i++) g = map[i];
    return g.t + (k - g.beat) * beatSec(g.bpm);
  }
  function barFrac(g, sec) { return g.b0 + (sec - g.t) / beatSec(g.bpm) / g.sig; }
  // 1-based bar and beat at a time, as barBeat does with one tempo
  function barBeatAt(map, sec) {
    sec = Math.max(0, sec);
    var g = segAt(map, sec), bf = barFrac(g, sec) + 1e-9, bar = Math.floor(bf), inb = (bf - bar) * g.sig, whole = Math.floor(inb);
    return { bar: bar + 1, beat: whole + 1, frac: inb - whole };
  }
  // Whether beat k (counted from the start) is the first of a bar.
  function beatIsBar(map, k) {
    var g = segAt(map, secAtBeat(map, k)), bf = g.b0 + (k - g.beat) / g.sig;
    return Math.abs(bf - Math.round(bf)) < 1e-6;
  }
  // The grid line nearest to sec under the map; segment starts are lines too.
  function snapAt(map, sec, grid) {
    sec = Math.max(0, sec);
    var step = { bar: 0, beat: 1, "8": 0.5, "16": 0.25 }[grid];
    if (step === undefined) return sec;
    var i = segIndex(map, sec), g = map[i], next = map[i + 1], bs = beatSec(g.bpm), cand = [g.t];
    if (grid === "bar") cand.push(g.t + (Math.round(barFrac(g, sec)) - g.b0) * g.sig * bs);
    else { var b = g.beat + (sec - g.t) / bs; cand.push(g.t + (Math.round(b / step) * step - g.beat) * bs); }
    if (next) cand.push(next.t);
    var best = g.t;
    cand.forEach(function (c) { if (c >= g.t - 1e-9 && (!next || c <= next.t + 1e-9) && Math.abs(c - sec) < Math.abs(best - sec)) best = c; });
    return Math.max(0, best);
  }
  // Bar lines from a to b: [{ t, n }] (n 1-based), at most `max`.
  function barLines(map, a, b, every, max) {
    var out = [];
    every = every || 1; max = max || 20000;
    for (var i = 0; i < map.length && out.length < max; i++) {
      var g = map[i], end = i + 1 < map.length ? map[i + 1].t : Infinity, bar = g.sig * beatSec(g.bpm);
      for (var n = Math.ceil(g.b0 - 1e-6); out.length < max; n++) {
        var tt = g.t + (n - g.b0) * bar;
        if (tt >= end - 1e-9 || tt > b + 1e-9) break;
        if (tt >= a - 1e-9 && n % every === 0) out.push({ t: tt, n: n + 1 });
      }
    }
    return out;
  }
  // Seconds per grid step at a time (the nudge step of the arrow keys).
  function gridStepAt(map, sec, grid) { var g = segAt(map, sec); return gridStep(g.bpm, g.sig, grid); }

  // "m:ss.mmm"
  // m:ss.mmm, and h:mm:ss.mmm from an hour on
  function fmtTime(sec) {
    sec = Math.max(0, sec || 0);
    var ms = Math.floor(sec * 1000 + 1e-6), m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60;
    var mm = m >= 60 ? Math.floor(m / 60) + ":" + (m % 60 < 10 ? "0" : "") + (m % 60) : String(m);
    return mm + ":" + (s < 10 ? "0" : "") + s + "." + ("00" + (ms % 1000)).slice(-3);
  }

  // ---------- Mixing ----------
  function dbToGain(db) { return db <= VOL_MIN ? 0 : Math.pow(10, db / 20); }
  function gainToDb(g) { return g <= 0 ? -Infinity : 20 * Math.log10(g); }
  // What a track sends to the master: muted tracks and, when any track
  // is soloed, the tracks that are not, are silent.
  function trackGain(track, anySolo) {
    if (track.mute || (anySolo && !track.solo)) return 0;
    return dbToGain(track.vol);
  }
  function anySolo(tracks) { return tracks.some(function (t) { return t.solo && !t.mute; }); }

  // ---------- Clips ----------
  function clipEnd(c) { return c.at + c.len; }
  function projectEnd(clips) {
    var e = 0;
    clips.forEach(function (c) { e = Math.max(e, clipEnd(c)); });
    return e;
  }
  // Move: the start stays at 0 or later.
  function moveClip(c, at) { return Object.assign({}, c, { at: round(clamp(at, 0, MAX_SEC), 6) }); }
  // Trim the left edge to `at` (same audio stays where it was in time).
  function trimStart(c, at, srcDur) {
    var end = clipEnd(c), r = isMidi(c) ? 1 : clipRate(c), loop = c.lp === 1 && srcDur > 0;
    var minAt = loop ? 0 : Math.max(0, c.at - c.off / r);         // cannot reach before the file's start
    at = clamp(at, minAt, end - MIN_LEN);
    var d = at - c.at, n = Object.assign({}, c);
    n.at = round(at, 6); n.len = round(end - at, 6);
    n.off = loop ? round((((c.off + d * r) % srcDur) + srcDur) % srcDur, 6) : round(Math.max(0, c.off + d * r), 6);
    if (!loop && srcDur > 0 && n.off + n.len * r > srcDur) n.len = round(Math.max(MIN_LEN, (srcDur - n.off) / r), 6);
    return fitFades(n);
  }
  // Trim the right edge to `end`.
  function trimEnd(c, end, srcDur) {
    var r = isMidi(c) ? 1 : clipRate(c);
    var maxEnd = srcDur > 0 && c.lp !== 1 ? c.at + (srcDur - c.off) / r : c.at + MAX_SEC;
    end = clamp(end, c.at + MIN_LEN, maxEnd);
    var n = Object.assign({}, c);
    n.len = round(end - c.at, 6);
    return fitFades(n);
  }
  function fitFades(c) {
    if (c.fi + c.fo > c.len) {
      var k = c.len / (c.fi + c.fo);
      c.fi = round(c.fi * k, 4); c.fo = round(c.fo * k, 4);
    }
    return c;
  }
  // Split at `at` (project time): two clips, or null when `at` is not
  // inside the clip with room on both sides. The right one gets `newId`.
  function splitClip(c, at, newId) {
    if (!(at > c.at + MIN_LEN && at < clipEnd(c) - MIN_LEN)) return null;
    var d = at - c.at;
    var left = Object.assign({}, c, { len: round(d, 6), fo: 0 });
    var right = Object.assign({}, c, { id: newId, at: round(at, 6), off: round(c.off + d * (isMidi(c) ? 1 : clipRate(c)), 6), len: round(c.len - d, 6), fi: 0 });
    left.fi = Math.min(left.fi, left.len);
    right.fo = Math.min(right.fo, right.len);
    if (isMidi(c)) {                                             // each half keeps the notes that start in it
      var cut = c.off + d;
      left.n = c.n.filter(function (q) { return q[1] < cut; });
      right.n = c.n.filter(function (q) { return q[1] >= cut; });
      if (c.cc) {                                                // the right half starts with each controller's value
        left.cc = c.cc.filter(function (q) { return q[0] < cut; });
        var chase = {}, rc = [];
        c.cc.forEach(function (q) { if (q[0] < cut) chase[q[1]] = q; else rc.push(q); });
        Object.keys(chase).forEach(function (k) { if (!rc.some(function (q) { return q[1] === +k && Math.abs(q[0] - cut) < 1e-9; })) rc.push([round(cut, 4), +k, chase[k][2]]); });
        right.cc = rc.sort(cmpCc);
        if (!left.cc.length) delete left.cc;
        if (!right.cc.length) delete right.cc;
      }
    }
    return [left, right];
  }
  // ---------- Takes and comping (STUDIO-DAW E1) ----------
  // A clip with ln (1..MAX_TAKES) lies in a take lane under its track and
  // does not play; the clips without ln are the track's comp, which plays.
  // Comping copies a stretch of a take into the comp: the comp's clips are
  // cut there and the take's piece goes in, crossfaded over COMP_XF on
  // each side where both have sound.
  var MAX_TAKES = 16, COMP_XF = 0.005, MIN_ROUND = 1;
  function isTake(c) { return !!c && c.ln >= 1; }
  function laneNums(list) {
    var seen = {}, out = [];
    list.forEach(function (c) { if (isTake(c) && !seen[c.ln]) { seen[c.ln] = 1; out.push(c.ln); } });
    return out.sort(function (a, b) { return a - b; });
  }
  // The comp's clips after a..b is cut out: { put: [copies], del: [ids] }.
  function cutRange(main, a, b, newId) {
    var put = [], del = [];
    main.forEach(function (c) {
      var e = clipEnd(c);
      if (c.at >= b - 1e-9 || e <= a + 1e-9) return;
      var keepL = c.at < a - MIN_LEN, keepR = e > b + MIN_LEN;
      if (!keepL && !keepR) { del.push(c.id); return; }
      if (keepL && keepR) {
        put.push(trimEnd(c, a, 0));
        var r = trimStart(c, b, 0); r.id = newId(); delete r.grp;
        put.push(r);
        return;
      }
      put.push(keepL ? trimEnd(c, a, 0) : trimStart(c, b, 0));
    });
    return { put: put, del: del };
  }
  // Comp a..b of the take clip `tk` into `main` (the track's comp clips).
  // null when the take has nothing there.
  function compTake(main, tk, a, b, newId) {
    a = Math.max(a, tk.at); b = Math.min(b, clipEnd(tk));
    if (!(b - a >= MIN_LEN)) return null;
    var x = b - a > 4 * COMP_XF && !isMidi(tk) ? COMP_XF : 0;   // R3: MIDI pieces meet without an overlap
    var pa = Math.max(tk.at, a - x), pb = Math.min(clipEnd(tk), b + x);
    var cut = cutRange(main.filter(function (c) { return !isTake(c); }), a + x, b - x, newId);
    var piece = Object.assign({}, tk);
    if (pa > tk.at + 1e-9) piece = trimStart(piece, pa, 0);
    if (pb < clipEnd(tk) - 1e-9) piece = trimEnd(piece, pb, 0);
    piece.id = newId(); delete piece.ln; delete piece.grp;
    if (pa > tk.at + 1e-9) piece.fi = 0;
    if (pb < clipEnd(tk) - 1e-9) piece.fo = 0;
    var ps = piece.at, pe = clipEnd(piece);
    cut.put = cut.put.map(function (c) {
      var n = Object.assign({}, c);
      if (c.at < ps && clipEnd(c) > ps) { var ov = round(clipEnd(c) - ps, 4); n.fo = ov; piece.fi = Math.max(piece.fi, ov); }
      if (c.at > ps && c.at < pe) { var ov2 = round(pe - c.at, 4); n.fi = ov2; piece.fo = Math.max(piece.fo, ov2); }
      return fitFades(n);
    });
    cut.put.push(fitFades(piece));
    return cut;
  }
  // A take recorded while the loop played, cut into one clip per round:
  // the first from where it started to the loop's end, then a..b each
  // time round (a last part shorter than MIN_ROUND seconds is dropped
  // unless it is all there is). Copies without ids.
  function loopRounds(c, a, b) {
    var L = b - a, e = clipEnd(c);
    if (!(L >= MIN_LEN) || c.at >= b - MIN_LEN || e <= b + MIN_ROUND) return [c];
    if (isMidi(c)) return midiRounds(c, a, b);
    var out = [Object.assign({}, c, { len: round(b - c.at, 6), fo: 0 })], o = b - c.at;
    while (o < c.len - MIN_LEN) {
      var len = Math.min(L, c.len - o);
      if (len < MIN_ROUND && out.length) break;
      out.push(Object.assign({}, c, { at: round(a, 6), off: round(c.off + o * clipRate(c), 6), len: round(len, 6), fi: 0, fo: 0 }));
      o += L;
    }
    return out;
  }
  // ---------- STUDIO-DAW R4: stretch markers ----------
  // clip.sm: [[p, q], ...]: the second p of the sound file (as it plays: the
  // reversed file for a reversed clip) is heard at q, in the clip's own
  // "warped file" time, the time its off, len and r count in. Between two
  // markers the sound is stretched evenly (pitch kept); before the first
  // and after the last it runs as recorded. Increasing in p and in q.
  var MAX_SM = 64, SM_GAP = 0.01;
  function normSm(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    list.forEach(function (m) {
      if (!Array.isArray(m) || !isNum(m[0]) || !isNum(m[1])) return;
      out.push([round(clamp(m[0], 0, MAX_SEC), 6), round(clamp(m[1], 0, MAX_SEC), 6)]);
    });
    out.sort(function (a, b) { return a[1] - b[1] || a[0] - b[0]; });
    var keep = [];
    out.forEach(function (m) {
      var l = keep[keep.length - 1];
      if (l && (m[0] - l[0] < SM_GAP || m[1] - l[1] < SM_GAP)) return;
      if (keep.length < MAX_SM) keep.push(m);
    });
    return keep;
  }
  // warped time q → file time p
  function warpMap(sm, q) {
    if (!sm || !sm.length) return q;
    if (q <= sm[0][1]) return q - sm[0][1] + sm[0][0];
    for (var i = 1; i < sm.length; i++) {
      if (q <= sm[i][1]) { var a = sm[i - 1], b = sm[i]; return a[0] + (q - a[1]) * (b[0] - a[0]) / (b[1] - a[1]); }
    }
    var l = sm[sm.length - 1];
    return q - l[1] + l[0];
  }
  // file time p → warped time q
  function warpInv(sm, p) {
    if (!sm || !sm.length) return p;
    if (p <= sm[0][0]) return p - sm[0][0] + sm[0][1];
    for (var i = 1; i < sm.length; i++) {
      if (p <= sm[i][0]) { var a = sm[i - 1], b = sm[i]; return a[1] + (p - a[0]) * (b[1] - a[1]) / (b[0] - a[0]); }
    }
    var l = sm[sm.length - 1];
    return p - l[0] + l[1];
  }
  // The warped file's length for a file of `dur` seconds
  function warpDur(c, dur) {
    var sm = c && c.sm;
    if (!sm || !sm.length) return dur;
    return Math.max(MIN_LEN, round(warpInv(sm, dur), 6));
  }
  // The pieces the stretcher plays: from warped second q it reads the file
  // from p at `rate` (file seconds per warped second). Warped time 0 is the
  // clip's time 0 for off: a first marker moved later leaves silence before
  // the file, one moved earlier leaves the file's first part out.
  function warpSegs(sm, dur) {
    if (!sm || !sm.length) return [{ q: 0, p: 0, rate: 1 }];
    var qs = Math.max(0, warpInv(sm, 0)), out = [{ q: round(qs, 6), p: round(warpMap(sm, qs), 6), rate: 1 }];
    for (var i = 0; i < sm.length; i++) {
      var m = sm[i], n = sm[i + 1];
      if (m[0] >= dur) break;
      var rate = n ? (n[0] - m[0]) / (n[1] - m[1]) : 1;
      if (m[1] <= qs + 1e-9) { out[0].rate = round(rate, 6); if (m[1] >= qs - 1e-9) out[0].p = m[0]; else out[0].p = round(warpMap(sm, qs), 6); continue; }
      var l = out[out.length - 1];
      if (Math.abs(l.rate - rate) < 1e-6 && Math.abs(l.p + (m[1] - l.q) * l.rate - m[0]) < 1e-6) continue;   // no seam where nothing bends
      out.push({ q: m[1], p: m[0], rate: round(rate, 6) });
    }
    return out;
  }
  // A marker where the cursor is, in a clip: x seconds into the clip
  function addSm(c, x) {
    var q = c.off + x * clipRate(c), sm = (c.sm || []).slice();
    sm.push([warpMap(c.sm, q), q]);
    return normSm(sm);
  }
  // Marker i to warped time q, kept between its neighbours
  function moveSm(sm, i, q) {
    var out = sm.map(function (m) { return m.slice(); });
    if (!out[i]) return out;
    var lo = i > 0 ? out[i - 1][1] + SM_GAP : 0, hi = i + 1 < out.length ? out[i + 1][1] - SM_GAP : MAX_SEC;
    out[i][1] = round(clamp(q, lo, hi), 6);
    return out;
  }
  // Audio quantize without cuts (REAPER's stretch markers): each hit (a
  // project time) gets a marker pulled `strength` % to snap(t); markers at
  // the clip's start and end keep the rest where it is.
  function smQuantize(c, hits, snap, strength) {
    var r = clipRate(c), k = clamp(strength, 0, 100) / 100, sm = (c.sm || []).slice();
    var qa = c.off, qb = c.off + c.len * r;
    sm.push([warpMap(c.sm, qa), qa], [warpMap(c.sm, qb), qb]);
    hits.forEach(function (t) {
      var x = t - c.at;
      if (x <= SM_GAP || x >= c.len - SM_GAP) return;
      var q = c.off + x * r, to = t + (snap(t) - t) * k;
      sm.push([warpMap(c.sm, q), c.off + (to - c.at) * r]);
    });
    var n = normSm(sm), ok = [];
    n.forEach(function (m) { var l = ok[ok.length - 1]; if (!l || m[0] > l[0] + SM_GAP) ok.push(m); });   // p must grow too
    return ok;
  }
  // ---------- STUDIO-DAW R5: take envelopes ----------
  // clip.ev (volume, dB) and clip.ep (pitch, semitones) are points [q, v]
  // on the clip's warped source time q (as stretch markers), so a point
  // stays on its sound when the clip is trimmed or slipped.
  var MAX_ENV = 256, ENV_V = [-60, 12], ENV_P = [-24, 24];
  function normEnv(list, lo, hi) {
    var out = [];
    if (!Array.isArray(list)) return out;
    list.forEach(function (m) {
      if (!Array.isArray(m) || !isNum(m[0]) || !isNum(m[1])) return;
      out.push([round(clamp(m[0], 0, MAX_SEC), 6), round(clamp(m[1], lo, hi), 3)]);
    });
    out.sort(function (a, b) { return a[0] - b[0]; });
    var keep = [];
    out.forEach(function (m) {
      var l = keep[keep.length - 1];
      if (l && m[0] - l[0] < 0.001) { keep[keep.length - 1] = m; return; }   // the same moment: the later one
      if (keep.length < MAX_ENV) keep.push(m);
    });
    return keep;
  }
  // the envelope's value at q (0 with no points; flat before the first and after the last)
  function envAt(env, q) {
    if (!env || !env.length) return 0;
    if (q <= env[0][0]) return env[0][1];
    for (var i = 1; i < env.length; i++) {
      if (q <= env[i][0]) { var a = env[i - 1], b = env[i]; return a[1] + (q - a[0]) * (b[1] - a[1]) / (b[0] - a[0]); }
    }
    return env[env.length - 1][1];
  }
  // x seconds into a clip → its warped source time q
  function clipQ(c, x) { return c.off + x * clipRate(c); }
  // the gain of a clip at n points from x0 to x1 (clip seconds): its gain,
  // its fades and its volume envelope
  function gainCurve(c, x0, x1, n) {
    var out = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var x = x0 + (x1 - x0) * i / Math.max(1, n - 1);
      out[i] = dbToGain((c.gain || 0) + envAt(c.ev, clipQ(c, x))) * fadeGainAt(c, x);
    }
    return out;
  }
  // where a value sits on a clip, 0 (top) to 1 (bottom): volume +12 dB at the
  // top, 0 dB near 40 %, -60 dB at the bottom; pitch +12 to -12 semitones
  function envY(k, v) { return k === "p" ? clamp((12 - v) / 24, 0, 1) : clamp(Math.sqrt(Math.max(0, 12 - v) / 72), 0, 1); }
  function envV(k, y) {
    y = clamp(y, 0, 1);
    return k === "p" ? round(Math.round((12 - 24 * y) * 20) / 20, 2) : round(Math.round((12 - 72 * y * y) * 10) / 10, 1);
  }
  // The pieces a clip's stretched copy is made of (warpSegs), each with its
  // own pitch st: where the pitch envelope slopes, pieces of `step` seconds.
  function pitchSegs(segs, ep, wdur, st, step) {
    st = st || 0; step = step || 0.05;
    var out = [];
    segs.forEach(function (g, k) {
      var q1 = k + 1 < segs.length ? segs[k + 1].q : wdur, cuts = [g.q];
      if (ep && ep.length > 1) {
        for (var i = 0; i + 1 < ep.length; i++) {
          var a = ep[i], b = ep[i + 1];
          if (b[0] <= g.q || a[0] >= q1) continue;
          var u0 = Math.max(a[0], g.q), u1 = Math.min(b[0], q1);
          if (u0 > g.q) cuts.push(u0);
          if (a[1] !== b[1]) for (var u = u0 + step; u < u1 - 1e-6; u += step) cuts.push(u);
          if (u1 < q1) cuts.push(u1);
        }
      }
      cuts = cuts.sort(function (x, y) { return x - y; }).filter(function (u, j, all) { return j === 0 || u - all[j - 1] > 1e-6; });
      cuts.forEach(function (u, j) {
        var e = j + 1 < cuts.length ? cuts[j + 1] : q1, v = round(st + envAt(ep, (u + e) / 2), 3), l = out[out.length - 1];
        if (l && l.st === v && Math.abs(l.rate - g.rate) < 1e-6 && Math.abs(l.p + (u - l.q) * l.rate - (g.p + (u - g.q) * g.rate)) < 1e-6) return;
        out.push({ q: round(u, 6), p: round(g.p + (u - g.q) * g.rate, 6), rate: g.rate, st: v });
      });
    });
    return out;
  }
  // ---------- STUDIO-DAW R8: spectral edits ----------
  // clip.sp: [{ a, b (seconds of the source file), lo, hi (Hz), g (dB, -60..12, not 0) }]
  var MAX_SP = 32, SP_LO = 20, SP_HI = 24000;
  function normSp(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    list.forEach(function (e) {
      if (!e || typeof e !== "object" || !isNum(e.a) || !isNum(e.b) || !isNum(e.lo) || !isNum(e.hi) || !isNum(e.g)) return;
      var a = round(clamp(Math.min(e.a, e.b), 0, MAX_SEC), 4), b = round(clamp(Math.max(e.a, e.b), 0, MAX_SEC), 4);
      var lo = Math.round(clamp(Math.min(e.lo, e.hi), SP_LO, SP_HI)), hi = Math.round(clamp(Math.max(e.lo, e.hi), SP_LO, SP_HI)), g = round(clamp(e.g, -60, 12), 1);
      if (b - a < 0.005 || hi <= lo || !g || out.length >= MAX_SP) return;
      out.push({ a: a, b: b, lo: lo, hi: hi, g: g });
    });
    return out;
  }
  // ---------- STUDIO-DAW R6: the render queue ----------
  // Jobs kept on this device (localStorage, never synced): { id, p project,
  // n its name then, k mix|stems, w all|loop|region, rn region name, a, b,
  // fmt wav|flac|mp3|opus, bits, rate, kbps, okbps, t [track ids] (stems),
  // dry (stems without effects), err (the last run failed) }
  var MAX_RQ = 100;
  function normQueue(list) {
    var out = [], seen = {};
    if (!Array.isArray(list)) return out;
    list.forEach(function (j) {
      if (!j || typeof j !== "object" || typeof j.id !== "string" || !/^q[a-z0-9]{4,16}$/.test(j.id) || seen[j.id]) return;
      if (!okId(j.p, "p") || !isNum(j.a) || !isNum(j.b) || j.b - j.a < MIN_LEN || j.a < 0) return;
      var k = j.k === "stems" ? "stems" : "mix";
      var o = { id: j.id, p: j.p, n: typeof j.n === "string" ? j.n.slice(0, 120) : "", k: k,
                w: ["all", "loop", "region"].indexOf(j.w) >= 0 ? j.w : "all", a: round(j.a, 6), b: round(Math.min(j.b, MAX_SEC), 6),
                fmt: k === "stems" ? "wav" : (["wav", "flac", "mp3", "opus"].indexOf(j.fmt) >= 0 ? j.fmt : "wav"),
                bits: j.bits === 24 ? 24 : 16, rate: j.rate === 44100 ? 44100 : 48000,
                kbps: [64, 96, 112, 128, 192, 320].indexOf(j.kbps) >= 0 ? j.kbps : 192,
                okbps: [96, 128, 160, 256].indexOf(j.okbps) >= 0 ? j.okbps : 128 };
      if (o.w === "region" && typeof j.rn === "string") o.rn = j.rn.slice(0, 80);
      if (k === "stems") {
        o.t = Array.isArray(j.t) ? j.t.filter(function (x) { return okId(x, "t"); }).slice(0, MAX_TRACKS) : [];
        if (!o.t.length) return;
        if (j.dry === true) o.dry = true;
      }
      if (j.err === true) o.err = true;
      seen[j.id] = 1;
      if (out.length < MAX_RQ) out.push(o);
    });
    return out;
  }
  // the order the queue runs in: song by song (fewer switches), each song's jobs as queued
  function queueOrder(list) {
    var first = {};
    list.forEach(function (j, i) { if (first[j.p] === undefined) first[j.p] = i; });
    return list.map(function (j, i) { return { j: j, i: i }; })
      .sort(function (x, y) { return first[x.j.p] - first[y.j.p] || x.i - y.i; }).map(function (x) { return x.j; });
  }
  // ---------- STUDIO-DAW R7: screensets (views) and track colours ----------
  // Five views kept on this device: { n name, z zoom px/s, x first second
  // shown, y scroll px, k keyboard, m mixer, f effects browser, l loops,
  // e take envelope "" | v | p }; an empty slot is null.
  var VIEWS = 5;
  function normViews(list) {
    var out = [];
    for (var i = 0; i < VIEWS; i++) {
      var v = Array.isArray(list) ? list[i] : null;
      if (!v || typeof v !== "object" || !isNum(v.z)) { out.push(null); continue; }
      out.push({ n: clipLine(v.n, 40), z: clamp(v.z, 1, 4000), x: round(clamp(isNum(v.x) ? v.x : 0, 0, MAX_SEC), 3), y: Math.round(clamp(isNum(v.y) ? v.y : 0, 0, 1e6)),
                 k: v.k === true, m: v.m === true, f: v.f === true, l: v.l === true, e: v.e === "v" || v.e === "p" ? v.e : "" });
    }
    return out;
  }
  // #rrggbb → [h 0..360, s, l 0..1] and back, for a folder's shades
  function hexHsl(h) {
    var r = parseInt(h.slice(1, 3), 16) / 255, g = parseInt(h.slice(3, 5), 16) / 255, b = parseInt(h.slice(5, 7), 16) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn, hh = 0, ss = 0;
    if (d) {
      ss = d / (1 - Math.abs(2 * l - 1));
      hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      hh = (hh * 60 + 360) % 360;
    }
    return [hh, ss, l];
  }
  function hslHex(hh, ss, l) {
    var c = (1 - Math.abs(2 * l - 1)) * ss, x = c * (1 - Math.abs((hh / 60) % 2 - 1)), m = l - c / 2, rgb;
    rgb = hh < 60 ? [c, x, 0] : hh < 120 ? [x, c, 0] : hh < 180 ? [0, c, x] : hh < 240 ? [0, x, c] : hh < 300 ? [x, 0, c] : [c, 0, x];
    return "#" + rgb.map(function (v) { return ("0" + Math.round(clamp(v + m, 0, 1) * 255).toString(16)).slice(-2); }).join("");
  }
  // n shades of a colour, from a little lighter to a little darker (a folder's tracks)
  function shades(hex, n) {
    var hsl = hexHsl(hex), out = [];
    for (var i = 0; i < n; i++) out.push(hslHex(hsl[0], hsl[1], clamp(hsl[2] + (n > 1 ? 0.12 - 0.24 * i / (n - 1) : 0), 0.15, 0.85)));
    return out;
  }
  // R3: a MIDI take's rounds carry their own notes (each from 0)
  function midiRounds(c, a, b) {
    var L = b - a, first = round(b - c.at, 6), out = [], w = notesWindow(c.n, c.cc, 0, first, 0);
    out.push(Object.assign({}, c, { len: first, n: w.n, cc: w.cc }));
    for (var o = first; o < c.len - MIN_LEN; o += L) {
      var len = Math.min(L, c.len - o);
      if (len < MIN_ROUND) break;
      var w2 = notesWindow(c.n, c.cc, o, o + len, 0);
      out.push(Object.assign({}, c, { at: round(a, 6), off: 0, len: round(len, 6), n: w2.n, cc: w2.cc }));
    }
    return out;
  }
  // ---------- STUDIO-DAW R3: count-in, punch, MIDI loop recording ----------
  // The notes (and controller moves) of a MIDI take from x0 to x1 (seconds
  // from the take's start), moved to start at 0: a note that starts before
  // x0 is left out (one played up to `tol` early starts at x0: a player
  // who comes in a hair before the beat), one that goes past x1 ends there.
  function notesWindow(notes, cc, x0, x1, tol) {
    var n = [], c = [];
    tol = tol || 0;
    (notes || []).forEach(function (q) {
      var st = q[1] < x0 && q[1] >= x0 - tol ? x0 : q[1];
      if (st < x0 - 1e-6 || st >= x1 - 1e-6) return;
      var s = round(st - x0, 4), e = Math.min(q[1] + q[2], x1) - x0;
      n.push([q[0], s, round(Math.max(MIN_NOTE, e - s), 4), q[3]]);
    });
    (cc || []).forEach(function (q) { if (q[0] >= x0 - 1e-6 && q[0] < x1 - 1e-6) c.push([round(q[0] - x0, 4), q[1], q[2]]); });
    return { n: n, cc: c };
  }
  // The count-in: `bars` bars of clicks (at the tempo where the take starts)
  // before the song plays. [{ dt seconds before the start, accent }]
  function countIn(map, at, bars) {
    var g = segAt(map, Math.max(0, at)), bs = beatSec(g.bpm), n = Math.max(0, Math.min(4, bars | 0)) * g.sig, out = [];
    for (var k = 0; k < n; k++) out.push({ dt: round((n - k) * bs, 6), accent: k % g.sig === 0 });
    return out;
  }
  // Punch: what of a take is kept. A time selection with the loop off,
  // when punch is on: [a, b]; else from where the take starts.
  function punchWindow(loop, punch, from) {
    if (punch && loop && !loop.on && loop.b - loop.a >= MIN_LEN) return { a: loop.a, b: loop.b };
    return { a: from, b: null };
  }
  // Which round goes into the comp: the last whole one.
  function compRound(rounds, a, b) {
    for (var i = rounds.length - 1; i >= 0; i--) if (Math.abs(rounds[i].len - (b - a)) < 1e-3 || rounds.length === 1) return i;
    return rounds.length - 1;
  }

  // ---------- Editing (STUDIO-DAW D6) ----------
  // Auto-crossfade: where a clip of `moved` overlaps another clip of the
  // same track, the earlier one fades out and the later one fades in over
  // the overlap. Returns the clips that changed (copies).
  function crossfades(list, moved) {
    var by = {}, out = {}, mv = {};
    (moved || []).forEach(function (id) { mv[id] = 1; });
    list.filter(function (c) { return !isMidi(c); }).forEach(function (c) { (by[c.t] = by[c.t] || []).push(c); });
    Object.keys(by).forEach(function (tid) {
      var l = by[tid].slice().sort(function (a, b) { return a.at - b.at || cmpStr(a.id, b.id); });
      for (var i = 0; i < l.length; i++) for (var j = i + 1; j < l.length; j++) {
        var a = out[l[i].id] || l[i], b = out[l[j].id] || l[j];
        if (b.at >= clipEnd(a) - 1e-6) continue;
        if (!mv[a.id] && !mv[b.id]) continue;
        if (b.at <= a.at + 1e-6 || clipEnd(b) <= clipEnd(a)) continue;   // one inside the other: no crossfade
        var ov = round(Math.min(clipEnd(a) - b.at, a.len, b.len), 4);
        if (!(ov > 0)) continue;
        if (a.fo !== ov) { a = fitFades(Object.assign({}, a, { fo: ov })); out[a.id] = a; }
        if (b.fi !== ov) { b = fitFades(Object.assign({}, b, { fi: ov })); out[b.id] = b; }
      }
    });
    return Object.keys(out).map(function (k) { return out[k]; });
  }
  // ---------- Arranger (STUDIO-DAW E4) ----------
  // A section is a region (proj.rg). Moving, copying, duplicating or
  // deleting a section works on the whole song at once: every track's
  // clips (take lanes too), automation, tempo changes, regions, markers
  // and the loop. Times are seconds; what lies after the place where a
  // section goes in moves later by its length, what lies after a section
  // that goes moves earlier (the gap closes).
  // song: { clips, lanes: { <track id>: [lane] }, tm (proj.tm or null),
  //         rg, mk (podcast markers), loop }
  function mapCut(t, a, b) { return t <= a ? t : t >= b ? round(t - (b - a), 6) : a; }
  function mapGap(t, at, len) { return t < at - 1e-9 ? t : round(t + len, 6); }
  function stepAt(list, t) { var v = list[0]; list.forEach(function (q) { if (q.t <= t + 1e-9) v = q; }); return v; }
  // tempo changes without a repeat of the one before them (the first, at 0, stays)
  function tidyTempos(list) {
    var out = [];
    list.slice().sort(function (x, y) { return x.t - y.t; }).forEach(function (q) {
      var p = out[out.length - 1];
      if (p && Math.abs(p.t - q.t) < 1e-6) { out[out.length - 1] = q; return; }
      if (p && p.bpm === q.bpm && (p.sig || 0) === (q.sig || 0)) return;
      out.push(q);
    });
    return out;
  }
  function tmStart(tm) { return tm && tm.length ? tm : null; }
  // the whole song with a..b taken out
  function cutSong(song, a, b, newId) {
    var len = b - a, cut = cutRange(song.clips, a, b, newId), byId = {}, gone = {};
    cut.put.forEach(function (c) { byId[c.id] = c; });
    cut.del.forEach(function (id) { gone[id] = true; });
    var clips = [];
    song.clips.forEach(function (c) { if (!gone[c.id] && !byId[c.id]) clips.push(c); });
    Object.keys(byId).forEach(function (k) { clips.push(byId[k]); });
    clips = clips.map(function (c) { return c.at >= b - 1e-6 ? Object.assign({}, c, { at: round(Math.max(a, c.at - len), 6) }) : c; });
    var lanes = {};
    Object.keys(song.lanes).forEach(function (tid) {
      lanes[tid] = song.lanes[tid].map(function (l) {
        var p = l.p, va = autoValueAt(p, a), vb = autoValueAt(p, b), atB = p.filter(function (q) { return Math.abs(q[0] - b) < 1e-9; });
        var out = p.filter(function (q) { return q[0] < a - 1e-9; }).concat([[a, va]]);
        if (!atB.length) out.push([a, vb]);
        p.filter(function (q) { return q[0] >= b - 1e-9; }).forEach(function (q) { var n = q.slice(); n[0] = round(Math.max(a, q[0] - len), 4); out.push(n); });
        return Object.assign({}, l, { p: out });
      });
    });
    var tm = null, T = tmStart(song.tm);
    if (T) {
      var sb = stepAt(T, b), t2 = T.filter(function (q) { return q.t < a - 1e-9 || q.t === 0; });
      if (a > 0) t2.push(Object.assign({}, sb, { t: a }));
      else t2 = [Object.assign({}, sb, { t: 0 })];
      T.forEach(function (q) { if (q.t > b + 1e-9) t2.push(Object.assign({}, q, { t: round(q.t - len, 6) })); });
      tm = tidyTempos(t2);
    }
    var rg = [];
    song.rg.forEach(function (q) { var x = mapCut(q.a, a, b), y = mapCut(q.b, a, b); if (y - x >= MIN_LEN) rg.push(Object.assign({}, q, { a: x, b: y })); });
    var mk = song.mk.filter(function (m) { return !(m.t > a + 1e-9 && m.t < b - 1e-9); }).map(function (m) { return Object.assign({}, m, { t: mapCut(m.t, a, b) }); });
    var lp = song.loop, la = mapCut(lp.a, a, b), lb = mapCut(lp.b, a, b);
    return { clips: clips, lanes: lanes, tm: tm, rg: rg, mk: mk, loop: { on: lp.on && lb - la >= MIN_LEN, a: la, b: lb } };
  }
  // what a..b holds, ready to go in at `to`: clips (new ids, cut to the
  // range), each lane's points (with its values at both ends), tempo changes
  // (the one in force at a first), regions that lie inside
  function songPiece(song, a, b, to, newId) {
    var d = to - a, clips = [];
    song.clips.forEach(function (c) {
      var e = clipEnd(c);
      if (c.at >= b - MIN_LEN || e <= a + MIN_LEN) return;
      var n = Object.assign({}, c);
      if (n.at < a) n = trimStart(n, a, 0);
      if (clipEnd(n) > b) n = trimEnd(n, b, 0);
      if (c.at < a - 1e-9) n.fi = 0;
      if (e > b + 1e-9) n.fo = 0;
      n.id = newId(); delete n.grp;
      n.at = round(n.at + d, 6);
      clips.push(n);
    });
    var lanes = {};
    Object.keys(song.lanes).forEach(function (tid) {
      lanes[tid] = {};
      song.lanes[tid].forEach(function (l) {
        var p = l.p, out = [], atA = p.filter(function (q) { return Math.abs(q[0] - a) < 1e-9; });
        if (!atA.length) out.push([a, autoValueAt(p, a)]);
        p.forEach(function (q) { if (q[0] >= a - 1e-9 && q[0] < b - 1e-9) out.push(q.slice()); });
        out.push([b, autoValueAt(p, b - 1e-6)]);
        lanes[tid][l.k] = out.map(function (q) { var n = q.slice(); n[0] = round(n[0] + d, 4); return n; });
      });
    });
    var T = tmStart(song.tm), tm = null;
    if (T) {
      tm = [Object.assign({}, stepAt(T, a), { t: round(to, 6) })];
      T.forEach(function (q) { if (q.t > a + 1e-9 && q.t < b - 1e-9) tm.push(Object.assign({}, q, { t: round(q.t + d, 6) })); });
    }
    var rg = song.rg.filter(function (q) { return q.a >= a - 1e-6 && q.b <= b + 1e-6; }).map(function (q) { return Object.assign({}, q, { a: round(q.a + d, 6), b: round(q.b + d, 6) }); });
    return { len: b - a, clips: clips, lanes: lanes, tm: tm, rg: rg };
  }
  // the song opened at `at` by the piece's length, the piece in the gap
  function insertPiece(song, at, pc, newId) {
    var len = pc.len, clips = [];
    song.clips.forEach(function (c) {
      var e = clipEnd(c);
      if (c.at < at - 1e-9 && e > at + 1e-9) {                     // across the place: split, the right part moves
        var two = splitClip(c, at, newId());
        if (two) { clips.push(two[0]); clips.push(Object.assign({}, two[1], { at: round(two[1].at + len, 6) })); return; }
        if (at - c.at < e - at) { clips.push(Object.assign({}, c, { at: round(c.at + len, 6) })); return; }
        clips.push(c); return;
      }
      clips.push(c.at >= at - 1e-9 ? Object.assign({}, c, { at: round(c.at + len, 6) }) : c);
    });
    clips = clips.concat(pc.clips);
    var lanes = {};
    Object.keys(song.lanes).forEach(function (tid) {
      lanes[tid] = song.lanes[tid].map(function (l) {
        var p = l.p, v = autoValueAt(p, at), mid = (pc.lanes[tid] || {})[l.k] || [[at, v], [at + len, v]];
        var out = p.filter(function (q) { return q[0] < at - 1e-9; }).concat([[at, v]], mid, [[round(at + len, 4), v]]);
        p.filter(function (q) { return q[0] >= at - 1e-9; }).forEach(function (q) { var n = q.slice(); n[0] = round(q[0] + len, 4); out.push(n); });
        return Object.assign({}, l, { p: out });
      });
    });
    var T = tmStart(song.tm), tm = T;
    if (T || pc.tm) {
      var base = T || [pc.tm[0]], s0 = stepAt(base, at);
      var t2 = base.filter(function (q) { return q.t < at - 1e-9; });
      t2 = t2.concat(pc.tm || [Object.assign({}, s0, { t: at })]);
      var after = base.filter(function (q) { return q.t >= at - 1e-9; }).map(function (q) { return Object.assign({}, q, { t: round(q.t + len, 6) }); });
      if (!after.length || Math.abs(after[0].t - (at + len)) > 1e-6) after.unshift(Object.assign({}, s0, { t: round(at + len, 6) }));
      tm = tidyTempos(t2.concat(after));
    }
    var rg = song.rg.map(function (q) {
      return Object.assign({}, q, { a: mapGap(q.a, at, len), b: q.b <= at + 1e-9 ? q.b : round(q.b + len, 6) });
    }).concat(pc.rg);
    var mk = song.mk.map(function (m) { return Object.assign({}, m, { t: mapGap(m.t, at, len) }); });
    var lp = song.loop;
    return { clips: clips, lanes: lanes, tm: tm, rg: rg, mk: mk, loop: { on: lp.on, a: mapGap(lp.a, at, len), b: lp.b <= at + 1e-9 ? lp.b : round(lp.b + len, 6) } };
  }
  // op: { k: "dup" | "del" | "move" | "copy", a, b, to } (to for move and
  // copy: a time not inside a..b). Returns the new song, or null.
  function arrange(song, op, newId) {
    var a = op.a, b = op.b;
    if (!(b - a >= MIN_LEN) || a < 0) return null;
    if (op.k === "del") return cutSong(song, a, b, newId);
    if (op.k === "dup") return insertPiece(song, b, songPiece(song, a, b, b, newId), newId);
    var to = op.to;
    if (!(to >= 0) || (to > a + 1e-6 && to < b - 1e-6)) return null;
    if (op.k === "copy") return insertPiece(song, to, songPiece(song, a, b, to, newId), newId);
    if (op.k === "move") {
      if (Math.abs(to - a) < 1e-6 || Math.abs(to - b) < 1e-6) return null;      // already there
      var at = to >= b ? round(to - (b - a), 6) : to;
      var pc = songPiece(song, a, b, at, newId);
      return insertPiece(cutSong(song, a, b, newId), at, pc, newId);
    }
    return null;
  }
  // where a section can go: the starts of the others and the song's end
  function sectionSlots(rg, end) {
    var out = [];
    rg.forEach(function (q, i) { out.push({ t: q.a, i: i }); });
    out.push({ t: Math.max(end, rg.reduce(function (m, q) { return Math.max(m, q.b); }, 0)), i: -1 });
    return out;
  }

  // ---------- Transients (STUDIO-DAW E5) ----------
  // A clip cut at its hits (project times), the hits moved onto the grid,
  // and hits as MIDI drum notes. transient.js finds the hits; a hit's
  // slice starts TR_PRE before its attack, so cuts never clip it.
  var TR_PRE = 0.001, DRUM_LEN = 0.1;
  function splitAtTimes(c, times, newId) {
    var out = [c];
    times.slice().sort(function (a, b) { return a - b; }).forEach(function (t) {
      var last = out[out.length - 1], two = splitClip(last, t, newId());
      if (two) { out[out.length - 1] = two[0]; out.push(two[1]); }
    });
    return out;
  }
  // slices: [{ c, hit }] of one clip in time order (hit: the slice starts
  // at a hit); snap(t) -> the grid line for t; strength 0..100. Hits move
  // toward the grid; each slice then runs to the next one's start plus
  // TR_PRE (its tail under the pre-roll, faded), lengthened as far as the
  // file allows (srcDur) or cut short. Returns the clips.
  function quantizeSlices(slices, snap, strength, srcDur) {
    var k = clamp(strength, 0, 100) / 100;
    var moved = slices.map(function (s) {
      if (!s.hit) return s.c;
      var on = s.c.at + TR_PRE, d = (snap(on) - on) * k;
      return Object.assign({}, s.c, { at: round(Math.max(0, s.c.at + d), 6) });
    });
    return moved.map(function (c, i) {
      var next = moved[i + 1], n = Object.assign({}, c);
      if (!next) return n;
      var want = Math.max(n.at + MIN_LEN, next.at + TR_PRE);
      n = trimEnd(n, want, srcDur || 0);
      if (clipEnd(n) > next.at) n.fo = round(Math.min(n.len, clipEnd(n) - next.at), 4);
      return fitFades(n);
    }).map(function (c, i, all) {
      var prev = all[i - 1];
      if (prev && clipEnd(prev) > c.at) c.fi = round(Math.min(c.len, clipEnd(prev) - c.at), 4);
      return fitFades(c);
    });
  }
  // hits [{ t: project time, v: 0..1 }] -> one MIDI clip's fields:
  // { at, len, n: [[pitch, t, len, vel]] } (vel follows the hit's peak, or 100)
  function drumClip(hits, pitch, byLevel) {
    if (!hits.length) return null;
    var at = hits[0].t, end = hits[hits.length - 1].t + DRUM_LEN, top = 0;
    hits.forEach(function (h) { top = Math.max(top, h.v); });
    return { at: round(at, 6), len: round(Math.max(MIN_LEN, end - at), 6), n: normNotes(hits.map(function (h) {
      var vel = byLevel && top > 0 ? Math.round(clamp(20 + 107 * Math.sqrt(h.v / top), 1, 127)) : 100;
      return [pitch, round(h.t - at, 4), DRUM_LEN, vel];
    })) };
  }

  // Ripple: the clips that start at or after `from` move `d` seconds
  // earlier (never before `from`). Returns the moved copies.
  function ripple(list, from, d) {
    if (!(d > 0)) return [];
    return list.filter(function (c) { return c.at >= from - 1e-6; }).map(function (c) {
      return Object.assign({}, c, { at: round(Math.max(from, c.at - d), 6) });
    });
  }
  // Slip: the content moves by `ds` seconds inside a clip that stays put.
  function slip(c, ds, srcDur) {
    var r = isMidi(c) ? 1 : clipRate(c), off = c.off - ds * r;
    if (isMidi(c)) off = Math.max(0, off);
    else if (c.lp === 1 && srcDur > 0) off = ((off % srcDur) + srcDur) % srcDur;
    else off = clamp(off, 0, srcDur > 0 ? Math.max(0, srcDur - c.len * r) : MAX_SEC);
    return Object.assign({}, c, { off: round(off, 6) });
  }
  // A fade dragged or set from the cursor: kind "fi" or "fo", length in seconds.
  function setFade(c, kind, len) {
    var n = Object.assign({}, c);
    len = round(clamp(len, 0, c.len), 4);
    n[kind] = len;
    var other = kind === "fi" ? "fo" : "fi";
    if (n.fi + n.fo > n.len) n[other] = round(Math.max(0, n.len - len), 4);
    return n;
  }
  // Glue clips of one track into one: MIDI clips always (the notes that
  // play), audio clips when they are pieces of one file in a row with the
  // same settings. null when they cannot be glued.
  var GLUE_SAME = ["s", "r", "pp", "st", "fm", "lp", "rv", "pan", "gain", "grp"];
  function glue(list, newId) {
    if (!list || list.length < 2) return null;
    var l = list.slice().sort(function (a, b) { return a.at - b.at; }), first = l[0];
    if (l.some(function (c) { return c.t !== first.t || isMidi(c) !== isMidi(first); })) return null;
    var at = first.at, end = 0;
    l.forEach(function (c) { end = Math.max(end, clipEnd(c)); });
    if (isMidi(first)) {
      var notes = [];
      l.forEach(function (c) {
        c.n.forEach(function (q) {
          if (q[1] < c.off - 1e-9 || q[1] >= c.off + c.len) return;
          var len = Math.min(q[2], c.off + c.len - q[1]);
          notes.push([q[0], round(q[1] - c.off + c.at - at, 6), round(Math.max(MIN_NOTE, len), 6), q[3]]);
        });
      });
      if (notes.length > MAX_NOTES) return null;
      var ccs = [];
      l.forEach(function (c) {
        clipCc(c, c.at, clipEnd(c)).forEach(function (e) { ccs.push([round(e.at - at, 6), e.ctl, e.v]); });
      });
      var gl = Object.assign({}, first, { id: newId, at: at, off: 0, len: round(end - at, 6), fi: first.fi, fo: l[l.length - 1].fo, n: normNotes(notes) });
      delete gl.cc;
      if (ccs.length) gl.cc = normCc(ccs);
      return gl;
    }
    for (var i = 1; i < l.length; i++) {
      var a = l[i - 1], b = l[i];
      if (GLUE_SAME.some(function (k) { return a[k] !== b[k]; }) || (a.fx || b.fx)) return null;
      if (Math.abs(b.at - clipEnd(a)) > 1e-4 || a.lp === 1) return null;
      if (Math.abs(b.off - (a.off + a.len * clipRate(a))) > 1e-4) return null;
    }
    return Object.assign({}, first, { id: newId, len: round(end - at, 6), fo: l[l.length - 1].fo, fos: l[l.length - 1].fos });
  }
  // Normalize: the clip's gain (dB) that brings its loudest sample
  // (`peak`, without the clip gain) to `target` dBFS.
  function normalizeGain(peak, target) {
    if (!(peak > 0)) return null;
    return num(-20 * Math.log10(peak) + (isNum(target) ? target : 0), GAIN_MIN, GAIN_MAX, 0, 1);
  }

  // Gain of a clip at time `x` seconds into it (fades are linear in gain).
  function fadeGainAt(c, x) {
    var g = 1;
    if (c.fi > 0 && x < c.fi) g = fadeCurve(c.fis, Math.max(0, x / c.fi));
    if (c.fo > 0 && x > c.len - c.fo) g = Math.min(g, fadeCurve(c.fos, Math.max(0, (c.len - x) / c.fo)));
    return g;
  }
  // The range to export: the loop when it is on, else from 0 to the end
  // of the last clip.
  // ---------- Long mixes in parts ----------
  // A mix longer than LONG_SEC (up to MAX_SEC, three hours) is never one
  // buffer: at 48 kHz stereo three hours are over 4 GB. It is rendered in
  // parts of PART_SEC; each part after the first starts PART_PRE seconds
  // early (the effects' state settles: compressors, reverb tails, filters)
  // and that lead-in is dropped; each part but the last runs PART_XF
  // seconds on, and the next part fades in over that piece, so a seam
  // never clicks. Up to LONG_SEC the mix is one part, exactly as before.
  //   partPlan(r, rate) → [{ a, b (seconds to render), skip, len, tail,
  //     xf (samples: dropped lead-in, kept, extra after, cross-fade), off
  //     (where the kept samples start in the whole mix) }]
  //   joinPart(chans, part, prevTail) → { out: the kept samples (views
  //     into chans, the first xf faded in from prevTail), tail: copies of
  //     the extra samples for the next part }
  var LONG_SEC = 3600, PART_SEC = 300, PART_PRE = 10, PART_XF = 0.05;
  function partPlan(r, rate) {
    var total = Math.max(0, Math.ceil((r.b - r.a) * rate - 1e-9));
    if (r.b - r.a <= LONG_SEC) return [{ a: r.a, b: r.b, skip: 0, len: total, tail: 0, xf: 0, off: 0 }];
    var step = Math.round(PART_SEC * rate), pre = Math.round(PART_PRE * rate), xf = Math.round(PART_XF * rate), out = [];
    for (var off = 0; off < total; off += step) {
      var len = Math.min(step, total - off), skip = off ? pre : 0, tail = off + len < total ? xf : 0;
      out.push({ a: r.a + (off - skip) / rate, b: r.a + (off + len + tail) / rate, skip: skip, len: len, tail: tail,
                 xf: off ? Math.min(xf, len) : 0, off: off });
    }
    return out;
  }
  function joinPart(chans, part, prevTail) {
    var out = [], tail = [], xf = prevTail ? Math.min(part.xf, prevTail[0].length) : 0;
    chans.forEach(function (d, c) {
      var o = d.subarray(part.skip, part.skip + part.len);
      if (o.length < part.len) { var full = new Float32Array(part.len); full.set(o); o = full; }
      if (xf) {
        var pt = prevTail[Math.min(c, prevTail.length - 1)];
        for (var i = 0; i < xf; i++) { var w = (i + 0.5) / xf; o[i] = pt[i] * (1 - w) + o[i] * w; }
      }
      out.push(o);
      if (part.tail) {
        var tl = new Float32Array(part.tail);
        tl.set(d.subarray(part.skip + part.len, part.skip + part.len + part.tail));
        tail.push(tl);
      }
    });
    return { out: out, tail: part.tail ? tail : null };
  }

  function exportRange(project, clips) {
    if (project.loop && project.loop.on && project.loop.b - project.loop.a >= MIN_LEN) return { a: project.loop.a, b: project.loop.b };
    return { a: 0, b: projectEnd(clips) };
  }

  // ---------- Ringtone (RTTTL for Ringtone Composer) ----------
  // notes: [{ at, end, p }] in project time (clipNotes) → RTTTL text
  // ringtones/core.js parseRTTTL reads with no skipped token, or null
  // when there is no note. One voice: where notes overlap the highest
  // sounds, and a note cut by a higher one does not come back; gaps
  // become rests, the silence before the first note is left out.
  // Lengths are quantized to 32nd notes at bpm (40..300, quarter notes
  // as in RTTTL) and split into 1..32 with an optional dot; pitches
  // fold into octaves 4..7 (A4 = 440 = MIDI 69). At most 255 notes and
  // rests; the name is letters, digits and spaces, up to 40.
  var RT_MAX = 255;
  var RT_PIECES = [[48, 1, 1], [32, 1, 0], [24, 2, 1], [16, 2, 0], [12, 4, 1], [8, 4, 0],
                   [6, 8, 1], [4, 8, 0], [3, 16, 1], [2, 16, 0], [1, 32, 0]];    // [32nds, length, dot]
  var RT_LETTERS = ["c", "c#", "d", "d#", "e", "f", "f#", "g", "g#", "a", "a#", "b"];
  function rtttlName(name) {
    var n = String(name || "").replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40).trim();
    return n || "Studio";
  }
  function toRtttl(notes, bpm, name) {
    bpm = Math.round(clamp(isNum(bpm) ? bpm : DEFAULT.bpm, 40, 300));
    var u = 60 / bpm / 8, list = [];
    (Array.isArray(notes) ? notes : []).forEach(function (q) {
      if (!q || !isNum(q.at) || !isNum(q.end) || !isNum(q.p) || q.end <= q.at) return;
      var a = Math.round(q.at / u), e = Math.max(a + 1, Math.round(q.end / u));
      list.push({ s: a, e: e, p: Math.round(clamp(q.p, 0, 127)) });
    });
    if (!list.length) return null;
    list.sort(function (x, y) { return x.s - y.s || y.p - x.p; });
    var t0 = list[0].s, span = 0;
    list.forEach(function (x) { span = Math.max(span, x.e - t0); });
    span = Math.min(span, RT_MAX * 48);          // never more than 255 of the longest piece
    var own = new Int32Array(span).fill(-1);
    list.forEach(function (x, i) {
      for (var k = Math.max(0, x.s - t0); k < Math.min(span, x.e - t0); k++) {
        var o = own[k] < 0 ? null : list[own[k]];
        if (!o || x.p > o.p || (x.p === o.p && x.s > o.s)) own[k] = i;
      }
    });
    var toks = [], gone = {}, k = 0;
    while (k < span && toks.length < RT_MAX) {
      var who = own[k], j = k;
      if (who >= 0 && gone[who]) who = -1;       // cut by a higher note: no comeback
      while (j < span && (own[j] === own[k])) j++;
      if (own[k] >= 0) gone[own[k]] = true;
      var n = j - k, x = who >= 0 ? list[who] : null;
      var o = x ? Math.floor(x.p / 12) - 1 : 0;
      o = clamp(o, 4, 7);
      while (n > 0 && toks.length < RT_MAX) {
        for (var i = 0; RT_PIECES[i][0] > n; i++) {}
        var pc = RT_PIECES[i];
        toks.push({ r: !x, t: pc[1] + (x ? RT_LETTERS[x.p % 12] + o : "p") + (pc[2] ? "." : "") });
        n -= pc[0];
      }
      k = j;
    }
    while (toks.length && toks[toks.length - 1].r) toks.pop();
    if (!toks.length) return null;
    return rtttlName(name) + ":d=4,o=5,b=" + bpm + ":" + toks.map(function (x) { return x.t; }).join(",");
  }

  // ---------- Peaks (waveform drawing) ----------
  // channels: arrays of samples. Returns `buckets` [min, max] pairs as
  // one Float32Array (min0, max0, min1, max1, …), both channels folded.
  function peaks(channels, buckets) {
    var n = channels.length ? channels[0].length : 0, out = new Float32Array(buckets * 2);
    if (!n || buckets < 1) return out;
    var step = n / buckets;
    for (var b = 0; b < buckets; b++) {
      var s = Math.floor(b * step), e = Math.max(s + 1, Math.floor((b + 1) * step)), lo = 0, hi = 0;
      for (var c = 0; c < channels.length; c++) {
        var d = channels[c];
        for (var i = s; i < e && i < n; i++) { var v = d[i]; if (v < lo) lo = v; else if (v > hi) hi = v; }
      }
      out[b * 2] = lo; out[b * 2 + 1] = hi;
    }
    return out;
  }

  // ---------- AI-MARK-A: sound made with AI, marked in the file (EU AI Act art. 50(2)) ----------
  // As orOS marks AI pictures (imgai.js AI-MARK): the IPTC digital source
  // type, trainedAlgorithmicMedia for a sound an AI made (ACE-Step's own
  // result as Studio keeps it) and compositeWithTrainedAlgorithmicMedia for
  // a mix, stem or export with such a sound in it. WAV: an XMP packet in a
  // `_PMX` chunk (Adobe's XMP place in RIFF); FLAC and Opus: comments
  // DIGITALSOURCETYPE and COMMENT; MP3: ID3 TXXX DigitalSourceType and COMM.
  var AI_DST = "http://cv.iptc.org/newscodes/digitalsourcetype/";
  var AI_BY = "ACE-Step 1.5";
  function aiType(ai) { return ai === "gen" ? "trainedAlgorithmicMedia" : "compositeWithTrainedAlgorithmicMedia"; }
  function aiText(ai) { return (ai === "gen" ? "Made with AI" : "Contains parts made with AI") + " (" + AI_BY + ")"; }
  function aiXmp(ai) {
    return '<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
      '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
      '<rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"' +
      ' xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/"' +
      ' Iptc4xmpExt:DigitalSourceType="' + AI_DST + aiType(ai) + '" xmp:CreatorTool="orOS Studio">' +
      '<dc:description><rdf:Alt><rdf:li xml:lang="x-default">' + aiText(ai) + '</rdf:li></rdf:Alt></dc:description>' +
      '</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="r"?>';
  }
  function wavAiChunk(ai) {
    var x = unescape(encodeURIComponent(aiXmp(ai))), n = x.length, buf = new Uint8Array(8 + n + (n & 1)), dv = new DataView(buf.buffer);
    buf.set([95, 80, 77, 88], 0);                       // "_PMX"
    dv.setUint32(4, n, true);
    for (var i = 0; i < n; i++) buf[8 + i] = x.charCodeAt(i);
    return buf;
  }
  // tags for the encoders: comments ["KEY=value"] (FLAC, Opus) and ID3 tags (MP3)
  function aiTags(ai) {
    if (ai !== "gen" && ai !== "edit") return null;
    return { comments: ["DIGITALSOURCETYPE=" + AI_DST + aiType(ai), "COMMENT=" + aiText(ai)],
             id3: { txxx: [{ desc: "DigitalSourceType", value: AI_DST + aiType(ai) }], comment: { text: aiText(ai), lang: "eng" } } };
  }
  function isAiSource(s) { return !!s && (s.aig === 1 || !!s.ai); }
  // "edit" when a clip of an AI sound plays in [a, b) of the project (only:
  // a track id or a set of them, as renderMix takes), else null
  function aiInMix(dat, pid, a, b, only) {
    var inSet = function (tid) { return !only || (typeof only === "string" ? only === tid : !!only[tid]); };
    var hit = ofProject(dat, "clips", pid).some(function (c) {
      if (isMidi(c) || c.mu || !inSet(c.t) || c.at >= b || c.at + (c.len || 0) <= a) return false;
      return isAiSource(find(dat, "sources", c.s));
    });
    return hit ? "edit" : null;
  }

  // ---------- WAV (PCM 16 or 24 bit, 1 or 2 channels) ----------
  // the 44-byte header of a WAV of n frames (a long mix writes it, then its parts' samples)
  // mark (wavAiChunk, AI-MARK-A): a chunk between "fmt " and "data", so a
  // reader finds it at the start; the header is then 44 + its length
  function wavHeader(n, ch, rate, bits, mark) {
    bits = bits === 24 ? 24 : 16;
    var k = mark && mark.length ? mark.length : 0;
    var bps = bits / 8, size = n * ch * bps, buf = new Uint8Array(44 + k), dv = new DataView(buf.buffer);
    function str(off, s) { for (var i = 0; i < s.length; i++) buf[off + i] = s.charCodeAt(i); }
    str(0, "RIFF"); dv.setUint32(4, 36 + k + size, true); str(8, "WAVE");
    str(12, "fmt "); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, ch, true);
    dv.setUint32(24, rate, true); dv.setUint32(28, rate * ch * bps, true); dv.setUint16(32, ch * bps, true); dv.setUint16(34, bits, true);
    if (k) buf.set(mark, 36);
    str(36 + k, "data"); dv.setUint32(40 + k, size, true);
    return buf;
  }
  // ai ("gen" | "edit", AI-MARK-A): the XMP chunk `_PMX` before the samples
  function wavBytes(channels, rate, bits, ai) {
    bits = bits === 24 ? 24 : 16;
    var ch = channels.length, n = ch ? channels[0].length : 0, bps = bits / 8;
    var head = wavHeader(n, ch, rate, bits, ai ? wavAiChunk(ai) : null);
    var size = n * ch * bps, buf = new Uint8Array(head.length + size), dv = new DataView(buf.buffer);
    buf.set(head, 0);
    var o = head.length, max = bits === 24 ? 8388607 : 32767;
    for (var i = 0; i < n; i++) {
      for (var c = 0; c < ch; c++) {
        var v = Math.round(clamp(channels[c][i] || 0, -1, 1) * max);
        if (bits === 16) { dv.setInt16(o, v, true); o += 2; }
        else { buf[o] = v & 255; buf[o + 1] = (v >> 8) & 255; buf[o + 2] = (v >> 16) & 255; o += 3; }
      }
    }
    return buf;
  }

  // ---------- Effects: slider controls ----------
  // A JSFX slider { min, max, inc, shape, shapeArg, enums } shown as a
  // range input of POS_STEPS steps: position 0..1 <-> value.
  var POS_STEPS = 1000;
  function sliderLog(sl) { return sl.shape === "log" && sl.min > 0 && sl.max > sl.min; }
  function sliderStep(sl, v) {
    var inc = sl.inc > 0 ? sl.inc : 0;
    if (inc) v = sl.min + Math.round((v - sl.min) / inc) * inc;
    v = clamp(v, Math.min(sl.min, sl.max), Math.max(sl.min, sl.max));
    return round(v, 6);
  }
  function sliderFromPos(sl, x) {
    x = clamp(x, 0, 1);
    var v = sliderLog(sl) ? sl.min * Math.pow(sl.max / sl.min, x) : sl.min + (sl.max - sl.min) * x;
    return sliderStep(sl, v);
  }
  function sliderToPos(sl, v) {
    if (sl.max === sl.min) return 0;
    var x = sliderLog(sl) ? Math.log(Math.max(v, sl.min) / sl.min) / Math.log(sl.max / sl.min) : (v - sl.min) / (sl.max - sl.min);
    return clamp(x, 0, 1);
  }
  // The value of slider i in a chain item (the effect's default otherwise).
  function fxValue(item, sl) {
    var v = item && item.s ? item.s[String(sl.i)] : undefined;
    return isNum(v) ? v : sl.def;
  }
  // Where an IR (or other file for an effect) goes on the orOS disk.
  function fxFilePath(u, name, ext) {
    return sourcePath(u, name, ext).replace("/internal/Studio/audio/", "/internal/Studio/fx/");
  }

  // ---------- Names ----------
  function fileName(name, ext) {
    var base = clipLine(name, MAX_NAME).replace(/[\\/:*?"<>|.]+/g, "").replace(/\s+/g, "-").replace(/^-+|-+$/g, "");
    return (base || "studio") + "." + ext;
  }
  // ---------- STUDIO-DAW D11: backups ----------
  // A song's backups: /internal/Studio/backups/<name>-<id>/<date>.json, each
  // the project as Undo keeps it (its tracks, sources, clips); the sound
  // files stay where they are on the disk, so a backup is small.
  var BACKUP_ROOT = "/internal/Studio/backups", BACKUP_KEEP = 20, BACKUP_RE = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.json$/;
  function backupDir(p) { return BACKUP_ROOT + "/" + fileName(p.name || "", "x").slice(0, -2).slice(0, 40) + "-" + p.id; }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function backupName(d) {
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + "_" + pad2(d.getHours()) + "-" + pad2(d.getMinutes()) + "-" + pad2(d.getSeconds()) + ".json";
  }
  function backupBody(snap, saved) { return JSON.stringify({ format: "orosstudiobackup", v: 1, saved: saved, song: JSON.parse(snap) }); }
  // a backup file's text → the snapshot (a string, as Undo keeps them) of project pid, or null
  function parseBackup(text, pid) {
    var j;
    try { j = JSON.parse(text); } catch (e) { return null; }
    if (!j || j.format !== "orosstudiobackup" || j.v !== 1 || !j.song || typeof j.song !== "object") return null;
    var s = j.song, p = s.project;
    if (!p || p.id !== pid || !normProject(Object.assign({}, p, { m: 0 }))) return null;
    var out = { project: p };
    var ok = ["tracks", "sources", "clips"].every(function (k) {
      if (!Array.isArray(s[k])) return false;
      var norm = { tracks: normTrack, sources: normSource, clips: normClip }[k];
      out[k] = s[k].filter(function (x) { return x && x.p === pid && norm(Object.assign({}, x, { m: 0 })); });
      return out[k].length === s[k].length;
    });
    return ok ? JSON.stringify(out) : null;
  }
  // the backup files to remove: all but the newest `keep` (names sort by time)
  function backupsToDrop(names, keep) {
    var l = names.filter(function (n) { return BACKUP_RE.test(n); }).sort();
    return l.slice(0, Math.max(0, l.length - (keep == null ? BACKUP_KEEP : keep)));
  }
  // Where a new audio file goes on the orOS disk.
  function sourcePath(id, name, ext) {
    var base = clipLine(name, 40).replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[^A-Za-z0-9 _-]+/g, "").replace(/\s+/g, "-").replace(/^[-.]+|[-.]+$/g, "");
    ext = /^[a-z0-9]{1,5}$/.test(ext) ? ext : "wav";
    return "/internal/Studio/audio/" + (base ? base + "-" : "") + id + "." + ext;
  }
  function extOf(name, type) {
    var m = /\.([a-z0-9]{1,5})$/i.exec(String(name || ""));
    if (m) return m[1].toLowerCase();
    var t = String(type || "");
    if (/wav/.test(t)) return "wav";
    if (/mpeg|mp3/.test(t)) return "mp3";
    if (/ogg/.test(t)) return "ogg";
    if (/flac/.test(t)) return "flac";
    if (/mp4|m4a|aac/.test(t)) return "m4a";
    if (/webm/.test(t)) return "webm";
    return "audio";
  }

  // ---------- STUDIO-DAW R1/R2: actions and their keys ----------
  // A key combination as text: "Ctrl+Shift+S", "F2", "Space", "[",
  // "Shift+ArrowUp". Letters and digits come from the physical key
  // (e.code), so a Greek keyboard layout gives the same combinations as
  // an English one; a symbol carries its Shift ("?", "{").
  var KEY_RE = /^(Ctrl\+)?(Shift\+)?([A-Z0-9]|F([1-9]|1[0-2])|Space|Enter|Escape|Delete|Backspace|Home|End|PageUp|PageDown|Insert|Tab|ContextMenu|Arrow(Up|Down|Left|Right)|[\[\]{}\\;',.\/`~!@#$%^&*()_+=\-?<>:"|])$/;
  var MAX_KEYMAP = 400;
  function keyCombo(e) {
    if (!e || e.altKey) return "";
    var k = typeof e.key === "string" ? e.key : "", code = typeof e.code === "string" ? e.code : "", m, name;
    if (/^(Control|Shift|Meta|Alt|AltGraph|OS|CapsLock|Dead|Unidentified)$/.test(k)) return "";
    if ((m = /^Key([A-Z])$/.exec(code))) name = m[1];
    else if ((m = /^Digit([0-9])$/.exec(code))) name = m[1];
    else if (k === " " || code === "Space") name = "Space";
    else if (k.length === 1) name = k.toUpperCase();
    else name = k;
    var sym = name.length === 1 && !/[A-Z0-9]/.test(name);
    var out = (e.ctrlKey || e.metaKey ? "Ctrl+" : "") + (e.shiftKey && !sym ? "Shift+" : "") + name;
    return KEY_RE.test(out) ? out : "";
  }
  // The person's own keys: { actionId: combo, or "" for none }; only known
  // actions and valid combinations stay.
  function normKeymap(map, ids) {
    var out = {}, n = 0, known = keySet(ids || []);
    if (!isPlain(map)) return out;
    Object.keys(map).forEach(function (id) {
      var v = map[id];
      if (n >= MAX_KEYMAP || !known[id] || typeof v !== "string" || (v && !KEY_RE.test(v))) return;
      out[id] = v; n++;
    });
    return out;
  }
  // combo → action id. acts: [{ id, k: [default combos] }]. A key the
  // person gave an action wins over another action's default.
  function keyTable(acts, map) {
    var by = {}, own = {};
    map = map || {};
    acts.forEach(function (a) {
      if (Object.prototype.hasOwnProperty.call(map, a.id)) { if (map[a.id]) own[map[a.id]] = a.id; return; }
      (a.k || []).forEach(function (k) { if (k && !by[k]) by[k] = a.id; });
    });
    Object.keys(own).forEach(function (k) { by[k] = own[k]; });
    return by;
  }
  // The keys an action answers to now (for the list and tooltips)
  function keysOfAction(table, id) { return Object.keys(table).filter(function (k) { return table[k] === id; }); }
  // Where ] and [ go: markers, region edges, the start and the song's end,
  // the next one after (or before) t.
  function navPoint(points, t, dir) {
    var list = points.filter(function (x) { return isNum(x) && x >= 0; }).sort(function (a, b) { return a - b; }), i;
    if (dir > 0) { for (i = 0; i < list.length; i++) if (list[i] > t + 1e-3) return list[i]; return null; }
    for (i = list.length - 1; i >= 0; i--) if (list[i] < t - 1e-3) return list[i];
    return null;
  }
  // The largest zoom (pixels per second) at which a..b fits in w pixels
  function fitZoom(zooms, a, b, w) {
    var d = b - a, best = zooms[0];
    if (!(d > 0) || !(w > 0)) return best;
    zooms.forEach(function (z) { if (z * d <= w) best = z; });
    return best;
  }
  // Copies of clips for the clipboard: times from the earliest start,
  // tracks by their place counted from the first clip's track.
  function clipboardOf(list, order) {
    var a = Infinity, t0 = Infinity;
    list.forEach(function (c) { a = Math.min(a, c.at); t0 = Math.min(t0, order.indexOf(c.t)); });
    return list.map(function (c) {
      var x = JSON.parse(JSON.stringify(c));
      x.at = round(c.at - a, 6); x.dt = order.indexOf(c.t) - t0;
      delete x.lk; delete x.ln;
      return x;
    });
  }
  // The clipboard's clips at time `at`, from the track `tid` down; a clip
  // whose track would be past the last one, or of the other kind (MIDI on
  // an audio track), goes onto the nearest fitting track or is left out.
  // newId() gives each copy its id; groups get new ids too.
  function pasteClips(board, at, tid, trs, pid, newId, isInst) {
    var order = trs.map(function (x) { return x.id; }), i0 = Math.max(0, order.indexOf(tid)), grp = {}, out = [];
    board.forEach(function (x) {
      var idx = Math.min(order.length - 1, i0 + (x.dt || 0)), midi = isMidi(x);
      var fits = function (j) { return j >= 0 && j < trs.length && !!isInst(trs[j]) === midi; };
      if (!fits(idx)) { var j = idx; while (j < trs.length && !fits(j)) j++; if (j >= trs.length) { j = idx; while (j >= 0 && !fits(j)) j--; } idx = j; }
      if (idx < 0 || idx >= trs.length) return;
      var c = Object.assign({}, x, { id: newId(), p: pid, t: order[idx], at: round(at + x.at, 6) });
      delete c.dt;
      if (x.grp) { grp[x.grp] = grp[x.grp] || (Math.random().toString(36).slice(2, 10) || "g1"); c.grp = grp[x.grp]; }
      var n = normClip(c);
      if (n) out.push(n);
    });
    return out;
  }

  var api = {
    normFz: normFz, freezeSig: freezeSig, freezeBlock: freezeBlock,
    DATA_VER: DATA_VER, MAX_PROJECTS: MAX_PROJECTS, MAX_CHAPTERS: MAX_CHAPTERS, MAX_BOOKS: MAX_BOOKS,
    normBook: normBook, bookParts: bookParts, books: books, songCount: songCount, chapterCount: chapterCount,
    normTunings: normTunings, scalaParse: scalaParse, tuningFiles: tuningFiles, tuningPath: tuningPath, tuningSlider: tuningSlider, tuningSlot: tuningSlot, TUN_SLOTS: TUN_SLOTS,
    normLt: normLt, matchStep: matchStep, matchCeil: matchCeil, MATCH_PASSES: MATCH_PASSES, MATCH_TOL: MATCH_TOL, LT_I: LT_I, LT_TP: LT_TP,
    normRef: normRef, refGainDb: refGainDb, tonalBalance: tonalBalance, refAt: refAt,
    TPL_KINDS: TPL_KINDS, MAX_TPL: MAX_TPL, MAX_TPL_D: MAX_TPL_D, normTpl: normTpl, tplList: tplList, tplBody: tplBody, tplRow: tplRow,
    trackTpl: trackTpl, projectTpl: projectTpl, tplInsert: tplInsert, tplProject: tplProject, macroSteps: macroSteps,
    okBookId: okBookId, BOOK_SPECS: BOOK_SPECS, BOOK_KINDS: BOOK_KINDS, MAX_TRACKS: MAX_TRACKS, MAX_CLIPS: MAX_CLIPS,
    MAX_NAME: MAX_NAME, MIN_BPM: MIN_BPM, MAX_BPM: MAX_BPM, SIGS: SIGS, MAX_TEMPOS: MAX_TEMPOS, MAX_MARKS: MAX_MARKS, MAX_SEC: MAX_SEC, MIN_LEN: MIN_LEN,
    VOL_MIN: VOL_MIN, VOL_MAX: VOL_MAX, GAIN_MIN: GAIN_MIN, GAIN_MAX: GAIN_MAX, COLORS: COLORS,
    ID_RE: ID_RE, ANY_ID_RE: ANY_ID_RE, DEFAULT: DEFAULT, LISTS: LISTS,
    normProject: normProject, normTrack: normTrack, normSource: normSource, normClip: normClip,
    emptyData: emptyData, mergeStudio: mergeStudio,
    find: find, ofProject: ofProject, tracksOf: tracksOf, clipsOfTrack: clipsOfTrack,
    newestFirst: newestFirst, newId: newId, nextColor: nextColor,
    beatSec: beatSec, barSec: barSec, barBeat: barBeat, snap: snap, fmtTime: fmtTime,
    tempoMap: tempoMap, segAt: segAt, beatAtSec: beatAtSec, secAtBeat: secAtBeat, barBeatAt: barBeatAt, beatIsBar: beatIsBar,
    snapAt: snapAt, barLines: barLines, gridStepAt: gridStepAt,
    dbToGain: dbToGain, gainToDb: gainToDb, trackGain: trackGain, anySolo: anySolo,
    clipEnd: clipEnd, projectEnd: projectEnd, moveClip: moveClip, trimStart: trimStart, trimEnd: trimEnd,
    splitClip: splitClip, fadeGainAt: fadeGainAt, exportRange: exportRange,
    LONG_SEC: LONG_SEC, PART_SEC: PART_SEC, PART_PRE: PART_PRE, PART_XF: PART_XF, partPlan: partPlan, joinPart: joinPart,
    peaks: peaks, wavBytes: wavBytes, wavHeader: wavHeader, wavAiChunk: wavAiChunk, aiXmp: aiXmp, aiTags: aiTags, isAiSource: isAiSource, aiInMix: aiInMix, fileName: fileName, sourcePath: sourcePath, extOf: extOf,
    clipLine: clipLine,
    MAX_FX: MAX_FX, FX_ID_RE: FX_ID_RE, normFx: normFx, BRIDGE_FX: BRIDGE_FX, bridgeSlot: bridgeSlot, POS_STEPS: POS_STEPS,
    sliderFromPos: sliderFromPos, sliderToPos: sliderToPos, sliderStep: sliderStep, fxValue: fxValue, fxFilePath: fxFilePath,
    MAX_LANES: MAX_LANES, MAX_PTS: MAX_PTS, laneRange: laneRange, fxLaneKey: fxLaneKey, laneFx: laneFx,
    normAuto: normAuto, autoValueAt: autoValueAt, autoEvents: autoEvents, activeLane: activeLane, setLane: setLane,
    keysOf: keysOf, keyLoops: keyLoops, keyPlan: keyPlan, fxGroups: fxGroups, groupLatency: groupLatency, arrange: arrange, sectionSlots: sectionSlots, TR_PRE: TR_PRE, splitAtTimes: splitAtTimes, quantizeSlices: quantizeSlices, drumClip: drumClip, KM_ATTACK: KM_ATTACK, KM_RELEASE: KM_RELEASE,
    MAX_NOTES: MAX_NOTES, MIN_NOTE: MIN_NOTE, INST_RE: INST_RE, SMP_RE: SMP_RE, cmpNote: cmpNote, normNotes: normNotes,
    isMidi: isMidi, retimeClip: retimeClip, followsTempo: followsTempo, clipNotes: clipNotes, toRtttl: toRtttl,
    LICENCES: LICENCES, normLic: normLic, credits: credits, STEMS: STEMS, normSt: normSt,
    // STUDIO-DAW D0
    MAX_BYTES: MAX_BYTES, OLD_FX: OLD_FX, MAX_TAKE_FX: MAX_TAKE_FX, MAX_SENDS: MAX_SENDS, FADE_SHAPES: FADE_SHAPES,
    MIN_RATE: MIN_RATE, MAX_RATE: MAX_RATE, SRC_PATH_RE: SRC_PATH_RE, normRppLink: normRppLink,
    routing: routing, audibleIn: audibleIn, paths: paths, fadeCurve: fadeCurve, clipRate: clipRate, srcPos: srcPos,
    rescueChain: rescueChain, normSends: normSends, normTempos: normTempos, normRegions: normRegions,
    dataBytes: dataBytes, fitsStore: fitsStore,
    // STUDIO-DAW D6
    GRIDS: GRIDS, gridStep: gridStep, crossfades: crossfades, ripple: ripple, slip: slip, setFade: setFade,
    glue: glue, normalizeGain: normalizeGain,
    // STUDIO-DAW D4
    PT_SHAPES: PT_SHAPES, shapeAt: shapeAt, thinPoints: thinPoints, recordInto: recordInto,
    // STUDIO-DAW D5
    MAX_CC: MAX_CC, CC_BEND: CC_BEND, CC_PROG: CC_PROG, ccRange: ccRange, normCc: normCc, ccAt: ccAt, ccBytes: ccBytes,
    pedalSpans: pedalSpans, clipCc: clipCc,
    // STUDIO-DAW D7
    BACKUP_ROOT: BACKUP_ROOT, BACKUP_KEEP: BACKUP_KEEP, BACKUP_RE: BACKUP_RE, backupDir: backupDir, backupName: backupName,
    backupBody: backupBody, parseBackup: parseBackup, backupsToDrop: backupsToDrop,
    // STUDIO-DAW E1
    MAX_TAKES: MAX_TAKES, COMP_XF: COMP_XF, MIN_ROUND: MIN_ROUND, isTake: isTake, laneNums: laneNums, takesOfTrack: takesOfTrack,
    allClipsOfTrack: allClipsOfTrack, cutRange: cutRange, compTake: compTake, loopRounds: loopRounds, compRound: compRound,
    MAX_TN: MAX_TN, normTn: normTn, KEY_SCALES: KEY_SCALES, normKey: normKey, KEYED_FX: KEYED_FX, keyParams: keyParams, followKey: followKey,
    // STUDIO-DAW R1/R2
    KEY_RE: KEY_RE, keyCombo: keyCombo, normKeymap: normKeymap, keyTable: keyTable, keysOfAction: keysOfAction,
    navPoint: navPoint, fitZoom: fitZoom, clipboardOf: clipboardOf, pasteClips: pasteClips,
    // STUDIO-DAW R3
    notesWindow: notesWindow, countIn: countIn, punchWindow: punchWindow,
    // STUDIO-DAW R4
    MAX_SM: MAX_SM, normSm: normSm, warpMap: warpMap, warpInv: warpInv, warpDur: warpDur, warpSegs: warpSegs, addSm: addSm, moveSm: moveSm, smQuantize: smQuantize,
    // STUDIO-DAW R5
    MAX_ENV: MAX_ENV, ENV_V: ENV_V, ENV_P: ENV_P, normEnv: normEnv, envAt: envAt, clipQ: clipQ, gainCurve: gainCurve, pitchSegs: pitchSegs, envY: envY, envV: envV,
    // STUDIO-DAW R6
    MAX_RQ: MAX_RQ, normQueue: normQueue, queueOrder: queueOrder,
    // STUDIO-DAW R7
    VIEWS: VIEWS, normViews: normViews, shades: shades, hexHsl: hexHsl, hslHex: hslHex,
    // STUDIO-DAW R8
    MAX_SP: MAX_SP, normSp: normSp
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StudioCore = api;
})(typeof window !== "undefined" ? window : this);
