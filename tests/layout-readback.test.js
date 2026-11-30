// Layout E7 (Chris 2026-11-29): the full read-back of read_in_app: per
// frame effects, rotation, lock, hide, group, stack order, symbol,
// fill, outline, opacity, vertical alignment, tracked changes and open
// comments; the groups and symbols. (Paragraph and character styles: E4;
// picture alt: E5.)
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PRO = require(path.join(ROOT, "layout/pro.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));

function steps(list) { const c = CMD.check(list); assert.ok(c.ok, c.err); return c.steps; }
function run(d, list, now) { let n = 0; steps(list).forEach((st) => { n += CMD.apply(d, st, { now: now || 50, notes: [] }); }); return n; }
const fr = (d, id) => CMD.outline(d).frames.filter((f) => f.id === id)[0];

test("E7 frames: effects, stack, group, lock, hide, rotation, look, vertical alignment", () => {
  const d = PRO.makeDoc(steps([{ op: "create", title: "Βυθός", w: 140, h: 210, n: 2 }])[0], 10);
  run(d, [{ op: "frame", page: 1, x: 10, y: 20, w: 100, h: 60, lines: ["Βυθός"] },
    { op: "shape", page: 1, x: 10, y: 100, w: 40, h: 30, fill: "cmyk(0,40,100,0)", stroke: "Black", sw: 2, opacity: 70, rot: 15 },
    { op: "shape", page: 1, x: 60, y: 100, w: 40, h: 30, fill: "#003366" }]);
  const [tx] = d.items.filter((x) => x.t === "text");
  const [a, b] = d.items.filter((x) => x.t === "rect");
  run(d, [{ op: "effects", frame: a.id, blend: "multiply", shadow_x: 2, shadow_y: 3, shadow_blur: 5, shadow_opacity: 40, glow_opacity: 0 },
    { op: "framemod", frame: tx.id, va: "m", ins: 2, ncol: 2, gut: 5 }], 60);
  let f = fr(d, a.id);
  assert.deepEqual(f.effects, { blend: "multiply", shadow: { x_pt: 2, y_pt: 3, blur_pt: 5, opacity: 40, color: "black" } });
  assert.deepEqual([f.fill, f.stroke, f.stroke_pt, f.opacity, f.rotation], ["C0 40 100 0", "Black", 2, 70, 15]);
  const t = fr(d, tx.id);
  assert.deepEqual([t.vertical_align, t.inset_mm, t.columns, t.gutter_mm], ["middle", 2, 2, 5]);
  // the stack: the text frame first, then a, then b (1 = the back)
  assert.deepEqual([t.z_order, f.z_order, fr(d, b.id).z_order], [1, 2, 3]);
  // lock, hide, a group
  a.lock = 1; b.hide = 1; a.grp = "gr-1"; b.grp = "gr-1";
  f = fr(d, a.id);
  assert.deepEqual([f.locked, f.group, fr(d, b.id).hidden], [true, "gr-1", true]);
  assert.deepEqual(CMD.outline(d).groups, [{ id: "gr-1", page: 1, frames: [a.id, b.id] }]);
});

test("E7 symbols: each placement's frames say which symbol; the list names the placements", () => {
  const d = PRO.makeDoc(steps([{ op: "create", title: "Βυθός", w: 140, h: 210, n: 2 }])[0], 10);
  run(d, [{ op: "shape", page: 1, x: 10, y: 10, w: 20, h: 20, fill: "Black" }]);
  const s = d.items.filter((x) => x.t === "rect").pop();
  assert.ok(run(d, [{ op: "symbol", act: "make", name: "Λογότυπο", frame: s.id }], 60) > 0);
  run(d, [{ op: "symbol", act: "place", name: "Λογότυπο", page: 2, x: 50, y: 50 }], 70);
  const o = CMD.outline(d);
  const placed = o.frames.filter((f) => f.symbol);
  assert.equal(placed.length, 2);
  assert.ok(placed.every((f) => f.symbol.name === "Λογότυπο"));
  assert.equal(o.symbols.length, 1);
  assert.deepEqual([o.symbols[0].name, o.symbols[0].objects, o.symbols[0].placements.map((p) => p.page).sort()], ["Λογότυπο", 1, [1, 2]]);
});

test("E7 review per frame: its story's tracked changes and the open comments on it", () => {
  const d = PRO.makeDoc(steps([{ op: "create", title: "Βυθός", w: 140, h: 210, n: 1 }])[0], 10);
  run(d, [{ op: "frame", page: 1, x: 10, y: 20, w: 100, h: 60, lines: ["Ένα", "Δύο"] }]);
  const tx = d.items.filter((x) => x.t === "text").pop(), st = d.stories.filter((x) => x.id === tx.story)[0];
  st.paras[0].runs = [{ t: "Ένα " }, { t: "νέο", ext: { ins: { by: "Ελένη", at: 5 } } }];
  st.paras[1].runs = [{ t: "Δύο", ext: { del: { by: "Ελένη", at: 6 } } }];
  run(d, [{ op: "comment", page: 1, x: 20, y: 30, text: "Κοίτα εδώ" }, { op: "comment", page: 1, x: 130, y: 200, text: "Έξω" }], 60);
  const o = CMD.outline(d), f = o.frames.filter((x) => x.id === tx.id)[0];
  assert.deepEqual([f.tracked_changes, f.open_comments], [2, 1]);
  assert.deepEqual([o.review.frames_with_changes, o.review.frames_with_open_comments], [1, 1]);
});
