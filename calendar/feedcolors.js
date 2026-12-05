// ============================================================
// orOS Calendar: colours of the app feed labels (CAL-FCOL)
// Pure helpers: no DOM, no storage.
//
// The feed labels (Birthdays, To-Do, Holidays, ...) are constants in
// calendar.js and never travel in the synced blob. The colour the
// person picks for one does, in its own slice "calfcol" (key
// oros-calendar-fcol; own slice because older Calendars rebuild the
// "calendar" blob and would drop an extra field there):
//   { rows: [ { id: "lbl-feed-…", color: "#rrggbb" | "", mtime } ] }
//   color ""  = back to the feed's own colour (the row stays, so the
//               reset reaches every device: newer wins, no tombstone).
//
//   sanitize(x, ids, colors, strict) → clean row | null
//                                      (strict: no mtime → null, for merge)
//   merge(a, b, ids, colors)         → rows sorted by id, newer wins,
//                                      equal mtimes by JSON (deterministic)
//   mergeData(a, b, ids, colors)     → { rows } for the slice; merge(x, null)
//                                      is the canonical form (R26)
//   colorOf(rows, id, def)           → the colour to draw
//   set(rows, id, color, def, now)   → new rows ("" or def = reset)
// ============================================================
(function (root) {
  "use strict";

  function has(list, v) { return Array.isArray(list) && list.indexOf(v) !== -1; }

  function sanitize(x, ids, colors, strict) {
    if (!x || typeof x !== "object") return null;
    if (typeof x.id !== "string" || !has(ids, x.id)) return null;
    if (x.color !== "" && !has(colors, x.color)) return null;
    var okTime = typeof x.mtime === "number" && isFinite(x.mtime);
    if (strict && !okTime) return null;
    return { id: x.id, color: x.color, mtime: okTime ? x.mtime : 0 };
  }

  function merge(a, b, ids, colors) {
    var by = {};
    [a, b].forEach(function (side) {
      (Array.isArray(side) ? side : []).forEach(function (x0) {
        var x = sanitize(x0, ids, colors, true);
        if (!x) return;
        var cur = by[x.id];
        if (!cur || x.mtime > cur.mtime ||
            (x.mtime === cur.mtime && JSON.stringify(x) < JSON.stringify(cur))) by[x.id] = x;
      });
    });
    return Object.keys(by).sort().map(function (id) { return by[id]; });
  }

  function mergeData(a, b, ids, colors) {
    return { rows: merge(a && a.rows, b && b.rows, ids, colors) };
  }

  function colorOf(rows, id, def) {
    for (var i = 0; i < (rows || []).length; i++) {
      if (rows[i].id === id) return rows[i].color || def;
    }
    return def;
  }

  function set(rows, id, color, def, now) {
    var out = (rows || []).filter(function (x) { return x.id !== id; });
    var had = (rows || []).some(function (x) { return x.id === id; });
    var c = color === def ? "" : color;
    // Never picked and back to its own colour: nothing to sync.
    if (c === "" && !had) return out;
    out.push({ id: id, color: c, mtime: now });
    return out.sort(function (p, q) { return p.id < q.id ? -1 : 1; });
  }

  var api = { KEY: "oros-calendar-fcol", SLICE: "calfcol",
              sanitize: sanitize, merge: merge, mergeData: mergeData, colorOf: colorOf, set: set };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.OrosCalFeedColors = api;
})(typeof window !== "undefined" ? window : null);
