// i18n-inline-ok: the only Greek here is parser data (Greek day names, place-word patterns of timetables).
// ============================================================
// orOS Maps — tt-core.js (my timetables, transit wave T10, v1.0.0)
//
// KTEL coaches, ferries and other lines without open data: the
// person writes their own timetable, or reads it from a photo or a
// PDF of the timetable (maps/tt.js). What they write stays theirs and
// syncs in the slice "mapstt" (key oros-maps-tt-data).
//
// Pure logic, no DOM (tests/maps-tt.test.js):
//   - The slice:
//       { v: 1,
//         tts:  { <id>: { id, m, name, mode, from: { name, lat?, lon? },
//                         to: { name }, days, times: ["HH:MM"],
//                         until: "YYYY-MM-DD" | "", note, src } },
//         tomb: { <id>: <ts> } }
//     mode "coach" | "ferry" | "other"; days a bitmask, Monday = 1 …
//     Sunday = 64 (127 every day); src an https link or "". Each
//     timetable is LWW by m (equal m → larger canonical JSON), tombs
//     max-union, a tomb ≥ m drops the timetable.
//   - parseTimes(text) → ["HH:MM"] sorted, once each: 7:05, 07.05,
//     19:30, 7.05 μ.μ. / pm; dates (12.05.2026) are not times.
//   - parseDays(text) → bitmask or 0: "Δευτέρα - Παρασκευή", "Mon–Fri",
//     "Mo-Fr", "Καθημερινές" (weekdays), "Καθημερινά" / "daily" /
//     "täglich", "Σάββατο", "Sundays", "Σαββατοκύριακο", "Αργίες"…
//   - parseSections(text) → [{ title, from, to, days, times }]: a
//     timetable often holds both directions; each heading line with
//     times under it is a section.
//   - guessMode(text) → "coach" | "ferry" | "".
//   - deps(tt, nowMs, n, days?) → [{ at, hhmm, est }] the next n
//     departures within `days` (default 7) days. est: the date is past
//     the timetable's "until" (an expired timetable is an estimate,
//     T plan decision 2).
//   - next(state, nowMs, n) → [{ id, at, hhmm, est }] over all.
// ============================================================
(function (root) {
  "use strict";

  var VER = "1.0.0";
  var LIM = { tts: 50, times: 200, name: 80, place: 80, note: 300, src: 300, tombs: 300 };
  var MODES = ["coach", "ferry", "other"];
  var ID_RE = /^t[a-z0-9]{4,24}$/;
  var HM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
  var YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
  var DAY_MS = 86400000;

  function okM(m) { return typeof m === "number" && isFinite(m) && m > 0; }
  function clean(s, max) {
    if (typeof s !== "string") return "";
    return s.replace(/[\u0000-\u001f\u007f<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  }
  function canon(x) {
    if (x === null || typeof x !== "object") return JSON.stringify(x);
    if (Array.isArray(x)) return "[" + x.map(canon).join(",") + "]";
    return "{" + Object.keys(x).sort().map(function (k) { return JSON.stringify(k) + ":" + canon(x[k]); }).join(",") + "}";
  }
  function newId(now, rnd) {
    var r = typeof rnd === "number" ? rnd : Math.random();
    return "t" + (now || Date.now()).toString(36) + ("000" + Math.floor(r * 1679616).toString(36)).slice(-4);   // always 4 random characters (ID_RE wants 4+ after "t")
  }
  function okLat(n) { return typeof n === "number" && isFinite(n) && n >= -90 && n <= 90; }
  function okLon(n) { return typeof n === "number" && isFinite(n) && n >= -180 && n <= 180; }
  function r6(n) { return Math.round(n * 1e6) / 1e6; }
  function cleanSrc(s) {
    s = typeof s === "string" ? s.trim() : "";
    if (!s || s.length > LIM.src || !/^https:\/\/[^\s<>"']+$/i.test(s)) return "";
    try { var u = new URL(s); return u.protocol === "https:" ? u.href : ""; } catch (e) { return /^https:\/\/[a-z0-9.-]+(\/[^\s<>"']*)?$/i.test(s) ? s : ""; }
  }
  function cleanTimes(list) {
    var seen = {}, out = [];
    (Array.isArray(list) ? list : []).forEach(function (x) {
      if (typeof x !== "string") return;
      var m = /^(\d{1,2}):(\d{2})$/.exec(x.trim());
      if (!m) return;
      var h = +m[1], mi = +m[2];
      if (h > 23 || mi > 59) return;
      var v = (h < 10 ? "0" : "") + h + ":" + m[2];
      if (!seen[v]) { seen[v] = 1; out.push(v); }
    });
    return out.sort().slice(0, LIM.times);
  }

  function normTT(x, id) {
    if (!x || typeof x !== "object" || !ID_RE.test(id) || !okM(x.m)) return null;
    var name = clean(x.name, LIM.name);
    var times = cleanTimes(x.times);
    if (!name || !times.length) return null;
    var f = x.from && typeof x.from === "object" ? x.from : {};
    var from = { name: clean(f.name, LIM.place) };
    if (okLat(f.lat) && okLon(f.lon)) { from.lat = r6(f.lat); from.lon = r6(f.lon); }
    var to = { name: clean(x.to && x.to.name, LIM.place) };
    var days = Math.round(+x.days);
    return {
      id: id, m: x.m, name: name,
      mode: MODES.indexOf(x.mode) >= 0 ? x.mode : "other",
      from: from, to: to,
      days: days >= 1 && days <= 127 ? days : 127,
      times: times,
      until: typeof x.until === "string" && YMD_RE.test(x.until) ? x.until : "",
      note: clean(x.note, LIM.note),
      src: cleanSrc(x.src)
    };
  }
  function normalize(s) {
    var out = { v: 1, tts: {}, tomb: {} };
    if (!s || typeof s !== "object") return out;
    var tomb = s.tomb && typeof s.tomb === "object" ? s.tomb : {};
    Object.keys(tomb).filter(function (id) { return ID_RE.test(id) && okM(tomb[id]); })
      .sort(function (a, b) { return tomb[b] - tomb[a]; }).slice(0, LIM.tombs)
      .forEach(function (id) { out.tomb[id] = tomb[id]; });
    var tts = s.tts && typeof s.tts === "object" ? s.tts : {};
    var list = [];
    Object.keys(tts).forEach(function (id) {
      var t = normTT(tts[id], id);
      if (t && !(out.tomb[id] >= t.m)) list.push(t);
    });
    list.sort(function (a, b) { return b.m - a.m; }).slice(0, LIM.tts).forEach(function (t) { out.tts[t.id] = t; });
    return out;
  }
  function newer(a, b) {
    if (!a) return b; if (!b) return a;
    if (a.m !== b.m) return a.m > b.m ? a : b;
    return canon(a) >= canon(b) ? a : b;
  }
  function merge(A, B) {
    var a = normalize(A), b = normalize(B), out = { v: 1, tts: {}, tomb: {} };
    [a, b].forEach(function (x) {
      Object.keys(x.tomb).forEach(function (id) { out.tomb[id] = Math.max(out.tomb[id] || 0, x.tomb[id]); });
      Object.keys(x.tts).forEach(function (id) { out.tts[id] = newer(out.tts[id], x.tts[id]); });
    });
    return normalize(out);
  }
  // Save one (new or changed): stamps m above its last one.
  function put(state, tt, now) {
    var s = normalize(state);
    now = now || Date.now();
    var id = tt && ID_RE.test(tt.id) ? tt.id : newId(now);
    var old = s.tts[id];
    var m = Math.max(now, (old ? old.m : 0) + 1, (s.tomb[id] || 0) + 1);
    var t = normTT(Object.assign({}, tt, { m: m }), id);
    if (!t) return { state: s, id: "", err: !clean(tt && tt.name, LIM.name) ? "name" : "times" };
    if (!old && Object.keys(s.tts).length >= LIM.tts) return { state: s, id: "", err: "full" };
    s.tts[id] = t;
    return { state: s, id: id, err: "" };
  }
  function remove(state, id, now) {
    var s = normalize(state);
    if (!s.tts[id]) return s;
    s.tomb[id] = Math.max(now || Date.now(), s.tts[id].m + 1);
    delete s.tts[id];
    return normalize(s);
  }

  // ---------- reading a timetable's text ----------
  function fold(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ς/g, "σ");
  }
  // Times: H:MM or H.MM, not part of a date or a longer number.
  function parseTimes(text) {
    var s = String(text || ""), out = [];
    var re = /(^|[^\d.:,])([01]?\d|2[0-3])\s?[:.]\s?([0-5]\d)(?![\d]|[.:,]\d)/g, m;
    while ((m = re.exec(s))) {
      var h = +m[2], mi = +m[3];
      var after = fold(s.slice(re.lastIndex, re.lastIndex + 8)).replace(/^\s+/, "");
      if (/^(μ\.?\s?μ|pm\b|p\.m)/.test(after) && h < 12) h += 12;
      else if (/^(π\.?\s?μ|am\b|a\.m)/.test(after) && h === 12) h = 0;
      out.push((h < 10 ? "0" : "") + h + ":" + (mi < 10 ? "0" : "") + mi);
    }
    return cleanTimes(out);
  }

  var DAY_WORDS = {
    // Greek
    "δευτερα": 0, "δευτερασ": 0, "δευτερεσ": 0, "δευ": 0,
    "τριτη": 1, "τριτησ": 1, "τριτεσ": 1, "τρι": 1,
    "τεταρτη": 2, "τεταρτησ": 2, "τεταρτεσ": 2, "τετ": 2,
    "πεμπτη": 3, "πεμπτησ": 3, "πεμπτεσ": 3, "πεμ": 3,
    "παρασκευη": 4, "παρασκευησ": 4, "παρασκευεσ": 4, "παρ": 4,
    "σαββατο": 5, "σαββατου": 5, "σαββατα": 5, "σαβ": 5,
    "κυριακη": 6, "κυριακησ": 6, "κυριακεσ": 6, "κυρ": 6,
    // English
    "monday": 0, "mondays": 0, "mon": 0, "tuesday": 1, "tuesdays": 1, "tue": 1, "tues": 1,
    "wednesday": 2, "wednesdays": 2, "wed": 2, "thursday": 3, "thursdays": 3, "thu": 3, "thur": 3, "thurs": 3,
    "friday": 4, "fridays": 4, "fri": 4, "saturday": 5, "saturdays": 5, "sat": 5, "sunday": 6, "sundays": 6, "sun": 6,
    // German
    "montag": 0, "montags": 0, "dienstag": 1, "dienstags": 1, "mittwoch": 2, "mittwochs": 2,
    "donnerstag": 3, "donnerstags": 3, "freitag": 4, "freitags": 4, "samstag": 5, "samstags": 5,
    "sonntag": 6, "sonntags": 6
  };
  // Two letters only in a range ("Mo-Fr", "Δε-Πα"): alone they are words.
  var DAY_SHORT = { "mo": 0, "di": 1, "mi": 2, "do": 3, "fr": 4, "sa": 5, "so": 6, "δε": 0, "τρ": 1, "τε": 2, "πε": 3, "πα": 4, "σα": 5, "κυ": 6 };
  var KEYS = [
    [/(^|[^a-zα-ω])(καθημερινεσ|εργασιμεσ|weekdays?|werktags?|mon-?fri)([^a-zα-ω]|$)/, 31],
    [/(^|[^a-zα-ω])(καθημερινα|ολεσ τισ ημερεσ|daily|every ?day|taglich)([^a-zα-ω]|$)/, 127],
    [/(σαββατοκυριακ|weekends?|wochenende)/, 96],
    [/(^|[^a-zα-ω])(αργιεσ|αργια|holidays?|feiertage?n?)([^a-zα-ω]|$)/, 64]
  ];
  function parseDays(text) {
    var s = fold(text), mask = 0;
    KEYS.forEach(function (k) { if (k[0].test(s)) mask |= k[1]; });
    var re = /[a-zα-ω]+/g, m, toks = [];
    while ((m = re.exec(s))) {
      var w = m[0].replace(/\.$/, "");
      var d = DAY_WORDS[w];
      toks.push({ w: w, d: d, sh: DAY_SHORT[w], i: m.index, e: m.index + m[0].length });
    }
    var RANGE = /^\s*\.?\s*(-|–|—|to|until|εωσ|μεχρι|bis)\s*$/;
    for (var i = 0; i < toks.length; i++) {
      var a = toks[i], b = toks[i + 1];
      var da = a.d != null ? a.d : null;
      if (b && RANGE.test(s.slice(a.e, b.i))) {
        var x = da != null ? da : a.sh, y = b.d != null ? b.d : b.sh;
        if (x != null && y != null) {
          for (var k = x; ; k = (k + 1) % 7) { mask |= 1 << k; if (k === y) break; }
          i++;
          continue;
        }
      }
      if (da != null) mask |= 1 << da;
    }
    return mask;
  }
  function guessMode(text) {
    var s = fold(text);
    if (/(πλοι|ferry|ferries|fahre|λιμαν|ναυτιλ|port of|hafen|seajets|blue star|anek|minoan)/.test(s)) return "ferry";
    if (/(κτελ|ktel|λεωφορ|coach|bus\b|busse)/.test(s)) return "coach";
    return "";
  }
  // "ΑΘΗΝΑ - ΠΑΤΡΑ", "Πειραιάς → Νάξος", "from X to Y", "Από Χ προς Υ"
  function ends(title) {
    var s = clean(title, 200);
    var m = /^(?:από|apo|from|von)\s+(.+?)\s+(?:προς|για|to|nach)\s+(.+)$/i.exec(s) ||
      /^(.+?)\s*(?:→|->|—|–| - |>|\/)\s*(.+)$/.exec(s);
    if (!m) return null;
    var a = clean(m[1], LIM.place), b = clean(m[2], LIM.place);
    return a && b && !/\d:\d/.test(a + b) ? { from: a, to: b } : null;
  }
  // A line that only says which days ("Δευτέρα - Παρασκευή", "Daily").
  function daysOnly(ln) {
    var d = parseDays(ln);
    if (!d) return 0;
    var s = fold(ln);
    KEYS.forEach(function (k) { s = s.replace(k[0], " "); });
    var rest = (s.match(/[a-zα-ω]+/g) || []).filter(function (w) {
      w = w.replace(/\.$/, "");
      return DAY_WORDS[w] == null && DAY_SHORT[w] == null && !/^(και|and|und|to|until|εωσ|μεχρι|bis|εκτοσ|except|ausser|μονο|only|nur|τισ|τα|τη|την|το|τον|on|am)$/.test(w);
    });
    return rest.join("").length <= 3 ? d : 0;
  }
  function parseSections(text) {
    var lines = String(text || "").split(/\r?\n/), out = [], cur = null, pend = null;
    function start(p) {
      cur = { title: clean(p ? p.title : "", LIM.name), from: "", to: "", days: p ? p.days : 0, times: [] };
      var e = ends(cur.title);
      if (e) { cur.from = e.from; cur.to = e.to; }
      out.push(cur);
    }
    lines.forEach(function (ln) {
      var times = parseTimes(ln);
      if (!times.length) {
        var words = ln.replace(/[^A-Za-zΑ-Ωα-ωΆ-ώ]+/g, "");
        if (words.length < 3 || ln.trim().length > 120) return;
        var d = daysOnly(ln);
        // "Ferry daily" under "PIRAEUS - NAXOS": the days go to that heading
        if (!d && pend && ends(pend.title) && parseDays(ln) && !ends(ln)) d = parseDays(ln);
        if (d) {
          if (pend) pend.days |= d;
          else if (cur && !cur.times.length) cur.days |= d;
          else pend = { title: cur ? cur.title : "", days: d };
          return;
        }
        pend = { title: ln, days: parseDays(ln) };
        return;
      }
      if (pend || !cur) { start(pend); pend = null; }
      cur.days |= parseDays(ln);
      cur.times = cleanTimes(cur.times.concat(times));
    });
    return out.filter(function (s) { return s.times.length; });
  }

  // ---------- departures ----------
  function ymd(d) {
    return d.getFullYear() + "-" + (d.getMonth() < 9 ? "0" : "") + (d.getMonth() + 1) + "-" + (d.getDate() < 10 ? "0" : "") + d.getDate();
  }
  function deps(tt, nowMs, n, days) {
    var out = [];
    if (!tt || !Array.isArray(tt.times) || typeof nowMs !== "number" || !isFinite(nowMs)) return out;
    n = n || 3;
    var now = new Date(nowMs);
    for (var d = 0; d <= (days || 7) && out.length < n; d++) {
      var day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d);
      var bit = 1 << ((day.getDay() + 6) % 7);
      if (!((tt.days || 127) & bit)) continue;
      var est = !!tt.until && ymd(day) > tt.until;
      for (var i = 0; i < tt.times.length && out.length < n; i++) {
        var m = HM_RE.exec(tt.times[i]);
        if (!m) continue;
        var at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), +m[1], +m[2]).getTime();
        if (at < nowMs) continue;
        out.push({ at: at, hhmm: tt.times[i], est: est, day: d });
      }
    }
    return out;
  }
  function next(state, nowMs, n) {
    var s = normalize(state), out = [];
    Object.keys(s.tts).forEach(function (id) {
      deps(s.tts[id], nowMs, n || 1).forEach(function (x) { out.push(Object.assign({ id: id }, x)); });
    });
    return out.sort(function (a, b) { return a.at - b.at || (a.id < b.id ? -1 : 1); });
  }
  // Timetables in name order (for the list).
  function order(state, lang) {
    var t = normalize(state).tts;
    return Object.keys(t).sort(function (a, b) {
      return t[a].name.localeCompare(t[b].name, lang || "en", { sensitivity: "base" }) || (a < b ? -1 : 1);
    });
  }

  var API = {
    VER: VER, LIM: LIM, MODES: MODES, ID_RE: ID_RE,
    normalize: normalize, merge: merge, put: put, remove: remove, newId: newId,
    parseTimes: parseTimes, parseDays: parseDays, parseSections: parseSections, guessMode: guessMode, ends: ends,
    cleanTimes: cleanTimes, cleanSrc: cleanSrc, deps: deps, next: next, order: order, ymd: ymd, fold: fold
  };
  if (typeof module === "object" && module.exports) module.exports = API;
  else root.OrosMapsTT = API;
})(typeof window !== "undefined" ? window : this);
