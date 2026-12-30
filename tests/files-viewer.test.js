// OPEN-ALL: Files' Preview plays video and sound (V1) and shows every
// picture (V2) through files/viewer.js; the editors stay under
// "Open with…" unless chosen in Settings.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const V = require(path.join(ROOT, "files/viewer.js"));
const F = require(path.join(ROOT, "fileopen.js"));
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

test("kind: video and sound by extension, case does not matter", () => {
  assert.equal(V.kind("Holiday.MP4"), "video");
  assert.equal(V.kind("clip.webm"), "video");
  assert.equal(V.kind("film.mkv"), "video");
  assert.equal(V.kind("song.mp3"), "audio");
  assert.equal(V.kind("take.FLAC"), "audio");
  assert.equal(V.kind("notes.txt"), "");
  assert.equal(V.kind("app.ts"), "", "TypeScript, not MPEG-TS");
  assert.equal(V.kind("mp4"), "");
  assert.equal(V.kind(""), "");
});

test("fileopen's Preview types are viewer.js's", () => {
  assert.deepEqual(F.VIEW.video, V.VIDEO.map((x) => "." + x));
  assert.deepEqual(F.VIEW.audio, V.AUDIO.map((x) => "." + x));
  assert.deepEqual(F.VIEW.image, V.PICTURES.map((x) => "." + x));
  assert.deepEqual(F.VIEW.book, V.BOOK.map((x) => "." + x));
  assert.deepEqual(F.VIEW.document, V.DOCUMENT.map((x) => "." + x));
  assert.deepEqual(F.VIEW.sheet, V.SHEET.map((x) => "." + x));
  assert.deepEqual(F.VIEW.slides, V.DECK.map((x) => "." + x));
  V.VIDEO.forEach((x) => assert.equal(F.viewKind("." + x), "video"));
  V.AUDIO.forEach((x) => assert.equal(F.viewKind("." + x), "audio"));
});

test("a saved 'view' or Music choice survives, 'view' only where a Preview exists", () => {
  const p = F.normPrefs({ map: { ".mp4": "view", ".mp3": "music", ".txt": "view", ".mov": "montage", ".flac": "montage", ".pdf": "view", ".orosdoc": "view" } });
  assert.deepEqual(p.map, { ".mp4": "view", ".mp3": "music", ".mov": "montage", ".pdf": "view" });
  // a file from the system never goes to "view": the first app takes it
  assert.deepEqual(F.choose("a.mp4", { map: { ".mp4": "view" } }), { app: "montage", ext: ".mp4" });
});

test("Settings rows: videos with Montage, sounds with Music, pictures with Photo Lab", () => {
  const img = F.viewGroups().find((g) => g.kind === "image");
  assert.ok(img && img.apps.indexOf("photolab") !== -1 && img.exts.indexOf(".psd") !== -1);

  const g = F.viewGroups();
  const vid = g.find((x) => x.kind === "video"), aud = g.find((x) => x.kind === "audio");
  assert.ok(vid.exts.includes(".mp4") && vid.apps.includes("montage"));
  assert.ok(aud.exts.includes(".mp3") && aud.apps.includes("music"));
  assert.ok(!vid.exts.includes(".mkv"), "no app opens .mkv: no row for it");
});

test("subsFor: same stem first, .vtt before .srt, language tags after", () => {
  const names = ["Movie.mkv", "movie.el.srt", "Movie.srt", "Movie.vtt", "Movie.en.vtt", "Other.srt", "Movie.mkv.txt", "Movie.too long tag.srt"];
  assert.deepEqual(V.subsFor("Movie.mkv", names), [
    { name: "Movie.vtt", lang: "" }, { name: "Movie.srt", lang: "" },
    { name: "Movie.en.vtt", lang: "en" }, { name: "movie.el.srt", lang: "el" }
  ]);
  assert.deepEqual(V.subsFor("x.mp4", ["y.srt"]), []);
});

test("toVtt: SubRip times and tags become WebVTT", () => {
  const srt = "\uFEFF1\r\n00:00:01,500 --> 00:00:03,000\r\n<font color=\"red\">Γεια</font> <i>σου</i>\r\n{\\an8}Πάνω\r\n";
  const vtt = V.toVtt(srt, "srt");
  assert.match(vtt, /^WEBVTT\n\n1\n00:00:01\.500 --> 00:00:03\.000\nΓεια <i>σου<\/i>\nΠάνω\n$/);
  assert.equal(V.toVtt("WEBVTT\n\nx", "vtt"), "WEBVTT\n\nx");
  assert.equal(V.toVtt("00:01.000 --> 00:02.000\nhi", "vtt"), "WEBVTT\n\n00:01.000 --> 00:02.000\nhi");
});

test("decodeSubs: UTF-8, else the Greek or Western code page", () => {
  const utf = new TextEncoder().encode("Καλημέρα");
  assert.equal(V.decodeSubs(utf, "el"), "Καλημέρα");
  // "Καλη" in Windows-1253
  assert.equal(V.decodeSubs(new Uint8Array([0xCA, 0xE1, 0xEB, 0xE7]), "el"), "Καλη");
  // "café" in Windows-1252
  assert.equal(V.decodeSubs(new Uint8Array([0x63, 0x61, 0x66, 0xE9]), "en"), "café");
  assert.equal(V.decodeSubs(new Uint8Array([0xFF, 0xFE, 0x41, 0x00]), "en"), "A");
});

test("playlist: the folder's sound files in natural order", () => {
  const r = V.playlist(["10 b.mp3", "2 a.mp3", "cover.jpg", "1 c.flac", "clip.mp4"], "2 a.mp3");
  assert.deepEqual(r.list, ["1 c.flac", "2 a.mp3", "10 b.mp3"]);
  assert.equal(r.at, 1);
  assert.equal(V.playlist(["a.mp3"], "b.mp4").at, -1);
});

test("clock", () => {
  assert.equal(V.clock(0), "0:00");
  assert.equal(V.clock(65.9), "1:05");
  assert.equal(V.clock(3723), "1:02:03");
  assert.equal(V.clock(NaN), "0:00");
});

test("Files: video and sound open the Preview, an app only when chosen", () => {
  const src = read("files/files.js");
  assert.match(src, /function opensInApp\(name\) \{\n\s+if \(viewKindOf\(name\)\) return !!chosenApp\(name\);/);
  assert.match(src, /vk === "video" \|\| vk === "audio"/);
  const html = read("files/index.html");
  assert.ok(html.indexOf('src="viewer.js') !== -1 && html.indexOf('src="viewer.js') < html.indexOf('src="files.js'));
  // the player builds its DOM without HTML from the file (names via textContent)
  const vsrc = read("files/viewer.js");
  const sets = vsrc.match(/innerHTML\s*=\s*[^;]+;/g) || [];
  assert.ok(sets.length >= 3);
  sets.forEach((x) => assert.match(x, /innerHTML\s*=\s*(SVG\.[a-z]+|svg|'<svg[^']*');$/, x));
});

test("every vw.* and dv.* string has EN, EL and DE", () => {
  const src = read("files/files.js");
  const used = new Set();
  (read("files/viewer.js") + read("files/docview.js") + src).replace(/"((?:vw|dv|arc|card|font)\.[a-zA-Z.]*[a-zA-Z])"/g, (m, k) => used.add(k));
  ["vw.repeat.off", "vw.repeat.all", "vw.repeat.one"].forEach((k) => used.add(k));
  const enBlock = src.slice(src.indexOf("en: {"), src.indexOf("el: {"));
  const elBlock = src.slice(src.indexOf("el: {"));
  used.forEach((k) => {
    assert.ok(enBlock.includes('"' + k + '":'), "en " + k);
    assert.ok(elBlock.includes('"' + k + '":'), "el " + k);
  });
});

// ---------- V2: pictures ----------
test("pictures: kind, how each is shown, the folder's gallery", () => {
  ["a.jpg", "B.PNG", "c.webp", "d.svg", "e.heic", "f.HEIF", "g.tif", "h.tiff", "i.CR2", "j.dng", "k.nef", "l.psd", "m.avif", "n.gif"]
    .forEach((n) => assert.equal(V.kind(n), "image", n));
  assert.equal(V.imageWay("x.JPG"), "native");
  assert.equal(V.imageWay("x.svg"), "native");
  assert.equal(V.imageWay("IMG_0001.HEIC"), "heic");
  assert.equal(V.imageWay("scan.tif"), "tiff");
  assert.equal(V.imageWay("DSC1.ARW"), "raw");
  assert.equal(V.imageWay("art.psb"), "psd");
  assert.equal(V.imageWay("doc.pdf"), "");
  const g = V.gallery(["img10.jpg", "notes.txt", "img2.jpg", "song.mp3", "img1.heic"], "img10.jpg");
  assert.deepEqual(g.list, ["img1.heic", "img2.jpg", "img10.jpg"]);
  assert.equal(g.at, 2);
  assert.equal(V.gallery(["a.jpg"], "b.jpg").at, -1);
});

// A baseline TIFF writer for the tests (uncompressed / PackBits strips).
function tiff(w, h, spp, bits, px, opts) {
  opts = opts || {};
  const entries = [];
  const add = (tag, type, vals) => entries.push({ tag, type, vals: [].concat(vals) });
  const le = !opts.be;
  const strip = opts.packbits ? packBits(px) : px;
  add(256, 3, w); add(257, 3, h);
  add(258, 3, Array(spp).fill(bits));
  add(259, 3, opts.packbits ? 32773 : 1);
  add(262, 3, opts.photometric != null ? opts.photometric : spp >= 3 ? 2 : 1);
  add(273, 4, 0); // strip offset, set below
  add(277, 3, spp); add(278, 3, h); add(279, 4, strip.length);
  if (spp === 4) add(338, 3, 2);
  const size = { 3: 2, 4: 4 };
  let extraAt = 8 + 2 + entries.length * 12 + 4;
  const extra = [];
  entries.forEach((e) => { const n = e.vals.length * size[e.type]; if (n > 4) { e.off = extraAt + extra.length; for (let i = 0; i < n; i++) extra.push(0); } });
  const dataAt = extraAt + extra.length;
  entries.find((e) => e.tag === 273).vals = [dataAt];
  const buf = Buffer.alloc(dataAt + strip.length);
  const u16 = (o, v) => (le ? buf.writeUInt16LE(v, o) : buf.writeUInt16BE(v, o));
  const u32 = (o, v) => (le ? buf.writeUInt32LE(v, o) : buf.writeUInt32BE(v, o));
  buf.write(le ? "II" : "MM", 0, "latin1"); u16(2, 42); u32(4, 8); u16(8, entries.length);
  entries.forEach((e, i) => {
    const o = 10 + i * 12;
    u16(o, e.tag); u16(o + 2, e.type); u32(o + 4, e.vals.length);
    const at = e.off != null ? e.off : o + 8;
    if (e.off != null) u32(o + 8, e.off);
    e.vals.forEach((v, j) => (e.type === 3 ? u16(at + j * 2, v) : u32(at + j * 4, v)));
  });
  Buffer.from(strip).copy(buf, dataAt);
  return new Uint8Array(buf);
}
function packBits(src) {
  const out = [];
  for (let i = 0; i < src.length; i += 128) {
    const n = Math.min(128, src.length - i);
    out.push(n - 1);
    for (let j = 0; j < n; j++) out.push(src[i + j]);
  }
  return Uint8Array.from(out);
}

test("decodeTiff: RGB, RGBA, grey, 16-bit, big-endian, PackBits", async () => {
  let r = await V.decodeTiff(tiff(2, 1, 3, 8, [255, 0, 0, 0, 0, 255]));
  assert.deepEqual([r.w, r.h, ...r.data], [2, 1, 255, 0, 0, 255, 0, 0, 255, 255]);
  r = await V.decodeTiff(tiff(1, 1, 4, 8, [10, 20, 30, 40]));
  assert.deepEqual([...r.data], [10, 20, 30, 40]);
  r = await V.decodeTiff(tiff(2, 1, 1, 8, [0, 200], { be: true }));
  assert.deepEqual([...r.data], [0, 0, 0, 255, 200, 200, 200, 255]);
  r = await V.decodeTiff(tiff(1, 1, 1, 8, [0], { photometric: 0 }));
  assert.deepEqual([...r.data], [255, 255, 255, 255], "white is zero");
  r = await V.decodeTiff(tiff(1, 1, 1, 16, [0xff, 0x80]));
  assert.equal(r.data[0], 0x80, "16-bit little-endian: the high byte");
  r = await V.decodeTiff(tiff(3, 1, 3, 8, [1, 2, 3, 4, 5, 6, 7, 8, 9], { packbits: true }));
  assert.deepEqual([...r.data], [1, 2, 3, 255, 4, 5, 6, 255, 7, 8, 9, 255]);
});

test("decodeTiff: LZW and Deflate with the horizontal predictor (ImageMagick files)", async () => {
  // 5 × 3 RGB, LZW, predictor 2: red, green at the top left, blue at the bottom right
  const lzw = Buffer.from("SUkqACwAAACAP9/gCCAAAgCBQSEwiBwWHQ6BRGGw+KRWIRKJxaKweDwSAgAQAAABAwABAAAABQAAAAEBAwABAAAAAwAAAAIBAwADAAAA8gAAAAMBAwABAAAABQAAAAYBAwABAAAAAgAAAAoBAwABAAAAAQAAABEBBAABAAAACAAAABIBAwABAAAAAQAAABUBAwABAAAAAwAAABYBAwABAAAAAwAAABcBBAABAAAAIwAAABwBAwABAAAAAQAAACkBAwACAAAAAAABAD0BAwABAAAAAgAAAD4BBQACAAAAKAEAAD8BBQAGAAAA+AAAAAAAAAAQABAAEACF61EAAACAAMP1qAAAAAACzcxMAAAAAAHNzEwAAACAAM3MTAAAAAACj8L1AAAAABA3GqAAAAAAAiuHCgAAACAA", "base64");
  let r = await V.decodeTiff(new Uint8Array(lzw));
  assert.equal(r.w, 5); assert.equal(r.h, 3);
  assert.deepEqual([...r.data.slice(0, 12)], [255, 0, 0, 255, 0, 255, 0, 255, 255, 255, 255, 255]);
  assert.deepEqual([...r.data.slice(-4)], [0, 0, 255, 255]);
  // 4 × 4 grey ramp, Deflate, predictor 2
  const z = Buffer.from("SUkqABwAAAB42mNgYGAIBeJVQPwfiAENWAH/AA4AAAEDAAEAAAAEAAAAAQEDAAEAAAAEAAAAAgEDAAEAAAAIAAAAAwEDAAEAAAAIAAAABgEDAAEAAAABAAAACgEDAAEAAAABAAAAEQEEAAEAAAAIAAAAEgEDAAEAAAABAAAAFQEDAAEAAAABAAAAFgEDAAEAAAAEAAAAFwEEAAEAAAATAAAAHAEDAAEAAAABAAAAKQEDAAIAAAAAAAEAPQEDAAEAAAACAAAAAAAAAA==", "base64");
  r = await V.decodeTiff(new Uint8Array(z));
  assert.equal(r.w, 4);
  assert.deepEqual([...r.data.slice(0, 4)], [0, 0, 0, 255]);
  assert.deepEqual([...r.data.slice(-4)], [255, 255, 255, 255]);
});

test("decodeTiff: damaged or too big files are refused, never over-allocated", async () => {
  await assert.rejects(V.decodeTiff(new Uint8Array([1, 2, 3])), /tiff/);
  await assert.rejects(V.decodeTiff(new Uint8Array(Buffer.from("not a tiff at all"))), /tiff/);
  const t = tiff(2, 1, 3, 8, [1, 2, 3, 4, 5, 6]);
  await assert.rejects(V.decodeTiff(t, 1), /tiff-big/);
  // a cut file shows what it has (the rest black), as browsers do
  const cut = await V.decodeTiff(t.slice(0, t.length - 3));
  assert.deepEqual([...cut.data], [1, 2, 3, 255, 0, 0, 0, 255]);
  const bad = t.slice(); bad[4] = 250; // first IFD outside the file
  await assert.rejects(V.decodeTiff(bad), /tiff/);
});

test("Files: every picture opens the picture Preview, HEIC through its worker", () => {
  const src = read("files/files.js");
  assert.match(src, /if \(vk === "image"\) \{[\s\S]{0,200}renderPicturePreview\(path, name\)/);
  assert.ok(!/function renderImagePreview/.test(src), "the old 10 MB picture preview is gone");
  assert.match(src, /new Worker\("heic-worker\.js"/);
  assert.match(src, /svg: "image\/svg\+xml"/, "an SVG shows in an <img> (no script runs there)");
  const w = read("files/heic-worker.js");
  assert.match(w, /importScripts\("\.\.\/vendor\/libheif\/libheif\.js"\)/);
  assert.ok(fs.existsSync(path.join(ROOT, "vendor/libheif/libheif.wasm")));
  assert.ok(fs.existsSync(path.join(ROOT, "vendor/libheif/LICENSE")));
  // credited (rule 9)
  assert.match(read("CREDITS.md"), /libheif/);
  assert.match(read("shell.js"), /k: "cr\.libheif"/);
});

// ---------- V3: documents ----------
test("documents: books, text documents, sheets and presentations", () => {
  assert.equal(V.kind("Book.EPUB"), "book");
  assert.equal(V.kind("scan.pdf"), "book");
  assert.equal(V.kind("tale.fb2.zip"), "book");
  assert.equal(V.kind("comic.cbr"), "book");
  assert.equal(V.kind("letter.docx"), "document");
  assert.equal(V.kind("letter.odt"), "document");
  assert.equal(V.kind("old.rtf"), "document");
  assert.equal(V.kind("money.xlsx"), "sheet");
  assert.equal(V.kind("money.ods"), "sheet");
  assert.equal(V.kind("list.csv"), "sheet");
  assert.equal(V.kind("talk.pptx"), "slides");
  assert.equal(V.kind("talk.odp"), "slides");
  assert.equal(V.kind("archive.zip"), "archive");
  assert.equal(V.kind("old.doc"), "", "Word 97 is not read here (yet)");
  const groups = F.viewGroups().map((g) => g.kind);
  ["book", "document", "sheet", "slides"].forEach((k) => assert.ok(groups.indexOf(k) !== -1, k));
});

test("decodeText: a Greek .txt from an old PC reads right", () => {
  const cp = Buffer.from([0xc5, 0xeb, 0xeb, 0xe7, 0xed, 0xe9, 0xea, 0xdc]); // «Ελληνικά» in Windows-1253
  assert.equal(V.decodeText(new Uint8Array(cp), "el"), "Ελληνικά");
  assert.equal(V.decodeText(new Uint8Array(Buffer.from("καλημέρα", "utf8")), "en"), "καλημέρα");
});

test("docview: the shown part of a sheet", () => {
  const DV = require(path.join(ROOT, "files/docview.js"));
  const g = DV.grid([["a", "", ""], ["b", "c", ""], [""]], { rows: 2, cols: 10 });
  assert.equal(g.rows.length, 2);
  assert.equal(g.cols, 2, "trailing empty columns cut");
  assert.equal(g.more, true);
  assert.equal(DV.grid([], {}).cols, 0);
  assert.match(DV.CSP, /default-src 'none'/);
  assert.ok(!/script-src/.test(DV.CSP), "no script source at all");
});

test("docview: text in through textContent, frames sandboxed with no script", () => {
  const src = read("files/docview.js");
  assert.ok(!/innerHTML|outerHTML\s*=|insertAdjacentHTML|document\.write/.test(src.replace(/doc\.documentElement\.outerHTML/, "")));
  assert.match(src, /setAttribute\("sandbox", ""\)/);
  assert.ok(!/allow-scripts|allow-same-origin/.test(src.replace(/\/\/.*$/gm, "")));
  // the HTML page: scripts, frames, forms and links taken out
  assert.match(src, /var DROP = "script,noscript,iframe,frame/);
});

test("Files: books open in Library without being added; other documents read-only here", () => {
  const src = read("files/files.js");
  assert.match(src, /if \(vk === "book" && pvDisk\(\) && openBookPreview\(path, page\)\) return;/);
  assert.match(src, /var pv = \{ path: path \};[\s\S]{0,200}__orosOpenAt\("library", \{ preview: pv \}\)/);
  // DOCS-ASK E1: a page only for a PDF, a whole number in range
  assert.match(src, /if \(page > 1 && page <= 100000 && \/\\\.pdf\$\/i\.test\(path\)\) pv\.page = Math\.floor\(page\);/);
  assert.match(src, /renderDocPreview\(path, name, vk, size\)/);
  // Slides' reader needs designkit's model and text (else text boxes vanish)
  assert.match(src, /"\.\.\/designkit\/model\.js"[\s\S]{0,200}"\.\.\/slides\/dk\.js"[\s\S]{0,80}"\.\.\/slides\/pptx\.js"/);
  const lib = read("library/app.js");
  const re = new RegExp(lib.match(/var PREVIEW_RE = \/(.+)\/;/)[1]);
  assert.ok(re.test("/internal/Docs/report.pdf"));
  assert.ok(re.test("/internal/Layout/EPUB/book.epub"));
  assert.ok(!re.test("/other/x.pdf"));
  assert.match(lib, /PREVIEW_RE\.test\(pv\.path\) && !\/\\\/\\\.\\\.\?\(\\\/\|\$\)\/\.test\(pv\.path\)/, "dot segments refused");
});

test("archives and fonts: kinds, and every archive opens in the Preview", () => {
  ["a.zip", "b.7z", "c.rar", "d.tar", "e.tgz", "f.tar.gz", "g.gz", "h.tar.bz2", "i.tbz2", "j.tar.xz", "k.txz"].forEach((n) => assert.equal(V.kind(n), "archive", n));
  ["a.ttf", "b.OTF", "c.woff", "d.woff2"].forEach((n) => assert.equal(V.kind(n), "font", n));
  assert.equal(V.kind("comic.cbz"), "book", "a comic stays a book");
  assert.equal(V.kind("setup.exe"), "");
  const src = read("files/files.js");
  // the libarchive reader comes from vendor, on demand, in its own worker
  assert.match(src, /new URL\("\.\.\/vendor\/libarchive\/", location\.href\)/);
  assert.match(src, /import\(base \+ "libarchive\.js"\)/);
  assert.match(src, /if \(vk === "archive" && !\(src && src\.arc\)\) \{ renderArchivePreview\(path, size\); return; \}/);
  assert.match(src, /if \(vk === "font"\) \{ renderFontPreview\(path, name, size\); return; \}/);
  // a locked archive is said, never asked for a password
  assert.match(src, /\/encrypt\/i\.test\(String\(e && e\.message\)\) \? "locked" : "bad"/);
  // tar names ("./a.txt") are cleaned like ZIP names
  const CORE = require(path.join(ROOT, "files/files-core.js"));
  const plan = CORE.extractPlan(["./a.txt", "./sub/b.txt", "../evil.txt"], () => 3);
  assert.deepEqual(plan.items.map((i) => i.rel), ["a.txt", "sub/b.txt"]);
  assert.equal(plan.skipped, 1);
});

test("the Preview reads from other places, and keeps disk-only buttons on the disk", () => {
  const src = read("files/files.js");
  assert.match(src, /function openPreview\(path, src, o\) \{\n    var name = baseName\(path\), page = o && Number\(o\.page\) \|\| 0;\n    pvSrc = src \|\| null;\n    PV\(\)\.stat\(path\)/);
  // Edit, Open in… and the playable copy write to the orOS disk: never elsewhere
  assert.match(src, /if \(!acts \|\| acts\.dataset\.hasEdit \|\| !pvDisk\(\)\) return;/);
  assert.match(src, /if \(!pvDisk\(\)\) return;\n    if \(!acts \|\| acts\.dataset\.hasOpen/);
  assert.match(src, /code === "codec" && size <= VW_COPY_MAX && pvDisk\(\)/);
  // the preview readers go through PV(), not straight to the disk
  const body = src.slice(src.indexOf("function renderMediaPreview"), src.indexOf("function injectOpenButton"));
  assert.doesNotMatch(body, /FS\(\)\.(read|stat)\(/, "preview code reads through PV()");
  // This computer hands its own place to the same Preview
  const cmp = read("files/computer.js");
  assert.match(cmp, /ctx\.preview\(r\.path, pvSource\(\)\)/);
  assert.match(cmp, /url: function \(p\) \{ return api\.rawUrl\(p\); \}/);
  assert.match(src, /preview: function \(path, src\) \{ openPreview\(path, src\); \}/);
  // a card for anything else: Download, Open with…, Open as text
  assert.match(src, /function renderFileCard\(path, name, size, vk, note\)/);
  assert.match(src, /renderTextPreview\(path, true, size\)/);
});

// DOCS-ASK E1: Files › Documents opens a PDF at a page in Library.
test("Library's preview opens a PDF at the page it is given, and only a PDF", () => {
  const lib = read("library/app.js");
  assert.match(lib, /LIB\.preview\(pv\.path, pv\.page\)/);
  assert.match(lib, /var loc = bk\.fmt === "pdf" && isFinite\(n\) && n > 1 && n <= 100000 \? C\.makeLoc\("p", n, 0\) : null;/);
  assert.match(lib, /LIB\.reader\.open\(bk, path, loc\);/);
});
