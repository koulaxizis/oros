// ============================================================
// orOS Passwords — pmdue.js (v1.0.0): expiry dates outside the vault
// ------------------------------------------------------------
// PW-K4 (Passwords round 2, item 7). The vault is encrypted, so
// Calendar and Today cannot read it. Only when the person turns on
// "Expiry reminders in Calendar and Today" (Passwords › Settings,
// off by default, per device) does the unlocked Passwords app write
// oros-passwords-due on this device: { v: 1, at, rows: [{ id, k, d }] }
// with the entry's id, its kind and one expiry date, nothing else (no
// title, no number, no name). The key is never a sync slice, so it
// stays on this device; turning the setting off removes it. The
// Assistant and orOS Gate never read Passwords (NEVER_APPS), and the
// lines below say the kind only ("Passport expires in 12 days").
//
//   rowsOf(list, PK, now) the rows to write: every entry of the vault
//                         list with an expiry date (PmKinds.expiries).
//   alerts(raw, today)    rows from 60 days ahead to 7 days late,
//                         nearest first: [{ key, id, k, date, left }].
//   line(a, lang)         "Passport expires in 12 days" (EN/EL/DE).
//   feedRows(raw, lang)   Calendar: one all-day row per date
//                         [{ key, id, day, title }].
// Exposes window.OrosPassDue (browser) or module.exports (tests).
// ============================================================
(function (root) {
  "use strict";

  var VERSION = "1.0.0";
  var KEY = "oros-passwords-due";
  var AHEAD = 60, LATE = 7, MAX = 400;
  var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  var KINDS = ["card", "idcard", "passport", "license", "health", "member", "software", "identity"];

  var S = {
    en: {
      card: "Payment card", idcard: "ID card", passport: "Passport", license: "Driving licence",
      health: "Health insurance card", member: "Membership card", software: "Software licence", identity: "Document",
      exIn: "{t} expires in {n} days", ex1: "{t} expires tomorrow", ex0: "{t} expires today",
      exPast: "{t} expired {n} days ago", exPast1: "{t} expired yesterday", feed: "{t} expires"
    },
    el: {
      card: "Κάρτα πληρωμής", idcard: "Ταυτότητα", passport: "Διαβατήριο", license: "Δίπλωμα οδήγησης",
      health: "Κάρτα ασφάλισης υγείας", member: "Κάρτα μέλους", software: "Άδεια λογισμικού", identity: "Έγγραφο",
      exIn: "{t}: λήγει σε {n} μέρες", ex1: "{t}: λήγει αύριο", ex0: "{t}: λήγει σήμερα",
      exPast: "{t}: έληξε πριν από {n} μέρες", exPast1: "{t}: έληξε χθες", feed: "{t}: λήξη"
    },
    de: {
      card: "Zahlungskarte", idcard: "Personalausweis", passport: "Reisepass", license: "Führerschein",
      health: "Krankenversicherungskarte", member: "Kundenkarte", software: "Softwarelizenz", identity: "Dokument",
      exIn: "{t} läuft in {n} Tagen ab", ex1: "{t} läuft morgen ab", ex0: "{t} läuft heute ab",
      exPast: "{t} ist vor {n} Tagen abgelaufen", exPast1: "{t} ist gestern abgelaufen", feed: "{t} läuft ab"
    }
  };

  function words(lang) { return S[lang] || S[String(lang || "").slice(0, 2)] || S.en; }
  function fmt(s, o) { return s.replace(/\{(\w+)\}/g, function (m, k) { return o[k] !== undefined ? o[k] : m; }); }
  function dayNum(s) {
    var m = DATE_RE.exec(s || "");
    return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000) : NaN;
  }
  function ymd(ms) {
    var d = new Date(ms);
    return d.getFullYear() + "-" + (d.getMonth() < 9 ? "0" : "") + (d.getMonth() + 1) + "-" + (d.getDate() < 10 ? "0" : "") + d.getDate();
  }

  // The rows to write from the decrypted list. PK = PmKinds.
  function rowsOf(list, PK, now) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (e) {
      if (!e || typeof e.id !== "string" || out.length >= MAX) return;
      var k = PK.kindOf(e);
      if (KINDS.indexOf(k) < 0) return;
      var seen = {};
      (PK.expiries(e) || []).forEach(function (x) {
        var d = x && x.date;
        if (!DATE_RE.test(d || "") || seen[d] || out.length >= MAX) return;
        seen[d] = 1;
        // an identity holds several documents: the field says which
        var kk = k === "identity" ? (/^pass/.test(x.key) ? "passport" : /^lic/.test(x.key) ? "license" : /^id/.test(x.key) ? "idcard" : "identity") : k;
        out.push({ id: e.id, k: kk, d: d });
      });
    });
    out.sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : 0; });
    return { v: 1, at: now || Date.now(), rows: out };
  }

  function clean(raw) {
    if (!raw || raw.v !== 1 || !Array.isArray(raw.rows)) return [];
    return raw.rows.filter(function (r) {
      return r && typeof r.id === "string" && r.id.length <= 80 && typeof r.k === "string" && S.en[r.k] && DATE_RE.test(r.d || "");
    }).slice(0, MAX);
  }

  function alerts(raw, today) {
    var t0 = dayNum(today || ymd(Date.now())), out = [];
    clean(raw).forEach(function (r) {
      var left = dayNum(r.d) - t0;
      if (left > AHEAD || left < -LATE) return;
      out.push({ key: "pw-" + r.id + "-" + r.d, id: r.id, k: r.k, date: r.d, left: left });
    });
    out.sort(function (a, b) { return a.left - b.left; });
    return out;
  }

  function line(a, lang) {
    var W = words(lang), t = W[a.k] || W.identity, n = a.left;
    if (n > 1) return fmt(W.exIn, { t: t, n: n });
    if (n === 1) return fmt(W.ex1, { t: t });
    if (n === 0) return fmt(W.ex0, { t: t });
    if (n === -1) return fmt(W.exPast1, { t: t });
    return fmt(W.exPast, { t: t, n: -n });
  }

  function feedRows(raw, lang) {
    var W = words(lang);
    return clean(raw).map(function (r) {
      return { key: r.id + "-" + r.d, id: r.id, day: r.d, title: fmt(W.feed, { t: W[r.k] || W.identity }) };
    });
  }

  var api = { VERSION: VERSION, KEY: KEY, AHEAD: AHEAD, LATE: LATE, rowsOf: rowsOf, alerts: alerts, line: line, feedRows: feedRows };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root && root.document) root.OrosPassDue = api;
})(typeof window !== "undefined" ? window : globalThis);
