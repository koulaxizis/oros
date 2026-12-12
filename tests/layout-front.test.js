"use strict";
// LY-FRONT (Chris 2026-12-12): a cover's title drawn as outlines over its
// painting vanished in the rebuild, because every drawing went into the one
// page picture behind the pictures. Drawings painted after the last picture
// of their own now go on a clear layer in front of the pictures.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "layout/rebuild.js"), "utf8");

test("drawings after the last picture go on a clear layer in front", () => {
  assert.match(src, /var bgOnly = function \(i\) \{ return !TEXT_OPS\[ops\.fnArray\[i\]\] && !out\[i\] && !\(lastPic >= 0 && i > lastPic && paintAt\(i\)\); \};/);
  assert.match(src, /var fgOnly = function \(i\) \{ return !TEXT_OPS\[ops\.fnArray\[i\]\] && !out\[i\] && !\(i < lastPic && paintAt\(i\)\); \};/);
  // a clip-only path is never dropped from either layer (later paints need it)
  assert.match(src, /if \(fn === lib\.OPS\.constructPath\) \{ var a = ops\.argsArray\[i\]; return !\(a && a\[0\] === lib\.OPS\.endPath\); \}/);
  assert.match(src, /background: clear \? "rgba\(0,0,0,0\)" : "#ffffff"/);
  assert.match(src, /draw\(page, hi, fgOnly, true\)/);
  assert.match(src, /return toBlob\(c, "image\/png"\);/);
});

test("the front layer sits over the pictures and under the text, locked", () => {
  assert.match(src, /z: 2000, nm: "PDF " \+ \(pi \+ 1\) \+ " front" \}/);
  assert.match(src, /lock: 1, sw: 0, z: 2000/);
  // pictures are 1000 + k, text frames 3000 + n, the page's drawings 1
  assert.match(src, /z: 1000 \+ k/);
  assert.match(src, /z: 3000 \+ \(\+\+z\)/);
  // an empty clear layer is never kept
  assert.match(src, /if \(!img \|\| !inked\(img\.data\)\) return null;/);
});
