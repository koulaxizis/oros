"use strict";
// OTF-CFF (Chris 2026-12-12 «Ναι, μετατροπή στη συσκευή»): a font with
// PostScript (CFF) outlines becomes a TrueType one on the device.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const F = require(path.join(__dirname, "..", "designkit/fonts.js"));
const fk = require(path.join(__dirname, "..", "vendor/pdf-lib/fontkit.umd.min.js"));

// a CFF font: the one fontkit's own tests ship is not here, so one from the system when present
const OTF = ["/usr/share/fonts/opentype/inter/Inter-Regular.otf", "/usr/share/fonts/opentype/inter/Inter-Thin.otf"].find((p) => fs.existsSync(p));
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);

test("a cubic becomes quadratics that stay on it", () => {
  const q = F.cubicToQuads(0, 0, 0, 552, 448, 1000, 1000, 1000, 0.25);
  assert.ok(q.length >= 2 && q.length <= 32);
  const last = q[q.length - 1];
  assert.deepEqual([last[2], last[3]], [1000, 1000]);
  // every piece's midpoint lies near the cubic's point at the same t
  q.forEach((p, i) => {
    const t = (i + 0.5) / q.length, u = 1 - t;
    const cx = 3 * u * u * t * 0 + 3 * u * t * t * 448 + t * t * t * 1000, cy = 3 * u * u * t * 552 + 3 * u * t * t * 1000 + t * t * t * 1000;
    const a = i ? q[i - 1] : [0, 0, 0, 0], mx = 0.25 * a[2] + 0.5 * p[0] + 0.25 * p[2], my = 0.25 * a[3] + 0.5 * p[1] + 0.25 * p[3];
    assert.ok(Math.hypot(mx - cx, my - cy) < 1, "piece " + i);
  });
});

test("a TrueType font is not touched", async () => {
  const ttf = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf";
  if (!fs.existsSync(ttf)) return;
  assert.equal(await F.toTrueType(ab(fs.readFileSync(ttf))), null);
});

test("a CFF font becomes TrueType with the same glyphs, widths and names", { skip: !OTF }, async () => {
  const src = fs.readFileSync(OTF);
  assert.equal(F.check(ab(src)).err, "outlines");
  const out = await F.toTrueType(ab(src));
  assert.ok(out instanceof ArrayBuffer);
  const c = F.check(out);
  assert.equal(c.ok, true, c.err);
  assert.equal(c.info.family, F.check(ab(src), { cff: true }).info.family);
  const a = fk.create(src), b = fk.create(Buffer.from(out));
  assert.equal(b.numGlyphs, a.numGlyphs);
  assert.ok(b.directory.tables.glyf && !b.directory.tables["CFF "]);
  for (const cp of [0x41, 0x67, 0x3b1, 0x3a9, 0x30]) {
    const ga = a.glyphForCodePoint(cp), gb = b.glyphForCodePoint(cp);
    assert.equal(gb.id, ga.id);
    assert.equal(gb.advanceWidth, ga.advanceWidth);
    const ba = ga.path.bbox, bb = gb.path.bbox;
    for (const k of ["minX", "minY", "maxX", "maxY"]) assert.ok(Math.abs(ba[k] - bb[k]) <= 1, cp.toString(16) + " " + k);
  }
  // the whole file's checksum adjustment is right
  const v = new DataView(out);
  let sum = 0;
  for (let i = 0; i + 4 <= out.byteLength; i += 4) sum = (sum + v.getUint32(i)) >>> 0;
  assert.equal(sum, 0xB1B0AFBA);
});

test("a fixture with curves: an O with its counter and a Greek alpha, prefix in its PostScript name", async () => {
  const src = fs.readFileSync(path.join(__dirname, "fixtures/fonts/oros-test-cff-curve.otf"));
  const out = await F.toTrueType(ab(src));
  const c = F.check(out);
  assert.equal(c.ok, true, c.err);
  assert.equal(c.info.ps, "NF-OrosCurve-Regular");
  const a = fk.create(src), b = fk.create(Buffer.from(out));
  for (const cp of [0x4f, 0x3b1]) {
    const ga = a.glyphForCodePoint(cp), gb = b.glyphForCodePoint(cp);
    assert.equal(gb.advanceWidth, ga.advanceWidth);
    const ba = ga.path.bbox, bb = gb.path.bbox;
    for (const k of ["minX", "minY", "maxX", "maxY"]) assert.ok(Math.abs(ba[k] - bb[k]) <= 1, cp.toString(16) + " " + k);
    // two contours, each turned clockwise (TrueType), quadratic curves
    const cmds = gb.path.commands;
    assert.equal(cmds.filter((x) => x.command === "moveTo").length, 2);
    assert.ok(cmds.some((x) => x.command === "quadraticCurveTo") && !cmds.some((x) => x.command === "bezierCurveTo"));
  }
});

test("Layout imports a .otf through the conversion and matches a maker's prefix", () => {
  const fsrc = fs.readFileSync(path.join(__dirname, "..", "designkit/fonts.js"), "utf8");
  assert.match(fsrc, /return check\(buf\)\.err === "outlines" \? toTrueType\(buf\)/);
  const io = fs.readFileSync(path.join(__dirname, "..", "layout/io.js"), "utf8");
  assert.match(io, /replace\(\/\^\[A-Za-z\]\{1,3\}\[-_\]\/, ""\)/);
  assert.match(io, /if \(!c\.ok && c\.err !== "outlines"\) return null;/);
});
