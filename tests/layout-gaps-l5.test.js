// Layout gaps found laying out a magazine (shared inbox GL-L5-GAPS):
// 1 a story's frames run in reading order when their seq is the same,
// chain / unlink; 2 a derived style undoes an inherited page start;
// 3 widows / orphans in defstyle; 12 a text longer than its field is
// refused, never cut; 13/14 a replacement keeps its words and
// characters; 15 a style name in its other language says so; 17 the
// limits are in the guide; 27 a command that changed nothing is named.
// Synthetic documents only.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "layout/commands.js"));
const M = require(path.join(ROOT, "designkit/model.js"));
const T = require(path.join(ROOT, "designkit/text.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

function doc(pages) { return M.normDoc(M.newDoc({ name: "t", w: 400, h: 600, pages: pages || 4, facing: 0 }, 1)); }
function run(d, list, env) { const c = C.check(list); assert.ok(c.ok, c.err); env = env || { notes: [] }; let n = 0; c.steps.forEach((s) => { n += C.apply(d, s, env); }); return { n, env }; }
// four frames of one story, one a page, all with the same seq, ids out of page order
function chained() {
  const d = doc(4), pg = M.pagesInOrder(d), ids = ["it-zz", "it-aa", "it-mm", "it-bb"];
  d.stories.push({ id: "st-a", m: 1, h: [], paras: [{ ps: "ps-base", runs: [{ t: "words ".repeat(40) }] }] });
  pg.forEach((g, i) => d.items.push({ id: ids[i], m: 1, t: "text", pg: g.id, x: 10, y: 10, w: 100, h: 100, story: "st-a", seq: 0, z: 1 }));
  return M.normDoc(d);
}

test("GAPS 1: frames with the same seq run page by page, never by their random ids", () => {
  const d = chained();
  assert.deepEqual(M.chain(d, "st-a").map((f) => f.id), ["it-zz", "it-aa", "it-mm", "it-bb"]);
  // the renderers, the EPUB and the exports share the order
  ["designkit/render.js", "layout/epub.js", "layout/xout.js", "layout/pro.js"].forEach((f) => {
    assert.match(read(f), /chainCmp\(doc\)/, f);
    assert.doesNotMatch(read(f), /a\.seq - b\.seq \|\| M\.cmpStr\(a\.id, b\.id\)/, f);
  });
});

test("GAPS 1: chain puts frames in the order given, unlink takes one out with an empty story", () => {
  const d = chained();
  assert.equal(run(d, [{ op: "chain", frames: "it-mm it-zz" }]).n > 0, true);
  assert.deepEqual(M.chain(d, "st-a").map((f) => f.id), ["it-mm", "it-zz", "it-aa", "it-bb"]);
  run(d, [{ op: "unlink", frames: "it-bb" }]);
  assert.deepEqual(M.chain(d, "st-a").map((f) => f.id), ["it-mm", "it-zz", "it-aa"]);
  const bb = M.find(d.items, "it-bb");
  assert.notEqual(bb.story, "st-a");
  assert.ok(M.story(d, bb.story), "its own story");
  // a frame holding the only copy of other text is refused, with a note
  d.stories.push({ id: "st-b", m: 1, h: [], paras: [{ ps: "ps-base", runs: [{ t: "keep me" }] }] });
  d.items.push({ id: "it-cc", m: 1, t: "text", pg: M.pagesInOrder(d)[0].id, x: 200, y: 10, w: 100, h: 100, story: "st-b", seq: 0, z: 1 });
  const r = run(d, [{ op: "chain", frames: "it-mm it-cc" }]);
  assert.equal(r.n, 0);
  assert.match(r.env.notes.join(" "), /only copy of other text/);
  assert.equal(M.find(d.items, "it-cc").story, "st-b");
});

test("GAPS 2/3/15: brk any undoes an inherited page start; widows and orphans; another language's name is named", () => {
  const d = doc(2), env = { notes: [] };
  run(d, [{ op: "defstyle", name: "Open", brk: "page" }, { op: "defstyle", name: "Sub", base: "Open", brk: "any", orphans: 3, widows: 2 }, { op: "defstyle", name: "Λεζάντα", size: 9 }], env);
  const by = {}; d.pstyles.forEach((s) => { by[s.id] = s; });
  const open = d.pstyles.find((s) => s.name === "Open"), sub = d.pstyles.find((s) => s.name === "Sub");
  assert.equal(T.resolvePs(by, open.id).brk, "page");
  assert.equal(T.resolvePs(by, sub.id).brk, "", "starts anywhere");
  assert.equal(T.resolvePs(by, sub.id).orph, 3);
  assert.equal(T.resolvePs(by, sub.id).wid, 2);
  assert.ok(!d.pstyles.some((s) => s.name === "Λεζάντα"), "the built-in Caption changed");
  assert.match(env.notes.join(" "), /«Λεζάντα» is the style Caption \(id ps-cap\)/);
});

test("GAPS 12: a text longer than its field is refused, never cut; text repl takes 20000", () => {
  const long = "α".repeat(2174);
  const ok = C.check([{ op: "text", find: "x", repl: long }]);
  assert.ok(ok.ok);
  assert.equal(ok.steps[0].repl.length, 2174, "kept whole");
  assert.match(C.check([{ op: "text", find: "x", repl: "β".repeat(20001) }]).err, /repl is 20001 characters, at most 20000 \(nothing was changed; split it\)/);
  assert.match(C.check([{ op: "frame", page: 1, lines: ["a", "x".repeat(5001)] }]).err, /lines entry 2 is 5001 characters, at most 5000/);
});

test("GAPS 13/14: a replacement keeps its words and its middle dot", () => {
  const d = doc(1), pg = M.pagesInOrder(d)[0];
  d.stories.push({ id: "st-q", m: 1, h: [], paras: [{ ps: "ps-base", runs: [{ t: "ΧΧΧ" }] }] });
  d.items.push({ id: "it-q", m: 1, t: "text", pg: pg.id, x: 10, y: 10, w: 100, h: 100, story: "st-q", seq: 1, z: 1 });
  const want = "οι ναύτες υπακούν· τέλος";
  const nd = M.normDoc(d);
  run(nd, [{ op: "text", find: "ΧΧΧ", repl: want }]);
  const out = M.story(nd, "st-q").paras[0].runs.map((r) => r.t).join("");
  assert.equal(out, want);
});

test("GAPS 17/27: the guide names the limits; a command that changed nothing is named", () => {
  assert.match(C.GUIDE, /at most 40 commands a call, and a text field longer than its limit is refused, never cut/);
  assert.match(C.GUIDE, /\nchain: frames = text frame ids in reading order/);
  assert.match(C.GUIDE, /orphans 1-9 \(the fewest lines of a paragraph left at the foot of a column\) widows 1-9/);
  assert.match(read("layout/assist.js"), /if \(!got && !READ_ONLY\(st\)\) notes\.push\("command " \+ \(i \+ 1\) \+ " \(" \+ st\.op/);
});

test("chat-20261212-7: a queued edit that removes things never runs twice", () => {
  const g = read("gate/gate.js");
  assert.match(g, /function editRemoves\(a\) \{[\s\S]{0,200}st\.op === "delpages" \|\| st\.op === "delete" \|\| \(st\.op === "framemod" && !!st\.del\)/);
  assert.match(g, /if \(x\.n === "edit_in_app" && !res\.ok && askLast === "none" && editRemoves\(x\.a\)\) \{[\s\S]{0,300}never run twice[\s\S]{0,300}\}\s*else if \(\(\(x\.n === "files_delete"/);
});

test("glr-20261214-lyf120: a name with a folder path keeps up to 1000 characters, a plain name 120", () => {
  const AC = require(path.join(ROOT, "assistant/core.js"));
  const cats = { layout: C };
  const long = "Drive/ckDesktop/" + "Γλαρόλυκοι εκδόσεις/".repeat(6) + "Περιοδικό τεύχος 5";
  assert.ok(long.length > 121);
  const e = AC.normEdit({ app: "layout", designs: "folder", name: long, steps: [{ op: "grey", pages: "odd" }] }, cats);
  assert.equal(e.name, long);
  const r = AC.normReadApp({ app: "layout", designs: "named", name: long }, cats);
  assert.equal(r.name, long);
  assert.equal(AC.normReadApp({ app: "layout", designs: "named", name: "x".repeat(300) }, cats).name.length, 120);
  assert.equal(AC.normEdit({ app: "layout", designs: "named", name: "/" + "y".repeat(1200), steps: [{ op: "grey" }] }, cats).name.length, 1000);
});
