// ============================================================
// orOS Maps — Today provider (transit wave T5, v1.0.0)
// Loaded by the shell (today/host.js) through apps.json "today",
// after transit-core.js. Read-only: reads the trip pinned in Public
// transport (device-local "oros-maps-trip", written by maps/transit.js
// with "Pin to Today" or "Go"), never writes. One row while the trip
// is ahead or under way: when to leave, the first ride and where it
// boards. Today's widgets (desktop, Android Today widget) show it like
// any row. A tap opens Maps on that trip's planner
// (__orosOpenAt("maps", { transit: { from, to } })).
// Sensitive work (ctx.strict): a plain line without the places.
// ============================================================
(function (root) {
  "use strict";
  var KEY = "oros-maps-trip";
  var W = {
    en: { leave: "Leave for {to}", ride: "{line} at {t} from {s}", trip: "A trip", arr: "arrive {t}" },
    el: { leave: "Φύγε για {to}", ride: "{line} στις {t} από {s}", trip: "Μια διαδρομή", arr: "άφιξη {t}" },
    de: { leave: "Losgehen nach {to}", ride: "{line} um {t} ab {s}", trip: "Eine Fahrt", arr: "Ankunft {t}" }
  };
  function words(lang) { return W[lang] || W.en; }
  function fill(s, v) { Object.keys(v).forEach(function (k) { s = s.split("{" + k + "}").join(String(v[k])); }); return s; }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function hm(ms) { var d = new Date(ms); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function ymd(ms) { var d = new Date(ms); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }

  var PROVIDER = {
    id: "maps",
    keys: [KEY],
    collect: function (ctx) {
      var X = root.OrosMapsTransit;
      if (!X || typeof X.normTrip !== "function") return [];
      var tr = X.normTrip(ctx.readJSON(KEY), ctx.now);
      if (!tr) return [];
      var w = words(ctx.lang);
      var strict = !!ctx.strict;
      var title = strict ? w.trip : fill(w.leave, { to: tr.to.name || "…" });
      var text = (tr.line && tr.board && !strict ? fill(w.ride, { line: tr.line, t: hm(tr.bt), s: tr.board }) + " · " : "") + fill(w.arr, { t: hm(tr.t1) });
      var row = { id: "trip", due: ymd(tr.t0), time: hm(tr.t0), end: hm(tr.t1) > hm(tr.t0) ? hm(tr.t1) : undefined,
        title: title, text: text, kind: "event" };
      if (!strict) row.target = { transit: { from: tr.from || { me: true }, to: tr.to } };
      return [row];
    },
    open: function (target, win) {
      if (typeof win.__orosOpenAt === "function") win.__orosOpenAt("maps", target && target.transit ? { transit: target.transit } : null);
    }
  };

  if (typeof module !== "undefined" && module.exports) module.exports = PROVIDER;
  if (root && root.document) {
    var list = root.orosTodayProviders = root.orosTodayProviders || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === PROVIDER.id) return;
    list.push(PROVIDER);
  }
})(typeof window !== "undefined" ? window : globalThis);
