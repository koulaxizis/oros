// ============================================================
// orOS — magnifier.js (the screen magnifier, MAG-1, v1.0.0)
// ------------------------------------------------------------
// A shell component, like a11yfx.js: it runs IN the shell document,
// loaded by shell.js (section 5e, Accessibility) only once the
// magnifier is turned on. shell.js keeps the choice in its
// device-local "oros-a11y" (mag = zoom or 0, magFocus) and calls
// apply() whenever it changes; this file stores nothing.
//
// Full-screen magnification: one CSS transform (scale) on the shell's
// <body>, so every app frame, menu and dialog grows with it and stays
// usable (hit testing follows the transform, nothing is copied or
// redrawn). The transform origin is the point to look at, in screen
// coordinates: then the content under that point stays under it and
// moving the pointer to an edge of the screen brings the edge of
// orOS into view (proportional tracking, as the GNOME and Windows
// magnifiers do). What is followed:
//   • the pointer (mouse, pen or finger), in the shell and in every
//     same-origin app frame (frame(iframe) is called on each load);
//   • with magFocus, the keyboard focus (focusin) and the text cursor
//     in fields (selectionchange), the centre of the focused element's
//     box, or the caret's line.
// Cross-origin frames (a map, an embed) are magnified too, but the
// pointer over them is followed only at their edges.
// Not magnified: other programs on orOS USB (Steam, darktable…).
//
// Pure parts (steps, origin, frame → screen) are unit-tested in node
// (tests/magnifier.test.js).
// ============================================================
(function (root) {
  "use strict";

  var VER = "1.0.0";
  var STEPS = [1.5, 2, 3, 4, 6, 8];

  // ---------- 1. Model (pure) ----------
  function canonZoom(z) { return STEPS.indexOf(z) !== -1 ? z : 0; }
  // The next step up: off → the last zoom (or 2), else one step bigger.
  function stepUp(z, last) {
    if (!z) return canonZoom(last) || 2;
    for (var i = 0; i < STEPS.length; i++) if (STEPS[i] > z) return STEPS[i];
    return STEPS[STEPS.length - 1];
  }
  // One step smaller; below the smallest = off (0).
  function stepDown(z) {
    for (var i = STEPS.length - 1; i >= 0; i--) if (STEPS[i] < z) return STEPS[i];
    return 0;
  }
  // The transform origin for a point (x, y) of a w × h screen: the
  // point itself, kept inside the screen.
  function originFor(x, y, w, h) {
    return { x: Math.max(0, Math.min(w, +x || 0)), y: Math.max(0, Math.min(h, +y || 0)) };
  }
  // A point inside a frame (its own CSS px) on the screen: rect is the
  // frame's getBoundingClientRect() in the shell (already transformed),
  // cw/ch its own width/height (clientWidth, clientHeight).
  function frameToScreen(rect, cw, ch, x, y) {
    var sx = cw > 0 ? rect.width / cw : 1, sy = ch > 0 ? rect.height / ch : 1;
    return { x: rect.left + x * sx, y: rect.top + y * sy };
  }
  // A box (left, top, width, height) to look at: its centre, or for a
  // box wider than what a zoomed screen shows, its left part (where
  // reading starts) so a long field is not centred on empty space.
  function boxPoint(b, z, w) {
    var shown = w / Math.max(1, z);
    var x = b.width > shown ? b.left + shown / 2 : b.left + b.width / 2;
    return { x: x, y: b.top + b.height / 2 };
  }

  // ---------- 2. DOM ----------
  var doc = root.document, st = { zoom: 0, focus: true }, at = { x: 0, y: 0 }, raf = 0;
  var docs = [];                     // [{ d, frame }] watched documents
  var lastPtr = 0;                   // a focus that a click or tap just gave is not followed
  function view() { return { w: root.innerWidth || 0, h: root.innerHeight || 0 }; }
  function paint() {
    raf = 0;
    var b = doc && doc.body;
    if (!b) return;
    if (!st.zoom) {
      b.style.removeProperty("transform");
      b.style.removeProperty("transform-origin");
      doc.documentElement.removeAttribute("data-oros-mag");
      return;
    }
    var v = view(), o = originFor(at.x, at.y, v.w, v.h);
    b.style.transformOrigin = o.x + "px " + o.y + "px";
    b.style.transform = "scale(" + st.zoom + ")";
    doc.documentElement.setAttribute("data-oros-mag", String(st.zoom));
  }
  function look(x, y) {
    if (!st.zoom) return;
    at.x = x; at.y = y;
    if (!raf) raf = root.requestAnimationFrame ? root.requestAnimationFrame(paint) : (paint(), 0);
  }
  // A point of document d (the shell, or a frame's document) to the screen.
  function toScreen(entry, x, y) {
    if (!entry.frame) return { x: x, y: y };
    var f = entry.frame;
    if (!f.isConnected) return null;
    return frameToScreen(f.getBoundingClientRect(), f.clientWidth, f.clientHeight, x, y);
  }
  function onMove(entry) {
    return function (e) {
      if (!st.zoom || e.isPrimary === false) return;
      if (e.type === "pointerdown") lastPtr = Date.now();
      var p = toScreen(entry, e.clientX, e.clientY);
      if (p) look(p.x, p.y);
    };
  }
  function lookAtBox(entry, r) {
    if (!r || (!r.width && !r.height)) return;
    var a = toScreen(entry, r.left, r.top), c = toScreen(entry, r.left + r.width, r.top + r.height);
    if (!a || !c) return;
    var p = boxPoint({ left: a.x, top: a.y, width: c.x - a.x, height: c.y - a.y }, st.zoom, view().w);
    look(p.x, p.y);
  }
  function onFocus(entry) {
    return function (e) {
      if (!st.zoom || !st.focus || Date.now() - lastPtr < 800) return;
      var t = e.target;
      if (t && t.getBoundingClientRect && t !== entry.d.body && t !== entry.d.documentElement) lookAtBox(entry, t.getBoundingClientRect());
    };
  }
  // The caret in a field or an editable area: its line, when it moves.
  function onCaret(entry) {
    return function () {
      if (!st.zoom || !st.focus || Date.now() - lastPtr < 800) return;
      var w = entry.d.defaultView, s = w && w.getSelection && w.getSelection();
      if (!s || !s.rangeCount) return;
      var r = null;
      try { r = s.getRangeAt(0).getBoundingClientRect(); } catch (e) {}
      if (r && (r.width || r.height)) lookAtBox(entry, { left: r.left, top: r.top, width: Math.max(1, r.width), height: r.height });
    };
  }
  function watch(d, frame) {
    for (var i = 0; i < docs.length; i++) if (docs[i].d === d) { docs[i].frame = frame; return; }
    var entry = { d: d, frame: frame || null };
    entry.move = onMove(entry);
    entry.focus = onFocus(entry);
    entry.caret = onCaret(entry);
    d.addEventListener("pointermove", entry.move, true);
    d.addEventListener("pointerdown", entry.move, true);
    d.addEventListener("focusin", entry.focus, true);
    d.addEventListener("selectionchange", entry.caret);
    docs.push(entry);
  }
  // Documents of frames that went away are dropped (their listeners go with them).
  function prune() {
    docs = docs.filter(function (e) { return !e.frame || (e.frame.isConnected && e.frame.contentDocument === e.d); });
  }

  function apply(s) {
    s = s || {};
    var was = st.zoom;
    st.zoom = canonZoom(+s.zoom || 0);
    st.focus = s.focus !== false;
    if (st.zoom && !was) {
      var v = view();
      // start where the pointer or the focus is; else the middle
      var fe = doc.activeElement;
      at.x = v.w / 2; at.y = v.h / 2;
      if (fe && fe !== doc.body && fe.getBoundingClientRect) {
        var r = fe.getBoundingClientRect();
        if (r.width || r.height) { at.x = r.left + r.width / 2; at.y = r.top + r.height / 2; }
      }
    }
    prune();
    paint();
  }
  function frame(f) {
    var d = null;
    try { d = f.contentDocument; } catch (e) {}
    if (d && d.documentElement) watch(d, f);
  }

  var api = {
    VER: VER, STEPS: STEPS, canonZoom: canonZoom, stepUp: stepUp, stepDown: stepDown,
    originFor: originFor, frameToScreen: frameToScreen, boxPoint: boxPoint,
    apply: apply, frame: frame, look: look
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else {
    root.orosMag = api;
    if (doc) watch(doc, null);
  }
})(typeof window !== "undefined" ? window : this);
