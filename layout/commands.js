// ============================================================
// orOS Layout — commands.js: what the Assistant may change in a
// document (AS-EDIT for Layout, v1.0.0)
// The commands are Layout's automation steps (recipesteps.js, LY-IN
// wave Q5) without preflight and export, plus rename; the Assistant
// never writes code or raw data, it sends { op, …fields } that
// check() accepts. The same file runs in two places:
//   - in the Assistant, to check a command list, find the documents it
//     is for (targets), count what it would change on copies of the
//     stored documents (preview) and describe a document to the AI
//     (outline, with the user's consent);
//   - in Layout (assist.js), which applies it.
// Styles and masters are named by id or by name (any language, any
// case), pages by position ("3-10,12", 1 = the first page).
// apply(doc, step, env) edits a copy of a document in place and
// returns how many things changed. env: { now, grey: { asset id: its
// black and white copy } }. Without the text engine (the Assistant
// loads only the model) pages are added without running text on and
// fit counts as one change, made when Layout applies it (note "fitLater").
// Pure: no DOM. Exposes window.LayoutCommands (browser) or module.exports.
// ============================================================
(function (root) {
  "use strict";

  var node = typeof module !== "undefined" && module.exports;
  var R = node ? require("../recipes/core.js") : root.orosRecipes;
  var PRO = node ? require("./pro.js") : root.LayoutPro;
  var S = node ? require("./recipesteps.js") : root.LayoutRecipes;
  var SH = node ? require("../recipes/share.js") : root.orosRecipeShare;
  var M = node ? require("../designkit/model.js") : root.orosDK && root.orosDK.model;
  if (!R || !S || !M) return;
  function hasEngine() { return node || !!(root.orosDK && root.orosDK.render && root.orosDK.text); }

  // The picture op's corrections → a record for setPicture, "none" or
  // null (nothing asked). Each is a list of numbers in its fields' order.
  var ADJ_FIELDS = { levels: ["ib", "iw", "g", "ob", "ow"], curves: ["s", "m", "h"], bc: ["b", "c"], balance: ["r", "g", "b"], hsl: ["h", "s", "l"] };
  function pictureAdj(st) {
    if (st.adjust === "none") return "none";
    var out = {}, any = false;
    Object.keys(ADJ_FIELDS).forEach(function (id) {
      var v = String(st[id] || "").trim();
      if (!v) return;
      var nums = v.split(/[\s,;]+/).map(Number), o = {};
      ADJ_FIELDS[id].forEach(function (k, i) { if (isFinite(nums[i])) o[k] = nums[i]; });
      out[id] = o; any = true;
    });
    if (st.gray === "on") { out.gray = 1; any = true; } else if (st.gray === "off") { out.gray = 0; any = true; }
    return any ? out : null;
  }
  // E5: the place, alt and decorative fields → setPicture's record
  function pictureSet(st) {
    var o = { flip: st.flip, corner: st.corner >= 0 ? st.corner * PT_PER_MM : -1, fit: st.fit, adj: pictureAdj(st), half: st.half };
    if (st.scale_pct > 0) o.scale = Math.max(0.1, st.scale_pct);
    if (st.offset_x > -9999) o.ox = st.offset_x * PT_PER_MM;
    if (st.offset_y > -9999) o.oy = st.offset_y * PT_PER_MM;
    if (st.focal_x >= 0 && st.focal_y >= 0) o.focal = [st.focal_x / 100, st.focal_y / 100];
    if (st.noalt) o.alt = ""; else if (st.alt && String(st.alt).trim()) o.alt = String(st.alt);
    if (st.decorative === "on") o.deco = 1; else if (st.decorative === "off") o.deco = 0;
    return o;
  }
  var OPS = ["text", "pstyle", "style", "master", "margins", "pages", "delpages", "fit", "numbering", "bleed", "grey", "imgfit"];
  var CATALOG = {};
  OPS.forEach(function (op) { CATALOG[op] = S.CATALOG[op]; });
  CATALOG.rename = { kind: "doc", args: { title: { t: "str", max: 120, req: 1 } } };
  // LY-PRO W1 (Chris's spec v2, items 2, 8, 13, 38): a new document,
  // pages from pictures in Claude's folders, the bleed of full-page
  // pictures and page pictures for Claude to look at.
  var MMv = function (lo, hi, def) { return { t: "num", lo: lo, hi: hi, def: def }; };
  CATALOG.create = { kind: "new", args: { title: { t: "str", max: 120 }, w: { t: "num", lo: 10, hi: 5000, def: 210, req: 1 }, h: { t: "num", lo: 10, hi: 5000, def: 297, req: 1 },
    u: { t: "enum", v: ["mm", "cm", "pt", "in", "px"], def: "mm" }, n: { t: "int", lo: 1, hi: 999, def: 1 }, facing: { t: "bool", def: 1 }, side: { t: "enum", v: ["right", "left"], def: "right" },
    mm: MMv(0, 25, 3), bt: MMv(-1, 25, -1), bb: MMv(-1, 25, -1), bi: MMv(-1, 25, -1), bo: MMv(-1, 25, -1), slug: MMv(0, 50, 0),
    t: MMv(-1, 500, -1), b: MMv(-1, 500, -1), i: MMv(-1, 500, -1), o: MMv(-1, 500, -1),
    ncol: { t: "int", lo: 1, hi: 20, def: 1 }, gut: MMv(-1, 100, -1), grid: MMv(0, 72, 0),
    color: { t: "enum", v: ["rgb", "cmyk"], def: "rgb" }, icc: { t: "enum", v: ["", "fogra39"], def: "" },
    // a starter book (LY-N1, layout/starters.js) and its type pair
    starter: { t: "enum", v: ["", "novel", "stories", "poetry", "essay", "study", "children", "photo", "cookbook", "catalogue", "magazine", "workbook", "zine"], def: "" },
    pair: { t: "enum", v: ["", "noto", "garamond", "literata", "alegreya", "gfs", "sans"], def: "" },
    // a margin canon from the page's proportions (T2, layout/starters.js canon)
    canon: { t: "enum", v: ["", "vdg", "twelfths", "tschichold"], def: "" },
    // LY-COVER (Γ8): a cover spread for any trim w × h: back · spine · front, the spine from
    // pages × the paper's thickness per sheet (or typed), fold guides; inner adds the inside of the cover
    cover: { t: "bool", def: 0 }, book_pages: { t: "int", lo: 0, hi: 5000, def: 0 }, sheet: { t: "num", lo: 0, hi: 1, def: 0, dp: 3 },
    paper: { t: "enum", v: ["", "u70", "u80", "u90", "u100", "bulk80", "bulk90", "c115", "c135", "c150", "silk150"], def: "" },
    spine: MMv(-1, 150, -1), flap: MMv(0, 200, 0), inner: { t: "bool", def: 0 } } };
  CATALOG.images = { kind: "async", args: { paths: { t: "list", of: { t: "str", max: 1024 }, max: 400 }, folder: { t: "str", max: 1024 },
    sort: { t: "enum", v: ["natural", "name", "given"], def: "natural" }, fit: { t: "enum", v: ["trim", "bleed", "margins", "proportional"], def: "trim" },
    at: { t: "enum", v: ["end", "before", "after"], def: "end" }, page: { t: "int", lo: 0, hi: 9999, def: 0 }, side: { t: "enum", v: ["any", "right", "left"], def: "any" } } };
  CATALOG.bleedfill = { kind: "async", args: { pages: { t: "str", max: 60 }, mode: { t: "enum", v: ["smart", "mirror", "stretch"], def: "smart" } } };
  CATALOG.thumbs = { kind: "out", args: { pages: { t: "str", max: 60 }, spreads: { t: "bool", def: 1 }, dpi: { t: "num", lo: 36, hi: 150, def: 96 }, out: { t: "str", max: 1030 } } };
  // LY-PRO W2 (items 5, 17, 18, 21): styles made by name (nested
  // styles too), a set of play styles, text frames, a story's new text
  // and the house's front and back pages, padded to a multiple of pages.
  var OO = { t: "enum", v: ["", "on", "off"], def: "" }, PTv = { t: "num", lo: -1, hi: 1000, def: -1 };
  var LINES = { t: "list", of: { t: "str", max: 5000 }, max: 400 };
  CATALOG.defstyle = { kind: "doc", args: { kind: { t: "enum", v: ["para", "char"], def: "para" }, name: { t: "str", max: 60, req: 1 }, base: { t: "str", max: 60 },
    font: { t: "str", max: 80 }, size: { t: "num", lo: 0, hi: 400, def: 0 }, lead: { t: "num", lo: 0, hi: 500, def: 0 },
    align: { t: "enum", v: ["", "l", "c", "r", "j"], def: "" }, track: { t: "num", lo: -500, hi: 2000, def: 0 },
    sb: PTv, sa: PTv, fi: PTv, li: PTv, ri: PTv, bold: OO, ital: OO, caps: OO, under: OO, color: { t: "ink" },
    nest_cs: { t: "str", max: 60 }, nest_to: { t: "str", max: 4 }, keep: OO,
    brk: { t: "enum", v: ["", "any", "col", "page", "odd", "even"], def: "" }, hyph: OO } };
  CATALOG.styleset = { kind: "doc", args: { set: { t: "enum", v: ["play"], def: "play", req: 1 }, lang: { t: "enum", v: ["el", "en"], def: "el" } } };
  CATALOG.frame = { kind: "doc", args: { page: { t: "int", lo: 1, hi: 9999, def: 1, req: 1 }, x: MMv(-1, 5000, -1), y: MMv(-1, 5000, -1), w: MMv(-1, 5000, -1), h: MMv(-1, 5000, -1),
    lines: LINES, style: { t: "str", max: 60 }, ncol: { t: "int", lo: 1, hi: 20, def: 1 }, gut: MMv(-1, 100, -1), ins: MMv(0, 50, 0),
    va: { t: "enum", v: ["t", "m", "b", "j"], def: "t" }, fill: { t: "ink" }, opacity: { t: "int", lo: 0, hi: 100, def: 100 }, clear: { t: "bool", def: 0 },
    rot: { t: "num", lo: -360, hi: 360, def: 0 } } };
  CATALOG.retext = { kind: "doc", args: { frame: { t: "str", max: 80 }, story: { t: "str", max: 80 }, lines: LINES, style: { t: "str", max: 60 } } };
  CATALOG.house_pages = { kind: "doc", args: { house: { t: "str", max: 120 }, where: { t: "enum", v: ["both", "front", "back", "none"], def: "both" },
    pad: { t: "enum", v: [0, 2, 4, 8, 16], def: 0 }, keep_side: { t: "bool", def: 1 },
    title: { t: "str", max: 120 }, subtitle: { t: "str", max: 200 }, author: { t: "str", max: 200 }, isbn: { t: "str", max: 20 }, year: { t: "str", max: 4 }, publisher: { t: "str", max: 120 } } };
  // LY-PRO W3 (items 3, 4): sections with their own numbering, pages
  // moved and copied by range, masters by range and based on masters.
  var RANGE = { t: "str", max: 60, req: 1 };
  CATALOG.section = { kind: "doc", args: { page: { t: "int", lo: 1, hi: 9999, def: 1, req: 1 }, start: { t: "int", lo: -1, hi: 9999, def: -1 },
    numstyle: { t: "enum", v: ["1", "i", "I", "a", "A"], def: "1" }, prefix: { t: "str", max: 8 }, off: { t: "bool", def: 0 } } };
  CATALOG.movepages = { kind: "doc", args: { pages: RANGE, before: { t: "int", lo: 0, hi: 9999, def: 0 } } };
  CATALOG.duppages = { kind: "doc", args: { pages: RANGE } };
  CATALOG.masterpages = { kind: "doc", args: { pages: RANGE, master: { t: "str", max: 60 } } };
  CATALOG.defmaster = { kind: "doc", args: { name: { t: "str", max: 60, req: 1 }, prefix: { t: "str", max: 8 }, base: { t: "str", max: 60 } } };
  CATALOG.pagesize = { kind: "doc", args: { pages: RANGE, w: MMv(0, 5080, 0), h: MMv(0, 5080, 0) } };
  // LY-PRO W4 (items 9, 10): picture frames
  CATALOG.picture = { kind: "doc", args: { frame: { t: "str", max: 400 }, pages: { t: "str", max: 60 },
    flip: { t: "enum", v: ["", "none", "h", "v", "hv"], def: "" }, corner: MMv(-1, 500, -1), fit: { t: "enum", v: ["", "fit", "fill", "frame"], def: "" },
    // colour corrections (W4b): numbers separated by spaces, "" = as it is
    adjust: { t: "enum", v: ["", "none"], def: "" }, gray: OO, levels: { t: "str", max: 40 }, curves: { t: "str", max: 30 },
    bc: { t: "str", max: 20 }, balance: { t: "str", max: 30 }, hsl: { t: "str", max: 30 } } };
  // Chris 2026-11-18: a font into the owner's collection and this
  // document (the gate has no room for a fonts_add tool)
  CATALOG.addfont = { kind: "doc", args: { family: { t: "str", max: 60 }, source: { t: "enum", v: ["free", "local"], def: "free" }, path: { t: "str", max: 600 },
    styles: { t: "list", of: { t: "str", max: 12 }, max: 4 }, collection: { t: "str", max: 60 } } };
  // framemod (Chris 2026-11-18, P0): change or remove frames by id
  // LY-BLEEDXY (Chris 2026-11-29): x and y reach into the bleed and slug (-1 = as it is)
  CATALOG.framemod = { kind: "doc", args: { frame: { t: "str", max: 400, req: 1 }, x: MMv(-500, 5000, -1), y: MMv(-500, 5000, -1), w: MMv(-1, 5000, -1), h: MMv(-1, 5000, -1),
    ncol: { t: "int", lo: 0, hi: 20, def: 0 }, gut: MMv(-1, 100, -1), ins: MMv(-1, 50, -1), va: { t: "enum", v: ["", "t", "m", "b", "j"], def: "" },
    fill: { t: "ink" }, nofill: { t: "bool", def: 0 }, opacity: { t: "int", lo: -1, hi: 100, def: -1 }, del: { t: "bool", def: 0 },
    rot: { t: "num", lo: -999, hi: 360, def: -999 },
    // text wrap (W4b): around the frame, an ellipse, its outline or a picture's transparent edges
    wrap: { t: "enum", v: ["", "none", "box", "ell", "shape", "alpha"], def: "" }, wrap_mm: MMv(-1, 100, -1),
    // anchored in the text (W4b): the frame moves with its place in the text
    anchor: { t: "enum", v: ["", "inline", "off"], def: "" }, anchor_in: { t: "str", max: 80 }, anchor_para: { t: "int", lo: 1, hi: 99999, def: 1 },
    anchor_at: { t: "enum", v: ["start", "end"], def: "start" },
    // GL-L5-FLOAT: anchor off also removes the paragraph that only held the picture
    remove_host: { t: "bool", def: 0 },
    // LY-PLACE (Chris 2026-11-29): the stacking order and the page a frame is on
    order: { t: "enum", v: ["", "front", "back", "forward", "backward"], def: "" }, page: { t: "int", lo: 0, hi: 9999, def: 0 } } };
  // place (LY-PLACE): a picture as a free frame on top of an existing page
  CATALOG.place = { kind: "async", args: { path: { t: "str", max: 1024, req: 1 }, page: { t: "int", lo: 1, hi: 9999, def: 1, req: 1 },
    x: MMv(-500, 5000, -1), y: MMv(-500, 5000, -1), w: MMv(-1, 5000, -1), h: MMv(-1, 5000, -1), fit: { t: "enum", v: ["fit", "fill", "frame"], def: "fit" } } };
  // combine (Γ9): parts put together into this document (an eBook of cover, inner cover, body, inner back, back)
  CATALOG.combine = { kind: "async", args: { parts: { t: "list", of: { t: "str", max: 1100 }, min: 1, max: 40 },
    at: { t: "enum", v: ["end", "start", "before", "after"], def: "end" }, page: { t: "int", lo: 0, hi: 9999, def: 0 },
    fit: { t: "enum", v: ["proportional", "trim", "bleed", "margins"], def: "proportional" } } };
  // placepage (W4b): a page of a PDF / Scribus / InDesign file as a picture frame's picture
  CATALOG.placepage = { kind: "async", args: { frame: { t: "str", max: 80, req: 1 }, path: { t: "str", max: 1024, req: 1 }, page: { t: "int", lo: 1, hi: 9999, def: 1 } } };
  // colormode (Chris 2026-11-18, P1): the document's colour after create
  CATALOG.colormode = { kind: "doc", args: { color: { t: "enum", v: ["rgb", "cmyk"], def: "cmyk", req: 1 }, icc: { t: "enum", v: ["", "fogra39"], def: "" } } };
  // masterfield (Chris 2026-11-18, P1): page numbers and running heads
  CATALOG.masterfield = { kind: "doc", args: { master: { t: "str", max: 60, req: 1 }, kind: { t: "enum", v: ["pagenum", "runhead"], def: "pagenum" }, text: { t: "str", max: 200 },
    pos: { t: "enum", v: ["bc", "bo", "bi", "tc", "to", "ti"], def: "bc" }, from_edge: MMv(-1, 100, -1), font: { t: "str", max: 80 }, size: { t: "num", lo: 0, hi: 72, def: 0 },
    hide: { t: "str", max: 60 }, show: { t: "str", max: 60 }, remove: { t: "bool", def: 0 }, lang: { t: "enum", v: ["el", "en"], def: "el" } } };
  // cancel (alone): stops the commands that hold Layout ("busy")
  CATALOG.cancel = { kind: "doc", args: {} };
  // version (LY-W11, LY-N7): a named version of the document as it is
  // before these commands (assist.js saves it; it changes nothing here)
  CATALOG.version = { kind: "doc", args: { name: { t: "str", max: 80, req: 1 } } };
  // table (LY-W12): a table into a story
  CATALOG.table = { kind: "doc", args: { frame: { t: "str", max: 80 }, story: { t: "str", max: 80 }, rows: { t: "list", of: { t: "str", max: 4000 }, max: 1000, req: 1 },
    header: { t: "int", lo: 0, hi: 20, def: 1 }, repeat: { t: "bool", def: 1 }, after_para: { t: "int", lo: 0, hi: 99999, def: 0 }, replace: { t: "int", lo: 0, hi: 9999, def: 0 },
    widths: { t: "str", max: 200 }, rule: { t: "num", lo: -1, hi: 12, def: -1 }, padding: { t: "num", lo: -1, hi: 36, def: -1 },
    rule_color: { t: "ink" }, header_fill: { t: "ink" }, style: { t: "str", max: 60 } } };
  // swatch (Chris 2026-11-29 Γ6): a named swatch made or changed: value cmyk(c,m,y,k) in % or #rrggbb
  CATALOG.swatch = { kind: "doc", args: { name: { t: "str", max: 60, req: 1 }, value: { t: "ink", req: 1 } } };
  // index (LY-W13): words marked for the book's index, the index made
  // effects (LY-W14): shadow, glow, soft edges, blend mode on frames
  CATALOG.effects = { kind: "doc", args: { frame: { t: "str", max: 400, req: 1 }, blend: { t: "enum", v: ["", "normal", "multiply", "screen", "overlay", "darken", "lighten"], def: "" },
    shadow_x: { t: "num", lo: -145, hi: 144, def: -145 }, shadow_y: { t: "num", lo: -145, hi: 144, def: -145 }, shadow_blur: { t: "num", lo: -1, hi: 72, def: -1 }, shadow_opacity: { t: "int", lo: -1, hi: 100, def: -1 }, shadow_color: { t: "color" },
    glow_blur: { t: "num", lo: -1, hi: 72, def: -1 }, glow_opacity: { t: "int", lo: -1, hi: 100, def: -1 }, glow_color: { t: "color" }, soft_edges: { t: "num", lo: -1, hi: 144, def: -1 } } };
  CATALOG.index = { kind: "doc", args: { terms: { t: "list", of: { t: "str", max: 200 }, max: 200 }, unmark: { t: "str", max: 120 }, build: { t: "bool", def: 1 }, title: { t: "str", max: 120 } } };
  // symbol (LY-W14): a symbol made, placed, updated, detached, renamed, deleted
  CATALOG.symbol = { kind: "doc", args: { act: { t: "enum", v: ["place", "make", "update", "detach", "rename", "delete"], def: "place" }, name: { t: "str", max: 60, req: 1 },
    frame: { t: "str", max: 400 }, new_name: { t: "str", max: 60 }, page: { t: "int", lo: 1, hi: 9999, def: 1 }, x: MMv(-1, 5000, -1), y: MMv(-1, 5000, -1), w: MMv(-1, 5000, -1) } };
  // alternate (LY-W16): the same design in another size as a document of
  // its own, its texts linked to the original's (layout/altlayout.js)
  CATALOG.alternate = { kind: "doc", args: { mode: { t: "enum", v: ["make", "update", "unlink"], def: "make" }, name: { t: "str", max: 60 },
    w: MMv(0, 5080, 0), h: MMv(0, 5080, 0), scale_text: { t: "bool", def: 1 } } };
  // link (AS-LINK, Chris 2026-11-27 «Οι σύνδεσμοι στο τέλος να γίνουν
  // clickable αλλά unstyled»): the words `find` become a link (ext.href)
  // wherever they stand; their look does not change
  // LY-ALIAS (Chris 2026-12-07): the guide's own words as fields; aliasStep turns them into the canonical ones
  CATALOG.create.args.margins = { t: "str", max: 60 };
  CATALOG.pages = Object.assign({}, CATALOG.pages, { args: Object.assign({}, CATALOG.pages.args, { before: { t: "int", lo: 0, hi: 9999, def: 0 }, after: { t: "int", lo: 0, hi: 9999, def: 0 } }) });
  CATALOG.images.args.before = { t: "int", lo: 0, hi: 9999, def: 0 };
  CATALOG.images.args.after = { t: "int", lo: 0, hi: 9999, def: 0 };
  CATALOG.combine.args.before = { t: "int", lo: 0, hi: 9999, def: 0 };
  CATALOG.combine.args.after = { t: "int", lo: 0, hi: 9999, def: 0 };
  CATALOG.movepage = { kind: "doc", args: { pages: { t: "str", max: 60 }, before: { t: "int", lo: 0, hi: 9999, def: 0 }, page: { t: "int", lo: 1, hi: 9999, def: 1 }, dest: { t: "int", lo: 1, hi: 9999, def: 1 } } };
  CATALOG.link = { kind: "doc", args: { find: { t: "str", max: 400, req: 1 }, url: { t: "str", max: 2000 }, cs: { t: "bool", def: 0 }, word: { t: "bool", def: 0 }, remove: { t: "bool", def: 0 } } };
  CATALOG.picture.args.half = { t: "enum", v: ["", "left", "right", "top", "bottom", "centre", "front", "back", "spine"], def: "" };
  // LY-HALF2 (Chris 2026-12-07, book run): front, back and spine take
  // the panel out of a cover spread's picture by the cover's geometry
  // (cover_doc: a Book cover, or a spread document with `spine` mm),
  // so the spine is never half of the "half"
  CATALOG.picture.args.cover_doc = { t: "str", max: 120 };
  CATALOG.picture.args.spine = { t: "num", lo: -1, hi: 150, def: -1, dp: 2 };
  // LY-PICSWAP (Chris 2026-11-29): the file inside the frames `frame` becomes `path`
  CATALOG.picture.args.path = { t: "str", max: 1024 };
  // LY-FULL (Γ7): the picture kept at its own size (up to 16000 px a side) instead of 6000 px
  CATALOG.images.args.keep_full = { t: "bool", def: 0 };
  CATALOG.picture.args.keep_full = { t: "bool", def: 0 };
  CATALOG.place.args.keep_full = { t: "bool", def: 0 };
  // E5 (Chris 2026-11-29): scale in % (of 72 ppi, as the Properties panel
  // shows it), the picture's offset in the frame in mm or a focal point in
  // % of the picture, its description (alt) or decorative
  CATALOG.picture.args.scale_pct = { t: "num", lo: 0, hi: 100000, def: 0 };
  CATALOG.picture.args.offset_x = MMv(-5000, 5000, -9999);
  CATALOG.picture.args.offset_y = MMv(-5000, 5000, -9999);
  CATALOG.picture.args.focal_x = { t: "int", lo: -1, hi: 100, def: -1 };
  CATALOG.picture.args.focal_y = { t: "int", lo: -1, hi: 100, def: -1 };
  CATALOG.picture.args.alt = { t: "str", max: 1000 };
  CATALOG.picture.args.noalt = { t: "bool", def: 0 };
  CATALOG.picture.args.decorative = OO;
  // E1 (Chris 2026-11-29): comments (pins), tracked changes, named versions
  CATALOG.comment = { kind: "doc", args: { act: { t: "enum", v: ["add", "reply", "resolve", "reopen"], def: "add" }, id: { t: "str", max: 20 }, text: { t: "str", max: 500 },
    page: { t: "int", lo: 1, hi: 9999, def: 1 }, x: MMv(0, 5000, 10), y: MMv(0, 5000, 10), by: { t: "str", max: 40 } } };
  CATALOG.changes = { kind: "doc", args: { act: { t: "enum", v: ["accept", "reject"], def: "accept" }, story: { t: "str", max: 60 }, frame: { t: "str", max: 60 },
    from_para: { t: "int", lo: 0, hi: 99999, def: 0 }, to_para: { t: "int", lo: 0, hi: 99999, def: 0 } } };
  CATALOG.versions = { kind: "doc", args: { act: { t: "enum", v: ["list", "compare", "restore"], def: "list" }, version: { t: "str", max: 80 } } };
  // E2 (Chris 2026-11-29): an ISBN barcode (EAN-13, EAN-5 price code)
  // LY-ISSN (GL-L5-PDFX): a magazine's ISSN (EAN-13 977…), its issue as the EAN-2 add-on
  CATALOG.barcode = { kind: "doc", args: { isbn: { t: "str", max: 24 }, price_code: { t: "str", max: 5 }, issn: { t: "str", max: 14 }, issue: { t: "str", max: 2 }, variant: { t: "str", max: 2 }, page: { t: "int", lo: 1, hi: 9999, def: 1 },
    x: MMv(-1, 5000, -1), y: MMv(-1, 5000, -1), w: MMv(0, 120, 0), h: MMv(0, 80, 0) } };
  // E3 (Chris 2026-11-29): shapes with fill, outline, corners, opacity
  // and gradients; framemod outlines and corners on every frame
  CATALOG.shape = { kind: "doc", args: { kind: { t: "enum", v: ["rect", "ellipse", "line"], def: "rect" }, page: { t: "int", lo: 1, hi: 9999, def: 1, req: 1 },
    x: MMv(-500, 5000, -1), y: MMv(-500, 5000, -1), w: MMv(-5000, 5000, 0), h: MMv(-5000, 5000, 0),
    x1: MMv(-500, 5000, -999), y1: MMv(-500, 5000, -999), x2: MMv(-500, 5000, -999), y2: MMv(-500, 5000, -999),
    fill: { t: "ink" }, stroke: { t: "ink" }, sw: { t: "num", lo: -1, hi: 200, def: -1 }, corner: MMv(0, 500, 0), opacity: { t: "int", lo: 0, hi: 100, def: 100 },
    rot: { t: "num", lo: -360, hi: 360, def: 0 }, gradient: { t: "enum", v: ["", "linear", "radial"], def: "" }, c1: { t: "ink" }, c2: { t: "ink" },
    ang: { t: "int", lo: -360, hi: 360, def: 0 }, op1: { t: "int", lo: 0, hi: 100, def: 100 }, op2: { t: "int", lo: 0, hi: 100, def: 100 } } };
  CATALOG.framemod.args.stroke = { t: "ink" };
  CATALOG.framemod.args.nostroke = { t: "bool", def: 0 };
  CATALOG.framemod.args.sw = { t: "num", lo: -1, hi: 200, def: -1 };
  CATALOG.framemod.args.corner = MMv(-1, 500, -1);
  // E4 (Chris 2026-11-29): typography. charstyle puts a character style
  // on words (or takes it off); defstyle gains small caps, superscript
  // and subscript, GREP styles and the next style
  // Z5 (Chris 2026-11-30): the document's trim with an anchor; a cover's spine
  CATALOG.trim = { kind: "doc", args: { w: { t: "num", lo: 13, hi: 5080, def: 0, req: 1 }, h: { t: "num", lo: 13, hi: 5080, def: 0, req: 1 },
    anchor: { t: "enum", v: ["centre", "left", "right"], def: "centre" }, v_anchor: { t: "enum", v: ["top", "middle", "bottom"], def: "top" } } };
  CATALOG.spine = { kind: "doc", args: { mm: { t: "num", lo: 0, hi: 150, def: -1, dp: 2 }, book_pages: { t: "int", lo: 0, hi: 5000, def: 0 },
    sheet: { t: "num", lo: 0, hi: 1, def: 0, dp: 3 }, paper: CATALOG.create.args.paper, background: { t: "enum", v: ["", "stretch", "crop"], def: "" } } };
  // Z4 (Chris 2026-11-30): group make | ungroup by frame ids or a group id
  CATALOG.group = { kind: "doc", args: { act: { t: "enum", v: ["make", "ungroup"], def: "make" }, frame: { t: "str", max: 4000 }, group: { t: "str", max: 60 } } };
  CATALOG.charstyle = { kind: "doc", args: { find: { t: "str", max: 400 }, style: { t: "str", max: 60 }, cs: { t: "bool", def: 0 }, word: { t: "bool", def: 0 },
    remove: { t: "bool", def: 0 }, story: { t: "str", max: 60 }, frame: { t: "str", max: 60 } } };
  CATALOG.defstyle.args.smallcaps = OO;
  CATALOG.defstyle.args.position = { t: "enum", v: ["", "normal", "sup", "sub"], def: "" };
  CATALOG.defstyle.args.grep = { t: "str", max: 200 };
  CATALOG.defstyle.args.grep_cs = { t: "str", max: 60 };
  CATALOG.defstyle.args.grep_clear = { t: "bool", def: 0 };
  CATALOG.defstyle.args.next = { t: "str", max: 60 };
  CATALOG.defstyle.args.orphans = { t: "int", lo: 0, hi: 9, def: 0 };
  CATALOG.defstyle.args.widows = { t: "int", lo: 0, hi: 9, def: 0 };
  // T4 (chat-20261212-2): the most lines in a row that end in a hyphen
  // (0 = no limit; -1 = as it is; a style without one allows 2)
  CATALOG.defstyle.args.hyph_lines = { t: "int", lo: -1, hi: 9, def: -1 };
  // LY-HLVL (inbox chat-20261212-5): the heading level of a paragraph
  // style (contents, EPUB headings, PDF bookmarks); 0 = not a heading
  CATALOG.defstyle.args.level = { t: "int", lo: 0, hi: 3, def: -1 };
  // GL-L5-GAPS 6: a paragraph style whose paragraphs name their section;
  // a running head's {section} shows the page's one (designkit render.js
  // runningHeads, text.js ext.fld "sec")
  CATALOG.defstyle.args.section = OO;
  // house style wave (chat-20261212-8 #3): a right tab with a leader
  CATALOG.defstyle.args.right_tab = { t: "enum", v: ["", "dots", "middots", "line", "dashes", "space", "off"], def: "" };
  // E6 (Chris 2026-11-29): the document's language, Publishing title and
  // bleed per side; overprint by colour; the editions (Export › Editions)
  CATALOG.setup = { kind: "doc", args: { language: { t: "str", max: 20 }, publishing_title: { t: "str", max: 200 },
    greek_checks: { t: "enum", v: ["", "on", "off"], def: "" },
    bleed_top: MMv(-1, 25, -1), bleed_bottom: MMv(-1, 25, -1), bleed_inside: MMv(-1, 25, -1), bleed_outside: MMv(-1, 25, -1) } };
  CATALOG.overprint = { kind: "doc", args: { state: { t: "enum", v: ["", "on", "off"], def: "" }, swatch: { t: "str", max: 300 }, frame: { t: "str", max: 400 }, black: OO } };
  // T6 (chat-20261212-2): the document's hyphenation exceptions
  // (setup.ext.hyx): act add | remove | clear, words as "αυ-το-κί-νη-το"
  // (breaks only there) or a word without "-" (never breaks)
  CATALOG.hyphenation = { kind: "doc", args: { act: { t: "enum", v: ["add", "remove", "clear"], def: "add" }, words: { t: "list", of: { t: "str", max: 64 }, max: 400 } } };
  CATALOG.edition = { kind: "doc", args: { act: { t: "enum", v: ["list", "set", "remove", "export"], def: "list" }, edition: { t: "str", max: 60 },
    kind: { t: "enum", v: ["", "print", "ebook", "epub"], def: "" }, new_name: { t: "str", max: 60 }, skip_empty: OO, skip_contents: OO, skip_pages: { t: "str", max: 200 },
    cover_doc: { t: "str", max: 200 }, back_doc: { t: "str", max: 200 }, epub_layout: { t: "enum", v: ["", "reflowable", "fixed", "pictures"], def: "" }, epub_fonts: OO, epub_page_list: OO, epub_a11y: { t: "str", max: 120 },
    print_bleed: OO, print_marks: OO, print_spreads: OO, pictures: { t: "enum", v: ["", "print", "screen"], def: "" }, isbn_from: { t: "enum", v: ["", "auto", "pb", "hb", "eb"], def: "" },
    out: { t: "str", max: 1030 },
    // LY-JPEG (Chris 2026-12-07): the pictures' JPEG quality and resolution (0 = the kind's own)
    quality: { t: "int", lo: 0, hi: 100, def: -1 }, dpi: { t: "int", lo: 0, hi: 600, def: -1 } } };
  // LY-FOLD (Chris 2026-12-07 «Φάκελοι μαζί με σετ»): the document's
  // folder on Layout's home, and the set of one book it belongs to
  CATALOG.folder = { kind: "doc", args: { to: { t: "str", max: 200 } } };
  // P3 (Chris 2026-12-08 «Ναι, με κάρτα»): the documents go to Files' Trash,
  // only after the owner's Delete on the device (the Assistant asks first)
  CATALOG["delete"] = { kind: "doc", args: {} };
  CATALOG.joinset = { kind: "doc", args: { with: { t: "str", max: 200 } } };
  // Chris 2026-12-08: the set's own name, kept on each of its documents
  // GL-L5-GAPS 1: a story's frames in the order given (chain), or
  // frames out of their chain with an empty story of their own (unlink)
  CATALOG.chain = { kind: "doc", args: { frames: { t: "str", max: 4000, req: 1 } } };
  // GL-L5-BODY / GL-L5-FLOAT: one paragraph of a story by number (or by
  // the words it holds): its style, a new paragraph after it (with a
  // picture or shape anchored in it), its removal (only when it holds no
  // text), a replacement only inside it
  CATALOG.para = { kind: "doc", args: { story: { t: "str", max: 80, req: 1 }, act: { t: "enum", v: ["style", "add", "del", "text"], def: "style" },
    para: { t: "int", lo: 0, hi: 99999, def: 0 }, has: { t: "str", max: 200 }, style: { t: "str", max: 60 }, text: { t: "str", max: 20000 },
    find: { t: "str", max: 2000 }, repl: { t: "str", max: 20000 }, frame: { t: "str", max: 60 } } };
  // GL-L5-GAPS 4: a footnote or endnote after given words of a story;
  // notes: their kind, paragraph style and numbering (setup.ext.fn)
  CATALOG.note = { kind: "doc", args: { story: { t: "str", max: 60, req: 1 }, after_words: { t: "str", max: 200, req: 1 }, text: { t: "str", max: 4000, req: 1 }, n: { t: "int", lo: 1, hi: 500, def: 1 } } };
  CATALOG.notes = { kind: "doc", args: { kind: { t: "enum", v: ["", "foot", "end"], def: "" }, style: { t: "str", max: 60 }, numbering: { t: "enum", v: ["", "doc", "story"], def: "" } } };
  // GL-L5-GAPS 20: the contents from paragraph styles, page numbers from the layout
  CATALOG.contents = { kind: "doc", args: { title_styles: { t: "str", max: 600, req: 1 }, entry_styles: { t: "str", max: 200 }, sep: { t: "str", max: 30 }, page: { t: "int", lo: 0, hi: 9999, def: 0 }, title: { t: "str", max: 120 } } };
  // GL-L5-GAPS 16: a .txt/.md file of the orOS disk (or local:) into a
  // story, one paragraph a line, [Style] and {Character style|text} as
  // the frame command's text; Layout reads the file (proassist.js env.text)
  CATALOG.importtext = { kind: "async", args: { story: { t: "str", max: 80, req: 1 }, path: { t: "str", max: 1024, req: 1 },
    at: { t: "enum", v: ["end", "start", "replace"], def: "end" }, style: { t: "str", max: 60 } } };
  CATALOG.unlink = { kind: "doc", args: { frames: { t: "str", max: 4000, req: 1 } } };
  CATALOG.setname = { kind: "doc", args: { name: { t: "str", max: 120 } } };
  // house style wave (chat-20261212-7 #2, -8 #1, -10): a page's part of
  // the book in a house style document (ext.hsr; auto = from what is on it)
  CATALOG.pagerole = { kind: "doc", args: { pages: { t: "str", max: 200, req: 1 }, role: { t: "enum", v: ["front", "body", "back", "auto"], def: "auto", req: 1 } } };
  var W3 = ["chain", "unlink", "para", "note", "notes", "contents", "importtext", "pagerole", "folder", "joinset", "setname", "delete", "section", "movepages", "duppages", "masterpages", "defmaster", "pagesize", "picture", "placepage", "place", "combine", "framemod", "swatch", "masterfield", "colormode", "addfont", "cancel", "version", "table", "index", "effects", "symbol", "alternate", "link", "comment", "changes", "versions", "barcode", "shape", "charstyle", "setup", "overprint", "edition", "group", "trim", "spine", "hyphenation"];
  var PRO_OPS = ["create", "images", "bleedfill", "thumbs", "defstyle", "styleset", "frame", "retext", "house_pages"].concat(W3);
  var ORDER = ["create"].concat(OPS, ["rename", "images", "bleedfill", "thumbs", "defstyle", "styleset", "frame", "retext", "house_pages"], W3);
  var MAX_PICS = 400;
  var MAX_STEPS = 40;

  // What each command does, for the model (the automation guide's
  // words, a test checks that every op and field is named).
  var GUIDE = "Layout commands (documents are print layouts: books, magazines, brochures; styles and masters by name, e.g. Body text; pages by position, 1 = the first page; null or \"\" leaves a field as it is; " +
    "a change is made at once in the open Layout, there is no Apply step: read it back with read_in_app (pages 12 or 40-48 reads only those pages of a long book; or look at thumbs) before saying it is done; " +
    "a set with several documents (a body, a cover, a spread, an e-book) is listed by app_summary layout, ask which one is meant when two could be; " +
    "at most 40 commands a call, and a text field longer than its limit is refused, never cut (text repl up to 20000 characters, a frame's lines up to their own limit): split long text over several calls; " +
    "a command that changed nothing is named in the result):\n" +
    OPS.map(function (op) { return op + ": " + SH.GUIDE.layout.ops[op] + (op === "pages" ? " (fields: n, at end|before|after with page, or before n / after n)" : ""); }).join("\n") +
    "\nrename: the document's name becomes `title`" +
    "\ndelete: (alone) the targeted documents go to the Trash of orOS Files (restorable there; designs named with several document ids, comma separated, deletes them on one question); the owner is always asked on the device first, with each document's name, pages and last change, and nothing goes without their Delete; dry_run shows what would go" +
    "\nfolder: the document's folder on Layout's home, `to` \"Books/2026\" (a / makes a folder inside, at most 3 levels; \"\" = the top); a set shows in its main document's folder, so move each document of a set (app_summary layout lists folders and sets); edit_in_app designs folder with name works on every document in that folder" +
    "\njoinset: puts the document in the set of one book with another document, `with` its name or id (a body, its cover or spread, its e-book layout; an edition's Book cover, an alternate layout, a Book or the same Publishing title join a set by themselves); documents named \"<book> · <part>\" (or \" - \", \" (\") are one set by themselves; with \"\" the document leaves its set and stands alone (it joins no set by its name or folder)" +
    "\nsetname: the name of the document's set on Layout's home, `name` (\"\" = the book's name again); target every document of the set (app_summary layout lists sets)" +
    "\nfolder, joinset, setname and rename are asked on the owner's device first (a card naming the documents), like delete" +
    "\ncreate: a new document (only as the first command, with designs new): title, w and h the trim in u mm|cm|pt|in|px, n pages, facing (facing pages, default true), " +
    "side right|left (the side of the first page), mm the bleed on every side in mm, or bt bb bi bo for top, bottom, inside and outside (-1 = as mm), slug in mm, " +
    "margins t b i o in mm (-1 = 15; or margins \"t b i o\" as one text, one number = all four), ncol columns, gut the gutter in mm, grid a baseline grid step in pt (0 = none), color rgb|cmyk, icc fogra39 (the print profile for cmyk), " +
    "starter novel|stories|poetry|essay|study|children|photo|cookbook|catalogue|magazine|workbook|zine (a starter book of that kind made for the trim: its styles, masters with page numbers and running heads, title, copyright and contents pages, a sample chapter or spread; n, facing and side are then the starter's; margins given still apply), pair noto|garamond|literata|alegreya|gfs|sans (its type: built-in Noto, EB Garamond + Fira Sans, Literata + Open Sans, Alegreya + Alegreya Sans, GFS Didot + GFS Neohellenic (Didot has no italic or bold: Noto Serif stands in), Fira Sans); " +
    "canon vdg|twelfths|tschichold (margins from the page's proportions: vdg = Van de Graaf, inside and head 1/9 of the width and height, outside and foot twice that; twelfths the same with 1/12, more text; tschichold 2:3:4:6 from 1/9 of the width; with or without a starter; t b i o given still win; also margins \"vdg\"); " +
    "cover true: a cover spread instead, for any trim w × h in mm (one page: back cover · spine · front cover, flaps when flap > 0 mm, bleed mm all round, fold guides at the spine and flaps, the title on the front and the spine): " +
    "the spine = the book's pages (book_pages) / 2 sheets × sheet (the paper's thickness per sheet in mm, e.g. 0.115 for 150 g silk) + 0.5 mm, or paper u70|u80|u90|u100|bulk80|bulk90|c115|c135|c150|silk150 for a typical thickness, or spine in mm as the printer gave it (wins); " +
    "inner true adds page 2, the inside of the cover (inside front · spine · inside back, same guides), for a printed inner cover; place pictures and texts on it with place, frame and picture" +
    "\nimages: one new page per picture, in order: paths (files on the orOS disk inside Claude's folders, as files_list shows them) or folder (every picture in it), " +
    "sort natural (1_A, 2_a … 10, 27) | name | given (paths as listed), fit trim (the picture fills the trim) | bleed (it fills trim and bleed) | margins | proportional (whole picture, no crop), " +
    "at end | before | after page `page`, side any | right | left (a blank page goes first when the first picture would land on the other side); Layout copies the pictures into the document (each kept up to 6000 px a side, 300 ppi up to about 50 cm; keep_full true keeps the original up to 16000 px), the folder is never changed" +
    "\nbleedfill: the full-page pictures on `pages` that stop at the trim get a bleed: mode smart (the texture of paper, wood or cloth carried on) | mirror | stretch; the original picture is kept for undo" +
    "\nthumbs: page pictures (PNG, dpi 36-150) of `pages`, spreads true = facing pages side by side, saved under /internal/Layout/Proofs/ (read them with files_link when that folder is one of Claude's folders), out a folder of Claude's on the orOS disk (e.g. Drive/Books/Proofs; Files at «may change») saves them there too; changes nothing; files are named by position and printed page number, e.g. page-013 (p15).png; at most 60 pictures a command (the result names the pages left over)" +
    "\ndefstyle: makes or changes a style by `name`: kind para (paragraph) | char (character), base the style it is based on, font a family as list_fonts shows it (serif, sans, mono, a family the document or the owner's fonts have, or any Fontsource family by name: Layout adds it to the document), " +
    "size, lead (leading) and track in pt (0 = as it is), align l|c|r|j, sb sa (space before, after) fi (first line indent) li ri (left, right indent) in pt (-1 = as it is), " +
    "bold ital caps under on|off, color (#rrggbb, cmyk(c,m,y,k) in % or a swatch's name such as Black), a nested style: nest_cs a character style for the start of each paragraph up to and including the first nest_to (e.g. \":\" for a speaker; nest_cs none removes it), " +
    "smallcaps on|off (small capitals: lower-case letters drawn as smaller capitals), position sup | sub | normal (superscript, subscript; mostly for character styles, e.g. 1st, H2O), " +
    "grep with grep_cs (paragraph styles: every match of the regular expression grep, flags g and u, gets the character style grep_cs, e.g. grep \"\\\\d+\" grep_cs Numbers; the same grep again replaces its rule, at most 10; grep_clear true removes them all), " +
    "level (paragraph styles: its heading level 1-3 for the contents, the EPUB's headings and the PDF's bookmarks; 0 = not a heading), section on|off (paragraph styles: its paragraphs name the section they open, which a running head's {section} shows on the pages that follow), right_tab dots|middots|line|dashes|space|off (paragraph styles: the last tab of a line is a right tab, so the page number after it ends at the right edge, with dot, middle dot, line or dash leaders, or space for none; contents pages), " +
    "next (paragraph styles: the style the next paragraph gets when Enter is pressed at the end of one in this style, e.g. a heading's next is Body text; none removes it), " +
    "keep on = keep with the next paragraph, brk any|col|page|odd|even (start the paragraph there; any also undoes a start its base style has; it moves the paragraph along its story's chain, to the next column or frame, or the next frame on a new, odd or even page; a story's first paragraph needs none; in a free frame that is not chained there is nowhere to go, so the text from that paragraph on is overset), hyph on|off, " +
    "orphans 1-9 (the fewest lines of a paragraph left at the foot of a column) widows 1-9 (the fewest carried over to the next column), 0 = as it is. " +
    "hyph_lines 0-9 the most lines in a row that end in a hyphen (a style without one allows 2; 0 = no limit). " +
    "A style name in another language than its own (Λεζάντα for Caption) changes that style; the result says so" +
    "\nstyleset: set play makes the styles of a play (lang el|en names): Speaker (character), Cast list heading, Cast list, Act heading (new page), Scene heading, Dialogue (speaker up to \":\" nested), Stage direction, Song; changes no existing style" +
    "\nframe: a new text frame on page `page`: x y w h in mm from the page's top left (-1 = the margins), lines the paragraphs, one per entry (\"[Style name] text\" picks a paragraph style, " +
    "\"{Character style|words}\" a character style; style is the default paragraph style), ncol columns, gut the gutter in mm, ins the inset in mm, va t|m|b vertical alignment (top, middle, bottom), " +
    "fill (a colour: #rrggbb, cmyk(c,m,y,k) in %, or a swatch's name such as Black), opacity 0-100, rot degrees turned around the frame's centre (90 or -90 for a spine's title), clear true = what is on the page goes first (for a picture of a text page retypeset as live text)" +
    "\nretext: the paragraphs of a story (story id, or the frame id of one of its frames, as the document's frames list shows) become `lines` (same marks as frame; style the default)" +
    "\nhouse_pages: the front and back pages of the house style document `house` (or the only one) are added before and after the book, scaled to its trim, their fields " +
    "({title} {subtitle} {author} {isbn} {year} {publisher}) filled from title subtitle author isbn year publisher or the Publishing app's title of that name; " +
    "where both|front|back|none, pad 0|2|4|8|16 adds blank pages before the back pages so the page count is a multiple of pad, keep_side true keeps the first page of the book on its side" +
    "\nsection: page `page` opens a section: start the number it gets (-1 = the count goes on), numstyle 1 | i | I (roman) | a | A (letters), prefix (up to 8 characters, e.g. A-); off true removes the section (page numbers and contents follow)" +
    "\nmovepages: the pages `pages` (e.g. 3-5,9) go, in their order, before page `before` (0 = to the end); movepage page dest (as in Atelier and Slides) moves one page to position dest" +
    "\nduppages: copies of the pages `pages` (with their own copy of the text) go after the last of them" +
    "\nmasterpages: the pages `pages` (all, odd, even or 3-10) get the master `master` by name (\"\" = none)" +
    "\ndefmaster: makes or changes a master by `name`: prefix 1-3 letters, base the master it is based on (its objects show under this one's; none = not based on any)" +
    "\npagesize: the pages `pages` get their own trim w × h in mm (a fold-out, a smaller insert; at least 13 mm); w 0 and h 0 = the document's size again; the PDF, the pictures and the editor follow; when every page ends up the same size, that becomes the document's trim (read_in_app size_mm, trim_mm)" +
    "\ntrim: the document's trim becomes w × h mm (every page without a size of its own; at least 13 mm); the frames, master items and guides keep their place from anchor left | centre | right of the page (centre: the extra width shared on both sides) and v_anchor top | middle | bottom; not for a cover spread (use spine)" +
    "\nspine: a cover spread (made with create cover) gets a new spine: mm (as the printer gave it, wins) or book_pages with paper (or sheet, mm per sheet); the spread grows or shrinks by the difference, " +
    "the back cover stays, the front cover (and its flap) and everything on it moves, what sits on the spine stays centred on it (a spine title as wide as the old spine takes the new width), the fold guides follow, the inner cover page too; " +
    "a picture that runs across the spine (one background for the whole spread) needs background: stretch (the frame grows or shrinks by the difference, the picture fills it again) or crop (the picture is cut at the spine's middle into two frames, each keeps its pixels where they were on its cover, the spine shows more or less of the picture); without it nothing changes and the note names the picture" +
    "\nplacepage: the picture frame `frame` (an id from the frames list) gets page `page` (1 = the first) of the file `path` (a .pdf, .sla or .idml on the orOS disk inside Claude's folders), drawn at 300 ppi and shown whole; read-back says page_of" +
    "\ncombine: parts put together into this document, in the order given (e.g. an eBook: cover, inner cover, body, inner back, back; then export_pdf or export_epub): " +
    "each part is doc:<name> (another Layout document by its name, its pages copied as they are and moved to this trim; doc:<name>#2-3 only those pages) " +
    "or a file in Claude's folders on the orOS disk (as files_list shows it) or local:<root>/…: a picture (one page) or a .pdf, .sla or .idml (every page, or file.pdf#1-2 those pages, drawn at 300 ppi, one picture page each); " +
    "at end | start | before | after page `page`; fit proportional (the whole page or picture, no crop) | trim | bleed | margins for pictures and file pages; at most 40 parts and 200 file pages" +
    "\nplace: the picture file `path` (in Claude's folders on the orOS disk as files_list shows it, or local:<root>/…) as a free picture frame on top of everything on page `page` (1 = the first): " +
    "x y its top-left corner in mm from the page's top-left (-1 = centred; negative down to -(bleed + slug) reaches into the bleed), w h in mm (-1 = from the picture's proportions; both -1 = the width between the margins), " +
    "fit fit (whole picture) | fill (fills the frame) | frame (the frame takes the picture's proportions from w); a logo, a badge or an age mark on a cover; its id is in the frames list (read_in_app), framemod moves it later" +
    "\nchain: frames = text frame ids in reading order (space or comma separated): they become one story's frames in that order (the first frame's story; its other frames follow), so the text runs through them as listed; " +
    "a frame holding the only copy of other text is refused. unlink: frames = text frame ids that leave their chain, each with an empty story of its own; the text flows on in the frames left. " +
    "Frames of one story run in their chain order; frames added without an order run page by page, top to bottom" +
    "\npara: one paragraph of story `story` (a story or text frame id), `para` its number (1 = the first) or `has` words it holds: act style gives it (or every paragraph holding `has`) the paragraph style `style`; " +
    "act add puts a new paragraph after paragraph `para` (0 = at the start) with `style` and `text` (none = an empty paragraph), and `frame` (a picture or shape frame, e.g. one just placed) anchored in it, so it moves with the text, centred by its style; " +
    "act del removes paragraph `para` (or those holding `has`) only when it holds nothing but spaces (no text, note or anchored object); act text changes only that paragraph: find → repl, or text = its whole new text (one look, the first run's)" +
    "\nnote: a footnote (or endnote, see notes) in story `story` (an id from read_in_app stories) right after the words `after_words` (their n-th occurrence, default 1), with the note's text `text` (new lines = paragraphs); its number follows the notes before it; " +
    "notes: kind foot | end, style the notes' paragraph style (auto = the built-in one), numbering doc (through the document) | story (from 1 in each story)" +
    "\ncontents: a contents page from paragraph styles with page numbers from the layout: title_styles «Style:level» comma-separated (levels 1-3, e.g. «Chapter title:1, Section:2»), entry_styles the entries' styles per level (comma-separated, optional), " +
    "sep the text between title and page (default a tab; in a Greek book « | σελ. »), title the heading (default in the document's language: Περιεχόμενα / Contents / Inhalt), page where a new contents frame goes (default 1; an existing contents story is refilled in place); run it again after changes to bring the numbers up to date" +
    "\nimporttext: the text file `path` (.txt or .md on the orOS disk as files_list shows it, or local:<root>/…; up to 2 MB) into story `story` (a story id or a frame of it), one paragraph per line (empty lines skipped), " +
    "a line may start with [Paragraph style] and hold {Character style|text}, as frame text; style the style of untagged lines; at end (default) | start | replace (an empty story is filled); use it for long text instead of a big frame or retext call" +
    "\nframemod: the frames `frame` (ids as the document's frames list shows, comma-separated; text or picture) get x y (mm from the page's top left) w h (mm; -1 = as it is), " +
    "stroke (an outline colour, as fill; on text and picture frames too) or nostroke true, sw the outline width in pt (-1 = as it is), corner rounded corners in mm (-1 = as it is; not on lines, ellipses or paths), ncol columns (0 = as it is), gut the gutter and ins the inset in mm (-1 = as it is), va t|m|b, fill (#rrggbb, cmyk(c,m,y,k) or a swatch's name) or nofill true, opacity 0-100 (-1 = as it is), rot degrees around the frame's centre (0 = upright; -999 or empty = as it is); del true removes them " +
    "(x and y may be negative, into the bleed and slug, down to -(bleed + slug) of that edge, e.g. -3 for a picture to the bleed edge; -1 exactly leaves it as it is; w and h up to the trim plus both bleeds); " +
    "order front|back|forward|backward its place among the frames of its page; page n moves it to page n (1 = the first) at the same x and y " +
    "(a story goes with its last frame; with other frames in its chain the text flows on in them); " +
    "wrap: text of other frames goes around it: none | box (its frame) | ell (an ellipse in the frame) | shape (its outline: a path's curve, a turned box) | alpha (a picture's opaque part, its transparent edges let the text in), wrap_mm the distance in mm (-1 = as it is); " +
    "anchor inline puts the first frame `frame` (a picture or shape) into the text of `anchor_in` (a text frame id or story id) at paragraph `anchor_para` (1 = the first), anchor_at start|end of it: it then sits on the line like a big letter and moves with the text; anchor off frees it where it is (remove_host true also removes the paragraph it leaves behind when that holds nothing but spaces)" +
    "\npagerole: in a house style document, the pages `pages` (e.g. 1-4,9) get role front (front matter) | body (the sample chapter; layout_book puts the book's text there) | back (back matter) | auto (from what is on them: the pages from the first title or page of running text to the last running text are the body, the rest before and after front and back); layout_book and house_pages read the parts each time, so pages can be added, moved or removed in the house style itself; read_in_app shows each page's part" +
    "\nmasterfield: on the master `master` (by name), kind pagenum = the page number | runhead = a running head with `text` ({title} = the document's name, {section} = the title of the section the page is in: the last paragraph up to that page whose style has section on, see defstyle), " +
    "pos bc|bo|bi (bottom centre, outside, inside) | tc|to|ti (top), from_edge the distance from the trim edge in mm (-1 = 10), font and size (pt, 0 = 9) as defstyle; a second call changes it in place; " +
    "hide a page list (e.g. 1-6,23) keeps it off those pages of that master (front matter, picture pages), show puts it back there; remove true takes it off the master; lang el|en names its style" +
    "\ncolormode: the document's colour becomes color cmyk (for print; icc fogra39, Coated FOGRA39, the default) or rgb (screen); swatches keep their values, the print PDF converts pictures and RGB colours to the profile" +
    "\naddfont: a font family into the owner's font collection `collection` (default Claude; list_fonts then shows it) and this document's fonts, so defstyle font can use it: " +
    "source free = a Fontsource family by `family` (e.g. Carlito, as fontsource.org names it; its files are kept on the device for offline use), styles regular|bold|italic|bold italic (or 400, 700, 400i, 700i; default all it has); " +
    "source local = the font file `path` local:<root>/<file>.ttf|.otf in a local folder the owner opened (one file per command: add the bold and italic files too), kept in the owner's fonts" +
    "\nswatch: makes the swatch `name`, or changes it, to `value`: cmyk(c,m,y,k) in % (e.g. cmyk(0,0,0,100) for black ink alone, cmyk(100,0,0,0) cyan) or #rrggbb; " +
    "every colour field (defstyle color, frame and framemod fill, table rule_color and header_fill) then takes its name; text in pure #000000 prints as black ink alone (0/0/0/100) in a CMYK print PDF" +
    "\nversion: keeps a named version `name` of the document as it is before the other commands (the owner compares and restores it in More › Versions; 30 per document, kept on their device); use it before large changes" +
    "\ntable: a table into the story `story` (or the frame `frame` of it): rows one entry per row, cells separated by | (\\n = a new line in a cell), header the first rows that repeat at the top of each new column or page (repeat false = not repeated), " +
    "after_para after that paragraph (1 = the first; 0 = at the end), replace n = the story's n-th table becomes this one, widths relative column widths (e.g. \"2 1 1\"), rule the rule width in pt (0 = none, -1 = 0.5), padding the cell padding in pt (-1 = 4), " +
    "rule_color and header_fill (#rrggbb, cmyk(c,m,y,k) or a swatch's name), style the paragraph style of the cells; rows never split, the owner merges cells in the Story Editor" +
    "\neffects: on the frames `frame` (ids, comma-separated): blend normal|multiply|screen|overlay|darken|lighten; a drop shadow shadow_x shadow_y (offset in pt, -144..144; -145 = as it is) shadow_blur (pt) shadow_opacity (%, 0 = no shadow) shadow_color #rrggbb (none = black); " +
    "an outer glow glow_blur glow_opacity (0 = none) glow_color; soft_edges in pt for pictures (0 = none); -1 or empty leaves a field as it is; the PDF and every export show them" +
    "\nsymbol: a reusable group of objects (a logo, a badge, a series emblem) by `name`: act make = the frames `frame` (ids, comma-separated, one page) become the symbol and its first placement; " +
    "place = a placement on page `page` at x y (mm from the page's top-left corner; -1 = centred) w wide (mm; -1 = its own size); update = the symbol becomes what its placement holding frame `frame` is now and every other placement follows; " +
    "detach = the placement holding `frame` becomes plain objects; rename to new_name; delete = the symbol goes, its placements stay as plain objects, no longer grouped" +
    "\ngroup: act make = the frames `frame` (ids, comma-separated, at least 2, one page) become one group (as Properties › Group; a frame leaves the group it was in); " +
    "act ungroup = the frames `frame` or every frame of group `group` (a group id from read_in_app's groups) are no longer grouped (a symbol's placement becomes plain objects first); read back: each frame's group, the document's groups" +
    "\nalternate: an alternate layout, the same design in another size kept as a document of its own (a book page as a square post, an A5 flyer as an A4 poster): " +
    "mode make (only as the first command, on one document: designs open or named) = a new document called after this one and `name` (e.g. Square post), w × h mm, its pages fitted to the size, text sizes in proportion (scale_text false = they stay), its texts linked to this document's; the commands after it change the new document; " +
    "mode update (on an alternate) = the texts changed in its original and the styles and colours the original gained come in (a text also changed in the alternate is replaced); mode unlink = the alternate becomes a plain document; read_in_app shows alternate_of" +
    "\nindex: the book's index: terms one entry per word or phrase to mark wherever it stands in the text (any case or accents, whole words): \"word\", \"word = Topic\" or \"word = Topic / Sub-topic\"; " +
    "unmark a topic whose marks go (* = every mark); build true makes the index again from the marks (a new last page with two columns titled `title`, default Index, or its Greek word in a Greek book, when the book has none); pages as the pages show them" +
    "\ncancel: alone, stops the commands that keep Layout busy now (what they changed so far stays, with Undo; a run also stops by itself after 60 s without progress)" +
    "\npicture: picture frames by `frame` (ids as the document's frames list shows, comma-separated) or every picture on `pages`: flip none|h|v|hv (mirrored), corner the corner radius in mm (-1 = as it is), fit fit (whole picture) | fill (fills the frame) | frame (the frame takes the picture's proportions, same width); " +
    "colour corrections, kept apart from the file (numbers separated by spaces; empty = as it is; values that change nothing take that correction off; applied in this order): " +
    "levels \"black white gamma [out_black out_white]\" (0-255, gamma 0.1-9.99, e.g. \"12 240 1.1\"), curves \"shadows mids highlights\" (outputs at 64 128 192, e.g. \"56 132 200\"), " +
    "bc \"brightness contrast\" (-150..150, -100..100), balance \"red green blue\" midtones -100..100, hsl \"hue saturation lightness\" (-180..180, -100..100, -100..100), gray on|off (black and white), adjust none takes every correction off; " +
    "half left|right|top|bottom|centre: the picture fills the frame and shows that part of it (an endpaper spread's half on one page): one picture file, nothing cut; " +
    "half front|back|spine for a cover spread's picture: exactly the front cover, the back cover or the spine, never part of the spine with a cover: cover_doc = the Book cover document (its trim, spine and flaps), " +
    "or a spread document with spine = its spine in mm (the panels are (page width - spine) / 2); without cover_doc the only Book cover; the picture may hold the bleed or not; " +
    "path (with frame): the file inside those frames becomes this picture (a file in Claude's folders on the orOS disk as files_list shows it, or local:<root>/…); position, size, fit, crop, corners, flip, colour corrections, effects and a bleed fill (made again from the new file) stay, Undo brings the old file back; keep_full true (images, place, picture path) keeps the file's own pixels instead of 6000 px a side; " +
    "scale_pct the picture's size in % (100 = 72 ppi, as the Properties panel shows it; 24 = 300 ppi; 0 = as it is; it keeps its centre), offset_x offset_y the picture's top-left corner in mm from the frame's top-left (as read back; may be negative), " +
    "or focal_x focal_y (0-100, % of the picture from its left and top: a face, a boat) put in the frame's centre as far as the picture still covers the frame; " +
    "alt the description of the picture for people who can't see it (EPUB and the accessible PDF; with frame), noalt true takes it off, decorative on (no description wanted, read aloud as nothing) | off; read back: scale_percent, offset_x_mm, offset_y_mm, alt, decorative" +
    "\nlink: the words `find` (exact text, cs true = same case, word true = whole words) become a clickable link to `url` (http, https or mailto; empty = the words themselves are the address: www.x.gr or x.gr/y become https://…, an e-mail address mailto:) wherever they stand in the document's text; " +
    "their style and look do not change (PDF and EPUB links; a link is never coloured or underlined by this); remove true takes the link off those words" +
    "\ncomment: the comment pins on the pages (read_in_app lists them under comments with their id, page, place, text, author, resolved and replies): act add puts a new one on page `page` at x, y mm from the page's top left with `text`; " +
    "act reply adds `text` as a reply to the comment `id`; act resolve marks the comment `id` resolved, act reopen opens it again; by = the name shown as the author (Claude when empty); at most 20 comments a page and 20 replies a comment" +
    "\nchanges: the tracked changes (read_in_app lists them per story under tracked_changes, with their paragraph): act accept keeps them (an insertion stays as text, a deletion goes), act reject undoes them; " +
    "story (an id) or frame (a text frame's id) = that story only, neither = every story; from_para and to_para = only the changes in those paragraphs (1 = the first; 0 = all)" +
    "\ncharstyle: the character style `style` goes on every `find` (exact text; cs true = same case, word true = whole words) in the story `story` or the text frame `frame`'s story, or in every story; remove true takes the character style off those words (only `style` when given), " +
    "or with style and no find takes `style` off everywhere; footnote marks and cross-references keep theirs" +
    "\nshape: a new shape on page `page`: kind rect | ellipse | line at x, y with size w, h in mm from the page's top left (a line from x, y by w, h; or any kind from x1, y1 to x2, y2), " +
    "fill and stroke (#rrggbb, cmyk(c,m,y,k) in % or a swatch's name; a rect or ellipse needs fill, stroke or gradient; a line's stroke is black when left out), sw = the outline's width in pt (1 when a stroke is given), corner = rounded corners in mm (rect), opacity 0-100, rot degrees; " +
    "gradient linear | radial from c1 to c2 (colours as fill), ang = a linear gradient's angle in degrees (0 = left to right, 90 = top to bottom), op1 and op2 = each end's opacity 0-100" +
    "\nbarcode: an ISBN barcode (EAN-13, vector, black ink, on white, with \"ISBN …\" above and the digits below, its quiet zones inside) on page `page` at x, y mm from the page's top left (-1: 15 mm from the bottom right corner); " +
    "the ISBN comes from the Publishing title the document is linked to (or has its name), else from isbn; never make one up: with neither nothing is placed; isbn must agree with the linked title's; price_code = 5 digits for the EAN-5 add-on beside it (90000 = no price); " +
    "w (or h) in mm scales it: 100% = 37.29 × 30 mm (55.44 mm wide with price_code), never under 80% (80% = 29.83 × 24 mm, the GS1 minimum scanners read); " +
    "a barcode already on that page is replaced at its place (x, y given = moved): send barcode again for another size, never framemod or group on its parts (it stops being one barcode); " +
    "a magazine: issn (\"1234-5679\", its check digit right) makes the EAN-13 977… with \"ISSN …\" above (the linked title's ISBN is not used), issue = 2 digits for the EAN-2 add-on (the issue number, e.g. 05), variant = the 2-digit price/variant code inside the EAN (default 00)" +
    "\nhyphenation: the document's hyphenation exceptions, for the Greek words the rules cut wrong: act add (words like \"πέμ-πτη\" break only at their -, a word without - never breaks; the same word again replaces it), remove (by word, with or without -), clear (all); at most 400 words of up to 64 letters, Greek only; matched whatever the case and accents; read back as hyph_exceptions; a house style's list goes into the books made from it" +
    "\nsetup: the document's language (language: el, en, de, en-GB, grc …; auto = the linked Publishing title's), publishing_title (the Publishing title's name: the book's ISBNs, people and details come from it; none = no link), " +
    "and the bleed per side in mm (bleed_top, bleed_bottom, bleed_inside, bleed_outside; -1 = as it is; read back as bleed_mm), " +
    "greek_checks on | off (Greek typography checks in preflight and in read-back greek_checks: quotes «» with “” inside, ? for ;, spaces before punctuation, accents in capitals, final -ν, 1.234,50, κ.λπ. π.χ., – —, …, Greek and Latin letters in one word, double spaces; " +
    "checks only, nothing changes by itself: fix each with para act text find/repl; on by default in a Greek document)" +
    "\noverprint: state on | off for the colours swatch (names, comma-separated) or the colours (fill, outline, gradient) of the frames `frame`; the PDF overprints by colour, so every object in that colour does (the note names them); " +
    "white never overprints; black on | off = 100 % black overprints (on by default); read back: swatches[].overprint and print_checks" +
    "\nedition: the document's editions as Export › Editions shows them (read_in_app lists them under editions): act list answers at once; act set changes edition `edition` (its name, or print, ebook, epub for the first of that kind) " +
    "or makes it when no edition has that name (kind print = Print PDF | ebook = E-book PDF | epub = EPUB needed; at most 8): new_name, skip_empty on|off (leave out empty pages), skip_contents on|off (leave out the contents pages), " +
    "skip_pages page positions like 1-2,5 (none = none), cover_doc a document's name or id for an e-book's first page (a Book cover gives its front panel, any other document its first page, fitted to the page; none = none), back_doc the same for an e-book PDF's last page (a Book cover gives its back panel, any other document its last page; none = none), epub_layout reflowable | fixed | pictures, epub_fonts on|off, epub_page_list on|off, epub_a11y who checked the EPUB's accessibility (e.g. Ace by DAISY 1.3, or the owner's name; only then does it claim EPUB Accessibility 1.1 WCAG 2 AA; none = none), " +
    "print_bleed, print_marks, print_spreads on|off, pictures print | screen, quality = JPEG quality 40-100 of its pictures (0 = the kind's own: print 90, e-book 85), dpi = its pictures' resolution 72-600 ppi (0 = pictures' own: print 300, screen 150), isbn_from pb | hb | eb (the Publishing format whose ISBN it carries; auto = the usual one); act remove deletes it; " +
    "act export makes that edition's file on the device (a PDF under /internal/Layout/PDF/, an EPUB under /internal/Layout/EPUB/, with its format's ISBN), out = a folder of Claude's for a copy; " +
    "list and export each go alone, as their own edit_in_app call (read_in_app also lists the editions)" +
    "\nread back (read_in_app): each frame has z_order (1 = the back of its page), group, symbol { name, key }, effects { blend, shadow, glow, soft_edges_pt }, fill, stroke, opacity, rotation, locked, hidden, " +
    "a text frame's vertical_align, inset_mm, gutter_mm, tracked_changes and open_comments; groups and symbols list their frames and placements" +
    "\nversions: the named versions kept on this device (version saves one): act list gives each with its number, name, author and time; act compare gives what changed between version `version` (its number from the list, 1 = the newest, or its name) and the document now: " +
    "pages, words, frames, styles and each paragraph changed; act restore puts version `version` back (the document as it is now is kept as a version first, and Undo on the card brings it back); list and compare change nothing and answer at once; versions goes alone";

  // addfont styles → fonts.js variants
  var STYLE_OF = { regular: "r", "400": "r", bold: "b", "700": "b", italic: "i", "400i": "i", "400 italic": "i", "bold italic": "bi", "700i": "bi", "700 italic": "bi" };
  function fontVars(list) {
    var out = [];
    (list || []).forEach(function (v) { var k = STYLE_OF[String(v).toLowerCase().replace(/\s+/g, " ").trim()]; if (k && out.indexOf(k) < 0) out.push(k); });
    return out;
  }

  // ---------- 1. Checking ----------
  function given(v) { return v !== null && v !== undefined && v !== ""; }
  function wrap(op) { var c = {}; c[op] = CATALOG[op]; return c; }
  // One command → { step } or { err } (English, for the model).
  // LY-ALIAS (Chris 2026-12-07, the book run's section B): the words
  // the guide uses and the other apps' names are taken too, so a
  // command written from the guide never fails on a name. They are real
  // fields of the catalog (the relay checks the same catalog with orOS
  // closed) and become the canonical fields here, before the check.
  function aliasStep(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || typeof raw.op !== "string") return raw;
    var o = Object.assign({}, raw), given2 = function (v) { return v !== null && v !== undefined && v !== ""; };
    // movepage (Atelier's and Slides' name): page → dest, or pages → before
    if (o.op === "movepage") {
      o.op = "movepages";
      if (given2(o.page) && !given2(o.pages)) o.pages = String(o.page);
      if (given2(o.dest) && !given2(o.before)) o.before = +o.dest > +o.page ? +o.dest + 1 : +o.dest;
      // a page or dest out of range stays, so the check refuses it as
      // the relay does (GATE-PL11), never dropped silently
      var okPg = function (v) { var n = +v; return !given2(v) || (isFinite(n) && n % 1 === 0 && n >= 1 && n <= 9999); };
      if (okPg(o.page)) delete o.page;
      if (okPg(o.dest)) delete o.dest;
    }
    // create margins "t b i o" (one number = all four, two = t/b and i/o, as CSS)
    if (o.op === "create" && typeof o.margins === "string" && /^\s*(canon\s+)?(vdg|twelfths|tschichold)\s*$/i.test(o.margins)) {
      if (!given2(o.canon)) o.canon = o.margins.trim().split(/\s+/).pop().toLowerCase();
      delete o.margins;
    }
    if (o.op === "create" && given2(o.margins)) {
      var mv = o.margins, nums;
      if (mv && typeof mv === "object" && !Array.isArray(mv)) nums = [mv.t, mv.b, mv.i, mv.o];
      else nums = (Array.isArray(mv) ? mv : String(mv).trim().split(/[\s,;]+/)).map(Number);
      if (nums.length === 1) nums = [nums[0], nums[0], nums[0], nums[0]];
      else if (nums.length === 2) nums = [nums[0], nums[0], nums[1], nums[1]];
      if (nums.length === 4 && nums.every(function (n) { return typeof n === "number" && isFinite(n); })) {
        ["t", "b", "i", "o"].forEach(function (k, i) { if (!given2(o[k])) o[k] = nums[i]; });
        delete o.margins;
      } else o.margins = "bad";
    }
    // pages, images, combine: before / after N = at before|after, page N
    var posN = function (v) { return typeof v === "number" && isFinite(v) && v >= 1 && v <= 9999; };   // out of range stays, so the check refuses it as the relay does (GATE-PL11)
    var noneBad = [o.before, o.after].every(function (v) { return v === undefined || v === null || posN(v); });   // one out of range is never dropped with the other
    if ((o.op === "pages" || o.op === "images" || o.op === "combine") && (posN(o.before) || posN(o.after)) && noneBad && (o.at === undefined || o.at === null)) {
      var w = posN(o.before) ? "before" : "after";
      o.at = w;
      if (!given2(o.page)) o.page = +o[w];
      var w2 = w === "before" ? "after" : "before";
      delete o[w];
      if (posN(o[w2]) || o[w2] === null || o[w2] === undefined) delete o[w2];   // an out-of-range other one stays, so it is refused (GATE-PL11)
    }
    return o;
  }
  function checkStep(raw0) {
    var raw = aliasStep(raw0);
    if (raw && raw.op === "create" && raw.margins === "bad") return { err: "margins is \"t b i o\" in mm (four numbers, or one for all four), or give t, b, i and o" };
    if (!raw || typeof raw !== "object" || typeof raw.op !== "string") return { err: "a command needs op" };
    var def = Object.prototype.hasOwnProperty.call(CATALOG, raw.op) ? CATALOG[raw.op] : null;
    if (!def) return { err: "unknown command " + JSON.stringify(String(raw.op).slice(0, 40)) + " (use " + ORDER.join(", ") + ")" };
    var bad = [];
    Object.keys(raw).forEach(function (k) {
      if (k === "op" || raw[k] === null || raw[k] === undefined) return;
      var spec = def.args[k];
      if (!spec) { bad.push(k + " is not a field of " + raw.op); return; }
      // GL-L5-GAPS 12: a text longer than its field is refused, never cut
      if (spec.t === "str" && typeof raw[k] === "string" && raw[k].length > (spec.max || 500)) { bad.push(k + " is " + raw[k].length + " characters, at most " + (spec.max || 500) + " (nothing was changed; split it)"); return; }
      if (spec.t === "list" && spec.of && spec.of.t === "str" && Array.isArray(raw[k])) {
        var longI = raw[k].findIndex(function (x) { return typeof x === "string" && x.length > (spec.of.max || 500); });
        if (longI >= 0) { bad.push(k + " entry " + (longI + 1) + " is " + raw[k][longI].length + " characters, at most " + (spec.of.max || 500) + " (nothing was changed; split it)"); return; }
        if (spec.max && raw[k].length > spec.max) { bad.push(k + " has " + raw[k].length + " entries, at most " + spec.max + " (nothing was changed)"); return; }
      }
      var v = R.arg(spec, raw[k]);
      // Z1 (Chris 2026-11-30): a field's own default is always allowed,
      // also when it lies outside lo..hi ("as it is" sentinels such as
      // offset_x -9999). The Assistant checks the commands and hands the
      // checked list to Layout, which checks it again: check(steps) of a
      // checked list must pass, or every picture command was "bad".
      var isDef = !spec.req && spec.def !== undefined && raw[k] === spec.def;
      if (v === undefined || (spec.t === "enum" && spec.v.indexOf(raw[k]) < 0) ||
          ((spec.t === "num" || spec.t === "int") && !isDef && (raw[k] < spec.lo || raw[k] > spec.hi))) {
        bad.push(k + " " + JSON.stringify(raw[k]).slice(0, 60) + " is not allowed");
      }
    });
    Object.keys(def.args).forEach(function (k) { if (def.args[k].req && !given(raw[k])) bad.push(k + " is missing"); });
    if (typeof raw.pages === "string" && !S.pageTest(raw.pages)) bad.push("pages " + JSON.stringify(raw.pages) + " is not a page list");
    // an optional list left out is an empty list (recipes/core.js arg
    // refuses a missing list: images with a folder and no paths)
    var full = Object.assign({}, raw);
    // Z1: a field at its default is left out, so normStep gives the
    // default back (R.arg would clamp -9999 into lo..hi)
    Object.keys(def.args).forEach(function (k) { if (!def.args[k].req && def.args[k].def !== undefined && full[k] === def.args[k].def) delete full[k]; });
    Object.keys(def.args).forEach(function (k) { if (def.args[k].t === "list" && !def.args[k].req && !given(full[k])) full[k] = []; });
    var st = bad.length ? null : R.normStep(full, wrap(raw.op));
    if (!st) return { err: raw.op + ": " + (bad.join("; ") || "not valid") };
    return { step: st };
  }
  // Z2 (Chris 2026-11-30): what a reason code of Layout's report means,
  // in plain words, for the answer to Claude and change_history
  var WHY = {
    bad: "the command list did not pass Layout's check",
    busy: "Layout is still running earlier commands",
    gone: "none of the documents is on this device (closed, deleted or not synced yet)",
    outside: "path not allowed: the file is not inside Claude's folders",
    noFolders: "Claude has no folders on this orOS yet (claude_folders_request)",
    unreadable: "file not found in Claude's folders on this device, or it could not be read",
    undecodable: "the file is not a picture this browser can open",
    tooBig: "the file is larger than 80 MB",
    empty: "the folder has no pictures",
    noPicture: "the picture could not be loaded",
    encode: "the picture could not be written",
    noDisk: "the orOS disk is not ready",
    noBridge: "paths starting with local: are no longer offered; use the orOS Drive folder under /internal/Drive",
    notThere: "there is no such file or folder there",
    notFile: "that is a folder, not a file",
    notFolder: "that is a file, not a folder",
    badPath: "that is not a usable path",
    notAllowedRoot: "that path is not inside a folder the owner opened for Claude",
    timeout: "a file did not answer in time",
    cancelled: "the commands were stopped",
    skipped: "every command was skipped (the notes say why)",
    error: "an unexpected error"
  };
  function why(code) { return WHY[code] || String(code || "error"); }
  // "command 2 picture: file not found …: Claude/a.jpg"
  function failNote(i, op, code, path) {
    return "command " + (i + 1) + " " + String(op || "") + ": " + why(code) + (path ? ": " + String(path).slice(0, 200) : "");
  }
  // A command list → { ok, steps } | { ok: false, err }
  function check(list) {
    if (!Array.isArray(list) || !list.length) return { ok: false, err: "steps is empty" };
    if (list.length > MAX_STEPS) return { ok: false, err: "at most " + MAX_STEPS + " commands" };
    var steps = [], errs = [];
    list.forEach(function (raw, i) {
      var r = checkStep(raw);
      if (r.err) errs.push("command " + (i + 1) + " " + r.err);
      else steps.push(r.step);
    });
    if (errs.length) return { ok: false, err: errs.slice(0, 6).join(". ") };
    if (steps.some(function (st, i) { return st.op === "create" && i > 0; })) return { ok: false, err: "create can only be the first command" };
    if (steps.some(function (st, i) { return isAltMake(st) && i > 0; })) return { ok: false, err: "alternate mode make can only be the first command" };
    if (steps.some(function (st) { return isAltMake(st) && (!st.name || !(st.w >= 13) || !(st.h >= 13)); })) return { ok: false, err: "alternate mode make needs name and w and h in mm (at least 13)" };
    if (steps.length > 1 && steps.some(function (st) { return st.op === "cancel"; })) return { ok: false, err: "cancel goes alone" };
    if (steps.length > 1 && steps.some(function (st) { return st.op === "versions"; })) return { ok: false, err: "versions goes alone" };
    if (steps.length > 1 && steps.some(function (st) { return st.op === "delete"; })) return { ok: false, err: "delete goes alone (send it as its own edit_in_app call)" };
    if (steps.some(function (st) { return st.op === "versions" && st.act !== "list" && !st.version; })) return { ok: false, err: "versions compare and restore need version (its number from act list, 1 = the newest, or its name)" };
    if (steps.some(function (st) { return st.op === "comment" && st.act !== "add" && !/^c[a-z0-9]{4,16}$/.test(String(st.id || "")); })) return { ok: false, err: "comment reply, resolve and reopen need id (a comment's id from read_in_app)" };
    if (steps.some(function (st) { return st.op === "comment" && (st.act === "add" || st.act === "reply") && !String(st.text || "").trim(); })) return { ok: false, err: "comment add and reply need text" };
    if (steps.some(function (st) { return st.op === "barcode" && st.price_code && !/^\d{5}$/.test(st.price_code); })) return { ok: false, err: "barcode: price_code is 5 digits (EAN-5, e.g. 90000 = no price)" };
    if (steps.some(function (st) { return st.op === "barcode" && st.issn && !PRO.issnOk(st.issn); })) return { ok: false, err: "barcode: issn is not a valid ISSN (8 digits like 1234-5679, its check digit right)" };
    if (steps.some(function (st) { return st.op === "barcode" && ((st.issue && !/^\d{2}$/.test(st.issue)) || (st.variant && !/^\d{2}$/.test(st.variant))); })) return { ok: false, err: "barcode: issue and variant are 2 digits (e.g. issue 05, variant 00)" };
    if (steps.some(function (st) { return st.op === "barcode" && st.issue && !st.issn; })) return { ok: false, err: "barcode: issue goes with issn (a magazine); a book's add-on is price_code" };
    if (steps.some(function (st) { return st.op === "barcode" && st.isbn && !PRO.isbnOk(st.isbn); })) return { ok: false, err: "barcode: isbn is not a valid ISBN (13 digits starting 978 or 979, or an ISBN-10, with its check digit right; hyphens allowed)" };
    var bcSmall = steps.filter(function (st) { return st.op === "barcode" && ((st.w > 0 && st.w < PRO.BC_MIN * PRO.barcodeW(st.issn ? st.issue : st.price_code) - 0.005) || (st.h > 0 && st.h < PRO.BC_MIN * 30 - 0.005)); })[0];
    if (bcSmall) return { ok: false, err: "barcode: at least 80% of its size: w " + (Math.ceil(PRO.BC_MIN * PRO.barcodeW(bcSmall.issn ? bcSmall.issue : bcSmall.price_code) * 10) / 10) + " mm and h 24 mm or more (quiet zones included)" };
    // E6
    var lgBad = steps.filter(function (st) { return st.op === "setup" && st.language && st.language !== "auto" && !/^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|\d{3}))?$/.test(st.language); })[0];
    if (lgBad) return { ok: false, err: "setup: language is a language code such as el, en, de, en-GB or grc (auto = the Publishing title's)" };
    if (steps.some(function (st) { return st.op === "setup" && !st.language && !st.publishing_title && !st.greek_checks && !(st.bleed_top >= 0 || st.bleed_bottom >= 0 || st.bleed_inside >= 0 || st.bleed_outside >= 0); })) return { ok: false, err: "setup needs language, publishing_title, greek_checks or a bleed side" };
    if (steps.some(function (st) { return st.op === "overprint" && (st.swatch || st.frame) && !st.state; })) return { ok: false, err: "overprint needs state on or off for swatch or frame" };
    if (steps.some(function (st) { return st.op === "hyphenation" && st.act !== "clear" && !(st.words && st.words.length); })) return { ok: false, err: "hyphenation add and remove need words (e.g. [\"αυ-το-κί-νη-το\"], or a word without - that never breaks)" };
    if (steps.some(function (st) { return st.op === "overprint" && !st.swatch && !st.frame && !st.black; })) return { ok: false, err: "overprint needs swatch (colour names), frame (ids) or black on|off" };
    if (steps.some(function (st) { return st.op === "edition" && st.act !== "list" && !st.edition; })) return { ok: false, err: "edition set, remove and export need edition (its name, or print, ebook, epub)" };
    if (steps.some(function (st) { return st.op === "edition" && st.skip_pages && st.skip_pages !== "none" && !/^\d{1,5}(-\d{1,5})?(,\d{1,5}(-\d{1,5})?)*$/.test(String(st.skip_pages).replace(/\s+/g, "")); })) return { ok: false, err: "edition: skip_pages are page positions like 1-2,5 (none = no pages left out)" };
    if (steps.length > 1 && steps.some(function (st) { return st.op === "edition" && (st.act === "export" || st.act === "list"); })) return { ok: false, err: "edition export and list each go alone: send them as their own edit_in_app call, the other commands in another (read_in_app also lists the editions)" };
    if (steps.some(function (st) { return st.op === "edition" && st.out && st.act !== "export"; })) return { ok: false, err: "edition: out is for act export" };
    if (steps.some(function (st) { return st.op === "edition" && st.out && !/^local:/i.test(String(st.out).trim()) && !PRO.normPath(st.out); })) return { ok: false, err: "edition: out is a folder of Claude's on the orOS disk (/internal/… or as files_list shows it) or local:<root>/<folder>" };
    if (steps.some(function (st) { return st.op === "charstyle" && !st.find && !(st.remove && st.style); })) return { ok: false, err: "charstyle needs find (the words), or remove true with style (take that style off everywhere)" };
    if (steps.some(function (st) { return st.op === "charstyle" && st.find && !st.remove && !st.style; })) return { ok: false, err: "charstyle needs style (a character style's name) for the words find" };
    var grepBad = steps.filter(function (st) { return st.op === "defstyle" && st.grep && (st.kind === "char" || !st.grep_cs || !grepOk(st.grep)); })[0];
    if (grepBad) return { ok: false, err: "defstyle grep: a paragraph style's rule needs grep_cs (a character style) and a regular expression that works with flags g and u and never matches nothing: " + String(grepBad.grep).slice(0, 80) };
    if (steps.some(function (st) { return st.op === "defstyle" && st.kind === "char" && (st.next || st.grep_clear); })) return { ok: false, err: "defstyle next and grep are for paragraph styles (kind para)" };
    var shp = steps.filter(function (st) { return st.op === "shape"; });
    if (shp.some(function (st) { return st.kind !== "line" && !st.fill && !st.stroke && !st.gradient; })) return { ok: false, err: "shape: a rect or ellipse needs fill, stroke or gradient" };
    if (shp.some(function (st) { return st.gradient && (!st.c1 || !st.c2); })) return { ok: false, err: "shape: gradient needs c1 and c2 (its two colours)" };
    if (shp.some(function (st) { return st.gradient && st.kind === "line"; })) return { ok: false, err: "shape: a line has no gradient (give it stroke)" };
    if (shp.some(function (st) { var two = st.x1 > -999 && st.y1 > -999 && st.x2 > -999 && st.y2 > -999; return !two && !(st.x >= 0 && st.y >= 0 && (st.kind === "line" ? (st.w || st.h) : st.w > 0 && st.h > 0)); })) return { ok: false, err: "shape: give x y w h in mm (a line: w and h are how far it goes, one may be 0) or x1 y1 x2 y2" };
    if (steps.some(function (st) { return st.op === "changes" && st.to_para && st.to_para < st.from_para; })) return { ok: false, err: "changes: to_para is a paragraph after from_para" };
    if (steps.some(function (st) { return st.op === "masterfield" && ((st.hide && !S.pageTest(st.hide)) || (st.show && !S.pageTest(st.show))); })) return { ok: false, err: "masterfield: hide and show are page lists such as 1-6,23" };
    var bad = steps.filter(function (st) { return st.op === "images" && !(st.paths && st.paths.length) && !st.folder; });
    if (bad.length) return { ok: false, err: "images needs paths or folder" };
    if (steps.some(function (st) { return st.op === "images" && (st.paths || []).some(function (p) { return !/^local:/i.test(String(p).trim()) && !PRO.normPath(p); }); })) return { ok: false, err: "images: every path is a file on the orOS disk (/internal/… or as files_list shows it)" };
    if (steps.some(function (st) { return st.op === "placepage" && !/^local:/i.test(String(st.path).trim()) && !PRO.normPath(st.path); })) return { ok: false, err: "placepage: path is a file on the orOS disk (/internal/… or as files_list shows it)" };
    if (steps.some(function (st) { return st.op === "placepage" && !/\.(pdf|sla|sla\.gz|idml)$/i.test(String(st.path).trim()); })) return { ok: false, err: "placepage: path is a .pdf, .sla (or .sla.gz) or .idml file (an Affinity .af page: export it as a PDF first)" };
    var badPart = null;
    steps.forEach(function (st) {
      if (st.op !== "combine" || badPart) return;
      (st.parts || []).forEach(function (s) {
        var cp = PRO.combinePart(s);
        if (badPart || cp.doc) return;
        if (!cp.path || (!/^local:/i.test(cp.path) && !PRO.normPath(cp.path))) badPart = "combine: each part is doc:<name> or a file on the orOS disk (as files_list shows it) or local:<root>/…: " + String(s).slice(0, 120);
        else if (!PRO.PIC.test(cp.path) && !/\.(pdf|sla|sla\.gz|idml)$/i.test(cp.path)) badPart = "combine: a file part is a picture or a .pdf, .sla or .idml: " + String(s).slice(0, 120);
      });
    });
    if (badPart) return { ok: false, err: badPart };
    if (steps.some(function (st) { return st.op === "place" && !/^local:/i.test(String(st.path).trim()) && !PRO.normPath(st.path); })) return { ok: false, err: "place: path is a file on the orOS disk (/internal/… or as files_list shows it) or local:<root>/…" };
    if (steps.some(function (st) { return st.op === "importtext" && !/^local:/i.test(String(st.path).trim()) && !PRO.normPath(st.path); })) return { ok: false, err: "importtext: path is a file on the orOS disk (as files_list shows it) or local:<root>/…" };
    if (steps.some(function (st) { return st.op === "importtext" && !/\.(txt|md|markdown|text)$/i.test(String(st.path).trim()); })) return { ok: false, err: "importtext: path is a .txt or .md file" };
    if (steps.some(function (st) { return st.op === "place" && !PRO.PIC.test(String(st.path).trim()); })) return { ok: false, err: "place: path is a picture file (.jpg, .jfif, .png, .webp, .gif, .tif or the other kinds images takes; another kind: make a .jpg copy first with files_write from)" };
    // E5: a focal point or an offset, not both; alt is one picture's
    var picBad = "";
    steps.forEach(function (st) {
      if (st.op !== "picture" || picBad) return;
      var fx = st.focal_x >= 0, fy = st.focal_y >= 0, off = st.offset_x > -9999 || st.offset_y > -9999;
      if (fx !== fy) picBad = "picture: give focal_x and focal_y together (0-100 % of the picture from its left and top)";
      else if (fx && off) picBad = "picture: a focal point or offset_x/offset_y, not both";
      else if ((fx || off || st.scale_pct > 0) && (st.fit || st.half)) picBad = "picture: scale_pct, offset and focal place the picture themselves; leave fit and half out";
      else if (st.alt && st.noalt) picBad = "picture: alt or noalt, not both";
      else if (st.alt && st.decorative === "on") picBad = "picture: a decorative picture has no alt";
      else if ((st.alt || st.noalt) && !st.frame) picBad = "picture: alt needs frame (the description belongs to one picture)";
    });
    if (picBad) return { ok: false, err: picBad };
    if (steps.some(function (st) { return st.op === "picture" && st.path && !st.frame; })) return { ok: false, err: "picture with path needs frame (the ids of the picture frames whose file it replaces)" };
    if (steps.some(function (st) { return st.op === "picture" && st.path && !/^local:/i.test(String(st.path).trim()) && !PRO.normPath(st.path); })) return { ok: false, err: "picture: path is a file on the orOS disk (/internal/… or as files_list shows it) or local:<root>/…" };
    if (steps.some(function (st) { return st.op === "picture" && st.path && !PRO.PIC.test(String(st.path).trim()); })) return { ok: false, err: "picture: path is a picture file (.jpg, .jfif, .png, .webp, .gif, .tif or the other kinds images takes; another kind: make a .jpg copy first with files_write from)" };
    if (steps.some(function (st) { return st.op === "spine" && !(st.mm >= 0) && !(st.book_pages > 0); })) return { ok: false, err: "spine needs mm (the spine's width in mm) or book_pages (with paper or sheet)" };
    if (steps.some(function (st) { return st.op === "spine" && st.mm < 0 && st.book_pages > 0 && !st.paper && !(st.sheet > 0); })) return { ok: false, err: "spine with book_pages needs paper (e.g. silk150) or sheet (mm per sheet)" };
    var gb = steps.filter(function (st) { return st.op === "group"; }).map(function (st) {
      var n = String(st.frame || "").split(/[\s,]+/).filter(Boolean).length;
      if (st.act === "make" && st.group) return "group make takes frame ids, not group";
      if (st.act === "make" && n < 2) return "group make needs frame with at least 2 frame ids (comma-separated)";
      if (st.act === "ungroup" && !n && !st.group) return "group ungroup needs frame (frame ids) or group (a group id from read_in_app)";
      return "";
    }).filter(Boolean)[0];
    if (gb) return { ok: false, err: gb };
    if (steps.some(function (st) { return st.op === "retext" && !st.frame && !st.story; })) return { ok: false, err: "retext needs frame or story" };
    if (steps.some(function (st) { return st.op === "table" && !st.frame && !st.story; })) return { ok: false, err: "table needs frame or story" };
    if (steps.some(function (st) { return st.op === "addfont" && st.source === "free" && !st.family; })) return { ok: false, err: "addfont source free needs family (a Fontsource family name, e.g. Carlito)" };
    if (steps.some(function (st) { return st.op === "addfont" && st.source === "local" && !/^local:.+\.(ttf|otf|ttc|otc|woff2?)$/i.test(String(st.path || "").trim()); })) return { ok: false, err: "addfont source local needs path local:<root>/<file>.ttf (or .otf), a file in a local folder the owner opened for Claude" };
    if (steps.some(function (st) { return st.op === "addfont" && (st.styles || []).some(function (v) { return !STYLE_OF[String(v).toLowerCase().replace(/\s+/g, " ").trim()]; }); })) return { ok: false, err: "addfont styles: regular, bold, italic, bold italic (or 400, 700, 400i, 700i)" };
    return { ok: true, steps: steps };
  }

  // a GREP style's rule (LY-W5a: compiles with g u, never matches "")
  function grepOk(re) {
    try { var rx = new RegExp(re, "gu"); return !rx.test("") && !new RegExp(re, "u").test(""); } catch (e) { return false; }
  }
  // charstyle (E4): the character style `style` on every `find` (cs:
  // same case, word: whole words) in a story (story, a frame's) or all;
  // remove: the words lose their character style (only `style` when
  // given), or without find every run loses `style` → runs changed
  function applyCharStyle(doc, st, env, now) {
    var cs = st.style ? PRO.styleNamed(doc.cstyles, st.style) : null;
    if (st.style && !cs) { if (env.notes && env.notes.indexOf("noStyle") < 0) env.notes.push("noStyle"); return 0; }
    var sid = st.story || "";
    if (!sid && st.frame) { var fr = M.find(doc.items, st.frame); if (!fr || fr.t !== "text") return 0; sid = fr.story; }
    var rx = null;
    if (st.find) {
      var esc = String(st.find).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (st.word) esc = "(?<![\\p{L}\\p{N}_])" + esc + "(?![\\p{L}\\p{N}_])";
      rx = new RegExp(esc, "gu" + (st.cs ? "" : "i"));
    }
    var n = 0;
    (doc.stories || []).forEach(function (story) {
      if (sid && story.id !== sid) return;
      var k = 0;
      (story.paras || []).forEach(function (p) {
        var runs = p.runs || [], out = [];
        if (!rx) {
          runs.forEach(function (r) { if (r.cs === cs.id) { var c = JSON.parse(JSON.stringify(r)); delete c.cs; out.push(c); k++; } else out.push(r); });
          if (k) p.runs = out;
          return;
        }
        var i = 0;
        while (i < runs.length) {
          if (typeof runs[i].t !== "string") { out.push(runs[i]); i++; continue; }
          var j = i, txt = "", starts = [];
          while (j < runs.length && typeof runs[j].t === "string") { starts.push(txt.length); txt += runs[j].t; j++; }
          var hits = [], m;
          rx.lastIndex = 0;
          while ((m = rx.exec(txt))) { if (!m[0].length) { rx.lastIndex++; continue; } hits.push([m.index, m.index + m[0].length]); }
          for (var q = i; q < j; q++) {
            var r = runs[q], rs = starts[q - i], re = rs + r.t.length, cuts = [rs, re];
            var keep = r.ext && (r.ext.fn || r.ext.xr || r.ext.del);
            hits.forEach(function (h) { if (h[0] > rs && h[0] < re) cuts.push(h[0]); if (h[1] > rs && h[1] < re) cuts.push(h[1]); });
            cuts = cuts.filter(function (v, x, a) { return a.indexOf(v) === x; }).sort(function (a, b) { return a - b; });
            for (var c = 0; c + 1 < cuts.length; c++) {
              var x0 = cuts[c], x1 = cuts[c + 1], hit = hits.some(function (h) { return x0 >= h[0] && x1 <= h[1]; });
              var piece = JSON.parse(JSON.stringify(r));
              piece.t = r.t.slice(x0 - rs, x1 - rs);
              if (hit && !keep) {
                var was = piece.cs || "";
                if (st.remove) { if (!cs || piece.cs === cs.id) delete piece.cs; }
                else piece.cs = cs.id;
                if ((piece.cs || "") !== was) k++;
              }
              if (piece.t.length) out.push(piece);
            }
          }
          i = j;
        }
        if (JSON.stringify(out) !== JSON.stringify(runs)) p.runs = out;
      });
      if (k) { story.h = [story.m].concat(story.h || []).slice(0, 20); M.touch(story, now); n += k; }
    });
    if (n) doc.m = Math.max(now, (doc.m || 0) + 1);
    return n;
  }
  // Publishing's titles (read only, for barcode's ISBN) where the
  // Assistant and Layout run; null in Node
  function pubData() {
    if (node || !root.localStorage) return null;
    try { return JSON.parse(root.localStorage.getItem("oros-publish-data") || "null"); } catch (e) { return null; }
  }
  // ---------- 2. Applying ----------
  function apply(doc, st, env) {
    env = env || {};
    var now = env.now || Date.now();
    if (!doc.tombs) doc.tombs = {};
    // LY-TRIM2: a document whose pages all have the same own size
    // (made before Z5) takes it as its trim with the next change
    if (st.op !== "create" && st.op !== "thumbs" && st.op !== "cancel" && st.op !== "version" && !(st.op === "edition" && (st.act === "list" || st.act === "export")) && st.op !== "versions" && PRO && PRO.settleSizes) PRO.settleSizes(doc, now);
    // LY-FOLD: folder and set (outprof.js keeps the rules)
    if (st.op === "folder" || st.op === "joinset" || st.op === "setname") {
      var OF = node ? require("./outprof.js") : root.LY_OUT, x0 = JSON.stringify(doc.setup.ext || null);
      if (st.op === "folder") OF.setFolder(doc.setup, st.to || "");
      else if (st.op === "setname") OF.setName(doc.setup, st.name || "");
      else if (!st.with) { OF.setSet(doc.setup, "-"); OF.setName(doc.setup, ""); }
      else {
        var wq = norm(st.with), live = (env.docs || []).filter(function (d) { return d && d.id !== doc.id && !d.del && d.setup; });
        var w = live.filter(function (d) { return d.id === String(st.with).trim(); })[0] || live.filter(function (d) { return norm(d.name) === wq; })[0];
        if (!w) { zNote(env, "joinset: no other document is called " + JSON.stringify(String(st.with).slice(0, 80)) + " (app_summary layout lists them)"); return 0; }
        var wx = OF.info(w);
        OF.setSet(doc.setup, wx.s || w.id);
        OF.setFolder(doc.setup, OF.folderOf(live.filter(function (d) { return d.id === (wx.s || w.id); })[0] || w));
      }
      if (JSON.stringify(doc.setup.ext || null) === x0) return 0;
      doc.m = Math.max(now, (doc.m || 0) + 1);
      return 1;
    }
    if (st.op === "rename") {
      if (doc.name === st.title) return 0;
      doc.name = st.title;
      doc.m = Math.max(now, (doc.m || 0) + 1);
      return 1;
    }
    if (st.op === "create" || st.op === "thumbs" || st.op === "cancel" || st.op === "version" || st.op === "delete") return 0;   // P3: delete is done by assist.js
    if (st.op === "images") {
      // env.pics: the pictures Layout read and stored, in order
      if (!env.pics) return (st.paths && st.paths.length) || 1;
      var r = PRO.placePictures(doc, env.pics, st, now, env.idf);
      if (r.blank && env.notes && env.notes.indexOf("blankFirst") < 0) env.notes.push("blankFirst");
      return r.items.length;
    }
    if (st.op === "bleedfill") {
      var list = PRO.bleedTargets(doc, S.pageTest(st.pages));
      if (!env.fills) return list.length;
      var k = 0;
      list.forEach(function (it) { var f = env.fills[it.id]; if (f) k += PRO.applyFill(doc, it, f, now); });
      return k;
    }
    if (st.op === "defstyle") return PRO.defStyle(doc, st, now, env.idf, env);
    // addfont: Layout found the family before the run (env.font); the
    // document lists it, so its styles can use it
    if (st.op === "addfont") return env.font ? PRO.listFont(doc, env.font) : env.prepared ? 0 : 1;
    if (st.op === "styleset") return PRO.playStyles(doc, st.lang, now);
    if (st.op === "frame") return PRO.addFrame(doc, st, now, env.idf) ? 1 : 0;
    if (st.op === "retext") return PRO.setStory(doc, st, now);
    if (st.op === "table") return PRO.addTable(doc, st, now);
    if (st.op === "swatch") return PRO.setSwatch(doc, st, now);
    if (st.op === "comment") return PRO.setComment(doc, st, now, env.notes, env.idf);
    if (st.op === "charstyle") return applyCharStyle(doc, st, env, now);
    if (st.op === "setup") return PRO.setSetup(doc, st, now, env.pub !== undefined ? env.pub : pubData(), env.notes);
    if (st.op === "overprint") return PRO.setOverprint(doc, st, now, env.notes);
    if (st.op === "hyphenation") return PRO.setHyphenation(doc, st, now, env.notes);
    if (st.op === "edition") {
      if (st.act === "list" || st.act === "export") return 0;   // list: answered at once; export: Layout makes the file (proassist.js)
      return PRO.setEdition(doc, st, now, { docs: env.docs, pub: env.pub !== undefined ? env.pub : pubData() }, env.notes);
    }
    if (st.op === "shape") { var shp = PRO.addShape(doc, st, now, env.idf); if (!shp && env.notes && env.notes.indexOf("noPage") < 0) env.notes.push("noPage"); return shp ? 1 : 0; }
    if (st.op === "barcode") {
      var bc = PRO.placeBarcode(doc, st, now, { pub: env.pub !== undefined ? env.pub : pubData() }, env.idf);
      if (bc.note && env.notes && env.notes.indexOf(bc.note) < 0) env.notes.push(bc.note);
      return bc.n;
    }
    if (st.op === "changes") return PRO.settleChanges(doc, st, now);
    // versions: list and compare change nothing; restore with the
    // version Layout read (env.vdoc, assist.js; false = not found),
    // 1 before Layout reads it
    if (st.op === "versions") return st.act !== "restore" ? 0 : env.vdoc ? PRO.restoreInto(doc, env.vdoc, now) : env.vdoc === false ? 0 : 1;
    if (st.op === "index") return applyIndex(doc, st, env, now);
    if (st.op === "symbol") return applySymbol(doc, st, env, now);
    if (st.op === "group") return applyGroup(doc, st, env, now);
    if (st.op === "trim") return applyTrim(doc, st, env, now);
    if (st.op === "spine") return applySpine(doc, st, env, now);
    if (st.op === "alternate") return applyAlternate(doc, st, env, now);
    if (st.op === "effects") {
      // shadow_x/y -145 = as it is (an offset can be below 0)
      var ef = Object.assign({}, st);
      if (ef.shadow_x <= -145) delete ef.shadow_x;
      if (ef.shadow_y <= -145) delete ef.shadow_y;
      return PRO.setEffects(doc, String(st.frame).split(/[\s,]+/).filter(Boolean).slice(0, 200), ef, now);
    }
    if (st.op === "house_pages") {
      var house = env.house || houseIn(env.docs, st.house, doc.id);
      if (!house) { if (env.notes && env.notes.indexOf("noHouse") < 0) env.notes.push("noHouse"); return 0; }
      var meta = Object.assign({}, env.meta || {});
      ["title", "subtitle", "author", "isbn", "year", "publisher"].forEach(function (k) { if (st[k]) meta[k] = st[k]; });
      if (!meta.title && doc.name) meta.title = doc.name;
      var hp = PRO.housePages(doc, house, meta, { where: st.where, pad: st.pad, keep: st.keep_side }, now, env.idf, env.fill || null);
      return hp.front + hp.back + hp.blank;
    }
    if (st.op === "section") return PRO.setSection(doc, st, now);
    if (st.op === "movepages") return PRO.movePages(doc, S.pageTest(st.pages), st.before, now);
    if (st.op === "duppages") return PRO.dupPages(doc, S.pageTest(st.pages), now, env.idf);
    if (st.op === "masterpages") {
      var msx = st.master ? PRO.styleNamed(doc.masters, st.master) : null;
      if (st.master && !msx) { if (env.notes && env.notes.indexOf("noMaster") < 0) env.notes.push("noMaster"); return 0; }
      return PRO.masterPages(doc, S.pageTest(st.pages), msx ? msx.id : "", now);
    }
    if (st.op === "defmaster") return PRO.defMaster(doc, st, now, env.idf);
    if (st.op === "picture") {
      var fids = st.frame ? String(st.frame).split(/[\s,]+/).filter(Boolean) : [];
      if (!fids.length && !st.pages) return 0;
      // LY-HALF2: front / back / spine of a cover spread's picture
      var pset = pictureSet(st);
      if (PANELS[st.half]) {
        var geo = coverGeo(doc, st, env);
        if (!geo) { zNote(env, "picture: half " + st.half + " needs the cover's geometry: cover_doc = a Book cover document, or a spread document with spine (mm); nothing was changed"); return 0; }
        delete pset.half;
        pset.panel = function (iw, ih) { return panelOf(geo, st.half, iw, ih); };
      }
      // LY-PICSWAP: env.pic, the new file Layout read and stored (proassist.js)
      var swapped = 0;
      if (st.path) {
        if (!env.pic) swapped = fids.filter(function (id) { var x = M.find(doc.items, id); return x && x.t === "img" && !x.lock; }).length;
        else swapped = PRO.swapPicture(doc, fids, env.pic, env.fills || null, now);
        if (!env.pic) return swapped;
      }
      return swapped + PRO.setPicture(doc, fids, st.pages ? S.pageTest(st.pages) : null, pset, now);
    }
    if (st.op === "link") return applyLink(doc, st, env, now);
    if (st.op === "masterfield") {
      var mfr = PRO.masterField(doc, Object.assign({}, st, { env: env }), now, env.idf, function (list) {
        if (!list) return [];
        var test = S.pageTest(list), out = [];
        M.pagesInOrder(doc).forEach(function (pg, i) { if (test(i + 1, M.pagesInOrder(doc).length)) out.push(i); });
        return out;
      });
      if (mfr < 0) { if (env.notes && env.notes.indexOf("noMaster") < 0) env.notes.push("noMaster"); return 0; }
      return mfr;
    }
    if (st.op === "colormode") {
      doc.setup.ext = doc.setup.ext || {};
      var cx = doc.setup.ext, cm = st.color === "cmyk" ? "cmyk" : "", ic = cm ? st.icc || "fogra39" : "";
      if ((cx.cm || "") === cm && (cx.icc || "") === ic) return 0;
      if (cm) { cx.cm = cm; cx.icc = ic; } else { delete cx.cm; delete cx.icc; }
      doc.m = Math.max(now, (doc.m || 0) + 1);
      return 1;
    }
    if (st.op === "combine") {
      // env.parts: per part the pictures Layout read and the pages it drew (proassist.js);
      // doc: parts are found here, among the documents (never this one)
      var segs = [], want = 0;
      (st.parts || []).forEach(function (s, i) {
        var cp = PRO.combinePart(s);
        if (cp.doc) {
          var q = norm(cp.doc), all = (env.docs || []).filter(function (d) { return d && d.id !== doc.id && !d.del && !M.needsNewer(d) && Array.isArray(d.pages); });
          // L1 (Glarolykoi 2026-12-08): a part by id too (doc:doc-…), and the
          // report names the part that was not found
          var src = all.filter(function (d) { return d.id === cp.doc.trim(); })[0] || all.filter(function (d) { return norm(d.name) === q; })[0] || all.filter(function (d) { return norm(d.name).indexOf(q) >= 0; })[0];
          if (!src) {
            var miss = "combine part " + (i + 1) + ": no other Layout document is called \"" + String(cp.doc).slice(0, 120) + "\"" + (cp.doc.trim() === doc.id || norm(doc.name) === q ? " (it is this document; a document cannot take its own pages)" : "") + " (noDoc)";
            if (env.notes && env.notes.indexOf(miss) < 0) env.notes.push(miss);
            return;
          }
          var ord = M.pagesInOrder(src), lo = cp.from - 1, hi = cp.to ? cp.to : ord.length;
          var ids = ord.slice(lo, hi).map(function (p) { return p.id; });
          want += ids.length;
          segs.push({ src: src, ids: ids });
        } else {
          var got = env.parts && env.parts[i];
          want += got ? got.length : (cp.to ? cp.to - cp.from + 1 : 1);
          if (got) segs.push({ pics: got });
        }
      });
      if (!env.parts) return want;
      var L1_NOTE = "combine: the document's one empty page made way for the parts";
      // L1: a document that is one empty page (a new one, made for this)
      // takes the parts in place of that page, so an eBook has no blank first page
      var ord0 = M.pagesInOrder(doc), lone = ord0.length === 1 && !doc.items.some(function (it) { return it.pg === ord0[0].id; }) ? ord0[0].id : "";
      var got = PRO.combinePages(doc, segs, st, now, env.idf);
      if (got && lone) {
        var at0 = M.pagesInOrder(doc).map(function (p) { return p.id; }).indexOf(lone);
        if (at0 >= 0 && S.apply(doc, { op: "delpages", first: at0 + 1, last: 0 }, now, { grey: {} }) && env.notes && env.notes.indexOf(L1_NOTE) < 0) env.notes.push(L1_NOTE);
      }
      return got;
    }
    if (st.op === "place") {
      // LY-PLACE: env.pic, the picture Layout read and stored (proassist.js)
      if (!env.pic) return M.pagesInOrder(doc)[(st.page || 1) - 1] ? 1 : 0;
      var pid = PRO.placeFree(doc, st, env.pic, now, env.idf);
      if (!pid && env.notes && env.notes.indexOf("noPage") < 0) env.notes.push("noPage");
      return pid ? 1 : 0;
    }
    if (st.op === "placepage") {
      // env.page: the page Layout drew and stored (proassist.js)
      if (!env.page) return M.find(doc.items, String(st.frame)) ? 1 : 0;
      return PRO.setPage(doc, String(st.frame), env.page, now) ? 1 : 0;
    }
    if (st.op === "chain" || st.op === "unlink") return applyChain(doc, st, env, now);
    if (st.op === "para") return applyPara(doc, st, env, now);
    if (st.op === "note") return applyNote(doc, st, env, now);
    if (st.op === "importtext") return applyImportText(doc, st, env, now);
    if (st.op === "pagerole") {
      var test = S.pageTest(st.pages), order = M.pagesInOrder(doc), nr = 0;
      order.forEach(function (pg, i) {
        if (!test(i + 1, order.length)) return;
        var x = pg.ext || {}, want = st.role === "auto" ? undefined : st.role;
        if (x.hsr === want) return;
        if (want) x.hsr = want; else delete x.hsr;
        pg.ext = x; M.touch(pg, now); nr++;
      });
      return nr;
    }
    if (st.op === "notes") return applyNotes(doc, st, env, now);
    if (st.op === "contents") return applyContents(doc, st, env, now);
    if (st.op === "framemod") {
      var fmIds = String(st.frame).split(/[\s,]+/).filter(Boolean).slice(0, 200);
      var fmN = PRO.modFrame(doc, fmIds, st, now);
      if (!st.del && st.anchor === "inline" && fmIds.length) {
        var tfr = M.find(doc.items, String(st.anchor_in || "")), sidA = tfr && tfr.t === "text" ? tfr.story : String(st.anchor_in || "");
        if (M.story(doc, sidA) && PRO.anchorItem(doc, fmIds[0], sidA, (st.anchor_para || 1) - 1, st.anchor_at === "end" ? -1 : 0, now)) fmN++;
        else if (env.notes && env.notes.indexOf("noAnchor") < 0) env.notes.push("noAnchor");
      } else if (!st.del && st.anchor === "off") fmIds.forEach(function (id) {
        var host = st.remove_host ? hostPara(doc, id) : null;
        if (PRO.releaseItem(doc, id, now)) {
          fmN++;
          // GL-L5-FLOAT: the paragraph that held only the picture goes too
          if (host && paraEmpty(host.p) && host.s.paras.length > 1) { host.s.paras.splice(host.s.paras.indexOf(host.p), 1); M.touch(host.s, now); }
          else if (host) zNote(env, "framemod: the paragraph that held " + id + " has text, so it was kept");
        }
      });
      if (st.del || (!st.wrap && !(st.wrap_mm >= 0))) return fmN;
      var wst = { wo: st.wrap_mm >= 0 ? st.wrap_mm * PT_PER_MM : -1 };
      if (st.wrap === "none" || st.wrap === "ell") { wst.wrap = st.wrap; wst.wc = "box"; }
      else if (st.wrap) wst.wc = st.wrap;
      if (st.wrap === "box") wst.wrap = "box";
      return fmN + PRO.setWrap(doc, fmIds, wst, now);
    }
    if (st.op === "pagesize") return PRO.setPageSize(doc, S.pageTest(st.pages), (st.w || 0) * PT_PER_MM, (st.h || 0) * PT_PER_MM, now);
    if (!hasEngine()) {
      if (st.op === "fit") { if (env.notes && env.notes.indexOf("fitLater") < 0) env.notes.push("fitLater"); return 1; }
      if (st.op === "pages" && st.flow) st = Object.assign({}, st, { flow: 0 });
    }
    return S.apply(doc, st, now, { grey: env.grey || {} });
  }

  // link (AS-LINK): "" | the address a link takes → its url, or null
  // when it is not a web or e-mail address
  function linkUrl(want, found) {
    var u = String(want || "").trim() || String(found || "").trim().replace(/[.,;:)»"']+$/, "");
    if (!u || /\s/.test(u)) return null;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) {
      if (/^[^@\/]+@[^@\/]+\.[a-z]{2,}$/i.test(u)) u = "mailto:" + u;
      else if (/^(www\.)?[^\s\/@]+\.[a-z]{2,}([\/?#].*)?$/i.test(u)) u = "https://" + u;
    }
    return /^(https?:\/\/[^\s"<>]{3,2000}|mailto:[^\s"<>@]+@[^\s"<>]+)$/i.test(u) ? u : null;
  }
  // the words `find` in every story get ext.href (or lose it): runs are
  // split where a match starts and ends, so nothing else changes
  function applyLink(doc, st, env, now) {
    var esc = String(st.find).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (st.word) esc = "(?<![\\p{L}\\p{N}_])" + esc + "(?![\\p{L}\\p{N}_])";
    var rx = new RegExp(esc, "gu" + (st.cs ? "" : "i")), n = 0, bad = false;
    (doc.stories || []).forEach(function (story) {
      var k = 0;
      (story.paras || []).forEach(function (p) {
        var runs = p.runs || [], out = [], i = 0;
        while (i < runs.length) {
          if (typeof runs[i].t !== "string") { out.push(runs[i]); i++; continue; }
          var j = i, txt = "", starts = [];
          while (j < runs.length && typeof runs[j].t === "string") { starts.push(txt.length); txt += runs[j].t; j++; }
          var hits = [], m;
          rx.lastIndex = 0;
          while ((m = rx.exec(txt))) {
            if (!m[0].length) { rx.lastIndex++; continue; }
            var url = st.remove ? "" : linkUrl(st.url, m[0]);
            if (url === null) { bad = true; continue; }
            hits.push([m.index, m.index + m[0].length, url]);
          }
          for (var q = i; q < j; q++) {
            var r = runs[q], rs = starts[q - i], re = rs + r.t.length, cuts = [rs, re];
            var keep = r.f || (r.ext && (r.ext.fn || r.ext.xr));
            hits.forEach(function (h) { if (h[0] > rs && h[0] < re) cuts.push(h[0]); if (h[1] > rs && h[1] < re) cuts.push(h[1]); });
            cuts = cuts.filter(function (v, x, a) { return a.indexOf(v) === x; }).sort(function (a, b) { return a - b; });
            for (var c = 0; c + 1 < cuts.length; c++) {
              var x0 = cuts[c], x1 = cuts[c + 1], hit = null;
              hits.forEach(function (h) { if (x0 >= h[0] && x1 <= h[1]) hit = h; });
              var piece = JSON.parse(JSON.stringify(r));
              piece.t = r.t.slice(x0 - rs, x1 - rs);
              if (hit && !keep) {
                var e = piece.ext ? piece.ext : {}, was = e.href || "";
                if (hit[2]) e.href = hit[2]; else delete e.href;
                if (Object.keys(e).length) piece.ext = e; else delete piece.ext;
                if ((e.href || "") !== was) k++;
              }
              if (piece.t.length) out.push(piece);
            }
          }
          i = j;
        }
        if (JSON.stringify(out) !== JSON.stringify(runs)) p.runs = out;
      });
      if (k) { story.h = [story.m].concat(story.h || []).slice(0, 20); M.touch(story, now); n += k; }
    });
    if (bad && env.notes && env.notes.indexOf("badUrl") < 0) env.notes.push("badUrl");
    if (n) doc.m = Math.max(now, (doc.m || 0) + 1);
    return n;
  }

  // index (LY-W13): marks, then the index story (made by Layout when
  // the text engine is not here: note "indexLater")
  function applyIndex(doc, st, env, now) {
    var IX = node ? require("./bookindex.js") : root.LY_INDEX;
    var terms = (st.terms || []).filter(function (x) { return String(x || "").trim(); });
    if (!IX) return terms.length + (st.unmark ? 1 : 0) + (st.build ? 1 : 0);
    var n = 0;
    if (st.unmark) n += IX.unmark(doc, st.unmark.trim() === "*" ? null : st.unmark, now);
    terms = terms.map(IX.parseTerm).filter(Boolean);
    if (terms.length) n += IX.markAll(doc, terms, now);
    if (!st.build) return n;
    if (!IX.idxStory(doc)) {
      var lang = doc.setup.ext && typeof doc.setup.ext.lang === "string" ? doc.setup.ext.lang : "el";
      if (!IX.place(doc, now, st.title || (/^el/.test(lang) ? "Ευρετήριο" : "Index"), env.idf)) return n; // i18n-inline-ok: the title written into the book, in the book's language
      n++;
    }
    if (!hasEngine()) { if (env.notes && env.notes.indexOf("indexLater") < 0) env.notes.push("indexLater"); return n + 1; }
    return n + (IX.update(doc, now) ? 1 : 0);
  }

  // symbol (LY-W14)
  function applySymbol(doc, st, env, now) {
    var SY = node ? require("./symbols.js") : root.LY_SYM;
    if (!SY) return 0;
    var ids = String(st.frame || "").split(/[\s,]+/).filter(Boolean).slice(0, 200);
    if (st.act === "make") { var r = SY.make(doc, ids, st.name, now, env.idf); return r.err ? 0 : r.it.length; }
    if (st.act === "update") return ids.length ? Math.max(0, SY.redefine(doc, ids[0], now, env.idf)) : 0;
    if (st.act === "detach") return ids.length ? SY.detach(doc, ids[0], now) : 0;
    if (st.act === "rename") return SY.rename(doc, st.name, st.new_name, now);
    if (st.act === "delete") return SY.remove(doc, st.name, now);
    var sym = SY.find(doc, st.name), pg = M.pagesInOrder(doc)[(st.page || 1) - 1];
    if (!sym || !pg) return 0;
    var s = M.pageSize(doc, pg), MM = 72 / 25.4, w = st.w > 0 ? st.w * MM : sym.w, h = sym.h * w / sym.w;
    var x = st.x >= 0 ? st.x * MM : (s.w - w) / 2, y = st.y >= 0 ? st.y * MM : (s.h - h) / 2;
    return SY.place(doc, sym.id, pg.id, x, y, now, env.idf, w).length;
  }

  // group (Z4, Chris 2026-11-30): make puts the frames `frame` (one
  // page, not locked) into a new group; ungroup takes the frames `frame`
  // or every frame of group `group` out of their groups. A symbol's
  // placement is detached first (its group is what makes it one
  // placement, symbols.js instances), never split. → frames changed
  function applyGroup(doc, st, env, now) {
    var ids = String(st.frame || "").split(/[\s,]+/).filter(Boolean).slice(0, 500);
    var note = function (n) { if (env.notes && env.notes.indexOf(n) < 0) env.notes.push(n); };
    var items = ids.map(function (id) { return M.find(doc.items, id); }).filter(Boolean);
    if (ids.length > items.length) note("group: no such frame: " + ids.filter(function (id) { return !M.find(doc.items, id); }).slice(0, 10).join(", "));
    if (st.act === "make") {
      items = items.filter(function (it) { return !it.lock; });
      if (items.length < 2) { note("group: fewer than 2 frames found that are not locked; nothing grouped"); return 0; }
      if (items.some(function (it) { return it.pg !== items[0].pg; })) { note("group: the frames are on different pages; a group is on one page"); return 0; }
      if (items.some(function (it) { return it.ext && it.ext.sym; })) { note("group: a symbol's placement is already a group; detach it first (symbol act detach)"); return 0; }
      var g = (env.idf || M.newId)("gr");
      items.forEach(function (it) { it.grp = g; M.touch(it, now); });
      doc.m = Math.max(now, (doc.m || 0) + 1);
      return items.length;
    }
    if (st.group) {
      var gid = String(st.group).trim();
      var more = doc.items.filter(function (it) { return it.grp === gid; });
      if (!more.length) note("group: no such group: " + gid.slice(0, 60));
      more.forEach(function (it) { if (items.indexOf(it) < 0) items.push(it); });
    }
    var SY = node ? require("./symbols.js") : root.LY_SYM, n = 0, detached = 0;
    items.slice().forEach(function (it) {
      if (!it.grp) return;
      if (SY && it.ext && it.ext.sym) {
        var hit = SY.groupOf(doc, it);
        if (hit) {
          detached += SY.detach(doc, it.id, now) ? 1 : 0;
          hit.items.forEach(function (o) { if (items.indexOf(o) < 0) items.push(o); });
        }
      }
    });
    items.forEach(function (it) { if (it.grp) { it.grp = ""; M.touch(it, now); n++; } });
    if (detached) note("group: a symbol's placement was detached first (its objects are plain now)");
    if (n) doc.m = Math.max(now, (doc.m || 0) + 1);
    return n;
  }

  // trim (Z5, Chris 2026-11-30): the document's size w × h mm; frames,
  // master items and guides keep their place from the anchor; pages with
  // a size of their own and their frames stay. → 1 + frames moved, or 0
  function r3(v) { return Math.round(v * 1000) / 1000; }
  // chain: the text frames named, in that order, become one story's
  // frames (the first frame's story); a frame leaving another story
  // that has text and no other frame is refused (its text would have no
  // place). unlink: each frame named leaves its chain with an empty
  // story of its own; the text flows on in the frames left.
  // ---------- one paragraph (GL-L5-BODY, GL-L5-FLOAT) ----------
  function special(r) { return !!(r && r.ext && (r.ext.fn || r.ext.xr || r.ext.obj)); }
  function plainOf(p) { return (p.runs || []).map(function (r) { return special(r) ? "" : typeof r.t === "string" ? r.t : ""; }).join(""); }
  // nothing but spaces (and no note, cross-reference or anchored object)
  function paraEmpty(p) { return !(p.runs || []).some(special) && !plainOf(p).replace(/[\s\u00a0\u2000-\u200b\u202f\ufffc]/g, ""); }
  function hostPara(doc, id) {
    var hit = null;
    doc.stories.some(function (s) { return (s.paras || []).some(function (p) { if ((p.runs || []).some(function (r) { return r.ext && r.ext.obj === id; })) { hit = { s: s, p: p }; return true; } return false; }); });
    return hit;
  }
  function applyPara(doc, st, env, now) {
    var fr = M.find(doc.items, String(st.story)), sid = fr && fr.t === "text" ? fr.story : String(st.story), s0 = M.story(doc, sid);
    if (!s0) { zNote(env, "para: no story " + st.story + " (a story or text frame id from read_in_app)"); return 0; }
    var paras = s0.paras || [], idx = [];
    if (st.act === "add") {
      var at = Math.min(st.para || 0, paras.length), ps = given(st.style) ? PRO.styleNamed(doc.pstyles, st.style) : null;
      if (given(st.style) && !ps) { zNote(env, "para: no paragraph style " + st.style); return 0; }
      var base = paras[Math.max(0, at - 1)] || paras[0];
      var np = { ps: ps ? ps.id : base ? base.ps || "ps-base" : "ps-base", runs: given(st.text) ? [{ t: String(st.text) }] : [] };
      paras.splice(at, 0, np);
      M.touch(s0, now);
      if (given(st.frame)) {
        var ok = PRO.anchorItem(doc, String(st.frame), sid, at, 0, now);
        if (!ok) zNote(env, "para: " + st.frame + " could not be anchored in the new paragraph (a picture or shape frame id)");
      }
      return 1;
    }
    if (st.para > 0) { if (st.para <= paras.length) idx = [st.para - 1]; else { zNote(env, "para: story " + sid + " has " + paras.length + " paragraphs"); return 0; } }
    else if (given(st.has)) paras.forEach(function (p, i) { if (plainOf(p).indexOf(String(st.has)) >= 0) idx.push(i); });
    else { zNote(env, "para: give para (1 = the first) or has"); return 0; }
    if (!idx.length) { zNote(env, "para: no paragraph of story " + sid + " holds «" + String(st.has).slice(0, 60) + "»"); return 0; }
    if (st.act === "style") {
      var ps2 = PRO.styleNamed(doc.pstyles, st.style || "");
      if (!ps2) { zNote(env, "para: no paragraph style " + (st.style || "(none given)")); return 0; }
      var n = 0;
      idx.forEach(function (i) { if (paras[i].ps !== ps2.id) { paras[i].ps = ps2.id; n++; } });
      if (n) M.touch(s0, now);
      return n;
    }
    if (st.act === "del") {
      var full = idx.filter(function (i) { return !paraEmpty(paras[i]); });
      if (full.length) { zNote(env, "para: paragraph " + full.map(function (i) { return i + 1; }).join(", ") + " of story " + sid + " holds text, a note or an anchored object, so nothing was removed (anchor off first; text can be changed with act text)"); return 0; }
      if (idx.length >= paras.length) { zNote(env, "para: a story keeps at least one paragraph"); return 0; }
      idx.slice().sort(function (a, b) { return b - a; }).forEach(function (i) { paras.splice(i, 1); });
      M.touch(s0, now);
      return idx.length;
    }
    // act text: one paragraph's text (find → repl inside it, or the whole plain text)
    if (idx.length !== 1) { zNote(env, "para: act text works on one paragraph; give para"); return 0; }
    var p = paras[idx[0]], k = 0;
    if (given(st.find)) {
      var f = String(st.find), rp = String(st.repl || "");
      (p.runs || []).forEach(function (r) {
        if (special(r) || typeof r.t !== "string" || r.t.indexOf(f) < 0) return;
        k += r.t.split(f).length - 1; r.t = r.t.split(f).join(rp);
      });
      if (!k) { zNote(env, "para: «" + f.slice(0, 60) + "» is not in paragraph " + (idx[0] + 1) + " as one piece of text"); return 0; }
    } else if (given(st.text)) {
      if ((p.runs || []).some(special)) { zNote(env, "para: paragraph " + (idx[0] + 1) + " holds a note or an anchored object; use find and repl"); return 0; }
      var look = {};
      if (p.runs && p.runs[0]) Object.keys(p.runs[0]).forEach(function (key) { if (key !== "t" && key !== "f") look[key] = p.runs[0][key]; });
      p.runs = [Object.assign(look, { t: String(st.text) })];
      k = 1;
    } else { zNote(env, "para: act text needs find and repl, or text"); return 0; }
    M.touch(s0, now);
    return k ? 1 : 0;
  }
  // GL-L5-GAPS 4: the note's reference goes right after the n-th
  // occurrence of `after` in the story (one piece: ext.fn id, ext.ft
  // its text, as the Story Editor's ¹ menu makes it)
  // GL-L5-GAPS 16: a text file into a story (its id, or a frame of it).
  // env.text is the file Layout read (proassist.js); without it (a
  // preview) the step counts when the story is there.
  var IMPORT_MAX = 20000;
  function applyImportText(doc, st, env, now) {
    var sid = String(st.story), fr = M.find(doc.items, sid);
    if (fr && fr.t === "text" && fr.story) sid = fr.story;
    var s0 = M.story(doc, sid);
    if (!s0) { zNote(env, "importtext: no story " + st.story + " (read_in_app lists the stories)"); return 0; }
    if (typeof env.text !== "string") return 1;
    var lines = env.text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n").filter(function (l) { return l.trim(); });
    if (!lines.length) { zNote(env, "importtext: the file has no text"); return 0; }
    if (lines.length > IMPORT_MAX) { zNote(env, "importtext: only the first " + IMPORT_MAX + " paragraphs were taken (the file has " + lines.length + ")"); lines = lines.slice(0, IMPORT_MAX); }
    var odd = {};
    lines.forEach(function (l) { var m = /^\s*\[([^\[\]]{1,60})\]/.exec(l); if (m && !PRO.styleNamed(doc.pstyles, m[1])) odd[m[1]] = 1; });
    var oddList = Object.keys(odd);
    if (oddList.length) zNote(env, "importtext: no paragraph style " + oddList.slice(0, 8).map(function (x) { return "«" + x + "»"; }).join(", ") + (oddList.length > 8 ? " …" : "") + "; those lines kept their [tag] as text");
    if (st.style && !PRO.styleNamed(doc.pstyles, st.style)) zNote(env, "importtext: no paragraph style «" + String(st.style).slice(0, 60) + "»; untagged lines took the basic style");
    var paras = PRO.parseParas(doc, lines, st.style);
    var cur = s0.paras || [], empty = cur.length === 1 && !(cur[0].runs || []).some(function (r) { return r.f || (typeof r.t === "string" && r.t.trim()); });
    if (st.at === "replace" || empty) s0.paras = paras;
    else if (st.at === "start") s0.paras = paras.concat(cur);
    else s0.paras = cur.concat(paras);
    M.touch(s0, now);
    return paras.length;
  }
  function applyNote(doc, st, env, now) {
    var s0 = M.story(doc, st.story);
    if (!s0) { zNote(env, "note: no story " + st.story + " (read_in_app lists the stories)"); return 0; }
    var want = String(st.after_words), seen = 0, done = false;
    (s0.paras || []).some(function (p) {
      var runs = p.runs || [], plain = runs.map(function (r) { return r.ext && (r.ext.fn || r.ext.xr) ? "" : typeof r.t === "string" ? r.t : ""; }).join(""), from = 0, at;
      while (!done && (at = plain.indexOf(want, from)) >= 0) {
        seen++; from = at + 1;
        if (seen < (st.n || 1)) continue;
        // the offset in plain text → the run and the place in it
        var end = at + want.length, pos = 0;
        for (var i = 0; i < runs.length; i++) {
          var r = runs[i], txt = r.ext && (r.ext.fn || r.ext.xr) ? "" : typeof r.t === "string" ? r.t : "";
          if (pos + txt.length >= end && txt.length) {
            var cut = end - pos, mark = { t: "*", ext: { fn: "n" + M.newId("n").replace(/[^a-z0-9]/gi, "").slice(-10).toLowerCase(), ft: String(st.text).slice(0, 4000) } };
            ["font", "size", "b", "i", "color", "cs"].forEach(function (k) { if (r[k] !== undefined) mark[k] = r[k]; });
            var tail = Object.assign({}, r, { t: txt.slice(cut) });
            r.t = txt.slice(0, cut);
            runs.splice(i + 1, 0, mark);
            if (tail.t) runs.splice(i + 2, 0, tail);
            done = true;
            break;
          }
          pos += txt.length;
        }
      }
      return done;
    });
    if (!done) { zNote(env, "note: «" + want.slice(0, 60) + "» was found " + seen + " time(s) in story " + st.story + ", not " + (st.n || 1)); return 0; }
    M.touch(s0, now);
    return 1;
  }
  function applyNotes(doc, st, env, now) {
    var x = doc.setup.ext ? JSON.parse(JSON.stringify(doc.setup.ext)) : {}, cur = x.fn && typeof x.fn === "object" ? x.fn : {}, o = { kind: cur.kind === "end" ? "end" : "foot" };
    if (typeof cur.ps === "string") o.ps = cur.ps;
    if (cur.r === "story") o.r = "story";
    if (st.kind) o.kind = st.kind;
    if (st.numbering) { if (st.numbering === "story") o.r = "story"; else delete o.r; }
    if (given(st.style)) {
      if (/^(none|auto)$/i.test(st.style)) delete o.ps;
      else { var ps = PRO.styleNamed(doc.pstyles, st.style); if (!ps) { zNote(env, "notes: no paragraph style " + st.style); return 0; } o.ps = ps.id; }
    }
    if (JSON.stringify(o) === JSON.stringify(x.fn || null)) return 0;
    x.fn = o; doc.setup.ext = x; M.touch(doc, now);
    return 1;
  }
  // GL-L5-GAPS 20 (and chat-20261212-7 #3): the contents story (ext.hs
  // "toc") made where none is, the styles kept in setup.ext.toc, the
  // entries and page numbers filled from the layout (autolay toc) when
  // Layout runs the command; its heading in the document's language
  function applyContents(doc, st, env, now) {
    var heads = [], bad = [];
    String(st.title_styles).split(",").forEach(function (part) {
      var m = /^\s*(.+?)\s*(?::\s*([123]))?\s*$/.exec(part);
      if (!m || !m[1]) return;
      var ps = PRO.styleNamed(doc.pstyles, m[1]);
      if (!ps) bad.push(m[1]); else if (!heads.some(function (h) { return h[0] === ps.id; })) heads.push([ps.id, m[2] ? +m[2] : 1]);
    });
    if (bad.length) zNote(env, "contents: no paragraph style " + bad.slice(0, 5).join(", "));
    if (!heads.length) return 0;
    var o = { ps: heads, sep: given(st.sep) ? String(st.sep) : (langOf(doc) === "el" ? " | σελ. " : "\t") };   // i18n-inline-ok: the Greek «Title | σελ. 12» separator
    if (given(st.entry_styles)) {
      o.eps = String(st.entry_styles).split(",").slice(0, 3).map(function (n) { var ps = PRO.styleNamed(doc.pstyles, n.trim()); return ps ? ps.id : ""; });
    }
    var x = doc.setup.ext ? JSON.parse(JSON.stringify(doc.setup.ext)) : {};
    x.toc = o; doc.setup.ext = x;
    var tst = null;
    doc.stories.forEach(function (s) { if (s.ext && s.ext.hs === "toc") tst = s; });
    var title = given(st.title) ? String(st.title) : (langOf(doc) === "el" ? "Περιεχόμενα" : langOf(doc) === "de" ? "Inhalt" : "Contents");   // i18n-inline-ok: the heading in the book's own language
    if (!tst) {
      var order = M.pagesInOrder(doc), pg = order[(st.page || 1) - 1];
      if (!pg) { zNote(env, "contents: no page " + st.page); return 0; }
      var titlePs = "ps-body", size = 0;
      doc.pstyles.forEach(function (s) { if (/^ps-h/.test(s.id) && (s.size || 0) > size) { size = s.size || 0; titlePs = s.id; } });
      var sid = M.newId("st"), idx = order.indexOf(pg), mg = M.margins(doc, M.sideOf(doc, idx)), sz = M.pageSize(doc, pg);
      tst = { id: sid, m: now, h: [], ext: { hs: "toc" }, paras: [{ ps: titlePs, runs: [{ t: title }] }, { ps: "ps-body", runs: [{ t: "…" + o.sep + "1" }] }] };
      doc.stories.push(tst);
      var z = doc.items.reduce(function (a, it) { return it.pg === pg.id ? Math.max(a, it.z || 0) : a; }, 0) + 16;
      doc.items.push({ id: M.newId("it"), m: now, t: "text", pg: pg.id, story: sid, x: mg.l, y: mg.t, w: Math.max(36, sz.w - mg.l - mg.r), h: Math.max(36, sz.h - mg.t - mg.b), z: z, cols: 1, gut: 0, ins: 0, va: "t", sw: 0 });
    } else if (given(st.title) && tst.paras[0] && !/\d\s*$/.test((tst.paras[0].runs || []).map(function (r) { return r.t || ""; }).join(""))) {
      tst.paras[0].runs = [{ t: title }];
    }
    M.touch(doc, now);
    if (typeof env.toc === "function" && typeof env.layout === "function") {
      var n = env.toc(doc, env.layout(doc));
      zNote(env, "contents: " + Math.max(0, n) + " entries with their page numbers");
    } else zNote(env, "contents: made; the entries and page numbers are filled when Layout has the document open");
    tst.h = [tst.m].concat(tst.h || []).slice(0, 20);
    M.touch(tst, now);
    return 1;
  }
  // the document's language: setup.ext.lang, else "el" when its text is mostly Greek
  function langOf(doc) {
    var l = doc.setup.ext && doc.setup.ext.lang;
    if (typeof l === "string" && l) return l.slice(0, 2).toLowerCase();
    var gr = 0, la = 0;
    (doc.stories || []).slice(0, 40).forEach(function (s) {
      if (s.ext && s.ext.hs === "toc") return;
      var x = textOf({ paras: (s.paras || []).slice(0, 40) });
      gr += (x.match(/[\u0370-\u03ff\u1f00-\u1fff]/g) || []).length; la += (x.match(/[A-Za-z]/g) || []).length;
    });
    return gr > la ? "el" : "";
  }
  function applyChain(doc, st, env, now) {
    var ids = String(st.frames).split(/[\s,]+/).filter(Boolean).slice(0, 400), fr = [], miss = [];
    ids.forEach(function (id) { var it = M.find(doc.items, id); if (it && it.t === "text" && fr.indexOf(it) < 0) fr.push(it); else miss.push(id); });
    if (miss.length) zNote(env, st.op + ": not text frames of this document: " + miss.slice(0, 10).join(", "));
    if (!fr.length) return 0;
    var n = 0;
    if (st.op === "unlink") {
      fr.forEach(function (it) {
        if (!it.story || M.chain(doc, it.story).length < 2) return;
        var sid = M.newId("st");
        doc.stories.push({ id: sid, m: now, h: [], paras: [{ ps: "ps-base", runs: [] }] });
        it.story = sid; it.seq = 1024; M.touch(it, now); n++;
      });
      return n;
    }
    var sid = fr[0].story, s0 = M.story(doc, sid);
    if (!s0) { zNote(env, "chain: the first frame has no story"); return 0; }
    var bad = fr.filter(function (it) {
      if (it.story === sid) return false;
      var o = M.story(doc, it.story), others = M.chain(doc, it.story).filter(function (f) { return fr.indexOf(f) < 0; });
      var hasText = o && (o.paras || []).some(function (p) { return (p.runs || []).some(function (r) { return typeof r.t === "string" ? r.t.trim() : true; }); });
      return hasText && !others.length;
    });
    if (bad.length) { zNote(env, "chain: these frames hold the only copy of other text (unlink it or move it first): " + bad.map(function (it) { return it.id; }).slice(0, 10).join(", ")); return 0; }
    // the frames named first, in that order; the story's other frames keep their order after them
    var rest = M.chain(doc, sid).filter(function (f) { return fr.indexOf(f) < 0; });
    fr.concat(rest).forEach(function (it, k) {
      var want = (k + 1) * 1024;
      if (it.story !== sid || it.seq !== want) { it.story = sid; it.seq = want; M.touch(it, now); n++; }
    });
    return n;
  }
  function zNote(env, n) { if (env.notes && env.notes.indexOf(n) < 0) env.notes.push(n); }
  function applyTrim(doc, st, env, now) {
    if (doc.setup.ext && doc.setup.ext.cover) { zNote(env, "trim: this is a cover spread; its spine changes with spine, another trim needs a new cover (create cover)"); return 0; }
    var w1 = st.w * PT_PER_MM, h1 = st.h * PT_PER_MM, w0 = doc.setup.w, h0 = doc.setup.h;
    if (Math.abs(w1 - w0) < 0.01 && Math.abs(h1 - h0) < 0.01) return 0;
    var dx = st.anchor === "left" ? 0 : st.anchor === "right" ? w1 - w0 : (w1 - w0) / 2;
    var dy = st.v_anchor === "middle" ? (h1 - h0) / 2 : st.v_anchor === "bottom" ? h1 - h0 : 0;
    var own = {};
    (doc.pages || []).forEach(function (p) { if (p.ext && p.ext.sz) own[p.id] = 1; });
    var n = 0;
    doc.items.forEach(function (it) {
      if (own[it.pg] || (!dx && !dy)) return;
      it.x = r3(it.x + dx); it.y = r3(it.y + dy); M.touch(it, now); n++;
    });
    (doc.guides || []).forEach(function (g) {
      if (own[g.pg]) return;
      var d = g.o === "v" ? dx : dy;
      if (d) { g.p = r3(g.p + d); M.touch(g, now); }
    });
    doc.setup.w = r3(w1); doc.setup.h = r3(h1);
    doc.m = Math.max(now, (doc.m || 0) + 1);
    if (Object.keys(own).length) zNote(env, "trim: " + Object.keys(own).length + " pages keep their own size (pagesize)");
    return 1 + n;
  }
  // a frame's box as drawn (turned around its centre) → { l, r }
  function hSpan(it) {
    var a = (it.rot || 0) * Math.PI / 180, c = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a));
    var vw = it.w * c + it.h * sn, cx = it.x + it.w / 2;
    return { l: cx - vw / 2, r: cx + vw / 2, vw: vw, turned: sn > c };
  }
  // LY-HALF2 (Chris 2026-12-07): a cover spread's picture is [bleed ·
  // flap · back · spine · front · flap · bleed] wide and [bleed · h ·
  // bleed] high. cover_doc names the cover (a Book cover keeps its
  // geometry in setup.ext.cover; any other spread document gives its
  // first page's width and the spine typed in `spine`); without it the
  // only Book cover of the documents, or this document when it is one.
  // → { w, h, sp, fl, bl } in mm, or null
  var PANELS = { front: 1, back: 1, spine: 1 };
  function coverGeo(doc, st, env) {
    var docs = (env && env.docs) || [], want = String(st.cover_doc || "").trim().toLocaleLowerCase(), cd = null;
    if (want) cd = docs.filter(function (d) { return d && String(d.name || "").trim().toLocaleLowerCase() === want; })[0] || null;
    else if (doc.setup.ext && doc.setup.ext.cover) cd = doc;
    else {
      var covers = docs.filter(function (d) { return d && d.setup && d.setup.ext && d.setup.ext.cover; });
      if (covers.length === 1) cd = covers[0];
    }
    if (!cd) return null;
    var bl = (cd.setup.bleed || 0) / PT_PER_MM, cv = cd.setup.ext && cd.setup.ext.cover;
    if (cv && !(st.spine >= 0)) return { w: +cv.w || 0, h: +cv.h || 0, sp: +cv.spine || 0, fl: +cv.flap || 0, bl: bl };
    var pg = M.pagesInOrder(cd)[0], sz = pg ? M.pageSize(cd, pg) : null;
    if (!sz || !(st.spine >= 0)) return null;
    var W = sz.w / PT_PER_MM, H = sz.h / PT_PER_MM, fl = cv ? +cv.flap || 0 : 0;
    var w = (W - st.spine - 2 * fl) / 2;
    return w > 1 ? { w: w, h: H, sp: st.spine, fl: fl, bl: bl } : null;
  }
  // the panel as fractions of the picture { l, r, t, b }; the picture
  // holds the bleed or not, whichever its proportions match best
  function panelOf(g, which, iw, ih) {
    var tot = function (b) { return { W: 2 * (b + g.fl + g.w) + g.sp, H: g.h + 2 * b }; };
    var a = iw / ih, wb = tot(g.bl), w0 = tot(0);
    var b = Math.abs(wb.W / wb.H - a) <= Math.abs(w0.W / w0.H - a) ? g.bl : 0, T = tot(b);
    var x0 = which === "back" ? b + g.fl : which === "spine" ? b + g.fl + g.w : b + g.fl + g.w + g.sp;
    var x1 = x0 + (which === "spine" ? g.sp : g.w);
    return { l: x0 / T.W, r: x1 / T.W, t: b / T.H, b: (b + g.h) / T.H };
  }
  // spine (Z5): a cover spread (designkit/cover.js geometry: flap · back ·
  // spine · front · flap; the inner page mirrored) gets a new spine.
  function applySpine(doc, st, env, now) {
    var cv = doc.setup.ext && doc.setup.ext.cover;
    if (!cv) { zNote(env, "spine: this document is not a cover spread (make one with create cover true)"); return 0; }
    var mm1 = st.mm >= 0 ? Math.round(st.mm * 100) / 100 : PRO.coverSpine({ book_pages: st.book_pages, sheet: st.sheet, paper: st.paper });
    var sp0 = (+cv.spine || 0) * PT_PER_MM, sp1 = mm1 * PT_PER_MM, d = sp1 - sp0, TOL = 0.75;
    if (Math.abs(d) < 0.01) return 0;
    var W0 = doc.setup.w, side = ((+cv.flap || 0) + (+cv.w || 0)) * PT_PER_MM;
    var order = M.pagesInOrder(doc), spineOf = {};
    order.forEach(function (p, i) { if (i === 0) spineOf[p.id] = side; else if (i === 1 && cv.inner) spineOf[p.id] = W0 - side - sp0; });
    // GL-L5-SPINE 1: a frame that covers the whole spine runs across it,
    // also when it stops at a fold (a back or front picture carried over
    // the spine); a frame no wider than the spine sits on it
    function onSpine(sp, a) { return sp.l >= a - TOL && sp.r <= a + sp0 + TOL; }
    function acrossSpine(sp, a) {
      var b = a + sp0;
      if (sp0 > 2 * TOL) return sp.l <= a + TOL && sp.r >= b - TOL && !onSpine(sp, a);
      return sp.l < a - TOL && sp.r > b + TOL;
    }
    // a picture across the spine needs to know what happens to it
    var across = doc.items.filter(function (it) {
      var a = spineOf[it.pg];
      if (a === undefined || it.t !== "img") return false;
      return acrossSpine(hSpan(it), a);
    });
    if (across.length && !st.background) {
      zNote(env, "spine: these pictures run across the spine: " + across.map(function (it) { return it.id; }).slice(0, 10).join(", ") + "; send background stretch or crop (nothing was changed)");
      return 0;
    }
    if (st.background === "crop" && across.some(function (it) { return it.rot || (it.ext && it.ext.fl) || it.lock; })) {
      zNote(env, "spine: a turned, mirrored or locked picture across the spine can only stretch (nothing was changed)");
      return 0;
    }
    var n = 0, made = [];
    doc.items.slice().forEach(function (it) {
      var a = spineOf[it.pg];
      if (a === undefined) return;
      var b = a + sp0, sp = hSpan(it), mid = (sp.l + sp.r) / 2;
      if (sp.r <= a + TOL) return;                                  // the back cover
      if (sp.l >= b - TOL) { it.x = r3(it.x + d); M.touch(it, now); n++; return; }   // the front cover
      if (onSpine(sp, a)) {                                         // on the spine: centred on it
        // a frame as wide as the old spine (its title) takes the new width
        if (sp0 > 0 && Math.abs(sp.vw - sp0) < 1 && sp1 > 1) {
          if (sp.turned) { it.h = r3(it.h + d); it.y = r3(it.y - d / 2); }
          else { it.w = r3(it.w + d); it.x = r3(it.x - d / 2); }
        }
        it.x = r3(it.x + d / 2);
        M.touch(it, now); n++;
        return;
      }
      if (!acrossSpine(sp, a)) {                                    // partly on the spine: goes with its side
        if (mid > a + sp0 / 2) { it.x = r3(it.x + d); M.touch(it, now); n++; }
        return;
      }
      // across the whole spine
      if (it.t !== "img" || st.background !== "crop") {
        var w0 = it.w;
        if (sp.turned) { it.y = r3(it.y - d / 2); it.h = r3(it.h + d); it.x = r3(it.x + d / 2); }
        else it.w = r3(it.w + d);
        if (it.t === "img" && it.fit === "custom" && w0 > 0) {
          var k = it.w / w0;
          it.isc = Math.round(it.isc * k * 100000) / 100000; it.ix = r3(it.ix * k); it.iy = r3(it.iy * k);
          if (it.ext && it.ext.iscy > 0) it.ext.iscy = Math.round(it.ext.iscy * k * 100000) / 100000;
        }
        M.touch(it, now); n++;
        return;
      }
      // crop: two frames cut at the spine's middle, each picture where it was
      var c = a + sp0 / 2, iw = it.iw || 1, ih = it.ih || 1, rx, ry, sc, scy;
      if (it.fit === "custom") { rx = it.ix; ry = it.iy; sc = it.isc; scy = it.ext && it.ext.iscy > 0 ? it.ext.iscy : 0; }
      else {
        var s0 = it.fit === "fit" ? Math.min(it.w / iw, it.h / ih) : Math.max(it.w / iw, it.h / ih);
        rx = (it.w - iw * s0) / 2; ry = (it.h - ih * s0) / 2; sc = s0; scy = 0;
      }
      var x0 = it.x, wl = c - x0 + d / 2, wr = x0 + it.w - c + d / 2;
      if (wl < 1 || wr < 1) { zNote(env, "spine: " + it.id + " is too narrow to cut at the spine; it stays"); return; }
      var right = JSON.parse(JSON.stringify(it));
      right.id = (env.idf || M.newId)("it");
      right.m = now;
      right.x = r3(c + d / 2); right.w = r3(wr);
      right.fit = "custom"; right.ix = r3(x0 + rx - c + d / 2); right.iy = r3(ry); right.isc = sc;
      it.w = r3(wl); it.fit = "custom"; it.ix = r3(rx); it.iy = r3(ry); it.isc = sc;
      if (scy) { right.ext.iscy = scy; it.ext.iscy = scy; }
      M.touch(it, now);
      made.push(right);
      zNote(env, "spine: " + it.id + " was cut at the spine's middle: " + it.id + " = the back cover's part, " + right.id + " = the front cover's");
      n += 2;
    });
    made.forEach(function (it) { doc.items.push(it); });
    (doc.guides || []).forEach(function (g) {
      var a = spineOf[g.pg];
      if (a === undefined || g.o !== "v") return;
      if (g.p >= a + sp0 - TOL) { g.p = r3(g.p + d); M.touch(g, now); }
      else if (g.p > a + TOL) { g.p = r3(g.p + d / 2); M.touch(g, now); }
    });
    doc.setup.w = r3(W0 + d);
    cv.spine = mm1;
    if (st.book_pages > 0) cv.pages = st.book_pages;
    if (st.sheet > 0) cv.sheet = st.sheet;
    if (st.paper) cv.paper = st.paper;
    doc.m = Math.max(now, (doc.m || 0) + 1);
    return 1 + n;
  }

  // alternate (LY-W16): make is done before the other commands (altMake,
  // as create is); update and unlink change the alternate itself
  function altLib() { return node ? require("./altlayout.js") : root.LY_ALT; }
  function isAltMake(st) { return st && st.op === "alternate" && (st.mode || "make") === "make"; }
  function altMake(src, st, now) {
    var ALT = altLib();
    if (!ALT || !src) return { err: "engine" };
    return ALT.make(src, { w: st.w * PT_PER_MM, h: st.h * PT_PER_MM, label: st.name, text: st.scale_text === 0 || st.scale_text === false ? "" : "scale", now: now });
  }
  function applyAlternate(doc, st, env, now) {
    var ALT = altLib();
    if (!ALT || isAltMake(st)) return 0;
    var a = ALT.info(doc);
    if (!a) { if (env.notes && env.notes.indexOf("notAlternate") < 0) env.notes.push("notAlternate"); return 0; }
    if (st.mode === "unlink") return ALT.unlink(doc, now) ? 1 : 0;
    var src = (env.docs || []).filter(function (d) { return d && d.id === a.src && !d.del; })[0] || null;
    if (!src) { if (env.notes && env.notes.indexOf("altGone") < 0) env.notes.push("altGone"); return 0; }
    var r = ALT.update(doc, src, now);
    return r.stories + r.styles;
  }

  // A house style document (LY-HS: setup.ext.house) by name, or the
  // only one; never the book itself.
  function isHouse(d) { var h = d && d.setup && d.setup.ext && d.setup.ext.house; return !!(h && typeof h === "object" && Array.isArray(h.rules)); }
  function houseIn(docs, name, self) {
    var hs = (docs || []).filter(function (d) { return d && d.id !== self && !d.del && isHouse(d) && !M.needsNewer(d); });
    if (!name) return hs.length === 1 ? hs[0] : null;
    var q = norm(name);
    return hs.filter(function (d) { return norm(d.name) === q; })[0] || hs.filter(function (d) { return norm(d.name).indexOf(q) >= 0; })[0] || null;
  }

  // ---------- 3. For the Assistant ----------
  function norm(s) { return String(s || "").toLowerCase().replace(/\s+/g, " ").trim(); }
  function docsOf(data) {
    return (data && Array.isArray(data.docs) ? data.docs : []).filter(function (d) { return d && d.id && !M.needsNewer(d); });
  }
  // Which documents a request is for. data: the stored Layout data,
  // folders: none in Layout, open: the open (or last opened) document's
  // id. designs: open | named | all; name: the document's name.
  function targets(data, folders, open, designs, name) {
    if (designs === "new") return { ok: true, docs: [{ id: "", name: String(name || "") }], fresh: 1 };
    var docs = docsOf(data);
    if (!docs.length) return { ok: false, err: "the user has no documents in Layout yet" };
    var list = [];
    if (designs === "all") list = docs.slice();
    else if (designs === "folder") {
      // LY-FOLD: the documents in that folder and its subfolders (the index entry's ly.f, else setup.ext.fold)
      var fq = norm(String(name || "").replace(/\s*\/\s*/g, "/")).replace(/^\/+|\/+$/g, "");
      if (!fq) return { ok: false, err: "give the folder's name" };
      var fOf = function (d) { var f = (d.ly && d.ly.f) || (d.setup && d.setup.ext && d.setup.ext.fold) || ""; return norm(String(f)); };
      list = docs.filter(function (d) { var f = fOf(d); return f === fq || f.indexOf(fq + "/") === 0; });
      if (!list.length) {
        var fs = {}; docs.forEach(function (d) { var f = (d.ly && d.ly.f) || (d.setup && d.setup.ext && d.setup.ext.fold); if (f) fs[f] = 1; });
        return { ok: false, err: "no document is in a folder called " + JSON.stringify(String(name).slice(0, 80)) + "; folders: " + (Object.keys(fs).slice(0, 30).join(", ") || "none yet (op folder puts a document in one)") };
      }
    }
    else if (designs === "named") {
      var q = norm(name);
      if (!q) return { ok: false, err: "give the document's name" };
      // AS-DUP (Chris 2026-11-27): a document is also named by its id, and
      // a name two documents share is never taken as both of them
      var byId = docs.filter(function (d) { return d.id === String(name).trim(); });
      if (byId.length) return { ok: true, docs: [{ id: byId[0].id, name: byId[0].name || "" }] };
      // LY-IDS (Chris 2026-12-12, old builds of the same books to clear away): several
      // documents by their ids, comma separated, every one of them known
      var idl = String(name).split(",").map(function (x) { return x.trim(); }).filter(Boolean);
      if (idl.length > 1 && idl.every(function (x) { return /^doc-[a-z0-9]{4,40}$/.test(x); })) {
        var seenI = {}, many = [];
        for (var ii = 0; ii < idl.length && ii < 60; ii++) {
          var hit = docs.filter(function (d) { return d.id === idl[ii]; })[0];
          if (!hit) return { ok: false, err: "no document has the id " + JSON.stringify(idl[ii]) };
          if (!seenI[hit.id]) { seenI[hit.id] = 1; many.push({ id: hit.id, name: hit.name || "" }); }
        }
        return { ok: true, docs: many };
      }
      list = docs.filter(function (d) { return norm(d.name) === q; });
      if (list.length > 1) {
        return { ok: false, err: list.length + " documents are called " + JSON.stringify(String(name).slice(0, 80)) + " (ids " + list.slice(0, 20).map(function (d) { return d.id; }).join(", ") +
          "); ask the user which one they mean (read_in_app shows each one's pages) and give its id as name" };
      }
      if (!list.length) list = docs.filter(function (d) { return norm(d.name).indexOf(q) >= 0; });
      if (!list.length) return { ok: false, err: "no document is called " + JSON.stringify(String(name).slice(0, 80)) + "; documents: " + docs.slice(0, 30).map(function (d) { return JSON.stringify(d.name || "Untitled"); }).join(", ") };
      if (list.length > 1 && !docs.some(function (d) { return norm(d.name) === q; })) {
        return { ok: false, err: "several documents match " + JSON.stringify(String(name).slice(0, 80)) + ": " + list.slice(0, 20).map(function (d) { return JSON.stringify(d.name); }).join(", ") + "; give the whole name" };
      }
    } else {
      var o = null;
      docs.forEach(function (d) { if (d.id === open) o = d; });
      if (!o) return { ok: false, err: "no document is open in Layout; name the document (designs: named)" };
      list = [o];
    }
    return { ok: true, docs: list.map(function (d) { return { id: d.id, name: d.name || "" }; }) };
  }
  // What a list of commands would change, on copies: { n, d, per[{id,
  // name, n}], cut: 0, notes[] }. Black and white counts the pictures
  // it would change (their copies are made when Layout applies it).
  // LY-DELREAL (Δ3, Chris 2026-11-29): what a change removes, counted as
  // the owner sees it: frames with something in them (a text frame whose
  // story is empty, an empty picture frame, a guide or an empty page is
  // not a thing); the Assistant and the orOS Gate ask before removing
  // more than 5, never for empty pages alone.
  function realGone(before, after) {
    var left = {};
    (after.items || []).forEach(function (it) { left[it.id] = 1; });
    var stories = {};
    (before.stories || []).forEach(function (s) { stories[s.id] = s; });
    return (before.items || []).filter(function (it) {
      if (left[it.id]) return false;
      if (it.t === "text") {
        var s = stories[it.story];
        return !!(s && (s.paras || []).some(function (p) { return (p.runs || []).some(function (r) { return r && typeof r.t === "string" && r.t.trim(); }); }));
      }
      if (it.t === "img") return !!it.a;
      return true;
    }).length;
  }
  function preview(data, ids, steps) {
    var docs = docsOf(data), out = { n: 0, d: 0, per: [], cut: 0, made: 0, files: 0, notes: [], rm: 0 };
    // cancel changes no document: it stops the run that holds Layout
    if (steps.length && steps[0].op === "cancel") { out.ctl = 1; return out; }
    // P3: delete removes whole documents (counted as removals, so the owner is asked)
    if (steps.length && steps[0].op === "delete") {
      ids.forEach(function (id) {
        var src = docs.filter(function (d) { return d.id === id; })[0];
        if (!src) return;
        out.n++; out.d++; out.rm++;
        // an index entry (the Assistant's) has pages as a number and m or at as the time
        var pgs = typeof src.pages === "number" ? src.pages : Array.isArray(src.pages) ? src.pages.length : 0;
        var when = typeof src.m === "number" ? src.m : typeof src.at === "number" ? src.at : 0;
        out.per.push({ id: id, name: src.name || "", n: 1, pages: pgs, m: when });
      });
      out.del = 1;
      return out;
    }
    if (steps.length && steps[0].op === "create") {
      var nd = PRO.makeDoc(steps[0], 1), k0 = 0;
      out.made = 1;
      steps.slice(1).forEach(function (st) { if (st.op === "thumbs" || (st.op === "edition" && st.act === "export")) out.files++; else k0 += apply(nd, st, { now: 1, notes: out.notes, grey: {}, docs: docs }); });
      out.n = k0;
      out.per.push({ id: "", name: steps[0].title || "", n: k0 });
      return out;
    }
    if (steps.length && isAltMake(steps[0])) {
      var from = docs.filter(function (d) { return d.id === ids[0]; })[0];
      var ad = ids.length === 1 && from ? altMake(from, steps[0], 1) : { err: "one" };
      if (ad.err) { out.notes.push(ad.err === "one" ? "altOne" : "altBad"); return out; }
      var k1 = 0;
      out.made = 1;
      steps.slice(1).forEach(function (st) { if (st.op === "thumbs" || (st.op === "edition" && st.act === "export")) out.files++; else k1 += apply(ad, st, { now: 1, notes: out.notes, grey: {}, docs: docs }); });
      out.n = k1;
      out.per.push({ id: "", name: ad.name || "", n: k1 });
      return out;
    }
    ids.forEach(function (id) {
      var src = null;
      docs.forEach(function (d) { if (d.id === id) src = d; });
      if (!src) return;
      var w = JSON.parse(JSON.stringify(src)), k = 0, grey = {};
      steps.forEach(function (st) {
        if (st.op === "grey") S.greyAssets(w, st).forEach(function (a) { grey[a] = a + "~"; });
        if (st.op === "thumbs" || (st.op === "edition" && st.act === "export")) { out.files++; return; }
        if (st.op === "version") { if (out.notes.length < 40) out.notes.push("version saved first: " + st.name); return; }
        k += apply(w, st, { now: 1, notes: out.notes, grey: grey, docs: docs });
      });
      out.rm += realGone(src, w);
      out.n += k;
      if (k) out.d++;
      out.per.push({ id: id, name: src.name || "", n: k });
    });
    return out;
  }
  // A document for the AI: size, margins, numbering, its styles and
  // masters by name, and per page the master and the start of each
  // text and the pictures, without file data.
  var OUT_PAGES = 400, OUT_TEXT = 160;
  var PT_MM = 25.4 / 72, PT_PER_MM = 72 / 25.4;
  function mm(v) { return Math.round((v || 0) * PT_MM * 10) / 10; }
  function nameOf(n) { return n && typeof n === "object" ? n.en || n.el || n[Object.keys(n)[0]] || "" : String(n || ""); }
  function textOf(st) {
    return (st && st.paras || []).map(function (p) {
      var tb = p.ext && p.ext.tbl;
      if (tb && Array.isArray(tb.rows)) return "[table " + tb.rows.length + "×" + (Array.isArray(tb.cols) ? tb.cols.length : 0) + "]";
      return (p.runs || []).map(function (r) { return typeof r.t === "string" ? r.t : ""; }).join("");
    }).join(" ").replace(/\s+/g, " ").trim();
  }
  function outline(doc, L, opts) {
    var u = doc.setup || {}, order = M.pagesInOrder(doc), used = {}, msName = {};
    (doc.stories || []).forEach(function (s) { (s.paras || []).forEach(function (p) { var k = p.ps || "ps-base"; used[k] = (used[k] || 0) + 1; }); });
    (doc.masters || []).forEach(function (m) { msName[m.id] = nameOf(m.name) || m.id; });
    var o = {
      name: doc.name || "", size_mm: (function () { var one = (PRO && PRO.sameOwnSize && PRO.sameOwnSize(doc)) || u; return mm(one.w) + " × " + mm(one.h); })(), pages: order.length, facing: !!u.facing,
      margins_mm: { t: mm(u.mt), b: mm(u.mb), i: mm(u.mi), o: mm(u.mo) }, bleed_mm: mm(u.bleed), first_page_number: M.firstNumber(doc),
      paragraph_styles: (doc.pstyles || []).map(function (s) {
        var e = { name: nameOf(s.name) || s.id, paragraphs: used[s.id] || 0 };
        if (s.size) e.size = s.size;
        if (s.font) e.font = s.font;
        if (s.align) e.align = s.align;
        return e;
      }),
      masters: (doc.masters || []).map(function (m) { return msName[m.id]; }),
      page_list: []
    };
    var seen = {}, rg = opts && Array.isArray(opts.pageRange) ? opts.pageRange : null;   // LY-PAGEREAD
    // GL-L5-GAPS 19: anchored pictures count on the page Layout last set them on
    var livA = opts && opts.livePages && !opts.livePages.none && opts.livePages.a && typeof opts.livePages.a === "object" ? opts.livePages.a : null;
    order.forEach(function (pg, i) {
      if ((rg && (i + 1 < rg[0] || i + 1 > rg[1])) || o.page_list.length >= OUT_PAGES) return;
      var e = { page: i + 1 };
      if (pg.ms) e.master = msName[pg.ms] || "";
      var texts = [], pics = 0;
      (doc.items || []).filter(function (it) { return it.pg === pg.id; }).forEach(function (it) {
        if (it.t === "img") { if (!(livA && livA[it.id])) pics++; return; }
        if (it.t !== "text" || seen[it.story]) return;
        seen[it.story] = 1;
        var tx = textOf(M.find(doc.stories || [], it.story));
        if (tx) texts.push(tx.length > OUT_TEXT ? tx.slice(0, OUT_TEXT) + "…" : tx);
      });
      if (livA) Object.keys(livA).forEach(function (id) { var it = M.find(doc.items || [], id); if (it && it.t === "img" && livA[id] === i + 1) pics++; });
      if (texts.length) e.text_starts = texts.slice(0, 6);
      if (pics) e.pictures = pics;
      o.page_list.push(e);
    });
    if (!rg && order.length > OUT_PAGES) o.note = "Only the first " + OUT_PAGES + " pages are listed (read_in_app pages gives the rest, e.g. pages \"" + (OUT_PAGES + 1) + "-" + Math.min(order.length, OUT_PAGES * 2) + "\").";
    // LY-PRO W1 (item 37): every frame, story, style, swatch and the
    // page sides; L (the text layout) and opts (preflight, fonts, the
    // last export) when Layout itself answers
    var full = PRO.outline(doc, L || null, opts || {});
    Object.keys(full).forEach(function (k) {
      if (k === "page_list") full.page_list.forEach(function (e, i) { if (o.page_list[i]) o.page_list[i] = Object.assign(e, o.page_list[i]); });
      else if (k === "paragraph_styles") full.paragraph_styles.forEach(function (e, i) { if (o.paragraph_styles[i]) o.paragraph_styles[i] = Object.assign(e, o.paragraph_styles[i]); });
      else if (!(k in o)) o[k] = full[k];
    });
    // LY-W16: an alternate layout names its original and what changed there
    var ALT = altLib(), al = ALT && ALT.info(doc);
    if (al) {
      var orig = ((opts && opts.docs) || []).filter(function (d) { return d && d.id === al.src && !d.del; })[0] || null, ast = ALT.status(doc, orig);
      o.alternate_of = { label: al.n, original: orig ? orig.name || "" : null, texts_changed_there: ast.gone ? 0 : ast.out.length, also_changed_here: ast.gone ? 0 : ast.both.length, new_styles_there: ast.styles };
      if (ast.gone) o.alternate_of.note = "The original was removed; mode unlink makes this a plain document.";
    } else if (ALT && opts && opts.docs) {
      var alts = ALT.alternates(opts.docs, doc.id);
      if (alts.length) o.alternates = alts.slice(0, 40).map(function (d) { return { name: d.name || "", label: ALT.info(d).n, size_mm: mm(d.setup.w) + " × " + mm(d.setup.h) }; });
    }
    return o;
  }

  var api = { why: why, failNote: failNote, houseIn: houseIn, fontVars: fontVars, altMake: altMake, isAltMake: isAltMake, CATALOG: CATALOG, ORDER: ORDER, GUIDE: GUIDE, MAX_STEPS: MAX_STEPS, check: check, apply: apply, targets: targets, preview: preview, realGone: realGone, outline: outline };
  if (node) module.exports = api;
  else root.LayoutCommands = api;
})(typeof window !== "undefined" ? window : this);
