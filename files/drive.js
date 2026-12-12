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
      "dev.pc":     "Computer ({name})",
      "dev.phone":  "Phone ({name})",
      "dev.any":    "Device ({name})",
      "place":      "Drive",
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
      "dev.pc":     "Υπολογιστής ({name})",
      "dev.phone":  "Κινητό ({name})",
      "dev.any":    "Συσκευή ({name})",
      "place":      "Drive",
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

  var ICON = {
    cloud:  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.5 19H7a5 5 0 1 1 1.1-9.9A6 6 0 0 1 19.6 11 4 4 0 0 1 17.5 19z"/></svg>',
    all:    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="14" height="10" rx="1.5"/><path d="M6 18h6"/><rect x="17" y="8" width="5" height="12" rx="1"/></svg>',
    pin:    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>',
    phone:  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/></svg>',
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
  // folder's files), without duplicates.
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
        out.push(r.path);
      });
    });
    return out;
  }

  // Before a command that reads or moves files: every cloud-only file
  // it touches is downloaded first (VD-H checked), one at a time, with
  // the count in Files' status line. Resolves true when all of them
  // are on this device, false when the command must not run (too many,
  // or one could not be downloaded; a note says which).
  function ensureLocal(paths, onStep) {
    var v = vault();
    if (!v) return Promise.resolve(true);
    return ready(v).then(function () {
      var todo = cloudUnder(paths);
      if (!todo.length) return true;
      if (todo.length > LOCAL_MAX) { toast(t("tooMany", { n: todo.length })); return false; }
      var i = 0;
      function next() {
        if (i >= todo.length) { if (onStep) onStep(""); return true; }
        var p = todo[i];
        var name = p.slice(p.lastIndexOf("/") + 1);
        if (onStep) onStep(todo.length === 1 ? t("fetching", { name: name }) : t("fetchingN", { i: i + 1, n: todo.length }));
        return v.fetch(p).then(function () { dropIdx(); i++; return next(); }, function () {
          if (onStep) onStep("");
          toast(t("fetchFail", { name: name }));
          return false;
        });
      }
      return next();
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
    var more = $("drv-more");
    if (more) more.hidden = keep.hidden && allB.hidden && free.hidden && ph.hidden;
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
    t: t
  };
})();
