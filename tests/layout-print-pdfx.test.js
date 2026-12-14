// Layout print PDF for the printer (shared inbox GL-L5-PDFX and
// GL-L5-GAPS 24-26, magazine issue 5): a print edition is a PDF/X-4 with
// every colour and picture in the printer's CMYK (pdfx.js 1.3.0 pics),
// line art stays a lossless PNG at its own pixels (LY-LINEART), and a
// magazine's ISSN barcode (EAN-13 977… with the issue as EAN-2 add-on,
// LY-ISSN). Synthetic files only.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const X = require(path.join(ROOT, "designkit/pdfx.js"));
const CV = require(path.join(ROOT, "designkit/cover.js"));
const PRO = require(path.join(ROOT, "layout/pro.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));
const PDFLib = require(path.join(ROOT, "vendor/pdf-lib/pdf-lib.min.js"));
const icc = fs.readFileSync(path.join(ROOT, "vendor/icc/ISOcoated_v2_eci.icc"));
const srgb = fs.readFileSync(path.join(ROOT, "vendor/icc/sRGB_IEC61966-2-1.icc"));

function steps(list) { const c = CMD.check(list); assert.ok(c.ok, c.err); return c.steps; }
function bad(list, re) { const c = CMD.check(list); assert.equal(c.ok, false); assert.match(c.err, re); }

// a page with a 2×2 Flate RGB picture under a soft mask, a JPEG and an RGB fill
async function sample() {
  const P = PDFLib, doc = await P.PDFDocument.create(), ctx = doc.context, N = P.PDFName.of;
  const page = doc.addPage([200, 200]);
  page.node.set(N("TrimBox"), ctx.obj([0, 0, 200, 200]));
  const px = Uint8Array.from([255, 0, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0]);
  const mask = ctx.register(ctx.flateStream(Uint8Array.from([255, 255, 128, 255]), { Type: "XObject", Subtype: "Image", Width: 2, Height: 2, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
  const flate = ctx.register(ctx.flateStream(px, { Type: "XObject", Subtype: "Image", Width: 2, Height: 2, ColorSpace: "DeviceRGB", BitsPerComponent: 8, SMask: mask }));
  const jpeg = ctx.register(ctx.stream(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceRGB", BitsPerComponent: 8, Filter: "DCTDecode" }));
  page.node.set(N("Resources"), ctx.obj({ XObject: { Im1: flate, Im2: jpeg } }));
  page.node.set(N("Contents"), ctx.register(ctx.flateStream(Buffer.from("q 1 0 0 rg 20 20 10 10 re f Q q 100 0 0 100 0 0 cm /Im1 Do Q q 10 0 0 10 50 50 cm /Im2 Do Q", "latin1"))));
  return doc.save({ useObjectStreams: false });
}

test("pdfx 1.3.0: cmyk + pics makes a PDF/X-4 all in the printer's CMYK, soft masks kept, no transparency complaint", async () => {
  const r = await X.make(PDFLib, await sample(), {
    icc, srgb, cmyk: true, pics: true, now: Date.UTC(2026, 11, 14),
    decode: () => Promise.resolve({ w: 1, h: 1, data: Uint8Array.from([0, 0, 0, 255]) })
  });
  assert.equal(r.pdfx, "PDF/X-4");
  assert.equal(r.pictures, 2, "the Flate and the JPEG picture");
  assert.deepEqual(r.problems, [], "X-4 holds the soft mask");
  const out = await PDFLib.PDFDocument.load(r.bytes, { updateMetadata: false }), ctx = out.context, N = PDFLib.PDFName.of;
  let cmyk = 0, rgb = 0, masked = 0;
  ctx.enumerateIndirectObjects().forEach(([, o]) => {
    const d = o && o.dict;
    if (!d || d.get(N("Subtype")) !== N("Image")) return;
    const cs = d.get(N("ColorSpace"));
    if (cs === N("DeviceCMYK")) { cmyk++; if (d.get(N("SMask"))) masked++; }
    else if (cs !== N("DeviceGray")) rgb++;
  });
  assert.equal(cmyk, 2); assert.equal(rgb, 0); assert.equal(masked, 1, "the soft mask stays on the converted picture");
  const intents = out.catalog.lookup(N("OutputIntents"));
  assert.equal(intents.size(), 1, "the output intent");
  const pg = out.getPages()[0], text = Buffer.from(PDFLib.decodePDFRawStream(ctx.lookup(pg.node.get(N("Contents")))).decode()).toString("latin1");
  assert.doesNotMatch(text, /\brg\b/, "the red fill is CMYK too");
  // a picture that cannot be read stays sRGB (valid X-4) and is named
  const r2 = await X.make(PDFLib, await sample(), { icc, srgb, cmyk: true, pics: true, decode: () => Promise.resolve(null) });
  assert.ok(r2.problems.some((p) => p.code === "rgbImage"));
  assert.ok(!r2.problems.some((p) => p.code === "transparency" || p.code === "x1aImage"));
});

test("GL-L5-PDFX: a print edition and a CMYK document go through the CMYK PDF/X-4 (pdfout.js, io.js, the edition export)", () => {
  const po = read("layout/pdfout.js");
  assert.match(po, /printEd = !!\(prof && prof\.k === "print"\)/);
  assert.match(po, /x4 && inCmyk\) return pdfx\(doc0, bytes, \{ cmyk: true, pics: true \}\)/);
  assert.match(po, /opt\.decode = decodeJpeg; opt\.pics = !!o\.pics;/);
  assert.match(read("layout/io.js"), /if \(prof\.k !== "print"\) return blob;[\s\S]{0,200}pdfx\(doc, new Uint8Array\(r\[0\]\), \{ cmyk: true, pics: true \}\)/);
  assert.match(read("assistant/core.js"), /o\.cmyk = \{ colours: Math\.floor\(n\(rep\.cmyk\.colours\)\), pictures: Math\.floor\(n\(rep\.cmyk\.pictures\)\) \}/);
});

test("LY-LINEART (GAPS 26): line art is kept as PNG on import and in the PDF, never resampled", () => {
  const as = read("designkit/assets.js"), io = read("layout/io.js");
  assert.match(as, /hasAlpha\(ctx, cw, ch\) \|\| fewColours\(ctx, cw, ch\)/);
  assert.match(io, /var art = \/\\\.png\$\/\.test\(it\.a\) && !o\.noArt && lineArt\(img\)/);
  assert.match(io, /png && o\.jpg && !fe && !art && opaque/);
  assert.match(io, /if \(art\) cx\.imageSmoothingEnabled = false;/);
  // fewColours: run it on a fake context
  global.window = global.window || global;
  const src = as.match(/function fewColours\(ctx, w, h\) \{[\s\S]*?\n  \}\n/)[0];
  const few = new Function(src + "return fewColours;")();
  const ctx = (data) => ({ getImageData: () => ({ data }) });
  const bars = new Uint8ClampedArray(4 * 1000);
  for (let i = 0; i < 1000; i++) { const v = (i % 3) ? 0 : 255; bars.set([v, v, v, 255], i * 4); }
  assert.equal(few(ctx(bars), 1000, 1), true, "black and white bars");
  const photo = new Uint8ClampedArray(4 * 1000);
  for (let i = 0; i < 1000; i++) photo.set([i & 255, (i >> 8) * 40, 255 - (i & 255), 255], i * 4);
  assert.equal(few(ctx(photo), 1000, 1), false, "a photo has many colours");
});

test("LY-ISSN: ISSN check digit, EAN-13 977…, EAN-2 add-on", () => {
  assert.equal(CV.issn8("0317-8471"), "03178471");
  assert.equal(CV.issn8("ISSN 0317-8472"), "", "a wrong check digit");
  assert.equal(CV.issn8("2434-561X"), "2434561X", "check digit X");
  assert.equal(CV.issn13("0317-8471"), "9770317847001");
  assert.equal(CV.issn13("0317-8471", "05").slice(0, 12), "977031784705");
  assert.ok(CV.ean13(CV.issn13("0317-8471")), "a valid EAN-13");
  assert.equal(CV.ean2("05"), "01011" + "0001101" + "01" + "0111001", "05 mod 4 = 1: L G");
  assert.equal(CV.ean2("12"), "01011" + "0011001" + "01" + "0010011", "12 mod 4 = 0: L L");
  assert.equal(CV.ean2("5"), null);
  assert.match(CV.addonPath("05"), /^M/);
});

test("LY-ISSN: barcode issn + issue places a magazine barcode, the linked book ISBN unused", () => {
  bad([{ op: "barcode", issn: "0317-8472" }], /not a valid ISSN/);
  bad([{ op: "barcode", issn: "0317-8471", issue: "5" }], /issue and variant are 2 digits/);
  bad([{ op: "barcode", isbn: "9786185321000", issue: "05" }], /issue goes with issn/);
  const d = PRO.makeDoc(steps([{ op: "create", title: "Περιοδικό", w: 148, h: 210, n: 2 }])[0], 10);
  const [st] = steps([{ op: "barcode", issn: "0317-8471", issue: "05", page: 2, x: 20, y: 150 }]);
  const PUB = { titles: [{ id: "t1", m: 5, t: "Περιοδικό", fmts: [{ id: "f2", k: "pb", isbn: "978-618-5321-00-0" }] }] };
  const n = CMD.apply(d, st, { now: 50, pub: PUB });
  assert.equal(n, 8, "box, ISSN line, bars, three digit groups, the add-on digits and bars");
  const bars = d.items.filter((x) => x.ext && x.ext.bc)[0];
  assert.deepEqual(bars.ext.bc, { issn: "03178471", ean: "9770317847001", add: "05", sc: 100 });
  const texts = d.stories.map((s) => s.paras[0].runs[0].t);
  assert.ok(texts.includes("ISSN 0317-8471"));
  assert.ok(texts.includes("05"));
  assert.ok(!texts.some((x) => /ISBN/.test(x)), "no ISBN line");
  // the width with an EAN-2: 11 + 95 + 9 + 20 + 5 modules
  assert.ok(Math.abs(PRO.barcodeW("05") - 140 * 0.33) < 1e-9);
  assert.match(CMD.GUIDE, /a magazine: issn/);
});

// GL-L5-PDFX: the CMYK photos of a print PDF as JPEG (designkit/jpegenc.js)
const JE = require(path.join(ROOT, "designkit/jpegenc.js"));
function marker(b, m) { for (let i = 0; i + 1 < b.length; i++) if (b[i] === 0xff && b[i + 1] === m) return i; return -1; }

test("jpegenc 1.0.0: a baseline 4-component JPEG, no Adobe marker, much smaller than the inks", () => {
  const w = 67, h = 45, px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; px[i] = x * 3; px[i + 1] = y * 5; px[i + 2] = (x + y) * 2; px[i + 3] = 40; }
  const j = JE.encode(w, h, px, 90);
  assert.equal(j[0], 0xff); assert.equal(j[1], 0xd8, "SOI");
  assert.equal(j[j.length - 2], 0xff); assert.equal(j[j.length - 1], 0xd9, "EOI");
  const sof = marker(j, 0xc0);
  assert.ok(sof > 0, "baseline SOF0");
  assert.equal((j[sof + 5] << 8) | j[sof + 6], h); assert.equal((j[sof + 7] << 8) | j[sof + 8], w);
  assert.equal(j[sof + 9], 4, "four inks");
  for (let c = 0; c < 4; c++) assert.equal(j[sof + 11 + c * 3], 0x11, "no subsampling");
  assert.equal(marker(j, 0xee), -1, "no Adobe APP14: the values are the inks as they are");
  assert.ok(j.length < px.length / 4, "compressed");
  assert.throws(() => JE.encode(0, 1, new Uint8Array(4), 90));
});

// a photo-like picture (many colours) and line art (two colours), both Flate RGB
async function photoAndArt() {
  const P = PDFLib, doc = await P.PDFDocument.create(), ctx = doc.context, N = P.PDFName.of;
  const page = doc.addPage([200, 200]);
  page.node.set(N("TrimBox"), ctx.obj([0, 0, 200, 200]));
  const w = 32, h = 32, photo = new Uint8Array(w * h * 3), art = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) { photo[i * 3] = i % 256; photo[i * 3 + 1] = (i * 7) % 256; photo[i * 3 + 2] = (i >> 2) % 256; const v = (i % w) % 4 < 2 ? 0 : 255; art.fill(v, i * 3, i * 3 + 3); }
  const im = (b) => ctx.register(ctx.flateStream(b, { Type: "XObject", Subtype: "Image", Width: w, Height: h, ColorSpace: "DeviceRGB", BitsPerComponent: 8 }));
  page.node.set(N("Resources"), ctx.obj({ XObject: { Ph: im(photo), Ar: im(art) } }));
  page.node.set(N("Contents"), ctx.register(ctx.flateStream(Buffer.from("q 100 0 0 100 0 0 cm /Ph Do Q q 50 0 0 50 120 120 cm /Ar Do Q", "latin1"))));
  return doc.save({ useObjectStreams: false });
}

test("pdfx 1.3.0 + jpegenc: a converted photo becomes a CMYK JPEG, line art stays lossless Flate", async () => {
  const r = await X.make(PDFLib, await photoAndArt(), { icc, srgb, cmyk: true, pics: true, jpeg: JE, jpegQ: 90 });
  assert.equal(r.pictures, 2);
  const out = await PDFLib.PDFDocument.load(r.bytes, { updateMetadata: false }), N = PDFLib.PDFName.of, seen = [];
  out.context.enumerateIndirectObjects().forEach(([, o]) => {
    const d = o && o.dict;
    if (!d || d.get(N("Subtype")) !== N("Image")) return;
    seen.push([String(d.get(N("ColorSpace"))), String(d.get(N("Filter")))]);
  });
  assert.deepEqual(seen.sort(), [["/DeviceCMYK", "/DCTDecode"], ["/DeviceCMYK", "/FlateDecode"]]);
  // without the encoder (not loaded) both stay lossless
  const r2 = await X.make(PDFLib, await photoAndArt(), { icc, srgb, cmyk: true, pics: true });
  assert.equal(r2.pictures, 2);
  assert.doesNotMatch(Buffer.from(r2.bytes).toString("latin1"), /DCTDecode/);
});

test("GL-L5-PDFX gap 22: pdfout loads jpegenc, a queued export that never ran is kept as last_export", () => {
  const po = read("layout/pdfout.js"), ly = read("layout/layout.js");
  assert.match(po, /dk\("jpegenc"\)\.then\(null, function \(\) \{ return null; \}\)/);
  assert.match(po, /opt\.jpeg = r\[3\]; opt\.jpegQ = 90;/);
  assert.match(po, /window\.LY_PDFOUT = \{ run: run, norm: norm, pdfx: pdfx, fail: fail \}/);
  assert.match(po, /if \(busy && Date\.now\(\) - busy < 660000\)/);
  assert.match(ly, /if \(rep && rep\.failed && !pdRan\) LY\.io\.script\("pdfout\.js", "LY_PDFOUT"\)\.then\(function \(E\) \{ if \(E\.fail\) E\.fail\(pdRq, rep\); \}/);
});
