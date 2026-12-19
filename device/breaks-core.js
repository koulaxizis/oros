// ============================================================
// orOS — device/breaks-core.js (Breaks, BRK-1, OrosBreaks v1.0.0)
// ------------------------------------------------------------
// The break timer of Settings › Screen time › Breaks (Soffitta tool 8
// = orOS proposal P7, Chris 2026-12-19 «Ναι, κλειστές αρχικά»):
//   • Eyes (20-20-20): every 20 minutes of use, look at something
//     about 6 metres (20 feet) away for 20 seconds.
//   • Stand up: every 30, 45 (default) or 60 minutes of use.
// Both off by default. Only time in use counts (the caller says when
// the person is using the screen); time away is a break of its own: a
// minute away rests the eyes, five minutes away count as standing up.
// "Later" asks again after 5 more minutes of use; "Done" and "Skip"
// start the count again (standing up rests the eyes too).
//
// Pure and without the DOM: orOS (device/screentime.js) and Soffitta's
// standalone Break reminder (Tauri) use this same file unchanged.
// MIT, Christos Koulaxizis. Tests: tests/breaks.test.js.
//
// State (device-local, never synced): { v: 1, eyes, stand, every
// (minutes), e / s (ms used since the last eyes / stand break), le / ls
// (a "Later": the count at which it asks again, 0 = none), at (the
// last moment in use, ms) }.
// ============================================================
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OrosBreaks = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  var VER = "1.0.0";
  var EYES_EVERY = 20 * 60000;   // 20 minutes of use
  var EYES_LOOK = 20;            // seconds to look away
  var STAND = [30, 45, 60];      // minutes of use
  var STAND_DEFAULT = 45;
  var EYES_REST = 60000;         // away this long: the eyes rested
  var STAND_REST = 5 * 60000;    // away this long: a stand-up break
  var LATER = 5 * 60000;         // "Later": 5 more minutes of use
  var ACTIVE = 60000;            // input in the last minute = in use
  var DAY = 86400000;

  function ms(v) {
    var n = Math.floor(Number(v));
    return isFinite(n) && n > 0 ? Math.min(DAY, n) : 0;
  }
  function clean(v) {
    v = v && typeof v === "object" && !Array.isArray(v) ? v : {};
    var every = Number(v.every);
    var at = Number(v.at);
    return {
      v: 1,
      eyes: v.eyes === true,
      stand: v.stand === true,
      every: STAND.indexOf(every) !== -1 ? every : STAND_DEFAULT,
      e: ms(v.e), s: ms(v.s), le: ms(v.le), ls: ms(v.ls),
      at: isFinite(at) && at > 0 ? at : 0
    };
  }
  function on(st) { return !!(st && (st.eyes === true || st.stand === true)); }

  // Is the person using the screen now? c = { visible, locked, focused,
  // idle (ms since the last input) }.
  function inUse(c) {
    return !!(c && c.visible && !c.locked && c.focused && Number(c.idle) < ACTIVE);
  }

  // A moment `now` in use (active) or not: time in use since the last
  // moment in use is added; a longer gap is a break.
  function step(st, now, active) {
    var o = clean(st);
    if (!active || !on(o)) return o;
    var gap = o.at ? now - o.at : 0;
    if (gap >= STAND_REST) { o.e = o.s = o.le = o.ls = 0; }
    else if (gap >= EYES_REST) { o.e = o.le = 0; }      // time away is not time in use
    else if (gap > 0) { o.e = Math.min(DAY, o.e + gap); o.s = Math.min(DAY, o.s + gap); }
    o.at = now;
    return o;
  }

  // What is due now: "stand", "eyes" or "". Standing up comes first
  // (it rests the eyes too).
  function due(st) {
    var o = clean(st);
    if (o.stand && o.s >= Math.max(o.every * 60000, o.ls)) return "stand";
    if (o.eyes && o.e >= Math.max(EYES_EVERY, o.le)) return "eyes";
    return "";
  }

  // The answer to a reminder: "done", "skip" or "later".
  function answer(st, kind, what) {
    var o = clean(st);
    if (kind !== "eyes" && kind !== "stand") return o;
    if (what === "later") {
      if (kind === "eyes") o.le = Math.min(DAY, o.e + LATER);
      else o.ls = Math.min(DAY, o.s + LATER);
      return o;
    }
    if (what !== "done" && what !== "skip") return o;
    o.e = o.le = 0;
    if (kind === "stand") o.s = o.ls = 0;
    return o;
  }

  // Quiet: no reminder now, it waits. c = { hidden, locked, focus (a
  // focus mode or Do Not Disturb), game, fullscreen (a game, a video,
  // a presentation), call }.
  function quiet(c) {
    c = c || {};
    return !!(c.hidden || c.locked || c.focus || c.game || c.fullscreen || c.call);
  }

  // Settings: { eyes, stand, every }; turning one on starts its count.
  function set(st, patch) {
    var o = clean(st);
    patch = patch && typeof patch === "object" ? patch : {};
    if ("eyes" in patch) {
      var e = patch.eyes === true;
      if (e && !o.eyes) o.e = o.le = 0;
      o.eyes = e;
    }
    if ("stand" in patch) {
      var s = patch.stand === true;
      if (s && !o.stand) o.s = o.ls = 0;
      o.stand = s;
    }
    if ("every" in patch && STAND.indexOf(Number(patch.every)) !== -1) {
      o.every = Number(patch.every);
      o.ls = 0;
    }
    if (!on(o)) { o.e = o.s = o.le = o.ls = 0; o.at = 0; }
    return o;
  }

  // Minutes of use left until each reminder (for Settings), or -1 when off.
  function left(st) {
    var o = clean(st);
    var m = function (x) { return Math.max(0, Math.ceil(x / 60000)); };
    return {
      eyes: o.eyes ? m(Math.max(EYES_EVERY, o.le) - o.e) : -1,
      stand: o.stand ? m(Math.max(o.every * 60000, o.ls) - o.s) : -1
    };
  }

  return {
    VER: VER, EYES_EVERY: EYES_EVERY, EYES_LOOK: EYES_LOOK, STAND: STAND, STAND_DEFAULT: STAND_DEFAULT,
    EYES_REST: EYES_REST, STAND_REST: STAND_REST, LATER: LATER, ACTIVE: ACTIVE,
    clean: clean, on: on, inUse: inUse, step: step, due: due, answer: answer, quiet: quiet, set: set, left: left
  };
});
