// ============================================================
// orOS Files — computer.js ("This computer", orOS USB only)
// ------------------------------------------------------------
// A "This computer" place in the Files tree, next to the orOS disk:
// the computer's own folders (Documents, Downloads, Pictures…) and its
// disks (USB sticks, other disks; Windows disks read-only). It shows
// only where the orOS launcher serves its computer files API (orOS USB,
// live stick or installed); see computer-core.js for the contract.
//
// What a person can do here: browse, open any file in Files' Preview
// (OPEN-ALL V4), make folders, rename, move to the computer's Trash (and put
// back, or empty it), open and close (eject) disks, copy files and
// folders to the orOS disk, and (from the orOS disk, "Send to This
// computer…") copy them here. Nothing here is synced: only what is
// copied to the orOS disk joins sync.
//
// Device-local: oros-files-computer-view { on, path } the last place.
// Files is the only caller: OrosFilesComputer.init(ctx) at boot,
// treeNode() from renderTree(), leave() from navigate(),
// exportFrom(paths) from the selection bar and context menu,
// openAt(path) from the shell's "oros-files-open" event.
// ============================================================
(function () {
  "use strict";

  var C = window.OrosComputerCore;
  var VIEW_LS = "oros-files-computer-view";
  var PREFIX = C.PREFIX;
  var BIG_COPY = 500 * 1048576;          // asks before copying more to the orOS disk
  var TEXT_PREVIEW = 256 * 1024;

  var LANG = (function () {
    if (window.orosI18n) return window.orosI18n.lang();
    try { return localStorage.getItem("oros-lang") === "el" ? "el" : "en"; } catch (e) { return "en"; }
  })();
  var LOC = window.orosI18n ? window.orosI18n.locale(LANG) : (LANG === "el" ? "el-GR" : "en-GB");

  var STRINGS = {
    en: {
      "c.tree":        "Local disk",
      "c.local":       "This computer's own files. They are not synced; folders marked “Also in Drive” are in Drive too.",
      "c.home":        "Home folder",
      "c.folders":     "Folders",
      "c.disks":       "Disks",
      "c.noDisks":     "No other disks. A USB stick appears here when you plug it in.",
      "c.usb":         "USB",
      "c.internal":    "Inside this computer",
      "c.readonly":    "read-only",
      "c.free":        "{n} free",
      "c.open":        "Open",
      "c.eject":       "Eject",
      "c.ejected":     "{name} can be removed now",
      "c.opening":     "Opening {name}…",
      "c.up":          "Go to parent folder",
      "c.refresh":     "Refresh",
      "c.dupes":       "Find duplicates here",
      "c.space":       "What takes space here",
      "c.newFolder":   "New folder",
      "c.newFolderName": "New folder",
      "c.trash":       "Trash of this computer",
      "c.loading":     "Loading…",
      "c.empty":       "This folder is empty",
      "c.items":       "{n} items",
      "c.oneItem":     "1 item",
      "c.actions":     "Actions for {name}",
      "c.rename":      "Rename",
      "c.renameTitle": "New name",
      "c.delete":      "Move to the Trash",
      "c.deleted":     "Moved to the Trash of this computer",
      "c.deleteMsg":   "Move “{name}” to the Trash of this computer?",
      "c.recycle":     "Open the Recycle Bin",
      "c.recycleOpen": "The Recycle Bin opens in Windows",
      "c.deleteW":     "Move to the Recycle Bin",
      "c.deletedW":    "Moved to the Recycle Bin",
      "c.deleteMsgW":  "Move “{name}” to the Recycle Bin?",
      "c.toDisk":      "Copy to the orOS disk…",
      "c.toDiskTitle": "Copy to the orOS disk",
      "c.toDiskOk":    "Copy here",
      "c.copying":     "Copying {i} of {n}…",
      "c.copiedToDisk": "Copied to the orOS disk: {n}",
      "c.copiedHere":  "Copied to this computer: {n}",
      "c.bigCopy":     "{size} will be copied to the orOS disk and, with sync on, uploaded to your cloud. Continue?",
      "c.continue":    "Continue",
      "c.cancel":      "Cancel",
      "c.ok":          "OK",
      "c.send":        "Send to Local disk…",
      "c.sendTitle":   "Copy to Local disk",
      "c.sendOk":      "Copy here",
      "c.pick":        "Choose a folder",
      "c.failedSome":  "{n} could not be copied",
      "c.preview":     "Preview",
      "c.zip":         "Compress to ZIP",
      "c.extract":     "Extract here",
      "c.noPreview":   "No preview for this kind of file. Copy it to the orOS disk to open it in an app.",
      "c.drive":       "Also in Drive",
      "c.drivePaused": "Also in Drive (paused)",
      "c.openOros":    "Open in orOS",
      "c.inDrive":     "Open in Drive",
      "c.driveFetch":  "Downloading {name}…",
      "c.driveFail":   "Could not download {name}",
      "c.driveNotYet": "orOS Drive has not brought this file into orOS yet (it is new, still uploading, or bigger than its size limit). It opens straight in orOS once it is there.",
      "c.driveOff":    "orOS Drive is paused for this folder, so the copy in orOS may be older. Resume it in orOS Drive to open the file straight in orOS.",
      "c.close":       "Close",
      "c.trashEmpty":  "The Trash is empty",
      "c.restore":     "Put back",
      "c.restored":    "Put back in {dst}",
      "c.purge":       "Delete for good",
      "c.purgeMsg":    "Delete “{name}” for good? It cannot be brought back.",
      "c.emptyTrash":  "Empty the Trash",
      "c.emptyMsg":    "Delete everything in the Trash of this computer for good? {n} items.",
      "c.from":        "From {dst}",
      "c.e.exists":    "Something with this name is already there",
      "c.e.readonly":  "This disk is read-only",
      "c.e.full":      "The disk is full",
      "c.e.denied":    "No permission for this place",
      "c.e.notfound":  "It is no longer there",
      "c.e.changed":   "It was changed elsewhere in the meantime",
      "c.e.busy":      "The disk is in use. Wait for the copy to finish, then try again.",
      "c.e.inside":    "A folder cannot go into itself",
      "c.e.verify":    "The copy did not match the original; the original was kept",
      "c.e.notempty":  "The folder is not empty",
      "c.bt":          "Send to a phone (Bluetooth)",
      "c.btPick":      "Send to which device?",
      "c.btNone":      "No paired phone. Pair it first in the System panel › Bluetooth.",
      "c.btSending":   "Sending “{name}” to {d}. Accept it on the phone.",
      "c.btDone":      "“{name}” reached {d}",
      "c.btFail":      "“{name}” did not reach {d}: {m}",
      "c.btError":     "Could not send “{name}”: {m}",
      "c.btBig":       "“{name}” is over 1 GB, too big for Bluetooth. Copy it with Drive or a USB cable instead.",
      "c.e.offline":   "orOS cannot reach the computer's files right now",
      "c.e.off":       "The Local disk is switched off in Settings › System",
      "c.e.norecycle": "This drive has no Recycle Bin. Delete it in Windows' File Explorer if you are sure.",
      "c.e.io":        "That did not work: {m}",
      "c.e.name":      "Use a name without “/” that does not start with a dot",
      "c.phone":       "Phone or tablet",
      "c.dTitle":      "Keep this computer's folders in orOS",
      "c.dSub":        "orOS Drive mirrors Documents, Pictures, Music, Videos, Downloads and Desktop into orOS, with the sign-in this orOS already has.",
      "c.dSet":        "Set up",
      "c.dWorking":    "Setting up orOS Drive…",
      "c.dDone":       "orOS Drive mirrors {n} folders into orOS now",
      "c.dDoneNone":   "orOS Drive is signed in and unlocked",
      "c.dNoFit":      "orOS Drive is signed in, but these folders are bigger than the free space in your cloud. Choose them in orOS Drive's settings.",
      "c.dSyncFirst":  "Turn on sync in Settings › Sync first: orOS Drive uses the same sign-in.",
      "c.dLocked":     "Unlock orOS with your sync passphrase first.",
      "c.dOther":      "orOS Drive on this computer is signed in to another account. Sign it out in its settings first.",
      "c.dOwner":      "Only the stick's first user can set up orOS Drive.",
      "c.dOld":        "Update orOS Drive on this computer first.",
      "c.f.Documents": "Documents",
      "c.f.Downloads": "Downloads",
      "c.f.Pictures":  "Pictures",
      "c.f.Music":     "Music",
      "c.f.Videos":    "Videos",
      "c.f.Desktop":   "Desktop"
    },
    el: {
      "c.tree":        "Τοπικός δίσκος",
      "c.local":       "Τα αρχεία του ίδιου του υπολογιστή. Δεν συγχρονίζονται· οι φάκελοι με «Και στο Drive» υπάρχουν και στο Drive.",
      "c.home":        "Προσωπικός φάκελος",
      "c.folders":     "Φάκελοι",
      "c.disks":       "Δίσκοι",
      "c.noDisks":     "Δεν υπάρχουν άλλοι δίσκοι. Ένα USB stick εμφανίζεται εδώ μόλις το συνδέσεις.",
      "c.usb":         "USB",
      "c.internal":    "Μέσα στον υπολογιστή",
      "c.readonly":    "μόνο ανάγνωση",
      "c.free":        "{n} ελεύθερα",
      "c.open":        "Άνοιγμα",
      "c.eject":       "Αφαίρεση",
      "c.ejected":     "Μπορείς τώρα να βγάλεις το {name}",
      "c.opening":     "Άνοιγμα του {name}…",
      "c.up":          "Στον γονικό φάκελο",
      "c.refresh":     "Ανανέωση",
      "c.dupes":       "Εύρεση διπλότυπων εδώ",
      "c.space":       "Τι πιάνει χώρο εδώ",
      "c.newFolder":   "Νέος φάκελος",
      "c.newFolderName": "Νέος φάκελος",
      "c.trash":       "Κάδος αυτού του υπολογιστή",
      "c.loading":     "Φόρτωση…",
      "c.empty":       "Ο φάκελος είναι άδειος",
      "c.items":       "{n} στοιχεία",
      "c.oneItem":     "1 στοιχείο",
      "c.actions":     "Ενέργειες για το {name}",
      "c.rename":      "Μετονομασία",
      "c.renameTitle": "Νέο όνομα",
      "c.delete":      "Μεταφορά στον Κάδο",
      "c.deleted":     "Μεταφέρθηκε στον Κάδο του υπολογιστή",
      "c.deleteMsg":   "Να μεταφερθεί το «{name}» στον Κάδο του υπολογιστή;",
      "c.recycle":     "Άνοιγμα του Κάδου Ανακύκλωσης",
      "c.recycleOpen": "Ο Κάδος Ανακύκλωσης ανοίγει στα Windows",
      "c.deleteW":     "Μεταφορά στον Κάδο Ανακύκλωσης",
      "c.deletedW":    "Μεταφέρθηκε στον Κάδο Ανακύκλωσης",
      "c.deleteMsgW":  "Να μεταφερθεί το «{name}» στον Κάδο Ανακύκλωσης;",
      "c.toDisk":      "Αντιγραφή στον δίσκο του orOS…",
      "c.toDiskTitle": "Αντιγραφή στον δίσκο του orOS",
      "c.toDiskOk":    "Αντιγραφή εδώ",
      "c.copying":     "Αντιγραφή {i} από {n}…",
      "c.copiedToDisk": "Αντιγράφηκαν στον δίσκο του orOS: {n}",
      "c.copiedHere":  "Αντιγράφηκαν σε αυτόν τον υπολογιστή: {n}",
      "c.bigCopy":     "Θα αντιγραφούν {size} στον δίσκο του orOS και, με ενεργό συγχρονισμό, θα ανέβουν στο cloud σου. Να συνεχίσω;",
      "c.continue":    "Συνέχεια",
      "c.cancel":      "Άκυρο",
      "c.ok":          "OK",
      "c.send":        "Αποστολή στον Τοπικό δίσκο…",
      "c.sendTitle":   "Αντιγραφή στον Τοπικό δίσκο",
      "c.sendOk":      "Αντιγραφή εδώ",
      "c.pick":        "Διάλεξε φάκελο",
      "c.failedSome":  "{n} δεν αντιγράφηκαν",
      "c.preview":     "Προεπισκόπηση",
      "c.zip":         "Συμπίεση σε ZIP",
      "c.extract":     "Αποσυμπίεση εδώ",
      "c.noPreview":   "Δεν υπάρχει προεπισκόπηση για αυτό το είδος αρχείου. Αντίγραψέ το στον δίσκο του orOS για να το ανοίξεις σε εφαρμογή.",
      "c.drive":       "Και στο Drive",
      "c.drivePaused": "Και στο Drive (σε παύση)",
      "c.openOros":    "Άνοιγμα στο orOS",
      "c.inDrive":     "Άνοιγμα στο Drive",
      "c.driveFetch":  "Λήψη του {name}…",
      "c.driveFail":   "Δεν έγινε λήψη του {name}",
      "c.driveNotYet": "Το orOS Drive δεν έχει φέρει ακόμη αυτό το αρχείο στο orOS (είναι καινούριο, ανεβαίνει ακόμη ή ξεπερνά το όριο μεγέθους του). Μόλις φτάσει, ανοίγει κατευθείαν στο orOS.",
      "c.driveOff":    "Το orOS Drive είναι σε παύση για αυτόν τον φάκελο, οπότε το αντίγραφο στο orOS μπορεί να είναι παλιότερο. Συνέχισέ το στο orOS Drive για να ανοίγει το αρχείο κατευθείαν στο orOS.",
      "c.close":       "Κλείσιμο",
      "c.trashEmpty":  "Ο Κάδος είναι άδειος",
      "c.restore":     "Επαναφορά",
      "c.restored":    "Επανήλθε στο {dst}",
      "c.purge":       "Οριστική διαγραφή",
      "c.purgeMsg":    "Οριστική διαγραφή του «{name}»; Δεν θα μπορεί να επανέλθει.",
      "c.emptyTrash":  "Άδειασμα Κάδου",
      "c.emptyMsg":    "Οριστική διαγραφή όλων όσων είναι στον Κάδο του υπολογιστή; {n} στοιχεία.",
      "c.from":        "Από {dst}",
      "c.e.exists":    "Υπάρχει ήδη κάτι με αυτό το όνομα",
      "c.e.readonly":  "Αυτός ο δίσκος είναι μόνο για ανάγνωση",
      "c.e.full":      "Ο δίσκος είναι γεμάτος",
      "c.e.denied":    "Δεν υπάρχει άδεια για αυτό το σημείο",
      "c.e.notfound":  "Δεν υπάρχει πια εκεί",
      "c.e.changed":   "Άλλαξε από αλλού στο μεταξύ",
      "c.e.busy":      "Ο δίσκος χρησιμοποιείται. Περίμενε να τελειώσει η αντιγραφή και ξαναδοκίμασε.",
      "c.e.inside":    "Ένας φάκελος δεν μπορεί να μπει μέσα στον εαυτό του",
      "c.e.verify":    "Το αντίγραφο δεν ταίριαξε με το πρωτότυπο· το πρωτότυπο κρατήθηκε",
      "c.e.notempty":  "Ο φάκελος δεν είναι άδειος",
      "c.bt":          "Αποστολή σε κινητό (Bluetooth)",
      "c.btPick":      "Σε ποια συσκευή να σταλεί;",
      "c.btNone":      "Δεν υπάρχει συζευγμένο κινητό. Κάνε πρώτα σύζευξη από τον πίνακα Συστήματος › Bluetooth.",
      "c.btSending":   "Στέλνεται το «{name}» στο {d}. Αποδέξου το στο κινητό.",
      "c.btDone":      "Το «{name}» έφτασε στο {d}",
      "c.btFail":      "Το «{name}» δεν έφτασε στο {d}: {m}",
      "c.btError":     "Δεν στάλθηκε το «{name}»: {m}",
      "c.btBig":       "Το «{name}» ξεπερνά το 1 GB, είναι πολύ μεγάλο για Bluetooth. Πέρασέ το με το Drive ή με καλώδιο USB.",
      "c.e.offline":   "Το orOS δεν φτάνει αυτή τη στιγμή στα αρχεία του υπολογιστή",
      "c.e.off":       "Ο Τοπικός δίσκος είναι κλειστός στις Ρυθμίσεις › Σύστημα",
      "c.e.norecycle": "Αυτός ο δίσκος δεν έχει Κάδο Ανακύκλωσης. Αν είσαι σίγουρος, διάγραψέ το από την Εξερεύνηση αρχείων των Windows.",
      "c.e.io":        "Δεν έγινε: {m}",
      "c.e.name":      "Γράψε όνομα χωρίς «/» που δεν αρχίζει με τελεία",
      "c.phone":       "Κινητό ή tablet",
      "c.dTitle":      "Κράτα τους φακέλους αυτού του υπολογιστή στο orOS",
      "c.dSub":        "Το orOS Drive καθρεφτίζει τα Έγγραφα, τις Εικόνες, τη Μουσική, τα Βίντεο, τις Λήψεις και την Επιφάνεια εργασίας στο orOS, με τη σύνδεση που έχει ήδη αυτό το orOS.",
      "c.dSet":        "Ρύθμιση",
      "c.dWorking":    "Ρύθμιση του orOS Drive…",
      "c.dDone":       "Το orOS Drive καθρεφτίζει τώρα {n} φακέλους στο orOS",
      "c.dDoneNone":   "Το orOS Drive συνδέθηκε και ξεκλείδωσε",
      "c.dNoFit":      "Το orOS Drive συνδέθηκε, αλλά οι φάκελοι είναι μεγαλύτεροι από τον ελεύθερο χώρο στο cloud σου. Διάλεξέ τους στις ρυθμίσεις του orOS Drive.",
      "c.dSyncFirst":  "Άνοιξε πρώτα τον συγχρονισμό στις Ρυθμίσεις › Συγχρονισμός: το orOS Drive χρησιμοποιεί την ίδια σύνδεση.",
      "c.dLocked":     "Ξεκλείδωσε πρώτα το orOS με το συνθηματικό συγχρονισμού.",
      "c.dOther":      "Το orOS Drive αυτού του υπολογιστή είναι συνδεδεμένο σε άλλο λογαριασμό. Αποσύνδεσέ το πρώτα από τις ρυθμίσεις του.",
      "c.dOwner":      "Μόνο ο πρώτος χρήστης του stick ρυθμίζει το orOS Drive.",
      "c.dOld":        "Ενημέρωσε πρώτα το orOS Drive σε αυτόν τον υπολογιστή.",
      "c.f.Documents": "Έγγραφα",
      "c.f.Downloads": "Λήψεις",
      "c.f.Pictures":  "Εικόνες",
      "c.f.Music":     "Μουσική",
      "c.f.Videos":    "Βίντεο",
      "c.f.Desktop":   "Επιφάνεια εργασίας"
    }
  };

  if (window.orosI18n) window.orosI18n.table(STRINGS, "files", LANG);

  function t(k, vars) {
    var s = (STRINGS[LANG] && STRINGS[LANG][k]) || STRINGS.en[k] || k;
    if (vars) Object.keys(vars).forEach(function (v) { s = s.split("{" + v + "}").join(String(vars[v])); });
    return s;
  }

  // The computer's own folders keep their English names on disk; Files
  // shows them translated.
  function folderLabel(name) {
    var k = C.folderKey(name);
    return k ? t(k) : name;
  }

  var SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  var ICON = {
    pc:     SVG + '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
    folder: SVG + '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
    file:   SVG + '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
    home:   SVG + '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/></svg>',
    drive:  SVG + '<rect x="2" y="7" width="20" height="10" rx="2"/><path d="M6 12h.01M10 12h8"/></svg>',
    usb:    SVG + '<path d="M9 2h6v6H9zM7 8h10v9a5 5 0 0 1-10 0z"/></svg>',
    up:     SVG.replace('stroke-width="2"', 'stroke-width="2.2"') + '<path d="M12 19V5M5 12l7-7 7 7"/></svg>',
    refresh: SVG + '<polyline points="23 4 23 10 17 10"/><path d="M20.5 15a9 9 0 1 1-2.1-9.4L23 10"/></svg>',
    add:    SVG + '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><path d="M12 11v6M9 14h6"/></svg>',
    trash:  SVG + '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>',
    more:   SVG + '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>',
    eject:  SVG + '<path d="M5 16h14L12 6z"/><path d="M5 20h14"/></svg>'
  };

  // ---------- state ----------
  var ctx = null;
  var api = null;
  var available = false;
  var probed = false;
  var pendingAt = null;     // a shell "open here" that came before the probe answered
  var active = false;
  var cwd = PREFIX;
  var trashMode = false;
  var win = false;          // Windows: drive letters, the Recycle Bin (roots.os)
  var renderToken = 0;
  var busy = false;
  var mirrors = [];         // DRIVE-OPEN: folders orOS Drive mirrors here (C.driveMirrors)

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function btn(cls, html, title, fn) {
    var b = el("button", cls);
    b.type = "button";
    b.innerHTML = html;
    b.title = title;
    b.setAttribute("aria-label", title);
    b.addEventListener("click", fn);
    return b;
  }
  function textBtn(cls, label, fn) {
    var b = el("button", cls, label);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  }
  function toast(s) { if (ctx && ctx.toast) ctx.toast(s); }
  function fail(e) {
    var code = e && e.code;
    toast(t(C.errKey(code), { m: (e && e.message) || "" }));
  }
  function disk() { return ctx && ctx.fs ? ctx.fs() : null; }
  // Files' sizes stop at MB; disks are counted in GB.
  function fmtKB(n) {
    n = n || 0;
    if (n >= 1073741824) return (n / 1073741824).toFixed(1) + " GB";
    return ctx && ctx.fmtKB ? ctx.fmtKB(n) : String(n);
  }
  function fmtDate(ms) {
    if (!ms) return "-";
    try { return new Date(ms).toLocaleDateString(LOC, { day: "2-digit", month: "2-digit", year: "2-digit" }); }
    catch (e) { return "-"; }
  }
  function saveView() { try { localStorage.setItem(VIEW_LS, JSON.stringify({ on: active, path: cwd })); } catch (e) {} }
  function readView() { try { return JSON.parse(localStorage.getItem(VIEW_LS) || "null"); } catch (e) { return null; } }
  function nameOf(p) {
    var a = C.toApi(p) || "";
    var segs = a.split("/");
    if (a === "/home") return t("c.home");
    if (segs.length === 3 && segs[1] === "home") return folderLabel(segs[2]);
    return C.baseName(p);
  }

  // ---------- small dialogs (centered, R32; no native dialogs, R14) ----------
  function dialog(title, body, buttons, cls) {
    return new Promise(function (resolve) {
      var d = el("dialog", "cmp-dlg" + (cls ? " " + cls : ""));
      d.appendChild(el("h3", "", title));
      if (body) d.appendChild(typeof body === "string" ? el("p", "", body) : body);
      var row = el("menu", "dlg-row");
      buttons.forEach(function (b) {
        row.appendChild(textBtn(b.cls || "", b.label, function () { d.close(); resolve(b.value); }));
      });
      d.appendChild(row);
      d.addEventListener("cancel", function () { resolve(null); });
      d.addEventListener("close", function () { d.remove(); });
      document.body.appendChild(d);
      d.showModal();
    });
  }
  function confirmBox(title, text, okLabel, danger) {
    return dialog(title, text, [
      { label: t("c.cancel"), value: false },
      { label: okLabel, value: true, cls: danger ? "danger" : "primary" }
    ]).then(function (v) { return v === true; });
  }
  function askName(title, value) {
    return new Promise(function (resolve) {
      var d = el("dialog", "cmp-dlg");
      var f = el("form");
      f.appendChild(el("h3", "", title));
      var inp = el("input");
      inp.type = "text";
      inp.value = value || "";
      inp.setAttribute("aria-label", title);
      inp.spellcheck = false;
      f.appendChild(inp);
      var hint = el("p", "cmp-hint");
      f.appendChild(hint);
      var row = el("menu", "dlg-row");
      row.appendChild(textBtn("", t("c.cancel"), function () { d.close(); resolve(null); }));
      var ok = el("button", "primary", t("c.ok"));
      ok.type = "submit";
      row.appendChild(ok);
      f.appendChild(row);
      f.addEventListener("submit", function (e) {
        e.preventDefault();
        var v = inp.value;
        if (!C.validName(v)) { hint.textContent = t("c.e.name"); inp.focus(); return; }
        d.close();
        resolve(v);
      });
      d.appendChild(f);
      d.addEventListener("cancel", function () { resolve(null); });
      d.addEventListener("close", function () { d.remove(); });
      document.body.appendChild(d);
      d.showModal();
      inp.focus();
      var dot = inp.value.lastIndexOf(".");
      inp.setSelectionRange(0, dot > 0 ? dot : inp.value.length);
    });
  }

  // ---------- panel ----------
  function ensurePanel() {
    if ($("cmp-panel")) return;
    var bar = el("div", "dbx-bar cmp-bar");
    bar.id = "cmp-bar";
    var up = btn("tool", ICON.up, t("c.up"), function () { if (trashMode) { trashMode = false; load(); } else if (cwd !== PREFIX) go(upOf(cwd)); });
    up.id = "cmp-up";
    bar.appendChild(up);
    var nav = el("nav", "dbx-crumbs");
    nav.id = "cmp-crumbs";
    bar.appendChild(nav);
    var nf = btn("tool", ICON.add, t("c.newFolder"), newFolder);
    nf.id = "cmp-new";
    bar.appendChild(nf);
    var tr = btn("tool", ICON.trash, t("c.trash"), function () {
      if (win) { openRecycleBin(); return; }
      trashMode = !trashMode;
      load();
    });
    tr.id = "cmp-trash";
    bar.appendChild(tr);
    bar.appendChild(btn("tool", ICON.refresh, t("c.refresh"), function () { load(); }));
    // Files › Duplicates over this folder (DUPES-1 K3); at the top,
    // the home folder (all disks at once would be too much).
    if (ctx && ctx.findDupes) bar.appendChild(btn("tool", '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a2 2 0 0 1 2-2h11"/></svg>', t("c.dupes"), function () {
      ctx.findDupes(cwd === PREFIX || trashMode ? PREFIX + "/home" : cwd, "computer");
    }));
    // Files › Space over this folder (SPACE-1), the home folder at the top.
    if (ctx && ctx.findSpace) bar.appendChild(btn("tool", '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.2 15.9A10 10 0 1 1 8 2.8"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>', t("c.space"), function () {
      ctx.findSpace(cwd === PREFIX || trashMode ? PREFIX + "/home" : cwd, "computer");
    }));
    var host = $("bar");
    if (host) host.appendChild(bar);

    var panel = el("section", "dbx-panel cmp-panel");
    panel.id = "cmp-panel";
    var hdr = el("div", "entry-list-header");
    hdr.id = "cmp-head";
    hdr.appendChild(el("span"));
    [["col.name", "name"], ["col.size", "size"], ["col.date", "date"]].forEach(function (c) {
      var th = el("span", "col-th");
      th.dataset.field = c[1];
      th.appendChild(el("span", "col-th-label", ctx && ctx.t ? ctx.t(c[0]) : c[1]));
      hdr.appendChild(th);
    });
    // F3: say at the top that these files stay on this computer.
    panel.appendChild(el("div", "cmp-note", t("c.local")));
    panel.appendChild(hdr);
    var ul = el("ul", "dbx-list cmp-list");
    ul.id = "cmp-entries";
    panel.appendChild(ul);
    var msg = el("div", "dbx-msg");
    msg.id = "cmp-msg";
    msg.hidden = true;
    panel.appendChild(msg);
    var st = el("div", "dbx-status");
    st.id = "cmp-status";
    panel.appendChild(st);
    var split = $("split");
    if (split) split.appendChild(panel);
  }

  // "/computer/disks/X" goes up to "/computer" ("/computer/disks" is not a place).
  function upOf(p) {
    var parent = C.parentOf(p);
    return parent === PREFIX + "/disks" ? PREFIX : parent;
  }

  function showMsg(text) {
    var m = $("cmp-msg");
    m.innerHTML = "";
    m.appendChild(el("p", "", text));
    m.hidden = false;
  }
  function hideMsg() { $("cmp-msg").hidden = true; }
  function status(s) { var n = $("cmp-status"); if (n) n.textContent = s || ""; }

  function paintBar() {
    var nav = $("cmp-crumbs");
    nav.innerHTML = "";
    var parts = trashMode
      ? [{ name: t("c.tree"), path: PREFIX }, { name: t("c.trash"), path: null }]
      : C.crumbs(cwd, folderLabel, t("c.tree"), t("c.home"));
    parts.forEach(function (c, i) {
      if (i) nav.appendChild(el("span", "crumb-sep", "/"));
      var last = i === parts.length - 1;
      var b = el("button", "crumb" + (last ? " current" : ""), c.name);
      b.type = "button";
      if (!last && c.path) b.addEventListener("click", function () { trashMode = false; go(c.path); });
      nav.appendChild(b);
    });
    $("cmp-up").disabled = !trashMode && cwd === PREFIX;
    $("cmp-new").hidden = trashMode || cwd === PREFIX;
    $("cmp-trash").classList.toggle("on", trashMode);
    $("cmp-trash").title = t(win ? "c.recycle" : "c.trash");
    $("cmp-trash").setAttribute("aria-label", t(win ? "c.recycle" : "c.trash"));
    $("cmp-trash").setAttribute("aria-pressed", trashMode ? "true" : "false");
    $("cmp-head").hidden = cwd === PREFIX || trashMode;
  }

  function load() {
    if (!active) return;
    ensurePanel();
    paintBar();
    hideMsg();
    var my = ++renderToken;
    var ul = $("cmp-entries");
    status(t("c.loading"));
    var job = trashMode ? loadTrash() : (cwd === PREFIX ? loadTop() : loadMirrors().then(loadFolder));
    job.then(function (rows) {
      if (my !== renderToken || !active) return;
      ul.innerHTML = "";
      rows.forEach(function (r) { ul.appendChild(r); });
    }, function (e) {
      if (my !== renderToken || !active) return;
      ul.innerHTML = "";
      status("");
      showMsg(t(C.errKey(e && e.code), { m: (e && e.message) || "" }));
    });
  }

  // ---------- top: folders and disks ----------
  function section(title) {
    var li = el("li", "cmp-sec");
    li.appendChild(el("span", "sec-title", title));
    return li;
  }
  function placeRow(icon, title, sub, onOpen, extra) {
    var li = el("li", "entry cmp-place");
    li.tabIndex = 0;
    var g = el("span", "glyph folder");
    g.innerHTML = icon;
    li.appendChild(g);
    var nm = el("span", "ename col-name");
    nm.appendChild(el("span", "", title));
    if (sub) nm.appendChild(el("span", "cmp-sub", sub));
    li.appendChild(nm);
    var tools = el("span", "cmp-tools");
    (extra || []).forEach(function (b) { tools.appendChild(b); });
    li.appendChild(tools);
    li.addEventListener("click", onOpen);
    li.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target === li) { e.preventDefault(); onOpen(); } });
    return li;
  }

  function loadTop() {
    return Promise.all([
      api.roots(),
      api.list(PREFIX + "/home").catch(function () { return []; }),
      api.disks().catch(function () { return []; }),
      api.driveApp ? api.driveApp() : Promise.resolve(null)
    ]).then(function (res) {
      var roots = res[0] || {}, home = res[1], vols = res[2];
      win = C.isWindows(roots);
      var rows = [];
      if (C.driveOffer(res[3]) && syncApi()) rows.push(driveCard());
      rows.push(section(t("c.folders")));
      var homeSub = roots.home && roots.home.total ? t("c.free", { n: fmtKB(roots.home.free) }) : "";
      rows.push(placeRow(ICON.home, t("c.home"), homeSub, function () { go(PREFIX + "/home"); }));
      var have = {};
      home.forEach(function (e) { if (e.dir) have[e.name] = true; });
      C.HOME_FOLDERS.forEach(function (n) {
        if (!have[n]) return;
        rows.push(placeRow(ICON.folder, folderLabel(n), "", function () { go(PREFIX + "/home/" + n); }));
      });
      rows.push(section(t("c.disks")));
      var disks = C.diskRows(vols, roots.disks);
      if (!disks.length) {
        var none = el("li", "cmp-none", t("c.noDisks"));
        rows.push(none);
      }
      disks.forEach(function (d) {
        var sub = d.phone ? [t("c.phone"), d.model].filter(Boolean).join(" · ")   // no size over MTP
          : [d.usb ? t("c.usb") : t("c.internal"), fmtKB(d.size), d.fstype.toUpperCase(),
             d.path && d.free ? t("c.free", { n: fmtKB(d.free) }) : "", d.readonly ? t("c.readonly") : ""]
            .filter(Boolean).join(" · ");
        var extra = [];
        if (d.path && !win) {             // Windows: "Safely remove" in its taskbar
          extra.push(btn("tool cmp-eject", ICON.eject, t("c.eject") + " " + d.name, function (e) { e.stopPropagation(); eject(d); }));
        }
        rows.push(placeRow(d.usb ? ICON.usb : ICON.drive, d.name, sub, function () { openDisk(d); }, extra));
      });
      status("");
      return rows;
    });
  }

  // ---------- orOS Drive from this orOS (PAIR-D) ----------
  // orOS Drive on this computer takes this orOS's own sign-in and
  // passphrase (sync.js pairBundle, as "Add a browser" gives a new
  // browser) through the launcher, and mirrors the usual folders: no
  // second sign-in. The bundle goes only to the launcher's same-origin
  // API; nothing of it is shown or kept here.
  function syncApi() {
    try {
      var p = window.parent && window.parent !== window ? window.parent.orosSync : null;
      return p || window.orosSync || null;
    } catch (e) { return window.orosSync || null; }
  }
  function driveCard() {
    var li = el("li", "cmp-drive");
    var txt = el("span", "ename col-name");
    txt.appendChild(el("span", "", t("c.dTitle")));
    txt.appendChild(el("span", "cmp-sub", t("c.dSub")));
    li.appendChild(txt);
    var b = el("button", "primary", t("c.dSet"));
    b.type = "button";
    b.addEventListener("click", function (e) { e.stopPropagation(); setUpDrive(b); });
    li.appendChild(b);
    return li;
  }
  function setUpDrive(b) {
    var S = syncApi();
    if (!S || typeof S.pairBundle !== "function" || !S.isConnected()) { toast(t("c.dSyncFirst")); return; }
    if (typeof S.hasPassphrase === "function" && !S.hasPassphrase()) { toast(t("c.dLocked")); return; }
    if (busy) return;
    busy = true;
    b.disabled = true;
    status(t("c.dWorking"));
    S.pairBundle().then(function (bundle) {
      return api.driveSetup(bundle, true);
    }).then(function (r) {
      busy = false;
      status("");
      var added = r && r.standard && r.standard.added ? r.standard.added.length : 0;
      if (r && r.fit) toast(t("c.dNoFit"));
      else toast(added ? t("c.dDone", { n: added }) : t("c.dDoneNone"));
      load();
    }, function (e) {
      busy = false;
      b.disabled = false;
      status("");
      var m = String((e && (e.code || e.message)) || "");
      var key = m === "pair-locked" ? "c.dLocked" : m === "pair-other" ? "c.dOther" : m === "owner" ? "c.dOwner"
        : m === "nodrive" || m === "notfound" ? "c.dOld" : null;
      if (key) toast(t(key));
      else toast(t("c.e.io", { m: (e && e.message) || m }));
    });
  }

  function openDisk(d) {
    if (d.path) { go(d.path); return; }
    if (busy) return;
    busy = true;
    status(t("c.opening", { name: d.name }));
    api.op({ op: "mount", dev: d.dev }).then(function (r) {
      busy = false;
      if (r && r.path) go(C.fromApi(r.path));
      else load();
    }, function (e) { busy = false; status(""); fail(e); });
  }

  function eject(d) {
    if (busy) return;
    busy = true;
    api.op({ op: "unmount", dev: d.dev }).then(function () {
      busy = false;
      toast(t("c.ejected", { name: d.name }));
      if (C.placeOf(cwd) === d.path) cwd = PREFIX;
      load();
    }, function (e) { busy = false; fail(e); load(); });
  }

  // ---------- orOS Drive mirrors (DRIVE-OPEN) ----------
  // A folder orOS Drive mirrors is already in orOS, under
  // /internal/Drive/<device>/<name>: its files open from there (downloaded
  // on demand, VD-OD) in orOS's own apps, and what changes goes back to
  // this folder through orOS Drive. Nothing is copied.
  function loadMirrors() {
    return api.drive().then(function (l) { mirrors = l; }, function () { mirrors = []; });
  }
  function mirrorOf(p) { return C.mirrorOf(mirrors, p, win); }
  function vault() {
    try { var v = ctx && ctx.vault ? ctx.vault() : null; return (v && typeof v.isRemoteOnly === "function") ? v : null; }
    catch (e) { return null; }
  }
  // Resolves to the orOS path when the file is (or now is) on the orOS
  // disk; rejects with "notyet" when orOS Drive has not brought it in.
  function orosCopy(r, m) {
    var fs = disk(), v = vault();
    if (!fs) return Promise.reject({ code: "notyet" });
    return fs.stat(m.path).then(function () { return m.path; }, function () {
      if (!v || !v.isRemoteOnly(m.path)) throw { code: "notyet" };
      status(t("c.driveFetch", { name: r.name }));
      return v.fetch(m.path).then(function () { status(""); return m.path; }, function () {
        status("");
        throw { code: "fetch" };
      });
    });
  }
  function openInOros(r, m) {
    if (busy) return;
    busy = true;
    orosCopy(r, m).then(function (p) {
      busy = false;
      leave();
      if (ctx && ctx.openFile) ctx.openFile(p);
    }, function (e) {
      busy = false;
      if (e && e.code === "fetch") toast(t("c.driveFail", { name: r.name }));
      else preview(r, t("c.driveNotYet"));
    });
  }

  // ---------- a folder ----------
  function loadFolder() {
    return api.list(cwd).then(function (list) {
      var rows = C.sortEntries(list, LOC).map(entryRow);
      if (!rows.length) showMsg(t("c.empty"));
      status(rows.length === 1 ? t("c.oneItem") : t("c.items", { n: rows.length }));
      return rows;
    });
  }

  function entryRow(r) {
    var li = el("li", "entry");
    li.tabIndex = 0;
    li.dataset.path = r.path;
    var g = el("span", "glyph " + (r.dir ? "folder" : "file"));
    g.innerHTML = r.dir ? ICON.folder : ICON.file;
    li.appendChild(g);
    var nm = el("span", "ename col-name", cwd === PREFIX + "/home" && r.dir ? folderLabel(r.name) : r.name);
    var mr = r.dir ? mirrorOf(r.path) : null;
    if (mr && mr.path === mr.mirror.remote) {
      nm.appendChild(document.createTextNode(" "));
      // F3: "Also in Drive" opens the same folder in Files › Drive.
      var mk = el("button", "cmp-sub cmp-drive", t(mr.mirror.paused ? "c.drivePaused" : "c.drive"));
      mk.type = "button";
      mk.title = t("c.inDrive");
      mk.addEventListener("click", function (e) {
        e.stopPropagation();
        leave();
        if (ctx && ctx.openDrive) ctx.openDrive(mr.path);
      });
      nm.appendChild(mk);
    }
    li.appendChild(nm);
    li.appendChild(el("span", "col-size", r.dir ? "-" : fmtKB(r.size)));
    li.appendChild(el("span", "col-date", fmtDate(r.mtime)));
    var more = btn("tool cmp-more", ICON.more, t("c.actions", { name: r.name }), function (e) {
      e.stopPropagation();
      actions(r);
    });
    li.appendChild(more);
    li.addEventListener("click", function () { activate(r); });
    li.addEventListener("contextmenu", function (e) { e.preventDefault(); actions(r); });
    li.addEventListener("keydown", function (e) {
      if (e.target !== li) return;
      if (e.key === "Enter") { e.preventDefault(); activate(r); }
      else if (e.key === "Delete") { e.preventDefault(); remove(r); }
      else if (e.key === "F2") { e.preventDefault(); rename(r); }
    });
    return li;
  }

  function activate(r) {
    if (r.dir) { go(r.path); return; }
    var m = mirrorOf(r.path);
    if (m && !m.mirror.paused) { openInOros(r, m); return; }
    preview(r, m ? t("c.driveOff") : "");
  }

  // ZIP here works like on the orOS disk: Files' own zipCreate /
  // zipExtract, reading and writing through the launcher's API.
  var ZIP_IO = {
    stat: function (p) { return api.stat(p); },
    list: function (p) { return api.list(p); },
    read: function (p) { return api.read(p).then(function (r) { return r.blob; }); },
    write: function (p, b) { return api.write(p, b); },
    mkdir: function (p) { return api.op({ op: "mkdir", path: p }); },
    parent: function (p) { return C.parentOf(p); },
    done: function () {},
    refresh: function () { if (active && !trashMode) load(); },
    error: function (e) { return e && e.code ? t(C.errKey(e.code), { m: e.message || "" }) : ""; }
  };
  function canZip() { return !!(ctx && ctx.zipCreate && ctx.zipExtract); }

  function actions(r) {
    var m = mirrorOf(r.path);
    var live = m && !m.mirror.paused;
    var list = [
      // in a mirrored folder the file is already in orOS: no copy
      live ? { label: t(r.dir ? "c.inDrive" : "c.openOros"), value: "oros" } : { label: t("c.toDisk"), value: "disk" },
      { label: t("c.rename"), value: "rename" },
      { label: t(win ? "c.deleteW" : "c.delete"), value: "trash", cls: "danger" },
      { label: t("c.cancel"), value: null }
    ];
    if (canZip()) {
      list.splice(1, 0, { label: t("c.zip"), value: "zip" });
      if (!r.dir && /\.(zip|7z|rar|tar|tgz|tbz2?|txz|gz|bz2|xz)$/i.test(r.name)) list.splice(1, 0, { label: t("c.extract"), value: "extract" });
    }
    if (!r.dir && btOn) list.splice(list.length - 2, 0, { label: t("c.bt"), value: "bt" });
    if (!r.dir) list.unshift({ label: t("c.preview"), value: "preview" });
    dialog(r.name, null, list, "cmp-acts").then(function (v) {
      if (v === "oros") { if (r.dir) { leave(); if (ctx && ctx.openDrive) ctx.openDrive(m.path); } else openInOros(r, m); }
      else if (v === "preview") preview(r);
      else if (v === "zip") ctx.zipCreate([r.path], ZIP_IO);
      else if (v === "extract") ctx.zipExtract(r.path, ZIP_IO);
      else if (v === "disk") copyToDisk([r]);
      else if (v === "rename") rename(r);
      else if (v === "trash") remove(r);
      else if (v === "bt") sendToPhone(r);
    });
  }

  // ---------- Bluetooth (BT-FILES, orOS USB) ----------
  // A file of this computer goes to a paired phone through the launcher
  // (op btsend → oros-system, obexd); the phone's person accepts it there.
  // btOn: the launcher has the call (GET bluetooth answered once).
  var btOn = false;
  function btProbe() {
    api.bluetooth().then(function () { btOn = true; }, function () { btOn = false; });
  }
  function pickPhone() {
    return api.bluetooth().then(function (st) {
      var devs = (st && st.devices) || [];
      if (!devs.length) { toast(t("c.btNone")); return null; }
      if (devs.length === 1) return devs[0];
      var btns = devs.map(function (d) { return { label: String(d.name || d.mac), value: d }; });
      btns.push({ label: t("c.cancel"), value: null });
      return dialog(t("c.btPick"), null, btns, "cmp-acts");
    });
  }
  // Files of the orOS disk (from Files' menu): each one is handed to the
  // launcher as a copy that lives only for its send; folders are skipped.
  var BT_MAX = 1024 * 1048576;
  function phoneFrom(paths) {
    var fs = disk();
    if (!btOn || !fs || !paths || !paths.length) return Promise.resolve();
    return pickPhone().then(function (d) {
      if (!d) return;
      var dev = String(d.mac), dn = String(d.name || d.mac);
      var chain = Promise.resolve();
      paths.slice(0, 20).forEach(function (p) {
        var name = C.baseName(p);
        chain = chain.then(function () {
          return fs.stat(p).then(function (st) {
            if (!st || st.dir) return;
            if (st.size > BT_MAX) { toast(t("c.btBig", { name: name })); return; }
            return fs.read(p).then(function (b) {
              return api.btPut(dev, name, b instanceof Blob ? b : new Blob([b]));
            }).then(function (res) {
              toast(t("c.btSending", { name: name, d: dn }));
              watchSend(res && res.id, name, dn);
            });
          }).catch(function (e) {
            toast(t("c.btError", { name: name, m: (e && (e.message || e.code)) || "" }));
          });
        });
      });
      return chain;
    });
  }
  function sendToPhone(r) {
    pickPhone().then(function (d) {
      if (!d) return;
      var name = String(d.name || d.mac);
      return api.op({ op: "btsend", path: r.path, dev: String(d.mac) }).then(function (res) {
        toast(t("c.btSending", { name: r.name, d: name }));
        watchSend(res && res.id, r.name, name);
      });
    }).catch(function (e) {
      toast(t("c.btError", { name: r.name, m: (e && (e.message || e.code)) || "" }));
    });
  }
  function watchSend(id, file, dev) {
    if (!id) return;
    var tries = 0;
    var timer = setInterval(function () {
      if (++tries > 400) { clearInterval(timer); return; }   // 10 minutes
      api.bluetooth().then(function (st) {
        var s = ((st && st.sends) || []).filter(function (x) { return x && x.id === id; })[0];
        if (!s || (s.status !== "done" && s.status !== "failed")) return;
        clearInterval(timer);
        if (s.status === "done") toast(t("c.btDone", { name: file, d: dev }));
        else toast(t("c.btFail", { name: file, d: dev, m: String(s.error || "") }));
      }, function () {});
    }, 1500);
  }

  // ---------- preview ----------
  var IMG = /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i;
  var VID = /\.(mp4|webm|m4v|mov|ogv|mkv)$/i;
  var AUD = /\.(mp3|ogg|oga|wav|flac|m4a|aac|opus)$/i;
  var TXT = /\.(txt|md|csv|tsv|json|log|ini|conf|cfg|xml|html?|css|js|srt|vtt|yml|yaml)$/i;

  // OPEN-ALL V4: the same Preview as the orOS disk (Files' openPreview
  // with this place as its source: pictures, video and sound, documents,
  // archives, fonts, text, and a card for the rest). The old small
  // dialog stays for a Files without it.
  function pvSource() {
    return {
      stat: function (p) { return api.stat(p); },
      read: function (p) { return api.read(p).then(function (x) { return x.blob; }); },
      ls: function (p) { return api.list(p); },
      url: function (p) { return api.rawUrl(p); },
      io: ZIP_IO,
      buttons: function (acts, path, name) {
        var pm = mirrorOf(path);
        if (pm && !pm.mirror.paused) return;
        var b = el("button", "pv-btn", t("c.toDisk"));
        b.type = "button";
        b.addEventListener("click", function () {
          api.stat(path).then(function (st) { copyToDisk([{ path: path, name: name, dir: false, size: st.size || 0 }]); }, fail);
        });
        acts.insertBefore(b, acts.firstChild);
      }
    };
  }
  function preview(r, note) {
    if (ctx && ctx.preview) {
      if (note) toast(note);
      ctx.preview(r.path, pvSource());
      return;
    }
    var d = el("dialog", "cmp-dlg cmp-pv");
    var head = el("div", "cmp-pv-head");
    head.appendChild(el("strong", "", r.name));
    head.appendChild(el("span", "cmp-sub", fmtKB(r.size) + " · " + fmtDate(r.mtime)));
    d.appendChild(head);
    var body = el("div", "cmp-pv-body");
    var url = api.rawUrl(r.path);
    if (IMG.test(r.name)) {
      var img = el("img");
      img.alt = r.name;
      img.src = url;
      body.appendChild(img);
    } else if (VID.test(r.name)) {
      var v = el("video");
      v.controls = true;
      v.src = url;
      body.appendChild(v);
    } else if (AUD.test(r.name)) {
      var a = el("audio");
      a.controls = true;
      a.src = url;
      body.appendChild(a);
    } else if (TXT.test(r.name)) {
      var pre = el("pre", "cmp-pv-text", t("c.loading"));
      body.appendChild(pre);
      fetch(url, { credentials: "same-origin", headers: { Range: "bytes=0-" + (TEXT_PREVIEW - 1) } })
        .then(function (res) { return res.ok ? res.text() : ""; })
        .then(function (s) { pre.textContent = s; }, function () { pre.textContent = ""; });
    } else if (!note) {
      body.appendChild(el("p", "", t("c.noPreview")));
    }
    if (note) body.insertBefore(el("p", "cmp-note", note), body.firstChild);
    d.appendChild(body);
    var row = el("menu", "dlg-row");
    var pm = mirrorOf(r.path);
    if (!pm || pm.mirror.paused) row.appendChild(textBtn("", t("c.toDisk"), function () { d.close(); copyToDisk([r]); }));
    row.appendChild(el("span", "spacer"));
    row.appendChild(textBtn("primary", t("c.close"), function () { d.close(); }));
    d.appendChild(row);
    d.addEventListener("close", function () {
      d.querySelectorAll("video,audio").forEach(function (m) { try { m.pause(); m.removeAttribute("src"); m.load(); } catch (e) {} });
      d.remove();
    });
    document.body.appendChild(d);
    d.showModal();
  }

  // ---------- change ----------
  function newFolder() {
    if (trashMode || cwd === PREFIX) return;
    api.list(cwd).then(function (list) {
      var name = C.uniqueName(t("c.newFolderName"), list.map(function (e) { return e.name; }));
      return askName(t("c.newFolder"), name).then(function (n) {
        if (!n) return null;
        return api.op({ op: "mkdir", path: C.join(cwd, n) }).then(load);
      });
    }).catch(fail);
  }

  function rename(r) {
    askName(t("c.renameTitle"), r.name).then(function (n) {
      if (!n || n === r.name) return null;
      return api.op({ op: "rename", path: r.path, to: C.join(C.parentOf(r.path), n) }).then(load);
    }).catch(fail);
  }

  function remove(r) {
    var del = t(win ? "c.deleteW" : "c.delete");
    confirmBox(del, t(win ? "c.deleteMsgW" : "c.deleteMsg", { name: r.name }), del, true).then(function (ok) {
      if (!ok) return null;
      return api.op({ op: "trash", path: r.path }).then(function () {
        toast(t(win ? "c.deletedW" : "c.deleted"));
        load();
      });
    }).catch(fail);
  }

  // Windows keeps its own Recycle Bin: orOS opens it in File Explorer.
  function openRecycleBin() {
    api.op({ op: "recyclebin" }).then(function () { toast(t("c.recycleOpen")); }, fail);
  }

  // ---------- Trash of this computer ----------
  function loadTrash() {
    return api.trash().then(function (items) {
      var rows = [];
      if (items.length) {
        var li = el("li", "cmp-trash-head");
        li.appendChild(textBtn("danger", t("c.emptyTrash"), function () { emptyTrash(items); }));
        rows.push(li);
      } else {
        showMsg(t("c.trashEmpty"));
      }
      items.forEach(function (it) {
        var r = el("li", "entry cmp-trash-item");
        var g = el("span", "glyph " + (it.dir ? "folder" : "file"));
        g.innerHTML = it.dir ? ICON.folder : ICON.file;
        r.appendChild(g);
        var nm = el("span", "ename col-name");
        nm.appendChild(el("span", "", it.name));
        if (it.from) nm.appendChild(el("span", "cmp-sub", t("c.from", { dst: nameOf(C.parentOf(it.from)) })));
        r.appendChild(nm);
        r.appendChild(el("span", "col-size", it.dir ? "-" : fmtKB(it.size)));
        var tools = el("span", "cmp-tools");
        if (it.from) tools.appendChild(textBtn("", t("c.restore"), function () { restore(it); }));
        tools.appendChild(textBtn("danger", t("c.purge"), function () { purge(it); }));
        r.appendChild(tools);
        rows.push(r);
      });
      status(items.length === 1 ? t("c.oneItem") : t("c.items", { n: items.length }));
      return rows;
    });
  }

  function restore(it) {
    api.op({ op: "restore", root: it.root, id: it.id }).then(function () {
      toast(t("c.restored", { dst: nameOf(C.parentOf(it.from)) }));
      load();
    }, fail);
  }

  function purge(it) {
    confirmBox(t("c.purge"), t("c.purgeMsg", { name: it.name }), t("c.purge"), true).then(function (ok) {
      if (!ok) return null;
      return api.op({ op: "purge", root: it.root, id: it.id }).then(load);
    }).catch(fail);
  }

  function emptyTrash(items) {
    confirmBox(t("c.emptyTrash"), t("c.emptyMsg", { n: items.length }), t("c.emptyTrash"), true).then(function (ok) {
      if (!ok) return null;
      var chain = Promise.resolve();
      items.forEach(function (it) {
        chain = chain.then(function () { return api.op({ op: "purge", root: it.root, id: it.id }).catch(function () {}); });
      });
      return chain.then(load);
    }).catch(fail);
  }

  // ---------- copies: computer → orOS disk ----------
  // Every file under the picked items: [{ src, rel, size }].
  function walkComputer(items) {
    var out = [];
    function add(path, rel) {
      return api.list(path).then(function (kids) {
        out.push({ dir: true, rel: rel });
        var chain = Promise.resolve();
        kids.forEach(function (k) {
          chain = chain.then(function () {
            if (k.dir) return add(k.path, rel + "/" + k.name);
            out.push({ src: k.path, rel: rel + "/" + k.name, size: k.size });
          });
        });
        return chain;
      });
    }
    var chain = Promise.resolve();
    items.forEach(function (r) {
      chain = chain.then(function () {
        if (r.dir) return add(r.path, r.name);
        out.push({ src: r.path, rel: r.name, size: r.size });
      });
    });
    return chain.then(function () { return out; });
  }

  function copyToDisk(items) {
    var fs = disk();
    if (!fs || busy || !ctx.pickFolder) return;
    ctx.pickFolder(t("c.toDiskTitle"), t("c.toDiskOk")).then(function (dest) {
      if (!dest) return null;
      return Promise.all([walkComputer(items), fs.ls(dest).catch(function () { return []; })]).then(function (res) {
        var plan = res[0], taken = res[1].map(function (e) { return e.name; });
        var bytes = plan.reduce(function (s, p) { return s + (p.size || 0); }, 0);
        var ask = bytes > BIG_COPY
          ? confirmBox(t("c.toDiskTitle"), t("c.bigCopy", { size: fmtKB(bytes) }), t("c.continue"), false)
          : Promise.resolve(true);
        return ask.then(function (ok) {
          if (!ok) return null;
          // Top-level names that are taken get " (2)".
          var rename = {};
          items.forEach(function (r) {
            var n = C.uniqueName(r.name, taken);
            taken.push(n);
            rename[r.name] = n;
          });
          return runToDisk(plan, dest, rename);
        });
      });
    }).catch(function (e) { busy = false; fail(e); });
  }

  function runToDisk(plan, dest, rename) {
    var fs = disk();
    busy = true;
    var files = plan.filter(function (p) { return !p.dir; }).length;
    var i = 0, done = 0, failed = 0;
    function target(rel) {
      var cut = rel.indexOf("/");
      var top = cut < 0 ? rel : rel.slice(0, cut);
      return dest + "/" + (rename[top] || top) + (cut < 0 ? "" : rel.slice(cut));
    }
    var chain = Promise.resolve();
    plan.forEach(function (p) {
      chain = chain.then(function () {
        if (p.dir) return fs.mkdir(target(p.rel)).catch(function () {});
        i++;
        status(t("c.copying", { i: i, n: files }));
        return api.read(p.src).then(function (got) {
          return fs.write(target(p.rel), got.blob);
        }).then(function () { done++; }, function () { failed++; });
      });
    });
    return chain.then(function () {
      busy = false;
      status("");
      toast(t("c.copiedToDisk", { n: done }) + (failed ? " · " + t("c.failedSome", { n: failed }) : ""));
      if (ctx.onDiskChanged) ctx.onDiskChanged();
      if (ctx.markDirty) ctx.markDirty();
    });
  }

  // ---------- copies: orOS disk → computer ----------
  // A folder picker over the computer's writable places.
  function pickComputerFolder() {
    return new Promise(function (resolve) {
      var d = el("dialog", "cmp-dlg cmp-pick");
      d.appendChild(el("h3", "", t("c.sendTitle")));
      var where = el("nav", "dbx-crumbs");
      d.appendChild(where);
      var list = el("ul", "cmp-pick-list");
      d.appendChild(list);
      var row = el("menu", "dlg-row");
      row.appendChild(textBtn("", t("c.cancel"), function () { d.close(); resolve(null); }));
      var ok = textBtn("primary", t("c.sendOk"), function () { d.close(); resolve(at); });
      row.appendChild(ok);
      d.appendChild(row);
      var at = PREFIX;
      function show(p) {
        at = p;
        ok.disabled = p === PREFIX;
        where.innerHTML = "";
        C.crumbs(p, folderLabel, t("c.tree"), t("c.home")).forEach(function (c, i) {
          if (i) where.appendChild(el("span", "crumb-sep", "/"));
          var b = el("button", "crumb", c.name);
          b.type = "button";
          b.addEventListener("click", function () { show(c.path); });
          where.appendChild(b);
        });
        list.innerHTML = "";
        var job = p === PREFIX
          ? api.roots().then(function (r) {
              var out = [{ name: t("c.home"), path: PREFIX + "/home" }];
              (r.disks || []).forEach(function (dk) { if (!dk.readonly) out.push({ name: dk.name, path: C.fromApi(dk.path) }); });
              return out;
            })
          : api.list(p).then(function (l) {
              return C.sortEntries(l, LOC).filter(function (e) { return e.dir; }).map(function (e) {
                return { name: p === PREFIX + "/home" ? folderLabel(e.name) : e.name, path: e.path };
              });
            });
        job.then(function (rows) {
          if (at !== p) return;
          rows.forEach(function (r) {
            var li = el("li");
            var b = el("button", "cmp-pick-row");
            b.type = "button";
            b.innerHTML = ICON.folder;
            b.appendChild(el("span", "", r.name));
            b.addEventListener("click", function () { show(r.path); });
            li.appendChild(b);
            list.appendChild(li);
          });
        }, fail);
      }
      d.addEventListener("cancel", function () { resolve(null); });
      d.addEventListener("close", function () { d.remove(); });
      document.body.appendChild(d);
      d.showModal();
      show(active && !trashMode && cwd !== PREFIX ? cwd : PREFIX);
    });
  }

  // orOS disk paths (files or folders) → copies on this computer. The
  // orOS disk keeps its copies (it is synced; nothing leaves it here).
  function exportFrom(paths) {
    var fs = disk();
    if (!available || !fs || busy || !paths || !paths.length) return Promise.resolve();
    return pickComputerFolder().then(function (dest) {
      if (!dest) return null;
      return api.list(dest).then(function (l) {
        var taken = l.map(function (e) { return e.name; });
        busy = true;
        var done = 0, failed = 0, i = 0;
        function put(src, dst) {
          return fs.stat(src).then(function (st) {
            if (st && st.dir) {
              return api.op({ op: "mkdir", path: dst }).then(function () {
                return fs.ls(src).then(function (kids) {
                  var chain = Promise.resolve();
                  kids.forEach(function (k) {
                    chain = chain.then(function () { return put(src + "/" + k.name, dst + "/" + k.name); });
                  });
                  return chain;
                });
              });
            }
            i++;
            status(t("c.copying", { i: i, n: "…" }));
            return fs.read(src).then(function (b) {
              return api.write(dst, b instanceof Blob ? b : new Blob([b]));
            }).then(function () { done++; }, function (e) {
              failed++;
              if (e && (e.code === "readonly" || e.code === "full")) throw e;
            });
          });
        }
        var chain = Promise.resolve();
        paths.forEach(function (p) {
          chain = chain.then(function () {
            var n = C.uniqueName(C.baseName(p), taken);
            taken.push(n);
            return put(p, C.join(dest, n));
          });
        });
        return chain.then(function () {
          busy = false;
          status("");
          toast(t("c.copiedHere", { n: done }) + (failed ? " · " + t("c.failedSome", { n: failed }) : ""));
          if (active) load();
        }, function (e) { busy = false; status(""); fail(e); if (active) load(); });
      });
    }).catch(function (e) { busy = false; fail(e); });
  }

  // ---------- navigation ----------
  function go(path) {
    trashMode = false;
    cwd = (C.toApi(path) !== null) ? path : PREFIX;
    if (C.placeOf(cwd) === null) cwd = PREFIX;
    saveView();
    load();
  }

  function setMode(on) {
    active = on;
    document.body.classList.toggle("cmp-mode", on);
    saveView();
  }

  function treeNode() {
    var wrap = el("div", "dbx-tree cmp-tree");
    if (!available) { wrap.hidden = true; return wrap; }
    var node = el("div", "tnode" + (active ? " selected" : ""));
    node.style.paddingLeft = "6px";
    node.tabIndex = 0;
    node.setAttribute("role", "button");
    node.appendChild(el("span", "caret empty"));
    var g = el("span", "glyph");
    g.innerHTML = ICON.pc;
    node.appendChild(g);
    node.appendChild(el("span", "tname", t("c.tree")));
    function open() {
      if (ctx && ctx.closeDrawer) ctx.closeDrawer();
      enter(active ? cwd : ((readView() || {}).path || PREFIX));
    }
    node.addEventListener("click", open);
    node.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    wrap.appendChild(node);
    return wrap;
  }

  function enter(path) {
    if (!available) return;
    if (ctx && ctx.onEnter) ctx.onEnter();
    setMode(true);
    ensurePanel();
    go(typeof path === "string" ? path : PREFIX);
    if (ctx && ctx.afterEnter) ctx.afterEnter();
  }

  function leave() {
    if (!active) return;
    renderToken++;
    setMode(false);
  }

  // From the shell (a disk opened in System › Disks): "/disks/X" or
  // "/home/...".
  function openAt(apiPath) {
    var p = C.fromApi(apiPath);
    if (!p || (p !== PREFIX && C.placeOf(p) === null)) return;
    if (!probed) { pendingAt = p; return; }
    if (available) enter(p);
  }

  function init(c) {
    ctx = c || {};
    if (!C) return;
    api = C.client();
    C.probe(api).then(function (ok) {
      probed = true;
      available = ok;
      if (!ok) return;
      api.roots().then(function (r) { win = C.isWindows(r); if (active) load(); }, function () {});
      btProbe();
      if (ctx.onAvailable) ctx.onAvailable();
      var view = readView();
      if (pendingAt) enter(pendingAt);
      else if (view && view.on) enter(view.path);
      pendingAt = null;
    });
  }

  // Files › Duplicates (dupes.js, DUPES-1 K3): what it needs of this
  // computer's files. Parts are read with a Range request; removing is
  // the computer's own Trash (op trash; a Windows removable disk
  // refuses: the file stays).
  function dupesSource() {
    if (!available || !api) return null;
    return {
      kind: "computer",
      list: function (base, all, live, onCount) {
        var out = [], dirs = [base], n = 0;
        function next() {
          if ((live && !live()) || !dirs.length || n > 20000 || out.length >= 100000) return Promise.resolve(out);
          var d = dirs.shift();
          n++;
          return api.list(d).then(function (l) {
            (l || []).forEach(function (e) {
              if (!e || !e.name || (!all && e.name.charAt(0) === ".")) return;
              if (e.dir) dirs.push(e.path);
              else out.push({ p: e.path, s: e.size || 0, m: e.mtime || 0 });
            });
            if (onCount) onCount(out.length);
          }, function () {}).then(next);
        }
        return next();
      },
      read: function (p, off, len) {
        var url = api.rawUrl(p);
        if (!url || !(len > 0)) return Promise.resolve(new Uint8Array(0));
        return fetch(url, { credentials: "same-origin", cache: "no-store", headers: { Range: "bytes=" + off + "-" + (off + len - 1) } }).then(function (r) {
          if (!r.ok) throw new Error("read");
          return r.arrayBuffer().then(function (ab) {
            var u = new Uint8Array(ab);
            return r.status === 206 ? u : u.subarray(off, off + len);     // no Range support: the whole file came
          });
        });
      },
      blob: function (p) { return api.read(p).then(function (x) { return x.blob; }); },
      stat: function (p) { return api.stat(p); },
      remove: function (x) { return api.op({ op: "trash", path: x.p }); },
      open: function (p) { enter(C.parentOf(p)); },
      label: function (p) { return p; }
    };
  }

  window.OrosFilesComputer = {
    dupesSource: dupesSource,
    init: init,
    treeNode: treeNode,
    enter: enter,
    leave: leave,
    openAt: openAt,
    exportFrom: exportFrom,
    isActive: function () { return active; },
    isAvailable: function () { return available; },
    // BT-FILES: the launcher sends over Bluetooth (orOS USB).
    canPhone: function () { return available && btOn; },
    phoneFrom: phoneFrom,
    icon: ICON.pc
  };
})();
