// ============================================================
// orOS Layout — panels + dialogs (v1.0.0)
// Side panels: Properties (selection or page), Pages (spreads,
// masters), Styles (paragraph + character), Colours (swatches).
// Dialogs (one <dialog>, centred, R32): new document, document
// setup, export, paragraph / character style, swatch, recovered
// text. The "More" menu.
// On a phone the side panel is a bottom sheet (Panels button).
// ============================================================
(function () {
  "use strict";

  var LY = window.LY, M = LY.M, R = LY.R, T = LY.T, t = LY.t, $ = LY.$, el = LY.el;
  var ED = LY.ed, BL = window.LayoutBlend;
  var TABS = ["props", "pages", "styles", "colors", "learn"];
  var tab = "props";

  // ---------- Form helpers ----------
  function field(label, input, cls) {
    var w = el("label", "fld" + (cls ? " " + cls : ""));
    w.appendChild(el("span", "fld-lbl", label));
    w.appendChild(input);
    return w;
  }
  // A numeric input in the doc unit (or raw with unit === "raw").
  // onSet(pt) on Enter / blur / arrow keys.
  function numInput(value, onSet, opts) {
    opts = opts || {};
    var inp = el("input", "inp num");
    inp.type = "text";
    inp.inputMode = "decimal";
    inp.autocomplete = "off";
    var raw = opts.unit === "raw";
    function show(v) { inp.value = v === null || v === undefined ? "" : raw ? String(Math.round(v * 100) / 100) : LY.fmt(v); }
    show(value);
    var last = inp.value;
    function commit() {
      if (inp.value === last) return;
      var v = raw ? parseFloat(String(inp.value).replace(",", ".")) : LY.parse(inp.value);
      if (v === null || !isFinite(v)) { inp.value = last; return; }
      if (opts.min !== undefined) v = Math.max(opts.min, v);
      if (opts.max !== undefined) v = Math.min(opts.max, v);
      last = inp.value;
      onSet(v);
    }
    inp.addEventListener("change", commit);
    inp.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); commit(); inp.select(); }
      else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        var cur = raw ? parseFloat(inp.value) : LY.parse(inp.value);
        if (!isFinite(cur)) cur = 0;
        var step = (e.shiftKey ? 10 : 1) * (raw ? (opts.step || 1) : M.fromUnit(1, LY.unit()) * (LY.unit() === "mm" ? 1 : LY.unit() === "in" || LY.unit() === "cm" ? 0.1 : 1));
        var nv = cur + (e.key === "ArrowUp" ? step : -step);
        if (opts.min !== undefined) nv = Math.max(opts.min, nv);
        if (opts.max !== undefined) nv = Math.min(opts.max, nv);
        show(nv); last = inp.value; onSet(nv);
      }
    });
    if (opts.label) inp.setAttribute("aria-label", opts.label);
    return inp;
  }
  function select(options, value, onSet) {
    var s = el("select", "inp");
    options.forEach(function (o) {
      var op = el("option", "", o[1]);
      op.value = o[0];
      if (o[0] === value) op.selected = true;
      s.appendChild(op);
    });
    s.addEventListener("change", function () { onSet(s.value); });
    return s;
  }
  function check(label, on, onSet) {
    var w = el("label", "chk");
    var c = el("input"); c.type = "checkbox"; c.checked = !!on;
    c.addEventListener("change", function () { onSet(c.checked ? 1 : 0); });
    w.appendChild(c); w.appendChild(el("span", "", label));
    return w;
  }
  function seg(options, value, onSet) {
    var w = el("div", "seg");
    options.forEach(function (o) {
      var b = el("button", "seg-btn" + (o[0] === value ? " on" : ""));
      b.type = "button";
      if (o[2]) { b.innerHTML = LY.icon(o[2]); b.title = o[1]; b.setAttribute("aria-label", o[1]); }
      else b.textContent = o[1];
      b.setAttribute("aria-pressed", o[0] === value ? "true" : "false");
      b.addEventListener("click", function () { onSet(o[0]); });
      w.appendChild(b);
    });
    return w;
  }
  function btn(label, fn, cls) {
    var b = el("button", "btn" + (cls ? " " + cls : ""), label);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  }
  function section(title) {
    var s = el("section", "pn-sec");
    if (title) s.appendChild(el("h3", "pn-h", title));
    return s;
  }
  function row() { return el("div", "pn-row"); }
  function swatchName(sw) { return LY.label(sw.name); }

  function swatchPicker(value, onSet, allowNone) {
    var w = el("div", "swp");
    var doc = LY.doc;
    if (allowNone !== false) {
      var n = el("button", "sw none" + (!value ? " on" : ""));
      n.type = "button"; n.title = t("props.none2"); n.setAttribute("aria-label", t("props.none2"));
      n.addEventListener("click", function () { onSet(""); });
      w.appendChild(n);
    }
    doc.swatches.forEach(function (sw) {
      var b = el("button", "sw" + (sw.id === value ? " on" : ""));
      b.type = "button";
      b.style.background = M.cssColor(doc, sw.id);
      b.title = swatchName(sw); b.setAttribute("aria-label", swatchName(sw));
      b.setAttribute("aria-pressed", sw.id === value ? "true" : "false");
      b.addEventListener("click", function () { onSet(sw.id); });
      w.appendChild(b);
    });
    return w;
  }

  // Apply fn(item, now) to every selected item as one undo step.
  function editSel(fn) {
    var ids = ED.sel.slice();
    LY.op(function (doc, now) {
      var any = false;
      ids.forEach(function (id) {
        var it = M.find(doc.items, id);
        if (!it) return;
        if (fn(it, now, doc) !== false) { M.touch(it, now); any = true; }
      });
      if (!any) return false;
    });
  }
  function common(items, key) {
    var v = items[0][key];
    for (var i = 1; i < items.length; i++) if (items[i][key] !== v) return null;
    return v;
  }

  // ---------- Tabs + refresh ----------
  function buildTabs() {
    var host = $("side-tabs");
    host.innerHTML = "";
    TABS.forEach(function (k) {
      var b = el("button", "side-tab", t("tab." + k));
      b.type = "button";
      b.setAttribute("role", "tab");
      b.setAttribute("data-tab", k);
      b.addEventListener("click", function () { setTab(k); });
      host.appendChild(b);
    });
  }
  function setTab(k) {
    tab = k;
    [].forEach.call(document.querySelectorAll(".side-tab"), function (b) {
      var on = b.getAttribute("data-tab") === k;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    refresh(true);
  }
  LY.panels = { setTab: setTab };

  var refreshTimer = null;
  function refresh(force) {
    if (!LY.doc) return;
    var body = $("side-body");
    var a = document.activeElement;
    if (!force && a && body.contains(a) && (a.tagName === "INPUT" || a.tagName === "SELECT")) return;
    var scroll = body.scrollTop;
    body.innerHTML = "";
    if (tab === "props") buildProps(body);
    else if (tab === "pages") buildPages(body);
    else if (tab === "styles") buildStyles(body);
    else if (tab === "learn" && LY.startUI) LY.startUI.learn(body);
    else buildColors(body);
    body.scrollTop = scroll;
  }
  LY.panels.refresh = refresh;
  function soon() { clearTimeout(refreshTimer); refreshTimer = setTimeout(function () { refresh(false); }, 60); }

  // ---------- Properties ----------
  function buildProps(body) {
    var items = ED.selItems(), doc = LY.doc;
    if (!items.length) { buildPageProps(body); return; }
    var one = items.length === 1 ? items[0] : null;
    var head = el("p", "pn-title", one ? typeName(one) : t("props.multi", { n: items.length }));
    body.appendChild(head);

    // position + size
    var s1 = section(t("props.pos"));
    var g = el("div", "grid2");
    // LY-RATIO (Δ2): the chain beside W and H; on, a typed W or H keeps the proportions
    var PRO = window.LayoutPro, sizable = items.filter(function (it) { return it.t !== "line"; });
    var locked = sizable.length > 0 && sizable.every(function (it) { return PRO.ratioLocked(it); });
    [["x", "props.x"], ["y", "props.y"], ["w", "props.w"], ["h", "props.h"]].forEach(function (d) {
      var v = common(items, d[0]);
      g.appendChild(field(t(d[1]), numInput(v, function (val) {
        editSel(function (it) {
          if (it.lock) return false;
          if ((d[0] === "w" || d[0] === "h") && it.t !== "line") {
            var nz = PRO.sizeTyped(it, d[0], val, PRO.ratioLocked(it));
            if (it.t === "img" && it.fit === "custom" && it.w > 0 && PRO.ratioLocked(it)) { var k = nz.w / it.w; it.isc = (it.isc || 1) * k; it.ix = (it.ix || 0) * k; it.iy = (it.iy || 0) * k; }
            it.w = nz.w; it.h = nz.h;
            return;
          }
          it[d[0]] = val;
        });
      }, { label: t(d[1]) })));
    });
    s1.appendChild(g);
    if (sizable.length) {
      var chain = el("button", "icon-btn ratio-lock" + (locked ? " on" : ""), locked ? "\ud83d\udd17" : "\u26d3\ufe0e");
      chain.type = "button";
      chain.setAttribute("aria-pressed", locked ? "true" : "false");
      chain.title = t(locked ? "props.ratio.on" : "props.ratio.off");
      chain.setAttribute("aria-label", t("props.ratio"));
      chain.addEventListener("click", function () {
        editSel(function (it) { if (it.t === "line") return false; it.ext = Object.assign({}, it.ext || {}, { ar: locked ? 0 : 1 }); });
      });
      var rr = el("div", "ratio-row");
      rr.appendChild(chain);
      rr.appendChild(el("span", "hint", t(locked ? "props.ratio.on" : "props.ratio.off")));
      s1.appendChild(rr);
    }
    var g2 = el("div", "grid2");
    g2.appendChild(field(t("props.rot"), numInput(common(items, "rot"), function (v) {
      editSel(function (it) { if (it.lock) return false; it.rot = ((v + 540) % 360) - 180; });
    }, { unit: "raw", min: -360, max: 360, step: 1 })));
    // LY-ROT (Δ4): turn 90° either way, or back to 0°
    var rotRow = el("div", "rot-row");
    [["\u21ba", "props.rotL", -90], ["\u21bb", "props.rotR", 90], ["0\u00b0", "props.rot0", null]].forEach(function (b) {
      var btn = el("button", "btn small", b[0]);
      btn.type = "button"; btn.title = t(b[1]); btn.setAttribute("aria-label", t(b[1]));
      btn.addEventListener("click", function () {
        editSel(function (it) {
          if (it.lock) return false;
          it.rot = b[2] === null ? 0 : window.LayoutPro.rotOf((it.rot || 0) + b[2]);
        });
      });
      rotRow.appendChild(btn);
    });
    g2.appendChild(field(t("props.op") + " %", numInput(common(items, "op"), function (v) {
      editSel(function (it) { it.op = Math.round(v); });
    }, { unit: "raw", min: 0, max: 100, step: 5 })));
    s1.appendChild(g2);
    s1.appendChild(rotRow);
    body.appendChild(s1);

    // fill + stroke
    var s2 = section();
    if (!items.every(function (it) { return it.t === "line"; })) {
      s2.appendChild(el("span", "fld-lbl", t("props.fill")));
      s2.appendChild(swatchPicker(common(items, "fill"), function (id) { editSel(function (it) { if (it.t === "line") return false; it.fill = id; delete it.gr; }); }));
    }
    s2.appendChild(el("span", "fld-lbl", t("props.stroke")));
    s2.appendChild(swatchPicker(common(items, "stroke"), function (id) { editSel(function (it) { it.stroke = id; if (id && !(it.sw > 0)) it.sw = 1; }); }));
    var g3 = el("div", "grid2");
    g3.appendChild(field(t("props.sw") + " (pt)", numInput(common(items, "sw"), function (v) {
      editSel(function (it) { it.sw = v; });
    }, { unit: "raw", min: 0, max: 200, step: 0.25 })));
    if (items.some(function (it) { return it.t === "rect" || it.t === "img" || it.t === "text"; })) {
      g3.appendChild(field(t("props.r"), numInput(common(items, "r"), function (v) {
        editSel(function (it) { if (it.t === "ell" || it.t === "line" || it.t === "path") return false; it.r = Math.max(0, v); });
      }, { min: 0 })));
    }
    s2.appendChild(g3);
    s2.appendChild(check(t("props.dash"), common(items, "dash"), function (v) { editSel(function (it) { it.dash = v; }); }));
    var VC = LY.ed.vec, PEs = window.orosDK.pathedit.str;
    if (VC && one && VC.canOutline(one)) { var ro = row(); ro.appendChild(btn(PEs("pe.outline"), function () { VC.outline(one.id); }, "small")); s2.appendChild(ro); }
    if (VC && VC.canTextPath && VC.canTextPath(items)) { var rt = row(); rt.appendChild(btn(PEs("pe.textPath"), function () { VC.textPath(); }, "small")); s2.appendChild(rt); }
    if (VC && one && VC.canTextOutline && VC.canTextOutline(one)) { var rl = row(); rl.appendChild(btn(PEs("pe.toOutlines"), function () { VC.textOutline(one.id); }, "small")); s2.appendChild(rl); }
    if (VC && VC.canCombine(items)) {
      s2.appendChild(el("span", "fld-lbl", PEs("pe.ops")));
      var rc = row();
      ["union", "subtract", "intersect", "exclude"].forEach(function (k) { rc.appendChild(btn(PEs("pe." + k), function () { VC.combine(k); }, "small")); });
      s2.appendChild(rc);
    }
    body.appendChild(s2);
    // object styles (LY-W5b, objstyles.js)
    if (window.LY_OS) body.appendChild(window.LY_OS.section(items));

    if (one && (one.t === "rect" || one.t === "ell" || one.t === "path")) body.appendChild(gradSection(one));
    if (one && one.t === "text") body.appendChild(textSection(one));
    if (one && one.t === "img") { body.appendChild(imageSection(one)); if (one.a) body.appendChild(adjSection(one)); }

    var sb = blendSection(items);
    if (sb) body.appendChild(sb);
    body.appendChild(fxSection(items));

    // wrap
    var s4 = section(t("props.wrap"));
    s4.appendChild(seg([["none", t("props.wrap.none")], ["box", t("props.wrap.box")], ["ell", t("props.wrap.ell")]], common(items, "wrap"), function (v) {
      editSel(function (it) { it.wrap = v; });
    }));
    if (items.some(function (it) { return it.wrap !== "none"; })) {
      s4.appendChild(field(t("props.wo"), numInput(common(items, "wo"), function (v) { editSel(function (it) { it.wo = v; }); })));
      // by the frame, its outline or the picture's transparent edges (W4b)
      var wcOf = function (it) { return (it.ext && it.ext.wc) || "box"; };
      var wcs = items.map(wcOf), wc = wcs.every(function (v) { return v === wcs[0]; }) ? wcs[0] : "";
      var opts = [["box", t("props.wc.box")], ["shape", t("props.wc.shape")]];
      if (items.every(function (it) { return it.t === "img" && it.a; })) opts.push(["alpha", t("props.wc.alpha")]);
      s4.appendChild(el("span", "fld-lbl", t("props.wc")));
      s4.appendChild(seg(opts, wc, function (v) {
        var ids = items.map(function (it) { return it.id; });
        var set = function (prof) {
          LY.op(function (d2, now) { return window.LayoutPro.setWrap(d2, ids, { wc: v, prof: prof }, now) ? undefined : false; });
        };
        if (v !== "alpha") { set(null); return; }
        Promise.all(items.map(function (it) { return LY.io.wrapProfile(it); })).then(function (list) {
          var prof = {};
          items.forEach(function (it, i) { if (list[i]) prof[it.id] = list[i]; });
          set(prof);
          if (list.some(function (p) { return p && !p.length; })) LY.toast(t("props.wc.opaque"));
        });
      }));
    }
    body.appendChild(s4);

    // arrange + align
    var s5 = section(t("props.arrange"));
    var r1 = row();
    [["front", "front"], ["fwd", "fwd"], ["bwd", "bwd"], ["back", "toBack"]].forEach(function (d) {
      var b = LY.iconBtn(d[1], t("props." + d[0]));
      b.addEventListener("click", function () { ED.arrange(d[0]); });
      r1.appendChild(b);
    });
    s5.appendChild(r1);
    s5.appendChild(el("span", "fld-lbl", t("props.align") + " " + (one ? t("props.alignTo") : t("props.alignSel"))));
    var r2 = row();
    ["al", "ac", "ar", "at", "am", "ab"].concat(items.length > 2 ? ["dh", "dv"] : []).forEach(function (k) {
      var b = LY.iconBtn(k, t("props." + k));
      b.addEventListener("click", function () { ED.align(k); });
      r2.appendChild(b);
    });
    s5.appendChild(r2);
    var r3 = row();
    var locked = common(items, "lock");
    var lb = LY.iconBtn(locked ? "lock" : "unlock", t("props.lock"), locked ? "on" : "");
    lb.setAttribute("aria-pressed", locked ? "true" : "false");
    lb.addEventListener("click", function () { var v = locked ? 0 : 1; editSel(function (it) { it.lock = v; }); });
    r3.appendChild(lb);
    var hb = LY.iconBtn("eye", t("props.hide"));
    hb.addEventListener("click", function () { editSel(function (it) { it.hide = 1; }); ED.select([]); LY.toast(t("hide.done")); });
    r3.appendChild(hb);
    if (items.length > 1) r3.appendChild(btn(t("props.group"), ED.group, "small"));
    if (items.some(function (it) { return it.grp; })) r3.appendChild(btn(t("props.ungroup"), ED.ungroup, "small"));
    if (items.some(function (it) { return it.ov; })) r3.appendChild(btn(t("ms.reset"), ED.resetToMaster, "small"));
    var dupB = LY.iconBtn("copy", t("props.dup")); dupB.addEventListener("click", ED.duplicate); r3.appendChild(dupB);
    var delB = LY.iconBtn("trash", t("props.del"), "danger"); delB.addEventListener("click", ED.deleteSel); r3.appendChild(delB);
    s5.appendChild(r3);
    // anchored in the text (W4b): one picture or shape moves with its
    // place in a story, like a big letter in the line
    if (one && one.t !== "text" && one.t !== "line" && !M.find(doc.masters, one.pg)) {
      if (one.ext && typeof one.ext.anc === "string") {
        s5.appendChild(el("p", "hint", t("anc.on")));
        s5.appendChild(btn(t("anc.off"), function () {
          LY.op(function (d2, now) { return window.LayoutPro.releaseItem(d2, one.id, now) ? undefined : false; });
        }, "small"));
      } else if (!one.lock) {
        var spot = anchorSpot(one);
        if (spot) s5.appendChild(btn(t("anc.add"), function () {
          LY.op(function (d2, now) { return window.LayoutPro.anchorItem(d2, one.id, spot.sid, spot.p, spot.o, now) ? undefined : false; });
        }, "small"));
      }
    }
    body.appendChild(s5);
    void doc;
  }

  // Where a frame would be anchored: the text frame on its page under
  // its top-left corner (else the nearest one), the line nearest its
  // top, at that line's start. → { sid, p, o } or null
  function anchorSpot(it) {
    var doc = LY.doc, L = ED.L, best = null;
    if (!L) return null;
    doc.items.forEach(function (f) {
      if (f.t !== "text" || f.pg !== it.pg || f.hide || !L.frames[f.id] || f.story === (it.ext && it.ext.anc)) return;
      var lines = L.frames[f.id].lines;
      if (!lines.length) return;
      var inside = it.x >= f.x && it.x <= f.x + f.w && it.y >= f.y && it.y <= f.y + f.h;
      var dx = Math.max(0, f.x - it.x, it.x - (f.x + f.w)), dy = Math.max(0, f.y - it.y, it.y - (f.y + f.h));
      var dist = inside ? 0 : Math.sqrt(dx * dx + dy * dy);
      var ln = lines.reduce(function (a, l) { return Math.abs(f.y + l.y - it.y) < Math.abs(f.y + a.y - it.y) ? l : a; }, lines[0]);
      if (!best || dist < best.dist) best = { dist: dist, sid: f.story, p: ln.p, o: ln.o0 || 0 };
    });
    return best;
  }

  // Blend (wave C1, blend.js): two shapes picked → make the steps;
  // a step (or an end picked alone) → steps, Update, Release.
  // ---------- Effects (LY-W14) ----------
  // drop shadow, outer glow, soft edges (pictures) and blend mode, in
  // it.ext.fx (model itemFx reads them checked)
  var FX_DEF = { sh: { x: 3, y: 3, b: 4, c: "", o: 50 }, gl: { b: 6, c: "", o: 60 } };
  function fxOf(it) { return (it.ext && it.ext.fx && typeof it.ext.fx === "object") ? it.ext.fx : {}; }
  function setFx(items, fn) {
    editSel(function (it) {
      if (it.lock) return false;
      var fx = JSON.parse(JSON.stringify(fxOf(it)));
      if (fn(fx, it) === false) return false;
      Object.keys(fx).forEach(function (k) { if (fx[k] === undefined || fx[k] === null || fx[k] === "") delete fx[k]; });
      var x = Object.assign({}, it.ext || {});
      if (Object.keys(fx).length) x.fx = fx; else delete x.fx;
      if (Object.keys(x).length) it.ext = x; else delete it.ext;
    });
  }
  function fxSection(items) {
    var s = section(t("fx.title")), first = M.itemFx(items[0]) || {};
    var same = function (fn) { var v = fn(items[0]); return items.every(function (it) { return fn(it) === v; }) ? v : ""; };
    s.appendChild(field(t("fx.bm"), select([["", t("fx.bm.normal")]].concat(M.BLENDS.map(function (b) { return [b, t("fx.bm." + b)]; })),
      same(function (it) { return (M.itemFx(it) || {}).bm || ""; }), function (v) { setFx(items, function (fx) { fx.bm = v || undefined; }); })));
    [["sh", "fx.sh"], ["gl", "fx.gl"]].forEach(function (d) {
      var k = d[0], on = items.every(function (it) { return !!(M.itemFx(it) || {})[k]; });
      s.appendChild(check(t(d[1]), on, function (v) {
        setFx(items, function (fx) { if (v) fx[k] = Object.assign({}, FX_DEF[k], fx[k] || {}); else delete fx[k]; });
      }));
      if (!on) return;
      var e = first[k] || FX_DEF[k], g = el("div", "grid2");
      var num = function (f, lbl, lo, hi, st) {
        g.appendChild(field(t(lbl), numInput(e[f], function (v) {
          setFx(items, function (fx) { fx[k] = Object.assign({}, FX_DEF[k], fx[k] || {}); fx[k][f] = Math.max(lo, Math.min(hi, v)); });
        }, { unit: "raw", min: lo, max: hi, step: st })));
      };
      if (k === "sh") { num("x", "fx.x", -144, 144, 0.5); num("y", "fx.y", -144, 144, 0.5); }
      num("b", "fx.b", k === "gl" ? 0.5 : 0, 72, 0.5);
      num("o", "fx.o", 0, 100, 5);
      s.appendChild(g);
      s.appendChild(el("span", "fld-lbl", t("fx.c")));
      s.appendChild(swatchPicker(e.c || "", function (id) { setFx(items, function (fx) { fx[k] = Object.assign({}, FX_DEF[k], fx[k] || {}); fx[k].c = id || ""; }); }, true));
    });
    if (items.every(function (it) { return it.t === "img"; })) {
      s.appendChild(field(t("fx.fe"), numInput(first.fe || 0, function (v) {
        setFx(items, function (fx) { fx.fe = v > 0 ? Math.min(144, v) : undefined; });
      }, { unit: "raw", min: 0, max: 144, step: 1 })));
    }
    return s;
  }

  function blendSection(items) {
    var doc = LY.doc, g = "";
    items.forEach(function (it) { if (!g) g = BL.groupOf(it); });
    if (!g && items.length === 1) doc.items.forEach(function (it) {
      var bl = it.ext && it.ext.bl;
      if (!g && bl && (bl.a === items[0].id || bl.b === items[0].id) && BL.ends(doc, bl.g)) g = bl.g;
    });
    if (!g && !(items.length === 2 && BL.canBlend(items[0], items[1]))) return null;
    var s = section(t("bl.title")), live = !!(g && BL.ends(doc, g));
    var first = g ? BL.members(doc, g)[0] : null, n = first ? first.ext.bl.n : BL.DEF_STEPS;
    if (g && !live) s.appendChild(el("p", "hint", t("bl.gone")));
    if (!g || live) {
      s.appendChild(field(t("bl.steps"), numInput(n, function (v) {
        n = BL.steps(v);
        if (g) LY.op(function (d, now) { if (!BL.update(d, g, n, now)) return false; });
      }, { unit: "raw", min: BL.MIN_STEPS, max: BL.MAX_STEPS, step: 1, label: t("bl.steps") })));
    }
    var r = row();
    if (g) {
      if (live) r.appendChild(btn(t("bl.update"), function () { LY.op(function (d, now) { if (!BL.update(d, g, n, now)) return false; }); }, "small"));
      r.appendChild(btn(t("bl.release"), function () {
        LY.op(function (d, now) { if (!BL.release(d, g, now)) return false; });
        LY.toast(t("bl.released"));
      }, "small"));
    } else {
      r.appendChild(btn(t("bl.make"), function () {
        var res = null, a = items[0].id, b = items[1].id;
        LY.op(function (d, now) { res = BL.make(d, a, b, n, now); if (!res) return false; });
        LY.toast(res ? t("bl.made", { n: res.ids.length }) : t("bl.full"));
      }, "small primary"));
    }
    s.appendChild(r);
    s.appendChild(el("p", "hint", t("bl.hint")));
    return s;
  }

  function typeName(it) {
    return t(it.t === "text" ? "props.text" : it.t === "img" ? "props.image" : it.t === "rect" ? "tool.rect" : it.t === "ell" ? "tool.ell" : it.t === "path" ? "props.path" : "tool.line").replace(/ \(.\)$/, "");
  }

  // Gradient fill of a rect / ellipse / path: kind, first and last
  // colour, and the angle of a linear one (stops in between are kept).
  var GRAD_GEOM = { l: { x1: 0, y1: 0.5, x2: 1, y2: 0.5 }, r: { x1: 0.5, y1: 0.5, x2: 1, y2: 1 } };
  function gradSection(it) {
    var s = section(t("props.grad")), g = it.gr;
    s.appendChild(seg([["", t("props.none2")], ["l", t("props.grad.l")], ["r", t("props.grad.r")]], g ? g.k : "", function (k) {
      editSel(function (x) {
        if (!k) { if (!x.gr) return false; x.fill = x.gr.st[0][1]; delete x.gr; return; }
        var st = x.gr ? x.gr.st : [[0, x.fill || "sw-black", 100], [1, "sw-paper", 100]], G = GRAD_GEOM[k];
        x.gr = { k: k, x1: G.x1, y1: G.y1, x2: G.x2, y2: G.y2, st: st };
      });
    }));
    if (!g) return s;
    function setStop(i, id) {
      editSel(function (x) {
        if (!x.gr) return false;
        var st = x.gr.st.map(function (q) { return q.slice(); });
        st[i < 0 ? st.length - 1 : i][1] = id;
        x.gr = { k: x.gr.k, x1: x.gr.x1, y1: x.gr.y1, x2: x.gr.x2, y2: x.gr.y2, st: st };
      });
    }
    s.appendChild(el("span", "fld-lbl", t("props.grad.from")));
    s.appendChild(swatchPicker(g.st[0][1], function (id) { setStop(0, id); }, false));
    s.appendChild(el("span", "fld-lbl", t("props.grad.to")));
    s.appendChild(swatchPicker(g.st[g.st.length - 1][1], function (id) { setStop(-1, id); }, false));
    if (g.k === "l") {
      var ang = Math.round(Math.atan2((g.y2 - g.y1) * it.h, (g.x2 - g.x1) * it.w) * 180 / Math.PI);
      s.appendChild(field(t("props.grad.ang"), numInput(ang, function (v) {
        editSel(function (x) {
          if (!x.gr || x.gr.k !== "l") return false;
          var a = v * Math.PI / 180, c = Math.cos(a), n = Math.sin(a);
          var half = (Math.abs(x.w * c) + Math.abs(x.h * n)) / 2;
          var dx = c * half / Math.max(0.5, x.w), dy = n * half / Math.max(0.5, x.h);
          x.gr = { k: "l", x1: 0.5 - dx, y1: 0.5 - dy, x2: 0.5 + dx, y2: 0.5 + dy, st: x.gr.st };
        });
      }, { unit: "raw", min: -360, max: 360, step: 15 })));
    }
    return s;
  }

  function textSection(it) {
    var s = section(t("props.text"));
    var doc = LY.doc, ch = M.chain(doc, it.story), i = 0;
    ch.forEach(function (f, k) { if (f.id === it.id) i = k; });
    s.appendChild(btn(t("props.edit"), function () { LY.story.open(it.id); }, "primary block"));
    var g = el("div", "grid2");
    g.appendChild(field(t("props.cols"), numInput(it.cols, function (v) { editSel(function (x) { if (x.t !== "text") return false; x.cols = Math.round(v); }); }, { unit: "raw", min: 1, max: 20, step: 1 })));
    g.appendChild(field(t("props.gut"), numInput(it.gut, function (v) { editSel(function (x) { if (x.t !== "text") return false; x.gut = Math.max(0, v); }); }, { min: 0 })));
    g.appendChild(field(t("props.ins"), numInput(it.ins, function (v) { editSel(function (x) { if (x.t !== "text") return false; x.ins = Math.max(0, v); }); }, { min: 0 })));
    s.appendChild(g);
    s.appendChild(el("span", "fld-lbl", t("props.va")));
    // justify = frame ext.vj (LY-W5b): va stays as it was, so an older orOS keeps it
    var vjOn = !!(it.ext && it.ext.vj);
    s.appendChild(seg([["t", t("props.va.t")], ["c", t("props.va.c")], ["b", t("props.va.b")], ["j", t("props.va.j")]], vjOn ? "j" : it.va, function (v) {
      editSel(function (x) {
        if (x.t !== "text") return false;
        if (v === "j") { x.ext = x.ext || {}; x.ext.vj = 1; return; }
        x.va = v;
        if (x.ext) { delete x.ext.vj; if (!Object.keys(x.ext).length) delete x.ext; }
      });
    }));
    if (ch.length > 1) s.appendChild(el("p", "hint", t("props.chain", { i: i + 1, n: ch.length })));
    var tp = it.ext && it.ext.tp, VC = LY.ed.vec, PEs = window.orosDK.pathedit.str;
    if (tp && VC && VC.tpSet) {                     // text on a path (wave V3)
      s.appendChild(el("span", "fld-lbl", PEs("pe.textPath")));
      s.appendChild(field(PEs("pe.tpStart") + " (%)", numInput(tp.o || 0, function (v) { VC.tpSet(it.id, { o: v }); }, { unit: "raw", min: 0, max: 100, step: 1 })));
      var rp = row();
      rp.appendChild(btn(PEs("pe.tpFlip"), function () { VC.tpSet(it.id, { s: tp.s === -1 ? 1 : -1 }); }, "small"));
      rp.appendChild(btn(PEs("pe.tpOff"), function () { VC.tpOff(it.id); }, "small"));
      s.appendChild(rp);
    }
    var isMaster = !!M.find(doc.masters, it.pg);
    if (!isMaster) {
      var r = el("div", "pn-col");
      r.appendChild(btn(t("props.threadNext"), function () { ED.threadNext(it.id); }, "small"));
      if (ED.L && ED.L.overset[it.story]) r.appendChild(btn(t("props.autoflow"), function () { ED.autoflow(it.id); }, "small"));
      if (i < ch.length - 1) r.appendChild(btn(t("props.unthread"), function () { ED.unthread(it.id); }, "small"));
      s.appendChild(r);
    }
    return s;
  }

  // Colour corrections of a picture (W4b): kept in the document, not
  // in the file, so they change or come off at any time; screen, PDF,
  // e-book and SVG all show them (render.js adjOf / io.js adjust).
  var adjOpen = false;
  function adjSection(it) {
    var s = section(""), a = R.adjOf(it) || {};
    var det = el("details", "pn-det");
    det.open = adjOpen || !!R.adjOf(it);
    det.addEventListener("toggle", function () { adjOpen = det.open; });
    det.appendChild(el("summary", "pn-h", t("adj.title")));
    function set(rec) {
      LY.op(function (d2, now) { return window.LayoutPro.setPicture(d2, ED.sel.slice(), null, { adj: rec }, now) ? undefined : false; });
    }
    function val(id, k, d) { return a[id] && a[id][k] !== undefined ? a[id][k] : d; }
    // one number of one correction; the others of it stay as they are
    function num(id, k, d, lo, hi, step) {
      return numInput(val(id, k, d), function (v) {
        var cur = Object.assign({}, a[id] || {}), rec = {};
        cur[k] = v; rec[id] = cur;
        set(rec);
      }, { unit: "raw", min: lo, max: hi, step: step || 1 });
    }
    det.appendChild(check(t("adj.gray"), !!a.gray, function (v) { set({ gray: v ? 1 : 0 }); }));
    function group(title, cells) {
      det.appendChild(el("span", "fld-lbl", title));
      var g = el("div", "grid2");
      cells.forEach(function (c) { g.appendChild(field(t(c[0]), c[1])); });
      det.appendChild(g);
    }
    group(t("adj.bcT"), [["adj.b", num("bc", "b", 0, -150, 150)], ["adj.c", num("bc", "c", 0, -100, 100)]]);
    group(t("adj.hslT"), [["adj.h", num("hsl", "h", 0, -180, 180)], ["adj.s", num("hsl", "s", 0, -100, 100)], ["adj.l", num("hsl", "l", 0, -100, 100)]]);
    group(t("adj.levels"), [["adj.ib", num("levels", "ib", 0, 0, 254)], ["adj.iw", num("levels", "iw", 255, 1, 255)], ["adj.g", num("levels", "g", 1, 0.1, 9.99, 0.05)],
      ["adj.ob", num("levels", "ob", 0, 0, 255)], ["adj.ow", num("levels", "ow", 255, 0, 255)]]);
    group(t("adj.curves"), [["adj.cs", num("curves", "s", 64, 0, 255)], ["adj.cm", num("curves", "m", 128, 0, 255)], ["adj.ch", num("curves", "h", 192, 0, 255)]]);
    group(t("adj.balance"), [["adj.r", num("balance", "r", 0, -100, 100)], ["adj.gr", num("balance", "g", 0, -100, 100)], ["adj.bl", num("balance", "b", 0, -100, 100)]]);
    if (R.adjOf(it)) det.appendChild(btn(t("adj.off"), function () { set("none"); }, "small"));
    if (!window.PhotoLab || !window.PhotoLab.adjust) det.appendChild(el("p", "hint warn", t("adj.noLib")));
    s.appendChild(det);
    return s;
  }

  function imageSection(it) {
    var s = section(t("props.image"));
    s.appendChild(btn(it.a ? t("props.replace") : t("props.place"), function () { LY.io.placeImage(it.id); }, "primary block"));
    // a page of a PDF, Scribus or InDesign file as the picture (W4b)
    s.appendChild(btn(t("pp.menu"), function () { LY.io.placePage(it.id); }, "small"));
    var pp = it.ext && it.ext.pp;
    if (pp && it.a) s.appendChild(el("p", "hint", t("pp.from", { f: pp.f, p: pp.p })));
    if (it.a) {
      s.appendChild(seg([["fit", t("props.fit")], ["fill", t("props.fillf")]], it.fit === "custom" ? "" : it.fit, function (v) {
        editSel(function (x) { if (x.t !== "img") return false; x.fit = v; R.uniform(x); });
      }));
      // mirrored, and the frame to the picture's proportions (W4)
      var fl = R.flipOf(it), fr = el("div", "grid2");
      function flipTo(h, v) {
        var f = (h ? "h" : "") + (v ? "v" : "");
        LY.op(function (d2, now) { return window.LayoutPro.setPicture(d2, ED.sel.slice(), null, { flip: f || "none" }, now) ? undefined : false; });
      }
      fr.appendChild(check(t("props.flipH"), fl.h, function (v) { flipTo(v, fl.v); }));
      fr.appendChild(check(t("props.flipV"), fl.v, function (v) { flipTo(fl.h, v); }));
      s.appendChild(fr);
      s.appendChild(btn(t("props.frameToPic"), function () {
        LY.op(function (d2, now) { return window.LayoutPro.setPicture(d2, ED.sel.slice(), null, { fit: "frame" }, now) ? undefined : false; });
      }, "small"));
      var r = R.imageRect(it);
      var sc = it.iw ? r.w / it.iw : 1;
      var g = el("div", "grid2");
      // scale as % of 72 ppi (1 px = 1 pt)
      g.appendChild(field(t("props.scale") + " %", numInput(sc * 100, function (v) {
        editSel(function (x) {
          if (x.t !== "img") return false;
          var cur = R.imageRect(x), k = Math.max(0.1, v) / 100;
          var cx = cur.x + cur.w / 2, cy = cur.y + cur.h / 2;
          x.fit = "custom"; x.isc = k; R.uniform(x);
          x.ix = cx - x.iw * k / 2; x.iy = cy - x.ih * k / 2;
        });
      }, { unit: "raw", min: 0.1, max: 100000, step: 5 })));
      g.appendChild(field(t("props.offx"), numInput(r.x, function (v) {
        editSel(function (x) { if (x.t !== "img") return false; var cur = R.imageRect(x); x.fit = "custom"; x.isc = cur.w / (x.iw || 1); x.ix = v; x.iy = cur.y; });
      })));
      g.appendChild(field(t("props.offy"), numInput(r.y, function (v) {
        editSel(function (x) { if (x.t !== "img") return false; var cur = R.imageRect(x); x.fit = "custom"; x.isc = cur.w / (x.iw || 1); x.iy = v; x.ix = cur.x; });
      })));
      s.appendChild(g);
      var ppi = Math.round(R.effectivePpi(it));
      s.appendChild(el("p", "hint" + (ppi < 150 ? " warn" : ""), ppi < 150 ? t("props.ppiLow", { n: ppi }) : t("props.ppi", { n: ppi })));
      if (LY.A.isMissing(it.a)) s.appendChild(el("p", "hint warn", t("props.missing")));
    }
    // what the picture shows, for screen readers and e-books (LY-OUT)
    var alt = el("textarea", "inp");
    alt.rows = 2; alt.maxLength = 1000;
    alt.value = (it.ext && typeof it.ext.alt === "string") ? it.ext.alt : "";
    alt.placeholder = t("props.altEg");
    alt.disabled = !!(it.ext && it.ext.deco);
    alt.addEventListener("change", function () {
      var v = alt.value.replace(/\s+/g, " ").trim().slice(0, 1000);
      editSel(function (x) {
        if (x.t !== "img" || ((x.ext && x.ext.alt) || "") === v) return false;
        x.ext = Object.assign({}, x.ext || {});
        if (v) x.ext.alt = v; else delete x.ext.alt;
        if (!Object.keys(x.ext).length) delete x.ext;
      });
    });
    s.appendChild(field(t("props.alt"), alt));
    // CAPTION (Chris 2026-11-28): a suggestion made on the device
    // (../caption/ui.js, Florence-2) fills the field; the person checks
    // it, and leaving the field (change) saves it as before.
    if (it.a && window.Worker && window.indexedDB) {
      var altNote = el("p", "hint");
      altNote.setAttribute("role", "status");
      var altBtn = btn(t("props.altAuto"), function () { suggestAlt(it, alt, altNote, altBtn); }, "small");
      altBtn.disabled = alt.disabled;
      s.appendChild(altBtn);
      s.appendChild(altNote);
    }
    s.appendChild(check(t("props.deco"), it.ext && it.ext.deco, function (v) {
      editSel(function (x) {
        if (x.t !== "img" || !!(x.ext && x.ext.deco) === !!v) return false;
        x.ext = Object.assign({}, x.ext || {});
        if (v) x.ext.deco = 1; else delete x.ext.deco;
        if (!Object.keys(x.ext).length) delete x.ext;
      });
    }));
    // data merge: the CSV column with this frame's picture
    var mf = el("input", "inp");
    mf.type = "text"; mf.maxLength = 60; mf.autocomplete = "off"; mf.spellcheck = false;
    mf.value = it.mf || ""; mf.placeholder = t("props.mfEg");
    mf.addEventListener("change", function () {
      var v = mf.value.replace(/[{}]/g, "").trim();
      editSel(function (x) { if (x.t !== "img" || (x.mf || "") === v) return false; if (v) x.mf = v; else delete x.mf; });
    });
    s.appendChild(field(t("props.mf"), mf));
    s.appendChild(el("p", "hint", t("props.mfHint")));
    return s;
  }

  var captionUiP = null;
  function captionUi() {
    if (window.OrosCaptionUI) return Promise.resolve(window.OrosCaptionUI);
    if (!captionUiP) {
      var own = document.querySelector('script[src*="panels.js"]'), v = own && /\?v=[^#]*/.exec(own.getAttribute("src") || "");
      captionUiP = new Promise(function (resolve, reject) {
        var sc = document.createElement("script");
        sc.src = "../caption/ui.js" + (v ? v[0] : "");
        sc.onload = function () { if (window.OrosCaptionUI) resolve(window.OrosCaptionUI); else reject(new Error("load")); };
        sc.onerror = function () { reject(new Error("load")); };
        document.head.appendChild(sc);
      });
      captionUiP.catch(function () { captionUiP = null; });
    }
    return captionUiP;
  }
  function askYes(text, okText, noText) {
    return new Promise(function (resolve) {
      var yes = false;
      LY.openDialog(t("props.altAuto"), function (body, close) {
        body.appendChild(el("p", "", text));
        var act = el("div", "dlg-actions");
        act.appendChild(btn(noText, close));
        act.appendChild(btn(okText, function () { yes = true; close(); }, "primary"));
        body.appendChild(act);
        var d = body.parentNode;
        d.addEventListener("close", function () { resolve(yes); }, { once: true });
      });
    });
  }
  function suggestAlt(it, field, note, b) {
    if (b.disabled) return;
    b.disabled = true;
    var ui = null;
    captionUi().then(function (u) {
      ui = u;
      return LY.A.blob(it.a);
    }).then(function (blob) {
      if (!blob) { var e = new Error("image"); e.code = "image"; throw e; }
      return ui.suggest(blob, { lang: LY.LANG, task: "short", confirm: askYes,
        status: function (txt) { note.textContent = txt; },
        cancelled: function () { return !note.isConnected; } });
    }).then(function (r) {
      b.disabled = false;
      if (!r) { note.textContent = ""; return; }
      if (!field.isConnected) return;
      field.value = r.text;
      note.textContent = r.note;
      // Saved when the person leaves the field, as a typed one is
      // (a value set by code fires no change of its own).
      field.addEventListener("blur", function () { field.dispatchEvent(new Event("change")); }, { once: true });
      field.focus();
      if (document.activeElement !== field) field.dispatchEvent(new Event("change"));   // panel hidden meanwhile
    }, function (e) {
      b.disabled = false;
      note.textContent = "";
      if (e && e.code === "cancelled") return;
      LY.toast(ui ? ui.failText(e, LY.LANG) : t("props.altFail"));
    });
  }

  function buildPageProps(body) {
    var doc = LY.doc, s = doc.setup;
    body.appendChild(el("p", "pn-title", t("props.doc")));
    var sec = section();
    sec.appendChild(el("p", "hint", t("props.size") + ": " + LY.fmt(s.w) + " × " + LY.fmt(s.h) + " " + t("unit." + s.unit)));
    sec.appendChild(btn(t("props.setup"), function () { LY.dlg.setup(); }, "block"));
    body.appendChild(sec);
    if (!ED.master) {
      var pg = ED.curPage();
      if (pg) {
        var s2 = section(t("props.pageMaster"));
        s2.appendChild(masterSelect(pg));
        if (pg.ms) s2.appendChild(btn(t("ms.detach"), ED.detachAll, "small"));
        body.appendChild(s2);
        var hidden = LY.doc.items.filter(function (it) { return it.pg === pg.id && it.hide; });
        if (hidden.length) {
          var s3 = section();
          s3.appendChild(btn(t("hide.show", { n: hidden.length }), function () { showHidden(pg.id); }, "small"));
          body.appendChild(s3);
        }
      }
    } else {
      var hm = LY.doc.items.filter(function (it) { return it.pg === ED.master && it.hide; });
      if (hm.length) {
        var s4 = section();
        s4.appendChild(btn(t("hide.show", { n: hm.length }), function () { showHidden(ED.master); }, "small"));
        body.appendChild(s4);
      }
    }
    body.appendChild(el("p", "hint", t("props.none")));
    body.appendChild(el("p", "hint", t("ruler.hint")));
  }
  // Hidden objects come back (and get selected) on one page or master.
  function showHidden(owner) {
    var ids = [];
    LY.op(function (doc, now) {
      doc.items.forEach(function (it) { if (it.pg === owner && it.hide) { it.hide = 0; M.touch(it, now); ids.push(it.id); } });
      if (!ids.length) return false;
    });
    if (ids.length) ED.select(ids);
  }

  function masterSelect(pg) {
    var opts = [["", t("props.noMaster")]].concat(LY.doc.masters.map(function (m) { return [m.id, m.pre + " · " + LY.label(m.name)]; }));
    return select(opts, pg.ms, function (v) {
      LY.op(function (doc, now) { var p = M.find(doc.pages, pg.id); if (!p) return false; p.ms = v; M.touch(p, now); });
    });
  }

  // ---------- Pages ----------
  var thumbCache = {};
  function buildPages(body) {
    var doc = LY.doc;
    var cur = ED.curPage();
    var tools = row();
    var acts = [["plus", "pages.add", addPage], ["copy", "pages.dup", dupPage], ["up", "pages.up", function () { movePage(-1); }],
                ["down", "pages.down", function () { movePage(1); }], ["trash", "pages.del", delPage]];
    acts.forEach(function (a) {
      var b = LY.iconBtn(a[0], t(a[1]), a[0] === "trash" ? "danger" : "");
      b.addEventListener("click", a[2]);
      if (ED.master) b.disabled = true;
      tools.appendChild(b);
    });
    body.appendChild(tools);
    if (cur && !ED.master) body.appendChild(field(t("props.pageMaster"), masterSelect(cur)));
    // sections (LY-PRO W3): this page opens a section with its own numbers
    if (cur && !ED.master && window.LayoutPro) {
      var sc0 = M.secOfPage(cur);
      body.appendChild(btn(sc0 ? t("pages.secEdit") : t("pages.secNew"), function () { sectionDlg(cur.id); }, "small"));
      // this page's own size (W3b): a fold-out, a smaller insert
      body.appendChild(btn(M.pageSize(doc, cur).own ? t("pages.sizeOwn") : t("pages.size"), function () { pageSizeDlg(cur.id); }, "small"));
    }
    var labels = M.pageLabels(doc);

    var list = el("div", "spreads");
    var L = ED.L;
    var idx = 0;
    M.spreads(doc).forEach(function (sp) {
      var srow = el("div", "spread" + (doc.setup.facing && sp.length === 1 && idx === 0 ? " first" : ""));
      sp.forEach(function (p) {
        var n = idx + 1; idx++;
        var tile = el("button", "pg-tile" + (cur && cur.id === p.id && !ED.master ? " on" : ""));
        tile.type = "button";
        tile.setAttribute("aria-label", t("st.page", { n: n, c: doc.pages.length }));
        var psz = M.pageSize(doc, p), ratio = psz.h / psz.w;
        var tw = 54, th = Math.round(tw * ratio);
        var holder = el("span", "pg-thumb");
        holder.style.width = tw + "px"; holder.style.height = th + "px";
        var img = thumbImg(doc, p, L, tw);
        if (img) holder.appendChild(img);
        tile.appendChild(holder);
        var ms = p.ms ? M.find(doc.masters, p.ms) : null;
        tile.appendChild(el("span", "pg-n", (ms ? ms.pre + " · " : "") + labels[n - 1].label + (M.secOfPage(p) ? " §" : "")));
        tile.addEventListener("click", function () { if (ED.master) ED.enterMaster(null); ED.scrollToPage(p.id); setTimeout(function () { refresh(true); }, 30); });
        srow.appendChild(tile);
      });
      list.appendChild(srow);
    });
    body.appendChild(list);

    var ms = section(t("pages.masters"));
    doc.masters.forEach(function (m) {
      var r = el("div", "ms-row" + (ED.master === m.id ? " on" : ""));
      r.appendChild(el("span", "ms-pre", m.pre));
      r.appendChild(el("span", "ms-name", LY.label(m.name)));
      var e = LY.iconBtn("edit", t("pages.editMaster"));
      e.addEventListener("click", function () { ED.enterMaster(m.id); });
      r.appendChild(e);
      var more = LY.iconBtn("more", t("ed.more"));
      more.addEventListener("click", function () {
        LY.menu(more, [
          { label: t("pages.renameMaster"), fn: function () { renameMaster(m.id); } },
          { label: t("pages.applyMaster"), disabled: !cur || !!ED.master, fn: function () { LY.op(function (doc2, now) { var p = M.find(doc2.pages, cur.id); p.ms = m.id; M.touch(p, now); }); } },
          { label: t("pages.baseMaster"), fn: function () { baseDlg(m.id); } },
          { label: t("pages.delMaster"), danger: true, fn: function () { delMaster(m.id); } }
        ]);
      });
      r.appendChild(more);
      ms.appendChild(r);
    });
    ms.appendChild(btn(t("pages.newMaster"), newMaster, "small"));
    body.appendChild(ms);
  }

  // A section: start number (empty = the count goes on), number style
  // and prefix; Remove takes it away.
  function sectionDlg(pgId) {
    var pg = M.find(LY.doc.pages, pgId);
    if (!pg) return;
    var sc = M.secOfPage(pg) || { n: -1, f: "1", pre: "" }, had = !!M.secOfPage(pg);
    LY.openDialog(t("pages.secTitle"), function (body, close) {
      var start = el("input", "inp num"); start.type = "number"; start.min = 0; start.max = 9999; start.value = sc.n >= 0 ? sc.n : "";
      start.placeholder = t("pages.secGoOn");
      body.appendChild(field(t("pages.secStart"), start));
      var f = sc.f;
      body.appendChild(field(t("pages.secStyle"), select([["1", "1, 2, 3"], ["i", "i, ii, iii"], ["I", "I, II, III"], ["a", "a, b, c"], ["A", "A, B, C"]], f, function (v) { f = v; })));
      var pre = el("input", "inp"); pre.type = "text"; pre.maxLength = 8; pre.value = sc.pre;
      body.appendChild(field(t("pages.secPrefix"), pre));
      var act = el("div", "dlg-actions");
      function apply(off) {
        close();
        var n = start.value === "" ? -1 : Math.max(0, Math.min(9999, Math.floor(+start.value) || 0));
        var pos = M.pagesInOrder(LY.doc).findIndex(function (p) { return p.id === pgId; }) + 1;
        LY.op(function (d2, now) { return window.LayoutPro.setSection(d2, { page: pos, start: n, numstyle: f, prefix: pre.value, off: off }, now) ? undefined : false; });
      }
      if (had) act.appendChild(btn(t("pages.secRemove"), function () { apply(1); }, "danger"));
      act.appendChild(el("span", "spacer"));
      act.appendChild(btn(t("btn.cancel"), close));
      act.appendChild(btn(t("btn.save"), function () { apply(0); }));
      body.appendChild(act);
    });
  }
  // A page's own trim size (LY-PRO W3b): this page, or the pages listed.
  function pageSizeDlg(pgId) {
    var pg = M.find(LY.doc.pages, pgId);
    if (!pg) return;
    var cur = M.pageSize(LY.doc, pg), w = cur.w, h = cur.h;
    LY.openDialog(t("pages.sizeTitle"), function (body, close) {
      var g = el("div", "grid2");
      g.appendChild(field(t("new.w"), numInput(w, function (v) { w = v; })));
      g.appendChild(field(t("new.h"), numInput(h, function (v) { h = v; })));
      body.appendChild(g);
      var pos = M.pagesInOrder(LY.doc).findIndex(function (p) { return p.id === pgId; }) + 1;
      var rng = el("input", "inp"); rng.type = "text"; rng.maxLength = 60; rng.value = String(pos); rng.placeholder = t("exp.rangeHint");
      body.appendChild(field(t("pages.sizePages"), rng));
      var act = el("div", "dlg-actions");
      function apply(reset) {
        var test = window.LayoutRecipes && window.LayoutRecipes.pageTest(rng.value.replace(/\s+/g, "") || String(pos));
        if (!test) { LY.toast(t("exp.badRange")); return; }
        if (!reset && !(w >= 36 && w <= 14400 && h >= 36 && h <= 14400)) { LY.toast(t("pages.sizeBad")); return; }
        close();
        LY.op(function (d2, now) { return window.LayoutPro.setPageSize(d2, test, reset ? 0 : w, reset ? 0 : h, now) ? undefined : false; });
      }
      act.appendChild(btn(t("pages.sizeDoc"), function () { apply(1); }));
      act.appendChild(el("span", "spacer"));
      act.appendChild(btn(t("btn.cancel"), close));
      act.appendChild(btn(t("btn.save"), function () { apply(0); }, "primary"));
      body.appendChild(act);
    });
  }
  // Links (W4): every picture of the document with its page, its
  // resolution and whether its file is here; go to it or replace it.
  // ---------- Compare with a PDF (LY-PORT-D) ----------
  // The document's pages next to a PDF's (the printer's file, an old
  // export): per page the share of pixels that differ, with the two
  // pages and the differences in red, so a ported book is checked
  // before it goes out. Pages in order, as many as both have.
  var cmpBusy = false;
  function compareDlg() {
    var doc = LY.doc;
    if (!doc || !window.LY_REBUILD || cmpBusy) return;
    LY.io.pickFile(".pdf,application/pdf").then(function (f) {
      if (!f) return;
      cmpBusy = true;
      LY.toast(t("cmp.working"));
      // the PDF may have pages before ours (an e-book's cover): found first (LY-PORT3)
      LY.io.compareDoc(doc, f, { shift: "auto" }).then(function (res) {
        cmpBusy = false;
        compareReport(doc, res, f.name || "PDF");
      }, function (e) {
        cmpBusy = false;
        try { console.error("[orOS] layout: compare failed", e); } catch (x) {}
        LY.toast(t("cmp.fail"));
      });
    });
  }
  function compareReport(doc, res, name) {
    var pages = res.pages, order = M.pagesInOrder(doc);
    var mean = pages.length ? Math.round(pages.reduce(function (a, p) { return a + p.pct; }, 0) / pages.length * 10) / 10 : 0;
    var over = pages.filter(function (p) { return p.pct > 2; });
    var fmt = function (v) { return LY.BASE === "el" ? String(v).replace(".", ",") : String(v); };
    LY.openDialog(t("cmp.title"), function (body, close) {
      body.appendChild(el("p", "", t("cmp.sum", { f: name, n: pages.length, p: fmt(mean) })));
      if (res.total !== res.of) body.appendChild(el("p", "hint", t("cmp.count", { a: res.total, b: res.of })));
      if (res.shift > 0) body.appendChild(el("p", "hint", t("port.shift", { n: res.shift })));
      body.appendChild(el("p", "hint", over.length === 1 ? t("cmp.over1") : over.length ? t("cmp.over", { n: over.length }) : t("cmp.allOk")));
      body.appendChild(el("p", "hint", t("cmp.hint")));
      var list = el("div", "cmp-list");
      // the pages that differ most first, with the pictures (at most 30)
      pages.slice().sort(function (a, b) { return b.pct - a.pct; }).forEach(function (p, k) {
        var row = el("div", "cmp-row");
        var go = btn(t("pf.page", { n: p.page }) + " · " + fmt(p.pct) + " %", function () { close(); var pg = order[p.page - 1]; if (pg) ED.scrollToPage(pg.id); }, "small" + (p.pct > 2 ? " warn" : ""));
        row.appendChild(go);
        if (k < 30 && p.pct > 1) {
          var pics = el("div", "cmp-pics");
          [p.a, p.b, p.d].forEach(function (c, j) {
            c.className = "cmp-pic";
            c.setAttribute("role", "img");
            c.setAttribute("aria-label", t(["cmp.theirs", "cmp.ours", "cmp.diff"][j]));
            pics.appendChild(c);
          });
          row.appendChild(pics);
        }
        list.appendChild(row);
      });
      body.appendChild(list);
      var act = el("div", "dlg-actions");
      act.appendChild(el("span", "spacer"));
      act.appendChild(btn(t("btn.close"), close, "primary"));
      body.appendChild(act);
    });
  }

  function linksDlg() {
    var doc = LY.doc;
    if (!doc || !window.LayoutPro) return;
    LY.openDialog(t("links.title"), function (body, close) {
      var small = window.LY_SLA ? function (it) { return window.LY_SLA.shrunk(it, LY.A.OLD_SIDE); } : null;
      var list = window.LayoutPro.links(doc, LY.A.isMissing, R.effectivePpi, 200, small);
      var labels = M.pageLabels(doc), miss = list.filter(function (x) { return x.state === "missing" || x.state === "empty"; }).length;
      var nSmall = list.filter(function (x) { return x.state === "small"; }).length;
      body.appendChild(el("p", "hint" + (miss ? " warn" : ""), list.length ? t("links.sum", { n: list.length, m: miss }) : t("links.none")));
      var ul = el("ul", "links-list");
      list.slice(0, 500).forEach(function (x) {
        var li = el("li", "links-row" + (x.state !== "ok" ? " warn" : ""));
        li.appendChild(el("span", "links-name", x.name || t("links.noName")));
        li.appendChild(el("span", "links-meta", t("links.page", { n: labels[x.page - 1] ? labels[x.page - 1].label : x.page }) + " · " +
          (x.ppi ? x.ppi + " ppi" : "—") + " · " + t("links.s." + x.state) + (x.local ? " · " + t("links.local") : "") + (x.flip ? " · ⇋" : "") + (x.adj ? " · " + t("adj.title") : "")));
        var acts = el("span", "links-acts");
        acts.appendChild(btn(t("links.go"), function () { close(); ED.select([x.id]); ED.scrollToItem(x.id); }, "small"));
        acts.appendChild(btn(t("props.replace"), function () { close(); LY.io.placeImage(x.id); }, "small"));
        li.appendChild(acts);
        ul.appendChild(li);
      });
      body.appendChild(ul);
      if (nSmall) body.appendChild(el("p", "hint warn", t("links.smallHint", { n: nSmall })));
      var act = el("div", "dlg-actions");
      if ((miss || nSmall) && LY.io.relinkPick) act.appendChild(btn(t("sla.find"), function () { close(); LY.io.relinkPick(); }));
      act.appendChild(el("span", "spacer"));
      act.appendChild(btn(t("btn.close"), close, "primary"));
      body.appendChild(act);
    }, true);
  }
  // A master based on another: its objects show under this one's.
  function baseDlg(msId) {
    var m = M.find(LY.doc.masters, msId);
    if (!m) return;
    var cur = m.ext && m.ext.base ? m.ext.base : "";
    LY.openDialog(t("pages.baseMaster"), function (body, close) {
      var opts = [["", t("pages.baseNone")]].concat(LY.doc.masters.filter(function (x) { return x.id !== msId; }).map(function (x) { return [x.id, x.pre + " · " + LY.label(x.name)]; }));
      var v = cur;
      body.appendChild(field(LY.label(m.name), select(opts, cur, function (x) { v = x; })));
      var act = el("div", "dlg-actions");
      act.appendChild(el("span", "spacer"));
      act.appendChild(btn(t("btn.cancel"), close));
      act.appendChild(btn(t("btn.save"), function () {
        close();
        var b = v ? M.find(LY.doc.masters, v) : null;
        LY.op(function (d2, now) { return window.LayoutPro.defMaster(d2, { name: msId, base: b ? b.id : "none" }, now) ? undefined : false; });
      }));
      body.appendChild(act);
    });
  }

  function thumbImg(doc, p, L, tw) {
    if (!L) return null;
    var key = p.id + ":" + JSON.stringify(M.itemsOn(doc, p.id)).length + ":" + M.maxM(doc) + ":" + (p.ms || "") + ":" + M.pageSize(doc, p).w;
    var c = thumbCache[p.id];
    if (!c || c.key !== key) {
      try {
        var cvs = R.renderPage(doc, p, L, tw * 2 / M.pageSize(doc, p).w, { getImage: LY.A.get });
        c = thumbCache[p.id] = { key: key, url: cvs.toDataURL("image/png") };
      } catch (e) { return null; }
    }
    var img = el("img");
    img.src = c.url; img.alt = "";
    return img;
  }

  function addPage() {
    var cur = ED.curPage(), made = null;
    LY.op(function (doc, now) {
      var after = cur ? cur.id : M.pagesInOrder(doc).slice(-1)[0].id;
      made = ED.addPageAfter(doc, after, now);
      if (!made) return false;
    });
    if (made) setTimeout(function () { ED.scrollToPage(made.id); refresh(true); }, 0);
  }
  function dupPage() {
    var cur = ED.curPage(), made = null;
    if (!cur) return;
    LY.op(function (doc, now) {
      made = ED.addPageAfter(doc, cur.id, now, cur.ms);
      if (!made) return false;
      var storyMap = {};
      M.itemsOn(doc, cur.id).forEach(function (it) {
        var c = JSON.parse(JSON.stringify(it));
        c.id = M.newId("it"); c.m = now; c.pg = made.id;
        if (c.t === "text") {
          // a duplicated frame gets its own copy of the text it shows
          if (!storyMap[c.story]) {
            var st = M.story(doc, c.story);
            storyMap[c.story] = ED.newStory(doc, now, st ? JSON.parse(JSON.stringify(st.paras)) : undefined).id;
          }
          c.story = storyMap[c.story];
        }
        if (c.grp) c.grp = c.grp + "x";
        doc.items.push(c);
      });
      doc.guides.forEach(function (g) {
        if (g.pg === cur.id) doc.guides.push({ id: M.newId("gd"), m: now, pg: made.id, o: g.o, p: g.p });
      });
      doc.items.forEach(function (it) { if (it.pg === made.id && it.grp && !M.isId(it.grp)) it.grp = ""; });
    });
    if (made) setTimeout(function () { ED.scrollToPage(made.id); refresh(true); }, 0);
  }
  function movePage(dir) {
    var cur = ED.curPage();
    if (!cur) return;
    LY.op(function (doc, now) {
      var order = M.pagesInOrder(doc), i = -1;
      order.forEach(function (p, k) { if (p.id === cur.id) i = k; });
      var j = i + dir;
      if (i < 0 || j < 0 || j >= order.length) return false;
      var a = order[i], b = order[j], tmp = a.pos;
      a.pos = b.pos; b.pos = tmp;
      if (a.pos === b.pos) a.pos += dir * 0.5;
      M.touch(a, now); M.touch(b, now);
    });
    setTimeout(function () { ED.scrollToPage(cur.id); refresh(true); }, 0);
  }
  function delPage() {
    var cur = ED.curPage();
    if (!cur) return;
    if (LY.doc.pages.length <= 1) { LY.toast(t("pages.lastOne")); return; }
    LY.op(function (doc, now) {
      doc.pages = doc.pages.filter(function (p) { return p.id !== cur.id; });
      doc.tombs[cur.id] = now;
      ED.delItems(doc, doc.items.filter(function (it) { return it.pg === cur.id; }).map(function (it) { return it.id; }), now);
      doc.guides = doc.guides.filter(function (g) { if (g.pg === cur.id) { doc.tombs[g.id] = now; return false; } return true; });
    });
    LY.toast(t("toast.deleted"), t("btn.undo"), LY.undo);
  }
  function newMaster() {
    var made = null;
    LY.op(function (doc, now) {
      var used = {};
      doc.masters.forEach(function (m) { used[m.pre] = 1; });
      var pre = "A";
      for (var c = 65; c < 91; c++) { pre = String.fromCharCode(c); if (!used[pre]) break; }
      made = { id: M.newId("ms"), m: now, name: pre + "-Master", pre: pre };
      doc.masters.push(made);
    });
    if (made) ED.enterMaster(made.id);
  }
  function renameMaster(id) {
    var m = M.find(LY.doc.masters, id);
    if (!m) return;
    LY.prompt(t("pages.renameMaster"), LY.label(m.name), function (v) {
      v = String(v || "").trim().slice(0, 60);
      if (!v) return;
      LY.op(function (doc, now) { var x = M.find(doc.masters, id); x.name = v; M.touch(x, now); });
    });
  }
  function delMaster(id) {
    LY.op(function (doc, now) {
      doc.masters = doc.masters.filter(function (m) { return m.id !== id; });
      doc.tombs[id] = now;
      doc.pages.forEach(function (p) { if (p.ms === id) { p.ms = ""; M.touch(p, now); } });
      ED.delItems(doc, doc.items.filter(function (it) { return it.pg === id; }).map(function (it) { return it.id; }), now);
      doc.guides = doc.guides.filter(function (g) { if (g.pg === id) { doc.tombs[g.id] = now; return false; } return true; });
    });
    if (ED.master === id) ED.enterMaster(null);
    LY.toast(t("toast.deleted"), t("btn.undo"), LY.undo);
  }

  // ---------- Styles ----------
  function buildStyles(body) {
    var doc = LY.doc;
    var open = LY.story.isOpen() || LY.inframe.isOn();
    body.appendChild(el("p", "hint", t("styles.applyHint")));
    var s1 = section(t("styles.para"));
    var curPs = open ? LY.story.currentPs() : null;
    doc.pstyles.slice().sort(styleOrder).forEach(function (ps) {
      s1.appendChild(styleRow(ps, "ps", curPs === ps.id, open));
    });
    s1.appendChild(btn(t("styles.new"), function () { styleDlg("ps", null); }, "small"));
    // LY-PRO W2 (spec item 18): the styles of a play in one go
    if (window.LayoutPro) s1.appendChild(btn(t("styles.play"), function () {
      var n = 0;
      LY.op(function (d2, now) { n = window.LayoutPro.playStyles(d2, LY.LANG === "el" ? "el" : "en", now); return n ? undefined : false; });
      LY.toast(n ? t("styles.playDone", { n: n }) : t("styles.playHave"));
    }, "small"));
    body.appendChild(s1);
    var s2 = section(t("styles.char"));
    var none = el("div", "sty-row");
    var nb = el("button", "sty-name", t("styles.noneChar"));
    nb.type = "button";
    nb.disabled = !open;
    nb.addEventListener("click", function () { LY.story.applyCs(""); });
    none.appendChild(nb);
    s2.appendChild(none);
    doc.cstyles.slice().sort(styleOrder).forEach(function (cs) { s2.appendChild(styleRow(cs, "cs", false, open)); });
    s2.appendChild(btn(t("styles.new"), function () { styleDlg("cs", null); }, "small"));
    body.appendChild(s2);
  }
  function styleOrder(a, b) {
    var sa = /^(ps|cs)-[a-z0-9]+$/.test(a.id) && a.id.length < 12, sb = /^(ps|cs)-[a-z0-9]+$/.test(b.id) && b.id.length < 12;
    if (sa !== sb) return sa ? -1 : 1;
    return T.collate(LY.label(a.name), LY.label(b.name));
  }
  function styleRow(st, kind, on, open) {
    var r = el("div", "sty-row" + (on ? " on" : ""));
    var nb = el("button", "sty-name", LY.label(st.name) || st.id);
    nb.type = "button";
    if (kind === "ps") {
      var rs = T.resolvePs(T.byId(LY.doc.pstyles), st.id);
      nb.style.fontFamily = T.cssStack(T.fontKey(rs.fam && T.fontFile(rs.fam + "-r") ? rs.fam : rs.font, rs.b, rs.i));
    }
    nb.disabled = !open;
    nb.addEventListener("click", function () { if (kind === "ps") LY.story.applyPs(st.id); else LY.story.applyCs(st.id); });
    r.appendChild(nb);
    var e = LY.iconBtn("edit", t("styles.edit"));
    e.addEventListener("click", function () { styleDlg(kind, st.id); });
    r.appendChild(e);
    return r;
  }

  // Paragraph (kind "ps") or character ("cs") style editor. `draft`:
  // the unsaved style when the dialog comes back from the Fonts dialog.
  function styleDlg(kind, id, draft) {
    var doc = LY.doc, coll = kind === "ps" ? "pstyles" : "cstyles";
    var src = id ? M.find(doc[coll], id) : null;
    var st = draft || (src ? JSON.parse(JSON.stringify(src)) : { id: M.newId(kind === "ps" ? "ps" : "cs"), name: "", base: kind === "ps" ? "ps-base" : undefined });
    var isNew = !src;
    LY.openDialog(t(isNew ? "styles.new" : "styles.edit"), function (body, close) {
      var name = el("input", "inp"); name.type = "text"; name.maxLength = 60; name.value = LY.label(st.name);
      body.appendChild(field(t("sty.name"), name));
      var others = doc[coll].filter(function (x) { return x.id !== st.id; });
      var baseSel = select([["", t("sty.baseNone")]].concat(others.map(function (x) { return [x.id, LY.label(x.name)]; })), st.base || "", function (v) { st.base = v || undefined; });
      body.appendChild(field(t("sty.base"), baseSel));
      var inheritOpt = ["", t("sty.inherit")];
      var g = el("div", "grid2");
      var fam = st.ext && st.ext.fam && T.FAM_RE.test(st.ext.fam) ? st.ext.fam : "";
      var fontOpts = [inheritOpt, ["sans", t("font.sans")], ["serif", t("font.serif")], ["mono", t("font.mono")]];
      LY.F.docFonts(doc).forEach(function (e) { fontOpts.push(["fam:" + e.id, e.name]); });
      if (fam && !fontOpts.some(function (o) { return o[0] === "fam:" + fam; })) fontOpts.push(["fam:" + fam, fam]);
      fontOpts.push(["__more", t("fp.more")]);
      g.appendChild(field(t("sty.font"), select(fontOpts, fam ? "fam:" + fam : st.font || "", function (v) {
        if (v === "__more") {
          st.name = name.value;
          close();
          LY.fonts.pick(function (e) {
            LY.fonts.add(e);
            st.font = e.fb;
            st.ext = st.ext || {};
            st.ext.fam = e.id;
            styleDlg(kind, id, st);
          }, function () { styleDlg(kind, id, st); });
          return;
        }
        if (v.indexOf("fam:") === 0) {
          var en = LY.F.docFonts(LY.doc).filter(function (x) { return x.id === v.slice(4); })[0];
          st.ext = st.ext || {};
          st.ext.fam = v.slice(4);
          if (en) st.font = en.fb;
          return;
        }
        st.font = v || undefined;
        if (st.ext) { delete st.ext.fam; if (!Object.keys(st.ext).length) delete st.ext; }
      })));
      g.appendChild(field(t("sty.size"), optNum(st, "size", 1, 1296)));
      if (kind === "ps") g.appendChild(field(t("sty.lead") + " (0 = " + t("sty.auto") + ")", optNum(st, "lead", 0, 1500)));
      g.appendChild(field(t("sty.track"), optNum(st, "track", -500, 2000)));
      body.appendChild(g);
      var flags = el("div", "pn-row wrap");
      ["b", "i", "u", "caps"].concat(kind === "ps" ? ["bul"] : []).forEach(function (k) {
        flags.appendChild(triState(t("sty." + k), st, k));
      });
      st.ext = st.ext || {};   // an empty ext is dropped when the style is saved
      flags.appendChild(triState(t("sty.kern"), st.ext, "kern"));
      // small capitals; for character styles also superscript and
      // subscript (LY-W6)
      flags.appendChild(triState(t("sty.sc"), st.ext, "sc"));
      if (kind === "cs") flags.appendChild(select([["", t("sty.posNone")], ["sup", t("sty.posSup")], ["sub", t("sty.posSub")]], st.ext.pos || "", function (v) { if (v) st.ext.pos = v; else delete st.ext.pos; }));
      body.appendChild(flags);
      if (kind === "ps") {
        body.appendChild(el("span", "fld-lbl", t("sty.align")));
        var alignWrap = el("div");
        function drawAlign() {
          alignWrap.innerHTML = "";
          alignWrap.appendChild(seg([["", t("sty.inherit")], ["l", t("sty.al")], ["c", t("sty.ac")], ["r", t("sty.ar")], ["j", t("sty.aj")]], st.align || "", function (v) { st.align = v || undefined; drawAlign(); }));
        }
        drawAlign();
        body.appendChild(alignWrap);
        var g2 = el("div", "grid2");
        [["sb", "sty.sb"], ["sa", "sty.sa"], ["fi", "sty.fi"], ["li", "sty.li"], ["ri", "sty.ri"]].forEach(function (d) {
          g2.appendChild(field(t(d[1]) + " (pt)", optNum(st, d[0], -1000, 1000)));
        });
        body.appendChild(g2);
        // book typesetting (LY-BK), in ext
        body.appendChild(el("span", "fld-lbl", t("sty.book")));
        var bk = el("div", "pn-row wrap");
        bk.appendChild(triState(t("sty.hyph"), st.ext, "hyph"));
        bk.appendChild(triState(t("sty.kwn"), st.ext, "kwn"));
        bk.appendChild(triState(t("sty.sec"), st.ext, "sec"));
        bk.appendChild(triState(t("sty.bl"), st.ext, "bl"));
        body.appendChild(bk);
        var g3 = el("div", "grid2");
        g3.appendChild(field(t("sty.orph"), optNum(st.ext, "orph", 1, 9)));
        g3.appendChild(field(t("sty.wid"), optNum(st.ext, "wid", 1, 9)));
        // T4: the most lines in a row that end in a hyphen
        g3.appendChild(field(t("sty.hyl"), optNum(st.ext, "hyl", 0, 9)));
        g3.appendChild(field(t("sty.brk"), select([["", t("sty.inherit")], ["any", t("sty.brkAny")], ["col", t("sty.brkCol")], ["page", t("sty.brkPage")], ["odd", t("sty.brkOdd")], ["even", t("sty.brkEven")]],
          st.ext.brk || "", function (v) { if (v) st.ext.brk = v; else delete st.ext.brk; })));
        g3.appendChild(field(t("sty.sink") + " (pt)", optNum(st.ext, "sink", 0, 600)));
        // nested style (LY-PRO W2): a character style from the start
        // of the paragraph through the first `to` (a play's speaker)
        var n0 = Array.isArray(st.ext.nest) && st.ext.nest[0] ? st.ext.nest[0] : { cs: "", to: ":" };
        function setNest(cs, to) { if (cs && to) st.ext.nest = [{ cs: cs, to: to.slice(0, 4) }]; else delete st.ext.nest; }
        var nestTo = el("input", "inp");
        nestTo.type = "text"; nestTo.maxLength = 4; nestTo.value = n0.to;
        var nestCs = select([["", t("sty.nestNone")]].concat(LY.doc.cstyles.map(function (c) { return [c.id, LY.label(c.name)]; })), n0.cs, function (v) { n0.cs = v; setNest(n0.cs, nestTo.value); });
        nestTo.addEventListener("change", function () { n0.to = nestTo.value; setNest(n0.cs, nestTo.value); });
        g3.appendChild(field(t("sty.nest"), nestCs));
        g3.appendChild(field(t("sty.nestTo"), nestTo));
        // heading level for the e-book's contents and bookmarks (LY-OUT)
        if (window.LY_OUT) {
          var guess = window.LY_OUT.guessLevel(LY.doc, st.id);
          g3.appendChild(field(t("sty.lvl"), select([["", t("sty.lvlAuto", { n: guess ? t("sty.lvlN", { n: guess }) : t("sty.lvl0") })], ["0", t("sty.lvl0")], ["1", t("sty.lvlN", { n: 1 })], ["2", t("sty.lvlN", { n: 2 })], ["3", t("sty.lvlN", { n: 3 })]],
            st.ext.lvl === undefined ? "" : String(st.ext.lvl), function (v) { if (v === "") delete st.ext.lvl; else st.ext.lvl = +v; })));
        }
        // next style: what Enter at the end of a paragraph gives (LY-W5)
        g3.appendChild(field(t("sty.next"), select([["", t("sty.nextSame")]].concat(others.filter(function (x) { return x.id !== "ps-base"; }).map(function (x) { return [x.id, LY.label(x.name)]; })),
          st.ext.next || "", function (v) { if (v) st.ext.next = v; else delete st.ext.next; })));
        body.appendChild(g3);
        body.appendChild(compEditor(st));
        body.appendChild(listEditor(st));
        body.appendChild(grepEditor(st));
      }
      body.appendChild(el("span", "fld-lbl", t("sty.color")));
      var colWrap = el("div");
      function drawCol() {
        colWrap.innerHTML = "";
        colWrap.appendChild(swatchPicker(st.color || "", function (v) { st.color = v || undefined; drawCol(); }, true));
      }
      drawCol();
      body.appendChild(colWrap);

      var act = el("div", "dlg-actions");
      if (!isNew && st.id !== "ps-base") {
        act.appendChild(btn(t("btn.delete"), function () { close(); deleteStyle(kind, st.id); }, "danger"));
      }
      act.appendChild(el("span", "spacer"));
      act.appendChild(btn(t("btn.cancel"), close));
      act.appendChild(btn(t("btn.save"), function () {
        var nm = name.value.trim().slice(0, 60);
        if (src && nm === LY.label(src.name)) st.name = src.name;   // keep a bilingual seed name (R15)
        else st.name = nm || (kind === "ps" ? t("styles.para") : t("styles.char"));
        close();
        LY.op(function (d2, now) {
          var list = d2[coll], cur = M.find(list, st.id);
          var clean = kind === "ps" ? M.normPs(st) : M.normCs(st);
          clean.m = now;
          if (cur) list[list.indexOf(cur)] = clean; else list.push(clean);
        });
      }, "primary"));
      body.appendChild(act);
    }, true);
  }
  // GREP styles (LY-W5): up to 10 rules { re, cs }, a character style
  // on every match of a JavaScript regular expression in the paragraph.
  function grepEditor(st) {
    var wrap = el("div", "grep-ed");
    wrap.appendChild(el("span", "fld-lbl", t("sty.grep")));
    var list = el("div", "grep-list");
    wrap.appendChild(list);
    var rules = Array.isArray(st.ext.grep) ? st.ext.grep.map(function (r) { return { re: r.re, cs: r.cs }; }) : [];
    var css = [["", t("sty.nestNone")]].concat(LY.doc.cstyles.map(function (c) { return [c.id, LY.label(c.name)]; }));
    function store() {
      var ok = rules.filter(function (r) { return r.re && r.cs && !window.LY_FIND.compile({ find: r.re, grep: 1, cs: 1 }).error; });
      if (ok.length) st.ext.grep = ok.slice(0, 10).map(function (r) { return { re: r.re.slice(0, 200), cs: r.cs }; }); else delete st.ext.grep;
    }
    function draw() {
      list.innerHTML = "";
      rules.forEach(function (r, i) {
        var row = el("div", "grep-row");
        var inp = el("input", "inp mono");
        inp.type = "text"; inp.maxLength = 200; inp.value = r.re; inp.spellcheck = false;
        inp.placeholder = "\\d+"; inp.setAttribute("aria-label", t("sty.grepRe"));
        var bad = el("span", "grep-bad");
        function check() {
          var c = r.re ? window.LY_FIND.compile({ find: r.re, grep: 1, cs: 1 }) : {};
          bad.textContent = c.error ? t("sty.grepBad") : "";
          inp.setAttribute("aria-invalid", c.error ? "true" : "false");
        }
        inp.addEventListener("input", function () { r.re = inp.value; check(); store(); });
        var sel = select(css, r.cs || "", function (v) { r.cs = v; store(); });
        sel.setAttribute("aria-label", t("sty.grepCs"));
        var x = LY.iconBtn("close", t("sty.grepDel"), "small");
        x.addEventListener("click", function () { rules.splice(i, 1); store(); draw(); });
        row.appendChild(inp); row.appendChild(sel); row.appendChild(x);
        list.appendChild(row);
        list.appendChild(bad);
        check();
      });
      add.disabled = rules.length >= 10;
    }
    var add = btn(t("sty.grepAdd"), function () { rules.push({ re: "", cs: LY.doc.cstyles[0] ? LY.doc.cstyles[0].id : "" }); draw(); var f = list.querySelectorAll("input"); if (f.length) f[f.length - 1].focus(); });
    wrap.appendChild(add);
    wrap.appendChild(el("p", "hint", t("sty.grepHint")));
    draw();
    return wrap;
  }
  // A number that may be "as base" (empty).
  function optNum(st, key, min, max) {
    var inp = el("input", "inp num");
    inp.type = "text"; inp.inputMode = "decimal"; inp.placeholder = t("sty.inherit");
    inp.value = st[key] === undefined ? "" : String(st[key]);
    inp.addEventListener("change", function () {
      var v = parseFloat(String(inp.value).replace(",", "."));
      if (inp.value.trim() === "" || !isFinite(v)) { delete st[key]; inp.value = ""; return; }
      st[key] = Math.min(max, Math.max(min, v));
      inp.value = String(st[key]);
    });
    return inp;
  }
  // Three states: inherit / on / off.
  // composition of a paragraph style (LY-W6): composer, word and
  // letter spacing limits, optical margins, balanced ragged lines and
  // a drop cap; all in ext, inherited like the rest
  // numbered and bulleted lists (LY-W7): ext.list { f, lv, g, s }; a
  // style without one takes its base style's, "none" stops that
  function listEditor(st) {
    var w = el("div");
    w.appendChild(el("span", "fld-lbl", t("sty.list")));
    var g = el("div", "grid2");
    var cur = st.ext.list, L = cur && typeof cur === "object" ? JSON.parse(JSON.stringify(cur)) : null;
    function put() { if (L) st.ext.list = L; }
    var fmts = [["", t("sty.inherit")], ["-", t("sty.listNone")]].concat(LY.T.LIST_FORMATS.map(function (f) { return [f, t("sty.listEx", { a: LY.T.listLabel(f, 1), b: LY.T.listLabel(f, 2), c: LY.T.listLabel(f, 3) })]; }));
    var opts = el("div", "grid2");
    function showOpts() { opts.hidden = !L; }
    g.appendChild(field(t("sty.listF"), select(fmts, cur === null ? "-" : L ? L.f.replace(/\u02B9/g, "\u0374") : "", function (v) {
      if (v === "") { delete st.ext.list; L = null; }
      else if (v === "-") { st.ext.list = null; L = null; }
      else { L = L || { lv: 1 }; L.f = v; put(); }
      showOpts();
    })));
    opts.appendChild(field(t("sty.listLv"), select([["1", "1"], ["2", "2"], ["3", "3"]], String(L && L.lv || 1), function (v) { if (L) { L.lv = Number(v); put(); } })));
    var sn = el("input", "inp");
    sn.type = "number"; sn.min = 0; sn.max = 99999; sn.placeholder = "1";
    if (L && L.s !== undefined) sn.value = L.s;
    sn.addEventListener("change", function () { if (!L) return; if (sn.value === "") delete L.s; else L.s = Math.max(0, Math.min(99999, Math.floor(+sn.value))); put(); });
    opts.appendChild(field(t("sty.listS"), sn));
    var gn = el("input", "inp");
    gn.type = "text"; gn.maxLength = 40; gn.placeholder = t("sty.listGPh");
    if (L && L.g) gn.value = L.g;
    gn.addEventListener("change", function () { if (!L) return; var v = gn.value.trim().slice(0, 40); if (v) L.g = v; else delete L.g; put(); });
    opts.appendChild(field(t("sty.listG"), gn));
    w.appendChild(g);
    w.appendChild(opts);
    showOpts();
    w.appendChild(el("p", "hint", t("sty.listHint")));
    return w;
  }
  function compEditor(st) {
    var w = el("div");
    w.appendChild(el("span", "fld-lbl", t("sty.comp")));
    var g = el("div", "grid2");
    g.appendChild(field(t("sty.composer"), select([["", t("sty.inherit")], ["s", t("sty.compS")], ["p", t("sty.compP")]],
      st.ext.comp === undefined ? "" : st.ext.comp === "p" ? "p" : "s", function (v) { if (v === "") delete st.ext.comp; else st.ext.comp = v === "p" ? "p" : ""; })));
    var ws = Array.isArray(st.ext.ws) ? st.ext.ws.slice(0, 2) : null;
    function wsInput(k, lo, hi, ph) {
      var inp = el("input", "inp");
      inp.type = "number"; inp.min = lo; inp.max = hi; inp.placeholder = ph;
      if (ws && ws[k] !== undefined && ws[k] !== null) inp.value = ws[k];
      inp.addEventListener("change", function () {
        var v = inp.value === "" ? null : Math.max(lo, Math.min(hi, +inp.value));
        ws = ws || [null, null]; ws[k] = v;
        if (ws[0] === null && ws[1] === null) { delete st.ext.ws; ws = null; }
        else st.ext.ws = [ws[0] === null ? 100 : ws[0], ws[1] === null ? 133 : ws[1]];
      });
      return inp;
    }
    g.appendChild(field(t("sty.wsMin"), wsInput(0, 50, 100, "100")));
    g.appendChild(field(t("sty.wsMax"), wsInput(1, 100, 400, "133")));
    g.appendChild(field(t("sty.lsMax"), optNum(st.ext, "ls", 0, 100)));
    var dcN = el("input", "inp"), dcC = el("input", "inp");
    dcN.type = dcC.type = "number"; dcN.min = 0; dcN.max = 10; dcC.min = 1; dcC.max = 10;
    dcN.placeholder = "0"; dcC.placeholder = "1";
    if (st.ext.dc) { dcN.value = st.ext.dc.n; dcC.value = st.ext.dc.c; }
    function setDc() {
      var n = Math.floor(+dcN.value || 0), c = Math.floor(+dcC.value || 1);
      if (dcN.value === "") delete st.ext.dc;
      else if (n < 2) st.ext.dc = null;
      else st.ext.dc = { n: Math.min(10, n), c: Math.max(1, Math.min(10, c)) };
    }
    dcN.addEventListener("change", setDc); dcC.addEventListener("change", setDc);
    g.appendChild(field(t("sty.dcN"), dcN));
    g.appendChild(field(t("sty.dcC"), dcC));
    w.appendChild(g);
    var r = el("div", "pn-row wrap");
    r.appendChild(triState(t("sty.opt"), st.ext, "opt"));
    r.appendChild(triState(t("sty.bal"), st.ext, "bal"));
    w.appendChild(r);
    w.appendChild(el("p", "hint", t("sty.compHint")));
    return w;
  }
  function triState(label, st, key) {
    var b = el("button", "tri");
    b.type = "button";
    function draw() {
      var v = st[key];
      b.textContent = label + (v === 1 ? " ✓" : v === 0 ? " ✕" : "");
      b.className = "tri" + (v === 1 ? " on" : v === 0 ? " off" : "");
      b.title = v === undefined ? t("sty.inherit") : "";
    }
    b.addEventListener("click", function () { st[key] = st[key] === undefined ? 1 : st[key] === 1 ? 0 : undefined; if (st[key] === undefined) delete st[key]; draw(); });
    draw();
    return b;
  }
  function deleteStyle(kind, id) {
    LY.op(function (doc, now) {
      var coll = kind === "ps" ? "pstyles" : "cstyles";
      var gone = M.find(doc[coll], id);
      if (!gone) return false;
      var repl = kind === "ps" ? (gone.base || "ps-base") : "";
      doc[coll] = doc[coll].filter(function (s) { return s.id !== id; });
      doc.tombs[id] = now;
      doc[coll].forEach(function (s) { if (s.base === id) { s.base = gone.base; M.touch(s, now); } });
      doc.stories.forEach(function (st) {
        var changed = false;
        st.paras.forEach(function (p) {
          if (kind === "ps" && p.ps === id) { p.ps = repl; changed = true; }
          if (kind === "cs") p.runs.forEach(function (r) { if (r.cs === id) { delete r.cs; changed = true; } });
        });
        if (changed) { st.h = [st.m].concat(st.h || []); M.touch(st, now); }
      });
    });
    LY.toast(t("toast.deleted"), t("btn.undo"), LY.undo);
  }

  // ---------- Colours ----------
  function buildColors(body) {
    var doc = LY.doc;
    var s = section(t("colors.title"));
    doc.swatches.forEach(function (sw) {
      var r = el("button", "sw-row");
      r.type = "button";
      var chip = el("span", "sw-chip");
      chip.style.background = M.cssColor(doc, sw.id);
      r.appendChild(chip);
      r.appendChild(el("span", "sw-name", swatchName(sw)));
      var base = sw.ext && sw.ext.tp ? M.find(doc.swatches, sw.ext.tp) : null;
      r.appendChild(el("span", "sw-val", (base ? swatchName(base) + " " + sw.ext.tt + " % · " : "") + (sw.mode === "cmyk" ? "CMYK " + sw.v.join("/") : "#" + sw.v.map(hex2).join("")) + (sw.ext && sw.ext.op ? " · " + t("colors.opShort") : "")));
      r.addEventListener("click", function () { swatchDlg(sw.id); });
      s.appendChild(r);
    });
    var sr = el("div", "pn-row wrap");
    sr.appendChild(btn(t("colors.new"), function () { swatchDlg(null); }, "small"));
    if (window.LY_SWLIB) {
      sr.appendChild(btn(t("swl.libs"), swatchLibDlg, "small"));
      sr.appendChild(btn(t("swl.import"), importAse, "small"));
      var exA = btn(t("swl.export"), exportAse, "small");
      exA.disabled = !doc.swatches.length;
      sr.appendChild(exA);
    }
    s.appendChild(sr);
    body.appendChild(s);
    body.appendChild(el("p", "hint", t("colors.note")));
  }
  // swatch libraries (LY-N3): ready-made ones, and .ase files from
  // InDesign, Illustrator, Affinity or Scribus; doubles are skipped
  function addSwatches(list) {
    var added = 0;
    LY.op(function (doc, now) {
      var made = window.LY_SWLIB.merge(doc.swatches, list, function () { return M.newId("sw"); });
      made.forEach(function (x) { x.m = now; var n = M.normSwatch(x); if (n) { doc.swatches.push(n); added++; } });
      if (!added) return false;
    });
    LY.toast(added ? t("swl.added", { n: added }) : t("swl.none"));
  }
  function swatchLibDlg() {
    var L = window.LY_SWLIB;
    LY.openDialog(t("swl.title"), function (body, close) {
      L.LIBS.forEach(function (lib) {
        var row = el("div", "swl-row");
        row.appendChild(el("span", "swl-name", t("swl.lib." + lib.id)));
        var chips = el("span", "swl-chips");
        var tmp = { swatches: lib.sw.map(function (x, i) { return M.normSwatch({ id: "sw-l" + i, name: x.name, mode: x.mode, v: x.v }); }) };
        tmp.swatches.forEach(function (x) { var c = el("span", "sw-chip"); c.style.background = M.cssColor(tmp, x.id); c.title = x.name; chips.appendChild(c); });
        row.appendChild(chips);
        var b = btn(t("swl.add"), function () { close(); addSwatches(lib.sw); }, "small");
        b.setAttribute("aria-label", t("swl.add") + ": " + t("swl.lib." + lib.id));
        row.appendChild(b);
        body.appendChild(row);
      });
      body.appendChild(el("p", "hint", t("swl.hint")));
      var act = el("div", "dlg-actions");
      var c = el("button", "btn", t("btn.close")); c.type = "button";
      c.addEventListener("click", close);
      act.appendChild(c);
      body.appendChild(act);
    });
  }
  function importAse() {
    LY.io.pickFile(".ase,application/octet-stream").then(function (f) {
      if (!f) return;
      if (f.size > 2000000) { LY.toast(t("swl.bad")); return; }
      f.arrayBuffer().then(function (buf) {
        var r = window.LY_SWLIB.parseASE(buf);
        if (r.error || !r.swatches.length) { LY.toast(t("swl.bad")); return; }
        addSwatches(r.swatches);
      });
    });
  }
  function exportAse() {
    var doc = LY.doc, bytes = window.LY_SWLIB.writeASE(doc.swatches.map(function (x) { return { name: LY.label(x.name), mode: x.mode, v: x.v, spot: x.ext && x.ext.spot }; }));
    LY.io.saveBlob(new Blob([bytes], { type: "application/octet-stream" }), LY.io.fileName(doc, ".ase"), "application/octet-stream", "Adobe Swatch Exchange", ".ase");
  }
  function hex2(n) { return ("0" + Math.round(n).toString(16)).slice(-2); }

  function swatchDlg(id) {
    var doc = LY.doc, src = id ? M.find(doc.swatches, id) : null;
    var sw = src ? JSON.parse(JSON.stringify(src)) : { id: M.newId("sw"), name: "", mode: "cmyk", v: [0, 0, 0, 100] };
    LY.openDialog(t(src ? "colors.edit" : "colors.new"), function (body, close) {
      var name = el("input", "inp"); name.type = "text"; name.maxLength = 60; name.value = LY.label(sw.name);
      body.appendChild(field(t("sty.name"), name));
      var prev = el("div", "sw-preview");
      var vals = el("div");
      function paint() {
        var tmp = { swatches: [M.normSwatch(sw)] };
        prev.style.background = M.cssColor(tmp, sw.id);
      }
      function drawVals() {
        vals.innerHTML = "";
        if (sw.mode === "rgb") {
          var hx = el("input", "inp"); hx.type = "text"; hx.maxLength = 7;
          hx.value = "#" + sw.v.map(hex2).join("");
          hx.addEventListener("input", function () {
            var m = /^#?([0-9a-f]{6})$/i.exec(hx.value.trim());
            if (!m) return;
            sw.v = [0, 2, 4].map(function (k) { return parseInt(m[1].substr(k, 2), 16); });
            paint();
          });
          vals.appendChild(field(t("colors.hex"), hx));
          var pick = el("input"); pick.type = "color"; pick.value = "#" + sw.v.map(hex2).join("");
          pick.addEventListener("input", function () { hx.value = pick.value; hx.dispatchEvent(new Event("input")); });
          vals.appendChild(pick);
        } else {
          ["C", "M", "Y", "K"].forEach(function (lbl, k) {
            var rng = el("input", "rng"); rng.type = "range"; rng.min = 0; rng.max = 100; rng.value = sw.v[k];
            var num = el("span", "rng-v", String(sw.v[k]));
            rng.addEventListener("input", function () { sw.v[k] = +rng.value; num.textContent = rng.value; paint(); });
            var w = el("label", "rng-row");
            w.appendChild(el("span", "rng-l", lbl)); w.appendChild(rng); w.appendChild(num);
            vals.appendChild(w);
          });
        }
        paint();
      }
      var modeWrap = el("div");
      function drawMode() {
        modeWrap.innerHTML = "";
        modeWrap.appendChild(seg([["cmyk", t("colors.cmyk")], ["rgb", t("colors.rgb")]], sw.mode, function (m) {
          if (m === sw.mode) return;
          var c = M.swatchColor({ swatches: [M.normSwatch(sw)] }, sw.id);
          if (m === "rgb") sw.v = c.rgb;
          else {
            var r = c.rgb[0] / 255, g = c.rgb[1] / 255, b = c.rgb[2] / 255, k = 1 - Math.max(r, g, b);
            sw.v = k >= 1 ? [0, 0, 0, 100] : [r, g, b].map(function (x) { return Math.round((1 - x - k) / (1 - k) * 100); }).concat([Math.round(k * 100)]);
          }
          sw.mode = m;
          drawMode(); drawVals();
        }));
      }
      drawMode();
      // a tint of another swatch follows it (LY-W9)
      sw.ext = sw.ext || {};
      var bases = doc.swatches.filter(function (x) { return x.id !== sw.id && !(x.ext && x.ext.tp); });
      var hasKids = doc.swatches.some(function (x) { return x.ext && x.ext.tp === sw.id; });
      var tintWrap = el("div"), tintRow = el("div");
      function applyTint() {
        var b = sw.ext.tp ? M.find(doc.swatches, sw.ext.tp) : null;
        if (!b) { delete sw.ext.tp; delete sw.ext.tt; return; }
        sw.mode = b.mode; sw.v = M.tintOf(b, sw.ext.tt);
      }
      function drawTint() {
        tintRow.innerHTML = "";
        var tinted = !!sw.ext.tp;
        modeWrap.hidden = tinted; vals.hidden = tinted;
        if (!tinted) return;
        var rng = el("input", "rng"); rng.type = "range"; rng.min = 1; rng.max = 100; rng.value = sw.ext.tt;
        var num = el("span", "rng-v", sw.ext.tt + " %");
        rng.addEventListener("input", function () { sw.ext.tt = +rng.value; num.textContent = rng.value + " %"; applyTint(); paint(); });
        var w = el("label", "rng-row");
        w.appendChild(el("span", "rng-l", t("colors.tint"))); w.appendChild(rng); w.appendChild(num);
        tintRow.appendChild(w);
      }
      if (!hasKids && bases.length) {
        tintWrap.appendChild(select([["", t("colors.tintNone")]].concat(bases.map(function (x) { return [x.id, swatchName(x)]; })), sw.ext.tp || "", function (v) {
          if (v) { sw.ext.tp = v; if (!(sw.ext.tt > 0)) sw.ext.tt = 50; } else { delete sw.ext.tp; delete sw.ext.tt; }
          applyTint(); drawMode(); drawVals(); drawTint();
        }));
        body.appendChild(field(t("colors.tintOf"), tintWrap));
      }
      body.appendChild(field(t("colors.mode"), modeWrap));
      body.appendChild(prev);
      body.appendChild(vals);
      body.appendChild(tintRow);
      drawVals();
      drawTint();
      body.appendChild(check(t("colors.op"), sw.ext.op ? 1 : 0, function (v) { if (v) sw.ext.op = 1; else delete sw.ext.op; }));
      body.appendChild(el("p", "hint", t("colors.opHint")));
      var act = el("div", "dlg-actions");
      if (src && sw.id !== "sw-black" && sw.id !== "sw-paper") act.appendChild(btn(t("btn.delete"), function () { close(); deleteSwatch(sw.id); }, "danger"));
      act.appendChild(el("span", "spacer"));
      act.appendChild(btn(t("btn.cancel"), close));
      act.appendChild(btn(t("btn.save"), function () {
        var nm = name.value.trim().slice(0, 60);
        if (src && nm === LY.label(src.name)) sw.name = src.name;
        else sw.name = nm || (sw.mode === "cmyk" ? "C" + sw.v.join(" ") : "#" + sw.v.map(hex2).join(""));
        close();
        if (sw.ext && !Object.keys(sw.ext).length) delete sw.ext;
        LY.op(function (d2, now) {
          var clean = M.normSwatch(sw);
          clean.m = now;
          var cur = M.find(d2.swatches, sw.id);
          if (cur) d2.swatches[d2.swatches.indexOf(cur)] = clean; else d2.swatches.push(clean);
          // its tints follow it
          d2.swatches.forEach(function (x, i) {
            if (!(x.ext && x.ext.tp === clean.id)) return;
            var nv = M.tintOf(clean, x.ext.tt);
            if (x.mode === clean.mode && JSON.stringify(x.v) === JSON.stringify(nv)) return;
            d2.swatches[i] = Object.assign({}, x, { mode: clean.mode, v: nv, m: now });
          });
        });
      }, "primary"));
      body.appendChild(act);
    });
  }
  function deleteSwatch(id) {
    if (id === "sw-black" || id === "sw-paper") { LY.toast(t("colors.keep")); return; }
    LY.op(function (doc, now) {
      doc.swatches = doc.swatches.filter(function (s) { return s.id !== id; });
      doc.tombs[id] = now;
      // its tints keep their last values, on their own
      doc.swatches.forEach(function (s) { if (s.ext && s.ext.tp === id) { delete s.ext.tp; delete s.ext.tt; if (!Object.keys(s.ext).length) delete s.ext; M.touch(s, now); } });
      doc.items.forEach(function (it) {
        var ch = false;
        if (it.fill === id) { it.fill = "sw-black"; ch = true; }
        if (it.stroke === id) { it.stroke = "sw-black"; ch = true; }
        if (ch) M.touch(it, now);
      });
      doc.pstyles.concat(doc.cstyles).forEach(function (s) { if (s.color === id) { s.color = "sw-black"; M.touch(s, now); } });
    });
    LY.toast(t("toast.deleted"), t("btn.undo"), LY.undo);
  }

  // ---------- Dialogs: new document + setup ----------
  function setupForm(body, s, isNew) {
    // s: working setup copy in pt; returns nothing (edits s)
    var unit = s.unit;
    function ufmt(v) { return LY.fmt(v, unit); }
    function uparse(v) { return LY.parse(v, unit); }
    var presetOpts = M.PRESETS.map(function (p) { return [p[0], t("preset." + p[0])]; }).concat([["custom", t("preset.custom")]]);
    var wIn, hIn;
    var presetSel = select(presetOpts, s.preset, function (v) {
      s.preset = v;
      var p = M.preset(v);
      if (!p) return;
      var land = s.w > s.h;
      s.w = land ? p.h : p.w; s.h = land ? p.w : p.h;
      wIn.value = ufmt(s.w); hIn.value = ufmt(s.h);
    });
    body.appendChild(field(t("new.size"), presetSel));
    var g = el("div", "grid2");
    function dimInput(key) {
      var inp = el("input", "inp num"); inp.type = "text"; inp.inputMode = "decimal"; inp.value = ufmt(s[key]);
      inp.addEventListener("change", function () {
        var v = uparse(inp.value);
        if (v === null) { inp.value = ufmt(s[key]); return; }
        s[key] = Math.min(14400, Math.max(36, v));
        inp.value = ufmt(s[key]);
        s.preset = "custom"; presetSel.value = "custom";
      });
      return inp;
    }
    wIn = dimInput("w"); hIn = dimInput("h");
    g.appendChild(field(t("new.w"), wIn));
    g.appendChild(field(t("new.h"), hIn));
    body.appendChild(g);
    body.appendChild(seg([["p", t("new.portrait")], ["l", t("new.landscape")]], s.w > s.h ? "l" : "p", function () {}));
    var orient = body.lastChild;
    [].forEach.call(orient.children, function (b, k) {
      b.addEventListener("click", function () {
        var land = k === 1;
        if ((s.w > s.h) !== land) { var tmp = s.w; s.w = s.h; s.h = tmp; wIn.value = ufmt(s.w); hIn.value = ufmt(s.h); }
        [].forEach.call(orient.children, function (x, j) { x.classList.toggle("on", j === k); });
      });
    });
    var g2 = el("div", "grid2");
    if (isNew) {
      var pages = el("input", "inp num"); pages.type = "number"; pages.min = 1; pages.max = M.MAX_PAGES; pages.value = s.pages || 1;
      pages.addEventListener("change", function () { s.pages = Math.max(1, Math.min(M.MAX_PAGES, parseInt(pages.value, 10) || 1)); pages.value = s.pages; });
      g2.appendChild(field(t("new.pages"), pages));
    }
    var unitSel = select([["mm", t("unit.mm")], ["cm", t("unit.cm")], ["pt", t("unit.pt")], ["in", t("unit.in")]], unit, function (v) {
      s.unit = unit = v;
      // re-show every length in the new unit
      [].forEach.call(body.querySelectorAll("[data-len]"), function (inp) { inp.value = ufmt(s[inp.getAttribute("data-len")]); });
      wIn.value = ufmt(s.w); hIn.value = ufmt(s.h);
    });
    g2.appendChild(field(t("new.unit"), unitSel));
    body.appendChild(g2);
    var facingRow = check(t("new.facing"), s.facing, function (v) { s.facing = v; labelMargins(); });
    body.appendChild(facingRow);
    body.appendChild(el("span", "fld-lbl", t("new.margins")));
    var g3 = el("div", "grid2");
    var lblIn = el("span"), lblOut = el("span");
    function lenInput(key, lblNode) {
      var inp = el("input", "inp num"); inp.type = "text"; inp.inputMode = "decimal"; inp.value = ufmt(s[key]);
      inp.setAttribute("data-len", key);
      inp.addEventListener("change", function () {
        var v = uparse(inp.value);
        if (v === null) { inp.value = ufmt(s[key]); return; }
        s[key] = Math.max(0, Math.min(2000, v)); inp.value = ufmt(s[key]);
      });
      var w = el("label", "fld");
      w.appendChild(lblNode); lblNode.className = "fld-lbl";
      w.appendChild(inp);
      return w;
    }
    var lt = el("span", "", t("new.top")), lb = el("span", "", t("new.bottom"));
    g3.appendChild(lenInput("mt", lt)); g3.appendChild(lenInput("mb", lb));
    g3.appendChild(lenInput("mi", lblIn)); g3.appendChild(lenInput("mo", lblOut));
    function labelMargins() { lblIn.textContent = t(s.facing ? "new.inside" : "new.left"); lblOut.textContent = t(s.facing ? "new.outside" : "new.right"); }
    labelMargins();
    body.appendChild(g3);
    var g4 = el("div", "grid2");
    var cols = el("input", "inp num"); cols.type = "number"; cols.min = 1; cols.max = 20; cols.value = s.cols;
    cols.addEventListener("change", function () { s.cols = Math.max(1, Math.min(20, parseInt(cols.value, 10) || 1)); cols.value = s.cols; });
    g4.appendChild(field(t("new.cols"), cols));
    g4.appendChild(lenInput("gut", el("span", "", t("new.gut"))));
    g4.appendChild(lenInput("bleed", el("span", "", t("new.bleed"))));
    // the first page's number (LY-PN): 1 is the default and is not stored
    var pn0 = el("input", "inp num"); pn0.type = "number"; pn0.min = 0; pn0.max = 9999; pn0.value = M.firstNumber({ setup: s });
    pn0.addEventListener("change", function () {
      var v = Math.max(0, Math.min(9999, parseInt(pn0.value, 10)));
      if (!isFinite(v)) v = 1;
      pn0.value = v;
      s.ext = s.ext || {};
      if (v === 1) delete s.ext.pnStart; else s.ext.pnStart = v;
      if (!Object.keys(s.ext).length) delete s.ext;
    });
    g4.appendChild(field(t("new.pnStart"), pn0));
    body.appendChild(g4);
    // the book's language and its Publishing title (LY-OUT, in ext)
    var O = window.LY_OUT;
    if (!O) return;
    function setX(k, v) {
      s.ext = s.ext || {};
      if (v) s.ext[k] = v; else delete s.ext[k];
      if (!Object.keys(s.ext).length) delete s.ext;
    }
    var g5 = el("div", "grid2");
    var curLang = O.okLang(s.ext && s.ext.lang);
    var langs = O.LANGS.slice();
    if (curLang && langs.indexOf(curLang) < 0) langs.unshift(curLang);
    g5.appendChild(field(t("new.lang"), select([["", t("new.langAuto")]].concat(langs.map(function (c) { return [c, langName(c)]; })), curLang, function (v) { setX("lang", v); })));
    var data = LY.publishData && LY.publishData(), tombs = (data && data.tombs) || {};
    var titles = ((data && data.titles) || []).filter(function (x) { return x && x.id && x.t && !(tombs[x.id] >= x.m); });
    var curPub = s.ext && typeof s.ext.pub === "string" ? s.ext.pub : "";
    if (titles.length || curPub) {
      var opts = [["", t("new.pubNone")]].concat(titles.map(function (x) { return [x.id, String(x.t).slice(0, 80)]; }));
      if (curPub && !titles.some(function (x) { return x.id === curPub; })) opts.push([curPub, t("new.pubGone")]);
      g5.appendChild(field(t("new.pub"), select(opts, curPub, function (v) { setX("pub", v); })));
    }
    body.appendChild(g5);
  }
  // A language code's own name where the browser knows it ("el" → "Ελληνικά").
  function langName(c) {
    try {
      var n = new Intl.DisplayNames([LY.BASE || "en"], { type: "language" }).of(c);
      if (n && n !== c) return n.charAt(0).toLocaleUpperCase() + n.slice(1) + " (" + c + ")";
    } catch (e) { void e; }
    return c;
  }

  // The New document defaults: one A4 page, 15 mm margins, 3 mm bleed
  // (also a picture sent from another app, io.js placeFromBlob).
  function newDocSetup() {
    var a4 = M.preset("a4");
    return { w: a4.w, h: a4.h, unit: "mm", bleed: 3 * M.PT_PER.mm, mt: 15 * M.PT_PER.mm, mb: 15 * M.PT_PER.mm,
             mi: 15 * M.PT_PER.mm, mo: 15 * M.PT_PER.mm, cols: 1, gut: 5 * M.PT_PER.mm, facing: 0, preset: "a4", pages: 1 };
  }
  LY.newDocSetup = newDocSetup;
  function newDocDlg() {
    var lang = LY.BASE, TP = window.orosDK.templates || { LIST: [] };
    var s = newDocSetup();
    var pick = "";
    LY.openDialog(t("new.title"), function (body, close) {
      // a book, step by step (LY-N1, startui.js)
      if (LY.startUI) {
        var sb = btn(t("start.open"), function () { close(); LY.startUI.open(); });
        sb.classList.add("st-open");
        body.appendChild(sb);
      }
      var name = el("input", "inp"); name.type = "text"; name.maxLength = 120; name.value = t("doc.untitled");
      body.appendChild(field(t("new.name"), name));
      // start from: blank or one of the templates (page 1 as a thumbnail)
      body.appendChild(el("span", "fld-lbl", t("new.from")));
      var grid = el("div", "tpl-grid"), form = el("div");
      [{ id: "", name: t("new.blank") }].concat(TP.LIST).forEach(function (tp) {
        var b = el("button", "tpl" + (tp.id === pick ? " on" : ""));
        b.type = "button";
        b.setAttribute("aria-pressed", tp.id === pick ? "true" : "false");
        var th = el("span", "tpl-th");
        if (tp.id) {
          try {
            var d = TP.build(tp.id, { lang: lang, now: 1 }), pg = M.pagesInOrder(d)[0];
            var sc = 72 / Math.max(d.setup.w, d.setup.h);
            th.appendChild(R.renderPage(d, pg, R.computeLayout(d), sc * (window.devicePixelRatio || 1), {}));
          } catch (e) { void e; }
        }
        b.appendChild(th);
        b.appendChild(el("span", "tpl-name", LY.label(tp.name)));
        b.addEventListener("click", function () {
          pick = tp.id;
          [].forEach.call(grid.children, function (x) { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
          form.hidden = !!pick;
          if (pick && (name.value === t("doc.untitled") || name.getAttribute("data-auto"))) { name.value = LY.label(tp.name); name.setAttribute("data-auto", "1"); }
        });
        grid.appendChild(b);
      });
      body.appendChild(grid);
      if (LY.cover) {
        var cov = btn(t("cov.btn"), function () { close(); LY.cover.open({ title: name.getAttribute("data-auto") || name.value === t("doc.untitled") ? "" : name.value.trim() }); });
        cov.classList.add("cov-btn");
        body.appendChild(cov);
      }
      setupForm(form, s, true);
      body.appendChild(form);
      var act = el("div", "dlg-actions");
      act.appendChild(el("span", "spacer"));
      act.appendChild(btn(t("btn.cancel"), close));
      act.appendChild(btn(t("btn.create"), function () {
        var nmv = name.value.trim() || t("doc.untitled");
        close();
        if (pick) LY.addDoc(LY.hyphOn(TP.build(pick, { lang: lang, now: LY.now(), name: nmv })));
        else { s.name = nmv; LY.createDoc(s); }
      }, "primary"));
      body.appendChild(act);
      setTimeout(function () { name.select(); }, 0);
    }, true);
  }

  function setupDlg() {
    var s = JSON.parse(JSON.stringify(LY.doc.setup));
    LY.openDialog(t("setup.title"), function (body, close) {
      setupForm(body, s, false);
      // the baseline grid (LY-W5b): setup.ext.bg { s, i } in pt
      body.appendChild(el("h3", "pn-h", t("bg.title")));
      var bg = s.ext && s.ext.bg ? { s: s.ext.bg.s, i: s.ext.bg.i } : { s: null, i: null };
      var gg = el("div", "grid2");
      function bgNum(key, min, max) {
        var inp = el("input", "inp num");
        inp.type = "text"; inp.inputMode = "decimal"; inp.placeholder = t("bg.off");
        inp.value = bg[key] == null ? "" : String(bg[key]);
        inp.addEventListener("change", function () {
          var v = parseFloat(String(inp.value).replace(",", "."));
          bg[key] = inp.value.trim() === "" || !isFinite(v) ? null : Math.min(max, Math.max(min, v));
          inp.value = bg[key] == null ? "" : String(bg[key]);
          s.ext = s.ext || {};
          if (bg.i != null) s.ext.bg = { s: bg.s == null ? 0 : bg.s, i: bg.i }; else delete s.ext.bg;
          if (!Object.keys(s.ext).length) delete s.ext;
        });
        return inp;
      }
      gg.appendChild(field(t("bg.start") + " (pt)", bgNum("s", 0, 2000)));
      gg.appendChild(field(t("bg.every") + " (pt)", bgNum("i", 1, 200)));
      body.appendChild(gg);
      body.appendChild(check(t("bg.show"), LY.prefs.bgShow === 1, function (v) { if (v) LY.prefs.bgShow = 1; else delete LY.prefs.bgShow; LY.savePrefs(); ED.render(); }));
      body.appendChild(el("p", "hint", t("bg.hint")));
      // hyphenation exceptions (T6): setup.ext.hyx, one word a line
      body.appendChild(el("h3", "pn-h", t("hyx.title")));
      var hyx = el("textarea", "inp");
      hyx.rows = 4; hyx.spellcheck = false; hyx.lang = "el"; hyx.style.minHeight = "6.5em";
      hyx.value = (s.ext && Array.isArray(s.ext.hyx) ? s.ext.hyx : []).join("\n");
      var hyxLeft = el("p", "hint");
      hyx.addEventListener("change", function () {
        var TX = window.orosDK.text, keep = [], seen = {}, left = [], total = 0;
        hyx.value.split(/\r?\n/).forEach(function (ln) {
          var w = ln.trim(), x = w ? TX.hyxEntry(w) : null;
          if (!w) return;
          if (!x) { if (left.length < 10) left.push(w.slice(0, 30)); return; }
          if (seen[x.k] !== undefined) keep.splice(seen[x.k], 1, w);
          else if (keep.length < 400 && total + w.length <= 12000) { seen[x.k] = keep.length; keep.push(w); total += w.length; }
        });
        s.ext = s.ext || {};
        if (keep.length) s.ext.hyx = keep; else delete s.ext.hyx;
        if (!Object.keys(s.ext).length) delete s.ext;
        hyxLeft.textContent = left.length ? t("hyx.left", { w: left.join(", ") }) : "";
      });
      body.appendChild(hyx);
      body.appendChild(hyxLeft);
      body.appendChild(el("p", "hint", t("hyx.hint")));
      // a new size (LY-W8): the contents follow it, as a designer would
      // move them; the text sizes only when asked
      var fit = { on: 1, text: 0 }, was = LY.doc.setup;
      body.appendChild(el("h3", "pn-h", t("setup.fitH")));
      body.appendChild(check(t("setup.fit"), 1, function (v) { fit.on = v; }));
      body.appendChild(check(t("setup.fitText"), 0, function (v) { fit.text = v; }));
      body.appendChild(el("p", "hint", t("setup.fitHint")));
      body.appendChild(el("p", "hint", t("setup.note")));
      var act = el("div", "dlg-actions");
      act.appendChild(el("span", "spacer"));
      act.appendChild(btn(t("btn.cancel"), close));
      act.appendChild(btn(t("btn.apply"), function () {
        close();
        var RT = window.LY_RETRIM;
        var sized = Math.abs(s.w - was.w) > 0.01 || Math.abs(s.h - was.h) > 0.01;
        var marg = ["mt", "mb", "mi", "mo"].some(function (k) { return Math.abs(s[k] - was[k]) > 0.01; });
        // only the size changed: the margins in proportion to it
        if (sized && !marg && fit.on && RT) { var mg = RT.marginsFor(was, s.w, s.h); Object.keys(mg).forEach(function (k) { s[k] = mg[k]; }); }
        LY.op(function (doc, now) {
          var ns = M.normSetup(s);
          if (fit.on && RT && (sized || marg)) RT.retrim(doc, ns, { text: fit.text ? "scale" : "", now: now });
          doc.setup = ns;
          doc.m = Math.max(now, doc.m + 1);
        });
        setTimeout(function () { ED.fit(); refresh(true); }, 0);
      }, "primary"));
      body.appendChild(act);
    }, true);
  }

  // ---------- Export dialog ----------
  var imgPrefs = { page: "", dpi: 150, fmt: "png" };
  var expPrefs = { range: "all", custom: "", spreads: 0, bleed: 1, marks: 0, q: "print", cmyk: 1 };
  function impOf(v) {
    if (!v) return null;
    var m = /^sig(\d+)$/.exec(v);
    return m ? { kind: "sig", sig: +m[1] } : { kind: v };
  }
  function exportDlg() {
    var doc = LY.doc;
    LY.openDialog(t("exp.title"), function (body, close) {
      profilesSection(body, doc, close);
      body.appendChild(el("h3", "pn-h", t("exp.pdf")));
      var rangeWrap = el("div");
      var custom = el("input", "inp"); custom.type = "text"; custom.placeholder = t("exp.rangeHint"); custom.value = expPrefs.custom;
      custom.addEventListener("input", function () { expPrefs.custom = custom.value; expPrefs.range = "custom"; drawRange(); });
      function drawRange() {
        rangeWrap.innerHTML = "";
        rangeWrap.appendChild(seg([["all", t("exp.all")], ["cur", t("exp.cur")], ["custom", t("exp.custom")]], expPrefs.range, function (v) { expPrefs.range = v; drawRange(); if (v === "custom") custom.focus(); }));
      }
      drawRange();
      body.appendChild(field(t("exp.range"), rangeWrap));
      body.appendChild(custom);
      if (doc.setup.facing) body.appendChild(check(t("exp.spreads"), expPrefs.spreads, function (v) { expPrefs.spreads = v; }));
      body.appendChild(check(t("exp.bleed"), expPrefs.bleed, function (v) { expPrefs.bleed = v; }));
      body.appendChild(check(t("exp.marks"), expPrefs.marks, function (v) { expPrefs.marks = v; }));
      // creep for a saddle-stitched book (W3b), in mm
      if (doc.setup.facing && doc.pages.length >= 8) {
        var cr = el("input", "inp num"); cr.type = "number"; cr.min = 0; cr.max = 5; cr.step = 0.05; cr.value = expPrefs.creep || "";
        cr.placeholder = "0";
        cr.addEventListener("input", function () { var v = parseFloat(cr.value); expPrefs.creep = isFinite(v) ? Math.max(0, Math.min(5, v)) : 0; });
        body.appendChild(field(t("exp.creep"), cr));
      }
      // imposition (LY-W10): a booklet, folded sections or two up
      if (doc.pages.length >= 2) {
        var IMP = [["", t("imp.none")], ["saddle", t("imp.saddle")], ["sig16", t("imp.sig", { n: 16 })], ["sig8", t("imp.sig", { n: 8 })], ["sig32", t("imp.sig", { n: 32 })], ["twoUp", t("imp.twoUp")]];
        body.appendChild(field(t("imp.title"), select(IMP, expPrefs.imp || "", function (v) { expPrefs.imp = v; })));
        body.appendChild(el("p", "hint", t("imp.hint")));
      }
      var qWrap = el("div"), x4Wrap = el("div");
      // PDF/X-4 for the printer, its colours in CMYK when asked (LY-PORT-C)
      function drawQ() {
        qWrap.innerHTML = ""; x4Wrap.innerHTML = "";
        // a list, not buttons: five kinds do not fit side by side at 360 px (LY-WEB)
        qWrap.appendChild(select([["print", t("exp.print")], ["x4", t("exp.x4")], ["x1a", t("exp.x1a")], ["screen", t("exp.screen")], ["web", t("exp.web")]], expPrefs.q, function (v) { expPrefs.q = v; drawQ(); }));
        // LY-WEB: a small file for a page or an e-mail, at most this big
        if (expPrefs.q === "web") {
          x4Wrap.appendChild(field(t("exp.webMax"), select([["", t("exp.webAny")]].concat(LY.WEB_MB.map(function (n) { return [String(n), n + " MB"]; })), expPrefs.webMax ? String(expPrefs.webMax) : "", function (v) { expPrefs.webMax = v ? +v : 0; })));
          x4Wrap.appendChild(el("p", "hint", t("exp.webHint")));
          return;
        }
        if (expPrefs.q === "x1a") { x4Wrap.appendChild(el("p", "hint", t("exp.x1aHint", { name: LY.proof ? LY.proof.name(doc) : "Coated FOGRA39" }))); return; }
        if (expPrefs.q !== "x4") return;
        x4Wrap.appendChild(check(t("exp.cmyk"), expPrefs.cmyk, function (v) { expPrefs.cmyk = v; }));
        x4Wrap.appendChild(el("p", "hint", t("exp.cmykHint")));
      }
      drawQ();
      body.appendChild(field(t("exp.quality"), qWrap));
      body.appendChild(x4Wrap);
      // LY-JPEG (Chris 2026-12-07): the pictures' resolution and JPEG quality ("" = the kind's own)
      var g3 = el("div", "grid2");
      g3.appendChild(field(t("out.ppi"), select([["", t("out.ppiAuto2")]].concat(LY.PPI_STEPS.map(function (n) { return [String(n), n + " ppi"]; })), expPrefs.ppi ? String(expPrefs.ppi) : "", function (v) { expPrefs.ppi = v ? +v : 0; })));
      g3.appendChild(field(t("out.jq"), select([["", t("out.jqAuto2")]].concat(LY.JQ_STEPS.map(function (n) { return [String(n), String(n)]; })), expPrefs.jq ? String(expPrefs.jq) : "", function (v) { expPrefs.jq = v ? +v : 0; })));
      body.appendChild(g3);
      // a tagged, accessible PDF (LY-N6): reading order, headings,
      // picture descriptions, language, bookmarks
      body.appendChild(check(t("exp.tag"), !!expPrefs.tag, function (v) { expPrefs.tag = v; }));
      body.appendChild(el("p", "hint", t("exp.tagHint")));
      function pdfOpts(pages) {
        var web = expPrefs.q === "web", po = LY.io.picOut(null, expPrefs.q === "screen" || web ? expPrefs.q : "print", { ppi: expPrefs.ppi, jq: expPrefs.jq });
        return { pages: pages, spreads: !!(expPrefs.spreads && doc.setup.facing), bleed: !web && !!expPrefs.bleed, marks: !web && !!expPrefs.marks, ppi: po.ppi, jq: po.jq, jpg: po.screen, creep: web ? 0 : (expPrefs.creep || 0) * 72 / 25.4,
                 pdfx: expPrefs.q === "x4", x1a: expPrefs.q === "x1a", cmyk: expPrefs.q === "x4" && !!expPrefs.cmyk, impose: impOf(expPrefs.imp), tagged: !!expPrefs.tag,
                 web: web, max: web && expPrefs.webMax ? expPrefs.webMax * 1048576 : 0, plain: web, rgb: web };
      }
      var act = el("div", "dlg-actions");
      act.appendChild(el("span", "spacer"));
      act.appendChild(btn(t("btn.cancel"), close));
      act.appendChild(btn(t("exp.go"), function () {
        var pages = pickPages(doc);
        if (!pages) { LY.toast(t("exp.badRange")); return; }
        close();
        LY.io.exportPdf(pdfOpts(pages));
      }, "primary"));
      body.appendChild(act);
      // the same PDF, saved in Files › Layout › PDF and offered to an app
      if (LY.io.canSendPdf && LY.io.canSendPdf()) {
        var sendB = btn(t("exp.send"), function () {
          var pages = pickPages(doc);
          if (!pages) { LY.toast(t("exp.badRange")); return; }
          close();
          LY.io.exportPdf(Object.assign({ send: true }, pdfOpts(pages)));
        }, "block");
        sendB.id = "exp-send";
        sendB.setAttribute("aria-haspopup", "dialog");
        body.appendChild(sendB);
      }
      // one page as an image
      body.appendChild(el("h3", "pn-h", t("exp.img")));
      var order = M.pagesInOrder(doc), cur = ED.curPage();
      // all pages or all spreads go out as a .zip (LY-W10)
      var pgOpts = order.map(function (p, i) { return [p.id, t("pf.page", { n: i + 1 })]; });
      if (order.length > 1) pgOpts.push(["*", t("imp.allPages")]);
      if (order.length > 1 && doc.setup.facing) pgOpts.push(["**", t("imp.allSpreads")]);
      var pgSel = select(pgOpts, imgPrefs.page === "*" || imgPrefs.page === "**" ? imgPrefs.page : cur ? cur.id : order[0].id, function (v) { imgPrefs.page = v; drawImg(); });
      imgPrefs.page = pgSel.value;
      var dpiWrap = el("div"), fmtWrap = el("div");
      function drawImg() {
        dpiWrap.innerHTML = ""; fmtWrap.innerHTML = "";
        dpiWrap.appendChild(seg([["72", "72 dpi"], ["150", "150 dpi"], ["300", "300 dpi"]], String(imgPrefs.dpi), function (v) { imgPrefs.dpi = +v; drawImg(); }));
        var many = imgPrefs.page === "*" || imgPrefs.page === "**";
        if (many && imgPrefs.fmt === "svg") imgPrefs.fmt = "png";
        fmtWrap.appendChild(seg([["png", "PNG"], ["jpg", "JPG"]].concat(many ? [] : [["svg", "SVG"]]), imgPrefs.fmt, function (v) { imgPrefs.fmt = v; drawImg(); }));
        if (resField) resField.hidden = imgPrefs.fmt === "svg";   // an SVG has no resolution
      }
      drawImg();
      var gi = el("div", "grid2");
      gi.appendChild(field(t("exp.page"), pgSel));
      gi.appendChild(field(t("exp.format"), fmtWrap));
      body.appendChild(gi);
      var resField = field(t("exp.res"), dpiWrap);
      resField.hidden = imgPrefs.fmt === "svg";
      body.appendChild(resField);
      body.appendChild(btn(t("exp.imgGo"), function () { close(); LY.io.exportImage(imgPrefs); }, "block"));
      body.appendChild(el("h3", "pn-h", t("exp.merge")));
      body.appendChild(el("p", "hint", t("exp.mergeNote")));
      body.appendChild(btn(t("more.merge"), function () { close(); LY.merge.open(); }, "block"));
      body.appendChild(el("h3", "pn-h", t("exp.pkg")));
      body.appendChild(el("p", "hint", t("exp.pkgNote")));
      body.appendChild(btn(t("more.pkg"), function () { close(); LY.io.exportPackage(doc); }, "block"));
      // LY-W15: for the printer and for other layout programs
      function xo(fn) { close(); LY.io.script("xout.js", "LY_XOUT").then(function () { LY.xout[fn](); }, function () { LY.toast(t("exp.fail")); }); }
      body.appendChild(el("h3", "pn-h", t("xo.pkg")));
      body.appendChild(el("p", "hint", t("xo.pkgNote")));
      body.appendChild(btn(t("xo.pkgGo"), function () { xo("exportPackage"); }, "block"));
      body.appendChild(el("h3", "pn-h", t("xo.title")));
      body.appendChild(el("p", "hint", t("xo.note")));
      var xr = el("div", "grid2");
      xr.appendChild(btn(t("xo.idml"), function () { xo("exportIdml"); }, "block"));
      xr.appendChild(btn(t("xo.sla"), function () { xo("exportSla"); }, "block"));
      body.appendChild(xr);
    });
  }
  // ---------- Output profiles (LY-OUT) ----------
  // One document, every edition: each profile exports with one button
  // (its pages, its format's ISBN from Publishing, e-book extras).
  function profName(p) { return p.n || t("out.k." + p.k); }
  function profNote(doc, p, pub) {
    var O = window.LY_OUT, f = O.formatOf(p, pub), bits = [];
    bits.push(t("out.pages", { n: O.pagesFor(doc, p).length }));
    if (f && f.isbn) bits.push("ISBN " + f.isbn);
    else if (pub) bits.push(t("out.noIsbn"));
    if (p.k !== "print" && p.cover) bits.push(t("out.withCover"));
    if (p.k === "epub" && p.fx) bits.push(t("ep.fx" + p.fx + "s"));
    if (p.k === "epub" && p.nf && p.fx !== 2) bits.push(t("ep.noFonts"));
    return bits.join(" · ");
  }
  function profilesSection(body, doc, close) {
    var O = window.LY_OUT;
    if (!O) return;
    body.appendChild(el("h3", "pn-h", t("out.title")));
    var pub = O.pubOf(doc, LY.publishData());
    body.appendChild(el("p", "hint", pub ? t("out.pubOf", { t: pub.t }) : t("out.noPub")));
    O.list(doc).forEach(function (p) {
      var row = el("div", "out-row");
      var txt = el("div", "out-txt");
      txt.appendChild(el("span", "out-name", profName(p)));
      txt.appendChild(el("span", "hint", profNote(doc, p, pub)));
      row.appendChild(txt);
      row.appendChild(btn(t("out.go"), function () { close(); LY.io.exportProfile(p); }, "small primary"));
      body.appendChild(row);
    });
    body.appendChild(btn(t("out.edit"), function () { close(); profilesDlg(); }, "block"));
  }
  // "1-3, 5" of the document's pages → page ids ([] when empty, null when invalid)
  function rangeIds(doc, txt) {
    var order = M.pagesInOrder(doc), out = [], ok = true;
    String(txt || "").split(/[,;]/).forEach(function (part) {
      part = part.trim();
      if (!part) return;
      var m = /^(\d+)\s*(?:-\s*(\d+))?$/.exec(part);
      if (!m) { ok = false; return; }
      var a = +m[1], b = m[2] ? +m[2] : a;
      if (a < 1 || b > order.length || a > b) { ok = false; return; }
      for (var i = a; i <= b; i++) if (out.indexOf(order[i - 1].id) < 0) out.push(order[i - 1].id);
    });
    return ok ? out : null;
  }
  function idsRange(doc, ids) {
    var order = M.pagesInOrder(doc), want = {}, nums = [], parts = [];
    (ids || []).forEach(function (id) { want[id] = 1; });
    order.forEach(function (p, i) { if (want[p.id]) nums.push(i + 1); });
    for (var i = 0; i < nums.length; i++) {
      var a = nums[i], b = a;
      while (i + 1 < nums.length && nums[i + 1] === b + 1) b = nums[++i];
      parts.push(a === b ? String(a) : a + "-" + b);
    }
    return parts.join(", ");
  }
  function profilesDlg() {
    var doc = LY.doc, O = window.LY_OUT;
    var list = JSON.parse(JSON.stringify(O.list(doc)));
    var pub = O.pubOf(doc, LY.publishData());
    // L2 (Glarolykoi 2026-12-08): Book covers first, then every other document (its first / last page)
    var others = LY.data().docs.filter(function (d) { return d.id !== doc.id && !d.del && d.setup && Array.isArray(d.pages) && d.pages.length && !M.needsNewer(d); });
    var isCov = function (d) { return !!(d.setup.ext && d.setup.ext.cover); };
    var covers = others.filter(isCov).concat(others.filter(function (d) { return !isCov(d); }));
    LY.openDialog(t("out.editTitle"), function (body, close) {
      var wrap = el("div");
      var bad = false;
      function draw() {
        wrap.innerHTML = "";
        list.forEach(function (p, idx) {
          var box = el("div", "out-box");
          var nm = el("input", "inp"); nm.type = "text"; nm.maxLength = 60; nm.value = p.n; nm.placeholder = t("out.k." + p.k);
          nm.addEventListener("input", function () { p.n = nm.value; });
          var g = el("div", "grid2");
          g.appendChild(field(t("out.name"), nm));
          g.appendChild(field(t("out.kind"), select([["print", t("out.k.print")], ["ebook", t("out.k.ebook")], ["epub", t("out.k.epub")]], p.k, function (v) {
            p.k = v;
            if (v === "print") { p.bleed = 1; p.marks = 0; p.spreads = 0; delete p.cover; p.q = "print"; }
            else { delete p.bleed; delete p.marks; delete p.spreads; p.q = "screen"; }
            if (v !== "epub") { delete p.nf; delete p.npl; delete p.fx; delete p.cert; } else { p.toc = 1; if (O.illustrated(doc)) { p.fx = 1; p.blank = 0; } else p.blank = 1; }
            draw();
          })));
          box.appendChild(g);
          if (pub) {
            var fm = (pub.fmts || []).filter(Boolean);
            box.appendChild(field(t("out.fmt"), select([["", t("out.fmtAuto")]].concat(fm.map(function (f) {
              return [f.id, t("out.fmtK." + f.k) + (f.isbn ? " · " + f.isbn : "")];
            })), p.fmt || "", function (v) { p.fmt = v; })));
          }
          var r = el("div", "pn-row wrap");
          r.appendChild(check(t("out.blank"), p.blank, function (v) { p.blank = v; }));
          r.appendChild(check(t("out.toc"), p.toc, function (v) { p.toc = v; }));
          if (p.k === "print") {
            r.appendChild(check(t("exp.bleed"), p.bleed, function (v) { p.bleed = v; }));
            r.appendChild(check(t("exp.marks"), p.marks, function (v) { p.marks = v; }));
            if (doc.setup.facing) r.appendChild(check(t("exp.spreads"), p.spreads, function (v) { p.spreads = v; }));
          }
          if (p.k === "epub") {
            // reflowable, or fixed layout (E3): the pages as in print
            box.appendChild(field(t("ep.fx"), select([["0", t("ep.fx0")], ["1", t("ep.fx1")], ["2", t("ep.fx2")]], String(p.fx || 0), function (v) {
              if (v === "1" || v === "2") p.fx = +v; else delete p.fx;
              draw();
            })));
            if (p.fx !== 2) r.appendChild(check(t("ep.fonts"), !p.nf, function (v) { if (v) delete p.nf; else p.nf = 1; }));
            if (!p.fx) r.appendChild(check(t("ep.pageList"), !p.npl, function (v) { if (v) delete p.npl; else p.npl = 1; }));
            // LY-ECERT: who checked its accessibility (Ace by DAISY or the owner)
            if (!p.fx) {
              var ce = el("input", "inp"); ce.type = "text"; ce.maxLength = 120; ce.value = p.cert || ""; ce.placeholder = t("ep.certHint");
              ce.addEventListener("input", function () { var v = ce.value.trim(); if (v) p.cert = v; else delete p.cert; });
              box.appendChild(field(t("ep.cert"), ce));
            }
          }
          box.appendChild(r);
          var drop = el("input", "inp"); drop.type = "text"; drop.placeholder = t("exp.rangeHint"); drop.value = idsRange(doc, p.drop);
          drop.addEventListener("input", function () {
            var ids = rangeIds(doc, drop.value);
            drop.classList.toggle("bad", !ids);
            bad = !ids;
            if (ids) { if (ids.length) p.drop = ids; else delete p.drop; }
          });
          box.appendChild(field(t("out.drop"), drop));
          if (p.k !== "print") {
            box.appendChild(field(t("out.cover"), select([["", t("out.coverNone")]].concat(covers.map(function (d) { return [d.id, LY.docTitle(d)]; })), p.cover || "", function (v) {
              if (v) p.cover = v; else delete p.cover;
            })));
            if (p.k === "ebook") box.appendChild(field(t("out.back"), select([["", t("out.coverNone")]].concat(covers.map(function (d) { return [d.id, LY.docTitle(d)]; })), p.back || "", function (v) {
              if (v) p.back = v; else delete p.back;
            })));
            if (!covers.length) box.appendChild(el("p", "hint", t("out.coverHint")));
          }
          var qWrap = el("div");
          qWrap.appendChild(seg([["print", t("exp.print")], ["screen", t("exp.screen")]], p.q, function (v) { p.q = v; draw(); }));
          box.appendChild(field(t("exp.quality"), qWrap));
          // LY-JPEG (Chris 2026-12-07): the pictures' resolution and JPEG quality
          var g2 = el("div", "grid2");
          g2.appendChild(field(t("out.ppi"), select([["", t("out.ppiAuto", { n: p.q === "screen" ? 150 : 300 })]].concat(LY.PPI_STEPS.map(function (n) { return [String(n), n + " ppi"]; })), p.ppi ? String(p.ppi) : "", function (v) {
            if (v) p.ppi = +v; else delete p.ppi;
          })));
          g2.appendChild(field(t("out.jq"), select([["", t("out.jqAuto", { n: p.k === "print" ? 90 : 85 })]].concat(LY.JQ_STEPS.map(function (n) { return [String(n), String(n)]; })), p.jq ? String(p.jq) : "", function (v) {
            if (v) p.jq = +v; else delete p.jq;
          })));
          box.appendChild(g2);
          if (list.length > 1) box.appendChild(btn(t("out.remove"), function () { list.splice(idx, 1); draw(); }, "small danger"));
          wrap.appendChild(box);
        });
        if (list.length < O.MAX) wrap.appendChild(btn(t("out.add"), function () {
          list.push({ id: O.newId(list), n: "", k: "ebook", fmt: "", blank: 0, toc: 0, q: "screen" });
          draw();
        }, "block"));
      }
      draw();
      body.appendChild(wrap);
      var act = el("div", "dlg-actions");
      act.appendChild(btn(t("out.reset"), function () { list = O.defaults(doc); draw(); }));
      act.appendChild(el("span", "spacer"));
      act.appendChild(btn(t("btn.cancel"), close));
      act.appendChild(btn(t("btn.save"), function () {
        if (bad) { LY.toast(t("exp.badRange")); return; }
        close();
        // the defaults unchanged are not stored (R27)
        var same = JSON.stringify(O.norm({ v: 1, list: list })) === JSON.stringify(O.norm({ v: 1, list: O.defaults(doc) }));
        LY.op(function (d2, now) {
          var before = JSON.stringify(d2.setup);
          var st = JSON.parse(before);
          O.save(st, same ? [] : list);
          if (JSON.stringify(st) === before) return false;
          d2.setup = M.normSetup(st);
          d2.m = Math.max(now, d2.m + 1);
        });
        setTimeout(exportDlg, 0);
      }, "primary"));
      body.appendChild(act);
    }, true);
  }

  // "1-3, 5" → page ids (null when invalid)
  function pickPages(doc) {
    var order = M.pagesInOrder(doc);
    if (expPrefs.range === "all") return order.map(function (p) { return p.id; });
    if (expPrefs.range === "cur") { var c = ED.curPage(); return c ? [c.id] : null; }
    var out = [], ok = true;
    String(expPrefs.custom).split(/[,;]/).forEach(function (part) {
      part = part.trim();
      if (!part) return;
      var m = /^(\d+)\s*(?:-\s*(\d+))?$/.exec(part);
      if (!m) { ok = false; return; }
      var a = +m[1], b = m[2] ? +m[2] : a;
      if (a < 1 || b > order.length || a > b) { ok = false; return; }
      for (var i = a; i <= b; i++) if (out.indexOf(order[i - 1].id) < 0) out.push(order[i - 1].id);
    });
    return ok && out.length ? out : null;
  }

  // ---------- Recovered text ----------
  function recDlg() {
    var doc = LY.doc;
    LY.openDialog(t("rec.title"), function (body, close) {
      body.appendChild(el("p", "hint", t("rec.note")));
      doc.rec.forEach(function (r) {
        var box = el("div", "rec");
        box.appendChild(el("pre", "rec-txt", r.t));
        var rr = el("div", "pn-row");
        rr.appendChild(btn(t("rec.copy"), function () {
          try { navigator.clipboard.writeText(r.t).then(function () { LY.toast(t("rec.copied")); }); } catch (e) {}
        }, "small"));
        rr.appendChild(btn(t("rec.del"), function () {
          LY.op(function (d2, now) { d2.rec = d2.rec.filter(function (x) { return x.id !== r.id; }); d2.tombs[r.id] = now; });
          close();
          if (LY.doc.rec.length) recDlg();
        }, "small danger"));
        box.appendChild(rr);
        body.appendChild(box);
      });
      var act = el("div", "dlg-actions");
      act.appendChild(el("span", "spacer"));
      act.appendChild(btn(t("btn.close"), close));
      body.appendChild(act);
    }, true);
  }

  // ---------- EPUB report (LY-EPUB) ----------
  // After an EPUB export: what went in, what was left out, the
  // on-device check (not EPUBCheck: the hint says so), the list most
  // e-book stores ask for, then Save / Preview in Library / Publishing.
  // res.only: an EPUB from elsewhere, checked only.
  function epubRow(ul, sev, text, fn) {
    var li = el("li"), b = el(fn ? "button" : "div", "pf-item " + sev);
    if (fn) { b.type = "button"; b.addEventListener("click", fn); }
    b.appendChild(el("span", "pf-dot"));
    b.appendChild(el("span", "", text));
    li.appendChild(b);
    ul.appendChild(li);
  }
  function epubCode(r) {
    var k = "ep.c." + r.c, s = t(k);
    if (s === k) s = r.c;
    return s + (r.f ? " · " + r.f : "") + (r.n ? " · " + r.n : "");
  }
  function sizeText(n) { return n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + " KB" : (Math.round(n / 104857.6) / 10).toLocaleString(LY.loc ? LY.loc() : undefined) + " MB"; }
  function epubReport(res, prof) {
    var chk = res.check, rep = res.report, doc = LY.doc;
    LY.openDialog(res.only ? t("ep.checkTitle", { name: res.name }) : t("ep.title"), function (body, close) {
      // LY-EERR (inbox chat-20261212-3/-6): what this book's own rules
      // call errors count with the file check's
      var own = !rep ? [] : [].concat(
        (rep.textPics || []).map(function (x) { return { k: "pic", x: x }; }),
        rep.noAlt.map(function (x) { return { k: "alt", x: x }; }),
        rep.fonts.filter(function (f) { return f.why === "licence"; }).map(function (f) { return { k: "font", x: f }; }));
      var errs = chk.errors.length + own.length, warns = chk.warnings.length;
      body.appendChild(el("p", errs ? "ep-bad" : "pf-ok", errs ? (errs === 1 ? t("ep.errors1") : t("ep.errors", { n: errs })) : warns ? (warns === 1 ? t("ep.okWarn1") : t("ep.okWarn", { n: warns })) : t("ep.ok")));
      body.appendChild(el("p", "hint", t("ep.orosCheck")));
      if (rep) {
        body.appendChild(el("p", "hint", [
          rep.fixed ? t("ep.sumFx", { h: rep.headings, i: rep.images, p: rep.pages }) : t("ep.sum", { c: rep.chapters, h: rep.headings, i: rep.images, p: rep.pages }), sizeText(rep.bytes),
          /^urn:isbn:/.test(rep.uid) ? "ISBN " + rep.uid.slice(9) : t("ep.noIsbn")
        ].join(" · ")));
      }
      var ul = el("ul", "pf-list ep-list");
      chk.errors.forEach(function (r) { epubRow(ul, "err", epubCode(r)); });
      // a book made here: alt text and the cover have their own rows below
      chk.warnings.forEach(function (r) { if (!rep || (r.c !== "no-alt" && r.c !== "no-cover")) epubRow(ul, "warn", epubCode(r)); });
      if (rep) {
        own.forEach(function (o) {
          var x = o.x;
          if (o.k === "pic") epubRow(ul, "err", t("ep.textPic", { n: x.page }), function () { close(); ED.gotoItem(x.item); });
          else if (o.k === "alt") epubRow(ul, "err", t("ep.noAlt", { n: x.page }), function () { close(); ED.gotoItem(x.item); });
          else epubRow(ul, "err", x.alt && x.alt !== "-" ? t("ep.fontClosed", { name: x.name, alt: x.alt }) : t("ep.fontClosedNo", { name: x.name }));
        });
        (rep.overText || []).forEach(function (x) {
          epubRow(ul, "warn", t("ep.overText", { n: x.page }), function () { close(); ED.gotoItem(x.item); });
        });
        if (rep.ocr === "off") epubRow(ul, "warn", t("ep.ocrOff"));
        if (rep.suggestFixed) epubRow(ul, "warn", t("ep.suggestFixed", { n: rep.suggestFixed.n, of: rep.suggestFixed.of }));
        if (rep.joined) epubRow(ul, "ok", t("ep.joined", { n: rep.joined }));
        if (rep.barcodes) epubRow(ul, "ok", t("ep.barcodes"));
        if (rep.overset) epubRow(ul, "warn", t("ep.overset", { n: rep.overset }));
        if (rep.shapes) epubRow(ul, "ok", t("ep.shapes", { n: rep.shapes }));
        if (rep.rotated) epubRow(ul, "ok", t("ep.rotated", { n: rep.rotated }));
        if (rep.fixed) epubRow(ul, "ok", t("ep.fixedNote"));
        rep.fonts.forEach(function (f) {
          if (!f.ok && f.why === "licence") return;
          if (!f.ok) epubRow(ul, "warn", t("ep.fontMissing", { name: f.name }));
          else if (f.obf) epubRow(ul, "ok", t("ep.fontObf", { name: f.name }));
        });
        if (prof && prof.nf) epubRow(ul, "ok", t("ep.noFonts"));
      }
      if (ul.childNodes.length) body.appendChild(ul);
      if (rep) {
        // what e-book stores usually ask for (general, no store named)
        body.appendChild(el("h3", "pn-h", t("ep.store")));
        var sl = el("ul", "pf-list ep-list"), info = chk.info;
        var cov = res.cover, big = cov && cov.h ? cov.h >= 1600 && cov.w >= 1000 : !!cov;
        epubRow(sl, cov ? (big ? "ok" : "warn") : "err", cov ? (big ? t("ep.s.cover") : t("ep.s.coverSmall")) : t("ep.s.noCover"));
        // LY-ECOV: a cover over 4 megapixels was made 1600 × 2400 at most
        if (cov && cov.resized) epubRow(sl, "ok", t("ep.s.coverFit", { w: cov.w, h: cov.h, ow: cov.resized[0], oh: cov.resized[1] }));
        if (cov && cov.from === "set") epubRow(sl, "ok", t("ep.s.coverSet"));
        var hasIsbn = /^urn:isbn:/.test(info.uid), badIsbn = !hasIsbn && res.ed && res.ed.isbn && !window.LY_EPUB.isbnOk(res.ed.isbn);
        epubRow(sl, hasIsbn ? "ok" : "warn", hasIsbn ? t("ep.s.isbn") : badIsbn ? t("ep.s.badIsbn") : t("ep.s.noIsbn"));
        epubRow(sl, rep.headings ? "ok" : "warn", rep.headings ? t("ep.s.toc") : t("ep.s.noToc"));
        epubRow(sl, info.lang && info.lang !== "und" ? "ok" : "err", info.lang && info.lang !== "und" ? t("ep.s.lang", { l: info.lang }) : t("ep.s.noLang"));
        epubRow(sl, rep.noAlt.length ? "err" : "ok", rep.noAlt.length ? t("ep.s.noA11y", { n: rep.noAlt.length }) : t("ep.s.a11y"));
        // LY-ECERT: the conformance claim only after a real check
        if (!rep.fixed) epubRow(sl, rep.conforms ? "ok" : "warn", rep.conforms ? t("ep.s.conforms", { who: rep.cert || "" }) : t("ep.s.noConforms"));
        if (res.pub && !res.imp) epubRow(sl, "warn", t("ep.s.noImp"));
        var pub = res.pub;
        var who = pub && (pub.ppl || []).some(function (x) { return x && x.n; });
        epubRow(sl, pub && who && pub.blurb ? "ok" : "warn", pub ? (who && pub.blurb ? t("ep.s.meta") : t("ep.s.metaPart")) : t("ep.s.noPub"));
        body.appendChild(sl);
      }
      var act = el("div", "dlg-actions");
      act.appendChild(el("span", "spacer"));
      act.appendChild(btn(t("btn.close"), close));
      if (!res.only) {
        act.appendChild(btn(t("ep.preview"), function () { LY.io.previewEpub(res); }));
        if (res.pub && res.ed && res.ed.fmt && res.ed.fmt.k === "eb" && !errs) act.appendChild(btn(t("ep.markPub"), function () { markInPublishing(res); }));
        act.appendChild(btn(t("ep.save"), function () {
          LY.io.saveEpub(res).then(function (ok) { if (ok) { LY.toast(t("exp.done")); close(); } });
        }, "primary"));
      }
      body.appendChild(act);
    }, true);
  }
  // Publishing (proposal 2): its e-book format shows "EPUB ready, date"
  // and the file. Publishing writes its own data (R19): it gets the
  // facts through its deep link.
  function markInPublishing(res) {
    var go = function () {
      var p = window.parent;
      try {
        if (p && p !== window && typeof p.__orosOpenAt === "function") {
          p.__orosOpenAt("publish", { epubReady: { title: res.pub.id, fmt: res.ed.fmt.id, path: res.path || "", bytes: res.bytes.length, doc: LY.doc.id } });
          return;
        }
      } catch (e) {}
      LY.toast(t("ep.noPub"));
    };
    if (res.path) go();
    else LY.io.previewEpub(Object.assign(res, { quiet: true })).then(function (ok) { if (ok) go(); });
  }

  // ---------- Preflight ----------
  function preflightDlg() {
    // RGB colours are checked for ink through the print profile (LY-W9)
    if (LY.proof && !LY.proof.conv()) { LY.proof.load().then(function () { ED.recheck(); }, function () {}).then(showPreflight); return; }
    showPreflight();
  }
  function showPreflight() {
    var doc = LY.doc, order = {};
    M.pagesInOrder(doc).forEach(function (p, i) { order[p.id] = i; });
    LY.openDialog(t("pf.title"), function (body, close) {
      var list = ED.pf || [];
      if (!list.length) body.appendChild(el("p", "pf-ok", t("pf.none")));
      else body.appendChild(el("p", "hint", t("pf.note")));
      var ul = el("ul", "pf-list"), lastPg = null;
      list.forEach(function (x) {
        if (x.pg !== lastPg) {
          lastPg = x.pg;
          var ms = M.find(doc.masters, x.pg);
          ul.appendChild(el("li", "pf-pg", ms ? t("pf.master", { name: ms.pre + " · " + LY.label(ms.name) }) : t("pf.page", { n: order[x.pg] + 1 })));
        }
        var it = M.find(doc.items, x.id), li = el("li");
        var b = el("button", "pf-item " + x.sev);
        b.type = "button";
        b.appendChild(el("span", "pf-dot"));
        var msg = x.code === "ppi" && it ? t("pf.ppi", { n: Math.round(R.effectivePpi(it)) }) : x.code === "glyph" ? t("pf.glyph", { c: x.chars || "" }) : t("pf." + x.code, { n: x.n, m: x.m, c: x.chars || "" });
        b.appendChild(el("span", "", msg + (it ? " · " + typeName(it) : "")));
        b.addEventListener("click", function () { close(); ED.gotoItem(x.id); });
        li.appendChild(b);
        ul.appendChild(li);
      });
      body.appendChild(ul);
      var act = el("div", "dlg-actions");
      act.appendChild(el("span", "spacer"));
      act.appendChild(btn(t("btn.close"), close));
      body.appendChild(act);
    }, true);
  }

  LY.dlg = { links: linksDlg, newDoc: newDocDlg, setup: setupDlg, exportDlg: exportDlg, style: styleDlg, swatch: swatchDlg, rec: recDlg, preflight: preflightDlg, compare: compareDlg };
  LY.panels = Object.assign(LY.panels || {}, { epubReport: epubReport, epubMarkReady: markInPublishing });
  // the small widgets, for dialogs in other files (mergeui.js)
  LY.ui = { field: field, select: select, check: check, seg: seg, btn: btn, swatchPicker: swatchPicker };

  // ---------- More menu + panel toggle ----------
  function moreMenu() {
    var doc = LY.doc, it = ED.selItems()[0];
    var items = [
      { label: t("more.setup"), fn: setupDlg },
      { label: t("more.story"), disabled: !(it && it.t === "text"), fn: function () { LY.story.open(it.id); } },
      { label: t("more.text"), fn: function () { LY.io.importText(); } },
      { label: LY.io.mathWord("btn") + "…", disabled: !window.OrosMath || !doc, fn: function () { LY.io.placeEquation(it && it.t === "img" && it.mx ? it.id : null); } },
      { label: t("more.links"), fn: linksDlg },
      { label: t("more.compare"), fn: compareDlg },
      { label: t("more.house"), fn: function () { LY.house.open(); } },
      { label: t("more.auto"), fn: function () { LY.house.auto(); } },
      { label: t("more.toc"), disabled: !LY.house.hasToc(doc), fn: function () { LY.house.updateToc(); } },
      { label: t("more.contents"), disabled: !LY.notes, fn: function () { LY.notes.toc(); } },
      { label: t("more.notes"), disabled: !LY.notes, fn: function () { LY.notes.settings(); } },
      { label: t("more.index"), disabled: !LY.bookIndex, fn: function () { LY.bookIndex.dialog(); } },
      { label: t("more.symbols"), disabled: !LY.symbols, fn: function () { LY.symbols.dialog(); } },
      { label: t("more.alt"), disabled: !LY.altLayouts, fn: function () { LY.altLayouts.dialog(); } },
      { label: t("more.book"), disabled: !LY.book, fn: function () { LY.book.open(); } },
      { label: t("more.print"), disabled: !LY.proof, fn: function () { LY.proof.dialog(); } },
      { label: t("more.versions"), disabled: !LY.versions, fn: function () { LY.versions.dialog(); } },
      { label: t(LY.comments && LY.comments.on() ? "more.commentsOff" : "more.comments"), disabled: !LY.comments, fn: function () { LY.comments.show(!LY.comments.on()); } },
      { label: t("more.sheet"), disabled: !LY.house.hasSheet(doc), fn: function () { LY.house.sheet(); } },
      { label: t("more.merge"), fn: function () { LY.merge.open(); } },
      { label: t("more.recipes"), disabled: !LY.recipes, fn: function () { LY.recipes.open(); } },
      { label: t("more.selall"), fn: ED.selectAll },
      { label: t("more.find"), fn: function () { LY.dlg.find(); } },
      { label: t("more.spell"), fn: function () { LY.dlg.spell(); } },
      { label: t("more.lib"), disabled: !LY.dlg.lib, fn: function () { LY.dlg.lib(); } },
      { label: t(LY.prefs.hjShow === 1 ? "more.hjOff" : "more.hjOn"), fn: function () { if (LY.prefs.hjShow === 1) delete LY.prefs.hjShow; else LY.prefs.hjShow = 1; LY.savePrefs(); ED.render(); LY.toast(t(LY.prefs.hjShow === 1 ? "hj.on" : "hj.off")); } },
      { label: t("more.history"), disabled: !LY.canUndo() && !LY.canRedo(), fn: function () { LY.dlg.history(); } },
      { label: t("more.keys"), fn: function () { LY.dlg.keys(); } },
      { sep: true },
      { label: t("more.pkg"), fn: function () { LY.io.exportPackage(doc); } },
      { label: t("more.epubCheck"), fn: function () { LY.io.checkEpubFile(); } }
    ];
    if (doc.rec.length) items.push({ label: t("more.rec", { n: doc.rec.length }), fn: recDlg });
    LY.menu($("ed-more"), items);
  }

  function togglePanel() {
    var on = !document.body.classList.contains("panel-open");
    document.body.classList.toggle("panel-open", on);
    document.body.classList.toggle("panel-closed", !on);
    $("ed-panel").classList.toggle("on", on);
    $("ed-panel").setAttribute("aria-pressed", on ? "true" : "false");
    if (on) refresh(true);
  }

  function wire() {
    buildTabs();
    setTab("props");
    LY.setIcon($("ed-panel"), "panel", t("ed.panel"));
    LY.setIcon($("ed-more"), "more", t("ed.more"));
    $("ed-more").addEventListener("click", moreMenu);
    $("ed-panel").addEventListener("click", togglePanel);
    $("ed-export").addEventListener("click", exportDlg);
    $("side-body").addEventListener("focusout", function () { setTimeout(function () { refresh(false); }, 0); });
    // desktop starts with the panel open, a phone with the canvas
    var phone = window.matchMedia && window.matchMedia("(max-width: 760px)").matches;
    document.body.classList.add(phone ? "panel-closed" : "panel-open");
    $("ed-panel").classList.toggle("on", !phone);
    LY.on("sel", function () {
      if (ED.sel.length && tab !== "props" && tab !== "styles") setTab("props"); else soon();
    });
    LY.on("doc", soon);
    LY.on("remote", soon);
    LY.on("open", function () { thumbCache = {}; setTab("props"); });
    LY.on("mode", soon);
    var vt = null;
    LY.on("view", function () { if (tab === "pages" || (tab === "props" && !ED.sel.length)) { clearTimeout(vt); vt = setTimeout(function () { refresh(false); }, 200); } });
    LY.on("story", function () { if (tab === "styles") soon(); });
  }
  LY.on("boot", wire);
})();
