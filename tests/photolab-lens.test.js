// Photo Lab › Lens correction (LENS-1): photolab/lens.js (Lensfun
// models, own code) and the EXIF lens tags of files/photos-core.js.
// tests/fixtures/lens/mini.json is four lenses and three cameras of the
// Lensfun database (CC BY-SA 3.0, the Lensfun contributors) as
// oros-models-large tools/lensfun_db.py writes them.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../photolab/lens.js");
const PC = require("../files/photos-core.js");

const FX = path.join(__dirname, "fixtures", "lens");
const db = JSON.parse(fs.readFileSync(path.join(FX, "mini.json"), "utf8"));
const lensNamed = (n) => db.lenses.find((l) => l.n === n);
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, (msg || "") + " " + a + " ≈ " + b);

function solid(w, h, v) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < d.length; i += 4) { d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
  return { w, h, data: d };
}

test("words as Lensfun splits them; every word of the EXIF name must be in the profile's", () => {
  assert.deepEqual(L.norm("EF-S18-55mm f/3.5-5.6 IS STM"), ["ef", "s", "18", "55", "mm", "3.5", "5.6", "is", "stm"]);
  assert.deepEqual(L.norm("50.0mm F1.8"), ["50", "mm", "f", "1.8"].filter((w) => w !== "f"));
  assert.ok(L.fuzzy(L.norm("EF-S18-55mm f/3.5-5.6 IS STM"), "Canon EF-S 18-55mm f/3.5-5.6 IS STM") > 0);
  assert.equal(L.fuzzy(L.norm("EF-S18-55mm f/3.5-5.6 IS II"), "Canon EF-S 18-55mm f/3.5-5.6 IS STM"), 0);
});

test("camera by EXIF make and model; the lens by its EXIF name, mount and crop", () => {
  const cam = L.findCamera(db, "Canon", "Canon EOS 80D");
  assert.equal(cam[2], "Canon EF-S");
  assert.equal(L.findCamera(db, "NIKON CORPORATION", "NIKON D750")[1], "Nikon D750");
  assert.equal(L.findCamera(db, "Canon", "Canon EOS 1D X"), null);
  const r = L.findLenses(db, cam, "Canon", "EF-S18-55mm f/3.5-5.6 IS STM");
  assert.equal(r[0].lens.n, "Canon EF-S 18-55mm f/3.5-5.6 IS STM");
  // an EF-S lens never fits a full-frame body
  assert.equal(L.findLenses(db, L.findCamera(db, "Canon", "Canon EOS 5D Mark IV"), "", "EF-S18-55mm f/3.5-5.6 IS STM").length, 0);
  // another maker's lens is not offered
  assert.equal(L.findLenses(db, cam, "Nikon", "EF-S18-55mm f/3.5-5.6 IS STM").length, 0);
  assert.ok(L.forMount(db, cam).some((l) => l.n === "Canon EF 50mm f/1.8 STM"), "EF lenses fit EF-S bodies");
  assert.deepEqual(L.search(db, "sigma 18-35", null).map(L.name), ["Sigma 18-35mm f/1.8 DC HSM [A]"]);
  assert.deepEqual(L.search(db, "nikkor 35", null).map((l) => l.m), ["Nikon"]);
  // a DX (crop 1.5) lens is not offered for a full-frame body
  assert.deepEqual(L.search(db, "nikkor", L.findCamera(db, "Nikon", "Nikon D750")), []);
});

test("the picture's crop factor: EXIF 35 mm focal length, else the camera, else the lens", () => {
  const cam = L.findCamera(db, "Canon", "Canon EOS 80D"), lens = lensNamed("Canon EF 50mm f/1.8 STM");
  near(L.imageCrop({ focal: 18, f35: 29 }, cam, lens), 29 / 18, 1e-9);
  assert.equal(L.imageCrop({ focal: 18 }, cam, lens), 1.613);
  assert.equal(L.imageCrop(null, null, lens), lens.c);
  assert.equal(L.imageCrop(null, null, null), 1);
});

test("profiles: an exact focal length, Lensfun's spline between two, vignetting by distance", () => {
  const lens = lensNamed("Canon EF-S 18-55mm f/3.5-5.6 IS STM");
  const p18 = L.profile(lens, 18, 3.5);
  assert.deepEqual(p18.dist, { m: "p", t: lens.d[0].slice(2, 5) });
  assert.deepEqual(p18.vig, lens.v.find((r) => r[0] === 18 && r[1] === 3.5).slice(2));
  assert.equal(p18.crop, 1.613);
  assert.equal(p18.aspect, 1.5);
  // 21 mm lies between the 18 and 24 mm rows
  const p21 = L.profile(lens, 21, 0);
  const b18 = lens.d[0][3], b24 = lens.d[1][3];
  assert.ok(p21.dist.t[1] > Math.min(b18, b24) && p21.dist.t[1] < Math.max(b18, b24), "b between its neighbours");
  assert.equal(p21.vig, null, "no aperture, no vignetting");
  // outside the calibrated range: the nearest row
  assert.deepEqual(L.profile(lens, 10, 0).dist.t, lens.d[0].slice(2, 5));
  assert.equal(L.hermite(null, 1, 3, null, 0.5), 2);
  // TCA poly3 keeps its v terms, linear its k
  assert.equal(p18.tca.m, "3");
  near(p18.tca.t[0], lens.tc[0][2], 1e-12);
  const nik = db.lenses.find((l) => (l.tc || []).some((r) => r[1] === "l"));
  assert.equal(L.profile(nik, nik.tc[0][0], 0).tca.m, "l");
});

test("nothing chosen changes nothing; manual vignetting lightens the corners, not the middle", () => {
  const img = solid(120, 80, 100);
  assert.deepEqual(L.apply(img, {}).data, img.data);
  assert.equal(L.active({}), false);
  assert.equal(L.active({ mv: 30 }), true);
  const out = L.apply(img, { mv: 60 });
  const at = (x, y) => out.data[(y * 120 + x) * 4];
  assert.ok(Math.abs(at(60, 40) - 100) <= 1, "middle " + at(60, 40));
  assert.ok(at(0, 0) > 120, "corner " + at(0, 0));
  assert.equal(out.data[3], 255);
});

// A straight vertical line as the lens bends it (made with the inverse
// of the model), then corrected: the line must come back straight.
test("the profile straightens what the lens bent", () => {
  const lens = lensNamed("Canon EF-S 18-55mm f/3.5-5.6 IS STM");
  const prof = L.profile(lens, 18, 0), W = 600, H = 400, crop = 1.613;
  const P = L.plan(W, H, { prof, crop, tca: false, fill: false });
  const cx = (W - 1) / 2, cy = (H - 1) / 2, X = 40, img = solid(W, H, 230);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = x - cx, dy = y - cy, rd = Math.hypot(dx, dy) * P.kd;
    let s = 1;
    if (rd > 0) { let lo = 0, hi = rd * 2; for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (m * P.g(m) < rd) lo = m; else hi = m; } s = lo / rd; }
    const ux = cx + dx * s;
    if (Math.abs(ux - X) < 1.5) { const o = (y * W + x) * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = 20; }
  }
  const darkest = (im, y) => { let b = 0, v = 999; for (let x = 0; x < 120; x++) { const c = im.data[(y * W + x) * 4 + 1]; if (c < v) { v = c; b = x; } } return b; };
  const bent = [5, 200, 394].map((y) => darkest(img, y));
  assert.ok(Math.abs(bent[1] - bent[0]) >= 3, "the lens bent the line: " + bent);
  const out = L.apply(img, { prof, crop, tca: false, fill: false });
  const fixed = [5, 100, 200, 300, 394].map((y) => darkest(out, y));
  fixed.forEach((x) => assert.ok(Math.abs(x - X) <= 1, "straight again: " + fixed));
});

test("fill: a correction that would leave empty edges enlarges just enough", () => {
  const lens = lensNamed("Canon EF-S 18-55mm f/3.5-5.6 IS STM"), prof = L.profile(lens, 18, 0);
  assert.equal(L.plan(600, 400, { prof, crop: 1.613, fill: false }).scale, 1);
  const s = L.plan(600, 400, { prof, crop: 1.613 }).scale;
  assert.ok(s > 0.9 && s < 1.1, "scale " + s);
  // a strong pincushion fix by hand pulls the corners in: enlarge
  const s2 = L.plan(600, 400, { md: -100 }).scale;
  assert.ok(s2 > 1.05, "scale " + s2);
  const out = L.apply(solid(300, 200, 90), { md: -100 });
  for (const [x, y] of [[0, 0], [299, 0], [0, 199], [299, 199], [150, 0], [0, 100]]) {
    assert.equal(out.data[(y * 300 + x) * 4 + 3], 255, "no empty edge at " + x + "," + y);
  }
  const bare = L.apply(solid(300, 200, 90), { md: -100, fill: false });
  assert.equal(bare.data[3], 0, "without fill the corner is empty");
});

test("colour fringes: red and blue move apart from green", () => {
  const W = 400, H = 100, img = solid(W, H, 0);
  for (let y = 0; y < H; y++) for (let x = 350; x < W; x++) { const o = (y * W + x) * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = 255; }
  const out = L.apply(img, { mr: 100, mb: -100, fill: false });
  const row = 50, ch = (x, c) => out.data[(row * W + x) * 4 + c];
  // the edge at x = 350, 150 px from the middle: red reads from further out, blue from nearer in
  let diff = 0;
  for (let x = 345; x < 356; x++) diff += Math.abs(ch(x, 0) - ch(x, 2));
  assert.ok(diff > 100, "red and blue differ along the edge: " + diff);
});

test("EXIF: focal length, f-number, 35 mm focal length and the lens", () => {
  const e = PC.readExif(new Uint8Array(fs.readFileSync(path.join(FX, "canon-18mm.jpg"))));
  assert.equal(e.make, "Canon");
  assert.equal(e.model, "Canon EOS 80D");
  assert.equal(e.focal, 18);
  assert.equal(e.fnum, 3.5);
  assert.equal(e.f35, 29);
  assert.equal(e.lens, "EF-S18-55mm f/3.5-5.6 IS STM");
  assert.equal(e.lensMake, "Canon");
  const g = PC.readExif(new Uint8Array(fs.readFileSync(path.join(__dirname, "fixtures", "photos", "gps.jpg"))));
  assert.equal(g.lens, undefined);
});
