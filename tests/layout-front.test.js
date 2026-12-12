"use strict";
// LY-FRONT / LY-ORDER (Chris 2026-12-12): a cover's title drawn as outlines
// over its painting vanished in the rebuild, because every drawing went into
// the one page picture behind the pictures; then a title drawn between two
// pictures still went behind them. The drawings after each picture now go on
// a clear layer right above it, in the PDF's order.
// LY-CLIP (the same day): a cover put together from page pieces came out with
// whole pictures and text the PDF clips away. LY-WRAP: a logo far from the
// text set a 500 pt wrap and pushed every line out of its frame.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "layout/rebuild.js"), "utf8");
const pdfin = fs.readFileSync(path.join(__dirname, "..", "layout/pdfin.js"), "utf8");

test("LY-ORDER: the page picture keeps only what comes before the first picture", () => {
  assert.match(src, /var between = function \(lo, hi\) \{ return function \(i\) \{ return !TEXT_OPS\[ops\.fnArray\[i\]\] && !out\[i\] && \(!paintAt\(i\) \|\| \(i > lo && i < hi\)\); \}; \};/);
  assert.match(src, /var bgOnly = function \(i\) \{ return between\(-1, picAt\.length \? picAt\[0\] : Infinity\)\(i\); \};/);
  // a clip-only path is never dropped (later paints need it)
  assert.match(src, /if \(fn === lib\.OPS\.constructPath\) \{ var a = ops\.argsArray\[i\]; return !\(a && a\[0\] === lib\.OPS\.endPath\); \}/);
  assert.doesNotMatch(src, /lastPic|fgOnly/);
});

test("LY-ORDER: one clear layer per picture with drawings after it, cut to its ink", () => {
  assert.match(src, /picAt\.forEach\(function \(lo, j\) \{/);
  assert.match(src, /var hiI = j \+ 1 < picAt\.length \? picAt\[j \+ 1\] : Infinity/);
  assert.match(src, /draw\(page, hiF, between\(lo, hiI\), true\)/);
  assert.match(src, /background: clear \? "rgba\(0,0,0,0\)" : "#ffffff"/);
  // an empty clear layer is never kept
  assert.match(src, /if \(!img \|\| !inked\(img\.data\)\) return list;/);
  assert.match(src, /var ib = inkOf\(img\.data, img\.width, img\.height\)/);
  assert.match(src, /"pdf-page-" \+ k \+ "-layer-" \+ \(j \+ 1\) \+ "\.png"/);
});

test("LY-ORDER: pictures and layers stack in the PDF's order, under the text", () => {
  assert.match(src, /\.concat\(\(P\.layers \|\| \[\]\)\.map\(function \(L, j\) \{ return \{ at: L\.at \+ 0\.5, L: L, j: j \}; \}\)\)/);
  assert.match(src, /lock: 1, sw: 0, z: 1000 \+ r, nm: "PDF " \+ \(pi \+ 1\) \+ " drawing " \+ \(o\.j \+ 1\)/);
  assert.match(src, /else zOf\[o\.k\] = 1000 \+ r;/);
  assert.match(src, /z: zOf\[k\] \}/);
  assert.match(src, /z: 3000 \+ \(\+\+z\)/);
  assert.doesNotMatch(src, /z: 2000/);
});

test("LY-CLIP: clips from paths, form and group boxes travel with pictures and text", () => {
  assert.match(src, /function paints\(lib, ops, vt\) \{/);
  assert.match(src, /var found = paints\(lib, ops, vp1\.transform\)/);
  assert.match(src, /function clipBy\(m, b, rect\) \{/);
  // a form's matrix is a Float32Array: Array.isArray would miss it
  assert.match(src, /if \(a && a\[0\] && a\[0\]\.length === 6\) set\("m", PI\.mulM\(st\.m, a\[0\]\)\);/);
  assert.match(src, /if \(a && a\[1\] && a\[1\]\.length === 4\) clipBy\(st\.m, Array\.from\(a\[1\]\), true\);/);
  assert.match(src, /if \(pend && a && a\[2\] && a\[2\]\.length === 4\) clipBy\(st\.m, Array\.from\(a\[2\]\), isRect\(a\)\)/);
  assert.match(src, /masked: !!\(inMask \|\| st\.sm \|\| st\.bm\), clip: st\.cl \}\);/);
  assert.match(src, /res\.texts = texts/);
  assert.match(pdfin, /a && a\[0\] && a\[0\]\.length === 6/);
});

test("LY-WRAP: a picture far from the text sets no wrap", () => {
  assert.match(src, /if \(gap <= Math\.max\(18, meas\.body \* 3\)\) im\.wrapGap = gap;/);
});
