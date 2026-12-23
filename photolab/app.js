// ============================================================
// orOS Photo Lab — app core (v1.0.0)
// A layered image editor in the spirit of Photoshop, GIMP,
// Photopea and Paint.NET. This file holds the shared state (PL),
// i18n, toasts, the document lifecycle (new, open, save, close),
// undo plumbing, the synced project index, the palette and the
// boot. view.js draws, tools.js handles the pointer, panels.js the
// panels, menus and dialogs, io.js files in and out, jobs.js the
// worker.
// Data:
//   - synced slice "photolab" (oros-photolab-data): the project
//     index only (core.js mergeIndex: LWW per project + tombstones)
//   - projects = files on the orOS disk, synced by Vault Drive
//     (photolab/store.js): /internal/Photo Lab/<id>/…
//   - device-local (R10): oros-photolab-prefs (tool options,
//     colours, panels)
// Deep link: __orosOpenAt("photolab", { id }) opens a project;
// { openFile: { token } } opens a device file handed over by the
// shell (BR-FILE-OPEN); { openFile: "/internal/…" } opens a picture
// already on the orOS disk (e.g. a frame grabbed in Montage);
// { openFile: "/internal/…", back: { app, key } } also remembers who
// asked (Atelier "Edit picture"): "Done" sends the result back as
// __orosOpenAt(app, { editedPicture: { key, path, w, h } }).
// { newRecipe: { app, nm, steps } } opens a drafted automation (A3).
// { edit: { key, chat, docs, steps } } and { editUndo: { key, tok } }:
// the Assistant's commands and their Undo (assist.js, AS-EDIT).
// An .orosphoto handed over the same ways opens as a new project
// (io.js openPictureFile sniffs it).
// ============================================================
(function () {
  "use strict";

  var NS = window.PhotoLab;
  var PL = window.PL = {
    C: NS.core, T: NS.tiles, H: NS.history, S: NS.select, P: NS.paint,
    R: NS.resample, A: NS.adjust, F: NS.filters, ST: NS.store, PSD: NS.psd, ORA: NS.ora, XMP: NS.xmp,
    G: NS.guides, B: NS.batch, RAW: NS.raw, PKG: NS.pkg,
    FX: window.orosDK && window.orosDK.fx
  };
  var C = PL.C, T = PL.T, H = PL.H;
  var STORAGE_KEY = "oros-photolab-data";
  var PREFS_KEY = "oros-photolab-prefs";
  var SAVE_MS = 1500;

  // ---------- i18n ----------
  // orosI18n (../i18n.js): the full language code, a pack language included.
  function appLang() {
    if (window.orosI18n) return window.orosI18n.lang();
    try {
      var l = localStorage.getItem("oros-lang") || (window.parent && window.parent.orosLang) || "en";
      return l === "el" ? "el" : "en";
    } catch (e) { return "en"; }
  }
  PL.LANG = appLang();
  PL.LOC = window.orosI18n ? window.orosI18n.locale(PL.LANG) : (PL.LANG === "el" ? "el-GR" : "en-GB");
  // "el" or "en", for shared modules that pick between two inline tables.
  PL.BASE = PL.LANG === "el" ? "el" : "en";
  if (window.orosI18n) window.orosI18n.table(window.PL_STRINGS, "photolab", PL.LANG);
  PL.t = function (key, params) {
    var S = window.PL_STRINGS, p = S[PL.LANG] || S.en;
    var s = p[key] !== undefined ? p[key] : (S.en[key] !== undefined ? S.en[key] : key);
    if (params) Object.keys(params).forEach(function (k) { s = s.split("{" + k + "}").join(String(params[k])); });
    return s;
  };
  PL.num = function (n) { try { return n.toLocaleString(PL.LOC); } catch (e) { return String(n); } };

  // ---------- DOM helpers ----------
  PL.$ = function (id) { return document.getElementById(id); };
  PL.el = function (tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  PL.setLabel = function (b, label) { b.setAttribute("aria-label", label); b.title = label; };

  // BOOT MARKER
  (function () {
    var m = ((document.currentScript && document.currentScript.src) || "").match(/[?&]v=([^&#]+)/);
    document.documentElement.lang = PL.LANG;
    console.log("photolab app.js v" + (m ? m[1] : "?") + " boot");
  })();

  // ---------- Events ----------
  var subs = {};
  PL.on = function (name, fn) { (subs[name] || (subs[name] = [])).push(fn); };
  PL.emit = function (name, arg) { (subs[name] || []).forEach(function (fn) { fn(arg); }); };

  // ---------- State ----------
  var phone = (function () {
    try { return window.matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 820; }
    catch (e) { return false; }
  })();
  PL.phone = phone;
  PL.limits = C.limitsFor(phone);
  var st = PL.st = {
    doc: null, surfaces: {}, active: null, sel: null, maskEdit: false,
    hist: H.create(phone ? H.PHONE_BUDGET : H.DESKTOP_BUDGET),
    fg: "#000000", bg: "#ffffff", tool: "brush",
    dirty: false, fresh: false, saving: false, known: {}, missing: 0
  };
  var index = C.emptyIndex();
  PL.index = function () { return index; };

  PL.layer = function () {
    var d = st.doc;
    if (!d) return null;
    var i = C.findLayer(d, st.active);
    return i >= 0 ? d.layers[i] : (d.layers[d.layers.length - 1] || null);
  };
  PL.surface = function (id) { return st.surfaces[id] || (st.surfaces[id] = T.create()); };
  PL.selectLayer = function (id, mask) {
    st.active = id;
    st.group = null;
    var L = PL.layer();
    st.maskEdit = !!(mask && L && L.mk);
    PL.emit("layers");
  };
  // What pixel tools paint on: the active layer, or (while its mask is
  // being edited) a raster stand-in for the mask surface, in the same
  // grid as the layer.
  PL.paintLayer = function () {
    var L = PL.layer();
    if (!L || !st.maskEdit || !L.mk) return L;
    return { id: L.mk.id, k: "raster", mask: 1, bg: L.mk.bg, owner: L.id, name: L.name, vis: L.vis, lock: L.lock,
             x: L.x, y: L.y, op: 100, bl: "normal", t: L.mk.t };
  };

  // ---------- Prefs (device-local) ----------
  function dflt() {
    return {
      tool: "brush", fg: "#000000", bg: "#ffffff", panel: "layers", panelOpen: !phone, doc: "",
      meta: { creator: "", copyright: "", credit: "" },                 // IMG-META: this device's own, under each picture's
      brush: { size: 20, hard: 80, opacity: 100, flow: 100, lockAlpha: false },
      eraser: { size: 30, hard: 80, opacity: 100, flow: 100 },
      clone: { size: 40, hard: 60, opacity: 100, flow: 100 },
      heal: { size: 40, hard: 50, opacity: 100, flow: 100, kind: "heal", strength: 50 },
      tone: { size: 60, hard: 30, opacity: 100, flow: 100, kind: "dodge", range: "mid", strength: 30, sat: "down" },
      smudge: { size: 30, hard: 50, opacity: 100, flow: 100, strength: 50 },
      fill: { tol: 32, contiguous: true, opacity: 100, all: false },
      wand: { tol: 32, contiguous: true, all: false },
      quick: { size: 20, tol: 40, all: false },
      smart: { part: false },
      gradient: { type: "linear", opacity: 100, toClear: false },
      shape: { id: "rect", noFill: false, stroke: false, sw: 8 },
      rulers: false, guides: true, grid: false, gridSize: 50, snap: true,
      selMode: "replace", feather: 0, marqueeEllipse: false, lassoPoly: false, cropRatio: "free",
      exportFmt: "png", exportQ: 90, recent: [],
      batch: NS.batch.norm(null),
      tether: { camera: "", iso: "", aperture: "", shutter: "" }   // TETHER-1: the last camera and its settings
    };
  }
  function mergePrefs(base, p) {
    Object.keys(base).forEach(function (k) {
      if (!(k in p)) return;
      var b = base[k], v = p[k];
      if (b && typeof b === "object" && !Array.isArray(b)) { if (v && typeof v === "object") mergePrefs(b, v); }
      else if (typeof b === typeof v && (!Array.isArray(b) || Array.isArray(v))) base[k] = v;
    });
    return base;
  }
  function loadPrefs() {
    var p = null;
    try { p = JSON.parse(localStorage.getItem(PREFS_KEY) || "null"); } catch (e) {}
    PL.prefs = mergePrefs(dflt(), p && typeof p === "object" ? p : {});
    var P = PL.prefs;
    // LENS-1: the lens chosen per camera, a map (mergePrefs keeps only known keys)
    P.lensFor = {};
    if (p && p.lensFor && typeof p.lensFor === "object" && !Array.isArray(p.lensFor)) {
      Object.keys(p.lensFor).slice(-40).forEach(function (k) {
        if (typeof p.lensFor[k] === "string" && k.length <= 200) P.lensFor[k] = p.lensFor[k].slice(0, 200);
      });
    }
    ["brush", "eraser", "clone", "heal", "tone", "smudge"].forEach(function (k) {
      P[k].size = Math.max(1, Math.min(2000, Math.round(P[k].size) || 20));
      ["hard", "opacity", "flow"].forEach(function (f) { P[k][f] = Math.max(1, Math.min(100, Math.round(P[k][f]) || 100)); });
    });
    ["heal", "tone", "smudge"].forEach(function (k) { P[k].strength = Math.max(1, Math.min(100, Math.round(P[k].strength) || 50)); });
    if (["heal", "redeye"].indexOf(P.heal.kind) < 0) P.heal.kind = "heal";
    if (["dodge", "burn", "sponge"].indexOf(P.tone.kind) < 0) P.tone.kind = "dodge";
    if (["shadows", "mid", "high"].indexOf(P.tone.range) < 0) P.tone.range = "mid";
    if (["up", "down"].indexOf(P.tone.sat) < 0) P.tone.sat = "down";
    if (!/^#[0-9a-f]{6}$/i.test(P.fg)) P.fg = "#000000";
    if (!/^#[0-9a-f]{6}$/i.test(P.bg)) P.bg = "#ffffff";
    if (["replace", "add", "sub", "and"].indexOf(P.selMode) < 0) P.selMode = "replace";
    P.batch = NS.batch.norm(P.batch);
    st.fg = P.fg; st.bg = P.bg;
    st.tool = PL.tools.ORDER.indexOf(P.tool) >= 0 ? P.tool : "brush";
  }
  var prefsTimer = null;
  PL.savePrefs = function () {
    clearTimeout(prefsTimer);
    prefsTimer = setTimeout(function () {
      PL.prefs.fg = st.fg; PL.prefs.bg = st.bg; PL.prefs.tool = st.tool === "transform" ? "move" : st.tool;
      try { localStorage.setItem(PREFS_KEY, JSON.stringify(PL.prefs)); } catch (e) {}
    }, 300);
  };
  PL.on("colors", PL.savePrefs);

  // ---------- Toasts ----------
  PL.toast = function (text) {
    try {
      var n = (window.parent && window.parent !== window && window.parent.orosNotifs) || null;
      if (n && typeof n.transient === "function" && n.transient({ ns: "photolab", title: String(text) })) return;
    } catch (e) {}
    localToast(text, null);
  };
  PL.undoToast = function (text, onUndo) { localToast(text, onUndo, PL.t("btn.undo")); };
  PL.actionToast = function (text, label, fn) { localToast(text, fn, label); };
  var toastTimer = null;
  function localToast(text, onUndo, label) {
    var box = PL.$("toast");
    if (!box) return;
    box.innerHTML = "";
    box.classList.remove("show");
    box.appendChild(PL.el("span", "", text));
    if (onUndo) {
      var b = PL.el("button", "", label);
      b.type = "button";
      b.addEventListener("click", function () { box.classList.remove("show"); clearTimeout(toastTimer); onUndo(); });
      box.appendChild(b);
    }
    void box.offsetWidth;
    box.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.classList.remove("show"); }, onUndo ? 8000 : 4000);
  }
  PL.live = function (msg) {
    var n = PL.$("live");
    if (!n) return;
    n.textContent = "";
    setTimeout(function () { n.textContent = msg; }, 30);
  };
  var busyN = 0;
  PL.busy = function (on) {
    busyN = Math.max(0, busyN + (on ? 1 : -1));
    var b = PL.$("busy");
    if (b) b.hidden = !busyN;
  };

  // ---------- Disk ----------
  PL.fs = function () {
    try { return (window.parent && window.parent.orosFS) || window.orosFS || null; }
    catch (e) { return window.orosFS || null; }
  };

  // ---------- Undo plumbing ----------
  PL.pushStep = function (step) {
    if (PL.view && PL.view.beforeStep) PL.view.beforeStep(step);   // PL-CMP: "before" = as opened
    st.hist.push(step);
    if (st.hist.dropped()) PL.toast(PL.t("msg.histDropped"));
    PL.emit("history");
  };
  // The document record (layers, size, names) from a JSON copy.
  PL.setDocRecord = function (rec) {
    var keep = st.doc ? st.doc.id : rec.id;
    rec.id = keep;
    // Tile names describe the surfaces, which an undo of a layer-list
    // change does not touch: keep the current names (a stale copy
    // would point the saved doc at old pixels).
    if (st.doc) {
      var names = {};
      C.tileOwners(st.doc).forEach(function (o) { names[o.id] = o.rec.t; });
      C.tileOwners(rec).forEach(function (o) { if (names[o.id]) o.rec.t = names[o.id]; });
    }
    st.doc = rec;
    if (C.findLayer(rec, st.active) < 0) st.active = rec.layers.length ? rec.layers[rec.layers.length - 1].id : null;
    var A = PL.layer();
    if (st.maskEdit && !(A && A.mk)) st.maskEdit = false;
    if (st.sel && (st.sel.w !== rec.w || st.sel.h !== rec.h)) { st.sel = null; PL.view.selChanged(); }
    PL.view.invalidate();
    PL.emit("layers");
    PL.emit("doc");
  };
  function markAllDirty(L, s) {
    Object.keys(L.t || {}).forEach(function (k) { s.dirty[k] = 1; });
    s.tiles.forEach(function (t, k) { s.dirty[k] = 1; });
  }
  // A change to the document record and (optionally) the pixels of
  // some layers, as ONE undo step. ids: layer ids whose pixels fn may
  // change, or "all". fn may add or delete layers.
  PL.docChange = function (label, fn, ids) {
    var d = st.doc;
    var before = JSON.stringify(d), selBefore = st.sel;
    function pick() {
      if (ids === "all") return C.tileOwners(st.doc).map(function (o) { return o.id; });
      return ids || [];
    }
    var idsBefore = pick(), snapB = {};
    idsBefore.forEach(function (id) { snapB[id] = T.clone(PL.surface(id)); });
    fn();
    var after = JSON.stringify(st.doc), selAfter = st.sel;
    var idsAfter = pick(), snapA = {};
    idsAfter.forEach(function (id) { snapA[id] = st.surfaces[id] ? T.clone(st.surfaces[id]) : T.create(); });
    var bytes = 0;
    [snapB, snapA].forEach(function (m) { Object.keys(m).forEach(function (k) { bytes += m[k].tiles.size * T.TILE * T.TILE * 4; }); });
    function put(snap, all, rec) {
      Object.keys(snap).forEach(function (id) {
        var s = T.clone(snap[id]);
        st.surfaces[id] = s;
        var o = C.ownerOf(rec, id);
        if (o) markAllDirty(o, s);
        PL.view.dropLayer(id);
      });
      all.forEach(function (id) { if (!(id in snap)) { delete st.surfaces[id]; PL.view.dropLayer(id); } });
    }
    var union = idsBefore.concat(idsAfter.filter(function (i) { return idsBefore.indexOf(i) < 0; }));
    PL.pushStep({
      label: label,
      bytes: bytes + (before.length + after.length) * 2 + (selBefore && selBefore !== selAfter ? selBefore.data.length * 2 : 0),
      undo: function () {
        var rec = JSON.parse(before);
        put(snapB, union, rec);
        PL.setDocRecord(rec);
        if (st.sel !== selBefore) { st.sel = selBefore; PL.view.selChanged(); }
        PL.changed();
      },
      redo: function () {
        var rec = JSON.parse(after);
        put(snapA, union, rec);
        PL.setDocRecord(rec);
        if (st.sel !== selAfter) { st.sel = selAfter; PL.view.selChanged(); }
        PL.changed();
      }
    });
    idsAfter.forEach(function (id) {
      var o = C.ownerOf(st.doc, id);
      if (o && st.surfaces[id]) markAllDirty(o, st.surfaces[id]);
      PL.view.dropLayer(id);
    });
    PL.view.invalidate();
    PL.emit("layers");
    PL.emit("doc");
    PL.changed();
  };
  PL.setSel = function (mask, label) {
    if (mask && PL.S.isEmpty(mask)) mask = null;
    var before = st.sel;
    if (!before && !mask) return;
    st.sel = mask;
    PL.view.selChanged();
    PL.pushStep({
      label: label, bytes: (before ? before.data.length : 0) + (mask ? mask.data.length : 0),
      undo: function () { st.sel = before; PL.view.selChanged(); PL.emit("sel"); },
      redo: function () { st.sel = mask; PL.view.selChanged(); PL.emit("sel"); }
    });
    PL.emit("sel");
  };
  PL.undo = function () {
    if (PL.tools.busy()) return;
    if (PL.tools.transforming()) { PL.tools.endTransform(false); return; }
    var l = st.hist.undo();
    if (l) { PL.live(PL.t("live.undo", { s: l })); PL.emit("history"); }
  };
  PL.redo = function () {
    if (PL.tools.busy()) return;
    var l = st.hist.redo();
    if (l) { PL.live(PL.t("live.redo", { s: l })); PL.emit("history"); }
  };

  // ---------- Layers ----------
  PL.addLayer = function (raw, label, below) {
    var L = C.normLayer(Object.assign({ id: C.newLayerId(), vis: 1, op: 100, bl: "normal" }, raw));
    if (!L) return null;
    if (st.doc.layers.length >= C.MAX_LAYERS) { PL.toast(PL.t("msg.maxLayers")); return null; }
    var A0 = PL.layer();
    if (A0 && A0.g && raw.g === undefined) L.g = A0.g;      // a new layer goes into the active layer's group
    PL.docChange(label, function () {
      var i = C.findLayer(st.doc, st.active);
      var at = i < 0 ? st.doc.layers.length : (below ? i : i + 1);
      st.doc.layers.splice(at, 0, L);
      st.active = L.id;
      if (raw.surface) st.surfaces[L.id] = raw.surface;
      if (L.mk) st.surfaces[L.mk.id] = raw.maskSurface || T.create();
    }, (raw.surface ? [L.id] : []).concat(L.mk ? [L.mk.id] : []));
    return L;
  };
  // The UI name of a list item { id, en, el? } (blend modes, size
  // presets, looks, shapes): the table's "<kind>.<id>", else its own en.
  PL.listName = function (kind, item) {
    var k = kind + "." + item.id, S = window.PL_STRINGS;
    return S.en[k] !== undefined ? PL.t(k) : (item[PL.BASE] || item.en);
  };
  PL.shapeName = function (id) {
    var list = PL.FX.SHAPES;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return PL.listName("shape", list[i]);
    return PL.t("layer.shape");
  };
  // Crop the canvas to r (doc px). Layers keep their pixels outside
  // the new canvas (like Photoshop with "Delete cropped pixels" off).
  PL.cropTo = function (r, label) {
    PL.docChange(label, function () {
      st.doc.w = r.w; st.doc.h = r.h;
      st.doc.layers.forEach(function (L) { L.x -= r.x; L.y -= r.y; });
      (st.doc.sels || []).forEach(function (v) { v.x -= r.x; v.y -= r.y; });
      PL.ops.mapGuides(function (x) { return x - r.x; }, function (y) { return y - r.y; });
      st.sel = null; PL.view.selChanged();
    }, []);
  };

  // ---------- Saving ----------
  var saveTimer = null;
  PL.changed = function () {
    if (!st.doc) return;
    st.doc.m = Math.max(Date.now(), (index.tombs[st.doc.id] || 0) + 1, st.doc.m + 1);    // R27
    st.dirty = true; st.fresh = false;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(PL.saveNow, SAVE_MS);
    PL.emit("dirty");
  };
  var thumbAt = 0, saving = Promise.resolve(true);
  PL.saveNow = function () {
    clearTimeout(saveTimer); saveTimer = null;
    // A save already running: wait for it, then save what changed since
    // (closing or reopening must never race a half-written project).
    if (st.saving) return saving.then(function () { return PL.saveNow(); });
    var fs = PL.fs();
    if (!st.doc || !st.dirty) return Promise.resolve(true);
    if (!fs) { PL.emit("dirty"); return Promise.resolve(false); }
    st.saving = true; st.dirty = false;
    var doc = st.doc;
    return (saving = PL.ST.save(fs, C, T, doc, st.surfaces, st.known).then(function (r) {
      st.saving = false;
      // store.save() wrote the tile names into the open record itself.
      setIndex(C.upsertEntry(index, r.doc), true);
      if (Date.now() - thumbAt > 8000 || !st.dirty) { thumbAt = Date.now(); PL.io.saveThumb(); }
      PL.emit("dirty");
      if (st.dirty) { clearTimeout(saveTimer); saveTimer = setTimeout(PL.saveNow, SAVE_MS); }
      return true;
    }, function (e) {
      st.saving = false; st.dirty = true;
      PL.toast(PL.t(e && /quota|space|full/i.test(String(e.message || e.name)) ? "msg.diskFull" : "msg.saveFail"));
      PL.emit("dirty");
      return false;
    }));
  };

  // ---------- Projects ----------
  function resetDoc(doc, surfaces) {
    st.doc = doc; st.surfaces = surfaces || {};
    st.active = doc.layers.length ? doc.layers[doc.layers.length - 1].id : null;
    st.sel = null; st.hist.clear(); st.dirty = false; st.missing = 0;
    st.lensSrc = null;                                    // LENS-1: the opened file, for its EXIF
    PL.view.resetCaches(); PL.view.selChanged(); PL.view.newBefore();
  }
  PL.showEditor = function () {
    document.body.classList.add("editing");
    // the open project, for the Assistant ("the open picture")
    if (st.doc && PL.prefs.doc !== st.doc.id) { PL.prefs.doc = st.doc.id; PL.savePrefs(); }
    PL.view.resize(); PL.view.fit();
    PL.tools.enter(st.tool);
    PL.emit("layers"); PL.emit("history"); PL.emit("doc"); PL.emit("tool"); PL.emit("dirty");
  };
  // A new project; fill: "white" | "clear" | "fg". Written to the disk
  // on its first change (R28: lazy, no empty projects).
  PL.newProject = function (w, h, name, fill) {
    var fit = C.fitSize(w, h, PL.limits);
    if (fit.scaled) PL.toast(PL.t("msg.scaled", { w: fit.w, h: fit.h }));
    var doc = C.newDoc({ w: fit.w, h: fit.h, name: name || PL.t("doc.untitled"), now: Date.now(), layerName: PL.t("layer.bg") });
    var surfaces = {};
    var s = surfaces[doc.layers[0].id] = T.create();
    if (fill !== "clear") {
      var c = PL.P.rgbOf(fill === "fg" ? st.fg : "#ffffff").concat(255);
      solidFill(s, fit.w, fit.h, c);
    }
    resetDoc(doc, surfaces);
    st.fresh = true;
    PL.showEditor();
    return doc;
  };
  function solidFill(s, w, h, c) {
    T.keysIn(0, 0, w, h).forEach(function (k) {
      var i = k.indexOf(","), tx = +k.slice(0, i), ty = +k.slice(i + 1), t = T.ensure(s, tx, ty);
      var x1 = Math.min(T.TILE, w - tx * T.TILE), y1 = Math.min(T.TILE, h - ty * T.TILE);
      for (var y = 0; y < y1; y++) for (var x = 0; x < x1; x++) t.set(c, (y * T.TILE + x) * 4);
      s.dirty[k] = 1;
    });
  }
  // A project from a decoded picture { w, h, data }.
  PL.newFromImage = function (img, name) {
    var doc = C.newDoc({ w: img.w, h: img.h, name: name, now: Date.now(), layerName: PL.t("layer.bg") });
    var s = T.create();
    T.writeRect(s, 0, 0, img);
    var surfaces = {}; surfaces[doc.layers[0].id] = s;
    resetDoc(doc, surfaces);
    PL.showEditor();
    PL.changed();
  };
  // A project from a layered file (PSD, OpenRaster, Krita): layers bottom →
  // top, each { name, x, y, img, op, bl, vis, fx?, mk? } or an
  // adjustment { k: "adj", aj, ..., mk? }, already within limits. A mask
  // { x, y, img: grey, bg, on } is in canvas pixels; it is kept in the
  // layer's grid as grey with full alpha (ops.js readFor).
  // groups (PSD, XCF, OpenRaster): [{ name, vis, op, bl, open, p }],
  // each layer's g = its group's index (core.js adoptGroups).
  PL.newFromLayers = function (w, h, name, layers, groups) {
    var doc = C.newDoc({ w: w, h: h, name: name, now: Date.now(), layerName: PL.t("layer.bg") });
    var surfaces = {};
    var gr = groups && groups.length ? C.adoptGroups(layers, groups) : [];
    if (!gr.length) layers.forEach(function (src) { delete src.g; });
    doc.layers = [];
    layers.forEach(function (src) {
      var adj = src.k === "adj";
      var raw = { id: C.newLayerId(), k: adj ? "adj" : "raster", name: src.name, x: adj ? 0 : src.x, y: adj ? 0 : src.y,
                  op: src.op, bl: src.bl, vis: src.vis };
      if (src.g) raw.g = src.g;
      if (adj) raw.aj = src.aj;
      if (src.fx && !adj) raw.fx = src.fx;
      if (src.mk && src.mk.img) raw.mk = { id: C.newLayerId(), t: {}, on: src.mk.on === 0 ? 0 : 1, bg: src.mk.bg ? 255 : 0 };
      var L = C.normLayer(raw);
      if (!L) return;
      if (!adj) {
        var s = T.create();
        T.writeRect(s, 0, 0, src.img);
        surfaces[L.id] = s;
      }
      if (L.mk) {
        var m = src.mk.img, n = m.w * m.h, d = new Uint8ClampedArray(n * 4);
        for (var i = 0; i < n; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = m.data[i]; d[i * 4 + 3] = 255; }
        var ms = T.create();
        T.writeRect(ms, src.mk.x - L.x, src.mk.y - L.y, { w: m.w, h: m.h, data: d });
        surfaces[L.mk.id] = ms;
      }
      doc.layers.push(L);
    });
    if (gr.length) {                                        // only the groups that kept a layer
      var used = {};
      doc.layers.forEach(function (L) { if (L.g) C.groupPath({ gr: gr }, L.g).forEach(function (g) { used[g.id] = 1; }); });
      gr = gr.filter(function (g) { return used[g.id]; });
      if (gr.length) doc.gr = gr;
    }
    resetDoc(doc, surfaces);
    PL.showEditor();
    PL.changed();
  };
  // A project from an .orosphoto (io.js applyPackage): a normalised
  // doc with fresh ids and its surfaces, every tile dirty, so the
  // first save writes it all.
  PL.newFromDoc = function (doc, surfaces) {
    resetDoc(doc, surfaces);
    PL.showEditor();
    PL.changed();
  };
  // CONT-1 W4: tell the shell which picture project is open (continue.js
  // keeps the reference and the name only, never the picture). On
  // opening, and once at the first tap or key after the start; nothing
  // before that, so a restored project never hides the other device's.
  var contLive = false;
  PL.contNote = function () {
    if (!contLive) return;
    try {
      var W = window.parent !== window ? window.parent.orosContinue : null;
      var d = W ? st.doc : null;
      if (d && typeof d.id === "string" && C.ID_RE.test(d.id))
        W.note("photolab", { target: { id: d.id }, title: String(d.name || "") || "Untitled" });
    } catch (e) {}
  };
  (function () {
    if (typeof document === "undefined") return;   // Node tests load parts of this file
    var once = function () {
      document.removeEventListener("pointerdown", once, true);
      document.removeEventListener("keydown", once, true);
      contLive = true;
      PL.contNote();
    };
    document.addEventListener("pointerdown", once, true);
    document.addEventListener("keydown", once, true);
  })();
  PL.openProject = function (id) {
    var fs = PL.fs();
    if (!fs) { PL.toast(PL.t("msg.noDisk")); return Promise.resolve(false); }
    return PL.closeProject(true).then(function () {
      PL.busy(true);
      return splitConflicts(fs, id).then(function () {
        return PL.ST.load(fs, C, T, id, st.known);
      });
    }).then(function (r) {
      PL.busy(false);
      resetDoc(r.doc, r.surfaces);
      st.missing = r.missing;
      if (r.missing) PL.toast(PL.t("msg.missingTiles"));
      PL.showEditor();
      PL.contNote();
      return true;
    }, function () {
      PL.busy(false);
      PL.toast(PL.t("msg.openFail"));
      return false;
    });
  };
  // Vault Drive keeps another device's version as a conflict copy:
  // each one becomes its own project, never lost (store.splitConflict).
  function splitConflicts(fs, id) {
    return PL.ST.conflicts(fs, id).then(function (files) {
      var chain = Promise.resolve();
      files.forEach(function (f) {
        chain = chain.then(function () {
          return PL.ST.splitConflict(fs, C, id, f, C.newProjectId(), PL.t("doc.otherDevice"), Date.now()).then(function (doc) {
            setIndex(C.upsertEntry(index, doc), true);
            PL.toast(PL.t("msg.conflictKept", { name: doc.name }));
          }, function () {});
        });
      });
      return chain;
    }, function () {});
  }
  PL.closeProject = function (quiet) {
    if (!st.doc) return Promise.resolve(true);
    PL.tools.cancel();
    if (PL.tools.transforming()) PL.tools.endTransform(true);
    return PL.saveNow().then(function () {
      if (!quiet) {
        st.doc = null; st.surfaces = {}; st.sel = null; st.hist.clear(); document.body.classList.remove("editing"); PL.home.render();
        PL.prefs.doc = ""; PL.savePrefs();
      }
      return true;
    });
  };
  PL.renameDoc = function (name) {
    name = C.cleanName(name);
    if (!name || !st.doc || name === st.doc.name) return;
    PL.docChange(PL.t("step.rename"), function () { st.doc.name = name; }, []);
  };
  PL.deleteProject = function (id) {
    var entry = null;
    index.projects.forEach(function (e) { if (e.id === id) entry = e; });
    if (!entry) return;
    var keep = JSON.parse(JSON.stringify(entry)), undone = false;
    setIndex(C.removeEntry(index, id, Date.now()), true);
    PL.home.render();
    PL.undoToast(PL.t("msg.deleted", { name: entry.name }), function () {
      undone = true;
      keep.m = Math.max(Date.now(), (index.tombs[id] || 0) + 1);
      setIndex(C.mergeIndex(index, { projects: [keep] }), true);
      PL.home.render();
    });
    setTimeout(function () {
      if (undone) return;
      var fs = PL.fs();
      if (fs) PL.ST.remove(fs, id);
    }, 9000);
  };
  PL.renameProject = function (id, name) {
    name = C.cleanName(name);
    if (!name) return;
    var fs = PL.fs();
    if (!fs) return;
    PL.ST.load(fs, C, T, id, st.known).then(function (r) {
      r.doc.name = name;
      r.doc.m = Math.max(Date.now(), r.doc.m + 1);
      return fs.write(PL.ST.dirOf(id) + "/doc.json", JSON.stringify(r.doc)).then(function () {
        setIndex(C.upsertEntry(index, r.doc), true);
        PL.home.render();
      });
    }).catch(function () { PL.toast(PL.t("msg.saveFail")); });
  };

  // A project's doc.json was written outside the editor (the
  // Assistant's Undo, assist.js): its index entry follows.
  PL.putIndex = function (doc) { setIndex(C.upsertEntry(index, doc), true); };

  // ---------- Index storage + sync slice ----------
  function loadIndex() {
    var raw = null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch (e) {}
    if (raw) {
      try { index = C.normIndex(JSON.parse(raw)); return; } catch (e) {}
      try { localStorage.setItem(STORAGE_KEY + "-broken", raw); } catch (e) {}
    }
    index = C.emptyIndex();
  }
  var saveFailShown = false;
  function setIndex(next, mine) {
    index = next;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(index)); saveFailShown = false; }
    catch (e) { if (!saveFailShown) { saveFailShown = true; PL.toast(PL.t("msg.saveFail")); } }    // R30
    if (mine && window.__orosSyncApi) window.__orosSyncApi.dirty();
    PL.emit("index");
  }
  function syncApi() {
    try { return (window.parent && window.parent.orosSync) || window.orosSync || null; }
    catch (e) { return window.orosSync || null; }
  }
  function registerSync() {
    var api = syncApi();
    window.__orosSyncApi = {
      _suppress: false,
      dirty: function () { if (!this._suppress && api && typeof api.markDirty === "function") api.markDirty(); }
    };
    if (!api || typeof api.registerSlice !== "function") return;
    api.registerSlice("photolab", sliceGet, sliceSet, STORAGE_KEY, C.mergeIndex);
  }
  function sliceGet() { return C.mergeIndex(index, index); }        // canonical (R26)
  function sliceSet(incoming) {
    if (!incoming || typeof incoming !== "object") return;
    var before = JSON.stringify(index);
    window.__orosSyncApi._suppress = true;                           // R6
    try { setIndex(C.normIndex(incoming), false); } finally { window.__orosSyncApi._suppress = false; }
    if (JSON.stringify(index) === before) return;
    if (st.doc && !st.fresh) {
      var e = null;
      index.projects.forEach(function (x) { if (x.id === st.doc.id) e = x; });
      if (e && e.m > st.doc.m && !st.dirty) PL.home.offerReload();
    }
    if (!st.doc) PL.home.render();
  }

  // ---------- Palette (inheritPalette + watchPalette) ----------
  var PAL_VARS = ["--bg", "--bg-desktop", "--bar-bg", "--text", "--text-dim", "--accent", "--accent-hover",
                  "--accent-soft", "--accent-ink", "--panel-bg", "--border", "--shadow", "--danger"];
  function inheritPalette() {
    try {
      var pRoot = window.parent.document.documentElement;
      document.documentElement.setAttribute("data-theme", pRoot.getAttribute("data-theme") || "dark");
      var cs = window.parent.getComputedStyle(pRoot);
      PAL_VARS.forEach(function (v) {
        var val = cs.getPropertyValue(v).trim();
        if (val) document.documentElement.style.setProperty(v, val);
      });
    } catch (e) { /* standalone */ }
    if (PL.view) PL.view.themeChanged();
  }
  function watchPalette() {
    try {
      new MutationObserver(inheritPalette).observe(window.parent.document.documentElement,
        { attributes: true, attributeFilter: ["data-skin", "data-theme"] });
    } catch (e) { /* standalone */ }
  }

  // ---------- Deep link ----------
  function openTarget(target) {
    if (!target || typeof target !== "object") return;
    // Single app (solo.js) icon shortcut { newPic: true }.
    if (target.newPic === true) {
      if (!document.querySelector("dialog[open]")) PL.panels.newDialog();
      return;
    }
    // { newRecipe: { app, nm, steps } }: an automation drafted by the
    // Assistant or sent from another app (recipes/share.js) opens in
    // the editor; it is saved only on Save and runs only on Run.
    if (target.newRecipe) {
      if (PL.recipes && PL.recipes.draft) PL.recipes.draft(target.newRecipe);
      return;
    }
    // The Assistant's commands and their Undo (assist.js, AS-EDIT),
    // loaded on the first one.
    if (target.edit || target.editUndo) {
      assist().then(function (A) { if (target.edit) A.edit(target.edit); else A.undo(target.editUndo); }, function () {
        PL.toast(PL.t("msg.failed"));
        // the card hears it (as assist.js reports), so it does not wait
        var rq = target.edit || target.editUndo;
        try {
          var at = window.parent.orosAssistAtt;
          if (at && rq && typeof rq.key === "string" && rq.key) { at.rb = at.rb || {}; at.rb[rq.key.slice(0, 80)] = { failed: 1, why: "error" }; if (typeof at.onRb === "function") at.onRb(rq.key); }
        } catch (e) {}
      });
      return;
    }
    if (typeof target.id === "string" && C.ID_RE.test(target.id)) { PL.openProject(target.id); return; }
    var f = target.openFile;
    if (f && typeof f === "object" && typeof f.token === "string") {
      var file = null;
      try { file = window.parent.__orosTakeFile(f.token); } catch (e) {}
      if (file) PL.io.openPictureFile(file, false);
      else PL.toast(PL.t("msg.openFail"));
      return;
    }
    if (typeof f === "string") PL.io.openDiskPath(f, C.normBack(target.back));
  }
  window.__orosOpenAt = function (target) { openTarget(target); };
  var assistP = null;
  function assist() {
    if (PL.assist) return Promise.resolve(PL.assist);
    if (!assistP) {
      var v = (document.querySelector('script[src*="app.js?v="]') || {}).src || "", m = v.match(/[?&]v=([^&#]+)/);
      function load(f) {
        return new Promise(function (ok, fail) {
          var s = document.createElement("script");
          s.src = f + (m ? "?v=" + m[1] : "");
          s.onload = ok; s.onerror = function () { fail(new Error(f)); };
          document.head.appendChild(s);
        });
      }
      assistP = load("commands.js").then(function () { return load("aiedit.js"); }).then(function () { return load("assist.js"); }).then(function () {
        if (!PL.assist) throw new Error("assist");
        return PL.assist;
      });
      assistP.catch(function () { assistP = null; });
    }
    return assistP;
  }

  // AI-JOB (Chris 2026-12-21): the AI commands from Photo Lab's own menu
  PL.aiByHand = function (step) {
    return assist().then(function (A) { return A.byHand(step); }, function () { PL.toast(PL.t("ain.aiFail")); return 0; });
  };

  // ---------- Boot ----------
  PL.boot = function () {
    loadIndex();
    loadPrefs();
    inheritPalette();
    PL.panels.build();
    PL.view.attach(PL.$("cv"));
    PL.tools.wire(PL.$("cv"));
    registerSync();
    watchPalette();
    PL.home.render();
    window.addEventListener("resize", function () { PL.view.resize(); });
    window.addEventListener("pagehide", function () { PL.saveNow(); });
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") PL.saveNow(); });
    try {
      if (window.parent && window.parent !== window && typeof window.parent.__orosTakeTarget === "function") {
        var pending = window.parent.__orosTakeTarget("photolab");
        if (pending) openTarget(pending);
      }
    } catch (e) {}
  };
})();
