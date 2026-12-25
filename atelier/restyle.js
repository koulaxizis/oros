// ============================================================
// orOS Atelier — restyle.js: Styles and "Other style" (wave A6a of the
// Canva-level plan, Chris 2026-12-22)
// Any design, a template or the person's own, takes another look in one
// press: a colour palette (24, each five colours from dark to light)
// and a font pair (12, every one with Greek letters) are put on every
// page. 24 × 12 = 288 looks for each of the library's templates.
//   - colours: per page, the page's colours in order of lightness take
//     the palette's in the same order (the n-th darkest becomes the
//     palette's n-th darkest), so text stays light on dark and dark on
//     light; photos and locked elements keep theirs (the page
//     background is always restyled)
//   - fonts: a text whose size is at least 1.35 × the page's middle
//     text size is a heading and takes the pair's heading font, the
//     rest (and tables) the body font; own fonts (uf_) are replaced too
//   - fonts from Fontsource are loaded before the change (text heights
//     depend on them); without them (offline) only the colours change
//   - one press = one undo step
// Pure part (no DOM): window.AtelierRestyle / module.exports
//   STR the texts { en, el } (palette names rs.p.<id>), PALETTES [{ id, c: [5 × #rrggbb] }], PAIRS [{ id, en, head,
//   body }], colorMap(old, palette), roles(items), restyle(doc,
//   palette, pair, touch) → count, order(seed) → [[p, f]…] (every look,
//   shuffled by the design's id)
// UI: AT.restyle.section(body) (Templates panel, a design open).
// ============================================================
(function (root) {
  "use strict";

  var PALETTES = [
    ["ink", "#111111", "#3a3a3a", "#8a8a8a", "#e6e6e6", "#ffffff"],
    ["aegean", "#0b2545", "#13315c", "#3e7cb1", "#cfe3f3", "#f8fbff"],
    ["olive", "#283618", "#606c38", "#a3a380", "#e9e5c9", "#fefae0"],
    ["terracotta", "#3d1f14", "#9c4a2e", "#d98b5f", "#f2d5c1", "#fff7f0"],
    ["sunset", "#2b1a3d", "#7b2d5b", "#e2725b", "#f7c59f", "#fff4e6"],
    ["mint", "#0f3d3e", "#1f7a6d", "#5ec2a8", "#c9f0e4", "#f4fffb"],
    ["berry", "#2d0b2e", "#6d1a5f", "#c2367a", "#f5bfd6", "#fff3f8"],
    ["lemon", "#2f2a12", "#5c5320", "#e0b31b", "#fbe98c", "#fffbe6"],
    ["night", "#0d1028", "#1f2a5c", "#5866c2", "#b6bdf2", "#eef0ff"],
    ["forest", "#102418", "#1d4d33", "#3d8c5a", "#b7dfc3", "#f2fbf4"],
    ["coral", "#3b1214", "#a3333d", "#ff6f61", "#ffd0c9", "#fff6f4"],
    ["sand", "#3b3127", "#7a6650", "#c4a57f", "#eadcc8", "#fbf7f1"],
    ["lavender", "#231b3a", "#4f3f80", "#9480c9", "#ddd3f5", "#f8f5ff"],
    ["neon", "#0a0a14", "#16163a", "#ff2e88", "#2ef2ff", "#f2f2ff"],
    ["retro", "#2d2a32", "#e4572e", "#f3a712", "#a8c686", "#fdf0d5"],
    ["ocean", "#03121f", "#06425c", "#0f8b8d", "#a8dadc", "#f1faee"],
    ["autumn", "#2b1608", "#7f3b08", "#c96c10", "#f1c27b", "#fdf3e1"],
    ["cherry", "#24060b", "#7a0f24", "#d1223f", "#f6a5b4", "#fff1f3"],
    ["slate", "#0f172a", "#334155", "#64748b", "#cbd5e1", "#f8fafc"],
    ["pastel", "#3c3c58", "#7d7fb3", "#f4a6c1", "#bde0fe", "#fffaf0"],
    ["gold", "#0c0b09", "#2a2620", "#b08d57", "#e6d3a3", "#fbf6ea"],
    ["meadow", "#1e2b12", "#4c6b1f", "#9cc43a", "#e3f2b3", "#fbfff0"],
    ["candy", "#3a1144", "#8e2c8a", "#ff7ab6", "#ffd166", "#fff7fb"],
    ["stone", "#22201d", "#5b5650", "#a39e93", "#e4e0d6", "#fdfcf8"]
  ].map(function (r) { return { id: r[0], c: r.slice(1) }; });

  // the palettes' names (rs.p.<id>) and the panel's texts
  var STR = {
    en: {
      "rs.h": "Styles", "rs.other": "Other style", "rs.hint": "A new look for the whole design: colours and fonts change, the layout stays. Undo brings the old one back.",
      "rs.colours": "Colours", "rs.fonts": "Fonts", "rs.offline": "The fonts need the internet the first time: only the colours changed.",
      "rs.none": "Nothing to restyle on this design yet.",
      "rs.p.ink": "Ink and paper",
      "rs.p.aegean": "Aegean",
      "rs.p.olive": "Olive grove",
      "rs.p.terracotta": "Terracotta",
      "rs.p.sunset": "Sunset",
      "rs.p.mint": "Mint",
      "rs.p.berry": "Berry",
      "rs.p.lemon": "Lemon",
      "rs.p.night": "Night sky",
      "rs.p.forest": "Forest",
      "rs.p.coral": "Coral",
      "rs.p.sand": "Sand",
      "rs.p.lavender": "Lavender",
      "rs.p.neon": "Neon",
      "rs.p.retro": "Retro",
      "rs.p.ocean": "Deep sea",
      "rs.p.autumn": "Autumn",
      "rs.p.cherry": "Cherry",
      "rs.p.slate": "Slate",
      "rs.p.pastel": "Pastel",
      "rs.p.gold": "Black and gold",
      "rs.p.meadow": "Meadow",
      "rs.p.candy": "Candy",
      "rs.p.stone": "Island stone"
    },
    el: {
      "rs.h": "Στυλ", "rs.other": "Άλλο στυλ", "rs.hint": "Νέα όψη σε όλο το σχέδιο: αλλάζουν τα χρώματα και οι γραμματοσειρές, η διάταξη μένει. Η Αναίρεση φέρνει πίσω την παλιά.",
      "rs.colours": "Χρώματα", "rs.fonts": "Γραμματοσειρές", "rs.offline": "Οι γραμματοσειρές θέλουν internet την πρώτη φορά: άλλαξαν μόνο τα χρώματα.",
      "rs.none": "Δεν υπάρχει ακόμη κάτι να αλλάξει σε αυτό το σχέδιο.",
      "rs.p.ink": "Μελάνι και χαρτί",
      "rs.p.aegean": "Αιγαίο",
      "rs.p.olive": "Ελαιώνας",
      "rs.p.terracotta": "Τερακότα",
      "rs.p.sunset": "Ηλιοβασίλεμα",
      "rs.p.mint": "Μέντα",
      "rs.p.berry": "Μούρα",
      "rs.p.lemon": "Λεμόνι",
      "rs.p.night": "Νυχτερινός ουρανός",
      "rs.p.forest": "Δάσος",
      "rs.p.coral": "Κοράλλι",
      "rs.p.sand": "Άμμος",
      "rs.p.lavender": "Λεβάντα",
      "rs.p.neon": "Νέον",
      "rs.p.retro": "Ρετρό",
      "rs.p.ocean": "Βαθιά θάλασσα",
      "rs.p.autumn": "Φθινόπωρο",
      "rs.p.cherry": "Κεράσι",
      "rs.p.slate": "Σχιστόλιθος",
      "rs.p.pastel": "Παστέλ",
      "rs.p.gold": "Μαύρο και χρυσό",
      "rs.p.meadow": "Λιβάδι",
      "rs.p.candy": "Καραμέλα",
      "rs.p.stone": "Πέτρα νησιού"
    }
  };

  // Fontsource families with Greek letters (fs_<id>) and the built-in ones
  var PAIRS = [
    ["classic", "Serif + Sans", "serif", "sans"],
    ["didot", "GFS Didot + Noto Sans", "fs_gfs_didot", "sans"],
    ["garamond", "EB Garamond + Source Sans 3", "fs_eb_garamond", "fs_source_sans_3"],
    ["literata", "Literata + Inter", "fs_literata", "fs_inter"],
    ["manrope", "Manrope + Manrope", "fs_manrope", "fs_manrope"],
    ["comfortaa", "Comfortaa + Open Sans", "fs_comfortaa", "fs_open_sans"],
    ["roboto", "Roboto Slab + Roboto", "fs_roboto_slab", "fs_roboto"],
    ["commissioner", "Commissioner + Literata", "fs_commissioner", "fs_literata"],
    ["alegreya", "Alegreya + Alegreya Sans", "fs_alegreya", "fs_alegreya_sans"],
    ["ubuntu", "Ubuntu + Ubuntu", "fs_ubuntu", "fs_ubuntu"],
    ["syne", "Syne + Inter", "fs_syne", "fs_inter"],
    ["vollkorn", "Vollkorn + Fira Sans", "fs_vollkorn", "fs_fira_sans"]
  ].map(function (r) { return { id: r[0], en: r[1], head: r[2], body: r[3] }; });

  var HEX = /^#[0-9a-f]{6}$/;
  function lum(c) {
    var n = parseInt(c.slice(1), 16);
    var ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (v) {
      v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  }
  function byLum(a, b) { return lum(a) - lum(b) || (a < b ? -1 : a > b ? 1 : 0); }
  function lc(c) { return typeof c === "string" ? c.toLowerCase() : c; }
  // old colours → palette: both in order of lightness, spread over the
  // palette (one colour: the end it is nearer to)
  function colorMap(oldColors, palette) {
    var o = oldColors.filter(function (c) { return HEX.test(c); }).sort(byLum), p = palette.slice().sort(byLum), map = {};
    if (!o.length || !p.length) return map;
    o.forEach(function (c, i) {
      var k = o.length === 1 ? (lum(c) > 0.5 ? p.length - 1 : 0) : Math.round(i * (p.length - 1) / (o.length - 1));
      map[c] = p[k];
    });
    return map;
  }
  function skip(it) { return !it || !it.ax || it.ax.k === "photo" || (it.lock && !it.ax.bg); }
  // the colour fields of an element: the same as ax.js recolorItem
  function eachColour(it, fn) {
    var ax = it.ax;
    function f(o, k) { if (o && typeof o[k] === "string" && o[k]) { var v = fn(lc(o[k])); if (v) o[k] = v; } }
    f(ax, "fc"); f(ax, "sc");
    if (ax.g) { f(ax.g, "a"); f(ax.g, "b"); }
    if (ax.tb) { f(ax.tb, "ac"); f(ax.tb, "bf"); f(ax.tb, "cf"); }
    if (ax.tfx) { f(ax.tfx, "color"); if (ax.tfx.ow > 0) f(ax.tfx, "oc"); }
    if (it.ext && it.ext.gs && Array.isArray(it.ext.gs.st)) it.ext.gs.st.forEach(function (x) { if (Array.isArray(x) && typeof x[1] === "string") { var v = fn(lc(x[1])); if (v) x[1] = v; } });
    if (it.ext && it.ext.pfx && it.ext.pfx.sh) f(it.ext.pfx.sh, "c");
  }
  // text elements → "head" | "body" by size (1.35 × the middle size)
  function roles(items) {
    var sizes = items.filter(function (it) { return it.ax && it.ax.k === "text"; }).map(function (it) { return it.ax.size || 48; }).sort(function (a, b) { return a - b; });
    var mid = sizes.length ? sizes[Math.floor((sizes.length - 1) / 2)] : 0, out = {};
    items.forEach(function (it) {
      if (!it.ax) return;
      if (it.ax.k === "text") out[it.id] = sizes.length > 1 && (it.ax.size || 48) >= mid * 1.35 ? "head" : sizes.length === 1 ? "head" : "body";
      else if (it.ax.k === "table") out[it.id] = "body";
    });
    return out;
  }
  // Puts a palette (5 colours) and a pair (or null: colours only) on
  // every page of doc (in place). setFont(it, id) sets a font (ax.js
  // setFont); touch(it) stamps a changed element. → changed elements
  function restyle(doc, palette, pair, setFont, touch) {
    var n = 0, byPage = {};
    (doc.items || []).forEach(function (it) { (byPage[it.pg] = byPage[it.pg] || []).push(it); });
    Object.keys(byPage).forEach(function (pg) {
      var items = byPage[pg].filter(function (it) { return !skip(it); });
      var seen = {}, cols = [];
      items.forEach(function (it) { eachColour(it, function (c) { if (HEX.test(c) && !seen[c]) { seen[c] = 1; cols.push(c); } }); });
      var map = palette ? colorMap(cols, palette) : {}, role = pair ? roles(items) : {};
      items.forEach(function (it) {
        var before = JSON.stringify(it);
        eachColour(it, function (c) { return map[c]; });
        if (pair && role[it.id]) setFont(it, role[it.id] === "head" ? pair.head : pair.body);
        if (JSON.stringify(it) !== before) { n++; if (touch) touch(it); }
      });
    });
    return n;
  }
  // every look (palette index, pair index), shuffled by a seed (the
  // design's id): "Other style" walks this list
  function order(seed) {
    var h = 2166136261, s = String(seed || "");
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    var out = [];
    PALETTES.forEach(function (p, a) { PAIRS.forEach(function (f, b) { out.push([a, b]); }); });
    for (var j = out.length - 1; j > 0; j--) {
      h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
      var k = ((h ^ (h >>> 16)) >>> 0) % (j + 1), x = out[j]; out[j] = out[k]; out[k] = x;
    }
    return out;
  }

  var api = { STR: STR, PALETTES: PALETTES, PAIRS: PAIRS, lum: lum, colorMap: colorMap, roles: roles, restyle: restyle, order: order, eachColour: eachColour };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }
  root.AtelierRestyle = api;

  // ---------- UI ----------
  var AT = root.AT;
  if (!AT) return;
  var t = AT.t, el = AT.el, AX = AT.AX, T = AT.T;
  AT.addStrings(STR);
  // the fonts a pair needs for this design's texts (their bold and
  // italic as they are), loaded first: text heights depend on them
  function loadPair(doc, pair) {
    if (!pair) return Promise.resolve(true);
    AX.ensureFont(pair.head); AX.ensureFont(pair.body);
    var keys = {}, byPage = {};
    doc.items.forEach(function (it) { if (!skip(it)) (byPage[it.pg] = byPage[it.pg] || []).push(it); });
    Object.keys(byPage).forEach(function (pg) {
      var role = roles(byPage[pg]);
      byPage[pg].forEach(function (it) {
        if (!role[it.id]) return;
        var id = role[it.id] === "head" ? pair.head : pair.body, k = T.fontKey(id, it.ax.b, it.ax.i);
        keys[k] = 1; keys["sans-" + k.split("-")[1]] = 1;
        if (it.ax.k === "table") { keys[T.fontKey(id, 1, 0)] = 1; keys["sans-b"] = 1; }
      });
    });
    var list = Object.keys(keys);
    if (!list.length || list.every(T.isLoaded)) return Promise.resolve(true);
    if (navigator.onLine === false) return Promise.resolve(false);
    return T.load(list).then(function () {
      return list.filter(function (k) { return k.indexOf("fs_") === 0; }).every(T.isLoaded);
    }, function () { return false; });
  }
  var busy = false;
  function apply(palette, pair) {
    if (busy || !AT.doc) return;
    busy = true;
    loadPair(AT.doc, pair).then(function (ok) {
      busy = false;
      if (pair && !ok) AT.toast(t("rs.offline"));
      var done = AT.op(function (d, nw) {
        var n = restyle(d, palette, ok ? pair : null, AX.setFont, function (it) {
          if (it.ax && it.ax.k === "text") it.h = AX.textHeight(AT.M.normItem(it) || it);
          AT.M.touch(it, nw);
        });
        if (!n) return false;
      });
      if (!done && !(pair && !ok)) AT.toast(t("rs.none"));
      if (pair && ok) AT.emit("fonts");
      AT.renderDrawer();
    });
  }
  var walk = { doc: "", i: 0 };
  function other() {
    if (!AT.doc) return;
    if (walk.doc !== AT.doc.id) walk = { doc: AT.doc.id, i: 0, list: order(AT.doc.id) };
    var x = walk.list[walk.i++ % walk.list.length];
    apply(PALETTES[x[0]].c, PAIRS[x[1]]);
  }
  function section(body) {
    var s = el("div", "pn-sec rs-sec");
    s.appendChild(el("div", "pn-h", t("rs.h")));
    var b = el("button", "btn primary block", t("rs.other"));
    b.type = "button";
    b.addEventListener("click", other);
    s.appendChild(b);
    s.appendChild(el("p", "hint", t("rs.hint")));
    s.appendChild(el("div", "pn-h rs-sub", t("rs.colours")));
    var pr = el("div", "rs-pals");
    PALETTES.forEach(function (p) {
      var c = el("button", "rs-pal");
      c.type = "button";
      c.title = t("rs.p." + p.id);
      c.setAttribute("aria-label", t("rs.p." + p.id));
      p.c.forEach(function (col) { var sw = el("span"); sw.style.background = col; c.appendChild(sw); });
      c.addEventListener("click", function () { apply(p.c, null); });
      pr.appendChild(c);
    });
    s.appendChild(pr);
    s.appendChild(el("div", "pn-h rs-sub", t("rs.fonts")));
    var fr = el("div", "rs-pairs");
    PAIRS.forEach(function (f) {
      var c = el("button", "chip-btn rs-pair", f.en);
      c.type = "button";
      c.addEventListener("click", function () { apply(null, f); });
      fr.appendChild(c);
    });
    s.appendChild(fr);
    body.appendChild(s);
  }
  // MD-2 (Design from a description): look k of order(seed) on a design
  // that is not open (d, in place); colours false keeps its colours
  // (the AI's or the brand kit's). → Promise<d>
  function onCopy(d, k, seed, colours) {
    var x = order(seed)[k % (PALETTES.length * PAIRS.length)], pair = PAIRS[x[1]];
    return loadPair(d, pair).then(function (ok) {
      var nw = AT.now();
      restyle(d, colours ? PALETTES[x[0]].c : null, ok ? pair : null, AX.setFont, function (it) {
        if (it.ax && it.ax.k === "text") it.h = AX.textHeight(AT.M.normItem(it) || it);
        AT.M.touch(it, nw);
      });
      return d;
    });
  }
  AT.restyle = { section: section, other: other, apply: apply, onCopy: onCopy };
})(typeof window !== "undefined" ? window : this);
