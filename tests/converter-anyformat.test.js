// CONV-1 (ΑΥΤ-3): the Converter turns any document into another format
// with Pandoc (WebAssembly from koulaxizis/oros-tools, kept as a pack).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const A = require("../converter/anyformat.js");

// Pandoc 3.14's own lists (query input-formats / output-formats).
const READERS = "asciidoc biblatex bibtex commonmark csv djot docbook docx epub fb2 fodt gfm html ipynb jats latex man markdown mediawiki odt opml org pptx ris rst rtf textile tsv typst xlsx".split(" ");
const WRITERS = "asciidoc djot docx epub3 fb2 html5 ipynb latex markdown mediawiki odt opml org plain pptx rst rtf typst".split(" ");

test("every extension maps to a real Pandoc reader or writer", () => {
  for (const [ext, r] of Object.entries(A.READ)) { assert.match(ext, /^\.[a-z0-9]+$/); assert.ok(READERS.includes(r), ext + " → " + r); }
  for (const [ext, w] of Object.entries(A.WRITE)) { assert.match(ext, /^\.[a-z0-9]+$/); assert.ok(WRITERS.includes(w[0]), ext + " → " + w[0]); assert.ok(w[1]); }
});

test("plan: a known type to another format; nothing for unknown or same", () => {
  assert.deepEqual(A.plan("Βιβλίο.md", ".docx"), { from: "markdown", to: "docx", inExt: "md", outExt: "docx", mime: A.WRITE[".docx"][1] });
  assert.equal(A.plan("a.docx", ".docx"), null);
  assert.equal(A.plan("a.exe", ".docx"), null);
  assert.equal(A.plan("a.md", ".exe"), null);
  assert.equal(A.plan("noext", ".md"), null);
  assert.equal(A.plan("a.DOCX", ".odt").from, "docx");
});

test("every format has its name in English, Greek and German", () => {
  const src = read("converter/converter.js");
  let de = null;
  new Function("orosPack", read("i18n/de/converter.js"))((c, a, t) => { de = t; });
  for (const ext of Object.keys(A.WRITE)) {
    const k = "fmt.n." + ext.slice(1);
    assert.equal((src.match(new RegExp('"' + k.replace(/\./g, "\\.") + '"', "g")) || []).length, 2, k + " in en and el");
    assert.ok(de[k], "de " + k);
  }
  ["fmt.title", "fmt.oros", "fmt.oros.hint", "fmt.other.hint", "out.titleAny"].forEach((k) => assert.ok(de[k], "de " + k));
});

test("the page loads anyformat.js before converter.js; the worker downloads and runs nothing itself", () => {
  const html = read("converter/index.html");
  assert.ok(html.indexOf("anyformat.js") > 0 && html.indexOf("anyformat.js") < html.indexOf("converter.js?"));
  const w = read("vendor/pandoc/pandoc-worker.js");
  assert.ok(!/\bfetch\(|\beval\(|new Function|importScripts/.test(w));
  assert.match(read("vendor/pandoc/LICENSE"), /MIT/);
  const src = read("converter/anyformat.js");
  assert.match(src, /sandbox|Pandoc's sandbox/);
  assert.match(read("vendor/pandoc/pandoc-worker.js"), /sandbox:!0|sandbox: ?true/);
});

test("Pandoc comes from the convert pack: oros-tools, size and SHA-256 named", () => {
  const D = JSON.parse(read("packs.json"));
  const p = D.packs.find((x) => x.id === "convert");
  assert.ok(p && p.hosted.length === 1);
  assert.equal(D.mirrors.tools, "https://koulaxizis.github.io/oros-tools/");
  assert.match(p.hosted[0].p, /^pandoc\/3\.14\/pandoc\.wasm$/);
  assert.match(p.hosted[0].sha, /^[0-9a-f]{64}$/);
  assert.ok(p.hosted[0].size > 50e6 && p.hosted[0].size < 100e6, "one GitHub Pages file (< 100 MB)");
  assert.match(read("sw.js"), /oros-\(models\(-vision\|-large\)\?\|tools\)/);
});

test("the format choice is kept on this device only", () => {
  const C = require("../converter/core.js");
  assert.deepEqual(C.readPrefs({ out: "each", fmt: ".docx" }), { out: "each", fmt: ".docx" });
  assert.equal(C.readPrefs({ fmt: "<script>" }).fmt, "oros");
  assert.equal(C.readPrefs(null).fmt, "oros");
});
