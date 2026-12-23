// ============================================================
// orOS Photo Lab — core (no DOM)
// The document model of the image editor and the synced project
// index. Pixels never live here: they are tiles on the orOS disk
// (photolab/store.js); this file only describes them.
//
//   Doc    { ver, id, m, name, w, h, layers: [layer] }   bottom → top
//   Layer  { id, k: "raster" | "text" | "shape" | "adj", name, vis,
//            lock, op 0-100, bl: blend id, x, y, mk?, fx?, ... }
//          raster: t = { "tx,ty": tile name }  (tiles of TILE px,
//                  in the layer's own grid; x, y = the layer's
//                  offset on the canvas, so pixels moved off the
//                  canvas are kept, like Photoshop)
//          text:   tx = { s: text, f: font key, z: size px,
//                  c: "#rrggbb", a: "l"|"c"|"r", b: 0|1, i: 0|1,
//                  lh: line height % }
//          shape:  sh = { id: fx shape id, w, h, f: fill|"",
//                  s: stroke|"", sw: stroke width, r: rotation }
//          adj:    aj = { id: ADJ id, p: { params of that id } }
//                  an adjustment layer: changes the layers below it
//                  (all of the canvas; x, y only place its mask)
//   mk     layer mask (raster and adj layers): { id: its tile
//          surface's id, t: tiles like a raster layer, on: 0|1,
//          bg: 0|255 }. Grey = how much of the layer shows; where
//          nothing is painted the mask is bg. In the layer's grid
//          (moves with the layer).
//   fx     layer styles: { sh: drop shadow, gl: outer glow, ig: inner
//          glow, st: stroke, co: colour overlay }, each { c, op, ... }
//          (see FX_SPEC); only the styles that are on are kept.
//   g      (wave PS-4) the id of the layer group the layer is in
//   Doc extras (optional): gr = [{ id, name, vis, op, bl, open, p }]
//          layer groups (folders, as Photoshop and GIMP have them):
//          bl "pass" (pass-through: the layers mix with what is below
//          as if there were no folder) or a blend id (the group is
//          drawn on its own first, then mixed in with op and bl, and
//          adjustments inside it change only the group), open (shown
//          unfolded in Layers), p = the group it sits in (nesting, at
//          most MAX_DEPTH). A group's layers are next to each other in
//          layers[]. Older copies drop gr and g: the layers stay.
//          gd = { x: [px], y: [px] } guides (vertical
//          lines at x, horizontal at y); sels = [{ id, name, t }]
//          saved selections (tiles like a mask: white, alpha = how
//          much is selected; x, y = grid offset, moved with the
//          canvas like a layer); bk = { app, key } where
//          "Done" sends the picture back (the Atelier bridge).
//   Index  { ver, projects: [{ id, m, name, w, h }], tombs: { id: ms } }
//          = sync slice "photolab"; LWW per project + tombstones
//          (R5, R17, R26).
//
// UMD: module.exports in Node (tests), window.PhotoLab.core in the app.
// ============================================================
(function (root) {
  "use strict";

  var DOC_VER    = 1;
  var INDEX_VER  = 1;
  var TILE       = 256;
  var MAX_LAYERS = 100;
  var MAX_PROJECTS = 500;
  var NAME_LEN   = 80;
  var TEXT_LEN   = 5000;
  var MIN_SIDE   = 1;
  var DESKTOP_SIDE = 8192;
  var PHONE_SIDE   = 4096;
  var PHONE_AREA   = 16777216;            // iPhone Safari canvas area cap
  var ID_RE      = /^p[a-z0-9]{6,20}$/;
  var LAYER_RE   = /^l[a-z0-9]{4,20}$/;
  var GROUP_RE   = /^g[a-z0-9]{4,20}$/;
  var MAX_GROUPS = 60, MAX_DEPTH = 8;
  var TILE_KEY_RE = /^-?\d{1,4},-?\d{1,4}$/;
  var TILE_NAME_RE = /^[0-9a-f]{28}$/;
  var HEX_RE     = /^#[0-9a-f]{6}$/;
  var FONT_RE    = /^[a-z0-9-]{1,40}$/;
  var SHAPE_RE   = /^[a-z0-9-]{1,30}$/;

  // Canvas 2D globalCompositeOperation names: native, so the screen
  // and the export blend the same way. op "" (wave PS-5): a Photoshop
  // mode the canvas lacks, mixed per pixel by photolab/blendx.js.
  // Listed in Photoshop's menu order.
  var BLENDS = [
    { id: "normal",       op: "source-over", en: "Normal" },
    { id: "dissolve",     op: "", en: "Dissolve" },
    { id: "darken",       op: "darken",      en: "Darken" },
    { id: "multiply",     op: "multiply",    en: "Multiply" },
    { id: "burn",         op: "color-burn",  en: "Color burn" },
    { id: "linearburn",   op: "", en: "Linear burn" },
    { id: "darkercolor",  op: "", en: "Darker color" },
    { id: "lighten",      op: "lighten",     en: "Lighten" },
    { id: "screen",       op: "screen",      en: "Screen" },
    { id: "dodge",        op: "color-dodge", en: "Color dodge" },
    { id: "lineardodge",  op: "", en: "Linear dodge (add)" },
    { id: "lightercolor", op: "", en: "Lighter color" },
    { id: "overlay",      op: "overlay",     en: "Overlay" },
    { id: "soft",         op: "soft-light",  en: "Soft light" },
    { id: "hard",         op: "hard-light",  en: "Hard light" },
    { id: "vivid",        op: "", en: "Vivid light" },
    { id: "linearlight",  op: "", en: "Linear light" },
    { id: "pin",          op: "", en: "Pin light" },
    { id: "hardmix",      op: "", en: "Hard mix" },
    { id: "difference",   op: "difference",  en: "Difference" },
    { id: "exclusion",    op: "exclusion",   en: "Exclusion" },
    { id: "subtract",     op: "", en: "Subtract" },
    { id: "divide",       op: "", en: "Divide" },
    { id: "hue",          op: "hue",         en: "Hue" },
    { id: "saturation",   op: "saturation",  en: "Saturation" },
    { id: "color",        op: "color",       en: "Color" },
    { id: "luminosity",   op: "luminosity",  en: "Luminosity" }
  ];
  var BLEND_IDS = BLENDS.map(function (b) { return b.id; });

  // New-document presets (px). "dpi" only changes the name shown.
  var PRESETS = [
    { id: "hd",      w: 1920, h: 1080, en: "Full HD 1920 × 1080" },
    { id: "square",  w: 1080, h: 1080, en: "Square post 1080 × 1080" },
    { id: "story",   w: 1080, h: 1920, en: "Story 1080 × 1920" },
    { id: "phone",   w: 1440, h: 3120, en: "Phone wallpaper 1440 × 3120" },
    { id: "a4",      w: 2480, h: 3508, en: "A4 at 300 dpi" },
    { id: "a5",      w: 1748, h: 2480, en: "A5 at 300 dpi" },
    { id: "web",     w: 1200, h: 630,  en: "Web banner 1200 × 630" },
    { id: "icon",    w: 512,  h: 512,  en: "Icon 512 × 512" }
  ];

  function isInt(v) { return typeof v === "number" && isFinite(v) && Math.floor(v) === v; }
  function clampInt(v, lo, hi, dflt) {
    if (typeof v !== "number" || !isFinite(v)) return dflt;
    v = Math.round(v);
    return v < lo ? lo : (v > hi ? hi : v);
  }
  function cmpStr(x, y) { return x < y ? -1 : (x > y ? 1 : 0); }

  function cleanName(s, max) {
    if (typeof s !== "string") return "";
    return s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max || NAME_LEN);
  }
  function cleanText(s) {
    if (typeof s !== "string") return "";
    return s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").slice(0, TEXT_LEN);
  }
  function normHex(c, dflt) {
    if (typeof c !== "string") return dflt;
    c = c.toLowerCase();
    return HEX_RE.test(c) ? c : dflt;
  }

  // ---------- Ids ----------
  function randId(prefix, rnd) {
    var r = rnd || Math.random, s = "";
    var A = "abcdefghijklmnopqrstuvwxyz0123456789";
    for (var i = 0; i < 10; i++) s += A.charAt(Math.floor(r() * A.length));
    return prefix + s;
  }
  function newProjectId(rnd) { return randId("p", rnd); }
  function newLayerId(rnd) { return randId("l", rnd); }

  // ---------- Size limits ----------
  // → { side, area } for this device. phone = a touch-first small screen.
  function limitsFor(phone) {
    return phone ? { side: PHONE_SIDE, area: PHONE_AREA }
                 : { side: DESKTOP_SIDE, area: DESKTOP_SIDE * DESKTOP_SIDE };
  }
  // The size a w × h picture gets on this device: { w, h, scaled }.
  // Never silent: the caller says so when scaled is true.
  function fitSize(w, h, lim) {
    w = Math.max(MIN_SIDE, Math.round(w)); h = Math.max(MIN_SIDE, Math.round(h));
    var k = Math.min(1, lim.side / Math.max(w, h), Math.sqrt(lim.area / (w * h)));
    if (k >= 1) return { w: w, h: h, scaled: false };
    return { w: Math.max(1, Math.floor(w * k)), h: Math.max(1, Math.floor(h * k)), scaled: true };
  }
  function normSize(w, h) {
    if (!isInt(w) || !isInt(h) || w < MIN_SIDE || h < MIN_SIDE || w > DESKTOP_SIDE || h > DESKTOP_SIDE) return null;
    return { w: w, h: h };
  }

  // ---------- Tile keys ----------
  function tileKey(tx, ty) { return tx + "," + ty; }
  function parseTileKey(k) {
    var i = k.indexOf(",");
    return { tx: +k.slice(0, i), ty: +k.slice(i + 1) };
  }

  // ---------- Adjustment layers, masks, styles ----------
  // Parameters: [key, min, max, default] numbers, or [key, "c", hex].
  var ADJ = {
    levels:    [["ib", 0, 254, 0], ["iw", 1, 255, 255], ["g", 0.1, 9.99, 1], ["ob", 0, 255, 0], ["ow", 0, 255, 255]],
    curves:    [["s", 0, 255, 64], ["m", 0, 255, 128], ["h", 0, 255, 192]],
    hsl:       [["h", -180, 180, 0], ["s", -100, 100, 0], ["l", -100, 100, 0]],
    balance:   [["r", -100, 100, 0], ["g", -100, 100, 0], ["b", -100, 100, 0]],
    bc:        [["b", -150, 150, 0], ["c", -100, 100, 0]],
    gray:      [],
    photo:     [["c", "c", "#ec8a00"], ["d", 1, 100, 25]],
    gradmap:   [["c0", "c", "#000000"], ["c1", "c", "#ffffff"]],
    invert:    [],
    threshold: [["t", 0, 255, 128]],
    posterize: [["n", 2, 32, 4]]
  };
  var ADJ_IDS = ["levels", "curves", "hsl", "balance", "bc", "gray", "photo", "gradmap", "invert", "threshold", "posterize"];
  var FX_SPEC = {
    sh: [["c", "c", "#000000"], ["op", 0, 100, 75], ["a", -180, 180, 120], ["d", 0, 500, 10], ["s", 0, 250, 10]],
    gl: [["c", "c", "#ffffbe"], ["op", 0, 100, 75], ["s", 0, 250, 10]],
    ig: [["c", "c", "#ffffbe"], ["op", 0, 100, 75], ["s", 0, 250, 10]],
    st: [["c", "c", "#000000"], ["op", 0, 100, 100], ["w", 1, 100, 3]],
    co: [["c", "c", "#ff0000"], ["op", 0, 100, 100]]
  };
  var FX_IDS = ["sh", "gl", "ig", "st", "co"];

  function normParams(spec, raw) {
    raw = raw && typeof raw === "object" ? raw : {};
    var out = {};
    spec.forEach(function (q) {
      if (q[1] === "c") { out[q[0]] = normHex(raw[q[0]], q[2]); return; }
      var v = raw[q[0]];
      if (typeof v !== "number" || !isFinite(v)) v = q[3];
      v = v < q[1] ? q[1] : (v > q[2] ? q[2] : v);
      out[q[0]] = q[0] === "g" ? Math.round(v * 100) / 100 : Math.round(v);
    });
    return out;
  }
  function normAdj(raw) {
    raw = raw && typeof raw === "object" ? raw : {};
    var id = ADJ_IDS.indexOf(raw.id) >= 0 ? raw.id : "levels";
    return { id: id, p: normParams(ADJ[id], raw.p) };
  }
  function normMask(raw) {
    if (!raw || typeof raw !== "object" || typeof raw.id !== "string" || !LAYER_RE.test(raw.id)) return null;
    return { id: raw.id, t: normTiles(raw.t), on: raw.on === 0 ? 0 : 1, bg: raw.bg === 0 ? 0 : 255 };
  }
  function normFx(raw) {
    if (!raw || typeof raw !== "object") return null;
    var out = {}, any = false;
    FX_IDS.forEach(function (k) {
      if (!raw[k] || typeof raw[k] !== "object") return;
      out[k] = normParams(FX_SPEC[k], raw[k]); any = true;
    });
    return any ? out : null;
  }
  // How far styles reach past the layer's pixels (doc px).
  function fxPad(fx) {
    if (!fx) return 0;
    var p = 0;
    if (fx.sh) p = Math.max(p, fx.sh.d + fx.sh.s * 2);
    if (fx.gl) p = Math.max(p, fx.gl.s * 2);
    if (fx.st) p = Math.max(p, fx.st.w + 1);
    return Math.ceil(p);
  }

  // ---------- Layers ----------
  function normTiles(t) {
    var out = {};
    if (!t || typeof t !== "object" || Array.isArray(t)) return out;
    Object.keys(t).sort(cmpStr).forEach(function (k) {
      if (TILE_KEY_RE.test(k) && typeof t[k] === "string" && TILE_NAME_RE.test(t[k])) out[k] = t[k];
    });
    return out;
  }
  function normTextSpec(raw) {
    raw = raw && typeof raw === "object" ? raw : {};
    return {
      s: cleanText(raw.s),
      f: typeof raw.f === "string" && FONT_RE.test(raw.f) ? raw.f : "sans",
      z: clampInt(raw.z, 4, 2000, 72),
      c: normHex(raw.c, "#000000"),
      a: raw.a === "c" || raw.a === "r" ? raw.a : "l",
      b: raw.b ? 1 : 0,
      i: raw.i ? 1 : 0,
      lh: clampInt(raw.lh, 50, 300, 120)
    };
  }
  function normShapeSpec(raw) {
    raw = raw && typeof raw === "object" ? raw : {};
    var f = raw.f === "" ? "" : normHex(raw.f, "#000000");
    var s = raw.s === "" || raw.s == null ? "" : normHex(raw.s, "");
    return {
      id: typeof raw.id === "string" && SHAPE_RE.test(raw.id) ? raw.id : "rect",
      w: clampInt(raw.w, 1, DESKTOP_SIDE * 2, 200),
      h: clampInt(raw.h, 1, DESKTOP_SIDE * 2, 200),
      f: f, s: s,
      sw: clampInt(raw.sw, 0, 500, 0),
      r: clampInt(raw.r, -180, 180, 0)
    };
  }
  function normLayer(raw) {
    if (!raw || typeof raw !== "object") return null;
    if (typeof raw.id !== "string" || !LAYER_RE.test(raw.id)) return null;
    var k = ["raster", "text", "shape", "adj"].indexOf(raw.k) >= 0 ? raw.k : null;
    if (!k) return null;
    var L = {
      id: raw.id, k: k,
      name: cleanName(raw.name) || (k === "text" ? "Text" : k === "shape" ? "Shape" : k === "adj" ? "Adjustment" : "Layer"),
      vis: raw.vis === 0 ? 0 : 1,
      lock: raw.lock ? 1 : 0,
      op: clampInt(raw.op, 0, 100, 100),
      bl: BLEND_IDS.indexOf(raw.bl) >= 0 ? raw.bl : "normal",
      x: clampInt(raw.x, -DESKTOP_SIDE * 4, DESKTOP_SIDE * 4, 0),
      y: clampInt(raw.y, -DESKTOP_SIDE * 4, DESKTOP_SIDE * 4, 0)
    };
    if (k === "raster") L.t = normTiles(raw.t);
    else if (k === "text") L.tx = normTextSpec(raw.tx);
    else if (k === "shape") L.sh = normShapeSpec(raw.sh);
    else L.aj = normAdj(raw.aj);
    var mk = (k === "raster" || k === "adj") && normMask(raw.mk);
    if (mk && mk.id !== L.id) L.mk = mk;
    var fx = k !== "adj" && normFx(raw.fx);
    if (fx) L.fx = fx;
    if (typeof raw.g === "string" && GROUP_RE.test(raw.g)) L.g = raw.g;
    // AI-MARK: pixels an AI made ("g") or redrew ("e"); exports say so
    if (k === "raster" && (raw.ai === "g" || raw.ai === "e")) L.ai = raw.ai;
    return L;
  }

  // ---------- Layer groups (PS-4) ----------
  // raw gr → the groups kept: known fields, ids unique, a parent that
  // is another kept group, no loops, at most MAX_DEPTH deep.
  function normGroups(raw) {
    var out = [], byId = {};
    (Array.isArray(raw) ? raw : []).forEach(function (g) {
      if (out.length >= MAX_GROUPS || !g || typeof g !== "object" || typeof g.id !== "string" || !GROUP_RE.test(g.id) || byId[g.id]) return;
      var o = { id: g.id, name: cleanName(g.name) || "Group", vis: g.vis === 0 ? 0 : 1, op: clampInt(g.op, 0, 100, 100),
        bl: g.bl === "pass" || BLEND_IDS.indexOf(g.bl) < 0 ? "pass" : g.bl, open: g.open ? 1 : 0 };
      if (typeof g.p === "string" && GROUP_RE.test(g.p) && g.p !== g.id) o.p = g.p;
      byId[o.id] = o; out.push(o);
    });
    out.forEach(function (o) { if (o.p && !byId[o.p]) delete o.p; });
    out.forEach(function (o) {
      var seen = {}, q = o, d = 0;
      while (q && q.p) {
        seen[q.id] = 1; d++;
        if (seen[q.p] || d >= MAX_DEPTH) { delete q.p; break; }
        q = byId[q.p];
      }
    });
    return out;
  }
  // The chain of groups a layer is in, outermost first: [group]
  function groupPath(doc, gid) {
    var byId = {}, path = [];
    (doc.gr || []).forEach(function (g) { byId[g.id] = g; });
    for (var g = byId[gid], n = 0; g && n < MAX_DEPTH; g = byId[g.p], n++) path.unshift(g);
    return path;
  }
  // The layers as a tree, bottom → top: [{ L } | { G, kids: [...] }].
  // Layers next to each other in the same group make one node; a group
  // split by another layer shows twice (each part on its own).
  function layerTree(doc, layers) {
    layers = layers || doc.layers;
    var root = { kids: [] }, stack = [{ id: "", node: root }];
    layers.forEach(function (L) {
      var path = L.g ? groupPath(doc, L.g) : [];
      var i = 0;
      while (i < path.length && i + 1 < stack.length && stack[i + 1].id === path[i].id) i++;
      stack.length = i + 1;
      for (; i < path.length; i++) {
        var node = { G: path[i], kids: [] };
        stack[stack.length - 1].node.kids.push(node);
        stack.push({ id: path[i].id, node: node });
      }
      stack[stack.length - 1].node.kids.push({ L: L });
    });
    return root.kids;
  }
  // every layer inside group gid (also in its sub-groups)
  function groupLayers(doc, gid) {
    return doc.layers.filter(function (L) { return L.g && groupPath(doc, L.g).some(function (g) { return g.id === gid; }); });
  }
  function newGroupId() { return "g" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
  // Groups from an opened file (PSD, XCF, OpenRaster): groups = [{ name,
  // vis, op (0..100), bl ("pass" or a blend id), open, p: parent index }],
  // each layer's g = its group's index. Returns the doc's gr and sets
  // every L.g to the new id. Past MAX_GROUPS or MAX_DEPTH the deepest
  // groups go: their visibility and opacity go onto their layers.
  function adoptGroups(layers, groups) {
    groups = Array.isArray(groups) ? groups : [];
    var depth = groups.map(function (G, i) {
      for (var d = 1, q = G, seen = {}; q && q.p != null && groups[q.p] && !seen[q.p]; d++) { seen[q.p] = 1; q = groups[q.p]; }
      return d;
    });
    var order = groups.map(function (G, i) { return i; }).sort(function (a, b) { return depth[a] - depth[b] || a - b; });
    var ids = [], gr = [];
    order.forEach(function (i) {
      if (gr.length >= MAX_GROUPS || depth[i] > MAX_DEPTH) return;
      var G = groups[i], P = G.p != null ? ids[G.p] : null;
      if (G.p != null && groups[G.p] && !P) return;           // its parent went: so does it
      ids[i] = newGroupId() + i.toString(36);
      var o = { id: ids[i], name: String(G.name || "Group"), vis: G.vis === 0 ? 0 : 1, op: G.op == null ? 100 : G.op,
                bl: G.bl === "pass" || BLEND_IDS.indexOf(G.bl) < 0 ? "pass" : G.bl, open: G.open ? 1 : 0 };
      if (P) o.p = P;
      gr.push(o);
    });
    layers.forEach(function (L) {
      var i = L.g, n = 0;
      delete L.g;
      while (i != null && groups[i] && n++ < 64) {
        if (ids[i]) { L.g = ids[i]; break; }
        var G = groups[i];                                    // a group that went
        if (G.vis === 0) L.vis = 0;
        L.op = Math.round((L.op == null ? 100 : L.op) * (G.op == null ? 100 : G.op) / 100);
        i = G.p;
      }
    });
    return normGroups(gr);
  }

  // ---------- Documents ----------
  function normDoc(raw) {
    if (!raw || typeof raw !== "object") return null;
    if (typeof raw.id !== "string" || !ID_RE.test(raw.id)) return null;
    if (!isInt(raw.m) || raw.m < 0) return null;
    var sz = normSize(raw.w, raw.h);
    if (!sz) return null;
    var seen = {}, layers = [];
    (Array.isArray(raw.layers) ? raw.layers : []).forEach(function (l) {
      if (layers.length >= MAX_LAYERS) return;
      var L = normLayer(l);
      if (!L || seen[L.id] || (L.mk && seen[L.mk.id])) return;
      seen[L.id] = 1;
      if (L.mk) seen[L.mk.id] = 1;
      layers.push(L);
    });
    var d = { ver: DOC_VER, id: raw.id, m: raw.m, name: cleanName(raw.name) || "Untitled",
              w: sz.w, h: sz.h, layers: layers };
    var gd = normGuides(raw.gd);
    if (gd) d.gd = gd;
    var sels = [];
    (Array.isArray(raw.sels) ? raw.sels : []).forEach(function (v) {
      if (sels.length >= MAX_SELS || !v || typeof v !== "object") return;
      if (typeof v.id !== "string" || !LAYER_RE.test(v.id) || seen[v.id]) return;
      seen[v.id] = 1;
      sels.push({ id: v.id, name: cleanName(v.name) || "Selection", t: normTiles(v.t),
                  x: clampInt(v.x, -DESKTOP_SIDE * 4, DESKTOP_SIDE * 4, 0), y: clampInt(v.y, -DESKTOP_SIDE * 4, DESKTOP_SIDE * 4, 0) });
    });
    if (sels.length) d.sels = sels;
    var bk = normBack(raw.bk);
    if (bk) d.bk = bk;
    var gr = normGroups(raw.gr);
    var used = {};
    layers.forEach(function (L) {
      if (L.g && !gr.some(function (g) { return g.id === L.g; })) delete L.g;
      if (L.g) groupPath({ gr: gr }, L.g).forEach(function (g) { used[g.id] = 1; });
    });
    gr = gr.filter(function (g) { return used[g.id]; });   // a group with no layers goes
    if (gr.length) d.gr = gr;
    var meta = normMeta(raw.meta);
    if (meta) d.meta = meta;
    return d;
  }
  // IMG-META: who made the picture, written into every exported
  // JPEG/PNG/WebP (../imgmeta.js). "" = removed on purpose.
  var META_MAX = { creator: 200, copyright: 300, credit: 200, title: 200, description: 2000 };
  function normMeta(m) {
    if (!m || typeof m !== "object" || Array.isArray(m)) return null;
    var out = {}, any = false;
    Object.keys(META_MAX).forEach(function (k) {
      if (typeof m[k] !== "string") return;
      out[k] = m[k].replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").trim().slice(0, META_MAX[k]);
      any = true;
    });
    return any ? out : null;
  }

  // ---------- Guides, saved selections, back link ----------
  var MAX_GUIDES = 64, MAX_SELS = 20, GUIDE_MIN = -8192, GUIDE_MAX = 16384;
  function guideList(a) {
    var seen = {}, out = [];
    (Array.isArray(a) ? a : []).forEach(function (v) {
      if (typeof v !== "number" || !isFinite(v)) return;
      v = Math.round(v);
      if (v < GUIDE_MIN || v > GUIDE_MAX || seen[v] || out.length >= MAX_GUIDES) return;
      seen[v] = 1; out.push(v);
    });
    return out.sort(function (a, b) { return a - b; });
  }
  // → { x, y } or null when there are none.
  function normGuides(raw) {
    if (!raw || typeof raw !== "object") return null;
    var g = { x: guideList(raw.x), y: guideList(raw.y) };
    return g.x.length || g.y.length ? g : null;
  }
  var APP_RE = /^[a-z][a-z0-9-]{1,30}$/;
  function normBack(raw) {
    if (!raw || typeof raw !== "object" || typeof raw.app !== "string" || !APP_RE.test(raw.app)) return null;
    if (typeof raw.key !== "string" || !raw.key || raw.key.length > 200 || /[\u0000-\u001f\u007f]/.test(raw.key)) return null;
    return { app: raw.app, key: raw.key };
  }

  function newDoc(o, rnd) {
    o = o || {};
    var sz = normSize(o.w, o.h) || { w: 1920, h: 1080 };
    var d = { ver: DOC_VER, id: newProjectId(rnd), m: o.now || 0,
              name: cleanName(o.name) || "Untitled", w: sz.w, h: sz.h, layers: [] };
    d.layers.push(normLayer({ id: newLayerId(rnd), k: "raster", name: o.layerName || "Background" }));
    return d;
  }

  // Everything that owns tiles: raster layers and layer masks, as
  // [{ id: surface id, rec: the record with .t }].
  function tileOwners(doc) {
    var out = [];
    (doc && doc.layers || []).forEach(function (L) {
      if (L.k === "raster") out.push({ id: L.id, rec: L });
      if (L.mk) out.push({ id: L.mk.id, rec: L.mk });
    });
    (doc && doc.sels || []).forEach(function (v) { out.push({ id: v.id, rec: v }); });
    return out;
  }
  function ownerOf(doc, id) {
    var list = tileOwners(doc);
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].rec;
    return null;
  }
  // Every tile name the document needs on disk.
  function tilesOf(doc) {
    var set = {};
    tileOwners(doc).forEach(function (o) {
      Object.keys(o.rec.t).forEach(function (k) { set[o.rec.t[k]] = 1; });
    });
    return Object.keys(set).sort(cmpStr);
  }

  function findLayer(doc, id) {
    for (var i = 0; i < doc.layers.length; i++) if (doc.layers[i].id === id) return i;
    return -1;
  }

  // Layer-list edits (pure: return a new layers array).
  function moveLayer(layers, from, to) {
    var out = layers.slice();
    if (from < 0 || from >= out.length) return out;
    to = Math.max(0, Math.min(out.length - 1, to));
    var L = out.splice(from, 1)[0];
    out.splice(to, 0, L);
    return out;
  }

  function blendOp(id) {
    for (var i = 0; i < BLENDS.length; i++) if (BLENDS[i].id === id) return BLENDS[i].op || "source-over";
    return "source-over";
  }

  // ---------- Project index (sync slice "photolab") ----------
  function entryOf(doc) {
    return { id: doc.id, m: doc.m, name: doc.name, w: doc.w, h: doc.h };
  }
  function normEntry(raw) {
    if (!raw || typeof raw !== "object") return null;
    if (typeof raw.id !== "string" || !ID_RE.test(raw.id)) return null;
    if (!isInt(raw.m) || raw.m < 0) return null;
    var sz = normSize(raw.w, raw.h);
    if (!sz) return null;
    return { id: raw.id, m: raw.m, name: cleanName(raw.name) || "Untitled", w: sz.w, h: sz.h };
  }
  function emptyIndex() { return { ver: INDEX_VER, projects: [], tombs: {} }; }

  function mergeIndex(A, B) {
    var a = A || {}, b = B || {};
    var tombs = {};
    [a.tombs, b.tombs].forEach(function (tm) {
      if (!tm || typeof tm !== "object" || Array.isArray(tm)) return;
      Object.keys(tm).forEach(function (id) {
        if (!ID_RE.test(id) || !isInt(tm[id]) || tm[id] < 0) return;
        if (!(id in tombs) || tm[id] > tombs[id]) tombs[id] = tm[id];
      });
    });
    var best = {};
    [a.projects, b.projects].forEach(function (list) {
      if (!Array.isArray(list)) return;
      list.forEach(function (raw) {
        var e = normEntry(raw);
        if (!e) return;
        var cur = best[e.id];
        if (!cur || e.m > cur.m ||
            (e.m === cur.m && JSON.stringify(e) > JSON.stringify(cur))) best[e.id] = e;
      });
    });
    var live = [];
    Object.keys(best).forEach(function (id) {
      if (id in tombs && tombs[id] >= best[id].m) return;
      live.push(best[id]);
    });
    live.sort(function (x, y) { return y.m - x.m || cmpStr(x.id, y.id); });
    live = live.slice(0, MAX_PROJECTS);
    live.sort(function (x, y) { return cmpStr(x.id, y.id); });
    var sortedTombs = {};
    Object.keys(tombs).sort(cmpStr).forEach(function (id) { sortedTombs[id] = tombs[id]; });
    return { ver: INDEX_VER, projects: live, tombs: sortedTombs };
  }
  function normIndex(raw) { return mergeIndex(raw, null); }

  // mtime moves only on a real change (R27): the caller stamps.
  function upsertEntry(index, doc) {
    var list = index.projects.filter(function (e) { return e.id !== doc.id; });
    list.push(entryOf(doc));
    return mergeIndex({ projects: list, tombs: index.tombs }, null);
  }
  function removeEntry(index, id, now) {
    var tombs = {};
    Object.keys(index.tombs).forEach(function (k) { tombs[k] = index.tombs[k]; });
    tombs[id] = Math.max(now, (tombs[id] || 0));
    return mergeIndex({ projects: index.projects, tombs: tombs }, null);
  }

  var API = {
    DOC_VER: DOC_VER, INDEX_VER: INDEX_VER, TILE: TILE, MAX_LAYERS: MAX_LAYERS,
    MAX_PROJECTS: MAX_PROJECTS, BLENDS: BLENDS, BLEND_IDS: BLEND_IDS, PRESETS: PRESETS,
    TILE_NAME_RE: TILE_NAME_RE, ID_RE: ID_RE,
    cleanName: cleanName, cleanText: cleanText,
    newProjectId: newProjectId, newLayerId: newLayerId,
    limitsFor: limitsFor, fitSize: fitSize, normSize: normSize,
    tileKey: tileKey, parseTileKey: parseTileKey,
    normLayer: normLayer, normDoc: normDoc, normMeta: normMeta, META_MAX: META_MAX, newDoc: newDoc, tilesOf: tilesOf,
    tileOwners: tileOwners, ownerOf: ownerOf, ADJ: ADJ, ADJ_IDS: ADJ_IDS, FX_SPEC: FX_SPEC, FX_IDS: FX_IDS,
    normGuides: normGuides, normBack: normBack, MAX_SELS: MAX_SELS,
    normAdj: normAdj, normFx: normFx, normMask: normMask, fxPad: fxPad,
    findLayer: findLayer, moveLayer: moveLayer, blendOp: blendOp,
    GROUP_RE: GROUP_RE, MAX_GROUPS: MAX_GROUPS, MAX_DEPTH: MAX_DEPTH, normGroups: normGroups, groupPath: groupPath,
    layerTree: layerTree, groupLayers: groupLayers, newGroupId: newGroupId, adoptGroups: adoptGroups,
    entryOf: entryOf, emptyIndex: emptyIndex, normIndex: normIndex, mergeIndex: mergeIndex,
    upsertEntry: upsertEntry, removeEntry: removeEntry
  };

  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else { root.PhotoLab = root.PhotoLab || {}; root.PhotoLab.core = API; }
})(typeof window !== "undefined" ? window : this);
