// ============================================================
// orOS recipes — core.js: automations without code (v1.1.0)
// An automation ("recipe") is a named list of steps, kept as DATA,
// never code: each app has a catalog of the steps it knows, and a
// step whose op or arguments its catalog does not accept is never
// run. Catalogs: atelier/recipesteps.js, layout/recipesteps.js,
// photolab/recipesteps.js (the last two through recipes/ui.js).
// Synced slice "recipes" (oros-recipes), one record for every app:
//   { ver: 1,
//     list: [{ sv?, id "rc-…", m, app, nm, steps[{ op, …args }], pos }] ≤ 200
//     sv:   { t, by: "claude" | "assistant" } (RC-SAVED, 1.1.0): saved
//           by the owner from a draft that Claude (orOS Gate) or the
//           Assistant proposed (propose_automation), at t; change_history
//           lists it. First key on purpose: a device with 1.0.0 drops it,
//           and at an equal m the larger JSON wins ('{"sv"' > '{"id"'),
//           so an older device's copy never takes it away
//     dt:   { id: m }   tombstones of removed recipes }
// The slice keeps steps it cannot check (an op from a newer orOS)
// byte for byte: JSON values only, keys sorted, capped, so a device
// running older code never strips a newer device's steps (the
// lesson of designkit K1). check() is what decides what may run.
// Merge: per recipe the newer m wins (equal m: the larger canonical
// JSON); a tombstone removes recipes not newer than it.
// Pure: no DOM. Exposes window.orosRecipes (browser) or module.exports.
// ============================================================
(function (root) {
  "use strict";

  var VER = 1, MAX = 200, MAX_STEPS = 40, MAX_NAME = 80, MAX_BYTES = 20000;
  var BY = ["claude", "assistant"];   // RC-SAVED: who proposed a draft
  var ID = /^rc-[a-z0-9]{6,24}$/, APP = /^[a-z][a-z0-9]{1,23}$/, OP = /^[a-z][a-zA-Z0-9]{0,30}$/;
  var KEY = /^[a-z][a-zA-Z0-9]{0,30}$/;
  var COLOR = /^#[0-9a-f]{6}$/;
  var FONT = /^(sans|serif|mono|fs_[a-z0-9]+(_[a-z0-9]+)*)$/;

  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function stamp(v) { return isNum(v) && v > 0 ? Math.floor(v) : 0; }
  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  function clean(s, max) { return typeof s === "string" ? s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").slice(0, max) : ""; }

  // ---------- 1. Plain JSON, kept as it is ----------
  // A JSON value with sorted keys, or undefined when it is not one
  // (functions, NaN, too deep).
  function plain(v, depth) {
    if (depth > 6) return undefined;
    if (v === null || typeof v === "boolean") return v;
    if (typeof v === "number") return isFinite(v) ? v : undefined;
    if (typeof v === "string") return clean(v, 5000);
    if (Array.isArray(v)) {
      var a = [];
      for (var i = 0; i < v.length && i < 100; i++) { var x = plain(v[i], depth + 1); if (x === undefined) return undefined; a.push(x); }
      return a;
    }
    if (typeof v === "object") {
      var o = {}, keys = Object.keys(v).sort();
      for (var j = 0; j < keys.length && j < 40; j++) {
        if (!KEY.test(keys[j])) return undefined;
        var y = plain(v[keys[j]], depth + 1);
        if (y === undefined) return undefined;
        o[keys[j]] = y;
      }
      return o;
    }
    return undefined;
  }
  function rawStep(s) {
    if (!s || typeof s !== "object" || Array.isArray(s) || typeof s.op !== "string" || !OP.test(s.op)) return null;
    var o = plain(s, 0);
    return o && typeof o === "object" ? o : null;
  }

  function normRecipe(x) {
    if (!x || typeof x !== "object" || !ID.test(x.id) || !APP.test(x.app)) return null;
    var m = stamp(x.m);
    if (!m) return null;
    var steps = [];
    (Array.isArray(x.steps) ? x.steps : []).slice(0, MAX_STEPS).forEach(function (s) {
      var r = rawStep(s);
      if (r) steps.push(r);
    });
    var o = {}, sv = savedBy(x.sv);
    if (sv) o.sv = sv;
    o.id = x.id; o.m = m; o.app = x.app; o.nm = clean(x.nm, MAX_NAME).trim(); o.steps = steps; o.pos = isNum(x.pos) ? Math.round(x.pos * 1000) / 1000 : 0;
    if (JSON.stringify(o).length > MAX_BYTES) return null;
    return o;
  }

  // RC-SAVED: who proposed the draft the owner saved, or null
  function savedBy(v) {
    if (!v || typeof v !== "object" || Array.isArray(v) || BY.indexOf(v.by) < 0) return null;
    var t = stamp(v.t);
    return t ? { by: v.by, t: t } : null;
  }
  function draftBy(x) { return x && typeof x === "object" && BY.indexOf(x.by) >= 0 ? x.by : ""; }

  function newer(a, b) {
    if (!a) return b;
    if (!b) return a;
    if (a.m !== b.m) return a.m > b.m ? a : b;
    return JSON.stringify(a) >= JSON.stringify(b) ? a : b;
  }
  function byPos(a, b) { return a.pos - b.pos || cmp(a.id, b.id); }

  // merge(a, b) with b optional: also the normalizer
  function merge(A, B) {
    var a = A && typeof A === "object" ? A : {}, b = B && typeof B === "object" ? B : {};
    var dt = {};
    [a.dt, b.dt].forEach(function (t) {
      if (!t || typeof t !== "object") return;
      Object.keys(t).forEach(function (id) {
        var m = stamp(t[id]);
        if (ID.test(id) && m) dt[id] = Math.max(dt[id] || 0, m);
      });
    });
    var by = {};
    [a.list, b.list].forEach(function (l) {
      (Array.isArray(l) ? l : []).forEach(function (x) {
        var r = normRecipe(x);
        if (r) by[r.id] = newer(by[r.id], r);
      });
    });
    var list = Object.keys(by).map(function (id) { return by[id]; })
      .filter(function (r) { return !(dt[r.id] >= r.m); }).sort(byPos).slice(0, MAX);
    var dto = {};
    Object.keys(dt).sort().forEach(function (id) { dto[id] = dt[id]; });
    return { ver: VER, list: list, dt: dto };
  }
  function empty() { return { ver: VER, list: [], dt: {} }; }

  // ---------- 2. Catalogs: what may run ----------
  // A catalog: { op: { args: { name: spec }, kind } } with spec
  //   { t: "str", max, req }   { t: "color", req }   { t: "ink", req }   { t: "font", req }
  //   { t: "num", lo, hi, def, req, dp (decimals, default 2) }   { t: "int", lo, hi, def }
  //   { t: "enum", v: [...], def }   { t: "bool", def }
  //   { t: "list", of: spec, min, max }   { t: "obj", f: { name: spec } }
  // arg() returns the clean value, or undefined (invalid / missing).
  function arg(spec, v) {
    switch (spec.t) {
      case "str":
        if (typeof v !== "string") return spec.req ? undefined : "";
        v = clean(v, spec.max || 500);
        return spec.req && !v ? undefined : v;
      case "color":
        v = typeof v === "string" ? v.toLowerCase() : "";
        if (COLOR.test(v)) return v;
        return spec.req ? undefined : "";
      // ink (Layout, Chris 2026-11-29 Γ6): #rrggbb, cmyk(c,m,y,k) in % or a swatch's name
      case "ink":
        v = typeof v === "string" ? clean(v, 60) : "";
        if (COLOR.test(v.toLowerCase())) return v.toLowerCase();
        var ck = /^cmyk\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/i.exec(v);
        if (ck) {
          var cv = [ck[1], ck[2], ck[3], ck[4]].map(Number);
          return cv.every(function (x) { return isFinite(x) && x >= 0 && x <= 100; }) ? "cmyk(" + cv.map(function (x) { return Math.round(x * 10) / 10; }).join(",") + ")" : (spec.req ? undefined : "");
        }
        if (/^#|^cmyk\(/i.test(v)) return spec.req ? undefined : "";
        return v || (spec.req ? undefined : "");
      case "font":
        if (typeof v === "string" && v.length <= 63 && FONT.test(v)) return v;
        return spec.req ? undefined : "";
      case "num": case "int":
        if (!isNum(v)) return spec.req ? undefined : spec.def;
        v = Math.min(spec.hi, Math.max(spec.lo, v));
        var dp = spec.dp > 2 ? Math.pow(10, Math.min(6, spec.dp)) : 100;      // dp: more decimals (a paper's thickness)
        return spec.t === "int" ? Math.round(v) : Math.round(v * dp) / dp;
      case "enum":
        return spec.v.indexOf(v) >= 0 ? v : spec.def;
      case "bool":
        return v === true || v === 1 ? 1 : v === false || v === 0 ? 0 : (spec.def ? 1 : 0);
      case "list":
        if (!Array.isArray(v)) return undefined;
        var out = [];
        for (var i = 0; i < v.length && out.length < (spec.max || 20); i++) {
          var x = arg(spec.of, v[i]);
          if (x !== undefined) out.push(x);
        }
        return out.length >= (spec.min || 0) ? out : undefined;
      case "obj":
        if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
        var o = {};
        var keys = Object.keys(spec.f);
        for (var k = 0; k < keys.length; k++) {
          var y = arg(spec.f[keys[k]], v[keys[k]]);
          if (y === undefined) return undefined;
          o[keys[k]] = y;
        }
        return o;
    }
    return undefined;
  }
  // One step through the catalog: { op, …args } in the catalog's
  // order, or null (unknown op, or a required argument missing).
  function normStep(s, catalog) {
    if (!s || typeof s !== "object" || typeof s.op !== "string" || !catalog || !Object.prototype.hasOwnProperty.call(catalog, s.op)) return null;
    var def = catalog[s.op], o = { op: s.op };
    var names = Object.keys(def.args || {});
    for (var i = 0; i < names.length; i++) {
      var v = arg(def.args[names[i]], s[names[i]]);
      if (v === undefined) return null;
      o[names[i]] = v;
    }
    return o;
  }
  // What of a recipe may run here: { steps: [clean steps], skipped: n }
  function check(recipe, catalog) {
    var steps = [], skipped = 0;
    ((recipe && recipe.steps) || []).forEach(function (s) {
      var c = normStep(s, catalog);
      if (c) steps.push(c); else skipped++;
    });
    return { steps: steps, skipped: skipped };
  }

  var rand = (function () {
    var c = root && root.crypto;
    return function (n) {
      var s = "", A = "abcdefghijklmnopqrstuvwxyz0123456789", b = new Uint8Array(n);
      if (c && c.getRandomValues) c.getRandomValues(b);
      else for (var i = 0; i < n; i++) b[i] = Math.floor(Math.random() * 256);
      for (var j = 0; j < n; j++) s += A[b[j] % 36];
      return s;
    };
  })();
  function newId() { return "rc-" + rand(12); }

  // The recipes of one app, in order.
  function ofApp(data, app) { return (data && data.list || []).filter(function (r) { return r.app === app; }); }

  // GX-3 (Chris 2026-11-21 «εφάρμοσε το για όλα τα apps που έχουν
  // exports»): the export steps of the apps' edit_in_app commands. For each
  // document and each step, make(id, step) gives its files ([{ name, blob }])
  // and the shell's orOS Gate saves them into step.out (gate.js exportAll:
  // a local write folder or a folder of Claude's, never over a file).
  // → { saved, outFail }, as the app's report carries them.
  function gateOf() {
    try { var p = root.parent && root.parent !== root ? root.parent : null; return p && p.orosGate && typeof p.orosGate.exportAll === "function" ? p.orosGate : null; } catch (e) { return null; }
  }
  // a step that makes a file into out: export, or Studio's measure (G-S2)
  function isOut(st) { return !!st && (st.op === "export" || (st.op === "measure" && typeof st.out === "string")); }
  function runOuts(ids, steps, make) {
    var outs = (steps || []).filter(isOut), ex = { saved: [], outFail: [] };
    if (!outs.length) return Promise.resolve(ex);
    var G = gateOf();
    return (ids || []).reduce(function (pr, id) {
      return pr.then(function () {
        return outs.reduce(function (p2, st) {
          return p2.then(function () {
            if (!G) { ex.outFail.push({ to: st.out, why: "gateOff" }); return; }
            return Promise.resolve().then(function () { return make(id, st); }).then(function (fl) {
              if (fl === null) return;   // nothing to make for this one (a workbook's other sheets)
              var why = fl && !Array.isArray(fl) && typeof fl.why === "string" && /^[a-zA-Z]{1,30}$/.test(fl.why) ? fl.why : "error";   // the app's reason, a short code
              fl = (Array.isArray(fl) ? fl : []).filter(function (f) { return f && f.blob && typeof f.name === "string"; });
              if (!fl.length) { ex.outFail.push({ to: st.out, why: why }); return; }
              return Promise.resolve(G.exportAll([st.out], fl, "export")).then(function (r) {
                ex.saved = ex.saved.concat(r && r.saved || []);
                ex.outFail = ex.outFail.concat(r && r.outFail || []);
              });
            }).then(null, function () { ex.outFail.push({ to: st.out, why: "error" }); });
          });
        }, Promise.resolve());
      });
    }, Promise.resolve()).then(function () { return ex; });
  }
  // An app's own Export run with its save dialog swapped for a sink (the
  // app's dialogHost() returns root.__orosExportSink while it is set):
  // → the files it saved, once they stop coming (or after ms).
  function capture(fn, ms) {
    if (root.__orosExportSink) return Promise.resolve([]);
    var got = [], last = 0, end = Date.now() + (ms || 90000);
    root.__orosExportSink = { saveFile: function (o) {
      if (o && o.blob && typeof o.blob.size === "number") { got.push({ name: String(o.filename || "export").slice(0, 200), blob: o.blob }); last = Date.now(); }
      return Promise.resolve({ ok: true });
    }, openFile: function () { return Promise.resolve(null); } };
    return Promise.resolve().then(fn).then(null, function () {}).then(function (v) {
      // a promise that resolved: what it saved is in; else wait for the files
      var soon = Date.now() + (v === "__done" ? 0 : 15000);
      return new Promise(function (ok) {
        (function wait() {
          var now = Date.now();
          if (now > end || (got.length && now - last > 600) || (!got.length && now > soon)) { ok(); return; }
          setTimeout(wait, 100);
        })();
      });
    }).then(function () { root.__orosExportSink = null; return got; });
  }
  // the report's saved / outFail from runOuts' result
  function outRep(rep, ex) {
    if (rep && rep.ok && ex) {
      if (ex.saved.length) rep.saved = ex.saved.slice(0, 60);
      if (ex.outFail.length) rep.outFail = ex.outFail.slice(0, 4);
    }
    return rep;
  }
  // a command module's preview: the files its export steps make
  function outFiles(steps, docs) {
    return (steps || []).filter(isOut).length * (docs || 0);
  }

  var api = {
    VER: VER, MAX: MAX, MAX_STEPS: MAX_STEPS, MAX_NAME: MAX_NAME,
    normRecipe: normRecipe, merge: merge, empty: empty, arg: arg, normStep: normStep, check: check,
    newId: newId, ofApp: ofApp, savedBy: savedBy, draftBy: draftBy, runOuts: runOuts, outRep: outRep, outFiles: outFiles, capture: capture
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.orosRecipes = api;
})(typeof window !== "undefined" ? window : this);
