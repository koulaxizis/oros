// Atelier → Canva-level plan, wave 7: Check the design in full
// (DCHK-1: trim, fonts, align), Translate the design (DTR-1) and the
// AI tab's tools as commands for the Assistant and orOS Gate
// (enlarge, alttext, checkfix, translate).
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
const TPL = require(path.join(ROOT, "atelier/templates.js"));
global.ATELIER_TEMPLATES = TPL;
require(path.join(ROOT, "atelier/templates-more.js"));
require(path.join(ROOT, "atelier/templates-sets.js"));
const CK = require(path.join(ROOT, "atelier/check.js"));
const CMD = require(path.join(ROOT, "atelier/commands.js"));
const TR = require(path.join(ROOT, "atelier/translate.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const kinds = (d) => CK.run(d).map((f) => f.k).sort();

function design(unit) {
  const d = AX.newDesign({ name: "Check", w: unit === "mm" ? M.fromUnit(210, "mm") : 1080, h: unit === "mm" ? M.fromUnit(297, "mm") : 1080, unit: unit || "px", pages: 1 }, 1000);
  return { d, add: (spec) => AX.addItem(d, M.pagesInOrder(d)[0].id, spec, 1000) };
}
function table(src, name) {
  const i = src.indexOf("  var " + name + " = {"), j = src.indexOf("\n  };\n", i);
  return new Function("return " + src.slice(i + ("  var " + name + " = ").length, j + 4).replace(/;\s*$/, ""))();
}

test("check: a text too near the cut on print, moved in by Fix; screens are not asked", () => {
  const { d, add } = design("mm");
  const W = d.setup.w;
  const a = add({ k: "text", tx: "Near the edge", size: 14, fc: "#111111", x: 4, y: 200, w: 200 });
  add({ k: "text", tx: "Well inside", size: 14, fc: "#111111", x: 60, y: 300, w: 200 });
  let n = M.normDoc(d);
  assert.deepEqual(kinds(n), ["trim"]);
  const f = CK.run(n)[0];
  assert.equal(f.id, a.id);
  assert.ok(CK.fix(n, f));
  const it = n.items.find((x) => x.id === a.id);
  assert.ok(it.x >= 3 * 72 / 25.4 && it.x + it.w <= W);
  assert.deepEqual(kinds(n), []);
  const s = design();
  s.add({ k: "text", tx: "Edge on a screen", size: 40, fc: "#111111", x: 2, y: 200, w: 600 });
  assert.deepEqual(kinds(M.normDoc(s.d)), []);
});

test("check: more than three fonts is said once, without a Fix", () => {
  const { d, add } = design();
  ["sans", "serif", "mono", "fs_inter"].forEach((font, i) => add({ k: "text", tx: "Line " + i, font, size: 40, fc: "#111111", x: 80, y: 80 + i * 200, w: 900 }));
  const f = CK.run(M.normDoc(d));
  assert.deepEqual(f.map((x) => x.k), ["fonts"]);
  assert.equal(f[0].v, 4);
  assert.equal(f[0].fix, false);
});

test("check: almost lined up across is found and lined up exactly; lined up or far is fine", () => {
  const { d, add } = design();
  add({ k: "text", tx: "Title", size: 60, fc: "#111111", x: 100, y: 100, w: 800 });
  const b = add({ k: "text", tx: "Off by a hair", size: 40, fc: "#111111", x: 103, y: 400, w: 500 });
  add({ k: "text", tx: "Far off", size: 40, fc: "#111111", x: 250, y: 700, w: 300 });
  let n = M.normDoc(d);
  const f = CK.run(n);
  assert.deepEqual(f.map((x) => x.k), ["align"]);
  assert.equal(f[0].id, b.id);
  assert.equal(f[0].axis, "x");
  assert.ok(CK.fix(n, f[0]));
  assert.equal(n.items.find((x) => x.id === b.id).x, 100);
  assert.deepEqual(kinds(n), []);
  // a Fix never moves more than the tolerance
  assert.equal(CK.fix(n, { k: "align", id: b.id, axis: "x", d: 50 }), false);
});

test("check: the templates and Greek sets stay quiet about the new findings", () => {
  const bad = [];
  TPL.list.forEach((tp) => ["en", "el"].forEach((lang) => {
    CK.run(AX.fromTemplate(tp, lang, 1)).forEach((f) => { if (["trim", "fonts", "align"].includes(f.k)) bad.push(tp.id + " " + lang + " " + f.k); });
  }));
  assert.deepEqual(bad, []);
});

test("check strings: both languages, a line for every finding", () => {
  const STR = table(read("atelier/check.js"), "STR");
  assert.deepEqual(Object.keys(STR.el).sort(), Object.keys(STR.en).sort());
  ["trim", "fonts", "align"].forEach((k) => assert.ok("ck.k." + k in STR.en, k));
});

test("translate: language by letters, line by line, styled words keep the main look", () => {
  const { d, add } = design();
  const a = add({ k: "text", tx: "Happy Easter\n\nfrom all of us", size: 60, fc: "#111111", x: 80, y: 80, w: 900 });
  const b = add({ k: "text", tx: "Sale", size: 40, fc: "#111111", x: 80, y: 500, w: 900 });
  add({ k: "text", tx: "   ", size: 40, x: 80, y: 700, w: 900 });
  const n = M.normDoc(d);
  n.items.find((x) => x.id === b.id).ext = { runs: [{ s: 0, e: 2, b: 1 }] };
  assert.equal(TR.langOf(n), "en");
  assert.equal(TR.other("en"), "el");
  const sg = TR.segments(n);
  assert.deepEqual(sg.segs.slice().sort(), ["Happy Easter", "Sale", "from all of us"]);
  const GR = { "Happy Easter": "\u039a\u03b1\u03bb\u03cc \u03a0\u03ac\u03c3\u03c7\u03b1", "from all of us": "\u03b1\u03c0\u03cc \u03cc\u03bb\u03bf\u03c5\u03c2 \u03bc\u03b1\u03c2", "Sale": "", "\u039a\u03b1\u03bb\u03cc \u03a0\u03ac\u03c3\u03c7\u03b1": "\u039a\u03b1\u03bb\u03cc \u03a0\u03ac\u03c3\u03c7\u03b1", "\u03b1\u03c0\u03cc \u03cc\u03bb\u03bf\u03c5\u03c2 \u03bc\u03b1\u03c2": "\u03b1\u03c0\u03cc \u03cc\u03bb\u03bf\u03c5\u03c2 \u03bc\u03b1\u03c2" };
  const got = TR.apply(n, sg, sg.segs.map((x) => GR[x]), { textHeight: () => 77 });
  assert.equal(got, 1, "an empty answer keeps the line");
  const ta = n.items.find((x) => x.id === a.id);
  assert.equal(ta.ax.tx, "\u039a\u03b1\u03bb\u03cc \u03a0\u03ac\u03c3\u03c7\u03b1\n\n\u03b1\u03c0\u03cc \u03cc\u03bb\u03bf\u03c5\u03c2 \u03bc\u03b1\u03c2");
  assert.equal(ta.h, 77);
  assert.equal(TR.langOf(n), "el");
  const tb = n.items.find((x) => x.id === b.id);
  GR.Sale = "\u0388\u03ba\u03c0\u03c4\u03c9\u03c3\u03b7";
  const sg2 = TR.segments(n);
  assert.equal(TR.apply(n, sg2, sg2.segs.map((x) => GR[x])), 1, "only what changed counts");
  assert.equal(tb.ax.tx, "\u0388\u03ba\u03c0\u03c4\u03c9\u03c3\u03b7");
  assert.equal(tb.ext.runs, undefined);
  assert.equal(TR.langOf(design().d), "");
  assert.equal(TR.nameFor("Poster", "el"), "Poster (\u0395\u03bb\u03bb\u03b7\u03bd\u03b9\u03ba\u03ac)");
  assert.equal(TR.nameFor("Poster (\u0395\u03bb\u03bb\u03b7\u03bd\u03b9\u03ba\u03ac)", "en"), "Poster (English)");
});

test("translate strings: both languages; the AI tab shows it; the engine is orOS's own", () => {
  const src = read("atelier/translate.js");
  const STR = table(src, "STR");
  assert.deepEqual(Object.keys(STR.el).sort(), Object.keys(STR.en).sort());
  [...src.matchAll(/\bt\("([a-z0-9.]+)"/g)].forEach((m) => assert.ok(m[1] in STR.en || m[1] === "btn.cancel", m[1]));
  assert.match(src, /"\.\.\/translate\/engine\.js"/);
  assert.match(src, /engine: "bergamot"/, "the design's words never go to an AI service");
  assert.match(read("atelier/ai.js"), /AT\.translateDesign\.section\(body/);
  assert.match(read("atelier/index.html"), /<script src="translate\.js\?v=/);
});

test("commands: enlarge, alttext, checkfix and translate are checked, described and counted", () => {
  ["enlarge", "alttext", "checkfix", "translate"].forEach((op) => {
    assert.ok(CMD.CATALOG[op], op);
    assert.ok(CMD.GUIDE.includes(op + ":"), op);
  });
  assert.ok(CMD.check([{ op: "enlarge", what: "photo", factor: 4 }]).ok);
  assert.ok(CMD.check([{ op: "enlarge", factor: 3 }]).err);
  assert.ok(CMD.check([{ op: "translate", to: "el" }]).ok);
  assert.ok(CMD.check([{ op: "translate", to: "de" }]).err, "English and Greek only");
  assert.ok(CMD.check([{ op: "checkfix" }]).ok);
  const { d, add } = design();
  const ph = add({ k: "photo", a: "a".repeat(64) + ".jpg", iw: 800, ih: 600, x: 100, y: 100, w: 400, h: 300 });
  add({ k: "text", tx: "Hello", size: 60, fc: "#111111", x: 103, y: 500, w: 400 });
  add({ k: "text", tx: "", size: 60, fc: "#111111", x: 100, y: 800, w: 400 });
  const n = M.normDoc(d);
  const chk = (s) => CMD.check([s]).steps[0];
  assert.equal(CMD.apply(n, chk({ op: "alttext", what: "photo", text: " A dog  on the beach " }), { now: 2000 }), 1);
  assert.equal(n.items.find((x) => x.id === ph.id).ext.alt, "A dog on the beach");
  assert.equal(CMD.apply(n, chk({ op: "alttext", what: "photo", text: "A dog on the beach" }), { now: 2001 }), 0, "the same twice changes nothing");
  assert.equal(CMD.apply(n, chk({ op: "enlarge", what: "photo" }), { now: 2002 }), 1);
  assert.equal(CMD.apply(n, chk({ op: "translate", to: "el" }), { now: 2003 }), 1);
  assert.equal(CMD.apply(n, chk({ op: "checkfix" }), { now: 2004 }), 0, "without the checker it counts nothing");
  assert.equal(CMD.apply(n, chk({ op: "checkfix" }), { now: 2005, check: CK }), 2, "the empty box goes, the text lines up");
  assert.equal(CMD.apply(n, chk({ op: "alttext", what: "photo", text: "" }), { now: 2006 }), 1);
  assert.equal(n.items.find((x) => x.id === ph.id).ext.alt, undefined);
});

test("commands run in Atelier and the Assistant names them in both languages", () => {
  const as = read("atelier/assist.js");
  assert.match(as, /st\.op === "enlarge"/);
  assert.match(as, /AT\.photoAI\.enlargeOne\(j\.it, st\.factor \|\| 2, ctl\.signal\)/);
  assert.match(as, /st\.op === "translate"/);
  assert.match(as, /check: window\.AtelierCheck/);
  const asst = read("assistant/assistant.js");
  ["ed.op.enlarge", "ed.op.alttext", "ed.op.checkfix", "ed.op.translate.atelier", "ed.f.factor", "ed.note.noEnlarge", "ed.note.noTranslate"].forEach((k) => {
    assert.equal(asst.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
  });
  assert.match(asst, /atelier: \["cutout", "enlarge", "translate"\]/);
  assert.match(read("assistant/index.html"), /<script src="\.\.\/atelier\/check\.js\?v=/);
  assert.match(read("atelier/photoai.js"), /enlarge: enlarge, enlargeOne: enlargeOne/);
});
