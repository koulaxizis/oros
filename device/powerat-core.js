// ============================================================
// orOS — device/powerat-core.js (Shut down later, PWR-AT, OrosPowerAt v1.0.0)
// ------------------------------------------------------------
// The timer state of Quick settings › Power › Later… (Soffitta tool 1
// = orOS proposal P1, Chris 2026-12-19 «Ναι, όπως προτείνεται»). The
// timer itself runs on the computer (the orOS System extension's host:
// oros-usb system/powerat.go, oros-portable launcher/powerat.go), so it
// holds with orOS closed; this file only turns a choice into seconds,
// reads what the extension reports, and says when to show the notice
// a minute before. Pure and without the DOM: orOS (qsettings.js) and
// Soffitta's standalone Shutdown timer use this same file unchanged.
// MIT, Christos Koulaxizis. Tests: tests/powerat.test.js.
//
// The extension's attributes on <html>:
//   data-oros-power-at-caps = "off reboot sleep [hibernate]"
//   data-oros-power-at      = "<end, Unix ms> <action>" while one runs
// and the requests orOS sends ("oros-power-at" event): "set <action>
// <seconds>", "cancel", "get". Seconds are 60..86400 (the host checks
// again); the actions are a fixed set.
// ============================================================
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OrosPowerAt = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  var VER = "1.0.0";
  var ACTIONS = ["off", "reboot", "sleep", "hibernate"];
  var MIN = 60, MAX = 86400;          // seconds
  var WARN = 60;                      // the notice: a minute before
  var IN = [15, 30, 60, 120, 240];    // minutes offered
  var MORE = 5;                       // "+5 minutes"

  function caps(attr) {
    var out = [];
    String(attr || "").split(/\s+/).forEach(function (a) {
      if (ACTIONS.indexOf(a) !== -1 && out.indexOf(a) === -1) out.push(a);
    });
    return ACTIONS.filter(function (a) { return out.indexOf(a) !== -1; });
  }
  function parse(attr) {
    var m = /^(\d{10,15}) (off|reboot|sleep|hibernate)$/.exec(String(attr || ""));
    if (!m) return null;
    var at = Number(m[1]);
    return Number.isSafeInteger(at) && at > 0 ? { at: at, action: m[2] } : null;
  }
  function clampSecs(s) {
    s = Math.round(Number(s));
    if (!isFinite(s)) return 0;
    if (s < MIN) return MIN;
    return s > MAX ? MAX : s;
  }
  // A choice → seconds from `now` (ms): minutes as a number or "15",
  // or a clock time "HH:MM" (today, or tomorrow when it has passed;
  // at least a minute). 0 = not a choice.
  function secsFor(choice, now) {
    var c = String(choice == null ? "" : choice);
    var m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(c);
    if (m) {
      var d = new Date(now);
      var at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), +m[1], +m[2], 0, 0).getTime();
      if (at - now < MIN * 1000) at = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, +m[1], +m[2], 0, 0).getTime();
      return clampSecs((at - now) / 1000);
    }
    if (!/^\d{1,4}$/.test(c)) return 0;
    var mins = Number(c);
    return mins > 0 && mins * 60 <= MAX ? clampSecs(mins * 60) : 0;
  }
  // The request string for the extension, or "" when it is not valid.
  function request(action, secs) {
    if (ACTIONS.indexOf(action) === -1) return "";
    secs = Math.round(Number(secs));
    if (!isFinite(secs) || secs < MIN || secs > MAX) return "";
    return "set " + action + " " + secs;
  }
  // Seconds left (whole, never below 0).
  function left(at, now) { return Math.max(0, Math.ceil((at - now) / 1000)); }
  // The notice is due: under a minute left, not yet at the end.
  function warn(at, now) { var l = left(at, now); return l > 0 && l <= WARN; }
  // "+5 minutes": seconds from now for the same action.
  function extend(at, now, mins) {
    return clampSecs(left(at, now) + (mins || MORE) * 60);
  }
  function fmtLeft(secs) {
    secs = Math.max(0, Math.floor(secs));
    var h = Math.floor(secs / 3600), m = Math.floor(secs % 3600 / 60), s = secs % 60;
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return h ? h + ":" + p(m) + ":" + p(s) : m + ":" + p(s);
  }

  return { VER: VER, ACTIONS: ACTIONS, MIN: MIN, MAX: MAX, WARN: WARN, IN: IN, MORE: MORE,
           caps: caps, parse: parse, secsFor: secsFor, request: request, left: left, warn: warn,
           extend: extend, fmtLeft: fmtLeft };
});
