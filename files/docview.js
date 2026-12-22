// ============================================================
// orOS Files — docview.js: documents shown read-only in the Preview
// (OPEN-ALL V3, BR-FO-11). Loaded the first time such a file opens.
// Nothing is imported, copied or saved; nothing from a file runs.
//
//   word(host, payload, o)   Word / OpenDocument text / RTF, parsed by
//                            Writer's own reader (writer/io.js
//                            parseZipBuf / parseTextOf + prepareImport,
//                            which sanitises), drawn as a page in a
//                            sandboxed frame (no scripts, no network)
//   page(host, html, o)      an HTML file as a page: the same frame,
//                            scripts, frames, forms, links and remote
//                            pictures taken out first (cleanPage)
//   sheet(host, book, o)     a workbook (SheetJS, through Spreadsheet's
//                            sheetimport.js readWorkbook) or CSV as
//                            tables with a tab per sheet
//   deck(host, plan, o)      a presentation (Slides' own pptx.js / odp.js
//                            reader plan) drawn slide by slide
//   cleanPage(html)          → the HTML the frame shows (pure, DOMParser)
//   grid(rows, max)          → { rows, cols, more } the shown part
// o: { t(k, v) Files strings ("dv.*"), lang }
// Every text goes in through textContent; the frames get srcdoc with
// a Content-Security-Policy that allows no script and no network.
// UMD: window.OrosDocView, or module.exports in Node (pure parts).
// ============================================================
(function (root) {
  "use strict";

  var ROWS_MAX = 2000, COLS_MAX = 200;
  // the frame: nothing loads from the network, nothing runs
  var CSP = "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:";

  function el(d, tag, cls, text) {
    var e = d.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // The part of a sheet the Preview shows: at most max.rows × max.cols,
  // trailing empty columns cut.
  function grid(rows, max) {
    max = max || {};
    var R = max.rows || ROWS_MAX, Cn = max.cols || COLS_MAX;
    var list = (rows || []).slice(0, R), cols = 0;
    list.forEach(function (r) {
      if (!r) return;
      for (var c = Math.min(r.length, Cn) - 1; c >= 0; c--) {
        if (r[c] !== "" && r[c] != null) { if (c + 1 > cols) cols = c + 1; break; }
      }
    });
    return { rows: list, cols: cols, more: (rows || []).length > R, wide: (rows || []).some(function (r) { return r && r.length > Cn; }) };
  }

  // ---------- an HTML file as a page ----------
  var DROP = "script,noscript,iframe,frame,frameset,object,embed,applet,base,link,form,input,button,select,textarea,portal,audio,video,source,track,meta";
  function cleanPage(html, DP) {
    var Parser = DP || root.DOMParser;
    // event handler attributes renamed inside tags before parsing (the
    // parser would report each one to this page's CSP; they never run)
    var src = String(html || "").replace(/<[a-z][^>]*>/gi, function (tag) { return tag.replace(/(\s)on([a-z]+\s*=)/gi, "$1data-off-$2"); });
    var doc = new Parser().parseFromString(src, "text/html");
    Array.prototype.slice.call(doc.querySelectorAll(DROP)).forEach(function (n) { n.parentNode.removeChild(n); });
    Array.prototype.slice.call(doc.querySelectorAll("*")).forEach(function (n) {
      Array.prototype.slice.call(n.attributes).forEach(function (a) {
        var k = a.name.toLowerCase(), v = String(a.value || "");
        if (/^on/.test(k) || k === "srcset" || k === "formaction" || k === "ping" || k === "background" || k === "poster") n.removeAttribute(a.name);
        else if ((k === "href" || k === "xlink:href") && !/^#/.test(v)) {
          // a link shows where it went, it does not go there
          if (n.tagName === "A") n.setAttribute("title", v.slice(0, 300));
          n.removeAttribute(a.name);
        } else if (k === "src" && !/^data:image\//i.test(v)) n.removeAttribute(a.name);
        else if (k === "style" && /url\s*\(|expression|@import/i.test(v)) n.removeAttribute(a.name);
      });
    });
    Array.prototype.slice.call(doc.querySelectorAll("style")).forEach(function (st) {
      // no remote fonts or pictures through CSS (the CSP refuses them too)
      st.textContent = String(st.textContent).replace(/@import[^;]*;?/gi, "").replace(/url\s*\([^)]*\)/gi, "none");
    });
    var head = doc.head || doc.documentElement;
    var m = doc.createElement("meta");
    m.setAttribute("http-equiv", "Content-Security-Policy");
    m.setAttribute("content", CSP);
    head.insertBefore(m, head.firstChild);
    return "<!DOCTYPE html>" + doc.documentElement.outerHTML;
  }

  function frame(d, host, html, o, cls) {
    var f = el(d, "iframe", "dv-frame" + (cls ? " " + cls : ""));
    // no allow-scripts, no allow-same-origin, no forms, no popups
    f.setAttribute("sandbox", "");
    f.setAttribute("referrerpolicy", "no-referrer");
    f.setAttribute("title", o.title || "");
    f.srcdoc = html;
    host.appendChild(f);
    return f;
  }

  // ---------- Word, OpenDocument, RTF ----------
  var PAPER = "html{background:#e9e7e3}body{box-sizing:border-box;max-width:820px;margin:16px auto;padding:56px 64px;background:#fff;color:#1d1b18;" +
    "font:16px/1.6 'Noto Serif',Georgia,serif;box-shadow:0 1px 4px rgba(0,0,0,.15);overflow-wrap:anywhere}" +
    "h1,h2,h3,h4{font-family:'Noto Sans',system-ui,sans-serif;line-height:1.25}table{border-collapse:collapse;max-width:100%}" +
    "td,th{border:1px solid #bbb;padding:4px 8px;vertical-align:top}img{max-width:100%;height:auto}blockquote{margin-left:1.5em;color:#555}" +
    "pre,code{font-family:ui-monospace,monospace;font-size:.9em}hr.page-break-marker,.page-break-marker{border:0;border-top:1px dashed #bbb;margin:2em 0}" +
    "mark.cmt-mark{background:#fff3b0}del.tc{color:#b3261e}ins.tc{color:#1b6e2b}.dv-notes{margin-top:3em;border-top:1px solid #ccc;font-size:.9em}" +
    "@media (max-width:600px){body{margin:0;padding:24px 18px}}";
  function word(host, payload, o) {
    var d = host.ownerDocument;
    var notes = (payload.footnotes || []).map(function (f, i) {
      return "<li>" + esc(f.text || "") + "</li>";
    }).join("");
    var html = "<!DOCTYPE html><html><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"" + CSP + "\">" +
      "<style>" + PAPER + "</style></head><body>" + (payload.html || "") +
      (notes ? "<ol class=\"dv-notes\">" + notes + "</ol>" : "") + "</body></html>";
    return frame(d, host, html, o, "dv-word");
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }

  function page(host, html, o) {
    return frame(host.ownerDocument, host, cleanPage(html), o, "dv-page");
  }

  // ---------- sheets ----------
  // book: [{ name, rows: [[text]] }]
  function sheet(host, book, o) {
    var d = host.ownerDocument, t = o.t;
    var box = el(d, "div", "dv-sheet");
    var tabs = el(d, "div", "dv-tabs");
    tabs.setAttribute("role", "tablist");
    var wrap = el(d, "div", "dv-grid");
    var note = el(d, "p", "dv-note");
    note.hidden = true;
    var cur = -1;
    function show(i) {
      if (i === cur) return;
      cur = i;
      Array.prototype.forEach.call(tabs.children, function (b, k) { b.classList.toggle("on", k === i); b.setAttribute("aria-selected", k === i ? "true" : "false"); });
      wrap.textContent = "";
      var g = grid(book[i].rows);
      if (!g.cols) { wrap.appendChild(el(d, "p", "pv-msg", t("dv.emptySheet"))); note.hidden = true; return; }
      var tb = el(d, "table", "dv-table"), th = el(d, "thead"), hr = el(d, "tr");
      hr.appendChild(el(d, "th", "dv-corner"));
      for (var c = 0; c < g.cols; c++) hr.appendChild(el(d, "th", "", colName(c)));
      th.appendChild(hr);
      tb.appendChild(th);
      var body = el(d, "tbody");
      g.rows.forEach(function (r, ri) {
        var tr = el(d, "tr");
        tr.appendChild(el(d, "th", "", String(ri + 1)));
        for (var c2 = 0; c2 < g.cols; c2++) {
          var v = r && r[c2] != null ? String(r[c2]) : "";
          var td = el(d, "td", /^-?[\d.,\s%€$£]+$/.test(v) && v.trim() ? "num" : "", v);
          tr.appendChild(td);
        }
        body.appendChild(tr);
      });
      tb.appendChild(body);
      wrap.appendChild(tb);
      note.hidden = !(g.more || g.wide);
      if (g.more || g.wide) note.textContent = t("dv.more", { rows: ROWS_MAX, cols: COLS_MAX });
    }
    book.forEach(function (s, i) {
      var b = el(d, "button", "dv-tab", s.name || String(i + 1));
      b.type = "button";
      b.setAttribute("role", "tab");
      b.addEventListener("click", function () { show(i); });
      tabs.appendChild(b);
    });
    if (book.length > 1) box.appendChild(tabs);
    box.appendChild(wrap);
    box.appendChild(note);
    host.appendChild(box);
    if (book.length) show(0);
    return box;
  }
  function colName(n) {
    var s = ""; n += 1;
    while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }

  // ---------- presentations ----------
  // plan: Slides' neutral plan (pptx.js / odp.js read); W = slide width
  // in slide units (1000 = the slide's height); pic(path) → Promise<url>
  function colourOf(c) {
    var v = c && typeof c === "object" ? c.c : c;
    return typeof v === "string" && /^#[0-9a-f]{3,8}$/i.test(v) ? v : "";
  }
  function deck(host, plan, o) {
    var d = host.ownerDocument, t = o.t, W = o.W || 1778, H = 1000;
    var box = el(d, "div", "dv-deck");
    var slides = (plan.slides || []).filter(function (s) { return s; });
    if (!slides.length) { box.appendChild(el(d, "p", "pv-msg", t("dv.noSlides"))); host.appendChild(box); return box; }
    slides.forEach(function (s, si) {
      var fig = el(d, "figure", "dv-slide-wrap");
      var cap = el(d, "figcaption", "dv-cap", t("dv.slide", { n: si + 1, of: slides.length }) + (s.hid ? " · " + t("dv.hidden") : ""));
      var sl = el(d, "div", "dv-slide");
      sl.style.aspectRatio = W + " / " + H;
      sl.style.containerType = "inline-size";
      var bg = colourOf(s.bg);
      sl.style.background = bg || "#fff";
      (s.items || []).forEach(function (it) {
        if (!it || !(it.w >= 0) || !(it.h >= 0)) return;
        var n = el(d, "div", "dv-it dv-" + (it.k || "x"));
        n.style.left = (it.x / W * 100) + "%";
        n.style.top = (it.y / H * 100) + "%";
        n.style.width = (it.w / W * 100) + "%";
        n.style.height = (it.h / H * 100) + "%";
        if (it.r) n.style.transform = "rotate(" + Number(it.r) + "deg)";
        if (typeof it.op === "number") n.style.opacity = String(Math.max(0, Math.min(1, it.op > 1 ? it.op / 100 : it.op)));
        var fill = colourOf(it.fill), st = colourOf(it.st);
        if (it.k === "shape") {
          if (fill) n.style.background = fill;
          if (st) n.style.border = Math.max(1, it.sw || 1) / W * 100 + "cqw " + (it.dash ? "dashed " : "solid ") + st;
          if (it.sh === "ellipse") n.style.borderRadius = "50%";
          else if (it.rad) n.style.borderRadius = (it.rad / W * 100) + "cqw";
        } else if (it.k === "line") {
          n.style.height = "0";
          n.style.borderTop = Math.max(1, it.sw || 1) / W * 100 + "cqw solid " + (st || "#333");
          if (it.h > 2) {
            var len = Math.sqrt(it.w * it.w + it.h * it.h), ang = Math.atan2(it.h, it.w) * 180 / Math.PI * (it.flip ? -1 : 1);
            n.style.width = (len / W * 100) + "%";
            n.style.top = ((it.y + (it.flip ? it.h : 0)) / H * 100) + "%";
            n.style.transformOrigin = "0 0";
            n.style.transform = "rotate(" + ang + "deg)";
          }
        } else if (it.k === "image" && it.media && o.pic) {
          if (it.rad) n.style.borderRadius = (it.rad / W * 100) + "cqw";
          var img = el(d, "img");
          img.alt = "";
          o.pic(it.media).then(function (u) { if (u) img.src = u; }, function () {});
          n.appendChild(img);
        } else if (it.k === "text") {
          if (fill) n.style.background = fill;
          if (st) n.style.border = Math.max(1, it.sw || 1) / W * 100 + "cqw solid " + st;
          n.style.justifyContent = it.va === "m" ? "center" : it.va === "b" ? "flex-end" : "flex-start";
          text(n, it, W);
        } else if (it.k === "table" && it.tb) {
          table(n, it.tb, W);
        }
        sl.appendChild(n);
      });
      fig.appendChild(sl);
      fig.appendChild(cap);
      if (s.n) fig.appendChild(el(d, "p", "dv-snotes", s.n));
      box.appendChild(fig);
    });
    host.appendChild(box);
    return box;

    // font sizes: run.sz is in slide units (1000 = height), so W units
    // = 100cqw of the slide
    function size(u) { return (Math.max(4, Math.min(400, Number(u) || 24)) / W * 100) + "cqw"; }
    function text(n, it, Wd) {
      var fc = colourOf(it.fc);
      (it.paras || []).forEach(function (p, pi) {
        var pe = el(d, "p", "dv-para");
        var al = p.al || it.al;
        pe.style.textAlign = al === "c" ? "center" : al === "r" ? "right" : al === "j" ? "justify" : "left";
        if (p.l) pe.style.marginLeft = (p.l * 3) + "%";
        var lead = p.cont ? "" : p.ls === "b" ? "• " : p.ls === "n" ? (pi + 1) + ". " : "";
        var r0 = (p.r || [])[0];
        if (lead) pe.appendChild(el(d, "span", "dv-bul", lead)).style.fontSize = size((r0 && r0.sz) || it.fs);
        (p.r || []).forEach(function (r) {
          var sp = el(d, "span", "", r.t || "");
          sp.style.fontSize = size(r.sz || it.fs);
          if (r.b) sp.style.fontWeight = "700";
          if (r.i) sp.style.fontStyle = "italic";
          if (r.u) sp.style.textDecoration = "underline";
          var c = colourOf(r.c) || fc;
          if (c) sp.style.color = c;
          pe.appendChild(sp);
        });
        if (!(p.r || []).length) pe.appendChild(el(d, "span", "", "\u00a0")).style.fontSize = size(it.fs);
        n.appendChild(pe);
      });
    }
    function table(n, tb, Wd) {
      var rows = tb.rows || tb.c || [];
      var tE = el(d, "table", "dv-stable");
      (Array.isArray(rows) ? rows : []).forEach(function (r) {
        var tr = el(d, "tr");
        (Array.isArray(r) ? r : []).forEach(function (c) {
          tr.appendChild(el(d, "td", "", typeof c === "string" ? c : c && c.t != null ? String(c.t) : ""));
        });
        tE.appendChild(tr);
      });
      n.appendChild(tE);
    }
  }

  var api = { word: word, page: page, sheet: sheet, deck: deck, cleanPage: cleanPage, grid: grid, CSP: CSP };
  root.OrosDocView = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
