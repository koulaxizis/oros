// Layout EPUB wave (shared inbox chat-20261212-3, -4, -5, -6): the
// edition's cover_doc on the gate's index documents, heading levels
// through defstyle, the house style's front and back pages left out,
// the print ISBN in the colophon, a house style document on its own,
// ISBN barcodes left out, alt always written, paragraphs joined across
// unlinked frames, closed-licence fonts kept out, conformance only with
// a check, rights from Publishing, the summary from the file's state,
// the page-list never empty. Synthetic documents only.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const B = require("./layout-ebooks.js");
const M = require(path.join(ROOT, "designkit/model.js"));
const PRO = require(path.join(ROOT, "layout/pro.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));
const O = require(path.join(ROOT, "layout/outprof.js"));
const E = require(path.join(ROOT, "layout/epub.js"));
const C = require(path.join(ROOT, "layout/epubcheck.js"));
const AUTO = require(path.join(ROOT, "layout/autolay.js"));
const Z = require(path.join(ROOT, "atelier/zip.js"));

const MM = 72 / 25.4;
function steps(list) { const c = CMD.check(list); assert.ok(c.ok, c.err); return c.steps; }
function docOf(name, n) { const d = M.newDoc({ w: 140 * MM, h: 200 * MM, pages: n || 1 }); d.name = name; return d; }
async function unzip(bytes) {
  const z = Z.open(bytes), out = {};
  for (const n of z.names) out[n] = await z.bytes(n);
  out.names = z.names;
  out.text = (n) => new TextDecoder().decode(out[n]);
  return out;
}
async function chapters(r) {
  const f = await unzip(r.bytes);
  return f.names.filter((n) => /text\/c\d+\.xhtml$/.test(n)).map((n) => f.text(n)).join("\n");
}

test("LY-COVDOC (-4): cover_doc takes a document the gate knows only by its page count, and doc-<id>", () => {
  const book = docOf("Book", 4), notes = [];
  // the Assistant's and the gate's preview: index entries, pages as a number
  const idx = (d) => ({ id: d.id, name: d.name, pages: d.pages.length, setup: d.setup });
  const cover = docOf("Book · Cover");
  const [st] = steps([{ op: "edition", act: "set", edition: "epub", kind: "epub", cover_doc: "doc-" + cover.id }]);
  assert.equal(PRO.setEdition(book, st, 5, { docs: [idx(cover), idx(book)] }, notes), 1);
  assert.deepEqual(notes, []);
  assert.equal(O.list(book).filter((p) => p.k === "epub")[0].cover, cover.id);
  // by name, on the index too
  const b2 = docOf("Book 2", 2), n2 = [];
  PRO.setEdition(b2, steps([{ op: "edition", act: "set", edition: "epub", kind: "epub", cover_doc: "Book · Cover" }])[0], 6, { docs: [idx(cover)] }, n2);
  assert.equal(O.list(b2).filter((p) => p.k === "epub")[0].cover, cover.id);
  // an empty document is still refused, and the note says what it needs
  const n3 = [];
  PRO.setEdition(b2, steps([{ op: "edition", act: "set", edition: "epub", kind: "epub", cover_doc: "Nothing" }])[0], 7, { docs: [Object.assign(idx(cover), { name: "Nothing", pages: 0 })] }, n3);
  assert.ok(n3.indexOf("noCoverDoc") >= 0);
});

test("LY-ECERT: epub_a11y keeps who checked the EPUB; none removes it", () => {
  const book = docOf("Book", 2);
  PRO.setEdition(book, steps([{ op: "edition", act: "set", edition: "epub", kind: "epub", epub_a11y: "Ace by DAISY 1.3 <b>" }])[0], 5, { docs: [book] }, []);
  assert.equal(O.list(book).filter((p) => p.k === "epub")[0].cert, "Ace by DAISY 1.3 b", "no markup characters");
  PRO.setEdition(book, steps([{ op: "edition", act: "set", edition: "epub", epub_a11y: "none" }])[0], 6, { docs: [book] }, []);
  assert.equal(O.list(book).filter((p) => p.k === "epub")[0].cert, undefined);
  assert.match(CMD.GUIDE, /epub_a11y who checked/);
});

test("LY-HLVL (-5): defstyle level sets a paragraph style's heading level", () => {
  const d = docOf("Levels", 1);
  d.pstyles.push({ id: "ps-ch", m: 1, name: "Chapter", base: "ps-base", size: 16 });
  const [st] = steps([{ op: "defstyle", kind: "para", name: "Chapter", level: 1 }]);
  assert.equal(st.level, 1);
  CMD.apply(d, st, { now: 5 });
  assert.equal(O.level(d, "ps-ch"), 1);
  CMD.apply(d, steps([{ op: "defstyle", kind: "para", name: "Chapter", level: 0 }])[0], { now: 6 });
  assert.equal(O.level(d, "ps-ch"), 0, "0 = not a heading");
  assert.equal(steps([{ op: "defstyle", kind: "para", name: "Chapter" }])[0].level, -1, "left out: unchanged");
  assert.equal(CMD.check([{ op: "defstyle", kind: "para", name: "Chapter", level: 7 }]).ok, false);
});

test("LY-KEEPFB (-5): the house style's front and back pages go, the body stays", () => {
  const d = docOf("House", 5), order = M.pagesInOrder(d);
  order[2].ext = { hs: "body" };
  order.forEach((p, i) => d.items.push({ id: "it-r" + i, m: 1, t: "rect", pg: p.id, x: 10, y: 10, w: 20, h: 20, z: i + 1 }));
  const a = AUTO.dropHousePages(JSON.parse(JSON.stringify(d)), true, false);
  assert.equal(a.pages.length, 3, "front pages out");
  assert.deepEqual(a.items.map((i) => i.id).sort(), ["it-r2", "it-r3", "it-r4"]);
  const b = AUTO.dropHousePages(JSON.parse(JSON.stringify(d)), false, true);
  assert.deepEqual(b.items.map((i) => i.id).sort(), ["it-r0", "it-r1", "it-r2"], "back pages out");
  const c = AUTO.dropHousePages(JSON.parse(JSON.stringify(d)), true, true);
  assert.deepEqual(c.items.map((i) => i.id), ["it-r2"]);
  // no body page marked: nothing goes
  const e = docOf("Plain", 3);
  assert.equal(AUTO.dropHousePages(e, true, true).pages.length, 3);
});

test("LY-PISBN (-5): the colophon's print ISBN comes from the print format, never the e-book's", () => {
  const d = B.novel(), data = B.pubData();
  // a colophon that already names the print edition, with the e-book's number
  const col = d.stories.find((s) => s.id === "st-col");
  col.paras[1].runs[0].t = "ISBN έντυπης έκδοσης: 978-618-5321-01-7";
  const ed = O.edition(d, { id: "op-epub", k: "epub", fmt: "", blank: 1, toc: 1, q: "screen" }, data);
  const text = ed.doc.stories.find((s) => s.id === "st-col").paras.map(O.paraText).join("\n");
  assert.match(text, /ISBN έντυπης έκδοσης: 978-618-5321-00-0/);
  assert.equal(text.split("έντυπης").length, 2, "the line is not added twice");
});

test("LY-HSOLO (-5): a house style document stands alone, outside the book's set", () => {
  const body = docOf("Book · Body", 3), house = docOf("Book · House", 2);
  house.setup.ext = { house: { v: 1, rules: [{ k: "x" }] } };
  const info = O.info(house);
  assert.equal(info.solo, 1);
  const entry = (d) => ({ id: d.id, name: d.name, pages: d.pages.length, setup: d.setup, ly: O.info(d) });
  const sets = O.groups([entry(body), entry(house)], { folder: false });
  assert.ok(!sets.some((g) => g.docs.some((x) => x.id === house.id)), "not in a set");
});

test("LY-BCOUT (-3): an ISBN barcode and its digits stay out of the EPUB", async () => {
  const d = B.novel(), pg = M.pagesInOrder(d);
  d.items.push({ id: "it-bars", m: 1, t: "img", pg: pg[0].id, x: 40, y: 520, w: 110, h: 50, a: "c".repeat(64) + ".png", iw: 110, ih: 50, z: 90 });
  d.stories.push({ id: "st-bcd", m: 1, paras: [{ ps: "ps-base", runs: [{ t: "9 786185 321017" }] }] });
  d.items.push({ id: "it-bcd", m: 1, t: "text", pg: pg[0].id, x: 40, y: 572, w: 110, h: 12, story: "st-bcd", seq: 1, z: 91 });
  const doc = M.normDoc(d);
  assert.deepEqual(Object.keys(O.barcodeItems(doc)).sort(), ["it-bars", "it-bcd"]);
  const imgs = B.images();
  imgs["it-bars"] = { data: B.png(110, 50, [0, 0, 0]), type: "image/png", w: 110, h: 50 };
  const r = await B.epub(doc, { images: imgs });
  const html = await chapters(r);
  assert.ok(!html.includes("321017"), "the digits are not text");
  assert.ok(!html.includes("it-bars"), "the bars are not a picture");
  assert.ok(r.report.barcodes >= 1);
  // a frame of digits alone (no picture near) is text
  const d2 = B.novel(), p2 = M.pagesInOrder(d2);
  d2.stories.push({ id: "st-n", m: 1, paras: [{ ps: "ps-base", runs: [{ t: "9786185321017" }] }] });
  d2.items.push({ id: "it-n", m: 1, t: "text", pg: p2[0].id, x: 40, y: 572, w: 110, h: 12, story: "st-n", seq: 1, z: 91 });
  assert.deepEqual(O.barcodeItems(M.normDoc(d2)), {});
});

test("LY-EJOIN (-5): a paragraph split across unlinked frames on two pages is joined", async () => {
  const d = B.novel(), pg = M.pagesInOrder(d);
  const c3 = d.stories.find((s) => s.id === "st-c3");
  c3.paras[1].runs[0].t = "Και έτσι τελείωσε το καλο-";
  d.stories.push({ id: "st-c3b", m: 1, paras: [{ ps: "ps-txt", runs: [{ t: "καίρι στο νησί." }] }] });
  d.items.push({ id: "it-c3b", m: 1, t: "text", pg: pg[8].id, x: 40, y: 40, w: 320, h: 500, story: "st-c3b", seq: 1, z: 99 });
  const r = await B.epub(M.normDoc(d));
  const html = await chapters(r);
  // one paragraph, the hyphen gone, the print page break marked inside it
  assert.match(html, /<p class="ps-txt">Και έτσι τελείωσε το καλο<span epub:type="pagebreak" role="doc-pagebreak" id="pg9" aria-label="9"><\/span>καίρι στο νησί\.<\/p>/);
  assert.equal(r.report.joined, 1);
  // a new sentence (capital letter) stays its own paragraph
  assert.equal(E.joinable("τελείωσε το", "καλοκαίρι"), true);
  assert.equal(E.joinable("τελείωσε.", "καλοκαίρι"), false);
  assert.equal(E.joinable("τελείωσε το", "Καλοκαίρι"), false);
});

test("LY-EALT (-3): every picture has an alt attribute; a missing description is the book's error", async () => {
  const d = B.novel();
  d.items.find((i) => i.id === "it-pic").ext = {};
  const r = await B.epub(d);
  const html = await chapters(r);
  for (const m of html.matchAll(/<img [^>]*>/g)) assert.match(m[0], / alt="/, m[0]);
  assert.equal(r.report.noAlt.length, 1);
  assert.equal(r.report.conforms, 0);
});

test("LY-EFONT (-6): closed-licence fonts stay out, with an open match", () => {
  assert.equal(E.closedFont("Calibri"), "Carlito");
  assert.equal(E.closedFont("Calibri-Bold"), "Carlito");
  assert.equal(E.closedFont("Times New Roman"), "Tinos");
  assert.equal(E.closedFont("SegoePrint"), "Caveat");
  assert.equal(E.closedFont("Noto Serif"), "");
  // a font file that says "restricted licence embedding" (OS/2 fsType 2)
  const b = new Uint8Array(12 + 16 + 12);
  b[4] = 0; b[5] = 1;
  b.set([79, 83, 47, 50], 12);           // "OS/2"
  b[12 + 8 + 3] = 28;                    // its table at offset 28
  b[28 + 8] = 0; b[28 + 9] = 2;          // fsType 2
  assert.equal(E.fsTypeOf(b), 2);
  assert.equal(E.closedFont("Own Font", b), "-");
  b[28 + 9] = 8;                         // editable embedding: may go
  assert.equal(E.closedFont("Own Font", b), "");
  assert.equal(E.fsTypeOf(new Uint8Array(3)), -1);
});

test("LY-ECERT / LY-ERIGHTS / LY-EA11Y (-3, -6): conformance only after a check; rights and licence; a summary of what is there", async () => {
  assert.deepEqual(E.ccOf("Άδεια CC BY-NC-SA 4.0, όλα τα άλλα"), { rights: "CC BY-NC-SA 4.0", license: "https://creativecommons.org/licenses/by-nc-sa/4.0/" });
  assert.equal(E.ccOf("CC0").license, "https://creativecommons.org/publicdomain/zero/1.0/");
  assert.equal(E.ccOf("no licence here"), null);
  const r = await B.epub(B.novel(), { a11yCert: "Ace by DAISY 1.3", rights: "CC BY-NC-SA 4.0", license: "https://creativecommons.org/licenses/by-nc-sa/4.0/" });
  const opf = (await unzip(r.bytes)).text("EPUB/package.opf");
  assert.match(opf, /<dc:rights>CC BY-NC-SA 4\.0<\/dc:rights>/);
  assert.match(opf, /dcterms:license">https:\/\/creativecommons\.org\/licenses\/by-nc-sa\/4\.0\/</);
  assert.match(opf, /a11y:certifiedBy">Ace by DAISY 1\.3</);
  // pictures of text: no claim even with a check
  const p = await B.epub(B.novel(), { a11yCert: "Ace by DAISY 1.3", textPics: 1 });
  assert.ok(!(await unzip(p.bytes)).text("EPUB/package.opf").includes("conformsTo"));
  // the summary says what the file has
  assert.equal(E.summaryOf("en", { toc: true, pages: true, alts: true }).slice(-1), ".");
  assert.ok(!/contents/i.test(E.summaryOf("en", { toc: false, pages: false, alts: false })));
  assert.match(opf, /accessibilitySummary">[^<]+</);
});

test("LY-ENAV (-6): the check refuses an empty list in the navigation", async () => {
  const r = await B.epub(B.novel());
  const f = await unzip(r.bytes);
  assert.ok(!/<ol>\s*<\/ol>/.test(f.text("EPUB/nav.xhtml")), "the book itself has none");
  // an EPUB whose page-list is an empty <ol>
  const files = f.names.map((n) => ({ name: n, data: n === "EPUB/nav.xhtml" ? f.text(n).replace(/(<nav epub:type="page-list"[^>]*>[\s\S]*?<ol>)[\s\S]*?(<\/ol>)/, "$1$2") : f[n] }));
  const bad = Z.write(files);
  const chk = await C.check(bad, Z);
  assert.ok(chk.errors.some((e) => e.c === "nav-empty"), JSON.stringify(chk.errors));
});
