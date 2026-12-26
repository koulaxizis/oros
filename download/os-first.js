// OS-FIRST (design exchange soffitta-2, Chris 2026-12-23): the card for
// the visitor's own system goes to the top of its list, marked "For your
// system", and its file for that system becomes the main button. Reads
// only what the browser says about itself; nothing is sent or stored.
(function () {
  "use strict";
  var STR = {
    en: { mine: "For your system", windows: "Download for Windows", linux: "Download for Linux (AppImage)", mac: "Download for Mac (.dmg)" },
    el: { mine: "Για το σύστημά σου", windows: "Λήψη για Windows", linux: "Λήψη για Linux (AppImage)", mac: "Λήψη για Mac (.dmg)" }
  };
  var FILE = { windows: /\.exe$/i, linux: /\.AppImage$/i, mac: /\.dmg$/i };
  // Pure: the system from navigator values (tested in tests/os-first.test.js).
  function detect(platform, ua, touch) {
    var p = String(platform || "").toLowerCase(), u = String(ua || "");
    if (/android/i.test(u) || p === "android") return "android";
    if (/iPhone|iPad|iPod/.test(u) || p === "ios") return "ios";
    // iPadOS asks for the desktop site and says "Macintosh"; it has touch.
    if ((/mac/.test(p) || /Macintosh/.test(u)) && touch > 1) return "ios";
    if (/CrOS/.test(u) || p === "chrome os" || p === "chromeos") return "chromeos";
    if (/win/.test(p) || /Windows/.test(u)) return "windows";
    if (/mac/.test(p) || /Macintosh/.test(u)) return "mac";
    if (/linux/.test(p) || /Linux|X11/.test(u)) return "linux";
    return "";
  }
  function mark(os, doc) {
    if (!os) return 0;
    var n = 0;
    // Last to first, so the cards keep their page order at the top.
    [].slice.call(doc.querySelectorAll("section[data-os]")).reverse().forEach(function (sec) {
      if ((" " + sec.getAttribute("data-os") + " ").indexOf(" " + os + " ") < 0) return;
      var lang = (sec.closest("article") || doc.documentElement).getAttribute("lang") === "el" ? "el" : "en";
      sec.classList.add("mine");
      var ch = sec.querySelector(".ch");
      if (ch && !ch.querySelector(".badge.mine")) {
        var b = doc.createElement("span");
        b.className = "badge mine";
        b.textContent = STR[lang].mine;
        ch.appendChild(b);
      }
      var grid = sec.parentNode;
      if (grid && grid.classList && grid.classList.contains("grid") && grid.firstElementChild !== sec) grid.insertBefore(sec, grid.firstElementChild);
      var want = FILE[os];
      if (want) {
        var links = sec.querySelectorAll("a[href]"), file = null, i;
        for (i = 0; i < links.length; i++) {
          if (want.test(links[i].getAttribute("href"))) { file = links[i]; break; }
        }
        if (file) {
          var btns = sec.querySelectorAll("a.btn"), done = false;
          for (i = 0; i < btns.length; i++) {
            if (btns[i] === file) { done = true; continue; }
            btns[i].classList.add("soft");
          }
          if (!done && !sec.querySelector("a.btn.os-main")) {
            var a = doc.createElement("a");
            a.className = "btn os-main";
            a.href = file.getAttribute("href");
            a.textContent = STR[lang][os];
            var first = btns[0];
            if (first) first.parentNode.insertBefore(a, first); else sec.appendChild(a);
            if (first) first.parentNode.insertBefore(doc.createTextNode(" "), first);
          } else if (done) {
            file.classList.remove("soft");
          }
        }
      }
      n++;
    });
    return n;
  }
  if (typeof module === "object" && module.exports) { module.exports = { detect: detect, mark: mark }; return; }
  var nav = navigator, plat = (nav.userAgentData && nav.userAgentData.platform) || nav.platform || "";
  mark(detect(plat, nav.userAgent, nav.maxTouchPoints || 0), document);
})();
