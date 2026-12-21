// Layout for a magazine's body (shared inbox GL-L5-BODY, GL-L5-FLOAT):
// one paragraph's style by number or words, a new paragraph with a
// picture anchored in it, removing an empty paragraph (never one with
// text), a replacement inside one paragraph, and anchor off that takes
// the paragraph it leaves behind. Synthetic documents only.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "layout/commands.js"));
const M = require(path.join(ROOT, "designkit/model.js"));

function doc() {
  const d = M.normDoc(M.newDoc({ name: "t", w: 400, h: 600, pages: 2, facing: 0 }, 1)), pg = M.pagesInOrder(d);
  d.pstyles.push({ id: "ps-tit", m: 1, name: "Τίτλος αφιερώματος", align: "r" });
  d.pstyles.push({ id: "ps-pic", m: 1, name: "Εικόνα", align: "c" });
  d.stories.push({ id: "st-a", m: 1, h: [], paras: ["Πρώτος τίτλος", "Κείμενο ένα.", "Δεύτερος τίτλος", "Κείμενο δύο, και πάλι δύο."].map((t) => ({ ps: "ps-base", runs: [{ t }] })) });
  d.items.push({ id: "it-t", m: 1, t: "text", pg: pg[0].id, x: 10, y: 10, w: 300, h: 500, story: "st-a", seq: 1, z: 1 });
  d.items.push({ id: "it-pic", m: 1, t: "img", pg: pg[0].id, x: 0, y: 0, w: 40, h: 20, a: "", iw: 10, ih: 5, z: 2 });
  return M.normDoc(d);
}
function run(d, list) { const c = C.check(list); assert.ok(c.ok, c.err); const env = { notes: [] }; let n = 0; c.steps.forEach((s) => { n += C.apply(d, s, env); }); return { n, notes: env.notes.join(" | ") }; }
const ps = (d) => M.story(d, "st-a").paras.map((p) => p.ps);
const tx = (d) => M.story(d, "st-a").paras.map((p) => p.runs.map((r) => r.t).join(""));

test("BODY 1: para act style gives one paragraph (by number or words) a style", () => {
  const d = doc();
  assert.equal(run(d, [{ op: "para", story: "st-a", para: 3, style: "Τίτλος αφιερώματος" }]).n, 1);
  assert.deepEqual(ps(d), ["ps-base", "ps-base", "ps-tit", "ps-base"]);
  assert.equal(run(d, [{ op: "para", story: "it-t", has: "Πρώτος", style: "Τίτλος αφιερώματος" }]).n, 1);
  assert.deepEqual(ps(d), ["ps-tit", "ps-base", "ps-tit", "ps-base"]);
  assert.match(run(d, [{ op: "para", story: "st-a", para: 9, style: "Εικόνα" }]).notes, /has 4 paragraphs/);
});

test("BODY 2: para act add makes its own paragraph with a picture anchored in it", () => {
  const d = doc();
  assert.equal(run(d, [{ op: "para", story: "st-a", act: "add", para: 2, style: "Εικόνα", frame: "it-pic" }]).n, 1);
  const p = M.story(d, "st-a").paras[2];
  assert.equal(p.ps, "ps-pic");
  assert.deepEqual(p.runs, [{ t: "\uFFFC", ext: { obj: "it-pic" } }]);
  assert.equal(M.find(d.items, "it-pic").ext.anc, "st-a");
  assert.deepEqual(tx(d).filter((t, i) => i !== 2), ["Πρώτος τίτλος", "Κείμενο ένα.", "Δεύτερος τίτλος", "Κείμενο δύο, και πάλι δύο."]);
});

test("FLOAT: anchor off with remove_host takes the paragraph it leaves, never one with text", () => {
  const d = doc();
  run(d, [{ op: "para", story: "st-a", act: "add", para: 2, style: "Εικόνα", frame: "it-pic" }]);
  M.story(d, "st-a").paras[2].runs.push({ t: " " });   // the lone space a tool leaves
  assert.equal(run(d, [{ op: "framemod", frame: "it-pic", anchor: "off", remove_host: true }]).n >= 1, true);
  assert.equal(M.story(d, "st-a").paras.length, 4);
  assert.equal(M.find(d.items, "it-pic").ext, undefined);
  // a host with text stays
  const e = doc();
  run(e, [{ op: "framemod", frame: "it-pic", anchor: "inline", anchor_in: "st-a", anchor_para: 2 }]);
  const r = run(e, [{ op: "framemod", frame: "it-pic", anchor: "off", remove_host: true }]);
  assert.equal(M.story(e, "st-a").paras.length, 4);
  assert.match(r.notes, /has text, so it was kept/);
});

test("FLOAT: para act del removes only an empty paragraph", () => {
  const d = doc();
  M.story(d, "st-a").paras.splice(2, 0, { ps: "ps-pic", runs: [{ t: " \u00a0" }] });
  assert.equal(run(d, [{ op: "para", story: "st-a", act: "del", para: 3 }]).n, 1);
  assert.equal(M.story(d, "st-a").paras.length, 4);
  const r = run(d, [{ op: "para", story: "st-a", act: "del", para: 2 }]);
  assert.equal(r.n, 0);
  assert.match(r.notes, /holds text, a note or an anchored object, so nothing was removed/);
  assert.equal(M.story(d, "st-a").paras.length, 4);
});

test("FLOAT 3: para act text changes only that paragraph", () => {
  const d = doc();
  assert.equal(run(d, [{ op: "para", story: "st-a", act: "text", para: 4, find: "δύο", repl: "τρία" }]).n, 1);
  assert.deepEqual(tx(d), ["Πρώτος τίτλος", "Κείμενο ένα.", "Δεύτερος τίτλος", "Κείμενο τρία, και πάλι τρία."]);
  assert.equal(run(d, [{ op: "para", story: "st-a", act: "text", para: 2, text: "Νέο κείμενο." }]).n, 1);
  assert.equal(tx(d)[1], "Νέο κείμενο.");
  assert.match(run(d, [{ op: "para", story: "st-a", act: "text", para: 1, find: "xyz", repl: "a" }]).notes, /is not in paragraph 1/);
  assert.match(C.GUIDE, /\npara: one paragraph of story/);
  assert.match(C.GUIDE, /remove_host true also removes the paragraph/);
});
