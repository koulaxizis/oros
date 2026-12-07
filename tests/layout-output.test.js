// Layout E6 (Chris 2026-11-29): export_pdf presets pdfx1a and package
// and editions by name; the edition command (list, set, remove,
// export); setup (language, Publishing title, bleed per side);
// overprint by colour; print checks in read_in_app.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PRO = require(path.join(ROOT, "layout/pro.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));
const C = require(path.join(ROOT, "assistant/core.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

const MM = 72 / 25.4;
function steps(list) { const c = CMD.check(list); assert.ok(c.ok, c.err); return c.steps; }
function bad(list, re) { const c = CMD.check(list); assert.equal(c.ok, false); assert.match(c.err, re); }
function run(d, list, env) { let n = 0; steps(list).forEach((st) => { n += CMD.apply(d, st, Object.assign({ now: 50, notes: [] }, env || {})); }); return n; }
function book(n) { return PRO.makeDoc(steps([{ op: "create", title: "Στην καρδιά του βυθού", w: 140, h: 210, n: n || 6 }])[0], 10); }
const PUB = { titles: [{ id: "t1", m: 5, t: "Στην καρδιά του βυθού", lang: "el", fmts: [{ id: "f1", k: "eb", isbn: "978-618-5321-01-7" }, { id: "f2", k: "pb", isbn: "978-618-5321-00-0" }] }] };

test("E6 setup: language, Publishing title and bleed per side, read back", () => {
  const d = book(), notes = [];
  assert.equal(run(d, [{ op: "setup", language: "el", publishing_title: "στην καρδιά", bleed_top: 3, bleed_bottom: 3, bleed_inside: 0, bleed_outside: 5 }], { pub: PUB, notes }), 1);
  assert.deepEqual(notes, []);
  assert.equal(d.setup.ext.pub, "t1");
  let o = CMD.outline(d, null, { pub: PUB });
  assert.deepEqual([o.language, o.publishing_title], ["el", "Στην καρδιά του βυθού"]);
  assert.deepEqual(o.bleed_sides_mm, { top: 3, bottom: 3, inside: 0, outside: 5 });
  // all four the same: one bleed again
  run(d, [{ op: "setup", bleed_inside: 3, bleed_outside: 3 }]);
  assert.ok(!d.setup.ext.bl && Math.abs(d.setup.bleed / MM - 3) < 0.01);
  // auto: the title's language; none: no link
  run(d, [{ op: "setup", language: "auto" }]);
  o = CMD.outline(d, null, { pub: PUB });
  assert.deepEqual([o.language, o.language_from], ["el", "publishing_title"]);
  const n2 = [];
  assert.equal(run(d, [{ op: "setup", publishing_title: "Άγνωστος" }], { pub: PUB, notes: n2 }), 0);
  assert.deepEqual(n2, ["noTitle"]);
  run(d, [{ op: "setup", publishing_title: "none" }], { pub: PUB });
  assert.ok(!d.setup.ext || !d.setup.ext.pub);
  bad([{ op: "setup", language: "Ελληνικά" }], /language code/);
  bad([{ op: "setup" }], /needs language/);
});

test("E6 overprint: by colour, from a frame's colours, never white, black on|off; read back", () => {
  const d = book();
  run(d, [{ op: "shape", page: 1, x: 10, y: 10, w: 40, h: 20, fill: "cmyk(0,100,100,0)", stroke: "cmyk(100,100,100,100)", sw: 0.1 },
    { op: "shape", page: 1, x: 10, y: 40, w: 40, h: 20, fill: "#ffffff" }]);
  const [a, w] = d.items.filter((x) => x.t === "rect").slice(-2);
  const notes = [];
  assert.equal(run(d, [{ op: "overprint", state: "on", frame: a.id }], { notes }), 2);
  assert.match(notes[0], /^opBySwatch: /);
  const o = CMD.outline(d);
  assert.equal(o.swatches.filter((s) => s.overprint).length, 2);
  assert.equal(o.print_checks.overprinting_colours.length >= 2, true);
  const n2 = [];
  assert.equal(run(d, [{ op: "overprint", state: "on", frame: w.id }], { notes: n2 }), 0);
  assert.ok(n2.indexOf("opWhite") >= 0);
  assert.equal(run(d, [{ op: "overprint", black: "off" }]), 1);
  assert.equal(d.setup.ext.pf.bop, 0);
  assert.equal(CMD.outline(d).print_checks.black_overprints, false);
  run(d, [{ op: "overprint", black: "on" }, { op: "overprint", state: "off", swatch: o.swatches.filter((s) => s.overprint)[0].name }]);
  assert.ok(!d.setup.ext || !d.setup.ext.pf);
  bad([{ op: "overprint", swatch: "Black" }], /needs state/);
  bad([{ op: "overprint" }], /needs swatch/);
});

test("E6 print checks: too much ink and hairlines always; rich black and glyphs from Layout's own check", () => {
  const d = book();
  run(d, [{ op: "shape", page: 2, x: 10, y: 10, w: 40, h: 20, fill: "cmyk(100,100,100,100)" }, { op: "shape", page: 2, kind: "line", x: 10, y: 50, w: 40, h: 0, sw: 0.1 }]);
  const live = { checked: "2026-11-29T10:00:00.000Z", problems: [{ severity: "warn", problem: "richBlack", frame: "it-x", page: 3 }, { severity: "err", problem: "glyph", frame: "it-y", page: 4, chars: "ϗ" }] };
  const pc = CMD.outline(d, null, { livePf: live }).print_checks;
  assert.equal(pc.ink_limit_percent, 300);
  assert.deepEqual([pc.too_much_ink.length, pc.too_much_ink[0].total_percent, pc.too_much_ink[0].page], [1, 400, 2]);
  assert.deepEqual([pc.hairlines.length, pc.hairlines[0].stroke_pt], [1, 0.1]);
  assert.equal(pc.small_rich_black_text[0].frame, "it-x");
  assert.equal(pc.missing_glyphs[0].chars, "ϗ");
  assert.match(CMD.outline(d).print_checks.note, /Layout's own check/);
  assert.match(read("layout/editor.js"), /if \(x\.chars\) o\.chars = /);
});

test("E6 edition: list, set, a new one, remove; read back as Export › Editions has them", () => {
  const d = book(8), cover = book(1);
  cover.id = "doc-cover"; cover.name = "Βυθός εξώφυλλο";
  d.setup.ext = { pub: "t1" };
  let ed = CMD.outline(d, null, { pub: PUB, docs: [d, cover] }).editions;
  assert.deepEqual(ed.map((e) => e.kind), ["print_pdf", "ebook_pdf", "epub"]);
  assert.equal(run(d, [{ op: "edition", act: "list" }]), 0, "list changes nothing");
  const notes = [];
  assert.equal(run(d, [{ op: "edition", act: "set", edition: "ebook", skip_empty: "off", skip_pages: "1-2,8", cover_doc: "βυθός εξώφυλλο", isbn_from: "eb", pictures: "print" }], { pub: PUB, docs: [d, cover], notes }), 1);
  assert.deepEqual(notes, []);
  ed = CMD.outline(d, null, { pub: PUB, docs: [d, cover] }).editions;
  const eb = ed.filter((e) => e.kind === "ebook_pdf")[0];
  assert.deepEqual([eb.skip_pages, eb.cover_doc, eb.isbn_from, eb.pictures], [[1, 2, 8], "Βυθός εξώφυλλο", "eb 978-618-5321-01-7", "print"]);
  assert.equal(eb.pages, 5);
  // a new fixed-layout EPUB
  assert.equal(run(d, [{ op: "edition", act: "set", edition: "EPUB σταθερό", kind: "epub", epub_layout: "fixed", epub_fonts: "off" }]), 1);
  const fx = CMD.outline(d).editions.filter((e) => e.name === "EPUB σταθερό")[0];
  assert.deepEqual([fx.kind, fx.epub_layout, fx.epub_fonts, fx.epub_page_list, fx.skip_empty], ["epub", "fixed", false, true, true]);
  // print: bleed, marks, spreads
  run(d, [{ op: "edition", act: "set", edition: "print", print_marks: "on", print_spreads: "on", new_name: "Τυπογραφείο" }]);
  const pr = CMD.outline(d).editions.filter((e) => e.kind === "print_pdf")[0];
  assert.deepEqual([pr.name, pr.bleed, pr.marks, pr.spreads], ["Τυπογραφείο", true, true, true]);
  assert.equal(run(d, [{ op: "edition", act: "set", edition: "τυπογραφείο", print_marks: "on" }]), 0, "by name, nothing new");
  assert.equal(run(d, [{ op: "edition", act: "remove", edition: "EPUB σταθερό" }]), 1);
  assert.equal(CMD.outline(d).editions.length, 3);
  const n2 = [];
  assert.equal(run(d, [{ op: "edition", act: "set", edition: "Κάτι" }], { notes: n2 }), 0);
  assert.deepEqual(n2, ["noEdition"]);
  // the Export panel reads the same store
  assert.equal(require(path.join(ROOT, "layout/outprof.js")).list(d)[0].n, "Τυπογραφείο");
  bad([{ op: "edition", act: "export" }], /need edition/);
  bad([{ op: "edition", act: "export", edition: "print" }, { op: "rename", title: "x" }], /go alone/);
  bad([{ op: "edition", act: "set", edition: "print", out: "/internal/Claude/x" }], /out is for act export/);
  bad([{ op: "edition", act: "set", edition: "print", skip_pages: "αρχή" }], /page positions/);
  assert.ok(CMD.check([{ op: "edition", act: "export", edition: "epub", out: "/internal/Claude/Books" }]).ok);
  const pv = CMD.preview({ docs: [d] }, [d.id], steps([{ op: "edition", act: "export", edition: "print" }]));
  assert.equal(pv.files, 1, "the card says a file is made");
});

test("E6 export_pdf: pdfx1a, package and an edition; the report keeps the edition, ISBN and the package's files", () => {
  assert.deepEqual(C.PDF_PRESETS, ["print", "screen", "web", "pdfx4", "pdfx1a", "package"]);   // LY-WEB adds web
  assert.equal(C.normPdf({ document: "Βυθός", preset: "pdfx1a" }).preset, "pdfx1a");
  const e = C.normPdf({ document: "Βυθός", edition: "ebook" });
  assert.deepEqual([e.ok, e.edition], [true, "ebook"]);
  assert.match(C.normPdf({ document: "Βυθός", edition: "ebook", pages: "1-3" }).err, /edition brings its own pages/);
  const r = C.pdfReport({ ok: 1, doc: "Βυθός", preset: "package", path: "/internal/Layout/PDF/Βυθός (package).zip", bytes: 10, pages: 8, files: ["Βυθός (PDF-X-4).pdf", "Links/a.jpg"], problems: [] });
  assert.equal(r.path, "/internal/Layout/PDF/Βυθός (package).zip");
  assert.deepEqual(r.files, ["Βυθός (PDF-X-4).pdf", "Links/a.jpg"]);
  const r2 = C.pdfReport({ ok: 1, doc: "Βυθός", preset: "print", edition: "E-book", kind: "ebook", isbn: "978-618-5321-01-7", path: "/internal/Layout/PDF/Βυθός (E-book).pdf", problems: [] });
  assert.deepEqual([r2.edition, r2.kind, r2.isbn], ["E-book", "ebook", "978-618-5321-01-7"]);
  const po = read("layout/pdfout.js"), xo = read("layout/xout.js"), pa = read("layout/proassist.js");
  assert.match(po, /pdfx1a: 1, "package": 1/);
  assert.match(po, /pdfx\(doc0, bytes, \{ x1a: true \}\)/);
  assert.match(po, /LY\.xout\.packageZip\(d, pf\)/);
  assert.match(po, /P\.editionOf\(O\.list\(doc\), q\.edition\)/);
  assert.match(xo, /packageZip: packageZip/);
  assert.match(pa, /st\.op === "edition" && st\.act === "export"/);
  assert.match(read("assistant/index.html"), /layout\/outprof\.js/);
  assert.ok(CMD.GUIDE.indexOf("\nedition:") > 0 && CMD.GUIDE.indexOf("\nsetup:") > 0 && CMD.GUIDE.indexOf("\noverprint:") > 0);
});
