// Layout Γ (Chris 2026-11-29, consolidated spec): Γ4 rot in degrees on
// frame and framemod, Γ6 colour fields as swatch name or cmyk(...), the
// swatch command, pure black text as black ink alone in print export,
// Γ7 pictures kept up to 6000 px (keep_full: the original), place fit
// frame.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const M = require(path.join(ROOT, "designkit/model.js"));
const PRO = require(path.join(ROOT, "layout/pro.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));
const PDFX = require(path.join(ROOT, "designkit/pdfx.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

function steps(list) { const c = CMD.check(list); assert.ok(c.ok, c.err); return c.steps; }
function book() { return PRO.makeDoc(steps([{ op: "create", title: "Βυθός", w: 140, h: 210, n: 2 }])[0], 10); }

test("Γ4: rot on a new frame and on framemod, around the centre, normalised", () => {
  assert.equal(PRO.rotOf(270), -90);
  assert.equal(PRO.rotOf(-270), 90);
  assert.equal(PRO.rotOf(180), 180);
  assert.equal(PRO.rotOf(-180), 180);
  assert.equal(PRO.rotOf(45.04), 45);
  const d = book();
  const [st] = steps([{ op: "frame", page: 1, x: 10, y: 20, w: 100, h: 10, lines: ["ΒΥΘΟΣ"], rot: 90 }]);
  CMD.apply(d, st, { now: 20 });
  const it = d.items.filter((x) => x.t === "text").pop();
  assert.equal(it.rot, 90);
  const box = [it.x, it.y, it.w, it.h];
  const [m1] = steps([{ op: "framemod", frame: it.id, rot: -45 }]);
  assert.equal(CMD.apply(d, m1, { now: 30 }), 1);
  assert.equal(it.rot, -45);
  assert.deepEqual([it.x, it.y, it.w, it.h], box, "x y w h stay: the frame turns around its centre");
  const [m2] = steps([{ op: "framemod", frame: it.id, rot: 0 }]);
  CMD.apply(d, m2, { now: 40 });
  assert.equal(it.rot, 0);
  const [m3] = steps([{ op: "framemod", frame: it.id, x: 12 }]);
  CMD.apply(d, m3, { now: 50 });
  assert.equal(it.rot, 0, "rot left out = as it is");
  assert.ok(!CMD.check([{ op: "framemod", frame: it.id, rot: 400 }]).ok || steps([{ op: "framemod", frame: it.id, rot: 400 }])[0].rot <= 360);
});

test("Γ6: ink fields take a hex colour, cmyk(...) or a swatch name", () => {
  const ok = (v) => CMD.check([{ op: "framemod", frame: "it-a", fill: v }]);
  assert.equal(ok("#1A6FB0").steps[0].fill, "#1a6fb0");
  assert.equal(ok("cmyk( 0, 0, 0, 100 )").steps[0].fill, "cmyk(0,0,0,100)");
  assert.equal(ok("Βυθός μπλε").steps[0].fill, "Βυθός μπλε");
  assert.equal(ok("cmyk(0,0,0,120)").steps[0].fill, "", "out of 0-100: left as it is");
  assert.equal(CMD.check([{ op: "swatch", name: "x", value: "cmyk(0,0,0,120)" }]).ok, false, "a swatch needs a valid value");
  const ink = PRO.inkOf("cmyk(100, 40, 0, 10)");
  assert.deepEqual(ink, { mode: "cmyk", v: [100, 40, 0, 10] });
  assert.equal(PRO.inkOf("#00ff00").mode, "rgb");
  assert.equal(PRO.inkOf("μπλε"), null);
});

test("Γ6: swatch makes or changes a named colour; frames use it by name", () => {
  const d = book();
  const [s1] = steps([{ op: "swatch", name: "Βυθός μπλε", value: "cmyk(100,40,0,10)" }]);
  assert.equal(CMD.apply(d, s1, { now: 20 }), 1);
  const sw = d.swatches.find((w) => w.name === "Βυθός μπλε");
  assert.deepEqual([sw.mode, sw.v], ["cmyk", [100, 40, 0, 10]]);
  assert.equal(CMD.apply(d, s1, { now: 21 }), 0, "the same value changes nothing");
  const [s2] = steps([{ op: "swatch", name: "Βυθός μπλε", value: "#003366" }]);
  assert.equal(CMD.apply(d, s2, { now: 22 }), 1);
  assert.deepEqual([sw.mode, sw.v, sw.m], ["rgb", [0, 51, 102], 22]);
  const n = d.swatches.length;
  const [f] = steps([{ op: "frame", page: 1, lines: ["x"], fill: "Βυθός μπλε" }]);
  CMD.apply(d, f, { now: 30 });
  const it = d.items.filter((x) => x.t === "text").pop();
  assert.equal(it.fill, sw.id, "a swatch by its name");
  assert.equal(d.swatches.length, n);
  const [g] = steps([{ op: "framemod", frame: it.id, fill: "cmyk(0,0,0,100)" }]);
  CMD.apply(d, g, { now: 40 });
  const k = d.swatches.find((w) => w.id === it.fill);
  assert.deepEqual([k.mode, k.v], ["cmyk", [0, 0, 0, 100]]);
  CMD.apply(d, steps([{ op: "framemod", frame: it.id, fill: "cmyk(0,0,0,100)" }])[0], { now: 50 });
  assert.equal(d.swatches.filter((w) => w.mode === "cmyk" && w.v[3] === 100).length, 1, "made once");
  assert.equal(CMD.apply(d, steps([{ op: "swatch", name: "x", value: "cmyk(1,2,3,4)" }])[0], { now: 60 }), 1);
  assert.ok(CMD.ORDER.indexOf("swatch") > CMD.ORDER.indexOf("framemod"));
});

test("Γ6: pure black text is black ink alone in print export, other black keeps the conversion", () => {
  const conv = () => [0.75, 0.68, 0.67, 0.9];          // a profile's rich black
  const src = "BT /F1 10 Tf 0 0 0 rg (A) Tj ET 0 0 0 rg 0 0 10 10 re f BT 0.2 0 0 rg (B) Tj ET";
  const r = PDFX.recolor(src, conv);
  assert.match(r.text, /BT \/F1 10 Tf 0 0 0 1 k \(A\) Tj ET/);
  assert.match(r.text, /ET 0\.75 0\.68 0\.67 0\.9 k 0 0 10 10 re f/, "a black rectangle is not text: converted as before");
  assert.match(r.text, /BT 0\.75 0\.68 0\.67 0\.9 k \(B\)/);
});

test("Γ7: pictures are kept up to 6000 px, keep_full keeps the original, small canvases get a retry", () => {
  global.window = global;
  delete require.cache[path.join(ROOT, "designkit/assets.js")];
  require(path.join(ROOT, "designkit/assets.js"));
  const A = global.orosDK.assets;
  assert.equal(A.MAX_SIDE, 6000);
  assert.equal(A.OLD_SIDE, 3500, "LY_SLA.shrunk still finds pictures cut before");
  assert.equal(A.scaleFor(4000, 3000), 1);
  assert.equal(A.scaleFor(9000, 6000), 6000 / 9000);
  assert.equal(A.scaleFor(9000, 6000, { keep_full: 1 }), 1);
  const big = A.scaleFor(20000, 20000, { keep_full: 1 });
  assert.ok(20000 * 20000 * big * big <= A.FULL_AREA + 1);
  const safe = A.scaleFor(9000, 6000, { keep_full: 1, area: A.SAFE_AREA });
  assert.ok(9000 * 6000 * safe * safe <= A.SAFE_AREA + 1);
  delete global.window; delete global.orosDK;
  for (const op of ["images", "place", "picture"]) assert.deepEqual(CMD.CATALOG[op].args.keep_full, { t: "bool", def: 0 }, op);
  const pa = read("layout/proassist.js");
  assert.match(pa, /A\.importFile\(new File\(\[blob\], name, \{ type: blob\.type \|\| "" \}\), keep \? \{ keep_full: 1 \} : undefined\)/);
  assert.match(pa, /importPath\(p, st\.keep_full\)/);
  assert.match(pa, /importPath\(pp, st\.keep_full\)/);
});

test("place fit frame: the frame takes the picture's proportions from w", () => {
  const d = book();
  const pic = { a: "c".repeat(64) + ".png", iw: 2000, ih: 1000, nm: "logo.png" };
  const [st] = steps([{ op: "place", path: "Claude/logo.png", page: 1, x: 10, y: 10, w: 40, h: 40, fit: "frame" }]);
  CMD.apply(d, st, { now: 20, pic });
  const it = d.items.filter((x) => x.t === "img").pop();
  assert.ok(Math.abs(it.h - it.w / 2) < 0.01, "h from the picture: 2:1");
});
