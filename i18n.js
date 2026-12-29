// ============================================================
// orOS Core — Languages beyond English and Greek (i18n packs)
// English and Greek live inline in every app ({ en: {…}, el: {…} })
// and are untouched by this file. Any other language is a folder of
// packs, i18n/<code>/<app>.js, written by translators:
//   orosPack("fr", "notes", { "tree.empty": "Aucune page pour l'instant" });
// A pack is data only: strings, nothing else (tests/i18n.test.js
// rejects anything that is not a plain JSON object of strings). A
// value is used only when it carries the same {placeholders} and the
// same HTML tags as the English one, so a translation can never add
// markup to an innerHTML. Every missing key falls back to English.
//
// Loading: an app's index.html loads this file FIRST, with its id:
//   <script src="../i18n.js" data-app="notes"></script>
// For a pack language, the pack script is written right after it,
// so it runs before the app's own scripts (app init stays
// synchronous). English and Greek load nothing extra. A missing pack
// (offline, not translated yet) simply means English.
// The service worker keeps packs in their own cache across releases
// (sw.js LANG_CACHE); the shell fetches the chosen language's files
// once per release (i18n/<code>/manifest.json, see
// .github/i18n/coverage.js).
// Versioning: orOS-wide version lives ONLY in shell.js.
// ============================================================

// App data out of localStorage (SY-IDB, wave W1, 2026-12-07; Bible
// Part II "SY-IDB"). All orOS apps share one localStorage of 5,242,880
// characters per origin (R30); Chris's PC was at 97%. The data of the
// apps in MOVED lives in IndexedDB "oros-appstore" (store "kv", key =
// the old localStorage key, value { id, t }) instead. Every reader keeps
// calling localStorage.getItem/setItem/removeItem: this window's
// Storage methods are wrapped for the moved keys only, so the apps, the
// sync engine, the Gate and the Assistant need no change.
//   - Reads are synchronous: the top window holds the texts in memory;
//     an app frame of the same origin uses the top's memory. The tab's
//     sessionStorage keeps a packed copy ("oros-as:<key>", the same
//     LZW as the sync mailbox) so a reload reads it at once.
//   - A tab whose sessionStorage has no copy yet (a new tab, a new
//     window, a single app on its own) stops loading the page, reads
//     IndexedDB, keeps the copy and loads again (once per tab).
//   - Writes go to memory and the tab copy at once and to IndexedDB
//     right after; other tabs are told (BroadcastChannel) and fire a
//     "storage" event in their windows, as localStorage did.
//   - The move: a key still in localStorage goes to IndexedDB and is
//     removed from localStorage only after IndexedDB took it. A key
//     found in localStorage after the move (an older orOS wrote it)
//     is never written over the moved data: it waits in the sync
//     engine's import list (oros-import-carry, SY-IMP) and the app's
//     own merge joins it when the app opens.
//   - localStorage "oros-appstore" = { id, keys }: a record of another
//     id counts for nothing, so whatever clears this device's orOS keys
//     (a factory reset, which also deletes the database) also drops it.
//   - Without IndexedDB, BroadcastChannel or sessionStorage, nothing
//     changes: localStorage as before.
(function (root) {
  "use strict";
  var MOVED = {
    "oros-bookmarks-data": "bookmarks", "oros-notes-data": "notes", "oros-kanban-data": "kanban", "oros-crm-data": "crm", "oros-contacts-data": "contacts",
    "oros-passwords-vault": "passwords",               // W6: ciphertext + public header, as it syncs
    "oros-remote-carry": "",                            // W6: sync's mailbox (no app merges it: a copy of the cloud)
    // Wave B (2026-12-26): synced app data under another key than oros-<app>-data
    "oros-montage": "montage", "oros-typing-texts": "", "oros-gate-changes": "gatechanges", "oros-gate-digest": "gatedigest", "oros-continue": "" };
  // key -> sync slice name (W1 Bookmarks, W2 Notes, W3 Kanban, W4 CRM, W5 Contacts, W6 Passwords + mailbox;
  // "" = ask the sync registry). Wave B: every oros-<app>-data key too (PAT, the name sync.js gives
  // such a key, sliceNameOfKey), so all of an app's data leaves localStorage, also an app added later.
  var PAT = /^oros-[a-z0-9]+(?:-[a-z0-9]+)*-data$/;
  function isMoved(k) { return Object.prototype.hasOwnProperty.call(MOVED, k) || PAT.test(k); }
  var BAK = "oros-appstore-bak", BAK_DAYS = 30;       // the text each key had in localStorage before it moved
  var MARK = "oros-appstore", DB = "oros-appstore", SS = "oros-as:", SS_AT = "oros-as:@", SS_TRY = "oros-as:try", SS_BOOT = "oros-as:boot", SS_DIRTY = "oros-as:dirty";
  var PACKED = "\u0001Z1", RAW = "\u0001R1";
  var w = root, ls, ss, proto;
  try { ls = w.localStorage; ss = w.sessionStorage; proto = w.Storage && w.Storage.prototype; } catch (e) { return; }
  if (!ls || !ss || !proto || w.__orosAS) return;
  var IDB = null;
  try { IDB = w.indexedDB || null; } catch (e) { IDB = null; }
  if (!IDB || typeof w.BroadcastChannel !== "function") return;

  // ---- LZW pack (the sync mailbox's format, sync.js SY-Z) ----
  function lzPack(s) {
    s = String(s);
    var n = s.length, single = new Map(), trie = new Map(), size = 3;
    var out = [], chunk = [], buf = 0, nb = 0;
    function put(v, wd) {
      buf = buf * Math.pow(2, wd) + v;
      nb += wd;
      while (nb >= 15) {
        nb -= 15;
        var m = Math.pow(2, nb), ch = Math.floor(buf / m);
        buf -= ch * m;
        chunk.push(ch + 32);
        if (chunk.length === 8192) { out.push(String.fromCharCode.apply(null, chunk)); chunk = []; }
      }
    }
    function width() { return 32 - Math.clz32(size - 1); }
    var i = 0, prev = -1;
    while (i < n) {
      var c = s.charCodeAt(i), code = single.get(c), k;
      if (code === undefined) {
        var wd = width();
        if (c < 256) { put(0, wd); put(c, 8); } else { put(1, wd); put(c, 16); }
        i++;
        if (prev >= 0) { k = prev * 65536 + c; if (!trie.has(k)) trie.set(k, size); size++; }
        single.set(c, size); code = size++;
      } else {
        i++;
        while (i < n) {
          var nx = trie.get(code * 65536 + s.charCodeAt(i));
          if (nx === undefined) break;
          code = nx; i++;
        }
        put(code, width());
        if (prev >= 0) { k = prev * 65536 + c; if (!trie.has(k)) trie.set(k, size); size++; }
      }
      prev = code;
    }
    put(2, width());
    if (nb > 0) chunk.push(buf * Math.pow(2, 15 - nb) + 32);
    out.push(String.fromCharCode.apply(null, chunk));
    return out.join("");
  }
  function lzUnpack(z) {
    z = String(z);
    var pos = 0, buf = 0, nb = 0, dict = [null, null, null], parts = [], prev = null;
    function get(wd) {
      var v = 0;
      while (wd-- > 0) {
        if (nb === 0) {
          if (pos >= z.length) throw new Error("lz-short");
          buf = z.charCodeAt(pos++) - 32;
          if (buf < 0 || buf > 32767) throw new Error("lz-char");
          nb = 15;
        }
        nb--;
        v = (v << 1) | ((buf >>> nb) & 1);
      }
      return v;
    }
    for (;;) {
      var code = get(32 - Math.clz32(dict.length - 1)), str;
      if (code === 2) break;
      if (code < 2) {
        str = String.fromCharCode(get(code === 0 ? 8 : 16));
        if (prev !== null) dict.push(prev + str);
        dict.push(str);
      } else {
        str = dict[code];
        if (str === undefined || str === null) throw new Error("lz-code");
        if (prev !== null) dict.push(prev + str.charAt(0));
      }
      parts.push(str);
      prev = str;
    }
    return parts.join("");
  }

  var oGet = proto.getItem, oSet = proto.setItem, oRemove = proto.removeItem;
  function lsGet(k) { try { return oGet.call(ls, k); } catch (e) { return null; } }
  function readMark() {
    try { var m = JSON.parse(lsGet(MARK) || "null"); return m && typeof m.id === "string" && Array.isArray(m.keys) ? m : null; } catch (e) { return null; }
  }
  // the keys this window's localStorage holds that belong in IndexedDB
  function lsMoved() {
    var out = [];
    try { for (var i = 0; i < ls.length; i++) { var k = ls.key(i); if (k !== null && isMoved(k)) out.push(k); } } catch (e) {}
    return out;
  }
  function newId() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }

  // ---- the store this window uses (the top's, when it has one) ----
  var top = null;
  try { if (w.top && w.top !== w && w.top.__orosAS && w.top.location.origin === w.location.origin) top = w.top.__orosAS; } catch (e) { top = null; }
  var store = top || makeStore();
  if (!store) return;                                 // stopped for the move, or off
  try { Object.defineProperty(w, "__orosAS", { value: store, configurable: true }); } catch (e) { return; }

  function makeStore() {
    if (lsGet("oros-reset-db") === "1") return null;  // a factory reset finishes first (shell.js stage 2)
    var mark = readMark(), keys = Object.keys(MOVED);
    var waiting = lsMoved();
    var at = null;
    try { at = JSON.parse(ss.getItem(SS_AT) || "null"); } catch (e) { at = null; }
    var have = !!(mark && at && at.id === mark.id);
    // All moved and nothing new in localStorage: no IndexedDB yet (a
    // first start, or a device without these apps' data): start here.
    if (!mark && !waiting.length) {
      mark = { id: newId(), keys: keys, pat: 1 };
      try { oSet.call(ls, MARK, JSON.stringify(mark)); ss.setItem(SS_AT, JSON.stringify({ id: mark.id })); } catch (e) { return null; }
      have = true;
    }
    var allKnown = mark && mark.pat === 1 && keys.every(function (k) { return mark.keys.indexOf(k) !== -1; });
    // Wave B: a text that reached localStorage again right after this
    // tab's move (a script that writes before this one on every load)
    // waits for the next minute's load instead of a reload each time;
    // the store's copy is the truth meanwhile, as for any moved key.
    var booted = 0;
    try { booted = +ss.getItem(SS_BOOT) || 0; } catch (e) {}
    if (have && allKnown && (!waiting.length || Date.now() - booted < 60000)) return liveStore(mark);
    // The tab has no copy, a key is new, or an older orOS wrote one:
    // read IndexedDB first, then load again (once per tab and minute).
    var tried = 0;
    try { tried = +ss.getItem(SS_TRY) || 0; } catch (e) {}
    if (Date.now() - tried < 60000) return null;      // the last try failed: localStorage as before
    try { ss.setItem(SS_TRY, String(Date.now())); } catch (e) { return null; }
    try { if (typeof w.stop === "function") w.stop(); } catch (e) {}
    try { w.document.documentElement.style.visibility = "hidden"; } catch (e) {}
    bootstrap(mark, keys, waiting).then(function () {
      try { ss.removeItem(SS_TRY); } catch (e) {}
    }, function () {}).then(function () { w.location.reload(); });
    return null;
  }

  function openDb(name) {
    return new Promise(function (ok, no) {
      var r;
      try { r = IDB.open(name || DB, 1); } catch (e) { no(e); return; }
      r.onupgradeneeded = function () { try { r.result.createObjectStore("kv"); } catch (e) {} };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { no(r.error || new Error("idb")); };
      r.onblocked = function () { no(new Error("idb blocked")); };
    });
  }
  function getAll(db, keys) {
    return new Promise(function (ok, no) {
      var out = {}, st;
      try { var tx = db.transaction("kv", "readonly"); st = tx.objectStore("kv"); tx.oncomplete = function () { ok(out); }; tx.onerror = tx.onabort = function () { no(tx.error || new Error("idb")); }; }
      catch (e) { no(e); return; }
      keys.forEach(function (k) { var g = st.get(k); g.onsuccess = function () { out[k] = g.result; }; });
    });
  }
  // every key the store holds (real IndexedDB: getAllKeys; else none known)
  function listKeys(db) {
    return new Promise(function (ok) {
      try {
        var st = db.transaction("kv", "readonly").objectStore("kv");
        if (typeof st.getAllKeys !== "function") { ok([]); return; }
        var r = st.getAllKeys();
        r.onsuccess = function () { ok((r.result || []).map(String)); };
        r.onerror = function () { ok([]); };
      } catch (e) { ok([]); }
    });
  }
  function putAll(db, recs) {
    return new Promise(function (ok, no) {
      try {
        var tx = db.transaction("kv", "readwrite"), st = tx.objectStore("kv");
        Object.keys(recs).forEach(function (k) { st.put(recs[k], k); });
        tx.oncomplete = function () { ok(); };
        tx.onerror = tx.onabort = function () { no(tx.error || new Error("idb")); };
      } catch (e) { no(e); }
    });
  }
  // An older orOS wrote a moved key: its data waits for the app's merge.
  function sliceOf(k) {
    if (MOVED[k]) return MOVED[k];
    try {
      var reg = JSON.parse(lsGet("oros-slices") || "null") || {};
      for (var n in reg) if (Object.prototype.hasOwnProperty.call(reg, n) && reg[n] === k) return n;
    } catch (e) {}
    var m = /^oros-([a-z]{2,30})-data$/.exec(k);      // as sync.js sliceNameOfKey
    return m ? m[1] : "";
  }
  function toImport(k, text) {
    var name = k === "oros-remote-carry" ? "" : sliceOf(k), data;
    if (!name) return k === "oros-remote-carry";   // the mailbox: the next pull fills it again; anything else: the backup keeps it
    try { data = JSON.parse(text); } catch (e) { return false; }
    if (!data || typeof data !== "object") return true;   // nothing to keep
    var imp = {};
    try { imp = JSON.parse(lsGet("oros-import-carry") || "{}") || {}; } catch (e) { imp = {}; }
    if (!Array.isArray(imp[name])) imp[name] = [];
    imp[name].push(data);
    try { oSet.call(ls, "oros-import-carry", JSON.stringify(imp)); return true; } catch (e) { return false; }
  }
  // Wave B: before a text leaves localStorage, a copy of it goes to
  // IndexedDB "oros-appstore-bak" (store "kv", key "<key>@<ms>", value
  // { k, at, t }), kept BAK_DAYS days (Settings › Device downloads it).
  // Nothing leaves localStorage unless that copy and the move were
  // both written; a later text an older orOS wrote that no app merge
  // takes (no slice name, not JSON) is kept there too, never dropped.
  function backUp(recs) {
    var ks = Object.keys(recs);
    if (!ks.length) return Promise.resolve();
    return openDb(BAK).then(function (db) {
      return putAll(db, recs).then(function () { try { db.close(); } catch (e) {} }, function (e) { try { db.close(); } catch (e2) {} throw e; });
    });
  }
  function bakPrune() {
    var old = Date.now() - BAK_DAYS * 86400000;
    return openDb(BAK).then(function (db) {
      return listKeys(db).then(function (ks) {
        var gone = ks.filter(function (k) { var at = +String(k).split("@").pop(); return !(at > old); });
        if (!gone.length) { try { db.close(); } catch (e) {} return; }
        return new Promise(function (ok) {
          try {
            var tx = db.transaction("kv", "readwrite"), st = tx.objectStore("kv");
            gone.forEach(function (k) { st.delete(k); });
            tx.oncomplete = tx.onerror = tx.onabort = function () { try { db.close(); } catch (e) {} ok(); };
          } catch (e) { ok(); }
        });
      });
    }).catch(function () {});
  }
  function bootstrap(mark, keys, waiting) {
    var id = mark ? mark.id : newId(), now = Date.now();
    return openDb().then(function (db) {
      return listKeys(db).then(function (inDb) {
        var all = keys.slice();
        inDb.concat(waiting || []).forEach(function (k) { if (isMoved(k) && all.indexOf(k) === -1) all.push(k); });
        return getAll(db, all).then(function (got) { return { db: db, all: all, got: got }; });
      });
    }).then(function (r) {
      var db = r.db, all = r.all, got = r.got;
      var put = {}, gone = [], copy = {}, bak = {}, dirty = dirtyRead(), at = null;
      try { at = JSON.parse(ss.getItem(SS_AT) || "null"); } catch (e) { at = null; }
      var mineTab = !!(at && at.id === id);
      Object.keys(dirty).forEach(function (k) { if (isMoved(k) && all.indexOf(k) === -1) all.push(k); });
      all.forEach(function (k) {
        var rec = got[k], mine = rec && rec.id === id && typeof rec.t === "string" ? rec.t : null;
        if (mineTab && dirty[k]) { var tc = ssRead(k); if (tc !== mine) { mine = tc; put[k] = { id: id, t: tc }; } }   // this tab's unconfirmed save
        var old = lsGet(k);
        if (old !== null) {
          if (mine === null) { mine = old; put[k] = { id: id, t: old }; bak[k + "@" + now] = { k: k, at: now, t: old }; }
          else if (old !== mine && !toImport(k, old)) bak[k + "@" + now] = { k: k, at: now, t: old, later: 1 };   // never over the moved data, never lost
          gone.push(k);
        }
        copy[k] = mine;
      });
      return backUp(bak).then(function () {
        return Object.keys(put).length ? putAll(db, put) : null;
      }).then(function () {
        try { db.close(); } catch (e) {}
        // the tab's copy first: what does not fit leaves localStorage as it is
        all.forEach(function (k) { if (!ssKeep(k, copy[k])) throw new Error("the tab copy does not fit"); });
        var listed = keys.slice();
        all.forEach(function (k) { if (copy[k] !== null && listed.indexOf(k) === -1) listed.push(k); });
        oSet.call(ls, MARK, JSON.stringify({ id: id, keys: listed, pat: 1 }));
        gone.forEach(function (k) { try { oRemove.call(ls, k); } catch (e) {} });
        ss.setItem(SS_AT, JSON.stringify({ id: id }));
        try { ss.removeItem(SS_DIRTY); } catch (e) {}
        try { ss.setItem(SS_BOOT, String(Date.now())); } catch (e) {}
        bakPrune();
      }, function (e) { try { db.close(); } catch (e2) {} throw e; });
    });
  }

  // The tab's copy; when it does not fit, the next load reads IndexedDB again.
  function ssKeep(k, text) {
    try {
      if (text === null) ss.removeItem(SS + k);
      else if (text.indexOf(PACKED) === 0) ss.setItem(SS + k, RAW + text);   // packed already (the mailbox)
      else ss.setItem(SS + k, PACKED + lzPack(text));
      return true;
    } catch (e) {
      try { ss.removeItem(SS + k); ss.removeItem(SS_AT); } catch (e2) {}
      return false;
    }
  }
  // Keys this tab wrote that IndexedDB has not confirmed yet ({ key: 1 }):
  // a reload right after a save (before the write landed) must keep the
  // tab copy and send it again, never take IndexedDB's older text.
  function dirtyRead() {
    try { var d = JSON.parse(ss.getItem(SS_DIRTY) || "null"); return d && typeof d === "object" ? d : {}; } catch (e) { return {}; }
  }
  function dirtyMark(ks, on) {
    var d = dirtyRead(), ch = false;
    ks.forEach(function (k) { if (on && !d[k]) { d[k] = 1; ch = true; } else if (!on && d[k]) { delete d[k]; ch = true; } });
    if (!ch) return;
    try { if (Object.keys(d).length) ss.setItem(SS_DIRTY, JSON.stringify(d)); else ss.removeItem(SS_DIRTY); } catch (e) {}
  }
  function ssRead(k) {
    var raw = null;
    try { raw = ss.getItem(SS + k); } catch (e) { raw = null; }
    if (raw === null) return null;
    if (raw.indexOf(RAW) === 0) return raw.slice(RAW.length);
    try { return raw.indexOf(PACKED) === 0 ? lzUnpack(raw.slice(PACKED.length)) : raw; } catch (e) { return null; }
  }

  function liveStore(mark) {
    var mem = {}, loaded = {}, chan = null, dbP = null, queue = {}, pending = {}, gen = {}, flushing = false, wins = [];
    try { chan = new w.BroadcastChannel("oros-appstore"); } catch (e) { chan = null; }
    function db() {
      if (!dbP) {
        dbP = openDb();
        dbP.then(function (d) { d.onversionchange = function () { try { d.close(); } catch (e) {} dbP = null; }; }, function () { dbP = null; });
      }
      return dbP;
    }
    function get(k) {
      if (!loaded[k]) { mem[k] = ssRead(k); loaded[k] = true; }
      return mem[k];
    }
    // the moved keys that hold a text (the tab copies and this tab's writes)
    function keysHeld() {
      var out = [];
      try {
        for (var i = 0; i < ss.length; i++) {
          var sk = ss.key(i);
          if (sk && sk.indexOf(SS) === 0 && sk !== SS_AT && sk !== SS_TRY && sk !== SS_BOOT && sk !== SS_DIRTY && isMoved(sk.slice(SS.length))) out.push(sk.slice(SS.length));
        }
      } catch (e) {}
      Object.keys(mem).forEach(function (k) { if (out.indexOf(k) === -1) out.push(k); });
      return out.filter(function (k) { return get(k) !== null; });
    }
    function flush() {
      if (flushing) return;
      var recs = queue, ks = Object.keys(recs);
      if (!ks.length) return;
      queue = {};
      flushing = true; pending = recs;
      db().then(function (d) { return putAll(d, recs); }).then(function () {
        flushing = false; pending = {};
        dirtyMark(ks.filter(function (k) { return !queue[k]; }), false);
        if (chan) { try { chan.postMessage({ id: mark.id, keys: ks }); } catch (e) {} }
        flush();
      }, function (e) {
        flushing = false; pending = {};
        ks.forEach(function (k) { if (!queue[k]) queue[k] = recs[k]; });   // tried again soon
        setTimeout(flush, 2000);
        try { console.error("[orOS] app data could not be written to IndexedDB:", e); } catch (e2) {}
      });
    }
    // src: the window that wrote; the other windows of this tab get a
    // "storage" event, as they did when localStorage changed.
    function set(k, text, src) {
      text = text === null ? null : String(text);
      var was = get(k);
      mem[k] = text; loaded[k] = true; gen[k] = (gen[k] || 0) + 1;
      ssKeep(k, text);
      dirtyMark([k], true);
      queue[k] = { id: mark.id, t: text };
      Promise.resolve().then(flush);
      if (was !== text) fire(k, was, text, src);
    }
    // Another tab wrote: read it, keep it, tell this tab's windows. A
    // key this tab is still writing keeps this tab's text (its write
    // reaches IndexedDB after the other one and the other tab hears it).
    function refresh(ks) {
      ks = ks.filter(isMoved);
      if (!ks.length) return;
      var at = {};
      ks.forEach(function (k) { at[k] = gen[k] || 0; });
      db().then(function (d) { return getAll(d, ks); }).then(function (got) {
        ks.forEach(function (k) {
          if ((gen[k] || 0) !== at[k] || queue[k] || (flushing && pending[k])) return;
          var rec = got[k], text = rec && rec.id === mark.id && typeof rec.t === "string" ? rec.t : null;
          var was = get(k);
          if (text === was) return;
          mem[k] = text; loaded[k] = true;
          ssKeep(k, text);
          fire(k, was, text);
        });
      }, function () {});
    }
    if (chan) chan.onmessage = function (ev) {
      var m = ev && ev.data;
      if (!m || m.id !== mark.id || !Array.isArray(m.keys)) return;
      refresh(m.keys);
    };
    // The tab's copy may be older than IndexedDB (another tab wrote
    // while this one was loading, or the page came back from the
    // back/forward cache): read it once now and on every return.
    function refreshAll() {
      db().then(listKeys, function () { return []; }).then(function (inDb) {
        var ks = Object.keys(MOVED).concat(keysHeld());
        inDb.forEach(function (k) { if (ks.indexOf(k) === -1) ks.push(k); });
        refresh(ks);
      });
    }
    // a write the last page of this tab did not finish goes again first
    Object.keys(dirtyRead()).forEach(function (k) { if (isMoved(k)) queue[k] = { id: mark.id, t: get(k) }; });
    if (Object.keys(queue).length) flush();
    refreshAll();
    try { w.addEventListener("pageshow", function (e) { if (e && e.persisted) refreshAll(); }); } catch (e) {}
    // MEM-1: closed frames leave the list at once.
    function prune() { wins = wins.filter(function (x) { try { return !x.closed && !!x.document; } catch (e) { return false; } }); }
    function fire(k, was, now, src) {
      prune();
      wins.forEach(function (x) {
        if (x === src) return;
        try {
          var ev = new x.StorageEvent("storage", { key: k, oldValue: was, newValue: now, url: String(x.location.href), storageArea: x.localStorage });
          x.dispatchEvent(ev);
        } catch (e) {}
      });
    }
    return {
      v: 1, id: mark.id,
      moved: isMoved,
      // Wave B: code that lists localStorage (Atelier's file check, Discover) lists these too
      keys: keysHeld,
      get: get, set: set,
      join: function (x) { prune(); if (wins.indexOf(x) === -1) wins.push(x); },
      leave: function (x) { wins = wins.filter(function (y) { return y !== x; }); prune(); },
      // Settings › Device: characters per moved key (in IndexedDB now)
      sizes: function () { var o = {}; keysHeld().forEach(function (k) { o[k] = get(k).length; }); return o; },
      // Wave B: the copies kept from before the move → Promise of [{ k, at, t, later? }], oldest first
      backups: function () {
        return openDb(BAK).then(function (d) {
          return listKeys(d).then(function (ks) { return getAll(d, ks); }).then(function (got) {
            try { d.close(); } catch (e) {}
            return Object.keys(got).map(function (k) { return got[k]; }).filter(function (r) { return r && typeof r.t === "string"; })
              .sort(function (a, b) { return a.at - b.at; });
          });
        }).catch(function () { return []; });
      },
      flushed: function () { return new Promise(function (ok) { (function look(n) { if ((!flushing && !Object.keys(queue).length) || n > 200) ok(); else setTimeout(function () { look(n + 1); }, 25); })(0); }); }
    };
  }

  // ---- this window's localStorage, for the moved keys only ----
  store.join(w);
  if (store === top && store.leave) w.addEventListener("pagehide", function () { store.leave(w); });
  proto.getItem = function (k) {
    if (this === ls && store.moved(String(k))) return store.get(String(k));
    return oGet.apply(this, arguments);
  };
  proto.setItem = function (k, v) {
    if (this === ls && store.moved(String(k))) { store.set(String(k), String(v), w); return; }
    return oSet.apply(this, arguments);
  };
  proto.removeItem = function (k) {
    if (this === ls && store.moved(String(k))) { store.set(String(k), null, w); return; }
    return oRemove.apply(this, arguments);
  };
})(window);

// Reduce motion (A11Y-FX W2): while oros-a11y.motion is on, matchMedia
// answers prefers-reduced-motion as "reduce" (Bible A11Y-FX).
(function (root) {
  "use strict";
  function motionShim(w) {
    if (!w || typeof w.matchMedia !== "function" || w.__orosMotion) return;
    var real = w.matchMedia.bind(w), watched = [];
    w.__orosRealMatchMedia = real;
    function stored() {
      try { var v = JSON.parse(w.localStorage.getItem("oros-a11y") || "null"); return !!(v && v.motion === true); }
      catch (e) { return false; }
    }
    var on = stored();
    function kind(q) {
      var s = String(q).replace(/\s+/g, "").toLowerCase();
      if (s === "(prefers-reduced-motion:reduce)" || s === "(prefers-reduced-motion)") return "reduce";
      if (s === "(prefers-reduced-motion:no-preference)") return "none";
      return "";
    }
    w.matchMedia = function (q) {
      var mql = real(q), k = kind(q);
      if (!k) return mql;
      var ls = [], fake = { media: mql.media, onchange: null };
      var val = function () { return on ? k === "reduce" : mql.matches; };
      Object.defineProperty(fake, "matches", { get: val, enumerable: true });
      var last = val();
      fake.__fire = function () {
        var now = val();
        if (now === last) return;
        last = now;
        var ev = { type: "change", matches: now, media: fake.media };
        if (typeof fake.onchange === "function") { try { fake.onchange(ev); } catch (e) {} }
        ls.slice().forEach(function (f) { try { f.call(fake, ev); } catch (e) {} });
      };
      fake.addEventListener = function (t, f) {
        if (t !== "change" || typeof f !== "function") return;
        if (ls.indexOf(f) === -1) ls.push(f);
        if (watched.indexOf(fake) === -1) {
          watched.push(fake);
          try {
            if (mql.addEventListener) mql.addEventListener("change", fake.__fire);
            else if (mql.addListener) mql.addListener(fake.__fire);
          } catch (e) {}
        }
      };
      fake.removeEventListener = function (t, f) { ls = ls.filter(function (x) { return x !== f; }); };
      fake.addListener = function (f) { fake.addEventListener("change", f); };
      fake.removeListener = function (f) { fake.removeEventListener("change", f); };
      fake.dispatchEvent = function () { return true; };
      return fake;
    };
    function refresh() {
      on = stored();
      watched.forEach(function (f) { f.__fire(); });
    }
    try { w.addEventListener("storage", function (e) { if (!e || !e.key || e.key === "oros-a11y") refresh(); }); } catch (e) {}
    w.__orosMotion = { refresh: refresh, on: function () { return on; } };
  }
  root.__orosMotionShim = motionShim;
  motionShim(root);
})(window);

// i18n-inline-ok: language names in their own language (LANGS) are data
(function () {
  "use strict";
  if (window.orosI18n) return;

  // ---- Languages (data: edited by .github/i18n/new-language.js) ----
  // code: BCP 47 language code, also the folder name in i18n/.
  // name: the language's own name. locale: dates and numbers.
  // status: "full" (shown), "partial" (shown, marked partly
  // translated) or "hidden" (only ?lang=<code>, while the shell,
  // Settings and Help are not translated yet).
  var LANGS = [
    { code: "en", name: "English",  locale: "en-GB", dir: "ltr", status: "full" },
    { code: "el", name: "Ελληνικά", locale: "el-GR", dir: "ltr", status: "full" }
  ];
  // ---- end of languages ----

  var INLINE = { en: true, el: true };
  var packs = {};          // packs[code][app] = { key: string }
  var CODE_RE = /^[a-z]{2,3}(-[A-Z]{2})?$/;
  var APP_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;

  function info(code) {
    for (var i = 0; i < LANGS.length; i++) if (LANGS[i].code === code) return LANGS[i];
    return null;
  }
  function known(code) { return typeof code === "string" && !!info(code); }

  // The active language: the shell's (window.orosLang, or the parent
  // frame's), then ?lang= on the top window, then the stored choice.
  function lang() {
    var c = null;
    try { if (known(window.orosLang)) c = window.orosLang; } catch (e) {}
    if (!c) try { if (window.parent !== window && known(window.parent.orosLang)) c = window.parent.orosLang; } catch (e) {}
    if (!c && window.top === window) {
      var m = /[?&]lang=([A-Za-z-]{2,6})(?:&|$)/.exec(location.search);
      if (m && known(m[1])) c = m[1];
    }
    if (!c) try { var s = localStorage.getItem("oros-lang"); if (known(s)) c = s; } catch (e) {}
    return c || "en";
  }

  // "el" or "en": for code that still picks between two inline
  // strings (lang === "el" ? … : …). A pack language reads English there.
  function base(code) { return (code || lang()) === "el" ? "el" : "en"; }

  function locale(code) { var i = info(code || lang()); return i ? i.locale : "en-GB"; }
  function dir(code) { var i = info(code || lang()); return i && i.dir === "rtl" ? "rtl" : "ltr"; }

  // Languages a picker offers: every shown one, plus the active one.
  function choices() {
    var cur = lang();
    return LANGS.filter(function (l) { return l.status !== "hidden" || l.code === cur; })
      .map(function (l) { return { code: l.code, name: l.name, partial: l.status !== "full" }; });
  }

  // ---- Pack checks (the same rules as tests/i18n.test.js) ----
  function placeholders(s) { return (String(s).match(/\{[A-Za-z0-9_.]+\}/g) || []).sort().join("|"); }
  function tags(s) { return (String(s).match(/<\/?[A-Za-z][^>]*>/g) || []).sort().join("|"); }
  function fits(en, v) {
    return typeof v === "string" && v.trim() !== "" && typeof en === "string" &&
      placeholders(en) === placeholders(v) && tags(en) === tags(v);
  }

  function orosPack(code, app, table) {
    if (!CODE_RE.test(code) || INLINE[code] || !APP_RE.test(app)) return;
    if (!table || typeof table !== "object" || Array.isArray(table)) return;
    var clean = {};
    Object.keys(table).forEach(function (k) {
      if (typeof table[k] === "string") clean[k] = table[k];
    });
    packs[code] = packs[code] || {};
    packs[code][app] = clean;
  }

  // A translator's own lines (Settings › Help translate), kept on this
  // device only: { <code>: { <app>: { key: text } } }. They go over the
  // pack's, through the same checks.
  var LOCAL_KEY = "oros-i18n-local";
  function local(code, app) {
    try {
      var all = JSON.parse(localStorage.getItem(LOCAL_KEY) || "null");
      var t = all && all[code] && all[code][app];
      return t && typeof t === "object" && !Array.isArray(t) ? t : null;
    } catch (e) { return null; }
  }
  function packOf(code, app) {
    var out = {}, f = (packs[code] && packs[code][app]) || {}, l = local(code, app) || {};
    Object.keys(f).forEach(function (k) { out[k] = f[k]; });
    Object.keys(l).forEach(function (k) { if (typeof l[k] === "string") out[k] = l[k]; });
    return out;
  }

  // tables = an app's { en: {…}, el: {…} }. For a pack language, adds
  // tables[code] = English overlaid with the pack's fitting values, so
  // the app's usual lookup (STRINGS[LANG][key] || STRINGS.en[key])
  // works unchanged. Returns the table for the language.
  function table(tables, app, code) {
    code = code || lang();
    if (!tables || !tables.en) return {};
    if (INLINE[code]) return tables[code] || tables.en;
    var en = tables.en, p = packOf(code, app);
    var out = {};
    Object.keys(en).forEach(function (k) { out[k] = fits(en[k], p[k]) ? p[k] : en[k]; });
    tables[code] = out;
    return out;
  }

  // How much of an app's English table a pack covers, 0..1.
  function coverage(tables, app, code) {
    if (!tables || !tables.en) return 0;
    if (INLINE[code]) return 1;
    var en = tables.en, p = packOf(code, app);
    var keys = Object.keys(en), n = 0;
    keys.forEach(function (k) { if (fits(en[k], p[k])) n++; });
    return keys.length ? n / keys.length : 1;
  }

  // Plural forms: key + ".one" / ".few" / ".many" / ".other" (Intl
  // rules of the language), else the table's own ".one" / ".some".
  function plural(tbl, key, n, code) {
    var form = "other";
    try { form = new Intl.PluralRules(locale(code)).select(n); } catch (e) {}
    var v = tbl[key + "." + form];
    if (v === undefined) v = tbl[key + "." + (n === 1 ? "one" : "some")];
    if (v === undefined) v = tbl[key + ".other"];
    return v === undefined ? key : v;
  }

  // Where this file lives, so packs resolve from any app folder.
  var me = document.currentScript;
  var root = me && me.src ? me.src.replace(/i18n\.js(\?.*)?$/, "") : "./";
  var ver = me && me.src ? (/[?&]v=([^&]+)/.exec(me.src) || [])[1] : "";

  function packUrl(code, app) {
    return root + "i18n/" + code + "/" + app + ".js" + (ver ? "?v=" + ver : "");
  }

  // Help page: a pack language reads i18n/<code>/help/…; Help falls
  // back to English when the page is not translated yet.
  function helpPath(kind, id, code) {
    code = code || lang();
    if (INLINE[code]) return null;
    return "i18n/" + code + "/help/" + (kind === "t" ? "topics/" : "") + id + ".txt";
  }

  // Load a pack after start-up (the shell, on a language change).
  function ensure(code, app, done) {
    if (INLINE[code] || !known(code) || (packs[code] && packs[code][app])) { done(); return; }
    var s = document.createElement("script");
    s.src = packUrl(code, app);
    s.onload = s.onerror = function () { done(); };
    document.head.appendChild(s);
  }

  window.orosPack = orosPack;
  window.orosI18n = {
    LANGS: LANGS, known: known, info: info, lang: lang, base: base, locale: locale, dir: dir,
    choices: choices, table: table, coverage: coverage, plural: plural, fits: fits,
    helpPath: helpPath, ensure: ensure, packUrl: packUrl, root: root, ver: ver, LOCAL_KEY: LOCAL_KEY
  };

  // Start-up: write the pack(s) named in data-app before the app's scripts.
  var cur = lang();
  // LANG-ATTR: every page says the language it is shown in (screen
  // readers, hyphenation, spell check), also pages whose HTML says "en".
  try { var de = document.documentElement; if (de && de.lang !== cur) { de.lang = cur; de.dir = dir(cur); } } catch (e) {}
  var apps = me && me.getAttribute("data-app");
  if (apps && !INLINE[cur] && document.readyState === "loading") {
    apps.split(",").forEach(function (a) {
      a = a.trim();
      if (APP_RE.test(a)) document.write('<script src="' + packUrl(cur, a) + '"><\/script>');
    });
  }
})();

// Error capture for every page: hands errors to the shell's journal
// (diag.js), queued on the top window until it runs.
(function () {
  "use strict";
  if (window.__orosDiagOn || typeof window.addEventListener !== "function") return;
  window.__orosDiagOn = 1;
  var me = document.currentScript;
  var app = ((me && me.getAttribute && me.getAttribute("data-app")) || "").split(",")[0].trim() || "page";
  function put(e) {
    e.app = app;
    try {
      var T = window.top;
      if (T.orosDiag) { T.orosDiag.add(e); return; }
      var q = T.__orosDiagQ || (T.__orosDiagQ = []);
      if (q.length < 30) q.push(e);
    } catch (x) {}
  }
  window.addEventListener("error", function (ev) {
    if (ev && ev.message) put({ kind: "error", msg: ev.message, at: ev.filename ? ev.filename + ":" + (ev.lineno || 0) + ":" + (ev.colno || 0) : "" });
  });
  window.addEventListener("unhandledrejection", function (ev) {
    var r = ev && ev.reason;
    var msg = r && typeof r === "object" ? (r.name ? r.name + ": " : "") + (r.message || "") : String(r);
    put({ kind: "promise", msg: msg === "Error: " || !msg ? "(no message)" : msg, at: "" });
  });
})();

// MEM-1: observers a frame puts on the shell (watchPalette) go with the page (Bible IX).
(function (w) {
  var P = w.MutationObserver && w.MutationObserver.prototype, ob = P && P.observe, held = [];
  if (w.top === w || !ob) return;
  P.observe = function (n) {
    try { if ((n.nodeType === 9 ? n : n.ownerDocument) !== w.document) held.push(this); } catch (e) {}
    return ob.apply(this, arguments);
  };
  w.addEventListener("pagehide", function () { held.splice(0).forEach(function (o) { try { o.disconnect(); } catch (e) {} }); });
})(window);
