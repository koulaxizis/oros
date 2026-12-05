// TFX-OL (Chris 2026-12-05, gap 4 of the shared inbox): an Atelier text
// takes an outline WITH any effect (e.g. outline and shadow on one text),
// so nobody stacks copies of a text to get both. The outline (tfx.ow 1-100,
// tfx.oc) is a stroke right under the letters; "none" takes the effect away
// and keeps it; designs without it are stored exactly as before.
// Run: node --test tests/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const FX = require(path.join(ROOT, "designkit/fx.js"));
const M = require(path.join(ROOT, "designkit/model.js"));
const AX = require(path.join(ROOT, "atelier/ax.js"));
const CMD = require(path.join(ROOT, "atelier/commands.js"));

test("the outline is a stroke under the letters, after the shadow", () => {
  const p = FX.textPasses({ type: "shadow", ow: 50, oc: "#ffffff" }, 100, "#ff0000");
  assert.deepEqual(p.map((x) => x.mode), ["fill", "stroke", "fill"]);
  assert.equal(p[0].blur > 0, true, "the shadow first");
  assert.deepEqual([p[1].color, p[1].width], ["#ffffff", 12]);
  assert.equal(p[2].color, "#ff0000", "the letters last");
  const only = FX.textPasses({ type: "none", ow: 30 }, 100, "#111111");
  assert.deepEqual(only.map((x) => x.mode), ["stroke", "fill"]);
  assert.ok(FX.fxPad({ type: "none", ow: 50 }, 100).l >= 6, "room for the outline");
  // without it nothing changes
  assert.deepEqual(FX.textPasses({ type: "shadow" }, 100, "#ff0000"), FX.textPasses({ type: "shadow", ow: 0, oc: "#fff" }, 100, "#ff0000"));
  assert.equal("ow" in FX.normTextFx({ type: "shadow" }), false, "stored as before");
  assert.equal(FX.normTextFx({ type: "neon", ow: 500, oc: "nope" }).ow, 100);
  assert.equal(FX.normTextFx({ type: "neon", ow: 5, oc: "nope" }).oc, "#000000");
});

function design() {
  const d = AX.newDesign({ name: "Cover", w: 1080, h: 1080, unit: "px", pages: 1 }, 1000);
  const it = AX.addItem(d, M.pagesInOrder(d)[0].id, { k: "text", tx: "ΤΙΤΛΟΣ", size: 96, x: 0, y: 0, w: 700 }, 1000);
  const env = { now: 5000, newId: M.newId, normItem: M.normItem, notes: [], textHeight: (i) => AX.textHeight(M.normItem(i) || i), addBackground: AX.addBackground };
  const run = (l) => { const c = CMD.check(l); assert.ok(c.ok, c.err); c.steps.forEach((s) => CMD.apply(d, s, env)); };
  const tfx = () => d.items.find((x) => x.id === it.id).ax.tfx;
  return { d, it, run, tfx };
}

test("edit_in_app textstyle: outline + shadow on one text, none keeps the outline, outline_w 0 takes it away", () => {
  const { d, it, run, tfx } = design();
  run([{ op: "textstyle", ids: it.id, effect: "shadow", outline: "#ffffff", outline_w: 40 }]);
  assert.deepEqual([tfx().type, tfx().ow, tfx().oc], ["shadow", 40, "#ffffff"]);
  assert.equal(d.items.filter((x) => x.ax && x.ax.k === "text").length, 1, "one text, no copies");
  const e = CMD.outline(d).pages[0].elements[0];
  assert.deepEqual([e.effect, e.outline], ["shadow", "#ffffff 40"]);
  run([{ op: "recolor", from: "#ffffff", to: "#222222" }]);
  assert.equal(tfx().oc, "#222222", "recolor reaches the outline");
  run([{ op: "textstyle", ids: it.id, effect: "none" }]);
  assert.deepEqual([tfx().type, tfx().ow], ["none", 40]);
  assert.equal(CMD.outline(d).pages[0].elements[0].effect, undefined);
  assert.equal(M.normItem(d.items.find((x) => x.id === it.id)).ax.tfx.ow, 40, "kept through normalization");
  run([{ op: "textstyle", ids: it.id, outline_w: 0 }]);
  assert.equal(tfx(), undefined);
  run([{ op: "textstyle", ids: it.id, outline: "#00ff00" }]);
  assert.deepEqual([tfx().type, tfx().ow, tfx().oc], ["none", 30, "#00ff00"], "30 when only the colour is given");
  run([{ op: "textstyle", ids: it.id, bold: "on" }]);
  assert.equal(tfx().ow, 30, "other style changes leave it");
  assert.match(CMD.GUIDE, /outline \(outline colour #rrggbb, goes WITH any effect/);
});

test("the panel, colours, exports and strings", () => {
  const p = read("atelier/panels.js");
  assert.match(p, /var so = sec\(t\("fx\.ol"\)\)/);
  assert.match(p, /if \(kind === "ol"\) return a\.tfx && a\.tfx\.ow > 0 \? a\.tfx\.oc : "";/);
  assert.match(p, /if \(f\.id === "none" && !\(o\.ow > 0\)\) delete x\.ax\.tfx;/, "None keeps the outline");
  assert.match(read("atelier/pptxout.js"), /NATIVE_FX\.indexOf\(ax\.tfx\.type\) < 0 \|\| ax\.tfx\.ow > 0\)\) \? "raster"/);
  assert.match(read("atelier/core.js"), /"fx\.ol": "Outline with the effect"/);
  assert.match(read("atelier/core.js"), /"fx\.ol": "Περίγραμμα μαζί με το εφέ"/);
  assert.match(read("i18n/de/atelier.js"), /"fx\.ol": "Kontur zusätzlich zum Effekt"/);
});
