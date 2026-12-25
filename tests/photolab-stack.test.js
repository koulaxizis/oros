// Photo Lab › Merge photos (STACK-1): photolab/stack.js — alignment,
// exposure fusion (Mertens) and focus stacking on made scenes.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../photolab/stack.js");

function scene(w, h, seed) {
  const d = new Uint8ClampedArray(w * h * 4);
  let s = seed;
  const r = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const blobs = [];
  for (let i = 0; i < 50; i++) blobs.push([r() * w, r() * h, 4 + r() * 30, r() * 255, r() * 255, r() * 255]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let c = [120, 110, 100];
    for (const b of blobs) if ((x - b[0]) ** 2 + (y - b[1]) ** 2 < b[2] ** 2) c = [b[3], b[4], b[5]];
    const o = (y * w + x) * 4;
    d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
  }
  return { w, h, data: d };
}
function exposed(img, k) {
  const d = new Uint8ClampedArray(img.data);
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = 255 * Math.min(1, Math.pow(Math.pow(img.data[i + c] / 255, 2.2) * k, 1 / 2.2));
  return { w: img.w, h: img.h, data: d };
}
function blurred(img, keepLeft) {
  const o = { w: img.w, h: img.h, data: new Uint8ClampedArray(img.data) };
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    if ((x < img.w / 2) === keepLeft) continue;
    for (let c = 0; c < 3; c++) {
      let s = 0, n = 0;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        const yy = Math.min(img.h - 1, Math.max(0, y + dy)), xx = Math.min(img.w - 1, Math.max(0, x + dx));
        s += img.data[(yy * img.w + xx) * 4 + c]; n++;
      }
      o.data[(y * img.w + x) * 4 + c] = s / n;
    }
  }
  return o;
}
function meanDiff(a, b, x0, x1, y0, y1) {
  let e = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { e += Math.abs(a.data[(y * a.w + x) * 4 + 1] - b.data[(y * b.w + x) * 4 + 1]); n++; }
  return e / n;
}

test("pyramids collapse back to the picture", () => {
  const img = scene(97, 61, 3), f = new Float32Array(97 * 61);
  for (let i = 0; i < f.length; i++) f[i] = img.data[i * 4] / 255;
  const L = S.lapPyr(f, 97, 61, 1, 4), R = S.collapse(L, 1);
  let m = 0;
  for (let i = 0; i < f.length; i++) m = Math.max(m, Math.abs(R.f[i] - f[i]));
  assert.ok(m < 1e-5, "max error " + m);
});

test("align finds a shift, a turn and a size change between two exposures", () => {
  const W = 480, H = 320, a = scene(W, H, 7), CX = (W - 1) / 2, CY = (H - 1) / 2;
  const th = 0.02, s = 1.03, c = Math.cos(th) * s, sn = Math.sin(th) * s;
  const m = [c, -sn, 12 + CX - c * CX + sn * CY, sn, c, -9 + CY - sn * CX - c * CY];
  const b = exposed(S.warp(a, m, W, H), 0.4);           // moved and darker
  const got = S.align(S.prepare(a), b);
  assert.ok(S.sane(got));
  // got maps the reference into b: warping b by it gives a back
  const back = S.warp(b, got, W, H), plain = exposed(a, 0.4);
  assert.ok(meanDiff(back, plain, 40, W - 40, 40, H - 40) < 3, "aligned " + meanDiff(back, plain, 40, W - 40, 40, H - 40));
  assert.ok(meanDiff(b, plain, 40, W - 40, 40, H - 40) > 10, "not aligned before");
  assert.equal(S.sane([2, 0, 0, 0, 2, 0]), false);
  assert.equal(S.sane(null), false);
});

test("exposure fusion keeps detail from the dark and the bright shot", () => {
  const W = 240, H = 160, a = scene(W, H, 11), shots = [exposed(a, 0.03), exposed(a, 1), exposed(a, 6)];
  const M = S.merger("hdr", W, H);
  shots.forEach((x) => M.weigh(x));
  shots.forEach((x) => M.add(x));
  const r = M.result();
  assert.equal(r.w, W);
  assert.equal(r.data[3], 255);
  // fewer clipped pixels than the bright shot, fewer black ones than the dark shot
  const count = (img, test) => { let n = 0; for (let i = 0; i < img.data.length; i += 4) if (test(img.data[i + 1])) n++; return n; };
  assert.ok(count(r, (v) => v >= 254) < count(shots[2], (v) => v >= 254));
  assert.ok(count(r, (v) => v <= 8) < count(shots[0], (v) => v <= 8));
  assert.throws(() => S.merger("hdr", W, H).add(shots[0]), /weigh/);
});

test("focus stack takes the sharp half of each photo", () => {
  const W = 240, H = 160, a = scene(W, H, 5), left = blurred(a, true), right = blurred(a, false);
  const M = S.merger("focus", W, H);
  M.add(left); M.add(right);
  const r = M.result();
  assert.ok(meanDiff(r, a, 8, 110, 8, H - 8) < meanDiff(right, a, 8, 110, 8, H - 8) / 2);
  assert.ok(meanDiff(r, a, 130, W - 8, 8, H - 8) < meanDiff(left, a, 130, W - 8, 8, H - 8) / 2);
  assert.throws(() => M.add(scene(10, 10, 1)), /size/);
});

test("the job keeps one merge between its steps", () => {
  const W = 120, H = 80, a = scene(W, H, 9);
  assert.throws(() => S.job({ cmd: "add", img: a }), /stack/);
  assert.equal(S.job({ cmd: "begin", mode: "focus", w: W, h: H }), true);
  S.job({ cmd: "ref", img: a });
  const m = S.job({ cmd: "align", img: a });
  assert.ok(Math.abs(m[0] - 1) < 1e-3 && Math.abs(m[2]) < 0.5 && Math.abs(m[5]) < 0.5, JSON.stringify(m));
  S.job({ cmd: "add", img: a, m });
  S.job({ cmd: "add", img: a });
  const r = S.job({ cmd: "end" });
  assert.ok(meanDiff(r, a, 0, W, 0, H) < 1.5);
  assert.throws(() => S.job({ cmd: "end" }), /stack/);
});
