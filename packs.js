// ============================================================
// orOS — packs.js: everything for use without internet (PACKS-1, ΑΥΤ-2)
// ------------------------------------------------------------
// Chris 2026-12-21: one click keeps the voices, dictation, translation,
// text recognition and the picture, sound and search AI on this device,
// so orOS works with no internet from the first day (Settings › System
// › Tools › Without internet). ../packs.json says what each pack holds:
// models by id in our mirrors (their index.json gives every file's size
// and SHA-256, and the parts of a file over 95 MB), translation pairs,
// and orOS's own vendor/ files.
//
// Every file goes into one Cache Storage cache, "oros-packs", under the
// exact address an app asks for (no ?query). sw.js answers those
// addresses from it first, so every app, worker and library that
// fetches a model (fetch, transformers.js, onnxruntime, tesseract)
// finds it offline without knowing about packs; the cache outlives
// releases. A file is kept only when its size and SHA-256 match the
// mirror's index (translation files: their size; the engine checks
// the unpacked SHA-256 itself). Nothing here runs or parses a file.
//
//   plan(pack, idx, siteRoot) → [{ url, size, sha }]  (pure)
//   all(list) → the packs' files with each address once      (pure)
//   key(url) → the address without ?query and #hash        (pure)
// Browser only (window.OrosPacks):
//   load() → packs.json; indexes() → { vision, large, translate }
//   held(files?) → Set of addresses kept (with the right content); status(files, set) → { n, have, bytes, haveBytes }
//   get(files, { onBytes, cancelled }) → Promise (files not kept yet)
//   drop(files, keepFiles) → removes the files no other kept pack needs
//   kept() / setKept(ids) → the packs chosen on this device
//   refresh() → fetches again what the mirrors changed in the kept packs
//   persist() → navigator.storage.persist(); estimate() → { usage, quota }
//   stick() → true in orOS Portable / installers / USB (files on the stick)
//   syncStick() → this profile's marks follow what the stick holds
// UMD: window.OrosPacks or module.exports (tests/packs.test.js).
// ============================================================
(function (root) {
  "use strict";

  var CACHE = "oros-packs";
  var ID_RE = /^[a-z0-9][a-z0-9._-]{0,60}$/;
  var PATH_RE = /^[A-Za-z0-9._\/-]{1,200}$/;
  var SHA_RE = /^[0-9a-f]{64}$/;
  var DIR_RE = /^[A-Za-z0-9._-]{1,80}$/;

  function key(url) { return String(url).split("#")[0].split("?")[0]; }
  function partUrl(url, i) { return url + ".part" + (i < 10 ? "0" : "") + i; }
  function okPath(p) { return PATH_RE.test(p) && p.split("/").indexOf("..") === -1 && p[0] !== "/"; }
  function num(n) { return typeof n === "number" && n > 0 && n < 4e9 ? n : 0; }

  // The files of one pack, from the mirrors' indexes.
  function plan(pack, idx, siteRoot, mirrors) {
    var out = [];
    idx = idx || {}; mirrors = mirrors || {};
    function add(url, size, sha) { if (size) out.push({ url: url, size: size, sha: SHA_RE.test(sha || "") ? sha : null }); }
    ["vision", "large"].forEach(function (m) {
      var base = mirrors[m], models = idx[m] && idx[m].models;
      if (!base || !models || !Array.isArray(pack[m])) return;
      pack[m].forEach(function (id) {
        var mod = ID_RE.test(id) && Object.prototype.hasOwnProperty.call(models, id) ? models[id] : null;
        if (!mod || !mod.files) return;
        Object.keys(mod.files).forEach(function (p) {
          if (!okPath(p)) return;
          var f = mod.files[p], url = base + id + "/" + p;
          if (Array.isArray(f.parts) && f.parts.length) f.parts.forEach(function (q, i) { add(partUrl(url, i), num(q && q.size), q && q.sha); });
          else add(url, num(f.size), f.sha);
        });
      });
    });
    // Files named in packs.json itself (oros-tools: Pandoc, …).
    if (Array.isArray(pack.hosted)) pack.hosted.forEach(function (h) {
      var base = h && mirrors[h.m];
      if (base && okPath(h.p || "")) add(base + h.p, num(h.size), h.sha);
    });
    var tr = idx.translate && idx.translate.pairs;
    if (mirrors.translate && tr && Array.isArray(pack.translate)) {
      pack.translate.forEach(function (pair) {
        var P = /^[a-z]{2,3}-[a-z]{2,3}$/.test(pair) && Object.prototype.hasOwnProperty.call(tr, pair) ? tr[pair] : null;
        if (!P || !DIR_RE.test(P.folder || "") || P.folder.indexOf("..") !== -1 || !P.files) return;
        Object.keys(P.files).forEach(function (k) {
          var f = P.files[k];
          if (f && DIR_RE.test(f.n || "") && f.n.indexOf("..") === -1) add(mirrors.translate + pair + "/" + P.folder + "/" + f.n + ".gz", num(f.gz), null);
        });
      });
    }
    if (siteRoot && Array.isArray(pack.local)) {
      pack.local.forEach(function (l) { if (l && okPath(l.p || "") && /^vendor\//.test(l.p)) add(siteRoot + l.p, num(l.size), l.sha); });
    }
    return out;
  }

  function all(lists) {
    var seen = {}, out = [];
    (lists || []).forEach(function (l) { (l || []).forEach(function (f) { if (!seen[f.url]) { seen[f.url] = 1; out.push(f); } }); });
    return out;
  }

  function status(files, set) {
    var s = { n: 0, have: 0, bytes: 0, haveBytes: 0 };
    (files || []).forEach(function (f) {
      s.n++; s.bytes += f.size;
      if (set && set.has(f.url)) { s.have++; s.haveBytes += f.size; }
    });
    return s;
  }

  var api = { CACHE: CACHE, key: key, plan: plan, all: all, status: status, partUrl: partUrl };

  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }

  // ---- Browser ----
  var here = (function () {
    try { var s = root.document && root.document.currentScript; if (s && s.src) return new URL("./", s.src).href; } catch (e) {}
    return new URL("../", root.location.href).href;
  })();
  var defs = null, idxP = null;

  function json(url) {
    return root.fetch(url, { cache: "no-cache", credentials: "omit" }).then(function (r) {
      if (!r.ok) throw new Error("download");
      return r.json();
    });
  }
  api.root = here;

  // orOS Portable, the installers and orOS USB (the launcher at
  // localhost:47800, oros-portable launcher/packs.go): the packs live once
  // on the stick for every profile and user. Here the cache holds only a
  // small mark per file ("X-Oros-Where: stick") and sw.js reads the file
  // from the launcher.
  var stickP = null;
  api.stick = function () {
    if (stickP) return stickP;
    var h = root.location.hostname;
    stickP = h !== "localhost" && h !== "127.0.0.1" ? Promise.resolve(false) :
      root.fetch(here + "__oros-portable", { cache: "no-store" }).then(function (r) {
        return r.ok ? r.text() : "";
      }).then(function (t) { return t === "oros-portable"; }, function () { return false; });
    return stickP;
  };
  function stickCall(what, body) {
    return root.fetch(here + "__oros/packs/" + what, body ? {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    } : { credentials: "same-origin", cache: "no-store" }).then(function (r) {
      if (!r.ok) throw err(r.status === 409 ? "busy" : "download");
      return r.json();
    });
  }
  function mine(f) { return f.url.indexOf(root.location.origin + "/") === 0; }
  // The marks follow what the stick holds (another profile may have
  // downloaded or removed a pack).
  function syncMarks(have) {
    return root.caches.open(CACHE).then(function (c) {
      return c.keys().then(function (ks) {
        var set = new Set(have), jobs = [];
        ks.forEach(function (q) {
          var u = key(q.url);
          jobs.push(c.match(q).then(function (r) {
            if (r && r.headers.get("X-Oros-Where") === "stick") {
              if (!set.has(u)) return c.delete(q);
              set.delete(u);
            }
          }));
        });
        return Promise.all(jobs).then(function () {
          return Promise.all(Array.from(set).map(function (u) {
            return c.put(u, new Response("", { headers: { "X-Oros-Sha": "stick", "X-Oros-Where": "stick" } }));
          }));
        });
      });
    }).then(tellSW);
  }
  api.syncStick = function () {
    return api.stick().then(function (on) {
      return on ? stickCall("state").then(function (s) { return syncMarks(s.have || []); }) : null;
    });
  };
  api.load = function () {
    if (defs) return Promise.resolve(defs);
    var v = root.orosI18n && root.orosI18n.ver;
    return json(here + "packs.json" + (v ? "?v=" + encodeURIComponent(v) : "")).then(function (j) {
      defs = j && Array.isArray(j.packs) ? j : { packs: [], mirrors: {} };
      return defs;
    });
  };
  // The mirrors' indexes: online they are read fresh; offline the copy
  // kept with the packs answers (sw.js serves it from the cache too).
  api.indexes = function () {
    if (idxP) return idxP;
    idxP = api.load().then(function (d) {
      var m = d.mirrors || {}, names = ["vision", "large", "translate"];
      return Promise.all(names.map(function (n) {
        if (!/^https:\/\//.test(m[n] || "")) return null;
        // The copy is kept under a key no app asks for, so sw.js never
        // answers the mirror's own index.json from it.
        var u = m[n] + "index.json", copy = here + "packs-index/" + n + ".json";
        return json(u).then(function (j) {
          return root.caches.open(CACHE).then(function (c) {
            return c.put(copy, new Response(JSON.stringify(j), { headers: { "Content-Type": "application/json" } }));
          }).then(function () { return j; }, function () { return j; });
        }, function () {
          return root.caches.open(CACHE).then(function (c) { return c.match(copy); }).then(function (r) { return r ? r.json() : null; });
        });
      })).then(function (r) { var o = {}; names.forEach(function (n, i) { o[n] = r[i]; }); return o; });
    });
    idxP.catch(function () { idxP = null; });
    return idxP;
  };
  api.files = function (pack) {
    return Promise.all([api.load(), api.indexes()]).then(function (r) { return plan(pack, r[1], here, r[0].mirrors); });
  };
  // The addresses kept with the content they should have: a file whose
  // stored X-Oros-Sha is not the one the index (or packs.json) gives now
  // counts as missing, and get() replaces it.
  api.held = function (files) {
    if (!root.caches) return Promise.resolve(new Set());
    return api.stick().then(function (on) {
      if (!on) return heldHere(files);
      return stickCall("state").then(function (st) {
        var set = new Set(st.have || []);
        (files || []).forEach(function (f) { if (mine(f)) set.add(f.url); }); // orOS's own files are on the stick already
        return set;
      });
    });
  };
  function heldHere(files) {
    return root.caches.open(CACHE).then(function (c) {
      return c.keys().then(function (ks) {
        var want = {};
        (files || []).forEach(function (f) { want[f.url] = mark(f); });
        return Promise.all(ks.map(function (q) {
          var u = key(q.url);
          if (!files || !want[u]) return files ? null : u;
          return c.match(q).then(function (r) { return r && r.headers.get("X-Oros-Sha") === want[u] ? u : null; });
        }));
      }).then(function (us) { return new Set(us.filter(Boolean)); });
    });
  }
  function mark(f) { return f.sha || "size:" + f.size; }
  function tellSW() {
    try {
      var c = root.navigator.serviceWorker && root.navigator.serviceWorker.controller;
      if (c) c.postMessage({ t: "oros-packs-changed" });
    } catch (e) {}
  }
  function hex(buf) {
    var b = new Uint8Array(buf), s = "";
    for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16);
    return s;
  }
  function err(code) { var e = new Error(code); e.code = code; return e; }

  // Sequential, so the progress is honest and a phone's memory holds
  // one file (at most 95 MB) at a time.
  api.get = function (files, opts) {
    return api.stick().then(function (on) { return on ? getStick(files, opts || {}) : getHere(files, opts); });
  };
  function getStick(files, opts) {
    var onBytes = opts.onBytes || function () {}, cancelled = opts.cancelled || function () { return false; };
    var list = files.filter(function (f) { return !mine(f); }).map(function (f) { return { url: f.url, size: f.size, sha: f.sha || "" }; });
    if (!list.length) return Promise.resolve(null);
    return stickCall("get", { files: list }).then(function () {
      var seen = 0, asked = false;
      return new Promise(function (ok, no) {
        (function poll() {
          if (cancelled() && !asked) { asked = true; stickCall("stop", {}).then(null, function () {}); }
          stickCall("state").then(function (st) {
            if (st.done > seen) { onBytes(st.done - seen); seen = st.done; }
            if (st.busy) { setTimeout(poll, 700); return; }
            syncMarks(st.have || []).then(function () {
              if (st.error) no(err(st.error)); else ok(null);
            }, no);
          }, no);
        })();
      });
    });
  }
  function getHere(files, opts) {
    opts = opts || {};
    var onBytes = opts.onBytes || function () {}, cancelled = opts.cancelled || function () { return false; };
    return Promise.all([api.held(files), root.caches.open(CACHE)]).then(function (r) {
      var have = r[0], cache = r[1], todo = files.filter(function (f) { return !have.has(f.url); });
      var i = 0;
      function next() {
        if (i >= todo.length) { tellSW(); return null; }
        if (cancelled()) { tellSW(); throw err("cancelled"); }
        var f = todo[i++];
        return root.fetch(f.url, { cache: "no-cache", credentials: "omit" }).then(function (res) {
          if (!res || !res.ok) throw err("download");
          return res.arrayBuffer().then(function (buf) {
            if (buf.byteLength !== f.size) throw err("hash");
            return (f.sha ? root.crypto.subtle.digest("SHA-256", buf).then(hex) : Promise.resolve(null)).then(function (h) {
              if (f.sha && h !== f.sha) throw err("hash");
              var type = res.headers.get("Content-Type") || "application/octet-stream";
              return cache.put(f.url, new Response(buf, { headers: { "Content-Type": type, "Content-Length": String(buf.byteLength), "X-Oros-Sha": mark(f) } }));
            });
          });
        }, function () { throw err("download"); }).then(function () {
          onBytes(f.size);
          return next();
        }, function (e) {
          tellSW();
          if (e && e.name === "QuotaExceededError") throw err("quota");
          throw e && e.code ? e : err("download");
        });
      }
      return next();
    });
  }
  api.drop = function (files, keep) {
    var stay = new Set((keep || []).map(function (f) { return f.url; }));
    return api.stick().then(function (on) {
      if (!on) return dropHere(files, stay);
      var urls = files.filter(function (f) { return !mine(f) && !stay.has(f.url); }).map(function (f) { return f.url; });
      return stickCall("drop", { urls: urls }).then(function (st) { return syncMarks(st.have || []); });
    });
  };
  function dropHere(files, stay) {
    return root.caches.open(CACHE).then(function (c) {
      return Promise.all(files.filter(function (f) { return !stay.has(f.url); }).map(function (f) { return c.delete(f.url); }));
    }).then(tellSW);
  }
  // Online, once a day (shell.js, only once a pack was downloaded): a
  // file the mirrors changed since it was kept is fetched again, so an
  // app never gets an old model from the cache.
  api.refresh = function () {
    return api.load().then(function (d) {
      return Promise.all(d.packs.map(api.files)).then(function (lists) {
        var ids = api.kept(), kept = lists.filter(function (l, i) { return ids.indexOf(d.packs[i].id) !== -1; });
        return kept.length ? api.get(all(kept)) : null;
      });
    });
  };
  // Which packs the person chose to keep (this device only).
  var KEPT = "oros-packs-kept";
  api.kept = function () {
    try { var v = JSON.parse(root.localStorage.getItem(KEPT) || "[]"); return Array.isArray(v) ? v.filter(function (x) { return ID_RE.test(x); }) : []; } catch (e) { return []; }
  };
  api.setKept = function (ids) {
    try {
      if (ids.length) root.localStorage.setItem(KEPT, JSON.stringify(ids));
      else root.localStorage.removeItem(KEPT);
    } catch (e) {}
  };
  api.persist = function () {
    var s = root.navigator.storage;
    if (!s || !s.persist) return Promise.resolve(false);
    return s.persisted().then(function (p) { return p || s.persist(); }).then(function (p) { return !!p; }, function () { return false; });
  };
  api.persisted = function () {
    var s = root.navigator.storage;
    return s && s.persisted ? s.persisted().then(function (p) { return !!p; }, function () { return false; }) : Promise.resolve(false);
  };
  api.estimate = function () {
    var s = root.navigator.storage;
    if (stickP) return stickP.then(function (on) { return on ? null : est(); });
    return est();
  };
  function est() {
    var s = root.navigator.storage;
    return s && s.estimate ? s.estimate().then(function (e) { return { usage: e.usage || 0, quota: e.quota || 0 }; }, function () { return null; }) : Promise.resolve(null);
  }
  root.OrosPacks = api;
})(typeof self !== "undefined" ? self : this);
