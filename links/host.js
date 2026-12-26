// ============================================================
// orOS Connected services — shell side (links/host.js, v1.0.0)
// Runs in the SHELL window (index.html loads links/core.js before it).
// One owner for every account orOS keeps with another platform, so no
// app ever asks for, stores or sends keys on its own:
//   - the synced slice "links" (oros-links-data, see links/core.js):
//     accounts without their keys
//   - IndexedDB "oros-links" (device only, never synced, never
//     exported; in the shell's factory-reset list): a non-extractable
//     AES-GCM key (store "keys") and each account's keys sealed with it
//     (store "creds": id → { iv, data, m })
//   - per account ("Use on all my devices", ks = 1, on by default since
//     KS-ON): the keys also travel
//     in the slice, sealed with the sync passphrase
//     (orosSync.vaultCrypto), only while sync is connected and
//     unlocked; a device without them takes them from there
//   - device-local "oros-links-prefs" { mode: { id: "direct" | "query"
//     | "relay" } }: the way that last worked for each account
// Calls (window.orosLinks.call): only requests links/core.js checkReq
// allows. First straight from the browser (WooCommerce answers other
// sites by default); when the browser can't reach it (no CORS, a
// firewall), through the orOS relay's "ext" operation (relay/ext.js),
// which checks the same list and keeps nothing.
// AIQ-1: platforms marked pc (the Anthropic Admin key) go only through
// the launcher on the PC (/__oros/links-pc), never the relay ("pc"
// elsewhere); noSync keys never travel with key sync.
// Errors are codes ("offline", "auth", "notfound", "keys", "relay",
// "network", "denied", "server", "bad", "unknown", "big", "rskey"), never text from
// the other side. "unknown" = a write that must not run twice (an
// invoicing provider's SendInvoices) may or may not have arrived: it is
// never retried another way; the app looks it up before trying again.
// "big" = a body too large for the relay (a long contracts list) that the
// shop did not take straight from the browser. "rskey" = a Revenue
// Splitter contracts call (links/core.js RS_ROUTE) and no contracts key
// on this device.
// Platforms with fixed hosts (timologisi.online, MailerLite, Mailchimp,
// Brevo) take a key instead of a site; the relay gets the same env or
// key, never a host. Mailchimp doesn't answer browsers: always relay.
// Shopify (Storefront API) answers browsers and the relay doesn't know
// it: never relay. Enable Banking (Budget BK-2): the keys are an
// application id and its private key; every call carries only a JWT
// signed here with a non-extractable copy of that key.
// ============================================================
(function (root) {
  "use strict";
  var L = root.OrosLinksCore;
  if (!L) return;                                 // stale bundle without core.js

  var KEY = "oros-links-data";
  var PREFS_KEY = "oros-links-prefs";
  var DB_NAME = "oros-links";
  var DEFAULT_RELAY = "https://oros-mail-relay.koulaxizis.workers.dev";   // = mail.js
  var TIMEOUT = 30000;
  var TIMEOUT_BY = { tol: 75000 };                // SendInvoices waits for AADE and the PDF
  function timeoutOf(p) { return TIMEOUT_BY[p] || TIMEOUT; }
  var listeners = [];

  // ---------- Slice ----------
  function read() {
    try { return L.merge(JSON.parse(localStorage.getItem(KEY) || "null"), null); }
    catch (e) { return L.merge(null, null); }
  }
  function write(d) {
    try { localStorage.setItem(KEY, JSON.stringify(L.merge(d, null))); return true; }
    catch (e) { return false; }                   // R30: the caller says so
  }
  function changed() {
    listeners.slice().forEach(function (fn) { try { fn(); } catch (e) {} });
  }
  function S() { return root.orosSync || null; }
  function dirty() { var s = S(); if (s && typeof s.markDirty === "function") s.markDirty(); }
  function sliceGet() { return read(); }
  function sliceSet(d) {                          // R6: a pull never marks dirty
    if (!d || typeof d !== "object") return;
    var before = JSON.stringify(read()), next = L.merge(d, null);
    if (JSON.stringify(next) === before) return;
    write(next);
    changed();
    setTimeout(ksDefault, 0);                     // a real change: not inside the pull (R6)
    setTimeout(keySync, 0);
  }
  function registerSlice() {
    var s = S();
    if (!s || typeof s.registerSlice !== "function") { setTimeout(registerSlice, 100); return; }
    s.registerSlice("links", sliceGet, sliceSet, null, L.merge);
  }
  // One account row changed: stamp at the mutation site (R27).
  function putAcct(row) {
    var d = read(), list = d.accts.filter(function (a) { return a.id !== row.id; });
    var prev = L.find(d, row.id);
    row.m = Math.max(Date.now(), prev ? prev.m + 1 : 0);
    list.push(row);
    var next = L.merge({ accts: list }, null);
    if (!write(next)) return false;
    dirty();
    changed();
    return true;
  }

  // ---------- Device prefs ----------
  function prefs() {
    try {
      var p = JSON.parse(localStorage.getItem(PREFS_KEY) || "null");
      return p && typeof p === "object" && p.mode && typeof p.mode === "object" ? p : { mode: {} };
    } catch (e) { return { mode: {} }; }
  }
  function setMode(id, mode) {
    var p = prefs();
    if (p.mode[id] === mode) return;
    if (mode) p.mode[id] = mode; else delete p.mode[id];
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch (e) {}
  }

  // ---------- Sealed keys (IndexedDB) ----------
  var dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        var d = req.result;
        ["keys", "creds"].forEach(function (n) { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n); });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { dbp = null; reject(req.error); };
    });
    return dbp;
  }
  function tx(store, mode, fn) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var t = d.transaction(store, mode), st = t.objectStore(store), out;
        var r = fn(st);
        if (r) r.onsuccess = function () { out = r.result; };
        t.oncomplete = function () { resolve(out); };
        t.onerror = t.onabort = function () { reject(t.error); };
      });
    });
  }
  function devKey() {
    return tx("keys", "readonly", function (st) { return st.get("device"); }).then(function (k) {
      if (k) return k;
      return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])
        .then(function (nk) { return tx("keys", "readwrite", function (st) { return st.put(nk, "device"); }).then(function () { return nk; }); });
    });
  }
  function sealLocal(id, keys, m) {
    var iv = crypto.getRandomValues(new Uint8Array(12));
    return devKey().then(function (k) {
      return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, k, new TextEncoder().encode(JSON.stringify(keys)));
    }).then(function (sealed) {
      return tx("creds", "readwrite", function (st) { return st.put({ iv: iv.buffer, data: sealed, m: m }, id); });
    });
  }
  // → { keys, m } or null
  function openLocal(id) {
    return tx("creds", "readonly", function (st) { return st.get(id); }).then(function (rec) {
      if (!rec) return null;
      return devKey().then(function (k) {
        return crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(rec.iv) }, k, rec.data);
      }).then(function (buf) {
        return { keys: JSON.parse(new TextDecoder().decode(buf)), m: rec.m || 0 };
      });
    }).catch(function () { return null; });
  }
  function dropLocal(id) {
    return tx("creds", "readwrite", function (st) { return st.delete(id); }).catch(function () {});
  }

  // ---------- Key sync (per account) ----------
  // KS-ON (Chris 2026-11-09, "connections must sync between devices"):
  // key sync is on by default. Every account last changed before this
  // moment is switched on once (the switch stamps m = now, so it never
  // runs again for that row, and a later "off" stays off). Bank keys
  // too (Chris 2026-11-09 on the card: «Ναι, και οι τράπεζες»).
  var KS_ON_BEFORE = Date.UTC(2026, 10, 9, 21, 0, 0);
  function ksDefault() {
    if (Date.now() <= KS_ON_BEFORE) return;      // a clock behind: the stamp would not stop it
    L.live(read()).forEach(function (a) {
      var pl = L.PLATFORMS[a.p];
      if (a.ks !== 1 && a.m < KS_ON_BEFORE && pl) setKeySync(a.id, true);
    });
  }
  function sealer() {
    var s = S();
    if (!s || !s.vaultCrypto || typeof s.hasPassphrase !== "function") return null;
    try {
      if (!s.hasPassphrase() || (typeof s.isConnected === "function" && !s.isConnected())) return null;
    } catch (e) { return null; }
    return s.vaultCrypto;
  }
  var ksBusy = null;
  // For each account with ks on: a device that lacks the keys opens
  // the sealed copy; a device whose keys are newer than the sealed copy
  // (or that sees none) seals them. Sealing only when something is new
  // keeps the slice stable (R26: a fresh IV every time would ping-pong).
  function keySync() {
    if (ksBusy) return ksBusy;
    var vc = sealer();
    if (!vc) return Promise.resolve(false);
    var todo = L.live(read()).filter(function (a) { return a.ks === 1; });
    ksBusy = todo.reduce(function (p, a) {
      return p.then(function () {
        return openLocal(a.id).then(function (local) {
          if (a.s && (!local || local.m < a.sm)) {
            return Promise.resolve(vc.decryptJson(a.s)).then(function (o) {
              var chk = o && L.checkKeys(a.p, o.k);
              if (chk && chk.ok) return sealLocal(a.id, chk.keys, a.sm).then(changed);
            }, function () {
              // sealed with another passphrase: a device with keys re-seals
              if (local) return reseal(a, local);
            });
          }
          if (local && (!a.s || local.m > a.sm)) return reseal(a, local);
        });
      }).catch(function () {});
    }, Promise.resolve()).then(function () { ksBusy = null; return true; }, function () { ksBusy = null; return false; });
    return ksBusy;
    function reseal(a, local) {
      return Promise.resolve(vc.encryptJson({ k: local.keys })).then(function (s) {
        var cur = L.find(read(), a.id);
        if (!cur || cur.d === 1 || cur.ks !== 1) return;
        var row = JSON.parse(JSON.stringify(cur));
        row.s = s;
        row.sm = local.m;
        putAcct(row);
      });
    }
  }

  // ---------- Accounts ----------
  function newId() {
    var r = new Uint32Array(2);
    crypto.getRandomValues(r);
    return (r[0].toString(36) + r[1].toString(36) + "00000000").slice(0, 14);
  }
  function pub(a) {
    var o = { id: a.id, p: a.p, name: a.name, site: a.site, ks: a.ks, synced: !!a.s, platform: L.PLATFORMS[a.p].name };
    if (a.env) o.env = a.env;
    if (a.vat) o.vat = a.vat;
    if (a.db) o.db = a.db;
    return o;
  }
  function list(p) {
    return L.live(read()).filter(function (a) { return !p || a.p === p; }).map(pub);
  }
  function get(id) {
    var a = L.find(read(), id);
    return a && a.d !== 1 ? pub(a) : null;
  }
  // add({ p, name, site?, env?, vat?, db?, keys }) → Promise<id>; rejects
  // with a code: "p" | "site" | "env" | "vat" | "db" | "keys" | "full" | "save"
  function add(o) {
    o = o || {};
    var pl = L.PLATFORMS[o.p];
    if (!pl) return Promise.reject(err("p"));
    var site = pl.site ? L.normSite(o.site, o.p) : "";
    if (site === null) return Promise.reject(err("site"));
    var db = pl.db && typeof o.db === "string" ? o.db.trim() : "";
    if (db && !(pl.dbRe || L.DB_RE).test(db)) return Promise.reject(err("db"));
    if (pl.dbRe && !db) return Promise.reject(err("db"));   // AIQ-1: Cloudflare needs its account id
    if (pl.env && !(typeof o.env === "string" && Object.prototype.hasOwnProperty.call(pl.env, o.env))) return Promise.reject(err("env"));
    var vat = pl.vat ? String(o.vat == null ? "" : o.vat).replace(/\s+/g, "").replace(/^EL/i, "") : "";
    if (pl.vat && !L.VAT_RE.test(vat)) return Promise.reject(err("vat"));
    var chk = L.checkKeys(o.p, o.keys);
    if (!chk.ok) return Promise.reject(err("keys", chk.bad));
    if (L.live(read()).length >= L.MAX_ACCTS) return Promise.reject(err("full"));
    var id = newId(), now = Date.now();
    return sealLocal(id, chk.keys, now).then(function () {
      var row = { id: id, m: now, p: o.p, name: L.cleanText(o.name, L.NAME_LEN) || pl.name, site: site };
      if (pl.env) row.env = o.env;
      if (pl.vat) row.vat = vat;
      if (pl.db) row.db = db;
      row.ks = pl.noSync ? 0 : 1; row.s = ""; row.sm = 0; row.d = 0;   // KS-ON (AIQ-1: an Admin key never travels)
      if (!putAcct(row)) { dropLocal(id); throw err("save"); }
      if (row.ks) keySync();
      return id;
    });
  }
  function edit(id, fields) {
    var a = L.find(read(), id);
    if (!a || a.d === 1) return false;
    var row = JSON.parse(JSON.stringify(a));
    if (fields && typeof fields.name === "string") row.name = L.cleanText(fields.name, L.NAME_LEN) || row.name;
    if (fields && typeof fields.site === "string") {
      var s = L.normSite(fields.site, a.p);
      if (!s) return false;
      if (s !== row.site) setMode(id, "");
      row.site = s;
    }
    if (JSON.stringify(row) === JSON.stringify(a)) return true;
    return putAcct(row);
  }
  // New keys on this device (they become the newest copy everywhere
  // when key sync is on).
  // A WooCommerce shop's contracts key (RS-CTR) stays when only the
  // WooCommerce key is replaced.
  function setKeys(id, keys) {
    var a = L.find(read(), id);
    if (!a || a.d === 1) return Promise.reject(err("gone"));
    var chk = L.checkKeys(a.p, keys);
    if (!chk.ok) return Promise.reject(err("keys", chk.bad));
    setMode(id, "");
    setMode(id + ":rs", "");
    return openLocal(id).then(function (local) {
      var next = chk.keys;
      if (a.p === "woo" && !next.rsk && local && local.keys && local.keys.rsk) {
        next = { ck: next.ck, cs: next.cs, rsk: local.keys.rsk };
      }
      return sealLocal(id, next, Date.now());
    }).then(function () { changed(); keySync(); return true; });
  }
  // RS-CTR: a WooCommerce shop's contracts key for Revenue Splitter
  // 1.14.2+ (rsc_…, made in WP admin › Noxpress › RS Συμφωνητικά), or
  // null (removed). Rejects "gone" | "keys" (no WooCommerce key here, or
  // a key of another shape: extra = ["rsk"]).
  function setRsKey(id, key) {
    var a = L.find(read(), id);
    if (!a || a.d === 1 || a.p !== "woo") return Promise.reject(err("gone"));
    return openLocal(id).then(function (local) {
      if (!local || !local.keys) throw err("keys");
      var next = { ck: local.keys.ck, cs: local.keys.cs };
      if (key) next.rsk = key;
      var chk = L.checkKeys("woo", next);
      if (!chk.ok) throw err("keys", chk.bad.filter(function (k) { return k === "rsk"; }));
      setMode(id + ":rs", "");
      return sealLocal(id, chk.keys, Date.now());
    }).then(function () { changed(); keySync(); return true; });
  }
  function hasRsKey(id) { return openLocal(id).then(function (l) { return !!(l && l.keys && l.keys.rsk); }); }
  function hasKeys(id) { return openLocal(id).then(function (l) { return !!l; }); }
  function setKeySync(id, on) {
    var a = L.find(read(), id);
    if (!a || a.d === 1) return false;
    if (on && L.PLATFORMS[a.p] && L.PLATFORMS[a.p].noSync) return false;   // AIQ-1: an Admin key stays here
    var row = JSON.parse(JSON.stringify(a));
    row.ks = on ? 1 : 0;
    if (!on) { row.s = ""; row.sm = 0; }
    if (JSON.stringify(row) === JSON.stringify(a)) return true;
    var ok = putAcct(row);
    if (ok && on) keySync();
    return ok;
  }
  function canKeySync(id) {
    var a = id ? L.find(read(), id) : null;
    if (a && L.PLATFORMS[a.p] && L.PLATFORMS[a.p].noSync) return false;   // AIQ-1
    return !!sealer();
  }
  function remove(id) {
    var a = L.find(read(), id);
    if (!a || a.d === 1) return Promise.resolve(true);
    setMode(id, "");
    return dropLocal(id).then(function () { return putAcct({ id: id, m: a.m, p: a.p, d: 1 }); });
  }

  // ---------- Enable Banking: a JWT signed on this device ----------
  // The application's private key (PEM, PKCS#8 or PKCS#1) is imported
  // once per page as a NON-extractable WebCrypto key; a call carries
  // only a JWT (RS256, 1 hour) signed with it, never the key itself.
  function b64urlBytes(u8) {
    var s = "";
    for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function b64urlText(t) { return b64urlBytes(new TextEncoder().encode(t)); }
  function derLen(n) {
    if (n < 0x80) return [n];
    var out = [];
    while (n > 0) { out.unshift(n & 0xff); n = n >> 8; }
    return [0x80 | out.length].concat(out);
  }
  // PKCS#1 RSAPrivateKey → PKCS#8 PrivateKeyInfo (what WebCrypto imports)
  function pkcs1to8(der) {
    var algo = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
    var oct = [0x04].concat(derLen(der.length));
    var body = [0x02, 0x01, 0x00].concat(algo, oct);
    var total = body.length + der.length;
    var head = [0x30].concat(derLen(total), body);
    var out = new Uint8Array(head.length + der.length);
    out.set(head, 0);
    out.set(der, head.length);
    return out;
  }
  function pemDer(pem) {
    var b = atob(String(pem).replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, ""));
    var u = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return /BEGIN RSA PRIVATE KEY/.test(pem) ? pkcs1to8(u) : u;
  }
  var ebKeys = {}, ebTokens = {};
  function ebJwt(id, keys) {
    var now = Math.floor(Date.now() / 1000), c = ebTokens[id];
    if (c && c.app === keys.app && c.exp - 120 > now) return Promise.resolve(c.jwt);
    var kp = ebKeys[id] && ebKeys[id].app === keys.app ? ebKeys[id].key : null;
    var getKey = kp ? Promise.resolve(kp) : crypto.subtle.importKey("pkcs8", pemDer(keys.pem),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]).then(function (k) {
        ebKeys[id] = { app: keys.app, key: k };
        return k;
      });
    return getKey.then(function (k) {
      var exp = now + 3600;
      var head = b64urlText(JSON.stringify({ typ: "JWT", alg: "RS256", kid: keys.app }));
      var body = b64urlText(JSON.stringify({ iss: "enablebanking.com", aud: "api.enablebanking.com", iat: now, exp: exp }));
      return crypto.subtle.sign("RSASSA-PKCS1-v1_5", k, new TextEncoder().encode(head + "." + body)).then(function (sig) {
        var jwt = head + "." + body + "." + b64urlBytes(new Uint8Array(sig));
        ebTokens[id] = { app: keys.app, jwt: jwt, exp: exp };
        return jwt;
      });
    }, function () { throw err("keys"); });
  }
  // The keys a call uses: for Enable Banking the signed JWT only.
  function callKeys(a, keys) {
    if (a.p !== "ebank") return Promise.resolve(keys);
    return ebJwt(a.id, keys).then(function (jwt) { return { jwt: jwt }; });
  }

  // ---------- Calls ----------
  function err(code, extra) { var e = new Error(code); e.code = code; if (extra) e.extra = extra; return e; }
  function relayUrl() {
    var u = "";
    try {
      var m = JSON.parse(localStorage.getItem("oros-mail-data") || "null");
      u = m && m.relay && typeof m.relay.url === "string" ? m.relay.url.trim().replace(/\/+$/, "") : "";
    } catch (e) {}
    return /^https:\/\/[a-z0-9.-]+(:\d+)?(\/[\w.~-]*)*$/i.test(u) ? u : DEFAULT_RELAY;
  }
  function withTimeout(ms, run) {
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, ms);
    return run(ctl.signal).then(function (v) { clearTimeout(timer); return v; },
                                function (e) { clearTimeout(timer); throw e; });
  }
  function parse(status, text) {
    var data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    return { status: status, data: data };
  }
  // straight from the browser; how = "direct" (Authorization header) or
  // "query" (keys in the address: for servers that drop the header)
  function direct(a, keys, r, how) {
    var url = L.apiUrl(a.p, a, r.path, keys);
    var headers = { Accept: "application/json" };
    if (a.p === "woo" && how === "query" && !keys.rsk) url += (r.path.indexOf("?") < 0 ? "?" : "&") + "consumer_key=" + keys.ck + "&consumer_secret=" + keys.cs;
    else { var h = L.authHeader(a.p, keys); headers[h[0]] = h[1]; }
    var ex = L.extraHeaders(a.p, a, keys);
    Object.keys(ex).forEach(function (k) { headers[k] = ex[k]; });
    var init = { method: r.m, headers: headers, mode: "cors", credentials: "omit", cache: "no-store",
                 redirect: "error", referrerPolicy: "no-referrer" };
    if (r.body) { headers["Content-Type"] = "application/json"; init.body = JSON.stringify(r.body); }
    var photo = L.rsPhoto && L.rsPhoto(a.p, r.path);
    if (photo) headers.Accept = "image/webp,image/png,image/jpeg";
    return withTimeout(timeoutOf(a.p), function (signal) {
      init.signal = signal;
      return fetch(url, init).then(function (res) {
        if (photo) return photoOf(res);
        return res.text().then(function (t) { return parse(res.status, t); });
      });
    });
  }
  // RS-PF W2: a creator's photo → { status, type, blob } | { status, err }.
  // Read up to RS_PHOTO_MAX, its type only from its first bytes (JPEG,
  // PNG, WebP); a non-2xx answer is only its status.
  function photoOf(res) {
    function drop() { try { if (res.body) res.body.cancel(); } catch (e) {} }
    if (res.status < 200 || res.status > 299) { drop(); return { status: res.status }; }
    var reader = res.body && res.body.getReader ? res.body.getReader() : null;
    if (!reader) return { status: res.status, err: "photo-type" };
    var chunks = [], size = 0;
    function step() {
      return reader.read().then(function (x) {
        if (x.done) return null;
        size += x.value.length;
        if (size > L.RS_PHOTO_MAX) { try { reader.cancel(); } catch (e) {} return "big"; }
        chunks.push(x.value);
        return step();
      });
    }
    return step().then(function (big) {
      if (big) return { status: res.status, err: "photo-big" };
      var all = new Uint8Array(size), o = 0;
      chunks.forEach(function (c) { all.set(c, o); o += c.length; });
      return photoBlob(res.status, all);
    });
  }
  function photoBlob(status, bytes) {
    var type = L.photoType(bytes);
    if (!type) return { status: status, err: "photo-type" };
    return { status: status, type: type, blob: new Blob([bytes], { type: type }) };
  }
  function viaRelay(a, keys, reqs) {
    var body = { op: "ext", p: a.p };
    if (a.p === "ebank") body.key = keys.jwt;            // never the private key
    else if (a.p === "tol") { body.env = a.env; body.key = keys.key; }
    else if (a.p !== "woo" && !L.PLATFORMS[a.p].site) {                       // fixed hosts: the relay knows them
      L.PLATFORMS[a.p].keys.forEach(function (f) { body[f.k] = keys[f.k]; });
    }
    else if (a.p !== "woo") {                          // the person's own site, one key
      var sp = L.siteParts(a.site);
      body.host = sp.host; body.base = sp.base; body.key = keys.key;
      if (a.db && !L.PLATFORMS[a.p].dbLocal) body.db = a.db;   // AIQ-1: Cloudflare's account id rides in the query, not as a database
    } else {
      var parts = L.siteParts(a.site);
      body.host = parts.host; body.base = parts.base;
      if (keys.rsk) body.rsk = keys.rsk;                 // the contracts routes: only the contracts key
      else { body.ck = keys.ck; body.cs = keys.cs; }
    }
    body.reqs = reqs.map(function (r) { var o = { m: r.m, path: r.path }; if (r.body) o.body = JSON.stringify(r.body); if (r.img === 1) o.img = 1; return o; });
    return withTimeout(timeoutOf(a.p) + 30000, function (signal) {
      return fetch(relayUrl() + "/v1", {
        method: "POST", mode: "cors", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: signal
      }).then(function (res) { return res.json(); });
    }).then(function (j) {
      // the relay's own reason (origin, rate, bad-request…) helps tell a setup fault apart
      if (!j || !j.ok || !j.data || !Array.isArray(j.data.res)) throw err("relay", j && j.error && typeof j.error.code === "string" ? j.error.code.slice(0, 40) : "");
      return j.data.res.map(function (x, i) {
        if (x && x.err) return { status: x.status || 0, err: x.err };
        if (reqs[i] && L.rsPhoto && L.rsPhoto(a.p, reqs[i].path)) {
          // checked again here: the bytes decide the type, never the relay's word
          if (!x || typeof x.b64 !== "string") return { status: (x && x.status) || 0 };
          var bin;
          try { bin = atob(x.b64); } catch (e) { return { status: x.status, err: "photo-type" }; }
          var u8 = new Uint8Array(bin.length);
          for (var k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
          return photoBlob(x.status, u8);
        }
        if (x && typeof x.b64 === "string") return { status: x.status, type: String(x.type || ""), b64: x.b64 };   // a product picture
        return parse(x.status, x.body);
      });
    }, function (e) { if (e && e.code) throw e; throw err("relay"); });
  }
  // call(id, reqs) → Promise<[{ status, data } | { status, err }]>, in
  // order. Rejects with a code when nothing could be asked at all.
  function call(id, reqs) {
    var a = L.find(read(), id);
    if (!a || a.d === 1) return Promise.reject(err("gone"));
    reqs = Array.isArray(reqs) ? reqs : [reqs];
    if (!reqs.length || reqs.length > 10) return Promise.reject(err("bad"));
    for (var i = 0; i < reqs.length; i++) if (L.checkReq(a.p, reqs[i])) return Promise.reject(err("denied"));
    if (typeof navigator !== "undefined" && navigator.onLine === false) return Promise.reject(err("offline"));
    if (L.rsCall(a.p, reqs) === "mixed") return Promise.reject(err("bad"));   // RS-CTR: other keys, other routes
    // RS-PF W2: a creator's photo travels alone in its call
    if (reqs.length > 1 && L.rsPhoto && reqs.some(function (r) { return L.rsPhoto(a.p, r.path); })) return Promise.reject(err("bad"));
    var pl = L.PLATFORMS[a.p];
    // Product pictures (WooCommerce, Newsletter wave E4) only come this
    // way when the app could not read them itself: straight to the relay.
    var imgs = reqs.filter(function (r) { return r.img === 1; }).length;
    if (imgs && (imgs !== reqs.length || imgs > 1)) return Promise.reject(err("bad"));   // one picture per call (relay CPU)
    if (imgs) return openLocal(id).then(function (local) { if (!local) throw err("keys"); return viaRelay(a, local.keys, reqs); });
    if (a.p === "ebank") {
      // Enable Banking: the keys become a JWT here, before either way.
      // Its writes (a consent request, a session from the bank's code)
      // travel alone and are never sent a second way after a failure.
      var ebW = reqs.some(function (r) { return r.m !== "GET"; });
      if (ebW && reqs.length > 1) return Promise.reject(err("bad"));
      if (ebW && !prefs().mode[id]) {
        return call(id, [L.probeReq(a.p)]).then(function () {
          if (!prefs().mode[id]) throw err("network");
          return call(id, reqs);
        });
      }
      return openLocal(id).then(function (local) {
        if (!local) throw err("keys");
        return callKeys(a, local.keys);
      }).then(function (k) { return callWith(a, id, pl, reqs, k, ebW); });
    }
    var writes = reqs.some(function (r) { return r.m !== "GET"; });
    // a write that must happen once travels alone (the relay refuses more)
    if (pl.once && writes && reqs.length > 1) return Promise.reject(err("bad"));
    // a new WooCommerce product (Publishing P2) is not idempotent either:
    // never sent a second way after a failure (it may have arrived)
    var once = !!(pl.once && writes) || (a.p === "woo" && reqs.some(function (r) { return r.m === "POST" && r.path === "/products"; })) ||
      (a.p === "mlite" && reqs.some(function (r) { return r.m === "POST" && r.path === "/campaigns"; })) ||   // AS-ML: a draft is made once
      (a.p === "buffer" && reqs.some(function (r) { return r.body && typeof r.body.query === "string" && r.body.query.indexOf("mutation") === 0; }));   // AS-BF: so is a Buffer draft
    if (once && reqs.length > 1) return Promise.reject(err("bad"));
    // A write that must not happen twice (an invoicing provider issues a
    // tax document) is never retried another way after it was tried:
    // when the way is not known yet, a read finds it first.
    if (once && !prefs().mode[id]) {
      return call(id, [L.probeReq(a.p)]).then(function () {
        if (!prefs().mode[id]) throw err("network");
        return call(id, reqs);
      });
    }
    return openLocal(id).then(function (local) {
      if (!local) throw err("keys");
      // RS-CTR: the contracts routes go only with the contracts key
      var rs = L.rsCall(a.p, reqs) === "all";
      if (rs && !local.keys.rsk) throw err("rskey");
      return callWith(a, rs ? id + ":rs" : id, pl, reqs, L.keysFor(a.p, local.keys, reqs), once);
    });
  }
  // AIQ-1 (D7): a platform marked pc is asked only from the PC, through
  // the launcher that serves installed orOS and orOS Portable
  // (POST /__oros/links-pc, same origin; the launcher knows the same
  // allowlist and keeps nothing). Elsewhere: "pc".
  function onPc() {
    var Lc = root.location;
    return !!Lc && (Lc.hostname === "127.0.0.1" || Lc.hostname === "localhost") && Lc.port === "47800";
  }
  function viaPc(a, keys, reqs) {
    if (!onPc()) return Promise.reject(err("pc"));
    var body = { p: a.p, key: keys.key, reqs: reqs.map(function (r) { return { m: r.m, path: r.path }; }) };
    return withTimeout(timeoutOf(a.p) + 5000, function (signal) {
      return fetch("/__oros/links-pc", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Oros-Links": "1" }, body: JSON.stringify(body), signal: signal
      });
    }).then(function (res) {
      if (res.status === 404) throw err("pc");          // an older launcher
      return res.json();
    }).then(function (j) {
      if (!j || !j.ok || !Array.isArray(j.res)) throw err("pc");
      return j.res.map(function (x) { return x && x.err ? { status: x.status || 0, err: x.err } : parse(x.status, x.body); });
    }, function (e) { if (e && e.code) throw e; throw err("network"); });
  }
  function callWith(a, id, pl, reqs, keys, once) {
    if (pl.pc) return viaPc(a, keys, reqs);
    var mode = pl.relayOnly ? "relay" : pl.direct ? "direct" : (prefs().mode[id] || "direct");
    // RS-CTR: a list too large for the relay only goes straight to the shop
    var big = !!(L.relayTooBig && L.relayTooBig(a.p, reqs));
    if (big && mode === "relay") mode = "direct";
    function all(how) {
      return reqs.reduce(function (p, r) {
        return p.then(function (out) { return direct(a, keys, r, how).then(function (x) { out.push(x); return out; }); });
      }, Promise.resolve([]));
    }
    function relay() {
      return viaRelay(a, keys, reqs).then(function (res) { setMode(id, "relay"); return res; });
    }
    if (mode === "relay") {
      if (once) return viaRelay(a, keys, reqs).catch(function (e) { throw err(e && e.code === "relay" ? "unknown" : (e && e.code) || "unknown"); });
      return relay();
    }
    return all(mode).then(function (res) {
      // 401 with the header: some servers drop it; try the address
      if (a.p === "woo" && !keys.rsk && mode === "direct" && res[0] && res[0].status === 401) {
        return all("query").then(function (r2) {
          if (r2[0] && r2[0].status !== 401) { setMode(id, "query"); return r2; }
          return res;
        }, function () { return res; });
      }
      setMode(id, mode);
      return res;
    }, function (e) {
      if (once) throw err("unknown");            // it may have arrived: the app checks before trying again
      if (big) throw err("big");                 // the relay would refuse it (size, CPU)
      if (e && e.name === "AbortError") throw err("network");
      if (pl.direct) throw err("network");       // a platform the relay doesn't know (Shopify)
      return relay();                            // the browser could not reach it: CORS or firewall
    });
  }
  // A status as one of the codes above ("" = fine).
  function statusCode(x) {
    if (!x) return "network";
    if (x.err) return x.err === "timeout" ? "network" : (x.err === "auth" ? "auth" : "network");
    if (x.status >= 200 && x.status < 300) return "";
    if (x.status === 401 || x.status === 403) return "auth";
    if (x.status === 404) return "notfound";
    if (x.status === 429) return "busy";
    return "server";
  }
  // Is the account reachable with its keys? → Promise<"" | code>
  function test(id) {
    var a = L.find(read(), id);
    if (!a || a.d === 1) return Promise.resolve("gone");
    return call(id, [L.probeReq(a.p)]).then(function (res) {
      return statusCode(res[0]);
    }, function (e) { return (e && e.code) || "network"; });
  }
  function onChange(fn) {
    listeners.push(fn);
    return function () { listeners = listeners.filter(function (f) { return f !== fn; }); };
  }
  function mode(id) { return prefs().mode[id] || ""; }

  // ---------- Own keys (OWNKEY-1, links/core.js okMerge) ----------
  // window.orosOwnKeys: the person's own API keys that apps keep on the
  // device travel, sealed with the sync passphrase, in the slice
  // "ownkeys" (oros-ownkeys-data). The shell keeps no copy of its own:
  // each app keeps its key sealed with its device key as before and asks
  // here what to do with it (sync(name, local)). Values are only handed
  // to the caller, never logged, never in an error.
  var OK_KEY = "oros-ownkeys-data";
  var okListeners = [];
  function okRead() {
    try { return L.okMerge(JSON.parse(localStorage.getItem(OK_KEY) || "null"), null); }
    catch (e) { return L.okMerge(null, null); }
  }
  function okWrite(d) {
    try { localStorage.setItem(OK_KEY, JSON.stringify(L.okMerge(d, null))); return true; }
    catch (e) { return false; }
  }
  function okChanged() {
    okListeners = okListeners.filter(function (fn) {
      try { fn(); return true; } catch (e) { return false; }   // a closed app's window
    });
  }
  function okSliceSet(d) {                        // R6: a pull never marks dirty
    if (!d || typeof d !== "object") return;
    var before = JSON.stringify(okRead()), next = L.okMerge(d, null);
    if (JSON.stringify(next) === before) return;
    okWrite(next);
    setTimeout(okChanged, 0);
  }
  function okRegister() {
    var s = S();
    if (!s || typeof s.registerSlice !== "function") { setTimeout(okRegister, 100); return; }
    s.registerSlice("ownkeys", okRead, okSliceSet, null, L.okMerge);
  }
  function okSet(name, entry) {
    var d = okRead();
    d.keys[name] = entry;
    if (!okWrite(d)) return false;
    dirty();
    return true;
  }
  function okStamp(name, m) {
    var cur = okRead().keys[name];
    return Math.max(m > 0 ? m : Date.now(), cur ? cur.m + 1 : 0);
  }
  // Seal v under name. → the m it was stored with, or 0 (sync is not
  // connected or unlocked here: the app's own copy stays and goes up
  // with the next sync(name, local) once it is).
  function okPut(name, v, m) {
    if (!L.OK_NAME_RE.test(name) || !L.okKeyOk(v)) return Promise.resolve(0);
    var vc = sealer();
    if (!vc) return Promise.resolve(0);
    return Promise.resolve(vc.encryptJson({ n: name, k: v })).then(function (sealed) {
      var at = okStamp(name, m);
      return okSet(name, { m: at, d: 0, s: sealed }) ? at : 0;
    }).catch(function () { return 0; });
  }
  // The key was removed here: it goes on every device (no sealer needed).
  function okDrop(name) {
    if (!L.OK_NAME_RE.test(name)) return Promise.resolve(0);
    var cur = okRead().keys[name];
    if (!cur && !sealer()) return Promise.resolve(0);   // never synced: nothing to say
    var at = okStamp(name, 0);
    return Promise.resolve(okSet(name, { m: at, d: 1, s: "" }) ? at : 0);
  }
  // local = the app's copy { v, m } or null. →
  //   { act: "keep" }            leave the app's copy as it is
  //   { act: "take", v, m }      replace it with v, stamped m
  //   { act: "drop" }            delete it (removed on another device)
  //   { act: "stamp", m }        it went up: store m with it
  function okSync(name, local) {
    if (!L.OK_NAME_RE.test(name)) return Promise.resolve({ act: "keep" });
    if (local && !(local && L.okKeyOk(local.v))) local = null;
    var e = okRead().keys[name], vc = sealer();
    var what = L.okDecide(local, e, !!vc);
    if (what === "drop") return Promise.resolve({ act: "drop" });
    if (what === "put") {
      return okPut(name, local.v, local.m > 0 ? local.m : 0).then(function (m) { return m ? { act: "stamp", m: m } : { act: "keep" }; });
    }
    if (what === "open") {
      return Promise.resolve(vc.decryptJson(e.s)).then(function (o) {
        if (o && o.n === name && L.okKeyOk(o.k)) return { act: "take", v: o.k, m: e.m };
        return { act: "keep" };
      }, function () { return { act: "keep" }; });   // another passphrase: keep what is here
    }
    return Promise.resolve({ act: "keep" });
  }
  // fn() runs when a pull brought a changed slice; → unsubscribe
  function okOnChange(fn) {
    if (typeof fn !== "function") return function () {};
    okListeners.push(fn);
    return function () { okListeners = okListeners.filter(function (f) { return f !== fn; }); };
  }
  root.orosOwnKeys = {
    put: okPut, drop: okDrop, sync: okSync, onChange: okOnChange,
    canSync: function () { return !!sealer(); }
  };
  okRegister();
  (function okHook() {
    var s = S();
    if (!s || typeof s.onAutoSync !== "function") { setTimeout(okHook, 1000); return; }
    // sync may connect or unlock only later: apps ask again then
    s.onAutoSync(function (kind) { if (kind === "done") okChanged(); });
  })();

  root.orosLinks = {
    list: list, get: get, add: add, edit: edit, setKeys: setKeys, hasKeys: hasKeys,
    setRsKey: setRsKey, hasRsKey: hasRsKey,
    setKeySync: setKeySync, canKeySync: canKeySync, remove: remove,
    call: call, test: test, statusCode: statusCode, mode: mode, onChange: onChange,
    platforms: function () { return L.PLATFORM_IDS.map(function (p) { return { id: p, name: L.PLATFORMS[p].name, apps: L.PLATFORMS[p].apps.slice(), site: !!L.PLATFORMS[p].site, db: !!L.PLATFORMS[p].db, ownUi: L.PLATFORMS[p].ownUi || "",
                                                                         pc: !!L.PLATFORMS[p].pc, noSync: !!L.PLATFORMS[p].noSync }; }); }
  };

  registerSlice();
  // keys sealed elsewhere arrive with a pull; also try after boot and
  // after every sync round (sync may connect or unlock only later)
  setTimeout(function () { ksDefault(); keySync(); }, 5000);
  (function hook() {
    var s = S();
    if (!s || typeof s.onAutoSync !== "function") { setTimeout(hook, 1000); return; }
    s.onAutoSync(function (kind) { if (kind === "done") keySync(); });
  })();
})(typeof window !== "undefined" ? window : this);
