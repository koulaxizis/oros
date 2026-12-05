// ============================================================
// orOS — audiotabs.js: Music, Radio and Podcasts as one app
// (AUDIO-1 K1, Chris 2026-12-05 «Ναι, όλα στη Μουσική»).
// ------------------------------------------------------------
// Radio and Podcasts live inside Music as tabs. Each tab is still its
// own page (music/, radio/, podcasts/) in the ONE frame of the Music
// app: switching a tab replaces the page in that frame (no history
// entry, BK-1). Their code, storage keys and synced slices ("music",
// "radio", "podcasts") are untouched; their sound keeps playing in the
// shell (the hosts), so a switch never stops what plays.
//
// apps.json lists "radio" and "podcasts" as aliases of "music" with
// { tab } and "page": true (shell APP-ALIAS). Everything that names
// the old ids (Dock, desktop, links, Time alarms, notices, Gate,
// Assistant, single apps) opens Music on that tab.
//
// A page loads this file right after i18n.js:
//   OrosAudioTabs.mount(where, "before" | "replace")  the switcher
//   OrosAudioTabs.take()     a target handed over by another tab
//   OrosAudioTabs.route(t)   t.tab names another tab: go there with
//                            the rest of t; true when it went
//   OrosAudioTabs.settingsNav()  K4: the row at the top of each tab's
//                            settings ("Settings for: Music · Radio ·
//                            Podcasts"); another tab opens with
//                            { settings: true } and shows its settings
// window.__orosOpenAt is wrapped: a target for another tab goes there,
// a target for this tab reaches the page without its "tab" key.
// ============================================================
(function () {
  "use strict";

  var PAGES = ["music", "radio", "podcasts"];
  var KEY = "oros-audiotab-go";      // sessionStorage, one hand-over, 30 s
  var L = {
    en: { music: "Music", radio: "Radio", podcasts: "Podcasts", nav: "Music, radio and podcasts", set: "Settings for" },
    el: { music: "Μουσική", radio: "Ραδιόφωνο", podcasts: "Podcasts", nav: "Μουσική, ραδιόφωνο και podcasts", set: "Ρυθμίσεις για" },
    de: { music: "Musik", radio: "Radio", podcasts: "Podcasts", nav: "Musik, Radio und Podcasts", set: "Einstellungen für" }
  };

  function lang() {
    var l = "en";
    try { l = localStorage.getItem("oros-lang") || (window.parent && window.parent.orosLang) || "en"; } catch (e) {}
    return L[l] ? l : "en";
  }
  function word(k) { return L[lang()][k] || L.en[k] || k; }

  // The tab this page is (from its folder), or "".
  function page() {
    var m = /\/(music|radio|podcasts)\/(?:index\.html)?$/.exec(location.pathname);
    return m ? m[1] : "";
  }
  function isObj(t) { return !!t && typeof t === "object" && !Array.isArray(t); }

  // t without its "tab" key (null when nothing else is left).
  function strip(t) {
    if (!isObj(t)) return t === undefined ? null : t;
    var o = {}, n = 0;
    for (var k in t) {
      if (k !== "tab" && Object.prototype.hasOwnProperty.call(t, k)) { o[k] = t[k]; n++; }
    }
    return n ? o : null;
  }

  // Replace this page with tab p, handing it target t.
  function go(p, t) {
    if (PAGES.indexOf(p) < 0 || p === page()) return false;
    try { sessionStorage.setItem(KEY, JSON.stringify({ p: p, t: t === undefined ? null : t, at: Date.now() })); } catch (e) {}
    try { location.replace(new URL("../" + p + "/", location.href).href); } catch (e) { return false; }
    return true;
  }
  function route(t) {
    if (!isObj(t) || typeof t.tab !== "string" || PAGES.indexOf(t.tab) < 0) return false;
    return go(t.tab, strip(t));
  }
  function take() {
    try {
      var raw = sessionStorage.getItem(KEY);
      if (!raw) return null;
      var v = JSON.parse(raw);
      if (!v || v.p !== page()) return null;
      sessionStorage.removeItem(KEY);
      if (typeof v.at !== "number" || Date.now() - v.at > 30000) return null;
      return v.t === undefined ? null : v.t;
    } catch (e) { return null; }
  }

  // The switcher: three buttons, the current one pressed.
  function css() {
    if (document.getElementById("oat-css")) return;
    var st = document.createElement("style");
    st.id = "oat-css";
    st.textContent =
      ".oat{display:flex;align-items:center;gap:2px;min-width:0;flex:0 1 auto;overflow-x:auto;scrollbar-width:none;" +
      "padding:2px;border-radius:999px;background:rgba(127,127,127,.12)}" +
      ".oat::-webkit-scrollbar{display:none}" +
      ".oat button{flex:0 0 auto;font:inherit;font-size:14px;font-weight:800;white-space:nowrap;min-height:40px;" +
      "padding:0 14px;border:0;border-radius:999px;background:transparent;color:var(--text-dim,var(--muted,#9aa4b0));cursor:pointer}" +
      ".oat button:hover{color:var(--text,var(--fg,#e8e6e3))}" +
      ".oat button[aria-current=page]{background:var(--accent-soft,rgba(212,175,55,.2));color:var(--accent,#d4af37)}" +
      ".oat button:focus-visible{outline:2px solid var(--accent,#d4af37);outline-offset:1px}" +
      ".oat-row{flex:0 0 auto;display:flex;justify-content:center;padding:6px 8px 0}" +
      ".oat-set{display:flex;flex-direction:column;align-items:flex-start;gap:4px;margin:0 0 12px}" +
      ".oat-set>span{font-size:12px;opacity:.75}.oat-set .oat{max-width:100%}" +
      "@media (max-width:420px){.oat button{font-size:13px;padding:0 10px}}";
    (document.head || document.documentElement).appendChild(st);
  }
  function paint(nav) {
    nav.setAttribute("aria-label", word("nav"));
    var cur = page();
    Array.prototype.forEach.call(nav.querySelectorAll("button"), function (b) {
      var p = b.getAttribute("data-oat");
      b.textContent = word(p);
      if (p === cur) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
  }
  // where: an element; how: "replace" (it is hidden, the switcher takes
  // its place), "before" (a row of its own before it) or "into" (first
  // child).
  function mount(where, how) {
    if (!where || document.querySelector("nav.oat:not(.oat-in)")) return null;
    css();
    var nav = document.createElement("nav");
    nav.className = "oat";
    PAGES.forEach(function (p) {
      var b = document.createElement("button");
      b.type = "button";
      b.setAttribute("data-oat", p);
      b.addEventListener("click", function () { if (p !== page()) go(p, null); });
      nav.appendChild(b);
    });
    paint(nav);
    if (how === "before") {
      var row = document.createElement("div");
      row.className = "oat-row";
      row.appendChild(nav);
      where.parentNode.insertBefore(row, where);
    } else if (how === "into") {
      where.insertBefore(nav, where.firstChild);
    } else {
      where.hidden = true;
      where.parentNode.insertBefore(nav, where.nextSibling);
    }
    return nav;
  }

  // K4 (AUDIO-1 «μία σελίδα Ρυθμίσεων»): one settings page for the
  // three tabs. Each tab keeps its own settings (its own storage and
  // synced slice); this row on top of each settings dialog leads to
  // the others: the tab swaps and opens its settings ({ settings }).
  function settingsNav() {
    css();
    var box = document.createElement("div");
    box.className = "oat-set";
    var lab = document.createElement("span");
    lab.textContent = word("set");
    box.appendChild(lab);
    var nav = document.createElement("nav");
    nav.className = "oat oat-in";
    PAGES.forEach(function (p) {
      var b = document.createElement("button");
      b.type = "button";
      b.setAttribute("data-oat", p);
      b.addEventListener("click", function () { if (p !== page()) go(p, { settings: true }); });
      nav.appendChild(b);
    });
    paint(nav);
    nav.setAttribute("aria-label", word("set"));
    box.appendChild(nav);
    return box;
  }

  // window.__orosOpenAt: the page sets its own; the shell (and the
  // page itself) call the wrapper.
  var inner = null;
  function outer(t) {
    if (route(t)) return;
    var x = isObj(t) && typeof t.tab === "string" ? strip(t) : t;
    if (typeof inner === "function") return inner(x);
  }
  try {
    Object.defineProperty(window, "__orosOpenAt", {
      configurable: true,
      get: function () { return outer; },
      set: function (f) { inner = f; }
    });
  } catch (e) {}

  // Music opened for another tab (the shell staged { tab } for it, the
  // usual "app not open yet" path): go there at once, before Music
  // draws anything.
  (function early() {
    if (page() !== "music") return;
    try {
      var raw = sessionStorage.getItem("oros-open-at");
      var v = raw ? JSON.parse(raw) : null;
      if (!v || v.app !== "music" || !isObj(v.target) || typeof v.target.tab !== "string") return;
      if (v.target.tab === "music" || PAGES.indexOf(v.target.tab) < 0) return;
      sessionStorage.removeItem("oros-open-at");
      go(v.target.tab, strip(v.target));
    } catch (e) {}
  })();

  // The switcher goes in by itself: in place of the app's name in
  // Music's toolbar; as a row of its own above Radio's bar and above
  // Podcasts' toolbar (its three buttons leave no room at 360 px).
  function auto() {
    var p = page();
    if (p === "radio") mount(document.querySelector("#rx-app .rx-bar"), "before");
    else if (p === "podcasts") {
      var n = document.getElementById("app-name");
      if (mount(document.getElementById("toolbar"), "before") && n) n.hidden = true;
    } else if (p) mount(document.getElementById("app-name"), "replace");
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", auto);
  else auto();

  window.OrosAudioTabs = { pages: PAGES, page: page, go: go, route: route, take: take, strip: strip, mount: mount, word: word, settingsNav: settingsNav };
})();
