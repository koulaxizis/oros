// Layout gaps found laying out a magazine (shared inbox GL-L5-GAPS),
// third part: 4 a footnote command and the notes' settings; 20 a
// contents command (styles and levels, page numbers from the layout);
// chat-20261212-7 #3 the contents' heading in the book's language.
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

function doc(words) {
  const d = M.normDoc(M.newDoc({ name: "t", w: 400, h: 600, pages: 3, facing: 0 }, 1)), pg = M.pagesInOrder(d);
  d.stories.push({ id: "st-a", m: 1, h: [], paras: words.map((t) => ({ ps: "ps-base", runs: [{ t }] })) });
  d.items.push({ id: "it-a", m: 1, t: "text", pg: pg[1].id, x: 10, y: 10, w: 300, h: 500, story: "st-a", seq: 1, z: 1 });
  return M.normDoc(d);
}
function run(d, list, env) { const c = C.check(list); assert.ok(c.ok, c.err); env = Object.assign({ notes: [] }, env || {}); let n = 0; c.steps.forEach((s) => { n += C.apply(d, s, env); }); return { n, env }; }

test("GAPS 4: note puts a footnote right after the n-th occurrence of the words", () => {
  const d = doc(["Η θάλασσα ήταν ήρεμη.", "Η θάλασσα πάλι."]);
  const r = run(d, [{ op: "note", story: "st-a", after_words: "θάλασσα", n: 2, text: "Το Αιγαίο." }]);
  assert.equal(r.n, 1);
  const runs = M.story(d, "st-a").paras[1].runs;
  assert.deepEqual(runs.map((x) => x.t), ["Η θάλασσα", "*", " πάλι."]);
  assert.equal(runs[1].ext.ft, "Το Αιγαίο.");
  assert.match(runs[1].ext.fn, /^n[a-z0-9]+$/);
  // the text engine numbers it as a note
  assert.deepEqual(T.notesOf(M.story(d, "st-a"), { ps: d.pstyles, cs: d.cstyles }).order, [runs[1].ext.fn]);
  const miss = run(d, [{ op: "note", story: "st-a", after_words: "βουνό", text: "x" }]);
  assert.equal(miss.n, 0);
  assert.match(miss.env.notes.join(" "), /«βουνό» was found 0 time/);
});

test("GAPS 4: notes sets endnotes, their style and numbering", () => {
  const d = doc(["a"]);
  assert.equal(run(d, [{ op: "notes", kind: "end", numbering: "story" }]).n, 1);
  assert.deepEqual(d.setup.ext.fn, { kind: "end", r: "story" });
  assert.equal(run(d, [{ op: "notes", kind: "end", numbering: "story" }]).n, 0);
  assert.equal(run(d, [{ op: "notes", style: "Nope" }]).n, 0);
});

test("GAPS 20 + chat-7 #3: contents keeps the styles, makes a frame with a heading in the book's language and fills it from the layout", () => {
  const d = doc(["Πρώτο κεφάλαιο", "Κείμενο του βιβλίου στα ελληνικά."]);
  d.pstyles.push({ id: "ps-ch", m: 1, name: "Chapter title", size: 20 });
  M.story(d, "st-a").paras[0].ps = "ps-ch";
  let seen = null;
  const r = run(d, [{ op: "contents", title_styles: "Chapter title:1", page: 1 }], { toc: (dd, L) => { seen = L; return 1; }, layout: () => "L" });
  assert.equal(r.n, 1);
  assert.deepEqual(d.setup.ext.toc.ps, [["ps-ch", 1]]);
  assert.equal(d.setup.ext.toc.sep, " | σελ. ");
  const tst = d.stories.find((s) => s.ext && s.ext.hs === "toc");
  assert.equal(tst.paras[0].runs[0].t, "Περιεχόμενα");
  assert.equal(d.items.filter((it) => it.story === tst.id && it.pg === M.pagesInOrder(d)[0].id).length, 1);
  assert.equal(seen, "L");
  assert.match(r.env.notes.join(" "), /contents: 1 entries/);
  // again: the same story, no second frame
  run(d, [{ op: "contents", title_styles: "Chapter title:1" }]);
  assert.equal(d.stories.filter((s) => s.ext && s.ext.hs === "toc").length, 1);
  // an English document gets «Contents»; an unknown style is named
  const e = doc(["Chapter one", "Some English text here."]);
  e.pstyles.push({ id: "ps-ch", m: 1, name: "Chapter title", size: 20 });
  const re = run(e, [{ op: "contents", title_styles: "Chapter title, Missing:2" }]);
  assert.equal(e.stories.find((s) => s.ext && s.ext.hs === "toc").paras[0].runs[0].t, "Contents");
  assert.equal(e.setup.ext.toc.sep, "\t");
  assert.match(re.env.notes.join(" "), /no paragraph style Missing/);
  assert.match(re.env.notes.join(" "), /filled when Layout has the document open/);
});

test("chat-7 #3: Layout's own contents and a built book take the book's language, not orOS's", () => {
  assert.match(read("layout/houseui.js"), /tocHead: tocHeadFor\(r\.list, meta\.lang\)/);
  assert.match(read("layout/notes.js"), /runs: \[\{ t: headOf\(doc\) \}\]/);
  assert.match(read("layout/assist.js"), /e\.toc = window\.LY_AUTO\.toc; e\.layout = window\.orosDK\.render\.computeLayout;/);
  assert.match(C.GUIDE, /\nnote: a footnote/);
  assert.match(C.GUIDE, /\ncontents: a contents page/);
});
