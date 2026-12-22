// Layout gaps found laying out a magazine (shared inbox GL-L5-GAPS),
// fourth part: 6 a running head that shows the page's section (one
// master for every section); 8 built-in styles read back with their
// names in the other languages; 10 a style's free font fetched like
// addfont; 16 a text file into a story (importtext).
// Synthetic documents only.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "layout/commands.js"));
const M = require(path.join(ROOT, "designkit/model.js"));
const R = require(path.join(ROOT, "designkit/render.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

function doc(paras) {
  const d = M.normDoc(M.newDoc({ name: "t", w: 400, h: 600, pages: 3, facing: 0 }, 1)), pg = M.pagesInOrder(d);
  d.stories.push({ id: "st-a", m: 1, h: [], paras: paras.map((t) => ({ ps: "ps-base", runs: [{ t }] })) });
  d.items.push({ id: "it-a", m: 1, t: "text", pg: pg[1].id, x: 10, y: 10, w: 300, h: 500, story: "st-a", seq: 1, z: 1 });
  return M.normDoc(d);
}
function run(d, list, env) { const c = C.check(list); assert.ok(c.ok, c.err); env = Object.assign({ notes: [] }, env || {}); let n = 0; c.steps.forEach((s) => { n += C.apply(d, s, env); }); return { n, env }; }
function headText(L, pid) {
  const fr = L.master[pid], out = [];
  Object.keys(fr || {}).forEach((f) => fr[f].lines.forEach((ln) => ln.runs.forEach((r) => { if (r.t) out.push(r.t); })));
  return out.join(" ");
}

test("GAPS 6: a style names sections and {section} in a running head shows the page's one", () => {
  const d = doc(["x"]), pg = M.pagesInOrder(d);
  const r = run(d, [
    { op: "defstyle", name: "Ενότητα τεύχους", section: "on", size: 14 },
    { op: "retext", story: "st-a", lines: ["[Ενότητα τεύχους]Συνεντεύξεις", "κείμενο"] },
    { op: "masterfield", master: d.masters[0].id, kind: "runhead", text: "Τεύχος 5 · {section}", pos: "tc" }
  ]);
  assert.ok(r.n >= 3);
  const ps = d.pstyles.find((s) => s.name === "Ενότητα τεύχους");
  assert.equal(ps.ext.sec, 1);
  // the master's story holds a section field between the fixed words
  const head = d.items.find((it) => it.ext && it.ext.mfk === "rh"), runs = M.story(d, head.story).paras[0].runs;
  assert.deepEqual(runs.map((x) => x.ext ? "§" : x.t), ["Τεύχος 5 · ", "§"]);
  assert.equal(runs[1].ext.fld, "sec");
  // the page after the section's title shows it
  const L = R.computeLayout(d);
  assert.match(headText(L, pg[2].id), /Συνεντεύξεις/);
  assert.doesNotMatch(headText(L, pg[0].id), /Συνεντεύξεις/);
  // read back, and off again
  assert.equal(C.outline(d).paragraph_styles.find((s) => s.name === "Ενότητα τεύχους").section, true);
  run(d, [{ op: "defstyle", name: "Ενότητα τεύχους", section: "off" }]);
  assert.equal(ps.ext.sec, undefined);
  assert.match(C.GUIDE, /\{section\} = the title of the section/);
});

test("GAPS 8: built-in styles are read back with their other names", () => {
  const o = C.outline(doc(["x"]));
  const em = o.character_styles.find((s) => s.name === "Emphasis"), strong = o.character_styles.find((s) => s.name === "Strong");
  assert.deepEqual(em.also, ["Πλάγια"]);
  assert.deepEqual(strong.also, ["Έντονα"]);
  // and a Greek name finds that style in a command
  const d = doc(["Λέξη"]);
  run(d, [{ op: "retext", story: "st-a", lines: ["{Πλάγια|Λέξη}"] }]);
  assert.equal(M.story(d, "st-a").paras[0].runs[0].cs, "cs-em");
});

test("GAPS 10: a style's font that is a free family is fetched like addfont", () => {
  const src = read("layout/proassist.js");
  assert.match(src, /function freeFont\(name, notes, ctl\)/);
  assert.match(src, /return freeFont\(st\.font, notes, ctl \|\| \{\}\)/);
  assert.match(src, /return addFont\(\{ source: "free", family: c\.family \}, notes, ctl\)/);
});

test("GAPS 16: importtext puts a file's lines into a story, with styles", () => {
  const d = doc(["Πρώτη."]);
  run(d, [{ op: "defstyle", name: "Τίτλος άρθρου", size: 18 }]);
  const text = "\uFEFF[Τίτλος άρθρου]Ο φάρος\r\n\r\nΠαράγραφος με {Πλάγια|έμφαση}.\n[Άγνωστο]Γραμμή\n";
  const r = run(d, [{ op: "importtext", story: "it-a", path: "Claude/Γλαρόλυκοι/κείμενο.md" }], { text });
  assert.equal(r.n, 3);
  const paras = M.story(d, "st-a").paras;
  assert.equal(paras.length, 4);
  assert.equal(paras[0].runs[0].t, "Πρώτη.");
  assert.equal(paras[1].ps, d.pstyles.find((s) => s.name === "Τίτλος άρθρου").id);
  assert.equal(paras[1].runs[0].t, "Ο φάρος");
  assert.deepEqual(paras[2].runs.map((x) => x.cs || ""), ["", "cs-em", ""]);
  assert.equal(paras[3].runs[0].t, "[Άγνωστο]Γραμμή");
  assert.match(r.env.notes.join(" "), /no paragraph style «Άγνωστο»/);
  // start and replace
  run(d, [{ op: "importtext", story: "st-a", path: "a.txt", at: "start" }], { text: "Αρχή" });
  assert.equal(M.story(d, "st-a").paras[0].runs[0].t, "Αρχή");
  run(d, [{ op: "importtext", story: "st-a", path: "a.txt", at: "replace" }], { text: "Μόνο\nαυτό" });
  assert.deepEqual(M.story(d, "st-a").paras.map((p) => p.runs[0].t), ["Μόνο", "αυτό"]);
  // a preview (no text read yet) counts; an unknown story says so
  assert.equal(run(d, [{ op: "importtext", story: "st-a", path: "a.txt" }]).n, 1);
  const miss = run(d, [{ op: "importtext", story: "st-zz", path: "a.txt" }], { text: "x" });
  assert.equal(miss.n, 0);
  assert.match(miss.env.notes.join(" "), /importtext: no story st-zz/);
  // only text files, and Layout reads them inside the owner's folders
  assert.equal(C.check([{ op: "importtext", story: "st-a", path: "a.pdf" }]).ok, false);
  const src = read("layout/proassist.js");
  assert.match(src, /if \(st\.op === "importtext"\)/);
  assert.match(src, /PRO\.pathOk\(tp, fl3, true\)/);
  assert.match(src, /importtext: 1/);
});
