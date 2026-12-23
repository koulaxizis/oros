// Photo Lab panorama (PANO-1): photo/pano.js on synthetic views of a
// textured sphere taken by turning the camera (tests/fixtures/pano).
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const PN = require("../photolab/pano.js");
const SC = require("./fixtures/pano/scene.js");

const tex = SC.world(5);
const F = 320, VW = 400, VH = 300;
// held by hand: a little pitch and roll unless flat is asked
function views(yaws, gains, level) {
  return yaws.map((y, i) => SC.view(tex, VW, VH, F, y, level ? 0 : 0.02 * (i % 2), level ? 0 : 0.01 * (i - (yaws.length - 1) / 2), gains ? gains[i] : 1));
}
const F35 = F * Math.hypot(36, 24) / Math.hypot(VW, VH);   // f = f35 · diagonal / 43.27
function stitch(imgs, proj, f35, crop) {
  PN.job({ cmd: "begin", proj, cap: 4e6 });
  imgs.forEach((im) => PN.job({ cmd: "add", img: im, f35: f35 || 0 }));
  const s = PN.job({ cmd: "solve" });
  const out = PN.job({ cmd: "render", crop: crop !== false });
  return { s, out };
}
// The true picture at panorama pixel (X, Y) of a level turn: back
// through the reference photo's cylinder (the reference is the identity).
function truth(s, X, Y, yaws, c) {
  const R = SC.rot(yaws[s.ref], 0, 0);
  const u = X / s.scale + s.minX, v = Y / s.scale + s.minY, th = u / s.f;
  const d = [Math.sin(th), v / s.f, Math.cos(th)];
  const dx = R[0] * d[0] + R[1] * d[1] + R[2] * d[2], dy = R[3] * d[0] + R[4] * d[1] + R[5] * d[2], dz = R[6] * d[0] + R[7] * d[1] + R[8] * d[2];
  tex(Math.atan2(dx, dz), Math.atan2(dy, Math.hypot(dx, dz)), c);
  return c;
}

test("homography: exact for four or more points, and its inverse", () => {
  const H = [1.1, 0.05, 20, -0.03, 0.95, -10, 1e-4, -2e-4, 1];
  const a = [], b = [];
  for (let i = 0; i < 12; i++) { const x = (i * 37) % 200 - 100, y = (i * 53) % 160 - 80; a.push({ x, y }); b.push(PN.apply3(H, x, y)); }
  const G = PN.homography(a, b);
  for (let i = 0; i < 9; i++) assert.ok(Math.abs(G[i] - H[i]) < 1e-6 * (1 + Math.abs(H[i])), "h" + i);
  const I = PN.mul3(PN.inv3(G), G);
  [1, 0, 0, 0, 1, 0, 0, 0, 1].forEach((v, i) => assert.ok(Math.abs(I[i] / I[8] - v) < 1e-9));
});

test("RANSAC keeps the model and drops the wrong matches", () => {
  const H = [1, 0.02, 120, -0.02, 1, 4, 2e-4, 0, 1], a = [], b = [];
  for (let i = 0; i < 80; i++) { const x = (i * 71) % 300 - 150, y = (i * 29) % 220 - 110; a.push({ x, y }); b.push(i % 4 === 3 ? { x: (i * 13) % 300, y: (i * 7) % 200 } : PN.apply3(H, x, y)); }
  const r = PN.ransacH(a, b, 2, 500);
  assert.strictEqual(r.inliers.length, 60);
  assert.ok(r.inliers.every((i) => i % 4 !== 3));
});

test("focal length from a homography of a turning camera", () => {
  for (const f of [300, 800, 2000]) {
    const R = SC.rot(0.3, 0.05, 0.02);   // H = K Rᵀ K⁻¹ (centred coordinates)
    const K = [f, 0, 0, 0, f, 0, 0, 0, 1], Ki = [1 / f, 0, 0, 0, 1 / f, 0, 0, 0, 1], Rt = [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
    const H = PN.mul3(K, PN.mul3(Rt, Ki));
    const e = PN.focalFromH(H.map((v) => v / H[8]));
    assert.ok(Math.abs(e - f) / f < 0.01, f + " → " + e);
  }
});

test("largest rectangle of covered cells", () => {
  const w = 6, h = 4, c = new Uint8Array([
    0, 1, 1, 1, 0, 0,
    1, 1, 1, 1, 1, 0,
    1, 1, 1, 1, 1, 1,
    0, 1, 1, 1, 1, 0]);
  const r = PN.largestRect(c, w, h);
  assert.deepStrictEqual([r.x, r.y, r.w, r.h], [1, 0, 3, 4]);
});

test("four turned photos become one cylinder panorama like the scene itself", () => {
  const yaws = [-0.75, -0.25, 0.25, 0.75];
  const { s, out } = stitch(views(yaws, [1, 0.85, 1.1, 0.95], true), "cyl", F35);
  assert.deepStrictEqual(s.used, [0, 1, 2, 3]);
  // 1.5 rad of turn plus one field of view (2 atan(200 / 320) ≈ 1.12 rad)
  assert.ok(out.w > 2.4 * F && out.w < 2.7 * F, "width " + out.w);
  assert.ok(out.h > 0.8 * VH && out.h <= VH + 2, "height " + out.h);   // the cylinder takes the corners
  for (let i = 3; i < out.data.length; i += 4) assert.strictEqual(out.data[i], 255, "the crop is covered all over");
  // close to the true scene: only the edges of shapes differ a little
  let err = 0, n = 0, big = 0; const c = [0, 0, 0];
  for (let Y = 4; Y < out.h - 4; Y += 3) for (let X = 4; X < out.w - 4; X += 3) {
    truth(s, X + out.crop.x, Y + out.crop.y, yaws, c);
    const o = (Y * out.w + X) * 4, e = (Math.abs(out.data[o] - c[0]) + Math.abs(out.data[o + 1] - c[1]) + Math.abs(out.data[o + 2] - c[2])) / 3;
    err += e; n++; if (e > 40) big++;
  }
  assert.ok(err / n < 8, "mean error " + (err / n));
  assert.ok(big / n < 0.05, "far off " + (big / n));
});

test("held by hand, without EXIF: the focal length is found and every photo joins", () => {
  const { s, out } = stitch(views([-0.75, -0.25, 0.25, 0.75], [1, 0.85, 1.1, 0.95]), "cyl");
  assert.deepStrictEqual(s.used, [0, 1, 2, 3]);
  assert.ok(Math.abs(s.f - F) / F < 0.04, "focal " + s.f);
  assert.ok(out.w > 2.3 * F && out.h > 0.75 * VH);
  for (let i = 3; i < out.data.length; i += 4) assert.strictEqual(out.data[i], 255);
});

test("the exposure gains even out a darker photo", () => {
  const g = PN.gains(2, [[0, 0.5], [0.4, 0]], [[0, 100], [100, 0]]);
  // the gap of 0.1 shrinks to under a third; the prior keeps both near 1
  assert.ok(g[0] < 1 && g[1] > 1 && Math.abs(g[0] * 0.5 - g[1] * 0.4) < 0.033, JSON.stringify(g));
});

test("the EXIF 35 mm focal length is used when there is one", () => {
  const { s } = stitch(views([-0.3, 0.3]), "cyl", F35);
  assert.ok(Math.abs(s.f - F) < 0.5);
});

test("flat: a few photos on one plane; a photo of something else is left out", () => {
  const imgs = views([-0.25, 0.05, 0.3]);
  const other = SC.view(SC.world(99), VW, VH, F, 0, 0, 0, 1);
  const { s, out } = stitch([imgs[0], other, imgs[1], imgs[2]], "flat");
  assert.deepStrictEqual(s.left, [1]);
  assert.deepStrictEqual(s.used, [0, 2, 3]);
  assert.ok(out.w > 1.4 * VW && out.h > 0.7 * VH);
});

test("not one pair overlaps: an error, never a made-up picture", () => {
  PN.job({ cmd: "begin", proj: "cyl" });
  PN.job({ cmd: "add", img: SC.view(tex, VW, VH, F, -1.2, 0, 0, 1) });
  PN.job({ cmd: "add", img: SC.view(tex, VW, VH, F, 1.2, 0, 0, 1) });
  assert.throws(() => PN.job({ cmd: "solve" }), /pano-none/);
  PN.job({ cmd: "cancel" });
});

test("wiring: worker, local jobs, Merge photos mode, strings EN/EL, help", () => {
  const rd = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  assert.match(rd("photolab/worker.js"), /importScripts\([^)]*"stack\.js", "pano\.js"/);
  assert.match(rd("photolab/worker.js"), /case "pano": return PLW\.pano\.job\(a\)/);
  assert.match(rd("photolab/jobs.js"), /case "pano":/);
  const ui = rd("photolab/stackui.js");
  assert.match(ui, /"pano"/);
  assert.match(rd("photolab/panels.js"), /pano\.js/);
  const S = rd("photolab/strings.js");
  for (const k of ["mg.pano", "mg.proj", "mg.cyl", "mg.flat", "mg.crop", "mg.panoNone", "mg.panoLeft", "mg.panoName", "mg.panoFlat"]) {
    assert.strictEqual(S.split('"' + k + '"').length - 1, 2, k + " in EN and EL");
  }
  assert.match(rd("photolab/help.en.txt"), /Panorama/);
  assert.match(rd("photolab/help.el.txt"), /Πανόραμα/);
  assert.doesNotMatch(rd("photolab/pano.js"), /innerHTML|eval\(|new Function/);
});
