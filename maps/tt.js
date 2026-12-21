// ============================================================
// orOS Maps — tt.js (my timetables, transit wave T10, v1.0.0)
//
// KTEL coaches, ferries and other lines that publish no open data:
//   - "My timetables" in the public transport sheet: each timetable's
//     next departures, labelled "Your timetable" (and "estimate" once
//     its "valid until" day has passed), the stop to walk to, and
//     whether you can make it when your location is known.
//   - The departures of your timetables that leave near a stop also
//     show on that stop's board.
//   - Write the times, or read them from a photo or a PDF of the
//     timetable: a PDF's own text first, else the picture is read on
//     the device with the shared text recognition (../ocrkit.js,
//     Tesseract, after the device's one yes to the download). Each
//     direction found becomes a choice; nothing is saved before Save.
//   Timetables sync in the slice "mapstt" (tt-core.js).
//
// Safety: what was read or typed reaches the page only through
// textContent; links only https (tt-core.js cleanSrc).
// ============================================================
(function () {
  "use strict";
  var TT = window.OrosMapsTT;
  var X = window.OrosMapsTransit;
  var H = window.__orosMapsHost;
  if (!TT || !X || !H || !H.map) return;
  var LANG = window.orosI18n ? window.orosI18n.lang() : (H.lang === "el" ? "el" : "en");
  var DATA_KEY = "oros-maps-tt-data";
  var NEAR_M = 300;               // a timetable's stop this close to a board's stop shows there
  var MAX_FILE = 40 * 1024 * 1024, PDF_PAGES = 4, SCAN_PAGES = 2;
  var EMOJI = { coach: "🚌", ferry: "⛴", other: "🚏" };

  var STR = {
    en: {
      "tt.title": "My timetables",
      "tt.intro": "For KTEL coaches, ferries and other lines without open data: write the times, or read them from a photo or PDF of the timetable. They are yours and sync with your devices.",
      "tt.add": "Add a timetable", "tt.read": "From a photo or PDF",
      "tt.yours": "Your timetable", "tt.est": "estimate: valid until {d}",
      "tt.next": "Next {t}", "tt.then": "then {t}", "tt.none": "No departure in the next 7 days.",
      "tt.in": "in {m} min", "tt.tomorrow": "tomorrow {t}",
      "tt.walk": "{m} min on foot to the stop",
      "tt.catch.ok": "You'll make it", "tt.catch.run": "Hurry", "tt.catch.miss": "Too late, take the next one",
      "tt.edit": "Edit", "tt.show": "Stop on the map", "tt.route": "How to get to the stop",
      "tt.near": "Your timetables near here",
      "tt.new": "New timetable", "tt.change": "Edit timetable",
      "tt.name": "Name", "tt.name.ph": "e.g. KTEL Athens – Patras",
      "tt.mode": "Kind", "tt.mode.coach": "KTEL coach", "tt.mode.ferry": "Ferry", "tt.mode.other": "Other",
      "tt.from": "Leaves from (stop or port)", "tt.to": "Goes to",
      "tt.here": "Stop = map centre", "tt.here.set": "Stop on the map ✓", "tt.here.clear": "Remove the point",
      "tt.days": "Days", "tt.times": "Departure times", "tt.times.ph": "06:00 07:30 09:15 …",
      "tt.until": "Valid until (optional)", "tt.note": "Note (optional)", "tt.src": "Link to the timetable (optional, https)",
      "tt.save": "Save", "tt.delete": "Delete", "tt.cancel": "Cancel", "tt.close": "Close",
      "tt.del.ask": "Delete the timetable “{n}”?", "tt.saved": "Timetable saved", "tt.deleted": "Timetable deleted",
      "tt.err.name": "Give the timetable a name.", "tt.err.times": "Write at least one time, like 07:30.",
      "tt.err.full": "That's the most timetables you can keep.", "tt.err.store": "Storage is full",
      "tt.read.photo": "Photo…", "tt.read.pdf": "PDF…", "tt.read.title": "Read a timetable",
      "tt.read.hint": "Times, days and directions are found in the text. Check them before you save.",
      "tt.ocr.ask": "Maps reads the text with the same recognition as Files and Scanner & PDF (Greek and English). The first time it downloads the engine once; the picture never leaves this device.",
      "tt.ocr.yes": "Download and read",
      "tt.reading": "Reading… {p}%", "tt.reading.pdf": "Reading the PDF…", "tt.stop": "Stop",
      "tt.found": "Found {n} directions. Which one?", "tt.found.times": "{n} times",
      "tt.fail": "No times were found. Try a sharper photo, or write them.", "tt.offline": "The text recognition could not be downloaded. Try again online.",
      "tt.big": "This file is too big."
    },
    el: {
      "tt.title": "Τα δρομολόγιά μου",
      "tt.intro": "Για ΚΤΕΛ, πλοία και άλλες γραμμές χωρίς ανοιχτά δεδομένα: γράψε τις ώρες ή διάβασέ τες από φωτογραφία ή PDF του δρομολογίου. Είναι δικά σου και συγχρονίζονται στις συσκευές σου.",
      "tt.add": "Νέο δρομολόγιο", "tt.read": "Από φωτογραφία ή PDF",
      "tt.yours": "Δικό σου δρομολόγιο", "tt.est": "εκτίμηση: ίσχυε έως {d}",
      "tt.next": "Επόμενο {t}", "tt.then": "μετά {t}", "tt.none": "Καμία αναχώρηση τις επόμενες 7 μέρες.",
      "tt.in": "σε {m}′", "tt.tomorrow": "αύριο {t}",
      "tt.walk": "{m}′ με τα πόδια ως τη στάση",
      "tt.catch.ok": "Προλαβαίνεις", "tt.catch.run": "Τρέξε", "tt.catch.miss": "Δεν προλαβαίνεις, πάρε το επόμενο",
      "tt.edit": "Αλλαγή", "tt.show": "Η στάση στον χάρτη", "tt.route": "Πώς πάω στη στάση",
      "tt.near": "Τα δρομολόγιά σου εδώ κοντά",
      "tt.new": "Νέο δρομολόγιο", "tt.change": "Αλλαγή δρομολογίου",
      "tt.name": "Όνομα", "tt.name.ph": "π.χ. ΚΤΕΛ Αθήνα – Πάτρα",
      "tt.mode": "Είδος", "tt.mode.coach": "Λεωφορείο ΚΤΕΛ", "tt.mode.ferry": "Πλοίο", "tt.mode.other": "Άλλο",
      "tt.from": "Αναχωρεί από (στάση ή λιμάνι)", "tt.to": "Πηγαίνει",
      "tt.here": "Στάση = κέντρο χάρτη", "tt.here.set": "Στάση στον χάρτη ✓", "tt.here.clear": "Αφαίρεση σημείου",
      "tt.days": "Μέρες", "tt.times": "Ώρες αναχώρησης", "tt.times.ph": "06:00 07:30 09:15 …",
      "tt.until": "Ισχύει έως (προαιρετικά)", "tt.note": "Σημείωση (προαιρετικά)", "tt.src": "Σύνδεσμος του δρομολογίου (προαιρετικά, https)",
      "tt.save": "Αποθήκευση", "tt.delete": "Διαγραφή", "tt.cancel": "Άκυρο", "tt.close": "Κλείσιμο",
      "tt.del.ask": "Διαγραφή του δρομολογίου «{n}»;", "tt.saved": "Το δρομολόγιο αποθηκεύτηκε", "tt.deleted": "Το δρομολόγιο διαγράφηκε",
      "tt.err.name": "Δώσε όνομα στο δρομολόγιο.", "tt.err.times": "Γράψε τουλάχιστον μία ώρα, π.χ. 07:30.",
      "tt.err.full": "Έφτασες τα περισσότερα δρομολόγια που μπορείς να κρατάς.", "tt.err.store": "Ο χώρος αποθήκευσης γέμισε",
      "tt.read.photo": "Φωτογραφία…", "tt.read.pdf": "PDF…", "tt.read.title": "Ανάγνωση δρομολογίου",
      "tt.read.hint": "Ώρες, μέρες και κατευθύνσεις βρίσκονται από το κείμενο. Έλεγξέ τες πριν την αποθήκευση.",
      "tt.ocr.ask": "Οι Χάρτες διαβάζουν το κείμενο με την ίδια αναγνώριση που έχουν τα Αρχεία και ο Σαρωτής & PDF (ελληνικά και αγγλικά). Την πρώτη φορά κατεβάζουν μία φορά τη μηχανή· η εικόνα δεν φεύγει ποτέ από τη συσκευή.",
      "tt.ocr.yes": "Λήψη και ανάγνωση",
      "tt.reading": "Ανάγνωση… {p}%", "tt.reading.pdf": "Ανάγνωση του PDF…", "tt.stop": "Διακοπή",
      "tt.found": "Βρέθηκαν {n} κατευθύνσεις. Ποια θέλεις;", "tt.found.times": "{n} ώρες",
      "tt.fail": "Δεν βρέθηκαν ώρες. Δοκίμασε πιο καθαρή φωτογραφία ή γράψε τες.", "tt.offline": "Η αναγνώριση κειμένου δεν κατέβηκε. Δοκίμασε ξανά με σύνδεση.",
      "tt.big": "Το αρχείο είναι πολύ μεγάλο."
    }
  };
  if (window.orosI18n) window.orosI18n.table(STR, "maps", LANG);
  function loc() { return window.orosI18n ? window.orosI18n.locale(LANG) : LANG; }
  function t(k, vars) {
    k = "tt." + k;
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
  function syncApi() {
    try { return (window.parent && window.parent.orosSync) || window.orosSync || null; }
    catch (e) { return window.orosSync || null; }
  }
  function refresh() {
    var T = window.__orosMapsTransit;
    if (T && T.refresh) T.refresh();
  }

  // ---------- data ----------
  var data = TT.normalize(null), suppress = false;
  function loadData() {
    var raw = null;
    try { raw = localStorage.getItem(DATA_KEY); } catch (e) {}
    if (!raw) return;
    try { data = TT.normalize(JSON.parse(raw)); }
    catch (e) { try { localStorage.setItem("oros-maps-tt-rescue", raw); } catch (e2) {} }
  }
  function saveData(next) {
    try { localStorage.setItem(DATA_KEY, JSON.stringify(next)); }
    catch (e) { toast(t("err.store")); return false; }
    data = next;
    if (!suppress) { var api = syncApi(); if (api && api.markDirty) api.markDirty(); }
    refresh();
    return true;
  }
  function sliceGet() { return TT.normalize(data); }
  function sliceSet(d) {
    if (!d || typeof d !== "object") return;
    data = TT.normalize(JSON.parse(JSON.stringify(d)));
    suppress = true;
    try { localStorage.setItem(DATA_KEY, JSON.stringify(data)); } catch (e) {}
    suppress = false;
    refresh();
  }

  // ---------- what a row says ----------
  function dayName(i) {
    try { return new Date(2026, 0, 5 + i).toLocaleDateString(loc(), { weekday: "short" }); }
    catch (e) { return ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"][i]; }
  }
  function fmtYmd(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || "");
    if (!m) return s || "";
    try { return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(loc(), { day: "numeric", month: "short" }); }
    catch (e) { return s; }
  }
  function when(x, now) {
    if (x.day === 0) {
      var min = Math.round((x.at - now) / 60000);
      return min <= 90 ? x.hhmm + " (" + t("in", { m: min }) + ")" : x.hhmm;
    }
    if (x.day === 1) return t("tomorrow", { t: x.hhmm });
    var d = new Date(x.at);
    return dayName((d.getDay() + 6) % 7) + " " + x.hhmm;
  }
  function myPos() { return H.knownPos ? H.knownPos() : null; }
  function walkTo(tt) {
    var me = myPos();
    if (!me || !tt.from || tt.from.lat == null) return null;
    return X.walkMin(X.distM(me[0], me[1], tt.from.lat, tt.from.lon));
  }
  function row(tt, now, compact) {
    var li = el("li", "trn-tt-i");
    var top = el("div", "trn-tt-top");
    top.appendChild(el("b", "", (EMOJI[tt.mode] || EMOJI.other) + " " + tt.name));
    var ends = [tt.from.name, tt.to.name].filter(Boolean).join(" → ");
    if (ends && ends !== tt.name) top.appendChild(el("span", "osm-small trn-tt-ends", ends));
    li.appendChild(top);
    var d = TT.deps(tt, now, 3);
    if (!d.length) li.appendChild(el("div", "osm-small", t("none")));
    else {
      var line = el("div", "trn-tt-next");
      line.appendChild(el("b", "", t("next", { t: when(d[0], now) })));
      var more = d.slice(1).map(function (x) { return when(x, now); });
      if (more.length) line.appendChild(el("span", "osm-small", " · " + t("then", { t: more.join(", ") })));
      li.appendChild(line);
      var lab = el("div", "osm-small trn-tt-src" + (d[0].est ? " est" : ""), t("yours") + (d[0].est ? " · " + t("est", { d: fmtYmd(tt.until) }) : ""));
      li.appendChild(lab);
      var w = walkTo(tt);
      if (w != null) {
        var c = el("div", "osm-small trn-tt-walk", t("walk", { m: w }));
        var v = X.catchVerdict(d[0].at, now, w);
        if (v) { c.appendChild(document.createTextNode(" · ")); c.appendChild(el("span", "trn-catch " + v, t("catch." + v))); }
        li.appendChild(c);
      }
    }
    if (tt.note && !compact) li.appendChild(el("div", "osm-small trn-tt-note", tt.note));
    var acts = el("div", "trn-row");
    if (!compact) acts.appendChild(button(t("edit"), "osm-mini trn-tt-edit", function () { editor(tt, null); }));
    if (tt.from.lat != null) {
      acts.appendChild(button(t("show"), "osm-mini trn-tt-show", function () { showStop(tt); }));
      if (!compact) acts.appendChild(button(t("route"), "osm-mini trn-tt-route", function () {
        var T = window.__orosMapsTransit;
        if (T && T.open) T.open({ me: true }, { lat: tt.from.lat, lon: tt.from.lon, name: tt.from.name || tt.name });
      }));
    }
    if (tt.src && !compact) {
      var a = el("a", "osm-mini trn-tt-link", "↗");
      a.href = tt.src; a.target = "_blank"; a.rel = "noopener noreferrer";
      a.setAttribute("aria-label", t("src"));
      acts.appendChild(a);
    }
    if (acts.childNodes.length) li.appendChild(acts);
    return li;
  }
  var stopPopup = null;
  function showStop(tt) {
    var ll = [tt.from.lat, tt.from.lon];
    H.map.setView(ll, Math.max(H.map.getZoom(), 17));
    var box = el("div", "trn-tt-pop");
    box.appendChild(el("b", "", (EMOJI[tt.mode] || EMOJI.other) + " " + (tt.from.name || tt.name)));
    box.appendChild(el("div", "osm-small", tt.name));
    if (stopPopup) H.map.closePopup(stopPopup);
    stopPopup = window.L.popup({ autoPan: true }).setLatLng(ll).setContent(box).openOn(H.map);
  }
  function sorted(now) {
    return TT.order(data, LANG).map(function (id) { return data.tts[id]; }).sort(function (a, b) {
      var x = TT.deps(a, now, 1)[0], y = TT.deps(b, now, 1)[0];
      return (x ? x.at : Infinity) - (y ? y.at : Infinity);
    });
  }

  // ---------- the sections in the transit sheet ----------
  function planSection(body) {
    var box = el("div", "trn-pk trn-tt");
    box.appendChild(el("h4", "trn-pk-h", t("title")));
    var now = Date.now(), list = sorted(now);
    if (!list.length) box.appendChild(el("p", "osm-small", t("intro")));
    else {
      var ul = el("ul", "osm-list trn-tt-list");
      list.forEach(function (tt) { ul.appendChild(row(tt, now, false)); });
      box.appendChild(ul);
    }
    var acts = el("div", "trn-row");
    acts.appendChild(button(t("add"), "osm-mini primary trn-tt-add", function () { editor(null, null); }));
    acts.appendChild(button(t("read"), "osm-mini trn-tt-read", function () { readDialog(null); }));
    box.appendChild(acts);
    body.appendChild(box);
  }
  function nearOf(lat, lon, now) {
    return sorted(now).filter(function (tt) {
      if (tt.from.lat == null) return false;
      var m = X.distM(lat, lon, tt.from.lat, tt.from.lon);
      return m != null && m <= NEAR_M;
    });
  }
  function boardSection(body, at) {
    if (!at || at.lat == null) return;
    var now = Date.now(), near = nearOf(at.lat, at.lon, now);
    if (!near.length) return;
    var box = el("div", "trn-pk trn-tt trn-tt-board");
    box.appendChild(el("h4", "trn-pk-h", t("near")));
    var ul = el("ul", "osm-list trn-tt-list");
    near.forEach(function (tt) { ul.appendChild(row(tt, now, true)); });
    box.appendChild(ul);
    body.appendChild(box);
  }

  // ---------- dialogs ----------
  function dialog(title) {
    var dlg = el("dialog", "osm-dlg trn-tt-dlg");
    dlg.appendChild(el("h3", "", title));
    function close() { if (dlg.open) dlg.close(); dlg.remove(); }
    dlg.addEventListener("cancel", function (ev) { ev.preventDefault(); close(); });
    return { dlg: dlg, close: close, show: function () { document.body.appendChild(dlg); dlg.showModal(); } };
  }
  function field(label, input) {
    var lab = el("label", "trn-tt-f");
    lab.appendChild(el("span", "osm-small", label));
    lab.appendChild(input);
    return lab;
  }
  function input(type, cls, value, ph) {
    var i = el(type === "textarea" ? "textarea" : "input", "osm-in " + cls);
    if (type !== "textarea") i.type = type;
    i.value = value || "";
    if (ph) i.placeholder = ph;
    return i;
  }

  // tt: an existing timetable, or null; pre: what a reading found
  function editor(tt, pre) {
    var cur = tt ? JSON.parse(JSON.stringify(tt)) : { name: "", mode: "coach", from: { name: "" }, to: { name: "" }, days: 127, times: [], until: "", note: "", src: "" };
    if (pre) {
      if (pre.name && !cur.name) cur.name = pre.name;
      if (pre.from) cur.from.name = cur.from.name || pre.from;
      if (pre.to) cur.to.name = cur.to.name || pre.to;
      if (pre.days) cur.days = pre.days;
      if (pre.mode) cur.mode = pre.mode;
      if (pre.times) cur.times = TT.cleanTimes(cur.times.concat(pre.times));
    }
    var d = dialog(t(tt ? "change" : "new"));
    var form = el("div", "trn-tt-form");
    var name = input("text", "trn-tt-name", cur.name, t("name.ph"));
    name.maxLength = TT.LIM.name;
    form.appendChild(field(t("name"), name));
    var mode = el("select", "osm-in trn-tt-mode");
    TT.MODES.forEach(function (m) { var o = el("option", "", EMOJI[m] + " " + t("mode." + m)); o.value = m; o.selected = m === cur.mode; mode.appendChild(o); });
    form.appendChild(field(t("mode"), mode));
    var from = input("text", "trn-tt-from", cur.from.name);
    from.maxLength = TT.LIM.place;
    form.appendChild(field(t("from"), from));
    var pt = cur.from.lat != null ? { lat: cur.from.lat, lon: cur.from.lon } : null;
    var ptRow = el("div", "trn-row trn-tt-pt");
    function paintPt() {
      ptRow.textContent = "";
      ptRow.appendChild(button(pt ? t("here.set") : t("here"), "osm-mini trn-tt-here" + (pt ? " on" : ""), function () {
        var c = H.map.getCenter();
        pt = { lat: c.lat, lon: c.lng };
        paintPt();
      }));
      if (pt) ptRow.appendChild(button(t("here.clear"), "osm-mini trn-tt-noh", function () { pt = null; paintPt(); }));
    }
    paintPt();
    form.appendChild(ptRow);
    var to = input("text", "trn-tt-to", cur.to.name);
    to.maxLength = TT.LIM.place;
    form.appendChild(field(t("to"), to));
    var days = el("div", "trn-tt-days");
    days.setAttribute("role", "group");
    days.setAttribute("aria-label", t("days"));
    var dayBoxes = [];
    for (var i = 0; i < 7; i++) (function (i) {
      var lab = el("label", "trn-tt-day");
      var cb = el("input", "");
      cb.type = "checkbox"; cb.checked = !!(cur.days & (1 << i));
      lab.appendChild(cb);
      lab.appendChild(el("span", "", dayName(i)));
      dayBoxes.push(cb);
      days.appendChild(lab);
    })(i);
    form.appendChild(field(t("days"), days));
    var times = input("textarea", "trn-tt-times", cur.times.join(" "), t("times.ph"));
    times.rows = 3;
    form.appendChild(field(t("times"), times));
    var until = input("date", "trn-tt-until", cur.until);
    form.appendChild(field(t("until"), until));
    var note = input("textarea", "trn-tt-note", cur.note);
    note.rows = 2; note.maxLength = TT.LIM.note;
    form.appendChild(field(t("note"), note));
    var src = input("url", "trn-tt-srcin", cur.src, "https://");
    src.maxLength = TT.LIM.src;
    form.appendChild(field(t("src"), src));
    var msg = el("p", "osm-hint trn-tt-msg");
    msg.setAttribute("role", "status");
    form.appendChild(msg);
    d.dlg.appendChild(form);

    var acts = el("div", "osm-actions");
    if (tt) acts.appendChild(button(t("delete"), "osm-btn danger trn-tt-del", function () {
      // the second tap deletes (the question shows after the first)
      if (!this.classList.contains("armed")) { msg.textContent = t("del.ask", { n: tt.name }); this.classList.add("armed"); return; }
      if (saveData(TT.remove(data, tt.id))) { d.close(); toast(t("deleted")); }
    }));
    acts.appendChild(button(t("cancel"), "osm-btn trn-tt-cancel", d.close));
    acts.appendChild(button(t("save"), "osm-btn primary trn-tt-save", function () {
      var mask = 0;
      dayBoxes.forEach(function (cb, k) { if (cb.checked) mask |= 1 << k; });
      var next = {
        id: tt ? tt.id : "", name: name.value, mode: mode.value,
        from: Object.assign({ name: from.value }, pt || {}), to: { name: to.value },
        days: mask || 127, times: TT.parseTimes(times.value.replace(/[,;]/g, " ")),
        until: until.value, note: note.value, src: src.value
      };
      var r = TT.put(data, next, Date.now());
      if (r.err) { msg.textContent = t("err." + r.err); return; }
      if (saveData(r.state)) { d.close(); toast(t("saved")); }
    }));
    d.dlg.appendChild(acts);
    d.show();
    name.focus();
  }

  // ---------- reading a photo or a PDF ----------
  var VQ = (function () {
    var s = document.querySelector('script[src*="tt.js"]');
    var m = s && /[?&]v=([^&]+)/.exec(s.getAttribute("src") || "");
    return m ? "?v=" + m[1] : "";
  })();
  function script(src, name, mod) {
    if (window[name]) return Promise.resolve(window[name]);
    return new Promise(function (res, rej) {
      var s = document.createElement("script");
      if (mod) s.type = "module";
      s.src = src;
      s.onload = function () { window[name] ? res(window[name]) : rej(new Error(name)); };
      s.onerror = function () { s.remove(); rej(new Error(name)); };
      document.head.appendChild(s);
    });
  }
  function ocr() { return script("../ocrkit.js" + VQ, "OrosOcr"); }
  function pdfjs() {
    return script("../vendor/pdfjs/pdf.min.js", "pdfjsLib", true).then(function (lib) {
      if (!lib.GlobalWorkerOptions.workerSrc) lib.GlobalWorkerOptions.workerSrc = "../vendor/pdfjs/pdf.worker.min.js";
      return lib;
    });
  }
  // A PDF page's text items as lines (top to bottom, left to right).
  function pageLines(items) {
    var rows = [];
    items.slice().sort(function (a, b) { return b.y - a.y || a.x - b.x; }).forEach(function (it) {
      var r = rows[rows.length - 1];
      if (r && Math.abs(r.y - it.y) <= 3) r.items.push(it); else rows.push({ y: it.y, items: [it] });
    });
    return rows.map(function (r) {
      return r.items.sort(function (a, b) { return a.x - b.x; }).map(function (i) { return i.s; }).join(" ").replace(/\s+/g, " ").trim();
    }).filter(Boolean).join("\n");
  }
  function pickFile(accept) {
    return new Promise(function (resolve) {
      var inp = document.createElement("input");
      inp.type = "file"; inp.accept = accept; inp.hidden = true;
      document.body.appendChild(inp);
      inp.addEventListener("change", function () { var f = inp.files && inp.files[0]; inp.remove(); resolve(f || null); });
      inp.addEventListener("cancel", function () { inp.remove(); resolve(null); });
      inp.click();
    });
  }

  function readDialog(tt) {
    var d = dialog(t("read.title"));
    d.dlg.appendChild(el("p", "osm-small", t("read.hint")));
    var st = el("div", "trn-tt-st");
    st.setAttribute("role", "status");
    d.dlg.appendChild(st);
    var job = null;
    var row1 = el("div", "osm-actions");
    var bPhoto = button(t("read.photo"), "osm-btn primary trn-tt-photo", function () { pickFile("image/*").then(function (f) { if (f) readImage(f); }); });
    var bPdf = button(t("read.pdf"), "osm-btn trn-tt-pdf", function () { pickFile(".pdf,application/pdf").then(function (f) { if (f) readPdf(f); }); });
    var bClose = button(t("cancel"), "osm-btn trn-tt-rclose", function () { if (job) job.stop = true; d.close(); });
    row1.appendChild(bClose); row1.appendChild(bPdf); row1.appendChild(bPhoto);
    d.dlg.appendChild(row1);
    d.dlg.addEventListener("close", function () { if (job) job.stop = true; });
    function busy(on) { bPhoto.disabled = bPdf.disabled = !!on; }
    function say(s) { st.textContent = ""; if (s) st.appendChild(el("p", "osm-small", s)); }
    function sayStop(s) {
      say(s);
      st.appendChild(button(t("stop"), "osm-mini trn-tt-stop", function () { if (job) job.stop = true; }));
    }
    function withOcr(fn) {
      busy(true);
      ocr().then(function (K) {
        if (K.allowed()) { fn(K); return; }
        busy(false);
        say(t("ocr.ask"));
        st.appendChild(button(t("ocr.yes"), "osm-mini primary trn-tt-ocryes", function () { K.allow(); busy(true); fn(K); }));
      }, function () { busy(false); say(t("offline")); });
    }
    function fail(e) {
      busy(false); job = null;
      say(e && e.code === "stop" ? "" : t(e && e.code === "offline" ? "offline" : "fail"));
    }
    function found(text) {
      busy(false); job = null;
      choose(text, d, tt, say, st);
    }
    function readImage(f) {
      if (f.size > MAX_FILE) { say(t("big")); return; }
      withOcr(function (K) {
        job = { stop: false };
        sayStop(t("reading", { p: 0 }));
        K.read(f, { job: job, onStep: function (p) { if (job) sayStop(t("reading", { p: p })); } })
          .then(function (r) { found(r && r.text || ""); }, fail);
      });
    }
    function readPdf(f) {
      if (f.size > MAX_FILE) { say(t("big")); return; }
      busy(true);
      say(t("reading.pdf"));
      var doc = null;
      f.arrayBuffer().then(function (bytes) {
        return pdfjs().then(function (lib) {
          return lib.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, enableXfa: false,
                                   disableAutoFetch: true, disableStream: true, stopAtErrors: false }).promise;
        });
      }).then(function (pdf) {
        doc = pdf;
        var n = Math.min(pdf.numPages, PDF_PAGES), parts = [], chain = Promise.resolve();
        for (var k = 1; k <= n; k++) (function (k) {
          chain = chain.then(function () { return pdf.getPage(k); }).then(function (pg) {
            return pg.getTextContent().then(function (tc) {
              var its = [];
              (tc.items || []).forEach(function (it) { if (it && typeof it.str === "string" && it.transform) its.push({ x: it.transform[4], y: it.transform[5], s: it.str }); });
              parts.push(pageLines(its));
            });
          });
        })(k);
        return chain.then(function () { return parts.join("\n\n"); });
      }).then(function (txt) {
        if (TT.parseTimes(txt).length) { try { doc.destroy(); } catch (e) {} found(txt); return; }
        // no text layer: a scan, read like a photo
        withOcr(function (K) {
          job = { stop: false };
          var n = Math.min(doc.numPages, SCAN_PAGES), parts = [], chain = Promise.resolve();
          for (var k = 1; k <= n; k++) (function (k) {
            chain = chain.then(function () {
              if (!job || job.stop) { var e = new Error("stop"); e.code = "stop"; throw e; }
              sayStop(t("reading", { p: 0 }));
              return doc.getPage(k).then(function (pg) {
                var v0 = pg.getViewport({ scale: 1 }), sc = Math.min(3, 2200 / Math.max(v0.width, v0.height));
                var vp = pg.getViewport({ scale: sc }), cv = document.createElement("canvas");
                cv.width = Math.max(1, Math.round(vp.width)); cv.height = Math.max(1, Math.round(vp.height));
                var cx = cv.getContext("2d");
                cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
                return pg.render({ canvasContext: cx, viewport: vp }).promise.then(function () { return cv; });
              });
            }).then(function (cv) {
              return K.read(cv, { job: job, onStep: function (p) { if (job) sayStop(t("reading", { p: p })); } });
            }).then(function (r) { if (r && r.text) parts.push(r.text); });
          })(k);
          chain.then(function () { try { doc.destroy(); } catch (e) {} found(parts.join("\n\n")); },
            function (e) { try { doc.destroy(); } catch (e2) {} fail(e); });
        });
      }).catch(function () { try { if (doc) doc.destroy(); } catch (e) {} fail(null); });
    }
    d.show();
  }
  // The directions found → the editor with one of them.
  function choose(text, d, tt, say, st) {
    var secs = TT.parseSections(text);
    if (!secs.length) { say(t("fail")); return; }
    var mode = TT.guessMode(text);
    function pre(s) {
      return { name: s.from && s.to ? s.from + " – " + s.to : s.title, from: s.from, to: s.to, days: s.days, times: s.times, mode: mode };
    }
    if (secs.length === 1) { d.close(); editor(tt, pre(secs[0])); return; }
    say(t("found", { n: secs.length }));
    var list = el("div", "trn-tt-secs");
    secs.slice(0, 8).forEach(function (s) {
      var b = button("", "osm-row trn-tt-sec", function () { d.close(); editor(tt, pre(s)); });
      b.appendChild(el("b", "", s.title || s.times[0] + " …"));
      b.appendChild(el("span", "osm-small", " · " + t("found.times", { n: s.times.length })));
      list.appendChild(b);
    });
    st.appendChild(list);
  }

  // "Departures nearby" where no stop is known (a KTEL station, a port):
  // my timetables that leave there, in a window.
  function noStop(lat, lon) {
    var now = Date.now(), near = nearOf(lat, lon, now);
    if (!near.length) return false;
    var d = dialog(t("near"));
    var ul = el("ul", "osm-list trn-tt-list trn-tt-board");
    near.forEach(function (tt) { ul.appendChild(row(tt, now, true)); });
    d.dlg.appendChild(ul);
    var acts = el("div", "osm-actions");
    acts.appendChild(button(t("close"), "osm-btn trn-tt-nclose", d.close));
    d.dlg.appendChild(acts);
    ul.addEventListener("click", function (e) { if (e.target.closest && e.target.closest(".trn-tt-show")) d.close(); });
    d.show();
    return true;
  }

  function boot() {
    loadData();
    (H.trnPlan = H.trnPlan || []).push(planSection);
    (H.trnBoard = H.trnBoard || []).push(boardSection);
    H.trnNoStop = noStop;
    var api = syncApi();
    if (api && typeof api.registerSlice === "function") api.registerSlice("mapstt", sliceGet, sliceSet, DATA_KEY, TT.merge);
  }
  // hooks for the tests
  window.__orosMapsTT = {
    data: function () { return TT.normalize(data); },
    editor: editor, readDialog: readDialog, choose: function (text) {
      var d = dialog(t("read.title")), st = el("div", "trn-tt-st");
      d.dlg.appendChild(st); d.show();
      choose(text, d, null, function (s) { st.textContent = s || ""; }, st);
    }
  };
  boot();
})();
