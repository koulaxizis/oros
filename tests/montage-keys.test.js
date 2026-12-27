// Montage KF-2 (ΠΡΦ-6 wave A): keyframes on every setting, with eases.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const C = require(path.join(__dirname, "..", "montage/core.js"));
const G = require(path.join(__dirname, "..", "montage/gl.js"));

const T0 = 1760000000000;
const H = (c) => c.repeat(64);
const VID = H("a") + ".mp4", PIC = H("c") + ".jpg";
const proj = (d) => d.projects.p1;
const J = (x) => JSON.stringify(x);
const near = (a, b, e) => assert.ok(Math.abs(a - b) < (e || 1e-9), a + " ≈ " + b);

function base() {
  let d = C.newProject(C.merge(null, null), { name: "Keys" }, T0, "p1");
  d = C.addItem(d, "p1", { id: "v1", k: "video", tr: "main", src: VID, len: 20, in: 0, out: 10, lk: { b: 20, c: 0, s: 0, t: 0 }, bd: { w: 2, col: "#ff0000", r: 10 } }, T0 + 1);
  d = C.addItem(d, "p1", { id: "t1", k: "title", tr: "tt", at: 0, d: 5, text: { t: "Hi", sz: 8 } }, T0 + 2);
  return d;
}
const layer = (d, t, id) => C.framePlan(proj(d), t).find((x) => x.id === id);

test("a setting moves only once a key holds it; the others keep the clip's value", () => {
  let d = base(), v = proj(d).items.v1;
  // a key on size only: the look stays the clip's
  let kf = C.kfSet(v, 0, { s: 1 });
  kf = C.kfSet(Object.assign({}, v, { kf }), 4, { s: 2 });
  assert.equal("lb" in kf[0], false);
  d = C.setItem(d, "p1", "v1", { kf }, T0 + 3); v = proj(d).items.v1;
  assert.deepEqual(layer(d, 2, "v1").lk, { b: 20, c: 0, s: 0, t: 0 });
  // the first key on brightness: the other keys take the clip's 20, so nothing jumps before it
  kf = C.kfSet(v, 4, { lb: -60 });
  assert.equal(kf[0].lb, 20); assert.equal(kf[1].lb, -60);
  d = C.setItem(d, "p1", "v1", { kf }, T0 + 4); v = proj(d).items.v1;
  near(layer(d, 2, "v1").lk.b, -20);
  assert.equal(layer(d, 8, "v1").lk.b, -60);
  // the panel's view: all settings, keyed or not
  const all = C.kfAll(v, 2);
  assert.equal(all.lc, 0); assert.equal(all.bw, 2); assert.equal(all.br, 10); assert.equal(all.fs, 100);
  assert.ok(!("tz" in all), "a video has no text size");
  assert.equal(J(C.merge(d, d)), J(d));
});

test("rotation, blur, filter strength, border and title size reach the frame", () => {
  let d = base(), v = proj(d).items.v1, tt = proj(d).items.t1;
  let kf = C.kfSet(v, 0, { r: 0, bl: 0, fs: 100, bw: 0 });
  kf = C.kfSet(Object.assign({}, v, { kf }), 2, { r: 90, bl: 50, fs: 0, bw: 4, br: 0 });
  d = C.setItem(d, "p1", "v1", { kf, flt: "mono" }, T0 + 5);
  const L = layer(d, 1, "v1");
  near(L.ang, 45); near(L.bl, 25); near(L.fs, 0.5);
  assert.deepEqual(L.bd, { w: 2, col: "#ff0000", r: 5 }, "br first keyed at 2 s: the 0 s key took the clip's 10");
  const L2 = layer(d, 3, "v1");
  assert.deepEqual(L2.bd, { w: 4, col: "#ff0000", r: 0 });
  assert.equal(L2.fs, 0);
  assert.equal(layer(d, 0, "v1").ang, undefined, "no turn at 0°");
  // border keyed to nothing: no border
  const v2 = proj(d).items.v1;
  d = C.setItem(d, "p1", "v1", { kf: C.kfSet(v2, 2, { bw: 0, br: 0 }) }, T0 + 6);
  assert.equal(layer(d, 5, "v1").bd, undefined);
  // title text size
  let tk = C.kfSet(tt, 0, { tz: 8 });
  tk = C.kfSet(Object.assign({}, tt, { kf: tk }), 4, { tz: 16 });
  d = C.setItem(d, "p1", "t1", { kf: tk }, T0 + 7);
  near(layer(d, 2, "t1").text.sz, 12);
  assert.equal(proj(d).items.t1.text.sz, 8, "the clip's own size stays");
  // values outside the range clamp; a setting the clip cannot have is dropped
  d = C.setItem(d, "p1", "t1", { kf: [{ t: 0, tz: 99, lb: 50, r: 900 }] }, T0 + 8);
  assert.deepEqual(proj(d).items.t1.kf, [{ t: 0, x: 0, y: 0, s: 1, o: 100, r: 360, tz: 40 }]);
});

test("eases: smooth, speed up, slow down, hold; on sound too", () => {
  let d = base(), v = proj(d).items.v1;
  const keys = (e) => [{ t: 0, o: 0, v: 0, e }, { t: 4, o: 100, v: 200 }];
  const o = (e, t) => C.kfAt(Object.assign({}, v, { kf: C.setItem(d, "p1", "v1", { kf: keys(e) }, T0 + 9).projects.p1.items.v1.kf }), t).o;
  near(o(undefined, 1), 25);
  near(o("s", 1), 15.625); near(o("s", 2), 50);
  near(o("i", 1), 6.25); near(o("o", 1), 43.75);
  assert.equal(o("h", 3.9), 0); assert.equal(o("h", 4), 100);
  assert.equal(C.setItem(d, "p1", "v1", { kf: [{ t: 0, e: "zz" }] }, T0 + 9).projects.p1.items.v1.kf[0].e, undefined);
  // the ease reaches the volume
  d = C.setItem(d, "p1", "v1", { kf: keys("i") }, T0 + 10);
  const seg = C.soundPlan(proj(d)).find((x) => x.id === "v1");
  assert.deepEqual(seg.kv[0], [0, 0, "i"]);
  near(C.gainAt(seg, 2), 0.5);          // 2 × (0.5)² at 2 s of 4
  // setting e on a key keeps its values; "" makes it even again
  v = proj(d).items.v1;
  let k = C.kfSet(v, 0, { e: "o" });
  assert.equal(k[0].e, "o"); assert.equal(k[0].o, 0);
  assert.equal(C.kfSet(Object.assign({}, v, { kf: k }), 0, { e: "" })[0].e, undefined);
});

test("a cut between keys keeps every value at the cut on both sides", () => {
  let d = base(), v = proj(d).items.v1;
  let kf = C.kfSet(v, 0, { r: 0, o: 100 });
  kf = C.kfSet(Object.assign({}, v, { kf }), 4, { r: 80, o: 20 });
  kf[0].e = "s";
  const it = Object.assign({}, v, { kf: C.setItem(d, "p1", "v1", { kf }, T0 + 11).projects.p1.items.v1.kf });
  const [l, r] = C.kfSplit(it, 1);
  const at = C.kfAt(it, 1);
  near(C.kfAt(Object.assign({}, it, { kf: l }), 1).r, at.r);
  near(C.kfAt(Object.assign({}, it, { kf: r }), 0).r, at.r);
  near(C.kfAt(Object.assign({}, it, { kf: r }), 3).r, 80);
  // a hold across the cut holds on both sides
  const h = Object.assign({}, it, { kf: it.kf.map((x, i) => (i === 0 ? Object.assign({}, x, { e: "h" }) : x)) });
  const [, r2] = C.kfSplit(h, 2);
  assert.equal(C.kfAt(Object.assign({}, h, { kf: r2 }), 1.9).r, 0);
});

test("compositor: filter strength mixes towards no change", () => {
  const ID = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const f = [[0.3, 0.6, 0.1, 0.3, 0.6, 0.1, 0.3, 0.6, 0.1], [0.1, 0.1, 0.1]];
  assert.equal(G.filterAt(f, 1), f);
  assert.deepEqual(G.filterAt(f, 0), [ID, [0, 0, 0]]);
  near(G.filterAt(f, 0.5)[0][0], 0.65); near(G.filterAt(f, 0.5)[1][0], 0.05);
});

test("panel and help: every KF-2 setting has a slider and words in EN and EL", () => {
  const fs = require("fs");
  const src = fs.readFileSync(path.join(__dirname, "..", "montage/montage.js"), "utf8");
  for (const k of Object.keys(C.KF_MORE)) assert.match(src, new RegExp('\\["' + k + '", "'), k + " slider");
  for (const k of ["kf.r", "kf.fs", "kf.bl", "kf.gColour", "kf.gMore", "kf.ease", "ease.l", "ease.s", "ease.i", "ease.o", "ease.h"])
    assert.equal(src.split('"' + k + '":').length - 1, 2, k + " EN + EL");
  assert.match(fs.readFileSync(path.join(__dirname, "..", "montage/help.en.txt"), "utf8"), /`Hold`/);
  assert.match(fs.readFileSync(path.join(__dirname, "..", "montage/help.el.txt"), "utf8"), /`Κράτημα`/);
});
