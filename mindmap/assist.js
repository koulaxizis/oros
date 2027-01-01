/* ============================================================
   orOS Mind Map — assist.js: the Assistant's changes (AS-EDIT,
   wave MM1, v1.0.0)
   The Assistant's edit_in_app card hands Mind map a list of
   commands (commands.js) once the user presses Apply:
     __orosOpenAt("mindmap", { edit: { key, chat, docs: [map ids], steps } })
   Mind map checks the commands again (it never trusts the request),
   applies them to a copy of each map (commands.js work(), apply(),
   with MMCore's normalisers and newer stamps, as the app's put*() do) and merges the result
   into its data, so every changed idea is a new edit that syncs like
   any other; when the open map changes, the change is one step of
   the app's own Undo. It keeps what Undo needs on this device and
   leaves its report for the card in the shell (orosAssistAtt.rb[key],
   as AS-RB):
     { ok, n, d, per: [{ name, n }], cut: 0, notes, tok } | { failed, why }
   Undo, from the card, the change history or this notice:
     __orosOpenAt("mindmap", { editUndo: { key, tok } })
     → { ok } | { failed, why: "gone" | "undone" | "changed" }
   Undo brings every map back (commands.js restore()) only if none
   of them was changed since, so a late Undo never takes away newer
   work. Undo data: IndexedDB oros-mindmap-assist (store "undo"),
   this device only, 30 days, 50 entries. Loaded on the first request
   (mindmap.js), with commands.js.
   ============================================================ */
(function () {
  "use strict";

  var H = window.MindmapAssistHost, K = window.MindmapCommands, C = window.MMCore;
  if (!H || !K || !C) return;
  var t = H.t;

  /* ---------- undo data (this device) ---------- */
  var DB = "oros-mindmap-assist", KEEP_MS = 30 * 864e5, KEEP_N = 50;
  var dbP = null;
  function db() {
    if (!dbP) {
      dbP = new Promise(function (resolve, reject) {
        var rq;
        try { rq = indexedDB.open(DB, 1); } catch (e) { reject(e); return; }
        rq.onupgradeneeded = function () { if (!rq.result.objectStoreNames.contains("undo")) rq.result.createObjectStore("undo"); };
        rq.onsuccess = function () { resolve(rq.result); };
        rq.onerror = function () { reject(rq.error); };
      });
      dbP.catch(function () { dbP = null; });
    }
    return dbP;
  }
  function tx(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var tr = d.transaction("undo", mode), st = tr.objectStore("undo"), out = fn(st);
        tr.oncomplete = function () { resolve(out && "result" in out ? out.result : undefined); };
        tr.onerror = tr.onabort = function () { reject(tr.error); };
      });
    });
  }
  function put(rec) {
    return tx("readwrite", function (st) { st.put(rec, rec.tok); }).then(prune, function () {});
  }
  function get(tok) { return tx("readonly", function (st) { return st.get(tok); }).catch(function () { return null; }); }
  function prune() {
    return tx("readonly", function (st) { return st.getAll(); }).then(function (list) {
      var now = Date.now();
      list = (list || []).sort(function (a, b) { return b.at - a.at; });
      var drop = list.filter(function (r, i) { return i >= KEEP_N || now - r.at > KEEP_MS; }).map(function (r) { return r.tok; });
      if (drop.length) return tx("readwrite", function (st) { drop.forEach(function (k) { st.delete(k); }); });
    }).catch(function () {});
  }
  /* what was written: equal only while nobody changed it */
  function fp(s) {
    var h = 0x811c9dc5;
    s = String(s || "");
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return s.length + ":" + (h >>> 0).toString(16);
  }
  function newTok() {
    var b = new Uint8Array(9), s = "";
    try { crypto.getRandomValues(b); } catch (e) { for (var i = 0; i < 9; i++) b[i] = Math.floor(Math.random() * 256); }
    for (var j = 0; j < b.length; j++) s += ("0" + b[j].toString(16)).slice(-2);
    return "mm-" + s;
  }

  /* ---------- the report back to the Assistant ---------- */
  function back(key, rep) {
    if (typeof key !== "string" || !key) return;
    try {
      var st = window.parent && window.parent !== window ? window.parent.orosAssistAtt : null;
      if (!st) return;
      if (!st.rb) st.rb = {};
      st.rb[key.slice(0, 80)] = rep;
      if (typeof st.onRb === "function") st.onRb(key);
    } catch (e) {}
  }

  function mapJson(id) { var d = H.data(); return has(d, id) ? JSON.stringify(K.snapshot(d, id)) : ""; }
  function has(d, id) { return d.maps.some(function (mp) { return mp.id === id; }); }
  /* the maps a change wrote, as they are now */
  function stateOf(rec) { return JSON.stringify(rec.maps.map(function (x) { return mapJson(x.id); })); }

  var busy = false;
  function edit(rq) {
    var key = rq && typeof rq.key === "string" ? rq.key : "";
    var chk = K.check(rq && rq.steps);
    // MM-NEW: create first makes one new map; the commands after it fill it
    var mk = chk.ok && chk.steps[0].op === "create";
    var ids = mk ? [] : rq && Array.isArray(rq.docs) ? rq.docs.filter(function (id) { return typeof id === "string" && has(H.data(), id); }).slice(0, 300) : [];
    var held = busy || H.busy(), full = mk && H.data().maps.length >= C.MAX_MAPS;
    if (!chk.ok || (!ids.length && !mk) || held || full) {
      H.toast(t("as.bad"));
      back(key, { failed: 1, why: !chk.ok ? "bad" : held ? "busy" : full ? "full" : "gone" });
      return;
    }
    busy = true;
    var notes = [], per = [], perIds = [], total = 0, err = null;
    var rec = { tok: newTok(), at: Date.now(), maps: [] }, next = H.data(), steps = chk.steps, nid = "";
    try {
      var env = { notes: notes, now: Date.now(), newId: H.newId, untitled: t("untitled") };
      if (mk) {
        // the new map, as New map writes it; Undo brings back "no map"
        nid = H.newId();
        var none = JSON.stringify(K.snapshot(next, nid));
        next = C.merge(next, K.fresh(nid, steps[0].title, env.now));
        rec.maps.push({ id: nid, before: JSON.parse(none) });
        ids = [nid];
        steps = steps.slice(1);
      }
      ids.forEach(function (id) {
        var w = K.work(next, id), k = 0, was = JSON.stringify(K.snapshot(next, id)), isNew = id === nid;
        steps.forEach(function (s) { k += K.apply(w, s, env); });
        if (!isNew && (!k || JSON.stringify(K.snapshot(w.data, id)) === was)) return;
        if (!isNew) rec.maps.push({ id: id, before: JSON.parse(was) });
        next = C.merge(next, w.data);
        if (isNew) k++;
        per.push({ name: C.title(C.resolve(next, id).root.text, 120) || t("untitled"), n: k }); perIds.push(id); total += k;
      });
    } catch (e) {
      err = e;
      rec.maps = []; per = []; perIds = []; total = 0;
      try { console.error("[orOS] mindmap: the Assistant's change failed", e); } catch (x) {}
    }
    var changed = rec.maps.length > 0;
    if (changed) {
      H.set(next, perIds.indexOf(H.pid()) >= 0);
      rec.fp = fp(stateOf(rec));
    }
    var ex = null;
    (changed ? put(rec) : Promise.resolve()).then(function () {
      // GX-3: the export steps: each map opens and is made as by Export
      return window.orosRecipes.runOuts(ids, steps, function (id, st) {
        if (H.pid() !== id) H.open(id);
        return new Promise(function (ok) { setTimeout(ok, 200); }).then(function () { return H.exportAs(st.fmt); }).then(function (x) { return x ? [x] : []; });
      }).then(function (r) { ex = r; });
    }).then(null, function () {}).then(function () {
      busy = false;
      /* the changed map opens, so the user sees what changed */
      if (perIds.length === 1 && perIds[0] !== H.pid() && !document.querySelector("dialog[open]")) H.open(perIds[0]);
      var rep = err && !changed ? { failed: 1, why: "error" }
        : { ok: 1, n: changed ? total : 0, d: changed ? per.length : 0, per: changed ? per.slice(0, 50) : [], cut: 0, notes: notes.slice(), tok: changed ? rec.tok : "" };
      if (changed && nid) rep.made = 1;   // MM-NEW: the card says «New maps: 1»
      window.orosRecipes.outRep(rep, ex);
      back(key, rep);
      var msg = !changed ? t("as.done0") : per.length === 1 ? t("as.done1", { n: total }) : t("as.done", { n: total, d: per.length });
      if (changed) H.undoToast(msg, function () { undo({ tok: rec.tok }); });
      else H.toast(msg);
    });
  }

  function undo(rq) {
    var key = rq && typeof rq.key === "string" ? rq.key : "", tok = rq && typeof rq.tok === "string" ? rq.tok : "";
    return get(tok).then(function (rec) {
      if (!rec || !Array.isArray(rec.maps)) { H.toast(t("as.gone")); back(key, { failed: 1, why: "gone" }); return; }
      if (rec.st === "undone") { H.toast(t("as.gone")); back(key, { failed: 1, why: "undone" }); return; }
      var lost = rec.maps.some(function (x) { return !has(H.data(), x.id); });
      if (lost || fp(stateOf(rec)) !== rec.fp) { H.toast(t("as.changed")); back(key, { failed: 1, why: "changed" }); return; }
      var next = H.data(), now = Date.now(), open = false;
      rec.maps.forEach(function (x) {
        next = K.restore(next, x.id, x.before, now);
        if (x.id === H.pid()) open = true;
      });
      H.set(next, open);
      rec.st = "undone";
      rec.maps = [];   /* nothing left to undo: the copies go */
      return put(rec).then(function () {
        H.toast(t("as.undone"));
        back(key, { ok: 1 });
      });
    });
  }

  window.MindmapAssist = { edit: edit, undo: undo, fp: fp };
})();
