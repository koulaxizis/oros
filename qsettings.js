// ============================================================
// orOS — qsettings.js (Quick settings, GNOME style, v1.3.0)
// ------------------------------------------------------------
// A shell component, like osk.js and quickmenu.js: it runs IN the
// shell document. shell.js calls attach() once at boot (also in a
// single app) and refresh() when the language changes. A bundle
// without this file draws exactly what it drew before.
//
//   • A status button at the right end of the top bar (#qs-btn):
//     network (online / offline), a crossed bell while Do Not
//     Disturb is on, the battery when the device has one and runs
//     on it, and the power symbol. One click opens the panel, as the
//     system menu of GNOME does. Ctrl+Alt+Shift+M too (SC_DEFS).
//   • The panel (#qs-panel, a non-modal dialog under the bar):
//       top row   battery · language · Settings · Lock (when the
//                 screen lock is on) · Power (Restart orOS, and the
//                 computer's own Restart / Shut down on orOS USB);
//       #qs-sys   empty here; the orOS USB system extension fills it
//                 with the volume and brightness sliders and the
//                 Wi-Fi and Bluetooth buttons (see "System part");
//       buttons   GNOME's rounded toggles in two columns: Network
//                 (status), Sync (tap = sync now, › = Settings),
//                 Dark style, Night Light (nightlight.js: tap = warm
//                 now / off until the next evening, › = Settings),
//                 Do Not Disturb (› = for one hour, until
//                 tomorrow morning, until I turn it off), Large text,
//                 High contrast, On-screen keyboard (not on phones),
//                 Clipboard (1.1.0, only while the clipboard history
//                 of cliphist.js is on: opens its panel), Emoji (1.1.0,
//                 emoji.js: the emoji picker), Colour filter (1.2.0,
//                 a11yfx.js: tap = off / the last filter, › = Settings
//                 › Accessibility), Read aloud (1.2.0,
//                 READ-1, only while it is on for this device: reads
//                 the text selected in the app in front, or stops),
//                 Keep awake (1.3.0: › = 1 hour, 2 hours, until I
//                 turn it off), Energy saver (1.3.0, see "Power"),
//                 Screenshot (1.6.0, QS-SHOT-1) and Screen recording
//                 (1.7.0, QS-REC-1: tap = record, while it runs tap =
//                 stop, › = its options in Screen Capture; hidden where
//                 the browser cannot share the screen, e.g. phones) and
//                 Pick a colour (1.8.0, QS-PICK-1, Soffitta wave 2: tap =
//                 the browser's eyedropper over the whole screen, the
//                 colour's HEX is copied; › = HEX / RGB / HSL with Copy
//                 and the last 8 colours, device-local "oros-qs-colours";
//                 only where the browser has an EyeDropper: Chrome, Edge,
//                 orOS Portable and USB);
//       playing   one row per sound that plays in the shell (Music,
//                 Podcasts, Radio, Sound Mixer) with Play / Pause.
//     Every switch goes through the shell's own setter (theme,
//     accessibility, language) or the module that owns it (DND in
//     notifications.js, the keyboard in osk.js, the lock in lock.js),
//     so the panel stores nothing of its own and Settings stays the
//     one full place for each of them.
//   • Closes on Escape, a click outside, the shell losing the focus
//     (a click in an app) and on any action that opens something.
//     Phones (≤ 480 px): the panel is the full width under the bar.
//
// System part (orOS USB, oros-usb system/extension/content.js):
//   The extension's content script shares this document. The panel
//   dispatches the DOM event "oros-qs" on document with detail
//   "open" or "close" (a string: it crosses the extension's isolated
//   world). The extension then fills #qs-sys (sliders .qs-slider),
//   #qs-sys-pills (.qs-pill buttons, first in the grid) and
//   #qs-power-sys (menu buttons .qs-menu-item), with this file's
//   classes. It sets
//   <html data-oros-qs-sys="1"> so the shell's own Network button
//   steps aside for its Wi-Fi button. It only answers these events and
//   never opens the panel itself. Nothing here depends on it; an
//   older stick keeps its own System button.
//
// Power (1.3.0, PWR-1), device-local like Do Not Disturb:
//   • Keep awake ("oros-awake": "on" or the end in ms) holds a Screen
//     Wake Lock while orOS is on screen (re-requested when it comes
//     back) and sets <html data-oros-awake="1">; the orOS USB system
//     extension pauses the screen blanking and sleep while it is set.
//   • In the background (P5, Soffitta tool 6, Chris 2026-12-19 «Ναι,
//     με μακριές εργασίες»): the System extension's ping carries it to
//     the launcher (orOS Portable, installed orOS), which holds the
//     computer awake with orOS hidden too, and lets go when it ends or
//     orOS quits. While a long job runs (Keep awake › While a long job
//     runs, "oros-awake-jobs", on unless "off"): apps call
//     orosQS.job(name, window) → release(); while one runs
//     <html data-oros-awake-job="1"> keeps the computer (not the screen)
//     awake through the extension, and the browser's Screen Wake Lock
//     where there is no extension. A job ends at release (it lingers
//     JOB_LINGER, so a render in parts does not flicker), when its
//     window closes, or after JOB_MAX. Studio renders, Photo Lab's
//     batch and a Files sync still running after 30 s use it.
//   • Only on the charger (1.9.0, AWAKE-AC, Soffitta round 2, Chris
//     2026-12-22; "oros-awake-ac" = "1", off by default, shown only
//     where a battery is known): Keep awake stays chosen but holds
//     nothing while the battery runs the device, and holds again on
//     the charger; the button says "Paused on battery".
// Pick a colour (1.9.0, QS-SHADE): five lighter/darker shades of the
//     colour shown, a tap copies its HEX.
//   • Energy saver ("oros-saver": "on", or "off-low" = turned off on a
//     low battery, until the next charge) also turns on by itself under
//     20 % battery while not charging, and off again on the charger.
//     <html data-oros-saver> is always "1" or "0" once this file runs;
//     the live wallpaper (shell.js), Living land, the weather desktop,
//     seasonal effects, the app open/close animation and widgets read
//     it (their own battery rule only runs where the attribute is
//     missing). The DOM event "oros-power" on document says it changed.
//     Sync, notifications, alarms and sound never wait for it.
//
// Shut down later (PWR-AT, Soffitta P1, Chris 2026-12-19): where the
//   System extension sets <html data-oros-power-at-caps>, the power menu
//   has Later… (what: shut down / restart / sleep / hibernate; when: in
//   15 min to 4 hours or at a time). It fires "oros-power-at" ("set
//   <action> <seconds>", "cancel") and the extension's host keeps the
//   timer, also with orOS closed; <html data-oros-power-at> ("<end ms>
//   <action>") puts the end time on the status button, Cancel and +5
//   minutes in the menu, and a notice a minute before with a big Cancel.
//   device/powerat-core.js (OrosPowerAt) loads only then.
//
// Pure logic (DND times, labels, the battery rule) is unit-tested in
// node (tests/qsettings.test.js).
// ============================================================
(function (root) {
  "use strict";

  var VER = "1.9.0";
  var HOUR = 3600000;

  // ---------- 1. Model (pure) ----------
  // Do Not Disturb, as notifications.js stores it (device-local
  // "oros-dnd"): "on" = until turned off, a number = until that ms.
  function dndUntil(choice, now) {
    if (choice === "hour") return now + HOUR;
    if (choice === "morning") {
      var d = new Date(now);
      d.setHours(8, 0, 0, 0);
      if (d.getTime() <= now) d.setDate(d.getDate() + 1);
      return d.getTime();
    }
    return "on";
  }
  // The second line of the DND button: "" when off, else until when.
  function dndSub(dnd, now, fmtTime, t) {
    if (!dnd || !dnd.on) return "";
    if (!dnd.until) return t("qs.dnd.untiloff");
    var d = new Date(dnd.until), n = new Date(now);
    var same = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
    return t(same ? "qs.dnd.until" : "qs.dnd.untiltomorrow").replace("{t}", fmtTime(d));
  }
  // Sync state from the shell (autoSyncDot's words) → string key.
  var SYNC_KEYS = { off: "qs.sync.off", locked: "qs.sync.locked", dirty: "qs.sync.dirty",
                    idle: "qs.sync.idle", syncing: "qs.sync.working", synced: "qs.sync.idle",
                    err: "qs.sync.error" };
  function syncKey(s) { return SYNC_KEYS[s] || "qs.sync.off"; }
  // A battery is worth showing when the device runs on it, or is not
  // full yet. A desktop reports "charging, 100 %" forever: nothing.
  function batteryShown(b) {
    if (!b || typeof b.level !== "number" || !isFinite(b.level)) return false;
    return !b.charging || b.level < 0.995;
  }
  function batteryPct(b) { return Math.round(Math.max(0, Math.min(1, b.level)) * 100); }
  // orOS USB's extension reports the battery as "<percent>:<1|0>" on
  // <html data-oros-sys-battery> (Linux Chromium's own needs UPower).
  function batteryAttr(v) {
    var m = /^(\d{1,3}):([01])$/.exec(v || "");
    if (!m) return null;
    return { level: Math.min(100, Number(m[1])) / 100, charging: m[2] === "1" };
  }
  // Text on the accent colour: black or white, whichever reads better
  // (skins' accents run from pale gold to deep green). "" when unknown.
  function onAccent(css) {
    var v = String(css || "").trim(), r, g, b, m;
    if ((m = /^#([0-9a-f]{3})$/i.exec(v))) v = "#" + m[1].replace(/(.)/g, "$1$1");
    if ((m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(v))) {
      r = parseInt(m[1], 16); g = parseInt(m[2], 16); b = parseInt(m[3], 16);
    } else if ((m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(v))) {
      r = +m[1]; g = +m[2]; b = +m[3];
    } else return "";
    var lin = function (c) { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    var L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    return (L + 0.05) / 0.05 >= 1.05 / (L + 0.05) ? "#000" : "#fff";
  }
  // The second line of the Night Light button: until when it holds
  // ("" when off with nothing planned, or always on).
  function nightSub(n, fmt, t) {
    if (!n || !n.until) return "";
    var k = n.active ? "qs.night.until" : "qs.night.from";
    return t(k).replace("{t}", fmt(new Date(n.until)));
  }
  // The second line of the Bedtime button (screentime.js S3): until
  // when tonight's runs, from when it starts, or "Off tonight".
  function bedSub(b, fmt, t) {
    if (!b || !b.on) return "";
    if (b.skipped) return t("qs.bed.off");
    if (b.active && b.end) return t("qs.night.until").replace("{t}", fmt(new Date(b.end)));
    if (b.next) return t("qs.night.from").replace("{t}", fmt(new Date(b.next)));
    return "";
  }
  // Large text: on from 130 % up to the largest; off = 100 %.
  function bigOn(size) { return size >= 130; }

  // Keep awake: the stored value for a choice ("hour", "2h", "on").
  function awakeUntil(choice, now) {
    if (choice === "hour") return now + HOUR;
    if (choice === "2h") return now + 2 * HOUR;
    return "on";
  }
  // The stored "oros-awake" → { on, until } (until 0 = until turned off).
  function awakeState(raw, now) {
    if (raw === "on") return { on: true, until: 0 };
    var n = Number(raw);
    if (raw && isFinite(n) && n > now) return { on: true, until: n };
    return { on: false, until: 0 };
  }
  // AWAKE-AC (Soffitta round 2): "Only on the charger" pauses Keep awake
  // while a battery runs the device (charging false), and it holds
  // again on the charger; no battery known = it holds as before.
  function awakeHeld(a, acOnly, b) {
    if (!a || !a.on) return false;
    return !(acOnly && b && b.charging === false);
  }
  // The second line of the Keep awake button (job: a long job holds it).
  function awakeSub(a, now, fmtTime, t, job) {
    if (!a || !a.on) return job ? t("qs.awake.job") : "";
    if (!a.until) return t("qs.awake.untiloff");
    var d = new Date(a.until), n = new Date(now);
    var same = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
    return t(same ? "qs.awake.until" : "qs.awake.untiltomorrow").replace("{t}", fmtTime(d));
  }
  // P5: the long jobs still running at now (each { until, win }): one
  // past its time or whose window has closed is dropped.
  function jobsLive(list, now) {
    return (list || []).filter(function (j) {
      if (!j || !(j.until > now)) return false;
      if (!j.win) return true;
      try { return !j.win.closed; } catch (e) { return false; }
    });
  }
  // Low battery, the rule seasonal.js and the wallpapers always used.
  function lowBattery(b) {
    return !!(b && typeof b.level === "number" && isFinite(b.level) && b.level < 0.2 && !b.charging);
  }
  // Energy saver from the stored "oros-saver" and the battery:
  // { on, auto } (auto = it turned on by itself on a low battery).
  function saverState(stored, b) {
    if (stored === "on") return { on: true, auto: false };
    if (lowBattery(b) && stored !== "off-low") return { on: true, auto: true };
    return { on: false, auto: false };
  }
  // What to store after a press: on → off (held until the next charge
  // when the battery is low), off → on.
  function saverToggle(stored, b) {
    if (saverState(stored, b).on) return lowBattery(b) ? "off-low" : "";
    return "on";
  }
  // On the charger a refusal ("off-low") is forgotten.
  function saverStored(stored, b) {
    return stored === "off-low" && b && b.charging ? "" : (stored || "");
  }

  // QS-REC-1: the running recording's line ("1:05", "Paused 1:05").
  function recSub(st, t) {
    if (!st || !(st.ms >= 0)) return "";
    var s = Math.floor(st.ms / 1000), m = Math.floor(s / 60), h = Math.floor(m / 60);
    s %= 60;
    var c = h ? h + ":" + (m % 60 < 10 ? "0" : "") + (m % 60) + ":" + (s < 10 ? "0" : "") + s : m + ":" + (s < 10 ? "0" : "") + s;
    return st.paused ? t("qs.rec.paused").replace("{t}", c) : c;
  }

  // QS-PICK-1 (Soffitta wave 2, tool 2, Chris 2026-12-20): a colour
  // picked from the screen. Only "#rrggbb" ever comes out; anything
  // else is null, so a stored list or the browser's answer can never
  // put more than a colour into a style.
  function pickHex(v) {
    var m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(v == null ? "" : v).trim());
    if (m) {
      var h = m[1].toLowerCase();
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      return "#" + h;
    }
    var r = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*[\d.]+\s*)?\)$/i.exec(String(v == null ? "" : v).trim());
    if (!r) return null;
    var out = "#";
    for (var i = 1; i <= 3; i++) {
      var n = +r[i];
      if (n > 255) return null;
      out += (n < 16 ? "0" : "") + n.toString(16);
    }
    return out;
  }
  // The three ways to write it, as CSS takes them.
  function pickFormats(hex) {
    hex = pickHex(hex);
    if (!hex) return null;
    var r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
    var rr = r / 255, gg = g / 255, bb = b / 255;
    var mx = Math.max(rr, gg, bb), mn = Math.min(rr, gg, bb), d = mx - mn;
    var l = (mx + mn) / 2, h = 0, s = 0;
    if (d) {
      s = d / (1 - Math.abs(2 * l - 1));
      h = mx === rr ? ((gg - bb) / d) % 6 : mx === gg ? (bb - rr) / d + 2 : (rr - gg) / d + 4;
      h = Math.round(h * 60);
      if (h < 0) h += 360;
      if (h === 360) h = 0;
    }
    return {
      hex: hex.toUpperCase(),
      rgb: "rgb(" + r + ", " + g + ", " + b + ")",
      hsl: "hsl(" + h + ", " + Math.round(s * 100) + "%, " + Math.round(l * 100) + "%)"
    };
  }
  // QS-SHADE (Soffitta round 2): five shades of a colour, lightest
  // first: mixed with white 50 % and 25 %, the colour, black 25 % and
  // 50 %. Each is "#rrggbb" (pickHex), null for junk.
  function pickShades(hex) {
    hex = pickHex(hex);
    if (!hex) return null;
    var c = [1, 3, 5].map(function (i) { return parseInt(hex.slice(i, i + 2), 16); });
    return [[255, .5], [255, .25], [0, 0], [0, .25], [0, .5]].map(function (m) {
      return "#" + c.map(function (v) {
        var n = Math.round(v + (m[0] - v) * m[1]);
        return (n < 16 ? "0" : "") + n.toString(16);
      }).join("");
    });
  }
  // The last PICK_MAX colours, newest first, each once; junk dropped.
  var PICK_MAX = 8;
  function pickList(stored, add) {
    var a = [];
    try { a = JSON.parse(stored || "[]"); } catch (e) { a = []; }
    if (!Array.isArray(a)) a = [];
    var out = [], h = pickHex(add);
    if (h) out.push(h);
    for (var i = 0; i < a.length && out.length < PICK_MAX; i++) {
      var c = pickHex(a[i]);
      if (c && out.indexOf(c) < 0) out.push(c);
    }
    return out;
  }

  var model = { VER: VER, recSub: recSub, dndUntil: dndUntil, dndSub: dndSub, syncKey: syncKey,
                batteryShown: batteryShown, batteryPct: batteryPct, batteryAttr: batteryAttr, bigOn: bigOn, onAccent: onAccent, nightSub: nightSub,
                awakeUntil: awakeUntil, awakeState: awakeState, awakeSub: awakeSub, awakeHeld: awakeHeld, jobsLive: jobsLive, lowBattery: lowBattery,
                saverState: saverState, saverToggle: saverToggle, saverStored: saverStored, bedSub: bedSub,
                pickHex: pickHex, pickFormats: pickFormats, pickList: pickList, pickShades: pickShades };
  if (typeof module !== "undefined" && module.exports) module.exports = model;
  if (typeof document === "undefined") return;

  // ---------- 2. Shell side ----------
  var doc = document;
  var host = null, btn = null, panel = null, sub = "", battery = null, recTick = 0;
  var lastFocus = null;

  function t(k) { return typeof root.t === "function" ? root.t(k) : k; }
  function fmtTime(d) {
    try {
      var loc = root.orosI18n ? root.orosI18n.locale(host.lang()) : undefined;
      return d.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit", hour12: false });
    } catch (e) { return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); }
  }
  function call(fn) { try { return fn(); } catch (e) { return undefined; } }

  var CSS = [
    "#qs-btn { display: inline-flex; align-items: center; gap: 5px; min-height: 40px; padding: 0 9px; margin-left: 2px;",
    "  background: transparent; border: none; border-radius: 999px; color: var(--text); cursor: pointer; font: inherit; font-size: 13px; }",
    "#qs-btn:focus-visible, #qs-btn[aria-expanded=\"true\"] { background: var(--accent-soft); outline: none; }",
    "@media (hover: hover) { #qs-btn:hover { background: var(--accent-soft); } }",
    "#qs-btn svg { width: 16px; height: 16px; flex: none; }",
    "#qs-btn .qs-off { opacity: .55; }",
    "#oros-bar.bar-tight #qs-btn { padding: 0 6px; gap: 3px; }",
    "#qs-panel { position: fixed; z-index: 1200; top: calc(46px + env(safe-area-inset-top, 0px)); right: 8px; width: 368px;",
    "  max-height: calc(100dvh - 60px - env(safe-area-inset-top, 0px)); overflow: auto; box-sizing: border-box; padding: 14px;",
    "  background: var(--panel-bg, var(--bar-bg)); color: var(--text); border: 1px solid var(--border); border-radius: 22px;",
    "  box-shadow: 0 10px 34px var(--shadow, rgba(0,0,0,.4)); font-size: 14px; }",
    "#qs-panel [hidden] { display: none !important; }",
    ".qs-top { display: flex; align-items: center; gap: 6px; margin-bottom: 12px; }",
    ".qs-search { display: flex; align-items: center; gap: 8px; margin: 0 0 12px; padding: 0 14px; min-height: 44px; border-radius: 999px;",
    "  background: rgba(127,127,127,.14); border: 1px solid var(--border); }",
    ".qs-search svg { width: 16px; height: 16px; flex: none; opacity: .7; }",
    ".qs-search input { flex: 1; min-width: 0; border: none; background: transparent; color: var(--text); font: inherit; font-size: 14px; outline: none; padding: 10px 0; }",
    ".qs-search:focus-within { outline: 2px solid var(--accent); outline-offset: 1px; }",
    ".qs-top .qs-grow { flex: 1; min-width: 0; }",
    ".qs-batt { display: inline-flex; align-items: center; gap: 6px; padding: 0 12px; height: 40px; border-radius: 999px;",
    "  background: var(--accent-soft); font-size: 13px; white-space: nowrap; }",
    ".qs-round { width: 44px; height: 44px; flex: none; display: inline-flex; align-items: center; justify-content: center;",
    "  border-radius: 50%; border: none; background: var(--accent-soft); color: var(--text); cursor: pointer; font: inherit; font-size: 13px; font-weight: 700; }",
    ".qs-round:hover, .qs-round:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }",
    ".qs-round[aria-expanded=\"true\"] { background: var(--accent); color: var(--qs-on, var(--accent-ink, #fff)); }",
    ".qs-round svg, .qs-pill svg, .qs-slider svg, .qs-media svg, .qs-batt svg { width: 18px; height: 18px; flex: none; }",
    ".qs-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 0 0 10px; }",
    ".qs-pill { display: flex; align-items: stretch; min-height: 52px; border-radius: 999px; overflow: hidden;",
    "  background: var(--accent-soft); color: var(--text); }",
    ".qs-pill.on { background: var(--accent); color: var(--qs-on, var(--accent-ink, #fff)); }",
    ".qs-pill > button { border: none; background: transparent; color: inherit; font: inherit; cursor: pointer; }",
    ".qs-pill > button:focus-visible { outline: 2px solid var(--text); outline-offset: -3px; border-radius: 999px; }",
    ".qs-pill-main { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; padding: 6px 6px 6px 16px; text-align: left; }",
    ".qs-pill-main:hover, .qs-pill-more:hover { background: rgba(127,127,127,.16); }",
    ".qs-pill-text { min-width: 0; display: flex; flex-direction: column; line-height: 1.2; }",
    // A long name (Greek, German) takes two lines instead of an ellipsis.
    ".qs-pill-text b { font-weight: 700; font-size: 13.5px; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical;",
    "  -webkit-line-clamp: 2; overflow-wrap: anywhere; hyphens: auto; }",
    ".qs-pill-text small { font-size: 12px; opacity: .8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
    ".qs-pill-more { width: 40px; flex: none; display: inline-flex; align-items: center; justify-content: center;",
    "  border-left: 1px solid rgba(127,127,127,.25) !important; }",
    ".qs-pill.qs-static .qs-pill-main { cursor: default; }",
    ".qs-pill.qs-static .qs-pill-main:hover { background: transparent; }",
    ".qs-slider { display: flex; align-items: center; gap: 10px; margin: 0 0 12px; }",
    ".qs-slider > button { width: 40px; height: 40px; flex: none; border-radius: 50%; border: none; background: transparent;",
    "  color: var(--text); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }",
    ".qs-slider > button:hover { background: var(--accent-soft); }",
    ".qs-slider input[type=range] { flex: 1; min-width: 0; accent-color: var(--accent); height: 28px; }",
    ".qs-menu { margin: -2px 0 12px; padding: 8px; border-radius: 16px; background: var(--accent-soft); }",
    ".qs-menu h3 { margin: 4px 8px 6px; font-size: 13px; font-weight: 700; }",
    ".qs-menu-item { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 44px; padding: 0 12px; box-sizing: border-box;",
    "  border: none; border-radius: 10px; background: transparent; color: var(--text); font: inherit; text-align: left; cursor: pointer; }",
    ".qs-menu-item:hover, .qs-menu-item:focus-visible { background: rgba(127,127,127,.18); outline: none; }",
    ".qs-menu-item svg { width: 18px; height: 18px; flex: none; }",
    ".qs-menu-item[role=switch]::after { content: ''; margin-left: auto; flex: none; width: 18px; text-align: center; font-weight: 700; }",
    ".qs-menu-item[aria-checked=true]::after { content: '\\2713'; }",
    ".qs-pick-now { display: flex; align-items: center; gap: 10px; padding: 4px 8px 8px; }",
    ".qs-pick-big { width: 44px; height: 44px; flex: none; border-radius: 12px; border: 1px solid var(--border, rgba(127,127,127,.4)); }",
    ".qs-pick-vals { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }",
    ".qs-pick-val { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 36px; padding: 0 10px; border-radius: 10px; border: none;",
    "  background: rgba(127,127,127,.12); color: var(--text); font: inherit; font-size: 13px; cursor: pointer; text-align: left; }",
    ".qs-pick-val code { font-family: ui-monospace, Consolas, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
    ".qs-pick-val small { flex: none; opacity: .75; }",
    ".qs-pick-val:hover, .qs-pick-val:focus-visible { background: rgba(127,127,127,.24); outline: none; }",
    ".qs-pick-swatches { display: flex; flex-wrap: wrap; gap: 8px; padding: 2px 8px 8px; }",
    ".qs-pick-sw { width: 32px; height: 32px; border-radius: 50%; border: 1px solid var(--border, rgba(127,127,127,.4)); cursor: pointer; padding: 0; }",
    ".qs-pick-sw[aria-pressed=true] { outline: 2px solid var(--accent); outline-offset: 2px; }",
    ".qs-menu-item.on { background: var(--accent); color: var(--qs-on, var(--accent-ink, #fff)); font-weight: 700; }",
    ".qs-later { display: flex; flex-direction: column; gap: 8px; }",
    ".qs-later[hidden] { display: none; }",
    ".qs-later-run { margin: 4px 12px 0; font-weight: 700; }",
    ".qs-later-row { display: flex; flex-wrap: wrap; gap: 8px; padding: 0 4px 4px; }",
    ".qs-later-row button { flex: 1 1 auto; min-height: 40px; border-radius: 10px; border: 1px solid var(--border, rgba(127,127,127,.4)); background: transparent; color: var(--text); font: inherit; font-weight: 700; cursor: pointer; padding: 6px 12px; }",
    ".qs-later-row button.qs-main { background: var(--accent); border-color: var(--accent); color: var(--qs-on, var(--accent-ink, #fff)); }",
    ".qs-later-field { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 0 12px; font-size: 13px; }",
    ".qs-later-field select, .qs-later-field input { min-height: 36px; max-width: 60%; border-radius: 8px; border: 1px solid var(--border, rgba(127,127,127,.4)); background: var(--bg, #17161a); color: var(--text); font: inherit; padding: 0 8px; }",
    "#qs-pa-warn { position: fixed; top: 56px; left: 50%; transform: translateX(-50%); z-index: 2147483001; width: min(380px, calc(100vw - 24px)); box-sizing: border-box;",
    "  padding: 16px; border-radius: 16px; border: 1px solid var(--border, rgba(127,127,127,.4)); background: var(--panel-bg, #1d1a13); color: var(--text); box-shadow: 0 14px 40px rgba(0,0,0,.45); }",
    "#qs-pa-warn h2 { margin: 0 0 6px; font-size: 18px; }",
    "#qs-pa-warn p { margin: 0 0 12px; font-size: 14px; opacity: .85; line-height: 1.4; }",
    "#qs-pa-warn .qs-later-row { padding: 0; }",
    "#qs-pa-warn .qs-later-row button { min-height: 48px; font-size: 16px; }",
    ".qs-focus-modes { display: flex; flex-direction: column; }",
    "#qs-sys-pills { display: contents; }",
    ".qs-media { display: flex; flex-direction: column; gap: 8px; }",
    ".qs-media-row { display: flex; align-items: center; gap: 10px; padding: 6px 6px 6px 14px; border-radius: 16px; background: var(--accent-soft); }",
    ".qs-media-open { flex: 1; min-width: 0; border: none; background: transparent; color: var(--text); font: inherit; text-align: left;",
    "  cursor: pointer; display: flex; flex-direction: column; line-height: 1.25; padding: 4px 0; }",
    ".qs-media-open b { font-size: 13px; }",
    ".qs-media-open small { font-size: 12px; opacity: .8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
    ".qs-media-row .qs-round { width: 40px; height: 40px; background: var(--accent); color: var(--qs-on, var(--accent-ink, #fff)); }",
    "html[data-oros-contrast=\"high\"] .qs-pill, html[data-oros-contrast=\"high\"] .qs-round { outline: 1px solid var(--text); }",
    // Phones: last, so it wins over the rules above.
    "@media (max-width: 480px) { #qs-panel { left: 6px; right: 6px; width: auto; border-radius: 18px; padding: 12px; }",
    "  .qs-grid { gap: 8px; } .qs-pill-main { padding: 6px 2px 6px 11px; gap: 7px; } .qs-pill-more { width: 30px; }",
    "  .qs-pill-text b { font-size: 12px; } }"
  ].join("\n");

  // Static icons (never data).
  var SV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  var IC = {
    gate: SV + '<path d="M4 21V10l8-6 8 6v11"/><path d="M9 21v-6h6v6"/></svg>',
    emoji: SV + '<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><path d="M9 9h.01M15 9h.01"/></svg>',
    read: SV + '<path d="M11 5L6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/></svg>',
    clip: SV + '<rect x="8" y="3" width="8" height="4" rx="1"/><path d="M16 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2"/></svg>',
    net: SV + '<path d="M2 8.5a15 15 0 0 1 20 0"/><path d="M5 12a10.5 10.5 0 0 1 14 0"/><path d="M8.5 15.5a5.5 5.5 0 0 1 7 0"/><circle cx="12" cy="19" r="1" fill="currentColor"/></svg>',
    netOff: SV + '<path d="M2 8.5a15 15 0 0 1 20 0" opacity=".35"/><path d="M5 12a10.5 10.5 0 0 1 14 0" opacity=".35"/><path d="M8.5 15.5a5.5 5.5 0 0 1 7 0" opacity=".35"/><path d="M3 3l18 18"/></svg>',
    power: SV + '<path d="M12 3v9"/><path d="M6.3 7.3a8 8 0 1 0 11.4 0"/></svg>',
    gear: SV + '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    lock: SV + '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
    sync: SV + '<path d="M21 12a9 9 0 0 1-15.4 6.4L3 16"/><path d="M3 21v-5h5"/><path d="M3 12A9 9 0 0 1 18.4 5.6L21 8"/><path d="M21 3v5h-5"/></svg>',
    moon: SV + '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
    bed: SV + '<path d="M3 18V6"/><path d="M3 14h18v4"/><path d="M21 14v-2a3 3 0 0 0-3-3h-7v5"/><circle cx="7" cy="11" r="1.6"/></svg>',
    night: SV + '<path d="M17 18a5 5 0 0 0-10 0"/><path d="M12 2v7"/><path d="M4.2 10.2l1.4 1.4"/><path d="M1 18h2"/><path d="M21 18h2"/><path d="M18.4 11.6l1.4-1.4"/><path d="M23 22H1"/><path d="M16 5l-4 4-4-4"/></svg>',
    bellOff: SV + '<path d="M13.7 21a2 2 0 0 1-3.4 0"/><path d="M18.6 13A17.9 17.9 0 0 1 18 8"/><path d="M6.3 6.3A6 6 0 0 0 6 8c0 7-3 9-3 9h14"/><path d="M18 8a6 6 0 0 0-9.3-5"/><path d="M3 3l18 18"/></svg>',
    text: SV + '<path d="M4 7V5h11v2"/><path d="M9.5 5v14"/><path d="M7 19h5"/><path d="M14 13v-1.5h7V13"/><path d="M17.5 11.5V19"/><path d="M16 19h3"/></svg>',
    contrast: SV + '<circle cx="12" cy="12" r="9"/><path d="M12 3v18" /><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></svg>',
    filter: SV + '<circle cx="9" cy="9" r="5.5"/><circle cx="15" cy="9" r="5.5"/><circle cx="12" cy="14.5" r="5.5"/></svg>',
    mag: SV + '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/><path d="M10.5 7.5v6M7.5 10.5h6"/></svg>',
    keys: SV + '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/></svg>',
    more: SV + '<path d="M9 6l6 6-6 6"/></svg>',
    restart: SV + '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
    signout: SV + '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
    music: SV + '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
    timer: SV + '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5"/><path d="M9 2h6"/></svg>',
    cup: SV + '<path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 11h1.5a2.5 2.5 0 0 1 0 5H17"/><path d="M8 3v3M12 3v3"/></svg>',
    leaf: SV + '<path d="M5 19c0-9 6-14 15-14 0 9-5 15-14 15"/><path d="M5 19l8-8"/></svg>',
    shot: SV + '<path d="M3 8V5a2 2 0 0 1 2-2h3"/><path d="M16 3h3a2 2 0 0 1 2 2v3"/><path d="M21 16v3a2 2 0 0 1-2 2h-3"/><path d="M8 21H5a2 2 0 0 1-2-2v-3"/><circle cx="12" cy="12" r="3.5"/></svg>',
    rec: SV + '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4" fill="currentColor"/></svg>',
    drop: SV + '<path d="M17 3l4 4-3 3-4-4z"/><path d="M14 6l-9 9-1 5 5-1 9-9"/><path d="M8 16h4"/></svg>',
    region: SV + '<path d="M4 4h4M4 4v4M20 4h-4M20 4v4M4 20h4M4 20v-4M20 20h-4M20 20v-4"/><rect x="8" y="8" width="8" height="8" rx="1" stroke-dasharray="2 2"/></svg>',
    search: SV + '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>'
  };
  function batteryIcon(b) {
    var w = Math.max(1, Math.round(batteryPct(b) / 100 * 12));
    return SV + '<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2"/>' +
      '<rect x="4.5" y="9.5" width="' + w + '" height="5" rx="1" fill="currentColor" stroke="none"/>' +
      (b.charging ? '<path d="M11 8l-2 4h4l-2 4" stroke-width="1.6"/>' : '') + '</svg>';
  }

  function el(tag, cls, html) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (html) n.innerHTML = html;   // static icons only
    return n;
  }
  function button(cls, icon, label, fn) {
    var b = el("button", cls, icon || "");
    b.type = "button";
    if (label) { b.setAttribute("aria-label", label); b.title = label; }
    b.addEventListener("click", function (e) { e.stopPropagation(); fn(e); });
    return b;
  }

  // ---------- 3. Status button ----------
  function bat() {
    return batteryAttr(doc.documentElement.getAttribute("data-oros-sys-battery")) || battery;
  }

  // { win } when the gate is on and Claude may change at least one app.
  function gate() {
    return call(function () {
      var G = root.orosGate;
      if (!G || typeof G.state !== "function" || typeof G.apps !== "function") return null;
      var st = G.state();
      if (!st.on || !G.apps().some(function (a) { return a.write; })) return null;
      return { hold: st.hold || 0 };
    }) || null;
  }
  function dnd() { return call(function () { return root.orosNotifs && root.orosNotifs.dnd ? root.orosNotifs.dnd() : null; }); }
  function focus() { var F = root.orosFocus; return (F && typeof F.active === "function" && root.orosNotifs && root.orosNotifs.silent) ? F : null; }

  var focusHooked = false;
  function paintBtn() {
    if (!btn) return;
    // A focus mode started or stopped (here or on another device);
    // focus.js loads after this file, so hook it on the first paint.
    if (!focusHooked && focus()) {
      focusHooked = true;
      call(function () { root.orosFocus.onChange(function () { paintBtn(); if (panel) paint(); }); });
    }
    var online = navigator.onLine !== false;
    var d = dnd();
    var html = (online ? IC.net : IC.netOff);
    // Focus F3: the running mode's own icon (Do Not Disturb: the crossed bell)
    if (d && d.on) html += focusIcon() || IC.bellOff;
    var aw = awake(), sv = saver();
    if (aw.on) html += IC.cup;
    if (sv.on) html += IC.leaf;
    var pa = paRun();
    if (pa) html += IC.timer + '<span>' + fmtTime(new Date(pa.at)) + "</span>";
    var b = bat();
    if (batteryShown(b)) html += batteryIcon(b) + '<span>' + batteryPct(b) + "%</span>";
    html += IC.power;
    if (btn.__qsHtml !== html) { btn.innerHTML = html; btn.__qsHtml = html; }
    var label = t("qs.title") + " · " + t(online ? "qs.net.on" : "qs.net.off") +
      (d && d.on ? " · " + ((focus() && call(function () { var a = focus().active(); return a && a.name; })) || t("qs.dnd")) : "") +
      (aw.on ? " · " + t("qs.awake") : "") + (sv.on ? " · " + t("qs.saver") : "") +
      (pa ? " · " + paAtText(pa) : "") +
      (batteryShown(b) ? " · " + t("qs.battery").replace("{p}", batteryPct(b)) : "");
    btn.setAttribute("aria-label", label);
    btn.title = label;
  }

  function mountBtn() {
    var bar = doc.querySelector("#oros-bar .bar-right");
    if (!bar || btn) return;
    btn = doc.createElement("button");
    btn.id = "qs-btn";
    btn.type = "button";
    btn.setAttribute("aria-haspopup", "dialog");
    btn.setAttribute("aria-expanded", "false");
    btn.addEventListener("click", function (e) { e.stopPropagation(); toggle(); });
    bar.appendChild(btn);
    paintBtn();
  }

  function watchBattery() {
    if (!navigator.getBattery) return;
    navigator.getBattery().then(function (b) {
      var up = function () { battery = { level: b.level, charging: b.charging }; applyPower(); paintBtn(); if (panel) paint(); };
      ["levelchange", "chargingchange"].forEach(function (ev) { b.addEventListener(ev, up); });
      up();
    }).catch(function () {});
  }

  // ---------- 3b. Power: Keep awake + Energy saver ----------
  var AWAKE_KEY = "oros-awake", SAVER_KEY = "oros-saver", JOBS_KEY = "oros-awake-jobs", AC_KEY = "oros-awake-ac";
  // P5 long jobs: at most JOB_MAX each, JOB_LINGER after release.
  var JOB_MAX = 12 * 3600 * 1000, JOB_LINGER = 15000, jobList = [];
  var wakeSentinel = null, wakeAsking = false, powerKey = "";
  function lsGet(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }
  function lsSet(k, v) { try { if (v) localStorage.setItem(k, String(v)); else localStorage.removeItem(k); } catch (e) {} }
  function awake() { return awakeState(lsGet(AWAKE_KEY), Date.now()); }
  function saver() { return saverState(lsGet(SAVER_KEY), bat()); }
  // Keep awake is offered where the browser can hold the screen on, or
  // where the orOS USB extension does it.
  function awakeOk() {
    return !!(navigator.wakeLock && typeof navigator.wakeLock.request === "function") ||
      doc.documentElement.getAttribute("data-oros-qs-sys") === "1";
  }
  function jobsOn() { return lsGet(JOBS_KEY) !== "off"; }
  function acOnly() { return lsGet(AC_KEY) === "1"; }
  function held() { return awakeHeld(awake(), acOnly(), bat()); }
  function setAc(on) { lsSet(AC_KEY, on ? "1" : ""); applyPower(); paintBtn(); if (panel) paint(); }
  function jobOn(now) { jobList = jobsLive(jobList, now || Date.now()); return jobsOn() && jobList.length > 0; }
  // An app's long job: holds until the returned function is called.
  function job(name, win) {
    var j = { name: String(name || "").slice(0, 40), win: win || null, until: Date.now() + JOB_MAX }, done = false;
    jobList.push(j);
    applyPower();
    return function () {
      if (done) return;
      done = true;
      j.until = Math.min(j.until, Date.now() + JOB_LINGER);
      setTimeout(applyPower, JOB_LINGER + 50);
    };
  }
  function setJobs(on) { lsSet(JOBS_KEY, on ? "" : "off"); applyPower(); paintBtn(); if (panel) paint(); }
  function setAwake(v) { lsSet(AWAKE_KEY, v || ""); applyPower(); paintBtn(); if (panel) paint(); }
  function toggleSaver() { lsSet(SAVER_KEY, saverToggle(lsGet(SAVER_KEY), bat())); applyPower(); paintBtn(); if (panel) paint(); }

  // The screen lock: Keep awake, or a long job where no extension holds
  // the computer (only the screen lock keeps a browser's computer up).
  function wantScreen() {
    return held() || (jobOn() && doc.documentElement.getAttribute("data-oros-qs-sys") !== "1");
  }
  function holdScreen(on) {
    var W = navigator.wakeLock;
    if (!on || doc.hidden) {
      if (wakeSentinel) { var s0 = wakeSentinel; wakeSentinel = null; call(function () { s0.release().catch(function () {}); }); }
      return;
    }
    if (wakeSentinel || wakeAsking || !W || typeof W.request !== "function") return;
    wakeAsking = true;
    try {
      W.request("screen").then(function (s) {
        wakeAsking = false;
        if (!wantScreen() || doc.hidden) { s.release().catch(function () {}); return; }
        wakeSentinel = s;
        s.addEventListener("release", function () { if (wakeSentinel === s) wakeSentinel = null; });
      }, function () { wakeAsking = false; });
    } catch (e) { wakeAsking = false; }
  }

  // Applies both to <html> and the wake lock; tells the desktop when
  // something changed. Cheap: runs with the 2 s repaint.
  function applyPower() {
    var raw = lsGet(SAVER_KEY), next = saverStored(raw, bat());
    if (next !== raw) lsSet(SAVER_KEY, next);
    var a = awake(), sv = saver(), de = doc.documentElement;
    if (!a.on && lsGet(AWAKE_KEY)) lsSet(AWAKE_KEY, "");
    de.setAttribute("data-oros-saver", sv.on ? "1" : "0");
    var hd = held();
    if (hd) de.setAttribute("data-oros-awake", "1"); else de.removeAttribute("data-oros-awake");
    var jb = !hd && jobOn();
    if (jb) de.setAttribute("data-oros-awake-job", "1"); else de.removeAttribute("data-oros-awake-job");
    holdScreen(wantScreen());
    var key = (sv.on ? "s" : "") + (hd ? "a" : "") + (jb ? "j" : "");
    if (key !== powerKey) {
      powerKey = key;
      try { doc.dispatchEvent(new CustomEvent("oros-power", { detail: { saver: sv.on, awake: hd, job: jb } })); } catch (e) {}
    }
  }

  // ---------- 4. Panel ----------
  function isOpen() { return !!panel; }
  function toggle() { if (panel) close(); else open(); }

  function onKey(e) {
    if (e.key === "Escape" && panel) { e.preventDefault(); close(true); }
  }
  function onDown(e) {
    if (!panel) return;
    if (panel.contains(e.target) || (btn && btn.contains(e.target))) return;
    // The USB extension's own panel opens from inside ours.
    var sys = doc.getElementById("oros-system-panel");
    if (sys && sys.contains(e.target)) return;
    close();
  }
  function onBlur() { setTimeout(function () { if (panel && !doc.hasFocus()) close(); }, 0); }

  function open() {
    if (panel || !host) return;
    lastFocus = doc.activeElement;
    sub = "";
    panel = el("div");
    panel.id = "qs-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", t("qs.title"));
    doc.body.appendChild(panel);
    if (btn) btn.setAttribute("aria-expanded", "true");
    doc.addEventListener("keydown", onKey, true);
    doc.addEventListener("mousedown", onDown, true);
    doc.addEventListener("touchstart", onDown, true);
    root.addEventListener("blur", onBlur);
    build();
    // A mouse and keyboard start in the search field; touch keeps its
    // keyboard closed.
    var fine = call(function () { return root.matchMedia("(pointer: fine)").matches; });
    var first = (fine && parts && parts.search) || panel.querySelector(".qs-pill-main, .qs-round");
    if (first) first.focus();
    fire("open");
  }

  function close(keepFocus) {
    if (!panel) return;
    panel.remove();
    panel = null;
    sub = "";
    if (btn) btn.setAttribute("aria-expanded", "false");
    doc.removeEventListener("keydown", onKey, true);
    doc.removeEventListener("mousedown", onDown, true);
    doc.removeEventListener("touchstart", onDown, true);
    root.removeEventListener("blur", onBlur);
    if (keepFocus && btn) btn.focus();
    else if (lastFocus && lastFocus.focus && doc.contains(lastFocus)) { try { lastFocus.focus(); } catch (e) {} }
    fire("close");
  }

  function fire(what) {
    try { doc.dispatchEvent(new CustomEvent("oros-qs", { detail: what })); } catch (e) {}
  }

  // An action that opens something else closes the panel first.
  function then(fn) { return function () { close(); fn(); }; }

  // Built once per opening; paint() refreshes the states, so a slider
  // the USB extension put in #qs-sys is never rebuilt under a finger.
  var parts = null;

  function build() {
    parts = {};
    var top = el("div", "qs-top");
    parts.batt = el("span", "qs-batt");
    parts.batt.setAttribute("role", "status");
    top.appendChild(parts.batt);
    top.appendChild(el("span", "qs-grow"));
    parts.lang = button("qs-round", "", "", function () { host.langToggle(); });
    top.appendChild(parts.lang);
    top.appendChild(button("qs-round", IC.gear, t("qs.settings"), then(function () { host.settings(""); })));
    parts.lock = button("qs-round", IC.lock, t("qs.lock"), then(function () { call(function () { root.orosLock.lock(); }); }));
    top.appendChild(parts.lock);
    parts.power = button("qs-round", IC.power, t("qs.power"), function () { setSub(sub === "power" ? "" : "power"); });
    parts.power.setAttribute("aria-expanded", "false");
    top.appendChild(parts.power);
    panel.appendChild(top);

    // QS-SHOT-1: a search field that hands the text to the menu search
    // (the Overview's way: no second search engine).
    parts.search = null;
    if (typeof host.search === "function") {
      var sbox = el("label", "qs-search", IC.search);
      var sin = el("input");
      sin.type = "search";
      sin.setAttribute("enterkeyhint", "search");
      sin.setAttribute("autocomplete", "off");
      sin.placeholder = t("qs.search");
      sin.setAttribute("aria-label", t("qs.search.label"));
      sin.addEventListener("input", function () {
        var v = sin.value;
        if (!v) return;
        close();
        host.search(v);
      });
      sbox.appendChild(sin);
      panel.appendChild(sbox);
      parts.search = sin;
    }

    parts.powerMenu = el("div", "qs-menu");
    parts.powerMenu.setAttribute("role", "group");
    parts.powerMenu.setAttribute("aria-label", t("qs.power"));
    parts.powerMenu.appendChild(menuItem(IC.restart, t("qs.restart"), function () { close(); host.restart(); }));
    // Several users on this computer or stick: back to the sign-in window.
    if (host.users && host.users.on()) {
      parts.powerMenu.appendChild(menuItem(IC.signout, t("qs.signout"), function () { close(); host.users.signOut(); }));
    }
    var sysPower = el("div");
    sysPower.id = "qs-power-sys";
    parts.powerMenu.appendChild(sysPower);
    // PWR-AT: Later… (shut down, restart, sleep after a while), only where
    // the System extension says the computer can keep a timer.
    parts.later = el("div", "qs-later");
    parts.later.hidden = true;
    parts.powerMenu.appendChild(parts.later);
    paLaterKey = "";
    panel.appendChild(parts.powerMenu);

    var sys = el("div");
    sys.id = "qs-sys";
    panel.appendChild(sys);

    var grid = el("div", "qs-grid");
    // The USB extension's Wi-Fi, Bluetooth and System buttons join the
    // same grid, first (display: contents).
    var sysPills = el("div");
    sysPills.id = "qs-sys-pills";
    grid.appendChild(sysPills);
    parts.net = pill(IC.net, null, null);
    parts.net.box.classList.add("qs-static");
    parts.net.main.setAttribute("aria-disabled", "true");
    parts.sync = pill(IC.sync, function () {
      var s = host.sync.state();
      if (s === "off" || s === "locked") { close(); host.settings("sync"); return; }
      host.sync.now();
      setTimeout(paint, 50);
    }, then(function () { host.settings("sync"); }), t("qs.sync.settings"));
    parts.dark = pill(IC.moon, function () { host.theme.set(host.theme.get() === "dark" ? "light" : "dark"); paint(); });
    // Night Light (nightlight.js): tap = warm now / off until the next
    // evening; the arrow = Settings › Appearance › Night Light.
    parts.night = pill(IC.night, function () {
      call(function () { root.orosNight.toggleNow(); });
      paint();
    }, then(function () {
      call(function () { root.__orosOpenAt("settings", { section: "appearance", item: "night" }); });
    }), t("qs.night.more"));
    // Bedtime (screentime.js S3): tap = "Not tonight" / on again
    // tonight; the arrow = Settings › Screen time. Shown only when on.
    parts.bed = pill(IC.bed, function () {
      call(function () { var b = root.orosScreenTime.bed(); root.orosScreenTime.bedSkip(!b.skipped); });
      paint();
    }, then(function () {
      call(function () { root.__orosOpenAt("settings", { section: "screentime", item: "screentime-bed" }); });
    }), t("qs.bed.more"));
    // Focus (focus.js, FOCUS-1; Do Not Disturb is one of its modes):
    // tap = stop the running mode, or start the last one until turned
    // off; the arrow = the modes, how long, Settings.
    parts.dnd = pill(IC.bellOff, function () {
      var F = focus();
      if (!F) { var d = dnd(); setDnd(d && d.on ? false : "on"); return; }
      if (F.active()) F.stop(); else F.start(F.last(), { until: 0 });
      paintBtn();
      paint();
    }, function () { setSub(sub === "dnd" ? "" : "dnd"); }, t("qs.focus.more"));
    parts.big = pill(IC.text, function () {
      host.a11y.set("textSize", bigOn(host.a11y.get().size) ? 100 : 130); paint();
    });
    parts.contrast = pill(IC.contrast, function () {
      host.a11y.set("contrast", host.a11y.get().high ? "off" : "on"); paint();
    });
    // Colour filter (a11yfx.js, 1.2.0): tap = off / the last filter
    // chosen; the arrow = Settings › Accessibility.
    parts.filter = pill(IC.filter, function () {
      host.a11y.set("colourFilter", "toggle"); paint();
    }, then(function () {
      call(function () { root.__orosOpenAt("settings", { section: "accessibility", item: "colourfilter" }); });
    }), t("qs.filter.more"));
    // Magnifier (MAG-1, magnifier.js): tap = off / the last zoom; the
    // arrow = Settings › Accessibility.
    parts.mag = pill(IC.mag, function () {
      host.a11y.set("magnifier", "toggle"); paint();
    }, then(function () {
      call(function () { root.__orosOpenAt("settings", { section: "accessibility", item: "magnifier" }); });
    }), t("qs.mag.more"));
    parts.osk = pill(IC.keys, function () {
      var O = root.orosOsk;
      if (!O) return;
      if (O.isOpen()) O.hide(); else { close(); O.show(); }
      if (panel) paint();
    });
    // orOS Gate: Claude's changes (one rule, 5.78.00): one press pauses
    // them for 1 hour or resumes; the arrow gives 1 hour / 4 hours /
    // until resumed.
    parts.gate = pill(IC.gate, function () {
      var g = gate();
      if (!g) return;
      call(function () { root.orosGate.setPause(g.hold ? 0 : 60); });
      paint();
    }, function () { setSub(sub === "gate" ? "" : "gate"); }, t("qs.gate.more"));
    // Clipboard history (cliphist.js): shown only while it is on; one
    // press opens its panel.
    parts.clip = pill(IC.clip, then(function () { call(function () { root.orosClip.open(); }); }), null);
    // Read aloud (READ-1, shell.js orosRead): shown only while it is on;
    // one press reads the text selected in the app in front, or stops.
    parts.read = pill(IC.read, then(function () { call(function () { root.orosRead.toggle(); }); }), null);
    // Emoji picker (emoji.js): writes into the field you were in.
    parts.emoji = pill(IC.emoji, then(function () { call(function () { root.orosEmoji.open(); }); }), null);
    // Keep awake: tap = until turned off / off; the arrow = for how long.
    parts.awake = pill(IC.cup, function () { setAwake(awake().on ? "" : "on"); },
      function () { setSub(sub === "awake" ? "" : "awake"); }, t("qs.awake.more"));
    parts.saver = pill(IC.leaf, toggleSaver, null);
    // QS-SHOT-1: Screenshot (tap = the whole screen, › = Screen / Region),
    // through Screen Capture, saved in Files › Pictures as there.
    parts.shot = pill(IC.shot, then(function () { host.shot("screen"); }),
      function () { setSub(sub === "shot" ? "" : "shot"); }, t("qs.shot.more"));
    // QS-REC-1: Screen recording, next to Screenshot (tap = the browser
    // asks what to share and the recording starts; while it runs, tap =
    // stop; › = the recording options in Screen Capture). Saved in
    // Files › Videos by Screen Capture, as there.
    parts.rec = pill(IC.rec, function () {
      var R = host.rec;
      if (!R) return;
      if (call(function () { return R.state(); })) { call(function () { R.stop(); }); setTimeout(paint, 50); return; }
      close();
      R.start();
    }, then(function () { host.rec.settings(); }), t("qs.rec.more"));
    // QS-PICK-1: Pick a colour (tap = the eyedropper over the whole
    // screen, its HEX is copied; › = HEX / RGB / HSL and the last 8).
    // The panel closes first, in the same click, so the eyedropper
    // keeps the click's permission and the panel hides nothing.
    parts.pick = pill(IC.drop, function () { close(); pickColour(); },
      function () { setSub(sub === "pick" ? "" : "pick"); }, t("qs.pick.more"));
    [parts.net, parts.sync, parts.dark, parts.night, parts.bed, parts.dnd, parts.awake, parts.saver, parts.gate, parts.big, parts.contrast, parts.filter, parts.mag, parts.osk, parts.clip, parts.read, parts.emoji, parts.shot, parts.rec, parts.pick].forEach(function (p) { grid.appendChild(p.box); });
    panel.appendChild(grid);

    parts.shotMenu = el("div", "qs-menu");
    parts.shotMenu.setAttribute("role", "group");
    parts.shotMenu.appendChild(el("h3")).textContent = t("qs.shot");
    parts.shotMenu.appendChild(menuItem(IC.shot, t("qs.shot.screen"), then(function () { host.shot("screen"); })));
    parts.shotMenu.appendChild(menuItem(IC.region, t("qs.shot.region"), then(function () { host.shot("region"); })));
    panel.appendChild(parts.shotMenu);

    parts.pickMenu = el("div", "qs-menu");
    parts.pickMenu.setAttribute("role", "group");
    parts.pickMenu.appendChild(el("h3")).textContent = t("qs.pick");
    var pn = el("div", "qs-pick-now");
    parts.pickBig = el("div", "qs-pick-big");
    pn.appendChild(parts.pickBig);
    var pv = el("div", "qs-pick-vals");
    parts.pickVals = {};
    ["hex", "rgb", "hsl"].forEach(function (f) {
      var b = button("qs-pick-val", "", "", function () { copyColour(b.getAttribute("data-v")); });
      b.appendChild(el("code"));
      b.appendChild(el("small")).textContent = t("qs.pick.copy");
      parts.pickVals[f] = b;
      pv.appendChild(b);
    });
    pn.appendChild(pv);
    parts.pickNow = pn;
    parts.pickMenu.appendChild(pn);
    parts.pickShadeH = el("h3");
    parts.pickShadeH.textContent = t("qs.pick.shades");
    parts.pickMenu.appendChild(parts.pickShadeH);
    parts.pickShades = el("div", "qs-pick-swatches");
    parts.pickShades.setAttribute("role", "group");
    parts.pickShades.setAttribute("aria-label", t("qs.pick.shades"));
    parts.pickMenu.appendChild(parts.pickShades);
    parts.pickNone = el("p", "qs-pick-none");
    parts.pickNone.style.cssText = "margin: 0 8px 8px; font-size: 13px; opacity: .8;";
    parts.pickNone.textContent = t("qs.pick.none");
    parts.pickMenu.appendChild(parts.pickNone);
    parts.pickRecentH = el("h3");
    parts.pickRecentH.textContent = t("qs.pick.recent");
    parts.pickMenu.appendChild(parts.pickRecentH);
    parts.pickSw = el("div", "qs-pick-swatches");
    parts.pickSw.setAttribute("role", "group");
    parts.pickSw.setAttribute("aria-label", t("qs.pick.recent"));
    parts.pickMenu.appendChild(parts.pickSw);
    parts.pickMenu.appendChild(menuItem(IC.drop, t("qs.pick.again"), function () { close(); pickColour(); }));
    panel.appendChild(parts.pickMenu);

    parts.dndMenu = el("div", "qs-menu");
    parts.dndMenu.setAttribute("role", "group");
    parts.dndMenu.appendChild(el("h3")).textContent = focus() ? t("qs.focus") : t("qs.dnd");
    parts.focusModes = el("div", "qs-focus-modes");
    parts.focusModes.setAttribute("role", "group");
    parts.focusModes.setAttribute("aria-label", t("qs.focus.modes"));
    parts.dndMenu.appendChild(parts.focusModes);
    parts.focusHow = el("h3");
    parts.focusHow.textContent = t("qs.focus.how");
    parts.focusHow.hidden = !focus();
    parts.dndMenu.appendChild(parts.focusHow);
    // How long: the running mode, else the last one used.
    parts.dndItems = [["hour", "qs.dnd.hour"], ["morning", "qs.dnd.morning"], ["on", "qs.dnd.untiloff"]].map(function (c) {
      var it = menuItem("", t(c[1]), function () {
        var F = focus(), u = dndUntil(c[0], Date.now());
        if (F) { var a = F.active(); F.start(a ? a.id : F.last(), { until: u === "on" ? 0 : u }); paintBtn(); }
        else setDnd(u);
        setSub("");
      });
      parts.dndMenu.appendChild(it);
      return it;
    });
    // Focus F2: until the running or next window of the mode's schedule
    parts.focusEnd = menuItem("", t("qs.focus.end"), function () {
      var F = focus();
      if (F) {
        var a = F.active(), id = a ? a.id : F.last();
        var u = call(function () { return F.endOf(id); }) || 0;
        F.start(id, { until: u > Date.now() ? u : 0 });
        paintBtn();
      }
      setSub("");
    });
    parts.focusEnd.hidden = true;
    parts.dndMenu.insertBefore(parts.focusEnd, parts.dndItems[2]);
    parts.dndOff = menuItem("", t("qs.dnd.turnoff"), function () { setDnd(false); setSub(""); });
    parts.dndMenu.appendChild(parts.dndOff);
    parts.focusSet = menuItem("", t("qs.focus.settings"), then(function () {
      call(function () { root.__orosOpenAt("settings", { section: "notifications", item: "focusmodes" }); });
    }));
    parts.focusSet.hidden = !focus();
    parts.dndMenu.appendChild(parts.focusSet);
    panel.appendChild(parts.dndMenu);

    parts.awakeMenu = el("div", "qs-menu");
    parts.awakeMenu.setAttribute("role", "group");
    parts.awakeMenu.appendChild(el("h3")).textContent = t("qs.awake");
    [["hour", "qs.awake.hour"], ["2h", "qs.awake.2h"], ["on", "qs.awake.untiloff"]].forEach(function (c) {
      parts.awakeMenu.appendChild(menuItem("", t(c[1]), function () { setAwake(awakeUntil(c[0], Date.now())); setSub(""); }));
    });
    parts.awakeOff = menuItem("", t("qs.awake.turnoff"), function () { setAwake(""); setSub(""); });
    parts.awakeMenu.appendChild(parts.awakeOff);
    // P5: a switch, not a choice: the menu stays open.
    parts.awakeJobs = menuItem("", t("qs.awake.jobs"), function () { setJobs(!jobsOn()); });
    parts.awakeJobs.setAttribute("role", "switch");
    parts.awakeMenu.appendChild(parts.awakeJobs);
    parts.awakeAc = menuItem("", t("qs.awake.ac"), function () { setAc(!acOnly()); });
    parts.awakeAc.setAttribute("role", "switch");
    parts.awakeMenu.appendChild(parts.awakeAc);
    panel.appendChild(parts.awakeMenu);

    parts.gateMenu = el("div", "qs-menu");
    parts.gateMenu.setAttribute("role", "group");
    parts.gateMenu.appendChild(el("h3")).textContent = t("qs.gate");
    [[60, "qs.gate.60"], [240, "qs.gate.240"], [Infinity, "qs.gate.inf"]].forEach(function (c) {
      parts.gateMenu.appendChild(menuItem("", t(c[1]), function () { call(function () { root.orosGate.setPause(c[0]); }); setSub(""); }));
    });
    parts.gateOff = menuItem("", t("qs.gate.resume"), function () { call(function () { root.orosGate.setPause(0); }); setSub(""); });
    parts.gateMenu.appendChild(parts.gateOff);
    parts.gateMenu.appendChild(menuItem("", t("qs.gate.settings"), then(function () { host.settings("services"); })));
    panel.appendChild(parts.gateMenu);

    parts.media = el("div", "qs-media");
    parts.media.setAttribute("role", "group");
    parts.media.setAttribute("aria-label", t("qs.playing"));
    panel.appendChild(parts.media);
    paint();
  }

  function pill(icon, onMain, onMore, moreLabel) {
    var box = el("div", "qs-pill");
    var main = el("button", "qs-pill-main", icon);
    main.type = "button";
    var txt = el("span", "qs-pill-text");
    var b = el("b"), s = el("small");
    txt.appendChild(b); txt.appendChild(s);
    main.appendChild(txt);
    if (onMain) main.addEventListener("click", function (e) { e.stopPropagation(); onMain(); });
    box.appendChild(main);
    var more = null;
    if (onMore) {
      more = button("qs-pill-more", IC.more, moreLabel, onMore);
      box.appendChild(more);
    }
    return { box: box, main: main, title: b, sub: s, more: more };
  }
  function setPill(p, title, subText, on, toggleable) {
    if (p.title.textContent !== title) p.title.textContent = title;
    if (p.sub.textContent !== (subText || "")) p.sub.textContent = subText || "";
    p.sub.hidden = !subText;
    p.box.classList.toggle("on", !!on);
    if (toggleable) p.main.setAttribute("aria-pressed", on ? "true" : "false");
  }
  function menuItem(icon, label, fn) {
    var b = button("qs-menu-item", icon, "", fn);
    b.appendChild(doc.createTextNode(label));
    return b;
  }
  function setSub(name) { sub = name; paint(); }

  // ---------- QS-PICK-1: Pick a colour ----------
  var PICK_KEY = "oros-qs-colours";
  function pickOk() { return typeof root.EyeDropper === "function"; }
  function pickRecent() {
    return pickList(call(function () { return root.localStorage.getItem(PICK_KEY); }), null);
  }
  function pickKeep(hex) {
    var a = pickList(call(function () { return root.localStorage.getItem(PICK_KEY); }), hex);
    call(function () { root.localStorage.setItem(PICK_KEY, JSON.stringify(a)); });
    return a;
  }
  function toast(kind, msg) { if (typeof host.toast === "function") call(function () { host.toast(kind, msg); }); }
  function copyColour(v) {
    if (!v) return;
    var done = function () { toast("ok", t("qs.pick.copied").replace("{c}", v)); };
    var c = navigator.clipboard;
    if (c && typeof c.writeText === "function") c.writeText(v).then(done, function () { toast("err", t("qs.pick.nocopy")); });
    else toast("err", t("qs.pick.nocopy"));
  }
  // The browser's eyedropper: Esc or a click elsewhere gives nothing.
  function pickColour() {
    if (!pickOk()) return;
    var p;
    try { p = new root.EyeDropper().open(); } catch (e) { return; }
    p.then(function (r) {
      var h = pickHex(r && r.sRGBHex);
      if (!h) return;
      pickKeep(h);
      copyColour(pickFormats(h).hex);
    }, function () {});
  }
  function paintPick() {
    var ok = pickOk();
    parts.pick.box.hidden = !ok;
    parts.pickMenu.hidden = sub !== "pick" || !ok;
    if (parts.pick.more) parts.pick.more.setAttribute("aria-expanded", sub === "pick" ? "true" : "false");
    if (!ok) return;
    var list = pickRecent(), cur = list[0] || "", f = pickFormats(cur);
    setPill(parts.pick, t("qs.pick"), f ? f.hex : "", false, false);
    if (sub !== "pick") return;
    parts.pickNow.hidden = !f;
    parts.pickNone.hidden = !!f;
    if (f) {
      parts.pickBig.style.backgroundColor = f.hex;
      ["hex", "rgb", "hsl"].forEach(function (k) {
        var b = parts.pickVals[k];
        b.setAttribute("data-v", f[k]);
        b.setAttribute("aria-label", t("qs.pick.copy") + " " + f[k]);
        b.firstChild.textContent = f[k];
      });
    }
    parts.pickShadeH.hidden = parts.pickShades.hidden = !f;
    var sh = f ? pickShades(f.hex) : [];
    if (parts.pickShades.getAttribute("data-k") !== cur) {
      parts.pickShades.setAttribute("data-k", cur);
      parts.pickShades.textContent = "";
      sh.forEach(function (c) {
        var hx = c.toUpperCase();
        var b = button("qs-pick-sw", "", t("qs.pick.copy") + " " + hx, function () { copyColour(hx); });
        b.style.backgroundColor = c;
        parts.pickShades.appendChild(b);
      });
    }
    var key = list.join(",");
    parts.pickRecentH.hidden = parts.pickSw.hidden = list.length < 2;
    if (parts.pickSw.getAttribute("data-k") === key) return;
    parts.pickSw.setAttribute("data-k", key);
    parts.pickSw.textContent = "";
    list.forEach(function (c, i) {
      var b = button("qs-pick-sw", "", pickFormats(c).hex, function () {
        pickKeep(c);   // moves it to the front: it becomes the colour shown
        paint();
      });
      b.style.backgroundColor = c;
      b.setAttribute("aria-pressed", i === 0 ? "true" : "false");
      parts.pickSw.appendChild(b);
    });
  }

  function setDnd(v) {
    call(function () { root.orosNotifs.setDnd(v); });
    paintBtn();
    if (panel) paint();
  }

  // Π15: [{ id, label, on, toggle() }], only those the panel shows now.
  function switches() {
    if (!host) return [];
    var out = [], now = Date.now();
    function add(id, label, on, fn) {
      out.push({ id: id, label: label, on: !!on, toggle: function () { call(fn); paintBtn(); if (panel) paint(); } });
    }
    var th = call(function () { return host.theme.get(); });
    if (th) add("dark", t("qs.dark"), th === "dark", function () { host.theme.set(th === "dark" ? "light" : "dark"); });
    var nl = call(function () { return root.orosNight ? root.orosNight.snapshot() : null; });
    if (nl) add("night", t("qs.night"), nl.active, function () { root.orosNight.toggleNow(); });
    var d = dnd(), F = focus();
    if (d) {
      var fa = F ? call(function () { return F.active(now); }) : null;
      add("dnd", fa ? fa.name : (F ? t("qs.focus") : t("qs.dnd")), d.on, function () {
        if (!F) { setDnd(d.on ? false : "on"); return; }
        if (F.active()) F.stop(); else F.start(F.last(), { until: 0 });
      });
    }
    if (awakeOk()) { var aw = awake(); add("awake", t("qs.awake"), aw.on, function () { setAwake(aw.on ? "" : "on"); }); }
    add("saver", t("qs.saver"), saver().on, toggleSaver);
    var g = gate();
    if (g) add("gate", t("qs.gate"), !g.hold, function () { root.orosGate.setPause(g.hold ? 0 : 60); });
    var a = call(function () { return host.a11y.get(); });
    if (a) {
      add("big", t("qs.big"), bigOn(a.size), function () { host.a11y.set("textSize", bigOn(a.size) ? 100 : 130); });
      add("contrast", t("qs.contrast"), a.high, function () { host.a11y.set("contrast", a.high ? "off" : "on"); });
      if (a.fx) add("filter", t("qs.filter"), a.filter !== "off", function () { host.a11y.set("colourFilter", "toggle"); });
      if (typeof a.motion === "boolean") add("motion", t("qs.motion"), a.motion, function () { host.a11y.set("reduceMotion", !a.motion); });
    }
    return out;
  }

  function paint() {
    if (!panel || !parts) return;
    var now = Date.now();
    var on = onAccent(getComputedStyle(panel).getPropertyValue("--accent"));
    if (on) panel.style.setProperty("--qs-on", on);
    // Top row
    var b = bat();
    parts.batt.hidden = !batteryShown(b);
    if (batteryShown(b)) {
      parts.batt.innerHTML = batteryIcon(b);
      parts.batt.appendChild(doc.createTextNode(batteryPct(b) + "%" + (b.charging ? " · " + t("qs.charging") : "")));
    }
    var lang = host.langNext();
    parts.lang.textContent = lang.short;
    parts.lang.setAttribute("aria-label", lang.label);
    parts.lang.title = lang.label;
    parts.lock.hidden = !call(function () { return root.orosLock && root.orosLock.isOn(); });
    parts.power.setAttribute("aria-expanded", sub === "power" ? "true" : "false");
    parts.powerMenu.hidden = sub !== "power";
    paintLater();

    // Buttons
    var online = navigator.onLine !== false;
    parts.net.box.hidden = doc.documentElement.getAttribute("data-oros-qs-sys") === "1";
    parts.net.main.innerHTML = online ? IC.net : IC.netOff;
    parts.net.main.appendChild(parts.net.title.parentNode);
    setPill(parts.net, t("qs.net"), t(online ? "qs.net.on" : "qs.net.off"), online, false);

    var s = host.sync.state();
    setPill(parts.sync, t("qs.sync"), t(syncKey(s)), s !== "off" && s !== "locked", false);
    parts.sync.main.setAttribute("aria-label", t("qs.sync") + ": " + t(syncKey(s)) +
      (s === "off" || s === "locked" ? "" : " · " + t("qs.sync.now")));

    setPill(parts.dark, t("qs.dark"), "", host.theme.get() === "dark", true);

    var nl = call(function () { return root.orosNight ? root.orosNight.snapshot() : null; });
    parts.night.box.hidden = !nl;
    if (nl) setPill(parts.night, t("qs.night"), nightSub(nl, fmtTime, t), nl.active, true);

    var bd = call(function () { return root.orosScreenTime && root.orosScreenTime.bed ? root.orosScreenTime.bed() : null; });
    parts.bed.box.hidden = !(bd && bd.on);
    if (bd && bd.on) setPill(parts.bed, t("qs.bed"), bedSub(bd, fmtTime, t), bd.active && !bd.skipped, true);

    var d = dnd();
    parts.dnd.box.hidden = !d;
    var F = focus(), fa = F ? call(function () { return F.active(now); }) : null;
    if (d) setPill(parts.dnd, fa ? fa.name : (F ? t("qs.focus") : t("qs.dnd")), dndSub(d, now, fmtTime, t), d.on, true);
    if (F) paintFocus(F, fa);
    parts.dndMenu.hidden = sub !== "dnd" || !d;
    if (parts.dnd.more) parts.dnd.more.setAttribute("aria-expanded", sub === "dnd" ? "true" : "false");
    parts.dndOff.hidden = !(d && d.on);
    var aw = awake(), ok = awakeOk();
    parts.awake.box.hidden = !ok;
    var paused = aw.on && !held();
    if (ok) setPill(parts.awake, t("qs.awake"), paused ? t("qs.awake.paused") : awakeSub(aw, now, fmtTime, t, jobOn(now)), aw.on, true);
    parts.awakeMenu.hidden = sub !== "awake" || !ok;
    if (parts.awake.more) parts.awake.more.setAttribute("aria-expanded", sub === "awake" ? "true" : "false");
    parts.awakeOff.hidden = !aw.on;
    parts.awakeJobs.setAttribute("aria-checked", jobsOn() ? "true" : "false");
    parts.awakeAc.hidden = !bat();   // only where a battery is known
    parts.awakeAc.setAttribute("aria-checked", acOnly() ? "true" : "false");
    var canShot = typeof host.shot === "function";
    parts.shot.box.hidden = !canShot;
    if (canShot) setPill(parts.shot, t("qs.shot"), "", false, false);
    parts.shotMenu.hidden = sub !== "shot" || !canShot;
    if (parts.shot.more) parts.shot.more.setAttribute("aria-expanded", sub === "shot" ? "true" : "false");
    var R = host.rec, canRec = !!(R && call(function () { return R.can(); }));
    var rs = canRec ? call(function () { return R.state(); }) : null;
    parts.rec.box.hidden = !canRec;
    if (canRec) setPill(parts.rec, t(rs ? "qs.rec.stop" : "qs.rec"), recSub(rs, t), !!rs, true);
    clearTimeout(recTick);
    recTick = rs ? setTimeout(paint, 1000) : 0;   // the time runs while the panel is open
    paintPick();
    var sv = saver();
    setPill(parts.saver, t("qs.saver"), sv.auto ? t("qs.saver.auto") : "", sv.on, true);

    var g = gate();
    parts.gate.box.hidden = !g;
    if (g) setPill(parts.gate, t("qs.gate"), !g.hold ? t("qs.gate.on") : g.hold >= 8e15 ? t("qs.gate.paused") : t("qs.gate.until").replace("{t}", fmtTime(new Date(g.hold))), !g.hold, true);
    parts.gateMenu.hidden = sub !== "gate" || !g;
    if (parts.gate.more) parts.gate.more.setAttribute("aria-expanded", sub === "gate" ? "true" : "false");
    parts.gateOff.hidden = !(g && g.hold);

    var a = host.a11y.get();
    setPill(parts.big, t("qs.big"), "", bigOn(a.size), true);
    setPill(parts.contrast, t("qs.contrast"), "", a.high, true);
    parts.filter.box.hidden = !a.fx;
    if (a.fx) setPill(parts.filter, t("qs.filter"), t("qs.filter." + (a.filter !== "off" ? a.filter : a.last)), a.filter !== "off", true);
    parts.mag.box.hidden = !a.mags;
    if (a.mags) setPill(parts.mag, t("qs.mag"), String(a.mag || a.magLast).replace(".", t("qs.mag.dec")) + "\u00d7", !!a.mag, true);

    var O = root.orosOsk;
    var oskOk = !!(O && call(function () { return O.snapshot && O.snapshot(); }));
    parts.osk.box.hidden = !oskOk;
    if (oskOk) setPill(parts.osk, t("qs.osk"), "", O.isOpen(), true);

    var C = root.orosClip;
    var clipOn = !!(C && call(function () { return C.isOn(); }));
    parts.clip.box.hidden = !clipOn;
    if (clipOn) {
      var cn = call(function () { return C.snapshot().n; }) || 0;
      setPill(parts.clip, t("qs.clip"), t("qs.clip.n").replace("{n}", String(cn)), false, false);
    }

    var R = root.orosRead;
    var readOn = !!(R && call(function () { return R.isOn(); }));
    parts.read.box.hidden = !readOn;
    if (readOn) {
      var busy = !!call(function () { return R.active(); });
      setPill(parts.read, t("qs.read"), t(busy ? "qs.read.stop" : "qs.read.sel"), busy, true);
    }

    parts.emoji.box.hidden = !root.orosEmoji;
    if (root.orosEmoji) setPill(parts.emoji, t("qs.emoji"), "", false, false);

    paintMedia();
  }

  // The mode rows of the focus menu (rebuilt only when they change).
  function focusIcon() {
    var F = focus();
    if (!F || !F.model || typeof F.model.svg !== "function") return "";
    var a = call(function () { return F.active(); });
    if (!a) return "";
    var m = (call(function () { return F.list(); }) || []).filter(function (x) { return x.id === a.id; })[0];
    return m && m.icon !== "bell" ? F.model.svg(m.icon) : "";
  }
  function paintFocus(F, fa) {
    var list = call(function () { return F.list(); }) || [];
    var endId = fa ? fa.id : call(function () { return F.last(); });
    var endMs = (typeof F.endOf === "function" && call(function () { return F.endOf(endId); })) || 0;
    parts.focusEnd.hidden = !(endMs > Date.now());
    var icon = fa ? (list.filter(function (m) { return m.id === fa.id; })[0] || {}).icon : "bell";
    var svg = F.model.svg(icon || "bell");
    if (parts.dnd.__icon !== svg) {
      parts.dnd.__icon = svg;
      var txt = parts.dnd.title.parentNode;
      parts.dnd.main.innerHTML = svg;
      parts.dnd.main.appendChild(txt);
    }
    var key = JSON.stringify([list.map(function (m) { return [m.id, m.name, m.icon]; }), fa && fa.id]);
    if (parts.focusModes.__key === key) return;
    parts.focusModes.__key = key;
    parts.focusModes.textContent = "";
    list.forEach(function (m) {
      var it = menuItem(F.model.svg(m.icon), m.name, function () {
        F.start(m.id, { until: 0 });
        paintBtn();
        setSub("");
      });
      it.setAttribute("aria-pressed", fa && fa.id === m.id ? "true" : "false");
      if (fa && fa.id === m.id) it.classList.add("on");
      parts.focusModes.appendChild(it);
    });
  }

  function paintMedia() {
    var list = call(function () { return host.media(); }) || [];
    var key = JSON.stringify(list.map(function (m) { return [m.id, m.title, m.playing]; }));
    parts.media.hidden = !list.length;
    if (parts.media.__key === key) return;
    parts.media.__key = key;
    parts.media.textContent = "";
    list.forEach(function (m) {
      var row = el("div", "qs-media-row", IC.music);
      var openB = el("button", "qs-media-open");
      openB.type = "button";
      var b = el("b"), s = el("small");
      b.textContent = m.name;
      s.textContent = m.title || "";
      openB.appendChild(b); openB.appendChild(s);
      openB.addEventListener("click", function (e) { e.stopPropagation(); close(); m.open(); });
      row.appendChild(openB);
      row.appendChild(button("qs-round", m.playing ? IC.pause : IC.play,
        t(m.playing ? "qs.pause" : "qs.play") + " · " + m.name,
        function () { m.toggle(); setTimeout(function () { if (panel) paint(); }, 250); }));
      parts.media.appendChild(row);
    });
  }

  // ---------- 5. Attach ----------
  function injectCss() {
    if (doc.getElementById("qs-css")) return;
    var st = doc.createElement("style");
    st.id = "qs-css";
    st.textContent = CSS;
    doc.head.appendChild(st);
  }

  // ---------- Shut down later (PWR-AT, Soffitta P1) ----------
  // The orOS System extension (orOS USB, orOS Portable) reports on <html>
  // which actions the computer can do later (data-oros-power-at-caps)
  // and the timer that runs (data-oros-power-at: "<end ms> <action>");
  // the timer itself is the computer's (it holds with orOS closed). Here:
  // Later… in the power menu, the end time on the status button, and a
  // notice a minute before with a big Cancel and +5 minutes. The pure
  // part is device/powerat-core.js (OrosPowerAt, shared with Soffitta),
  // loaded only once the extension says a timer is possible.
  var SELF_V = (function () {
    try { var m = /[?&]v=([^&#]+)/.exec((doc.currentScript && doc.currentScript.src) || ""); return m ? m[1] : ""; }
    catch (e) { return ""; }
  })();
  var paP = null, paForm = false, paBusy = false, paLaterKey = "", paWarnAt = 0, paWarnEl = null, paTimer = 0;
  function paCore() {
    if (root.OrosPowerAt) return root.OrosPowerAt;
    if (!paP) {
      paP = new Promise(function (ok, fail) {
        var sc = doc.createElement("script");
        sc.src = "device/powerat-core.js" + (SELF_V ? "?v=" + SELF_V : "");
        sc.onload = function () { if (root.OrosPowerAt) ok(root.OrosPowerAt); else fail(new Error("powerat")); };
        sc.onerror = function () { sc.remove(); fail(new Error("powerat")); };
        doc.head.appendChild(sc);
      });
      paP.then(function () { paintBtn(); if (panel) paint(); paTick(); }, function () { paP = null; });
    }
    return null;
  }
  function paCaps() {
    var a = doc.documentElement.getAttribute("data-oros-power-at-caps");
    if (!a) return [];
    var C = paCore();
    return C ? C.caps(a) : [];
  }
  function paRun() {
    var a = doc.documentElement.getAttribute("data-oros-power-at");
    if (!a) return null;
    var C = paCore();
    return C ? C.parse(a) : null;
  }
  function paName(action) { return t("qs.pa." + action); }
  function paAtText(p) { return t("qs.pa.at").replace("{action}", paName(p.action)).replace("{t}", fmtTime(new Date(p.at))); }
  function paSend(detail) {
    if (!detail || paBusy) return;
    paBusy = true;
    var done = function (e) {
      doc.removeEventListener("oros-power-at-done", done);
      clearTimeout(guard);
      paBusy = false;
      if (!e || e.detail !== "ok") call(function () { root.orosNotifs.transient({ ns: "qsettings", title: t("qs.pa.err") }); });
      paForm = false;
      paLaterKey = "";
      paintBtn();
      if (panel) paint();
      paTick();
    };
    var guard = setTimeout(function () { done(null); }, 15000);
    doc.addEventListener("oros-power-at-done", done);
    try { doc.dispatchEvent(new CustomEvent("oros-power-at", { detail: detail })); } catch (e) { done(null); }
  }
  function paRow(btns) {
    var r = el("div", "qs-later-row");
    btns.forEach(function (b) { r.appendChild(b); });
    return r;
  }
  function paBtn(label, main, fn) {
    var b = el("button", main ? "qs-main" : "");
    b.type = "button";
    b.textContent = label;
    b.addEventListener("click", function (e) { e.stopPropagation(); fn(); });
    return b;
  }
  function paField(label, input) {
    var f = el("label", "qs-later-field");
    var s = el("span");
    s.textContent = label;
    f.appendChild(s);
    f.appendChild(input);
    return f;
  }
  // The Later… part of the power menu, rebuilt only when what it shows
  // changes (paint() runs every 2 s and must not pull a select away).
  function paintLater() {
    if (!parts || !parts.later) return;
    var caps = paCaps(), run = paRun();
    var key = caps.join(",") + "|" + (run ? run.at + run.action : "") + "|" + paForm + "|" + paBusy;
    if (key === paLaterKey) return;
    paLaterKey = key;
    var box = parts.later;
    while (box.firstChild) box.removeChild(box.firstChild);
    box.hidden = !caps.length && !run;
    if (box.hidden) return;
    var C = root.OrosPowerAt;
    if (run) {
      var p = el("p", "qs-later-run");
      p.setAttribute("role", "status");
      p.textContent = paAtText(run);
      box.appendChild(p);
      box.appendChild(paRow([
        paBtn(t("qs.pa.more"), false, function () { paSend(C.request(run.action, C.extend(run.at, Date.now(), C.MORE))); }),
        paBtn(t("qs.pa.cancel"), true, function () { paSend("cancel"); })
      ]));
      return;
    }
    if (!paForm) {
      box.appendChild(menuItem(IC.timer, t("qs.later"), function () { paForm = true; paint(); }));
      return;
    }
    var what = el("select");
    what.id = "qs-pa-what";
    caps.forEach(function (a) { var o = el("option"); o.value = a; o.textContent = paName(a); what.appendChild(o); });
    var when = el("select");
    when.id = "qs-pa-when";
    C.IN.forEach(function (m) {
      var o = el("option");
      o.value = String(m);
      o.textContent = m < 60 ? t("qs.pa.inM").replace("{n}", m) : m === 60 ? t("qs.pa.in1h") : t("qs.pa.inH").replace("{n}", m / 60);
      when.appendChild(o);
    });
    var oAt = el("option");
    oAt.value = "at";
    oAt.textContent = t("qs.pa.atTime");
    when.appendChild(oAt);
    when.value = "30";
    var time = el("input");
    time.type = "time";
    time.id = "qs-pa-time";
    var d = new Date(Date.now() + 3600000);
    time.value = String(d.getHours()).padStart(2, "0") + ":00";
    var timeF = paField(t("qs.pa.time"), time);
    timeF.hidden = true;
    when.addEventListener("change", function () { timeF.hidden = when.value !== "at"; });
    box.appendChild(paField(t("qs.pa.what"), what));
    box.appendChild(paField(t("qs.pa.when"), when));
    box.appendChild(timeF);
    box.appendChild(paRow([
      paBtn(t("qs.pa.back"), false, function () { paForm = false; paint(); }),
      paBtn(t("qs.pa.start"), true, function () {
        var secs = C.secsFor(when.value === "at" ? time.value : when.value, Date.now());
        paSend(C.request(what.value, secs));
      })
    ]));
    try { what.focus(); } catch (e) {}
  }
  // The notice a minute before: a card with a big Cancel and +5 minutes,
  // counting down; it goes when the timer is cancelled or runs.
  function paHideWarn() {
    if (paWarnEl && paWarnEl.parentNode) paWarnEl.parentNode.removeChild(paWarnEl);
    paWarnEl = null;
  }
  function paTick() {
    if (paTimer) { clearTimeout(paTimer); paTimer = 0; }
    var C = root.OrosPowerAt, run = paRun();
    if (!C || !run) { paHideWarn(); paWarnAt = 0; return; }
    var now = Date.now(), lft = C.left(run.at, now);
    if (C.warn(run.at, now)) {
      if (!paWarnEl && paWarnAt !== run.at && doc.body) {
        paWarnAt = run.at;
        paWarnEl = el("section");
        paWarnEl.id = "qs-pa-warn";
        paWarnEl.setAttribute("role", "alertdialog");
        paWarnEl.setAttribute("aria-labelledby", "qs-pa-warn-t");
        var h = el("h2");
        h.id = "qs-pa-warn-t";
        var p = el("p");
        p.textContent = t("qs.pa.warnBody");
        var cancel = paBtn(t("qs.pa.cancel"), true, function () { paHideWarn(); paSend("cancel"); });
        paWarnEl.appendChild(h);
        paWarnEl.appendChild(p);
        paWarnEl.appendChild(paRow([
          paBtn(t("qs.pa.more"), false, function () { paHideWarn(); paWarnAt = 0; paSend(C.request(run.action, C.extend(run.at, Date.now(), C.MORE))); }),
          cancel
        ]));
        doc.body.appendChild(paWarnEl);
        try { cancel.focus(); } catch (e) {}
      }
      if (paWarnEl) {
        var hh = paWarnEl.querySelector("h2");
        if (hh) hh.textContent = t("qs.pa.warn").replace("{action}", paName(run.action)).replace("{s}", C.fmtLeft(lft));
      }
    } else if (lft <= 0) paHideWarn();
    // Every second in the last minute and a bit, else every 15 s.
    paTimer = setTimeout(paTick, lft > 0 && lft <= C.WARN + 15 ? 1000 : 15000);
  }
  function paWatch() {
    if (typeof MutationObserver !== "function") return;
    new MutationObserver(function () {
      paLaterKey = "";
      paintBtn();
      if (panel) paint();
      paTick();
    }).observe(doc.documentElement, { attributes: true, attributeFilter: ["data-oros-power-at", "data-oros-power-at-caps"] });
    paTick();
  }

  function attach(h) {
    if (host) return;
    host = h || {};
    injectCss();
    mountBtn();
    watchBattery();
    applyPower();
    // Back on screen: the browser dropped the wake lock when it hid.
    doc.addEventListener("visibilitychange", function () { applyPower(); });
    // Another orOS tab on this device changed a switch.
    root.addEventListener("storage", function (e) {
      if (e.key === AWAKE_KEY || e.key === SAVER_KEY || e.key === JOBS_KEY) { applyPower(); paintBtn(); if (panel) paint(); }
    });
    paWatch();
    root.addEventListener("online", function () { paintBtn(); if (panel) paint(); });
    root.addEventListener("offline", function () { paintBtn(); if (panel) paint(); });
    // Cheap repaint: DND running out, sync state, playing sounds.
    setInterval(function () {
      applyPower();
      paintBtn();
      if (panel) paint();
    }, 2000);
  }

  root.orosQS = {
    VER: VER,
    model: model,
    attach: attach,
    open: open,
    close: function () { close(); },
    toggle: toggle,
    isOpen: isOpen,
    // Power (1.3.0): what the desktop's moving parts and the USB read.
    power: function () { var a = awake(), s = saver(); return { awake: a.on, awakeUntil: a.until, saver: s.on, saverAuto: s.auto, job: !a.on && jobOn() }; },
    // P5: a long job keeps the computer awake until release() (see Power).
    job: job,
    // Π15 (1.9.0, command bar ">"): the switches of the panel that turn
    // something on or off, with their state now; toggle() does what the
    // switch's own tap does (the same setters, nothing stored here).
    switches: switches,
    // The shell calls this after a language change.
    refresh: function () {
      paintBtn();
      if (panel) { close(); open(); }
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
