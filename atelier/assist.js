// ============================================================
// orOS Atelier — assist.js: the Assistant's changes (AS-EDIT, waves
// AC1 + AC2, v1.1.0)
// The Assistant's edit_in_app card hands Atelier a list of commands
// (commands.js) once the user presses Apply:
//   __orosOpenAt("atelier", { edit: { key, chat, docs: [ids], steps } })
// Atelier checks the commands again (it never trusts the request),
// applies them to the designs (AT.putDoc: the open design keeps an
// undo step), keeps what Undo needs on this device and leaves its
// report for the card in the shell (orosAssistAtt.rb[key], as AS-RB):
//   { ok, n, d, per: [{ name, n }], cut, made, files, notes, tok } | { failed, why }
// ASK-1: Atelier's own chat (chat.js) calls edit with onDone, which
// gets the same report.
// AC2: resize with copies and create make new designs (made; Undo
// removes them if unchanged since), export hands the files to the
// save dialog (files).
// Undo, from the card, the change history or this toast:
//   __orosOpenAt("atelier", { editUndo: { key, tok } })
//   → { ok } | { failed, why: "gone" | "undone" | "changed" }
// Undo puts every design back (AT.restoreDoc, as new edits) only if
// none was changed since the Assistant changed it, so a late Undo
// never takes away newer work. Undo data: IndexedDB oros-atelier-assist
// (store "undo"), this device only, 30 days, 50 entries.
// AT-PIC (Chris 2026-12-15): add what=photo and bg path name picture
// files in Claude's folders (Settings › orOS Gate, as Layout's place):
// they are read first (a cloud-only orOS Drive file in memory through
// orosVault.peek, never written back), stored as Atelier assets and
// passed to the commands as env.pics; add's cutout then removes the new
// photo's background here, on the device. Nothing in Claude's folders
// is written, moved or deleted.
// ============================================================
(function () {
  "use strict";

  var AT = window.AT, M = AT.M, AX = AT.AX, t = AT.t, el = AT.el;
  var C = window.AtelierCommands;
  if (!C) return;

  var STR = {
    en: {
      "as.working": "The Assistant is changing {n} designs…", "as.working1": "The Assistant is changing the design…",
      "as.cutting": "Background {i} of {n}…", "as.coloring": "Colouring {i} of {n}…", "as.enlarging": "Enlarging {i} of {n}…", "as.stop": "Stop",
      "as.done": "The Assistant changed {n} things in {d} designs.", "as.done1": "The Assistant changed {n} things in the design.",
      "as.done0": "Nothing needed changing.", "as.bad": "The Assistant's request could not be read. Nothing was changed.",
      "as.undone": "The Assistant's change was undone.", "as.changed": "These designs were changed since, so the Assistant's change was not undone.",
      "as.gone": "There is nothing left to undo.", "as.stopped": "Stopped. What was done stays (Undo brings it back).",
      "as.made": "The Assistant made {n} new designs.", "as.files": "{n} files are ready.",
      "as.filesTitle": "Your files", "as.save": "Save…", "as.later": "Not now"
    },
    el: {
      "as.working": "Ο Βοηθός αλλάζει {n} σχέδια…", "as.working1": "Ο Βοηθός αλλάζει το σχέδιο…",
      "as.cutting": "Φόντο {i} από {n}…", "as.coloring": "Χρωματισμός {i} από {n}…", "as.enlarging": "Μεγέθυνση {i} από {n}…", "as.stop": "Διακοπή",
      "as.done": "Ο Βοηθός άλλαξε {n} στοιχεία σε {d} σχέδια.", "as.done1": "Ο Βοηθός άλλαξε {n} στοιχεία στο σχέδιο.",
      "as.done0": "Δεν χρειάστηκε καμία αλλαγή.", "as.bad": "Το αίτημα του Βοηθού δεν διαβάστηκε. Δεν άλλαξε τίποτα.",
      "as.undone": "Η αλλαγή του Βοηθού αναιρέθηκε.", "as.changed": "Τα σχέδια άλλαξαν στο μεταξύ, γι' αυτό η αλλαγή του Βοηθού δεν αναιρέθηκε.",
      "as.gone": "Δεν έμεινε κάτι για αναίρεση.", "as.stopped": "Διακόπηκε. Ό,τι έγινε μένει (η Αναίρεση το επαναφέρει).",
      "as.made": "Ο Βοηθός έφτιαξε {n} νέα σχέδια.", "as.files": "{n} αρχεία είναι έτοιμα.",
      "as.filesTitle": "Τα αρχεία σου", "as.save": "Αποθήκευση…", "as.later": "Όχι τώρα"
    }
  };
  AT.addStrings(STR);

  // ---------- undo data (this device) ----------
  var DB = "oros-atelier-assist", KEEP_MS = 30 * 864e5, KEEP_N = 50;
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
  // A design's fingerprint: equal only while nobody changed it.
  function fp(doc) {
    var s = JSON.stringify(doc), h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return s.length + ":" + (h >>> 0).toString(16);
  }
  function newTok() {
    var b = new Uint8Array(9), s = "";
    try { crypto.getRandomValues(b); } catch (e) { for (var i = 0; i < 9; i++) b[i] = Math.floor(Math.random() * 256); }
    for (var j = 0; j < b.length; j++) s += ("0" + b[j].toString(16)).slice(-2);
    return "ae-" + s;
  }

  // ---------- the report back to the Assistant ----------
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

  var BRAND_KEY = "oros-atelier-brand";
  function brandKit() {
    try { var B = window.AtelierBrand && window.AtelierBrand.norm(JSON.parse(localStorage.getItem(BRAND_KEY) || "null")); return B && (B.colors.length || Object.keys(B.fonts).length) ? B : null; }
    catch (e) { return null; }
  }
  // An icon for a word (the library's ids and English and Greek keywords).
  function findIcon(word) {
    var L = window.ATELIER_ICONS && window.ATELIER_ICONS.list, w = String(word || "").toLowerCase().trim();
    if (!L || !w) return "star";
    var best = null, score = 0;
    L.forEach(function (ic) {
      var id = ic[0], keys = (" " + ic[2] + " " + (ic[3] || "") + " ").toLowerCase(), sc = id === w ? 4 : id.split("-").indexOf(w) >= 0 ? 3 : keys.indexOf(" " + w + " ") >= 0 ? 2 : keys.indexOf(w) >= 0 ? 1 : 0;
      if (sc > score) { score = sc; best = id; }
    });
    // PK-G: not a built-in icon's own name: a downloaded pack's icon of that name
    if (score < 4 && AT.packIcon) { var pk = AT.packIcon(w); if (pk) return pk; }
    return best || "star";
  }
  function env(notes) {
    return {
      now: AT.now(), newId: M.newId, normItem: M.normItem, notes: notes,
      textHeight: function (it) { return AX.textHeight(M.normItem(it) || it); },
      addBackground: AX.addBackground, addItem: AX.addItem, findIcon: findIcon,
      relaid: AT.io && AT.io.relaid, brand: brandKit(),
      // new texts the command leaves unstyled take My style (style.js)
      look: function (doc, role) { return AT.style ? AT.style.look(doc, role) : null; },
      newDesign: function (o) { return AX.newDesign(o, AT.now()); },
      // vector wave V5: texts to outlines, library shapes to their own outline
      textOutline: function (doc, it, nw) { var r = AX.outlineText(doc, it, nw); return !!(r && r.ids.length); },
      toPath: function (doc, it) { return AX.shapeToPath(it); },
      // checkfix (DCHK-1)
      check: window.AtelierCheck
    };
  }
  function cutPhotos(doc, st) {
    return C.pick(doc, st).filter(function (it) { return it.ax.k === "photo" && !it.ax.vid && it.a && !/-cutout\.png$/i.test(it.nm || ""); });
  }
  // ---------- AT-PIC: pictures from Claude's folders ----------
  var PIC_RX = /\.(jpe?g|png|webp|gif|bmp|tiff?|avif)$/i, MAX_PIC = 80 * 1024 * 1024;
  var SECRET_FILE = /(^\.env)|(^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$)|(\.(kdbx|kdb|pem|key|p12|pfx|jks|keystore|asc|gpg|ovpn|ppk)$)/i;
  function shellWin() { try { return window.parent && window.parent !== window ? window.parent : window; } catch (e) { return window; } }
  // as layout/pro.js normPath: a clean /internal/… path, no dot segment
  function normPath(f) {
    var s = String(f == null ? "" : f).normalize("NFC").trim().replace(/\s*›\s*/g, "/").replace(/\\/g, "/").replace(/\/+/g, "/").replace(/\/$/, "");
    if (!s || s.length > 1024) return "";
    if (s.indexOf("/internal/") !== 0) s = "/internal/" + s.replace(/^\/+/, "");
    var segs = s.slice(10).split("/");
    for (var i = 0; i < segs.length; i++) if (!segs[i] || segs[i].charAt(0) === "." || /[\u0000-\u001f]/.test(segs[i])) return "";
    return s;
  }
  function claudeFolders() {
    var l = [];
    try { var g = shellWin().orosGate; l = g && typeof g.folders === "function" ? g.folders() : []; } catch (e) { l = []; }
    return (Array.isArray(l) ? l : []).map(normPath).filter(Boolean);
  }
  function picWhy(path) {
    var n = normPath(path);
    if (!n) return "not a path on the orOS disk";
    var fl = claudeFolders();
    if (!fl.some(function (f) { return n === f || n.indexOf(f + "/") === 0; })) return "not inside one of Claude's folders (Settings › orOS Gate › Claude's folders)";
    if (SECRET_FILE.test(n.slice(n.lastIndexOf("/") + 1)) || !PIC_RX.test(n)) return "not a picture";
    return "";
  }
  function readBytes(n) {
    var W = shellWin(), V = null, F = null;
    try { V = W.orosVault && typeof W.orosVault.peek === "function" ? W.orosVault : null; F = W.orosFS || window.orosFS || null; } catch (e) {}
    try { if (V && V.isRemoteOnly && V.isRemoteOnly(n)) return V.peek(n).then(function (b) { return new Blob([b]); }); } catch (e) {}
    if (!F) return Promise.reject(new Error("no disk"));
    return Promise.resolve(F.read(n)).then(function (b) { return b instanceof Blob ? b : new Blob([b]); });
  }
  var picCache = {};
  // steps → Promise<{ pics: { path: { a, iw, ih, nm } }, fails: [notes] }>
  function loadPics(steps) {
    var want = [], pics = {}, fails = [];
    steps.forEach(function (st) {
      var p = (st.op === "add" && st.what === "photo") || st.op === "bg" ? String(st.path || "").trim() : "";
      if (p && want.indexOf(p) < 0) want.push(p);
    });
    var A = AT.A;
    var chain = Promise.resolve();
    want.forEach(function (p) {
      chain = chain.then(function () {
        var why = picWhy(p), n = normPath(p);
        if (why) { fails.push("picture not placed: " + p.slice(0, 300) + " (" + why + ")"); return; }
        if (picCache[n]) { pics[p] = picCache[n]; return; }
        return readBytes(n).then(function (blob) {
          if (blob.size > MAX_PIC) throw new Error("bigger than 80 MB");
          var name = n.slice(n.lastIndexOf("/") + 1);
          return A.importFile(new File([blob], name, { type: blob.type || "" })).then(function (r) {
            if (AT.noteUpload) AT.noteUpload(r.id);
            pics[p] = picCache[n] = { a: r.id, iw: r.w, ih: r.h, nm: name };
          }, function () { throw new Error("the file is not a picture this device can open"); });
        }).then(null, function (e) {
          fails.push("picture not placed: " + p.slice(0, 300) + " (" + (e && (e.name === "NotFoundError" || /not.?found|could not be found/i.test(String(e.message || ""))) ? "no such file" : e && e.message ? String(e.message).slice(0, 120) : "the file could not be read") + ")");
        });
      });
    });
    return chain.then(function () { return { pics: pics, fails: fails }; });
  }

  function sizeName(z) { return Math.round(z.w) + " × " + Math.round(z.h) + " " + (z.u || "px"); }

  var busy = false;
  function edit(rq) {
    var key = rq && typeof rq.key === "string" ? rq.key : "";
    // ASK-1: Atelier's own chat (chat.js) hears the report too
    var tell = rq && typeof rq.onDone === "function" ? rq.onDone : null;
    function report(rep) { back(key, rep); if (tell) { try { tell(rep); } catch (e) {} } }
    var chk = C.check(rq && rq.steps);
    var fresh = chk.ok && chk.steps[0].op === "create";
    var ids = rq && Array.isArray(rq.docs) ? rq.docs.filter(function (id) { return typeof id === "string" && AT.findDoc(id); }).slice(0, 500) : [];
    if (!chk.ok || (!ids.length && !fresh) || busy) {
      AT.toast(t("as.bad"));
      report({ failed: 1, why: !chk.ok ? "bad" : busy ? "busy" : "gone" });
      return;
    }
    // AT-DUP: delete reaches Atelier only after the owner's Delete on the
    // device (the Assistant asks, naming each design; the in-app card's
    // Apply is the owner's own press); Undo brings the designs back
    if (chk.steps[0].op === "delete") {
      if (AT.ed && AT.ed.exitText) AT.ed.exitText();
      AT.endGesture();
      if (AT.doc && ids.indexOf(AT.doc.id) >= 0) AT.goHome();
      var gone = ids.map(function (id) { return AT.findDoc(id); }).filter(Boolean).map(function (d) { return { id: d.id, name: AT.docTitle(d) }; });
      var keep = AT.removeDocs(gone.map(function (g) { return g.id; }));
      var rec0 = keep.length ? { tok: newTok(), at: Date.now(), docs: keep.map(function (d) { return { id: d.id, gone: d }; }) } : null;
      (rec0 ? put(rec0) : Promise.resolve()).then(function () {
        report({ ok: 1, n: keep.length, d: keep.length, per: gone.map(function (g) { return { name: g.name, n: 1 }; }).slice(0, 50), cut: 0, made: 0, files: 0, notes: [], tok: rec0 ? rec0.tok : "" });
        if (rec0) AT.toast(t(keep.length > 1 ? "home.deleted" : "toast.docDeleted", { n: keep.length }), t("btn.undo"), function () { undo({ tok: rec0.tok }); });
      });
      return;
    }
    busy = true;
    if (AT.ed && AT.ed.exitText) AT.ed.exitText();
    AT.endGesture();
    var steps = chk.steps, notes = [], snaps = [], made = [], per = [], files = [], total = 0, docsChanged = 0, cut = 0, saved = [], outFail = [];
    var slow = steps.some(function (s) { var k = C.CATALOG[s.op].kind; return k === "async" || k === "out" || (s.op === "add" && s.cutout); });
    var pics = {};
    // AT-PIC: the commands' env, with the pictures read first; added: the new photos
    function envP() { var e = env(notes); e.pics = pics; e.added = []; return e; }
    var CUT = window.AtelierCutout, cutOne = AT.recipes && AT.recipes.cutOne;
    var ctl = new AbortController(), stat = null, dlg = AT.$("dlg");
    if (slow) {
      AT.openDialog(t("app.name"), function (body, close) {
        stat = el("p", "hint rc-stat", ids.length > 1 ? t("as.working", { n: ids.length }) : t("as.working1"));
        body.appendChild(stat);
        var act = el("div", "dlg-actions"), b = el("button", "btn", t("as.stop"));
        b.type = "button";
        b.addEventListener("click", function () { ctl.abort(); close(); });
        act.appendChild(b);
        body.appendChild(act);
      });
    }
    // A design being changed: w the copy, before (null for one this
    // change made), k its count.
    function commit(o) {
      if (o.made) {
        AT.putDoc(o.w);
        if (o.k) { per.push({ name: AT.docTitle(AT.findDoc(o.id)), n: o.k }); total += o.k; docsChanged++; }
        return;
      }
      if (!o.k) return;
      AT.putDoc(o.w);
      var now = AT.findDoc(o.id);
      snaps.push({ id: o.id, before: o.before, fp: fp(now) });
      per.push({ name: AT.docTitle(now), n: o.k });
      total += o.k;
      docsChanged++;
    }
    // Background removal on the device; count: each counts as a change
    // (cutout); a new photo's (add cutout) is part of its add.
    function cutJobs(jobs, count) {
      if (!jobs.length) return;
      if (!CUT || !cutOne) { if (notes.indexOf("noCut") < 0) notes.push("noCut"); return; }
      var c2 = Promise.resolve();
      jobs.forEach(function (j, i) {
        c2 = c2.then(function () {
          if (ctl.signal.aborted) return;
          if (stat) stat.textContent = t("as.cutting", { i: i + 1, n: jobs.length });
          return cutOne(j.o.w, j.it, ctl.signal, j.hq).then(function () { if (count) j.o.k++; cut++; });
        });
      });
      return c2;
    }
    function oneDoc(start) {
      var works = [start], chain = Promise.resolve();
      steps.forEach(function (st) {
        chain = chain.then(function () {
          if (ctl.signal.aborted) return;
          var kind = C.CATALOG[st.op].kind;
          if (kind === "new") return;
          if (kind === "doc" || (kind === "size" && !st.copies)) {
            var cj0 = [];
            works.forEach(function (o) {
              var e = envP();
              o.k += C.apply(o.w, st, e);
              e.added.forEach(function (x) { if (x.cut) cj0.push({ o: o, it: x.it }); });
            });
            return cutJobs(cj0, false);
          }
          if (kind === "size") {
            // the designs so far are kept; their copies are the new work
            var next = [];
            works.forEach(function (o) {
              commit(o);
              o.k = 0;
              var list = st.sizes.map(function (z) {
                var p = C.ptSize(z), c = AT.io.relaid(o.w, p.w, p.h, p.unit);
                c.name = t("resize.copy", { name: AT.docTitle(o.w), size: sizeName(z) }).slice(0, 120);
                return c;
              });
              AT.addCopies(list, o.id).forEach(function (nid) {
                made.push(nid);
                next.push({ id: nid, w: JSON.parse(JSON.stringify(AT.findDoc(nid))), before: null, k: 0, made: 1 });
              });
            });
            works = next;
            return;
          }
          if (kind === "copy") {
            // AT-DUP: each design so far is kept; its copy is the new work
            var dups = [];
            works.forEach(function (o) {
              commit(o);
              o.k = 0;
              var c = JSON.parse(JSON.stringify(o.w));
              c.name = String(st.title || t("doc.copy", { name: AT.docTitle(o.w) })).slice(0, 120);
              AT.addCopies([c], o.id).forEach(function (nid) {
                made.push(nid);
                dups.push({ id: nid, w: JSON.parse(JSON.stringify(AT.findDoc(nid))), before: null, k: 0, made: 1 });
              });
            });
            works = dups;
            return;
          }
          if (kind === "out") {
            var c3 = Promise.resolve();
            works.forEach(function (o) {
              c3 = c3.then(function () {
                if (ctl.signal.aborted) return;
                return AT.io.renderFiles(M.normDoc(JSON.parse(JSON.stringify(o.w))), st).then(function (fl) {
                  // GX-2: with out, the files go there (the shell's orOS Gate checks it)
                  if (!st.out) { files = files.concat(fl); return; }
                  return outSave(st.out, fl).then(function (r) {
                    saved = saved.concat(r.saved);
                    outFail = outFail.concat(r.outFail);
                    if (r.outFail.length) files = files.concat(fl);
                  });
                });
              });
            });
            return c3;
          }
          if (st.op === "enlarge") {
            // PAI-1: Real-ESRGAN on the device, one photo after the other
            var ej = [];
            works.forEach(function (o) { C.pick(o.w, st).forEach(function (it) { if (it.ax.k === "photo" && !it.ax.vid && it.a) ej.push({ o: o, it: it }); }); });
            if (!ej.length) return;
            if (!AT.photoAI || !AT.photoAI.enlargeOne) { if (notes.indexOf("noEnlarge") < 0) notes.push("noEnlarge"); return; }
            var c5 = Promise.resolve();
            ej.forEach(function (j, i) {
              c5 = c5.then(function () {
                if (ctl.signal.aborted) return;
                if (stat) stat.textContent = t("as.enlarging", { i: i + 1, n: ej.length });
                return AT.photoAI.enlargeOne(j.it, st.factor || 2, ctl.signal).then(function (r) {
                  if (!r) return;
                  j.it.a = r.id; j.it.iw = r.w; j.it.ih = r.h; j.it.m = Math.max(AT.now(), (j.it.m || 0) + 1);
                  j.o.k++;
                }, function () { if (notes.indexOf("noEnlarge") < 0) notes.push("noEnlarge"); });
              });
            });
            return c5;
          }
          if (st.op === "translate") {
            // DTR-1: on the device, each design in place (duplicate first keeps the original)
            if (!AT.translateDesign) { if (notes.indexOf("noTranslate") < 0) notes.push("noTranslate"); return; }
            var c6 = Promise.resolve();
            works.forEach(function (o) {
              c6 = c6.then(function () {
                if (ctl.signal.aborted) return;
                return AT.translateDesign.translateDoc(o.w, st.to, { signal: ctl.signal, status: function (x) { if (stat) stat.textContent = x; } }).then(function (n) { o.k += n; }, function () { if (notes.indexOf("noTranslate") < 0) notes.push("noTranslate"); });
              });
            });
            return c6;
          }
          if (st.op === "colorize") {
            // SC: colours on the device (smartpick.js, loaded when needed)
            var cj = [];
            works.forEach(function (o) { C.pick(o.w, st).forEach(function (it) { if (it.ax.k === "photo" && !it.ax.vid && it.a) cj.push({ o: o, it: it }); }); });
            if (!cj.length || !CUT || !AT.ai || !AT.ai.smart) { if (cj.length && notes.indexOf("noCut") < 0) notes.push("noCut"); return; }
            return AT.ai.smart().then(function (SP) {
              var c4 = Promise.resolve();
              cj.forEach(function (j, i) {
                c4 = c4.then(function () {
                  if (ctl.signal.aborted) return;
                  if (stat) stat.textContent = t("as.coloring", { i: i + 1, n: cj.length });
                  return SP.colorOne(j.it, st, ctl.signal).then(function (ok) { if (ok) j.o.k++; });
                });
              });
              return c4;
            }, function () { if (notes.indexOf("noCut") < 0) notes.push("noCut"); });
          }
          var jobs = [];
          works.forEach(function (o) { cutPhotos(o.w, st).forEach(function (it) { jobs.push({ o: o, it: it, hq: !!st.hq }); }); });
          return cutJobs(jobs, true);
        });
      });
      return chain.then(function () { works.forEach(commit); });
    }
    var needPics = steps.some(function (s) { return (s.op === "add" && s.what === "photo") || (s.op === "bg" && s.path); });
    var chain = !needPics ? Promise.resolve() : loadPics(steps).then(function (r) {
      pics = r.pics;
      r.fails.forEach(function (f) { if (notes.indexOf(f) < 0) notes.push(f); });
    });
    // PK-G: the downloaded icon packs, read before an icon is added
    if (AT.packsReady && steps.some(function (s) { return s.op === "add" && s.what === "icon"; })) chain = chain.then(function () { return AT.packsReady(); }).then(null, function () {});
    if (fresh) {
      // create: the new design is made first; Undo removes it
      chain = chain.then(function () {
        var nd = C.makeNew(steps[0], env(notes));
        AT.addDocs([nd], "");
        made.push(nd.id);
        return oneDoc({ id: nd.id, w: JSON.parse(JSON.stringify(AT.findDoc(nd.id))), before: null, k: 0, made: 1 });
      });
    } else {
      ids.forEach(function (id) {
        chain = chain.then(function () {
          var src = AT.findDoc(id);
          if (!src || ctl.signal.aborted) return;
          return oneDoc({ id: id, w: JSON.parse(JSON.stringify(src)), before: JSON.parse(JSON.stringify(src)), k: 0 });
        });
      });
    }
    chain.then(function () { return finish(null); }, function (e) {
      try { console.error("[orOS] atelier: the Assistant's change failed", e); } catch (x) {}
      return finish(e);
    });
    // The files wait for a press of Save: the Apply press was in the
    // Assistant, and a save dialog needs one here.
    function offerFiles() {
      AT.openDialog(t("as.filesTitle"), function (body, close) {
        body.appendChild(el("p", "hint", t("as.files", { n: files.length })));
        var act = el("div", "dlg-actions"), no = el("button", "btn", t("as.later")), yes = el("button", "btn primary", t("as.save"));
        no.type = yes.type = "button";
        no.addEventListener("click", close);
        yes.addEventListener("click", function () { close(); saveFiles(); });
        act.appendChild(no); act.appendChild(yes);
        body.appendChild(act);
      });
    }
    function saveFiles() {
      if (files.length === 1) return AT.io.saveBlob(files[0].blob, files[0].name, files[0].blob.type, files[0].name, files[0].name.replace(/^.*(\.[a-z]+)$/, "$1"));
      return Promise.all(files.map(function (f) { return f.blob.arrayBuffer(); })).then(function (bufs) {
        var taken = {}, list = files.map(function (f, i) {
          var nm = f.name, b = nm.replace(/(\.[a-z]+)$/, ""), ext = nm.slice(b.length), j = 2;
          while (taken[nm.toLowerCase()]) nm = b + " (" + (j++) + ")" + ext;
          taken[nm.toLowerCase()] = 1;
          return { name: nm, data: new Uint8Array(bufs[i]) };
        });
        return AT.io.saveBlob(new Blob([window.AtelierZip.write(list, new Date())], { type: "application/zip" }), "atelier.zip", "application/zip", "ZIP", ".zip");
      });
    }
    function finish(err) {
      busy = false;
      if (slow && dlg.open) dlg.close();
      var stopped = ctl.signal.aborted;
      // copies and new designs: their state now, so Undo can tell
      // a new design whose commands failed half way goes again, so a retry
      // never leaves two designs with the same name (inbox 2026-12-21)
      if (err && fresh) { made.forEach(function (id) { AT.dropDoc(id); }); made = []; }
      var madeFp = made.filter(function (id) { return AT.findDoc(id); }).map(function (id) { return { id: id, fp: fp(AT.findDoc(id)), made: 1 }; });
      var rec = snaps.length || madeFp.length ? { tok: newTok(), at: Date.now(), docs: snaps.concat(madeFp) } : null;
      return (rec ? put(rec) : Promise.resolve()).then(function () {
        if (AT.dropThumbs) AT.dropThumbs();
        // the changed (or new) design opens, so the user sees what changed
        var show = fresh || (made.length === 1 && !snaps.length) ? made[0] : snaps.length === 1 && !made.length ? snaps[0].id : "";
        if (show && (!AT.doc || AT.doc.id !== show) && !document.querySelector("dialog[open]")) {
          if (AT.doc) AT.goHome();
          AT.openDoc(show);
        } else if (!AT.doc) AT.renderHome();
        var rep = err && !rec ? { failed: 1, why: "error" }
          : { ok: 1, n: total, d: docsChanged, per: per.slice(0, 50), cut: cut, made: made.length, files: files.length, notes: notes.slice(), tok: rec ? rec.tok : "" };
        if (stopped) rep.stopped = 1;
        if (saved.length && rep.ok) rep.saved = saved.slice(0, 60);
        if (outFail.length && rep.ok) rep.outFail = outFail.slice(0, 4);
        report(rep);
        var msg = stopped ? t("as.stopped") : made.length && !total ? t("as.made", { n: made.length })
          : !total ? (files.length ? t("as.files", { n: files.length }) : t("as.done0"))
          : (docsChanged === 1 ? t("as.done1", { n: total }) : t("as.done", { n: total, d: docsChanged })) + (made.length ? " " + t("as.made", { n: made.length }) : "");
        // Ask Atelier (onDone) shows the count and its own Undo in the answer
        if (rec && !tell) AT.toast(msg, t("btn.undo"), function () { undo({ tok: rec.tok }); });
        else if (!files.length && !tell) AT.toast(msg);
        if (files.length && !stopped) offerFiles();
      });
    }
  }

  // GX-2: an export's files into out (orosGate.exportAll in the shell)
  function outSave(out, fl) {
    var G = null;
    try { G = window.parent && window.parent !== window && window.parent.orosGate && typeof window.parent.orosGate.exportAll === "function" ? window.parent.orosGate : null; } catch (e) { G = null; }
    if (!G) return Promise.resolve({ saved: [], outFail: [{ to: out, why: "gateOff" }] });
    return Promise.resolve(G.exportAll([out], fl, "export")).then(null, function () { return { saved: [], outFail: [{ to: out, why: "error" }] }; });
  }
  function undo(rq) {
    var key = rq && typeof rq.key === "string" ? rq.key : "", tok = rq && typeof rq.tok === "string" ? rq.tok : "";
    return get(tok).then(function (rec) {
      if (!rec || !Array.isArray(rec.docs)) { AT.toast(t("as.gone")); back(key, { failed: 1, why: "gone" }); return; }
      if (rec.st === "undone") { AT.toast(t("as.gone")); back(key, { failed: 1, why: "undone" }); return; }
      if (AT.ed && AT.ed.exitText) AT.ed.exitText();
      AT.endGesture();
      // AT-DUP: designs the Assistant deleted come back (one already back stays as it is)
      var changed = rec.docs.some(function (s) { if (s.gone) return false; var d = AT.findDoc(s.id); return !d || fp(d) !== s.fp; });
      if (changed) { AT.toast(t("as.changed")); back(key, { failed: 1, why: "changed" }); return; }
      var revive = rec.docs.filter(function (s) { return s.gone; }).map(function (s) { return s.gone; });
      if (revive.length && AT.reviveDocs) AT.reviveDocs(revive);
      rec.docs.forEach(function (s) { if (s.gone) return; if (s.made) AT.dropDoc(s.id); else AT.restoreDoc(s.id, s.before); });
      rec.st = "undone";
      rec.docs = rec.docs.map(function (s) { return { id: s.id }; });   // nothing left to undo: the copies go
      return put(rec).then(function () {
        if (AT.dropThumbs) AT.dropThumbs();
        if (!AT.doc) AT.renderHome();
        AT.toast(t("as.undone"));
        back(key, { ok: 1 });
      });
    });
  }

  AT.assist = { edit: edit, undo: undo, fp: fp };
})();
