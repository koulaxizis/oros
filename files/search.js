// ============================================================
// orOS Files — universal search provider (v1.3.0)
// Loaded by the shell on the first menu search (apps.json
// "search"). Read-only: lists the local disk through the shell's
// window.orosFS (ls only; file contents are never read). One hit
// per file or folder: its name, the folder it is in as text.
// The listing is walked at most every 10 s and capped (depth 12,
// 3,000 entries) so a big disk cannot stall the search. Files'
// Trash (/internal/.trash) and Documents' texts (/internal/.docs) are never listed.
// Opens through the generic deep link: target { path, dir }.
// W5 (Documents, DOCS-1; card 3, Chris 2026-11-15): one more hit per
// document that is not private (files/docs-due.js searchHits): its
// details and the first 300 characters of its text, so the Assistant
// and orOS Gate (both search through this) see the same. The texts
// are read in the background, at most 4 at a time, and kept in memory
// by the time they were read; a search never waits for them.
// Opens the document in Files: target { doc }.
// T3 (TAGS-1; Chris 2026-11-17 «Ναι, μόνο τα ονόματα»): a disk hit
// also carries its tag names ("Tags: …", OrosDocsDue.fileTags), so a
// search for a tag finds its files. Names only; a private document's
// file never gets any.
// CAPTION (CAPTION v1, Chris 2026-11-28): a photo's saved description
// (slice "files-captions", files/captions-core.js) goes into its hit's
// text ("Description: …"), so a search for words in it finds the photo.
// DOCS-ASK E3 (Chris 2026-12-27 «Προχώρα όπως είναι»): passages(ctx,
// q, o) finds the passages of the documents' whole texts that answer a
// question (files/docs-ask.js rank), each with its page, for the
// Assistant's doc_passages (only with Claude) and orOS Gate. Private and
// Sensitive documents are never read for it.
// ============================================================
(function (root) {
  "use strict";
  var ROOT = "/internal";
  // GATE-FIND (Chris 2026-12-07, the book run: two GIFs in a Drive
  // folder were not found): a big disk was cut at 3,000 entries, and the
  // files of orOS Drive folders that are in the cloud only on this device
  // were never listed. Now up to 20,000 entries, the cloud-only files
  // too (orosVault.remoteOnly, names only), walked at most every 30 s.
  var MAX_DEPTH = 12, MAX_ENTRIES = 20000, FRESH_MS = 30000;
  var walked = null, walkedAt = 0, walking = null;

  function walk(fs) {
    var out = [];
    function dir(path, depth) {
      if (depth > MAX_DEPTH || out.length >= MAX_ENTRIES) return Promise.resolve();
      return Promise.resolve(fs.ls(path)).then(function (list) {
        var subs = [];
        (Array.isArray(list) ? list : []).forEach(function (e) {
          if (!e || typeof e.name !== "string" || out.length >= MAX_ENTRIES) return;
          if (path === ROOT && (e.name === ".trash" || e.name === ".docs")) return;   // Files' Trash and Documents' text stay out

          var p = path + "/" + e.name;
          out.push({ path: p, name: e.name, dir: !!e.dir, parent: path });
          if (e.dir) subs.push(p);
        });
        return subs.reduce(function (chain, p) {
          return chain.then(function () { return dir(p, depth + 1); });
        }, Promise.resolve());
      }, function () {});
    }
    return dir(ROOT, 0).then(function () {
      var V = null;
      try { V = root.orosVault || (root.parent && root.parent !== root ? root.parent.orosVault : null); } catch (e) { V = null; }
      var od = [];
      try { od = V && typeof V.remoteOnly === "function" ? V.remoteOnly(ROOT) || [] : []; } catch (e) { od = []; }
      if (!od.length) return out;
      var seen = Object.create(null);
      out.forEach(function (e) { seen[e.path] = 1; });
      od.forEach(function (e) {
        var p = e && typeof e.path === "string" ? e.path : "";
        if (!p || seen[p] || p.indexOf(ROOT + "/") !== 0 || out.length >= MAX_ENTRIES) return;
        var i = p.lastIndexOf("/"), name = p.slice(i + 1);
        if (!name || name.charAt(0) === ".") return;
        // its folders too, once (a folder that holds only cloud files)
        var parent = p.slice(0, i), up = [];
        while (parent.length > ROOT.length && !seen[parent]) { up.unshift(parent); seen[parent] = 1; parent = parent.slice(0, parent.lastIndexOf("/")); }
        up.forEach(function (d) { var j = d.lastIndexOf("/"); out.push({ path: d, name: d.slice(j + 1), dir: true, parent: d.slice(0, j) }); });
        seen[p] = 1;
        out.push({ path: p, name: name, dir: false, parent: p.slice(0, i), cloud: true });
      });
      return out;
    });
  }

  function listing(fs) {
    if (walked && Date.now() - walkedAt < FRESH_MS) return Promise.resolve(walked);
    if (!walking) {
      walking = walk(fs).then(function (l) {
        walked = l; walkedAt = Date.now(); walking = null; return l;
      }, function () { walking = null; return walked || []; });
    }
    return walking;
  }

  // ---------- W5: Documents ----------
  var TEXT_DIR = ROOT + "/.docs/text", READ_MAX = 2000, WALK_WAIT = 800;
  var snips = {}, warming = false;      // id → { at, s }
  function txAt(d) { return d && d.x && d.x.tx && typeof d.x.tx.at === "number" ? d.x.tx.at : 0; }
  function warm(fs, D, raw) {
    if (warming || !fs || typeof fs.readText !== "function") return;
    var live = D.docs(raw), want = live.filter(function (d) {
      var at = txAt(d);
      return at && !D.isPrivate(raw, d) && !(D.isSensitive && D.isSensitive(d)) && (!snips[d.id] || snips[d.id].at !== at);
    });
    var keep = {};
    live.forEach(function (d) { if (snips[d.id]) keep[d.id] = snips[d.id]; });
    snips = keep;
    if (!want.length) return;
    warming = true;
    var i = 0;
    function next() {
      if (i >= want.length) return Promise.resolve();
      var d = want[i++], at = txAt(d);
      return Promise.resolve(fs.readText(TEXT_DIR + "/" + d.id + ".txt")).then(function (t) {
        snips[d.id] = { at: at, s: D.snippet(String(t || "").slice(0, READ_MAX)) };
      }, function () { snips[d.id] = { at: at, s: "" }; }).then(next);
    }
    Promise.all([next(), next(), next(), next()]).then(function () { warming = false; }, function () { warming = false; });
  }
  function docHits(ctx, fs) {
    var D = root.OrosDocsDue, raw = D ? ctx.readJSON(D.KEY) : null;
    if (!D || typeof D.searchHits !== "function" || !raw) return [];
    warm(fs, D, raw);
    return D.searchHits(raw, ctx.code || ctx.lang, function (id) { return snips[id] ? snips[id].s : ""; });
  }

  // ---------- DOCS-ASK E3: passages of the whole texts ----------
  // Whole texts are kept in memory by the time they were read, at most
  // FULL_KEEP characters in all (the newest documents first).
  var FULL_DOCS = 400, FULL_KEEP = 8000000, ASK_SRC = "files/docs-ask.js";
  var full = {}, askLoading = null;
  function askModule(v) {
    if (root.OrosDocsAsk) return Promise.resolve(root.OrosDocsAsk);
    if (typeof module !== "undefined" && module.exports && typeof require === "function") {
      try { return Promise.resolve(require("./docs-ask.js")); } catch (e) { return Promise.resolve(null); }
    }
    if (!root.document) return Promise.resolve(null);
    if (!askLoading) askLoading = new Promise(function (resolve) {
      var sc = root.document.createElement("script");
      sc.src = ASK_SRC + (v ? "?v=" + encodeURIComponent(v) : "");
      sc.async = true;
      sc.onload = sc.onerror = function () { askLoading = null; resolve(root.OrosDocsAsk || null); };
      setTimeout(function () { resolve(root.OrosDocsAsk || null); }, 8000);
      root.document.head.appendChild(sc);
    });
    return askLoading;
  }
  // ctx { readJSON, lang, code, v }, q the question, o { n, perDoc }
  // → Promise [{ id, title, path, pg, s, n }] (n: the rank, from 1).
  function passages(ctx, q, o) {
    var fs = root.orosFS, D = root.OrosDocsDue;
    q = String(q == null ? "" : q).replace(/\s+/g, " ").trim().slice(0, 500);
    if (!q || !D || !fs || typeof fs.readText !== "function") return Promise.resolve([]);
    var raw = ctx && typeof ctx.readJSON === "function" ? ctx.readJSON(D.KEY) : null;
    if (!raw) return Promise.resolve([]);
    var lang = ctx.code || ctx.lang;
    var live = D.docs(raw).filter(function (d) {
      return txAt(d) && !D.isPrivate(raw, d) && !(D.isSensitive && D.isSensitive(d));
    }).sort(function (a, b) { return (Number(b.m) || 0) - (Number(a.m) || 0); }).slice(0, FULL_DOCS);
    if (!live.length) return Promise.resolve([]);
    return askModule(ctx.v).then(function (A) {
      if (!A) return [];
      var keep = {}, used = 0, i = 0;
      function next() {
        if (i >= live.length) return Promise.resolve();
        var d = live[i++], at = txAt(d);
        if (full[d.id] && full[d.id].at === at) return Promise.resolve().then(next);
        return Promise.resolve(fs.readText(TEXT_DIR + "/" + d.id + ".txt")).then(function (t) {
          full[d.id] = { at: at, t: String(t || "") };
        }, function () { full[d.id] = { at: at, t: "" }; }).then(next);
      }
      return Promise.all([next(), next(), next(), next()]).then(function () {
        var list = live.map(function (d) {
          var f = full[d.id], t = f ? f.t : "";
          if (used + t.length <= FULL_KEEP) { keep[d.id] = f; used += t.length; }
          return { id: d.id, title: D.nameOf(raw, d, lang), text: t, ai: true, path: typeof d.p === "string" ? d.p : "" };
        });
        full = keep;
        var by = {};
        list.forEach(function (x) { by[x.id] = x; });
        var hits = A.rank(q, list, { n: o && o.n > 0 ? Math.min(o.n, 12) : 8, perDoc: o && o.perDoc > 0 ? Math.min(o.perDoc, 4) : 3 });
        return hits.map(function (h, k) {
          return { id: h.id, title: h.title, path: by[h.id] ? by[h.id].path : "", pg: h.pg, s: h.s, n: k + 1 };
        });
      });
    });
  }

  // path → saved description (live rows only, newest per path).
  var CAP_WORD = { en: "Description", el: "Περιγραφή" };   // i18n-inline-ok: the shell's search provider has no app string table (like OrosDocsDue.tagsWord)
  function captions(raw) {
    var out = Object.create(null), at = Object.create(null);
    var items = raw && Array.isArray(raw.items) ? raw.items : [];
    items.forEach(function (r) {
      if (!r || typeof r.d !== "string" || !r.d || typeof r.p !== "string" || !r.p) return;
      var m = typeof r.m === "number" ? r.m : 0;
      if (!(r.p in at) || m > at[r.p]) { out[r.p] = r.d.slice(0, 600); at[r.p] = m; }
    });
    return out;
  }

  var PROVIDER = {
    id: "files",
    keys: ["oros-files-docs", "oros-files-tags", "oros-files-captions"],
    passages: passages,
    search: function (ctx) {
      var fs = root.orosFS, docs = [];
      try { docs = docHits(ctx, fs); } catch (e) { docs = []; }
      // Every item, no query (the Assistant's label filter, orOS Gate's
      // copy for when orOS is closed): the documents only, at once.
      if (!fs || typeof fs.ls !== "function" || !ctx.words || !ctx.words.length) return docs;
      // A big disk's first walk may outlast the search: the documents
      // are answered anyway (search.js skips a provider after 1 s).
      var slow = new Promise(function (r) { setTimeout(function () { r(null); }, WALK_WAIT); });
      return Promise.race([listing(fs), slow]).then(function (l) {
        if (!l) return docs;
        var tg = {}, word = "Tags";
        try {
          var D = root.OrosDocsDue;
          if (D && typeof D.fileTags === "function") {
            tg = D.fileTags(ctx.readJSON("oros-files-tags"), ctx.readJSON(D.KEY), ctx.code || ctx.lang) || {};
            word = D.tagsWord ? D.tagsWord(ctx.code || ctx.lang) : word;
          }
        } catch (e) { tg = {}; }
        var caps = captions(ctx.readJSON("oros-files-captions")), capWord = CAP_WORD[ctx.code || ctx.lang] || CAP_WORD.en;
        return docs.concat(l.map(function (e) {
          var where = e.parent === ROOT ? "/" : e.parent.slice(ROOT.length);
          var names = Object.prototype.hasOwnProperty.call(tg, e.path) ? tg[e.path] : null;
          var text = names && names.length ? where + "\n" + word + ": " + names.join(", ") : where;
          if (!e.dir && caps[e.path]) text += "\n" + capWord + ": " + caps[e.path];
          return {
            id: e.path,
            title: e.name + (e.dir ? "/" : ""),
            text: text,
            target: { path: e.path, dir: e.dir }
          };
        }));
      });
    }
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = PROVIDER;
    module.exports._walk = walk;
    module.exports._reset = function () { snips = {}; full = {}; warming = false; walked = null; walkedAt = 0; walking = null; };
  }
  if (root && root.document) {
    var list = root.orosSearchProviders = root.orosSearchProviders || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === PROVIDER.id) return;
    list.push(PROVIDER);
  }
})(typeof window !== "undefined" ? window : globalThis);
