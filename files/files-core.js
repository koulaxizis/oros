// ============================================================
// orOS Files — files-core.js (v1.0.0): pure helpers, no DOM.
// Trash records, synced Favourites (merge), accent-free search
// folding + snippets, ZIP building (stored or deflated entries) and
// a safe extraction plan. Reading ZIPs is atelier/zip.js
// (AtelierZip.open); deflating is the page's CompressionStream.
// Exposes window.OrosFilesCore (browser) or module.exports (tests).
// ============================================================
(function (root) {
  "use strict";

  var ROOT = "/internal";
  var TRASH = ROOT + "/.trash";
  var TRASH_DAYS = 30;
  var DAY = 86400000;
  var BAD = /[\\/:*?"<>|\u0000-\u001f]/g;

  function baseName(p) { return String(p).slice(String(p).lastIndexOf("/") + 1); }
  function parentOf(p) { var i = String(p).lastIndexOf("/"); return i > 0 ? p.slice(0, i) : "/"; }
  function isTrashPath(p) { return typeof p === "string" && (p === TRASH || p.indexOf(TRASH + "/") === 0); }

  // A path of the disk a user item can live at: under /internal, no
  // empty / "." / ".." segment, never inside the trash.
  function safePath(p) {
    if (typeof p !== "string" || p.length > 4096 || p.indexOf(ROOT + "/") !== 0) return false;
    var segs = p.slice(ROOT.length + 1).split("/");
    for (var i = 0; i < segs.length; i++) {
      if (segs[i] === "" || segs[i] === "." || segs[i] === "..") return false;
    }
    return !isTrashPath(p);
  }

  // "(1)" suffix, the desktop file-manager convention.
  function uniqueName(name, taken) {
    if (taken.indexOf(name) === -1) return name;
    var dot = name.lastIndexOf(".");
    var base = dot > 0 ? name.slice(0, dot) : name;
    var ext = dot > 0 ? name.slice(dot) : "";
    var i = 1;
    while (taken.indexOf(base + " (" + i + ")" + ext) !== -1) i++;
    return base + " (" + i + ")" + ext;
  }

  // ---------- Trash ----------
  // One record per trashed item, never a shared index file: two
  // devices trashing at once would make one index file conflict in
  // Vault Drive. Layout:
  //   /internal/.trash/<id>/<original name>   the item itself
  //   /internal/.trash/<id>.json              { v, path, name, dir, at }
  // <id> = deletion time in base 36 (9 digits) + "-" + random, so even
  // a record whose .json has not arrived yet has a known age.
  var ID_RE = /^([0-9a-z]{9})-([0-9a-z]{4,12})$/;

  function trashId(now, rnd) {
    var t = Math.max(0, Math.floor(now)).toString(36);
    while (t.length < 9) t = "0" + t;
    var r = String(rnd || "").toLowerCase().replace(/[^0-9a-z]/g, "");
    while (r.length < 6) r += "0";
    return t + "-" + r.slice(0, 12);
  }
  function idTime(id) {
    var m = ID_RE.exec(String(id));
    return m ? parseInt(m[1], 36) : 0;
  }
  function trashItemDir(id) { return TRASH + "/" + id; }
  function trashMetaPath(id) { return TRASH + "/" + id + ".json"; }

  function makeMeta(path, dir, now) {
    return { v: 1, path: path, name: baseName(path), dir: !!dir, at: Math.floor(now) };
  }

  // Whatever a .json holds (another device, an old version, garbage):
  // { path (null when unusable), name, dir, at }.
  function normMeta(o, id) {
    var out = { path: null, name: null, dir: false, at: idTime(id) };
    if (!o || typeof o !== "object") return out;
    if (safePath(o.path)) out.path = o.path;
    var nm = typeof o.name === "string" ? o.name : (out.path ? baseName(out.path) : "");
    if (nm && nm.length <= 255 && nm.indexOf("/") === -1 && nm !== "." && nm !== "..") out.name = nm;
    out.dir = o.dir === true;
    if (typeof o.at === "number" && isFinite(o.at) && o.at > 0) out.at = Math.floor(o.at);
    return out;
  }

  // ls(/internal/.trash) → { ids: [...] (sorted, newest first), metas: {id: true} }
  function trashListing(list) {
    var ids = {}, metas = {};
    (Array.isArray(list) ? list : []).forEach(function (e) {
      if (!e || typeof e.name !== "string") return;
      if (e.dir && ID_RE.test(e.name)) ids[e.name] = true;
      else if (!e.dir && /\.json$/.test(e.name) && ID_RE.test(e.name.slice(0, -5))) {
        ids[e.name.slice(0, -5)] = true;
        metas[e.name.slice(0, -5)] = true;
      }
    });
    var out = Object.keys(ids).sort(function (a, b) { return a < b ? 1 : a > b ? -1 : 0; });
    return { ids: out, metas: metas };
  }

  function expired(at, now, days) {
    var d = typeof days === "number" ? days : TRASH_DAYS;
    return at > 0 && now - at >= d * DAY;
  }

  // Where a restored item goes: its old folder when that is a valid
  // disk path, else the disk root.
  function restoreParent(meta) {
    return meta && meta.path ? parentOf(meta.path) : ROOT;
  }

  // ---------- Favourites (synced slice "files") ----------
  // { v:1, items:[{ p, dir, m, del? }] } sorted by p. Per item:
  // bigger m wins, a tie goes to the removal (R17), then to the
  // larger JSON — symmetric and idempotent (R5, R26).
  var FAV_TOMBS = 300;

  function favWinner(a, b) {
    if (a.m !== b.m) return a.m > b.m ? a : b;
    if (!!a.del !== !!b.del) return a.del ? a : b;
    return JSON.stringify(a) >= JSON.stringify(b) ? a : b;
  }
  function normFavItem(it) {
    if (!it || typeof it !== "object" || !safePath(it.p)) return null;
    var m = typeof it.m === "number" && isFinite(it.m) && it.m > 0 ? Math.floor(it.m) : 0;
    var o = { p: it.p, dir: it.dir === true, m: m };
    if (it.del === true) o.del = true;
    return o;
  }
  function normFavs(raw) {
    var by = {};
    var items = raw && typeof raw === "object" && Array.isArray(raw.items) ? raw.items : [];
    items.forEach(function (it) {
      var n = normFavItem(it);
      if (!n) return;
      by[n.p] = Object.prototype.hasOwnProperty.call(by, n.p) ? favWinner(by[n.p], n) : n;
    });
    var live = [], dead = [];
    Object.keys(by).forEach(function (k) { (by[k].del ? dead : live).push(by[k]); });
    dead.sort(function (a, b) { return b.m - a.m || (a.p < b.p ? -1 : a.p > b.p ? 1 : 0); });
    var all = live.concat(dead.slice(0, FAV_TOMBS));
    all.sort(function (a, b) { return a.p < b.p ? -1 : a.p > b.p ? 1 : 0; });
    return { v: 1, items: all };
  }
  function mergeFavs(a, b) {
    var x = a && Array.isArray(a.items) ? a.items : [];
    var y = b && Array.isArray(b.items) ? b.items : [];
    return normFavs({ items: x.concat(y) });
  }
  function favFind(state, p) {
    var items = state && state.items || [];
    for (var i = 0; i < items.length; i++) if (items[i].p === p) return items[i];
    return null;
  }
  function favIs(state, p) { var f = favFind(state, p); return !!(f && !f.del); }
  function favLive(state) {
    return (state && state.items || []).filter(function (f) { return !f.del; });
  }
  function favStamp(old, now) { return Math.max(Math.floor(now), old ? old.m + 1 : 0); }
  function favSet(state, p, dir, on, now) {
    if (!safePath(p)) return normFavs(state);
    var old = favFind(state, p);
    var items = (state && state.items || []).filter(function (f) { return f.p !== p; });
    var it = { p: p, dir: !!dir, m: favStamp(old, now) };
    if (!on) it.del = true;
    items.push(it);
    return normFavs({ items: items });
  }
  // A move / rename inside Files carries the favourite along.
  function favMove(state, from, to, now) {
    var s = normFavs(state);
    favLive(s).forEach(function (f) {
      if (f.p !== from && f.p.indexOf(from + "/") !== 0) return;
      var np = to + f.p.slice(from.length);
      s = favSet(s, f.p, f.dir, false, now);
      s = favSet(s, np, f.dir, true, now);
    });
    return s;
  }
  // Trashed: every favourite at or under the path goes.
  function favDrop(state, p, now) {
    var s = normFavs(state);
    favLive(s).forEach(function (f) {
      if (f.p === p || f.p.indexOf(p + "/") === 0) s = favSet(s, f.p, f.dir, false, now);
    });
    return s;
  }

  // ---------- Self-deleting files (STRICT-5, synced slice "files-exp") ----------
  // { v:1, items:[{ p, e, m, del? }] } sorted by p: e = when the file
  // deletes itself (ms). Same per-item rules as Favourites (favWinner):
  // bigger m wins, a tie goes to the removal. A cancelled or done
  // expiry is a tomb, so another device does not bring it back.
  function normExpItem(it) {
    if (!it || typeof it !== "object" || !safePath(it.p)) return null;
    var m = typeof it.m === "number" && isFinite(it.m) && it.m > 0 ? Math.floor(it.m) : 0;
    var o = { p: it.p, m: m };
    if (it.del === true) { o.del = true; return o; }
    if (!(typeof it.e === "number" && isFinite(it.e) && it.e > 0)) return null;
    o.e = Math.floor(it.e);
    return o;
  }
  function normExps(raw) {
    var by = {};
    var items = raw && typeof raw === "object" && Array.isArray(raw.items) ? raw.items : [];
    items.forEach(function (it) {
      var n = normExpItem(it);
      if (!n) return;
      by[n.p] = Object.prototype.hasOwnProperty.call(by, n.p) ? favWinner(by[n.p], n) : n;
    });
    var live = [], dead = [];
    Object.keys(by).forEach(function (k) { (by[k].del ? dead : live).push(by[k]); });
    dead.sort(function (a, b) { return b.m - a.m || (a.p < b.p ? -1 : a.p > b.p ? 1 : 0); });
    var all = live.concat(dead.slice(0, FAV_TOMBS));
    all.sort(function (a, b) { return a.p < b.p ? -1 : a.p > b.p ? 1 : 0; });
    return { v: 1, items: all };
  }
  function mergeExps(a, b) {
    var x = a && Array.isArray(a.items) ? a.items : [];
    var y = b && Array.isArray(b.items) ? b.items : [];
    return normExps({ items: x.concat(y) });
  }
  function expOf(state, p) {
    var f = favFind(state, p);
    return f && !f.del ? f.e : 0;
  }
  // e > 0 sets it, 0 cancels it.
  function expSet(state, p, e, now) {
    if (!safePath(p)) return normExps(state);
    var old = favFind(state, p);
    var items = (state && state.items || []).filter(function (f) { return f.p !== p; });
    var it = { p: p, m: favStamp(old, now) };
    if (e > 0) it.e = Math.floor(e); else it.del = true;
    items.push(it);
    return normExps({ items: items });
  }
  // A move / rename inside Files (the Trash too) carries it along.
  function expMove(state, from, to, now) {
    var s = normExps(state);
    (s.items || []).filter(function (f) { return !f.del && (f.p === from || f.p.indexOf(from + "/") === 0); }).forEach(function (f) {
      s = expSet(s, f.p, 0, now);
      s = expSet(s, to + f.p.slice(from.length), f.e, now);
    });
    return s;
  }
  // The paths whose time has come.
  function expDue(state, now) {
    return (state && state.items || []).filter(function (f) { return !f.del && f.e <= now; }).map(function (f) { return f.p; });
  }

  // ---------- Search: folding + snippets ----------
  // fold() keeps the length (one UTF-16 unit in, one out), so an index
  // found in the folded text is an index in the original: lower case,
  // accents off, final sigma = sigma.
  var foldCache = {};
  function foldUnit(c) {
    if (Object.prototype.hasOwnProperty.call(foldCache, c)) return foldCache[c];
    var d = c;
    try { d = c.normalize("NFD"); } catch (e) {}
    var f = d.charAt(0).toLowerCase().charAt(0) || c;
    if (f === "ς") f = "σ";
    foldCache[c] = f;
    return f;
  }
  function fold(s) {
    s = String(s);
    var out = new Array(s.length);
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i);
      if (code < 128) out[i] = code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : s.charAt(i);
      else if (code >= 0xd800 && code <= 0xdfff) out[i] = s.charAt(i);
      else out[i] = foldUnit(s.charAt(i));
    }
    return out.join("");
  }

  // Text that is searched / shown for a file of this kind: markup loses
  // its tags (and scripts / styles), a few entities are decoded.
  function plainText(text, ext) {
    var s = String(text);
    if (/^(html?|xml|svg|xhtml)$/.test(ext || "")) {
      s = s.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ")
           .replace(/<!--[\s\S]*?-->/g, " ")
           .replace(/<[^>]*>/g, " ")
           .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
           .replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&");
    }
    return s;
  }

  // → { idx, count, before, match, after } or null. foldedQ = fold(q).
  function findSnippet(text, foldedQ, radius) {
    if (!foldedQ) return null;
    var r = radius || 60;
    var ft = fold(text);
    var idx = ft.indexOf(foldedQ);
    if (idx < 0) return null;
    var count = 0, at = idx;
    while (at >= 0 && count < 999) { count++; at = ft.indexOf(foldedQ, at + foldedQ.length); }
    var start = Math.max(0, idx - r), end = Math.min(text.length, idx + foldedQ.length + r);
    var sp = text.lastIndexOf(" ", idx - 1);
    if (start > 0 && sp > start && sp < idx) start = sp + 1;
    var ep = text.indexOf(" ", idx + foldedQ.length + Math.floor(r / 2));
    if (end < text.length && ep > 0 && ep < end) end = ep;
    function squash(x) { return x.replace(/\s+/g, " "); }
    return {
      idx: idx,
      count: count,
      before: (start > 0 ? "…" : "") + squash(text.slice(start, idx)).replace(/^ /, ""),
      match: squash(text.slice(idx, idx + foldedQ.length)),
      after: squash(text.slice(idx + foldedQ.length, end)).replace(/ $/, "") + (end < text.length ? "…" : "")
    };
  }

  var CONTENT_EXTS = ["txt", "md", "markdown", "csv", "tsv", "json", "js", "mjs", "ts", "css",
    "html", "htm", "xhtml", "xml", "svg", "yml", "yaml", "ini", "cfg", "conf", "log", "py",
    "java", "c", "h", "cpp", "cs", "go", "rs", "rb", "php", "sh", "bat", "ps1", "sql", "tex",
    "srt", "vtt", "ics", "vcf", "toml", "rtf"];
  var TEXT_MAX = 4 * 1024 * 1024;       // bytes read per text file
  var PDF_MAX = 30 * 1024 * 1024;       // bytes per PDF
  var PDF_PAGES = 300;                  // pages read per PDF

  function extOf(name) {
    var dot = String(name).lastIndexOf(".");
    if (dot <= 0 || dot === name.length - 1) return "";
    return name.slice(dot + 1).toLowerCase();
  }
  // "text" | "pdf" | "" for a file of this name and size (null size =
  // unknown: let the reader check).
  function contentKind(name, size) {
    var ext = extOf(name);
    if (ext === "pdf") return (size == null || size <= PDF_MAX) ? "pdf" : "";
    if (ext === "" || CONTENT_EXTS.indexOf(ext) !== -1) return (size == null || size <= TEXT_MAX) ? "text" : "";
    return "";
  }
  // A decoded "text" file that is really binary (a NUL in the first 4 KB).
  function looksBinary(text) { return String(text).slice(0, 4096).indexOf("\u0000") !== -1; }

  // ---------- ZIP ----------
  var CRC = null;
  function crc32(b, prev) {
    if (!CRC) {
      CRC = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
        CRC[n] = c >>> 0;
      }
    }
    var x = (typeof prev === "number" ? prev : 0) ^ 0xFFFFFFFF;
    for (var i = 0; i < b.length; i++) x = CRC[(x ^ b[i]) & 0xFF] ^ (x >>> 8);
    return (x ^ 0xFFFFFFFF) >>> 0;
  }

  // Already compressed: deflating again only costs time.
  var STORE_EXTS = ["jpg", "jpeg", "png", "gif", "webp", "avif", "heic", "zip", "gz", "tgz", "bz2", "xz",
    "7z", "rar", "mp3", "m4a", "aac", "ogg", "opus", "flac", "mp4", "m4v", "mov", "webm", "mkv",
    "docx", "xlsx", "pptx", "odt", "ods", "odp", "epub", "woff", "woff2"];
  function shouldStore(name) { return STORE_EXTS.indexOf(extOf(name)) !== -1; }

  // Name for a new archive: one item → its name without the
  // extension (a folder keeps its whole name); several → null.
  function zipNameFor(names, dirs) {
    if (!names || names.length !== 1) return null;
    var n = names[0], ext = extOf(n);
    var base = (!dirs || !dirs[0]) && ext ? n.slice(0, n.length - ext.length - 1) : n;
    return (base || "archive") + ".zip";
  }

  function dosTime(d) {
    var t = d instanceof Date && !isNaN(d.getTime()) ? d : new Date(2026, 0, 1);
    if (t.getFullYear() < 1980) t = new Date(1980, 0, 1);
    return {
      time: (t.getHours() << 11) | (t.getMinutes() << 5) | (t.getSeconds() >> 1),
      date: ((Math.min(2107, t.getFullYear()) - 1980) << 9) | ((t.getMonth() + 1) << 5) | t.getDate()
    };
  }

  // entries: [{ name ("a/b.txt", a folder ends with "/"), size (raw
  // length), crc, data: Uint8Array (what is stored: raw, or deflated
  // when method 8), method 0 | 8, date }]. → [Uint8Array parts] for a
  // Blob. Throws Error("zip-big") past 65535 entries or 4 GB (no ZIP64).
  function zipBuild(entries) {
    var enc = new TextEncoder();
    if (entries.length > 65535) throw new Error("zip-big");
    var parts = [], central = [], off = 0;
    function head(sig, len) { var v = new DataView(new ArrayBuffer(len)); v.setUint32(0, sig, true); return v; }
    entries.forEach(function (f) {
      var name = enc.encode(f.name);
      var data = f.data || new Uint8Array(0);
      var dt = dosTime(f.date instanceof Date ? f.date : (typeof f.date === "number" ? new Date(f.date) : null));
      var method = f.method === 8 ? 8 : 0;
      var isDir = /\/$/.test(f.name);
      if (off + 30 + name.length + data.length > 0xFFFFFFFE || f.size > 0xFFFFFFFE) throw new Error("zip-big");
      var h = head(0x04034b50, 30);
      h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, method, true);
      h.setUint16(10, dt.time, true); h.setUint16(12, dt.date, true);
      h.setUint32(14, f.crc >>> 0, true); h.setUint32(18, data.length, true); h.setUint32(22, f.size >>> 0, true);
      h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      var c = head(0x02014b50, 46);
      c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, method, true);
      c.setUint16(12, dt.time, true); c.setUint16(14, dt.date, true);
      c.setUint32(16, f.crc >>> 0, true); c.setUint32(20, data.length, true); c.setUint32(24, f.size >>> 0, true);
      c.setUint16(28, name.length, true); c.setUint32(38, isDir ? 0x10 : 0, true); c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + data.length;
    });
    var cdSize = central.reduce(function (n, p) { return n + p.length; }, 0);
    if (off + cdSize > 0xFFFFFFFE) throw new Error("zip-big");
    var e = head(0x06054b50, 22);
    e.setUint16(8, entries.length, true); e.setUint16(10, entries.length, true);
    e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
    return parts.concat(central, [new Uint8Array(e.buffer)]);
  }

  // An entry name from a ZIP → safe path segments, or null (skip it):
  // "..", absolute and drive paths can never climb out of the target
  // folder; characters the disk refuses become "_"; Mac resource forks
  // and .DS_Store are dropped.
  function zipSafePath(name) {
    if (typeof name !== "string" || !name || name.length > 1024) return null;
    var raw = name.replace(/\\/g, "/").split("/");
    var segs = [];
    for (var i = 0; i < raw.length; i++) {
      var s = raw[i];
      if (s === "" || s === ".") continue;
      if (s === "..") return null;
      if (i === 0 && /^[A-Za-z]:$/.test(s)) continue;
      s = s.replace(BAD, "_").replace(/[ .]+$/, function (m) { return m.length === s.length ? "_" : ""; });
      if (!s) continue;
      if (s.length > 255) s = s.slice(0, 255);
      segs.push(s);
    }
    if (!segs.length || segs.length > 64) return null;
    if (segs[0] === "__MACOSX" || segs[segs.length - 1] === ".DS_Store") return null;
    return segs;
  }

  // names: entry names (files only, as AtelierZip lists them);
  // sizeOf(name) → declared size. → { items:[{ name, rel }], skipped,
  // total, tooMany, tooBig }. rel = "a/b.txt" under the target folder;
  // clashes after cleaning get " (1)"; a file where a folder is needed
  // is renamed the same way.
  var X_MAX_FILES = 20000, X_MAX_TOTAL = 1024 * 1024 * 1024;
  function extractPlan(names, sizeOf, caps) {
    var maxFiles = caps && caps.files || X_MAX_FILES, maxTotal = caps && caps.total || X_MAX_TOTAL;
    var items = [], skipped = 0, total = 0, seen = {}, dirs = {}, inDir = {};
    function take(dir, leaf) {
      if (!Object.prototype.hasOwnProperty.call(inDir, dir)) inDir[dir] = [];
      if (inDir[dir].indexOf(leaf) === -1) inDir[dir].push(leaf);
    }
    (names || []).forEach(function (n) {
      var segs = zipSafePath(n);
      if (!segs) { skipped++; return; }
      for (var i = 1; i < segs.length; i++) {
        dirs[segs.slice(0, i).join("/")] = true;
        take(segs.slice(0, i - 1).join("/"), segs[i - 1]);
      }
      items.push({ name: n, segs: segs });
    });
    var out = [];
    items.forEach(function (it) {
      var dir = it.segs.slice(0, -1).join("/");
      var leaf = it.segs[it.segs.length - 1];
      var key = (dir ? dir + "/" : "") + leaf;
      if (seen[key] || dirs[key]) {
        leaf = uniqueName(leaf, inDir[dir] || []);
        key = (dir ? dir + "/" : "") + leaf;
      }
      seen[key] = true;
      take(dir, leaf);
      var sz = Math.max(0, Number(sizeOf ? sizeOf(it.name) : 0) || 0);
      total += sz;
      out.push({ name: it.name, rel: key, size: sz });
    });
    // Every entry inside one top folder ("Docs/…"): extracting makes
    // that folder itself, not "Docs/Docs".
    var top = null;
    for (var t = 0; t < out.length; t++) {
      var cut = out[t].rel.indexOf("/");
      var first = cut > 0 ? out[t].rel.slice(0, cut) : null;
      if (!first || (top !== null && first !== top)) { top = null; break; }
      top = first;
    }
    return { items: out, skipped: skipped, total: total, top: top,
             tooMany: out.length > maxFiles, tooBig: total > maxTotal };
  }

  // ---------- Breadcrumbs ----------
  // [{ name, path }] from the disk root down to p, one entry per folder.
  // Each entry carries its own path, so a click handler bound to an
  // entry opens that folder (a shared accumulator opened the current one).
  function crumbs(p) {
    var out = [{ name: "", path: ROOT }];
    if (typeof p !== "string" || p.indexOf(ROOT + "/") !== 0) return out;
    var path = ROOT;
    p.slice(ROOT.length + 1).split("/").forEach(function (seg) {
      if (!seg) return;
      path += "/" + seg;
      out.push({ name: seg, path: path });
    });
    return out;
  }

  // ---------- Display names (F2 DRIVE-NAMES, synced slice "files-names") ----------
  // { v:1, items:[{ p, l, m, del? }] } sorted by p: l = the name orOS
  // shows for the folder p (an orOS Drive device or mirrored folder);
  // the real folder keeps its name. Same per-item rules as Favourites
  // (favWinner): bigger m wins, a tie goes to the removal; a reset is
  // a tomb so another device does not bring the old name back.
  var NAME_MAX = 80;
  function cleanLabel(l) {
    if (typeof l !== "string") return "";
    l = l.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
    return l.length > NAME_MAX ? l.slice(0, NAME_MAX).trim() : l;
  }
  function normNameItem(it) {
    if (!it || typeof it !== "object" || !safePath(it.p)) return null;
    var m = typeof it.m === "number" && isFinite(it.m) && it.m > 0 ? Math.floor(it.m) : 0;
    var o = { p: it.p, m: m };
    if (it.del === true) { o.del = true; return o; }
    var l = cleanLabel(it.l);
    if (!l) return null;
    o.l = l;
    return o;
  }
  function normNames(raw) {
    var by = {};
    var items = raw && typeof raw === "object" && Array.isArray(raw.items) ? raw.items : [];
    items.forEach(function (it) {
      var n = normNameItem(it);
      if (!n) return;
      by[n.p] = Object.prototype.hasOwnProperty.call(by, n.p) ? favWinner(by[n.p], n) : n;
    });
    var live = [], dead = [];
    Object.keys(by).forEach(function (k) { (by[k].del ? dead : live).push(by[k]); });
    dead.sort(function (a, b) { return b.m - a.m || (a.p < b.p ? -1 : a.p > b.p ? 1 : 0); });
    var all = live.concat(dead.slice(0, FAV_TOMBS));
    all.sort(function (a, b) { return a.p < b.p ? -1 : a.p > b.p ? 1 : 0; });
    return { v: 1, items: all };
  }
  function mergeNames(a, b) {
    var x = a && Array.isArray(a.items) ? a.items : [];
    var y = b && Array.isArray(b.items) ? b.items : [];
    return normNames({ items: x.concat(y) });
  }
  function nameOf(state, p) {
    var items = state && state.items || [];
    for (var i = 0; i < items.length; i++) if (items[i].p === p) return items[i].del ? "" : items[i].l;
    return "";
  }
  // label "" resets to the default name.
  function nameSet(state, p, label, now) {
    if (!safePath(p)) return normNames(state);
    var items = state && state.items || [], old = null;
    for (var i = 0; i < items.length; i++) if (items[i].p === p) old = items[i];
    var l = cleanLabel(label);
    if (old && !old.del ? old.l === l : !l) return normNames(state);
    var it = { p: p, m: favStamp(old, now) };
    if (l) it.l = l; else it.del = true;
    return normNames({ items: items.filter(function (x) { return x.p !== p; }).concat([it]) });
  }

  // ---------- Thumbnails ----------
  var THUMB_MAX = 20 * 1024 * 1024;
  var THUMB_IMG = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif"];
  function thumbKind(name, size) {
    var ext = extOf(name);
    if (size != null && size > THUMB_MAX) return "";
    if (THUMB_IMG.indexOf(ext) !== -1) return "image";
    if (ext === "pdf") return "pdf";
    return "";
  }

  // L1 UNDO: Files' undo history for this session (memory only). An op
  // is { k: "mv"|"trash"|"copy"|"mkdir", ... } as files.js records it;
  // a new action clears what could be redone; at most UNDO_MAX kept.
  var UNDO_MAX = 30;
  function undoNew() { return { past: [], future: [] }; }
  function undoPush(st, op) {
    if (!st || !op) return st;
    st.past.push(op);
    if (st.past.length > UNDO_MAX) st.past.splice(0, st.past.length - UNDO_MAX);
    st.future = [];
    return st;
  }
  // The op to undo (moved to the redo list), or null.
  function undoTake(st) {
    var op = st && st.past.length ? st.past.pop() : null;
    if (op) st.future.push(op);
    return op;
  }
  function redoTake(st) {
    var op = st && st.future.length ? st.future.pop() : null;
    if (op) st.past.push(op);
    return op;
  }
  // An undo that could not run goes back where it was taken from.
  function undoPutBack(st, op, wasRedo) {
    if (!st || !op) return st;
    var from = wasRedo ? st.past : st.future, to = wasRedo ? st.future : st.past;
    var i = from.lastIndexOf(op);
    if (i !== -1) from.splice(i, 1);
    to.push(op);
    return st;
  }
  // The pairs to run backwards: [[to, from], ...] in reverse order, so a
  // chain of moves (a→b, b→c) unwinds c→b before b→a.
  function undoPairs(pairs) {
    return (pairs || []).slice().reverse().map(function (pr) { return [pr[1], pr[0]]; });
  }

  // ---------- L4 batch rename ----------
  // The new name of item i of a batch. o.mode: "replace" (o.find →
  // o.repl, o.matchCase), "add" (o.text at o.where "start"|"end"),
  // "number" (o.tpl with {n} and {name}, o.start, o.pad digits) or
  // "case" (o.caseKind "lower"|"upper"|"title") or "date" (DATE-1:
  // o.dates[i] = the item's wall-clock ms, o.dateFmt "date"|"datetime",
  // o.dateWhere "start" (date + " " + old name) or "only" (the date,
  // with o.dateSeq[i] > 1 as "-2", "-3"…); no date = the name stays).
  // o.keepExt leaves a file's extension as it is.
  // TIDY-1 (Soffitta round 2, Chris 2026-12-22): in "case" mode
  // o.caseKind may also be "same", then o.latin (Greek letters to
  // Latin letters through o.toLatin(text), when given; Files passes
  // ELOT 743 from textcase/core.js, as on Greek passports), o.noAcc (accents
  // and diaeresis off) and o.dash (spaces and "_" runs to one "-", no
  // "-" at either end) tidy the name, in that order.
  function batchName(name, isDir, o, i) {
    name = String(name);
    o = o || {};
    var stem = name, ext = "";
    if (o.keepExt && !isDir) {
      var dot = name.lastIndexOf(".");
      if (dot > 0) { stem = name.slice(0, dot); ext = name.slice(dot); }
    }
    var out = stem;
    if (o.mode === "replace") {
      if (!o.find) return name;
      var re = new RegExp(String(o.find).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), o.matchCase ? "g" : "gi");
      var repl = String(o.repl || "");
      out = stem.replace(re, function () { return repl; });
    } else if (o.mode === "add") {
      out = o.where === "start" ? String(o.text || "") + stem : stem + String(o.text || "");
    } else if (o.mode === "number") {
      var n = (parseInt(o.start, 10) || 0) + (i || 0);
      var pad = Math.max(1, Math.min(9, parseInt(o.pad, 10) || 1));
      var num = String(Math.abs(n));
      while (num.length < pad) num = "0" + num;
      if (n < 0) num = "-" + num;
      var tpl = String(o.tpl == null || o.tpl === "" ? "{n}" : o.tpl);
      if (tpl.indexOf("{n}") === -1) tpl += " {n}";
      out = tpl.replace(/\{name\}/g, function () { return stem; }).replace(/\{n\}/g, num);
    } else if (o.mode === "case") {
      if (o.caseKind === "upper") out = stem.toUpperCase();
      else if (o.caseKind === "title") {
        out = stem.toLowerCase().replace(/(^|[\s_\-.(\[])(\S)/g, function (m, a, b) { return a + b.toUpperCase(); });
      } else if (o.caseKind !== "same") out = stem.toLowerCase();
      out = tidyName(out, o);
    } else if (o.mode === "date") {
      var ds = o.dates ? dateStamp(o.dates[i], o.dateFmt) : "";
      if (!ds) return name;
      if (o.dateWhere === "only") out = ds + (o.dateSeq && o.dateSeq[i] > 1 ? "-" + o.dateSeq[i] : "");
      else out = ds + " " + stem;
    } else return name;
    return (out + ext).trim();
  }
  function tidyName(s, o) {
    if (o.latin && typeof o.toLatin === "function") s = String(o.toLatin(s));
    if (o.noAcc) s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC");
    if (o.dash) s = s.replace(/[\s_]+/g, "-").replace(/-{2,}/g, "-").replace(/^-+|-+$/g, "");
    return s;
  }
  // Wall-clock ms (the UTC fields hold the camera's time, as in
  // photos-core.js) → "2026-12-19" ("date") or "2026-12-19_134501"
  // ("datetime"); "" for no date.
  function dateStamp(t, fmt) {
    if (typeof t !== "number" || !isFinite(t) || t <= 0) return "";
    var d = new Date(t);
    var p2 = function (n) { return (n < 10 ? "0" : "") + n; };
    var s = d.getUTCFullYear() + "-" + p2(d.getUTCMonth() + 1) + "-" + p2(d.getUTCDate());
    if (fmt !== "date") s += "_" + p2(d.getUTCHours()) + p2(d.getUTCMinutes()) + p2(d.getUTCSeconds());
    return s;
  }
  // For "only": the place of each item among those of its folder with
  // the same date stamp (1, 2, 3… in list order; 0 = no date).
  function dateSeq(items, dates, fmt) {
    var seen = {};
    return items.map(function (it, i) {
      var ds = dateStamp(dates[i], fmt);
      if (!ds) return 0;
      var k = it.dir + "\n" + ds;
      seen[k] = (seen[k] || 0) + 1;
      return seen[k];
    });
  }
  // Status of each new name: "same" (unchanged), "bad" (empty, "." or
  // "..", or a character badRe forbids, or reserved(dir, name)), "dup"
  // (two items of one folder would get it) or "taken" (an item of the
  // folder that stays as it is has it); otherwise "ok". Names compare
  // without case, so a batch never makes two names Windows can't hold.
  function batchCheck(items, newNames, others, badRe, reserved) {
    var key = function (dir, n) { return dir + "\n" + String(n).toLowerCase(); };
    var stay = {}, count = {};
    Object.keys(others || {}).forEach(function (dir) {
      (others[dir] || []).forEach(function (n) { stay[key(dir, n)] = 1; });
    });
    items.forEach(function (it, i) {
      if (newNames[i] === it.name) stay[key(it.dir, it.name)] = 1;
      else { var k = key(it.dir, newNames[i]); count[k] = (count[k] || 0) + 1; }
    });
    return items.map(function (it, i) {
      var nn = newNames[i];
      if (nn === it.name) return "same";
      if (!nn || nn === "." || nn === ".." || (badRe && badRe.test(nn)) || (reserved && reserved(it.dir, nn))) return "bad";
      var k = key(it.dir, nn);
      if (count[k] > 1) return "dup";
      if (stay[k] && k !== key(it.dir, it.name)) return "taken";
      return "ok";
    });
  }
  // The moves for pairs [from, to] (full paths) in an order where each
  // target is free when its turn comes; a ring (a→b, b→a) goes through
  // a temporary name first. Steps are [from, to]; undoPairs unwinds them.
  function batchSteps(pairs) {
    var low = function (p) { return String(p).toLowerCase(); };
    var busy = {}, todo = [], steps = [], seq = 0;
    (pairs || []).forEach(function (pr) { busy[low(pr[0])] = (busy[low(pr[0])] || 0) + 1; todo.push([pr[0], pr[1]]); });
    while (todo.length) {
      var moved = false;
      for (var i = 0; i < todo.length; i++) {
        var pr = todo[i];
        if (busy[low(pr[1])] && low(pr[1]) !== low(pr[0])) continue;
        steps.push([pr[0], pr[1]]);
        busy[low(pr[0])]--;
        busy[low(pr[1])] = (busy[low(pr[1])] || 0) + 1;
        todo.splice(i, 1);
        i--;
        moved = true;
      }
      if (!moved) {
        var first = todo[0], cut = first[0].lastIndexOf("/");
        var tmp = first[0].slice(0, cut + 1) + ".oros-rename-" + Date.now().toString(36) + "-" + (seq++) + "-" + first[0].slice(cut + 1);
        steps.push([first[0], tmp]);
        busy[low(first[0])]--;
        busy[low(tmp)] = 1;
        first[0] = tmp;
      }
    }
    return steps;
  }

  // ---------- L7 filter ----------
  // Kind of an item by its extension (for the filter's kind list).
  var KINDS = {
    image: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif", "heic", "heif", "svg", "tif", "tiff", "dng", "cr2", "nef", "arw", "raw"],
    audio: ["mp3", "wav", "flac", "ogg", "oga", "opus", "m4a", "aac", "aif", "aiff", "wma", "mid", "midi"],
    video: ["mp4", "mkv", "webm", "mov", "avi", "m4v", "wmv", "mpg", "mpeg", "3gp", "ogv"],
    doc: ["pdf", "txt", "md", "doc", "docx", "odt", "rtf", "xls", "xlsx", "ods", "csv", "ppt", "pptx", "odp", "epub", "html", "htm", "json", "xml", "rpp"],
    archive: ["zip", "7z", "rar", "tar", "gz", "tgz", "bz2", "xz", "zst", "iso"]
  };
  function kindOf(name, isDir) {
    if (isDir) return "folder";
    var ext = extOf(name);
    for (var k in KINDS) if (KINDS[k].indexOf(ext) !== -1) return k;
    return "other";
  }
  // "*.jpg; IMG_*" style patterns, case- and accent-blind: * any run,
  // ? one character; a part without them matches anywhere in the name.
  function globMatch(pattern, name) {
    var parts = String(pattern || "").split(/[;,]/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (!parts.length) return true;
    var n = fold(name);
    return parts.some(function (p) {
      var fp = fold(p);
      if (!/[*?]/.test(fp)) return n.indexOf(fp) !== -1;
      var re = "^" + fp.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[\\s\\S]*").replace(/\?/g, "[\\s\\S]") + "$";
      return new RegExp(re).test(n);
    });
  }
  function filterEntries(entries, f) {
    f = f || {};
    return (entries || []).filter(function (e) {
      if (f.kind && kindOf(e.name, e.dir) !== f.kind) return false;
      return globMatch(f.q, e.disp || e.name) || (e.disp && globMatch(f.q, e.name));
    });
  }

  // ---------- L8 view per folder ----------
  // views: { key: { l: "list"|"grid", f: "name"|"size"|"date", a: bool, t } }.
  // A folder without its own view takes the nearest parent's, then the
  // default. Keys of places ("@recent") never inherit.
  var VIEWS_MAX = 300;
  function viewFor(views, key, def) {
    views = views || {};
    var k = String(key || "");
    while (k) {
      if (views[k]) return { v: views[k], from: k };
      if (k.charAt(0) === "@") break;
      var i = k.lastIndexOf("/");
      if (i <= 0) break;
      k = k.slice(0, i);
    }
    return { v: def, from: "" };
  }
  function viewSet(views, key, v, def, now) {
    var out = {};
    Object.keys(views || {}).forEach(function (k) { out[k] = views[k]; });
    delete out[key];
    var inh = viewFor(out, key, def).v || {};
    var same = inh.l === v.l && inh.f === v.f && inh.a === v.a;
    if (!same) out[key] = { l: v.l, f: v.f, a: v.a, t: now || Date.now() };
    var keys = Object.keys(out);
    if (keys.length > VIEWS_MAX) {
      keys.sort(function (x, y) { return (out[x].t || 0) - (out[y].t || 0); });
      keys.slice(0, keys.length - VIEWS_MAX).forEach(function (k) { delete out[k]; });
    }
    return out;
  }
  // A folder renamed or moved keeps its views (and its subfolders').
  function viewMove(views, from, to) {
    var out = {};
    Object.keys(views || {}).forEach(function (k) {
      if (k === from || k.indexOf(from + "/") === 0) out[to + k.slice(from.length)] = views[k];
      else out[k] = views[k];
    });
    return out;
  }

  // ---------- L9 hidden files ----------
  // Hidden like on Linux (a leading dot, a trailing ~ backup) plus the
  // files Windows and macOS leave in synced folders and orOS's own
  // .oros-lock / .oros-studio-lock files.
  var HIDDEN_NAMES = ["desktop.ini", "thumbs.db", "ehthumbs.db", "$recycle.bin", "system volume information"];
  function isHiddenName(name) {
    name = String(name || "");
    if (!name) return false;
    if (name.charAt(0) === "." || name.charAt(name.length - 1) === "~") return true;
    var low = name.toLowerCase();
    // orOS's own lock files beside a project (Studio, REAPER bridge)
    if (/\.oros-(studio-)?lock$/.test(low)) return true;
    return HIDDEN_NAMES.indexOf(low) !== -1;
  }

  var api = {
    ROOT: ROOT, TRASH: TRASH, TRASH_DAYS: TRASH_DAYS, DAY: DAY,
    baseName: baseName, parentOf: parentOf, isTrashPath: isTrashPath, safePath: safePath,
    uniqueName: uniqueName,
    trashId: trashId, idTime: idTime, trashItemDir: trashItemDir, trashMetaPath: trashMetaPath,
    makeMeta: makeMeta, normMeta: normMeta, trashListing: trashListing, expired: expired,
    restoreParent: restoreParent,
    normFavs: normFavs, mergeFavs: mergeFavs, favIs: favIs, favLive: favLive, favSet: favSet,
    favMove: favMove, favDrop: favDrop,
    normNames: normNames, mergeNames: mergeNames, nameOf: nameOf, nameSet: nameSet, cleanLabel: cleanLabel,
    normExps: normExps, mergeExps: mergeExps, expOf: expOf, expSet: expSet, expMove: expMove, expDue: expDue,
    fold: fold, plainText: plainText, findSnippet: findSnippet, extOf: extOf,
    contentKind: contentKind, looksBinary: looksBinary,
    TEXT_MAX: TEXT_MAX, PDF_MAX: PDF_MAX, PDF_PAGES: PDF_PAGES,
    crc32: crc32, shouldStore: shouldStore, zipNameFor: zipNameFor, zipBuild: zipBuild,
    zipSafePath: zipSafePath, extractPlan: extractPlan,
    thumbKind: thumbKind, THUMB_MAX: THUMB_MAX,
    crumbs: crumbs,
    UNDO_MAX: UNDO_MAX, undoNew: undoNew, undoPush: undoPush, undoTake: undoTake, redoTake: redoTake,
    undoPutBack: undoPutBack, undoPairs: undoPairs,
    batchName: batchName, batchCheck: batchCheck, batchSteps: batchSteps, dateStamp: dateStamp, dateSeq: dateSeq,
    kindOf: kindOf, globMatch: globMatch, filterEntries: filterEntries,
    VIEWS_MAX: VIEWS_MAX, viewFor: viewFor, viewSet: viewSet, viewMove: viewMove,
    isHiddenName: isHiddenName
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OrosFilesCore = api;
})(typeof window !== "undefined" ? window : this);
