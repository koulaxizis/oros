// ============================================================
// orOS Maps — imagery.js (satellite and aerial imagery for mapping,
// maps waves E1–E2, v1.1.0)
//
// - A "Satellite imagery" button under the layer switcher opens a
//   sheet: the imagery that may be traced for OpenStreetMap at this
//   place (OSM Editor Layer Index, maps/imagery-index.json), Esri
//   World Imagery, and the dated Esri Wayback releases. The choice
//   becomes the map's "Satellite" layer.
// - Where Esri says it, the sheet shows when and how sharp the image
//   at the middle of the map is (Wayback metadata: date, metres per
//   pixel, provider).
// - "Map over the image": the OSM map on top, 0–80 % (see the image
//   and the mapped streets together).
// - "Compare with": a second imagery on the right of a divider you
//   drag, e.g. last year's Wayback against today's.
//
// - Line up the image (E2): arrows shift the imagery by 0.1, 0.5 or 2 m
//   until it fits the map or your own GPS tracks (drawn over it on
//   request, magenta). The shift is kept per imagery and ~10 km cell
//   ("oros-maps-imagery-off"), like JOSM's imagery offsets.
//
// Choices are device-local ("oros-maps-imagery"), like the map style.
// Nothing is synced or uploaded. Names, dates and credits from the
// index and from Esri reach the page with textContent, or escaped in
// the Leaflet credit line; only https tile URLs from those lists load.
// ============================================================
(function () {
  "use strict";
  var IC = window.OrosMapsImagery;
  var H = window.__orosMapsHost;
  if (!IC || !H || !H.map || !window.L || !H.replaceBase) return;
  var map = H.map;
  var LANG = window.orosI18n ? window.orosI18n.lang() : (H.lang === "el" ? "el" : "en");
  var PREFS_KEY = "oros-maps-imagery", WB_KEY = "oros-maps-imagery-wb", OFF_KEY = "oros-maps-imagery-off";
  var OSM_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

  var STR = {
    en: {
      "img.btn": "Satellite imagery", "img.title": "Satellite imagery",
      "img.lead": "Only imagery that may be traced for OpenStreetMap is listed, from the OSM Editor Layer Index.",
      "img.now": "On the map", "img.here": "Imagery here", "img.old": "Older imagery",
      "img.esri": "Esri World Imagery", "img.wb": "Esri Wayback (dated)", "img.wb.pick": "Release",
      "img.wb.none": "The Wayback list needs a connection.", "img.wb.date": "Wayback {d}",
      "img.cap": "Taken here: {d}", "img.cap.res": "{m} m per pixel", "img.cap.acc": "±{m} m",
      "img.cap.none": "No date for this spot.", "img.cap.wait": "Reading when this image was taken…",
      "img.over": "Map over the image: {p}%", "img.cmp": "Compare with", "img.cmp.none": "Nothing",
      "img.cmp.hint": "Drag the divider. Left: {a}. Right: {b}.",
      "img.loading": "Loading the list…", "img.offline": "This list needs a connection.",
      "img.more": "{n} more here", "img.local": "Local", "img.best": "Best here",
      "img.credit": "List: OSM Editor Layer Index (CC BY-SA 3.0)", "img.close": "Close", "img.split": "Divider",
      "img.al": "Line up the image", "img.al.hint": "If the image sits off the map or your GPS tracks, move it. The shift is kept for this imagery around here (about 10 km).",
      "img.al.none": "Not shifted", "img.al.now": "Shifted {x} {ew}, {y} {ns}", "img.al.e": "east", "img.al.w": "west", "img.al.n": "north", "img.al.s": "south",
      "img.al.up": "Move the image north", "img.al.down": "Move the image south", "img.al.left": "Move the image west", "img.al.right": "Move the image east",
      "img.al.step": "Step {m} m", "img.al.reset": "Reset", "img.al.m": "{n} m",
      "img.trk": "Show my GPS tracks here", "img.trk.none": "None of your tracks is in view.", "img.trk.n": "{n} of your tracks in view"
    },
    el: {
      "img.btn": "Δορυφορική εικόνα", "img.title": "Δορυφορική εικόνα",
      "img.lead": "Εμφανίζονται μόνο εικόνες που επιτρέπεται να χρησιμοποιηθούν για σχεδίαση στο OpenStreetMap, από το OSM Editor Layer Index.",
      "img.now": "Στον χάρτη", "img.here": "Εικόνες εδώ", "img.old": "Παλαιότερες εικόνες",
      "img.esri": "Esri World Imagery", "img.wb": "Esri Wayback (με ημερομηνία)", "img.wb.pick": "Έκδοση",
      "img.wb.none": "Η λίστα Wayback θέλει σύνδεση.", "img.wb.date": "Wayback {d}",
      "img.cap": "Λήψη εδώ: {d}", "img.cap.res": "{m} μ. ανά pixel", "img.cap.acc": "±{m} μ.",
      "img.cap.none": "Δεν υπάρχει ημερομηνία για αυτό το σημείο.", "img.cap.wait": "Διαβάζω πότε τραβήχτηκε η εικόνα…",
      "img.over": "Χάρτης πάνω από την εικόνα: {p}%", "img.cmp": "Σύγκριση με", "img.cmp.none": "Τίποτα",
      "img.cmp.hint": "Σύρε τη διαχωριστική γραμμή. Αριστερά: {a}. Δεξιά: {b}.",
      "img.loading": "Φορτώνει η λίστα…", "img.offline": "Αυτή η λίστα θέλει σύνδεση.",
      "img.more": "Άλλες {n} εδώ", "img.local": "Τοπική", "img.best": "Η καλύτερη εδώ",
      "img.credit": "Λίστα: OSM Editor Layer Index (CC BY-SA 3.0)", "img.close": "Κλείσιμο", "img.split": "Διαχωριστική γραμμή",
      "img.al": "Ευθυγράμμιση εικόνας", "img.al.hint": "Αν η εικόνα δεν ταιριάζει με τον χάρτη ή με τις διαδρομές GPS σου, μετακίνησέ τη. Η μετατόπιση κρατιέται για αυτή την εικόνα σε αυτή την περιοχή (περίπου 10 χλμ.).",
      "img.al.none": "Χωρίς μετατόπιση", "img.al.now": "Μετατόπιση {x} {ew}, {y} {ns}", "img.al.e": "ανατολικά", "img.al.w": "δυτικά", "img.al.n": "βόρεια", "img.al.s": "νότια",
      "img.al.up": "Μετακίνηση της εικόνας βόρεια", "img.al.down": "Μετακίνηση της εικόνας νότια", "img.al.left": "Μετακίνηση της εικόνας δυτικά", "img.al.right": "Μετακίνηση της εικόνας ανατολικά",
      "img.al.step": "Βήμα {m} μ.", "img.al.reset": "Επαναφορά", "img.al.m": "{n} μ.",
      "img.trk": "Οι διαδρομές GPS μου εδώ", "img.trk.none": "Καμία διαδρομή σου δεν είναι στην οθόνη.", "img.trk.n": "{n} διαδρομές σου στην οθόνη"
    }
  };
  if (window.orosI18n) window.orosI18n.table(STR, "maps", LANG);
  function loc() { return window.orosI18n ? window.orosI18n.locale(LANG) : LANG; }
  function t(k, vars) {
    k = "img." + k;
    var s = (STR[LANG] && STR[LANG][k]) || STR.en[k] || k;
    if (vars) Object.keys(vars).forEach(function (v) { s = s.split("{" + v + "}").join(String(vars[v])); });
    return s;
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function button(label, cls, fn) {
    var b = el("button", cls, label);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]; });
  }
  function online() { return navigator.onLine !== false; }
  function fmtDay(d) {
    if (!/^\d{4}-\d\d-\d\d$/.test(d || "")) return d || "";
    try { return new Date(d + "T12:00:00Z").toLocaleDateString(loc(), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }); }
    catch (e) { return d; }
  }
  function num(n) { try { return (+n).toLocaleString(loc(), { maximumFractionDigits: 2 }); } catch (e) { return String(n); } }

  // ---------- state ----------
  var prefs = IC.normPrefs(null);
  try { prefs = IC.normPrefs(JSON.parse(localStorage.getItem(PREFS_KEY) || "null")); } catch (e) { /* defaults */ }
  function savePrefs() { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) { /* view state only */ } }
  var offs = {};                          // E2: shifts per imagery and cell (device-local)
  try { offs = IC.normOffsets(JSON.parse(localStorage.getItem(OFF_KEY) || "null")); } catch (e) { offs = {}; }
  function saveOffs() { try { localStorage.setItem(OFF_KEY, JSON.stringify(offs)); } catch (e) { /* view state only */ } }
  var step = 0.5, showTrk = false;
  var index = null, indexP = null;        // [sources] from imagery-index.json
  var wb = [], wbAt = 0, wbP = null;      // Wayback releases, newest first
  try {
    var c0 = JSON.parse(localStorage.getItem(WB_KEY) || "null");
    if (c0 && c0.raw) { wb = IC.parseWayback(c0.raw); wbAt = +c0.at || 0; }
  } catch (e) { wb = []; }

  function loadIndex() {
    if (index) return Promise.resolve(index);
    if (!indexP) {
      indexP = fetch("imagery-index.json").then(function (r) {
        if (!r.ok) throw new Error("index " + r.status);
        return r.json();
      }).then(function (j) { index = IC.normIndex(j); return index; })
        .catch(function (e) { indexP = null; throw e; });
    }
    return indexP;
  }
  function loadWayback(force) {
    if (wb.length && !force && !IC.wbStale(wbAt, Date.now())) return Promise.resolve(wb);
    if (!wbP) {
      wbP = fetch(IC.WB_CONFIG).then(function (r) {
        if (!r.ok) throw new Error("wayback " + r.status);
        return r.json();
      }).then(function (j) {
        var list = IC.parseWayback(j);
        if (!list.length) throw new Error("wayback empty");
        // keep only what parseWayback reads again, so the cache stays small
        var raw = {};
        list.forEach(function (r) {
          raw[r.n] = { itemTitle: "Wayback " + r.date,
            itemURL: r.url.replace("{z}", "{level}").replace("{y}", "{row}").replace("{x}", "{col}"), metadataLayerUrl: r.meta };
        });
        wb = list; wbAt = Date.now(); wbP = null;
        try { localStorage.setItem(WB_KEY, JSON.stringify({ at: wbAt, raw: raw })); } catch (e) { /* cache only */ }
        return wb;
      }).catch(function (e) { wbP = null; if (wb.length) return wb; throw e; });
    }
    return wbP;
  }
  function wbById(id) { for (var i = 0; i < wb.length; i++) if (wb[i].id === id) return wb[i]; return null; }
  function srcById(id) {
    if (!index) return null;
    for (var i = 0; i < index.length; i++) if (index[i].id === id) return index[i];
    return null;
  }
  // { id, name, date } of a choice ("" date when unknown)
  function describe(id) {
    if (id === IC.ESRI) return { id: id, name: t("esri"), date: "" };
    if (id.indexOf(IC.WB) === 0) {
      var r = wbById(id);
      return { id: id, name: "Esri World Imagery Wayback", date: r ? r.date : "" };
    }
    var s = srcById(id);
    return s ? { id: id, name: s.name, date: IC.dateRange(s) } : { id: id, name: id, date: "" };
  }

  // ---------- layers ----------
  function credit(text, url) {
    var s = esc(text);
    return url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + s + "</a>" : s;
  }
  var WmsLayer = L.TileLayer.extend({
    getTileUrl: function (c) { return IC.wmsUrl(this._tpl, c.z, c.x, c.y); }
  });
  // E2: a layer whose tiles sit shifted by the kept offset of its
  // imagery at the map's middle (recomputed per zoom; redrawn when it changes).
  function curOff(id) { var c = map.getCenter(); return IC.offsetAt(offs, id, c.lat, c.lng); }
  function shiftable(layer, id) {
    if (!layer) return layer;
    layer._imgId = id;
    layer._imgOff = curOff(id).join(",");
    layer._getTilePos = function (coords) {
      var p = L.GridLayer.prototype._getTilePos.call(this, coords);
      var o = curOff(this._imgId);
      if (!o[0] && !o[1]) return p;
      var px = IC.pxOffset(o[0], o[1], map.getCenter().lat, coords.z);
      return p.add([Math.round(px[0]), Math.round(px[1])]);
    };
    return layer;
  }
  function reshift(layer) {
    if (!layer || !layer._imgId || !map.hasLayer(layer)) return;
    var k = curOff(layer._imgId).join(",");
    if (k !== layer._imgOff) { layer._imgOff = k; layer.redraw(); }
  }
  function baseNow() { return H.baseLayer ? H.baseLayer("satellite") : null; }
  map.on("moveend", function () { reshift(baseNow()); reshift(cmpLayer); if (showTrk) paintTracks(); });

  // A Leaflet layer for a choice, or null (the list not read yet, or gone).
  function makeLayer(id, pane) { return shiftable(makeLayer0(id, pane), id); }
  function makeLayer0(id, pane) {
    var o = { maxZoom: 19, crossOrigin: "anonymous" };
    if (pane) o.pane = pane;
    if (id === IC.ESRI) {
      o.attribution = esc(IC.ESRI_ATTR);
      return L.tileLayer(IC.ESRI_URL, o);
    }
    if (id.indexOf(IC.WB) === 0) {
      var r = wbById(id);
      if (!r) return null;
      o.attribution = credit("Esri World Imagery Wayback " + r.date, "https://livingatlas.arcgis.com/wayback/") + " — Esri, Maxar, Earthstar Geographics";
      return L.tileLayer(r.url, o);
    }
    var s = srcById(id);
    if (!s) return null;
    o.attribution = s.attr ? credit(s.attr.text, s.attr.url) : esc(s.name);
    if (s.z1) o.maxNativeZoom = Math.min(19, s.z1);
    if (s.z0) o.minNativeZoom = Math.min(o.maxNativeZoom || 19, s.z0);
    if (s.type === "wms") {
      var w = new WmsLayer("", o);
      w._tpl = s.url;
      return w;
    }
    var tp = IC.tmsTemplate(s.url);
    if (!tp) return null;
    if (tp.subdomains.length) o.subdomains = tp.subdomains;
    return L.tileLayer(tp.url, o);
  }

  // The switcher keeps its "Satellite" label; the sheet says which imagery it is.
  function applyBase() {
    var lay = makeLayer(prefs.src);
    if (!lay) return false;
    var ok = H.replaceBase("satellite", lay, null);
    paintOver();
    paintCompare();
    return ok;
  }
  function satOn() { return H.currentBase && H.currentBase() === "satellite"; }

  // E3: which imagery was on the map since the last upload (this tab
  // only), for the changeset tag imagery_used.
  var USED_KEY = "oros-maps-img-used";
  function noteUsed() {
    if (!satOn()) return;
    var d = describe(prefs.src), name = IC.imageryUsed(d.name, d.date);
    if (!name) return;
    var list = [];
    try { list = JSON.parse(sessionStorage.getItem(USED_KEY) || "[]"); } catch (e) { list = []; }
    if (!Array.isArray(list)) list = [];
    if (list.indexOf(name) < 0) list.push(name);
    try { sessionStorage.setItem(USED_KEY, JSON.stringify(list.slice(-5))); } catch (e) { /* tag only */ }
  }
  function usedSince() {
    var list = [];
    try { list = JSON.parse(sessionStorage.getItem(USED_KEY) || "[]"); } catch (e) { list = []; }
    return Array.isArray(list) ? list.filter(function (x) { return typeof x === "string"; }).join(";").slice(0, 255) : "";
  }

  // Map over the image (the OSM map at 0–80 %), only on the satellite layer.
  var overLayer = null;
  function paneOf(name, z) {
    var p = map.getPane(name) || map.createPane(name);
    p.style.zIndex = String(z);
    p.style.pointerEvents = "none";
    return p;
  }
  function paintOver() {
    var want = satOn() && prefs.over > 0;
    if (!want) { if (overLayer && map.hasLayer(overLayer)) map.removeLayer(overLayer); return; }
    paneOf("imgOver", 260);
    if (!overLayer) overLayer = L.tileLayer(OSM_URL, { maxZoom: 19, crossOrigin: "anonymous", pane: "imgOver", attribution: "" });
    overLayer.setOpacity(prefs.over);
    if (!map.hasLayer(overLayer)) overLayer.addTo(map);
  }

  // Compare: a second imagery on the right of the divider.
  var cmpLayer = null, cmpId = "", divider = null;
  function paintCompare() {
    var want = satOn() && prefs.cmp && prefs.cmp !== prefs.src;
    if (!want || cmpId !== prefs.cmp) {
      if (cmpLayer && map.hasLayer(cmpLayer)) map.removeLayer(cmpLayer);
      cmpLayer = null; cmpId = "";
    }
    if (!want) { if (divider) divider.hidden = true; clip(); return; }
    paneOf("imgCmp", 230);
    if (!cmpLayer) {
      cmpLayer = makeLayer(prefs.cmp, "imgCmp");
      if (!cmpLayer) { if (divider) divider.hidden = true; return; }
      cmpId = prefs.cmp;
      cmpLayer.addTo(map);
    }
    if (!divider) makeDivider();
    divider.hidden = false;
    clip();
  }
  function clip() {
    var p = map.getPane("imgCmp");
    if (!p) return;
    if (!cmpLayer) { p.style.clip = ""; return; }
    var size = map.getSize();
    var nw = map.containerPointToLayerPoint([0, 0]), se = map.containerPointToLayerPoint(size);
    var x = map.containerPointToLayerPoint([size.x * prefs.split, 0]).x;
    p.style.clip = "rect(" + nw.y + "px," + se.x + "px," + se.y + "px," + x + "px)";
    if (divider) divider.style.left = (prefs.split * 100) + "%";
  }
  function makeDivider() {
    divider = el("div", "img-split");
    divider.setAttribute("role", "slider");
    divider.setAttribute("aria-label", t("split"));
    divider.tabIndex = 0;
    var knob = el("span", "img-knob");
    knob.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l-6 6 6 6M15 6l6 6-6 6"/></svg>';
    divider.appendChild(knob);
    map.getContainer().appendChild(divider);
    L.DomEvent.disableClickPropagation(divider);
    var dragging = false;
    function at(ev) {
      var r = map.getContainer().getBoundingClientRect();
      prefs.split = Math.max(0.05, Math.min(0.95, (ev.clientX - r.left) / r.width));
      clip();
    }
    divider.addEventListener("pointerdown", function (ev) {
      dragging = true; divider.setPointerCapture(ev.pointerId); map.dragging.disable(); ev.preventDefault();
    });
    divider.addEventListener("pointermove", function (ev) { if (dragging) at(ev); });
    function end() { if (!dragging) return; dragging = false; map.dragging.enable(); savePrefs(); }
    divider.addEventListener("pointerup", end);
    divider.addEventListener("pointercancel", end);
    divider.addEventListener("keydown", function (ev) {
      var d = ev.key === "ArrowLeft" ? -0.05 : ev.key === "ArrowRight" ? 0.05 : 0;
      if (!d) return;
      prefs.split = Math.max(0.05, Math.min(0.95, prefs.split + d));
      clip(); savePrefs(); ev.preventDefault();
    });
    divider.setAttribute("aria-valuemin", "5");
    divider.setAttribute("aria-valuemax", "95");
  }
  map.on("move zoom viewreset resize zoomend moveend", clip);
  map.on("baselayerchange", function () { paintOver(); paintCompare(); if (showTrk) paintTracks(); noteUsed(); });

  // ---------- when the image was taken (Wayback metadata) ----------
  var layerInfo = {};                       // metadata URL → Promise of its ?f=json
  var capKey = "", capVal = null, capTimer = null;
  function metaFor(id) {
    if (id.indexOf(IC.WB) === 0) { var r = wbById(id); return r ? r.meta : ""; }
    if (id === IC.ESRI && wb.length) return wb[0].meta;        // today's World Imagery = the newest release
    return "";
  }
  function readCapture(cb) {
    var meta = metaFor(prefs.src);
    if (!meta || !online()) { cb(null, !!meta); return; }
    var c = map.getCenter(), z = Math.round(map.getZoom());
    var key = meta + "|" + c.lat.toFixed(4) + "," + c.lng.toFixed(4) + "|" + z;
    if (key === capKey) { cb(capVal, true); return; }
    if (!layerInfo[meta]) {
      layerInfo[meta] = fetch(meta + "?f=json").then(function (r) { if (!r.ok) throw new Error("meta"); return r.json(); })
        .catch(function (e) { delete layerInfo[meta]; throw e; });
    }
    layerInfo[meta].then(function (info) {
      var url = IC.metaQuery(meta, IC.metaLayer(info, z), c.lat, c.lng);
      if (!url) throw new Error("meta url");
      return fetch(url).then(function (r) { if (!r.ok) throw new Error("meta q"); return r.json(); });
    }).then(function (j) {
      capKey = key; capVal = IC.parseMeta(j);
      cb(capVal, true);
    }).catch(function () { cb(null, true); });
  }

  // ---------- your GPS tracks over the image (E2) ----------
  var trkLayer = L.layerGroup(), trkIn = 0, trkSeq = 0;
  function paintTracks() {
    var TR = window.__orosMapsTracks;
    trkLayer.clearLayers(); trkIn = 0;
    if (!showTrk || !TR || !satOn()) { if (map.hasLayer(trkLayer)) map.removeLayer(trkLayer); return; }
    paneOf("imgTrk", 280);
    if (!map.hasLayer(trkLayer)) trkLayer.addTo(map);
    var b = map.getBounds(), seq = ++trkSeq;
    var ids = IC.tracksIn((TR.data() || {}).tracks, [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()], 5);
    trkIn = ids.length;
    paintTrkNote();
    ids.forEach(function (id) {
      Promise.resolve(TR.read(id)).then(function (tr) {
        if (seq !== trkSeq || !tr || !Array.isArray(tr.segs)) return;
        tr.segs.forEach(function (seg) {
          var ll = seg.filter(function (q) { return q && isFinite(q[0]) && isFinite(q[1]); }).map(function (q) { return [q[0], q[1]]; });
          if (ll.length > 1) L.polyline(ll, { pane: "imgTrk", color: "#ff2bd6", weight: 2, opacity: 0.95, interactive: false }).addTo(trkLayer);
        });
      }, function () {});
    });
  }
  var trkNote = null;
  function paintTrkNote() { if (trkNote) trkNote.textContent = showTrk ? (trkIn ? t("trk.n", { n: trkIn }) : t("trk.none")) : ""; }

  function nudge(dx, dy) {
    var c = map.getCenter(), o = curOff(prefs.src);
    offs = IC.setOffset(offs, prefs.src, c.lat, c.lng, o[0] + dx, o[1] + dy);
    saveOffs();
    reshift(baseNow());
    if (cmpLayer && cmpId === prefs.src) reshift(cmpLayer);
    paintAlign();
  }
  var alignEl = null;
  function paintAlign() {
    if (!alignEl) return;
    var o = curOff(prefs.src);
    if (!o[0] && !o[1]) { alignEl.textContent = t("al.none"); return; }
    alignEl.textContent = t("al.now", { x: t("al.m", { n: num(Math.abs(o[0])) }), ew: o[0] >= 0 ? t("al.e") : t("al.w"),
      y: t("al.m", { n: num(Math.abs(o[1])) }), ns: o[1] >= 0 ? t("al.n") : t("al.s") });
  }
  function alignBlock(body) {
    body.appendChild(el("div", "osm-lab", t("al")));
    body.appendChild(el("p", "osm-small", t("al.hint")));
    alignEl = el("div", "img-al-now");
    alignEl.setAttribute("aria-live", "polite");
    body.appendChild(alignEl);
    var pad = el("div", "img-pad");
    var ARW = { up: "M12 19V5M6 11l6-6 6 6", down: "M12 5v14M6 13l6 6 6-6", left: "M19 12H5M11 6l-6 6 6 6", right: "M5 12h14M13 6l6 6-6 6" };
    [["up", 0, 1], ["left", -1, 0], ["right", 1, 0], ["down", 0, -1]].forEach(function (d) {
      var b = button("", "osm-mini img-arrow img-" + d[0], function () { nudge(d[1] * step, d[2] * step); });
      b.setAttribute("aria-label", t("al." + d[0])); b.title = t("al." + d[0]);
      b.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="' + ARW[d[0]] + '"/></svg>';
      pad.appendChild(b);
    });
    body.appendChild(pad);
    var row2 = el("div", "osm-actions img-al-row");
    var st = button(t("al.step", { m: num(step) }), "osm-btn img-step", function () {
      step = step === 0.5 ? 2 : step === 2 ? 0.1 : 0.5;
      st.textContent = t("al.step", { m: num(step) });
    });
    row2.appendChild(st);
    row2.appendChild(button(t("al.reset"), "osm-btn img-reset", function () { var o = curOff(prefs.src); nudge(-o[0], -o[1]); }));
    body.appendChild(row2);
    var lab = el("label", "img-chk");
    var cb = el("input"); cb.type = "checkbox"; cb.checked = showTrk; cb.className = "img-trk";
    cb.addEventListener("change", function () { showTrk = cb.checked; paintTracks(); paintTrkNote(); });
    lab.appendChild(cb);
    lab.appendChild(document.createTextNode(" " + t("trk")));
    body.appendChild(lab);
    trkNote = el("div", "osm-small img-trk-note");
    body.appendChild(trkNote);
    paintAlign();
    paintTrkNote();
  }

  // ---------- the sheet ----------
  var sheet = null, open = false, capEl = null;
  function setH() {
    var h = 0;
    document.querySelectorAll(".osm-sheet").forEach(function (s) { if (!s.hidden) h = Math.max(h, s.offsetHeight); });
    document.body.style.setProperty("--osm-h", h + "px");
  }
  window.addEventListener("oros-maps-mode", function (e) { if (open && e.detail !== "imagery") closeSheet(); });
  function header() {
    var h = el("header", "");
    h.appendChild(el("h3", "", t("title")));
    var c = button("", "osm-iconbtn osm-close", closeSheet);
    c.setAttribute("aria-label", t("close")); c.title = t("close");
    c.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    h.appendChild(c);
    return h;
  }
  function openSheet() {
    if (!open) { try { window.dispatchEvent(new CustomEvent("oros-maps-mode", { detail: "imagery" })); } catch (e) {} }
    open = true;
    sheet.hidden = false;
    document.body.classList.add("osm-mode");
    if (!satOn() && H.setBase) H.setBase("satellite");
    render();
    loadIndex().then(render, render);
    loadWayback().then(function () { render(); }, function () { render(); });
  }
  function closeSheet() {
    open = false;
    sheet.hidden = true;
    sheet.textContent = "";
    capEl = null;
    document.body.classList.remove("osm-mode");
    setH();
  }
  function choose(id) {
    if (id === prefs.src) return;
    prefs.src = id;
    if (prefs.cmp === id) prefs.cmp = "";
    savePrefs();
    capKey = "";
    applyBase();
    if (H.setBase && !satOn()) H.setBase("satellite");
    noteUsed();
    render();
  }
  function row(id, name, sub, tags) {
    var li = el("li", "");
    var b = el("button", "osm-row img-row" + (prefs.src === id ? " on" : ""));
    b.type = "button";
    b.setAttribute("aria-pressed", prefs.src === id ? "true" : "false");
    var body = el("div", "osm-row-body");
    body.appendChild(el("div", "osm-row-t", name));
    var s = [sub].concat(tags || []).filter(Boolean).join(" · ");
    if (s) body.appendChild(el("div", "osm-row-s", s));
    b.appendChild(body);
    b.addEventListener("click", function () { choose(id); });
    li.appendChild(b);
    return li;
  }
  function paintCapture() {
    if (!capEl) return;
    var meta = metaFor(prefs.src);
    if (!meta) { capEl.hidden = true; return; }
    capEl.hidden = false;
    capEl.textContent = t("cap.wait");
    readCapture(function (v, had) {
      if (!capEl) return;
      if (!had) { capEl.hidden = true; return; }
      if (!v) { capEl.textContent = t("cap.none"); return; }
      var bits = [];
      if (v.date) bits.push(t("cap", { d: fmtDay(v.date) }));
      if (v.res) bits.push(t("cap.res", { m: num(v.res) }));
      if (v.acc) bits.push(t("cap.acc", { m: num(v.acc) }));
      if (v.src) bits.push(v.src);
      capEl.textContent = bits.join(" · ");
    });
  }
  map.on("moveend", function () {
    if (!open) return;
    clearTimeout(capTimer);
    capTimer = setTimeout(function () { renderList(); paintCapture(); }, 600);
  });

  var listEl = null;
  function renderList() {
    if (!listEl) return;
    listEl.textContent = "";
    if (!index) {
      listEl.appendChild(el("p", "osm-hint", indexP ? t("loading") : t("offline")));
      return;
    }
    var c = map.getCenter();
    var here = IC.sourcesAt(index, c.lat, c.lng);
    var ul = el("ul", "osm-list");
    here.photo.slice(0, 30).forEach(function (s) {
      ul.appendChild(row(s.id, s.name, IC.dateRange(s), [s.best ? t("best") : "", s.area ? t("local") : ""]));
    });
    listEl.appendChild(ul);
    if (here.old.length) {
      listEl.appendChild(el("div", "osm-lab", t("old")));
      var ul2 = el("ul", "osm-list");
      here.old.slice(0, 30).forEach(function (s) { ul2.appendChild(row(s.id, s.name, IC.dateRange(s), [s.area ? t("local") : ""])); });
      listEl.appendChild(ul2);
    }
  }
  function cmpOptions() {
    var out = [{ id: "", name: t("cmp.none") }, { id: IC.ESRI, name: t("esri") }];
    wb.forEach(function (r) { out.push({ id: r.id, name: t("wb.date", { d: r.date }) }); });
    if (index) {
      var c = map.getCenter(), here = IC.sourcesAt(index, c.lat, c.lng);
      here.photo.concat(here.old).slice(0, 40).forEach(function (s) {
        var d = IC.dateRange(s);
        out.push({ id: s.id, name: s.name + (d ? " (" + d + ")" : "") });
      });
    }
    return out.filter(function (o) { return o.id !== prefs.src; });
  }
  function render() {
    if (!open) return;
    sheet.textContent = "";
    sheet.appendChild(header());
    var body = el("div", "osm-body");
    body.appendChild(el("p", "osm-small", t("lead")));

    var cur = describe(prefs.src);
    body.appendChild(el("div", "osm-lab", t("now")));
    body.appendChild(el("div", "img-cur", cur.name + (cur.date ? " · " + cur.date : "")));
    capEl = el("div", "osm-small img-cap");
    capEl.setAttribute("aria-live", "polite");
    body.appendChild(capEl);

    var top = el("ul", "osm-list");
    top.appendChild(row(IC.ESRI, t("esri"), "", []));
    body.appendChild(top);

    body.appendChild(el("div", "osm-lab", t("wb")));
    if (wb.length) {
      var sel = el("select", "osm-in img-wb");
      sel.setAttribute("aria-label", t("wb.pick"));
      var o0 = el("option", "", "—"); o0.value = ""; sel.appendChild(o0);
      wb.forEach(function (r) {
        var o = el("option", "", fmtDay(r.date)); o.value = r.id;
        if (r.id === prefs.src) o.selected = true;
        sel.appendChild(o);
      });
      sel.addEventListener("change", function () { if (sel.value) choose(sel.value); });
      body.appendChild(sel);
    } else {
      body.appendChild(el("p", "osm-hint", wbP ? t("loading") : t("wb.none")));
    }

    body.appendChild(el("div", "osm-lab", t("here")));
    listEl = el("div", "img-list");
    body.appendChild(listEl);
    renderList();

    var ovLab = el("label", "osm-lab", t("over", { p: Math.round(prefs.over * 100) }));
    var rng = el("input", "img-range");
    rng.type = "range"; rng.min = "0"; rng.max = "80"; rng.step = "5";
    rng.value = String(Math.round(prefs.over * 100));
    rng.id = "img-over"; ovLab.htmlFor = "img-over";
    rng.addEventListener("input", function () {
      prefs.over = (+rng.value || 0) / 100;
      ovLab.textContent = t("over", { p: Math.round(prefs.over * 100) });
      paintOver();
    });
    rng.addEventListener("change", savePrefs);
    body.appendChild(ovLab);
    body.appendChild(rng);
    alignBlock(body);

    var cLab = el("label", "osm-lab", t("cmp"));
    var cs = el("select", "osm-in img-cmp");
    cs.id = "img-cmp"; cLab.htmlFor = "img-cmp";
    cmpOptions().forEach(function (o) {
      var op = el("option", "", o.name); op.value = o.id;
      if (o.id === prefs.cmp) op.selected = true;
      cs.appendChild(op);
    });
    cs.addEventListener("change", function () {
      prefs.cmp = cs.value; savePrefs(); paintCompare(); render();
    });
    body.appendChild(cLab);
    body.appendChild(cs);
    if (prefs.cmp) body.appendChild(el("p", "osm-small", t("cmp.hint", { a: cur.name + (cur.date ? " " + cur.date : ""), b: describe(prefs.cmp).name + (describe(prefs.cmp).date ? " " + describe(prefs.cmp).date : "") })));

    var cr = el("a", "osm-small img-credit", t("credit"));
    cr.href = IC.ELI_URL; cr.target = "_blank"; cr.rel = "noopener noreferrer";
    body.appendChild(cr);
    sheet.appendChild(body);
    setH();
    paintCapture();
  }

  // ---------- the button ----------
  var Btn = L.Control.extend({
    options: { position: "topright" },
    onAdd: function () {
      var wrap = L.DomUtil.create("div", "leaflet-bar img-ctl");
      var b = L.DomUtil.create("a", "", wrap);
      b.href = "#"; b.setAttribute("role", "button");
      b.title = t("btn"); b.setAttribute("aria-label", t("btn"));
      b.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="6" height="6" rx="1" transform="rotate(45 12 12)"/><path d="M4 8l3-3 3 3-3 3zM14 18l3-3 3 3-3 3z"/><path d="M3 21c2-1 3-2 4-4"/></svg>';
      L.DomEvent.disableClickPropagation(wrap);
      L.DomEvent.on(b, "click", function (e) { L.DomEvent.preventDefault(e); if (open) closeSheet(); else openSheet(); });
      return wrap;
    }
  });

  function boot() {
    sheet = el("aside", "osm-sheet img-sheet");
    sheet.id = "imagery-panel";
    sheet.setAttribute("aria-label", t("title"));
    sheet.hidden = true;
    document.body.appendChild(sheet);
    try { new ResizeObserver(setH).observe(sheet); } catch (e) {}
    new Btn().addTo(map);
    // A saved choice other than Esri needs its list first.
    if (prefs.src === IC.ESRI) { shiftable(baseNow(), IC.ESRI); paintOver(); paintCompare(); }
    else if (prefs.src.indexOf(IC.WB) === 0) {
      if (wbById(prefs.src)) applyBase();
      else loadWayback().then(function () { if (!applyBase()) { prefs.src = IC.ESRI; savePrefs(); } }, function () {});
    } else {
      loadIndex().then(function () { if (!applyBase()) { prefs.src = IC.ESRI; savePrefs(); } }, function () {});
    }
    setTimeout(noteUsed, 0);
    if (prefs.cmp && prefs.cmp.indexOf(IC.WB) !== 0 && prefs.cmp !== IC.ESRI) loadIndex().then(paintCompare, function () {});
  }

  window.__orosMapsImagery = {
    prefs: function () { return JSON.parse(JSON.stringify(prefs)); },
    current: function () { var d = describe(prefs.src); d.on = satOn(); return d; },
    // the changeset tag for what is on the map now ("" when not the imagery)
    used: function () {
      if (!satOn()) return "";
      var d = describe(prefs.src);
      return IC.imageryUsed(d.name, d.date);
    },
    choose: function (id) { choose(String(id || "")); },
    compare: function (id) { prefs.cmp = String(id || ""); if (prefs.cmp === prefs.src) prefs.cmp = ""; savePrefs(); paintCompare(); if (open) render(); },
    over: function (v) { prefs.over = IC.normPrefs({ over: v }).over; savePrefs(); paintOver(); },
    open: openSheet, close: closeSheet,
    loaded: function () { return { index: index ? index.length : 0, wb: wb.length }; },
    capture: function () { return capVal; },
    usedSince: usedSince,
    clearUsed: function () { try { sessionStorage.removeItem(USED_KEY); } catch (e) {} noteUsed(); },
    offset: function () { return curOff(prefs.src); },
    nudge: nudge,
    tracks: function (on) { showTrk = !!on; paintTracks(); return trkIn; }
  };
  boot();
})();
