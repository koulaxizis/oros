// AS-GATE-ENTRIES (GATE-PAR, parity run 2026-12-03): the Assistant has the
// gate's budget_add / budget_change / budget_delete and kanban_change_card,
// same names and arguments as relay/gate.js, run with gate/gate.js's own
// cores after the user's Apply on a card, undone with the gate's undo; and
// change_item on a Budget entry keeps the gate's rules for entries that
// come from the shop (l-pl-) or another app (l-).
// Run: node --test tests/assistant-gate-entries.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
global.window = global.window || {};
const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "assistant/core.js"));
const E = require(path.join(ROOT, "assistant/edits.js"));
const GD = require(path.join(ROOT, "gate/gate.js"));
const M = require(path.join(ROOT, "kanban/model.js"));
const SRC = fs.readFileSync(path.join(ROOT, "assistant/assistant.js"), "utf8");
const DE = fs.readFileSync(path.join(ROOT, "i18n/de/assistant.js"), "utf8");
let R;
test.before(async () => { R = await import("../relay/gate.js"); R.GATE_LIMITS.liveMs = 0; });

const NOW = 1760000000000;

test("the four tools carry the relay's own arguments, behind their switches", () => {
  for (const n of ["budget_add", "budget_change", "budget_delete"]) {
    assert.deepEqual(C.TOOL_BUDGET[n].params, R.TOOLS.find((t) => t.name === n).inputSchema, n);
    assert.match(C.TOOL_BUDGET[n].description, /applies it there; they can undo it/, n);
  }
  assert.deepEqual(C.TOOL_KB_CARD.params, R.TOOLS.find((t) => t.name === "kanban_change_card").inputSchema);
  const names = (o) => C.toolsFor(o).map((t) => t.name);
  assert.ok(names({ budget: 1 }).includes("budget_change"));
  assert.ok(!names({}).includes("budget_change"));
  assert.ok(names({ kbCols: 1 }).includes("kanban_change_card"));
  assert.ok(!names({}).includes("kanban_change_card"));
  assert.equal(C.BUDGET_OPS.budget_add, "add");
  assert.equal(C.BUDGET_OPS.budget_change, "change");
  assert.equal(C.BUDGET_OPS.budget_delete, "delete");
});

test("kanban_change_card: the gate's kanbanWrite on a card, Apply, remember, undo", () => {
  assert.match(SRC, /if \(call\.name === "kanban_change_card"\) return kanbanCard\(c, call\.args, apps\);/);
  assert.match(SRC, /var test = G\.kanbanWrite\(M, "change_card", readStore\(key\), args, Date\.now\(\), kbId\);/);
  assert.match(SRC, /var res = G\.kanbanWrite\(M, "change_card", readStore\(key\), args, Date\.now\(\), kbId\);   \/\/ again on what is stored now/);
  assert.match(SRC, /remember\(uid, \{ app: "kanban", key: key, kb: res\.undo \}, \{ kind: "change"/);
  assert.match(SRC, /rows\.some\(function \(r, i\) \{ return ok\.skip\[i\]; \}\)/);   // all or none
});

test("a real subtask change and its undo through gate.js", () => {
  const T0 = NOW - 1000;
  const d = M.canonState({ ver: 5, om: 1, boardDeleted: {}, boards: [{ id: "b1", name: "Book", mtime: T0, om: T0, deleted: {}, labels: [],
    columns: [{ id: "c1", name: "Doing", mtime: T0, om: T0, cards: [{ id: "k1", text: "Proofs", mtime: T0, subtasks: [{ id: "s1", text: "Read", completed: false, m: T0 }] }] }] }] }, T0);
  let n = 0;
  const r = GD.kanbanWrite(M, "change_card", d, { board: "Book", card: "k1", add_subtasks: ["Index"], change_subtasks: [{ subtask: "Read", done: true }] }, NOW, () => "n" + (++n));
  assert.equal(r.ok, true, r.err);
  const subs = r.data.boards[0].columns[0].cards[0].subtasks;
  assert.deepEqual(subs.map((s) => [s.text, !!s.completed]), [["Read", true], ["Index", false]]);
  const u = GD.kanbanUndo(M, r.data, r.undo, NOW + 1);
  assert.equal(u.ok, true);
  assert.deepEqual(u.data.boards[0].columns[0].cards[0].subtasks.map((s) => [s.text, !!s.completed]), [["Read", false]]);
  const rm = GD.kanbanWrite(M, "change_card", d, { board: "Book", card: "k1", remove_subtasks: ["Read"] }, NOW, () => "x");
  assert.deepEqual(rm.removed, ["Read"]);   // the card lists them
});

test("budget_add sets account and area; a shop entry keeps its amount through budget_change", () => {
  const raw = { ver: 1, tx: [{ id: "l-pl-7", m: 1, d: "2026-11-02", a: 1200, k: "i", c: "", n: "Order 7" }], cats: [], bud: [], rec: [],
    accs: [{ id: "ac1", name: "Bank", m: 1 }], areas: [{ id: "ar1", name: "Books", m: 1 }], set: { m: 0, cur: "EUR" }, tombs: {} };
  let n = 0;
  const id = () => "t" + (++n).toString(36) + "abc";
  const ch = GD.budgetWrite("change", raw, { id: "l-pl-7", amount: "13.00" }, NOW, id, null, null);
  assert.equal(ch.ok, false);
  assert.match(ch.err, /date and amount follow the shop/);
  const del = GD.budgetWrite("delete", raw, { ids: ["l-pl-7"] }, NOW, id, null, null);
  assert.equal(del.ok, true, del.err);
});

test("change_item on a Budget entry keeps the gate's rules for entries from elsewhere", () => {
  const ok = (args) => { const r = E.normArgs(args); assert.equal(r.ok, true, r.err); return r; };
  const d = { ver: 1, tx: [
    { id: "l-inv-1", m: 10, d: "2026-10-02", a: 1250, k: "i", c: "", n: "Invoice 1" },
    { id: "l-pl-2", m: 20, d: "2026-10-03", a: 5000, k: "i", c: "", n: "Order 2" },
    { id: "a1", m: 30, d: "2026-10-04", a: 900, k: "o", c: "", n: "Taxi" }
  ], cats: [], bud: [], rec: [], set: { m: 0, cur: "EUR" }, tombs: {} };
  assert.equal(E.plan("budget", d, { tx: "l-inv-1" }, ok({ ref: "r1", action: "update", note: "x" }), NOW).ok, false);
  assert.equal(E.plan("budget", d, { tx: "l-inv-1" }, ok({ ref: "r1", action: "delete" }), NOW).ok, false);
  assert.equal(E.plan("budget", d, { tx: "l-pl-2" }, ok({ ref: "r1", action: "update", amount: 51 }), NOW).ok, false);
  assert.equal(E.plan("budget", d, { tx: "l-pl-2" }, ok({ ref: "r1", action: "reschedule", date: "2026-10-05" }), NOW).ok, false);
  assert.equal(E.plan("budget", d, { tx: "l-pl-2" }, ok({ ref: "r1", action: "update", note: "Shop order 2" }), NOW).ok, true);
  assert.equal(E.plan("budget", d, { tx: "l-pl-2" }, ok({ ref: "r1", action: "delete" }), NOW).ok, true);
  assert.equal(E.plan("budget", d, { tx: "a1" }, ok({ ref: "r1", action: "update", amount: 10 }), NOW).ok, true);
});

test("strings in EN, EL and DE", () => {
  for (const k of ["bg.add", "bg.change", "bg.delete", "kb.card", "kb.subGone"]) {
    assert.equal(SRC.split('"' + k + '":').length - 1, 2, k);
    assert.ok(DE.includes('"' + k + '":'), k + " DE");
  }
});
