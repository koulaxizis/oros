// ============================================================
// orOS Layout — pro.js: the pure part of the page-layout commands of
// LY-PRO wave W1 (Chris's spec v2, 2026-11-18): a new document from
// a command (create), pages from pictures (images), the bleed of
// full-page pictures (bleedfill), the full read-back for the
// Assistant and orOS Gate, and the checks around them.
//   natSort(names)            "1_A, 2_a, 10, 27" in reading order
//   makeDoc(st, now)          create → a new document (model newDoc)
//   placePictures(doc, pics, st, now) → { pages, blank, items }
//   bleedTargets(doc, test)   full-page pictures that stop at the trim
//   needPx(doc, it)           how many pixels each side needs
//   applyFill(doc, it, res, now)  the extended picture in the frame
//   noBleed(doc)              preflight: [{ page, id }] of those
//   outline(doc, L, opts)     everything read_in_app gives for Layout
//   pathOk(path, folders)     "" or why a path may not be read
// Files are read, pixels made and assets stored by Layout (assist.js,
// bleedfill.js); nothing here touches the DOM or the disk.
// Exposes window.LayoutPro (browser) or module.exports (Node).
// ============================================================
(function (root) {
  "use strict";

  var node = typeof module !== "undefined" && module.exports;
  var M = node ? require("../designkit/model.js") : root.orosDK && root.orosDK.model;
  if (!M) return;
  function Rd() { return node ? require("../designkit/render.js") : root.orosDK && root.orosDK.render; }
  function Tb() { return node ? require("../designkit/table.js") : root.orosDK && root.orosDK.table; }
  function Tx() { return node ? require("../designkit/text.js") : root.orosDK && root.orosDK.text; }
  var MM = 72 / 25.4;
  var PT_PER = { pt: 1, mm: MM, cm: MM * 10, in: 72, px: 72 / 96 };

  // ---------- names in reading order ----------
  // Digit runs compare as numbers, letters without case or accents,
  // "_" "-" " " "." as separators: 1_A < 1_b < 2_a < 10 < 27.
  function fold(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
  function parts(s) {
    var base = fold(s).replace(/\.[a-z0-9]{1,5}$/, ""), out = [], re = /(\d+)|([^\d_\-\s.]+)/g, m;
    while ((m = re.exec(base))) out.push(m[1] !== undefined ? { n: parseInt(m[1], 10), d: m[1].length } : { s: m[2] });
    return out;
  }
  function natCmp(a, b) {
    var pa = parts(a), pb = parts(b);
    for (var i = 0; i < Math.min(pa.length, pb.length); i++) {
      var x = pa[i], y = pb[i];
      if (x.n !== undefined && y.n !== undefined) { if (x.n !== y.n) return x.n - y.n; continue; }
      if (x.n !== undefined) return -1;
      if (y.n !== undefined) return 1;
      if (x.s !== y.s) return x.s < y.s ? -1 : 1;
    }
    if (pa.length !== pb.length) return pa.length - pb.length;
    return a < b ? -1 : a > b ? 1 : 0;
  }
  function natSort(names) { return names.slice().sort(natCmp); }
  function baseName(p) { p = String(p); return p.slice(p.lastIndexOf("/") + 1); }

  // ---------- which files may be read ----------
  // Only inside one of Claude's folders (Settings › orOS Gate ›
  // Claude's folders, the list assistant/claudefiles.js keeps), never
  // a dot segment, never a name that looks like a key; pictures and
  // PDFs only. folders: clean "/internal/…" paths.
  var PIC = /\.(jpe?g|jpe|jfif|pjpe?g|pjp|png|webp|gif|bmp|tiff?|avif)$/i;   // IMG-JFIF: .jfif and the other JPEG names too
  var SECRET_FILE = /(^\.env)|(^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$)|(\.(kdbx|kdb|pem|key|p12|pfx|jks|keystore|asc|gpg|ovpn|ppk)$)/i;
  function normPath(f) {
    var s = String(f == null ? "" : f).normalize("NFC").trim().replace(/\s*›\s*/g, "/").replace(/\\/g, "/").replace(/\/+/g, "/").replace(/\/$/, "");
    if (!s || s.length > 1024) return "";
    if (s.indexOf("/internal/") !== 0) s = "/internal/" + s.replace(/^\/+/, "");
    var segs = s.slice(10).split("/");
    for (var i = 0; i < segs.length; i++) {
      if (!segs[i] || segs[i].charAt(0) === "." || /[\u0000-\u001f]/.test(segs[i])) return "";
    }
    return s;
  }
  function under(p, dir) { return p === dir || p.indexOf(dir + "/") === 0; }
  function pathOk(p, folders, dir) {
    var n = normPath(p);
    if (!n) return "not a path on the orOS disk";
    if (!(folders || []).some(function (f) { return under(n, f); })) return "not inside one of Claude's folders (Settings › orOS Gate › Claude's folders)";
    if (SECRET_FILE.test(baseName(n))) return "a file that looks like a key is never read";
    if (!dir && !PIC.test(n)) return "not a picture (jpg, jfif, png, webp, gif, bmp, tiff, avif); another kind can be converted first: files_write with from and a .jpg path";
    return "";
  }

  // ---------- create ----------
  function toPt(v, u) { return v * (PT_PER[u] || MM); }
  // A create step → a new document (not yet stored). Lengths of the
  // margins, bleed, slug and gutter are in mm; the trim in st.u.
  // a starter book (LY-N1): layout/starters.js where it is loaded
  function starter() { return node ? require("./starters.js") : root.LY_START; }
  function houseLib() { try { return node ? require("./house.js") : root.LY_HOUSE || null; } catch (e) { return null; } }
  function retrimLib() { return node ? require("./retrim.js") : root.LY_RETRIM; }
  function coverKit() { return node ? require("../designkit/cover.js") : root.orosDK && root.orosDK.cover; }
  // LY-COVER (Γ8): the spine in mm for a cover create step: spine typed (≥ 0)
  // wins, else the book's pages / 2 sheets × sheet (or the paper's typical sheet)
  function sheetOf(st) { var CV = coverKit(); return st.sheet > 0 ? st.sheet : (CV && st.paper ? CV.paper(st.paper) : 0) || 0; }
  function coverSpine(st) {
    var CV = coverKit();
    if (typeof st.spine === "number" && st.spine >= 0) return Math.round(st.spine * 10) / 10;
    return CV ? CV.spineMm(st.book_pages || 0, sheetOf(st) || 0.1) : 0;
  }
  function makeCover(st, now) {
    var CV = coverKit(), u = PT_PER[st.u] ? st.u : "mm";
    var doc = CV.build({ name: st.title || "", title: st.title || "", w: toPt(st.w, u) / MM, h: toPt(st.h, u) / MM, pages: st.book_pages || 0,
      sheet: sheetOf(st), spine: coverSpine(st), flap: st.flap > 0 ? st.flap : 0, bleed: st.mm >= 0 ? st.mm : 3, inner: !!st.inner }, { now: now });
    if (st.paper) doc.setup.ext.cover.paper = st.paper;
    if (st.color === "cmyk") { doc.setup.ext.cm = "cmyk"; doc.setup.ext.icc = st.icc || "fogra39"; }
    return M.normDoc(doc);
  }
  function makeDoc(st, now) {
    if (st.cover && coverKit()) return makeCover(st, now);
    var u = PT_PER[st.u] ? st.u : "mm";
    var w = toPt(st.w, u), h = toPt(st.h, u);
    var SK = st.starter ? starter() : null;
    if (SK && SK.kindOf(st.starter)) return fromStarter(SK, st, w, h, now);
    var bl = st.mm >= 0 ? st.mm : 3;
    var side = function (v) { return typeof v === "number" && v >= 0 ? v : bl; };
    var bt = side(st.bt), bb = side(st.bb), bi = side(st.bi), bo = side(st.bo);
    var mg = function (v, d) { return typeof v === "number" && v >= 0 ? v : d; };
    // a margin canon (T2) where no margin is given; t b i o given still win
    var cn = st.canon && starter() ? starter().canon(st.canon, w / MM, h / MM) : null;
    if (cn) ["t", "b", "i", "o"].forEach(function (k) { if (!(typeof st[k] === "number" && st[k] >= 0)) st[k] = Math.round(cn[k] * 100) / 100; });
    var doc = M.newDoc({
      name: st.title || "", w: w, h: h, unit: u === "px" ? "pt" : u, bleed: Math.max(bt, bb, bi, bo) * MM,
      mt: mg(st.t, 15) * MM, mb: mg(st.b, 15) * MM, mi: mg(st.i, 15) * MM, mo: mg(st.o, 15) * MM,
      cols: st.ncol || 1, gut: mg(st.gut, 5) * MM, facing: st.facing ? 1 : 0, preset: presetOf(w, h), pages: st.n || 1
    }, now);
    var x = doc.setup.ext || {};
    if (!(bt === bb && bb === bi && bi === bo)) x.bl = { t: r3(bt * MM), b: r3(bb * MM), i: r3(bi * MM), o: r3(bo * MM) };
    if (st.slug > 0) x.slug = r3(st.slug * MM);
    if (st.side === "left" && st.facing) x.first = "L";
    if (st.grid > 0) x.bg = { st: r3(st.grid), s: r3(mg(st.t, 15) * MM) };
    if (st.color === "cmyk") { x.cm = "cmyk"; x.icc = st.icc || "fogra39"; }
    if (Object.keys(x).length) doc.setup.ext = x;
    return M.normDoc(doc);
  }
  // the starter, with the margins, bleed, grid and colour asked for
  function fromStarter(SK, st, w, h, now) {
    var LYw = !node && root.LY;
    var doc = SK.build({
      kind: st.starter, w: w, h: h, pair: st.pair || "", margins: st.canon || "", now: now, name: st.title || "",
      meta: { title: st.title || "" }, t: LYw && LYw.t, names: LYw && LYw.startUI && LYw.startUI.names
    });
    var s = doc.setup, x = s.ext || {};
    var mg = function (k, v) { if (typeof v === "number" && v >= 0) s[k] = v * MM; };
    mg("mt", st.t); mg("mb", st.b); mg("mi", st.i); mg("mo", st.o);
    if (typeof st.mm === "number" && st.mm >= 0 && st.mm !== 3) s.bleed = st.mm * MM;
    if (st.ncol > 1) s.cols = st.ncol;
    if (typeof st.gut === "number" && st.gut >= 0) s.gut = st.gut * MM;
    if (st.slug > 0) x.slug = r3(st.slug * MM);
    if (st.grid > 0) x.bg = { st: r3(st.grid), s: r3(s.mt) };
    if (st.color === "cmyk") { x.cm = "cmyk"; x.icc = st.icc || "fogra39"; }
    s.ext = x;
    return M.normDoc(doc);
  }
  function presetOf(w, h) {
    var hit = "custom";
    M.PRESETS.forEach(function (p) {
      if (hit !== "custom") return;
      var pw = p[1] * MM, ph = p[2] * MM;
      if ((Math.abs(pw - w) < 0.6 && Math.abs(ph - h) < 0.6) || (Math.abs(pw - h) < 0.6 && Math.abs(ph - w) < 0.6)) hit = p[0];
    });
    return hit;
  }
  function r3(n) { return Math.round(n * 1000) / 1000; }
  // to the nearest 0.5 pt (a play's sizes and spaces: 16.8 → 17, 12.075 → 12)
  function h5(n) { return Math.round(n * 2) / 2; }

  // ---------- pages from pictures ----------
  function renumber(order, now) {
    order.forEach(function (p, i) { if (p.pos !== (i + 1) * 1024) { p.pos = (i + 1) * 1024; M.touch(p, now); } });
  }
  // The frame of a picture on a page of side `sd` for fit mode `fit`.
  function frameFor(doc, sd, fit, pg) {
    var s = M.pageSize(doc, pg);
    if (fit === "bleed") { var b = M.bleeds(doc, sd); return { x: -b.l, y: -b.t, w: s.w + b.l + b.r, h: s.h + b.t + b.b, fit: "fill" }; }
    if (fit === "margins") { var m = M.margins(doc, sd); return { x: m.l, y: m.t, w: Math.max(10, s.w - m.l - m.r), h: Math.max(10, s.h - m.t - m.b), fit: "fit" }; }
    if (fit === "proportional") return { x: 0, y: 0, w: s.w, h: s.h, fit: "fit" };
    return { x: 0, y: 0, w: s.w, h: s.h, fit: "fill" };
  }
  // pics: [{ a, iw, ih, nm }] in order. st: { fit, at, page, side }.
  // One new page per picture at the place asked; with side right|left
  // a blank page goes first when the first picture would land on the
  // other side. → { pages, blank, items: [item ids], first (page
  // position of the first picture, 1-based) }
  function placePictures(doc, pics, st, now, idf) {
    var nid = idf || M.newId;
    var order = M.pagesInOrder(doc);
    var room = M.MAX_PAGES - order.length;
    if (!pics.length || room < 1) return { pages: 0, blank: 0, items: [], first: 0 };
    var at = st.at === "before" && st.page ? st.page - 1 : st.at === "after" && st.page ? st.page : order.length;
    at = Math.max(0, Math.min(order.length, at));
    // an empty one-page document: the first picture takes that page
    var reuse = order.length === 1 && !doc.items.some(function (it) { return it.pg === order[0].id; }) && at >= 0 ? order[0] : null;
    if (reuse) at = 0;
    var like = order[Math.max(0, at - 1)] || order[0];
    var blank = 0;
    if (doc.setup.facing && (st.side === "right" || st.side === "left")) {
      var want = st.side === "right" ? "R" : "L";
      if (M.sideOf(doc, at) !== want && room > pics.length) blank = 1;
    }
    var made = [];
    // the empty page that is there becomes the blank one
    if (blank) made.push(reuse || { id: nid("pg"), m: now, pos: 0, ms: like ? like.ms : "", blank: 1 });
    pics.slice(0, room - blank).forEach(function (p, k) {
      if (reuse && k === 0 && !blank) { made.push(reuse); return; }
      made.push({ id: nid("pg"), m: now, pos: 0, ms: like ? like.ms : "" });
    });
    var add = made.filter(function (p) { return p !== reuse; }).map(function (p) { delete p.blank; return p; });
    order = order.filter(function (p) { return p !== reuse; });
    var ins = reuse ? made : add;
    order.splice.apply(order, [at, 0].concat(ins));
    renumber(order, now);
    doc.pages = order;
    var ids = [], k = blank;
    var z = doc.items.reduce(function (a, it) { return Math.max(a, it.z || 0); }, 0);
    pics.slice(0, room - blank).forEach(function (p) {
      var pg = ins[k++], idx = order.indexOf(pg), f = frameFor(doc, M.sideOf(doc, idx), st.fit, pg);
      var it = { id: nid("it"), m: now, t: "img", pg: pg.id, x: r3(f.x), y: r3(f.y), w: r3(f.w), h: r3(f.h), a: p.a, nm: String(p.nm || "").slice(0, 120),
                 iw: p.iw, ih: p.ih, fit: f.fit, sw: 0, z: (z += 16) };
      if (p.lc) it.ext = { lc: 1 };   // LOCAL-1: copied in from a local folder
      doc.items.push(it);
      ids.push(it.id);
    });
    return { pages: add.length, blank: blank, items: ids, first: at + blank + 1 };
  }

  // ---------- bleed of full-page pictures ----------
  var EPS = 0.75;   // points
  // A picture that covers the whole trim of its page.
  function pageOfItem(doc, it) {
    for (var i = 0; i < doc.pages.length; i++) if (doc.pages[i].id === it.pg) return doc.pages[i];
    return null;
  }
  function fullPage(doc, it) {
    var s = M.pageSize(doc, pageOfItem(doc, it));
    return it.t === "img" && !!it.a && !it.rot && it.x <= EPS && it.y <= EPS && it.x + it.w >= s.w - EPS && it.y + it.h >= s.h - EPS;
  }
  function sideOfItem(doc, it) {
    var order = M.pagesInOrder(doc), idx = -1;
    order.forEach(function (p, i) { if (p.id === it.pg) idx = i; });
    return idx < 0 ? null : M.sideOf(doc, idx);
  }
  // How far (points) each side of the frame is short of the bleed.
  function shortBy(doc, it) {
    var sd = sideOfItem(doc, it);
    if (!sd) return null;
    var b = M.bleeds(doc, sd), s = M.pageSize(doc, pageOfItem(doc, it));
    var o = { l: Math.max(0, b.l + it.x), t: Math.max(0, b.t + it.y), r: Math.max(0, s.w + b.r - (it.x + it.w)), b: Math.max(0, s.h + b.b - (it.y + it.h)) };
    return o.l > EPS || o.t > EPS || o.r > EPS || o.b > EPS ? o : null;
  }
  // Pictures on the pages `test` picks (1-based positions) that cover
  // the trim and stop short of the bleed, page order.
  function bleedTargets(doc, test) {
    var order = M.pagesInOrder(doc), on = {};
    order.forEach(function (p, i) { if (!test || test(i + 1)) on[p.id] = i + 1; });
    return doc.items.filter(function (it) { return on[it.pg] && fullPage(doc, it) && shortBy(doc, it); })
      .sort(function (a, b) { return on[a.pg] - on[b.pg] || (a.z || 0) - (b.z || 0); });
  }
  // The visible picture is stretched to the frame in "fill"; in pixels
  // of the picture, how much each side must grow so the frame can
  // reach the bleed with the same scale. → { l, t, r, b, k (px/pt) }
  function needPx(doc, it) {
    var o = shortBy(doc, it);
    if (!o || !it.iw || !it.ih) return null;
    var k = Math.max(it.iw / it.w, it.ih / it.h);   // the fill scale (px per pt)
    return { l: Math.ceil(o.l * k), t: Math.ceil(o.t * k), r: Math.ceil(o.r * k), b: Math.ceil(o.b * k), k: k, o: o };
  }
  // res: { a, iw, ih, mode, need } the extended picture. The frame
  // grows by need.o, the picture keeps its scale; ext.bf remembers the
  // original so a second fill starts from it.
  function applyFill(doc, it, res, now) {
    var o = res.need.o, x = it.ext || {};
    var src = x.bf && x.bf.src ? x.bf : { src: it.a, iw: it.iw, ih: it.ih, x: it.x, y: it.y, w: it.w, h: it.h };
    it.x = r3(it.x - o.l); it.y = r3(it.y - o.t); it.w = r3(it.w + o.l + o.r); it.h = r3(it.h + o.t + o.b);
    it.a = res.a; it.iw = res.iw; it.ih = res.ih; it.fit = "fill"; it.ix = 0; it.iy = 0; it.isc = 1;
    x.bf = { src: src.src, iw: src.iw, ih: src.ih, x: src.x, y: src.y, w: src.w, h: src.h, mode: res.mode };
    it.ext = x;
    M.touch(it, now);
    return 1;
  }
  function noBleed(doc) {
    var order = M.pagesInOrder(doc), pos = {};
    order.forEach(function (p, i) { pos[p.id] = i + 1; });
    var bl = M.bleeds(doc, "R");
    if (!(bl.t || bl.b || bl.i || bl.o)) return [];
    return doc.items.filter(function (it) { return pos[it.pg] && fullPage(doc, it) && shortBy(doc, it); })
      .map(function (it) { return { page: pos[it.pg], id: it.id }; });
  }

  // ---------- read-back (item 37) ----------
  var PT_MM = 25.4 / 72;
  function mm(v) { return Math.round((v || 0) * PT_MM * 10) / 10; }
  function nameOf(n) { return n && typeof n === "object" ? n.en || n.el || n[Object.keys(n)[0]] || "" : String(n || ""); }
  function paraText(p) { return (p.runs || []).map(function (r) { return typeof r.t === "string" ? r.t : r.f === "pn" ? "#" : r.f === "pc" ? "##" : ""; }).join(""); }
  var MAX_FRAMES = 1500, MAX_PARAS = 1500, MAX_PARA = 400, MAX_PAGES_OUT = 400;
  // L: designkit render computeLayout (optional: overset, frames of a
  // story); opts: { problems: preflight list, fonts: { key: name } }
  function outline(doc, L, opts) {
    opts = opts || {};
    var swName = {};
    (doc.swatches || []).forEach(function (w) { swName[w.id] = nameOf(w.name) || w.id; });
    // GL-L5-GAPS 8: a built-in style's names in the other languages
    // (Emphasis is also its Greek name): any of them finds it in a command;
    // GL-L5-GAPS 6: a style that names sections
    function alsoNames(sv, e) {
      var n = sv.name;
      if (sv.ext && sv.ext.sec) e.section = true;
      if (!n || typeof n !== "object") return;
      var more = [];
      Object.keys(n).forEach(function (k) { var v = typeof n[k] === "string" ? n[k].trim() : ""; if (v && v !== e.name && more.indexOf(v) < 0) more.push(v); });
      if (more.length) e.also = more;
    }
    // a style's colour by swatch name, small caps and position
    function styleLook(sv, e) {
      if (sv.color) e.color = swName[sv.color] || sv.color;
      if (sv.ext && sv.ext.sc) e.smallcaps = true;
      if (sv.ext && (sv.ext.pos === "sup" || sv.ext.pos === "sub")) e.position = sv.ext.pos;
      if (sv.ext && sv.ext.kern === 0) e.kerning = false;
    }
    var s = doc.setup, order = M.pagesInOrder(doc), x = s.ext || {};
    var msName = {}, psName = {}, csName = {}, pos = {};
    (doc.masters || []).forEach(function (m) { msName[m.id] = nameOf(m.name) || m.id; });
    (doc.pstyles || []).forEach(function (p) { psName[p.id] = nameOf(p.name) || p.id; });
    (doc.cstyles || []).forEach(function (c) { csName[c.id] = nameOf(c.name) || c.id; });
    order.forEach(function (p, i) { pos[p.id] = i + 1; });
    var b = M.bleeds(doc, "R"), first = M.firstNumber(doc), one = sameOwnSize(doc);
    var o = {
      name: doc.name || "", unit: s.unit, trim_mm: one ? { w: mm(one.w), h: mm(one.h) } : { w: mm(s.w), h: mm(s.h) }, preset: s.preset,
      bleed_mm: { t: mm(b.t), b: mm(b.b), inside: mm(b.i), outside: mm(b.o) }, slug_mm: mm(M.slugOf(doc)),
      facing: !!s.facing, first_page: M.firstLeft(doc) ? "left" : "right",
      margins_mm: { t: mm(s.mt), b: mm(s.mb), inside: mm(s.mi), outside: mm(s.mo) }, columns: s.cols, gutter_mm: mm(s.gut),
      baseline_grid: x.bg && x.bg.st ? { step_pt: x.bg.st, start_mm: mm(x.bg.s) } : null,
      colour: x.cm === "cmyk" ? { mode: "cmyk", profile: x.icc || "fogra39" } : { mode: "rgb" },
      first_page_number: first, pages: order.length
    };
    // LY-TRIM2 (Chris 2026-12-07, the spread read 365 × 250 with pages of
    // 363 × 250): every page with the same size of its own is the trim
    // the PDF's TrimBox takes; the old document size is said apart
    if (one) o.trim_note = "every page is " + mm(one.w) + " × " + mm(one.h) + " mm: that is the trim and the PDF's TrimBox; the document's own size " + mm(s.w) + " × " + mm(s.h) + " mm is not used (the next change makes it " + mm(one.w) + " × " + mm(one.h) + ")";
    var labels = M.pageLabels(doc);
    // LY-PAGEREAD: opts.pageRange [from, to] (positions from 1) lists
    // only those pages, their frames and groups and the stories that run
    // through them, before any size limit cuts
    var rg = Array.isArray(opts.pageRange) ? opts.pageRange : null;
    function inR(n) { return !rg || (n >= rg[0] && n <= rg[1]); }
    if (rg) o.pages_shown = rg[0] === rg[1] ? String(rg[0]) : rg[0] + "-" + rg[1];
    if (rg && rg[0] > order.length) o.pages_note = "The document has " + order.length + " pages.";
    // a house style's pages: front, body or back (chat-20261212-7 #2)
    var HL = houseLib(), hsRole = null;
    if (HL && HL.houseOf(doc) && HL.pageRoles) hsRole = HL.pageRoles(doc).map(function (r) { return r.role; });
    o.page_list = order.map(function (p, i) { return [p, i]; }).filter(function (x) { return inR(x[1] + 1); }).slice(0, MAX_PAGES_OUT).map(function (x) {
      var p = x[0], i = x[1];
      var e = { page: i + 1, number: labels[i].label, side: M.sideOf(doc, i) === "L" ? "left" : "right", id: p.id };
      if (p.ms) e.master = msName[p.ms] || "";
      if (hsRole) e.part = hsRole[i] + (p.ext && p.ext.hsr ? " (set)" : "");
      var sc = M.secOfPage(p);
      if (sc) e.section = { start: sc.n >= 0 ? sc.n : "continues", numstyle: sc.f, prefix: sc.pre };
      var ps = M.pageSize(doc, p);
      if (ps.own) e.trim_mm = { w: mm(ps.w), h: mm(ps.h) };
      return e;
    });
    var frames = [], framesCut = false;
    // E7 (Chris 2026-11-29): each frame's place in its page's stack (1 =
    // the back), its group and symbol, its effects
    var stackAt = {}, byPage = {};
    doc.items.forEach(function (it, i) { (byPage[it.pg] = byPage[it.pg] || []).push([it.z || 0, i, it.id]); });
    Object.keys(byPage).forEach(function (pg) { byPage[pg].sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).forEach(function (e, k) { stackAt[e[2]] = k + 1; }); });
    var SY = Sy(), symName = {};
    if (SY) SY.list(doc).forEach(function (sy) { symName[sy.id] = sy.n || sy.id; });
    var VA = { t: "top", c: "middle", b: "bottom" };
    doc.items.forEach(function (it) {
      if (!pos[it.pg] || !inR(pos[it.pg])) return;
      if (frames.length >= MAX_FRAMES) { framesCut = true; return; }
      var f = { id: it.id, page: pos[it.pg], kind: it.t === "img" ? "picture" : it.t === "text" ? "text" : it.t === "path" ? "path" : it.t === "line" ? "line" : it.t === "ell" ? "ellipse" : "rectangle",
                x_mm: mm(it.x), y_mm: mm(it.y), w_mm: mm(it.w), h_mm: mm(it.h) };
      if (it.rot) f.rotation = it.rot;
      if (it.hide) f.hidden = true;
      if (it.lock) f.locked = true;
      if (it.t === "img") {
        f.file = it.nm || "";
        f.pixels = { w: it.iw, h: it.ih };
        f.fit = it.fit;
        var ir = Rd() && it.iw > 0 ? Rd().imageRect(it) : null;
        var sc = ir ? ir.w / it.iw : it.fit === "fit" ? Math.min(it.w / (it.iw || 1), it.h / (it.ih || 1)) : Math.max(it.w / (it.iw || 1), it.h / (it.ih || 1));
        f.effective_ppi = sc > 0 ? Math.round(72 / sc) : 0;
        // E5: scale and offset as the Properties panel shows them
        if (ir) { f.scale_percent = Math.round(sc * 1000) / 10; f.offset_x_mm = mm(ir.x); f.offset_y_mm = mm(ir.y); }
        if (it.ext && it.ext.deco) f.decorative = true;
        else f.alt = it.ext && typeof it.ext.alt === "string" ? it.ext.alt : "";
        if (it.ext && it.ext.bf) f.bleed_fill = it.ext.bf.mode;
        if (it.ext && it.ext.fl) f.flip = it.ext.fl;
        var adj = Rd() && Rd().adjOf(it);
        if (adj) f.adj = adj;                    // colour corrections (W4b)
        if (it.r) f.corner_mm = mm(it.r);
        if (it.mf) f.merge_field = it.mf;
      }
      if (it.t === "text") { f.story = it.story; f.columns = it.cols || 1; }
      if (it.ext && typeof it.ext.anc === "string") f.anchored_in = it.ext.anc;   // W4b
      if (it.t === "img" && it.ext && it.ext.pp) f.page_of = { file: it.ext.pp.f, page: it.ext.pp.p };
      if (it.wrap && it.wrap !== "none") { f.wrap = it.ext && it.ext.wc ? it.ext.wc : it.wrap; f.wrap_mm = mm(it.wo || 0); }   // W4b
      lookOf(doc, it, f);   // E3
      // E7: stack, group, symbol, effects, a text frame's vertical alignment and inset
      f.z_order = stackAt[it.id] || 0;
      if (it.grp) f.group = it.grp;
      if (it.ext && it.ext.sym && typeof it.ext.sym.s === "string") f.symbol = { name: symName[it.ext.sym.s] || it.ext.sym.s, key: it.ext.sym.k || "" };
      var fx = M.itemFx ? M.itemFx(it) : null;
      if (fx) {
        var swn = function (c) { var w = c ? M.find(doc.swatches || [], c) : null; return w ? nameOf(w.name) || c : "black"; }, ef = {};
        if (fx.bm) ef.blend = fx.bm;
        if (fx.sh) ef.shadow = { x_pt: fx.sh.x, y_pt: fx.sh.y, blur_pt: fx.sh.b, opacity: fx.sh.o, color: swn(fx.sh.c) };
        if (fx.gl) ef.glow = { blur_pt: fx.gl.b, opacity: fx.gl.o, color: swn(fx.gl.c) };
        if (fx.fe) ef.soft_edges_pt = fx.fe;
        f.effects = ef;
      }
      if (it.t === "text") {
        f.vertical_align = it.ext && it.ext.vj ? "justify" : VA[it.va] || "top";
        if (it.ins > 0) f.inset_mm = mm(it.ins);
        if ((it.cols || 1) > 1) f.gutter_mm = mm(it.gut || 0);
      }
      frames.push(f);
    });
    o.frames = frames;
    // E7: the groups and the symbols with their placements
    var grps = {};
    doc.items.forEach(function (it) { if (it.grp && pos[it.pg] && inR(pos[it.pg])) (grps[it.grp] = grps[it.grp] || { id: it.grp, page: pos[it.pg], frames: [] }).frames.push(it.id); });
    o.groups = Object.keys(grps).slice(0, 200).map(function (k) { return grps[k]; });
    if (SY) o.symbols = SY.list(doc).slice(0, 60).map(function (sy) {
      var places = {};
      doc.items.forEach(function (it) { if (it.ext && it.ext.sym && it.ext.sym.s === sy.id && pos[it.pg] && inR(pos[it.pg])) places[it.grp || it.id] = pos[it.pg]; });
      return { name: sy.n || sy.id, objects: (sy.it || []).length, placements: Object.keys(places).map(function (g) { return { group: g, page: places[g] }; }) };
    });
    if (framesCut) o.frames_note = "Only the first " + MAX_FRAMES + " frames are listed.";
    var paras = 0, lp = opts.livePages && !opts.livePages.none ? opts.livePages : null;
    if (opts.livePages && opts.livePages.none) o.paragraph_pages_note = opts.livePages.none;
    else if (lp) o.paragraph_pages_note = "paragraphs[].page is the page (position, 1 = the first) the paragraph starts on in Layout's last layout on this device; a paragraph without one is overset or in a frame on no page.";
    o.stories = (doc.stories || []).map(function (st) {
      var chain = doc.items.filter(function (it) { return it.t === "text" && it.story === st.id; }).sort(M.chainCmp(doc));
      var e = { id: st.id, frames: chain.map(function (f) { return f.id; }), pages: chain.map(function (f) { return pos[f.pg]; }).filter(Boolean),
                overset: !!(L && L.overset && L.overset[st.id]), paragraphs: [] };
      if (rg && !e.pages.some(inR)) return null;
      // GL-L5-GAPS 21: the page (position) each paragraph starts on, from
      // Layout's last layout on this device ([paragraph, page] runs)
      var pmRuns = lp && lp.s && Array.isArray(lp.s[st.id]) ? lp.s[st.id] : null, pmK = 0;
      (st.paras || []).forEach(function (p, pIdx) {
        if (paras >= MAX_PARAS) return;
        paras++;
        // opts.full (Chris 2026-11-18): whole paragraphs, for proofreading
        var cap = opts.full ? 20000 : MAX_PARA;
        var t = paraText(p), q = { style: psName[p.ps || "ps-base"] || p.ps || "", text: t.length > cap ? t.slice(0, cap) + "…" : t };
        var cs = (p.runs || []).filter(function (r) { return r.cs || r.b || r.i; }).slice(0, 10).map(function (r) {
          var d = {};
          if (r.cs) d.style = csName[r.cs] || r.cs;
          if (r.b) d.bold = true;
          if (r.i) d.italic = true;
          d.text = String(r.t || "").slice(0, 60);
          return d;
        });
        if (cs.length) q.runs = cs;
        if (pmRuns) {
          while (pmK + 1 < pmRuns.length && pmRuns[pmK + 1][0] <= pIdx) pmK++;
          if (pmRuns[pmK] && pmRuns[pmK][0] <= pIdx) q.page = pmRuns[pmK][1];
        }
        e.paragraphs.push(q);
      });
      return e;
    }).filter(Boolean);
    if (paras >= MAX_PARAS) o.stories_note = "Only the first " + MAX_PARAS + " paragraphs are listed.";
    var used = {};
    (doc.stories || []).forEach(function (st) { (st.paras || []).forEach(function (p) { var k = p.ps || "ps-base"; used[k] = (used[k] || 0) + 1; }); });
    o.paragraph_styles = (doc.pstyles || []).map(function (p) {
      var e = { name: psName[p.id], paragraphs: used[p.id] || 0 };
      alsoNames(p, e);
      if (p.base) e.based_on = psName[p.base] || p.base;
      ["font", "size", "lead", "align", "b", "i", "caps", "track", "sb", "sa", "fi", "li", "ri"].forEach(function (k) { if (p[k] !== undefined && p[k] !== "" && p[k] !== 0) e[k] = p[k]; });
      if (p.ext && p.ext.fam) e.family = p.ext.fam;
      if (p.ext && Array.isArray(p.ext.nest) && p.ext.nest[0]) e.nested = p.ext.nest.map(function (q) { return { character_style: csName[q.cs] || q.cs, through: q.to }; });
      if (p.ext && p.ext.kwn) e.keep_with_next = true;
      if (p.ext && p.ext.brk) e.starts = p.ext.brk;
      // E4 / E7: colour by swatch name, small caps, position, next style, GREP styles
      styleLook(p, e);
      if (p.ext && p.ext.next && psName[p.ext.next]) e.next = psName[p.ext.next];
      if (p.ext && typeof p.ext.tabr === "string") e.right_tab = !p.ext.tabr ? "off" : ({ ".": "dots", "\u00b7": "middots", "_": "line", "-": "dashes", " ": "space" })[p.ext.tabr] || "dots";
      if (p.ext && Array.isArray(p.ext.grep) && p.ext.grep.length) e.grep = p.ext.grep.map(function (r) { return { grep: r.re, character_style: csName[r.cs] || r.cs }; });
      return e;
    });
    o.character_styles = (doc.cstyles || []).map(function (c) {
      var e = { name: csName[c.id] };
      alsoNames(c, e);
      if (c.base && csName[c.base]) e.based_on = csName[c.base];
      ["font", "b", "i", "u", "size", "caps", "track"].forEach(function (k) { if (c[k] !== undefined && c[k] !== "" && c[k] !== 0) e[k] = c[k]; });
      if (c.ext && c.ext.fam) e.family = c.ext.fam;
      styleLook(c, e);
      if (!e.color && c.color) e.color = c.color;
      return e;
    });
    o.masters = (doc.masters || []).map(function (m) { return msName[m.id]; });
    o.master_list = (doc.masters || []).map(function (m) { var e = { name: msName[m.id], prefix: m.pre }; if (m.ext && m.ext.base && msName[m.ext.base]) e.based_on = msName[m.ext.base]; return e; });
    o.swatches = (doc.swatches || []).map(function (w) { return { name: nameOf(w.name) || w.id, mode: w.mode, value: w.v }; });
    if (opts.fonts) o.fonts_in_use = opts.fonts;
    if (opts.problems) o.preflight = opts.problems;
    if (opts.livePf) o.preflight_now = opts.livePf;
    // E6: language, the linked Publishing title, editions, print checks
    var lgx = x.lang || "";
    o.language = lgx || (Out() && Out().lang(doc, pubTitles(opts.pub).filter(function (t0) { return t0.id === x.pub; })[0] || null)) || "";
    if (!lgx && o.language) o.language_from = "publishing_title";
    if (x.pub) { var pt = pubTitles(opts.pub).filter(function (t0) { return t0.id === x.pub; })[0]; o.publishing_title = pt ? pt.t || "" : "(not on this device)"; }
    o.bleed_sides_mm = { top: mm(b.t), bottom: mm(b.b), inside: mm(b.i), outside: mm(b.o) };
    o.editions = editionsOut(doc, opts.docs, opts.pub);
    o.print_checks = printChecksOut(doc, opts.livePf);
    o.greek_checks = greekChecksOut(doc);
    o.swatches.forEach(function (e, i) { var w = doc.swatches[i]; if (w && w.ext && w.ext.op) e.overprint = true; });
    // T6: the document's hyphenation exceptions
    if (Array.isArray(x.hyx) && x.hyx.length) o.hyph_exceptions = x.hyx.slice();
    if (opts.lastExport) o.last_export = opts.lastExport;
    // E2: each barcode with its ISBN, price code, place and size (its group's box)
    var bcs = [];
    doc.items.forEach(function (it) {
      var bc = it.ext && it.ext.bc;
      if (!bc || !pos[it.pg] || bcs.length >= 50) return;
      var g = it.grp ? doc.items.filter(function (x) { return x.grp === it.grp; }) : [it];
      var x0 = Math.min.apply(null, g.map(function (x) { return x.x; })), y0 = Math.min.apply(null, g.map(function (x) { return x.y; }));
      var x1 = Math.max.apply(null, g.map(function (x) { return x.x + x.w; })), y1 = Math.max.apply(null, g.map(function (x) { return x.y + x.h; }));
      var e = { page: pos[it.pg], isbn: bc.isbn, x_mm: mm(x0), y_mm: mm(y0), w_mm: mm(x1 - x0), h_mm: mm(y1 - y0), scale_percent: bc.sc, frames: g.map(function (x) { return x.id; }) };
      if (bc.add) e.price_code = bc.add;
      bcs.push(e);
    });
    if (bcs.length) o.barcodes = bcs;
    reviewOut(doc, o);
    if (opts.spelling) o.spelling = opts.spelling;
    return o;
  }


  // ---------- W2: styles, text frames, house pages ----------
  // A style by id or by any of its names (case and white space folded).
  function styleNamed(list, v) {
    if (!v) return null;
    var want = String(v).replace(/\s+/g, " ").trim().toLocaleLowerCase(), hit = null;
    (list || []).forEach(function (e) {
      if (hit) return;
      if (e.id === v) { hit = e; return; }
      var n = e.name, names = n && typeof n === "object" ? Object.keys(n).map(function (k) { return n[k]; }) : [n];
      names.forEach(function (x) { if (!hit && typeof x === "string" && x.replace(/\s+/g, " ").trim().toLocaleLowerCase() === want) hit = e; });
    });
    return hit;
  }
  function slugId(pre, name, list, idf) {
    var base = fold(name).replace(/[^a-z0-9]+/g, "").slice(0, 14);
    var id = base ? pre + "-ly" + base : (idf || M.newId)(pre);
    if (!(list || []).some(function (e) { return e.id === id; })) return id;
    return (idf || M.newId)(pre);
  }
  // defstyle: a paragraph (kind para) or character style made or
  // changed by name. Lengths in pt; nest_cs + nest_to: a nested style.
  // → number of styles made or changed (0 when nothing differs).
  // A font by the name list_fonts shows (Chris 2026-11-18: "defstyle
  // font Carlito"): the built-in families by key or name, a family the
  // document lists (setup.ext.fonts), or one Layout found before the
  // run (found: { key: entry }, from the disk or Fontsource, as
  // fonts.js match()). → { font, fam?, entry? } or null.
  var BUILT_FONT = { serif: "serif", sans: "sans", mono: "mono", notoserif: "serif", notosans: "sans", notosansmono: "mono" };
  var FAM_ID = /^(fs|uf)_[a-z0-9]+(_[a-z0-9]+)*$/;
  function fontKey(name) { return fold(name).replace(/[^a-z0-9]/g, ""); }
  function fontFor(doc, name, found) {
    var k = fontKey(name);
    if (!k) return null;
    if (BUILT_FONT[k]) return { font: BUILT_FONT[k] };
    var list = (doc.setup && doc.setup.ext && Array.isArray(doc.setup.ext.fonts)) ? doc.setup.ext.fonts : [];
    var e = list.filter(function (x) { return x && (x.id === name || fontKey(x.name) === k); })[0] || (found && found[k]) || null;
    if (!e || !FAM_ID.test(e.id)) return null;
    return { font: BUILT_FONT[e.fb] || "serif", fam: e.id, entry: e };
  }
  // The family in the document's list (setup.ext.fonts, at most 40):
  // → 1 when the list changed.
  function listFont(doc, e) {
    if (!e || !FAM_ID.test(e.id)) return 0;
    doc.setup.ext = doc.setup.ext || {};
    var list = Array.isArray(doc.setup.ext.fonts) ? doc.setup.ext.fonts : [];
    var o = { id: e.id, name: String(e.name || e.id).replace(/[\u0000-\u001F]/g, "").slice(0, 60), fb: BUILT_FONT[e.fb] || "serif" };
    if (e.id.indexOf("uf_") === 0) ["r", "b", "i", "bi"].forEach(function (v) { if (typeof e[v] === "string" && /^[0-9a-f]{64}\.ttf$/.test(e[v])) o[v] = e[v]; });
    var cur = list.filter(function (x) { return x && x.id === o.id; })[0];
    if (cur && JSON.stringify(cur) === JSON.stringify(o)) return 0;
    doc.setup.ext.fonts = list.filter(function (x) { return !x || x.id !== o.id; }).concat([o]).slice(-40);
    return 1;
  }
  var PS_SET = { size: 1, lead: 1, align: 1, track: 1, sb: 1, sa: 1, fi: 1, li: 1, ri: 1 };
  var RIGHT_TAB = { dots: ".", middots: "\u00b7", line: "_", dashes: "-", space: " ", off: null };
  function defStyle(doc, st, now, idf, env) {
    var para = st.kind !== "char", list = para ? doc.pstyles : doc.cstyles, pre = para ? "ps" : "cs";
    if (!st.name) return 0;
    var cur = styleNamed(list, st.name), made = 0;
    // GL-L5-GAPS 15: a name that found a style under its other language's name says so
    if (cur && env && env.notes && cur.name && typeof cur.name === "object" && cur.id !== st.name) {
      var shown = cur.name.en || cur.name.el || "", said = String(st.name).replace(/\s+/g, " ").trim();
      if (shown && shown.toLocaleLowerCase() !== said.toLocaleLowerCase()) {
        var nn = "defstyle: «" + said.slice(0, 40) + "» is the style " + shown + " (id " + cur.id + "); that style changed, no new one was made";
        if (env.notes.indexOf(nn) < 0) env.notes.push(nn);
      }
    }
    if (!cur) {
      cur = { id: slugId(pre, st.name, list, idf), m: now, name: String(st.name).slice(0, 60) };
      if (para) cur.base = "ps-base";
      list.push(cur); made = 1;
    }
    var set = {};
    if (st.base) { var b = styleNamed(list, st.base); if (b && b.id !== cur.id) set.base = b.id; }
    Object.keys(PS_SET).forEach(function (k) {
      if (!para && !{ size: 1, track: 1 }[k]) return;
      if (st[k] === undefined || st[k] === null || st[k] === "" || (typeof st[k] === "number" && st[k] < 0)) return;
      if ((k === "size" || k === "lead" || k === "track") && st[k] === 0) return;   // 0: as it is (as the style command)
      set[k] = st[k];
    });
    [["bold", "b"], ["ital", "i"], ["caps", "caps"], ["under", "u"]].forEach(function (kv) { var v = st[kv[0]]; if (v === "on" || v === "off") set[kv[1]] = v === "on" ? 1 : 0; });
    if (st.color) { var sw = swatchFor(doc, st.color, now); if (sw) set.color = sw; }
    var fam;   // undefined: as it is; "": a built-in; an id: that family
    if (st.font) {
      var ff = fontFor(doc, st.font, env && env.fonts);
      // before Layout looked (the card's preview) a family it may still find counts as a change
      if (!ff && !(env && env.prepared)) made = 1;
      else if (!ff) { if (env.notes) { var nf = "noFont: " + String(st.font).slice(0, 60); if (env.notes.indexOf(nf) < 0) env.notes.push(nf); } }
      else { set.font = ff.font; fam = ff.fam || ""; if (ff.entry) listFont(doc, ff.entry); }
    }
    var n = made;
    Object.keys(set).forEach(function (k) { if (cur[k] !== set[k]) { cur[k] = set[k]; n = 1; } });
    var x = cur.ext || {};
    if (fam !== undefined && (x.fam || "") !== fam) { if (fam) x.fam = fam; else delete x.fam; n = 1; }
    if (para && st.nest_cs && st.nest_cs !== "none") {
      var cs = styleNamed(doc.cstyles, st.nest_cs), to = String(st.nest_to || ":").slice(0, 4);
      if (cs) {
        var want = [{ cs: cs.id, to: to }];
        if (JSON.stringify(x.nest || null) !== JSON.stringify(want)) { x.nest = want; n = 1; }
      }
    }
    if (para && st.nest_cs === "none" && x.nest) { delete x.nest; n = 1; }
    if (para) {
      if (st.keep === "on" || st.keep === "off") { var kv2 = st.keep === "on" ? 1 : 0; if (x.kwn !== kv2) { x.kwn = kv2; n = 1; } }
      // GL-L5-GAPS 2: "any" is kept as said, so a style based on one that
      // starts a page can start anywhere (an empty value inherited it)
      if (st.brk && x.brk !== st.brk) { x.brk = st.brk; n = 1; }
      // GL-L5-GAPS 3: the fewest lines left at the foot of a column (orphans)
      // and carried over to the next (widows), 1-9 (0: as it is)
      if (st.orphans > 0 && x.orph !== st.orphans) { x.orph = st.orphans; n = 1; }
      if (st.widows > 0 && x.wid !== st.widows) { x.wid = st.widows; n = 1; }
      // T4: the most lines in a row ending in a hyphen (0 = no limit)
      if (st.hyph_lines >= 0 && x.hyl !== st.hyph_lines) { x.hyl = st.hyph_lines; n = 1; }
      if (st.hyph === "on" || st.hyph === "off") { var hv = st.hyph === "on" ? 1 : 0; if (x.hyph !== hv) { x.hyph = hv; n = 1; } }
      // E4: GREP styles (ext.grep [{ re, cs }] ≤ 10, LY-W5a) and the next style (ext.next)
      var note = function (k) { if (env && env.notes && env.notes.indexOf(k) < 0) env.notes.push(k); };
      if (st.grep_clear && x.grep) { delete x.grep; n = 1; }
      if (st.grep && st.grep_cs) {
        var gcs = styleNamed(doc.cstyles, st.grep_cs);
        if (!gcs) note("noStyle");
        else {
          var rules = (Array.isArray(x.grep) ? x.grep : []).filter(function (r) { return r && r.re !== st.grep; }).concat([{ re: String(st.grep), cs: gcs.id }]).slice(-10);
          if (JSON.stringify(rules) !== JSON.stringify(x.grep || [])) { x.grep = rules; n = 1; }
        }
      }
      // house style wave (inbox chat-20261212-8 #3): the line's last tab
      // is a right tab with a leader (designkit text.js ext.tabr)
      if (st.right_tab && RIGHT_TAB[st.right_tab] !== undefined) {
        var tr = RIGHT_TAB[st.right_tab];
        // off is kept as "" (none, also for contents layout_book makes)
        if (tr === null) tr = "";
        if (x.tabr !== tr) { x.tabr = tr; n = 1; }
      }
      // LY-HLVL: the heading level (outprof.js setLevel reads ext.lvl)
      if (typeof st.level === "number" && st.level >= 0 && st.level <= 3 && x.lvl !== Math.floor(st.level)) { x.lvl = Math.floor(st.level); n = 1; }
      // GL-L5-GAPS 6: its paragraphs name their section (render.js runningHeads)
      if (st.section === "on" && x.sec !== 1) { x.sec = 1; n = 1; }
      if (st.section === "off" && x.sec !== undefined) { delete x.sec; n = 1; }
      if (st.next) {
        if (/^none$/i.test(st.next)) { if (x.next) { delete x.next; n = 1; } }
        else {
          var nx = styleNamed(doc.pstyles, st.next);
          if (!nx || nx.id === "ps-base" || nx.id === cur.id) note("noStyle");
          else if (x.next !== nx.id) { x.next = nx.id; n = 1; }
        }
      }
    }
    // E4: small capitals and super- or subscript (ext.sc, ext.pos: text.js famOf)
    if (st.smallcaps === "on" || st.smallcaps === "off") { var scv = st.smallcaps === "on" ? 1 : 0; if (x.sc !== scv) { x.sc = scv; n = 1; } }
    if (st.position) {
      if (st.position === "normal") { if (x.pos) { delete x.pos; n = 1; } }
      else if (x.pos !== st.position) { x.pos = st.position; n = 1; }
    }
    if (Object.keys(x).length) cur.ext = x;
    if (n) M.touch(cur, now);
    return n;
  }
  // "#1a6fb0" (or a swatch's name) → a swatch id; a new RGB swatch is
  // made for a colour the document does not have.
  // ink (Γ6): a swatch's name, cmyk(c,m,y,k) in % (a CMYK swatch, made
  // once) or #rrggbb (an RGB one) → its id, "" = none
  function inkOf(v) {
    var s = String(v == null ? "" : v).trim(), m = /^cmyk\(([\d.]+),([\d.]+),([\d.]+),([\d.]+)\)$/i.exec(s.replace(/\s+/g, ""));
    if (m) { var c = [m[1], m[2], m[3], m[4]].map(Number); return c.every(function (x) { return isFinite(x) && x >= 0 && x <= 100; }) ? { mode: "cmyk", v: c } : null; }
    var h = /^#?([0-9a-f]{6})$/i.exec(s);
    if (h) { var hex = h[1].toLowerCase(); return { mode: "rgb", v: [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4), 16)], hex: hex }; }
    return null;
  }
  function swatchFor(doc, v, now) {
    var hit = styleNamed(doc.swatches, v);
    if (hit) return hit.id;
    var ink = inkOf(v);
    if (ink && ink.mode === "cmyk") {
      var sameK = (doc.swatches || []).filter(function (w) { return w.mode === "cmyk" && w.v && w.v.length === 4 && w.v.every(function (x, i) { return Math.abs(x - ink.v[i]) < 0.05; }); })[0];
      if (sameK) return sameK.id;
      var kid = "sw-k" + ink.v.map(function (x) { return String(Math.round(x * 10)); }).join("x");
      doc.swatches = doc.swatches || [];
      if (!doc.swatches.some(function (w) { return w.id === kid; })) doc.swatches.push({ id: kid, m: now, name: "C" + ink.v.join(" "), mode: "cmyk", v: ink.v });
      return kid;
    }
    var m = /^#?([0-9a-f]{6})$/i.exec(String(v).trim());
    if (!m) return "";
    var hex = m[1].toLowerCase(), rgb = [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4), 16)];
    var same = (doc.swatches || []).filter(function (w) { return w.mode === "rgb" && w.v && w.v[0] === rgb[0] && w.v[1] === rgb[1] && w.v[2] === rgb[2]; })[0];
    if (same) return same.id;
    var id = "sw-ly" + hex;
    doc.swatches = doc.swatches || [];
    if (!doc.swatches.some(function (w) { return w.id === id; })) doc.swatches.push({ id: id, m: now, name: "#" + hex, mode: "rgb", v: rgb });
    return id;
  }
  // A play's styles (spec item 18): cast list, act and scene headings,
  // dialogue with the speaker as a nested character style up to ":",
  // stage directions, songs. Names in the book's language (el / en).
  // i18n-inline-ok: style names that go into the document, in the book's language
  var PLAY = {
    el: { speaker: "Ομιλητής", cast_h: "Πρόσωπα (τίτλος)", cast: "Πρόσωπα", act: "Πράξη", scene: "Σκηνή", line: "Διάλογος", dir: "Σκηνική οδηγία", song: "Τραγούδι" },
    en: { speaker: "Speaker", cast_h: "Cast list heading", cast: "Cast list", act: "Act heading", scene: "Scene heading", line: "Dialogue", dir: "Stage direction", song: "Song" }
  };
  function playStyles(doc, lang, now) {
    var N = PLAY[lang] || PLAY.el, base = M.find(doc.pstyles, "ps-base") || {}, sz = base.size || 11, n = 0;
    function cs(key, o) { if (M.find(doc.cstyles, "cs-play" + key)) return; doc.cstyles.push(Object.assign({ id: "cs-play" + key, m: now, name: N[key] }, o)); n++; }
    function ps(key, o, x) { if (M.find(doc.pstyles, "ps-play" + key)) return; var e = Object.assign({ id: "ps-play" + key, m: now, name: N[key], base: "ps-base" }, o); if (x) e.ext = x; doc.pstyles.push(e); n++; }
    cs("speaker", { b: 1, caps: 1, track: 20 });
    ps("cast_h", { size: h5(sz * 1.25), b: 1, align: "c", sa: h5(sz) }, { kwn: 1, hyph: 0 });
    ps("cast", { sa: h5(sz * 0.3) }, { hyph: 0 });
    ps("act", { size: h5(sz * 1.6), b: 1, caps: 1, align: "c", sb: h5(sz * 2), sa: h5(sz) }, { kwn: 1, hyph: 0, brk: "page" });
    ps("scene", { size: h5(sz * 1.15), b: 1, align: "c", sb: h5(sz), sa: h5(sz * 0.5) }, { kwn: 1, hyph: 0 });
    ps("line", { sa: h5(sz * 0.35) }, { nest: [{ cs: "cs-playspeaker", to: ":" }] });
    ps("dir", { i: 1, li: h5(sz * 1.6), sa: h5(sz * 0.35) });
    ps("song", { i: 1, li: h5(sz * 3.2), sa: 0 }, { hyph: 0 });
    return n;
  }
  // Paragraphs as the model writes them: "[Style] text" picks the
  // paragraph style, "{Char style|text}" a character style; anything
  // else is text. → [{ ps, runs }]
  function parseParas(doc, list, def) {
    var dps = (def && styleNamed(doc.pstyles, def)) || null;
    return (list || []).map(function (raw) {
      var t = String(raw == null ? "" : raw), ps = dps ? dps.id : "ps-base";
      var m = /^\s*\[([^\[\]]{1,60})\]\s?/.exec(t);
      if (m) { var hit = styleNamed(doc.pstyles, m[1]); if (hit) { ps = hit.id; t = t.slice(m[0].length); } }
      var runs = [], re = /\{([^{}|]{1,60})\|([^{}]*)\}/g, at = 0, k;
      while ((k = re.exec(t))) {
        var c = styleNamed(doc.cstyles, k[1]);
        if (!c) continue;
        if (k.index > at) runs.push({ t: t.slice(at, k.index) });
        if (k[2]) runs.push({ t: k[2], cs: c.id });
        at = k.index + k[0].length;
      }
      if (at < t.length) runs.push({ t: t.slice(at) });
      return { ps: ps, runs: runs };
    });
  }
  // frame: a text frame with its own story on a page (1-based), at a
  // box in mm (x/y/w/h −1: the page's margins), above what is there.
  // → { id, story } or null
  // the commands' t|m|b (j as t: no vertical justify yet) → the model's t|c|b
  function vaOf(v) { return v === "m" || v === "c" ? "c" : v === "b" ? "b" : "t"; }
  function addFrame(doc, st, now, idf) {
    var nid = idf || M.newId, order = M.pagesInOrder(doc), pg = order[(st.page || 1) - 1];
    if (!pg) return null;
    var idx = order.indexOf(pg), mg = M.margins(doc, M.sideOf(doc, idx)), s = M.pageSize(doc, pg);
    var box = { x: mg.l, y: mg.t, w: s.w - mg.l - mg.r, h: s.h - mg.t - mg.b };
    var x = st.x >= 0 ? st.x * MM : box.x, y = st.y >= 0 ? st.y * MM : box.y;
    var w = st.w > 0 ? st.w * MM : (st.x >= 0 ? s.w - mg.r - x : box.w), h = st.h > 0 ? st.h * MM : (st.y >= 0 ? s.h - mg.b - y : box.h);
    var paras = parseParas(doc, st.lines, st.style);
    if (st.clear) clearPage(doc, pg.id, now);
    var sid = nid("st"), id = nid("it");
    doc.stories.push({ id: sid, m: now, h: [], paras: paras.length ? paras : [{ ps: "ps-base", runs: [] }] });
    var z = doc.items.reduce(function (a, it) { return it.pg === pg.id ? Math.max(a, it.z || 0) : a; }, 0) + 16;
    var it = { id: id, m: now, t: "text", pg: pg.id, story: sid, x: r3(x), y: r3(y), w: r3(Math.max(5, w)), h: r3(Math.max(5, h)), z: z,
               cols: st.ncol || 1, gut: r3((st.gut >= 0 ? st.gut : 5) * MM), ins: r3((st.ins > 0 ? st.ins : 0) * MM), va: vaOf(st.va), sw: 0 };
    if (st.fill) { var f = swatchFor(doc, st.fill, now); if (f) it.fill = f; }
    if (st.opacity >= 0 && st.opacity < 100) it.op = st.opacity;
    if (typeof st.rot === "number" && rotOf(st.rot)) it.rot = rotOf(st.rot);   // Γ4: e.g. a spine's title, 90 or -90
    doc.items.push(it);
    return { id: id, story: sid };
  }
  // framemod (Chris 2026-11-18, P0): frames by id (as the document's
  // frames list shows them) get a new place or size (mm from the page's
  // top left, -1 = as it is), columns, gutter, inset, vertical
  // alignment, fill (nofill: none), opacity; del removes them (a story
  // goes with its last frame, its text stays in the other frames of the
  // chain). → the number of frames changed.
  function modFrame(doc, ids, st, now) {
    var n = 0, gone = {};
    if (!doc.tombs) doc.tombs = {};
    ids.forEach(function (id) {
      var it = M.find(doc.items, id);
      if (!it) return;
      if (st.del) { gone[it.id] = it; n++; return; }
      var set = {};
      // LY-BLEEDXY (Chris 2026-11-29, point 3 of the second list): x and y
      // may go into the bleed and slug, down to −(bleed + slug) of that
      // edge (-1 exactly still means "as it is"); w and h up to the trim
      // plus both bleeds and slugs
      var lim = outLimits(doc, it);
      ["x", "y"].forEach(function (k) { if (typeof st[k] === "number" && st[k] !== -1 && st[k] > -1000) set[k] = r3(Math.max(k === "x" ? lim.x : lim.y, st[k] * MM)); });
      ["w", "h"].forEach(function (k) { if (st[k] > 0) set[k] = r3(Math.min(k === "w" ? lim.w : lim.h, Math.max(1, st[k] * MM))); });
      // the page it goes to (LY-PLACE): x and y stay as they are on it
      if (st.page > 0 && !M.find(doc.masters || [], it.pg)) {
        var tp = M.pagesInOrder(doc)[st.page - 1];
        if (tp && tp.id !== it.pg) set.pg = tp.id;
      }
      if (it.t === "text") {
        if (st.ncol > 0) set.cols = st.ncol;
        if (st.gut >= 0) set.gut = r3(st.gut * MM);
        if (st.ins >= 0) set.ins = r3(st.ins * MM);
        if (st.va) set.va = vaOf(st.va);
      }
      if (st.fill) { var f = swatchFor(doc, st.fill, now); if (f) set.fill = f; }
      if (st.opacity >= 0) set.op = st.opacity;
      // E3: an outline and corners on any frame (text and pictures too)
      if (st.stroke) { var sk = swatchFor(doc, st.stroke, now); if (sk) { set.stroke = sk; if (!(st.sw >= 0) && !(it.stroke && it.sw > 0)) set.sw = 1; } }
      if (st.sw >= 0) set.sw = r3(st.sw);
      if (st.corner >= 0 && it.t !== "line" && it.t !== "ell" && it.t !== "path") set.r = r3(st.corner * MM);
      if (typeof st.rot === "number" && st.rot > -999 && rotOf(st.rot) !== (it.rot || 0)) set.rot = rotOf(st.rot);   // Γ4: around the frame's centre (x y w h stay)
      var k = 0;
      Object.keys(set).forEach(function (key) { if (it[key] !== set[key]) { it[key] = set[key]; k = 1; } });
      if (st.nofill && it.fill) { delete it.fill; k = 1; }
      if (st.nostroke && it.stroke) { delete it.stroke; k = 1; }
      if (st.opacity === 100 && it.op !== undefined) { delete it.op; k = 1; }
      if (st.order && zOrder(doc, it, st.order)) k = 1;
      if (k) { M.touch(it, now); n++; }
    });
    var ids2 = Object.keys(gone);
    if (ids2.length) {
      var stories = {};
      doc.items = doc.items.filter(function (it) {
        if (!gone[it.id]) return true;
        doc.tombs[it.id] = Math.max(now, doc.tombs[it.id] || 0);
        if (it.story) stories[it.story] = 1;
        return false;
      });
      doc.items.forEach(function (it) { if (it.story) delete stories[it.story]; });
      doc.stories = doc.stories.filter(function (sx) {
        if (!stories[sx.id]) return true;
        doc.tombs[sx.id] = Math.max(now, doc.tombs[sx.id] || 0);
        return false;
      });
    }
    return n;
  }
  // LY-BLEEDXY: how far a frame may reach out of the trim, in points:
  // { x, y } the lowest top-left corner, { w, h } the largest size
  // GATE-ONCE (Chris 2026-11-29 A1): Undo of an Assistant change after the
  // document changed since. The pages the change removed (in `before`,
  // gone from `cur`) come back with their frames, stories and guides, at
  // their old places among the pages still there; nothing else in `cur`
  // changes. → { doc, n: pages brought back } (doc a copy; n 0 = none)
  function pagesBack(cur, before, now) {
    var out = JSON.parse(JSON.stringify(cur)), n = 0;
    if (!before || !Array.isArray(before.pages)) return { doc: out, n: 0 };
    var have = {}, gone = {};
    out.pages.forEach(function (p) { have[p.id] = 1; });
    before.pages.forEach(function (p) { if (!have[p.id]) gone[p.id] = 1; });
    if (!Object.keys(gone).length) return { doc: out, n: 0 };
    out.tombs = out.tombs || {};
    var back = function (coll, x) { var c = JSON.parse(JSON.stringify(x)); delete out.tombs[c.id]; M.touch(c, now); coll.push(c); };
    var items = {}, stories = {}, guides = {};
    out.items.forEach(function (it) { items[it.id] = 1; });
    (out.stories || []).forEach(function (st) { stories[st.id] = 1; });
    (out.guides || []).forEach(function (g) { guides[g.id] = 1; });
    before.pages.forEach(function (p) { if (gone[p.id]) { back(out.pages, p); n++; } });
    before.items.forEach(function (it) {
      if (!gone[it.pg] || items[it.id]) return;
      back(out.items, it);
      if (it.t === "text" && it.story && !stories[it.story]) {
        var st = (before.stories || []).filter(function (x) { return x.id === it.story; })[0];
        if (st) { out.stories = out.stories || []; back(out.stories, st); stories[st.id] = 1; }
      }
    });
    (before.guides || []).forEach(function (g) { if (gone[g.pg] && !guides[g.id]) { out.guides = out.guides || []; back(out.guides, g); } });
    // their old places: after the page that came before them then
    var bo = M.pagesInOrder(before).map(function (p) { return p.id; });
    var order = M.pagesInOrder(cur).map(function (p) { return p.id; });
    bo.forEach(function (id, i) {
      if (!gone[id]) return;
      var at = 0;
      for (var j = i - 1; j >= 0; j--) { var k = order.indexOf(bo[j]); if (k >= 0) { at = k + 1; break; } }
      order.splice(at, 0, id);
    });
    order.forEach(function (id, i) {
      var p = M.find(out.pages, id);
      if (p && p.pos !== (i + 1) * 1024) { p.pos = (i + 1) * 1024; M.touch(p, now); }
    });
    return { doc: out, n: n };
  }
  // swatch (Γ6): a swatch `name` made, or changed to `value` (cmyk(...) or #rrggbb) → 0 | 1
  function setSwatch(doc, st, now) {
    var ink = inkOf(st.value), name = String(st.name || "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (!ink || !name) return 0;
    doc.swatches = doc.swatches || [];
    var sw = styleNamed(doc.swatches, name);
    if (sw) {
      if (sw.mode === ink.mode && JSON.stringify(sw.v) === JSON.stringify(ink.v)) return 0;
      sw.mode = ink.mode; sw.v = ink.v.slice(); M.touch(sw, now);
      return 1;
    }
    doc.swatches.push({ id: M.newId("sw"), m: now, name: name, mode: ink.mode, v: ink.v.slice() });
    return 1;
  }
  // LY-RATIO (Δ2): the aspect lock beside W and H. Kept on the frame
  // (ext.ar 1 | 0); without it a picture is locked, anything else not.
  function ratioLocked(it) {
    if (!it || it.t === "line") return false;
    var v = it.ext && it.ext.ar;
    return v === 1 || v === 0 ? v === 1 : it.t === "img";
  }
  // A typed W or H (`key`, points) → the new { w, h } (the other side
  // follows when the lock is on)
  function sizeTyped(it, key, val, locked) {
    var w = it.w, h = it.h, v = Math.max(1, val);
    if (key === "w") { if (locked && w > 0) h = Math.max(1, h * v / w); w = v; }
    else { if (locked && h > 0) w = Math.max(1, w * v / h); h = v; }
    return { w: w, h: h };
  }
  // LY-ROT (Δ4): the rotate handle's angle; it snaps to 0, 45, 90, 135,
  // 180 … within 4° without Shift, Shift gives 15° steps
  function rotSnap(ang, shift) {
    var a = ((ang + 540) % 360) - 180;
    if (shift) a = Math.round(a / 15) * 15;
    else { var n = Math.round(a / 45) * 45; if (Math.abs(a - n) <= 4) a = n; }
    return rotOf(a);
  }
  // rot (Γ4): degrees → (-180, 180], one decimal
  function rotOf(v) { var a = ((+v % 360) + 360) % 360; if (a > 180) a -= 360; return Math.round(a * 10) / 10; }
  function outLimits(doc, it) {
    var order = M.pagesInOrder(doc), idx = -1;
    for (var i = 0; i < order.length; i++) if (order[i].id === it.pg) { idx = i; break; }
    var side = idx >= 0 ? M.sideOf(doc, idx) : "R", bl = M.bleeds(doc, side), sl = M.slugOf(doc);
    var sz = M.pageSize(doc, idx >= 0 ? order[idx] : null);
    return { x: -(bl.l + sl), y: -(bl.t + sl), w: sz.w + bl.l + bl.r + 2 * sl, h: sz.h + bl.t + bl.b + 2 * sl };
  }
  // LY-PLACE (framemod order): front | back | forward | backward among the
  // frames of its page (and that page's side) → true if it moved
  function zOrder(doc, it, how) {
    var on = doc.items.filter(function (x) { return x.pg === it.pg && (!it.side || !x.side || x.side === it.side); })
      .sort(function (a, b) { return (a.z || 0) - (b.z || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
    var at = on.indexOf(it);
    if (at < 0) return false;
    var hi = on.reduce(function (a, x) { return Math.max(a, x.z || 0); }, 0), lo = on.reduce(function (a, x) { return Math.min(a, x.z || 0); }, 0);
    if (how === "front") { if (at === on.length - 1) return false; it.z = hi + 16; return true; }
    if (how === "back") { if (at === 0) return false; it.z = lo - 16; return true; }
    var other = on[how === "forward" ? at + 1 : at - 1];
    if (!other) return false;
    var z1 = it.z || 0, z2 = other.z || 0;
    if (z1 === z2) z2 = how === "forward" ? z1 + 1 : z1 - 1;
    it.z = z2; other.z = z1;
    M.touch(other, Date.now());
    return true;
  }
  // LY-PLACE (Chris 2026-11-29, point 2 of the second list): a picture as a
  // free frame on top of page `page` (1 = the first): x y w h in mm from the
  // page's top-left corner (-1: centred; w or h -1 keeps the picture's
  // proportions; both -1 = the width between the margins); x y may go into
  // the bleed and slug; fit fit | fill. → the new frame's id, or ""
  function placeFree(doc, st, pic, now, idf) {
    var order = M.pagesInOrder(doc), pg = order[(st.page || 1) - 1];
    if (!pg || !pic || !pic.a || !(pic.iw > 0) || !(pic.ih > 0)) return "";
    var idx = order.indexOf(pg), side = M.sideOf(doc, idx), sz = M.pageSize(doc, pg), mg = M.margins(doc, side);
    var w = st.w > 0 ? st.w * MM : 0, h = st.h > 0 ? st.h * MM : 0;
    if (st.fit === "frame" && w && h) h = 0;                   // frame: the frame takes the picture's proportions
    if (!w && !h) w = Math.max(36, sz.w - mg.l - mg.r);
    if (!w) w = h * pic.iw / pic.ih;
    if (!h) h = w * pic.ih / pic.iw;
    var it = { id: (idf || M.newId)("it"), m: now, t: "img", pg: pg.id, x: 0, y: 0, w: 1, h: 1, a: pic.a, nm: String(pic.nm || "").slice(0, 120),
               iw: pic.iw, ih: pic.ih, fit: st.fit === "fill" ? "fill" : "fit", ix: 0, iy: 0, isc: 1, sw: 0, z: 0 };
    if (pic.lc) it.ext = { lc: 1 };
    var lim = outLimits(doc, it);
    w = Math.min(lim.w, Math.max(1, w)); h = Math.min(lim.h, Math.max(1, h));
    it.w = r3(w); it.h = r3(h);
    it.x = r3(typeof st.x === "number" && st.x !== -1 && st.x > -1000 ? Math.max(lim.x, st.x * MM) : (sz.w - w) / 2);
    it.y = r3(typeof st.y === "number" && st.y !== -1 && st.y > -1000 ? Math.max(lim.y, st.y * MM) : (sz.h - h) / 2);
    it.z = doc.items.filter(function (x) { return x.pg === pg.id; }).reduce(function (a, x) { return Math.max(a, x.z || 0); }, 0) + 16;
    doc.items.push(it);
    return it.id;
  }
  // Everything on a page goes (tombstones, so the deletion syncs); a
  // story goes with its last frame.
  function clearPage(doc, pgId, now) {
    var gone = 0, left = {};
    if (!doc.tombs) doc.tombs = {};
    doc.items = doc.items.filter(function (it) {
      if (it.pg !== pgId) return true;
      doc.tombs[it.id] = Math.max(now, doc.tombs[it.id] || 0); gone++;
      if (it.story) left[it.story] = 1;
      return false;
    });
    doc.items.forEach(function (it) { if (it.story) delete left[it.story]; });
    doc.stories = doc.stories.filter(function (s) {
      if (!left[s.id]) return true;
      doc.tombs[s.id] = Math.max(now, doc.tombs[s.id] || 0);
      return false;
    });
    return gone;
  }
  // retext: replace the paragraphs of a story (by id, or the story of
  // a frame id) with new ones.
  function setStory(doc, st, now) {
    var sid = st.story, fr = !sid && st.frame ? M.find(doc.items, st.frame) : null;
    if (fr && fr.t === "text") sid = fr.story;
    var story = sid && M.find(doc.stories, sid);
    if (!story) return 0;
    var paras = parseParas(doc, st.lines, st.style);
    story.paras = paras.length ? paras : [{ ps: "ps-base", runs: [] }];
    M.touch(story, now);
    return 1;
  }

  // table (LY-W12): a table into a story (story id, or a frame of it):
  // rows "a | b | c", header rows repeated, after paragraph after_para
  // (0 = the end); replace n = the story's n-th table becomes this one.
  // → 1 placed, 0 not
  // object effects (LY-W14) on frames by id: a field below 0 (or
  // null) leaves that part as it is; an opacity of 0 takes a shadow or
  // glow off, a soft edge of 0 takes it off, blend "normal" takes the
  // blend mode off. → frames changed
  function setEffects(doc, ids, st, now) {
    var n = 0, keep = function (v) { return v === undefined || v === null || v === "" || v < 0; };
    ids.forEach(function (id) {
      var it = M.find(doc.items, id);
      if (!it || it.lock) return;
      var before = JSON.stringify((it.ext && it.ext.fx) || {});
      var fx = JSON.parse(before);
      // fk: the key in ext.fx, pre: the command's field prefix
      var part = function (fk, pre, def, fields) {
        // an offset below 0 is a value (the command leaves out one to keep)
        var kp = function (f) { var v = st[f[0]]; return f[1] === "x" || f[1] === "y" ? v === undefined || v === null || v === "" : keep(v); };
        var touched = fields.some(function (f) { return !kp(f); }) || !!st[pre + "_color"];
        if (!touched) return;
        var o = Object.assign({}, def, fx[fk] || {});
        fields.forEach(function (f) { if (!kp(f)) o[f[1]] = st[f[0]]; });
        if (st[pre + "_color"]) { var c = swatchFor(doc, st[pre + "_color"], now); if (c) o.c = c; }
        if (o.o > 0) fx[fk] = o; else delete fx[fk];
      };
      part("sh", "shadow", { x: 3, y: 3, b: 4, c: "", o: 50 }, [["shadow_x", "x"], ["shadow_y", "y"], ["shadow_blur", "b"], ["shadow_opacity", "o"]]);
      part("gl", "glow", { b: 6, c: "", o: 60 }, [["glow_blur", "b"], ["glow_opacity", "o"]]);
      if (!keep(st.soft_edges) && it.t === "img") { if (st.soft_edges > 0) fx.fe = st.soft_edges; else delete fx.fe; }
      if (st.blend) { if (st.blend === "normal") delete fx.bm; else fx.bm = st.blend; }
      if (JSON.stringify(fx) === before) return;
      var x = Object.assign({}, it.ext || {});
      if (Object.keys(fx).length) x.fx = fx; else delete x.fx;
      if (Object.keys(x).length) it.ext = x; else delete it.ext;
      M.touch(it, now);
      n++;
    });
    return n;
  }

  function addTable(doc, st, now) {
    var TB = Tb(), sid = st.story, fr = !sid && st.frame ? M.find(doc.items, st.frame) : null;
    if (fr && fr.t === "text") sid = fr.story;
    var story = sid && M.find(doc.stories, sid);
    if (!story || !TB) return 0;
    var grid = (st.rows || []).map(function (r) { return String(r == null ? "" : r).split("|").map(function (c) { return c.trim().replace(/\\n/g, "\n"); }); });
    var tb = TB.fromGrid(grid, { hdr: st.header > 0 });
    if (!tb) return 0;
    tb.hdr = Math.max(0, Math.min(tb.rows.length - 1, st.header | 0));
    var ws = String(st.widths || "").trim().split(/[\s,;]+/).map(Number).filter(function (v) { return v > 0; });
    if (ws.length === tb.cols.length) tb.cols = ws;
    if (st.rule >= 0) tb.bw = st.rule;
    if (st.padding >= 0) tb.pad = st.padding;
    if (st.header_fill) { var hf = swatchFor(doc, st.header_fill, now); if (hf) tb.hf = hf; }
    if (st.rule_color) { var bc = swatchFor(doc, st.rule_color, now); if (bc) tb.bc = bc; }
    if (st.repeat === 0) tb.rep = 0;
    tb = TB.norm(tb);
    if (!tb) return 0;
    var ps = (st.style && styleNamed(doc.pstyles, st.style)) || null;
    var paras = story.paras, para = { ps: ps ? ps.id : "ps-base", runs: [], ext: { tbl: tb } };
    if (st.replace > 0) {
      var k = 0, at = -1;
      paras.forEach(function (p, i) { if (p.ext && p.ext.tbl && ++k === st.replace) at = i; });
      if (at < 0) return 0;
      if (!ps) para.ps = paras[at].ps;
      paras[at] = Object.assign({}, paras[at], { ps: para.ps, ext: Object.assign({}, paras[at].ext, { tbl: tb }) });
    } else {
      var n = st.after_para > 0 ? Math.min(st.after_para, paras.length) : paras.length;
      // an empty story's one empty paragraph gives way
      if (paras.length === 1 && !paras[0].runs.length && !paras[0].ext) { paras.length = 0; n = 0; }
      paras.splice(n, 0, para);
    }
    if (M.tableLevel(doc) > 1) { doc.setup.ext = Object.assign({}, doc.setup.ext || {}); if (!(doc.setup.ext.mv >= 3)) { doc.setup.ext.mv = 3; doc.m = Math.max(now, (doc.m || 0) + 1); } }
    M.touch(story, now);
    return 1;
  }

  // Pages of another document `src` copied into `doc` (house_pages,
  // combine): items moved as a designer would to the new trim (retrim.js),
  // stories copied, the styles and swatches they need brought along.
  // → { copy(page) → the new page (pos 0: the caller renumbers), stories, items }
  function pageCopier(doc, house, now, nid) {
    var sx = doc.setup.w / house.setup.w, sy = doc.setup.h / house.setup.h, k = Math.min(sx, sy), RT = retrimLib();
    var have = {};
    ["pstyles", "cstyles", "swatches"].forEach(function (list) { (doc[list] || []).forEach(function (e) { have[e.id] = 1; }); });
    function needStyle(list, id) {
      var seen = 0;
      while (id && !have[id] && seen++ < 16) {
        var e = M.find(house[list] || [], id);
        if (!e) return;
        var c = JSON.parse(JSON.stringify(e)); c.m = now;
        doc[list] = doc[list] || [];
        doc[list].push(c); have[id] = 1;
        if (c.color) needStyle("swatches", c.color);
        id = c.base;
      }
    }
    var stories = [], items = [], sMap = {};      // a story threaded over several frames is copied once
    function copyPage(p) {
      var np = { id: nid("pg"), m: now, pos: 0, ms: M.find(doc.masters, p.ms) ? p.ms : "" };
      house.items.forEach(function (it) {
        if (it.pg !== p.id) return;
        var c = JSON.parse(JSON.stringify(it));
        c.id = nid("it"); c.pg = np.id; c.m = now;
        if (RT && !it.rot) {
          // as a designer would move it (LY-W8, layout/retrim.js)
          var sd = it.side || "R", nr = RT.mapRect({ x: it.x, y: it.y, w: it.w, h: it.h }, RT.pageOf(house.setup, sd), RT.pageOf(doc.setup, sd), RT.kindOf(it));
          c.x = r3(nr.x); c.y = r3(nr.y); c.w = r3(nr.w); c.h = r3(nr.h);
        } else {
          c.x = r3(c.x * sx); c.y = r3(c.y * sy); c.w = r3(c.w * (c.t === "text" ? sx : k)); c.h = r3(c.h * (c.t === "text" ? sy : k));
          if (c.t === "img" || c.t === "rect" || c.t === "ell" || c.t === "path") { c.x = r3(it.x * sx + (it.w * sx - c.w) / 2); c.y = r3(it.y * sy + (it.h * sy - c.h) / 2); }
        }
        if (c.fill) needStyle("swatches", c.fill);
        if (c.stroke) needStyle("swatches", c.stroke);
        if (c.t === "text") {
          if (sMap[it.story]) c.story = sMap[it.story];
          else {
            var s0 = M.find(house.stories, it.story);
            if (!s0) return;
            var sc = JSON.parse(JSON.stringify(s0)); sc.id = nid("st"); sc.m = now; sc.h = [];
            sc.paras.forEach(function (pa) { needStyle("pstyles", pa.ps); (pa.runs || []).forEach(function (r) { if (r.cs) needStyle("cstyles", r.cs); }); });
            c.story = sMap[it.story] = sc.id;
            stories.push(sc);
          }
        }
        items.push(c);
      });
      return np;
    }
    return { copy: copyPage, stories: stories, items: items };
  }
  // combine (Γ9, Chris 2026-11-29): parts put together into one book, e.g.
  // an eBook of cover, inner cover, body, inner back and back. segs, in
  // order: { pics: [{ a, iw, ih, nm, lc? }] } (pictures or the pages of a
  // PDF / Scribus / InDesign file Layout drew, one page each, framed by
  // `fit`) or { src: a document, ids: [its page ids] } (copied as they
  // are, moved to this trim). at end | start | before | after page `page`.
  // → the number of pages added
  function combinePages(doc, segs, st, now, idf) {
    var nid = idf || M.newId, order = M.pagesInOrder(doc), room = M.MAX_PAGES - order.length;
    var at = st.at === "start" ? 0 : st.at === "before" && st.page ? st.page - 1 : st.at === "after" && st.page ? st.page : order.length;
    at = Math.max(0, Math.min(order.length, at));
    var like = order[Math.max(0, at - 1)] || order[0], add = [], pics = [], copiers = [];
    (segs || []).forEach(function (sg) {
      if (sg && sg.src && Array.isArray(sg.ids)) {
        var cp = pageCopier(doc, sg.src, now, nid);
        copiers.push(cp);
        sg.ids.forEach(function (id) { var p = M.find(sg.src.pages, id); if (p && add.length < room) add.push(cp.copy(p)); });
      } else if (sg && Array.isArray(sg.pics)) {
        sg.pics.forEach(function (pic) {
          if (add.length >= room || !pic || !pic.a) return;
          var pg = { id: nid("pg"), m: now, pos: 0, ms: like ? like.ms : "" };
          add.push(pg); pics.push([pg, pic]);
        });
      }
    });
    if (!add.length) return 0;
    order.splice.apply(order, [at, 0].concat(add));
    renumber(order, now);
    doc.pages = order;
    copiers.forEach(function (cp) { doc.items = doc.items.concat(cp.items); doc.stories = doc.stories.concat(cp.stories); });
    var z = doc.items.reduce(function (a, it) { return Math.max(a, it.z || 0); }, 0);
    pics.forEach(function (pp) {
      var pg = pp[0], p = pp[1], f = frameFor(doc, M.sideOf(doc, order.indexOf(pg)), st.fit || "proportional", pg);
      var it = { id: nid("it"), m: now, t: "img", pg: pg.id, x: r3(f.x), y: r3(f.y), w: r3(f.w), h: r3(f.h), a: p.a, nm: String(p.nm || "").slice(0, 120),
                 iw: p.iw, ih: p.ih, fit: f.fit, sw: 0, z: (z += 16) };
      if (p.lc) it.ext = { lc: 1 };
      if (p.pp) it.ext = Object.assign(it.ext || {}, { pp: p.pp });
      doc.items.push(it);
    });
    return add.length;
  }
  // "doc:<name>[#a-b]" / "<path>[#a-b]" → { doc: name | "", path, from, to }
  function combinePart(s) {
    var v = String(s || "").trim(), m = /#(\d{1,4})(?:-(\d{1,4}))?$/.exec(v), from = 1, to = 0;
    if (m) { from = Math.max(1, +m[1]); to = m[2] ? Math.max(from, +m[2]) : from; v = v.slice(0, m.index).trim(); }
    var d = /^doc:\s*(.+)$/i.exec(v);
    return { doc: d ? d[1].trim() : "", path: d ? "" : v, from: from, to: to };
  }
  // house_pages: the front and back pages of a house style document
  // (LY-HS: pages before / after its body page) copied into the book,
  // scaled to its trim, their fields ({title} {author} …) filled from
  // meta; blank pages pad the book to a multiple of `pad` (before the
  // back pages), and with keep the first page of the book keeps its
  // side. → { front, back, blank }
  function housePages(doc, house, meta, st, now, idf, fill) {
    var nid = idf || M.newId, out = { front: 0, back: 0, blank: 0 };
    if (!house) return out;
    var HL = houseLib(), front, back;
    if (HL && HL.pageRoles) {
      // its pages' parts worked out from what is on them (chat-20261212-7 #2)
      var pr = HL.pageRoles(house);
      front = pr.filter(function (r) { return r.role === "front"; }).map(function (r) { return r.pg; });
      back = pr.filter(function (r) { return r.role === "back"; }).map(function (r) { return r.pg; });
    } else {
      var ho = M.pagesInOrder(house), bi = -1;
      ho.forEach(function (p, i) { if (bi < 0 && p.ext && p.ext.hs === "body") bi = i; });
      front = bi < 0 ? ho.slice() : ho.slice(0, bi); back = bi < 0 ? [] : ho.slice(bi + 1);
    }
    if (st.where === "front") back = [];
    if (st.where === "back") front = [];
    if (st.where === "none") { front = []; back = []; }
    var cp = pageCopier(doc, house, now, nid), copyPage = cp.copy, stories = cp.stories, items = cp.items;
    var F = front.map(copyPage), B = back.map(copyPage);
    var order = M.pagesInOrder(doc);
    var lead = F.slice();
    if (st.keep && doc.setup.facing && F.length % 2 === 1) { lead.push({ id: nid("pg"), m: now, pos: 0, ms: order[0] ? order[0].ms : "" }); out.blank++; }
    var total = lead.length + order.length + B.length, pad = st.pad || 0, fillN = pad > 1 ? (pad - total % pad) % pad : 0;
    fillN = Math.min(fillN, M.MAX_PAGES - total);
    var mid = [];
    for (var i = 0; i < fillN; i++) mid.push({ id: nid("pg"), m: now, pos: 0, ms: order.length ? order[order.length - 1].ms : "" });
    out.blank += mid.length;
    var all = lead.concat(order, mid, B).slice(0, M.MAX_PAGES);
    renumber(all, now);
    doc.pages = all;
    doc.items = doc.items.concat(items);
    doc.stories = doc.stories.concat(stories);
    if (fill && meta) { var tmp = { stories: stories }; fill(tmp, meta); }
    out.front = F.length; out.back = B.length;
    return out;
  }

  // ---------- W3: pages, sections and masters ----------
  // section: page `page` (1-based) opens a section: start (−1 = the
  // count goes on), numstyle 1|i|I|a|A, prefix; off removes it.
  function setSection(doc, st, now) {
    var pg = M.pagesInOrder(doc)[(st.page || 1) - 1];
    if (!pg) return 0;
    var x = pg.ext || {}, before = JSON.stringify(x.sec || null);
    if (st.off) delete x.sec;
    else x.sec = { n: st.start >= 0 ? st.start : -1, f: st.numstyle || "1", pre: String(st.prefix || "").slice(0, 8) };
    if (JSON.stringify(x.sec || null) === before) return 0;
    if (Object.keys(x).length) pg.ext = x; else delete pg.ext;
    M.touch(pg, now);
    return 1;
  }
  // picture (W4): the picture frames `ids` (or every picture on the
  // pages `want` picks): flip none|h|v|hv, corner radius (pt, −1 = as
  // it is), fit fit|fill|frame (frame: the frame takes the picture's
  // proportions, keeping its width), adj colour corrections (W4b: a
  // record as R.adjNorm reads, merged by kind, or "none"). → number
  // changed
  function setPicture(doc, ids, want, st, now) {
    var on = {}, n = 0;
    if (want) M.pagesInOrder(doc).forEach(function (p, i) { if (want(i + 1)) on[p.id] = 1; });
    var pick = ids && ids.length ? function (it) { return ids.indexOf(it.id) >= 0; } : function (it) { return !!on[it.pg]; };
    doc.items.forEach(function (it) {
      if (it.t !== "img" || it.lock || !pick(it)) return;
      var before = JSON.stringify([it.ext && it.ext.fl, it.ext && it.ext.adj, it.r, it.fit, it.w, it.h, it.isc, it.ix, it.iy, it.ext && it.ext.alt, it.ext && it.ext.deco]);
      if (st.flip) {
        var x = it.ext || {};
        if (st.flip === "none") delete x.fl; else x.fl = st.flip;
        if (Object.keys(x).length) it.ext = x; else delete it.ext;
      }
      // colour corrections (W4b): "none" takes them all off; a record
      // sets the corrections it names (one that changes nothing goes)
      if (st.adj) {
        var R = Rd(), xa = it.ext || {};
        if (st.adj === "none") delete xa.adj;
        else if (R && typeof st.adj === "object") {
          var na = Object.assign({}, R.adjNorm(xa.adj) || {}, st.adj);
          na = R.adjNorm(na);
          if (na) xa.adj = na; else delete xa.adj;
        }
        if (Object.keys(xa).length) it.ext = xa; else delete it.ext;
      }
      if (st.corner >= 0) it.r = r3(Math.min(st.corner, Math.min(it.w, it.h) / 2));
      if (st.fit === "fit" || st.fit === "fill") { it.fit = st.fit; it.ix = 0; it.iy = 0; it.isc = 1; }
      else if (st.fit === "frame" && it.iw && it.ih) { it.h = r3(it.w * it.ih / it.iw); it.fit = "fill"; it.ix = 0; it.iy = 0; it.isc = 1; }
      if (it.ext && it.ext.iscy !== undefined && st.fit) { delete it.ext.iscy; if (!Object.keys(it.ext).length) delete it.ext; }
      // half (AS-SEE wave, Chris 2026-11-27: the ebook's covers and
      // endpapers from the cover spreads): the picture fills the frame
      // and shows that side of it; the file stays whole
      if (st.half && it.iw > 0 && it.ih > 0) {
        var hs = Math.max(it.w / it.iw, it.h / it.ih), hw = it.iw * hs, hh = it.ih * hs;
        hs = Math.max(0.001, Math.ceil(hs * 1000) / 1000); hw = it.iw * hs; hh = it.ih * hs;   // the model keeps 3 decimals: up, so it still fills
        it.fit = "custom"; it.isc = hs;
        it.ix = r3(st.half === "left" ? 0 : st.half === "right" ? it.w - hw : (it.w - hw) / 2);
        it.iy = r3(st.half === "top" ? 0 : st.half === "bottom" ? it.h - hh : (it.h - hh) / 2);
        if (it.ext && it.ext.iscy !== undefined) { delete it.ext.iscy; if (!Object.keys(it.ext).length) delete it.ext; }
      }
      // LY-HALF2: a panel of a cover spread's picture (fractions of the
      // picture) fills the frame, centred: the back or front cover
      // without the spine, or the spine alone
      var pn = typeof st.panel === "function" && it.iw > 0 && it.ih > 0 ? st.panel(it.iw, it.ih) : null;
      if (pn && pn.r > pn.l && pn.b > pn.t) {
        var pw0 = it.iw * (pn.r - pn.l), ph0 = it.ih * (pn.b - pn.t);
        var ps = Math.max(0.001, Math.ceil(Math.max(it.w / pw0, it.h / ph0) * 1000) / 1000);
        it.fit = "custom"; it.isc = ps;
        it.ix = r3(-pn.l * it.iw * ps + (it.w - pw0 * ps) / 2);
        it.iy = r3(-pn.t * it.ih * ps + (it.h - ph0 * ps) / 2);
        if (it.ext && it.ext.iscy !== undefined) { delete it.ext.iscy; if (!Object.keys(it.ext).length) delete it.ext; }
      }
      // E5 (Chris 2026-11-29): scale (% of 72 ppi, as the Properties
      // panel shows it), the picture's top-left offset in the frame
      // (pt), or a focal point (0..1 of the picture) put in the frame's
      // centre as far as the picture still covers the frame
      if ((st.scale > 0 || st.ox !== undefined || st.oy !== undefined || st.focal) && it.iw > 0 && it.ih > 0 && Rd()) {
        var cur = Rd().imageRect(it), k = st.scale > 0 ? st.scale / 100 : cur.w / it.iw;
        k = Math.max(0.001, Math.round(k * 1000) / 1000);
        var pw = it.iw * k, ph = it.ih * k, nx, ny;
        if (st.focal) {
          var along = function (size, pic, f) {
            var v = size / 2 - f * pic;
            return pic >= size ? Math.min(0, Math.max(size - pic, v)) : (size - pic) / 2;
          };
          nx = along(it.w, pw, st.focal[0]); ny = along(it.h, ph, st.focal[1]);
        } else {
          nx = st.ox !== undefined ? st.ox : st.scale > 0 ? cur.x + cur.w / 2 - pw / 2 : cur.x;
          ny = st.oy !== undefined ? st.oy : st.scale > 0 ? cur.y + cur.h / 2 - ph / 2 : cur.y;
        }
        it.fit = "custom"; it.isc = k; it.ix = r3(nx); it.iy = r3(ny);
        Rd().uniform(it);
      }
      // E5: the description for people who can't see it (ext.alt, "" =
      // none) and decorative (ext.deco: no description wanted), as the
      // Properties panel keeps them
      if (typeof st.alt === "string" || st.deco === 1 || st.deco === 0) {
        var xd = Object.assign({}, it.ext || {});
        if (typeof st.alt === "string") { var av = st.alt.replace(/\s+/g, " ").trim().slice(0, 1000); if (av) xd.alt = av; else delete xd.alt; }
        if (st.deco === 1) xd.deco = 1; else if (st.deco === 0) delete xd.deco;
        if (Object.keys(xd).length) it.ext = xd; else delete it.ext;
      }
      if (JSON.stringify([it.ext && it.ext.fl, it.ext && it.ext.adj, it.r, it.fit, it.w, it.h, it.isc, it.ix, it.iy, it.ext && it.ext.alt, it.ext && it.ext.deco]) === before) return;
      M.touch(it, now);
      n++;
    });
    return n;
  }
  // LY-PICSWAP (Chris 2026-11-29, «Στην καρδιά του βυθού» point 3): the
  // file inside picture frames `ids` becomes pic = { a, iw, ih, nm, lc? }
  // (proassist.js importPath). Position, size, fit, crop, corners, flip,
  // colour corrections and effects stay; a custom crop keeps the same
  // shown width (and height with its own y scale); a bleed fill made by
  // bleedfill (ext.bf) is made again from the new file when fills[id]
  // = { a, iw, ih, need, mode } (proassist.js), else the frame goes back
  // to the trim it had and the new picture fills it. Locked frames and
  // other kinds are left alone. Undo is the document's (assist.js).
  // → how many frames changed
  function swapPicture(doc, ids, pic, fills, now) {
    if (!pic || !pic.a || !(pic.iw > 0) || !(pic.ih > 0)) return 0;
    var n = 0;
    (ids || []).forEach(function (id) {
      var it = M.find(doc.items, id);
      if (!it || it.t !== "img" || it.lock) return;
      var x = it.ext || {}, bf = x.bf && x.bf.src ? x.bf : null;
      if (bf) {
        // back to the frame as it was before the bleed fill
        it.x = bf.x; it.y = bf.y; it.w = bf.w; it.h = bf.h;
        it.fit = "fill"; it.ix = 0; it.iy = 0; it.isc = 1;
        delete x.bf;
      } else if (it.fit === "custom" && it.iw > 0 && it.ih > 0) {
        var kx = it.iw / pic.iw;
        it.isc = r3(Math.max(0.001, (it.isc || 1) * kx));
        if (x.iscy > 0) x.iscy = r3(Math.max(0.001, x.iscy * it.ih / pic.ih));
      }
      if (it.a === pic.a && it.iw === pic.iw && it.ih === pic.ih && !bf) return;
      it.a = pic.a; it.nm = String(pic.nm || "").slice(0, 120); it.iw = pic.iw; it.ih = pic.ih;
      // what came from the old file goes: its wrap outline, a placed page
      delete x.wpr; delete x.wpa; delete x.pp;
      if (pic.lc) x.lc = 1; else delete x.lc;
      if (Object.keys(x).length) it.ext = x; else delete it.ext;
      var f = fills && fills[id];
      if (bf && f && f.a) applyFill(doc, it, f, now);
      else M.touch(it, now);
      n++;
    });
    return n;
  }
  // A page of a PDF / Scribus / InDesign file as the picture of frame
  // `id` (W4b): pic = { a, iw, ih, nm, pp: { f, k, p } } (io.js
  // pageImage); the whole page shows (fit). → true if changed
  function setPage(doc, id, pic, now) {
    var it = M.find(doc.items, id);
    if (!it || it.t !== "img" || it.lock || !pic || !pic.a) return false;
    it.a = pic.a; it.nm = String(pic.nm || "").slice(0, 120); it.iw = pic.iw; it.ih = pic.ih;
    it.fit = "fit"; it.ix = 0; it.iy = 0; it.isc = 1;
    var x = it.ext || {};
    delete x.iscy; delete x.wpr; delete x.wpa;
    if (pic.pp) x.pp = { f: String(pic.pp.f || "").slice(0, 120), k: pic.pp.k, p: pic.pp.p };
    it.ext = x;
    M.touch(it, now);
    return true;
  }
  // Anchored objects (W4b): the frame `id` (a picture or a shape, not
  // on a master) goes into the story `sid` at paragraph `pi` (0-based),
  // character `off` (clamped; -1 = the paragraph's end) as a U+FFFC
  // run with ext.obj = id; it.ext.anc = sid. From then on the text
  // carries it (render.js computeLayout). One place at a time: an
  // anchor it had goes first. → true if done
  function unanchorRuns(doc, id, now) {
    var n = 0;
    doc.stories.forEach(function (st) {
      var hit = false;
      st.paras.forEach(function (p) {
        (p.runs || []).forEach(function (r) {
          if (!r.ext || r.ext.obj !== id || typeof r.t !== "string" || r.t.indexOf("\uFFFC") < 0) return;
          r.t = r.t.split("\uFFFC").join("");
          hit = true;
        });
        p.runs = (p.runs || []).filter(function (r) { return r.f || (typeof r.t === "string" && r.t.length); });
      });
      if (hit) { M.touch(st, now); n++; }
    });
    return n;
  }
  function anchorItem(doc, id, sid, pi, off, now) {
    var it = M.find(doc.items, id), st = M.story(doc, sid);
    if (!it || !st || it.t === "text" || it.lock || M.find(doc.masters, it.pg) || !st.paras.length) return false;
    unanchorRuns(doc, id, now);
    var p = st.paras[Math.max(0, Math.min(st.paras.length - 1, pi | 0))];
    var runs = p.runs || [], at = off < 0 ? Infinity : off | 0, pos = 0, out = [], put = false;
    // never inside a word: back to where it starts
    var plain = runs.map(function (r) { return r.f ? "#" : String(r.t || ""); }).join("");
    if (at !== Infinity) { at = Math.min(at, plain.length); while (at > 0 && !/[\s\u00a0\uFFFC]/.test(plain[at - 1])) at--; }
    var obj = { t: "\uFFFC", ext: { obj: id } };
    runs.forEach(function (r) {
      var len = r.f ? 1 : String(r.t || "").length;
      if (!put && at <= pos + len && !r.f && at - pos > 0 && at - pos < len) {
        var a = JSON.parse(JSON.stringify(r)), b = JSON.parse(JSON.stringify(r));
        a.t = r.t.slice(0, at - pos); b.t = r.t.slice(at - pos);
        out.push(a, obj, b); put = true;
      } else {
        if (!put && at <= pos) { out.push(obj); put = true; }
        out.push(r);
      }
      pos += len;
    });
    if (!put) out.push(obj);
    p.runs = out;
    M.touch(st, now);
    var x = it.ext || {};
    x.anc = sid;
    it.ext = x;
    M.touch(it, now);
    return true;
  }
  // The frame goes back to being a free frame where it is now.
  function releaseItem(doc, id, now) {
    var it = M.find(doc.items, id);
    if (!it || !it.ext || typeof it.ext.anc !== "string") return false;
    unanchorRuns(doc, id, now);
    delete it.ext.anc;
    if (!Object.keys(it.ext).length) delete it.ext;
    M.touch(it, now);
    return true;
  }

  // Text wrap of frames (W4b): st.wrap none|box|ell, st.wo the offset
  // (pt, -1 = as it is), st.wc box|shape|alpha (by the frame, its
  // outline or a picture's transparent edges; alpha on pictures only),
  // st.prof { id: profile } read from the pictures (R.alphaProfile;
  // [] = no transparent edges); without one Layout reads it when the
  // picture loads (io.js fillWrapProfiles). A wc other than box turns a
  // wrap that was none on. → number changed
  function setWrap(doc, ids, st, now) {
    var n = 0;
    doc.items.forEach(function (it) {
      if (ids.indexOf(it.id) < 0 || it.lock) return;
      var before = JSON.stringify([it.wrap, it.wo, it.ext && it.ext.wc, it.ext && it.ext.wpr, it.ext && it.ext.wpa]);
      if (st.wrap) it.wrap = st.wrap;
      if (st.wo >= 0) it.wo = r3(Math.min(500, st.wo));
      var wc = st.wc === "alpha" && !(it.t === "img" && it.a) ? "" : st.wc;
      if (wc) {
        var x = it.ext || {}, oldPr = x.wpr, oldPa = x.wpa;
        delete x.wpr; delete x.wpa;
        if (wc === "box") delete x.wc;
        else {
          x.wc = wc;
          if (wc === "alpha" && st.prof && Array.isArray(st.prof[it.id])) { x.wpr = st.prof[it.id]; x.wpa = it.a; }
          else if (wc === "alpha" && Array.isArray(oldPr) && oldPa === it.a) { x.wpr = oldPr; x.wpa = oldPa; }
          if (it.wrap === "none" && !st.wrap) it.wrap = "box";
        }
        if (Object.keys(x).length) it.ext = x; else delete it.ext;
      }
      if (JSON.stringify([it.wrap, it.wo, it.ext && it.ext.wc, it.ext && it.ext.wpr, it.ext && it.ext.wpa]) === before) return;
      M.touch(it, now);
      n++;
    });
    return n;
  }
  // Every picture frame for the Links list: [{ id, page (1-based),
  // name, ppi, state ok|missing|empty|small|low, flip }] in page order
  // (small: a Scribus picture drawn smaller than in Scribus, isSmall).
  function links(doc, isMissing, ppiOf, low, isSmall) {
    var pos = {}, out = [];
    M.pagesInOrder(doc).forEach(function (p, i) { pos[p.id] = i + 1; });
    doc.items.forEach(function (it) {
      if (it.t !== "img" || !pos[it.pg]) return;
      var ppi = it.a && ppiOf ? Math.round(ppiOf(it)) : 0;
      var state = !it.a ? "empty" : isMissing && isMissing(it.a) ? "missing" : isSmall && isSmall(it) ? "small" : ppi && ppi < (low || 200) ? "low" : "ok";
      out.push({ id: it.id, page: pos[it.pg], name: it.nm || "", ppi: ppi, state: state, flip: it.ext && it.ext.fl || "", adj: !!(it.ext && it.ext.adj), local: !!(it.ext && it.ext.lc) });
    });
    return out.sort(function (a, b) { return a.page - b.page || M.cmpStr(a.name, b.name); });
  }
  // the size every page has of its own when they all agree (and differ
  // from the document's), else null
  function sameOwnSize(doc) {
    var all = M.pagesInOrder(doc), z0 = all.length && all[0].ext && all[0].ext.sz;
    if (!z0 || !all.every(function (p) { var z = p.ext && p.ext.sz; return z && Math.abs(z.w - z0.w) < 0.01 && Math.abs(z.h - z0.h) < 0.01; })) return null;
    return { w: z0.w, h: z0.h };
  }
  // LY-TRIM2: that size becomes the document's trim and the pages lose
  // their own (frames stay where they are). → 1 changed, 0 not
  function settleSizes(doc, now) {
    var one = sameOwnSize(doc);
    if (!one) return 0;
    doc.setup.w = one.w; doc.setup.h = one.h;
    M.pagesInOrder(doc).forEach(function (p) { delete p.ext.sz; if (!Object.keys(p.ext).length) delete p.ext; M.touch(p, now); });
    doc.m = Math.max(now, (doc.m || 0) + 1);
    return 1;
  }
  // pagesize (W3b): the pages `want` picks get their own trim w × h
  // (pt, 36-14400); 0 × 0 = the document's again. → number changed
  function setPageSize(doc, want, w, h, now) {
    var off = !(w > 0) && !(h > 0), n = 0;
    if (!off && !(w >= 36 && w <= 14400 && h >= 36 && h <= 14400)) return 0;
    var same = !off && Math.abs(w - doc.setup.w) < 0.01 && Math.abs(h - doc.setup.h) < 0.01;
    M.pagesInOrder(doc).forEach(function (p, i) {
      if (!want(i + 1)) return;
      var x = p.ext || {}, before = JSON.stringify(x.sz || null);
      if (off || same) delete x.sz; else x.sz = { w: r3(w), h: r3(h) };
      if (JSON.stringify(x.sz || null) === before) return;
      if (Object.keys(x).length) p.ext = x; else delete p.ext;
      M.touch(p, now);
      n++;
    });
    // Z5 (Chris 2026-11-30): when every page now has the same own size,
    // that size is the document's trim (read_in_app size_mm/trim_mm), and
    // the pages lose their own size; frames stay where they are
    if (n) settleSizes(doc, now);
    return n;
  }
  // movepages: the pages `want` picks (1-based) go, in their order,
  // before page `to` (0 = to the end). → number moved
  function movePages(doc, want, to, now) {
    var order = M.pagesInOrder(doc), pick = [], rest = [];
    order.forEach(function (p, i) { (want(i + 1) ? pick : rest).push(p); });
    if (!pick.length || pick.length === order.length) return 0;
    var anchor = to > 0 ? order[to - 1] : null;
    while (anchor && pick.indexOf(anchor) >= 0) { var k = order.indexOf(anchor) + 1; anchor = order[k] || null; }
    var at = anchor ? rest.indexOf(anchor) : rest.length;
    var next = rest.slice(0, at).concat(pick, rest.slice(at));
    if (next.every(function (p, i) { return p === order[i]; })) return 0;
    renumber(next, now);
    return pick.length;
  }
  // duppages: copies of the pages `want` picks, after the last of them,
  // each frame with its own copy of the text it shows.
  function dupPages(doc, want, now, idf) {
    var nid = idf || M.newId, order = M.pagesInOrder(doc), pick = order.filter(function (p, i) { return want(i + 1); });
    if (!pick.length || order.length + pick.length > M.MAX_PAGES) return 0;
    var last = order.indexOf(pick[pick.length - 1]), made = [], storyMap = {};
    pick.forEach(function (p) {
      var np = { id: nid("pg"), m: now, pos: 0, ms: p.ms || "" };
      if (p.ext) { np.ext = JSON.parse(JSON.stringify(p.ext)); delete np.ext.sec; if (!Object.keys(np.ext).length) delete np.ext; }
      made.push(np);
      doc.items.filter(function (it) { return it.pg === p.id; }).forEach(function (it) {
        var c = JSON.parse(JSON.stringify(it));
        c.id = nid("it"); c.m = now; c.pg = np.id;
        if (c.t === "text") {
          if (!storyMap[c.story]) {
            var s0 = M.find(doc.stories, c.story);
            var sc = { id: nid("st"), m: now, h: [], paras: s0 ? JSON.parse(JSON.stringify(s0.paras)) : [{ ps: "ps-base", runs: [] }] };
            doc.stories.push(sc);
            storyMap[c.story] = sc.id;
          }
          c.story = storyMap[c.story];
        }
        if (c.grp) c.grp = "";
        doc.items.push(c);
      });
      (doc.guides || []).forEach(function (g) { if (g.pg === p.id) doc.guides.push({ id: nid("gd"), m: now, pg: np.id, o: g.o, p: g.p }); });
    });
    doc.pages = doc.pages.concat(made);
    renumber(order.slice(0, last + 1).concat(made, order.slice(last + 1)), now);
    return made.length;
  }
  // masterpages: the pages `want` picks get master `ms` ("" = none).
  function masterPages(doc, want, ms, now) {
    var n = 0;
    M.pagesInOrder(doc).forEach(function (p, i) { if (want(i + 1) && (p.ms || "") !== ms) { p.ms = ms; M.touch(p, now); n++; } });
    return n;
  }
  // defmaster: a master made or changed by name: its prefix (1-3
  // letters) and the master it is based on (base "none" = none).
  // masterfield (Chris 2026-11-18, P1): page numbers or a running head
  // on a master's pages, as text frames of the master (ext.mfk "pn" |
  // "rh", one per side), set again in place by a second call; hide
  // (a page list) keeps them off chosen pages (a hidden copy that
  // detaches them there, ext.mfh), show puts them back; remove takes
  // them off the master. → number of things changed, -1 no master.
  var MF_NAME = { el: { pn: "Αριθμός σελίδας", rh: "Τρέχων τίτλος", L: " (αριστερή)", R: " (δεξιά)", sec: "Ενότητα" }, en: { pn: "Page number", rh: "Running head", L: " (left)", R: " (right)", sec: "Section" } };
  // GL-L5-GAPS 6: {section} in a running head is the page's section title
  // (a run with ext.fld "sec": designkit text.js; its own text shows where
  // there is none)
  function headRuns(text, fb) {
    var out = [], parts = text.split("{section}");
    parts.forEach(function (t, i) {
      if (i) out.push({ t: fb, ext: { fld: "sec" } });
      if (t) out.push({ t: t });
    });
    return out.length ? out : [{ t: text }];
  }
  function masterField(doc, st, now, idf, pagesOf) {
    var ms = styleNamed(doc.masters, st.master);
    if (!ms) return -1;
    var nid = idf || M.newId, kind = st.kind === "runhead" ? "rh" : "pn", n = 0;
    if (!doc.tombs) doc.tombs = {};
    var mine = doc.items.filter(function (it) { return it.pg === ms.id && it.ext && it.ext.mfk === kind; });
    function drop(list) {
      var ids = {};
      list.forEach(function (it) { ids[it.id] = 1; doc.tombs[it.id] = Math.max(now, doc.tombs[it.id] || 0); if (it.story) { doc.tombs[it.story] = Math.max(now, doc.tombs[it.story] || 0); } n++; });
      var sids = {};
      list.forEach(function (it) { if (it.story) sids[it.story] = 1; });
      doc.items = doc.items.filter(function (it) { return !ids[it.id]; });
      doc.stories = doc.stories.filter(function (x) { return !sids[x.id]; });
    }
    if (st.remove) {
      var mids = {};
      mine.forEach(function (it) { mids[it.id] = 1; });
      drop(mine.concat(doc.items.filter(function (it) { return it.ov && mids[it.ov] && it.ext && it.ext.mfh; })));
      return n;
    }
    var lang = MF_NAME[st.lang] ? st.lang : "el", N = MF_NAME[lang], s = doc.setup;
    var sides = s.facing ? ["L", "R"] : [""], pos = st.pos || "bc", top = pos.charAt(0) === "t", where = pos.charAt(1);
    var size = st.size > 0 ? st.size : 9, dist = (st.from_edge >= 0 ? st.from_edge : 10) * MM, h = r3(size * 2.2);
    var text = kind === "rh" ? String(st.text || "{title}").replace(/\{title\}/g, doc.name || "") : "";
    if (kind === "rh" && !text.trim()) return 0;
    sides.forEach(function (sd) {
      var al = where === "c" ? "c" : (where === "o") === (sd !== "L") ? "r" : "l";
      var sname = N[kind] + (where === "c" || !sd ? "" : N[sd]);
      var spec = { kind: "para", name: sname, size: size, align: al, hyph: "off" };
      if (st.font) spec.font = st.font;
      n += defStyle(doc, spec, now, idf, st.env);
      var ps = styleNamed(doc.pstyles, sname);
      var mg = M.margins(doc, sd || "R");
      var geo = { x: r3(mg.l), w: r3(Math.max(10, s.w - mg.l - mg.r)), h: h, y: r3(top ? dist : s.h - dist - h) };
      var paras = [{ ps: ps ? ps.id : "ps-base", runs: kind === "pn" ? [{ f: "pn" }] : headRuns(text.slice(0, 200), N.sec) }];
      var it = mine.filter(function (x) { return (x.side || "") === sd; })[0];
      if (!it) {
        var sid = nid("st"), id = nid("it");
        doc.stories.push({ id: sid, m: now, h: [], paras: paras });
        doc.items.push(Object.assign({ id: id, m: now, t: "text", pg: ms.id, side: sd, story: sid, z: 1e6, cols: 1, gut: 12, ins: 0, va: top ? "t" : "b", sw: 0, ext: { mfk: kind } }, geo));
        n++;
        return;
      }
      var k = 0;
      Object.keys(geo).forEach(function (g) { if (it[g] !== geo[g]) { it[g] = geo[g]; k = 1; } });
      var story = M.find(doc.stories, it.story);
      if (story && JSON.stringify(story.paras) !== JSON.stringify(paras)) { story.paras = paras; M.touch(story, now); k = 1; }
      if (k) { M.touch(it, now); n++; }
    });
    // hide on pages (a list of page indexes from 0), show again
    var fields = doc.items.filter(function (it) { return it.pg === ms.id && it.ext && it.ext.mfk === kind; });
    var order = M.pagesInOrder(doc);
    function copiesOn(pg) { return doc.items.filter(function (it) { return it.pg === pg.id && it.ov && it.ext && it.ext.mfh === kind; }); }
    (pagesOf ? pagesOf(st.hide) : []).forEach(function (i) {
      var pg = order[i];
      if (!pg || pg.ms !== ms.id || copiesOn(pg).length) return;
      var sd = s.facing ? M.sideOf(doc, i) : "";
      fields.filter(function (f) { return (f.side || "") === sd; }).forEach(function (f) {
        doc.items.push({ id: nid("it"), m: now, t: "rect", pg: pg.id, ov: f.id, x: f.x, y: f.y, w: 1, h: 1, z: 0, hide: 1, sw: 0, ext: { mfh: kind } });
        n++;
      });
    });
    (pagesOf ? pagesOf(st.show) : []).forEach(function (i) { var pg = order[i]; if (pg) drop(copiesOn(pg)); });
    return n;
  }
  function defMaster(doc, st, now, idf) {
    if (!st.name) return 0;
    var cur = styleNamed(doc.masters, st.name), n = 0;
    if (!cur) {
      var used = {}, pre = "";
      doc.masters.forEach(function (m) { used[m.pre] = 1; });
      for (var c = 65; c < 91 && !pre; c++) if (!used[String.fromCharCode(c)]) pre = String.fromCharCode(c);
      cur = { id: (idf || M.newId)("ms"), m: now, name: String(st.name).slice(0, 60), pre: pre || "Z" };
      doc.masters.push(cur); n = 1;
    }
    var want = String(st.prefix || "").replace(/[^A-Za-zΑ-Ωα-ω0-9]/g, "").toUpperCase().slice(0, 3);
    if (want && cur.pre !== want) { cur.pre = want; n = 1; }
    if (st.base) {
      var x = cur.ext || {}, b = st.base === "none" ? null : styleNamed(doc.masters, st.base), bid = b && b.id !== cur.id ? b.id : "";
      // never a loop: the base may not be based on this one
      for (var k = bid, guard = 0; k && guard < 9; guard++) { if (k === cur.id) { bid = ""; break; } var bm = M.find(doc.masters, k); k = bm && bm.ext ? bm.ext.base : ""; }
      if (st.base === "none" || bid) {
        if ((x.base || "") !== bid) { if (bid) x.base = bid; else delete x.base; n = 1; }
        if (Object.keys(x).length) cur.ext = x; else delete cur.ext;
      }
    }
    if (n) M.touch(cur, now);
    return n;
  }

  // ---------- E3 (Chris 2026-11-29): shapes ----------
  // a gradient's geometry: linear at `ang` degrees across a w × h box
  // (as the properties panel makes it), radial from the centre
  function gradOf(doc, st, w, h, now) {
    var a = swatchFor(doc, st.c1, now), b = swatchFor(doc, st.c2, now);
    if (!a || !b) return null;
    var stops = [[0, a, st.op1 >= 0 ? st.op1 : 100], [1, b, st.op2 >= 0 ? st.op2 : 100]];
    if (st.gradient === "radial") return { k: "r", x1: 0.5, y1: 0.5, x2: 1, y2: 1, st: stops };
    var r = (st.ang || 0) * Math.PI / 180, c = Math.cos(r), n = Math.sin(r), half = (Math.abs(w * c) + Math.abs(h * n)) / 2;
    var dx = c * half / Math.max(0.5, w), dy = n * half / Math.max(0.5, h);
    return { k: "l", x1: r3(0.5 - dx) || 0, y1: r3(0.5 - dy) || 0, x2: r3(0.5 + dx) || 0, y2: r3(0.5 + dy) || 0, st: stops };
  }
  // shape → its id, or "" (no such page)
  function addShape(doc, st, now, idf) {
    var nid = idf || M.newId, pg = M.pagesInOrder(doc)[(st.page || 1) - 1];
    if (!pg) return "";
    var two = st.x1 > -999 && st.y1 > -999 && st.x2 > -999 && st.y2 > -999, x, y, w, h, line = st.kind === "line";
    if (two) {
      x = Math.min(st.x1, st.x2) * MM; y = Math.min(st.y1, st.y2) * MM; w = Math.abs(st.x2 - st.x1) * MM; h = Math.abs(st.y2 - st.y1) * MM;
      if (line) { x = st.x1 * MM; y = st.y1 * MM; w = (st.x2 - st.x1) * MM; h = (st.y2 - st.y1) * MM; }
    } else { x = st.x * MM; y = st.y * MM; w = (st.w || 0) * MM; h = (st.h || 0) * MM; }
    if (!line) { w = Math.max(0.5, w); h = Math.max(0.5, h); }
    var z = doc.items.reduce(function (a, it) { return it.pg === pg.id ? Math.max(a, it.z || 0) : a; }, 0) + 16;
    var it = { id: nid("it"), m: now, t: line ? "line" : st.kind === "ellipse" ? "ell" : "rect", pg: pg.id, x: r3(x), y: r3(y), w: r3(w), h: r3(h), z: z, sw: 0 };
    var stroke = st.stroke ? swatchFor(doc, st.stroke, now) : line ? swatchFor(doc, "cmyk(0,0,0,100)", now) : "";
    if (stroke) { it.stroke = stroke; it.sw = st.sw >= 0 ? r3(st.sw) : 1; }
    if (!line && st.fill) { var f = swatchFor(doc, st.fill, now); if (f) it.fill = f; }
    if (!line && st.gradient) { var g = gradOf(doc, st, w, h, now); if (g) it.gr = g; }
    if (it.t === "rect" && st.corner > 0) it.r = r3(st.corner * MM);
    if (st.opacity >= 0 && st.opacity < 100) it.op = st.opacity;
    if (typeof st.rot === "number" && rotOf(st.rot)) it.rot = rotOf(st.rot);
    doc.items.push(it);
    doc.m = Math.max(now, (doc.m || 0) + 1);
    return it.id;
  }
  // a frame's look for read_in_app: fill, outline, corners, opacity, gradient
  function lookOf(doc, it, f) {
    var sn = function (id) { var w = M.find(doc.swatches || [], id); return w ? nameOf(w.name) || id : id; };
    if (it.fill) f.fill = sn(it.fill);
    if (it.stroke && it.sw > 0) { f.stroke = sn(it.stroke); f.stroke_pt = it.sw; if (it.dash) f.dashed = true; }
    if (it.r && it.t !== "img") f.corner_mm = mm(it.r);
    if (typeof it.op === "number" && it.op < 100) f.opacity = it.op;
    if (it.gr) {
      var g = it.gr, s0 = g.st[0], s1 = g.st[g.st.length - 1];
      f.gradient = { kind: g.k === "r" ? "radial" : "linear", c1: sn(s0[1]), c2: sn(s1[1]), op1: s0[2], op2: s1[2] };
      if (g.k === "l") f.gradient.ang = Math.round(Math.atan2((g.y2 - g.y1) * it.h, (g.x2 - g.x1) * it.w) * 180 / Math.PI);
    }
    return f;
  }

  // ---------- E2 (Chris 2026-11-29): an ISBN barcode ----------
  // EAN-13 at 100 %: a module of 0.33 mm, 11 modules of quiet zone on
  // the left, 95 of bars, 7 on the right (37.29 mm); with an EAN-5 price
  // code 9 more of gap, 48 of bars and 5 of quiet zone (55.44 mm); 30 mm
  // high with "ISBN …" above and the digits below. Never under 80 %.
  var BC_MOD = 0.33, BC_H = 30, BC_MIN = 0.8, BC_MAX = 2;
  function isbnOk(v) { var CV = coverKit(); return !CV || !!CV.isbn13(v); }
  function issnOk(v) { var CV = coverKit(); return !CV || !!CV.issn8(v); }
  // an EAN-2 add-on (a magazine's issue, LY-ISSN) is 20 modules, EAN-5 48
  function barcodeW(addon) { var n = String(addon || "").length; return (n ? 11 + 95 + 9 + (n === 2 ? 20 : 48) + 5 : 11 + 95 + 7) * BC_MOD; }
  // the ISBN of the Publishing title the document is linked to
  // (setup.ext.pub; else the title with the document's name; print
  // formats first), or ""
  function pubIsbn(doc, data) {
    var id = doc && doc.setup && doc.setup.ext && doc.setup.ext.pub;
    if (!data || !Array.isArray(data.titles)) return "";
    var tombs = data.tombs || {}, nm = String((doc && doc.name) || "").trim().toLocaleLowerCase();
    var live = data.titles.filter(function (x) { return x && x.id && !(tombs[x.id] >= x.m); });
    var t = live.filter(function (x) { return x.id === id; })[0] || (nm ? live.filter(function (x) { return String(x.t || "").trim().toLocaleLowerCase() === nm; })[0] : null);
    var fm = t && Array.isArray(t.fmts) ? t.fmts.filter(function (f) { return f && f.isbn; }) : [];
    var f = fm.filter(function (x) { return x.k === "pb"; })[0] || fm.filter(function (x) { return x.k === "hb"; })[0] || fm[0];
    return f ? String(f.isbn) : "";
  }
  // the barcode on a page: the path that carries ext.bc, its group, or
  // (a group taken apart) what lies inside the white box around it.
  // → { x, y (pt), items } or null
  function oldBarcode(doc, pgId) {
    var bars = doc.items.filter(function (it) { return it.pg === pgId && it.ext && it.ext.bc; })[0];
    if (!bars) return null;
    var inside = function (a, b) { return a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.w <= b.x + b.w + 0.5 && a.y + a.h <= b.y + b.h + 0.5; };
    var items = bars.grp ? doc.items.filter(function (it) { return it.pg === pgId && it.grp === bars.grp; }) : [];
    var box = items.filter(function (it) { return it.t === "rect"; })[0];
    if (!items.length || !box) {
      box = doc.items.filter(function (it) { return it.pg === pgId && it.t === "rect" && !it.rot && inside(bars, it); })
        .sort(function (a, b) { return a.w * a.h - b.w * b.h; })[0];
      if (!box) return { x: bars.x, y: bars.y, items: [bars] };
      items = doc.items.filter(function (it) { return it.pg === pgId && !it.lock && (it === box || (it.z || 0) >= (box.z || 0)) && inside(it, box) && (it.t === "text" || it.t === "path" || it === box); });
    }
    return { x: box.x, y: box.y, items: items };
  }
  // frames go (tombstones), a story with its last frame
  function dropItems(doc, list, now) {
    if (!doc.tombs) doc.tombs = {};
    var gone = {}, left = {};
    list.forEach(function (it) { gone[it.id] = 1; doc.tombs[it.id] = Math.max(now, doc.tombs[it.id] || 0); if (it.story) left[it.story] = 1; });
    doc.items = doc.items.filter(function (it) { return !gone[it.id]; });
    doc.items.forEach(function (it) { if (it.story) delete left[it.story]; });
    doc.stories = doc.stories.filter(function (x) {
      if (!left[x.id]) return true;
      doc.tombs[x.id] = Math.max(now, doc.tombs[x.id] || 0);
      return false;
    });
  }
  // → { n: frames made, note }; env.pub = Publishing's data (read only)
  function placeBarcode(doc, st, now, env, idf) {
    var CV = coverKit(), nid = idf || M.newId;
    env = env || {};
    if (!CV) return { n: 0, note: "noBarcode" };
    // LY-ISSN (GL-L5-PDFX, a magazine): ISSN as EAN-13 977…, the issue
    // number as the EAN-2 add-on; the linked title's ISBN is not used
    var issn = st.issn ? CV.issn8(st.issn) : "", linked = issn ? "" : pubIsbn(doc, env.pub);
    if (st.issn && !issn) return { n: 0, note: "badIssn" };
    var lcode = linked ? CV.isbn13(linked) : "", gcode = issn ? CV.issn13(issn, st.variant || "00") : st.isbn ? CV.isbn13(st.isbn) : "";
    if (st.isbn && !issn && !gcode) return { n: 0, note: "badIsbn" };
    if (lcode && gcode && lcode !== gcode) return { n: 0, note: "isbnDiffers" };
    var code = lcode || gcode;
    if (!code) return { n: 0, note: "noIsbn" };
    var add = issn && st.issue ? String(st.issue) : st.price_code ? String(st.price_code) : "";
    if (add && !(add.length === 2 ? CV.ean2(add) : CV.ean5(add))) return { n: 0, note: issn ? "badIssue" : "badPriceCode" };
    var order = M.pagesInOrder(doc), pg = order[(st.page || 1) - 1];
    if (!pg) return { n: 0, note: "noPage" };
    var W0 = barcodeW(add), sc = st.w > 0 ? st.w / W0 : st.h > 0 ? st.h / BC_H : 1;
    var hmm = st.h > 0 ? st.h : BC_H * sc;
    if (sc < BC_MIN - 1e-9 || hmm < BC_H * BC_MIN - 1e-9) return { n: 0, note: "barcodeSmall" };
    // LY-BC2 (Chris 2026-12-07, book run): a barcode already on the page
    // is replaced, at its place unless x and y are given, so a new size
    // is one barcode command again (its parts never come apart)
    var old = oldBarcode(doc, pg.id);
    if (old) {
      if (!(st.x >= 0)) st = Object.assign({}, st, { x: old.x / MM });
      if (!(st.y >= 0)) st = Object.assign({}, st, { y: old.y / MM });
      dropItems(doc, old.items, now);
    }
    if (sc > BC_MAX) sc = BC_MAX;
    var mod = BC_MOD * sc * MM, W = W0 * sc * MM, H = hmm * MM;
    var sz = M.pageSize(doc, pg);
    var x = st.x >= 0 ? st.x * MM : sz.w - W - 15 * MM, y = st.y >= 0 ? st.y * MM : sz.h - H - 15 * MM;
    var black = swatchFor(doc, "cmyk(0,0,0,100)", now), paper = swatchFor(doc, "cmyk(0,0,0,0)", now);
    // the digits' paragraph style: Noto Sans Mono, black, centred, at the barcode's scale
    var pct = Math.round(sc * 100), sname = pct === 100 ? "Barcode digits" : "Barcode digits " + pct + "%";
    var ps = styleNamed(doc.pstyles, sname);
    if (!ps) {
      ps = { id: slugId("ps", "barcode" + pct, doc.pstyles, idf), m: now, name: sname, base: "ps-base", font: "mono", size: Math.round(7.5 * sc * 10) / 10, lead: Math.round(8 * sc * 10) / 10, align: "c", color: black, sb: 0, sa: 0 };
      doc.pstyles.push(ps);
    }
    var grp = nid("gr"), z = doc.items.reduce(function (a, it) { return it.pg === pg.id ? Math.max(a, it.z || 0) : a; }, 0) + 16, made = 0;
    function item(t, ix, iy, iw, ih, extra) {
      var it = Object.assign({ id: nid("it"), m: now, t: t, pg: pg.id, x: r3(ix), y: r3(iy), w: r3(iw), h: r3(ih), z: z++, grp: grp, sw: 0 }, extra || {});
      doc.items.push(it);
      made++;
      return it;
    }
    function text(ix, iy, iw, ih, line, va) {
      var sid = nid("st");
      doc.stories.push({ id: sid, m: now, h: [], paras: [{ ps: ps.id, runs: [{ t: line }] }] });
      return item("text", ix, iy, iw, ih, { story: sid, cols: 1, gut: 0, ins: 0, va: va || "t" });
    }
    var top = 4 * sc * MM, digits = 3.4 * sc * MM, guard = 1.6 * sc * MM, barsH = Math.max(4 * MM, H - top - digits);
    var hy = code.slice(0, 3) + "-" + code.slice(3, 12) + "-" + code[12];
    var given = String(linked || st.isbn || "").replace(/^\s*isbn(-1[03])?:?\s*/i, "").trim();
    if (/^[\d-]{13,17}$/.test(given) && given.replace(/-/g, "") === code) hy = given;
    var mainW = (11 + 95 + 7) * mod;
    item("rect", x, y, W, H, { fill: paper });
    text(x, y, mainW, top, issn ? "ISSN " + issn.slice(0, 4) + "-" + issn.slice(4) : "ISBN " + hy, "m");
    var bx = x + 11 * mod;
    item("path", bx, y + top, 95 * mod, barsH + guard, { d: CV.barsPath(code, barsH / (barsH + guard)), fill: black, ext: { bc: issn ? { issn: issn, ean: code, add: add, sc: pct } : { isbn: code, add: add, sc: pct } } });
    // the digits in their places: the first in the left quiet zone, then
    // each half under its bars, between the guard bars
    text(x, y + top + barsH, 11 * mod, digits, code[0], "t");
    text(bx + 3 * mod, y + top + barsH, 42 * mod, digits, code.slice(1, 7), "t");
    text(bx + 50 * mod, y + top + barsH, 42 * mod, digits, code.slice(7), "t");
    if (add) {
      var ax = bx + 95 * mod + 9 * mod, aw = (add.length === 2 ? 20 : 48) * mod;
      text(ax - 2 * MM, y + top, aw + 4 * MM, digits, add, "m");
      item("path", ax, y + top + digits, aw, barsH + guard - digits, { d: CV.addonPath(add), fill: black });
    }
    doc.m = Math.max(now, (doc.m || 0) + 1);
    return issn ? { n: made, issn: issn, ean: code, issue: add, scale: pct } : { n: made, isbn: code, scale: pct };
  }

  // ---------- E1 (Chris 2026-11-29): comments, tracked changes, versions ----------
  function Cm() { return node ? require("./comments.js") : root.LY_COMMENTS; }
  function Sy() { return node ? require("./symbols.js") : root.LY_SYM; }
  function Tk() { return node ? require("./track.js") : root.LY_TRACK; }
  function Vr() { return node ? require("./versions.js") : root.LY_VERSIONS; }
  function iso(at) { return at > 0 ? new Date(at).toISOString() : ""; }
  // every comment → [{ id, pg, page, c }]
  function commentsOf(doc) {
    var C = Cm();
    return C ? C.list(doc, M).map(function (x) { return { id: x.c.id, pg: x.pg, page: x.n, c: x.c }; }) : [];
  }
  // comment: act add (page, x, y mm, text), reply (id, text), resolve
  // or reopen (id); by Claude unless `by`. → 1 changed, 0 not
  // (env.notes: noComment, commentsFull, noText)
  function setComment(doc, st, now, notes, idf) {
    var C = Cm();
    if (!C) return 0;
    var note = function (k) { if (notes && notes.indexOf(k) < 0) notes.push(k); };
    var text = String(st.text || "").trim(), by = String(st.by || "").trim().slice(0, 40) || "Claude";
    var act = st.act || "add", pg = null, cur;
    if (act === "add") {
      pg = M.pagesInOrder(doc)[(st.page || 1) - 1];
      if (!pg) { note("noPage"); return 0; }
      if (!text) { note("noText"); return 0; }
      cur = ((pg.ext && pg.ext.cm) || []).slice();
      if (cur.length >= C.MAX) { note("commentsFull"); return 0; }
      var raw = idf ? String(idf("c")).toLowerCase().replace(/[^a-z0-9]/g, "") : "";
      var id = "c" + (raw.length >= 4 ? raw.slice(-12) : (now || Date.now()).toString(36) + Math.random().toString(36).slice(2, 6));
      cur.push({ id: id, x: (st.x > 0 ? st.x : 10) * MM, y: (st.y > 0 ? st.y : 10) * MM, t: text, by: by, at: now });
    } else {
      var hit = commentsOf(doc).filter(function (x) { return x.id === st.id; })[0];
      if (!hit) { note("noComment"); return 0; }
      pg = M.find(doc.pages, hit.pg);
      cur = ((pg.ext && pg.ext.cm) || []).map(function (c) { return Object.assign({}, c); });
      var c = cur.filter(function (x) { return x.id === st.id; })[0];
      if (act === "reply") {
        if (!text) { note("noText"); return 0; }
        if ((c.re || []).length >= C.RE_MAX) { note("commentsFull"); return 0; }
        c.re = (c.re || []).concat([{ t: text, by: by, at: now }]);
      } else if (act === "resolve") { if (c.ok) return 0; c.ok = 1; }
      else if (act === "reopen") { if (!c.ok) return 0; delete c.ok; }
      else return 0;
    }
    var sz = M.pageSize(doc, pg), x = Object.assign({}, pg.ext || {});
    x.cm = C.norm(cur, sz.w, sz.h);
    pg.ext = x;
    M.touch(pg, now);
    doc.m = Math.max(now, (doc.m || 0) + 1);
    return 1;
  }
  // the stories a review command means: story id, a frame's story, or all
  function storiesFor(doc, st) {
    var sid = st.story || "";
    if (!sid && st.frame) { var fr = M.find(doc.items, st.frame); if (fr && fr.t === "text") sid = fr.story; else return []; }
    return (doc.stories || []).filter(function (s) { return !sid || s.id === sid; });
  }
  // changes: accept or reject tracked changes in a story (or every
  // story), in paragraphs from..to (1 = the first; 0 = all) → how many
  function settleChanges(doc, st, now) {
    var T = Tk();
    if (!T) return 0;
    var range = st.from_para > 0 ? { a: { p: st.from_para - 1, o: 0 }, b: { p: Math.max(st.from_para, st.to_para || st.from_para) - 1, o: 1e9 } } : null;
    var n = 0;
    storiesFor(doc, st).forEach(function (story) {
      if (!T.hasMarks(story.paras)) return;
      var r = (st.act === "reject" ? T.reject : T.accept)(story.paras, range);
      if (!r.n) return;
      story.paras = r.paras;
      M.touch(story, now);
      n += r.n;
    });
    if (n) doc.m = Math.max(now, (doc.m || 0) + 1);
    return n;
  }
  // restore: the document becomes a version's copy with fresh stamps
  // (as LY.restoreDoc and undo do, so it syncs like any edit; its own
  // id kept) → 1 changed, 0 the same
  function withoutM(e, c) { var o = {}; Object.keys(e).forEach(function (k) { if (k !== "m" && !(k === "h" && c === "stories")) o[k] = e[k]; }); return o; }
  function restoreInto(doc, vdoc, now) {
    if (!vdoc || typeof vdoc !== "object") return 0;
    var t0 = now, n = 0;
    doc.tombs = doc.tombs || {};
    if (doc.name !== vdoc.name || JSON.stringify(doc.setup) !== JSON.stringify(vdoc.setup)) {
      doc.name = vdoc.name; doc.setup = JSON.parse(JSON.stringify(vdoc.setup)); n++;
    }
    M.COLLECTIONS.forEach(function (c) {
      if (c === "rec") return;
      var tmap = {}, cmap = {}, list = [];
      (vdoc[c] || []).forEach(function (e) { tmap[e.id] = e; });
      (doc[c] || []).forEach(function (e) { cmap[e.id] = e; });
      Object.keys(tmap).forEach(function (id) {
        var e = tmap[id], ce = cmap[id];
        if (ce && JSON.stringify(withoutM(ce, c)) === JSON.stringify(withoutM(e, c))) { list.push(ce); return; }
        var copy = JSON.parse(JSON.stringify(e));
        copy.m = Math.max(t0, (ce ? ce.m : 0) + 1, (doc.tombs[id] || 0) + 1);
        if (c === "stories" && ce) copy.h = [ce.m].concat(ce.h || []);
        list.push(copy);
        n++;
      });
      Object.keys(cmap).forEach(function (id) { if (!tmap[id]) { doc.tombs[id] = Math.max(t0, cmap[id].m); n++; } });
      doc[c] = list;
    });
    if (n) doc.m = Math.max(now, (doc.m || 0) + 1);
    return n ? 1 : 0;
  }
  // versions list / compare for the model: list → [{ n, name, by, at,
  // stats }]; compare a version (rec with data) with now
  function versionsList(recs) {
    return (recs || []).slice(0, 30).map(function (r, i) { return { n: i + 1, name: r.name, by: r.by === "claude" ? "Claude" : "owner", saved: iso(r.at), pages: (r.st || {}).pages, words: (r.st || {}).words }; });
  }
  function versionPick(recs, want) {
    var w = String(want || "").trim(), k = /^\d+$/.test(w) ? parseInt(w, 10) : 0;
    if (k) return (recs || [])[k - 1] || null;
    var f = fold(w);
    return (recs || []).filter(function (r) { return fold(r.name) === f; })[0] || (recs || []).filter(function (r) { return f && fold(r.name).indexOf(f) >= 0; })[0] || null;
  }
  function versionCompare(then, now) {
    var V = Vr(), d = V.diff(then, now);
    return {
      then: d.stats[0], now: d.stats[1], frames: d.items, styles: d.styles, swatches: d.swatches, pages: d.pages, setup_changed: d.setup,
      paragraphs: d.paras.slice(0, 80).map(function (x) {
        var e = { story: x.sid, paragraph: x.p + 1, change: x.k === "chg" ? "changed" : x.k === "add" ? "added" : "removed" };
        if (x.a) e.was = x.a.slice(0, 300);
        if (x.b) e.now = x.b.slice(0, 300);
        if (x.gone) e.story_removed = true;
        return e;
      }),
      more_paragraphs: d.paras.length > 80 || d.more
    };
  }
  // spelling (E1): every word worth checking with where it stands, by
  // Writer's spell.js rules (WS = window.WriterSpell) → { word: { lang,
  // n, at: [{ story, paragraph }] ≤ 5 } }; deleted (tracked) text is left out
  function spellWords(doc, WS) {
    var V = Vr(), words = {}, n = 0;
    (doc.stories || []).forEach(function (st) {
      (st.paras || []).forEach(function (p, pi) {
        if (n > 300000) return;
        WS.tokens(V.paraText(p)).forEach(function (tk) {
          if (!WS.shouldCheck(tk.w)) return;
          var lang = WS.scriptOf(tk.w);
          if (!lang) return;
          var e = words[tk.w] || (words[tk.w] = { lang: lang, n: 0, at: [] });
          e.n++;
          if (e.at.length < 5) e.at.push({ story: st.id, paragraph: pi + 1 });
          n++;
        });
      });
    });
    return words;
  }
  // the document's own dictionary (Spelling's Add to dictionary)
  function docDict(doc) { var x = doc.setup && doc.setup.ext, d = x && Array.isArray(x.dict) ? x.dict : []; return d.filter(function (w) { return typeof w === "string" && w; }); }
  // the review part of the read-back: comments and tracked changes
  function reviewOut(doc, o, frames) {
    var T = Tk(), pos = {}, cms = commentsOf(doc), byPg = {};
    M.pagesInOrder(doc).forEach(function (p, i) { pos[p.id] = i + 1; });
    o.comments = cms.slice(0, 400).map(function (x) {
      var e = { id: x.id, page: x.page, x_mm: mm(x.c.x), y_mm: mm(x.c.y), text: x.c.t, by: x.c.by, at: iso(x.c.at), resolved: !!x.c.ok };
      e.replies = (x.c.re || []).map(function (r) { return { text: r.t, by: r.by, at: iso(r.at) }; });
      return e;
    });
    cms.forEach(function (x) { (byPg[x.pg] = byPg[x.pg] || []).push(x.c); });
    var x = doc.setup.ext || {}, nCh = 0, storiesCh = {};
    o.track_changes = !!x.trk;
    (o.stories || []).forEach(function (e) {
      var st = M.find(doc.stories || [], e.id), list = T && st ? T.list(st.paras) : [];
      if (!list.length) return;
      nCh += list.length;
      storiesCh[e.id] = 1;
      e.tracked_changes = list.slice(0, 100).map(function (c) { return { paragraph: c.p + 1, kind: c.k === "ins" ? "insertion" : "deletion", text: c.t.slice(0, 200), by: c.by, at: iso(c.at) }; });
      if (list.length > 100) e.tracked_changes_note = list.length + " changes; the first 100 are listed.";
    });
    var fCh = 0, fCm = 0;
    (doc.items || []).forEach(function (it) {
      if (it.t === "text" && storiesCh[it.story]) fCh++;
      var on = (byPg[it.pg] || []).some(function (c) { return !c.ok && c.x >= it.x && c.x <= it.x + it.w && c.y >= it.y && c.y <= it.y + it.h; });
      if (on) fCm++;
    });
    // E7: per frame, its story's tracked changes and the open comments pinned on it
    (o.frames || []).forEach(function (f) {
      var it = M.find(doc.items || [], f.id);
      if (!it) return;
      if (it.t === "text" && storiesCh[it.story]) { var stc = M.find(doc.stories || [], it.story); f.tracked_changes = T && stc ? T.list(stc.paras).length : 0; }
      var oc = (byPg[it.pg] || []).filter(function (c) { return !c.ok && c.x >= it.x && c.x <= it.x + it.w && c.y >= it.y && c.y <= it.y + it.h; }).length;
      if (oc) f.open_comments = oc;
    });
    o.review = { comments_open: cms.filter(function (c) { return !c.c.ok; }).length, comments_resolved: cms.filter(function (c) { return c.c.ok; }).length,
                 tracked_changes: nCh, stories_with_changes: Object.keys(storiesCh).length, frames_with_changes: fCh, frames_with_open_comments: fCm };
    return o;
  }

  // ---------- E6 (Chris 2026-11-29): setup, overprint, editions ----------
  function Out() { return node ? require("./outprof.js") : root.LY_OUT; }
  function Rp() { return Rd(); }
  // the live Publishing titles of data (oros-publish-data), tombs out
  function pubTitles(data) {
    if (!data || !Array.isArray(data.titles)) return [];
    var tombs = data.tombs || {};
    return data.titles.filter(function (x) { return x && x.id && !(tombs[x.id] >= x.m); });
  }
  // a title by its name: the same name, else the only one that holds it
  function titleNamed(data, v) {
    var k = String(v || "").replace(/\s+/g, " ").trim().toLocaleLowerCase(), live = pubTitles(data);
    if (!k) return null;
    var eq = live.filter(function (x) { return String(x.t || "").replace(/\s+/g, " ").trim().toLocaleLowerCase() === k; });
    if (eq.length) return eq[0];
    var part = live.filter(function (x) { return String(x.t || "").toLocaleLowerCase().indexOf(k) >= 0; });
    return part.length === 1 ? part[0] : null;
  }
  // setup: language (a BCP 47 code, auto = from the Publishing title),
  // publishing_title (a title's name, none = no link), the bleed per
  // side in mm (-1 = as it is; all four the same keeps one bleed). → 0|1
  function setSetup(doc, st, now, data, notes) {
    var s = doc.setup, ext = Object.assign({}, s.ext || {});
    var before = JSON.stringify([ext.lang, ext.pub, ext.bl, s.bleed, ext.pf]);
    if (st.greek_checks === "on" || st.greek_checks === "off") {
      var pf = Object.assign({}, ext.pf || {});
      if (st.greek_checks === "on") delete pf.gr; else pf.gr = 0;
      if (Object.keys(pf).length) ext.pf = pf; else delete ext.pf;
    }
    if (st.language === "auto") delete ext.lang;
    else if (st.language) ext.lang = st.language;
    if (st.publishing_title === "none") delete ext.pub;
    else if (st.publishing_title) {
      var tt = titleNamed(data, st.publishing_title);
      if (tt) ext.pub = tt.id; else if (notes && notes.indexOf("noTitle") < 0) notes.push("noTitle");
    }
    var sides = { bleed_top: "t", bleed_bottom: "b", bleed_inside: "i", bleed_outside: "o" };
    if (Object.keys(sides).some(function (k) { return st[k] >= 0; })) {
      var cur = M.bleeds(doc, "R"), bl = { t: cur.t, b: cur.b, i: cur.i, o: cur.o };
      Object.keys(sides).forEach(function (k) { if (st[k] >= 0) bl[sides[k]] = r3(st[k] * MM); });
      if (bl.t === bl.b && bl.t === bl.i && bl.t === bl.o) { s.bleed = bl.t; delete ext.bl; }
      else ext.bl = bl;
    }
    if (Object.keys(ext).length) s.ext = ext; else delete s.ext;
    if (JSON.stringify([ext.lang, ext.pub, ext.bl, s.bleed, ext.pf]) === before) return 0;
    doc.m = Math.max(now, (doc.m || 0) + 1);
    return 1;
  }
  // T6: the document's hyphenation exceptions (setup.ext.hyx, see
  // text.js hyphenWord): add (a word again replaces its entry), remove
  // (by word), clear. At most 400 words and 12000 letters, so setup.ext
  // stays far under its size limit. → number of changes
  var HYX_WORDS = 400, HYX_CHARS = 12000;
  function setHyphenation(doc, st, now, notes) {
    var s = doc.setup, ext = Object.assign({}, s.ext || {}), T = Tx();
    var cur = Array.isArray(ext.hyx) ? ext.hyx.slice() : [], before = JSON.stringify(cur);
    var keyOf = function (w) { var x = T.hyxEntry(w); return x ? x.k : null; };
    if (st.act === "clear") cur = [];
    else (st.words || []).forEach(function (w) {
      var x = T.hyxEntry(String(w));
      if (!x) { if (notes && notes.indexOf("hyxBad") < 0) notes.push("hyxBad"); return; }
      cur = cur.filter(function (e) { return keyOf(e) !== x.k; });
      if (st.act === "add") cur.push(String(w).trim());
    });
    // the newest words stay out when the list is full
    var total = 0, all = cur.length;
    cur = cur.filter(function (e, i) { total += e.length; return i < HYX_WORDS && total <= HYX_CHARS; });
    if (cur.length < all && notes && notes.indexOf("hyxFull") < 0) notes.push("hyxFull");
    if (JSON.stringify(cur) === before) return 0;
    if (cur.length) ext.hyx = cur; else delete ext.hyx;
    if (Object.keys(ext).length) s.ext = ext; else delete s.ext;
    doc.m = Math.max(now, (doc.m || 0) + 1);
    return 1;
  }
  // overprint: the swatches `swatch` (names, comma-separated) or the
  // colours of the frames `frame` overprint (on) or knock out (off);
  // the PDF decides overprint by colour, so a frame's colour overprints
  // everywhere it is used (note opBySwatch names them). black on|off:
  // 100 % black overprints (setup.ext.pf.bop, on by default). → number
  function setOverprint(doc, st, now, notes) {
    var n = 0, want = st.state === "on", ids = {}, names = [];
    function add(id) { if (id && !ids[id]) { ids[id] = 1; } }
    if (st.swatch) String(st.swatch).split(",").forEach(function (v) {
      var w = styleNamed(doc.swatches || [], v.trim());
      if (w) add(w.id); else if (notes && notes.indexOf("noSwatch") < 0) notes.push("noSwatch");
    });
    if (st.frame) String(st.frame).split(/[\s,]+/).filter(Boolean).forEach(function (fid) {
      var it = M.find(doc.items, fid);
      if (!it) { if (notes && notes.indexOf("noFrame") < 0) notes.push("noFrame"); return; }
      if (it.t !== "line") add(it.fill);
      if (it.stroke && it.sw > 0) add(it.stroke);
      if (it.gr && it.gr.st) it.gr.st.forEach(function (g) { add(g[1]); });
    });
    Object.keys(ids).forEach(function (id) {
      var w = M.find(doc.swatches || [], id);
      if (!w) return;
      var white = w.mode === "cmyk" ? w.v[0] + w.v[1] + w.v[2] + w.v[3] < 0.5 : w.v[0] === 255 && w.v[1] === 255 && w.v[2] === 255;
      if (want && white) { if (notes && notes.indexOf("opWhite") < 0) notes.push("opWhite"); return; }
      names.push(nameOf(w.name) || w.id);
      var on = !!(w.ext && w.ext.op);
      if (on === want) return;
      var x = Object.assign({}, w.ext || {});
      if (want) x.op = 1; else delete x.op;
      if (Object.keys(x).length) w.ext = x; else delete w.ext;
      M.touch(w, now);
      n++;
    });
    if (st.frame && names.length && notes) notes.push("opBySwatch: " + names.join(", "));
    if (st.black === "on" || st.black === "off") {
      var ext = Object.assign({}, doc.setup.ext || {}), pf = Object.assign({}, ext.pf || {});
      var was = pf.bop !== 0;
      if (was !== (st.black === "on")) {
        if (st.black === "on") delete pf.bop; else pf.bop = 0;
        if (Object.keys(pf).length) ext.pf = pf; else delete ext.pf;
        if (Object.keys(ext).length) doc.setup.ext = ext; else delete doc.setup.ext;
        doc.m = Math.max(now, (doc.m || 0) + 1);
        n++;
      }
    }
    return n;
  }
  // "1-2,5" → page ids by position
  function pageIdsAt(doc, spec) {
    var order = M.pagesInOrder(doc), on = {};
    String(spec || "").replace(/\s+/g, "").split(",").forEach(function (part) {
      var m = /^(\d{1,5})(?:-(\d{1,5}))?$/.exec(part);
      if (!m) return;
      var a = +m[1], b = m[2] ? +m[2] : a;
      if (b < a) { var t = a; a = b; b = t; }
      for (var i = a; i <= b && i <= order.length; i++) on[i] = 1;
    });
    return order.filter(function (p, i) { return on[i + 1]; }).map(function (p) { return p.id; });
  }
  var ED_KIND = { print: "print", ebook: "ebook", epub: "epub" };
  // the edition `v`: its id, its name, else the default one of that kind
  // ("print", "ebook", "epub", or the words the Export panel shows)
  function editionOf(list, v) {
    var k = String(v || "").replace(/\s+/g, " ").trim().toLowerCase();
    if (!k) return null;
    var byId = list.filter(function (p) { return p.id === k; })[0];
    if (byId) return byId;
    var byName = list.filter(function (p) { return p.n && p.n.toLowerCase() === k; })[0];
    if (byName) return byName;
    var words = { "print pdf": "print", "pdf": "print", "e-book pdf": "ebook", "ebook pdf": "ebook", "e-book": "ebook" };
    var kind = ED_KIND[k] || words[k];
    return kind ? list.filter(function (p) { return p.k === kind && !p.n; })[0] || list.filter(function (p) { return p.k === kind; })[0] || null : null;
  }
  // edition act set|remove: one edition's settings (setup.ext.out, via
  // outprof.js save, so the Export panel shows the same). → 0|1
  function setEdition(doc, st, now, env, notes) {
    var O = Out();
    if (!O) return 0;
    var list = O.list(doc).map(function (p) { return JSON.parse(JSON.stringify(p)); }), before = JSON.stringify(list);
    var p = editionOf(list, st.edition);
    function note(c) { if (notes && notes.indexOf(c) < 0) notes.push(c); }
    if (st.act === "remove") {
      if (!p) { note("noEdition"); return 0; }
      list = list.filter(function (x) { return x !== p; });
      if (!list.length) { note("lastEdition"); return 0; }
    } else {
      if (!p) {
        if (!st.kind) { note("noEdition"); return 0; }
        if (list.length >= O.MAX) { note("editionsFull"); return 0; }
        // LY-EDEF: an e-book keeps its empty pages; an illustrated book's EPUB is fixed layout
        var pics = st.kind === "epub" && O.illustrated && O.illustrated(doc);
        p = { id: O.newId(list), n: String(st.edition).trim().slice(0, 60), k: st.kind, fmt: "", blank: st.kind === "epub" && !pics ? 1 : 0, toc: st.kind === "epub" ? 1 : 0, q: st.kind === "print" ? "print" : "screen" };
        if (pics) p.fx = 1;
        if (st.kind === "print") { p.bleed = 1; p.marks = 0; p.spreads = 0; }
        list.push(p);
      } else if (st.kind && st.kind !== p.k) {
        p.k = st.kind;
        if (p.k === "print") { p.bleed = 1; p.marks = 0; p.spreads = 0; delete p.cover; } else { delete p.bleed; delete p.marks; delete p.spreads; }
      }
      if (st.new_name) p.n = String(st.new_name).trim().slice(0, 60);
      var oo = function (v, k) { if (v === "on") p[k] = 1; else if (v === "off") p[k] = 0; };
      oo(st.skip_empty, "blank"); oo(st.skip_contents, "toc");
      if (p.k === "print") { oo(st.print_bleed, "bleed"); oo(st.print_marks, "marks"); oo(st.print_spreads, "spreads"); }
      if (st.pictures) p.q = st.pictures;
      // LY-JPEG: 0 = the kind's own again; 40-100 / 72-600 set it
      if (st.quality === 0) delete p.jq; else if (st.quality >= 40 && st.quality <= 100) p.jq = st.quality; else if (st.quality > 0) note("badQuality");
      if (st.dpi === 0) delete p.ppi; else if (st.dpi >= 72 && st.dpi <= 600) p.ppi = st.dpi; else if (st.dpi > 0) note("badPpi");
      if (st.skip_pages === "none") delete p.drop;
      else if (st.skip_pages) { var ids = pageIdsAt(doc, st.skip_pages); if (ids.length) p.drop = ids; else note("noPages"); }
      // L2: any Layout document (by id or name), never this one
      // LY-COVDOC (inbox chat-20261212-4): the Assistant's and orOS Gate's
      // check runs on the document index, where pages is a count, so every
      // cover_doc was refused there; "doc-<id>" (as file names show it) counts
      var edDoc = function (v) {
        var k2 = norm(v), id = String(v).trim().replace(/^doc-/, ""), ok = (env.docs || []).filter(function (d) {
          return d && d.id !== doc.id && !d.del && (Array.isArray(d.pages) ? d.pages.length : typeof d.pages === "number" && d.pages > 0);
        });
        return ok.filter(function (d) { return d.id === id || d.id === String(v).trim(); })[0] || ok.filter(function (d) { return norm(d.name) === k2; })[0] || null;
      };
      if (st.cover_doc && p.k !== "print") {
        if (st.cover_doc === "none") delete p.cover;
        else {
          var cd = edDoc(st.cover_doc);
          if (cd) p.cover = cd.id; else note("noCoverDoc");
        }
      }
      // L2 (Glarolykoi 2026-12-08): the e-book PDF's last page from another document
      if (st.back_doc) {
        if (p.k !== "ebook") note("backDocEbook");
        else if (st.back_doc === "none") delete p.back;
        else { var bd = edDoc(st.back_doc); if (bd) p.back = bd.id; else note("noBackDoc"); }
      }
      if (p.k === "epub") {
        if (st.epub_layout) { var fx = { reflowable: 0, fixed: 1, pictures: 2 }[st.epub_layout]; if (fx) p.fx = fx; else delete p.fx; }
        if (st.epub_fonts === "on") delete p.nf; else if (st.epub_fonts === "off") p.nf = 1;
        if (st.epub_page_list === "on") delete p.npl; else if (st.epub_page_list === "off") p.npl = 1;
        if (st.epub_a11y) { if (st.epub_a11y === "none") delete p.cert; else p.cert = String(st.epub_a11y); }
      }
      if (st.isbn_from) {
        var data = env.pub, t0 = data ? pubTitles(data).filter(function (x) { return x.id === (doc.setup.ext && doc.setup.ext.pub); })[0] : null;
        if (st.isbn_from === "auto") p.fmt = "";
        else {
          var f = t0 && Array.isArray(t0.fmts) ? t0.fmts.filter(function (x) { return x && x.k === st.isbn_from; })[0] : null;
          if (f) p.fmt = f.id; else note("noFormat");
        }
      }
    }
    var after = O.norm({ v: 1, list: list });
    if (!after || JSON.stringify(after.list) === before) return 0;
    O.save(doc.setup, after.list);
    doc.m = Math.max(now, (doc.m || 0) + 1);
    return 1;
  }
  function norm(v) { return String(v || "").replace(/\s+/g, " ").trim().toLocaleLowerCase(); }
  // read_in_app: the editions as the Export panel shows them
  function editionsOut(doc, docs, data) {
    var O = Out();
    if (!O) return [];
    var pos = {}, kinds = { print: "print_pdf", ebook: "ebook_pdf", epub: "epub" };
    M.pagesInOrder(doc).forEach(function (p, i) { pos[p.id] = i + 1; });
    var t0 = pubTitles(data).filter(function (x) { return x.id === (doc.setup.ext && doc.setup.ext.pub); })[0];
    return O.list(doc).map(function (p) {
      var e = { id: p.id, name: p.n || "", kind: kinds[p.k], skip_empty: !!p.blank, skip_contents: !!p.toc, pictures: p.q, pages: O.pagesFor(doc, p).length };
      // LY-JPEG: what its pictures get
      if (p.k !== "epub") { e.ppi = p.ppi || (p.q === "screen" ? 150 : 300); e.jpeg_quality = p.jq || (p.k === "print" && p.q !== "screen" ? 90 : 85); }
      if (p.drop && p.drop.length) e.skip_pages = p.drop.map(function (id) { return pos[id]; }).filter(Boolean).sort(function (a, b) { return a - b; });
      if (p.k === "print") { e.bleed = !!p.bleed; e.marks = !!p.marks; e.spreads = !!p.spreads; }
      if (p.cover) { var cd = (docs || []).filter(function (d) { return d && d.id === p.cover; })[0]; e.cover_doc = cd ? cd.name || cd.id : p.cover; }
      if (p.back) { var bd = (docs || []).filter(function (d) { return d && d.id === p.back; })[0]; e.back_doc = bd ? bd.name || bd.id : p.back; }
      if (p.k === "epub") { e.epub_layout = p.fx === 2 ? "pictures" : p.fx === 1 ? "fixed" : "reflowable"; e.epub_fonts = !p.nf; e.epub_page_list = !p.npl; if (p.cert) e.epub_a11y = p.cert; }
      if (p.fmt) { var f = t0 && (t0.fmts || []).filter(function (x) { return x && x.id === p.fmt; })[0]; e.isbn_from = f ? f.k + (f.isbn ? " " + f.isbn : "") : p.fmt; }
      return e;
    });
  }
  // read_in_app: the print checks that need no text layout (too much
  // ink in a frame's colours, outlines under 0.25 pt, white that
  // overprints), always fresh; small rich-black text and missing glyphs
  // need Layout's own check (preflight_now)
  // T3: the Greek typography checks (designkit/greekcheck.js) by
  // story and paragraph, so Claude can fix them with para act text
  // (checks only: nothing changes by itself). off = setup.ext.pf.gr 0
  // or not a Greek document.
  function greekChecksOut(doc) {
    var R = Rp(), G = R && R.gk ? R.gk() : null;
    if (!G || !R.docGreek) return { on: false };
    if (!R.pfOf(doc).gr) return { on: false, why: "off (setup greek_checks on)" };
    if (!R.docGreek(doc)) return { on: false, why: "not a Greek document" };
    var counts = {}, list = [], n = 0;
    (doc.stories || []).forEach(function (st) {
      (st.paras || []).forEach(function (p, i) {
        G.check(R.paraPlain(p)).forEach(function (f) {
          n++;
          counts[f.rule] = (counts[f.rule] || 0) + 1;
          if (list.length < 60) list.push({ story: st.id, para: i + 1, rule: f.rule, text: f.ex });
        });
      });
    });
    return { on: true, total: n, by_rule: counts, first: list };
  }
  function printChecksOut(doc, live) {
    var R = Rp(), pf = R && R.pfOf ? R.pfOf(doc) : { ink: 300, bop: true }, pos = {}, out = { ink_limit_percent: pf.ink, black_overprints: !!pf.bop, too_much_ink: [], hairlines: [], white_overprints: [] };
    M.pagesInOrder(doc).forEach(function (p, i) { pos[p.id] = i + 1; });
    var sw = function (id) { return id ? M.find(doc.swatches || [], id) : null; };
    doc.items.forEach(function (it) {
      if (it.hide || !pos[it.pg]) return;
      var cols = [];
      if (it.t !== "line" && it.fill) cols.push(it.fill);
      if (it.stroke && it.sw > 0) cols.push(it.stroke);
      if (it.gr && it.gr.st) it.gr.st.forEach(function (g) { cols.push(g[1]); });
      cols.forEach(function (id) {
        var w = sw(id);
        if (!w) return;
        if (w.mode === "cmyk") {
          var tot = w.v[0] + w.v[1] + w.v[2] + w.v[3];
          if (tot > pf.ink + 0.5 && !out.too_much_ink.some(function (x) { return x.frame === it.id; })) out.too_much_ink.push({ frame: it.id, page: pos[it.pg], colour: nameOf(w.name) || w.id, total_percent: Math.round(tot) });
          if (w.ext && w.ext.op && tot < 0.5) out.white_overprints.push({ frame: it.id, page: pos[it.pg] });
        }
      });
      if (it.stroke && it.sw > 0 && it.sw < 0.25 - 1e-9) out.hairlines.push({ frame: it.id, page: pos[it.pg], stroke_pt: it.sw });
    });
    out.overprinting_colours = (doc.swatches || []).filter(function (w) { return R && R.overprints ? R.overprints(doc, w) : w.ext && w.ext.op; }).map(function (w) { return nameOf(w.name) || w.id; });
    var lp = live && Array.isArray(live.problems) ? live.problems : null;
    if (lp) {
      var pick = function (code) { return lp.filter(function (x) { return x && x.problem === code; }).slice(0, 40); };
      out.small_rich_black_text = pick("richBlack");
      out.missing_glyphs = pick("glyph");
      out.text_ink = pick("ink").filter(function (x) { return !out.too_much_ink.some(function (y) { return y.frame === x.frame; }); });
      out.layout_checked = live.checked;
      if (live.note) out.note = live.note;
    } else out.note = (live && live.note) || "Small rich-black text and missing glyphs come from Layout's own check: open the document in Layout and read it again.";
    return out;
  }

  var api = { settleSizes: settleSizes, sameOwnSize: sameOwnSize, setSetup: setSetup, setHyphenation: setHyphenation, HYX_WORDS: HYX_WORDS, HYX_CHARS: HYX_CHARS, setOverprint: setOverprint, setEdition: setEdition, editionOf: editionOf, editionsOut: editionsOut, printChecksOut: printChecksOut, titleNamed: titleNamed, pageIdsAt: pageIdsAt, addShape: addShape, gradOf: gradOf, lookOf: lookOf, isbnOk: isbnOk, issnOk: issnOk, placeBarcode: placeBarcode, pubIsbn: pubIsbn, barcodeW: barcodeW, BC_MIN: BC_MIN, spellWords: spellWords, docDict: docDict, setComment: setComment, commentsOf: commentsOf, settleChanges: settleChanges, restoreInto: restoreInto, versionsList: versionsList, versionPick: versionPick, versionCompare: versionCompare, reviewOut: reviewOut,
              ratioLocked: ratioLocked, sizeTyped: sizeTyped, rotSnap: rotSnap, combinePages: combinePages, combinePart: combinePart, pageCopier: pageCopier, coverSpine: coverSpine, setPicture: setPicture, swapPicture: swapPicture, pagesBack: pagesBack, setSwatch: setSwatch, inkOf: inkOf, rotOf: rotOf, placeFree: placeFree, outLimits: outLimits, setPage: setPage, setWrap: setWrap, anchorItem: anchorItem, releaseItem: releaseItem, links: links, setSection: setSection, setPageSize: setPageSize, movePages: movePages, dupPages: dupPages, masterPages: masterPages, defMaster: defMaster, natSort: natSort, natCmp: natCmp, normPath: normPath, pathOk: pathOk, makeDoc: makeDoc, frameFor: frameFor, placePictures: placePictures,
              fullPage: fullPage, bleedTargets: bleedTargets, needPx: needPx, applyFill: applyFill, noBleed: noBleed, outline: outline, PIC: PIC,
              styleNamed: styleNamed, defStyle: defStyle, fontFor: fontFor, fontKey: fontKey, listFont: listFont, swatchFor: swatchFor, playStyles: playStyles, parseParas: parseParas, addFrame: addFrame, modFrame: modFrame, masterField: masterField, setStory: setStory, addTable: addTable, setEffects: setEffects, clearPage: clearPage, housePages: housePages, PLAY: PLAY };
  if (node) module.exports = api;
  else root.LayoutPro = api;
})(typeof window !== "undefined" ? window : this);
