// GATE-LBL (Chris 2026-12-22 «Ζήτα τη δυνατότητα να μπορείς να βάζεις
// ετικέτες όπου χρειάζεται, κατόπιν έγκρισης από μένα» + «Να υπάρχει και
// δυνατότητα για μαζική εφαρμογή ετικετών μετά από έγκρισή μου», Kanban
// too): create_items / change_item with create_labels: true make the
// labels an app lacks (To-Do, Calendar, Notes, Contacts) in the app's own
// shape; through orOS Gate new labels and labels on 2 items or more wait
// for the owner's yes on the device (askLabels, Waiting approvals «Labels»);
// Undo takes a made label away while nothing uses it.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const G = require("../gate/gate.js");
const E = require("../assistant/edits.js");
const C = require("../assistant/core.js");

const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const L = E.labels;
const NOW = 1766400000000;

test("missing: only names no label answers to, once each, seeds in both languages", () => {
  const cal = { events: [], labels: [{ id: "lbl-work", name: "Work", color: "#d4af37", mtime: 0 }, { id: "lbl-x", name: "Βιβλία", color: "#a78bfa", mtime: 5 }], deleted: [] };
  const m = L.missing("calendar", cal, [{ name: "Εργασία" }, { name: "βιβλια" }, { name: "Παρουσιάσεις" }, { name: "παρουσιάσεις" }, { name: "none" }, { name: "" }]);
  assert.deepEqual(m.make, [{ name: "Παρουσιάσεις", nb: null }]);
  assert.match(L.missing("todo", { lists: [], labels: [] }, [{ name: "x".repeat(25) }]).err, /holds 24/);
  assert.match(L.missing("kanban", {}, [{ name: "A" }]).err, /To-Do, Calendar, Notes and Contacts/);
  const many = Array.from({ length: 21 }, (_, i) => ({ name: "L" + i }));
  assert.match(L.missing("contacts", { contacts: [], labels: [] }, many).err, /At most 20/);
});

test("missing: a To-Do label behind a tombstone is gone; Notes looks in the page's notebook", () => {
  const td = { lists: [], labels: [{ id: "a1", name: "Old", mtime: 3 }], deleted: { a1: 9 } };
  assert.deepEqual(L.missing("todo", td, [{ name: "Old" }]).make, [{ name: "Old", nb: null }]);
  const nt = { pages: [], notebooks: [{ id: "n1", name: "A" }, { id: "n2", name: "B" }], labels: [{ id: "l1", nb: "n1", name: "Idea" }], tombs: {} };
  assert.deepEqual(L.missing("notes", nt, [{ name: "Idea", nb: "n1" }]).make, []);
  assert.deepEqual(L.missing("notes", nt, [{ name: "Idea", nb: "n2" }, { name: "Idea", nb: "n2" }]).make, [{ name: "Idea", nb: "n2" }]);
});

test("make: each app's own label shape, a free colour, unique ids", () => {
  const td = { lists: [], labels: [{ id: "t0", name: "A", color: "#e06c75", mtime: 1, om: 0, pos: 0 }] };
  const m1 = L.make("todo", td, [{ name: "Urgent" }, { name: "Later" }], NOW);
  assert.equal(m1.length, 2);
  assert.notEqual(m1[0].id, m1[1].id);
  const t1 = td.labels[1];
  assert.deepEqual(Object.keys(t1), ["id", "name", "color", "mtime", "om", "pos"]);
  assert.equal(t1.color, "#ecc75f", "the first colour no label has");
  assert.equal(t1.mtime, NOW);
  assert.equal(t1.pos, 1);
  const cal = { events: [], labels: [] };
  L.make("calendar", cal, [{ name: "Παρουσιάσεις" }], NOW);
  assert.match(cal.labels[0].id, /^lbl-/);
  assert.deepEqual(Object.keys(cal.labels[0]), ["id", "name", "color", "mtime"]);
  assert.equal(cal.labels[0].color, "#d4af37");
  const nt = { pages: [], labels: [{ id: "l1", nb: "n1", name: "x", color: "#e06c75", pos: 4 }] };
  L.make("notes", nt, [{ name: "Idea", nb: "n2" }], NOW);
  assert.equal(nt.labels[1].nb, "n2");
  assert.equal(nt.labels[1].pos, 5);
  assert.match(nt.labels[1].id, /^l/);
  assert.equal(nt.labels[1].color, "#e06c75", "colours are per notebook");
  const ct = { contacts: [] };
  L.make("contacts", ct, [{ name: "Τύπος" }], NOW);
  assert.ok(Array.isArray(ct.labels) && ct.labels[0].name === "Τύπος");
});

test("unmake: only unused and unchanged labels go, with the app's tombstone", () => {
  const td = { lists: [{ id: "L", items: [{ id: "i1", labels: [] }] }], labels: [], deleted: {} };
  const made = L.make("todo", td, [{ name: "A" }, { name: "B" }, { name: "C" }], NOW);
  td.lists[0].items[0].labels = [made[1].id];            // B is used now
  td.labels[2].mtime = NOW + 5;                            // C was renamed
  const r = L.unmake("todo", td, made, NOW + 10);
  assert.deepEqual(r.gone, ["A"]);
  assert.deepEqual(r.kept.sort(), ["B", "C"]);
  assert.equal(td.deleted[made[0].id], NOW + 10);
  const cal = { events: [], labels: [], deleted: [] };
  const mc = L.make("calendar", cal, [{ name: "X" }], NOW);
  L.unmake("calendar", cal, mc, NOW + 1);
  assert.equal(cal.labels.length, 0);
  assert.deepEqual(cal.deleted, [{ id: mc[0].id, mtime: NOW + 1 }]);
  const nt = { pages: [], labels: [], tombs: {} };
  const mn = L.make("notes", nt, [{ name: "Y", nb: "n" }], NOW);
  L.unmake("notes", nt, mn, NOW + 1);
  assert.equal(nt.tombs["lbl:" + mn[0].id], NOW + 1);
});

test("a made label is found by the app's own change: To-Do labels on a task", () => {
  const td = { ver: 3, lists: [{ id: "L1", name: "Inbox", items: [{ id: "i1", text: "Call", done: false, labels: [], mtime: 1, fm: {} }] }], labels: [], deleted: {} };
  const ch = E.normArgs({ ref: "r1", action: "update", labels: ["Γλαρόλυκοι"] });
  assert.match(E.plan("todo", td, { list: "L1", item: "i1" }, ch, NOW).err, /create_labels: true/);
  L.make("todo", td, L.missing("todo", td, [{ name: "Γλαρόλυκοι" }]).make, NOW);
  const res = E.apply("todo", td, { list: "L1", item: "i1" }, ch, NOW + 1, null);
  assert.equal(res.ok, true);
  assert.deepEqual(res.data.lists[0].items[0].labels, [td.labels[0].id]);
});

test("gate core: which calls may ask about labels", () => {
  assert.equal(G.lblAsk("create_items", { app: "todo", items: [{}, {}], create_labels: true }), true, "new labels with 2 items or more ask");
  assert.equal(G.lblAsk("create_items", { app: "notes", items: [{ labels: ["Μαθήματα"] }], create_labels: true }), false, "LBL-ONE: one item's new label goes at once");
  assert.equal(G.lblAsk("create_items", { app: "todo", items: [] }), false);
  assert.equal(G.lblAsk("change_item", { ref: "r1", action: "update", label: "A" }), false, "one item, a label it has: no question");
  assert.equal(G.lblAsk("change_item", { refs: ["r1", "r2"], action: "update", label: "A" }), true, "bulk");
  assert.equal(G.lblAsk("change_item", { refs: ["r1", "r2"], action: "delete" }), false);
  assert.equal(G.lblAsk("change_item", { refs: ["r1", "r1"], action: "update", labels: ["A"] }), false, "the same ref twice is one item");
  assert.equal(G.lblAsk("change_item", { changes: [{ ref: "r1", label: "A" }, { ref: "r2", labels: ["B"] }] }), true);
  assert.equal(G.lblAsk("change_item", { changes: [{ ref: "r1", label: "A" }, { ref: "r2", title: "x" }] }), false);
  assert.equal(G.lblAsk("kanban_add_cards", { board: "B", cards: [{}, {}], create_labels: true }), true);
  assert.equal(G.lblAsk("kanban_add_cards", { board: "B", cards: [{}], create_labels: true }), false, "LBL-ONE: one card");
  assert.equal(G.lblAsk("change_item", { ref: "r1", action: "update", label: "New", create_labels: true }), false, "LBL-ONE: one item");
  assert.equal(G.lblAsk("change_item", { refs: ["r1", "r2"], action: "update", label: "New", create_labels: true }), true);
  assert.equal(G.lblAsk("kanban_add_columns", { board: "B", add_labels: [{ name: "X" }] }), false, "LBL-ONE: a board's own labels, on no card");
  assert.equal(G.lblAsk("kanban_add_board", { name: "B", labels: ["X"] }), false);
  assert.equal(G.lblAsk("kanban_add_board", { name: "B" }), false);
  assert.deepEqual(G.lblNames({ app: "calendar", items: [{ label: "Α" }, { labels: ["Β", "Α"] }] }), ["Α", "Β"]);
  assert.deepEqual(G.lblNames({ add_labels: [{ name: "Χ", color: "#fff" }] }), ["Χ"]);
  assert.equal(G.lblMany({ refs: ["r1", "r2", "r3"], label: "A" }), 3);
});

test("device: askLabels, held when nobody answers, the approvals group, Kanban asks too", () => {
  const src = read("gate/gate.js");
  assert.match(src, /function askLabels\(o\)/);
  assert.match(src, /if \(core\.lblAsk\(x\.n, x\.a\)\) return "labels";/);
  assert.match(src, /preset === "yes" && core\.lblAsk\(x\.n, x\.a\)\) preLb = 1;/);
  assert.match(src, /\(x\.n === "edit_in_app" && !res\.ok\)\) && askLast === "none"\) \|\| \(core\.lblAsk\(x\.n, x\.a\) && !res\.ok && lblHeld\(res\)\)\) \{ ranDrop/);
  assert.match(src, /\(core\.lblAsk\(q\.n, q\.a\) && lblHeld\(res\)\)\)\) \{   \/\/ TRAY-3/);
  assert.match(src, /var nl = kbNewLabels\(kd, r\.data\);/);
  assert.match(src, /askLabels: function \(o\) \{ return askLabels\(o\); \}/);
  const st = read("settings/settings.js");
  assert.match(st, /\["folder", "delete", "labels", "screen"\]/);
  const asst = read("assistant/assistant.js");
  assert.match(asst, /g\.askLabels\(\{ app: appName, make: mk, n: ln, titles: lab\.titles \|\| \[\] \}\)/);
  assert.match(asst, /lblUndo\(mem, res\.data, now\);/);
});

test("strings in English and Greek", () => {
  const tr = read("translations.js"), sc = read("settings/core.js"), as = read("assistant/assistant.js");
  ["gate.lbl.title", "gate.lbl.make", "gate.lbl.many", "gate.lbl.undo", "gate.lbl.no", "gate.lbl.yes"].forEach((k) => assert.equal(tr.split('"' + k + '"').length - 1, 2, k));
  ["gt.wait.g.labels", "gt.wait.k.lblMake", "gt.wait.k.lblMany", "gt.wait.lblHint", "gt.wait.lblHintMany"].forEach((k) => assert.equal(sc.split('"' + k + '"').length - 1, 2, k));
  assert.equal(as.split('"lbl.new":').length - 1, 2);
});

test("the tools say so: create_labels on create_items and change_item", () => {
  const src = read("assistant/core.js");
  assert.match(src, /create_labels: \{ type: "boolean", description: "true: labels the items name/);
  assert.match(src, /create_labels: \{ type: "boolean", description: "update with label \/ labels: true makes/);
  assert.ok(C);
});

test("GATE-LBL-HOLD: an unanswered labels question keeps its call waiting by its own answer, not the shared askLast (Koulaxizis 2026-12-27)", () => {
  // 13 label batches: only the 2 Chris approved at once were applied; the 11
  // left unanswered were taken as refused (askLast cleared by the next call
  // or set by another answer) and nothing waited in the approvals list
  const src = read("gate/gate.js");
  const ask = src.slice(src.indexOf("function askLabels(o)"), src.indexOf("// KB GATE-LBL: the labels a Kanban change makes"));
  assert.match(ask, /ok\(how === "none" \? 0 : v\)/, "nobody answered resolves 0, a no resolves false");
  assert.match(src, /var LBL_NONE = "nobody answered there yet";/);
  assert.match(src, /function lblHeld\(res\) \{ return !!\(res && !res\.ok && typeof res\.c === "string" && res\.c\.indexOf\(LBL_NONE\) >= 0\); \}/);
  assert.match(src, /c: lyes === 0 \? "The new label/, "Kanban judges by its own answer");
  const lblHeld = new Function("var LBL_NONE = \"nobody answered there yet\"; " + src.match(/function lblHeld\(res\) \{[^\n]+\}/)[0] + " return lblHeld;")();
  const asst = read("assistant/assistant.js");
  const none = asst.match(/yes === 0 \? "Approving " \+ what \+ " ([^"]+)"/)[1];
  assert.equal(lblHeld({ ok: false, c: "Approving labels on 14 items " + none }), true, "the Assistant's unanswered text keeps the call waiting");
  assert.equal(lblHeld({ ok: false, c: "The owner did not approve labels on 14 items on the device; nothing was changed." }), false, "a no is a no");
  assert.equal(lblHeld({ ok: true, c: "nobody answered there yet" }), false);
});
