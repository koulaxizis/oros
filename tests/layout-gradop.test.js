// LY-GRADOP (2026-12-26): a gradient's stop opacity (Layout op1/op2,
// Atelier stops) reaches the PDF as a soft mask: a luminosity SMask whose
// DeviceGray shading has the same geometry as the colour shading. Before,
// the bands came out opaque and hid the picture beneath (e-book
// «Στην καρδιά του βυθού», page 1). PDF/X-4 keeps the mask (CMYK too),
// PDF/X-1a reports it as transparency.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const ROOT = path.join(__dirname, "..");
const M = require(path.join(ROOT, "designkit/model.js"));
const P = require(path.join(ROOT, "designkit/pdf.js"));
const PRO = require(path.join(ROOT, "layout/pro.js"));
const X = require(path.join(ROOT, "designkit/pdfx.js"));
global.window = global.window || global;
const { jsPDF } = require(path.join(ROOT, "vendor/jspdf.umd.min.js"));
const PDFLib = require(path.join(ROOT, "vendor/pdf-lib/pdf-lib.min.js"));
const icc = fs.readFileSync(path.join(ROOT, "vendor/icc/ISOcoated_v2_eci.icc"));
const srgb = fs.readFileSync(path.join(ROOT, "vendor/icc/sRGB_IEC61966-2-1.icc"));

const BOOK = { title: "Στην καρδιά του βυθού", w: 180, h: 250, u: "mm", n: 1, facing: 0, side: "right", mm: 3, bt: -1, bb: -1, bi: -1, bo: -1, slug: 0, t: -1, b: -1, i: -1, o: -1, ncol: 1, gut: 5, grid: 0, color: "rgb", icc: "" };
function book(stops, more) {
  const d = PRO.makeDoc(BOOK, 10);
  const pg = M.pagesInOrder(d)[0];
  d.swatches.push({ id: "sw-navy", m: 1, name: "Navy", mode: "rgb", v: [10, 30, 60] }, { id: "sw-sea", m: 1, name: "Sea", mode: "rgb", v: [26, 111, 176] });
  d.items.push({ id: "it-bg", m: 1, t: "rect", pg: pg.id, x: 10, y: 10, w: 400, h: 600, fill: "sw-sea", z: 1 });
  d.items.push(Object.assign({ id: "it-g", m: 1, t: "rect", pg: pg.id, x: 60, y: 100, w: 300, h: 120, gr: { k: "l", st: stops }, z: 2 }, more || {}));
  return M.normDoc(d);
}
const bytesOf = (doc) => Buffer.from(P.build(doc, { bleed: false }, { jsPDF }).output("arraybuffer"));
const text = (b) => b.toString("latin1");
function pageText(b) {
  const m = /\n4 0 obj\n<<\n\/Length (\d+)[\s\S]*?stream\r?\n/.exec(text(b));
  const at = m.index + m[0].length;
  return zlib.inflateSync(b.subarray(at, at + Number(m[1]))).toString("latin1");
}

test("opaque stops: no soft mask, the PDF stays as it was", () => {
  const b = bytesOf(book([[0, "sw-navy"], [1, "sw-sea", 100]]));
  assert.equal(text(b).slice(0, 8), "%PDF-1.3");
  assert.doesNotMatch(text(b), /\/SMask/);
  assert.doesNotMatch(pageText(b), /\/OSM\d+ gs/);
});

test("stop opacity: a luminosity soft mask with the same shading in grey", () => {
  const b = bytesOf(book([[0, "sw-navy", 100], [1, "sw-navy", 0]], { rot: 30 }));
  const s = text(b);
  assert.equal(s.slice(0, 8), "%PDF-1.4", "a soft mask is PDF 1.4");
  const colour = /\/ShadingType 2\s*\/ColorSpace \/DeviceRGB\s*\/Coords \[([^\]]+)\]/.exec(s);
  const grey = /\/ShadingType 2 \/ColorSpace \/DeviceGray \/Coords \[([^\]]+)\] \/Function << \/FunctionType 2 \/Domain \[0 1\] \/C0 \[1\] \/C1 \[0\] \/N 1 >>/.exec(s);
  assert.ok(colour && grey, "both shadings");
  assert.deepEqual(grey[1].split(/\s+/).map(Number), colour[1].trim().split(/\s+/).map(Number), "same geometry");
  assert.match(s, /\/Type \/XObject \/Subtype \/Form \/FormType 1 \/BBox \[59 99 361 221\] \/Group << \/Type \/Group \/S \/Transparency \/CS \/DeviceGray >>/);
  assert.match(s, /<< \/Type \/ExtGState \/SMask << \/Type \/Mask \/S \/Luminosity \/G \d+ 0 R >> >>/);
  assert.match(s, /\/ExtGState <<[^>]*\/OSM1 \d+ 0 R/, "in the page resources");
  // set after jsPDF's flip and the rotation, before the outline and the sh
  assert.match(pageText(b), / cm\nq\nq\n1\. 0\. 0\. -1\. 0\. [\d.]+ cm\n\/OSM1 gs\n[\s\S]*\/Sh1 sh/);
});

test("several stops: stitched, a hard stop stays hard, missing ends hold", () => {
  const s = text(bytesOf(book([[0.2, "sw-navy", 0], [0.5, "sw-navy", 100], [0.5, "sw-sea", 40], [0.9, "sw-sea", 40]])));
  const m = /\/ColorSpace \/DeviceGray [^\n]*\/Function << \/FunctionType 3 \/Domain \[0 1\] \/Functions \[(.*?)\] \/Bounds \[(.*?)\] \/Encode \[(.*?)\] >>/.exec(s);
  assert.ok(m, "stitching function");
  const fns = m[1].match(/\/C0 \[[\d.]+\] \/C1 \[[\d.]+\]/g);
  assert.deepEqual(fns, ["/C0 [0] /C1 [0]", "/C0 [0] /C1 [1]", "/C0 [0.4] /C1 [0.4]", "/C0 [0.4] /C1 [0.4]"]);
  assert.equal(m[2], "0.2 0.5 0.9");
  assert.equal(m[3], "0 1 0 1 0 1 0 1");
});

test("a radial gradient and a shadow pass: the mask follows the shading, a shadow gets none", () => {
  const d = book([[0, "sw-navy", 100], [1, "sw-navy", 20]]);
  d.items.find((x) => x.id === "it-g").gr.k = "r";
  const s = text(bytesOf(d));
  assert.match(s, /\/ShadingType 3 \/ColorSpace \/DeviceGray \/Coords \[[^\]]+\] \/Function << \/FunctionType 2 \/Domain \[0 1\] \/C0 \[1\] \/C1 \[0.2\]/);
  const sh = book([[0, "sw-navy", 100], [1, "sw-navy", 0]], { fx: { sh: { x: 3, y: 3, b: 0, c: "", o: 50 } } });
  assert.equal((text(bytesOf(sh)).match(/\/S \/Luminosity/g) || []).length, 1, "only the item itself is masked");
});

test("PDF/X-4 (also CMYK) keeps the mask valid; PDF/X-1a reports transparency", async () => {
  const b = new Uint8Array(bytesOf(book([[0, "sw-navy", 100], [1, "sw-navy", 0]])));
  const r = await X.make(PDFLib, b, { icc, srgb, cmyk: true, now: Date.UTC(2026, 11, 26) });
  assert.deepEqual(r.problems, []);
  const out = await PDFLib.PDFDocument.load(r.bytes, { updateMetadata: false });
  const N = PDFLib.PDFName.of;
  let grey = 0, cmyk = 0, rgb = 0, masks = 0;
  out.context.enumerateIndirectObjects().forEach(([, o]) => {
    const d = o && o.dict ? o.dict : o;
    if (!d || typeof d.get !== "function") return;
    if (d.get(N("SMask")) && d.get(N("Type")) === N("ExtGState")) masks++;
    if (!d.get(N("ShadingType"))) return;
    const cs = d.get(N("ColorSpace"));
    if (cs === N("DeviceGray")) grey++; else if (cs === N("DeviceCMYK")) cmyk++; else if (cs === N("DeviceRGB")) rgb++;
  });
  assert.equal(masks, 1, "the soft mask is still there");
  assert.equal(grey, 1, "the mask's shading stays grey (luminosity is not ink)");
  assert.equal(cmyk, 1); assert.equal(rgb, 0);
  const x1a = await X.make(PDFLib, b, { icc, x1a: true, now: Date.UTC(2026, 11, 26) });
  assert.ok(x1a.problems.some((p) => p.code === "transparency"));
});
