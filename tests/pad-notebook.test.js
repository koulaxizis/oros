// orOS Pad: Jupyter notebooks (NOTEBOOK-1, pad/notebook-core.js).
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const NB = require("../pad/notebook-core.js");

// As Jupyter 7 writes one: lists of lines, ANSI colours in tracebacks,
// a PNG from matplotlib, HTML with a text/plain beside it, unknown fields.
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const FILE = JSON.stringify({
  cells: [
    { cell_type: "markdown", id: "a1", metadata: {}, source: ["# Title\n", "Some *text*"] },
    { cell_type: "code", execution_count: 3, id: "a2", metadata: { tags: ["x"] }, outputs: [
      { name: "stdout", output_type: "stream", text: ["hello\n", "world\n"] },
      { data: { "image/png": PNG + "\n", "text/plain": ["<Figure size 640x480>"] }, metadata: {}, output_type: "display_data" },
      { data: { "text/html": ["<b onclick=x>t</b>"], "text/plain": ["   a\n0  1"] }, execution_count: 3, metadata: {}, output_type: "execute_result" },
      { ename: "ZeroDivisionError", evalue: "division by zero", output_type: "error", traceback: ["\u001b[0;31m---\u001b[0m", "ZeroDivisionError: division by zero"] }
    ], source: "import math\nprint('hello')" },
    { cell_type: "raw", id: "a3", metadata: {}, source: [] }
  ],
  metadata: { kernelspec: { display_name: "Python 3 (ipykernel)", language: "python", name: "python3" }, language_info: { name: "python", version: "3.12.1" }, custom: { keep: 1 } },
  nbformat: 4, nbformat_minor: 5
}, null, 1) + "\n";

test("NOTEBOOK-1 reads a Jupyter notebook and writes it back unchanged", () => {
  const r = NB.parse(FILE);
  assert.equal(r.ok, true);
  assert.equal(r.lang, "python");
  assert.equal(NB.source(r.nb.cells[0]), "# Title\nSome *text*");
  assert.equal(NB.source(r.nb.cells[1]), "import math\nprint('hello')");
  assert.equal(NB.serialize(r.nb), FILE, "every field kept, Jupyter's layout");
  NB.setSource(r.nb.cells[1], "a\nb\n");
  assert.deepEqual(r.nb.cells[1].source, ["a\n", "b\n"]);
  assert.deepEqual(NB.splitSrc(""), []);
});

test("NOTEBOOK-1 refuses what is no notebook, and finds the language", () => {
  assert.deepEqual(NB.parse("{"), { ok: false, why: "json" });
  assert.deepEqual(NB.parse("[]"), { ok: false, why: "cells" });
  assert.deepEqual(NB.parse('{"cells":[{"x":1}]}'), { ok: false, why: "cells" });
  assert.deepEqual(NB.parse('{"cells":[],"nbformat":3}'), { ok: false, why: "old" });
  assert.equal(NB.parse('{"cells":[],"metadata":{"kernelspec":{"name":"deno","language":"typescript"}}}').lang, "javascript");
  assert.equal(NB.parse('{"cells":[],"metadata":{"language_info":{"name":"SQLite"}}}').lang, "sql");
  assert.equal(NB.parse('{"cells":[]}').lang, "python");
  for (const l of ["javascript", "sql", "python"]) {
    const b = NB.blank(l), again = NB.parse(NB.serialize(b));
    assert.equal(again.ok, true);
    assert.equal(again.lang, l);
    assert.equal(b.cells[0].cell_type, "code");
    assert.match(b.cells[0].id, /^[a-z0-9]{1,12}$/);
  }
});

test("NOTEBOOK-1 shows outputs as plain parts, never HTML", () => {
  const parts = NB.parts(NB.parse(FILE).nb.cells[1].outputs);
  assert.deepEqual(parts.map((p) => p.kind), ["text", "image", "text", "err"]);
  assert.equal(parts[0].text, "hello\nworld\n");
  assert.equal(parts[1].src, "data:image/png;base64," + PNG);
  assert.equal(parts[2].text, "   a\n0  1", "text/plain beside the HTML, never the HTML");
  assert.equal(parts[3].text, "---\nZeroDivisionError: division by zero", "terminal colours dropped");
  // a picture that is not base64, a script type, HTML alone
  const odd = NB.parts([
    { output_type: "display_data", data: { "image/png": "javascript:alert(1)" } },
    { output_type: "display_data", data: { "image/svg+xml": "<svg onload=x>" } },
    { output_type: "display_data", data: { "application/javascript": "alert(1)" } }
  ]);
  assert.deepEqual(odd.map((p) => p.kind + ":" + p.what), ["note:image/png", "note:image/svg+xml", "note:application/javascript"]);
});

test("NOTEBOOK-1 turns what the Run box said into nbformat outputs", () => {
  const out = NB.toOutputs([
    { k: "out", lvl: "log", text: "a" }, { k: "out", lvl: "log", text: "b" },
    { k: "out", lvl: "warn", text: "careful" },
    { k: "out", lvl: "result", text: "42" },
    { k: "table", cols: ["n", "x"], rows: [[1, null], [2, "y"]], total: 2 },
    { k: "out", lvl: "error", text: "TypeError: x is not a function\n    at line 3" }
  ], 7);
  assert.deepEqual(out[0], { output_type: "stream", name: "stdout", text: ["a\n", "b\n"] });
  assert.deepEqual(out[1], { output_type: "stream", name: "stderr", text: ["careful\n"] });
  assert.deepEqual(out[2], { output_type: "execute_result", execution_count: 7, data: { "text/plain": ["42"] }, metadata: {} });
  assert.deepEqual(out[3].data["text/plain"], ["n\tx\n", "1\tNULL\n", "2\ty"]);
  assert.deepEqual(NB.parts([out[3]])[0], { kind: "table", cols: ["n", "x"], rows: [[1, null], [2, "y"]], total: 2 });
  assert.equal(out[4].output_type, "error");
  assert.equal(out[4].ename, "TypeError");
  assert.equal(out[4].evalue, "x is not a function");
  assert.deepEqual(NB.toOutputs([{ k: "out", lvl: "log", text: "x" }, { k: "clear" }, { k: "out", lvl: "log", text: "y" }], 1),
    [{ output_type: "stream", name: "stdout", text: ["y\n"] }]);
});

test("NOTEBOOK-1 Pad opens .ipynb as a notebook, in EN and EL", () => {
  const app = fs.readFileSync(path.join(__dirname, "../pad/app.js"), "utf8");
  const nbjs = fs.readFileSync(path.join(__dirname, "../pad/notebook.js"), "utf8");
  const keys = new Set([...nbjs.matchAll(/t\("(nb\.[a-zA-Z.]+)"/g)].map((m) => m[1]));
  for (const l of ["javascript", "sql", "python"]) keys.add("nb.lang." + l);
  for (const b of ["json", "cells", "old", "big"]) keys.add("nb.bad." + b);
  keys.delete("nb.bad."); keys.delete("nb.lang.");
  for (const k of keys) assert.equal(app.split('"' + k + '": ').length - 1, 2, k);
  assert.match(fs.readFileSync(path.join(__dirname, "../pad/core.js"), "utf8"), /ipynb: "json"/);
  assert.doesNotMatch(nbjs, /\.innerHTML = (?!MD\.render)/, "HTML only from notes/md.js");
});

test("the Python pack is Pyodide's five core files from oros-tools, checked by size and SHA-256", () => {
  const d = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "..", "packs.json"), "utf8"));
  const p = d.packs.find((x) => x.id === "python");
  assert.ok(p, "python pack");
  assert.deepStrictEqual(p.apps, ["pad"]);
  const names = p.hosted.map((h) => h.p.split("/").pop()).sort();
  assert.deepStrictEqual(names, ["pyodide-lock.json", "pyodide.asm.mjs", "pyodide.asm.wasm", "pyodide.js", "python_stdlib.zip"]);
  p.hosted.forEach((h) => {
    assert.strictEqual(h.m, "tools");
    assert.match(h.p, /^pyodide\/314\.0\.8\//);
    assert.match(h.sha, /^[0-9a-f]{64}$/);
    assert.ok(h.size > 0);
  });
  // the box takes Python, and serves Pyodide only from memory
  const src = require("fs").readFileSync(require("path").join(__dirname, "..", "pad", "runner.js"), "utf8");
  assert.match(src, /m\.lang === "python"/);
  assert.match(src, /https:\/\/pyodide\.invalid\//);
  assert.doesNotMatch(src, /cdn\.jsdelivr/);
});
