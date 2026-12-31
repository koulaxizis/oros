// ============================================================
// orOS Atelier — panels (v1.0.0)
//   - the rail (Templates, Elements, Text, Sources, Uploads, Background):
//     a side drawer on wide screens, a bottom sheet on phones
//   - contextual drawer views opened from the context bar: Colour,
//     Effects (text), Filters / Adjust / Shape (photos), Position
//   - the context bar above the stage: the tools of what is
//     selected (font, size, colour, B I U, alignment, spacing,
//     border, roundness, crop, flip, transparency, link, lock, …)
// Sliders run as one gesture (one undo step, one save).
// ============================================================
(function () {
  "use strict";

  var AT = window.AT, M = AT.M, T = AT.T, FX = AT.FX, AX = AT.AX, A = AT.A, t = AT.t, $ = AT.$, el = AT.el;
  var ED = AT.ed, ICONS = window.ATELIER_ICONS, BL = window.AtelierBlend;

  var RAIL = ["templates", "elements", "text", "ai", "brand", "sources", "uploads", "background"];
  var PALETTE = ["#000000", "#545454", "#737373", "#a6a6a6", "#d9d9d9", "#ffffff",
    "#ff3131", "#ff5757", "#ff66c4", "#cb6ce6", "#8c52ff", "#5e17eb",
    "#0097b2", "#0cc0df", "#5ce1e6", "#38b6ff", "#5271ff", "#004aad",
    "#00bf63", "#7ed957", "#c1ff72", "#ffde59", "#ffbd59", "#ff914d"];
  var GRADIENTS = [["#ff9a9e", "#fad0c4"], ["#a18cd1", "#fbc2eb"], ["#84fab0", "#8fd3f4"], ["#f6d365", "#fda085"],
    ["#30cfd0", "#330867"], ["#43e97b", "#38f9d7"], ["#fa709a", "#fee140"], ["#0f2027", "#2c5364"],
    ["#ff512f", "#dd2476"], ["#4facfe", "#00f2fe"], ["#fdfbfb", "#ebedee"], ["#232526", "#414345"]];

  var view = null;          // current drawer view id
  var colourTarget = null;  // { kind: "fill"|"stroke"|"fx"|"bg", label }

  // ---------- 1. Small controls ----------
  function btn(cls, label, fn) {
    var b = el("button", cls, label);
    b.type = "button";
    if (fn) b.addEventListener("click", fn);
    return b;
  }
  function tool(name, label, fn, on) {
    var b = AT.iconBtn(name, label, "ctx-btn");
    if (on) b.classList.add("on");
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.addEventListener("click", function (e) { fn(b, e); });
    return b;
  }
  function sep() { return el("span", "ctx-sep"); }
  function chip(colour, gradient) {
    var s = el("span", "chip");
    if (gradient) s.style.background = "linear-gradient(135deg," + gradient.a + "," + gradient.b + ")";
    else if (colour) s.style.background = colour;
    else s.classList.add("none");
    return s;
  }
  function colourBtn(label, colour, gradient, target) {
    var b = el("button", "ctx-btn colour-btn");
    b.type = "button";
    b.title = label; b.setAttribute("aria-label", label);
    b.appendChild(chip(colour, gradient));
    b.addEventListener("click", function () { openColour(target); });
    return b;
  }
  // slider row: live edit as one gesture
  function slider(label, min, max, step, value, onInput, fmt) {
    var row = el("label", "rng-row");
    row.appendChild(el("span", "rng-l", label));
    var r = el("input", "rng");
    r.type = "range"; r.min = min; r.max = max; r.step = step; r.value = value;
    var v = el("span", "rng-v", fmt ? fmt(value) : String(value));
    r.addEventListener("input", function () {
      AT.beginGesture();
      var n = Number(r.value);
      v.textContent = fmt ? fmt(n) : String(n);
      onInput(n);
    });
    r.addEventListener("change", function () { AT.endGesture(); });
    row.appendChild(r); row.appendChild(v);
    return row;
  }
  function sec(title) {
    var s = el("div", "pn-sec");
    if (title) s.appendChild(el("div", "pn-h", title));
    return s;
  }
  function sel1() { var s = ED.selItems(); return s.length === 1 ? s[0] : null; }
  function edit(fn) { return AT.editItems(ED.sel, fn); }

  // ---------- 2. Drawer ----------
  function openView(id, target) {
    if (target) colourTarget = target;
    view = id;
    $("drawer").hidden = false;
    document.body.classList.add("drawer-open");
    renderDrawer();
    renderRail();
  }
  AT.openView = openView;
  function closeDrawer() {
    view = null;
    $("drawer").hidden = true;
    document.body.classList.remove("drawer-open");
    renderRail();
  }
  AT.closeDrawer = closeDrawer;

  function renderRail() {
    var r = $("rail");
    r.innerHTML = "";
    RAIL.forEach(function (id) {
      var b = el("button", "rail-btn" + (view === id ? " on" : "") + (id === "ai" ? " oros-ai" : ""));   // NOAI-1
      b.type = "button";
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", view === id ? "true" : "false");
      b.innerHTML = AT.icon(id === "uploads" ? "upload" : id);
      b.appendChild(el("span", "rail-lbl", t("tab." + id)));
      b.addEventListener("click", function () { if (view === id) closeDrawer(); else openView(id); });
      r.appendChild(b);
    });
  }

  function renderDrawer() {
    if (!view || !AT.doc) return;
    var body = $("drawer-body");
    var keep = body.scrollTop;
    body.innerHTML = "";
    $("drawer-title").textContent = t("tab." + view);
    var fn = VIEWS[view];
    if (fn) fn(body);
    body.scrollTop = keep;
  }
  AT.renderDrawer = renderDrawer;

  var VIEWS = {};
  // views that live in their own file (sources.js)
  AT.registerView = function (id, fn) { VIEWS[id] = fn; };

  // --- Templates ---
  VIEWS.templates = function (body) {
    if (AT.restyle && AT.doc) AT.restyle.section(body);   // A6a: Other style, palettes, font pairs
    body.appendChild(el("p", "hint", t("tpl.hint")));
    var tools = el("div", "tl-tools"), g = el("div", "tpl-grid");
    body.appendChild(tools);
    body.appendChild(g);
    AT.templateLibrary(tools, g, tplLib, function (tpl) {
      var busy = ED.items().some(function (it) { return !(it.ax && it.ax.bg); });
      if (busy) AT.confirm(t("tpl.confirm"), t("tpl.apply"), function () { applyTemplate(tpl); });
      else applyTemplate(tpl);
    });
  };
  var tplLib = { cat: "", q: "" };   // the panel's filter (this session only)

  // Template pages → the current page (+ new pages after it), scaled
  // to fit this design's size, centred.
  function applyTemplate(tpl) {
    var src = AT.fromAnyTemplate ? AT.fromAnyTemplate(tpl, 1) : AX.fromTemplate(tpl, AT.LANG, 1);
    var spages = M.pagesInOrder(src);
    var d0 = AT.doc, W = d0.setup.w, H = d0.setup.h;
    var k = Math.min(W / src.setup.w, H / src.setup.h);
    var offX = (W - src.setup.w * k) / 2, offY = (H - src.setup.h * k) / 2;
    var curId = ED.pg;
    AT.op(function (d, nw) {
      var order = M.pagesInOrder(d), idx = 0;
      for (var i = 0; i < order.length; i++) if (order[i].id === curId) idx = i;
      var after = order[idx + 1];
      spages.forEach(function (sp, pi) {
        var pgId = curId;
        if (pi === 0) {
          d.items.filter(function (it) { return it.pg === curId; }).forEach(function (it) { d.tombs[it.id] = nw; });
          d.items = d.items.filter(function (it) { return it.pg !== curId; });
        } else {
          if (d.pages.length >= M.MAX_PAGES) return;
          var base = order[idx].pos, top = after ? after.pos : base + 1024 * (spages.length + 1);
          var np = { id: M.newId("pg"), m: nw, pos: base + (top - base) * pi / spages.length, ms: "" };
          d.pages.push(np);
          pgId = np.id;
        }
        src.items.filter(function (it) { return it.pg === sp.id; }).sort(M.byZ).forEach(function (s) {
          var c = JSON.parse(JSON.stringify(s));
          c.id = M.newId("it"); c.m = nw; c.pg = pgId;
          if (c.ax.bg) { c.x = 0; c.y = 0; c.w = W; c.h = H; }
          else {
            c.x = offX + s.x * k; c.y = offY + s.y * k; c.w = s.w * k; c.h = s.h * k;
            c.sw = s.sw * k;
            if (c.ax.k === "text" || ((c.ax.k === "table" || c.ax.k === "chart") && c.ax.size)) c.ax.size = Math.round((s.ax.size || AX.TABLE_SIZE) * k * 10) / 10;
          }
          var n = M.normItem(c);
          if (!n) return;
          if (n.ax.k === "text") n.h = AX.textHeight(n);
          d.items.push(n);
        });
      });
    });
    T.load(AT.draw.fontKeys(AT.doc)).then(function () { ED.redraw(); }, function () {});
    ED.select([]);
    ED.renderPages();
  }

  // --- Elements ---
  var iconQuery = "", iconCat = "", iconLimit = 120;
  // What search by meaning reads of a built-in icon: its name, English
  // words and Greek words (library/icons.js).
  function iconMeaningText(e) {
    return [e[0].replace(/-/g, " "), e[2], e[3]].filter(Boolean).join(". ");
  }
  AT.iconMeaningText = iconMeaningText;
  VIEWS.elements = function (body) {
    var s1 = sec(t("el.shapes"));
    var g = el("div", "el-grid");
    if (ED.vec) {                                   // the pen (wave V1): an outline of your own
      var pen = el("button", "el-tile ico pen-tile");
      pen.type = "button";
      var pl = window.orosDK.pathedit.str("pe.pen");
      pen.title = pl; pen.setAttribute("aria-label", pl);
      pen.innerHTML = AT.icon("pen");
      pen.addEventListener("click", function () { if (window.matchMedia("(max-width: 760px)").matches) closeDrawer(); ED.vec.pen(); });
      g.appendChild(pen);
    }
    FX.SHAPES.forEach(function (sh) {
      var b = el("button", "el-tile");
      b.type = "button";
      b.title = AT.fxLbl("shp", sh); b.setAttribute("aria-label", AT.fxLbl("shp", sh));
      b.appendChild(AT.svgPath(FX.toSvgPath(FX.shapePath(sh.id, 40, 40, {})), 40, 40));
      b.addEventListener("click", function () {
        var s = Math.min(AT.doc.setup.w, AT.doc.setup.h) * 0.3;
        ED.add({ k: "shape", shp: sh.id, fc: "#8c52ff", w: s, h: s });
      });
      g.appendChild(b);
    });
    s1.appendChild(g);
    body.appendChild(s1);

    var s2 = sec(t("el.lines"));
    var lr = el("div", "pn-row");
    [["line", "", 0], ["arrow", "arrow", 0], ["dashed", "", 1]].forEach(function (L) {
      lr.appendChild(btn("btn small", t("el." + L[0]), function () {
        var w = AT.doc.setup.w * 0.4, sw = Math.max(1, Math.min(AT.doc.setup.w, AT.doc.setup.h) / 200);
        ED.add({ k: "line", sc: "#000000", ae: L[1], w: w, h: 0, sw: sw, dash: L[2] });
        if (L[2]) edit(function (it) { it.dash = 1; });
      }));
    });
    s2.appendChild(lr);
    body.appendChild(s2);
    if (AT.graphics) AT.graphics.section(body, sec);
    if (AT.objectsSection) AT.objectsSection(body, sec);

    var s3 = sec(t("el.icons"));
    var q = el("input", "inp sm");
    q.type = "search"; q.placeholder = t("el.iconsSearch"); q.setAttribute("aria-label", t("el.iconsSearch"));
    q.value = iconQuery;
    s3.appendChild(q);
    var cats = el("div", "chips");
    [["", t("el.all"), t("el.all")]].concat(ICONS.cats).forEach(function (c) {
      var b = btn("chip-btn" + (iconCat === c[0] ? " on" : ""), AT.lbl3(c), function () {
        iconCat = c[0]; iconLimit = 120; renderDrawer();
      });
      cats.appendChild(b);
    });
    s3.appendChild(cats);
    var grid = el("div", "ico-grid");
    s3.appendChild(grid);
    function iconTile(e) {
      var b = el("button", "el-tile ico");
      b.type = "button";
      b.title = e[0].replace(/-/g, " "); b.setAttribute("aria-label", b.title);
      b.appendChild(AT.libIcon(e, 26));
      b.addEventListener("click", function () {
        var s = Math.min(AT.doc.setup.w, AT.doc.setup.h) * 0.25;
        ED.add({ k: "icon", ico: e[0], sc: "#000000", w: s, h: s, sw: 2 });
      });
      return b;
    }
    function fill() {
      grid.innerHTML = "";
      var words = iconQuery.toLocaleLowerCase().split(/\s+/).filter(Boolean);
      var list = ICONS.list.filter(function (e) {
        if (iconCat && e[1].indexOf(iconCat) < 0) return false;
        var hay = (e[0] + " " + e[2] + " " + e[3]).toLocaleLowerCase();
        return words.every(function (w) { return hay.indexOf(w) >= 0; });
      });
      if (!list.length) grid.appendChild(el("p", "hint", t("el.iconsNone")));
      list.slice(0, iconLimit).forEach(function (e) { grid.appendChild(iconTile(e)); });
      if (list.length > iconLimit) {
        grid.appendChild(btn("btn small block", "+" + (list.length - iconLimit), function () { iconLimit += 240; fill(); }));
      }
      if (AT.meaning) {
        // the same icons found by meaning ("γιορτή" finds the cake), atelier/meaning.js
        var host = el("div", "mn-part");
        grid.appendChild(host);
        AT.meaning.block(host, iconQuery, function () {
          return ICONS.list.filter(function (e) { return !iconCat || e[1].indexOf(iconCat) >= 0; })
            .map(function (e) { return { k: e[0], text: iconMeaningText(e) }; });
        }, list.map(function (e) { return e[0]; }), function (keys, box) {
          box.className = "mn-box ico-grid";
          keys.forEach(function (k) {
            var e = ICONS.list.filter(function (x) { return x[0] === k; })[0];
            if (e) box.appendChild(iconTile(e));
          });
        });
      }
    }
    var mnTimer = 0;
    q.addEventListener("input", function () {
      iconQuery = q.value; iconLimit = 120;
      clearTimeout(mnTimer);
      mnTimer = setTimeout(fill, 120);
    });
    fill();
    s3.appendChild(el("p", "hint", t("el.iconsCredit")));
    body.appendChild(s3);
    if (AT.packsSection) AT.packsSection(body, sec);
  };

  // --- Text ---
  function baseSize() { return Math.min(AT.doc.setup.w, AT.doc.setup.h); }
  // heading / subheading / body: size share, bold, sample, brand-kit slot
  var TEXT_KINDS = [["heading", 0.09, 1, "txt.headingT", "h"], ["sub", 0.055, 1, "txt.subT", "s"], ["body", 0.035, 0, "txt.bodyT", "t"]];
  // adds a text in the brand kit's font for that slot (when set)
  AT.addBrandText = function (slot) {
    var k = TEXT_KINDS.filter(function (x) { return x[4] === slot; })[0] || TEXT_KINDS[2];
    var f = AT.brand && AT.brand.font(k[4]);
    var spec = { k: "text", tx: t(k[3]), size: Math.round(baseSize() * k[1]), b: f ? f.b : k[2], fc: "#000000", autoW: 1 };
    if (!f || f.f === "sans") { ED.add(spec, { edit: true }); return; }
    AX.ensureFont(f.f);
    spec.font = f.f;
    var key = T.fontKey(f.f, spec.b, 0);
    // the font may still be on its way; text falls back to Sans if it never comes
    T.load([key, "sans-" + key.split("-")[1]]).then(function () { ED.add(spec, { edit: true }); }, function () { ED.add(spec, { edit: true }); });
  };
  VIEWS.text = function (body) {
    var s = sec();
    var b0 = baseSize();
    TEXT_KINDS.forEach(function (k) {
      var b = btn("text-add " + k[0], t("txt." + k[0]), function () { AT.addBrandText(k[4]); });
      var f = AT.brand && AT.brand.font(k[4]);
      if (f) {
        var fk = T.fontKey(f.f, f.b, 0);
        if (T.isLoaded(fk)) b.style.fontFamily = T.cssStack(fk) + ", sans-serif";
      }
      s.appendChild(b);
    });
    body.appendChild(s);
    var s2 = sec(t("txt.combos"));
    var g = el("div", "combo-grid");
    var combos = [
      ["neon", { fc: "#ff4fd8", b: 1, tfx: { type: "neon", blur: 40 } }, "#14141f"],
      ["outline", { fc: "#ffde59", b: 1, tfx: { type: "outline", color: "#000000", thick: 50 } }],
      ["curved", { fc: "#5e17eb", b: 1, cv: 45 }],
      ["shadow", { fc: "#ff5757", b: 1, tfx: { type: "shadow", color: "#000000", alpha: 40 } }],
      ["label", { fc: "#ffffff", b: 1, tfx: { type: "background", color: "#5e17eb", alpha: 100 } }]
    ];
    combos.forEach(function (c) {
      var b = btn("combo", t("txt." + c[0]), function () {
        var spec = { k: "text", tx: t("txt." + c[0]), size: Math.round(b0 * 0.08), autoW: 1 };
        Object.keys(c[1]).forEach(function (k) { spec[k] = c[1][k]; });
        ED.add(spec);
      });
      b.style.color = c[1].fc;
      if (c[2]) b.style.background = c[2];
      if (c[0] === "outline") b.style.webkitTextStroke = "1px #000";
      if (c[0] === "neon") b.style.textShadow = "0 0 6px " + c[1].fc;
      if (c[0] === "label") { b.style.background = "#5e17eb"; }
      if (c[0] === "shadow") b.style.textShadow = "2px 2px 2px rgba(0,0,0,0.4)";
      g.appendChild(b);
    });
    s2.appendChild(g);
    body.appendChild(s2);
  };

  // --- Uploads ---
  var upThumbs = {}, sessionUploads = [];
  AT.noteUpload = function (id) { if (sessionUploads.indexOf(id) < 0) sessionUploads.unshift(id); };
  function assetThumb(id, img) {
    if (upThumbs[id]) { img.src = upThumbs[id]; return; }
    A.load(id).then(function (im) {
      if (!im) return;
      var w = im.naturalWidth || im.width, h = im.naturalHeight || im.height, s = 160 / Math.max(w, h);
      var c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
      upThumbs[id] = c.toDataURL("image/jpeg", 0.8);
      img.src = upThumbs[id];
    });
  }
  VIEWS.uploads = function (body) {
    var s = sec();
    s.appendChild(btn("btn primary block", t("up.add"), function () { AT.io.uploadImage(); }));
    if (AT.video) s.appendChild(btn("btn block", t("vd.upload"), function () { AT.video.upload(); }));
    s.appendChild(el("p", "hint", t("up.hint")));
    body.appendChild(s);
    // ATM-2: search the pictures by what is in them, and ≈ finds the ones like a picture
    var PM = AT.photoMeaning;
    function upTile(id) {
      var b = el("button", "up-tile");
      b.type = "button";
      var img = el("img"); img.alt = "";
      assetThumb(id, img);
      b.appendChild(img);
      b.addEventListener("click", function () {
        A.load(id).then(function (im) {
          if (!im) { AT.toast(t("img.missing")); return; }
          AT.io.placePhoto({ id: id, w: im.naturalWidth || im.width, h: im.naturalHeight || im.height, name: "" });
        });
      });
      if (!PM || !A.ID_RE.test(id)) return b;
      var cell = el("div", "up-cell");
      cell.appendChild(b);
      cell.appendChild(PM.simButton(id));
      return cell;
    }
    if (PM) { var pmHost = el("div"); body.appendChild(pmHost); PM.block(pmHost, upTile); }
    var ids = sessionUploads.slice();
    AT.data().docs.forEach(function (d) { AX.assetIds(d).forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); }); });
    var s2 = sec(t("up.used"));
    if (!ids.length) s2.appendChild(el("p", "hint", t("up.none")));
    var g = el("div", "up-grid");
    ids.forEach(function (id) { g.appendChild(upTile(id)); });
    s2.appendChild(g);
    body.appendChild(s2);
    var s3 = sec(t("fm.h"));
    s3.appendChild(btn("btn block", t("fm.open"), manageFiles));
    body.appendChild(s3);
  };

  // --- All files: see what is on this device, delete what nothing uses ---
  // Pictures, videos and sounds live once in /internal/Assets, shared
  // with Slides and Layout. A file counts as "in use" while any saved
  // app data of this browser names it, so only unused files can be picked.
  function fsApi() {
    try { return (window.parent && window.parent.orosFS) || window.orosFS || null; }
    catch (e) { return window.orosFS || null; }
  }
  // the disk's, Vault's and sync's own records name every file (their
  // queues, manifests, last-synced copies): they are not designs
  var BOOKKEEPING = /^oros-(vault|fs|sync)(-|$)/;
  // Layout and Atelier keep their documents as files on the orOS disk
  // (LY-DISK, AT-DISK): those name pictures too, and so do their rescue
  // copies and anything of theirs in the Trash (a document put back
  // from the Trash keeps its pictures). A file that cannot be read, or
  // is too big to read, means "cannot tell": nothing is deletable.
  var DOC_DIRS = ["/internal/Layout", "/internal/Atelier", "/internal/Rescue"];
  var DOC_FILE = /\.(oroslayout|orosdesign|json)$/i, DOC_MAX = 64 * 1024 * 1024, DOC_DEPTH = 3;
  var DOC_ID = / · ([a-z]{1,4}-[a-z0-9]{1,24})(?: \(conflict [^)\/]{1,40}\))?\.(?:orosdesign|oroslayout)$/;
  function trashDir() { var C = window.OrosFilesCore; return C && C.TRASH ? C.TRASH : "/internal/.trash"; }
  // every document file under the folders above and the Trash → paths
  function docFiles(F) {
    var out = [];
    function walk(dir, depth, inTrash) {
      return within(F.ls(dir), 20000).then(null, function (e) {
        if (e && e.code === "ENOENT") return [];
        throw e;
      }).then(function (en) {
        var chain = Promise.resolve();
        (en || []).forEach(function (e) {
          if (!e || typeof e.name !== "string") return;
          var p = dir + "/" + e.name;
          if (e.dir) { if (depth < DOC_DEPTH) chain = chain.then(function () { return walk(p, depth + 1, inTrash); }); }
          // in the Trash's own folder only the items' folders count (the
          // .json beside them is the Trash's record)
          else if (DOC_FILE.test(e.name) && !(inTrash && depth === 0)) out.push(p);
        });
        return chain;
      });
    }
    return DOC_DIRS.concat([trashDir()]).reduce(function (p, d) {
      return p.then(function () { return walk(d, 0, d === trashDir()); });
    }, Promise.resolve()).then(function () { return out; });
  }
  // the ids the document files name, into used; skip: ids of designs
  // whose own files do not count (being deleted here), mem: designs
  // already counted from memory → Promise of used, or null
  function diskUsed(F, used, skip, mem) {
    var CL = window.AtelierClips;
    return docFiles(F).then(function (paths) {
      return paths.reduce(function (p, path) {
        return p.then(function (ok) {
          if (!ok) return false;
          var m = DOC_ID.exec(path), id = m && m[1];
          if (id && skip.indexOf(id) >= 0 && /\.orosdesign$/i.test(path)) return true;
          if (id && mem[id] && path.indexOf(AT.DISK_DIR + "/") === 0) return true;
          return within(F.read(path), 20000).then(function (b) {
            if (b && typeof b.size === "number" && b.size > DOC_MAX) return false;
            return Promise.resolve(b && typeof b.text === "function" ? b.text() : String(b || "")).then(function (txt) {
              // a rescue copy of a whole store: without the designs being deleted
              if (skip.length && /\.json$/i.test(path)) {
                var o = null;
                try { o = JSON.parse(txt); } catch (e) { o = null; }
                if (o && Array.isArray(o.docs)) {
                  o.docs = o.docs.filter(function (d) { return !(d && skip.indexOf(d.id) >= 0); });
                  txt = JSON.stringify(o);
                }
              }
              CL.idsIn(txt, used);
              return true;
            });
          }, function (e) { return !!(e && e.code === "ENOENT"); });
        });
      }, Promise.resolve(true));
    }).then(function (ok) { return ok ? used : null; }, function () { return null; });
  }
  // → Promise of { id: 1 } for every file something on this device
  // names (null: cannot tell, nothing is deletable). skip: designs
  // being deleted (neither they nor their files count).
  function usedFiles(skip) {
    skip = skip || [];
    var CL = window.AtelierClips, used = {}, data = AT.data(), mem = {};
    var mine = { }; mine[AT.INDEX_KEY] = 1; mine[AT.OPEN_KEY] = 1;
    if (skip.length) mine[AT.STORAGE_KEY] = 1;   // as in memory, without the designs being deleted
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!BOOKKEEPING.test(k) && !mine[k]) CL.idsIn(localStorage.getItem(k), used);
      }
      // SY-IDB Wave B: the apps' data lives in IndexedDB now (i18n.js);
      // localStorage.length no longer lists it, so ask the store too.
      var AS = window.__orosAS;
      if (AS && typeof AS.keys === "function") {
        AS.keys().forEach(function (k) { if (!BOOKKEEPING.test(k) && !mine[k]) CL.idsIn(localStorage.getItem(k), used); });
      } else if (AS) return Promise.resolve(null);   // an older store that cannot list: cannot tell, nothing is deletable
    } catch (e) { return Promise.resolve(null); }   // cannot tell: nothing is deletable
    Object.keys(data).forEach(function (k) { if (k !== "docs") CL.idsIn(JSON.stringify(data[k]), used); });
    data.docs.forEach(function (d) {
      if (skip.indexOf(d.id) >= 0) return;
      mem[d.id] = 1;
      CL.idsIn(JSON.stringify(d), used);
    });
    var F = fsApi();
    return F ? diskUsed(F, used, skip, mem) : Promise.resolve(used);
  }
  // a promise that gives up after ms (a stuck disk call must not
  // leave the window waiting for ever)
  function within(p, ms) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { var e = new Error("timeout"); e.code = "timeout"; reject(e); }, ms);
      Promise.resolve(p).then(function (v) { clearTimeout(timer); resolve(v); }, function (e) { clearTimeout(timer); reject(e); });
    });
  }
  function whyOf(e) { return String(e && (e.code || e.message) || e || "?").slice(0, 120); }
  function mb(n) { return (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + " MB"; }
  function manageFiles() {
    var F = fsApi(), CL = window.AtelierClips;
    var ui = { files: null, used: {}, pick: {}, busy: false, err: "" };
    AT.openDialog(t("fm.title"), function (body, close) {
      function render() {
        body.innerHTML = "";
        body.appendChild(el("p", "hint", t("fm.hint")));
        if (ui.err) body.appendChild(el("p", "hint", ui.err));
        if (!ui.files) {
          body.appendChild(el("p", "hint fm-progress", ui.total ? t("fm.reading", { i: ui.done, n: ui.total }) : t("fm.listing")));
          var a0 = el("div", "dlg-actions");
          a0.appendChild(btn("btn", t("btn.close"), close));
          body.appendChild(a0);
          return;
        }
        var free = ui.files.filter(function (f) { return !ui.used[f.id]; });
        var n = Object.keys(ui.pick).length, size = 0, total = 0;
        ui.files.forEach(function (f) { total += f.size; if (ui.pick[f.id]) size += f.size; });
        body.appendChild(el("p", "cv-progress", t("fm.count", { n: ui.files.length, size: mb(total), free: free.length })));
        if (!ui.files.length) body.appendChild(el("p", "hint", t("up.none")));
        var bar = el("div", "fm-bar");
        var allOn = free.length && free.every(function (f) { return ui.pick[f.id]; });
        bar.appendChild(btn("btn small", allOn ? t("cv.none.sel") : t("fm.allFree", { n: free.length }), function () {
          free.forEach(function (f) { if (allOn) delete ui.pick[f.id]; else ui.pick[f.id] = 1; });
          render();
        }));
        if (!free.length) bar.lastChild.disabled = true;
        body.appendChild(bar);
        var g = el("div", "cv-grid");
        ui.files.forEach(function (f) {
          var inUse = !!ui.used[f.id];
          var tile = el("label", "cv-tile" + (ui.pick[f.id] ? " on" : "") + (inUse ? " used" : ""));
          var cb = el("input");
          cb.type = "checkbox"; cb.checked = !!ui.pick[f.id]; cb.disabled = inUse || ui.busy;
          cb.addEventListener("change", function () { if (cb.checked) ui.pick[f.id] = 1; else delete ui.pick[f.id]; render(); });
          tile.appendChild(cb);
          var th = el("span", "cv-thumb");
          if (CL.isGif(f.id)) th.appendChild(el("span", "fm-kind", "GIF"));
          else if (CL.isVideo(f.id) || CL.isSound(f.id)) th.appendChild(el("span", "fm-kind", CL.isVideo(f.id) ? "▶" : "♪"));
          else { var img = el("img"); img.alt = ""; assetThumb(f.id, img); th.appendChild(img); }
          tile.appendChild(th);
          var kind = CL.isGif(f.id) ? t("fm.gif") : CL.isVideo(f.id) ? t("fm.video") : CL.isSound(f.id) ? t("vd.sound") : t("fm.picture");
          tile.appendChild(el("span", "cv-name", kind + " · " + mb(f.size)));
          tile.appendChild(el("span", "cv-meta", inUse ? t("fm.inUse") : t("fm.unused")));
          g.appendChild(tile);
        });
        body.appendChild(g);
        var act = el("div", "dlg-actions");
        act.appendChild(btn("btn", t("btn.close"), close));
        var del = btn("btn primary", t("fm.del", { n: n, size: mb(size) }), function () {
          var ids = Object.keys(ui.pick);
          AT.confirm(t("fm.ask", { n: ids.length }), t("home.delOk"), function () { removeFiles(ids); });
        });
        del.disabled = !n || ui.busy;
        act.appendChild(del);
        body.appendChild(act);
      }
      function load() {
        if (!F) { ui.err = t("fm.nofs"); ui.files = []; render(); return; }
        var used = null, usedP = usedFiles().then(function (u) { used = u; });
        ui.done = 0; ui.total = 0;
        within(F.ls(A.FOLDER), 20000).then(null, function (e) {
          if (e && e.code === "ENOENT") return [];
          throw e;
        }).then(function (list) {
          var ids = (Array.isArray(list) ? list : []).filter(function (e) { return e && !e.dir && CL.isFileId(e.name); }).map(function (e) { return e.name; });
          ui.total = ids.length;
          render();
          // a few at a time, each with its own time limit, so one stuck
          // file cannot hold the whole list
          var out = [], i = 0;
          function next() {
            if (i >= ids.length) return out;
            var chunk = ids.slice(i, i + 40);
            i += chunk.length;
            return Promise.all(chunk.map(function (id) {
              return within(F.stat(A.FOLDER + "/" + id), 10000).then(function (st) { return st && st.size || 0; }, function () { return 0; })
                .then(function (size) { out.push({ id: id, size: size }); });
            })).then(function () { ui.done = out.length; progress(); return next(); });
          }
          return next();
        }).then(function (files) { return usedP.then(function () { return files; }); }).then(function (files) {
          // biggest first: that is what frees space
          files.sort(function (a, b) { return b.size - a.size || (a.id < b.id ? -1 : 1); });
          ui.files = files;
          ui.used = used || {};
          if (!used) { ui.err = t("fm.cantTell"); files.forEach(function (f) { ui.used[f.id] = 1; }); }
          render();
        }).then(null, function (e) {
          ui.files = []; ui.err = t("fm.fail", { why: whyOf(e) });
          render();
        });
      }
      function progress() {
        var p = body.querySelector(".fm-progress");
        if (p) p.textContent = t("fm.reading", { i: ui.done, n: ui.total });
      }
      // deleted one by one; the list is read again afterwards (the
      // in-use check too, in case a design changed meanwhile)
      function removeFiles(ids) {
        AT.openDialog(t("fm.title"), function (b2) { body = b2; }, true);
        var gone = 0;
        ui.busy = true; ui.pick = {};
        render();
        usedFiles().then(function (used) {
          // cannot tell now: nothing goes
          return used ? ids.filter(function (id) { return !used[id]; }) : [];
        }).then(function (list) {
          return list.reduce(function (p, id) {
            return p.then(function () {
              return F.rm(A.FOLDER + "/" + id).then(function () {
                gone++;
                delete upThumbs[id];
                sessionUploads = sessionUploads.filter(function (x) { return x !== id; });
              }, function () {});
            });
          }, Promise.resolve());
        }).then(function () {
          ui.busy = false; ui.files = null;
          AT.toast(t("fm.done", { n: gone }));
          load();
          if (view === "uploads") renderDrawer();
        });
      }
      render();
      load();
    }, true);
  }
  AT.manageFiles = manageFiles;

  // Files the given designs name and nothing else on this device does
  // (other designs, Slides, Layout's files, the Trash): offered for
  // deletion with those designs. → Promise of ids; null: cannot tell,
  // so none is offered.
  AT.filesOnlyIn = function (docIds) {
    var CL = window.AtelierClips, mine = {};
    if (!fsApi()) return Promise.resolve(null);
    AT.data().docs.forEach(function (d) { if (docIds.indexOf(d.id) >= 0) CL.idsIn(JSON.stringify(d), mine); });
    return usedFiles(docIds).then(function (used) {
      return used ? Object.keys(mine).filter(function (id) { return !used[id] && CL.isFileId(id); }) : null;
    });
  };
  // deletes them one by one after the designs (docIds) are gone,
  // checking again that nothing uses them; resolves with how many went
  AT.dropFiles = function (ids, docIds) {
    var F = fsApi(), gone = 0;
    if (!F) return Promise.resolve(0);
    return usedFiles(docIds).then(function (used) {
      if (!used) return 0;
      return ids.filter(function (id) { return !used[id]; }).reduce(function (p, id) {
        return p.then(function () {
          return F.rm(A.FOLDER + "/" + id).then(function () {
            gone++;
            delete upThumbs[id];
            sessionUploads = sessionUploads.filter(function (x) { return x !== id; });
          }, function () {});
        });
      }, Promise.resolve()).then(function () {
        if (view === "uploads") renderDrawer();
        return gone;
      });
    });
  };

  // --- Background ---
  function bgItem() { return AX.background(AT.doc, ED.pg); }
  function ensureBg(fn) {
    AT.op(function (d, nw) {
      var bg = AX.background(d, ED.pg);
      if (!bg) bg = AX.addBackground(d, ED.pg, "#ffffff", nw);
      if (!bg) return false;
      if (fn(bg, d, nw) === false) return false;
      M.touch(bg, nw);
    });
  }
  VIEWS.background = function (body) {
    var bg = bgItem();
    var s = sec(t("bg.colour"));
    s.appendChild(swatches(bg && bg.ax.k === "shape" && !bg.ax.g ? bg.ax.fc : null, function (c) {
      ensureBg(function (b, d, nw) {
        if (b.ax.k !== "shape") return replaceBgWithColour(d, b, c, nw);
        b.ax.fc = c; delete b.ax.g;
      });
    }, true));
    body.appendChild(s);
    var s2 = sec(t("bg.gradients"));
    var g = el("div", "swp");
    GRADIENTS.forEach(function (gr) {
      var b = el("button", "sw grad");
      b.type = "button";
      b.style.background = "linear-gradient(135deg," + gr[0] + "," + gr[1] + ")";
      b.addEventListener("click", function () {
        ensureBg(function (x, d, nw) {
          if (x.ax.k !== "shape") { replaceBgWithColour(d, x, gr[0], nw); x = AX.background(d, ED.pg); }
          x.ax.g = { a: gr[0], b: gr[1], ang: 135 };
          x.ax.fc = gr[0];
        });
      });
      g.appendChild(b);
    });
    s2.appendChild(g);
    if (bg && bg.ax.g) {
      s2.appendChild(slider(t("col.angle"), -180, 180, 5, bg.ax.g.ang, function (v) {
        ensureBg(function (x) { if (!x.ax.g) return false; x.ax.g.ang = v; });
      }, function (v) { return v + "°"; }));
    }
    body.appendChild(s2);
    var s3 = sec();
    var one = sel1();
    if (one && one.ax.k === "photo" && one.a) {
      s3.appendChild(btn("btn block", t("bg.photo"), function () {
        var id = one.id;
        AT.op(function (d, nw) {
          var it = M.find(d.items, id), old = AX.background(d, ED.pg);
          if (!it) return false;
          if (old) { d.items = d.items.filter(function (x) { return x !== old; }); d.tombs[old.id] = nw; }
          it.x = 0; it.y = 0; it.w = d.setup.w; it.h = d.setup.h; it.rot = 0; it.fit = "fill";
          it.ax.bg = 1; it.z = -1e9; it.lock = 1; delete it.ax.shp;
          M.touch(it, nw);
        });
        ED.select([]);
      }));
    }
    if (bg && bg.ax.k === "photo") {
      s3.appendChild(btn("btn block", t("bg.clearPhoto"), function () {
        ensureBg(function (b, d, nw) { return replaceBgWithColour(d, b, "#ffffff", nw); });
      }));
    }
    if (s3.childNodes.length) body.appendChild(s3);
  };
  function replaceBgWithColour(d, old, colour, nw) {
    d.items = d.items.filter(function (x) { return x !== old; });
    d.tombs[old.id] = nw;
    AX.addBackground(d, ED.pg, colour, nw);
  }

  // --- Colour ---
  function docColours() {
    var seen = {}, out = [];
    function add(c) { if (c && !seen[c]) { seen[c] = 1; out.push(c); } }
    AT.doc.items.forEach(function (it) {
      var a = it.ax || {};
      add(a.fc); add(a.sc);
      if (a.g) { add(a.g.a); add(a.g.b); }
      if (a.tfx) add(a.tfx.color);
      if (a.tfx && a.tfx.ow > 0) add(a.tfx.oc);
    });
    return out.slice(0, 24);
  }
  var photoPal = {};
  function photoColours(cb) {
    var ids = AX.assetIds(AT.doc).slice(0, 4), out = [], left = ids.length;
    if (!left) { cb([]); return; }
    ids.forEach(function (id) {
      if (photoPal[id]) { out = out.concat(photoPal[id]); if (!--left) cb(out); return; }
      A.load(id).then(function (im) {
        if (im) {
          var c = document.createElement("canvas"), w = im.naturalWidth || im.width, h = im.naturalHeight || im.height, s = 120 / Math.max(w, h);
          c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
          var g = c.getContext("2d", { willReadFrequently: true });
          g.drawImage(im, 0, 0, c.width, c.height);
          photoPal[id] = FX.paletteOf(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, 5);
          out = out.concat(photoPal[id]);
        }
        if (!--left) cb(out);
      }, function () { if (!--left) cb(out); });
    });
  }
  function swatches(current, pick, noNone, list) {
    var g = el("div", "swp");
    if (!noNone) {
      var n = el("button", "sw none" + (current === "" ? " on" : ""));
      n.type = "button"; n.title = t("col.none"); n.setAttribute("aria-label", t("col.none"));
      n.addEventListener("click", function () { pick(""); });
      g.appendChild(n);
    }
    (list || PALETTE).forEach(function (c) {
      var b = el("button", "sw" + (current === c ? " on" : ""));
      b.type = "button"; b.style.background = c; b.title = c; b.setAttribute("aria-label", c);
      b.addEventListener("click", function () { pick(c); });
      g.appendChild(b);
    });
    return g;
  }

  // colour of the selection for the current target
  function currentColour(it, kind) {
    var a = it.ax || {};
    if (kind === "fx") return a.tfx ? a.tfx.color : "";
    if (kind === "ol") return a.tfx && a.tfx.ow > 0 ? a.tfx.oc : "";
    if (kind === "head") return a.tb ? a.tb.ac || AX.OB.HEAD : "";
    if (kind === "band") return a.tb ? a.tb.bf || AX.OB.BAND : "";
    if (kind === "ink") return a.ch ? a.ch.tc || AX.OB.INK : "";
    if (a.k === "table" && kind === "fill") return a.fc || AX.OB.INK;
    if (a.k === "table" && kind === "stroke") return a.sc || AX.OB.RULE;
    if (kind === "stroke") return a.sc || "";
    if (it.ax.k === "icon" || it.ax.k === "line") return a.sc || "";
    return a.fc || "";
  }
  function setColour(kind, c) {
    if (kind === "bg") {
      ensureBg(function (b, d, nw) {
        if (b.ax.k !== "shape") return replaceBgWithColour(d, b, c || "#ffffff", nw);
        b.ax.fc = c || "#ffffff"; delete b.ax.g;
      });
      return;
    }
    if (kind === "swap") {                         // one colour of the selection, everywhere in it (wave PK-1)
      var from = colourTarget && colourTarget.from;
      if (!c || !from) return;
      edit(function (it) { if (!AX.recolorItem(it, from, c)) return false; });
      colourTarget.from = c.toLowerCase();
      return;
    }
    edit(function (it) {
      var a = it.ax;
      if (kind === "fx") { if (!a.tfx) return false; a.tfx.color = c || "#000000"; return; }
      if (kind === "ol") { if (!a.tfx || !(a.tfx.ow > 0)) return false; a.tfx.oc = c || "#000000"; return; }
      if (kind === "head" || kind === "band") { if (!a.tb) return false; a.tb[kind === "head" ? "ac" : "bf"] = c || (kind === "head" ? AX.OB.HEAD : AX.OB.BAND); if (kind === "band" && c) a.tb.bd = 1; return; }
      if (kind === "ink") { if (!a.ch) return false; a.ch.tc = c || AX.OB.INK; return; }
      if (a.k === "table") { if (kind === "stroke") { a.sc = c; if (c && !(it.sw > 0)) it.sw = 1; if (!c) it.sw = 0; } else a.fc = c || AX.OB.INK; return; }
      if (a.k === "chart") { a.fc = c; return; }
      if (kind === "stroke") { a.sc = c; if (c && !(it.sw > 0)) it.sw = Math.max(1, Math.min(it.w, it.h) / 60); return; }
      if (a.k === "icon" || a.k === "line") { a.sc = c || "#000000"; return; }
      if (a.k === "text") { a.fc = c || "#000000"; return; }
      if (a.k === "shape") { a.fc = c; delete a.g; }
    });
  }
  AT.setColour = setColour;
  AT.docColours = function () { return AT.doc ? docColours() : []; };
  function openColour(target) { openView("colour", target); }

  VIEWS.colour = function (body) {
    var kind = colourTarget ? colourTarget.kind : "fill";
    var it = sel1();
    var cur = kind === "bg" ? (bgItem() && bgItem().ax.fc) || "" : kind === "swap" ? colourTarget.from || "" : it ? currentColour(it, kind) : "";
    var allowNone = kind === "swap" ? false : kind === "stroke" || (kind === "fill" && it && (it.ax.k === "shape" || it.ax.k === "chart"));
    var bc = AT.brand ? AT.brand.colors() : [];
    if (bc.length) { var sb = sec(t("col.brand")); sb.appendChild(swatches(cur, function (c) { setColour(kind, c); }, true, bc)); body.appendChild(sb); }
    var s0 = sec(t("col.doc"));
    var dc = docColours();
    if (dc.length) { s0.appendChild(swatches(cur, function (c) { setColour(kind, c); }, true, dc)); body.appendChild(s0); }
    var s1 = sec(t("col.default"));
    s1.appendChild(swatches(cur, function (c) { setColour(kind, c); }, !allowNone));
    body.appendChild(s1);
    var s2 = sec(t("col.custom"));
    var row = el("div", "pn-row");
    var inp = el("input");
    inp.type = "color"; inp.value = cur || "#000000";
    inp.addEventListener("input", function () { AT.beginGesture(); setColour(kind, inp.value); });
    inp.addEventListener("change", function () { AT.endGesture(); });
    var hex = el("input", "inp sm hex");
    hex.value = cur || ""; hex.maxLength = 7; hex.setAttribute("aria-label", "Hex");
    hex.addEventListener("change", function () { var c = FX.normColor(hex.value); if (c) setColour(kind, c); });
    row.appendChild(inp); row.appendChild(hex);
    s2.appendChild(row);
    body.appendChild(s2);
    var s3 = sec(t("col.photo"));
    var holder = el("div");
    s3.appendChild(holder);
    photoColours(function (list) {
      if (!list.length) { s3.remove(); return; }
      holder.appendChild(swatches(cur, function (c) { setColour(kind, c); }, true, list));
    });
    body.appendChild(s3);
    // gradient for shapes
    if (kind === "fill" && it && it.ax.k === "shape") {
      var s4 = sec(t("col.gradient"));
      var seg = el("div", "seg");
      var on = !!it.ax.g;
      seg.appendChild(btn("seg-btn" + (on ? "" : " on"), t("col.solid"), function () { edit(function (x) { delete x.ax.g; }); }));
      seg.appendChild(btn("seg-btn" + (on ? " on" : ""), t("col.gradient"), function () {
        edit(function (x) { if (!x.ax.g) x.ax.g = { a: x.ax.fc || "#8c52ff", b: FX.mix(x.ax.fc || "#8c52ff", "#ffffff", 0.6), ang: 90 }; });
      }));
      s4.appendChild(seg);
      if (on) {
        var r2 = el("div", "grid2");
        ["a", "b"].forEach(function (k) {
          var f = el("label", "fld");
          f.appendChild(el("span", "fld-lbl", t(k === "a" ? "col.from" : "col.to")));
          var ci = el("input");
          ci.type = "color"; ci.value = it.ax.g[k];
          ci.addEventListener("input", function () { AT.beginGesture(); edit(function (x) { if (x.ax.g) x.ax.g[k] = ci.value; }); });
          ci.addEventListener("change", function () { AT.endGesture(); });
          f.appendChild(ci);
          r2.appendChild(f);
        });
        s4.appendChild(r2);
        s4.appendChild(slider(t("col.angle"), -180, 180, 5, it.ax.g.ang, function (v) { edit(function (x) { if (x.ax.g) x.ax.g.ang = v; }); }, function (v) { return v + "°"; }));
        // GRAD-OP: how opaque each end is (100 = solid, 0 = see-through)
        ["oa", "ob"].forEach(function (k) {
          s4.appendChild(slider(t(k === "oa" ? "col.oa" : "col.ob"), 0, 100, 5, it.ax.g[k] === undefined ? 100 : it.ax.g[k], function (v) {
            edit(function (x) { if (!x.ax.g) return; if (v < 100) x.ax.g[k] = v; else delete x.ax.g[k]; });
          }, function (v) { return v + "%"; }));
        });
      }
      // a photo scrim: black from see-through to 75% downwards, so text
      // over a photo reads (GRAD-OP)
      s4.appendChild(btn("btn small block", t("col.scrim"), function () {
        edit(function (x) { x.ax.g = { a: "#000000", b: "#000000", ang: 180, oa: 0, ob: 75 }; if (x.ext) delete x.ext.gs; });
      }));
      body.appendChild(s4);
    }
  };

  // --- Effects (text) ---
  var FX_PARAMS = {
    shadow: ["off", "dir", "blur", "alpha", "color"], lift: ["blur", "alpha"], hollow: ["thick"],
    outline: ["thick", "color"], splice: ["thick", "off", "dir", "color"], echo: ["off", "dir"],
    glitch: ["off"], neon: ["blur"], background: ["pad", "round", "alpha", "color"]
  };
  VIEWS.effects = function (body) {
    var it = sel1();
    if (!it || it.ax.k !== "text") { body.appendChild(el("p", "hint", t("ctx.hint"))); return; }
    var cur = it.ax.tfx ? it.ax.tfx.type : "none";
    var keepOl = function (x, o) { if (x.ax.tfx && x.ax.tfx.ow > 0) { o.ow = x.ax.tfx.ow; o.oc = x.ax.tfx.oc; } return o; };   // TFX-OL
    var g = el("div", "fx-grid");
    FX.TEXT_FX.forEach(function (f) {
      var b = btn("fx-tile" + (cur === f.id ? " on" : ""), "", function () {
        edit(function (x) {
          var o = keepOl(x, f.id === "none" ? { type: "none" } : { type: f.id, color: f.id === "background" ? "#ffde59" : f.id === "splice" ? "#38b6ff" : "#000000",
            alpha: f.id === "background" ? 100 : 50 });
          if (f.id === "none" && !(o.ow > 0)) delete x.ax.tfx;
          else x.ax.tfx = FX.normTextFx(o);
        });
      });
      var prev = el("span", "fx-prev fx-" + f.id, "Ag");
      b.appendChild(prev);
      b.appendChild(el("span", "fx-name", AT.fxLbl("tfx", f)));
      g.appendChild(b);
    });
    body.appendChild(g);
    if (cur !== "none") {
      var s = sec();
      var fx = it.ax.tfx;
      (FX_PARAMS[cur] || []).forEach(function (p) {
        if (p === "color") {
          var r = el("div", "pn-row");
          r.appendChild(el("span", "fld-lbl", t("fx.color")));
          r.appendChild(colourBtn(t("fx.color"), fx.color, null, { kind: "fx" }));
          s.appendChild(r);
          return;
        }
        var min = p === "dir" ? -180 : 0, max = p === "dir" ? 180 : 100;
        s.appendChild(slider(t("fx." + p), min, max, 1, fx[p], function (v) { edit(function (x) { if (x.ax.tfx) x.ax.tfx[p] = v; }); }));
      });
      body.appendChild(s);
    }
    // TFX-OL (Chris 2026-12-05): an outline around the letters that goes
    // with any effect above (e.g. outline and shadow on one text)
    var so = sec(t("fx.ol")), ow = it.ax.tfx && it.ax.tfx.ow > 0 ? it.ax.tfx.ow : 0;
    so.appendChild(slider(t("fx.thick"), 0, 100, 1, ow, function (v) {
      edit(function (x) {
        var o = x.ax.tfx ? JSON.parse(JSON.stringify(x.ax.tfx)) : { type: "none" };
        o.ow = v; if (!o.oc) o.oc = "#000000";
        if (o.type === "none" && !(v > 0)) delete x.ax.tfx;
        else x.ax.tfx = FX.normTextFx(o);
      });
    }));
    if (ow > 0) {
      var ro = el("div", "pn-row");
      ro.appendChild(el("span", "fld-lbl", t("fx.color")));
      ro.appendChild(colourBtn(t("fx.ol"), it.ax.tfx.oc, null, { kind: "ol" }));
      so.appendChild(ro);
    }
    body.appendChild(so);
    if (AX.tpOf(it) && ED.vec && ED.vec.tpSet) { body.appendChild(tpSection(it)); olSection(body, it); return; }
    var s2 = sec(t("fx.curve"));
    s2.appendChild(slider(t("fx.curve"), -100, 100, 1, it.ax.cv || 0, function (v) {
      edit(function (x) {
        x.ax.cv = v;
        if (v) x.w = AX.curveLayout(M.normItem(x) || x).w;
        else x.w = Math.max(x.w, Math.min(AT.doc.setup.w, AX.textWidth(x.ax)));
      });
    }));
    body.appendChild(s2);
    olSection(body, it);
  };
  // text to outlines (vector wave V5)
  function olSection(body, it) {
    if (!ED.vec || !ED.vec.canTextOutline || !ED.vec.canTextOutline(it)) return;
    var s = sec(PEs("pe.toOutlines"));
    s.appendChild(el("p", "hint", PEs("pe.olHint")));
    s.appendChild(btn("btn block", PEs("pe.toOutlines"), function () { ED.vec.textOutline(it.id); }));
    body.appendChild(s);
  }

  // --- Filters (photos) ---
  var filterThumbs = {};
  VIEWS.filters = function (body) {
    var it = sel1();
    if (!it || it.ax.k !== "photo") { body.appendChild(el("p", "hint", t("ctx.hint"))); return; }
    var g = el("div", "flt-grid");
    var img = it.a ? A.get(it.a) : null;
    FX.FILTERS.forEach(function (f) {
      var on = (it.ax.flt || "none") === f.id;
      var b = btn("flt-tile" + (on ? " on" : ""), "", function () { edit(function (x) { if (f.id === "none") delete x.ax.flt; else x.ax.flt = f.id; }); });
      var th = el("span", "flt-thumb");
      if (img) {
        var key = it.a + "|" + f.id;
        if (!filterThumbs[key]) {
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, s = 120 / Math.max(w, h);
          var c = document.createElement("canvas");
          c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
          c.getContext("2d", { willReadFrequently: true }).drawImage(img, 0, 0, c.width, c.height);
          FX.applyToCanvas(c, FX.filterById(f.id).p);
          filterThumbs[key] = c.toDataURL("image/jpeg", 0.8);
        }
        var im = el("img"); im.alt = ""; im.src = filterThumbs[key];
        th.appendChild(im);
      }
      b.appendChild(th);
      b.appendChild(el("span", "flt-name", AT.fxLbl("flt", f)));
      g.appendChild(b);
    });
    body.appendChild(g);
  };

  // --- Adjust (photos) ---
  VIEWS.adjust = function (body) {
    var it = sel1();
    if (!it || it.ax.k !== "photo") { body.appendChild(el("p", "hint", t("ctx.hint"))); return; }
    var adj = FX.normAdjust(it.ax.adj);
    var s = sec();
    FX.ADJUST.forEach(function (a) {
      s.appendChild(slider(t("adj." + a.id), a.min, a.max, 1, adj[a.id], function (v) {
        edit(function (x) { var p = FX.normAdjust(x.ax.adj); p[a.id] = v; x.ax.adj = p; });
      }));
    });
    s.appendChild(btn("btn small block", t("adj.reset"), function () { edit(function (x) { delete x.ax.adj; }); }));
    body.appendChild(s);
  };

  // --- Photo effects (wave CV-2, photofx.js): shadow, duotone, blur edges, frame ---
  VIEWS.pfx = function (body) {
    var it = sel1(), PF = window.AtelierPhotoFx;
    if (!it || it.ax.k !== "photo") { body.appendChild(el("p", "hint", t("ctx.hint"))); return; }
    var p = PF.of(it) || {};
    function setPfx(fn) {
      edit(function (x) {
        if (x.ax.k !== "photo") return;
        var q = PF.norm(x.ext && x.ext.pfx) || {};
        fn(q);
        q = PF.norm(q);
        var ext = Object.assign({}, x.ext || {});
        if (q) ext.pfx = q; else delete ext.pfx;
        x.ext = ext;
      });
    }
    function colourIn(v, on) {
      var i = el("input", "pfx-col"); i.type = "color"; i.value = v;
      i.addEventListener("input", function () { AT.beginGesture(); on(i.value); });
      i.addEventListener("change", function () { AT.endGesture(); });
      return i;
    }
    function row(label, node) { var r = el("div", "pn-row"); r.appendChild(el("span", "fld-lbl", label)); r.appendChild(node); return r; }
    function seg(list, cur, pick) {
      var g = el("div", "seg wrap pfx-seg");
      list.forEach(function (o) {
        var b = btn("seg-btn" + (cur === o[0] ? " on" : ""), o[1], function () { pick(o[0]); });
        g.appendChild(b);
      });
      return g;
    }
    // shadow
    var s1 = sec(t("pfx.shadow"));
    var st = p.sh ? p.sh.t : "";
    s1.appendChild(seg([["", t("pfx.none")], ["drop", t("pfx.drop")], ["glow", t("pfx.glow")]], st, function (v) {
      setPfx(function (q) { if (!v) delete q.sh; else q.sh = Object.assign({}, PF.DEF.sh[v]); });
    }));
    if (p.sh) {
      s1.appendChild(row(t("pfx.color"), colourIn(p.sh.c, function (v) { setPfx(function (q) { if (q.sh) q.sh.c = v; }); })));
      s1.appendChild(slider(t("pfx.op"), 0, 100, 1, p.sh.op, function (v) { setPfx(function (q) { if (q.sh) q.sh.op = v; }); }));
      s1.appendChild(slider(t("pfx.bl"), 0, 50, 1, p.sh.bl, function (v) { setPfx(function (q) { if (q.sh) q.sh.bl = v; }); }));
      if (p.sh.t === "drop") {
        s1.appendChild(slider(t("pfx.d"), 0, 50, 1, p.sh.d, function (v) { setPfx(function (q) { if (q.sh) q.sh.d = v; }); }));
        s1.appendChild(slider(t("pfx.ang"), 0, 359, 1, p.sh.ang, function (v) { setPfx(function (q) { if (q.sh) q.sh.ang = v; }); }, function (n) { return n + "°"; }));
      }
    }
    body.appendChild(s1);
    // duotone
    var s2 = sec(t("pfx.duo"));
    var dg = el("div", "pfx-duo");
    var off = btn("pfx-duo-b" + (!p.duo ? " on" : ""), t("pfx.none"), function () { setPfx(function (q) { delete q.duo; }); });
    dg.appendChild(off);
    PF.DUO.forEach(function (d) {
      var on = p.duo && p.duo.a === d[0] && p.duo.b === d[1];
      var b = btn("pfx-duo-b" + (on ? " on" : ""), "", function () { setPfx(function (q) { q.duo = { a: d[0], b: d[1] }; }); });
      b.style.background = "linear-gradient(135deg," + d[0] + "," + d[1] + ")";
      b.setAttribute("aria-label", t("pfx.duo") + " " + d[0] + " " + d[1]);
      dg.appendChild(b);
    });
    s2.appendChild(dg);
    if (p.duo) {
      s2.appendChild(row(t("pfx.duoA"), colourIn(p.duo.a, function (v) { setPfx(function (q) { if (q.duo) q.duo.a = v; }); })));
      s2.appendChild(row(t("pfx.duoB"), colourIn(p.duo.b, function (v) { setPfx(function (q) { if (q.duo) q.duo.b = v; }); })));
    }
    body.appendChild(s2);
    // blur edges
    var s3 = sec(t("pfx.eb"));
    s3.appendChild(slider(t("pfx.eb"), 0, 100, 1, p.eb || 0, function (v) { setPfx(function (q) { q.eb = v; }); }));
    body.appendChild(s3);
    // frame
    var s4 = sec(t("pfx.frame"));
    var ft = p.fr ? p.fr.t : "";
    s4.appendChild(seg([["", t("pfx.none")], ["border", t("pfx.border")], ["polaroid", t("pfx.polaroid")]], ft, function (v) {
      setPfx(function (q) { if (!v) delete q.fr; else q.fr = Object.assign({}, PF.DEF.fr[v], q.fr ? { c: q.fr.c } : {}); });
    }));
    if (p.fr) {
      s4.appendChild(row(t("pfx.color"), colourIn(p.fr.c, function (v) { setPfx(function (q) { if (q.fr) q.fr.c = v; }); })));
      s4.appendChild(slider(t("pfx.fw"), 1, 30, 1, p.fr.w, function (v) { setPfx(function (q) { if (q.fr) q.fr.w = v; }); }));
    }
    body.appendChild(s4);
    if (PF.of(it)) body.appendChild(btn("btn small block", t("pfx.reset"), function () { setPfx(function (q) { Object.keys(q).forEach(function (k) { delete q[k]; }); }); }));
  };

  // --- Mask (photos) ---
  VIEWS.mask = function (body) {
    var it = sel1();
    if (!it || it.ax.k !== "photo") { body.appendChild(el("p", "hint", t("ctx.hint"))); return; }
    var g = el("div", "el-grid");
    var none = el("button", "el-tile" + (!it.ax.shp ? " on" : ""));
    none.type = "button"; none.title = t("mask.none"); none.setAttribute("aria-label", t("mask.none"));
    none.appendChild(AT.svgPath("M4 4H36V36H4Z", 40, 40, "none"));
    none.firstChild.firstChild.setAttribute("stroke", "currentColor");
    none.firstChild.firstChild.setAttribute("stroke-width", "2");
    none.addEventListener("click", function () { edit(function (x) { delete x.ax.shp; }); });
    g.appendChild(none);
    FX.SHAPES.forEach(function (sh) {
      if (sh.id === "rect") return;
      var b = el("button", "el-tile" + (it.ax.shp === sh.id ? " on" : ""));
      b.type = "button";
      b.title = AT.fxLbl("shp", sh); b.setAttribute("aria-label", AT.fxLbl("shp", sh));
      b.appendChild(AT.svgPath(FX.toSvgPath(FX.shapePath(sh.id, 40, 40, {})), 40, 40));
      b.addEventListener("click", function () { edit(function (x) { x.ax.shp = sh.id; }); });
      g.appendChild(b);
    });
    body.appendChild(g);
  };

  // --- Position ---
  VIEWS.position = function (body) {
    var list = ED.selItems().filter(function (it) { return !(it.ax && it.ax.bg); });
    if (!list.length) { layersSection(body); return; }
    if (list.length > 1 || ED.inGroup()) {
      var sg = sec(t("grp.h"));
      var rg = el("div", "grid2");
      if (ED.canGroup()) rg.appendChild(btn("btn small", t("grp.group"), ED.group));
      if (ED.inGroup()) rg.appendChild(btn("btn small", t("grp.ungroup"), ED.ungroup));
      sg.appendChild(rg);
      body.appendChild(sg);
    }
    var s1 = sec(t("pos.layer"));
    var r1 = el("div", "grid2");
    ["front", "fwd", "bwd", "back"].forEach(function (k) { r1.appendChild(btn("btn small", t("pos." + k), function () { ED.arrange(k); })); });
    s1.appendChild(r1);
    body.appendChild(s1);
    var s2 = sec(list.length > 1 ? t("pos.alignSel") : t("pos.align"));
    var r2 = el("div", "grid3");
    ["al", "ac", "ar", "at", "am", "ab"].forEach(function (k) { r2.appendChild(btn("btn small", t("pos." + k), function () { ED.align(k); })); });
    s2.appendChild(r2);
    body.appendChild(s2);
    if (list.length === 1) {
      var it = list[0];
      var s3 = sec(t("pos.size"));
      var g = el("div", "grid2");
      function num(lbl, val, apply) {
        var f = el("label", "fld");
        f.appendChild(el("span", "fld-lbl", lbl));
        var i = el("input", "inp sm num");
        i.type = "text"; i.inputMode = "decimal"; i.value = val;
        i.addEventListener("change", function () { apply(i.value); });
        i.addEventListener("keydown", function (e) { if (e.key === "Enter") i.blur(); });
        f.appendChild(i);
        g.appendChild(f);
      }
      num(t("pos.x"), AT.fmtLen(it.x), function (v) { var n = AT.parseLen(v); if (n !== null) edit(function (x) { x.x = n; }); });
      num(t("pos.y"), AT.fmtLen(it.y), function (v) { var n = AT.parseLen(v); if (n !== null) edit(function (x) { x.y = n; }); });
      if (it.t !== "line") {
        num(t("pos.w"), AT.fmtLen(it.w), function (v) {
          var n = AT.parseLen(v);
          if (n === null || n < 1) return;
          edit(function (x) {
            if (x.ax.k === "text" && !AX.isCurved(x)) { x.w = n; return; }
            if (x.ax.k === "icon" || x.ax.k === "text") { var k = n / x.w; x.h *= k; if (x.ax.k === "text") x.ax.size *= k; }
            x.w = n;
            ED.coverClamp(x);
          });
        });
        num(t("pos.h"), AT.fmtLen(it.h), function (v) {
          var n = AT.parseLen(v);
          if (n === null || n < 1) return;
          edit(function (x) {
            if (x.ax.k === "text") return false;
            if (x.ax.k === "icon") x.w = x.w * n / x.h;
            x.h = n;
            ED.coverClamp(x);
          });
        });
        num(t("pos.rot"), String(Math.round(it.rot || 0)), function (v) {
          var n = parseFloat(String(v).replace(",", "."));
          if (isFinite(n)) edit(function (x) { x.rot = ((n + 180) % 360 + 360) % 360 - 180; });
        });
      }
      s3.appendChild(g);
      s3.appendChild(el("p", "hint", AT.unitLbl()));
      body.appendChild(s3);
    }
    layersSection(body);
  };

  // --- Layers (wave CV-1): the page's elements, front first, groups
  // as one row that opens; tap picks, drag the grip (mouse or finger)
  // to move an element or a whole group in front of or behind others.
  var openGroups = {};
  function layerLabel(it) {
    var ax = it.ax || {};
    if (ax.k === "text") { var s0 = String(ax.tx || "").replace(/\s+/g, " ").trim(); return s0 ? (s0.length > 40 ? s0.slice(0, 39) + "…" : s0) : t("ly.text"); }
    if (ax.k === "photo") return ax.vid ? t("ly.video") : (it.nm || t("ly.photo"));
    return t("ly." + (ax.k || "shape"));
  }
  function layersSection(body) {
    var s = sec(t("ly.h"));
    var pageItems = ED.items().filter(function (it) { return !(it.ax && it.ax.bg) && !(it.ax && it.ax.tg); }).sort(M.byZ).reverse();
    if (!pageItems.length) { s.appendChild(el("p", "hint", t("ly.none"))); body.appendChild(s); return; }
    var ul = el("ul", "ly-list");
    ul.setAttribute("role", "list");
    var rows = [], seen = {};
    pageItems.forEach(function (it) {
      if (it.grp) {
        if (seen[it.grp]) return;
        seen[it.grp] = 1;
        var members = pageItems.filter(function (o) { return o.grp === it.grp; });
        if (members.length > 1) {
          rows.push({ grp: it.grp, ids: members.map(function (o) { return o.id; }) });
          if (openGroups[it.grp]) members.forEach(function (o) { rows.push({ it: o, ids: [o.id], inner: 1 }); });
          return;
        }
      }
      rows.push({ it: it, ids: [it.id] });
    });
    rows.forEach(function (r) {
      var on = r.ids.every(function (id) { return ED.sel.indexOf(id) >= 0; }) && (r.grp ? ED.sel.length === r.ids.length : ED.sel.length === 1);
      var li = el("li", "ly-row" + (on ? " on" : "") + (r.inner ? " inner" : "") + (r.grp ? " grp" : ""));
      var grip = el("button", "ly-grip", "⋮⋮"); grip.type = "button";
      grip.setAttribute("aria-label", t("ly.drag"));
      li.appendChild(grip);
      if (r.grp) {
        var fold = el("button", "ly-fold", openGroups[r.grp] ? "▾" : "▸"); fold.type = "button";
        fold.setAttribute("aria-expanded", openGroups[r.grp] ? "true" : "false");
        fold.setAttribute("aria-label", t(openGroups[r.grp] ? "ly.close" : "ly.open"));
        fold.addEventListener("click", function () { openGroups[r.grp] = !openGroups[r.grp]; renderDrawer(); });
        li.appendChild(fold);
      }
      var name = btn("ly-name", r.grp ? t("ly.group", { n: r.ids.length }) : layerLabel(r.it), function () {
        if (r.inner) { ED.inGrp = r.it.grp; ED.select([r.it.id]); }
        else { ED.inGrp = null; ED.select(r.ids); }
      });
      if (r.it && r.it.lock) name.appendChild(el("span", "ly-tag", t("ly.locked")));
      if (r.it && r.it.hide) name.appendChild(el("span", "ly-tag", t("ly.hidden")));
      li.appendChild(name);
      li._row = r;
      grip.addEventListener("pointerdown", function (e) { dragRow(e, li, ul); });
      ul.appendChild(li);
    });
    s.appendChild(ul);
    s.appendChild(el("p", "hint", t("ly.hint")));
    body.appendChild(s);
  }
  // Drag a row by its grip: a line shows where it lands; let go to move.
  function dragRow(e, li, ul) {
    e.preventDefault();
    var grip = e.currentTarget, line = el("div", "ly-drop"), target = null;
    try { grip.setPointerCapture(e.pointerId); } catch (err) {}
    li.classList.add("dragging");
    function rowsNow() { return Array.prototype.filter.call(ul.children, function (c) { return c._row && c !== li; }); }
    function where(y) {
      var list = rowsNow(), i = 0;
      while (i < list.length && y > list[i].getBoundingClientRect().top + list[i].offsetHeight / 2) i++;
      return { i: i, list: list };
    }
    function move(ev) {
      var w = where(ev.clientY);
      target = w;
      if (w.i < w.list.length) ul.insertBefore(line, w.list[w.i]); else ul.appendChild(line);
    }
    function up(ev) {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", up);
      li.classList.remove("dragging");
      if (line.parentNode) line.parentNode.removeChild(line);
      if (!target || ev.type === "pointercancel") return;
      // rows run front first: landing before row i puts the moved
      // elements just in front of that row (of its front-most element)
      var list = target.list, below = list[target.i] ? list[target.i]._row : null;
      ED.reorder(li._row.ids, below ? below.ids[0] : null);
    }
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
  }

  // ---------- 3. Context bar ----------
  function renderCtx() {
    var bar = $("ctx");
    if (!bar || !AT.doc) return;
    if (bar.contains(document.activeElement) && document.activeElement.tagName !== "BUTTON") return;
    bar.innerHTML = "";
    var list = ED.selItems();
    if (ED.cropId) return;
    if (!list.length) {
      var bg = bgItem();
      bar.appendChild(colourBtn(t("ctx.bg"), bg && bg.ax.k === "shape" ? bg.ax.fc : "", bg && bg.ax.g, { kind: "bg" }));
      var bb = btn("ctx-txt", t("ctx.bg"), function () { openView("background"); });
      bar.appendChild(bb);
      bar.appendChild(btn("ctx-txt" + (view === "animate" ? " on" : ""), t("ctx.animate"), function () { openView("animate"); }));
      bar.appendChild(tool("layers", t("ly.h"), function () { openView("position"); }, view === "position"));
      bar.appendChild(el("span", "ctx-hint", t("ctx.hint")));
      return;
    }
    var one = list.length === 1 ? list[0] : null;
    var k = one ? one.ax.k : "";
    if (one && one.lock) {
      bar.appendChild(tool("unlock", t("ctx.unlock"), function () { edit(function (it) { it.lock = 0; }); }, true));
      return;
    }
    if (k === "text") textTools(bar, one);
    else if (k === "shape") shapeTools(bar, one);
    else if (k === "icon") iconTools(bar, one);
    else if (k === "photo") photoTools(bar, one);
    else if (k === "line") lineTools(bar, one);
    else if (k === "table") tableTools(bar, one);
    else if (k === "chart") chartTools(bar, one);
    else bar.appendChild(el("span", "ctx-hint", t("ctx.n", { n: list.length })));
    var bg = blendOf(list);
    if (bg || (list.length === 2 && BL.canBlend(list[0], list[1]))) {
      if (k !== "shape") bar.appendChild(sep());
      bar.appendChild(tool("blend", t("ctx.blend"), blendPop, !!bg));
    }
    if (ED.vec && ED.vec.canCombine && ED.vec.canCombine(list)) {
      if (k !== "shape") bar.appendChild(sep());
      bar.appendChild(tool("ops", PEs("pe.ops"), opsMenu));
    }
    if (ED.vec && ED.vec.canTextPath && ED.vec.canTextPath(list)) {
      bar.appendChild(sep());
      bar.appendChild(tool("textpath", PEs("pe.textPath"), function () { ED.vec.textPath(); }));
    }
    bar.appendChild(sep());
    if (list.length > 1 && AX.colorsOf(list).length) bar.appendChild(tool("palette", t("ctx.colors"), colorsPop));
    if (ED.canGroup()) bar.appendChild(tool("group", t("grp.group"), ED.group));
    if (ED.inGroup()) bar.appendChild(tool("ungroup", t("grp.ungroup"), ED.ungroup));
    bar.appendChild(tool("roller", t("cs.copy"), ED.copyStyle, !!ED.brush));
    bar.appendChild(tool("position", t("ctx.position"), function () { openView("position"); }, view === "position"));
    bar.appendChild(tool("op", t("ctx.op"), opacityPop));
    bar.appendChild(tool("link", t("ctx.link"), linkPop, list.some(function (x) { return !!AX.linkOf(x); })));
    if (AT.io && AT.io.svgSelection && window.AtelierWeb) bar.appendChild(tool("svg", t("ctx.svg"), function (b) {
      AT.menu(b, [{ label: t("svg.copy"), fn: function () { AT.io.svgSelection("copy"); } }, { label: t("svg.save"), fn: function () { AT.io.svgSelection("save"); } }]);
    }));
    bar.appendChild(tool("anim", t("ctx.animate"), function () { openView("animate"); }, view === "animate"));
    bar.appendChild(tool("lock", t("ctx.lock"), function () { edit(function (it) { it.lock = 1; }); }));
    bar.appendChild(tool("copy", t("ctx.dup"), ED.duplicate));
    bar.appendChild(tool("trash", t("ctx.del"), ED.remove));
  }
  AT.renderCtx = renderCtx;

  // The colours of a selection or group (an emoji, an illustration):
  // pick one to change it everywhere in the selection (wave PK-1).
  function colorsPop(anchor) {
    var cols = AX.colorsOf(ED.selItems()).slice(0, 16);
    AT.popover(anchor, function (m, close) {
      m.appendChild(el("div", "fld-lbl", t("ctx.colors")));
      var g = el("div", "sw-row");
      cols.forEach(function (c) {
        var b = el("button", "ctx-btn colour-btn");
        b.type = "button"; b.title = c; b.setAttribute("aria-label", t("ctx.colorOne", { c: c }));
        b.appendChild(chip(c));
        b.addEventListener("click", function () { close(); openColour({ kind: "swap", from: c }); });
        g.appendChild(b);
      });
      m.appendChild(g);
      m.appendChild(el("p", "hint", t("ctx.colorsHint")));
    });
  }

  // ---------- Combine shapes, outline stroke (vector wave V2) ----------
  function PEs(k) { return window.orosDK.pathedit.str(k); }
  function opsMenu(anchor) {
    AT.menu(anchor, ["union", "subtract", "intersect", "exclude"].map(function (kind) {
      return { label: PEs("pe." + kind), fn: function () { ED.vec.combine(kind); } };
    }));
  }
  // text on a path (wave V3): where it starts, which side, release
  function tpSection(it) {
    var tp = AX.tpOf(it), s = sec(PEs("pe.textPath"));
    s.appendChild(slider(PEs("pe.tpStart"), 0, 100, 0.5, tp.o, function (v) { ED.vec.tpSet(it.id, { o: v }); }, function (v) { return Math.round(v) + "%"; }));
    var row = el("div", "dlg-actions");
    row.appendChild(btn("btn", PEs("pe.tpFlip"), function () { ED.vec.tpSet(it.id, { s: tp.s === -1 ? 1 : -1 }); }));
    row.appendChild(btn("btn", PEs("pe.tpOff"), function () { ED.vec.tpOff(it.id); }));
    s.appendChild(row);
    return s;
  }
  function outlineBtn(m, it, close) {
    if (!ED.vec || !ED.vec.canOutline || !ED.vec.canOutline(it)) return;
    var row = el("div", "dlg-actions");
    row.appendChild(btn("btn", PEs("pe.outline"), function () { if (close) close(); ED.vec.outline(it.id); }));
    m.appendChild(row);
  }

  // ---------- Blend (wave C1, blend.js) ----------
  // The blend the picked elements belong to: a step of it, or one of
  // its two ends picked alone.
  function blendOf(list) {
    for (var i = 0; i < list.length; i++) { var g = BL.groupOf(list[i]); if (g) return g; }
    if (list.length !== 1) return "";
    var id = list[0].id, found = "";
    AT.doc.items.forEach(function (it) {
      var bl = it.ext && it.ext.bl;
      if (!found && bl && (bl.a === id || bl.b === id) && BL.ends(AT.doc, bl.g)) found = bl.g;
    });
    return found;
  }
  function blendPop(anchor) {
    var list = ED.selItems(), g = blendOf(list);
    var first = g ? BL.members(AT.doc, g)[0] : null;
    var n = first ? first.ext.bl.n : BL.DEF_STEPS, live = !!(g && BL.ends(AT.doc, g));
    AT.popover(anchor, function (m, close) {
      m.classList.add("bl-pop");
      m.appendChild(el("div", "fld-lbl", t("ctx.blend")));
      if (g && !live) m.appendChild(el("p", "hint warn", t("bl.gone")));
      if (!g || live) {
        m.appendChild(slider(t("bl.steps"), BL.MIN_STEPS, BL.MAX_STEPS, 1, n, function (v) {
          n = v;
          if (g) AT.op(function (d, nw) { if (!BL.update(d, g, v, nw)) return false; });
        }));
      }
      m.appendChild(el("p", "hint", t("bl.hint")));
      var row = el("div", "dlg-actions");
      if (g) {
        row.appendChild(btn("btn", t("bl.release"), function () {
          AT.op(function (d, nw) { if (!BL.release(d, g, nw)) return false; });
          close();
          AT.toast(t("bl.released"));
        }));
        if (live) row.appendChild(btn("btn primary", t("bl.update"), function () {
          AT.op(function (d, nw) { if (!BL.update(d, g, n, nw)) return false; });
          close();
        }));
      } else {
        row.appendChild(btn("btn primary", t("bl.make"), function () {
          var res = null;
          AT.op(function (d, nw) { res = BL.make(d, list[0].id, list[1].id, n, nw); if (!res) return false; });
          close();
          if (res) AT.toast(t("bl.made", { n: res.ids.length }), t("btn.undo"), AT.undo);
          else AT.toast(t("bl.full"));
        }));
      }
      m.appendChild(row);
    });
  }

  function opacityPop(anchor) {
    var it = ED.selItems()[0];
    AT.popover(anchor, function (m) {
      m.appendChild(slider(t("ctx.op"), 0, 100, 1, it ? it.op : 100, function (v) { edit(function (x) { x.op = v; }); }, function (v) { return v + "%"; }));
    });
  }

  // The link of the picked elements (item ext.lnk, AX.normLink): the
  // web page export and the PDF make them clickable.
  function linkPop(anchor) {
    var list = ED.selItems(), cur = "";
    list.forEach(function (x) { if (!cur) cur = AX.linkOf(x); });
    AT.popover(anchor, function (m, close) {
      m.classList.add("lnk-pop");
      var inp = el("input", "inp sm");
      inp.type = "url"; inp.inputMode = "url"; inp.autocomplete = "off"; inp.spellcheck = false;
      inp.value = cur; inp.placeholder = t("lnk.ph"); inp.maxLength = 2000;
      inp.setAttribute("aria-label", t("ctx.link"));
      var err = el("p", "hint warn");
      err.hidden = true;
      function save() {
        var v = inp.value.trim();
        if (v && !AX.normLink(v)) { err.textContent = t("lnk.bad"); err.hidden = false; inp.focus(); return; }
        edit(function (x) { AX.setLink(x, v); });
        close();
      }
      inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); save(); } });
      inp.addEventListener("input", function () { err.hidden = true; });
      m.appendChild(el("div", "fld-lbl", t("ctx.link")));
      m.appendChild(inp);
      m.appendChild(err);
      m.appendChild(el("p", "hint", t("lnk.hint")));
      var row = el("div", "dlg-actions");
      if (cur) row.appendChild(btn("btn", t("lnk.remove"), function () { edit(function (x) { AX.setLink(x, ""); }); close(); }));
      row.appendChild(btn("btn primary", t("lnk.save"), save));
      m.appendChild(row);
      setTimeout(function () { try { inp.focus(); } catch (e) {} }, 0);
    });
  }

  function textTools(bar, it) {
    var a = it.ax;
    var fname = AT.fonts ? AT.fonts.name(a.font) : T.FAMILIES[a.font || "sans"].name;
    var f = btn("ctx-sel ctx-font" + (view === "fonts" ? " on" : ""), fname, function () { openView("fonts"); });
    f.setAttribute("aria-label", t("ctx.font") + ": " + fname); f.title = t("ctx.font");
    bar.appendChild(f);
    var sz = el("div", "ctx-size");
    var minus = AT.iconBtn("minus", t("ctx.size"), "ctx-btn sm");
    var inp = el("input", "inp sm num");
    inp.type = "text"; inp.inputMode = "decimal"; inp.value = String(Math.round(a.size * 10) / 10);
    inp.setAttribute("aria-label", t("ctx.size")); inp.title = t("ctx.size");
    var plus = AT.iconBtn("plus", t("ctx.size"), "ctx-btn sm");
    function setSize(v) { if (v > 0) edit(function (x) { x.ax.size = Math.min(2000, Math.max(2, v)); if (x.ax.cv && !AX.tpOf(x)) x.w = AX.curveLayout(M.normItem(x)).w; }); }
    minus.addEventListener("click", function () { setSize(Math.round(a.size / 1.1)); });
    plus.addEventListener("click", function () { setSize(Math.round(a.size * 1.1)); });
    inp.addEventListener("change", function () { var v = parseFloat(inp.value.replace(",", ".")); inp.blur(); setSize(v); });
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") inp.blur(); });
    sz.appendChild(minus); sz.appendChild(inp); sz.appendChild(plus);
    bar.appendChild(sz);
    bar.appendChild(colourBtn(t("ctx.colour"), a.fc || "#000000", null, { kind: "fill" }));
    bar.appendChild(tool("bold", t("ctx.bold"), function () { edit(function (x) { x.ax.b = x.ax.b ? 0 : 1; }); }, !!a.b));
    bar.appendChild(tool("italic", t("ctx.italic"), function () { edit(function (x) { x.ax.i = x.ax.i ? 0 : 1; }); }, !!a.i));
    bar.appendChild(tool("underline", t("ctx.underline"), function () { edit(function (x) { x.ax.u = x.ax.u ? 0 : 1; }); }, !!a.u));
    bar.appendChild(tool("caps", t("ctx.caps"), function () { edit(function (x) { x.ax.caps = x.ax.caps ? 0 : 1; }); }, !!a.caps));
    var al = a.al || "l", nextAl = { l: "c", c: "r", r: "j", j: "l" };
    bar.appendChild(tool("a" + al, t("ctx.align"), function () { edit(function (x) { x.ax.al = nextAl[x.ax.al || "l"]; }); }));
    bar.appendChild(tool("spacing", t("ctx.spacing"), function (b) {
      AT.popover(b, function (m) {
        m.appendChild(slider(t("ctx.lh"), 70, 300, 5, a.lh || 120, function (v) { edit(function (x) { x.ax.lh = v; }); }, function (v) { return (v / 100).toFixed(2); }));
        m.appendChild(slider(t("ctx.tr"), -200, 1000, 10, a.tr || 0, function (v) { edit(function (x) { x.ax.tr = v; if (x.ax.cv && !AX.tpOf(x)) x.w = AX.curveLayout(M.normItem(x)).w; }); }));
      });
    }));
    bar.appendChild(btn("ctx-txt" + (view === "effects" ? " on" : ""), t("ctx.effects"), function () { openView("effects"); }));
    if (AX.tpOf(it)) bar.appendChild(tool("textpath", PEs("pe.textPath"), function () { openView("effects"); }, view === "effects"));
    bar.appendChild(tool("edit", t("ctx.edit"), function () { ED.enterText(it.id); }));
    if (AT.ai) { var aiT = tool("ai", t("ai.menu"), function (b) { AT.ai.textMenu(b, it); }); aiT.classList.add("oros-ai"); bar.appendChild(aiT); }   // NOAI-1
  }

  function shapeTools(bar, it) {
    var a = it.ax;
    bar.appendChild(colourBtn(t("ctx.fill"), a.fc, a.g, { kind: "fill" }));
    var sb = colourBtn(t("ctx.stroke"), a.sc && it.sw > 0 ? a.sc : "", null, { kind: "stroke" });
    sb.classList.add("stroke");
    bar.appendChild(sb);
    if (ED.vec && ED.vec.canEdit(it)) bar.appendChild(tool("nodes", window.orosDK.pathedit.str("pe.edit"), function () { ED.vec.edit(it.id); }, ED.vec.busyWith(it.id)));
    bar.appendChild(btn("ctx-txt", t("ctx.sw"), function (e) {
      AT.popover(e.currentTarget, function (m, close) {
        var mx = Math.max(20, Math.round(Math.min(it.w, it.h) / 4));
        m.appendChild(slider(t("ctx.weight"), 0, mx, mx > 60 ? 1 : 0.5, it.sw || 0, function (v) {
          edit(function (x) { x.sw = v; if (v > 0 && !x.ax.sc) x.ax.sc = "#000000"; });
        }));
        var c = el("label", "chk");
        var cb = el("input"); cb.type = "checkbox"; cb.checked = !!it.dash;
        cb.addEventListener("change", function () { edit(function (x) { x.dash = cb.checked ? 1 : 0; }); });
        c.appendChild(cb); c.appendChild(el("span", "", t("ctx.dashed")));
        m.appendChild(c);
        outlineBtn(m, it, close);
      });
    }));
    if (a.shp === "rounded" || a.shp === "bubble") {
      bar.appendChild(btn("ctx-txt", t("ctx.round"), function (e) {
        AT.popover(e.currentTarget, function (m) {
          m.appendChild(slider(t("ctx.round"), 0, 100, 1, a.rd === undefined ? AX.RD_DEF : a.rd, function (v) { edit(function (x) { x.ax.rd = v; }); }));
        });
      }));
    }
  }

  function iconTools(bar, it) {
    bar.appendChild(colourBtn(t("ctx.colour"), it.ax.sc || "#000000", null, { kind: "fill" }));
    var own = AX.iconOwn(it);
    if (own && own.f) return;                      // a filled pack icon has no outline to weigh
    bar.appendChild(btn("ctx-txt", t("ctx.weight"), function (e) {
      AT.popover(e.currentTarget, function (m) {
        m.appendChild(slider(t("ctx.weight"), 0.5, 4, 0.25, it.sw > 0 ? it.sw : 2, function (v) { edit(function (x) { x.sw = v; }); }));
      });
    }));
  }

  function lineTools(bar, it) {
    bar.appendChild(colourBtn(t("ctx.colour"), it.ax.sc || "#000000", null, { kind: "fill" }));
    bar.appendChild(btn("ctx-txt", t("ctx.weight"), function (e) {
      AT.popover(e.currentTarget, function (m, close) {
        var mx = Math.max(20, Math.round(Math.min(AT.doc.setup.w, AT.doc.setup.h) / 20));
        m.appendChild(slider(t("ctx.weight"), 0.5, mx, 0.5, it.sw || 1, function (v) { edit(function (x) { x.sw = v; }); }));
        var c = el("label", "chk");
        var cb = el("input"); cb.type = "checkbox"; cb.checked = !!it.dash;
        cb.addEventListener("change", function () { edit(function (x) { x.dash = cb.checked ? 1 : 0; }); });
        c.appendChild(cb); c.appendChild(el("span", "", t("ctx.dashed")));
        m.appendChild(c);
        outlineBtn(m, it, close);
      });
    }));
    ["as", "ae"].forEach(function (end) {
      bar.appendChild(btn("ctx-txt", t(end === "as" ? "ctx.start" : "ctx.end"), function (e) {
        AT.menu(e.currentTarget, AX.HEADS.map(function (hd) {
          return { label: t("ctx.head." + (hd || "none")), on: (it.ax[end] || "") === hd, fn: function () { edit(function (x) { if (hd) x.ax[end] = hd; else delete x.ax[end]; }); } };
        }));
      }));
    });
  }

  // A size field with − and + (text size of a table, labels of a chart).
  function sizeBox(cur, set) {
    var sz = el("div", "ctx-size");
    var minus = AT.iconBtn("minus", t("ctx.size"), "ctx-btn sm");
    var inp = el("input", "inp sm num");
    inp.type = "text"; inp.inputMode = "decimal"; inp.value = String(Math.round(cur * 10) / 10);
    inp.setAttribute("aria-label", t("ctx.size")); inp.title = t("ctx.size");
    var plus = AT.iconBtn("plus", t("ctx.size"), "ctx-btn sm");
    minus.addEventListener("click", function () { set(Math.max(2, Math.round(cur / 1.1 * 10) / 10)); });
    plus.addEventListener("click", function () { set(Math.min(2000, Math.round(cur * 1.1 * 10) / 10)); });
    inp.addEventListener("change", function () { var v = parseFloat(inp.value.replace(",", ".")); inp.blur(); if (v > 0) set(Math.min(2000, Math.max(2, v))); });
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") inp.blur(); });
    sz.appendChild(minus); sz.appendChild(inp); sz.appendChild(plus);
    return sz;
  }
  function tableTools(bar, it) {
    var a = it.ax;
    bar.appendChild(btn("ctx-txt", t("tb.edit"), function () { AT.objects.editTable(it.id); }));
    var fname = AT.fonts ? AT.fonts.name(a.font || "sans") : T.FAMILIES[a.font || "sans"].name;
    var f = btn("ctx-sel ctx-font" + (view === "fonts" ? " on" : ""), fname, function () { openView("fonts"); });
    f.setAttribute("aria-label", t("ctx.font") + ": " + fname); f.title = t("ctx.font");
    bar.appendChild(f);
    bar.appendChild(sizeBox(a.size || AX.TABLE_SIZE, function (v) { edit(function (x) { x.ax.size = v; }); }));
    bar.appendChild(colourBtn(t("ctx.colour"), a.fc || AX.OB.INK, null, { kind: "fill" }));
    bar.appendChild(colourBtn(t("tb.headColour"), a.tb.ac || AX.OB.HEAD, null, { kind: "head" }));
    bar.appendChild(colourBtn(t("tb.bandColour"), a.tb.bf || AX.OB.BAND, null, { kind: "band" }));
    var sb = colourBtn(t("tb.lineColour"), it.sw > 0 ? a.sc || AX.OB.RULE : "", null, { kind: "stroke" });
    sb.classList.add("stroke");
    bar.appendChild(sb);
    bar.appendChild(btn("ctx-txt", t("ctx.sw"), function (e) {
      AT.popover(e.currentTarget, function (m) {
        var mx = Math.max(8, Math.round((a.size || AX.TABLE_SIZE) / 2));
        m.appendChild(slider(t("ctx.weight"), 0, mx, 0.5, it.sw || 0, function (v) { edit(function (x) { x.sw = v; }); }));
      });
    }));
    var al = a.al || "l", nextAl = { l: "c", c: "r", r: "l" };
    bar.appendChild(tool("a" + al, t("ctx.align"), function () { edit(function (x) { var n = nextAl[x.ax.al || "l"]; if (n === "l") delete x.ax.al; else x.ax.al = n; }); }));
  }
  function chartTools(bar, it) {
    var a = it.ax;
    bar.appendChild(btn("ctx-txt", t("ch.edit"), function () { AT.objects.editChart(it.id); }));
    bar.appendChild(colourBtn(t("ch.bg"), a.fc || "", null, { kind: "fill" }));
    bar.appendChild(colourBtn(t("ch.ink"), a.ch.tc || AX.OB.INK, null, { kind: "ink" }));
    var auto = Math.max(6, Math.min(40, Math.min(it.w, it.h) / 26));
    bar.appendChild(sizeBox(a.size || auto, function (v) { edit(function (x) { x.ax.size = v; }); }));
  }

  function photoTools(bar, it) {
    bar.appendChild(btn("ctx-txt" + (view === "filters" ? " on" : ""), t("ctx.filters"), function () { openView("filters"); }));
    bar.appendChild(btn("ctx-txt" + (view === "adjust" ? " on" : ""), t("ctx.adjust"), function () { openView("adjust"); }));
    bar.appendChild(btn("ctx-txt" + (view === "pfx" ? " on" : ""), t("ctx.pfx"), function () { openView("pfx"); }));
    bar.appendChild(tool("crop", t("ctx.crop"), function () { ED.enterCrop(it.id); }));
    bar.appendChild(tool("flip", t("ctx.flip"), function (b) {
      AT.menu(b, [
        { label: t("ctx.flipH"), on: !!it.ax.flh, fn: function () { edit(function (x) { x.ax.flh = x.ax.flh ? 0 : 1; }); } },
        { label: t("ctx.flipV"), on: !!it.ax.flv, fn: function () { edit(function (x) { x.ax.flv = x.ax.flv ? 0 : 1; }); } }
      ]);
    }));
    bar.appendChild(tool("mask", t("ctx.mask"), function () { openView("mask"); }, view === "mask"));
    bar.appendChild(tool("replace", t("ctx.replace"), function () { AT.io.uploadImage(it.id); }));
    if (AT.ai && !it.ax.vid) bar.appendChild(tool("cutout", t("ai.cut"), function () { AT.ai.cutout(it.id); }));
    if (AT.magic && !it.ax.vid) {
      bar.appendChild(tool("erase", t("ai.erase"), function () { AT.magic.erase(it.id); }));
      bar.appendChild(tool("grab", t("ai.grab"), function () { AT.magic.grab(it.id); }));
      if (AT.magic.edit) {
        // NOAI-2: Magic edit / expand ask an image AI service: hidden with «No AI»
        var me = tool("medit", t("ai.edit"), function () { AT.magic.edit(it.id); }); me.classList.add("oros-ai"); bar.appendChild(me);
        var mx = tool("mexpand", t("ai.expand"), function () { AT.magic.expand(it.id); }); mx.classList.add("oros-ai"); bar.appendChild(mx);
      }
    }
    if (AT.editPic && AT.editPic.can(it)) bar.appendChild(tool("editpic", t("ctx.editPic"), function () { AT.editPic.open(it.id); }));
    if (it.ax.vid) bar.insertBefore(btn("ctx-txt" + (view === "video" ? " on" : ""), t("ctx.video"), function () { openView("video"); }), bar.firstChild);
    if (AT.collage && AT.collage.isCell(it)) bar.insertBefore(btn("ctx-txt" + (view === "collage" ? " on" : ""), t("ctx.collage"), AT.collage.open), bar.firstChild);
  }

  // ---------- 4. Wiring ----------
  var CONTEXT_VIEWS = { colour: 1, effects: 1, filters: 1, adjust: 1, pfx: 1, mask: 1, position: 1, animate: 1, fonts: 1, video: 1 };
  function viewFits() {
    if (!view || !CONTEXT_VIEWS[view] || view === "animate") return true;
    var one = sel1(), list = ED.selItems();
    if (view === "position") return list.length > 0;
    if (view === "colour") return colourTarget && colourTarget.kind === "bg" ? true : !!one;
    if (view === "effects") return one && one.ax.k === "text";
    if (view === "fonts") return list.some(function (it) { return it.ax.k === "text" || it.ax.k === "table"; });
    if (view === "video") return !!(one && one.ax.vid);
    return one && one.ax.k === "photo";
  }

  AT.on("boot", function () {
    $("drawer-close").addEventListener("click", closeDrawer);
    AT.setIcon($("drawer-close"), "close", t("drawer.close"));
    renderRail();
  });
  AT.on("open", function () {
    closeDrawer();
    if (window.matchMedia && window.matchMedia("(min-width: 1000px)").matches) openView("templates");
    renderCtx();
  });
  AT.on("sel", function () {
    if (!viewFits()) closeDrawer();
    else if (view && CONTEXT_VIEWS[view]) renderDrawer();
    renderCtx();
  });
  AT.on("doc", function () {
    if (AT.inGesture()) return;
    renderCtx();
    if (view && view !== "elements" && view !== "templates" && view !== "text" && !$("drawer").contains(document.activeElement)) renderDrawer();
  });
  AT.on("remote", function () { renderCtx(); renderDrawer(); });
})();
