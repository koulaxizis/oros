// ============================================================
// orOS Photo Lab — assist.js: the Assistant's changes (AS-EDIT, wave
// PL1, v1.0.0)
// The Assistant's edit_in_app card hands Photo Lab a list of commands
// (commands.js) once the user presses Apply:
//   __orosOpenAt("photolab", { edit: { key, chat, docs: [ids], steps } })
// Photo Lab checks the commands again (it never trusts the request)
// and applies them in the editor, one project after the other: each
// project opens, every command runs as the editor's own command (one
// undo step there), and the project is saved. It keeps what Undo
// needs on this device and leaves its report for the card in the
// shell (orosAssistAtt.rb[key], as AS-RB):
//   { ok, n, d, per: [{ name, n }], cut: 0, made: 0, files, notes, tok } | { failed, why }
// export saves the picture into Pictures (files).
// Undo, from the card, the change history or this toast:
//   __orosOpenAt("photolab", { editUndo: { key, tok } })
//   → { ok } | { failed, why: "gone" | "undone" | "changed" }
// Undo writes every project's doc.json back as it was (its tiles are
// never rewritten and never removed, store.js), only if no project
// was changed since (doc.m) and every tile it names is still on the
// disk, so a late Undo never takes away newer work. Undo data:
// IndexedDB oros-photolab-assist (store "undo"), this device only,
// 30 days, 50 entries.
// ============================================================
(function () {
  "use strict";

  var PL = window.PL, st = PL.st, C = window.PhotoLabCommands, RS = window.PhotoLabRecipes;
  if (!C || !RS) return;
  var CORE = PL.C;
  function t(k, p) { return PL.t(k, p); }
  // an undo step's name: the automation step's name, else "Assistant"
  function label(op) { var k = "rc.op." + op, s = t(k); return s === k ? t("as.step") : s; }

  // ---------- undo data (this device) ----------
  var DB = "oros-photolab-assist", KEEP_MS = 30 * 864e5, KEEP_N = 50;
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
        var tr = d.transaction("undo", mode), s = tr.objectStore("undo"), out = fn(s);
        tr.oncomplete = function () { resolve(out && "result" in out ? out.result : undefined); };
        tr.onerror = tr.onabort = function () { reject(tr.error); };
      });
    });
  }
  function put(rec) { return tx("readwrite", function (s) { s.put(rec, rec.tok); }).then(prune, function () {}); }
  function get(tok) { return tx("readonly", function (s) { return s.get(tok); }).catch(function () { return null; }); }
  function prune() {
    return tx("readonly", function (s) { return s.getAll(); }).then(function (list) {
      var now = Date.now();
      list = (list || []).sort(function (a, b) { return b.at - a.at; });
      var drop = list.filter(function (r, i) { return i >= KEEP_N || now - r.at > KEEP_MS; }).map(function (r) { return r.tok; });
      if (drop.length) return tx("readwrite", function (s) { drop.forEach(function (k) { s.delete(k); }); });
    }).catch(function () {});
  }
  function newTok() {
    var b = new Uint8Array(9), s = "";
    try { crypto.getRandomValues(b); } catch (e) { for (var i = 0; i < 9; i++) b[i] = Math.floor(Math.random() * 256); }
    for (var j = 0; j < b.length; j++) s += ("0" + b[j].toString(16)).slice(-2);
    return "pe-" + s;
  }

  // ---------- the report back to the Assistant ----------
  function back(key, rep) {
    if (typeof key !== "string" || !key) return;
    try {
      var sh = window.parent && window.parent !== window ? window.parent.orosAssistAtt : null;
      if (!sh) return;
      if (!sh.rb) sh.rb = {};
      sh.rb[key.slice(0, 80)] = rep;
      if (typeof sh.onRb === "function") sh.onRb(key);
    } catch (e) {}
  }

  // AI-JOB (Chris 2026-12-21, proposal 2): while a picture waits for the
  // image AI, the dialog says where it is, and the Gate's job hears it too
  // (orosAssistAtt.rbp[key], this tab only, read by the change history).
  function waitText(w) {
    if (w && w.prov === "horde") return w.queue > 0 ? t("ai.waitQ", { q: w.queue, s: Math.max(1, Math.round(w.wait || 0)) }) : t("ai.waitHorde", { s: w.secs || 0 });
    return t("ai.waitLocal", { s: w && w.secs || 0 });
  }
  function prog(key, w) {
    if (typeof key !== "string" || !key) return;
    try {
      var sh = window.parent && window.parent !== window ? window.parent.orosAssistAtt : null;
      if (!sh) return;
      if (!sh.rbp || typeof sh.rbp !== "object") sh.rbp = {};
      if (w) sh.rbp[key.slice(0, 80)] = { at: Date.now(), prov: String(w.prov || ""), queue: +w.queue || 0, wait: +w.wait || 0, secs: +w.secs || 0 };
      else delete sh.rbp[key.slice(0, 80)];
    } catch (e) {}
  }

  // ---------- the commands in the editor ----------
  function measure(tx) {
    var c = document.createElement("canvas").getContext("2d"), F = PL.view.FONTS;
    c.font = (tx.i ? "italic " : "") + (tx.b ? "bold " : "") + tx.z + "px " + (F[tx.f] || F.sans);
    var lines = String(tx.s || "").split("\n"), w = 1;
    lines.forEach(function (l) { w = Math.max(w, Math.ceil(c.measureText(l).width)); });
    var pad = Math.ceil(tx.z * 0.25);
    return { w: w + pad * 2, h: Math.max(1, Math.round(tx.z * tx.lh / 100) * lines.length) + pad * 2 };
  }
  function env(notes) {
    return {
      notes: notes, newLayerId: function () { return CORE.newLayerId(); }, measure: measure, normFx: CORE.normFx,
      adjName: function (id) { return t("adjk." + id); }, shapeName: PL.shapeName
    };
  }
  function copy(o) { return JSON.parse(JSON.stringify(o)); }
  // One command on the open project → Promise<how many changed>.
  function runStep(s, notes, flag) {
    var d = st.doc, kind = C.CATALOG[s.op].kind, k = C.apply(copy(d), s, env(notes));
    if (!k) return Promise.resolve(0);
    if (kind === "doc") {
      var owners = s.op === "remove" ? CORE.tileOwners(d).map(function (o) { return o.id; }) : [];
      var n = 0;
      PL.docChange(label(s.op), function () {
        n = C.apply(st.doc, s, env(notes));
        st.doc.layers = st.doc.layers.map(function (L) { return CORE.normLayer(L) || L; });
      }, owners);
      return Promise.resolve(n);
    }
    if (kind === "size") {
      var p;
      if (s.op === "crop") { var r = C.cropRect(d.w, d.h, s); PL.cropTo(r, label("crop")); }
      else if (s.op === "canvas") PL.ops.canvasSize(Math.round(s.w), Math.round(s.h), s.pos);
      else if (s.op === "resize") { var z = C.resizeTo(d.w, d.h, s); p = PL.ops.resizeImage(z.w, z.h); }
      else if (s.op === "rotate") p = PL.ops.rotateAny(s.deg);
      else if (s.op === "flip") p = PL.ops.flipImage(s.dir === "h");
      return Promise.resolve(p).then(function () { return k; });
    }
    if (s.op === "watermark") { PL.recipes.watermark(s); return Promise.resolve(1); }
    if (kind === "ai") return PL.aiedit ? PL.aiedit.run(s, notes, flag) : Promise.resolve(0);   // PL-AI
    // pixels (and dup): each picked layer in turn, the whole layer
    var list = C.pick(d, s).map(function (L) { return L.id; }), done = 0, chain = Promise.resolve();
    var j = s.op === "dup" ? null : RS.job(s);
    list.forEach(function (id) {
      chain = chain.then(function () {
        if (CORE.findLayer(st.doc, id) < 0) return;
        PL.selectLayer(id, false);
        if (s.op === "dup") { PL.ops.duplicate(); done++; return; }
        var tg = j.kind === "adjust" ? PL.ops.adjustTarget() : PL.ops.filterTarget();
        if (!tg) return;
        return (j.kind === "adjust" ? PL.ops.applyAdjust(tg, j.id, j.p, label(s.op)) : PL.ops.applyFilter(tg, j.id, j.p, label(s.op))).then(function () { done++; });
      });
    });
    return chain.then(function () { return done; });
  }
  // GX-2: out (a local write folder or a folder of Claude's) gets a copy
  var saved = [], outFail = [];
  function exportPic(s) {
    return PL.io.renderOut(s.fmt, s.quality / 100, 1).then(function (blob) {
      if (!blob) return null;
      var ext = s.fmt === "webp" && blob.type !== "image/webp" ? "png" : PL.io.extOf(s.fmt), name = PL.io.fileName(ext);
      return PL.io.saveToPictures(blob, name).then(function (p) {
        if (p) saved.push(p);
        if (!s.out) return p;
        var G = null;
        try { G = window.parent && window.parent !== window && window.parent.orosGate && typeof window.parent.orosGate.exportAll === "function" ? window.parent.orosGate : null; } catch (e) { G = null; }
        if (!G) { outFail.push({ to: s.out, why: "gateOff" }); return p; }
        return Promise.resolve(G.exportAll([s.out], [{ name: name, blob: blob }], "export")).then(function (r) {
          saved = saved.concat(r.saved); outFail = outFail.concat(r.outFail); return p;
        }, function () { outFail.push({ to: s.out, why: "error" }); return p; });
      });
    });
  }

  // A small progress dialog with Stop.
  function progress(text, onStop, btn) {
    var d = PL.el("dialog", "dlg"), f = PL.el("div", "dlg-form"), p = PL.el("p", "hint", text), a = PL.el("div", "dlg-actions"), b = PL.el("button", "btn", btn || t("as.stop"));
    b.type = "button";
    f.appendChild(PL.el("h2", "dlg-title", t("app.name")));
    f.appendChild(p);
    a.appendChild(b);
    f.appendChild(a);
    d.appendChild(f);
    document.body.appendChild(d);
    function close() { try { d.close(); } catch (e) {} d.remove(); }
    b.addEventListener("click", function () { onStop(); close(); });
    d.addEventListener("cancel", function (e) { e.preventDefault(); onStop(); close(); });
    d.showModal();
    return { set: function (s) { p.textContent = s; }, close: close };
  }

  var busy = false;
  // PL-AI: create, a NEW project from a picture file in Claude's folders
  function create(key, s) {
    if (busy || !PL.aiedit || !PL.fs()) { PL.toast(t("as.bad")); back(key, { failed: 1, why: busy ? "busy" : "gone" }); return; }
    busy = true;
    PL.saveNow().then(function () { return PL.aiedit.create(s); }).then(function (r) {
      busy = false;
      // nothing that existed changed: the new project is the owner's to keep or delete (no Undo deletes it)
      back(key, { ok: 1, n: 0, d: 0, per: [{ name: r.name, n: 1 }], cut: 0, made: 1, files: 0, notes: [], tok: "" });
      PL.toast(t("ai.made", { name: r.name }));
    }, function (e) {
      busy = false;
      back(key, { failed: 1, why: e && e.note === "aiOutside" ? "outside" : "nofile", notes: [e && e.note || "aiNoFile"] });
    });
  }
  function edit(rq) {
    var key = rq && typeof rq.key === "string" ? rq.key : "";
    var chk = C.check(rq && rq.steps), known = {};
    if (chk.ok && chk.steps[0].op === "create") { create(key, chk.steps[0]); return; }
    PL.index().projects.forEach(function (e) { known[e.id] = e; });
    var ids = rq && Array.isArray(rq.docs) ? rq.docs.filter(function (id) { return typeof id === "string" && known[id]; }).slice(0, 500) : [];
    if (!chk.ok || !ids.length || busy || !PL.fs()) {
      PL.toast(t("as.bad"));
      back(key, { failed: 1, why: !chk.ok ? "bad" : busy ? "busy" : "gone" });
      return;
    }
    busy = true;
    PL.tools.cancel();
    if (PL.tools.transforming()) PL.tools.endTransform(true);
    var steps = chk.steps, notes = [], snaps = [], per = [], total = 0, files = 0, stopped = false, aiFailed = false;
    var first = st.doc ? st.doc.id : "";
    var dlg = progress(ids.length > 1 ? t("as.working", { n: ids.length }) : t("as.working1"), function () { stopped = true; });
    PL.aiOnWait = function (w) { dlg.set(waitText(w)); prog(key, w); };
    var chain = Promise.resolve();
    ids.forEach(function (id, i) {
      chain = chain.then(function () {
        if (stopped) return;
        if (ids.length > 1) dlg.set(t("as.doing", { i: i + 1, n: ids.length, name: known[id].name }));
        var open = st.doc && st.doc.id === id ? PL.saveNow() : PL.openProject(id);
        return open.then(function (ok) {
          if (ok === false || !st.doc || st.doc.id !== id) { if (notes.indexOf("openFail") < 0) notes.push("openFail"); return; }
          return PL.saveNow().then(function () {
            var before = copy(st.doc), k = 0, c2 = Promise.resolve(), flag = {};
            if (st.sel) { st.sel = null; PL.view.selChanged(); }
            steps.forEach(function (s) {
              c2 = c2.then(function () {
                // AI-FIX (Chris 2026-12-21): a failed AI step ends this
                // picture's steps, so no save shows a picture it did not make
                if (stopped || flag.failed) return;
                if (C.CATALOG[s.op].kind === "out") return exportPic(s).then(function (p) { if (p) files++; }, function (e) {
                  if (!e || e.message !== "aiAvif") throw e;
                  if (notes.indexOf("aiAvif") < 0) notes.push("aiAvif");   // IMG-ENC: an AI picture keeps its mark, so no AVIF
                });
                return runStep(s, notes, flag).then(function (n) { k += n; if (flag.failed) { aiFailed = true; if (notes.indexOf("aiStopped") < 0) notes.push("aiStopped"); } });
              });
            });
            return c2.then(function () { return PL.saveNow(); }).then(function () {
              if (!k) return;
              snaps.push({ id: id, before: before, m: st.doc.m });
              per.push({ name: st.doc.name, n: k });
              total += k;
            });
          });
        });
      });
    });
    chain.then(function () { return finish(null); }, function (e) {
      try { console.error("[orOS] photolab: the Assistant's change failed", e); } catch (x) {}
      return finish(e);
    });
    function finish(err) {
      busy = false;
      PL.aiOnWait = null;
      prog(key, null);
      dlg.close();
      var rec = snaps.length ? { tok: newTok(), at: Date.now(), docs: snaps } : null;
      return (rec ? put(rec) : Promise.resolve()).then(function () {
        // the picture that was open comes back; one changed picture stays open
        var show = snaps.length === 1 ? snaps[0].id : first;
        var p = show && (!st.doc || st.doc.id !== show) ? PL.openProject(show) : !show && ids.length > 1 ? PL.closeProject(false) : Promise.resolve();
        return p.then(function () {
          var rep = err && !rec ? { failed: 1, why: "error" }
            : aiFailed && !rec && !files ? { failed: 1, why: "ai", notes: notes.slice() }
            : { ok: 1, n: total, d: snaps.length, per: per.slice(0, 50), cut: 0, made: 0, files: files, notes: notes.slice(), tok: rec ? rec.tok : "" };
          if (stopped) rep.stopped = 1;
          if (rep.ok && saved.length) rep.saved = saved.slice(0, 60);
          if (rep.ok && outFail.length) rep.outFail = outFail.slice(0, 4);
          saved = []; outFail = [];
          back(key, rep);
          var msg = stopped ? t("as.stopped") : !total ? (files ? t("as.files", { n: files }) : t("as.done0"))
            : (snaps.length === 1 ? t("as.done1", { n: total }) : t("as.done", { n: total, d: snaps.length })) + (files ? " " + t("as.files", { n: files }) : "");
          if (rec) PL.undoToast(msg, function () { undo({ tok: rec.tok }); });
          else PL.toast(msg);
        });
      });
    }
  }

  // ---------- Undo ----------
  function readDisk(fs, id) {
    return fs.read(PL.ST.dirOf(id) + "/doc.json").then(function (b) { return b && typeof b.text === "function" ? b.text() : String(b || ""); })
      .then(function (s) { return CORE.normDoc(JSON.parse(s)); }).catch(function () { return null; });
  }
  function tilesThere(fs, doc) {
    var ok = true, chain = Promise.resolve();
    CORE.tilesOf(doc).forEach(function (n) {
      chain = chain.then(function () { if (ok) return fs.stat(PL.ST.tilePath(doc.id, n)).catch(function () { ok = false; }); });
    });
    return chain.then(function () { return ok; });
  }
  function undo(rq) {
    var key = rq && typeof rq.key === "string" ? rq.key : "", tok = rq && typeof rq.tok === "string" ? rq.tok : "", fs = PL.fs();
    function no(why, msg) { PL.toast(t(msg)); back(key, { failed: 1, why: why }); }
    return get(tok).then(function (rec) {
      if (!rec || !Array.isArray(rec.docs) || !fs) return no("gone", "as.gone");
      if (rec.st === "undone") return no("undone", "as.gone");
      if (busy) return no("busy", "as.bad");
      var first = st.doc ? st.doc.id : "";
      return PL.saveNow().then(function () {
        var now = {}, why = "";
        var c = Promise.resolve();
        rec.docs.forEach(function (s) {
          c = c.then(function () {
            if (why) return;
            return readDisk(fs, s.id).then(function (d) {
              if (!d || d.m !== s.m) { why = "changed"; return; }
              now[s.id] = d;
              return tilesThere(fs, s.before).then(function (ok) { if (!ok) why = "gone"; });
            });
          });
        });
        return c.then(function () {
          if (why) return no(why, why === "gone" ? "as.gone" : "as.changed");
          var w = Promise.resolve();
          rec.docs.forEach(function (s) {
            w = w.then(function () {
              var d = CORE.normDoc(s.before);
              d.m = Math.max(Date.now(), now[s.id].m + 1);
              return fs.write(PL.ST.dirOf(s.id) + "/doc.json", JSON.stringify(d)).then(function () {
                PL.putIndex(d);
                // the thumbnail follows: the project opens once
                return PL.openProject(s.id).then(function () { if (st.doc && st.doc.id === s.id) return PL.io.saveThumb(); });
              });
            });
          });
          return w.then(function () {
            rec.st = "undone";
            rec.docs = rec.docs.map(function (s) { return { id: s.id }; });
            return put(rec);
          }).then(function () {
            if (first && (!st.doc || st.doc.id !== first)) return PL.openProject(first);
            if (!first) return PL.closeProject(false);
          }).then(function () {
            PL.toast(t("as.undone"));
            back(key, { ok: 1 });
          });
        });
      });
    });
  }

  // ---------- by hand (Chris 2026-12-21: everything without the Assistant too) ----------
  // One AI command (generate, fill, expand) on the open picture from
  // Photo Lab's own menu: the same checks and code as the Assistant's,
  // one undo step, the wait shown, what went wrong said in the app.
  function byHand(raw) {
    if (busy || !st.doc) { PL.toast(t("as.bad")); return Promise.resolve(0); }
    var chk = C.check([raw]);
    if (!chk.ok) { PL.toast(t("ai.badArgs")); return Promise.resolve(0); }
    busy = true;
    var notes = [], flag = {}, hidden = false;
    var dlg = progress(t("ai.working"), function () { hidden = true; }, t("ai.hide"));
    PL.aiOnWait = function (w) { if (!hidden) dlg.set(waitText(w)); };
    return PL.saveNow().then(function () { return runStep(chk.steps[0], notes, flag); }).then(function (n) {
      return PL.saveNow().then(function () { return n; });
    }).then(function (n) {
      busy = false; PL.aiOnWait = null; dlg.close();
      var bad = notes.filter(function (k) { return k !== "aiFellBack"; });
      var k = "ain." + (bad[0] || "aiFail");
      if (flag.failed || !n) PL.toast(t(k) === k ? t("ain.aiFail") : t(k));
      else PL.toast(notes.indexOf("aiFellBack") >= 0 ? t("ain.aiFellBack") : t("ai.done"));
      return n;
    }, function (e) {
      busy = false; PL.aiOnWait = null; dlg.close();
      try { console.error("[orOS] photolab AI by hand", e); } catch (x) {}
      PL.toast(t("ain.aiFail"));
      return 0;
    });
  }

  PL.assist = { edit: edit, undo: undo, byHand: byHand, waitText: waitText };
})();
