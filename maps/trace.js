// ============================================================
// orOS Maps — trace.js (maps wave E5, experimental, v1.0.0)
//
// "Draw a shape": a NEW line (footway, path, fence…) or area (building,
// parking, park…) for OpenStreetMap, point by point at the crosshair or
// by tapping the map, over the satellite image (wave E1) or while you
// walk. Saved as a waiting change of Places (poi.js addShape), so it is
// synced, listed in My OSM changes, checked and uploaded with the rest.
// Nothing here joins or changes existing ways (trace-core.js).
// ============================================================
(function () {
  "use strict";
  var T = window.OrosMapsTrace;
  var H = window.__orosMapsHost;
  if (!T || !H || !H.map) return;
  var map = H.map;
  var LANG = window.orosI18n ? window.orosI18n.lang() : (H.lang === "el" ? "el" : "en");

  var STR = {
    en: {
      "trace.title": "Draw a shape", "trace.exp": "Experimental",
      "trace.hint": "Draws a new line or area only. Aim the cross at each corner (the satellite image under Layers helps) and add a point, or tap the map. New lines are not joined to other roads: join them later in a full editor such as iD.",
      "trace.kind": "What is it?", "trace.lines": "Lines", "trace.areas": "Areas",
      "trace.add": "Add point", "trace.undo": "Undo point", "trace.clear": "Start again",
      "trace.name": "Name (if it has one)",
      "trace.stat.line": "{n} points · {m} m", "trace.stat.area": "{n} points · {a} m²", "trace.stat0": "No points yet.",
      "trace.save": "Save the shape",
      "trace.err.few": "A line needs 2 points, an area 3.", "trace.err.many": "At most {n} points.",
      "trace.err.cross": "The shape crosses itself: undo the last points.", "trace.err.tiny": "The shape is too small.",
      "trace.err.zoom": "Zoom in closer to draw.", "trace.saved": "Shape saved: it waits for upload with your other changes.",
      "trace.fail": "Could not save the shape.", "trace.back": "Back to places", "trace.close": "Close",
      "trace.s.footway": "Footway", "trace.s.path": "Path", "trace.s.track": "Track (farm or forest road)", "trace.s.steps": "Steps",
      "trace.s.fence": "Fence", "trace.s.wall": "Wall", "trace.s.hedge": "Hedge", "trace.s.tree_row": "Row of trees",
      "trace.s.building": "Building", "trace.s.parking": "Parking", "trace.s.playground": "Playground", "trace.s.pitch": "Sports pitch",
      "trace.s.park": "Park", "trace.s.garden": "Garden", "trace.s.grass": "Grass", "trace.s.wood": "Wood", "trace.s.water": "Water"
    },
    el: {
      "trace.title": "Σχεδίαση σχήματος", "trace.exp": "Πειραματικό",
      "trace.hint": "Σχεδιάζει μόνο νέα γραμμή ή περιοχή. Βάλε τον σταυρό σε κάθε γωνία (βοηθά η δορυφορική εικόνα από τα Επίπεδα) και πρόσθεσε σημείο, ή πάτα στον χάρτη. Οι νέες γραμμές δεν ενώνονται με άλλους δρόμους: ένωσέ τες αργότερα σε πλήρη επεξεργαστή όπως το iD.",
      "trace.kind": "Τι είναι;", "trace.lines": "Γραμμές", "trace.areas": "Περιοχές",
      "trace.add": "Προσθήκη σημείου", "trace.undo": "Αναίρεση σημείου", "trace.clear": "Από την αρχή",
      "trace.name": "Όνομα (αν έχει)",
      "trace.stat.line": "{n} σημεία · {m} μ.", "trace.stat.area": "{n} σημεία · {a} τ.μ.", "trace.stat0": "Κανένα σημείο ακόμα.",
      "trace.save": "Αποθήκευση σχήματος",
      "trace.err.few": "Η γραμμή θέλει 2 σημεία, η περιοχή 3.", "trace.err.many": "Το πολύ {n} σημεία.",
      "trace.err.cross": "Το σχήμα τέμνει τον εαυτό του: αναίρεσε τα τελευταία σημεία.", "trace.err.tiny": "Το σχήμα είναι πολύ μικρό.",
      "trace.err.zoom": "Μεγέθυνε περισσότερο για να σχεδιάσεις.", "trace.saved": "Το σχήμα αποθηκεύτηκε: περιμένει ανέβασμα μαζί με τις άλλες αλλαγές σου.",
      "trace.fail": "Το σχήμα δεν αποθηκεύτηκε.", "trace.back": "Πίσω στα μέρη", "trace.close": "Κλείσιμο",
      "trace.s.footway": "Πεζόδρομος / μονοπάτι πεζών", "trace.s.path": "Μονοπάτι", "trace.s.track": "Χωματόδρομος (αγροτικός ή δασικός)", "trace.s.steps": "Σκαλιά",
      "trace.s.fence": "Φράχτης", "trace.s.wall": "Τοίχος", "trace.s.hedge": "Φράχτης από θάμνους", "trace.s.tree_row": "Σειρά δέντρων",
      "trace.s.building": "Κτίριο", "trace.s.parking": "Χώρος στάθμευσης", "trace.s.playground": "Παιδική χαρά", "trace.s.pitch": "Γήπεδο",
      "trace.s.park": "Πάρκο", "trace.s.garden": "Κήπος", "trace.s.grass": "Γρασίδι", "trace.s.wood": "Δάσος", "trace.s.water": "Νερό"
    }
  };
  if (window.orosI18n) window.orosI18n.table(STR, "maps", LANG);
  function t(k, vars) {
    k = "trace." + k;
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
  function toast(s) { (H.toast || H.localToast || function () {})(s); }
  var MIN_ZOOM = 17;
  var fmt = function (n) { try { return Math.round(n).toLocaleString(window.orosI18n ? window.orosI18n.locale(LANG) : LANG); } catch (e) { return String(Math.round(n)); } };

  // ---------- state (this session only; a saved shape is a Places change) ----------
  var kind = "building", pts = [], name = "";
  function cur() { return T.shape(kind) || T.SHAPES[0]; }

  // ---------- map preview ----------
  var layer = L.layerGroup(), cross = null;
  function draw() {
    layer.clearLayers();
    if (!open || !pts.length) return;
    var s = cur(), opt = { color: "#ff2bd6", weight: 4, fillOpacity: 0.15, interactive: false };
    if (pts.length > 1) layer.addLayer(s.shp === "area" && pts.length > 2 ? L.polygon(pts, opt) : L.polyline(pts, opt));
    pts.forEach(function (q, i) {
      layer.addLayer(L.circleMarker(q, { radius: i === pts.length - 1 ? 7 : 5, color: "#fff", weight: 2, fillColor: "#ff2bd6", fillOpacity: 1, interactive: false }));
    });
  }
  function showCross(on) {
    if (!cross) {
      cross = el("div", "poi-cross trace-cross");
      cross.innerHTML = '<svg width="40" height="40" viewBox="0 0 40 40"><path d="M20 4v12M20 24v12M4 20h12M24 20h12" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><circle cx="20" cy="20" r="3" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
      document.body.appendChild(cross);
    }
    cross.hidden = !on;
  }
  // The visible map centre (the sheet covers the lower part on phones), as poi.js aim().
  function aim() {
    var sz = map.getSize(), h = 0;
    try { if (window.matchMedia("(max-width: 480px)").matches && !sheet.hidden) h = sheet.offsetHeight; } catch (e) {}
    return map.containerPointToLatLng([sz.x / 2, Math.max(20, (sz.y - h) / 2)]);
  }
  function addPoint(ll) {
    if (map.getZoom() < MIN_ZOOM) { toast(t("err.zoom")); return; }
    if (pts.length >= T.MAX) { toast(t("err.many", { n: T.MAX })); return; }
    var q = [Math.round(ll.lat * 1e7) / 1e7, Math.round(ll.lng * 1e7) / 1e7], l = pts[pts.length - 1];
    if (l && l[0] === q[0] && l[1] === q[1]) return;
    pts.push(q);
    draw(); render();
  }
  map.on("click", function (e) { if (open) addPoint(e.latlng); });

  function save() {
    var s = cur(), why = T.check(s.shp, pts);
    if (why) { toast(t("err." + why, { n: T.MAX })); return; }
    var P = window.__orosMapsPoi;
    var key = P && P.addShape ? P.addShape(s.shp, pts, T.tagsFor(s.id, name)) : "";
    if (!key) { toast(t("fail")); return; }
    pts = []; name = "";
    toast(t("saved"));
    setMode(false);
    P.show(key);
  }

  // ---------- the sheet ----------
  var sheet = null, open = false;
  function setH() {
    var h = 0;
    document.querySelectorAll(".osm-sheet").forEach(function (s) { if (!s.hidden) h = Math.max(h, s.offsetHeight); });
    document.body.style.setProperty("--osm-h", h + "px");
  }
  window.addEventListener("oros-maps-mode", function (e) { if (open && e.detail !== "trace") setMode(false); });
  function setMode(on) {
    if (on && !open) { try { window.dispatchEvent(new CustomEvent("oros-maps-mode", { detail: "trace" })); } catch (e) {} }
    open = !!on;
    sheet.hidden = !open;
    document.body.classList.toggle("osm-mode", open || document.querySelectorAll(".osm-sheet:not([hidden])").length > 0);
    showCross(open);
    if (open) { layer.addTo(map); if (map.getZoom() < MIN_ZOOM) map.setZoom(MIN_ZOOM); render(); }
    else { map.removeLayer(layer); sheet.textContent = ""; }
    draw();
    setH();
  }
  function render() {
    if (!open) return;
    var keep = document.activeElement && document.activeElement.classList && document.activeElement.classList.contains("trace-name");
    sheet.textContent = "";
    var h = el("header", "");
    var P = window.__orosMapsPoi;
    if (P) {
      var bk = button("‹", "osm-iconbtn scrib-back", function () { setMode(false); P.setMode(true); });
      bk.setAttribute("aria-label", t("back")); bk.title = t("back");
      h.appendChild(bk);
    }
    var ht = el("h3", "", t("title"));
    ht.appendChild(el("span", "trace-exp", t("exp")));
    h.appendChild(ht);
    var c = button("", "osm-iconbtn osm-close", function () { setMode(false); });
    c.setAttribute("aria-label", t("close")); c.title = t("close");
    c.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    h.appendChild(c);
    sheet.appendChild(h);
    var body = el("div", "osm-body");
    body.appendChild(el("p", "osm-small", t("hint")));
    var lab = el("label", "osm-lab", t("kind"));
    var sel = el("select", "osm-in trace-kind");
    [["line", t("lines")], ["area", t("areas")]].forEach(function (g) {
      var og = el("optgroup");
      og.label = g[1];
      T.SHAPES.filter(function (s) { return s.shp === g[0]; }).forEach(function (s) {
        var o = el("option", "", t("s." + s.id));
        o.value = s.id; o.selected = s.id === kind;
        og.appendChild(o);
      });
      sel.appendChild(og);
    });
    sel.addEventListener("change", function () { kind = sel.value; draw(); render(); });
    lab.appendChild(sel);
    body.appendChild(lab);
    var s = cur();
    var st = !pts.length ? t("stat0") : s.shp === "area" ? t("stat.area", { n: pts.length, a: fmt(T.area(pts)) }) : t("stat.line", { n: pts.length, m: fmt(T.length(pts)) });
    body.appendChild(el("p", "osm-hint trace-stat", st));
    var row = el("div", "osm-actions");
    row.appendChild(button(t("add"), "osm-btn primary trace-add", function () { addPoint(aim()); }));
    var u = button(t("undo"), "osm-btn trace-undo", function () { pts.pop(); draw(); render(); });
    u.disabled = !pts.length;
    row.appendChild(u);
    var cl = button(t("clear"), "osm-btn trace-clear", function () { pts = []; draw(); render(); });
    cl.disabled = !pts.length;
    row.appendChild(cl);
    body.appendChild(row);
    var nl = el("label", "osm-lab", t("name"));
    var ni = el("input", "osm-in trace-name");
    ni.type = "text"; ni.maxLength = 255; ni.value = name;
    ni.addEventListener("input", function () { name = ni.value; });
    nl.appendChild(ni);
    body.appendChild(nl);
    var sv = button(t("save"), "osm-btn primary trace-save", save);
    sv.disabled = !!T.check(s.shp, pts) && T.check(s.shp, pts) === "few";
    body.appendChild(sv);
    sheet.appendChild(body);
    if (keep) ni.focus();
    setH();
  }

  sheet = el("aside", "osm-sheet trace-sheet");
  sheet.id = "trace-panel";
  sheet.setAttribute("aria-label", t("title"));
  sheet.hidden = true;
  document.body.appendChild(sheet);
  try { new ResizeObserver(setH).observe(sheet); } catch (e) {}

  window.__orosMapsTrace = {
    setMode: setMode, isOpen: function () { return open; },
    points: function () { return pts.slice(); }
  };
})();
