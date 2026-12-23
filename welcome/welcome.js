// WELCOME-1 (Chris 2026-12-14, "front door" stage 1): the presentation
// page of useoros.online. Language: ?lang=, then the orOS language this
// browser already uses (oros-lang), then the browser's own; EN, EL.
// Each language's title is its <article data-title>.
(function () {
  "use strict";
  var LANGS = ["en", "el"];
  function pick() {
    var m = /[?&]lang=([a-z]{2})\b/.exec(location.search);
    if (m && LANGS.indexOf(m[1]) >= 0) return m[1];
    // The Greek page at its own address (el/welcome/, made by tools/site-gen.js).
    if (/^\/el\//.test(location.pathname)) return "el";
    try {
      var s = localStorage.getItem("oros-lang");
      if (s && LANGS.indexOf(s) >= 0) return s;
    } catch (e) {}
    var n = String(navigator.language || "").slice(0, 2).toLowerCase();
    return LANGS.indexOf(n) >= 0 ? n : "en";
  }
  function set(l) {
    if (LANGS.indexOf(l) < 0) l = "en";
    document.documentElement.lang = l;
    LANGS.forEach(function (k) { document.getElementById(k).hidden = k !== l; });
    document.title = document.getElementById(l).getAttribute("data-title");
    [].forEach.call(document.querySelectorAll(".lang button"), function (b) {
      b.setAttribute("aria-pressed", String(b.getAttribute("data-l") === l));
    });
  }
  set(pick());
  [].forEach.call(document.querySelectorAll(".lang button"), function (b) {
    b.addEventListener("click", function () { set(b.getAttribute("data-l")); });
  });
})();
