// ============================================================
// orOS Maps — terrain-core.js (contour lines and hill shading, maps
// transit wave T8, v1.0.0). Pure functions, no DOM, no network:
// Node-tested in tests/maps-terrain.test.js.
//
//   - Elevation tiles in the Terrarium encoding (the open AWS / Mapzen
//     terrain tiles: height = R·256 + G + B/256 − 32768 metres).
//   - Hill shading of a tile (light from the north-west, 45° high).
//   - Contour lines by marching squares, the interval chosen by zoom,
//     every fifth line an index line with its height.
//   - Which elevation tiles a box needs (z 8–12), and their count.
//   - The source tile and the part of it for a map tile above z 12.
//
// API: window.OrosMapsTerrain (module.exports in Node).
// ============================================================
(function (root) {
  "use strict";

  var VER = "1.0.0";
  var DEM_MIN = 8, DEM_MAX = 12;           // what a terrain pack keeps
  var MAX_TILES = 4000;                     // per pack
  var R = 6378137;

  // ---------- Terrarium ----------
  //   rgba: Uint8ClampedArray (w·h·4) → Float32Array of metres
  function decodeTerrarium(rgba, w, h) {
    var n = w * h, out = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var o = i * 4;
      out[i] = rgba[o] * 256 + rgba[o + 1] + rgba[o + 2] / 256 - 32768;
    }
    return out;
  }
  // Metres one pixel spans at a tile's middle latitude.
  function metersPerPixel(z, y, size) {
    var n = Math.PI - 2 * Math.PI * (y + 0.5) / Math.pow(2, z);
    var lat = Math.atan(Math.sinh(n));
    return 2 * Math.PI * R * Math.cos(lat) / (Math.pow(2, z) * (size || 256));
  }

  // ---------- hill shading ----------
  //   → Uint8ClampedArray of alpha (0 lit … 255 dark), w·h; the edge
  //   pixels reuse their neighbours. exag: vertical exaggeration.
  function hillshade(el, w, h, mpp, exag) {
    var out = new Uint8ClampedArray(w * h);
    var az = 315 * Math.PI / 180, alt = 45 * Math.PI / 180, ex = exag || 1.5;
    var zen = Math.PI / 2 - alt;
    var lx = -Math.cos(alt) * Math.sin(2 * Math.PI - az), ly = -Math.cos(alt) * Math.cos(2 * Math.PI - az), lz = Math.sin(alt);
    function at(x, y) { x = x < 0 ? 0 : x >= w ? w - 1 : x; y = y < 0 ? 0 : y >= h ? h - 1 : y; return el[y * w + x]; }
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var dzdx = ((at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1))) / (8 * mpp) * ex;
        var dzdy = ((at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1))) / (8 * mpp) * ex;
        // surface normal (-dzdx, -dzdy, 1) against the light from the north-west (y grows southward)
        var lit = (-dzdx * lx - dzdy * ly + lz) / Math.sqrt(dzdx * dzdx + dzdy * dzdy + 1);
        // flat ground (lit = cos 45°) stays clear; shade only what faces away
        var a = (Math.cos(zen) - lit) * 330;
        out[y * w + x] = a <= 0 ? 0 : a >= 200 ? 200 : a;
      }
    }
    return out;
  }

  // ---------- contours ----------
  function intervalFor(z) { return z <= 10 ? 200 : z === 11 ? 100 : z === 12 ? 50 : z === 13 ? 20 : 10; }
  //   → [{ h, index, segs: [x1, y1, x2, y2, …] }] in pixel units
  function contours(el, w, h, step) {
    var lo = Infinity, hi = -Infinity;
    for (var i = 0; i < el.length; i++) { var v = el[i]; if (v > -1000) { if (v < lo) lo = v; if (v > hi) hi = v; } }
    if (!(hi > lo) || !(step > 0)) return [];
    var out = [], first = Math.ceil(lo / step) * step;
    for (var lv = first; lv <= hi && out.length < 400; lv += step) {
      if (lv <= 0) continue;                            // the coast and the sea floor are not drawn
      var segs = [];
      for (var y = 0; y < h - 1; y++) {
        for (var x = 0; x < w - 1; x++) {
          var a = el[y * w + x], b = el[y * w + x + 1], c = el[(y + 1) * w + x + 1], d = el[(y + 1) * w + x];
          var k = (a >= lv ? 8 : 0) | (b >= lv ? 4 : 0) | (c >= lv ? 2 : 0) | (d >= lv ? 1 : 0);
          if (k === 0 || k === 15) continue;
          // edge points: top (a-b), right (b-c), bottom (d-c), left (a-d)
          var T = [x + f(a, b, lv), y], Rr = [x + 1, y + f(b, c, lv)], B = [x + f(d, c, lv), y + 1], Lf = [x, y + f(a, d, lv)];
          var pairs = CASES[k];
          for (var p = 0; p < pairs.length; p += 2) {
            var P = pick(pairs[p], T, Rr, B, Lf), Q = pick(pairs[p + 1], T, Rr, B, Lf);
            segs.push(P[0], P[1], Q[0], Q[1]);
          }
        }
      }
      if (segs.length) out.push({ h: lv, index: Math.round(lv / step) % 5 === 0, segs: segs });
    }
    return out;
  }
  function f(a, b, lv) { return a === b ? 0.5 : (lv - a) / (b - a); }
  function pick(e, T, Rr, B, Lf) { return e === 0 ? T : e === 1 ? Rr : e === 2 ? B : Lf; }
  // corners a(8) b(4) c(2) d(1); edges 0 top, 1 right, 2 bottom, 3 left
  var CASES = {
    1: [3, 2], 2: [2, 1], 3: [3, 1], 4: [0, 1], 5: [3, 0, 2, 1], 6: [0, 2], 7: [3, 0],
    8: [3, 0], 9: [0, 2], 10: [0, 1, 3, 2], 11: [0, 1], 12: [3, 1], 13: [2, 1], 14: [3, 2]
  };

  // ---------- tiles ----------
  function lon2x(lon, z) { return Math.floor((lon + 180) / 360 * Math.pow(2, z)); }
  function lat2y(lat, z) {
    var r = lat * Math.PI / 180;
    return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * Math.pow(2, z));
  }
  //   bbox [w, s, e, n] → [[z, x, y]] for z DEM_MIN..DEM_MAX, or null
  //   when it would be more than MAX_TILES
  function tilesForBox(bbox, zmin, zmax) {
    if (!Array.isArray(bbox) || bbox.length !== 4) return null;
    zmin = zmin == null ? DEM_MIN : zmin; zmax = zmax == null ? DEM_MAX : zmax;
    var out = [];
    for (var z = zmin; z <= zmax; z++) {
      var x0 = lon2x(bbox[0], z), x1 = lon2x(bbox[2], z), y0 = lat2y(bbox[3], z), y1 = lat2y(bbox[1], z);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) + out.length > MAX_TILES) return null;
      for (var x = x0; x <= x1; x++) for (var y = y0; y <= y1; y++) out.push([z, x, y]);
    }
    return out;
  }
  // A map tile above the DEM's top zoom reads part of an ancestor.
  //   → { z, x, y, sx, sy, size } (the source pixels to scale up)
  function sourceOf(z, x, y, maxz) {
    maxz = maxz == null ? DEM_MAX : maxz;
    if (z <= maxz) return { z: z, x: x, y: y, sx: 0, sy: 0, size: 256 };
    var d = z - maxz, k = Math.pow(2, d), size = 256 / k;
    return { z: maxz, x: Math.floor(x / k), y: Math.floor(y / k), sx: (x % k) * size, sy: (y % k) * size, size: size };
  }
  function demUrl(tpl, z, x, y) {
    if (typeof tpl !== "string" || !/^https:\/\/[^\s]+$/.test(tpl)) return "";
    return tpl.replace("{z}", z).replace("{x}", x).replace("{y}", y);
  }

  var API = {
    VER: VER, DEM_MIN: DEM_MIN, DEM_MAX: DEM_MAX, MAX_TILES: MAX_TILES,
    decodeTerrarium: decodeTerrarium, metersPerPixel: metersPerPixel, hillshade: hillshade,
    intervalFor: intervalFor, contours: contours, tilesForBox: tilesForBox, sourceOf: sourceOf, demUrl: demUrl
  };
  if (typeof module === "object" && module.exports) module.exports = API;
  else root.OrosMapsTerrain = API;
})(typeof window !== "undefined" ? window : this);
