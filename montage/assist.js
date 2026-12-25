/* ============================================================
   orOS Montage — assist.js: the Assistant's changes (AS-EDIT,
   wave MT1, v1.0.0)
   The Assistant's edit_in_app card hands Montage a list of commands
   (commands.js) once the user presses Apply:
     __orosOpenAt("montage", { edit: { key, chat, docs: [project ids], steps } })
   Montage checks the commands again (it never trusts the request),
   applies them to a copy of each project through MontageCore's own
   edits (commands.js work(), apply()) and merges the result into its
   data, so every changed clip is a new edit that syncs like any
   other; when the open project changes, the change is one step of the
   app's own Undo. It keeps what Undo needs on this device and leaves
   its report for the card in the shell (orosAssistAtt.rb[key], as
   AS-RB):
     { ok, n, d, per: [{ name, n }], cut: 0, notes, tok } | { failed, why }
   Undo, from the card, the change history or this notice:
     __orosOpenAt("montage", { editUndo: { key, tok } })
     → { ok } | { failed, why: "gone" | "undone" | "changed" }
   Undo brings every project back (MontageCore.restoreProject) only if
   none of them was changed since, so a late Undo never takes away
   newer work. Undo data: IndexedDB oros-montage-assist (store
   "undo"), this device only, 30 days, 50 entries. Loaded on the first
   request (montage.js), with commands.js.
   create (designs "new", Gate's montage_import): an .orosmontage from
   the disk opens as a NEW project through Montage's own import
   (MontageAssistHost.importFile); the report counts it as made, and
   Undo removes that project, only while it is unchanged (its media stay
   in the media store, as after any deleted project). Nothing is ever
   published from here.
   ============================================================ */
(function () {
  "use strict";

  var H = window.MontageAssistHost, K = window.MontageCommands, C = window.MontageCore;
  if (!H || !K || !C) return;
  var t = H.t;

  /* ---------- undo data (this device) ---------- */
  var DB = "oros-montage-assist", KEEP_MS = 30 * 864e5, KEEP_N = 50;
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
    return "mt-" + s;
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

  function projJson(id) { var p = H.data().projects[id]; return p ? JSON.stringify(p) : ""; }
  /* the projects a change wrote, as they are now */
  function stateOf(rec) { return JSON.stringify(rec.projects.map(function (x) { return projJson(x.id); })); }

  var busy = false;
  // why a create failed, for the model (English)
  var WHY = { nofile: "there is no such file on the owner's orOS disk (upload it with files_upload first)", cloud: "the file is in the cloud only on this device (an orOS Drive folder) and could not be downloaded now; check that the device is online and signed in to sync, then try again", notbundle: "the file is not a .orosmontage project",
              newer: "the file was made by a newer orOS; the owner must update orOS first", nodisk: "this device has no orOS disk" };
  // create: one file → one new project
  function create(key, st) {
    if (busy) { H.toast(t("as.bad")); back(key, { failed: 1, why: "busy" }); return; }
    busy = true;
    Promise.resolve(H.importFile(st.from, st.title)).then(function (r) {
      busy = false;
      if (!r || !r.pid) { var why = r && r.err || "error"; back(key, { failed: 1, why: why, notes: WHY[why] ? [WHY[why]] : [] }); return; }
      var rec = { tok: newTok(), at: Date.now(), projects: [{ id: r.pid, before: null, made: 1 }] };
      rec.fp = fp(stateOf(rec));
      return put(rec).then(function () {
        back(key, { ok: 1, n: 0, d: 0, per: [{ name: r.name, n: 1 }], cut: 0, made: 1, notes: [], tok: rec.tok });
        H.undoToast(t("as.made1", { name: r.name }), function () { undo({ tok: rec.tok }); });
      });
    }, function (e) {
      busy = false;
      try { console.error("[orOS] montage: the Assistant's import failed", e); } catch (x) {}
      back(key, { failed: 1, why: "error" });
    });
  }
  // ---------- MT-ASR: subtitles and transcribe (Gate) ----------
  // why a job failed, for the model (English)
  var ASR_WHY = { outside: "the file is not in Claude's folders on the orOS disk (ask for its folder with claude_folders_request)", notAllowed: "the owner lets Claude read no files (Files is off in orOS Gate)",
                  nofile: WHY.nofile, cloud: WHY.cloud, notaudio: "the file has no sound this device can decode", toolong: "more than 3 hours of sound at a time: give start and end",
                  nosound: "there is no sound to listen to there (no video or sound clip with sound in that stretch)", busy: "Montage was busy (an export or another transcription is running); try again when it is done",
                  cancelled: "the owner pressed Cancel", download: "the speech model could not be downloaded (offline?)", error: "the speech recognition did not run on this device",
                  gone: "the project is gone", one: "subtitles works on one project (designs open or named)" };
  function asrFail(key, code) {
    busy = false;
    code = ASR_WHY[code] ? code : "error";
    back(key, { failed: 1, why: code, notes: [ASR_WHY[code]] });
  }
  function hms(v) { var s = Math.round(v), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; s %= 60; return (h ? h + ":" + (m < 10 ? "0" : "") : "") + m + ":" + (s < 10 ? "0" : "") + s; }
  function heard(r, n) {
    return n + " lines of speech from " + hms(r.from) + " to " + hms(r.to) + " (language " + r.lang + ", Whisper " + r.model + "); times are per phrase; proofread the text (names and quiet speech can come out wrong)";
  }
  // subtitles: speech on one project → titles on its text row, one Undo
  function subsJob(key, st, id) {
    busy = true;
    if (H.pid() !== id) H.open(id);
    var rg = K.speechRange(H.data().projects[id], st);
    if (rg.err) { asrFail(key, rg.err); return; }
    Promise.resolve(H.speech({ project: H.data().projects[id], only: rg.only, from: rg.from, to: rg.to, lang: st.lang, model: st.model })).then(function (r) {
      var q = H.data().projects[id];
      if (!q) { asrFail(key, "gone"); return; }
      var now = Date.now(), next = H.data(), removed = 0, before = JSON.parse(JSON.stringify(q));
      if (st.clear === "on") { removed = C.subsIn(q, r.from, r.to).length; next = C.clearSubs(next, id, r.from, r.to, now); }
      var n0 = Object.keys(next.projects[id].items).length;
      next = C.addSubtitles(next, id, r.cues, now, r.cues.map(function () { return H.uid(); }));
      var added = Object.keys(next.projects[id].items).length - n0, notes = [heard(r, r.cues.length)];
      if (added < r.cues.length) notes.push("only " + added + " of " + r.cues.length + " lines fitted: the project holds at most " + C.MAX_ITEMS + " clips");
      if (removed) notes.push(removed + " earlier titles in that stretch were removed (clear on)");
      if (!added && !removed) {
        busy = false;
        back(key, { ok: 1, n: 0, d: 0, per: [], cut: 0, notes: [r.cues.length ? notes[0] : "no speech was heard between " + hms(r.from) + " and " + hms(r.to)], tok: "" });
        H.toast(t("asr.none"));
        return;
      }
      H.set(next, H.pid() === id);
      var rec = { tok: newTok(), at: Date.now(), projects: [{ id: id, before: before }] };
      rec.fp = fp(stateOf(rec));
      return put(rec).then(function () {
        busy = false;
        back(key, { ok: 1, n: added + removed, d: 1, per: [{ name: next.projects[id].name, n: added + removed }], cut: 0, notes: notes, tok: rec.tok });
        H.undoToast(t("sub.added", { n: added }), function () { undo({ tok: rec.tok }); });
      });
    }).then(null, function (e) { asrFail(key, e && e.code); });
  }
  // ASK-AI W3: silences (DICT-1 Remove silences as a command): the
  // pauses found on the device, cut out of the main row's videos, one Undo
  var SIL_WHY = { novideo: "pick a video clip of the main row, or none", nosound: ASR_WHY.nosound, cancelled: ASR_WHY.cancelled,
                  download: "the speech detector could not be downloaded (offline?)", busy: ASR_WHY.busy, error: "the speech detector did not run on this device", gone: ASR_WHY.gone };
  function silFail(key, code, extra) {
    busy = false;
    code = SIL_WHY[code] ? code : "error";
    back(key, { failed: 1, why: code, notes: [extra || SIL_WHY[code]] });
  }
  function silJob(key, st, id) {
    busy = true;
    if (H.pid() !== id) H.open(id);
    var only = K.silenceClip(H.data().projects[id], st);
    if (only.err) { silFail(key, "novideo", only.err); return; }
    Promise.resolve(H.silences({ only: only.id, gap: st.gap })).then(function (r) {
      var q = H.data().projects[id];
      if (!q || H.pid() !== id) { silFail(key, "gone"); return; }
      var before = JSON.parse(JSON.stringify(q));
      var c = C.cutRanges(H.data(), id, r.cuts, Date.now(), H.uid, { only: only.id || null });
      var notes = [(c.n ? c.n + " pauses of at least " + r.gap + " s cut, " + (Math.round(c.removed * 10) / 10) + " s in all" : "no pause of at least " + r.gap + " s to cut") + "; text, music and overlays moved with the picture"];
      if (!c.n) { busy = false; back(key, { ok: 1, n: 0, d: 0, per: [], cut: 0, notes: notes, tok: "" }); H.toast(t("as.done0")); return; }
      H.set(c.data, true);
      var rec = { tok: newTok(), at: Date.now(), projects: [{ id: id, before: before }] };
      rec.fp = fp(stateOf(rec));
      return put(rec).then(function () {
        busy = false;
        back(key, { ok: 1, n: c.n, d: 1, per: [{ name: c.data.projects[id].name, n: c.n }], cut: 0, notes: notes, tok: rec.tok });
        H.undoToast(t("as.done1", { n: c.n }), function () { undo({ tok: rec.tok }); });
      });
    }).then(null, function (e) { silFail(key, e && e.code); });
  }
  // transcribe: a file of Claude's folders → srt, vtt, json in out; Undo
  // removes those files
  function transcribeJob(key, st) {
    busy = true;
    Promise.resolve(H.transcribe(st)).then(function (r) {
      return window.orosRecipes.runOuts([""], [{ op: "export", out: st.out }], function () { return r.files; }).then(function (ex) {
        var rep = { ok: 1, n: 0, d: 0, per: [], cut: 0, files: (ex.saved || []).length, notes: [r.cues.length ? heard(r, r.cues.length) : "no speech was heard in the file; the files are empty"], tok: "" };
        window.orosRecipes.outRep(rep, ex);
        if (!(ex.saved || []).length) { busy = false; back(key, rep); return; }
        var rec = { tok: newTok(), at: Date.now(), projects: [], files: ex.saved.slice(0, 10) };
        rec.fp = fp(stateOf(rec));
        return put(rec).then(function () {
          busy = false;
          rep.tok = rec.tok;
          back(key, rep);
          H.toast(t("as.files", { n: ex.saved.length }));
        });
      });
    }).then(null, function (e) { asrFail(key, e && e.code); });
  }

  function edit(rq) {
    var key = rq && typeof rq.key === "string" ? rq.key : "";
    var chk = K.check(rq && rq.steps);
    if (chk.ok && chk.steps[0].op === "create") { create(key, chk.steps[0]); return; }
    if (chk.ok && chk.steps[0].op === "transcribe") {
      if (busy) { H.toast(t("as.bad")); back(key, { failed: 1, why: "busy", notes: [ASR_WHY.busy] }); return; }
      transcribeJob(key, chk.steps[0]);
      return;
    }
    var ids = rq && Array.isArray(rq.docs) ? rq.docs.filter(function (id) { return typeof id === "string" && H.data().projects[id]; }).slice(0, 300) : [];
    if (chk.ok && chk.steps[0].op === "silences" && ids.length && !busy) {
      if (ids.length > 1) { back(key, { failed: 1, why: "one", notes: ["silences works on one project (designs open or named)"] }); return; }
      silJob(key, chk.steps[0], ids[0]);
      return;
    }
    if (chk.ok && chk.steps[0].op === "subtitles" && ids.length && !busy) {
      if (ids.length > 1) { back(key, { failed: 1, why: "one", notes: [ASR_WHY.one] }); return; }
      subsJob(key, chk.steps[0], ids[0]);
      return;
    }
    if (!chk.ok || !ids.length || busy) {
      H.toast(t("as.bad"));
      back(key, { failed: 1, why: !chk.ok ? "bad" : busy ? "busy" : "gone" });
      return;
    }
    busy = true;
    var notes = [], per = [], perIds = [], total = 0, err = null;
    var rec = { tok: newTok(), at: Date.now(), projects: [] }, next = H.data();
    try {
      var env = { notes: notes, now: Date.now(), newId: H.uid };
      ids.forEach(function (id) {
        var p = next.projects[id], w = K.work(p), k = 0;
        chk.steps.forEach(function (s) { k += K.apply(w, s, env); });
        var after = w.data.projects[id];
        if (!k || JSON.stringify(after) === JSON.stringify(p)) return;
        rec.projects.push({ id: id, before: JSON.parse(JSON.stringify(p)) });
        next = C.merge(next, w.data);
        per.push({ name: after.name, n: k }); perIds.push(id); total += k;
      });
    } catch (e) {
      err = e;
      rec.projects = []; per = []; perIds = []; total = 0;
      try { console.error("[orOS] montage: the Assistant's change failed", e); } catch (x) {}
    }
    var changed = rec.projects.length > 0;
    if (changed) {
      H.set(next, perIds.indexOf(H.pid()) >= 0);
      rec.fp = fp(stateOf(rec));
    }
    var ex = null;
    (changed ? put(rec) : Promise.resolve()).then(function () {
      // GX-3: the export steps: each project opens and renders as by Export
      return window.orosRecipes.runOuts(ids, chk.steps, function (id, st) {
        if (H.pid() !== id) H.open(id);
        return new Promise(function (ok) { setTimeout(ok, 300); }).then(function () { return H.exportAs(st.fmt); }).then(function (x) { return x ? [x] : []; });
      }).then(function (r) { ex = r; });
    }).then(null, function () {}).then(function () {
      busy = false;
      /* the changed project opens, so the user sees what changed */
      if (perIds.length === 1 && perIds[0] !== H.pid() && !document.querySelector("dialog[open]")) H.open(perIds[0]);
      var rep = err && !changed ? { failed: 1, why: "error" }
        : { ok: 1, n: changed ? total : 0, d: changed ? per.length : 0, per: changed ? per.slice(0, 50) : [], cut: 0, notes: notes.slice(), tok: changed ? rec.tok : "" };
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
      if (!rec || !Array.isArray(rec.projects)) { H.toast(t("as.gone")); back(key, { failed: 1, why: "gone" }); return; }
      if (rec.st === "undone") { H.toast(t("as.gone")); back(key, { failed: 1, why: "undone" }); return; }
      var lost = rec.projects.some(function (x) { return !H.data().projects[x.id]; });
      if (lost || fp(stateOf(rec)) !== rec.fp) { H.toast(t("as.changed")); back(key, { failed: 1, why: "changed" }); return; }
      var next = H.data(), now = Date.now(), open = false;
      rec.projects.forEach(function (x) {
        /* a project create made goes again */
        next = x.made ? C.delProject(next, x.id, now) : C.restoreProject(next, x.id, x.before, now);
        if (x.id === H.pid() && !x.made) open = true;
      });
      if (rec.projects.length) H.set(next, open);
      /* MT-ASR: the files a transcribe saved leave the disk */
      if (rec.files && rec.files.length && !rec.projects.length && H.rm) H.rm(rec.files);
      rec.st = "undone";
      rec.projects = []; rec.files = [];   /* nothing left to undo: the copies go */
      return put(rec).then(function () {
        H.toast(t("as.undone"));
        back(key, { ok: 1 });
      });
    });
  }

  window.MontageAssist = { edit: edit, undo: undo, fp: fp };
})();
