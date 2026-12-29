// Files › Make smaller (SHRINK-1, files/shrink-core.js; Soffitta tool 9
// = orOS P8, Chris 2026-12-19): sizes, names, the quality ladder for
// «under X MB», and keeping a photo's EXIF upright when asked.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const S = require(path.join(ROOT, "files/shrink-core.js"));
const SRC = fs.readFileSync(path.join(ROOT, "files/files.js"), "utf8");

test("fit never enlarges and keeps the shape", () => {
  assert.deepEqual(S.fit(4000, 3000, 1920), { w: 1920, h: 1440 });
  assert.deepEqual(S.fit(3000, 4000, 1280), { w: 960, h: 1280 });
  assert.deepEqual(S.fit(800, 600, 1920), { w: 800, h: 600 });
  assert.deepEqual(S.fit(800, 600, 0), { w: 800, h: 600 });
  assert.deepEqual(S.fit(10000, 1, 100), { w: 100, h: 1 });
});

test("names and pictures it takes", () => {
  assert.equal(S.outName("Beach.JPG", "jpg"), "Beach (small).jpg");
  assert.equal(S.outName("a.b.png", "webp"), "a.b (small).webp");
  assert.equal(S.outName("noext", "png"), "noext (small).png");
  for (const n of ["a.jpg", "b.JPEG", "c.png", "d.webp", "e.gif", "f.bmp", "g.avif"]) assert.ok(S.canShrink(n), n);
  for (const n of ["a.pdf", "b.heic", "c.txt", "jpg"]) assert.ok(!S.canShrink(n), n);
});

test("ladder: one try without a limit, lower quality then smaller size with one", () => {
  assert.deepEqual(S.ladder(82), [{ q: 82, scale: 1 }]);
  const l = S.ladder(82, 1048576);
  assert.deepEqual(l.slice(0, 5).map((x) => x.q), [82, 72, 62, 52, 42]);
  assert.equal(l[5].q, 40);
  assert.ok(l.slice(6).every((x) => x.scale < 1 && x.q <= 70));
  assert.equal(S.ladder(10)[0].q, 40, "quality kept in 40–95");
  assert.equal(S.ladder(200)[0].q, 95);
});

function jpegWithExif(le, orient) {
  // SOI, APP0 JFIF, APP1 Exif (IFD0 with orientation), a fake scan, EOI
  const tiff = [];
  const w16 = (v) => le ? tiff.push(v & 255, v >> 8) : tiff.push(v >> 8, v & 255);
  const w32 = (v) => le ? tiff.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24) : tiff.push(v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255);
  tiff.push(...(le ? [0x49, 0x49] : [0x4d, 0x4d])); w16(42); w32(8);
  w16(1); w16(0x0112); w16(3); w32(1); w16(orient); w16(0); w32(0);
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const app1 = [0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
  const app0 = [0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0];
  return { file: Uint8Array.from([0xff, 0xd8, ...app0, ...app1, 0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9]), app1: Uint8Array.from(app1) };
}

test("EXIF: found, made upright, put back after JFIF", () => {
  for (const le of [true, false]) {
    const { file, app1 } = jpegWithExif(le, 6);
    const seg = S.exifApp1(file);
    assert.deepEqual([...seg], [...app1]);
    const up = S.upright(seg);
    assert.notDeepEqual([...up], [...seg]);
    const e = 4 + 6 + 8 + 2;          // marker+len, Exif\0\0, TIFF header, count
    const val = le ? up[e + 8] | (up[e + 9] << 8) : (up[e + 8] << 8) | up[e + 9];
    assert.equal(val, 1, "orientation 1");
    assert.equal(seg[e + (le ? 8 : 9)], 6, "the original is not changed");
    const plain = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 9, 9, 0xff, 0xda, 0, 2, 0xff, 0xd9]);
    const out = S.withExif(plain, up);
    assert.deepEqual([...out.slice(0, 8)], [...plain.slice(0, 8)], "SOI + APP0 first");
    assert.deepEqual([...out.slice(8, 8 + up.length)], [...up]);
    assert.deepEqual([...out.slice(8 + up.length)], [...plain.slice(8)]);
  }
  assert.equal(S.exifApp1(Uint8Array.from([0x89, 0x50, 0x4e, 0x47])), null);
  assert.equal(S.exifApp1(Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff])), null, "a length past the end");
  assert.equal(S.withExif(Uint8Array.from([1, 2, 3]), Uint8Array.from([9])).length, 3, "not a JPEG: unchanged");
});

test("wired: row menu, originals kept, prefs on this device, DE strings", () => {
  assert.match(SRC, /mkItem\("", "menu\.shrink", shrinkDialog\)/);
  const one = SRC.slice(SRC.indexOf("function shrinkOne("), SRC.indexOf("function shrinkRun("));
  assert.match(one, /uniqueName\(S\.outName\(name, o\.fmt, d\.inDir\)/, "a new name, never over a file");
  assert.doesNotMatch(one, /io\.write\(path/, "the original is never written");
  assert.match(one, /!o\.strip && o\.fmt === "jpg" \? S\.upright\(S\.exifApp1\(src\)\)/);
  const dlg = SRC.slice(SRC.indexOf("function shrinkDialog("), SRC.indexOf("function shrinkEncode("));
  assert.doesNotMatch(dlg, /innerHTML/);
  assert.match(dlg, /savePrefs\(\)/);
  const keys = [...SRC.matchAll(/"(shrink\.[a-zA-Z0-9]+)":/g)].map((m) => m[1]);
  assert.ok(keys.length >= 20);
});

// SHRINK-DIR (Soffitta round 2): into the "Small" folder the name stays.
test("outName same: the name stays, the extension follows the format", function () {
  const SC = require("../files/shrink-core.js");
  assert.equal(SC.outName("Beach.jpg", "jpg", true), "Beach.jpg");
  assert.equal(SC.outName("Beach.png", "webp", true), "Beach.webp");
  assert.equal(SC.outName("Beach.jpg", "jpg"), "Beach (small).jpg");
  const src = fs.readFileSync(path.join(__dirname, "..", "files", "files.js"), "utf8");
  assert.match(src, /join\(parent, "Small"\)/);
  assert.match(src, /if \(st\) return parent;/, "a file named Small: back beside the originals");
});
