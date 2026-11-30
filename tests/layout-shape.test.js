// Layout E3 (Chris 2026-11-29): the shape command (rect, ellipse,
// line; fill, outline, corners, opacity, linear and radial gradients
// with an opacity per end) and framemod stroke / sw / corner on text
// and picture frames, read back by read_in_app.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const M = require(path.join(ROOT, "designkit/model.js"));
const PRO = require(path.join(ROOT, "layout/pro.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));

const MM = 72 / 25.4;
function steps(list) { const c = CMD.check(list); assert.ok(c.ok, c.err); return c.steps; }
function bad(list, re) { const c = CMD.check(list); assert.equal(c.ok, false); assert.match(c.err, re); }
function book() { return PRO.makeDoc(steps([{ op: "create", title: "Βυθός", w: 140, h: 210, n: 2 }])[0], 10); }
function frame(d, id) { return CMD.outline(d).frames.filter((f) => f.id === id)[0]; }

test("E3 shape: the checks", () => {
  bad([{ op: "shape", page: 1, x: 10, y: 10, w: 20, h: 20 }], /needs fill, stroke or gradient/);
  bad([{ op: "shape", page: 1, x: 10, y: 10, w: 20, h: 20, gradient: "linear", c1: "#ff0000" }], /needs c1 and c2/);
  bad([{ op: "shape", page: 1, kind: "line", x: 10, y: 10, w: 20, h: 0, gradient: "radial", c1: "#000000", c2: "#ffffff" }], /line has no gradient/);
  bad([{ op: "shape", page: 1, fill: "#000000", x: 10, y: 10 }], /give x y w h/);
  assert.ok(CMD.check([{ op: "shape", page: 1, kind: "line", x: 10, y: 10, w: 50, h: 0 }]).ok);
  assert.ok(CMD.check([{ op: "shape", page: 1, kind: "ellipse", x1: 10, y1: 10, x2: 30, y2: 40, stroke: "Black" }]).ok);
});

test("E3 shape: a rounded rect with fill, outline, opacity; an ellipse; a line; read back", () => {
  const d = book();
  CMD.apply(d, steps([{ op: "shape", page: 2, x: 10, y: 20, w: 50, h: 30, fill: "cmyk(0,40,100,0)", stroke: "#003366", sw: 2.5, corner: 4, opacity: 80, rot: 90 }])[0], { now: 50 });
  const r = d.items[d.items.length - 1];
  assert.deepEqual([r.t, Math.round(r.x / MM), Math.round(r.w / MM), r.sw, r.op, r.rot], ["rect", 10, 50, 2.5, 80, 90]);
  assert.ok(Math.abs(r.r / MM - 4) < 0.001);
  const f = frame(d, r.id);
  assert.deepEqual([f.kind, f.page, f.x_mm, f.y_mm, f.w_mm, f.h_mm, f.fill, f.stroke, f.stroke_pt, f.corner_mm, f.opacity, f.rotation], ["rectangle", 2, 10, 20, 50, 30, "C0 40 100 0", "#003366", 2.5, 4, 80, 90]);
  CMD.apply(d, steps([{ op: "shape", page: 1, kind: "ellipse", x1: 30, y1: 40, x2: 10, y2: 10, stroke: "Black" }])[0], { now: 60 });
  const e = d.items[d.items.length - 1];
  assert.deepEqual([e.t, Math.round(e.x / MM), Math.round(e.y / MM), Math.round(e.w / MM), Math.round(e.h / MM), e.sw], ["ell", 10, 10, 20, 30, 1]);
  assert.equal(frame(d, e.id).kind, "ellipse");
  // a line keeps its direction and is black when no stroke is given
  CMD.apply(d, steps([{ op: "shape", page: 1, kind: "line", x1: 100, y1: 10, x2: 20, y2: 50 }])[0], { now: 70 });
  const l = d.items[d.items.length - 1];
  assert.deepEqual([l.t, Math.round(l.x / MM), Math.round(l.w / MM), Math.round(l.h / MM)], ["line", 100, -80, 40]);
  const k = d.swatches.filter((w) => w.id === l.stroke)[0];
  assert.deepEqual(k.v, [0, 0, 0, 100]);
  assert.equal(frame(d, l.id).stroke_pt, 1);
  // what the model keeps survives normalisation (sync, storage)
  const n = M.normDoc(JSON.parse(JSON.stringify(d)));
  assert.equal(n.items.filter((x) => x.id === r.id)[0].r, r.r);
});

test("E3 shape: linear and radial gradients with an opacity per end, read back", () => {
  const d = book();
  CMD.apply(d, steps([{ op: "shape", page: 1, x: 0, y: 0, w: 140, h: 50, gradient: "linear", c1: "#000000", c2: "#ffffff", ang: 90, op1: 100, op2: 0 }])[0], { now: 50 });
  const g = d.items[d.items.length - 1];
  assert.equal(g.gr.k, "l");
  assert.deepEqual([g.gr.x1, g.gr.x2], [0.5, 0.5], "90°: top to bottom");
  assert.deepEqual([g.gr.y1, g.gr.y2], [0, 1]);
  assert.deepEqual(g.gr.st.map((s) => s[2]), [100, 0]);
  const f = frame(d, g.id);
  assert.equal(f.gradient.c2, "Paper", "#ffffff is the document's Paper swatch");
  assert.deepEqual([f.gradient.kind, f.gradient.op1, f.gradient.op2, f.gradient.ang], ["linear", 100, 0, 90]);
  assert.ok(M.normDoc(JSON.parse(JSON.stringify(d))).items.filter((x) => x.id === g.id)[0].gr, "the model keeps it");
  CMD.apply(d, steps([{ op: "shape", page: 1, kind: "ellipse", x: 20, y: 20, w: 40, h: 40, gradient: "radial", c1: "Black", c2: "#ff0000", op2: 50 }])[0], { now: 60 });
  const rg = d.items[d.items.length - 1];
  assert.deepEqual([rg.gr.k, rg.gr.x1, rg.gr.y1], ["r", 0.5, 0.5]);
  assert.equal(frame(d, rg.id).gradient.kind, "radial");
  assert.equal(frame(d, rg.id).gradient.op2, 50);
});

test("E3 framemod: outline, width and corners on text and picture frames", () => {
  const d = book();
  CMD.apply(d, steps([{ op: "frame", page: 1, x: 10, y: 20, w: 100, h: 40, lines: ["Βυθός"] }])[0], { now: 20 });
  const tx = d.items.filter((x) => x.t === "text").pop();
  d.items.push({ id: "it-pic1", m: 1, t: "img", pg: d.pages[0].id, x: 10, y: 100, w: 100, h: 60, z: 3, sw: 1 });
  const [m1] = steps([{ op: "framemod", frame: tx.id + ",it-pic1", stroke: "cmyk(0,0,0,100)", corner: 3 }]);
  assert.equal(CMD.apply(d, m1, { now: 30 }), 2);
  const ft = frame(d, tx.id), fp = frame(d, "it-pic1");
  assert.deepEqual([ft.stroke_pt, ft.corner_mm, fp.stroke_pt, fp.corner_mm], [1, 3, 1, 3]);
  const [m2] = steps([{ op: "framemod", frame: tx.id, sw: 0.5 }]);
  CMD.apply(d, m2, { now: 40 });
  assert.equal(frame(d, tx.id).stroke_pt, 0.5);
  const [m3] = steps([{ op: "framemod", frame: tx.id, nostroke: true, corner: 0 }]);
  CMD.apply(d, m3, { now: 50 });
  assert.ok(!frame(d, tx.id).stroke && !frame(d, tx.id).corner_mm);
  assert.ok(CMD.GUIDE.indexOf("\nshape:") > 0 && /stroke \(an outline colour/.test(CMD.GUIDE));
});
