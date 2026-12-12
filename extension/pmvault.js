/* orOS add-on, Passwords (PW-AF1): the add-on's own copy of the
   vault and its own unlock. Loaded by popup.html and background.js
   after pm/pmcrypto.js, pm/pmcore.js and pm/pmkinds.js, which are
   byte-for-byte copies of orOS's passwords/ files (the tests check it).
   - The copy: the "oros-passwords-vault" sync slice, read from an
     orOS tab you have open (scripting, host permission for the orOS
     address only). It is ciphertext plus a public header, the same
     thing orOS syncs; it lives in storage.local and is merged, never
     replaced, so an older tab cannot drop newer blobs.
   - The key: the master password opens the vault key (Argon2id or
     PBKDF2, exactly as in orOS); only that 32-byte key is kept, in
     storage.session (memory only, gone when the browser closes, not
     readable by pages or content scripts), with a lock time that every
     use moves forward. The master password is never stored.
   - "Remember on this device" (opt-in, off by default): the vault key
     is also kept in storage.local, encrypted (AES-256-GCM, the kid as
     associated data) with a device key that WebCrypto made
     non-extractable and that lives in the add-on's own IndexedDB, so
     the popup opens without asking. Lock forgets both. This guards
     against a copy of the add-on's settings or a sync of them, not
     against someone who uses this computer's browser profile.
   - Entries are decrypted only for one popup or one fill, in memory. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory;
  else root.OrosVault = factory(root);
})(typeof self !== "undefined" ? self : this, function (root) {
  "use strict";

  var api = typeof browser !== "undefined" ? browser : chrome;
  var PV = root.PmVault, PC = root.PmCore;
  var COPY = "pmCopy", KEY = "pmKey", REMEMBER = "pmRemember";
  var SLICE_KEY = "oros-passwords-vault";
  var ERASED_KEY = "oros-erased";
  var LOCK_CHOICES = [1, 5, 15, 30, 60];

  function lockMinutes() {
    return api.storage.sync.get({ pmLockMin: 15 }).then(function (g) {
      return LOCK_CHOICES.indexOf(g.pmLockMin) >= 0 ? g.pmLockMin : 15;
    }, function () { return 15; });
  }

  /* ---------- the copy ---------- */
  function getCopy() {
    return api.storage.local.get(COPY).then(function (g) {
      var c = g && g[COPY];
      if (!c || typeof c !== "object" || typeof c.slice !== "string") return null;
      var s;
      try { s = PV.normSlice(JSON.parse(c.slice)); } catch (e) { return null; }
      return { slice: s, at: c.at || 0, future: PV.isFuture(JSON.parse(c.slice)) };
    });
  }
  /* raw: the slice text from the orOS tab (or null). Merged into the
     copy; returns true when a vault is there. */
  function absorbText(raw) {
    if (typeof raw !== "string" || !raw || raw.length > 32 * 1024 * 1024) return getCopy().then(function (c) { return !!(c && PV.primaryKid(c.slice)); });
    var incoming;
    try { incoming = JSON.parse(raw); } catch (e) { return Promise.resolve(false); }
    if (PV.isFuture(incoming)) {
      return api.storage.local.set({ pmCopy: { slice: raw, at: Date.now() } }).then(function () { return false; });
    }
    return getCopy().then(function (c) {
      var next = c && !c.future ? PV.mergeSlice(c.slice, PV.normSlice(incoming)) : PV.normSlice(incoming);
      return api.storage.local.set({ pmCopy: { slice: JSON.stringify(next), at: Date.now() } }).then(function () {
        return !!PV.primaryKid(next);
      });
    });
  }
  /* SOS-1 S2: an orOS that was erased by SOS (or by a device obeying
     one) keeps "oros-erased" {at, kind} (shell.js ERASED_KEY). A copy
     taken before that moment is forgotten, with the key, before the
     tab's slice (if any) is read, so nothing of the old vault comes
     back through a merge. erasedText: the marker's text or null. */
  function obeyErased(erasedText) {
    var at = 0;
    try {
      var e = JSON.parse(erasedText || "null");
      at = e && typeof e.at === "number" && isFinite(e.at) ? e.at : 0;
    } catch (x) { at = 0; }
    if (!at) return Promise.resolve(false);
    return api.storage.local.get(COPY).then(function (g) {
      var c = g && g[COPY];
      if (!c || !(c.at < at)) return false;
      return forget().then(function () { return true; });
    });
  }
  function absorbTab(raw, erasedText) {
    return obeyErased(erasedText).then(function () { return absorbText(raw); });
  }
  /* What an orOS tab hands over: the slice and the erase marker. Runs
     in the page (scripting.executeScript).
     SY-IDB W6 (orOS 10.14): orOS keeps the vault in IndexedDB
     "oros-appstore" (store "kv", { id, t }) once localStorage mark
     "oros-appstore" { id, keys } lists it. The page's localStorage
     answers for it only in the page's own world, so an empty answer
     here reads the record (same id only) and never creates the
     database. */
  function readTab(k, e) {
    function get(n) { try { return localStorage.getItem(n); } catch (x) { return null; } }
    var out = { raw: get(k), erased: get(e) }, mark = null;
    if (out.raw !== null) return out;
    try { mark = JSON.parse(get("oros-appstore") || "null"); } catch (x) { mark = null; }
    if (!mark || typeof mark.id !== "string" || !Array.isArray(mark.keys) || mark.keys.indexOf(k) < 0 || typeof indexedDB === "undefined") return out;
    return new Promise(function (ok) {
      var r;
      try { r = indexedDB.open("oros-appstore"); } catch (x) { ok(out); return; }
      r.onupgradeneeded = function () { try { r.transaction.abort(); } catch (x) {} };
      r.onerror = r.onblocked = function () { ok(out); };
      r.onsuccess = function () {
        var db = r.result;
        try {
          var g = db.transaction("kv", "readonly").objectStore("kv").get(k);
          g.onsuccess = function () { var v = g.result; if (v && v.id === mark.id && typeof v.t === "string") out.raw = v.t; db.close(); ok(out); };
          g.onerror = function () { db.close(); ok(out); };
        } catch (x) { try { db.close(); } catch (y) {} ok(out); }
      };
    });
  }
  /* Read the slice from one orOS tab. Needs the host permission for
     that tab's origin; refused → false. */
  function refreshFromTab(tabId) {
    return api.scripting.executeScript({
      target: { tabId: tabId },
      func: readTab,
      args: [SLICE_KEY, ERASED_KEY]
    }).then(function (res) {
      var r = res && res[0] && res[0].result && typeof res[0].result === "object" ? res[0].result : {};
      return absorbTab(typeof r.raw === "string" ? r.raw : null, typeof r.erased === "string" ? r.erased : null);
    }, function () { return false; });
  }
  function isOrosTab(tab, base) {
    if (!tab || !tab.url || !base) return false;
    try { return new URL(tab.url).origin === new URL(base).origin; } catch (e) { return false; }
  }
  /* Every open orOS tab of this browser (the copy is merged). */
  function refreshAll(base) {
    var pattern;
    try { pattern = new URL(base).origin + "/*"; } catch (e) { return Promise.resolve(false); }
    return api.tabs.query({ url: pattern }).then(function (tabs) {
      var p = Promise.resolve(false);
      (tabs || []).forEach(function (t) { p = p.then(function (ok) { return refreshFromTab(t.id).then(function (x) { return ok || x; }); }); });
      return p;
    }, function () { return false; });
  }
  function forget() { return api.storage.local.remove(COPY).then(lockAll); }

  /* ---------- the key ---------- */
  function lock() { return api.storage.session.remove(KEY).then(function () {}, function () {}); }
  function keyState() {
    return api.storage.session.get(KEY).then(function (g) {
      var k = g && g[KEY];
      if (!k || typeof k.vk !== "string" || typeof k.kid !== "string") return null;
      if (!(k.until > Date.now())) return lock().then(function () { return null; });
      return k;
    }, function () { return null; });
  }
  function touch(k) {
    return lockMinutes().then(function (m) {
      var until = Date.now() + m * 60000;
      var next = { kid: k.kid, vk: k.vk, until: until };
      if (api.alarms) api.alarms.create("pm-lock", { when: until + 500 });
      return api.storage.session.set({ pmKey: next }).then(function () { return next; });
    });
  }
  /* ---------- remember on this device (opt-in) ---------- */
  /* The device key: a non-extractable AES-GCM key in the add-on's
     IndexedDB (tests hand in root.OrosKeyStore instead). */
  var DB = "oros-addon", STORE = "keys", WRAP = "pm-wrap";
  function idbStore() {
    function req(mode, fn) {
      return new Promise(function (resolve, reject) {
        if (typeof indexedDB === "undefined") { reject(new Error("no-idb")); return; }
        var o = indexedDB.open(DB, 1);
        o.onupgradeneeded = function () { o.result.createObjectStore(STORE); };
        o.onerror = function () { reject(o.error); };
        o.onsuccess = function () {
          var db = o.result, tx = db.transaction(STORE, mode), r = fn(tx.objectStore(STORE));
          tx.oncomplete = function () { db.close(); resolve(r && "result" in r ? r.result : undefined); };
          tx.onerror = tx.onabort = function () { db.close(); reject(tx.error); };
        };
      });
    }
    return {
      get: function (id) { return req("readonly", function (st) { return st.get(id); }); },
      put: function (id, v) { return req("readwrite", function (st) { st.put(v, id); }); },
      del: function (id) { return req("readwrite", function (st) { st.delete(id); }); }
    };
  }
  var keyStore = root.OrosKeyStore || idbStore();
  var subtle = (typeof crypto !== "undefined" && crypto.subtle) || null;
  function deviceKey(create) {
    return keyStore.get(WRAP).then(function (k) {
      if (k || !create) return k || null;
      return subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]).then(function (nk) {
        return keyStore.put(WRAP, nk).then(function () { return nk; });
      });
    });
  }
  function remember(k) {
    var iv = crypto.getRandomValues(new Uint8Array(12));
    return deviceKey(true).then(function (dk) {
      var vk = new Uint8Array(PV.unb64(k.vk));
      return subtle.encrypt({ name: "AES-GCM", iv: iv, additionalData: new TextEncoder().encode(k.kid) }, dk, vk).then(function (ct) {
        PV.wipe(vk);
        var rec = {}; rec[REMEMBER] = { v: 1, kid: k.kid, iv: PV.b64(iv), ct: PV.b64(new Uint8Array(ct)) };
        return api.storage.local.set(rec);
      });
    });
  }
  function forgetRemembered() {
    return api.storage.local.remove(REMEMBER).then(function () { return keyStore.del(WRAP); }).then(function () {}, function () {});
  }
  function isRemembered() {
    return api.storage.local.get(REMEMBER).then(function (g) { return !!(g && g[REMEMBER]); }, function () { return false; });
  }
  /* The remembered key back into session memory (with the lock time
     as usual), or null. A record that no longer opens is forgotten. */
  function fromRemembered() {
    return api.storage.local.get(REMEMBER).then(function (g) {
      var r = g && g[REMEMBER];
      if (!r || r.v !== 1 || typeof r.kid !== "string" || typeof r.iv !== "string" || typeof r.ct !== "string") return null;
      return deviceKey(false).then(function (dk) {
        if (!dk) return forgetRemembered().then(function () { return null; });
        return subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(PV.unb64(r.iv)), additionalData: new TextEncoder().encode(r.kid) },
          dk, new Uint8Array(PV.unb64(r.ct))).then(function (vk) {
          var u = new Uint8Array(vk), k = { kid: r.kid, vk: PV.b64(u) };
          PV.wipe(u);
          return touch(k);
        });
      }).catch(function () { return forgetRemembered().then(function () { return null; }); });
    }, function () { return null; });
  }
  function lockAll() { return lock().then(forgetRemembered); }

  /* opts.remember: keep the key on this device too (else any
     remembered key is forgotten).
     → resolves on success; rejects "no-copy", "future", "no-vault",
     "wrong-password", "no-argon2", "no-wasm". */
  function unlock(password, argonSrc, opts) {
    return getCopy().then(function (c) {
      if (!c) throw new Error("no-copy");
      if (c.future) throw new Error("future");
      var kid = PV.primaryKid(c.slice);
      if (!kid) throw new Error("no-vault");
      var vault = c.slice.vaults[kid];
      var pre = vault.kdf && vault.kdf.alg === "argon2id" ? PV.loadArgon2(argonSrc) : Promise.resolve();
      return pre.then(function () { return PV.openVK(vault, kid, { password: password }); }).then(function (vk) {
        var k = { kid: kid, vk: PV.b64(vk) };
        PV.wipe(vk);
        return touch(k).then(function (t) {
          return (opts && opts.remember ? remember(k) : forgetRemembered()).then(function () { return t; });
        });
      });
    });
  }

  /* ---------- entries ---------- */
  /* → { entries, at } of the unlocked vault, or null when locked. */
  function open() {
    return keyState().then(function (k) { return k || fromRemembered(); }).then(function (k) {
      if (!k) return null;
      return Promise.all([getCopy(), touch(k)]).then(function (x) {
        var c = x[0];
        if (!c || c.future || !c.slice.vaults[k.kid]) return lockAll().then(function () { return null; });
        var vk = PV.unb64(k.vk);
        return PV.sessionFromVK(new Uint8Array(vk), k.kid).then(function (s) {
          var V = c.slice.vaults[k.kid], snap = PC.emptySnap();
          var p = Promise.resolve();
          Object.keys(V.blobs).forEach(function (id) {
            p = p.then(function () {
              return PV.openBlob(s, id, V.blobs[id]).then(function (o) { snap = PC.mergeSnap(snap, PC.normSnap(o)); }, function () {});
            });
          });
          return p.then(function () { return { entries: PC.live(PC.normSnap(snap).e), at: c.at }; });
        });
      });
    });
  }

  return {
    SLICE_KEY: SLICE_KEY, LOCK_CHOICES: LOCK_CHOICES,
    getCopy: getCopy, absorbText: absorbText, absorbTab: absorbTab, ERASED_KEY: ERASED_KEY, refreshFromTab: refreshFromTab, refreshAll: refreshAll, isOrosTab: isOrosTab,
    forget: forget, lock: lock, lockAll: lockAll, isRemembered: isRemembered, keyState: keyState, unlock: unlock, open: open, lockMinutes: lockMinutes
  };
});
