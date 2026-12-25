// ============================================================
// orOS Maps — trace-core.js (maps wave E5, experimental, v1.0.0)
//
// Pure helpers for drawing a NEW line or area for OpenStreetMap
// (trace.js is the sheet; poi.js keeps and uploads it as a waiting
// change of the "mapsedits" slice: untagged nodes + one tagged way).
// Only new shapes: nothing here changes or joins existing ways.
// API: window.OrosMapsTrace (module.exports in Node).
// ============================================================
(function () {
  "use strict";
  var VER = "1.0.0";
  var MAX = 200;              // points in one shape (poi-core LIM.pts)
  // The kinds offered: things that usually stand on their own, so an
  // unconnected new way is still useful (no roads for cars).
  var SHAPES = [
    { id: "footway", shp: "line", tags: { highway: "footway" } },
    { id: "path", shp: "line", tags: { highway: "path" } },
    { id: "track", shp: "line", tags: { highway: "track" } },
    { id: "steps", shp: "line", tags: { highway: "steps" } },
    { id: "fence", shp: "line", tags: { barrier: "fence" } },
    { id: "wall", shp: "line", tags: { barrier: "wall" } },
    { id: "hedge", shp: "line", tags: { barrier: "hedge" } },
    { id: "tree_row", shp: "line", tags: { natural: "tree_row" } },
    { id: "building", shp: "area", tags: { building: "yes" } },
    { id: "parking", shp: "area", tags: { amenity: "parking" } },
    { id: "playground", shp: "area", tags: { leisure: "playground" } },
    { id: "pitch", shp: "area", tags: { leisure: "pitch" } },
    { id: "park", shp: "area", tags: { leisure: "park" } },
    { id: "garden", shp: "area", tags: { leisure: "garden" } },
    { id: "grass", shp: "area", tags: { landuse: "grass" } },
    { id: "wood", shp: "area", tags: { natural: "wood" } },
    { id: "water", shp: "area", tags: { natural: "water" } }
  ];
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function shape(id) { for (var i = 0; i < SHAPES.length; i++) if (SHAPES[i].id === id) return SHAPES[i]; return null; }
  function tagsFor(id, name) {
    var s = shape(id);
    if (!s) return null;
    var o = {};
    Object.keys(s.tags).forEach(function (k) { o[k] = s.tags[k]; });
    name = String(name || "").replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim().slice(0, 255);
    if (name) o.name = name;
    return o;
  }
  // metres between two [lat, lon]
  function dist(a, b) {
    var R = 6371000, r = Math.PI / 180;
    var dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function length(pts, closed) {
    var m = 0;
    for (var i = 1; i < pts.length; i++) m += dist(pts[i - 1], pts[i]);
    if (closed && pts.length > 2) m += dist(pts[pts.length - 1], pts[0]);
    return m;
  }
  // local metres (equirectangular around the first point): enough for a shape
  function local(pts) {
    var r = Math.PI / 180, R = 6371000, c = Math.cos(pts[0][0] * r);
    return pts.map(function (q) { return [(q[1] - pts[0][1]) * r * R * c, (q[0] - pts[0][0]) * r * R]; });
  }
  function area(pts) {
    if (pts.length < 3) return 0;
    var p = local(pts), a = 0;
    for (var i = 0; i < p.length; i++) {
      var j = (i + 1) % p.length;
      a += p[i][0] * p[j][1] - p[j][0] * p[i][1];
    }
    return Math.abs(a) / 2;
  }
  function cross(a, b, c, d) {
    function o(p, q, r) { var v = (q[1] - p[1]) * (r[0] - q[0]) - (q[0] - p[0]) * (r[1] - q[1]); return v > 1e-9 ? 1 : v < -1e-9 ? -1 : 0; }
    var o1 = o(a, b, c), o2 = o(a, b, d), o3 = o(c, d, a), o4 = o(c, d, b);
    return o1 !== o2 && o3 !== o4 && o1 && o2 && o3 && o4;
  }
  // Does the line (or the closed area) cross itself?
  function crosses(pts, closed) {
    if (pts.length < 4) return false;
    var p = local(pts), segs = [];
    for (var i = 1; i < p.length; i++) segs.push([p[i - 1], p[i], i - 1]);
    if (closed) segs.push([p[p.length - 1], p[0], p.length - 1]);
    for (var a = 0; a < segs.length; a++) {
      for (var b = a + 2; b < segs.length; b++) {
        if (closed && a === 0 && b === segs.length - 1) continue;    // they share the first point
        if (cross(segs[a][0], segs[a][1], segs[b][0], segs[b][1])) return true;
      }
    }
    return false;
  }
  // "" when the shape can be saved, else why not: few | many | cross | tiny
  function check(shp, pts) {
    if (!Array.isArray(pts) || pts.some(function (q) { return !Array.isArray(q) || !isNum(q[0]) || !isNum(q[1]); })) return "few";
    if (pts.length < (shp === "area" ? 3 : 2)) return "few";
    if (pts.length > MAX) return "many";
    if (crosses(pts, shp === "area")) return "cross";
    if (shp === "area" ? area(pts) < 1 : length(pts) < 1) return "tiny";
    return "";
  }

  var API = { VER: VER, MAX: MAX, SHAPES: SHAPES, shape: shape, tagsFor: tagsFor, dist: dist, length: length, area: area, crosses: crosses, check: check };
  if (typeof module === "object" && module.exports) module.exports = API;
  if (typeof window !== "undefined") window.OrosMapsTrace = API;
})();
