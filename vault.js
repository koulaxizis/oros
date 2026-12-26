// ============================================================
// orOS — vault.js (Vault Drive, Wave 2: encrypted sync)
// ------------------------------------------------------------
// Encrypted virtual disk on top of the unified storage adapter
// (orOS Bible rule: apps never talk to providers — this module
// talks to orosSync.storage ONLY, so the vault works unchanged
// on Dropbox today and any compliant provider tomorrow).
//
// Architecture:
//   • Manifest: one small encrypted JSON (orOS-sync.storage key
//     "manifest.json") — the single source of truth. Contains
//     per-file entries: { h: sha256-plaintext, s: size,
//     m: mtime, mime }. Paths live ONLY inside the encrypted
//     manifest — the provider never learns names or structure.
//   • Objects: file content stored content-addressed as
//     "objects/<sha256-of-plaintext>", encrypted with the SAME
//     passphrase-derived key model as the main orOS blob.
//     Copies and renames never re-upload (same content hash).
//   • Local state: files live in OPFS via window.orosFS (Files
//     app continues to work fully offline). Local manifest cache
//     + rev let pull detect cloud changes cheaply.
//   • Dirty queue: localStorage list of paths with unpushed local
//     work (survives offline; flushed on next online sync).
//   • Conflict model: last-writer-wins PER FILE (mtime), with the
//     dirty queue acting as the "local work in flight" override —
//     a queued path is never overwritten by a remote pull.
//     Conditional manifest write (knownRev) makes concurrent
//     pushes from two devices fail loudly (storage-conflict) and
//     converge on retry instead of blind-overwriting.
//
// Limits (documented, Wave 2): encryption is whole-file in RAM
// (SubtleCrypto has no streaming) — files of many hundreds of MB
// are heavy on memory. Deleted and replaced files leave their
// encrypted objects behind (provider space only, nothing leaks);
// VD-GC removes them only when the person asks (Settings › Sync).
// ============================================================
(function () {
  "use strict";

  // ---------- Configuration / constants ----------
  var MANIFEST_KEY   = "manifest.json";
  var KEY_FILE       = "key.json";                // VD-KEY: the wrapped vault key
  var SEED_KEY       = "oros-vault-seeded";       // FILES-V: this device's disk was queued once
  var DIR_SEED_KEY   = "oros-vault-dirs-seeded";  // VD-DIR: this device's empty folders were queued once
  var CONFLICT_KEY   = "oros-vault-conflicts";    // FILES-V: { path: remoteHash } copies already made
  var ROOT_PATH      = "/internal";
  var OBJECTS_PREFIX = "objects/";
  var QUEUE_KEY      = "oros-vault-queue";        // dirty paths pending push
  var LM_KEY         = "oros-vault-manifest";     // local manifest cache
  var REV_KEY        = "oros-vault-rev";          // last-synced manifest rev
  var ABSENT_KEY     = "oros-vault-absent-at";    // ts of last "no manifest" probe
  var ABSENT_TTL_MS  = 60000;                     // absent-quiet window
  var DEBOUNCE_MS    = 3000;                      // auto-sync quiet period
  // VD-SETTLE (2026-11-04): a big file goes up once it stops changing.
  // Every upload of new content is a new object, and the old one stays
  // in the cloud until a clean-up (VD-GC), so a 1.5 MB document saved
  // every few seconds filled a 2 GB Dropbox in four weeks.
  var SETTLE_BYTES   = 256 * 1024;                // smaller files go up as before
  var SETTLE_MS      = 2 * 60 * 1000;             // quiet time a big file waits for
  var SETTLE_MAX_MS  = 15 * 60 * 1000;            // a file that never stops changing still goes up
  var FLUSH_REASONS  = { hide: true, manual: true }; // leaving the page sends everything now
  var CHURN_KEY      = "oros-vault-churn";        // device-local: { since, f: { path: [uploads, bytes] } }
  var CHURN_MAX      = 40;
  var MAX_SYNC_TRIES = 2;                         // conflict retry budget
  // VD-BIG (2026-12-19, orOS USB live test): after every engine cycle the
  // vault looks at the manifest, and a computer whose orOS Drive is
  // uploading moves it every minute. A manifest that lists a computer's
  // mirror (Chris's Documents: 84k files) costs ~500 MB of memory to
  // fetch, open and apply; once a minute it pushed the page past
  // Chromium's 8 GiB limit and the tab died. When the last manifest was
  // big and this device has nothing to send, the engine's look waits
  // BIG_GAP_MS after the last full read (a timer catches up then). Every
  // other reason (boot, visible, online, local edits, manual) reads at
  // once, so nothing local waits and nothing is lost; only other
  // devices' changes show up to BIG_GAP_MS later here.
  var BIG_MANIFEST   = 2 * 1024 * 1024;           // bytes of the encrypted manifest
  var BIG_GAP_MS     = 5 * 60 * 1000;
  var BIG_REASONS    = { engine: true };
  // VD-BIG2 (live test 2026-12-19, again): with the engine's look paced
  // the page still crossed the limit, now while files were being saved:
  // every save ("debounce", 3 s after the last change) downloaded, opened
  // and rewrote the whole manifest, three runs in a minute took it from
  // 3.3 to 6.5 GB. Two answers:
  //  · the manifest this device last read or wrote is kept in memory,
  //    frozen, with its revision (cloudCache); while the cloud's revision
  //    is still that one, a sync uses it instead of downloading it again.
  //    It is kept only when the revision is certain: read before and
  //    after the download and the same, or the one the write itself
  //    returned and the one the cloud then reports. The conditional write
  //    still decides; a refused one reads the cloud again (VD-5).
  //  · with a big manifest, a save's sync waits until BIG_PUSH_GAP_MS
  //    after the last manifest write, so a burst of saves goes up as one.
  //    The changes are queued on this device meanwhile (nothing waits
  //    when the page is hidden, comes back, goes online, or on "Sync now").
  var BIG_PUSH_GAP_MS = 60 * 1000;
  var BIG_PUSH_REASONS = { debounce: true };
  // VD-OD: files under DRIVE_ROOT (folders mirrored from computers and
  // phones by the orOS Drive app) stay in the cloud until opened, so a
  // phone's browser does not fill up with a desktop's folders.
  var DRIVE_ROOT     = "/internal/Drive";
  var OD_KEY         = "oros-vault-ondemand";     // { path: entry } in the cloud, not on this device
  var OFFLINE_KEY    = "oros-vault-offline";      // [folder] kept on this device (device-local)
  var ALL_KEY        = "oros-vault-offline-all";  // { ver, m, f: [folder] } kept on every device (synced slice "driveoffline", DRIVE-ALL)

  // DEL-BRAKE (Σ1, improvement study wave A, Chris 2026-12-26): many
  // deletions at once wait for the person, as orOS Drive's MaxDeletes /
  // heldSig do. A disk that lost its files (an emptied browser store, a
  // USB stick that came up without them, a local manifest that lists
  // files the disk never got) reads exactly like "the person deleted
  // everything", and so does an older device that wrote a manifest
  // without them. Over DEL_MAX deletions in one pass, or a share of
  // DEL_SHARE of a top folder's files (with at least DEL_SHARE_MIN of
  // them), the deletions of that direction wait: nothing is removed,
  // the files stay listed in the cloud, and Settings › Sync lists them
  // with two choices, named by the set's signature (a set that changed
  // after the page showed it waits again). A file moved or copied in
  // the same pass (its content stays listed) is not counted.
  var DEL_MAX        = 50;
  var DEL_SHARE      = 0.2;
  var DEL_SHARE_MIN  = 20;
  var DEL_LIST_MAX   = 200;                       // paths kept for the page
  var DEL_HELD_KEY   = "oros-vault-held-deletes"; // { here: {sig, n, list, at}, oros: {...} }
  var DEL_OK_KEY     = "oros-vault-deletes-ok";   // { here: {sig, act}, oros: {sig, act} }
  // A set the person let go on one device is not asked again on every
  // other one: the manifest write that carries it out notes it in the
  // manifest's top-level `delOk` ([{ at, n, g: { <folder>: count } }],
  // the last DEL_OK_FOR, at most DEL_OK_KEEP), and a pull counts no
  // deletion of a folder those notes cover. A manifest written without
  // the person's yes (an older orOS) has no note, so its deletions ask.
  var DEL_OK_FOR     = 3 * 24 * 3600 * 1000;
  var DEL_OK_KEEP    = 20;
  // PUSH-SYNCED (Σ2, 2026-12-26; GATE-SYNCED as a rule of the vault
  // itself): a pass whose pull could not apply more than PUSH_FAIL_MAX
  // files is reading a disk that has not caught up with the cloud. Its
  // push then sends only files the cloud does not list (new files can
  // revert nothing); changes to listed files and deletions wait in the
  // queue for a pass that read the cloud whole. A file whose own pull
  // failed in a pass is never sent by that pass.
  var PUSH_FAIL_MAX  = 10;

  // ---------- Internal state ----------
  var syncInFlight   = false;
  var delHeldOros    = {};                        // DEL-BRAKE: cloud deletions held this pass (path → true)
  var lastPullBytes  = 0;                         // VD-BIG: size of the last manifest read
  var lastPullAt     = 0;
  var lastPushAt     = 0;                         // VD-BIG2: last manifest write of a big manifest
  var cloudCache     = null;                      // VD-BIG2: { rev, id, m } (m frozen)
  var bigTimer       = null;
  var debounceTimer  = null;
  var listeners      = [];                        // status subscribers

  // ---------- Accessors (late-bound: vault boots before FS?) ----------
  function S()  { return window.orosSync; }
  function ST() { return window.orosSync && window.orosSync.storage; }
  function VC() { return window.orosSync && window.orosSync.vaultCrypto; }
  function FS() { return window.orosFS; }

  function usable() {
    return !!(ST() && VC() && FS() &&
              S().isConnected() && S().hasPassphrase());
  }

  // ---------- Small helpers ----------
  function readJson(key) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function writeJson(key, obj) {
    try { localStorage.setItem(key, JSON.stringify(obj)); } catch (e) {}
  }
  function nowIso() { return new Date().toISOString(); }

  function emit(kind, detail) {
    listeners.forEach(function (fn) {
      try { fn(kind, detail); } catch (e) {}
    });
    console.log("[orOS] vault:", kind, detail || "");
  }

  // ---------- Dirty queue (local work in flight) ----------
  // VD-5: the queue is a MAP path → generation. A plain list had no
  // way to tell "the edit this sync uploaded" from "an edit made
  // WHILE the sync ran": the old clearQueue() dropped both, so a
  // file saved during a sync was never uploaded — and, unqueued, it
  // was fair game for the next remote version to overwrite. A path
  // now leaves the queue only if its generation is still the one
  // the sync picked up. (An older stored LIST is read as a map.)
  var queueSeq = 0;
  function getQueueMap() {
    var q = readJson(QUEUE_KEY);
    var out = {};
    if (Array.isArray(q)) {
      q.forEach(function (p) { if (typeof p === "string") out[p] = 1; });
    } else if (q && typeof q === "object") {
      Object.keys(q).forEach(function (p) { out[p] = q[p]; });
    }
    return out;
  }
  function setQueueMap(m) {
    if (Object.keys(m).length) writeJson(QUEUE_KEY, m);
    else localStorage.removeItem(QUEUE_KEY);
  }
  function getQueue() { return Object.keys(getQueueMap()); }
  function queueHas(path) {
    return Object.prototype.hasOwnProperty.call(getQueueMap(), path);
  }
  function queueTouch(path) {
    var m = getQueueMap();
    queueSeq = Math.max(queueSeq + 1, Date.now());
    m[path] = queueSeq;
    setQueueMap(m);
  }
  // Listeners only, no console line (a pill wants to know that
  // something is waiting; the log does not need one line per file).
  function tellQueue() {
    listeners.forEach(function (fn) {
      try { fn("queue", getQueue().length); } catch (e) {}
    });
  }
  function queueAdd(path) {
    queueTouch(path);
    armDebounce();
    tellQueue();
  }
  // Settle what a sync really pushed: only generations it picked up.
  function queueSettle(done) {
    var m = getQueueMap();
    Object.keys(done).forEach(function (p) {
      if (m[p] === done[p]) delete m[p];
    });
    setQueueMap(m);
  }

  function queueTouchMany(paths) {
    if (!paths.length) return;
    var m = getQueueMap();
    for (var i = 0; i < paths.length; i++) {
      queueSeq = Math.max(queueSeq + 1, Date.now());
      m[paths[i]] = queueSeq;
    }
    setQueueMap(m);
  }
  function queueDrop(path) {
    var m = getQueueMap();
    if (Object.prototype.hasOwnProperty.call(m, path)) { delete m[path]; setQueueMap(m); }
  }

  // ---------- FILES-V: who changed the disk? ----------
  // fs.js reports EVERY mutation of the disk to this module (write →
  // fileChanged, delete / move → touchTree), whoever caused it. That
  // includes the writes this module makes itself while applying a
  // remote change — those must not come back as "local work".
  // Path-specific and counted: a user edit of ANOTHER file during
  // the same moment is still seen.
  var ownWrites = {};
  function ownBegin(path) { ownWrites[path] = (ownWrites[path] || 0) + 1; }
  function ownEnd(path) {
    if (ownWrites[path] > 1) ownWrites[path]--; else delete ownWrites[path];
  }
  function ownWrite(path, blob) {
    ownBegin(path);
    return FS().write(path, blob).then(function (r) { ownEnd(path); return r; },
                                       function (e) { ownEnd(path); throw e; });
  }
  function ownRemove(path) {
    ownBegin(path);
    return FS().rm(path).then(function (r) { ownEnd(path); return r; },
                              function (e) { ownEnd(path); throw e; });
  }
  function ownMkdir(path) {
    ownBegin(path);
    return FS().mkdir(path).then(function (r) { ownEnd(path); return r; },
                                 function (e) { ownEnd(path); throw e; });
  }

  // Every FILE at or under a path (a missing path = none).
  function walkFiles(path) {
    return FS().stat(path).then(function (st) {
      if (!st.dir) return [path];
      return FS().ls(path).then(function (list) {
        var out = [], chain = Promise.resolve();
        (list || []).forEach(function (e) {
          var child = path + "/" + e.name;
          chain = chain.then(function () {
            if (!e.dir) { out.push(child); return null; }
            return walkFiles(child).then(function (more) { out = out.concat(more); });
          });
        });
        return chain.then(function () { return out; });
      });
    }, function () { return []; });
  }

  // VD-DIR: every folder at or under a path, the path itself included
  // (a missing path or a file = none).
  function walkDirs(path) {
    return FS().stat(path).then(function (st) {
      if (!st.dir) return [];
      return FS().ls(path).then(function (list) {
        var out = [path], chain = Promise.resolve();
        (list || []).forEach(function (e) {
          if (!e.dir) return;
          chain = chain.then(function () {
            return walkDirs(path + "/" + e.name).then(function (more) { out = out.concat(more); });
          });
        });
        return chain.then(function () { return out; });
      });
    }, function () { return []; });
  }

  // "Something changed at or under this path": queue every file this
  // device has synced there (covers deletions and moves away) and
  // every file that is there now (covers creations and moves in).
  // The push sorts them out: gone = deletion, same bytes = nothing.
  // VD-DIR: the same for folders (synced ones and the ones there now).
  function touchTree(path) {
    if (typeof path !== "string" || !path || ownWrites[path]) return Promise.resolve(0);
    // SY-ROOM: the synced files under the path come from the local
    // manifest, so it must be read first.
    if (!lmIdb && !odLS) return odLoad().then(function () { return touchTree(path); });
    var known = [], pre = path + "/", lm = getLocalManifest();
    Object.keys(lm.files).forEach(function (p) {
      if (p === path || p.indexOf(pre) === 0) known.push(p);
    });
    Object.keys(lm.dirs || {}).forEach(function (p) {
      if ((p === path || p.indexOf(pre) === 0) && dirLive(lm.dirs[p])) known.push(p);
    });
    if (path !== ROOT_PATH && known.indexOf(path) < 0) known.push(path);   // VD-DIR: a removed folder
    return Promise.all([walkFiles(path), walkDirs(path)]).then(function (r) {
      var found = r[0].concat(r[1].filter(function (d) { return d !== ROOT_PATH; }));
      var all = known.concat(found);
      queueTouchMany(all);
      if (all.length) { armDebounce(); tellQueue(); }
      return all.length;
    });
  }

  // ---------- Local manifest cache + rev ----------
  function emptyManifest() { return { ver: 1, files: {} }; }
  function getLocalManifest() {
    var m = null;
    try { var raw = lmRaw(); m = raw ? JSON.parse(raw) : null; } catch (e) { m = null; }
    if (!(m && m.files && typeof m.files === "object")) m = emptyManifest();
    m.dirs = dirsClean(m.dirs) || {};
    return m;
  }

  // ---------- VD-DIR: folders in the manifest (2026-11-28) ----------
  // The manifest held files only, so a folder with nothing in it never
  // reached another device (a folder made on the computer's orOS disk
  // folder, or one an app makes for its output). `dirs` lists folders:
  //   { "/internal/A/B": { m: iso } }          the folder exists
  //   { "/internal/A/B": { m: iso, x: 1 } }    it was deleted (tombstone)
  // Per path the later `m` wins (a tie keeps the folder). Only a
  // tombstone deletes, and only an EMPTY folder: a missing entry or a
  // missing `dirs` (an older orOS or orOS Drive rewrote the manifest
  // without it) deletes nothing, like VD-1 for files. Tombstones are
  // dropped after DIR_GONE_DAYS. lm.dirs is what this device applied.
  var DIR_GONE_MS = 30 * 864e5;
  function dirLive(e) { return !!e && !e.x; }
  function dirTime(e) { var t = e && Date.parse(e.m); return isFinite(t) ? t : 0; }
  // A new state of a folder is always later than the one it replaces
  // (made and deleted within the same millisecond, or a clock behind).
  function dirStamp(prev) {
    return new Date(Math.max(Date.now(), dirTime(prev) + 1)).toISOString();
  }
  // b replaces a when it is later (or the same time and a folder).
  function dirNewer(b, a) {
    if (!b) return false;
    if (!a) return true;
    var tb = dirTime(b), ta = dirTime(a);
    return tb > ta || (tb === ta && dirLive(b) && !dirLive(a));
  }
  function dirsClean(d) {
    if (!d || typeof d !== "object" || Array.isArray(d)) return null;
    var out = {};
    Object.keys(d).forEach(function (p) {
      var e = d[p];
      if (typeof p !== "string" || p.indexOf(ROOT_PATH + "/") !== 0) return;
      if (!e || typeof e !== "object" || typeof e.m !== "string") return;
      out[p] = e.x ? { m: e.m, x: 1 } : { m: e.m };
    });
    return out;
  }
  function dirsMerge(a, b, now) {
    var out = {};
    [a || {}, b || {}].forEach(function (src) {
      Object.keys(src).forEach(function (p) {
        if (dirNewer(src[p], out[p])) out[p] = src[p];
      });
    });
    Object.keys(out).forEach(function (p) {
      if (!dirLive(out[p]) && now - dirTime(out[p]) > DIR_GONE_MS) delete out[p];
    });
    return out;
  }
  // Top-level manifest fields this version does not know are kept as
  // they are when it rewrites the manifest (a newer orOS added them).
  var MANIFEST_OWN = { ver: true, files: true, dirs: true };
  function manifestMore(m) {
    var more = {};
    Object.keys(m || {}).forEach(function (k) { if (!MANIFEST_OWN[k]) more[k] = m[k]; });
    return more;
  }
  // SY-ROOM (2026-12-07): the local manifest lives in memory and in
  // IndexedDB (the cloud-only list's database, key "lm"), not in
  // localStorage. On Chris's PC it was 499 K of the 5.24 M characters
  // every orOS app shares (R30); with the store full the write was
  // refused without a word and the base of what this device applied
  // went stale (files deleted elsewhere could come back). The record
  // is { id, t (JSON text), rev }: `id` is also in localStorage
  // (LMID_KEY), so whatever clears this device's vault keys (another
  // cloud, sign-out, a factory reset) also makes the record count for
  // nothing; a record whose rev is not the saved one forgets the rev,
  // so the next sync reads the manifest again (applying is idempotent).
  // A manifest still in localStorage (an older version wrote it) wins
  // and moves; the key is removed only after IndexedDB took it. Where
  // IndexedDB cannot be opened, localStorage is used as before.
  var LMID_KEY = "oros-vault-lm-id";
  var lmText = null, lmHave = false, lmId = null, lmIdb = false, lmPending = false, lmFailed = false;
  function lmIdNow() { try { return localStorage.getItem(LMID_KEY); } catch (e) { return null; } }
  function lmRaw() {
    // The vault keys were cleared since the record was read: it is gone.
    if (lmIdb && lmHave && lmIdNow() !== lmId) { lmHave = false; lmText = null; }
    if (lmHave) return lmText;
    try { return localStorage.getItem(LM_KEY); } catch (e) { return null; }
  }
  function lmWrite() {
    lmPending = false;
    if (!lmIdb) return Promise.resolve(false);
    if (!lmId || lmIdNow() !== lmId) {
      lmId = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
      try { localStorage.setItem(LMID_KEY, lmId); } catch (e) { lmId = null; }
    }
    if (!lmId) {                                   // not even the id fits: keep the old place
      if (lmHave) { try { localStorage.setItem(LM_KEY, lmText); lmFailed = false; } catch (e) { lmFailed = true; } }
      return Promise.resolve(false);
    }
    var rec = lmHave ? { id: lmId, t: lmText, rev: getRev() } : null;
    return odDb().then(function (db) {
      return new Promise(function (ok) {
        try {
          var tx = db.transaction("od", "readwrite");
          tx.objectStore("od").put(rec, "lm");
          tx.oncomplete = function () { ok(true); };
          tx.onerror = tx.onabort = function () { ok(false); };
        } catch (e) { ok(false); }
      });
    }, function () { return false; }).then(function (done) {
      lmFailed = !done;
      if (done) { try { localStorage.removeItem(LM_KEY); } catch (e) {} }
      return done;
    });
  }
  function lmSave() {
    if (!lmIdb || lmPending) return;
    lmPending = true;
    Promise.resolve().then(lmWrite);               // several changes in one turn: one write
  }
  function setLocalManifest(m) {
    lmText = JSON.stringify(m);
    lmHave = true;
    if (lmIdb) { lmSave(); return; }
    if (!odReady || odLS) {                        // the old place (before the load, or no IndexedDB)
      try { localStorage.setItem(LM_KEY, lmText); lmFailed = false; } catch (e) { lmFailed = true; }
      // Read back from localStorage as before (another cloud, a sign-out
      // clear it there); only a refused write stays in memory.
      if (!lmFailed && odLS) { lmHave = false; lmText = null; }
    }
  }
  function setRev(r) {
    if (r) localStorage.setItem(REV_KEY, r);
    else localStorage.removeItem(REV_KEY);
    if (lmIdb && lmHave) lmSave();
  }
  function getRev() { return localStorage.getItem(REV_KEY) || null; }

  // ---------- VD-OD: on-demand paths ----------
  function under(path, root) { return path === root || path.indexOf(root + "/") === 0; }
  // VD-ODB (2026-11-28): the cloud-only list is kept in memory and in
  // IndexedDB, not in localStorage. A computer's mirrored folders are tens
  // of thousands of files (Chris's Documents: 83,841, about 20 M
  // characters as JSON); the ~5 MB localStorage refused the write without
  // a word, so no device ever listed /internal/Drive/<computer>. Where
  // IndexedDB cannot be opened, localStorage is still tried (as before).
  // sync() waits for the list to be loaded, so a pull never starts from
  // an empty list that is only not read yet.
  var OD_DB = "oros-vault-od", odMem = null, odSet = false, odReady = null, odLS = false, odSaveT = null;
  function odShape(m) { return (m && typeof m === "object" && !Array.isArray(m)) ? m : null; }
  function odIdb() { try { return typeof indexedDB !== "undefined" && indexedDB && typeof indexedDB.open === "function" ? indexedDB : null; } catch (e) { return null; } }
  var odDbP = null;
  function odDb() {
    if (odDbP) return odDbP;
    odDbP = new Promise(function (ok, no) {
      var r;
      try { r = odIdb().open(OD_DB, 1); } catch (e) { no(e); return; }
      r.onupgradeneeded = function () { try { r.result.createObjectStore("od"); } catch (e) {} };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { no(r.error || new Error("idb")); };
      r.onblocked = function () { no(new Error("idb blocked")); };
    });
    odDbP.then(function (db) { try { db.onclose = function () { odDbP = null; }; db.onversionchange = function () { try { db.close(); } catch (e) {} odDbP = null; }; } catch (e) {} }, function () { odDbP = null; });
    return odDbP;
  }
  // SY-ROOM: the local manifest once the database is read. A change
  // made before (lmHave) or a copy an older version left in
  // localStorage wins; otherwise the record, if it is this device's.
  function lmAdopt(rec) {
    lmIdb = true;
    if (!lmHave) {
      var ls = null;
      try { ls = localStorage.getItem(LM_KEY); } catch (e) { ls = null; }
      if (ls) { lmText = ls; lmHave = true; }
      else if (rec && typeof rec === "object" && typeof rec.t === "string" && rec.id && rec.id === lmIdNow()) {
        lmText = rec.t; lmHave = true; lmId = rec.id;
        var rv = null;
        try { rv = localStorage.getItem(REV_KEY); } catch (e) { rv = null; }
        if ((rec.rev || null) !== rv) { try { localStorage.removeItem(REV_KEY); } catch (e) {} }
        return;                                    // nothing new to write
      }
    }
    lmId = lmIdNow();
    if (lmHave) lmSave();
  }
  // No IndexedDB: a change made before the load goes to localStorage.
  function lmToLS() {
    lmIdb = false;
    if (lmHave) {
      try { localStorage.setItem(LM_KEY, lmText); lmHave = false; lmText = null; lmFailed = false; } catch (e) { lmFailed = true; }
    }
  }
  function odLoad() {
    if (odReady) return odReady;
    var ls = odShape(readJson(OD_KEY));
    if (!odIdb()) { odLS = true; if (!odSet) odMem = ls || {}; lmToLS(); odReady = Promise.resolve(); return odReady; }
    odReady = odDb().then(function (db) {
      return new Promise(function (ok) {
        try {
          var st = db.transaction("od", "readonly").objectStore("od");
          var g = st.get("m"), got = {}, left = 2;
          function done() { if (--left === 0) ok(got.bad ? null : got); }
          g.onsuccess = function () { got.v = odShape(g.result); done(); };
          g.onerror = function () { got.bad = true; done(); };
          var l = st.get("lm");                    // SY-ROOM: the local manifest
          l.onsuccess = function () { got.lm = l.result; done(); };
          l.onerror = function () { got.bad = true; done(); };
        } catch (e) { ok(null); }
      });
    }).then(function (got) {
      if (!got) throw new Error("idb read");
      if (!odSet) {
        if (got.v) odMem = got.v;
        else {
          odMem = ls || {};
          // First start with IndexedDB: a list that never fit was never
          // stored, and the saved revision would skip the manifest until
          // the cloud moves. Download it once more (applying is idempotent).
          if (!ls) { try { localStorage.removeItem(REV_KEY); } catch (e) {} }
        }
      }
      odSave(0);
      try { localStorage.removeItem(OD_KEY); } catch (e) {}
      lmAdopt(got.lm);
    }).catch(function () { odLS = true; if (!odSet) odMem = ls || {}; lmToLS(); });
    return odReady;
  }
  function odWrite() {
    var m = odMem || {};
    if (odLS) {
      if (Object.keys(m).length) writeJson(OD_KEY, m);
      else { try { localStorage.removeItem(OD_KEY); } catch (e) {} }
      return Promise.resolve();
    }
    return odDb().then(function (db) {
      return new Promise(function (ok) {
        try {
          var tx = db.transaction("od", "readwrite");
          tx.objectStore("od").put(m, "m");
          tx.oncomplete = tx.onerror = tx.onabort = function () { ok(); };
        } catch (e) { ok(); }
      });
    }, function () {});
  }
  function odSave(ms) {
    if (odSaveT) clearTimeout(odSaveT);
    odSaveT = setTimeout(function () { odSaveT = null; odWrite(); }, ms || 0);
  }
  // Read only (no copy): the live list. Before it is loaded, what
  // localStorage still holds from an older version.
  function odGet() { return odMem || odShape(readJson(OD_KEY)) || {}; }
  // A copy to change and give back with setOnDemand.
  function getOnDemand() {
    var m = odGet(), out = {};
    Object.keys(m).forEach(function (k) { out[k] = m[k]; });
    return out;
  }
  function setOnDemand(m) {
    odMem = odShape(m) || {};
    odSet = true;
    if (!odReady) odLoad();
    else if (odLS) odWrite();
    else odSave(400);
  }
  function deviceFolders() {
    var l = readJson(OFFLINE_KEY);
    return Array.isArray(l) ? l.filter(function (p) { return typeof p === "string" && under(p, DRIVE_ROOT); }) : [];
  }
  // DRIVE-ALL (D1, Chris 2026-11-13 «πλήρες mirror»): folders kept on
  // every device of the owner, as if each had kept them offline.
  function allClean(x) {
    if (!x || typeof x !== "object" || Array.isArray(x) || typeof x.m !== "number" || !Array.isArray(x.f)) return { ver: 1, m: 0, f: [] };
    var f = x.f.filter(function (p, i, l) {
      return typeof p === "string" && p.length <= 1024 && under(p, DRIVE_ROOT) && p !== DRIVE_ROOT && !/(^|\/)\.\.?(\/|$)/.test(p) && l.indexOf(p) === i;
    }).slice(0, 100).sort();
    return { ver: 1, m: Math.floor(x.m), f: f };
  }
  function allRead() { return allClean(readJson(ALL_KEY)); }
  function allMerge(a, b) {
    a = allClean(a); b = allClean(b);
    if (a.m !== b.m) return a.m > b.m ? a : b;
    return JSON.stringify(a).length >= JSON.stringify(b).length ? a : b;
  }
  function allFolders() { return allRead().f; }
  function offlineFolders() {
    var out = deviceFolders();
    allFolders().forEach(function (f) { if (out.indexOf(f) < 0) out.push(f); });
    return out;
  }
  function keptOffline(path) {
    return offlineFolders().some(function (f) { return under(path, f); });
  }
  function isOnDemand(path) {
    return under(path, DRIVE_ROOT) && path !== DRIVE_ROOT && !keptOffline(path);
  }

  // ---------- FS error kinds ----------
  // fs.js answers string codes; the DOMException name/number is
  // accepted too (a cached older fs.js on OPFS let them through).
  function isMissing(e) {
    return !!e && (e.code === "ENOENT" || e.name === "NotFoundError" || e.code === 8);
  }
  function isDirErr(e) {
    return !!e && (e.code === "EISDIR" || e.name === "TypeMismatchError" || e.code === 17);
  }
  function fsReady() {
    return (typeof FS().ready === "function") ? FS().ready() : Promise.resolve();
  }

  // ---------- VD-KEY: the vault key ----------
  // The Vault used to be encrypted directly with the passphrase, and
  // its objects were named by the SHA-256 of their PLAINTEXT. Two
  // consequences: changing the passphrase re-encrypted only the main
  // blob and left the whole Vault unreadable on every device; and the
  // provider could test whether a KNOWN file was stored.
  // Now: one random 32-byte vault key, stored in the cloud as
  // key.json = { ver:1, wraps:[…] }, each wrap being that key sealed
  // with a passphrase (sync.js re-wraps it on a passphrase change —
  // one small file, the content is never touched). From it:
  //   · an AES-GCM key   → manifest + objects (envelope 0x02|iv|data)
  //   · an HMAC key      → object names: HMAC(plaintext hash) — the
  //                        provider sees neither names nor contents
  //                        nor content fingerprints.
  // LEGACY (before VD-KEY): a manifest that is passphrase-sealed JSON
  // text, entries whose objects are "objects/<plaintext hash>" in the
  // passphrase envelope. They are read as entries marked v:1 and are
  // converted the next time this device pushes them (it holds the
  // file); the old object is removed only after the new manifest has
  // landed.
  var vaultKeys = null;                           // { enc, mac } — memory only

  function hex(buf) {
    var b = new Uint8Array(buf), s = "";
    for (var i = 0; i < b.length; i++) s += ("0" + b[i].toString(16)).slice(-2);
    return s;
  }
  function b64FromBytes(bytes) {
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }
  function bytesFromB64(str) {
    var bin = atob(str), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function subKey(raw, label) {
    var tag = new TextEncoder().encode(label);
    var buf = new Uint8Array(tag.length + raw.length);
    buf.set(tag, 0);
    buf.set(raw, tag.length);
    return crypto.subtle.digest("SHA-256", buf);
  }
  function deriveVaultKeys(raw) {
    return Promise.all([subKey(raw, "orOS-vault-enc:"), subKey(raw, "orOS-vault-name:")])
      .then(function (d) {
        return Promise.all([
          crypto.subtle.importKey("raw", d[0], { name: "AES-GCM" }, false, ["encrypt", "decrypt"]),
          crypto.subtle.importKey("raw", d[1], { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
        ]);
      })
      .then(function (k) { return { enc: k[0], mac: k[1] }; });
  }

  // Open the wraps with the passphrase currently in memory.
  function openWraps(doc) {
    var wraps = (doc && Array.isArray(doc.wraps)) ? doc.wraps : [];
    function tryAt(i) {
      if (i >= wraps.length) return Promise.reject(new Error("vault-key-locked"));
      return VC().decryptJson(wraps[i]).then(function (o) {
        if (!o || typeof o.k !== "string") throw new Error("bad wrap");
        return bytesFromB64(o.k);
      }).catch(function () { return tryAt(i + 1); });
    }
    return tryAt(0);
  }

  // create = true only on the push path: a vault with nothing in it
  // needs no key yet.
  // VD-KEY1 (2026-12-23): callers that ask while the key file is being read
  // share that one read (at a start with the network down six asked within
  // a second, each its own download of vault/key.json).
  var keysLoading = [null, null];
  function loadVaultKeys(create) {
    if (vaultKeys) return Promise.resolve(vaultKeys);
    var slot = create ? 1 : 0;
    if (keysLoading[slot]) return keysLoading[slot];
    var p = loadVaultKeysOnce(create);
    keysLoading[slot] = p;
    function clear() { if (keysLoading[slot] === p) keysLoading[slot] = null; }
    p.then(clear, clear);
    return p;
  }
  function loadVaultKeysOnce(create) {
    return ST().getObject(KEY_FILE).then(function (buf) {
      if (buf) {
        var doc;
        try { doc = JSON.parse(new TextDecoder().decode(buf)); }
        catch (e) { throw new Error("bad vault key file"); }
        return openWraps(doc).then(deriveVaultKeys);
      }
      if (!create) return null;
      var raw = new Uint8Array(32);
      crypto.getRandomValues(raw);
      return VC().encryptJson({ k: b64FromBytes(raw) }).then(function (sealed) {
        // "null" = create only: if another device made the key first,
        // ours is discarded and theirs is used.
        return ST().putObject(KEY_FILE, JSON.stringify({ ver: 1, wraps: [sealed] }), null);
      }).then(function () {
        return deriveVaultKeys(raw);
      }, function (e) {
        if (e && e.message === "storage-conflict") return loadVaultKeys(false);
        throw e;
      });
    }).then(function (k) {
      if (k) vaultKeys = k;
      return k;
    });
  }

  function sealV2(buf) {
    var iv = new Uint8Array(12);
    crypto.getRandomValues(iv);
    return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, vaultKeys.enc, buf)
      .then(function (ct) {
        var out = new Uint8Array(1 + 12 + ct.byteLength);
        out[0] = 2;
        out.set(iv, 1);
        out.set(new Uint8Array(ct), 13);
        return out.buffer;
      });
  }
  function openV2(buf) {
    var env = new Uint8Array(buf);
    if (env.length < 14 || env[0] !== 2) return Promise.reject(new Error("bad vault envelope"));
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: env.slice(1, 13) }, vaultKeys.enc, env.slice(13));
  }
  function objectKey(hash) {
    return crypto.subtle.sign("HMAC", vaultKeys.mac, new TextEncoder().encode(hash))
      .then(function (sig) { return OBJECTS_PREFIX + hex(sig); });
  }

  // ---------- Cloud manifest fetch ----------
  // ABSENT-QUIET: probing an EMPTY vault costs one 409 per sweep
  // (boot + every tab-visible + every "online"). The browser paints
  // that 409 red in the console — alarming noise for a state the
  // code already handles. While this device has NOTHING to do with
  // the vault (nothing queued, nothing ever synced), the "absent"
  // verdict is cached for ABSENT_TTL_MS; the first sweep after the
  // TTL re-probes, so a manifest created by another device is picked
  // up within ~ABSENT_TTL_MS.
  // VD-2: the cache is used ONLY in that empty state. It used to be
  // trusted with files already synced: right after this device's own
  // first push, the next sweep read the minute-old "absent" verdict
  // as "the cloud has no files" and deleted the local copy of what
  // had just been uploaded.
  // The manifest as stored → { ver:1, files } as used in memory.
  // First byte "{" = LEGACY (passphrase-sealed JSON text); 0x02 = v2.
  function openManifest(buf) {
    var first = new Uint8Array(buf)[0];
    if (first === 0x7B) {
      return VC().decryptJson(new TextDecoder().decode(buf)).then(function (m) {
        if (!m || m.ver !== 1 || !m.files) throw new Error("bad manifest");
        var files = {};
        Object.keys(m.files).forEach(function (p) {
          var e = m.files[p];
          if (e && typeof e.h === "string") {
            files[p] = { h: e.h, s: e.s, m: e.m, mime: e.mime, v: 1 };
          }
        });
        return { ver: 1, files: files };
      });
    }
    function attempt(retried) {
      return loadVaultKeys(false).then(function (k) {
        if (!k) throw new Error("vault key missing");
        return openV2(buf);
      }).then(function (plain) {
        var m = JSON.parse(new TextDecoder().decode(plain));
        if (!m || m.ver !== 2 || !m.files) throw new Error("bad manifest");
        // VD-DIR: dirs undefined = this manifest says nothing about folders.
        var out = { ver: 1, files: m.files, more: manifestMore(m) };
        var d = dirsClean(m.dirs);
        if (d) out.dirs = d;
        return out;
      }, function (e) {
        // A key cached from BEFORE the cloud vault was wiped and
        // rebuilt elsewhere cannot open the new manifest: forget it,
        // fetch the current key once, try again.
        if (!retried && vaultKeys) { vaultKeys = null; return attempt(true); }
        throw e;
      });
    }
    return attempt(false);
  }

  // VD-BIG2: the last big manifest read or written, by revision. Frozen,
  // so nothing can change the copy behind the cloud's back (strict mode
  // throws on a write). Another set of vault keys (sign-out, another
  // cloud: LMID_KEY) makes it count for nothing.
  function deepFreeze(m) {
    Object.keys(m.files).forEach(function (p) { if (m.files[p]) Object.freeze(m.files[p]); });
    if (m.dirs) Object.keys(m.dirs).forEach(function (p) { if (m.dirs[p]) Object.freeze(m.dirs[p]); });
    Object.freeze(m.files);
    if (m.dirs) Object.freeze(m.dirs);
    if (m.more) Object.freeze(m.more);
    return Object.freeze(m);
  }
  function cachePut(rev, m) {
    cloudCache = rev ? { rev: rev, id: lmIdNow(), m: deepFreeze(m) } : null;
  }
  function cacheGet(rev) {
    if (!cloudCache || rev === null || rev !== cloudCache.rev || cloudCache.id !== lmIdNow()) return null;
    return cloudCache.m;
  }
  // The revision a manifest write returned: Dropbox answers the file's
  // metadata; anything else (or no answer) is "not known".
  function revOfPut(res) {
    try {
      if (res && typeof res.clone === "function") {
        return res.clone().json().then(function (j) {
          return j && typeof j.rev === "string" ? j.rev : null;
        }, function () { return null; });
      }
    } catch (e) {}
    return Promise.resolve(null);
  }

  function fetchCloudManifest(lm) {
    var idle = getQueue().length === 0 && Object.keys(lm.files).length === 0 &&
               Object.keys(lm.dirs || {}).length === 0;
    var absentAt = parseInt(localStorage.getItem(ABSENT_KEY) || "0", 10) || 0;
    if (idle && Date.now() - absentAt < ABSENT_TTL_MS) {
      return Promise.resolve({ rev: null, manifest: emptyManifest() });
    }
    return ST().getRevision(MANIFEST_KEY).then(function (rev) {
      // FILES-V: the vault is now asked after every engine cycle. The
      // manifest is downloaded only when its revision moved since the
      // last sync that completed WITHOUT a failed file (setRev below);
      // an idle check costs one metadata call.
      if (rev !== null && rev === getRev() && getQueue().length === 0) {
        return { rev: rev, manifest: { ver: 1, files: lm.files, dirs: lm.dirs, more: lm.more || {} }, same: true };
      }
      var hit = cacheGet(rev);
      if (hit) return { rev: rev, manifest: hit };
      if (rev === null) {
        // No manifest in the cloud — empty vault (first run / after wipe)
        try { localStorage.setItem(ABSENT_KEY, String(Date.now())); } catch (e) {}
        return { rev: null, manifest: emptyManifest() };
      }
      return ST().getObject(MANIFEST_KEY).then(function (buf) {
        if (!buf) return { rev: null, manifest: emptyManifest() };
        lastPullBytes = buf.byteLength || 0;
        lastPullAt = Date.now();
        return openManifest(buf).then(function (m) {
          try { localStorage.removeItem(ABSENT_KEY); } catch (e) {}
          if (buf.byteLength < BIG_MANIFEST) return { rev: rev, manifest: m };
          // The download is that revision only if the cloud still says so.
          return ST().getRevision(MANIFEST_KEY).then(function (after) {
            if (after === rev) cachePut(rev, m);
            return { rev: rev, manifest: m };
          }, function () { return { rev: rev, manifest: m }; });
        });
      });
    });
  }

  // ---------- Object download / decrypt ----------
  // VD-H (2026-10-07): the decrypted content must hash to the
  // manifest's `h`. AES-GCM proves an object was sealed with the
  // vault key, not WHICH file it is: anyone with write access to the
  // app folder could swap two objects (or put back an old one) and
  // one file's content would be written at another file's path.
  function checkedPlain(entry) {
    return function (plain) {
      return VC().sha256Hex(plain).then(function (h) {
        if (h !== entry.h) throw new Error("vault object does not match its manifest entry");
        return plain;
      });
    };
  }
  function downloadObject(entry, opts) {
    if (entry.v === 1) {                           // LEGACY object
      return ST().getObject(OBJECTS_PREFIX + entry.h, opts).then(function (buf) {
        if (!buf) throw new Error("missing vault object");
        return VC().decryptBytes(buf);
      }).then(checkedPlain(entry));
    }
    return loadVaultKeys(false).then(function (k) {
      if (!k) throw new Error("vault key missing");
      return objectKey(entry.h);
    }).then(function (key) {
      return ST().getObject(key, opts);
    }).then(function (buf) {
      if (!buf) throw new Error("missing vault object");
      return openV2(buf);
    }).then(checkedPlain(entry));
  }

  // VD-4: what is REALLY at a local path, compared with what this
  // device last synced there (cached) and with what the cloud now
  // says (remote, may be undefined). The pull used to trust the
  // queue alone; any write that never reached the queue (another
  // orosFS consumer, a disk import, an edit racing a sync) was
  // overwritten or deleted without a look.
  //   "absent"  — no file here
  //   "remote"  — already identical to the cloud's version
  //   "clean"   — exactly what was last synced: safe to replace/remove
  //   "behind"  — the content the cloud's version was made from (VD-BEHIND)
  //   "changed" — something else: local work, hands off
  function localState(path, cached, remote) {
    return FS().stat(path).then(function (st) {
      if (st.dir) return "changed";
      var couldBeCached = !!cached && (typeof cached.s !== "number" || cached.s === st.size);
      var couldBeRemote = !!remote && (typeof remote.s !== "number" || remote.s === st.size);
      // VD-BEHIND: the cloud's version names the content it was made from.
      var couldBeBehind = !!remote && typeof remote.b === "string";
      if (!couldBeCached && !couldBeRemote && !couldBeBehind) return "changed";   // size alone settles it
      return FS().read(path)
        .then(function (blob) { return blob.arrayBuffer(); })
        .then(function (buf) { return VC().sha256Hex(buf); })
        .then(function (hash) {
          if (remote && hash === remote.h) return "remote";
          if (cached && hash === cached.h) return "clean";
          // VD-BEHIND (2026-12-24): the local file is the very content the
          // cloud's newer version was made from (its writer held it as its
          // base): nothing here is newer, whatever the queue or a lost base
          // says. It is replaced like a clean file.
          if (remote && typeof remote.b === "string" && hash === remote.b) return "behind";
          return "changed";
        });
    }, function (e) {
      if (isMissing(e)) return "absent";
      throw e;
    });
  }

  // FILES-V — the same file was changed on two devices. Write the
  // cloud's version beside the local one as
  // "name (conflict YYYYMMDD-HHMMSS).ext" and track it like any
  // synced file. One copy per (path, remote version): a push that
  // fails afterwards must not produce a second copy on the next try.
  function conflictName(path, n) {
    var slash = path.lastIndexOf("/");
    var dir = path.slice(0, slash), name = path.slice(slash + 1);
    var dot = name.lastIndexOf(".");
    var base = dot > 0 ? name.slice(0, dot) : name;
    var ext = dot > 0 ? name.slice(dot) : "";
    var d = new Date();
    function p2(x) { return (x < 10 ? "0" : "") + x; }
    var stamp = d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + "-" +
                p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds());
    return dir + "/" + base + " (conflict " + stamp + (n ? "-" + n : "") + ")" + ext;
  }
  function saveConflictCopy(path, entry, lm, stats) {
    var done = readJson(CONFLICT_KEY) || {};
    if (done[path] === entry.h) return Promise.resolve();      // already kept
    function freeName(n) {
      var cand = conflictName(path, n);
      return FS().stat(cand).then(function () { return freeName(n + 1); },
                                  function () { return cand; });
    }
    return downloadObject(entry).then(function (plain) {
      return freeName(0).then(function (copyPath) {
        return ownWrite(copyPath, new Blob([plain], {
          type: entry.mime || "application/octet-stream"
        })).then(function () {
          lm.files[copyPath] = { h: entry.h, s: entry.s, m: entry.m, mime: entry.mime };
          setLocalManifest(lm);
          queueTouch(copyPath);                 // its entry goes up with the next push
          done[path] = entry.h;
          writeJson(CONFLICT_KEY, done);
          stats.conflicts++;
        });
      });
    });
  }

  // VD-NEWER: the local file's last write is known and earlier than the
  // time the cloud's version was sent (entry.m). Unknown either way: no.
  function localOlder(path, entry) {
    var up = entry && typeof entry.m === "string" ? Date.parse(entry.m) : NaN;
    if (!isFinite(up)) return Promise.resolve(false);
    return FS().stat(path).then(function (st) {
      var at = st && typeof st.mtime === "number" ? st.mtime : NaN;
      return isFinite(at) && at < up;
    }, function () { return false; });
  }
  // VD-NEWER: the local file goes beside its path as the conflict copy
  // (a new local file, sent up with the next push) BEFORE the cloud's
  // version is written at the path: nothing is lost at any moment.
  function saveLocalAside(path, entry, lm, stats) {
    var done = readJson(CONFLICT_KEY) || {};
    function freeName(n) {
      var cand = conflictName(path, n);
      return FS().stat(cand).then(function () { return freeName(n + 1); },
                                  function () { return cand; });
    }
    return FS().read(path).then(function (blob) {
      return freeName(0).then(function (copyPath) {
        return ownWrite(copyPath, blob).then(function () {
          queueTouch(copyPath);                 // local work: it goes up
          return downloadObject(entry);
        });
      });
    }).then(function (plain) {
      if (queueHas(path)) return null;          // edited here meanwhile: that edit stays
      return ownWrite(path, new Blob([plain], {
        type: entry.mime || "application/octet-stream"
      })).then(function () {
        lm.files[path] = entry;
        setLocalManifest(lm);
        done[path] = entry.h;
        writeJson(CONFLICT_KEY, done);
        stats.conflicts++;
        stats.downloaded++;
      });
    });
  }

  function fileFail(stats, path, e) {
    stats.failed++;
    if (stats.failedPaths) stats.failedPaths[path] = 1;   // PUSH-SYNCED
    emit("file-fail", path + " — " + ((e && (e.code || e.message)) || "error"));
  }

  // ---------- DEL-BRAKE (Σ1): many deletions wait for the person ----------
  // The folder a deletion counts in: the top folder under the disk, or a
  // computer's mirrored folder for orOS Drive (Drive/<device>/<folder>).
  function delGroup(path) {
    var seg = path.slice(ROOT_PATH.length + 1).split("/");
    var n = seg[0] === "Drive" ? 3 : 1;
    return seg.slice(0, Math.min(n, seg.length - 1)).join("/");
  }
  // A set's name (sorted paths), like Drive's heldSig.
  function delSig(paths) {
    var s = paths.slice().sort().join("\u0000"), h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return paths.length + "-" + (h2 >>> 0).toString(16) + (h1 >>> 0).toString(16);
  }
  // true when `paths` (deleted in one pass) are too many at once: over
  // DEL_MAX, or a DEL_SHARE of a folder's files (`files`: what the books
  // held before the pass) with at least DEL_SHARE_MIN of them.
  function delTooMany(paths, files) {
    if (paths.length > DEL_MAX) return true;
    if (paths.length < DEL_SHARE_MIN) return false;
    var gone = {}, all = {};
    paths.forEach(function (p) { var g = delGroup(p); gone[g] = (gone[g] || 0) + 1; });
    Object.keys(files).forEach(function (p) { var g = delGroup(p); if (gone[g]) all[g] = (all[g] || 0) + 1; });
    return Object.keys(gone).some(function (g) {
      return gone[g] >= DEL_SHARE_MIN && gone[g] >= DEL_SHARE * Math.max(all[g] || 0, gone[g]);
    });
  }
  function delGroups(paths) {
    var g = {};
    paths.forEach(function (p) { var k = delGroup(p); g[k] = (g[k] || 0) + 1; });
    return g;
  }
  // The `delOk` notes of a manifest that are still current.
  function delOkNotes(more, now) {
    var l = more && Array.isArray(more.delOk) ? more.delOk : [];
    return l.filter(function (e) {
      return e && typeof e === "object" && +e.at > now - DEL_OK_FOR && +e.at <= now + 60000 &&
        e.g && typeof e.g === "object" && !Array.isArray(e.g);
    }).slice(-DEL_OK_KEEP);
  }
  // Deletions of folders that the notes cover (as many or more) are
  // not counted: the person said yes to them where they were made.
  function delUncovered(paths, more, now) {
    var notes = delOkNotes(more, now);
    if (!notes.length) return paths;
    var room = {};
    notes.forEach(function (e) {
      Object.keys(e.g).forEach(function (k) { room[k] = (room[k] || 0) + Math.max(0, +e.g[k] || 0); });
    });
    var need = delGroups(paths);
    return paths.filter(function (p) { var k = delGroup(p); return !(room[k] >= need[k]); });
  }
  function delHeldRead() { var o = readJson(DEL_HELD_KEY); return o && typeof o === "object" ? o : {}; }
  function delOkRead() { var o = readJson(DEL_OK_KEY); return o && typeof o === "object" ? o : {}; }
  function delHeldSet(dir, rec) {
    var h = delHeldRead(), was = h[dir] && h[dir].sig;
    if (rec) h[dir] = rec; else delete h[dir];
    if (Object.keys(h).length) writeJson(DEL_HELD_KEY, h);
    else { try { localStorage.removeItem(DEL_HELD_KEY); } catch (e) {} }
    if ((rec ? rec.sig : "") !== (was || "")) emit("deletes-held", heldDeletes());
  }
  // One direction's deletions of this pass ("here": deleted on this
  // device, going to the cloud; "oros": deleted in the cloud, about to
  // leave this device). → "go" (carry them out), "keep" (the person
  // chose to keep exactly this set) or "wait" (held, listed).
  function delBrake(dir, paths, files) {
    if (!paths.length || !delTooMany(paths, files)) { delHeldSet(dir, null); return "go"; }
    var sig = delSig(paths), ok = delOkRead(), mine = ok[dir];
    if (mine && mine.sig === sig && (mine.act === "delete" || mine.act === "keep")) {
      delete ok[dir];
      if (Object.keys(ok).length) writeJson(DEL_OK_KEY, ok);
      else { try { localStorage.removeItem(DEL_OK_KEY); } catch (e) {} }
      delHeldSet(dir, null);
      return mine.act === "delete" ? "approved" : "keep";
    }
    var cur = delHeldRead()[dir];
    delHeldSet(dir, {
      sig: sig, n: paths.length,
      at: cur && cur.sig === sig ? cur.at : Date.now(),
      list: paths.slice().sort().slice(0, DEL_LIST_MAX)
    });
    return "wait";
  }
  // → null, or { sig, n, at, list: [{ path, in: "here"|"oros" }] } (at
  // most DEL_LIST_MAX paths of each direction; n counts them all).
  function heldDeletes() {
    var h = delHeldRead(), list = [], n = 0, at = 0, sig = [];
    ["here", "oros"].forEach(function (d) {
      var r = h[d];
      if (!r || typeof r.sig !== "string") { sig.push(""); return; }
      sig.push(r.sig);
      n += +r.n || 0;
      if (!at || (+r.at && r.at < at)) at = +r.at || at;
      (Array.isArray(r.list) ? r.list : []).forEach(function (p) { if (typeof p === "string") list.push({ path: p, in: d }); });
    });
    return n ? { sig: sig.join("|"), n: n, at: at, list: list } : null;
  }
  // The person's answer for the set the page showed (`sig` from
  // heldDeletes): "delete" carries the deletions out, "keep" brings the
  // files back where they were deleted. A set that changed since is
  // not answered (false). The next pass, started here, acts on it.
  function answerDeletes(sig, act) {
    if (act !== "delete" && act !== "keep") return false;
    var cur = heldDeletes();
    if (!cur || typeof sig !== "string" || cur.sig !== sig) return false;
    var parts = sig.split("|"), ok = {};
    if (parts[0]) ok.here = { sig: parts[0], act: act };
    if (parts[1]) ok.oros = { sig: parts[1], act: act };
    writeJson(DEL_OK_KEY, ok);
    setTimeout(function () { if (!syncInFlight) sync("manual").catch(function () {}); else armDebounce(); }, 0);
    return true;
  }

  // ---------- Pull: apply remote changes onto local FS ----------
  // Rules (per path, remote manifest = cloud truth):
  //   · path queued locally            → SKIP (local work wins; the
  //                                      queue is the in-flight override)
  //   · remote entry ≠ local cache     → download + decrypt + FS write,
  //                                      unless the local file holds
  //                                      unsynced content (VD-4: kept
  //                                      and queued — same "local
  //                                      wins" rule as the queue)
  //   · path in cache, gone from cloud → delete the local file, only
  //                                      if it still is what was
  //                                      synced (VD-4), and ONLY when
  //                                      a cloud manifest EXISTS.
  // VD-1: an ABSENT manifest says nothing about deletions. It is what
  // a factory reset on another device, a different Dropbox account or
  // a manifest that was never written look like — the old code read
  // it as "every file was deleted remotely" and removed the whole
  // local vault. The caller re-queues what this device holds instead.
  // VD-6: one file at a time, the local manifest saved after each
  // one, and one bad file is one failure — not the end of the sync.
  function applyRemote(cloud, lm, stats) {
    var cf = cloud.manifest.files;
    var chain = Promise.resolve();
    // VD-OD: rebuilt from a downloaded manifest; an idle check (the
    // cloud did not move, `same`) lists only this device's files, so the
    // cloud-only list stays as it was.
    var od = cloud.same ? getOnDemand() : {};
    // VD-ODB: a cloud-only file the last pull already listed, unchanged in
    // the cloud and not written here since (a local write is queued), is
    // listed again without asking the disk: a computer's mirror is tens of
    // thousands of files, and a phone stat-ed each one on every pull.
    var odWas = odGet();

    Object.keys(cf).forEach(function (path) {
      chain = chain.then(function () {
        var entry = cf[path];
        if (!entry || typeof entry.h !== "string") return null;
        var cached = lm.files[path];
        var queued = queueHas(path);
        if (cached && cached.h === entry.h) {
          if (!queued) lm.files[path] = entry;         // meta refresh only
          return null;                                 // the cloud did not move: plain local work, or nothing
        }
        var was = odWas[path];
        if (!cached && !queued && was && was.h === entry.h && !fetchedLate[path] && isOnDemand(path)) { od[path] = entry; return null; }
        // The cloud has a version this device has not seen.
        return localState(path, cached, entry).then(function (state) {
          // VD-OD: a Drive file this device never held stays in the
          // cloud (listed, fetched when opened). One it holds is kept
          // up to date like any other file.
          if (state === "absent" && !cached && !queued && isOnDemand(path)) {
            od[path] = entry;
            return null;
          }
          if (state === "remote") {                    // already identical
            lm.files[path] = entry;
            setLocalManifest(lm);
            if (queued) queueDrop(path);
            return null;
          }
          if (state === "changed") {
            // BOTH sides changed this file. Local stays at its path
            // and goes up (the queue rule); the cloud's version is
            // kept NEXT to it as a copy — neither is lost.
            function keepLocal() {
              return saveConflictCopy(path, entry, lm, stats).then(function () {
                if (!queued) queueTouch(path);
                stats.kept++;
              });
            }
            if (queued) return keepLocal();
            // VD-NEWER (2026-12-08): not local work in flight, and the
            // local file was last written BEFORE the cloud's version went
            // up: the cloud's is the newer one, so it takes the path and
            // the local file is the copy beside it. A device whose base
            // was lost (local manifest not saved: a full localStorage)
            // saw every file it held from days before as "changed", kept
            // those old copies at their paths and sent them up over the
            // newer ones (the shared inbox, 2026-12-08).
            return localOlder(path, entry).then(function (older) {
              return older ? saveLocalAside(path, entry, lm, stats) : keepLocal();
            });
          }
          // "clean" (safe to replace) or "absent". Absent AND queued =
          // deleted here while it was edited elsewhere: the edit wins.
          // VD-STALEQ (2026-12-23): clean AND queued = queued with nothing
          // changed (a seed, a tree touch, the same bytes written again):
          // the file is what this device last synced, no local work, so the
          // cloud's newer version takes the path unless the path is queued
          // AGAIN while it downloads. Keeping the base sent it back up over
          // the newer version (the shared folder, 2026-12-23 19:15 UTC).
          // VD-BEHIND: "behind" (the local file is what the cloud's version
          // was made from) is replaced the same way.
          var seqBefore = queued ? getQueueMap()[path] : undefined;
          return downloadObject(entry).then(function (plain) {
            if (queueHas(path) && state !== "absent") {
              if ((state !== "clean" && state !== "behind") || getQueueMap()[path] !== seqBefore) return null;   // edited while downloading
              return localState(path, cached, entry).then(function (now) {
                if (now === "remote") { lm.files[path] = entry; setLocalManifest(lm); queueDrop(path); return null; }
                if ((now !== "clean" && now !== "behind") || getQueueMap()[path] !== seqBefore) return null;   // edited meanwhile: stays local work
                return ownWrite(path, new Blob([plain], {
                  type: entry.mime || "application/octet-stream"
                })).then(function () {
                  lm.files[path] = entry;
                  setLocalManifest(lm);
                  if (getQueueMap()[path] === seqBefore) queueDrop(path);
                  stats.downloaded++;
                });
              });
            }
            return ownWrite(path, new Blob([plain], {
              type: entry.mime || "application/octet-stream"
            })).then(function () {
              lm.files[path] = entry;
              setLocalManifest(lm);
              if (state === "absent") queueDrop(path);
              stats.downloaded++;
            });
          });
        }).catch(function (e) { fileFail(stats, path, e); });
      });
    });

    if (cloud.rev !== null) {
      // DEL-BRAKE: what the cloud no longer lists, decided as one set.
      var goneThere = Object.keys(lm.files).filter(function (p) { return !cf[p]; });
      var cfHashes = {};
      Object.keys(cf).forEach(function (p) { if (cf[p] && typeof cf[p].h === "string") cfHashes[cf[p].h] = true; });
      var counted = goneThere.filter(function (p) { return !(lm.files[p] && cfHashes[lm.files[p].h]); });   // moved elsewhere: not a loss
      var verdict = cloud.same ? "go" : delBrake("oros", delUncovered(counted, cloud.manifest.more, Date.now()), lm.files);
      delHeldOros = {};
      if (verdict === "wait") {
        // Nothing leaves this device; the files are not written back to
        // the cloud either (manifestToWrite) until the person answers.
        goneThere.forEach(function (p) { delHeldOros[p] = true; });
        stats.heldDeletes = (stats.heldDeletes || 0) + goneThere.length;
        goneThere = [];
      } else if (verdict === "keep") {
        // Kept: they go up again from this device, as new files.
        goneThere.forEach(function (p) {
          delete lm.files[p];
          queueTouch(p);
        });
        setLocalManifest(lm);
        goneThere = [];
      }
      goneThere.forEach(function (path) {
        chain = chain.then(function () {
          // VD-STALEQ (2026-12-23): queued with nothing changed (the file is
          // still its base) is no local work: the deletion made elsewhere
          // applies here too, unless the path is queued again meanwhile.
          // Sending the base back up brought deleted files back.
          if (queueHas(path)) {
            var seq = getQueueMap()[path];
            return localState(path, lm.files[path], null).then(function (st) {
              if (st !== "clean" || getQueueMap()[path] !== seq) return null;   // local edit in flight
              return ownRemove(path).then(function () {
                stats.deleted++;
                delete lm.files[path];
                setLocalManifest(lm);
                if (getQueueMap()[path] === seq) queueDrop(path);
              });
            }).catch(function (e) { fileFail(stats, path, e); });
          }
          return localState(path, lm.files[path], null).then(function (state) {
            if (state === "changed") {                 // edited here since the last sync
              queueTouch(path);
              stats.kept++;
              return null;
            }
            var gone = (state === "absent")
              ? Promise.resolve()
              : ownRemove(path).then(function () { stats.deleted++; });
            return gone.then(function () {
              delete lm.files[path];
              setLocalManifest(lm);
            });
          }).catch(function (e) { fileFail(stats, path, e); });
        });
      });
    }

    chain = chain.then(function () { return applyDirs(cloud, lm, stats); });

    return chain.then(function () {
      // An entry the device now holds is no longer "in the cloud only".
      Object.keys(od).forEach(function (p) { if (lm.files[p]) delete od[p]; });
      setOnDemand(od);
      return lm;
    });
  }

  // VD-DIR: folders, after the files (a deleted folder's files are gone
  // by now, so it can be empty). New folders shallow first, deletions
  // deepest first. A queued path is local work: the push decides it.
  function applyDirs(cloud, lm, stats) {
    if (!cloud.same) lm.more = cloud.manifest.more || {};
    var cd = cloud.manifest.dirs;
    if (!cd || cloud.same) return Promise.resolve();
    var paths = Object.keys(cd).filter(function (p) {
      return dirNewer(cd[p], lm.dirs[p]) && !queueHas(p);
    });
    var made = paths.filter(function (p) { return dirLive(cd[p]); }).sort();
    var gone = paths.filter(function (p) { return !dirLive(cd[p]); }).sort().reverse();
    var chain = Promise.resolve();
    made.forEach(function (p) {
      chain = chain.then(function () {
        return FS().stat(p).then(function (st) { return st.dir ? "dir" : "file"; },
                                 function (e) { if (isMissing(e)) return "none"; throw e; })
          .then(function (have) {
            if (have === "file") return null;          // a file holds the name here: leave both
            var step = have === "none" ? ownMkdir(p) : Promise.resolve();
            return step.then(function () {
              lm.dirs[p] = cd[p];
              setLocalManifest(lm);
              if (have === "none") stats.dirs = (stats.dirs || 0) + 1;
            });
          }).catch(function (e) { fileFail(stats, p, e); });
      });
    });
    gone.forEach(function (p) {
      chain = chain.then(function () {
        // A folder this device holds and has not queued: deleted elsewhere
        // (also one that was only there because of its files), it goes
        // when it is empty.
        return FS().ls(p).then(function (list) { return list || []; },
                               function (e) { if (isMissing(e)) return null; throw e; })
          .then(function (list) {
            if (list && list.length) {
              // Something is in it here: the folder stays and goes up again.
              lm.dirs[p] = { m: dirStamp(lm.dirs[p]) };
              setLocalManifest(lm);
              queueTouch(p);
              stats.kept++;
              return null;
            }
            var rm = list ? ownRemove(p).then(function () { stats.deleted++; }) : Promise.resolve();
            return rm.then(function () {
              lm.dirs[p] = cd[p];
              setLocalManifest(lm);
            });
          }).catch(function (e) { fileFail(stats, p, e); });
      });
    });
    return chain;
  }

  // ---------- Object upload (encrypt + content-address) ----------
  function uploadObject(plainBuf, hash) {
    return Promise.all([sealV2(plainBuf), objectKey(hash)]).then(function (r) {
      return ST().putObject(r[1], new Blob([r[0]]));
    });
  }

  // Is this content already stored? The manifest we pulled says so —
  // and one cheap existence probe confirms it (an object upload that
  // failed without anyone noticing must not leave a manifest pointing
  // at nothing forever).
  function objectStored(hash, cloudHashes) {
    if (!cloudHashes[hash]) return Promise.resolve(false);
    return objectKey(hash).then(function (key) {
      return ST().getRevision(key);
    }).then(function (rev) { return rev !== null; }, function () { return false; });
  }

  // ---------- Push: upload queued local work, then manifest ----------
  // Uploads every queued path's current content (content-addressed,
  // immutable objects — no conditional write needed), then writes the
  // merged manifest CONDITIONALLY on the cloud rev we pulled (null =
  // "there must be no manifest yet"). On storage-conflict (another
  // device won the race) the whole sync is retried (MAX_SYNC_TRIES)
  // so both sides' work converges.
  // VD-3: a queued path whose file is GONE is a deletion. FS().read()
  // rejects for a missing file (it never resolved null as the old
  // code expected), so the first deleted file made every later sync
  // fail — deletions never reached the cloud and nothing else did.
  function pushCloud(lm, cloud, stats, held) {
    var snap = getQueueMap();
    held = held || {};
    var done = {};
    var cloudHashes = {};                          // content already stored as v2
    Object.keys(cloud.manifest.files).forEach(function (p) {
      var e = cloud.manifest.files[p];
      if (e && typeof e.h === "string" && e.v !== 1) cloudHashes[e.h] = true;
    });
    var legacyDone = [];                           // legacy hashes converted in this push
    var gone = {};                                 // paths this push deletes
    var emptied = {};                              // VD-DIR: files this push deletes
    var sent = [];                                 // VD-GC: [path, hash] uploaded in this push
    var dels = [];                                 // DEL-BRAKE: queued paths gone from the disk, decided after the reads
    var upPaths = {};                              // paths this push gave a new entry
    var changed = false;                           // anything for the manifest write
    var waitPull = 0;                              // PUSH-SYNCED: paths left for a pass that read the cloud whole
    var failedPull = stats.failedPaths || {};
    var pullShort = (stats.pullFailed || 0) > PUSH_FAIL_MAX;
    var delNote = null;                            // DEL-BRAKE: the set the person let go, noted in the manifest

    // VD-KEY: nothing goes up before the vault key exists IN THE
    // CLOUD. No manifest there = the vault is being created or was
    // wiped: a key still cached in memory may have no key file any
    // more (everything would go up sealed with a key nobody else can
    // obtain) — so look again, and create the file if it is gone.
    if (cloud.rev === null) vaultKeys = null;
    var chain = loadVaultKeys(true).then(function () {});
    Object.keys(snap).forEach(function (path) {
      if (held[path]) return;                      // VD-SETTLE: stays queued, goes up later
      // PUSH-SYNCED: this pass could not bring the cloud's version of the
      // path here, so it does not know what it would send over.
      if (failedPull[path]) { waitPull++; return; }
      chain = chain.then(function () {
        return FS().read(path).then(function (blob) {
          // PUSH-SYNCED: a pull that fell short sends only new files.
          if (pullShort && (cloud.manifest.files[path] || lm.files[path])) { waitPull++; return null; }
          return blob.arrayBuffer().then(function (buf) {
            return VC().sha256Hex(buf).then(function (hash) {
              // VD-STALEQ: the file is still this device's base and the
              // cloud has moved on: nothing changed here, so nothing goes
              // up (a base sent over a newer version is a silent revert).
              // The next pull brings the cloud's version.
              var base = lm.files[path], now = cloud.manifest.files[path];
              // A base the cloud no longer lists (cloud.rev: a manifest exists)
              // was deleted elsewhere: it is not sent back up either.
              // VD-BEHIND: nor a file the cloud's version was made from.
              if ((base && base.h === hash && ((now && typeof now.h === "string" && now.h !== hash) || (!now && cloud.rev !== null))) ||
                  (now && typeof now.h === "string" && now.h !== hash && now.b === hash)) {
                done[path] = snap[path];
                return null;
              }
              var entry = {
                h: hash,
                s: blob.size,
                m: nowIso(),
                mime: blob.type || "application/octet-stream"
              };
              // VD-BEHIND: the content this version was made from (this
              // device's base), so a device still holding that content
              // knows it is behind, not a change of its own.
              if (base && typeof base.h === "string" && base.h !== hash && base.v !== 1) entry.b = base.h;
              // Upload only if this content is NOT already stored —
              // copies / renames / re-pushes of identical content
              // cost one existence probe, not a transfer.
              return objectStored(hash, cloudHashes).then(function (stored) {
                if (stored) return null;
                sent.push([path, hash, blob.size]);
                return uploadObject(buf, hash);
              }).then(function () {
                cloudHashes[hash] = true;
                var was = lm.files[path];
                if (was && was.v === 1 && typeof was.h === "string") legacyDone.push(was.h);
                lm.files[path] = entry;
                upPaths[path] = true;
                changed = true;
                stats.uploaded++;
                done[path] = snap[path];
              });
            });
          });
        }, function (e) {
          if (isMissing(e)) {                          // deleted locally: decided below (DEL-BRAKE)
            if (pullShort) { waitPull++; return null; }   // PUSH-SYNCED: no deletion from a disk behind the cloud
            dels.push(path);
            return null;
          }
          if (isDirErr(e)) {                           // VD-DIR: a folder is listed, nothing stored
            if (pullShort && !(cloud.manifest.dirs && dirLive(cloud.manifest.dirs[path]))) { waitPull++; return null; }
            if (!dirLive(lm.dirs[path])) { lm.dirs[path] = { m: dirStamp(lm.dirs[path]) }; changed = true; }
            done[path] = snap[path];
            return null;
          }
          throw e;
        }).catch(function (e) { fileFail(stats, path, e); });   // stays queued
      });
    });

    // DEL-BRAKE: this device's deletions, as one set. A file whose content
    // stays listed under another path (moved or copied in this pass) is
    // not a loss and not counted.
    chain = chain.then(function () {
      if (pullShort) return;                        // nothing was decided: deletions wait (PUSH-SYNCED)
      var gonePaths = {}, kept = {};
      dels.forEach(function (p) { gonePaths[p] = true; });
      Object.keys(lm.files).forEach(function (p) { if (!gonePaths[p] && lm.files[p]) kept[lm.files[p].h] = true; });
      var counted = dels.filter(function (p) { return lm.files[p] && !kept[lm.files[p].h]; });
      var verdict = delBrake("here", counted, lm.files);
      if (verdict === "approved") delNote = { at: Date.now(), n: counted.length, g: delGroups(counted) };
      if (verdict === "wait") {                     // all of them stay queued, nothing leaves the cloud
        stats.heldDeletes = (stats.heldDeletes || 0) + dels.length;
        return;
      }
      dels.forEach(function (path) {
        if (verdict === "keep" && lm.files[path]) {
          // Kept: the cloud keeps the file and the next pull brings it
          // back here (or lists it in the cloud only, VD-OD).
          delete lm.files[path];
          done[path] = snap[path];
          changed = true;
          stats.keptBack = (stats.keptBack || 0) + 1;   // the next pull must read the cloud
          return;
        }
        if (lm.files[path]) { delete lm.files[path]; stats.deleted++; emptied[path] = true; }
        // VD-DIR: a deleted folder, listed or there because of its files.
        if (dirLive(lm.dirs[path]) || (!lm.dirs[path] && !emptied[path] && hadFilesUnder(path, cloud))) lm.dirs[path] = { m: dirStamp(lm.dirs[path]), x: 1 };
        else gone[path] = true;
        done[path] = snap[path];
        changed = true;
      });
    });

    // VD-DIR: a folder whose last file was deleted here, and that is
    // still here, stays a folder on the other devices too.
    chain = chain.then(function () { return keepEmptied(lm, emptied); });

    return chain.then(function () {
      stats.waitPull = waitPull;
      // DEL-BRAKE / PUSH-SYNCED: when everything this push could send waits
      // (for the person, or for a whole pull), the manifest is not
      // rewritten: a held set must not cost a write on every pass.
      if (!changed && !legacyDone.length && (stats.heldDeletes || waitPull)) {
        queueSettle(done);
        return { skipped: true };
      }
      // Conditional manifest write — the convergence point. The queue
      // is settled only AFTER it lands (SQ1), and only for what this
      // sync picked up (VD-5); a conflict re-runs attempt() with the
      // queue intact.
      var doc = {};
      var more = cloud.manifest.more || {};
      Object.keys(more).forEach(function (k) { doc[k] = more[k]; });
      doc.ver = 2;
      var notes = delOkNotes(more, Date.now());
      if (delNote) notes = notes.concat([delNote]).slice(-DEL_OK_KEEP);
      if (notes.length) doc.delOk = notes; else delete doc.delOk;
      doc.files = manifestToWrite(lm, cloud, gone, upPaths);
      doc.dirs = dirsMerge(cloud.manifest.dirs, lm.dirs, Date.now());
      lm.dirs = dirsMerge(lm.dirs, null, Date.now());
      var plain = new TextEncoder().encode(JSON.stringify(doc));
      return sealV2(plain.buffer).then(function (sealed) {
        var size = sealed.byteLength || 0;
        plain = null;
        return ST().putObject(MANIFEST_KEY, new Blob([sealed]), cloud.rev)
          .then(function (res) {
            cloudCache = null;
            if (size >= BIG_MANIFEST) {
              lastPullBytes = size;
              lastPushAt = Date.now();
            }
            queueSettle(done);
            try { localStorage.removeItem(ABSENT_KEY); } catch (e) {}
            // The new manifest has landed: legacy objects that no
            // entry points to any more can go. Best-effort — a
            // leftover is only wasted space.
            var still = {};
            Object.keys(lm.files).forEach(function (p) {
              if (lm.files[p].v === 1) still[lm.files[p].h] = true;
            });
            legacyDone.forEach(function (h) {
              if (!still[h]) ST().deleteObject(OBJECTS_PREFIX + h).catch(function () {});
            });
            noteSent(sent);
            noteChurn(sent);
            if (size < BIG_MANIFEST) return res;
            // VD-BIG2: what was just written is the cloud's manifest, if
            // the write's own revision is the one the cloud reports now.
            return revOfPut(res).then(function (mine) {
              if (!mine) return res;
              return ST().getRevision(MANIFEST_KEY).then(function (now) {
                if (now === mine) cachePut(mine, { ver: 1, files: doc.files, dirs: doc.dirs, more: manifestMore(doc) });
                return res;
              }, function () { return res; });
            });
          });
      });
    });
  }

  // VD-OD: the manifest written is what this device holds PLUS every
  // cloud entry it did not apply: on-demand files it never downloaded,
  // and files whose download failed in this sync. Writing only the
  // local cache dropped those entries from the cloud, which every other
  // device then read as a deletion.
  // (An idle check hands over this device's own list as the "cloud"
  // manifest, so the cloud-only list is added too.)
  function hadFilesUnder(path, cloud) {
    var pre = path + "/", cf = cloud.manifest.files;
    for (var k in cf) { if (Object.prototype.hasOwnProperty.call(cf, k) && k.indexOf(pre) === 0) return true; }
    return false;
  }

  function keepEmptied(lm, gone) {
    var seen = {}, chain = Promise.resolve();
    Object.keys(gone).forEach(function (p) {
      var dir = p.slice(0, p.lastIndexOf("/"));
      if (dir === ROOT_PATH || !dir || seen[dir] || dirLive(lm.dirs[dir])) return;
      seen[dir] = true;
      chain = chain.then(function () {
        return FS().stat(dir).then(function (st) {
          if (st.dir) lm.dirs[dir] = { m: dirStamp(lm.dirs[dir]) };
        }, function () {});
      });
    });
    return chain;
  }

  function manifestToWrite(lm, cloud, gone, upPaths) {
    var out = {}, cf = cloud.manifest.files, od = odGet();
    [od, cf].forEach(function (src) {
      Object.keys(src).forEach(function (p) {
        if (!lm.files[p] && !gone[p] && src[p] && typeof src[p].h === "string") out[p] = src[p];
      });
    });
    Object.keys(lm.files).forEach(function (p) {
      // DEL-BRAKE: a file the cloud deleted and that waits for the person
      // here is not written back (unless it was changed here since).
      if (delHeldOros[p] && !(upPaths && upPaths[p])) return;
      // PUSH-SYNCED: a path whose cloud version this pass neither took
      // (its download failed, or it was edited while downloading) nor
      // replaced (uploaded) keeps the cloud's entry. Writing this
      // device's older entry there was a silent revert of the newer one.
      var c = cf[p];
      if (c && typeof c.h === "string" && lm.files[p] && lm.files[p].h !== c.h && !(upPaths && upPaths[p])) { out[p] = c; return; }
      out[p] = lm.files[p];
    });
    return out;
  }

  // FILES-V: the first sync of a device queues its whole disk once.
  // Until now the disk travelled as one blob in the main sync file;
  // from here on the vault is the only channel, so every file this
  // device holds must be offered to it (identical files cost one
  // existence probe each, not a transfer).
  function seedOnce() {
    if (localStorage.getItem(SEED_KEY) === "1") return Promise.resolve();
    return walkFiles(ROOT_PATH).then(function (files) {
      queueTouchMany(files);
      try { localStorage.setItem(SEED_KEY, "1"); } catch (e) {}
    });
  }

  // VD-DIR: once per device, the folders that are already empty here
  // are offered too (they were made before folders synced). A folder
  // with something in it needs no entry: what is in it brings it along.
  function emptyDirs(path) {
    return FS().ls(path).then(function (list) {
      list = list || [];
      if (!list.length) return path === ROOT_PATH ? [] : [path];
      var out = [], chain = Promise.resolve();
      list.forEach(function (e) {
        if (!e.dir) return;
        chain = chain.then(function () {
          return emptyDirs(path + "/" + e.name).then(function (more) { out = out.concat(more); });
        });
      });
      return chain.then(function () { return out; });
    }, function () { return []; });
  }
  function seedDirsOnce() {
    if (localStorage.getItem(DIR_SEED_KEY) === "1") return Promise.resolve();
    return emptyDirs(ROOT_PATH).then(function (dirs) {
      var lm = getLocalManifest();
      queueTouchMany(dirs.filter(function (d) { return !dirLive(lm.dirs[d]); }));
      try { localStorage.setItem(DIR_SEED_KEY, "1"); } catch (e) {}
    });
  }

  // GATE-FRESH (2026-12-15): lastOkStartAt = when the last pass that ended
  // well STARTED: a pass that started after a moment has read the cloud
  // after it (lastOkAt alone could be a pass that pulled before it).
  var lastError = null, lastOkAt = 0, lastOkStartAt = 0;
  // GATE-SYNCED (2026-12-25): how many files the last pass that ended
  // could not apply (-1 before any pass ended on this page).
  var lastFailed = -1;
  var idle = Promise.resolve();                    // settles when no sync runs
  function synced() { return lastOkAt > 0 && lastFailed >= 0 && lastFailed <= PUSH_FAIL_MAX; }

  // GATE-PATH (2026-12-19): is this device's copy of ONE file the version
  // the cloud holds now? A Gate append or edit (GATE-FRESH) waited for a
  // whole pass that started after the call, and on a computer with a big
  // orOS Drive (about 84,000 files) a pass does not fit in a live call:
  // every live append was refused. One file needs far less: "fresh" when
  // the cloud did not move since this device applied all of it (`getRev`,
  // one metadata call), or when the cloud's entry for the path has the
  // hash this device's books have (neither side has it = a new file).
  // Anything else ("stale": the cloud has a version this device has not
  // taken, or its books lost the file) waits for a pass as before. Reads
  // only: nothing is written, the manifest read is kept per revision.
  var pathMan = null;                              // { rev, files } of the last manifest read here
  function pathFresh(path) {
    if (!usable()) return Promise.resolve("fresh");
    if (typeof path !== "string" || !under(path, ROOT_PATH)) return Promise.resolve("stale");
    return odLoad().then(function () {
      var mine = getLocalManifest().files[path] || null;
      return ST().getRevision(MANIFEST_KEY).then(function (rev) {
        if (rev === null) return "fresh";          // no manifest in the cloud: nothing newer there (VD-1)
        if (rev === getRev()) return "fresh";      // the cloud did not move since this device applied it
        var got = pathMan && pathMan.rev === rev ? Promise.resolve(pathMan.files)
          : ST().getObject(MANIFEST_KEY).then(function (buf) {
              if (!buf) return {};
              return openManifest(buf).then(function (m) {
                pathMan = { rev: rev, files: (m && m.files) || {} };
                return pathMan.files;
              });
            });
        return got.then(function (cf) {
          var c = Object.prototype.hasOwnProperty.call(cf, path) ? cf[path] : null;
          var cl = c && typeof c.h === "string" ? c : null;
          if (!cl && !mine) return "fresh";        // neither side has it: a new file
          return cl && mine && cl.h === mine.h ? "fresh" : "stale";
        });
      });
    });
  }

  // VD-OD: fetch / evict run between syncs, never inside one (both
  // change the local manifest that a running sync holds in memory).
  var odChain = Promise.resolve();
  function betweenSyncs(fn) {
    var run = odChain.then(function () { return odLoad(); }).then(function wait() {
      return syncInFlight ? idle.then(wait) : fn();
    });
    odChain = run.catch(function () {});
    return run;
  }

  // Download one on-demand file onto the disk; from then on it is an
  // ordinary synced file of this device.
  var CLOUD_BLOB_MAX = 200 * 1024 * 1024;           // G-S1: read in memory up to this
  // DRV-OPEN (2026-12-12): opening a file must not wait for a whole
  // sync. On a computer that mirrors tens of thousands of files a sync
  // runs for minutes, and one ends only to let the next begin (pending
  // changes), so a fetch that waited for a gap between syncs showed
  // "Downloading…" for ever. Now the object is downloaded and written
  // at once (the download touches no sync state; the write is this
  // device's own, never queued), and only the bookkeeping (local
  // manifest, cloud-only list) waits for a gap. Until it runs the path
  // is in `fetchedLate`: a pull then asks the disk for it instead of
  // listing it as cloud-only again unseen (VD-ODB), so a sync that
  // ran meanwhile takes it as "remote" (identical) like any file.
  var fetchedLate = {};                            // path → entry written, books not yet done
  // opts (DRV-PROG, optional): { onProgress(received, total), signal }
  // passed to the storage read; a stopped read rejects "aborted" and
  // writes nothing.
  function fetchOnDemand(path, opts) {
    return odLoad().then(function () {
      if (fetchedLate[path]) return path;          // on the disk already, books pending
      var entry = odGet()[path];
      if (!entry) {
        return FS().stat(path).then(function () { return path; }, function () {
          throw new Error("not in the vault");
        });
      }
      return downloadObject(entry, opts).then(function (plain) {
        if (opts && opts.signal && opts.signal.aborted) throw new Error("aborted");
        return ownWrite(path, new Blob([plain], { type: entry.mime || "application/octet-stream" }));
      }).then(function () {
        fetchedLate[path] = entry;
        // No sync running: the books now, as before. Else in the gap.
        if (!syncInFlight) fetchedBooks(path, entry);
        else betweenSyncs(function () { fetchedBooks(path, entry); }).catch(function () {});
        emit("fetched", path);
        return path;
      });
    });
  }
  // The file on the disk is `entry` (or an edit of it, queued): that
  // is its base from now on, and it is no longer cloud-only. A newer
  // cloud version then arrives as an ordinary update (VD-4).
  function fetchedBooks(path, entry) {
    if (fetchedLate[path] !== entry) return;
    delete fetchedLate[path];
    var lm = getLocalManifest();
    if (!lm.files[path]) { lm.files[path] = entry; setLocalManifest(lm); }
    var od2 = getOnDemand();
    if (od2[path]) { delete od2[path]; setOnDemand(od2); }
  }

  // Free space: Drive files under `folder` that are exactly what was
  // synced (VD-4 "clean") leave the disk and go back to the cloud-only
  // list. Anything edited or queued stays. Resolves the count removed.
  function evictOnDemand(folder) {
    return betweenSyncs(function () {
      if (!under(folder, DRIVE_ROOT)) return 0;
      var lm = getLocalManifest(), n = 0, chain = Promise.resolve();
      Object.keys(lm.files).forEach(function (p) {
        if (!under(p, folder) || queueHas(p) || keptOffline(p)) return;
        chain = chain.then(function () {
          var entry = lm.files[p];
          return localState(p, entry, null).then(function (state) {
            if (state !== "clean" && state !== "absent") return null;
            return (state === "absent" ? Promise.resolve() : ownRemove(p)).then(function () {
              var cur = getLocalManifest();
              delete cur.files[p];
              setLocalManifest(cur);
              var od = getOnDemand();
              od[p] = entry;
              setOnDemand(od);
              n++;
            });
          }).catch(function () {});
        });
      });
      return chain.then(function () { return n; });
    });
  }

  // Delete in the cloud: Drive files at or under `path` that this device
  // holds only as cloud-only entries. Each one is taken into the local
  // manifest exactly as the cloud has it and queued; with no file on
  // the disk the next push reads that as a deletion (VD-3), the same
  // way as a synced file deleted here. A version changed elsewhere in
  // the meantime is not this entry: the pull downloads it and the
  // edit wins (VD-4). Files on the disk are the caller's (Files moves
  // them to the Trash). Resolves the count queued.
  function removeOnDemand(path) {
    return betweenSyncs(function () {
      if (typeof path !== "string" || !under(path, DRIVE_ROOT) || path === DRIVE_ROOT) return 0;
      var od = getOnDemand(), lm = getLocalManifest(), picked = [];
      Object.keys(od).forEach(function (p) {
        if (!under(p, path) || !od[p] || typeof od[p].h !== "string") return;
        if (!lm.files[p]) lm.files[p] = od[p];
        delete od[p];
        picked.push(p);
      });
      if (!picked.length) return 0;
      setLocalManifest(lm);
      setOnDemand(od);
      queueTouchMany(picked);
      armDebounce();
      tellQueue();
      return picked.length;
    });
  }

  function fetchKept() {
    // Its files are fetched by the next sync: forget the cached rev so
    // an idle check does not skip the download.
    setRev(null);
    setTimeout(function () { sync("offline").catch(function () {}); }, 0);
  }
  function setKeptOfflineAll(folder, on) {
    if (typeof folder !== "string" || !under(folder, DRIVE_ROOT) || folder === DRIVE_ROOT) return false;
    var cur = allRead(), f = cur.f.filter(function (x) { return x !== folder; });
    if (on) f.push(folder);
    var next = allClean({ ver: 1, m: Math.max(Date.now(), cur.m + 1), f: f });
    if (JSON.stringify(next.f) === JSON.stringify(cur.f)) return true;
    writeJson(ALL_KEY, next);
    if (JSON.stringify(allRead().f) !== JSON.stringify(next.f)) return false;   // storage full
    try { if (window.orosSync && typeof window.orosSync.markDirty === "function") window.orosSync.markDirty(); } catch (e) {}
    if (on) fetchKept();
    return true;
  }
  function allSlice(n) {
    var S = window.orosSync;
    if (S && typeof S.registerSlice === "function") {
      S.registerSlice("driveoffline", function () { var raw = null; try { raw = localStorage.getItem(ALL_KEY); } catch (e) {} return raw ? allRead() : null; },
        function (data) {
          var v = allClean(data), cur = allRead();
          if (JSON.stringify(v) === JSON.stringify(cur)) return;
          var added = v.f.some(function (x) { return cur.f.indexOf(x) < 0; });
          writeJson(ALL_KEY, v);                        // pulled: never markDirty
          if (added) fetchKept();
        }, ALL_KEY, allMerge);
      return;
    }
    if (n < 40) setTimeout(function () { allSlice(n + 1); }, 500);
  }
  function setKeptOffline(folder, on) {
    if (typeof folder !== "string" || !under(folder, DRIVE_ROOT)) return false;
    var l = deviceFolders().filter(function (f) { return f !== folder; });
    if (on) l.push(folder);
    if (l.length) writeJson(OFFLINE_KEY, l); else { try { localStorage.removeItem(OFFLINE_KEY); } catch (e) {} }
    if (on) fetchKept();
    return true;
  }

  // ---------- Full sync (pull → apply → push-if-queued) ----------
  // VD-BIG: the engine's look at a big manifest waits for its turn.
  function bigWait(reason) {
    if (lastPullBytes < BIG_MANIFEST) return 0;
    var left = 0;
    if (BIG_REASONS[reason] && !getQueue().length) left = lastPullAt + BIG_GAP_MS - Date.now();
    else if (BIG_PUSH_REASONS[reason] && lastPushAt) left = lastPushAt + BIG_PUSH_GAP_MS - Date.now();
    return left > 0 ? left : 0;
  }
  var bigAt = 0;
  function armBig(ms) {
    var at = Date.now() + ms + 1000;
    if (bigTimer && bigAt <= at) return;            // one already comes sooner
    if (bigTimer) clearTimeout(bigTimer);
    bigAt = at;
    bigTimer = setTimeout(function () {
      bigTimer = null;
      if (!usable()) return;
      if (syncInFlight) { armBig(5000); return; }
      sync("late").catch(function () {});
    }, ms + 1000);
  }
  // P5: a sync still running after LONG_SYNC keeps the computer awake
  // until it ends (Quick settings › Keep awake › While a long job runs).
  var LONG_SYNC = 30000;
  function longSync() {
    var stop = null;
    var t = setTimeout(function () {
      try {
        var Q = typeof window !== "undefined" && window.orosQS;
        if (Q && typeof Q.job === "function") stop = Q.job("files-sync");
      } catch (e) {}
    }, LONG_SYNC);
    if (t && typeof t.unref === "function") t.unref();
    return function () {
      clearTimeout(t);
      if (stop) { var s = stop; stop = null; try { s(); } catch (e) {} }
    };
  }
  function sync(reason) {
    if (syncInFlight) return Promise.reject(new Error("vault busy"));
    if (!usable())    return Promise.resolve({ ok: true, skipped: true });
    var wait = bigWait(reason);
    if (wait) { armBig(wait); return Promise.resolve({ ok: true, skipped: true, later: wait }); }
    syncInFlight = true;
    var passStart = Date.now();
    emit("start", reason);
    var release;
    idle = new Promise(function (r) { release = r; });
    var awakeEnd = longSync();
    var idleRelease = release;
    release = function () { awakeEnd(); idleRelease(); };

    var stats = { downloaded: 0, uploaded: 0, deleted: 0, kept: 0, failed: 0, conflicts: 0 };
    var tries = 0;

    function attempt() {
      var lm = null;
      var cloud = null;                             // what THIS attempt pulled
      stats.failedPaths = {};                       // PUSH-SYNCED: what this attempt's pull could not apply
      stats.pullFailed = 0;
      stats.heldDeletes = 0;                        // DEL-BRAKE
      stats.keptBack = 0;
      // The disk must answer first: an unavailable disk (EIO) reads
      // like "every file is missing" — never sync against that.
      // SY-ROOM: the local manifest is read once the database is.
      return odLoad().then(function () { lm = getLocalManifest(); return fsReady(); })
        .then(seedOnce)
        .then(seedDirsOnce)
        .then(function () { return fetchCloudManifest(lm); })
        .then(function (c) {
          cloud = c;
          if (cloud.rev === null) {
            setOnDemand({});                         // nothing is in the cloud
            // VD-1: no manifest in the cloud. Whatever this device
            // holds as "synced" is not there (any more) — it goes up
            // again; nothing local is touched.
            Object.keys(lm.files).forEach(function (p) {
              if (!queueHas(p)) queueTouch(p);
            });
          }
          // VD-DIR: no manifest, or one an older orOS / orOS Drive wrote
          // without `dirs`: this device's folders go up again; nothing
          // local is touched.
          if (!cloud.same && !cloud.manifest.dirs) {
            Object.keys(lm.dirs).forEach(function (p) {
              if (dirLive(lm.dirs[p]) && !queueHas(p)) queueTouch(p);
            });
          }
          return applyRemote(cloud, lm, stats);
        })
        .then(function (lm) {
          stats.pullFailed = Object.keys(stats.failedPaths).length;
          // VD-KEY: a LEGACY entry whose file is on this device is
          // converted by pushing it once more (new key, new name).
          Object.keys(lm.files).forEach(function (p) {
            if (lm.files[p] && lm.files[p].v === 1 && !queueHas(p)) queueTouch(p);
          });
          if (!getQueue().length) {                 // nothing local pending
            setLocalManifest(lm);
            // The rev is remembered ONLY when every file was applied:
            // it is what lets the next idle check skip the download.
            setRev(stats.failed === 0 && !stats.heldDeletes ? cloud.rev : null);
            return { rev: cloud.rev, manifest: lm };
          }
          return settleHeld(getQueueMap(), reason, Date.now()).then(function (held) {
            var waiting = Object.keys(held).length;
            stats.waiting = waiting;
            if (waiting) armSettle();
            if (waiting === getQueue().length) {    // only big files still changing: no write now
              setLocalManifest(lm);
              setRev(null);
              return { rev: cloud.rev, manifest: lm };
            }
            return pushCloud(lm, cloud, stats, held).then(function (res) {
              // Success: the conditional write landed on the rev we
              // pulled. Probe the new rev once so REV_KEY stays an
              // honest record; failure is non-fatal.
              setLocalManifest(lm);
              return ST().getRevision(MANIFEST_KEY).then(function (newRev) {
                setRev((stats.failed === 0 && !stats.heldDeletes && !stats.keptBack && !getQueue().length) ? newRev : null);
                return res;
              }).catch(function () {
                setRev(null);
                return res;
              });
            });
          });
        })
        .catch(function (err) {
          // Conflict: another device's push beat ours. Retry the FULL
          // sync — fresh pull merges their work, then we push ours on
          // top. Bounded: give up loudly rather than loop forever.
          if (err && err.message === "storage-conflict" && tries < MAX_SYNC_TRIES) {
            tries++;
            emit("conflict-retry", tries);
            return attempt();
          }
          throw err;
        });
    }

    return attempt()
      .then(function () { return recheckSent(); })
      .then(function () {
        syncInFlight = false;
        release();
        lastError = null;
        lastOkAt = Date.now();
        lastOkStartAt = passStart;
        lastFailed = stats.failed || 0;
        delete stats.failedPaths;
        // A conflict that has been pushed is over: forget the markers
        // of paths that are no longer queued.
        try {
          var cm = readJson(CONFLICT_KEY);
          if (cm) {
            var keepC = {}, anyC = false;
            Object.keys(cm).forEach(function (p) { if (queueHas(p)) { keepC[p] = cm[p]; anyC = true; } });
            if (anyC) writeJson(CONFLICT_KEY, keepC); else localStorage.removeItem(CONFLICT_KEY);
          }
        } catch (eC) {}
        emit("done", reason);
        listeners.forEach(function (fn) {
          try { fn("stats", stats); } catch (e) {}
        });
        return { ok: true, stats: stats };
      })
      .catch(function (err) {
        syncInFlight = false;
        release();
        lastError = (err && (err.message || err.name)) || "error";
        emit("fail", reason + " — " + (err && err.message));
        throw err;
      });
  }

  // ---------- VD-SETTLE · big files wait until they stop changing ----------
  // A queued file of SETTLE_BYTES or more that was written less than
  // SETTLE_MS ago is left for a later sync: it stays queued, so it is
  // still local work that no remote version overwrites (VD-4), and
  // nothing about it changes except WHEN it goes up. A file held for
  // SETTLE_MAX_MS goes up anyway, and leaving the page ("hide") or a
  // manual sync sends everything at once. Deletions never wait (a
  // missing file has no size), nor do small files.
  var heldSince = {};                            // path → first sync that held it (memory)
  var settleTimer = null;
  function settleHeld(snap, reason, now) {
    var held = {};
    if (FLUSH_REASONS[reason]) { heldSince = {}; return Promise.resolve(held); }
    var chain = Promise.resolve();
    Object.keys(snap).forEach(function (path) {
      var at = +snap[path] || 0;
      if (!(now - at < SETTLE_MS) || (heldSince[path] && now - heldSince[path] >= SETTLE_MAX_MS)) {
        delete heldSince[path];
        return;
      }
      chain = chain.then(function () {
        return FS().stat(path).then(function (st) {
          if (!st || st.dir || !(+st.size >= SETTLE_BYTES)) { delete heldSince[path]; return; }
          held[path] = true;
          if (!heldSince[path]) heldSince[path] = now;
        }, function () { delete heldSince[path]; });
      });
    });
    return chain.then(function () { return held; });
  }
  function armSettle() {
    if (settleTimer) clearTimeout(settleTimer);
    function fire() {
      settleTimer = null;
      if (!getQueue().length || !usable()) return;
      if (syncInFlight) { settleTimer = setTimeout(fire, 5000); return; }
      sync("settle").catch(function () {});
    }
    settleTimer = setTimeout(fire, SETTLE_MS + 1000);
  }

  // Which files this device sent most (device-local, for Settings ›
  // Sync › Unused files in the cloud): each upload of new content is
  // one more object in the cloud.
  function readChurn() {
    var c = readJson(CHURN_KEY);
    if (!c || typeof c !== "object" || !c.f || typeof c.f !== "object") c = { since: Date.now(), f: {} };
    return c;
  }
  function noteChurn(sent) {
    if (!sent.length) return;
    try {
      var c = readChurn();
      sent.forEach(function (x) {
        var e = Array.isArray(c.f[x[0]]) ? c.f[x[0]] : [0, 0];
        c.f[x[0]] = [(+e[0] || 0) + 1, (+e[1] || 0) + (+x[2] || 0)];
      });
      var keys = Object.keys(c.f);
      if (keys.length > CHURN_MAX) {
        keys.sort(function (a, b) { return c.f[b][1] - c.f[a][1]; });
        keys.slice(CHURN_MAX).forEach(function (k) { delete c.f[k]; });
      }
      writeJson(CHURN_KEY, c);
    } catch (e) {}
  }
  // → [{ path, n, bytes }], most bytes first; since = when counting began
  function churnTop(max) {
    var c = readChurn();
    var out = Object.keys(c.f).map(function (p) {
      return { path: p, n: +c.f[p][0] || 0, bytes: +c.f[p][1] || 0 };
    }).filter(function (e) { return e.n > 1; });
    out.sort(function (a, b) { return b.bytes - a.bytes; });
    return { since: +c.since || 0, top: out.slice(0, max || 3) };
  }

  // ---------- Debounced auto-sync ----------
  function armDebounce() {
    if (debounceTimer) clearTimeout(debounceTimer);
    if (!usable()) return;
    function fire() {
      debounceTimer = null;
      if (!getQueue().length) return;
      if (syncInFlight) { debounceTimer = setTimeout(fire, 1000); return; }
      sync("debounce").catch(function () {});
    }
    debounceTimer = setTimeout(fire, DEBOUNCE_MS);
  }

  // ---------- Auto engine ----------
  function startAutoEngine() {
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") {
        if (getQueue().length) sync("hide").catch(function () {});
      } else {
        sync("visible").catch(function () {});
      }
    });
    window.addEventListener("online", function () {
      sync("online").catch(function () {});
    });
    // Disk hooks fire queueAdd() → debounce covers active editing.
    // Boot reconcile: catch up remote changes on load.
    setTimeout(function () { sync("boot").catch(function () {}); }, 4000);
    // FILES-V: the vault is the only channel of the Files disk now,
    // so it follows the engine's own rhythm too — after every
    // successful engine cycle, look at the manifest (one metadata
    // call when nothing moved).
    try {
      if (S() && typeof S().onAutoSync === "function") {
        S().onAutoSync(function (kind) {
          if (kind === "done") sync("engine").catch(function () {});
        });
      }
    } catch (e) {}
  }

  // ---------- DQ-1 · computers' upload queues, "send this first" (2026-12-21) ----------
  // orOS Drive on a computer writes, with the manifest commits it makes
  // anyway, what it still has to send up: top-level "queue" maps a
  // computer (Drive/<device>) to { t, n, b, next: [{ p, s }] } (at most
  // 20 names, in the order they go). This device only reads it (it is
  // kept as one of the manifest fields this version does not own, so
  // every rewrite here carries it on). "Send this first" is vault/
  // want.json, sealed like the manifest and written only by orOS:
  // { ver: 1, want: { <vault path>: <ms asked> } }. orOS Drive reads it
  // once per pass; an ask older than an hour counts for nothing, and
  // an ask only moves a file up that computer's queue (it never sends
  // what would not go, downloads or deletes anything).
  var WANT_KEY = "want.json", WANT_FOR = 3600000, WANT_MAX = 50, QUEUE_NEXT = 20;
  function drivePath(p) {
    if (typeof p !== "string" || p.length > 4096 || p.indexOf(ROOT_PATH + "/Drive/") !== 0) return false;
    return p.slice(ROOT_PATH.length + 1).split("/").every(function (seg) { return seg && seg !== "." && seg !== ".."; });
  }
  function cleanQueue(raw, now) {
    var out = [];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    Object.keys(raw).slice(0, 50).forEach(function (dev) {
      var q = raw[dev];
      if (!q || typeof q !== "object" || dev.length > 200 || dev.indexOf("/") >= 0) return;
      var n = Math.max(0, Math.floor(+q.n || 0)), b = Math.max(0, +q.b || 0), at = +q.t || 0;
      if (!isFinite(n) || !isFinite(b) || !isFinite(at)) return;
      var next = (Array.isArray(q.next) ? q.next : []).slice(0, QUEUE_NEXT).filter(function (x) {
        return x && drivePath(x.p);
      }).map(function (x) { return { path: x.p, size: Math.max(0, +x.s || 0) }; });
      out.push({ device: dev, at: at, files: n, bytes: b, next: next });
    });
    return out.sort(function (a, b) { return a.device < b.device ? -1 : a.device > b.device ? 1 : 0; });
  }
  // What each computer's orOS Drive still has to send, as of the
  // manifest this device applied last: [{ device, at, files, bytes, next: [{ path, size }] }].
  function driveQueue() {
    return odLoad().then(function () {
      return cleanQueue((getLocalManifest().more || {}).queue, Date.now());
    });
  }
  // Ask the computers' orOS Drive to send these vault paths first.
  // Resolves the number of asks now in the list.
  function wantFirst(paths) {
    var ask = (Array.isArray(paths) ? paths : [paths]).filter(drivePath).slice(0, WANT_MAX);
    if (!ask.length) return Promise.reject(new Error("want-path"));
    if (!usable()) return Promise.reject(new Error("vault-off"));
    var tries = 0;
    function once() {
      return loadVaultKeys(false).then(function (k) {
        if (!k) throw new Error("vault-empty");
        return ST().getRevision(WANT_KEY);
      }).then(function (rev) {
        var read = rev === null ? Promise.resolve(null) : ST().getObject(WANT_KEY).then(function (buf) {
          if (!buf) return null;
          return openV2(buf).then(function (plain) {
            try { return JSON.parse(new TextDecoder().decode(plain)); } catch (e) { return null; }
          }, function () { return null; });
        });
        return read.then(function (doc) {
          var now = Date.now(), want = {};
          var old = doc && doc.ver === 1 && doc.want && typeof doc.want === "object" ? doc.want : {};
          Object.keys(old).forEach(function (p) {
            var at = +old[p];
            if (drivePath(p) && at > 0 && now - at <= WANT_FOR && at - now <= 300000) want[p] = at;
          });
          ask.forEach(function (p) { want[p] = now; });
          var keep = Object.keys(want).sort(function (a, b) { return want[b] - want[a]; }).slice(0, WANT_MAX), out = {};
          keep.forEach(function (p) { out[p] = want[p]; });
          return sealV2(new TextEncoder().encode(JSON.stringify({ ver: 1, want: out })).buffer).then(function (sealed) {
            // Create only when there is none, else only over the revision read.
            return ST().putObject(WANT_KEY, new Blob([sealed]), rev === null ? null : rev);
          }).then(function () { return keep.length; });
        });
      }).catch(function (e) {
        if (e && e.message === "storage-conflict" && ++tries < 3) return once();
        throw e;
      });
    }
    return once();
  }

  // ---------- Public API ----------
  // ---------- VD-GC · clean-up of unused objects (2026-10-31) ----------
  // Deleted and replaced files leave their encrypted objects in the
  // cloud. Only when the person asks (Settings › Sync), the objects no
  // manifest entry names any more are removed. The rules are the ones
  // orOS Drive keeps (koulaxizis/oros-drive vault/clean.go), each one
  // against a way to lose a file:
  //   · No manifest, a manifest that cannot be opened, or no vault key:
  //     nothing is removed (VD-1; without the key the keyed names
  //     cannot be told apart). An entry without a hash holds it too.
  //   · Always the cloud manifest itself, read fresh (never this
  //     device's cache, which lacks on-demand and failed entries), and
  //     its revision must be the same before and after the read.
  //   · An object is in use under every name an entry can have: the
  //     keyed name and the legacy "objects/<h>", whatever its "v".
  //   · Only names "objects/<64 hex>" are ever removed; the manifest,
  //     key.json and anything else are never touched.
  //   · Only objects the provider stored GC_MIN_AGE_DAYS or more ago
  //     (a device uploads objects before the manifest that names
  //     them); an object without a time is never old.
  //   · Fewer than nine in ten of the named objects listed = something
  //     is off (a partial listing, another key): nothing is removed.
  //   · The manifest revision is checked before every removal; when it
  //     moved, the clean-up stops (run it again for a fresh look).
  //   · Afterwards the manifest is read again. An object it names again
  //     (a device re-uploaded the same content, which on Dropbox keeps
  //     the old time, just before writing its manifest) is put back
  //     from this device's copy; what cannot be put back is reported.
  //     The uploading device also looks again (recheckSent).
  var GC_MIN_AGE_DAYS = 30;
  var GC_MIN_AGE_MS   = GC_MIN_AGE_DAYS * 864e5;
  var GC_OBJECT       = /^objects\/[0-9a-f]{64}$/;

  // The cloud manifest as stored: { rev, files } (files null = none).
  function gcManifest() {
    return ST().getRevision(MANIFEST_KEY).then(function (rev) {
      if (rev === null) return { rev: null, files: null };
      return ST().getObject(MANIFEST_KEY).then(function (buf) {
        if (!buf) throw new Error("clean-moved");
        return openManifest(buf);
      }).then(function (m) {
        return ST().getRevision(MANIFEST_KEY).then(function (again) {
          if (again !== rev) throw new Error("clean-moved");
          return { rev: rev, files: m.files };
        });
      });
    });
  }

  // Object names an entry can be stored under → its hash.
  function gcNames(files, keys) {
    var names = {}, hashes = [], seen = {}, bad = false;
    Object.keys(files || {}).forEach(function (p) {
      var e = files[p];
      if (!e || typeof e.h !== "string" || !e.h) { bad = true; return; }
      if (seen[e.h]) return;
      seen[e.h] = true;
      hashes.push(e.h);
    });
    return Promise.all(hashes.map(function (h) {
      names[(OBJECTS_PREFIX + h).toLowerCase()] = h;
      return keys ? objectKey(h).then(function (k) { names[k] = h; }) : null;
    })).then(function () { return { names: names, hashes: hashes, bad: bad }; });
  }

  function gcScan(now) {
    if (!usable()) return Promise.reject(new Error("not-connected"));
    var cloud, keys, ref;
    return gcManifest().then(function (c) {
      cloud = c;
      return c.files ? loadVaultKeys(false) : null;
    }).then(function (k) {
      keys = k || null;
      return gcNames(cloud.files, keys);
    }).then(function (r) {
      ref = r;
      return ST().listInfo("");
    }).then(function (list) {
      var u = { files: 0, fileBytes: 0, objects: 0, stored: 0, unused: 0, unusedBytes: 0,
                free: 0, freeBytes: 0, missing: 0, otherBytes: 0, hold: "", nextFreeAt: 0 };
      var free = [], have = {};
      Object.keys(cloud.files || {}).forEach(function (p) {
        var e = cloud.files[p];
        u.files++;
        if (e && typeof e.s === "number" && e.s > 0) u.fileBytes += e.s;
      });
      (list || []).forEach(function (o) {
        var key = String(o && o.key || ""), size = +(o && o.size) || 0;
        if (!GC_OBJECT.test(key)) { u.otherBytes += size; return; }
        u.objects++;
        u.stored += size;
        have[key] = true;
        if (Object.prototype.hasOwnProperty.call(ref.names, key)) return;
        u.unused++;
        u.unusedBytes += size;
        var at = +o.modified || 0;
        if (at > 0 && now - at >= GC_MIN_AGE_MS) {
          u.free++;
          u.freeBytes += size;
          free.push({ key: key, size: size });
        } else if (at > 0 && (!u.nextFreeAt || at + GC_MIN_AGE_MS < u.nextFreeAt)) {
          u.nextFreeAt = at + GC_MIN_AGE_MS;         // when the oldest young copy may go
        }
      });
      var found = 0;
      var byHash = {};
      Object.keys(ref.names).forEach(function (n) { if (have[n]) byHash[ref.names[n]] = true; });
      ref.hashes.forEach(function (h) { if (byHash[h]) found++; else u.missing++; });
      if (!cloud.files) u.hold = "no-manifest";
      else if (!keys || ref.bad || found * 10 < ref.hashes.length * 9) u.hold = "mismatch";
      if (u.hold) { u.free = 0; u.freeBytes = 0; free = []; }
      return { u: u, rev: cloud.rev, free: free };
    });
  }

  // What the vault holds; changes nothing.
  // → { files, fileBytes, objects, stored, unused, unusedBytes, free,
  //     freeBytes, missing, otherBytes, hold: "" | "no-manifest" | "mismatch",
  //     nextFreeAt (ms, 0 = none), sentSince, sentMost [{ name, n, bytes }] }
  // VD-SETTLE: also the files this device sent most often (name only,
  // never the folder: the card shows it as plain text).
  function gcUsage() {
    return gcScan(Date.now()).then(function (s) {
      var c = churnTop(3);
      s.u.sentSince = c.since;
      s.u.sentMost = c.top.map(function (e) {
        return { name: e.path.split("/").pop(), n: e.n, bytes: e.bytes };
      });
      return s.u;
    });
  }

  // Put back a removed object the manifest names again, from this
  // device's own copy (hash-checked). Resolves true when it is back.
  function gcHeal(hash, legacy) {
    var lm = getLocalManifest().files;
    var paths = Object.keys(lm).filter(function (p) { return lm[p] && lm[p].h === hash; });
    function next(i) {
      if (i >= paths.length) return Promise.resolve(false);
      return FS().read(paths[i]).then(function (blob) { return blob.arrayBuffer(); }).then(function (buf) {
        return VC().sha256Hex(buf).then(function (h) {
          if (h !== hash) return next(i + 1);
          var put = legacy
            ? VC().encryptBytes(buf).then(function (sealed) {
                return ST().putObject(OBJECTS_PREFIX + hash, new Blob([sealed]));
              })
            : uploadObject(buf, hash);
          return put.then(function () { return true; });
        });
      }, function () { return next(i + 1); });
    }
    return next(0);
  }

  // After removals: read the manifest again; every removed object it
  // names is put back or reported in `lost` (paths).
  function gcAfter(gone, out) {
    if (!Object.keys(gone).length) return Promise.resolve(out);
    function read(tries) {
      return gcManifest().catch(function (e) {
        if (e && e.message === "clean-moved" && tries < 3) return read(tries + 1);
        throw e;
      });
    }
    return read(0).then(function (cloud) {
      if (!cloud.files) return out;
      var hit = {};                                   // hash → { legacy, paths }
      return gcNames(cloud.files, vaultKeys).then(function (ref) {
        Object.keys(gone).forEach(function (n) {
          if (!Object.prototype.hasOwnProperty.call(ref.names, n)) return;
          var h = ref.names[n];
          hit[h] = hit[h] || { legacy: false, keyed: false, paths: [] };
          if (n === (OBJECTS_PREFIX + h).toLowerCase()) hit[h].legacy = true; else hit[h].keyed = true;
        });
        Object.keys(cloud.files).forEach(function (p) {
          var e = cloud.files[p];
          if (e && hit[e.h]) hit[e.h].paths.push(p);
        });
        return Object.keys(hit).reduce(function (chain, h) {
          return chain.then(function () {
            var wants = [];
            if (hit[h].keyed) wants.push(false);
            if (hit[h].legacy) wants.push(true);
            return wants.reduce(function (c2, legacy) {
              return c2.then(function (ok) {
                return gcHeal(h, legacy).catch(function () { return false; })
                  .then(function (one) { return ok && one; });
              });
            }, Promise.resolve(true)).then(function (ok) {
              if (ok) out.healed++;
              else out.lost = out.lost.concat(hit[h].paths);
            });
          });
        }, Promise.resolve());
      });
    }).then(function () { return out; });
  }

  // A step of the clean-up that failed for a passing reason: the
  // cloud asked to slow down (429), had a moment (5xx), or the
  // connection dropped. Both steps retried here (reading the manifest
  // revision, removing one object) are safe to repeat: a removal of
  // what is already gone counts as done.
  var GC_RETRY_MS = [2000, 5000, 15000, 30000, 60000];
  function gcPassing(err) {
    var msg = (err && err.message) || "";
    if (/failed: (429|5\d\d)\b/.test(msg)) return "slow";
    // What fetch rejects with when the request never lands (Chromium,
    // Firefox, Safari), and a dropped mobile connection.
    if (/failed to fetch|networkerror|network error|load failed|network connection was lost/i.test(msg)) return "offline";
    return "";
  }
  function gcRetry(step) {
    function attempt(i) {
      return step().catch(function (err) {
        var why = gcPassing(err);
        if (!why) throw err;
        if (i >= GC_RETRY_MS.length) throw new Error("clean-" + why);
        return new Promise(function (r) { setTimeout(r, GC_RETRY_MS[i]); })
          .then(function () { return attempt(i + 1); });
      });
    }
    return attempt(0);
  }

  // Remove what gcScan finds removable (looks again first).
  // opts.progress(done, total) after every removal (the card counts).
  // → { removed, bytes, stopped (the vault moved: run it again),
  //     healed, lost: [path] }. Rejects "clean-no-manifest",
  //     "clean-mismatch", "clean-moved", "clean-slow" (the cloud kept
  //     asking to slow down), "clean-offline" (the connection kept
  //     dropping) or a storage error. A rejection after removals
  //     carries them as err.cleaned (the same shape), already checked
  //     by gcAfter, so a later run simply goes on from there.
  function gcCleanUp(opts) {
    var progress = opts && typeof opts.progress === "function" ? opts.progress : null;
    return betweenSyncs(function () {
      return gcScan(Date.now()).then(function (s) {
        if (s.u.hold === "no-manifest") throw new Error("clean-no-manifest");
        if (s.u.hold) throw new Error("clean-mismatch");
        var out = { removed: 0, bytes: 0, stopped: false, healed: 0, lost: [] }, gone = {};
        var total = s.free.length;
        var chain = s.free.reduce(function (c, o) {
          return c.then(function () {
            if (out.stopped) return null;
            return gcRetry(function () { return ST().getRevision(MANIFEST_KEY); }).then(function (rev) {
              if (rev !== s.rev) { out.stopped = true; return null; }
              return gcRetry(function () { return ST().deleteObject(o.key); }).then(function () {
                gone[o.key] = true;
                out.removed++;
                out.bytes += o.size;
                if (progress) { try { progress(out.removed, total); } catch (e) {} }
              });
            });
          });
        }, Promise.resolve());
        return chain.then(function () {
          return gcAfter(gone, out);
        }, function (err) {
          return gcAfter(gone, out).catch(function () {}).then(function () {
            if (out.removed) err.cleaned = out;
            throw err;
          });
        });
      });
    });
  }

  // The uploading side of the same race: every object a push uploaded
  // is looked at again by the syncs that follow (SENT_KEY, device-
  // local), until one at least GC_RECHECK_MS after the upload still
  // finds it. One that a clean-up elsewhere removed in the meantime
  // is queued again; the next push finds it missing (objectStored)
  // and uploads it once more.
  var SENT_KEY        = "oros-vault-sent";       // { path: [hash, uploadedAt] }
  var GC_RECHECK_MS   = 10000;
  function noteSent(sent) {
    if (!sent.length) return;
    var m = readJson(SENT_KEY) || {}, now = Date.now();
    sent.forEach(function (ph) { m[ph[0]] = [ph[1], now]; });
    writeJson(SENT_KEY, m);
  }
  function recheckSent() {
    var m = readJson(SENT_KEY);
    if (!m || typeof m !== "object") return Promise.resolve();
    var lm = getLocalManifest().files;
    return Object.keys(m).reduce(function (chain, path) {
      return chain.then(function () {
        var it = m[path], cur = lm[path];
        if (!Array.isArray(it) || !cur || cur.h !== it[0]) { delete m[path]; return null; }
        return loadVaultKeys(false).then(function (k) {
          if (!k) return;                              // looked at again next time
          return objectKey(it[0]).then(function (key) {
            return ST().getRevision(key);
          }).then(function (rev) {
            if (rev === null) { delete m[path]; queueAdd(path); }
            else if (Date.now() - (+it[1] || 0) >= GC_RECHECK_MS) delete m[path];
          });
        }).catch(function () {});
      });
    }, Promise.resolve()).catch(function () {}).then(function () {
      try {
        if (Object.keys(m).length) writeJson(SENT_KEY, m); else localStorage.removeItem(SENT_KEY);
      } catch (e) {}
    });
  }

  odLoad();   // VD-ODB: read the cloud-only list early
  window.orosVault = {
    version: "0.1.0",

    // Disk integration (FILES-V): fs.js calls these for EVERY
    // mutation of the disk, whoever made it —
    //   after a write:           orosVault.fileChanged(path)
    //   after a delete / a move: orosVault.touchTree(path)
    // The module's own writes (applying a remote change) are ignored.
    fileChanged: function (path) {
      if (typeof path !== "string" || !path || ownWrites[path]) return;
      queueAdd(path);
    },
    // VD-DIR: fs.js after mkdir. A folder already listed costs nothing
    // (apps make their folders at every start).
    // mkdir makes the missing parents too: they are listed with it, so
    // deleting the top folder later removes them everywhere.
    dirChanged: function (path) {
      if (typeof path !== "string" || !path || path === ROOT_PATH || ownWrites[path]) return;
      var d = getLocalManifest().dirs, add = [];
      for (var p = path; p.indexOf(ROOT_PATH + "/") === 0; p = p.slice(0, p.lastIndexOf("/"))) {
        if (!dirLive(d[p]) && !ownWrites[p]) add.push(p);
      }
      if (!add.length) return;
      queueTouchMany(add);
      armDebounce();
      tellQueue();
    },
    fileDeleted: function (path) {
      if (ownWrites[path]) return;
      queueAdd(path);             // pushCloud turns "queued + gone" into a deletion
    },
    // FILES-V: "something changed at or under this path" (delete,
    // move, folder operations). Returns a promise of the count queued.
    touchTree: touchTree,
    // FILES-V: for the Files pill.
    status: function () {
      return { usable: usable(), queued: getQueue().length, busy: syncInFlight,
               lastError: lastError, lastOkAt: lastOkAt, lastOkStartAt: lastOkStartAt,
               lastFailed: lastFailed, synced: synced(), heldDeletes: (heldDeletes() || {}).n || 0 };
    },
    // PUSH-SYNCED (Σ2): a pass has ended on this page with (almost) every
    // file applied, so this disk holds what the cloud holds (orOS Gate
    // answers files tools only then, GATE-SYNCED).
    synced: synced,
    syncedFailMax: PUSH_FAIL_MAX,
    // DEL-BRAKE (Σ1): deletions that wait for the person, and the answer.
    heldDeletes: heldDeletes,
    answerDeletes: answerDeletes,
    delMax: DEL_MAX,

    // Manual triggers
    sync: sync,
    pathFresh: pathFresh,
    isQueued: queueHas,
    // F4 SYNC-MARKS: one state per path, read once for a whole list:
    // "up" (waits to go up), "held" (big file, VD-SETTLE), "synced"
    // (as last synced), "" (not in the vault's books). A folder is
    // "up" when anything under it waits.
    marks: function (paths) {
      var lm = getLocalManifest().files, q = getQueueMap(), qk = Object.keys(q), out = {};
      (paths || []).forEach(function (p) {
        if (typeof p !== "string") return;
        if (Object.prototype.hasOwnProperty.call(q, p)) out[p] = heldSince[p] ? "held" : "up";
        else if (lm[p]) out[p] = "synced";
        else out[p] = qk.some(function (k) { return k.indexOf(p + "/") === 0; }) ? "up" : "";
      });
      return out;
    },
    // F4 SYNC-MARKS: what waits to go up → [{ path, at, held }] (held =
    // a big file left until it stops changing, VD-SETTLE).
    pending: function () {
      var m = getQueueMap();
      return Object.keys(m).map(function (p) { return { path: p, at: +m[p] || 0, held: !!heldSince[p] }; });
    },
    queueLength: function () { return getQueue().length; },

    // Status feedback (shell dot / Files toolbar)
    // Returns an unsubscribe function (an app frame that closes must
    // not leave its listener behind in the shell).
    onStatus: function (fn) {
      if (typeof fn !== "function") return function () {};
      listeners.push(fn);
      return function () {
        var i = listeners.indexOf(fn);
        if (i !== -1) listeners.splice(i, 1);
      };
    },

    // Read access for Files UI (manifest meta per path)
    manifestEntry: function (path) {
      return getLocalManifest().files[path] || null;
    },
    localPaths: function () {
      return Object.keys(getLocalManifest().files);
    },

    // VD-OD: orOS Drive folders, on demand.
    driveRoot: DRIVE_ROOT,
    // Files at or under `prefix` that are in the cloud only:
    // [{ path, h, s, m, mime }] (no content on this device yet).
    remoteOnly: function (prefix) {
      var od = odGet(), out = [];
      Object.keys(od).forEach(function (p) {
        if (fetchedLate[p]) return;                  // DRV-OPEN: on the disk now
        if (!prefix || under(p, prefix)) {
          var e = od[p];
          out.push({ path: p, h: e.h, s: e.s, m: e.m, mime: e.mime });
        }
      });
      return out;
    },
    // DRV-FB: resolves once the cloud-only list is read (VD-ODB)
    odReady: function () { return odLoad(); },
    isRemoteOnly: function (path) {
      return !fetchedLate[path] && Object.prototype.hasOwnProperty.call(odGet(), path);
    },
    fetch: fetchOnDemand,
    // GATE-FILES (2026-11-13): a cloud-only file's content, hash-checked
    // (VD-H), in memory only: nothing is written to the disk and the
    // file stays on demand. → Promise<bytes>
    peek: function (path) {
      var entry = fetchedLate[path] ? null : odGet()[path];
      if (!entry) return Promise.reject(new Error("not in the cloud only"));
      return downloadObject(entry);
    },
    // G-S1 (STUDIO-DAW, Chris 2026-12-05): an app opening a file of an
    // orOS Drive folder that is in the cloud only on this device (Gate
    // studio_import, montage_import, photolab_import) reads it as
    // files_read does: hash-checked (VD-H), in memory, and the file
    // stays on demand; one over CLOUD_BLOB_MAX is downloaded to the
    // device first (fetch, as opening it in Files does), so a big
    // project never sits whole in memory twice.
    // → Promise<Blob | null> (null: not a cloud-only file here)
    cloudBlob: function (path) {
      var entry = fetchedLate[path] ? null : odGet()[path];
      if (!entry) return Promise.resolve(null);
      if ((entry.s || 0) <= CLOUD_BLOB_MAX) {
        return downloadObject(entry).then(function (plain) {
          return new Blob([plain], { type: entry.mime || "application/octet-stream" });
        });
      }
      return fetchOnDemand(path).then(function () { return FS().read(path); });
    },
    cloudBlobMax: CLOUD_BLOB_MAX,
    // RT-LOCK2 (Studio ↔ REAPER, Chris's test 2026-12-12): a SMALL file
    // (a lock, at most 64 KB) as the cloud has it right now, read from
    // the cloud's current manifest, not from this device's last pull
    // (a busy device may pull minutes late). Read only: nothing on the
    // disk or in the books changes. → Promise<Blob | null> (null: not in
    // the cloud, too big, or the cloud cannot be read now)
    cloudNow: function (path) {
      if (!usable()) return Promise.resolve(null);
      return Promise.resolve().then(function () { return ST().getObject(MANIFEST_KEY); }).then(function (buf) {
        return buf ? openManifest(buf) : null;
      }).then(function (m) {
        var e = m && m.files ? m.files[path] : null;
        if (!e || !e.h || (e.s || 0) > 65536) return null;
        return downloadObject(e).then(function (plain) { return new Blob([plain], { type: e.mime || "application/octet-stream" }); });
      }).catch(function () { return null; });
    },
    evict: evictOnDemand,
    removeRemote: removeOnDemand,
    offlineFolders: offlineFolders,
    isKeptOffline: keptOffline,
    setKeptOffline: setKeptOffline,
    // DRIVE-ALL: kept on every device (synced)
    offlineAll: allFolders,
    isKeptOfflineAll: function (path) { return allFolders().some(function (f) { return under(path, f); }); },
    setKeptOfflineAll: setKeptOfflineAll,
    _allMerge: allMerge, _allClean: allClean,

    // DQ-1: computers' upload queues; ask for files first.
    driveQueue: driveQueue,
    wantFirst: wantFirst,
    _cleanQueue: cleanQueue,

    // VD-GC: clean-up of unused cloud objects, only when asked.
    usage: gcUsage,
    cleanUp: gcCleanUp,
    cleanMinAgeDays: GC_MIN_AGE_DAYS,
    // VD-SETTLE: how big a file waits, and for how long.
    settleBytes: SETTLE_BYTES,
    settleMs: SETTLE_MS,
    bigGapMs: BIG_GAP_MS,
    bigPushGapMs: BIG_PUSH_GAP_MS,
    settleMaxMs: SETTLE_MAX_MS
  };

  // ---------- Boot ----------
  startAutoEngine();
  allSlice(0);
  console.log("[orOS] vault.js v0.1.0 booted");
})();