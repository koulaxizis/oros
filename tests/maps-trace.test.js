// Maps wave E5: draw a new line or area (maps/trace-core.js, poi-core shapes).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../maps/trace-core.js");
const P = require("../maps/poi-core.js");

const sq = [[37.98, 23.72], [37.98, 23.7202], [37.9802, 23.7202], [37.9802, 23.72]];   // ≈ 17.6 m × 22.2 m

test("trace: kinds are new standalone lines and areas, with a name only when given", () => {
  assert.ok(T.SHAPES.length >= 10);
  assert.ok(T.SHAPES.every((s) => s.shp === "line" || s.shp === "area"));
  assert.ok(!T.SHAPES.some((s) => /^(primary|secondary|tertiary|residential|unclassified|motorway|trunk)$/.test(s.tags.highway || "")), "no car roads");
  assert.deepEqual(T.tagsFor("building", "  Σχολείο\u0007 "), { building: "yes", name: "Σχολείο" });
  assert.deepEqual(T.tagsFor("path", ""), { highway: "path" });
  assert.equal(T.tagsFor("nope"), null);
});

test("trace: length, area and the checks before saving", () => {
  assert.ok(Math.abs(T.area(sq) - 17.6 * 22.2) < 15, "area " + T.area(sq));
  assert.ok(Math.abs(T.length(sq.slice(0, 2)) - 17.6) < 0.5);
  assert.equal(T.check("area", sq), "");
  assert.equal(T.check("area", sq.slice(0, 2)), "few");
  assert.equal(T.check("line", sq.slice(0, 1)), "few");
  assert.equal(T.check("line", sq.slice(0, 2)), "");
  const bow = [sq[0], sq[2], sq[1], sq[3]];       // a bow tie
  assert.equal(T.check("area", bow), "cross");
  assert.equal(T.crosses(bow, false), true);
  assert.equal(T.check("area", [[37, 23], [37, 23.0000001], [37.0000001, 23]]), "tiny");
  assert.equal(T.check("line", Array.from({ length: T.MAX + 1 }, (_, i) => [37 + i * 1e-4, 23])), "many");
  assert.equal(T.check("line", [[1, "x"], [2, 3]]), "few");
});

test("poi-core: a new shape edit is strict and syncs as one item", () => {
  const e = { id: "abcdef12", m: 5, dev: "devabc1", op: "create", t: "w", shp: "area", pts: sq.concat([sq[0]]), set: { building: "yes" } };
  const n = P.normEdit(e);
  assert.equal(n.pts.length, 4, "closing point dropped");
  assert.equal(n.shp, "area");
  assert.ok(Math.abs(n.lat - 37.9801) < 1e-6 && Math.abs(n.lon - 23.7201) < 1e-6, "shown at its middle");
  assert.equal(P.normEdit(Object.assign({}, e, { shp: "blob" })), null);
  assert.equal(P.normEdit(Object.assign({}, e, { pts: sq.slice(0, 2) })), null, "area needs 3");
  assert.equal(P.normEdit(Object.assign({}, e, { pts: [[99, 1], [2, 3], [3, 4]] })), null);
  assert.equal(P.normEdit(Object.assign({}, e, { set: {} })), null, "a shape needs tags");
  assert.equal(P.normEdit(Object.assign({}, e, { t: "w", op: "create", shp: "line", pts: [[1, 1], [1, 1]] })), null, "repeated points");
  const m = P.mergeEdits({ edits: { abcdef12: n }, tombs: {} }, { edits: {}, tombs: {} });
  assert.deepEqual(m.edits.abcdef12.pts, n.pts);
});

test("poi-core: a new area uploads as untagged nodes and one closed, tagged way", () => {
  const n = P.normEdit({ id: "abcdef12", m: 5, dev: "devabc1", op: "create", t: "w", shp: "area", pts: sq, set: { building: "yes" } });
  const r = P.shapeItems(n, -3);
  assert.equal(r.items.length, 5);
  assert.deepEqual(r.items.slice(0, 4).map((x) => [x.type, x.id, Object.keys(x.tags).length]), [["node", -3, 0], ["node", -4, 0], ["node", -5, 0], ["node", -6, 0]]);
  assert.deepEqual(r.items[4].nodes, [-3, -4, -5, -6, -3]);
  assert.deepEqual(r.items[4].tags, { building: "yes" });
  assert.equal(r.next, -8);
  const line = P.shapeItems(Object.assign({}, n, { shp: "line" }), -1);
  assert.deepEqual(line.items[4].nodes, [-1, -2, -3, -4]);
  const xml = P.osmChangeXml(7, r.items);
  assert.ok(/<way id="-7" changeset="7"><nd ref="-3"\/>.*<nd ref="-3"\/><tag k="building" v="yes"\/><\/way>/.test(xml), xml);
});
