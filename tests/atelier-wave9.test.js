// Atelier → Canva-level plan, wave 9: my templates (MYTPL-1).
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
require(path.join(ROOT, "designkit/text.js"));
const M = require(path.join(ROOT, "designkit/model.js"));
require(path.join(ROOT, "designkit/fx.js"));
const AX = require(path.join(ROOT, "atelier/ax.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

function marked(now) {
  const d = AX.newDesign({ name: "Shop post", w: 1080, h: 1080, unit: "px" }, now);
  d.setup.ext = Object.assign({}, d.setup.ext || {}, { tpl: 1 });
  return M.normDoc(d);
}

test("MYTPL-1: the mark lives in the design's setup and travels with it", () => {
  const d = marked(1000);
  assert.equal(d.setup.ext.tpl, 1);
  const older = JSON.parse(JSON.stringify(d));
  delete older.setup.ext.tpl; older.m = 900;
  const m1 = M.mergeDoc(d, older), m2 = M.mergeDoc(older, d);
  assert.equal(m1.setup.ext.tpl, 1);
  assert.equal(m2.setup.ext.tpl, 1);
  // unmarked later wins on both sides
  const later = JSON.parse(JSON.stringify(d));
  delete later.setup.ext.tpl; later.m = 2000;
  assert.ok(!(M.mergeDoc(d, later).setup.ext || {}).tpl);
  assert.ok(!(M.mergeDoc(later, d).setup.ext || {}).tpl);
});

test("MYTPL-1: a design from my template is a copy without the mark", () => {
  const src = read("atelier/core.js");
  const i = src.indexOf("function fromAnyTemplate"), j = src.indexOf("\n  }\n", i);
  const fn = new Function("M", "AX", "LANG", src.slice(i, j + 4) + "; return fromAnyTemplate;")(M, AX, "en");
  const d = marked(1000);
  const c = fn({ id: "my-" + d.id, mine: d }, 5000);
  assert.notEqual(c.id, d.id);
  assert.ok(!(c.setup.ext || {}).tpl);
  assert.equal(d.setup.ext.tpl, 1, "the template itself stays marked");
  assert.equal(c.items.length, d.items.length);
  assert.ok(c.m >= 5000);
});

test("MYTPL-1: strings in EN and EL, panel applies mine through fromAnyTemplate", () => {
  const core = read("atelier/core.js");
  for (const k of ["card.asTpl", "card.noTpl", "tpl.mineOn", "tl.mine"]) {
    assert.equal(core.split('"' + k + '":').length - 1, 2, k);
  }
  assert.match(read("atelier/panels.js"), /AT\.fromAnyTemplate\(tpl, 1\)/);
});

test("PBLUR-1: Blur the background in EN and EL, drawn with a fallback without canvas filter", () => {
  const ai = read("atelier/ai.js");
  for (const k of ["ai.blurGo", "ai.blurDone"]) assert.equal(ai.split('"' + k + '":').length - 1, 2, k);
  assert.match(ai, /function blurBehind\(img, subj\)/);
  assert.match(ai, /"filter" in g/);
  for (const f of ["atelier/help.en.txt", "atelier/help.el.txt"]) assert.match(read(f), f.includes(".en.") ? /Blur the background instead/ : /Θόλωσε το φόντο αντί γι' αυτό/);
});
