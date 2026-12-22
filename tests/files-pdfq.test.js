// PDF-Q (image tools study proposal 7): Files checks a PDF and makes it
// smaller with qpdf (vendor/qpdf, WebAssembly) in a worker, with fixed
// argument lists only. These tests run the real qpdf build in Node.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const Q = require("../files/pdfq-core.js");
const create = require("../vendor/qpdf/qpdf.js");
const PDFLib = require("../vendor/pdf-lib/pdf-lib.min.js");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

async function run(argv, input) {
  const lines = [], log = console.log, err = console.error;
  console.log = (s) => lines.push(String(s)); console.error = console.log;   // as pdfq-worker.js does
  let made;
  try { made = create({ noInitialRun: true }); } finally { console.log = log; console.error = err; }
  const q = await made;
  q.FS.writeFile(Q.IN, input);
  let code = 0;
  try { code = q.callMain(argv); } catch (e) { code = typeof e.status === "number" ? e.status : 2; }
  let out = null;
  try { out = q.FS.readFile(Q.OUT); } catch (e) { out = null; }
  process.exitCode = 0;                                      // qpdf's exit code is not this test file's
  return { code, lines, out };
}
async function sample() {
  const doc = await PDFLib.PDFDocument.create();
  for (let i = 0; i < 3; i++) {
    const p = doc.addPage([300, 400]);
    for (let k = 0; k < 40; k++) p.drawText("Line " + k + " of page " + (i + 1) + " — the same words again and again", { x: 10, y: 380 - k * 9, size: 7 });
  }
  return new Uint8Array(await doc.save({ useObjectStreams: false }));
}

test("the argument lists are fixed: only the two files of the worker, no paths from outside", () => {
  assert.deepEqual(Q.args("check"), ["--check", "/in.pdf"]);
  assert.deepEqual(Q.args("pages"), ["--show-npages", "/in.pdf"]);
  const a = Q.args("smaller", "lossless"), b = Q.args("smaller", "pictures");
  assert.deepEqual(a.slice(-2), ["/in.pdf", "/out.pdf"]);
  assert.ok(!a.includes("--optimize-images"));
  assert.ok(b.includes("--optimize-images") && b.includes("--jpeg-quality=75"));
  assert.equal(Q.args("rm -rf"), null);
  assert.equal(Q.outName("Report.final.pdf"), "Report.final (small).pdf");
});

test("check: a good PDF is fine, with its version and pages", async () => {
  const pdf = await sample();
  const r = await run(Q.args("check"), pdf);
  const c = Q.readCheck(r.lines, r.code);
  assert.equal(c.state, "ok", r.lines.join("\n"));
  assert.match(c.version, /^1\.\d/);
  assert.equal(c.encrypted, false);
  const p = await run(Q.args("pages"), pdf);
  assert.equal(parseInt(p.lines[0], 10), 3);
});

test("check: a damaged PDF says so, with qpdf's own words; smaller then writes nothing", async () => {
  // this WebAssembly build stops at the first damage (it does not rebuild
  // the cross-reference table as the qpdf program does): Files says so
  const pdf = await sample(), s = Buffer.from(pdf).toString("latin1"), xi = s.indexOf("\nxref\n");
  const bad = Buffer.from(s.slice(0, xi) + s.slice(xi).replace(/\n(\d{10}) 00000 n/, (m, n) => "\n" + String(+n + 3).padStart(10, "0") + " 00000 n"), "latin1");
  const r = await run(Q.args("check"), new Uint8Array(bad));
  const c = Q.readCheck(r.lines, r.code);
  assert.equal(c.state, "bad");
  assert.match(c.problems[0], /^\(object 1 0, offset \d+\): expected n n obj$/, "no worker file name in it");
  const fixed = await run(Q.args("smaller", "lossless"), new Uint8Array(bad));
  assert.equal(fixed.out, null);
});

test("smaller: the same pages in a smaller file that still opens", async () => {
  const pdf = await sample();
  const r = await run(Q.args("smaller", "lossless"), pdf);
  assert.equal(r.code, 0, r.lines.join("\n"));
  assert.ok(r.out.length < pdf.length, r.out.length + " < " + pdf.length);
  const doc = await PDFLib.PDFDocument.load(r.out);
  assert.equal(doc.getPageCount(), 3);
});

test("not a PDF: bad, nothing written", async () => {
  const r = await run(Q.args("check"), new Uint8Array(Buffer.from("hello, not a pdf")));
  assert.equal(Q.readCheck(r.lines, r.code).state, "bad");
  const s = await run(Q.args("smaller", "lossless"), new Uint8Array(Buffer.from("hello")));
  assert.equal(s.out, null);
});

test("the vendored qpdf is the recorded build; Files wires both jobs", () => {
  const sum = (f) => crypto.createHash("sha256").update(fs.readFileSync(path.join(ROOT, f))).digest("hex");
  const readme = read("vendor/qpdf/README.md");
  assert.ok(readme.includes(sum("vendor/qpdf/qpdf.wasm")));
  assert.ok(readme.includes(sum("vendor/qpdf/qpdf.js")));
  assert.doesNotMatch(read("vendor/qpdf/qpdf.js"), /new Function|\beval\(/);
  assert.match(read("CREDITS.md"), /qpdf/);
  const f = read("files/files.js");
  assert.match(f, /new Worker\("pdfq-worker\.js"\)/);
  assert.match(f, /mkItem\(PDFTOOLS_SVG, "menu\.pdfCheck", pdfCheck\)/);
  assert.match(f, /mkItem\(PDFTOOLS_SVG, "menu\.pdfSmall", pdfSmallDialog\)/);
  const w = read("files/pdfq-worker.js");
  assert.match(w, /orosPdfQ\.args\(job/);
  for (const k of ["menu.pdfCheck", "menu.pdfSmall", "pdfq.ok", "pdfq.bad", "pdfq.locked", "pdfq.lossless", "pdfq.pictures", "pdfq.saved"]) {
    assert.ok(f.split('"' + k + '"').length >= 3, k + " EN+EL");
    assert.ok(read("i18n/de/files.js").includes('"' + k + '"'), k + " DE");
  }
});
