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
  assert.deepEqual(A.plan("Βιβλίο.md", ".docx"), { engine: "doc", from: "markdown", to: "docx", inExt: "md", outExt: "docx", mime: A.WRITE[".docx"][1], max: A.MAX });
  assert.equal(A.plan("a.docx", ".docx"), null);
  assert.equal(A.plan("a.exe", ".docx"), null);
  assert.equal(A.plan("a.md", ".exe"), null);
  assert.equal(A.plan("noext", ".md"), null);
  assert.equal(A.plan("a.DOCX", ".odt").from, "docx");
});

test("every format has its name in English and Greek", () => {
  const src = read("converter/converter.js");
  for (const ext of A.to) {
    const k = "fmt.n." + ext.slice(1);
    assert.equal((src.match(new RegExp('"' + k.replace(/\./g, "\\.") + '"', "g")) || []).length, 2, k + " in en and el");
  }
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

// CONV-2: pictures with ImageMagick (magick-wasm 0.0.47).
const MAGICK_OUT = "Png Jpeg WebP Avif Jxl Tiff Gif Bmp Ico Qoi Pdf Tga Jp2 Psd".split(" ");

test("pictures: every output is a format the worker allows; documents and pictures never share an output", () => {
  for (const [ext, w] of Object.entries(A.PIC_WRITE)) { assert.ok(MAGICK_OUT.includes(w[0]), ext); assert.match(w[1], /^(image|application)\//); assert.ok(!A.WRITE[ext], ext); }
  const worker = read("vendor/magick/magick-worker.js");
  for (const w of Object.values(A.PIC_WRITE)) assert.ok(worker.includes('"' + w[0] + '"'), w[0]);
  assert.ok(!A.PIC_READ.includes(".pdf"), "reading a PDF needs Ghostscript");
});

test("pictures: plan picks the engine, keeps motion only into a moving format, same format is nothing", () => {
  assert.deepEqual(A.plan("IMG_0001.HEIC", ".jpg"), { engine: "pic", out: "Jpeg", mime: "image/jpeg", frames: false, max: A.PIC_MAX });
  assert.equal(A.plan("a.gif", ".webp").frames, true);
  assert.equal(A.plan("a.gif", ".png").frames, false);
  assert.equal(A.plan("a.jpeg", ".jpg"), null);
  assert.equal(A.plan("a.tif", ".tiff"), null);
  assert.equal(A.plan("a.pdf", ".png"), null);
  assert.equal(A.plan("a.md", ".png"), null);
  assert.equal(A.plan("a.png", ".docx"), null);
  assert.deepEqual(A.fromFor(".webp"), A.PIC_READ);
  assert.deepEqual(A.fromFor(".docx"), [...new Set(Object.keys(A.READ).concat([".doc", ".docx", ".odt", ".fodt", ".rtf"]))]);
  assert.deepEqual(A.fromFor(".exe"), []);
});

test("pictures: the worker makes no request and runs nothing; the glue is the unchanged release with its licences", () => {
  const w = read("vendor/magick/magick-worker.js");
  assert.ok(!/\bfetch\(|\beval\(|new Function|importScripts/.test(w));
  assert.match(w, /from "\.\/magick-wasm-0\.0\.47\.js"/);
  assert.match(read("vendor/magick/LICENSE"), /Apache License/);
  assert.match(read("vendor/magick/NOTICE"), /ImageMagick License/);
  const D = JSON.parse(read("packs.json"));
  const p = D.packs.find((x) => x.id === "convert-pictures");
  assert.equal(p.hosted.length, 1);
  assert.equal(p.hosted[0].m, "tools");
  assert.equal(p.hosted[0].p, "magick/0.0.47/magick.wasm");
  assert.ok(p.hosted[0].size > 10e6 && p.hosted[0].size < 100e6);
  assert.ok(p.apps.includes("converter"));
});

// CONV-3: sound and video with Mediabunny and Studio's own MP3/FLAC encoders.
test("sound and video: plan, sound never becomes a video, picker inputs per output", () => {
  assert.deepEqual(A.plan("Clip.MOV", ".mp4"), { engine: "av", out: "mp4", mime: "video/mp4", video: true, max: A.AV_MAX });
  assert.equal(A.plan("clip.mp4", ".mp3").video, false);
  assert.equal(A.plan("song.mp3", ".mp4"), null);
  assert.equal(A.plan("song.mp3", ".mp3"), null);
  assert.equal(A.plan("song.wav", ".flac").out, "flac");
  assert.deepEqual(A.fromFor(".webm"), A.AV_VIDEO_IN);
  assert.deepEqual(A.fromFor(".mp3"), A.AV_VIDEO_IN.concat(A.AV_SOUND_IN));
  for (const ext of Object.keys(A.AV_WRITE)) { assert.ok(!A.WRITE[ext] && !A.PIC_WRITE[ext], ext + " belongs to one engine"); }
  assert.ok(A.AV_LONG.mp3 >= 3600 && A.AV_LONG.flac >= 600);
});

test("sound and video: the 16-bit WAV reader takes RIFF, skips other chunks, keeps odd offsets", () => {
  function wav(extra, ch, rate, samples) {
    const data = new Int16Array(samples), head = 12 + extra.length + 24 + 8;
    const b = new ArrayBuffer(head + data.byteLength), v = new DataView(b), u = new Uint8Array(b);
    const put = (o, s) => { for (let i = 0; i < 4; i++) u[o + i] = s.charCodeAt(i); };
    put(0, "RIFF"); v.setUint32(4, b.byteLength - 8, true); put(8, "WAVE");
    u.set(extra, 12);
    let o = 12 + extra.length;
    put(o, "fmt "); v.setUint32(o + 4, 16, true); v.setUint16(o + 8, 1, true); v.setUint16(o + 10, ch, true); v.setUint32(o + 12, rate, true); v.setUint16(o + 22, 16, true);
    o += 24; put(o, "data"); v.setUint32(o + 4, data.byteLength, true);
    for (let i = 0; i < samples; i++) v.setInt16(o + 8 + i * 2, i - 3, true);
    return b;
  }
  const w = A.wavPcm(wav([], 2, 44100, 8));
  assert.deepEqual([w.rate, w.ch, w.frames, w.data[0], w.data[7]], [44100, 2, 4, -3, 4]);
  // a LIST chunk of 3 bytes (+1 pad) puts data at an even offset; 1 byte + pad likewise
  const odd = new Uint8Array([76, 73, 83, 84, 1, 0, 0, 0, 9, 0]);
  const w2 = A.wavPcm(wav(Array.from(odd), 1, 22050, 5));
  assert.deepEqual([w2.rate, w2.ch, w2.frames, w2.data[4]], [22050, 1, 5, 1]);
  assert.equal(A.wavPcm(new ArrayBuffer(4)), null);
});

test("sound and video: Mediabunny and Studio's encoders come from orOS itself, nothing is downloaded", () => {
  const src = read("converter/anyformat.js");
  assert.match(src, /script\("vendor\/mediabunny\.min\.js", "Mediabunny"\)/);
  assert.match(src, /script\("studio\/encode\.js", "StudioEncode"\)/);
  assert.match(src, /script\("studio\/flac\.js", "StudioFlac"\)/);
  const D = JSON.parse(read("packs.json"));
  assert.ok(!D.packs.some((p) => /mediabunny/.test(JSON.stringify(p))));
  const C = require("../converter/core.js");
  for (const c of ["toolong", "codec", "nosound"]) assert.equal(C.errorCode(Object.assign(new Error(c), { code: c })), c);
});

// Files › Convert to another format… (ΑΥΤ-3 wave 4)
test("Files offers Convert to another format…; the Converter starts from a format that fits", () => {
  assert.equal(A.suggest("IMG.HEIC"), ".jpg");
  assert.equal(A.suggest("a.jpg"), ".png");
  assert.equal(A.suggest("clip.mov"), ".mp4");
  assert.equal(A.suggest("clip.mp4"), ".webm");
  assert.equal(A.suggest("song.mp3"), ".wav");
  assert.equal(A.suggest("book.md"), ".docx");
  assert.equal(A.suggest("book.docx"), ".odt");
  assert.equal(A.suggest("x.exe"), "");
  for (const n of ["IMG.HEIC", "clip.mov", "song.flac", "book.md", "book.docx"]) assert.ok(A.plan(n, A.suggest(n)), n);
  const files = read("files/files.js"), html = read("files/index.html");
  assert.ok(html.indexOf("../converter/anyformat.js") > 0 && html.indexOf("../converter/anyformat.js") < html.indexOf("files.js?"));
  assert.match(files, /__orosOpenAt\("converter", \{ paths: paths, any: 1 \}\)/);
  assert.match(files, /"menu\.convertAny"/);
  assert.match(read("converter/converter.js"), /target\.any && A/);
});

// CONV-EXT: the browser object is what Files' right-click menu and
// selection bar read; a name they use that it lacks throws and no menu opens.
test("the browser object has every anyformat name Files and the Converter use", () => {
  const vm = require("node:vm");
  const win = { location: { href: "https://useoros.online/files/" } };
  vm.runInNewContext(read("converter/anyformat.js"), { window: win, Blob: function () {}, Uint8Array, URL, Promise });
  const B = win.OrosConvert.anyformat;
  assert.equal(typeof B.extOf, "function");
  assert.equal(B.extOf("Βιβλίο.DOCX"), ".docx");
  assert.equal(B.extOf("noext"), "");
  const used = new Set();
  const files = read("files/files.js");
  const s = files.indexOf("window.OrosConvert && window.OrosConvert.anyformat");
  for (const m of files.slice(s, s + 3000).matchAll(/\bA\.([A-Za-z_]+)/g)) used.add(m[1]);
  assert.ok(used.has("extOf"));
  for (const n of used) assert.ok(n in B, "files.js uses A." + n);
});
