// Layout Γ (Chris 2026-11-29, consolidated spec): Γ4 rot in degrees on
// frame and framemod, Γ6 colour fields as swatch name or cmyk(...), the
// swatch command, pure black text as black ink alone in print export,
// Γ7 pictures kept up to 6000 px (keep_full: the original), place fit
// frame.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const M = require(path.join(ROOT, "designkit/model.js"));
const PRO = require(path.join(ROOT, "layout/pro.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));
const PDFX = require(path.join(ROOT, "designkit/pdfx.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

function steps(list) { const c = CMD.check(list); assert.ok(c.ok, c.err); return c.steps; }
function book() { return PRO.makeDoc(steps([{ op: "create", title: "Βυθός", w: 140, h: 210, n: 2 }])[0], 10); }

test("Γ4: rot on a new frame and on framemod, around the centre, normalised", () => {
  assert.equal(PRO.rotOf(270), -90);
  assert.equal(PRO.rotOf(-270), 90);
  assert.equal(PRO.rotOf(180), 180);
  assert.equal(PRO.rotOf(-180), 180);
  assert.equal(PRO.rotOf(45.04), 45);
  const d = book();
  const [st] = steps([{ op: "frame", page: 1, x: 10, y: 20, w: 100, h: 10, lines: ["ΒΥΘΟΣ"], rot: 90 }]);
  CMD.apply(d, st, { now: 20 });
  const it = d.items.filter((x) => x.t === "text").pop();
  assert.equal(it.rot, 90);
  const box = [it.x, it.y, it.w, it.h];
  const [m1] = steps([{ op: "framemod", frame: it.id, rot: -45 }]);
  assert.equal(CMD.apply(d, m1, { now: 30 }), 1);
  assert.equal(it.rot, -45);
  assert.deepEqual([it.x, it.y, it.w, it.h], box, "x y w h stay: the frame turns around its centre");
  const [m2] = steps([{ op: "framemod", frame: it.id, rot: 0 }]);
  CMD.apply(d, m2, { now: 40 });
  assert.equal(it.rot, 0);
  const [m3] = steps([{ op: "framemod", frame: it.id, x: 12 }]);
  CMD.apply(d, m3, { now: 50 });
  assert.equal(it.rot, 0, "rot left out = as it is");
  assert.ok(!CMD.check([{ op: "framemod", frame: it.id, rot: 400 }]).ok || steps([{ op: "framemod", frame: it.id, rot: 400 }])[0].rot <= 360);
});

test("Γ6: ink fields take a hex colour, cmyk(...) or a swatch name", () => {
  const ok = (v) => CMD.check([{ op: "framemod", frame: "it-a", fill: v }]);
  assert.equal(ok("#1A6FB0").steps[0].fill, "#1a6fb0");
  assert.equal(ok("cmyk( 0, 0, 0, 100 )").steps[0].fill, "cmyk(0,0,0,100)");
  assert.equal(ok("Βυθός μπλε").steps[0].fill, "Βυθός μπλε");
  assert.equal(ok("cmyk(0,0,0,120)").steps[0].fill, "", "out of 0-100: left as it is");
  assert.equal(CMD.check([{ op: "swatch", name: "x", value: "cmyk(0,0,0,120)" }]).ok, false, "a swatch needs a valid value");
  const ink = PRO.inkOf("cmyk(100, 40, 0, 10)");
  assert.deepEqual(ink, { mode: "cmyk", v: [100, 40, 0, 10] });
  assert.equal(PRO.inkOf("#00ff00").mode, "rgb");
  assert.equal(PRO.inkOf("μπλε"), null);
});

test("Γ6: swatch makes or changes a named colour; frames use it by name", () => {
  const d = book();
  const [s1] = steps([{ op: "swatch", name: "Βυθός μπλε", value: "cmyk(100,40,0,10)" }]);
  assert.equal(CMD.apply(d, s1, { now: 20 }), 1);
  const sw = d.swatches.find((w) => w.name === "Βυθός μπλε");
  assert.deepEqual([sw.mode, sw.v], ["cmyk", [100, 40, 0, 10]]);
  assert.equal(CMD.apply(d, s1, { now: 21 }), 0, "the same value changes nothing");
  const [s2] = steps([{ op: "swatch", name: "Βυθός μπλε", value: "#003366" }]);
  assert.equal(CMD.apply(d, s2, { now: 22 }), 1);
  assert.deepEqual([sw.mode, sw.v, sw.m], ["rgb", [0, 51, 102], 22]);
  const n = d.swatches.length;
  const [f] = steps([{ op: "frame", page: 1, lines: ["x"], fill: "Βυθός μπλε" }]);
  CMD.apply(d, f, { now: 30 });
  const it = d.items.filter((x) => x.t === "text").pop();
  assert.equal(it.fill, sw.id, "a swatch by its name");
  assert.equal(d.swatches.length, n);
  const [g] = steps([{ op: "framemod", frame: it.id, fill: "cmyk(0,0,0,100)" }]);
  CMD.apply(d, g, { now: 40 });
  const k = d.swatches.find((w) => w.id === it.fill);
  assert.deepEqual([k.mode, k.v], ["cmyk", [0, 0, 0, 100]]);
  CMD.apply(d, steps([{ op: "framemod", frame: it.id, fill: "cmyk(0,0,0,100)" }])[0], { now: 50 });
  assert.equal(d.swatches.filter((w) => w.mode === "cmyk" && w.v[3] === 100).length, 1, "made once");
  assert.equal(CMD.apply(d, steps([{ op: "swatch", name: "x", value: "cmyk(1,2,3,4)" }])[0], { now: 60 }), 1);
  assert.ok(CMD.ORDER.indexOf("swatch") > CMD.ORDER.indexOf("framemod"));
});

test("Γ6: pure black text is black ink alone in print export, other black keeps the conversion", () => {
  const conv = () => [0.75, 0.68, 0.67, 0.9];          // a profile's rich black
  const src = "BT /F1 10 Tf 0 0 0 rg (A) Tj ET 0 0 0 rg 0 0 10 10 re f BT 0.2 0 0 rg (B) Tj ET";
  const r = PDFX.recolor(src, conv);
  assert.match(r.text, /BT \/F1 10 Tf 0 0 0 1 k \(A\) Tj ET/);
  assert.match(r.text, /ET 0\.75 0\.68 0\.67 0\.9 k 0 0 10 10 re f/, "a black rectangle is not text: converted as before");
  assert.match(r.text, /BT 0\.75 0\.68 0\.67 0\.9 k \(B\)/);
});

test("Γ7: pictures are kept up to 6000 px, keep_full keeps the original, small canvases get a retry", () => {
  global.window = global;
  delete require.cache[path.join(ROOT, "designkit/assets.js")];
  require(path.join(ROOT, "designkit/assets.js"));
  const A = global.orosDK.assets;
  assert.equal(A.MAX_SIDE, 6000);
  assert.equal(A.OLD_SIDE, 3500, "LY_SLA.shrunk still finds pictures cut before");
  assert.equal(A.scaleFor(4000, 3000), 1);
  assert.equal(A.scaleFor(9000, 6000), 6000 / 9000);
  assert.equal(A.scaleFor(9000, 6000, { keep_full: 1 }), 1);
  const big = A.scaleFor(20000, 20000, { keep_full: 1 });
  assert.ok(20000 * 20000 * big * big <= A.FULL_AREA + 1);
  const safe = A.scaleFor(9000, 6000, { keep_full: 1, area: A.SAFE_AREA });
  assert.ok(9000 * 6000 * safe * safe <= A.SAFE_AREA + 1);
  delete global.window; delete global.orosDK;
  for (const op of ["images", "place", "picture"]) assert.deepEqual(CMD.CATALOG[op].args.keep_full, { t: "bool", def: 0 }, op);
  const pa = read("layout/proassist.js");
  assert.match(pa, /A\.importFile\(new File\(\[blob\], name, \{ type: blob\.type \|\| "" \}\), keep \? \{ keep_full: 1 \} : undefined\)/);
  assert.match(pa, /importPath\(p, st\.keep_full\)/);
  assert.match(pa, /importPath\(pp, st\.keep_full\)/);
});

test("place fit frame: the frame takes the picture's proportions from w", () => {
  const d = book();
  const pic = { a: "c".repeat(64) + ".png", iw: 2000, ih: 1000, nm: "logo.png" };
  const [st] = steps([{ op: "place", path: "Claude/logo.png", page: 1, x: 10, y: 10, w: 40, h: 40, fit: "frame" }]);
  CMD.apply(d, st, { now: 20, pic });
  const it = d.items.filter((x) => x.t === "img").pop();
  assert.ok(Math.abs(it.h - it.w / 2) < 0.01, "h from the picture: 2:1");
});

test("Γ8: a cover spread for any trim, the spine from pages × the paper per sheet, guides, the inside of the cover", () => {
  const CV = require(path.join(ROOT, "designkit/cover.js"));
  const [st] = steps([{ op: "create", title: "Στην καρδιά του βυθού", w: 165, h: 235, cover: true, book_pages: 240, sheet: 0.115, inner: true, mm: 5 }]);
  assert.equal(st.sheet, 0.115, "three decimals kept");
  assert.equal(PRO.coverSpine(st), 14.3, "240 pages = 120 sheets × 0.115 + 0.5");
  const d = PRO.makeDoc(st, 5);
  const cx = d.setup.ext.cover;
  assert.deepEqual([cx.w, cx.h, cx.spine, cx.sheet, cx.pages, cx.inner], [165, 235, 14.3, 0.115, 240, 1]);
  assert.ok(Math.abs(d.setup.w - (2 * 165 + 14.3) * CV.MM) < 0.01, "back + spine + front");
  const [p1, p2] = M.pagesInOrder(d);
  const g1 = d.guides.filter((g) => g.pg === p1.id).map((g) => g.p).sort((a, b) => a - b);
  const g2 = d.guides.filter((g) => g.pg === p2.id).map((g) => g.p).sort((a, b) => a - b);
  assert.deepEqual(g1.map((x) => Math.round(x / CV.MM * 10) / 10), [165, 179.3], "the spine's two folds");
  assert.deepEqual(g2.map((x) => Math.round(x * 100)), g1.map((x) => Math.round(x * 100)), "inside: the same folds (a symmetric wrap)");
  assert.equal(d.items.filter((it) => it.pg === p2.id).length, 0, "the inside starts empty");
  const typed = steps([{ op: "create", w: 140, h: 210, cover: true, book_pages: 240, paper: "silk150", spine: 16 }])[0];
  assert.equal(PRO.coverSpine(typed), 16, "the printer's figure wins");
  assert.equal(PRO.coverSpine(steps([{ op: "create", w: 140, h: 210, cover: true, book_pages: 240, paper: "silk150" }])[0]), 14.3);
  const P = require(path.join(ROOT, "publish/core.js"));
  assert.ok(read("publish/core.js").includes("sht: num(raw.sht, 0, 1, 3)"), "Publishing keeps the paper per sheet per format");
  assert.ok(read("publish/app.js").includes("spine: f.sp || 0, sheet: f.sht || 0"), "and hands it to the cover");
  assert.ok(P);
});

test("Γ9: combine puts a cover, another document's pages and a PDF's pages together, in order", () => {
  assert.deepEqual(PRO.combinePart("doc:Βυθός σώμα#2-3"), { doc: "Βυθός σώμα", path: "", from: 2, to: 3 });
  assert.deepEqual(PRO.combinePart("Claude/Βιβλία/back.pdf#4"), { doc: "", path: "Claude/Βιβλία/back.pdf", from: 4, to: 4 });
  assert.deepEqual(PRO.combinePart("Claude/front.png"), { doc: "", path: "Claude/front.png", from: 1, to: 0 });
  assert.match(CMD.check([{ op: "combine", parts: ["Claude/a.docx"] }]).err, /picture or a \.pdf/);
  assert.match(CMD.check([{ op: "combine", parts: ["../../etc"] }]).err, /doc:<name> or a file/);
  assert.equal(CMD.check([{ op: "combine", parts: [] }]).ok, false);
  // the body: a 3-page book whose story runs over two pages
  const body = book();
  body.id = "doc-body"; body.name = "Βυθός σώμα";
  const bo = M.pagesInOrder(body);
  body.stories.push({ id: "st-run", m: 1, h: [], paras: [{ ps: "ps-base", runs: [{ t: "Κείμενο" }] }] });
  body.items.push({ id: "it-t1", m: 1, t: "text", pg: bo[0].id, story: "st-run", seq: 1024, x: 40, y: 40, w: 300, h: 500, z: 1 });
  body.items.push({ id: "it-t2", m: 1, t: "text", pg: bo[1].id, story: "st-run", seq: 2048, x: 40, y: 40, w: 300, h: 500, z: 1 });
  const ebook = PRO.makeDoc(steps([{ op: "create", title: "eBook", w: 140, h: 210, n: 1 }])[0], 10);
  ebook.id = "doc-ebook";
  const cover = { a: "e".repeat(64) + ".jpg", iw: 1654, ih: 2480, nm: "front.jpg" };
  const pdfPage = (k) => ({ a: String(k).repeat(64) + ".png", iw: 1654, ih: 2480, nm: "back · " + k + ".png", pp: { f: "back.pdf", k: "pdf", p: k } });
  const [st] = steps([{ op: "combine", parts: ["Claude/front.jpg", "doc:σώμα", "Claude/back.pdf#1-2"], at: "start" }]);
  assert.equal(CMD.apply(JSON.parse(JSON.stringify(ebook)), st, { now: 20, docs: [body, ebook] }), 1 + 2 + 2, "preview: the pages to come");
  const n = CMD.apply(ebook, st, { now: 20, docs: [body, ebook], parts: [[cover], undefined, [pdfPage(1), pdfPage(2)]] });
  assert.equal(n, 5);
  const ord = M.pagesInOrder(ebook);
  assert.equal(ord.length, 5, "five new pages; the lone empty page made way (L1, Glarolykoi 2026-12-08)");
  const on = (pg) => ebook.items.filter((it) => it.pg === pg.id);
  assert.equal(on(ord[0])[0].a, cover.a);
  const t1 = on(ord[1])[0], t2 = on(ord[2])[0];
  assert.equal(t1.story, t2.story, "a story threaded over two pages stays one story");
  assert.equal(ebook.stories.filter((s) => s.id === t1.story).length, 1);
  assert.notEqual(t1.story, "st-run", "copied, not shared with the body document");
  assert.equal(on(ord[3])[0].ext.pp.p, 1);
  assert.equal(on(ord[4])[0].ext.pp.p, 2);
  assert.equal(on(ord[4])[0].fit, "fit", "proportional: the whole page");
  const miss = { notes: [] };
  CMD.apply(ebook, steps([{ op: "combine", parts: ["doc:δεν υπάρχει"] }])[0], Object.assign(miss, { now: 30, docs: [body], parts: [] }));
  assert.deepEqual(miss.notes, ["combine part 1: no other Layout document is called \"δεν υπάρχει\" (noDoc)"]);
  const pa = read("layout/proassist.js");
  assert.match(pa, /var FILE_OPS = \{[^}]*combine: 1 \}/);
  assert.match(pa, /LY\.io\.pageImage\(file, k\)/);
});

test("Δ1: cm as a document unit, lengths still stored in points", () => {
  assert.ok(Math.abs(M.PT_PER.cm - 10 * M.PT_PER.mm) < 1e-9);
  const d = PRO.makeDoc(steps([{ op: "create", w: 14, h: 21, u: "cm", n: 1 }])[0], 5);
  assert.equal(d.setup.unit, "cm");
  assert.ok(Math.abs(d.setup.w - 140 * M.PT_PER.mm) < 0.01, "14 cm = 140 mm, in points");
  assert.equal(M.normDoc(JSON.parse(JSON.stringify(d))).setup.unit, "cm", "kept by the model");
  const SM = require(path.join(ROOT, "layout/smart.js"));
  assert.equal(SM.fmt(140 * M.PT_PER.mm, "cm"), "14 cm");
  assert.ok(Math.abs(SM.nudge("cm") - 0.5 * M.PT_PER.mm) < 1e-9, "arrow keys: 0.5 mm");
  assert.match(read("layout/editor.js"), /var order = \["mm", "cm", "pt", "in"\]/);
  assert.match(read("layout/panels.js"), /\["cm", t\("unit\.cm"\)\]/);
  assert.match(read("layout/xout.js"), /s\.unit === "cm" \? "Centimeters"/);
});

test("Δ2: the aspect lock: on for pictures by default, kept on the frame, typed W or H keeps the shape", () => {
  assert.equal(PRO.ratioLocked({ t: "img" }), true);
  assert.equal(PRO.ratioLocked({ t: "text" }), false);
  assert.equal(PRO.ratioLocked({ t: "img", ext: { ar: 0 } }), false);
  assert.equal(PRO.ratioLocked({ t: "rect", ext: { ar: 1 } }), true);
  assert.equal(PRO.ratioLocked({ t: "line", ext: { ar: 1 } }), false);
  assert.deepEqual(PRO.sizeTyped({ w: 200, h: 100 }, "w", 100, true), { w: 100, h: 50 });
  assert.deepEqual(PRO.sizeTyped({ w: 200, h: 100 }, "h", 300, true), { w: 600, h: 300 });
  assert.deepEqual(PRO.sizeTyped({ w: 200, h: 100 }, "w", 100, false), { w: 100, h: 100 });
  const pn = read("layout/panels.js"), ed = read("layout/editor.js");
  assert.match(pn, /PRO\.sizeTyped\(it, d\[0\], val, PRO\.ratioLocked\(it\)\)/);
  assert.match(pn, /ar: locked \? 0 : 1/);
  assert.match(ed, /resizeTo\(w, !!e\.shiftKey !== window\.LayoutPro\.ratioLocked\(drag\.item\), tol\)/, "dragging a corner keeps it too, Shift frees it");
  for (const f of ["layout/layout.js", "i18n/de/layout.js"]) for (const k of ["props.ratio", "props.ratio.on", "props.ratio.off"]) assert.ok(read(f).includes('"' + k + '":'), f + " " + k);
});

test("Δ3: removing pages counts what is on them; empty pages ask nothing", () => {
  const d = book(); d.id = "doc-a"; d.name = "A";
  const o = M.pagesInOrder(d);
  d.stories.push({ id: "st-e", m: 1, h: [], paras: [{ ps: "ps-base", runs: [] }] }, { id: "st-f", m: 1, h: [], paras: [{ ps: "ps-base", runs: [{ t: "Λέξεις" }] }] });
  d.items.push({ id: "it-e", m: 1, t: "text", pg: o[0].id, story: "st-e", x: 0, y: 0, w: 10, h: 10, z: 1 });
  d.items.push({ id: "it-f", m: 1, t: "text", pg: o[1].id, story: "st-f", x: 0, y: 0, w: 10, h: 10, z: 1 });
  d.items.push({ id: "it-p", m: 1, t: "img", pg: o[1].id, x: 0, y: 0, w: 10, h: 10, z: 2 });
  const data = { docs: [d] };
  const empty = CMD.preview(data, ["doc-a"], steps([{ op: "delpages", first: 1 }]));
  assert.equal(empty.rm, 0, "an empty text frame is not a thing");
  const full = CMD.preview(data, ["doc-a"], steps([{ op: "delpages", first: 2 }]));
  assert.equal(full.rm, 1, "the text with words; the empty picture frame is not counted");
  const as = read("assistant/assistant.js");
  assert.match(as, /function delCount\(p\) \{ return p && p\.pv && typeof p\.pv\.rm === "number" \? p\.pv\.rm/);
  assert.match(as, /&& delCount\(p2\) > 0;/);
});

test("Δ4: the rotate handle below the frame, snapping to 0/45/90/180/270, 90° buttons and back to 0°", () => {
  assert.equal(PRO.rotSnap(2), 0);
  assert.equal(PRO.rotSnap(88), 90);
  assert.equal(PRO.rotSnap(-93.5), -90, "270");
  assert.equal(PRO.rotSnap(178), 180);
  assert.equal(PRO.rotSnap(47), 45);
  assert.equal(PRO.rotSnap(30), 30, "free between the snaps");
  assert.equal(PRO.rotSnap(31, true), 30, "Shift: 15° steps");
  const ed = read("layout/editor.js"), pn = read("layout/panels.js");
  assert.match(ed, /var rot = \[s\[0\] - ROT_OFF \* Math\.sin\(ang\), s\[1\] \+ ROT_OFF \* Math\.cos\(ang\)\];/, "below, on the south side");
  assert.match(ed, /if \(h\.k === "rot" && d <= \(touch \? 24 : 16\)\)/, "hit area at least 32 px across");
  assert.match(ed, /window\.LayoutPro\.rotSnap\(Math\.atan2\(w\[1\] - cy, w\[0\] - cx\) \* 180 \/ Math\.PI - 90, e\.shiftKey\)/);
  assert.match(ed, /drag\.kind !== "rotate"\)\) return;/, "the angle label even with measurements off");
  assert.match(pn, /\["\\u21ba", "props\.rotL", -90\], \["\\u21bb", "props\.rotR", 90\], \["0\\u00b0", "props\.rot0", null\]/);
});
