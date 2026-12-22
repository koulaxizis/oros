// Layout typography base, wave T5 (inbox chat-20261212-2 source 6: the
// Standard Ebooks manual of style): the reflowable EPUB says what each
// page is (front matter / body matter, a chapter that opens with a
// heading is one <section epub:type="chapter">), a scene break is an
// <hr/> showing its marks, no indent right after a heading or a scene
// break; the on-device check warns about the manual's common points
// (pages that do not say what they are, empty paragraphs for space,
// straight quotes, three full stops, landmarks without bodymatter).
// Run: node --test tests/layout-epub-se.test.js
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const B = require("./layout-ebooks.js");
const M = require(path.join(ROOT, "designkit/model.js"));
const C = require(path.join(ROOT, "layout/epubcheck.js"));
const Z = require(path.join(ROOT, "atelier/zip.js"));
const td = (b) => new TextDecoder().decode(b);
async function files(bytes) {
  const z = Z.open(bytes), out = [];
  for (const n of z.names) out.push({ name: n, data: await z.bytes(n) });
  return out;
}
const text = (fl, n) => td(fl.find((x) => x.name === n).data);

function withBreak() {
  const d = B.novel();
  const st = d.stories.find((s) => s.id === "st-c2");
  st.paras.push({ ps: "ps-txt", runs: [{ t: "* * *" }] }, { ps: "ps-txt", runs: [{ t: "Μετά την αλλαγή σκηνής." }] });
  return M.normDoc(d);
}

test("T5: front matter, body matter, chapter sections, scene breaks, no indent after a heading", async () => {
  const r = await B.epub(withBreak());
  const fl = await files(r.bytes);
  const c1 = text(fl, "EPUB/text/c001.xhtml"), c2 = text(fl, "EPUB/text/c002.xhtml"), c3 = text(fl, "EPUB/text/c003.xhtml");
  assert.match(c1, /<body epub:type="frontmatter">/, "the colophon comes before the first chapter heading");
  assert.match(c2, /<body epub:type="bodymatter">\n<section epub:type="chapter" role="doc-chapter" aria-labelledby="h1">/);
  assert.match(c3, /<section epub:type="chapter" role="doc-chapter" aria-labelledby="h1">[\s\S]*<\/section>\n<\/body>/);
  const all = fl.filter((x) => /text\/c\d+\.xhtml$/.test(x.name)).map((x) => td(x.data)).join("\n");
  assert.match(all, /<hr class="sb" data-sb="\* \* \*"\/>/);
  assert.ok(!all.includes(">* * *</p>"));
  assert.equal(r.report.sceneBreaks, 1);
  const css = text(fl, "EPUB/css/book.css");
  assert.match(css, /h2 \+ p\[class\][^{]*hr \+ p\[class\] \{ text-indent: 0; \}/);
  assert.match(css, /hr\.sb::after \{ content: attr\(data-sb\); \}/);
  const chk = await C.check(r.bytes, Z);
  assert.deepEqual(chk.errors, []);
  assert.deepEqual(chk.warnings, []);
});

test("T5: a book without chapter headings is all body matter", async () => {
  const d = B.novel();
  d.stories.forEach((s) => s.paras.forEach((p) => { if (/^ps-(hspart|chap|sub)$/.test(p.ps)) p.ps = "ps-txt"; }));
  const r = await B.epub(M.normDoc(d));
  assert.equal(r.report.headings, 0);
  const fl = await files(r.bytes);
  fl.filter((x) => /text\/c\d+\.xhtml$/.test(x.name)).forEach((x) => assert.ok(!td(x.data).includes('epub:type="frontmatter"'), x.name));
});

test("T5: the check warns about the Standard Ebooks manual's common points", async () => {
  const r = await B.epub(B.novel());
  async function warnsOf(edit) {
    const fl = await files(r.bytes);
    edit(fl);
    const out = await C.check(Z.write(fl), Z);
    return { e: out.errors.map((x) => x.c), w: out.warnings.map((x) => x.c) };
  }
  const sw = (fl, n, fn) => { const f = fl.find((x) => x.name === n); f.data = new TextEncoder().encode(fn(td(f.data))); };
  let x = await warnsOf((fl) => sw(fl, "EPUB/text/c003.xhtml", (s) => s.replace('<body epub:type="bodymatter">', "<body>").replace(/<section epub:type="chapter"[^>]*>/, "<section>")));
  assert.deepEqual(x.e, []); assert.ok(x.w.includes("se-section"), x.w.join());
  x = await warnsOf((fl) => sw(fl, "EPUB/text/c003.xhtml", (s) => s.replace("</h2>", "</h2><p class=\"ps-txt\">\u00a0</p><p class=\"ps-txt\">Είπε \"ναι\"...</p>")));
  assert.ok(x.w.includes("se-empty-p") && x.w.includes("se-quotes") && x.w.includes("se-dots"), x.w.join());
  x = await warnsOf((fl) => sw(fl, "EPUB/nav.xhtml", (s) => s.replace(/<li><a epub:type="bodymatter"[^<]*<\/a><\/li>/, "")));
  assert.ok(x.w.includes("se-landmarks"), x.w.join());
  // every warning has its words in English, Greek and German
  const LY = fs.readFileSync(path.join(ROOT, "layout/layout.js"), "utf8"), DE = fs.readFileSync(path.join(ROOT, "i18n/de/layout.js"), "utf8");
  ["se-section", "se-empty-p", "se-quotes", "se-dots", "se-landmarks"].forEach((c) => {
    assert.equal(LY.split('"ep.c.' + c + '"').length - 1, 2, c); assert.ok(DE.includes('"ep.c.' + c + '"'), c + " DE");
  });
});
