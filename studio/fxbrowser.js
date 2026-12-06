/* orOS Studio — the effects browser (STUDIO-DAW D3).
 *
 * A panel under the tracks with every NULL JSFX effect Studio can play:
 * search (names and tags from the effects' index.json), categories,
 * favourites (★) and the ones used last. An effect is dragged onto a
 * track, a clip (its take FX), a mixer strip or the master; a double
 * click, Enter or the + button adds it to the selected track.
 *
 * Adding goes through the host (fx.js addTo), so the chain's rules hold:
 * MIDI effects sit above the instrument, at most 32 effects (8 on a clip).
 * Favourites and recent ones are this device's preferences.
 *
 * Loaded on first use. window.StudioFxBrowser(host) → { toggle, isOpen, close }
 */
(function (root) {
  "use strict";

  var MIME = "application/x-oros-fx";
  var MAX_FAV = 64, MAX_REC = 12;

  function StudioFxBrowser(host) {
    var t = host.t, el = host.el, setLabel = host.setLabel;
    var box = null, list = null, search = null, cats = null, open = false, cat = "all", query = "", lit = null;

    function $(id) { return document.getElementById(id); }
    function favs() { return host.pref("fxFav") || []; }
    function recent() { return host.pref("fxRec") || []; }
    function isFav(id) { return favs().indexOf(id) >= 0; }
    function toggleFav(id) {
      var f = favs().slice(), i = f.indexOf(id);
      if (i >= 0) f.splice(i, 1); else f.unshift(id);
      host.pref("fxFav", f.slice(0, MAX_FAV));
      render();
    }
    function used(id) {
      var r = recent().filter(function (x) { return x !== id; });
      r.unshift(id);
      host.pref("fxRec", r.slice(0, MAX_REC));
    }

    function make() {
      box = $("fxb");
      box.innerHTML = "";
      var bar = el("div", "fxb-bar");
      bar.appendChild(el("h2", "fxb-title", t("fxb.title")));
      search = el("input", "fxb-search");
      search.type = "search"; search.autocomplete = "off";
      search.setAttribute("placeholder", t("fx.search"));
      setLabel(search, t("fx.search"));
      search.addEventListener("input", function () { query = search.value; render(); });
      search.addEventListener("keydown", function (e) {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (query) { query = ""; search.value = ""; render(); } else close(); }
        else if (e.key === "Enter") { var b = list.querySelector(".fxb-name"); if (b) { e.preventDefault(); addSel(b.getAttribute("data-id")); } }
      });
      bar.appendChild(search);
      var cl = el("button", "icon-btn small fxb-close", "×");
      cl.type = "button";
      setLabel(cl, t("btn.close"));
      cl.addEventListener("click", close);
      bar.appendChild(cl);
      box.appendChild(bar);
      cats = el("div", "fxb-cats");
      cats.setAttribute("role", "group");
      setLabel(cats, t("fxb.cats"));
      box.appendChild(cats);
      list = el("ul", "fxb-list");
      box.appendChild(list);
      box.appendChild(el("p", "hint small fxb-hint", t("fxb.hint")));
      wireDrop();
    }

    function entries() { return host.catalog() || []; }
    function render() {
      if (!open || !box) return;
      var all = entries();
      cats.innerHTML = "";
      var names = ["all", "fav", "rec"].concat(host.cats());
      names.forEach(function (c) {
        var label = c === "all" ? t("fxb.all") : c === "fav" ? "★ " + t("fxb.fav") : c === "rec" ? t("fxb.rec") : host.catName(c);
        var b = el("button", "chip small" + (cat === c ? " on" : ""), label);
        b.type = "button";
        b.setAttribute("aria-pressed", cat === c ? "true" : "false");
        b.addEventListener("click", function () { cat = c; render(); });
        cats.appendChild(b);
      });
      list.innerHTML = "";
      if (!all.length) { list.appendChild(el("li", "hint small", t("clip.loading"))); return; }
      var q = query.trim().toLowerCase(), pick;
      if (cat === "fav") pick = favs().map(byId).filter(Boolean);
      else if (cat === "rec") pick = recent().map(byId).filter(Boolean);
      else pick = all.filter(function (e) { return cat === "all" || e.category === cat; });
      pick = pick.filter(function (e) { return !q || (e.name + " " + (e.tags || "") + " " + (e.category || "")).toLowerCase().indexOf(q) >= 0; });
      if (!pick.length) { list.appendChild(el("li", "hint small", cat === "fav" && !q ? t("fxb.noFav") : t("fx.none"))); return; }
      pick.forEach(function (e) { list.appendChild(item(e)); });
    }
    function byId(id) { return entries().filter(function (e) { return e.id === id; })[0] || null; }
    function item(e) {
      var li = el("li", "fxb-item");
      li.draggable = true;
      li.addEventListener("dragstart", function (ev) {
        try { ev.dataTransfer.setData(MIME, e.id); ev.dataTransfer.setData("text/plain", e.name); ev.dataTransfer.effectAllowed = "copy"; } catch (err) {}
        document.body.classList.add("fx-dragging");
      });
      li.addEventListener("dragend", function () { document.body.classList.remove("fx-dragging"); light(null); });
      var st = el("button", "fxb-star" + (isFav(e.id) ? " on" : ""), isFav(e.id) ? "★" : "☆");
      st.type = "button";
      st.setAttribute("aria-pressed", isFav(e.id) ? "true" : "false");
      setLabel(st, t("fxb.favL") + ": " + e.name);
      st.addEventListener("click", function () { toggleFav(e.id); });
      li.appendChild(st);
      var b = el("button", "fxb-name", e.name);
      b.type = "button";
      b.setAttribute("data-id", e.id);
      b.title = (e.tags ? e.tags + " · " : "") + host.catName(e.category);
      setLabel(b, t("fxb.addSel") + ": " + e.name);
      b.addEventListener("dblclick", function () { addSel(e.id); });
      b.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); addSel(e.id); } });
      li.appendChild(b);
      li.appendChild(el("span", "fxb-cat", host.catName(e.category)));
      var add = el("button", "fxb-add", "+");
      add.type = "button";
      setLabel(add, t("fxb.addSel") + ": " + e.name);
      add.addEventListener("click", function () { addSel(e.id); });
      li.appendChild(add);
      return li;
    }
    function addSel(id) {
      var key = host.selTrack();
      if (!key) { host.showToast(t("fxb.noTrack")); return; }
      if (host.add(key, id)) used(id);
    }

    // ---------- Drop targets ----------
    function keyAt(n) {
      if (!n || !n.closest) return null;
      var s = n.closest(".mx-strip");
      if (s) return { key: s.getAttribute("data-t"), el: s };
      var c = n.closest(".clip");
      if (c && !c.classList.contains("midi")) return { key: "k" + c.getAttribute("data-c"), el: c };
      var r = n.closest(".row.track");
      if (r) return { key: r.getAttribute("data-t"), el: r };
      var m = n.closest(".tp-master");
      if (m) return { key: "master", el: m };
      return null;
    }
    function light(x) {
      if (lit && lit !== x) lit.classList.remove("fx-drop");
      lit = x;
      if (x) x.classList.add("fx-drop");
    }
    function carries(e) { return !!(e.dataTransfer && [].indexOf.call(e.dataTransfer.types || [], MIME) >= 0); }
    function wireDrop() {
      document.addEventListener("dragover", function (e) {
        if (!carries(e)) return;
        var k = keyAt(e.target);
        light(k ? k.el : null);
        if (k) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }
      });
      document.addEventListener("drop", function (e) {
        if (!carries(e)) return;
        var k = keyAt(e.target), id = e.dataTransfer.getData(MIME);
        light(null);
        document.body.classList.remove("fx-dragging");
        if (!k || !id) return;
        e.preventDefault();
        e.stopPropagation();
        if (host.add(k.key, id)) used(id);
      }, true);
    }

    function show() {
      if (!box) make();
      open = true;
      box.hidden = false;
      host.pressed(true);
      host.loadCatalog().then(render, function () { list.innerHTML = ""; list.appendChild(el("li", "hint small", t("fx.noCatalog"))); });
      render();
      search.focus();
      host.layout();
    }
    function close() {
      open = false;
      if (box) box.hidden = true;
      host.pressed(false);
      host.layout();
    }
    return { toggle: function () { if (open) close(); else show(); }, isOpen: function () { return open; }, close: close, render: render };
  }

  root.StudioFxBrowser = StudioFxBrowser;
})(typeof window !== "undefined" ? window : this);
