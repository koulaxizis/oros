// ============================================================
// orOS gamekit/palette.js — colour-blind-safe colours in the games (v1.0.0)
// Wave E (improvement study 2026-12-26, CB-1). NOT an app: a plain
// script every game loads next to its own files, with its stylesheet:
//
//   <link rel="stylesheet" href="../gamekit/palette.css">
//   <script src="../gamekit/palette.js"></script>
//
// Off by default; the Game Center switches it on for this device
// (device-local key oros-games-cb, "1" = on; never synced: it is about
// the eyes of whoever uses this device). When on, it marks the page
// <html data-cb="1"> before the game draws, and palette.css gives the
// games whose pieces differ by colour the Okabe-Ito colours (safe for
// red-green and blue-yellow colour blindness). The games already show
// a second cue (a letter, a symbol or a shape); the colours make the
// pieces easier to tell apart at a glance. Wordle starts in its high
// contrast colours. A change shows when a game opens next.
//
// Settings › Accessibility › Colour filters changes the colours of
// the whole orOS; this switch changes only the games' own colours.
//
// API (window.orosPalette, or module.exports in Node):
//   KEY                   "oros-games-cb"
//   COLOURS               the eight Okabe-Ito colours
//   enabled() → bool      switched on here
//   set(on)               switch it on / off on this device
//   pick(list) → list     the safe colours instead of list, when on
//   apply()               set / clear <html data-cb> (done on load)
// ============================================================
(function (root) {
  "use strict";

  var KEY = "oros-games-cb";
  // Okabe & Ito (2008), "Color Universal Design"
  var COLOURS = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#0072B2", "#D55E00", "#CC79A7", "#F7F7F7"];

  function enabled() { try { return root.localStorage.getItem(KEY) === "1"; } catch (e) { return false; } }
  function set(on) {
    try {
      if (on) root.localStorage.setItem(KEY, "1"); else root.localStorage.removeItem(KEY);
    } catch (e) {}
    apply();
  }
  function pick(list) {
    if (!enabled() || !list) return list;
    return list.map(function (c, i) { return COLOURS[i % COLOURS.length]; });
  }
  function apply() {
    var d = root.document && root.document.documentElement;
    if (!d) return;
    if (enabled()) d.setAttribute("data-cb", "1"); else d.removeAttribute("data-cb");
  }

  var api = { KEY: KEY, COLOURS: COLOURS, enabled: enabled, set: set, pick: pick, apply: apply };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }
  root.orosPalette = api;
  apply();
  if (root.addEventListener) root.addEventListener("storage", function (e) { if (!e.key || e.key === KEY) apply(); });
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this));
