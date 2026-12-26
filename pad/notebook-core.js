// ============================================================
// orOS Pad — notebook-core.js (Jupyter notebooks, NOTEBOOK-1)
// ------------------------------------------------------------
// Pure helpers for .ipynb files (nbformat 4), tested in Node:
//   parse(text)       → { ok, nb, lang } or { ok: false, why }
//   serialize(nb)     → the file's text (Jupyter's own layout: one
//                       space indent, sorted as written, newline at end)
//   cells / sources   → a cell's source as one string (the file may hold
//                       a list of lines), written back as Jupyter does
//   outputs           → what Pad's sealed Run box answered, as nbformat
//                       outputs (stream, execute_result, error), and the
//                       other way round, as parts to show
//   blank(lang)       → a new notebook
// Every field the file has and Pad does not know is kept as it was.
// Nothing here runs code or builds HTML: outputs become plain parts
// (text, an image as a data: URL of PNG/JPEG/GIF/WebP only, a table),
// shown by notebook.js with textContent. text/html and JavaScript
// outputs are never shown as such: their text/plain is, when there.
// ============================================================
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PadNotebookCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var MAX_CELLS = 2000;
  var MAX_OUT_TEXT = 200000;
  var IMG = { "image/png": 1, "image/jpeg": 1, "image/gif": 1, "image/webp": 1 };
  var LANGS = { javascript: "javascript", js: "javascript", node: "javascript", typescript: "javascript",
    sql: "sql", sqlite: "sql", python: "python", python3: "python", py: "python" };

  function joinSrc(s) {
    if (Array.isArray(s)) return s.map(function (x) { return typeof x === "string" ? x : ""; }).join("");
    return typeof s === "string" ? s : "";
  }
  // Jupyter writes a source as a list of lines, each but the last with its "\n".
  function splitSrc(s) {
    s = String(s || "");
    if (!s) return [];
    var out = [], i = 0, j;
    while ((j = s.indexOf("\n", i)) !== -1) { out.push(s.slice(i, j + 1)); i = j + 1; }
    if (i < s.length) out.push(s.slice(i));
    return out;
  }

  function langOf(nb) {
    var md = nb && nb.metadata || {};
    var c = [md.kernelspec && md.kernelspec.language, md.language_info && md.language_info.name, md.kernelspec && md.kernelspec.name];
    for (var i = 0; i < c.length; i++) {
      var k = typeof c[i] === "string" ? c[i].toLowerCase().replace(/[^a-z0-9]/g, "") : "";
      if (LANGS[k]) return LANGS[k];
    }
    return "python";   // Jupyter's default when a notebook does not say
  }

  function parse(text) {
    var nb;
    try { nb = JSON.parse(String(text || "")); } catch (e) { return { ok: false, why: "json" }; }
    if (!nb || typeof nb !== "object" || Array.isArray(nb) || !Array.isArray(nb.cells)) return { ok: false, why: "cells" };
    if (typeof nb.nbformat === "number" && nb.nbformat < 4) return { ok: false, why: "old" };
    if (nb.cells.length > MAX_CELLS) return { ok: false, why: "big" };
    for (var i = 0; i < nb.cells.length; i++) {
      var c = nb.cells[i];
      if (!c || typeof c !== "object" || typeof c.cell_type !== "string") return { ok: false, why: "cells" };
    }
    return { ok: true, nb: nb, lang: langOf(nb) };
  }

  function serialize(nb) { return JSON.stringify(nb, null, 1) + "\n"; }

  function blank(lang) {
    var L = lang === "sql" ? { ks: { name: "sql", display_name: "SQL (orOS Pad)", language: "sql" }, li: { name: "sql" } }
      : lang === "python" ? { ks: { name: "python3", display_name: "Python 3", language: "python" }, li: { name: "python" } }
      : { ks: { name: "javascript", display_name: "JavaScript (orOS Pad)", language: "javascript" }, li: { name: "javascript" } };
    return { cells: [codeCell("")], metadata: { kernelspec: L.ks, language_info: L.li }, nbformat: 4, nbformat_minor: 5 };
  }

  var idN = 0;
  function newId() {
    idN = (idN + 1) % 1e6;
    return (Date.now().toString(36) + idN.toString(36) + Math.random().toString(36).slice(2, 6)).slice(-12);
  }
  function codeCell(src) { return { cell_type: "code", execution_count: null, id: newId(), metadata: {}, outputs: [], source: splitSrc(src) }; }
  function textCell(src) { return { cell_type: "markdown", id: newId(), metadata: {}, source: splitSrc(src) }; }

  function setSource(cell, src) { cell.source = splitSrc(src); }
  function source(cell) { return joinSrc(cell && cell.source); }

  // What the Run box answered (pad/runner.js messages) → nbformat outputs.
  function toOutputs(msgs, count) {
    var out = [], stream = null;
    function push(name, text) {
      if (stream && stream.name === name) { stream._t += text; return; }
      stream = { output_type: "stream", name: name, _t: text };
      out.push(stream);
    }
    (msgs || []).forEach(function (m) {
      if (!m || typeof m !== "object") return;
      if (m.k === "out") {
        var text = String(m.text == null ? "" : m.text);
        if (m.lvl === "result") { stream = null; out.push({ output_type: "execute_result", execution_count: count, data: { "text/plain": splitSrc(text) }, metadata: {} }); }
        else if (m.lvl === "error") {
          stream = null;
          var first = text.split("\n")[0], at = first.indexOf(":");
          out.push({ output_type: "error", ename: at > 0 ? first.slice(0, at).replace(/^Uncaught (\(in promise\) )?/, "") : "Error",
            evalue: at > 0 ? first.slice(at + 1).trim() : first, traceback: text.split("\n") });
        } else push(m.lvl === "warn" ? "stderr" : "stdout", text + "\n");
      } else if (m.k === "table" && Array.isArray(m.cols) && Array.isArray(m.rows)) {
        stream = null;
        var plain = [m.cols.join("\t")].concat(m.rows.map(function (r) { return (Array.isArray(r) ? r : []).map(function (v) { return v === null ? "NULL" : String(v); }).join("\t"); })).join("\n");
        out.push({ output_type: "execute_result", execution_count: count,
          data: { "text/plain": splitSrc(plain), "application/vnd.oros.table+json": { cols: m.cols.map(String), rows: m.rows, total: Number(m.total) || m.rows.length } }, metadata: {} });
      } else if (m.k === "clear") { out = []; stream = null; }
    });
    out.forEach(function (o) { if (o._t !== undefined) { o.text = splitSrc(o._t); delete o._t; } });
    return out;
  }

  function clip(s) { s = String(s); return s.length > MAX_OUT_TEXT ? s.slice(0, MAX_OUT_TEXT) + "\n…" : s; }
  function b64ok(s) { return typeof s === "string" && /^[A-Za-z0-9+/=\s]+$/.test(s) && s.length < 20000000; }

  // nbformat outputs → parts to show: {kind: "text"|"err"|"image"|"table", …}.
  function parts(outputs) {
    var res = [];
    (Array.isArray(outputs) ? outputs : []).forEach(function (o) {
      if (!o || typeof o !== "object") return;
      if (o.output_type === "stream") res.push({ kind: o.name === "stderr" ? "err" : "text", text: clip(joinSrc(o.text)) });
      else if (o.output_type === "error") {
        var tb = Array.isArray(o.traceback) ? o.traceback.join("\n") : "";
        // Jupyter tracebacks carry terminal colours: ESC [ … m
        tb = tb.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");
        res.push({ kind: "err", text: clip(tb || ((o.ename || "Error") + ": " + (o.evalue || ""))) });
      } else if (o.output_type === "execute_result" || o.output_type === "display_data") {
        var d = o.data && typeof o.data === "object" ? o.data : {};
        var tbl = d["application/vnd.oros.table+json"];
        if (tbl && Array.isArray(tbl.cols) && Array.isArray(tbl.rows)) { res.push({ kind: "table", cols: tbl.cols.map(String), rows: tbl.rows.slice(0, 2000), total: Number(tbl.total) || tbl.rows.length }); return; }
        var img = Object.keys(IMG).filter(function (k) { return b64ok(joinSrc(d[k])); })[0];
        if (img) { res.push({ kind: "image", src: "data:" + img + ";base64," + joinSrc(d[img]).replace(/\s+/g, "") }); return; }
        if (d["text/plain"] !== undefined) { res.push({ kind: "text", text: clip(joinSrc(d["text/plain"])) }); return; }
        if (d["text/markdown"] !== undefined) { res.push({ kind: "md", text: clip(joinSrc(d["text/markdown"])) }); return; }
        if (Object.keys(d).length) res.push({ kind: "note", what: Object.keys(d)[0] });
      }
    });
    return res;
  }

  return { parse: parse, serialize: serialize, blank: blank, langOf: langOf, codeCell: codeCell, textCell: textCell,
    source: source, setSource: setSource, splitSrc: splitSrc, joinSrc: joinSrc, toOutputs: toOutputs, parts: parts, MAX_CELLS: MAX_CELLS };
});
