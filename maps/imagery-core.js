// ============================================================
// orOS Maps — imagery-core.js (satellite and aerial imagery for
// mapping, maps waves E1–E2, v1.1.0). Pure functions, no DOM, no network:
// Node-tested in tests/maps-imagery.test.js.
//
//   - The imagery index (maps/imagery-index.json, cut from the OSM
//     Editor Layer Index by .github/scripts/imagery-index.js): only
//     sources that may be traced for OpenStreetMap. Which of them
//     cover a place, best and local first, newest first.
//   - Tile URLs: ELI templates → Leaflet templates ({zoom}, {switch:…},
//     {-y}) and WMS GetMap URLs for a tile (EPSG:3857 box). Only
//     https, never a template with a placeholder we cannot fill.
//   - Esri World Imagery Wayback: the release list (waybackconfig.json)
//     → dated releases, newest first; the capture date, resolution and
//     provider at a point from the release's metadata layer.
//   - Alignment (E2): a shift in metres per imagery and 0.1° cell,
//     pixels at a zoom, and which of the user's tracks are in view.
//   - Device-local choices ("oros-maps-imagery"): which imagery, how
//     much of the map shows over it, what it is compared with.
//
// API: window.OrosMapsImagery (module.exports in Node).
// ============================================================
(function (root) {
  "use strict";

  var VER = "1.1.0";
  var R = 6378137, HALF = Math.PI * R;
  var ESRI = "esri";                         // the built-in World Imagery layer
  var WB = "wb:";                            // a Wayback release: "wb:<release number>"
  var MAX_WB = 400;
  var WB_CONFIG = "https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json";
  var ESRI_URL = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
  var ESRI_ATTR = "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics";
  var ELI_URL = "https://github.com/osmlab/editor-layer-index";

  function str(s, max) {
    return typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max || 200) : "";
  }
  function https(u) { return typeof u === "string" && /^https:\/\/[^\s"'<>\\]+$/.test(u); }

  // ---------- the index ----------
  // A source as the page uses it, or null when it cannot be drawn.
  function normSource(s) {
    if (!s || typeof s !== "object") return null;
    var type = s.type === "wms" ? "wms" : s.type === "tms" ? "tms" : "";
    if (!type || !https(s.url)) return null;
    var tpl = type === "tms" ? tmsTemplate(s.url) : (wmsUrl(s.url, 0, 0, 0) ? s.url : null);
    if (!tpl) return null;
    var o = { id: str(s.id, 120), name: str(s.name, 120) || str(s.id, 120), type: type, url: s.url,
      cat: s.cat === "historicphoto" ? "historicphoto" : "photo" };
    if (!o.id) return null;
    if (isFinite(s.z0)) o.z0 = Math.max(0, Math.min(22, +s.z0));
    if (isFinite(s.z1)) o.z1 = Math.max(1, Math.min(24, +s.z1));
    if (s.best === true) o.best = true;
    if (/^\d{4}(-\d\d){0,2}$/.test(s.start || "")) o.start = s.start;
    if (/^\d{4}(-\d\d){0,2}$/.test(s.end || "")) o.end = s.end;
    if (s.attr && s.attr.text) {
      o.attr = { text: str(s.attr.text, 200) };
      if (https(s.attr.url)) o.attr.url = s.attr.url;
    }
    if (Array.isArray(s.area)) {
      o.area = s.area.filter(function (r) {
        return Array.isArray(r) && r.length >= 4 && r.every(function (c) { return Array.isArray(c) && isFinite(c[0]) && isFinite(c[1]); });
      });
      if (!o.area.length) return null;
    }
    return o;
  }
  function normIndex(json) {
    var list = json && Array.isArray(json.sources) ? json.sources : [];
    var out = [], seen = {};
    list.forEach(function (s) {
      var o = normSource(s);
      if (!o || seen[o.id]) return;
      if (o.id === "EsriWorldImagery") return;           // that is the built-in "esri"
      seen[o.id] = 1;
      out.push(o);
    });
    return out;
  }

  // Ray casting on one ring of [lon, lat].
  function inRing(ring, lon, lat) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function covers(src, lat, lon) {
    if (!src || !src.area) return true;                // worldwide
    for (var i = 0; i < src.area.length; i++) if (inRing(src.area[i], lon, lat)) return true;
    return false;
  }
  function dateKey(s) { return String(s.end || s.start || ""); }
  // The sources that cover a place: { photo: [...], old: [...] }.
  // Best first, then local before worldwide, then newest, then by name.
  function sourcesAt(list, lat, lon) {
    var here = (list || []).filter(function (s) { return covers(s, lat, lon); });
    here.sort(function (a, b) {
      if (!!b.best !== !!a.best) return b.best ? 1 : -1;
      if (!!b.area !== !!a.area) return b.area ? 1 : -1;
      var da = dateKey(a), db = dateKey(b);
      if (da !== db) return da < db ? 1 : -1;
      return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    });
    return {
      photo: here.filter(function (s) { return s.cat === "photo"; }),
      old: here.filter(function (s) { return s.cat === "historicphoto"; })
    };
  }

  // ---------- tile URLs ----------
  // ELI tms template → { url, subdomains } for L.tileLayer, or null.
  function tmsTemplate(u) {
    if (!https(u)) return null;
    var subs = null;
    var out = u.replace(/\{switch:([^}]+)\}/, function (m, list) {
      subs = list.split(",").map(function (x) { return x.trim(); }).filter(function (x) { return /^[a-z0-9-]+$/i.test(x); });
      return "{s}";
    });
    if (subs !== null && !subs.length) return null;
    out = out.replace(/\{zoom\}/g, "{z}");
    if (/\{(?!z\}|x\}|y\}|-y\}|s\})[^}]*\}/.test(out)) return null;
    if (!/\{z\}/.test(out) || !/\{x\}/.test(out) || !/\{-?y\}/.test(out)) return null;
    return { url: out, subdomains: subs || [] };
  }
  // The EPSG:3857 box of a tile: [minx, miny, maxx, maxy] in metres.
  function tileBox(z, x, y) {
    var n = Math.pow(2, z), s = 2 * HALF / n;
    return [x * s - HALF, HALF - (y + 1) * s, (x + 1) * s - HALF, HALF - y * s];
  }
  // ELI wms template → the GetMap URL of one 256 px tile, or "".
  function wmsUrl(tpl, z, x, y) {
    if (!https(tpl) || tpl.indexOf("{bbox}") < 0) return "";
    var b = tileBox(z, x, y).map(function (v) { return Math.round(v * 100) / 100; }).join(",");
    var out = tpl.split("{proj}").join("EPSG:3857").split("{width}").join("256").split("{height}").join("256").split("{bbox}").join(b);
    return /[{}]/.test(out) ? "" : out;
  }

  // ---------- Esri Wayback ----------
  // waybackconfig.json → [{ id: "wb:<n>", n, date: "YYYY-MM-DD", url, meta }], newest first.
  function parseWayback(cfg) {
    var out = [];
    if (!cfg || typeof cfg !== "object") return out;
    Object.keys(cfg).forEach(function (k) {
      var r = cfg[k];
      if (!/^\d{1,7}$/.test(k) || !r || typeof r !== "object") return;
      var m = /(\d{4}-\d\d-\d\d)/.exec(String(r.itemTitle || ""));
      var url = String(r.itemURL || "");
      if (!m || !https(url) || !/^https:\/\/wayback\.maptiles\.arcgis\.com\//.test(url)) return;
      url = url.replace("{level}", "{z}").replace("{row}", "{y}").replace("{col}", "{x}");
      if (/\{(?!z\}|x\}|y\})[^}]*\}/.test(url)) return;
      var meta = String(r.metadataLayerUrl || "");
      out.push({ id: WB + k, n: +k, date: m[1], url: url,
        meta: /^https:\/\/metadata\.maptiles\.arcgis\.com\/[^\s?#]+\/MapServer$/.test(meta) ? meta : "" });
    });
    out.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : b.n - a.n; });
    return out.slice(0, MAX_WB);
  }
  // The metadata layer for a zoom from the MapServer's layer list
  // (?f=json): the one whose scale range holds the map's scale.
  function scaleOf(zoom) { return 591657527.591555 / Math.pow(2, zoom); }
  function metaLayer(info, zoom) {
    var layers = info && Array.isArray(info.layers) ? info.layers : [];
    var sc = scaleOf(zoom), best = null;
    layers.forEach(function (l) {
      if (!l || !isFinite(l.id)) return;
      var min = +l.minScale || Infinity, max = +l.maxScale || 0;   // 0 = no limit
      // the narrowest range that holds the scale
      if (sc <= min && sc >= max && (best === null || max > best.max || (max === best.max && min < best.min))) best = { id: +l.id, max: max, min: min };
    });
    return best ? best.id : (layers.length && isFinite(layers[0].id) ? +layers[0].id : -1);
  }
  function metaQuery(meta, layer, lat, lon) {
    if (!https(meta) || !(layer >= 0) || !isFinite(lat) || !isFinite(lon)) return "";
    return meta + "/" + layer + "/query?f=json&where=1%3D1&returnGeometry=false" +
      "&outFields=SRC_DATE2,SRC_DATE,SRC_RES,SRC_ACC,SRC_DESC,NICE_NAME,NICE_DESC" +
      "&geometryType=esriGeometryPoint&spatialRel=esriSpatialRelIntersects&inSR=4326" +
      "&geometry=" + encodeURIComponent((+lon).toFixed(6) + "," + (+lat).toFixed(6));
  }
  // → { date: "YYYY-MM-DD", res: metres, acc: metres, src: "Maxar"… } or null
  function parseMeta(json) {
    var f = json && Array.isArray(json.features) && json.features[0] && json.features[0].attributes;
    if (!f) return null;
    var date = "";
    if (isFinite(f.SRC_DATE2) && f.SRC_DATE2 > 0) date = new Date(+f.SRC_DATE2).toISOString().slice(0, 10);
    else if (/^\d{8}$/.test(String(f.SRC_DATE || ""))) { var s = String(f.SRC_DATE); date = s.slice(0, 4) + "-" + s.slice(4, 6) + "-" + s.slice(6, 8); }
    var o = { date: date };
    if (isFinite(f.SRC_RES) && f.SRC_RES > 0) o.res = Math.round(f.SRC_RES * 100) / 100;
    if (isFinite(f.SRC_ACC) && f.SRC_ACC > 0) o.acc = Math.round(f.SRC_ACC * 10) / 10;
    var src = str(f.NICE_NAME, 60) || str(f.SRC_DESC, 60);
    if (src) o.src = src;
    return date || o.res || o.src ? o : null;
  }

  // ---------- device-local choices ----------
  //   { src: "esri" | "wb:<n>" | ELI id, over: 0…0.8 (map over the
  //     image), cmp: "" | a source id, wb: [cached releases], wbAt: ms }
  function normPrefs(p) {
    p = p && typeof p === "object" ? p : {};
    var o = { src: typeof p.src === "string" && p.src.length <= 120 ? p.src : ESRI,
      over: isFinite(p.over) ? Math.max(0, Math.min(0.8, Math.round(+p.over * 100) / 100)) : 0,
      cmp: typeof p.cmp === "string" && p.cmp.length <= 120 ? p.cmp : "",
      split: isFinite(p.split) ? Math.max(0.05, Math.min(0.95, +p.split)) : 0.5 };
    if (o.cmp === o.src) o.cmp = "";
    return o;
  }
  // The Wayback list is read once a day at most.
  function wbStale(at, now) { return !(at > 0) || now - at > 86400000 || at > now + 60000; }

  // A short date range for a source: "2018–2022", "2024", "".
  function dateRange(s) {
    if (!s) return "";
    var a = String(s.start || "").slice(0, 4), b = String(s.end || "").slice(0, 4);
    if (a && b && a !== b) return a + "–" + b;
    return b || a;
  }
  // The changeset tag imagery_used for what is on now (OSM wiki: "imagery_used").
  function imageryUsed(name, date) {
    var s = str(name, 200);
    if (s && date) s += " " + date;
    return s.slice(0, 255);
  }


  // ---------- alignment (wave E2) ----------
  // Imagery can sit a few metres off. A shift is kept per imagery and
  // per 0.1° cell (~10 km), like JOSM's imagery offsets, device-local
  // ("oros-maps-imagery-off"): { <source id>: { "<lat>,<lon>": [east m, north m] } }.
  var OFF_MAX = 100, OFF_CELLS = 500;
  function cellKey(lat, lon) {
    if (!isFinite(lat) || !isFinite(lon)) return "";
    return (Math.floor(lat * 10) / 10).toFixed(1) + "," + (Math.floor(lon * 10) / 10).toFixed(1);
  }
  function clampOff(v) { v = Math.round((+v || 0) * 10) / 10; return Math.max(-OFF_MAX, Math.min(OFF_MAX, v)); }
  function normOffsets(o) {
    var out = {}, n = 0;
    if (!o || typeof o !== "object") return out;
    Object.keys(o).sort().forEach(function (src) {
      if (typeof src !== "string" || src.length > 120 || !o[src] || typeof o[src] !== "object") return;
      Object.keys(o[src]).sort().forEach(function (k) {
        var v = o[src][k];
        if (n >= OFF_CELLS || !/^-?\d{1,2}\.\d,-?\d{1,3}\.\d$/.test(k) || !Array.isArray(v)) return;
        var dx = clampOff(v[0]), dy = clampOff(v[1]);
        if (!dx && !dy) return;
        (out[src] = out[src] || {})[k] = [dx, dy];
        n++;
      });
    });
    return out;
  }
  function offsetAt(offs, src, lat, lon) {
    var c = offs && offs[src] && offs[src][cellKey(lat, lon)];
    return c ? [c[0], c[1]] : [0, 0];
  }
  // → a new offsets object with this cell's shift set (0, 0 removes it)
  function setOffset(offs, src, lat, lon, dx, dy) {
    var o = normOffsets(offs), k = cellKey(lat, lon);
    if (!k || !src) return o;
    dx = clampOff(dx); dy = clampOff(dy);
    o[src] = o[src] || {};
    if (dx || dy) o[src][k] = [dx, dy]; else delete o[src][k];
    if (!Object.keys(o[src]).length) delete o[src];
    return normOffsets(o);
  }
  // Metres → screen pixels at a latitude and zoom: [right, down].
  function pxOffset(dx, dy, lat, zoom) {
    var mpp = 2 * Math.PI * R * Math.cos(lat * Math.PI / 180) / (256 * Math.pow(2, zoom));
    if (!(mpp > 0)) return [0, 0];
    return [dx / mpp, -dy / mpp];
  }
  // The user's tracks whose box meets the view's [s, w, n, e], newest first, at most `max`.
  function tracksIn(entries, box, max) {
    var out = [];
    Object.keys(entries || {}).forEach(function (id) {
      var e = entries[id], b = e && e.bbox;
      if (!Array.isArray(b) || b.length !== 4) return;
      if (b[2] < box[0] || b[0] > box[2] || b[3] < box[1] || b[1] > box[3]) return;
      out.push({ id: id, m: +e.m || +e.start || 0 });
    });
    out.sort(function (a, b) { return b.m - a.m || (a.id < b.id ? -1 : 1); });
    return out.slice(0, max || 5).map(function (x) { return x.id; });
  }

  var API = {
    VER: VER, ESRI: ESRI, WB: WB, WB_CONFIG: WB_CONFIG, ESRI_URL: ESRI_URL, ESRI_ATTR: ESRI_ATTR, ELI_URL: ELI_URL,
    normSource: normSource, normIndex: normIndex, covers: covers, sourcesAt: sourcesAt,
    tmsTemplate: tmsTemplate, tileBox: tileBox, wmsUrl: wmsUrl,
    parseWayback: parseWayback, scaleOf: scaleOf, metaLayer: metaLayer, metaQuery: metaQuery, parseMeta: parseMeta,
    normPrefs: normPrefs, wbStale: wbStale, dateRange: dateRange, imageryUsed: imageryUsed,
    cellKey: cellKey, normOffsets: normOffsets, offsetAt: offsetAt, setOffset: setOffset, pxOffset: pxOffset, tracksIn: tracksIn
  };
  if (typeof module === "object" && module.exports) module.exports = API;
  else root.OrosMapsImagery = API;
})(typeof window !== "undefined" ? window : this);
