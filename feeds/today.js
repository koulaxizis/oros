// ============================================================
// orOS Reader — Today provider (v1.0.0, READER-R6)
// Loaded by the shell (today/host.js) through apps.json "today".
// Read-only, counts only: "12 unread in Reader", "3 in Read later" and
// one line per watched-words list with new articles. The counts are
// the ones Reader wrote on this device the last time it counted
// (device-local "oros-feeds-today", feeds.js todaySummary), so the line
// says when that was; a summary older than three days shows nothing.
// No network, no article title. A line opens Reader at that list
// (__orosOpenAt("feeds", { view })).
// ============================================================
(function (root) {
  "use strict";
  var KEY = "oros-feeds-today";
  var OLD = 3 * 24 * 3600 * 1000;
  var RULE_RE = /^r[a-z0-9]{6,24}$/;
  var TXT = {
    en: { "unread.one": "1 unread article in Reader", "unread.many": "{n} unread articles in Reader",
          "later.one": "1 article in Read later", "later.many": "{n} articles in Read later",
          "list": "{name}: {n} new", "at": "as of {t}" },
    el: { "unread.one": "1 αδιάβαστο άρθρο στον Αναγνώστη", "unread.many": "{n} αδιάβαστα άρθρα στον Αναγνώστη",
          "later.one": "1 άρθρο για αργότερα", "later.many": "{n} άρθρα για αργότερα",
          "list": "{name}: {n} νέα", "at": "στις {t}" }
  };
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function num(v) { return typeof v === "number" && isFinite(v) && v > 0 ? Math.min(Math.floor(v), 99999) : 0; }

  // Pure (tests): the stored summary → rows.
  function rows(s, today, now, lang) {
    var I = typeof window !== "undefined" && window.orosI18n;
    if (I && lang && !TXT[lang]) I.table(TXT, "feeds", lang);
    var w = TXT[lang] || TXT.en, out = [];
    if (!s || typeof s !== "object" || s.v !== 1 || typeof s.at !== "number" || !(now - s.at < OLD) || s.at > now + 60000) return out;
    var d = new Date(s.at), at = w.at.replace("{t}", pad2(d.getHours()) + ":" + pad2(d.getMinutes()));
    function n2(k, n) { return w[k + (n === 1 ? ".one" : ".many")].replace("{n}", n); }
    var u = num(s.unread), l = num(s.later);
    if (u) out.push({ id: "unread", due: today, title: n2("unread", u), text: at, kind: "info", target: { view: "all" } });
    if (l) out.push({ id: "later", due: today, title: n2("later", l), text: "", kind: "info", target: { view: "later" } });
    (Array.isArray(s.lists) ? s.lists : []).slice(0, 5).forEach(function (x) {
      if (!x || typeof x.id !== "string" || !RULE_RE.test(x.id) || typeof x.name !== "string" || !num(x.n)) return;
      out.push({ id: "w-" + x.id, due: today, title: w.list.replace("{name}", x.name.slice(0, 60)).replace("{n}", num(x.n)),
                 text: "", kind: "info", target: { view: "r:" + x.id } });
    });
    return out;
  }

  var PROVIDER = {
    id: "feeds",
    keys: [KEY],
    collect: function (ctx) { return rows(ctx.readJSON(KEY), ctx.today, ctx.now, ctx.lang); }
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = PROVIDER;
    module.exports.rows = rows;
  }
  if (root && root.document) {
    var list = root.orosTodayProviders = root.orosTodayProviders || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === PROVIDER.id) return;
    list.push(PROVIDER);
  }
})(typeof window !== "undefined" ? window : globalThis);
