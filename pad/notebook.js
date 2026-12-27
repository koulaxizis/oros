// ============================================================
// orOS Pad — notebook.js (Jupyter notebooks in Pad, NOTEBOOK-1)
// ------------------------------------------------------------
// A .ipynb tab shows as a notebook: code and text (Markdown) cells,
// Run cell (Shift+Enter), Run all, Stop, the results under each cell.
// The tab's text stays the notebook's JSON: every change here writes it
// back (pad/notebook-core.js serialize), so saving, conflicts, Undo in
// the text view and autosave are Pad's own. Results are saved in the
// file the way Jupyter saves them, so it opens in Jupyter too.
// Code runs only when the person runs it, in a sealed box of its own
// (pad/run.js kernel: run.html in <iframe sandbox="allow-scripts">, a
// Worker, no orOS data): JavaScript, and SQL on the open CSV tabs and
// Base tables (copies), and Python 3.14 (Pyodide 314 core, the "python"
// pack: downloaded once after the person's yes, size and SHA-256
// checked, then offline; no packages beyond the standard library).
// Everything from the file and from the box is shown with textContent;
// Markdown goes through Notes' safe renderer (notes/md.js), as in Pad's
// preview; pictures only as data: PNG/JPEG/GIF/WebP.
// Loaded by pad/app.js the first time a notebook is shown.
// ============================================================
(function (root) {
  "use strict";
  var NB = root.PadNotebookCore;

  root.PadNotebook = function (H) {
    var t = H.t, el = H.el;
    function button(label, cls, fn, aria) {
      var b = H.button(label, cls, fn);
      if (aria) { b.setAttribute("aria-label", aria); b.title = aria; }
      return b;
    }

    // mount(box, tab) → { refresh(text), destroy() }
    function mount(box, tab) {
      var nb = null, lang = "javascript", count = 0, kern = null, kernP = null, writeT = 0, running = false, stopAll = false;
      var cellsBox = null, statusEl = null, runAllBtn = null, stopBtn = null;

      function write() {
        clearTimeout(writeT);
        writeT = setTimeout(function () { H.setText(tab, NB.serialize(nb)); }, 250);
      }
      function writeNow() { clearTimeout(writeT); H.setText(tab, NB.serialize(nb)); }
      function canRun() { return lang === "javascript" || lang === "sql" || (lang === "python" && !!H.pyState); }
      // Python's pack (about 13.5 MB) comes once, after a yes; then the
      // cells run with no internet. null = the person said no.
      function pyFirst() {
        return H.pyState().then(function (st) {
          if (st.have) return { go: true, total: 0 };
          return H.ask(t("nb.pyGet"), t("nb.pyGetText", { mb: (st.missing / 1e6).toLocaleString(root.document.documentElement.lang || undefined, { maximumFractionDigits: 1 }) }), [{ label: t("nb.pyGetBtn"), value: "go", pri: true }])
            .then(function (v) { return { go: v === "go", total: st.missing }; });
        }, function () { return { go: true, total: 0 }; });
      }
      function kernel() {
        if (kern) return Promise.resolve(kern);
        if (!kernP) {
          kernP = (lang === "python" ? pyFirst() : Promise.resolve({ go: true, total: 0 })).then(function (a) {
            if (!a.go) return null;
            var got = 0;
            return H.kernel(lang, {
              onBytes: function (n) {
                got += n;
                if (a.total) setStatus(t("nb.pyDl", { p: Math.min(100, Math.round(100 * got / a.total)) }));
              }
            }).then(function (k) { kern = k; return k; });
          });
          kernP.then(function () { kernP = null; }, function () { kernP = null; });
        }
        return kernP;
      }
      function setStatus(s) { if (statusEl) statusEl.textContent = s; }

      function draw(text) {
        var r = NB.parse(text);
        box.textContent = "";
        if (!r.ok) {
          var p = el("div", "nb-bad");
          p.appendChild(el("p", "", t("nb.bad." + r.why)));
          p.appendChild(button(t("nb.asText"), "chip", function () { H.asText(tab); }));
          box.appendChild(p);
          nb = null;
          return;
        }
        nb = r.nb;
        lang = r.lang;
        var bar = el("div", "nb-bar");
        bar.appendChild(el("span", "nb-lang", t("nb.lang." + lang)));
        runAllBtn = button(t("nb.runAll"), "chip pri", runAll);
        runAllBtn.disabled = !canRun();
        bar.appendChild(runAllBtn);
        stopBtn = button(t("nb.stop"), "chip", stop);
        stopBtn.disabled = true;
        bar.appendChild(stopBtn);
        bar.appendChild(button(t("nb.clear"), "chip", clearAll));
        bar.appendChild(button(t("nb.addCode"), "chip", function () { addCell(nb.cells.length, "code"); }));
        bar.appendChild(button(t("nb.addText"), "chip", function () { addCell(nb.cells.length, "markdown"); }));
        box.appendChild(bar);
        var note = el("p", "nb-note", t(lang === "sql" ? "nb.noteSql" : lang === "python" ? "nb.notePy" : "nb.noteJs"));
        box.appendChild(note);
        statusEl = el("p", "nb-status");
        statusEl.setAttribute("role", "status");
        box.appendChild(statusEl);
        cellsBox = el("div", "nb-cells");
        box.appendChild(cellsBox);
        nb.cells.forEach(function (c, i) { cellsBox.appendChild(cellView(c, i)); });
        if (!nb.cells.length) cellsBox.appendChild(el("p", "nb-note", t("nb.empty")));
      }

      function grow(ta) { ta.style.height = "auto"; ta.style.height = Math.min(4000, ta.scrollHeight + 2) + "px"; }

      function cellView(c, i) {
        var code = c.cell_type === "code";
        var wrap = el("section", "nb-cell " + (code ? "nb-code" : c.cell_type === "markdown" ? "nb-text" : "nb-raw"));
        wrap.__cell = c;
        var head = el("div", "nb-head");
        head.appendChild(el("span", "nb-n", code ? "[" + (c.execution_count == null ? " " : c.execution_count) + "]" : ""));
        var acts = el("span", "nb-acts");
        if (code) {
          var rb = button(t("nb.run"), "chip sm", function () { runCell(wrap); });
          rb.disabled = !canRun();
          acts.appendChild(rb);
        }
        if (c.cell_type === "markdown") acts.appendChild(button(t("nb.edit"), "chip sm", function () { editText(wrap, true); }));
        acts.appendChild(button("↑", "chip sm", function () { move(wrap, -1); }, t("nb.up")));
        acts.appendChild(button("↓", "chip sm", function () { move(wrap, 1); }, t("nb.down")));
        acts.appendChild(button(t("nb.addCodeSh"), "chip sm", function () { addCell(indexOf(wrap) + 1, "code"); }, t("nb.addCode")));
        acts.appendChild(button(t("nb.addTextSh"), "chip sm", function () { addCell(indexOf(wrap) + 1, "markdown"); }, t("nb.addText")));
        acts.appendChild(button("✕", "chip sm", function () { remove(wrap); }, t("nb.del")));
        head.appendChild(acts);
        wrap.appendChild(head);
        if (c.cell_type === "markdown") {
          var md = el("div", "nb-md md-pv");
          md.tabIndex = 0;
          md.addEventListener("dblclick", function () { editText(wrap, true); });
          md.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); editText(wrap, true); } });
          wrap.appendChild(md);
          renderMd(wrap);
        } else {
          wrap.appendChild(srcArea(wrap, c));
        }
        if (code) {
          var out = el("div", "nb-out");
          out.setAttribute("role", "log");
          wrap.appendChild(out);
          paintOut(wrap);
        }
        return wrap;
      }

      function srcArea(wrap, c) {
        var ta = el("textarea", "nb-src");
        ta.spellcheck = c.cell_type === "markdown";
        ta.setAttribute("autocapitalize", "off");
        ta.setAttribute("autocomplete", "off");
        ta.setAttribute("aria-label", t(c.cell_type === "code" ? "nb.codeCell" : "nb.textCell"));
        ta.value = NB.source(c);
        ta.addEventListener("input", function () { NB.setSource(c, ta.value); grow(ta); write(); });
        ta.addEventListener("keydown", function (e) {
          if (e.key === "Enter" && (e.shiftKey || e.ctrlKey || e.metaKey) && !e.isComposing) {
            e.preventDefault();
            if (c.cell_type === "markdown") { editText(wrap, false); focusNext(wrap, e.shiftKey); return; }
            runCell(wrap).then(function () { if (e.shiftKey) focusNext(wrap, true); });
          } else if (e.key === "Tab" && !e.shiftKey && !e.ctrlKey && !e.altKey && c.cell_type === "code") {
            e.preventDefault();
            var a = ta.selectionStart, b = ta.selectionEnd;
            ta.setRangeText("  ", a, b, "end");
            ta.dispatchEvent(new Event("input"));
          }
        });
        setTimeout(function () { grow(ta); }, 0);
        return ta;
      }

      function editText(wrap, on) {
        var c = wrap.__cell, md = wrap.querySelector(".nb-md"), ta = wrap.querySelector(".nb-src");
        if (on) {
          if (ta) { ta.focus(); return; }
          ta = srcArea(wrap, c);
          md.hidden = true;
          wrap.insertBefore(ta, md);
          ta.focus();
        } else if (ta) {
          ta.remove();
          md.hidden = false;
          renderMd(wrap);
        }
      }
      // The one place a notebook writes HTML: notes/md.js render escapes
      // everything and builds only allow-listed tags; wiki links stay inert.
      function mdInto(node, text) {
        H.md().then(function (MD) {
          if (!MD || typeof MD.render !== "function") { node.textContent = text; return; }
          node.innerHTML = MD.render(String(text).slice(0, 500000), { wiki: function () { return ""; } });
        });
      }
      function renderMd(wrap) {
        var md = wrap.querySelector(".nb-md"), src = NB.source(wrap.__cell);
        if (!src.trim()) { md.textContent = ""; md.appendChild(el("span", "nb-ph", t("nb.textPh"))); return; }
        mdInto(md, src);
      }

      function paintOut(wrap) {
        var out = wrap.querySelector(".nb-out");
        if (!out) return;
        out.textContent = "";
        NB.parts(wrap.__cell.outputs).forEach(function (p) {
          if (p.kind === "text" || p.kind === "err") out.appendChild(el("pre", "nb-o" + (p.kind === "err" ? " err" : ""), p.text));
          else if (p.kind === "image") {
            var im = el("img", "nb-img");
            im.alt = t("nb.pic");
            im.src = p.src;   // data: PNG/JPEG/GIF/WebP only (notebook-core.js)
            out.appendChild(im);
          } else if (p.kind === "md") {
            var d = el("div", "nb-o md-pv");
            out.appendChild(d);
            mdInto(d, p.text);
          } else if (p.kind === "table") {
            var sc = el("div", "nb-tbl"), tbl = el("table", ""), tr = el("tr", "");
            p.cols.forEach(function (c) { tr.appendChild(el("th", "", c)); });
            tbl.appendChild(tr);
            p.rows.forEach(function (r) {
              var row = el("tr", "");
              (Array.isArray(r) ? r : []).forEach(function (v) { row.appendChild(el("td", v === null ? "null" : "", v === null ? "NULL" : String(v))); });
              tbl.appendChild(row);
            });
            sc.appendChild(tbl);
            out.appendChild(sc);
            if (p.total > p.rows.length) out.appendChild(el("p", "nb-note", t("nb.rows", { n: p.rows.length, k: p.total })));
          } else if (p.kind === "note") out.appendChild(el("p", "nb-note", t("nb.notShown", { what: p.what })));
        });
      }

      function indexOf(wrap) { return [].indexOf.call(cellsBox.children, wrap); }
      function focusNext(wrap, make) {
        var n = wrap.nextElementSibling;
        if (!n && make) { addCell(indexOf(wrap) + 1, "code"); return; }
        if (n) { var ta = n.querySelector(".nb-src") || n.querySelector(".nb-md"); if (ta) ta.focus(); }
      }
      function addCell(at, type) {
        if (nb.cells.length >= NB.MAX_CELLS) { H.toast(t("nb.max")); return; }
        var c = type === "code" ? NB.codeCell("") : NB.textCell("");
        nb.cells.splice(at, 0, c);
        var ph = cellsBox.querySelector("p.nb-note");
        if (ph) ph.remove();
        var v = cellView(c, at);
        cellsBox.insertBefore(v, cellsBox.children[at] || null);
        writeNow();
        if (type === "markdown") editText(v, true);
        else v.querySelector(".nb-src").focus();
      }
      function remove(wrap) {
        var i = indexOf(wrap);
        if (i < 0) return;
        nb.cells.splice(i, 1);
        wrap.remove();
        writeNow();
        H.toast(t("nb.deleted"));
      }
      function move(wrap, d) {
        var i = indexOf(wrap), j = i + d;
        if (i < 0 || j < 0 || j >= nb.cells.length) return;
        var c = nb.cells.splice(i, 1)[0];
        nb.cells.splice(j, 0, c);
        if (d < 0) cellsBox.insertBefore(wrap, cellsBox.children[j]);
        else cellsBox.insertBefore(wrap, cellsBox.children[j].nextSibling);
        writeNow();
      }

      function runCell(wrap) {
        var c = wrap.__cell;
        if (c.cell_type !== "code" || !canRun()) return Promise.resolve(false);
        if (running && !wrap.__all) { H.toast(t("nb.busy")); return Promise.resolve(false); }
        var src = NB.source(c);
        var out = wrap.querySelector(".nb-out");
        if (!src.trim()) { c.outputs = []; c.execution_count = null; paintOut(wrap); write(); return Promise.resolve(true); }
        running = true;
        stopBtn.disabled = false;
        wrap.classList.add("nb-busy");
        wrap.querySelector(".nb-n").textContent = "[*]";
        out.textContent = "";
        setStatus(t("nb.running"));
        return kernel().then(function (k) {
          if (!k) return { cancelled: true, msgs: [] };
          return k.run(src, function (m) {
            // live lines while it runs; the cell's outputs are set at the end
            if (m.k === "out") out.appendChild(el("pre", "nb-o" + (m.lvl === "error" ? " err" : ""), String(m.text == null ? "" : m.text)));
          });
        }).then(function (res) {
          wrap.classList.remove("nb-busy");
          if (!wrap.__all) { running = false; stopBtn.disabled = true; }
          if (res.cancelled) { running = false; stopBtn.disabled = true; setStatus(""); wrap.querySelector(".nb-n").textContent = "[ ]"; return false; }
          if (res.fail) { setStatus(t("nb.fail", { why: res.fail })); wrap.querySelector(".nb-n").textContent = "[ ]"; return false; }
          count++;
          c.execution_count = res.stopped ? null : count;
          c.outputs = NB.toOutputs(res.msgs, c.execution_count);
          if (res.stopped) c.outputs.push({ output_type: "error", ename: "Stopped", evalue: "", traceback: [t("nb.stopped")] });
          wrap.querySelector(".nb-n").textContent = "[" + (c.execution_count == null ? " " : c.execution_count) + "]";
          paintOut(wrap);
          write();
          setStatus(res.stopped ? t("nb.stopped") : t("nb.ms", { ms: res.ms || 0 }));
          return !res.stopped && !c.outputs.some(function (o) { return o.output_type === "error"; });
        });
      }
      function runAll() {
        if (running || !canRun()) return;
        var list = [].slice.call(cellsBox.querySelectorAll(".nb-cell.nb-code"));
        running = true; stopAll = false;
        stopBtn.disabled = false;
        runAllBtn.disabled = true;
        var i = 0;
        (function next() {
          if (stopAll || i >= list.length) {
            running = false; stopBtn.disabled = true; runAllBtn.disabled = false;
            list.forEach(function (w) { w.__all = false; });
            return;
          }
          var w = list[i++];
          w.__all = true;
          runCell(w).then(function (ok) { w.__all = false; if (ok === false) stopAll = true; next(); });
        })();
      }
      function stop() { stopAll = true; if (kern) kern.stop(); }
      function clearAll() {
        nb.cells.forEach(function (c) { if (c.cell_type === "code") { c.outputs = []; c.execution_count = null; } });
        [].forEach.call(cellsBox.querySelectorAll(".nb-cell.nb-code"), function (w) { w.querySelector(".nb-n").textContent = "[ ]"; paintOut(w); });
        writeNow();
      }

      draw(H.getText(tab));
      return {
        refresh: function (text) { if (!nb || NB.serialize(nb) !== text) draw(text); },
        flush: function () { if (writeT && nb) writeNow(); },
        destroy: function () { if (writeT && nb) writeNow(); if (kern) kern.close(); kern = null; box.textContent = ""; }
      };
    }
    return { mount: mount };
  };
})(typeof window !== "undefined" ? window : this);
