// ============================================================
// orOS Micro-Zen — universal search provider (v1.0.0)
// Loaded by the shell on a menu search (apps.json "search"; off
// until the owner turns it on, "searchOff") and by orOS Gate / the
// Assistant for the apps the owner lets them read (MAIL-GATE M5,
// Chris 2026-12-08: Micro-Zen is one of the personal apps, read only).
// Read-only: reads oros-zen-data, never writes.
// One hit per day with a finished session (the newest 400 days), all
// devices summed as zen.js dayTotals does (rows older than the reset
// stamp br left out): title "Micro-Zen · YYYY-MM-DD", text the
// sessions, minutes and breaths; `when` = that day's noon.
// ============================================================
(function (root) {
  "use strict";
  var KEY = "oros-zen-data", DAYS = 400, DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
  var S = {
    en: { "search.name": "Micro-Zen", "search.line": "{s} sessions · {m} min · {b} breaths" },
    el: { "search.name": "Μίκρο-Ζεν", "search.line": "{s} συνεδρίες · {m} λεπτά · {b} αναπνοές" }
  };
  // A pack language (German…) shows the "zen" pack's line when the shell has it, else English (= habits/search.js).
  function strs(lang) {
    var I = root && root.orosI18n;
    return S[lang] || (I && lang && typeof I.table === "function" ? I.table(S, "zen", lang) : S.en) || S.en;
  }
  function int(v) { return typeof v === "number" && isFinite(v) && v >= 0 ? Math.floor(v) : 0; }
  // { day: [sessions, seconds, breaths] }: per device the larger of each
  // counter is already its own; devices add up (= zen.js dayTotals)
  function totals(d) {
    var out = {}, br = d && typeof d.br === "number" ? d.br : 0, rows = d && d.rows && typeof d.rows === "object" ? d.rows : {};
    Object.keys(rows).forEach(function (id) {
      var r = rows[id];
      if (!r || typeof r.b !== "number" || r.b < br || !r.d || typeof r.d !== "object") return;
      Object.keys(r.d).forEach(function (k) {
        var c = r.d[k];
        if (!DAY_RE.test(k) || !Array.isArray(c) || c.length !== 3) return;
        var o = out[k] || (out[k] = [0, 0, 0]);
        o[0] += int(c[0]); o[1] += int(c[1]); o[2] += int(c[2]);
      });
    });
    return out;
  }
  function days(d) {
    var t = totals(d);
    return Object.keys(t).filter(function (k) { return t[k][0] > 0; }).sort().reverse().slice(0, DAYS)
      .map(function (k) { return { day: k, sessions: t[k][0], sec: t[k][1], breaths: t[k][2] }; });
  }
  var PROVIDER = {
    id: "zen",
    keys: [KEY],
    days: days,
    search: function (ctx) {
      var L = strs(ctx && ctx.lang);
      return days(ctx.readJSON(KEY)).map(function (x) {
        var p = x.day.split("-");
        return {
          id: x.day,
          title: L["search.name"] + " · " + x.day,
          text: L["search.line"].replace("{s}", x.sessions).replace("{m}", Math.round(x.sec / 60)).replace("{b}", x.breaths),
          when: new Date(+p[0], +p[1] - 1, +p[2], 12).getTime(),
          target: { day: x.day }
        };
      });
    }
  };
  if (typeof module !== "undefined" && module.exports) module.exports = PROVIDER;
  if (root && root.document) {
    var list = root.orosSearchProviders = root.orosSearchProviders || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === PROVIDER.id) return;
    list.push(PROVIDER);
  }
})(typeof window !== "undefined" ? window : globalThis);
