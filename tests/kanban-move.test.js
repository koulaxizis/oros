// KB-MOVE in the Kanban app (2026-11-29): "Move to…" sends a card to
// another column or another board. kanban/tools.js moveToBoard: the
// card keeps its id, the old board gets a tombstone, the card is
// restamped after it, labels go by name, deps and a clashing key go.
// The merge between devices must keep exactly one copy (no duplicate,
// no loss), also when the other device has not seen the move yet.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const fs = require("fs");

const M = require(path.join(__dirname, "..", "kanban/model.js"));
const T = require(path.join(__dirname, "..", "kanban/tools.js"));

const NOW = Date.UTC(2026, 10, 29, 10, 0, 0);
const T0 = NOW - 3600e3;

function card(id, extra) {
  return Object.assign({ id, text: "Card " + id, notes: "", due: null, labels: [], subtasks: [], info: [], mtime: T0, pos: 0 }, extra || {});
}
function col(id, cards, extra) {
  return Object.assign({ id, name: id, mtime: T0, om: T0, pos: 0, cards }, extra || {});
}
function board(id, cols, extra) {
  return Object.assign({ id, name: id, archived: false, mtime: T0, om: T0, deleted: {}, labels: [], columns: cols }, extra || {});
}
function st(boards) { return { ver: 5, om: T0, boardDeleted: {}, boards }; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function merge(a, b) { return M.mergeKanbanStates(clone(a), clone(b), NOW + 60e3); }
function where(s, id) {
  const out = [];
  s.boards.forEach((b) => b.columns.forEach((c) => c.cards.forEach((k) => { if (k.id === id) out.push(b.id + "/" + c.id); })));
  return out;
}
function base() {
  const a = board("A", [col("a1", [card("c1", { labels: ["la", "lb"], deps: ["c2"], key: "k-1", subtasks: [{ id: "s1", text: "x", completed: false }] }), card("c2")]), col("a2", [])],
    { labels: [{ id: "la", name: "Urgent", color: "#f00", mtime: T0 }, { id: "lb", name: "Only here", color: "#0f0", mtime: T0 }] });
  const b = board("B", [col("b1", [card("d1", { key: "k-1" })]), col("b2", [])],
    { labels: [{ id: "lx", name: "urgent", color: "#f00", mtime: T0 }] });
  return st([a, b]);
}

test("moveToBoard: card lands at the end of the chosen column, keeps its id", () => {
  const s = base();
  const r = T.moveToBoard(s.boards[0], s.boards[1], "c1", "b2", NOW);
  assert.ok(r);
  assert.equal(r.col.id, "b2");
  assert.deepEqual(where(s, "c1"), ["B/b2"]);
  assert.equal(s.boards[0].deleted.c1 >= T0, true);
  assert.ok(r.card.mtime > s.boards[0].deleted.c1, "card newer than its tombstone");
  assert.ok(M.fmValid(r.card));
  assert.equal(s.boards[0].columns[0].cards.length, 1);
});

test("moveToBoard: labels by name (case aside), others left off and named", () => {
  const s = base();
  const r = T.moveToBoard(s.boards[0], s.boards[1], "c1", "b1", NOW);
  assert.deepEqual(r.card.labels, ["lx"]);
  assert.deepEqual(r.dropped, ["Only here"]);
});

test("moveToBoard: plan links go, a key the new board already uses goes, subtasks stay", () => {
  const s = base();
  const r = T.moveToBoard(s.boards[0], s.boards[1], "c1", "b1", NOW);
  assert.equal(r.card.deps, undefined);
  assert.equal(r.card.key, undefined);
  assert.equal(r.card.subtasks.length, 1);
});

test("moveToBoard: unknown column → first column; same board or no columns → null", () => {
  const s = base();
  assert.equal(T.moveToBoard(s.boards[0], s.boards[0], "c1", "a2", NOW), null);
  const empty = board("E", []);
  assert.equal(T.moveToBoard(s.boards[0], empty, "c1", "x", NOW), null);
  assert.deepEqual(where(s, "c1"), ["A/a1"]);
  const r = T.moveToBoard(s.boards[0], s.boards[1], "c1", "nope", NOW);
  assert.equal(r.col.id, "b1");
});

test("sync: the move merged with a device that has not seen it keeps one copy, on the new board", () => {
  const before = base();
  const mine = clone(before);
  T.moveToBoard(mine.boards[0], mine.boards[1], "c1", "b2", NOW);
  const m1 = merge(mine, before), m2 = merge(before, mine);
  assert.deepEqual(where(m1, "c1"), ["B/b2"]);
  assert.deepEqual(where(m2, "c1"), ["B/b2"]);
  assert.deepEqual(M.canonState(m1, NOW), M.canonState(m2, NOW));
  // idempotent: merging again changes nothing
  assert.deepEqual(M.canonState(merge(m1, mine), NOW), M.canonState(m1, NOW));
});

test("sync: moved there and back again keeps one copy on the first board", () => {
  const before = base();
  const mine = clone(before);
  T.moveToBoard(mine.boards[0], mine.boards[1], "c1", "b2", NOW);
  const mid = clone(mine);
  T.moveToBoard(mine.boards[1], mine.boards[0], "c1", "a2", NOW + 1000);
  for (const other of [before, mid]) {
    assert.deepEqual(where(merge(mine, other), "c1"), ["A/a2"]);
    assert.deepEqual(where(merge(other, mine), "c1"), ["A/a2"]);
  }
});

test("sync: an edit made elsewhere after the move is never lost (card kept on both boards)", () => {
  const before = base();
  const mine = clone(before);
  T.moveToBoard(mine.boards[0], mine.boards[1], "c1", "b2", NOW);
  const other = clone(before);
  const c = other.boards[0].columns[0].cards[0];
  c.text = "edited later";
  M.stampCard(c, ["t"], NOW + 5000);
  const m = merge(mine, other);
  assert.deepEqual(where(m, "c1").sort(), ["A/a1", "B/b2"]);
  assert.ok(JSON.stringify(m).includes("edited later"));
});

test("app wiring: menu, picker, strings EN/EL/DE, help EN/EL", () => {
  const root = path.join(__dirname, "..");
  const js = fs.readFileSync(path.join(root, "kanban/kanban.js"), "utf8");
  const html = fs.readFileSync(path.join(root, "kanban/index.html"), "utf8");
  const de = fs.readFileSync(path.join(root, "i18n/de/kanban.js"), "utf8");
  assert.match(js, /addEventListener\("contextmenu"/);
  assert.match(js, /T\.moveToBoard\(/);
  for (const id of ["dlg-move", "mv-board", "mv-col", "mv-go", "c-move", "card-menu"]) assert.ok(html.includes('id="' + id + '"'), id);
  const keys = ["move.title", "move.head", "move.open", "move.other", "move.board", "move.go", "move.cancel", "move.here", "move.done", "move.dropped", "move.noCols", "move.aria"];
  for (const k of keys) {
    assert.equal(js.split('"' + k + '":').length - 1, 2, "EN+EL " + k);
    assert.ok(de.includes('"' + k + '":'), "DE " + k);
  }
  const en = fs.readFileSync(path.join(root, "kanban/help.en.txt"), "utf8");
  const el = fs.readFileSync(path.join(root, "kanban/help.el.txt"), "utf8");
  assert.match(en, /Move to/);
  assert.match(el, /Μεταφορά σε/);
});
