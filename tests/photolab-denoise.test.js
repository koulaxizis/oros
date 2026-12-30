// Photo Lab PL-DN: Reduce noise (photolab/filters.js "denoise"):
// brightness and colour smoothed apart, edges kept, strips give the
// same picture as one piece.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../photolab/filters.js");

function noisy(w, h, amp, seed) {
  const d = new Uint8ClampedArray(w * h * 4), clean = new Float32Array(w * h * 3);
  let s = seed || 7;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  for (let i = 0; i < w * h; i++) {
    const base = (i % w) < w / 2 ? 60 : 190, c = [base, base * 0.8, base * 0.5];
    for (let k = 0; k < 3; k++) { clean[i * 3 + k] = c[k]; d[i * 4 + k] = c[k] + (rnd() - 0.5) * amp; }
    d[i * 4 + 3] = 255;
  }
  return { img: { w, h, data: d }, clean };
}
function rms(a, clean, n) {
  let s = 0;
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const e = a[i * 4 + k] - clean[i * 3 + k]; s += e * e; }
  return Math.sqrt(s / (n * 3));
}

test("denoise is a filter the dialogs and the worker know", () => {
  assert.ok(F.IDS.includes("denoise"));
  assert.ok(F.reach("denoise", { lum: 100, col: 100 }) >= 19);
  assert.equal(F.reach("denoise", { lum: 0, col: 0 }), 1);
});

test("grain goes, the edge stays sharp, alpha is kept", () => {
  const { img, clean } = noisy(160, 120, 50);
  img.data[3] = 0;
  const out = F.run(img, "denoise", { lum: 60, col: 60, detail: 20 });
  assert.equal(out.w, 160); assert.equal(out.h, 120);
  assert.ok(rms(out.data, clean, 160 * 120) < rms(img.data, clean, 160 * 120) / 2.5, "much less noise");
  const row = 60 * 160;
  assert.ok(out.data[(row + 78) * 4] < 100 && out.data[(row + 81) * 4] > 150, "edge two pixels wide at most");
  assert.equal(out.data[3], 0);
  for (let i = 3; i < out.data.length; i += 4) if (i !== 3) assert.equal(out.data[i], 255);
});

test("nothing asked: the same picture back, a copy", () => {
  const { img } = noisy(20, 20, 30);
  const out = F.run(img, "denoise", { lum: 0, col: 0 });
  assert.notEqual(out.data, img.data);
  assert.deepEqual(Array.from(out.data), Array.from(img.data));
});

test("a tall picture in strips matches one piece", () => {
  const { img } = noisy(90, 900, 40, 11);
  const p = { lum: 80, col: 90, detail: 30 };
  const strips = F.run(img, "denoise", p);
  const top = { w: 90, h: 384, data: img.data.slice(0, 90 * 384 * 4) };
  const whole = F.run(top, "denoise", p);
  const pad = F.reach("denoise", p), rows = 384 - pad;
  assert.deepEqual(Array.from(strips.data.subarray(0, 90 * rows * 4)), Array.from(whole.data.subarray(0, 90 * rows * 4)));
});
