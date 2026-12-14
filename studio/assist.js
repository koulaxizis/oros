/* ============================================================
   orOS Studio — assist.js: the Assistant's changes (AS-EDIT,
   wave ST1, v1.0.0)
   The Assistant's edit_in_app card hands Studio a list of commands
   (commands.js) once the user presses Apply:
     __orosOpenAt("studio", { edit: { key, chat, docs: [project ids], steps } })
   Studio checks the commands again (it never trusts the request),
   applies them to a copy of each project (commands.js work(), apply(),
   with StudioCore's normalisers and newer stamps, as put() and
   remove() do) and merges the result into its data, so every changed
   track and clip is a new edit that syncs like any other; when the
   open project changes, the change is one step of the app's own Undo. It keeps what Undo needs on this device and leaves
   its report for the card in the shell (orosAssistAtt.rb[key], as
   AS-RB):
     { ok, n, d, per: [{ name, n }], cut: 0, notes, tok } | { failed, why }
   Undo, from the card, the change history or this notice:
     __orosOpenAt("studio", { editUndo: { key, tok } })
     → { ok } | { failed, why: "gone" | "undone" | "changed" }
   Undo brings every project back (commands.js restore(), Studio's own
   restore()) only if none of them was changed since, so a late Undo
   never takes away newer work. Undo data: IndexedDB oros-studio-assist
   (store "undo"), this device only, 30 days, 50 entries. Loaded on
   the first request (studio.js), with commands.js.
   create (designs "new", Gate's studio_import): an .orosstudio from the
   disk opens as a NEW project through Studio's own import (studio.js
   importPath); the report counts it as made, and Undo removes the
   project and the files the import wrote, only while it is unchanged.
   ace (ACE-3): Sound with AI through orOS Bridge on the open project
   (studio.js aceGate, the dialog on the screen); Undo puts it back.
   Nothing is ever published from here.
   ============================================================ */
(function () {
  "use strict";

  var H = window.StudioAssistHost, K = window.StudioCommands, C = window.StudioCore;
  if (!H || !K || !C) return;
  var t = H.t;

  /* ---------- undo data (this device) ---------- */
  var DB = "oros-studio-assist", KEEP_MS = 30 * 864e5, KEEP_N = 50;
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
    return "st-" + s;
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

  function projJson(id) { var d = H.data(); return C.find(d, "projects", id) ? JSON.stringify(K.snapshot(d, id)) : ""; }
  /* the projects a change wrote, as they are now */
  function stateOf(rec) { return JSON.stringify(rec.projects.map(function (x) { return projJson(x.id); })); }

  var busy = false;
  var NO_STATE = { project: null, tracks: [], sources: [], clips: [] };
  // why a create failed, for the model (English)
  var WHY = { nofile: "there is no such file on the owner's orOS disk (upload it with files_upload first)", cloud: "the file is in the cloud only on this device (an orOS Drive folder) and could not be downloaded now; check that the device is online and signed in to sync, then try again", notbundle: "the file is not a .orosstudio project", notrpp: "the file is not a REAPER project Studio can read", big: "the project is too big: Studio keeps its projects in 3 MB on the device; the owner can remove old projects or clips first",
              newer: "the file was made by a newer orOS; the owner must update orOS first", nodisk: "this device has no orOS disk", full: "Studio already has as many projects as it can keep", write: "the project's audio could not be written to the disk" };
  // create: one file → one new project
  function create(key, st) {
    if (busy || H.busy()) { H.toast(t("as.bad")); back(key, { failed: 1, why: "busy" }); return; }
    busy = true;
    Promise.resolve(H.importFile(st.from, st.title)).then(function (r) {
      busy = false;
      if (!r || !r.pid) { var why = r && r.err || "error"; back(key, { failed: 1, why: why, notes: WHY[why] ? [WHY[why]] : [] }); return; }
      var rec = { tok: newTok(), at: Date.now(), projects: [{ id: r.pid, before: NO_STATE, made: 1 }], files: (r.files || []).slice(0, 2000) };
      rec.fp = fp(stateOf(rec));
      return put(rec).then(function () {
        // D1: a REAPER project says what it brought and what came in differently
        var notes = r.counts ? ["from REAPER: " + r.counts.tracks + " tracks, " + r.counts.clips + " clips, " + r.counts.sources + " media files read in place, " + r.counts.fx + " effects"] : [];
        (r.report || []).slice(0, 30).forEach(function (x) { notes.push("came in differently: " + x.what + (x.n > 1 ? " (" + x.n + ")" : "") + (x.x ? ", e.g. " + x.x : "")); });
        back(key, { ok: 1, n: 0, d: 0, per: [{ name: r.name, n: 1 }], cut: 0, made: 1, notes: notes, tok: rec.tok });
        H.undoToast(t("as.made1", { name: r.name }), function () { undo({ tok: rec.tok }); });
      });
    }, function (e) {
      busy = false;
      try { console.error("[orOS] studio: the Assistant's import failed", e); } catch (x) {}
      back(key, { failed: 1, why: "error" });
    });
  }
  // G-S4 (Gate studio_stems / studio_to_midi): an audio file → files in
  // out (the gate's exportAll, as export); Undo removes those files
  var AI_WHY = { outside: "the file is not in Claude's folders on the orOS disk (ask for its folder with claude_folders_request)", notAllowed: "the owner lets Claude read no files (Files is off in orOS Gate)", nofile: WHY.nofile, cloud: WHY.cloud, notaudio: "the file is not audio Studio can read", toolong: "the sound is longer than 15 minutes",
                 busy: "Studio was busy (recording, or a separation or transcription already running); try again when it is done", cancelled: "the owner pressed Stop",
                 download: "the model could not be downloaded (offline?)", hash: "the downloaded model did not match its checksum", quota: "the device has no room for the model",
                 memory: "the device ran out of memory", empty: "no notes were heard", engine: "the AI engine did not start on this device" };
  function aiJob(key, st) {
    if (busy || H.busy()) { H.toast(t("as.bad")); back(key, { failed: 1, why: "busy", notes: [AI_WHY.busy] }); return; }
    busy = true;
    Promise.resolve(H.aiFile(st.op, st)).then(function (files) {
      return window.orosRecipes.runOuts([""], [{ op: "export", out: st.out }], function () { return files; }).then(function (ex) {
        busy = false;
        var rep = { ok: 1, n: 0, d: 0, per: [], cut: 0, files: (ex.saved || []).length, notes: [], tok: "" };
        window.orosRecipes.outRep(rep, ex);
        if (!(ex.saved || []).length) { back(key, rep); return; }
        var rec = { tok: newTok(), at: Date.now(), projects: [], files: ex.saved.slice(0, 60) };
        rec.fp = fp(stateOf(rec));
        return put(rec).then(function () {
          rep.tok = rec.tok;
          back(key, rep);
          H.toast(t("as.files", { n: ex.saved.length }));
        });
      });
    }, function (e) {
      busy = false;
      var code = e && e.code || "engine";
      back(key, { failed: 1, why: code, notes: AI_WHY[code] ? [AI_WHY[code]] : [] });
    });
  }
  // LD-MATCH: the master's Maximizer set so the open project's mix
  // reaches the target, mixed and measured on the device; Undo puts the
  // project back as it was
  var MATCH_WHY = { none: "the master has no NULL Maximizer", full: "the master's effect chain is full: no NULL Maximizer fits", missing: "some of the project's sounds are not on this device yet", empty: "the project has nothing to play", busy: "Studio is already matching a target", rpp: "the song is a REAPER project with no NULL Maximizer on the master: one added in Studio would not reach REAPER, so the owner adds it in REAPER first",
                    stopped: "the owner pressed Stop", changed: "another project was opened meanwhile", silent: "the mix is silent", error: "Studio could not mix or measure the song" };
  function matchJob(key, st, id) {
    busy = true;
    if (H.pid() !== id) H.open(id);
    var before = null;
    new Promise(function (ok) { setTimeout(ok, 300); }).then(function () {
      if (H.pid() !== id) return { why: "changed" };
      before = K.snapshot(H.data(), id);
      return H.match(st);
    }).then(function (x) {
      x = x || { why: "error" };
      if (!x.ok) { busy = false; back(key, { failed: 1, why: x.why, notes: MATCH_WHY[x.why] ? [MATCH_WHY[x.why]] : [] }); return; }
      var rec = { tok: newTok(), at: Date.now(), projects: [{ id: id, before: before }] };
      rec.fp = fp(stateOf(rec));
      return put(rec).then(function () {
        busy = false;
        var p = C.find(H.data(), "projects", id);
        back(key, { ok: 1, n: 1, d: 1, per: [{ name: p ? p.name : "", n: 1 }], cut: 0, notes: [x.line], tok: rec.tok });
        H.undoToast(t("as.done1", { n: 1 }), function () { undo({ tok: rec.tok }); });
      });
    }).then(null, function () { busy = false; back(key, { failed: 1, why: "error" }); });
  }
  // ACE-3: Sound with AI through orOS Bridge on the open project, on the
  // owner's screen (the dialog with its progress and Stop); Undo puts the
  // project back as it was (the new track or take lane goes)
  var ACE_WHY = { nobridge: "orOS Bridge with ACE-Step is not connected on this device (Bridge 0.15 or newer, paired with Studio, with ACE-Step installed for it); without it the owner can save the job in Studio's Sound with AI and run it with another runner",
                  busy: "Studio is already making a sound with AI", again: "again is not a clip of this project made with Sound with AI", empty: "the project is not open", error: "Studio could not start the job",
                  len_short: "the bars are shorter than 10 seconds", len_long: "the bars are too long (a part, stem or repaint up to 5 minutes, a song up to 4 minutes)", len_caption: "the caption is empty", nosrc: "listen names no track",
                  cancelled: "the owner pressed Stop", unapproved: "ACE-Step's model code on this computer is not the reviewed one (approved-hashes.txt), so the worker refused it", noace: "ACE-Step is not installed for orOS Bridge on this computer",
                  nomodel: "the ACE-Step model it needs is not downloaded on this computer", stopped: "the ACE-Step worker stopped", nostart: "the ACE-Step worker did not start", notinstalled: "ACE-Step is not installed for orOS Bridge on this computer",
                  full: "the project has as many tracks as it can hold", takes: "that track has no free take lane", moved: "another project was opened meanwhile", other: "ACE-Step failed" };
  function aceJob(key, st, id) {
    busy = true;
    if (H.pid() !== id) H.open(id);
    var before = null;
    new Promise(function (ok) { setTimeout(ok, 300); }).then(function () {
      if (H.pid() !== id) return { why: "moved" };
      before = K.snapshot(H.data(), id);
      return H.ace(st);
    }).then(function (x) {
      x = x || { why: "error" };
      if (!x.ok) { busy = false; back(key, { failed: 1, why: x.why, notes: ACE_WHY[x.why] ? [ACE_WHY[x.why] + (x.why === "other" && x.error ? ": " + x.error : "")] : [] }); return; }
      var rec = { tok: newTok(), at: Date.now(), projects: [{ id: id, before: before }] };
      rec.fp = fp(stateOf(rec));
      return put(rec).then(function () {
        busy = false;
        var d = H.data(), p = C.find(d, "projects", id), tr = C.find(d, "tracks", x.tid), n = tr ? C.tracksOf(d, id).indexOf(tr) + 1 : 0;
        var where = (x.ln ? "take lane " + x.ln + " of track " : "a new track ") + n + " \"" + (tr && tr.name || "") + "\" (id " + x.tid + ")";
        back(key, { ok: 1, n: 1, d: 1, per: [{ name: p ? p.name : "", n: 1 }], cut: 0, notes: ["made with ACE-Step 1.5 (" + x.task + ", seed " + x.seed + (x.parts > 1 ? ", " + x.parts + " parts crossfaded over one bar" : "") + ") and placed on " + where + " at " + Math.round(x.at * 1000) / 1000 + " s"], tok: rec.tok });
        H.undoToast(t("as.done1", { n: 1 }), function () { undo({ tok: rec.tok }); });
      });
    }).then(null, function () { busy = false; back(key, { failed: 1, why: "error" }); });
  }
  function edit(rq) {
    var key = rq && typeof rq.key === "string" ? rq.key : "";
    var chk = K.check(rq && rq.steps);
    if (chk.ok && chk.steps[0].op === "create") { create(key, chk.steps[0]); return; }
    if (chk.ok && (chk.steps[0].op === "stems" || chk.steps[0].op === "tomidi")) { aiJob(key, chk.steps[0]); return; }
    var ids = rq && Array.isArray(rq.docs) ? rq.docs.filter(function (id) { return typeof id === "string" && C.find(H.data(), "projects", id); }).slice(0, 300) : [];
    var held = busy || H.busy();
    if (chk.ok && ids.length && !held && chk.steps[0].op === "match") { matchJob(key, chk.steps[0], ids[0]); return; }
    if (chk.ok && ids.length && !held && chk.steps[0].op === "ace") { aceJob(key, chk.steps[0], ids[0]); return; }
    if (!chk.ok || !ids.length || held) {
      H.toast(t("as.bad"));
      back(key, { failed: 1, why: !chk.ok ? "bad" : held ? "busy" : "gone" });
      return;
    }
    busy = true;
    var notes = [], per = [], perIds = [], total = 0, err = null;
    var rec = { tok: newTok(), at: Date.now(), projects: [] }, next = H.data();
    try {
      var env = { notes: notes, now: Date.now(), newId: function (kind) { return C.newId(kind, Math.random); }, fxKnown: H.fxKnown,
        trackName: function (n, inst) { return inst ? t("snd." + inst) : t("track.default", { n: n }); } };
      ids.forEach(function (id) {
        var w = K.work(next, id), k = 0, was = JSON.stringify(K.snapshot(next, id));
        chk.steps.forEach(function (s) { k += K.apply(w, s, env); });
        if (!k || JSON.stringify(K.snapshot(w.data, id)) === was) return;
        rec.projects.push({ id: id, before: JSON.parse(was) });
        next = C.mergeStudio(next, w.data);
        per.push({ name: C.find(next, "projects", id).name, n: k }); perIds.push(id); total += k;
      });
    } catch (e) {
      err = e;
      rec.projects = []; per = []; perIds = []; total = 0;
      try { console.error("[orOS] studio: the Assistant's change failed", e); } catch (x) {}
    }
    var changed = rec.projects.length > 0;
    if (changed) {
      H.set(next, perIds.indexOf(H.pid()) >= 0);
      rec.fp = fp(stateOf(rec));
    }
    var ex = null;
    (changed ? put(rec) : Promise.resolve()).then(function () {
      // GX-3: the export steps: each project opens and is mixed as by Export
      return window.orosRecipes.runOuts(ids, chk.steps, function (id, st) {
        if (H.pid() !== id) H.open(id);
        return new Promise(function (ok) { setTimeout(ok, 300); }).then(function () {
          var why = function () { return { why: H.exportWhy ? H.exportWhy() : "error" }; };   // BUG D8: the reason reaches save_failed.why
          if (st.op === "measure") return H.measure(st.each === "on").then(function (x) { if (x && x.line) notes.push(x.line); return x ? [{ name: x.name, blob: x.blob }] : why(); });   // G-S2
          return H.exportAs(st.fmt, st).then(function (x) { return Array.isArray(x) && x.length ? x : x && !Array.isArray(x) ? [x] : why(); });   // D10: stems are many files
        });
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
      var lost = rec.projects.some(function (x) { return !C.find(H.data(), "projects", x.id); });
      if (lost || fp(stateOf(rec)) !== rec.fp) { H.toast(t("as.changed")); back(key, { failed: 1, why: "changed" }); return; }
      var next = H.data(), now = Date.now(), open = false;
      rec.projects.forEach(function (x) {
        next = K.restore(next, x.id, x.before, now);
        if (x.id === H.pid() && !x.made) open = true;
      });
      H.set(next, open);
      /* the files an undone create wrote leave the disk with its project */
      if (rec.files && rec.files.length && rec.projects.every(function (x) { return x.made; })) H.rm(rec.files);
      rec.st = "undone";
      rec.projects = []; rec.files = [];   /* nothing left to undo: the copies go */
      return put(rec).then(function () {
        H.toast(t("as.undone"));
        back(key, { ok: 1 });
      });
    });
  }

  window.StudioAssist = { edit: edit, undo: undo, fp: fp };
})();
