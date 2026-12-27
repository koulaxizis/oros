// ============================================================
// orOS Files — space.js: "Space", what takes room (SPACE-1, Soffitta
// tools 5 + 2 = orOS proposal P2, Chris 2026-12-19 «Ναι, Χώρος +
// καθαρισμός»). A place in the Files tree (PLACE_GLOBALS), body.sp-mode,
// loaded on demand by files.js loadSpace() with space-core.js and
// space.css, like Duplicates.
//
// One click: the whole orOS disk, a folder of it (context menu › What
// takes space here) or a folder of This computer (its tool bar). The
// sizes are added up once in the background (Stop), then each level
// shows its folders and files as bars, biggest first; a folder opens
// the next level, Up goes back. Each row: Show in folder, Find
// duplicates here (folders), Move to Trash (asks first; Files' own
// Trash or the computer's). The biggest files of the level follow.
//
// Free up space: where the System extension answers "oros-clean"
// (orOS USB, orOS Portable, installed orOS), a card lists the
// categories the computer offers (temporary files, thumbnails, the
// Recycle Bin / Trash, crash reports, graphics caches, browser caches).
// Check sizes first; only the ticked categories go, after a yes; the
// computer removes only what its check listed (native-clean.md). No
// path ever goes from here to the computer.
// ============================================================
(function () {
  "use strict";

  var CORE = window.OrosSpaceCore;
  var PAGE = 60;                       // rows drawn per "Show more"
  var MAX_FILES = 200000, MAX_DIRS = 50000;

  var LANG = (function () {
    if (window.orosI18n) return window.orosI18n.lang();
    try { return localStorage.getItem("oros-lang") === "el" ? "el" : "en"; } catch (e) { return "en"; }
  })();
  var LOC = window.orosI18n ? window.orosI18n.locale(LANG) : (LANG === "el" ? "el-GR" : "en-GB");
  var WIN = /Windows/.test(navigator.userAgent || "");

  var STRINGS = {
    en: {
      "sp.tree":        "Space",
      "sp.title":       "Space",
      "sp.scope":       "in {f}",
      "sp.scopeAll":    "on the whole orOS disk",
      "sp.scopeCmp":    "on this computer, {f}",
      "sp.again":       "Add up again",
      "sp.stop":        "Stop",
      "sp.adding":      "Adding up sizes… {n} files",
      "sp.stopped":     "Stopped: the sizes below are of the folders looked at so far.",
      "sp.sum":         "{b} in {n} files",
      "sp.sum1":        "{b} in 1 file",
      "sp.empty":       "Nothing here takes space.",
      "sp.up":          "Up",
      "sp.files":       "{n} files",
      "sp.file1":       "1 file",
      "sp.big":         "Biggest files here",
      "sp.more":        "Show more",
      "sp.open":        "Show in folder",
      "sp.dupes":       "Find duplicates here",
      "sp.trash":       "Move to Trash",
      "sp.trashAsk":    "Move “{name}” ({b}) to the Trash? You can restore it from the Trash for 30 days.",
      "sp.trashAskCmp": "Move “{name}” ({b}) to this computer's Trash? You can restore it from there.",
      "sp.trashed":     "“{name}” moved to the Trash.",
      "sp.fail":        "“{name}” could not be moved to the Trash.",
      "sp.cancel":      "Cancel",
      "sp.noDisk":      "The orOS disk is not available here.",
      "sp.noPlace":     "This place is not available here.",
      "sp.cl.title":    "Free up space on this computer",
      "sp.cl.how":      "Only files that rebuild themselves or that you already threw away. Your own files are never touched.",
      "sp.cl.free":     "Free on {disk}: {a} \u2192 {b} after cleaning the ticked ones",
      "sp.since":       "Since {d}: {b}.",
      "sp.same":        "About the same as on {d}.",
      "sp.grew":        "{b} since last time",
      "sp.cl.check":    "Check sizes",
      "sp.cl.checking": "Checking…",
      "sp.cl.run":      "Clean selected",
      "sp.cl.running":  "Cleaning…",
      "sp.cl.none":     "Nothing to clean in the ticked categories.",
      "sp.cl.ask":      "Delete {b} ({n} files) for good? Temporary files and caches rebuild themselves when needed.",
      "sp.cl.askBin":   "Delete {b} ({n} files) for good? This also empties the {bin}: those files cannot be restored.",
      "sp.cl.done":     "Freed {b}.",
      "sp.cl.skipped":  "{n} skipped (in use).",
      "sp.cl.fail":     "The computer could not do it. Check sizes and try again.",
      "sp.cl.size":     "{b} · {n} files",
      "sp.cl.size1":    "{b} · 1 file",
      "sp.cl.unknown":  "Not checked yet",
      "sp.cl.busy":     "Close {b} first",
      "sp.cl.na":       "Not available here",
      "sp.cat.temp":    "Temporary files",
      "sp.cat.thumbs":  "Thumbnails",
      "sp.cat.trash":   "Trash",
      "sp.cat.bin":     "Recycle Bin",
      "sp.cat.crash":   "Crash reports",
      "sp.cat.shader":  "Graphics caches",
      "sp.cat.browser": "Browser cache",
      "sp.hint.temp":   "Older than a day",
      "sp.hint.thumbs": "Small pictures made again when needed",
      "sp.hint.trash":  "Files you already threw away",
      "sp.hint.crash":  "Reports of programs that stopped, older than a week",
      "sp.hint.shader": "Older than a week; games make them again",
      "sp.hint.browser": "Edge, Chrome, Chromium and Firefox, only while closed"
    },
    el: {
      "sp.tree":        "Χώρος",
      "sp.title":       "Χώρος",
      "sp.scope":       "στο {f}",
      "sp.scopeAll":    "σε όλο τον δίσκο του orOS",
      "sp.scopeCmp":    "σε αυτόν τον υπολογιστή, {f}",
      "sp.again":       "Νέα άθροιση",
      "sp.stop":        "Διακοπή",
      "sp.adding":      "Αθροίζω μεγέθη… {n} αρχεία",
      "sp.stopped":     "Διακόπηκε: τα μεγέθη παρακάτω είναι των φακέλων που κοιτάχτηκαν ως τώρα.",
      "sp.sum":         "{b} σε {n} αρχεία",
      "sp.sum1":        "{b} σε 1 αρχείο",
      "sp.empty":       "Τίποτα εδώ δεν πιάνει χώρο.",
      "sp.up":          "Πάνω",
      "sp.files":       "{n} αρχεία",
      "sp.file1":       "1 αρχείο",
      "sp.big":         "Τα μεγαλύτερα αρχεία εδώ",
      "sp.more":        "Περισσότερα",
      "sp.open":        "Εμφάνιση στον φάκελο",
      "sp.dupes":       "Εύρεση διπλότυπων εδώ",
      "sp.trash":       "Μετακίνηση στον Κάδο",
      "sp.trashAsk":    "Να πάει το «{name}» ({b}) στον Κάδο; Μπορείς να το επαναφέρεις από τον Κάδο για 30 ημέρες.",
      "sp.trashAskCmp": "Να πάει το «{name}» ({b}) στον Κάδο του υπολογιστή; Μπορείς να το επαναφέρεις από εκεί.",
      "sp.trashed":     "Το «{name}» πήγε στον Κάδο.",
      "sp.fail":        "Το «{name}» δεν μπόρεσε να πάει στον Κάδο.",
      "sp.cancel":      "Άκυρο",
      "sp.noDisk":      "Ο δίσκος του orOS δεν είναι διαθέσιμος εδώ.",
      "sp.noPlace":     "Αυτό το μέρος δεν είναι διαθέσιμο εδώ.",
      "sp.cl.title":    "Ελευθέρωσε χώρο σε αυτόν τον υπολογιστή",
      "sp.cl.how":      "Μόνο αρχεία που ξαναφτιάχνονται μόνα τους ή που έχεις ήδη πετάξει. Τα δικά σου αρχεία δεν αγγίζονται ποτέ.",
      "sp.cl.free":     "Ελεύθερα στο {disk}: {a} \u2192 {b} μετά τον καθαρισμό όσων τσέκαρες",
      "sp.since":       "Από τις {d}: {b}.",
      "sp.same":        "Περίπου ίδια με τις {d}.",
      "sp.grew":        "{b} από την προηγούμενη φορά",
      "sp.cl.check":    "Έλεγχος",
      "sp.cl.checking": "Ελέγχω…",
      "sp.cl.run":      "Καθάρισε τα επιλεγμένα",
      "sp.cl.running":  "Καθαρίζω…",
      "sp.cl.none":     "Δεν υπάρχει κάτι για καθάρισμα στις επιλεγμένες κατηγορίες.",
      "sp.cl.ask":      "Να διαγραφούν οριστικά {b} ({n} αρχεία); Τα προσωρινά αρχεία και η cache ξαναφτιάχνονται όταν χρειαστούν.",
      "sp.cl.askBin":   "Να διαγραφούν οριστικά {b} ({n} αρχεία); Έτσι αδειάζει και ο {bin}: αυτά τα αρχεία δεν επαναφέρονται.",
      "sp.cl.done":     "Ελευθερώθηκαν {b}.",
      "sp.cl.skipped":  "{n} παραλείφθηκαν (σε χρήση).",
      "sp.cl.fail":     "Ο υπολογιστής δεν μπόρεσε. Κάνε Έλεγχο και δοκίμασε ξανά.",
      "sp.cl.size":     "{b} · {n} αρχεία",
      "sp.cl.size1":    "{b} · 1 αρχείο",
      "sp.cl.unknown":  "Δεν ελέγχθηκε ακόμη",
      "sp.cl.busy":     "Κλείσε πρώτα το {b}",
      "sp.cl.na":       "Δεν υπάρχει εδώ",
      "sp.cat.temp":    "Προσωρινά αρχεία",
      "sp.cat.thumbs":  "Μικρογραφίες",
      "sp.cat.trash":   "Κάδος",
      "sp.cat.bin":     "Κάδος Ανακύκλωσης",
      "sp.cat.crash":   "Αναφορές σφαλμάτων",
      "sp.cat.shader":  "Cache γραφικών",
      "sp.cat.browser": "Cache περιηγητή",
      "sp.hint.temp":   "Παλιότερα από μία ημέρα",
      "sp.hint.thumbs": "Μικρές εικόνες που ξαναφτιάχνονται όταν χρειαστούν",
      "sp.hint.trash":  "Αρχεία που έχεις ήδη πετάξει",
      "sp.hint.crash":  "Αναφορές προγραμμάτων που σταμάτησαν, παλιότερες από μία εβδομάδα",
      "sp.hint.shader": "Παλιότερη από μία εβδομάδα· τα παιχνίδια την ξαναφτιάχνουν",
      "sp.hint.browser": "Edge, Chrome, Chromium και Firefox, μόνο όταν είναι κλειστοί"
    }
  };
  if (window.orosI18n) window.orosI18n.table(STRINGS, "files", LANG);
  function t(k, vars) {
    var s = (STRINGS[LANG] && STRINGS[LANG][k]) || STRINGS.en[k] || k;
    if (vars) Object.keys(vars).forEach(function (v) { s = s.split("{" + v + "}").join(String(vars[v])); });
    return s;
  }

  var SVG = function (body) {
    return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  };
  var ICON = {
    space:  SVG('<path d="M21.2 15.9A10 10 0 1 1 8 2.8"/><path d="M22 12A10 10 0 0 0 12 2v10z"/>'),
    again:  SVG('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>'),
    folder: SVG('<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>'),
    file:   SVG('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>'),
    dupes:  SVG('<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a2 2 0 0 1 2-2h11"/>'),
    trash:  SVG('<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/>'),
    up:     SVG('<path d="M12 19V5"/><path d="M5 12l7-7 7 7"/>')
  };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function baseName(p) { return p.slice(p.lastIndexOf("/") + 1); }
  function dirName(p) { return p.slice(0, p.lastIndexOf("/")); }
  function fmtBytes(n) {
    var u = ["B", "KB", "MB", "GB", "TB"], i = 0, v = n || 0;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    var d = i === 0 || v >= 100 ? 0 : 1;
    try { return v.toLocaleString(LOC, { maximumFractionDigits: d }) + " " + u[i]; } catch (e) { return v.toFixed(d) + " " + u[i]; }
  }
  function fmtN(n) { try { return n.toLocaleString(LOC); } catch (e) { return String(n); } }

  var ctx = null;
  var active = false;
  var ROOT = "/internal";
  var base = ROOT;                     // the folder added up
  var at = ROOT;                       // the level shown
  var place = "disk";                  // "disk" | "computer"
  var src = null;                      // ctx.source("computer")
  var gen = 0;
  var state = null;                    // { phase, n, files, limit, prev, prevAt }
  // SPACE-GROW: the last finished count of each place (device-local,
  // never synced; space-core.js keep() holds 3 places, 300 folders each).
  var SNAP_KEY = "oros-space-last";
  function snapKey() { return place + ":" + base; }
  function snapRead() {
    try { var all = JSON.parse(localStorage.getItem(SNAP_KEY) || "{}"); return all && all[snapKey()] || null; } catch (e) { return null; }
  }
  function snapSave(files) {
    try { localStorage.setItem(SNAP_KEY, JSON.stringify(CORE.keep(localStorage.getItem(SNAP_KEY), snapKey(), CORE.snapshot(files, base), Date.now()))); } catch (e) {}
  }
  function relOf(p) { return p === base ? "" : p.slice(base.length + 1); }
  // "+5.4 GB" / "−300 MB" / "" under 1 MB.
  function grew(now, then) {
    if (then == null) return "";
    var d = now - then;
    if (Math.abs(d) < 1048576) return "";
    return (d > 0 ? "+" : "\u2212") + fmtBytes(Math.abs(d));
  }
  function fmtDay(ms) {
    try { return new Date(ms).toLocaleDateString(LOC, { day: "numeric", month: "short" }); } catch (e) { return ""; }
  }
  function disk() { return ctx && ctx.fs ? ctx.fs() : null; }
  function toast(s) { if (ctx && ctx.toast) ctx.toast(s); }
  function shown(p) {
    if (place === "computer") return p.slice(9) || "/";
    if (p === ROOT) return "/";
    return p.indexOf(ROOT + "/") === 0 ? p.slice(ROOT.length) : p;
  }

  // ---------- adding up ----------
  function walk(g, onCount) {
    function live() { return g === gen && !(state && state.halt); }
    if (place === "computer") {
      if (!src || !src.list) return Promise.reject(new Error("noplace"));
      return src.list(base, true, live, onCount);
    }
    var fs = disk(), found = [], dirs = [base], seen = 0;
    if (!fs) return Promise.reject(new Error("nodisk"));
    function next() {
      if (!live() || !dirs.length || found.length >= MAX_FILES || seen >= MAX_DIRS) return Promise.resolve();
      var d = dirs.shift();
      seen++;
      return fs.ls(d).then(function (list) {
        (list || []).forEach(function (e) {
          if (!e || typeof e.name !== "string" || !e.name) return;
          var p = d + "/" + e.name;
          if (e.dir) dirs.push(p);
          else found.push({ p: p, s: e.size || 0, m: e.mtime || 0, ns: !e.size && !e.mtime });
        });
        if (onCount) onCount(found.length);
      }, function () {}).then(next);
    }
    // The browser disk (OPFS) lists names only: the size from a stat.
    function stats() {
      var todo = found.filter(function (f) { return f.ns; }), i = 0;
      function worker() {
        if (!live() || i >= todo.length) return Promise.resolve();
        var f = todo[i++];
        return fs.stat(f.p).then(function (st) { if (st) f.s = st.size || 0; }, function () {}).then(worker);
      }
      var w = [];
      for (var k = 0; k < 8; k++) w.push(worker());
      return Promise.all(w);
    }
    return next().then(stats).then(function () { return found; });
  }
  function addUp() {
    var g = ++gen;
    var last = snapRead();
    state = { phase: "walk", n: 0, files: [], limit: PAGE, prev: last, prevAt: last && last.at };
    at = base;
    paint();
    walk(g, function (n) {
      if (g !== gen) return;
      state.n = n;
      paintMsg();
    }).then(function (files) {
      if (g !== gen) return;
      state.files = files || [];
      if (state.phase === "walk") { state.phase = "done"; snapSave(state.files); }
      paint();
    }, function (e) {
      if (g !== gen) return;
      state.phase = e && e.message === "noplace" ? "noplace" : "nodisk";
      paint();
    });
  }
  // The walk ends at its next folder and hands over what it has.
  function stop() {
    if (!state || state.phase !== "walk") return;
    state.halt = true;
    state.phase = "stopped";
    paintMsg();
  }

  // ---------- actions ----------
  function confirmDlg(text, okText) {
    return new Promise(function (resolve) {
      var d = el("dialog", "dp-dlg sp-dlg");
      var f = el("div");
      f.appendChild(el("p", "", text));
      var row = el("menu", "dlg-row");
      var no = el("button", "", t("sp.cancel"));
      no.type = "button";
      no.addEventListener("click", function () { d.close(); });
      var yes = el("button", "danger", okText);
      yes.type = "button";
      yes.addEventListener("click", function () { d.close("yes"); });
      row.appendChild(no); row.appendChild(yes);
      f.appendChild(row);
      d.appendChild(f);
      document.body.appendChild(d);
      d.addEventListener("close", function () { resolve(d.returnValue === "yes"); d.remove(); });
      d.showModal();
      no.focus();
    });
  }
  function canTrash(p) {
    if (!ctx) return false;
    if (place === "computer") return !!(src && src.remove);
    return !!ctx.trash && !(ctx.isTrash && ctx.isTrash(p)) && p !== ROOT;
  }
  function trashOne(r) {
    var ask = t(place === "computer" ? "sp.trashAskCmp" : "sp.trashAsk", { name: r.name, b: fmtBytes(r.bytes) });
    confirmDlg(ask, t("sp.trash")).then(function (yes) {
      if (!yes || !state) return;
      var go = place === "computer" ? src.remove({ p: r.path }) : ctx.trash(r.path);
      Promise.resolve(go).then(function () {
        state.files = CORE.without(state.files, r.path);
        toast(t("sp.trashed", { name: r.name }));
        if (place === "disk" && ctx.onDiskChanged) ctx.onDiskChanged();
        paint();
      }, function () { toast(t("sp.fail", { name: r.name })); });
    });
  }
  function showIn(p, isDir) {
    if (place === "computer") { if (src && src.open) src.open(isDir ? p + "/x" : p); return; }
    if (isDir) { if (ctx.openFolder) ctx.openFolder(p); }
    else if (ctx.openFile) ctx.openFile(p);
  }

  // ---------- Free up space ----------
  var clean = { ids: null, rows: null, ticks: {}, busy: "", line: "", seq: 0, disk: null };
  function topDoc() {
    try { if (window.parent && window.parent !== window && window.parent.document) return window.parent.document; } catch (e) {}
    return document;
  }
  // One request to the System extension; resolves null without one.
  function cleanCall(op, cats) {
    var id = "sp" + (++clean.seq) + "-" + Date.now().toString(36), doc = topDoc();
    return new Promise(function (resolve) {
      var done = false;
      function on(e) {
        var a = CORE.answer(e.detail, id);
        if (!a || done) return;
        done = true;
        doc.removeEventListener("oros-clean-done", on);
        resolve(a);
      }
      doc.addEventListener("oros-clean-done", on);
      // a check of a big %TEMP% can take a while; no answer at all = no extension
      setTimeout(function () { if (!done) { done = true; doc.removeEventListener("oros-clean-done", on); resolve(null); } }, op === "cats" ? 4000 : 180000);
      try { doc.dispatchEvent(new CustomEvent("oros-clean", { detail: CORE.ask(op, cats, id) })); } catch (e) { done = true; resolve(null); }
    });
  }
  function cleanProbe() {
    if (clean.ids) return;
    cleanCall("cats").then(function (a) {
      clean.ids = a && a.ok ? a.cats : [];
      clean.ticks = CORE.defaults(clean.ids);
      if (active) paintClean();
    });
  }
  function catName(id) { return t(id === "trash" && WIN ? "sp.cat.bin" : "sp.cat." + id); }
  function busyName(b) { return { firefox: "Firefox", chrome: "Chrome", chromium: "Chromium", edge: "Edge" }[b] || b; }
  function rowOf(id) {
    return clean.rows ? clean.rows.filter(function (r) { return r.id === id; })[0] || null : null;
  }
  // The main disk's free space, from the System extension's
  // "oros-sysinfo" (SYSINFO-1); none = no line.
  function sysDisk() {
    var doc = topDoc();
    if (doc.documentElement.getAttribute("data-oros-sysinfo") !== "1") return;
    var done = false;
    function on(e) {
      if (done) return;
      done = true;
      doc.removeEventListener("oros-sysinfo-done", on);
      var r = null;
      try { r = JSON.parse(typeof e.detail === "string" ? e.detail : ""); } catch (x) { r = null; }
      var d = r && r.ok && r.info ? CORE.systemDisk(r.info.disks, WIN) : null;
      clean.disk = d ? { name: String(d.name).slice(0, 40), freeMB: Math.max(0, Math.floor(+d.freeMB || 0)), totalMB: Math.floor(+d.totalMB) } : null;
      if (active) paintClean();
    }
    doc.addEventListener("oros-sysinfo-done", on);
    setTimeout(function () { on({ detail: "" }); }, 8000);
    try { doc.dispatchEvent(new CustomEvent("oros-sysinfo", { detail: "get" })); } catch (e) { on({ detail: "" }); }
  }
  function cleanCheck() {
    var ids = clean.ids.slice();
    clean.busy = "check"; clean.line = "";
    paintClean();
    sysDisk();
    return cleanCall("scan", ids).then(function (a) {
      clean.busy = "";
      if (!a || !a.ok) { clean.line = t("sp.cl.fail"); clean.rows = null; }
      else clean.rows = a.cats;
      if (active) paintClean();
    });
  }
  function cleanRun() {
    var ids = clean.ids.filter(function (id) { return clean.ticks[id]; });
    var tot = CORE.picked(clean.rows, clean.ticks);
    if (!tot.bytes && !tot.files) { clean.line = t("sp.cl.none"); paintClean(); return; }
    var bin = clean.ticks.trash && rowOf("trash") && rowOf("trash").files;
    var ask = t(bin ? "sp.cl.askBin" : "sp.cl.ask", { b: fmtBytes(tot.bytes), n: fmtN(tot.files), bin: catName("trash") });
    confirmDlg(ask, t("sp.cl.run")).then(function (yes) {
      if (!yes) return;
      clean.busy = "run"; clean.line = "";
      paintClean();
      cleanCall("run", ids).then(function (a) {
        clean.busy = "";
        if (!a || !a.ok) { clean.line = t("sp.cl.fail"); clean.rows = null; paintClean(); return; }
        var freed = 0, skipped = 0;
        a.cats.forEach(function (c) { freed += c.bytes; skipped += c.skipped; });
        var line = t("sp.cl.done", { b: fmtBytes(freed) }) + (skipped ? " " + t("sp.cl.skipped", { n: fmtN(skipped) }) : "");
        // sizes again, so the card shows what is left
        cleanCheck().then(function () { clean.line = line; if (active) paintClean(); });
      });
    });
  }
  function paintClean() {
    var box = $("sp-clean");
    if (!box) return;
    box.hidden = !(clean.ids && clean.ids.length);
    if (box.hidden) return;
    box.innerHTML = "";
    box.appendChild(el("h2", "sp-sec", t("sp.cl.title")));
    box.appendChild(el("p", "sp-note", t("sp.cl.how")));
    // SPACE-FREE: free now → after cleaning, on the computer's main disk.
    var fd = clean.disk, pk = clean.rows ? CORE.picked(clean.rows, clean.ticks) : null;
    if (fd && pk) {
      var free = Math.min(fd.freeMB, fd.totalMB) * 1048576, tot = fd.totalMB * 1048576, after = Math.min(tot, free + pk.bytes);
      var fl = el("div", "sp-free");
      fl.appendChild(el("span", "sp-free-t", t("sp.cl.free", { disk: fd.name, a: fmtBytes(free), b: fmtBytes(after) })));
      var fb = el("span", "sp-barbg sp-free-bar");
      var f2 = el("span", "sp-fill sp-free-after");
      f2.style.width = CORE.share(after, tot) + "%";
      var f1 = el("span", "sp-fill sp-free-now");
      f1.style.width = CORE.share(free, tot) + "%";
      fb.appendChild(f2);
      fb.appendChild(f1);
      fl.appendChild(fb);
      box.appendChild(fl);
    }
    var ul = el("ul", "sp-cats");
    clean.ids.forEach(function (id) {
      var li = el("li", "sp-cat");
      var lb = el("label", "sp-catl");
      var cb = el("input");
      cb.type = "checkbox";
      cb.checked = !!clean.ticks[id];
      cb.disabled = !!clean.busy;
      cb.addEventListener("change", function () { clean.ticks[id] = cb.checked; if (clean.disk) paintClean(); else paintCleanBtns(); });
      lb.appendChild(cb);
      var txt = el("span", "sp-catt");
      txt.appendChild(el("span", "sp-catn", catName(id)));
      txt.appendChild(el("span", "sp-cath", t("sp.hint." + id)));
      lb.appendChild(txt);
      li.appendChild(lb);
      var r = rowOf(id), sz = t("sp.cl.unknown");
      if (r && r.error) sz = t("sp.cl.na");
      else if (r) sz = t(r.files === 1 ? "sp.cl.size1" : "sp.cl.size", { b: fmtBytes(r.bytes), n: fmtN(r.files) });
      var s = el("span", "sp-cats-size", sz);
      li.appendChild(s);
      if (r && r.busy && r.busy.length) li.appendChild(el("span", "sp-busy", t("sp.cl.busy", { b: r.busy.map(busyName).join(", ") })));
      ul.appendChild(li);
    });
    box.appendChild(ul);
    var row = el("div", "sp-clrow");
    var chk = el("button", "sp-btn", clean.busy === "check" ? t("sp.cl.checking") : t("sp.cl.check"));
    chk.type = "button";
    chk.id = "sp-cl-check";
    chk.addEventListener("click", function () { if (!clean.busy) cleanCheck(); });
    var go = el("button", "sp-btn danger", clean.busy === "run" ? t("sp.cl.running") : t("sp.cl.run"));
    go.type = "button";
    go.id = "sp-cl-run";
    go.addEventListener("click", function () { if (!clean.busy) cleanRun(); });
    row.appendChild(chk); row.appendChild(go);
    var st = el("span", "sp-clline", clean.line);
    st.setAttribute("role", "status");
    row.appendChild(st);
    box.appendChild(row);
    paintCleanBtns();
  }
  function paintCleanBtns() {
    var chk = $("sp-cl-check"), go = $("sp-cl-run");
    if (chk) chk.disabled = !!clean.busy;
    if (go) go.disabled = !!clean.busy || !clean.rows || !CORE.picked(clean.rows, clean.ticks).files;
  }

  // ---------- painting ----------
  function ensurePanel() {
    if ($("sp-panel")) return;
    var bar = el("div", "dbx-bar sp-bar");
    bar.id = "sp-bar";
    bar.appendChild(el("strong", "sp-title", t("sp.title")));
    var sc = el("span", "sp-scope");
    sc.id = "sp-scope";
    bar.appendChild(sc);
    bar.appendChild(el("span", "sp-gap"));
    var again = el("button", "tool");
    again.type = "button";
    again.id = "sp-again";
    setIcon(again, ICON.again);
    again.title = t("sp.again");
    again.setAttribute("aria-label", t("sp.again"));
    again.addEventListener("click", addUp);
    bar.appendChild(again);
    var host = $("bar");
    if (host) host.appendChild(bar);

    var panel = el("section", "dbx-panel sp-panel");
    panel.id = "sp-panel";
    var msg = el("div", "sp-msg");
    msg.id = "sp-msg";
    msg.setAttribute("role", "status");
    msg.setAttribute("aria-live", "polite");
    panel.appendChild(msg);
    var list = el("div", "sp-list");
    list.id = "sp-list";
    var cl = el("section", "sp-clean");
    cl.id = "sp-clean";
    cl.hidden = true;
    list.appendChild(cl);
    var lv = el("div", "sp-level");
    lv.id = "sp-level";
    list.appendChild(lv);
    panel.appendChild(list);
    var split = $("split");
    if (split) split.appendChild(panel);
  }
  function paintMsg() {
    var m = $("sp-msg");
    if (!m || !state) return;
    m.innerHTML = "";
    var line = "";
    if (state.phase === "walk") line = t("sp.adding", { n: fmtN(state.n) });
    else if (state.phase === "nodisk") line = t("sp.noDisk");
    else if (state.phase === "noplace") line = t("sp.noPlace");
    else {
      var tl = CORE.tally(state.files, at);
      line = tl.files ? t(tl.files === 1 ? "sp.sum1" : "sp.sum", { b: fmtBytes(tl.bytes), n: fmtN(tl.files) }) : t("sp.empty");
      if (state.phase === "stopped") line = t("sp.stopped") + " " + line;
      else if (state.prev && tl.files) {
        var g0 = grew(tl.bytes, CORE.before(state.prev, relOf(at)));
        line += " " + (g0 ? t("sp.since", { d: fmtDay(state.prevAt), b: g0 }) : t("sp.same", { d: fmtDay(state.prevAt) }));
      }
    }
    if (at !== base && (state.phase === "done" || state.phase === "stopped")) {
      var up = el("button", "sp-up");
      up.type = "button";
      setIcon(up, ICON.up);
      up.appendChild(document.createTextNode(" " + t("sp.up")));
      up.addEventListener("click", function () { at = dirName(at) || base; if (at.length < base.length) at = base; state.limit = PAGE; paint(); });
      m.appendChild(up);
      m.appendChild(el("span", "sp-at", shown(at)));
    }
    m.appendChild(el("span", "sp-line", line));
    if (state.phase === "walk") {
      var b = el("button", "sp-btn", t("sp.stop"));
      b.type = "button";
      b.addEventListener("click", stop);
      m.appendChild(b);
    }
  }
  // The icons are fixed SVG markup of this file (ICON); they are parsed
  // as nodes, never written as HTML from a value (SH-10).
  function setIcon(node, svg) {
    node.textContent = "";
    node.appendChild(document.createRange().createContextualFragment(svg));
  }
  function actBtn(icon, label, name, fn, cls) {
    var b = el("button", "tool sp-act" + (cls ? " " + cls : ""));
    b.type = "button";
    setIcon(b, icon);
    b.title = label;
    b.setAttribute("aria-label", label + ": " + name);
    b.addEventListener("click", fn);
    return b;
  }
  function rowEl(r, max, sub) {
    var li = el("li", "sp-row" + (r.dir ? " dir" : ""));
    var what = el(r.dir ? "button" : "div", "sp-what");
    if (r.dir) {
      what.type = "button";
      what.addEventListener("click", function () { at = r.path; state.limit = PAGE; paint(); var l = $("sp-list"); if (l) l.scrollTop = 0; });
    }
    var head = el("span", "sp-head");
    var g = el("span", "sp-glyph");
    setIcon(g, r.dir ? ICON.folder : ICON.file);
    head.appendChild(g);
    head.appendChild(el("span", "sp-name", r.name));
    head.appendChild(el("span", "sp-size", fmtBytes(r.bytes)));
    what.appendChild(head);
    var bar = el("span", "sp-barbg");
    var fill = el("span", "sp-fill");
    fill.style.width = CORE.share(r.bytes, max) + "%";
    bar.appendChild(fill);
    what.appendChild(bar);
    if (sub) what.appendChild(el("span", "sp-sub", sub));
    li.appendChild(what);
    li.appendChild(actBtn(ICON.folder, t("sp.open"), r.name, function () { showIn(r.dir ? r.path : r.path, r.dir); }));
    if (r.dir && ctx && ctx.findDupes) li.appendChild(actBtn(ICON.dupes, t("sp.dupes"), r.name, function () { ctx.findDupes(r.path, place === "computer" ? "computer" : undefined); }));
    if (canTrash(r.path)) li.appendChild(actBtn(ICON.trash, t("sp.trash"), r.name, function () { trashOne(r); }, "sp-del"));
    return li;
  }
  function paintList() {
    var lv = $("sp-level");
    if (!lv) return;
    lv.innerHTML = "";
    if (!state || (state.phase !== "done" && state.phase !== "stopped")) return;
    var tl = CORE.tally(state.files, at);
    if (!tl.rows.length) return;
    var max = tl.rows[0].bytes;
    var ul = el("ul", "sp-rows");
    tl.rows.slice(0, state.limit).forEach(function (r) {
      var sub = r.dir ? t(r.files === 1 ? "sp.file1" : "sp.files", { n: fmtN(r.files) }) : "";
      if (r.dir && state.prev && state.phase === "done") {
        var g1 = grew(r.bytes, CORE.before(state.prev, relOf(r.path)));
        if (g1) sub += " \u00b7 " + t("sp.grew", { b: g1 });
      }
      ul.appendChild(rowEl(r, max, sub));
    });
    lv.appendChild(ul);
    if (tl.rows.length > state.limit) {
      var more = el("button", "sp-btn sp-more", t("sp.more"));
      more.type = "button";
      more.addEventListener("click", function () { state.limit += PAGE; paintList(); });
      lv.appendChild(more);
    }
    var big = CORE.biggest(state.files, at, 20);
    if (big.length > 1 && tl.rows.some(function (r) { return r.dir; })) {
      lv.appendChild(el("h2", "sp-sec", t("sp.big")));
      var ub = el("ul", "sp-rows");
      var bmax = big[0].s || 0;
      big.forEach(function (f) {
        ub.appendChild(rowEl({ name: baseName(f.p), path: f.p, dir: false, bytes: f.s || 0 }, bmax, shown(dirName(f.p))));
      });
      lv.appendChild(ub);
    }
  }
  function paint() {
    if (!active) return;
    ensurePanel();
    var sc = $("sp-scope");
    if (sc) sc.textContent = place === "computer" ? t("sp.scopeCmp", { f: shown(base) })
      : base === ROOT ? t("sp.scopeAll") : t("sp.scope", { f: shown(base) });
    var again = $("sp-again");
    if (again) again.disabled = !!(state && state.phase === "walk");
    paintMsg();
    paintList();
    paintClean();
  }

  // ---------- place in the tree ----------
  function treeNode() {
    var wrap = el("div", "dbx-tree dp-tree sp-tree");
    var node = el("div", "tnode" + (active ? " selected" : ""));
    node.style.paddingLeft = "6px";
    node.tabIndex = 0;
    node.setAttribute("role", "button");
    node.appendChild(el("span", "caret empty"));
    var g = el("span", "glyph");
    setIcon(g, ICON.space);
    node.appendChild(g);
    node.appendChild(el("span", "tname", t("sp.tree")));
    function open() {
      if (ctx && ctx.closeDrawer) ctx.closeDrawer();
      enter(ROOT);
    }
    node.addEventListener("click", open);
    node.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    wrap.appendChild(node);
    return wrap;
  }

  // ---------- enter / leave ----------
  function enter(folder, where) {
    var pl = where === "computer" ? "computer" : "disk";
    var f;
    if (pl === "computer") f = typeof folder === "string" && folder.indexOf("/computer/") === 0 ? folder.replace(/\/+$/, "") : "/computer/home";
    else f = typeof folder === "string" && (folder === ROOT || folder.indexOf(ROOT + "/") === 0) ? folder.replace(/\/+$/, "") : ROOT;
    src = pl === "computer" ? (ctx && ctx.source ? ctx.source("computer") : null) : null;
    if (ctx && ctx.onEnter) ctx.onEnter();
    active = true;
    place = pl;
    base = f;
    document.body.classList.add("sp-mode");
    ensurePanel();
    addUp();
    cleanProbe();
    if (ctx && ctx.afterEnter) ctx.afterEnter();
  }
  function leave() {
    if (!active) return;
    gen++;
    active = false;
    state = null;
    var l = $("sp-level");
    if (l) l.innerHTML = "";
    document.body.classList.remove("sp-mode");
  }
  function init(c) {
    ctx = c || {};
    if (ctx.root) ROOT = ctx.root;
    base = at = ROOT;
  }

  window.OrosFilesSpace = {
    init: init,
    treeNode: treeNode,
    enter: enter,
    leave: leave,
    isActive: function () { return active; },
    t: t
  };
})();
