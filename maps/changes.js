// ============================================================
// orOS Maps — changes.js ("My OSM changes", maps wave E3, v1.1.0 with the checks before upload of E4)
//
// One place for everything waiting to go to OpenStreetMap, as in
// OsmAnd's "OSM edits": place edits, entrances, quest answers and note
// drafts, each with what it changes, key by key.
//   - "Show" flies to it; "Undo" (tap twice) drops it from its own
//     synced slice, the same way the place, entrance, quest or note
//     panel would (a tombstone, so another device does not bring it
//     back).
//   - "Upload all" sends this device's changes with one comment:
//     places, then entrances, then quest answers (one changeset per
//     quest type, as before), then notes. Other devices send their own.
//   - When the satellite imagery was on the map since the last upload,
//     the changesets say so (imagery_used, source=…;aerial imagery);
//     the box can be unticked.
//   - "Sent": the changesets this device made (device-local history,
//     "oros-maps-osm-history"), each with a link to its page on
//     OpenStreetMap.
//
// Nothing new is synced: the waiting changes stay in the slices that
// already hold them. Text from OSM and from the user goes on the page
// with textContent only.
// ============================================================
(function () {
  "use strict";
  var C = window.OrosMapsChanges;
  var A = window.OrosMapsApi;
  var O = window.OrosMapsOSM;
  var H = window.__orosMapsHost;
  if (!C || !A || !O || !H || !H.map) return;
  var map = H.map;
  var LANG = window.orosI18n ? window.orosI18n.lang() : (H.lang === "el" ? "el" : "en");
  var HIST_KEY = "oros-maps-osm-history";

  var STR = {
    en: {
      "chg.btn": "My OSM changes", "chg.title": "My OSM changes",
      "chg.tab.wait": "Waiting ({n})", "chg.tab.sent": "Sent",
      "chg.k.places": "Places", "chg.k.entrances": "Entrances", "chg.k.quests": "Quest answers", "chg.k.notes": "Notes",
      "chg.op.create": "New", "chg.op.modify": "Changed", "chg.op.delete": "Deleted",
      "chg.op.note": "New note", "chg.op.comment": "Comment on note {n}", "chg.op.close": "Resolve note {n}", "chg.op.reopen": "Reopen note {n}",
      "chg.none": "Nothing is waiting. Your edits to places, entrances, quests and notes show up here until you upload them.",
      "chg.other": "Made on another device: it uploads from there.",
      "chg.show": "Show", "chg.undo": "Undo", "chg.undo.sure": "Tap again to undo",
      "chg.removed": "removed", "chg.added": "added",
      "chg.comment": "Comment", "chg.img": "I used the imagery: {s}",
      "chg.up": "Upload all ({n})", "chg.up.none": "Nothing of this device's to upload.",
      "chg.up.signin": "Sign in to OpenStreetMap to upload (Maps settings).", "chg.up.offline": "You're offline. Your changes wait here.",
      "chg.up.busy": "Uploading…", "chg.up.done": "Uploaded. {n} still waiting.", "chg.up.alldone": "All uploaded.",
      "chg.sent.none": "Nothing sent from this device yet.",
      "chg.sent.row": "{n} changes", "chg.sent.row1": "1 change", "chg.sent.open": "Open on OpenStreetMap", "chg.close": "Close",
      "chg.w.dup": "Maybe already on the map, {m} m away: {s}", "chg.w.noname": "No name. If the sign has none, that's fine.",
      "chg.w.dep": "Old tag {a}: today {b}", "chg.w.dep0": "Old tag {a}: no longer used",
      "chg.w.empty": "{k} is only spaces", "chg.w.space": "{k} has extra spaces or a stray ;", "chg.w.long": "{k} is longer than 255 characters",
      "chg.w.sum": "{n} things to look at before upload. You can still upload.", "chg.w.sum1": "1 thing to look at before upload. You can still upload.",
      "chg.w.see": "See them"
    },
    el: {
      "chg.btn": "Οι αλλαγές μου στο OSM", "chg.title": "Οι αλλαγές μου στο OSM",
      "chg.tab.wait": "Σε αναμονή ({n})", "chg.tab.sent": "Σταλμένες",
      "chg.k.places": "Μέρη", "chg.k.entrances": "Είσοδοι", "chg.k.quests": "Απαντήσεις σε ερωτήσεις", "chg.k.notes": "Σημειώσεις",
      "chg.op.create": "Νέο", "chg.op.modify": "Αλλαγή", "chg.op.delete": "Διαγραφή",
      "chg.op.note": "Νέα σημείωση", "chg.op.comment": "Σχόλιο στη σημείωση {n}", "chg.op.close": "Επίλυση της σημείωσης {n}", "chg.op.reopen": "Άνοιγμα ξανά της σημείωσης {n}",
      "chg.none": "Δεν περιμένει τίποτα. Οι αλλαγές σου σε μέρη, εισόδους, ερωτήσεις και σημειώσεις φαίνονται εδώ μέχρι να τις ανεβάσεις.",
      "chg.other": "Έγινε σε άλλη συσκευή: ανεβαίνει από εκεί.",
      "chg.show": "Δείξε", "chg.undo": "Αναίρεση", "chg.undo.sure": "Πάτα ξανά για αναίρεση",
      "chg.removed": "αφαιρείται", "chg.added": "προστίθεται",
      "chg.comment": "Σχόλιο", "chg.img": "Χρησιμοποίησα την εικόνα: {s}",
      "chg.up": "Ανέβασμα όλων ({n})", "chg.up.none": "Δεν υπάρχει κάτι αυτής της συσκευής για ανέβασμα.",
      "chg.up.signin": "Συνδέσου στο OpenStreetMap για να ανεβάσεις (Ρυθμίσεις Χαρτών).", "chg.up.offline": "Είσαι εκτός σύνδεσης. Οι αλλαγές σου περιμένουν εδώ.",
      "chg.up.busy": "Ανεβαίνουν…", "chg.up.done": "Ανέβηκαν. Περιμένουν ακόμα {n}.", "chg.up.alldone": "Ανέβηκαν όλες.",
      "chg.sent.none": "Δεν έχει σταλεί τίποτα από αυτή τη συσκευή ακόμα.",
      "chg.sent.row": "{n} αλλαγές", "chg.sent.row1": "1 αλλαγή", "chg.sent.open": "Άνοιγμα στο OpenStreetMap", "chg.close": "Κλείσιμο",
      "chg.w.dup": "Ίσως υπάρχει ήδη στον χάρτη, {m} μ. μακριά: {s}", "chg.w.noname": "Χωρίς όνομα. Αν δεν έχει πινακίδα με όνομα, εντάξει.",
      "chg.w.dep": "Παλιά ετικέτα {a}: σήμερα {b}", "chg.w.dep0": "Παλιά ετικέτα {a}: δεν χρησιμοποιείται πια",
      "chg.w.empty": "Το {k} έχει μόνο κενά", "chg.w.space": "Το {k} έχει περιττά κενά ή ένα ; που περισσεύει", "chg.w.long": "Το {k} ξεπερνά τους 255 χαρακτήρες",
      "chg.w.sum": "{n} σημεία να δεις πριν το ανέβασμα. Μπορείς να ανεβάσεις και έτσι.", "chg.w.sum1": "1 σημείο να δεις πριν το ανέβασμα. Μπορείς να ανεβάσεις και έτσι.",
      "chg.w.see": "Δες τα"
    }
  };
  if (window.orosI18n) window.orosI18n.table(STR, "maps", LANG);
  function loc() { return window.orosI18n ? window.orosI18n.locale(LANG) : LANG; }
  function t(k, vars) {
    k = "chg." + k;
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
  function online() { return navigator.onLine !== false; }

  // ---------- the modules that hold the changes ----------
  function mod(kind) {
    return { places: window.__orosMapsPoi, entrances: window.__orosMapsEntrances,
      quests: window.__orosMapsQuests, notes: window.__orosMapsNotes }[kind] || null;
  }
  function source() {
    function d(m) { try { return m && m.data ? m.data() : null; } catch (e) { return null; } }
    return { places: d(mod("places")), entrances: d(mod("entrances")), quests: d(mod("quests")), notes: d(mod("notes")) };
  }
  function rows() { return C.collect(source(), A.deviceId(), A.server()); }

  // ---------- checks before upload (wave E4, osmcheck-core.js) ----------
  var K = window.OrosMapsCheck;
  var table = null, tableP = null;
  function loadTable() {
    if (tableP || !K) return;
    tableP = fetch("deprecated-tags.json").then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { table = K.normTable(j); if (open) render(); paintBtn(); }, function () { tableP = null; });
  }
  // What is on the map now (base tags of changed elements, places near new ones).
  function ctx(list) {
    var base = {}, near = [];
    function add(o) {
      Object.keys(o || {}).forEach(function (k) {
        var p = o[k];
        if (!p || !p.tags || !(p.id > 0)) return;
        base[p.t + p.id] = p.tags;
        near.push({ key: p.t + p.id, lat: p.lat, lon: p.lon, tags: p.tags });
      });
    }
    try { var P = mod("places"); if (P && P.places) add(P.places()); } catch (e) {}
    try { var Q = mod("quests"); if (Q && Q.els) add(Q.els()); } catch (e) {}
    (list || []).forEach(function (r) {
      if (r.kind === "places" && r.op === "create") near.push({ key: "c" + r.id, lat: r.lat, lon: r.lon, tags: r.set || {} });
    });
    return { table: table || [], base: base, near: near };
  }
  function warnings(list) {
    if (!K) return { by: {}, n: 0 };
    loadTable();
    try { return K.checkAll(list, ctx(list)); } catch (e) { return { by: {}, n: 0 }; }
  }
  function warnText(w) {
    if (w.code === "dup") return t("w.dup", { m: w.m, s: w.name || w.what });
    if (w.code === "noname") return t("w.noname");
    if (w.code === "deprecated") return w.to ? t("w.dep", { a: w.from, b: w.to }) : t("w.dep0", { a: w.from });
    return t("w." + w.code, { k: w.k });
  }
  function sumText(n) { return n === 1 ? t("w.sum1") : t("w.sum", { n: n }); }
  // For the upload dialogs of places, entrances and quests: a line with
  // the count and "See them" (null when nothing needs a look).
  H.chgWarnBox = function (kind, closeDlg) {
    var list = C.sendable(rows()).filter(function (r) { return r.kind === kind; });
    var n = warnings(list).n;
    if (!n) return null;
    var box = el("div", "chg-warnbox");
    box.appendChild(el("p", "osm-small", sumText(n)));
    box.appendChild(button(t("w.see"), "osm-mini chg-see", function () {
      if (closeDlg) closeDlg();
      openSheet("wait");
    }));
    return box;
  };

  // ---------- imagery used, history ----------
  function imgUsed() {
    var I = window.__orosMapsImagery;
    return I && I.usedSince ? I.usedSince() : "";
  }
  var useImg = true;
  H.csTags = function (tags) { return useImg ? C.withImagery(tags, imgUsed()) : tags; };
  var hist = { list: [] };
  try { hist = C.normHist(JSON.parse(localStorage.getItem(HIST_KEY) || "null")); } catch (e) { hist = { list: [] }; }
  H.csDone = function (kind, cs, n, comment, srv, q) {
    hist = C.addHist(hist, { at: Date.now(), kind: kind, cs: cs, n: n, comment: comment, srv: srv, q: q || "" });
    try { localStorage.setItem(HIST_KEY, JSON.stringify(hist)); } catch (e) { /* history only */ }
  };

  // ---------- the sheet ----------
  var sheet = null, open = false, tab = "wait", sure = "", busy = false, cmtVal = null;
  function setH() {
    var h = 0;
    document.querySelectorAll(".osm-sheet").forEach(function (s) { if (!s.hidden) h = Math.max(h, s.offsetHeight); });
    document.body.style.setProperty("--osm-h", h + "px");
  }
  window.addEventListener("oros-maps-mode", function (e) { if (open && e.detail !== "changes") closeSheet(); });
  function openSheet(which) {
    if (!open) { try { window.dispatchEvent(new CustomEvent("oros-maps-mode", { detail: "changes" })); } catch (e) {} }
    open = true; sure = ""; cmtVal = null;
    if (which) tab = which;
    sheet.hidden = false;
    document.body.classList.add("osm-mode");
    render();
  }
  function closeSheet() {
    open = false;
    sheet.hidden = true;
    sheet.textContent = "";
    document.body.classList.remove("osm-mode");
    setH();
  }
  function header() {
    var h = el("header", "");
    h.appendChild(el("h3", "", t("title")));
    var c = button("", "osm-iconbtn osm-close", closeSheet);
    c.setAttribute("aria-label", t("close")); c.title = t("close");
    c.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    h.appendChild(c);
    return h;
  }
  function opText(r) {
    if (r.kind === "notes") return t("op." + r.op, { n: r.note });
    if (r.kind === "quests") {
      var Q = window.OrosMapsQuests, q = Q && Q.BY_ID && Q.BY_ID[r.q];
      return q ? q.icon + " " + Q.text(q, "title", LANG) : r.q;
    }
    return t("op." + r.op);
  }
  function rowEl(r, warn) {
    var li = el("li", "osm-row draft chg-row" + (r.err ? " err" : ""));
    var body = el("div", "osm-row-body");
    var head = opText(r) + (r.title ? ": " + r.title : "");
    body.appendChild(el("div", "osm-row-t", head));
    if (r.kind === "notes" && r.text) body.appendChild(el("div", "osm-row-s chg-note", r.text));
    if (r.diff.length) {
      var ul = el("ul", "chg-diff");
      r.diff.forEach(function (d) {
        var x = el("li", "");
        x.appendChild(el("code", "", d.k));
        x.appendChild(document.createTextNode(" "));
        if (d.from && d.to) {
          x.appendChild(el("s", "", d.from));
          x.appendChild(document.createTextNode(" → " + d.to));
        } else if (d.to) x.appendChild(document.createTextNode(d.to + " (" + t("added") + ")"));
        else { x.appendChild(el("s", "", d.from)); x.appendChild(document.createTextNode(" (" + t("removed") + ")")); }
        ul.appendChild(x);
      });
      body.appendChild(ul);
    }
    if (warn && warn.length) {
      var wl = el("ul", "chg-warn");
      warn.forEach(function (w) { wl.appendChild(el("li", "chg-w-" + w.code, warnText(w))); });
      body.appendChild(wl);
    }
    if (!r.mine) body.appendChild(el("div", "osm-row-s", t("other")));
    if (r.err) body.appendChild(el("div", "osm-row-s chg-err", r.err));
    li.appendChild(body);
    if (isFinite(r.lat) && isFinite(r.lon)) {
      li.appendChild(button(t("show"), "osm-mini chg-show", function () {
        map.setView([r.lat, r.lon], Math.max(map.getZoom(), 18));
        if (window.matchMedia && window.matchMedia("(max-width: 520px)").matches) closeSheet();
      }));
    }
    var key = r.kind + ":" + r.id;
    var u = button(sure === key ? t("undo.sure") : t("undo"), "osm-mini danger chg-undo" + (sure === key ? " on" : ""), function () {
      if (sure !== key) { sure = key; render(); return; }
      sure = "";
      var m = mod(r.kind);
      if (m && m.drop) m.drop(r.id);
      render();
      paintBtn();
    });
    li.appendChild(u);
    return li;
  }
  function renderWait(body, list) {
    if (!list.length) { body.appendChild(el("p", "osm-hint", t("none"))); return; }
    var W = warnings(list);
    C.KINDS.forEach(function (k) {
      var part = list.filter(function (r) { return r.kind === k; });
      if (!part.length) return;
      body.appendChild(el("div", "osm-lab", t("k." + k) + " · " + part.length));
      var ul = el("ul", "osm-list chg-list");
      part.forEach(function (r) { ul.appendChild(rowEl(r, W.by[r.id])); });
      body.appendChild(ul);
    });
    var send = C.sendable(list);
    var foot = el("div", "chg-foot");
    var lab = el("label", "osm-lab", t("comment"));
    var inp = el("input", "osm-in chg-cmt");
    inp.maxLength = 255;
    inp.value = cmtVal !== null ? cmtVal : comment();
    inp.addEventListener("input", function () { cmtVal = inp.value; });
    lab.appendChild(inp);
    foot.appendChild(lab);
    var im = imgUsed();
    if (im) {
      var cl = el("label", "img-chk chg-img");
      var cb = el("input"); cb.type = "checkbox"; cb.checked = useImg;
      cb.addEventListener("change", function () { useImg = cb.checked; });
      cl.appendChild(cb);
      cl.appendChild(document.createTextNode(" " + t("img", { s: im })));
      foot.appendChild(cl);
    }
    if (W.n) foot.appendChild(el("p", "osm-small chg-wsum", sumText(W.n)));
    var go = button(busy ? t("up.busy") : t("up", { n: send.length }), "osm-btn primary chg-up", function () {
      uploadAll(inp.value);
    });
    go.disabled = busy || !send.length;
    foot.appendChild(go);
    if (!send.length) foot.appendChild(el("p", "osm-small", t("up.none")));
    body.appendChild(foot);
  }
  function renderSent(body) {
    var mine = hist.list.filter(function (h) { return h.srv === A.server(); });
    if (!mine.length) { body.appendChild(el("p", "osm-hint", t("sent.none"))); return; }
    var ul = el("ul", "osm-list chg-sent");
    mine.forEach(function (h) {
      var li = el("li", "osm-row draft");
      var b = el("div", "osm-row-body");
      var when = new Date(h.at).toLocaleString(loc(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
      b.appendChild(el("div", "osm-row-t", t("k." + h.kind) + " · " + (h.n === 1 ? t("sent.row1") : t("sent.row", { n: h.n }))));
      b.appendChild(el("div", "osm-row-s", when + (h.comment ? " · " + h.comment : "")));
      li.appendChild(b);
      var u = C.csUrl(h.cs, h.srv);
      if (u) {
        var a = el("a", "osm-mini chg-open", t("sent.open"));
        a.href = u; a.target = "_blank"; a.rel = "noopener noreferrer";
        li.appendChild(a);
      }
      ul.appendChild(li);
    });
    body.appendChild(ul);
  }
  function render() {
    if (!open) return;
    var list = rows();
    sheet.textContent = "";
    sheet.appendChild(header());
    var tabs = el("div", "osm-tabs");
    [["wait", t("tab.wait", { n: list.length })], ["sent", t("tab.sent")]].forEach(function (x) {
      var b = button(x[1], "osm-tab" + (tab === x[0] ? " on" : ""), function () { tab = x[0]; sure = ""; render(); });
      b.setAttribute("aria-pressed", tab === x[0] ? "true" : "false");
      tabs.appendChild(b);
    });
    sheet.appendChild(tabs);
    var body = el("div", "osm-body");
    if (tab === "wait") renderWait(body, list); else renderSent(body);
    sheet.appendChild(body);
    setH();
  }
  function comment() {
    try { var N = mod("notes"); return O.uploadComment(N && N.data ? N.data() : null); } catch (e) { return O.DEFAULT_COMMENT; }
  }

  // ---------- Upload all ----------
  function uploadAll(c) {
    if (busy) return;
    if (!online()) { toast(t("up.offline")); return; }
    if (!A.account()) {
      if (!A.configured()) { toast(t("up.signin")); return; }
      A.signIn().then(function () { uploadAll(c); }, function () {});
      return;
    }
    c = String(c || "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 255) || O.DEFAULT_COMMENT;
    busy = true; render();
    var steps = ["places", "entrances", "quests"].map(function (k) {
      return function () { var m = mod(k); return m && m.upload ? Promise.resolve(m.upload(c)) : Promise.resolve(); };
    });
    steps.push(function () { var m = mod("notes"); return m && m.flush ? Promise.resolve(m.flush()) : Promise.resolve(); });
    steps.reduce(function (p, fn) { return p.then(fn).catch(function () {}); }, Promise.resolve()).then(function () {
      busy = false;
      var left = C.sendable(rows()).length;
      if (!left) {
        var I = window.__orosMapsImagery;
        if (I && I.clearUsed) I.clearUsed();
      }
      toast(left ? t("up.done", { n: left }) : t("up.alldone"));
      render(); paintBtn();
    });
  }

  // ---------- the button (only while something waits, or after a sign-in) ----------
  var btn = null, badge = null;
  var ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M7 8l5-5 5 5"/><path d="M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg>';
  function paintBtn() {
    if (!btn) return;
    var n = rows().length;
    if (n) loadTable();
    var show = n > 0 || hist.list.length > 0 || !!A.account();
    btn.hidden = !show;
    badge.textContent = n > 99 ? "99+" : String(n);
    badge.hidden = !n;
    btn.title = t("btn") + (n ? " (" + n + ")" : "");
    btn.setAttribute("aria-label", btn.title);
  }
  function boot() {
    sheet = el("aside", "osm-sheet chg-sheet");
    sheet.id = "changes-panel";
    sheet.setAttribute("aria-label", t("title"));
    sheet.hidden = true;
    document.body.appendChild(sheet);
    try { new ResizeObserver(setH).observe(sheet); } catch (e) {}
    var controls = document.getElementById("controls");
    if (controls) {
      btn = el("button", "chg-btn");
      btn.id = "chg-btn"; btn.type = "button";
      btn.innerHTML = ICON;
      badge = el("span", "chg-badge");
      btn.appendChild(badge);
      btn.addEventListener("click", function () { if (open) closeSheet(); else openSheet("wait"); });
      controls.insertBefore(btn, document.getElementById("geo-btn") || null);
    }
    paintBtn();
    // the slices change from panels, from sync and from other tabs
    setInterval(function () {
      paintBtn();
      if (open && !busy && !sure && !(document.activeElement && sheet.contains(document.activeElement))) render();
    }, 5000);
    window.addEventListener("storage", function () { paintBtn(); });
  }

  window.__orosMapsChanges = {
    rows: rows, open: openSheet, close: closeSheet, uploadAll: uploadAll,
    history: function () { return C.normHist(hist).list; },
    refresh: function () { paintBtn(); render(); }
  };
  boot();
})();
