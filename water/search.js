// ============================================================
// orOS Water — universal search provider (v1.0.0)
// Loaded by the shell on a menu search (apps.json "search"; off
// until the owner turns it on, "searchOff") and by orOS Gate / the
// Assistant for the apps the owner lets them read (MAIL-GATE M5,
// Chris 2026-12-08: Water is one of the personal apps, read only).
// Read-only: reads oros-water-data, never writes.
// One hit per day with drinks (the newest 400 days): title
// "Water · YYYY-MM-DD", text the amount drunk, the day's goal,
// whether it was met and how many drinks; `when` = that day's noon.
// Opens Water through the generic deep link (target { day }).
// ============================================================
(function (root) {
  "use strict";
  var KEY = "oros-water-data", DAYS = 400, GOAL = 2000;
  var S = {
    en: { "search.name": "Water", "search.line": "{a} ml of {g} ml", "search.met": "goal met", "search.left": "{n} ml to go", "search.drinks": "{n} drinks" },
    el: { "search.name": "Νερό", "search.line": "{a} ml από {g} ml", "search.met": "ο στόχος έγινε", "search.left": "μένουν {n} ml", "search.drinks": "{n} ποτά" }
  };
  // A pack language (German…) shows the "water" pack's line when the shell has it, else English (= habits/search.js).
  function strs(lang) {
    var I = root && root.orosI18n;
    return S[lang] || (I && lang && typeof I.table === "function" ? I.table(S, "water", lang) : S.en) || S.en;
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function dayOf(ts) { var d = new Date(ts); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function fill(s, o) { return s.replace(/\{(\w+)\}/g, function (m, k) { return o[k] !== undefined ? String(o[k]) : m; }); }
  // The goal in force on a day (= core.js goalFor): the latest set on
  // or before it, else the first one, else 2000 ml.
  function goalFor(goals, key) {
    var pick = null;
    for (var i = 0; i < goals.length; i++) { if (goals[i].id <= key) pick = goals[i]; else break; }
    if (!pick && goals.length) pick = goals[0];
    return pick ? pick.ml : GOAL;
  }
  function days(d) {
    var sips = d && Array.isArray(d.sips) ? d.sips : [], per = {};
    sips.forEach(function (s) {
      if (!s || s.del || typeof s.ts !== "number" || !isFinite(s.ts) || typeof s.ml !== "number" || !(s.ml > 0)) return;
      var k = dayOf(s.ts), c = per[k] || (per[k] = { ml: 0, n: 0 });
      c.ml += Math.round(s.ml); c.n++;
    });
    var goals = (d && Array.isArray(d.goals) ? d.goals : []).filter(function (g) { return g && typeof g.id === "string" && typeof g.ml === "number"; })
      .sort(function (x, y) { return x.id < y.id ? -1 : x.id > y.id ? 1 : 0; });
    return Object.keys(per).sort().reverse().slice(0, DAYS).map(function (k) {
      return { day: k, ml: per[k].ml, n: per[k].n, goal: goalFor(goals, k) };
    });
  }
  var PROVIDER = {
    id: "water",
    keys: [KEY],
    days: days,
    search: function (ctx) {
      var L = strs(ctx && ctx.lang), d = ctx.readJSON(KEY);
      return days(d).map(function (x) {
        var p = x.day.split("-");
        return {
          id: x.day,
          title: L["search.name"] + " · " + x.day,
          text: [fill(L["search.line"], { a: x.ml, g: x.goal }), x.ml >= x.goal ? L["search.met"] : fill(L["search.left"], { n: x.goal - x.ml }), fill(L["search.drinks"], { n: x.n })].join(" · "),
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
