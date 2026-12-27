// ============================================================
// orOS Atelier — commands.js: what the Assistant may change in a
// design (AS-EDIT, waves AC1 + AC2, v1.2.0)
// A fixed catalog of commands, in the step format of the automations
// (recipes/core.js specs): the Assistant never writes code or raw
// data, it sends { op, …fields } that check() accepts. The same file
// runs in two places:
//   - in the Assistant, to check a command list, find the designs it
//     is for (targets), count what it would change on copies of the
//     stored designs (preview) and describe a design to the AI
//     (outline, with the user's consent);
//   - in Atelier (assist.js), which applies it to the designs.
// Element commands pick elements with the same four fields:
//   ids    element ids from read_design (comma separated)
//   pages  "" (all) | odd | even | first | last | "2-4,6" (1 = first)
//   what   "" (every element but page backgrounds) | text | photo |
//          video | shape | icon | line | table | chart | bg
//   has    words in the text, or in a photo's file name
//   Locked elements are moved, aligned or removed only when named
//   by id. Lengths are in the design's unit (px, or mm for print).
// Unset fields (null, "") leave things as they are, so a command
// stamps only what it changes (R27) and the same list twice changes
// nothing more.
// apply(doc, step, env) edits a copy of a design in place and returns
// how many elements, pages or settings changed. env: { now, newId,
// normItem, textHeight, addBackground, addItem, findIcon (an icon id, or
// a downloaded pack's icon { ico, ext: { ip }, sw, cr }), relaid,
// newDesign, brand, notes[] }; without the helpers (the Assistant's
// preview) it still counts.
// Wave AC2: animation (animate, pagetime), new elements (add), the
// brand kit (brand), new sizes (resize: the design itself, or copies
// that the commands after it change), files (export) and a new design
// from scratch (create, first command, designs "new"). Atelier runs
// resize with copies, export and create itself (assist.js): copies
// and new designs count as made, Undo removes them.
// Vector wave V5 (1.2.0): outlines (texts to letter outlines) and
// topath (a library shape's outline as its own); Atelier passes
// env.textOutline(doc, it, now) and env.toPath(doc, it, now), the
// Assistant's preview counts.
// AT-PIC (1.3.0, Chris 2026-12-15, Γλαρόλυκοι birthday templates):
// add what=photo places a picture file from Claude's folders (path),
// with every photo field (mask shape, round, filter, blur…), a drop
// shadow or glow (shadow*, also on photo: ext.pfx.sh of photofx.js)
// and cutout (its background removed on the device when it runs); bg
// takes a radial gradient (gtype, cx, cy; also colors on shapes) or a
// picture (path, blur). Atelier reads the files first and passes them
// as env.pics[path] = { a, iw, ih, nm }; it hands back the new photos
// in env.added (for cutout). Without env.pics (the Assistant's
// preview) a picture counts as one change.
// Pure: no DOM. Exposes window.AtelierCommands (browser) or module.exports.
// ============================================================
(function (root) {
  "use strict";

  var R = typeof module !== "undefined" && module.exports ? require("../recipes/core.js") : root.orosRecipes;

  // Copies of designkit/fx.js and atelier/ax.js lists (a test keeps
  // them equal), so the Assistant loads nothing else.
  var FILTERS = ["none", "vivid", "warm", "cool", "aegean", "summer", "mono", "noir", "sepia", "vintage", "faded", "drama", "soft"];
  var SHAPES = ["rect", "rounded", "circle", "triangle", "rtriangle", "diamond", "pentagon", "hexagon", "octagon", "star", "burst",
                "heart", "cross", "arrow", "chevron", "parallelogram", "trapezoid", "arch", "drop", "shield", "bubble"];
  var EFFECTS = ["none", "shadow", "lift", "hollow", "outline", "splice", "echo", "glitch", "neon", "background"];
  var ADJ = ["bright", "contrast", "sat", "warmth", "tint", "fade", "sepia", "vignette", "blur", "sharpen"];
  var POS = ["tl", "t", "tr", "l", "c", "r", "bl", "b", "br"];
  var WHAT = ["", "text", "photo", "video", "shape", "icon", "line", "table", "chart", "bg"];
  var ANIMS = ["fade", "rise", "pop", "wipe", "type"], TRANSITIONS = ["none", "fade", "slide", "push", "zoom"];
  var DUR_DEF = 5, PTR_DEF = "fade";
  var ADD_KINDS = ["text", "shape", "icon", "line", "photo"];
  var SHADOWS = ["drop", "glow"], GTYPES = ["linear", "radial"];
  // photofx.js DEF.sh (a test keeps them equal)
  var SH_DEF = { drop: { c: "#000000", op: 40, bl: 6, d: 3, ang: 45 }, glow: { c: "#ffde59", op: 80, bl: 10, d: 0, ang: 0 } };
  var PIC = /\.(jpe?g|png|webp|gif|bmp|tiff?|avif)$/i;
  var SIZE = { t: "obj", f: { w: { t: "num", lo: 1, hi: 20000, req: 1 }, h: { t: "num", lo: 1, hi: 20000, req: 1 }, u: { t: "enum", v: ["px", "mm"], def: "px" } } };
  var TEXT_DEF = { font: "sans", size: 48, lh: 120, al: "l" }, TABLE_SIZE = 24, RD_DEF = 30, MAX_PAGES = 999;
  var PT_PER = { mm: 72 / 25.4, in: 72, pt: 1 };

  function num(lo, hi) { return { t: "num", lo: lo, hi: hi, def: null }; }
  function int(lo, hi) { return { t: "int", lo: lo, hi: hi, def: null }; }
  function oneOf(list) { return { t: "enum", v: list, def: list[0] }; }
  var ONOFF = oneOf(["", "on", "off"]);
  var SEL = { ids: { t: "str", max: 2000 }, pages: { t: "str", max: 60 }, what: oneOf(WHAT), has: { t: "str", max: 200 } };
  function sel(args) {
    var o = {};
    Object.keys(SEL).forEach(function (k) { o[k] = SEL[k]; });
    Object.keys(args || {}).forEach(function (k) { o[k] = args[k]; });
    return o;
  }
  var PHOTO = { flt: oneOf([""].concat(FILTERS)) };
  ADJ.forEach(function (k) { PHOTO[k] = /^(fade|sepia|vignette|blur|sharpen)$/.test(k) ? int(0, 100) : int(-100, 100); });
  PHOTO.fit = oneOf(["", "fit", "fill"]);
  PHOTO.shape = oneOf([""].concat(SHAPES));
  PHOTO.round = int(0, 100);
  PHOTO.flip = oneOf(["", "h", "v", "none"]);
  // AT-PIC: a drop shadow or a glow around the photo's outline (photofx.js)
  PHOTO.shadow_kind = oneOf(["", "none"].concat(SHADOWS));
  PHOTO.shadow_c = { t: "color" };
  PHOTO.shadow_op = int(0, 100);
  PHOTO.shadow_blur = int(0, 50);
  PHOTO.shadow_d = int(0, 50);
  PHOTO.shadow_ang = int(0, 359);
  var GRAD = { gtype: oneOf([""].concat(GTYPES)), cx: int(0, 100), cy: int(0, 100) };
  function withArgs(a, b) { var o = {}; [a, b].forEach(function (x) { Object.keys(x).forEach(function (k) { o[k] = x[k]; }); }); return o; }

  // kind: "doc" (edits the design here), "async" (Atelier runs it on
  // the device: background removal, colourize)
  var CATALOG = {
    replace: { kind: "doc", args: sel({ find: { t: "str", max: 500, req: 1 }, repl: { t: "str", max: 2000 }, cs: { t: "bool" }, word: { t: "bool" } }) },
    settext: { kind: "doc", args: sel({ text: { t: "str", max: 5000, req: 1 } }) },
    textstyle: { kind: "doc", args: sel({ font: { t: "font" }, size: num(2, 2000), c: { t: "color" }, bold: ONOFF, ital: ONOFF, under: ONOFF, caps: ONOFF,
      align: oneOf(["", "l", "c", "r", "j"]), lh: int(70, 300), track: int(-200, 1000), effect: oneOf([""].concat(EFFECTS)), curve: int(-100, 100),
      outline: { t: "color" }, outline_w: int(0, 100) }) },
    recolor: { kind: "doc", args: sel({ from: { t: "color", req: 1 }, to: { t: "color", req: 1 } }) },
    colors: { kind: "doc", args: sel(withArgs({ fill: { t: "color" }, grad: { t: "color" }, ang: int(-360, 360), grad_from_opacity: int(0, 100), grad_to_opacity: int(0, 100), stroke: { t: "color" }, sw: num(0, 200) }, GRAD)) },
    photo: { kind: "doc", args: sel(PHOTO) },
    cutout: { kind: "async", args: sel({ hq: { t: "bool", def: 0 } }) },
    colorize: { kind: "async", args: sel({ amt: { t: "int", lo: 0, hi: 150, def: 100 }, fast: { t: "bool" } }) },
    // wave 7 (Canva-level plan): the AI tab's own tools for the Assistant and orOS Gate
    enlarge: { kind: "async", args: sel({ factor: { t: "enum", v: [2, 4], def: 2 } }) },
    alttext: { kind: "doc", args: sel({ text: { t: "str", max: 1000 } }) },
    checkfix: { kind: "doc", args: {} },
    translate: { kind: "async", args: { to: { t: "enum", v: ["el", "en"], def: "el", req: 1 } } },
    place: { kind: "doc", args: sel({ x: num(-20000, 20000), y: num(-20000, 20000), w: num(0.5, 20000), h: num(0.5, 20000),
      dx: num(-20000, 20000), dy: num(-20000, 20000), pct: num(1, 1000), rot: num(-360, 360), opacity: int(0, 100),
      pos: oneOf([""].concat(POS)), gap: num(0, 5000) }) },
    align: { kind: "doc", args: sel({ edge: oneOf(["", "l", "c", "r", "t", "m", "b"]), dist: oneOf(["", "h", "v"]), rel: oneOf(["sel", "page"]) }) },
    arrange: { kind: "doc", args: sel({ order: oneOf(["", "front", "back", "forward", "backward"]), lock: ONOFF, hide: ONOFF }) },
    remove: { kind: "doc", args: sel({}) },
    outlines: { kind: "doc", args: sel({}) },
    topath: { kind: "doc", args: sel({}) },
    pages: { kind: "doc", args: { n: { t: "int", lo: 1, hi: 100, def: 1, req: 1 }, at: oneOf(["end", "before", "after"]),
      page: { t: "int", lo: 0, hi: 9999, def: 0 }, dup: { t: "bool", def: 0 } } },
    delpages: { kind: "doc", args: { first: { t: "int", lo: 1, hi: 9999, def: 1, req: 1 }, last: { t: "int", lo: 0, hi: 9999, def: 0 } } },
    movepage: { kind: "doc", args: { page: { t: "int", lo: 1, hi: 9999, def: 1, req: 1 }, dest: { t: "int", lo: 1, hi: 9999, def: 1, req: 1 } } },
    bg: { kind: "doc", args: withArgs({ pages: SEL.pages, fill: { t: "color" }, grad: { t: "color" }, ang: int(-360, 360) }, withArgs(GRAD, { path: { t: "str", max: 1024 }, blur: int(0, 100) })) },
    bleed: { kind: "doc", args: { mm: { t: "num", lo: 0, hi: 25, def: 3, req: 1 } } },
    rename: { kind: "doc", args: { title: { t: "str", max: 120, req: 1 } } },
    animate: { kind: "doc", args: sel({ anim: oneOf(["", "none"].concat(ANIMS)) }) },
    pagetime: { kind: "doc", args: { pages: SEL.pages, secs: int(1, 60), trans: oneOf([""].concat(TRANSITIONS)) } },
    add: { kind: "doc", args: { what: { t: "enum", v: ADD_KINDS, def: "text", req: 1 }, page: { t: "int", lo: 1, hi: 9999, def: 1 }, text: { t: "str", max: 5000 },
      x: num(-20000, 20000), y: num(-20000, 20000), w: num(0.5, 20000), h: num(0.5, 20000), font: { t: "font" }, size: num(2, 2000), c: { t: "color" },
      align: oneOf(["", "l", "c", "r", "j"]), bold: ONOFF, fill: { t: "color" }, shape: oneOf([""].concat(SHAPES)), icon: { t: "str", max: 60 }, anim: oneOf(["", "none"].concat(ANIMS)),
      path: { t: "str", max: 1024 }, cutout: { t: "bool" } } },
    // AT-DUP (shared inbox 2026-12-21): a copy of each design, and whole designs deleted
    duplicate: { kind: "copy", args: { title: { t: "str", max: 120 } } },
    "delete": { kind: "del", args: {} },
    brand: { kind: "doc", args: { fonts: { t: "bool", def: 1 }, palette: { t: "bool", def: 1 } } },
    resize: { kind: "size", args: { sizes: { t: "list", of: SIZE, min: 1, max: 12 }, copies: { t: "bool", def: 1 } } },
    export: { kind: "out", args: { fmt: { t: "enum", v: ["png", "jpg", "pdf"], def: "png" }, scale: { t: "enum", v: [1, 2, 3], def: 1 }, dpi: { t: "enum", v: [150, 300], def: 300 }, out: { t: "str", max: 1030 } } },
    create: { kind: "new", args: { title: { t: "str", max: 120 }, w: { t: "num", lo: 1, hi: 20000, def: 1080, req: 1 }, h: { t: "num", lo: 1, hi: 20000, def: 1080, req: 1 },
      u: { t: "enum", v: ["px", "mm"], def: "px" }, n: { t: "int", lo: 1, hi: 100, def: 1 }, fill: { t: "color" } } }
  };
  // AT-PIC: a new photo takes every field of photo (shape is add's own)
  Object.keys(PHOTO).forEach(function (k) { if (!CATALOG.add.args[k]) CATALOG.add.args[k] = PHOTO[k]; });
  // AT-ADD2 (shared inbox 2026-12-21): a new text takes textstyle's text
  // fields, and any new element place's opacity and rot, in the same step
  var ADD_TEXT = ["ital", "under", "caps", "lh", "track", "effect", "outline", "outline_w", "curve"];
  ADD_TEXT.forEach(function (k) { CATALOG.add.args[k] = CATALOG.textstyle.args[k]; });
  ["opacity", "rot"].forEach(function (k) { CATALOG.add.args[k] = CATALOG.place.args[k]; });
  var ORDER = Object.keys(CATALOG);
  var MAX_STEPS = 40;
  // Commands that pick elements: the ones that remove need a pick.
  function picks(op) { return !!(CATALOG[op] && CATALOG[op].args.ids); }

  // What each command does, for the model (English, short). Every op
  // and field is named here (a test checks it).
  var GUIDE = "Atelier commands (elements are picked with ids, pages, what, has as described above; null or \"\" leaves a field as it is):\n" + [
    "replace: find → repl in texts and tables (cs = match case, word = whole words; repl \"\" removes)",
    "settext: the whole text of the picked text elements becomes `text` (pick them by ids)",
    "textstyle: font (sans|serif|mono or a Fontsource id like fs_open_sans), size (pt), c (text colour #rrggbb), bold, ital, under, caps (on|off), align l|c|r|j, lh (line height % 70-300), track (letter spacing 1/1000 em), effect " + EFFECTS.join("|") + " (none takes the effect away, the outline stays), outline (outline colour #rrggbb, goes WITH any effect, e.g. a shadow: one text, never stacked copies), outline_w (outline thickness 1-100, 0 = no outline; 30 when only outline is given), curve (-100..100, 0 = straight)",
    "recolor: every fill, outline, gradient end and table colour that is `from` becomes `to`",
    "colors: fill (a shape's fill, a text's colour, an icon's or line's colour), grad (second colour: a gradient from fill to grad at angle ang), grad_from_opacity / grad_to_opacity (each end's opacity in percent, 100 solid, 0 see-through: a photo scrim is fill and grad #000000, ang 180, grad_from_opacity 0, grad_to_opacity 75), gtype linear|radial (radial: fill at the centre cx, cy in % of the box, 50 50 by default, grad at the farthest corner; a glow is fill a colour, grad the background colour), stroke (outline colour), sw (outline width)",
    "photo: flt filter " + FILTERS.join("|") + " (mono = black and white), sliders " + ADJ.join(", ") + " (integers; fade, sepia, vignette, blur, sharpen 0..100, the rest -100..100), fit fit|fill, shape (the photo's mask " + SHAPES.join("|") + "), round (corners 0-100), flip h|v|none, shadow_kind drop|glow|none (a shadow around the photo's outline and mask), shadow_c (its colour), shadow_op (opacity 0-100), shadow_blur (0-50, % of the shorter side), shadow_d (distance 0-50 %, drop only), shadow_ang (0-359, 0 = right, 90 = down, drop only); what bg picks a picture background (its blur, filter…)",
    "cutout: remove the background of the picked photos, on the device; hq (true: BiRefNet on the graphics card, finer hair and edges, about 115 MB the first time; without WebGPU the standard model runs)",
    "colorize: colours for the picked black-and-white or faded photos (DDColor, on the device, nothing is sent; each photo's picture is replaced): amt (strength 0-150 %, 100 by default), fast (true: four times faster, a little less good)",
    "enlarge: the picked photos' pictures become factor (2|4, 2 by default) times larger and sharper on the device (Real-ESRGAN, about 21 MB the first time); place and size on the page stay",
    "alttext: the description of the picked photos for people who cannot see them (alt text, one line); text \"\" removes it",
    "checkfix: Check the design and fix what it can (hard-to-read text colours, too small texts, things off the page or too near the cut, empty text boxes, almost lined-up elements); counts the fixes",
    "translate: every text of the design into to el|en on the device (Bergamot, the text is not sent; 15-30 MB the first time); tables, charts and words in pictures stay; put duplicate before it to keep the original",
    "place: x, y (position of the top-left corner), w, h (size; a photo keeps its proportions when only one is given), dx, dy (move by), pct (scale %), rot (degrees), opacity (0-100), pos tl|t|tr|l|c|r|bl|b|br (against the page, gap from its edges)",
    "align: edge l|c|r|t|m|b and/or dist h|v (spread out evenly), rel sel (against each other) | page",
    "arrange: order front|back|forward|backward, lock on|off, hide on|off",
    "remove: delete the picked elements (needs ids, what, has or pages)",
    "outlines: the picked texts become shapes with their letters' outlines (for a logo; they can no longer be edited as text)",
    "topath: the picked library shapes (star, heart…) get their outline as their own, so their points can be edited",
    "pages: add n pages (1-100) at the end, or before | after page `page` (1 = first); dup true = copies of that page (else blank, with its background colour)",
    "delpages: remove pages first..last (last 0 = only first) with everything on them; at least one page stays",
    "movepage: page `page` moves to position `dest`",
    "bg: the page background of `pages`: fill colour, grad (gradient end), ang, gtype linear|radial with cx, cy (radial centre in %, 50 50 by default); or path (a picture file in Claude's folders on the orOS disk, as files_list shows it) as the background, filling the page, with blur (0-100); fill or grad on a picture background is left out (note photoBg)",
    "bleed: the bleed in mm (print designs only)",
    "rename: the design's name becomes `title`",
    "animate: the entrance animation of the picked elements (for video, GIF and the preview): anim " + ANIMS.join("|") + " (type: texts only) or none",
    "pagetime: for `pages`, secs (how long each page shows in a video, 1-60) and trans (the transition to it: " + TRANSITIONS.join("|") + ")",
    "add: a new element on page `page` (1 = first): what text (needs text; font, size, c, align l|c|r|j, bold) | shape (shape, fill) | icon (icon = a word for it, like heart, phone, star; c) | line (c) | photo (needs path: a picture file in Claude's folders on the orOS disk, as files_list shows it; w or h alone keeps its proportions, both crop it to fill the box; shape for its mask, e.g. circle, and every field of photo, e.g. shadow_kind glow, blur; cutout true removes its background on the device when the commands run); x, y, w, h in the design's unit (left out: centred, a sensible size); anim; a text also takes ital, under, caps, lh, track, effect, outline, outline_w, curve as textstyle sets them, and every element opacity and rot as place sets them. Fonts: any Fontsource family by id (fs_ + its Fontsource id with _ for -, e.g. fs_eb_garamond, fs_noto_serif_display, fs_gfs_didot, fs_inter) works in add and textstyle without a collection; ital and bold use the family's own files where it has them (GFS Didot has only regular)",
    "brand: use the user's brand kit: fonts (titles get the heading font, the rest the body font) and palette (the design's main colours become the kit's colours, white and black stay); false skips one",
    "resize: new sizes: sizes [{w, h, u px|mm}] (1-12); copies true (the default) keeps the design and makes a copy per size, and the commands after it change the copies; copies false changes the design itself to the first size",
    "export: the designs as files: fmt png|jpg|pdf, scale 1|2|3 (png, jpg), dpi 150|300 (pdf); with out (a folder of Claude's on the orOS disk such as Drive/Designs with Files at «may change») they are saved there (never over a file) and the answer lists them, else the user saves them",
    "duplicate: a copy of each design under title (left out: «<name> (copy)»), in the same folder; the commands after it change the copy and the design stays as it is (a routine reuses a prototype: designs named, duplicate, then settext / add…)",
    "delete: (alone) the designs go away whole; the owner is always asked on the device first, with each design's name, pages and last change, and nothing goes without their Delete; Undo brings them back; dry_run shows what would go. Name one of two designs with the same name by its id (read_in_app shows it; several ids comma separated)",
    "create: a new design (only as the first command, with designs new): title, w, h, u px|mm, n pages (1-100), fill (background colour); the commands after it fill it in (add, bg, pagetime…)"
  ].join("\n");

  // ---------- 1. Checking ----------
  var PAGES_RX = /^\s*(|all|odd|even|first|last|\d{1,4}(\s*-\s*\d{1,4})?(\s*,\s*\d{1,4}(\s*-\s*\d{1,4})?)*)\s*$/i;
  function okPages(s) { return typeof s !== "string" || PAGES_RX.test(s); }
  // The 0-based page positions `spec` names in a design of `count` pages.
  function pageSet(spec, count) {
    var s = String(spec || "").trim().toLowerCase(), out = {};
    if (!PAGES_RX.test(s)) return null;
    for (var i = 0; i < count; i++) {
      if (!s || s === "all" || (s === "odd" && i % 2 === 0) || (s === "even" && i % 2 === 1) || (s === "first" && i === 0) || (s === "last" && i === count - 1)) out[i] = 1;
    }
    if (/^\d/.test(s)) {
      s.split(",").forEach(function (part) {
        var m = part.trim().split(/\s*-\s*/), a = +m[0], b = m.length > 1 ? +m[1] : a;
        for (var p = Math.max(1, a); p <= Math.min(count, b); p++) out[p - 1] = 1;
      });
    }
    return out;
  }
  function given(v) { return v !== null && v !== undefined && v !== ""; }
  // One command → { step } or { err } (English, for the model).
  function checkStep(raw) {
    if (!raw || typeof raw !== "object" || typeof raw.op !== "string") return { err: "a command needs op" };
    var def = Object.prototype.hasOwnProperty.call(CATALOG, raw.op) ? CATALOG[raw.op] : null;
    if (!def) return { err: "unknown command " + JSON.stringify(String(raw.op).slice(0, 40)) + " (use " + ORDER.join(", ") + ")" };
    var bad = [];
    Object.keys(raw).forEach(function (k) {
      if (k === "op" || raw[k] === null || raw[k] === undefined) return;
      var spec = def.args[k];
      if (!spec) { bad.push(k + " is not a field of " + raw.op); return; }
      var v = R.arg(spec, raw[k]);
      if (v === undefined || (spec.t === "enum" && spec.v.indexOf(raw[k]) < 0) ||
          ((spec.t === "num" || spec.t === "int") && (raw[k] < spec.lo || raw[k] > spec.hi)) ||
          ((spec.t === "color" || spec.t === "font") && raw[k] !== "" && !v)) {
        bad.push(k + " " + JSON.stringify(raw[k]).slice(0, 60) + " is not allowed");
      }
    });
    Object.keys(def.args).forEach(function (k) { if (def.args[k].req && !given(raw[k])) bad.push(k + " is missing"); });
    if (typeof raw.pages === "string" && !okPages(raw.pages)) bad.push("pages " + JSON.stringify(raw.pages) + " is not a page list");
    var st = bad.length ? null : R.normStep(raw, wrap(raw.op));
    if (!st) return { err: raw.op + ": " + (bad.join("; ") || "not valid") };
    if (raw.op === "remove" && !given(st.ids) && !given(st.pages) && !given(st.what) && !given(st.has)) return { err: "remove: pick the elements with ids, what, has or pages" };
    if (raw.op === "align" && !st.edge && !st.dist) return { err: "align: give edge or dist" };
    if (raw.op === "bg" && !st.fill && !st.grad && !st.path && st.blur === null && !st.gtype && st.cx === null && st.cy === null) return { err: "bg: give fill, grad, gtype or path" };
    if ((raw.op === "bg" || raw.op === "add") && st.path && !PIC.test(String(st.path).trim())) return { err: raw.op + ": path is a picture file (.jpg, .png, .webp, .gif, .bmp, .tif or .avif)" };
    if (raw.op === "add" && st.what === "photo" && !given(st.path)) return { err: "add: a photo needs path (a picture file in Claude's folders)" };
    if (raw.op === "add" && st.what !== "photo" && (given(st.path) || st.cutout)) return { err: "add: path and cutout are for what photo" };
    if (raw.op === "animate" && !st.anim) return { err: "animate: give anim" };
    if (raw.op === "pagetime" && st.secs === null && !st.trans) return { err: "pagetime: give secs or trans" };
    if (raw.op === "add" && st.what === "text" && !given(st.text)) return { err: "add: a text needs text" };
    if (raw.op === "add" && st.what === "icon" && !given(st.icon)) return { err: "add: an icon needs icon (a word for it)" };
    if (raw.op === "add" && st.what !== "text") {
      var tf = ADD_TEXT.filter(function (k) { return given(st[k]); });
      if (tf.length) return { err: "add: " + tf.join(", ") + (tf.length > 1 ? " are" : " is") + " for what text" };
    }
    if (raw.op === "brand" && !st.fonts && !st.palette) return { err: "brand: fonts and palette are both false" };
    return { step: st };
  }
  function wrap(op) { var c = {}; c[op] = CATALOG[op]; return c; }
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
    if (steps.length > 1 && steps.some(function (st) { return st.op === "delete"; })) return { ok: false, err: "delete goes alone (send it as its own edit_in_app call)" };
    return { ok: true, steps: steps };
  }

  // ---------- 2. Picking elements ----------
  function byPos(a, b) { return a.pos - b.pos || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); }
  function pagesOf(doc) { return (doc.pages || []).slice().sort(byPos); }
  function kindOf(it) {
    var ax = it.ax;
    if (!ax) return "";
    if (ax.bg) return "bg";
    if (ax.k === "photo" && ax.vid) return "video";
    return ax.k;
  }
  function textOf(it) {
    var ax = it.ax || {};
    if (ax.k === "text") return ax.tx || "";
    if (ax.k === "table" && ax.tb && Array.isArray(ax.tb.rows)) return ax.tb.rows.map(function (r) { return (r || []).join(" "); }).join(" ");
    if (ax.k === "photo") return it.nm || "";
    return "";
  }
  function idList(s) { return String(s || "").split(/[\s,]+/).filter(Boolean); }
  // The elements a command picks, in page and stacking order.
  function pick(doc, st) {
    var pages = pagesOf(doc), set = pageSet(st.pages, pages.length) || {}, on = {};
    pages.forEach(function (p, i) { if (set[i]) on[p.id] = i + 1; });
    var ids = idList(st.ids), idSet = {};
    ids.forEach(function (id) { idSet[id] = 1; });
    var has = String(st.has || "").toLowerCase();
    var out = doc.items.filter(function (it) {
      if (!it.ax || !on[it.pg]) return false;
      if (ids.length && !idSet[it.id]) return false;
      var k = kindOf(it);
      if (st.what ? k !== st.what : k === "bg") return false;
      if (has && textOf(it).toLowerCase().indexOf(has) < 0) return false;
      return true;
    });
    out.sort(function (a, b) { return on[a.pg] - on[b.pg] || a.z - b.z || (a.id < b.id ? -1 : 1); });
    return out;
  }
  // A locked element is moved or removed only when named by id.
  function movable(it, st) { return !it.lock || idList(st.ids).indexOf(it.id) >= 0; }

  // ---------- 3. Applying ----------
  function r2(v) { return Math.round(v * 100) / 100; }
  function toPt(doc, v) { return v * (PT_PER[doc.setup && doc.setup.unit] || 1); }
  function lc(c) { return typeof c === "string" ? c.toLowerCase() : c; }
  function setOpt(o, k, v, def) { if (v === def || v === undefined) delete o[k]; else o[k] = v; }
  function flag(o, k, v) { if (v === "on") o[k] = 1; else if (v === "off") delete o[k]; }
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function finder(st) {
    var src = esc(st.find);
    if (st.word) src = "(?<![\\p{L}\\p{N}_])" + src + "(?![\\p{L}\\p{N}_])";
    return new RegExp(src, "gu" + (st.cs ? "" : "i"));
  }
  function swap(s, rx, repl) {
    if (typeof s !== "string" || !s) return s;
    return s.replace(rx, function () { return repl; }).slice(0, 5000);
  }
  function stamp(ent, nw) { ent.m = Math.max(nw, (ent.m || 0) + 1); }
  function newId(env, pre) {
    if (env.newId) return env.newId(pre);
    return pre + "-" + Math.random().toString(36).slice(2, 14);
  }

  // AT-PIC: ext (R39) helpers. A field left in ext only while it holds something.
  function extSet(it, k, v) {
    if (v) { if (!it.ext) it.ext = {}; it.ext[k] = v; return; }
    if (!it.ext) return;
    delete it.ext[k];
    if (!Object.keys(it.ext).length) delete it.ext;
  }
  // A radial gradient is the gradient's own stops (ax.js gradOf, ext.gs
  // r 1) over ax.g; linear drops them. Touched only when the command
  // names the gradient (gtype, grad, cx, cy).
  function setGradType(it, st) {
    var g = it.ax.g, was = it.ext && it.ext.gs;
    if (!g) { extSet(it, "gs", null); return; }
    if (!st.gtype && !st.grad && st.cx === null && st.cy === null) return;
    var rad = st.gtype ? st.gtype === "radial" : !!(was && was.r === 1);
    if (!rad) { if (was && (st.gtype || st.grad)) extSet(it, "gs", null); return; }
    var c = was && Array.isArray(was.c) && was.c.length === 2 ? was.c.slice() : [0.5, 0.5];
    if (st.cx !== null && st.cx !== undefined) c[0] = st.cx / 100;
    if (st.cy !== null && st.cy !== undefined) c[1] = st.cy / 100;
    extSet(it, "gs", { c: c, r: 1, st: [[0, g.a], [1, g.b]] });       // the stored (sorted) key order
  }
  // AT-PIC: a drop shadow or glow (photofx.js ext.pfx.sh, its key order)
  function setShadow(it, st) {
    var any = st.shadow_kind || st.shadow_c || [st.shadow_op, st.shadow_blur, st.shadow_d, st.shadow_ang].some(function (v) { return v !== null && v !== undefined; });
    if (!any) return;
    var pfx = it.ext && it.ext.pfx && typeof it.ext.pfx === "object" ? JSON.parse(JSON.stringify(it.ext.pfx)) : {};
    if (st.shadow_kind === "none") delete pfx.sh;
    else {
      var old = pfx.sh && SHADOWS.indexOf(pfx.sh.t) >= 0 ? pfx.sh : null, ty = st.shadow_kind || (old ? old.t : "drop"), d = SH_DEF[ty];
      var o = old && old.t === ty ? old : d;
      function v(f, k) { return st[f] !== null && st[f] !== undefined ? st[f] : o[k]; }
      // keys in the stored (sorted) order, so the same command twice changes nothing
      var sh = { ang: ty === "glow" ? 0 : v("shadow_ang", "ang"), bl: v("shadow_blur", "bl"), c: st.shadow_c || o.c, d: ty === "glow" ? 0 : v("shadow_d", "d"), op: v("shadow_op", "op"), t: ty };
      pfx.sh = sh;
    }
    extSet(it, "pfx", Object.keys(pfx).length ? pfx : null);
  }

  function editItem(it, st, doc) {
    var ax = it.ax, k = ax.k, p;
    switch (st.op) {
      case "replace": {
        var rx = finder(st);
        if (k === "text") ax.tx = swap(ax.tx, rx, st.repl);
        if (k === "table" && ax.tb && Array.isArray(ax.tb.rows)) {
          ax.tb.rows = ax.tb.rows.map(function (r) { return (r || []).map(function (c) { return swap(c, rx, st.repl); }); });
        }
        break;
      }
      case "settext":
        if (k === "text") ax.tx = st.text;
        break;
      case "textstyle":
        if (k !== "text" && k !== "table") break;
        if (st.font) {
          setOpt(ax, "font", st.font, k === "table" ? TEXT_DEF.font : undefined);
          dropOwnFont(it);
        }
        if (st.size !== null) setOpt(ax, "size", st.size, k === "table" ? TABLE_SIZE : undefined);
        if (st.c) ax.fc = st.c;
        if (st.align) {
          if (k === "text") setOpt(ax, "al", st.align, TEXT_DEF.al);
          else if (st.align !== "j") setOpt(ax, "al", st.align, "l");
        }
        if (k === "text") {
          flag(ax, "b", st.bold); flag(ax, "i", st.ital); flag(ax, "u", st.under); flag(ax, "caps", st.caps);
          if (st.lh !== null) setOpt(ax, "lh", st.lh, TEXT_DEF.lh);
          if (st.track !== null) setOpt(ax, "tr", st.track, 0);
          if (st.curve !== null) setOpt(ax, "cv", st.curve, 0);
          // TFX-OL (Chris 2026-12-05): the outline goes with any effect, so
          // "none" takes the effect away and keeps the outline
          var tfx = ax.tfx && typeof ax.tfx === "object" ? JSON.parse(JSON.stringify(ax.tfx)) : { type: "none" };
          if (st.effect) tfx.type = st.effect;
          if (st.outline_w !== null && st.outline_w !== undefined) tfx.ow = st.outline_w;
          else if (st.outline && !(tfx.ow > 0)) tfx.ow = 30;
          if (st.outline) tfx.oc = st.outline;
          if (tfx.type === "none" && !(tfx.ow > 0)) delete ax.tfx;
          else if (st.effect || st.outline || (st.outline_w !== null && st.outline_w !== undefined)) {
            if (!(tfx.ow > 0)) { delete tfx.ow; delete tfx.oc; }
            ax.tfx = tfx;
          }
        }
        break;
      case "recolor":
        ["fc", "sc"].forEach(function (f) { if (lc(ax[f]) === st.from) ax[f] = st.to; });
        if (ax.g) ["a", "b"].forEach(function (f) { if (lc(ax.g[f]) === st.from) ax.g[f] = st.to; });
        if (ax.tb) ["ac", "bf", "cf"].forEach(function (f) { if (lc(ax.tb[f]) === st.from) ax.tb[f] = st.to; });
        if (ax.tfx && lc(ax.tfx.color) === st.from) ax.tfx.color = st.to;
        if (ax.tfx && ax.tfx.ow > 0 && lc(ax.tfx.oc) === st.from) ax.tfx.oc = st.to;
        if (it.ext && it.ext.gs && Array.isArray(it.ext.gs.st)) it.ext.gs.st.forEach(function (x) { if (Array.isArray(x) && lc(x[1]) === st.from) x[1] = st.to; });   // a gradient's own stops follow
        if (it.ext && it.ext.pfx && it.ext.pfx.sh && lc(it.ext.pfx.sh.c) === st.from) it.ext.pfx.sh.c = st.to;
        break;
      case "colors":
        if (st.fill) {
          if (k === "icon" || k === "line") ax.sc = st.fill;
          else if (k !== "photo") ax.fc = st.fill;
        }
        if (k === "shape") {
          var g0 = ax.g;
          if (st.grad) {
            ax.g = { a: st.fill || ax.fc || (g0 && g0.a) || "#000000", b: st.grad, ang: st.ang !== null ? st.ang : g0 ? g0.ang : 90 };
            if (g0 && g0.oa !== undefined) ax.g.oa = g0.oa;
            if (g0 && g0.ob !== undefined) ax.g.ob = g0.ob;
          } else if (st.fill) delete ax.g;
          else if (st.ang !== null && ax.g) ax.g.ang = st.ang;
          // GRAD-OP: each end's opacity in percent (100 = solid)
          if (ax.g) [["grad_from_opacity", "oa"], ["grad_to_opacity", "ob"]].forEach(function (p) {
            if (st[p[0]] === null || st[p[0]] === undefined) return;
            if (st[p[0]] < 100) ax.g[p[1]] = st[p[0]]; else delete ax.g[p[1]];
          });
          setGradType(it, st);
        }
        if (st.stroke && (k === "shape" || k === "table")) ax.sc = st.stroke;
        if (st.sw !== null && k !== "photo" && k !== "text") it.sw = st.sw;
        break;
      case "photo":
        if (k !== "photo") break;
        if (st.flt) setOpt(ax, "flt", st.flt, "none");
        var adj = ax.adj && typeof ax.adj === "object" ? JSON.parse(JSON.stringify(ax.adj)) : {}, any = false;
        ADJ.forEach(function (a) { if (st[a] !== null && st[a] !== undefined) { adj[a] = st[a]; any = true; } });
        if (any) {
          if (ADJ.every(function (a) { return !adj[a]; })) delete ax.adj;
          else ax.adj = adj;
        }
        if (st.fit) it.fit = st.fit;
        if (st.shape) setOpt(ax, "shp", st.shape, "rect");
        if (st.round !== null) setOpt(ax, "rd", st.round, RD_DEF);
        if (st.flip === "h") ax.flh = 1;
        else if (st.flip === "v") ax.flv = 1;
        else if (st.flip === "none") { delete ax.flh; delete ax.flv; }
        setShadow(it, st);
        break;
      case "place": {
        if (!movable(it, st) || ax.bg) break;
        var W = doc.setup.w, H = doc.setup.h, ow = it.w, oh = it.h;
        if (st.pct !== null) {
          p = st.pct / 100;
          var cx = it.x + it.w / 2, cy = it.y + it.h / 2;
          it.w = r2(it.w * p); it.h = r2(it.h * p);
          it.x = r2(cx - it.w / 2); it.y = r2(cy - it.h / 2);
          if (k === "text" || k === "table" || k === "chart") ax.size = r2(Math.min(2000, Math.max(2, (ax.size || (k === "table" ? TABLE_SIZE : k === "chart" ? 12 : TEXT_DEF.size)) * p)));
        }
        if (st.w !== null) {
          it.w = r2(toPt(doc, st.w));
          if (st.h === null && (k === "photo" || k === "icon") && ow) it.h = r2(oh * it.w / ow);
        }
        if (st.h !== null && k !== "text") {
          it.h = r2(toPt(doc, st.h));
          if (st.w === null && (k === "photo" || k === "icon") && oh) it.w = r2(ow * it.h / oh);
        }
        if (st.x !== null) it.x = r2(toPt(doc, st.x));
        if (st.y !== null) it.y = r2(toPt(doc, st.y));
        if (st.dx !== null) it.x = r2(it.x + toPt(doc, st.dx));
        if (st.dy !== null) it.y = r2(it.y + toPt(doc, st.dy));
        if (st.pos) {
          var g = st.gap !== null ? toPt(doc, st.gap) : 0, ps = st.pos;
          it.x = r2(/l$/.test(ps) ? g : /r$/.test(ps) ? W - it.w - g : (W - it.w) / 2);
          it.y = r2(/^t/.test(ps) ? g : /^b/.test(ps) ? H - it.h - g : (H - it.h) / 2);
        }
        if (st.rot !== null) it.rot = st.rot;
        if (st.opacity !== null) it.op = st.opacity;
        break;
      }
      case "animate":
        if (ax.bg) break;
        if (st.anim === "none") delete ax.an;
        else if (st.anim !== "type" || k === "text") ax.an = st.anim;
        // a Canva-style animation (ext.anim, CV-A) gives way to the one asked for
        if (it.ext && it.ext.anim && (st.anim === "none" || ax.an === st.anim)) { delete it.ext.anim; if (!Object.keys(it.ext).length) delete it.ext; }
        break;
      case "arrange":
        if (st.lock) { if (st.lock === "on") it.lock = 1; else it.lock = 0; }
        if (st.hide) { if (st.hide === "on") it.hide = 1; else it.hide = 0; }
        break;
    }
  }

  // Stacking order on one page (page backgrounds stay at the bottom).
  function arrange(doc, list, order) {
    var byPg = {};
    list.forEach(function (it) { if (!it.ax.bg) (byPg[it.pg] = byPg[it.pg] || []).push(it); });
    Object.keys(byPg).forEach(function (pg) {
      var mine = byPg[pg], ids = {};
      mine.forEach(function (it) { ids[it.id] = 1; });
      var others = doc.items.filter(function (it) { return it.pg === pg && !ids[it.id] && !(it.ax && it.ax.bg); }).sort(function (a, b) { return a.z - b.z; });
      if (order === "front" || order === "back") {
        var top = others.length ? others[others.length - 1].z : 0, low = others.length ? others[0].z : 1;
        mine.forEach(function (it, i) { it.z = order === "front" ? top + 1 + i : low - mine.length + i; });
        return;
      }
      mine.forEach(function (it) {
        var all = doc.items.filter(function (x) { return x.pg === pg && !(x.ax && x.ax.bg); }).sort(function (a, b) { return a.z - b.z || (a.id < b.id ? -1 : 1); });
        var i = all.indexOf(it);
        if (order === "forward" && i < all.length - 1) it.z = i + 2 < all.length ? r2((all[i + 1].z + all[i + 2].z) / 2) : all[i + 1].z + 1;
        if (order === "backward" && i > 0) it.z = i - 2 >= 0 ? r2((all[i - 1].z + all[i - 2].z) / 2) : all[i - 1].z - 1;
      });
    });
  }
  function alignAll(doc, list, st) {
    var W = doc.setup.w, H = doc.setup.h, byPg = {};
    list.forEach(function (it) { if (!it.ax.bg && movable(it, st)) (byPg[it.pg] = byPg[it.pg] || []).push(it); });
    Object.keys(byPg).forEach(function (pg) {
      var L = byPg[pg];
      if (st.rel === "sel" && L.length < 2) return;
      var x0 = st.rel === "page" ? 0 : Math.min.apply(null, L.map(function (it) { return it.x; }));
      var x1 = st.rel === "page" ? W : Math.max.apply(null, L.map(function (it) { return it.x + it.w; }));
      var y0 = st.rel === "page" ? 0 : Math.min.apply(null, L.map(function (it) { return it.y; }));
      var y1 = st.rel === "page" ? H : Math.max.apply(null, L.map(function (it) { return it.y + it.h; }));
      L.forEach(function (it) {
        if (st.edge === "l") it.x = r2(x0);
        if (st.edge === "c") it.x = r2((x0 + x1 - it.w) / 2);
        if (st.edge === "r") it.x = r2(x1 - it.w);
        if (st.edge === "t") it.y = r2(y0);
        if (st.edge === "m") it.y = r2((y0 + y1 - it.h) / 2);
        if (st.edge === "b") it.y = r2(y1 - it.h);
      });
      if (st.dist && L.length >= (st.rel === "page" ? 1 : 3)) {
        var h = st.dist === "h", s = L.slice().sort(function (a, b) { return h ? a.x - b.x : a.y - b.y; });
        var size = s.reduce(function (n, it) { return n + (h ? it.w : it.h); }, 0);
        var from = st.rel === "page" ? (h ? 0 : 0) : h ? s[0].x : s[0].y;
        var to = st.rel === "page" ? (h ? W : H) : h ? s[s.length - 1].x + s[s.length - 1].w : s[s.length - 1].y + s[s.length - 1].h;
        var gap = st.rel === "page" ? (to - from - size) / (s.length + 1) : (to - from - size) / (s.length - 1);
        var at = st.rel === "page" ? from + gap : from;
        s.forEach(function (it) {
          if (h) it.x = r2(at); else it.y = r2(at);
          at += (h ? it.w : it.h) + gap;
        });
      }
    });
  }

  function newPagePos(pages, idx) {
    var cur = pages[idx], next = pages[idx + 1];
    return cur ? (next ? (cur.pos + next.pos) / 2 : cur.pos + 1024) : 0;
  }
  function bgOf(doc, pg) {
    for (var i = 0; i < doc.items.length; i++) if (doc.items[i].pg === pg && doc.items[i].ax && doc.items[i].ax.bg) return doc.items[i];
    return null;
  }
  function addBackground(doc, pg, colour, env) {
    if (env.addBackground) return env.addBackground(doc, pg, colour, env.now);
    var b = { id: newId(env, "it"), m: env.now, t: "rect", pg: pg, x: 0, y: 0, w: doc.setup.w, h: doc.setup.h, z: -1e9, lock: 1, ax: { k: "shape", bg: 1, shp: "rect", fc: colour } };
    doc.items.push(b);
    return b;
  }
  function note(env, code) { if (env.notes && env.notes.indexOf(code) < 0) env.notes.push(code); }

  function pageCmd(doc, st, env) {
    var nw = env.now, pages = pagesOf(doc), n = 0;
    switch (st.op) {
      case "pages": {
        var room = MAX_PAGES - pages.length, cnt = Math.min(st.n, room);
        if (cnt < st.n) note(env, "maxPages");
        if (cnt <= 0 || !pages.length) return 0;
        var ref = st.at === "end" ? pages.length - 1 : Math.min(pages.length, Math.max(1, st.page || (st.at === "before" ? 1 : pages.length))) - 1;
        var src = pages[ref];
        var lo = st.at === "before" ? (ref > 0 ? pages[ref - 1].pos : src.pos - 1024) : src.pos;
        var hi = st.at === "before" ? src.pos : (pages[ref + 1] ? pages[ref + 1].pos : src.pos + 1024 * (cnt + 1));
        var srcBg = bgOf(doc, src.id);
        for (var i = 0; i < cnt; i++) {
          var p = { id: newId(env, "pg"), m: nw, pos: lo + (hi - lo) * (i + 1) / (cnt + 1), ms: "" };
          doc.pages.push(p);
          n++;
          if (st.dup) {
            doc.items.filter(function (it) { return it.pg === src.id; }).sort(function (a, b) { return a.z - b.z; }).forEach(function (s) {
              var c = JSON.parse(JSON.stringify(s));
              c.id = newId(env, "it"); c.m = nw; c.pg = p.id;
              var cn = env.normItem ? env.normItem(c) : c;
              if (cn) doc.items.push(cn);
            });
          } else {
            var b = addBackground(doc, p.id, srcBg && srcBg.ax.fc ? srcBg.ax.fc : "#ffffff", env);
            if (b && srcBg && srcBg.ax.g) b.ax.g = JSON.parse(JSON.stringify(srcBg.ax.g));
          }
        }
        return n;
      }
      case "delpages": {
        var a = st.first, z = st.last || st.first, gone = {};
        if (z < a) { var t = a; a = z; z = t; }
        pages.forEach(function (p, i) { if (i + 1 >= a && i + 1 <= z) gone[p.id] = 1; });
        var k = Object.keys(gone).length;
        if (!k) return 0;
        if (k >= pages.length) { note(env, "lastPage"); return 0; }
        doc.items.forEach(function (it) { if (gone[it.pg]) doc.tombs[it.id] = nw; });
        doc.items = doc.items.filter(function (it) { return !gone[it.pg]; });
        doc.pages = doc.pages.filter(function (p) { if (gone[p.id]) { doc.tombs[p.id] = nw; return false; } return true; });
        return k;
      }
      case "movepage": {
        var from = st.page - 1, to = Math.min(pages.length, st.dest) - 1;
        if (from < 0 || from >= pages.length || to < 0 || from === to) return 0;
        var mv = pages[from], rest = pages.filter(function (p) { return p !== mv; });
        var before = rest[to - 1], after = rest[to];
        var pos = !before ? after.pos - 1024 : !after ? before.pos + 1024 : (before.pos + after.pos) / 2;
        var pg = null;
        doc.pages.forEach(function (p) { if (p.id === mv.id) pg = p; });
        pg.pos = pos;
        stamp(pg, nw);
        return 1;
      }
      case "bg": {
        var set = pageSet(st.pages, pages.length) || {};
        pages.forEach(function (p, i) {
          if (!set[i]) return;
          var b = bgOf(doc, p.id);
          // AT-PIC: a picture as the background (as Atelier's «Use as background»)
          if (st.path) { n += picBg(doc, p.id, b, st, env); return; }
          if (b && b.ax.k !== "shape") {
            if (st.blur !== null && !st.fill && !st.grad) {
              var was = JSON.stringify(b);
              blurOf(b, st.blur);
              if (JSON.stringify(b) !== was) { stamp(b, nw); n++; }
            } else note(env, "photoBg");
            return;
          }
          if (!st.fill && !st.grad && !(b && b.ax.g)) return;      // gtype, cx, cy: an existing gradient
          if (!b) { b = addBackground(doc, p.id, st.fill || "#ffffff", env); if (!b) return; n++; }
          var before = JSON.stringify(b);
          if (st.fill) b.ax.fc = st.fill;
          if (st.grad) b.ax.g = { a: st.fill || b.ax.fc || "#ffffff", b: st.grad, ang: st.ang !== null ? st.ang : b.ax.g ? b.ax.g.ang : 90 };
          else if (st.fill) delete b.ax.g;
          setGradType(b, st);
          if (JSON.stringify(b) !== before) { stamp(b, nw); n++; }
        });
        return n;
      }
      case "pagetime": {
        var on = pageSet(st.pages, pages.length) || {};
        pages.forEach(function (p, i) {
          if (!on[i]) return;
          var b = bgOf(doc, p.id);
          if (!b) { b = addBackground(doc, p.id, "#ffffff", env); if (!b) return; }
          var was = JSON.stringify(b);
          if (st.secs !== null) setOpt(b.ax, "dur", st.secs, DUR_DEF);
          if (st.trans) setOpt(b.ax, "ptr", st.trans, PTR_DEF);
          if (JSON.stringify(b) !== was) { stamp(b, nw); n++; }
        });
        return n;
      }
      case "add": return addCmd(doc, st, env);
      case "brand": return brandCmd(doc, st, env);
      case "resize": {
        if (st.copies) return st.sizes.length;
        if (!env.relaid) return 1;
        var z = ptSize(st.sizes[0]), r = env.relaid(doc, z.w, z.h, z.unit);
        doc.setup = r.setup; doc.items = r.items;
        stamp(doc, nw);
        doc.items.forEach(function (it) { stamp(it, nw); });
        return 1;
      }
      case "export": case "create": case "duplicate": case "delete": return 0;   // AT-DUP: done by assist.js
      case "bleed": {
        if (!doc.setup || doc.setup.unit !== "mm") { note(env, "screenBleed"); return 0; }
        var v = r2(st.mm * PT_PER.mm);
        if (Math.abs((doc.setup.bleed || 0) - v) < 0.01) return 0;
        doc.setup.bleed = v;
        stamp(doc, nw);
        return 1;
      }
      case "rename":
        if (doc.name === st.title) return 0;
        doc.name = st.title;
        stamp(doc, nw);
        return 1;
      case "checkfix": {
        // DCHK-1 in check.js: env.check (Atelier) or the global one
        var CK = env.check || (typeof AtelierCheck !== "undefined" ? AtelierCheck : null);
        if (!CK) return 0;
        var fixed = 0, ce = { textHeight: env.textHeight, touch: function (it) { stamp(it, nw); } };
        CK.run(doc).filter(function (f) { return f.fix; }).forEach(function (f) { if (CK.fix(doc, f, ce)) fixed++; });
        return fixed;
      }
      case "translate":
        // Atelier translates (assist.js, translate.js); here: the texts it would change
        return (doc.items || []).filter(function (it) { return it.ax && it.ax.k === "text" && String(it.ax.tx || "").trim(); }).length;
    }
    return 0;
  }

  // AT-PIC: a photo's blur slider (photo command's adj.blur)
  function blurOf(it, v) {
    var adj = it.ax.adj && typeof it.ax.adj === "object" ? JSON.parse(JSON.stringify(it.ax.adj)) : {};
    adj.blur = v;
    if (ADJ.every(function (a) { return !adj[a]; })) delete it.ax.adj; else it.ax.adj = adj;
  }
  // The picture env.pics holds for a path (Atelier read it first), or
  // null; without env.pics (the Assistant's preview) a stand-in.
  function picFor(env, path) {
    var key = String(path || "").trim();
    if (!env.pics) return { a: "", iw: 0, ih: 0, nm: key.slice(key.lastIndexOf("/") + 1), dry: 1 };
    var p = env.pics[key];
    if (!p || !p.a) { note(env, "noPicture"); return null; }
    return p;
  }
  function picBg(doc, pg, old, st, env) {
    var pic = picFor(env, st.path);
    if (!pic) return 0;
    if (pic.dry) return 1;
    var spec = { k: "photo", bg: 1, a: pic.a, iw: pic.iw, ih: pic.ih, nm: pic.nm || "", x: 0, y: 0, w: doc.setup.w, h: doc.setup.h, fit: "fill", z: -1e9, lock: 1 };
    var it = null;
    if (env.addItem) it = env.addItem(doc, pg, spec, env.now);
    else {
      it = { id: newId(env, "it"), m: env.now, t: "rect", pg: pg, x: 0, y: 0, w: spec.w, h: spec.h, z: -1e9, lock: 1, a: pic.a, nm: spec.nm, iw: pic.iw, ih: pic.ih, fit: "fill", ax: { k: "photo", bg: 1 } };
      doc.items.push(it);
    }
    if (!it) return 0;
    if (st.blur) { blurOf(it, st.blur); stamp(it, env.now); }
    if (old) { doc.items = doc.items.filter(function (x) { return x !== old; }); doc.tombs[old.id] = env.now; }
    return 1;
  }

  // A size of resize / create in points, and the design unit.
  function ptSize(z) { var mm = z.u === "mm"; return { w: r2(mm ? z.w * PT_PER.mm : z.w), h: r2(mm ? z.h * PT_PER.mm : z.h), unit: mm ? "mm" : "pt" }; }

  // add: one new element; left-out sizes and positions are sensible.
  function addCmd(doc, st, env) {
    var pages = pagesOf(doc);
    if (!pages.length) return 0;
    var pg = pages[Math.min(pages.length, st.page || 1) - 1], W = doc.setup.w, H = doc.setup.h, k = st.what;
    if (k === "photo") return addPhoto(doc, pg, st, env);
    var w = st.w !== null ? toPt(doc, st.w) : k === "text" ? W * 0.8 : k === "line" ? W * 0.5 : Math.min(W, H) * (k === "icon" ? 0.15 : 0.3);
    var h = st.h !== null ? toPt(doc, st.h) : k === "line" ? 0 : k === "text" ? (st.size || TEXT_DEF.size) * 1.3 : w;
    var spec = { k: k, x: r2(st.x !== null ? toPt(doc, st.x) : (W - w) / 2), y: r2(st.y !== null ? toPt(doc, st.y) : (H - h) / 2), w: r2(w), h: r2(h) };
    if (k === "text") {
      // what the command leaves out comes from My style (env.look, Atelier only)
      var lk = env.look ? env.look(doc, String(st.text || "").length <= 40 ? "title" : "body") : null;
      spec.tx = st.text; spec.font = st.font || (lk && lk.font) || TEXT_DEF.font; spec.size = st.size || (lk && lk.size) || TEXT_DEF.size;
      if (!st.font && lk && lk.fam) spec.ext = { fam: lk.fam };
      if (st.c) spec.fc = st.c;
      else if (lk && lk.fc) spec.fc = lk.fc;
      if (st.align) spec.al = st.align;
      if (st.bold === "on") spec.b = 1;
    } else if (k === "shape") {
      spec.shp = st.shape || "rect"; spec.fc = st.fill || st.c || "#cccccc";
    } else {
      if (k === "icon") {
        // PK-G (wave 4): an icon of a downloaded pack comes as { ico, ext: { ip }, sw, cr }
        var fi = env.findIcon ? env.findIcon(st.icon) : "star";
        if (fi && typeof fi === "object" && fi.ext && fi.ext.ip) { spec.ico = fi.ico; spec.ext = { ip: fi.ext.ip }; if (typeof fi.sw === "number") spec.sw = fi.sw; if (fi.cr) spec.cr = fi.cr; }
        else spec.ico = typeof fi === "string" && fi ? fi : "star";
      }
      spec.sc = st.c || st.fill || "#000000";
    }
    if (k === "text" && st.h === null && spec.size !== (st.size || TEXT_DEF.size)) {   // the style's size: the box follows
      spec.h = r2(spec.size * 1.3);
      if (st.y === null) spec.y = r2((H - spec.h) / 2);
    }
    if (st.anim && st.anim !== "none" && !(st.anim === "type" && k !== "text")) spec.an = st.anim;
    var it;
    if (env.addItem) it = env.addItem(doc, pg.id, spec, env.now);
    else {
      it = { id: newId(env, "it"), m: env.now, t: k === "line" ? "line" : "rect", pg: pg.id, x: spec.x, y: spec.y, w: spec.w, h: spec.h, z: 1, ax: {} };
      Object.keys(spec).forEach(function (f) { if (["x", "y", "w", "h", "ext"].indexOf(f) < 0) it.ax[f] = spec[f]; });
      if (spec.ext) it.ext = spec.ext;
      doc.items.push(it);
    }
    if (!it) return 0;
    addLook(doc, it, st, env);
    return 1;
  }
  // AT-ADD2: what add takes of textstyle and place, set as those set it;
  // a text's box follows its new look (height, centred when y was left out)
  function addLook(doc, it, st, env) {
    var styled = it.ax && it.ax.k === "text" && ADD_TEXT.some(function (k) { return given(st[k]); });
    if (styled) {
      var ts = { op: "textstyle" };
      Object.keys(CATALOG.textstyle.args).forEach(function (k) {
        var sp = CATALOG.textstyle.args[k];
        ts[k] = ADD_TEXT.indexOf(k) >= 0 && given(st[k]) ? st[k] : sp.def !== undefined ? sp.def : null;
      });
      editItem(it, ts, doc);
      if (env.textHeight && st.h === null) {
        it.h = r2(env.textHeight(it));
        if (st.y === null) it.y = r2((doc.setup.h - it.h) / 2);
      }
    }
    if (st.opacity !== null && st.opacity !== undefined && st.opacity !== 100) it.op = st.opacity;
    if (st.rot !== null && st.rot !== undefined && st.rot !== 0) it.rot = st.rot;
  }

  // AT-PIC: a picture file as a new photo. w or h alone keeps its
  // proportions; neither: 60% of the page at most; the photo fields
  // (mask, shadow, blur…) as the photo command sets them.
  function addPhoto(doc, pg, st, env) {
    var pic = picFor(env, st.path);
    if (!pic) return 0;
    if (pic.dry) return 1;
    var W = doc.setup.w, H = doc.setup.h, iw = pic.iw || 1, ih = pic.ih || 1, w, h;
    if (st.w !== null && st.h !== null) { w = toPt(doc, st.w); h = toPt(doc, st.h); }
    else if (st.w !== null) { w = toPt(doc, st.w); h = w * ih / iw; }
    else if (st.h !== null) { h = toPt(doc, st.h); w = h * iw / ih; }
    else { var k = Math.min(W * 0.6 / iw, H * 0.6 / ih); w = iw * k; h = ih * k; }
    var spec = { k: "photo", a: pic.a, iw: pic.iw, ih: pic.ih, nm: pic.nm || "", fit: "fill",
      x: r2(st.x !== null ? toPt(doc, st.x) : (W - w) / 2), y: r2(st.y !== null ? toPt(doc, st.y) : (H - h) / 2), w: r2(w), h: r2(h) };
    if (st.anim && st.anim !== "none" && st.anim !== "type") spec.an = st.anim;
    var it;
    if (env.addItem) it = env.addItem(doc, pg.id, spec, env.now);
    else {
      it = { id: newId(env, "it"), m: env.now, t: "rect", pg: pg.id, x: spec.x, y: spec.y, w: spec.w, h: spec.h, z: 1, a: spec.a, nm: spec.nm, iw: spec.iw, ih: spec.ih, fit: "fill", ax: { k: "photo" } };
      if (spec.an) it.ax.an = spec.an;
      doc.items.push(it);
    }
    if (!it) return 0;
    editItem(it, Object.assign({}, st, { op: "photo" }), doc);
    addLook(doc, it, st, env);
    if (env.normItem) {
      var n = env.normItem(it), i = doc.items.indexOf(it);
      if (n && i >= 0) { doc.items[i] = n; it = n; }
    }
    if (env.added) env.added.push({ it: it, cut: !!st.cutout });
    return 1;
  }

  // brand: the brand kit's fonts and colours (env.brand: the kit).
  var KEEP_COLORS = { "#ffffff": 1, "#000000": 1 };
  // a font set by a command replaces an own font (ax.js ext.fam)
  function dropOwnFont(it) {
    if (!it.ext) return;
    delete it.ext.fam;
    if (Array.isArray(it.ext.runs)) {                    // and the runs' own fonts (ext.runs)
      it.ext.runs.forEach(function (r) { if (r) delete r.fam; });
      if (it.ext.runs.every(function (r) { return !r || (r.b === undefined && r.i === undefined); })) delete it.ext.runs;
    }
    if (!Object.keys(it.ext).length) delete it.ext;
  }

  function brandCmd(doc, st, env) {
    var kit = env.brand;
    if (!kit) { note(env, "noBrand"); return 0; }
    var fonts = kit.fonts || {}, cols = (kit.colors || []).map(function (x) { return lc(x.c); }).filter(Boolean);
    var before = {};
    doc.items.forEach(function (it) { before[it.id] = JSON.stringify(it); });
    if (st.fonts && (fonts.h || fonts.t)) {
      var texts = doc.items.filter(function (it) { return it.ax && it.ax.k === "text"; });
      var max = Math.max.apply(null, [0].concat(texts.map(function (it) { return it.ax.size || TEXT_DEF.size; })));
      texts.forEach(function (it) {
        var sz = it.ax.size || TEXT_DEF.size, slot = sz >= max * 0.75 ? (fonts.h ? "h" : "t") : sz >= max * 0.5 && fonts.s ? "s" : fonts.t ? "t" : "";
        var f = slot && fonts[slot];
        if (!f || !f.f) return;
        setOpt(it.ax, "font", f.f, undefined);
        dropOwnFont(it);
        if (f.b) it.ax.b = 1; else delete it.ax.b;
      });
    } else if (st.fonts) note(env, "noBrandFonts");
    if (st.palette && cols.length) {
      var count = {}, seen = function (c) { c = lc(c); if (c && !KEEP_COLORS[c]) count[c] = (count[c] || 0) + 1; };
      doc.items.forEach(function (it) {
        var ax = it.ax || {};
        seen(ax.fc); seen(ax.sc);
        if (ax.g) { seen(ax.g.a); seen(ax.g.b); }
      });
      var used = Object.keys(count).sort(function (a, b) { return count[b] - count[a] || (a < b ? -1 : 1); }), map = {};
      used.slice(0, cols.length).forEach(function (c, i) { map[c] = cols[i]; });
      doc.items.forEach(function (it) {
        var ax = it.ax || {};
        ["fc", "sc"].forEach(function (f) { if (map[lc(ax[f])]) ax[f] = map[lc(ax[f])]; });
        if (ax.g) ["a", "b"].forEach(function (f) { if (map[lc(ax.g[f])]) ax.g[f] = map[lc(ax.g[f])]; });
      });
    } else if (st.palette) note(env, "noBrandColors");
    var n = 0;
    doc.items.forEach(function (it) {
      if (JSON.stringify(it) === before[it.id]) return;
      if (it.ax.k === "text" && env.textHeight) it.h = env.textHeight(it);
      stamp(it, env.now);
      n++;
    });
    return n;
  }

  // create: a new design (Atelier: env.newDesign = AX.newDesign).
  function makeNew(st, env) {
    var z = ptSize({ w: st.w, h: st.h, u: st.u }), name = st.title || "";
    if (env.newDesign) return env.newDesign({ name: name, w: z.w, h: z.h, unit: z.unit, pages: st.n || 1, bg: st.fill || "#ffffff" });
    var d = { id: "doc-new", m: env.now || 1, name: name, setup: { w: z.w, h: z.h, unit: z.unit, bleed: 0 }, pages: [], items: [], tombs: {} };
    for (var i = 0; i < (st.n || 1); i++) {
      var p = { id: "pg-new" + i, m: d.m, pos: (i + 1) * 1024, ms: "" };
      d.pages.push(p);
      addBackground(d, p.id, st.fill || "#ffffff", env);
    }
    return d;
  }

  // One command on a copy of a design → how many things changed.
  function apply(doc, st, env) {
    env = env || {};
    if (!env.now) env.now = Date.now();
    var nw = env.now;
    if (!doc.tombs) doc.tombs = {};
    if (!picks(st.op)) return pageCmd(doc, st, env);
    var list = pick(doc, st);
    if (st.op === "cutout") {
      return list.filter(function (it) { return it.ax.k === "photo" && !it.ax.vid && it.a && !/-cutout\.png$/i.test(it.nm || ""); }).length;
    }
    if (st.op === "colorize" || st.op === "enlarge") return list.filter(function (it) { return it.ax.k === "photo" && !it.ax.vid && it.a; }).length;
    if (st.op === "alttext") {
      var alt = String(st.text || "").replace(/\s+/g, " ").trim().slice(0, 1000), na = 0;
      list.forEach(function (it) {
        if (it.ax.k !== "photo" || it.ax.vid || !it.a) return;
        var had = it.ext && typeof it.ext.alt === "string" ? it.ext.alt : "";
        if (had === alt) return;
        if (alt) { if (!it.ext) it.ext = {}; it.ext.alt = alt; } else if (it.ext) delete it.ext.alt;
        stamp(it, nw);
        na++;
      });
      return na;
    }
    if (st.op === "outlines" || st.op === "topath") {             // vector wave V5: Atelier hands the work in env
      var ol = st.op === "outlines", fn = ol ? env.textOutline : env.toPath, done = 0;
      list.forEach(function (it) {
        if (!movable(it, st)) return;
        if (ol ? it.ax.k !== "text" || !String(it.ax.tx || "").trim() : it.ax.k !== "shape" || (it.ext && it.ext.pth)) return;
        done += fn ? (fn(doc, it, nw) ? 1 : 0) : 1;
      });
      return done;
    }
    if (st.op === "remove") {
      var gone = {};
      list.forEach(function (it) { if (movable(it, st)) gone[it.id] = 1; });
      var k = Object.keys(gone).length;
      if (k) {
        doc.items = doc.items.filter(function (it) { if (gone[it.id]) { doc.tombs[it.id] = nw; return false; } return true; });
      }
      if (k < list.length) note(env, "locked");
      return k;
    }
    var before = {};
    list.forEach(function (it) { before[it.id] = JSON.stringify(it); });
    if (st.op === "arrange" && st.order) arrange(doc, list, st.order);
    if (st.op === "align") alignAll(doc, list, st);
    else list.forEach(function (it) { editItem(it, st, doc); });
    var n = 0;
    list.forEach(function (it) {
      if (JSON.stringify(it) === before[it.id]) return;
      if (it.ax.k === "text" && env.textHeight && st.op !== "place" && st.op !== "align" && st.op !== "arrange") it.h = env.textHeight(it);
      else if (it.ax.k === "text" && env.textHeight && st.op === "place" && (st.pct !== null || st.w !== null)) it.h = env.textHeight(it);
      stamp(it, nw);
      n++;
    });
    return n;
  }

  // ---------- 4. For the Assistant ----------
  // Which designs a request is for. data: the stored Atelier data,
  // folders: the folder record, open: the id of the open (or last
  // opened) design. designs: open | named | folder | all; name: the
  // design's or folder's name.
  function norm(s) { return String(s || "").toLowerCase().replace(/\s+/g, " ").trim(); }
  function targets(data, folders, open, designs, name) {
    var docs = data && Array.isArray(data.docs) ? data.docs : [];
    if (designs === "new") return { ok: true, docs: [{ id: "", name: String(name || "") }], fresh: 1 };
    if (!docs.length) return { ok: false, err: "the user has no designs in Atelier yet" };
    var list = [];
    if (designs === "all") list = docs.slice();
    else if (designs === "named") {
      var q = norm(name);
      if (!q) return { ok: false, err: "give the design's name" };
      // AT-DUP (as Layout's AS-DUP, LY-IDS): a design is also named by its
      // id (read_in_app shows it), several by ids comma separated, and a
      // name two designs share is never taken as both of them
      var byId = docs.filter(function (d) { return d.id === String(name).trim(); });
      if (byId.length) return { ok: true, docs: [{ id: byId[0].id, name: byId[0].name || "" }] };
      var idl = String(name).split(",").map(function (x) { return x.trim(); }).filter(Boolean);
      if (idl.length > 1 && idl.every(function (x) { return /^doc-[A-Za-z0-9_-]{4,40}$/.test(x); })) {
        var seenI = {}, many = [];
        for (var ii = 0; ii < idl.length && ii < 60; ii++) {
          var hit = docs.filter(function (d) { return d.id === idl[ii]; })[0];
          if (!hit) return { ok: false, err: "no design has the id " + JSON.stringify(idl[ii]) };
          if (!seenI[hit.id]) { seenI[hit.id] = 1; many.push({ id: hit.id, name: hit.name || "" }); }
        }
        return { ok: true, docs: many };
      }
      list = docs.filter(function (d) { return norm(d.name) === q; });
      if (list.length > 1) {
        return { ok: false, err: list.length + " designs are called " + JSON.stringify(String(name).slice(0, 80)) + " (ids " + list.slice(0, 20).map(function (d) { return d.id; }).join(", ") +
          "); give the id of the one you mean as name (read_in_app shows each one), or several ids comma separated" };
      }
      if (!list.length) list = docs.filter(function (d) { return norm(d.name).indexOf(q) >= 0; });
      if (!list.length) return { ok: false, err: "no design is called " + JSON.stringify(String(name).slice(0, 80)) + "; designs: " + docs.slice(0, 30).map(function (d) { return JSON.stringify(d.name || "Untitled"); }).join(", ") };
      if (list.length > 1 && !docs.some(function (d) { return norm(d.name) === q; })) {
        return { ok: false, err: "several designs match " + JSON.stringify(String(name).slice(0, 80)) + ": " + list.slice(0, 20).map(function (d) { return JSON.stringify(d.name); }).join(", ") + "; give the whole name" };
      }
    } else if (designs === "folder") {
      var fq = norm(name), f = null;
      (folders && Array.isArray(folders.folders) ? folders.folders : []).forEach(function (x) { if (!f && norm(x.nm) === fq) f = x; });
      if (!f) return { ok: false, err: "no folder is called " + JSON.stringify(String(name || "").slice(0, 80)) };
      var place = folders.place || {};
      list = docs.filter(function (d) { return place[d.id] && place[d.id].f === f.id; });
      if (!list.length) return { ok: false, err: "the folder " + JSON.stringify(f.nm) + " is empty" };
    } else {
      var o = null;
      docs.forEach(function (d) { if (d.id === open) o = d; });
      if (!o) return { ok: false, err: "no design is open in Atelier; name the design (designs: named)" };
      list = [o];
    }
    return { ok: true, docs: list.map(function (d) { return { id: d.id, name: d.name || "" }; }) };
  }
  // What a list of commands would change, on copies: { n, d, per[{id,
  // name, n}], cut (photos for background removal), notes[] }
  // ctx: { brand } (the brand kit, for brand). made: copies and new
  // designs; files: designs exported.
  function preview(data, ids, steps, ctx) {
    var docs = data && Array.isArray(data.docs) ? data.docs : [], out = { n: 0, d: 0, per: [], cut: 0, made: 0, files: 0, notes: [] };
    // AT-DUP: delete removes whole designs (counted as removals, so the owner is asked)
    if (steps.length && steps[0].op === "delete") {
      out.rm = 0;
      ids.forEach(function (id) {
        var src = docs.filter(function (d) { return d.id === id; })[0];
        if (!src) return;
        out.n++; out.d++; out.rm++;
        out.per.push({ id: id, name: src.name || "", n: 1, pages: Array.isArray(src.pages) ? src.pages.length : 0, m: typeof src.m === "number" ? src.m : 0 });
      });
      out.del = 1;
      return out;
    }
    function run(w, list, name, id) {
      var k = 0, env = { now: 1, notes: out.notes, brand: ctx && ctx.brand || null };
      list.forEach(function (st) {
        var kind = CATALOG[st.op].kind;
        if (kind === "async") { out.cut += apply(w, st, env); return; }
        if (kind === "out") { out.files++; return; }
        if (kind === "size" && st.copies) { out.made += st.sizes.length; return; }
        if (kind === "copy") { out.made++; return; }
        k += apply(w, st, env);
      });
      out.n += k;
      if (k) out.d++;
      out.per.push({ id: id, name: name, n: k });
    }
    if (steps.length && steps[0].op === "create") {
      var nd = makeNew(steps[0], { now: 1, notes: out.notes });
      out.made++;
      run(nd, steps.slice(1), steps[0].title || "", "");
      return out;
    }
    ids.forEach(function (id) {
      var src = null;
      docs.forEach(function (d) { if (d.id === id) src = d; });
      if (!src) return;
      run(JSON.parse(JSON.stringify(src)), steps, src.name || "", id);
    });
    return out;
  }
  // A design for the AI: its pages and elements, without file data.
  var OUT_ITEMS = 300, OUT_TEXT = 300;
  function unitOf(doc) { return doc.setup && doc.setup.unit === "mm" ? "mm" : "px"; }
  function inUnit(doc, v) { return r2(v / (PT_PER[doc.setup && doc.setup.unit] || 1)); }
  // My style (atelier/style.js, AC4): the kind of a page shape (a copy
  // of style.js kindOf, kept equal by a test) and the summary of the
  // person's designs of that kind, from the stored profile.
  function styleKind(w, h) {
    var r = w > 0 && h > 0 ? w / h : 1;
    return r < 0.42 ? "bookmark" : r < 0.6 ? "9:16" : r < 0.72 ? "A portrait" : r < 0.88 ? "4:5" : r < 1.15 ? "square" : r < 1.9 ? "16:9" : "banner";
  }
  function styleOf(profile, kind) {
    var e = profile && profile.kinds && Object.prototype.hasOwnProperty.call(profile.kinds, kind) ? profile.kinds[kind] : null;
    return e && e.sum && typeof e.sum === "object" ? e.sum : null;
  }

  // GATE-DPI: a placed picture's resolution on the page, in pixels per
  // inch (the design's points are 1/72 inch), the same placement as
  // designkit/render.js imageRect: custom isc, fit = contain, else cover.
  function placedPpi(it) {
    var iw = it.iw || 0, ih = it.ih || 0;
    if (!(iw > 0 && ih > 0 && it.w > 0 && it.h > 0)) return 0;
    var sx, sy;
    if (it.fit === "custom") { sx = it.isc || 0; sy = it.ext && it.ext.iscy > 0 ? it.ext.iscy : sx; }
    else sx = sy = it.fit === "fit" ? Math.min(it.w / iw, it.h / ih) : Math.max(it.w / iw, it.h / ih);
    var s = Math.max(sx, sy);
    return s > 0 ? Math.round(72 / s) : 0;
  }
  function radialOf(it) { var g = it.ext && it.ext.gs; return !!(g && g.r === 1); }
  // style: the stored My style profile (optional)
  function outline(doc, style) {
    var pages = pagesOf(doc), n = 0, cut = false;
    var o = { id: doc.id, name: doc.name || "", size: inUnit(doc, doc.setup.w) + " × " + inUnit(doc, doc.setup.h) + " " + unitOf(doc), pages: [] };
    var my = styleOf(style, styleKind(doc.setup.w, doc.setup.h));
    if (my) o.style = my;
    if (unitOf(doc) === "mm") o.bleed_mm = r2((doc.setup.bleed || 0) / PT_PER.mm);
    pages.forEach(function (p, i) {
      var pg = { page: i + 1, elements: [] }, b = bgOf(doc, p.id);
      if (b) {
        if (b.ax.k === "photo") pg.background = "photo " + (b.nm || "") + (b.ax.adj && b.ax.adj.blur ? " (blur " + b.ax.adj.blur + ")" : "");
        else pg.background = b.ax.g ? (radialOf(b) ? "radial " : "") + "gradient " + b.ax.g.a + " → " + b.ax.g.b : b.ax.fc || "";
        if (b.ax.dur) pg.secs = b.ax.dur;
        if (b.ax.ptr) pg.transition = b.ax.ptr;
      }
      doc.items.filter(function (it) { return it.pg === p.id && it.ax && !it.ax.bg; }).sort(function (a, b2) { return a.z - b2.z; }).forEach(function (it) {
        if (n >= OUT_ITEMS) { cut = true; return; }
        n++;
        var ax = it.ax, e = { id: it.id, what: kindOf(it), x: inUnit(doc, it.x), y: inUnit(doc, it.y), w: inUnit(doc, it.w), h: inUnit(doc, it.h) };
        if (it.rot) e.rot = it.rot;
        if (it.op !== undefined && it.op !== 100) e.opacity = it.op;
        if (it.lock) e.locked = true;
        if (it.hide) e.hidden = true;
        var tx = textOf(it);
        if (ax.k === "text" || ax.k === "table") {
          e.text = tx.length > OUT_TEXT ? tx.slice(0, OUT_TEXT) + "…" : tx;
          e.font = (it.ext && typeof it.ext.fam === "string" && it.ext.fam) || ax.font || TEXT_DEF.font;
          e.size = ax.size || (ax.k === "table" ? TABLE_SIZE : TEXT_DEF.size);
          if (ax.fc) e.color = ax.fc;
          if (ax.b) e.bold = true;
          if (ax.i) e.italic = true;
          if (ax.al && ax.al !== "l") e.align = ax.al;
          if (ax.tfx && ax.tfx.type && ax.tfx.type !== "none") e.effect = ax.tfx.type;
          if (ax.tfx && ax.tfx.ow > 0) e.outline = ax.tfx.oc + " " + ax.tfx.ow;
        }
        if (ax.k === "photo") {
          if (it.nm) e.file = it.nm;
          // GATE-DPI (Chris 2026-12-05, gap 3): the picture's pixels and, on a
          // print design (mm), the dpi it prints at as placed (crop counts)
          if (it.iw > 0 && it.ih > 0) {
            e.pixels = it.iw + "x" + it.ih;
            var ppi = placedPpi(it);
            if (unitOf(doc) === "mm" && ppi) e.dpi = ppi;
          }
          if (ax.flt) e.filter = ax.flt;
          if (ax.shp) e.shape = ax.shp;
          var sh = it.ext && it.ext.pfx && it.ext.pfx.sh;
          if (sh && SHADOWS.indexOf(sh.t) >= 0) e.shadow = sh.t + " " + sh.c;
          if (ax.adj && ax.adj.blur) e.blur = ax.adj.blur;
        }
        if (ax.k === "shape") {
          e.shape = ax.shp || "rect";
          if (ax.fc) e.fill = ax.fc;
          if (ax.g) e.gradient = (radialOf(it) ? "radial " : "") + ax.g.a + (ax.g.oa !== undefined ? " " + ax.g.oa + "%" : "") + " → " + ax.g.b + (ax.g.ob !== undefined ? " " + ax.g.ob + "%" : "");
        }
        if ((ax.k === "icon" || ax.k === "line") && ax.sc) e.color = ax.sc;
        if (ax.an) e.animation = ax.an;
        pg.elements.push(e);
      });
      o.pages.push(pg);
    });
    if (cut) o.note = "Only the first " + OUT_ITEMS + " elements are listed.";
    return o;
  }

  var api = {
    CATALOG: CATALOG, ORDER: ORDER, GUIDE: GUIDE, MAX_STEPS: MAX_STEPS, FILTERS: FILTERS, SHAPES: SHAPES, EFFECTS: EFFECTS, ADJ: ADJ, WHAT: WHAT, POS: POS,
    ANIMS: ANIMS, TRANSITIONS: TRANSITIONS, SHADOWS: SHADOWS, SH_DEF: SH_DEF, GTYPES: GTYPES,
    check: check, pageSet: pageSet, pick: pick, apply: apply, targets: targets, preview: preview, outline: outline, picks: picks, placedPpi: placedPpi,
    makeNew: makeNew, ptSize: ptSize, styleKind: styleKind, styleOf: styleOf
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.AtelierCommands = api;
})(typeof window !== "undefined" ? window : this);
