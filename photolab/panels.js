// ============================================================
// orOS Photo Lab — panels, menus, dialogs, keyboard (v1.0.0)
// Builds the editor chrome around the canvas:
//   - top bar: projects, document name, menus (one ☰ menu on a
//     phone), undo / redo, save state, panel toggle
//   - tool bar (left on desktop, bottom on a phone) + colours
//   - options bar for the current tool
//   - side panel: Layers, History and Scopes (histogram + vectorscope)
//   - status bar: before / after, zoom, size
//   - centred dialogs (R32) for New, Resize, Canvas size, Rotate,
//     Feather, Grow / shrink, Text, Export and the adjustments
//   - shortcuts (Photoshop letters; Ctrl+Alt+Shift goes to the shell)
// ============================================================
(function () {
  "use strict";

  var PL = window.PL, C = PL.C, FX = PL.FX;
  var st = PL.st, $ = PL.$, el = PL.el;
  function t(k, p) { return PL.t(k, p); }
  function ops() { return PL.ops; }
  function pr() { return PL.prefs; }

  // ---------- Icons ----------
  function svg(d, extra) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + (extra || "") + "</svg>";
  }
  var ICON = {
    move: svg('<path d="M12 2v20M2 12h20M12 2l-3 3M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3"/>'),
    marquee: svg('<rect x="4" y="4" width="16" height="16" stroke-dasharray="3 3"/>'),
    marqueeE: svg('<ellipse cx="12" cy="12" rx="9" ry="7" stroke-dasharray="3 3"/>'),
    lasso: svg('<path d="M7 18c-3-1-4-4-3-7 1-4 6-7 11-6s7 5 5 8-7 4-10 3"/><path d="M7 18c0 2 1 3 3 3"/>'),
    wand: svg('<path d="M4 20L15 9"/><path d="M15 4v2M19 8h2M18 5l1.5-1.5M14 4.5L13 3M20 11l1 1"/>'),
    crop: svg('<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>'),
    brush: svg('<path d="M18 3l3 3-9 9-3-3z"/><path d="M9 12c-3 0-5 2-5 5 0 1-1 2-2 2 2 2 7 2 9-1 1-2 1-3 1-3"/>'),
    eraser: svg('<path d="M20 20H8l-5-5a2 2 0 0 1 0-3l9-9a2 2 0 0 1 3 0l6 6a2 2 0 0 1 0 3l-8 8"/><path d="M6 11l7 7"/>'),
    clone: svg('<path d="M9 3h6v5l3 3v3H6v-3l3-3z"/><path d="M5 18h14v3H5z"/>'),
    heal: svg('<rect x="2" y="8" width="20" height="8" rx="4" transform="rotate(-45 12 12)"/><path d="M10 12h.01M14 12h.01M12 10h.01M12 14h.01"/>'),
    tone: svg('<circle cx="9" cy="9" r="6"/><path d="M13.5 13.5L21 21"/>'),
    smudge: svg('<path d="M8 13V5a2 2 0 0 1 4 0v6"/><path d="M12 11V9a2 2 0 0 1 4 0v4c0 4-2 8-6 8-3 0-5-2-6-5l-1-3a1.5 1.5 0 0 1 3-1l1 2"/>'),
    fill: svg('<path d="M19 11L11 3 3 11l8 8z"/><path d="M5 9h12"/><path d="M20 14s2 3 2 4a2 2 0 0 1-4 0c0-1 2-4 2-4z"/>'),
    gradient: svg('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 15l6-6M3 21L21 3M9 21l12-12M15 21l6-6"/>'),
    picker: svg('<path d="M2 22l1-4 10-10 3 3-10 10z"/><path d="M14 4l3-1 4 4-1 3-3 1-4-4z"/>'),
    text: svg('<path d="M4 6V4h16v2M12 4v16M9 20h6"/>'),
    shape: svg('<rect x="3" y="11" width="10" height="10" rx="1"/><circle cx="16" cy="8" r="5"/>'),
    hand: svg('<path d="M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 0 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-6-2.4l-3.6-3.6a2 2 0 0 1 2.8-2.8L7 15"/>'),
    zoom: svg('<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5M8 11h6M11 8v6"/>'),
    undo: svg('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>'),
    redo: svg('<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>'),
    home: svg('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'),
    menu: svg('<path d="M4 6h16M4 12h16M4 18h16"/>'),
    layers: svg('<path d="M12 2l10 6-10 6L2 8z"/><path d="M2 16l10 6 10-6"/>'),
    eye: svg('<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>'),
    eyeOff: svg('<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c7 0 11 7 11 7a18 18 0 0 1-3.2 4.2M6.6 6.6A18 18 0 0 0 1 12s4 7 11 7a10 10 0 0 0 5.4-1.6"/>'),
    lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
    unlock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
    dup: svg('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>'),
    del: svg('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>'),
    up: svg('<path d="M12 19V5M5 12l7-7 7 7"/>'),
    down: svg('<path d="M12 5v14M19 12l-7 7-7-7"/>'),
    merge: svg('<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>'),
    swap: svg('<path d="M7 4L3 8l4 4M3 8h13a4 4 0 0 1 4 4M17 20l4-4-4-4M21 16H8a4 4 0 0 1-4-4"/>'),
    close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
    check: svg('<path d="M5 13l4 4L19 7"/>'),
    quick: svg('<path d="M4 20l7-7"/><circle cx="15" cy="9" r="5" stroke-dasharray="2.5 2.5"/>'),
    smart: svg('<path d="M5 5l5 13 2-5 5-2z"/><path d="M15 3v2M20 8h-2M18.5 4.5L17 6"/>'),
    mask: svg('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="12" cy="12" r="5" fill="currentColor"/>'),
    adj: svg('<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>'),
    fx: svg('<path d="M10 20l1-8M6 12h7M14 4h-1a3 3 0 0 0-3 3l-1 5"/><path d="M15 13l5 6M20 13l-5 6"/>'),
    compare: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 2v20"/><path d="M3 15l4-4 5 5" />')
  };
  PL.ICON = ICON;

  // ---------- Generic dialog (R32: centred) ----------
  // o = { title, body: [nodes], ok: label, onOk() → false keeps it open,
  //       onCancel(), extra: [buttons] }
  // FACE-BLUR: photolab/faces.js loads on its first use (first-open budget).
  var facesP = null;
  function facesRun(kind) {
    if (PL.faces) { PL.faces.run(kind); return; }
    if (!facesP) {
      facesP = new Promise(function (ok, fail) {
        var v = (document.querySelector('script[src*="app.js?v="]') || {}).src || "";
        var m = v.match(/[?&]v=([^&#]+)/);
        var s = document.createElement("script");
        s.src = "faces.js" + (m ? "?v=" + m[1] : "");
        s.onload = function () { if (PL.faces) ok(); else fail(new Error("faces")); };
        s.onerror = function () { fail(new Error("faces")); };
        document.head.appendChild(s);
      });
      facesP.catch(function () { facesP = null; });
    }
    facesP.then(function () { PL.faces.run(kind); }, function () { PL.toast(t("msg.facesFail", { why: t("subject.noLoader") })); });
  }
  PL.dialog = function (o) {
    var d = el("dialog", "dlg" + (o.wide ? " wide" : ""));
    var f = el("form", "dlg-form");
    f.method = "dialog";
    f.appendChild(el("h2", "dlg-title", o.title));
    var body = el("div", "dlg-body");
    (o.body || []).forEach(function (n) { if (n) body.appendChild(n); });
    f.appendChild(body);
    var acts = el("div", "dlg-actions");
    (o.extra || []).forEach(function (b) { acts.appendChild(b); });
    var spacer = el("span", "spacer"); acts.appendChild(spacer);
    var cancel = el("button", "btn ghost", t("btn.cancel")); cancel.type = "button"; cancel.value = "cancel";
    var ok = el("button", "btn primary", o.ok || t("btn.ok")); ok.type = "submit"; ok.value = "ok";
    if (o.ok !== null) acts.appendChild(cancel);
    acts.appendChild(ok);
    if (o.ok === null) ok.textContent = t("btn.close");
    f.appendChild(acts);
    d.appendChild(f);
    document.body.appendChild(d);
    var done = false;
    function close(v) {
      if (done) return;
      done = true;
      try { d.close(); } catch (e) {}
      d.remove();
      if (v !== "ok" && o.onCancel) o.onCancel();
    }
    cancel.addEventListener("click", function () { close("cancel"); });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      if (o.onOk && o.onOk() === false) return;
      close("ok");
    });
    d.addEventListener("cancel", function (e) { e.preventDefault(); close("cancel"); });
    d.showModal();
    var first = body.querySelector("input, select, textarea, button");
    if (first) { try { first.focus(); if (first.select && first.type !== "range") first.select(); } catch (e) {} }
    return { close: close, node: d, ok: ok };
  };
  function field(label, input) {
    var w = el("label", "fld");
    w.appendChild(el("span", "fld-l", label));
    w.appendChild(input);
    return w;
  }
  function numIn(v, min, max, step) {
    var i = el("input"); i.type = "number"; i.value = String(v);
    if (min != null) i.min = String(min); if (max != null) i.max = String(max);
    i.step = String(step || 1); i.inputMode = "decimal";
    return i;
  }
  function textIn(v, max) { var i = el("input"); i.type = "text"; i.value = v || ""; i.maxLength = max || 80; i.autocomplete = "off"; return i; }
  function select(options, v) {
    var s = el("select");
    options.forEach(function (o) { var op = el("option", "", o[1]); op.value = o[0]; s.appendChild(op); });
    s.value = v;
    return s;
  }
  function check(label, v) {
    var w = el("label", "chk"), i = el("input");
    i.type = "checkbox"; i.checked = !!v;
    w.appendChild(i); w.appendChild(el("span", "", label));
    w.input = i;
    return w;
  }
  function range(label, v, min, max, onInput) {
    var w = el("label", "rng");
    var top = el("span", "rng-top");
    top.appendChild(el("span", "", label));
    var out = el("output", "", String(v)); top.appendChild(out);
    var i = el("input"); i.type = "range"; i.min = String(min); i.max = String(max); i.value = String(v);
    i.addEventListener("input", function () { out.textContent = i.value; if (onInput) onInput(+i.value); });
    w.appendChild(top); w.appendChild(i);
    w.input = i;
    return w;
  }
  function hint(text) { return el("p", "hint", text); }
  PL.ui = { field: field, numIn: numIn, textIn: textIn, select: select, check: check, range: range, hint: hint };

  // PL-UP: Enlarge with AI loads on first use (upscale.js + enlarge.js),
  // so a plain Photo Lab open stays inside its first-open budget.
  var enlargeP = null;
  PL.enlargeTool = function () {
    if (PL.enlarge) return Promise.resolve(PL.enlarge);
    if (!enlargeP) {
      var m = ((document.querySelector('script[src*="app.js?v="]') || {}).src || "").match(/[?&]v=([^&#]+)/);
      var load = function (f) {
        return new Promise(function (ok, fail) {
          var sc = document.createElement("script");
          sc.src = f + (m ? "?v=" + m[1] : "");
          sc.onload = ok; sc.onerror = function () { fail(new Error(f)); };
          document.head.appendChild(sc);
        });
      };
      enlargeP = load("upscale.js").then(function () { return load("enlarge.js"); }).then(function () {
        if (!PL.enlarge) throw new Error("enlarge");
        return PL.enlarge;
      });
      enlargeP.catch(function () { enlargeP = null; });
    }
    return enlargeP;
  };
  // LENS-1: Lens correction loads on first use (lens.js, lensui.js,
  // the EXIF reader of Files and modelfetch.js).
  var lensP = null;
  PL.lensLoad = function () {
    if (PL.lensUI) return Promise.resolve(PL.lensUI);
    if (!lensP) {
      var m = ((document.querySelector('script[src*="app.js?v="]') || {}).src || "").match(/[?&]v=([^&#]+)/);
      var load = function (f, have) {
        if (have) return Promise.resolve();
        return new Promise(function (ok, fail) {
          var sc = document.createElement("script");
          sc.src = f + (m ? "?v=" + m[1] : "");
          sc.onload = ok; sc.onerror = function () { sc.remove(); fail(new Error(f)); };
          document.head.appendChild(sc);
        });
      };
      lensP = Promise.all([
        load("lens.js", window.PhotoLab && window.PhotoLab.lens),
        load("../files/photos-core.js", window.OrosPhotosCore),
        load("../modelfetch.js", window.OrosModelFetch)
      ]).then(function () { return load("lensui.js"); }).then(function () {
        if (!PL.lensUI) throw new Error("lens");
        return PL.lensUI;
      });
      lensP.catch(function () { lensP = null; });
    }
    return lensP;
  };
  // STACK-1 / PANO-1: Merge photos loads on first use (stack.js, pano.js, stackui.js).
  var mergeP = null;
  PL.mergeLoad = function () {
    if (PL.mergeUI) return Promise.resolve(PL.mergeUI);
    if (!mergeP) {
      var m = ((document.querySelector('script[src*="app.js?v="]') || {}).src || "").match(/[?&]v=([^&#]+)/);
      var load = function (f, have) {
        if (have) return Promise.resolve();
        return new Promise(function (ok, fail) {
          var sc = document.createElement("script");
          sc.src = f + (m ? "?v=" + m[1] : "");
          sc.onload = ok; sc.onerror = function () { sc.remove(); fail(new Error(f)); };
          document.head.appendChild(sc);
        });
      };
      mergeP = load("stack.js", window.PhotoLab && window.PhotoLab.stack).then(function () { return load("pano.js", window.PhotoLab.pano); }).then(function () { return load("../files/photos-core.js", window.OrosPhotosCore).catch(function () {}); }).then(function () { return load("stackui.js"); }).then(function () {
        if (!PL.mergeUI) throw new Error("merge");
        return PL.mergeUI;
      });
      mergeP.catch(function () { mergeP = null; });
    }
    return mergeP;
  };

  // TETHER-1: Take from camera loads on first use (tether.js).
  var tetherP = null;
  PL.tetherLoad = function () {
    if (PL.tetherUI) return Promise.resolve(PL.tetherUI);
    if (!tetherP) {
      var m = ((document.querySelector('script[src*="app.js?v="]') || {}).src || "").match(/[?&]v=([^&#]+)/);
      tetherP = new Promise(function (ok, fail) {
        var sc = document.createElement("script");
        sc.src = "tether.js" + (m ? "?v=" + m[1] : "");
        sc.onload = function () { if (PL.tetherUI) ok(PL.tetherUI); else fail(new Error("tether")); };
        sc.onerror = function () { sc.remove(); fail(new Error("tether.js")); };
        document.head.appendChild(sc);
      });
      tetherP.catch(function () { tetherP = null; });
    }
    return tetherP;
  };

  // ---------- Dialogs ----------
  function newDialog() {
    var presets = C.PRESETS.map(function (p) { return [p.id, PL.listName("preset", p)]; });
    presets.unshift(["custom", t("new.custom")]);
    var name = textIn(t("doc.untitled")), pre = select(presets, "hd");
    var w = numIn(1920, 1, 8192), h = numIn(1080, 1, 8192);
    var bg = select([["white", t("new.white")], ["clear", t("new.clear")], ["fg", t("new.fg")]], "white");
    pre.addEventListener("change", function () {
      C.PRESETS.forEach(function (p) { if (p.id === pre.value) { w.value = p.w; h.value = p.h; } });
    });
    [w, h].forEach(function (i) { i.addEventListener("input", function () { pre.value = "custom"; }); });
    PL.dialog({
      title: t("dlg.new"), ok: t("btn.create"),
      body: [field(t("f.name"), name), field(t("f.preset"), pre),
             el2("div", "row2", [field(t("f.width"), w), field(t("f.height"), h)]),
             field(t("f.background"), bg)],
      onOk: function () {
        var W = Math.round(+w.value), Hh = Math.round(+h.value);
        if (!(W >= 1 && Hh >= 1 && W <= 8192 && Hh <= 8192)) { PL.toast(t("msg.badSize")); return false; }
        PL.closeProject(true).then(function () { PL.newProject(W, Hh, name.value, bg.value); });
      }
    });
  }
  function el2(tag, cls, kids) { var n = el(tag, cls); kids.forEach(function (k) { n.appendChild(k); }); return n; }

  function resizeDialog() {
    var d = st.doc, ratio = d.w / d.h;
    var w = numIn(d.w, 1, 8192), h = numIn(d.h, 1, 8192), pct = numIn(100, 1, 1000);
    var keep = check(t("f.keepRatio"), true);
    w.addEventListener("input", function () { if (keep.input.checked) h.value = Math.max(1, Math.round(+w.value / ratio)); pct.value = Math.round(+w.value / d.w * 100); });
    h.addEventListener("input", function () { if (keep.input.checked) w.value = Math.max(1, Math.round(+h.value * ratio)); pct.value = Math.round(+h.value / d.h * 100); });
    pct.addEventListener("input", function () { w.value = Math.max(1, Math.round(d.w * +pct.value / 100)); h.value = Math.max(1, Math.round(d.h * +pct.value / 100)); });
    PL.dialog({
      title: t("dlg.resize"), ok: t("btn.apply"),
      body: [el2("div", "row2", [field(t("f.width"), w), field(t("f.height"), h)]), field(t("f.percent"), pct), keep,
             hint(t("hint.resize"))],
      onOk: function () {
        var W = Math.round(+w.value), Hh = Math.round(+h.value);
        if (!(W >= 1 && Hh >= 1 && W <= 8192 && Hh <= 8192)) { PL.toast(t("msg.badSize")); return false; }
        ops().resizeImage(W, Hh);
      }
    });
  }
  function canvasDialog() {
    var d = st.doc, w = numIn(d.w, 1, 8192), h = numIn(d.h, 1, 8192), anchor = "c";
    var grid = el("div", "anchor-grid");
    PL.R.ANCHORS.forEach(function (a) {
      var b = el("button", "anchor" + (a === anchor ? " on" : ""));
      b.type = "button"; PL.setLabel(b, t("anchor." + a));
      b.addEventListener("click", function () {
        anchor = a;
        [].forEach.call(grid.children, function (c) { c.classList.toggle("on", c === b); });
      });
      grid.appendChild(b);
    });
    PL.dialog({
      title: t("dlg.canvas"), ok: t("btn.apply"),
      body: [el2("div", "row2", [field(t("f.width"), w), field(t("f.height"), h)]), field(t("f.anchor"), grid), hint(t("hint.canvas"))],
      onOk: function () {
        var W = Math.round(+w.value), Hh = Math.round(+h.value);
        if (!(W >= 1 && Hh >= 1 && W <= 8192 && Hh <= 8192)) { PL.toast(t("msg.badSize")); return false; }
        ops().canvasSize(W, Hh, anchor);
      }
    });
  }
  // AI-JOB (Chris 2026-12-21: with no Assistant the owner does it all by
  // hand): AI picture, generative fill and expand, as the Assistant's
  // generate / fill / expand commands, with the image AI of Settings › Pictures.
  function aiTextArea() { var ta = el("textarea"); ta.rows = 3; ta.maxLength = 2000; return ta; }
  function aiPictureDialog() {
    var ta = aiTextArea(), style = select(["", "photo", "illus", "paint", "three", "sketch", "pixel"].map(function (v) { return [v, t("aistyle." + (v || "none"))]; }), "");
    PL.dialog({ title: t("dlg.aiPicture"), ok: t("btn.apply"), body: [field(t("f.aiWords"), ta), field(t("f.aiStyle"), style), hint(t("hint.aiPicture"))], onOk: function () {
      var w = ta.value.trim();
      if (!w) { PL.toast(t("ai.badArgs")); return false; }
      var st0 = { op: "generate", prompt: w };
      if (style.value) st0.style = style.value;
      PL.aiByHand(st0);
    } });
  }
  function aiFillDialog() {
    if (!st.sel) { PL.toast(t("msg.noSel")); return; }
    var b = PL.S.bounds(st.sel), d = st.doc;
    var x = Math.max(0, Math.round(b.x)), y = Math.max(0, Math.round(b.y));
    var w = Math.min(d.w - x, Math.round(b.w)), h = Math.min(d.h - y, Math.round(b.h));
    if (!(w >= 8 && h >= 8)) { PL.toast(t("msg.noSel")); return; }
    var ta = aiTextArea();
    PL.dialog({ title: t("dlg.aiFill"), ok: t("btn.apply"), body: [field(t("f.aiWords"), ta), hint(t("hint.aiFill"))], onOk: function () {
      var v = ta.value.trim();
      if (!v) { PL.toast(t("ai.badArgs")); return false; }
      PL.aiByHand({ op: "fill", prompt: v, x: x, y: y, w: w, h: h });
    } });
  }
  function aiExpandDialog() {
    var ratio = select(["1:1", "4:5", "5:4", "4:3", "3:4", "3:2", "2:3", "16:9", "9:16"].map(function (v) { return [v, v]; }), "16:9");
    var pos = select(PL.R.ANCHORS.map(function (a) { return [a, t("anchor." + a)]; }), "c"), ta = aiTextArea();
    PL.dialog({ title: t("dlg.aiExpand"), ok: t("btn.apply"), body: [el2("div", "row2", [field(t("f.aiRatio"), ratio), field(t("f.aiPlace"), pos)]), field(t("f.aiWordsOpt"), ta), hint(t("hint.aiExpand"))], onOk: function () {
      var s0 = { op: "expand", ratio: ratio.value, pos: pos.value };
      if (ta.value.trim()) s0.prompt = ta.value.trim();
      PL.aiByHand(s0);
    } });
  }
  function rotateDialog() {
    var a = numIn(15, -359, 359, 0.1);
    PL.dialog({ title: t("dlg.rotate"), ok: t("btn.apply"), body: [field(t("f.angle"), a), hint(t("hint.rotate"))],
      onOk: function () { ops().rotateAny(+a.value); } });
  }
  function numberDialog(title, label, v, min, max, run) {
    var n = numIn(v, min, max);
    PL.dialog({ title: title, ok: t("btn.apply"), body: [field(label, n)], onOk: function () {
      var x = Math.round(+n.value);
      if (!(x >= min && x <= max)) { PL.toast(t("msg.badNumber")); return false; }
      run(x);
    } });
  }
  function renameDialog() {
    var n = textIn(st.doc.name);
    PL.dialog({ title: t("dlg.rename"), ok: t("btn.save"), body: [field(t("f.name"), n)], onOk: function () { PL.renameDoc(n.value); } });
  }
  // IMG-META: the picture information every exported JPEG/PNG/WebP
  // carries (io.js metaPut). The first three can also be this device's
  // own, under every picture that has none of its own.
  function metaDialog() {
    var have = PL.io.metaFields(), own = st.doc.meta || {}, ins = {}, rows = [];
    ["creator", "copyright", "credit", "title", "description"].forEach(function (k) {
      var i;
      if (k === "description") { i = el("textarea"); i.rows = 3; i.maxLength = C.META_MAX[k]; i.value = have[k] || ""; }
      else i = textIn(have[k] || "", C.META_MAX[k]);
      if (k === "creator") i.placeholder = t("hint.metaCreator");
      ins[k] = i;
      rows.push(field(t("f.meta." + k), i));
    });
    var mine = check(t("f.metaMine"), false);
    rows.push(mine);
    rows.push(hint(t("hint.meta")));
    if (st.doc.layers.some(function (L) { return L.ai && L.vis !== 0; })) rows.push(hint(t("hint.metaAi")));
    PL.dialog({ title: t("dlg.meta"), ok: t("btn.save"), body: rows, onOk: function () {
      var m = {};
      Object.keys(ins).forEach(function (k) {
        var v = ins[k].value.trim();
        if (v !== (have[k] || "") || own[k] !== undefined) m[k] = v;
      });
      if (mine.input.checked) {
        PL.prefs.meta = { creator: ins.creator.value.trim(), copyright: ins.copyright.value.trim(), credit: ins.credit.value.trim() };
        PL.savePrefs();
      }
      var next = C.normMeta(m);
      if (JSON.stringify(next || null) === JSON.stringify(st.doc.meta || null)) return;
      PL.docChange(t("step.meta"), function () { if (next) st.doc.meta = next; else delete st.doc.meta; }, []);
    } });
  }
  PL.panels = PL.panels || {};
  PL.panels.metaDialog = metaDialog;
  function renameLayer(L) {
    var n = textIn(L.name);
    PL.dialog({ title: t("dlg.renameLayer"), ok: t("btn.save"), body: [field(t("f.name"), n)], onOk: function () {
      var v = C.cleanName(n.value);
      if (v) ops().setProp(L, "name", v, t("step.renameLayer"));
    } });
  }

  // Text: a new layer at `at`, or edit L.
  PL.panels = PL.panels || {};
  function textDialog(L, at) {
    var spec = L ? L.tx : { s: "", f: "sans", z: Math.max(12, Math.round(Math.min(st.doc.w, st.doc.h) / 12)), c: st.fg, a: "l", b: 0, i: 0, lh: 120 };
    var ta = el("textarea"); ta.rows = 4; ta.value = spec.s; ta.maxLength = 5000;
    var font = select(PL.view.FONT_IDS.map(function (f) { return [f, t("font." + f)]; }), spec.f);
    var size = numIn(spec.z, 4, 2000), color = el("input"); color.type = "color"; color.value = spec.c;
    var align = select([["l", t("align.l")], ["c", t("align.c")], ["r", t("align.r")]], spec.a);
    var bold = check(t("f.bold"), spec.b), ital = check(t("f.italic"), spec.i);
    PL.dialog({
      title: t(L ? "dlg.editText" : "dlg.text"), ok: t(L ? "btn.save" : "btn.add"),
      body: [field(t("f.text"), ta), el2("div", "row2", [field(t("f.font"), font), field(t("f.size"), size)]),
             el2("div", "row2", [field(t("f.color"), color), field(t("f.align"), align)]), el2("div", "row2", [bold, ital])],
      onOk: function () {
        var s = C.cleanText(ta.value);
        if (!s.trim()) { PL.toast(t("msg.noText")); return false; }
        var nx = { s: s, f: font.value, z: Math.round(+size.value) || 72, c: color.value, a: align.value,
                   b: bold.input.checked ? 1 : 0, i: ital.input.checked ? 1 : 0, lh: spec.lh };
        if (L) {
          PL.docChange(t("step.editText"), function () { L.tx = C.normLayer({ id: L.id, k: "text", tx: nx }).tx; L.name = C.cleanName(s.split("\n")[0]) || L.name; }, []);
        } else {
          PL.addLayer({ k: "text", name: C.cleanName(s.split("\n")[0]) || t("layer.text"), x: at.x, y: at.y, tx: nx }, t("step.text"));
        }
      }
    });
  }
  PL.panels.textDialog = textDialog;

  function exportDialog(toPictures) {
    var d = st.doc;
    var fmts = [["png", "PNG"], ["jpg", "JPG"], ["webp", "WebP"]];
    // IMG-ENC: AVIF (not for an AI picture: it could not keep the AI mark),
    // a smaller PNG, and CMYK for print
    if (!PL.io.aiOn()) fmts.push(["avif", t("fmt.avif")]);
    fmts.push(["pngs", t("fmt.pngs")], ["cmykjpg", t("fmt.cmykjpg")], ["cmyktif", t("fmt.cmyktif")], ["psd", t("fmt.psd")], ["ora", t("fmt.ora")]);
    // The whole project as an orOS file (not for the Pictures folder).
    if (!toPictures && PL.io.canPackage()) fmts.push(["oros", t("fmt.oros")]);
    var fmt = select(fmts, toPictures && pr().exportFmt === "oros" ? "png" : pr().exportFmt);
    if (fmt.selectedIndex < 0) fmt.value = "png";
    var q = range(t("f.quality"), pr().exportQ, 10, 100);
    var scale = numIn(100, 1, 400), scaleF = field(t("f.scalePct"), scale);
    var size = el("p", "hint"), jpg = hint(t("hint.jpg")), layered = hint(t("hint.layered")), oros = hint(t("hint.oros"));
    var enc = hint(""), ENC_HINT = { avif: "hint.avif", pngs: "hint.pngs", cmykjpg: "hint.cmyk", cmyktif: "hint.cmyk" };
    function upd() {
      var lay = fmt.value === "psd" || fmt.value === "ora" || fmt.value === "oros";
      q.hidden = fmt.value === "png" || fmt.value === "pngs" || fmt.value === "cmyktif" || lay;
      scaleF.hidden = lay;
      jpg.hidden = fmt.value !== "jpg" && fmt.value !== "cmykjpg";
      enc.hidden = !ENC_HINT[fmt.value];
      enc.textContent = ENC_HINT[fmt.value] ? t(ENC_HINT[fmt.value]) : "";
      layered.hidden = !lay || fmt.value === "oros";
      oros.hidden = fmt.value !== "oros";
      var k = lay ? 1 : Math.max(1, +scale.value || 100) / 100;
      size.textContent = t("export.size", { w: Math.max(1, Math.round(d.w * k)), h: Math.max(1, Math.round(d.h * k)) });
    }
    fmt.addEventListener("change", upd); scale.addEventListener("input", upd); upd();
    var body = [field(t("f.format"), fmt), q, scaleF, size, jpg, enc, layered, oros];
    if (PL.io.aiOn()) body.push(hint(t("hint.aiAvif")));
    PL.dialog({
      title: t(toPictures ? "dlg.toPictures" : "dlg.export"), ok: t(toPictures ? "btn.save" : "btn.export"), body: body,
      onOk: function () {
        pr().exportFmt = fmt.value; pr().exportQ = +q.input.value; PL.savePrefs();
        var k = Math.max(1, Math.min(400, +scale.value || 100)) / 100;
        PL.io.exportImage(fmt.value, +q.input.value / 100, k, toPictures);
      }
    });
  }

  // Adjustments with a live preview of the active layer.
  var adjPreview = null;
  // Filters (photolab/filters.js) share the dialog and the preview.
  function isFilter(kind) { return PL.F.IDS.indexOf(kind) >= 0; }
  // PRF-3: a look read from a .cube file (io.openCube).
  PL.cubeDialog = function (lut, name) { adjustDialog("cube", { lut: lut, name: name }); };
  function adjustDialog(kind, extra) {
    var isF = isFilter(kind), isL = kind === "lensfix";
    var tg = isF || isL ? ops().filterTarget() : ops().adjustTarget();
    if (!tg) return;
    var p = {}, body = [], seq = 0, timer = null;
    function run() {
      if (isL) return ops().lensed(tg, LX().active(p) ? p : {}, 1600);
      if (isF) return ops().filtered(tg, kind, p);
      return ops().adjusted(tg, kind === "looks" ? "preset" : kind, p).then(function (img) { return { r: tg.r, img: img }; });
    }
    var scopes = null;                                   // Levels: histogram + vectorscope, live
    function preview() {
      clearTimeout(timer);
      timer = setTimeout(function () {
        var my = ++seq;
        run().then(function (res) {
          if (my !== seq || !adjPreview) return;
          var img = res.img, c = PL.view.canvas(img.w, img.h);
          c.getContext("2d").putImageData(new ImageData(img.data, img.w, img.h), 0, 0);
          adjPreview.cv = c; adjPreview.r = res.r; PL.view.invalidate();
          if (scopes) scopes.draw(img);
          PL.emit("preview");
        }, function () {});
      }, isF ? 120 : 60);
    }
    function slider(key, label, v, min, max) {
      p[key] = v;
      body.push(range(label, v, min, max, function (x) { p[key] = x; preview(); }));
    }
    if (kind === "fx") FX.ADJUST.forEach(function (a) { slider(a.id, t("adj." + a.id), 0, a.min, a.max); });
    else if (kind === "hsl") { slider("h", t("adj.hue"), 0, -180, 180); slider("s", t("adj.sat"), 0, -100, 100); slider("l", t("adj.light"), 0, -100, 100); }
    else if (kind === "levels") {
      slider("ib", t("adj.inBlack"), 0, 0, 254); slider("iw", t("adj.inWhite"), 255, 1, 255);
      p.g = 1;
      body.push(range(t("adj.gamma"), 100, 10, 300, function (x) { p.g = x / 100; preview(); }));
      slider("ob", t("adj.outBlack"), 0, 0, 255); slider("ow", t("adj.outWhite"), 255, 0, 255);
      scopes = dialogScopes(tg.img);
      body.unshift(scopes.node);
    } else if (kind === "threshold") slider("t", t("adj.threshold"), 128, 0, 255);
    else if (kind === "posterize") slider("n", t("adj.levels"), 4, 2, 32);
    else if (kind === "cube") {
      p.lut = extra.lut;
      slider("a", t("adj.amount"), 100, 0, 100);
      body.unshift(hint(t("hint.cube", { name: extra.name })));
    }
    else if (kind === "looks") {
      var grid = el("div", "looks");
      p.id = "none";
      // PRF-3: the chosen look as a .cube file for other programs.
      var asCube = el("button", "btn ghost small", t("btn.saveCube"));
      asCube.type = "button";
      asCube.disabled = true;
      asCube.addEventListener("click", function () {
        var f = FX.filterById(p.id);
        if (f) PL.io.saveCube(p.id, PL.listName("look", f));
      });
      FX.FILTERS.forEach(function (f) {
        var b = el("button", "chip" + (f.id === "none" ? " on" : ""), PL.listName("look", f));
        b.type = "button";
        b.addEventListener("click", function () {
          p.id = f.id;
          [].forEach.call(grid.children, function (c) { c.classList.toggle("on", c === b); });
          asCube.disabled = f.id === "none";
          preview();
        });
        grid.appendChild(b);
      });
      body.push(grid);
      body.push(asCube);
    }
    else if (kind === "gauss") slider("r", t("f.radius"), 4, 1, 250);
    else if (kind === "lens") slider("r", t("f.radius"), 8, 1, 60);
    else if (kind === "motion") { slider("a", t("flt.angle"), 0, -180, 180); slider("d", t("flt.distance"), 20, 1, 500); }
    else if (kind === "unsharp") { slider("amt", t("flt.amountPct"), 100, 1, 500); slider("r", t("f.radius"), 2, 1, 100); slider("th", t("flt.threshold"), 0, 0, 255); }
    else if (kind === "noise") {
      slider("amt", t("flt.amount"), 10, 1, 100);
      p.mono = false; p.seed = 1 + Math.floor(Math.random() * 1e6);
      var mono = check(t("flt.mono"), false);
      mono.input.addEventListener("change", function () { p.mono = mono.input.checked; preview(); });
      body.push(mono);
    }
    else if (kind === "median") slider("r", t("f.radius"), 1, 1, 10);
    else if (kind === "denoise") {
      slider("lum", t("flt.dnLum"), 40, 0, 100);
      slider("col", t("flt.dnCol"), 50, 0, 100);
      slider("detail", t("flt.dnDetail"), 30, 0, 100);
      body.push(hint(t("hint.denoise")));
    }
    else if (kind === "pixelate") slider("s", t("flt.cell"), 10, 2, 200);
    else if (kind === "emboss") { slider("a", t("flt.angle"), 135, -180, 180); slider("h", t("flt.height"), 3, 1, 10); slider("amt", t("flt.amountPct"), 100, 1, 500); }
    else if (kind === "vignette") { slider("amt", t("flt.amountVig"), -50, -100, 100); slider("size", t("flt.size"), 50, 0, 100); }
    else if (isL) body = PL.lensUI.build(p, preview);
    if (isL) tg = { L: tg.L, r: { x: 0, y: 0, w: st.doc.w, h: st.doc.h } };
    var title = t(isF ? "fk." + kind : "adjk." + kind);
    if (isF) body.push(hint(t("hint.filter")));
    adjPreview = { L: tg.L, r: tg.r, cv: null };
    // Before / after (PL-CMP): here "before" is the picture without
    // this dialog's change; the view goes back as it was on closing.
    var cmpWas = PL.view.compare();
    var cmpB = compareToggle("btn ghost small cmp-dlg", t("btn.cmpDlg"));
    function done() { adjPreview = null; PL.view.setCompare(cmpWas); PL.view.invalidate(); PL.emit("preview"); }
    PL.dialog({
      title: title, ok: t("btn.apply"), body: body, wide: kind === "fx", extra: [cmpB],
      onOk: function () {
        done();
        if (isL) { if (LX().active(p)) ops().applyLens(tg, p, title); }
        else if (isF) ops().applyFilter(tg, kind, p, title);
        else ops().applyAdjust(tg, kind === "looks" ? "preset" : kind, p, title);
      },
      onCancel: done
    });
    if (isF || isL || kind === "cube") preview();
  }
  function LX() { return window.PhotoLab.lens; }
  function lensDialog() {
    PL.lensLoad().then(function () { adjustDialog("lensfix"); }, function () { PL.toast(t("msg.failed")); });
  }
  function quickFilter(kind) {
    var tg = ops().filterTarget();
    if (tg) ops().applyFilter(tg, kind, {}, t("fk." + kind));
  }
  function histogram(img) {
    var h = PL.A.histogram(img), c = PL.view.canvas(256, 60), g = c.getContext("2d"), mx = 1;
    for (var i = 0; i < 256; i++) mx = Math.max(mx, h[i]);
    g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--text-dim") || "#999";
    for (var j = 0; j < 256; j++) { var v = Math.round(h[j] / mx * 60); g.fillRect(j, 60 - v, 1, v); }
    c.className = "histo";
    return c;
  }

  // ---------- Before / after + scopes (PL-CMP) ----------
  // A button that turns before / after on and off and shows its state.
  var cmpButtons = [];
  function compareToggle(cls, label) {
    var b = el("button", cls, label);
    b.type = "button";
    b.setAttribute("aria-pressed", PL.view.compare() ? "true" : "false");
    b.addEventListener("click", function () { toggleCompare(); });
    cmpButtons = cmpButtons.filter(function (x) { return x.isConnected; });
    cmpButtons.push(b);
    return b;
  }
  function toggleCompare() {
    if (!st.doc) return;
    var on = !PL.view.compare();
    PL.view.setCompare(on);
    PL.live(t(on ? "live.cmpOn" : "live.cmpOff"));
  }
  PL.compareLive = function () { return adjPreview ? basePreview : null; };

  // The histogram (red, green, blue added up, brightness as a line)
  // and the vectorscope, drawn on dark ground in both themes.
  var SCOPE_BG = "#111111";
  function drawHisto(c, hs) {
    var g = c.getContext("2d"), w = c.width, h = c.height, mx = 1;
    g.globalCompositeOperation = "source-over";
    g.fillStyle = SCOPE_BG; g.fillRect(0, 0, w, h);
    if (!hs || !hs.n) return;
    // the tallest bin but the two ends (pure black / white) sets the scale
    ["r", "g", "b", "l"].forEach(function (k) { for (var i = 1; i < 255; i++) mx = Math.max(mx, hs[k][i]); });
    var sx = w / 256;
    g.globalCompositeOperation = "lighter";
    [["r", "rgba(230,60,60,0.85)"], ["g", "rgba(60,200,80,0.85)"], ["b", "rgba(70,110,255,0.85)"]].forEach(function (ch) {
      g.fillStyle = ch[1];
      g.beginPath(); g.moveTo(0, h);
      for (var i = 0; i < 256; i++) g.lineTo(i * sx, h - Math.min(1, hs[ch[0]][i] / mx) * (h - 2));
      g.lineTo(w, h); g.closePath(); g.fill();
    });
    g.globalCompositeOperation = "source-over";
    g.strokeStyle = "rgba(235,235,235,0.9)"; g.lineWidth = 1;
    g.beginPath();
    for (var j = 0; j < 256; j++) { var y = h - Math.min(1, hs.l[j] / mx) * (h - 2); if (j) g.lineTo(j * sx, y); else g.moveTo(0, y); }
    g.stroke();
  }
  function drawVec(c, v, gain) {
    var g = c.getContext("2d"), N = c.width, n = v ? v.n : 0;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = SCOPE_BG; g.fillRect(0, 0, N, N);
    if (v && v.max) {
      var im = g.createImageData(n, n), d = im.data, lm = Math.log(1 + v.max), m = n - 1;
      for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) {
        var cnt = v.bins[y * n + x];
        if (!cnt) continue;
        var cb = (x / m - 0.5) / gain, cr = (0.5 - y / m) / gain, L = 0.62;
        var R = L + 1.5748 * cr, B = L + 1.8556 * cb, G = (L - 0.2126 * R - 0.0722 * B) / 0.7152;
        var k = 0.35 + 0.65 * Math.log(1 + cnt) / lm, i = (y * n + x) * 4;
        d[i] = Math.max(0, Math.min(255, (R * 0.6 + 0.4) * 255 * k));
        d[i + 1] = Math.max(0, Math.min(255, (G * 0.6 + 0.4) * 255 * k));
        d[i + 2] = Math.max(0, Math.min(255, (B * 0.6 + 0.4) * 255 * k));
        d[i + 3] = 255;
      }
      var tmp = PL.view.canvas(n, n);
      tmp.getContext("2d").putImageData(im, 0, 0);
      g.imageSmoothingEnabled = false;
      g.drawImage(tmp, 0, 0, N, N);
    }
    // graticule: rings, cross, the skin-tone line and the six colours
    var cx = N / 2, R0 = N / 2 - 1, s = N - 1;
    g.strokeStyle = "rgba(200,200,200,0.35)"; g.lineWidth = 1;
    [0.25, 0.5, 0.75, 1].forEach(function (f) { g.beginPath(); g.arc(cx, cx, R0 * f, 0, Math.PI * 2); g.stroke(); });
    g.beginPath(); g.moveTo(cx, 0); g.lineTo(cx, N); g.moveTo(0, cx); g.lineTo(N, cx); g.stroke();
    var a = PL.A.SKIN_DEG * Math.PI / 180;
    g.strokeStyle = "rgba(240,190,150,0.7)"; g.setLineDash([4, 3]);
    g.beginPath(); g.moveTo(cx, cx); g.lineTo(cx + Math.cos(a) * R0, cx - Math.sin(a) * R0); g.stroke();
    g.setLineDash([]);
    g.font = "600 10px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    PL.A.TARGETS.forEach(function (T0) {
      var px = (T0.cb * gain + 0.5) * s, py = (0.5 - T0.cr * gain) * s;
      if (px < -4 || py < -4 || px > N + 4 || py > N + 4) return;   // ×2 pushes them out
      g.strokeStyle = "rgb(" + T0.rgb.join(",") + ")";
      g.strokeRect(px - 5, py - 5, 10, 10);
      if (N < 160) return;                                           // no letters on the small one
      var ox = px - cx, oy = py - cx, l = Math.hypot(ox, oy) || 1;    // the letter inside its box
      g.fillStyle = "rgba(235,235,235,0.85)";
      g.fillText(T0.id.toUpperCase(), px - ox / l * 14, py - oy / l * 14);
    });
  }
  function leanText(v) {
    var ln = PL.A.leanOf(v);
    if (ln.id === "none") return t("sc.neutral");
    return t("sc.lean", { c: t("sc.c." + ln.id) }) + (ln.skin ? " " + t("sc.skin") : "");
  }
  // Levels: the histogram (as before) and a small vectorscope beside it.
  function dialogScopes(img) {
    var row = el("div", "dlg-scopes"), h = histogram(img), vc = PL.view.canvas(72, 72);
    vc.className = "vec-mini"; vc.setAttribute("role", "img");
    row.appendChild(h); row.appendChild(vc);
    function draw(im) {
      var hh = PL.A.histogram(im), g = h.getContext("2d"), mx = 1;
      for (var i = 0; i < 256; i++) mx = Math.max(mx, hh[i]);
      g.clearRect(0, 0, 256, 60);
      g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--text-dim") || "#999";
      for (var j = 0; j < 256; j++) { var vv = Math.round(hh[j] / mx * 60); g.fillRect(j, 60 - vv, 1, vv); }
      var v = PL.A.vectorscope(im, 72);
      drawVec(vc, v, 1);
      vc.setAttribute("aria-label", t("sc.vecAria") + " " + leanText(v));
    }
    draw(img);
    return { node: row, draw: draw };
  }

  // The Scopes tab: the whole picture as it looks (with a dialog's
  // preview), at most 360 px long, redrawn 200 ms after a change while
  // the tab is showing. Nothing is stored.
  var scopeTimer = null, vecGain = 1;
  function scopesShowing() { return document.body.classList.contains("side-open") && pr().panel === "scopes"; }
  function scopesSoon() { if (!scopesShowing()) return; clearTimeout(scopeTimer); scopeTimer = setTimeout(renderScopes, 200); }
  function renderScopes() {
    clearTimeout(scopeTimer);
    var hc = $("sc-histo"), vc = $("sc-vec"), note = $("sc-note");
    if (!st.doc) { drawHisto(hc, null); drawVec(vc, null, vecGain); note.textContent = t("sc.empty"); return; }
    var d = st.doc, k = Math.min(1, 360 / Math.max(d.w, d.h));
    var c = PL.view.flatten(null, k, null, PL.tools && PL.tools.preview), g = c.getContext("2d");
    var im = g.getImageData(0, 0, c.width, c.height);
    c.width = c.height = 0;
    var img = { w: im.width, h: im.height, data: im.data };
    var hs = PL.A.histograms(img), v = PL.A.vectorscope(img, 120, vecGain);
    drawHisto(hc, hs); drawVec(vc, v, vecGain);
    var lt = leanText(v);
    note.textContent = lt;
    hc.setAttribute("aria-label", t("sc.histoAria"));
    vc.setAttribute("aria-label", t("sc.vecAria") + " " + lt);
  }
  // The adjustment preview replaces the target area while the dialog is open.
  var basePreview = null;
  function hookPreview() {
    basePreview = PL.tools.preview;
    PL.tools.preview = function (L, g) {
      if (adjPreview && adjPreview.cv && adjPreview.L === L) {
        PL.view.drawLayer(g, L, null);
        g.save();
        g.clearRect(adjPreview.r.x, adjPreview.r.y, adjPreview.r.w, adjPreview.r.h);
        // a smaller preview (Lens correction) is drawn at the area's size
        g.drawImage(adjPreview.cv, adjPreview.r.x, adjPreview.r.y, adjPreview.r.w, adjPreview.r.h);
        g.restore();
        return true;
      }
      return basePreview(L, g);
    };
  }

  // ---------- Adjustment layers + layer styles ----------
  // Labels of the C.ADJ / C.FX_SPEC parameters.
  var PARAM_LABEL = {
    levels: { ib: "adj.inBlack", iw: "adj.inWhite", g: "adj.gamma", ob: "adj.outBlack", ow: "adj.outWhite" },
    curves: { s: "adj.shadows", m: "adj.mids", h: "adj.highs" },
    hsl: { h: "adj.hue", s: "adj.sat", l: "adj.light" },
    balance: { r: "adj.cr", g: "adj.mg", b: "adj.yb" },
    bc: { b: "adj.bright", c: "adj.contrast" },
    photo: { c: "f.color", d: "adj.density" },
    gradmap: { c0: "adj.dark", c1: "adj.lightCol" },
    threshold: { t: "adj.threshold" },
    posterize: { n: "adj.levels" },
    fx: { c: "f.color", op: "f.opacity", a: "flt.angle", d: "flt.distance", s: "fx.size", w: "fx.width" }
  };
  // Controls for a parameter list; p is changed in place, then onChange().
  function paramControls(spec, labels, p, onChange) {
    return spec.map(function (q) {
      var key = q[0], label = t(labels[key]);
      if (q[1] === "c") {
        var c = el("input"); c.type = "color"; c.value = p[key];
        c.addEventListener("input", function () { p[key] = c.value; onChange(); });
        return field(label, c);
      }
      if (key === "g") {                                   // gamma ×100 on a whole-number slider
        return range(label, Math.round(p.g * 100), 10, 999, function (x) { p.g = x / 100; onChange(); });
      }
      return range(label, p[key], q[1], q[2], function (x) { p[key] = x; onChange(); });
    });
  }
  // L: edit that adjustment layer; null: make a new one (one undo
  // step), which Cancel takes back.
  function adjLayerDialog(L) {
    if (!st.doc) return;
    var isNew = !L;
    if (isNew) { L = ops().newAdjLayer("levels"); if (!L) return; L = PL.layer(); }
    var orig = JSON.parse(JSON.stringify(L.aj)), cur = JSON.parse(JSON.stringify(L.aj));
    var type = select(C.ADJ_IDS.map(function (id) { return [id, t("adjk." + id)]; }), cur.id);
    var box = el("div", "adj-params");
    function live() { L.aj = C.normAdj(cur); PL.view.invalidate(); }
    function build() {
      box.innerHTML = "";
      paramControls(C.ADJ[cur.id], PARAM_LABEL[cur.id] || {}, cur.p, live).forEach(function (n) { box.appendChild(n); });
    }
    type.addEventListener("change", function () { cur = C.normAdj({ id: type.value }); build(); live(); });
    build();
    PL.dialog({
      title: t("dlg.adj"), ok: t(isNew ? "btn.add" : "btn.save"),
      body: [field(t("f.adjType"), type), box, hint(t("hint.adjLayer"))],
      onOk: function () {
        L.aj = orig;
        var n = C.normAdj(cur);
        // A new layer is made again with its final type: one undo step.
        if (isNew) { PL.undo(); ops().newAdjLayer(n.id, n.p); }
        else ops().setAdj(L, n);
      },
      onCancel: function () {
        L.aj = orig; PL.view.invalidate();
        if (isNew) PL.undo();
      }
    });
  }
  function fxDialog(L) {
    if (L.k === "adj") { PL.toast(t("msg.fxAdj")); return; }
    if (L.lock) { PL.toast(t("msg.locked")); return; }
    var orig = L.fx ? JSON.parse(JSON.stringify(L.fx)) : null;
    var on = {}, vals = {};
    C.FX_IDS.forEach(function (k) {
      on[k] = !!(orig && orig[k]);
      vals[k] = C.normFx((function () { var o = {}; o[k] = orig && orig[k] || {}; return o; })())[k];
    });
    function current() {
      var o = {};
      C.FX_IDS.forEach(function (k) { if (on[k]) o[k] = vals[k]; });
      return C.normFx(o);
    }
    function live() { var n = current(); if (n) L.fx = n; else delete L.fx; PL.view.invalidate(); }
    var body = C.FX_IDS.map(function (k) {
      var sec = el("fieldset", "fx-sec");
      var head = check(t("fx." + k), on[k]);
      head.classList.add("fx-head");
      var inner = el("div", "fx-params");
      paramControls(C.FX_SPEC[k], PARAM_LABEL.fx, vals[k], function () {
        if (!on[k]) { on[k] = true; head.input.checked = true; }
        live();
      }).forEach(function (n) { inner.appendChild(n); });
      inner.hidden = !on[k];
      head.input.addEventListener("change", function () { on[k] = head.input.checked; inner.hidden = !on[k]; live(); });
      sec.appendChild(head); sec.appendChild(inner);
      return sec;
    });
    body.push(hint(t("hint.fx")));
    PL.dialog({
      title: t("dlg.fx"), ok: t("btn.apply"), body: body, wide: true,
      onOk: function () {
        var n = current();
        if (orig) L.fx = orig; else delete L.fx;
        ops().setFx(L, n);
      },
      onCancel: function () { if (orig) L.fx = orig; else delete L.fx; PL.view.invalidate(); }
    });
  }
  PL.panels.adjLayerDialog = adjLayerDialog;
  PL.panels.fxDialog = fxDialog;

  // ---------- 2D: view prefs, guides, selections ----------
  function togglePref(k) { pr()[k] = !pr()[k]; PL.savePrefs(); PL.view.schedule(); }
  function guideDialog() {
    var axis = select([["y", t("guide.h")], ["x", t("guide.v")]], "y");
    var pos = numIn(Math.round(st.doc.h / 2), -8192, 16384);
    axis.addEventListener("change", function () { pos.value = Math.round((axis.value === "x" ? st.doc.w : st.doc.h) / 2); });
    PL.dialog({ title: t("dlg.newGuide"), ok: t("btn.add"), body: [field(t("f.orientation"), axis), field(t("f.positionPx"), pos)],
      onOk: function () {
        var v = Math.round(+pos.value);
        if (!(v >= -8192 && v <= 16384)) { PL.toast(t("msg.badNumber")); return false; }
        ops().newGuide(axis.value, v);
      } });
  }
  // Select › Colour range: the pixels near a colour (starts with the
  // foreground colour; the eyedropper sets it), live selection preview.
  function colorRangeDialog() {
    var L = PL.layer(), d = st.doc;
    var c = el("input"); c.type = "color"; c.value = st.fg;
    var all = check(t("f.allLayers"), !L || L.k !== "raster");
    var fuzz = 40, before = st.sel, img = null, timer = null;
    function source() {
      if (all.input.checked || !L || L.k !== "raster") {
        var cv = PL.view.flatten(null, 1), px = cv.getContext("2d").getImageData(0, 0, d.w, d.h).data;
        cv.width = 0;
        return { w: d.w, h: d.h, data: px };
      }
      return PL.T.readRect(PL.surface(L.id), -L.x, -L.y, d.w, d.h);
    }
    function preview() {
      clearTimeout(timer);
      timer = setTimeout(function () {
        if (!img) img = source();
        var m = PL.S.colorRange(img, PL.P.rgbOf(c.value), fuzz);
        st.sel = PL.S.isEmpty(m) ? null : m; PL.view.selChanged();
      }, 80);
    }
    c.addEventListener("input", preview);
    all.input.addEventListener("change", function () { img = null; preview(); });
    var fz = range(t("f.fuzziness"), fuzz, 0, 200, function (x) { fuzz = x; preview(); });
    PL.dialog({ title: t("dlg.colorRange"), ok: t("btn.ok"), body: [field(t("f.color"), c), fz, all, hint(t("hint.colorRange"))],
      onOk: function () {
        clearTimeout(timer);
        if (!img) img = source();
        var m = PL.S.colorRange(img, PL.P.rgbOf(c.value), fuzz);
        st.sel = before;
        PL.setSel(m, t("step.colorRange"));
        if (!st.sel) { PL.view.selChanged(); PL.toast(t("msg.selNothing")); }
      },
      onCancel: function () { clearTimeout(timer); st.sel = before; PL.view.selChanged(); } });
    preview();
  }
  // ---------- Liquify (wave PS-5) ----------
  // Photoshop's Filter › Liquify on the active raster layer, inside
  // the canvas: brushes bend a displacement field (photolab/warp.js)
  // seen live on a preview; OK applies it to the full picture.
  function liquifyDialog() {
    var L = PL.layer(), d = st.doc, W = window.PhotoLab.warp;
    if (!L) { PL.toast(t("msg.noLayer")); return; }
    if (L.lock) { PL.toast(t("msg.locked")); return; }
    if (L.k !== "raster") { PL.toast(t("msg.notRaster")); return; }
    if (!PL.T.contentBounds(PL.surface(L.id))) { PL.toast(t("msg.emptyLayer")); return; }
    var img = PL.T.readRect(PL.surface(L.id), -L.x, -L.y, d.w, d.h);
    var ps = Math.min(1, 560 / Math.max(d.w, d.h));
    var pw = Math.max(1, Math.round(d.w * ps)), ph = Math.max(1, Math.round(d.h * ps));
    var full = PL.view.canvas(d.w, d.h);
    full.getContext("2d").putImageData(new ImageData(img.data, d.w, d.h), 0, 0);
    var small = PL.view.canvas(pw, ph), sg = small.getContext("2d");
    sg.imageSmoothingQuality = "high";
    sg.drawImage(full, 0, 0, pw, ph);
    full.width = full.height = 0;
    var pimg = { w: pw, h: ph, data: sg.getImageData(0, 0, pw, ph).data };
    var out = { w: pw, h: ph, data: new Uint8ClampedArray(pimg.data) };
    var fld = W.field(d.w, d.h);
    var o = pr().liquify = Object.assign({ tool: "push", size: Math.max(20, Math.round(Math.max(d.w, d.h) / 12)), pressure: 50 }, pr().liquify || {});
    var cv = el("canvas", "lq-cv"); cv.width = pw; cv.height = ph;
    cv.style.width = Math.round(560 * d.w / Math.max(d.w, d.h)) + "px";     // a small picture shows large too
    var g = cv.getContext("2d");
    function show(rect) {
      W.liquify(pimg, fld, out, rect);
      var id = new ImageData(out.data, pw, ph);
      if (rect) g.putImageData(id, 0, 0, rect.x, rect.y, rect.w, rect.h); else g.putImageData(id, 0, 0);
    }
    var tools = ["push", "twirlCw", "twirlCcw", "pucker", "bloat", "reconstruct"];
    var tsel = select(tools.map(function (k) { return [k, t("lq." + k)]; }), o.tool);
    tsel.addEventListener("change", function () { o.tool = tsel.value; PL.savePrefs(); });
    var maxSize = Math.max(50, Math.round(Math.max(d.w, d.h) / 2));
    o.size = Math.min(o.size, maxSize);
    var size = range(t("f.size"), o.size, 5, maxSize, function (v) { o.size = v; PL.savePrefs(); });
    var pres = range(t("f.pressure"), o.pressure, 1, 100, function (v) { o.pressure = v; PL.savePrefs(); });
    var last = null, timer = null, ptr = null;
    function toImg(e) {
      var b = cv.getBoundingClientRect();
      return { x: (e.clientX - b.left) / b.width * d.w, y: (e.clientY - b.top) / b.height * d.h };
    }
    function stamp(p, vx, vy) {
      var k = o.tool, s = o.pressure / 100, tool = k;
      if (k === "twirlCw" || k === "twirlCcw") { tool = "twirl"; if (k === "twirlCcw") s = -s; }
      var r = W.dab(fld, tool, p.x, p.y, o.size / 2, s, vx || 0, vy || 0);
      if (!r) return;
      var x0 = Math.floor(r.x / fld.k * ps) - 2, y0 = Math.floor(r.y / fld.k * ps) - 2;
      show({ x: Math.max(0, x0), y: Math.max(0, y0), w: Math.ceil(r.w / fld.k * ps) + 4, h: Math.ceil(r.h / fld.k * ps) + 4 });
    }
    function still() {                               // twirl, pucker and bloat go on while the brush rests
      clearTimeout(timer);
      if (!last || o.tool === "push") return;
      timer = setTimeout(function () { if (last) { stamp(last); still(); } }, 60);
    }
    cv.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      ptr = e.pointerId;
      try { cv.setPointerCapture(e.pointerId); } catch (x) {}
      last = toImg(e);
      if (o.tool !== "push") stamp(last);
      still();
    });
    cv.addEventListener("pointermove", function (e) {
      if (!last || e.pointerId !== ptr) return;
      var p = toImg(e), dx = p.x - last.x, dy = p.y - last.y, step = Math.max(1, o.size / 8), n = Math.ceil(Math.hypot(dx, dy) / step);
      for (var i = 1; i <= n; i++) {
        var q = { x: last.x + dx * i / n, y: last.y + dy * i / n };
        stamp(q, dx / n, dy / n);
      }
      if (n) last = p;
      still();
    });
    function stop() { last = null; ptr = null; clearTimeout(timer); }
    cv.addEventListener("pointerup", stop);
    cv.addEventListener("pointercancel", stop);
    var restore = el("button", "btn ghost", t("btn.restoreAll")); restore.type = "button";
    restore.addEventListener("click", function () { fld.dx.fill(0); fld.dy.fill(0); show(null); });
    PL.dialog({ title: t("dlg.liquify"), wide: true, ok: t("btn.ok"), extra: [restore],
      body: [field(t("f.lqTool"), tsel), size, pres, cv, hint(t("hint.liquify"))],
      onOk: function () {
        stop();
        if (!W.moved(fld)) return;
        PL.busy(true);
        PL.job("liquify", { img: img, field: fld }).then(function (res) {
          PL.busy(false);
          PL.docChange(t("step.liquify"), function () {
            PL.T.writeRect(PL.surface(L.id), -L.x, -L.y, res);
          }, [L.id]);
        }, function () { PL.busy(false); PL.toast(t("msg.failed")); });
      },
      onCancel: stop });
    show(null);
  }
  function saveSelDialog() {
    var n = textIn(t("sel.default") + " " + ((st.doc.sels || []).length + 1));
    PL.dialog({ title: t("dlg.saveSel"), ok: t("btn.save"), body: [field(t("f.name"), n)], onOk: function () { ops().saveSelection(n.value); } });
  }
  function loadSelDialog() {
    var mode = select([["replace", t("sel.replace")], ["add", t("sel.add")], ["sub", t("sel.sub")], ["and", t("sel.and")]], "replace");
    var list = el("div", "selsave-list"), dlg = null;
    (st.doc.sels || []).forEach(function (v) {
      var row = el("div", "selsave-row");
      var b = el("button", "chip", v.name); b.type = "button";
      b.addEventListener("click", function () { ops().loadSelection(v.id, mode.value); dlg.close("ok"); });
      var del = el("button", "icon-btn small"); del.type = "button"; del.innerHTML = ICON.del;
      PL.setLabel(del, t("btn.deleteSel", { name: v.name }));
      del.addEventListener("click", function () { ops().deleteSavedSelection(v.id); row.remove(); if (!list.children.length) dlg.close("ok"); });
      row.appendChild(b); row.appendChild(del); list.appendChild(row);
    });
    dlg = PL.dialog({ title: t("dlg.loadSel"), ok: null, body: [field(t("f.selMode"), mode), list] });
  }

  // ---------- Menus ----------
  function has() { return !!st.doc; }
  // ---------- LIVE-TEXT: Image › Copy text from picture ----------
  // The picture as it looks (all visible layers) or the selection's
  // box of it, read on this device by ../ocrkit.js (loaded on first use)
  // and shown in the kit's own stage over the editor.
  var OCR_V = (function () {
    var m = ((document.currentScript && document.currentScript.src) || "").match(/[?&]v=([^&#]+)/);
    return m ? "?v=" + m[1] : "";
  })();
  var ocrP = null;
  function ocrKit() {
    if (window.OrosOcr) return Promise.resolve(window.OrosOcr);
    if (ocrP) return ocrP;
    ocrP = new Promise(function (res, rej) {
      var s = document.createElement("script");
      s.src = "../ocrkit.js" + OCR_V;
      s.onload = function () { window.OrosOcr ? res(window.OrosOcr) : rej(new Error("ocr")); };
      s.onerror = function () { ocrP = null; s.remove(); rej(new Error("ocr")); };
      document.head.appendChild(s);
    });
    return ocrP;
  }
  function copyTextOfPicture() {
    var d = st.doc;
    if (!d) return;
    var r = st.sel && PL.S ? PL.S.bounds(st.sel) : null;      // an empty selection reads the whole picture
    var bw = r ? r.w : d.w, bh = r ? r.h : d.h;
    var c = PL.view.flatten(r, Math.min(1, 2400 / Math.max(1, bw, bh)));
    ocrKit().then(function (K) {
      return K.open({ canvas: c, title: C.cleanName(d.name) || "" });
    }).then(null, function () { PL.toast(t("msg.ocrFail")); });
  }
  // LOCAL-TOOLS (image tools study P10, Chris 2026-12-21): the picture
  // as it looks now, to a program on this computer through orOS Bridge
  // (closed list, ../localtools.js). Results go to Pictures; a picture
  // enlarged 4x opens as a new picture. Each job names its way in Photo Lab.
  function localToolsHere() { return !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || ""); }
  function localTools() {
    var d = st.doc;
    if (!d) return;
    function lib() {
      if (window.OrosLocalTools) return Promise.resolve(window.OrosLocalTools);
      return new Promise(function (ok, fail) {
        var sc = document.createElement("script");
        sc.src = "../localtools.js";
        sc.onload = function () { if (window.OrosLocalTools) ok(window.OrosLocalTools); else fail(new Error("load")); };
        sc.onerror = function () { fail(new Error("load")); };
        document.head.appendChild(sc);
      });
    }
    PL.busy(true);
    Promise.all([lib(), PL.io.renderOut("png", 1, 1)]).then(function (r) {
      PL.busy(false);
      var LT = r[0], blob = r[1];
      if (!blob) { PL.toast(t("msg.exportFail")); return; }
      var name = PL.io.fileName("png");
      return LT.dialog({
        doc: document, lang: PL.LANG, files: [{ name: name, blob: blob }],
        only: ["image-cmyk", "image-convert", "upscale-gpu", "meta-read"],
        save: function (nm, b) {
          if (/ \(4x\)\.png$/.test(nm)) {
            return PL.io.openPictureFile(new File([b], nm, { type: "image/png" }), false);
          }
          return PL.io.saveToPictures(b, nm);
        },
        inside: function (key) {
          if (key === "upscale") PL.enlargeTool().then(function (E) { E.open(); }, function () {});
          else if (key === "meta") metaDialog();
          else exportDialog(false);
        },
        guide: function (id) {
          try { window.parent.document.dispatchEvent(new window.parent.CustomEvent("oros-help-open", { detail: "t/tool-" + id })); } catch (e) {}
        }
      });
    }, function () { PL.busy(false); PL.toast(t("msg.exportFail")); });
  }
  function hasSel() { return !!st.sel; }
  function hasMask() { var L = st.doc && PL.layer(); return !!(L && L.mk); }
  // Browsers keep Ctrl+N, Ctrl+T and Ctrl+Shift+N, so New, Free
  // transform and New layer use Alt instead.
  var MENUS = [
    { id: "file", items: [
      { id: "new", k: "Alt+N", run: newDialog },
      { id: "open", k: "Ctrl+O", run: function () { PL.io.openPicture(false); } },
      { id: "openFolder", run: function () { PL.io.openPackageFolder(); }, on: function () { return PL.io.canPackage(); } },
      { id: "place", run: function () { PL.io.openPicture(true); }, on: has },
      { id: "projects", run: function () { PL.closeProject(); } , on: has },
      "-",
      { id: "rename", run: renameDialog, on: has },
      { id: "meta", run: metaDialog, on: has },
      { id: "localTools", run: localTools, on: function () { return has() && localToolsHere(); } },
      { id: "export", k: "Ctrl+Shift+S", run: function () { exportDialog(false); }, on: has },
      { id: "exportOros", run: function () { PL.io.exportImage("oros"); }, on: function () { return has() && PL.io.canPackage(); } },
      { id: "toPictures", run: function () { exportDialog(true); }, on: has },
      { id: "batch", run: function () { PL.batch.open(); } },
      { id: "merge", run: function () { PL.mergeLoad().then(function (M) { M.open(); }, function () { PL.toast(t("msg.failed")); }); } },
      { id: "pano", run: function () { PL.mergeLoad().then(function (M) { M.open("pano"); }, function () { PL.toast(t("msg.failed")); }); } },
      { id: "tether", run: function () { PL.tetherLoad().then(function (T) { T.open(); }, function () { PL.toast(t("msg.failed")); }); } },
      { id: "recipes", run: function () { PL.recipes.open(); }, on: function () { return !!PL.recipes; } },
      { id: "wallpaper", run: function () { PL.io.setWallpaper(); }, on: function () { return has() && PL.io.canWallpaper(); } },
      { id: "sendTo", run: function () { PL.io.sendTo(); }, on: function () { return has() && PL.io.canSend(); } },
      { id: "share", run: function () { PL.io.sendToSomeone(); }, on: function () { return has() && PL.io.canShare(); } }
    ] },
    { id: "edit", items: [
      { id: "undo", k: "Ctrl+Z", run: function () { PL.undo(); }, on: function () { return st.hist.canUndo(); } },
      { id: "redo", k: "Ctrl+Shift+Z", run: function () { PL.redo(); }, on: function () { return st.hist.canRedo(); } },
      "-",
      { id: "cut", k: "Ctrl+X", run: function () { ops().copy(true); }, on: has },
      { id: "copy", k: "Ctrl+C", run: function () { ops().copy(false); }, on: has },
      { id: "paste", k: "Ctrl+V", run: function () { PL.io.pasteFromMenu(); } },
      { id: "clear", k: "Delete", run: function () { ops().clearSel(); }, on: hasSel },
      { id: "fill", run: function () { ops().fillSel(st.fg); }, on: has },
      "-",
      { id: "transform", k: "Alt+T", run: function () { PL.tools.startTransform(); }, on: has },
      { id: "tfSkew", run: function () { PL.tools.startTransform("skew"); }, on: has },
      { id: "tfDistort", run: function () { PL.tools.startTransform("distort"); }, on: has },
      { id: "tfPerspective", run: function () { PL.tools.startTransform("perspective"); }, on: has },
      { id: "tfWarp", run: function () { PL.tools.startTransform("warp"); }, on: has }
    ] },
    { id: "image", items: [
      { id: "resize", k: "Ctrl+Alt+I", run: resizeDialog, on: has },
      { id: "canvas", k: "Ctrl+Alt+C", run: canvasDialog, on: has },
      { id: "enlarge", run: function () { PL.enlargeTool().then(function (E) { E.open(); }, function () { PL.toast(t("msg.upFail", { why: t("subject.noLoader") })); }); }, on: has },
      { id: "aiPicture", run: aiPictureDialog, on: has, ai: true },
      { id: "aiFill", run: aiFillDialog, on: hasSel, ai: true },
      { id: "aiExpand", run: aiExpandDialog, on: has, ai: true },
      "-",
      { id: "rotCw", run: function () { ops().rotateImage(1); }, on: has },
      { id: "rotCcw", run: function () { ops().rotateImage(3); }, on: has },
      { id: "rot180", run: function () { ops().rotateImage(2); }, on: has },
      { id: "rotAny", run: rotateDialog, on: has },
      { id: "flipH", run: function () { ops().flipImage(true); }, on: has },
      { id: "flipV", run: function () { ops().flipImage(false); }, on: has },
      "-",
      { id: "cropSel", run: function () { ops().cropToSel(); }, on: hasSel },
      { id: "trim", run: function () { ops().trim(); }, on: has },
      "-",
      { id: "ocrText", run: copyTextOfPicture, on: has }
    ] },
    { id: "layer", items: [
      { id: "newLayer", k: "Alt+Shift+N", run: function () { ops().newLayer(); }, on: has },
      { id: "duplicate", run: function () { ops().duplicate(); }, on: has },
      { id: "viaCopy", k: "Ctrl+J", run: function () { ops().viaCopy(false); }, on: has },
      { id: "viaCut", k: "Ctrl+Shift+J", run: function () { ops().viaCopy(true); }, on: hasSel },
      { id: "deleteLayer", run: function () { if (st.group) ops().deleteGroup(st.group); else ops().remove(); }, on: has },
      { id: "groupLayer", k: "Ctrl+G", run: function () { ops().groupLayer(); }, on: has },
      { id: "ungroup", k: "Ctrl+Shift+G", run: function () { var L = PL.layer(); ops().ungroup(st.group || (L && L.g)); }, on: function () { var L = st.doc && PL.layer(); return !!(st.group || (L && L.g)); } },
      "-",
      { id: "layerFlipH", run: function () { ops().layerFlip(true); }, on: has },
      { id: "layerFlipV", run: function () { ops().layerFlip(false); }, on: has },
      { id: "layerRotCw", run: function () { ops().layerRotate(1); }, on: has },
      { id: "layerRotCcw", run: function () { ops().layerRotate(3); }, on: has },
      { id: "rasterize", run: function () { var L = PL.layer(); if (L && L.k !== "raster") ops().rasterize(L); else PL.toast(t("msg.alreadyRaster")); }, on: has },
      "-",
      { id: "newAdj", run: function () { adjLayerDialog(null); }, on: has },
      { id: "layerStyle", run: function () { var L = PL.layer(); if (L) fxDialog(L); }, on: has },
      { id: "removeBg", run: function () { PL.subject.run("remove"); }, on: has },
      { id: "addMask", run: function () { ops().addMask(false); }, on: has },
      { id: "maskSel", run: function () { ops().addMask(true); }, on: hasSel },
      { id: "editMask", k: "Ctrl+\\", run: function () { ops().editMask(); }, on: hasMask },
      { id: "toggleMask", run: function () { ops().toggleMask(); }, on: hasMask },
      { id: "applyMask", run: function () { ops().applyMask(); }, on: hasMask },
      { id: "deleteMask", run: function () { ops().deleteMask(); }, on: hasMask },
      "-",
      { id: "mergeDown", k: "Ctrl+E", run: function () { ops().mergeDown(); }, on: has },
      { id: "flatten", run: function () { ops().flatten(); }, on: has }
    ] },
    { id: "select", items: [
      { id: "selectAll", k: "Ctrl+A", run: function () { ops().selectAll(); }, on: has },
      { id: "deselect", k: "Ctrl+D", run: function () { ops().deselect(); }, on: hasSel },
      { id: "invertSel", k: "Ctrl+Shift+I", run: function () { ops().invertSel(); }, on: hasSel },
      { id: "selSubject", run: function () { PL.subject.run("select"); }, on: has },
      { id: "selDepth", run: function () { PL.subject.runPortrait("select"); }, on: has },
      { id: "selFaces", run: function () { facesRun("select"); }, on: has },
      { id: "selSmart", run: function () { PL.setTool("smart"); }, on: has },
      { id: "selLayer", run: function () { ops().selectLayerPixels(); }, on: has },
      { id: "colorRange", run: colorRangeDialog, on: has },
      { id: "saveSel", run: saveSelDialog, on: hasSel },
      { id: "loadSel", run: loadSelDialog, on: function () { return has() && !!st.doc.sels; } },
      "-",
      { id: "feather", run: function () { numberDialog(t("dlg.feather"), t("f.radius"), 10, 1, 250, ops().featherSel); }, on: hasSel },
      { id: "grow", run: function () { numberDialog(t("dlg.grow"), t("f.pixels"), 5, 1, 100, ops().growSel); }, on: hasSel },
      { id: "shrink", run: function () { numberDialog(t("dlg.shrink"), t("f.pixels"), 5, 1, 100, function (n) { ops().growSel(-n); }); }, on: hasSel }
    ] },
    { id: "adjust", items: [
      { id: "adjFx", run: function () { adjustDialog("fx"); }, on: has },
      { id: "adjLooks", run: function () { adjustDialog("looks"); }, on: has },
      { id: "adjCube", run: function () { PL.io.openCube(); }, on: has },
      { id: "adjHsl", k: "Ctrl+U", run: function () { adjustDialog("hsl"); }, on: has },
      { id: "adjLevels", k: "Ctrl+L", run: function () { adjustDialog("levels"); }, on: has },
      { id: "adjLr", run: function () { PL.io.openLrPreset(); }, on: has },
      "-",
      { id: "adjInvert", k: "Ctrl+I", run: function () { ops().quickAdjust("invert", {}, t("menu.adjInvert")); }, on: has },
      { id: "adjGray", k: "Ctrl+Shift+U", run: function () { ops().quickAdjust("gray", {}, t("menu.adjGray")); }, on: has },
      { id: "adjThreshold", run: function () { adjustDialog("threshold"); }, on: has },
      { id: "adjPosterize", run: function () { adjustDialog("posterize"); }, on: has }
    ] },
    { id: "filter", items: [
      { id: "liquify", k: "Ctrl+Shift+X", run: liquifyDialog, on: has },
      { id: "fLensFix", run: lensDialog, on: has },
      "-",
      { id: "fGauss", run: function () { adjustDialog("gauss"); }, on: has },
      { id: "fMotion", run: function () { adjustDialog("motion"); }, on: has },
      { id: "fLens", run: function () { adjustDialog("lens"); }, on: has },
      { id: "fPortrait", run: function () { PL.subject.runPortrait("blur"); }, on: has },
      "-",
      { id: "fUnsharp", run: function () { adjustDialog("unsharp"); }, on: has },
      "-",
      { id: "fDenoise", run: function () { adjustDialog("denoise"); }, on: has },
      { id: "fNoise", run: function () { adjustDialog("noise"); }, on: has },
      { id: "fMedian", run: function () { adjustDialog("median"); }, on: has },
      "-",
      { id: "fPixelate", run: function () { adjustDialog("pixelate"); }, on: has },
      { id: "fBlurFaces", run: function () { facesRun("blur"); }, on: has },
      { id: "fEmboss", run: function () { adjustDialog("emboss"); }, on: has },
      { id: "fEdges", run: function () { quickFilter("edges"); }, on: has },
      { id: "fColorize", run: function () { PL.smartLoad().then(function (M) { M.colorDialog(); }, function () { PL.toast(t("msg.failed")); }); }, on: has },
      { id: "fVignette", run: function () { adjustDialog("vignette"); }, on: has }
    ] },
    { id: "view", items: [
      { id: "zoomIn", k: "Ctrl+=", run: function () { PL.view.zoomStep(1); }, on: has },
      { id: "zoomOut", k: "Ctrl+-", run: function () { PL.view.zoomStep(-1); }, on: has },
      { id: "fit", k: "Ctrl+0", run: function () { PL.view.fit(); }, on: has },
      { id: "actual", k: "Ctrl+1", run: function () { var s = PL.view.size(); PL.view.zoomAt(1, s.w / 2, s.h / 2); }, on: has },
      { id: "compare", k: "\\", checked: function () { return PL.view.compare(); }, run: toggleCompare, on: has },
      { id: "scopes", run: function () { setPanel(true); setTab("scopes"); }, on: has },
      "-",
      { id: "rulers", k: "Ctrl+Alt+R", checked: function () { return pr().rulers; }, run: function () { togglePref("rulers"); PL.view.fit(); }, on: has },
      { id: "guides", k: "Ctrl+;", checked: function () { return pr().guides; }, run: function () { togglePref("guides"); }, on: has },
      { id: "grid", k: "Ctrl+'", checked: function () { return pr().grid; }, run: function () { togglePref("grid"); }, on: has },
      { id: "snap", k: "Ctrl+Shift+;", checked: function () { return pr().snap; }, run: function () { togglePref("snap"); }, on: has },
      { id: "newGuide", run: guideDialog, on: has },
      { id: "clearGuides", run: function () { ops().clearGuides(); }, on: function () { return has() && !!st.doc.gd; } },
      { id: "gridSize", run: function () { numberDialog(t("dlg.gridSize"), t("f.pixels"), pr().gridSize, 2, 1000, function (n) { pr().gridSize = n; pr().grid = true; PL.savePrefs(); PL.view.schedule(); }); }, on: has },
      "-",
      { id: "panel", run: function () { setPanel(!document.body.classList.contains("side-open")); } },
      { id: "help", run: function () { openHelp(); } }
    ] }
  ];
  function openHelp() {
    try { if (window.parent.orosHelp) { window.parent.orosHelp.open("a/photolab"); return; } } catch (e) {}
    PL.toast(t("msg.noHelp"));
  }
  function keyLabel(k) {
    if (!k) return "";
    var mac = /Mac|iPhone|iPad/.test(navigator.platform || "");
    return mac ? k.replace("Ctrl+", "⌘").replace("Alt+", "⌥").replace("Shift+", "⇧") : k;
  }

  var openMenu = null;
  function closeMenus() {
    if (!openMenu) return;
    openMenu.pop.remove();
    openMenu.btn.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", openMenu.away, true);
    openMenu = null;
  }
  function menuItems(m, onPick) {
    var list = el("div", "menu-list");
    list.setAttribute("role", "menu");
    m.items.forEach(function (it) {
      if (it === "-") { list.appendChild(el("hr")); return; }
      var b = el("button", "menu-item" + (it.ai ? " oros-ai" : ""));   // NOAI-1: «No AI» hides it
      b.type = "button"; b.setAttribute("role", it.checked ? "menuitemcheckbox" : "menuitem");
      if (it.checked) {
        var on = !!it.checked();
        b.setAttribute("aria-checked", on ? "true" : "false");
        b.appendChild(el("span", "mi-c", on ? "✓" : ""));
      }
      b.appendChild(el("span", "mi-l", t("menu." + it.id)));
      if (it.k && !PL.phone) b.appendChild(el("span", "mi-k", keyLabel(it.k)));
      b.disabled = it.on ? !it.on() : false;
      b.addEventListener("click", function () { onPick(); it.run(); });
      list.appendChild(b);
    });
    return list;
  }
  function showMenu(m, btn) {
    var again = openMenu && openMenu.btn === btn;
    closeMenus();
    if (again) return;
    var pop = el("div", "menu-pop");
    pop.appendChild(menuItems(m, closeMenus));
    document.body.appendChild(pop);
    var r = btn.getBoundingClientRect();
    pop.style.left = Math.max(4, Math.min(r.left, window.innerWidth - pop.offsetWidth - 4)) + "px";
    pop.style.top = r.bottom + 2 + "px";
    btn.setAttribute("aria-expanded", "true");
    var away = function (e) { if (!pop.contains(e.target) && e.target !== btn) closeMenus(); };
    document.addEventListener("pointerdown", away, true);
    openMenu = { pop: pop, btn: btn, away: away };
    var f = pop.querySelector("button:not(:disabled)"); if (f) f.focus();
  }
  // Phone: every menu in one sheet.
  function showAllMenus() {
    var body = [];
    MENUS.forEach(function (m) {
      var sec = el("details", "menu-sec");
      sec.appendChild(el("summary", "", t("menuh." + m.id)));
      sec.appendChild(menuItems(m, function () { dlg.close("ok"); }));
      body.push(sec);
    });
    var dlg = PL.dialog({ title: t("btn.menu"), body: body, ok: null });
  }

  // ---------- Tool bar + options ----------
  function toolIcon(id) {
    if (id === "marquee" && pr().marqueeEllipse) return ICON.marqueeE;
    return ICON[id];
  }
  function renderTools() {
    var box = $("tools");
    box.innerHTML = "";
    PL.tools.ORDER.forEach(function (id) {
      var b = el("button", "tool" + (st.tool === id ? " on" : ""));
      b.type = "button"; b.innerHTML = toolIcon(id);
      PL.setLabel(b, t("tool." + id) + (TOOL_KEYS[id] ? " (" + TOOL_KEYS[id].toUpperCase() + ")" : ""));
      b.setAttribute("aria-pressed", st.tool === id ? "true" : "false");
      b.addEventListener("click", function () { PL.setTool(id); });
      box.appendChild(b);
    });
    var cols = el("div", "colors");
    var fg = el("input", "sw fg"); fg.type = "color"; fg.value = st.fg; PL.setLabel(fg, t("f.fg"));
    var bg = el("input", "sw bg"); bg.type = "color"; bg.value = st.bg; PL.setLabel(bg, t("f.bg"));
    fg.addEventListener("input", function () { st.fg = fg.value; PL.emit("colors"); });
    bg.addEventListener("input", function () { st.bg = bg.value; PL.emit("colors"); });
    var sw = el("button", "icon-btn small"); sw.type = "button"; sw.innerHTML = ICON.swap; PL.setLabel(sw, t("btn.swap"));
    sw.addEventListener("click", swapColors);
    cols.appendChild(fg); cols.appendChild(bg); cols.appendChild(sw);
    box.appendChild(cols);
  }
  function swapColors() { var x = st.fg; st.fg = st.bg; st.bg = x; PL.emit("colors"); renderTools(); }
  var TOOL_KEYS = { move: "v", marquee: "m", lasso: "l", wand: "w", quick: "", smart: "", crop: "c", brush: "b", eraser: "e", clone: "s", heal: "j", tone: "o", smudge: "r", fill: "g", gradient: "", picker: "i", text: "t", shape: "u", hand: "h", zoom: "z" };

  PL.setTool = function (id, internal) {
    if (st.tool === id && !internal) {
      // A second press switches the variant (Photoshop's tool groups).
      if (id === "marquee") { pr().marqueeEllipse = !pr().marqueeEllipse; PL.savePrefs(); renderTools(); renderOptions(); }
      else if (id === "lasso") { pr().lassoPoly = !pr().lassoPoly; PL.savePrefs(); renderOptions(); }
      return;
    }
    if (st.tool === "transform" && !internal && PL.tools.transforming()) PL.tools.endTransform(true);
    PL.tools.cancel();
    PL.tools.leave(st.tool);
    st.tool = id;
    if (id !== "transform") PL.tools.enter(id);
    $("cv").style.cursor = PL.tools.cursor();
    PL.savePrefs();
    renderTools(); renderOptions();
    PL.view.schedule();
    PL.live(t("tool." + id));
  };

  function optRange(label, obj, key, min, max) {
    var w = el("label", "opt");
    w.appendChild(el("span", "opt-l", label));
    var i = el("input"); i.type = "range"; i.min = String(min); i.max = String(max); i.value = String(obj[key]);
    var n = el("input", "opt-n"); n.type = "number"; n.min = String(min); n.max = String(max); n.value = String(obj[key]);
    i.addEventListener("input", function () { obj[key] = +i.value; n.value = i.value; PL.savePrefs(); PL.view.schedule(); });
    n.addEventListener("change", function () { var v = Math.max(min, Math.min(max, Math.round(+n.value) || min)); obj[key] = v; i.value = n.value = String(v); PL.savePrefs(); });
    w.appendChild(i); w.appendChild(n);
    return w;
  }
  function optCheck(label, obj, key, after) {
    var w = el("label", "opt chk"), i = el("input");
    i.type = "checkbox"; i.checked = !!obj[key];
    i.addEventListener("change", function () { obj[key] = i.checked; PL.savePrefs(); if (after) after(); });
    w.appendChild(i); w.appendChild(el("span", "", label));
    return w;
  }
  function optSelect(label, options, v, on) {
    var w = el("label", "opt");
    w.appendChild(el("span", "opt-l", label));
    var s = select(options, v);
    s.addEventListener("change", function () { on(s.value); PL.savePrefs(); });
    w.appendChild(s);
    return w;
  }
  function optButton(label, run, primary) {
    var b = el("button", "btn small" + (primary ? " primary" : ""), label);
    b.type = "button"; b.addEventListener("click", run);
    return b;
  }
  function selModeOpt() {
    return optSelect(t("f.selMode"), [["replace", t("sel.replace")], ["add", t("sel.add")], ["sub", t("sel.sub")], ["and", t("sel.and")]],
      pr().selMode, function (v) { pr().selMode = v; });
  }
  function renderOptions() {
    var box = $("opts"), P = pr(), id = st.tool;
    box.innerHTML = "";
    box.appendChild(el("span", "opt-title", t("tool." + id)));
    if (id === "brush" || id === "eraser") {
      box.appendChild(optRange(t("f.size"), P[id], "size", 1, 1000));
      box.appendChild(optRange(t("f.hardness"), P[id], "hard", 1, 100));
      box.appendChild(optRange(t("f.opacity"), P[id], "opacity", 1, 100));
      box.appendChild(optRange(t("f.flow"), P[id], "flow", 1, 100));
      if (id === "brush") box.appendChild(optCheck(t("f.lockAlpha"), P.brush, "lockAlpha"));
    } else if (id === "clone" || id === "heal" || id === "tone" || id === "smudge") {
      var o = P[id];
      if (id === "heal") box.appendChild(optSelect(t("f.kind"), [["heal", t("tool.heal")], ["redeye", t("rk.redeye")]], o.kind,
        function (v) { o.kind = v; renderOptions(); }));
      if (id === "tone") box.appendChild(optSelect(t("f.kind"), [["dodge", t("rk.dodge")], ["burn", t("rk.burn")], ["sponge", t("rk.sponge")]], o.kind,
        function (v) { o.kind = v; renderOptions(); }));
      box.appendChild(optRange(t("f.size"), o, "size", 1, 1000));
      box.appendChild(optRange(t("f.hardness"), o, "hard", 1, 100));
      if (id === "tone" && o.kind !== "sponge") box.appendChild(optSelect(t("f.range"), [["shadows", t("range.shadows")], ["mid", t("range.mid")], ["high", t("range.high")]], o.range,
        function (v) { o.range = v; }));
      if (id === "tone" && o.kind === "sponge") box.appendChild(optSelect(t("f.mode"), [["down", t("sat.down")], ["up", t("sat.up")]], o.sat,
        function (v) { o.sat = v; }));
      if (id === "tone" || id === "smudge" || (id === "heal" && o.kind === "redeye")) box.appendChild(optRange(t(id === "tone" ? "f.exposure" : "f.strength"), o, "strength", 1, 100));
      if (id === "clone") { box.appendChild(optRange(t("f.opacity"), o, "opacity", 1, 100)); box.appendChild(optRange(t("f.flow"), o, "flow", 1, 100)); }
      if (id === "clone" || (id === "heal" && o.kind === "heal")) {
        box.appendChild(optButton(t("btn.setSource"), function () { PL.tools.armSource(); }));
        box.appendChild(el("span", "opt-hint", t("hint.clone")));
      }
    } else if (id === "marquee") {
      box.appendChild(optSelect(t("f.shape"), [["rect", t("sel.rect")], ["ellipse", t("sel.ellipse")]], P.marqueeEllipse ? "ellipse" : "rect",
        function (v) { P.marqueeEllipse = v === "ellipse"; renderTools(); }));
      box.appendChild(selModeOpt());
      box.appendChild(optRange(t("f.feather"), P, "feather", 0, 100));
    } else if (id === "lasso") {
      box.appendChild(optSelect(t("f.lassoKind"), [["free", t("lasso.free")], ["poly", t("lasso.poly")]], P.lassoPoly ? "poly" : "free",
        function (v) { P.lassoPoly = v === "poly"; }));
      box.appendChild(selModeOpt());
      box.appendChild(optRange(t("f.feather"), P, "feather", 0, 100));
      if (P.lassoPoly) box.appendChild(el("span", "opt-hint", t("hint.poly")));
    } else if (id === "wand") {
      box.appendChild(selModeOpt());
      box.appendChild(optRange(t("f.tolerance"), P.wand, "tol", 0, 255));
      box.appendChild(optCheck(t("f.contiguous"), P.wand, "contiguous"));
      box.appendChild(optCheck(t("f.allLayers"), P.wand, "all"));
    } else if (id === "quick") {
      box.appendChild(optRange(t("f.size"), P.quick, "size", 2, 300));
      box.appendChild(optRange(t("f.tolerance"), P.quick, "tol", 1, 255));
      box.appendChild(optCheck(t("f.allLayers"), P.quick, "all"));
      box.appendChild(el("span", "opt-hint", t("hint.quick")));
    } else if (id === "smart") {
      box.appendChild(optSelect(t("f.smartWhat"), [["whole", t("smart.whole")], ["part", t("smart.part")]], P.smart.part ? "part" : "whole",
        function (v) { P.smart.part = v === "part"; }));
      box.appendChild(selModeOpt());
      box.appendChild(optRange(t("f.feather"), P, "feather", 0, 100));
      box.appendChild(el("span", "opt-hint", t("hint.smart")));
    } else if (id === "fill") {
      box.appendChild(optRange(t("f.tolerance"), P.fill, "tol", 0, 255));
      box.appendChild(optRange(t("f.opacity"), P.fill, "opacity", 1, 100));
      box.appendChild(optCheck(t("f.contiguous"), P.fill, "contiguous"));
      box.appendChild(optCheck(t("f.allLayers"), P.fill, "all"));
    } else if (id === "gradient") {
      box.appendChild(optSelect(t("f.gradType"), [["linear", t("grad.linear")], ["radial", t("grad.radial")]], P.gradient.type,
        function (v) { P.gradient.type = v; }));
      box.appendChild(optRange(t("f.opacity"), P.gradient, "opacity", 1, 100));
      box.appendChild(optCheck(t("f.toClear"), P.gradient, "toClear"));
    } else if (id === "crop") {
      var ratios = [["free", t("crop.free")], ["orig", t("crop.orig")], ["1:1", "1:1"], ["4:3", "4:3"], ["3:2", "3:2"], ["16:9", "16:9"], ["3:4", "3:4"], ["2:3", "2:3"], ["9:16", "9:16"]];
      box.appendChild(optSelect(t("f.ratio"), ratios, P.cropRatio, function (v) { P.cropRatio = v; }));
      box.appendChild(optButton(t("btn.applyCrop"), function () { PL.tools.applyCrop(); }, true));
    } else if (id === "shape") {
      box.appendChild(optSelect(t("f.shape"), FX.SHAPES.map(function (s) { return [s.id, PL.listName("shape", s)]; }), P.shape.id,
        function (v) { P.shape.id = v; }));
      box.appendChild(optCheck(t("f.noFill"), P.shape, "noFill"));
      box.appendChild(optCheck(t("f.strokeBg"), P.shape, "stroke"));
      box.appendChild(optRange(t("f.strokeW"), P.shape, "sw", 1, 100));
    } else if (id === "transform") {
      var tfNow = PL.tools.transforming(), tfMode = tfNow ? tfNow.mode : "free";
      // wave PS-5: Photoshop's Edit › Transform modes (raster layers)
      box.appendChild(optSelect(t("f.tfMode"), PL.tools.TF_MODES.map(function (m) { return [m, t("tf." + m)]; }), tfMode,
        function (v) { PL.tools.setTransformMode(v); }));
      box.lastChild.querySelector("select").id = "tf-mode";
      box.appendChild(el("span", "opt-hint", t(tfMode === "warp" ? "hint.warp" : tfMode === "free" ? "hint.transform" : "hint.distort")));
      box.appendChild(optButton(t("btn.apply"), function () { PL.tools.endTransform(true); }, true));
      box.appendChild(optButton(t("btn.cancel"), function () { PL.tools.endTransform(false); }));
    } else if (id === "text") {
      box.appendChild(el("span", "opt-hint", t("hint.text")));
    } else if (id === "picker") {
      box.appendChild(el("span", "opt-hint", t("hint.picker")));
    } else if (id === "move") {
      box.appendChild(el("span", "opt-hint", t(st.sel ? "hint.moveSel" : "hint.move")));
      box.appendChild(optButton(t("menu.transform"), function () { PL.tools.startTransform(); }));
    } else if (id === "zoom" || id === "hand") {
      box.appendChild(optButton(t("menu.fit"), function () { PL.view.fit(); }));
      box.appendChild(optButton("100%", function () { var s = PL.view.size(); PL.view.zoomAt(1, s.w / 2, s.h / 2); }));
    }
  }

  // ---------- Side panel: layers + history ----------
  function setPanel(open) {
    document.body.classList.toggle("side-open", open);
    $("panel-btn").setAttribute("aria-expanded", open ? "true" : "false");
    pr().panelOpen = open; PL.savePrefs();
    setTimeout(function () { PL.view.resize(); }, 0);
    if (open) scopesSoon();
  }
  function setTab(id) {
    pr().panel = id; PL.savePrefs();
    ["layers", "history", "scopes"].forEach(function (k) {
      $("tab-" + k).setAttribute("aria-selected", k === id ? "true" : "false");
      $("pane-" + k).hidden = k !== id;
    });
    if (id === "scopes") renderScopes();
  }
  var thumbs = {};
  function layerThumb(L) {
    var d = st.doc, k = 40 / Math.max(d.w, d.h);
    var c = PL.view.canvas(Math.max(1, Math.round(d.w * k)), Math.max(1, Math.round(d.h * k)));
    var g = c.getContext("2d");
    if (L.k === "adj") {                                  // half dark, half light disc
      var r = Math.min(c.width, c.height) / 2 - 3, cx = c.width / 2, cy = c.height / 2;
      g.fillStyle = "#fff"; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#222"; g.beginPath(); g.arc(cx, cy, r, Math.PI / 2, Math.PI * 1.5); g.fill();
      g.strokeStyle = "#888"; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
      return c;
    }
    g.setTransform(k, 0, 0, k, 0, 0);
    g.imageSmoothingQuality = "low";
    PL.view.drawLayer(g, L, null);
    return c;
  }
  // The mask as grey (white shows, black hides).
  function maskThumb(L) {
    var d = st.doc, k = 40 / Math.max(d.w, d.h);
    var c = PL.view.canvas(Math.max(1, Math.round(d.w * k)), Math.max(1, Math.round(d.h * k)));
    var g = c.getContext("2d");
    g.setTransform(k, 0, 0, k, 0, 0);
    PL.view.drawMask(g, L, { x: 0, y: 0, w: d.w, h: d.h });
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "source-in"; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = "destination-over"; g.fillStyle = "#000"; g.fillRect(0, 0, c.width, c.height);
    return c;
  }
  var layersTimer = null;
  function renderLayersSoon() { clearTimeout(layersTimer); layersTimer = setTimeout(renderLayers, 250); }
  function renderLayers() {
    clearTimeout(layersTimer);
    var list = $("layer-list");
    list.innerHTML = "";
    if (!st.doc) return;
    var A = st.group ? null : PL.layer(), GS = st.group ? ops().groupOf(st.group) : null;
    if (st.group && !GS) st.group = null;
    // groups (PS-4): a folder row, its layers under it when open
    function walk(nodes, depth) {
      nodes.slice().reverse().forEach(function (n) {
        if (n.L) { layerRow(n.L, depth); return; }
        groupRow(n.G, depth);
        if (n.G.open) walk(n.kids, depth + 1);
      });
    }
    function groupRow(G, depth) {
      var row = el("li", "lrow lgroup" + (GS && GS.id === G.id ? " on" : ""));
      row.style.paddingInlineStart = (depth * 14) + "px";
      var eye = el("button", "icon-btn small"); eye.type = "button";
      eye.innerHTML = G.vis ? ICON.eye : ICON.eyeOff; PL.setLabel(eye, t(G.vis ? "btn.hide" : "btn.show"));
      eye.addEventListener("click", function (e) { e.stopPropagation(); ops().setGroupProp(G.id, "vis", G.vis ? 0 : 1, t(G.vis ? "step.hide" : "step.show")); });
      var fold = el("button", "icon-btn small lfold", G.open ? "▾" : "▸"); fold.type = "button";
      PL.setLabel(fold, t(G.open ? "btn.foldGroup" : "btn.unfoldGroup"));
      fold.setAttribute("aria-expanded", G.open ? "true" : "false");
      fold.addEventListener("click", function (e) { e.stopPropagation(); G.open = G.open ? 0 : 1; PL.changed(); renderLayers(); });
      var name = el("button", "lname", G.name); name.type = "button";
      name.appendChild(el("span", "lkind", t(G.bl === "pass" ? "kind.group" : "kind.groupOwn")));
      name.addEventListener("click", function () { st.group = G.id; st.maskEdit = false; PL.emit("layers"); });
      name.addEventListener("dblclick", function () { renameGroup(G); });
      row.appendChild(eye); row.appendChild(fold); row.appendChild(name);
      list.appendChild(row);
    }
    walk(C.layerTree(st.doc), 0);
    function layerRow(L, depth) {
      var row = el("li", "lrow" + (A && A.id === L.id ? " on" : ""));
      if (depth) row.style.paddingInlineStart = (depth * 14) + "px";
      var eye = el("button", "icon-btn small"); eye.type = "button";
      eye.innerHTML = L.vis ? ICON.eye : ICON.eyeOff; PL.setLabel(eye, t(L.vis ? "btn.hide" : "btn.show"));
      eye.addEventListener("click", function (e) { e.stopPropagation(); ops().setProp(L, "vis", L.vis ? 0 : 1, t(L.vis ? "step.hide" : "step.show")); });
      var on = A && A.id === L.id, editing = on && st.maskEdit;
      var th = el("button", "lthumb" + (L.mk && on && !editing ? " cur" : "")); th.type = "button";
      th.appendChild(layerThumb(L));
      PL.setLabel(th, t("btn.pixThumb", { name: L.name }));
      th.addEventListener("click", function () { PL.selectLayer(L.id, false); });
      th.addEventListener("dblclick", function () { if (L.k === "adj") adjLayerDialog(L); });
      var mth = null;
      if (L.mk) {
        mth = el("button", "lthumb lmask" + (editing ? " cur" : "") + (L.mk.on ? "" : " off")); mth.type = "button";
        mth.appendChild(maskThumb(L));
        PL.setLabel(mth, t("btn.maskThumb", { name: L.name }));
        mth.addEventListener("click", function () { PL.selectLayer(L.id, true); });
      }
      var name = el("button", "lname", L.name); name.type = "button";
      if (L.k !== "raster") name.appendChild(el("span", "lkind", t("kind." + L.k)));
      if (L.mk && (editing || !L.mk.on)) name.appendChild(el("span", "lkind", t(editing ? "kind.mask" : "kind.maskOff")));
      name.addEventListener("click", function () { PL.selectLayer(L.id, editing); });
      name.addEventListener("dblclick", function () { if (L.k === "text") textDialog(L); else if (L.k === "adj") adjLayerDialog(L); else renameLayer(L); });
      var fxb = null;
      if (L.fx) {
        fxb = el("button", "icon-btn small lfx"); fxb.type = "button"; fxb.innerHTML = ICON.fx;
        PL.setLabel(fxb, t("btn.fx"));
        fxb.addEventListener("click", function (e) { e.stopPropagation(); PL.selectLayer(L.id); fxDialog(L); });
      }
      var lock = el("button", "icon-btn small"); lock.type = "button";
      lock.innerHTML = L.lock ? ICON.lock : ICON.unlock; PL.setLabel(lock, t(L.lock ? "btn.unlock" : "btn.lock"));
      lock.classList.toggle("dim", !L.lock);
      lock.addEventListener("click", function (e) { e.stopPropagation(); ops().setProp(L, "lock", L.lock ? 0 : 1, t(L.lock ? "step.unlock" : "step.lock")); });
      row.appendChild(eye); row.appendChild(th); if (mth) row.appendChild(mth); row.appendChild(name);
      if (fxb) row.appendChild(fxb);
      row.appendChild(lock);
      list.appendChild(row);
    }
    // Active layer (or group) properties.
    var bl = $("blend-sel"), op = $("opacity-in");
    bl.innerHTML = "";
    if (GS) { var po = el("option", "", t("blend.pass")); po.value = "pass"; bl.appendChild(po); }
    C.BLENDS.forEach(function (b) { var o = el("option", "", PL.listName("blend", b)); o.value = b.id; bl.appendChild(o); });
    var P = GS || A;
    if (P) { bl.value = P.bl; op.value = String(P.op); $("opacity-out").textContent = P.op + "%"; }
    bl.disabled = op.disabled = !P;
    if (A && A.k === "adj") bl.disabled = true;           // adjustments mix normally
  }
  function renameGroup(G) {
    var n = textIn(G.name);
    PL.dialog({ title: t("dlg.renameGroup"), ok: t("btn.save"), body: [field(t("f.name"), n)], onOk: function () {
      var v = C.cleanName(n.value);
      if (v) ops().setGroupProp(G.id, "name", v, t("step.rename"));
    } });
  }
  function renderHistory() {
    var list = $("history-list"), h = st.hist.list();
    list.innerHTML = "";
    var mk = function (label, n, on, undone) {
      var b = el("button", "hrow" + (on ? " on" : "") + (undone ? " undone" : ""), label);
      b.type = "button";
      b.addEventListener("click", function () {
        if (PL.tools.busy()) return;
        if (PL.tools.transforming()) PL.tools.endTransform(false);
        st.hist.goTo(n); PL.emit("history");
      });
      var li = el("li"); li.appendChild(b); list.appendChild(li);
    };
    mk(t("hist.open"), 0, h.done.length === 0, false);
    h.done.forEach(function (l, i) { mk(l, i + 1, i === h.done.length - 1, false); });
    h.undone.forEach(function (l, i) { mk(l, h.done.length + i + 1, false, true); });
    $("undo-btn").disabled = !st.hist.canUndo();
    $("redo-btn").disabled = !st.hist.canRedo();
  }
  function appName(id) {
    try { var r = window.parent.orosAppName && window.parent.orosAppName(id); if (r) return r; } catch (e) {}
    return id === "atelier" ? t("app.atelier") : id;
  }
  function renderHead() {
    if (!st.doc) return;
    var bb = $("back-btn");
    bb.hidden = !st.doc.bk;
    if (st.doc.bk) { bb.textContent = t("btn.sendBack"); bb.title = t("btn.sendBackTo", { app: appName(st.doc.bk.app) }); }
    $("doc-title").textContent = st.doc.name;
    $("status-size").textContent = st.doc.w + " × " + st.doc.h + " px";
    var s = $("save-state");
    var fs = PL.fs();
    s.textContent = !fs ? t("save.noDisk") : st.saving ? t("save.saving") : st.dirty ? t("save.pending") : st.fresh ? t("save.new") : t("save.saved");
    s.classList.toggle("warn", !fs);
  }
  function renderZoom() {
    $("zoom-btn").textContent = Math.round(PL.view.state().z * 100) + "%";
  }

  // ---------- Keyboard ----------
  function typing(e) {
    var tg = e.target, tag = tg && tg.tagName;
    return tag === "INPUT" && ["range", "checkbox", "color", "button"].indexOf(tg.type) < 0 || tag === "TEXTAREA" || tag === "SELECT";
  }
  var SHORTCUTS = {};
  MENUS.forEach(function (m) { m.items.forEach(function (it) { if (it !== "-" && it.k) SHORTCUTS[it.k.toLowerCase()] = it; }); });
  function comboOf(e) {
    var k = e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase();
    if (e.code === "Equal" || k === "+") k = "=";
    if (e.code === "Minus") k = "-";
    if (/^Key[A-Z]$/.test(e.code)) k = e.code.slice(3).toLowerCase();       // Greek layout too (R12 spirit)
    if (/^Digit\d$/.test(e.code)) k = e.code.slice(5);
    if (e.code === "Semicolon") k = ";";                                      // Greek layout puts ΄ here
    if (e.code === "Quote") k = "'";
    if (e.code === "Backslash") k = "\\";
    return (e.ctrlKey || e.metaKey ? "ctrl+" : "") + (e.altKey ? "alt+" : "") + (e.shiftKey ? "shift+" : "") + k;
  }
  function wireKeys() {
    // Contract Β: Ctrl+Alt+Shift shortcuts belong to the shell.
    document.addEventListener("keydown", function (e) {
      if (!(e.ctrlKey || e.metaKey) || !e.altKey || !e.shiftKey) return;
      var p = null;
      try { p = window.parent; } catch (err) { return; }
      if (p && p !== window && p.orosShortcuts && typeof p.orosShortcuts.handle === "function" && p.orosShortcuts.handle(e)) e.stopPropagation();
    }, true);
    document.addEventListener("keydown", function (e) {
      if (document.querySelector("dialog[open]")) {
        // \ still compares while an adjustment or filter previews (PL-CMP)
        if (adjPreview && !typing(e) && comboOf(e) === "\\") { e.preventDefault(); toggleCompare(); }
        return;
      }
      if (e.key === "Escape" && openMenu) { closeMenus(); return; }
      if (!st.doc) {
        var c0 = comboOf(e);
        if (c0 === "alt+n" || c0 === "ctrl+o" || c0 === "ctrl+v") { if (c0 !== "ctrl+v") e.preventDefault(); if (c0 !== "ctrl+v") SHORTCUTS[c0].run(); }
        return;
      }
      if (typing(e)) return;
      if (e.code === "Space" && !e.repeat) { PL.tools.space(true); $("cv").style.cursor = "grab"; e.preventDefault(); return; }
      if (PL.tools.key(e)) { e.preventDefault(); return; }
      var combo = comboOf(e);
      if (combo === "ctrl+y") combo = "ctrl+shift+z";
      if (combo === "backspace") combo = "delete";
      var it = SHORTCUTS[combo];
      if (it) {
        if (combo === "ctrl+v" || combo === "ctrl+c" || combo === "ctrl+x") {
          // Let the browser's paste event bring system pictures; copy
          // and cut also go through the menu commands.
          if (combo !== "ctrl+v") { e.preventDefault(); it.run(); }
          return;
        }
        e.preventDefault();
        if (!it.on || it.on()) it.run();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      var k = combo;
      if (k === "x") { swapColors(); return; }
      if (k === "d") { st.fg = "#000000"; st.bg = "#ffffff"; PL.emit("colors"); renderTools(); return; }
      if (k === "[" || k === "]") {
        var o = PL.prefs[PL.tools.PAINTS.indexOf(st.tool) >= 0 ? st.tool : "brush"];
        o.size = Math.max(1, Math.min(1000, Math.round(o.size * (k === "]" ? 1.2 : 1 / 1.2)) + (k === "]" ? 1 : -1)));
        PL.savePrefs(); renderOptions(); PL.view.schedule(); return;
      }
      if (k === "shift+g") { PL.setTool(st.tool === "gradient" ? "fill" : "gradient", true); return; }
      if (k === "shift+w") { PL.setTool(st.tool === "wand" ? "quick" : st.tool === "quick" ? "smart" : "wand", true); return; }
      for (var id in TOOL_KEYS) {
        if (TOOL_KEYS[id] && TOOL_KEYS[id] === k) { e.preventDefault(); PL.setTool(id); return; }
      }
    });
    document.addEventListener("keyup", function (e) {
      if (e.code === "Space") { PL.tools.space(false); $("cv").style.cursor = PL.tools.cursor(); }
    });
  }

  // ---------- Build ----------
  function build() {
    hookPreview();
    $("home-btn").innerHTML = ICON.home; PL.setLabel($("home-btn"), t("btn.projects"));
    $("home-btn").addEventListener("click", function () { PL.closeProject(); });
    $("menu-btn").innerHTML = ICON.menu; PL.setLabel($("menu-btn"), t("btn.menu"));
    $("menu-btn").addEventListener("click", showAllMenus);
    $("undo-btn").innerHTML = ICON.undo; PL.setLabel($("undo-btn"), t("menu.undo"));
    $("redo-btn").innerHTML = ICON.redo; PL.setLabel($("redo-btn"), t("menu.redo"));
    $("undo-btn").addEventListener("click", function () { PL.undo(); });
    $("redo-btn").addEventListener("click", function () { PL.redo(); });
    $("panel-btn").innerHTML = ICON.layers; PL.setLabel($("panel-btn"), t("btn.panel"));
    $("panel-btn").addEventListener("click", function () { setPanel(!document.body.classList.contains("side-open")); });
    $("doc-title").addEventListener("click", renameDialog);
    $("back-btn").addEventListener("click", function () {
      PL.io.sendBack().then(function (ok) { if (ok) PL.toast(t("msg.sentBack", { app: appName(st.doc.bk.app) })); });
    });
    var bar = $("menubar");
    MENUS.forEach(function (m) {
      var b = el("button", "menu-btn", t("menuh." + m.id));
      b.type = "button"; b.setAttribute("aria-haspopup", "menu"); b.setAttribute("aria-expanded", "false");
      b.addEventListener("click", function () { showMenu(m, b); });
      b.addEventListener("pointerenter", function () { if (openMenu && openMenu.btn !== b) showMenu(m, b); });
      bar.appendChild(b);
    });
    ["layers", "history", "scopes"].forEach(function (k) {
      $("tab-" + k).textContent = t("tab." + k);
      $("tab-" + k).addEventListener("click", function () { setTab(k); });
    });
    $("sc-histo-h").textContent = t("sc.histo"); $("sc-vec-h").textContent = t("sc.vec");
    var zb = $("sc-zoom");
    zb.textContent = "×2"; PL.setLabel(zb, t("sc.zoom")); zb.setAttribute("aria-pressed", "false");
    zb.addEventListener("click", function () {
      vecGain = vecGain === 1 ? 2 : 1;
      zb.setAttribute("aria-pressed", vecGain === 2 ? "true" : "false");
      renderScopes();
    });
    var cb0 = $("cmp-btn");
    cb0.innerHTML = ICON.compare; PL.setLabel(cb0, t("btn.compare"));
    cb0.setAttribute("aria-pressed", "false");
    cb0.addEventListener("click", toggleCompare);
    cmpButtons.push(cb0);
    var acts = [["add-layer", ICON.plus, "btn.newLayer", function () { ops().newLayer(); }],
                ["dup-layer", ICON.dup, "btn.duplicate", function () { ops().duplicate(); }],
                ["up-layer", ICON.up, "btn.up", function () { ops().moveBy(1); }],
                ["down-layer", ICON.down, "btn.down", function () { ops().moveBy(-1); }],
                ["merge-layer", ICON.merge, "btn.merge", function () { ops().mergeDown(); }],
                ["mask-layer", ICON.mask, "btn.mask", function () { ops().addMask(!!st.sel); }],
                ["adj-layer", ICON.adj, "btn.adj", function () { adjLayerDialog(null); }],
                ["fx-layer", ICON.fx, "btn.fx", function () { var L = PL.layer(); if (L) fxDialog(L); }],
                ["del-layer", ICON.del, "btn.deleteLayer", function () { ops().remove(); }]];
    acts.forEach(function (a) {
      var b = $(a[0]); b.innerHTML = a[1]; PL.setLabel(b, t(a[2])); b.addEventListener("click", a[3]);
    });
    $("blend-lbl").textContent = t("f.blend"); $("opacity-lbl").textContent = t("f.opacity");
    $("blend-sel").addEventListener("change", function () {
      if (st.group) { ops().setGroupProp(st.group, "bl", $("blend-sel").value, t("step.blend")); return; }
      var L = PL.layer(); if (L) ops().setProp(L, "bl", $("blend-sel").value, t("step.blend"));
    });
    var opStart = null;
    $("opacity-in").addEventListener("input", function () {
      var L = st.group ? ops().groupOf(st.group) : PL.layer(); if (!L) return;
      if (opStart === null) opStart = { L: L, json: JSON.stringify(st.doc) };
      L.op = +$("opacity-in").value; $("opacity-out").textContent = L.op + "%"; PL.view.invalidate();
    });
    $("opacity-in").addEventListener("change", function () {
      if (!opStart) return;
      var s0 = opStart; opStart = null;
      PL.pushStep(PL.H.docStep(t("step.opacity"), s0.json, JSON.stringify(st.doc), PL.setDocRecord));
      PL.changed();
    });
    $("zoom-btn").addEventListener("click", function () { PL.view.fit(); });
    PL.setLabel($("zoom-btn"), t("menu.fit"));
    $("zoom-in").innerHTML = ICON.plus; PL.setLabel($("zoom-in"), t("menu.zoomIn"));
    $("zoom-out").innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>';
    PL.setLabel($("zoom-out"), t("menu.zoomOut"));
    $("zoom-in").addEventListener("click", function () { PL.view.zoomStep(1); });
    $("zoom-out").addEventListener("click", function () { PL.view.zoomStep(-1); });

    PL.on("layers", renderLayers);
    PL.on("doc", function () { renderHead(); renderLayersSoon(); });
    PL.on("history", function () { renderHistory(); renderLayersSoon(); scopesSoon(); });
    PL.on("layers", scopesSoon);
    PL.on("preview", scopesSoon);
    PL.on("compare", function (on) {
      cmpButtons.forEach(function (b) { b.setAttribute("aria-pressed", on ? "true" : "false"); });
    });
    PL.on("dirty", renderHead);
    PL.on("view", renderZoom);
    PL.on("colors", renderTools);
    PL.on("tool", function () { renderTools(); renderOptions(); });
    PL.on("sel", function () { if (st.tool === "move") renderOptions(); });
    PL.on("transform", function () {                   // the mode changed (Ctrl on a corner, or refused)
      var s = $("tf-mode"), T0 = PL.tools.transforming();
      if (st.tool === "transform" && s && T0 && s.value !== T0.mode) renderOptions();
    });
    PL.on("pointer", function (p) {
      var s = $("status-pos");
      if (s) s.textContent = Math.floor(p.x) + ", " + Math.floor(p.y);
    });
    wireKeys();
    document.body.classList.toggle("side-open", !!pr().panelOpen);
    $("panel-btn").setAttribute("aria-expanded", pr().panelOpen ? "true" : "false");
    setTab(pr().panel === "history" || pr().panel === "scopes" ? pr().panel : "layers");
    renderTools(); renderOptions();
    PL.home.build();
    PL.io.wire();
  }

  PL.panels.build = build;
  PL.panels.newDialog = newDialog;
  PL.panels.exportDialog = exportDialog;
  PL.panels.MENUS = MENUS;

  // panels.js loads last: every module is in place.
  PL.boot();
})();
