// ============================================================
// orOS Maps — scribbles.js (maps wave E7, v1.0.0)
//
// Scribbles as in Every Door: draw a line with a finger or write a short
// text on the map while surveying, to map it later. They stay yours:
// synced through the slice "mapsscrib" (scribbles-core.js), never sent
// to OpenStreetMap. Opened from Places (poi.js) with "Scribbles"; shown
// on the map while any OSM sheet (places, quests, scribbles…) is open.
// Text goes on the page with textContent only.
// ============================================================
(function () {
  "use strict";
  var S = window.OrosMapsScribbles;
  var A = window.OrosMapsApi;
  var O = window.OrosMapsOSM;
  var H = window.__orosMapsHost;
  if (!S || !H || !H.map || !window.L) return;
  var map = H.map;
  var LANG = window.orosI18n ? window.orosI18n.lang() : (H.lang === "el" ? "el" : "en");
  var DATA_KEY = "oros-maps-scrib-data";

  var STR = {
    en: {
      "scr.title": "Scribbles", "scr.btn": "Scribbles",
      "scr.hint": "Lines and notes for yourself while you survey, to map later. They sync to your devices and never go to OpenStreetMap.",
      "scr.draw": "Draw", "scr.drawing": "Drawing: drag on the map", "scr.text": "Text", "scr.text.ph": "e.g. 3 shops, new path",
      "scr.text.put": "Put it at the crosshair", "scr.color": "Colour", "scr.count": "{n} scribbles", "scr.none": "No scribbles yet.",
      "scr.del": "Delete", "scr.delall": "Delete all", "scr.delall.sure": "Tap again to delete all {n}",
      "scr.show": "Show", "scr.back": "Back to places", "scr.close": "Close", "scr.saved": "Scribble kept",
      "scr.line": "Line", "scr.c0": "Pink", "scr.c1": "Yellow", "scr.c2": "Blue", "scr.c3": "Orange"
    },
    el: {
      "scr.title": "Σκαριφήματα", "scr.btn": "Σκαριφήματα",
      "scr.hint": "Γραμμές και σημειώσεις για σένα την ώρα της καταγραφής, για να τα χαρτογραφήσεις μετά. Συγχρονίζονται στις συσκευές σου και δεν πάνε ποτέ στο OpenStreetMap.",
      "scr.draw": "Σχεδίαση", "scr.drawing": "Σχεδίαση: σύρε πάνω στον χάρτη", "scr.text": "Κείμενο", "scr.text.ph": "π.χ. 3 μαγαζιά, νέο μονοπάτι",
      "scr.text.put": "Βάλ' το στο σταυρόνημα", "scr.color": "Χρώμα", "scr.count": "{n} σκαριφήματα", "scr.none": "Δεν υπάρχουν σκαριφήματα ακόμα.",
      "scr.del": "Διαγραφή", "scr.delall": "Διαγραφή όλων", "scr.delall.sure": "Πάτα ξανά για διαγραφή και των {n}",
      "scr.show": "Δείξε", "scr.back": "Πίσω στα μέρη", "scr.close": "Κλείσιμο", "scr.saved": "Το σκαρίφημα κρατήθηκε",
      "scr.line": "Γραμμή", "scr.c0": "Ροζ", "scr.c1": "Κίτρινο", "scr.c2": "Μπλε", "scr.c3": "Πορτοκαλί"
    }
  };
  if (window.orosI18n) window.orosI18n.table(STR, "maps", LANG);
  function t(k, vars) {
    k = "scr." + k;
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
  function devId() { try { return A && A.deviceId ? A.deviceId() : "dev0"; } catch (e) { return "dev0"; } }
  function newId() {
    var r = O && O.randomString ? O.randomString(14) : Math.random().toString(36).slice(2) + Date.now().toString(36);
    return r.toLowerCase().replace(/[^a-z0-9]/g, "0").slice(0, 20);
  }

  // ---------- synced slice "mapsscrib" ----------
  var data = S.normalize(null), suppress = false;
  function syncApi() {
    try { return (window.parent && window.parent.orosSync) || window.orosSync || null; }
    catch (e) { return window.orosSync || null; }
  }
  function loadData() {
    var raw = null;
    try { raw = localStorage.getItem(DATA_KEY); } catch (e) {}
    if (!raw) return;
    try { data = S.normalize(JSON.parse(raw)); }
    catch (e) { try { localStorage.setItem("oros-maps-scrib-rescue", raw); } catch (e2) {} }
  }
  function saveData() {
    data = S.normalize(data);
    try { localStorage.setItem(DATA_KEY, JSON.stringify(data)); }
    catch (e) { toast(H.storeFull || "Storage is full"); return false; }
    if (!suppress) { var api = syncApi(); if (api && api.markDirty) api.markDirty(); }
    return true;
  }
  function stampNow(prev) { return Math.max(Date.now(), (prev || 0) + 1); }
  function items() { return Object.keys(data.items).map(function (k) { return data.items[k]; }); }
  function add(x) {
    x.id = x.id || newId(); x.dev = devId(); x.m = stampNow(0); x.c = x.c || color;
    var n = S.normItem(x);
    if (!n) return null;
    data.items[n.id] = n;
    if (!saveData()) return null;
    paint(); render();
    return n.id;
  }
  function drop(id) { data = S.drop(data, id); saveData(); paint(); render(); }

  // ---------- map layer ----------
  var layer = L.layerGroup(), shown = false;
  function paint() {
    layer.clearLayers();
    items().forEach(function (x) {
      var lay;
      if (x.k === "line") {
        lay = L.polyline(x.pts, { color: x.c, weight: 5, opacity: 0.9, lineCap: "round", lineJoin: "round", className: "scrib-line" });
      } else {
        var h = el("span", "");
        h.textContent = x.text;
        h.style.borderColor = x.c;
        lay = L.marker(x.pts[0], { icon: L.divIcon({ className: "scrib-t", html: h, iconSize: null, iconAnchor: [0, 0] }), keyboard: false });
      }
      lay.on("click", function () { if (open) pop(x, lay); });
      layer.addLayer(lay);
    });
  }
  function pop(x, lay) {
    var w = el("div", "scrib-pop");
    w.appendChild(el("b", "", x.k === "text" ? x.text : t("line")));
    w.appendChild(button(t("del"), "osm-mini danger scrib-del1", function () { map.closePopup(); drop(x.id); }));
    var ll = x.k === "text" ? x.pts[0] : x.pts[Math.floor(x.pts.length / 2)];
    L.popup({ closeButton: true }).setLatLng(ll).setContent(w).openOn(map);
  }
  // Shown while an OSM sheet is open (body.osm-mode, set by every sheet).
  function syncShown() {
    var want = document.body.classList.contains("osm-mode") || open;
    if (want === shown) return;
    shown = want;
    if (shown) layer.addTo(map); else map.removeLayer(layer);
  }

  // ---------- drawing ----------
  var drawing = false, pts = [], ghost = null, color = S.COLORS[0], ptrId = null;
  var cont = map.getContainer();
  function setDraw(on) {
    drawing = !!on;
    if (drawing) { map.dragging.disable(); cont.classList.add("scrib-drawing"); }
    else { map.dragging.enable(); cont.classList.remove("scrib-drawing"); endLine(false); }
    render();
  }
  function llOf(ev) {
    var r = cont.getBoundingClientRect();
    var ll = map.containerPointToLatLng([ev.clientX - r.left, ev.clientY - r.top]);
    return [ll.lat, ll.lng];
  }
  cont.addEventListener("pointerdown", function (ev) {
    if (!drawing || ptrId !== null || (ev.target && ev.target.closest && ev.target.closest(".leaflet-control"))) return;
    ptrId = ev.pointerId;
    try { cont.setPointerCapture(ev.pointerId); } catch (e) {}
    pts = [llOf(ev)];
    ghost = L.polyline(pts, { color: color, weight: 5, opacity: 0.9, interactive: false }).addTo(map);
    ev.preventDefault();
  });
  cont.addEventListener("pointermove", function (ev) {
    if (!drawing || ev.pointerId !== ptrId) return;
    pts.push(llOf(ev));
    if (ghost) ghost.setLatLngs(pts);
    ev.preventDefault();
  });
  function endLine(keep) {
    if (ghost) { map.removeLayer(ghost); ghost = null; }
    var p = S.thin(pts, 2);
    pts = []; ptrId = null;
    if (keep && p.length >= 2) { add({ k: "line", pts: p, c: color }); toast(t("saved")); }
  }
  cont.addEventListener("pointerup", function (ev) { if (drawing && ev.pointerId === ptrId) endLine(true); });
  cont.addEventListener("pointercancel", function (ev) { if (drawing && ev.pointerId === ptrId) endLine(false); });

  // ---------- the sheet ----------
  var sheet = null, open = false, sure = false, txtVal = "";
  function setH() {
    var h = 0;
    document.querySelectorAll(".osm-sheet").forEach(function (s) { if (!s.hidden) h = Math.max(h, s.offsetHeight); });
    document.body.style.setProperty("--osm-h", h + "px");
  }
  // The visible centre (on phones the sheet covers the lower map).
  function aim() {
    var sz = map.getSize(), h = 0;
    try { if (window.matchMedia("(max-width: 480px)").matches && sheet && !sheet.hidden) h = sheet.offsetHeight; } catch (e) {}
    return map.containerPointToLatLng([sz.x / 2, Math.max(20, (sz.y - h) / 2)]);
  }
  var cross = null;
  function showCross(on) {
    if (!cross) {
      cross = el("div", "poi-cross scrib-cross");
      cross.innerHTML = '<svg width="40" height="40" viewBox="0 0 40 40"><path d="M20 4v12M20 24v12M4 20h12M24 20h12" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><circle cx="20" cy="20" r="3" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
      document.body.appendChild(cross);
    }
    cross.hidden = !on;
  }
  window.addEventListener("oros-maps-mode", function (e) { if (open && e.detail !== "scrib") setMode(false); });
  function setMode(on) {
    if (on && !open) { try { window.dispatchEvent(new CustomEvent("oros-maps-mode", { detail: "scrib" })); } catch (e) {} }
    open = !!on; sure = false;
    sheet.hidden = !open;
    document.body.classList.toggle("osm-mode", open || document.querySelectorAll(".osm-sheet:not([hidden])").length > 0);
    if (!open) { if (drawing) setDraw(false); showCross(false); sheet.textContent = ""; }
    else render();
    syncShown();
    setH();
  }
  function render() {
    if (!open) return;
    sheet.textContent = "";
    var h = el("header", "");
    var P = window.__orosMapsPoi;
    if (P) {
      var bk = button("‹", "osm-iconbtn scrib-back", function () { setMode(false); P.setMode(true); });
      bk.setAttribute("aria-label", t("back")); bk.title = t("back");
      h.appendChild(bk);
    }
    h.appendChild(el("h3", "", t("title")));
    var c = button("", "osm-iconbtn osm-close", function () { setMode(false); });
    c.setAttribute("aria-label", t("close")); c.title = t("close");
    c.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    h.appendChild(c);
    sheet.appendChild(h);
    var body = el("div", "osm-body");
    body.appendChild(el("p", "osm-small", t("hint")));
    // colours
    var cr = el("div", "scrib-colors");
    cr.setAttribute("role", "radiogroup"); cr.setAttribute("aria-label", t("color"));
    S.COLORS.forEach(function (col, i) {
      var b = button("", "scrib-col" + (col === color ? " on" : ""), function () { color = col; render(); });
      b.style.background = col;
      b.setAttribute("role", "radio"); b.setAttribute("aria-checked", col === color ? "true" : "false");
      b.setAttribute("aria-label", t("c" + i)); b.title = t("c" + i);
      cr.appendChild(b);
    });
    body.appendChild(cr);
    var row = el("div", "osm-actions");
    var d = button(drawing ? t("drawing") : t("draw"), "osm-btn scrib-draw" + (drawing ? " primary" : ""), function () { setDraw(!drawing); });
    d.setAttribute("aria-pressed", drawing ? "true" : "false");
    row.appendChild(d);
    body.appendChild(row);
    // text at the crosshair
    showCross(!drawing);
    var lab = el("label", "osm-lab", t("text"));
    var inp = el("input", "osm-in scrib-in");
    inp.maxLength = S.LIM.text; inp.placeholder = t("text.ph"); inp.value = txtVal;
    inp.addEventListener("input", function () { txtVal = inp.value; });
    lab.appendChild(inp);
    body.appendChild(lab);
    var tr = el("div", "osm-actions");
    tr.appendChild(button(t("text.put"), "osm-btn scrib-put", function () {
      var a = aim();
      if (add({ k: "text", text: inp.value, pts: [[a.lat, a.lng]], c: color })) { txtVal = ""; toast(t("saved")); render(); }
      else inp.focus();
    }));
    body.appendChild(tr);
    // list
    var list = items().sort(function (a, b) { return b.m - a.m; });
    body.appendChild(el("p", "osm-hint scrib-count", list.length ? t("count", { n: list.length }) : t("none")));
    if (list.length) {
      var ul = el("ul", "osm-list scrib-list");
      list.slice(0, 50).forEach(function (x) {
        var li = el("li", "osm-row");
        var sw = el("span", "scrib-sw"); sw.style.background = x.c; li.appendChild(sw);
        var b = el("div", "osm-row-body");
        b.appendChild(el("div", "osm-row-t", x.k === "text" ? x.text : t("line")));
        b.appendChild(el("div", "osm-row-s", new Date(x.m).toLocaleDateString(window.orosI18n ? window.orosI18n.locale(LANG) : LANG, { day: "numeric", month: "short" })));
        li.appendChild(b);
        li.appendChild(button(t("show"), "osm-mini", function () {
          if (x.k === "text") map.setView(x.pts[0], Math.max(map.getZoom(), 18));
          else map.fitBounds(L.latLngBounds(x.pts), { maxZoom: 19, padding: [30, 30] });
        }));
        li.appendChild(button(t("del"), "osm-mini danger scrib-del", function () { drop(x.id); }));
        ul.appendChild(li);
      });
      body.appendChild(ul);
      body.appendChild(button(sure ? t("delall.sure", { n: list.length }) : t("delall"), "osm-btn danger scrib-delall" + (sure ? " on" : ""), function () {
        if (!sure) { sure = true; render(); return; }
        sure = false;
        list.forEach(function (x) { data = S.drop(data, x.id); });
        saveData(); paint(); render();
      }));
    }
    sheet.appendChild(body);
    setH();
  }

  function boot() {
    loadData();
    sheet = el("aside", "osm-sheet scrib-sheet");
    sheet.id = "scrib-panel";
    sheet.setAttribute("aria-label", t("title"));
    sheet.hidden = true;
    document.body.appendChild(sheet);
    try { new ResizeObserver(setH).observe(sheet); } catch (e) {}
    paint();
    try { new MutationObserver(syncShown).observe(document.body, { attributes: true, attributeFilter: ["class"] }); } catch (e) {}
    syncShown();
    var api = syncApi();
    if (api && typeof api.registerSlice === "function") {
      api.registerSlice("mapsscrib", function () { return S.normalize(data); }, function (d) {
        if (!d || typeof d !== "object") return;
        data = S.normalize(JSON.parse(JSON.stringify(d)));
        suppress = true;
        try { localStorage.setItem(DATA_KEY, JSON.stringify(data)); } catch (e) {}
        suppress = false;
        paint(); render();
      }, DATA_KEY, S.merge);
    }
    window.addEventListener("storage", function (e) { if (e.key === DATA_KEY) { loadData(); paint(); render(); } });
  }

  window.__orosMapsScrib = {
    data: function () { return S.normalize(data); },
    setMode: setMode, isOpen: function () { return open; },
    add: function (x) { return add(x); }, drop: drop, draw: setDraw
  };
  boot();
})();
