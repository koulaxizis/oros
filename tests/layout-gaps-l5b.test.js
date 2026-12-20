// Layout gaps found laying out a magazine (shared inbox GL-L5-GAPS),
// second part: 7/18 read_in_app commands false; 9 a name without
// designs means that document; 11 thumbs names give the position and
// the printed page number; 19 anchored pictures count on the page they
// landed on; 21 each paragraph's page in the read; 23 thumbs says which
// pages it left over. Synthetic documents only.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "layout/commands.js"));
const M = require(path.join(ROOT, "designkit/model.js"));
const AC = require(path.join(ROOT, "assistant/core.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const cats = { layout: C };

function book() {
  const d = M.normDoc(M.newDoc({ name: "t", w: 400, h: 600, pages: 3, facing: 0 }, 1)), pg = M.pagesInOrder(d);
  d.stories.push({ id: "st-a", m: 1, h: [], paras: ["one", "two", "three", "four"].map((t) => ({ ps: "ps-base", runs: [{ t }] })) });
  pg.forEach((g, i) => d.items.push({ id: "it-t" + i, m: 1, t: "text", pg: g.id, x: 10, y: 10, w: 100, h: 100, story: "st-a", seq: i, z: 1 }));
  d.items.push({ id: "it-pic", m: 1, t: "img", pg: pg[0].id, x: 0, y: 0, w: 50, h: 50, a: "", iw: 10, ih: 10, ext: { anc: "st-a" } });
  return M.normDoc(d);
}

test("GAPS 7/18: read_in_app commands false leaves the command guide out", () => {
  assert.equal(AC.normReadApp({ app: "layout", designs: "named", name: "A", commands: false }, cats).noCmds, true);
  assert.equal(AC.normReadApp({ app: "layout", designs: "named", name: "A" }, cats).noCmds, undefined);
  const a = read("assistant/assistant.js");
  assert.match(a, /if \(n\.noCmds\) res\.commands_note = [^\n]+\n\s*else res\.commands = String\(mod\.GUIDE\);/);
  assert.match(read("assistant/core.js"), /commands: \{ type: "boolean", description: "Only through orOS Gate: false leaves out the command guide/);
});

test("GAPS 9: a name without designs is that document (named), never the open one", () => {
  assert.equal(AC.normReadApp({ app: "layout", name: "Issue 5 · BODY" }, cats).designs, "named");
  assert.equal(AC.normReadApp({ app: "layout" }, cats).designs, "open");
  assert.equal(AC.normEdit({ app: "layout", name: "Issue 5 · BODY", steps: [{ op: "grey" }] }, cats).designs, "named");
  assert.equal(AC.normEdit({ app: "layout", steps: [{ op: "grey" }] }, cats).designs, "open");
  assert.equal(AC.normEdit({ app: "layout", designs: "open", name: "x", steps: [{ op: "grey" }] }, cats).designs, "open");
});

test("GAPS 21: each paragraph says the page it starts on, from Layout's last layout", () => {
  const d = book();
  const o = C.outline(d, null, { livePages: { s: { "st-a": [[0, 1], [2, 2], [3, 3]] }, a: {} } });
  assert.deepEqual(o.stories[0].paragraphs.map((p) => p.page), [1, 1, 2, 3]);
  assert.match(o.paragraph_pages_note, /starts on in Layout's last layout/);
  const n = C.outline(d, null, { livePages: { none: "Layout has not laid this document out on this device yet" } });
  assert.equal(n.stories[0].paragraphs[0].page, undefined);
  assert.match(n.paragraph_pages_note, /not laid this document out/);
});

test("GAPS 19: an anchored picture counts on the page Layout set it on", () => {
  const d = book();
  assert.equal(C.outline(d, null, {}).page_list[0].pictures, 1);
  const o = C.outline(d, null, { livePages: { s: {}, a: { "it-pic": 3 } } });
  assert.equal(o.page_list[0].pictures, undefined);
  assert.equal(o.page_list[2].pictures, 1);
  // the map comes from Layout (oros-layout-pf pm) only while the document is unchanged
  const ed = read("layout/editor.js"), as = read("assistant/assistant.js");
  assert.match(ed, /function pageMap\(doc, L, pos\)/);
  assert.match(ed, /if \(pm\) all\[doc\.id\]\.pm = pm;/);
  assert.match(as, /if \(r\.m !== doc\.m\) return \{ none:/);
  assert.match(as, /livePages: livePagesOf\(doc\)/);
});

test("GAPS 11/23: thumbs names give position and page number, and name the pages it left over", () => {
  const p = read("layout/proassist.js");
  assert.match(p, /var THUMBS_MAX = 60;/);
  assert.match(p, /nums \+= " \(p" \+ folios\.join\("-"\) \+ "\)"/);
  assert.match(p, /if \(list\.cut\) notes\.push\("thumbs: at most "/);
  assert.doesNotMatch(p, /\.filter\(function \(g\) \{ return g\.length; \}\)\.slice\(0, 60\)/);
  assert.match(C.GUIDE, /page-013 \(p15\)\.png; at most 60 pictures a command/);
});
