// ============================================================
// orOS mathkit — equations in text (v1.0.0, AUT-5)
// NOT an app (no apps.json entry, no slice, no storage). A plain
// script that apps load next to their own files:
//
//   <link rel="stylesheet" href="../mathkit/mathkit.css">
//   <script src="../mathkit/mathkit.js"></script>
//
// It only defines window.OrosMath. Nothing touches the DOM at load
// time, so the pure part also runs in Node (tests/mathkit.test.js).
// Used by: Notes, Wiki, Flashcards.
//
// Text stays plain text: an equation is LaTeX between delimiters,
// the same ones Pandoc, Obsidian, Jupyter and KaTeX use:
//   $a^2+b^2=c^2$        inline (Pandoc rule: no space right after
//                        the opening $ or right before the closing $,
//                        and the closing $ is not followed by a digit,
//                        so "costs $5 and $10" stays text)
//   $$ ... $$  \[ ... \]  on its own line (display)
//   \( ... \)            inline
//   \$                   a plain dollar sign
//
// Pure API:
//   at(s, i) → { tex, display, end } | null   a math span starting at i
//   split(text) → [{ t: "text", v } | { t: "math", tex, display }]
//   has(text) → bool                          any math in the text
//   wrap(tex, display) → "$tex$" / "$$\ntex\n$$"
// Browser API:
//   node(doc, tex, display) → <span class="om-math" data-tex> holding
//                        the source as text until typeset() draws it
//   strip(root)          drawn nodes back to their "$tex$" text (save)
//   watch(el)            typesets equations added to el later (editors)
//   typeset(root) → Promise   draws every .om-math under root with
//                        KaTeX (vendor/katex, loaded on first use);
//                        trust off (no \href, \url, \includegraphics,
//                        \htmlClass…), errors drawn in place, never
//                        thrown; offline without KaTeX the source stays
//   load() → Promise<katex>
//   picture(tex, { w, h, px, color, display }) → Promise<{ canvas, w, h } | null>
//                        the equation drawn into a canvas (Slides, Layout)
//   palette({ onInsert(str), tex, display, lang })  the equation
//                        window: type LaTeX or pick symbols, live preview
//   insert(textarea, str)  puts str at the caret (browser Undo works)
//   t(key)               this kit's strings (pack "mathkit")
// ============================================================
(function (root) {
  "use strict";

  var VERSION = "1.0.0";
  var MAX = 4000;           // longest equation source drawn

  // ---------- 1. Finding equations (pure) ----------
  function isWs(c) { return c === " " || c === "\t" || c === "\n" || c === "\r"; }
  function blankLine(s) { return /\n[ \t]*\n/.test(s); }

  function at(s, i) {
    s = String(s);
    var c = s.charAt(i), d = s.charAt(i + 1), j, tex;
    if (c === "\\" && (d === "(" || d === "[")) {
      var close = d === "(" ? "\\)" : "\\]";
      j = s.indexOf(close, i + 2);
      if (j === -1) return null;
      tex = s.slice(i + 2, j);
      if (!tex.trim() || tex.length > MAX || blankLine(tex)) return null;
      return { tex: tex.trim(), display: d === "[", end: j + 2 };
    }
    if (c !== "$") return null;
    if (i > 0 && s.charAt(i - 1) === "\\") return null;
    if (d === "$") {
      j = i + 2;
      for (;;) {
        j = s.indexOf("$$", j);
        if (j === -1) return null;
        if (s.charAt(j - 1) !== "\\") break;
        j += 1;
      }
      tex = s.slice(i + 2, j);
      if (!tex.trim() || tex.length > MAX || blankLine(tex)) return null;
      return { tex: tex.trim(), display: true, end: j + 2 };
    }
    if (!d || isWs(d)) return null;
    j = i + 1;
    for (;;) {
      j = s.indexOf("$", j);
      if (j === -1) return null;
      if (s.charAt(j - 1) === "\\") { j++; continue; }
      if (s.charAt(j + 1) === "$") return null;          // "$a$$" is not a span
      if (isWs(s.charAt(j - 1))) { j++; continue; }
      if (/[0-9]/.test(s.charAt(j + 1))) { j++; continue; }
      break;
    }
    tex = s.slice(i + 1, j);
    if (!tex || tex.length > MAX || tex.indexOf("\n\n") !== -1) return null;
    return { tex: tex, display: false, end: j + 1 };
  }

  function split(text) {
    var s = String(text == null ? "" : text), out = [], buf = "", i = 0, n = s.length;
    function flush() { if (buf) { out.push({ t: "text", v: buf }); buf = ""; } }
    while (i < n) {
      var c = s.charAt(i);
      if (c === "\\" && s.charAt(i + 1) === "$") { buf += "$"; i += 2; continue; }
      if (c === "$" || (c === "\\" && (s.charAt(i + 1) === "(" || s.charAt(i + 1) === "["))) {
        var m = at(s, i);
        if (m) { flush(); out.push({ t: "math", tex: m.tex, display: m.display }); i = m.end; continue; }
      }
      buf += c; i++;
    }
    flush();
    return out;
  }
  function has(text) { return split(text).some(function (p) { return p.t === "math"; }); }
  function wrap(tex, display) {
    tex = String(tex || "").trim();
    return display ? "$$\n" + tex + "\n$$" : "$" + tex + "$";
  }

  // ---------- 2. Strings (EN, EL inline; other languages: pack "mathkit") ----------
  var STRINGS = {
    en: {
      "btn": "Equation",
      "title": "Equation",
      "tex": "Equation (LaTeX)",
      "hint": "Type LaTeX, for example \\frac{a}{b}, or tap the buttons below.",
      "preview": "Preview",
      "empty": "The equation shows here.",
      "display": "On its own line",
      "color": "Colour",
      "insert": "Insert",
      "cancel": "Cancel",
      "loading": "Loading the equation drawer…",
      "offline": "The equation drawer is not on this device yet. Connect once and it stays.",
      "g.tpl": "Shapes", "g.greek": "Greek letters", "g.ops": "Symbols", "g.arrows": "Arrows", "g.sets": "Sets and logic",
      "tp.frac": "Fraction", "tp.sqrt": "Square root", "tp.root": "Root", "tp.pow": "Power", "tp.sub": "Index",
      "tp.sum": "Sum", "tp.int": "Integral", "tp.lim": "Limit", "tp.mat": "Matrix", "tp.cases": "Cases",
      "tp.binom": "Binomial", "tp.vec": "Vector", "tp.abs": "Absolute value", "tp.paren": "Brackets",
      "tp.text": "Words"
    },
    el: {
      "btn": "Εξίσωση",
      "title": "Εξίσωση",
      "tex": "Εξίσωση (LaTeX)",
      "hint": "Γράψε LaTeX, για παράδειγμα \\frac{a}{b}, ή πάτα τα κουμπιά από κάτω.",
      "preview": "Προεπισκόπηση",
      "empty": "Η εξίσωση φαίνεται εδώ.",
      "display": "Σε δική της γραμμή",
      "color": "Χρώμα",
      "insert": "Εισαγωγή",
      "cancel": "Άκυρο",
      "loading": "Φορτώνει ο σχεδιαστής εξισώσεων…",
      "offline": "Ο σχεδιαστής εξισώσεων δεν είναι ακόμη σε αυτή τη συσκευή. Σύνδεσου μία φορά και μένει.",
      "g.tpl": "Σχήματα", "g.greek": "Ελληνικά γράμματα", "g.ops": "Σύμβολα", "g.arrows": "Βέλη", "g.sets": "Σύνολα και λογική",
      "tp.frac": "Κλάσμα", "tp.sqrt": "Τετραγωνική ρίζα", "tp.root": "Ρίζα", "tp.pow": "Δύναμη", "tp.sub": "Δείκτης",
      "tp.sum": "Άθροισμα", "tp.int": "Ολοκλήρωμα", "tp.lim": "Όριο", "tp.mat": "Πίνακας", "tp.cases": "Περιπτώσεις",
      "tp.binom": "Διωνυμικός", "tp.vec": "Διάνυσμα", "tp.abs": "Απόλυτη τιμή", "tp.paren": "Παρενθέσεις",
      "tp.text": "Λέξεις"
    }
  };
  function lang() {
    var I = root.orosI18n;
    if (I && I.lang) return I.lang();
    var l = root.document && root.document.documentElement && root.document.documentElement.lang;
    return l && l.slice(0, 2) === "el" ? "el" : "en";
  }
  function table(code) {
    code = code || lang();
    if (STRINGS[code]) return STRINGS[code];
    var I = root.orosI18n;
    return I && I.known && I.known(code) ? I.table(STRINGS, "mathkit", code) : STRINGS.en;
  }
  function t(key, code) { var tb = table(code); return tb[key] || STRINGS.en[key] || key; }

  // ---------- 3. Palette contents (pure data) ----------
  // [label shown, LaTeX inserted, caret offset from the end (0 = after)]
  var TEMPLATES = [
    ["tp.frac", "\\frac{a}{b}", 0], ["tp.sqrt", "\\sqrt{x}", 0], ["tp.root", "\\sqrt[n]{x}", 0],
    ["tp.pow", "x^{2}", 0], ["tp.sub", "x_{i}", 0], ["tp.sum", "\\sum_{i=1}^{n} ", 0],
    ["tp.int", "\\int_{a}^{b} f(x)\\,dx", 0], ["tp.lim", "\\lim_{x \\to 0} ", 0],
    ["tp.mat", "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}", 0],
    ["tp.cases", "\\begin{cases} 1 & x > 0 \\\\ 0 & x \\le 0 \\end{cases}", 0],
    ["tp.binom", "\\binom{n}{k}", 0], ["tp.vec", "\\vec{v}", 0], ["tp.abs", "\\left| x \\right|", 0],
    ["tp.paren", "\\left( x \\right)", 0], ["tp.text", "\\text{}", 1]
  ];
  var GREEK = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa",
    "lambda", "mu", "nu", "xi", "pi", "rho", "sigma", "tau", "upsilon", "phi", "chi", "psi", "omega",
    "Gamma", "Delta", "Theta", "Lambda", "Xi", "Pi", "Sigma", "Phi", "Psi", "Omega"].map(function (g) { return "\\" + g; });
  var OPS = ["+", "-", "\\pm", "\\times", "\\div", "\\cdot", "=", "\\neq", "\\approx", "\\equiv",
    "<", ">", "\\le", "\\ge", "\\ll", "\\gg", "\\propto", "\\infty", "\\partial", "\\nabla",
    "\\prod", "\\oint", "\\degree", "\\%", "\\ldots", "\\cdots", "'", "\\angle", "\\perp", "\\parallel"];
  var ARROWS = ["\\to", "\\leftarrow", "\\leftrightarrow", "\\Rightarrow", "\\Leftarrow", "\\Leftrightarrow",
    "\\uparrow", "\\downarrow", "\\mapsto", "\\rightleftharpoons"];
  var SETS = ["\\in", "\\notin", "\\subset", "\\subseteq", "\\cup", "\\cap", "\\emptyset", "\\setminus",
    "\\mathbb{N}", "\\mathbb{Z}", "\\mathbb{Q}", "\\mathbb{R}", "\\mathbb{C}", "\\forall", "\\exists",
    "\\neg", "\\land", "\\lor"];
  var GROUPS = [["g.tpl", TEMPLATES], ["g.greek", GREEK], ["g.ops", OPS], ["g.arrows", ARROWS], ["g.sets", SETS]];

  // ---------- 4. Drawing (browser) ----------
  var base = "";
  try {
    var cs = root.document && root.document.currentScript;
    if (cs && cs.src) base = new URL("../vendor/katex/", cs.src).href;
  } catch (e) { base = ""; }
  if (!base) base = "../vendor/katex/";

  var loading = null;
  function load() {
    if (root.katex && root.katex.render) return Promise.resolve(root.katex);
    if (loading) return loading;
    var doc = root.document;
    var css = new Promise(function (resolve) {
      var l = doc.querySelector("link[data-om-katex]");
      if (l) { resolve(); return; }
      l = doc.createElement("link");
      l.rel = "stylesheet";
      l.href = base + "katex.min.css";
      l.setAttribute("data-om-katex", "");
      l.onload = l.onerror = function () { resolve(); };
      doc.head.appendChild(l);
    });
    var js = new Promise(function (resolve, reject) {
      var sc = doc.createElement("script");
      sc.src = base + "katex.min.js";
      sc.onload = function () { root.katex && root.katex.render ? resolve(root.katex) : reject(new Error("no-katex")); };
      sc.onerror = function () { reject(new Error("no-katex")); };
      doc.head.appendChild(sc);
    });
    loading = Promise.all([js, css]).then(function (r) { return r[0]; });
    loading.catch(function () { loading = null; });
    return loading;
  }

  var OPTS = { throwOnError: false, trust: false, strict: "ignore", maxSize: 20, maxExpand: 500, output: "htmlAndMathml" };
  function draw(K, el, tex, display, html) {
    var o = {};
    Object.keys(OPTS).forEach(function (k) { o[k] = OPTS[k]; });
    o.displayMode = !!display;
    if (html) o.output = "html";
    try { K.render(String(tex).slice(0, MAX), el, o); return true; }
    catch (e) { el.textContent = tex; el.classList.add("om-bad"); return false; }
  }

  function node(doc, tex, display) {
    var e = doc.createElement("span");          // a block by CSS, so it may sit in a <p>
    e.className = "om-math" + (display ? " om-display" : "");
    e.setAttribute("data-tex", String(tex).slice(0, MAX));
    e.textContent = display ? "$$" + tex + "$$" : "$" + tex + "$";
    return e;
  }
  // Adds the nodes of a text that may hold equations to parent.
  function append(doc, parent, text) {
    split(text).forEach(function (p) {
      parent.appendChild(p.t === "math" ? node(doc, p.tex, p.display) : doc.createTextNode(p.v));
    });
  }

  // Back to source (for saving an editor's HTML): every drawn node holds
  // only its "$tex$" text again. Works on a detached clone.
  function strip(el) {
    if (!el || !el.querySelectorAll) return el;
    var list = el.querySelectorAll(".om-math");
    for (var i = 0; i < list.length; i++) {
      var m = list[i], tex = m.getAttribute("data-tex") || "", d = m.classList.contains("om-display");
      m.removeAttribute("data-om-done");
      m.classList.remove("om-bad");
      m.textContent = d ? "$$" + tex + "$$" : "$" + tex + "$";
    }
    return el;
  }
  // Draws equations that appear later in el (an editor: load, undo,
  // paste), at most once per frame.
  function watch(el) {
    if (!el || typeof MutationObserver !== "function" || el.__omWatch) return;
    var queued = false;
    el.__omWatch = new MutationObserver(function () {
      if (queued || !el.querySelector(".om-math:not([data-om-done])")) return;
      queued = true;
      (root.requestAnimationFrame || setTimeout)(function () { queued = false; typeset(el); });
    });
    el.__omWatch.observe(el, { childList: true, subtree: true });
    typeset(el);
  }

  function typeset(el) {
    if (!el || !el.querySelectorAll) return Promise.resolve(0);
    var list = el.querySelectorAll(".om-math:not([data-om-done])");
    if (!list.length) return Promise.resolve(0);
    return load().then(function (K) {
      var n = 0;
      for (var i = 0; i < list.length; i++) {
        var m = list[i];
        if (m.hasAttribute("data-om-done")) continue;
        m.setAttribute("data-om-done", "");
        if (draw(K, m, m.getAttribute("data-tex") || "", m.classList.contains("om-display"))) n++;
      }
      return n;
    }, function () { return 0; });
  }

  // ---------- 4b. An equation as a picture (canvas apps, PDF) ----------
  // KaTeX's HTML inside an SVG <foreignObject>, with the KaTeX fonts
  // embedded as data: URLs (an SVG picture loads nothing itself), drawn
  // into a canvas: w × h units at px pixels per unit, the equation
  // scaled to fit and centred. Chromium and Firefox keep the canvas
  // readable (PNG/PDF export); where a browser does not, drawing still
  // shows it. Resolves null when KaTeX is missing.
  var faces = null;
  function fontCss() {
    if (faces) return faces;
    faces = fetch(base + "katex.min.css").then(function (r) { return r.text(); }).then(function (css) {
      var names = {}, re = /url\((fonts\/[A-Za-z0-9_-]+\.woff2)\)/g, m;
      while ((m = re.exec(css))) names[m[1]] = 1;
      return Promise.all(Object.keys(names).map(function (n) {
        return fetch(base + n).then(function (r) { return r.arrayBuffer(); }).then(function (buf) {
          var b = new Uint8Array(buf), str = "";
          for (var i = 0; i < b.length; i += 0x8000) str += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
          return [n, "data:font/woff2;base64," + root.btoa(str)];
        });
      })).then(function (pairs) {
        pairs.forEach(function (p) { css = css.split("url(" + p[0] + ")").join("url(" + p[1] + ")"); });
        // the .woff / .ttf fallbacks are not shipped: an SVG picture could not load them anyway
        return css.replace(/,\s*url\(fonts\/[^)]+\)\s*format\("(?:woff|truetype)"\)/g, "");
      });
    });
    faces.catch(function () { faces = null; });
    return faces;
  }
  function picture(tex, o) {
    o = o || {};
    var doc = root.document, W = Math.max(1, +o.w || 0), H = Math.max(1, +o.h || 0), px = Math.min(4, Math.max(0.25, +o.px || 1));
    return Promise.all([load(), fontCss()]).then(function (r) {
      var K = r[0], css = r[1];
      var box = doc.createElement("div");
      box.style.cssText = "position:absolute;left:-99999px;top:0;display:inline-block;white-space:nowrap;padding:.15em .2em;font-size:48px;line-height:1.2;color:" +
        (/^#[0-9a-fA-F]{3,8}$/.test(o.color || "") ? o.color : "#000");
      draw(K, box, tex, o.display !== false, true);
      var kd = box.querySelector(".katex-display");
      if (kd) kd.style.margin = "0";             // the picture is the equation, no space above or below
      doc.body.appendChild(box);
      return (doc.fonts && doc.fonts.ready ? doc.fonts.ready : Promise.resolve()).then(function () {
        var rc = box.getBoundingClientRect(), w = Math.ceil(rc.width), h = Math.ceil(rc.height);
        if (w < 2 || h < 2) { box.remove(); return null; }   // a hidden page lays nothing out
        box.style.position = "static";
        box.style.left = "0";
        var xml = new root.XMLSerializer().serializeToString(box);
        box.remove();
        var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><foreignObject x="0" y="0" width="' + w + '" height="' + h +
          '"><div xmlns="http://www.w3.org/1999/xhtml"><style><![CDATA[' + css.replace(/\]\]>/g, "") + ']]></style>' + xml + "</div></foreignObject></svg>";
        return new Promise(function (resolve) {
          var img = new root.Image();
          img.onload = function () {
            var cw = W ? Math.round(W * px) : Math.round(w * px), ch = H ? Math.round(H * px) : Math.round(h * px);
            if (!o.w || !o.h) { cw = Math.round(w * px); ch = Math.round(h * px); }
            var cv = doc.createElement("canvas");
            cv.width = Math.max(1, cw); cv.height = Math.max(1, ch);
            var k = Math.min(cv.width / w, cv.height / h), dw = w * k, dh = h * k;
            try { cv.getContext("2d").drawImage(img, (cv.width - dw) / 2, (cv.height - dh) / 2, dw, dh); } catch (e) { resolve(null); return; }
            resolve({ canvas: cv, w: w, h: h });
          };
          img.onerror = function () { resolve(null); };
          img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
        });
      });
    }, function () { return null; });
  }

  // ---------- 5. Inserting into a textarea ----------
  function insert(ta, str) {
    if (!ta) return;
    var a = ta.selectionStart, b = ta.selectionEnd, v = ta.value;
    var ok = false;
    try { ta.focus(); ok = root.document.execCommand("insertText", false, str); } catch (e) { ok = false; }
    if (!ok || ta.value === v) {
      ta.value = v.slice(0, a) + str + v.slice(b);
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }
    try { ta.setSelectionRange(a + str.length, a + str.length); } catch (e2) { /* hidden */ }
  }

  // ---------- 6. The equation window ----------
  function el(doc, tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function palette(opts) {
    opts = opts || {};
    var doc = root.document, code = opts.lang || lang();
    function T(k) { return t(k, code); }
    var old = doc.getElementById("om-dlg");
    if (old) old.remove();
    var dlg = el(doc, "dialog", "om-dlg");
    dlg.id = "om-dlg";
    dlg.setAttribute("aria-labelledby", "om-dlg-h");
    var form = el(doc, "form", "om-form");
    form.method = "dialog";
    var h = el(doc, "h2", "om-h", T("title"));
    h.id = "om-dlg-h";
    form.appendChild(h);
    var lab = el(doc, "label", "om-lab", T("tex"));
    lab.setAttribute("for", "om-tex");
    form.appendChild(lab);
    var ta = el(doc, "textarea", "om-tex");
    ta.id = "om-tex";
    ta.rows = 3;
    ta.maxLength = MAX;
    ta.spellcheck = false;
    ta.setAttribute("autocapitalize", "off");
    ta.setAttribute("autocomplete", "off");
    ta.setAttribute("dir", "ltr");
    ta.value = opts.tex || "";
    form.appendChild(ta);
    form.appendChild(el(doc, "p", "om-hint", T("hint")));
    var pvl = el(doc, "div", "om-pvl", T("preview"));
    form.appendChild(pvl);
    var pv = el(doc, "div", "om-pv");
    pv.setAttribute("aria-live", "polite");
    form.appendChild(pv);
    var dsp = el(doc, "label", "om-chk");
    var cb = el(doc, "input");
    cb.type = "checkbox";
    cb.checked = !!opts.display;
    dsp.appendChild(cb);
    dsp.appendChild(doc.createTextNode(" " + T("display")));
    form.appendChild(dsp);
    var col = null;                       // a colour, for pictures (Layout, Atelier)
    if (typeof opts.color === "string") {
      var cl = el(doc, "label", "om-chk");
      col = el(doc, "input");
      col.type = "color";
      col.value = /^#[0-9a-fA-F]{6}$/.test(opts.color) ? opts.color : "#000000";
      cl.appendChild(col);
      cl.appendChild(doc.createTextNode(" " + T("color")));
      form.appendChild(cl);
    }

    var groups = el(doc, "div", "om-groups");
    GROUPS.forEach(function (g) {
      var det = el(doc, "details", "om-grp");
      if (g[0] === "g.tpl") det.open = true;
      det.appendChild(el(doc, "summary", "", T(g[0])));
      var row = el(doc, "div", "om-row");
      g[1].forEach(function (it) {
        var isT = Array.isArray(it), tex = isT ? it[1] : it;
        var b = el(doc, "button", "om-key" + (isT ? " om-tpl" : ""));
        b.type = "button";
        b.setAttribute("data-tex", tex);
        b.title = isT ? T(it[0]) + " · " + tex : tex;
        b.setAttribute("aria-label", isT ? T(it[0]) : tex);
        if (isT) b.textContent = T(it[0]);
        else b.appendChild(node(doc, tex, false));
        b.addEventListener("click", function () {
          var a = ta.selectionStart, z = ta.selectionEnd, v = ta.value;
          var add = !isT && /^\\[A-Za-z]+$/.test(tex) ? tex + " " : tex;
          ta.value = v.slice(0, a) + add + v.slice(z);
          var pos = a + add.length - (isT ? it[2] : 0);
          ta.focus();
          try { ta.setSelectionRange(pos, pos); } catch (e) { /* none */ }
          refresh();
        });
        row.appendChild(b);
      });
      det.appendChild(row);
      groups.appendChild(det);
    });
    form.appendChild(groups);

    var btns = el(doc, "div", "om-btns");
    var cancel = el(doc, "button", "om-btn", T("cancel"));
    cancel.type = "button";
    var ok = el(doc, "button", "om-btn om-primary", T("insert"));
    ok.type = "submit";
    btns.appendChild(cancel);
    btns.appendChild(ok);
    form.appendChild(btns);
    dlg.appendChild(form);
    doc.body.appendChild(dlg);

    var timer = null, K = null;
    function refresh() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () {
        timer = null;
        pv.textContent = "";
        var v = ta.value.trim();
        ok.disabled = !v;
        if (!v) { pv.appendChild(el(doc, "span", "om-dim", T("empty"))); return; }
        if (!K) return;
        var box = el(doc, cb.checked ? "div" : "span");
        draw(K, box, v, cb.checked);
        pv.appendChild(box);
      }, 120);
    }
    ta.addEventListener("input", refresh);
    cb.addEventListener("change", refresh);
    pv.appendChild(el(doc, "span", "om-dim", T("loading")));
    ok.disabled = !ta.value.trim();
    load().then(function (k) { K = k; typeset(groups); refresh(); }, function () {
      pv.textContent = "";
      pv.appendChild(el(doc, "span", "om-dim", T("offline")));
    });

    function close() { try { dlg.close(); } catch (e) { /* closed */ } dlg.remove(); }
    cancel.addEventListener("click", close);
    dlg.addEventListener("cancel", function () { setTimeout(close, 0); });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var v = ta.value.trim();
      if (!v) return;
      close();
      if (typeof opts.onInsert === "function") opts.onInsert(wrap(v, cb.checked), { tex: v, display: cb.checked, color: col ? col.value : "" });
    });
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
    ta.focus();
    return dlg;
  }

  var api = {
    VERSION: VERSION, MAX: MAX, STRINGS: STRINGS, GROUPS: GROUPS, OPTS: OPTS,
    at: at, split: split, has: has, wrap: wrap,
    node: node, append: append, typeset: typeset, strip: strip, watch: watch, picture: picture, load: load, palette: palette, insert: insert, t: t
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OrosMath = api;
})(typeof window !== "undefined" ? window : globalThis);
