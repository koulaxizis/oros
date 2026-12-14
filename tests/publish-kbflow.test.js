// KB-PUB (10.25.00): a Publishing title's steps are the Kanban columns of
// the Author Portal flow (publish/kbflow.js). Link by name then by ids,
// done derived from the card's column, tick → next step column, untick →
// back, the move merges with a concurrent move like any Kanban move, and
// a linked title's stored plan counts nowhere.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const K = require(path.join(__dirname, "..", "publish/kbflow.js"));
const M = require(path.join(__dirname, "..", "kanban/model.js"));
const C = require(path.join(__dirname, "..", "publish/core.js"));

const T0 = Date.UTC(2026, 11, 12, 10, 0, 0);
function card(id, text) { return { id, text, notes: "", due: null, labels: [], subtasks: [], info: [], mtime: T0, pos: 0 }; }
function col(id, name, cards, ap) { const c = { id, name, mtime: T0, om: T0, pos: 0, cards: cards || [] }; if (ap) c.ap = ap; return c; }
function kanban() {
  return M.canonState({ ver: 5, om: T0, boardDeleted: {}, boards: [{
    id: "books", name: "Βιβλία", archived: false, mtime: T0, om: T0, deleted: {}, labels: [],
    columns: [
      col("wait", "Αναμονή", [card("k1", "Η Άμμος")]),
      col("ed", "Επιμέλεια", [], { on: 1, n: "Επιμέλεια", a: "Διορθώνουμε το κείμενο" }),
      col("int", "Εσωτερικό", [card("k2", "Κύκλοι")]),
      col("lay", "Σελιδοποίηση", [], { on: 1 }),
      col("rel", "Κυκλοφορία", [card("k3", "Άλλο")], { on: 1, e: 1 }),
      col("au", "Παραγωγή audiobook", [], { on: 1, n: "Ηχητικό" }),
      col("arch", "Αρχειοθέτηση", [])
    ] }, { id: "music", name: "Μουσική", archived: false, mtime: T0, om: T0, deleted: {}, labels: [],
    columns: [col("todo", "Todo", [card("m1", "Η άμμος")])] }] }, T0);
}
const L = (c) => ({ b: "books", c });

test("autoLinks: by folded name, one card one title, unlinked titles stay out", () => {
  const titles = [{ id: "t1", t: "η αμμος", rel: "" }, { id: "t2", t: "Η Άμμος", rel: "2026-12-01" },
                  { id: "t3", t: "Κύκλοι", kb: { x: 1 } }, { id: "t4", t: "Χωρίς κάρτα" }];
  const add = K.autoLinks(titles, kanban());
  assert.deepEqual(add, [{ id: "t2", kb: { b: "books", c: "k1" } }]);   // the one with a release day; not the music board
});

test("autoLinks: a link whose card is gone links again by name; a live link stays", () => {
  const add = K.autoLinks([{ id: "t1", t: "Κύκλοι", kb: { b: "books", c: "gone" } }, { id: "t2", t: "Η Άμμος", kb: L("k1") }], kanban());
  assert.deepEqual(add, [{ id: "t1", kb: L("k2") }]);
});

test("flow: steps in column order, parts at a finish, done = card past the column", () => {
  const f = K.flow(kanban(), L("k2"));
  assert.deepEqual(f.steps.map((s) => [s.col, s.name, s.part, s.done, s.cur]),
    [["ed", "Επιμέλεια", 0, true, true], ["lay", "Σελιδοποίηση", 0, false, false], ["rel", "Κυκλοφορία", 0, false, false], ["au", "Ηχητικό", 1, false, false]]);
  assert.equal(f.col, "Εσωτερικό");
  assert.equal(f.steps[0].about, "Διορθώνουμε το κείμενο");
  assert.equal(K.flow(kanban(), L("nope")), null);
});

test("target: tick → next step column; last step → the column right after; untick → its own column", () => {
  const kd = kanban();
  const f = K.flow(kd, L("k1"));                         // in Αναμονή: nothing done
  assert.deepEqual(K.target(f, "ed", true), { to: "lay", steps: ["Επιμέλεια"] });
  assert.deepEqual(K.target(f, "rel", true), { to: "au", steps: ["Επιμέλεια", "Σελιδοποίηση", "Κυκλοφορία"] });
  assert.deepEqual(K.target(f, "au", true), { to: "arch", steps: ["Επιμέλεια", "Σελιδοποίηση", "Κυκλοφορία", "Ηχητικό"] });
  assert.equal(K.target(f, "ed", false), null);          // not done: nothing to untick
  const g = K.flow(kd, L("k3"));                         // in Κυκλοφορία: ed, lay done
  assert.deepEqual(K.target(g, "ed", false), { to: "ed", steps: ["Επιμέλεια", "Σελιδοποίηση"] });
  assert.deepEqual(K.target(g, "lay", false), { to: "lay", steps: ["Σελιδοποίηση"] });
  assert.equal(K.target(g, "lay", true), null);          // already done
});

test("target: the last column of the board has nowhere to go", () => {
  const kd = kanban();
  kd.boards[0].columns.pop();                            // Αρχειοθέτηση gone: Ηχητικό is the last column
  const f = K.flow(kd, L("k1"));
  assert.equal(K.target(f, "au", true), null);
});

test("move: card to the bottom of the new column, placement stamped, data canonical", () => {
  const kd = kanban(), now = T0 + 5000;
  const r = K.move(M, kd, L("k1"), "lay", now);
  assert.equal(r.from, "wait");
  const cols = r.data.boards[0].columns;
  assert.equal(cols[0].cards.length, 0);
  assert.deepEqual(cols[3].cards.map((c) => c.id), ["k1"]);
  assert.equal(cols[3].cards[0].fm.p, now);
  assert.deepEqual(r.data, M.canonState(r.data, now));
  assert.equal(kd.boards[0].columns[0].cards.length, 1, "the input is not changed");
  assert.equal(K.flow(r.data, L("k1")).steps[0].done, true);
  assert.equal(K.move(M, kd, L("k1"), "wait", now), null, "already there");
  assert.equal(K.move(M, kd, L("k1"), "nope", now), null, "no such column");
});

test("move merges with a text edit made at the same time on another device", () => {
  const base = kanban();
  const A = K.move(M, base, L("k1"), "lay", T0 + 1000).data;
  const B = JSON.parse(JSON.stringify(base));
  const k = B.boards[0].columns[0].cards[0];
  k.text = "Η Άμμος (β΄)";
  M.stampCard(k, ["t"], T0 + 2000);
  const m1 = M.mergeKanbanStates(JSON.parse(JSON.stringify(A)), M.canonState(B, T0 + 2000), T0 + 3000);
  const m2 = M.mergeKanbanStates(M.canonState(B, T0 + 2000), JSON.parse(JSON.stringify(A)), T0 + 3000);
  assert.equal(JSON.stringify(m1), JSON.stringify(m2));
  const at = K.find(m1, L("k1"));
  assert.equal(at.card.text, "Η Άμμος (β΄)");
  assert.equal(at.board.columns[at.ci].id, "lay");
});

test("core: kb is kept clean, and a linked title's plan counts nowhere", () => {
  assert.deepEqual(C.cleanKb({ b: "books", c: "k1", z: 1 }), { b: "books", c: "k1" });
  assert.deepEqual(C.cleanKb({ x: 1, b: "books" }), { x: 1 });
  assert.equal(C.cleanKb({ b: "bad id!", c: "k" }), null);
  const plan = [{ id: "s1", k: "ed", d: "2026-01-01", done: 0 }];
  let d = C.put(C.empty(), "titles", { id: "t1", t: "Η Άμμος", st: "production", plan }, T0);
  assert.equal(C.planState(C.find(d, "titles", "t1"), "2026-12-12").late.length, 1);
  assert.ok(C.byDay(d)["2026-01-01"]);
  d = C.put(d, "titles", Object.assign({}, C.find(d, "titles", "t1"), { kb: L("k1") }), T0 + 1);
  const t1 = C.find(d, "titles", "t1");
  assert.deepEqual(t1.kb, L("k1"));
  assert.equal(t1.plan.length, 1, "the stored plan stays for an unlink");
  assert.equal(C.planState(t1, "2026-12-12").late.length, 0);
  assert.equal(C.byDay(d)["2026-01-01"], undefined);
  d = C.put(d, "titles", Object.assign({}, t1, { kb: { x: 1 } }), T0 + 2);
  assert.equal(C.planState(C.find(d, "titles", "t1"), "2026-12-12").late.length, 1);
});

test("Gate publish_titles: a linked title carries its Kanban steps, only with kbx (KB-PUB2)", () => {
  const G = require(path.join(__dirname, "..", "gate/gate.js"));
  const raw = C.put(C.put(C.empty(), "titles", { id: "t1", t: "Η Άμμος", st: "prod", kb: L("k2") }, T0), "titles", { id: "t2", t: "Χαμένη", st: "prod", kb: L("gone") }, T0);
  const kd = kanban();
  const plain = G.publishTitles(raw, {});
  assert.equal(plain.data.titles.find((x) => x.id === "t1").kanban, undefined, "without kbx: no Kanban");
  const r = G.publishTitles(raw, {}, { K, kanban: kd });
  const t1 = r.data.titles.find((x) => x.id === "t1"), t2 = r.data.titles.find((x) => x.id === "t2");
  assert.deepEqual(t1.kanban, { board: "Βιβλία", card: "Κύκλοι", column: "Εσωτερικό",
    steps: [{ name: "Επιμέλεια", done: true }, { name: "Σελιδοποίηση", done: false }, { name: "Κυκλοφορία", done: false }, { name: "Ηχητικό", done: false }] });
  assert.deepEqual(t2.kanban, { missing: true });
  const k1 = K.move(M, kd, L("k2"), "lay", T0 + 1).data;
  assert.equal(G.publishTitles(raw, {}, { K, kanban: k1 }).data.titles.find((x) => x.id === "t1").kanban.now, "Σελιδοποίηση");
});
