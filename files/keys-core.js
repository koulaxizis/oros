// files/keys-core.js: Files' own keys you can change (Π14 F-C2).
//
// Files has keys of its own (F2 rename, F3 second folder, Ctrl+L the
// path…). The ones listed in DEFS can be given another combination in
// Settings › System › Keyboard shortcuts, next to the orOS keys. The
// person's choices are kept on this device only, in localStorage
// "oros-files-keys" = { <id>: "Ctrl+Shift+N" | "" (off) }, only the
// ones that differ from the default (no sync format change). The
// fixed keys (arrows, Enter, Space, Delete, Ctrl+A/C/X/V/Z/Y, Esc,
// typing a name) cannot be given away, the orOS keys
// (Ctrl+Alt+Shift+…) belong to the shell, and the browser's own tab
// keys never reach a page.
//
// Loaded by files/index.html and settings/index.html; plain functions
// on window.OrosFilesKeys (also module.exports for the tests).
(function (root) {
  "use strict";

  var KEY = "oros-files-keys";

  // id and default combo; the order is the order shown. Labels below.
  var DEFS = [
    { id: "pane",      def: "F3" },
    { id: "rename",    def: "F2" },
    { id: "path",      def: "Ctrl+L" },
    { id: "newFolder", def: "Ctrl+Shift+N" },
    { id: "tags",      def: "Alt+T" },
    { id: "view",      def: "Alt+V" },
    { id: "search",    def: "Ctrl+F" },
    { id: "refresh",   def: "F5" },
    { id: "info",      def: "Alt+Enter" },
    { id: "hidden",    def: "Ctrl+H" },
    { id: "filter",    def: "Ctrl+I" }
  ];
  var LABELS = {
    en: {
      "fkey.pane": "Second folder beside this one",
      "fkey.rename": "Rename",
      "fkey.path": "Type a folder path",
      "fkey.newFolder": "New folder",
      "fkey.tags": "Tags of the selection",
      "fkey.view": "Next view (list, grid, columns)",
      "fkey.search": "Search in this folder",
      "fkey.refresh": "Reload the list",
      "fkey.info": "Information panel",
      "fkey.hidden": "Show hidden files",
      "fkey.filter": "Filter, select by pattern"
    },
    el: {
      "fkey.pane": "Δεύτερος φάκελος δίπλα",
      "fkey.rename": "Μετονομασία",
      "fkey.path": "Γράψε τη διαδρομή φακέλου",
      "fkey.newFolder": "Νέος φάκελος",
      "fkey.tags": "Ετικέτες της επιλογής",
      "fkey.view": "Επόμενη προβολή (λίστα, πλέγμα, στήλες)",
      "fkey.search": "Αναζήτηση σε αυτόν τον φάκελο",
      "fkey.refresh": "Ανανέωση της λίστας",
      "fkey.info": "Πλαίσιο πληροφοριών",
      "fkey.hidden": "Εμφάνιση κρυφών αρχείων",
      "fkey.filter": "Φίλτρο, επιλογή με μοτίβο"
    }
  };
  DEFS.forEach(function (d) { d.en = LABELS.en["fkey." + d.id]; d.el = LABELS.el["fkey." + d.id]; });

  // Combos Files keeps for itself (the list's own keys) and the ones
  // the browser keeps (a page never gets them).
  var FIXED = ["Ctrl+A", "Ctrl+C", "Ctrl+X", "Ctrl+V", "Ctrl+Z", "Ctrl+Y", "Ctrl+Shift+Z",
               "Ctrl+S", "Ctrl+Shift+I", "Alt+Up", "Alt+Left", "Alt+Right"];
  var BROWSER = ["Ctrl+T", "Ctrl+W", "Ctrl+N", "Ctrl+Shift+T", "Ctrl+Shift+W", "Ctrl+Tab",
                 "Ctrl+Q", "Ctrl+P", "Ctrl+R", "Ctrl+Shift+R", "Ctrl+Shift+Q", "Alt+F4", "F11", "F12", "Ctrl+Shift+J"];

  var KEY_RE = /^([A-Z]|[0-9]|F([1-9]|1[0-2])|Enter|Up|Left|Right)$/;

  // The physical key of an event, as a combo part, or "".
  function keyName(e) {
    var c = (e && e.code) || "";
    if (/^Key[A-Z]$/.test(c)) return c.charAt(3);
    if (/^Digit[0-9]$/.test(c)) return c.charAt(5);
    if (/^F([1-9]|1[0-2])$/.test(c)) return c;
    if (c === "Enter" || c === "NumpadEnter") return "Enter";
    if (c === "ArrowUp") return "Up";
    if (c === "ArrowLeft") return "Left";
    if (c === "ArrowRight") return "Right";
    // engines without e.code
    var k = (e && e.key) || "";
    if (/^F([1-9]|1[0-2])$/.test(k)) return k;
    if (k === "Enter") return "Enter";
    if (/^[a-zA-Z0-9]$/.test(k)) return k.toUpperCase();
    return "";
  }
  // "Ctrl+Alt+Shift+K" in that order; Cmd counts as Ctrl.
  function comboOf(e) {
    var k = keyName(e);
    if (!k) return "";
    return (e.ctrlKey || e.metaKey ? "Ctrl+" : "") + (e.altKey ? "Alt+" : "") + (e.shiftKey ? "Shift+" : "") + k;
  }
  // A combo as written by hand or stored: the canonical spelling, or "".
  function canon(s) {
    if (typeof s !== "string") return "";
    var parts = s.split("+").map(function (x) { return x.trim(); }).filter(Boolean);
    if (!parts.length || parts.length > 4) return "";
    var k = parts.pop();
    if (/^[a-z]$/.test(k)) k = k.toUpperCase();
    if (!KEY_RE.test(k)) return "";
    var m = { Ctrl: false, Alt: false, Shift: false }, ok = true;
    parts.forEach(function (p) {
      var q = p === "Cmd" || p === "Meta" ? "Ctrl" : p;
      if (!Object.prototype.hasOwnProperty.call(m, q) || m[q]) ok = false;
      else m[q] = true;
    });
    if (!ok) return "";
    return (m.Ctrl ? "Ctrl+" : "") + (m.Alt ? "Alt+" : "") + (m.Shift ? "Shift+" : "") + k;
  }
  // Why a combo cannot be a Files key: "" = it can.
  //   shell: Ctrl+Alt+Shift+… is orOS's; plain: a letter or digit
  //   without Ctrl or Alt types (jump to a name); fixed: one of Files'
  //   own keys; browser: the browser keeps it.
  function refuse(combo) {
    var c = canon(combo);
    if (!c) return "plain";
    if (/^Ctrl\+Alt\+Shift\+/.test(c)) return "shell";
    var k = c.split("+").pop();
    var hasCA = /^(Ctrl|Alt)\+/.test(c);
    if (/^[A-Z0-9]$/.test(k) && !hasCA) return "plain";
    if ((k === "Enter" || k === "Up" || k === "Left" || k === "Right") && !/Alt\+/.test(c) && !/Ctrl\+/.test(c)) return "plain";
    if (FIXED.indexOf(c) !== -1) return "fixed";
    if (BROWSER.indexOf(c) !== -1) return "browser";
    return "";
  }
  function defOf(id) {
    for (var i = 0; i < DEFS.length; i++) if (DEFS[i].id === id) return DEFS[i];
    return null;
  }
  // Stored map, cleaned: known ids only, canonical combos or "".
  function clean(v) {
    var out = {};
    if (!v || typeof v !== "object" || Array.isArray(v)) return out;
    DEFS.forEach(function (d) {
      if (!Object.prototype.hasOwnProperty.call(v, d.id)) return;
      var raw = v[d.id];
      if (raw === "") { out[d.id] = ""; return; }
      var c = canon(raw);
      if (c && c !== d.def && !refuse(c)) out[d.id] = c;
    });
    return out;
  }
  // The table now: [{ id, combo ("" = off), def, en, el }]. Two ids on
  // one combo (a hand-edited map): the first keeps it.
  function table(map) {
    map = clean(map);
    var used = {};
    return DEFS.map(function (d) {
      var c = Object.prototype.hasOwnProperty.call(map, d.id) ? map[d.id] : d.def;
      if (c && used[c]) c = "";
      if (c) used[c] = true;
      return { id: d.id, combo: c, def: d.def, en: d.en, el: d.el };
    });
  }
  // Give id the combo ("" = off). Another Files key on it: refused
  // unless swap (then that one takes id's combo). Returns
  // { map, ok, taken, why }.
  function set(map, id, combo, swap) {
    map = clean(map);
    var d = defOf(id);
    if (!d) return { map: map, ok: false, why: "id" };
    var c = combo === "" ? "" : canon(combo);
    if (combo !== "" && !c) return { map: map, ok: false, why: "plain" };
    var why = c ? refuse(c) : "";
    if (why) return { map: map, ok: false, why: why };
    var tab = table(map), mine = "";
    tab.forEach(function (x) { if (x.id === id) mine = x.combo; });
    if (mine === c) return { map: map, ok: false, why: "same" };
    var other = null;
    if (c) tab.forEach(function (x) { if (x.combo === c && x.id !== id) other = x; });
    if (other && !swap) return { map: map, ok: false, why: "taken", taken: other.id };
    function put(def, v) {
      if (v === def.def) delete map[def.id];
      else map[def.id] = v;
    }
    put(d, c);
    if (other) put(defOf(other.id), mine);
    return { map: clean(map), ok: true };
  }
  function read(store) {
    store = store || (typeof localStorage !== "undefined" ? localStorage : null);
    try { return clean(JSON.parse((store && store.getItem(KEY)) || "null")); } catch (e) { return {}; }
  }
  function write(map, store) {
    store = store || (typeof localStorage !== "undefined" ? localStorage : null);
    map = clean(map);
    try {
      if (Object.keys(map).length) store.setItem(KEY, JSON.stringify(map));
      else store.removeItem(KEY);
    } catch (e) {}
    cache = null;
    return map;
  }
  var cache = null;
  function current() {
    if (!cache) {
      cache = {};
      table(read()).forEach(function (x) { cache[x.id] = x.combo; });
    }
    return cache;
  }
  function forget() { cache = null; }
  // Does this key event mean the Files key id (as the person set it)?
  function is(e, id) {
    var c = current()[id];
    return !!c && comboOf(e) === c;
  }
  // The combo shown for id now ("" = off).
  function comboFor(id) { return current()[id] || ""; }
  // Show a combo: arrows as arrows.
  function show(c) {
    return String(c || "").replace(/\bUp$/, "\u2191").replace(/\bLeft$/, "\u2190").replace(/\bRight$/, "\u2192");
  }

  if (typeof window !== "undefined") {
    window.addEventListener("storage", function (ev) { if (!ev.key || ev.key === KEY) cache = null; });
  }

  var api = {
    KEY: KEY, DEFS: DEFS, FIXED: FIXED, BROWSER: BROWSER,
    keyName: keyName, comboOf: comboOf, canon: canon, refuse: refuse, clean: clean,
    table: table, set: set, read: read, write: write, is: is, comboFor: comboFor,
    forget: forget, show: show
  };
  root.OrosFilesKeys = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : this);
