// ============================================================
// orOS Library — ZIM reader, pure part (KIWIX-1)
// Reads a ZIM archive (openZIM, the format of Kiwix: Wikipedia,
// Wiktionary, Wikivoyage, Stack Exchange, Gutenberg… offline) without
// loading it: every read is a slice of the file, so a 100 GB archive
// opens as fast as a small one. No DOM, no network: testable under
// Node (tests/library-zim.test.js, archives written by the real
// libzim). Written here from the format, no Kiwix code taken.
//   open(read, opts) → Promise(archive)
//     read(offset, length) → Promise(Uint8Array)  (a Blob slice, a file)
//     opts.zstd(bytes) → Uint8Array               (vendor/fzstd)
//   archive: { major, minor, uuid, count, clusters, newNs, mainKey,
//     meta(name) → Promise(string|""),
//     entry(key) → Promise(entry|null)        key "<ns>/<path>"
//     resolve(key) → Promise(entry|null)      follows redirects (≤ 10)
//     content(entry) → Promise(Uint8Array)    a content entry's bytes
//     suggest(prefix, max) → Promise([entry])  titles that start with it
//     random() → Promise(entry|null)          a random article
//     main() → Promise(entry|null) }
//   entry: { index, ns, path, key, title, mime, redirect, cluster, blob }
// Limits: a cluster is read whole (at most MAX_CLUSTER compressed,
// MAX_OUT uncompressed); four are kept. Compression: none and zstd
// (every ZIM Kiwix makes since 2021); xz (older archives) answers
// code "xz". Full-text search (the Xapian index inside) is not read:
// titles only. Nothing in an archive is ever run (the screen cleans
// every page with sanitize.js and shows it under a no-script CSP).
// Exposes window.LibZim (browser) or module.exports (Node).
// ============================================================
(function (root) {
  "use strict";

  var MAGIC = 72173914;            // "ZIM\x04" little-endian
  var HEADER = 80;
  var MAX_CLUSTER = 64 * 1024 * 1024;
  var MAX_OUT = 256 * 1024 * 1024;
  var MAX_DIRENT = 64 * 1024;
  var KEEP_CLUSTERS = 4;
  // ZIM-FAST: small reads (pointers, directory entries) come from
  // aligned blocks kept in memory, so a lookup's binary search costs a
  // few reads instead of forty (a Blob slice in Chromium costs about
  // 0.3 ms each). Entries are kept by number and by key.
  var BLOCK = 64 * 1024;
  var KEEP_BLOCKS = 256;          // 16 MB at most
  var KEEP_DIRENTS = 8192;
  var KEEP_KEYS = 4096;
  var REDIRECT = 0xffff, LINKTARGET = 0xfffe, DELETED = 0xfffd;

  function err(code, msg) { var e = new Error(msg || code); e.code = code; return e; }
  var enc = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;
  var dec = typeof TextDecoder !== "undefined" ? new TextDecoder("utf-8") : null;
  function utf8(s) { return enc.encode(String(s)); }
  function str(b) { return dec.decode(b); }
  function dv(b) { return new DataView(b.buffer, b.byteOffset, b.byteLength); }
  function u64(v, at) {
    var lo = v.getUint32(at, true), hi = v.getUint32(at + 4, true);
    if (hi === 0xffffffff && lo === 0xffffffff) return -1;   // "none" (a title list newer archives leave out)
    if (hi > 0x1fffff) throw err("bad", "offset too large");
    return hi * 4294967296 + lo;
  }
  // byte order of UTF-8, as libzim sorts (std::string compare)
  function cmp(a, b) {
    var n = Math.min(a.length, b.length);
    for (var i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i];
    return a.length - b.length;
  }
  function startsWith(a, p) {
    if (a.length < p.length) return false;
    for (var i = 0; i < p.length; i++) if (a[i] !== p[i]) return false;
    return true;
  }

  function parseHeader(b) {
    if (!b || b.length < HEADER) throw err("notzim");
    var v = dv(b);
    if (v.getUint32(0, true) !== MAGIC) throw err("notzim");
    var h = {
      major: v.getUint16(4, true), minor: v.getUint16(6, true),
      uuid: Array.prototype.map.call(b.subarray(8, 24), function (x) { return (x < 16 ? "0" : "") + x.toString(16); }).join(""),
      count: v.getUint32(24, true), clusters: v.getUint32(28, true),
      pathPtr: u64(v, 32), titlePtr: u64(v, 40), clusterPtr: u64(v, 48), mimePtr: u64(v, 56),
      mainPage: v.getUint32(64, true), checksum: u64(v, 72)
    };
    if (h.major !== 5 && h.major !== 6) throw err("version");
    if (h.pathPtr < 0 || h.clusterPtr < 0 || h.mimePtr < 0 || h.checksum < 0) throw err("bad", "header");
    return h;
  }
  function parseMimes(b) {
    var out = [], at = 0;
    while (at < b.length) {
      var z = b.indexOf(0, at);
      if (z < 0 || z === at) break;
      out.push(str(b.subarray(at, z)));
      at = z + 1;
      if (out.length > 4096) break;
    }
    return out;
  }
  // a directory entry from bytes that start at it; null when more bytes are needed
  function parseDirent(b, mimes) {
    if (b.length < 12) return null;
    var v = dv(b), mime = v.getUint16(0, true), ns = String.fromCharCode(b[3]);
    var e = { ns: ns, mime: "", redirect: -1, cluster: -1, blob: -1 };
    var at;
    if (mime === REDIRECT) { e.redirect = v.getUint32(8, true); at = 12; }
    else if (mime === LINKTARGET || mime === DELETED) { e.dead = true; at = 8; }
    else {
      if (b.length < 16) return null;
      e.cluster = v.getUint32(8, true); e.blob = v.getUint32(12, true); at = 16;
      e.mime = mimes[mime] || "application/octet-stream";
    }
    var z1 = b.indexOf(0, at);
    if (z1 < 0) return null;
    var z2 = b.indexOf(0, z1 + 1);
    if (z2 < 0) return null;
    e.pathB = b.subarray(at, z1);
    e.path = str(e.pathB);
    var t = b.subarray(z1 + 1, z2);
    e.titleB = t.length ? t : e.pathB;
    e.title = t.length ? str(t) : e.path;
    e.key = ns + "/" + e.path;
    return e;
  }
  // the blobs of a cluster, from its bytes (info byte first)
  function parseCluster(raw, zstd) {
    if (!raw.length) throw err("bad", "empty cluster");
    var info = raw[0], kind = info & 15, ext = (info & 16) !== 0;
    var data;
    if (kind === 0 || kind === 1) data = raw.subarray(1);
    else if (kind === 5) {
      if (!zstd) throw err("zstd");
      data = zstd(raw.subarray(1));
    } else if (kind === 4) throw err("xz");
    else throw err("compression");
    if (data.length > MAX_OUT) throw err("big");
    var w = ext ? 8 : 4, v = dv(data);
    if (data.length < w) throw err("bad", "short cluster");
    var first = ext ? u64(v, 0) : v.getUint32(0, true);
    var n = first / w;
    if (n !== Math.floor(n) || n < 1 || first > data.length) throw err("bad", "cluster offsets");
    var offs = new Array(n);
    for (var i = 0; i < n; i++) offs[i] = ext ? u64(v, i * w) : v.getUint32(i * w, true);
    return { data: data, offs: offs };
  }

  function open(read, opts) {
    opts = opts || {};
    var h, mimes, newNs, ART, cache = [], listing = null;
    var blocks = new Map(), dirents = new Map(), keys = new Map();
    function rawAt(off, len) {
      return Promise.resolve(read(off, len)).then(function (b) {
        if (!(b instanceof Uint8Array)) b = new Uint8Array(b);
        return b;
      });
    }
    function keep(map, k, v, max) {
      map.set(k, v);
      if (map.size > max) map.delete(map.keys().next().value);
    }
    function block(n) {
      var p = blocks.get(n);
      if (p) { blocks.delete(n); blocks.set(n, p); return p; }
      p = rawAt(n * BLOCK, BLOCK);
      p.catch(function () { if (blocks.get(n) === p) blocks.delete(n); });
      keep(blocks, n, p, KEEP_BLOCKS);
      return p;
    }
    // a small read is a copy out of one or two blocks; a big one goes straight to the file
    function readAt(off, len) {
      if (len > BLOCK || opts.blocks === false) return rawAt(off, len);
      var a = Math.floor(off / BLOCK), z = Math.floor((off + len - 1) / BLOCK);
      if (z - a > 1) return rawAt(off, len);
      var parts = a === z ? [block(a)] : [block(a), block(z)];
      return Promise.all(parts).then(function (bs) {
        var b0 = bs[0], at = off - a * BLOCK;
        if (bs.length === 1) return b0.slice(at, at + len);
        var first = b0.subarray(at);
        if (b0.length < BLOCK) return first.slice();   // the file ended inside the first block
        var rest = bs[1].subarray(0, len - first.length), out = new Uint8Array(first.length + rest.length);
        out.set(first, 0);
        out.set(rest, first.length);
        return out;
      });
    }
    return readAt(0, HEADER).then(function (b) {
      h = parseHeader(b);
      var ends = [h.pathPtr, h.titlePtr, h.clusterPtr].filter(function (x) { return x > h.mimePtr; });
      var mimeLen = ends.length ? Math.min.apply(null, ends) - h.mimePtr : 0;
      return readAt(h.mimePtr, Math.min(mimeLen || 65536, 1 << 20));
    }).then(function (b) {
      mimes = parseMimes(b);
      // libzim's "new namespace scheme": major 6, minor ≥ 1 (all content under C)
      newNs = h.major === 6 && h.minor >= 1;
      ART = newNs ? "C" : "A";
      return api();
    });

    function pathOff(i) {
      return readAt(h.pathPtr + i * 8, 8).then(function (b) { return u64(dv(b), 0); });
    }
    function titleIdx(i) {
      return readAt(h.titlePtr + i * 4, 4).then(function (b) { return dv(b).getUint32(0, true); });
    }
    function direntAt(off, idx) {
      function go(len) {
        return readAt(off, len).then(function (b) {
          var e = parseDirent(b, mimes);
          if (e) { e.index = idx; return e; }
          if (len >= MAX_DIRENT || b.length < len) throw err("bad", "directory entry");
          return go(len * 4);
        });
      }
      return go(512);
    }
    function byIndex(i) {
      if (!(i >= 0 && i < h.count)) return Promise.resolve(null);
      var p = dirents.get(i);
      if (p) return p;
      p = pathOff(i).then(function (off) { return direntAt(off, i); });
      p.catch(function () { if (dirents.get(i) === p) dirents.delete(i); });
      keep(dirents, i, p, KEEP_DIRENTS);
      return p;
    }
    function clusterOff(i) {
      return readAt(h.clusterPtr + i * 8, i + 1 < h.clusters ? 16 : 8).then(function (b) {
        var v = dv(b), a = u64(v, 0);
        var z = i + 1 < h.clusters ? u64(v, 8) : h.checksum;
        return { at: a, len: z - a };
      });
    }
    function cluster(i) {
      for (var k = 0; k < cache.length; k++) if (cache[k].i === i) {
        var hit = cache.splice(k, 1)[0];
        cache.unshift(hit);
        return hit.p;
      }
      var p = clusterOff(i).then(function (o) {
        if (!(o.len > 0) || o.len > MAX_CLUSTER) throw err("big");
        return readAt(o.at, o.len);
      }).then(function (raw) { return parseCluster(raw, opts.zstd); });
      p.catch(function () {
        for (var j = 0; j < cache.length; j++) if (cache[j].p === p) cache.splice(j, 1);
      });
      cache.unshift({ i: i, p: p });
      if (cache.length > KEEP_CLUSTERS) cache.pop();
      return p;
    }
    function content(e) {
      if (!e || e.cluster < 0) return Promise.reject(err("notfound"));
      if (e.cluster >= h.clusters) return Promise.reject(err("bad", "cluster number"));
      return cluster(e.cluster).then(function (c) {
        if (e.blob + 1 >= c.offs.length) throw err("bad", "blob number");
        var a = c.offs[e.blob], z = c.offs[e.blob + 1];
        if (z < a || z > c.data.length) throw err("bad", "blob offsets");
        return c.data.subarray(a, z);
      });
    }
    // binary search of the path list for (ns, path)
    function entry(key) {
      key = String(key || "");
      var s = key.indexOf("/");
      if (s !== 1) return Promise.resolve(null);
      var known = keys.get(key);
      if (known) return known;
      known = search(key);
      known.catch(function () { if (keys.get(key) === known) keys.delete(key); });
      keep(keys, key, known, KEEP_KEYS);
      return known;
    }
    function search(key) {
      var ns = key.charCodeAt(0), want = utf8(key.slice(2));
      var lo = 0, hi = h.count - 1;
      function step() {
        if (lo > hi) return Promise.resolve(null);
        var mid = (lo + hi) >>> 1;
        return byIndex(mid).then(function (e) {
          var c = e.ns.charCodeAt(0) - ns || cmp(e.pathB, want);
          if (c === 0) return e;
          if (c < 0) lo = mid + 1; else hi = mid - 1;
          return step();
        });
      }
      return step();
    }
    function resolve(key, depth) {
      return (typeof key === "object" ? Promise.resolve(key) : entry(key)).then(function (e) {
        if (!e || e.dead) return null;
        if (e.redirect < 0) return e;
        if ((depth || 0) >= 10) return null;
        return byIndex(e.redirect).then(function (t) { return t ? resolve(t, (depth || 0) + 1) : null; });
      });
    }
    function meta(name) {
      return resolve("M/" + name).then(function (e) {
        return e ? content(e).then(function (b) { return str(b.subarray(0, 64 * 1024)); }) : "";
      }).catch(function () { return ""; });
    }
    // The articles in title order. New archives list the "front
    // articles" (pages a reader means, no pictures or styles) in
    // X/listing/titleOrdered/v1 (u32 entry numbers), all entries in
    // v0; otherwise the header's title list, kept to the article
    // namespace.
    function listing0(name, front) {
      return entry(name).then(function (e) { return e ? resolve(e) : null; }).then(function (e) {
        if (!e || e.cluster < 0) return null;
        return content(e).then(function (b) {
          var v = dv(b), n = Math.floor(b.length / 4);
          return { n: n, at: function (i) { return Promise.resolve(v.getUint32(i * 4, true)); }, front: front };
        });
      }).catch(function () { return null; });
    }
    function list() {
      if (listing) return listing;
      listing = (newNs ? listing0("X/listing/titleOrdered/v1", true) : Promise.resolve(null)).then(function (l) {
        return l || (newNs && h.titlePtr < 0 ? listing0("X/listing/titleOrdered/v0", false) : null);
      }).then(function (l) {
        return l || (h.titlePtr >= 0 ? { n: h.count, at: titleIdx, front: false } : { n: 0, at: titleIdx, front: false });
      });
      return listing;
    }
    function articleAt(l, i) {
      return l.at(i).then(byIndex);
    }
    // first position whose (ns, title) is ≥ (ART, prefix)
    function lower(l, want) {
      var lo = 0, hi = l.n, ns = ART.charCodeAt(0);
      function step() {
        if (lo >= hi) return Promise.resolve(lo);
        var mid = (lo + hi) >>> 1;
        return articleAt(l, mid).then(function (e) {
          var c = l.front ? cmp(e.titleB, want) : (e.ns.charCodeAt(0) - ns || cmp(e.titleB, want));
          if (c < 0) lo = mid + 1; else hi = mid;
          return step();
        });
      }
      return step();
    }
    function variants(q) {
      var out = [q], up = q.charAt(0).toLocaleUpperCase() + q.slice(1), low = q.toLocaleLowerCase();
      var title = q.toLocaleLowerCase().replace(/(^|\s)(\S)/g, function (a, s, c) { return s + c.toLocaleUpperCase(); });
      [up, low, title, q.toLocaleUpperCase()].forEach(function (v) { if (out.indexOf(v) < 0) out.push(v); });
      return out;
    }
    function suggest(prefix, max) {
      prefix = String(prefix || "").trim().slice(0, 200);
      max = Math.max(1, Math.min(100, max || 20));
      if (!prefix) return Promise.resolve([]);
      var seen = {}, out = [];
      return list().then(function (l) {
        var vs = variants(prefix);
        function one(k) {
          if (k >= vs.length || out.length >= max) return Promise.resolve(out);
          var want = utf8(vs[k]);
          return lower(l, want).then(function (i) {
            function take(j, n) {
              if (j >= l.n || n >= max || out.length >= max) return Promise.resolve();
              return articleAt(l, j).then(function (e) {
                if (!e || (!l.front && e.ns !== ART) || !startsWith(e.titleB, want)) return;
                if (!seen[e.index] && !e.dead) {
                  seen[e.index] = 1;
                  if (l.front || e.redirect >= 0 || /^text\/html/.test(e.mime)) out.push(e);
                }
                return take(j + 1, n + 1);
              });
            }
            return take(i, 0);
          }).then(function () { return one(k + 1); });
        }
        return one(0);
      });
    }
    function random() {
      return list().then(function (l) {
        if (!l.n) return null;
        function tryOne(n) {
          if (n <= 0) return null;
          return articleAt(l, Math.floor(Math.random() * l.n)).then(function (e) {
            if (e && (l.front || e.ns === ART) && e.redirect < 0 && !e.dead && /^text\/html/.test(e.mime)) return e;
            return tryOne(n - 1);
          });
        }
        return tryOne(30);
      });
    }
    function main() {
      var first = h.mainPage !== 0xffffffff ? byIndex(h.mainPage).then(function (e) { return resolve(e); }) : Promise.resolve(null);
      return first.then(function (e) { return e || resolve("W/mainPage"); });
    }
    function api() {
      return {
        major: h.major, minor: h.minor, uuid: h.uuid, count: h.count, clusters: h.clusters, newNs: newNs, articleNs: ART,
        meta: meta, entry: entry, resolve: resolve, content: content, suggest: suggest, random: random, main: main,
        byIndex: byIndex
      };
    }
  }

  var api = { VERSION: "1.0.0", open: open, parseHeader: parseHeader, parseDirent: parseDirent, parseCluster: parseCluster,
              parseMimes: parseMimes, MAGIC: MAGIC };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.LibZim = api;
})(typeof window !== "undefined" ? window : globalThis);
