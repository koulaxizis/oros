// Layout Gate gaps Ζ1–Ζ6 (Chris 2026-11-30, «Στην καρδιά του βυθού»
// cover with Gate 0myb3ry, orOS 9.50).
// Ζ1: picture with path was "bad" every time. The Assistant checks the
// commands and hands the checked list to Layout (assistant.js runEdit),
// whose assist.js checks it again; the checked picture step carries
// offset_x/offset_y -9999 ("as it is"), outside lo..hi, so the second
// check refused it. check(check(x).steps) must pass and give the same steps.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const M = require(path.join(ROOT, "designkit/model.js"));
const PRO = require(path.join(ROOT, "layout/pro.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));

function steps(list) { const c = CMD.check(list); assert.ok(c.ok, c.err); return c.steps; }
// what Layout's assist.js does with the list the Assistant sends
function inLayout(list) { const sent = JSON.parse(JSON.stringify(steps(list))); const c = CMD.check(sent); assert.ok(c.ok, c.err); return c.steps; }
const fr = (d, id) => CMD.outline(d).frames.filter((f) => f.id === id)[0];
const BOOK = "Claude/Γλαρόλυκοι/Στην καρδιά του βυθού/";

test("Ζ1 a checked command list passes Layout's second check unchanged", () => {
  const lists = [
    [{ op: "picture", frame: "it-cov", path: BOOK + "print-anaptygma-exo-v10-rachi3.jpg" }],
    [{ op: "picture", frame: "it-cov", path: BOOK + "print-anaptygma-exo-v10-rachi3.jpg", fit: "fill" }],
    [{ op: "picture", frame: "it-cov", flip: "h" }],
    [{ op: "picture", frame: "it-cov", offset_x: -3, offset_y: 2 }],
    [{ op: "shape", page: 1, kind: "line", x: 10, y: 10, w: 50, h: 0 }],
    [{ op: "shape", page: 1, kind: "line", x1: 1, y1: 2, x2: 30, y2: 40 }],
    [{ op: "place", page: 1, path: BOOK + "logo.png" }],
    [{ op: "framemod", frame: "it-a", x: -3, y: -1 }]
  ];
  lists.forEach((l) => {
    const once = steps(l), twice = inLayout(l);
    assert.deepEqual(twice, once, JSON.stringify(l));
  });
});

test("Ζ1 every field's own default passes the check (no 'as it is' sentinel is refused)", () => {
  Object.keys(CMD.CATALOG).forEach((op) => {
    const args = CMD.CATALOG[op].args;
    Object.keys(args).forEach((k) => {
      const s = args[k];
      if ((s.t !== "num" && s.t !== "int") || s.def === undefined) return;
      const r = CMD.check([{ op: op, [k]: s.def }]);
      assert.ok(!(r.err || "").includes(k + " " + JSON.stringify(s.def) + " is not allowed"), op + "." + k + ": " + r.err);
    });
  });
});

function cover() {
  const d = PRO.makeDoc(steps([{ op: "create", title: "Στην καρδιά του βυθού", w: 363, h: 250, n: 1 }])[0], 10);
  const pg = M.pagesInOrder(d)[0];
  d.items.push({ id: "it-cov", m: 1, t: "img", pg: pg.id, x: -8.5, y: -8.5, w: 1046, h: 726, a: "a".repeat(64) + ".jpg", nm: "print-anaptygma-exo-v9.jpg",
    iw: 4400, ih: 3050, fit: "custom", ix: -12, iy: -6, isc: 0.24, r: 0, z: 1,
    ext: { alt: "Ο βυθός με τα ψάρια", adj: { bc: { b: 6, c: 4 } }, fx: { sh: { x: 2, y: 2, b: 4, o: 40 } } } });
  return d;
}

test("Ζ1 picture path in a folder with Greek and spaces: new file, same place, effects and alt (read-back)", () => {
  const d = cover();
  const was = fr(d, "it-cov");
  const st = inLayout([{ op: "picture", frame: "it-cov", path: BOOK + "print-anaptygma-exo-v10-rachi3.jpg" }])[0];
  assert.equal(st.path, BOOK + "print-anaptygma-exo-v10-rachi3.jpg");
  assert.equal(PRO.normPath(st.path).indexOf("Γλαρόλυκοι/Στην καρδιά του βυθού/") >= 0, true, "the path keeps its Greek and spaces");
  const n = CMD.apply(d, st, { now: 50, notes: [], pic: { a: "b".repeat(64) + ".jpg", iw: 4400, ih: 3050, nm: "print-anaptygma-exo-v10-rachi3.jpg" } });
  assert.equal(n, 1);
  const now = fr(d, "it-cov");
  assert.equal(now.file, "print-anaptygma-exo-v10-rachi3.jpg");
  assert.deepEqual([now.x_mm, now.y_mm, now.w_mm, now.h_mm, now.fit], [was.x_mm, was.y_mm, was.w_mm, was.h_mm, was.fit]);
  assert.deepEqual([now.offset_x_mm, now.offset_y_mm, now.scale_percent], [was.offset_x_mm, was.offset_y_mm, was.scale_percent], "same crop");
  assert.equal(now.alt, "Ο βυθός με τα ψάρια");
  assert.deepEqual(now.effects, was.effects);
  assert.deepEqual(now.adj, was.adj);
  // a picture step with only path changes nothing else (offset "as it is")
  const it = M.find(d.items, "it-cov");
  assert.deepEqual([it.ix, it.iy, it.isc], [-12, -6, 0.24]);
});
