"use strict";
// LY-SETNAME (Chris 2026-12-12): documents named only by their part ("BODY",
// "COVER") of different books are not one set; a rebuilt PDF named only by its
// part takes its book's title from its folder.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const O = require(path.join(__dirname, "..", "layout/outprof.js"));

const e = (id, name, w, h, pages) => ({ id, name, pages: pages || 20, m: 1, setup: { w: w || 140, h: h || 210 }, ly: { k: "doc" } });

test("part-only names join nothing", () => {
  for (const n of ["BODY", "COVER", "BOOKLET", "Σώμα", "Εξώφυλλο", "COVER - BODY WITH BLEEDS", "e-book", "Body v2"]) assert.equal(O.partOnly(n), true, n);
  for (const n of ["Οι χαμένες μέρες", "Κύκλοι στη θάλασσα", "Night Train"]) assert.equal(O.partOnly(n), false, n);
  const g = O.groups([e("a", "BODY"), e("b", "BODY"), e("c", "COVER", 300, 210, 1), e("d", "COVER", 300, 210, 1)]);
  assert.deepEqual(g, []);
});

test("one book's parts are still one set, two books two sets", () => {
  const g = O.groups([e("a", "Book A · BODY"), e("b", "Book A · COVER", 300, 210, 1), e("c", "Book B · BODY"), e("d", "Book B · BOOKLET", 140, 210, 3)]);
  assert.equal(g.length, 2);
  assert.deepEqual(g.map((x) => x.name).sort(), ["Book A", "Book B"]);
  assert.equal(g.find((x) => x.name === "Book A").main, "a");
});

test("a part-named PDF takes its title from the folder", () => {
  assert.equal(O.docNameFor("/internal/Drive/Print/Some Author - A Long Title/BODY.pdf"), "A Long Title · BODY");
  assert.equal(O.docNameFor("/internal/Drive/Print/A Long Title/COVER - BODY WITH BLEEDS.pdf"), "A Long Title · COVER - BODY WITH BLEEDS");
  assert.equal(O.docNameFor("/internal/Drive/Print/Some Author - A Long Title/Σώμα.pdf"), "A Long Title · Σώμα");
  assert.equal(O.docNameFor("/internal/Drive/Print/X/My Book.pdf"), "", "a real name stays");
  assert.equal(O.docNameFor("BODY.pdf"), "", "no folder, no title");
  assert.equal(O.docNameFor("/internal/COVER/BODY.pdf"), "", "a part-named folder gives none");
  // the names it makes form one set per book
  const g = O.groups([e("a", O.docNameFor("/p/Au - Tale One/BODY.pdf")), e("b", O.docNameFor("/p/Au - Tale One/COVER.pdf"), 300, 210, 1), e("c", O.docNameFor("/p/Au - Tale Two/BODY.pdf"))]);
  assert.equal(g.length, 1);
  assert.equal(g[0].name, "Tale One");
});

// LY-IDS: several documents by their ids on one question (old builds cleared away)
const CMD = require(path.join(__dirname, "..", "layout/commands.js"));
test("designs named takes several ids, comma separated, all known", () => {
  const data = { docs: [{ id: "doc-aaaa1", name: "BODY", pages: [] }, { id: "doc-bbbb2", name: "BODY", pages: [] }, { id: "doc-cccc3", name: "COVER", pages: [] }] };
  const r = CMD.targets(data, [], null, "named", "doc-aaaa1, doc-cccc3,doc-aaaa1");
  assert.equal(r.ok, true);
  assert.deepEqual(r.docs.map((d) => d.id), ["doc-aaaa1", "doc-cccc3"]);
  const bad = CMD.targets(data, [], null, "named", "doc-aaaa1,doc-zzzz9");
  assert.equal(bad.ok, false);
  assert.match(bad.err, /doc-zzzz9/);
  assert.equal(CMD.targets(data, [], null, "named", "BODY").ok, false, "a shared name is still never both");
});
