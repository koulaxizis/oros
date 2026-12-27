// Reader R3 (Inoreader plan): highlights and notes, synced with the
// rest of FEEDS v1 (per-record LWW, h: tombstones).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../feeds/core.js");

const NOW = Date.UTC(2026, 11, 26, 12, 0, 0);
const ITEM = C.itemId ? C.itemId("fabc123", "k1") : "iabc1234";

function mk(data, text, extra, at) {
  return C.addMark(data, Object.assign({ item: ITEM, feed: "", title: "A title", link: "https://example.org/a",
                                          text: text, pre: "before", color: "g" }, extra || {}), at || NOW);
}

test("a highlight keeps its words, context, colour and note", () => {
  const d = C.emptyData();
  const h = mk(d, "  some   words\nhere ", { note: "why it matters", pre: "x".repeat(60) });
  assert.ok(h && /^h[a-z0-9]+$/.test(h.id));
  assert.equal(h.text, "some words here");
  assert.equal(h.pre.length, 40);
  assert.equal(h.color, "g");
  assert.equal(h.note, "why it matters");
  assert.deepEqual(C.marksOf(d, ITEM).map((x) => x.id), [h.id]);
  assert.equal(mk(d, "   "), null, "empty text is no highlight");
  const bad = C.normMark({ id: "hzzzzzzzz", item: ITEM, text: "t", m: 1, color: "red", link: "javascript:alert(1)" });
  assert.equal(bad.color, "y");
  assert.equal(bad.link, "");
});

test("change and delete; the tombstone wins over an older copy", () => {
  const a = C.emptyData();
  const h = mk(a, "keep this");
  const b = JSON.parse(JSON.stringify(a));
  assert.ok(C.changeMark(a, h.id, { note: "new note", color: "p" }, NOW + 10));
  let m = C.merge(a, b);
  assert.equal(m.marks.length, 1);
  assert.equal(m.marks[0].note, "new note");
  assert.equal(m.marks[0].color, "p");
  assert.ok(C.removeMark(b, h.id, NOW + 20));
  m = C.merge(a, b);
  assert.equal(m.marks.length, 0, "deleted after the change: stays deleted");
  assert.ok(m.tombs["h:" + h.id]);
  m = C.merge(m, a);
  assert.equal(m.marks.length, 0, "merging the old copy again does not bring it back");
});

test("marks from two devices are both kept", () => {
  const a = C.emptyData(), b = C.emptyData();
  mk(a, "from one", {}, NOW);
  mk(b, "from two", {}, NOW + 1);
  const m = C.merge(a, b);
  assert.deepEqual(C.marksOf(m, ITEM).map((x) => x.text), ["from one", "from two"]);
  assert.deepEqual(C.merge(b, a), m, "merge is the same both ways");
});

test("the list is capped and Markdown groups by article", () => {
  const d = C.emptyData();
  for (let i = 0; i < C.MAX_MARKS; i++) assert.ok(mk(d, "w" + i, {}, NOW + i));
  assert.equal(mk(d, "one too many"), null);
  const md = C.marksMarkdown([
    { id: "h1aaaaaa", item: ITEM, title: "A [title]", link: "https://example.org/a", text: "first", note: "a note", at: 1 },
    { id: "h2aaaaaa", item: ITEM, title: "A [title]", link: "https://example.org/a", text: "second", note: "", at: 2 }
  ]);
  assert.match(md, /^## \[A title\]\(https:\/\/example\.org\/a\)\n> first\n\na note\n\n> second/);
});
