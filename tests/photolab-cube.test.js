// PRF-3 (profiles study, data packs instead of plugins): Photo Lab reads
// .cube colour looks as numbers only, applies them with an amount, and
// writes the orOS looks as .cube files other programs can use.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const A = require("../photolab/adjust.js");
const FX = require("../designkit/fx.js");

const IDENT2 = "TITLE \"id\"\nLUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n";
function img(px) { return { w: px.length / 4, h: 1, data: new Uint8ClampedArray(px) }; }

test("parseCube reads 3D tables and refuses the rest", () => {
  const l = A.parseCube(IDENT2);
  assert.equal(l.n, 2);
  assert.equal(l.data.length, 24);
  assert.equal(A.parseCube("LUT_1D_SIZE 4\n0 0 0\n"), null);
  assert.equal(A.parseCube("LUT_3D_SIZE 65\n"), null);
  assert.equal(A.parseCube("LUT_3D_SIZE 2\n0 0 0\n"), null, "too few rows");
  assert.equal(A.parseCube(IDENT2 + "1 1 1\n"), null, "too many rows");
  assert.equal(A.parseCube("LUT_3D_SIZE 2\nLUT_3D_SIZE 2\n"), null, "two sizes");
  assert.equal(A.parseCube("<script>alert(1)</script>"), null);
  // DOMAIN_MAX rescales to 0–1.
  const d = A.parseCube("DOMAIN_MAX 2 2 2\nLUT_3D_SIZE 2\n" + IDENT2.split("\n").slice(2).map((r) => r && r.split(" ").map((v) => v * 2).join(" ")).join("\n"));
  assert.deepEqual(Array.from(d.data), Array.from(l.data));
});

test("cube: identity keeps pixels, amount mixes, alpha 0 untouched", () => {
  const lut = A.parseCube(IDENT2);
  const a = img([10, 200, 77, 255, 1, 2, 3, 0]);
  assert.equal(A.run(a, "cube", { lut, a: 100 }), true);
  assert.deepEqual(Array.from(a.data), [10, 200, 77, 255, 1, 2, 3, 0]);
  // An inverting table at 50% lands half way.
  const inv = { n: 2, data: lut.data.map((v) => 1 - v) };
  const b = img([0, 255, 100, 255]);
  A.run(b, "cube", { lut: inv, a: 50 });
  assert.deepEqual(Array.from(b.data), [128, 128, 128, 255]);
  const c = img([0, 255, 100, 255]);
  A.run(c, "cube", { lut: inv, a: 0 });
  assert.deepEqual(Array.from(c.data), [0, 255, 100, 255]);
  assert.equal(A.run(img([0, 0, 0, 255]), "cube", { lut: { n: 3, data: new Float32Array(5) } }), false, "a broken table does nothing");
});

test("lookCube: every orOS look as a .cube that gives the same colours", () => {
  const N = 600, src = new Uint8ClampedArray(N * 4);
  for (let i = 0; i < src.length; i++) src[i] = i % 4 === 3 ? 255 : (i * 97 + 13) % 256;
  const looks = FX.FILTERS.filter((f) => f.id !== "none");
  assert.ok(looks.length >= 12);
  for (const f of looks) {
    const text = A.lookCube(FX, f.id, 33, f.en);
    assert.match(text, /^# orOS look /);
    assert.match(text, /\nLUT_3D_SIZE 33\n/);
    const lut = A.parseCube(text);
    assert.ok(lut, f.id);
    const viaCube = img(src), direct = img(src);
    A.run(viaCube, "cube", { lut, a: 100 });
    A.run(direct, "fx", A.colourOnly(FX.filterById(f.id).p), FX);   // colour only: no vignette, blur, sharpen
    let worst = 0;
    for (let i = 0; i < src.length; i++) worst = Math.max(worst, Math.abs(viaCube.data[i] - direct.data[i]));
    assert.ok(worst <= 4, f.id + " differs by " + worst);
  }
  assert.equal(A.lookCube(FX, "nope"), "");
  assert.doesNotMatch(A.lookCube(FX, "warm", 2, 'a"b\nc'), /a"b/, "the title cannot break the file");
});

test("cube: in the menu, translated EN/EL/DE", () => {
  const panels = fs.readFileSync(path.join(__dirname, "../photolab/panels.js"), "utf8");
  assert.match(panels, /id: "adjCube"/);
  global.window = global.window || {};
  const S = fs.readFileSync(path.join(__dirname, "../photolab/strings.js"), "utf8");
  const de = fs.readFileSync(path.join(__dirname, "../i18n/de/photolab.js"), "utf8");
  for (const k of ["menu.adjCube", "adjk.cube", "adj.amount", "hint.cube", "btn.saveCube", "msg.cubeBad", "msg.cubeSaved"]) {
    assert.equal(S.split('"' + k + '"').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '"'), k + " in DE");
  }
});

test("an orOS look saved as .cube opens in Montage", () => {
  const M = require("../montage/core.js");
  const lut = M.parseCube(A.lookCube(FX, "aegean", 33, "Aegean"));
  assert.ok(lut);
  assert.equal(lut.n, 33);
});
