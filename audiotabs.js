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
    en: { music: "Music", radio: "Radio", podcasts: "Podcasts", nav: "Music, radio and podcasts", set: "Settings for",
          npIn: "Playing in {a}", npOpen: "Open {a}", npPlay: "Play", npPause: "Pause", npNext: "Next", npStop: "Stop",
          wake: "Wake-up alarm", wTime: "Time", wRep: "Repeat", wOnce: "Once", wDaily: "Every day", wSet: "Set alarm", wCancel: "Cancel",
          wDone: "Alarm set for {t}", wNote: "It plays when the alarm rings while orOS is open on this device. Alarms live in the Time app.", wNone: "Alarms are not available here." },
    el: { music: "Μουσική", radio: "Ραδιόφωνο", podcasts: "Podcasts", nav: "Μουσική, ραδιόφωνο και podcasts", set: "Ρυθμίσεις για",
          npIn: "Παίζει: {a}", npOpen: "Άνοιγμα: {a}", npPlay: "Αναπαραγωγή", npPause: "Παύση", npNext: "Επόμενο", npStop: "Διακοπή",
          wake: "Ξυπνητήρι", wTime: "Ώρα", wRep: "Επανάληψη", wOnce: "Μία φορά", wDaily: "Κάθε μέρα", wSet: "Όρισε ξυπνητήρι", wCancel: "Άκυρο",
          wDone: "Ξυπνητήρι στις {t}", wNote: "Παίζει όταν χτυπά το ξυπνητήρι ενώ το orOS είναι ανοιχτό σε αυτή τη συσκευή. Τα ξυπνητήρια βρίσκονται στην εφαρμογή Ώρα.", wNone: "Τα ξυπνητήρια δεν είναι διαθέσιμα εδώ." },
    de: { music: "Musik", radio: "Radio", podcasts: "Podcasts", nav: "Musik, Radio und Podcasts", set: "Einstellungen für",
          npIn: "Läuft in {a}", npOpen: "{a} öffnen", npPlay: "Abspielen", npPause: "Pause", npNext: "Weiter", npStop: "Stopp",
          wake: "Wecker", wTime: "Uhrzeit", wRep: "Wiederholen", wOnce: "Einmal", wDaily: "Jeden Tag", wSet: "Wecker stellen", wCancel: "Abbrechen",
          wDone: "Wecker gestellt für {t}", wNote: "Er spielt, wenn der Wecker klingelt, während orOS auf diesem Gerät offen ist. Wecker findest du in der App Zeit.", wNone: "Wecker sind hier nicht verfügbar." }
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
      ".oat-row{flex:0 0 auto;display:flex;justify-content:flex-start;padding:6px 8px 0}" +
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

  // AUDIO-1 K5 («ξυπνητήρι με playlist ή το νεότερο επεισόδιο»): an
  // alarm of the Time app (shell orosAlarms) that plays a playlist of
  // Music or the newest episode of a podcast. Which one it plays is kept
  // on this device in "oros-audio-wake" { alarmId: spec } (never synced,
  // like Radio's recents): another device rings the alarm with its
  // usual sound. The shell plays it (alarmAudio) by opening the tab
  // with spec.target. spec = { app: "music" | "podcasts", target }.
  var WAKE_KEY = "oros-audio-wake";
  function alarms() {
    try {
      var a = window.parent && window.parent !== window ? window.parent.orosAlarms : window.orosAlarms;
      return a && typeof a.add === "function" ? a : null;
    } catch (e) { return null; }
  }
  // The next hh:mm from now (today if still ahead, else tomorrow).
  function nextAt(h, m, now) {
    var d = new Date(now);
    d.setHours(h, m, 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    return d.getTime();
  }
  function wakeSave(id, spec) {
    var map = {};
    try { map = JSON.parse(localStorage.getItem(WAKE_KEY) || "{}") || {}; } catch (e) { map = {}; }
    if (typeof map !== "object" || Array.isArray(map)) map = {};
    map[id] = spec;
    // Entries of alarms no longer in the list go (deleted in Time, or fired once).
    var A = alarms(), ids = {};
    try { (A && typeof A.list === "function" ? A.list() : []).forEach(function (a) { if (a && a.id) ids[a.id] = 1; }); ids[id] = 1; } catch (e) { ids = null; }
    if (ids) Object.keys(map).forEach(function (k) { if (!ids[k]) delete map[k]; });
    try { localStorage.setItem(WAKE_KEY, JSON.stringify(map)); } catch (e) {}
  }
  // o = { cls, title, label, spec, done(text) }
  function wakeDlg(o) {
    var A = alarms();
    var dlg = document.createElement("dialog");
    dlg.className = (o.cls || "") + " oat-wake";
    var h = document.createElement("h2");
    h.className = "dlg-title";
    h.textContent = o.title || word("wake");
    dlg.appendChild(h);
    var p = function (txt) { var x = document.createElement("p"); x.className = "dim small"; x.textContent = txt; dlg.appendChild(x); };
    if (o.label) p(o.label);
    var close = function () { try { dlg.close(); } catch (e) {} dlg.remove(); };
    var row = document.createElement("div");
    row.className = "dlg-btns";
    var bt = function (txt, cls, fn) { var b = document.createElement("button"); b.type = "button"; b.className = cls; b.textContent = txt; b.addEventListener("click", fn); row.appendChild(b); return b; };
    if (!A) {
      p(word("wNone"));
      bt(word("wCancel"), "txt-btn", close);
    } else {
      var lab = function (txt, input) { var l = document.createElement("label"); l.className = "field"; var s = document.createElement("span"); s.className = "dim small"; s.textContent = txt; l.appendChild(s); l.appendChild(input); dlg.appendChild(l); };
      var ti = document.createElement("input"); ti.type = "time"; ti.value = "07:00"; ti.required = true;
      lab(word("wTime"), ti);
      var sel = document.createElement("select");
      [["once", "wOnce"], ["daily", "wDaily"]].forEach(function (x) { var op = document.createElement("option"); op.value = x[0]; op.textContent = word(x[1]); sel.appendChild(op); });
      lab(word("wRep"), sel);
      p(word("wNote"));
      bt(word("wCancel"), "txt-btn", close);
      bt(word("wSet"), "txt-btn primary", function () {
        var m = /^(\d{1,2}):(\d{2})/.exec(ti.value || "");
        if (!m) return;
        var at = nextAt(+m[1], +m[2], Date.now());
        var id = A.add({ at: at, label: String(o.label || "").slice(0, 60), repeat: sel.value === "daily" ? "daily" : "once" });
        if (!id) return;
        wakeSave(id, o.spec);
        close();
        var when = "";
        try { when = new Date(at).toLocaleString(lang() === "el" ? "el-GR" : lang(), { weekday: "short", hour: "2-digit", minute: "2-digit" }); } catch (e) { when = ti.value; }
        if (typeof o.done === "function") o.done(word("wDone").replace("{t}", when));
      });
    }
    dlg.appendChild(row);
    dlg.addEventListener("click", function (e) { if (e.target === dlg) close(); });
    dlg.addEventListener("cancel", function () { setTimeout(function () { dlg.remove(); }, 0); });
    document.body.appendChild(dlg);
    dlg.showModal();
    return dlg;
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

  // ---------- One player bar for the three tabs (AUDIO-1 K3b) ----------
  // A tab whose own player is empty shows what plays in another tab, at
  // the bottom: its tab and title (a tap goes there), play/pause, next
  // and stop, through the shell's «Now playing» (nowplaying.js list/act).
  // So Music, Radio and Podcasts have one bar: their own when it plays
  // here, this one when it plays next door. Data only through
  // textContent and aria-label; the icons are constant shapes.
  // Constant icons, built as nodes.
  var NP_IC = {
    play: ["path", { d: "M7 5v14l12-7z" }],
    pause: ["path", { d: "M6 5h4v14H6zM14 5h4v14h-4z" }],
    next: ["path", { d: "M16 5h2v14h-2zM4 5v14l11-7z" }],
    stop: ["rect", { x: "6", y: "6", width: "12", height: "12", rx: "2" }]
  };
  function npIcon(b, name) {
    var NS = "http://www.w3.org/2000/svg", sv = document.createElementNS(NS, "svg");
    [["viewBox", "0 0 24 24"], ["width", "20"], ["height", "20"], ["fill", "currentColor"], ["aria-hidden", "true"]]
      .forEach(function (a) { sv.setAttribute(a[0], a[1]); });
    var sh = document.createElementNS(NS, NP_IC[name][0]), at = NP_IC[name][1];
    for (var k in at) if (Object.prototype.hasOwnProperty.call(at, k)) sh.setAttribute(k, at[k]);
    sv.appendChild(sh);
    while (b.firstChild) b.removeChild(b.firstChild);
    b.appendChild(sv);
  }
  function npApi() {
    try {
      var P = window.parent && window.parent !== window ? window.parent.orosNowPlaying : null;
      return P && typeof P.list === "function" && typeof P.act === "function" ? P : null;
    } catch (e) { return null; }
  }
  // This tab's own player bar shows (something of its own is loaded).
  function ownBar() {
    var el = document.getElementById(page() === "radio" ? "rx-player" : "player");
    return !!(el && !el.hidden);
  }
  // → the other tab's entry to show, or null.
  function npPick(list, here) {
    var o = (Array.isArray(list) ? list : []).filter(function (x) { return x && PAGES.indexOf(x.id) >= 0 && x.id !== here; });
    return o.filter(function (x) { return x.playing; })[0] || o[0] || null;
  }
  var np = { el: null, id: "", t: 0 };
  function npCss() {
    if (document.getElementById("oat-np-css")) return;
    var st = document.createElement("style");
    st.id = "oat-np-css";
    st.textContent =
      ".oat-np{position:fixed;left:0;right:0;bottom:0;z-index:55;display:flex;align-items:center;gap:6px;min-height:56px;" +
      "padding:6px 10px calc(6px + env(safe-area-inset-bottom,0px));background:var(--bar-bg,var(--panel,#1b1a18));" +
      "border-top:1px solid var(--border,var(--line,#2e2c28));color:var(--text,var(--fg,#e8e6e3));box-sizing:border-box}" +
      ".oat-np[hidden]{display:none}" +
      ".oat-np .oat-np-go{flex:1;min-width:0;display:flex;flex-direction:column;align-items:flex-start;gap:2px;border:0;background:none;" +
      "color:inherit;font:inherit;text-align:left;cursor:pointer;padding:4px 2px}" +
      ".oat-np .oat-np-k{font-size:11px;font-weight:800;color:var(--accent,#d4af37);text-transform:uppercase;letter-spacing:.04em}" +
      ".oat-np .oat-np-t{font-size:14px;font-weight:600;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      ".oat-np .oat-np-b{flex:0 0 auto;width:44px;height:44px;display:inline-flex;align-items:center;justify-content:center;" +
      "border:1px solid var(--border,var(--line,#2e2c28));border-radius:50%;background:transparent;color:inherit;cursor:pointer}" +
      ".oat-np .oat-np-b.pp{background:var(--accent,#d4af37);border-color:var(--accent,#d4af37);color:var(--accent-ink,#1b1a18)}" +
      ".oat-np button:focus-visible{outline:2px solid var(--accent,#d4af37);outline-offset:1px}" +
      ".oat-np .oat-np-b[hidden]{display:none}";
    (document.head || document.documentElement).appendChild(st);
  }
  function npBuild() {
    npCss();
    var bar = document.createElement("div");
    bar.className = "oat-np";
    bar.setAttribute("role", "region");
    var goB = document.createElement("button");
    goB.type = "button";
    goB.className = "oat-np-go";
    var k = document.createElement("span"); k.className = "oat-np-k";
    var tl = document.createElement("span"); tl.className = "oat-np-t";
    goB.appendChild(k); goB.appendChild(tl);
    goB.addEventListener("click", function () { if (np.id) go(np.id, null); });
    bar.appendChild(goB);
    ["toggle", "next", "stop"].forEach(function (c) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "oat-np-b" + (c === "toggle" ? " pp" : "");
      b.setAttribute("data-np", c);
      b.addEventListener("click", function () { var P = npApi(); if (P && np.id) { P.act(np.id, c); setTimeout(npTick, 150); } });
      bar.appendChild(b);
    });
    document.body.appendChild(bar);
    return bar;
  }
  function npTick() {
    var P = npApi(), here = page();
    var x = P && !ownBar() ? npPick(P.list(), here) : null;
    if (!x) {
      if (np.el && !np.el.hidden) { np.el.hidden = true; document.body.style.paddingBottom = ""; }
      np.id = "";
      return;
    }
    var bar = np.el || (np.el = npBuild());
    np.id = x.id;
    var name = word(x.id);
    bar.setAttribute("aria-label", word("npIn").replace("{a}", name));
    bar.querySelector(".oat-np-k").textContent = word("npIn").replace("{a}", name);
    var t = (x.title || name) + (x.sub ? " · " + x.sub : "");
    var tl = bar.querySelector(".oat-np-t");
    if (tl.textContent !== t) tl.textContent = t;
    var goB = bar.querySelector(".oat-np-go");
    goB.setAttribute("aria-label", word("npOpen").replace("{a}", name) + ": " + t);
    var pp = bar.querySelector('[data-np="toggle"]'), st = x.playing ? "pause" : "play";
    if (pp.getAttribute("data-st") !== st) {
      pp.setAttribute("data-st", st);
      npIcon(pp, st);
      pp.setAttribute("aria-label", word(st === "pause" ? "npPause" : "npPlay"));
      pp.title = pp.getAttribute("aria-label");
    }
    var nx = bar.querySelector('[data-np="next"]'), sp = bar.querySelector('[data-np="stop"]');
    if (!nx.firstChild) { npIcon(nx, "next"); nx.setAttribute("aria-label", word("npNext")); nx.title = word("npNext"); }
    if (!sp.firstChild) { npIcon(sp, "stop"); sp.setAttribute("aria-label", word("npStop")); sp.title = word("npStop"); }
    nx.hidden = !x.canNext;
    if (bar.hidden) bar.hidden = false;
    document.body.style.paddingBottom = bar.offsetHeight + "px";
  }
  function npStart() {
    if (!page() || np.t || !npApi()) return;
    npTick();
    np.t = setInterval(npTick, 1000);
  }

  // The switcher goes in by itself: in place of the app's name in
  // Music's toolbar; as a row of its own above Radio's bar and above
  // Podcasts' toolbar (its three buttons leave no room at 360 px). The
  // row starts at the left edge like Music's, so the switcher keeps its
  // place when the tab changes (AT-LEFT).
  function auto() {
    var p = page();
    if (p === "radio") mount(document.querySelector("#rx-app .rx-bar"), "before");
    else if (p === "podcasts") {
      var n = document.getElementById("app-name");
      if (mount(document.getElementById("toolbar"), "before") && n) n.hidden = true;
    } else if (p) mount(document.getElementById("app-name"), "replace");
    npStart();   // AUDIO-1 K3b
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", auto);
  else auto();

  window.OrosAudioTabs = { pages: PAGES, page: page, go: go, route: route, take: take, strip: strip, mount: mount, word: word, settingsNav: settingsNav, wakeDlg: wakeDlg, nextAt: nextAt, npPick: npPick };
})();
