// ============================================================
// orOS Atelier — check.js: Check the design (DCHK-1, the Canva-level
// plan wave 4, part B3 core; no AI, no network)
// Before a design goes out, Atelier looks for what people miss:
//   - contrast: a text whose colour is too close to what is behind it
//     (WCAG ratio under 4.5, or 3 for big type); behind = the topmost
//     shape or page background under the text's middle; over a photo
//     it cannot tell, so it says nothing
//   - small: text too small to read (print: under 6 pt; screen: under
//     1.8 % of the page's short side)
//   - outside: a text, icon, table or chart that runs off the page
//   - offpage: anything (but a page background) wholly off the page
//   - empty: a text box with no words
//   - lowres: a photo that prints under 150 dpi as placed (print only)
//   - overlap: two texts on top of each other (at the same time: texts
//     that show one after the other, like captions, never meet)
//   wave 7 (B3 full):
//   - trim: on a print design, a text or icon closer than 3 mm to the
//     trim edge (the cutter may take it); Fix moves it in
//   - fonts: more than 3 font families in one design (no Fix: which
//     to keep is the designer's choice)
//   - align: an element almost lined up (under 0.5 % of the short
//     side away, across) with the page's middle or another element's
//     edge or middle; Fix lines it up exactly
// Each finding names its element; Fix (where there is one) changes
// only that element, in one undoable step: a readable colour from the
// design's own colours (else near-black or white), the smallest
// readable size, back inside the page, or away.
// Pure part (run, fix) is unit-tested; the panel needs a browser.
// Exposes window.AtelierCheck (browser) or module.exports.
// ============================================================
(function (root) {
  "use strict";

  var HEX = /^#[0-9a-f]{6}$/i;
  var PT_PER_MM = 72 / 25.4;
  var KINDS_IN = { text: 1, icon: 1, table: 1, chart: 1 };
  var SAFE_MM = 3, PT_MM = 72 / 25.4, MAX_FONTS = 3;

  function rgb(c) {
    var n = parseInt(c.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function lum(c) {
    var ch = rgb(c).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  }
  function ratio(a, b) {
    var x = lum(a), y = lum(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  function lc(c) { return typeof c === "string" && HEX.test(c) ? c.toLowerCase() : null; }
  function isPrint(doc) { return !!(doc.setup && doc.setup.unit === "mm"); }
  function shortSide(doc) { return Math.min(doc.setup.w, doc.setup.h); }
  function r1(v) { return Math.round(v * 10) / 10; }

  // the element's box on the page, its rotation counted
  function box(it) {
    var rot = (it.rot || 0) * Math.PI / 180;
    if (!rot) return { x0: it.x, y0: it.y, x1: it.x + it.w, y1: it.y + it.h };
    var cx = it.x + it.w / 2, cy = it.y + it.h / 2, c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
    var hw = (it.w * c + it.h * s) / 2, hh = (it.w * s + it.h * c) / 2;
    return { x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh };
  }
  function inter(a, b) {
    var w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    return w > 0 && h > 0 ? w * h : 0;
  }
  function area(b) { return Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0); }
  function pagesOf(doc) { return (doc.pages || []).slice().sort(function (a, b) { return a.pos - b.pos || (a.id < b.id ? -1 : 1); }); }
  function shown(it) { return it && it.ax && !it.hide; }

  // the colours behind a point: [colour…] (a gradient gives both ends),
  // or null when a photo, a pattern or nothing solid is there
  function behind(doc, it, list) {
    var cx = it.x + it.w / 2, cy = it.y + it.h / 2;
    var under = list.filter(function (o) {
      if (o === it || o.z >= it.z || !shown(o)) return false;
      if (o.ax.k !== "shape" && o.ax.k !== "photo") return false;
      var b = box(o);
      return cx >= b.x0 && cx <= b.x1 && cy >= b.y0 && cy <= b.y1;
    }).sort(function (a, b) { return b.z - a.z; });
    for (var i = 0; i < under.length; i++) {
      var o = under[i], ax = o.ax;
      if (ax.k === "photo") return null;
      var op = o.op === undefined ? 100 : o.op;
      if (op < 80) continue;                         // see-through: look further down
      if (o.ext && o.ext.gs) return null;           // many stops: cannot tell
      if (ax.g && lc(ax.g.a) && lc(ax.g.b)) return [lc(ax.g.a), lc(ax.g.b)];
      if (lc(ax.fc)) return [lc(ax.fc)];
      if (!ax.bg) continue;                          // an outline only
      return null;
    }
    return ["#ffffff"];                              // the paper
  }
  function textColour(it) { return lc(it.ax.fc) || "#000000"; }
  function bigType(doc, it) {
    var s = it.ax.size || 48, side = shortSide(doc);
    return isPrint(doc) ? s >= 18 || (it.ax.b && s >= 14) : s >= side * 0.05 || (it.ax.b && s >= side * 0.04);
  }
  function minSize(doc) { return isPrint(doc) ? 6 : r1(shortSide(doc) * 0.018); }
  // dpi of a placed photo (atelier/commands.js placedPpi)
  function ppi(it) {
    var iw = it.iw || 0, ih = it.ih || 0;
    if (!(iw > 0 && ih > 0 && it.w > 0 && it.h > 0)) return 0;
    var sx, sy;
    if (it.fit === "custom") { sx = it.isc || 0; sy = it.ext && it.ext.iscy > 0 ? it.ext.iscy : sx; }
    else sx = sy = it.fit === "fit" ? Math.min(it.w / iw, it.h / ih) : Math.max(it.w / iw, it.h / ih);
    var s = Math.max(sx, sy);
    return s > 0 ? Math.round(72 / s) : 0;
  }
  // the design's own colours, for a readable text colour
  function colours(doc) {
    var seen = {}, out = [];
    (doc.items || []).forEach(function (it) {
      if (!it.ax) return;
      [it.ax.fc, it.ax.sc, it.ax.g && it.ax.g.a, it.ax.g && it.ax.g.b].forEach(function (c) { c = lc(c); if (c && !seen[c]) { seen[c] = 1; out.push(c); } });
    });
    return out;
  }
  // a colour that reads on every colour of back (need: the ratio)
  function readable(doc, back, need) {
    function worst(c) { return Math.min.apply(null, back.map(function (b) { return ratio(c, b); })); }
    var best = null, bestR = 0;
    colours(doc).forEach(function (c) { var r = worst(c); if (r >= need && r > bestR) { best = c; bestR = r; } });
    if (best) return best;
    return worst("#111111") >= worst("#ffffff") ? "#111111" : "#ffffff";
  }

  // doc → [{ k, id, pg, page (1 = first), v (the value found), fix: bool }]
  // one design: its text font families, the least used of a set
  function fontsOf(doc) {
    var n = {}, first = {};
    (doc.items || []).forEach(function (it) {
      if (!shown(it) || it.ax.k !== "text" || !String(it.ax.tx || "").trim()) return;
      var f = String(it.ax.font || "").toLowerCase();
      n[f] = (n[f] || 0) + 1;
      if (!first[f]) first[f] = it.id;
    });
    return { n: n, first: first };
  }
  // scattered decorations line up by chance: only texts, photos, tables
  // and charts are held to it (against anything on the page)
  var ALIGNABLE = { text: 1, photo: 1, table: 1, chart: 1 };
  // a near miss across: tol/10 < |d| < tol between the element's left /
  // middle / right and the page's middle or another element's
  // left / middle / right; one already lined up (≤ tol/10) is fine
  function nearLine(it, others, W, H, tol) {
    if (it.rot) return null;
    var xs = [it.x, it.x + it.w / 2, it.x + it.w], tx = [{ v: W / 2, w: "" }];
    others.forEach(function (o) { if (!o.rot) [o.x, o.x + o.w / 2, o.x + o.w].forEach(function (v) { tx.push({ v: v, w: o.id }); }); });
    // already lined up with something: nothing to say
    if (xs.some(function (v) { return tx.some(function (o) { return Math.abs(o.v - v) <= tol / 10; }); })) return null;
    var best = null;
    xs.forEach(function (v) {
      tx.forEach(function (o) {
        var d = o.v - v, a = Math.abs(d);
        if (a > tol / 10 && a < tol && (!best || a < Math.abs(best.d))) best = { axis: "x", d: d, w: o.w };
      });
    });
    return best;
  }

  // two elements on the page at the same time? (ext.anim t0 / t1 of
  // anim.js: captions, one after the other, never meet)
  function span(it) {
    var a = it.ext && it.ext.anim;
    return { a: a && +a.t0 > 0 ? +a.t0 : 0, b: a && +a.t1 > 0 ? +a.t1 : Infinity };
  }
  function sameTime(x, y) { var p = span(x), q = span(y); return p.a < q.b && q.a < p.b; }

  function run(doc) {
    var out = [], W = doc.setup.w, H = doc.setup.h, bleed = isPrint(doc) ? (doc.setup.bleed || 0) : 0, tol = shortSide(doc) * 0.01;
    var pageBox = { x0: -bleed, y0: -bleed, x1: W + bleed, y1: H + bleed };
    pagesOf(doc).forEach(function (p, pi) {
      var list = (doc.items || []).filter(function (it) { return it.pg === p.id && shown(it); });
      var texts = [];
      list.forEach(function (it) {
        var ax = it.ax, k = ax.k;
        if (ax.bg) return;
        var b = box(it);
        function add(kind, v, fix) { out.push({ k: kind, id: it.id, pg: p.id, page: pi + 1, v: v, fix: fix }); }
        if (!inter(b, pageBox) && area(b) > 0) { add("offpage", 0, true); return; }
        if (k === "text") {
          var tx = String(ax.tx || "");
          if (!tx.trim()) { add("empty", 0, true); return; }
          texts.push({ it: it, b: b });
          var ms = minSize(doc);
          if ((ax.size || 48) < ms) add("small", ax.size || 48, true);
          var plain = !(ax.tfx && ax.tfx.type && ax.tfx.type !== "none") && !(ax.tfx && ax.tfx.ow > 0);
          var back = plain ? behind(doc, it, list) : null;
          if (back) {
            var fc = textColour(it), r = Math.min.apply(null, back.map(function (c) { return ratio(fc, c); }));
            if (r < (bigType(doc, it) ? 3 : 4.5)) add("contrast", r1(r), true);
          }
        }
        if (KINDS_IN[k] && (b.x0 < -tol - bleed || b.y0 < -tol - bleed || b.x1 > W + bleed + tol || b.y1 > H + bleed + tol)) add("outside", 0, it.w <= W && it.h <= H);
        if (k === "photo" && !ax.vid && isPrint(doc)) {
          var d = ppi(it);
          if (d && d < 150) add("lowres", d, false);
        }
        if (isPrint(doc) && (k === "text" || k === "icon") && !it.rot) {
          var safe = SAFE_MM * PT_MM;
          var inside = b.x0 >= -tol && b.y0 >= -tol && b.x1 <= W + tol && b.y1 <= H + tol;
          if (inside && (b.x0 < safe || b.y0 < safe || b.x1 > W - safe || b.y1 > H - safe) && b.x1 - b.x0 <= W - 2 * safe && b.y1 - b.y0 <= H - 2 * safe) add("trim", SAFE_MM, true);
        }
      });
      // almost lined up: the topmost first, and a pair is said once (at the one on top)
      list.slice().sort(function (a, b) { return (b.z || 0) - (a.z || 0); }).forEach(function (it) {
        if (it.ax.bg || !ALIGNABLE[it.ax.k] || it.lk) return;
        var nl = nearLine(it, list.filter(function (o) { return o !== it && !o.ax.bg; }), W, H, shortSide(doc) * 0.005);
        if (nl && !out.some(function (f) { return f.k === "align" && f.id === nl.w && f.w === it.id; })) out.push({ k: "align", id: it.id, pg: p.id, page: pi + 1, v: 0, fix: true, axis: nl.axis, d: nl.d, w: nl.w });
      });
      for (var i = 0; i < texts.length; i++) for (var j = i + 1; j < texts.length; j++) {
        var a = texts[i], c = texts[j], s = inter(a.b, c.b);
        if (!sameTime(a.it, c.it)) continue;
        if (s > 0.2 * Math.min(area(a.b), area(c.b))) out.push({ k: "overlap", id: c.it.z > a.it.z ? c.it.id : a.it.id, other: c.it.z > a.it.z ? a.it.id : c.it.id, pg: p.id, page: pi + 1, v: 0, fix: false });
      }
    });
    // too many font families: said once, at a text of the least used one
    var F = fontsOf(doc), fams = Object.keys(F.n);
    if (fams.length > MAX_FONTS) {
      var least = fams.slice().sort(function (a, b) { return F.n[a] - F.n[b] || (a < b ? -1 : 1); })[0];
      var at = (doc.items || []).filter(function (it) { return it.id === F.first[least]; })[0];
      var pg = pagesOf(doc).map(function (p) { return p.id; });
      out.push({ k: "fonts", id: at.id, pg: at.pg, page: pg.indexOf(at.pg) + 1, v: fams.length, fix: false });
    }
    return out;
  }

  // The fix for one finding, on doc (in place). env: { textHeight(it),
  // touch(it) } (optional) → true when something changed
  function fix(doc, f, env) {
    env = env || {};
    var items = doc.items || [], it = null, at = -1;
    for (var i = 0; i < items.length; i++) if (items[i].id === f.id) { it = items[i]; at = i; break; }
    if (!it || !it.ax) return false;
    var W = doc.setup.w, H = doc.setup.h, m = shortSide(doc) * 0.04;
    if (f.k === "empty" || f.k === "offpage") { items.splice(at, 1); return true; }
    if (f.k === "contrast") {
      var list = items.filter(function (o) { return o.pg === it.pg && shown(o); });
      var back = behind(doc, it, list);
      if (!back) return false;
      var c = readable(doc, back, bigType(doc, it) ? 3 : 4.5);
      if (c === textColour(it)) return false;
      it.ax.fc = c;
      if (it.ext && Array.isArray(it.ext.runs)) it.ext.runs.forEach(function (r) { if (r && r.fc) delete r.fc; });
    } else if (f.k === "small") {
      it.ax.size = minSize(doc);
      if (env.textHeight) it.h = env.textHeight(it);
    } else if (f.k === "outside") {
      if (it.w > W || it.h > H) return false;
      var b = box(it), dx = 0, dy = 0, mx = Math.min(m, (W - (b.x1 - b.x0)) / 2), my = Math.min(m, (H - (b.y1 - b.y0)) / 2);
      if (b.x0 < mx) dx = mx - b.x0; else if (b.x1 > W - mx) dx = W - mx - b.x1;
      if (b.y0 < my) dy = my - b.y0; else if (b.y1 > H - my) dy = H - my - b.y1;
      if (!dx && !dy) return false;
      it.x += dx; it.y += dy;
    } else if (f.k === "trim") {
      var bt = box(it), sf = SAFE_MM * PT_MM + shortSide(doc) * 0.01, tx = 0, ty = 0;
      if (bt.x1 - bt.x0 > W - 2 * sf || bt.y1 - bt.y0 > H - 2 * sf) return false;
      if (bt.x0 < sf) tx = sf - bt.x0; else if (bt.x1 > W - sf) tx = W - sf - bt.x1;
      if (bt.y0 < sf) ty = sf - bt.y0; else if (bt.y1 > H - sf) ty = H - sf - bt.y1;
      if (!tx && !ty) return false;
      it.x += tx; it.y += ty;
    } else if (f.k === "align") {
      if (!(f.axis === "x" || f.axis === "y") || !(Math.abs(f.d) > 0) || Math.abs(f.d) > shortSide(doc) * 0.005 + 1e-9) return false;
      if (f.axis === "x") it.x += f.d; else it.y += f.d;
    } else return false;
    if (env.touch) env.touch(it);
    return true;
  }

  var api = { run: run, fix: fix, nearLine: nearLine, fontsOf: fontsOf, ratio: ratio, behind: behind, readable: readable, minSize: minSize, ppi: ppi };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }
  root.AtelierCheck = api;

  // ---------- the panel (browser) ----------
  var AT = root.AT;
  if (!AT) return;
  var t = AT.t, el = AT.el;
  var STR = {
    en: {
      "ck.h": "Check the design",
      "ck.hint": "Looks for texts that are hard to read, too small, off the page or too near the cut, empty boxes, photos too small for print, too many fonts and things almost lined up.",
      "ck.go": "Check", "ck.ok": "Nothing to fix: this design is good to go.",
      "ck.n": "{n} things to check", "ck.n1": "1 thing to check",
      "ck.fix": "Fix", "ck.fixAll": "Fix all ({n})", "ck.fixed": "Fixed {n}", "ck.show": "Show",
      "ck.k.contrast": "Hard to read: the text's colour is too close to what is behind it ({v}:1).",
      "ck.k.small": "Too small to read ({v}).",
      "ck.k.outside": "Runs off the page.",
      "ck.k.offpage": "Off the page, so nobody sees it.",
      "ck.k.empty": "An empty text box.",
      "ck.k.lowres": "Prints at {v} dpi: blurry on paper. Use a bigger picture (300 dpi is best).",
      "ck.k.overlap": "Two texts lie on top of each other.",
      "ck.k.trim": "Too close to the edge: under {v} mm from where the paper is cut.",
      "ck.k.fonts": "{v} fonts in one design: two or three look tidier.",
      "ck.k.align": "Almost lined up with something: a little off.",
      "ck.page": "Page {n}", "ck.text": "Text", "ck.elem": "Element"
    },
    el: {
      "ck.h": "Έλεγχος σχεδίου",
      "ck.hint": "Βρίσκει κείμενα που διαβάζονται δύσκολα, είναι πολύ μικρά, βγαίνουν από τη σελίδα ή είναι πολύ κοντά στο κόψιμο, άδεια πλαίσια, φωτογραφίες πολύ μικρές για εκτύπωση, πολλές γραμματοσειρές και ό,τι είναι σχεδόν στοιχισμένο.",
      "ck.go": "Έλεγχος", "ck.ok": "Τίποτα προς διόρθωση: το σχέδιο είναι έτοιμο.",
      "ck.n": "{n} σημεία για έλεγχο", "ck.n1": "1 σημείο για έλεγχο",
      "ck.fix": "Διόρθωση", "ck.fixAll": "Διόρθωση όλων ({n})", "ck.fixed": "Διορθώθηκαν {n}", "ck.show": "Δείξε",
      "ck.k.contrast": "Διαβάζεται δύσκολα: το χρώμα του κειμένου είναι πολύ κοντά σε ό,τι έχει από πίσω ({v}:1).",
      "ck.k.small": "Πολύ μικρό για να διαβαστεί ({v}).",
      "ck.k.outside": "Βγαίνει έξω από τη σελίδα.",
      "ck.k.offpage": "Είναι έξω από τη σελίδα, οπότε δεν φαίνεται.",
      "ck.k.empty": "Άδειο πλαίσιο κειμένου.",
      "ck.k.lowres": "Τυπώνεται στα {v} dpi: θολό στο χαρτί. Βάλε μεγαλύτερη εικόνα (ιδανικά 300 dpi).",
      "ck.k.overlap": "Δύο κείμενα πέφτουν το ένα πάνω στο άλλο.",
      "ck.k.trim": "Πολύ κοντά στην άκρη: λιγότερο από {v} mm από εκεί που κόβεται το χαρτί.",
      "ck.k.fonts": "{v} γραμματοσειρές σε ένα σχέδιο: δύο ή τρεις δείχνουν πιο προσεγμένο.",
      "ck.k.align": "Σχεδόν στοιχισμένο με κάτι: λίγο στραβά.",
      "ck.page": "Σελίδα {n}", "ck.text": "Κείμενο", "ck.elem": "Στοιχείο"
    }
  };
  AT.addStrings(STR);

  var M = AT.M, AX = root.AtelierAX;
  function env() {
    var nw = AT.now ? AT.now() : Date.now();
    return {
      textHeight: function (it) { var n = M.normItem(it); return n && AX ? AX.textHeight(n) : it.h; },
      touch: function (it) { M.touch(it, nw); }
    };
  }
  function sizeLabel(doc, v) { return isPrint(doc) ? r1(v) + " pt" : Math.round(v) + " px"; }
  function label(doc, f) {
    return t("ck.k." + f.k, { v: f.k === "small" ? sizeLabel(doc, f.v) : f.v });
  }
  function nameOf(doc, f) {
    var it = M.find(doc.items, f.id);
    if (it && it.ax && it.ax.k === "text") { var s = String(it.ax.tx || "").replace(/\s+/g, " ").trim(); return s ? "«" + s.slice(0, 40) + (s.length > 40 ? "…" : "") + "»" : t("ck.text"); }
    return t("ck.elem");
  }
  function show(f) {
    if (!AT.doc) return;
    if (AT.ed.pg !== f.pg) AT.ed.setPage(f.pg);
    AT.ed.select([f.id]);
    if (window.matchMedia("(max-width: 760px)").matches && AT.closeDrawer) AT.closeDrawer();
  }
  function fixSome(list) {
    var n = 0;
    AT.op(function (d) {
      var e = env();
      list.forEach(function (f) { if (fix(d, f, e)) n++; });
      return n ? undefined : false;
    });
    if (n) AT.toast(t("ck.fixed", { n: n }), t("btn.undo"), AT.undo);
    AT.renderDrawer();
  }
  var openFor = null;   // the design whose findings are shown
  function section(body) {
    if (!AT.doc) return;
    var s = el("div", "pn-sec ck-sec");
    s.appendChild(el("div", "pn-h", t("ck.h")));
    var doc = AT.doc;
    if (openFor !== doc.id) {
      s.appendChild(el("p", "hint", t("ck.hint")));
      var go = el("button", "btn block", t("ck.go")); go.type = "button";
      go.addEventListener("click", function () { openFor = doc.id; AT.renderDrawer(); });
      s.appendChild(go);
      body.appendChild(s);
      return;
    }
    var found = run(doc);
    if (!found.length) { s.appendChild(el("p", "hint ck-ok", t("ck.ok"))); body.appendChild(s); return; }
    s.appendChild(el("p", "hint", found.length === 1 ? t("ck.n1") : t("ck.n", { n: found.length })));
    var fixable = found.filter(function (f) { return f.fix; });
    if (fixable.length > 1) {
      var all = el("button", "btn primary block", t("ck.fixAll", { n: fixable.length })); all.type = "button";
      all.addEventListener("click", function () { fixSome(fixable); });
      s.appendChild(all);
    }
    var ul = el("ul", "ck-list");
    found.slice(0, 40).forEach(function (f) {
      var li = el("li", "ck-item ck-" + f.k);
      var txt = el("div", "ck-txt");
      txt.appendChild(el("strong", "", (pagesOf(doc).length > 1 ? t("ck.page", { n: f.page }) + " · " : "") + nameOf(doc, f)));
      txt.appendChild(el("span", "", label(doc, f)));
      li.appendChild(txt);
      var act = el("div", "ck-act");
      var sh = el("button", "btn small", t("ck.show")); sh.type = "button";
      sh.addEventListener("click", function () { show(f); });
      act.appendChild(sh);
      // PAI-1: a print photo under 150 dpi can be enlarged with AI
      if (f.k === "lowres" && AT.photoAI) {
        var en = el("button", "btn small primary", t("pa.big")); en.type = "button";
        en.addEventListener("click", function () { AT.photoAI.enlarge(f.id); });
        act.appendChild(en);
      }
      if (f.fix) {
        var fx = el("button", "btn small primary", t("ck.fix")); fx.type = "button";
        fx.addEventListener("click", function () { fixSome([f]); });
        act.appendChild(fx);
      }
      li.appendChild(act);
      ul.appendChild(li);
    });
    s.appendChild(ul);
    body.appendChild(s);
  }
  // the count, for the Download dialog (0 when nothing)
  function count(doc) { try { return run(doc || AT.doc).length; } catch (e) { return 0; } }
  function openPanel() {
    if (!AT.doc) return;
    openFor = AT.doc.id;
    if (AT.openView) AT.openView("ai");
  }
  // the Download dialog's line: "n things to check" and Show (close: the dialog's)
  function line(n, close) {
    var p = el("p", "hint ck-warn", (n === 1 ? t("ck.n1") : t("ck.n", { n: n })) + " ");
    var b = el("button", "btn small", t("ck.show")); b.type = "button";
    b.addEventListener("click", function () { if (close) close(); openPanel(); });
    p.appendChild(b);
    return p;
  }
  AT.check = { section: section, count: count, open: openPanel, line: line };
})(typeof window !== "undefined" ? window : this);
