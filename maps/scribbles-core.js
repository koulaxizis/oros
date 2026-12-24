// ============================================================
// orOS Maps — scribbles-core.js (maps wave E7, v1.0.0). Pure
// functions, no DOM, no network: Node-tested in
// tests/maps-scribbles.test.js.
//
// Scribbles, as in Every Door: lines and short texts drawn on the map
// while surveying ("3 shops here", a missing path), kept for yourself
// until you map them. They never go to OpenStreetMap. Synced slice
// "mapsscrib": { ver: 1, items: { id: item }, tombs: { id: m } },
// last writer wins per item, a deletion is a tomb.
//   item = { id, m, dev, k: "line" | "text", pts: [[lat, lon]…], text?, c }
//
// API: window.OrosMapsScribbles (module.exports in Node).
// ============================================================
(function (root) {
  "use strict";

  var VER = "1.0.0";
  var LIM = { items: 500, tombs: 2000, pts: 400, text: 120 };
  var COLORS = ["#ff2bd6", "#ffd400", "#00d1ff", "#ff6b00"];
  var ID_RE = /^[a-z0-9]{6,40}$/, DEV_RE = /^[a-z0-9]{4,40}$/;

  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function okM(v) { return isNum(v) && v >= 0 && v <= 8.64e15 && Math.floor(v) === v; }
  function okLL(p) { return Array.isArray(p) && isNum(p[0]) && isNum(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180; }
  function r6(v) { return Math.round(v * 1e6) / 1e6; }
  function cleanText(s) {
    return typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, LIM.text) : "";
  }

  // Fewer points for a drawn line: drop points closer than `minM` metres
  // to the last kept one, keep the ends, at most LIM.pts.
  function thin(pts, minM) {
    var out = [], d2 = Math.pow((minM || 2) / 111320, 2);
    (pts || []).forEach(function (p, i, a) {
      if (!okLL(p)) return;
      var q = out[out.length - 1];
      if (q && i < a.length - 1) {
        var dx = (p[1] - q[1]) * Math.cos(p[0] * Math.PI / 180), dy = p[0] - q[0];
        if (dx * dx + dy * dy < d2) return;
      }
      out.push([r6(p[0]), r6(p[1])]);
    });
    if (out.length > LIM.pts) {
      var step = out.length / LIM.pts, o2 = [];
      for (var i = 0; i < LIM.pts - 1; i++) o2.push(out[Math.floor(i * step)]);
      o2.push(out[out.length - 1]);
      out = o2;
    }
    return out;
  }

  function normItem(x) {
    if (!x || typeof x !== "object" || !ID_RE.test(x.id || "") || !okM(x.m) || !DEV_RE.test(x.dev || "")) return null;
    var o = { id: x.id, m: x.m, dev: x.dev, k: x.k === "text" ? "text" : "line" };
    var pts = (Array.isArray(x.pts) ? x.pts : []).filter(okLL).slice(0, LIM.pts).map(function (p) { return [r6(p[0]), r6(p[1])]; });
    if (o.k === "line" && pts.length < 2) return null;
    if (o.k === "text") {
      o.text = cleanText(x.text);
      if (!o.text || !pts.length) return null;
      pts = pts.slice(0, 1);
    }
    o.pts = pts;
    o.c = COLORS.indexOf(x.c) >= 0 ? x.c : COLORS[0];
    return o;
  }
  function normalize(d) {
    var out = { ver: 1, items: {}, tombs: {} };
    if (!d || typeof d !== "object") return out;
    var t = d.tombs && typeof d.tombs === "object" ? d.tombs : {};
    var tids = Object.keys(t).filter(function (id) { return ID_RE.test(id) && okM(t[id]); })
      .sort(function (a, b) { return t[b] - t[a] || (a < b ? -1 : 1); }).slice(0, LIM.tombs);
    tids.sort().forEach(function (id) { out.tombs[id] = t[id]; });
    var it = {}, src = d.items && typeof d.items === "object" ? d.items : {};
    Object.keys(src).forEach(function (k) {
      var x = normItem(src[k]);
      if (!x || x.id !== k) return;
      if (out.tombs[k] !== undefined && out.tombs[k] >= x.m) return;
      it[k] = x;
    });
    Object.keys(it).sort(function (a, b) { return it[b].m - it[a].m || (a < b ? -1 : 1); })
      .slice(0, LIM.items).sort().forEach(function (id) { out.items[id] = it[id]; });
    return out;
  }
  function canon(x) { return JSON.stringify(x); }
  function merge(A, B) {
    var a = normalize(A), b = normalize(B), items = {}, tombs = {};
    [a.tombs, b.tombs].forEach(function (t) { Object.keys(t).forEach(function (id) { tombs[id] = Math.max(tombs[id] || 0, t[id]); }); });
    [a.items, b.items].forEach(function (s) {
      Object.keys(s).forEach(function (id) {
        var x = items[id], y = s[id];
        items[id] = !x ? y : (y.m !== x.m ? (y.m > x.m ? y : x) : (canon(y) >= canon(x) ? y : x));
      });
    });
    return normalize({ items: items, tombs: tombs });
  }
  // Remove one item: a tomb newer than it (m = max(now, item.m + 1)).
  function drop(d, id, now) {
    var x = normalize(d);
    var it = x.items[id];
    if (!it) return x;
    delete x.items[id];
    x.tombs[id] = Math.max(isNum(now) ? Math.floor(now) : Date.now(), it.m + 1);
    return normalize(x);
  }

  var API = { VER: VER, LIM: LIM, COLORS: COLORS, thin: thin, normItem: normItem, normalize: normalize, merge: merge, drop: drop };
  if (typeof module === "object" && module.exports) module.exports = API;
  else root.OrosMapsScribbles = API;
})(typeof window !== "undefined" ? window : this);
