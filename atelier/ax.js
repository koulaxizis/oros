// ============================================================
// orOS Atelier — design model on top of designkit (v1.0.0)
// An Atelier design IS a designkit document (designkit/model.js:
// pages, items, per-entity merge, tombstones). What Canva-style
// design needs beyond DTP lives on each item as `ax`, kept through
// storage, merge and imports by M.setItemExt(normAx):
//   ax.k   "text" | "shape" | "icon" | "photo" | "line"
//          (base item t: text/shape/icon → "rect", photo → "img",
//          line → "line"; a mismatch drops the item's extras; a kind
//          this copy does not know is kept whole as `axu` and drawn as
//          a locked "Needs a newer orOS" box, designkit wave L0)
//   bg     1 = the page background (one per page, bottom, full page)
//   fc/sc  fill / stroke colour "#rrggbb" ("" = none)
//   g      gradient fill { a, b, ang } (shapes + backgrounds)
//   shp    shape id (fx.SHAPES): the shape of a shape, the mask of a
//          photo; rd = roundness 0..100 (rounded / bubble; default 30)
//   ico    icon id (library/icons.js), drawn with sc
//   text:  tx, font (sans|serif|mono|fs_<fontsource id>; with ext.fam the
//          stand-in), size (pt), b, i, u, caps, al l|c|r|j,
//          lh (line height %), tr (tracking 1/1000 em),
//          tfx (fx.normTextFx, omitted when "none" without an outline ow/oc, TFX-OL), cv (curve)
//   photo: adj (fx.normAdjust, omitted at identity), flt (preset id),
//          flh / flv (flips); crop = designkit's custom fit
//          (ix, iy, isc on the item)
//   line:  as / ae arrow heads ("" | "arrow" | "dot")
//   an     entrance animation fade|rise|pop|wipe|type (type: text)
//   dur/ptr the page background only: seconds the page shows (1..60,
//          default 5) and the transition to it (none|fade|slide|push|
//          zoom, default fade); see anim.js
//   vid    a photo that is a video element: vid (clip id), vs / ve
//          (trim), mu, vol, nl; see clips.js
//   au/av/ao the page background only: the page's sound (clip id),
//          its volume and where in it the page starts; see clips.js
//   cr     credit of a piece from an open source (media.normCredit)
//   table: tb (objects.js normTable), font, size (text size before
//          shrink-to-fit, default 24), al l|c|r; fc text, sc lines
//   chart: ch (objects.js normChart), fc background, size labels
// Groups (wave CV-1): designkit's own item.grp (an id, as Layout uses
//   it): elements with the same grp on a page are one group; a tap
//   picks the group, a second tap the element inside it.
// Since wave B1 (R39: new fields live in the item's `ext`, not here):
//   ext.lnk  the element's link: https / http / mailto / tel, or
//            "#p<n>" = page n of the same design (normLink); the web
//            page export (webout.js) and the PDF make it clickable
// Since wave C1 (blend, atelier/blend.js):
//   ext.pth  a shape's own outline: designkit path text in unit space
//            (fractions of the box, "M0 0C…Z"), in chunks of at most
//            4000 chars (normX's string limit); drawn instead of shp
//            by shapeCmds(). Older copies ignore it and draw shp, the
//            nearer end's shape, so the file still opens.
//   ext.bl   { g, a, b, n, i }: this shape is step i of n of blend g
//            between items a and b (re-made by Blend › Update)
// Since wave AC3 (own fonts, Canva PowerPoint fonts):
//   ext.fam  on a text item: "uf_<16 hex>", a font file of the user's
//            on the orOS disk (designkit/fonts.js), drawn instead of
//            ax.font, which stays the stand-in (older copies and a
//            device without the file draw it). The design lists the
//            files in setup.ext.fonts [{ id, name, fb, r, b, i, bi }]
//            as a Layout document does; useDocFonts() registers them.
//   ext.kern 1 on a text item: the font's pair kerning (LY-KERN,
//            designkit/text.js) in layout and drawing, as Canva sets
//            text (the PowerPoint import sets it; older copies lay the
//            text out without it).
// Since wave C2 (morph, atelier/morph.js):
//   ext.anim on an element (wave CV-A, anim.js norm): its Canva-style
//            animation { in, out, em: { e, d, sp, by }, t0, t1 }; ax.an
//            keeps the nearest older entrance for older copies
//   ext.pan  on a page background { e, d, sp }: the page animation
//            (every element without its own entrance)
//   ext.gif  on a photo: a moving GIF (clips.js), the picture is its
//            first frame
//   ext.mph  1 on a page background: the page morphs in from the page
//            before it; ptr stays what older copies show instead
// Since CL-1 (photo collage, atelier/collage.js):
//   ext.clg  on a photo { i }: box i of the page's collage; on a page
//            background { l, g, r }: grid id, spacing and corners
// Since wave V3 (text on a path, atelier/vector.js):
//   ext.tp   on a text item { d, o, s }: the text runs along the
//            outline d (unit path text in the box, as ext.pth, chunks
//            of ≤ 4000 chars), one line; o 0..100 = the anchor along
//            it (%), s -1 = the other side (omitted when 1). The box
//            is the outline's box, so moving and resizing carry the
//            outline. Older copies draw the text straight in the box.
// Defaults are omitted, keys come in one fixed order: the record is
// canonical (R26), so equal designs give equal JSON on every device.
// Pure: no DOM. Exposes window.AtelierAX (browser) or module.exports.
// ============================================================
(function (root) {
  "use strict";

  var M, T, FX, MEDIA, CL, OB, VEC;
  if (typeof module !== "undefined" && module.exports) {
    M = require("../designkit/model.js"); T = require("../designkit/text.js"); VEC = require("../designkit/vector.js");
    FX = require("../designkit/fx.js"); MEDIA = require("../designkit/media.js");
    CL = require("./clips.js"); OB = require("./objects.js");
  } else {
    M = root.orosDK.model; T = root.orosDK.text; FX = root.orosDK.fx; MEDIA = root.orosDK.media;
    CL = root.AtelierClips; OB = root.AtelierObjects; VEC = root.orosDK.vector;
  }
  // designkit/packs.js (wave PK-1) may be missing where only drawing is loaded
  function packsMod() {
    if (typeof module !== "undefined" && module.exports) return require("../designkit/packs.js");
    return root.orosDK && root.orosDK.packs;
  }

  var KINDS = ["text", "shape", "icon", "photo", "line", "table", "chart"];
  var BASE = { text: "rect", shape: "rect", icon: "rect", photo: "img", line: "line", table: "rect", chart: "rect" };
  var TABLE_SIZE = 24;
  var SHAPE_IDS = FX.SHAPES.map(function (s) { return s.id; });
  var FILTER_IDS = FX.FILTERS.map(function (f) { return f.id; });
  var ALIGNS = ["l", "c", "r", "j"];
  var HEADS = ["", "arrow", "dot"];
  var ANIMS = ["fade", "rise", "pop", "wipe", "type"];             // anim.js
  var TRANSITIONS = ["none", "fade", "slide", "push", "zoom"];
  var DUR_DEF = 5, PTR_DEF = "fade";
  var MAX_TX = 5000;
  var TEXT_DEF = { font: "sans", size: 48, lh: 120, al: "l" };
  var RD_DEF = 30;                 // fx.shapePath's default roundness

  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function num(v, lo, hi, def) { return isNum(v) ? Math.min(hi, Math.max(lo, Math.round(v * 100) / 100)) : def; }
  function int(v, lo, hi, def) { return isNum(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : def; }
  function bit(v) { return v === 1 || v === true ? 1 : 0; }
  function oneOf(v, list, def) { return list.indexOf(v) >= 0 ? v : def; }

  // Fonts: designkit's own families (sans, serif, mono) or a
  // Fontsource family as "fs_<id with _ for ->" (fetched on demand,
  // cached per device; unknown or offline falls back to sans).
  var FS_FONT = /^fs_[a-z0-9]+(_[a-z0-9]+)*$/;
  function isExtraFont(id) { return typeof id === "string" && id.length <= 63 && FS_FONT.test(id); }
  function fontId(v) { return isExtraFont(v) ? v : oneOf(v, T.FAMILY_IDS, TEXT_DEF.font); }
  function fsSlug(id) { return id.slice(3).replace(/_/g, "-"); }
  function fsIdOf(slug) { return "fs_" + String(slug).replace(/-/g, "_"); }
  function fsName(id) { return fsSlug(id).split("-").map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(" "); }
  function ensureFont(id, name) {
    if (!isExtraFont(id) || (T.FAMILIES[id] && T.FAMILIES[id].urls)) return;
    var urls = MEDIA && MEDIA.fontsourceUrls ? MEDIA.fontsourceUrls(fsSlug(id)) : null;
    if (urls) T.registerFamily(id, { name: name || fsName(id), urls: urls, fallback: "sans" });
  }
  function fontName(id) {
    ensureFont(id);
    var f = T.FAMILIES[id];
    return f ? f.name : UF_FONT.test(id) ? "Font" : fsName(id);
  }
  // Own fonts (ext.fam, see the header): only a family this device
  // registered from the design's list counts, else the stand-in.
  var UF_FONT = /^uf_[0-9a-f]{16}$/, FILE_RE = /^[0-9a-f]{64}\.ttf$/, FB = ["sans", "serif", "mono"];
  function famOf(it) {
    var f = it && it.ext && it.ext.fam;
    return typeof f === "string" && UF_FONT.test(f) && T.FAMILIES[f] && T.FAMILIES[f].urls ? f : "";
  }
  function fontOf(it) { return famOf(it) || (it && it.ax && it.ax.font) || TEXT_DEF.font; }
  // Sets an item's font (in place): an own font goes to ext.fam with
  // ax.font kept as the stand-in; any other font clears ext.fam. Every
  // font change goes through here.
  function setFont(it, id) {
    if (!it || !it.ax) return;
    if (UF_FONT.test(id || "")) {
      if (it.ax.k === "text") { it.ext = it.ext || {}; it.ext.fam = id; dropRunFonts(it); }   // tables keep ax.font
      return;
    }
    it.ax.font = id;
    if (it.ext && it.ext.fam !== undefined) delete it.ext.fam;
    dropRunFonts(it);
  }
  // a font chosen for the whole text replaces the runs' own fonts
  function dropRunFonts(it) {
    if (!it.ext) return;
    if (Array.isArray(it.ext.runs)) {
      it.ext.runs.forEach(function (r) { if (r) delete r.fam; });
      if (it.ext.runs.every(function (r) { return !r || (r.b === undefined && r.i === undefined && r.fc === undefined); })) delete it.ext.runs;
    }
    if (!Object.keys(it.ext).length) delete it.ext;
  }
  // The design's own font files: [{ id, name, fb, r, b, i, bi }] (valid
  // entries only).
  function docFonts(doc) {
    var x = doc && doc.setup && doc.setup.ext, out = [];
    (x && Array.isArray(x.fonts) ? x.fonts : []).forEach(function (e) {
      if (!e || !UF_FONT.test(e.id) || !FILE_RE.test(e.r || "")) return;
      var o = { id: e.id, name: String(e.name || "").replace(/[\u0000-\u001F]/g, "").slice(0, 60) || e.id, fb: FB.indexOf(e.fb) >= 0 ? e.fb : "sans", r: e.r };
      ["b", "i", "bi"].forEach(function (v) { if (FILE_RE.test(e[v] || "")) o[v] = e[v]; });
      out.push(o);
    });
    return out;
  }
  // Registers them with designkit/text.js ("asset:<file>": the fetcher
  // reads /internal/Fonts). Returns how many it knew.
  function useDocFonts(doc) {
    var list = docFonts(doc);
    list.forEach(function (e) {
      var urls = {};
      ["r", "b", "i", "bi"].forEach(function (v) { urls[v] = e[v] ? ["asset:" + e[v]] : []; });
      T.registerFamily(e.id, { name: e.name, urls: urls, fallback: e.fb });
    });
    return list.length;
  }
  function col(v) { return FX.normColor(v); }
  function text(v) {
    return typeof v === "string"
      ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").slice(0, MAX_TX)
      : "";
  }

  // ---------- 1. Normalizer (registered with designkit/model.js) ----------
  function normAx(a, it) {
    if (!a || typeof a !== "object") return null;
    var k = oneOf(a.k, KINDS, "");
    if (!k || !it || BASE[k] !== it.t) return null;
    var o = { k: k };
    if ((k === "shape" || k === "photo") && bit(a.bg)) o.bg = 1;
    // guides of a cover template (Mockups): seen in the editor only
    if (k === "photo" && bit(a.tg)) o.tg = 1;
    // AI-MARK: a picture an AI made ("g") or redrew ("e"); exports say so
    if (k === "photo" && (a.ai === "g" || a.ai === "e")) o.ai = a.ai;
    var fc = col(a.fc), sc = col(a.sc);
    if (k !== "photo" && k !== "line" && fc) o.fc = fc;
    if ((k === "shape" || k === "icon" || k === "line" || k === "table") && sc) o.sc = sc;
    if (k === "shape" && a.g && typeof a.g === "object") {
      var ga = col(a.g.a), gb = col(a.g.b);
      if (ga && gb) {
        o.g = { a: ga, b: gb, ang: int(a.g.ang, -360, 360, 90) };
        // GRAD-OP: how opaque each end is, in percent; stored only below
        // 100, so a gradient without them is the solid one it always was
        var oa = int(a.g.oa, 0, 100, 100), ob = int(a.g.ob, 0, 100, 100);
        if (oa < 100) o.g.oa = oa;
        if (ob < 100) o.g.ob = ob;
      }
    }
    if (k === "shape" || k === "photo") {
      var shp = oneOf(a.shp, SHAPE_IDS, "");
      if (k === "shape" && !shp) shp = "rect";
      if (shp && !(k === "photo" && shp === "rect")) o.shp = shp;
      var rd = int(a.rd, 0, 100, RD_DEF);
      if (rd !== RD_DEF) o.rd = rd;
    }
    if (k === "icon") {
      o.ico = typeof a.ico === "string" && /^[a-z0-9-]{1,48}$/.test(a.ico) ? a.ico : "square";
    }
    if (k === "text") {
      o.tx = text(a.tx);
      o.font = fontId(a.font);
      ensureFont(o.font);
      o.size = num(a.size, 2, 2000, TEXT_DEF.size);
      if (bit(a.b)) o.b = 1;
      if (bit(a.i)) o.i = 1;
      if (bit(a.u)) o.u = 1;
      if (bit(a.caps)) o.caps = 1;
      var al = oneOf(a.al, ALIGNS, TEXT_DEF.al);
      if (al !== TEXT_DEF.al) o.al = al;
      // tenths of a % (CV-F1: Canva's whole-pixel line pitch); older copies round
      var lh = isNum(a.lh) ? Math.min(300, Math.max(70, Math.round(a.lh * 10) / 10)) : TEXT_DEF.lh;
      if (lh !== TEXT_DEF.lh) o.lh = lh;
      var tr = int(a.tr, -200, 1000, 0);
      if (tr) o.tr = tr;
      if (a.tfx && typeof a.tfx === "object") {
        var tfx = FX.normTextFx(a.tfx);
        if (tfx.type !== "none" || tfx.ow > 0) o.tfx = tfx;   // TFX-OL: an outline alone keeps it
      }
      var cv = int(a.cv, -100, 100, 0);
      if (cv) o.cv = cv;
    }
    if (k === "table") {
      o.tb = OB.normTable(a.tb) || { rows: [[""]] };
      var tf = fontId(a.font);
      if (tf !== TEXT_DEF.font) o.font = tf;
      ensureFont(tf);
      var ts = num(a.size, 2, 2000, TABLE_SIZE);
      if (ts !== TABLE_SIZE) o.size = ts;
      var tal = oneOf(a.al, ["l", "c", "r"], "l");
      if (tal !== "l") o.al = tal;
    }
    if (k === "chart") {
      o.ch = OB.normChart(a.ch) || { t: "col", rows: [[""]] };
      if (isNum(a.size)) o.size = num(a.size, 2, 2000, 12);
    }
    if (k === "photo") {
      if (a.adj && typeof a.adj === "object" && !FX.isIdentity(a.adj)) o.adj = FX.normAdjust(a.adj);
      var flt = oneOf(a.flt, FILTER_IDS, "none");
      if (flt !== "none") o.flt = flt;
      if (bit(a.flh)) o.flh = 1;
      if (bit(a.flv)) o.flv = 1;
      // a video element: the picture is its poster frame (clips.js)
      if (!o.bg && CL.isVideo(a.vid)) {
        o.vid = a.vid;
        var vs = num(a.vs, 0, CL.MAX_LEN, 0), ve = num(a.ve, 0, CL.MAX_LEN, 0);
        if (vs) o.vs = vs;
        if (ve > vs + 0.1) o.ve = ve;
        if (bit(a.mu)) o.mu = 1;
        var vol = int(a.vol, 0, 100, 100);
        if (vol !== 100) o.vol = vol;
        if (bit(a.nl)) o.nl = 1;
      }
    }
    if (k === "line") {
      var as = oneOf(a.as, HEADS, ""), ae = oneOf(a.ae, HEADS, "");
      if (as) o.as = as;
      if (ae) o.ae = ae;
    }
    // animation (video, GIF, preview): an entrance per element; the
    // page background carries the page's duration and transition
    if (o.bg) {
      var dur = int(a.dur, 1, 60, DUR_DEF);
      if (dur !== DUR_DEF) o.dur = dur;
      var ptr = oneOf(a.ptr, TRANSITIONS, PTR_DEF);
      if (ptr !== PTR_DEF) o.ptr = ptr;
      // the page's sound (clips.js)
      if (CL.isSound(a.au)) {
        o.au = a.au;
        var av = int(a.av, 0, 100, 100);
        if (av !== 100) o.av = av;
        var ao = num(a.ao, 0, CL.MAX_LEN, 0);
        if (ao) o.ao = ao;
        // the credit of a sound from an open library (MEDIA-AV)
        if (a.acr && typeof a.acr === "object" && MEDIA) {
          var acr = MEDIA.normCredit(a.acr);
          if (acr) o.acr = acr;
        }
      }
    } else {
      var an = oneOf(a.an, ANIMS, "");
      if (an && !(an === "type" && k !== "text")) o.an = an;
    }
    if (a.cr && typeof a.cr === "object" && MEDIA) {
      var cr = MEDIA.normCredit(a.cr);
      if (cr) o.cr = cr;
    }
    return o;
  }

  M.setItemExt(normAx, function (k) { return KINDS.indexOf(k) >= 0; });

  // ---------- 2. Designs ----------
  // opts: { name, w, h (points; 1 px of a screen design = 1 pt),
  //         unit "px" | "mm", bg colour, pages }
  function newDesign(opts, now) {
    opts = opts || {};
    var mm = opts.unit === "mm";
    var d = M.newDoc({
      name: opts.name, w: opts.w, h: opts.h, unit: mm ? "mm" : "pt",
      bleed: mm ? 3 * M.PT_PER.mm : 0, mt: 0, mb: 0, mi: 0, mo: 0, pages: opts.pages || 1
    }, now);
    // no masters / styles / swatches: Atelier keeps its look on items
    d.masters = []; d.pstyles = []; d.cstyles = []; d.swatches = [];
    d.pages.forEach(function (p) {
      p.ms = "";
      addBackground(d, p.id, opts.bg || "#ffffff", now);
    });
    return M.normDoc(d);
  }

  function nextZ(doc, pg) {
    var z = 0;
    doc.items.forEach(function (it) { if (it.pg === pg && it.z > z) z = it.z; });
    return z + 1;
  }

  // spec: base fields (x, y, w, h, rot, op, sw, z) + ax fields.
  // Returns the normalized item pushed into doc.items (or null).
  function addItem(doc, pg, spec, now) {
    if (doc.items.length >= M.MAX_ITEMS) return null;
    var k = spec.k;
    var it = {
      id: M.newId("it"), m: now, t: BASE[k] || "rect", pg: pg,
      x: spec.x || 0, y: spec.y || 0,
      w: spec.w === undefined ? 100 : spec.w, h: spec.h === undefined ? 100 : spec.h,
      rot: spec.rot || 0, op: spec.op === undefined ? 100 : spec.op,
      sw: spec.sw === undefined ? (k === "line" ? 4 : 0) : spec.sw,
      z: spec.z === undefined ? nextZ(doc, pg) : spec.z, lock: spec.lock ? 1 : 0
    };
    if (k === "photo") {
      it.a = spec.a || ""; it.nm = spec.nm || ""; it.iw = spec.iw || 0; it.ih = spec.ih || 0;
      it.fit = spec.fit || "fill"; it.ix = spec.ix || 0; it.iy = spec.iy || 0; it.isc = spec.isc || 1;
    }
    var ax = {};
    Object.keys(spec).forEach(function (key) {
      if (["x", "y", "w", "h", "rot", "op", "sw", "z", "lock", "a", "nm", "iw", "ih", "fit", "ix", "iy", "isc", "ext", "grp"].indexOf(key) < 0) ax[key] = spec[key];
    });
    it.ax = ax;
    if (spec.grp) it.grp = spec.grp;                   // a group (wave CV-1: designkit item.grp, as in Layout)
    if (spec.ext && typeof spec.ext === "object") it.ext = spec.ext;
    var n = M.normItem(it);
    if (!n || !n.ax) return null;
    if (n.ax.k === "text") n.h = textHeight(n);
    doc.items.push(n);
    return n;
  }

  function addBackground(doc, pg, colour, now) {
    return addItem(doc, pg, { k: "shape", bg: 1, shp: "rect", fc: colour, x: 0, y: 0, w: doc.setup.w, h: doc.setup.h, z: -1e9, lock: 1 }, now);
  }
  function background(doc, pg) {
    for (var i = 0; i < doc.items.length; i++) {
      var it = doc.items[i];
      if (it.pg === pg && it.ax && it.ax.bg) return it;
    }
    return null;
  }

  // ---------- 3. Text ----------
  var PS_ID = "ps-ax";
  function textStyle(ax, it) {
    return {
      id: PS_ID, m: 1, name: "ax", font: (it && famOf(it)) || ax.font || TEXT_DEF.font, size: ax.size || TEXT_DEF.size,
      lead: (ax.size || TEXT_DEF.size) * (ax.lh || TEXT_DEF.lh) / 100, align: ax.al || TEXT_DEF.al,
      b: ax.b ? 1 : 0, i: ax.i ? 1 : 0, u: ax.u ? 1 : 0, caps: ax.caps ? 1 : 0,
      track: ax.tr || 0, color: "", sb: 0, sa: 0, fi: 0, li: 0, ri: 0, bul: 0,
      ext: it && it.ext && it.ext.kern === 1 ? { kern: 1 } : undefined
    };
  }
  // it: the item, for its runs (ext.runs) → character styles in cs
  function storyOf(ax, it, cs) {
    var src = ax.tx || "", runs = runsOf(it);
    if (!runs) {
      return {
        id: "st-ax", paras: src.split("\n").map(function (line) {
          return { ps: PS_ID, runs: line ? [{ t: line }] : [] };
        })
      };
    }
    var paras = [{ ps: PS_ID, runs: [] }], at = 0;
    runs.forEach(function (r, ri) {
      var id = "cs-" + ri, st = { id: id, m: 1, name: id };
      if (r.b !== undefined) st.b = r.b;
      if (r.i !== undefined) st.i = r.i;
      if (r.fam !== undefined && famOf({ ext: { fam: r.fam } })) { st.font = ax.font || TEXT_DEF.font; st.ext = { fam: r.fam }; }
      if (typeof r.fc === "string" && HEX6I.test(r.fc)) st.color = r.fc.toLowerCase();     // CV-F1: a word in its own colour
      if (cs) cs.push(st);
      src.slice(at, at + r.n).split("\n").forEach(function (part, k) {
        if (k) paras.push({ ps: PS_ID, runs: [] });
        if (part) paras[paras.length - 1].runs.push({ t: part, cs: id });
      });
      at += r.n;
    });
    return { id: "st-ax", paras: paras };
  }
  // Runs of one text item in other looks (ext.runs, AC3b): [{ n, b?,
  // i?, fam? }] over ax.tx in order; they count only when their lengths
  // add up to the text (an edit that changes the text drops them).
  function runsOf(it) {
    var r = it && it.ext && it.ext.runs, n = 0;
    if (!Array.isArray(r) || !r.length || r.length > MAX_RUNS) return null;
    for (var i = 0; i < r.length; i++) {
      if (!r[i] || !(r[i].n >= 1) || r[i].n % 1) return null;
      n += r[i].n;
    }
    return n === ((it.ax && it.ax.tx) || "").length ? r : null;
  }
  var MAX_RUNS = 400, HEX6I = /^#[0-9a-f]{6}$/i;
  // The colour a run is painted in by one paint pass: its own colour
  // (ext.runs fc) where the pass uses the text's colour, else the pass's.
  function runColor(p, fill, r) {
    var c = r && r.color;
    if (!c || !HEX6I.test(c) || !p || !p.color) return p ? p.color : c;
    // an offset copy (a shadow in the text's colour) keeps one colour
    if (p.dx || p.dy) return p.color;
    return String(p.color).toLowerCase() === String(fill || "#000000").toLowerCase() ? c : p.color;
  }
  // A gradient's own stops and shape (ext.gs, AC3b) over ax.g, which
  // stays the two-colour stand-in: { st: [[pos 0..1, "#rrggbb"], …]
  // (2-10, in order), r: 1 for radial, c: [x, y] its centre as parts
  // of the box }. It counts only while its end colours are ax.g's, so a
  // gradient changed anywhere else in Atelier shows as changed.
  // Returns it checked, or null.
  var HEX6 = /^#[0-9a-f]{6}$/;
  function gradOf(it) {
    var g = it && it.ext && it.ext.gs, sa = it && it.ax && it.ax.g;
    if (!g || !sa || !Array.isArray(g.st) || g.st.length < 2 || g.st.length > 10) return null;
    if (String(g.st[0][1]).toLowerCase() !== String(sa.a).toLowerCase() || String(g.st[g.st.length - 1][1]).toLowerCase() !== String(sa.b).toLowerCase()) return null;
    for (var i = 0; i < g.st.length; i++) {
      var x = g.st[i];
      if (!Array.isArray(x) || !(x[0] >= 0 && x[0] <= 1) || !HEX6.test(x[1]) || (i && x[0] < g.st[i - 1][0])) return null;
    }
    var c = Array.isArray(g.c) && g.c[0] >= 0 && g.c[0] <= 1 && g.c[1] >= 0 && g.c[1] <= 1 ? g.c : [0.5, 0.5];
    return { st: g.st, r: g.r === 1 ? 1 : 0, c: c };
  }
  // The stops a shape's gradient is painted with: [[pos 0..1,
  // "#rrggbb", opacity 0..1], …], its own stops (gradOf) or its two
  // ends, each faded between the ends' opacities (GRAD-OP, ax.g.oa/ob)
  function gradStops(it) {
    var g = it && it.ax && it.ax.g;
    if (!g) return [];
    var own = gradOf(it), st = own ? own.st : [[0, g.a], [1, g.b]];
    var oa = (g.oa >= 0 && g.oa < 100 ? g.oa : 100) / 100, ob = (g.ob >= 0 && g.ob < 100 ? g.ob : 100) / 100;
    return st.map(function (x) { return [x[0], x[1], Math.round((oa + (ob - oa) * x[0]) * 1000) / 1000]; });
  }
  // "#rrggbb" + opacity → a CSS colour
  function rgbaOf(hex, a) {
    if (!(a < 1)) return hex;
    var n = parseInt(String(hex).slice(1), 16);
    return "rgba(" + (n >> 16 & 255) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + Math.max(0, a) + ")";
  }
  // Keeps an item's runs in step with an edit of its text: the changed
  // stretch is cut from the runs it covered and what was typed joins
  // the run it was typed in.
  function editRuns(it, before, after) {
    if (!runsOf(it) || before === after) return;
    var p = 0, q = 0;
    while (p < before.length && p < after.length && before[p] === after[p]) p++;
    while (q < before.length - p && q < after.length - p && before[before.length - 1 - q] === after[after.length - 1 - q]) q++;
    var d0 = p, d1 = before.length - q, ins = after.length - p - q, at = 0, put = false;
    it.ext.runs.forEach(function (r) {
      var a = at, b = at + r.n;
      at = b;
      r.n -= Math.max(0, Math.min(b, d1) - Math.max(a, d0));
      if (!put && p <= b) { r.n += ins; put = true; }
    });
    it.ext.runs = it.ext.runs.filter(function (r) { return r.n > 0; });
    if (!it.ext.runs.length) delete it.ext.runs;
    if (!Object.keys(it.ext).length) delete it.ext;
  }
  // it: the item, for its own font (ext.fam); without it, ax.font.
  function fontKeyOf(ax, it) {
    var f = (it && famOf(it)) || ax.font;
    ensureFont(f);
    return T.fontKey(f || TEXT_DEF.font, ax.b, ax.i);
  }

  // Lines of a text item (frame-local points, y = baseline), laid out
  // by designkit/text.js in a frame as wide as the box and as tall as
  // the text needs. Returns { lines, h }.
  function textLayout(it) {
    var ax = it.ax || {};
    var ps = textStyle(ax, it);
    var cs = [], story = storyOf(ax, it, cs);
    // slack: a word a hair wider than the box stays on its line, as in
    // Canva, whose boxes fit its own (slightly narrower) measure (CV-F3)
    var slack = Math.max((ax.size || TEXT_DEF.size) * 0.002, Math.max(1, it.w) * 0.0005);
    var res = T.layoutChain(story, [{ id: "f", w: Math.max(1, it.w), h: 1e7, cols: 1, gut: 0, inset: 0, valign: "t", excl: [], ctx: {}, slack: slack }], { ps: [ps], cs: cs });
    var lines = res.frames.f.lines;
    var lead = ps.lead;
    var h = lines.length ? lines[lines.length - 1].y + Math.max(lines[lines.length - 1].d, lead * 0.25) : lead;
    return { lines: lines, h: Math.max(lead * 0.5, h) };
  }

  // Curved text: one line along an arc (fx.curveGlyphs), or along the
  // item's own outline (ext.tp, wave V3). Arc glyphs are centred on
  // the box, path glyphs sit where the outline puts them (the box is
  // the outline's, glyphs past an open end are left out); returns { glyphs:[{ch, x, y, rot}], w, h, key,
  // size } with x/y relative to the box centre (y = baseline).
  function curveLayout(it) {
    var ax = it.ax || {};
    var key = fontKeyOf(ax, it), size = ax.size || TEXT_DEF.size;
    var s = (ax.tx || "").replace(/\n+/g, " ");
    if (ax.caps) s = s.toLocaleUpperCase();
    var chars = T.clusters(s), x = 0, list = [];
    chars.forEach(function (ch) {
      var w = T.measure(key, ch, size, ax.tr || 0);
      list.push({ x: x, w: w, ch: ch });
      x += w;
    });
    var tp = tpOf(it);
    if (tp) {
      var bw = Math.max(0.01, it.w || 0), bh = Math.max(0.01, it.h || 0);
      var on = VEC && VEC.alongPath(VEC.scaled(tp.unit, bw, bh), list, { o: tp.o, al: ax.al || TEXT_DEF.al, s: tp.s });
      var gl = [];
      (on || []).forEach(function (p, i) {
        if (!p.hide) gl.push({ ch: list[i].ch, w: list[i].w, x: p.x - bw / 2, y: p.y - bh / 2, rot: Math.round(p.rot * 10000) / 10000 });
      });
      return { glyphs: gl, w: bw, h: bh, key: key, size: size, tp: 1, over: gl.length < list.length };
    }
    var pos = FX.curveGlyphs(list, ax.cv || 0);
    var asc = T.ascent(key, size), desc = T.descent(key, size);
    var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    pos.forEach(function (p, i) {
      var r = Math.max(list[i].w / 2, asc);
      x0 = Math.min(x0, p.x - r); x1 = Math.max(x1, p.x + r);
      y0 = Math.min(y0, p.y - asc); y1 = Math.max(y1, p.y + desc);
    });
    if (!pos.length) { x0 = -size / 2; x1 = size / 2; y0 = -asc; y1 = desc; }
    var cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    return {
      glyphs: pos.map(function (p, i) { return { ch: list[i].ch, w: list[i].w, x: p.x - cx, y: p.y - cy, rot: p.rot }; }),
      w: x1 - x0, h: y1 - y0, key: key, size: size
    };
  }

  // Height a text box needs (straight text) or its whole box (curved).
  function textHeight(it) {
    if (tpOf(it)) return Math.max(1, it.h || 1);
    if (it.ax && it.ax.cv) return Math.max(1, Math.round(curveLayout(it).h * 100) / 100);
    return Math.max(1, Math.round(textLayout(it).h * 100) / 100);
  }

  // Natural width of a line of text (new text boxes, "fit width").
  // it (optional): the item, for its own font and kerning; exact:
  // the widest line as measured, without the margin.
  function textWidth(ax, it, exact) {
    if (runsOf(it)) {                              // runs in other looks: laid out, left aligned, unbroken
      var left = {}, wr = 0;
      Object.keys(ax).forEach(function (k) { left[k] = ax[k]; });
      left.al = "l";
      textLayout({ ax: left, ext: it.ext, w: 1e6 }).lines.forEach(function (ln) {
        ln.runs.forEach(function (rn) { if (rn.t) wr = Math.max(wr, rn.x + rn.w); });
      });
      return exact ? wr : Math.ceil(wr + (ax.size || TEXT_DEF.size) * 0.1);
    }
    var key = fontKeyOf(ax, it), size = ax.size || TEXT_DEF.size, w = 0, kern = !!(it && it.ext && it.ext.kern === 1);
    (ax.tx || "").split("\n").forEach(function (line) {
      if (ax.caps) line = line.toLocaleUpperCase();
      w = Math.max(w, T.measure(key, line, size, ax.tr || 0, kern));
    });
    return exact ? w : Math.ceil(w + size * 0.1);
  }

  // ---------- 3b. Tables ----------
  // Every cell laid out by text.js at ONE shrink factor k for the
  // whole table: the largest (≤ 1) at which every cell's text fits
  // its cell (height and longest word). Cells are centred vertically.
  // Returns { k, cells: [{ r, c, x, y, w, h, fill, ink, b, lines,
  // tx, ty, tw }] } in item-local points (tx / ty = the text's frame).
  var tblCache = new Map();
  function cellText(it, r, c, k, look, w) {
    var ax = it.ax, size = (ax.size || TABLE_SIZE) * k;
    return { w: Math.max(1, w), ax: { k: "text", tx: ax.tb.rows[r][c], font: ax.font || TEXT_DEF.font, size: size, b: look.b, al: ax.al || "l", lh: 115 } };
  }
  function tableLayout(it) {
    var ax = it.ax, key = T.generation() + "|" + it.w + "|" + it.h + "|" + JSON.stringify(ax);
    var hit = tblCache.get(key);
    if (hit) return hit;
    var g = OB.tableGrid(it), size = ax.size || TABLE_SIZE;
    function lay(k) {
      var pad = OB.cellPad(size * k), out = [], ok = true;
      for (var r = 0; r < g.R; r++) for (var c = 0; c < g.C; c++) {
        var look = OB.cellLook(it, r, c), w = g.ws[c] - 2 * pad, tx = ax.tb.rows[r][c];
        var L = tx ? textLayout(cellText(it, r, c, k, look, w)) : { lines: [], h: 0 };
        if (tx) {
          if (L.h > g.hs[r] - 2 * pad + 0.01) ok = false;
          L.lines.forEach(function (ln) { ln.runs.forEach(function (rn) { if (rn.t && rn.t.trim() && rn.x + rn.w > w + 0.5) ok = false; }); });
        }
        out.push({ r: r, c: c, x: g.xs[c], y: g.ys[r], w: g.ws[c], h: g.hs[r], fill: look.fill, ink: look.ink, b: look.b,
          lines: L.lines, tx: g.xs[c] + pad, ty: g.ys[r] + Math.max(pad, (g.hs[r] - L.h) / 2), tw: w });
      }
      return { ok: ok, cells: out };
    }
    var k = 1, res = lay(1);
    if (!res.ok) {
      var lo = 0.2, hi = 1;
      for (var i = 0; i < 7; i++) {
        var mid = (lo + hi) / 2;
        if (lay(mid).ok) lo = mid; else hi = mid;
      }
      k = Math.floor(lo * 100) / 100;
      res = lay(k);
    }
    var out = { k: k, cells: res.cells };
    tblCache.set(key, out);
    if (tblCache.size > 120) tblCache.delete(tblCache.keys().next().value);
    return out;
  }

  // ---------- 4. Templates ----------
  // A template is data (templates.js): { id, preset, w, h, unit,
  // en, el, pages: [ { bg, g, items: [spec…] } ] } where text specs
  // carry tx: { en, el }. Instantiation picks the language and makes a
  // normal, independent design (fresh ids).
  // A pack language (templates.js adds o[lang] from its pack) reads its
  // own text, else English.
  function pick(o, lang) { return lang === "el" ? o.el : (o[lang] != null ? o[lang] : o.en); }
  function fromTemplate(tpl, lang, now) {
    var name = pick(tpl, lang);
    var d = newDesign({ name: name, w: tpl.w, h: tpl.h, unit: tpl.unit, pages: (tpl.pages || []).length || 1 }, now);
    var pages = M.pagesInOrder(d);
    (tpl.pages || []).forEach(function (P, i) {
      var pg = pages[i];
      if (!pg) return;
      var bg = background(d, pg.id);
      if (bg) {
        if (P.bg) bg.ax.fc = col(P.bg) || bg.ax.fc;
        if (P.g) bg.ax.g = P.g;
      }
      (P.items || []).forEach(function (spec, zi) {
        var s = JSON.parse(JSON.stringify(spec));
        if (s.tx && typeof s.tx === "object") {
          var en = s.tx.en;
          s.tx = pick(s.tx, lang);
          if (s.tx !== en) fitTranslation(s, en);
        }
        // tables and charts: rows (and a chart title) as { en, el }
        [s.tb, s.ch].forEach(function (o) {
          if (!o) return;
          if (o.rows && !Array.isArray(o.rows)) o.rows = pick(o.rows, lang);
          if (o.ttl && typeof o.ttl === "object") o.ttl = pick(o.ttl, lang);
        });
        s.z = zi + 1;
        addItem(d, pg.id, s, now);
      });
    });
    return M.normDoc(d);
  }

  // A translated text keeps the layout of the original: its size
  // shrinks (down to 60%) until it takes no more lines than the
  // English text and its longest word fits the box.
  function linesOf(spec, tx, size) {
    var it = { w: spec.w, ax: normAx({ k: "text", tx: tx, font: spec.font, size: size, b: spec.b, i: spec.i, caps: spec.caps, al: spec.al, lh: spec.lh, tr: spec.tr }, { t: "rect" }) };
    return textLayout(it).lines.length;
  }
  function longestWord(spec, tx, size) {
    var ax = { font: spec.font, b: spec.b, i: spec.i, size: size, tr: spec.tr }, key = fontKeyOf(ax), w = 0;
    tx.split(/\s+/).forEach(function (word) {
      if (spec.caps) word = word.toLocaleUpperCase();
      w = Math.max(w, T.measure(key, word, size, spec.tr || 0));
    });
    return w;
  }
  function fitTranslation(spec, en) {
    if (spec.cv || !spec.w) return;
    var size0 = spec.size || TEXT_DEF.size, size = size0;
    var want = linesOf(spec, en, size0);
    for (var n = 0; n < 12; n++) {
      if (linesOf(spec, spec.tx, size) <= want && longestWord(spec, spec.tx, size) <= spec.w) break;
      size = Math.round(size * 0.96 * 100) / 100;
      if (size < size0 * 0.6) { size = size0 * 0.6; break; }
    }
    spec.size = size;
  }

  // ---------- 5. Credits ----------
  // Every piece from an open source used in a design, once.
  function credits(doc) {
    var seen = {}, out = [];
    doc.items.slice().sort(M.byZ).forEach(function (it) {
      [it.ax && it.ax.cr, it.ax && it.ax.acr].forEach(function (c) {
        if (c && !seen[c.id]) { seen[c.id] = 1; out.push(c); }
      });
    });
    return out;
  }

  // Images a design needs (packages, uploads list).
  function assetIds(doc) {
    var ids = {};
    doc.items.forEach(function (it) { if (it.t === "img" && it.a) ids[it.a] = 1; });
    return Object.keys(ids).sort();
  }
  // video and sound files a design uses (packages, export)
  function clipIds(doc) {
    var ids = {};
    doc.items.forEach(function (it) {
      if (!it.ax) return;
      if (it.ax.vid) ids[it.ax.vid] = 1;
      if (it.ax.au) ids[it.ax.au] = 1;
      if (it.ext && CL.isGif(it.ext.gif)) ids[it.ext.gif] = 1;     // moving GIF (CV-A)
    });
    return Object.keys(ids).sort();
  }

  // ---------- 6. Links (item ext.lnk, wave B1) ----------
  // What someone typed → a link that is safe to put in a page or a
  // PDF, or "" (nothing else: no javascript:, data:, file:, …).
  // "example.com/x" gets https://; "#p2" = the design's page 2.
  var LINK_MAX = 2000;
  function normLink(v) {
    if (typeof v !== "string") return "";
    var s = v.replace(/[\u0000-\u0020\u007F-\u009F]+/g, " ").trim();
    if (/^tel:/i.test(s)) s = s.replace(/ /g, "");          // "+30 210 …"
    if (!s || s.length > LINK_MAX || /\s/.test(s)) return "";
    var pm = /^#p([1-9][0-9]{0,2})$/.exec(s);
    if (pm) return "#p" + pm[1];
    if (/^(mailto|tel):/i.test(s)) {
      var rest = s.slice(s.indexOf(":") + 1);
      if (!rest || /[<>"'`\\]/.test(rest)) return "";
      if (/^tel:/i.test(s) && !/^\+?[0-9().\-\/]{3,40}$/.test(rest)) return "";
      if (/^mailto:/i.test(s) && !/^[^@\s]+@[^@\s]+$/.test(rest.split("?")[0])) return "";
      return s.slice(0, s.indexOf(":")).toLowerCase() + ":" + rest;
    }
    if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) {
      if (!/^[a-z0-9\u00a1-\uffff-]+(\.[a-z0-9\u00a1-\uffff-]+)+([\/?#:].*)?$/i.test(s)) return "";
      s = "https://" + s;
    }
    if (!/^https?:\/\//i.test(s) || typeof URL === "undefined") return "";
    try {
      var u = new URL(s);
      if ((u.protocol !== "https:" && u.protocol !== "http:") || !u.hostname || u.username || u.password) return "";
      var out = u.href;
      return out.length <= LINK_MAX && !/[<>"'`\\]/.test(out) ? out : "";
    } catch (e) { return ""; }
  }
  // The link of an element ("" = none), checked again on the way out.
  function linkOf(it) {
    var v = it && it.ext && it.ext.lnk;
    return typeof v === "string" ? normLink(v) : "";
  }
  // Sets / removes an element's link in place; false = not a link.
  function setLink(it, v) {
    var l = normLink(v);
    if (v && String(v).trim() && !l) return false;
    var x = {};
    if (it.ext) Object.keys(it.ext).forEach(function (k) { if (k !== "lnk") x[k] = it.ext[k]; });
    if (l) x.lnk = l;
    if (Object.keys(x).length) it.ext = x; else delete it.ext;
    return true;
  }

  // A shape's own outline (ext.pth, wave C1) as unit commands, or
  // null. Checked again on the way out like the link.
  function pthOf(it) {
    var v = it && it.ext && it.ext.pth;
    if (typeof v === "string") v = [v];
    if (!Array.isArray(v) || !v.length || !v.every(function (c) { return typeof c === "string"; })) return null;
    return M.parsePath(v.join(""));
  }
  // Text on a path (ext.tp, wave V3): { unit, o, s } or null, checked
  // on the way out like the shape outline. isCurved: the text is laid
  // out as glyphs (curveLayout) rather than lines.
  function tpOf(it) {
    var v = it && it.ax && it.ax.k === "text" && it.ext && it.ext.tp;
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    var unit = pthOf({ ext: { pth: v.d } });
    if (!unit || !unit.length) return null;
    var o = typeof v.o === "number" && isFinite(v.o) ? Math.max(0, Math.min(100, v.o)) : 0;
    return { unit: unit, o: o, s: v.s === -1 ? -1 : 1 };
  }
  function isCurved(it) { return !!(it && it.ax && it.ax.k === "text" && (it.ax.cv || tpOf(it))); }
  // Sets (v = { d, o, s }) or removes (v = null) the path, in place.
  function setTp(it, v) {
    var x = {};
    if (it.ext) Object.keys(it.ext).forEach(function (k) { if (k !== "tp") x[k] = it.ext[k]; });
    if (v && v.d) {
      var t = { d: v.d, o: Math.round(Math.max(0, Math.min(100, +v.o || 0)) * 100) / 100 };
      if (v.s === -1) t.s = -1;
      x.tp = t;
    }
    if (Object.keys(x).length) it.ext = x; else delete it.ext;
  }
  // The outline a shape item draws, in its box (pt): ext.pth when it
  // has one, else the library shape. Every renderer uses this.
  function shapeCmds(it) {
    var ax = it.ax || {}, w = Math.max(0.01, it.w), h = Math.max(0.01, it.h);
    var own = ax.k === "shape" ? pthOf(it) : null;
    if (own) return own.map(function (c) {
      var o = [c[0]];
      for (var i = 1; i < c.length; i += 2) o.push(c[i] * w, c[i + 1] * h);
      return o;
    });
    return FX.shapePath(ax.shp || "rect", w, h, { round: ax.rd === undefined ? RD_DEF : ax.rd });
  }

  // Text to outlines (vector wave V5): the glyphs of a text item as
  // outlines in its box (frame space, y down), by line and word, each
  // glyph its own command list (designkit/fonts.js outlineGlyphs);
  // underlines are boxes at the end of their line. → { lines: [[[cmds
  // of a glyph], …] (a word), …], missing } or null without fonts.js.
  function fontsKit() {
    if (typeof module !== "undefined" && module.exports) return require("../designkit/fonts.js");
    return root.orosDK && root.orosDK.fonts;
  }
  function textOutlines(it) {
    var F = fontsKit();
    if (!F || !F.outlineGlyphs || !it || !it.ax || it.ax.k !== "text") return null;
    var rows = [], boxes = [];
    if (isCurved(it)) {
      var cl = curveLayout(it), row = [];
      cl.glyphs.forEach(function (g) {
        var c = Math.cos(g.rot || 0), s = Math.sin(g.rot || 0);
        row.push({ key: cl.key, ch: g.ch, size: cl.size, x: it.w / 2 + g.x - c * g.w / 2, y: it.h / 2 + g.y - s * g.w / 2, rot: g.rot || 0 });
      });
      rows.push({ glyphs: row, boxes: [] });
    } else {
      textLayout(it).lines.forEach(function (ln) {
        var r = F.runGlyphs([ln]);
        rows.push({ glyphs: r.glyphs, boxes: r.boxes });
      });
    }
    var missing = 0, lines = [];
    rows.forEach(function (row) {
      var words = [], word = [];
      row.glyphs.forEach(function (g) {
        if (/^\s+$/.test(g.ch)) { if (word.length) words.push(word); word = []; return; }
        var o = F.outlineGlyphs([g]);
        missing += o.missing;
        if (o.cmds.length) word.push(o.cmds);
      });
      if (word.length) words.push(word);
      row.boxes.forEach(function (b) {
        words.push([[["M", b[0], b[1]], ["L", b[0], b[1] + b[3]], ["L", b[0] + b[2], b[1] + b[3]], ["L", b[0] + b[2], b[1]], ["Z"]]]);   // turning as glyph outlines do (nonzero)
      });
      if (words.length) lines.push(words);
    });
    return { lines: lines, missing: missing };
  }

  // Text to outlines in a design (in place): the text item becomes
  // shapes with its letters' outlines (ext.pth in the text's box and
  // turn): one shape when the outline fits a record, else one per
  // line, per word, per letter. Its colour or gradient, opacity and
  // link go with it; the text goes. → { ids, lost (letters too big
  // for a record), missing (no outline in the font) } or null.
  var OL_ROOM = 8000;                // designkit normX keeps ≤ 8192 characters of ext
  function outlineText(doc, it, nw) {
    var res = textOutlines(it);
    if (!res || !VEC) return null;
    var ext = {};
    if (it.ax.g && gradOf(it)) ext.gs = it.ext.gs;
    if (it.ext && it.ext.lnk) ext.lnk = it.ext.lnk;
    var room = OL_ROOM - JSON.stringify(ext).length - 12, fr = { x: it.x, y: it.y, w: it.w, h: it.h, rot: it.rot || 0 };
    var list = [], lost = 0;
    function flat(a) { return [].concat.apply([], a); }
    function fit(cmds) {
      if (!cmds.length) return true;
      var paths = VEC.fromCmds(cmds);
      if (!paths.length || VEC.count(paths) > VEC.MAX_NODES) return false;
      var r = VEC.reframe(fr, paths), pk = VEC.pack(r.unit, room);
      if (!pk) return false;
      list.push({ r: r, p: pk });
      return true;
    }
    var lineCmds = res.lines.map(function (ws) { return flat(ws.map(flat)); });
    if (!fit(flat(lineCmds))) {
      res.lines.forEach(function (ws, li) {
        if (fit(lineCmds[li])) return;
        ws.forEach(function (w) { if (!fit(flat(w))) w.forEach(function (g) { if (!fit(g)) lost++; }); });
      });
    }
    var out = { ids: [], lost: lost, missing: res.missing };
    if (!list.length) return out;
    var up = null;
    doc.items.forEach(function (x) { if (x.pg === it.pg && x.id !== it.id && x.z > it.z && (up === null || x.z < up)) up = x.z; });
    var top = up === null ? it.z + 1 : up;
    list.forEach(function (q, i) {
      var spec = { k: "shape", shp: "rect", x: q.r.x, y: q.r.y, w: q.r.w, h: q.r.h, rot: q.r.rot, fc: it.ax.fc || "#000000", op: it.op,
                   z: it.z + (top - it.z) * i / list.length, ext: { pth: q.p } };
      Object.keys(ext).forEach(function (k) { spec.ext[k] = ext[k]; });
      if (ext.gs || it.ax.g) spec.g = it.ax.g;
      var sh = addItem(doc, it.pg, spec, nw);
      if (sh) out.ids.push(sh.id);
    });
    if (out.ids.length) {
      doc.items = doc.items.filter(function (x) { return x.id !== it.id; });
      if (doc.tombs) doc.tombs[it.id] = nw;
    }
    return out;
  }
  // A library shape (star, heart, …) gets its outline as its own
  // (ext.pth), so its points can be edited; true when it changed.
  function shapeToPath(it) {
    if (!VEC || !it || !it.ax || it.ax.k !== "shape" || it.ax.bg || pthOf(it)) return false;
    var w = Math.max(0.01, it.w), h = Math.max(0.01, it.h);
    var unit = shapeCmds(it).map(function (c) {
      var o = [c[0]];
      for (var i = 1; i < c.length; i += 2) o.push(c[i] / w, c[i + 1] / h);
      return o;
    });
    var rest = {};
    if (it.ext) Object.keys(it.ext).forEach(function (k) { if (k !== "pth" && k !== "bl") rest[k] = it.ext[k]; });
    var pk = VEC.pack(unit, OL_ROOM - JSON.stringify(rest).length - 12);
    if (!pk) return false;
    rest.pth = pk;
    it.ext = rest;
    return true;
  }

  // ---------- Screen designs and Canva's points (CV-0) ----------
  // Atelier draws 1 px of a screen design as 1 pt; Canva (and
  // PowerPoint at 96 dpi) write 1 px as 0.75 pt in .pptx and .pdf. A
  // page of a paper size keeps its size; any other page is a screen
  // page and is scaled by SCREEN on the way in, 1 / SCREEN on the way
  // out. Paper sizes in pt (portrait), +-2 pt, either way up: A3-A6,
  // B4-B6, Letter, Legal, Tabloid, DL, half Letter.
  var SCREEN = 4 / 3;
  var PAPER = [[841.89, 1190.55], [595.28, 841.89], [419.53, 595.28], [297.64, 419.53], [1190.55, 1683.78], [209.76, 297.64],
               [708.66, 1000.63], [498.9, 708.66], [354.33, 498.9], [612, 792], [612, 1008], [792, 1224], [311.81, 623.62], [396, 612]];
  function paper(w, h) {
    var a = Math.min(w, h), b = Math.max(w, h);
    return PAPER.some(function (p) { return Math.abs(p[0] - a) <= 2 && Math.abs(p[1] - b) <= 2; });
  }
  // The whole design k times larger, exactly (no relayout): page, boxes,
  // strokes, photo crops and font sizes. In place; returns doc.
  function scaleDesign(doc, k) {
    if (!(k > 0) || k === 1) return doc;
    function s(v) { return Math.round(v * k * 100) / 100; }
    doc.setup.w = s(doc.setup.w); doc.setup.h = s(doc.setup.h);
    doc.items.forEach(function (it) {
      it.x = s(it.x || 0); it.y = s(it.y || 0); it.w = s(it.w); it.h = s(it.h);
      if (typeof it.sw === "number") it.sw = s(it.sw);
      if (it.t === "img" && it.fit === "custom") { it.ix = s(it.ix || 0); it.iy = s(it.iy || 0); it.isc = Math.round((it.isc || 1) * k * 1000) / 1000; }
      if (it.ax && typeof it.ax.size === "number") it.ax.size = s(it.ax.size);
    });
    return doc;
  }

  // ---------- Pack icons and colours (wave PK-1, Canva-level plan wave 1) ----------
  // An icon from a downloaded pack carries its own outlines in ext.ip
  // ({ v box, f filled, p [path d] }, designkit/packs.js normIcon), so it
  // draws on any device without the pack; a built-in icon is named by ico.
  function iconOwn(it) {
    var P = packsMod();
    return P && it && it.ext && it.ext.ip ? P.normIcon(it.ext.ip) : null;
  }
  // The colours the elements show (fills, outlines, gradient ends and
  // stops, table colours, text effects), lower case, most used first.
  function lcc(c) { return typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : ""; }
  function colorsOf(items) {
    var n = {};
    function add(c) { c = lcc(c); if (c) n[c] = (n[c] || 0) + 1; }
    (items || []).forEach(function (it) {
      var ax = it && it.ax;
      if (!ax || ax.k === "photo") return;
      add(ax.fc); add(ax.sc);
      if (ax.g) { add(ax.g.a); add(ax.g.b); }
      if (ax.tb) { add(ax.tb.ac); add(ax.tb.bf); add(ax.tb.cf); }
      if (ax.tfx) { add(ax.tfx.color); if (ax.tfx.ow > 0) add(ax.tfx.oc); }
      if (it.ext && it.ext.gs && Array.isArray(it.ext.gs.st)) it.ext.gs.st.forEach(function (x) { if (Array.isArray(x)) add(x[1]); });
    });
    return Object.keys(n).sort(function (a, b) { return n[b] - n[a] || (a < b ? -1 : 1); });
  }
  // Every use of colour `from` on one element becomes `to` (in place);
  // true when something changed. The same fields as the Assistant's and
  // the Gate's "recolor" step (commands.js): keep the two in step.
  function recolorItem(it, from, to) {
    from = lcc(from); to = lcc(to);
    var ax = it && it.ax, hit = false;
    if (!from || !to || !ax || ax.k === "photo") return false;
    function sw(o, f) { if (o && lcc(o[f]) === from) { o[f] = to; hit = true; } }
    sw(ax, "fc"); sw(ax, "sc");
    if (ax.g) { sw(ax.g, "a"); sw(ax.g, "b"); }
    if (ax.tb) { sw(ax.tb, "ac"); sw(ax.tb, "bf"); sw(ax.tb, "cf"); }
    if (ax.tfx) { sw(ax.tfx, "color"); if (ax.tfx.ow > 0) sw(ax.tfx, "oc"); }
    if (it.ext && it.ext.gs && Array.isArray(it.ext.gs.st)) it.ext.gs.st.forEach(function (x) { if (Array.isArray(x) && lcc(x[1]) === from) { x[1] = to; hit = true; } });
    if (it.ext && it.ext.pfx && it.ext.pfx.sh) sw(it.ext.pfx.sh, "c");
    return hit;
  }

  var api = {
    iconOwn: iconOwn, colorsOf: colorsOf, recolorItem: recolorItem,
    SCREEN: SCREEN, paper: paper, scaleDesign: scaleDesign,
    normLink: normLink, linkOf: linkOf, setLink: setLink, pthOf: pthOf, shapeCmds: shapeCmds, tpOf: tpOf, isCurved: isCurved, setTp: setTp, textOutlines: textOutlines, outlineText: outlineText, shapeToPath: shapeToPath,
    KINDS: KINDS, BASE: BASE, TEXT_DEF: TEXT_DEF, RD_DEF: RD_DEF, MAX_TX: MAX_TX, HEADS: HEADS,
    normAx: normAx, newDesign: newDesign, addItem: addItem, addBackground: addBackground, background: background,
    nextZ: nextZ, textStyle: textStyle, textLayout: textLayout, curveLayout: curveLayout, textHeight: textHeight,
    textWidth: textWidth, fontKeyOf: fontKeyOf, tableLayout: tableLayout, TABLE_SIZE: TABLE_SIZE, OB: OB, isExtraFont: isExtraFont, ensureFont: ensureFont,
    fontName: fontName, famOf: famOf, fontOf: fontOf, setFont: setFont, dropRunFonts: dropRunFonts, runsOf: runsOf, runColor: runColor, editRuns: editRuns, gradOf: gradOf, gradStops: gradStops, rgbaOf: rgbaOf, docFonts: docFonts, useDocFonts: useDocFonts, isOwnFont: function (id) { return UF_FONT.test(id || ""); }, fsIdOf: fsIdOf, fsSlug: fsSlug, fromTemplate: fromTemplate, credits: credits, assetIds: assetIds, clipIds: clipIds
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.AtelierAX = api;
})(typeof window !== "undefined" ? window : this);
