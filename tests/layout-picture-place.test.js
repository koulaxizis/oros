// Layout E5 (Chris 2026-11-29): the picture command's scale (%), offset
// (mm) or focal point, alt and decorative, read back by read_in_app.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PRO = require(path.join(ROOT, "layout/pro.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));
const R = require(path.join(ROOT, "designkit/render.js"));

const MM = 72 / 25.4;
function steps(list) { const c = CMD.check(list); assert.ok(c.ok, c.err); return c.steps; }
function bad(list, re) { const c = CMD.check(list); assert.equal(c.ok, false); assert.match(c.err, re); }
function run(d, list, now) { let n = 0; steps(list).forEach((st) => { n += CMD.apply(d, st, { now: now || 50, notes: [] }); }); return n; }
// a 100 x 60 mm frame with a 3000 x 2000 px picture filling it
function book() {
  const d = PRO.makeDoc(steps([{ op: "create", title: "Βυθός", w: 140, h: 210, n: 1 }])[0], 10);
  d.items.push({ id: "it-pic", m: 1, t: "img", pg: d.pages[0].id, x: 20 * MM, y: 30 * MM, w: 100 * MM, h: 60 * MM, z: 3, a: "data:x", nm: "boat.jpg", iw: 3000, ih: 2000, fit: "fill", ix: 0, iy: 0, isc: 1 });
  return d;
}
const pic = (d) => d.items.filter((x) => x.id === "it-pic")[0];
const back = (d) => CMD.outline(d).frames.filter((f) => f.id === "it-pic")[0];

test("E5 picture: the checks", () => {
  bad([{ op: "picture", frame: "it-pic", focal_x: 40 }], /focal_x and focal_y together/);
  bad([{ op: "picture", frame: "it-pic", focal_x: 40, focal_y: 50, offset_x: 0 }], /not both/);
  bad([{ op: "picture", frame: "it-pic", scale_pct: 30, fit: "fill" }], /leave fit and half out/);
  bad([{ op: "picture", frame: "it-pic", alt: "Μια βάρκα", decorative: "on" }], /decorative picture has no alt/);
  bad([{ op: "picture", pages: "1", alt: "Μια βάρκα" }], /alt needs frame/);
  bad([{ op: "picture", frame: "it-pic", alt: "x", noalt: true }], /alt or noalt/);
  assert.ok(CMD.check([{ op: "picture", frame: "it-pic", scale_pct: 24, offset_x: -5, offset_y: 0 }]).ok);
});

test("E5 picture: scale keeps the centre, offset in mm, read back", () => {
  const d = book();
  // fill: 100 mm / 3000 px; the picture is 100 x 66.7 mm, centred
  const b0 = back(d);
  assert.equal(b0.offset_x_mm, 0);
  assert.equal(b0.offset_y_mm, -3.3);
  assert.equal(run(d, [{ op: "picture", frame: "it-pic", scale_pct: 24 }]), 1);
  const it = pic(d), r = R.imageRect(it);
  assert.deepEqual([it.fit, it.isc], ["custom", 0.24]);
  assert.ok(Math.abs(r.x + r.w / 2 - it.w / 2) < 0.01 && Math.abs(r.y + r.h / 2 - it.h / 2) < 0.01, "the same centre");
  const b1 = back(d);
  assert.deepEqual([b1.scale_percent, b1.effective_ppi], [24, 300]);
  assert.equal(run(d, [{ op: "picture", frame: "it-pic", offset_x: -10, offset_y: 0 }], 60), 1);
  const b2 = back(d);
  assert.deepEqual([b2.scale_percent, b2.offset_x_mm, b2.offset_y_mm], [24, -10, 0]);
  // one side only: the other stays
  run(d, [{ op: "picture", frame: "it-pic", offset_y: -2 }], 70);
  assert.deepEqual([back(d).offset_x_mm, back(d).offset_y_mm], [-10, -2]);
  assert.equal(run(d, [{ op: "picture", frame: "it-pic", offset_y: -2 }], 80), 0, "nothing new");
});

test("E5 picture: a focal point goes to the frame's centre while the picture covers the frame", () => {
  const d = book();
  // 300 ppi: 254 x 169.3 mm in a 100 x 60 mm frame
  run(d, [{ op: "picture", frame: "it-pic", scale_pct: 24, focal_x: 50, focal_y: 50 }]);
  let b = back(d);
  assert.deepEqual([b.offset_x_mm, b.offset_y_mm], [-77, -54.7]);
  // the right edge: the picture stops at the frame's right side
  run(d, [{ op: "picture", frame: "it-pic", focal_x: 100, focal_y: 0 }], 60);
  b = back(d);
  assert.deepEqual([b.offset_x_mm, b.offset_y_mm], [-154, 0]);
  // smaller than the frame on an axis: centred on it
  run(d, [{ op: "picture", frame: "it-pic", scale_pct: 10, focal_x: 0, focal_y: 0 }], 70);
  b = back(d);
  assert.equal(b.offset_x_mm, 0, "105.8 mm wide: covers, left edge");
  assert.equal(b.offset_y_mm, 0, "70.6 mm high over 60: covers, top");
  run(d, [{ op: "picture", frame: "it-pic", scale_pct: 5, focal_x: 0, focal_y: 0 }], 80);
  b = back(d);
  assert.deepEqual([b.offset_x_mm, b.offset_y_mm], [23.5, 12.4], "52.9 x 35.3 mm: centred both ways");
});

test("E5 picture: alt and decorative, read back; the EPUB reads the same fields", () => {
  const d = book();
  assert.equal(back(d).alt, "");
  assert.equal(run(d, [{ op: "picture", frame: "it-pic", alt: "  Μια βάρκα   στο λιμάνι " }]), 1);
  assert.equal(pic(d).ext.alt, "Μια βάρκα στο λιμάνι");
  assert.equal(back(d).alt, "Μια βάρκα στο λιμάνι");
  assert.equal(run(d, [{ op: "picture", frame: "it-pic", alt: "Μια βάρκα στο λιμάνι" }], 60), 0, "the same text changes nothing");
  run(d, [{ op: "picture", frame: "it-pic", decorative: "on" }], 70);
  assert.equal(back(d).decorative, true);
  assert.equal(back(d).alt, undefined);
  run(d, [{ op: "picture", frame: "it-pic", decorative: "off", noalt: true }], 80);
  assert.ok(!pic(d).ext, "nothing left in ext");
  assert.deepEqual([back(d).alt, back(d).decorative], ["", undefined]);
  // on every picture of a page: decorative only
  assert.equal(run(d, [{ op: "picture", pages: "1", decorative: "on" }], 90), 1);
  assert.ok(/scale_pct/.test(CMD.GUIDE) && /focal_x focal_y/.test(CMD.GUIDE) && /decorative on/.test(CMD.GUIDE));
});
