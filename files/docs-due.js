// ============================================================
// orOS Files — docs-due.js (v1.1.0): Documents' dates, pure.
// ------------------------------------------------------------
// DOCS-1 wave 3. One reading of the Documents slice (oros-files-docs,
// files/docs-core.js) for everything that tells the person about a
// date: the shell reminder (shell.js docsCheckTick), the Today row
// (files/today.js), the Calendar feed (calendar.js docsFeedOn) and the
// Documents view itself. Small on purpose: the shell loads it at boot,
// docs-core.js only loads with the Documents place.
//
//   E4: notice deadlines (x.nt) 30 / 7 / 0 days ahead too (kind "nt"),
//   an end date that renews by itself (x.ar) said as a renewal, and an
//   expiry Garage already reminds of (linked renewal, same date) left
//   out: alerts(raw, today, { garage }).
//   alerts(raw, today)   expiry dates 30 / 7 / 0 days ahead (and up to
//                        7 days late, so a closed orOS catches up) and
//                        keep-until dates that passed in the last 7 days.
//                        [{ key, id, kind "ex"|"kp", date, left, step }]
//   toNotify(all, done)  the alerts not announced yet at their step;
//                        done = device-local { key: lowest step told }.
//   alertLine(a, raw, lang)  one line for a notice or a Today row. A
//                        private document (medical, ID, linked to
//                        Health, Cycle or Baby) shows its type only,
//                        never its title (lock screens, Today shares).
//   feedRows(raw)        Calendar: one all-day row per expiry date and
//                        per keep-until date.
//   searchHits(raw, lang, snips)  W5: one universal-search hit per
//                        document that is not private: its details and
//                        the first 300 characters of its text (what the
//                        Assistant and orOS Gate see; Chris 2026-11-15).
//   readPrefs(o)         device-local oros-files-docs-prefs:
//                        { remind: hour 0-23, -1 = off; default 9 }.
// Reads only; never writes the slice. Nothing here deletes a file:
// a passed keep-until date is a note, the person decides (W1).
// Exposes window.OrosDocsDue (browser) or module.exports (tests).
// ============================================================
(function (root) {
  "use strict";

  var KEY = "oros-files-docs";
  var PREFS_KEY = "oros-files-docs-prefs";
  var NOTIFIED_KEY = "oros-files-docs-notified";
  var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  var DAY = 86400000;
  var STEPS = [30, 7, 0];
  var LATE = 7;                    // days a missed notice is still given
  var PRIVATE_TYPES = { "ty-medical": true, "ty-id": true };
  var PRIVATE_APPS = { health: true, cycle: true, baby: true };

  var S = {
    en: {
      exIn: "{t} expires in {n} days", ex1: "{t} expires tomorrow",
      ex0: "{t} expires today", exPast: "{t} expired {n} days ago", exPast1: "{t} expired yesterday",
      kp: "{t}: kept long enough (until {d})",
      feedEx: "{t} expires", feedKp: "{t}: keep until",
      arIn: "{t} renews by itself in {n} days", ar1: "{t} renews by itself tomorrow", ar0: "{t} renews by itself today",
      arPast: "{t} renewed by itself {n} days ago", arPast1: "{t} renewed by itself yesterday",
      ntIn: "{t}: last day to give notice in {n} days ({d})", nt1: "{t}: last day to give notice is tomorrow",
      nt0: "{t}: last day to give notice is today", ntPast: "{t}: the last day to give notice was {n} days ago",
      ntPast1: "{t}: the last day to give notice was yesterday",
      feedAr: "{t} renews", feedNt: "{t}: last day to give notice",
      doc: "A document", "ty-medical": "A medical document", "ty-id": "An ID or passport", pv: "A private document",
      sDoc: "Document", sTags: "Tags", sFrom: "From", sAmt: "Amount", sEx: "Expires", sKp: "Keep until",
      sForever: "for ever", sNote: "Note", sFile: "File", sText: "Text",
      ty: { "ty-receipt": "Receipt", "ty-invoice": "Invoice", "ty-bill": "Bill", "ty-contract": "Contract",
            "ty-warranty": "Warranty", "ty-insurance": "Insurance", "ty-tax": "Tax", "ty-bank": "Bank",
            "ty-vehicle": "Vehicle", "ty-cert": "Certificate", "ty-other": "Other" }
    },
    el: {
      exIn: "{t}: λήγει σε {n} μέρες", ex1: "{t}: λήγει αύριο",
      ex0: "{t}: λήγει σήμερα", exPast: "{t}: έληξε πριν από {n} μέρες", exPast1: "{t}: έληξε χθες",
      kp: "{t}: φυλάχτηκε αρκετά (έως {d})",
      feedEx: "{t}: λήξη", feedKp: "{t}: κράτα έως",
      arIn: "{t}: ανανεώνεται μόνο του σε {n} μέρες", ar1: "{t}: ανανεώνεται μόνο του αύριο", ar0: "{t}: ανανεώνεται μόνο του σήμερα",
      arPast: "{t}: ανανεώθηκε μόνο του πριν από {n} μέρες", arPast1: "{t}: ανανεώθηκε μόνο του χθες",
      ntIn: "{t}: τελευταία μέρα για καταγγελία σε {n} μέρες ({d})", nt1: "{t}: τελευταία μέρα για καταγγελία αύριο",
      nt0: "{t}: τελευταία μέρα για καταγγελία σήμερα", ntPast: "{t}: η τελευταία μέρα για καταγγελία ήταν πριν από {n} μέρες",
      ntPast1: "{t}: η τελευταία μέρα για καταγγελία ήταν χθες",
      feedAr: "{t}: ανανέωση", feedNt: "{t}: τελευταία μέρα καταγγελίας",
      doc: "Ένα έγγραφο", "ty-medical": "Ένα ιατρικό έγγραφο",
      "ty-id": "Μια ταυτότητα ή διαβατήριο", pv: "Ένα ιδιωτικό έγγραφο",
      sDoc: "Έγγραφο", sTags: "Ετικέτες", sFrom: "Από", sAmt: "Ποσό", sEx: "Λήγει", sKp: "Κράτα έως",
      sForever: "για πάντα", sNote: "Σημείωση", sFile: "Αρχείο", sText: "Κείμενο",
      ty: { "ty-receipt": "Απόδειξη", "ty-invoice": "Τιμολόγιο", "ty-bill": "Λογαριασμός", "ty-contract": "Σύμβαση",
            "ty-warranty": "Εγγύηση", "ty-insurance": "Ασφάλιση", "ty-tax": "Φορολογικό", "ty-bank": "Τράπεζα",
            "ty-vehicle": "Όχημα", "ty-cert": "Πιστοποιητικό", "ty-other": "Άλλο" }
    }
  };

  function isObj(o) { return !!o && typeof o === "object" && !Array.isArray(o); }
  function okDate(s) { return typeof s === "string" && DATE_RE.test(s); }
  function utc(s) { var m = DATE_RE.exec(s); return Date.UTC(+m[1], +m[2] - 1, +m[3]); }
  function dayDiff(a, b) { return okDate(a) && okDate(b) ? Math.round((utc(b) - utc(a)) / DAY) : null; }
  function fill(s, o) { return s.replace(/\{(\w+)\}/g, function (all, k) { return o[k] != null ? String(o[k]) : all; }); }
  function table(lang) { return S[lang] || S.en; }

  // The live documents of a raw slice: tombstones hide (a tomb at or
  // after the row's m), the same rule as docs-core merge.
  function docs(raw) {
    if (!isObj(raw) || !Array.isArray(raw.docs)) return [];
    var tombs = isObj(raw.tombs) ? raw.tombs : {};
    return raw.docs.filter(function (d) {
      if (!isObj(d) || typeof d.id !== "string" || d.id.indexOf("d-") !== 0) return false;
      var tomb = Number(tombs[d.id]);
      return !(isFinite(tomb) && tomb >= Number(d.m));
    });
  }
  function find(raw, id) {
    var all = docs(raw);
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }
  function ownType(raw, id) {
    var list = isObj(raw) && Array.isArray(raw.types) ? raw.types : [];
    for (var i = 0; i < list.length; i++) if (isObj(list[i]) && list[i].id === id) return list[i];
    return null;
  }
  function isPrivate(raw, d) {
    var own = ownType(raw, d.ty);
    if (own ? !!own.pv : PRIVATE_TYPES[d.ty]) return true;
    return (Array.isArray(d.ln) ? d.ln : []).some(function (l) { return isObj(l) && PRIVATE_APPS[l.a]; });
  }
  // DOCS-ASK E2: a document marked «Sensitive» (x.sn) never reaches an
  // AI (Assistant, orOS Gate, Ask the documents); unlike a private one
  // its title still shows in notices, Today and Calendar.
  function isSensitive(d) { return !!(isObj(d) && isObj(d.x) && d.x.sn === 1); }
  // What a line calls the document: its title, or for a private one
  // its type only.
  function nameOf(raw, d, lang) {
    var T = table(lang);
    if (isPrivate(raw, d)) return PRIVATE_TYPES[d.ty] && !ownType(raw, d.ty) ? T[d.ty] : T.pv;
    var t = typeof d.t === "string" ? d.t.trim() : "";
    if (t) return t.length > 80 ? t.slice(0, 79) + "…" : t;
    var p = typeof d.p === "string" ? d.p : "";
    return p.slice(p.lastIndexOf("/") + 1) || T.doc;
  }

  // DOCS-ASK E4 (deadlines): in the row's x bag, x.nt = { n, u: "d"|"m" }
  // the notice period before the end date (ex), x.ar = 1 renews by
  // itself, x.wm = warranty months (the form fills ex from the date).
  function notice(d) {
    var nt = isObj(d) && isObj(d.x) ? d.x.nt : null;
    if (!isObj(nt) || (nt.u !== "d" && nt.u !== "m")) return null;
    var n = Number(nt.n);
    if (!isFinite(n) || Math.floor(n) !== n || n < 1 || n > (nt.u === "m" ? 60 : 1830)) return null;
    return { n: n, u: nt.u };
  }
  function renews(d) { return !!(isObj(d) && isObj(d.x) && d.x.ar === 1); }
  function warrantyMonths(d) {
    var w = isObj(d) && isObj(d.x) ? Number(d.x.wm) : NaN;
    return isFinite(w) && Math.floor(w) === w && w >= 1 && w <= 240 ? w : 0;
  }
  function ymdOf(t) { var x = new Date(t); return x.getUTCFullYear() + "-" + ("0" + (x.getUTCMonth() + 1)).slice(-2) + "-" + ("0" + x.getUTCDate()).slice(-2); }
  // date ± months, the day kept or the month's last day (31 Mar − 1 m = 28/29 Feb).
  function addMonths(date, n) {
    if (!okDate(date)) return "";
    var m = DATE_RE.exec(date), y = +m[1], mo = +m[2] - 1 + n, day = +m[3];
    var ty = y + Math.floor(mo / 12), tm = ((mo % 12) + 12) % 12;
    var last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
    return ymdOf(Date.UTC(ty, tm, Math.min(day, last)));
  }
  // The last day to give notice: the end date less the notice period.
  function noticeDate(d) {
    var nt = notice(d);
    if (!nt || !okDate(d.ex)) return "";
    return nt.u === "m" ? addMonths(d.ex, -nt.n) : ymdOf(utc(d.ex) - nt.n * DAY);
  }
  // The end of a warranty: the document date plus its months.
  function warrantyEnd(date, months) { return months >= 1 ? addMonths(date, months) : ""; }
  // E4: Garage already reminds of a renewal it holds: a document linked
  // to that renewal (or to its vehicle) with the same end date is not
  // announced twice. garage = the oros-garage-data slice.
  function garageSame(d, garage) {
    if (!isObj(garage) || !Array.isArray(garage.renewals) || !okDate(d.ex)) return false;
    var ids = (Array.isArray(d.ln) ? d.ln : []).filter(function (l) { return isObj(l) && l.a === "garage" && typeof l.r === "string"; })
      .map(function (l) { return l.r; });
    if (!ids.length) return false;
    return garage.renewals.some(function (r) {
      return isObj(r) && r.exp === d.ex && (ids.indexOf(r.id) !== -1 || ids.indexOf(r.v) !== -1);
    });
  }

  function stepFor(left) {
    for (var i = STEPS.length - 1; i >= 0; i--) if (left <= STEPS[i]) return STEPS[i];
    return null;
  }

  // o { garage }: Garage's slice, so its renewals are not said twice.
  function alerts(raw, today, o) {
    if (!okDate(today)) return [];
    var out = [], garage = isObj(o) ? o.garage : null;
    docs(raw).forEach(function (d) {
      var nd = noticeDate(d);
      if (nd) {
        var nl = dayDiff(today, nd);
        if (nl <= STEPS[0] && nl >= -LATE) out.push({ key: "nt:" + d.id + ":" + nd, id: d.id, kind: "nt", date: nd, left: nl, step: stepFor(nl) });
      }
      if (okDate(d.ex) && !garageSame(d, garage)) {
        var left = dayDiff(today, d.ex);
        if (left <= STEPS[0] && left >= -LATE) {
          out.push({ key: "ex:" + d.id + ":" + d.ex, id: d.id, kind: "ex", date: d.ex, left: left, step: stepFor(left) });
        }
      }
      if (okDate(d.kp)) {
        var past = dayDiff(d.kp, today);
        if (past > 0 && past <= LATE) {
          out.push({ key: "kp:" + d.id + ":" + d.kp, id: d.id, kind: "kp", date: d.kp, left: -past, step: 0 });
        }
      }
    });
    return out.sort(function (a, b) { return a.left - b.left || (a.key < b.key ? -1 : 1); });
  }

  function toNotify(all, done) {
    done = isObj(done) ? done : {};
    return (all || []).filter(function (a) {
      var had = Object.prototype.hasOwnProperty.call(done, a.key) ? Number(done[a.key]) : null;
      return had === null || !isFinite(had) || a.step < had;
    });
  }
  // The notified map for the next tick: only keys that still exist.
  function nextNotified(all, fresh, done) {
    done = isObj(done) ? done : {};
    var next = {};
    (all || []).forEach(function (a) { if (Object.prototype.hasOwnProperty.call(done, a.key)) next[a.key] = done[a.key]; });
    (fresh || []).forEach(function (a) { next[a.key] = a.step; });
    return next;
  }

  function alertLine(a, raw, lang) {
    var T = table(lang), d = find(raw, a.id);
    var t = d ? nameOf(raw, d, lang) : T.doc;
    if (a.kind === "kp") return fill(T.kp, { t: t, d: a.date });
    if (a.kind === "nt") {
      if (a.left > 1) return fill(T.ntIn, { t: t, n: a.left, d: a.date });
      if (a.left === 1) return fill(T.nt1, { t: t });
      if (a.left === 0) return fill(T.nt0, { t: t });
      if (a.left === -1) return fill(T.ntPast1, { t: t });
      return fill(T.ntPast, { t: t, n: -a.left });
    }
    if (d && renews(d)) {
      if (a.left > 1) return fill(T.arIn, { t: t, n: a.left });
      if (a.left === 1) return fill(T.ar1, { t: t });
      if (a.left === 0) return fill(T.ar0, { t: t });
      if (a.left === -1) return fill(T.arPast1, { t: t });
      return fill(T.arPast, { t: t, n: -a.left });
    }
    if (a.left > 1) return fill(T.exIn, { t: t, n: a.left });
    if (a.left === 1) return fill(T.ex1, { t: t });
    if (a.left === 0) return fill(T.ex0, { t: t });
    if (a.left === -1) return fill(T.exPast1, { t: t });
    return fill(T.exPast, { t: t, n: -a.left });
  }

  function feedRows(raw, lang) {
    var T = table(lang), out = [];
    docs(raw).forEach(function (d) {
      var t = nameOf(raw, d, lang);
      if (okDate(d.ex)) out.push({ day: d.ex, id: d.id, key: "ex" + d.id, title: fill(renews(d) ? T.feedAr : T.feedEx, { t: t }) });
      var nd = noticeDate(d);
      if (nd) out.push({ day: nd, id: d.id, key: "nt" + d.id, title: fill(T.feedNt, { t: t }) });
      if (okDate(d.kp)) out.push({ day: d.kp, id: d.id, key: "kp" + d.id, title: fill(T.feedKp, { t: t }) });
    });
    return out;
  }

  // W5 (card 3, Chris 2026-11-15 «Στοιχεία + απόσπασμα»): what the
  // universal search, and so the Assistant and orOS Gate, see of a
  // document: its details and the first SNIPPET characters of its
  // text. A private document is left out whole (not even its type).
  var SNIPPET = 300;
  function snippet(text) {
    var s = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
    return s.length > SNIPPET ? s.slice(0, SNIPPET - 1) + "…" : s;
  }
  function label(n, lang) {
    if (typeof n === "string") return n;
    if (!isObj(n)) return "";
    var b = String(lang || "en").slice(0, 2);
    return n[b] || n.en || n.el || "";
  }
  function liveRow(raw, list, id) {
    var rows = isObj(raw) && Array.isArray(raw[list]) ? raw[list] : [], tombs = isObj(raw.tombs) ? raw.tombs : {};
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (isObj(r) && r.id === id) { var tb = Number(tombs[id]); return isFinite(tb) && tb >= Number(r.m) ? null : r; }
    }
    return null;
  }
  function typeName(raw, id, lang) {
    if (typeof id !== "string" || !id) return "";
    var own = liveRow(raw, "types", id), n = own ? label(own.n, lang) : "";
    return n || (table(lang).ty || {})[id] || S.en.ty[id] || "";
  }
  // snips(id) → the document's text (or ""), read by the caller.
  function searchHits(raw, lang, snips) {
    var T = table(lang), out = [];
    docs(raw).forEach(function (d) {
      if (isPrivate(raw, d) || isSensitive(d)) return;     // DOCS-ASK E2: «Sensitive» stays out of every AI too
      var head = [T.sDoc], ty = typeName(raw, d.ty, lang);
      if (ty) head.push(ty);
      if (okDate(d.d)) head.push(d.d);
      var co = typeof d.co === "string" ? liveRow(raw, "corr", d.co) : null, con = co ? label(co.n, lang) : "";
      var lines = [head.join(" · ")];
      if (con) lines.push(T.sFrom + ": " + con);
      var tags = (Array.isArray(d.tg) ? d.tg : []).map(function (id) { var g = liveRow(raw, "tags", id); return g ? label(g.n, lang) : ""; })
        .filter(Boolean);
      if (tags.length) lines.push(T.sTags + ": " + tags.join(", "));
      if (typeof d.amt === "number" && isFinite(d.amt)) lines.push(T.sAmt + ": " + d.amt + (typeof d.cur === "string" && d.cur ? " " + d.cur : ""));
      var dates = [];
      if (okDate(d.ex)) dates.push(T.sEx + ": " + d.ex);
      if (okDate(d.kp)) dates.push(T.sKp + ": " + d.kp);
      else if (d.kp === "forever") dates.push(T.sKp + ": " + T.sForever);
      if (dates.length) lines.push(dates.join(" · "));
      var p = typeof d.p === "string" ? d.p : "";
      if (p) lines.push(T.sFile + ": " + (p.indexOf("/internal/") === 0 ? p.slice(9) : p));
      var no = typeof d.no === "string" ? snippet(d.no) : "";
      if (no) lines.push(T.sNote + ": " + no);
      var tx = typeof snips === "function" ? snippet(snips(d.id) || "") : "";
      if (tx) lines.push(T.sText + ": " + tx);
      out.push({
        id: "doc:" + d.id, title: nameOf(raw, d, lang), text: lines.join("\n"),
        when: okDate(d.d) ? utc(d.d) : (Number(d.m) || 0), target: { doc: d.id }
      });
    });
    return out;
  }

  // TAGS-1 wave T3 (Chris 2026-11-17 «Ναι, μόνο τα ονόματα»): the tag
  // names of every disk item, for the universal search and so the
  // Assistant and orOS Gate. tagsRaw is the files-tags slice (TAGS v1),
  // raw the files-docs slice (the names). → { "/internal/…": [names] }.
  // A row counts at its last known path; a tag counts while its stamp
  // is positive and the tag itself is live. A document's file has its
  // document's tags; a private document's file gets none at all, not
  // even tags from rows of its own, and the Trash and Documents' texts
  // never show.
  function fileTags(tagsRaw, raw, lang) {
    var out = {}, priv = {}, MAXP = 2048;
    function okP(p) { return typeof p === "string" && p.length <= MAXP && p.indexOf("/internal/") === 0 && !/^\/internal\/\.(trash|docs)(\/|$)/.test(p); }
    function add(p, id) {
      var g = liveRow(raw, "tags", id), n = g ? label(g.n, lang) : "";
      if (!n) return;
      var l = out[p] || (out[p] = []);
      if (l.indexOf(n) === -1 && l.length < 20) l.push(n);
    }
    docs(raw).forEach(function (d) {
      if (!okP(d.p)) return;
      if (isPrivate(raw, d)) { priv[d.p] = true; return; }
      (Array.isArray(d.tg) ? d.tg : []).forEach(function (id) { if (typeof id === "string") add(d.p, id); });
    });
    var rows = isObj(tagsRaw) && Array.isArray(tagsRaw.files) ? tagsRaw.files : [];
    rows.slice(0, 22000).forEach(function (r) {
      if (!isObj(r) || !okP(r.p) || priv[r.p] || !isObj(r.t)) return;
      Object.keys(r.t).forEach(function (id) { if (/^tg-/.test(id) && Number(r.t[id]) > 0) add(r.p, id); });
    });
    Object.keys(priv).forEach(function (p) { delete out[p]; });
    return out;
  }

  function tagsWord(lang) { return table(lang).sTags; }

  function readPrefs(o) {
    var r = isObj(o) ? Number(o.remind) : 9;
    if (!isFinite(r) || Math.floor(r) !== r || r < -1 || r > 23) r = 9;
    return { remind: r };
  }

  var API = {
    VERSION: "1.3.0",
    notice: notice, renews: renews, warrantyMonths: warrantyMonths, addMonths: addMonths, noticeDate: noticeDate,
    warrantyEnd: warrantyEnd, garageSame: garageSame,
    KEY: KEY, PREFS_KEY: PREFS_KEY, NOTIFIED_KEY: NOTIFIED_KEY, STEPS: STEPS.slice(),
    docs: docs, isPrivate: isPrivate, isSensitive: isSensitive, nameOf: nameOf,
    alerts: alerts, toNotify: toNotify, nextNotified: nextNotified, alertLine: alertLine,
    feedRows: feedRows, readPrefs: readPrefs, dayDiff: dayDiff,
    SNIPPET: SNIPPET, snippet: snippet, searchHits: searchHits, fileTags: fileTags, tagsWord: tagsWord
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  if (root) root.OrosDocsDue = API;
})(typeof window !== "undefined" ? window : globalThis);
