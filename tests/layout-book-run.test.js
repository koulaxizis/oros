// Layout gaps from the book run «Στην καρδιά του βυθού» (Chris
// 2026-12-07), wave 1: the guide's own words work as fields (LY-ALIAS),
// a cover spread's front, back and spine from one picture (LY-HALF2)
// and a barcode sent again replaces the one on the page (LY-BC2).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PRO = require(path.join(ROOT, "layout/pro.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));
const M = require(path.join(ROOT, "designkit/model.js"));

const MM = 72 / 25.4;
function steps(list) { const c = CMD.check(list); assert.ok(c.ok, c.err); return c.steps; }
function bad(list, re) { const c = CMD.check(list); assert.equal(c.ok, false); assert.match(c.err, re); }

test("LY-ALIAS: create margins as one text, pages before / after n, movepage", () => {
  let [c] = steps([{ op: "create", title: "A", w: 180, h: 250, margins: "20 18 22 15" }]);
  assert.deepEqual([c.t, c.b, c.i, c.o], [20, 18, 22, 15]);
  assert.ok(!c.margins, "margins became t b i o");
  [c] = steps([{ op: "create", w: 180, h: 250, margins: 12 }]);
  assert.deepEqual([c.t, c.b, c.i, c.o], [12, 12, 12, 12]);
  [c] = steps([{ op: "create", w: 180, h: 250, margins: [10, 14] }]);
  assert.deepEqual([c.t, c.b, c.i, c.o], [10, 10, 14, 14]);
  [c] = steps([{ op: "create", w: 180, h: 250, margins: { t: 1, b: 2, i: 3, o: 4 } }]);
  assert.deepEqual([c.t, c.b, c.i, c.o], [1, 2, 3, 4]);
  bad([{ op: "create", w: 180, h: 250, margins: "a b c" }], /margins is "t b i o"/);
  const doc = PRO.makeDoc(c, 10);
  assert.ok(Math.abs(doc.setup.mt / MM - 1) < 0.01 && Math.abs(doc.setup.mo / MM - 4) < 0.01, "the document takes them");

  let [p] = steps([{ op: "pages", n: 2, before: 3 }]);
  assert.deepEqual([p.at, p.page, p.before || 0], ["before", 3, 0]);
  [p] = steps([{ op: "pages", n: 1, after: 5 }]);
  assert.deepEqual([p.at, p.page], ["after", 5]);
  const [im] = steps([{ op: "images", folder: "Drive/x", before: 2 }]);
  assert.deepEqual([im.at, im.page], ["before", 2]);

  let [m] = steps([{ op: "movepage", page: 2, dest: 4 }]);
  assert.deepEqual([m.op, m.pages, m.before], ["movepages", "2", 5]);
  [m] = steps([{ op: "movepage", page: 5, dest: 1 }]);
  assert.deepEqual([m.op, m.pages, m.before], ["movepages", "5", 1]);
  const d = PRO.makeDoc(steps([{ op: "create", w: 100, h: 100, n: 5, facing: false }])[0], 10);
  const ids = M.pagesInOrder(d).map((x) => x.id);
  CMD.apply(d, steps([{ op: "movepage", page: 2, dest: 4 }])[0], { now: 20 });
  assert.deepEqual(M.pagesInOrder(d).map((x) => ids.indexOf(x.id) + 1), [1, 3, 4, 2, 5], "page 2 is now the 4th");
  // a checked list passes again (the Assistant checks, Layout checks again)
  const again = CMD.check(steps([{ op: "pages", n: 2, before: 3 }, { op: "movepage", page: 2, dest: 4 }]));
  assert.ok(again.ok, again.err);
});

test("LY-ALIAS: the guide names the new words, edition list says how to send it", () => {
  assert.match(CMD.GUIDE, /margins \\"t b i o\\"|margins "t b i o"/);
  assert.match(CMD.GUIDE, /movepage page dest/);
  assert.match(CMD.GUIDE, /before n \/ after n/);
  assert.match(CMD.GUIDE, /there is no Apply step/);
  bad([{ op: "edition", act: "list" }, { op: "rename", title: "x" }], /as their own edit_in_app call/);
});

// a spread 363 × 250 mm (180 + 3 + 180), bleed 3 mm, and an e-book page 180 × 250
function spreadSet() {
  const sp = PRO.makeDoc(steps([{ op: "create", title: "Ανάπτυγμα", w: 363, h: 250, n: 1, facing: false, mm: 3 }])[0], 10);
  const eb = PRO.makeDoc(steps([{ op: "create", title: "Ψηφιακό", w: 180, h: 250, n: 1, facing: false, mm: 0 }])[0], 10);
  const pg = M.pagesInOrder(eb)[0];
  // the spread's picture with its bleed: 369 × 256 mm at 300 ppi
  eb.items.push({ id: "it-pic", m: 10, t: "img", pg: pg.id, x: 0, y: 0, w: 180 * MM, h: 250 * MM, a: "as1", iw: 4358, ih: 3024, fit: "fill", isc: 1, ix: 0, iy: 0, z: 1 });
  return { sp, eb };
}
function shown(it) {
  // the part of the picture the frame shows, in mm of the 369 × 256 picture
  const k = 369 / it.iw;
  return { l: (-it.ix / it.isc) * k / MM * (it.iw / it.iw), r: ((-it.ix + it.w) / it.isc) * k / MM };
}

test("LY-HALF2: half front / back / spine of a cover spread's picture, never part of the spine", () => {
  const { sp, eb } = spreadSet();
  const docs = [sp, eb];
  const run = (half) => {
    const notes = [];
    const n = CMD.apply(eb, steps([{ op: "picture", frame: "it-pic", half, cover_doc: "Ανάπτυγμα", spine: 3 }])[0], { now: 30, docs, notes });
    assert.equal(n, 1, half + " " + notes.join(" "));
    return shown(eb.items[0]);
  };
  // the picture is 4358 px for 369 mm; 1 px = 369/4358 mm; ix is in pt of the frame, isc pt per px
  const pxmm = (pt) => pt / MM;
  let s = run("front");
  // front cover: from 3 + 180 + 3 = 186 mm to 366 mm
  const it = eb.items[0], mmPerPx = 369 / 4358;
  const left = (-it.ix / it.isc) * mmPerPx, right = ((-it.ix + it.w) / it.isc) * mmPerPx;
  // the model keeps the scale to 3 decimals, rounded up: a little of
  // the panel's own edges is lost, never any of the spine
  assert.ok(left >= 186 - 0.01 && left - 186 < 0.6 && right <= 366 + 0.01 && 366 - right < 0.6, "front " + left + "–" + right);
  run("back");
  const b = eb.items[0], bl = (-b.ix / b.isc) * mmPerPx, br = ((-b.ix + b.w) / b.isc) * mmPerPx;
  assert.ok(bl >= 3 - 0.01 && bl - 3 < 0.6 && br <= 183 + 0.01 && 183 - br < 0.6, "back " + bl + "–" + br);
  const top = (-b.iy / b.isc) * mmPerPx;
  assert.ok(top >= 3 - 0.01 && top - 3 < 0.6, "the top bleed is left out: " + top);
  void s; void pxmm;
  // without geometry nothing changes and the note says why
  const notes = [];
  const before = JSON.stringify(eb.items[0]);
  assert.equal(CMD.apply(eb, steps([{ op: "picture", frame: "it-pic", half: "front" }])[0], { now: 40, docs, notes }), 0);
  assert.equal(JSON.stringify(eb.items[0]), before);
  assert.match(notes.join(" "), /needs the cover's geometry/);
});

test("LY-HALF2: a Book cover's own geometry, a picture without the bleed", () => {
  const cov = PRO.makeDoc(steps([{ op: "create", title: "Εξώφυλλο", cover: true, w: 180, h: 250, spine: 5, mm: 3 }])[0], 10);
  const eb = PRO.makeDoc(steps([{ op: "create", title: "Ψηφιακό", w: 180, h: 250, n: 1, facing: false, mm: 0 }])[0], 10);
  const pg = M.pagesInOrder(eb)[0];
  // 365 × 250 mm without bleed at 300 ppi
  eb.items.push({ id: "it-pic", m: 10, t: "img", pg: pg.id, x: 0, y: 0, w: 180 * MM, h: 250 * MM, a: "as1", iw: 4311, ih: 2953, fit: "fill", isc: 1, ix: 0, iy: 0, z: 1 });
  assert.equal(CMD.apply(eb, steps([{ op: "picture", frame: "it-pic", half: "front" }])[0], { now: 30, docs: [cov, eb], notes: [] }), 1, "the only Book cover");
  const it = eb.items[0], mmPerPx = 365 / 4311;
  const l = (-it.ix / it.isc) * mmPerPx, r = ((-it.ix + it.w) / it.isc) * mmPerPx;
  assert.ok(l >= 185 - 0.01 && l - 185 < 0.6 && r <= 365 + 0.01 && 365 - r < 0.6, l + "–" + r);
});

test("LY-BC2: barcode sent again replaces the one on the page, also when its group came apart", () => {
  const d = PRO.makeDoc(steps([{ op: "create", title: "Β", w: 363, h: 250, n: 1, facing: false }])[0], 10);
  const n1 = CMD.apply(d, steps([{ op: "barcode", isbn: "978-618-5321-00-0", x: 73, y: 210 }])[0], { now: 20, pub: null });
  assert.equal(n1, 6);
  // the group taken apart (framemod / ungroup on its parts)
  d.items.forEach((it) => { delete it.grp; });
  const n2 = CMD.apply(d, steps([{ op: "barcode", isbn: "978-618-5321-00-0", w: 31 }])[0], { now: 30, pub: null });
  assert.equal(n2, 6);
  assert.equal(d.items.length, 6, "the old parts went");
  const o = CMD.outline(d);
  assert.equal(o.barcodes.length, 1);
  assert.deepEqual([o.barcodes[0].x_mm, o.barcodes[0].y_mm], [73, 210], "at the old place");
  const grp = d.items[0].grp;
  assert.ok(grp && d.items.every((it) => it.grp === grp), "one group again");
  assert.ok(d.stories.length === 4, "the old digits' stories went too");
  assert.ok(Object.keys(d.tombs).length >= 10, "tombstones for sync");
});

test("LY-TRIM2: pages that all have the same own size are the trim (365 × 250 read with pages of 363 × 250)", () => {
  const d = PRO.makeDoc(steps([{ op: "create", title: "Α", w: 365, h: 250, n: 2, facing: false }])[0], 10);
  // as a document made before Z5: each page got 363 × 250 of its own
  M.pagesInOrder(d).forEach((p) => { p.ext = { sz: { w: 363 * MM, h: 250 * MM } }; });
  const o = PRO.outline ? PRO.outline(d) : null;
  const c = CMD.outline(d);
  assert.equal(c.size_mm, "363 × 250");
  if (o) { assert.deepEqual(o.trim_mm, { w: 363, h: 250 }); assert.match(o.trim_note, /TrimBox/); }
  // the next change settles it
  CMD.apply(d, steps([{ op: "rename", title: "Β" }])[0], { now: 20 });
  assert.ok(Math.abs(d.setup.w / MM - 363) < 0.01);
  assert.ok(M.pagesInOrder(d).every((p) => !(p.ext && p.ext.sz)));
});

// ---------- wave 2: the PDF's pictures, the editions' defaults, the report ----------
const O = require(path.join(ROOT, "layout/outprof.js"));
const C = require(path.join(ROOT, "assistant/core.js"));

test("LY-EDEF: the e-book PDF keeps its empty pages; an illustrated book's EPUB is fixed layout", () => {
  const text = PRO.makeDoc(steps([{ op: "create", title: "Κείμενο", w: 140, h: 210, n: 6 }])[0], 10);
  let d = O.defaults(text);
  assert.equal(d.filter((p) => p.k === "ebook")[0].blank, 0, "no page is left out, the numbers stay the book's");
  const ep = d.filter((p) => p.k === "epub")[0];
  assert.deepEqual([ep.blank, ep.fx], [1, undefined], "a text book: reflowable");
  const pics = PRO.makeDoc(steps([{ op: "create", title: "Βυθός", w: 180, h: 250, n: 6 }])[0], 10);
  M.pagesInOrder(pics).slice(0, 3).forEach((pg, i) => pics.items.push({ id: "it-p" + i, m: 10, t: "img", pg: pg.id, x: 0, y: 0, w: pics.setup.w, h: pics.setup.h, a: "as" + i, iw: 100, ih: 100, z: 1 }));
  assert.equal(O.illustrated(pics), true);
  d = O.defaults(pics);
  const ep2 = d.filter((p) => p.k === "epub")[0];
  assert.deepEqual([ep2.fx, ep2.blank], [1, 0], "fixed layout, as the pages are designed");
  assert.deepEqual(O.list(pics), d, "the list stands in with the same defaults");
  // edition set makes a new EPUB the same way
  const n = CMD.apply(pics, steps([{ op: "edition", act: "set", edition: "Ψηφιακό", kind: "epub" }])[0], { now: 20, pub: null, notes: [] });
  assert.equal(n, 1);
  const made = O.list(pics).filter((p) => p.n === "Ψηφιακό")[0];
  assert.equal(made.fx, 1);
});

test("LY-JPEG: an edition's JPEG quality and resolution, set, read back and cleared", () => {
  const d = PRO.makeDoc(steps([{ op: "create", title: "Β", w: 180, h: 250, n: 2 }])[0], 10);
  assert.equal(CMD.apply(d, steps([{ op: "edition", act: "set", edition: "ebook", quality: 70, dpi: 120 }])[0], { now: 20, pub: null, notes: [] }), 1);
  let e = PRO.editionsOut(d, [d], null).filter((x) => x.kind === "ebook_pdf")[0];
  assert.deepEqual([e.ppi, e.jpeg_quality], [120, 70]);
  const notes = [];
  CMD.apply(d, steps([{ op: "edition", act: "set", edition: "ebook", quality: 20 }])[0], { now: 30, pub: null, notes });
  assert.deepEqual(notes, ["badQuality"]);
  CMD.apply(d, steps([{ op: "edition", act: "set", edition: "ebook", quality: 0, dpi: 0 }])[0], { now: 40, pub: null, notes: [] });
  e = PRO.editionsOut(d, [d], null).filter((x) => x.kind === "ebook_pdf")[0];
  assert.deepEqual([e.ppi, e.jpeg_quality], [150, 85], "the kind's own again");
  const p = PRO.editionsOut(d, [d], null).filter((x) => x.kind === "print_pdf")[0];
  assert.deepEqual([p.ppi, p.jpeg_quality], [300, 90]);
  // outprof keeps only sane values
  const one = O.norm({ v: 1, list: [{ id: "op-a", k: "ebook", jq: 300, ppi: 10 }, { id: "op-b", k: "ebook", jq: 60, ppi: 96 }] }).list;
  assert.deepEqual([one[0].jq, one[0].ppi, one[1].jq, one[1].ppi], [undefined, undefined, 60, 96]);
});

test("LY-JPEG: export_pdf takes ppi and quality; the report names the kind and every picture", () => {
  let e = C.normPdf({ document: "Βυθός", preset: "screen", ppi: 96, quality: 70 });
  assert.deepEqual([e.ok, e.ppi, e.jq], [true, 96, 70]);
  assert.equal(C.normPdf({ document: "Βυθός", ppi: 50 }).ok, false);
  assert.equal(C.normPdf({ document: "Βυθός", quality: 101 }).ok, false);
  assert.equal(C.normPdf({ document: "Βυθός", preset: "package", ppi: 96 }).ok, false);
  e = C.normPdf({ document: "Βυθός" });
  assert.deepEqual([e.ppi, e.jq], [0, 0], "the preset's own");
  const r = C.pdfReport({ ok: 1, doc: "Βυθός", preset: "ebook", path: "/internal/Layout/PDF/Βυθός (e-book).pdf", bytes: 5000000, pages: 46, ppi: 150, jq: 85, edition: "ebook", kind: "ebook",
    picCount: 2, picBytes: 400000, pics: [{ id: "it-a1", page: 3, nm: "3.jpg", fmt: "JPEG", px: [1100, 1500], src: [2198, 3025], ppi: 150, bytes: 300000, down: true }, { id: "it-b2", page: 1, nm: "logo.png", fmt: "JPEG", was: "PNG", px: [100, 100], src: [1200, 1204], ppi: 150, bytes: 100000 }] });
  assert.equal(r.preset, "ebook", "never pdfx4 for an e-book");
  assert.deepEqual([r.ppi, r.jpeg_quality, r.pictures.count, r.pictures.bytes], [150, 85, 2, 400000]);
  assert.deepEqual(r.pictures.list[0], { page: 3, file: "3.jpg", format: "jpeg", bytes: 300000, ppi: 150, frame: "it-a1", pixels: { w: 1100, h: 1500 }, source_pixels: { w: 2198, h: 3025 }, downsampled: true });
  assert.equal(r.pictures.list[1].from_png, true);
  // the tool says it
  const src = require("fs").readFileSync(path.join(ROOT, "assistant/core.js"), "utf8");
  assert.match(src, /quality: \{ type: "number", description: "JPEG quality of the pictures, 40-100/);
  assert.match(src, /ppi: \{ type: "number", description: "The pictures' resolution, 72-600 ppi/);
});

// ---------- wave 3: the Gate around Layout ----------
test("GATE-FIND: the file search lists the cloud-only files of orOS Drive folders and their folders", async () => {
  const P = require(path.join(ROOT, "files/search.js"));
  P._reset();
  const fs = { ls: (p) => p === "/internal" ? [{ name: "Drive", dir: true }] : p === "/internal/Drive" ? [{ name: "PC", dir: true }] : p === "/internal/Drive/PC" ? [{ name: "Έγγραφα", dir: true }] : [] };
  globalThis.orosVault = { remoteOnly: () => [{ path: "/internal/Drive/PC/Έγγραφα/ISBN/Στην καρδιά του βυθού (έντυπο).gif" }, { path: "/internal/Drive/PC/Έγγραφα/ISBN/Στην καρδιά του βυθού (ψηφιακό).gif" }] };
  try {
    const out = await P._walk(fs);
    const names = out.map((e) => e.path);
    assert.ok(names.includes("/internal/Drive/PC/Έγγραφα/ISBN"), "the folder that holds only cloud files");
    const g = out.filter((e) => /\.gif$/.test(e.name));
    assert.equal(g.length, 2);
    assert.equal(g[0].parent, "/internal/Drive/PC/Έγγραφα/ISBN", "its folder is in the hit's text, so «ISBN βυθού» finds it");
    assert.equal(new Set(names).size, names.length, "no path twice");
  } finally { delete globalThis.orosVault; P._reset(); }
});

test("LY-PAGEREAD: read_in_app pages reads some pages of a long book, nothing cut before them", () => {
  const cats = { layout: CMD };
  let n = C.normReadApp({ app: "layout", pages: "40-48" }, cats);
  assert.deepEqual(n.pages, [40, 48]);
  assert.deepEqual(C.normReadApp({ app: "layout", pages: 12 }, cats).pages, [12, 12]);
  assert.equal(C.normReadApp({ app: "layout", pages: "9-3" }, cats).ok, false);
  assert.equal(C.normReadApp({ app: "layout", pages: "odd" }, cats).ok, false);
  const d = PRO.makeDoc(steps([{ op: "create", title: "Μακρύ", w: 140, h: 210, n: 450 }])[0], 10);
  const order = M.pagesInOrder(d);
  order.forEach((pg, i) => d.items.push({ id: "it-r" + i, m: 10, t: "rect", pg: pg.id, x: 0, y: 0, w: 10, h: 10, z: 1 }));
  const all = CMD.outline(d, null, {});
  assert.equal(all.page_list.length, 400);
  assert.match(all.note, /read_in_app pages/);
  const o = CMD.outline(d, null, { pageRange: [420, 422] });
  assert.deepEqual(o.page_list.map((e) => e.page), [420, 421, 422], "pages past the 400 the whole read lists");
  assert.ok(o.page_list.every((e) => e.side && e.id), "Layout's own fields too");
  assert.deepEqual(o.frames.map((f) => f.page), [420, 421, 422]);
  assert.equal(o.pages_shown, "420-422");
  assert.equal(o.frames_note, undefined);
  const src = require("fs").readFileSync(path.join(ROOT, "assistant/core.js"), "utf8");
  assert.match(src, /pages: \{ type: "string", description: "Layout: only these pages/);
});

test("LY-LIST: app_summary layout lists every document with its cover, editions and sets", () => {
  const S = require(path.join(ROOT, "assistant/summary.js"));
  assert.equal(S.OWN.layout, "documents");
  const body = PRO.makeDoc(steps([{ op: "create", title: "Βυθός", w: 180, h: 250, n: 4 }])[0], 10);
  const cover = PRO.makeDoc(steps([{ op: "create", title: "Βυθός εξώφυλλο", w: 180, h: 250, cover: true, book_pages: 48 }])[0], 10);
  body.setup = O.save(body.setup, [{ id: "op-1", n: "Ψηφιακό", k: "ebook", cover: cover.id }]);
  assert.deepEqual(O.info(body), { k: "doc", eds: [{ n: "Ψηφιακό", k: "ebook" }], cov: [cover.id] });
  assert.equal(O.info(cover).k, "cover");
  const idx = { docs: [body, cover].map((d, i) => ({ id: d.id, m: Date.UTC(2026, 11, 7 - i), name: d.name, pages: d.pages.length, setup: { w: d.setup.w, h: d.setup.h }, ly: O.info(d) })) };
  const out = S.layoutDocs(idx, {});
  assert.equal(out.documents.length, 2);
  assert.deepEqual(out.documents[0].uses_cover, ["Βυθός εξώφυλλο"]);
  assert.deepEqual(out.documents[1].cover_of, ["Βυθός"]);
  assert.equal(out.documents[1].kind, "book cover");
  assert.deepEqual(out.sets, [{ name: "Βυθός", folder: "", documents: [{ name: "Βυθός", role: "body" }, { name: "Βυθός εξώφυλλο", role: "cover or spread" }] }], "LY-FOLD: the home's sets, with roles");
  assert.ok(out.documents.every((d) => !Object.keys(d).some((k) => k[0] === "_")), "no inner fields");
  assert.match(S.layoutDocs(null, {}).note, /No Layout documents/);
  const a = require("fs").readFileSync(path.join(ROOT, "assistant/assistant.js"), "utf8");
  assert.match(a, /if \(a\.app === "layout"\) return diskScan\("layout"\)\.then\(function \(\) \{ return lyfScan\(\); \}\)\.then\(function \(files\) \{\n\s*var sum = S\.layoutDocs\(idxOf\("layout"\), \{\}\);/);   // LY-FOLDER: then in_folders
  assert.match(require("fs").readFileSync(path.join(ROOT, "layout/layout.js"), "utf8"), /e\.ly = window\.LY_OUT\.info\(d\)/);
});

test("LY-REPL: export_pdf replace sends only Layout's own earlier exports of that name to the Trash", () => {
  assert.equal(C.normPdf({ document: "Βυθός", replace: true }).replace, 1);
  assert.equal(C.normPdf({ document: "Βυθός" }).replace, 0);
  const r = C.pdfReport({ ok: 1, doc: "Βυθός", preset: "screen", path: "/internal/Layout/PDF/Βυθός (screen).pdf", bytes: 10, pages: 1,
    replaced: ["/internal/Layout/PDF/Βυθός (screen) (2).pdf", "/internal/Passwords/x.pdf", 7] });
  assert.deepEqual(r.replaced, ["/internal/Layout/PDF/Βυθός (screen) (2).pdf"], "only paths of Layout's exports go back");
  assert.match(r.replaced_note, /Trash/);
  const src = require("fs").readFileSync(path.join(ROOT, "layout/pdfout.js"), "utf8");
  assert.match(src, /return q\.replace \? replaceOld\(fs, doc, q, dir, base, ext, p\) : p;/, "only after the new file is written");
  assert.match(src, /oros-layout-pdfout keeps their paths/);
  assert.match(src, /C\.trashMetaPath\(id\)/, "to Files' Trash, never a plain delete");
});

// ---------- LY-WEB (Chris 2026-12-07 «Ναι, με στόχο μεγέθους») ----------
test("LY-WEB: export_pdf preset web with max_mb; the report says each try", () => {
  let e = C.normPdf({ document: "Βυθός", preset: "web", max_mb: 5 });
  assert.deepEqual([e.ok, e.preset, e.bleed, e.max, Object.keys(e.marks).length], [true, "web", 0, 5 * 1048576, 0]);
  assert.equal(C.normPdf({ document: "Βυθός", preset: "screen", max_mb: 5 }).ok, false, "max_mb only with web");
  assert.equal(C.normPdf({ document: "Βυθός", preset: "web", max_mb: 0.01 }).ok, false);
  assert.equal(C.normPdf({ document: "Βυθός", preset: "web", bleed: true }).ok, false, "no bleed on the web");
  const r = C.pdfReport({ ok: 1, doc: "Βυθός", preset: "web", path: "/internal/Layout/PDF/Βυθός (web).pdf", bytes: 4e6, pages: 46,
    web: { max: 5242880, fit: true, tries: [{ ppi: 96, jq: 60, bytes: 7e6 }, { ppi: 96, jq: 50, bytes: 4e6 }] } });
  assert.equal(r.preset, "web");
  assert.deepEqual(r.web, { fit: true, tries: [{ ppi: 96, quality: 60, bytes: 7e6 }, { ppi: 96, quality: 50, bytes: 4e6 }], max_bytes: 5242880 });
});

test("LY-WEB: the steps go down until the file fits, the smallest when none does", async () => {
  const src = require("fs").readFileSync(path.join(ROOT, "layout/io.js"), "utf8");
  const a = src.indexOf("  LY.WEB_STEPS ="), b = src.indexOf("    return next(0);\n  }", a) + "    return next(0);\n  }".length;
  const ctx = { LY: {}, Promise };
  require("vm").runInNewContext(src.slice(a, b) + "\nthis.fitSize = fitSize;", ctx);
  // a size that halves with each step lower
  const size = (ppi, jq) => ppi * jq * 1000;
  let f = await ctx.fitSize([96, 60], 4e6, (p, q) => Promise.resolve({ size: size(p, q) }));
  assert.equal(JSON.stringify(f.tries.map((x) => [x.ppi, x.jq])), "[[96,60],[96,50],[72,50]]");
  assert.equal(f.fit, true);
  f = await ctx.fitSize([96, 60], 1e5, (p, q) => Promise.resolve({ size: size(p, q) }));
  assert.equal(f.fit, false);
  assert.equal(f.res.size, size(72, 40), "the smallest made");
  f = await ctx.fitSize([96, 60], 0, (p, q) => Promise.resolve({ size: size(p, q) }));
  assert.equal(f.tries.length, 1, "no target: made once");
  const pd = require("fs").readFileSync(path.join(ROOT, "designkit/pdf.js"), "utf8");
  assert.match(pd, /opts\.plain \? \{ title: opts\.title \|\| doc\.name \}/, "the web PDF says its title only");
});

// ---------- LY-FOLD (Chris 2026-12-07 «Φάκελοι μαζί με σετ») ----------
test("LY-FOLD: folders are tidy paths that travel in the document; sets join a book's documents", () => {
  assert.equal(O.normFolder(" Βιβλία / 2026 / a / b "), "Βιβλία/2026/a", "at most 3 levels, spaces trimmed");
  assert.equal(O.normFolder("../x/./y"), "x/y");
  assert.equal(O.normFolder(5), "");
  const body = PRO.makeDoc(steps([{ op: "create", title: "Βυθός", w: 180, h: 250, n: 40 }])[0], 10);
  const spread = PRO.makeDoc(steps([{ op: "create", title: "Βυθός ανάπτυγμα", w: 365, h: 250, n: 1, facing: false }])[0], 10);
  const ebook = PRO.makeDoc(steps([{ op: "create", title: "Βυθός e-book", w: 120, h: 180, n: 40 }])[0], 10);
  ebook.setup.ext = Object.assign({}, ebook.setup.ext, { alt: { src: body.id, n: "e-book" } });
  const other = PRO.makeDoc(steps([{ op: "create", title: "Αφίσα", w: 300, h: 400, n: 1 }])[0], 10);
  const docs = [body, spread, ebook, other];
  // the Gate: folder and joinset
  const env = (notes) => ({ now: 20, docs, pub: null, notes });
  assert.equal(CMD.apply(body, steps([{ op: "folder", to: "Βιβλία/Βυθός" }])[0], env([])), 1);
  assert.equal(O.folderOf(body), "Βιβλία/Βυθός");
  assert.equal(CMD.apply(body, steps([{ op: "folder", to: "Βιβλία/Βυθός" }])[0], env([])), 0, "nothing changed");
  assert.equal(CMD.apply(spread, steps([{ op: "joinset", with: "Βυθός" }])[0], env([])), 1);
  assert.equal(spread.setup.ext.set, body.id);
  assert.equal(O.folderOf(spread), "Βιβλία/Βυθός", "it goes where its set is");
  const notes = [];
  assert.equal(CMD.apply(other, steps([{ op: "joinset", with: "Κανένα" }])[0], env(notes)), 0);
  assert.match(notes[0], /no other document is called/);
  const g = O.groups(docs.map((d) => ({ id: d.id, name: d.name, pages: d.pages.length, m: 1, setup: { w: d.setup.w, h: d.setup.h }, ly: O.info(d) })));
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].docs.map((x) => [x.id === body.id ? "body" : x.id === spread.id ? "spread" : "ebook", x.role]), [["body", "body"], ["ebook", "alternate"], ["spread", "cover"]]);
  assert.equal(g[0].folder, "Βιβλία/Βυθός");
  // designs folder picks the documents in a folder (and below)
  const idx = { docs: docs.map((d) => ({ id: d.id, name: d.name, ly: O.info(d) })) };
  const tg = CMD.targets(idx, null, "", "folder", "βιβλία");
  assert.equal(tg.ok, true);
  assert.deepEqual(tg.docs.map((d) => d.name).sort(), ["Βυθός", "Βυθός ανάπτυγμα"]);
  assert.match(CMD.targets(idx, null, "", "folder", "Άλλο").err, /no document is in a folder/);
  // leaving the set
  assert.equal(CMD.apply(spread, steps([{ op: "joinset", with: "" }])[0], env([])), 1);
  assert.equal(spread.setup.ext.set, "-", "it stands alone");
  // the home: folders, sets, roles, the move menu
  const L = require("fs").readFileSync(path.join(ROOT, "layout/layout.js"), "utf8");
  assert.match(L, /function folderMenu\(d, anchor, sets\)/);
  assert.match(L, /a document moves with its whole set/);
  assert.match(CMD.GUIDE, /\nfolder: the document's folder/);
  assert.match(CMD.GUIDE, /\njoinset: puts the document in the set/);
});

// «99 μικρές ιστορίες» (Γλαρόλυκοι, 2026-12-08): L1 combine of doc: parts,
// L2 any document as an e-book's cover and back, L3 an alternate that only grows wider
const fs = require("fs");
const ALT = require(path.join(ROOT, "layout/altlayout.js"));
const OUTP = require(path.join(ROOT, "layout/outprof.js"));
function docOf(name, n, w, h) {
  const d = M.newDoc({ w: (w || 140) * MM, h: (h || 200) * MM, pages: n || 1 });
  d.name = name;
  return d;
}
function withBox(d, pg) { d.items.push({ id: "it-" + d.name.length + "-" + d.items.length, m: 1, t: "rect", pg: (pg || d.pages[0]).id, x: 10, y: 20, w: 30, h: 40, z: 16 }); return d; }

test("L1: combine runs its parts in Layout, finds doc: parts by name or id, says which part is missing, and takes the place of a lone empty page", () => {
  assert.match(fs.readFileSync(path.join(ROOT, "layout/assist.js"), "utf8"), /PRO_ASYNC = \{[^}]*combine: 1/);
  const front = withBox(docOf("99 · Εξώφυλλο ebook")), body = withBox(docOf("99 · Βιβλίο", 6)), back = withBox(docOf("99 · Οπισθόφυλλο ebook"));
  const eb = docOf("99 · ebook");
  const docs = [front, body, back, eb], notes = [];
  const [st] = steps([{ op: "combine", parts: ["doc:99 · Εξώφυλλο ebook", "doc:" + body.id, "doc:99 · Οπισθόφυλλο ebook", "doc:Nobody"] }]);
  const n = CMD.apply(eb, st, { now: 5, docs, notes, parts: [], grey: {} });
  assert.equal(n, 8);
  assert.equal(M.pagesInOrder(eb).length, 8, "the empty first page made way");
  assert.ok(notes.some((x) => /combine part 4: no other Layout document is called "Nobody" \(noDoc\)/.test(x)), notes.join(" | "));
  assert.ok(notes.some((x) => /one empty page made way/.test(x)));
  // a page with something on it stays
  const eb2 = withBox(docOf("99 · ebook 2"));
  CMD.apply(eb2, steps([{ op: "combine", parts: ["doc:99 · Βιβλίο"] }])[0], { now: 6, docs: docs.concat([eb2]), notes: [], parts: [], grey: {} });
  assert.equal(M.pagesInOrder(eb2).length, 7);
});

test("L2: an e-book edition takes any document as its cover and a back cover; print editions refuse back_doc", () => {
  const cov = docOf("Front"), bk = docOf("Back"), book = docOf("Book", 4), notes = [];
  const [st] = steps([{ op: "edition", act: "set", edition: "ebook", kind: "ebook", cover_doc: "Front", back_doc: bk.id }]);
  assert.equal(PRO.setEdition(book, st, 5, { docs: [cov, bk, book] }, notes), 1);
  const e = OUTP.list(book).filter((p) => p.k === "ebook")[0];
  assert.equal(e.cover, cov.id);
  assert.equal(e.back, bk.id);
  assert.deepEqual(OUTP.info(book).cov.sort(), [cov.id, bk.id].sort(), "both join the book's set");
  const n2 = [];
  PRO.setEdition(book, steps([{ op: "edition", act: "set", edition: "print", back_doc: "Back" }])[0], 6, { docs: [cov, bk, book] }, n2);
  assert.ok(n2.indexOf("backDocEbook") >= 0);
  assert.ok(!OUTP.list(book).filter((p) => p.k === "print")[0].back);
});

test("L3: an alternate that only grows wider keeps every frame's size and centres the content", () => {
  const cov = docOf("Cover", 1, 285.9, 210);
  cov.items.push({ id: "it-a", m: 1, t: "img", pg: cov.pages[0].id, x: 20, y: 30, w: 300, h: 500, z: 16, ext: { bf: { x: 0, y: 0, w: 310, h: 520 } } });
  cov.items.push({ id: "it-b", m: 1, t: "rect", pg: cov.pages[0].id, x: 450, y: 60, w: 200, h: 80, z: 32 });
  const alt = ALT.make(cov, { w: 425.9 * MM, h: 210 * MM, label: "Flaps", now: 5 });
  const dx = 70 * MM;
  const at = (t) => alt.items.filter((i) => i.t === t)[0];
  [["img", 20, 30, 300, 500], ["rect", 450, 60, 200, 80]].forEach(([id, x, y, w, h]) => {
    const it = at(id);
    assert.ok(Math.abs(it.x - (x + dx)) < 0.01 && Math.abs(it.y - y) < 0.01, id + " moved by the half difference");
    assert.ok(Math.abs(it.w - w) < 0.01 && Math.abs(it.h - h) < 0.01, id + " keeps its size");
  });
  assert.ok(Math.abs(at("img").ext.bf.x - dx) < 0.01);
  assert.ok(Math.abs(alt.setup.w - 425.9 * MM) < 0.01 && Math.abs(alt.setup.h - 210 * MM) < 0.01);
});

test("P2 (Chris 2026-12-08 «Και σετ ανά φάκελο»): the documents of one folder are one set; a move takes only what is linked", () => {
  const e = (id, f, extra) => Object.assign({ id, name: id, pages: 4, m: 1, setup: { w: 400, h: 600 }, ly: Object.assign({ k: "doc", f }, extra || {}) });
  const list = [e("body", "Βιβλία/99"), e("front", "Βιβλία/99"), e("back", "Βιβλία/99"), e("poster", "Αφίσες"), e("loose", "")];
  const gs = OUTP.groups(list);
  assert.equal(gs.length, 1);
  assert.deepEqual(gs[0].docs.map((x) => x.id).sort(), ["back", "body", "front"]);
  assert.equal(gs[0].folder, "Βιβλία/99");
  assert.equal(OUTP.groups(list, { folder: false }).length, 0, "without the folder, nothing links them");
  const src = fs.readFileSync(path.join(ROOT, "layout/layout.js"), "utf8");
  assert.match(src, /function linkedSet\(d\)[\s\S]{0,300}folder: false/);
});

test("P3 (Chris 2026-12-08 «Ναι, με κάρτα»): delete goes alone, counts as removals and is always asked on the device, naming each document", () => {
  bad([{ op: "delete" }, { op: "fit" }], /delete goes alone/);
  const a = docOf("99 · ebook", 1), b = docOf("99 · ebook (νέο)", 1);
  const pv = CMD.preview({ docs: [a, b] }, [a.id, b.id], steps([{ op: "delete" }]));
  assert.equal(pv.del, 1);
  assert.equal(pv.rm, 2, "two removals: the owner is asked");
  assert.deepEqual(pv.per.map((x) => [x.name, x.pages]), [["99 · ebook", 1], ["99 · ebook (νέο)", 1]]);
  // an index entry (pages as a number)
  const pv2 = CMD.preview({ docs: [{ id: a.id, name: "X", pages: 12, m: 5 }] }, [a.id], steps([{ op: "delete" }]));
  assert.deepEqual([pv2.per[0].pages, pv2.per[0].m], [12, 5]);
  assert.equal(CMD.apply(a, steps([{ op: "delete" }])[0], { now: 5, notes: [] }), 0, "apply never deletes; assist.js does, after the owner's Delete");
  const as = fs.readFileSync(path.join(ROOT, "assistant/assistant.js"), "utf8");
  assert.match(as, /s\.op === "delete"/);
  assert.match(as, /g\.askDelete\(Math\.max\(1, nDel\), delDocs \? \{ docs: delDocs/);
  assert.match(as, /this orOS cannot ask\. Nothing was deleted/);
  const lay = fs.readFileSync(path.join(ROOT, "layout/assist.js"), "utf8");
  assert.match(lay, /chk\.steps\[0\]\.op === "delete"[\s\S]{0,600}LY\.deleteDoc\(id\)/);
  for (const f of ["translations.js", "i18n/de/shell.js"]) assert.match(fs.readFileSync(path.join(ROOT, f), "utf8"), /"gate\.del\.docs":/);
});

// Chris 2026-12-08: one book is one set (its name, roles by the part's
// words, the body as main), a set's own name, leaving, the Gate card
test("Layout sets: a book's documents by name, the set's name, the Gate asks first", () => {
  const O = require(path.join(ROOT, "layout/outprof.js"));
  const fs = require("fs");
  const E = (id, name, w, h, pages, ly) => ({ id, name, pages, m: 1, setup: { w, h }, ly: Object.assign({ k: "doc" }, ly || {}) });
  const es = [E("a", "99 μικρές ιστορίες · Βιβλίο", 140, 210, 108, { eds: [1] }), E("b", "99 μικρές ιστορίες · Εξώφυλλο · Με αυτιά (δοκιμή)", 426, 210, 1, { a: "c" }),
    E("d", "99 μικρές ιστορίες · ebook (νέο)", 140, 210, 1), E("f", "99 μικρές ιστορίες · Οπισθόφυλλο ebook", 140, 210, 1), E("c", "99 μικρές ιστορίες · Εξώφυλλο", 286, 210, 1, { k: "cover" }),
    E("h", "99 μικρές ιστορίες · Σώμα", 140, 210, 381), E("i", "Στην καρδιά του βυθού - Εξώφυλλο βιβλίου", 363, 250, 2, { k: "cover" }),
    E("k", "Στην καρδιά του βυθού - Σώμα", 180, 250, 42, { eds: [1] }), E("l", "Στην καρδιά του βυθού (ψηφιακό)", 180, 250, 46, { eds: [1] }),
    E("u1", "", 100, 100, 1), E("u2", "Untitled", 100, 100, 1), E("u3", "Untitled", 100, 100, 1), E("z", "Αφίσα", 300, 400, 1)];
  const g = O.groups(es);
  assert.equal(g.length, 2, "two books, nothing else");
  const book = g.filter((x) => x.docs.length === 6)[0], deep = g.filter((x) => x.docs.length === 3)[0];
  assert.equal(book.name, "99 μικρές ιστορίες");
  assert.equal(book.main, "a", "a body with editions");
  assert.deepEqual(Object.fromEntries(book.docs.map((x) => [x.id, x.role])), { a: "body", h: "body", d: "alternate", b: "cover", c: "cover", f: "cover" });
  assert.equal(deep.name, "Στην καρδιά του βυθού");
  assert.equal(deep.main, "k", "the body, not the digital one with more pages");
  assert.equal(deep.docs.filter((x) => x.id === "l")[0].role, "alternate");
  // its own name wins; leaving ("-") joins nothing by name
  es[0].ly.sn = "Οι 99";
  assert.equal(O.groups(es).filter((x) => x.main === "a")[0].name, "Οι 99");
  es[5].ly.solo = 1;
  assert.ok(!O.groups(es).some((x) => x.docs.some((y) => y.id === "h")));
  const setup = { w: 1, h: 1 };
  O.setName(setup, "  Οι   99 ");
  assert.equal(setup.ext.setn, "Οι 99");
  O.setSet(setup, "-");
  assert.equal(O.info({ id: "x", setup }).solo, 1);
  assert.equal(O.info({ id: "x", setup }).sn, "Οι 99");
  O.setName(setup, "");
  assert.equal(setup.ext.setn, undefined);
  // setname through the commands
  const body = PRO.makeDoc(steps([{ op: "create", title: "Βυθός", w: 180, h: 250, n: 2 }])[0], 10);
  assert.equal(CMD.apply(body, steps([{ op: "setname", name: "Στην καρδιά του βυθού" }])[0], { now: 20, docs: [body], pub: null, notes: [] }), 1);
  assert.equal(body.setup.ext.setn, "Στην καρδιά του βυθού");
  assert.match(CMD.GUIDE, /\nsetname: the name of the document's set/);
  // the home: rows as tall as their cards (desktop scrolling), the set's rename
  const css = fs.readFileSync(path.join(ROOT, "layout/layout.css"), "utf8");
  assert.match(css, /\.docs \{[^}]*grid-auto-rows: max-content/);
  const L = fs.readFileSync(path.join(ROOT, "layout/layout.js"), "utf8");
  assert.match(L, /iconBtn\("edit", t\("set\.rename"\), "set-ren"\)/);
  assert.match(L, /O\.setName\(x\.setup, v\)/);
  // the Gate: moving, renaming and sets are asked on the device
  const as = fs.readFileSync(path.join(ROOT, "assistant/assistant.js"), "utf8");
  assert.match(as, /var ORG = \{ rename: 1, folder: 1, joinset: 1, setname: 1 \}/);
  assert.match(as, /g\.askDelete\(orgDocs\.length, \{ docs: orgDocs, chg:/);
  const gt = fs.readFileSync(path.join(ROOT, "gate/gate.js"), "utf8");
  assert.match(gt, /tr\(chg \? "gate\.chg\.title" : "gate\.del\.title"\)/);
  for (const f of ["translations.js", "i18n/de/shell.js"]) for (const k of ["title", "body", "no", "yes", "op.rename", "op.folder", "op.joinset", "op.setname"]) assert.match(fs.readFileSync(path.join(ROOT, f), "utf8"), new RegExp('"gate\\.chg\\.' + k.replace(".", "\\.") + '":'), f + " " + k);
});
