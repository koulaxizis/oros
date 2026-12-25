// ============================================================
// orOS Pad — the file system Git works on (GIT-1, ΑΥΤ-6 wave 3).
// isomorphic-git (MIT, vendor/isomorphic-git) asks for a Node-like fs.
// This one has two parts:
//   - the working folder: a folder of the orOS disk ("/internal/…"),
//     through the shell's orosFS, so the files are ordinary orOS files
//     (Files, Pad, sync see them as always);
//   - the repository itself (what would be ".git"): "/gitdb/<id>/…",
//     kept on THIS device only, in IndexedDB "oros-pad-git". It never
//     goes into the orOS disk, so sync never carries thousands of small
//     object files or makes conflict copies inside a repository (which
//     would break it). Another device gets the history by clone/pull.
// Pure enough to be tested in Node with a fake disk and a memory store.
// ============================================================
(function (root) {
  "use strict";

  var DB_ROOT = "/gitdb";

  function err(code, path) {
    var e = new Error(code + ": " + path);
    e.code = code;
    return e;
  }
  // An absolute path with no ".", "..", doubled or trailing "/".
  function norm(p) {
    var outp = [];
    String(p || "/").split("/").forEach(function (seg) {
      if (!seg || seg === ".") return;
      if (seg === "..") outp.pop(); else outp.push(seg);
    });
    return "/" + outp.join("/");
  }
  function parent(p) { var i = p.lastIndexOf("/"); return i <= 0 ? "/" : p.slice(0, i); }
  function inDb(p) { return p === DB_ROOT || p.indexOf(DB_ROOT + "/") === 0; }
  function inDisk(p) { return p === "/internal" || p.indexOf("/internal/") === 0; }
  function toBytes(data, enc) {
    if (typeof data === "string") return new TextEncoder().encode(data);
    if (data instanceof Uint8Array) return data;
    if (data && data.buffer instanceof ArrayBuffer) return new Uint8Array(data.buffer, data.byteOffset || 0, data.byteLength);
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    return new TextEncoder().encode(String(data));
  }
  function out(bytes, opts) {
    var enc = typeof opts === "string" ? opts : opts && opts.encoding;
    return enc === "utf8" || enc === "utf-8" ? new TextDecoder().decode(bytes) : bytes;
  }
  function statOf(isDir, size, mtime) {
    var ms = Number(mtime) || 0;
    return {
      type: isDir ? "dir" : "file", mode: isDir ? 16384 : 33188, size: size || 0,
      ino: 0, mtimeMs: ms, ctimeMs: ms, uid: 1, gid: 1, dev: 1,
      mtime: new Date(ms), ctime: new Date(ms),
      isFile: function () { return !isDir; }, isDirectory: function () { return isDir; }, isSymbolicLink: function () { return false; }
    };
  }

  // ---------- The repository store (this device only) ----------
  // A Map path → { d: Uint8Array | null (folder), m: ms }; save(path, rec)
  // and drop(path) write through to IndexedDB (or nothing in Node).
  function Store(backend) {
    this.map = new Map();
    this.backend = backend || null;
    this.map.set(DB_ROOT, { d: null, m: 0 });
  }
  Store.prototype.get = function (p) { return this.map.get(p); };
  Store.prototype.put = function (p, rec) {
    this.map.set(p, rec);
    return this.backend ? this.backend.put(p, rec) : Promise.resolve();
  };
  Store.prototype.del = function (p) {
    this.map.delete(p);
    return this.backend ? this.backend.del(p) : Promise.resolve();
  };
  Store.prototype.children = function (p) {
    var pre = p === "/" ? "/" : p + "/", names = [];
    this.map.forEach(function (v, k) {
      if (k.indexOf(pre) === 0 && k.length > pre.length && k.indexOf("/", pre.length) === -1) names.push(k.slice(pre.length));
    });
    return names.sort();
  };
  // Everything under one repository, gone (the person removed the repo).
  Store.prototype.dropTree = function (p) {
    var self = this, keys = [];
    this.map.forEach(function (v, k) { if (k === p || k.indexOf(p + "/") === 0) keys.push(k); });
    return Promise.all(keys.map(function (k) { return self.del(k); }));
  };

  // IndexedDB backend for the browser: one object store, path → record.
  function idbBackend(name) {
    var dbp = null;
    function db() {
      if (!dbp) dbp = new Promise(function (resolve, reject) {
        var rq = indexedDB.open(name, 1);
        rq.onupgradeneeded = function () { rq.result.createObjectStore("f"); };
        rq.onsuccess = function () { resolve(rq.result); };
        rq.onerror = function () { dbp = null; reject(rq.error); };
      });
      return dbp;
    }
    function tx(mode, fn) {
      return db().then(function (d) {
        return new Promise(function (resolve, reject) {
          var t = d.transaction("f", mode), r = fn(t.objectStore("f"));
          t.oncomplete = function () { resolve(r && r.result); };
          t.onerror = function () { reject(t.error); };
          t.onabort = function () { reject(t.error || new Error("aborted")); };
        });
      });
    }
    return {
      put: function (p, rec) { return tx("readwrite", function (s) { return s.put(rec, p); }); },
      del: function (p) { return tx("readwrite", function (s) { return s.delete(p); }); },
      // Every record under a prefix, into the store's map.
      load: function (store, prefix) {
        return db().then(function (d) {
          return new Promise(function (resolve, reject) {
            var t = d.transaction("f", "readonly"), range = IDBKeyRange.bound(prefix, prefix + "\uffff");
            var rq = t.objectStore("f").openCursor(range);
            rq.onsuccess = function () {
              var c = rq.result;
              if (!c) { resolve(); return; }
              var k = String(c.key);
              if (k === prefix || k.indexOf(prefix + "/") === 0) store.map.set(k, c.value);
              c.continue();
            };
            rq.onerror = function () { reject(rq.error); };
          });
        });
      }
    };
  }

  // ---------- The fs isomorphic-git gets ----------
  // OF: the orosFS of the shell (read → Blob, write, ls, mkdir, rm, stat).
  function makeFs(OF, store) {
    function blobBytes(b) {
      if (b instanceof Uint8Array) return Promise.resolve(b);
      if (b && typeof b.arrayBuffer === "function") return b.arrayBuffer().then(function (a) { return new Uint8Array(a); });
      if (typeof b === "string") return Promise.resolve(new TextEncoder().encode(b));
      return Promise.resolve(new Uint8Array(0));
    }
    function code(e) {
      var c = e && e.code;
      if (c === "ENOENT" || c === 8 || (e && e.name === "NotFoundError")) return "ENOENT";
      return c || "EIO";
    }
    function diskErr(p) { return function (e) { throw err(code(e) === "ENOENT" ? "ENOENT" : code(e), p); }; }

    var P = {
      readFile: function (p, opts) {
        p = norm(p);
        if (inDb(p)) {
          var r = store.get(p);
          if (!r) return Promise.reject(err("ENOENT", p));
          if (r.d === null) return Promise.reject(err("EISDIR", p));
          return Promise.resolve(out(r.d, opts));
        }
        if (!inDisk(p)) return Promise.reject(err("ENOENT", p));
        return OF.read(p).then(blobBytes, diskErr(p)).then(function (b) { return out(b, opts); });
      },
      writeFile: function (p, data, opts) {
        p = norm(p);
        var bytes = toBytes(data, opts);
        if (inDb(p)) {
          var par = store.get(parent(p));
          if (!par || par.d !== null) return Promise.reject(err("ENOENT", parent(p)));
          return store.put(p, { d: bytes.slice(), m: Date.now() });
        }
        if (!inDisk(p)) return Promise.reject(err("EACCES", p));
        return OF.write(p, bytes).then(function () { return undefined; }, diskErr(p));
      },
      unlink: function (p) {
        p = norm(p);
        if (inDb(p)) {
          var r = store.get(p);
          if (!r) return Promise.reject(err("ENOENT", p));
          if (r.d === null) return Promise.reject(err("EISDIR", p));
          return store.del(p);
        }
        if (!inDisk(p)) return Promise.reject(err("ENOENT", p));
        return OF.stat(p).then(function (s) {
          if (s.dir) throw err("EISDIR", p);
          return OF.rm(p);
        }, diskErr(p)).then(function () { return undefined; });
      },
      readdir: function (p) {
        p = norm(p);
        if (inDb(p)) {
          var r = store.get(p);
          if (!r) return Promise.reject(err("ENOENT", p));
          if (r.d !== null) return Promise.reject(err("ENOTDIR", p));
          return Promise.resolve(store.children(p));
        }
        if (!inDisk(p)) return Promise.reject(err("ENOENT", p));
        return OF.ls(p).then(function (list) { return (list || []).map(function (x) { return x.name; }); }, diskErr(p));
      },
      mkdir: function (p) {
        p = norm(p);
        if (inDb(p)) {
          if (store.get(p)) return Promise.reject(err("EEXIST", p));
          var par = store.get(parent(p));
          if (!par) return Promise.reject(err("ENOENT", parent(p)));
          if (par.d !== null) return Promise.reject(err("ENOTDIR", parent(p)));
          return store.put(p, { d: null, m: Date.now() });
        }
        if (!inDisk(p)) return Promise.reject(err("EACCES", p));
        return OF.stat(p).then(function () { throw err("EEXIST", p); }, function (e) {
          if (e && e.code === "EEXIST") throw e;
          return OF.mkdir(p).then(function () { return undefined; });
        });
      },
      rmdir: function (p) {
        p = norm(p);
        if (inDb(p)) {
          var r = store.get(p);
          if (!r) return Promise.reject(err("ENOENT", p));
          if (r.d !== null) return Promise.reject(err("ENOTDIR", p));
          if (store.children(p).length) return Promise.reject(err("ENOTEMPTY", p));
          return store.del(p);
        }
        if (!inDisk(p)) return Promise.reject(err("ENOENT", p));
        return OF.ls(p).then(function (list) {
          if (list && list.length) throw err("ENOTEMPTY", p);
          return OF.rm(p);
        }, diskErr(p)).then(function () { return undefined; });
      },
      stat: function (p) {
        p = norm(p);
        if (inDb(p)) {
          var r = store.get(p);
          if (!r) return Promise.reject(err("ENOENT", p));
          return Promise.resolve(statOf(r.d === null, r.d ? r.d.length : 0, r.m));
        }
        if (!inDisk(p)) return Promise.reject(err("ENOENT", p));
        return OF.stat(p).then(function (s) { return statOf(!!s.dir, s.size, s.mtime); }, diskErr(p));
      },
      readlink: function (p) { return Promise.reject(err("ENOENT", norm(p))); },
      symlink: function (target, p) { return Promise.reject(err("EPERM", norm(p))); },
      chmod: function () { return Promise.resolve(); }
    };
    P.lstat = P.stat;
    return { promises: P };
  }

  // Where a working folder's repository lives: one id per folder path.
  function repoId(dir) {
    var h = 2166136261;
    var s = norm(dir);
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return "r" + h.toString(36);
  }
  function gitdirOf(dir) { return DB_ROOT + "/" + repoId(dir); }

  // A row of isomorphic-git's statusMatrix [file, head, workdir, stage]
  // as one word a person understands.
  function statusWord(row) {
    var h = row[1], w = row[2], s = row[3];
    if (h === 0 && w === 2 && s === 0) return "new";
    if (h === 0 && w === 2 && (s === 2 || s === 3)) return "added";
    if (h === 1 && w === 0) return "deleted";
    if (h === 1 && w === 1 && s === 1) return "same";
    if (h === 1 && w === 2 && s === 1) return "changed";
    if (h === 1 && w === 2 && (s === 2 || s === 3)) return "staged";
    if (h === 1 && w === 1 && (s === 0 || s === 3)) return "unstaged";
    if (h === 0 && w === 0) return "gone";
    return "changed";
  }

  var API = { DB_ROOT: DB_ROOT, Store: Store, idbBackend: idbBackend, makeFs: makeFs, repoId: repoId, gitdirOf: gitdirOf, statusWord: statusWord, norm: norm };
  if (typeof module === "object" && module.exports) module.exports = API;
  else root.PadGitFs = API;
})(typeof window !== "undefined" ? window : this);
