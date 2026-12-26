// ============================================================
// orOS Passwords — Today provider (v1.0.0, PW-K4)
// Loaded by the shell (today/host.js) through apps.json "today",
// after passwords/pmdue.js. Read-only: reads the device-local
// oros-passwords-due list that Passwords writes only when the person
// turned on "Expiry reminders in Calendar and Today"; without it there
// are no rows. A row says the kind and the date only ("Passport
// expires in 12 days"), never a title or a number. Documents that
// expire within the Today horizon are tasks (late up to 7 days).
// The Assistant and orOS Gate never read it (today/host.js agenda
// leaves Passwords out, like their NEVER lists). Opens Passwords.
// ============================================================
(function (root) {
  "use strict";
  var KEY = "oros-passwords-due";
  // PW-YEAR (study Wave E): a year after the last Security check on this
  // device (oros-passwords-checked { v, at }, a time only) Today says it
  // once, as a task, and the morning notice carries it; opening the
  // Security check starts the next year.
  var CHECKED = "oros-passwords-checked", YEAR_DAYS = 365;
  var S = {
    en: { year: "Time for the yearly password check" },
    el: { year: "Ώρα για τον ετήσιο έλεγχο των κωδικών" }
  };
  function ymd(ms) {
    var d = new Date(ms), p = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }
  function yearRow(raw, today, lang) {
    if (!raw || typeof raw.at !== "number" || !(raw.at > 0)) return null;
    var due = ymd(raw.at + YEAR_DAYS * 86400000);
    if (!(typeof today === "string" && due <= today)) return null;
    return { id: "pw-year", due: due, title: S[lang === "el" ? "el" : "en"].year, kind: "task", target: { check: true } };
  }

  var PROVIDER = {
    id: "passwords",
    keys: [KEY, CHECKED],
    yearRow: yearRow,
    collect: function (ctx) {
      var D = root.OrosPassDue, raw = ctx.readJSON(KEY), out = [];
      var yr = yearRow(ctx.readJSON(CHECKED), ctx.today, ctx.lang);
      if (yr) out.push(yr);
      if (!D || !raw) return out;
      D.alerts(raw, ctx.today).forEach(function (a) {
        if (a.left > ctx.horizon) return;
        out.push({ id: a.key, due: a.date, title: D.line(a, ctx.lang), kind: "task", target: { entry: a.id } });
      });
      return out;
    },
    open: function (target, win) {
      if (typeof win.__orosOpenAt === "function") win.__orosOpenAt("passwords", target && target.check === true ? { check: true } : {});
    }
  };

  if (typeof module !== "undefined" && module.exports) module.exports = PROVIDER;
  if (root && root.document) {
    var list = root.orosTodayProviders = root.orosTodayProviders || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === PROVIDER.id) return;
    list.push(PROVIDER);
  }
})(typeof window !== "undefined" ? window : globalThis);
