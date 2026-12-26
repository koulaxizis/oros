// ============================================================
// orOS gamekit/gamepad.js — play every game with a controller (v1.0.0)
// Wave E (improvement study 2026-12-26, PAD-1). NOT an app: a plain
// script every game loads next to its own files:
//
//   <script src="../gamekit/gamepad.js"></script>
//
// Every orOS game already plays from the keyboard, so a controller
// (Gamepad API, "standard" mapping: Xbox, PlayStation, 8BitDo, most
// USB pads) is turned into the keys the game knows. Nothing else in a
// game changes and no game needs its own controller code:
//
//   D-pad / left stick   arrow keys (held: repeats, for Snake, Tetris)
//   A (cross)            Enter; a focused button is pressed
//   B (circle)           Escape; an open dialog closes
//   X (square)           Space (drop, fire, start)
//   Y (triangle)         Ctrl+Z (undo, where the game has it)
//   LB / RB              focus the previous / next control
//   Start                P (pause)
//   Back / Select        Escape
//
// While a dialog is open (games ignore keys then), the D-pad moves
// between the dialog's buttons and A presses the one in focus.
//
// Only the window that has the focus reacts (one game at a time, the
// one you are playing in), and only while it is visible. The loop
// runs only while a controller is connected. On by default; the Game
// Center can switch it off on this device (device-local key
// oros-games-pad, "0" = off; never synced, a pad belongs to a device).
//
// API (window.orosGamepad, or module.exports in Node):
//   KEY                      "oros-games-pad"
//   enabled() → bool         not switched off here
//   set(on)                  switch it on / off on this device
//   pressed(pad) → [names]   the logical buttons a Gamepad holds now
//   repeater() → fn(names, now) → [names to fire]  edge + auto-repeat
//   KEYS                     logical name → { key, code, ctrl }
//   connected() → [ids]      the controllers the browser sees
// ============================================================
(function (root) {
  "use strict";

  var KEY = "oros-games-pad";
  var DEAD = 0.5;                 // stick dead zone
  var DELAY = 280, EVERY = 90;    // held direction: first repeat, then every

  var KEYS = {
    up:     { key: "ArrowUp",    code: "ArrowUp" },
    down:   { key: "ArrowDown",  code: "ArrowDown" },
    left:   { key: "ArrowLeft",  code: "ArrowLeft" },
    right:  { key: "ArrowRight", code: "ArrowRight" },
    a:      { key: "Enter",      code: "Enter" },
    b:      { key: "Escape",     code: "Escape" },
    x:      { key: " ",          code: "Space" },
    y:      { key: "z",          code: "KeyZ", ctrl: true },
    start:  { key: "p",          code: "KeyP" },
    select: { key: "Escape",     code: "Escape" }
  };
  // standard mapping: button index → logical name
  var BTN = { 0: "a", 1: "b", 2: "x", 3: "y", 4: "lb", 5: "rb", 8: "select", 9: "start",
              12: "up", 13: "down", 14: "left", 15: "right" };
  var DIRS = { up: 1, down: 1, left: 1, right: 1 };

  function read() { try { return root.localStorage.getItem(KEY) !== "0"; } catch (e) { return true; } }
  function enabled() { return read(); }
  function set(on) {
    try {
      if (on) root.localStorage.removeItem(KEY); else root.localStorage.setItem(KEY, "0");
    } catch (e) {}
  }

  function isDown(b) { return !!(b && (b.pressed || (typeof b.value === "number" && b.value > 0.5))); }

  // The logical buttons a Gamepad object holds right now.
  function pressed(pad) {
    var out = [], seen = {};
    if (!pad) return out;
    function add(n) { if (!seen[n]) { seen[n] = 1; out.push(n); } }
    var bs = pad.buttons || [];
    for (var i = 0; i < bs.length; i++) if (BTN[i] && isDown(bs[i])) add(BTN[i]);
    var ax = pad.axes || [];
    var x = +ax[0] || 0, y = +ax[1] || 0;
    // the stronger axis wins, so a diagonal push is one clear direction
    if (Math.abs(x) >= DEAD || Math.abs(y) >= DEAD) {
      if (Math.abs(x) > Math.abs(y)) add(x < 0 ? "left" : "right");
      else add(y < 0 ? "up" : "down");
    }
    return out;
  }

  // Edge detection with auto-repeat for held directions. Each call gets
  // the names held now and the time; it returns the names to fire.
  function repeater() {
    var held = {};     // name → { since, next }
    return function (names, now) {
      var fire = [], cur = {};
      for (var i = 0; i < names.length; i++) {
        var n = names[i];
        cur[n] = 1;
        var h = held[n];
        if (!h) { held[n] = { next: now + DELAY }; fire.push(n); }
        else if (DIRS[n] && now >= h.next) { h.next = now + EVERY; fire.push(n); }
      }
      for (var k in held) if (!cur[k]) delete held[k];
      return fire;
    };
  }

  function connected() {
    var n = root.navigator, out = [];
    if (!(n && typeof n.getGamepads === "function")) return out;
    var list = [];
    try { list = n.getGamepads() || []; } catch (e) { return out; }
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].connected !== false) out.push(list[i].id || "");
    return out;
  }

  // ---------- browser side ----------
  var FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), ' +
                  'textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

  function doc() { return root.document; }
  function visible(el) {
    if (!el || el.hidden) return false;
    if (el.offsetParent !== null) return true;
    try { return root.getComputedStyle(el).position === "fixed"; } catch (e) { return false; }
  }
  function focusables(scope) {
    var all = (scope || doc()).querySelectorAll(FOCUSABLE), out = [];
    for (var i = 0; i < all.length; i++) if (visible(all[i])) out.push(all[i]);
    return out;
  }
  function moveFocus(step, scope) {
    var list = focusables(scope);
    if (!list.length) return;
    var i = list.indexOf(doc().activeElement);
    var j = i < 0 ? (step > 0 ? 0 : list.length - 1) : (i + step + list.length) % list.length;
    try { list[j].focus(); } catch (e) {}
  }
  function openDialog() { return doc().querySelector("dialog[open]"); }

  function send(name) {
    var d = doc(), k = KEYS[name];
    var target = d.activeElement && d.activeElement !== d.documentElement ? d.activeElement : d.body;
    var ev;
    try {
      ev = new root.KeyboardEvent("keydown", { key: k.key, code: k.code, ctrlKey: !!k.ctrl,
        bubbles: true, cancelable: true });
    } catch (e) { return false; }
    var go = target.dispatchEvent(ev);
    try {
      target.dispatchEvent(new root.KeyboardEvent("keyup", { key: k.key, code: k.code, ctrlKey: !!k.ctrl,
        bubbles: true, cancelable: true }));
    } catch (e) {}
    return go;           // false: the game took it (preventDefault)
  }

  function pressFocused() {
    var a = doc().activeElement;
    if (!a || a === doc().body) return;
    var tag = a.tagName;
    if (tag === "BUTTON" || tag === "A" || tag === "SUMMARY" ||
        (tag === "INPUT" && /^(checkbox|radio|button|submit)$/.test(a.type)) ||
        a.getAttribute("role") === "button") a.click();
  }

  function act(name) {
    var dlg = openDialog();
    if (name === "lb" || name === "rb") { moveFocus(name === "rb" ? 1 : -1, dlg); return; }
    if (dlg) {
      if (DIRS[name]) { moveFocus(name === "down" || name === "right" ? 1 : -1, dlg); return; }
      if (name === "a") { if (send("a")) pressFocused(); return; }
      if (name === "b" || name === "select") {
        if (send("b")) { try { dlg.close(); } catch (e) {} }
        return;
      }
    }
    var free = send(name);
    if (free && name === "a") pressFocused();
  }

  var running = false;
  var step = repeater();
  function loop() {
    if (!running) return;
    var d = doc();
    if (!connected().length) { running = false; return; }
    var mine = enabled() && d.visibilityState !== "hidden" && (!d.hasFocus || d.hasFocus());
    var names = [];
    if (mine) {
      var list = [];
      try { list = root.navigator.getGamepads() || []; } catch (e) {}
      for (var i = 0; i < list.length; i++) if (list[i]) names = names.concat(pressed(list[i]));
    }
    var fire = step(names, Date.now());
    for (var j = 0; j < fire.length; j++) act(fire[j]);
    root.requestAnimationFrame(loop);
  }
  function start() {
    if (running || !root.requestAnimationFrame) return;
    running = true;
    root.requestAnimationFrame(loop);
  }

  var api = { KEY: KEY, KEYS: KEYS, enabled: enabled, set: set, pressed: pressed,
              repeater: repeater, connected: connected };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }
  root.orosGamepad = api;
  if (root.addEventListener) {
    root.addEventListener("gamepadconnected", start);
    if (connected().length) start();
  }
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this));
