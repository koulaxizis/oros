// Maps transit wave T8: contour lines and hill shading (maps/terrain-core.js).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../maps/terrain-core.js");

function enc(h) { const v = h + 32768; return [Math.floor(v / 256), Math.floor(v) % 256, Math.round((v % 1) * 256)]; }
function tile(fn, w, h) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = enc(fn(x, y)); const o = (y * w + x) * 4; rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = 255; }
  return rgba;
}
test("Terrarium decoding", () => {
  const el = T.decodeTerrarium(tile((x) => [0, 1234.5, -12, 2917][x], 4, 1), 4, 1);
  assert.deepEqual(Array.from(el).map((v) => Math.round(v * 10) / 10), [0, 1234.5, -12, 2917]);
});
test("hill shading: flat is clear, the slope away from the light is dark", () => {
  const w = 16, h = 16, mpp = 30;
  const flat = T.hillshade(new Float32Array(w * h).fill(500), w, h, mpp);
  assert.ok(flat.every((a) => a === 0), "flat ground stays clear");
  // rising to the south-east faces the north-west light (lit); rising to the north-west faces away (in shade)
  const dark = T.hillshade(Float32Array.from({ length: w * h }, (_, i) => 1000 - ((i % w) + Math.floor(i / w)) * 20), w, h, mpp);
  const lit = T.hillshade(Float32Array.from({ length: w * h }, (_, i) => 1000 + ((i % w) + Math.floor(i / w)) * 20), w, h, mpp);
  assert.ok(dark[8 * w + 8] > 100 && lit[8 * w + 8] === 0, "dark " + dark[8 * w + 8] + " lit " + lit[8 * w + 8]);
});
test("contours: a cone gives closed rings at each interval, index lines every fifth", () => {
  const w = 64, h = 64;
  const el = Float32Array.from({ length: w * h }, (_, i) => { const x = i % w - 32, y = Math.floor(i / w) - 32; return 1000 - Math.sqrt(x * x + y * y) * 20; });
  const c = T.contours(el, w, h, 50);
  assert.deepEqual(c.map((l) => l.h).slice(0, 3), [100, 150, 200]);
  assert.ok(c.every((l) => l.segs.length % 4 === 0 && l.segs.length > 0));
  assert.equal(c.find((l) => l.h === 500).index, true);
  assert.equal(c.find((l) => l.h === 450).index, false);
  const ring = c.find((l) => l.h === 800).segs;   // radius 10 px
  for (let i = 0; i < ring.length; i += 2) { const r = Math.hypot(ring[i] - 32, ring[i + 1] - 32); assert.ok(r > 9 && r < 11, "on the ring: " + r); }
  assert.deepEqual(T.contours(new Float32Array(16).fill(3), 4, 4, 10), [], "flat: no line");
  assert.equal(T.intervalFor(10), 200); assert.equal(T.intervalFor(12), 50); assert.equal(T.intervalFor(16), 10);
});
test("tiles of a box, the source of an over-zoomed tile, URLs", () => {
  const t = T.tilesForBox([23.6, 37.9, 23.9, 38.1]);
  assert.ok(t.length > 20 && t.length < 200, String(t.length));
  assert.ok(t.every(([z]) => z >= 8 && z <= 12));
  assert.equal(T.tilesForBox([-180, -85, 180, 85]), null, "the world is too big");
  assert.deepEqual(T.sourceOf(14, 9295, 6324), { z: 12, x: 2323, y: 1581, sx: 192, sy: 0, size: 64 });
  assert.deepEqual(T.sourceOf(11, 1, 2), { z: 11, x: 1, y: 2, sx: 0, sy: 0, size: 256 });
  assert.equal(T.demUrl("https://example.org/t/{z}/{x}/{y}.png", 12, 3, 4), "https://example.org/t/12/3/4.png");
  assert.equal(T.demUrl("javascript:x", 1, 2, 3), "");
  assert.ok(Math.abs(T.metersPerPixel(12, 1581) - 30.4) < 1);
});
