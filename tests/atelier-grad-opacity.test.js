// GRAD-OP (Chris 2026-12-05, G5 of the shared inbox): an Atelier shape's
// gradient can fade to see-through at either end (ax.g.oa / ob, percent,
// stored only below 100), e.g. a photo scrim so text over a photo reads.
// Canvas, SVG and PPTX keep it; gradients without it are stored as before.
// Run: node --test tests/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const M = require(path.join(ROOT, "designkit/model.js"));
const AX = require(path.join(ROOT, "atelier/ax.js"));
const CMD = require(path.join(ROOT, "atelier/commands.js"));

function design() {
  const d = AX.newDesign({ name: "Post", w: 1080, h: 1080, unit: "px", pages: 1 }, 1000);
  const it = AX.addItem(d, M.pagesInOrder(d)[0].id, { k: "shape", shp: "rect", fc: "#000000", x: 0, y: 0, w: 1080, h: 1080 }, 1000);
  const env = { now: 5000, newId: M.newId, normItem: M.normItem, notes: [], textHeight: () => 10, addBackground: AX.addBackground };
  const run = (l) => { const c = CMD.check(l); assert.ok(c.ok, c.err); c.steps.forEach((s) => CMD.apply(d, s, env)); };
  const get = () => d.items.find((x) => x.id === it.id);
  return { d, it, run, get };
}

test("each end's opacity is kept below 100 only, and the stops carry it", () => {
  const { run, get } = design();
  run([{ op: "colors", ids: get().id, fill: "#000000", grad: "#000000", ang: 180, grad_from_opacity: 0, grad_to_opacity: 75 }]);
  const g = get().ax.g;
  assert.deepEqual(g, { a: "#000000", b: "#000000", ang: 180, oa: 0, ob: 75 });
  assert.deepEqual(AX.gradStops(get()), [[0, "#000000", 0], [1, "#000000", 0.75]]);
  assert.equal(AX.rgbaOf("#102030", 0.5), "rgba(16,32,48,0.5)");
  assert.equal(AX.rgbaOf("#102030", 1), "#102030");
  // a new second colour keeps the opacities; 100 takes one away
  run([{ op: "colors", ids: get().id, grad: "#ff0000" }]);
  assert.equal(get().ax.g.ob, 75);
  run([{ op: "colors", ids: get().id, grad_to_opacity: 100 }]);
  assert.equal("ob" in get().ax.g, false);
  assert.match(JSON.stringify(CMD.outline(design().d)), /"shape"/);
});

test("stored as before without it; bad values are clamped", () => {
  const d = AX.newDesign({ name: "P", w: 100, h: 100, unit: "px", pages: 1 }, 1000), pg = M.pagesInOrder(d)[0].id;
  const n = AX.addItem(d, pg, { k: "shape", shp: "rect", g: { a: "#000000", b: "#ffffff", ang: 90, oa: 100 }, x: 0, y: 0, w: 10, h: 10 }, 1000);
  assert.deepEqual(n.ax.g, { a: "#000000", b: "#ffffff", ang: 90 });
  const c = AX.addItem(d, pg, { k: "shape", shp: "rect", g: { a: "#000000", b: "#ffffff", ang: 90, oa: -5, ob: "x" }, x: 0, y: 0, w: 10, h: 10 }, 1000);
  assert.equal(c.ax.g.oa, 0);
  assert.equal("ob" in c.ax.g, false);
});

test("own stops fade between the ends' opacities", () => {
  const it = { ax: { k: "shape", g: { a: "#000000", b: "#ffffff", ang: 90, oa: 0 } }, ext: { gs: { st: [[0, "#000000"], [0.5, "#888888"], [1, "#ffffff"]] } } };
  assert.deepEqual(AX.gradStops(it).map((x) => x[2]), [0, 0.5, 1]);
});

test("every painter and the panel use the stops; the scrim button and strings are there", () => {
  assert.match(read("atelier/draw.js"), /AX\.gradStops\(it\)\.forEach\(function \(x\) \{ gr\.addColorStop\(x\[0\], AX\.rgbaOf\(x\[1\], x\[2\]\)\)/);
  assert.match(read("atelier/webout.js"), /at\("stop-opacity", n2\(x\[2\]\)\)/);
  assert.match(read("atelier/pptxout.js"), /colour\(x\[1\], \(op === undefined \? 100 : op\) \* x\[2\]\)/);
  const p = read("atelier/panels.js");
  assert.match(p, /t\("col\.scrim"\)/);
  assert.match(p, /x\.ax\.g = \{ a: "#000000", b: "#000000", ang: 180, oa: 0, ob: 75 \}/);
  const core = read("atelier/core.js"), de = read("i18n/de/atelier.js");
  for (const k of ["col.oa", "col.ob", "col.scrim"]) {
    assert.equal(core.split('"' + k + '"').length - 1, 2, k + " EN + EL");
    assert.ok(de.includes('"' + k + '"'), k + " DE");
  }
});
