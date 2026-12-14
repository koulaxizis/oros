// ============================================================
// orOS Layout — output profiles (v1.0.0, LY-OUT, wave L7 E1)
// One document, every edition: a profile says which pages go out,
// in which form (print PDF, e-book PDF, later EPUB) and with which
// ISBN of the book's Publishing title. Stored in the document as
// setup.ext.out = { v: 1, list: [profile] } (R39) only once the
// person changes them; until then defaults() stands in.
//   profile = { id "op-…", n (name ≤ 60), k "print" | "ebook" | "epub",
//               (epub: nf 1 no fonts inside, npl 1 no page-list,
//               fx 1 fixed layout with live text, 2 fixed layout of
//               page pictures; E3),
//               fmt (a Publishing format id, "" = none),
//               blank 0|1 (leave out empty pages), toc 0|1 (leave out
//               the contents pages), drop [page id] (≤ 2000),
//               cover (a Layout Book cover document id, "" = none;
//               e-book only: its front panel is the first page; any
//               other Layout document: its first page, L2),
//               back (e-book PDF only, L2 2026-12-08: a Layout
//               document id whose back panel, or last page, ends the book),
//               bleed, marks, spreads 0|1 (print only), q "print" |
//               "screen" (picture resolution), jq 40-100 (JPEG
//               quality; none = the kind's own), ppi 72-600 (the
//               pictures' resolution; none = q's) }
// Also here (pure, Node-tested):
//   - lang(doc, pub): the book's language (setup.ext.lang, else the
//     Publishing title's when it is a language code) for /Lang and,
//     later, xml:lang;
//   - level(doc, psId): a paragraph style's heading level 0-3
//     (ps.ext.lvl, inherited; else a guess: Heading 1-3 as named, parts
//     1, chapter titles 2);
//   - headings(doc, L): the headings in reading order with their page;
//   - tocLinks(doc, L, heads): the contents lines and the page each one
//     names (e-book PDF links);
//   - edition(doc, prof, pub): a copy of the document for the profile:
//     the other formats' ISBNs (as written, hyphens kept) and the
//     fields {isbn} {price} become this format's;
//   - pagesFor(doc, prof): the page ids that go out.
// Exposes LY_OUT (browser) or module.exports (Node tests).
// ============================================================
(function (root) {
  "use strict";

  var M;
  if (typeof module !== "undefined" && module.exports) M = require("../designkit/model.js");
  else M = root.orosDK.model;

  var KINDS = ["print", "ebook", "epub"], MAX = 8, MAX_DROP = 2000;
  var ID_RE = /^[a-z][a-z0-9-]{0,39}$/;
  var LANG_RE = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|\d{3}))?$/;
  // The languages the setup lists first (any BCP 47 code is kept).
  var LANGS = ["el", "en", "de", "fr", "it", "es", "pt", "nl", "ru", "tr", "bg", "ro", "sq", "sr", "uk", "pl", "la", "grc"];

  function bit(v) { return v ? 1 : 0; }
  function str(v, n) { return typeof v === "string" ? v.replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, n) : ""; }

  function normOne(p, used) {
    if (!p || typeof p !== "object" || !ID_RE.test(p.id || "") || used[p.id]) return null;
    used[p.id] = 1;
    var k = KINDS.indexOf(p.k) >= 0 ? p.k : "print";
    var o = { id: p.id, n: str(p.n, 60), k: k, fmt: /^[A-Za-z0-9_-]{1,64}$/.test(p.fmt || "") ? p.fmt : "",
              blank: bit(p.blank), toc: bit(p.toc), q: p.q === "screen" ? "screen" : "print" };
    var drop = [], seen = {};
    (Array.isArray(p.drop) ? p.drop : []).forEach(function (id) {
      if (typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id) && !seen[id] && drop.length < MAX_DROP) { seen[id] = 1; drop.push(id); }
    });
    if (drop.length) o.drop = drop.sort();
    // LY-JPEG (Chris 2026-12-07): JPEG quality and resolution of the pictures
    var jq = Math.round(Number(p.jq)), pp = Math.round(Number(p.ppi));
    if (jq >= 40 && jq <= 100) o.jq = jq;
    if (pp >= 72 && pp <= 600) o.ppi = pp;
    if (k === "print") { o.bleed = bit(p.bleed); o.marks = bit(p.marks); o.spreads = bit(p.spreads); }
    else {
      if (typeof p.cover === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(p.cover)) o.cover = p.cover;
      if (k === "ebook" && typeof p.back === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(p.back)) o.back = p.back;
    }
    // EPUB (E2): nf 1 = no fonts inside (the reader's own), npl 1 = no
    // print page numbers (page-list)
    if (k === "epub") { if (p.nf) o.nf = 1; if (p.npl) o.npl = 1; if (p.fx === 1 || p.fx === 2) o.fx = p.fx; }
    // LY-ECERT (inbox chat-20261212-6): who checked the EPUB's
    // accessibility (an Ace by DAISY pass or the owner's own check); only
    // with it does the EPUB claim EPUB Accessibility 1.1 WCAG 2 AA
    if (k === "epub" && typeof p.cert === "string") { var ce = p.cert.replace(/[\u0000-\u001f\u007f<>&"]/g, "").replace(/\s+/g, " ").trim().slice(0, 120); if (ce) o.cert = ce; }
    return o;
  }
  // The stored list, cleaned (unknown kinds become print, ≤ 8, unique
  // ids); null when nothing usable is stored.
  function norm(v) {
    if (!v || typeof v !== "object" || !Array.isArray(v.list)) return null;
    var used = {}, list = [];
    v.list.forEach(function (p) { var o = list.length < MAX && normOne(p, used); if (o) list.push(o); });
    return list.length ? { v: 1, list: list } : null;
  }

  // What a document starts with: the printer's PDF, the e-book PDF and
  // the EPUB (E2: the contents pages become its nav). LY-EDEF (Chris
  // 2026-12-07, book run): the e-book PDF keeps the empty pages, so its
  // page numbers are the printed book's; an illustrated book (pictures
  // over most of at least a third of its pages) gets a fixed-layout
  // EPUB with its empty pages, as its pages are designed, never text
  // run on without its pictures and shapes.
  function defaults(doc) {
    var pics = illustrated(doc);
    var epub = { id: "op-epub", n: "", k: "epub", fmt: "", blank: pics ? 0 : 1, toc: 1, q: "screen" };
    if (pics) epub.fx = 1;
    return [
      { id: "op-print", n: "", k: "print", fmt: "", blank: 0, toc: 0, q: "print", bleed: 1, marks: 0, spreads: 0 },
      { id: "op-ebook", n: "", k: "ebook", fmt: "", blank: 0, toc: 0, q: "screen" },
      epub
    ];
  }
  // at least a third of the pages carry a picture over half the page or more
  function illustrated(doc) {
    if (!doc || !Array.isArray(doc.pages) || !Array.isArray(doc.items)) return false;
    var order = M.pagesInOrder(doc), big = {};
    if (!order.length) return false;
    order.forEach(function (pg) {
      var sz = M.pageSize(doc, pg), area = sz.w * sz.h;
      if (doc.items.some(function (it) { return it.pg === pg.id && it.t === "img" && it.a && it.w * it.h >= area * 0.5; })) big[pg.id] = 1;
    });
    return Object.keys(big).length * 3 >= order.length;
  }
  function stored(doc) { return norm(doc && doc.setup && doc.setup.ext && doc.setup.ext.out); }
  function list(doc) { var s = stored(doc); return s ? s.list : defaults(doc); }
  // LY-LIST (Chris 2026-12-07): what the documents' list (the index
  // entry, app_summary layout) keeps of a document: cover or not, its
  // own editions (name, kind) and the Book cover documents they use.
  function info(doc) {
    var x = doc && doc.setup && doc.setup.ext ? doc.setup.ext : {}, s = doc && doc.setup ? stored(doc) : null;
    var o = { k: x.cover ? "cover" : "doc" }, cov = [];
    if (s && s.list.length) o.eds = s.list.map(function (p) {
      if (p.cover && cov.indexOf(p.cover) < 0) cov.push(p.cover);
      if (p.back && cov.indexOf(p.back) < 0) cov.push(p.back);
      return { n: p.n || "", k: p.k };
    });
    if (cov.length) o.cov = cov;
    // LY-FOLD (Chris 2026-12-07 «Φάκελοι μαζί με σετ»): its folder and
    // what joins it to other documents of the same book
    var f = folderOf(doc);
    if (f) o.f = f;
    if (x.alt && typeof x.alt === "object" && typeof x.alt.src === "string" && x.alt.src) o.a = x.alt.src.slice(0, 64);
    if (x.bk && typeof x.bk === "object" && typeof x.bk.id === "string") { o.b = x.bk.id.slice(0, 40); if (typeof x.bk.name === "string" && x.bk.name) o.bn = str(x.bk.name, 120); }
    if (typeof x.pub === "string" && x.pub) o.p = x.pub.slice(0, 64);
    // LY-FOLDER: the folder file it was opened from (Home's library)
    if (typeof x.src === "string" && x.src) { o.src = x.src.slice(0, 1000); if (Number(x.srcm)) o.srcm = Number(x.srcm); }
    // LY-HSOLO (inbox chat-20261212-5): a house style stands alone, never
    // in the set of the book it was learnt from
    if (x.house && typeof x.house === "object" && Array.isArray(x.house.rules)) { o.solo = 1; delete o.p; delete o.b; delete o.bn; delete o.a; }
    else if (x.set === "-") o.solo = 1;
    else if (typeof x.set === "string" && x.set && x.set !== (doc && doc.id)) o.s = x.set.slice(0, 64);
    // Chris 2026-12-08: the set's own name, given on Layout's home
    if (typeof x.setn === "string" && x.setn) o.sn = str(x.setn, 120);
    return o;
  }
  // ---------- Folders and sets on Layout's home (LY-FOLD) ----------
  // A document's folder is setup.ext.fold, "Name" or "Name/Sub" (at most
  // 3 levels of 60 characters); "" = the top. It travels with the
  // document, so sync merges it like any change to it. A set is the
  // documents of one book, joined by: an edition's Book cover, an
  // alternate layout's original, a Book (More › Book…), the same
  // Publishing title, or by hand (setup.ext.set = another member's id,
  // "Add to a set…"). A set shows where its main document is.
  var FOLD_LEVELS = 3, FOLD_LEN = 60;
  function normFolder(v) {
    if (typeof v !== "string") return "";
    var parts = v.split("/").map(function (x) { return str(x, FOLD_LEN).replace(/\s+/g, " "); }).filter(function (x) { return x && x !== "." && x !== ".."; });
    return parts.slice(0, FOLD_LEVELS).join("/");
  }
  function folderOf(doc) { return normFolder(doc && doc.setup && doc.setup.ext && doc.setup.ext.fold); }
  // Writes the folder into setup (a copy of setup.ext); "" removes it.
  function setFolder(setup, v) {
    var ext = Object.assign({}, setup.ext || {}), f = normFolder(v);
    if (f) ext.fold = f; else delete ext.fold;
    if (Object.keys(ext).length) setup.ext = ext; else delete setup.ext;
    return setup;
  }
  // Joins a document to a set by hand: setup.ext.set = id ("" = leaves
  // the set it was put in; "-" = stands alone: no set by its name or folder).
  function setSet(setup, id) {
    var ext = Object.assign({}, setup.ext || {});
    if (typeof id === "string" && /^([A-Za-z0-9_][A-Za-z0-9_-]{0,63}|-)$/.test(id)) ext.set = id; else delete ext.set;
    if (Object.keys(ext).length) setup.ext = ext; else delete setup.ext;
    return setup;
  }
  // The set's own name (Chris 2026-12-08: a quick rename of each set): kept on every member, so it stays whichever is the main
  // document; "" = the book's name again.
  function setName(setup, v) {
    var ext = Object.assign({}, setup.ext || {}), n = str(typeof v === "string" ? v : "", 120).replace(/\s+/g, " ");
    if (n) ext.setn = n; else delete ext.setn;
    if (Object.keys(ext).length) setup.ext = ext; else delete setup.ext;
    return setup;
  }
  // Chris 2026-12-08 («ένα βιβλίο και όλα του τα επιμέρους στοιχεία»):
  // documents named "<book> · <part>" (or " - ", " – ", " — ", " | ",
  // ": ", " (") are one set too, and the part's words say its role.
  // Names are compared without case or accents.
  // i18n-inline-ok: words of document names, data
  var W_COVER = ["εξωφυλλ", "οπισθοφυλλ", "αναπτυγμ", "ραχη", "cover", "spread", "jacket", "back", "umschlag", "ruckseite"];
  // i18n-inline-ok: words of document names, data
  var W_EBOOK = ["ebook", "e-book", "ψηφιακ", "digital", "epub", "kindle", "web"];
  // i18n-inline-ok: words of document names, data
  var W_BODY = ["σωμα", "βιβλιο", "κειμενο", "body", "book", "interior", "text", "inhalt", "buchblock"];
  // i18n-inline-ok: names new documents get, data
  var NO_STEM = ["untitled", "χωρις τιτλο", "unbenannt", "new document", "νεο εγγραφο", "neues dokument"];
  var SEPS = [" \u00b7 ", " - ", " \u2013 ", " \u2014 ", " | ", ": ", " ("];
  function flat(v) { return String(v || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim(); }
  // → { stem, rest } as written (rest "" when the name has no part)
  function nameParts(name) {
    var n = String(name || "").replace(/\s+/g, " ").trim(), at = -1, len = 0;
    SEPS.forEach(function (sp) { var i = n.indexOf(sp); if (i > 0 && (at < 0 || i < at)) { at = i; len = sp.length; } });
    if (at < 0) return { stem: n, rest: "" };
    return { stem: n.slice(0, at).trim(), rest: n.slice(at + len).replace(/\)\s*$/, "").trim() };
  }
  // LY-SETNAME (Chris 2026-12-12, the home grouped every "BODY" and every
  // "COVER" of different books together): a name made only of part words
  // names no book, so it joins nothing by name.
  // i18n-inline-ok: words of document names, data
  var W_PART = ["booklet", "φυλλαδ", "ενθετ", "insert", "inlay", "front", "inner", "εσωτερ", "print", "final", "bleed", "with", "and", "και", "με", "the", "to", "του", "για", "pdf", "v", "x", "e"];
  function partOnly(text) {
    var ws = flat(text).split(/[^0-9a-z\u0370-\u03ff]+/).filter(Boolean), all = W_COVER.concat(W_EBOOK, W_BODY, W_PART);
    return ws.length > 0 && ws.every(function (w) { return /^\d+$/.test(w) || all.some(function (p) { return w.indexOf(p.replace(/-/g, "")) === 0 || (p.length > 2 && w.indexOf(p) === 0); }); });
  }
  function stemKey(name) {
    var k = flat(nameParts(name).stem).replace(/[\s.,;:!?'"\u00ab\u00bb\u201c\u201d-]+$/, "");
    return k.length >= 3 && NO_STEM.indexOf(k) < 0 && !/^(untitled|χωρις τιτλο|unbenannt)( \d+)?$/.test(k) && !partOnly(k) ? k : "";
  }
  // LY-SETNAME: the name a rebuilt print PDF's document gets. A file named
  // only by its part ("BODY.pdf", "Σώμα.pdf") takes its book from its folder,
  // "<Author> - <Title>" → "<Title> · BODY", so the parts of one book are a set.
  function docNameFor(path) {
    var p = String(path || "").replace(/\\/g, "/"), base = p.slice(p.lastIndexOf("/") + 1).replace(/\.[a-z0-9]{2,5}$/i, "").trim();
    if (!base || !partOnly(base)) return "";
    var dir = p.slice(0, Math.max(0, p.lastIndexOf("/"))), folder = dir.slice(dir.lastIndexOf("/") + 1).replace(/\s+/g, " ").trim();
    var cut = folder.lastIndexOf(" - "), title = (cut > 0 ? folder.slice(cut + 3) : folder).trim();
    if (!title || partOnly(title) || title.length < 3) return "";
    return (title + " \u00b7 " + base).slice(0, 120);
  }
  function hasWord(text, words) { var f = flat(text); return words.some(function (w) { return f.indexOf(w) >= 0; }); }
  // entries [{ id, name, pages, m, setup { w, h }, ly (info) }] → [{ name, main, folder,
  // docs [{ id, role "body" | "cover" | "alternate" }] }] (two or more
  // documents each), the newest first. P2 (Chris 2026-12-08 «Και σετ ανά
  // φάκελο»): the documents of one folder are one set too, unless
  // opts.folder is false (the links of their own, for a move). A
  // document that left its set ("-") joins none by name or folder.
  function groups(entries, opts) {
    var byFolder = !(opts && opts.folder === false);
    var list = (entries || []).filter(function (e) { return e && typeof e.id === "string"; }), byId = {}, up = {};
    list.forEach(function (e) { byId[e.id] = e; up[e.id] = e.id; });
    function root(id) { while (up[id] !== id) { up[id] = up[up[id]]; id = up[id]; } return id; }
    function join(a, b) { if (byId[a] && byId[b]) { var x = root(a), y = root(b); if (x !== y) up[x] = y; } }
    var byKey = {};
    list.forEach(function (e) {
      var ly = e.ly || {}, keys = { b: ly.b, p: ly.p };
      if (!ly.solo) { keys.n = stemKey(e.name); if (byFolder) keys.f = ly.f; }
      (ly.cov || []).forEach(function (c) { join(e.id, c); });
      if (ly.a) join(e.id, ly.a);
      if (ly.s) join(e.id, ly.s);
      Object.keys(keys).forEach(function (k) { if (keys[k]) { var key = k + ":" + keys[k]; if (byKey[key]) join(e.id, byKey[key]); else byKey[key] = e.id; } });
    });
    var sets = {};
    list.forEach(function (e) { var r = root(e.id); (sets[r] = sets[r] || []).push(e); });
    // a cover: a Book cover, a wide document of one or two pages (a spread
    // made by hand) or one its name calls a cover; an e-book by its name
    // or an alternate layout; the rest is the body
    function part(e) { var np = nameParts(e.name); return np.rest || np.stem; }
    function role(e) {
      var ly = e.ly || {}, u = e.setup || {}, w = part(e);
      if (ly.k === "cover" || (u.w > u.h * 1.2 && (e.pages || 0) <= 2) || hasWord(w, W_COVER)) return "cover";
      return ly.a || hasWord(w, W_EBOOK) ? "alternate" : "body";
    }
    function rank(e) { var r = role(e); return r === "body" ? (hasWord(part(e), W_BODY) ? 0 : 1) : r === "alternate" ? 2 : 3; }
    function when(e) { return typeof e.m === "number" ? e.m : 0; }
    return Object.keys(sets).filter(function (k) { return sets[k].length > 1; }).map(function (k) {
      // the main document: a body (one its name calls the body first), one
      // with editions, the most pages
      var g = sets[k].slice().sort(function (a, b) {
        return rank(a) - rank(b) || ((b.ly && b.ly.eds ? 1 : 0) - (a.ly && a.ly.eds ? 1 : 0)) || (b.pages || 0) - (a.pages || 0) || (a.id < b.id ? -1 : 1);
      });
      var main = g[0], bn = g.map(function (e) { return e.ly && e.ly.bn; }).filter(Boolean)[0];
      // its name: the one given on the home (the newest), a Book's, the
      // book's name the documents share, the main document's
      var own = g.filter(function (e) { return e.ly && e.ly.sn; }).sort(function (a, b) { return when(b) - when(a); })[0];
      var stems = {}, stem = "";
      g.forEach(function (e) { var s = stemKey(e.name); if (s) stems[s] = (stems[s] || 0) + 1; });
      Object.keys(stems).forEach(function (s) { if (stems[s] > 1 && (!stem || stems[s] > stems[stem])) stem = s; });
      var stemName = stem ? nameParts(g.filter(function (e) { return stemKey(e.name) === stem; }).sort(function (a, b) { return rank(a) - rank(b); })[0].name).stem : "";
      return { name: (own && own.ly.sn) || bn || stemName || main.name || "", own: own ? 1 : 0, main: main.id, folder: (main.ly && main.ly.f) || "", m: Math.max.apply(null, g.map(when)),
               docs: g.map(function (e) { return { id: e.id, role: role(e) }; }) };
    }).sort(function (a, b) { return b.m - a.m || (a.main < b.main ? -1 : 1); });
  }
  // Writes the list into setup (a copy of setup.ext); [] / null removes it.
  function save(setup, profiles) {
    var ext = Object.assign({}, setup.ext || {});
    var n = norm({ v: 1, list: profiles || [] });
    if (n) ext.out = n; else delete ext.out;
    if (Object.keys(ext).length) setup.ext = ext; else delete setup.ext;
    return setup;
  }
  function newId(profiles) {
    var n = 1, ids = {};
    (profiles || []).forEach(function (p) { ids[p.id] = 1; });
    while (ids["op-" + n]) n++;
    return "op-" + n;
  }

  // ---------- language ----------
  function okLang(v) { return typeof v === "string" && LANG_RE.test(v) ? v : ""; }
  function lang(doc, pub) {
    var x = doc && doc.setup && doc.setup.ext;
    var own = okLang(x && x.lang);
    if (own) return own;
    var pl = pub && typeof pub.lang === "string" ? pub.lang.trim() : "";
    if (okLang(pl)) return pl;
    var low = pl.toLowerCase();
    // i18n-inline-ok: language names a Publishing title may carry, data
    var NAMES = { "ελληνικά": "el", "greek": "el", "english": "en", "αγγλικά": "en", "deutsch": "de", "german": "de", "γερμανικά": "de",
                  "français": "fr", "french": "fr", "γαλλικά": "fr", "italiano": "it", "italian": "it", "ιταλικά": "it", "español": "es", "spanish": "es", "ισπανικά": "es" };
    return NAMES[low] || (okLang(low) ? low : "");
  }

  // ---------- headings ----------
  function psChain(doc, id) {
    var out = [], seen = {}, cur = M.find(doc.pstyles, id);
    while (cur && !seen[cur.id] && out.length < 16) { seen[cur.id] = 1; out.push(cur); cur = cur.base ? M.find(doc.pstyles, cur.base) : null; }
    return out;
  }
  function own(doc, id, key) {
    var ch = psChain(doc, id);
    for (var i = 0; i < ch.length; i++) if (ch[i].ext && ch[i].ext[key] !== undefined) return ch[i].ext[key];
    return undefined;
  }
  // The level a style asks for (0-3), or undefined when it says nothing.
  function setLevel(doc, id) {
    var v = own(doc, id, "lvl");
    if (v === undefined) return undefined;
    v = Math.floor(Number(v));
    return isFinite(v) ? Math.max(0, Math.min(3, v)) : 0;
  }
  // A guess for a style that says nothing: the house style's parts are
  // 1, its chapter titles (and every style whose titles a running head
  // shows, LY-RH) 2.
  function guessLevel(doc, id) {
    var x = doc.setup && doc.setup.ext, wmap = x && x.wmap, roles = (x && x.house && x.house.roles) || {};
    if (id === "ps-hspart") return 1;
    var seed = /^ps-h([1-3])$/.exec(id);   // the starter styles Heading 1-3
    if (seed) return +seed[1];
    if (id === "ps-hsopen") return 2;
    if ((wmap && wmap.title === id) || roles.title === id) return 2;
    if (own(doc, id, "sec")) return 2;
    return 0;
  }
  function level(doc, id) {
    var v = setLevel(doc, id);
    return v === undefined ? guessLevel(doc, id) : v;
  }

  function paraText(para) {
    return (para.runs || []).map(function (r) { return typeof r.t === "string" && !(r.ext && r.ext.del) ? r.t : ""; }).join("").replace(/\s+/g, " ").trim();
  }
  // LY-BCOUT (inbox chat-20261212-3): the ISBN barcodes of a document,
  // which an EPUB and a tagged PDF leave out (the ISBN is in the
  // metadata and on the copyright page): the bars Layout drew (ext.bc)
  // with their group or the white box around them and its digits, and
  // in a rebuilt PDF a picture of bars with a frame of its digits (13
  // digits, or 13 + a 5-digit price code, "ISBN" in front or not) just
  // above, below or over it. → { item id: 1 }
  var BC_DIGITS = /^(isbn[\s:]*)?[\d\s\u2010\u2011\u2013>-]+$/i;
  function barcodeItems(doc) {
    var out = {}, items = (doc && doc.items) || [];
    var near = function (a, b, g) { return a.x < b.x + b.w + g && b.x < a.x + a.w + g && a.y < b.y + b.h + g && b.y < a.y + a.h + g; };
    var inside = function (a, b) { return a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.w <= b.x + b.w + 0.5 && a.y + a.h <= b.y + b.h + 0.5; };
    items.forEach(function (bars) {
      if (!bars.ext || !bars.ext.bc) return;
      out[bars.id] = 1;
      var on = items.filter(function (it) { return it.pg === bars.pg; });
      if (bars.grp) on.forEach(function (it) { if (it.grp === bars.grp) out[it.id] = 1; });
      var box = on.filter(function (it) { return it.t === "rect" && !it.rot && inside(bars, it); }).sort(function (a, b) { return a.w * a.h - b.w * b.h; })[0];
      if (box) on.forEach(function (it) { if (it === box || ((it.t === "text" || it.t === "path") && inside(it, box))) out[it.id] = 1; });
    });
    var digitsOf = function (it) {
      var st = it.t === "text" && it.story ? M.story(doc, it.story) : null;
      if (!st || items.filter(function (x) { return x.story === it.story; }).length !== 1) return "";
      var t = st.paras.map(paraText).join(" ").trim();
      if (!t || t.length > 40 || !BC_DIGITS.test(t)) return "";
      var n = t.replace(/\D/g, "").length;
      return n === 13 || n === 18 ? t : "";
    };
    items.forEach(function (tf) {
      if (out[tf.id] || !digitsOf(tf)) return;
      var pic = items.filter(function (it) { return it.pg === tf.pg && it.t === "img" && !it.hide && it.w > it.h * 1.1 && it.h < 150 && near(it, tf, 14); })[0];
      if (pic) { out[tf.id] = 1; out[pic.id] = 1; }
    });
    return out;
  }
  // Page text frames in reading order: by page, then top to bottom,
  // then left to right.
  function framesInOrder(doc, L) {
    var order = M.pagesInOrder(doc), out = [];
    order.forEach(function (p, pi) {
      M.itemsOn(doc, p.id).filter(function (it) { return it.t === "text" && !it.hide && L.frames[it.id]; })
        .sort(function (a, b) { return a.y - b.y || a.x - b.x || M.cmpStr(a.id, b.id); })
        .forEach(function (it) { out.push({ it: it, pg: p.id, pi: pi }); });
    });
    return out;
  }
  // [{ t, lvl, pg (page id), pi (page index), item, y }]: the first line
  // of every paragraph whose style is a heading (a paragraph seen once).
  function headings(doc, L) {
    var out = [], seen = {}, lv = {};
    framesInOrder(doc, L).forEach(function (f) {
      var st = M.story(doc, f.it.story);
      if (!st || (st.ext && st.ext.hs === "toc")) return;
      L.frames[f.it.id].lines.forEach(function (ln) {
        var key = st.id + ":" + ln.p;
        if (seen[key]) return;
        var para = st.paras[ln.p];
        if (!para) return;
        if (!(para.ps in lv)) lv[para.ps] = level(doc, para.ps);
        if (!lv[para.ps]) return;
        seen[key] = 1;
        var t = paraText(para);
        if (t) out.push({ t: t.slice(0, 300), lvl: lv[para.ps], pg: f.pg, pi: f.pi, item: f.it.id, y: f.it.y + ln.y - ln.h });
      });
    });
    return out;
  }

  // letters and digits only, lower case, no accents: how a contents
  // line and a title are compared
  function fold(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  }
  // The contents lines (a story marked ext.hs "toc", LY-AUTO) as links:
  // [{ pg, x, y, w, h, to (page id) }], each paragraph to the first
  // heading whose text it starts with (the page number at its end is
  // ignored), in order, so two chapters of the same name each find
  // their own.
  function tocLinks(doc, L, heads) {
    var out = [], used = 0;
    var keys = heads.map(function (h) { return fold(h.t); });
    framesInOrder(doc, L).forEach(function (f) {
      var st = M.story(doc, f.it.story);
      if (!st || !st.ext || st.ext.hs !== "toc") return;
      var rects = {};
      L.frames[f.it.id].lines.forEach(function (ln) {
        var r = rects[ln.p], y0 = ln.y - ln.h + (ln.d || 0), y1 = ln.y + (ln.d || 0);
        if (!r) rects[ln.p] = r = { x0: ln.cx0, x1: ln.cx1, y0: y0, y1: y1 };
        r.x0 = Math.min(r.x0, ln.cx0); r.x1 = Math.max(r.x1, ln.cx1); r.y0 = Math.min(r.y0, y0); r.y1 = Math.max(r.y1, y1);
      });
      Object.keys(rects).map(Number).sort(function (a, b) { return a - b; }).forEach(function (p) {
        var k = fold(paraText(st.paras[p] || {}).replace(/[\s.…·_\-–—]*\d+\s*$/, ""));
        if (!k) return;
        var hit = -1;
        for (var i = used; i < keys.length && hit < 0; i++) if (keys[i] && (keys[i] === k || k.indexOf(keys[i]) === 0 || keys[i].indexOf(k) === 0)) hit = i;
        for (var j = 0; j < used && hit < 0; j++) if (keys[j] === k) hit = j;
        if (hit < 0) return;
        if (hit >= used) used = hit + 1;
        var r = rects[p], it = f.it;
        out.push({ pg: f.pg, x: it.x + r.x0, y: it.y + r.y0, w: r.x1 - r.x0, h: r.y1 - r.y0, to: heads[hit].pg });
      });
    });
    return out;
  }

  // Web and e-mail addresses in the text → link areas for the screen
  // and e-book PDF (Chris 2026-11-18: the links page clickable):
  // [{ pg, x, y, w, h, url }], one per line a link runs over.
  var URL_RE = /(?:https?:\/\/|www\.)[^\s<>«»"]*[^\s<>«»".,;:!?)\]]|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  function urlLinks(doc, L) {
    var out = [];
    framesInOrder(doc, L).forEach(function (f) {
      var st = M.story(doc, f.it.story);
      if (!st) return;
      var spans = {};
      (st.paras || []).forEach(function (p, pi) {
        var tx = paraText(p), m, list = [], o = 0;
        // links set on words (ext.href, LY-W7)
        (p.runs || []).forEach(function (r) {
          var n = r.f ? 1 : String(r.t || "").length, h = r.ext && r.ext.href;
          if (typeof h === "string" && /^(https?:\/\/|mailto:)/i.test(h) && n) {
            var last = list[list.length - 1];
            if (last && last.url === h && last.b === o) last.b = o + n;
            else list.push({ a: o, b: o + n, url: h });
          }
          o += n;
        });
        URL_RE.lastIndex = 0;
        while ((m = URL_RE.exec(tx)) && list.length < 50) {
          var u = m[0], url = /@/.test(u) && !/^(https?:|www\.)/i.test(u) ? "mailto:" + u : /^www\./i.test(u) ? "https://" + u : u;
          list.push({ a: m.index, b: m.index + u.length, url: url });
        }
        if (list.length) spans[pi] = list;
      });
      // cross-references go to the page of their paragraph
      (L.frames[f.it.id] ? L.frames[f.it.id].lines : []).forEach(function (ln) {
        (ln.runs || []).forEach(function (r) {
          var x = typeof r.xr === "string" && L.xr ? L.xr[r.xr] : null;
          if (x && x.pid && x.pid !== f.pg && r.w > 0 && out.length < 2000) out.push({ pg: f.pg, x: f.it.x + r.x, y: f.it.y + ln.y - ln.h + (ln.d || 0), w: r.w, h: ln.h, to: x.pid });
        });
      });
      if (!Object.keys(spans).length) return;
      L.frames[f.it.id].lines.forEach(function (ln) {
        (spans[ln.p] || []).forEach(function (sp) {
          var x0 = Infinity, x1 = -Infinity;
          (ln.runs || []).forEach(function (r) {
            if (typeof r.o !== "number" || r.p !== ln.p) return;
            if (r.o < sp.b && r.o + (r.n || 0) > sp.a) { x0 = Math.min(x0, r.x); x1 = Math.max(x1, r.x + (r.w || 0)); }
          });
          if (x1 > x0 && out.length < 2000) out.push({ pg: f.pg, x: f.it.x + x0, y: f.it.y + ln.y - ln.h + (ln.d || 0), w: x1 - x0, h: ln.h, url: sp.url });
        });
      });
    });
    return out;
  }

  // ---------- pages ----------
  function blankPage(doc, pageId) {
    return !M.itemsOn(doc, pageId).some(function (it) {
      if (it.hide) return false;
      if (it.t === "text") { var st = M.story(doc, it.story); return !!(st && st.paras.some(function (p) { return paraText(p); })); }
      return true;
    });
  }
  function tocPage(doc, pageId) {
    return M.itemsOn(doc, pageId).some(function (it) {
      var st = it.t === "text" && M.story(doc, it.story);
      return !!(st && st.ext && st.ext.hs === "toc");
    });
  }
  // A text frame with text in it shows on the page only through the
  // layout; an empty frame or a page of only master items is blank.
  function pagesFor(doc, prof) {
    var drop = {};
    (prof.drop || []).forEach(function (id) { drop[id] = 1; });
    return M.pagesInOrder(doc).filter(function (p) {
      if (drop[p.id]) return false;
      if (prof.blank && blankPage(doc, p.id)) return false;
      if (prof.toc && tocPage(doc, p.id)) return false;
      return true;
    }).map(function (p) { return p.id; });
  }

  // ---------- the book's details from Publishing ----------
  // The Publishing title the document belongs to (setup.ext.pub), from
  // the app's data (read only), or null.
  function pubOf(doc, data) {
    var id = doc && doc.setup && doc.setup.ext && doc.setup.ext.pub;
    if (typeof id !== "string" || !data || !Array.isArray(data.titles)) return null;
    var tombs = data.tombs || {};
    return data.titles.filter(function (x) { return x && x.id === id && !(tombs[x.id] >= x.m); })[0] || null;
  }
  // The format a profile takes its ISBN from: its own, else the first
  // of the right kind (print: paperback, then hardback; e-book: eb).
  function formatOf(prof, pub) {
    var fm = pub && Array.isArray(pub.fmts) ? pub.fmts.filter(Boolean) : [];
    var f = prof.fmt ? fm.filter(function (x) { return x.id === prof.fmt; })[0] : null;
    if (f) return f;
    var kinds = prof.k === "print" ? ["pb", "hb"] : ["eb"];
    for (var i = 0; i < kinds.length; i++) {
      f = fm.filter(function (x) { return x.k === kinds[i] && x.isbn; })[0];
      if (f) return f;
    }
    return null;
  }
  function priceText(f, cur) {
    if (!f || !(f.price > 0)) return "";
    var v = (Math.round(f.price * 100) / 100).toFixed(2);
    return cur === "EUR" || !cur ? v.replace(".", ",") + " €" : v + " " + cur;
  }
  // "9786185321005" written as it stands in the text ("978-618-5321-00-5",
  // "978 618 …"): a pattern of its digits with optional - or space.
  function isbnPattern(digits) {
    return new RegExp(digits.split("").join("[-\\u2010\\u2011\\u2013 ]?"), "g");
  }
  // The new ISBN in the old one's shape (same groups: one publisher's
  // numbers share the prefix, so the hyphens fall in the same places).
  function shaped(old, digits) {
    var out = "", k = 0;
    for (var i = 0; i < old.length; i++) {
      if (/\d|X/i.test(old[i])) out += digits[k++] || "";
      else out += old[i];
    }
    return out + digits.slice(k);
  }
  // The book's own words for the line (content in the book's language,
  // not the interface's).
  function printLabel(lg) {
    var k = String(lg || "").split("-")[0];
    // i18n-inline-ok: text that goes into the book, in the book's language
    var L = { el: "ISBN έντυπης έκδοσης: ", de: "ISBN der Druckausgabe: ", fr: "ISBN de l’édition imprimée : ", it: "ISBN dell’edizione cartacea: ", es: "ISBN de la edición impresa: " };
    return L[k] || "Print edition ISBN: ";
  }
  // A copy of the document for the profile ({ doc, changed }); the
  // original is never touched. data: the Publishing app's data or null.
  function edition(doc, prof, data) {
    var pub = pubOf(doc, data), f = formatOf(prof, pub);
    var isbn = f && /^\d{13}$/.test(f.isbn || "") ? f.isbn : "";
    var price = priceText(f, data && data.set && data.set.cur);
    var others = [];
    if (pub && isbn) (pub.fmts || []).forEach(function (x) { if (x && /^\d{13}$/.test(x.isbn || "") && x.isbn !== isbn) others.push(x.isbn); });
    // the print edition's number, for the e-book's "Print edition ISBN"
    // line (only an e-book replaces it)
    var printIsbn = "";
    if (pub && isbn && prof.k !== "print") (pub.fmts || []).forEach(function (x) {
      if (!printIsbn && x && (x.k === "pb" || x.k === "hb") && /^\d{13}$/.test(x.isbn || "") && x.isbn !== isbn) printIsbn = x.isbn;
    });
    var d = JSON.parse(JSON.stringify(doc)), changed = 0, lineAdded = false;
    // a book with its own "print edition ISBN" line gets no second one
    if (printIsbn) {
      var lbl = printLabel(lang(doc, pub)).trim();
      lineAdded = d.stories.some(function (st) { return st.paras.some(function (p) { return (p.runs || []).some(function (r) { return typeof r.t === "string" && r.t.indexOf(lbl) >= 0; }); }); });
    }
    d.stories.forEach(function (st) {
      for (var pi = 0; pi < st.paras.length; pi++) {
        var p = st.paras[pi], printShape = "";
        (p.runs || []).forEach(function (r) {
          if (typeof r.t !== "string" || !r.t) return;
          var t0 = r.t, t1 = t0;
          if (printIsbn && !printShape) { var mm = t0.match(isbnPattern(printIsbn)); if (mm) printShape = mm[0]; }
          others.forEach(function (o) { t1 = t1.replace(isbnPattern(o), function (m) { return shaped(m, isbn); }); });
          if (isbn) t1 = t1.replace(/\{isbn\}/gi, isbn);
          // LY-PISBN (inbox chat-20261212-5): a "print edition ISBN" line
          // (a house colophon's, or one filled with the e-book's own number)
          // always names the print format's ISBN from Publishing
          if (printIsbn && isbn && t1.indexOf(printLabel(lang(doc, pub)).trim()) >= 0) {
            t1 = t1.replace(isbnPattern(isbn), function (m) { return shaped(m, printIsbn); });
          }
          if (price) t1 = t1.replace(/\{(price|τιμή)\}/gi, price);
          if (t1 !== t0) { r.t = t1; changed++; }
        });
        if (printShape && !lineAdded) {
          // the same style as the ISBN line, right after it
          lineAdded = true;
          st.paras.splice(pi + 1, 0, { ps: p.ps, runs: [{ t: printLabel(lang(doc, pub)) + printShape }] });
          changed++; pi++;
        }
      }
    });
    return { doc: d, changed: changed, isbn: isbn, fmt: f, pub: pub, printIsbn: printIsbn };
  }

  var api = {
    info: info, normFolder: normFolder, folderOf: folderOf, setFolder: setFolder, setSet: setSet, setName: setName, nameParts: nameParts, partOnly: partOnly, docNameFor: docNameFor, groups: groups,
    KINDS: KINDS, MAX: MAX, LANGS: LANGS, norm: norm, defaults: defaults, illustrated: illustrated, stored: stored, list: list, save: save, newId: newId,
    okLang: okLang, lang: lang, setLevel: setLevel, guessLevel: guessLevel, level: level, headings: headings, tocLinks: tocLinks, urlLinks: urlLinks,
    pagesFor: pagesFor, blankPage: blankPage, tocPage: tocPage, pubOf: pubOf, formatOf: formatOf, edition: edition, fold: fold,
    framesInOrder: framesInOrder, paraText: paraText, barcodeItems: barcodeItems
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.LY_OUT = api;
})(typeof window !== "undefined" ? window : this);
