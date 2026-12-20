// Today wave 48 (today/layout.js): the widget layout — normalising
// what is stored, the editing operations, and which rows each widget
// shows (a row goes to one widget only). Plus static checks on the
// Today app: the layout is device-local, never in the synced slice.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const L = require("../today/layout.js");

test("norm: the default is the profile «Όλα» (Πίνακας W1b): every widget but Together, a personal app", () => {
  assert.deepEqual(L.defaults().items.map((x) => x.id), L.PROFILES.all);
  assert.ok(!L.PROFILES.all.includes("together"));
  assert.deepEqual(L.ORDER.filter((id) => !L.PROFILES.all.includes(id)), ["together"]);
  assert.deepEqual(L.norm(null), L.defaults());
  assert.deepEqual(L.norm({}), L.defaults());
  assert.deepEqual(L.norm({ items: "x" }), L.defaults());
  assert.deepEqual(L.parse("{not json"), L.defaults());
  assert.equal(L.isDefault(L.defaults()), true);
});

test("norm: unknown widgets, doubles and bad sizes are cleaned; an empty screen is kept", () => {
  const n = L.norm({ v: 7, items: [{ id: "clock", size: "huge" }, "todos", { id: "todos", size: "wide" },
                                   { id: "radar" }, { id: "__proto__" }, { id: "top", size: "small" }, null, 5] });
  assert.deepEqual(n, { v: 3, items: [{ id: "clock", size: "S" }, { id: "todos", size: "M" }, { id: "top", size: "F" }] });
  assert.deepEqual(L.norm({ items: [] }).items, []);
  assert.deepEqual(L.parse(JSON.stringify({ v: 3, items: [{ id: "events", size: "L" }] })).items, [{ id: "events", size: "L" }]);
  // every widget has a valid default size
  L.ORDER.forEach((id) => assert.ok(L.WIDGETS[id].sizes.includes(L.WIDGETS[id].def), id));
});

test("editing: move, move by id, reorder (lossless), add, remove, size", () => {
  let l = L.norm({ v: 3, items: ["top", "overdue", "today", "soon"] });     // the layout before T2
  l = L.move(l, 3, 0);
  assert.deepEqual(L.ids(l), ["soon", "top", "overdue", "today"]);
  assert.deepEqual(L.ids(L.move(l, 0, 99)), ["top", "overdue", "today", "soon"]);
  assert.deepEqual(L.ids(L.moveId(l, "soon", -1)), L.ids(l));           // already first
  assert.deepEqual(L.ids(L.moveId(l, "top", -1)), ["top", "soon", "overdue", "today"]);
  // a drop that lost some ids keeps them, at the end
  assert.deepEqual(L.ids(L.reorder(l, ["today", "bogus", "top"])), ["today", "top", "soon", "overdue"]);
  l = L.add(l, "clock");
  l = L.add(l, "clock");                                                   // no doubles
  l = L.add(l, "weather", 0);
  l = L.add(l, "nope");
  assert.deepEqual(L.ids(l), ["weather", "soon", "top", "overdue", "today", "clock"]);
  assert.deepEqual(L.hidden(l), ["attn", "tips", "agenda", "water", "habits", "events", "todos", "together", "feeds"]);
  l = L.remove(l, "top");
  assert.ok(!L.ids(l).includes("top"));
  l = L.setSize(l, "clock", "L");
  l = L.setSize(l, "weather", "enormous");
  assert.equal(l.items.find((x) => x.id === "clock").size, "L");
  assert.equal(l.items.find((x) => x.id === "weather").size, "S");
  assert.equal(L.nextSize("clock", "S"), "M");
  assert.equal(L.nextSize("clock", "F"), "S");
  assert.equal(L.nextSize("top", "F"), "F");                              // only one size
  // operations never change their input
  const d = L.defaults(), before = JSON.stringify(d);
  L.move(d, 0, 2); L.add(d, "todos"); L.remove(d, "top"); L.setSize(d, "today", "wide");
  assert.equal(JSON.stringify(d), before);
});

test("v2 (Πίνακας W1a): a layout saved before gets «Προσοχή» once, under the top lines; after that the person's choice stays", () => {
  assert.deepEqual(L.ids(L.norm({ v: 1, items: ["clock", "top", "today"] })), ["clock", "top", "attn", "today"]);
  assert.deepEqual(L.ids(L.norm({ v: 1, items: ["today", "soon"] })), ["attn", "today", "soon"]);
  assert.deepEqual(L.ids(L.norm({ v: 1, items: ["attn", "today"] })), ["attn", "today"]);
  assert.deepEqual(L.ids(L.norm({ v: 2, items: ["today"] })), ["today"]);               // removed on purpose: stays removed
  assert.deepEqual(L.ids(L.parse(JSON.stringify(L.remove(L.defaults(), "attn")))).includes("attn"), false);
});

test("v3 (Πίνακας W1b): small → M, wide → F once; S/M/L/F on a 12-column grid; profiles", () => {
  assert.deepEqual(L.norm({ v: 2, items: [{ id: "today", size: "small" }, { id: "events", size: "wide" }] }).items,
    [{ id: "today", size: "M" }, { id: "events", size: "F" }]);
  assert.deepEqual(L.norm({ v: 3, items: [{ id: "today", size: "small" }] }).items, [{ id: "today", size: "M" }]);   // "small" is not a v3 size
  assert.deepEqual(L.SIZES, ["S", "M", "L", "F"]);
  L.PROFILE_ORDER.forEach((name) => {
    const p = L.profile(name);
    assert.equal(L.profileOf(p), name, name);
    assert.deepEqual(L.norm(p), p, name);
    assert.ok(L.ids(p).includes("attn") && L.ids(p)[0] === "top", name);
  });
  assert.deepEqual(L.profile("nope"), L.defaults());
  assert.equal(L.profileOf(L.setSize(L.profile("shop"), "today", "F")), "");
});

function groups() {
  const row = (app, kind, title, due) => ({ app, kind, title, due: due || null, time: null, text: "" });
  return {
    info: [row("weather", "info", "Athens 18°"), row("water", "info", "3 of 8 glasses"), row("calendar", "info", "Name day: Nikos")],
    overdue: [row("todo", "task", "Pay rent", "2026-10-12"), row("plants", "task", "Water fern", "2026-10-13")],
    overdueMore: { todo: 2 },
    today: [row("habits", "task", "Read"), row("calendar", "event", "Dentist"), row("todo", "task", "Call"), row("health", "task", "BP")],
    todayMore: {},
    soon: [{ day: "2026-10-15", rows: [row("calendar", "event", "Gym", "2026-10-15"), row("todo", "task", "Report", "2026-10-15"),
                                       row("habits", "task", "Run", "2026-10-15")], more: {} }]
  };
}
const titles = (parts) => parts.map((p) => p.rows.map((r) => r.title));

test("distribute: with the default layout every row stays where it always was", () => {
  const g = groups(), p = L.distribute(g, ["top", "attn", "tips", "overdue", "today", "soon"]);   // the standard layout before W1b
  assert.deepEqual(titles(p.top), [["Athens 18°", "3 of 8 glasses", "Name day: Nikos"]]);
  assert.deepEqual(titles(p.overdue), [["Pay rent", "Water fern"]]);
  assert.deepEqual(p.overdue[0].more, { todo: 2 });
  assert.equal(p.overdue[0].late, true);
  assert.deepEqual(titles(p.today), [["Read", "Dentist", "Call", "BP"]]);
  assert.deepEqual(titles(p.soon), [["Gym", "Report", "Run"]]);
  assert.equal(p.soon[0].day, "2026-10-15");
  ["clock", "weather", "water", "habits", "events", "todos", "together"].forEach((id) => assert.deepEqual(p[id], []));
});

test("distribute: dedicated widgets take their rows, each row in one widget only", () => {
  const g = groups();
  const p = L.distribute(g, ["top", "overdue", "today", "soon", "weather", "water", "habits", "events", "todos"]);
  assert.deepEqual(titles(p.top), [["Name day: Nikos"]]);
  assert.deepEqual(titles(p.weather), [["Athens 18°"]]);
  assert.deepEqual(titles(p.water), [["3 of 8 glasses"]]);
  assert.deepEqual(titles(p.overdue), [["Water fern"]]);
  assert.deepEqual(p.overdue[0].more, {});                                // To-Do's "and 2 more" moved too
  assert.deepEqual(titles(p.today), [["BP"]]);
  assert.deepEqual(titles(p.habits), [["Read"]]);
  assert.deepEqual(titles(p.todos), [["Pay rent"], ["Call"], ["Report"]]);
  assert.deepEqual(p.todos.map((x) => !!x.late), [true, false, false]);
  assert.deepEqual(p.todos[0].more, { todo: 2 });
  assert.deepEqual(titles(p.events), [["Dentist"], ["Gym"]]);
  assert.deepEqual(titles(p.soon), [["Run"]]);                            // a later habit is not due: it stays
  // nothing lost, nothing doubled
  const all = [].concat(...Object.keys(p).map((k) => p[k].map((x) => x.rows))).flat().map((r) => r.title).sort();
  const src = [].concat(g.info, g.overdue, g.today, g.soon[0].rows).map((r) => r.title).sort();
  assert.deepEqual(all, src);
});

test("distribute: a widget that is not on the screen claims nothing; empty parts are left out", () => {
  const p = L.distribute(groups(), ["today", "todos"]);
  assert.deepEqual(titles(p.today), [["Read", "Dentist", "BP"]]);
  assert.equal(p.top[0].rows.length, 3);                // no Weather / Water widget: their lines stay on top
  assert.deepEqual(titles(p.todos), [["Pay rent"], ["Call"], ["Report"]]);
  assert.deepEqual(L.distribute({}, ["top", "todos"]).todos, []);
  assert.deepEqual(L.distribute(null, null).top, []);
});

test("Today app: the layout stays on this device and is drawn with textContent only", () => {
  const src = fs.readFileSync(path.join(ROOT, "today/today.js"), "utf8");
  assert.match(src, /var LAYOUT_KEY = "oros-today-layout";/);
  assert.match(src, /localStorage\.setItem\(LAYOUT_KEY/);
  const host = fs.readFileSync(path.join(ROOT, "today/host.js"), "utf8");
  assert.doesNotMatch(host, /oros-today-layout/);                          // never in the synced slice
  (src.match(/\.innerHTML\s*=\s*[^;]+;/g) || []).forEach((u) => {
    assert.match(u, /\.innerHTML\s*=\s*(SVG\.|s \|\| SVG\.dot|svg|editing \? SVG)/, u);
  });
  const html = fs.readFileSync(path.join(ROOT, "today/index.html"), "utf8");
  assert.ok(html.indexOf("layout.js") > 0 && html.indexOf("layout.js") < html.indexOf("today.js?"));
});

// Wave 49: name days folded, masonry on wide screens.
test("fold: more than FOLD_AT contacts' name days become one row at the first one's place", () => {
  const nd = (n) => ({ app: "calendar", id: "nd:c" + n, title: "N" + n });
  const few = [nd(1), { app: "todo", id: "t1", title: "T" }, nd(2), nd(3)];
  assert.deepEqual(L.fold(few).map((x) => x.row.title), ["N1", "T", "N2", "N3"]);
  const many = [{ app: "calendar", id: "ev:1:2026-10-26", title: "E" }, nd(1), { app: "todo", id: "t1", title: "T" }, nd(2), nd(3), nd(4)];
  const f = L.fold(many);
  assert.equal(f.length, 3);
  assert.equal(f[0].row.title, "E");
  assert.deepEqual(f[1].fold.map((r) => r.title), ["N1", "N2", "N3", "N4"]);
  assert.equal(f[2].row.title, "T");
  assert.equal(L.isNameday({ app: "contacts", id: "nd:x" }), false);   // only Calendar's rows
  assert.deepEqual(L.fold(null), []);
});

test("stack: each card to the shorter column, ties left, order kept", () => {
  // Overdue (short), Today (tall), Coming up → under Overdue, not below Today
  assert.deepEqual(L.stack([60, 900, 300]), [0, 1, 0]);
  assert.deepEqual(L.stack([100, 100, 100, 100]), [0, 1, 0, 1]);
  assert.deepEqual(L.stack([500, 50, 50, 50]), [0, 1, 1, 1]);
  assert.deepEqual(L.stack([]), []);
  assert.deepEqual(L.stack([NaN, -3, 10]), [0, 0, 0]);                 // no height counts as 0
});

// Πίνακας W2a: windows (name, minimised, text size) and groups.
test("W2a windows: a name is cleaned and cut, minimised and text size are kept, a W1 layout is unchanged", () => {
  let l = L.defaults();
  l = L.setName(l, "clock", "  Office\u0000 \u202eclock  ");
  l = L.setName(l, "water", "x".repeat(80));
  l = L.setMin(l, "habits", true);
  l = L.setFont(l, "clock", 2);
  l = L.setFont(l, "water", 7);                                   // not a step: back to normal
  const it = (id) => l.items.find((x) => x.id === id);
  assert.equal(it("clock").name, "Office clock");
  assert.equal(Array.from(it("water").name).length, L.NAME_MAX);
  assert.equal(it("habits").min, true);
  assert.equal(it("clock").f, 2);
  assert.equal("f" in it("water"), false);
  assert.equal(L.isDefault(l), false);
  // round trip through storage
  assert.deepEqual(L.parse(JSON.stringify(l)), l);
  // back again → the plain W1 items
  l = L.setName(L.setName(L.setMin(L.setFont(l, "clock", 0), "habits", false), "clock", ""), "water", "   ");
  assert.equal(L.isDefault(l), true);
  // a W1 (v3) layout reads the same
  const w1 = { v: 3, items: [{ id: "top", size: "F" }, { id: "clock", size: "S" }] };
  assert.deepEqual(L.norm(w1), w1);
});

test("W2a text size: widget and global steps add up, capped; nextFont cycles", () => {
  let l = L.setGlobalFont(L.defaults(), 2);
  assert.equal(L.zoom(l, { f: 2 }), 1.6);
  assert.equal(L.zoom(L.setGlobalFont(l, -1), { f: -1 }), 0.7);
  assert.equal(L.zoom(L.defaults(), {}), 1);
  assert.equal(L.zoom(l, null), 1.3);
  assert.deepEqual([0, 1, 2, -1].map(L.nextFont), [1, 2, -1, 0]);
  assert.equal(L.norm({ v: 3, items: [], font: "big" }).font, undefined);
  assert.equal(L.isDefault(l), false);
});

test("W2a groups: new, join, rename, minimise, move, remove; members stand together", () => {
  let l = L.defaults();
  const r = L.newGroup(l, "clock", "  Work  ");
  assert.equal(r.id, "g1");
  l = L.setGroup(r.layout, "todos", "g1");
  const bl = L.blocks(l);
  const g = bl.find((b) => b.group);
  assert.deepEqual(g.items.map((x) => x.id), ["clock", "todos"]);
  assert.equal(g.group.name, "Work");
  // a stored layout with members apart is put together at the first one
  const apart = { v: 3, groups: [{ id: "g1", name: "A" }], items: [{ id: "top", size: "F", g: "g1" }, { id: "clock", size: "S" }, { id: "water", size: "S", g: "g1" }] };
  assert.deepEqual(L.ids(apart), ["top", "water", "clock"]);
  // unknown group, bad id, empty group → dropped
  const bad = L.norm({ v: 3, groups: [{ id: "x" }, { id: "g2" }, { id: "g3", name: "<b>" }], items: [{ id: "top", size: "F", g: "g9" }, { id: "clock", size: "S", g: "g3" }] });
  assert.deepEqual(bad.groups, [{ id: "g3", name: "<b>" }]);
  assert.equal("g" in bad.items[0], false);
  // moving: outside a group a widget steps over the whole group
  const before = L.ids(l), gi = before.indexOf("clock");
  const outside = before[gi + 2];
  l = L.moveId(l, outside, -1);
  assert.deepEqual(L.ids(l).slice(gi, gi + 3), [outside, "clock", "todos"]);
  // inside a group only among its own
  assert.deepEqual(L.ids(L.moveId(l, "clock", -1)), L.ids(l));
  assert.deepEqual(L.ids(L.moveId(l, "todos", -1)).slice(gi + 1, gi + 3), ["todos", "clock"]);
  // the group itself moves as one block
  l = L.moveGroup(l, "g1", -1);
  assert.deepEqual(L.ids(l).slice(gi, gi + 3), ["clock", "todos", outside]);
  l = L.setGroupMin(L.renameGroup(l, "g1", "Office"), "g1", true);
  assert.deepEqual(L.groups(l), [{ id: "g1", name: "Office", min: true }]);
  // the last member leaving ends the group; removing keeps the widgets
  const left = L.setGroup(L.setGroup(l, "clock", ""), "todos", "");
  assert.equal(left.groups, undefined);
  const gone = L.removeGroup(l, "g1");
  assert.equal(gone.groups, undefined);
  assert.equal(L.ids(gone).length, L.ids(l).length);
  // a profile clears groups and names
  assert.equal(L.profile("home").groups, undefined);
});

test("W2a: no more than GROUPS_MAX groups; drawing stays text only", () => {
  let l = L.defaults();
  L.ORDER.slice(0, L.GROUPS_MAX + 2).forEach((id) => { l = L.newGroup(l, id, id).layout; });
  assert.equal(L.groups(l).length, Math.min(L.GROUPS_MAX, L.ids(l).length));
  const src = fs.readFileSync(path.join(ROOT, "today/today.js"), "utf8");
  assert.match(src, /el\("span", "grp-name", groupName\(g\)\)/);
  assert.match(src, /el\("div", "w-title", it\.name\)/);
  ["e.rename", "fz.all", "g.new", "g.remove", "v.show"].forEach((k) => {
    assert.ok(src.split('"' + k + '"').length >= 3, k + " in EN and EL");
    assert.ok(fs.readFileSync(path.join(ROOT, "i18n/de/today.js"), "utf8").indexOf('"' + k + '"') > 0, k + " in DE");
  });
});
