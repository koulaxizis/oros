// ============================================================
// orOS Files — drive.js (orOS Drive folders inside Files: VD-OD)
// ------------------------------------------------------------
// F1 DRIVE-ONE (2026-12-12, Chris «Ναι σε όλα»): orOS Drive is no
// longer a place of its own. Files › Drive lists, in the ordinary
// Files view, both the files on this device and the files orOS Drive
// keeps in the cloud only (orosVault.remoteOnly), with a cloud mark.
// This module gives Files what that takes:
//   · rows(path): the cloud-only files and folders right under path;
//   · ensureLocal(paths): download what a command needs first;
//   · removeCloud(path): delete the cloud-only part everywhere;
//   · a bar of folder buttons (Keep on this device, on all devices,
//     Free up space, the phone's orOS Drive app).
// Opening a cloud file downloads it onto the disk first (fetch), then
// Files opens it as usual. Strings EN/EL here, DE in i18n/de/files.js.
// Files is the only caller: OrosFilesDrive.init(ctx) at boot.
// ============================================================
(function () {
  "use strict";

  // orosI18n (../i18n.js): the full language code, a pack language included.
  var LANG = (function () {
    if (window.orosI18n) return window.orosI18n.lang();
    try { return localStorage.getItem("oros-lang") === "el" ? "el" : "en"; } catch (e) { return "en"; }
  })();

  var STRINGS = {
    en: {
      "state.cloud":"In the cloud only",
      "keep":       "Keep on this device",
      "kept":       "Kept on this device",
      "keptToast":  "This folder will be downloaded and kept on this device",
      "unkeep":     "Stop keeping on this device",
      "all":        "Keep on all my devices",
      "unall":      "Stop keeping on all my devices",
      "allToast":   "This folder will be downloaded and kept on every device where you use orOS; changes go both ways with your computer",
      "allKept":    "Kept on all your devices",
      "free":       "Free up space",
      "freed":      "{n} files are now in the cloud only",
      "freedOne":   "1 file is now in the cloud only",
      "freedNone":  "Nothing to free here (files changed on this device stay)",
      "fetching":   "Downloading {name}…",
      "fetchFail":  "Could not download {name}",
      "off.title":  "Turn on sync to see orOS Drive",
      "off.body":   "orOS Drive folders live in your encrypted Vault. Connect Dropbox and unlock sync in Settings.",
      "intro.title":"No computers or phones yet",
      "intro.body": "Folders you mirror with the orOS Drive app (Windows, Linux, Android) appear here. They stay in the cloud until you open them, so this device does not fill up.",
      "intro.get":  "Get orOS Drive",
      "phone":      "Open orOS Drive to back up folders of this phone",
      "phoneGet":   "Get orOS Drive to back up folders of this phone",
      "fetchingN":  "Downloading {i} of {n}…",
      "tools":      "orOS Drive: this folder",
      "q.btn":      "Waiting on the computer ({n})",
      "q.title":    "Still to go up from your computers",
      "q.dev":      "{dev}: {n} files ({size}) still to go up · as of {when}",
      "q.devOne":   "{dev}: 1 file ({size}) still to go up · as of {when}",
      "q.next":     "Next, in the order they go:",
      "q.first":    "Send first",
      "q.asked":    "Asked",
      "q.other":    "Another file of this computer",
      "q.otherHint":"Its place under Drive, for example {ex}",
      "q.note":     "orOS Drive on the computer sends it ahead of the rest in its next pass (usually within a few minutes, while the computer is on). The ask lasts an hour; nothing is deleted or downloaded.",
      "q.done":     "Asked: {name} goes first",
      "q.bad":      "That is not a file of a computer in Drive",
      "q.off":      "Sync is off on this device, so the computer cannot be asked",
      "q.err":      "The ask could not be saved; try again",
      "q.empty":    "Nothing is waiting on your computers.",
      "q.close":    "Close",
      "dev.pc":     "Computer ({name})",
      "dev.phone":  "Phone ({name})",
      "dev.any":    "Device ({name})",
      "place":      "Drive",
      "keptToast1": "It will be downloaded and kept on this device",
      "cloudOnly":  "Leave only in the cloud",
      "sm.synced":  "Synced",
      "sm.up":      "Waiting to upload",
      "sm.held":    "Big file: goes up once it stops changing",
      "sm.conflict":"Conflict copy: it changed here and elsewhere, both were kept",
      "dl.title":   "Downloading from Drive",
      "dl.file":    "{i} of {n}: {name}",
      "dl.of":      "{got} of {total}",
      "dl.cancel":  "Cancel",
      "dl.retry":   "Try again",
      "dl.close":   "Close",
      "dl.e.offline":"No connection. Check the internet and try again.",
      "dl.e.missing":"It is no longer in the cloud (it may have been deleted on another device).",
      "dl.e.space": "There is not enough space on this device.",
      "dl.e.check": "It arrived damaged and was not saved.",
      "dl.e.other": "Try again in a moment.",
      "f.desktop":  "Desktop",
      "f.documents":"Documents",
      "f.downloads":"Downloads",
      "f.music":    "Music",
      "f.pictures": "Pictures",
      "f.videos":   "Videos",
      "f.camera":   "Camera backup",
      "lbl.title":  "Name in orOS",
      "lbl.hint":   "The folder itself keeps the name “{name}” on the computer or phone. This name shows only in orOS, on all your devices. Leave it empty for the usual name.",
      "tooMany":    "{n} files here are in the cloud only. Use \u201cKeep on this device\u201d for the folder first.",
      "cloudNote":  "{n} files are only in the cloud: they leave orOS for good (the copies on your computers stay in their trash).",
      "cloudOne":   "1 file is only in the cloud: it leaves orOS for good (the copy on your computer stays in its trash)."
    },
    el: {
      "state.cloud":"Μόνο στο cloud",
      "keep":       "Κράτησέ το σε αυτή τη συσκευή",
      "kept":       "Μένει σε αυτή τη συσκευή",
      "keptToast":  "Ο φάκελος θα κατέβει και θα μείνει σε αυτή τη συσκευή",
      "unkeep":     "Να μη μένει σε αυτή τη συσκευή",
      "all":        "Κράτησέ το σε όλες τις συσκευές μου",
      "unall":      "Να μη μένει σε όλες τις συσκευές μου",
      "allToast":   "Ο φάκελος θα κατέβει και θα μένει σε κάθε συσκευή όπου χρησιμοποιείς το orOS· οι αλλαγές πάνε και προς τις δύο μεριές με τον υπολογιστή σου",
      "allKept":    "Μένει σε όλες τις συσκευές σου",
      "free":       "Απελευθέρωση χώρου",
      "freed":      "{n} αρχεία είναι πλέον μόνο στο cloud",
      "freedOne":   "1 αρχείο είναι πλέον μόνο στο cloud",
      "freedNone":  "Δεν υπάρχει κάτι να απελευθερωθεί (όσα άλλαξαν εδώ μένουν)",
      "fetching":   "Λήψη {name}…",
      "fetchFail":  "Δεν ήταν δυνατή η λήψη του {name}",
      "off.title":  "Ενεργοποίησε το sync για να δεις το orOS Drive",
      "off.body":   "Οι φάκελοι του orOS Drive βρίσκονται στο κρυπτογραφημένο Vault σου. Σύνδεσε το Dropbox και ξεκλείδωσε το sync στις Ρυθμίσεις.",
      "intro.title":"Δεν υπάρχουν ακόμα υπολογιστές ή κινητά",
      "intro.body": "Οι φάκελοι που αντικατοπτρίζεις με την εφαρμογή orOS Drive (Windows, Linux, Android) εμφανίζονται εδώ. Μένουν στο cloud μέχρι να τους ανοίξεις, ώστε να μη γεμίζει αυτή η συσκευή.",
      "intro.get":  "Λήψη του orOS Drive",
      "phone":      "Άνοιγμα του orOS Drive για αντίγραφα φακέλων του κινητού",
      "phoneGet":   "Λήψη του orOS Drive για αντίγραφα φακέλων του κινητού",
      "fetchingN":  "Λήψη {i} από {n}…",
      "tools":      "orOS Drive: αυτός ο φάκελος",
      "q.btn":      "Αναμονή στον υπολογιστή ({n})",
      "q.title":    "Όσα μένουν να ανέβουν από τους υπολογιστές σου",
      "q.dev":      "{dev}: {n} αρχεία ({size}) μένουν να ανέβουν · στις {when}",
      "q.devOne":   "{dev}: 1 αρχείο ({size}) μένει να ανέβει · στις {when}",
      "q.next":     "Επόμενα, με τη σειρά που ανεβαίνουν:",
      "q.first":    "Στείλε πρώτα",
      "q.asked":    "Ζητήθηκε",
      "q.other":    "Άλλο αρχείο αυτού του υπολογιστή",
      "q.otherHint":"Η θέση του στο Drive, για παράδειγμα {ex}",
      "q.note":     "Το orOS Drive στον υπολογιστή το στέλνει πριν από τα υπόλοιπα στο επόμενο πέρασμά του (συνήθως μέσα σε λίγα λεπτά, όσο ο υπολογιστής είναι ανοιχτός). Το αίτημα ισχύει μία ώρα· τίποτα δεν σβήνεται ούτε κατεβαίνει.",
      "q.done":     "Ζητήθηκε: το {name} ανεβαίνει πρώτο",
      "q.bad":      "Αυτό δεν είναι αρχείο υπολογιστή στο Drive",
      "q.off":      "Ο συγχρονισμός είναι κλειστός σε αυτή τη συσκευή, οπότε δεν γίνεται αίτημα στον υπολογιστή",
      "q.err":      "Το αίτημα δεν αποθηκεύτηκε· δοκίμασε ξανά",
      "q.empty":    "Τίποτα δεν περιμένει στους υπολογιστές σου.",
      "q.close":    "Κλείσιμο",
      "dev.pc":     "Υπολογιστής ({name})",
      "dev.phone":  "Κινητό ({name})",
      "dev.any":    "Συσκευή ({name})",
      "place":      "Drive",
      "keptToast1": "Θα κατέβει και θα μείνει σε αυτή τη συσκευή",
      "cloudOnly":  "Άφησέ το μόνο στο cloud",
      "sm.synced":  "Συγχρονισμένο",
      "sm.up":      "Περιμένει να ανέβει",
      "sm.held":    "Μεγάλο αρχείο: ανεβαίνει όταν σταματήσει να αλλάζει",
      "sm.conflict":"Αντίγραφο σύγκρουσης: άλλαξε εδώ και αλλού, κρατήθηκαν και τα δύο",
      "dl.title":   "Λήψη από το Drive",
      "dl.file":    "{i} από {n}: {name}",
      "dl.of":      "{got} από {total}",
      "dl.cancel":  "Άκυρο",
      "dl.retry":   "Δοκίμασε ξανά",
      "dl.close":   "Κλείσιμο",
      "dl.e.offline":"Δεν υπάρχει σύνδεση. Έλεγξε το internet και δοκίμασε ξανά.",
      "dl.e.missing":"Δεν υπάρχει πια στο cloud (ίσως σβήστηκε σε άλλη συσκευή).",
      "dl.e.space": "Δεν υπάρχει αρκετός χώρος σε αυτή τη συσκευή.",
      "dl.e.check": "Έφτασε χαλασμένο και δεν αποθηκεύτηκε.",
      "dl.e.other": "Δοκίμασε ξανά σε λίγο.",
      "f.desktop":  "Επιφάνεια εργασίας",
      "f.documents":"Έγγραφα",
      "f.downloads":"Λήψεις",
      "f.music":    "Μουσική",
      "f.pictures": "Εικόνες",
      "f.videos":   "Βίντεο",
      "f.camera":   "Αντίγραφα κάμερας",
      "lbl.title":  "Όνομα στο orOS",
      "lbl.hint":   "Ο ίδιος ο φάκελος κρατά το όνομα «{name}» στον υπολογιστή ή στο κινητό. Αυτό το όνομα φαίνεται μόνο στο orOS, σε όλες τις συσκευές σου. Άφησέ το κενό για το συνηθισμένο όνομα.",
      "tooMany":    "{n} αρχεία εδώ είναι μόνο στο cloud. Πάτησε πρώτα «Κράτησέ το σε αυτή τη συσκευή» για τον φάκελο.",
      "cloudNote":  "{n} αρχεία είναι μόνο στο cloud: φεύγουν οριστικά από το orOS (τα αντίγραφα στους υπολογιστές σου μένουν στον κάδο τους).",
      "cloudOne":   "1 αρχείο είναι μόνο στο cloud: φεύγει οριστικά από το orOS (το αντίγραφο στον υπολογιστή σου μένει στον κάδο του)."
    }
  };

  if (window.orosI18n) window.orosI18n.table(STRINGS, "files", LANG);

  function t(k, vars) {
    var s = (STRINGS[LANG] && STRINGS[LANG][k]) || STRINGS.en[k] || k;
    if (vars) Object.keys(vars).forEach(function (v) { s = s.split("{" + v + "}").join(String(vars[v])); });
    return s;
  }

  // F4 SYNC-MARKS: one small mark per row (cloud-only rows have the
  // cloud badge instead).
  var MARK = {
    synced:   '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>',
    up:       '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
    held:     '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    conflict: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h2"/></svg>'
  };
  var ICON = {
    cloud:  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.5 19H7a5 5 0 1 1 1.1-9.9A6 6 0 0 1 19.6 11 4 4 0 0 1 17.5 19z"/></svg>',
    all:    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="14" height="10" rx="1.5"/><path d="M6 18h6"/><rect x="17" y="8" width="5" height="12" rx="1"/></svg>',
    pin:    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>',
    phone:  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/></svg>',
    queue:  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 17V7M4 11l4-4 4 4M14 8h7M14 12h7M14 16h7"/></svg>',
    free:   '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21V9M7 14l5-5 5 5M5 3h14"/></svg>'
  };

  // A folder with more cloud-only files than this is not downloaded by
  // a command (copy, move, rename, zip…): "Keep on this device" is the
  // way for a big folder, with its own progress in the sync.
  var LOCAL_MAX = 300;

  var ctx = null;
  var root = "/internal/Drive";
  var busy = false;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function under(p, r) { return p === r || p.indexOf(r + "/") === 0; }
  function toast(s) { if (ctx && ctx.toast) ctx.toast(s); }
  function vault() {
    try { var v = ctx && ctx.vault ? ctx.vault() : null; return (v && typeof v.remoteOnly === "function") ? v : null; }
    catch (e) { return null; }
  }
  function inDrive(p) { return typeof p === "string" && under(p, root); }
  // The cloud-only list is read from IndexedDB at start (VD-ODB).
  function ready(v) {
    if (!v || typeof v.odReady !== "function") return Promise.resolve();
    return Promise.resolve().then(function () { return v.odReady(); }).then(null, function () {});
  }

  // DRIVE-APP: inside the orOS Android app (phone.js in the shell) the
  // phone button opens the orOS Drive app (state.drive: installed) or
  // its download; null anywhere else.
  function phone() {
    try {
      var p = window.parent && window.parent !== window ? window.parent.orosPhone : null;
      return p && p.available() && p.state() ? p : null;
    } catch (e) { return null; }
  }

  // ---------- listing ----------
  // Cloud-only rows right under `path`: files { name, path, dir:false,
  // cloud:true, size, mtime } and the folders they imply { name, path,
  // dir:true, cloud:true }. Files puts its own disk rows first.
  // One index of the whole cloud-only list (folder → its rows), so a
  // folder walk (search, tree) over a Drive of 100k+ files does not scan
  // the list once per folder. Rebuilt after 60 s, on any vault event,
  // and after this module fetched or deleted something.
  var idx = null, idxAt = 0;
  function dropIdx() { idx = null; }
  function index(v) {
    if (idx && Date.now() - idxAt < 60000) return idx;
    var list;
    try { list = v.remoteOnly(root) || []; } catch (e) { list = []; }
    var map = {};
    list.forEach(function (r) {
      if (!r || typeof r.path !== "string" || r.path.indexOf(root + "/") !== 0) return;
      var parts = r.path.slice(root.length + 1).split("/"), dir = root;
      for (var i = 0; i < parts.length; i++) {
        var name = parts[i];
        if (!name) return;
        var kids = map[dir] || (map[dir] = {});
        var last = i === parts.length - 1, p = dir + "/" + name;
        if (!kids[name]) {
          kids[name] = last
            ? { name: name, path: p, dir: false, cloud: true, size: typeof r.s === "number" ? r.s : null, mtime: r.m || null }
            : { name: name, path: p, dir: true, cloud: true };
        }
        dir = p;
      }
    });
    idx = map; idxAt = Date.now();
    return idx;
  }
  function rows(path) {
    var v = vault();
    if (!v || !inDrive(path)) return Promise.resolve([]);
    return ready(v).then(function () {
      var kids = index(v)[path] || {};
      // Fresh objects: Files marks its rows (disp, sub, cloud) in place.
      return Object.keys(kids).map(function (k) {
        var o = {}, r = kids[k];
        Object.keys(r).forEach(function (f) { o[f] = r[f]; });
        return o;
      });
    });
  }

  // Cloud-only files at or under each path (a file's own path, or a
  // folder's files), without duplicates: [{ path, name, s }].
  function cloudUnder(paths) {
    var v = vault(), seen = {}, out = [];
    if (!v) return out;
    (paths || []).forEach(function (p) {
      if (!inDrive(p)) return;
      var l;
      try { l = v.remoteOnly(p) || []; } catch (e) { l = []; }
      l.forEach(function (r) {
        if (!r || typeof r.path !== "string" || seen[r.path]) return;
        if (r.path !== p && r.path.indexOf(p + "/") !== 0) return;
        seen[r.path] = 1;
        out.push({ path: r.path, name: r.path.slice(r.path.lastIndexOf("/") + 1), s: typeof r.s === "number" ? r.s : 0 });
      });
    });
    return out;
  }

  // Before a command that reads or moves files: every cloud-only file
  // it touches is downloaded first (VD-H checked), one at a time. A
  // download that takes more than a moment shows a window (F4
  // DRV-PROG): the name, a bar in MB, Cancel; a failure says why and
  // offers Try again. Resolves true when all of them are on this
  // device, false when the command must not run (too many, cancelled,
  // or one could not be downloaded).
  function ensureLocal(paths, onStep) {
    var v = vault();
    if (!v) return Promise.resolve(true);
    return ready(v).then(function () {
      var todo = cloudUnder(paths);
      if (!todo.length) return true;
      if (todo.length > LOCAL_MAX) { toast(t("tooMany", { n: todo.length })); return false; }
      return runFetch(v, todo, onStep);
    });
  }
  function mb(n) {
    n = +n || 0;
    return n >= 1048576 ? (n / 1048576).toFixed(n >= 104857600 ? 0 : 1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
  }
  function reasonOf(err) {
    var m = String(err && (err.name + " " + err.message) || "");
    if (/quota/i.test(m)) return "dl.e.space";
    if (/missing vault object|not in the vault|not found/i.test(m)) return "dl.e.missing";
    if (/hash|checksum|integrity/i.test(m)) return "dl.e.check";
    if ((typeof navigator !== "undefined" && navigator.onLine === false) || /failed to fetch|network/i.test(m)) return "dl.e.offline";
    return "dl.e.other";
  }
  function runFetch(v, todo, onStep) {
    return new Promise(function (resolve) {
      var i = 0, ctrl = null, dlg = null, shown = false, over = false, timer = null;
      var ui = {};
      // L2: the download is one of Files' operations too (list, Cancel).
      var OPS = ctx && ctx.ops && typeof ctx.ops.start === "function" ? ctx.ops : null;
      var op = OPS ? OPS.start("fetch", todo.length) : null;
      if (op) op.onCancel = function () { stop(); };
      function canDialog() { return typeof document.createElement === "function" && document.body; }
      function build() {
        if (dlg || !canDialog()) return;
        dlg = el("dialog", "f-dialog drv-dl");
        dlg.id = "drv-dl";
        ui.title = el("h3", "", t("dl.title"));
        ui.name = el("p", "drv-dl-name");
        ui.bar = el("progress", "drv-dl-bar");
        ui.num = el("p", "drv-dl-num");
        ui.err = el("p", "drv-dl-err");
        ui.err.hidden = true;
        var row = el("div", "dlg-row");
        ui.retry = el("button", "", t("dl.retry"));
        ui.retry.type = "button";
        ui.retry.hidden = true;
        ui.retry.addEventListener("click", function () { ui.err.hidden = true; ui.retry.hidden = true; ui.cancel.textContent = t("dl.cancel"); next(); });
        ui.cancel = el("button", "", t("dl.cancel"));
        ui.cancel.type = "button";
        ui.cancel.addEventListener("click", function () { stop(); });
        row.appendChild(ui.retry);
        row.appendChild(ui.cancel);
        [ui.title, ui.name, ui.bar, ui.num, ui.err, row].forEach(function (n) { dlg.appendChild(n); });
        dlg.addEventListener("cancel", function (e) { e.preventDefault(); stop(); });
        document.body.appendChild(dlg);
      }
      function show() {
        build();
        if (dlg && !shown) { shown = true; try { dlg.showModal(); } catch (e) { dlg.setAttribute("open", ""); } }
      }
      function finish(ok) {
        if (over) return;
        over = true;
        if (op) { if (!ok && op.state === "run") op.state = "cancel"; OPS.end(op); }
        if (timer) clearTimeout(timer);
        if (onStep) onStep("");
        if (dlg) { try { dlg.close(); } catch (e) {} dlg.remove(); }
        dropIdx();
        resolve(ok);
      }
      function stop() { if (ctrl) { try { ctrl.abort(); } catch (e) {} } finish(false); }
      function paint(got, total) {
        var r = todo[i], size = total || r.s || 0;
        var line = todo.length === 1 ? t("fetching", { name: r.name }) : t("fetchingN", { i: i + 1, n: todo.length });
        if (onStep) onStep(line);
        if (!dlg) return;
        ui.name.textContent = todo.length === 1 ? r.name : t("dl.file", { i: i + 1, n: todo.length, name: r.name });
        if (size) { ui.bar.max = size; ui.bar.value = Math.min(got, size); ui.num.textContent = t("dl.of", { got: mb(got), total: mb(size) }); }
        else { ui.bar.removeAttribute("value"); ui.num.textContent = got ? mb(got) : ""; }
      }
      function next() {
        if (over) return;
        if (i >= todo.length) { finish(true); return; }
        var r = todo[i];
        ctrl = typeof AbortController === "function" ? new AbortController() : null;
        paint(0, 0);
        if (op) { op.name = r.name; op.done = i; }
        v.fetch(r.path, { signal: ctrl ? ctrl.signal : undefined, onProgress: function (got, total) { if (!over) paint(got, total); } }).then(function () {
          i++;
          if (op) { op.files = i; op.bytes += r.s || 0; OPS.step(op); op.done = i; }
          next();
        }, function (err) {
          if (over) return;
          if (onStep) onStep("");
          if (!canDialog()) { toast(t("fetchFail", { name: r.name })); finish(false); return; }
          show();
          ui.err.textContent = t("fetchFail", { name: r.name }) + ". " + t(reasonOf(err));
          ui.err.hidden = false;
          ui.retry.hidden = false;
          ui.cancel.textContent = t("dl.close");
        });
      }
      // A quick download needs no window.
      timer = setTimeout(function () { if (!over) { show(); paint(0, 0); } }, 400);
      next();
    });
  }

  // How many cloud-only files a deletion of these paths takes away.
  function cloudCount(paths) { return cloudUnder(paths).length; }
  function deleteNote(paths) {
    var n = cloudCount(paths);
    return n ? (n === 1 ? t("cloudOne") : t("cloudNote", { n: n })) : "";
  }

  // Delete the cloud-only part of a path everywhere (VD-OD-RM): a
  // queued deletion, an edit made elsewhere meanwhile wins (VD-4).
  // The disk part is Files' own (its Trash), done first by the caller.
  function removeCloud(path) {
    var v = vault();
    if (!v || !inDrive(path) || path === root || typeof v.removeRemote !== "function") return Promise.resolve(0);
    return v.removeRemote(path).then(function (n) { dropIdx(); return n; });
  }
  function syncSoon(reason) {
    var v = vault();
    if (v && typeof v.sync === "function") v.sync(reason || "drive").catch(function () {});
  }

  // ---------- friendly names (F2 DRIVE-NAMES) ----------
  // Drive/<device> reads "Computer (ckDesktop)" or "Phone (ckMobile)";
  // the folders a device mirrors under their usual English names
  // (Desktop, Documents, ...) read in the user's language. The person
  // can give any of these folders a name of their own (synced slice
  // "files-names", Files owns it; ctx.names() is its state). Only the
  // name shown changes: the folder keeps its real name, because
  // orOS Drive on the device finds it by that name.
  var STD = { "Desktop": "f.desktop", "Documents": "f.documents", "Downloads": "f.downloads",
    "Download": "f.downloads", "Music": "f.music", "Pictures": "f.pictures", "Videos": "f.videos" };
  var kinds = {};                       // device path → "phone" | "pc"
  function depth(p) { return inDrive(p) && p !== root ? p.slice(root.length + 1).split("/").length : 0; }
  function baseOf(p) { return p.slice(p.lastIndexOf("/") + 1); }
  function userName(p) {
    var C = window.OrosFilesCore, st = ctx && ctx.names ? ctx.names() : null;
    return C && st ? C.nameOf(st, p) : "";
  }
  // A device or a folder it mirrors: its shown name is a label.
  function isLabelPath(p) { var d = depth(p); return d === 1 || d === 2; }
  function defaultName(p) {
    var d = depth(p), n = baseOf(p);
    if (d === 1) return t(kinds[p] === "phone" ? "dev.phone" : kinds[p] === "pc" ? "dev.pc" : "dev.any", { name: n });
    if (d === 2) {
      if (/^Camera backup( \d+)?$/.test(n)) return t("f.camera") + n.slice(13);
      if (STD[n]) return t(STD[n]);
    }
    return n;
  }
  function labelOf(p) { return isLabelPath(p) ? (userName(p) || defaultName(p)) : baseOf(p); }
  function isCamera(n) { return /^Camera backup( \d+)?$/.test(n); }
  // Android grants (DCIM, Download) and the Camera backup say phone;
  // the desktop folders say computer; anything else stays a device.
  var PHONE_HINT = /^(Camera backup( \d+)?|DCIM|Download)$/;
  var PC_HINT = /^(Desktop|Documents|Downloads)$/;
  function learnKind(dev, names) {
    if (names.some(function (n) { return PHONE_HINT.test(n); })) kinds[dev] = "phone";
    else if (names.some(function (n) { return PC_HINT.test(n); })) kinds[dev] = "pc";
  }
  // Files' rows of `path`, after listView: shown names (e.disp), and the
  // real name under it when the person chose a name of their own.
  function decorate(path, entries) {
    if (!inDrive(path) || depth(path) > 1) return Promise.resolve(entries);
    var v = vault(), F = ctx && ctx.fs ? ctx.fs() : null;
    var devs = path === root ? entries.filter(function (e) { return e.dir; }) : [];
    if (depth(path) === 1) learnKind(path, entries.map(function (e) { return e.name; }));
    return Promise.all(devs.map(function (e) {
      var p = root + "/" + e.name;
      var names = v ? Object.keys(index(v)[p] || {}) : [];
      var disk = F && typeof F.ls === "function"
        ? Promise.resolve().then(function () { return F.ls(p); }).then(function (l) { return (l || []).map(function (x) { return x.name; }); }, function () { return []; })
        : Promise.resolve([]);
      return disk.then(function (dn) { learnKind(p, names.concat(dn)); });
    })).then(function () {
      entries.forEach(function (e) {
        if (!e.dir) return;
        var p = path + "/" + e.name;
        var own = userName(p), shown = own || defaultName(p);
        if (shown !== e.name) e.disp = shown;
        if (own) e.sub = e.name;
      });
      return entries;
    });
  }

  // The cloud glyph of the Drive entry in Files' folder list (F3).
  function glyph() {
    var g = el("span", "glyph drv-glyph");
    g.innerHTML = ICON.cloud;
    return g;
  }

  // Sync marks for the rows of one listing: { path: state } with state
  // "synced" | "up" | "held" | "conflict" | "". Empty without a usable
  // vault (sync off: no marks at all).
  var CONFLICT = /\(conflict \d{8}-\d{6}(-\d+)?\)(\.[^.\/]*)?$/;
  function marks(entries, pathOf) {
    var raw = ctx && ctx.vault ? (function () { try { return ctx.vault(); } catch (e) { return null; } })() : null;
    var st = null;
    try { st = raw && typeof raw.status === "function" ? raw.status() : null; } catch (e) { st = null; }
    if (!raw || !st || !st.usable || typeof raw.marks !== "function") return {};
    var paths = [];
    entries.forEach(function (e) { if (!e.cloud && !e.missing) paths.push(pathOf(e)); });
    var m;
    try { m = raw.marks(paths) || {}; } catch (e) { m = {}; }
    entries.forEach(function (e) {
      var p = pathOf(e);
      if (!e.dir && CONFLICT.test(e.name) && m[p] !== "up" && m[p] !== "held") m[p] = "conflict";
    });
    return m;
  }
  function mark(state) {
    if (!MARK[state]) return null;
    var b = el("span", "sync-mark sm-" + state);
    b.innerHTML = MARK[state];
    b.title = t("sm." + state);
    b.setAttribute("aria-label", b.title);
    return b;
  }

  // F4: the row menu's Drive choices for one file or folder inside a
  // device folder: Keep on this device (on/off) and Leave only in the
  // cloud. → [{ label, run }] (run resolves when done).
  function menuItems(path) {
    var v = vault();
    if (!v || !inDrive(path) || depth(path) < 2) return [];
    var out = [], kept = typeof v.isKeptOffline === "function" && v.isKeptOffline(path);
    var inAll = typeof v.isKeptOfflineAll === "function" && v.isKeptOfflineAll(path);
    if (typeof v.setKeptOffline === "function" && !inAll) {
      out.push({ label: t(kept ? "unkeep" : "keep"), run: function () {
        if (v.setKeptOffline(path, !kept) && !kept) toast(t("keptToast1"));
        return Promise.resolve();
      } });
    }
    var cloudOnly = typeof v.isRemoteOnly === "function" && v.isRemoteOnly(path);
    if (!kept && !inAll && !cloudOnly && typeof v.evict === "function") {
      out.push({ label: t("cloudOnly"), run: function () {
        return v.evict(path).then(function (n) {
          dropIdx();
          toast(n === 1 ? t("freedOne") : n ? t("freed", { n: n }) : t("freedNone"));
        });
      } });
    }
    return out;
  }

  // The cloud mark of a cloud-only row in Files' list.
  function badge() {
    var b = el("span", "cloud-badge");
    b.innerHTML = ICON.cloud;
    b.title = t("state.cloud");
    b.setAttribute("aria-label", b.title);
    return b;
  }

  // ---------- empty Drive ----------
  // Files shows this in its empty state at the Drive root: how folders
  // get here, or that sync is off.
  function showMsg(title, body, extra) {
    var m = el("div", "drv-intro");
    var ic = el("span", "drv-intro-ic");
    ic.innerHTML = ICON.cloud;
    m.appendChild(ic);
    if (title) m.appendChild(el("strong", "", title));
    if (body) m.appendChild(el("p", "", body));
    if (extra) m.appendChild(extra);
    return m;
  }
  // DRIVE-DL: the empty Drive points to the app on the download page
  // (same origin; a new tab, so this window stays where it is).
  function getDrive() {
    var a = el("a", "pv-btn primary drv-get", t("intro.get"));
    a.href = "/download/" + (LANG === "el" ? "?lang=el" : "");
    a.target = "_blank";
    a.rel = "noopener";
    return a;
  }
  function emptyNote(path) {
    if (path !== root) return null;
    if (!vault()) return showMsg(t("off.title"), t("off.body"));
    return showMsg(t("intro.title"), t("intro.body"), getDrive());
  }

  // ---------- folder buttons ----------
  function tool(id, html, fn) {
    var b = el("button", "tool drv-tool");
    b.type = "button";
    b.id = id;
    b.innerHTML = html;
    b.hidden = true;
    b.addEventListener("click", fn);
    return b;
  }
  function label(b, s) {
    b.title = s;
    b.setAttribute("aria-label", s);
    var l = b.querySelector(".drv-l");
    if (!l) { l = el("span", "drv-l"); l.setAttribute("aria-hidden", "true"); b.appendChild(l); }
    l.textContent = s;   // shown in the narrow-screen menu only (CSS)
  }
  var cwd = null;

  // The bar Files puts in its toolbar; paint(path) after each listing.
  function bar() {
    var wrap = el("span", "drv-tools");
    wrap.id = "drv-tools";
    // Narrow screens: one cloud button opens the tools as a menu (CSS).
    var more = tool("drv-more", ICON.cloud, function (e) {
      e.stopPropagation();
      var open = !wrap.classList.contains("open");
      wrap.classList.toggle("open", open);
      more.setAttribute("aria-expanded", open ? "true" : "false");
    });
    more.setAttribute("aria-expanded", "false");
    label(more, t("tools"));
    wrap.appendChild(more);
    var pop = el("span", "drv-pop");
    pop.appendChild(tool("drv-keep", ICON.pin, toggleKeep));
    pop.appendChild(tool("drv-all", ICON.all, toggleAll));
    pop.appendChild(tool("drv-free", ICON.free, freeSpace));
    pop.appendChild(tool("drv-queue", ICON.queue, showQueue));
    // Inside a click: Chrome follows the app's intent link only then.
    pop.appendChild(tool("drv-phone", ICON.phone, function () { var p = phone(); if (p) p.askPermission("drive"); }));
    pop.addEventListener("click", function () { wrap.classList.remove("open"); more.setAttribute("aria-expanded", "false"); });
    wrap.appendChild(pop);
    document.addEventListener("click", function (e) {
      if (wrap.classList.contains("open") && !wrap.contains(e.target)) { wrap.classList.remove("open"); more.setAttribute("aria-expanded", "false"); }
    });
    return wrap;
  }

  function paint(path) {
    cwd = path;
    var v = vault();
    var keep = $("drv-keep"), allB = $("drv-all"), free = $("drv-free"), ph = $("drv-phone");
    if (!keep) return;
    var inFolder = !!v && inDrive(path) && path !== root;
    var kept = inFolder && v.isKeptOffline(path);
    keep.hidden = !inFolder;
    keep.classList.toggle("on", !!kept);
    label(keep, kept ? t("unkeep") : t("keep"));
    keep.setAttribute("aria-pressed", kept ? "true" : "false");
    var canAll = inFolder && typeof v.isKeptOfflineAll === "function";
    var allOn = canAll && v.isKeptOfflineAll(path);
    allB.hidden = !canAll;
    allB.classList.toggle("on", !!allOn);
    label(allB, allOn ? t("unall") : t("all"));
    allB.setAttribute("aria-pressed", allOn ? "true" : "false");
    if (allOn) { keep.disabled = true; label(keep, t("allKept")); }
    else keep.disabled = false;
    free.hidden = !inFolder || !!kept;
    label(free, t("free"));
    var p = phone();
    ph.hidden = !(p && !!v && inDrive(path));
    if (!ph.hidden) label(ph, t(p.state().drive ? "phone" : "phoneGet"));
    paintQueue(path);
    var more = $("drv-more");
    if (more) more.hidden = keep.hidden && allB.hidden && free.hidden && ph.hidden && $("drv-queue").hidden;
  }

  // ---------- DQ-1: what the computers still have to send up ----------
  // vault.js driveQueue(): [{ device, at, files, bytes, next: [{ path, size }] }],
  // from the manifest orOS Drive writes with its own commits.
  function deviceOf(p) {
    if (!inDrive(p) || p === root) return "";
    return p.slice(root.length + 1).split("/")[0];
  }
  function queueHere(list, path) {
    var dev = deviceOf(path);
    return (list || []).filter(function (q) { return q.files > 0 && (!dev || q.device === dev); });
  }
  function sizeText(n) {
    var u = ["B", "KB", "MB", "GB", "TB"], i = 0;
    n = +n || 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    var v = i ? n.toFixed(n < 10 ? 1 : 0) : String(n);
    return (LANG === "en" ? v : v.replace(".", ",")) + " " + u[i];
  }
  function whenText(ms) {
    try {
      var d = new Date(ms), now = new Date();
      var same = d.toDateString() === now.toDateString();
      return same ? d.toLocaleTimeString(LANG, { hour: "2-digit", minute: "2-digit" })
                  : d.toLocaleString(LANG, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    } catch (e) { return ""; }
  }
  var queueSeq = 0;
  function paintQueue(path) {
    var b = $("drv-queue"), v = vault();
    if (!b) return;
    if (!v || typeof v.driveQueue !== "function" || !inDrive(path)) { b.hidden = true; return; }
    var seq = ++queueSeq;
    v.driveQueue().then(function (list) {
      if (seq !== queueSeq || cwd !== path) return;
      var here = queueHere(list, path), n = 0;
      here.forEach(function (q) { n += q.files; });
      b.hidden = !n;
      label(b, t("q.btn", { n: n }));
      var more = $("drv-more");
      if (more && n) more.hidden = false;
    }, function () { b.hidden = true; });
  }
  var asked = {};
  function ask(p, done) {
    var v = vault();
    if (!v || typeof v.wantFirst !== "function") { toast(t("q.off")); return; }
    v.wantFirst([p]).then(function () {
      asked[p] = Date.now();
      toast(t("q.done", { name: p.split("/").pop() }));
      if (done) done(true);
    }, function (e) {
      var m = e && e.message;
      toast(m === "want-path" ? t("q.bad") : m === "vault-off" || m === "vault-empty" ? t("q.off") : t("q.err"));
      if (done) done(false);
    });
  }
  function showQueue() {
    var v = vault();
    if (!v || typeof v.driveQueue !== "function" || !document.body) return;
    var at = cwd;
    v.driveQueue().then(function (list) {
      var here = queueHere(list, at);
      var old = $("drv-q");
      if (old) { try { old.close(); } catch (e) {} old.remove(); }
      var dlg = el("dialog", "f-dialog drv-q");
      dlg.id = "drv-q";
      dlg.setAttribute("aria-labelledby", "drv-q-h");
      var h = el("h3", "", t("q.title"));
      h.id = "drv-q-h";
      dlg.appendChild(h);
      if (!here.length) dlg.appendChild(el("p", "", t("q.empty")));
      here.forEach(function (q) {
        var sec = el("section", "drv-q-dev");
        sec.appendChild(el("p", "drv-q-sum", t(q.files === 1 ? "q.devOne" : "q.dev", { dev: q.device, n: q.files, size: sizeText(q.bytes), when: whenText(q.at) })));
        if (q.next.length) {
          sec.appendChild(el("p", "drv-q-lbl", t("q.next")));
          var ul = el("ul", "drv-q-list");
          q.next.forEach(function (x) {
            var li = el("li");
            var nm = el("span", "drv-q-name", x.path.slice(root.length + 1));
            nm.title = x.path;
            li.appendChild(nm);
            li.appendChild(el("span", "drv-q-size", sizeText(x.size)));
            var go = el("button", "", asked[x.path] && Date.now() - asked[x.path] < 3600000 ? t("q.asked") : t("q.first"));
            go.type = "button";
            go.addEventListener("click", function () {
              go.disabled = true;
              ask(x.path, function (ok) { go.disabled = false; if (ok) go.textContent = t("q.asked"); });
            });
            li.appendChild(go);
            ul.appendChild(li);
          });
          sec.appendChild(ul);
        }
        dlg.appendChild(sec);
      });
      // The manual way for any file of a computer, also past the first 20.
      var dev = deviceOf(at) || (here[0] && here[0].device) || "PC";
      var ex = dev + "/Documents/book.pdf";
      var lab = el("label", "drv-q-other");
      lab.appendChild(el("span", "", t("q.other")));
      var inp = el("input");
      inp.type = "text";
      inp.placeholder = ex;
      inp.setAttribute("aria-describedby", "drv-q-hint");
      inp.autocomplete = "off";
      inp.spellcheck = false;
      if (inDrive(at) && at !== root) inp.value = at.slice(root.length + 1) + "/";
      lab.appendChild(inp);
      dlg.appendChild(lab);
      var hint = el("p", "drv-q-hint", t("q.otherHint", { ex: ex }));
      hint.id = "drv-q-hint";
      dlg.appendChild(hint);
      dlg.appendChild(el("p", "drv-q-note", t("q.note")));
      var row = el("div", "dlg-row");
      var send = el("button", "primary", t("q.first"));
      send.type = "button";
      send.addEventListener("click", function () {
        var rel = String(inp.value || "").trim().replace(/^\/+|\/+$/g, "");
        if (!rel || rel.indexOf("/") < 0) { toast(t("q.bad")); return; }
        send.disabled = true;
        ask(root + "/" + rel, function () { send.disabled = false; });
      });
      var close = el("button", "", t("q.close"));
      close.type = "button";
      close.addEventListener("click", function () { try { dlg.close(); } catch (e) {} dlg.remove(); });
      row.appendChild(send);
      row.appendChild(close);
      dlg.appendChild(row);
      dlg.addEventListener("close", function () { dlg.remove(); });
      document.body.appendChild(dlg);
      try { dlg.showModal(); } catch (e) { dlg.setAttribute("open", ""); }
    });
  }

  function toggleKeep() {
    var v = vault();
    if (!v || !inDrive(cwd) || cwd === root) return;
    var on = !v.isKeptOffline(cwd);
    if (v.setKeptOffline(cwd, on) && on) toast(t("keptToast"));
    paint(cwd);
  }

  function toggleAll() {
    var v = vault();
    if (!v || !inDrive(cwd) || cwd === root || typeof v.setKeptOfflineAll !== "function") return;
    var on = !v.isKeptOfflineAll(cwd);
    if (v.setKeptOfflineAll(cwd, on) && on) toast(t("allToast"));
    paint(cwd);
  }

  function freeSpace() {
    var v = vault();
    if (!v || !inDrive(cwd) || cwd === root || busy) return;
    busy = true;
    v.evict(cwd).then(function (n) {
      dropIdx();
      busy = false;
      toast(n === 1 ? t("freedOne") : n ? t("freed", { n: n }) : t("freedNone"));
      if (ctx && ctx.onDiskChanged) ctx.onDiskChanged();
    }, function () { busy = false; if (ctx && ctx.onDiskChanged) ctx.onDiskChanged(); });
  }

  function init(c) {
    ctx = c || {};
    var v = vault();
    if (v && typeof v.driveRoot === "string") root = v.driveRoot;
    // The place of before F1 kept its last folder here; nothing reads it now.
    try { localStorage.removeItem("oros-files-drive-view"); } catch (e) {}
    if (v && typeof v.onStatus === "function") {
      var unsub = v.onStatus(function (kind, detail) {
        dropIdx();
        // A sync brought new cloud files: Files lists them again.
        if (kind === "stats" && detail && cwd && inDrive(cwd) && ctx.onCloudChanged) ctx.onCloudChanged();
      });
      // The shell outlives this frame: leave no listener behind.
      window.addEventListener("pagehide", function () { if (typeof unsub === "function") unsub(); });
    }
    try {
      var p = window.parent && window.parent !== window ? window.parent.orosPhone : null;
      if (p && typeof p.onChange === "function") {
        var off = p.onChange(function () { if (cwd) paint(cwd); });
        window.addEventListener("pagehide", function () { off(); });
      }
    } catch (e) {}
  }

  window.OrosFilesDrive = {
    init: init,
    root: function () { return root; },
    inDrive: inDrive,
    rows: rows,
    badge: badge,
    marks: marks,
    menuItems: menuItems,
    mark: mark,
    glyph: glyph,
    ensureLocal: ensureLocal,
    deleteNote: deleteNote,
    emptyNote: emptyNote,
    decorate: decorate,
    labelOf: labelOf,
    isLabelPath: isLabelPath,
    defaultName: defaultName,
    cloudCount: cloudCount,
    removeCloud: removeCloud,
    syncSoon: syncSoon,
    bar: bar,
    paint: paint,
    queue: showQueue,
    ask: ask,
    t: t
  };
})();
