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
  // One shared video dialog (design exchange): a press opens it and only
  // then the video loads; closing stops it. Never autoplays on its own.
  var dlg = document.getElementById("tour-dlg");
  if (dlg && dlg.showModal) {
    var vid = dlg.querySelector("video"), x = dlg.querySelector(".x");
    [].forEach.call(document.querySelectorAll("button.tour"), function (b) {
      b.addEventListener("click", function () {
        if (vid.getAttribute("src") !== b.getAttribute("data-video")) {
          vid.setAttribute("poster", b.getAttribute("data-poster"));
          vid.setAttribute("src", b.getAttribute("data-video"));
        }
        dlg.setAttribute("aria-label", b.getAttribute("data-label"));
        x.setAttribute("aria-label", b.getAttribute("data-close"));
        x.title = b.getAttribute("data-close");
        dlg.showModal();
        var p = vid.play();
        if (p && p.catch) p.catch(function () {});
      });
    });
    dlg.addEventListener("close", function () { vid.pause(); });
    dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
  } else {
    [].forEach.call(document.querySelectorAll("button.tour"), function (b) { b.hidden = true; });
  }
  // RSS-1: the follow dialog of each language; Copy puts the address on
  // the clipboard (or selects it where the clipboard is not allowed).
  [].forEach.call(document.querySelectorAll(".follow"), function (sec) {
    var d = sec.querySelector(".rss-dlg"), inp = sec.querySelector("input"), c = sec.querySelector(".rss-copy");
    if (!d || !d.showModal) return;
    sec.querySelector(".rss-open").addEventListener("click", function () { d.showModal(); });
    d.addEventListener("click", function (e) { if (e.target === d) d.close(); });
    var label = c.textContent;
    c.addEventListener("click", function () {
      var ok = function () { c.textContent = c.getAttribute("data-done"); setTimeout(function () { c.textContent = label; }, 2000); };
      inp.select();
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(inp.value).then(ok, function () {});
    });
  });
  set(pick());
  [].forEach.call(document.querySelectorAll(".lang button"), function (b) {
    b.addEventListener("click", function () { set(b.getAttribute("data-l")); });
  });
})();
