// ============================================================
// orOS Files — App logic
// ------------------------------------------------------------
// ALL file operations go through window.parent.orosFS (fs.js).
// View preferences + Recents journal live in localStorage:
//   • "oros-files-data"      (view prefs — device-local)
//   • "oros-files-recents"   (recents journal — device-local)
// Both oros- prefixed → factory-reset sweep catches them.
//
// Wave 2 additions:
//   • Drag & drop import (text + binary, overwrite dialog)
//   • Multi-select (Ctrl/Cmd click, Shift click) + bulk delete
//   • Move / Copy between folders (drag-to-tree + dialogs)
//   • Single file export (Blob download)
//   • Recursive search (current folder + subfolders, 100 cap)
//   • Copy name/path/content to clipboard
//   • Recents section on root (last 10)
// All new UI is JS-injected (search box, context menu, action
// bar) — files/index.html stays untouched from Wave 1.
//
// Wave 3 (Explorer / Nautilus / Google Files parity):
//   • Trash: Delete moves items to /internal/.trash (one record per
//     item, files-core.js); Restore, Delete forever, Empty Trash,
//     auto-empty after 30 days. Vault Drive carries it as moves.
//   • Search inside text files and PDFs (snippets, progress, paging)
//   • ZIP: compress a selection, preview / extract a .zip
//   • Grid view with thumbnails (images, first page of PDFs)
//   • Favourites (synced slice "files", key oros-files-favs) and a
//     Recent view at the top of the tree; recents stay device-local
//   • Select mode for touch screens (check boxes + bottom bar)
// Sections:
//   1. Constants, i18n, helpers
//   2. View state + persistence (+ recents journal)
//   3. FS bridge (orosFS access + availability guard)
//   4. Navigation + render orchestration
//   5. Folder tree render (lazy, expanded set, DROP TARGETS)
//   6. Entry list render (+ MULTI selection)
//   7. Breadcrumbs + status bar
//   8. Dialogs (create / rename / delete / overwrite / move-copy)
//   9. Drag & drop IMPORT (desktop drop + file picker)
//  10. Download / clipboard helpers
//  11. Search
//  12. Recents
//  13. Context menu
//  14. Mobile tree drawer
//  15. Toast
//  16. Palette + shell shortcut forwarding
//  17. Wiring & boot
// Coding style: ES5 + promises, matching shell.js/fs.js/todo.js.
// ============================================================
(function () {
  "use strict";

  // FL-3: shell.js owns the version (?v=) — derive, never hardcode.
  var SCRIPT_V = null;
  (function extractVersion() {
    try {
      var src = document.currentScript && document.currentScript.src;
      if (src) {
        var m = src.match(/[?&]v=([^&]+)/);
        if (m) SCRIPT_V = decodeURIComponent(m[1]);
      }
    } catch (e) {}
    if (!SCRIPT_V) SCRIPT_V = "0.5";
  })();
  var APP_VER = SCRIPT_V;
  var STORAGE_KEY = "oros-files-data";
  var RECENTS_KEY = "oros-files-recents";
  var DATA_VER = 1;
  var ROOT = "/internal";
  var RECENTS_MAX = 30;          // journal length (Recent view)
  var ROOT_RECENTS = 10;         // shown on the main folder
  var SEARCH_PAGE = 100;         // results per "Show more"
  var FAVS_KEY = "oros-files-favs";   // synced slice "files" (Favourites)
  var NAMES_KEY = "oros-files-names"; // synced slice "files-names" (F2: shown names of Drive folders)
  var EXPS_KEY = "oros-files-exp";    // synced slice "files-exp" (self-deleting files, STRICT-5)
  var SWEEP_KEY = "oros-files-trash-swept";
  var CORE = window.OrosFilesCore;
  var TRASH = CORE.TRASH;
  var STORAGE_CACHE_KEY = "oros-files-storage-cache";
  var STORAGE_TTL = 5 * 60 * 1000; // 5 minutes TTL

  // ---------- 1. Constants, i18n, helpers ----------

  // orosI18n (../i18n.js): the full language code, a pack language included.
  var LANG = window.orosI18n ? window.orosI18n.lang() : (localStorage.getItem("oros-lang") === "el" ? "el" : "en");
  var LOC = window.orosI18n ? window.orosI18n.locale(LANG) : (LANG === "el" ? "el-GR" : "en-GB");

  var STRINGS = {
    en: {
      "aria.path": "Path",
      "aria.folders": "Folders",
      "tree.root":    "Files",
      "tree.toggle":  "Show folders",
      "nav.up":       "Go to parent folder",
      "act.newFolder":"New folder",
      "act.newFile":  "New file",
      "act.rename":   "Rename",
      "act.delete":   "Delete",
      "act.search":   "Search files and folders",
      "act.more":     "More actions",
      "empty.title":  "This folder is empty",
      "empty.hint":   "Create a file or folder with the buttons above.",
      "dlg.createFolder": "New folder",
      "dlg.createFile":   "New file",
      "dlg.rename":       "Rename",
      "dlg.nameLabel":    "Name",
      "dlg.cancel":   "Cancel",
      "dlg.ok":       "Create",
      "dlg.save":     "Save",
      "dlg.deleteTitle":    "Delete",
      "dlg.deleteConfirm":  "Move to Trash",
      "dlg.deleteFileMsg":   "Move \"{name}\" to Trash? You can restore it for 30 days.",
      "dlg.deleteFolderMsg": "Move \"{name}\" and everything inside it to Trash? You can restore it for 30 days.",
      "dlg.deleteMultiMsg":  "Move {n} selected items to Trash? You can restore them for 30 days.",
      "dlg.inTitle":   "Add to Files",
      "dlg.inMsg":     "Add \"{name}\" from orOS Automations to the folder \"{dir}\"?",
      "dlg.inOk":      "Add",
      "dlg.overwriteTitle": "Already exists",
      "dlg.overwriteMsg":   "\"{name}\" already exists in this folder. Overwrite it?",
      "dlg.overwriteOk":    "Overwrite",
      "dlg.keepBoth":       "Keep both",
      "dlg.moveTitle":      "Move items",
      "dlg.copyTitle":      "Copy items",
      "dlg.pickerLabel":    "Choose destination folder",
      "dlg.move":     "Move",
      "dlg.copy":     "Copy",
      "err.required": "Please enter a name.",
      "err.chars":    "The name can't contain: / \\ : * ? \" < > |",
      "err.exists":   "Something with this name already exists here.",
      "err.nameTaken":"A file or folder with this name already exists at the destination.",
      "err.readBin":  "This file couldn't be read.",
      "toast.createdFolder": "Folder created",
      "toast.createdFile":   "File created",
      "toast.renamed":       "Renamed",
      "undo.done":           "Undone",
      "undo.redone":         "Redone",
      "undo.none":           "Nothing to undo",
      "redo.none":           "Nothing to redo",
      "undo.blocked":        "Can't undo: \"{name}\" has changed or its place is taken",
      "redo.blocked":        "Can't redo: \"{name}\" has changed or its place is taken",
      "undo.partial":        "Partly undone: \"{name}\" could not go back",
      "ops.title":           "Operations",
      "ops.copy":            "Copying",
      "ops.move":            "Moving",
      "ops.trash":           "Moving to the Trash",
      "ops.fetch":           "Downloading from Drive",
      "hidden.n":            "{n} hidden",
      "hidden.show":         "Show hidden files",
      "hidden.hide":         "Hide hidden files",
      "hidden.on":           "Hidden: shown",
      "hidden.shown":        "Hidden files are shown",
      "hidden.hiddenNow":    "Hidden files are hidden",
      "view.own":            "Own view",
      "view.how":            "{l}, by {f} {d}",
      "view.body":           "«{name}» keeps its own view on this device: {how}. Its subfolders use it too, until they get their own.",
      "view.all":            "Use for all folders",
      "view.forget":         "Forget for this folder",
      "filter.title":        "Filter this folder",
      "filter.placeholder":  "Name or pattern, e.g. *.jpg; IMG_*",
      "filter.kind":         "Kind",
      "filter.all":          "All kinds",
      "filter.folder":       "Folders",
      "filter.image":        "Pictures",
      "filter.audio":        "Music and sound",
      "filter.video":        "Videos",
      "filter.doc":          "Documents",
      "filter.archive":      "Archives",
      "filter.other":        "Other",
      "filter.selectShown":  "Select shown",
      "filter.invert":       "Invert selection",
      "filter.close":        "Close the filter",
      "filter.count":        "{n} of {t}",
      "filter.of":           "filter, {t} in the folder",
      "kb.filter":           "Filter, select by pattern",
      "tabs.new":            "New tab",
      "tabs.close":          "Close tab",
      "tabs.openNew":        "Open in a new tab",
      "pane.title":          "Second folder",
      "pane.toggle":         "Second folder beside this one",
      "pane.up":             "Up one folder",
      "pane.close":          "Close the second folder",
      "pane.copyHere":       "Copy selection here",
      "pane.moveHere":       "Move selection here",
      "pane.openHere":       "Open beside",
      "kb.title":            "Keyboard shortcuts",
      "kb.move":             "Move between items",
      "kb.extend":           "Select a range",
      "kb.toggle":           "Add or remove from the selection",
      "kb.all":              "Select all",
      "kb.open":             "Open",
      "kb.clip":             "Copy, cut, paste here",
      "kb.trash":            "Move to the Trash",
      "kb.forever":          "Delete forever",
      "kb.undo":             "Undo, redo",
      "kb.up":               "Up one folder",
      "kb.backFwd":          "Back, forward",
      "kb.search":           "Search in this folder",
      "kb.newFolder":        "New folder",
      "kb.refresh":          "Reload the list",
      "kb.jump":             "Type a name to jump to it",
      "kb.esc":              "Close, leave Select mode",
      "view.columns":        "Columns view",
      "cols.pick":           "Pick a file or folder to see it here",
      "cols.more":           "… and {n} more",
      "cols.noPv":           "No preview for this kind of file",
      "fk.path":             "Type a folder path",
      "fk.tags":             "Tags of the selection",
      "fk.view":             "Next view (list, grid, columns)",
      "fk.where":            "Change the keys of Files in Settings › System › Keyboard shortcuts.",
      "path.label":          "Folder path",
      "path.missing":        "There is no folder at {p}",
      "side.swap":           "Swap the two sides",
      "side.same":           "The same folder on both sides",
      "side.sort":           "Sort this side",
      "kb.copiedN":          "{n} ready to paste (Ctrl+V)",
      "kb.cutN":             "{n} cut: Ctrl+V moves them here",
      "ops.rename":          "Renaming",
      "batch.menu":          "Rename all\u2026",
      "batch.title":         "Rename {n} items",
      "batch.mode":          "Change",
      "batch.replace":       "Replace text",
      "batch.add":           "Add text",
      "batch.number":        "Number them",
      "batch.case":          "Change case",
      "batch.date":          "Date",
      "batch.dateWhere":     "Put the date",
      "batch.dateStart":     "Before the name",
      "batch.dateOnly":      "Instead of the name",
      "batch.dateFmt":       "Format",
      "batch.dateTime":      "Date and time",
      "batch.dateDay":       "Date only",
      "batch.dateSrc":       "The date a photo was taken, else a date in its name, else the date it was changed (2026-12-19_134501). Folders keep their names.",
      "batch.dateReading":   "Reading dates\u2026 {n} of {m}",
      "batch.find":          "Find",
      "batch.with":          "Replace with",
      "batch.matchCase":     "Match case",
      "batch.text":          "Text",
      "batch.where":         "Where",
      "batch.atEnd":         "At the end",
      "batch.atStart":       "At the start",
      "batch.tpl":           "Name ({n} = number, {name} = old name)",
      "batch.tplDefault":    "{name} {n}",
      "batch.from":          "Start at",
      "batch.pad":           "Digits",
      "batch.caseKind":      "Case",
      "batch.lower":         "lowercase",
      "batch.upper":         "UPPERCASE",
      "batch.titleCase":     "Title Case",
      "batch.caseSame":      "As they are",
      "batch.tidyDash":      "Spaces to dashes",
      "batch.tidyAcc":       "No accents",
      "batch.tidyLatin":     "Greek to Greeklish",
      "batch.keepExt":       "Keep the extension (.jpg, .pdf\u2026)",
      "batch.bad":           "Name not allowed",
      "batch.dup":           "Same new name twice",
      "batch.taken":         "Name already in use",
      "batch.sum":           "{n} will be renamed",
      "batch.none":          "Nothing changes yet",
      "batch.fix":           "{n} names need a change first",
      "batch.fix1":          "One name needs a change first",
      "batch.go":            "Rename",
      "batch.done":          "{n} renamed",
      "batch.part":          "{n} of {m} renamed; the rest changed meanwhile and stayed",
      "ops.of":              "{i} of {n}",
      "ops.files":           "{n} files",
      "ops.running":         "{n} operations running",
      "ops.paused":          "paused",
      "ops.pause":           "Pause",
      "ops.resume":          "Resume",
      "ops.cancel":          "Cancel",
      "ops.doneLine":        "{what}: done",
      "ops.cancelledLine":   "{what}: cancelled",
      "ops.none":            "Nothing is running.",
      "act.info":            "Information",
      "info.close":          "Close the information",
      "info.many":           "{n} items selected",
      "info.kind":           "Kind",
      "info.folder":         "Folder",
      "info.file":           "File",
      "info.fileKind":       "{ext} file",
      "info.size":           "Size",
      "info.items":          "{n} items",
      "info.where":          "Location",
      "info.modified":       "Modified",
      "info.tags":           "Tags",
      "info.sync":           "Sync",
      "info.cloud":          "Only in the cloud (not on this device yet)",
      "info.fav":            "Favourite",
      "info.yes":            "Yes",
      "info.hash":           "Checksum",
      "info.compute":        "Compute",
      "info.hashing":        "Computing\u2026",
      "info.copy":           "Copy",
      "info.copied":         "Copied",
      "info.bigNote":        "Over 1 GB: checked in parts, it takes a while",
      "info.stop":           "Stop",
      "info.hashingPct":     "Computing\u2026 {p} %",
      "info.cmp":            "Compare with a checksum",
      "info.cmpPh":          "Paste a checksum to compare\u2026",
      "info.cmpUnknown":     "Not a checksum Files knows (MD5, SHA-1, SHA-256 or SHA-512)",
      "info.cmpSame":        "Matches ({a}): this is the same file",
      "info.cmpDiff":        "Does not match ({a}): this is not the same file",
      "toast.deleted":       "Deleted",
      "toast.deletedMulti":  "{n} items deleted",
      "toast.movedMulti":    "{n} items moved",
      "toast.copiedMulti":   "{n} items copied",
      "toast.movedSingle":   "Moved to \"{dst}\"",
      "toast.copiedSingle":  "Copied to \"{dst}\"",
      "toast.imported":      "Imported {n} file(s)",
      "toast.importFail":    "Import failed",
      "toast.skippedDupes":  "{n} skipped (kept both)",
      "toast.importPartial": "{n} imported, {m} failed",
      "toast.downloaded":    "Download started",
      "toast.downloadFail":  "Download failed",
      "toast.copiedClip":    "Copied to clipboard",
      "toast.clipFail":      "Clipboard unavailable",
      "toast.opFail":        "Operation failed",
      "toast.sameFolder":    "Destination is the same folder",
      "toast.intoItself":    "Can't move a folder into itself",
      "toast.fsMissing":     "The orOS file system is not available.",
      "status.loading": "Loading…",
      "status.items":   "{n} items",
      "status.oneItem": "1 item",
      "status.selItems":"{n} of {t} selected",
      "search.placeholder": "Search in this folder…",
      "search.clear":  "Clear search",
      "search.results": "Results",
      "search.none":   "No matches found",
      "search.where":  "in {path}",
      "recents.title": "Recent files",
      "recents.empty": "No recent activity yet",
      "status.justNow":    "just now",                      // #12 FIX: was Greek in EN
	  "ago.minutes": "{n}m ago",
      "ago.hours":   "{n}h ago",
      "ago.days":    "{n}d ago",
      "sort.name":         "Sort by name",
      "sort.size":         "Sort by size",
      "sort.date":         "Sort by date",
      "sort.asc":          "Ascending",
      "sort.desc":         "Descending",
      "storage.title":     "Storage",
      "storage.used":      "{n} KB used",
      "storage.calc":      "Calculating…",
      "col.name":          "Name",
      "col.size":          "Size",
      "col.date":          "Modified",
      "ui.hint":           "Tip",
      "sync.state.off":     "Disk sync unavailable",
      "sync.state.synced":  "Disk synced",
      "sync.state.pending": "Changes pending sync",
      "sync.waiting":       "{n} files waiting to upload",
      "sync.waitingOne":    "1 file waiting to upload",
      "sync.last":          "last sync {time}",
      "sync.listTitle":     "Waiting to upload",
      "sync.listHeld":      "big file: goes up once it stops changing",
      "sync.listNone":      "Nothing is waiting to go up.",
      "sync.listMore":      "and {n} more",
      "sync.now":           "Sync now",
      "sync.close":         "Close",
      "sync.conflictKept":  "A file was changed on two devices — both versions were kept",
      "disk.down":       "The disk is not available right now.",
      "disk.downHint":   "Nothing was changed. Reload orOS and try again.",
      "pv.unsaved":      "Unsaved changes — close again to discard them",
      "pv.notUtf8":      "This file is not UTF-8 text. Editing it here would damage it — download it instead.",
      "pv.title":        "Preview",
      "pv.openIn":       "Open in {app}",
      "pv.openWith":     "Open with…",
      "menu.openWith":   "Open with…",
      "menu.sendApp":    "Send to an app…",
      "menu.sendAlbum":  "Send photos to someone…",
      "album.none":      "No pictures in what you selected.",
      "pv.edit":         "Edit",
      "pv.previewMd":    "Live preview",
      "pv.editSource":   "Source",
      "pv.save":         "Save",
      "pv.saved":        "Saved",
      "pv.close":        "Close preview",
      "pv.editHint":     "Editing text file — changes apply directly to the virtual disk.",
      "pv.binary":       "Binary file — no text preview available.",
      "pv.imageFail":    "Image couldn't be loaded.",
      "pv.ai":           "Made with AI",
      "pv.aiTip":        "This picture says it was made or changed with AI (its IPTC or C2PA details).",
      "pv.text":         "Text",
      "pv.textTip":      "Copy text from this picture",
      "pv.textFail":     "Text recognition could not start. Try again when online.",
      "pv.notFound":     "File not found.",
      "pv.bigFile":      "File is too large to preview ({n} KB). Use Edit instead.",
      "vw.prev": "Previous",
      "vw.next": "Next",
      "vw.back10": "Back 10 seconds",
      "vw.fwd10": "Forward 10 seconds",
      "vw.speed": "Speed",
      "vw.normal": "Normal speed",
      "vw.shuffle": "Shuffle",
      "vw.repeat.off": "Repeat: off",
      "vw.repeat.all": "Repeat: the folder",
      "vw.repeat.one": "Repeat: this one",
      "vw.subs": "Subtitles",
      "vw.subsOff": "Subtitles off",
      "vw.subsAdd": "Add subtitles…",
      "vw.pip": "Picture in picture",
      "vw.full": "Full screen",
      "vw.list": "Songs in this folder",
      "vw.dock": "Playing in Files",
      "vw.dockOpen": "Show",
      "vw.stop": "Stop",
      "vw.cantVideo": "This browser can't play this video (its format or codec).",
      "vw.cantAudio": "This browser can't play this sound file (its format or codec).",
      "vw.cantRead": "This file couldn't be read.",
      "vw.copy": "Make a copy that plays",
      "vw.copyTip": "A new MP4 or WebM file next to this one; the original stays as it is.",
      "vw.copying": "Making a copy that plays…",
      "vw.cancel": "Cancel",
      "vw.copied": "Made “{name}”",
      "vw.copyFail": "orOS can't read this format either. Download it, or open it with another app.",
      "vw.copyStopped": "Stopped. Nothing was saved.",
      "vw.prevPic": "Previous picture",
      "vw.nextPic": "Next picture",
      "vw.zoomIn": "Zoom in (+)",
      "vw.zoomOut": "Zoom out (−)",
      "vw.fitTip": "Whole picture or actual size (double click)",
      "vw.rotL": "Turn left (Shift+R)",
      "vw.rotR": "Turn right (R). The file stays as it is.",
      "vw.details": "Details (I)",
      "vw.imgFail": "This picture couldn't be shown. Download it, or open it with another app.",
      "vw.imgBig": "This picture is too big to show here ({size}). Download it, or open it with another app.",
      "vw.imgHuge": "This picture has too many pixels to show here. Download it, or open it with another app.",
      "vw.iSize": "Size",
      "vw.iFile": "File",
      "vw.iType": "Type",
      "vw.iFolder": "Folder",
      "vw.iCamera": "Camera",
      "vw.iTaken": "Taken",
      "vw.iPlace": "Place",
      "dv.big": "This document is too big to show here ({size}). Download it, or open it with another app.",
      "dv.fail": "This document couldn't be shown. Download it, or open it with another app.",
      "dv.emptySheet": "This sheet is empty.",
      "dv.more": "Showing the first {rows} rows and {cols} columns. Open it in Spreadsheet for the rest.",
      "dv.noSlides": "This presentation has no slides.",
      "dv.slide": "Slide {n} of {of}",
      "dv.hidden": "hidden",
      "dv.chart": "Chart (not shown)",
      "dv.table": "Table (not shown)",
      "dv.diagram": "SmartArt (not shown)",
      "dv.media": "Video or sound (not shown)",
      "dv.object": "Embedded object (not shown)",
      "dv.source": "Source",
      "dv.asPage": "As a page",
      "dv.noWrap": "One line each",
      "arc.bad": "This archive can't be read: it is damaged, or of a kind orOS doesn't know.",
      "arc.locked": "This archive is locked with a password. orOS can't open it.",
      "arc.back": "Back to {name}",
      "arc.openTip": "Open in the Preview",
      "arc.extractOne": "Extract this file",
      "arc.extractedOne": "{name} is now next to the archive",
      "arc.extractFail": "The file couldn't be extracted",
      "card.type": "{ext} file",
      "card.plain": "File",
      "card.none": "orOS has no preview for this kind of file.",
      "card.book": "To read it in Library, put it on the orOS disk first.",
      "card.asText": "Open as text",
      "font.sample": "Ξεσκεπάζω την ψυχοφθόρα βδελυγμία. Grumpy wizards make toxic brew.",
      "font.fail": "This font can't be read.",
      "m3d.tris": "{n} triangles", "m3d.units": "units", "m3d.reset": "Whole model", "m3d.wire": "Wireframe",
      "m3d.hint": "Drag to turn, Shift+drag to move, wheel to zoom, double click for the whole model.",
      "m3d.hintTouch": "Drag to turn, pinch to zoom, two fingers to move, double tap for the whole model.",
      "m3d.label": "3D view of {f}. Arrow keys turn it, + and - zoom, 0 shows it whole.",
      "m3d.big": "This 3D file is too big to show here.", "m3d.many": "This model has too many triangles to show on this device.",
      "m3d.packed": "This glTF is compressed (Draco or meshopt), which the Preview can't read yet.",
      "m3d.side": "This model needs other files from its folder that aren't there.",
      "m3d.fail": "This 3D file can't be read.", "m3d.noGL": "This device can't draw 3D here (no WebGL).",
      "menu.open":     "Open / Enter folder",
      "menu.download": "Download",
      "menu.moveTo":   "Move to…",
      "menu.copyTo":  "Copy to…",
      "menu.toDropbox": "Send to Dropbox…",
      "menu.toDocs":    "Add to Archive",
      "menu.tags":      "Tags…",
      "tree.tags":      "Tags",
      "tag.empty":      "No files have this tag yet",
      "tag.emptyHint":  "Right-click a file, or select it and open the menu, then pick Tags….",
      "tree.smart":     "Smart folders",
      "smart.new":      "New smart folder",
      "smart.empty":    "Nothing fits this smart folder right now",
      "smart.emptyHint":"Edit it with the pencil next to its name in the tree.",
      "search.saveSmart": "Save as smart folder…",
      "menu.toComputer": "Send to This computer…",
      "menu.checksum": "Checksum\u2026",
      "menu.copyName": "Copy name",
      "menu.copyPath": "Copy path",
      "menu.copyContent": "Copy content",
      "menu.delete":   "Delete",
      "menu.rename":   "Rename",
      "dlg.deleteForeverTitle": "Delete forever",
      "tree.recent":   "Recent",
      "tree.favs":     "Favourites",
      "tree.trash":    "Trash",
      "tree.docs":     "Archive",
      "tree.photos":   "Photos",
      "tree.photosFail": "Photos could not be opened. Check the connection and try again.",
      "tree.dupes":    "Duplicates",
      "tree.dupesFail": "Duplicates could not be opened. Check the connection and try again.",
      "menu.dupes":    "Find duplicates here",
      "tree.space":    "Space",
      "tree.spaceFail": "Space could not be opened. Check the connection and try again.",
      "menu.space":    "What takes space here",
      "fav.add":       "Add to Favourites",
      "fav.remove":    "Remove from Favourites",
      "fav.added":     "Added to Favourites",
      "fav.removed":   "Removed from Favourites",
      "fav.missing":   "Not on this device yet. It may still be syncing.",
      "recent.empty":  "No recent files yet",
      "trash.note":    "Items in Trash are deleted for good after 30 days.",
      "trash.empty":   "Trash is empty",
      "trash.emptyAll":"Empty Trash",
      "trash.restore": "Restore",
      "trash.deleteForever": "Delete forever",
      "trash.moved":   "Moved to Trash",
      "trash.movedMulti": "{n} items moved to Trash",
      "trash.restored":"Restored",
      "trash.restoredAs": "Restored as \"{name}\"",
      "trash.restoredMulti": "{n} items restored",
      "trash.gone":    "Deleted forever",
      "trash.goneMulti": "{n} items deleted forever",
      "trash.emptied": "Trash emptied",
      "trash.notHere": "This item hasn't reached this device yet. Try again after sync.",
      "trash.from":    "from {path}",
      "trash.unknown": "original folder unknown",
      "trash.emptyConfirm": "Delete everything in Trash forever? This can't be undone.",
      "trash.foreverMsg":   "Delete \"{name}\" forever? This can't be undone.",
      "trash.foreverMulti": "Delete {n} items forever? This can't be undone.",
      "search.contents":      "Contents",
      "search.contentsTitle": "Also search inside files (text and PDF)",
      "search.scanning":      "Searching inside files… {n} of {t}",
      "search.walking":       "Searching… {n} items checked",
      "search.more":          "Show more ({n})",
      "search.matchCount":    "{n} matches",
      "search.skipped":       "{n} files were too big or unreadable and were skipped",
      "menu.zip":      "Compress to ZIP",
      "menu.extract":  "Extract here",
      "menu.aiArchive": "Save the AI chats as text files",
      "aia.working": "Reading the export…",
      "aia.writing": "Saving text files… {n} of {t}",
      "aia.done": "{n} text files saved in «{name}»",
      "aia.none": "No conversations, projects or memory from Claude, ChatGPT or Gemini were found in this file.",
      "aia.over": "Only the first {n} files were saved.",
      "aia.folder": "{name} (text)",
      "aia.untitled": "Untitled",
      "aia.you": "You",
      "aia.memory": "Memory",
      "aia.instructions": "Instructions",
      "menu.convert":  "Convert to orOS",
      "menu.convertAny": "Convert to another format…",
      "menu.pdfTools": "Open in Scanner & PDF",
      "menu.pdfCheck": "Check PDF",
      "menu.pdfSmall": "Make PDF smaller…",
      "menu.localTools": "Programs on this computer…",
      "lt.big": "Too big to send from here (over {mb} MB).",
      "lt.none": "No program on this computer works on these files.",
      "pdfq.title": "PDF check",
      "pdfq.checking": "Checking PDF {n}/{t}…",
      "pdfq.ok": "{name}: no problems found.",
      "pdfq.warn": "{name}: it opens, with warnings.",
      "pdfq.bad": "{name}: damaged. Programs may not open it, or show it wrongly.",
      "pdfq.locked": "{name}: locked with a password; it cannot be checked here.",
      "pdfq.big": "{name}: bigger than {mb} MB, not checked here.",
      "pdfq.fail": "{name}: could not be read.",
      "pdfq.version": "PDF {v}",
      "pdfq.pages": "pages: {n}",
      "pdfq.encrypted": "encrypted",
      "pdfq.linearized": "fast web view",
      "pdfq.note": "Checked on this device by qpdf. A damaged PDF can often be saved again from the program that made it; the Software Center's qpdf or Ghostscript can repair more.",
      "pdfq.smallTitle": "Make PDFs smaller ({n})",
      "pdfq.lossless": "Without any loss (the same pages, packed tighter)",
      "pdfq.pictures": "Smaller pictures too (photos as JPEG, quality 75)",
      "pdfq.smallNote": "New files “name (small).pdf” go next to the originals, which stay as they are. Text stays text and can still be searched.",
      "pdfq.go": "Make smaller",
      "pdfq.working": "Making PDFs smaller {n}/{t}…",
      "pdfq.saved": "{n} smaller: {a} → {b}.",
      "pdfq.same": "{n} were already as small as qpdf can make them.",
      "pdfq.lockedN": "{n} locked with a password were left.",
      "pdfq.failed": "{n} could not be changed (damaged, or bigger than {mb} MB).",
      "menu.transfer": "Send with Transfer…",
      "menu.phone": "Send to a phone (Bluetooth)",
      "menu.clean": "Remove hidden details",
      "menu.shrink": "Make smaller\u2026",
      "menu.sumsCheck": "Check the files it lists\u2026",
      "menu.sumsMake": "Make SHA256SUMS\u2026",
      "sums.checkTitle": "Checking the files of {name}",
      "sums.makeTitle": "SHA256SUMS for {name}",
      "sums.checking": "Checking {n} of {t}\u2026",
      "sums.making": "Reading {n} of {t}\u2026",
      "sums.missing": "{name}: not in this folder",
      "sums.differs": "{name}: different, the file changed or is damaged",
      "sums.skipped": "{name}: could not be read",
      "sums.result": "{ok} match, {bad} different, {gone} missing.",
      "sums.none": "No SHA-256 lines in this file.",
      "sums.empty": "There are no files to list here.",
      "sums.made": "{name} is ready, with {n} files.",
      "sums.stop": "Stop",
      "exp.menu": "Delete itself…",
      "exp.title": "Delete this file by itself",
      "exp.hint": "On every device, the first time orOS runs after this time. It is deleted for good, not put in the Trash.",
      "exp.in.1h": "In 1 hour",
      "exp.in.1d": "In 1 day",
      "exp.in.7d": "In 7 days",
      "exp.in.30d": "In 30 days",
      "exp.keep": "Keep it",
      "exp.set": "This file will delete itself",
      "exp.off": "This file stays",
      "exp.gone1": "A self-deleting file was deleted",
      "exp.goneN": "{n} self-deleting files were deleted",
      "exp.left.d": "Deletes itself in {n} d",
      "exp.left.h": "Deletes itself in {n} h",
      "exp.left.m": "Deletes itself in {n} min",
      "menu.meta": "Picture information\u2026",
      "meta.title1": "Picture information: {name}",
      "meta.titleN": "Picture information of {n} pictures",
      "meta.f.creator": "Creator",
      "meta.f.copyright": "Copyright",
      "meta.f.credit": "Credit",
      "meta.f.title": "Title",
      "meta.f.description": "Description",
      "meta.keep": "as each picture has it",
      "meta.creatorHint": "Several names: separate with ;",
      "meta.note1": "Written into the file, where photo programs and agencies read it. The picture itself does not change. An empty field removes it.",
      "meta.noteN": "Only the fields you fill in are written into each picture; the others stay as they are. The pictures themselves do not change.",
      "meta.ai": "This picture is marked as made with AI. The mark stays.",
      "meta.c2pa": "This picture carries Content Credentials (C2PA). Changing it would break their seal, so it stays as it is.",
      "meta.save": "Save in the file",
      "meta.working": "Picture information {n}/{t}\u2026",
      "meta.done": "Saved in {n} pictures.",
      "meta.same": "{n} already had it.",
      "meta.skipC2pa": "{n} with Content Credentials left as they are.",
      "meta.failed": "{n} could not be changed (only JPG, PNG and WebP up to {mb} MB).",
      "shrink.title": "Make {n} pictures smaller",
      "shrink.long": "Longest side",
      "shrink.l1280": "1280 px (messages)",
      "shrink.l1920": "1920 px (screens)",
      "shrink.l2560": "2560 px (large)",
      "shrink.lKeep": "Keep the size",
      "shrink.fmt": "Save as",
      "shrink.jpg": "JPG (photos)",
      "shrink.webp": "WebP (smaller)",
      "shrink.avif": "AVIF (smallest, newer programs)",
      "shrink.png": "PNG (drawings, no loss)",
      "shrink.q": "Quality (40\u201395)",
      "shrink.under": "Under (MB)",
      "shrink.underNone": "no limit",
      "shrink.strip": "Remove location and camera details",
      "shrink.folder": "Into a new folder \"Small\" (same names)",
      "shrink.note": "New files \u201cname (small).jpg\u201d go next to the originals, which stay as they are.",
      "shrink.noteOther": "New files go next to the originals, which stay as they are. WebP, AVIF and PNG keep no location or camera details.",
      "shrink.go": "Make smaller",
      "shrink.working": "Making pictures smaller\u2026 {n} of {t}",
      "shrink.done": "{n} made smaller: {a} \u2192 {b}.",
      "shrink.failed": "{n} could not be made smaller (not a picture this browser can open, or over {mb} MB).",
      "shrink.over": "{n} still over the size you asked for, at the smallest step.",
      "clean.title": "Hidden details removed",
      "clean.working": "Removing hidden details… {n} of {t}",
      "clean.saved": "Saved as “{name}”. The original is unchanged.",
      "clean.none": "“{name}”: nothing hidden was found.",
      "clean.fail": "“{name}” could not be cleaned.",
      "clean.encrypted": "“{name}” is password-protected; remove the password first.",
      "clean.big": "“{name}” is too large to clean here (over {mb} MB).",
      "clean.r.gps": "Location (GPS)",
      "clean.r.camera": "Camera and photo details (EXIF)",
      "clean.r.xmp": "Editing details (XMP)",
      "clean.r.iptc": "Captions and credits (IPTC)",
      "clean.r.comment": "A hidden comment",
      "clean.r.text": "Description, keywords, notes",
      "clean.r.time": "Time of the last change",
      "clean.r.people": "Author and last editor",
      "clean.r.dates": "Creation and change dates",
      "clean.r.app": "Program, company, template, printer",
      "clean.r.custom": "Custom properties",
      "clean.r.rsid": "Word editing-session codes",
      "clean.r.history": "Earlier saved versions inside the file",
      "clean.w.comments": "It still has comments, with their authors’ names. Remove them in the program you write with.",
      "clean.w.tracked": "It still has tracked changes, with names and times. Accept or reject them in the program you write with.",
      "clean.w.annots": "It still has notes or highlights, which can carry a name. Remove them in a PDF editor.",
      "clean.check": "Hidden details are only part of it. Read the content too: names, faces, places, what is visible in pictures, and words only one person would use.",
      "clean.ok": "Close",
      "zip.archive":   "Archive",
      "zip.working":   "Compressing… {n} of {t}",
      "zip.done":      "Created \"{name}\"",
      "zip.fail":      "The ZIP file couldn't be created",
      "zip.tooBig":    "Too much for one ZIP: up to {n} files and {mb} MB.",
      "zip.extracting":"Extracting… {n} of {t}",
      "zip.extracted": "Extracted {n} files into \"{name}\"",
      "zip.partial":   "{n} files couldn't be extracted",
      "zip.bad":       "This ZIP file can't be read.",
      "zip.big":       "This ZIP is too big to open here (up to {mb} MB).",
      "zip.entries":   "{n} files, {size} unpacked",
      "zip.extract":   "Extract",
      "zip.empty":     "There are no files to extract.",
      "zip.busy":      "Wait for the current ZIP job to finish.",
      "view.grid":     "Grid view",
      "view.list":     "List view",
      "sel.mode":      "Select",
      "sel.done":      "Done",
      "sel.all":       "Select all",
      "sel.count":     "{n} selected",
      "sel.one":       "1 selected",
      "sel.none":      "Tap items to select them",
      "err.reserved":  "This name is reserved for orOS (the Trash and Documents).",
      "name.newFolder": "New folder",
      "name.newFile":   "New file.txt",
	  "act.import": "Import files",
      "gi.device":     "From this device",
      "gi.drive":      "From Google Drive",
      "gi.photos":     "From Google Photos",
      "gi.titleDrive": "Import from Google Drive",
      "gi.titlePhotos":"Import from Google Photos",
      "gi.signin":     "Sign in to Google in the window that opened. orOS only reads what you pick, once, and lets go of the sign-in right after.",
      "gi.pickPhotos": "Signed in. Open Google Photos and pick the photos and videos to bring in.",
      "gi.openPhotos": "Open Google Photos",
      "gi.waitPhotos": "Waiting for your choice in Google Photos… Press Done there when you have picked.",
      "gi.pickDrive":  "Pick the files in Google Drive's window.",
      "gi.list":       "Reading what you picked…",
      "gi.get":        "Downloading {n} of {m}…",
      "gi.none":       "Nothing was picked.",
      "gi.nothingNew": "Nothing new: everything you picked is already in \"{f}\".",
      "gi.sum":        "{n} files, {s} in all, into \"{f}\".",
      "gi.dupSum":     "{n} already there (same name and size): left out.",
      "gi.skipSum":    "{n} not brought in:",
      "gi.why.big":    "too big (over {s})",
      "gi.why.total":  "over the {s} limit for one import",
      "gi.why.count":  "over {n} files for one import",
      "gi.why.fail":   "could not be downloaded",
      "gi.why.unsupported": "a Google file with nothing to download (folder, form, site or map)",
      "gi.why.notready": "Google is still processing this video",
      "gi.why.bad":    "unreadable answer from Google",
      "gi.dup":        "already there",
      "gi.go":         "Import {n}",
      "gi.close":      "Close",
      "gi.cancel":     "Cancel",
      "gi.writing":    "Saving {n} of {m}…",
      "gi.done":       "{n} files imported into \"{f}\"",
      "gi.doneFail":   "{n} imported, {m} could not be saved",
      "gi.undo":       "Undo",
      "gi.undone":     "Import undone",
      "gi.hintPhotos": "The Google Photos Picker API has to be turned on in the Google Cloud project of the app id in use. See Help.",
      "gi.hintDrive":  "The Google Drive API and the Google Picker API have to be turned on in the Google Cloud project of the app id in use. See Help.",
      "gi.noPicker":   "Google's file picker could not be loaded. Check the connection, or allow apis.google.com.",
      "gi.popup":      "The window was blocked. Allow pop-ups for orOS and press the button again."
    },
    el: {
      "aria.path": "Διαδρομή",
      "aria.folders": "Φάκελοι",
      "tree.root":    "Αρχεία",
      "tree.toggle":  "Εμφάνιση φακέλων",
      "nav.up":       "Μετάβαση στον γονικό φάκελο",
      "act.newFolder":"Νέος φάκελος",
      "act.newFile":  "Νέο αρχείο",
      "act.rename":   "Μετονομασία",
      "act.delete":   "Διαγραφή",
      "act.search":   "Αναζήτηση αρχείων και φακέλων",
      "act.more":     "Περισσότερες ενέργειες",
      "empty.title":  "Αυτός ο φάκελος είναι κενός",
      "empty.hint":   "Δημιούργησε αρχείο ή φάκελο με τα κουμπιά παραπάνω.",
      "dlg.createFolder": "Νέος φάκελος",
      "dlg.createFile":   "Νέο αρχείο",
      "dlg.rename":       "Μετονομασία",
      "dlg.nameLabel":    "Όνομα",
      "dlg.cancel":   "Άκυρο",
      "dlg.ok":       "Δημιουργία",
      "dlg.save":     "Αποθήκευση",
      "dlg.deleteTitle":    "Διαγραφή",
      "dlg.deleteConfirm":  "Μεταφορά στον Κάδο",
      "dlg.deleteFileMsg":   "Μεταφορά του «{name}» στον Κάδο; Η επαναφορά είναι δυνατή για 30 ημέρες.",
      "dlg.deleteFolderMsg": "Μεταφορά του «{name}» και όλων των περιεχομένων του στον Κάδο; Η επαναφορά είναι δυνατή για 30 ημέρες.",
      "dlg.deleteMultiMsg":  "Μεταφορά {n} επιλεγμένων στοιχείων στον Κάδο; Η επαναφορά είναι δυνατή για 30 ημέρες.",
      "dlg.inTitle":   "Προσθήκη στα Αρχεία",
      "dlg.inMsg":     "Να προστεθεί το «{name}» από τους Αυτοματισμούς του orOS στον φάκελο «{dir}»;",
      "dlg.inOk":      "Προσθήκη",
      "dlg.overwriteTitle": "Υπάρχει ήδη",
      "dlg.overwriteMsg":   "Το «{name}» υπάρχει ήδη σε αυτόν τον φάκελο. Να αντικατασταθεί;",
      "dlg.overwriteOk":    "Αντικατάσταση",
      "dlg.keepBoth":       "Διατήρηση και των δύο",
      "dlg.moveTitle":      "Μετακίνηση στοιχείων",
      "dlg.copyTitle":      "Αντιγραφή στοιχείων",
      "dlg.pickerLabel":    "Επίλεξε φάκελο προορισμού",
      "dlg.move":     "Μετακίνηση",
      "dlg.copy":     "Αντιγραφή",
      "err.required": "Δώσε ένα όνομα.",
      "err.chars":    "Το όνομα δεν μπορεί να περιέχει: / \\ : * ? \" < > |",
      "err.exists":   "Υπάρχει ήδη κάτι με αυτό το όνομα εδώ.",
      "err.nameTaken":"Υπάρχει ήδη αρχείο ή φάκελος με αυτό το όνομα στον προορισμό.",
      "err.readBin":  "Το αρχείο δεν μπόρεσε να διαβαστεί.",
      "toast.createdFolder": "Ο φάκελος δημιουργήθηκε",
      "toast.createdFile":   "Το αρχείο δημιουργήθηκε",
      "toast.renamed":       "Έγινε μετονομασία",
      "undo.done":           "Αναιρέθηκε",
      "undo.redone":         "Έγινε ξανά",
      "undo.none":           "Δεν υπάρχει κάτι για αναίρεση",
      "redo.none":           "Δεν υπάρχει κάτι για επανάληψη",
      "undo.blocked":        "Δεν γίνεται αναίρεση: το «{name}» άλλαξε ή η θέση του είναι πιασμένη",
      "redo.blocked":        "Δεν γίνεται επανάληψη: το «{name}» άλλαξε ή η θέση του είναι πιασμένη",
      "undo.partial":        "Αναιρέθηκε εν μέρει: το «{name}» δεν μπόρεσε να γυρίσει",
      "ops.title":           "Εργασίες",
      "ops.copy":            "Αντιγραφή",
      "ops.move":            "Μετακίνηση",
      "ops.trash":           "Μεταφορά στον Κάδο",
      "ops.fetch":           "Λήψη από το Drive",
      "hidden.n":            "{n} κρυφά",
      "hidden.show":         "Εμφάνιση κρυφών αρχείων",
      "hidden.hide":         "Απόκρυψη κρυφών αρχείων",
      "hidden.on":           "Κρυφά: ορατά",
      "hidden.shown":        "Τα κρυφά αρχεία φαίνονται",
      "hidden.hiddenNow":    "Τα κρυφά αρχεία κρύφτηκαν",
      "view.own":            "Δική του προβολή",
      "view.how":            "{l}, κατά {f} {d}",
      "view.body":           "Το «{name}» κρατά δική του προβολή σε αυτή τη συσκευή: {how}. Την παίρνουν και οι υποφάκελοί του, μέχρι να αποκτήσουν δική τους.",
      "view.all":            "Για όλους τους φακέλους",
      "view.forget":         "Ξέχασέ την για αυτόν τον φάκελο",
      "filter.title":        "Φίλτρο σε αυτόν τον φάκελο",
      "filter.placeholder":  "Όνομα ή μοτίβο, π.χ. *.jpg; IMG_*",
      "filter.kind":         "Είδος",
      "filter.all":          "Όλα τα είδη",
      "filter.folder":       "Φάκελοι",
      "filter.image":        "Εικόνες",
      "filter.audio":        "Μουσική και ήχος",
      "filter.video":        "Βίντεο",
      "filter.doc":          "Έγγραφα",
      "filter.archive":      "Συμπιεσμένα",
      "filter.other":        "Άλλα",
      "filter.selectShown":  "Επιλογή εμφανιζόμενων",
      "filter.invert":       "Αντιστροφή επιλογής",
      "filter.close":        "Κλείσιμο φίλτρου",
      "filter.count":        "{n} από {t}",
      "filter.of":           "φίλτρο, {t} στον φάκελο",
      "kb.filter":           "Φίλτρο, επιλογή με μοτίβο",
      "tabs.new":            "Νέα καρτέλα",
      "tabs.close":          "Κλείσιμο καρτέλας",
      "tabs.openNew":        "Άνοιγμα σε νέα καρτέλα",
      "pane.title":          "Δεύτερος φάκελος",
      "pane.toggle":         "Δεύτερος φάκελος δίπλα σε αυτόν",
      "pane.up":             "Ένας φάκελος πάνω",
      "pane.close":          "Κλείσιμο του δεύτερου φακέλου",
      "pane.copyHere":       "Αντιγραφή επιλογής εδώ",
      "pane.moveHere":       "Μεταφορά επιλογής εδώ",
      "pane.openHere":       "Άνοιγμα δίπλα",
      "kb.title":            "Συντομεύσεις πληκτρολογίου",
      "kb.move":             "Μετακίνηση ανάμεσα στα στοιχεία",
      "kb.extend":           "Επιλογή περιοχής",
      "kb.toggle":           "Προσθήκη ή αφαίρεση από την επιλογή",
      "kb.all":              "Επιλογή όλων",
      "kb.open":             "Άνοιγμα",
      "kb.clip":             "Αντιγραφή, αποκοπή, επικόλληση εδώ",
      "kb.trash":            "Μεταφορά στον Κάδο",
      "kb.forever":          "Οριστική διαγραφή",
      "kb.undo":             "Αναίρεση, επανάληψη",
      "kb.up":               "Ένας φάκελος πάνω",
      "kb.backFwd":          "Πίσω, μπροστά",
      "kb.search":           "Αναζήτηση σε αυτόν τον φάκελο",
      "kb.newFolder":        "Νέος φάκελος",
      "kb.refresh":          "Ανανέωση της λίστας",
      "kb.jump":             "Γράψε ένα όνομα για να πας σε αυτό",
      "kb.esc":              "Κλείσιμο, έξοδος από την Επιλογή",
      "view.columns":        "Προβολή στηλών",
      "cols.pick":           "Διάλεξε ένα αρχείο ή φάκελο για να το δεις εδώ",
      "cols.more":           "… και {n} ακόμη",
      "cols.noPv":           "Δεν υπάρχει προεπισκόπηση για αυτό το είδος αρχείου",
      "fk.path":             "Γράψε τη διαδρομή φακέλου",
      "fk.tags":             "Ετικέτες της επιλογής",
      "fk.view":             "Επόμενη προβολή (λίστα, πλέγμα, στήλες)",
      "fk.where":            "Άλλαξε τα πλήκτρα των Αρχείων στις Ρυθμίσεις › Σύστημα › Συντομεύσεις πληκτρολογίου.",
      "path.label":          "Διαδρομή φακέλου",
      "path.missing":        "Δεν υπάρχει φάκελος στο {p}",
      "side.swap":           "Αντάλλαξε τις δύο πλευρές",
      "side.same":           "Ο ίδιος φάκελος και στις δύο πλευρές",
      "side.sort":           "Ταξινόμηση αυτής της πλευράς",
      "kb.copiedN":          "{n} έτοιμα για επικόλληση (Ctrl+V)",
      "kb.cutN":             "Αποκοπή {n}: το Ctrl+V τα μεταφέρει εδώ",
      "ops.rename":          "Μετονομασία",
      "batch.menu":          "Μετονομασία όλων\u2026",
      "batch.title":         "Μετονομασία {n} στοιχείων",
      "batch.mode":          "Αλλαγή",
      "batch.replace":       "Αντικατάσταση κειμένου",
      "batch.add":           "Προσθήκη κειμένου",
      "batch.number":        "Αρίθμηση",
      "batch.case":          "Πεζά/κεφαλαία",
      "batch.date":          "Ημερομηνία",
      "batch.dateWhere":     "Η ημερομηνία μπαίνει",
      "batch.dateStart":     "Πριν το όνομα",
      "batch.dateOnly":      "Αντί για το όνομα",
      "batch.dateFmt":       "Μορφή",
      "batch.dateTime":      "Μέρα και ώρα",
      "batch.dateDay":       "Μόνο μέρα",
      "batch.dateSrc":       "Η μέρα λήψης της φωτογραφίας, αλλιώς μια ημερομηνία στο όνομά της, αλλιώς η μέρα που άλλαξε (2026-12-19_134501). Οι φάκελοι κρατούν το όνομά τους.",
      "batch.dateReading":   "Διαβάζονται οι ημερομηνίες\u2026 {n} από {m}",
      "batch.find":          "Εύρεση",
      "batch.with":          "Αντικατάσταση με",
      "batch.matchCase":     "Ταίριασμα πεζών/κεφαλαίων",
      "batch.text":          "Κείμενο",
      "batch.where":         "Πού",
      "batch.atEnd":         "Στο τέλος",
      "batch.atStart":       "Στην αρχή",
      "batch.tpl":           "Όνομα ({n} = αριθμός, {name} = παλιό όνομα)",
      "batch.tplDefault":    "{name} {n}",
      "batch.from":          "Αρχή από",
      "batch.pad":           "Ψηφία",
      "batch.caseKind":      "Γράμματα",
      "batch.lower":         "πεζά",
      "batch.upper":         "ΚΕΦΑΛΑΙΑ",
      "batch.titleCase":     "Πρώτο Κεφαλαίο",
      "batch.caseSame":      "Όπως είναι",
      "batch.tidyDash":      "Κενά σε παύλες",
      "batch.tidyAcc":       "Χωρίς τόνους",
      "batch.tidyLatin":     "Ελληνικά σε greeklish",
      "batch.keepExt":       "Να μείνει η κατάληξη (.jpg, .pdf\u2026)",
      "batch.bad":           "Μη επιτρεπτό όνομα",
      "batch.dup":           "Ίδιο νέο όνομα δύο φορές",
      "batch.taken":         "Το όνομα υπάρχει ήδη",
      "batch.sum":           "Θα μετονομαστούν {n}",
      "batch.none":          "Τίποτα δεν αλλάζει ακόμα",
      "batch.fix":           "{n} ονόματα θέλουν πρώτα αλλαγή",
      "batch.fix1":          "Ένα όνομα θέλει πρώτα αλλαγή",
      "batch.go":            "Μετονομασία",
      "batch.done":          "Μετονομάστηκαν {n}",
      "batch.part":          "Μετονομάστηκαν {n} από {m}· τα υπόλοιπα άλλαξαν στο μεταξύ και έμειναν",
      "ops.of":              "{i} από {n}",
      "ops.files":           "{n} αρχεία",
      "ops.running":         "{n} εργασίες σε εξέλιξη",
      "ops.paused":          "σε παύση",
      "ops.pause":           "Παύση",
      "ops.resume":          "Συνέχεια",
      "ops.cancel":          "Ακύρωση",
      "ops.doneLine":        "{what}: ολοκληρώθηκε",
      "ops.cancelledLine":   "{what}: ακυρώθηκε",
      "ops.none":            "Δεν τρέχει τίποτα.",
      "act.info":            "Πληροφορίες",
      "info.close":          "Κλείσιμο πληροφοριών",
      "info.many":           "{n} επιλεγμένα στοιχεία",
      "info.kind":           "Είδος",
      "info.folder":         "Φάκελος",
      "info.file":           "Αρχείο",
      "info.fileKind":       "Αρχείο {ext}",
      "info.size":           "Μέγεθος",
      "info.items":          "{n} στοιχεία",
      "info.where":          "Θέση",
      "info.modified":       "Τροποποίηση",
      "info.tags":           "Ετικέτες",
      "info.sync":           "Συγχρονισμός",
      "info.cloud":          "Μόνο στο cloud (δεν έχει κατέβει σε αυτή τη συσκευή)",
      "info.fav":            "Αγαπημένο",
      "info.yes":            "Ναι",
      "info.hash":           "Checksum",
      "info.compute":        "Υπολογισμός",
      "info.hashing":        "Υπολογίζεται\u2026",
      "info.copy":           "Αντιγραφή",
      "info.copied":         "Αντιγράφηκε",
      "info.bigNote":        "Πάνω από 1 GB: ελέγχεται σε κομμάτια, θέλει λίγη ώρα",
      "info.stop":           "Διακοπή",
      "info.hashingPct":     "Υπολογίζεται\u2026 {p} %",
      "info.cmp":            "Σύγκριση με checksum",
      "info.cmpPh":          "Επικόλλησε checksum για σύγκριση\u2026",
      "info.cmpUnknown":     "Δεν είναι checksum που ξέρουν τα Αρχεία (MD5, SHA-1, SHA-256 ή SHA-512)",
      "info.cmpSame":        "Ταιριάζει ({a}): είναι το ίδιο αρχείο",
      "info.cmpDiff":        "Δεν ταιριάζει ({a}): δεν είναι το ίδιο αρχείο",
      "toast.deleted":       "Διαγράφηκε",
      "toast.deletedMulti":  "Διαγράφηκαν {n} στοιχεία",
      "toast.movedMulti":    "Μετακινήθηκαν {n} στοιχεία",
      "toast.copiedMulti":   "Αντιγράφηκαν {n} στοιχεία",
      "toast.movedSingle":   "Μετακινήθηκε στο «{dst}»",
      "toast.copiedSingle":  "Αντιγράφηκε στο «{dst}»",
      "toast.imported":      "Εισήχθησαν {n} αρχεία",
      "toast.importFail":    "Η εισαγωγή απέτυχε",
      "toast.skippedDupes":  "{n} παραλείφθηκαν (διατηρήθηκαν και τα δύο)",
      "toast.importPartial": "{n} εισήχθησαν, {m} απέτυχαν",
      "toast.downloaded":    "Ξεκίνησε η λήψη",
      "toast.downloadFail":  "Η λήψη απέτυχε",
      "toast.copiedClip":    "Αντιγράφηκε στο πρόχειρο",
      "toast.clipFail":      "Το πρόχειρο δεν είναι διαθέσιμο",
      "toast.opFail":        "Η ενέργεια απέτυχε",
      "toast.sameFolder":    "Ο προορισμός είναι ο ίδιος φάκελος",
      "toast.intoItself":    "Ένας φάκελος δεν μετακινείται μέσα στον εαυτό του",
      "toast.fsMissing":     "Το σύστημα αρχείων του orOS δεν είναι διαθέσιμο.",
      "status.loading": "Φόρτωση…",
      "status.items":   "{n} στοιχεία",
      "status.oneItem": "1 στοιχείο",
      "status.selItems":"{n} από {t} επιλεγμένα",
      "search.placeholder": "Αναζήτηση σε αυτόν τον φάκελο…",
      "search.clear":  "Καθαρισμός αναζήτησης",
      "search.results": "Αποτελέσματα",
      "search.none":   "Δεν βρέθηκαν αντιστοιχίσεις",
      "search.where":  "στο {path}",
      "recents.title": "Πρόσφατα αρχεία",
      "recents.empty": "Καμία πρόσφατη δραστηριότητα ακόμα",
      "status.justNow":  "μόλις τώρα",
	  "ago.minutes": "πριν {n}λ",
      "ago.hours":   "πριν {n}ω",
      "ago.days":    "πριν {n}μ",
      "sort.name":         "Ταξινόμηση κατά όνομα",
      "sort.size":         "Ταξινόμηση κατά μέγεθος",
      "sort.date":         "Ταξινόμηση κατά ημερομηνία",
      "sort.asc":          "Αύξουσα",
      "sort.desc":         "Φθίνουσα",
      "storage.title":     "Χώρος δίσκου",
      "storage.used":      "Χρησιμοποιούνται {n} KB",
      "storage.calc":      "Υπολογισμός…",
      "col.name":          "Όνομα",
      "col.size":          "Μέγεθος",
      "col.date":          "Τροποποίηση",
      "ui.hint":           "Συμβουλή",
      "sync.state.off":     "Ο συγχρονισμός δίσκου δεν είναι διαθέσιμος",
      "sync.state.synced":  "Ο δίσκος συγχρονίστηκε",
      "sync.state.pending": "Αλλαγές σε αναμονή συγχρονισμού",
      "sync.waiting":       "{n} αρχεία περιμένουν να ανέβουν",
      "sync.waitingOne":    "1 αρχείο περιμένει να ανέβει",
      "sync.last":          "τελευταίος συγχρονισμός {time}",
      "sync.listTitle":     "Περιμένουν να ανέβουν",
      "sync.listHeld":      "μεγάλο αρχείο: ανεβαίνει όταν σταματήσει να αλλάζει",
      "sync.listNone":      "Δεν περιμένει τίποτα να ανέβει.",
      "sync.listMore":      "και άλλα {n}",
      "sync.now":           "Συγχρονισμός τώρα",
      "sync.close":         "Κλείσιμο",
      "sync.conflictKept":  "Ένα αρχείο άλλαξε σε δύο συσκευές — κρατήθηκαν και οι δύο εκδοχές",
      "disk.down":       "Ο δίσκος δεν είναι διαθέσιμος αυτή τη στιγμή.",
      "disk.downHint":   "Δεν άλλαξε τίποτα. Φόρτωσε ξανά το orOS και δοκίμασε πάλι.",
      "pv.unsaved":      "Υπάρχουν μη αποθηκευμένες αλλαγές — κλείσε ξανά για απόρριψη",
      "pv.notUtf8":      "Το αρχείο δεν είναι κείμενο UTF-8. Η επεξεργασία εδώ θα το αλλοίωνε — κατέβασέ το.",
      "pv.title":        "Προεπισκόπηση",
      "pv.openIn":       "Άνοιγμα στο {app}",
      "pv.openWith":     "Άνοιγμα με…",
      "menu.openWith":   "Άνοιγμα με…",
      "menu.sendApp":    "Στείλε σε εφαρμογή…",
      "menu.sendAlbum":  "Στείλε φωτογραφίες σε κάποιον…",
      "album.none":      "Δεν υπάρχουν εικόνες σε ό,τι επέλεξες.",
      "pv.edit":         "Επεξεργασία",
      "pv.previewMd":    "Ζωντανή προεπισκόπηση",
      "pv.editSource":   "Πηγή",
      "pv.save":         "Αποθήκευση",
      "pv.saved":        "Αποθηκεύτηκε",
      "pv.close":        "Κλείσιμο προεπισκόπησης",
      "pv.editHint":     "Επεξεργασία αρχείου κειμένου — οι αλλαγές γράφονται απευθείας στον εικονικό δίσκο.",
      "pv.binary":       "Δυαδικό αρχείο — δεν υπάρχει προεπισκόπηση κειμένου.",
      "pv.imageFail":    "Η εικόνα δεν φορτώθηκε.",
      "pv.ai":           "Φτιαγμένη με AI",
      "pv.aiTip":        "Η εικόνα δηλώνει ότι φτιάχτηκε ή άλλαξε με AI (στα στοιχεία IPTC ή C2PA της).",
      "pv.text":         "Κείμενο",
      "pv.textTip":      "Αντιγραφή κειμένου από αυτή την εικόνα",
      "pv.textFail":     "Η αναγνώριση κειμένου δεν ξεκίνησε. Δοκίμασε ξανά με σύνδεση.",
      "pv.notFound":     "Το αρχείο δεν βρέθηκε.",
      "pv.bigFile":      "Το αρχείο είναι πολύ μεγάλο για προεπισκόπηση ({n} KB). Χρησιμοποίησε την Επεξεργασία.",
      "vw.prev": "Προηγούμενο",
      "vw.next": "Επόμενο",
      "vw.back10": "Πίσω 10 δευτερόλεπτα",
      "vw.fwd10": "Μπροστά 10 δευτερόλεπτα",
      "vw.speed": "Ταχύτητα",
      "vw.normal": "Κανονική ταχύτητα",
      "vw.shuffle": "Τυχαία σειρά",
      "vw.repeat.off": "Επανάληψη: όχι",
      "vw.repeat.all": "Επανάληψη: ο φάκελος",
      "vw.repeat.one": "Επανάληψη: αυτό",
      "vw.subs": "Υπότιτλοι",
      "vw.subsOff": "Χωρίς υπότιτλους",
      "vw.subsAdd": "Προσθήκη υπότιτλων…",
      "vw.pip": "Εικόνα σε εικόνα",
      "vw.full": "Πλήρης οθόνη",
      "vw.list": "Τραγούδια σε αυτόν τον φάκελο",
      "vw.dock": "Παίζει στα Αρχεία",
      "vw.dockOpen": "Εμφάνιση",
      "vw.stop": "Διακοπή",
      "vw.cantVideo": "Ο browser δεν μπορεί να παίξει αυτό το βίντεο (μορφή ή codec).",
      "vw.cantAudio": "Ο browser δεν μπορεί να παίξει αυτό το αρχείο ήχου (μορφή ή codec).",
      "vw.cantRead": "Το αρχείο δεν διαβάστηκε.",
      "vw.copy": "Φτιάξε αντίγραφο που παίζει",
      "vw.copyTip": "Νέο αρχείο MP4 ή WebM δίπλα σε αυτό· το πρωτότυπο μένει όπως είναι.",
      "vw.copying": "Φτιάχνω αντίγραφο που παίζει…",
      "vw.cancel": "Άκυρο",
      "vw.copied": "Δημιουργήθηκε το «{name}»",
      "vw.copyFail": "Ούτε το orOS διαβάζει αυτή τη μορφή. Κατέβασέ το ή άνοιξέ το με άλλη εφαρμογή.",
      "vw.copyStopped": "Σταμάτησε. Δεν αποθηκεύτηκε τίποτα.",
      "vw.prevPic": "Προηγούμενη εικόνα",
      "vw.nextPic": "Επόμενη εικόνα",
      "vw.zoomIn": "Μεγέθυνση (+)",
      "vw.zoomOut": "Σμίκρυνση (−)",
      "vw.fitTip": "Ολόκληρη η εικόνα ή πραγματικό μέγεθος (διπλό κλικ)",
      "vw.rotL": "Στροφή αριστερά (Shift+R)",
      "vw.rotR": "Στροφή δεξιά (R). Το αρχείο μένει όπως είναι.",
      "vw.details": "Στοιχεία (I)",
      "vw.imgFail": "Αυτή η εικόνα δεν εμφανίζεται. Κατέβασέ τη ή άνοιξέ τη με άλλη εφαρμογή.",
      "vw.imgBig": "Η εικόνα είναι πολύ μεγάλη για προβολή εδώ ({size}). Κατέβασέ τη ή άνοιξέ τη με άλλη εφαρμογή.",
      "vw.imgHuge": "Η εικόνα έχει πάρα πολλά pixel για προβολή εδώ. Κατέβασέ τη ή άνοιξέ τη με άλλη εφαρμογή.",
      "vw.iSize": "Διαστάσεις",
      "vw.iFile": "Αρχείο",
      "vw.iType": "Τύπος",
      "vw.iFolder": "Φάκελος",
      "vw.iCamera": "Κάμερα",
      "vw.iTaken": "Λήψη",
      "vw.iPlace": "Τοποθεσία",
      "dv.big": "Το έγγραφο είναι πολύ μεγάλο για προβολή εδώ ({size}). Κατέβασέ το ή άνοιξέ το με άλλη εφαρμογή.",
      "dv.fail": "Αυτό το έγγραφο δεν εμφανίζεται. Κατέβασέ το ή άνοιξέ το με άλλη εφαρμογή.",
      "dv.emptySheet": "Αυτό το φύλλο είναι κενό.",
      "dv.more": "Φαίνονται οι πρώτες {rows} γραμμές και {cols} στήλες. Άνοιξέ το στα Υπολογιστικά φύλλα για τις υπόλοιπες.",
      "dv.noSlides": "Αυτή η παρουσίαση δεν έχει διαφάνειες.",
      "dv.slide": "Διαφάνεια {n} από {of}",
      "dv.hidden": "κρυφή",
      "dv.chart": "Γράφημα (δεν εμφανίζεται)",
      "dv.table": "Πίνακας (δεν εμφανίζεται)",
      "dv.diagram": "SmartArt (δεν εμφανίζεται)",
      "dv.media": "Βίντεο ή ήχος (δεν εμφανίζεται)",
      "dv.object": "Ενσωματωμένο αντικείμενο (δεν εμφανίζεται)",
      "dv.source": "Κώδικας",
      "dv.asPage": "Ως σελίδα",
      "dv.noWrap": "Μία γραμμή η καθεμία",
      "arc.bad": "Αυτό το συμπιεσμένο αρχείο δεν διαβάζεται: είναι χαλασμένο ή είδος που δεν γνωρίζει το orOS.",
      "arc.locked": "Αυτό το συμπιεσμένο αρχείο έχει κωδικό. Το orOS δεν μπορεί να το ανοίξει.",
      "arc.back": "Πίσω στο {name}",
      "arc.openTip": "Άνοιγμα στην Προβολή",
      "arc.extractOne": "Αποσυμπίεση αυτού του αρχείου",
      "arc.extractedOne": "Το {name} είναι τώρα δίπλα στο συμπιεσμένο",
      "arc.extractFail": "Το αρχείο δεν αποσυμπιέστηκε",
      "card.type": "Αρχείο {ext}",
      "card.plain": "Αρχείο",
      "card.none": "Το orOS δεν έχει προβολή για αυτό το είδος αρχείου.",
      "card.book": "Για να το διαβάσεις στη Βιβλιοθήκη, βάλ’ το πρώτα στον δίσκο του orOS.",
      "card.asText": "Άνοιγμα ως κείμενο",
      "font.sample": "Ξεσκεπάζω την ψυχοφθόρα βδελυγμία. Grumpy wizards make toxic brew.",
      "font.fail": "Αυτή η γραμματοσειρά δεν διαβάζεται.",
      "m3d.tris": "{n} τρίγωνα", "m3d.units": "μονάδες", "m3d.reset": "Όλο το μοντέλο", "m3d.wire": "Σκελετός",
      "m3d.hint": "Σύρε για να το γυρίσεις, Shift+σύρσιμο για μετακίνηση, ροδέλα για ζουμ, διπλό κλικ για όλο το μοντέλο.",
      "m3d.hintTouch": "Σύρε για να το γυρίσεις, τσίμπημα για ζουμ, δύο δάχτυλα για μετακίνηση, διπλό πάτημα για όλο το μοντέλο.",
      "m3d.label": "Προβολή 3D του {f}. Τα βελάκια το γυρίζουν, τα + και - κάνουν ζουμ, το 0 το δείχνει ολόκληρο.",
      "m3d.big": "Αυτό το αρχείο 3D είναι πολύ μεγάλο για προβολή εδώ.", "m3d.many": "Αυτό το μοντέλο έχει πάρα πολλά τρίγωνα για αυτή τη συσκευή.",
      "m3d.packed": "Αυτό το glTF είναι συμπιεσμένο (Draco ή meshopt) και η Προβολή δεν το διαβάζει ακόμη.",
      "m3d.side": "Αυτό το μοντέλο χρειάζεται κι άλλα αρχεία από τον φάκελό του που δεν υπάρχουν.",
      "m3d.fail": "Αυτό το αρχείο 3D δεν διαβάζεται.", "m3d.noGL": "Αυτή η συσκευή δεν μπορεί να σχεδιάσει 3D εδώ (χωρίς WebGL).",
      "menu.open":     "Άνοιγμα / είσοδος στον φάκελο",
      "menu.download": "Λήψη",
      "menu.moveTo":   "Μετακίνηση σε…",
      "menu.copyTo":   "Αντιγραφή σε…",
      "menu.toDropbox": "Αποστολή στο Dropbox…",
      "menu.toDocs":    "Προσθήκη στην Αρχειοθήκη",
      "menu.tags":      "Ετικέτες…",
      "tree.tags":      "Ετικέτες",
      "tag.empty":      "Κανένα αρχείο δεν έχει ακόμα αυτή την ετικέτα",
      "tag.emptyHint":  "Κάνε δεξί κλικ σε ένα αρχείο, ή επίλεξέ το και άνοιξε το μενού, και διάλεξε Ετικέτες….",
      "tree.smart":     "Έξυπνοι φάκελοι",
      "smart.new":      "Νέος έξυπνος φάκελος",
      "smart.empty":    "Τίποτα δεν ταιριάζει σε αυτόν τον έξυπνο φάκελο αυτή τη στιγμή",
      "smart.emptyHint":"Άλλαξέ τον με το μολύβι δίπλα στο όνομά του στο δέντρο.",
      "search.saveSmart": "Αποθήκευση ως έξυπνος φάκελος…",
      "menu.toComputer": "Αποστολή σε αυτόν τον υπολογιστή…",
      "menu.checksum": "Checksum\u2026",
      "menu.copyName": "Αντιγραφή ονόματος",
      "menu.copyPath": "Αντιγραφή διαδρομής",
      "menu.copyContent": "Αντιγραφή περιεχομένου",
      "menu.delete":   "Διαγραφή",
      "menu.rename":   "Μετονομασία",
      "dlg.deleteForeverTitle": "Οριστική διαγραφή",
      "tree.recent":   "Πρόσφατα",
      "tree.favs":     "Αγαπημένα",
      "tree.trash":    "Κάδος",
      "tree.docs":     "Αρχειοθήκη",
      "tree.photos":   "Φωτογραφίες",
      "tree.photosFail": "Οι Φωτογραφίες δεν άνοιξαν. Έλεγξε τη σύνδεση και δοκίμασε ξανά.",
      "tree.dupes":    "Διπλότυπα",
      "tree.dupesFail": "Τα Διπλότυπα δεν άνοιξαν. Έλεγξε τη σύνδεση και δοκίμασε ξανά.",
      "menu.dupes":    "Εύρεση διπλότυπων εδώ",
      "tree.space":    "Χώρος",
      "tree.spaceFail": "Ο Χώρος δεν άνοιξε. Έλεγξε τη σύνδεση και δοκίμασε ξανά.",
      "menu.space":    "Τι πιάνει χώρο εδώ",
      "fav.add":       "Προσθήκη στα Αγαπημένα",
      "fav.remove":    "Αφαίρεση από τα Αγαπημένα",
      "fav.added":     "Προστέθηκε στα Αγαπημένα",
      "fav.removed":   "Αφαιρέθηκε από τα Αγαπημένα",
      "fav.missing":   "Δεν έχει έρθει ακόμα σε αυτή τη συσκευή. Ίσως συγχρονίζεται ακόμα.",
      "recent.empty":  "Δεν υπάρχουν ακόμα πρόσφατα αρχεία",
      "trash.note":    "Ό,τι μπαίνει στον Κάδο διαγράφεται οριστικά μετά από 30 ημέρες.",
      "trash.empty":   "Ο Κάδος είναι άδειος",
      "trash.emptyAll":"Άδειασμα Κάδου",
      "trash.restore": "Επαναφορά",
      "trash.deleteForever": "Οριστική διαγραφή",
      "trash.moved":   "Μεταφέρθηκε στον Κάδο",
      "trash.movedMulti": "Μεταφέρθηκαν {n} στοιχεία στον Κάδο",
      "trash.restored":"Έγινε επαναφορά",
      "trash.restoredAs": "Έγινε επαναφορά ως «{name}»",
      "trash.restoredMulti": "Έγινε επαναφορά {n} στοιχείων",
      "trash.gone":    "Διαγράφηκε οριστικά",
      "trash.goneMulti": "Διαγράφηκαν οριστικά {n} στοιχεία",
      "trash.emptied": "Ο Κάδος άδειασε",
      "trash.notHere": "Αυτό το στοιχείο δεν έχει φτάσει ακόμα σε αυτή τη συσκευή. Δοκίμασε ξανά μετά τον συγχρονισμό.",
      "trash.from":    "από {path}",
      "trash.unknown": "άγνωστος αρχικός φάκελος",
      "trash.emptyConfirm": "Να διαγραφούν οριστικά όλα όσα είναι στον Κάδο; Δεν αναιρείται.",
      "trash.foreverMsg":   "Οριστική διαγραφή του «{name}»; Δεν αναιρείται.",
      "trash.foreverMulti": "Οριστική διαγραφή {n} στοιχείων; Δεν αναιρείται.",
      "search.contents":      "Περιεχόμενο",
      "search.contentsTitle": "Αναζήτηση και μέσα στα αρχεία (κείμενο και PDF)",
      "search.scanning":      "Αναζήτηση μέσα στα αρχεία… {n} από {t}",
      "search.walking":       "Αναζήτηση… ελέγχθηκαν {n} στοιχεία",
      "search.more":          "Περισσότερα ({n})",
      "search.matchCount":    "{n} εμφανίσεις",
      "search.skipped":       "{n} αρχεία ήταν πολύ μεγάλα ή δεν διαβάστηκαν και παραλείφθηκαν",
      "menu.zip":      "Συμπίεση σε ZIP",
      "menu.extract":  "Αποσυμπίεση εδώ",
      "menu.aiArchive": "Αποθήκευση των συνομιλιών AI ως αρχεία κειμένου",
      "aia.working": "Διάβασμα της εξαγωγής…",
      "aia.writing": "Αποθήκευση αρχείων κειμένου… {n} από {t}",
      "aia.done": "{n} αρχεία κειμένου αποθηκεύτηκαν στο «{name}»",
      "aia.none": "Δεν βρέθηκαν σε αυτό το αρχείο συνομιλίες, projects ή μνήμη από Claude, ChatGPT ή Gemini.",
      "aia.over": "Αποθηκεύτηκαν μόνο τα πρώτα {n} αρχεία.",
      "aia.folder": "{name} (κείμενο)",
      "aia.untitled": "Χωρίς τίτλο",
      "aia.you": "Εσύ",
      "aia.memory": "Μνήμη",
      "aia.instructions": "Οδηγίες",
      "menu.convert":  "Μετατροπή σε orOS",
      "menu.convertAny": "Μετατροπή σε άλλη μορφή…",
      "menu.pdfTools": "Άνοιγμα στο Σαρωτής & PDF",
      "menu.pdfCheck": "Έλεγχος PDF",
      "menu.pdfSmall": "Μικρότερο PDF…",
      "menu.localTools": "Προγράμματα σε αυτόν τον υπολογιστή…",
      "lt.big": "Πολύ μεγάλο για αποστολή από εδώ (πάνω από {mb} MB).",
      "lt.none": "Κανένα πρόγραμμα του υπολογιστή δεν δουλεύει με αυτά τα αρχεία.",
      "pdfq.title": "Έλεγχος PDF",
      "pdfq.checking": "Έλεγχος PDF {n}/{t}…",
      "pdfq.ok": "{name}: δεν βρέθηκε πρόβλημα.",
      "pdfq.warn": "{name}: ανοίγει, με προειδοποιήσεις.",
      "pdfq.bad": "{name}: είναι χαλασμένο. Τα προγράμματα μπορεί να μην το ανοίγουν ή να το δείχνουν λάθος.",
      "pdfq.locked": "{name}: είναι κλειδωμένο με κωδικό· δεν ελέγχεται εδώ.",
      "pdfq.big": "{name}: πάνω από {mb} MB, δεν ελέγχεται εδώ.",
      "pdfq.fail": "{name}: δεν διαβάστηκε.",
      "pdfq.version": "PDF {v}",
      "pdfq.pages": "σελίδες: {n}",
      "pdfq.encrypted": "κρυπτογραφημένο",
      "pdfq.linearized": "γρήγορη προβολή στο web",
      "pdfq.note": "Ελέγχθηκε σε αυτή τη συσκευή από το qpdf. Ένα χαλασμένο PDF συχνά σώζεται ξανά από το πρόγραμμα που το έφτιαξε· το qpdf ή το Ghostscript από το Κέντρο λογισμικού επισκευάζουν περισσότερα.",
      "pdfq.smallTitle": "Μικρότερα PDF ({n})",
      "pdfq.lossless": "Χωρίς καμία απώλεια (οι ίδιες σελίδες, πιο σφιχτά)",
      "pdfq.pictures": "Και μικρότερες εικόνες (φωτογραφίες σε JPEG, ποιότητα 75)",
      "pdfq.smallNote": "Τα νέα αρχεία «όνομα (small).pdf» μπαίνουν δίπλα στα αρχικά, που μένουν όπως είναι. Το κείμενο μένει κείμενο και ψάχνεται.",
      "pdfq.go": "Κάν' το μικρότερο",
      "pdfq.working": "Μικρότερα PDF {n}/{t}…",
      "pdfq.saved": "{n} μικρότερα: {a} → {b}.",
      "pdfq.same": "{n} ήταν ήδη όσο μικρά τα κάνει το qpdf.",
      "pdfq.lockedN": "{n} κλειδωμένα με κωδικό έμειναν.",
      "pdfq.failed": "{n} δεν άλλαξαν (χαλασμένα ή πάνω από {mb} MB).",
      "menu.transfer": "Αποστολή με Μεταφορά…",
      "menu.phone": "Αποστολή σε κινητό (Bluetooth)",
      "menu.clean": "Αφαίρεση κρυφών στοιχείων",
      "menu.shrink": "Κάνε τες μικρότερες\u2026",
      "menu.sumsCheck": "Έλεγξε τα αρχεία που γράφει\u2026",
      "menu.sumsMake": "Φτιάξε SHA256SUMS\u2026",
      "sums.checkTitle": "Έλεγχος των αρχείων του {name}",
      "sums.makeTitle": "SHA256SUMS για το {name}",
      "sums.checking": "Ελέγχω {n} από {t}\u2026",
      "sums.making": "Διαβάζω {n} από {t}\u2026",
      "sums.missing": "{name}: δεν είναι σε αυτόν τον φάκελο",
      "sums.differs": "{name}: διαφέρει, το αρχείο άλλαξε ή είναι χαλασμένο",
      "sums.skipped": "{name}: δεν διαβάστηκε",
      "sums.result": "{ok} ίδια, {bad} διαφορετικά, {gone} λείπουν.",
      "sums.none": "Δεν υπάρχουν γραμμές SHA-256 σε αυτό το αρχείο.",
      "sums.empty": "Δεν υπάρχουν αρχεία εδώ.",
      "sums.made": "Το {name} είναι έτοιμο, με {n} αρχεία.",
      "sums.stop": "Διακοπή",
      "exp.menu": "Αυτοκαταστροφή…",
      "exp.title": "Το αρχείο να σβηστεί μόνο του",
      "exp.hint": "Σε κάθε συσκευή, την πρώτη φορά που τρέχει το orOS μετά από αυτή την ώρα. Σβήνεται οριστικά, δεν μπαίνει στον Κάδο.",
      "exp.in.1h": "Σε 1 ώρα",
      "exp.in.1d": "Σε 1 μέρα",
      "exp.in.7d": "Σε 7 μέρες",
      "exp.in.30d": "Σε 30 μέρες",
      "exp.keep": "Να μείνει",
      "exp.set": "Το αρχείο θα σβηστεί μόνο του",
      "exp.off": "Το αρχείο μένει",
      "exp.gone1": "Ένα αρχείο αυτοκαταστροφής σβήστηκε",
      "exp.goneN": "Σβήστηκαν {n} αρχεία αυτοκαταστροφής",
      "exp.left.d": "Σβήνεται σε {n} μ.",
      "exp.left.h": "Σβήνεται σε {n} ώ.",
      "exp.left.m": "Σβήνεται σε {n} λεπ.",
      "menu.meta": "Στοιχεία εικόνας\u2026",
      "meta.title1": "Στοιχεία εικόνας: {name}",
      "meta.titleN": "Στοιχεία για {n} εικόνες",
      "meta.f.creator": "Δημιουργός",
      "meta.f.copyright": "Πνευματικά δικαιώματα",
      "meta.f.credit": "Πίστωση",
      "meta.f.title": "Τίτλος",
      "meta.f.description": "Περιγραφή",
      "meta.keep": "όπως τα έχει κάθε εικόνα",
      "meta.creatorHint": "Πολλά ονόματα: χώρισέ τα με ;",
      "meta.note1": "Γράφονται μέσα στο αρχείο, όπου τα διαβάζουν τα προγράμματα φωτογραφίας και τα πρακτορεία. Η ίδια η εικόνα δεν αλλάζει. Ένα άδειο πεδίο σβήνεται.",
      "meta.noteN": "Γράφονται σε κάθε εικόνα μόνο τα πεδία που συμπληρώνεις· τα άλλα μένουν όπως είναι. Οι ίδιες οι εικόνες δεν αλλάζουν.",
      "meta.ai": "Η εικόνα έχει σήμανση ότι φτιάχτηκε με AI. Η σήμανση μένει.",
      "meta.c2pa": "Η εικόνα έχει Content Credentials (C2PA). Μια αλλαγή θα έσπαγε τη σφραγίδα τους, γι' αυτό μένει όπως είναι.",
      "meta.save": "Αποθήκευση στο αρχείο",
      "meta.working": "Στοιχεία εικόνας {n}/{t}\u2026",
      "meta.done": "Αποθηκεύτηκαν σε {n} εικόνες.",
      "meta.same": "{n} τα είχαν ήδη.",
      "meta.skipC2pa": "{n} με Content Credentials έμειναν όπως είναι.",
      "meta.failed": "{n} δεν άλλαξαν (μόνο JPG, PNG και WebP έως {mb} MB).",
      "shrink.title": "Μικρότερες {n} εικόνες",
      "shrink.long": "Μεγαλύτερη πλευρά",
      "shrink.l1280": "1280 px (μηνύματα)",
      "shrink.l1920": "1920 px (οθόνες)",
      "shrink.l2560": "2560 px (μεγάλες)",
      "shrink.lKeep": "Ίδιο μέγεθος",
      "shrink.fmt": "Αποθήκευση ως",
      "shrink.jpg": "JPG (φωτογραφίες)",
      "shrink.webp": "WebP (μικρότερο)",
      "shrink.avif": "AVIF (το μικρότερο, νεότερα προγράμματα)",
      "shrink.png": "PNG (σχέδια, χωρίς απώλεια)",
      "shrink.q": "Ποιότητα (40\u201395)",
      "shrink.under": "Κάτω από (MB)",
      "shrink.underNone": "χωρίς όριο",
      "shrink.strip": "Αφαίρεση τοποθεσίας και στοιχείων κάμερας",
      "shrink.folder": "Σε νέο φάκελο \"Small\" (ίδια ονόματα)",
      "shrink.note": "Τα νέα αρχεία «όνομα (small).jpg» μπαίνουν δίπλα στα αρχικά, που μένουν όπως είναι.",
      "shrink.noteOther": "Τα νέα αρχεία μπαίνουν δίπλα στα αρχικά, που μένουν όπως είναι. Τα WebP, AVIF και PNG δεν κρατούν τοποθεσία ή στοιχεία κάμερας.",
      "shrink.go": "Κάνε τες μικρότερες",
      "shrink.working": "Μικραίνουν οι εικόνες\u2026 {n} από {t}",
      "shrink.done": "{n} έγιναν μικρότερες: {a} \u2192 {b}.",
      "shrink.failed": "{n} δεν έγιναν μικρότερες (δεν ανοίγει σε αυτόν τον browser ή είναι πάνω από {mb} MB).",
      "shrink.over": "{n} ακόμα πάνω από το μέγεθος που ζήτησες, στο μικρότερο βήμα.",
      "clean.title": "Τα κρυφά στοιχεία αφαιρέθηκαν",
      "clean.working": "Αφαιρώ κρυφά στοιχεία… {n} από {t}",
      "clean.saved": "Αποθηκεύτηκε ως «{name}». Το αρχικό δεν άλλαξε.",
      "clean.none": "«{name}»: δεν βρέθηκε τίποτα κρυφό.",
      "clean.fail": "Το «{name}» δεν καθαρίστηκε.",
      "clean.encrypted": "Το «{name}» έχει κωδικό· αφαίρεσέ τον πρώτα.",
      "clean.big": "Το «{name}» είναι πολύ μεγάλο για καθαρισμό εδώ (πάνω από {mb} MB).",
      "clean.r.gps": "Τοποθεσία (GPS)",
      "clean.r.camera": "Στοιχεία κάμερας και φωτογραφίας (EXIF)",
      "clean.r.xmp": "Στοιχεία επεξεργασίας (XMP)",
      "clean.r.iptc": "Λεζάντες και credits (IPTC)",
      "clean.r.comment": "Ένα κρυφό σχόλιο",
      "clean.r.text": "Περιγραφή, λέξεις-κλειδιά, σημειώσεις",
      "clean.r.time": "Ώρα τελευταίας αλλαγής",
      "clean.r.people": "Συντάκτης και τελευταίος που το άλλαξε",
      "clean.r.dates": "Ημερομηνίες δημιουργίας και αλλαγής",
      "clean.r.app": "Πρόγραμμα, εταιρεία, πρότυπο, εκτυπωτής",
      "clean.r.custom": "Προσαρμοσμένες ιδιότητες",
      "clean.r.rsid": "Κωδικοί συνεδριών επεξεργασίας του Word",
      "clean.r.history": "Παλαιότερες αποθηκευμένες εκδοχές μέσα στο αρχείο",
      "clean.w.comments": "Έχει ακόμη σχόλια, με τα ονόματα όσων τα έγραψαν. Αφαίρεσέ τα στο πρόγραμμα όπου γράφεις.",
      "clean.w.tracked": "Έχει ακόμη παρακολούθηση αλλαγών, με ονόματα και ώρες. Αποδέξου ή απόρριψέ τες στο πρόγραμμα όπου γράφεις.",
      "clean.w.annots": "Έχει ακόμη σημειώσεις ή επισημάνσεις, που μπορεί να έχουν όνομα. Αφαίρεσέ τες σε πρόγραμμα PDF.",
      "clean.check": "Τα κρυφά στοιχεία είναι μόνο ένα μέρος. Διάβασε και το περιεχόμενο: ονόματα, πρόσωπα, μέρη, ό,τι φαίνεται στις εικόνες, και λέξεις που θα χρησιμοποιούσε μόνο ένας άνθρωπος.",
      "clean.ok": "Κλείσιμο",
      "zip.archive":   "Συμπιεσμένο",
      "zip.working":   "Συμπίεση… {n} από {t}",
      "zip.done":      "Δημιουργήθηκε το «{name}»",
      "zip.fail":      "Το αρχείο ZIP δεν δημιουργήθηκε",
      "zip.tooBig":    "Πάρα πολλά για ένα ZIP: έως {n} αρχεία και {mb} MB.",
      "zip.extracting":"Αποσυμπίεση… {n} από {t}",
      "zip.extracted": "Αποσυμπιέστηκαν {n} αρχεία στον φάκελο «{name}»",
      "zip.partial":   "{n} αρχεία δεν αποσυμπιέστηκαν",
      "zip.bad":       "Αυτό το αρχείο ZIP δεν διαβάζεται.",
      "zip.big":       "Το ZIP είναι πολύ μεγάλο για να ανοίξει εδώ (έως {mb} MB).",
      "zip.entries":   "{n} αρχεία, {size} μετά την αποσυμπίεση",
      "zip.extract":   "Αποσυμπίεση",
      "zip.empty":     "Δεν υπάρχουν αρχεία για αποσυμπίεση.",
      "zip.busy":      "Περίμενε να τελειώσει η τρέχουσα εργασία ZIP.",
      "view.grid":     "Προβολή πλέγματος",
      "view.list":     "Προβολή λίστας",
      "sel.mode":      "Επιλογή",
      "sel.done":      "Τέλος",
      "sel.all":       "Επιλογή όλων",
      "sel.count":     "{n} επιλεγμένα",
      "sel.one":       "1 επιλεγμένο",
      "sel.none":      "Πάτα στοιχεία για να τα επιλέξεις",
      "err.reserved":  "Αυτό το όνομα είναι δεσμευμένο για το orOS (Κάδος και Έγγραφα).",
      "name.newFolder": "Νέος φάκελος",
      "name.newFile":   "Νέο αρχείο.txt",
	  "act.import": "Εισαγωγή αρχείων",
      "gi.device":     "Από αυτή τη συσκευή",
      "gi.drive":      "Από το Google Drive",
      "gi.photos":     "Από το Google Photos",
      "gi.titleDrive": "Εισαγωγή από το Google Drive",
      "gi.titlePhotos":"Εισαγωγή από το Google Photos",
      "gi.signin":     "Συνδέσου στη Google στο παράθυρο που άνοιξε. Το orOS διαβάζει μόνο ό,τι διαλέξεις, μία φορά, και αφήνει τη σύνδεση αμέσως μετά.",
      "gi.pickPhotos": "Συνδέθηκες. Άνοιξε το Google Photos και διάλεξε τις φωτογραφίες και τα βίντεο που θέλεις να φέρεις.",
      "gi.openPhotos": "Άνοιγμα Google Photos",
      "gi.waitPhotos": "Περιμένω την επιλογή σου στο Google Photos… Πάτα «Τέλος» εκεί όταν διαλέξεις.",
      "gi.pickDrive":  "Διάλεξε τα αρχεία στο παράθυρο του Google Drive.",
      "gi.list":       "Διαβάζω ό,τι διάλεξες…",
      "gi.get":        "Λήψη {n} από {m}…",
      "gi.none":       "Δεν διάλεξες τίποτα.",
      "gi.nothingNew": "Τίποτα νέο: ό,τι διάλεξες υπάρχει ήδη στο «{f}».",
      "gi.sum":        "{n} αρχεία, {s} συνολικά, στον φάκελο «{f}».",
      "gi.dupSum":     "{n} υπάρχουν ήδη (ίδιο όνομα και μέγεθος): παραλείπονται.",
      "gi.skipSum":    "{n} δεν θα έρθουν:",
      "gi.why.big":    "πολύ μεγάλο (πάνω από {s})",
      "gi.why.total":  "πάνω από το όριο των {s} ανά εισαγωγή",
      "gi.why.count":  "πάνω από {n} αρχεία ανά εισαγωγή",
      "gi.why.fail":   "η λήψη απέτυχε",
      "gi.why.unsupported": "αρχείο Google χωρίς περιεχόμενο για λήψη (φάκελος, φόρμα, ιστότοπος ή χάρτης)",
      "gi.why.notready": "η Google επεξεργάζεται ακόμα αυτό το βίντεο",
      "gi.why.bad":    "ακατανόητη απάντηση από τη Google",
      "gi.dup":        "υπάρχει ήδη",
      "gi.go":         "Εισαγωγή {n}",
      "gi.close":      "Κλείσιμο",
      "gi.cancel":     "Ακύρωση",
      "gi.writing":    "Αποθήκευση {n} από {m}…",
      "gi.done":       "{n} αρχεία μπήκαν στο «{f}»",
      "gi.doneFail":   "Μπήκαν {n}, {m} δεν αποθηκεύτηκαν",
      "gi.undo":       "Αναίρεση",
      "gi.undone":     "Η εισαγωγή αναιρέθηκε",
      "gi.hintPhotos": "Πρέπει να ενεργοποιηθεί το Google Photos Picker API στο έργο Google Cloud του αναγνωριστικού εφαρμογής που χρησιμοποιείται. Δες τη Βοήθεια.",
      "gi.hintDrive":  "Πρέπει να ενεργοποιηθούν το Google Drive API και το Google Picker API στο έργο Google Cloud του αναγνωριστικού εφαρμογής που χρησιμοποιείται. Δες τη Βοήθεια.",
      "gi.noPicker":   "Δεν φορτώθηκε το παράθυρο επιλογής αρχείων της Google. Έλεγξε τη σύνδεση ή επίτρεψε το apis.google.com.",
      "gi.popup":      "Το παράθυρο μπλοκαρίστηκε. Επίτρεψε τα αναδυόμενα για το orOS και πάτα ξανά το κουμπί."
    }
  };

  if (window.orosI18n) window.orosI18n.table(STRINGS, "files", LANG);

  function t(key) {
    var p = STRINGS[LANG] || STRINGS.en;
    return p[key] !== undefined ? p[key] : (STRINGS.en[key] !== undefined ? STRINGS.en[key] : key);
  }
  function tfmt(key, vars) {
    var s = t(key);
    Object.keys(vars || {}).forEach(function (k) {
      s = s.split("{" + k + "}").join(String(vars[k]));
    });
    return s;
  }

  function $(id) { return document.getElementById(id); }

  var BAD_CHARS = /[\\/:*?"<>|]/;

  // Extension → category for entry-type badges
  var TEXT_EXTS = ["txt","md","json","js","css","html","htm","xml","csv",
                   "yml","yaml","svg","ini","cfg","conf","log","ts","py",
                   // OPEN-ALL V3: more plain-text kinds read in the Preview
                   "xhtml","markdown","text","tsv","srt","vtt","lrc","m3u","m3u8","pls","cue","nfo",
                   "sh","bash","zsh","bat","cmd","ps1","c","h","cpp","hpp","cc","cs","java","kt",
                   "go","rs","rb","php","pl","lua","sql","toml","properties","mjs","cjs","jsx","tsx",
                   "scss","less","tex","bib","diff","patch","gitignore","editorconfig","plist","po"];

  var FOLDER_SVG =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>';
  var FILE_SVG =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>';
  var CARET_SVG =
    '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>';
  var MENU_SVG =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M3 6h18M3 12h18M3 18h18"/></svg>';
  var SEARCH_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';
  var X_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
  var DL_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/></svg>';
  var MV_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><polyline points="13 6 19 12 13 18"/></svg>';
  var CP_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
  var IMPORT_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/></svg>';
  var EDIT_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>';
  var MD_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 15v-6l2.5 3 2.5-3v6"/><line x1="15" y1="15" x2="15" y2="9"/><path d="M18 9l1.5 3 1.5-3"/></svg>';

  var MORE_SVG =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="none"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';
  var TAG_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/></svg>';
  var SMART_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v3"/><path d="M3 7v10a2 2 0 0 0 2 2h6"/><circle cx="17" cy="16" r="3"/><path d="M21 20l-1.8-1.8"/></svg>';
  var PLUS_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  var DOCS_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/></svg>';
  var SPACE_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.2 15.9A10 10 0 1 1 8 2.8"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>';
  var DUPES_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a2 2 0 0 1 2-2h11"/></svg>';
  var PHOTO_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>';
  var TRASH_SVG =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
  var CLOCK_SVG =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>';
  var STAR_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.8 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2"/></svg>';
  var STAR_FILLED_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.8 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2"/></svg>';
  var RESTORE_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><polyline points="3 3 3 9 9 9"/></svg>';
  var ZIP_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M10 4h2M10 7h2M10 10h2M10 13h2"/><rect x="9" y="15" width="4" height="4" rx="1"/></svg>';
  var CONVERT_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h13l-3-3M20 17H7l3 3"/></svg>';
  var PDFTOOLS_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>';
  // Bluetooth rune (BT-FILES)
  var BT_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7l10 10-5 5V2l5 5L7 17"/></svg>';
  var TRANSFER_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h14l-4-4"/><path d="M20 16H6l4 4"/></svg>';
  var UNZIP_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><path d="M12 10v6M9 13l3 3 3-3"/></svg>';
  var GRID_SVG =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>';
  var LIST_SVG =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>';
  var COLS_SVG =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="1.5"/><line x1="9" y1="4" x2="9" y2="20"/><line x1="15" y1="4" x2="15" y2="20"/></svg>';
  var CHECK_SVG =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><polyline points="8 12 11 15 16 9"/></svg>';
  var CHECK_ALL_SVG =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="2 12 6 16 13 8"/><polyline points="11 15 12 16 21 7"/></svg>';
  var TEXT_SVG =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>';
  // LIVE-TEXT: a frame with a T, the Text button of pictures
  var LIVETEXT_SVG =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><path d="M8 8h8M12 8v8"/></svg>';
  var IMG_EXTS = ["png","jpg","jpeg","gif","webp","bmp","ico","avif"];
  var PV_TEXT_LIMIT = 5 * 1024 * 1024;  // text preview cap (OPEN-ALL V3: was 512 KB)

  function isImageExt(name) {
    var dot = name.lastIndexOf(".");
    if (dot <= 0) return false;
    return IMG_EXTS.indexOf(name.slice(dot + 1).toLowerCase()) !== -1;
  }

  function isTextExt(name) {
    var dot = name.lastIndexOf(".");
    if (dot <= 0) return true;                 // no extension → treat as text
    return TEXT_EXTS.indexOf(name.slice(dot + 1).toLowerCase()) !== -1;
  }
  function extOf(name) {
    var dot = name.lastIndexOf(".");
    if (dot <= 0 || dot === name.length - 1) return "file";
    return name.slice(dot + 1).toLowerCase();
  }

  // ---------- 2. View state + persistence + recents journal ----------

  // prefs = { ver: 1, expanded: {"/internal/a": true, …}, last: "/internal" }
  var prefs = null;
  var cwd = ROOT;
  var renderToken = 0;          // stale-listing guard

  // Selection model (Wave 2): SET of paths, not a single object.
  // Single click = exclusive select; Ctrl/Cmd+click = toggle; Shift
  // = anchor-range (desktop list convention). Everything downstream
  // (rename/delete/move/copy/menu) reads selectionPaths().
  var selectedPaths = {};        // path → true
  var anchorIndex = -1;

  // Last listing snapshot — powers range selection + status count
  var lastEntries = [];

  // Drag state: entry path being dragged (list row) — null = none
  var draggingEntryPath = null;

  // Search state: null = off; string = active query
  var searchQuery = null;
  var searchDir = null;

  // What the list shows (wave 3): "files" = the folder cwd, "recent" =
  // the Recent list, "trash" = the Trash. Session-only (R10).
  var view = "files";
  var selectMode = false;        // touch-friendly Select mode (checkboxes + bottom bar)

  function loadPrefs() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var p = JSON.parse(raw);
        if (p && p.ver === DATA_VER && p.expanded && typeof p.last === "string") {
          prefs = p;
          if (prefs.layout !== "grid" && prefs.layout !== "columns") prefs.layout = "list";
          prefs.contents = prefs.contents === true;
          return;
        }
      }
    } catch (e) { /* corrupted → fresh start */ }
    prefs = {
      ver: DATA_VER,
      expanded: {},
      last: ROOT,
      sortField: "name",      // "name" | "size" | "date"
      sortAsc: true,          // ascending by default
      layout: "list",         // "list" | "grid" (wave 3, this device)
      contents: false         // search inside files too (wave 3, this device)
    };
    prefs.expanded[ROOT] = true;
    savePrefs();
  }

  function savePrefs() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)); }
    catch (e) { /* quota — view prefs are expendable */ }
  }

  // Recents journal — entries { p: path, at: epoch-ms }. Written on
  // create/rename/import/download/open-location. Trimmed to
  // RECENTS_MAX, deduped by path (fresh timestamp wins). Device-
  // local by design: a recents list that traveled in the cloud
  // would leak activity between devices — not view *preference*.
  function recentsRead() {
    try {
      var r = JSON.parse(localStorage.getItem(RECENTS_KEY));
      return Array.isArray(r) ? r : [];
    } catch (e) { return []; }
  }

  function recentsTouch(path) {
    var r = recentsRead().filter(function (e) { return e.p !== path; });
    r.unshift({ p: path, at: Date.now() });
    while (r.length > RECENTS_MAX) r.pop();
    try { localStorage.setItem(RECENTS_KEY, JSON.stringify(r)); } catch (e) {}
  }

  // A rename / move inside Files: the journal follows the item.
  function recentsMove(from, to) {
    var r = recentsRead(), changed = false;
    r.forEach(function (e) {
      if (e.p === from || e.p.indexOf(from + "/") === 0) { e.p = to + e.p.slice(from.length); changed = true; }
    });
    if (changed) { try { localStorage.setItem(RECENTS_KEY, JSON.stringify(r)); } catch (e2) {} }
  }

  function recentsPruneExisting() {
    // Drop journal entries whose path no longer exists (deleted
    // elsewhere). Runs lazily when the recents section renders.
    var r = recentsRead();
    if (!r.length) return Promise.resolve();
    return Promise.all(r.map(function (e) {
      return FS().stat(e.p).then(function () { return true; })
        .catch(function () { return false; });
    })).then(function (alive) {
      var keep = r.filter(function (_, i) { return alive[i]; });
      if (keep.length !== r.length) {
        try { localStorage.setItem(RECENTS_KEY, JSON.stringify(keep)); } catch (e2) {}
      }
    });
  }

  function selectionCount() {
    var n = 0;
    for (var k in selectedPaths) if (selectedPaths[k]) n++;
    return n;
  }
  function selectionPaths() {
    var out = [];
    for (var k in selectedPaths) if (selectedPaths[k]) out.push(k);
    return out;
  }
  function selectionPrimary() {
    // For dialogs that need ONE entry (rename, open, download).
    // Deterministic: first in last-listing order.
    var ordered = lastEntries;
    for (var i = 0; i < ordered.length; i++) {
      if (selectedPaths[entryPath(ordered[i])]) {
        return { name: ordered[i].name,
                 dir: !!ordered[i].dir,
                 path: entryPath(ordered[i]) };
      }
    }
    // Selection might live in search results (different snapshot)
    var paths = selectionPaths();
    if (paths.length) return { name: baseName(paths[0]), dir: false, path: paths[0] };
    return null;
  }
  function baseName(p) {
    return p.slice(p.lastIndexOf("/") + 1);
  }
  // "Convert to orOS": the selected files the orOS Converter takes
  // (converter/registry.js), only when that app is installed.
  function convertiblePaths() {
    var reg = window.OrosConvertRegistry, env = null;
    try { env = window.parent && window.parent !== window ? window.parent.orosTodayEnv : null; } catch (e) {}
    if (!reg || !env || typeof env.apps !== "function" ||
        !env.apps().some(function (a) { return a && a.id === "converter"; })) return [];
    var dirs = {};
    lastEntries.forEach(function (e) { if (e.dir) dirs[entryPath(e)] = true; });
    return selectionPaths().filter(function (p) {
      return !dirs[p] && !CORE.isTrashPath(p) && !!reg.forName(baseName(p));
    });
  }
  function convertSelection() {
    var paths = convertiblePaths();
    if (!paths.length) return;
    try { window.parent.__orosOpenAt("converter", { paths: paths }); } catch (e) {}
  }
  // "Convert to another format…" (CONV, self-contained OS study AUT-3): the selected files the
  // Converter turns into another document, picture, sound or video
  // format (converter/anyformat.js); the Converter opens with them and
  // its format choice in front.
  function anyConvertPaths() {
    var A = window.OrosConvert && window.OrosConvert.anyformat, env = null;
    try { env = window.parent && window.parent !== window ? window.parent.orosTodayEnv : null; } catch (e) {}
    if (!A || !env || typeof env.apps !== "function" ||
        !env.apps().some(function (a) { return a && a.id === "converter"; })) return [];
    var dirs = {};
    lastEntries.forEach(function (e) { if (e.dir) dirs[entryPath(e)] = true; });
    return selectionPaths().filter(function (p) {
      return !dirs[p] && !CORE.isTrashPath(p) && A.from.indexOf(A.extOf(baseName(p))) !== -1;
    });
  }
  function convertAnySelection() {
    var paths = anyConvertPaths();
    if (!paths.length) return;
    try { window.parent.__orosOpenAt("converter", { paths: paths, any: 1 }); } catch (e) {}
  }
  // ---------- Open in an app / send to an app (app interop wave 2) ----------
  // A file of the orOS disk opens in the app that reads its type
  // (shell fileopen.js: the person's choice for the type, the only app,
  // or the chooser; BR-FO-9). A song already under Music plays there.
  var APP_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3h7v7"/><path d="M21 3l-9 9"/><path d="M18 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/></svg>';
  var MUSIC_ROOT = "/internal/Music/";
  var AUDIO_RE = /\.(mp3|m4a|m4b|aac|ogg|oga|opus|flac|wav|wave|weba)$/i;
  function fileOpenApi() {
    try {
      var o = window.parent && window.parent !== window ? window.parent.orosFileOpen : null;
      return o && typeof o.openInside === "function" && typeof o.insideFor === "function" ? o : null;
    } catch (e) { return null; }
  }
  function appsForFile(name) {
    var o = fileOpenApi(), m = /\.([a-z0-9]{1,24})$/i.exec(String(name || ""));
    return o && m ? o.insideFor("." + m[1].toLowerCase()) : [];
  }
  function shellAppName(id) {
    try {
      var k = "app." + id, v = window.parent.t(k);
      return v && v !== k ? v : id;
    } catch (e) { return id; }
  }
  // Only what the preview cannot show well opens in an app on a double
  // click / tap: text, pictures and zips keep the preview, unless the
  // person picked a default app for that type (Settings › Default apps,
  // DEF-APPS D1): then it opens there too.
  function chosenApp(name) {
    var o = fileOpenApi(), m = /\.([a-z0-9]{1,24})$/i.exec(String(name || ""));
    if (!o || !m || typeof o.choice !== "function") return "";
    var c = "";
    try { c = o.choice("." + m[1].toLowerCase()) || ""; } catch (e) { c = ""; }
    return c && c !== "ask" && appsForFile(name).indexOf(c) !== -1 ? c : "";
  }
  // OPEN-ALL: what the Preview plays or shows (files/viewer.js) opens
  // there on a double click; an app only when the person chose one.
  function viewKindOf(name) {
    var V = window.OrosViewer;
    return V ? V.kind(name) : "";
  }
  function opensInApp(name) {
    if (viewKindOf(name)) return !!chosenApp(name);
    if (appsForFile(name).length && chosenApp(name)) return true;
    return !isTextExt(name) && !isImageExt(name) && CORE.extOf(name) !== "zip" && appsForFile(name).length > 0;
  }
  function openInApp(path, ask) {
    var o = fileOpenApi(), name = baseName(path);
    if (!o) return;
    var apps = appsForFile(name);
    if (!apps.length) return;
    recentsTouch(path);
    if (AUDIO_RE.test(name) && path.indexOf(MUSIC_ROOT) === 0 && (!ask || apps.length === 1) && apps.indexOf("music") !== -1) {
      try { window.parent.__orosOpenAt("music", { playPath: path }); } catch (e) {}
      return;
    }
    FS().read(path).then(function (blob) {
      if (!blob) { transientNote(t("pv.notFound")); return; }
      var file = blob instanceof File && blob.name === name ? blob : new File([blob], name, { type: blob.type || mimeForExt(extOf(name)) });
      // The path too: an app that saves in place (Pad) takes the file itself.
      o.openInside(file, !!ask, path);
    }, function () { transientNote(t("pv.notFound")); });
  }
  function sendApi() {
    try { return window.parent !== window && window.parent.orosSend ? window.parent.orosSend : null; }
    catch (e) { return null; }
  }
  // Selected files to another app (today Mail, as attachments).
  function sendSelection() {
    var api = sendApi();
    if (!api) return;
    var dirs = {};
    lastEntries.forEach(function (e) { if (e.dir) dirs[entryPath(e)] = true; });
    var items = selectionPaths().filter(function (p) { return !dirs[p]; }).slice(0, 10)
      .map(function (p) { return { path: p, name: baseName(p) }; });
    if (!items.length) return;
    // Pictures among them can also go to a person as an album.
    var pics = items.filter(function (it) { return isImageExt(it.name); });
    var opts = { kind: "files", data: { items: items } };
    if (pics.length && shareApi()) opts.share = { kind: "album", data: { t: "" }, photos: pics };
    api.open(opts);
  }
  // "Send photos to someone…" (share wave 4, kind "album"): the selected
  // pictures, and the pictures right inside selected folders, ≤ 200.
  // The shell draws every photo again (no EXIF / GPS) before it leaves.
  function shareApi() {
    try { return window.parent !== window && window.parent.orosShare ? window.parent.orosShare : null; }
    catch (e) { return null; }
  }
  function sendAlbum() {
    var api = shareApi();
    if (!api) return;
    var dirs = {};
    lastEntries.forEach(function (e) { if (e.dir) dirs[entryPath(e)] = true; });
    var paths = selectionPaths(), folders = paths.filter(function (p) { return dirs[p]; });
    var photos = paths.filter(function (p) { return !dirs[p] && isImageExt(baseName(p)); })
      .map(function (p) { return { path: p, name: baseName(p) }; });
    var chain = Promise.resolve();
    folders.forEach(function (dir) {
      chain = chain.then(function () {
        if (photos.length >= 200) return;
        return fsList(dir).then(function (list) {
          list.forEach(function (e) {
            if (!e.dir && isImageExt(e.name) && photos.length < 200) photos.push({ path: join(dir, e.name), name: e.name });
          });
        }, function () {});
      });
    });
    chain.then(function () {
      if (!photos.length) { transientNote(t("album.none")); return; }
      var title = folders.length === 1 && paths.length === 1 ? baseName(folders[0]) : "";
      api.open({ kind: "album", data: { t: title }, photos: photos });
    });
  }

  // "Open in Scanner & PDF": the selected PDFs and pictures (merge,
  // split, pictures to PDF), only when that app is installed.
  var PDFTOOLS_EXT = ["pdf", "jpg", "jpeg", "png", "webp", "gif", "bmp", "avif"];
  function pdfToolPaths() {
    var env = null;
    try { env = window.parent && window.parent !== window ? window.parent.orosTodayEnv : null; } catch (e) {}
    if (!env || typeof env.apps !== "function" ||
        !env.apps().some(function (a) { return a && a.id === "scanpdf"; })) return [];
    var dirs = {};
    lastEntries.forEach(function (e) { if (e.dir) dirs[entryPath(e)] = true; });
    var paths = selectionPaths().filter(function (p) {
      return !dirs[p] && !CORE.isTrashPath(p) && PDFTOOLS_EXT.indexOf(CORE.extOf(baseName(p))) !== -1;
    });
    // pictures alone are Photo Lab's; at least one PDF, or several pictures
    var pdfs = paths.filter(function (p) { return CORE.extOf(baseName(p)) === "pdf"; }).length;
    return pdfs || paths.length > 1 ? paths : [];
  }
  function openPdfTools() {
    var paths = pdfToolPaths();
    if (!paths.length) return;
    try { window.parent.__orosOpenAt("scanpdf", { paths: paths }); } catch (e) {}
  }
  // "Remove hidden details" (STRICT-4, files/clean-core.js): a clean copy
  // "<name> (clean).<ext>" next to each selected photo, PDF or office
  // file; the original is never changed. A short report says what went
  // and what is still inside (comments, tracked changes).
  var CLEAN_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/></svg>';
  var CLEAN_MAX_MB = 200, cleanBusy = false;
  function cleanPaths() {
    var dirs = {};
    lastEntries.forEach(function (e) { if (e.dir) dirs[entryPath(e)] = true; });
    var C = window.orosClean;
    return selectionPaths().filter(function (p) {
      var n = baseName(p);
      return !dirs[p] && !CORE.isTrashPath(p) && (C ? C.canClean(n) : /\.(jpe?g|png|webp|pdf|docx|docm|dotx|xlsx|xlsm|pptx|pptm|odt|ods|odp|odg)$/i.test(n));
    });
  }
  function cleanScript(src, test) {
    if (test()) return Promise.resolve();
    return new Promise(function (res, rej) {
      var sc = document.createElement("script");
      sc.src = src;
      sc.onload = function () { if (test()) res(); else rej(new Error("load")); };
      sc.onerror = function () { rej(new Error("load")); };
      document.head.appendChild(sc);
    });
  }
  function cleanOne(path, io) {
    var C = window.orosClean, name = baseName(path);
    return io.stat(path).then(function (st) {
      if (st && st.size > CLEAN_MAX_MB * 1048576) return { name: name, err: "big" };
      return io.read(path).then(function (blob) { return blob.arrayBuffer(); }).then(function (buf) {
        var b = new Uint8Array(buf), kind = C.kindOf(name, b);
        var job;
        if (kind === "jpeg" || kind === "png" || kind === "webp") job = Promise.resolve().then(function () { return C.cleanImage(kind, b); });
        else if (kind === "pdf") job = cleanScript("../vendor/pdf-lib/pdf-lib.min.js", function () { return !!window.PDFLib; })
          .then(function () { return C.cleanPdf(b, window.PDFLib); });
        else if (kind === "ooxml" || kind === "odf") job = C.cleanZip(kind, b, { Zip: window.AtelierZip, build: CORE.zipBuild, crc32: CORE.crc32,
          deflate: deflateOk() ? deflate : null });
        else return { name: name, err: "fail" };
        return job.then(function (r) {
          if (!r.removed.length) return { name: name, removed: [], warn: r.warn };
          var parent = io.parent(path);
          return io.list(parent).then(function (list) {
            var out = uniqueName(C.cleanName(name), list.map(function (e) { return e.name; }));
            var dst = join(parent, out);
            return io.write(dst, new Blob([r.bytes])).then(function () {
              io.done(dst);
              return { name: name, out: out, removed: r.removed, warn: r.warn };
            });
          });
        });
      });
    }).catch(function (e) {
      return { name: name, err: e && e.message === "encrypted" ? "encrypted" : "fail" };
    });
  }
  function cleanSelection() {
    var paths = cleanPaths(), io = DISK_IO;
    if (!paths.length) return;
    if (cleanBusy) { transientNote(t("zip.busy")); return; }
    cleanBusy = true;
    var results = [];
    setJob(tfmt("clean.working", { n: 0, t: paths.length }));
    cleanScript("clean-core.js", function () { return !!window.orosClean; }).then(function () {
      return paths.reduce(function (ch, p, i) {
        return ch.then(function () { return cleanOne(p, io); }).then(function (r) {
          results.push(r);
          setJob(tfmt("clean.working", { n: i + 1, t: paths.length }));
        });
      }, Promise.resolve());
    }).then(function () { cleanReport(results); }, function () { transientNote(t("toast.opFail")); })
      .then(function () { cleanBusy = false; setJob(""); io.refresh(); });
  }
  // ---------- «Make smaller» (SHRINK-1, Soffitta tool 9 = P8) ----------
  // Selected pictures → a small dialog (long side, format, quality, an
  // optional «under X MB», remove location and camera details) → new
  // files "name (small).jpg" next to the originals, never over them.
  // The browser draws each picture upright (createImageBitmap) on a
  // canvas and encodes it; shrink-core.js holds the pure part.
  var SHRINK_MAX_MB = 200, shrinkBusy = false;
  function shrinkPaths() {
    var dirs = {};
    lastEntries.forEach(function (e) { if (e.dir) dirs[entryPath(e)] = true; });
    return selectionPaths().filter(function (p) {
      return !dirs[p] && !CORE.isTrashPath(p) && /\.(jpe?g|jfif|png|webp|gif|bmp|avif)$/i.test(baseName(p));
    });
  }
  function shrinkPrefs() {
    var d = prefs && prefs.shrink || {};
    return { long: [1280, 1920, 2560, 0].indexOf(d.long) >= 0 ? d.long : 1920, fmt: ["jpg", "webp", "png", "avif"].indexOf(d.fmt) >= 0 ? d.fmt : "jpg",
             q: d.q >= 40 && d.q <= 95 ? d.q : 82, under: d.under > 0 ? d.under : "", strip: d.strip !== false, folder: d.folder === true };
  }
  function shrinkDialog() {
    var paths = shrinkPaths();
    if (!paths.length) return;
    if (shrinkBusy) { transientNote(t("zip.busy")); return; }
    var old = $("dlg-shrink");
    if (old) old.remove();
    var pr = shrinkPrefs();
    var dlg = document.createElement("dialog");
    dlg.id = "dlg-shrink";
    dlg.className = "f-dialog";
    var form = document.createElement("form");
    form.method = "dialog";
    var h = document.createElement("h3");
    h.textContent = tfmt("shrink.title", { n: paths.length });
    form.appendChild(h);
    var grid = document.createElement("div");
    grid.className = "batch-grid";
    var long = batchField(grid, "shrink.long", batchSelect("long", [["1280", "shrink.l1280"], ["1920", "shrink.l1920"], ["2560", "shrink.l2560"], ["0", "shrink.lKeep"]]));
    long.value = String(pr.long);
    var fmt = batchField(grid, "shrink.fmt", batchSelect("fmt", [["jpg", "shrink.jpg"], ["webp", "shrink.webp"], ["avif", "shrink.avif"], ["png", "shrink.png"]]));
    fmt.value = pr.fmt;
    var q = batchField(grid, "shrink.q", batchInput("number", "q", String(pr.q)));
    q.min = "40"; q.max = "95"; q.step = "1";
    var under = batchField(grid, "shrink.under", batchInput("number", "under", String(pr.under)));
    under.min = "0.05"; under.step = "0.05"; under.placeholder = t("shrink.underNone");
    form.appendChild(grid);
    var strip = batchInput("checkbox", "strip");
    strip.checked = pr.strip;
    var sl = document.createElement("label");
    sl.className = "batch-check";
    sl.appendChild(strip);
    sl.appendChild(document.createTextNode(" " + t("shrink.strip")));
    form.appendChild(sl);
    // SHRINK-DIR (Soffitta round 2): into a "Small" folder beside them.
    var folder = batchInput("checkbox", "folder");
    folder.checked = pr.folder;
    var fl = document.createElement("label");
    fl.className = "batch-check";
    fl.appendChild(folder);
    fl.appendChild(document.createTextNode(" " + t("shrink.folder")));
    form.appendChild(fl);
    var note = document.createElement("p");
    note.className = "batch-hint";
    form.appendChild(note);
    function paint() {
      var png = fmt.value === "png";
      q.disabled = png;
      under.disabled = png;
      strip.disabled = fmt.value !== "jpg";
      note.textContent = t(fmt.value === "jpg" ? "shrink.note" : "shrink.noteOther");
    }
    form.addEventListener("change", paint);
    paint();
    var row = document.createElement("div");
    row.className = "dlg-row";
    var cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = t("dlg.cancel");
    cancel.addEventListener("click", function () { dlg.close(); });
    var go = document.createElement("button");
    go.type = "submit";
    go.className = "primary";
    go.textContent = t("shrink.go");
    row.appendChild(cancel);
    row.appendChild(go);
    form.appendChild(row);
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var o = { long: parseInt(long.value, 10) || 0, fmt: fmt.value, q: Math.max(40, Math.min(95, parseInt(q.value, 10) || 82)),
                under: parseFloat(under.value) > 0 ? parseFloat(under.value) : "", strip: fmt.value !== "jpg" || strip.checked,
                folder: folder.checked };
      prefs.shrink = { long: o.long, fmt: o.fmt, q: o.q, under: o.under, strip: o.strip, folder: o.folder };
      savePrefs();
      dlg.close();
      shrinkRun(paths, o);
    });
    dlg.appendChild(form);
    dlg.addEventListener("close", function () { dlg.remove(); });
    document.body.appendChild(dlg);
    try { dlg.showModal(); } catch (e) { dlg.setAttribute("open", ""); }
  }
  // IMG-ENC: AVIF and PNG go through ../imgenc.js (libavif; oxipng makes
  // the PNG smaller without any loss)
  function shrinkEncode(bmp, w, h, o, try1) {
    if (o.fmt === "avif" || o.fmt === "png") {
      var c2 = document.createElement("canvas");
      c2.width = Math.max(1, Math.round(w * try1.scale)); c2.height = Math.max(1, Math.round(h * try1.scale));
      var g2 = c2.getContext("2d");
      g2.imageSmoothingQuality = "high";
      g2.drawImage(bmp, 0, 0, c2.width, c2.height);
      return cleanScript("../imgenc.js", function () { return !!window.orosImgEnc; }).then(function () {
        return window.orosImgEnc.encodeCanvas(c2, o.fmt === "png" ? "pngs" : "avif", try1.q / 100);
      }).then(function (b) { c2.width = c2.height = 0; return b; }, function (e) { c2.width = c2.height = 0; throw e; });
    }
    var cw = Math.max(1, Math.round(w * try1.scale)), ch = Math.max(1, Math.round(h * try1.scale));
    var c = document.createElement("canvas");
    c.width = cw; c.height = ch;
    var g = c.getContext("2d");
    if (o.fmt === "jpg") { g.fillStyle = "#ffffff"; g.fillRect(0, 0, cw, ch); }
    g.imageSmoothingQuality = "high";
    g.drawImage(bmp, 0, 0, cw, ch);
    return new Promise(function (res, rej) {
      c.toBlob(function (b) {
        c.width = c.height = 0;
        if (b) res(b); else rej(new Error("encode"));
      }, window.OrosShrink.MIME[o.fmt], o.fmt === "png" ? undefined : try1.q / 100);
    });
  }
  function shrinkOne(path, o, io) {
    var S = window.OrosShrink, name = baseName(path);
    return io.stat(path).then(function (st) {
      if (st && st.size > SHRINK_MAX_MB * 1048576) return { name: name, err: "big" };
      return io.read(path).then(function (blob) {
        var before = blob.size;
        return blob.arrayBuffer().then(function (buf) {
          var src = new Uint8Array(buf);
          var seg = !o.strip && o.fmt === "jpg" ? S.upright(S.exifApp1(src)) : null;
          return createImageBitmap(new Blob([src])).then(function (bmp) {
            var size = S.fit(bmp.width, bmp.height, o.long);
            var tries = o.fmt === "png" ? [{ q: 100, scale: 1 }] : S.ladder(o.q, o.under ? o.under * 1048576 : 0);
            var limit = o.under ? o.under * 1048576 : Infinity, i = 0, last = null;
            function next() {
              return shrinkEncode(bmp, size.w, size.h, o, tries[i]).then(function (b) {
                last = b;
                if (b.size <= limit || ++i >= tries.length) return b;
                return next();
              });
            }
            return next().then(function (b) {
              try { bmp.close(); } catch (x) {}
              return b.arrayBuffer().then(function (ab) {
                var out = new Uint8Array(ab);
                if (seg) out = S.withExif(out, seg);
                return shrinkDest(io.parent(path), o, io).then(function (parent) {
                  var inDir = parent !== io.parent(path);
                  return io.list(parent).then(function (list) { return { parent: parent, list: list, inDir: inDir }; });
                }).then(function (d) {
                  var parent = d.parent, list = d.list;
                  var nm = uniqueName(S.outName(name, o.fmt, d.inDir), list.map(function (e) { return e.name; }));
                  var dst = join(parent, nm);
                  return io.write(dst, new Blob([out], { type: S.MIME[o.fmt] })).then(function () {
                    io.done(dst);
                    return { name: name, out: nm, before: before, after: out.length, over: out.length > limit };
                  });
                });
              });
            });
          });
        });
      });
    }).catch(function () { return { name: name, err: "fail" }; });
  }
  // SHRINK-DIR: where the small copies of a folder's pictures go: its
  // "Small" folder (made once), or the folder itself when "Small" is
  // a file there or cannot be made. Never over anything: names get (2).
  function shrinkDest(parent, o, io) {
    if (!o.folder) return Promise.resolve(parent);
    o.dirs = o.dirs || {};
    if (!o.dirs[parent]) {
      var dir = join(parent, "Small");
      o.dirs[parent] = io.stat(dir).then(function (st) {
        if (st && st.dir) return dir;
        if (st) return parent;
        return io.mkdir(dir).then(function () { return dir; });
      }, function () {
        return io.mkdir(dir).then(function () { return dir; });
      }).catch(function () { return parent; });
    }
    return o.dirs[parent];
  }
  function shrinkRun(paths, o) {
    var io = DISK_IO, results = [];
    shrinkBusy = true;
    setJob(tfmt("shrink.working", { n: 0, t: paths.length }));
    cleanScript("shrink-core.js", function () { return !!window.OrosShrink; }).then(function () {
      return paths.reduce(function (ch, p, i) {
        return ch.then(function () { return shrinkOne(p, o, io); }).then(function (r) {
          results.push(r);
          setJob(tfmt("shrink.working", { n: i + 1, t: paths.length }));
        });
      }, Promise.resolve());
    }).then(function () {
      var ok = results.filter(function (r) { return !r.err; });
      var b = 0, a = 0;
      ok.forEach(function (r) { b += r.before; a += r.after; });
      var msg = ok.length ? tfmt("shrink.done", { n: ok.length, a: fmtKB(b), b: fmtKB(a) }) : "";
      var bad = results.length - ok.length, over = ok.filter(function (r) { return r.over; }).length;
      if (bad) msg += (msg ? " " : "") + tfmt("shrink.failed", { n: bad, mb: SHRINK_MAX_MB });
      if (over) msg += (msg ? " " : "") + tfmt("shrink.over", { n: over });
      transientNote(msg || t("toast.opFail"));
    }, function () { transientNote(t("toast.opFail")); })
      .then(function () { shrinkBusy = false; setJob(""); io.refresh(); });
  }
  // ---------- «Picture information» (IMG-META, image tools study P6) ----------
  // Creator, copyright, credit, title and description of the selected
  // JPEG/PNG/WebP pictures, read from and written into each file's XMP
  // by ../imgmeta.js (the picture itself stays byte for byte, the AI
  // mark stays, a file with Content Credentials is left alone). One
  // picture: its fields, an empty field removes it. Several: only the
  // fields filled in are written, the rest stay as each file has them.
  var META_MAX_MB = 200, metaBusy = false;
  function metaPaths() {
    var dirs = {};
    lastEntries.forEach(function (e) { if (e.dir) dirs[entryPath(e)] = true; });
    return selectionPaths().filter(function (p) {
      return !dirs[p] && !CORE.isTrashPath(p) && /\.(jpe?g|jfif|png|webp)$/i.test(baseName(p));
    });
  }
  function metaLib() {
    return cleanScript("../imgmeta.js", function () { return !!window.orosImgMeta; }).then(function () { return window.orosImgMeta; });
  }
  function metaDialog() {
    var paths = metaPaths(), io = DISK_IO;
    if (!paths.length) return;
    if (metaBusy) { transientNote(t("zip.busy")); return; }
    var M, first = { fields: {}, c2pa: false, ai: false };
    metaLib().then(function (lib) {
      M = lib;
      if (paths.length > 1) return null;
      return io.stat(paths[0]).then(function (st) {
        if (st && st.size > META_MAX_MB * 1048576) return null;
        return io.read(paths[0]).then(function (b) { return b.arrayBuffer(); }).then(function (ab) { first = M.read(new Uint8Array(ab)); });
      });
    }).then(function () { metaForm(paths, M, first); }, function () { transientNote(t("toast.opFail")); });
  }
  function metaForm(paths, M, first) {
    var old = $("dlg-meta");
    if (old) old.remove();
    var one = paths.length === 1;
    var dlg = document.createElement("dialog");
    dlg.id = "dlg-meta";
    dlg.className = "f-dialog";
    var form = document.createElement("form");
    form.method = "dialog";
    form.autocomplete = "off";
    var h = document.createElement("h3");
    h.textContent = one ? tfmt("meta.title1", { name: baseName(paths[0]) }) : tfmt("meta.titleN", { n: paths.length });
    form.appendChild(h);
    var grid = document.createElement("div");
    grid.className = "batch-grid";
    var inputs = {};
    M.FIELDS.forEach(function (k) {
      var i = k === "description" ? document.createElement("textarea") : batchInput("text", k);
      if (k === "description") { i.name = k; i.rows = 3; i.spellcheck = true; }
      i.maxLength = M.MAX[k];
      i.value = one ? first.fields[k] || "" : "";
      if (!one) i.placeholder = t("meta.keep");
      else if (k === "creator") i.placeholder = t("meta.creatorHint");
      inputs[k] = batchField(grid, "meta.f." + k, i);
    });
    form.appendChild(grid);
    var note = document.createElement("p");
    note.className = "batch-hint";
    note.textContent = t(one ? "meta.note1" : "meta.noteN");
    form.appendChild(note);
    if (one && first.ai) {
      var ai = document.createElement("p");
      ai.className = "batch-hint";
      ai.textContent = t("meta.ai");
      form.appendChild(ai);
    }
    if (one && first.c2pa) {
      var cp = document.createElement("p");
      cp.className = "hint clean-warn";
      cp.textContent = t("meta.c2pa");
      form.appendChild(cp);
    }
    var row = document.createElement("div");
    row.className = "dlg-row";
    var cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = t("dlg.cancel");
    cancel.addEventListener("click", function () { dlg.close(); });
    var go = document.createElement("button");
    go.type = "submit";
    go.className = "primary";
    go.textContent = t("meta.save");
    go.disabled = one && first.c2pa;
    row.appendChild(cancel);
    row.appendChild(go);
    form.appendChild(row);
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var f = {};
      M.FIELDS.forEach(function (k) {
        var v = inputs[k].value.trim();
        if (one ? v !== (first.fields[k] || "") : v) f[k] = v;
      });
      dlg.close();
      if (Object.keys(f).length) metaRun(paths, M, f);
    });
    dlg.appendChild(form);
    dlg.addEventListener("close", function () { dlg.remove(); });
    document.body.appendChild(dlg);
    try { dlg.showModal(); } catch (e) { dlg.setAttribute("open", ""); }
  }
  function metaRun(paths, M, f) {
    var io = DISK_IO, n = { xmp: 0, same: 0, c2pa: 0, bad: 0 };
    metaBusy = true;
    setJob(tfmt("meta.working", { n: 0, t: paths.length }));
    paths.reduce(function (ch, p, i) {
      return ch.then(function () {
        return io.stat(p).then(function (st) {
          if (st && st.size > META_MAX_MB * 1048576) { n.bad++; return; }
          return io.read(p).then(function (b) { return b.arrayBuffer(); }).then(function (ab) {
            var r = M.write(new Uint8Array(ab), f);
            if (r.how === "xmp") {
              return io.write(p, new Blob([r.bytes], { type: { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" }[M.kindOf(r.bytes)] }))
                .then(function () { io.done(p); n.xmp++; });
            }
            if (r.how === "same") n.same++;
            else if (r.how === "c2pa") n.c2pa++;
            else n.bad++;
          });
        }).catch(function () { n.bad++; }).then(function () { setJob(tfmt("meta.working", { n: i + 1, t: paths.length })); });
      });
    }, Promise.resolve()).then(function () {
      var msg = [];
      if (n.xmp) msg.push(tfmt("meta.done", { n: n.xmp }));
      if (n.same) msg.push(tfmt("meta.same", { n: n.same }));
      if (n.c2pa) msg.push(tfmt("meta.skipC2pa", { n: n.c2pa }));
      if (n.bad) msg.push(tfmt("meta.failed", { n: n.bad, mb: META_MAX_MB }));
      transientNote(msg.join(" ") || t("toast.opFail"));
    }).then(function () { metaBusy = false; setJob(""); io.refresh(); });
  }
  // ---------- «Check PDF» and «Make PDF smaller» (PDF-Q, image tools P7) ----------
  // qpdf (../vendor/qpdf, WebAssembly) in pdfq-worker.js, with the fixed
  // argument lists of pdfq-core.js. A check reports; a smaller copy
  // "name (small).pdf" goes next to the original, which stays.
  var PDFQ_MAX_MB = 200, pdfqBusy = false, pdfqW = null, pdfqSeq = 0, pdfqWait = {};
  function pdfqPaths() {
    var dirs = {};
    lastEntries.forEach(function (e) { if (e.dir) dirs[entryPath(e)] = true; });
    return selectionPaths().filter(function (p) { return !dirs[p] && !CORE.isTrashPath(p) && /\.pdf$/i.test(baseName(p)); });
  }
  function pdfqJob(msg) {
    if (!pdfqW) {
      pdfqW = new Worker("pdfq-worker.js");
      pdfqW.onmessage = function (ev) {
        var m = ev.data || {}, w = pdfqWait[m.id];
        if (w) { delete pdfqWait[m.id]; w(m); }
      };
      pdfqW.onerror = function () {
        Object.keys(pdfqWait).forEach(function (k) { var w = pdfqWait[k]; delete pdfqWait[k]; w({ ok: false, error: "fail" }); });
        try { pdfqW.terminate(); } catch (e) {}
        pdfqW = null;
      };
    }
    var id = ++pdfqSeq;
    return new Promise(function (res) {
      pdfqWait[id] = res;
      msg.id = id;
      pdfqW.postMessage(msg, [msg.bytes]);
    });
  }
  function pdfqRead(path, io) {
    return io.stat(path).then(function (st) {
      if (st && st.size > PDFQ_MAX_MB * 1048576) throw new Error("big");
      return io.read(path);
    }).then(function (b) { return b.arrayBuffer(); });
  }
  function pdfqEach(paths, label, one) {
    var io = DISK_IO, results = [];
    if (pdfqBusy) { transientNote(t("zip.busy")); return Promise.resolve(null); }
    pdfqBusy = true;
    setJob(tfmt(label, { n: 0, t: paths.length }));
    return paths.reduce(function (ch, p, i) {
      return ch.then(function () { return one(p, io); }).then(function (r) {
        results.push(r);
        setJob(tfmt(label, { n: i + 1, t: paths.length }));
      });
    }, Promise.resolve()).then(function () { return results; }, function () { return results; })
      .then(function (r) { pdfqBusy = false; setJob(""); return r; });
  }
  function pdfCheck() {
    var paths = pdfqPaths().slice(0, 20);
    if (!paths.length) return;
    pdfqEach(paths, "pdfq.checking", function (p, io) {
      var name = baseName(p);
      return pdfqRead(p, io).then(function (ab) { return pdfqJob({ job: "check", bytes: ab }); }).then(function (m) {
        return m.ok ? { name: name, check: m.check, pages: m.pages || 0 } : { name: name, err: "fail" };
      }, function (e) { return { name: name, err: e && e.message === "big" ? "big" : "fail" }; });
    }).then(function (results) { if (results) pdfCheckReport(results); });
  }
  function pdfCheckReport(results) {
    var old = $("dlg-pdfq");
    if (old) old.remove();
    var dlg = document.createElement("dialog");
    dlg.id = "dlg-pdfq";
    dlg.className = "f-dialog";
    var h = document.createElement("h3");
    h.textContent = t("pdfq.title");
    dlg.appendChild(h);
    results.forEach(function (r) {
      var box = document.createElement("div");
      box.className = "clean-file";
      var p = document.createElement("p");
      var st = r.err ? (r.err === "big" ? "big" : "fail") : r.check.state;
      p.textContent = tfmt("pdfq." + st, { name: r.name, mb: PDFQ_MAX_MB });
      box.appendChild(p);
      if (r.check && st !== "locked") {
        var bits = [];
        if (r.check.version) bits.push(tfmt("pdfq.version", { v: r.check.version }));
        if (r.pages) bits.push(tfmt("pdfq.pages", { n: r.pages }));
        if (r.check.encrypted) bits.push(t("pdfq.encrypted"));
        if (r.check.linearized) bits.push(t("pdfq.linearized"));
        if (bits.length) { var i2 = document.createElement("p"); i2.className = "hint"; i2.textContent = bits.join(" · "); box.appendChild(i2); }
      }
      if (r.check && r.check.problems.length) {
        var ul = document.createElement("ul");
        r.check.problems.slice(0, 8).forEach(function (x) { var li = document.createElement("li"); li.textContent = x; ul.appendChild(li); });
        box.appendChild(ul);
      }
      dlg.appendChild(box);
    });
    var note = document.createElement("p");
    note.className = "hint";
    note.textContent = t("pdfq.note");
    dlg.appendChild(note);
    var row = document.createElement("div");
    row.className = "dlg-row";
    var ok = document.createElement("button");
    ok.type = "button";
    ok.className = "primary";
    ok.textContent = t("dlg.ok");
    ok.addEventListener("click", function () { dlg.close(); });
    row.appendChild(ok);
    dlg.appendChild(row);
    dlg.addEventListener("close", function () { dlg.remove(); });
    document.body.appendChild(dlg);
    try { dlg.showModal(); } catch (e) { dlg.setAttribute("open", ""); }
  }
  function pdfSmallDialog() {
    var paths = pdfqPaths();
    if (!paths.length) return;
    if (pdfqBusy) { transientNote(t("zip.busy")); return; }
    var old = $("dlg-pdfsmall");
    if (old) old.remove();
    var dlg = document.createElement("dialog");
    dlg.id = "dlg-pdfsmall";
    dlg.className = "f-dialog";
    var form = document.createElement("form");
    form.method = "dialog";
    var h = document.createElement("h3");
    h.textContent = tfmt("pdfq.smallTitle", { n: paths.length });
    form.appendChild(h);
    var level = (prefs && prefs.pdfq === "pictures") ? "pictures" : "lossless";
    ["lossless", "pictures"].forEach(function (k) {
      var l = document.createElement("label");
      l.className = "batch-check";
      var r = document.createElement("input");
      r.type = "radio"; r.name = "pdfq-level"; r.value = k; r.checked = k === level;
      l.appendChild(r);
      l.appendChild(document.createTextNode(" " + t("pdfq." + k)));
      form.appendChild(l);
    });
    var note = document.createElement("p");
    note.className = "batch-hint";
    note.textContent = t("pdfq.smallNote");
    form.appendChild(note);
    var row = document.createElement("div");
    row.className = "dlg-row";
    var cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = t("dlg.cancel");
    cancel.addEventListener("click", function () { dlg.close(); });
    var go = document.createElement("button");
    go.type = "submit";
    go.className = "primary";
    go.textContent = t("pdfq.go");
    row.appendChild(cancel);
    row.appendChild(go);
    form.appendChild(row);
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var pick = form.querySelector("input[name=pdfq-level]:checked");
      var lv = pick && pick.value === "pictures" ? "pictures" : "lossless";
      prefs.pdfq = lv;
      savePrefs();
      dlg.close();
      pdfSmallRun(paths, lv);
    });
    dlg.appendChild(form);
    dlg.addEventListener("close", function () { dlg.remove(); });
    document.body.appendChild(dlg);
    try { dlg.showModal(); } catch (e) { dlg.setAttribute("open", ""); }
  }
  function pdfSmallRun(paths, level) {
    pdfqEach(paths, "pdfq.working", function (p, io) {
      var name = baseName(p), before = 0;
      return pdfqRead(p, io).then(function (ab) {
        before = ab.byteLength;
        return pdfqJob({ job: "smaller", level: level, bytes: ab });
      }).then(function (m) {
        if (!m.ok) return { name: name, err: m.error === "locked" ? "locked" : "fail" };
        var out = new Uint8Array(m.bytes);
        if (out.length >= before) return { name: name, same: true };
        var parent = io.parent(p);
        return io.list(parent).then(function (list) {
          var nm = uniqueName(name.replace(/\.pdf$/i, "") + " (small).pdf", list.map(function (e) { return e.name; }));
          var dst = join(parent, nm);
          return io.write(dst, new Blob([out], { type: "application/pdf" })).then(function () {
            io.done(dst);
            return { name: name, out: nm, before: before, after: out.length };
          });
        });
      }, function (e) { return { name: name, err: e && e.message === "big" ? "big" : "fail" }; });
    }).then(function (results) {
      if (!results) return;
      var ok = results.filter(function (r) { return r.out; }), b = 0, a = 0, msg = [];
      ok.forEach(function (r) { b += r.before; a += r.after; });
      if (ok.length) msg.push(tfmt("pdfq.saved", { n: ok.length, a: fmtKB(b), b: fmtKB(a) }));
      var same = results.filter(function (r) { return r.same; }).length;
      if (same) msg.push(tfmt("pdfq.same", { n: same }));
      var locked = results.filter(function (r) { return r.err === "locked"; }).length;
      if (locked) msg.push(tfmt("pdfq.lockedN", { n: locked }));
      var bad = results.filter(function (r) { return r.err && r.err !== "locked"; }).length;
      if (bad) msg.push(tfmt("pdfq.failed", { n: bad, mb: PDFQ_MAX_MB }));
      transientNote(msg.join(" ") || t("toast.opFail"));
      DISK_IO.refresh();
    });
  }
  // ---------- LOCAL-TOOLS (image tools study P10, Chris 2026-12-21):
  // a program on this computer (Ghostscript, Tesseract, FFmpeg…) through
  // orOS Bridge, closed list (../localtools.js). Outputs go next to the
  // originals under new names; the originals stay as they are. Each job
  // also names its way inside orOS, which works without the program.
  var LT_MAX_MB = 4096;
  function localToolPaths() {
    var dirs = {};
    lastEntries.forEach(function (e) { if (e.dir) dirs[entryPath(e)] = true; });
    return selectionPaths().filter(function (p) { return !dirs[p] && !CORE.isTrashPath(p); });
  }
  function localToolsHere() {
    // orOS Bridge runs on a computer; phones and tablets have none
    var ua = (navigator.userAgent || "");
    return !/Android|iPhone|iPad|Mobile/i.test(ua);
  }
  function localTools() {
    var paths = localToolPaths().slice(0, 50), io = DISK_IO;
    if (!paths.length) return;
    cleanScript("../localtools.js", function () { return !!window.OrosLocalTools; }).then(function () {
      var LT = window.OrosLocalTools;
      if (!LT.actionsFor(paths.map(baseName)).length) { transientNote(t("lt.none")); return; }
      return paths.reduce(function (ch, p) {
        return ch.then(function (acc) {
          return io.stat(p).then(function (st) {
            if (st && st.size > LT_MAX_MB * 1048576) throw new Error("big");
            return io.read(p);
          }).then(function (b) { acc.push({ name: baseName(p), blob: b, path: p }); return acc; });
        });
      }, Promise.resolve([])).then(function (files) {
        return LT.dialog({
          doc: document, files: files, lang: LANG,
          save: function (name, blob, src) {
            var parent = io.parent(src.path);
            return io.list(parent).then(function (list) {
              var nm = uniqueName(name, list.map(function (e) { return e.name; }));
              var dst = join(parent, nm);
              return io.write(dst, blob).then(function () { io.done(dst); DISK_IO.refresh(); return nm; });
            });
          },
          inside: function (key, fl) { localInside(key, fl.map(function (f) { return f.path; })); },
          guide: function (id) {
            try { window.parent.document.dispatchEvent(new window.parent.CustomEvent("oros-help-open", { detail: "t/tool-" + id })); } catch (e) {}
          }
        });
      }, function () { transientNote(tfmt("lt.big", { mb: LT_MAX_MB })); });
    }, function () { transientNote(t("toast.opFail")); });
  }
  // The way inside orOS for a job (the selection is unchanged).
  function localInside(key, paths) {
    function open(app, o) { try { window.parent.__orosOpenAt(app, o || {}); } catch (e) {} }
    if (key === "pdfSmall") pdfSmallDialog();
    else if (key === "pdfCheck") pdfCheck();
    else if (key === "meta") metaDialog();
    else if (key === "image") shrinkDialog();
    else if (key === "ocr") open("scanpdf", { paths: paths });
    else if (key === "doc") convertSelection();
    else if (key === "cmyk" || key === "upscale") openInApp(paths[0], false);
    else if (key === "media") open("montage");
    else if (key === "render") open("mockups");
  }
  function cleanReport(results) {
    var old = document.getElementById("dlg-clean");
    if (old) old.remove();
    var dlg = document.createElement("dialog");
    dlg.id = "dlg-clean";
    var h = document.createElement("h3");
    h.textContent = t("clean.title");
    dlg.appendChild(h);
    results.forEach(function (r) {
      var box = document.createElement("div");
      box.className = "clean-file";
      var p = document.createElement("p");
      if (r.err) p.textContent = tfmt(r.err === "encrypted" ? "clean.encrypted" : r.err === "big" ? "clean.big" : "clean.fail", { name: r.name, mb: CLEAN_MAX_MB });
      else if (!r.removed.length) p.textContent = tfmt("clean.none", { name: r.name });
      else p.textContent = tfmt("clean.saved", { name: r.out });
      box.appendChild(p);
      if (r.removed && r.removed.length) {
        var ul = document.createElement("ul");
        r.removed.forEach(function (k) { var li = document.createElement("li"); li.textContent = t("clean.r." + k); ul.appendChild(li); });
        box.appendChild(ul);
      }
      (r.warn || []).forEach(function (k) {
        var w = document.createElement("p");
        w.className = "hint clean-warn";
        w.textContent = t("clean.w." + k);
        box.appendChild(w);
      });
      dlg.appendChild(box);
    });
    var hint = document.createElement("p");
    hint.className = "clean-note";
    hint.textContent = t("clean.check");
    dlg.appendChild(hint);
    var menu = document.createElement("menu");
    var sp = document.createElement("span");
    sp.className = "spacer";
    var ok = document.createElement("button");
    ok.type = "button";
    ok.setAttribute("data-k", "clean-ok");
    ok.textContent = t("clean.ok");
    ok.addEventListener("click", function () { dlg.close(); dlg.remove(); });
    menu.appendChild(sp);
    menu.appendChild(ok);
    dlg.appendChild(menu);
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  // "Send with Transfer…": the selected files and folders go to the
  // Transfer app's list (TRANSFER-1 wave 2), only when it is installed.
  function transferPaths() {
    var env = null;
    try { env = window.parent && window.parent !== window ? window.parent.orosTodayEnv : null; } catch (e) {}
    if (!env || typeof env.apps !== "function" ||
        !env.apps().some(function (a) { return a && a.id === "transfer"; })) return [];
    return selectionPaths().filter(function (p) { return !CORE.isTrashPath(p); });
  }
  function sendWithTransfer() {
    var paths = transferPaths();
    if (!paths.length) return;
    try { window.parent.__orosOpenAt("transfer", { send: paths }); } catch (e) {}
  }
  // Rows of the Recent and Trash views carry their own full path.
  function entryPath(e) { return e.path || join(cwd, e.name); }

  // ---------- 3. FS bridge ----------

  function FS() {
    return (window.parent && window.parent.orosFS) || window.orosFS;
  }

  function join(parent, name) {
    return parent === "/" ? "/" + name : parent + "/" + name;
  }

  function isAvailable() {
    var fs = FS();
    return !!(fs && typeof fs.ls === "function");
  }

  // raw === true keeps the hidden folders at the root: the Trash
  // (/internal/.trash) and the text Documents reads (/internal/.docs);
  // every view, chooser and search of this app leaves them out.
  var HIDDEN_ROOT = [".trash", ".docs"];
  function fsList(path, raw) {
    // Opened on its own (?standalone) there is no orOS file system: a
    // rejected promise, never a TypeError, so callers show their fallback.
    if (!isAvailable()) return Promise.reject(new Error("orosFS missing"));
    return FS().ls(path).then(function (list) {
      var dirs = [], files = [];
      (list || []).forEach(function (e) {
        if (!raw && path === ROOT && HIDDEN_ROOT.indexOf(e.name) !== -1) return;
        (e.dir ? dirs : files).push(e);
      });
      var byName = function (a, b) { return a.name < b.name ? -1 : 1; };
      dirs.sort(byName);
      files.sort(byName);
      return dirs.concat(files);
    });
  }

  // ---------- 4. Navigation + render orchestration ----------

  function refresh() {
    viewSync();
    applyViewChrome();
    paneSoon();
    if (tabsList().length > 1) tabsPaint(view === "files" ? cwd : null);
    if (!colsOn()) colsPaint();   // other places and searches: no columns
    if (view === "trash") { renderTrashView(); return; }
    if (view === "recent") { renderRecentView(); return; }
    if (view === "tag") { renderTagView(); return; }
    if (view === "smart") { renderSmartView(); return; }
    // Active search → re-run search render instead of a plain list
    if (searchQuery !== null) { runSearch(searchQuery); return; }

    var token = ++renderToken;
    setStatusLoading();
    paintDriveBar(cwd);
    colsPaint();
    listView(cwd).then(function (entries) {
      if (token !== renderToken) return;      // superseded mid-flight
      var sorted = applySort(entries);
      hiddenCount = 0;
      if (!prefs.hidden) sorted = sorted.filter(function (x) { if (!CORE.isHiddenName(x.name)) return true; hiddenCount++; return false; });
      filtTotal = sorted.length;
      if (filtActive()) sorted = CORE.filterEntries(sorted, filt);
      if (filtActive() || hiddenCount) {
        var shownP = {};
        sorted.forEach(function (x) { shownP[entryPath(x)] = 1; });
        for (var sp in selectedPaths) if (!shownP[sp]) delete selectedPaths[sp];   // what the filter or L9 hides is not selected
      }
      lastEntries = sorted;
      colsApplyPick(sorted);
      renderEntries(sorted);
      colsFocus();
      if (filtActive() && filtTotal) $("empty").hidden = true;
      filtCount();
      renderStatus(sorted.length);
      renderRecentsMaybe();
      fillStats(sorted, token);
    }).catch(function (e) {
      if (token !== renderToken) return;
      lastEntries = [];
      renderEntries([]);
      renderStatus(0);
      // FL-7: any failure that is NOT "this folder does not exist"
      // means the disk itself did not answer (fs.js EIO: the pinned
      // backend could not be opened). An empty list under the words
      // "This folder is empty" would be a lie — and an invitation to
      // start over on top of files that are still there.
      if (!e || e.code !== "ENOENT") {
        showDiskDown();
        return;
      }
      if (e && e.code === "ENOENT") {
        prefs.last = ROOT;
        savePrefs();   // FL-8: persist the fallback — no ghost-folder loop after reboot
        // #11 FIX: do NOT reset sortField/sortAsc here (ghost folder protection)
        cwd = ROOT;
        clearSelection();
        refresh();
      }
    });
    renderTree();
    renderCrumbs();
    updateActionButtons();
  }

  // F1 DRIVE-ONE (2026-12-12): one Drive. A folder of /internal/Drive
  // lists the disk and, from files/drive.js, the files orOS Drive keeps
  // in the cloud only (vault.js VD-OD) with a cloud mark; a folder that
  // is only in the cloud is not on the disk at all, so its missing disk
  // folder is an empty disk listing, not "no such folder".
  function listView(path) {
    var d = drv();
    if (!d || !d.inDrive(path)) return fsList(path);
    return Promise.all([
      fsList(path).catch(function (e) { if (e && e.code === "ENOENT") return null; throw e; }),
      d.rows(path).catch(function () { return []; })
    ]).then(function (r) {
      var local = r[0], cloud = r[1] || [];
      if (local === null && !cloud.length) {
        var err = new Error("ENOENT " + path); err.code = "ENOENT"; throw err;
      }
      local = local || [];
      var have = {};
      local.forEach(function (e) { have[e.name] = true; });
      cloud.forEach(function (c) { if (!have[c.name]) local.push(c); });
      return typeof d.decorate === "function" ? d.decorate(path, local).catch(function () { return local; }) : local;
    });
  }
  function inDrive(p) { var d = drv(); return !!(d && d.inDrive(p)); }
  function anyInDrive(paths) { return (paths || []).some(inDrive); }
  function paintDriveBar(path) { var d = drv(); if (d) d.paint(view === "files" ? path : ""); }
  // Before a command that reads or moves files of the selection: the
  // cloud-only ones come down first (drive.js ensureLocal).
  function needLocal(paths) {
    var d = drv();
    if (!d || !anyInDrive(paths)) return Promise.resolve(true);
    return d.ensureLocal(paths, setJob).then(function (ok) {
      if (ok) forceStorageRecalc();
      return ok;
    });
  }
  // F1: commands that read or move the files themselves. Delete,
  // favourites, tags, copy name/path, open folder and expiry work on
  // cloud-only rows as they are.
  var NEED_LOCAL = { "pv.title": true };
  ["openWith", "dupes", "download", "moveTo", "copyTo", "sendApp", "sendAlbum",
   "toDocs", "toDropbox", "toComputer", "zip", "extract", "convert", "convertAny", "pdfTools",
   "transfer", "clean", "copyContent"].forEach(function (k) { NEED_LOCAL["menu." + k] = true; });
  function withLocal(fn) {
    return function () {
      var args = arguments, self = this;
      needLocal(selectionPaths()).then(function (ok) {
        if (ok) { refreshKeepSel(); fn.apply(self, args); }
      });
    };
  }
  // The rows of the folder are on the disk now: their cloud marks go,
  // the selection stays.
  function refreshKeepSel(paths) {
    var on = {};
    (paths || selectionPaths()).forEach(function (p) { on[p] = true; });
    lastEntries.forEach(function (e) { if (e.cloud && !e.dir && on[entryPath(e)]) e.cloud = false; });
    var rows = $("entries") ? $("entries").querySelectorAll(".entry.cloud") : [];
    for (var i = 0; i < rows.length; i++) {
      if (!on[rows[i].dataset.path]) continue;
      rows[i].classList.remove("cloud");
      var bd = rows[i].querySelector(".cloud-badge");
      if (bd) bd.remove();
    }
  }

  function showDiskDown() {
    var em = $("empty");
    if (em) {
      em.hidden = false;
      var a = em.querySelector("span"), b = em.querySelector("small");
      if (a) a.textContent = t("disk.down");
      if (b) b.textContent = t("disk.downHint");
    }
    hideRecents();
    ["new-folder", "new-file", "pick-files"].forEach(function (id) {
      var el = $(id);
      if (el) { el.disabled = true; el.dataset.down = "1"; }
    });
  }

  function navigate(path) {
    leavePlaces(null);
    navHistPush(path);
    tabNote(path);
    filtReset();
    view = "files";
    cwd = path;
    if (selectMode) setSelectMode(false);
    clearSelection();
    // FB2: exactly ONE listing fetch per navigation. When a search
    // is active, clearSearch() re-fetches the real listing itself;
    // otherwise this refresh() is the only one. (Previously BOTH
    // ran: clearSearch's unconditional refresh + this one.)
    var hadSearch = (searchQuery !== null);
    if (hadSearch) clearSearch();
    prefs.last = path;
    savePrefs();
    if (!hadSearch) refresh();
    contNote();
  }

  // CONT-1 W3: tell the shell which folder is open (continue.js keeps the
  // path and the folder's name only, never a listing). The top folder and
  // the trash are not worth continuing. On navigating, and once at the
  // first tap or key after the start; nothing before that, so a restored
  // folder never hides the one from the other device.
  var contLive = false;
  function contNote() {
    if (!contLive) return;
    try {
      var W = window.parent !== window ? window.parent.orosContinue : null;
      if (!W || view !== "files" || typeof cwd !== "string" || cwd.indexOf(ROOT + "/") !== 0 || CORE.isTrashPath(cwd)) return;
      var name = cwd.replace(/\/+$/, "");
      name = name.slice(name.lastIndexOf("/") + 1);
      if (name) W.note("files", { target: { path: cwd, dir: 1 }, title: name });
    } catch (e) {}
  }
  (function () {
    if (typeof document === "undefined") return;   // Node tests load parts of this file
    var once = function () {
      document.removeEventListener("pointerdown", once, true);
      document.removeEventListener("keydown", once, true);
      contLive = true;
      contNote();
    };
    document.addEventListener("pointerdown", once, true);
    document.addEventListener("keydown", once, true);
  })();

  function clearSelection() {
    selectedPaths = {};
    anchorIndex = -1;
    var rows = $("entries") ? $("entries").querySelectorAll(".entry") : [];
    for (var i = 0; i < rows.length; i++) rows[i].classList.remove("selected");
    updateActionButtons();
  }

  function updateActionButtons() {
    infoPaintSoon();
    colsPreviewSoon();
    paneActs();
    var n = selectionCount();
    var special = view !== "files";
    $("up").disabled = (cwd === ROOT && !special);
    $("rename").disabled = (n < 1 || view === "trash");
    $("delete").disabled = (n === 0);
    $("delete").classList.toggle("danger-arm", n > 0);
    var more = $("more-actions");
    if (more) more.disabled = (n === 0);
    ["new-folder", "new-file", "pick-files"].forEach(function (id) {
      var el = $(id);
      if (el && special) el.disabled = true;
      else if (el && el.dataset.down !== "1") el.disabled = false;
    });
    renderSelBar();
  }

  // ---------- 5. Folder tree render (lazy, expanded, DROP TARGETS) ----------

  function renderTree() {
    var host = $("tree-root");
    var token = renderToken;
    host.innerHTML = "";
    host.appendChild(makeQuickSection());
    // F3 order (Chris 2026-12-12): where files live first (Files, Drive,
    // Local disk, Dropbox), then the views over them (Photos, Archive,
    // Duplicates) and the Trash.
    var g1 = document.createElement("div");
    g1.className = "tree-group";
    g1.appendChild(makeTreeNode(ROOT, t("tree.root"), 0, token));
    var dv = drv();
    if (dv) {
      var dnode = makeTreeNode(dv.root(), dv.t("place"), 0, token);
      dnode.classList.add("drv-tree");
      var og = dnode.querySelector(".glyph");
      if (og) og.parentNode.replaceChild(dv.glyph(), og);
      g1.appendChild(dnode);
    }
    var pc = cmp();
    if (pc) g1.appendChild(pc.treeNode());
    var d = dbx();
    if (d) g1.appendChild(d.treeNode());
    host.appendChild(g1);
    var g2 = document.createElement("div");
    g2.className = "tree-group";
    var ph = photos();
    g2.appendChild(ph ? ph.treeNode() : photosStubNode());
    var dc = docs();
    g2.appendChild(dc ? dc.treeNode() : docsStandIn());
    var dp = dupes();
    g2.appendChild(dp ? dp.treeNode() : dupesStubNode());
    var spc = space();
    g2.appendChild(spc ? spc.treeNode() : spaceStubNode());
    g2.appendChild(makeSpecialNode("trash", t("tree.trash"), TRASH_SVG));
    host.appendChild(g2);
  }

  // The whole Dropbox (files/dropbox.js): a second place in the tree,
  // read-only, outside the disk. Absent script = no Dropbox node.
  function dbx() {
    var d = window.OrosFilesDropbox;
    return (d && typeof d.treeNode === "function") ? d : null;
  }
  function dbxActive() { var d = dbx(); return !!(d && d.isActive()); }

  // orOS Drive folders, on demand (files/drive.js, vault.js VD-OD).
  function drv() {
    var d = window.OrosFilesDrive;
    return (d && typeof d.rows === "function") ? d : null;
  }
  // This computer's own folders and disks (files/computer.js, orOS USB
  // only: the launcher's /__oros/fs/ API). Never synced.
  function cmp() {
    var c = window.OrosFilesComputer;
    return (c && typeof c.treeNode === "function") ? c : null;
  }
  // The Documents archive (files/docs.js, docs-core.js): a place of
  // its own over files of the disk, details synced in "files-docs".
  function docs() {
    var d = window.OrosFilesDocs;
    return (d && typeof d.treeNode === "function") ? d : null;
  }
  // The Photos timeline (files/photos.js, photos-core.js): every photo
  // and video of the disk by the day it was taken; device-local only.
  function photos() {
    var p = window.OrosFilesPhotos;
    return (p && typeof p.treeNode === "function") ? p : null;
  }
  // Duplicates (files/dupes.js, dupes-core.js): exact duplicates of
  // the disk or of one folder; device-local, loaded on first use.
  function dupes() {
    var d = window.OrosFilesDupes;
    return (d && typeof d.treeNode === "function") ? d : null;
  }
  // Space (files/space.js, space-core.js, SPACE-1): what takes room on
  // the disk or This computer, and Free up space; loaded on first use.
  function space() {
    var d = window.OrosFilesSpace;
    return (d && typeof d.treeNode === "function") ? d : null;
  }
  // Places shown instead of the disk. Each module has treeNode(),
  // isActive() and leave(); a new place (Photos, …) adds its global
  // name here and calls ctx.onEnter (= leavePlaces(itself)) on enter.
  var PLACE_GLOBALS = ["OrosFilesDropbox", "OrosFilesComputer", "OrosFilesDocs", "OrosFilesPhotos", "OrosFilesDupes", "OrosFilesSpace"];
  function places() {
    var out = [];
    PLACE_GLOBALS.forEach(function (g) {
      var p = window[g];
      if (p && typeof p.isActive === "function" && typeof p.leave === "function") out.push(p);
    });
    return out;
  }
  function leavePlaces(except) {
    places().forEach(function (p) { if (p !== except && p.isActive()) p.leave(); });
  }
  function placeActive() {
    return places().some(function (p) { return p.isActive(); });
  }
  // Album items keyed by path follow a move (albums-core carry); the
  // Photos scripts load for it only where albums are stored.
  function photosCarry(from, to) {
    var ph = photos();
    if (ph && typeof ph.carry === "function") { ph.carry(from, to); return; }
    var has = false;
    try { var raw = JSON.parse(localStorage.getItem("oros-files-albums") || "null"); has = !!(raw && raw.albums && raw.albums.length); } catch (e) {}
    if (has) loadPhotos().then(function (p) { if (p && p.carry) p.carry(from, to); }, function () {});
  }
  // Tags on every file (files/tags.js): loaded with Documents.
  function tags() {
    var g = window.OrosFilesTags;
    return (g && typeof g.tagsFor === "function") ? g : null;
  }
  function tagsCarry(from, to) {
    var tg = tags();
    if (tg) tg.carry(from, to);
    else if (docsStored()) loadDocs(function () { var g = tags(); if (g) g.carry(from, to); });
  }
  function tagsDrop(p) {
    var tg = tags();
    if (tg) tg.dropPath(p);
    else if (docsStored()) loadDocs(function () { var g = tags(); if (g) g.dropPath(p); });
  }
  function docsCarry(from, to) {
    var dc = docs();
    if (dc && typeof dc.carry === "function") dc.carry(from, to);
    else if (docsStored()) loadDocs(function (d) { if (d && d.carry) d.carry(from, to); });
  }

  // Documents loads on demand (first-open budget, .github/qa/budget.json):
  // at boot only where it was open last time or holds documents, else
  // when its node or "Add to Documents" is first used.
  // Tags (tags-core.js, tags.js) come with them: their list is Documents'.
  var DOCS_SCRIPTS = ["docs-core.js", "docs-text.js", "docs-due.js", "docs.js", "tags-core.js", "tags.js"];   // docs.js loads docs-read.js itself
  var docsWaiters = null;
  function docsStored() {
    try {
      var v = localStorage.getItem("oros-files-docs-view");
      if (v && JSON.parse(v).on) return true;
      if (localStorage.getItem("oros-files-docs-inbox")) return true;      // Scanner & PDF left some
      // A fresh device: the sync has these slices waiting for Files
      // (sync.js carry mailbox, same origin) until the scripts register them.
      // (SY-Z: the mailbox may be packed, so the shell's engine reads it.)
      var os = null;
      try { os = window.parent && window.parent.orosSync; } catch (e) { os = null; }
      if (os && typeof os.carryPeek === "function") {
        if (os.carryPeek("files-docs") || os.carryPeek("files-tags")) return true;
      } else {
        var carry = localStorage.getItem("oros-remote-carry");
        if (carry && carry.charAt(0) === "{") { var co = JSON.parse(carry); if (co && (co["files-docs"] || co["files-tags"])) return true; }
      }
      var tg = localStorage.getItem("oros-files-tags");                   // tags on files, smart folders
      if (tg) { var to = JSON.parse(tg); if (to && ((to.files && to.files.length) || (to.smart && to.smart.length))) return true; }
      var raw = localStorage.getItem("oros-files-docs");
      if (!raw) return false;
      var o = JSON.parse(raw);
      return !!(o && ((o.docs && o.docs.length) || (o.tags && o.tags.length)));
    } catch (e) { return false; }
  }
  function loadDocs(cb) {
    if (docs()) { if (cb) cb(docs()); return; }
    if (docsWaiters) { if (cb) docsWaiters.push(cb); return; }
    docsWaiters = cb ? [cb] : [];
    var i = 0;
    if (!document.getElementById("docs-css")) {
      var css = document.createElement("link");
      css.id = "docs-css";
      css.rel = "stylesheet";
      css.href = "docs.css?v=" + encodeURIComponent(SCRIPT_V);
      css.onload = css.onerror = function () { next(); };    // styled before the first paint
      document.head.appendChild(css);
    } else setTimeout(next, 0);
    function done(ok) {
      var list = docsWaiters;
      docsWaiters = null;
      if (ok && docs()) { initDocs(); initTags(); renderTree(); paintTagDots(); }
      list.forEach(function (f) { try { f(docs()); } catch (e) {} });
    }
    function next() {
      if (i >= DOCS_SCRIPTS.length) return done(true);
      var sc = document.createElement("script");
      sc.src = DOCS_SCRIPTS[i++] + "?v=" + encodeURIComponent(SCRIPT_V);
      sc.onload = next;
      sc.onerror = function () { done(false); };
      document.body.appendChild(sc);
    }
  }
  function docsStandIn() {
    var wrap = document.createElement("div");
    wrap.className = "dbx-tree doc-tree";
    wrap.appendChild(makeSpecialNode("docs", t("tree.docs"), DOCS_SVG, function () {
      loadDocs(function (d) { if (d) d.enter(); else transientNote(t("toast.opFail")); });
    }));
    return wrap;
  }

  function initDrive() {
    var dv = drv();
    if (!dv) return;
    dv.init({
      toast: transientNote,
      vault: vaultApi,
      fs: FS,
      names: function () { return names; },
      ops: { start: opStart, step: opStep, end: opEnd },
      onDiskChanged: function () { forceStorageRecalc(); refresh(); },
      onCloudChanged: function () { if (view === "files" && inDrive(cwd)) refresh(); }
    });
  }

  // Wave 3: plain copies of the selection into a Dropbox folder.
  function sendToDropbox() {
    var d = dbx(), paths = selectionPaths();
    if (!d || !d.exportFrom || !paths.length || view === "trash") return;
    d.exportFrom(paths);
  }

  // Copies of the selection into a folder of this computer.
  // BT-FILES: the selected files of the disk to a paired phone (orOS USB;
  // computer.js phoneFrom, folders are skipped there).
  function sendToPhone() {
    var pc = cmp(), paths = selectionPaths().filter(function (x) { return !CORE.isTrashPath(x); });
    if (!pc || typeof pc.phoneFrom !== "function" || !paths.length || view === "trash") return;
    pc.phoneFrom(paths);
  }
  function sendToComputer() {
    var pc = cmp(), paths = selectionPaths();
    if (!pc || !pc.isAvailable() || !paths.length || view === "trash") return;
    pc.exportFrom(paths);
  }

  function initComputer() {
    var pc = cmp();
    if (!pc) return;
    pc.init({
      toast: transientNote,
      closeDrawer: closeTreeDrawer,
      onEnter: function () {
        leavePlaces(cmp());
        view = "files"; setSelectMode(false); clearSelection();
      },
      afterEnter: renderTree,
      onAvailable: renderTree,
      fs: FS,
      fmtKB: fmtKB,
      t: t,
      pickFolder: pickFolderDialog,
      onDiskChanged: function () { forceStorageRecalc(); refresh(); },
      markDirty: markDirty,
      zipCreate: zipCreate,
      zipExtract: zipExtract,
      zipOpen: zipOpen,
      // OPEN-ALL V4: This computer's files open in the same Preview
      preview: function (path, src) { openPreview(path, src); },
      findDupes: openDupes,
      findSpace: openSpace,
      // DRIVE-OPEN: files of folders orOS Drive mirrors open from orOS
      vault: vaultApi,
      openFile: openFileAt,
      openDrive: function (p) { leavePlaces(null); navigate(p); }
    });
  }

  function initDropbox() {
    var d = dbx();
    if (!d) return;
    d.init({
      toast: transientNote,
      dialogHost: dialogHost,
      closeDrawer: closeTreeDrawer,
      onEnter: function () {
        leavePlaces(dbx());
        view = "files"; setSelectMode(false); clearSelection(); renderTree();
      },
      fmtKB: fmtKB,
      fs: FS,
      vault: vaultApi,
      pickFolder: pickFolderDialog,
      diskRoot: ROOT,
      trash: TRASH,
      isImageExt: isImageExt,
      isTextExt: isTextExt,
      mimeFor: function (name) { return isTextExt(name) ? "text/plain" : mimeForExt(extOf(name)); },
      findDupes: openDupes
    });
  }

  function initDocs() {
    var dc = docs();
    if (!dc) return;
    dc.init({
      toast: transientNote,
      undoToast: undoToast,
      closeDrawer: closeTreeDrawer,
      onEnter: function () {
        leavePlaces(docs());
        view = "files"; setSelectMode(false); clearSelection();
      },
      afterEnter: renderTree,
      fs: FS,
      vault: vaultApi,
      dialogHost: dialogHost,
      uniqueName: uniqueName,
      // DOCS-ASK E1: o.page opens a PDF at that page
      preview: function (p, src, o) { recentsTouch(p); openPreview(p, src, o); },
      openFile: openFileAt,
      setJob: setJob,
      zip: { crc32: CORE.crc32, build: CORE.zipBuild },
      zipSafePath: CORE.zipSafePath,
      onChange: function () { renderTree(); paintTagDots(); },
      onDiskChanged: function () { forceStorageRecalc(); markDirty(); },
      pdfOpen: pdfOpen,
      ver: SCRIPT_V
    });
  }

  function initTags() {
    var tg = tags();
    if (!tg || tagsReady) return;
    tagsReady = true;
    tg.init({
      fs: FS,
      vault: vaultApi,
      docs: docs,
      toast: transientNote,
      pickFolder: pickFolderDialog,
      onChange: function () {
        renderTree();
        paintTagDots();
        if (view === "smart" && !placeActive() && !tg.smartFind(smartView)) { leaveSmartView(); return; }
        if ((view === "tag" || view === "smart") && !placeActive()) refresh();
        var ph = photos();
        if (ph && ph.tagsChanged) ph.tagsChanged();
      }
    });
  }
  var tagsReady = false;

  // Tags… on the selection (menu, Select mode): Documents and the
  // tags scripts load the first time.
  function tagSelection() {
    var paths = selectionPaths().filter(function (p) { return !CORE.isTrashPath(p); });
    if (!paths.length || view === "trash") return;
    loadDocs(function () {
      var tg = tags();
      if (tg) tg.edit(paths); else transientNote(t("toast.opFail"));
    });
  }
  // The small coloured dots after a name (renderEntries) and again
  // when the tags change (no new listing).
  function tagDotsFor(path) {
    var tg = tags();
    if (!tg || view === "trash" || CORE.isTrashPath(path)) return null;
    var list = tg.tagsFor(path);
    return list.length ? tg.dots(list) : null;
  }
  function paintTagDots() {
    var ul = $("entries");
    if (!ul || !tags()) return;
    var rows = ul.querySelectorAll(".entry");
    for (var i = 0; i < rows.length; i++) {
      var name = rows[i].querySelector(".ename");
      if (!name || rows[i].classList.contains("missing")) continue;
      putTagDots(name, tagDotsFor(rows[i].dataset.path));
    }
  }
  // The dots stay visible after a long name: the name is cut, not them.
  function putTagDots(name, dots) {
    var host = name.querySelector(".en") || name;
    var old = host.querySelector(".tag-dots");
    if (old) old.remove();
    var tx = host.querySelector(".en-t");
    if (!tx && dots) {
      tx = document.createElement("span");
      tx.className = "en-t";
      while (host.firstChild && !(host.firstChild.classList && host.firstChild.classList.contains("exp-badge"))) tx.appendChild(host.firstChild);
      host.insertBefore(tx, host.firstChild);
    }
    host.classList.toggle("has-tags", !!dots);
    if (dots) tx.after(dots);
  }

  // photos.css, photos-core.js, albums-core.js and photos.js load the first time the
  // place opens, or at boot when Photos was open last time, so a plain
  // Files open stays inside its first-open budget (.github/qa). Until
  // then the tree shows this stand-in node with the same look.
  var PHOTOS_VIEW_KEY = "oros-files-photos-view";
  var PHOTOS_SCRIPTS = ["photos-core.js", "albums-core.js", "captions-core.js", "../caption/ui.js", "photo-caption.js", "photos.js"];
  var photosLoading = null;
  function photosWasOpen() {
    try { var v = JSON.parse(localStorage.getItem(PHOTOS_VIEW_KEY) || "null"); return !!(v && v.on); }
    catch (e) { return false; }
  }
  function loadPhotos() {
    if (photos()) return Promise.resolve(photos());
    if (!photosLoading) {
      var ver = "?v=" + encodeURIComponent(SCRIPT_V);
      var css = document.getElementById("photos-css") ? Promise.resolve() : new Promise(function (res) {
        var l = document.createElement("link");
        l.id = "photos-css";
        l.rel = "stylesheet";
        l.href = "photos.css" + ver;
        l.onload = l.onerror = function () { res(); };   // styled before the first paint
        document.head.appendChild(l);
      });
      photosLoading = PHOTOS_SCRIPTS.reduce(function (p, src) {
        return p.then(function () {
          return new Promise(function (res, rej) {
            var sc = document.createElement("script");
            sc.src = src + ver;
            sc.onload = res;
            sc.onerror = function () { sc.remove(); rej(new Error(src)); };
            document.head.appendChild(sc);
          });
        });
      }, css).then(function () {
        if (!photos()) throw new Error("photos");
        initPhotos();
        renderTree();
        return photos();
      });
      photosLoading.then(null, function () {
        photosLoading = null;
        transientNote(t("tree.photosFail"));
      });
    }
    return photosLoading;
  }
  function photosStubNode() {
    var wrap = document.createElement("div");
    wrap.className = "dbx-tree ph-tree";
    var node = makeSpecialNode("photos", t("tree.photos"), PHOTO_SVG, openPhotos);
    node.classList.remove("special", "selected");
    wrap.appendChild(node);
    return wrap;
  }
  function openPhotos() {
    loadPhotos().then(function (ph) { if (ph && !ph.isActive()) ph.enter(); }, function () {});
  }

  function initPhotos() {
    var ph = photos();
    if (!ph) return;
    ph.init({
      toast: transientNote,
      closeDrawer: closeTreeDrawer,
      onEnter: function () {
        leavePlaces(photos());
        view = "files"; setSelectMode(false); clearSelection();
      },
      afterEnter: renderTree,
      fs: FS,
      vault: vaultApi,
      docs: docs,
      tags: tags,
      loadTags: function (cb) { loadDocs(function () { cb(tags()); }); },
      share: shareApi,
      openFile: openFileAt,
      pickFolder: pickFolderDialog,
      ver: SCRIPT_V,
      ocr: ocrKit,
      trash: function (p) {
        return moveToTrash(p).then(function () { favDropPath(p); markDirty(); });
      },
      onDiskChanged: forceStorageRecalc
    });
  }

  // dupes.css, dupes-core.js and dupes.js load the first time
  // Duplicates opens (never at boot), like Photos.
  var DUPES_SCRIPTS = ["dupes-core.js", "dupes.js"];
  var dupesLoading = null;
  function loadDupes() {
    if (dupes()) return Promise.resolve(dupes());
    if (!dupesLoading) {
      var ver = "?v=" + encodeURIComponent(SCRIPT_V);
      var css = document.getElementById("dupes-css") ? Promise.resolve() : new Promise(function (res) {
        var l = document.createElement("link");
        l.id = "dupes-css";
        l.rel = "stylesheet";
        l.href = "dupes.css" + ver;
        l.onload = l.onerror = function () { res(); };
        document.head.appendChild(l);
      });
      dupesLoading = DUPES_SCRIPTS.reduce(function (p, src) {
        return p.then(function () {
          return new Promise(function (res, rej) {
            var sc = document.createElement("script");
            sc.src = src + ver;
            sc.onload = res;
            sc.onerror = function () { sc.remove(); rej(new Error(src)); };
            document.head.appendChild(sc);
          });
        });
      }, css).then(function () {
        if (!dupes()) throw new Error("dupes");
        initDupes();
        return dupes();
      });
      dupesLoading.then(null, function () {
        dupesLoading = null;
        transientNote(t("tree.dupesFail"));
      });
    }
    return dupesLoading;
  }
  function dupesStubNode() {
    var wrap = document.createElement("div");
    wrap.className = "dbx-tree dp-tree";
    var node = makeSpecialNode("dupes", t("tree.dupes"), DUPES_SVG, function () { openDupes(ROOT); });
    node.classList.remove("special", "selected");
    wrap.appendChild(node);
    return wrap;
  }
  // Duplicates of the whole disk (ROOT) or of one folder of it; place
  // "computer" / "dropbox": a folder of This computer or the Dropbox.
  function openDupes(folder, place) {
    loadDupes().then(function (d) { if (d) d.enter(folder || ROOT, place); }, function () {});
  }
  // A file the person marked keeps its place in a group of copies:
  // a favourite, a document of the archive, a file with tags, or an
  // album photo the album knows by its path.
  function markedFile(p) {
    try {
      if (CORE.favIs(favs, p)) return true;
      var dc = docs();
      if (dc && typeof dc.isDocument === "function" && dc.isDocument(p)) return true;
      var tg = tags();
      if (tg && tg.tagsFor(p).length) return true;
      var raw = JSON.parse(localStorage.getItem("oros-files-albums") || "null");
      if (raw && Array.isArray(raw.albums)) {
        for (var i = 0; i < raw.albums.length; i++) {
          var it = raw.albums[i] && raw.albums[i].it;
          if (Array.isArray(it) && it.some(function (x) { return x && x.k === "p:" + p; })) return true;
        }
      }
    } catch (e) {}
    return false;
  }
  function initDupes() {
    var dp = dupes();
    if (!dp) return;
    dp.init({
      toast: transientNote,
      closeDrawer: closeTreeDrawer,
      onEnter: function () {
        leavePlaces(dupes());
        view = "files"; setSelectMode(false); clearSelection();
      },
      afterEnter: renderTree,
      fs: FS,
      vault: vaultApi,
      important: markedFile,
      openFile: openFileAt,
      openFolder: function (p) { navigate(p); },
      preview: openPreview,
      cleanCore: function () {
        return cleanScript("clean-core.js", function () { return !!window.orosClean; }).then(function () { return window.orosClean; });
      },
      source: function (place) {
        var m = place === "dropbox" ? dbx() : place === "computer" ? cmp() : null;
        return m && typeof m.dupesSource === "function" ? m.dupesSource() : null;
      },
      dbxHash: function (bytes) {
        var C2 = window.OrosDropboxCore;
        if (!C2 || !C2.contentHash) return Promise.reject(new Error("dbx"));
        return C2.contentHash(bytes, function (b) { return crypto.subtle.digest("SHA-256", b); });
      },
      photosAlike: function () { loadPhotos().then(function (ph) { if (ph && ph.findAlike) ph.findAlike(); }, function () {}); },
      trash: function (p) {
        return moveToTrash(p).then(function () { favDropPath(p); markDirty(); });
      },
      onDiskChanged: forceStorageRecalc
    });
  }

  // space.css, space-core.js and space.js load the first time Space
  // opens (never at boot), like Duplicates.
  var SPACE_SCRIPTS = ["space-core.js", "space.js"];
  var spaceLoading = null;
  function loadSpace() {
    if (space()) return Promise.resolve(space());
    if (!spaceLoading) {
      var ver = "?v=" + encodeURIComponent(SCRIPT_V);
      var css = document.getElementById("space-css") ? Promise.resolve() : new Promise(function (res) {
        var l = document.createElement("link");
        l.id = "space-css";
        l.rel = "stylesheet";
        l.href = "space.css" + ver;
        l.onload = l.onerror = function () { res(); };
        document.head.appendChild(l);
      });
      spaceLoading = SPACE_SCRIPTS.reduce(function (p, src) {
        return p.then(function () {
          return new Promise(function (res, rej) {
            var sc = document.createElement("script");
            sc.src = src + ver;
            sc.onload = res;
            sc.onerror = function () { sc.remove(); rej(new Error(src)); };
            document.head.appendChild(sc);
          });
        });
      }, css).then(function () {
        if (!space()) throw new Error("space");
        initSpace();
        return space();
      });
      spaceLoading.then(null, function () {
        spaceLoading = null;
        transientNote(t("tree.spaceFail"));
      });
    }
    return spaceLoading;
  }
  function spaceStubNode() {
    var wrap = document.createElement("div");
    wrap.className = "dbx-tree dp-tree sp-tree";
    var node = makeSpecialNode("space", t("tree.space"), SPACE_SVG, function () { openSpace(ROOT); });
    node.classList.remove("special", "selected");
    wrap.appendChild(node);
    return wrap;
  }
  // What takes space in the whole disk (ROOT), a folder of it, or a
  // folder of This computer (place "computer").
  function openSpace(folder, place) {
    loadSpace().then(function (d) { if (d) d.enter(folder || ROOT, place); }, function () {});
  }
  function initSpace() {
    var sp = space();
    if (!sp) return;
    sp.init({
      root: ROOT,
      toast: transientNote,
      closeDrawer: closeTreeDrawer,
      onEnter: function () {
        leavePlaces(space());
        view = "files"; setSelectMode(false); clearSelection();
      },
      afterEnter: renderTree,
      fs: FS,
      openFile: openFileAt,
      openFolder: function (p) { navigate(p); },
      findDupes: openDupes,
      isTrash: function (p) { return CORE.isTrashPath(p); },
      source: function (place) {
        var m = place === "computer" ? cmp() : null;
        return m && typeof m.dupesSource === "function" ? m.dupesSource() : null;
      },
      trash: function (p) {
        return moveToTrash(p).then(function () { favDropPath(p); markDirty(); });
      },
      onDiskChanged: forceStorageRecalc
    });
  }

  // Files' menu › Add to Documents: the selected files (not folders).
  function addToDocs() {
    if (view === "trash") return;
    var dc = docs();
    if (!dc) { loadDocs(function (d) { if (d) addToDocs(); }); return; }
    var paths = selectionPaths().filter(function (p) {
      var e = null;
      lastEntries.forEach(function (x) { if (entryPath(x) === p) e = x; });
      return !(e && e.dir);
    });
    if (paths.length) dc.add(paths);
  }

  function makeTreeNode(path, label, depth, token) {
    var wrap = document.createElement("div");

    var node = document.createElement("div");
    node.className = "tnode" + (path === cwd && view === "files" && !placeActive() ? " selected" : "");
    node.style.paddingLeft = (6 + depth * 14) + "px";
    node.dataset.path = path;

    var caret = document.createElement("span");
    caret.className = "caret";
    caret.innerHTML = CARET_SVG;
    node.appendChild(caret);

    var glyph = document.createElement("span");
    glyph.className = "glyph";
    glyph.innerHTML = FOLDER_SVG;
    node.appendChild(glyph);

    var name = document.createElement("span");
    name.className = "tname";
    name.textContent = label;
    node.appendChild(name);

    caret.addEventListener("click", function (e) {
      e.stopPropagation();
      if (caret.classList.contains("empty")) return;
      toggleExpanded(path);
    });
    node.addEventListener("click", function () {
      closeTreeDrawer();
      navigate(path);
    });

    // DROP TARGET (Wave 2): entries dragged from the list highlight
    // the folder; drop = MOVE. DataTransfer payload is never trusted
    // beyond our own paths — files from OUTSIDE orOS route through
    // the same import logic as the dropzone/list (section 9).
    node.addEventListener("dragover", function (e) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      node.classList.add("drop-target");
    });
    node.addEventListener("dragleave", function () {
      node.classList.remove("drop-target");
    });
    node.addEventListener("drop", function (e) {
      e.preventDefault();
      node.classList.remove("drop-target");
      handleDrop(e, path);
    });
    node.addEventListener("auxclick", function (e) {
      if (e.button !== 1 || !wideScreen(720)) return;
      e.preventDefault();
      tabOpen(path);
    });

    wrap.appendChild(node);

    var kids = document.createElement("div");
    kids.className = "tchildren";
    wrap.appendChild(kids);

    if (isExpanded(path)) {
      node.classList.add("open");
      listView(path).then(function (entries) {
        if (token !== renderToken) return;
        // F3: Drive has its own entry in the list, not a second one under Files.
        var dirs = entries.filter(function (e) { return e.dir && !(path === ROOT && drv() && join(path, e.name) === drv().root()) && (prefs.hidden || !CORE.isHiddenName(e.name)); });
        if (dirs.length === 0) {
          caret.classList.add("empty");
          return;
        }
        dirs.forEach(function (d) {
          kids.appendChild(makeTreeNode(join(path, d.name), d.disp || d.name, depth + 1, token));
        });
      }).catch(function () { /* stale branch — node stays leaf */ });
    } else {
      listView(path).then(function (entries) {
        if (token !== renderToken) return;
        var hasDirs = entries.some(function (e) { return e.dir && (prefs.hidden || !CORE.isHiddenName(e.name)); });
        if (!hasDirs) caret.classList.add("empty");
      }).catch(function () {});
    }

    return wrap;
  }

  function isExpanded(path) {
    return !!prefs.expanded[path];
  }
  function toggleExpanded(path) {
    if (prefs.expanded[path]) delete prefs.expanded[path];
    else prefs.expanded[path] = true;
    savePrefs();
    renderTree();
  }

  function renameExpandedPrefix(oldPath, newPath) {
    var updated = false;
    Object.keys(prefs.expanded).forEach(function (k) {
      if (k === oldPath || k.indexOf(oldPath + "/") === 0) {
        delete prefs.expanded[k];
        prefs.expanded[newPath + k.slice(oldPath.length)] = true;
        updated = true;
      }
    });
    if (updated) savePrefs();
  }

  function dropExpandedPrefix(path) {
    var changed = false;
    Object.keys(prefs.expanded).forEach(function (k) {
      if (k === path || k.indexOf(path + "/") === 0) {
        delete prefs.expanded[k];
        changed = true;
      }
    });
    if (changed) savePrefs();
  }
  
  // FL-12 (A64a): ls() returns only {name, dir}; stat each file in
  // the background (read-only) and fill the size/date columns. A
  // newer render (renderToken) wins; a size/date sort re-sorts once.
  var STAT_CAP = 400;
  function fillStats(entries, token) {
    var fs = FS();
    if (!fs || typeof fs.stat !== "function") return;
    var dir = cwd;
    var todo = entries.filter(function (e) { return !e.dir && e.size === undefined && !e.missing; }).slice(0, STAT_CAP);
    if (!todo.length) return;
    Promise.all(todo.map(function (e) {
      return fs.stat(e.path || join(dir, e.name)).then(function (st) {
        e.size = st && typeof st.size === "number" ? st.size : null;
        if (!e.keepDate) e.mtime = st && st.mtime ? st.mtime : null;
      }, function () { e.size = null; });
    })).then(function () {
      if (token !== renderToken || dir !== cwd) return;
      var field = prefs.sortField || "name";
      if (field !== "name") {
        lastEntries = applySort(lastEntries);
        renderEntries(lastEntries);
        return;
      }
      todo.forEach(function (e) {
        var li = document.querySelector('#entries .entry[data-path="' + cssEsc(e.path || join(dir, e.name)) + '"]');
        if (!li) return;
        li.querySelector(".col-size").textContent = fmtSizeCol(e);
        if (!e.keepDate) li.querySelector(".col-date").textContent = fmtDateCol(e);
      });
    });
  }

  function cssEsc(v) {
    return (window.CSS && CSS.escape) ? CSS.escape(v) : String(v).replace(/["\\]/g, "\\$&");
  }

  function fmtSizeCol(e) {
    return (!e.dir && typeof e.size === "number") ? fmtKB(e.size) : "-";
  }

  function fmtDateCol(e) {
    if (e.dir || !e.mtime) return "-";
    try {
      return new Date(e.mtime).toLocaleDateString(LOC,
        { day: "2-digit", month: "2-digit", year: "2-digit" });
    } catch (x) { return "-"; }
  }

  // ---------- 5b. Sorting helpers ----------

  function applySort(entries, how) {
    var field = (how && how.f) || prefs.sortField || "name";
    var asc = how ? how.a !== false : prefs.sortAsc !== false;

    return entries.slice().sort(function (a, b) {
      // FL-Q2: dirs always first, matching fsList()'s contract —
      // size/date sorts were silently interleaving folders/files.
      if (a.dir !== b.dir) return a.dir ? -1 : 1;
      var cmp = 0;
      if (field === "name") {
        cmp = a.name.toLowerCase().localeCompare(b.name.toLowerCase(), LOC);
      } else if (field === "size") {
        var sa = a.size || 0, sb = b.size || 0;
        cmp = sa === sb ? 0 : sa < sb ? -1 : 1;
      } else if (field === "date") {
        var da = a.mtime || a.modified || 0, db = b.mtime || b.modified || 0;
        cmp = da === db ? 0 : da < db ? -1 : 1;
      }
      return asc ? cmp : -cmp;
    });
  }

  function toggleSort(field) {
    if (prefs.sortField === field) {
      prefs.sortAsc = !prefs.sortAsc;
    } else {
      prefs.sortField = field;
      prefs.sortAsc = true;
    }
    viewKeep();
    savePrefs();
    refresh();
    updateSortIndicators();
  }

  // ---------- 6. Entry list render + MULTI selection ----------

  function renderEntries(entries) {
    var ul = $("entries");
    ul.innerHTML = "";
    ul.classList.toggle("grid", prefs.layout === "grid");
    thumbReset();

    // FD/FE4: single branch — the old first case (root + empty) was
    // fully covered by the second: entries.length > 0 === false →
    // hidden = false. Identical outcome, half the code.
    if (searchQuery === null) {
      $("empty").hidden = entries.length > 0;
      // F1: an empty Drive says how folders get there (drive.js).
      var oldNote = $("drv-empty"), dn = drv();
      if (oldNote) oldNote.remove();
      var note = !entries.length && view === "files" && dn ? dn.emptyNote(cwd) : null;
      $("empty").classList.toggle("drv", !!note);
      if (note) { note.id = "drv-empty"; $("empty").appendChild(note); }
    }

    // #4 FIX: ensure recents section DOM element exists (JS-injected)
    ensureRecentsSection();

    // F4 SYNC-MARKS: one read of the vault's books for the whole list.
    var sm = view !== "trash" && drv() && typeof drv().marks === "function" ? drv().marks(entries, entryPath) : {};

    entries.forEach(function (e, idx) {
      var path = entryPath(e);
      var li = document.createElement("li");

      // #7 FIX: grid layout — 4 columns: icon(20px) | name(1fr) | size(90px) | date(80px)
      // The .ext badge is removed from desktop rows (mobile hides it anyway)
      li.className = "entry" + (selectedPaths[path] ? " selected" : "") +
        (e.missing ? " missing" : "") + (e.cloud ? " cloud" : "") +
        (clip && clip.cut && clip.paths.indexOf(path) !== -1 ? " cut" : "") +
        (CORE.isHiddenName(e.name) ? " hidden-item" : "");
      li.dataset.path = path;
      li.dataset.index = String(idx);
      li.tabIndex = 0;
      li.draggable = view !== "trash" && !e.cloud;

      // Select mode: a check box takes the icon's place (CSS).
      var check = document.createElement("span");
      check.className = "sel-check";
      check.setAttribute("aria-hidden", "true");
      li.appendChild(check);

      var glyph = document.createElement("span");
      glyph.className = "glyph " + (e.dir ? "folder" : "file");
      glyph.innerHTML = e.dir ? FOLDER_SVG : FILE_SVG;
      li.appendChild(glyph);

      var name = document.createElement("span");
      name.className = "ename col-name";
      if (e.sub) {
        name.classList.add("two");
        var nm = document.createElement("span");
        nm.className = "en";
        nm.textContent = e.disp || e.name;
        var sb = document.createElement("span");
        sb.className = "esub";
        sb.textContent = e.sub;
        name.appendChild(nm);
        name.appendChild(sb);
      } else {
        name.textContent = e.disp || e.name;
      }
      li.title = e.disp ? e.disp + " (" + e.name + ")" : e.name;
      var ex = !e.dir ? CORE.expOf(exps, path) : 0;
      if (ex) {
        var xb = document.createElement("span");
        xb.className = "exp-badge";
        xb.textContent = "\u23F3";
        xb.title = expLeftText(ex);
        xb.setAttribute("aria-label", xb.title);
        name.appendChild(xb);
        li.title = e.name + " \u2014 " + xb.title;
      }
      var tdots = !e.missing ? tagDotsFor(path) : null;
      if (tdots) putTagDots(name, tdots);
      if (e.cloud) {
        // F1: only in the cloud; opening it downloads it first.
        var cdv = drv();
        if (cdv) {
          var cb = cdv.badge();
          (name.querySelector(".en") || name).appendChild(cb);
          li.title = e.name + " \u2014 " + cb.title;
        }
      } else if (sm[path]) {
        var smk = drv().mark(sm[path]);
        if (smk) (name.querySelector(".en") || name).appendChild(smk);
      }
      li.appendChild(name);

      // Size / modified columns — filled by fillStats() (FL-12).
      var sizeSpan = document.createElement("span");
      sizeSpan.className = "col-size";
      sizeSpan.textContent = fmtSizeCol(e);
      li.appendChild(sizeSpan);

      var dateSpan = document.createElement("span");
      dateSpan.className = "col-date";
      dateSpan.textContent = fmtDateCol(e);
      li.appendChild(dateSpan);

      if (prefs.layout === "grid" && !e.dir && !e.missing && !e.cloud) thumbWatch(li, path, e.name);

      // Click: single / Ctrl+toggle / Shift+range (desktop
      // convention). Plain single click clears everything first.
      li.addEventListener("click", function (ev) {
        if (swallowClick) { swallowClick = false; return; }
        handleClickSelect(ev, li, idx, e);
      });
      li.addEventListener("dblclick", function () {
        if (selectMode) return;
        activateEntry(e, path);
      });
      li.addEventListener("auxclick", function (ev) {
        if (ev.button !== 1 || !e.dir || view === "trash" || !wideScreen(720)) return;
        ev.preventDefault();
        tabOpen(path);
      });
      attachLongPress(li, path);

      // DRAG SOURCE (internal move). Payload: our private MIME type.
      // The dragstart flag lets handleDrop() distinguish internal
      // moves from OS-imported files (which carry Files/* types).
      li.addEventListener("dragstart", function (ev) {
        if (view === "trash" || e.cloud) { ev.preventDefault(); return; }
        draggingEntryPath = path;
        // If the dragged row isn't selected, drag only IT:
        // dragging implies a fresh single selection.
        if (!selectedPaths[path]) {
          clearSelection();
          selectedPaths[path] = true;
          li.classList.add("selected");
          updateActionButtons();
        }
        try {
          ev.dataTransfer.setData("application/x-oros-paths",
            JSON.stringify(selectionPaths()));
          ev.dataTransfer.effectAllowed = "copyMove";
        } catch (e2) { /* legacy engines — internal flag still works */ }
      });
      li.addEventListener("dragend", function () {
        draggingEntryPath = null;
      });

      // CONTEXT MENU (right-click) — desktop. A finger's long press
      // opens Select mode instead (attachLongPress).
      li.addEventListener("contextmenu", function (ev) {
        ev.preventDefault();
        if (lastPointerTouch) return;
        if (!selectedPaths[path]) {
          clearSelection();
          selectedPaths[path] = true;
          var rows = $("entries").querySelectorAll(".entry");
          for (var i = 0; i < rows.length; i++) {
            rows[i].classList.toggle("selected",
              rows[i].dataset.path === path);
          }
          updateActionButtons();
        }
        openContextMenu(ev.clientX, ev.clientY);
      });

      // Keyboard: Enter = activate (navigate/open), Space = toggle,
      // Delete = Trash, Shift+Delete = delete forever
      li.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter") {
          ev.preventDefault();
          activateEntry(e, path);
        } else if (ev.key === " ") {
          ev.preventDefault();
          selectedPaths[path] = !selectedPaths[path];
          li.classList.toggle("selected", !!selectedPaths[path]);
          updateActionButtons();
        } else if (ev.key === "Delete") {
          ev.preventDefault();
          if (selectionCount() > 0) openDeleteDialog(ev.shiftKey || view === "trash" ? "forever" : "trash");
        }
      });

      ul.appendChild(li);
    });
  }

  // #4 FIX: ensure recents-section DOM element exists
  function ensureRecentsSection() {
    var sec = $("recents-section");
    if (sec) return;   // FL-10: visibility owned by showRecents/hideRecents
    sec = document.createElement("section");
    sec.id = "recents-section";
    sec.className = "recents-section";
    sec.style.display = "none";
    
    var title = document.createElement("h4");
    title.className = "sec-title";
    title.textContent = t("recents.title");
    sec.appendChild(title);
    
    var list = document.createElement("ul");
    list.className = "recents-list";
    sec.appendChild(list);
    
    // DOM order in #list-wrap: column header FIRST, then recents
    // section, then entries. Previously the recents went before
    // host.firstChild — but the header had already claimed that
    // spot, so recents landed ABOVE the header on the root view.
    var host = $("list-wrap");
    if (!host) return;
    var hdr = $("list-header");
    host.insertBefore(sec, hdr ? hdr.nextSibling : host.firstChild);
  }

  // Open a folder / preview a file (double click, Enter, second tap).
  function activateEntry(e, path) {
    if (view === "trash") return;       // Restore / Delete forever live in the menus
    if (e.missing) { transientNote(t("fav.missing")); return; }
    if (e.dir) {
      clearSelection();
      navigate(path);
    } else if (e.cloud) {
      // F1: a cloud-only Drive file comes down first, then opens.
      needLocal([path]).then(function (ok) {
        if (!ok) return;
        refreshKeepSel([path]);
        e.cloud = false;
        activateEntry(e, path);
      });
    } else if (opensInApp(e.name || baseName(path))) {
      openInApp(path, false);
    } else {
      recentsTouch(path);
      openPreview(path);
    }
  }

  function coarsePointer() {
    try { return !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches); }
    catch (e) { return false; }
  }

  function handleClickSelect(ev, li, idx, e) {
    var path = li.dataset.path;
    if (selectMode) {
      selectedPaths[path] = !selectedPaths[path];
      if (selectedPaths[path]) anchorIndex = idx;
      paintSelection();
      updateActionButtons();
      return;
    }
    // FL-6: on touch screens a double tap is not a reliable event
    // (iOS never sends dblclick) — a folder could not be entered and
    // a file could not be opened. First tap selects, a second tap on
    // the SAME, only-selected row activates it.
    if (!ev.shiftKey && !ev.ctrlKey && !ev.metaKey && coarsePointer() &&
        selectedPaths[path] && selectionCount() === 1) {
      activateEntry(e, path);
      return;
    }

    if (ev.shiftKey && anchorIndex >= 0) {
      // Range: anchor → clicked, inclusive, within current listing
      var from = Math.min(anchorIndex, idx);
      var to = Math.max(anchorIndex, idx);
      for (var i = from; i <= to; i++) {
        var pe = entryPath(lastEntries[i]);
        selectedPaths[pe] = true;
      }
      paintSelection();
      updateActionButtons();
      return;
    }

    if (ev.ctrlKey || ev.metaKey) {
      // Toggle this one, keep the rest
      selectedPaths[path] = !selectedPaths[path];
      if (selectedPaths[path]) { anchorIndex = idx; }
      paintSelection();
      updateActionButtons();
      return;
    }

    // Plain click: exclusive select
    clearSelection();
    selectedPaths[path] = true;
    anchorIndex = idx;
    paintSelection();
    updateActionButtons();
  }

  function paintSelection() {
    var rows = $("entries").querySelectorAll(".entry");
    for (var i = 0; i < rows.length; i++) {
      rows[i].classList.toggle("selected",
        !!selectedPaths[rows[i].dataset.path]);
    }
    renderStatus(lastEntries.length);
  }

  // ---------- 7. Breadcrumbs + status bar ----------

  function renderCrumbs() {
    var host = $("crumbs");
    host.innerHTML = "";

    var home = document.createElement("button");
    home.type = "button";
    home.className = "crumb" + (cwd === ROOT || view !== "files" ? " current" : "");
    home.textContent = view === "files" ? t("tree.root") : view === "tag" ? tagViewName() : view === "smart" ? smartViewName() : t("tree." + view);
    home.addEventListener("click", function () { if (view === "files") navigate(ROOT); });
    host.appendChild(home);

    if (cwd === ROOT || view !== "files") return;

    // Each crumb keeps its own path (CORE.crumbs); a shared loop
    // variable made every crumb open the current folder.
    var list = CORE.crumbs(cwd);
    list.slice(1).forEach(function (c, i) {
      var sep = document.createElement("span");
      sep.className = "crumb-sep";
      sep.textContent = "/";
      host.appendChild(sep);

      var crumb = document.createElement("button");
      crumb.type = "button";
      var last = (i === list.length - 2);
      crumb.className = "crumb" + (last ? " current" : "");
      crumb.textContent = drv() && typeof drv().labelOf === "function" ? drv().labelOf(c.path) : c.name;
      if (!last) crumb.addEventListener("click", function () { navigate(c.path); });
      host.appendChild(crumb);
    });
  }

  function statusPath() {
    if (view === "tag") return tagViewName();
    if (view === "smart") return smartViewName();
    if (view !== "files") return t("tree." + view);
    return searchQuery !== null ? tfmt("search.where", { path: searchDir }) : cwd;
  }

  function setStatusLoading() {
    var sel = selectionCount();
    $("st-count").textContent = jobText || (sel
      ? tfmt("status.selItems", { n: sel, t: lastEntries.length })
      : t("status.loading"));
    $("st-path").textContent = statusPath();
  }

  var lastCount = 0;
  function renderStatus(count) {
    var sel = selectionCount();
    lastCount = count;
    $("st-count").textContent = jobText || (sel
      ? tfmt("status.selItems", { n: sel, t: count })
      : (count === 1 ? t("status.oneItem") : tfmt("status.items", { n: count })));
    if (!jobText && filtActive() && view === "files" && searchQuery === null) $("st-count").textContent += " \u00b7 " + tfmt("filter.of", { t: filtTotal });
    hiddenChip();
    $("st-path").textContent = statusPath();
  }

  // A long job (ZIP) owns the left of the status bar while it runs.
  var jobText = "";
  function setJob(text) {
    jobText = text || "";
    renderStatus(lastCount);
  }
  
    // ---------- 8. Dialogs: create / rename / delete / overwrite /
  //               move-copy picker ----------

  var DIALOG_MODE = null;

  function validateName(raw, existingNames) {
    var name = raw.trim();
    if (!name) return { ok: false, err: t("err.required") };
    if (BAD_CHARS.test(name)) return { ok: false, err: t("err.chars") };
    if (dialogDir === ROOT && HIDDEN_ROOT.indexOf(name) !== -1) return { ok: false, err: t("err.reserved") };
    if (name === "." || name === "..") return { ok: false, err: t("err.required") };
    for (var i = 0; i < existingNames.length; i++) {
      if (existingNames[i] === name) return { ok: false, err: t("err.exists") };
    }
    return { ok: true, name: name };
  }

  function openNameDialog(mode) {
    var primary = selectionPrimary();
    if (mode === "rename" && !primary) return;
    var d = drv();
    // F2: a Drive device or mirrored folder gets a shown name, never a
    // real rename (orOS Drive on the device finds it by its name).
    if (mode === "rename" && primary.dir && d && typeof d.isLabelPath === "function" && d.isLabelPath(primary.path)) {
      openLabelDialog(primary);
      return;
    }
    // F1: a cloud-only file is downloaded before it is renamed.
    if (mode === "rename" && d && anyInDrive([primary.path])) {
      needLocal([primary.path]).then(function (ok) { if (ok) { refreshKeepSel([primary.path]); openNameDialogNow(mode); } });
      return;
    }
    openNameDialogNow(mode);
  }
  function nameHint(text) {
    var h = $("name-hint");
    if (!h && text) {
      h = document.createElement("p");
      h.id = "name-hint";
      h.className = "drv-rm-note";
      $("name-error").parentNode.insertBefore(h, $("name-error"));
    }
    if (h) { h.textContent = text || ""; h.hidden = !text; }
  }
  function openLabelDialog(primary) {
    var d = drv();
    DIALOG_MODE = "label";
    labelPath = primary.path;
    $("name-title").textContent = d.t("lbl.title");
    $("name-form").querySelector('button[type="submit"]').textContent = t("dlg.save");
    $("name-input").value = CORE.nameOf(names, primary.path) || d.defaultName(primary.path);
    nameHint(d.t("lbl.hint", { name: primary.name }));
    $("name-error").hidden = true;
    $("dlg-name").showModal();
    setTimeout(function () { try { $("name-input").select(); } catch (e) {} $("name-input").focus(); }, 50);
  }
  var labelPath = null;
  function openNameDialogNow(mode) {
    DIALOG_MODE = mode;
    nameHint("");
    var primary = selectionPrimary();
    if (mode === "rename" && !primary) return;

    var title = $("name-title");
    var submitBtn = $("name-form").querySelector('button[type="submit"]');
    if (mode === "folder") {
      title.textContent = t("dlg.createFolder");
      submitBtn.textContent = t("dlg.ok");
      $("name-input").value = t("name.newFolder");
    } else if (mode === "file") {
      title.textContent = t("dlg.createFile");
      submitBtn.textContent = t("dlg.ok");
      $("name-input").value = t("name.newFile");
    } else {
      title.textContent = t("dlg.rename");
      submitBtn.textContent = t("dlg.save");
      $("name-input").value = primary ? primary.name : "";
    }
    var v = $("name-input").value;
    var dot = v.lastIndexOf(".");
    try {
      $("name-input").setSelectionRange(0,
        (dot > 0 && mode === "rename") ? dot : v.length);
    } catch (e2) {}

    $("name-error").hidden = true;
    // Rename works where the item is (the Recent view shows items of
    // many folders); new items go into the open folder.
    dialogDir = (mode === "rename" && primary) ? parentOf(primary.path) : cwd;
    if (dialogDir === "/") dialogDir = ROOT;
    origListChain = fsList(dialogDir, true).catch(function () { return []; });
    $("dlg-name").showModal();
    setTimeout(function () { $("name-input").focus(); }, 50);
  }

  var origListChain = null;
  var dialogDir = ROOT;

  function submitNameDialog() {
    var raw = $("name-input").value;
    if (DIALOG_MODE === "label") {
      var dl = drv(), lp = labelPath;
      var v = CORE.cleanLabel(raw);
      if (dl && lp) {
        if (v === dl.defaultName(lp)) v = "";       // the usual name: no own name
        namesCommit(CORE.nameSet(names, lp, v, Date.now()));
      }
      $("dlg-name").close();
      return false;
    }
    origListChain.then(function (entries) {
      var names = entries.map(function (e) { return e.name; });
      var check = validateName(raw, names);
      if (!check.ok) {
        var err = $("name-error");
        err.textContent = check.err;
        err.hidden = false;
        $("name-input").focus();
        return;
      }
      var name = check.name;
      var op = null;
      var dir = dialogDir;
      if (DIALOG_MODE === "folder") {
        op = FS().mkdir(join(dir, name)).then(function () {
          undoNote(t("toast.createdFolder"), { k: "mkdir", path: join(dir, name) });
        });
      } else if (DIALOG_MODE === "file") {
        op = FS().writeText(join(dir, name), "").then(function () {
          recentsTouch(join(dir, name));
          transientNote(t("toast.createdFile"));
        });
      } else if (DIALOG_MODE === "rename" && selectionPrimary()) {
        var prim = selectionPrimary();
        op = FS().mv(prim.path, join(dir, name)).then(function () {
          if (prim.dir) renameExpandedPrefix(prim.path, join(dir, name));
          recentsMove(prim.path, join(dir, name));
          recentsTouch(join(dir, name));
          favCarry(prim.path, join(dir, name));
          undoNote(t("toast.renamed"), { k: "mv", pairs: [[prim.path, join(dir, name)]] });
        });
      }
      if (!op) { $("dlg-name").close(); return; }
      op.then(function () {
        markDirty();
        clearSelection();
        $("dlg-name").close();
        refresh();
      }).catch(function () {
        transientNote(t("toast.opFail"));
        $("dlg-name").close();
        refresh();
      });
    });
    return false;
  }

  // Delete — single or bulk, same guarded dialog. mode: "trash" (the
  // default: Files moves items into its Trash), "forever" (Shift+Delete,
  // or inside the Trash) or "empty" (Empty Trash).
  var deleteMode = "trash";
  function openDeleteDialog(mode) {
    deleteMode = mode === "forever" || mode === "empty" ? mode : (view === "trash" ? "forever" : "trash");
    var n = selectionCount();
    if (n === 0 && deleteMode !== "empty") return;
    var msg;
    if (deleteMode === "empty") {
      msg = t("trash.emptyConfirm");
    } else if (n === 1) {
      var p = selectionPrimary();
      if (deleteMode === "forever") msg = tfmt("trash.foreverMsg", { name: p.name });
      else msg = (p.dir ? t("dlg.deleteFolderMsg") : t("dlg.deleteFileMsg")).split("{name}").join(p.name);
    } else {
      msg = tfmt(deleteMode === "forever" ? "trash.foreverMulti" : "dlg.deleteMultiMsg", { n: n });
    }
    $("delete-title").textContent = deleteMode === "trash" ? t("dlg.deleteTitle")
      : deleteMode === "empty" ? t("trash.emptyAll") : t("dlg.deleteForeverTitle");
    var ok = $("delete-form").querySelector('button[type="submit"]');
    if (ok) ok.textContent = deleteMode === "trash" ? t("dlg.deleteConfirm")
      : deleteMode === "empty" ? t("trash.emptyAll") : t("trash.deleteForever");
    // F1: cloud-only Drive files leave orOS for good; say how many.
    var cn = deleteMode !== "empty" && view !== "trash" && drv() && anyInDrive(selectionPaths())
      ? drv().deleteNote(selectionPaths()) : "";
    var cnEl = $("delete-cloud");
    if (!cnEl && cn) {
      cnEl = document.createElement("p");
      cnEl.id = "delete-cloud";
      cnEl.className = "drv-rm-note";
      $("delete-msg").parentNode.insertBefore(cnEl, $("delete-msg").nextSibling);
    }
    if (cnEl) { cnEl.textContent = cn; cnEl.hidden = !cn; }
    $("delete-msg").textContent = msg;
    $("dlg-delete").showModal();
  }

  function confirmDelete() {
    if (deleteMode === "empty") emptyTrash();
    else if (view === "trash") trashForever(selectionPaths());
    else if (deleteMode === "forever") performDeleteForever(selectionPaths());
    else performDelete(selectionPaths());
  }

  // Files' own Delete: into the Trash (other apps that call
  // orosFS.rm still delete at once — this is the Files app's bin).
  function performDelete(paths) {
    if (!paths || !paths.length) return Promise.resolve();
    var ok = 0, fail = 0, chain = Promise.resolve(), binned = [];
    var op = opStart("trash", paths.length);
    paths.forEach(function (p) {
      chain = chain.then(function () {
        return opGate(op);
      }).then(function (go) {
        if (!go) return null;
        op.name = baseName(p);
        return dropBoth(p, function (x) {
          return moveToTrash(x).then(function (id) { binned.push({ path: x, id: id }); });
        }).then(function () {
          dropExpandedPrefix(p);
          favDropPath(p);
          ok++;
        }, function () { fail++; }).then(function () { opStep(op); });
      });
    });
    return chain.then(function () {
      opEnd(op);
      if (ok > 0 && anyInDrive(paths)) drv().syncSoon("drive-delete");
      if (!ok && !fail) {
        // cancelled before the first item: nothing to say
      } else if (!fail) {
        var msg = ok === 1 ? t("trash.moved") : tfmt("trash.movedMulti", { n: ok });
        if (binned.length) undoNote(msg, { k: "trash", items: binned });
        else transientNote(msg);
      } else {
        transientNote(t("toast.opFail"));
      }
      clearSelection();
      if (ok > 0) markDirty();
      refresh();
    });
  }

  function performDeleteForever(paths) {
    if (!paths || !paths.length) return;
    Promise.all(paths.map(function (p) {
      return dropBoth(p, function (x) { return FS().rm(x); }).then(function () {
        dropExpandedPrefix(p);
        favDropPath(p);
        tagsDrop(p);
        return true;
      }).catch(function () { return false; });
    })).then(function (results) {
      var ok = results.filter(Boolean).length;
      if (ok === paths.length) {
        transientNote(ok === 1 ? t("trash.gone") : tfmt("trash.goneMulti", { n: ok }));
      } else {
        transientNote(t("toast.opFail"));
      }
      clearSelection();
      if (ok > 0) { forceStorageRecalc(); markDirty(); }
      if (ok > 0 && anyInDrive(paths)) drv().syncSoon("drive-delete");
      refresh();
    });
  }

  // F1: a Drive path can be on the disk, only in the cloud, or both
  // (a folder with some files downloaded). The disk part goes first
  // (Trash or rm); if that fails nothing leaves the cloud. Then the
  // cloud-only part is deleted everywhere (vault removeRemote, VD-3;
  // an edit made elsewhere meanwhile wins, VD-4).
  function dropBoth(p, diskOp) {
    var d = drv();
    if (!d || !inDrive(p)) return diskOp(p);
    return FS().stat(p).then(function () { return true; }, function () { return false; }).then(function (onDisk) {
      return (onDisk ? diskOp(p) : Promise.resolve()).then(function () {
        return d.removeCloud(p).then(function (n) {
          if (!onDisk && !n) throw new Error("not found");
        });
      });
    });
  }

  // Overwrite / keep-both resolver for imports — JS-built dialog
  // (files/index.html untouched). Returns a promise:
  //   true  = overwrite
  //   false = keep both (caller renames)
  //   null  = cancel whole import (used for the FIRST conflict only)
  function askOverwrite(name) {
    return new Promise(function (resolve) {
      var stale = $("dlg-overwrite");
      if (stale) stale.remove();

      var dlg = document.createElement("dialog");
      dlg.id = "dlg-overwrite";
      dlg.className = "f-dialog";

      var title = document.createElement("h3");
      title.textContent = t("dlg.overwriteTitle");
      var body = document.createElement("p");
      body.textContent = t("dlg.overwriteMsg").split("{name}").join(name);

      var row = document.createElement("div");
      row.className = "dlg-row";

      function done(v) { dlg.close(); resolve(v); }

      var mk = function (labelKey, val, accent) {
        var b = document.createElement("button");
        b.type = "button";
        b.textContent = t(labelKey);
        if (accent) b.className = "danger";
        b.addEventListener("click", function () { done(val); });
        return b;
      };
      row.appendChild(mk("dlg.overwriteOk", true, true));
      row.appendChild(mk("dlg.keepBoth", false, false));
      row.appendChild(mk("dlg.cancel", null, false));

      dlg.appendChild(title);
      dlg.appendChild(body);
      dlg.appendChild(row);
      dlg.addEventListener("cancel", function (e) {
        e.preventDefault(); done(null);
      });
      document.body.appendChild(dlg);
      dlg.showModal();
    });
  }

  // Folder picker for Move/Copy — tree chooser inside a dialog.
  // Same lazy pattern as the sidebar tree; pick = resolve(path).
  function openPickerDialog(mode) {
    var paths = selectionPaths();
    if (!paths.length) return;

    return pickFolderDialog(t(mode === "move" ? "dlg.moveTitle" : "dlg.copyTitle"),
                            t(mode === "move" ? "dlg.move" : "dlg.copy")).then(function (dst) {
      if (!dst) return;
      if (mode === "move") performMove(paths, dst);
      else performCopy(paths, dst);
    });
  }

  // A disk folder chooser: resolves the chosen path, or null on cancel.
  // Also used by the Dropbox view (copy / move into the disk).
  function pickFolderDialog(titleText, okText) {
    return new Promise(function (resolve) {
      var stale = $("dlg-picker");
      if (stale) stale.remove();

      var dlg = document.createElement("dialog");
      dlg.id = "dlg-picker";
      dlg.className = "f-dialog";

      var title = document.createElement("h3");
      title.textContent = titleText;
      var label = document.createElement("p");
      label.className = "picker-label";
      label.textContent = t("dlg.pickerLabel");

      var treeHost = document.createElement("div");
      treeHost.className = "picker-tree";

      var chosen = ROOT;
      var chosenEl = null;

      function buildNode(path, lbl, depth) {
        var node = document.createElement("div");
        node.className = "pnode";
        node.style.paddingLeft = (6 + depth * 14) + "px";
        node.textContent = lbl;
        node.dataset.path = path;
        node.addEventListener("click", function () {
          if (chosenEl) chosenEl.classList.remove("chosen");
          chosenEl = node;
          node.classList.add("chosen");
          chosen = path;
        });
        var kids = document.createElement("div");
        node.appendChild(kids);
        // Expand on click, children lazily below
        node.addEventListener("click", function () {
          if (kids.childElementCount > 0 || node.dataset.loaded) return;
          node.dataset.loaded = "1";
          fsList(path).then(function (list) {
            list.filter(function (e) { return e.dir; }).forEach(function (d) {
              kids.appendChild(buildNode(join(path, d.name), d.name, depth + 1));
            });
          }).catch(function () {});
        });
        return node;
      }
      treeHost.appendChild(buildNode(ROOT, t("tree.root"), 0));

      var row = document.createElement("div");
      row.className = "dlg-row";
      var cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.textContent = t("dlg.cancel");
      cancelBtn.addEventListener("click", function () { dlg.close(); resolve(null); });
      var okBtn = document.createElement("button");
      okBtn.type = "button";
      okBtn.className = "primary";
      okBtn.textContent = okText;
      okBtn.addEventListener("click", function () { dlg.close(); resolve(chosen); });
      row.appendChild(cancelBtn);
      row.appendChild(okBtn);

      dlg.appendChild(title);
      dlg.appendChild(label);
      dlg.appendChild(treeHost);
      dlg.appendChild(row);
      document.body.appendChild(dlg);
      dlg.addEventListener("cancel", function () { resolve(null); });
      dlg.showModal();
    });
  }

  // Move/copy engine — shared by picker dialog AND tree drops.
  // Guards: same-folder, folder-into-itself, name collisions.
  function performMove(paths, dst) {
    // #19 FIX: removed dead "var srcDir = dst;"
    var parent = function (p) {
      return p.slice(0, p.lastIndexOf("/")) || "/";
    };
    // FA1 (critical): the picker shows ALL folders INCLUDING the
    // items being moved — selecting the SAME folder or ONE OF ITS
    // CHILDREN as destination would cause opfsMv to copy then
    // delete, wiping the source WITH the copy inside it. Two
    // additional guards are required:
    //   1) source == destination
    //   2) destination starts with source/ (child containment)
    var warned = false;    // FB4: one toast per guard pass, not a stack
    var moves = paths.filter(function (p) {
      if (p === dst) {
        if (!warned) { transientNote(t("toast.sameFolder")); warned = true; }
        return false;
      }
      if (dst.indexOf(p + "/") === 0) {
        if (!warned) { transientNote(t("toast.intoItself")); warned = true; }
        return false;
      }
      if (parent(p) === dst) return false;   // same folder — silent noop
      return true;
    });
    if (!moves.length) {
      // FB4: previously the filter's own toast PLUS this fallback
      // stacked (an into-itself case showed BOTH intoItself and
      // sameFolder). Show the fallback only when the filter was
      // completely silent (pure same-folder noops).
      if (paths.length && !warned) transientNote(t("toast.sameFolder"));
      return;
    }
    dstListChain(dst).then(function (dstNames) {
      var chain = Promise.resolve();
      var moved = 0, skipped = 0, pairs = [];
      var op = opStart("move", moves.length);
      moves.forEach(function (p) {
        chain = chain.then(function () {
          return opGate(op);
        }).then(function (go) {
          if (!go) return null;
          var name = baseName(p);
          op.name = name;
          if (dstNames.indexOf(name) !== -1) {
            skipped++;
            return null;
          }
          return FS().mv(p, join(dst, name)).then(function () {
            // FD4: rename alone — it relocates the folder AND all
            // descendant expanded keys. The preceding drop wiped
            // the very keys rename needed, so every moved folder
            // arrived COLLAPSED (expansion state silently lost).
            renameExpandedPrefix(p, join(dst, name));
            recentsMove(p, join(dst, name));
            favCarry(p, join(dst, name));
            pairs.push([p, join(dst, name)]);
            moved++;
            dstNames.push(name);
          }).catch(function () { skipped++; }).then(function () { opStep(op); });
        });
      });
      return chain.then(function () {
        opEnd(op);
        if (moved) {
          undoNote(moved === 1
            ? tfmt("toast.movedSingle", { dst: dst === ROOT ? t("tree.root") : baseName(dst) })
            : tfmt("toast.movedMulti", { n: moved }), { k: "mv", pairs: pairs });
        }
        if (skipped) transientNote(tfmt("toast.skippedDupes", { n: skipped }));
        if (moved > 0) markDirty();
        clearSelection();
        refresh();
      });
    });
  }

  function performCopy(paths, dst) {
    // FA2 (critical): same guards as performMove — copying a folder
    // into itself or into one of its children causes infinite
    // recursion in copyEntry (mkdir → ls → find newly created
    // child → recurse forever until quota/stack exhaustion).
    // The picker must NOT prevent this — we guard here.
    for (var i = 0; i < paths.length; i++) {
      var p = paths[i];
      if (p === dst) {
        transientNote(t("toast.sameFolder"));
        return;
      }
      if (dst.indexOf(p + "/") === 0) {
        transientNote(t("toast.intoItself"));
        return;
      }
    }

    dstListChain(dst).then(function (dstNames) {
      var chain = Promise.resolve();
      var copied = 0, skipped = 0, pairs = [];
      var op = opStart("copy", paths.length);
      paths.forEach(function (p) {
        chain = chain.then(function () {
          return opGate(op).then(function (go) {
            if (!go) return null;
            var name = uniqueName(baseName(p), dstNames);
            op.name = baseName(p);
            return copyEntry(p, join(dst, name), op).then(function (ok) {
              if (ok) { copied++; dstNames.push(name); pairs.push([p, join(dst, name)]); }
            }).catch(function () { skipped++; }).then(function () { opStep(op); });
          });
        });
      });
      return chain.then(function () {
        opEnd(op);
        if (copied) {
          undoNote(copied === 1
            ? tfmt("toast.copiedSingle", { dst: dst === ROOT ? t("tree.root") : baseName(dst) })
            : tfmt("toast.copiedMulti", { n: copied }), { k: "copy", pairs: pairs });
        }
        if (skipped) transientNote(tfmt("toast.skippedDupes", { n: skipped }));
        if (copied > 0) { forceStorageRecalc(); markDirty(); }
        refresh();
      });
    });
  }

  // Recursive copy — mkdir + replay files. Binary-aware via
  // readFileBlob (Blob path — fidelity preserved for images etc).
  function copyEntry(src, dst, op) {
    return FS().stat(src).then(function (st) {
      if (!st || !st.dir) {
        if (!op) return copyFileContent(src, dst);
        return opGate(op).then(function (go) {
          if (!go) return false;
          op.name = baseName(src);
          opsPaintSoon();
          return copyFileContent(src, dst).then(function (ok) { op.files++; op.bytes += (st && st.size) || 0; return ok; });
        });
      }
      return FS().mkdir(dst).then(function () {
        return FS().ls(src).then(function (list) {
          var chain = Promise.resolve();
          (list || []).forEach(function (e) {
            chain = chain.then(function () {
              return copyEntry(join(src, e.name), join(dst, e.name), op);
            });
          });
          return chain.then(function () { return true; });   // the folder is there (also when cancelled inside it: undo removes it)
        });
      });
    });
  }

  function copyFileContent(src, dst) {
    // #9/#22 FIX: binary-faithful copy — read the raw Blob, write
    // the raw Blob. Images/düαδικά keep their bytes verbatim.
    return FS().read(src).then(function (blob) {
      return FS().write(dst, blob || new Blob([""])).then(function () {
        return true;
      });
    });
  }

  // "(1)" suffix generator — matches desktop file-manager behavior
  function uniqueName(name, taken) { return CORE.uniqueName(name, taken); }

  function dstListChain(path) {
    return FS().ls(path).then(function (list) {
      return (list || []).map(function (e) { return e.name; });
    }).catch(function () { return []; });
  }

  // ---------- 9. Drag & Drop IMPORT (external files) ----------

  // Drop zone: entire list area. When an external file is dropped,
  // the dragstart from the browser carries Files/* MIME types, not
  // our private application/x-oros-paths — that distinction lets us
  // differentiate internal moves (handled in tree drop) from import.
  function initDropZone() {
    var zone = $("entries");
    zone.addEventListener("dragover", function (e) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    });
    zone.addEventListener("drop", function (e) {
      e.preventDefault();
      handleDrop(e, cwd);
    });
  }

  function handleDrop(e, dstPath) {
    // Internal move (from list row to tree node or same-zone):
    // we carry application/x-oros-paths. If present, dispatch to
    // move logic (selectionPaths()).
    var orosPathsRaw;
    try { orosPathsRaw = e.dataTransfer.getData("application/x-oros-paths"); }
    catch (ex) {}

    if (paneDrag) {
      var pd = paneDrag;
      paneDrag = null;
      paneDropInto(pd, dstPath, e);
      return;
    }
    if (view !== "files" && dstPath === cwd && !(orosPathsRaw && draggingEntryPath)) return;
    if (orosPathsRaw && draggingEntryPath) {
      // #3 FIX: no "dstPath === cwd" requirement anymore — the tree
      // drop target passes a DIFFERENT folder than cwd, that's the
      // whole point of drag-to-move. Same-folder drops fall through
      // to performMove's own guards.
      // Same-folder re-order: nothing to do (desktop doesn't move)
      if (parentOf(draggingEntryPath) === dstPath && dstPath === cwd) {
        draggingEntryPath = null;
        return;
      }
      // Internal move: selection holds the paths to relocate
      var paths = selectionPaths();
      if (paths.length > 0) {
        performMove(paths, dstPath);
        draggingEntryPath = null;
        return;
      }
    }

    // External files (desktop drop or iOS file picker): Files/* mime
    var files = e.dataTransfer && e.dataTransfer.files;
    if (!files || !files.length) return;

    importFilesList(files, dstPath);
  }

  function parentOf(p) {
    return p.slice(0, p.lastIndexOf("/")) || "/";
  }

  // Shared import pipeline for drag-drop AND file picker.
  // Sequence: stat destination → ENOENT = clean write (normal
  // case for new files), exists-as-file = ask overwrite/keep-both.
  var importCancelled = false;

  function importFilesList(files, dstPath) {
    var imported = 0, skipped = 0;
    importCancelled = false;          // FC4: fresh batch, fresh flag
    // FD1: SERIAL chain, not Promise.all. Two birds:
    //  1) FC4's importCancelled flag now actually works — with
    //     Promise.all every importFile() had already been CALLED
    //     (guard already passed) before any dialog got answered.
    //  2) Multiple conflicting files fired askOverwrite()
    //     concurrently → the second showModal() threw
    //     InvalidStateError while the first dialog was open.
    var chain = Promise.resolve();
    for (var i = 0; i < files.length; i++) {
      (function (f) {
        chain = chain.then(function () {
          return importFile(f, dstPath).then(function (ok) {
            if (ok === true) imported++;
            else if (ok === false) skipped++;
            // ok == null means cancelled whole import
          });
        });
      })(files[i]);
    }
    return chain.then(function () {
      if (imported) {
        transientNote(tfmt("toast.imported", { n: imported }));
        // FL-1: skipped counts REAL write failures (post FL-1c),
        // never keep-both decisions — keep-both returns true.
        if (skipped) transientNote(tfmt("toast.importPartial", { n: imported, m: skipped }));
        forceStorageRecalc();
        markDirty();
      } else if (skipped) {
        transientNote(t("toast.importFail"));
      }
      refresh();
    });
  }

  // #2 FIX: stat() REJECTS with ENOENT when nothing exists — that
  // is the NORMAL path for a brand-new file. Catch ENOENT → write
  // directly; only existing FILE destinations ask overwrite/
  // keep-both, and keep-both now consults the REAL destination
  // listing (was: empty array → same name → silent overwrite).
  function importFile(file, dstPath) {
    if (importCancelled) return Promise.resolve(null);   // FC4: batch was cancelled
    var name = sanitizeFileName(file.name);
    var dst = join(dstPath, name);
    return FS().stat(dst).then(function (st) {
      if (!st) {
        // No record → fresh write
        return writeFileDst(file, dst).then(function (ok) { return ok; });
      }
      if (st.dir) {
        // Destination is a folder → write INSIDE it, uniquified
        // FC3: list the KNOWN path `dst` — never rely on st.path
        // being part of the fs.js stat contract
        return dstListChain(dst).then(function (innerNames) {
          var inner = uniqueName(name, innerNames);
          return writeFileDst(file, join(dst, inner)).then(function (ok) { return ok; });
        });
      }
      // Destination exists as file → ask
      return askOverwrite(name).then(function (decision) {
        if (decision === null) {                         // FC4: cancel REST of batch
          importCancelled = true;
          return null;
        }
        if (decision === false) {
          // Keep both → rename against the REAL listing
          return dstListChain(dstPath).then(function (dstNames) {
            var both = uniqueName(name, dstNames);
            return writeFileDst(file, join(dstPath, both)).then(function (ok) { return ok; });
          });
        }
        // Overwrite
        return writeFileDst(file, dst).then(function () { return true; });
      });
    }).catch(function (e) {
      if (e && e.code === "ENOENT") {
        // Nothing at the destination — the everyday NEW-file case
        return writeFileDst(file, dst).then(function () { return true; });
      }
      return false;                                     // real FS error
    });
  }

  function sanitizeFileName(name) {
    var n = name.replace(/[\/\\:*?"<>|]/g, "_");
    return HIDDEN_ROOT.indexOf(n) !== -1 ? "_" + n.slice(1) : n;
  }

  // #22 FIX: no dead base64 computation — Blob flows straight into
  // FS().write() (fs.js toBlob handles Blob/ArrayBuffer/string).
  // Text files still route via readAsText for encoding sanity.
  function writeFileDst(file, path) {
    // Direct pass-through: file is already a Blob, fs.toBlob handles it
    return FS().write(path, file).then(function () {
      recentsTouch(path);
      return true;
    }).catch(function () {
      return false;
    });
  }

  // ---------- Storage calculator (recursive, cached) ----------

  function readStorageCache() {
    try {
      var raw = localStorage.getItem(STORAGE_CACHE_KEY);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (obj && obj.ts && Date.now() - obj.ts < STORAGE_TTL) {
        return { used: obj.used, ts: obj.ts };
      }
    } catch (e) {}
    return null;
  }

  function writeStorageCache(used) {
    try {
      localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify({
        used: used,
        ts: Date.now()
      }));
    } catch (e) {}
  }

  function calcStorageRecursive(dir) {
    var total = 0;
    return fsList(dir, true).then(function (entries) {
      var chain = Promise.resolve();
      entries.forEach(function (e) {
        var path = join(dir, e.name);
        chain = chain.then(function () {
          if (e.dir) {
            return calcStorageRecursive(path).then(function (size) {
              total += size;
            });
          } else {
            return FS().stat(path).then(function (st) {
              if (st && (st.size || st.bytes)) {
                total += (st.size || st.bytes) || 0;
              }
            }).catch(function () {});
          }
        });
      });
      return chain.then(function () { return total; });
    });
  }

  function ensureStorageBar() {
    var host = $("storage-bar");
    if (!host) return;
    if (!isAvailable()) { host.textContent = "-"; return; }

    var cached = readStorageCache();
    if (cached) {
      host.textContent = tfmt("storage.used", { n: Math.round(cached.used / 1024) });
      return;
    }

    host.textContent = t("storage.calc");
    calcStorageRecursive(ROOT).then(function (totalBytes) {
      writeStorageCache(totalBytes);
      host.textContent = tfmt("storage.used", { n: Math.round(totalBytes / 1024) });
    }).catch(function () {
      host.textContent = "-";
    });
  }

  // Force recalc (e.g., after bulk delete/import)
  function forceStorageRecalc() {
    localStorage.removeItem(STORAGE_CACHE_KEY);
    ensureStorageBar();
  }

  // File picker fallback for mobile / non-drag environments
  // #6 FIX: button injected (ensureToolbarExtras) — reachable now
  function openFilePicker() {
    var dlg = dialogHost();
    // FL-5: several files at once, like the standalone fallback below
    // (the shell picker was asked for ONE file).
    if (dlg && typeof dlg.openFiles === "function") {
      dlg.openFiles("*/*").then(function (files) {
        if (files && files.length) importFilesList(files, cwd);
      });
      return;                     // cancel (null) = silent exit
    }
    if (dlg && typeof dlg.openFile === "function") {
      dlg.openFile("*/*").then(function (file) {
        if (file) importFilesList([file], cwd);
      });
      return;
    }
    // Standalone fallback — legacy hidden input (no shell present).
    var input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.addEventListener("change", function () {
      var files = input.files;
      if (!files || !files.length) return;
      importFilesList(files, cwd);
    });
    input.click();
  }

  // ---------- 9b. One-time import from Google Drive / Google Photos ----------
  // The Import button opens a small menu when this orOS can sign in to
  // Google (../google-import.js: a client id; Drive also needs the
  // person's own browser API key). The reading is files/gmedia.js's:
  // the person picks in Google's own picker, orOS downloads exactly
  // that while the one-scope token lives, then revokes it. The
  // preview lists names, sizes, the total and what is left out; then
  // ONE write pass into "Imported from Google Drive / Photos" (the
  // same fs.js write as any import, so Vault Drive syncs it file by
  // file), and a toast whose Undo removes exactly the files added.
  // Files keeps no metadata of its own: a file is "already there"
  // when the folder has the same name (or it made unique) and size.

  var GI_IMAGE_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>';

  function recentsDrop(path) {
    var r = recentsRead(), keep = r.filter(function (e) { return e.p !== path; });
    if (keep.length !== r.length) { try { localStorage.setItem(RECENTS_KEY, JSON.stringify(keep)); } catch (e) {} }
  }

  function gImp() { return window.OrosGoogleImport || null; }
  function gMedia() { return window.OrosGoogleMedia || null; }
  function googleOffer() {
    var GI = gImp();
    if (!GI || !gMedia() || typeof GI.ready !== "function") return { drive: false, photos: false };
    return { photos: GI.ready(), drive: typeof GI.driveReady === "function" && GI.driveReady() };
  }

  function openImportMenu(ev) {
    var g = googleOffer();
    if (!g.drive && !g.photos) { openFilePicker(); return; }
    if (ev) ev.stopPropagation();
    if (ctxMenu) { ctxMenu.remove(); ctxMenu = null; return; }
    ctxMenu = document.createElement("div");
    ctxMenu.id = "context-menu";
    ctxMenu.className = "gi-menu";
    function item(svg, key, fn) {
      var b = document.createElement("button");
      b.type = "button";
      b.id = "gi-m-" + key.split(".")[1];
      b.innerHTML = svg + '<span class="cm-label"></span>';
      b.querySelector(".cm-label").textContent = t(key);
      b.addEventListener("click", function () { close(); fn(); });
      ctxMenu.appendChild(b);
    }
    function close() {
      if (ctxMenu) { ctxMenu.remove(); ctxMenu = null; }
      document.removeEventListener("click", outside);
    }
    function outside(e) { if (ctxMenu && !ctxMenu.contains(e.target)) close(); }
    item(IMPORT_SVG, "gi.device", openFilePicker);
    if (g.drive) item(FILE_SVG, "gi.drive", function () { startGoogle("drive"); });
    if (g.photos) item(GI_IMAGE_SVG, "gi.photos", function () { startGoogle("photos"); });
    document.body.appendChild(ctxMenu);
    var r = $("pick-files").getBoundingClientRect();
    var mw = ctxMenu.offsetWidth || 200;
    ctxMenu.style.left = Math.max(8, Math.min(r.left, window.innerWidth - mw - 8)) + "px";
    ctxMenu.style.top = (r.bottom + 4) + "px";
    setTimeout(function () { document.addEventListener("click", outside); }, 0);
  }

  var gi = null;            // the import under way: { kind, stopped, … }

  function giDialog() {
    var d = $("dlg-gimport");
    if (d) return d;
    d = document.createElement("dialog");
    d.id = "dlg-gimport";
    d.className = "gi-dlg";
    d.innerHTML = '<h3 id="gi-title"></h3><p id="gi-stat" aria-live="polite"></p>' +
      '<p id="gi-hint" class="hint" hidden></p><ul id="gi-list" class="gi-list" hidden></ul>' +
      '<menu><button type="button" id="gi-cancel"></button><span class="spacer"></span>' +
      '<button type="submit" id="gi-act" hidden></button></menu>';
    document.body.appendChild(d);
    $("gi-cancel").addEventListener("click", function () { d.close(); });
    $("gi-act").addEventListener("click", function () { if (gi && gi.act) gi.act(); });
    d.addEventListener("cancel", function (e) { if (gi && gi.writing) e.preventDefault(); });
    d.addEventListener("close", function () {
      if (!gi || gi.hidden) return;
      var g = gi;
      if (g.writing) return;
      gi = null;
      g.stopped = true;
      if (g.reject) g.reject(Object.assign(new Error("cancelled"), { code: "cancelled" }));
      var GI = gImp();
      if (GI && !g.read) GI.cancel();
    });
    return d;
  }
  function giStat(text) { $("gi-stat").textContent = text || ""; }
  function giHint(text) { var h = $("gi-hint"); h.textContent = text || ""; h.hidden = !text; }
  function giAct(label, fn) {
    var b = $("gi-act");
    b.hidden = !label;
    b.textContent = label || "";
    if (gi) gi.act = fn || null;
  }

  // Must run inside the click: the sign-in window opens synchronously.
  function startGoogle(kind) {
    var GI = gImp(), GM = gMedia();
    if (!GI || !GM) return;
    var d = giDialog();
    if (gi) { var old = gi; gi = null; old.stopped = true; }
    var me = { kind: kind, stopped: false, read: false };
    if (kind === "drive") GM.loadPicker().catch(function () {});   // Google's script: on this click, not before
    var hooks = {
      stopped: function () { return me.stopped; },
      progress: function (phase, n, m) {
        if (gi !== me) return;
        if (phase === "list") giStat(t("gi.list"));
        else if (phase === "get") giStat(tfmt("gi.get", { n: n, m: m }));
      },
      open: function (uri) {
        return new Promise(function (resolve, reject) {
          me.reject = reject;
          giStat(t("gi.pickPhotos"));
          giAct(t("gi.openPhotos"), function () {
            var w = null;
            try { w = window.open(uri, "oros-gphotos-" + Date.now(), "popup,width=1000,height=760"); } catch (e) { w = null; }
            if (!w) { giStat(t("gi.popup")); return; }
            try { w.opener = null; } catch (e) {}
            me.reject = null;
            giAct(null);
            giStat(t("gi.waitPhotos"));
            resolve();
          });
        });
      },
      // Google's picker is a layer of this page: our modal dialog
      // would sit above it, so it steps aside meanwhile.
      pick: function (token) {
        me.hidden = true;
        if (d.open) d.close();
        function back() {
          me.hidden = false;
          if (gi === me && !d.open) d.showModal();
        }
        giStat(t("gi.pickDrive"));
        return GM.showPicker(token, { key: GI.apiKey(), appId: GI.appId(), lang: LANG, max: GM.CAPS.count })
          .then(function (docs) { back(); return docs; }, function (e) { back(); throw e; });
      }
    };
    var run = GI.run({
      scope: GI.SCOPES[kind],
      read: function (token, api) {
        me.read = true;
        return kind === "photos" ? GM.readPhotos(api, hooks, GM.CAPS) : GM.readDrive(api, token, hooks, GM.CAPS);
      }
    });
    gi = me;
    $("gi-title").textContent = t(kind === "drive" ? "gi.titleDrive" : "gi.titlePhotos");
    $("gi-cancel").textContent = t("gi.cancel");
    $("gi-list").hidden = true;
    giHint("");
    giAct(null);
    giStat(t("gi.signin"));
    if (!d.open) d.showModal();
    run.then(function (res) {
      if (gi !== me) return;
      return giPreview(me, res.data);
    }).catch(function (e) {
      if (gi !== me) return;
      console.warn("files: Google import failed:", e);
      $("gi-cancel").textContent = t("gi.close");
      giAct(null);
      if (e && e.code === "network" && e.detail === "picker") giStat(t("gi.noPicker"));
      else giStat(GI.message(e, LANG));
      giHint(e && e.code === "notenabled" ? t(kind === "drive" ? "gi.hintDrive" : "gi.hintPhotos") : "");
    });
  }

  // Sizes of what the folder holds now (names + sizes).
  function giExisting(dir) {
    return fsList(dir, true).then(function (list) {
      var out = [];
      return list.slice(0, 3000).reduce(function (p, e) {
        return p.then(function () {
          if (e.dir) { out.push({ name: e.name, dir: true }); return; }
          return FS().stat(join(dir, e.name)).then(function (st) {
            out.push({ name: e.name, size: st ? (st.size || st.bytes || 0) : 0 });
          }, function () { out.push({ name: e.name, size: -1 }); });
        });
      }, Promise.resolve()).then(function () { return out; });
    }, function () { return []; });
  }
  function giWhy(s) {
    var C = gMedia().CAPS;
    if (s.why === "big") return tfmt("gi.why.big", { s: fmtKB(C.file) });
    if (s.why === "total") return tfmt("gi.why.total", { s: fmtKB(C.total) });
    if (s.why === "count") return tfmt("gi.why.count", { n: C.count });
    return t("gi.why." + s.why) || s.why;
  }
  function giRow(name, right, cls) {
    var li = document.createElement("li");
    li.className = "gi-row" + (cls ? " " + cls : "");
    var n = document.createElement("span");
    n.className = "gi-name";
    n.textContent = name;
    var r = document.createElement("span");
    r.className = "gi-size";
    r.textContent = right;
    li.appendChild(n);
    li.appendChild(r);
    return li;
  }

  function giPreview(me, data) {
    var GM = gMedia();
    data = data || { items: [], skipped: [] };
    $("gi-cancel").textContent = t("gi.cancel");
    if (!data.items.length && !data.skipped.length) {
      giStat(t("gi.none"));
      $("gi-cancel").textContent = t("gi.close");
      return;
    }
    return fsList(ROOT).then(function (rootList) {
      var folder = GM.folderFor(me.kind, rootList.map(function (e) { return e.name; }), LANG);
      var dir = join(ROOT, folder);
      var existed = rootList.some(function (e) { return e.name === folder && e.dir; });
      return (existed ? giExisting(dir) : Promise.resolve([])).then(function (have) {
        if (gi !== me) return;
        var pl = GM.plan(data.items, have);
        me.dir = dir; me.folder = folder; me.existed = existed; me.data = data;
        var ul = $("gi-list");
        ul.textContent = "";
        var total = 0;
        pl.add.forEach(function (a) {
          total += a.item.size;
          ul.appendChild(giRow(a.name, fmtKB(a.item.size)));
        });
        pl.dup.forEach(function (it) { ul.appendChild(giRow(it.name, t("gi.dup"), "gi-dup")); });
        data.skipped.slice(0, 200).forEach(function (s) { ul.appendChild(giRow(s.name, giWhy(s), "gi-skip")); });
        ul.hidden = false;
        var lines = [];
        if (pl.add.length) lines.push(tfmt("gi.sum", { n: pl.add.length, s: fmtKB(total), f: folder }));
        else if (pl.dup.length) lines.push(tfmt("gi.nothingNew", { f: folder }));
        else lines.push(t("gi.none"));
        if (pl.add.length && pl.dup.length) lines.push(tfmt("gi.dupSum", { n: pl.dup.length }));
        if (data.skipped.length) lines.push(tfmt("gi.skipSum", { n: data.skipped.length }));
        giStat(lines.join(" "));
        giHint("");
        if (!pl.add.length) { $("gi-cancel").textContent = t("gi.close"); giAct(null); return; }
        giAct(tfmt("gi.go", { n: pl.add.length }), function () { giWrite(me); });
      });
    });
  }

  // ONE pass of writes, names made unique against the folder as it is
  // now; then the toast with Undo.
  function giWrite(me) {
    var GM = gMedia();
    if (me.writing) return;
    me.writing = true;
    giAct(null);
    $("gi-cancel").disabled = true;
    var added = [];
    var existed = false;
    fsList(ROOT).then(function (rootList) {
      existed = rootList.some(function (e) { return e.name === me.folder && e.dir; });
      return existed ? giExisting(me.dir) : [];
    }).then(function (have) {
      var pl = GM.plan(me.data.items, have);
      var fail = 0;
      return pl.add.reduce(function (p, a, i) {
        return p.then(function () {
          giStat(tfmt("gi.writing", { n: i + 1, m: pl.add.length }));
          var path = join(me.dir, a.name);
          return writeFileDst(a.item.blob, path).then(function (ok) {
            if (ok) added.push(path); else fail++;
          });
        });
      }, Promise.resolve()).then(function () { return fail; });
    }).then(function (fail) {
      me.writing = false;
      $("gi-cancel").disabled = false;
      gi = null;
      var d = $("dlg-gimport");
      if (d.open) d.close();
      if (added.length) {
        forceStorageRecalc();
        markDirty();
        var paths = added.slice(), dir = me.dir, made = !existed;
        var text = fail ? tfmt("gi.doneFail", { n: added.length, m: fail }) : tfmt("gi.done", { n: added.length, f: me.folder });
        undoToast(text, function () { giUndo(paths, dir, made); });
        navigate(dir);
      } else {
        transientNote(t("toast.importFail"));
        refresh();
      }
    });
  }

  // Exactly the files this import added; the folder too when the
  // import made it and nothing else came into it meanwhile.
  function giUndo(paths, dir, made) {
    paths.slice().reverse().reduce(function (p, path) {
      return p.then(function () {
        return FS().rm(path).catch(function () {});
      });
    }, Promise.resolve()).then(function () {
      if (!made) return;
      return FS().ls(dir).then(function (left) {
        if (!left || !left.length) return FS().rm(dir).catch(function () {});
      }, function () {});
    }).then(function () {
      paths.forEach(function (p) { recentsDrop(p); });
      forceStorageRecalc();
      markDirty();
      if (made && cwd === dir) navigate(ROOT); else refresh();
      transientNote(t("gi.undone"));
    });
  }

  // ---------- L3 Information panel ----------
  // Beside the list on a computer, a sheet from the bottom on a phone:
  // the selected item (or the open folder) with its preview, size,
  // place, dates, tags, sync state and, on request, its SHA-256. On or
  // off is remembered on this device (prefs.info).
  var INFO_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>';
  var infoTimer = null, infoToken = 0, infoUrl = null, HASH_MAX = 1024 * 1024 * 1024;
  function infoOn() { return !!(prefs && prefs.info); }
  function infoToggle(on) {
    prefs.info = on === undefined ? !infoOn() : !!on;
    savePrefs();
    infoPaint();
  }
  function infoPaintSoon() {
    if (!infoOn() && !$("info-pane")) return;
    clearTimeout(infoTimer);
    infoTimer = setTimeout(infoPaint, 120);
  }
  function infoTarget() {
    var n = selectionCount();
    if (n > 1) return { many: n };
    var prim = selectionPrimary();
    if (prim) {
      for (var i = 0; i < lastEntries.length; i++) if (entryPath(lastEntries[i]) === prim.path) return { e: lastEntries[i], path: prim.path };
      return { e: { name: prim.name, dir: prim.dir }, path: prim.path };
    }
    if (view !== "files") return null;
    return { e: { name: cwd === ROOT ? t("tree.root") : baseName(cwd), dir: true }, path: cwd, here: true };
  }
  function infoRow(dl, label, value) {
    var dt = document.createElement("dt");
    dt.textContent = label;
    var dd = document.createElement("dd");
    if (value && value.nodeType) dd.appendChild(value); else dd.textContent = value == null || value === "" ? "\u2014" : String(value);
    dl.appendChild(dt);
    dl.appendChild(dd);
    return dd;
  }
  function infoPaint() {
    var on = infoOn();
    var btn = $("info-btn");
    if (btn) { btn.setAttribute("aria-pressed", on ? "true" : "false"); btn.classList.toggle("on", on); }
    var pane = $("info-pane");
    if (!on) { if (pane) pane.hidden = true; document.body.classList.remove("info-on"); return; }
    if (!pane) {
      pane = document.createElement("aside");
      pane.id = "info-pane";
      pane.setAttribute("aria-label", t("act.info"));
      var split = $("split");
      if (!split) return;
      split.appendChild(pane);
    }
    pane.hidden = false;
    document.body.classList.add("info-on");
    var tok = ++infoToken;
    if (infoUrl) { try { URL.revokeObjectURL(infoUrl); } catch (x) {} infoUrl = null; }
    pane.textContent = "";
    var head = document.createElement("div");
    head.className = "info-head";
    var h = document.createElement("h3");
    var x = document.createElement("button");
    x.type = "button";
    x.className = "tool info-close";
    x.title = t("info.close");
    x.setAttribute("aria-label", t("info.close"));
    x.textContent = "\u00d7";
    x.addEventListener("click", function () { infoToggle(false); });
    head.appendChild(h);
    head.appendChild(x);
    pane.appendChild(head);
    var tg = infoTarget();
    if (!tg) { h.textContent = t("act.info"); return; }
    if (tg.many) {
      h.textContent = tfmt("info.many", { n: tg.many });
      // total size of the selected files that this listing knows
      var sel = {}, tot = 0, nf = 0;
      selectionPaths().forEach(function (p0) { sel[p0] = 1; });
      lastEntries.forEach(function (x0) {
        if (!x0.dir && sel[entryPath(x0)] && typeof x0.size === "number") { tot += x0.size; nf++; }
      });
      if (nf) {
        var dlm = document.createElement("dl");
        dlm.className = "info-list";
        infoRow(dlm, t("info.size"), fmtKB(tot));
        pane.appendChild(dlm);
      }
      return;
    }
    var e = tg.e, path = tg.path, cloud = !!e.cloud;
    h.textContent = e.disp || e.name;
    var box = document.createElement("div");
    box.className = "info-prev";
    pane.appendChild(box);
    var dl = document.createElement("dl");
    dl.className = "info-list";
    pane.appendChild(dl);
    var ext = CORE.extOf(e.name);
    infoRow(dl, t("info.kind"), e.dir ? t("info.folder") : (ext ? tfmt("info.fileKind", { ext: ext.toUpperCase() }) : t("info.file")));
    var sizeDd = infoRow(dl, t("info.size"), e.dir ? "\u2026" : (typeof e.size === "number" ? fmtKB(e.size) + (e.size >= 1024 ? " (" + e.size.toLocaleString(LOC) + " B)" : "") : ""));
    infoRow(dl, t("info.where"), shortenPath(tg.here ? CORE.parentOf(path) || ROOT : CORE.parentOf(path)));
    var mdd = infoRow(dl, t("info.modified"), e.mtime ? new Date(e.mtime).toLocaleString(LOC) : "");
    var tgs = [];
    try { var tm = tags(); tgs = tm && tm.tagsFor ? tm.tagsFor(path).map(function (x2) { return x2.n; }) : []; } catch (x3) { tgs = []; }
    infoRow(dl, t("info.tags"), tgs.join(", "));
    var syncText = "";
    var d = drv();
    if (cloud) syncText = t("info.cloud");
    else if (d && typeof d.marks === "function") {
      var m = d.marks([e], function () { return path; })[path];
      if (m) syncText = d.t("sm." + m);
    }
    if (syncText) infoRow(dl, t("info.sync"), syncText);
    if (CORE.favIs(favs, path)) infoRow(dl, t("info.fav"), t("info.yes"));
    if (e.dir) {
      listView(path).then(function (list) {
        if (tok === infoToken) sizeDd.textContent = tfmt("info.items", { n: list.length });
      }, function () { if (tok === infoToken) sizeDd.textContent = "\u2014"; });
    } else if (!e.mtime && !cloud) {
      FS().stat(path).then(function (st) {
        if (tok !== infoToken || !st) return;
        if (st.mtime) mdd.textContent = new Date(st.mtime).toLocaleString(LOC);
        if (typeof st.size === "number") sizeDd.textContent = fmtKB(st.size);
      }, function () {});
    }
    if (!e.dir) {
      var hashDd = infoRow(dl, t("info.hash"), "");
      infoHashRow(path, e, hashDd, tok);
    }
    var kind = CORE.thumbKind ? CORE.thumbKind(e.name) : "";
    if (!e.dir && !cloud && kind === "image" && (e.size || 0) <= 8 * 1024 * 1024) {
      FS().read(path).then(function (blob) {
        if (tok !== infoToken || !blob) return;
        infoUrl = URL.createObjectURL(blob);
        var img = document.createElement("img");
        img.alt = "";
        img.src = infoUrl;
        box.appendChild(img);
      }, function () {});
    }
  }
  // ---------- Checksum (HASH-1, hash-core.js) ----------
  // In the information panel: Compute shows the SHA-256; «Compare
  // with…» takes a pasted checksum, picks MD5 / SHA-1 / SHA-256 /
  // SHA-512 by its length and says whether the file matches. Up to
  // HASH_MAX the browser's own SHA (crypto.subtle) is used; MD5 and
  // bigger files go through hash-core.js in 8 MB parts, with progress
  // and Stop. Results are kept for the open item only (hashMemo).
  var hashMemo = { key: "", sums: {} }, hashJob = null, HASH_PART = 8 * 1024 * 1024;
  function hashCore() {
    return cleanScript("hash-core.js", function () { return !!window.OrosHashCore; }).then(function () { return window.OrosHashCore; });
  }
  function hexOf(buf) {
    return Array.prototype.map.call(new Uint8Array(buf), function (b) { return (b < 16 ? "0" : "") + b.toString(16); }).join("");
  }
  // The checksum of a file: Promise of hex. job = { stop, onProgress }.
  function hashFile(path, e, algo, job) {
    var key = path + "\n" + (e.size || 0) + "\n" + (e.mtime || "");
    if (hashMemo.key !== key) hashMemo = { key: key, sums: {} };
    if (hashMemo.sums[algo]) return Promise.resolve(hashMemo.sums[algo]);
    var SUBTLE = { sha1: "SHA-1", sha256: "SHA-256", sha512: "SHA-512" };
    return needLocal([path]).then(function (ok) {
      if (!ok) throw new Error("local");
      return FS().read(path);
    }).then(function (blob) {
      if (!blob) throw new Error("read");
      if (SUBTLE[algo] && blob.size <= HASH_MAX && window.crypto && crypto.subtle) {
        return blob.arrayBuffer().then(function (buf) {
          if (job.stop) throw new Error("stop");
          return crypto.subtle.digest(SUBTLE[algo], buf);
        }).then(hexOf);
      }
      return hashCore().then(function (H) {
        var h = H.create(algo), at = 0, size = blob.size;
        function next() {
          if (job.stop) return Promise.reject(new Error("stop"));
          if (at >= size) return h.hex();
          var end = Math.min(size, at + HASH_PART);
          return blob.slice(at, end).arrayBuffer().then(function (buf) {
            h.update(new Uint8Array(buf));
            at = end;
            if (job.onProgress) job.onProgress(size ? at / size : 1);
            return new Promise(function (res) { setTimeout(res, 0); }).then(next);
          });
        }
        return next();
      });
    }).then(function (hex) {
      if (hashMemo.key === key) hashMemo.sums[algo] = hex;
      return hex;
    });
  }
  // ---------- SHA256SUMS (SUMS-1, Soffitta round 2) ----------
  // Check: a SHA256SUMS file's listed files (inside its own folder
  // only) → ✓ / ✗ / missing each. Make: the SHA-256 of every file of a
  // folder and its subfolders (at most MAX_SUMS) → a new SHA256SUMS
  // there, never over a file. One job at a time, with Stop.
  var sumsJob = null;
  function sumsDialog(title) {
    var old = $("dlg-sums");
    if (old) old.remove();
    var dlg = document.createElement("dialog");
    dlg.id = "dlg-sums";
    dlg.className = "f-dialog";
    var h = document.createElement("h3");
    h.textContent = title;
    dlg.appendChild(h);
    var sum = document.createElement("p");
    sum.className = "batch-sum";
    sum.setAttribute("aria-live", "polite");
    dlg.appendChild(sum);
    var ul = document.createElement("ul");
    ul.className = "batch-prev sums-list";
    dlg.appendChild(ul);
    var row = document.createElement("div");
    row.className = "dlg-row";
    var close = document.createElement("button");
    close.type = "button";
    close.className = "primary";
    close.textContent = t("sums.stop");
    close.addEventListener("click", function () { dlg.close(); });
    row.appendChild(close);
    dlg.appendChild(row);
    dlg.addEventListener("close", function () { if (sumsJob) sumsJob.stop = true; dlg.remove(); });
    document.body.appendChild(dlg);
    try { dlg.showModal(); } catch (e) { dlg.setAttribute("open", ""); }
    return {
      say: function (msg) { sum.textContent = msg; },
      add: function (mark, name, cls) {
        var li = document.createElement("li");
        if (cls) li.className = cls;
        li.textContent = mark + " " + name;
        ul.appendChild(li);
      },
      done: function () { close.textContent = t("clean.ok"); }
    };
  }
  function sumsCheck(path) {
    if (sumsJob) { transientNote(t("zip.busy")); return; }
    var job = sumsJob = { stop: false }, folder = DISK_IO.parent(path);
    var ui = sumsDialog(tfmt("sums.checkTitle", { name: baseName(path) }));
    var ok = 0, bad = 0, gone = 0;
    hashCore().then(function (H) {
      return needLocal([path]).then(function (here) {
        if (!here) throw new Error("local");
        return FS().read(path);
      }).then(function (b) { return b.text(); }).then(function (text) {
        var rows = H.parseSums(text);
        if (!rows.length) { ui.say(t("sums.none")); return; }
        return rows.reduce(function (ch, r, i) {
          return ch.then(function () {
            if (job.stop) return;
            ui.say(tfmt("sums.checking", { n: i + 1, t: rows.length }));
            var p = join(folder, r.name);
            return FS().stat(p).then(function (st) {
              if (!st || st.dir) { gone++; ui.add("?", tfmt("sums.missing", { name: r.name }), "sums-gone"); return; }
              return hashFile(p, st, "sha256", job).then(function (hex) {
                if (H.same(hex, r.hex)) { ok++; ui.add("\u2713", r.name, "sums-ok"); }
                else { bad++; ui.add("\u2717", tfmt("sums.differs", { name: r.name }), "sums-bad"); }
              });
            }, function () { gone++; ui.add("?", tfmt("sums.missing", { name: r.name }), "sums-gone"); });
          });
        }, Promise.resolve()).then(function () {
          if (!job.stop) ui.say(tfmt("sums.result", { ok: ok, bad: bad, gone: gone }));
        });
      });
    }).catch(function () { if (!job.stop) ui.say(t("toast.opFail")); })
      .then(function () { if (sumsJob === job) sumsJob = null; ui.done(); });
  }
  function sumsMake(dir) {
    if (sumsJob) { transientNote(t("zip.busy")); return; }
    var job = sumsJob = { stop: false }, files = [], rows = [];
    var ui = sumsDialog(tfmt("sums.makeTitle", { name: baseName(dir) }));
    function walk(p, rel) {
      if (job.stop || files.length >= 5000) return Promise.resolve();
      return fsList(p, true).then(function (list) {
        return list.reduce(function (ch, e) {
          return ch.then(function () {
            var r = rel ? rel + "/" + e.name : e.name;
            if (e.dir) return walk(join(p, e.name), r);
            if (files.length < 5000 && !(!rel && /^SHA256SUMS( \(\d+\))?$/i.test(e.name))) files.push({ path: join(p, e.name), name: r, e: e });
          });
        }, Promise.resolve());
      });
    }
    hashCore().then(function (H) {
      return walk(dir, "").then(function () {
        return files.reduce(function (ch, f, i) {
          return ch.then(function () {
            if (job.stop) return;
            ui.say(tfmt("sums.making", { n: i + 1, t: files.length }));
            return hashFile(f.path, f.e, "sha256", job).then(function (hex) { rows.push({ name: f.name, hex: hex }); },
              function () { if (!job.stop) ui.add("\u2717", tfmt("sums.skipped", { name: f.name }), "sums-bad"); });
          });
        }, Promise.resolve());
      }).then(function () {
        if (job.stop) return;
        if (!rows.length) { ui.say(t("sums.empty")); return; }
        return fsList(dir, true).then(function (list) {
          var nm = uniqueName("SHA256SUMS", list.map(function (e) { return e.name; }));
          var dst = join(dir, nm);
          return DISK_IO.write(dst, new Blob([H.makeSums(rows)], { type: "text/plain" })).then(function () {
            DISK_IO.done(dst);
            DISK_IO.refresh();
            ui.say(tfmt("sums.made", { n: rows.length, name: nm }));
          });
        });
      });
    }).catch(function () { if (!job.stop) ui.say(t("toast.opFail")); })
      .then(function () { if (sumsJob === job) sumsJob = null; ui.done(); });
  }
  function hashButton(label, fn) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "info-hash-btn";
    b.textContent = label;
    b.addEventListener("click", fn);
    return b;
  }
  function infoHashRow(path, e, dd, tok) {
    dd.textContent = "";
    var out = document.createElement("div");
    out.className = "info-hash-out";
    var cmp = document.createElement("input");
    cmp.type = "text";
    cmp.className = "info-hash-cmp";
    cmp.id = "info-hash-cmp";
    cmp.spellcheck = false;
    cmp.autocomplete = "off";
    cmp.placeholder = t("info.cmpPh");
    cmp.setAttribute("aria-label", t("info.cmp"));
    var verdict = document.createElement("div");
    verdict.className = "info-hash-verdict";
    verdict.setAttribute("role", "status");
    dd.appendChild(out);
    dd.appendChild(cmp);
    dd.appendChild(verdict);
    function live() { return tok === infoToken; }
    function stopJob() { if (hashJob) { hashJob.stop = true; hashJob = null; } }
    // run(algo, into): computes, showing progress and Stop in `into`
    function run(algo, into, done) {
      stopJob();
      var job = hashJob = { stop: false };
      into.textContent = "";
      var msg = document.createElement("span");
      msg.textContent = t("info.hashing");
      into.appendChild(msg);
      into.appendChild(document.createTextNode(" "));
      into.appendChild(hashButton(t("info.stop"), function () { stopJob(); into.textContent = ""; if (done) done(null, "stop"); }));
      job.onProgress = function (f) {
        if (live() && !job.stop) msg.textContent = t("info.hashingPct").replace("{p}", String(Math.floor(f * 100)));
      };
      hashFile(path, e, algo, job).then(function (hex) {
        if (!live() || job.stop) return;
        if (hashJob === job) hashJob = null;
        done(hex);
      }, function (err) {
        if (!live() || job.stop) return;
        if (hashJob === job) hashJob = null;
        done(null, err && err.message);
      });
    }
    function showSum(algo, hex) {
      out.textContent = "";
      var lab = document.createElement("span");
      lab.className = "info-hash-algo";
      lab.textContent = (window.OrosHashCore ? window.OrosHashCore.LABELS[algo] : algo.toUpperCase());
      var code = document.createElement("code");
      code.className = "info-hash";
      code.textContent = hex;
      out.appendChild(lab);
      out.appendChild(code);
      out.appendChild(hashButton(t("info.copy"), function () {
        try { navigator.clipboard.writeText(hex).then(function () { transientNote(t("info.copied")); }, function () {}); } catch (x) {}
      }));
    }
    function computeShown() {
      run("sha256", out, function (hex, err) {
        if (hex) { hashCore().then(function () { if (live()) showSum("sha256", hex); }, function () { showSum("sha256", hex); }); return; }
        if (err === "stop") { idle(); return; }
        out.textContent = t("toast.opFail");
      });
    }
    function idle() {
      out.textContent = "";
      out.appendChild(hashButton(t("info.compute"), computeShown));
    }
    var cmpTimer = null;
    function compare() {
      var text = cmp.value;
      verdict.textContent = "";
      verdict.className = "info-hash-verdict";
      if (!text.trim()) return;
      hashCore().then(function (H) {
        if (!live() || cmp.value !== text) return;
        var want = H.detect(text);
        if (!want) { verdict.textContent = t("info.cmpUnknown"); return; }
        run(want.algo, verdict, function (hex, err) {
          if (cmp.value !== text) return;
          if (!hex) { verdict.textContent = err === "stop" ? "" : t("toast.opFail"); return; }
          var ok = H.same(hex, want.hex);
          verdict.className = "info-hash-verdict " + (ok ? "ok" : "bad");
          verdict.textContent = (ok ? "\u2713 " + t("info.cmpSame") : "\u2717 " + t("info.cmpDiff")).replace("{a}", H.LABELS[want.algo]);
          if (want.algo === "sha256" || !out.querySelector("code")) showSum(want.algo, hex);
        });
      }, function () { if (live()) verdict.textContent = t("toast.opFail"); });
    }
    cmp.addEventListener("input", function () {
      clearTimeout(cmpTimer);
      cmpTimer = setTimeout(compare, 250);
    });
    if ((e.size || 0) > HASH_MAX) {
      var note = document.createElement("div");
      note.className = "info-hash-note";
      note.textContent = t("info.bigNote");
      dd.insertBefore(note, cmp);
    }
    idle();
    if (hashAuto === path) {
      hashAuto = "";
      computeShown();
      setTimeout(function () { if (live()) try { cmp.focus(); } catch (x) {} }, 0);
    }
  }
  var hashAuto = "";
  document.addEventListener("keydown", function (e) {
    if (!fk(e, "info")) return;
    if (typingIn(e.target) || document.querySelector("dialog[open]")) return;
    e.preventDefault();
    infoToggle();
  });

  // ---------- L4 Batch rename ----------
  // Rename with several items selected: replace text, add text, number
  // or change case, with a live list of old → new names. Nothing runs
  // while a name is not allowed, given twice or taken by an item that
  // stays; a ring of names goes through a temporary name. One Undo.
  var batchItems = [], batchOthers = {};
  // DATE-1 (Soffitta tool 7, P6): the date of each item for the "date"
  // mode, read once per dialog: the photo's EXIF date, else a date in
  // its name (IMG_20261219_134501.jpg), else the modified time
  // (photos-core.js pickDate; only the first 128 KB of a picture are
  // read). Folders keep their names.
  var batchDates = null, batchDatesTok = 0, batchDatesDone = 0;
  function batchLoadDates() {
    if (batchDates) return;
    var tok = ++batchDatesTok, items = batchItems.slice();
    batchDates = new Array(items.length);
    batchDatesDone = 0;
    cleanScript("photos-core.js", function () { return !!window.OrosPhotosCore; }).then(function () {
      var PH = window.OrosPhotosCore, next = 0;
      function one(i) {
        var it = items[i];
        if (it.isDir) return Promise.resolve(0);
        // a listing may not carry the time: ask the file itself
        var when = it.mtime ? Promise.resolve(it.mtime) : FS().stat(it.path).then(function (st) { return (st && st.mtime) || 0; }, function () { return 0; });
        return when.then(function (mt) {
          it.mtime = typeof mt === "number" ? mt : (new Date(mt).getTime() || 0);
          var tz = new Date(it.mtime || Date.now()).getTimezoneOffset();
          var head = PH.kindOf(it.name) === "image"
            ? FS().read(it.path).then(function (blob) { return blob ? blob.slice(0, 128 * 1024).arrayBuffer() : null; })
                .then(function (buf) { return buf ? PH.readExif(new Uint8Array(buf)) : null; }, function () { return null; })
            : Promise.resolve(null);
          return head.then(function (exif) {
            return PH.pickDate({ exif: exif, name: it.name, mtime: it.mtime, tz: tz }).t || 0;
          });
        });
      }
      function worker() {
        if (tok !== batchDatesTok || next >= items.length) return Promise.resolve();
        var i = next++;
        return one(i).then(function (t) {
          if (tok !== batchDatesTok) return;
          batchDates[i] = t;
          batchDatesDone++;
          if (batchDatesDone % 10 === 0 || batchDatesDone === items.length) batchPaint();
        }, function () { batchDates[i] = 0; batchDatesDone++; }).then(worker);
      }
      return Promise.all([worker(), worker(), worker(), worker()]);
    }).then(function () { if (tok === batchDatesTok) batchPaint(); }, function () {
      if (tok !== batchDatesTok) return;
      batchDates = batchItems.map(function (it) { return it.isDir ? 0 : Math.max(0, (it.mtime || 0) - new Date(it.mtime || 0).getTimezoneOffset() * 60000); });
      batchDatesDone = batchItems.length;
      batchPaint();
    });
  }
  function batchOpen() {
    var d = drv();
    var paths = selectionPaths().filter(function (p) {
      return !CORE.isTrashPath(p) && !(d && typeof d.isLabelPath === "function" && d.isLabelPath(p));
    });
    if (!paths.length) return;
    var order = {};
    lastEntries.forEach(function (e, i) { order[entryPath(e)] = i; });
    paths.sort(function (a, b) {
      var ia = a in order ? order[a] : 1e9, ib = b in order ? order[b] : 1e9;
      return ia - ib || (a < b ? -1 : 1);
    });
    needLocal(paths).then(function (ok) {
      if (!ok) return null;
      refreshKeepSel(paths);
      var dirs = {};
      paths.forEach(function (p) { dirs[parentOf(p)] = 1; });
      var names = {};
      return Promise.all(Object.keys(dirs).map(function (dir) {
        return fsList(dir, true).then(function (list) { names[dir] = list; }, function () { names[dir] = []; });
      })).then(function () {
        var inSel = {};
        paths.forEach(function (p) { inSel[p] = 1; });
        batchItems = paths.map(function (p) {
          var dir = parentOf(p), nm = baseName(p), isDir = false, mtime = 0;
          (names[dir] || []).forEach(function (e) { if (e.name === nm) { isDir = !!e.dir; mtime = e.mtime || 0; } });
          return { path: p, dir: dir, name: nm, isDir: isDir, mtime: mtime };
        });
        batchOthers = {};
        batchDates = null;
        batchDatesTok++;
        Object.keys(names).forEach(function (dir) {
          batchOthers[dir] = names[dir].filter(function (e) { return !inSel[join(dir, e.name)]; }).map(function (e) { return e.name; });
        });
        batchDialog();
      });
    });
  }
  function batchField(parent, labelKey, input) {
    var l = document.createElement("label");
    l.className = "batch-field";
    var s = document.createElement("span");
    s.textContent = t(labelKey);
    l.appendChild(s);
    l.appendChild(input);
    parent.appendChild(l);
    return input;
  }
  function batchInput(type, name, value) {
    var i = document.createElement(type === "select" ? "select" : "input");
    if (type !== "select") { i.type = type; i.autocomplete = "off"; i.spellcheck = false; }
    i.name = name;
    if (value != null) i.value = value;
    return i;
  }
  function batchSelect(name, keys) {
    var sel = batchInput("select", name);
    keys.forEach(function (k) {
      var o = document.createElement("option");
      o.value = k[0];
      o.textContent = t(k[1]);
      sel.appendChild(o);
    });
    return sel;
  }
  function batchDialog() {
    var dlg = $("dlg-batch");
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.id = "dlg-batch";
      dlg.className = "f-dialog";
      var form = document.createElement("form");
      form.method = "dialog";
      form.autocomplete = "off";
      var h = document.createElement("h3");
      h.className = "batch-title";
      form.appendChild(h);
      var top = document.createElement("div");
      top.className = "batch-grid";
      batchField(top, "batch.mode", batchSelect("mode", [["replace", "batch.replace"], ["add", "batch.add"], ["number", "batch.number"], ["date", "batch.date"], ["case", "batch.case"]]));
      form.appendChild(top);
      var panes = {
        replace: function (g) {
          batchField(g, "batch.find", batchInput("text", "find", ""));
          batchField(g, "batch.with", batchInput("text", "repl", ""));
          var c = batchInput("checkbox", "matchCase");
          var l = document.createElement("label");
          l.className = "batch-check";
          l.appendChild(c);
          l.appendChild(document.createTextNode(" " + t("batch.matchCase")));
          g.appendChild(l);
        },
        add: function (g) {
          batchField(g, "batch.text", batchInput("text", "text", ""));
          batchField(g, "batch.where", batchSelect("where", [["end", "batch.atEnd"], ["start", "batch.atStart"]]));
        },
        number: function (g) {
          batchField(g, "batch.tpl", batchInput("text", "tpl", t("batch.tplDefault")));
          var st = batchField(g, "batch.from", batchInput("number", "start", "1"));
          st.min = "0"; st.step = "1";
          var pd = batchField(g, "batch.pad", batchInput("number", "pad", "2"));
          pd.min = "1"; pd.max = "9"; pd.step = "1";
        },
        date: function (g) {
          batchField(g, "batch.dateWhere", batchSelect("dateWhere", [["start", "batch.dateStart"], ["only", "batch.dateOnly"]]));
          batchField(g, "batch.dateFmt", batchSelect("dateFmt", [["datetime", "batch.dateTime"], ["date", "batch.dateDay"]]));
          var hint = document.createElement("p");
          hint.className = "batch-hint";
          hint.textContent = t("batch.dateSrc");
          g.appendChild(hint);
        },
        "case": function (g) {
          batchField(g, "batch.caseKind", batchSelect("caseKind", [["lower", "batch.lower"], ["upper", "batch.upper"], ["title", "batch.titleCase"], ["same", "batch.caseSame"]]));
          // TIDY-1: three ticks after the case (Greeklish loads Text case's core on use).
          [["dash", "batch.tidyDash"], ["noAcc", "batch.tidyAcc"], ["latin", "batch.tidyLatin"]].forEach(function (c) {
            var cb = batchInput("checkbox", c[0]);
            if (c[0] === "latin") cb.addEventListener("change", function () {
              if (cb.checked && !window.TextCaseCore) cleanScript("../textcase/core.js", function () { return !!window.TextCaseCore; }).then(batchPaint, function () {});
            });
            var l = document.createElement("label");
            l.className = "batch-check";
            l.appendChild(cb);
            l.appendChild(document.createTextNode(" " + t(c[1])));
            g.appendChild(l);
          });
        }
      };
      Object.keys(panes).forEach(function (k) {
        var g = document.createElement("div");
        g.className = "batch-grid batch-pane";
        g.dataset.mode = k;
        panes[k](g);
        form.appendChild(g);
      });
      var keep = batchInput("checkbox", "keepExt");
      keep.checked = true;
      var kl = document.createElement("label");
      kl.className = "batch-check";
      kl.appendChild(keep);
      kl.appendChild(document.createTextNode(" " + t("batch.keepExt")));
      form.appendChild(kl);
      var ul = document.createElement("ul");
      ul.className = "batch-prev";
      form.appendChild(ul);
      var sum = document.createElement("p");
      sum.className = "batch-sum";
      sum.setAttribute("aria-live", "polite");
      form.appendChild(sum);
      var row = document.createElement("div");
      row.className = "dlg-row";
      var cancel = document.createElement("button");
      cancel.type = "button";
      cancel.textContent = t("dlg.cancel");
      cancel.addEventListener("click", function () { dlg.close(); });
      var go = document.createElement("button");
      go.type = "submit";
      go.className = "primary batch-go";
      go.textContent = t("batch.go");
      row.appendChild(cancel);
      row.appendChild(go);
      form.appendChild(row);
      form.addEventListener("input", batchPaint);
      form.addEventListener("change", batchPaint);
      form.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var plan = batchPlan();
        if (!plan.ok || !plan.pairs.length) return;
        dlg.close();
        batchRun(plan.pairs);
      });
      dlg.appendChild(form);
      document.body.appendChild(dlg);
    }
    dlg.querySelector(".batch-title").textContent = tfmt("batch.title", { n: batchItems.length });
    batchPaint();
    if (!dlg.open) { try { dlg.showModal(); } catch (e) { dlg.setAttribute("open", ""); } }
    setTimeout(function () {
      var m = dlg.querySelector('select[name="mode"]').value;
      var f = dlg.querySelector('.batch-pane[data-mode="' + m + '"] input');
      if (f) f.focus();
    }, 50);
  }
  function batchOpts() {
    var f = $("dlg-batch").querySelector("form");
    var v = function (n) { var el = f.elements[n]; return el ? (el.type === "checkbox" ? el.checked : el.value) : ""; };
    return { mode: v("mode"), find: v("find"), repl: v("repl"), matchCase: v("matchCase"), text: v("text"),
             where: v("where"), tpl: v("tpl"), start: v("start"), pad: v("pad"), caseKind: v("caseKind"), keepExt: v("keepExt"),
             dateWhere: v("dateWhere"), dateFmt: v("dateFmt"), dash: v("dash"), noAcc: v("noAcc"), latin: v("latin"),
             toLatin: window.TextCaseCore ? function (x) { return window.TextCaseCore.toLatin(x, false); } : null };
  }
  function batchPlan() {
    var o = batchOpts();
    if (o.mode === "date") {
      batchLoadDates();
      o.dates = batchDates || [];
      o.dateSeq = CORE.dateSeq(batchItems, o.dates, o.dateFmt);
    }
    var nn = batchItems.map(function (it, i) { return CORE.batchName(it.name, it.isDir, o, i); });
    var st = CORE.batchCheck(batchItems, nn, batchOthers, BAD_CHARS, function (dir, n) {
      return dir === ROOT && HIDDEN_ROOT.indexOf(n) !== -1;
    });
    var pairs = [], bad = 0;
    st.forEach(function (s, i) {
      if (s === "ok") pairs.push([batchItems[i].path, join(batchItems[i].dir, nn[i])]);
      else if (s !== "same") bad++;
    });
    var reading = o.mode === "date" && batchDatesDone < batchItems.length;
    return { o: o, names: nn, st: st, pairs: pairs, bad: bad, ok: bad === 0 && !reading, reading: reading };
  }
  function batchPaint() {
    var dlg = $("dlg-batch");
    if (!dlg) return;
    var plan = batchPlan();
    dlg.querySelectorAll(".batch-pane").forEach(function (g) { g.hidden = g.dataset.mode !== plan.o.mode; });
    var ul = dlg.querySelector(".batch-prev");
    ul.textContent = "";
    batchItems.forEach(function (it, i) {
      var li = document.createElement("li");
      li.className = "batch-" + plan.st[i];
      var a = document.createElement("span");
      a.className = "batch-old";
      a.textContent = it.name;
      var arrow = document.createElement("span");
      arrow.className = "batch-arrow";
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = "→";
      var b = document.createElement("span");
      b.className = "batch-new";
      b.textContent = plan.names[i] || "—";
      li.appendChild(a);
      li.appendChild(arrow);
      li.appendChild(b);
      if (plan.st[i] !== "ok" && plan.st[i] !== "same") {
        var why = document.createElement("span");
        why.className = "batch-why";
        why.textContent = t("batch." + plan.st[i]);
        li.appendChild(why);
      }
      ul.appendChild(li);
    });
    var sum = dlg.querySelector(".batch-sum");
    sum.textContent = plan.reading ? tfmt("batch.dateReading", { n: batchDatesDone, m: batchItems.length })
      : plan.bad ? (plan.bad === 1 ? t("batch.fix1") : tfmt("batch.fix", { n: plan.bad }))
      : plan.pairs.length ? tfmt("batch.sum", { n: plan.pairs.length }) : t("batch.none");
    sum.classList.toggle("bad", !!plan.bad);
    dlg.querySelector(".batch-go").disabled = !plan.ok || !plan.pairs.length;
  }
  function batchRun(pairs) {
    var steps = CORE.batchSteps(pairs);
    var op = opStart("rename", pairs.length);
    var done = [], temps = {}, failed = false, chain = Promise.resolve(true);
    steps.forEach(function (sp) {
      chain = chain.then(function (go) {
        if (!go || failed) return false;
        // Pause and Cancel only between whole renames, never inside a ring.
        var gate = Object.keys(temps).length ? Promise.resolve(true) : opGate(op);
        return gate.then(function (g) {
          if (!g) return false;
          return there(sp[0]).then(function (st) {
            if (!st) { failed = true; return false; }
            return relocate(sp[0], sp[1], !!st.dir).then(function () {
              done.push(sp);
              if (temps[sp[0]]) delete temps[sp[0]];
              else if (baseName(sp[1]).indexOf(".oros-rename-") === 0) temps[sp[1]] = 1;
              else opStep(op, baseName(sp[1]));
              return true;
            }, function () { failed = true; return false; });
          });
        });
      });
    });
    chain.then(function () {
      opEnd(op);
      var n = done.filter(function (sp) { return baseName(sp[1]).indexOf(".oros-rename-") !== 0; }).length;
      if (done.length) undoNote(failed ? tfmt("batch.part", { n: n, m: pairs.length }) : tfmt("batch.done", { n: n }), { k: "mv", pairs: done });
      else if (failed) transientNote(t("toast.opFail"));
      markDirty();
      clearSelection();
      refresh();
    });
  }

  // ---------- L5 Keyboard ----------
  // The keys of desktop file managers: arrows/Home/End move (Shift
  // extends, Ctrl only moves the focus), Ctrl+A, F2, Ctrl+C/X/V,
  // Backspace or Alt+Up, Alt+Left/Right (also the mouse's back and
  // forward buttons), Ctrl+F or /, Ctrl+Shift+N, F5, typing a name
  // jumps to it, ? lists them all. Never while typing, in a dialog or
  // in the preview.
  var navBack = [], navFwd = [], navFromHist = false, NAV_MAX = 50;
  function navHistPush(path) {
    if (navFromHist) { navFromHist = false; return; }
    if (view === "files" && cwd && cwd !== path) {
      navBack.push(cwd);
      if (navBack.length > NAV_MAX) navBack.shift();
      navFwd = [];
    }
  }
  function navStep(fwd) {
    var from = fwd ? navFwd : navBack, to = fwd ? navBack : navFwd;
    var p = from.pop();
    if (!p) return;
    if (view === "files" && cwd) to.push(cwd);
    navFromHist = true;
    navigate(p);
  }
  var clip = null;   // { cut: bool, paths: [] } — this window only
  function clipSet(cut) {
    var paths = selectionPaths().filter(function (p) { return !CORE.isTrashPath(p); });
    if (!paths.length || view === "trash") return;
    clip = { cut: !!cut, paths: paths };
    clipPaint();
    transientNote(tfmt(cut ? "kb.cutN" : "kb.copiedN", { n: paths.length }));
  }
  function clipPaint() {
    var on = {};
    if (clip && clip.cut) clip.paths.forEach(function (p) { on[p] = 1; });
    var rows = $("entries") ? $("entries").querySelectorAll(".entry") : [];
    for (var i = 0; i < rows.length; i++) rows[i].classList.toggle("cut", !!on[rows[i].dataset.path]);
  }
  function clipPaste() {
    if (!clip || view !== "files") return;
    var c = clip, dst = cwd;
    needLocal(c.paths).then(function (ok) {
      if (!ok) return;
      if (c.cut) { clip = null; performMove(c.paths, dst); }
      else performCopy(c.paths, dst);
    });
  }
  function kbRows() { return $("entries") ? Array.prototype.slice.call($("entries").querySelectorAll(".entry")) : []; }
  function kbCols(rows) {
    if (prefs.layout !== "grid" || rows.length < 2) return 1;
    var top = rows[0].offsetTop, n = 0;
    while (n < rows.length && rows[n].offsetTop === top) n++;
    return Math.max(1, n);
  }
  function kbMove(key, ev) {
    var rows = kbRows();
    if (!rows.length) return;
    var cur = rows.indexOf(document.activeElement);
    if (cur < 0) {
      var prim = selectionPrimary();
      cur = prim ? rows.findIndex(function (r) { return r.dataset.path === prim.path; }) : -1;
    }
    var cols = kbCols(rows), n = rows.length, to;
    if (cur < 0) to = key === "End" || key === "ArrowUp" ? n - 1 : 0;
    else if (key === "ArrowDown") to = Math.min(n - 1, cur + cols);
    else if (key === "ArrowUp") to = Math.max(0, cur - cols);
    else if (key === "ArrowRight") to = Math.min(n - 1, cur + 1);
    else if (key === "ArrowLeft") to = Math.max(0, cur - 1);
    else if (key === "Home") to = 0;
    else if (key === "End") to = n - 1;
    else if (key === "PageDown") to = Math.min(n - 1, cur + 10 * cols);
    else if (key === "PageUp") to = Math.max(0, cur - 10 * cols);
    var li = rows[to];
    li.focus();
    try { li.scrollIntoView({ block: "nearest" }); } catch (x) {}
    if (ev.ctrlKey || ev.metaKey) return;          // focus only; Space toggles
    var idx = +li.dataset.index;
    if (ev.shiftKey) {
      if (anchorIndex < 0) anchorIndex = cur < 0 ? idx : +rows[cur].dataset.index;
      selectedPaths = {};
      var a = Math.min(anchorIndex, idx), b = Math.max(anchorIndex, idx);
      for (var i = a; i <= b; i++) if (lastEntries[i]) selectedPaths[entryPath(lastEntries[i])] = true;
    } else {
      selectedPaths = {};
      selectedPaths[li.dataset.path] = true;
      anchorIndex = idx;
    }
    paintSelection();
    updateActionButtons();
  }
  var kbTyped = "", kbTypedAt = 0;
  function kbJump(ch) {
    var now = Date.now();
    kbTyped = (now - kbTypedAt > 1000 ? "" : kbTyped) + ch;
    kbTypedAt = now;
    var want = CORE.fold(kbTyped);
    var rows = kbRows();
    for (var i = 0; i < rows.length; i++) {
      var e = lastEntries[+rows[i].dataset.index];
      if (!e) continue;
      if (CORE.fold(e.disp || e.name).indexOf(want) === 0 || CORE.fold(e.name).indexOf(want) === 0) {
        selectedPaths = {};
        selectedPaths[rows[i].dataset.path] = true;
        anchorIndex = +rows[i].dataset.index;
        rows[i].focus();
        try { rows[i].scrollIntoView({ block: "nearest" }); } catch (x) {}
        paintSelection();
        updateActionButtons();
        return;
      }
    }
  }
  // P14 F-C2: the keys marked { id } are Files keys the person can
  // change in Settings › Keyboard shortcuts (keys-core.js); the sheet
  // shows them as they are set now ("" = off: left out).
  var KB_LIST = [
    ["↑ ↓ ← → · Home · End", "kb.move"], ["Shift + ↑ ↓", "kb.extend"],
    ["Space", "kb.toggle"], ["Ctrl+A", "kb.all"], ["Enter", "kb.open"], [{ id: "info" }, "act.info"],
    [{ id: "rename" }, "act.rename"], ["Ctrl+C · Ctrl+X · Ctrl+V", "kb.clip"], ["Delete", "kb.trash"],
    ["Shift+Delete", "kb.forever"], ["Ctrl+Z · Ctrl+Y", "kb.undo"], ["Backspace · Alt+↑", "kb.up"],
    ["Alt+← · Alt+→", "kb.backFwd"], [{ id: "search", more: "/" }, "kb.search"], [{ id: "newFolder" }, "kb.newFolder"],
    [{ id: "path" }, "fk.path"], [{ id: "tags" }, "fk.tags"], [{ id: "view" }, "fk.view"],
    [{ id: "refresh" }, "kb.refresh"], [{ id: "pane" }, "pane.title"], [{ id: "hidden" }, "hidden.show"], [{ id: "filter", more: "Ctrl+S" }, "kb.filter"], ["Ctrl+Shift+I", "filter.invert"], ["a…z", "kb.jump"], ["Esc", "kb.esc"], ["?", "kb.title"]
  ];
  // The Files key, as the person set it (keys-core.js). Without the
  // module (an old cached page) the defaults still work.
  function fk(e, id) {
    var K = window.OrosFilesKeys;
    return !!(K && K.is(e, id));
  }
  function fkShow(id) {
    var K = window.OrosFilesKeys;
    return K ? K.show(K.comboFor(id)) : "";
  }
  function kbKeysText(k) {
    if (typeof k === "string") return k;
    var c = fkShow(k.id);
    return [c, k.more || ""].filter(Boolean).join(" \u00b7 ");
  }
  function kbSheet() {
    var dlg = $("dlg-keys");
    if (dlg && !dlg.open) { dlg.remove(); dlg = null; }   // the keys may have changed since
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.id = "dlg-keys";
      dlg.className = "f-dialog";
      var h = document.createElement("h3");
      h.textContent = t("kb.title");
      dlg.appendChild(h);
      var dl = document.createElement("dl");
      dl.className = "kb-list";
      KB_LIST.forEach(function (k) {
        var keys = kbKeysText(k[0]);
        if (!keys) return;   // a Files key turned off
        var dt = document.createElement("dt");
        keys.split(" \u00b7 ").forEach(function (part, i) {
          if (i) dt.appendChild(document.createTextNode(" "));
          var kbd = document.createElement("kbd");
          kbd.textContent = part;
          dt.appendChild(kbd);
        });
        var dd = document.createElement("dd");
        dd.textContent = t(k[1]);
        dl.appendChild(dt);
        dl.appendChild(dd);
      });
      dlg.appendChild(dl);
      var where = document.createElement("p");
      where.className = "hint kb-where";
      where.textContent = t("fk.where");
      dlg.appendChild(where);
      var row = document.createElement("div");
      row.className = "dlg-row";
      var close = document.createElement("button");
      close.type = "button";
      close.textContent = t("sync.close");
      close.addEventListener("click", function () { dlg.close(); });
      row.appendChild(close);
      dlg.appendChild(row);
      document.body.appendChild(dlg);
    }
    if (!dlg.open) { try { dlg.showModal(); } catch (e) { dlg.setAttribute("open", ""); } }
    var cb = dlg.querySelector(".dlg-row button");
    if (cb) cb.focus();
  }
  function kbBusy(e) {
    return typingIn(e.target) || typingIn(document.activeElement) || pvOverlay || !!document.querySelector("dialog[open], #dbx-pv");
  }
  document.addEventListener("keydown", function (e) {
    if (e.defaultPrevented || kbBusy(e)) return;
    var k = e.key || "", ctrl = e.ctrlKey || e.metaKey, lk = k.toLowerCase();
    var onRow = !!(e.target && e.target.classList && e.target.classList.contains("entry"));
    var done = function () { e.preventDefault(); };
    if (ctxMenu && k !== "Escape") return;
    if (/^(Arrow(Up|Down|Left|Right)|Home|End|PageUp|PageDown)$/.test(k) && !e.altKey) {
      var ae = document.activeElement;
      if (!onRow && ae && ae !== document.body && !($("entries") && $("entries").contains(ae))) return;   // the tree and buttons keep their keys
      if (colsOn() && (k === "ArrowLeft" || k === "ArrowRight") && !e.shiftKey && !ctrl) { done(); colsStep(k === "ArrowRight"); return; }
      if (prefs.layout !== "grid" && (k === "ArrowLeft" || k === "ArrowRight")) return;
      done(); kbMove(k, e); return;
    }
    if (e.altKey && !ctrl && k === "ArrowUp") { done(); $("up").click(); return; }
    if (e.altKey && !ctrl && (k === "ArrowLeft" || k === "ArrowRight")) { done(); navStep(k === "ArrowRight"); return; }
    if (k === "Backspace" && !ctrl && !e.altKey) { done(); $("up").click(); return; }
    if (fk(e, "rename")) { done(); if (!$("rename").disabled) $("rename").click(); return; }
    if (fk(e, "refresh")) { done(); refresh(); return; }
    if (fk(e, "path")) { done(); pathEdit(); return; }
    if (fk(e, "tags")) { done(); tagSelection(); return; }
    if (fk(e, "view")) { done(); setLayout(nextLayout()); return; }
    if (ctrl && !e.altKey && !e.shiftKey && lk === "a") { done(); lastEntries.forEach(function (x) { selectedPaths[entryPath(x)] = true; }); paintSelection(); updateActionButtons(); return; }
    if (ctrl && !e.altKey && !e.shiftKey && (lk === "c" || lk === "x")) {
      if (window.getSelection && String(window.getSelection())) return;   // copying page text
      done(); clipSet(lk === "x"); return;
    }
    if (ctrl && !e.altKey && !e.shiftKey && lk === "v") { done(); clipPaste(); return; }
    if (fk(e, "newFolder")) { done(); if (!$("new-folder").disabled) openNameDialog("folder"); return; }
    if (fk(e, "search") || (k === "/" && !ctrl && !e.altKey)) {
      var si = $("search-input");
      if (si) { done(); si.focus(); try { si.select(); } catch (x) {} }
      return;
    }
    if (k === "?" && !ctrl && !e.altKey) { done(); kbSheet(); return; }
    if (!onRow && !ctrl && !e.altKey && k === "Enter") {
      var p = selectionPrimary();
      if (p && selectionCount() === 1) {
        for (var i = 0; i < lastEntries.length; i++) if (entryPath(lastEntries[i]) === p.path) { done(); activateEntry(lastEntries[i], p.path); return; }
      }
      return;
    }
    if (!onRow && k === "Delete" && selectionCount() > 0) { done(); openDeleteDialog(e.shiftKey || view === "trash" ? "forever" : "trash"); return; }
    if (k === "Escape" && clip && clip.cut) { clip = null; clipPaint(); return; }
    if (!ctrl && !e.altKey && k.length === 1 && k !== " " && /\S/.test(k)) { kbJump(k); }
  });
  document.addEventListener("mouseup", function (e) {
    if (e.button !== 3 && e.button !== 4) return;
    if (pvOverlay || document.querySelector("dialog[open]")) return;
    e.preventDefault();
    navStep(e.button === 4);
  });

  // ---------- L6 Tabs and a second folder (computer) ----------
  // Tabs: several folders open, one list shown; each tab remembers its
  // folder (device-local prefs.tabs / prefs.tab). The strip shows only
  // with two tabs or more and only on a wide screen. The second folder
  // (F3 or the toolbar button) lists another folder beside this one:
  // drag between them (Ctrl copies), or Copy here / Move here for the
  // selection of the main list.
  function wideScreen(px) {
    try { return window.matchMedia("(min-width: " + px + "px)").matches; } catch (e) { return true; }
  }
  function folderLabel(p) {
    if (!p || p === ROOT) return t("tree.root");
    var d = drv();
    if (d && typeof d.isLabelPath === "function" && d.isLabelPath(p)) return CORE.nameOf(names, p) || d.defaultName(p);
    if (d && typeof d.root === "function" && p === d.root()) return "Drive";
    return baseName(p);
  }
  function tabsList() { return prefs && Array.isArray(prefs.tabs) ? prefs.tabs : []; }
  function tabNote(path) {
    var tl = tabsList();
    if (tl.length > 1 && tl[prefs.tab]) { tl[prefs.tab].p = path; savePrefs(); }
    tabsPaint(path);
  }
  function tabOpen(path) {
    var tl = tabsList();
    if (tl.length < 2) { prefs.tabs = tl = [{ p: view === "files" ? cwd : ROOT }]; prefs.tab = 0; }
    tl.push({ p: path });
    prefs.tab = tl.length - 1;
    savePrefs();
    navigate(path);
  }
  function tabSwitch(i) {
    var tl = tabsList();
    if (!tl[i] || i === prefs.tab) return;
    prefs.tab = i;
    savePrefs();
    var p = tl[i].p || ROOT;
    there(p).then(function (st) { navigate(st && p.indexOf(ROOT) === 0 ? p : ROOT); });
  }
  function tabClose(i) {
    var tl = tabsList();
    if (!tl[i]) return;
    tl.splice(i, 1);
    var was = prefs.tab;
    if (tl.length < 2) { prefs.tabs = []; prefs.tab = 0; savePrefs(); tabsPaint(cwd); if (i === was && tl[0]) navigate(tl[0].p); return; }
    if (i < was || was >= tl.length) prefs.tab = Math.max(0, was - 1);
    savePrefs();
    if (i === was) navigate(tl[prefs.tab].p); else tabsPaint(cwd);
  }
  function tabsPaint(path) {
    var tl = tabsList(), host = $("tabs");
    if (tl.length < 2) { if (host) host.hidden = true; return; }
    if (!host) {
      host = document.createElement("div");
      host.id = "tabs";
      host.setAttribute("role", "tablist");
      var split = $("split");
      if (!split || !split.parentNode) return;
      split.parentNode.insertBefore(host, split);
    }
    host.hidden = false;
    host.textContent = "";
    tl.forEach(function (tb, i) {
      var b = document.createElement("div");
      b.className = "tab" + (i === prefs.tab ? " on" : "");
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", i === prefs.tab ? "true" : "false");
      b.tabIndex = 0;
      var p = i === prefs.tab && path ? path : tb.p;
      b.title = shortenPath(p);
      var l = document.createElement("span");
      l.className = "tab-name";
      l.textContent = folderLabel(p);
      var x = document.createElement("button");
      x.type = "button";
      x.className = "tab-x";
      x.textContent = "×";
      x.title = t("tabs.close");
      x.setAttribute("aria-label", t("tabs.close") + ": " + l.textContent);
      x.addEventListener("click", function (ev) { ev.stopPropagation(); tabClose(i); });
      b.appendChild(l);
      b.appendChild(x);
      b.addEventListener("click", function () { tabSwitch(i); });
      b.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); tabSwitch(i); } });
      b.addEventListener("auxclick", function (ev) { if (ev.button === 1) { ev.preventDefault(); tabClose(i); } });
      b.addEventListener("dragover", function (ev) { ev.preventDefault(); });
      b.addEventListener("drop", function (ev) { ev.preventDefault(); handleDrop(ev, tb.p); });
      host.appendChild(b);
    });
    var plus = document.createElement("button");
    plus.type = "button";
    plus.className = "tab-plus";
    plus.textContent = "+";
    plus.title = t("tabs.new");
    plus.setAttribute("aria-label", t("tabs.new"));
    plus.addEventListener("click", function () { tabOpen(view === "files" ? cwd : ROOT); });
    host.appendChild(plus);
  }

  var paneTimer = null, paneToken = 0, paneSel = {}, paneDrag = null;
  function paneOn() { return !!(prefs && prefs.split && prefs.split.on); }
  function paneToggle(on) {
    prefs.split = prefs.split || {};
    prefs.split.on = on === undefined ? !paneOn() : !!on;
    if (!prefs.split.p) prefs.split.p = view === "files" ? cwd : ROOT;
    savePrefs();
    panePaint();
  }
  function paneSoon() {
    if (!paneOn()) return;
    clearTimeout(paneTimer);
    paneTimer = setTimeout(panePaint, 150);
  }
  function paneGo(p) {
    prefs.split.p = p;
    paneSel = {};
    savePrefs();
    panePaint();
  }
  // The order of this side (its own, else that of the main list).
  function paneHow() {
    var sp = (prefs && prefs.split) || {};
    var f = sp.f === "size" || sp.f === "date" || sp.f === "name" ? sp.f : (prefs.sortField || "name");
    return { f: f, a: typeof sp.a === "boolean" ? sp.a : prefs.sortAsc !== false };
  }
  // P14 F-C3: the two sides change places; each keeps its own view
  // (the main list its per-folder view, L8; this side its list/grid).
  function paneSwap() {
    if (view !== "files" || !paneOn()) return;
    var other = prefs.split.p || ROOT, here = cwd;
    if (other === here) return;
    prefs.split.p = here;
    paneSel = {};
    savePrefs();
    navigate(other);
  }
  function paneIcon(dir) {
    var NS = "http://www.w3.org/2000/svg", sv = document.createElementNS(NS, "svg");
    [["width", "15"], ["height", "15"], ["viewBox", "0 0 24 24"], ["fill", "none"], ["stroke", "currentColor"], ["stroke-width", "2"], ["stroke-linecap", "round"], ["stroke-linejoin", "round"], ["aria-hidden", "true"]].forEach(function (a) { sv.setAttribute(a[0], a[1]); });
    var pa = document.createElementNS(NS, "path");
    pa.setAttribute("d", dir ? "M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" : "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6");
    sv.appendChild(pa);
    var g = document.createElement("span");
    g.className = "glyph " + (dir ? "folder" : "file");
    g.appendChild(sv);
    return g;
  }
  function paneBtn(cls, text, title, fn) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = cls;
    b.textContent = text;
    if (title) { b.title = title; b.setAttribute("aria-label", title); }
    b.addEventListener("click", fn);
    return b;
  }
  function paneDropInto(paths, dst, ev) {
    if (!paths.length || !dst) return;
    needLocal(paths).then(function (ok) {
      if (!ok) return;
      if (ev && (ev.ctrlKey || ev.metaKey)) performCopy(paths, dst); else performMove(paths, dst);
    });
  }
  function paneActs() {
    var pane = $("pane2");
    if (!pane || pane.hidden) return;
    var canAct = view === "files" && selectionCount() > 0;
    pane.querySelector(".p2-copy").disabled = !canAct;
    pane.querySelector(".p2-move").disabled = !canAct;
  }
  function panePaint() {
    var btn = $("split-btn");
    var on = paneOn();
    if (btn) { btn.setAttribute("aria-pressed", on ? "true" : "false"); btn.classList.toggle("on", on); }
    var pane = $("pane2");
    if (!on) { if (pane) pane.hidden = true; document.body.classList.remove("pane2-on"); return; }
    if (!pane) {
      pane = document.createElement("section");
      pane.id = "pane2";
      pane.setAttribute("aria-label", t("pane.title"));
      var head = document.createElement("div");
      head.className = "p2-head";
      head.appendChild(paneBtn("tool p2-up", "↑", t("pane.up"), function () {
        var p = prefs.split.p;
        if (p && p !== ROOT) paneGo(parentOf(p) === "/" ? ROOT : parentOf(p));
      }));
      var nm = document.createElement("span");
      nm.className = "p2-path";
      head.appendChild(nm);
      // P14 F-C3: swap the sides, the same folder on both, and a view
      // (list or grid) and order of its own, kept with the side.
      head.appendChild(paneBtn("tool p2-swap", "\u21c4", t("side.swap"), paneSwap));
      head.appendChild(paneBtn("tool p2-same", "=", t("side.same"), function () { if (view === "files") paneGo(cwd); }));
      var lay = paneBtn("tool p2-lay", "", "", function () {
        prefs.split.l = prefs.split.l === "grid" ? "list" : "grid";
        savePrefs();
        panePaint();
      });
      head.appendChild(lay);
      var srt = document.createElement("select");
      srt.className = "p2-sort";
      srt.title = t("side.sort");
      srt.setAttribute("aria-label", t("side.sort"));
      [["name", true, "▲"], ["name", false, "▼"], ["size", false, "▼"], ["size", true, "▲"], ["date", false, "▼"], ["date", true, "▲"]].forEach(function (o) {
        var op = document.createElement("option");
        op.value = o[0] + ":" + (o[1] ? "a" : "d");
        op.textContent = t("col." + o[0]) + " " + o[2];
        srt.appendChild(op);
      });
      srt.addEventListener("change", function () {
        var v = srt.value.split(":");
        prefs.split.f = v[0];
        prefs.split.a = v[1] === "a";
        savePrefs();
        panePaint();
      });
      head.appendChild(srt);
      head.appendChild(paneBtn("tool p2-x", "×", t("pane.close"), function () { paneToggle(false); }));
      pane.appendChild(head);
      var acts = document.createElement("div");
      acts.className = "p2-acts";
      acts.appendChild(paneBtn("p2-copy", t("pane.copyHere"), "", function () { paneDropInto(selectionPaths(), prefs.split.p, { ctrlKey: true }); }));
      acts.appendChild(paneBtn("p2-move", t("pane.moveHere"), "", function () { paneDropInto(selectionPaths(), prefs.split.p, null); }));
      pane.appendChild(acts);
      var ul = document.createElement("ul");
      ul.className = "p2-list";
      pane.appendChild(ul);
      pane.addEventListener("dragover", function (ev) { ev.preventDefault(); pane.classList.add("drop-target"); });
      pane.addEventListener("dragleave", function (ev) { if (!pane.contains(ev.relatedTarget)) pane.classList.remove("drop-target"); });
      pane.addEventListener("drop", function (ev) {
        ev.preventDefault();
        pane.classList.remove("drop-target");
        if (paneDrag) { paneDrag = null; return; }              // dropped back on itself
        var target = ev.target.closest && ev.target.closest(".p2-row.dir");
        var dst = target ? target.dataset.path : prefs.split.p;
        if (draggingEntryPath) { draggingEntryPath = null; paneDropInto(selectionPaths(), dst, ev); return; }
        var files = ev.dataTransfer && ev.dataTransfer.files;
        if (files && files.length) importFilesList(files, dst);
      });
      var split = $("split");
      if (!split) return;
      split.insertBefore(pane, $("info-pane"));
    }
    pane.hidden = false;
    document.body.classList.add("pane2-on");
    var path = prefs.split.p || ROOT, tok = ++paneToken;
    pane.querySelector(".p2-path").textContent = folderLabel(path);
    pane.querySelector(".p2-path").title = shortenPath(path);
    pane.querySelector(".p2-up").disabled = path === ROOT;
    var pgrid = prefs.split.l === "grid", how = paneHow();
    var lb = pane.querySelector(".p2-lay");
    lb.textContent = pgrid ? "\u2630" : "\u25a6";
    lb.title = t(pgrid ? "view.list" : "view.grid");
    lb.setAttribute("aria-label", lb.title);
    pane.querySelector(".p2-sort").value = how.f + ":" + (how.a ? "a" : "d");
    pane.querySelector(".p2-same").disabled = view !== "files" || path === cwd;
    pane.querySelector(".p2-swap").disabled = view !== "files" || path === cwd;
    pane.querySelector(".p2-list").classList.toggle("grid", pgrid);
    paneActs();
    listView(path).then(function (list) {
      if (tok !== paneToken) return;
      var ul = pane.querySelector(".p2-list");
      ul.textContent = "";
      var rows = applySort(list.filter(function (e) { return !(path === ROOT && HIDDEN_ROOT.indexOf(e.name) !== -1) && (prefs.hidden || !CORE.isHiddenName(e.name)); }), paneHow());
      var thumbs = 0;
      if (!rows.length) {
        var em = document.createElement("li");
        em.className = "p2-empty";
        em.textContent = t("empty.title");
        ul.appendChild(em);
      }
      rows.forEach(function (e) {
        var p = join(path, e.name);
        var li = document.createElement("li");
        li.className = "p2-row" + (e.dir ? " dir" : "") + (e.cloud ? " cloud" : "") + (paneSel[p] ? " selected" : "");
        li.dataset.path = p;
        li.tabIndex = 0;
        li.draggable = !e.cloud;
        li.appendChild(paneIcon(e.dir));
        if (pgrid && !e.dir && !e.cloud && thumbs < 60 && CORE.thumbKind(e.name, null)) {
          thumbs++;
          makeThumb(p, e.name).then(function (url) {
            if (!url || tok !== paneToken || !li.isConnected) return;
            var im = document.createElement("img");
            im.alt = "";
            im.src = url;          // thumbCache owns it
            im.className = "p2-thumb";
            li.classList.add("has-thumb");
            li.insertBefore(im, li.firstChild);
          }, function () {});
        }
        var n = document.createElement("span");
        n.className = "p2-name";
        n.textContent = e.disp || e.name;
        li.title = e.name;
        li.appendChild(n);
        var sz = document.createElement("span");
        sz.className = "p2-size";
        sz.textContent = !e.dir && typeof e.size === "number" ? fmtKB(e.size) : "";
        li.appendChild(sz);
        li.addEventListener("click", function (ev) {
          if (!(ev.ctrlKey || ev.metaKey)) paneSel = {};
          paneSel[p] = !paneSel[p];
          var all = ul.querySelectorAll(".p2-row");
          for (var i = 0; i < all.length; i++) all[i].classList.toggle("selected", !!paneSel[all[i].dataset.path]);
        });
        var open = function () {
          if (e.dir) paneGo(p);
          else navigate(path);   // a file: show its folder in the main list
        };
        li.addEventListener("dblclick", open);
        li.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); ev.stopPropagation(); open(); } });
        li.addEventListener("dragstart", function (ev) {
          if (!paneSel[p]) { paneSel = {}; paneSel[p] = true; li.classList.add("selected"); }
          paneDrag = Object.keys(paneSel).filter(function (k) { return paneSel[k]; });
          try { ev.dataTransfer.setData("application/x-oros-pane", "1"); ev.dataTransfer.effectAllowed = "copyMove"; } catch (x) {}
        });
        li.addEventListener("dragend", function () { setTimeout(function () { paneDrag = null; }, 0); });
        ul.appendChild(li);
      });
    }, function () {
      if (tok !== paneToken) return;
      if (path !== ROOT) paneGo(ROOT);
    });
  }
  document.addEventListener("keydown", function (e) {
    if (!fk(e, "pane") || kbBusy(e)) return;
    if (!wideScreen(900)) return;
    e.preventDefault();
    paneToggle();
  });

  // ---------- L7 Filter and select by pattern ----------
  // A filter bar (funnel button, Ctrl+I, or Ctrl+S to select by
  // pattern) narrows the open folder to names like "*.jpg; IMG_*" and
  // to one kind; "Select shown" selects what is left, "Invert" flips
  // the selection. Only the open folder; a new folder starts unfiltered.
  var filt = { q: "", kind: "" }, filtTotal = 0, filtTimer = null;
  function filtActive() { return !!(filt.q || filt.kind) && view === "files" && searchQuery === null; }
  function filtReset() {
    filt = { q: "", kind: "" };
    var fb = $("filter-bar");
    if (fb) {
      fb.querySelector("input").value = "";
      fb.querySelector("select").value = "";
    }
    filtPaintBtn();
  }
  function filtPaintBtn() {
    var b = $("filter-btn"), fb = $("filter-bar");
    if (b) b.setAttribute("aria-pressed", (fb && !fb.hidden) || filt.q || filt.kind ? "true" : "false");
  }
  function filtCount() {
    var fb = $("filter-bar");
    if (!fb || fb.hidden) return;
    fb.querySelector(".fb-count").textContent = filtActive() ? tfmt("filter.count", { n: lastEntries.length, t: filtTotal }) : "";
  }
  function filtInvert() {
    var next = {};
    lastEntries.forEach(function (e) { var p = entryPath(e); if (!selectedPaths[p]) next[p] = true; });
    selectedPaths = next;
    paintSelection();
    updateActionButtons();
  }
  function filtSelectShown() {
    selectedPaths = {};
    lastEntries.forEach(function (e) { selectedPaths[entryPath(e)] = true; });
    paintSelection();
    updateActionButtons();
  }
  function filtOpen(focus) {
    var fb = $("filter-bar");
    if (!fb) {
      fb = document.createElement("div");
      fb.id = "filter-bar";
      var inp = document.createElement("input");
      inp.type = "text";
      inp.autocomplete = "off";
      inp.spellcheck = false;
      inp.placeholder = t("filter.placeholder");
      inp.setAttribute("aria-label", t("filter.title"));
      var kind = document.createElement("select");
      kind.setAttribute("aria-label", t("filter.kind"));
      [["", "filter.all"], ["folder", "filter.folder"], ["image", "filter.image"], ["audio", "filter.audio"], ["video", "filter.video"], ["doc", "filter.doc"], ["archive", "filter.archive"], ["other", "filter.other"]].forEach(function (k) {
        var o = document.createElement("option");
        o.value = k[0];
        o.textContent = t(k[1]);
        kind.appendChild(o);
      });
      var cnt = document.createElement("span");
      cnt.className = "fb-count";
      cnt.setAttribute("aria-live", "polite");
      var selB = document.createElement("button");
      selB.type = "button";
      selB.textContent = t("filter.selectShown");
      selB.addEventListener("click", filtSelectShown);
      var invB = document.createElement("button");
      invB.type = "button";
      invB.textContent = t("filter.invert");
      invB.addEventListener("click", filtInvert);
      var x = document.createElement("button");
      x.type = "button";
      x.className = "fb-x";
      x.textContent = "×";
      x.title = t("filter.close");
      x.setAttribute("aria-label", t("filter.close"));
      x.addEventListener("click", filtClose);
      var apply = function () {
        filt = { q: inp.value.trim(), kind: kind.value };
        filtPaintBtn();
        clearTimeout(filtTimer);
        filtTimer = setTimeout(refresh, 120);
      };
      inp.addEventListener("input", apply);
      kind.addEventListener("change", apply);
      inp.addEventListener("keydown", function (ev) {
        if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); filtClose(); }
        else if (ev.key === "Enter") { ev.preventDefault(); filtSelectShown(); }
      });
      [inp, kind, cnt, selB, invB, x].forEach(function (el) { fb.appendChild(el); });
      var sb = $("search-bar");
      if (sb && sb.parentNode) sb.parentNode.insertBefore(fb, sb.nextSibling);
      else if ($("split")) $("split").parentNode.insertBefore(fb, $("split"));
    }
    fb.hidden = false;
    filtPaintBtn();
    filtCount();
    if (focus !== false) { var i0 = fb.querySelector("input"); i0.focus(); try { i0.select(); } catch (e) {} }
  }
  function filtClose() {
    var fb = $("filter-bar");
    var was = filtActive();
    filtReset();
    if (fb) fb.hidden = true;
    filtPaintBtn();
    if (was) refresh();
    var r = $("entries") && $("entries").querySelector(".entry");
    if (r) r.focus();
  }
  document.addEventListener("keydown", function (e) {
    if (kbBusy(e)) return;
    if (fk(e, "filter")) {
      if (view !== "files") return;
      e.preventDefault();
      filtOpen();
      return;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    var k = (e.key || "").toLowerCase();
    if (!e.shiftKey && k === "s") {
      if (view !== "files") return;
      e.preventDefault();
      filtOpen();
    } else if (e.shiftKey && k === "i") {
      e.preventDefault();
      filtInvert();
    }
  });

  // ---------- L8 View per folder ----------
  // A change of list/grid or of the sort order is kept for the folder
  // (or place) where it was made, on this device; subfolders take it
  // too until they have their own. The status bar's «Own view» chip
  // offers «Use for all folders» and «Forget for this folder».
  var viewKeyApplied = null;
  function viewKey() { return view === "files" ? cwd : "@" + view; }
  function viewNow() { return { l: prefs.layout === "grid" || prefs.layout === "columns" ? prefs.layout : "list", f: prefs.sortField || "name", a: prefs.sortAsc !== false }; }
  function viewDef() {
    if (!prefs.viewDef) prefs.viewDef = viewNow();
    return prefs.viewDef;
  }
  function viewSync() {
    var k = viewKey();
    if (k === viewKeyApplied) return;
    var d = viewDef();
    viewKeyApplied = k;
    var v = CORE.viewFor(prefs.views, k, d).v || d;
    prefs.layout = v.l === "grid" || v.l === "columns" ? v.l : "list";
    prefs.sortField = v.f || "name";
    prefs.sortAsc = v.a !== false;
    try { paintToggles(); updateSortIndicators(); } catch (e) {}
    viewChip();
  }
  function viewKeep() {
    viewDef();
    prefs.views = CORE.viewSet(prefs.views, viewKey(), viewNow(), prefs.viewDef, Date.now());
    viewKeyApplied = viewKey();
    viewChip();
  }
  function viewCarry(from, to) {
    if (!prefs.views) return;
    prefs.views = CORE.viewMove(prefs.views, from, to);
    savePrefs();
  }
  function viewChip() {
    var host = $("status");
    if (!host) return;
    var own = !!(prefs.views && prefs.views[viewKey()]);
    var chip = $("st-view");
    document.body.classList.toggle("has-view-chip", own);
    if (!own) { if (chip) chip.hidden = true; return; }
    if (!chip) {
      chip = document.createElement("button");
      chip.type = "button";
      chip.id = "st-view";
      chip.className = "ops-chip view-chip";
      chip.addEventListener("click", viewDialog);
      host.insertBefore(chip, $("st-path"));
    }
    chip.hidden = false;
    chip.textContent = t("view.own");
    chip.title = viewHow(prefs.views[viewKey()]);
  }
  function viewHow(v) {
    return tfmt("view.how", { l: t(v.l === "grid" ? "view.grid" : v.l === "columns" ? "view.columns" : "view.list"), f: t("col." + (v.f || "name")), d: v.a !== false ? "▲" : "▼" });
  }
  function viewDialog() {
    var dlg = $("dlg-view");
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.id = "dlg-view";
      dlg.className = "f-dialog";
      var h = document.createElement("h3");
      h.textContent = t("view.own");
      var p = document.createElement("p");
      p.className = "view-body";
      var row = document.createElement("div");
      row.className = "dlg-row";
      var mk = function (key, fn, primary) {
        var b = document.createElement("button");
        b.type = "button";
        b.textContent = t(key);
        if (primary) b.className = "primary";
        b.addEventListener("click", function () { dlg.close(); if (fn) fn(); });
        row.appendChild(b);
      };
      mk("sync.close", null);
      mk("view.forget", function () {
        var out = {};
        Object.keys(prefs.views || {}).forEach(function (k) { if (k !== viewKey()) out[k] = prefs.views[k]; });
        prefs.views = out;
        viewKeyApplied = null;
        savePrefs();
        refresh();
      });
      mk("view.all", function () {
        prefs.viewDef = viewNow();
        prefs.views = {};
        viewKeyApplied = null;
        savePrefs();
        refresh();
      }, true);
      dlg.appendChild(h);
      dlg.appendChild(p);
      dlg.appendChild(row);
      document.body.appendChild(dlg);
    }
    var name = view === "files" ? folderLabel(cwd) : view === "tag" ? tagViewName() : view === "smart" ? smartViewName() : t("tree." + view);
    dlg.querySelector(".view-body").textContent = tfmt("view.body", { name: name, how: viewHow(viewNow()) });
    if (!dlg.open) { try { dlg.showModal(); } catch (e) { dlg.setAttribute("open", ""); } }
  }

  // ---------- L9 Hidden files ----------
  // Names with a leading dot or a trailing ~, and desktop.ini /
  // Thumbs.db, are hidden in the list, the tree and the second folder
  // (search still finds them). Ctrl+H or the status bar's «N hidden»
  // shows them, faded; the choice is kept on this device (prefs.hidden).
  var hiddenCount = 0;
  function hiddenToggle(on) {
    prefs.hidden = on === undefined ? !prefs.hidden : !!on;
    savePrefs();
    transientNote(t(prefs.hidden ? "hidden.shown" : "hidden.hiddenNow"));
    refresh();
    renderTree();
  }
  function hiddenChip() {
    var host = $("status");
    if (!host) return;
    var chip = $("st-hidden");
    var show = view === "files" && searchQuery === null && (hiddenCount > 0 || prefs.hidden);
    document.body.classList.toggle("has-hidden-chip", show);
    if (!show) { if (chip) chip.hidden = true; return; }
    if (!chip) {
      chip = document.createElement("button");
      chip.type = "button";
      chip.id = "st-hidden";
      chip.className = "ops-chip hidden-chip";
      chip.addEventListener("click", function () { hiddenToggle(); });
      host.insertBefore(chip, $("st-path"));
    }
    chip.hidden = false;
    chip.textContent = prefs.hidden ? t("hidden.on") : tfmt("hidden.n", { n: hiddenCount });
    chip.title = t(prefs.hidden ? "hidden.hide" : "hidden.show") + (fkShow("hidden") ? " (" + fkShow("hidden") + ")" : "");
  }
  document.addEventListener("keydown", function (e) {
    if (!fk(e, "hidden") || kbBusy(e)) return;
    e.preventDefault();
    hiddenToggle();
  });

  // ---------- L1 Undo / Redo ----------
  // Rename, move, copy, new folder and moving to the Trash can be undone
  // (Ctrl+Z, or Undo on the message) and done again (Ctrl+Y or
  // Ctrl+Shift+Z) for this session. Every step checks first that the
  // item is still where the action left it and that its old place is
  // free; nothing is ever overwritten. A copy is undone into the Trash.
  var undoSt = CORE.undoNew(), undoBusy = false;
  function undoNote(text, op) {
    CORE.undoPush(undoSt, op);
    undoToast(text, function () {
      // The message's Undo is for its own action only.
      if (undoSt.past[undoSt.past.length - 1] === op) doUndo(false);
      else transientNote(t("undo.none"));
    });
  }
  function there(p) { return FS().stat(p).then(function (st) { return st || true; }, function () { return null; }); }
  function parentReady(p) {
    var d = parentOf(p);
    return d === ROOT ? Promise.resolve() : there(d).then(function (st) { return st ? null : FS().mkdir(d); });
  }
  // Move from → to with everything Files keeps by path.
  function relocate(from, to, isDir) {
    return parentReady(to).then(function () { return FS().mv(from, to); }).then(function () {
      if (isDir) renameExpandedPrefix(from, to);
      recentsMove(from, to);
      favCarry(from, to);
    });
  }
  // Runs pairs [from, to]: each only when from is there and to is free.
  function runPairs(pairs, step) {
    var r = { done: 0, bad: null }, chain = Promise.resolve();
    pairs.forEach(function (pr) {
      chain = chain.then(function () {
        return Promise.all([there(pr[0]), there(pr[1])]).then(function (st) {
          if (!st[0] || st[1]) { r.bad = r.bad || baseName(pr[0]); return null; }
          return step(pr, st[0]).then(function () { r.done++; }, function () { r.bad = r.bad || baseName(pr[0]); });
        });
      });
    });
    return chain.then(function () { return r; });
  }
  function runUndo(op, redo) {
    if (op.k === "mv") {
      return runPairs(redo ? op.pairs : CORE.undoPairs(op.pairs), function (pr, st) { return relocate(pr[0], pr[1], !!st.dir); });
    }
    if (op.k === "trash") {
      if (redo) {
        var r = { done: 0, bad: null }, chain = Promise.resolve();
        op.items.forEach(function (it) {
          chain = chain.then(function () {
            return there(it.path).then(function (st) {
              if (!st) { r.bad = r.bad || baseName(it.path); return null; }
              return dropBoth(it.path, function (x) {
                return moveToTrash(x).then(function (id) { it.id = id; });
              }).then(function () { dropExpandedPrefix(it.path); favDropPath(it.path); r.done++; },
                      function () { r.bad = r.bad || baseName(it.path); });
            });
          });
        });
        return chain.then(function () { if (r.done && anyInDrive(op.items.map(function (it) { return it.path; }))) drv().syncSoon("drive-delete"); return r; });
      }
      var back = op.items.slice().reverse().map(function (it) { return [CORE.trashItemDir(it.id) + "/" + baseName(it.path), it.path, it.id]; });
      return runPairs(back, function (pr, st) {
        return relocate(pr[0], pr[1], !!st.dir).then(function () { return trashDiscard(pr[2]); });
      });
    }
    if (op.k === "copy") {
      if (redo) return runPairs(op.pairs, function (pr) { return copyEntry(pr[0], pr[1]); });
      var gone = op.pairs.slice().reverse().map(function (pr) { return [pr[1], null]; });
      var rc = { done: 0, bad: null }, chain2 = Promise.resolve();
      gone.forEach(function (g) {
        chain2 = chain2.then(function () {
          return there(g[0]).then(function (st) {
            if (!st) { rc.bad = rc.bad || baseName(g[0]); return null; }
            return moveToTrash(g[0]).then(function () { favDropPath(g[0]); rc.done++; }, function () { rc.bad = rc.bad || baseName(g[0]); });
          });
        });
      });
      return chain2.then(function () { return rc; });
    }
    if (op.k === "mkdir") {
      if (redo) return there(op.path).then(function (st) {
        if (st) return { done: 0, bad: baseName(op.path) };
        return FS().mkdir(op.path).then(function () { return { done: 1, bad: null }; });
      });
      return FS().ls(op.path).then(function (list) {
        if (list && list.length) return { done: 0, bad: baseName(op.path) };   // something went in since: it stays
        return FS().rm(op.path).then(function () { return { done: 1, bad: null }; });
      }, function () { return { done: 0, bad: baseName(op.path) }; });
    }
    return Promise.resolve({ done: 0, bad: "" });
  }
  function doUndo(redo) {
    if (undoBusy || view === "trash") return;
    var op = redo ? CORE.redoTake(undoSt) : CORE.undoTake(undoSt);
    if (!op) { transientNote(t(redo ? "redo.none" : "undo.none")); return; }
    undoBusy = true;
    runUndo(op, redo).then(function (r) {
      if (!r.done) {
        CORE.undoPutBack(undoSt, op, redo);
        transientNote(tfmt(redo ? "redo.blocked" : "undo.blocked", { name: r.bad || "" }));
      } else if (r.bad) {
        transientNote(tfmt("undo.partial", { name: r.bad }));
      } else {
        transientNote(t(redo ? "undo.redone" : "undo.done"));
      }
      if (r.done) { forceStorageRecalc(); markDirty(); }
    }, function () {
      transientNote(t("toast.opFail"));
    }).then(function () {
      undoBusy = false;
      clearSelection();
      refresh();
    });
  }
  function typingIn(el) {
    if (!el) return false;
    var tag = (el.tagName || "").toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select" || !!el.isContentEditable;
  }
  document.addEventListener("keydown", function (e) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    var k = (e.key || "").toLowerCase();
    if (k !== "z" && k !== "y") return;
    if (typingIn(e.target) || typingIn(document.activeElement) || pvOverlay || document.querySelector("dialog[open]")) return;
    e.preventDefault();
    doUndo(k === "y" || e.shiftKey);
  });

  // ---------- L2 Operations ----------
  // Copies, moves, moves to the Trash and Drive downloads report here:
  // a chip in the status bar while one runs longer than a moment, and a
  // list with progress, Pause/Resume and Cancel. Pause and Cancel take
  // effect between two files (a file being written is never cut).
  var ops = [], opSeq = 0, opsPaintTimer = null;
  var OPS_SHOW_MS = 700, OPS_KEEP_MS = 8000;
  function opStart(kind, total) {
    var op = { id: ++opSeq, kind: kind, total: total || 0, done: 0, files: 0, bytes: 0, name: "",
               state: "run", at: Date.now(), waiters: [], onCancel: null };
    ops.push(op);
    setTimeout(opsPaint, OPS_SHOW_MS + 10);
    return op;
  }
  // Before the next item: true = go on, false = cancelled; waits while paused.
  function opGate(op) {
    if (!op || op.state === "run") return Promise.resolve(true);
    if (op.state === "pause") return new Promise(function (res) { op.waiters.push(res); });
    return Promise.resolve(false);
  }
  function opStep(op) { if (op) { op.done++; opsPaintSoon(); } }
  function opSet(op, st) {
    if (!op || op.state === "done" || op.state === "cancelled") return;
    op.state = st;
    if (st !== "pause") {
      var w = op.waiters; op.waiters = [];
      w.forEach(function (f) { f(st === "run"); });
    }
    if (st === "cancel" && typeof op.onCancel === "function") { try { op.onCancel(); } catch (e) {} }
    opsPaint();
  }
  function opEnd(op) {
    if (!op) return;
    op.state = op.state === "cancel" ? "cancelled" : "done";
    op.endAt = Date.now();
    opsPaint();
    setTimeout(function () { ops = ops.filter(function (x) { return x !== op; }); opsPaint(); }, OPS_KEEP_MS);
  }
  function opsVisible() {
    var now = Date.now();
    return ops.filter(function (o) { return o.endAt ? o.endAt - o.at >= OPS_SHOW_MS : now - o.at >= OPS_SHOW_MS; });
  }
  function opsPaintSoon() {
    if (opsPaintTimer) return;
    opsPaintTimer = setTimeout(function () { opsPaintTimer = null; opsPaint(); }, 150);
  }
  function opLine(o) {
    var what = t("ops." + o.kind);
    if (o.state === "done") return tfmt("ops.doneLine", { what: what });
    if (o.state === "cancelled" || o.state === "cancel") return tfmt("ops.cancelledLine", { what: what });
    var line = o.total > 1 ? what + " \u00b7 " + tfmt("ops.of", { i: Math.min(o.done, o.total), n: o.total }) : what;
    if (o.state === "pause") line += " \u00b7 " + t("ops.paused");
    return line;
  }
  function opsPaint() {
    var host = document.getElementById("status");
    if (!host) return;
    var vis = opsVisible(), live = vis.filter(function (o) { return !o.endAt; });
    var chip = $("st-ops");
    if (!vis.length) { if (chip) chip.hidden = true; }
    else {
      if (!chip) {
        chip = document.createElement("button");
        chip.type = "button";
        chip.id = "st-ops";
        chip.className = "ops-chip";
        chip.addEventListener("click", openOpsList);
        var sp = host.querySelector(".spacer");
        host.insertBefore(chip, sp ? sp.nextSibling : null);
      }
      chip.hidden = false;
      chip.classList.toggle("busy", live.length > 0);
      chip.textContent = live.length === 1 ? opLine(live[0])
        : live.length > 1 ? tfmt("ops.running", { n: live.length })
        : opLine(vis[vis.length - 1]);
    }
    var dlg = $("dlg-ops");
    if (dlg && dlg.open) fillOpsList(dlg);
  }
  function fillOpsList(dlg) {
    var ul = dlg.querySelector(".ops-list");
    ul.textContent = "";
    var vis = opsVisible();
    if (!vis.length) {
      var none = document.createElement("li");
      none.className = "pend-sub";
      none.textContent = t("ops.none");
      ul.appendChild(none);
      return;
    }
    vis.forEach(function (o) {
      var li = document.createElement("li");
      li.className = "ops-item";
      var top = document.createElement("span");
      top.className = "pend-name";
      top.textContent = opLine(o);
      li.appendChild(top);
      if (!o.endAt) {
        var bar = document.createElement("progress");
        bar.className = "ops-bar";
        if (o.total) { bar.max = o.total; bar.value = o.done; }
        li.appendChild(bar);
      }
      var sub = document.createElement("span");
      sub.className = "pend-sub";
      var bits = [];
      if (o.name && !o.endAt) bits.push(o.name);
      if (o.files > 1) bits.push(tfmt("ops.files", { n: o.files }));
      sub.textContent = bits.join(" \u00b7 ");
      if (bits.length) li.appendChild(sub);
      if (!o.endAt) {
        var row = document.createElement("div");
        row.className = "dlg-row";
        if (o.kind !== "fetch") {
          var pz = document.createElement("button");
          pz.type = "button";
          pz.textContent = t(o.state === "pause" ? "ops.resume" : "ops.pause");
          pz.addEventListener("click", function () { opSet(o, o.state === "pause" ? "run" : "pause"); });
          row.appendChild(pz);
        }
        var cx = document.createElement("button");
        cx.type = "button";
        cx.textContent = t("ops.cancel");
        cx.disabled = o.state === "cancel";
        cx.addEventListener("click", function () { opSet(o, "cancel"); });
        row.appendChild(cx);
        li.appendChild(row);
      }
      ul.appendChild(li);
    });
  }
  function openOpsList() {
    var dlg = $("dlg-ops");
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.id = "dlg-ops";
      dlg.className = "f-dialog";
      var h = document.createElement("h3");
      h.textContent = t("ops.title");
      dlg.appendChild(h);
      var ul = document.createElement("ul");
      ul.className = "pend-list ops-list";
      dlg.appendChild(ul);
      var row = document.createElement("div");
      row.className = "dlg-row";
      var close = document.createElement("button");
      close.type = "button";
      close.textContent = t("sync.close");
      close.addEventListener("click", function () { dlg.close(); });
      row.appendChild(close);
      dlg.appendChild(row);
      document.body.appendChild(dlg);
    }
    fillOpsList(dlg);
    if (!dlg.open) { try { dlg.showModal(); } catch (e) { dlg.setAttribute("open", ""); } }
  }

  // A toast with one action (the shell's, or this page's own).
  function undoToast(text, fn) {
    var api = null;
    try { api = window.parent.orosNotifs; } catch (e) {}
    if (!api && window.orosNotifs) api = window.orosNotifs;
    if (api && typeof api.transient === "function" &&
        api.transient({ ns: "files", title: text, body: "", action: { label: t("gi.undo"), fn: fn } })) return;
    var el = $("toast");
    el.textContent = text + " ";
    var b = document.createElement("button");
    b.type = "button";
    b.className = "toast-btn";
    b.textContent = t("gi.undo");
    b.addEventListener("click", function () { el.classList.remove("show"); fn(); });
    el.appendChild(b);
    el.classList.remove("show");
    void el.offsetWidth;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 8000);
  }

  // ---------- 10. Download / Clipboard ----------

    // #9 FIX: binary-faithful downloads. Text files keep readText;
  // everything else streams the raw Blob with a reasonable MIME.
  // rd: read the bytes from elsewhere (the Preview's place, OPEN-ALL V4)
  function downloadEntry(primary, rd) {
    if (!primary || primary.dir) return;
    var path = primary.path;
    var name = primary.name;
    var doDownload = function (blob, mime) {
      var m = mime || "text/plain";
      var done = function () {
        if (!rd) recentsTouch(path);
        transientNote(t("toast.downloaded"));
      };
      var dlg = dialogHost();
      if (dlg && typeof dlg.saveFile === "function") {
        var opts = { blob: blob, filename: name, mime: m };
        var ext = extOf(name);
        if (ext && ext !== "file") {
          // ES5: dynamic key via bracket assignment, no computed literal.
          // Omitted entirely when the file has no real extension —
          // same optional-types convention as Bookmarks/Calendar.
          var accept = {};
          accept[m] = ["." + ext];
          opts.types = [{ description: ext.toUpperCase() + " file",
                          accept: accept }];
        }
        dlg.saveFile(opts).then(function (r) { if (r && r.ok) done(); });
        return;                     // cancel (ok=false) = silent exit
      }
      // Standalone fallback — classic download (no shell present).
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Late revoke (same reason as dialogs.js DLG-1): a download that
      // starts after a browser prompt must still find the URL.
      setTimeout(function () { URL.revokeObjectURL(url); }, 40000);
      done();
    };

    // FL-2: a download is the STORED BYTES, whatever the extension.
    // Text files used to go through readText() → a new UTF-8 Blob:
    // a file in any other encoding (a Windows-1253 Greek .txt, a
    // UTF-16 export) came back with every non-ASCII character
    // replaced, and a UTF-8 BOM was dropped.
    (rd ? rd(path) : FS().read(path)).then(function (blob) {
      blob = vwBlob(blob, name) || blob;
      doDownload(blob, isTextExt(name) ? "text/plain" : mimeForExt(extOf(name)));
    }).catch(function () {
      transientNote(t("toast.downloadFail"));
    });
  }

  function mimeForExt(ext) {
    var map = {
      png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
      gif: "image/gif", webp: "image/webp", bmp: "image/bmp",
      ico: "image/x-icon", avif: "image/avif", svg: "image/svg+xml",
      jfif: "image/jpeg", pjpeg: "image/jpeg", apng: "image/apng", cur: "image/x-icon",
      heic: "image/heic", heif: "image/heif", hif: "image/heif", tif: "image/tiff", tiff: "image/tiff",
      pdf: "application/pdf", zip: "application/zip"
    };
    return map[ext] || "application/octet-stream";
  }

  function copyToClipboard(entry, mode) {
    // mode: "name" | "path" | "content"
    if (!entry) return Promise.reject();
    if (mode === "content" && entry.dir) return Promise.reject();

    var text = "";
    if (mode === "name") text = entry.name;
    else if (mode === "path") text = entry.path;
    else {
      return FS().readText(entry.path).then(function (c) {
        return navigator.clipboard.writeText(c !== undefined ? c : "")
          .then(function () { transientNote(t("toast.copiedClip")); })
          .catch(function () { transientNote(t("toast.clipFail")); });
      }).catch(function () { transientNote(t("toast.clipFail")); });
    }
    return navigator.clipboard.writeText(text)
      .then(function () { transientNote(t("toast.copiedClip")); })
      .catch(function () { transientNote(t("toast.clipFail")); });
  }

  // ---------- 11. Search (recursive within folder + subfolders) ----------
  // Names everywhere under the open folder (accent- and case-blind),
  // and — with "Contents" on — inside text files and PDFs too, with a
  // snippet. No result cap: 100 are shown, "Show more" adds 100.

  // #23 FIX: 250ms debounce on input — no full-disk walk per
  // keystroke — and a token captured per query pass (renderToken),
  // checked at every step so a superseded query stops.
  var searchDebounce = null;
  var search = null;           // { token, q, fq, names[], content[], byPath{}, shown, phase, n, t, skipped }

  function runSearch(query) {
    if (!query.trim()) { clearSearch(); return; }
    searchQuery = query.trim();
    searchDir = cwd;
    if (selectMode) setSelectMode(false);
    clearSelection();   // FL-4: selection survives into search results invisibly
    // FD3: entering search mode — drop stale root views. Otherwise
    // the Recents section and/or #empty from the last plain
    // listing stay visible alongside the search results.
    hideRecents();
    var em = $("empty");
    if (em) em.hidden = true;
    setStatusLoading();

    if (searchDebounce) clearTimeout(searchDebounce);
    searchDebounce = setTimeout(function () {
      startSearch(searchQuery, searchDir);
    }, 250);
  }

  function startSearch(q, dir) {
    var token = ++renderToken;
    var st = search = { token: token, q: q, fq: CORE.fold(q), names: [], content: [], byPath: {},
                        shown: SEARCH_PAGE, phase: "walk", n: 0, t: 0, skipped: 0 };
    var files = [];
    lastEntries = [];  // no list
    paintSearchSoon(st);
    function live() { return search === st && token === renderToken; }

    // 1. Walk the folder and its subfolders (never the Trash).
    var stack = [dir];
    function step() {
      if (!live()) return Promise.resolve(false);
      if (!stack.length) return Promise.resolve(true);
      var d = stack.pop();
      // listView: a Drive folder lists its cloud-only rows too (F1) and
      // the shown names (F2), so "Μουσική" finds Music.
      return listView(d).then(function (entries) {
        entries.forEach(function (e) {
          var p = join(d, e.name);
          st.n++;
          if (CORE.fold(e.name).indexOf(st.fq) !== -1 || (e.disp && CORE.fold(e.disp).indexOf(st.fq) !== -1)) {
            addHit(st, { name: e.name, disp: e.disp, dir: !!e.dir, path: p, cloud: !!e.cloud });
          }
          if (e.dir) stack.push(p);
          else if (!e.cloud) files.push(p);           // contents: files on this device only
        });
      }, function () {}).then(function () {
        paintSearchSoon(st);
        return step();
      });
    }
    step().then(function (done) {
      if (!done || !live()) return;
      if (!prefs.contents) { st.phase = "done"; paintSearch(st); return; }
      // 2. Inside the files, one at a time.
      var todo = files.filter(function (p) { return CORE.contentKind(baseName(p), null); });
      st.phase = "content"; st.n = 0; st.t = todo.length;
      paintSearch(st);
      var chain = Promise.resolve();
      todo.forEach(function (p) {
        chain = chain.then(function () {
          if (!live()) return null;
          return searchInFile(p, st.fq).then(function (sn) {
            if (sn === false) st.skipped++;
            else if (sn) addHit(st, { name: baseName(p), dir: false, path: p, snippet: sn });
          }, function () { st.skipped++; }).then(function () {
            st.n++;
            paintSearchSoon(st);
          });
        });
      });
      return chain.then(function () {
        if (!live()) return;
        st.phase = "done";
        paintSearch(st);
      });
    });
  }

  function addHit(st, hit) {
    var old = st.byPath[hit.path];
    if (old) { if (hit.snippet && !old.snippet) old.snippet = hit.snippet; return; }
    st.byPath[hit.path] = hit;
    (hit.snippet ? st.content : st.names).push(hit);
  }

  // → snippet, null (no match) or false (skipped: too big / unreadable)
  function searchInFile(path, fq) {
    var name = baseName(path);
    return FS().stat(path).then(function (st) {
      var kind = CORE.contentKind(name, st && typeof st.size === "number" ? st.size : 0);
      if (!kind) return false;
      return FS().read(path).then(function (blob) {
        if (kind === "pdf") return pdfFind(blob, fq);
        return blob.arrayBuffer().then(function (buf) {
          var text = new TextDecoder("utf-8").decode(buf);
          if (CORE.looksBinary(text)) return null;
          return CORE.findSnippet(CORE.plainText(text, CORE.extOf(name)), fq);
        });
      });
    }).catch(function () { return false; });
  }

  // A PDF's text, page by page (PDF.js, no scripts, no XFA); stops at
  // the first page that matches.
  function pdfFind(blob, fq) {
    return blob.arrayBuffer().then(function (buf) {
      return pdfOpen(new Uint8Array(buf));
    }).then(function (pdf) {
      var n = Math.min(pdf.numPages, CORE.PDF_PAGES), k = 0;
      function page() {
        if (++k > n) return Promise.resolve(null);
        return pdf.getPage(k).then(function (pg) { return pg.getTextContent(); }).then(function (tc) {
          var text = (tc.items || []).map(function (it) { return it.str || ""; }).join(" ");
          var sn = CORE.findSnippet(text, fq);
          if (sn) { sn.page = k; return sn; }
          return page();
        });
      }
      return page().then(function (r) { try { pdf.destroy(); } catch (e) {} return r; },
        function () { try { pdf.destroy(); } catch (e) {} return false; });
    }, function () { return false; });
  }

  var paintTimer = null;
  function paintSearchSoon(st) {
    if (paintTimer) return;
    paintTimer = setTimeout(function () { paintTimer = null; if (search) paintSearch(search); }, 300);
  }

  function clearSearch() {
    if (searchDebounce) { clearTimeout(searchDebounce); searchDebounce = null; }
    var wasSearching = (searchQuery !== null);   // capture BEFORE nulling
    searchQuery = null;
    searchDir = null;
    search = null;
    // FA4 + FB2: runSearch() sets lastEntries=[] (no list), so
    // clearing must re-fetch the real listing. BUT only when a
    // search was actually ACTIVE: clearSearch() is called on EVERY
    // navigation and on every empty-keyup — an unconditional
    // refresh() meant double and triple fetches per navigation.
    // renderRecentsMaybe() is called inside refresh() already; the
    // explicit call here was a second, redundant prune walk.
    if (wasSearching) refresh();
  }

  function paintSearch(st) {
    if (search !== st || searchQuery === null) return;
    var host = $("entries");
    host.innerHTML = "";
    host.classList.remove("grid");
    var all = st.names.concat(st.content);
    if (st.phase !== "done") {
      var prog = document.createElement("li");
      prog.className = "search-progress";
      prog.textContent = st.phase === "walk" ? tfmt("search.walking", { n: st.n })
        : tfmt("search.scanning", { n: st.n, t: st.t });
      host.appendChild(prog);
    }
    if (st.phase === "done" && all.length === 0) {
      var empty = document.createElement("div");
      empty.className = "empty-msg";
      var sp = document.createElement("span");
      sp.textContent = t("search.none");
      empty.appendChild(sp);
      host.appendChild(empty);
    }
    all.slice(0, st.shown).forEach(function (m) { host.appendChild(searchRow(m)); });
    if (all.length > st.shown) {
      var more = document.createElement("li");
      more.className = "search-more";
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = tfmt("search.more", { n: all.length - st.shown });
      b.addEventListener("click", function (ev) {
        ev.stopPropagation();
        st.shown += SEARCH_PAGE;
        paintSearch(st);
      });
      more.appendChild(b);
      host.appendChild(more);
    }
    if (st.phase === "done" && st.skipped) {
      var sk = document.createElement("li");
      sk.className = "search-progress";
      sk.textContent = tfmt("search.skipped", { n: st.skipped });
      host.appendChild(sk);
    }
    // A finished search on the disk can be kept as a smart folder
    // (names only: smart folders do not look inside files).
    if (st.phase === "done" && searchDir && searchDir.indexOf(ROOT) === 0 && !CORE.isTrashPath(searchDir)) {
      var sv = document.createElement("li");
      sv.className = "search-more search-save";
      var sb = document.createElement("button");
      sb.type = "button";
      sb.textContent = t("search.saveSmart");
      var q0 = searchQuery, d0 = searchDir;
      sb.addEventListener("click", function (ev) {
        ev.stopPropagation();
        var q = { name: q0 };
        if (d0 !== ROOT) q.dir = d0;
        smartNew({ n: q0, q: q });
      });
      sv.appendChild(sb);
      host.appendChild(sv);
    }
    renderStatus(all.length);   // FB6: was hardcoded 0 — "0 items" over a full result list
  }

  function searchRow(m) {
    var li = document.createElement("li");
    li.className = "entry search-result" + (m.snippet ? " has-snippet" : "");
    li.dataset.path = m.path;
    li.tabIndex = 0;
    var glyph = document.createElement("span");
    glyph.className = "glyph " + (m.dir ? "folder" : "file");
    glyph.innerHTML = m.dir ? FOLDER_SVG : FILE_SVG;
    li.appendChild(glyph);
    var name = document.createElement("span");
    name.className = "ename";
    name.textContent = m.disp || m.name;
    if (m.cloud && drv()) name.appendChild(drv().badge());
    li.appendChild(name);
    var sub = document.createElement("span");
    sub.className = "subpath";
    sub.textContent = shortenPath(m.path);
    li.appendChild(sub);
    if (m.snippet) {
      var snip = document.createElement("span");
      snip.className = "snippet";
      snip.appendChild(document.createTextNode(m.snippet.before));
      var mark = document.createElement("mark");
      mark.textContent = m.snippet.match;
      snip.appendChild(mark);
      snip.appendChild(document.createTextNode(m.snippet.after));
      if (m.snippet.count > 1) {
        var c = document.createElement("span");
        c.className = "snip-count";
        c.textContent = " · " + tfmt("search.matchCount", { n: m.snippet.count });
        snip.appendChild(c);
      }
      li.appendChild(snip);
    }
    function open() {
      if (m.dir) { navigate(m.path); return; }
      if (m.cloud) {                        // F1: down first, then as usual
        needLocal([m.path]).then(function (ok) { if (ok) { m.cloud = false; openFileAt(m.path); } });
        return;
      }
      openFileAt(m.path);
    }
    li.addEventListener("click", open);
    li.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); open(); } });
    return li;
  }

  // Open a file's folder, select the file and preview it.
  function openFileAt(path) {
    var si = $("search-input");
    if (si) si.value = "";
    navigate(parentOf(path) === "/" ? ROOT : parentOf(path));
    selectedPaths[path] = true;
    recentsTouch(path);
    openPreview(path);
  }

  function shortenPath(p) {
    var rel = p.slice(ROOT.length);
    return rel.split("/").slice(0, 2).join(" / ") +
           (rel.split("/").length > 2 ? " …" : "");
  }

  // ---------- 12. Recents section (root only) ----------

  function renderRecentsMaybe() {
    if (cwd !== ROOT || searchQuery !== null) {
      hideRecents();
      return;
    }
    recentsPruneExisting().then(function () {
      var r = recentsRead();
      if (!r.length) {
        hideRecents();
        return;
      }
      showRecents(r);
    });
  }

  function showRecents(journal) {
    // #4 FIX: section guaranteed by ensureRecentsSection() before
    // any render touches it — but stay defensive anyway.
    var host = $("recents-section");
    if (!host) return;
    host.style.display = "";
    var title = host.querySelector(".sec-title");
    if (title) title.textContent = t("recents.title");
    var list = host.querySelector(".recents-list");
    if (!list) return;
    list.innerHTML = "";
    journal.slice(0, ROOT_RECENTS).forEach(function (e) {
      var li = document.createElement("li");
      li.dataset.path = e.p;
      var name = document.createElement("span");
      name.className = "rname";
      name.textContent = baseName(e.p);
      var meta = document.createElement("span");
      meta.className = "rmeta";
      meta.textContent = humanWhen(e.at);
      var path = document.createElement("span");
      path.className = "rpath";
      path.textContent = parentOf(e.p);
      li.appendChild(name);
      li.appendChild(meta);
      li.appendChild(path);
      li.addEventListener("click", function () {
        var pr = parentOf(e.p);
        navigate(pr);
        // Select the file after navigating
        setTimeout(function () {
          var rows = $("entries").querySelectorAll(".entry");
          for (var i = 0; i < rows.length; i++) {
            if (rows[i].dataset.path === e.p) {
              selectedPaths[e.p] = true;
              rows[i].classList.add("selected");
              break;
            }
          }
          updateActionButtons();
        }, 150);
      });
      list.appendChild(li);
    });
  }

  function hideRecents() {
    var sec = $("recents-section");
    if (sec) sec.style.display = "none";
  }

  // #29 FIX: localized relative times (was hardcoded "5m ago").
  function humanWhen(ts) {
    var d = Date.now() - ts;
    if (d < 60 * 1000) return t("status.justNow");
    if (d < 60 * 60 * 1000) return tfmt("ago.minutes", { n: Math.floor(d / 60000) });
    if (d < 24 * 60 * 60 * 1000) return tfmt("ago.hours", { n: Math.floor(d / 3600000) });
    return tfmt("ago.days", { n: Math.floor(d / 86400000) });
  }
  
    // ---------- 13. Context menu ----------

  var ctxMenu = null;

  // #10 FIX: max-height instead of fixed height — a 3-item menu
  // no longer occupies 300px. #20 FIX: the SVG icons (DL/MV/CP)
  // finally earn their keep in front of the labels.
  function openContextMenu(x, y) {
    if (ctxMenu) ctxMenu.remove();
    var p = selectionPrimary();
    if (!p) return;

    ctxMenu = document.createElement("div");
    ctxMenu.id = "context-menu";
    var many = selectionCount() > 1;

    function mkItem(svg, labelKey, action) {
      if (NEED_LOCAL[labelKey]) action = withLocal(action);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.innerHTML = svg + '<span class="cm-label"></span>';
      btn.querySelector(".cm-label").textContent = t(labelKey);
      btn.addEventListener("click", function () {
        it_remove();
        action();
      });
      return btn;
    }
    function it_remove() {
      if (ctxMenu) { ctxMenu.remove(); ctxMenu = null; }
      document.removeEventListener("click", onOutside);
    }

    if (view === "trash") {
      ctxMenu.appendChild(mkItem(RESTORE_SVG, "trash.restore", function () {
        trashRestore(selectionPaths());
      }));
      ctxMenu.appendChild(mkItem(X_SVG, "trash.deleteForever", function () {
        openDeleteDialog("forever");
      }));
      placeMenu();
      return;
    }

    // ASK-AI: "Ask the AI to…" about the picked files, first (quickmenu.js)
    var A = window.orosAskAI;
    if (A && A.on()) {
      var ab = document.createElement("button");
      ab.type = "button";
      ab.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg><span class="cm-label"></span>';
      ab.querySelector(".cm-label").textContent = A.label();
      ab.addEventListener("click", function () {
        var paths = selectionPaths();
        it_remove();
        A.open({ kind: many ? "" : (p.dir ? "folder" : "file"), label: many ? paths.slice(0, 6).join(", ") : String(p.path) }, { clientX: x, clientY: y });
      });
      ctxMenu.appendChild(ab);
    }
    if (p.dir) {
      ctxMenu.appendChild(mkItem(FOLDER_SVG, "menu.open", function () {
        clearSelection();
        navigate(p.path);
      }));
    } else {
      ctxMenu.appendChild(mkItem(FILE_SVG, "pv.title", function () {
        recentsTouch(p.path);
        openPreview(p.path);
      }));
      if (!many && appsForFile(p.name).length) {
        ctxMenu.appendChild(mkItem(APP_SVG, "menu.openWith", function () { openInApp(p.path, true); }));
      }
    }
    if (p.dir && !many && view !== "trash" && !CORE.isTrashPath(p.path) && p.path.indexOf(ROOT + "/") === 0) {
      ctxMenu.appendChild(mkItem(DUPES_SVG, "menu.dupes", function () { openDupes(p.path); }));
      ctxMenu.appendChild(mkItem(SPACE_SVG, "menu.space", function () { openSpace(p.path); }));
    }
    if (!many) {
      var faved = CORE.favIs(favs, p.path);
      ctxMenu.appendChild(mkItem(STAR_SVG, faved ? "fav.remove" : "fav.add", function () {
        favToggle(p.path, p.dir);
      }));
    }
    ctxMenu.appendChild(hr());
    if (!p.dir && !many) {
      ctxMenu.appendChild(mkItem(DL_SVG, "menu.download", function () {
        downloadEntry(p);
      }));
    }
    ctxMenu.appendChild(mkItem(MV_SVG, "menu.moveTo", function () {
      openPickerDialog("move");
    }));
    ctxMenu.appendChild(mkItem(CP_SVG, "menu.copyTo", function () {
      openPickerDialog("copy");
    }));
    if (!p.dir && sendApi()) {
      ctxMenu.appendChild(mkItem(APP_SVG, "menu.sendApp", sendSelection));
    }
    if (view !== "trash" && shareApi() && (p.dir || isImageExt(p.name) ||
        selectionPaths().some(function (x) { return isImageExt(baseName(x)); }))) {
      ctxMenu.appendChild(mkItem(APP_SVG, "menu.sendAlbum", sendAlbum));
    }
    if (!p.dir) {
      ctxMenu.appendChild(mkItem(DOCS_SVG, "menu.toDocs", addToDocs));
    }
    if (!CORE.isTrashPath(p.path)) {
      ctxMenu.appendChild(mkItem(TAG_SVG, "menu.tags", tagSelection));
    }
    if (dbx() && dbx().exportFrom) {
      ctxMenu.appendChild(mkItem(dbx().icon || "", "menu.toDropbox", function () {
        sendToDropbox();
      }));
    }
    if (view !== "trash" && cmp() && cmp().isAvailable()) {
      ctxMenu.appendChild(mkItem(cmp().icon || "", "menu.toComputer", sendToComputer));
    }
    ctxMenu.appendChild(mkItem(ZIP_SVG, "menu.zip", function () {
      zipCreate(selectionPaths());
    }));
    if (!p.dir && !many && ARC_EXT.test(p.name)) {
      ctxMenu.appendChild(mkItem(UNZIP_SVG, "menu.extract", function () {
        zipExtract(p.path);
      }));
    }
    // AI-DATA: an AI service's export (Claude, ChatGPT, Gemini) as text files
    if (view !== "trash" && !p.dir && !many && AIA_RX.test(p.name)) {
      ctxMenu.appendChild(mkItem(DOCS_SVG, "menu.aiArchive", function () { aiArchive(p.path); }));
    }
    if (convertiblePaths().length) {
      ctxMenu.appendChild(mkItem(CONVERT_SVG, "menu.convert", convertSelection));
    }
    if (anyConvertPaths().length) {
      ctxMenu.appendChild(mkItem(CONVERT_SVG, "menu.convertAny", convertAnySelection));
    }
    if (pdfToolPaths().length) {
      ctxMenu.appendChild(mkItem(PDFTOOLS_SVG, "menu.pdfTools", openPdfTools));
    }
    if (view !== "trash" && pdfqPaths().length) {
      ctxMenu.appendChild(mkItem(PDFTOOLS_SVG, "menu.pdfCheck", pdfCheck));
      ctxMenu.appendChild(mkItem(PDFTOOLS_SVG, "menu.pdfSmall", pdfSmallDialog));
    }
    if (view !== "trash" && localToolsHere() && localToolPaths().length) {
      ctxMenu.appendChild(mkItem(APP_SVG, "menu.localTools", localTools));
    }
    if (view !== "trash" && transferPaths().length) {
      ctxMenu.appendChild(mkItem(TRANSFER_SVG, "menu.transfer", sendWithTransfer));
    }
    if (view !== "trash" && !p.dir && cmp() && typeof cmp().canPhone === "function" && cmp().canPhone() && !CORE.isTrashPath(p.path)) {
      ctxMenu.appendChild(mkItem(BT_SVG, "menu.phone", sendToPhone));
    }
    if (view !== "trash" && cleanPaths().length) {
      ctxMenu.appendChild(mkItem(CLEAN_SVG, "menu.clean", cleanSelection));
    }
    if (view !== "trash" && shrinkPaths().length) {
      ctxMenu.appendChild(mkItem("", "menu.shrink", shrinkDialog));
    }
    // SUMS-1: check the files a SHA256SUMS lists / make one for a folder.
    if (view !== "trash" && !many && !CORE.isTrashPath(p.path) && !p.dir && /^(sha256sums?|checksums?)(\.txt)?$|\.sha256(sum)?$/i.test(p.name)) {
      ctxMenu.appendChild(mkItem("", "menu.sumsCheck", function () { sumsCheck(p.path); }));
    }
    if (view !== "trash" && !many && !CORE.isTrashPath(p.path) && p.dir) {
      ctxMenu.appendChild(mkItem("", "menu.sumsMake", function () { sumsMake(p.path); }));
    }
    if (view !== "trash" && metaPaths().length) {
      ctxMenu.appendChild(mkItem("", "menu.meta", metaDialog));
    }
    if (view !== "trash" && !many && !p.dir && !CORE.isTrashPath(p.path)) {
      ctxMenu.appendChild(mkItem(CLOCK_SVG, "exp.menu", function () { expDialog(p); }));
    }
    // F4: Keep on this device / Leave only in the cloud (Drive rows).
    var dvm = !many && drv() && typeof drv().menuItems === "function" ? drv().menuItems(p.path) : [];
    dvm.forEach(function (it) {
      var b = document.createElement("button");
      b.type = "button";
      var l = document.createElement("span");
      l.className = "cm-label";
      l.textContent = it.label;
      b.appendChild(l);
      b.addEventListener("click", function () {
        it_remove();
        it.run().then(function () { forceStorageRecalc(); refresh(); }, function () { transientNote(t("toast.opFail")); });
      });
      ctxMenu.appendChild(b);
    });
    if (!many && p.dir && view !== "trash" && wideScreen(720)) {
      ctxMenu.appendChild(mkItem("", "tabs.openNew", function () { tabOpen(p.path); }));
    }
    if (!many && p.dir && view !== "trash" && wideScreen(900)) {
      ctxMenu.appendChild(mkItem("", "pane.openHere", function () { prefs.split = prefs.split || {}; prefs.split.p = p.path; paneToggle(true); }));
    }
    ctxMenu.appendChild(hr());
    ctxMenu.appendChild(mkItem(INFO_SVG, "act.info", function () { infoToggle(true); }));
    if (!many && !p.dir && view !== "trash") {
      ctxMenu.appendChild(mkItem("", "menu.checksum", function () {
        hashAuto = p.path;
        if (infoOn()) infoPaint(); else infoToggle(true);
      }));
    }
    ctxMenu.appendChild(mkItem("", "menu.copyName", function () {
      copyToClipboard(p, "name");
    }));
    ctxMenu.appendChild(mkItem("", "menu.copyPath", function () {
      copyToClipboard(p, "path");
    }));
    if (!p.dir && isTextExt(p.name)) {
      ctxMenu.appendChild(mkItem("", "menu.copyContent", function () {
        copyToClipboard(p, "content");
      }));
    }
    ctxMenu.appendChild(hr());
    ctxMenu.appendChild(mkItem(EDIT_SVG, many ? "batch.menu" : "menu.rename", function () {
      if (many) batchOpen(); else openNameDialog("rename");
    }));
    ctxMenu.appendChild(mkItem(X_SVG, "menu.delete", function () {
      openDeleteDialog("trash");
    }));
    placeMenu();

    function hr() {
      var h = document.createElement("hr");
      return h;
    }

    function placeMenu() {
      document.body.appendChild(ctxMenu);
      // Position within viewport — measure REAL size after append
      ctxMenu.style.visibility = "hidden";
      ctxMenu.style.left = "0px";
      ctxMenu.style.top = "0px";
      var mw = ctxMenu.offsetWidth || 200;
      var mh = ctxMenu.offsetHeight || 100;
      ctxMenu.style.visibility = "";
      ctxMenu.style.left = Math.max(8, Math.min(x, window.innerWidth - mw - 8)) + "px";
      ctxMenu.style.top = Math.max(8, Math.min(y, window.innerHeight - mh - 8)) + "px";
      setTimeout(function () {
        document.addEventListener("click", onOutside);
      }, 0);
    }

    // Click outside closes
    function onOutside(e) {
      if (ctxMenu && !ctxMenu.contains(e.target)) it_remove();
    }
  }

  // ---------- 14. Mobile tree drawer ----------

  var drawerBackdrop = null;

  function ensureTreeToggle() {
    if ($("tree-toggle")) return;
    var bar = $("bar");
    var tog = document.createElement("button");
    tog.type = "button";
    tog.id = "tree-toggle";
    tog.setAttribute("aria-label", t("tree.toggle"));
    tog.title = t("tree.toggle");
    tog.innerHTML = MENU_SVG;
    tog.addEventListener("click", function (e) {
      e.stopPropagation();
      toggleTreeDrawer();
    });
    bar.insertBefore(tog, bar.firstChild);
  }

  function toggleTreeDrawer() {
    var wrap = $("tree-wrap");
    var open = !wrap.classList.contains("open");
    wrap.classList.toggle("open", open);
    $("tree-toggle").classList.toggle("open", open);
    if (open && !drawerBackdrop) {
      drawerBackdrop = document.createElement("div");
      drawerBackdrop.id = "tree-backdrop";
      drawerBackdrop.addEventListener("click", closeTreeDrawer);
      $("split").appendChild(drawerBackdrop);
    } else if (!open) {
      closeTreeDrawer();
    }
  }

  function closeTreeDrawer() {
    var wrap = $("tree-wrap");
    if (!wrap.classList.contains("open")) return;
    wrap.classList.remove("open");
    var tog = $("tree-toggle");
    if (tog) tog.classList.remove("open");
    if (drawerBackdrop && drawerBackdrop.parentNode) {
      drawerBackdrop.parentNode.removeChild(drawerBackdrop);
    }
    drawerBackdrop = null;
  }

  // ---------- 15. Toast ----------

  var toastTimer = null;

  function showToast(text) {
    var el = $("toast");
    el.textContent = text;
    el.classList.remove("show");
    void el.offsetWidth;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 4000);
  }

  // orosDialog lives in the parent shell (same-origin iframe).
  // Standalone PWA mode -> null -> caller uses local fallback.
  function dialogHost() {
    try {
      return window.orosDialog || window.parent.orosDialog || null;
    } catch (e) { return null; }
  }

  // Unified notifications (orOS compliance): informational toasts
  // route through the shell's orosNotifs.transient() — click
  // feedback, no inbox, no toggle needed. Falls back to the local
  // toast when the app runs standalone (no shell present).
  // Files has NO undo-bearing toasts — everything is routable.
  function transientNote(text) {
    var api = null;
    try { api = window.parent.orosNotifs; } catch (e) {}
    if (!api && window.orosNotifs) api = window.orosNotifs;
    if (api && typeof api.transient === "function") {
      api.transient({ ns: "files", title: text, body: "" });
    } else {
      showToast(text);
    }
  }

  // ---------- 15b. Disk sync — Vault Drive (FILES-V) ----------
  // The disk syncs PER FILE through the shell's Vault Drive. This app
  // reports nothing: fs.js tells the vault about every write, delete
  // and move, whoever makes them. What lives here is the view of it:
  // the status pill, and a refresh when the vault changed the disk
  // under an open app (a file arrived, was removed, or a conflict
  // copy was written).
  // (Before FILES-V the whole disk travelled as ONE snapshot in the
  // sync blob, bridged through window.orosFilesDisk — gone.)

  function vaultApi() {
    try {
      var v = window.parent && window.parent.orosVault;
      return (v && typeof v.status === "function") ? v : null;
    } catch (e) { return null; }
  }

  // Kept as the single "the disk changed here" call of this file.
  function markDirty() { renderSyncPill(); }

  // Sync pill (status bar, JS-built) — visibility of state only.
  function ensureSyncPill() {
    var st = $("st-sync");
    if (st) return st;
    var host = document.getElementById("status");
    if (!host) return null;
    var pill = document.createElement("span");
    pill.id = "st-sync";
    pill.className = "sync-pill";
    host.appendChild(pill);
    return pill;
  }

  function renderSyncPill() {
    var pill = ensureSyncPill();
    if (!pill) return;
    var v = vaultApi();
    var s = null;
    try { s = v ? v.status() : null; } catch (e) { s = null; }
    var state = (!s || !s.usable) ? "off"
              : (s.queued > 0 || s.busy) ? "pending" : "synced";
    // F4: numbers instead of "Changes pending sync", and the time of the
    // last sync; a tap lists what waits.
    var text = state === "pending" && s.queued > 0
      ? (s.queued === 1 ? t("sync.waitingOne") : tfmt("sync.waiting", { n: s.queued }))
      : t("sync.state." + state);
    if (state !== "off" && s.lastOkAt) {
      try { text += " \u00b7 " + tfmt("sync.last", { time: new Date(s.lastOkAt).toLocaleTimeString(LOC, { hour: "2-digit", minute: "2-digit" }) }); } catch (e) {}
    }
    if (pill.dataset.state === state && pill.dataset.text === text) return;
    pill.dataset.state = state;
    pill.dataset.text = text;
    pill.title = t("sync.state." + state);
    pill.textContent = "";
    var dot = document.createElement("span");
    dot.className = "sync-dot";
    pill.appendChild(dot);
    pill.appendChild(document.createTextNode(text));
    if (state === "off") { pill.removeAttribute("role"); pill.removeAttribute("tabindex"); }
    else { pill.setAttribute("role", "button"); pill.tabIndex = 0; }
    if (!pill.dataset.wired) {
      pill.dataset.wired = "1";
      pill.addEventListener("click", function () { if (pill.dataset.state !== "off") openPendingList(); });
      pill.addEventListener("keydown", function (e) {
        if ((e.key === "Enter" || e.key === " ") && pill.dataset.state !== "off") { e.preventDefault(); openPendingList(); }
      });
    }
  }

  // F4: what waits to go up, by name (vault.pending), with Sync now.
  function openPendingList() {
    var v = vaultApi();
    if (!v) return;
    var list = [];
    try { list = typeof v.pending === "function" ? v.pending() : []; } catch (e) { list = []; }
    list.sort(function (a, b) { return a.path < b.path ? -1 : 1; });
    var old = $("dlg-pending");
    if (old) old.remove();
    var dlg = document.createElement("dialog");
    dlg.id = "dlg-pending";
    dlg.className = "f-dialog";
    var h = document.createElement("h3");
    h.textContent = t("sync.listTitle");
    dlg.appendChild(h);
    if (!list.length) {
      var none = document.createElement("p");
      none.textContent = t("sync.listNone");
      dlg.appendChild(none);
    } else {
      var ul = document.createElement("ul");
      ul.className = "pend-list";
      list.slice(0, 200).forEach(function (it) {
        var li = document.createElement("li");
        var nm = document.createElement("span");
        nm.className = "pend-name";
        nm.textContent = baseName(it.path);
        var sub = document.createElement("span");
        sub.className = "pend-sub";
        sub.textContent = shortenPath(CORE.parentOf(it.path)) + (it.held ? " \u00b7 " + t("sync.listHeld") : "");
        li.appendChild(nm);
        li.appendChild(sub);
        ul.appendChild(li);
      });
      if (list.length > 200) {
        var more = document.createElement("li");
        more.className = "pend-sub";
        more.textContent = tfmt("sync.listMore", { n: list.length - 200 });
        ul.appendChild(more);
      }
      dlg.appendChild(ul);
    }
    var row = document.createElement("div");
    row.className = "dlg-row";
    if (list.length && typeof v.sync === "function") {
      var now = document.createElement("button");
      now.type = "button";
      now.textContent = t("sync.now");
      now.addEventListener("click", function () { v.sync("manual").catch(function () {}); dlg.close(); });
      row.appendChild(now);
    }
    var close = document.createElement("button");
    close.type = "button";
    close.textContent = t("sync.close");
    close.addEventListener("click", function () { dlg.close(); });
    row.appendChild(close);
    dlg.appendChild(row);
    dlg.addEventListener("close", function () { dlg.remove(); });
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  // F4: the marks of the rows shown follow the queue without a new
  // listing (a save, an upload finishing).
  var marksTimer = null;
  function repaintMarksSoon() {
    if (marksTimer) return;
    marksTimer = setTimeout(function () {
      marksTimer = null;
      var d = drv(), ul = $("entries");
      if (!d || !ul || view === "trash" || searchQuery !== null || typeof d.marks !== "function") return;
      var sm = d.marks(lastEntries, entryPath);
      var rows = ul.querySelectorAll(".entry");
      for (var i = 0; i < rows.length; i++) {
        var li = rows[i];
        if (li.classList.contains("cloud")) continue;
        var old = li.querySelector(".sync-mark"), st = sm[li.dataset.path] || "";
        if (old && old.classList.contains("sm-" + st)) continue;
        if (old) old.remove();
        var mk = st ? d.mark(st) : null;
        var nm = li.querySelector(".ename .en") || li.querySelector(".ename");
        if (mk && nm) nm.appendChild(mk);
      }
    }, 600);
  }

  var vaultUnsub = null;
  function watchVault() {
    var v = vaultApi();
    if (!v || typeof v.onStatus !== "function") return;
    vaultUnsub = v.onStatus(function (kind, detail) {
      renderSyncPill();
      repaintMarksSoon();
      if (kind !== "stats" || !detail) return;
      if (detail.conflicts > 0) transientNote(t("sync.conflictKept"));
      if (detail.downloaded > 0 || detail.deleted > 0 || detail.conflicts > 0) {
        forceStorageRecalc();
        // Never repaint the list under an open editor.
        if (!pvDirty) refresh();
      }
    });
    // The listener lives in the SHELL: take it back when this frame goes.
    window.addEventListener("pagehide", function () {
      if (typeof vaultUnsub === "function") { vaultUnsub(); vaultUnsub = null; }
    });
  }

  // ---------- 16. Palette + shell shortcut forwarding ----------

  var PAL_VARS = ["--bg", "--bg-desktop", "--bar-bg", "--text", "--text-dim",
                  "--accent", "--accent-hover", "--accent-soft", "--accent-ink",
                  "--panel-bg", "--border", "--shadow"];

  function inheritPalette() {
    try {
      var pRoot = window.parent.document.documentElement;
      document.documentElement.setAttribute("data-theme",
        pRoot.getAttribute("data-theme") || "dark");
      var cs = window.parent.getComputedStyle(pRoot);
      PAL_VARS.forEach(function (v) {
        document.documentElement.style.setProperty(v, cs.getPropertyValue(v).trim());
      });
    } catch (e) { /* standalone (direct) open */ }
  }

  function watchPalette() {
    try {
      new MutationObserver(inheritPalette).observe(
        window.parent.document.documentElement,
        { attributes: true, attributeFilter: ["data-skin", "data-theme"] }
      );
    } catch (e) { /* standalone */ }
  }

  document.addEventListener("keydown", function (e) {
    if (!(e.ctrlKey || e.metaKey) || !e.altKey || !e.shiftKey) return;
    var p = window.parent;
    if (!(p && p.orosShortcuts && typeof p.orosShortcuts.handle === "function")) return;
    if (p.orosShortcuts.handle(e)) e.stopPropagation();
  }, true);

  // ---------- 16b. Preview overlay + Quick Edit (Wave 3) ----------

  var pvOverlay = null;

  // OPEN-ALL V4: where the Preview reads from. null = the orOS disk;
  // else a place that hands its own stat / read / ls (This computer, a
  // file inside an archive). Disk-only buttons (Open in, Edit, the
  // playable copy) stay away from other places; src.buttons adds theirs.
  var pvSrc = null;
  var DISK_PV = {
    stat: function (p) { return FS().stat(p); },
    read: function (p) { return FS().read(p); },
    ls: function (p) { return FS().ls(p); }
  };
  function PV() { return pvSrc || DISK_PV; }
  function pvDisk() { return !pvSrc; }

  // FG5: registry of live preview object URLs — revoked on EVERY
  // close path (Esc / X button / overlay click / new preview),
  // replacing the old closePreview-reassignment hack that only
  // intercepted Esc. Closing always removes the overlay, so no
  // <img> can outlive its URL.
  var pvActiveUrls = [];

  function pvRevokeAll() {
    for (var i = 0; i < pvActiveUrls.length; i++) {
      try { URL.revokeObjectURL(pvActiveUrls[i]); } catch (e) {}
    }
    pvActiveUrls = [];
  }

  var pvDirty = false;          // Quick Edit holds unsaved text
  var pvDiscardUntil = 0;       // second close within this window discards
  function closePreview(force) {
    if (!pvOverlay) return;
    // FL-3: Esc, the X and a click on the backdrop all landed here and
    // threw the typed text away without a word.
    if (pvDirty && force !== true && Date.now() > pvDiscardUntil) {
      pvDiscardUntil = Date.now() + 4000;
      transientNote(t("pv.unsaved"));
      return;
    }
    pvDirty = false;
    pvDiscardUntil = 0;
    pvTextOff();
    vwClose(force === true);
    picStop();
    fontStop();
    modelStop();
    if (!arcKeep) arcDrop();
    arcKeep = false;
    pvRevokeAll();
    pvOverlay.remove();
    pvOverlay = null;
    document.removeEventListener("keydown", pvOnKey);
  }

  function pvOnKey(e) {
    if (e.key === "Escape") { e.preventDefault(); closePreview(); return; }
    if (vw.player && vw.inOverlay && vw.player.key(e)) e.preventDefault();
    else if (pic.view && pic.view.key(e)) e.preventDefault();
  }

  // ---------- OPEN-ALL V1: the video and sound player ----------
  // files/viewer.js builds the player; this part finds the file, its
  // subtitles and its folder's songs, and keeps a song playing in a
  // small bar at the bottom when the Preview closes (the dock).
  // Speed, shuffle and repeat stay on this device (oros-files-player).
  var VW_PREFS = "oros-files-player";
  var vw = { player: null, url: "", inOverlay: false, path: "", dock: null, auto: false, at: 0, pics: [] };
  function vwPrefs() {
    try {
      var p = JSON.parse(localStorage.getItem(VW_PREFS) || "null") || {};
      return { rate: +p.rate || 1, shuffle: p.shuffle === true, repeat: p.repeat === "all" || p.repeat === "one" ? p.repeat : "off" };
    } catch (e) { return { rate: 1, shuffle: false, repeat: "off" }; }
  }
  function vwSavePrefs(p) {
    try { localStorage.setItem(VW_PREFS, JSON.stringify({ rate: p.rate, shuffle: p.shuffle, repeat: p.repeat })); } catch (e) {}
  }
  function vwStop() {
    if (vw.player) vw.player.destroy();
    if (vw.url && vw.url.indexOf("blob:") === 0) { try { URL.revokeObjectURL(vw.url); } catch (e) {} }
    vw.pics.splice(0).forEach(function (u) { try { URL.revokeObjectURL(u); } catch (e) {} });
    vw.player = null; vw.url = ""; vw.path = ""; vw.inOverlay = false;
    if (vw.dock) { vw.dock.remove(); vw.dock = null; }
  }
  // The Preview closes: a song that plays moves to the dock (unless the
  // close was forced, as when another file opens); anything else stops.
  function vwClose(forced) {
    if (!vw.player || !vw.inOverlay) return;
    var m = vw.player.media;
    if (!forced && m && m.tagName === "AUDIO" && !m.paused && !m.ended) {
      vwDock();
      return;
    }
    vwStop();
  }
  function vwDockShell(path) {
    if (vw.dock) vw.dock.remove();
    var d = document.createElement("div");
    d.id = "vw-dock";
    d.setAttribute("role", "region");
    d.setAttribute("aria-label", t("vw.dock"));
    var slot = document.createElement("div");
    slot.className = "vw-slot";
    var open = document.createElement("button");
    open.type = "button";
    open.className = "pv-btn vw-dock-open";
    open.textContent = t("vw.dockOpen");
    open.addEventListener("click", function () {
      var at = vw.path || path;
      var tm = vw.player ? vw.player.media.currentTime : 0, playing = vw.player && !vw.player.media.paused;
      vwStop();
      vw.auto = playing; vw.at = tm;
      openPreview(at);
    });
    var x = document.createElement("button");
    x.type = "button";
    x.className = "pv-x";
    x.title = t("vw.stop");
    x.setAttribute("aria-label", t("vw.stop"));
    x.innerHTML = X_SVG;
    x.addEventListener("click", vwStop);
    d.appendChild(slot);
    d.appendChild(open);
    d.appendChild(x);
    document.body.appendChild(d);
    vw.dock = d;
    return slot;
  }
  function vwDock() {
    var slot = vwDockShell(vw.path);
    slot.appendChild(vw.player.el);
    vw.inOverlay = false;
  }
  // "el" → "Ελληνικά" (in the page's language), else the tag as written.
  function vwLangName(tag) {
    if (!tag) return "";
    try {
      if (/^[a-z]{2,3}(-[A-Za-z]{2})?$/i.test(tag) && typeof Intl.DisplayNames === "function") {
        var n = new Intl.DisplayNames([LANG], { type: "language" }).of(tag);
        if (n && n.toLowerCase() !== tag.toLowerCase()) return n.charAt(0).toLocaleUpperCase(LOC) + n.slice(1);
      }
    } catch (e) {}
    return tag;
  }
  function vwBlob(data, name) {
    var tag = Object.prototype.toString.call(data);
    if (tag === "[object Blob]" || tag === "[object File]") return data;
    if (tag === "[object ArrayBuffer]") return new Blob([data], { type: mimeForExt(extOf(name)) });
    if (data && typeof data.length === "number" && typeof data !== "string") return new Blob([new Uint8Array(data)], { type: mimeForExt(extOf(name)) });
    return null;
  }
  function vwNames(dir, src) {
    if (arguments.length < 2) src = pvSrc;
    if (!src && dir === cwd && lastEntries.length) {
      return Promise.resolve(lastEntries.filter(function (e) { return !e.dir && !e.cloud && !e.missing; }).map(function (e) { return e.name; }));
    }
    return (src || DISK_PV).ls(dir).then(function (list) {
      return (list || []).filter(function (e) { return !e.dir && !(e.type === "dir" || e.kind === "directory"); }).map(function (e) { return e.name; });
    }, function () { return []; });
  }
  // Music's tag reader (../music/core.js, loaded on the first song).
  var musicCoreP = null;
  function musicCore() {
    if (window.OrosMusicCore) return Promise.resolve(window.OrosMusicCore);
    if (musicCoreP) return musicCoreP;
    musicCoreP = new Promise(function (res, rej) {
      var sc = document.createElement("script");
      sc.src = "../music/core.js" + (SCRIPT_V ? "?v=" + encodeURIComponent(SCRIPT_V) : "");
      sc.onload = function () { window.OrosMusicCore ? res(window.OrosMusicCore) : rej(new Error("tags")); };
      sc.onerror = function () { musicCoreP = null; sc.remove(); rej(new Error("tags")); };
      document.head.appendChild(sc);
    });
    return musicCoreP;
  }
  function vwTags(blob, name) {
    return musicCore().then(function (MC) {
      var size = blob.size, headN = Math.min(size, 1024 * 1024);
      return Promise.all([blob.slice(0, headN).arrayBuffer(), blob.slice(Math.max(0, size - 128)).arrayBuffer()]).then(function (r) {
        var tg = MC.readTags({ name: name, size: size, head: new Uint8Array(r[0]), tail: new Uint8Array(r[1]) });
        var out = { t: tg.t, a: tg.a, al: tg.al, pic: "" };
        if (tg.pic && tg.pic.data && /^image\//.test(tg.pic.mime || "")) {
          out.pic = URL.createObjectURL(new Blob([tg.pic.data], { type: tg.pic.mime }));
          vw.pics.push(out.pic);
        }
        return out;
      });
    });
  }
  function renderMediaPreview(path, name, kind, size) {
    vwStop();
    pvBodySet('<div class="pv-loading">' + escapeHtml(t("status.loading")) + "</div>");
    vwBuild(path, name, kind, size, false);
  }
  // Builds the player into the Preview (docked false) or into the dock.
  function vwBuild(path, name, kind, size, docked) {
    var dir = parentOf(path), auto = vw.auto, at0 = vw.at || 0;
    vw.auto = false; vw.at = 0;
    var src = docked ? (vw.src || null) : pvSrc;
    // a place with its own address for the file (This computer) plays
    // a video from there as it goes, never read whole into memory
    var direct = kind === "video" && src && src.url ? src.url(path) : "";
    return Promise.all([direct ? null : (src || DISK_PV).read(path), vwNames(dir, src)]).then(function (r) {
      var host = docked ? vwDockShell(path) : $("pv-body");
      if (!host || (!docked && !pvOverlay)) return;
      var blob = direct ? null : vwBlob(r[0], name);
      if (!blob && !direct) throw new Error("unreadable");
      var names = r[1], prefs = vwPrefs();
      var V = window.OrosViewer;
      var url = direct || URL.createObjectURL(blob);
      var subs = [], pl = { list: [], at: -1 };
      if (kind === "video") {
        subs = V.subsFor(name, names).slice(0, 8).map(function (sf) {
          return {
            label: vwLangName(sf.lang) || sf.name,
            load: function () {
              return (src || DISK_PV).read(join(dir, sf.name)).then(function (d) {
                var b = vwBlob(d, sf.name);
                if (!b || b.size > 4 * 1024 * 1024) return "";
                return b.arrayBuffer().then(function (ab) { return V.toVtt(V.decodeSubs(new Uint8Array(ab), LANG), V.extOf(sf.name)); });
              });
            }
          };
        });
      } else {
        pl = V.playlist(names, name);
        if (pl.list.length > 500) pl = { list: [name], at: 0 };
      }
      var msg = null, p = null;
      p = V.player({
        kind: kind, name: name, url: url, t: function (k) { return t(k); }, lang: LANG,
        subs: subs, list: pl.list, at: pl.at, rate: prefs.rate, shuffle: prefs.shuffle, repeat: prefs.repeat,
        onPrefs: function (np) { vwSavePrefs(np); },
        go: function (i, play) {
          var next = join(dir, pl.list[i]);
          var inDock = !vw.inOverlay;
          vwStop();
          vw.auto = play !== false;
          vw.src = src;
          if (!src) recentsTouch(next);
          if (inDock) vwBuild(next, pl.list[i], "audio", 0, true);
          else openPreview(next, src);
        },
        onError: function (code) {
          if (msg || !p) return;
          msg = vwCantPlay(path, name, kind, blob, code, blob ? blob.size : size);
          p.el.appendChild(msg);
        },
        tags: kind === "audio" ? vwTags(blob, name) : null
      });
      host.innerHTML = "";
      if (!docked) host.classList.add("vw-body");
      host.appendChild(p.el);
      vw.player = p; vw.url = url; vw.path = path; vw.inOverlay = !docked; vw.src = src;
      if (at0) p.media.currentTime = at0;
      if (auto) p.play();
    }).catch(function () {
      if (!docked) pvBodySet('<div class="pv-msg">' + escapeHtml(t("pv.notFound")) + "</div>");
      else vwStop();
    });
  }
  // The browser can't play it: say so, and offer what can be done.
  function vwCantPlay(path, name, kind, blob, code, size) {
    var box = document.createElement("div");
    box.className = "vw-cant";
    box.setAttribute("role", "status");
    var p = document.createElement("p");
    p.textContent = code === "codec" ? t(kind === "video" ? "vw.cantVideo" : "vw.cantAudio") : t("vw.cantRead");
    box.appendChild(p);
    var row = document.createElement("div");
    row.className = "vw-cant-row";
    if (code === "codec" && size <= VW_COPY_MAX && pvDisk()) {
      var mk = document.createElement("button");
      mk.type = "button";
      mk.className = "pv-btn primary";
      mk.textContent = t("vw.copy");
      mk.title = t("vw.copyTip");
      mk.addEventListener("click", function () { vwMakeCopy(path, name, kind, blob, box); });
      row.appendChild(mk);
    }
    var dl = document.createElement("button");
    dl.type = "button";
    dl.className = "pv-btn";
    dl.textContent = t("menu.download");
    dl.addEventListener("click", function () { pvDownload(path, name); });
    row.appendChild(dl);
    box.appendChild(row);
    return box;
  }
  // "Make a copy that plays": Mediabunny (vendor, already Montage's)
  // reads mkv, mov, webm, mp4, ogg, MPEG-TS, wav, mp3, flac, aac and
  // writes MP4 (H.264 + AAC) or WebM next to the file. Never changes
  // the file itself. Up to VW_COPY_MAX (the copy is made in memory).
  var VW_COPY_MAX = 1024 * 1024 * 1024;
  var bunnyP = null;
  function bunny() {
    if (window.Mediabunny) return Promise.resolve(window.Mediabunny);
    if (bunnyP) return bunnyP;
    bunnyP = new Promise(function (res, rej) {
      var sc = document.createElement("script");
      sc.src = "../vendor/mediabunny.min.js" + (SCRIPT_V ? "?v=" + encodeURIComponent(SCRIPT_V) : "");
      sc.onload = function () { window.Mediabunny ? res(window.Mediabunny) : rej(new Error("mb")); };
      sc.onerror = function () { bunnyP = null; sc.remove(); rej(new Error("mb")); };
      document.head.appendChild(sc);
    });
    return bunnyP;
  }
  function vwMakeCopy(path, name, kind, blob, box) {
    box.textContent = "";
    var p = document.createElement("p");
    p.textContent = t("vw.copying");
    var bar = document.createElement("progress");
    bar.max = 1; bar.value = 0;
    var cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "pv-btn";
    cancel.textContent = t("vw.cancel");
    box.appendChild(p); box.appendChild(bar); box.appendChild(cancel);
    var conv = null, stopped = false;
    cancel.addEventListener("click", function () { stopped = true; if (conv) conv.cancel(); });
    function fail(key) {
      box.textContent = "";
      var m = document.createElement("p");
      m.textContent = t(key);
      box.appendChild(m);
    }
    bunny().then(function (M) {
      var input = new M.Input({ source: new M.BlobSource(blob), formats: M.ALL_FORMATS });
      return Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack()]).then(function (tr) {
        var vt = kind === "video" ? tr[0] : null, at = tr[1];
        if (!vt && !at) throw new Error("none");
        var vcP = vt ? M.getFirstEncodableVideoCodec(["avc", "vp9", "vp8"], { width: vt.displayWidth, height: vt.displayHeight }) : Promise.resolve(null);
        return vcP.then(function (vc) {
          if (vt && !vc) throw new Error("none");
          var mp4 = !vt || vc === "avc";
          return (at ? M.getFirstEncodableAudioCodec(mp4 ? ["aac", "opus"] : ["opus", "vorbis"]) : Promise.resolve(null)).then(function (ac) {
            var ext = vt ? (mp4 ? "mp4" : "webm") : (ac === "aac" ? "m4a" : mp4 ? "m4a" : "weba");
            var target = new M.BufferTarget();
            var output = new M.Output({ format: mp4 ? new M.Mp4OutputFormat({ fastStart: "in-memory" }) : new M.WebMOutputFormat(), target: target });
            var opts = { input: input, output: output };
            if (vt) opts.video = { codec: vc }; else opts.video = { discard: true };
            if (at && ac) opts.audio = { codec: ac }; else opts.audio = { discard: true };
            return M.Conversion.init(opts).then(function (c) {
              conv = c;
              if (!c.isValid) throw new Error("none");
              c.onProgress = function (f) { bar.value = f; };
              if (stopped) { c.cancel(); throw new Error("stopped"); }
              return c.execute();
            }).then(function () {
              var out = new Blob([target.buffer], { type: vt ? (mp4 ? "video/mp4" : "video/webm") : (mp4 ? "audio/mp4" : "audio/webm") });
              var dir = parentOf(path);
              return dstListChain(dir).then(function (taken) {
                var nm = uniqueName(name.replace(/\.[^.]+$/, "") + " (orOS)." + ext, taken);
                return FS().write(join(dir, nm), out).then(function () { return join(dir, nm); });
              });
            });
          });
        });
      }).then(function (r) { if (input.dispose) input.dispose(); return r; }, function (e) { if (input.dispose) input.dispose(); throw e; });
    }).then(function (newPath) {
      transientNote(tfmt("vw.copied", { name: baseName(newPath) }));
      if (parentOf(newPath) === cwd) refresh();
      openPreview(newPath);
    }, function (e) {
      fail(stopped || (e && e.message === "stopped") ? "vw.copyStopped" : "vw.copyFail");
    });
  }

  // ---------- OPEN-ALL V2: pictures ----------
  // files/viewer.js shows them (zoom, move, turn the view, the folder's
  // other pictures, details); this part reads the file and turns what
  // the browser can't show (HEIC, TIFF, RAW, PSD) into a PNG or JPEG in
  // memory. The file itself is never changed or copied.
  var PIC_MAX = 200 * 1024 * 1024;     // bigger: Download / Open with…
  var PIC_PIXELS = 100e6;              // most pixels a decoder may allocate
  var pic = { view: null, path: "", size: 0, url: "" };
  function picStop() {
    if (pic.view) pic.view.destroy();
    if (pic.url) { try { URL.revokeObjectURL(pic.url); } catch (e) {} }
    pic.view = null; pic.path = ""; pic.url = ""; pic.size = 0;
  }
  function picErr(text) { var e = new Error("pic"); e.msg = text; return e; }
  function picUrl(blob) {
    var u = URL.createObjectURL(blob);
    pvActiveUrls.push(u);                // FG5: revoked in pvRevokeAll()
    return u;
  }
  // Pixels → a picture the <img> shows: JPEG when nothing is see-through
  // (much faster to make than a PNG of a camera photo), else PNG.
  function picFromCanvas(c, alpha) {
    return new Promise(function (res, rej) {
      c.toBlob(function (b) {
        c.width = c.height = 0;
        if (b) res(b); else rej(picErr(t("vw.imgFail")));
      }, alpha ? "image/png" : "image/jpeg", 0.95);
    });
  }
  function picFromRgba(im) {
    var w = im.w, h = im.h, data = im.data;
    if (!w || !h || !data || data.length < w * h * 4) return Promise.reject(picErr(t("vw.imgFail")));
    var alpha = false;
    for (var i = 3; i < w * h * 4; i += 4) if (data[i] !== 255) { alpha = true; break; }
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    var px = new Uint8ClampedArray(data.buffer, data.byteOffset, w * h * 4);
    c.getContext("2d").putImageData(new ImageData(px, w, h), 0, 0);
    return picFromCanvas(c, alpha);
  }
  // Safari shows HEIC and TIFF itself: try the browser first.
  function picNative(blob) {
    var u = URL.createObjectURL(blob), im = new Image();
    im.src = u;
    return (im.decode ? im.decode() : Promise.reject(new Error("decode"))).then(function () {
      if (!im.naturalWidth) throw new Error("decode");
      pvActiveUrls.push(u);
      return u;
    }, function (e) { URL.revokeObjectURL(u); throw e; });
  }
  // libheif in its own worker (heic-worker.js), closed after each photo.
  function picHeic(blob) {
    return blob.arrayBuffer().then(function (buf) {
      return new Promise(function (res, rej) {
        var w;
        try { w = new Worker("heic-worker.js" + (SCRIPT_V ? "?v=" + encodeURIComponent(SCRIPT_V) : "")); }
        catch (e) { rej(picErr(t("vw.imgFail"))); return; }
        var tm = setTimeout(function () { w.terminate(); rej(picErr(t("vw.imgFail"))); }, 120000);
        w.onmessage = function (ev) {
          clearTimeout(tm); w.terminate();
          var m = ev.data || {};
          if (m.ok) res({ w: m.w, h: m.h, data: new Uint8Array(m.data) });
          else rej(picErr(t(m.e === "big" ? "vw.imgHuge" : "vw.imgFail")));
        };
        w.onerror = function () { clearTimeout(tm); w.terminate(); rej(picErr(t("vw.imgFail"))); };
        w.postMessage({ bytes: buf, max: PIC_PIXELS }, [buf]);
      });
    });
  }
  function picRaw(blob) {
    var v = SCRIPT_V ? "?v=" + encodeURIComponent(SCRIPT_V) : "";
    return cleanScript("../photolab/raw.js" + v, function () { return !!(window.PhotoLab && window.PhotoLab.raw && window.PhotoLab.raw.decode); }).then(function () {
      // half size: a quarter of the memory, still bigger than the screen
      return window.PhotoLab.raw.decode(blob, { half: true });
    }).then(function (r) {
      return r.canvas ? picFromCanvas(r.canvas, false) : picFromRgba(r.img);
    });
  }
  function picPsd(blob) {
    var v = SCRIPT_V ? "?v=" + encodeURIComponent(SCRIPT_V) : "";
    return cleanScript("../photolab/psdinfo.js" + v, function () { return !!(window.PhotoLab && window.PhotoLab.psdInfo); }).then(function () {
      return cleanScript("../photolab/psd.js" + v, function () { return !!(window.PhotoLab && window.PhotoLab.psd); });
    }).then(function () {
      return blob.arrayBuffer();
    }).then(function (buf) {
      return window.PhotoLab.psd.read(new Uint8Array(buf), { maxPixels: PIC_PIXELS });
    }).then(function (doc) {
      if (doc.merged) return picFromRgba(doc.merged);
      // no merged picture saved: the visible picture layers, one on another
      var c = document.createElement("canvas");
      c.width = doc.w; c.height = doc.h;
      var g = c.getContext("2d");
      (doc.layers || []).forEach(function (ly) {
        if (!ly.img || ly.vis === false || ly.k === "adj") return;
        var grp = typeof ly.g === "number" && doc.groups ? doc.groups[ly.g] : null;
        if (grp && grp.vis === false) return;
        var lc = document.createElement("canvas");
        lc.width = ly.img.w; lc.height = ly.img.h;
        lc.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(ly.img.data.buffer, ly.img.data.byteOffset, ly.img.w * ly.img.h * 4), ly.img.w, ly.img.h), 0, 0);
        g.globalAlpha = typeof ly.op === "number" ? Math.max(0, Math.min(1, ly.op > 1 ? ly.op / 255 : ly.op)) : 1;
        g.drawImage(lc, ly.x || 0, ly.y || 0);
      });
      return picFromCanvas(c, true);
    }, function (e) {
      throw picErr(t(e && e.message === "psd-big" ? "vw.imgHuge" : "vw.imgFail"));
    });
  }
  function picLoad(path, name) {
    var V = window.OrosViewer, way = V.imageWay(name), src = PV();
    return src.stat(path).then(function (st) {
      var size = (st && (st.size || st.bytes)) || 0;
      if (size > PIC_MAX) throw picErr(tfmt("vw.imgBig", { size: fmtKB(size) }));
      return src.read(path).then(function (data) { return { size: size, data: data }; });
    }).then(function (r) {
      var raw = vwBlob(r.data, name);
      if (!raw) throw picErr(t("vw.imgFail"));
      // the type the browser needs (an SVG shows only as image/svg+xml)
      var blob = new Blob([raw], { type: mimeForExt(extOf(name)) });
      var done = function (url) { return { url: url, blob: raw, size: r.size || raw.size }; };
      if (way === "native") return done(picUrl(blob));
      if (way === "heic" || way === "tiff") {
        return picNative(blob).then(done, function () {
          var job = way === "heic" ? picHeic(raw) : raw.arrayBuffer().then(function (b) {
            return V.decodeTiff(new Uint8Array(b), PIC_PIXELS).catch(function (e) {
              throw picErr(t(e && e.message === "tiff-big" ? "vw.imgHuge" : "vw.imgFail"));
            });
          });
          return job.then(function (im) { return picFromRgba(im); }).then(function (b) { return done(picUrl(b)); });
        });
      }
      if (way === "raw") return picRaw(raw).then(function (b) { return done(picUrl(b)); });
      if (way === "psd") return picPsd(raw).then(function (b) { return done(picUrl(b)); });
      throw picErr(t("vw.imgFail"));
    }).then(null, function (e) {
      throw e && e.msg ? e : picErr(t("vw.imgFail"));
    });
  }
  // The details: size, file, type and what the camera wrote (EXIF).
  function picInfo(path, name, dims, blob) {
    var rows = [
      [t("vw.iSize"), dims.w && dims.h ? dims.w + " × " + dims.h + " px" : ""],
      [t("vw.iFile"), pic.size ? fmtKB(pic.size) : ""],
      [t("vw.iType"), (extOf(name) || "").toUpperCase()],
      [t("vw.iFolder"), displayPath(parentOf(path))]
    ];
    if (!blob) return Promise.resolve(rows);
    return cleanScript("photos-core.js" + (SCRIPT_V ? "?v=" + encodeURIComponent(SCRIPT_V) : ""), function () { return !!window.OrosPhotosCore; }).then(function () {
      var PH = window.OrosPhotosCore;
      return blob.slice(0, PH.HEAD_BYTES).arrayBuffer().then(function (ab) {
        var ex = PH.readExif(new Uint8Array(ab));
        if (!ex) return rows;
        var cam = [ex.make, ex.model].filter(Boolean).join(" ");
        if (ex.make && ex.model && ex.model.toLowerCase().indexOf(ex.make.toLowerCase()) === 0) cam = ex.model;
        rows.push([t("vw.iCamera"), cam]);
        var ms = ex.date ? PH.exifDate(ex.date) : 0;
        if (ms) rows.push([t("vw.iTaken"), new Date(ms).toLocaleString(LOC, { timeZone: "UTC", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })]);
        if (typeof ex.lat === "number" && typeof ex.lon === "number" && PH.validGps(ex.lat, ex.lon)) {
          rows.push([t("vw.iPlace"), ex.lat.toFixed(5) + ", " + ex.lon.toFixed(5)]);
        }
        return rows;
      });
    }).then(null, function () { return rows; });
  }
  // The Preview's title follows the picture on the stage.
  function pvRetitle(path, size) {
    var info = pvOverlay && pvOverlay.querySelector(".pv-info");
    if (!info) return;
    var st = info.querySelector("strong"), meta = info.querySelector(".pv-meta");
    if (st) st.textContent = baseName(path);
    if (meta) meta.textContent = parentOf(path) + (size ? " · " + fmtKB(size) : "");
  }
  function renderPicturePreview(path, name) {
    picStop();
    var dir = parentOf(path), V = window.OrosViewer;
    vwNames(dir).then(function (names) {
      var body = $("pv-body");
      if (!body || !pvOverlay) return;
      var g = V.gallery(names, name);
      if (g.at === -1 || g.list.length > 5000) g = { list: [name], at: 0 };
      body.textContent = "";
      body.classList.add("vw-body");
      var first = true;
      pic.path = path;
      pic.view = V.imageView({
        t: t, name: name, list: g.list, at: g.at,
        load: function (nm) {
          var p = join(dir, nm);
          pic.path = p;
          return picLoad(p, nm);
        },
        shown: function (nm, r) {
          var p = join(dir, nm);
          pic.path = p;
          pic.size = r ? r.size : 0;
          if (pic.url && (!r || pic.url !== r.url)) { try { URL.revokeObjectURL(pic.url); } catch (e) {} }
          pic.url = r ? r.url : "";
          pvTextOff();
          if (!first) {
            pvRetitle(p, pic.size);
            var acts = $("pv-actions"), ob = $("pv-open");
            if (ob) ob.remove();
            if (acts) acts.dataset.hasOpen = "";
            injectOpenButton(p, nm);
            if (pvDisk()) recentsTouch(p);
          }
          first = false;
          var tb = $("pv-text");
          if (tb) tb.hidden = !r;
          if (r) { injectTextButton(p, nm); showAILabel(r.blob); }
          pic.blob = r ? r.blob : null;
        },
        info: function (nm, dims) { return picInfo(join(dir, nm), nm, dims, pic.blob); }
      });
      body.appendChild(pic.view.el);
    });
  }

  // ---------- OPEN-ALL V3: documents ----------
  // Books and PDF: Library reads them without adding them (its
  // preview, "Add to Library" keeps one). Word, OpenDocument and RTF,
  // sheets and presentations show read-only in the Preview through the
  // apps' own readers (files/docview.js draws them). Nothing is saved.
  var DOC_MAX = 100 * 1024 * 1024;
  function sv() { return SCRIPT_V ? "?v=" + encodeURIComponent(SCRIPT_V) : ""; }
  function openBookPreview(path, page) {
    if (path.indexOf(ROOT + "/") !== 0) return false;
    recentsTouch(path);
    var pv = { path: path };
    if (page > 1 && page <= 100000 && /\.pdf$/i.test(path)) pv.page = Math.floor(page);   // DOCS-ASK E1
    try { window.parent.__orosOpenAt("library", { preview: pv }); return true; } catch (e) { return false; }
  }
  function dvLoad(kind) {
    var v = sv(), has = function (k, k2) { return function () { return !!(window[k] && (!k2 || window[k][k2])); }; };
    var chain = cleanScript("docview.js" + v, has("OrosDocView"));
    // the apps' own readers, in the order their pages load them
    var deps = kind === "document" ? [["../bundle.js", "OrosBundle"], ["../writer/track.js", "WriterTrack"], ["../writer/io.js", "WriterIO"]]
      : kind === "sheet" ? [["../vendor/xlsx.full.min.js", "XLSX"], ["../spreadsheet/sheetimport.js", "OrosSheetImport"]]
      : [["../designkit/model.js", "orosDK", "model"], ["../designkit/text.js", "orosDK", "text"], ["../slides/core.js", "OrosSlidesCore"],
         ["../slides/dk.js", "OrosSlidesDK"], ["../slides/pptx.js", "OrosSlidesPPTX"], ["../slides/odp.js", "OrosOdp"]];
    deps.forEach(function (dp) {
      chain = chain.then(function () { return cleanScript(dp[0] + (/vendor\//.test(dp[0]) ? "" : v), has(dp[1], dp[2])); });
    });
    return chain;
  }
  function dvSheetRows(XLSX, ws) {
    if (!ws || !ws["!ref"]) return [];
    var r = XLSX.utils.decode_range(ws["!ref"]);
    r.e.r = Math.min(r.e.r, r.s.r + 2000);
    r.e.c = Math.min(r.e.c, r.s.c + 200);
    return XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "", blankrows: true, range: r });
  }
  function renderDocPreview(path, name, kind, size) {
    var ext = extOf(name);
    if (size > DOC_MAX) {
      pvBodySet('<div class="pv-msg">' + escapeHtml(tfmt("dv.big", { size: fmtKB(size) })) + "</div>");
      return;
    }
    pvBodySet('<div class="pv-loading">' + escapeHtml(t("status.loading")) + "</div>");
    var o = { t: tfmt, lang: LANG, title: name };
    Promise.all([dvLoad(kind), PV().read(path)]).then(function (r) {
      var blob = vwBlob(r[1], name);
      if (!blob) throw new Error("read");
      return blob.arrayBuffer();
    }).then(function (ab) {
      // the bytes in this page's own ArrayBuffer (the shell's one fails
      // SheetJS's instanceof checks: an .ods was read as text)
      var buf = new Uint8Array(ab).slice().buffer;
      var DV = window.OrosDocView;
      if (kind === "document") {
        var IO = window.WriterIO;
        var parsed = ext === "rtf" ? Promise.resolve(IO.parseTextOf(window.OrosViewer.decodeText(new Uint8Array(buf), LANG), "rtf")) : IO.parseZipBuf(buf, ext);
        return parsed.then(function (payload) {
          var body = $("pv-body");
          if (!body || !pvOverlay) return;
          var prep = IO.prepareImport(payload || {});
          body.textContent = "";
          body.classList.add("dv-body");
          DV.word(body, prep, o);
        });
      }
      if (kind === "sheet") {
        var SI = window.OrosSheetImport, XLSX = window.XLSX, book = [];
        if (ext === "csv" || ext === "tsv") {
          book.push({ name: name, rows: SI.csvParse(SI.sniffDecode(buf), { rowsCap: 2001, colsCap: 201 }) });
        } else {
          var wb = SI.readWorkbook(XLSX, buf);
          (wb.SheetNames || []).slice(0, 100).forEach(function (sn) { book.push({ name: sn, rows: dvSheetRows(XLSX, wb.Sheets[sn]) }); });
        }
        var bd = $("pv-body");
        if (!bd || !pvOverlay) return;
        bd.textContent = "";
        bd.classList.add("dv-body");
        DV.sheet(bd, book, o);
        return;
      }
      // presentations: Slides' own readers, drawn slide by slide
      var zip = window.AtelierZip.open(new Uint8Array(buf));
      var X = window.OrosSlidesPPTX;
      var labels = { chart: t("dv.chart"), table: t("dv.table"), diagram: t("dv.diagram"), media: t("dv.media"), object: t("dv.object") };
      var odp = ext === "odp" || (window.OrosOdp.isOdp && window.OrosOdp.isOdp(zip));
      return (odp ? window.OrosOdp.read(zip, { labels: labels }) : X.read(zip, { labels: labels })).then(function (plan) {
        var bs = $("pv-body");
        if (!bs || !pvOverlay) return;
        bs.textContent = "";
        bs.classList.add("dv-body");
        var urls = {};
        o.W = window.OrosSlidesCore.widthOf(plan.as);
        o.pic = function (p) {
          if (urls[p]) return urls[p];
          var get = typeof plan.get === "function" ? plan.get(p) : zip.bytes(p, X.MAX_MEDIA);
          urls[p] = get.then(function (b) {
            if (!b) return "";
            var u = URL.createObjectURL(new Blob([b], { type: X.mediaType(p) || "" }));
            pvActiveUrls.push(u);
            return u;
          });
          return urls[p];
        };
        DV.deck(bs, plan, o);
      });
    }).then(null, function () {
      if (!pvOverlay) return;
      pvBodySet('<div class="pv-msg">' + escapeHtml(t("dv.fail")) + "</div>");
    });
  }

  // src: where to read (see pvSrc); left out = the orOS disk.
  function openPreview(path, src, o) {
    var name = baseName(path), page = o && Number(o.page) || 0;
    pvSrc = src || null;
    PV().stat(path).then(function (st) {
      var size = (st && (st.size || st.bytes)) || 0;
      var mtime = (st && (st.mtime || st.modified)) || null;
      // OPEN-ALL V1: video and sound play here, any size (the file is
      // read from the disk as it plays, never copied).
      var vk = viewKindOf(name);
      if (vk === "video" || vk === "audio") {
        buildPreviewShell(path, name, size, mtime);
        injectOpenButton(path, name);
        renderMediaPreview(path, name, vk, size);
        return;
      }
      // OPEN-ALL V2: every picture (HEIC, TIFF, RAW, PSD and SVG too),
      // up to PIC_MAX, with the folder's other pictures.
      if (vk === "image") {
        buildPreviewShell(path, name, size, mtime);
        injectOpenButton(path, name);
        renderPicturePreview(path, name);
        return;
      }
      // OPEN-ALL V3: books and PDF in Library (not added), the other
      // documents read-only here
      if (vk === "book" && pvDisk() && openBookPreview(path, page)) return;
      if (vk === "document" || vk === "sheet" || vk === "slides") {
        buildPreviewShell(path, name, size, mtime);
        injectOpenButton(path, name);
        renderDocPreview(path, name, vk, size);
        return;
      }
      buildPreviewShell(path, name, size, mtime);
      injectOpenButton(path, name);
      // OPEN-ALL V4: archives list what is inside (each file opens
      // here), fonts show their letters, the rest gets a card
      if (vk === "archive" && !(src && src.arc)) { renderArchivePreview(path, size); return; }
      if (vk === "font") { renderFontPreview(path, name, size); return; }
      if (vk === "model") { renderModelPreview(path, name, size); return; }
      if (!isTextExt(name) || vk) {
        if (size > PV_TEXT_LIMIT || vk) { renderFileCard(path, name, size, vk); return; }
        renderTextPreview(path, false, size);
        return;
      }
      // Gate: do not read text files larger than the preview cap
      if (size > PV_TEXT_LIMIT) {
        pvBodySet('<div class="pv-msg">' +
          escapeHtml(tfmt("pv.bigFile", { n: Math.round(size / 1024) })) +
          "</div>");
        injectEditButton(path, name);
        return;
      }
      renderTextPreview(path, false, size);
    }).catch(function () {
      buildPreviewShell(path, name, 0, null);
      pvBodySet('<div class="pv-msg">' + escapeHtml(t("pv.notFound")) + '</div>');
    });
  }

  function buildPreviewShell(path, name, size, mtime) {
    closePreview(true);
    pvOverlay = document.createElement("div");
    pvOverlay.id = "pv-overlay";
    pvOverlay.setAttribute("role", "dialog");

    var head = document.createElement("div");
    head.className = "pv-head";

    var hinfo = document.createElement("div");
    hinfo.className = "pv-info";
    hinfo.innerHTML =
      "<strong>" + escapeHtml(name) + "</strong>" +
      '<span class="pv-meta">' + escapeHtml(parentOf(path)) +
      (size ? " · " + fmtKB(size) : "") +
      (mtime ? " · " + new Date(mtime).toLocaleString(
        LOC,
        { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "") +
      "</span>";
    head.appendChild(hinfo);

    var acts = document.createElement("div");
    acts.className = "pv-actions";
    acts.id = "pv-actions";
    head.appendChild(acts);

    var x = document.createElement("button");
    x.type = "button";
    x.className = "pv-x";
    x.title = t("pv.close");
    x.innerHTML = X_SVG;
    x.addEventListener("click", function () { closePreview(); });
    head.appendChild(x);

    var body = document.createElement("div");
    body.className = "pv-body";
    body.id = "pv-body";

    pvOverlay.appendChild(head);
    pvOverlay.appendChild(body);
    pvOverlay.addEventListener("click", function (e) {
      if (e.target === pvOverlay) closePreview();
    });
    document.body.appendChild(pvOverlay);
    document.addEventListener("keydown", pvOnKey);
  }

  function pvBodySet(html) {
    var b = $("pv-body");
    if (b) b.innerHTML = html;
  }

  function fmtKB(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  // force: "Open as text" on the card (shown even with NUL bytes)
  function renderTextPreview(path, force, size) {
    pvBodySet('<div class="pv-loading">' + escapeHtml(t("status.loading")) + "</div>");
    // OPEN-ALL V3: bytes, decoded as UTF-8 or else the old Windows code
    // page (a Greek .txt from an old PC reads right), up to 5 MB
    PV().read(path).then(function (data) {
      var blob = vwBlob(data, baseName(path));
      if (!blob) throw new Error("read");
      return blob.arrayBuffer();
    }).then(function (buf) {
      var V = window.OrosViewer;
      var bytes = new Uint8Array(buf);
      if (!force && looksBinary(bytes)) throw new Error("binary");
      var str = V ? V.decodeText(bytes, LANG) : new TextDecoder().decode(bytes);
      var name = baseName(path);

      if (str.length > PV_TEXT_LIMIT) {
        pvBodySet('<div class="pv-msg">' +
          escapeHtml(tfmt("pv.bigFile", { n: Math.round(str.length / 1024) })) +
          "</div>");
        injectEditButton(path, name);
        return;
      }

      var ext = extOf(name);
      var html;
      if (ext === "json" && str.length <= 1024 * 1024) {
        html = renderJsonPretty(str);
      } else if (ext === "md" || ext === "markdown") {
        html = mdToHtml(str);
        injectMdToggle(path, name, str);
      } else if (ext === "html" || ext === "htm" || ext === "xhtml") {
        // as a page in a sandboxed frame (no script, no network), or the source
        cleanScript("docview.js" + sv(), function () { return !!window.OrosDocView; }).then(function () {
          if (!pvOverlay) return;
          pvPage(str, name);
          injectPageToggle(name, str);
        }, function () { pvBodySet("<pre>" + escapeHtml(str) + "</pre>"); });
        injectEditButton(path, name);
        return;
      } else {
        html = "<pre>" + escapeHtml(str) + "</pre>";
        injectWrapToggle();
      }
      pvBodySet(html);
      if (!force) injectEditButton(path, name);
    }).catch(function (e) {
      if (!pvOverlay) return;
      if (e && e.message === "binary") renderFileCard(path, baseName(path), size || 0, "");
      else pvBodySet('<div class="pv-msg">' + escapeHtml(t("pv.notFound")) + "</div>");
    });
  }
  // NUL bytes in the first 8 KB (not UTF-16, which decodeText reads)
  function looksBinary(b) {
    if (b.length >= 2 && ((b[0] === 0xFF && b[1] === 0xFE) || (b[0] === 0xFE && b[1] === 0xFF))) return false;
    for (var i = 0, n = Math.min(b.length, 8192); i < n; i++) if (b[i] === 0) return true;
    return false;
  }
  function pvPage(str, name) {
    var body = $("pv-body");
    if (!body) return;
    body.textContent = "";
    body.classList.add("dv-body");
    window.OrosDocView.page(body, str, { title: name });
  }
  function injectPageToggle(name, src) {
    var acts = $("pv-actions");
    if (!acts || acts.dataset.hasPage) return;
    acts.dataset.hasPage = "1";
    var raw = false;
    var b = document.createElement("button");
    b.type = "button";
    b.className = "pv-btn";
    b.innerHTML = MD_SVG + "<span></span>";
    b.querySelector("span").textContent = t("dv.source");
    b.addEventListener("click", function () {
      raw = !raw;
      var body = $("pv-body");
      if (raw) { if (body) body.classList.remove("dv-body"); pvBodySet("<pre>" + escapeHtml(src) + "</pre>"); }
      else pvPage(src, name);
      b.querySelector("span").textContent = t(raw ? "dv.asPage" : "dv.source");
    });
    acts.appendChild(b);
  }
  // Long lines: wrapped (the default) or one line each, scrolled sideways
  function injectWrapToggle() {
    var acts = $("pv-actions");
    if (!acts || acts.dataset.hasWrap) return;
    acts.dataset.hasWrap = "1";
    var b = document.createElement("button");
    b.type = "button";
    b.className = "pv-btn";
    b.textContent = t("dv.noWrap");
    b.setAttribute("aria-pressed", "false");
    b.addEventListener("click", function () {
      var pre = $("pv-body") && $("pv-body").querySelector("pre");
      if (!pre) return;
      var off = pre.classList.toggle("pv-nowrap");
      b.classList.toggle("on", off);
      b.setAttribute("aria-pressed", off ? "true" : "false");
    });
    acts.appendChild(b);
  }

  function renderJsonPretty(str) {
    var pretty;
    try { pretty = JSON.stringify(JSON.parse(str), null, 2); }
    catch (e) { pretty = str; }
    var esc = escapeHtml(pretty);
    return '<pre class="lang-json">' +
      esc.replace(/&quot;(\\.|[^&\\])*?&quot;(\s*:)/g, '<span class="j-key">$&</span>')
         .replace(/(&quot;(\\.|[^&\\])*?&quot;)(?!<\/span>)/g, '<span class="j-str">$1</span>')
         .replace(/\b(true|false|null)\b/g, '<span class="j-bool">$&</span>')
         .replace(/(:\s*)(-?\d+(\.\d+)?([eE][+-]?\d+)?)/g, '$1<span class="j-num">$2</span>') +
      "</pre>";
  }

  function mdToHtml(md) {
    var src = String(md).replace(/\r\n/g, "\n");
    var out = [];
    var inCode = false, inList = false;
    var codeBuf = [];

    function flushList() {
      if (inList) { out.push("</ul>"); inList = false; }
    }

    src.split("\n").forEach(function (line) {
      if (line.indexOf("```") === 0) {
        if (inCode) {
          out.push("<pre>" + escapeHtml(codeBuf.join("\n")) + "</pre>");
          codeBuf = []; inCode = false;
        } else {
          flushList();
          inCode = true;
        }
        return;
      }
      if (inCode) { codeBuf.push(line); return; }

      if (/^#{1,6}\s/.test(line)) {
        flushList();
        var lvl = line.match(/^#+/)[0].length;
        out.push("<h" + lvl + ">" + mdInline(line.replace(/^#+\s*/, "")) + "</h" + lvl + ">");
        return;
      }
      if (/^\s*[-*]\s+/.test(line)) {
        if (!inList) { out.push("<ul>"); inList = true; }
        out.push("<li>" + mdInline(line.replace(/^\s*[-*]\s+/, "")) + "</li>");
        return;
      }
      if (line.trim() === "") { flushList(); return; }
      flushList();
      out.push("<p>" + mdInline(line) + "</p>");
    });
    if (inCode) out.push("<pre>" + escapeHtml(codeBuf.join("\n")) + "</pre>");
    flushList();
    return '<div class="md-view">' + out.join("\n") + "</div>";
  }

  function mdInline(s) {
    // FA5 + FB1 (security + regression fix): escape FIRST, then
    // linkify the ESCAPED string. The prior delivery linkified raw
    // text and THEN ran escapeHtml over the result — the injected
    // <a> tags were themselves escaped, so every markdown link
    // rendered as literal HTML source text. Matching after escape
    // is safe: the URL substring can no longer contain quotes,
    // brackets or angle brackets, and the scheme test still works
    // verbatim on unescaped scheme characters.
    return escapeHtml(s)
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, function (m, txt, url) {
        // FL-11: the URL parser drops TAB/LF/CR anywhere and C0
        // controls + spaces at the ends, so "jav<TAB>ascript:" slipped
        // past the scheme test below as a "relative" link and became a
        // live javascript: href. Strip them all before the test and use
        // the same stripped value as the href.
        var clean = url.replace(/[\u0000-\u0020\u007F]+/g, "");
        // FL-4: allowlist, not blocklist. A markdown file is content
        // from anywhere (imports, the other device); only web and
        // mail links become clickable, every other scheme stays text.
        var sm = clean.match(/^([a-z][a-z0-9+.\-]*):/i);
        if (sm) {
          var scheme = sm[1].toLowerCase();
          if (scheme !== "http" && scheme !== "https" && scheme !== "mailto") {
            return txt;
          }
        }
        return '<a href="' + clean + '" target="_blank" rel="noopener noreferrer">' + txt + "</a>";
      })
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|\W)\*([^*]+)\*(?=\W|$)/g, "$1<em>$2</em>");
  }

  // "Open in Writer" (one app) / "Open with…" (several) in the preview.
  function injectOpenButton(path, name) {
    var acts = $("pv-actions"), apps = appsForFile(name);
    if (acts && pvSrc && pvSrc.buttons && !acts.dataset.hasSrc) {
      acts.dataset.hasSrc = "1";
      pvSrc.buttons(acts, path, name);
    }
    if (!pvDisk()) return;
    if (!acts || acts.dataset.hasOpen || !apps.length) return;
    acts.dataset.hasOpen = "1";
    var b = document.createElement("button");
    b.type = "button";
    b.className = "pv-btn";
    b.id = "pv-open";
    b.innerHTML = APP_SVG + "<span></span>";
    b.querySelector("span").textContent = apps.length === 1 ? tfmt("pv.openIn", { app: shellAppName(apps[0]) }) : t("pv.openWith");
    b.addEventListener("click", function () { closePreview(); openInApp(path, apps.length > 1); });
    acts.insertBefore(b, acts.firstChild);
  }

  // ---------- LIVE-TEXT: copy text from the picture ----------
  // ../ocrkit.js loads on the first press (never at boot), then the
  // engine (vendor/tesseract/) after the device's one yes.
  var ocrP = null, pvText = null;
  function ocrKit() {
    if (window.OrosOcr) return Promise.resolve(window.OrosOcr);
    if (ocrP) return ocrP;
    ocrP = new Promise(function (res, rej) {
      var sc = document.createElement("script");
      sc.src = "../ocrkit.js" + (SCRIPT_V ? "?v=" + encodeURIComponent(SCRIPT_V) : "");
      sc.onload = function () { window.OrosOcr ? res(window.OrosOcr) : rej(new Error("ocr")); };
      sc.onerror = function () { ocrP = null; sc.remove(); rej(new Error("ocr")); };
      document.head.appendChild(sc);
    });
    return ocrP;
  }
  function pvTextOff() {
    var c = pvText;
    pvText = null;
    if (c) c.close();
    var b = $("pv-text");
    if (b) b.classList.remove("on");
  }
  function injectTextButton(path, name) {
    var acts = $("pv-actions");
    if (!acts || acts.dataset.hasText) return;
    acts.dataset.hasText = "1";
    var b = document.createElement("button");
    b.type = "button";
    b.className = "pv-btn";
    b.id = "pv-text";
    b.title = t("pv.textTip");
    b.setAttribute("aria-label", t("pv.textTip"));
    b.innerHTML = LIVETEXT_SVG + "<span></span>";
    b.querySelector("span").textContent = t("pv.text");
    b.addEventListener("click", function () {
      if (pvText) { pvTextOff(); return; }
      var img = $("pv-body") && $("pv-body").querySelector("img.pv-img");
      if (!img || !img.getAttribute("src")) return;
      // OPEN-ALL V2: the picture on the stage, upright and whole
      var key = pic.view ? pic.path : path, title = pic.view ? baseName(pic.path) : name;
      if (pic.view) pic.view.reset();
      b.classList.add("on");
      ocrKit().then(function (K) {
        if (!pvOverlay || !img.isConnected) return null;
        return K.open({ el: img, key: key, title: title, onClose: function () { pvText = null; b.classList.remove("on"); } });
      }).then(function (c) { if (c) pvText = c; else b.classList.remove("on"); }, function () {
        b.classList.remove("on");
        transientNote(t("pv.textFail"));
      });
    });
    acts.appendChild(b);
  }

  function injectEditButton(path, name) {
    var acts = $("pv-actions");
    if (!acts || acts.dataset.hasEdit || !pvDisk()) return;
    acts.dataset.hasEdit = "1";
    var b = document.createElement("button");
    b.type = "button";
    b.className = "pv-btn";
    b.innerHTML = EDIT_SVG + "<span>" + escapeHtml(t("pv.edit")) + "</span>";
    b.addEventListener("click", function () { openQuickEdit(path, name); });
    acts.appendChild(b);
  }

  function injectMdToggle(path, name, rawSrc) {
    var acts = $("pv-actions");
    if (!acts || acts.dataset.hasMd) return;
    acts.dataset.hasMd = "1";
    var raw = false;
    var b = document.createElement("button");
    b.type = "button";
    b.className = "pv-btn";
    b.innerHTML = MD_SVG + "<span>" + escapeHtml(t("pv.editSource")) + "</span>";
    b.addEventListener("click", function () {
      raw = !raw;
      pvBodySet(raw ? "<pre>" + escapeHtml(rawSrc) + "</pre>"
                    : mdToHtml(rawSrc));
      b.querySelector("span").textContent =
        raw ? t("pv.previewMd") : t("pv.editSource");
    });
    acts.appendChild(b);
  }

  function openQuickEdit(path, name) {
    var b = $("pv-body");
    if (!b) return;
    b.innerHTML = "";

    var hint = document.createElement("div");
    hint.className = "pv-hint";
    hint.textContent = t("pv.editHint");

    var ta = document.createElement("textarea");
    ta.className = "pv-editor";
    ta.spellcheck = false;
    ta.value = t("status.loading");

    var isMd = (function () {
      var e = extOf(name);
      return e === "md" || e === "markdown";
    })();

    var rightPane = document.createElement("div");
    rightPane.className = "pv-md-pane";
    rightPane.innerHTML = "";

    function paintMd() {
      if (isMd) rightPane.innerHTML = mdToHtml(ta.value);
    }

    // FL-3: decode STRICTLY. readText() replaces every byte sequence
    // that is not UTF-8 with U+FFFD, and Save would then write those
    // replacement characters over the real file. A file that is not
    // UTF-8 text is not editable here. A UTF-8 BOM is remembered and
    // written back.
    var hadBom = false;
    FS().read(path).then(function (blob) {
      return blob.arrayBuffer();
    }).then(function (buf) {
      var bytes = new Uint8Array(buf);
      hadBom = bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF;
      var text;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); }
      catch (eDec) {
        b.innerHTML = "";
        var msg = document.createElement("div");
        msg.className = "pv-msg";
        msg.textContent = t("pv.notUtf8");
        b.appendChild(msg);
        return;
      }
      ta.value = text;
      paintMd();
    }).catch(function () {
      transientNote(t("toast.opFail"));
      closePreview(true);
    });
    ta.addEventListener("input", function () { pvDirty = true; paintMd(); });

    var row = document.createElement("div");
    row.className = "pv-save-row";
    var save = document.createElement("button");
    save.type = "button";
    save.className = "pv-btn primary";
    save.textContent = t("pv.save");
    save.addEventListener("click", function () {
      FS().writeText(path, (hadBom ? "\uFEFF" : "") + ta.value).then(function () {
        pvDirty = false;
        recentsTouch(path);
        transientNote(t("pv.saved"));
        forceStorageRecalc();
        markDirty();
        renderTextPreview(path);          // back to view mode
        $("pv-actions").dataset.hasEdit = "";   // allow Edit again
      }).catch(function () { transientNote(t("toast.opFail")); });
    });
    row.appendChild(save);

    var wrap = document.createElement("div");
    wrap.className = "pv-edit-wrap" + (isMd ? " split" : "");
    var left = document.createElement("div");
    left.className = "pv-edit-left";
    left.appendChild(ta);
    wrap.appendChild(left);
    if (isMd) wrap.appendChild(rightPane);

    b.appendChild(hint);
    b.appendChild(wrap);
    b.appendChild(row);
    setTimeout(function () { ta.focus(); }, 50);
  }

  // AI-MARK: a picture whose XMP (IPTC digital source type) or C2PA
  // manifest says an AI made or changed it gets a "Made with AI" label.
  function looksAI(bytes) {
    var needle = "rainedAlgorithmicMedia", n = needle.length;
    for (var i = 1; i + n <= bytes.length; i++) {
      if (bytes[i] !== 114) continue;
      var j = 1;
      while (j < n && bytes[i + j] === needle.charCodeAt(j)) j++;
      if (j === n && (bytes[i - 1] === 116 || bytes[i - 1] === 84)) return true;
    }
    return false;
  }
  function showAILabel(blob) {
    if (!blob || typeof blob.slice !== "function") return;
    blob.slice(0, 4 * 1024 * 1024).arrayBuffer().then(function (ab) {
      if (!looksAI(new Uint8Array(ab))) return;
      var meta = pvOverlay && pvOverlay.querySelector(".pv-meta");
      if (!meta || meta.querySelector(".pv-ai")) return;
      var tag = document.createElement("span");
      tag.className = "pv-ai";
      tag.textContent = t("pv.ai");
      tag.title = t("pv.aiTip");
      meta.appendChild(document.createTextNode(" · "));
      meta.appendChild(tag);
    }).catch(function () {});
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // ---------- 16c. Wave 3: Favourites, Recent, Trash, Grid, Select, ZIP ----------

  function displayPath(p) {
    if (!p || p === "/" || p === ROOT) return t("tree.root");
    return t("tree.root") + p.slice(ROOT.length);
  }

  function setEmptyText(key) {
    var em = $("empty");
    if (!em) return;
    var a = em.querySelector("span"), b = em.querySelector("small");
    if (a) a.textContent = t(key || "empty.title");
    if (b) b.textContent = key ? "" : t("empty.hint");
  }

  // Body classes + the Trash bar for the special views.
  function applyViewChrome() {
    document.body.classList.toggle("v-trash", view === "trash");
    document.body.classList.toggle("v-recent", view === "recent");
    document.body.classList.toggle("v-tag", view === "tag" || view === "smart");
    setEmptyText(view === "trash" ? "trash.empty" : view === "recent" ? "recent.empty" : view === "tag" ? "tag.empty" : view === "smart" ? "smart.empty" : null);
    if (view === "tag" || view === "smart") { var hs = $("empty") && $("empty").querySelector("small"); if (hs) hs.textContent = t(view === "tag" ? "tag.emptyHint" : "smart.emptyHint"); }
    var vb = ensureViewBar();
    if (vb) vb.hidden = view !== "trash";
  }

  function openView(kind) {
    leavePlaces(null);
    if (searchQuery !== null) {
      if (searchDebounce) { clearTimeout(searchDebounce); searchDebounce = null; }
      searchQuery = null; searchDir = null; search = null;
    }
    var si = $("search-input");
    if (si) si.value = "";
    view = kind;
    if (selectMode) setSelectMode(false);
    clearSelection();
    refresh();
  }

  // ===== Favourites: synced slice "files" (key oros-files-favs) =====
  // Pinned folders and files, per item with a time stamp and
  // tombstones (files-core.js mergeFavs), so two devices converge.
  var favs = CORE.normFavs(null);

  function syncApi() {
    try { return (window.parent && window.parent.orosSync) || null; } catch (e) { return null; }
  }
  function favLoad() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(FAVS_KEY)); } catch (e) { raw = null; }
    favs = CORE.normFavs(raw);
  }
  // R27: only a real change stamps, stores and marks sync dirty.
  function favCommit(next) {
    if (JSON.stringify(next) === JSON.stringify(favs)) return false;
    favs = next;
    try { localStorage.setItem(FAVS_KEY, JSON.stringify(favs)); }
    catch (e) { transientNote(t("toast.opFail")); }
    var api = syncApi();
    if (api && typeof api.markDirty === "function") api.markDirty();
    renderTree();
    return true;
  }
  function favToggle(path, dir) {
    var on = !CORE.favIs(favs, path);
    favCommit(CORE.favSet(favs, path, dir, on, Date.now()));
    transientNote(t(on ? "fav.added" : "fav.removed"));
    renderSelBar();
  }
  function favCarry(from, to) { favCommit(CORE.favMove(favs, from, to, Date.now())); expCommit(CORE.expMove(exps, from, to, Date.now())); docsCarry(from, to); photosCarry(from, to); tagsCarry(from, to); viewCarry(from, to); }
  function favDropPath(p) { favCommit(CORE.favDrop(favs, p, Date.now())); }

  function registerFavSync() {
    var api = syncApi();
    if (!api || typeof api.registerSlice !== "function") return;
    api.registerSlice("files", function () {
      return CORE.normFavs(favs);
    }, function (incoming) {
      // R6: a pull never marks dirty.
      var next = CORE.normFavs(incoming);
      if (JSON.stringify(next) === JSON.stringify(favs)) return;
      favs = next;
      try { localStorage.setItem(FAVS_KEY, JSON.stringify(favs)); } catch (e) {}
      renderTree();
    }, FAVS_KEY, CORE.mergeFavs);
  }

  // ===== Shown names of Drive folders (F2): synced slice "files-names" =====
  // A device folder or a folder it mirrors can carry a name of the
  // person's own (files-core.js nameSet); drive.js shows it. The real
  // folder is never renamed: orOS Drive finds it by that name.
  var names = CORE.normNames(null);
  function namesLoad() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(NAMES_KEY)); } catch (e) { raw = null; }
    names = CORE.normNames(raw);
  }
  function namesCommit(next) {
    if (JSON.stringify(next) === JSON.stringify(names)) return false;
    names = next;
    try { localStorage.setItem(NAMES_KEY, JSON.stringify(names)); }
    catch (e) { transientNote(t("toast.opFail")); }
    var api = syncApi();
    if (api && typeof api.markDirty === "function") api.markDirty();
    renderTree();
    refresh();
    return true;
  }
  function registerNamesSync() {
    var api = syncApi();
    if (!api || typeof api.registerSlice !== "function") return;
    api.registerSlice("files-names", function () {
      return CORE.normNames(names);
    }, function (incoming) {
      var next = CORE.normNames(incoming);          // R6: a pull never marks dirty
      if (JSON.stringify(next) === JSON.stringify(names)) return;
      names = next;
      try { localStorage.setItem(NAMES_KEY, JSON.stringify(names)); } catch (e) {}
      renderTree();
      refresh();
    }, NAMES_KEY, CORE.mergeNames);
  }

  // ===== Self-deleting files (STRICT-5): synced slice "files-exp" =====
  // A file may delete itself at a set time: here while Files is open
  // (every minute), by the shell while it is closed. Deleted for good
  // (no Trash); the disk sync carries the deletion to other devices.
  var exps = CORE.normExps(null), expBusy = false;
  function expLoad() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(EXPS_KEY)); } catch (e) { raw = null; }
    exps = CORE.normExps(raw);
  }
  function expCommit(next) {
    if (JSON.stringify(next) === JSON.stringify(exps)) return false;
    exps = next;
    try { localStorage.setItem(EXPS_KEY, JSON.stringify(exps)); } catch (e) { transientNote(t("toast.opFail")); }
    var api = syncApi();
    if (api && typeof api.markDirty === "function") api.markDirty();
    return true;
  }
  function registerExpSync() {
    var api = syncApi();
    if (!api || typeof api.registerSlice !== "function") return;
    api.registerSlice("files-exp", function () {
      return CORE.normExps(exps);
    }, function (incoming) {
      var next = CORE.normExps(incoming);
      if (JSON.stringify(next) === JSON.stringify(exps)) return;
      exps = next;
      try { localStorage.setItem(EXPS_KEY, JSON.stringify(exps)); } catch (e) {}
      expSweep();
      refresh();
    }, EXPS_KEY, CORE.mergeExps);
  }
  function expSweep() {
    if (expBusy || !isAvailable()) return;
    var due = CORE.expDue(exps, Date.now());
    if (!due.length) return;
    expBusy = true;
    var n = 0;
    due.reduce(function (ch, p) {
      return ch.then(function () {
        return FS().stat(p).then(function (st) {
          if (!st || st.dir) return null;
          return FS().rm(p).then(function () { n++; favDropPath(p); });
        }, function () { return null; });
      }).then(function () { expCommit(CORE.expSet(exps, p, 0, Date.now())); }, function () {});
    }, Promise.resolve()).then(function () {
      expBusy = false;
      if (n) { transientNote(n === 1 ? t("exp.gone1") : tfmt("exp.goneN", { n: n })); forceStorageRecalc(); markDirty(); refresh(); }
    });
  }
  function expDialog(p) {
    var old = document.getElementById("dlg-exp");
    if (old) old.remove();
    var dlg = document.createElement("dialog");
    dlg.id = "dlg-exp";
    var h = document.createElement("h3");
    h.textContent = t("exp.title");
    dlg.appendChild(h);
    var nm = document.createElement("p");
    nm.textContent = p.name;
    dlg.appendChild(nm);
    var hint = document.createElement("p");
    hint.className = "clean-note";
    hint.textContent = t("exp.hint");
    dlg.appendChild(hint);
    var HOUR = 3600000, cur = CORE.expOf(exps, p.path);
    var opts = [["1h", HOUR], ["1d", 24 * HOUR], ["7d", 7 * 24 * HOUR], ["30d", 30 * 24 * HOUR]];
    var box = document.createElement("div");
    box.className = "exp-opts";
    opts.forEach(function (o) {
      var b = document.createElement("button");
      b.type = "button";
      b.setAttribute("data-k", "exp-" + o[0]);
      b.textContent = t("exp.in." + o[0]);
      b.addEventListener("click", function () {
        expCommit(CORE.expSet(exps, p.path, Date.now() + o[1], Date.now()));
        transientNote(t("exp.set"));
        dlg.close(); dlg.remove(); refresh();
      });
      box.appendChild(b);
    });
    dlg.appendChild(box);
    var menu = document.createElement("menu");
    if (cur) {
      var keep = document.createElement("button");
      keep.type = "button";
      keep.setAttribute("data-k", "exp-off");
      keep.textContent = t("exp.keep");
      keep.addEventListener("click", function () {
        expCommit(CORE.expSet(exps, p.path, 0, Date.now()));
        transientNote(t("exp.off"));
        dlg.close(); dlg.remove(); refresh();
      });
      menu.appendChild(keep);
    }
    var sp = document.createElement("span");
    sp.className = "spacer";
    menu.appendChild(sp);
    var cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = t("dlg.cancel");
    cancel.addEventListener("click", function () { dlg.close(); dlg.remove(); });
    menu.appendChild(cancel);
    dlg.appendChild(menu);
    document.body.appendChild(dlg);
    dlg.showModal();
  }
  function expLeftText(e) {
    var ms = Math.max(0, e - Date.now()), H = 3600000;
    if (ms >= 24 * H) return tfmt("exp.left.d", { n: Math.floor(ms / (24 * H)) });
    if (ms >= H) return tfmt("exp.left.h", { n: Math.floor(ms / H) });
    return tfmt("exp.left.m", { n: Math.ceil(ms / 60000) });
  }

  // ===== Tree: Recent + Favourites on top, Trash under the disk =====
  function makeQuickSection() {
    var sec = document.createElement("div");
    sec.className = "quick";
    sec.appendChild(makeSpecialNode("recent", t("tree.recent"), CLOCK_SVG));
    var live = CORE.favLive(favs).slice().sort(function (a, b) {
      return baseName(a.p).toLowerCase().localeCompare(baseName(b.p).toLowerCase(), LOC);
    });
    if (live.length) {
      var h = document.createElement("div");
      h.className = "tsec";
      h.textContent = t("tree.favs");
      sec.appendChild(h);
      live.forEach(function (f) { sec.appendChild(makeFavNode(f)); });
    }
    var tg = tags(), tl = tg ? tg.list() : [];
    if (tl.length) {
      var th = document.createElement("div");
      th.className = "tsec";
      th.textContent = t("tree.tags");
      sec.appendChild(th);
      tl.forEach(function (x) { sec.appendChild(makeTagNode(x)); });
    }
    if (tg && tg.smartList) {
      var sh = document.createElement("div");
      sh.className = "tsec tsec-act";
      var sl = document.createElement("span");
      sl.textContent = t("tree.smart");
      sh.appendChild(sl);
      var add = document.createElement("button");
      add.type = "button";
      add.className = "tsec-add";
      add.title = t("smart.new");
      add.setAttribute("aria-label", add.title);
      add.innerHTML = PLUS_SVG;
      add.addEventListener("click", function (e) { e.stopPropagation(); smartNew(null); });
      sh.appendChild(add);
      sec.appendChild(sh);
      tg.smartList().forEach(function (x) { sec.appendChild(makeSmartNode(x)); });
    }
    return sec;
  }

  // One smart folder in the tree (a saved search, TAGS-1 wave T2).
  function makeSmartNode(x) {
    var node = document.createElement("div");
    node.className = "tnode tagn smartn" + (view === "smart" && smartView === x.id && !placeActive() ? " selected" : "");
    node.style.paddingLeft = "6px";
    node.tabIndex = 0;
    node.setAttribute("role", "button");
    var caret = document.createElement("span");
    caret.className = "caret empty";
    node.appendChild(caret);
    var g = document.createElement("span");
    g.className = "glyph";
    g.innerHTML = SMART_SVG;
    node.appendChild(g);
    var nm = document.createElement("span");
    nm.className = "tname";
    nm.textContent = x.n;
    node.appendChild(nm);
    var ed = document.createElement("button");
    ed.type = "button";
    ed.className = "fav-x tag-ed";
    ed.title = tags().t("sf.edit", { name: x.n });
    ed.setAttribute("aria-label", ed.title);
    ed.innerHTML = EDIT_SVG;
    ed.addEventListener("click", function (e) { e.stopPropagation(); smartEditRow(x); });
    node.appendChild(ed);
    function go() { closeTreeDrawer(); openSmartView(x.id); }
    node.addEventListener("click", go);
    node.addEventListener("contextmenu", function (e) { e.preventDefault(); smartEditRow(x); });
    node.addEventListener("keydown", function (e) {
      if (e.target !== node) return;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); }
    });
    return node;
  }

  // ===== Smart folder view: what fits the saved search right now =====
  var smartView = "";
  function smartNew(prefill) {
    loadDocs(function () {
      var tg = tags();
      if (!tg || !tg.smartEdit) { transientNote(t("toast.opFail")); return; }
      tg.smartEdit(prefill).then(function (r) { if (r && r.id) openSmartView(r.id); });
    });
  }
  function smartEditRow(x) {
    var tg = tags();
    if (!tg) return;
    tg.smartEdit({ id: x.id }).then(function (r) {
      if (r && r.id && view === "smart" && smartView === r.id) refresh();
    });
  }
  function openSmartView(id) {
    smartView = id;
    openView("smart");
  }
  function leaveSmartView() {
    smartView = "";
    view = "files";
    navigate(ROOT);
  }
  function smartViewName() {
    var tg = tags(), sf = tg && tg.smartFind ? tg.smartFind(smartView) : null;
    return sf ? sf.n : t("tree.smart");
  }
  function renderSmartView() {
    var token = ++renderToken;
    setStatusLoading();
    renderTree();
    renderCrumbs();
    updateActionButtons();
    hideRecents();
    var tg = tags();
    if (!tg || !tg.smartRun) { renderEntries([]); renderStatus(0); return; }
    var host = $("entries"), em = $("empty");
    host.innerHTML = "";
    if (em) em.hidden = true;
    var prog = document.createElement("li");
    prog.className = "search-progress";
    prog.textContent = tg.t("sf.looking", { n: 0 });
    host.appendChild(prog);
    tg.smartRun(smartView, function (n) {
      if (token === renderToken) prog.textContent = tg.t("sf.looking", { n: n });
    }).then(function (res) {
      if (token !== renderToken) return;
      var rows = applySort(res.items.map(function (e) {
        return { name: e.name, path: e.path, dir: e.dir, size: e.size, mtime: e.mtime, sub: displayPath(parentOf(e.path)) };
      }));
      lastEntries = rows;
      renderEntries(rows);
      if (res.capped) {
        var c = document.createElement("li");
        c.className = "search-progress";
        c.textContent = tg.t("sf.capped", { n: 20000 });
        host.appendChild(c);
      }
      renderStatus(rows.length);
    });
  }

  // One tag in the tree: every item with it, wherever it is. Right
  // click (or the pencil) renames it, colours it or deletes it.
  function makeTagNode(x) {
    var node = document.createElement("div");
    node.className = "tnode tagn" + (view === "tag" && tagView === x.id && !placeActive() ? " selected" : "");
    node.style.paddingLeft = "6px";
    node.tabIndex = 0;
    node.setAttribute("role", "button");
    var caret = document.createElement("span");
    caret.className = "caret empty";
    node.appendChild(caret);
    var g = document.createElement("span");
    g.className = "glyph";
    g.appendChild(tags().dot(x.c));
    node.appendChild(g);
    var nm = document.createElement("span");
    nm.className = "tname";
    nm.textContent = x.n;
    node.appendChild(nm);
    var cnt = document.createElement("span");
    cnt.className = "tcount";
    cnt.textContent = x.count ? String(x.count) : "";
    node.appendChild(cnt);
    var ed = document.createElement("button");
    ed.type = "button";
    ed.className = "fav-x tag-ed";
    ed.title = tags().t("tg.edit", { name: x.n });
    ed.setAttribute("aria-label", ed.title);
    ed.innerHTML = EDIT_SVG;
    ed.addEventListener("click", function (e) { e.stopPropagation(); tags().editTag(x.id); });
    node.appendChild(ed);
    function go() { closeTreeDrawer(); openTagView(x.id); }
    node.addEventListener("click", go);
    node.addEventListener("contextmenu", function (e) { e.preventDefault(); tags().editTag(x.id); });
    node.addEventListener("keydown", function (e) {
      if (e.target !== node) return;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); }
    });
    return node;
  }

  // ===== Tag view: every item with one tag (files/tags.js) =====
  var tagView = "";
  function openTagView(id) {
    tagView = id;
    openView("tag");
  }
  function tagViewName() {
    var tg = tags(), name = "";
    if (tg) tg.list().forEach(function (x) { if (x.id === tagView) name = x.n; });
    return name || t("tree.tags");
  }
  function renderTagView() {
    var token = ++renderToken;
    setStatusLoading();
    renderTree();
    renderCrumbs();
    updateActionButtons();
    hideRecents();
    var tg = tags();
    var paths = tg ? tg.pathsWith(tagView) : Promise.resolve([]);
    paths.then(function (list) {
      return Promise.all(list.map(function (p) {
        return FS().stat(p).then(function (st) {
          if (!st) return null;
          return {
            name: baseName(p), path: p, dir: !!st.dir,
            size: typeof st.size === "number" ? st.size : null,
            mtime: st.mtime || null,
            sub: displayPath(parentOf(p))
          };
        }, function () { return null; });
      }));
    }).then(function (rows) {
      if (token !== renderToken) return;
      rows = applySort(rows.filter(Boolean));
      lastEntries = rows;
      renderEntries(rows);
      renderStatus(rows.length);
    });
  }

  function makeSpecialNode(kind, label, svg, onGo) {
    var node = document.createElement("div");
    node.className = "tnode special" + (view === kind && !placeActive() ? " selected" : "");
    node.style.paddingLeft = "6px";
    node.tabIndex = 0;
    node.setAttribute("role", "button");
    node.dataset.view = kind;
    var caret = document.createElement("span");
    caret.className = "caret empty";
    node.appendChild(caret);
    var g = document.createElement("span");
    g.className = "glyph";
    g.innerHTML = svg;
    node.appendChild(g);
    var nm = document.createElement("span");
    nm.className = "tname";
    nm.textContent = label;
    node.appendChild(nm);
    function go() { closeTreeDrawer(); if (onGo) onGo(); else openView(kind); }
    node.addEventListener("click", go);
    node.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); }
    });
    if (kind === "trash") {
      // Rows dragged onto the Trash go there (no question: it can be undone).
      node.addEventListener("dragover", function (e) {
        if (!draggingEntryPath) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        node.classList.add("drop-target");
      });
      node.addEventListener("dragleave", function () { node.classList.remove("drop-target"); });
      node.addEventListener("drop", function (e) {
        e.preventDefault();
        node.classList.remove("drop-target");
        if (!draggingEntryPath) return;
        draggingEntryPath = null;
        performDelete(selectionPaths());
      });
    }
    return node;
  }

  function makeFavNode(f) {
    var node = document.createElement("div");
    node.className = "tnode fav" + (f.dir && view === "files" && cwd === f.p && !placeActive() ? " selected" : "");
    node.style.paddingLeft = "6px";
    node.tabIndex = 0;
    node.setAttribute("role", "button");
    node.title = displayPath(f.p);
    var caret = document.createElement("span");
    caret.className = "caret empty";
    node.appendChild(caret);
    var g = document.createElement("span");
    g.className = "glyph";
    g.innerHTML = f.dir ? FOLDER_SVG : FILE_SVG;
    node.appendChild(g);
    var nm = document.createElement("span");
    nm.className = "tname";
    nm.textContent = baseName(f.p);
    node.appendChild(nm);
    var x = document.createElement("button");
    x.type = "button";
    x.className = "fav-x";
    x.title = t("fav.remove");
    x.setAttribute("aria-label", t("fav.remove") + ": " + baseName(f.p));
    x.innerHTML = STAR_FILLED_SVG;
    x.addEventListener("click", function (e) {
      e.stopPropagation();
      favToggle(f.p, f.dir);
    });
    node.appendChild(x);
    FS().stat(f.p).catch(function () { node.classList.add("missing"); });
    function go() {
      FS().stat(f.p).then(function (st) {
        closeTreeDrawer();
        if (st && st.dir) navigate(f.p);
        else openFileAt(f.p);
      }, function () { transientNote(t("fav.missing")); });
    }
    node.addEventListener("click", go);
    node.addEventListener("keydown", function (e) {
      if (e.target !== node) return;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); }
    });
    return node;
  }

  // ===== Recent view (device-local journal, newest first) =====
  function renderRecentView() {
    var token = ++renderToken;
    setStatusLoading();
    renderTree();
    renderCrumbs();
    updateActionButtons();
    hideRecents();
    recentsPruneExisting().then(function () {
      return Promise.all(recentsRead().map(function (e) {
        return FS().stat(e.p).then(function (st) {
          return {
            name: baseName(e.p), path: e.p, dir: !!(st && st.dir),
            size: st && typeof st.size === "number" ? st.size : null,
            mtime: st && st.mtime ? st.mtime : null,
            sub: displayPath(parentOf(e.p)) + " · " + humanWhen(e.at)
          };
        }, function () { return null; });
      }));
    }).then(function (rows) {
      if (token !== renderToken) return;
      rows = rows.filter(Boolean);
      lastEntries = rows;
      renderEntries(rows);
      renderStatus(rows.length);
    });
  }

  // ===== Trash =====
  // Files' Delete moves an item to /internal/.trash/<id>/<name> and
  // writes /internal/.trash/<id>.json (files-core.js). Both are plain
  // disk changes, so Vault Drive carries them to the other devices:
  // there the item disappears from its folder and shows in their
  // Trash; Restore moves it back the same way.
  var trashRows = {};          // shown item path → { id, meta, item }

  function moveToTrash(path) {
    var fs = FS(), now = Date.now();
    var id = CORE.trashId(now, Math.random().toString(36).slice(2, 10));
    return fs.stat(path).then(function (st) {
      var meta = CORE.makeMeta(path, !!(st && st.dir), now);
      // The record first: when the move fails it is taken back.
      return fs.writeText(CORE.trashMetaPath(id), JSON.stringify(meta)).then(function () {
        return fs.mv(path, CORE.trashItemDir(id) + "/" + baseName(path));
      }).then(function (r) {
        expCommit(CORE.expMove(exps, path, CORE.trashItemDir(id) + "/" + baseName(path), Date.now()));   // it still deletes itself in the Trash
        tagsCarry(path, CORE.trashItemDir(id) + "/" + baseName(path));                                    // and keeps its tags for a restore
        return id;
      }).catch(function (e) {
        return fs.rm(CORE.trashMetaPath(id)).catch(function () {}).then(function () { throw e; });
      });
    });
  }

  function trashLoad() {
    return FS().ls(TRASH).catch(function () { return []; }).then(function (list) {
      var l = CORE.trashListing(list);
      return Promise.all(l.ids.map(function (id) {
        var metaP = l.metas[id]
          ? FS().readText(CORE.trashMetaPath(id)).then(function (txt) { return JSON.parse(txt); }).catch(function () { return null; })
          : Promise.resolve(null);
        var itemP = FS().ls(CORE.trashItemDir(id)).catch(function () { return []; });
        return Promise.all([metaP, itemP]).then(function (r) {
          var meta = CORE.normMeta(r[0], id);
          var items = r[1] || [], item = null;
          for (var i = 0; i < items.length; i++) if (items[i].name === meta.name) item = items[i];
          if (!item && items.length) item = items[0];
          return { id: id, meta: meta, item: item, hasMeta: !!(l.metas[id] && r[0]) };
        });
      }));
    });
  }

  // Load the Trash and remove what is older than 30 days, and the
  // empty folders a restore or a removal on another device leaves
  // behind (Vault Drive syncs files, not empty folders).
  function trashSweepLoad() {
    var now = Date.now();
    return trashLoad().then(function (recs) {
      var keep = [], chain = Promise.resolve();
      recs.forEach(function (r) {
        if (CORE.expired(r.meta.at, now) || (!r.item && !r.hasMeta)) {
          chain = chain.then(function () { return trashDiscard(r.id); });
        } else keep.push(r);
      });
      return chain.then(function () {
        try { localStorage.setItem(SWEEP_KEY, String(now)); } catch (e) {}
        return keep;
      });
    });
  }
  function trashSweepMaybe() {
    var last = 0;
    try { last = Number(localStorage.getItem(SWEEP_KEY)) || 0; } catch (e) {}
    if (Date.now() - last < 12 * 3600000) return;
    trashSweepLoad().then(function () {}, function () {});
  }

  // Whatever is left of one record: its folder and its .json.
  function trashDiscard(id) {
    tagsDrop(CORE.trashItemDir(id));
    return FS().rm(CORE.trashItemDir(id)).catch(function () {}).then(function () {
      return FS().rm(CORE.trashMetaPath(id)).catch(function () {});
    });
  }

  function renderTrashView() {
    var token = ++renderToken;
    setStatusLoading();
    renderTree();
    renderCrumbs();
    updateActionButtons();
    hideRecents();
    trashSweepLoad().then(function (recs) {
      if (token !== renderToken) return null;
      trashRows = {};
      var rows = recs.map(function (rec) {
        var name = rec.item ? rec.item.name : (rec.meta.name || rec.id);
        var path = CORE.trashItemDir(rec.id) + "/" + name;
        trashRows[path] = rec;
        return {
          name: name, path: path,
          dir: rec.item ? !!rec.item.dir : rec.meta.dir,
          mtime: rec.meta.at || null, keepDate: true,
          sub: rec.meta.path ? tfmt("trash.from", { path: displayPath(parentOf(rec.meta.path)) }) : t("trash.unknown"),
          missing: !rec.item && !rec.meta.dir, size: null
        };
      });
      return Promise.all(rows.map(function (r) {
        if (r.dir || r.missing) return null;
        return FS().stat(r.path).then(function (st) {
          r.size = st && typeof st.size === "number" ? st.size : null;
        }, function () {});
      })).then(function () {
        if (token !== renderToken) return;
        rows.sort(function (a, b) { return (b.mtime || 0) - (a.mtime || 0); });
        lastEntries = rows;
        renderEntries(rows);
        renderStatus(rows.length);
        var eb = $("vb-empty");
        if (eb) eb.disabled = rows.length === 0;
      });
    }).catch(function () {
      if (token !== renderToken) return;
      lastEntries = [];
      renderEntries([]);
      showDiskDown();
    });
  }

  function trashRestore(paths) {
    var done = 0, fail = 0, notHere = 0, lastName = null, renamed = false;
    var chain = Promise.resolve();
    paths.forEach(function (p) {
      var rec = trashRows[p];
      if (!rec) return;
      // A file that has not arrived yet cannot come back; an empty
      // folder never travels, so it is simply made again.
      if (!rec.item && !rec.meta.dir) { notHere++; return; }
      var item = rec.item || { name: rec.meta.name || "folder", dir: true, made: true };
      chain = chain.then(function () {
        var parent = CORE.restoreParent(rec.meta);
        var ready = parent === ROOT ? Promise.resolve()
          : FS().mkdir(parent).catch(function () { parent = ROOT; });
        return ready.then(function () {
          return fsList(parent, true).catch(function () { return []; });
        }).then(function (list) {
          var names = list.map(function (e) { return e.name; });
          var name = uniqueName(item.name, names);
          if (parent === ROOT && HIDDEN_ROOT.indexOf(name) !== -1) name = uniqueName("_" + name.slice(1), names);
          var op = item.made ? FS().mkdir(join(parent, name)) : FS().mv(p, join(parent, name));
          return op.then(function () {
            if (!item.made) tagsCarry(p, join(parent, name));
            done++;
            lastName = name;
            renamed = renamed || name !== item.name;
            if (!item.dir) recentsTouch(join(parent, name));
            return trashDiscard(rec.id);
          });
        }).catch(function () { fail++; });
      });
    });
    return chain.then(function () {
      if (notHere) transientNote(t("trash.notHere"));
      if (fail) transientNote(t("toast.opFail"));
      if (done === 1) transientNote(renamed ? tfmt("trash.restoredAs", { name: lastName }) : t("trash.restored"));
      else if (done > 1) transientNote(tfmt("trash.restoredMulti", { n: done }));
      clearSelection();
      if (done) markDirty();
      refresh();
    });
  }

  function trashForever(paths) {
    var n = 0, chain = Promise.resolve();
    paths.forEach(function (p) {
      var rec = trashRows[p];
      if (!rec) return;
      chain = chain.then(function () { return trashDiscard(rec.id).then(function () { n++; }); });
    });
    return chain.then(function () {
      transientNote(n === 1 ? t("trash.gone") : tfmt("trash.goneMulti", { n: n }));
      clearSelection();
      forceStorageRecalc();
      markDirty();
      refresh();
    });
  }

  function emptyTrash() {
    FS().rm(TRASH).catch(function (e) {
      if (!e || e.code !== "ENOENT") throw e;
    }).then(function () {
      transientNote(t("trash.emptied"));
    }, function () {
      transientNote(t("toast.opFail"));
    }).then(function () {
      clearSelection();
      forceStorageRecalc();
      markDirty();
      refresh();
    });
  }

  function ensureViewBar() {
    var vb = $("view-bar");
    if (vb) return vb;
    var wrap = $("list-wrap");
    if (!wrap) return null;
    vb = document.createElement("div");
    vb.id = "view-bar";
    vb.className = "view-bar";
    vb.hidden = true;
    var note = document.createElement("span");
    note.className = "vb-note";
    note.textContent = t("trash.note");
    var b = document.createElement("button");
    b.type = "button";
    b.id = "vb-empty";
    b.className = "vb-btn danger";
    b.textContent = t("trash.emptyAll");
    b.addEventListener("click", function () { openDeleteDialog("empty"); });
    vb.appendChild(note);
    vb.appendChild(b);
    wrap.insertBefore(vb, wrap.firstChild);
    return vb;
  }

  // ===== Grid view thumbnails (memory only, this session) =====
  var thumbCache = {}, thumbKeys = [], THUMB_KEEP = 150, THUMB_PX = 192;
  var thumbQueue = [], thumbRunning = 0, thumbObs = null, thumbGen = 0;

  function thumbReset() {
    thumbGen++;
    thumbQueue = [];
    if (thumbObs) { thumbObs.disconnect(); thumbObs = null; }
  }

  function thumbWatch(li, path, name) {
    if (!CORE.thumbKind(name, null)) return;
    var box = document.createElement("span");
    box.className = "thumb";
    li.insertBefore(box, li.querySelector(".ename"));
    li._thumb = { path: path, name: name, box: box, gen: thumbGen };
    if (typeof IntersectionObserver !== "function") { thumbEnqueue(li); return; }
    if (!thumbObs) {
      thumbObs = new IntersectionObserver(function (list) {
        list.forEach(function (en) {
          if (!en.isIntersecting) return;
          if (thumbObs) thumbObs.unobserve(en.target);
          thumbEnqueue(en.target);
        });
      }, { root: $("entries"), rootMargin: "200px" });
    }
    thumbObs.observe(li);
  }

  function thumbEnqueue(li) {
    thumbQueue.push(li);
    thumbPump();
  }

  function thumbPump() {
    while (thumbRunning < 2 && thumbQueue.length) {
      var li = thumbQueue.shift();
      var job = li._thumb;
      if (!job || job.gen !== thumbGen || !li.isConnected) continue;
      thumbRunning++;
      (function (li, job) {
        makeThumb(job.path, job.name).then(function (url) {
          if (!url || job.gen !== thumbGen || !li.isConnected) return;
          var img = document.createElement("img");
          img.alt = "";
          img.src = url;
          job.box.appendChild(img);
          li.classList.add("has-thumb");
        }, function () {}).then(function () {
          thumbRunning--;
          thumbPump();
        });
      })(li, job);
    }
  }

  function makeThumb(path, name) {
    return FS().stat(path).then(function (st) {
      var size = st && typeof st.size === "number" ? st.size : 0;
      var kind = CORE.thumbKind(name, size);
      if (!kind) return null;
      var key = path + "|" + (st.mtime || "") + "|" + size;
      if (Object.prototype.hasOwnProperty.call(thumbCache, key)) return thumbCache[key];
      return FS().read(path).then(function (blob) {
        return kind === "pdf" ? pdfThumb(blob) : imageThumb(blob);
      }).then(canvasUrl).then(function (url) {
        if (!url) return null;
        thumbCache[key] = url;
        thumbKeys.push(key);
        while (thumbKeys.length > THUMB_KEEP) {
          var old = thumbKeys.shift();
          try { URL.revokeObjectURL(thumbCache[old]); } catch (e) {}
          delete thumbCache[old];
        }
        return url;
      });
    });
  }

  function drawThumb(src, w, h) {
    var sc = Math.min(1, THUMB_PX / Math.max(1, w, h));
    var c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * sc));
    c.height = Math.max(1, Math.round(h * sc));
    c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
    return c;
  }

  function imageThumb(blob) {
    function viaImg() {
      return new Promise(function (res, rej) {
        var url = URL.createObjectURL(blob);
        var img = new Image();
        img.onload = function () {
          try { res(drawThumb(img, img.naturalWidth, img.naturalHeight)); } catch (e) { rej(e); }
          URL.revokeObjectURL(url);
        };
        img.onerror = function () { URL.revokeObjectURL(url); rej(new Error("img")); };
        img.src = url;
      });
    }
    if (typeof createImageBitmap !== "function") return viaImg();
    return createImageBitmap(blob).then(function (bmp) {
      var c = drawThumb(bmp, bmp.width, bmp.height);
      try { bmp.close(); } catch (e) {}
      return c;
    }, viaImg);
  }

  function pdfThumb(blob) {
    return blob.arrayBuffer().then(function (buf) {
      return pdfOpen(new Uint8Array(buf));
    }).then(function (pdf) {
      return pdf.getPage(1).then(function (page) {
        var v1 = page.getViewport({ scale: 1 });
        var vp = page.getViewport({ scale: THUMB_PX / Math.max(1, v1.width, v1.height) });
        var c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(vp.width));
        c.height = Math.max(1, Math.round(vp.height));
        return page.render({ canvasContext: c.getContext("2d"), viewport: vp, background: "#ffffff" }).promise
          .then(function () { return c; });
      }).then(function (c) { try { pdf.destroy(); } catch (e) {} return c; },
        function (e) { try { pdf.destroy(); } catch (e2) {} throw e; });
    });
  }

  function canvasUrl(c) {
    return new Promise(function (res) {
      try {
        c.toBlob(function (b) { res(b ? URL.createObjectURL(b) : null); }, "image/webp", 0.82);
      } catch (e) { res(null); }
    });
  }

  // PDF.js (vendor/pdfjs, Apache-2.0), loaded on first use; eval and
  // XFA off: a PDF's scripts and forms never run.
  var PDF_LIB = "../vendor/pdfjs/pdf.min.js", PDF_WORKER = "../vendor/pdfjs/pdf.worker.min.js";
  var pdfLibP = null;
  function pdfLib() {
    if (window.pdfjsLib) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
      return Promise.resolve(window.pdfjsLib);
    }
    if (pdfLibP) return pdfLibP;
    pdfLibP = new Promise(function (res, rej) {
      var sc = document.createElement("script");
      sc.type = "module";
      sc.src = PDF_LIB;
      sc.onload = function () {
        if (window.pdfjsLib) { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER; res(window.pdfjsLib); }
        else rej(new Error("pdfjs"));
      };
      sc.onerror = function () { rej(new Error("pdfjs")); };
      document.head.appendChild(sc);
    });
    pdfLibP.catch(function () { pdfLibP = null; });
    return pdfLibP;
  }
  function pdfOpen(bytes) {
    return pdfLib().then(function (lib) {
      return lib.getDocument({ data: bytes, isEvalSupported: false, enableXfa: false,
                               disableAutoFetch: true, disableStream: true, stopAtErrors: false }).promise;
    });
  }

  function setLayout(layout) {
    prefs.layout = layout === "grid" || layout === "columns" ? layout : "list";
    viewKeep();
    savePrefs();
    paintToggles();
    if (searchQuery === null) refresh();
  }
  // The view button and its key go list → grid → columns → list; a
  // narrow screen (no room for columns) skips the columns.
  function nextLayout() {
    if (prefs.layout === "list") return "grid";
    if (prefs.layout === "grid") return wideScreen(COLS_MIN) ? "columns" : "list";
    return "list";
  }

  // ---------- P14 F-C1 Columns view ----------
  // A third view (Chris 2026-12-22, P14): the folders above the open one
  // stand in columns to its left, the open folder is the working
  // column (the normal list, with every key, menu and drag), and the
  // last column shows what is picked there: the contents of a folder, or a
  // picture, first page, first lines, size and tags. A click in
  // a column on the left opens that folder with the item picked; ← and
  // → move between the columns, ↑ ↓ inside one. Under COLS_MIN px it is
  // the List (one folder at a time, Up goes back). Kept per device and
  // per folder like List and Grid (L8); no data format change.
  var COLS_MIN = 600, COLS_ROWS = 200, colsToken = 0, colsPvToken = 0, colsPvUrl = null, colsPvTimer = null;
  var colsPick = null;   // { path, first } to pick after the next listing
  function colsOn() {
    return prefs.layout === "columns" && view === "files" && searchQuery === null && wideScreen(COLS_MIN);
  }
  function colsHost() {
    var host = $("cols");
    if (host) return host;
    var wrap = $("list-wrap"), ul = $("entries");
    if (!wrap || !ul) return null;
    host = document.createElement("div");
    host.id = "cols";
    wrap.insertBefore(host, ul);
    host.appendChild(ul);
    if ($("empty")) host.appendChild($("empty"));
    return host;
  }
  // The folders from the top down to the parent of the open folder.
  function colsChain(dir) {
    var out = [];
    if (!dir || dir === ROOT || dir.indexOf(ROOT + "/") !== 0) return out;
    var p = ROOT;
    dir.slice(ROOT.length + 1).split("/").slice(0, -1).forEach(function (part) {
      out.push(p);
      p = p + "/" + part;
    });
    out.push(p);
    return out;
  }
  // Open dir and pick an item there (or the first one) once it is listed.
  function colsGo(dir, pick, first) {
    colsPick = { path: pick || "", first: !!first };
    if (dir === cwd && view === "files") { colsApplyPick(lastEntries); paintSelection(); updateActionButtons(); colsFocus(); return; }
    navigate(dir);
  }
  function colsApplyPick(entries) {
    var pk = colsPick;
    if (!pk) return;
    var want = pk.path;
    if (!want && pk.first && entries.length) want = entryPath(entries[0]);
    if (!want) return;
    for (var i = 0; i < entries.length; i++) {
      if (entryPath(entries[i]) === want) {
        selectedPaths = {};
        selectedPaths[want] = true;
        anchorIndex = i;
        return;
      }
    }
  }
  function colsFocus() {
    var pk = colsPick;
    colsPick = null;
    if (!pk) return;
    var row = null, rows = kbRows();
    for (var i = 0; i < rows.length; i++) if (selectedPaths[rows[i].dataset.path]) { row = rows[i]; break; }
    if (!row) return;
    try { row.focus({ preventScroll: true }); row.scrollIntoView({ block: "nearest" }); } catch (x) {}
  }
  // ← → in the columns: out to the parent (the open folder picked), in
  // to the picked folder (its first item picked).
  function colsStep(right) {
    if (right) {
      var prim = selectionPrimary();
      if (prim && prim.dir && selectionCount() === 1) colsGo(prim.path, "", true);
      return;
    }
    if (cwd !== ROOT) colsGo(parentOf(cwd) === "/" ? ROOT : parentOf(cwd), cwd);
  }
  function colsRows(path) {
    return listView(path).then(function (list) {
      return applySort(list.filter(function (e) {
        return !(path === ROOT && HIDDEN_ROOT.indexOf(e.name) !== -1) && (prefs.hidden || !CORE.isHiddenName(e.name));
      }));
    });
  }
  function colsRow(e, p, on, onClick) {
    var li = document.createElement("li");
    li.className = "mrow" + (e.dir ? " dir" : "") + (e.cloud ? " cloud" : "") + (on ? " on" : "");
    li.dataset.path = p;
    li.title = e.name;
    li.appendChild(paneIcon(e.dir));
    var n = document.createElement("span");
    n.className = "mname";
    n.textContent = e.disp || e.name;
    li.appendChild(n);
    if (e.dir) {
      var ch = document.createElement("span");
      ch.className = "mchev";
      ch.setAttribute("aria-hidden", "true");
      ch.textContent = "\u203a";
      li.appendChild(ch);
    }
    li.addEventListener("click", function (ev) { ev.stopPropagation(); onClick(); });
    return li;
  }
  // The columns to the left of the open folder (after every listing).
  function colsPaint() {
    var on = colsOn();
    document.body.classList.toggle("cols-mode", on);
    var host = on ? colsHost() : $("cols");
    if (!host) return;
    var old = host.querySelectorAll(".mcol");
    for (var i = 0; i < old.length; i++) old[i].remove();
    if (!on) { colsPvClear(); return; }
    var tok = ++colsToken, chain = colsChain(cwd), ul = $("entries");
    chain.forEach(function (dir, i) {
      var col = document.createElement("div");
      col.className = "mcol";
      col.dataset.path = dir;
      col.setAttribute("role", "group");
      col.setAttribute("aria-label", folderLabel(dir));
      var list = document.createElement("ul");
      col.appendChild(list);
      host.insertBefore(col, ul);
      var onPath = i + 1 < chain.length ? chain[i + 1] : cwd;
      colsRows(dir).then(function (rows) {
        if (tok !== colsToken) return;
        rows.slice(0, COLS_ROWS).forEach(function (e) {
          var p = join(dir, e.name);
          list.appendChild(colsRow(e, p, p === onPath, function () { colsGo(dir, p); }));
        });
        var cur = list.querySelector(".mrow.on");
        if (cur) try { cur.scrollIntoView({ block: "nearest" }); } catch (x) {}
      }, function () {});
    });
    colsPreviewSoon();
    setTimeout(function () { if (tok === colsToken) host.scrollLeft = host.scrollWidth; }, 0);
  }
  function colsPreviewSoon() {
    if (!document.body.classList.contains("cols-mode")) return;
    clearTimeout(colsPvTimer);
    colsPvTimer = setTimeout(colsPreview, 80);
  }
  function colsPvClear() {
    var pv = $("cols-pv");
    if (pv) pv.remove();
    if (colsPvUrl) { try { URL.revokeObjectURL(colsPvUrl); } catch (x) {} colsPvUrl = null; }
  }
  // The last column: the contents of the picked folder, or the picked file.
  function colsPreview() {
    if (!colsOn()) return;
    var host = colsHost();
    if (!host) return;
    var tok = ++colsPvToken;
    if (colsPvUrl) { try { URL.revokeObjectURL(colsPvUrl); } catch (x) {} colsPvUrl = null; }
    var pv = $("cols-pv");
    if (!pv) {
      pv = document.createElement("div");
      pv.id = "cols-pv";
      pv.className = "mcol-pv";
      host.appendChild(pv);
    }
    pv.textContent = "";
    var n = selectionCount();
    var tg = n === 1 ? infoTarget() : null;
    if (n > 1) { colsNote(pv, tfmt("info.many", { n: n })); return; }
    if (!tg || !tg.e || tg.here) { colsNote(pv, t("cols.pick")); return; }
    var e = tg.e, path = tg.path;
    if (e.dir) {
      pv.classList.add("dir");
      var list = document.createElement("ul");
      pv.appendChild(list);
      colsRows(path).then(function (rows) {
        if (tok !== colsPvToken) return;
        if (!rows.length) { colsNote(pv, t("empty.title")); return; }
        rows.slice(0, COLS_ROWS).forEach(function (x) {
          var p = join(path, x.name);
          list.appendChild(colsRow(x, p, false, function () { colsGo(path, p); }));
        });
        if (rows.length > COLS_ROWS) colsNote(pv, tfmt("cols.more", { n: rows.length - COLS_ROWS }));
      }, function () { if (tok === colsPvToken) colsNote(pv, t("empty.title")); });
      return;
    }
    pv.classList.remove("dir");
    var box = document.createElement("div");
    box.className = "mpv-box";
    pv.appendChild(box);
    var h = document.createElement("h3");
    h.className = "mpv-name";
    h.textContent = e.disp || e.name;
    pv.appendChild(h);
    var dl = document.createElement("dl");
    dl.className = "info-list";
    pv.appendChild(dl);
    var ext = CORE.extOf(e.name);
    infoRow(dl, t("info.kind"), ext ? tfmt("info.fileKind", { ext: ext.toUpperCase() }) : t("info.file"));
    var sizeDd = infoRow(dl, t("info.size"), typeof e.size === "number" ? fmtKB(e.size) : "");
    var mdd = infoRow(dl, t("info.modified"), e.mtime ? new Date(e.mtime).toLocaleString(LOC) : "");
    var tgs = [];
    try { var tm = tags(); tgs = tm && tm.tagsFor ? tm.tagsFor(path).map(function (x2) { return x2.n; }) : []; } catch (x3) { tgs = []; }
    if (tgs.length) infoRow(dl, t("info.tags"), tgs.join(", "));
    var open = document.createElement("button");
    open.type = "button";
    open.className = "mpv-open";
    open.textContent = t("kb.open");
    open.addEventListener("click", function (ev) { ev.stopPropagation(); activateEntry(e, path); });
    pv.appendChild(open);
    if (e.cloud) { colsNote(box, t("info.cloud")); return; }
    var kind = CORE.thumbKind ? CORE.thumbKind(e.name) : "";
    var st = e.mtime && typeof e.size === "number" ? Promise.resolve({ size: e.size, mtime: e.mtime }) : FS().stat(path).catch(function () { return null; });
    st.then(function (info) {
      if (tok !== colsPvToken) return;
      var size = info && typeof info.size === "number" ? info.size : (e.size || 0);
      if (info && !e.mtime && info.mtime) mdd.textContent = new Date(info.mtime).toLocaleString(LOC);
      if (info && typeof e.size !== "number" && typeof info.size === "number") sizeDd.textContent = fmtKB(info.size);
      if (kind === "image" && size <= 8 * 1024 * 1024) {
        return FS().read(path).then(function (blob) {
          if (tok !== colsPvToken || !blob) return;
          colsPvUrl = URL.createObjectURL(blob);
          var img = document.createElement("img");
          img.alt = "";
          img.src = colsPvUrl;
          box.appendChild(img);
        });
      }
      if (kind === "pdf" || kind === "image") {
        return makeThumb(path, e.name).then(function (url) {
          if (tok !== colsPvToken || !url) return;
          var img = document.createElement("img");
          img.alt = "";
          img.src = url;        // thumbCache owns it
          box.appendChild(img);
        });
      }
      if (isTextExt(e.name) && size <= 16 * 1024 * 1024) {
        return FS().read(path).then(function (blob) {
          return blob ? blob.slice(0, 4096).text() : "";
        }).then(function (txt) {
          if (tok !== colsPvToken) return;
          var pre = document.createElement("pre");
          pre.className = "mpv-text";
          pre.textContent = String(txt || "").slice(0, 3000);
          box.appendChild(pre);
        });
      }
      colsNote(box, t("cols.noPv"));
    }).catch(function () {});
  }
  // P14 F-C2: Ctrl+L (or the key the person set) turns the path into a field:
  // type a folder ("Drive/ckDesktop/Music", "/" for the top), Enter
  // opens it, Esc puts the path back. Nothing is made: a folder that is
  // not there says so.
  function pathEdit() {
    var host = $("crumbs");
    if (!host || host.querySelector(".path-edit")) return;
    var inp = document.createElement("input");
    inp.type = "text";
    inp.className = "path-edit";
    inp.spellcheck = false;
    inp.autocomplete = "off";
    inp.setAttribute("aria-label", t("path.label"));
    inp.value = view === "files" ? (cwd === ROOT ? "/" : cwd.slice(ROOT.length)) : "/";
    host.textContent = "";
    host.appendChild(inp);
    var done = false;
    function back() { if (done) return; done = true; renderCrumbs(); }
    inp.addEventListener("keydown", function (ev) {
      ev.stopPropagation();
      if (ev.key === "Escape") { ev.preventDefault(); back(); return; }
      if (ev.key !== "Enter") return;
      ev.preventDefault();
      var want = pathFromText(inp.value);
      if (!want) { transientNote(tfmt("path.missing", { p: inp.value })); return; }
      listView(want).then(function () {
        done = true;
        navigate(want);
      }, function () { transientNote(tfmt("path.missing", { p: inp.value })); });
    });
    inp.addEventListener("blur", function () { setTimeout(back, 150); });
    inp.focus();
    try { inp.select(); } catch (x) {}
  }
  // A typed path → a disk path under ROOT, or "" (.. and . resolved,
  // never above the top).
  function pathFromText(txt) {
    var s0 = String(txt || "").trim().replace(/\\/g, "/");
    if (s0.indexOf(ROOT + "/") === 0 || s0 === ROOT) s0 = s0.slice(ROOT.length);
    var out = [];
    s0.split("/").forEach(function (part) {
      part = part.trim();
      if (!part || part === ".") return;
      if (part === "..") { out.pop(); return; }
      out.push(part);
    });
    if (out.some(function (x) { return x.length > 255; })) return "";
    return out.length ? ROOT + "/" + out.join("/") : ROOT;
  }
  var colsWide = null;
  window.addEventListener("resize", function () {
    if (!prefs || prefs.layout !== "columns") return;
    var w = wideScreen(COLS_MIN);
    if (colsWide === null) colsWide = w;
    if (w === colsWide) return;
    colsWide = w;
    paintToggles();
    refresh();
  });
  function colsNote(host, text) {
    var p = document.createElement("p");
    p.className = "mpv-note";
    p.textContent = text;
    host.appendChild(p);
  }

  // ===== Select mode (touch screens, any screen) =====
  var swallowClick = false, lastPointerTouch = false;
  document.addEventListener("pointerdown", function (e) {
    lastPointerTouch = e.pointerType === "touch" || e.pointerType === "pen";
    swallowClick = false;
  }, true);

  // A finger held on a row for half a second: Select mode with it.
  function attachLongPress(li, path) {
    var timer = null, x0 = 0, y0 = 0;
    function cancel() { if (timer) { clearTimeout(timer); timer = null; } }
    li.addEventListener("pointerdown", function (e) {
      if (e.pointerType !== "touch") return;
      x0 = e.clientX; y0 = e.clientY;
      cancel();
      timer = setTimeout(function () {
        timer = null;
        swallowClick = true;
        if (!selectMode) { clearSelection(); setSelectMode(true); }
        selectedPaths[path] = true;
        paintSelection();
        updateActionButtons();
        try { if (navigator.vibrate) navigator.vibrate(15); } catch (e2) {}
      }, 500);
    });
    li.addEventListener("pointermove", function (e) {
      if (timer && (Math.abs(e.clientX - x0) > 10 || Math.abs(e.clientY - y0) > 10)) cancel();
    });
    li.addEventListener("pointerup", cancel);
    li.addEventListener("pointercancel", cancel);
  }

  function setSelectMode(on) {
    selectMode = !!on;
    document.body.classList.toggle("select-mode", selectMode);
    var tg = $("sel-toggle");
    if (tg) tg.setAttribute("aria-pressed", selectMode ? "true" : "false");
    if (!selectMode) clearSelection();
    else updateActionButtons();
  }

  function selBtn(id, svg, labelKey, fn) {
    if (NEED_LOCAL[labelKey]) fn = withLocal(fn);
    var b = document.createElement("button");
    b.type = "button";
    b.id = id;
    b.className = "sb-btn";
    b.title = t(labelKey);
    b.setAttribute("aria-label", t(labelKey));
    b.innerHTML = svg + '<span class="sb-l"></span>';
    b.querySelector(".sb-l").textContent = t(labelKey);
    b.addEventListener("click", function (e) { e.stopPropagation(); fn(b); });
    return b;
  }

  function ensureSelBar() {
    var bar = $("sel-bar");
    if (bar) return bar;
    var wrap = $("list-wrap");
    if (!wrap) return null;
    bar = document.createElement("div");
    bar.id = "sel-bar";
    bar.className = "sel-bar";
    bar.setAttribute("role", "toolbar");
    bar.hidden = true;
    bar.appendChild(selBtn("sb-done", X_SVG, "sel.done", function () { setSelectMode(false); }));
    var cnt = document.createElement("span");
    cnt.id = "sel-count";
    cnt.className = "sel-count";
    bar.appendChild(cnt);
    var sp = document.createElement("span");
    sp.className = "spacer";
    bar.appendChild(sp);
    bar.appendChild(selBtn("sb-all", CHECK_ALL_SVG, "sel.all", function () {
      lastEntries.forEach(function (e) { selectedPaths[entryPath(e)] = true; });
      paintSelection();
      updateActionButtons();
    }));
    bar.appendChild(selBtn("sb-restore", RESTORE_SVG, "trash.restore", function () { trashRestore(selectionPaths()); }));
    bar.appendChild(selBtn("sb-fav", STAR_SVG, "fav.add", function () {
      var p = selectionPrimary();
      if (p) favToggle(p.path, p.dir);
    }));
    bar.appendChild(selBtn("sb-zip", ZIP_SVG, "menu.zip", function () { zipCreate(selectionPaths()); }));
    bar.appendChild(selBtn("sb-conv", CONVERT_SVG, "menu.convert", convertSelection));
    bar.appendChild(selBtn("sb-conv-any", CONVERT_SVG, "menu.convertAny", convertAnySelection));
    bar.appendChild(selBtn("sb-pdf", PDFTOOLS_SVG, "menu.pdfTools", openPdfTools));
    bar.appendChild(selBtn("sb-xfer", TRANSFER_SVG, "menu.transfer", sendWithTransfer));
    bar.appendChild(selBtn("sb-move", MV_SVG, "menu.moveTo", function () { openPickerDialog("move"); }));
    bar.appendChild(selBtn("sb-copy", CP_SVG, "menu.copyTo", function () { openPickerDialog("copy"); }));
    if (dbx() && dbx().exportFrom) {
      bar.appendChild(selBtn("sb-dbx", dbx().icon || "", "menu.toDropbox", function () { sendToDropbox(); }));
    }
    if (cmp()) {
      bar.appendChild(selBtn("sb-pc", cmp().icon || "", "menu.toComputer", sendToComputer));
    }
    bar.appendChild(selBtn("sb-del", TRASH_SVG, "act.delete", function () {
      openDeleteDialog(view === "trash" ? "forever" : "trash");
    }));
    wrap.appendChild(bar);
    return bar;
  }

  function renderSelBar() {
    var bar = ensureSelBar();
    if (!bar) return;
    bar.hidden = !selectMode || placeActive();
    if (bar.hidden) return;
    var n = selectionCount();
    $("sel-count").textContent = n === 1 ? t("sel.one") : n ? tfmt("sel.count", { n: n }) : t("sel.none");
    var trash = view === "trash";
    function show(id, on, enabled) {
      var b = $(id);
      if (!b) return;
      b.hidden = !on;
      b.disabled = !enabled;
    }
    show("sb-restore", trash, n > 0);
    show("sb-fav", !trash && n === 1, n === 1);
    show("sb-zip", !trash, n > 0);
    var conv = !trash && n > 0 && convertiblePaths().length > 0;
    show("sb-conv", conv, conv);
    var convAny = !trash && n > 0 && anyConvertPaths().length > 0;
    show("sb-conv-any", convAny, convAny);
    var pdft = !trash && n > 0 && pdfToolPaths().length > 0;
    show("sb-pdf", pdft, pdft);
    var xfer = !trash && n > 0 && transferPaths().length > 0;
    show("sb-xfer", xfer, xfer);
    show("sb-move", !trash, n > 0);
    show("sb-copy", !trash, n > 0);
    show("sb-dbx", !trash, n > 0);
    var pcOn = !trash && !!(cmp() && cmp().isAvailable());
    show("sb-pc", pcOn, pcOn && n > 0);
    show("sb-del", true, n > 0);
    show("sb-all", true, lastEntries.length > 0);
    var del = $("sb-del");
    if (del) {
      var lk = trash ? "trash.deleteForever" : "act.delete";
      del.title = t(lk);
      del.setAttribute("aria-label", t(lk));
      del.querySelector(".sb-l").textContent = t(lk);
    }
    var fb = $("sb-fav");
    if (fb && n === 1) {
      var p = selectionPrimary();
      var on = !!(p && CORE.favIs(favs, p.path));
      var fk = on ? "fav.remove" : "fav.add";
      fb.title = t(fk);
      fb.setAttribute("aria-label", t(fk));
      fb.querySelector(".sb-l").textContent = t(fk);
      fb.classList.toggle("on", on);
    }
  }

  // ===== ZIP: create (stored / deflated) and extract =====
  var zipBusy = false;
  var ZIP_MAX_FILES = 10000, ZIP_MAX_MB = 300, ZIP_OPEN_MB = 300;

  function deflateOk() {
    try { new CompressionStream("deflate-raw"); return true; } catch (e) { return false; }
  }
  function deflate(bytes) {
    return new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw")))
      .arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }

  // Where the ZIP functions read and write. The orOS disk by default;
  // "This computer" (files/computer.js) passes its own (wave 2026-10-31:
  // ZIP there too). stat → {dir,size,mtime}, list → [{name}], read →
  // Blob, write(path, blob), mkdir(path), done(dst|null) after a change.
  var DISK_IO = {
    stat: function (p) { return FS().stat(p); },
    list: function (p) { return fsList(p, true); },
    read: function (p) { return FS().read(p); },
    write: function (p, b) { return FS().write(p, b); },
    mkdir: function (p) { return FS().mkdir(p); },
    parent: function (p) { var q = parentOf(p); return q === "/" ? ROOT : q; },
    done: function (dst) {
      if (dst) recentsTouch(dst);
      forceStorageRecalc();
      markDirty();
    },
    refresh: function () { refresh(); },
    error: null
  };

  // Selected items → [{ rel, dir, path?, size?, mtime }] (folders whole).
  function zipCollect(paths, io) {
    var list = [], total = 0, over = false, top = [];
    function add(path, rel) {
      if (over) return Promise.resolve();
      return io.stat(path).then(function (st) {
        if (st && st.dir) {
          list.push({ rel: rel + "/", dir: true, mtime: st.mtime || null });
          return io.list(path).then(function (kids) {
            var chain = Promise.resolve();
            kids.forEach(function (k) {
              chain = chain.then(function () { return add(join(path, k.name), rel + "/" + k.name); });
            });
            return chain;
          });
        }
        var size = st && typeof st.size === "number" ? st.size : 0;
        total += size;
        list.push({ rel: rel, path: path, size: size, mtime: st && st.mtime || null });
        if (list.length > ZIP_MAX_FILES || total > ZIP_MAX_MB * 1048576) over = true;
      });
    }
    var chain = Promise.resolve();
    paths.forEach(function (p) {
      chain = chain.then(function () {
        var rel = uniqueName(baseName(p), top);      // same name from two folders (Recent)
        top.push(rel);
        return add(p, rel);
      });
    });
    return chain.then(function () { return { list: list, over: over }; });
  }

  function zipCreate(paths, io) {
    io = io || DISK_IO;
    paths = (paths || []).filter(function (p) { return !CORE.isTrashPath(p); });
    if (!paths.length) return;
    if (zipBusy) { transientNote(t("zip.busy")); return; }
    zipBusy = true;
    var parent = io.parent(paths[0]);
    var canDeflate = deflateOk();
    setJob(tfmt("zip.working", { n: 0, t: "…" }));
    zipCollect(paths, io).then(function (c) {
      if (c.over) {
        transientNote(tfmt("zip.tooBig", { n: ZIP_MAX_FILES, mb: ZIP_MAX_MB }));
        return null;
      }
      var nFiles = c.list.filter(function (it) { return !it.dir; }).length, done = 0, entries = [];
      var chain = Promise.resolve();
      c.list.forEach(function (it) {
        chain = chain.then(function () {
          if (it.dir) {
            entries.push({ name: it.rel, size: 0, crc: 0, data: new Uint8Array(0), method: 0, date: it.mtime });
            return null;
          }
          return io.read(it.path).then(function (blob) { return blob.arrayBuffer(); }).then(function (buf) {
            var raw = new Uint8Array(buf);
            var crc = CORE.crc32(raw);
            var squeeze = canDeflate && raw.length > 64 && !CORE.shouldStore(it.rel)
              ? deflate(raw).catch(function () { return null; }) : Promise.resolve(null);
            return squeeze.then(function (def) {
              var use = !!(def && def.length < raw.length);
              entries.push({ name: it.rel, size: raw.length, crc: crc, data: use ? def : raw,
                             method: use ? 8 : 0, date: it.mtime });
              done++;
              setJob(tfmt("zip.working", { n: done, t: nFiles }));
            });
          });
        });
      });
      return chain.then(function () {
        var parts = CORE.zipBuild(entries);
        var dirs = paths.map(function (p, i) {
          return c.list.some(function (it) { return it.dir && it.rel === baseName(p) + "/"; });
        });
        return io.list(parent).then(function (list) {
          var names = list.map(function (e) { return e.name; });
          var name = uniqueName(CORE.zipNameFor(paths.map(baseName), dirs) || (t("zip.archive") + ".zip"), names);
          var dst = join(parent, name);
          return io.write(dst, new Blob(parts, { type: "application/zip" })).then(function () {
            transientNote(tfmt("zip.done", { name: name }));
            io.done(dst);
          });
        });
      });
    }).catch(function (e) {
      transientNote((io.error && io.error(e)) || t("zip.fail"));
    }).then(function () {
      zipBusy = false;
      setJob("");
      io.refresh();
    });
  }

  // Read an archive: a ZIP with atelier/zip.js (AtelierZip.open), the
  // others (7z, RAR, tar, tar.gz/.bz2/.xz) with libarchive.js
  // (vendor/libarchive, already Library's for CBR: loaded on demand,
  // in its own worker). A lone .gz is unpacked by the browser.
  // → { names, size(name), bytes(name) → Uint8Array, all?() → { name:
  // Blob }, close() }. Nothing in an archive is ever run.
  var ARC_EXT = /\.(zip|7z|rar|tar|tgz|tbz2?|txz|gz|bz2|xz)$/i;
  var arcLaP = null, arcWorker = null;
  function arcLib() {
    if (arcLaP) return arcLaP;
    var base = new URL("../vendor/libarchive/", location.href).href;
    arcLaP = import(base + "libarchive.js").then(function (m) {
      if (!m || !m.Archive) throw new Error("bad");
      // our own worker handle: one that fails to open is ended here
      m.Archive.init({ getWorker: function () {
        arcWorker = new Worker(base + "worker-bundle.js", { type: "module" });
        return arcWorker;
      } });
      return m.Archive;
    });
    arcLaP.catch(function () { arcLaP = null; });
    return arcLaP;
  }
  function arcLibOpen(u8, name) {
    return arcLib().then(function (Archive) {
      var file = new File([u8], name || "archive", { type: "application/octet-stream" });
      arcWorker = null;
      return Archive.open(file).then(function (arc) {
        // a password-locked archive is said, never asked for
        return arc.hasEncryptedData().then(function (locked) {
          if (locked) throw new Error("encrypted");
          return arc.getFilesArray();
        }).then(function (list) {
          var by = {}, names = [];
          list.slice(0, 20001).forEach(function (x) {
            if (!x || !x.file) return;
            var n = String(x.path || "") + String(x.file.name || "");
            if (!n || Object.prototype.hasOwnProperty.call(by, n)) return;
            by[n] = x.file;
            names.push(n);
          });
          var closed = false;
          var close = function () { if (!closed) { closed = true; try { arc.close(); } catch (e) {} } };
          // libarchive lists nothing for what it can't read
          if (!names.length) { close(); throw new Error("bad"); }
          return {
            names: names,
            size: function (n) { return by[n] ? by[n].size || 0 : 0; },
            bytes: function (n) {
              if (!by[n] || closed) return Promise.reject(new Error("bad"));
              return by[n].extract().then(function (f) { return f.arrayBuffer(); }).then(function (b) { return new Uint8Array(b); }, function (e) {
                // a 7z can list its names and lock only the contents
                throw new Error(/encrypt/i.test(String(e && e.message)) ? "locked" : "bad");
              });
            },
            // every file at once (one pass through a solid 7z); the
            // worker ends after it
            all: function () {
              return arc.extractFiles().then(function (tree) {
                var out = {};
                (function walk(o, pre, depth) {
                  if (!o || typeof o !== "object" || depth > 64) return;
                  Object.keys(o).forEach(function (k) {
                    var v = o[k];
                    if (v instanceof Blob) out[pre + k] = v;
                    else walk(v, pre + k + "/", depth + 1);
                  });
                })(tree, "", 0);
                closed = true;
                return out;
              }, function (e) {
                throw new Error(/encrypt/i.test(String(e && e.message)) ? "locked" : "bad");
              });
            },
            close: close
          };
        }, function (e) {
          try { arc.close(); } catch (x) {}
          throw e;
        });
      }, function (e) {
        if (arcWorker) { try { arcWorker.terminate(); } catch (x) {} arcWorker = null; }
        throw e;
      }).then(null, function (e) {
        throw new Error(/encrypt/i.test(String(e && e.message)) ? "locked" : "bad");
      });
    });
  }
  function arcGunzip(u8) {
    if (typeof DecompressionStream !== "function") return Promise.reject(new Error("bad"));
    var cap = 1024 * 1048576;
    var reader = new Blob([u8]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
    var parts = [], total = 0;
    return (function pump() {
      return reader.read().then(function (r) {
        if (r.done) return;
        total += r.value.length;
        if (total > cap) { try { reader.cancel(); } catch (e) {} throw new Error("big"); }
        parts.push(r.value);
        return pump();
      });
    })().then(function () {
      var out = new Uint8Array(total), o = 0;
      parts.forEach(function (p) { out.set(p, o); o += p.length; });
      return out;
    }, function (e) { throw new Error(e && e.message === "big" ? "big" : "bad"); });
  }
  function arcOne(name, bytes) {
    var by = {}; by[name] = bytes;
    return {
      names: [name],
      size: function (n) { return by[n] ? by[n].length : 0; },
      bytes: function (n) { return by[n] ? Promise.resolve(by[n]) : Promise.reject(new Error("bad")); },
      close: function () {}
    };
  }
  function zipOpen(path, io) {
    io = io || DISK_IO;
    var name = baseName(path);
    return io.stat(path).then(function (st) {
      if (st && st.size > ZIP_OPEN_MB * 1048576) throw new Error("big");
      return io.read(path);
    }).then(function (blob) {
      return (vwBlob(blob, name) || blob).arrayBuffer();
    }).then(function (buf) {
      var u8 = new Uint8Array(buf);
      if (u8[0] === 0x50 && u8[1] === 0x4b) {
        var Z = window.AtelierZip;
        if (!Z || typeof Z.open !== "function") throw new Error("bad");
        try { var z = Z.open(u8); z.close = function () {}; return z; }
        catch (e) { throw new Error("bad"); }
      }
      // a lone .gz: the browser unpacks it; a tar inside goes on to libarchive
      if (u8[0] === 0x1f && u8[1] === 0x8b && !/\.(tgz|tar\.gz)$/i.test(name)) {
        return arcGunzip(u8).then(function (out) {
          var tar = out.length > 262 && String.fromCharCode(out[257], out[258], out[259], out[260], out[261]) === "ustar";
          return tar ? arcLibOpen(out, name.replace(/\.gz$/i, ".tar")) : arcOne(name.replace(/\.gz$/i, "") || "file", out);
        });
      }
      return arcLibOpen(u8, name);
    });
  }
  function zipErrorText(e) {
    if (e && e.message === "locked") return t("arc.locked");
    return e && e.message === "big" ? tfmt("zip.big", { mb: ZIP_OPEN_MB }) : t("arc.bad");
  }

  // Into a new folder named after the ZIP, next to it.
  function zipExtract(path, io) {
    io = io || DISK_IO;
    if (zipBusy) { transientNote(t("zip.busy")); return; }
    zipBusy = true;
    var parent = io.parent(path);
    setJob(tfmt("zip.extracting", { n: 0, t: "…" }));
    var zz = null;
    zipOpen(path, io).then(function (z) {
      zz = z;
      var plan = CORE.extractPlan(z.names, z.size);
      if (plan.tooMany || plan.tooBig) { transientNote(tfmt("zip.tooBig", { n: 20000, mb: 1024 })); return null; }
      if (!plan.items.length) { transientNote(t("zip.empty")); return null; }
      return Promise.all([io.list(parent), z.all ? z.all() : null]).then(function (got) {
        var list = got[0], every = got[1];
        var base = plan.top || baseName(path).replace(/\.tar\.(gz|bz2|xz)$/i, "").replace(ARC_EXT, "") || t("zip.archive");
        var folder = uniqueName(base, list.map(function (e) { return e.name; }));
        var dest = join(parent, folder);
        var cut = plan.top ? plan.top.length + 1 : 0;
        return io.mkdir(dest).then(function () {
          var ok = 0, fail = 0, chain = Promise.resolve();
          plan.items.forEach(function (it) {
            chain = chain.then(function () {
              return (every ? (every[it.name] ? Promise.resolve(every[it.name]) : Promise.reject(new Error("bad"))) : z.bytes(it.name)).then(function (b) {
                return io.write(dest + "/" + it.rel.slice(cut), b instanceof Blob ? b : new Blob([b || new Uint8Array(0)]));
              }).then(function () { ok++; }, function () { fail++; }).then(function () {
                setJob(tfmt("zip.extracting", { n: ok + fail, t: plan.items.length }));
              });
            });
          });
          return chain.then(function () {
            transientNote(tfmt("zip.extracted", { n: ok, name: folder }));
            if (fail) transientNote(tfmt("zip.partial", { n: fail }));
            io.done(null);
          });
        });
      });
    }).catch(function (e) {
      transientNote((e && (e.message === "big" || e.message === "bad" || e.message === "locked")) || !io.error ? zipErrorText(e) : (io.error(e) || zipErrorText(e)));
    }).then(function () {
      if (zz && zz.close) zz.close();
      zipBusy = false;
      setJob("");
      io.refresh();
    });
  }

  // ---------- AI-DATA (plan «orOS offline and without AI», wave 2) ----------
  // The export of an AI service (a ZIP, conversations.json or Takeout's
  // MyActivity.json) becomes Markdown files in a new folder next to it:
  // conversations, Claude's projects (instructions and documents) and
  // memory, Gemini's activity by month (files/aiarchive.js). Shown with
  // «No AI» too: it is the person's own data. Nothing is overwritten.
  var AIA_RX = /(\.zip$|^conversations\.json$|^myactivity\.json$|^projects\.json$|^memories\.json$)/i;
  var aiaBusy = false;
  function aiaLibs() {
    return cleanScript("../importkit.js", function () { return !!window.OrosImportKit; }).then(function () {
      return cleanScript("../assistant/import.js", function () { return !!window.OrosAssistantImport; });
    }).then(function () {
      return cleanScript("aiarchive.js", function () { return !!window.OrosAIArchive; });
    });
  }
  function aiArchive(path, io) {
    io = io || DISK_IO;
    if (aiaBusy) return;
    aiaBusy = true;
    var name = baseName(path), parent = io.parent(path), zz = null;
    setJob(t("aia.working"));
    var srcP = /\.zip$/i.test(name)
      ? zipOpen(path, io).then(function (z) {
          zz = z;
          return { names: z.names.slice(), text: function (n, max) {
            if (typeof z.text === "function") return z.text(n, max);
            return z.bytes(n).then(function (b) { return new TextDecoder().decode(b); });
          } };
        })
      : io.read(path).then(function (blob) { return blob.text(); }).then(function (txt) {
          return { names: [name], text: function () { return Promise.resolve(txt); } };
        });
    Promise.all([srcP, aiaLibs()]).then(function (got) {
      return window.OrosAIArchive.build(got[0], window.OrosAssistantImport, {
        untitled: t("aia.untitled"), you: t("aia.you"), memory: t("aia.memory"), instructions: t("aia.instructions")
      });
    }).then(function (res) {
      if (!res.files.length) { transientNote(t("aia.none")); return null; }
      return io.list(parent).then(function (list) {
        var folder = uniqueName(tfmt("aia.folder", { name: name.replace(/\.(zip|json)$/i, "") }), list.map(function (e) { return e.name; }));
        var dest = join(parent, folder);
        return io.mkdir(dest).then(function () {
          var ok = 0, chain = Promise.resolve();
          res.files.forEach(function (f) {
            chain = chain.then(function () {
              return io.write(dest + "/" + f.rel, new Blob([f.text], { type: "text/markdown" }));
            }).then(function () { ok++; }, function () {}).then(function () {
              setJob(tfmt("aia.writing", { n: ok, t: res.files.length }));
            });
          });
          return chain.then(function () {
            transientNote(tfmt("aia.done", { n: ok, name: folder }));
            if (res.over) transientNote(tfmt("aia.over", { n: window.OrosAIArchive.MAX_FILES }));
            io.done(null);
          });
        });
      });
    }).catch(function (e) {
      transientNote(zipErrorText(e));
    }).then(function () {
      if (zz && zz.close) zz.close();
      aiaBusy = false;
      setJob("");
      io.refresh();
    });
  }

  // ---------- OPEN-ALL V4: archives, fonts, any other file ----------
  // An archive in the Preview: what is inside, Extract, and each file
  // opens in the same Preview (read out of the archive in memory, never
  // written anywhere). The open archive stays while you look inside it.
  var arc = null;            // { path, z, plan, src } the archive open in the Preview
  var arcKeep = false;       // the next close is a step inside it
  function arcDrop() {
    if (arc && arc.z && arc.z.close) { try { arc.z.close(); } catch (e) {} }
    arc = null;
  }
  // The place that reads the files inside the open archive.
  function arcSrc(a) {
    var by = {};
    a.plan.items.forEach(function (it) { by[a.path + "/" + it.rel] = it; });
    var io = a.src && a.src.io ? a.src.io : DISK_IO;
    var last = { p: "", blob: null };     // the file just opened, read once
    return {
      arc: a,
      stat: function (p) { return by[p] ? Promise.resolve({ size: by[p].size }) : Promise.reject(new Error("nf")); },
      read: function (p) {
        if (!by[p] || arc !== a) return Promise.reject(new Error("nf"));
        if (last.p === p && last.blob) return Promise.resolve(last.blob);
        return a.z.bytes(by[p].name).then(function (b) {
          last.p = p;
          last.blob = new Blob([b], { type: mimeForExt(extOf(baseName(p))) });
          return last.blob;
        });
      },
      ls: function (dir) {
        var out = [];
        Object.keys(by).forEach(function (p) { if (parentOf(p) === dir) out.push({ name: baseName(p) }); });
        return Promise.resolve(out);
      },
      buttons: function (acts, path, name) {
        var back = document.createElement("button");
        back.type = "button";
        back.className = "pv-btn";
        back.textContent = tfmt("arc.back", { name: baseName(a.path) });
        back.addEventListener("click", function () { arcKeep = true; openPreview(a.path, a.src); });
        acts.insertBefore(back, acts.firstChild);
        var ex = document.createElement("button");
        ex.type = "button";
        ex.className = "pv-btn";
        ex.innerHTML = UNZIP_SVG + "<span></span>";
        ex.querySelector("span").textContent = t("arc.extractOne");
        ex.addEventListener("click", function () { arcExtractOne(a, by[path], io); });
        acts.appendChild(ex);
      }
    };
  }
  // One file out of the archive, next to it, under a free name.
  function arcExtractOne(a, it, io) {
    if (!it) return;
    var parent = io.parent(a.path), leaf = it.rel.split("/").pop();
    Promise.all([a.z.bytes(it.name), io.list(parent)]).then(function (r) {
      var nm = uniqueName(leaf, (r[1] || []).map(function (e) { return e.name; }));
      return io.write(join(parent, nm), new Blob([r[0]])).then(function () {
        transientNote(tfmt("arc.extractedOne", { name: nm }));
        io.done(null);
        io.refresh();
      });
    }).catch(function (e) { transientNote(e && e.message === "locked" ? t("arc.locked") : t("arc.extractFail")); });
  }
  function renderArchivePreview(path, size) {
    pvBodySet('<div class="pv-loading">' + escapeHtml(t("status.loading")) + "</div>");
    var src = pvSrc, io = src && src.io ? src.io : DISK_IO;
    var acts = $("pv-actions");
    if (acts && !acts.dataset.hasZip && (!src || src.io)) {
      acts.dataset.hasZip = "1";
      var b = document.createElement("button");
      b.type = "button";
      b.className = "pv-btn";
      b.innerHTML = UNZIP_SVG + "<span></span>";
      b.querySelector("span").textContent = t("zip.extract");
      b.addEventListener("click", function () { closePreview(true); zipExtract(path, io); });
      acts.appendChild(b);
    }
    var got = arc && arc.path === path && arc.src === src ? Promise.resolve(arc) : zipOpen(path, io).then(function (z) {
      arcDrop();
      arc = { path: path, z: z, plan: CORE.extractPlan(z.names, z.size), src: src };
      return arc;
    });
    got.then(function (a) {
      var body = $("pv-body");
      if (!body || !pvOverlay) { if (!pvOverlay) arcDrop(); return; }
      var plan = a.plan, inner = arcSrc(a), V = window.OrosViewer;
      body.textContent = "";
      var info = document.createElement("p");
      info.className = "pv-zipinfo";
      info.textContent = tfmt("zip.entries", { n: plan.items.length, size: fmtKB(plan.total) });
      body.appendChild(info);
      var ul = document.createElement("ul");
      ul.className = "zip-list";
      plan.items.slice(0, 2000).forEach(function (it) {
        var li = document.createElement("li");
        var n = document.createElement("button");
        n.type = "button";
        n.className = "zn";
        n.textContent = it.rel;
        n.title = t("arc.openTip");
        n.addEventListener("click", function () {
          // an archive in the archive: extract it first
          if (V && V.kind(it.rel) === "archive") { arcExtractOne(a, it, io); return; }
          var ip = a.path + "/" + it.rel;
          inner.read(ip).then(function () {
            if (!pvOverlay || arc !== a) return;
            arcKeep = true;
            openPreview(ip, inner);
          }, function (e) { transientNote(zipErrorText(e)); });
        });
        var s = document.createElement("span");
        s.className = "zs";
        s.textContent = fmtKB(it.size);
        li.appendChild(n);
        li.appendChild(s);
        ul.appendChild(li);
      });
      if (plan.items.length > 2000) {
        var more = document.createElement("li");
        more.textContent = "…";
        ul.appendChild(more);
      }
      body.appendChild(ul);
    }).catch(function (e) {
      if (pvOverlay) renderFileCard(path, baseName(path), size || 0, "archive", zipErrorText(e));
    });
  }

  // A font: its letters, Greek and Latin, at a few sizes. The browser's
  // own font checker reads it (a font never runs anything); it is
  // only for this Preview and leaves with it.
  var FONT_MAX = 30 * 1024 * 1024, fontFace = null;
  function fontStop() {
    if (fontFace) { try { document.fonts.delete(fontFace); } catch (e) {} fontFace = null; }
  }
  function renderFontPreview(path, name, size) {
    if (size > FONT_MAX || typeof FontFace !== "function") { renderFileCard(path, name, size, "font"); return; }
    pvBodySet('<div class="pv-loading">' + escapeHtml(t("status.loading")) + "</div>");
    PV().read(path).then(function (d) {
      var b = vwBlob(d, name);
      if (!b) throw new Error("read");
      return b.arrayBuffer();
    }).then(function (buf) {
      fontStop();
      var fam = "oros-pv-font-" + Date.now();
      var ff = new FontFace(fam, buf);
      return ff.load().then(function () {
        var body = $("pv-body");
        if (!body || !pvOverlay) return;
        document.fonts.add(ff);
        fontFace = ff;
        body.textContent = "";
        var box = document.createElement("div");
        box.className = "pv-font";
        box.style.fontFamily = '"' + fam + '", system-ui';
        // the letters by code: Greek capital + small (no final-sigma gap), Latin
        var pairs = function (a, z) {
          var out = [];
          for (var c = a; c <= z; c++) if (c !== 0x3A2) out.push(String.fromCharCode(c, c + 32));
          return out.join(" ");
        };
        var gr = pairs(0x391, 0x3A9), cut = gr.indexOf(String.fromCharCode(0x39D));
        var marks = [0x3AC, 0x3AD, 0x3AE, 0x3AF, 0x3CC, 0x3CD, 0x3CE, 0x3CA, 0x3CB, 0x390, 0x3C2].map(function (c) { return String.fromCharCode(c); }).join(" ");
        [[gr.slice(0, cut), 40], [gr.slice(cut), 40], [pairs(0x41, 0x5A), 32],
         ["0123456789 " + marks + " \u00ab \u00bb \u20ac & @ ? !", 28],
         [t("font.sample"), 24], [t("font.sample"), 16], ["The quick brown fox jumps over the lazy dog.", 16]].forEach(function (row) {
          var p = document.createElement("p");
          p.textContent = row[0];
          p.style.fontSize = row[1] + "px";
          box.appendChild(p);
        });
        body.appendChild(box);
      });
    }).catch(function () {
      if (pvOverlay) renderFileCard(path, name, size, "font", t("font.fail"));
    });
  }

  // Any file the Preview can't show: what it is, and what can be done
  // (Download, Open with…, Open as text).
  // ---------- 3D-1 (profiles study, wave 7A): 3D models ----------
  // files/model3d.js reads STL, OBJ, 3MF, glTF/GLB; files/view3d.js
  // (three.js, loaded on first use) draws them. Read-only: nothing in
  // the file runs, a .gltf's .bin and an .obj's .mtl are read only from
  // the same folder of the same disk, never fetched.
  var MODEL_MAX = 200 * 1024 * 1024, MODEL_MAX_PHONE = 50 * 1024 * 1024, model3d = null, model3dP = null;
  function modelStop() {
    if (model3d) { try { model3d.destroy(); } catch (e) {} model3d = null; }
  }
  function modelLib() {
    if (!model3dP) model3dP = Promise.all([
      cleanScript("model3d.js" + sv(), function () { return !!window.OrosModel3D; }),
      cleanScript("../atelier/zip.js" + sv(), function () { return !!window.AtelierZip; }),
      import("./view3d.js" + sv())
    ]).then(function (r) { return r[2]; }, function (e) { model3dP = null; throw e; });
    return model3dP;
  }
  function modelNumber(x) {
    var a = Math.abs(x);
    return (a >= 100 ? Math.round(x) : a >= 10 ? Math.round(x * 10) / 10 : Math.round(x * 100) / 100).toLocaleString(LOC);
  }
  function renderModelPreview(path, name, size) {
    var phone = coarsePointer();
    if (size > (phone ? MODEL_MAX_PHONE : MODEL_MAX)) { renderFileCard(path, name, size, "model", t("m3d.big")); return; }
    pvBodySet('<div class="pv-loading">' + escapeHtml(t("status.loading")) + "</div>");
    var M, kind = "", dir = parentOf(path);
    function side(n) {
      return PV().read((dir === "/" ? "" : dir) + "/" + n).then(function (d) {
        var b = vwBlob(d, n);
        if (!b) throw new Error("model-side");
        return b.arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
      }, function () { throw new Error("model-side"); });
    }
    modelLib().then(function (V) {
      M = window.OrosModel3D;
      kind = M.kind(name);
      return PV().read(path).then(function (d) {
        var b = vwBlob(d, name);
        if (!b) throw new Error("read");
        return b.arrayBuffer();
      }).then(function (ab) {
        var bytes = new Uint8Array(ab), opt = { maxTris: phone ? 500000 : M.MAX_TRIS };
        if (kind === "stl") return M.parseSTL(bytes, opt);
        if (kind === "glb") return M.parseGLB(bytes, opt);
        if (kind === "3mf") return M.parse3MF(window.AtelierZip.open(bytes), opt);
        var text = new TextDecoder("utf-8").decode(bytes);
        if (kind === "obj") {
          var mtl = M.objNeeds(text);
          return (mtl ? side(mtl).then(function (u) { return new TextDecoder("utf-8").decode(u); }, function () { return ""; }) : Promise.resolve(""))
            .then(function (m) { return M.parseOBJ(text, { maxTris: opt.maxTris, mtl: m }); });
        }
        var json;
        try { json = JSON.parse(text); } catch (e) { throw new Error("model"); }
        var bufs = [], needs = M.gltfNeeds(json);
        if (needs.length < ((json && json.buffers) || []).length) throw new Error("model-side");
        return Promise.all(needs.map(function (n) {
          if (n.data) { bufs[n.i] = n.data; return null; }
          return side(n.name).then(function (u) { bufs[n.i] = u; });
        })).then(function () { return M.parseGLTF(json, bufs, opt); });
      }).then(function (model) {
        var body = $("pv-body");
        if (!body || !pvOverlay) return;
        modelStop();
        body.textContent = "";
        var wrap = document.createElement("div");
        wrap.className = "v3d";
        var stage = document.createElement("div");
        stage.className = "v3d-stage";
        wrap.appendChild(stage);
        var bar = document.createElement("div");
        bar.className = "v3d-bar";
        var info = document.createElement("span");
        info.className = "v3d-info";
        var d = M.size(model), unit = model.unit === "mm" ? " mm" : model.unit === "m" ? " m" : "";
        info.textContent = tfmt("m3d.tris", { n: model.tris.toLocaleString(LOC) }) + " · " +
          d.map(modelNumber).join(" × ") + (unit || " " + t("m3d.units"));
        bar.appendChild(info);
        var wire = false;
        [["m3d.reset", function () { if (model3d) model3d.reset(); }],
         ["m3d.wire", function (b) { wire = !wire; b.setAttribute("aria-pressed", wire ? "true" : "false"); if (model3d) model3d.wire(wire); }]].forEach(function (x) {
          var b = document.createElement("button");
          b.type = "button";
          b.className = "pv-btn";
          b.textContent = t(x[0]);
          if (x[0] === "m3d.wire") b.setAttribute("aria-pressed", "false");
          b.addEventListener("click", function () { x[1](b); });
          bar.appendChild(b);
        });
        var hint = document.createElement("span");
        hint.className = "v3d-hint";
        hint.textContent = t(phone ? "m3d.hintTouch" : "m3d.hint");
        bar.appendChild(hint);
        wrap.appendChild(bar);
        body.appendChild(wrap);
        try { model3d = V.view(stage, model, { label: tfmt("m3d.label", { f: name }) }); }
        catch (e) { modelStop(); renderFileCard(path, name, size, "model", t("m3d.noGL")); }
      });
    }).catch(function (e) {
      if (!pvOverlay) return;
      var m = e && e.message;
      renderFileCard(path, name, size, "model", t(m === "model-big" ? "m3d.many" : m === "model-packed" ? "m3d.packed" : m === "model-side" ? "m3d.side" : "m3d.fail"));
    });
  }
  function renderFileCard(path, name, size, vk, note) {
    var body = $("pv-body");
    if (!body) return;
    body.textContent = "";
    body.classList.remove("vw-body", "dv-body");
    var card = document.createElement("div");
    card.className = "pv-card";
    var ic = document.createElement("div");
    ic.className = "pv-card-ic";
    ic.innerHTML = FILE_SVG;
    card.appendChild(ic);
    var nm = document.createElement("strong");
    nm.textContent = name;
    card.appendChild(nm);
    var ext = extOf(name);
    var meta = document.createElement("p");
    meta.className = "pv-card-meta";
    meta.textContent = (ext && ext !== "file" ? tfmt("card.type", { ext: ext.toUpperCase() }) : t("card.plain")) + (size ? " · " + fmtKB(size) : "");
    card.appendChild(meta);
    var msg = document.createElement("p");
    msg.textContent = note || (vk === "book" && !pvDisk() ? t("card.book") : t("card.none"));
    card.appendChild(msg);
    var row = document.createElement("div");
    row.className = "pv-card-row";
    var dl = document.createElement("button");
    dl.type = "button";
    dl.className = "pv-btn primary";
    dl.textContent = t("menu.download");
    dl.addEventListener("click", function () { pvDownload(path, name); });
    row.appendChild(dl);
    if (pvDisk() && appsForFile(name).length) {
      var ow = document.createElement("button");
      ow.type = "button";
      ow.className = "pv-btn";
      ow.textContent = t("pv.openWith");
      ow.addEventListener("click", function () { closePreview(); openInApp(path, true); });
      row.appendChild(ow);
    }
    if (size <= PV_TEXT_LIMIT && vk !== "archive") {
      var tx = document.createElement("button");
      tx.type = "button";
      tx.className = "pv-btn";
      tx.textContent = t("card.asText");
      tx.addEventListener("click", function () { renderTextPreview(path, true, size); });
      row.appendChild(tx);
    }
    card.appendChild(row);
    body.appendChild(card);
  }
  // Download from wherever the Preview reads.
  function pvDownload(path, name) {
    downloadEntry({ path: path, name: name, dir: false }, pvDisk() ? null : function (p) { return PV().read(p); });
  }

  // ---------- 17. Wiring & boot ----------

  function applyI18n() {
    [].forEach.call(document.querySelectorAll("[data-i18n-aria]"), function (n) { n.setAttribute("aria-label", t(n.getAttribute("data-i18n-aria"))); });
    var n = document.querySelectorAll("[data-i18n]");
    for (var i = 0; i < n.length; i++) {
      n[i].textContent = t(n[i].getAttribute("data-i18n"));
    }
    var ti = document.querySelectorAll("[data-i18n-title]");
    for (var j = 0; j < ti.length; j++) {
      ti[j].setAttribute("title", t(ti[j].getAttribute("data-i18n-title")));
      ti[j].setAttribute("aria-label", ti[j].getAttribute("title"));
    }
  }

  // #6 FIX: the three missing Wave 2 UI elements — search bar and
  // import button — are injected here (recents section lives in
  // ensureRecentsSection(), section 6). Doctrine: index.html
  // untouched, everything JS-built.
  function ensureToolbarExtras() {
    // --- Search bar (below the toolbar, above the split) ---
    if (!$("search-bar")) {
      var bar = document.createElement("div");
      bar.className = "search-bar";
      bar.id = "search-bar";

      var icon = document.createElement("span");
      icon.className = "search-ic";
      icon.innerHTML = SEARCH_SVG;
      bar.appendChild(icon);

      var inp = document.createElement("input");
      inp.type = "text";
      inp.id = "search-input";
      inp.placeholder = t("search.placeholder");
      inp.setAttribute("aria-label", t("act.search"));
      inp.autocomplete = "off";
      inp.spellcheck = false;
      bar.appendChild(inp);

      var clr = document.createElement("button");
      clr.type = "button";
      clr.id = "search-clear";
      clr.title = t("search.clear");
      clr.setAttribute("aria-label", t("search.clear"));
      clr.innerHTML = X_SVG;
      bar.appendChild(clr);

      // Wave 3: search inside files too (this device remembers it)
      var cont = document.createElement("button");
      cont.type = "button";
      cont.id = "search-contents";
      cont.className = "sb-toggle";
      cont.title = t("search.contentsTitle");
      cont.setAttribute("aria-label", t("search.contentsTitle"));
      cont.innerHTML = TEXT_SVG + '<span class="tg-l"></span>';
      cont.querySelector(".tg-l").textContent = t("search.contents");
      cont.addEventListener("click", function () {
        prefs.contents = !prefs.contents;
        savePrefs();
        paintToggles();
        if (searchQuery !== null) runSearch(searchQuery);
      });
      bar.appendChild(cont);

      // L7: filter bar
      var fbtn = document.createElement("button");
      fbtn.type = "button";
      fbtn.id = "filter-btn";
      fbtn.className = "sb-toggle";
      fbtn.title = t("filter.title") + (fkShow("filter") ? " (" + fkShow("filter") + ")" : "");
      fbtn.setAttribute("aria-label", t("filter.title"));
      fbtn.setAttribute("aria-pressed", "false");
      var FNS = "http://www.w3.org/2000/svg", fsv = document.createElementNS(FNS, "svg");
      [["width", "15"], ["height", "15"], ["viewBox", "0 0 24 24"], ["fill", "none"], ["stroke", "currentColor"], ["stroke-width", "2"], ["stroke-linecap", "round"], ["stroke-linejoin", "round"], ["aria-hidden", "true"]].forEach(function (a) { fsv.setAttribute(a[0], a[1]); });
      var fpa = document.createElementNS(FNS, "path");
      fpa.setAttribute("d", "M22 3H2l8 9.46V19l4 2v-8.54L22 3z");
      fsv.appendChild(fpa);
      fbtn.appendChild(fsv);
      fbtn.addEventListener("click", function () {
        var fb = $("filter-bar");
        if (fb && !fb.hidden) filtClose(); else filtOpen();
      });
      bar.appendChild(fbtn);

      // Wave 3: list / grid, per device
      var lay = document.createElement("button");
      lay.type = "button";
      lay.id = "layout-toggle";
      lay.className = "sb-toggle";
      lay.addEventListener("click", function () {
        setLayout(nextLayout());
      });
      bar.appendChild(lay);

      var split = $("split");
      if (split) split.parentNode.insertBefore(bar, split);
    }

    // --- Import (file picker) button — in the toolbar actions ---
    if (!$("pick-files")) {
      var pick = document.createElement("button");
      pick.type = "button";
      pick.className = "tool";          // FD2: match toolbar button chrome
      pick.id = "pick-files";
      pick.title = t("act.import");
      pick.setAttribute("aria-label", t("act.import"));
      pick.innerHTML = IMPORT_SVG;
      pick.addEventListener("click", openImportMenu);
      var actions = $("actions");
      if (actions) actions.insertBefore(pick, actions.firstChild);
    }

    // --- FL-6: "More actions" — the context menu for touch screens.
    // Preview, Download, Move, Copy and the clipboard actions lived
    // ONLY in the right-click menu; iOS has no such event, so on an
    // iPhone none of them could be reached at all.
    if (!$("more-actions")) {
      var more = document.createElement("button");
      more.type = "button";
      more.className = "tool";
      more.id = "more-actions";
      more.title = t("act.more");
      more.setAttribute("aria-label", t("act.more"));
      more.disabled = true;
      more.innerHTML = MORE_SVG;
      more.addEventListener("click", function (ev) {
        ev.stopPropagation();
        if (ctxMenu) { ctxMenu.remove(); ctxMenu = null; return; }
        var r = more.getBoundingClientRect();
        openContextMenu(r.left, r.bottom + 4);
      });
      var acts2 = $("actions");
      if (acts2) acts2.appendChild(more);
    }
    // L3: the information panel (on a phone: in the row menu only).
    if (!$("info-btn")) {
      var ib = document.createElement("button");
      ib.id = "info-btn";
      ib.className = "tool";
      ib.type = "button";
      ib.title = t("act.info");
      ib.setAttribute("aria-label", t("act.info"));
      ib.setAttribute("aria-pressed", "false");
      var NS = "http://www.w3.org/2000/svg", sv = document.createElementNS(NS, "svg");
      [["width", "16"], ["height", "16"], ["viewBox", "0 0 24 24"], ["fill", "none"], ["stroke", "currentColor"], ["stroke-width", "2"], ["stroke-linecap", "round"], ["aria-hidden", "true"]].forEach(function (a) { sv.setAttribute(a[0], a[1]); });
      var ci = document.createElementNS(NS, "circle");
      ci.setAttribute("cx", "12"); ci.setAttribute("cy", "12"); ci.setAttribute("r", "10");
      var pa = document.createElementNS(NS, "path");
      pa.setAttribute("d", "M12 16v-4M12 8h.01");
      sv.appendChild(ci); sv.appendChild(pa);
      ib.appendChild(sv);
      ib.addEventListener("click", function () { infoToggle(); });
      var acts4 = $("actions");
      if (acts4) acts4.insertBefore(ib, $("more-actions"));
    }
    if (!$("split-btn")) {
      var sb2 = document.createElement("button");
      sb2.id = "split-btn";
      sb2.className = "tool";
      sb2.type = "button";
      sb2.title = t("pane.toggle") + (fkShow("pane") ? " (" + fkShow("pane") + ")" : "");
      sb2.setAttribute("aria-label", t("pane.toggle"));
      sb2.setAttribute("aria-pressed", "false");
      var NS2 = "http://www.w3.org/2000/svg", sv2 = document.createElementNS(NS2, "svg");
      [["width", "16"], ["height", "16"], ["viewBox", "0 0 24 24"], ["fill", "none"], ["stroke", "currentColor"], ["stroke-width", "2"], ["stroke-linecap", "round"], ["stroke-linejoin", "round"], ["aria-hidden", "true"]].forEach(function (a) { sv2.setAttribute(a[0], a[1]); });
      var rc = document.createElementNS(NS2, "rect");
      rc.setAttribute("x", "3"); rc.setAttribute("y", "4"); rc.setAttribute("width", "18"); rc.setAttribute("height", "16"); rc.setAttribute("rx", "2");
      var ln = document.createElementNS(NS2, "path");
      ln.setAttribute("d", "M12 4v16");
      sv2.appendChild(rc); sv2.appendChild(ln);
      sb2.appendChild(sv2);
      sb2.addEventListener("click", function () { paneToggle(); });
      var acts5 = $("actions");
      if (acts5) acts5.insertBefore(sb2, $("info-btn") || $("more-actions"));
    }
    // F1 DRIVE-ONE: the Drive tools (keep offline, free space, phone)
    // show only inside the Drive folder (drive.js paint).
    if (!$("drv-tools")) {
      var dvb = drv(), acts3 = $("actions");
      if (dvb && acts3) acts3.insertBefore(dvb.bar(), $("more-actions"));
    }
  }

  function wire() {
    $("up").addEventListener("click", function () {
      if (view !== "files") { navigate(cwd); return; }
      if (cwd === ROOT) return;
      navigate(cwd.slice(0, cwd.lastIndexOf("/")) || ROOT);
    });

    $("new-folder").addEventListener("click", function () { openNameDialog("folder"); });
    $("new-file").addEventListener("click", function () { openNameDialog("file"); });
    $("rename").addEventListener("click", function () { if (selectionCount() > 1) batchOpen(); else openNameDialog("rename"); });
    $("delete").addEventListener("click", function () { openDeleteDialog(); });

    // Name dialog
    $("name-form").addEventListener("submit", function (e) {
      e.preventDefault();
      submitNameDialog();
    });
    $("name-cancel").addEventListener("click", function () {
      $("dlg-name").close();
    });

    // Delete dialog (Trash / forever / Empty Trash)
    $("delete-form").addEventListener("submit", function (e) {
      e.preventDefault();
      $("dlg-delete").close();
      confirmDelete();
    });

    // Esc leaves Select mode (the preview and dialogs take Esc first).
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape" || !selectMode || pvOverlay) return;
      if (document.querySelector("dialog[open]")) return;
      setSelectMode(false);
    });
    $("delete-cancel").addEventListener("click", function () {
      $("dlg-delete").close();
    });

    // Drop zone
    initDropZone();

    // Clicking empty space deselects
    $("list-wrap").addEventListener("click", function (e) {
      if (e.target.closest && e.target.closest(".entry")) return;
      clearSelection();
    });

    // Search input (exists now — ensureToolbarExtras injected it)
    var searchInput = $("search-input");
    if (searchInput) {
      searchInput.addEventListener("keyup", function () {
        var q = searchInput.value.trim();
        if (q === "") clearSearch();
        else runSearch(q);
      });
      searchInput.addEventListener("keypress", function (e) {
        if (e.key === "Enter") runSearch(searchInput.value);
      });
    }

    // Clear search button
    var clearBtn = $("search-clear");
    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        var si = $("search-input");
        if (si) si.value = "";
        clearSearch();
      });
    }
  }

  // #1 FIX: the stray "}" and orphaned calls are GONE — everything
  // lives inside boot(), in the right order. #13 FIX: the pending-
  // remote consumption moved to the END of boot (after cwd is set
  // and the first refresh is underway) so a remote restore renders
  // against the REAL current folder, not a default.
  function paintToggles() {
    var cont = $("search-contents");
    if (cont) cont.setAttribute("aria-pressed", prefs.contents ? "true" : "false");
    var lay = $("layout-toggle");
    if (lay) {
      // the button shows the view it goes to next (P14: list → grid → columns)
      var nx = nextLayout();
      lay.innerHTML = nx === "grid" ? GRID_SVG : nx === "columns" ? COLS_SVG : LIST_SVG;
      var key = fkShow("view");
      lay.title = t(nx === "grid" ? "view.grid" : nx === "columns" ? "view.columns" : "view.list") + (key ? " (" + key + ")" : "");
      lay.setAttribute("aria-label", lay.title);
    }
  }

  function boot() {
    loadPrefs();
    favLoad();
    namesLoad();
    expLoad();
    applyI18n();
    ensureTreeToggle();
    ensureToolbarExtras();
    wire();
    inheritPalette();
    watchPalette();

    if (!isAvailable()) {
      $("empty").hidden = false;
      $("empty").querySelector("span").textContent = t("toast.fsMissing");
      $("empty").querySelector("small").textContent = "";
      $("new-folder").disabled = true;
      $("new-file").disabled = true;
      $("up").disabled = true;
      ensureHeaderAndStorage();
      ensureColumnHeaders();
      ensureStorageBar();
      console.warn("[orOS] files.js v" + APP_VER + " booted (NO orosFS)");
      return;
    }

    renderSyncPill();
    watchVault();
    registerFavSync();
    registerNamesSync();
    registerExpSync();
    setTimeout(expSweep, 1500);
    setInterval(expSweep, 60000);
    cwd = prefs.last && prefs.last.indexOf(ROOT) === 0 && !CORE.isTrashPath(prefs.last) ? prefs.last : ROOT;
    clearSelection();

    // Ensure header + storage bar + column headers BEFORE the
    // first render paints (they were orphaned outside boot —
    // the fatal #1 regression).
    ensureHeaderAndStorage();
    ensureColumnHeaders();
    paintToggles();
    refresh();
    updateSortIndicators();
    ensureStorageBar();
    setTimeout(ensureStorageBar, 1500); // delayed recalc if first boot
    setTimeout(trashSweepMaybe, 4000);  // auto-empty: older than 30 days

    initDropbox();
    initDrive();
    initComputer();
    if (docsStored()) loadDocs();
    // Scanner & PDF › Save › "Also add it to Documents" while Files is open.
    window.addEventListener("storage", function (e) {
      if (e.key === "oros-files-docs-inbox" && e.newValue && !docs()) loadDocs();
    });
    if (photosWasOpen()) loadPhotos();

    // Multitasking (MT-S2): Files left open in the background lists the
    // folder again when it comes back; another app may have saved there.
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible" || selectMode || document.querySelector("dialog[open]")) return;
      refresh();
      ensureStorageBar();
    });

    console.log("[orOS] files.js v" + APP_VER + " booted (backend: " +
      (FS().mode ? FS().mode() : "unknown") + ")");

    try {
      if (window.parent && window.parent !== window &&
          typeof window.parent.__orosTakeTarget === "function") {
        var pendingTarget = window.parent.__orosTakeTarget("files");
        if (pendingTarget) openSearchTarget(pendingTarget);
      }
    } catch (e) {}
  }

  // Universal search deep link (shell __orosOpenAt / __orosTakeTarget):
  // target { path, dir }. A folder opens; a file opens its folder and
  // its preview. Paths outside the disk root are ignored.
  function openSearchTarget(t) {
    // Automations (item 25): { importFile: { token, name } }, a file from a
    // folder orOS Bridge watches. Added to the open folder only after Add.
    if (t && t.importFile && typeof t.importFile.token === "string") { takeIncoming(t.importFile.token); return; }
    // Documents (DOCS-1 W3: reminder, Today, Calendar): { doc: id } opens
    // one document, { docs: "soon" | "keep" } the list.
    if (t && (typeof t.doc === "string" || typeof t.docs === "string")) {
      if (!isAvailable()) return;
      loadDocs(function (D) {
        if (!D) return;
        if (typeof t.doc === "string" && /^d-[0-9a-z_-]{1,41}$/.test(t.doc)) D.open(t.doc);
        else D.show(t.docs);
      });
      return;
    }
    // Single app (solo.js) icon shortcut { newFolder: true }.
    if (t && t.newFolder === true) {
      if (isAvailable() && !document.querySelector("dialog[open]")) openNameDialog("folder");
      return;
    }
    // System › Disks "Open" (orOS USB): { computer: "/disks/<name>" | "/home/…" }.
    if (t && typeof t.computer === "string") {
      if (cmp()) cmp().openAt(t.computer);
      return;
    }
    // The shell's overview (OV-1) "All recent files": { view: "recent" }.
    if (t && t.view === "recent") {
      if (isAvailable()) openView("recent");
      return;
    }
    if (!t || typeof t.path !== "string" || !isAvailable()) return;
    var p = t.path.replace(/\/+$/, "");
    if (p.indexOf(ROOT + "/") !== 0 || p.indexOf("/../") !== -1 || /\/\.\.?$/.test(p)) return;
    if (CORE.isTrashPath(p)) { openView("trash"); return; }
    if (t.dir) { navigate(p); return; }
    navigate(p.slice(0, p.lastIndexOf("/")) || ROOT);
    // DOCS-ASK E3: { path, page } (a passage the Assistant cited) opens
    // a PDF at that page (openBookPreview keeps it to 2–100000).
    var pg = Number(t.page);
    openPreview(p, null, isFinite(pg) && pg > 1 ? { page: Math.floor(pg) } : undefined);
  }
  window.__orosOpenAt = openSearchTarget;

  function takeIncoming(token) {
    var file = null;
    try {
      var p = window.parent;
      if (p && p !== window && typeof p.__orosTakeFile === "function") file = p.__orosTakeFile(token.slice(0, 200));
    } catch (e) { file = null; }
    if (!file || typeof file.size !== "number" || !isAvailable()) return;
    var stale = $("dlg-incoming");
    if (stale) stale.remove();
    var dir = cwd, dirName = dir === ROOT ? t("tree.root") : dir.slice(dir.lastIndexOf("/") + 1);
    var dlg = document.createElement("dialog");
    dlg.id = "dlg-incoming";
    dlg.className = "f-dialog";
    var title = document.createElement("h3");
    title.textContent = t("dlg.inTitle");
    var body = document.createElement("p");
    body.textContent = t("dlg.inMsg").split("{name}").join(String(file.name || "")).split("{dir}").join(dirName);
    var row = document.createElement("div");
    row.className = "dlg-row";
    var ok = document.createElement("button");
    ok.type = "button";
    ok.className = "primary";
    ok.textContent = t("dlg.inOk");
    var no = document.createElement("button");
    no.type = "button";
    no.textContent = t("dlg.cancel");
    ok.addEventListener("click", function () { dlg.close(); dlg.remove(); importFilesList([file], dir); });
    no.addEventListener("click", function () { dlg.close(); dlg.remove(); });
    dlg.addEventListener("cancel", function () { dlg.remove(); });
    row.appendChild(ok);
    row.appendChild(no);
    dlg.appendChild(title);
    dlg.appendChild(body);
    dlg.appendChild(row);
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  function ensureHeaderAndStorage() {
    var bar = $("bar");
    if (!bar) return;
    if ($("storage-bar")) return;               // already injected

    // Storage bar (after the Up button)
    var stor = document.createElement("div");
    stor.className = "storage-bar";
    stor.id = "storage-bar";
    stor.textContent = "-";
    var ref = $("up");
    if (ref) bar.insertBefore(stor, ref.nextSibling);
    else bar.appendChild(stor);
  }

  function ensureColumnHeaders() {
    var host = $("list-header");
    if (host) return; // already exists

    var hdr = document.createElement("div");
    hdr.id = "list-header";
    hdr.className = "entry-list-header";

    var mkCol = function (labelKey, field) {
      var th = document.createElement("button");
      th.type = "button";
      th.className = "col-th";
      th.dataset.field = field;
      th.innerHTML = '<span class="col-th-label"></span><span class="sort-ind"></span>';
      th.querySelector(".col-th-label").textContent = t(labelKey);
      th.title = t("sort." + field);                      // FL-13: sort.* were never shown
      th.addEventListener("click", function () { toggleSort(field); });
      return th;
    };

    // #7 FIX: 4 grid tracks to mirror the rows: icon-gap | name | size | date
    // (FG4: the gridCol param was dead — placement comes from the
    // .col-th:nth-child rules in files.css)
    hdr.appendChild(mkCol("col.name", "name"));
    hdr.appendChild(mkCol("col.size", "size"));
    hdr.appendChild(mkCol("col.date", "date"));

    // Wave 3: Select mode toggle, in the icon column (placed by CSS).
    var sel = document.createElement("button");
    sel.type = "button";
    sel.id = "sel-toggle";
    sel.title = t("sel.mode");
    sel.setAttribute("aria-label", t("sel.mode"));
    sel.setAttribute("aria-pressed", "false");
    sel.innerHTML = CHECK_SVG;
    sel.addEventListener("click", function (e) {
      e.stopPropagation();
      setSelectMode(!selectMode);
    });
    hdr.appendChild(sel);

    var wrap = $("list-wrap");
    if (wrap) wrap.insertBefore(hdr, wrap.firstChild);
  }

  function updateSortIndicators() {
    var hdr = $("list-header");
    if (!hdr) return;
    var fields = ["name", "size", "date"];
    fields.forEach(function (f) {
      var th = hdr.querySelector('.col-th[data-field="' + f + '"]');
      if (th) {
        var ind = th.querySelector(".sort-ind");
        if (ind) {
          if (prefs.sortField === f) {
            ind.textContent = prefs.sortAsc ? " ▲" : " ▼";
            th.classList.add("sorted");
          } else {
            ind.textContent = "";
            th.classList.remove("sorted");
          }
        }
      }
    });
  }

  boot();
})();